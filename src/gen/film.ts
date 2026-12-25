// Chalk film scenes: script -> drawings -> cue sheet -> repairs. The model stages; the engine (packages/motion/src/film)
// computes positions, slopes and numbers, and times every move from the narration words.
import { z } from "zod";
import { cueAt, parseFilm, parseFilmArt, prepareFilmTex, type FilmTiming } from "@motion/film";
import type { CompleteOpts, LLMProvider } from "../llm/provider";
import { modelFor, type VideoStep } from "../llm/models";
import { devlog } from "../devlog";
import { knob, prompt as promptKnob } from "../devmode/knobs";
import type { BeatAudio } from "@motion/dsl/compile";
import { mathToSpeech } from "../speech/mathToSpeech";
import { MOODS, type Delivery, type Mood } from "../pipeline/sidecarTts";
import type { FilmScene } from "../film/types";
import type { FilmTools } from "../film/inspect";
import { dataBlock, dataReminder, dataRule, neutralize, stripWatermarks } from "./sanitize";
import { checkGrounding, checkJoin, checkScript, cleanSay, SECONDS_PER_BEAT, targetBeats, type Beat, type DetailLevel, type Violation } from "./script";
import { beatSourceId } from "./sources";
import { labelAlternatives, mascotAlternatives, readableFilmText, snapFilmCues } from "./filmEdits";
import { numbersIn, supported, supportSet, unsupportedNumbers } from "./grounding";

type DrawingLayout = { width: number; height: number; spots: Record<string, [number, number]> };
export type Drawing = { id: string; what: string; parts: string[]; layout?: DrawingLayout };
/** `pauses` quotes the words of the line a short pause follows; missing in older films. */
export type FilmBeatPlan = { treatment: string; breath: number; duringBreath: string; mood?: Mood; pauses?: string[] };
export type FilmBeat = Beat & { film: FilmBeatPlan };
/** `quiz` is as the writer gave it; `checkSceneQuiz` keeps what the final narration answers. */
export type FilmScript = { title: string; beats: FilmBeat[]; drawings: Drawing[]; quiz: unknown[]; plan: string[] };

const system = promptKnob("system", "System prompt (every film step)", "You are an award-winning animation director. Output only what is asked.");
const GROUP = "Generation";
const sceneSeconds = knob("film.sceneSeconds", 65, { group: GROUP, label: "Seconds per scene", help: "Decides how many scenes a section gets. The length the writer aims for is in the scene length prompt.", min: 15, max: 180 });
const sceneRamp = knob("film.sceneRamp", "25,25,35,50", { group: GROUP, label: "Opening scene lengths (seconds)", help: "Comma-separated seconds, e.g. 25,25,35,50. Empty uses uniform scenes." });
const parallelArt = knob("film.parallelArt", true, { group: GROUP, label: "Plan drawing sizes and contact points in the storyboard" });
const maxScenes = knob("film.maxScenes", 14, { group: GROUP, label: "Most scenes per video", min: 1, max: 40 });
const minBreath = knob("film.minBreath", 0.25, { group: GROUP, label: "Shortest pause after a line (s)", min: 0, max: 5, step: 0.05 });
const maxBreath = knob("film.maxBreath", 2.6, { group: GROUP, label: "Longest pause after a line (s)", min: 0, max: 5, step: 0.1 });
const autoRepair = knob("film.repair", true, { group: GROUP, label: "Repair a scene when the geometry check finds problems" });
const patience = knob("film.patience", 1, { group: GROUP, label: "Time limit for AI calls (times normal)", min: 0.5, max: 5, step: 0.5 });
const EFFORTS = ["low", "medium", "high"] as const;
const effort = Object.fromEntries((["script", "art", "motion", "check", "repair"] as const).map((step, i) =>
  [step, knob(`effort.${step}`, "low", { group: "Thinking effort", label: ["Script", "Drawings", "Animation", "Visual check", "Repairs"][i], options: EFFORTS })])) as Record<VideoStep, () => string>;

/** One model call for a step of the film, with that step's model, effort and time limit. */
const ask = (provider: LLMProvider, step: VideoStep, prompt: string, seconds: number, extra: Partial<CompleteOpts> = {}) =>
  provider.complete(prompt, { system: system(), model: modelFor(step), effort: effort[step]() as CompleteOpts["effort"], timeoutMs: seconds * 1000 * patience(), step, ...extra });

/** Scenes for the chosen level of detail, from the same words-per-beat table the length estimate uses. */
export const targetScenes = (markdown: string, detail: DetailLevel) =>
  Math.min(maxScenes(), Math.max(1, Math.round(targetBeats(markdown, detail) * SECONDS_PER_BEAT / sceneSeconds())));

/** Partition the existing film budget, absorbing a short tail into the preceding scene. */
export function rampSceneSeconds(total: number, ramp: string, normal: number, limit: number): number[] {
  const opening = ramp.split(",").map(Number);
  if (opening.some(seconds => !Number.isFinite(seconds) || seconds < 15 || seconds > 180)) return [];
  // A very short film gets two even scenes: a 25 s opening ends before scene 2 can be ready.
  if (total >= 2 * opening[0] && total < 3 * opening[0] && limit > 1) return [Math.ceil(total / 2), Math.floor(total / 2)];
  const durations: number[] = [];
  let remaining = total;
  for (const seconds of opening.slice(0, limit - 1)) {
    if (remaining - seconds < 15) break;
    durations.push(seconds);
    remaining -= seconds;
  }
  const available = limit - durations.length;
  const wanted = Math.max(1, Math.floor((remaining - 15) / normal) + 1);
  const tailCount = Math.min(available, wanted);
  const tailSeconds = wanted > available ? Math.floor(remaining / tailCount) : normal;
  for (let i = 1; i < tailCount; i++) {
    durations.push(tailSeconds);
    remaining -= tailSeconds;
  }
  return [...durations, remaining];
}

export const breathOf = (beat: Beat) => Math.min(maxBreath(), Math.max(minBreath(), (beat as Partial<FilmBeat>).film?.breath ?? 0.45));

/** How the narrator says each line. A quoted pause whose words a rewrite removed is simply dropped, so a mark can
 *  never be spoken, captioned or counted as a word. */
export function deliveryOf(beats: Beat[], spoken: string[]): Required<Delivery> {
  const words = (text: string) => text.split(/\s+/).filter(Boolean).map(w => w.toLowerCase().replace(/[^a-z0-9']/g, ""));
  const plans = beats.map(b => (b as Partial<FilmBeat>).film);
  return {
    moods: plans.map(plan => plan?.mood ?? "calm"),
    pauses: plans.map((plan, i) => {
      const line = words(spoken[i]);
      const after = (plan?.pauses ?? []).slice(0, 2).flatMap(quote => {
        const wanted = words(mathToSpeech(quote));
        const at = wanted.length ? line.findIndex((_, k) => wanted.every((w, j) => line[k + j] === w)) : -1;
        const last = at + wanted.length - 1;
        return at >= 0 && last < line.length - 1 ? [last] : [];
      });
      return [...new Set(after)].sort((a, b) => a - b);
    }),
  };
}

// ---- Script -------------------------------------------------------------------------------------

const ScriptBeat = z.object({
  say: z.string().min(1), treatment: z.string().catch("drawing"), see: z.string().min(1),
  mood: z.enum(MOODS).catch("calm"), pauses: z.array(z.string()).catch([]),
  breath: z.coerce.number().catch(0.5), during_breath: z.string().catch(""),
  cite: z.string().optional().catch(undefined), passages: z.array(z.string()).optional().catch(undefined),
});
const DrawingLayoutAnswer = z.object({
  width: z.coerce.number().int().min(1).max(3000),
  height: z.coerce.number().int().min(1).max(3000),
  spots: z.record(z.string().regex(/^[a-z][a-z0-9_]{0,31}$/i), z.tuple([z.number().min(0).max(3000), z.number().min(0).max(3000)])),
}).refine(({ width, height, spots }) => Object.values(spots).every(([x, y]) => x <= width && y <= height));
const ScriptAnswer = z.object({
  plan: z.array(z.string()).optional(),
  title: z.string().catch(""),
  quiz: z.array(z.unknown()).catch([]),
  drawings: z.array(z.object({ id: z.string(), what: z.string(), parts: z.array(z.string()).catch([]), layout: DrawingLayoutAnswer.optional().catch(undefined) })).catch([]),
  beats: z.array(ScriptBeat).min(1).max(14),
});

const look = promptKnob("script", "Script and storyboard", `You write and storyboard short animated explainers: a voice that talks like a sharp friend, and quiet, exact motion graphics that make the actual subject visible.

Look. Black background, white and grey flat shapes, lots of empty space. One accent colour exists; it only marks the single thing to watch right now. So things are told apart by SHAPE and shade, never by colour.
Pictures. Every beat shows ONE idea with the one treatment that explains it best:
- drawing: the real thing itself, simplified to its essence, cut open or taken apart. The default.
- process: the real parts doing their job while we watch.
- math: a function drawn on axes, points that slide along it, lines through them, shaded area, live numbers, and typeset equations whose terms move and turn into the next equation. Use it whenever the idea IS mathematical. The picture always comes first and the equation arrives as a name for what was just seen. One equation on screen at a time, at most three steps of algebra in the scene, each a visible move of its terms. A ratio such as a slope is built step by step the first time: the run is drawn and named, then the rise, then the equation in those words (slope = rise / run), and only then do the symbols (h, h²) take the words' places.
- graph: one curve or a few bars, drawn by the story, the surprising spot marked. Only real data from the source.
- world: a short everyday comparison, only if the real thing can't be seen or felt. At most one beat.
- mascot: the Tangenter, a white stick figure with a big round head. He appears in one or two beats, large and near the subject, doing something physical that helps the point (carrying, holding a door, being bumped). Never decoration, never mentioned by the narrator.
At most 5 things on screen. Consecutive beats keep the same drawing or turn it into the next one. No slides of text; on-screen words are labels of at most 3 words. Boxes joined by arrows, light bulbs, gears, brains and circuit backgrounds are banned.

Pacing. The picture needs air. Each beat has "breath": seconds of silence after it, 0.2 when the next line runs straight on, about 0.6 between thoughts, 1.0-2.5 when something plays out that the viewer should simply watch, or after a surprise. Use at least two long breaths. A process is shown slowly once before it is ever shown fast. Say it, then let it happen; never narrate five events in one sentence.
Delivery. Each beat has a "mood": calm (plain telling, the default), curious (a question opening up, something odd), confident (the point lands), amused (something charming or silly), serious (the hard step, a cost, a danger). Pick what the words themselves ask for; it changes a few times in a scene, not at every line. Easy lines run on with short breaths. The one hard step slows down: a shorter sentence, serious or curious, a pause inside it, a long breath after it. "pauses" quotes the 1-3 words, copied exactly from "say", after which the voice stops for a moment, best at a comma or right before the word that matters. Usually [], at most one per beat and three per scene. Never write pauses, dots or stage directions into "say".

Narration.
- Connected talk, sentences of very different lengths but never more than 22 words, each growing out of the last. Never three short ones in a row. Talk to one person. Each beat is one or two whole sentences, never half of one, and never starts with "it".
- Plain spoken English: no brackets, no markdown, no emoji, no "respectively", no "the former". Use everyday words. Define a term before using it.
- Say math the way a person would ("x squared", "the gap"), never symbol by symbol; the picture carries the notation. Numbers for humans: never call a thing by a number; name it by its look or role ("the round block", "the newcomer") and let the picture carry its number. At most two spoken numbers in the scene, each one felt.
- Say the technical term only after the viewer has seen it happen.
- No announcing ("here's the key", "the takeaway"), no rhetorical fragments, no puns.
- Every fact, number, name and definition comes from the source, with its meaning unchanged. Comparisons must be plainly comparisons. If the source gives no number, use none.
- When "see" puts a number, count or equation on screen, write its exact value from the source there (the drawing shows as many parts as the source says). The animator sees only what you write.`);
const quizRules = promptKnob("quiz", "Quiz of a scene", `Quiz. The viewer is asked about each scene right after it, so the quiz is planned first and the narration is written to it.
- Before you write, settle "goal": the one question a viewer can answer after this scene and could not before. The narration must then really teach the answer, in plain words, with the reason why.
- After the beats, write "quiz" from the narration as you wrote it: one question on that goal, a second only if the scene explains a second separate idea, [] if it explains nothing yet.
- Someone who listened and read nothing else can work out the answer. Never ask about something only shown, only in the source, still to come, or a passing detail of an example.
- Ask for understanding (why, what happens if, which one), not for a word or number to be repeated. Short, everyday words, the same names for things as in the narration.
- The question stands alone on a card: no "the scene", "the video", "the example", "this data", "shown", "above". Put whatever it needs into the question.
- 3 or 4 choices of about the same length; each wrong one is a mistake a listener could really make. "answer" is copied exactly from "choices". "explanation" is one sentence in the narration's own words.`);
const sceneLength = promptKnob("sceneLength", "Scene length", "One scene is 60-75 seconds including silences: 115-140 spoken words in 7-9 beats.");

type Source = { id: string; markdown: string };
export type FilmPart = { index: number; plan: string[]; previous: Beat[] };

function scriptPrompt(o: { source: string; scenes: number; tagged: boolean; several: boolean; durations: number[]; part?: FilmPart }): string {
  const { part, scenes } = o;
  const fields = `{"say","treatment","see":"what is on screen, what moves, what is marked in the accent colour","mood":"calm","pauses":[],"breath":seconds,"during_breath":"what plays out in the silence"${o.tagged ? ',"passages":["ids of the source blocks this beat rewrites, usually 1 or 2"]' : ""},"cite":"only if the source prints a page like p. 12"}`;
  const duration = o.durations[part?.index ?? 0];
  const scene = duration === undefined ? sceneLength()
    : `Aim for ${duration} seconds including pauses, with about ${Math.round(duration * 1.9)} spoken words.${
      !part ? " Use 3–4 beats and at most 3 drawings. Develop one surprising idea with real action. If it is mathematical, take 4–5 beats and keep every step of the build-up; leave a later idea for the next scene instead." : ""}`;
  const budget = o.durations.length ? ` The target scene lengths in seconds are ${o.durations.join(", ")}. Allocate content in proportion to those lengths.` : "";
  const job = !part
    ? scenes === 1
      ? `Make ONE scene that covers the source. ${scene} Open on something surprising that is true in the source. No greeting, no "imagine", no definition. Set "plan" to one line that says what the scene covers.`
      : `The whole film has about ${scenes} scenes.${budget} First split the source into that many scenes, one main idea each, in an order where each one needs only what came before; "plan" is one line per scene (at most 25 words) saying what it covers and what the viewer can answer after it. Then write scene 1 only. ${scene} Open on something surprising that is true in the source. No greeting, no "imagine", no definition. Do not wrap up; the film goes on.`
    : `The film is being made scene by scene. Write scene ${part.index + 1} of ${part.plan.length} only, the one the plan describes in that place. ${scene} Continue straight from the narration so far, in the same voice: no new opening, nothing already said or defined again.${part.index === part.plan.length - 1 ? " This is the last scene: let its final beat return to the picture the film opened with, now understood." : " Do not wrap up; the film goes on."}`;
  const contract = parallelArt()
    ? ',"layout":{"width":W,"height":H,"spots":{"one word":[X,Y]}}' : "";
  const layoutRules = contract ? " Decide dimensions and any named docking spots before drawing, each drawing its own size in a 1600x900 frame: a thing 200-500 wide, a small actor 120-200, a place or container that other things sit in 900. Things 700 or wider are shown only as thin outlines, so whatever the scene is about stays under 700 and looks solid. One drawing is one thing: a sun, a planet and a moon are three drawings, never one wide picture. Use the top-left as the origin, fit each contact point to the subject, and put it inside the width and height. Use one-word piece, part and spot IDs. Leave drawings empty when engine-made graphs, maths and the mascot can show the whole scene. Use an empty spots object for pieces without contacts." : "";
  const tags = part ? ["source", "previous_answer"] as const : ["source"] as const;
  return `${look()}

${quizRules()}

Your job. ${job}${layoutRules}

${dataRule([...tags])}
${dataBlock("source", o.source)}
${part ? `Plan and narration so far:\n${dataBlock("previous_answer", JSON.stringify({ plan: part.plan, said: part.previous.map(b => b.say).join(" ") }))}\n` : ""}${dataReminder([...tags])}
${o.tagged ? `Each source block starts with its id like ${o.several ? "[src/p3]" : "[p3]"}; ids go only in passages.\n` : ""}Return JSON only:
{${part ? "" : '"plan":["scene 1 covers..."],'}"title":"2-5 words that name the idea of this scene, like a chapter title","goal":"the question it answers","drawings":[{"id":"one lowercase word","what":"what it looks like in one sentence, told apart by which shape","parts":["part names that move or light up"]${contract}}],"beats":[${fields}],"quiz":[{"prompt":"the question","choices":["..."],"answer":"the right choice","explanation":"why"}]}`;
}

/** The outermost JSON object of an answer, tolerating fences and chatter. */
const json = (text: string): unknown => JSON.parse(/\{[\s\S]*\}/.exec(text)?.[0] ?? "");

export async function generateFilmScript(o: {
  sectionMarkdown: string; provider: LLMProvider; detail?: DetailLevel; passages?: Source[]; sources?: Source[]; part?: FilmPart;
}): Promise<FilmScript> {
  const { sectionMarkdown, provider, detail = "standard", passages, sources, part } = o;
  const tagged = !!passages?.length, several = (sources?.length ?? 0) > 1;
  const known = new Set(passages?.map(p => p.id)), sourceIds = new Set(sources?.map(s => s.id));
  const support = stripWatermarks(sectionMarkdown);
  const source = tagged ? passages.map(p => `[${p.id}] ${stripWatermarks(p.markdown)}`).join("\n\n") : support;
  const normalScenes = targetScenes(sectionMarkdown, detail);
  const durations = rampSceneSeconds(normalScenes * sceneSeconds(), sceneRamp(), sceneSeconds(), maxScenes());
  const prompt = scriptPrompt({ source, scenes: durations.length || normalScenes, durations, tagged, several, part });

  const toBeat = (b: z.infer<typeof ScriptBeat>): FilmBeat => {
    const ids = tagged ? [...new Set((b.passages ?? []).filter(id => known.has(id)))] : undefined;
    const sid = several ? beatSourceId({ passages: ids, cite: b.cite }, sourceIds) : undefined;
    const cite = sid && b.cite && !sourceIds.has(b.cite.split("/")[0]) ? `${sid}/${b.cite}` : b.cite;
    return { say: cleanSay(b.say), visualIntent: b.see, ...(cite ? { cite } : {}), ...(ids ? { passages: ids } : {}),
      film: { treatment: b.treatment, breath: b.breath, duringBreath: b.during_breath, mood: b.mood, pauses: b.pauses } };
  };
  let answer: z.infer<typeof ScriptAnswer> | undefined;
  let problem = "";
  for (let attempt = 0; attempt < 2 && !answer; attempt++) {
    const text = await ask(provider, "script", problem ? `${prompt}\n\nYour last answer could not be read (${problem}). Return the whole JSON object again.` : prompt, 300);
    try { answer = ScriptAnswer.parse(json(text)); } catch (e) { problem = (e instanceof Error ? e.message : String(e)).slice(0, 200); }
  }
  if (!answer) throw new Error("Invalid film script: " + problem);

  let beats = answer.beats.map(toBeat);
  const check = (): Violation[] => [...checkScript(beats), ...checkGrounding(beats, support, several ? sources : undefined), ...(part ? checkJoin(part.previous, beats) : [])];
  let bad = check();
  if (bad.length) {
    const indexes = [...new Set(bad.map(v => v.beat))];
    try {
      const fixed = json(await ask(provider, "script", `${prompt}\n\nYou wrote these lines:\n${dataBlock("previous_answer", JSON.stringify(beats.map((b, i) => ({ beat: i, say: b.say }))))}\nThese broke the rules: ${JSON.stringify(bad)}\nRewrite only the "say" of beats ${indexes.join(", ")}, keeping their meaning and place. Return JSON only, like {"${indexes[0]}":"new line"}.`, 300)) as Record<string, unknown>;
      beats = beats.map((b, i) => indexes.includes(i) && typeof fixed[i] === "string" && fixed[i] ? { ...b, say: cleanSay(fixed[i] as string) } : b);
    } catch (e) { devlog(`film script: repair unusable (${String(e).slice(0, 80)})`); }
    bad = check();
    // Fail closed per beat on facts; a waived style slip is better than no video.
    const cut = new Set(bad.filter(v => ["unsupported-number", "repeated-definition"].includes(v.rule)).map(v => v.beat));
    if (cut.size > Math.max(1, Math.floor(beats.length / 4)) || cut.size >= beats.length) throw new Error("Invalid film script: " + bad.slice(0, 3).map(v => v.message).join(" | "));
    if (cut.size) devlog(`film script: cut ${cut.size} beat(s): ${JSON.stringify(beats.filter((_, i) => cut.has(i)).map(b => b.say)).slice(0, 300)}`);
    beats = beats.filter((_, i) => !cut.has(i));
  }
  const plan = part?.plan ?? (answer.plan?.length ? answer.plan.slice(0, maxScenes()).map(line => line.slice(0, 240)) : [""]);
  const drawings = answer.drawings.map(d => ({ ...d, id: d.id.toLowerCase().replace(/[^a-z]/g, "") })).filter(d => d.id && !/tangenter|mascot|bars|curve|graph|chart|tick/.test(d.id)).slice(0, 10);
  return { title: cleanSay(answer.title).replace(/\.$/, "").slice(0, 60), beats, drawings, quiz: answer.quiz, plan };
}

// ---- Drawings -----------------------------------------------------------------------------------

const artRules = promptKnob("art", "Drawings", `You draw the pieces for a minimalist black-and-white explainer film as hand-written SVG. House style, follow exactly:
- Flat shapes only: no gradients, no glossy highlights, no filters, no <image>, no CSS, no scripts, no patterns of detail. Only g, path, circle, ellipse, rect.
- The stage is black #0C0C0D. Use ONLY these colours: white #F5F5F4 (the main face of a thing), light grey #C9C9C7 (its one shaded side, a single simple shape), mid grey #6F6F6D (secondary things), dark grey #2A2A2C (large containers, insides, backgrounds of things) and #0C0C0D (eyes, holes, print). Never an accent colour; the engine adds it by repainting white parts.
- Say it with one strong silhouette. 3-10 shapes per piece, never more than 14 and under 1500 characters: a tray, bundle or crowd is one outline with four to eight members suggested inside, not every member drawn. Rounded corners, generous curves, the same confident line weight (6-8) wherever a line is needed. If a detail doesn't help recognition, leave it out.
- Things that play different roles must differ by silhouette at a glance, and by shade.
- Living things may have two small oval black eyes and nothing else on the face.

Draw every piece the film below needs, as separate <svg id="NAME" viewBox="0 0 W H" data-spots="name:x,y name:x,y"> elements. NAME is one lowercase word without digits.
- Sizes are relative to a 1600x900 film frame: a hero drawing that the camera explores is 900-1200 wide; actors that move around are 120-200; something shown by the dozen is 60-100.
- The piece stands on its bottom edge and is transparent outside its silhouette, drawn right to the edges of its viewBox (no empty margin).
- Things that move independently of each other are separate pieces (each shape of a set is its own piece). Something that only lights up, opens or disappears in place is a nested <g id="NAME-part">; parts that start invisible are named <g id="NAME-glowSOMETHING">.
- A container that holds actors has its near edge in <g id="NAME-front"> so actors sit inside it, and one spot per place.
- data-spots lists the points where other pieces sit, dock or enter, in viewBox units (a spot is where the visitor's bottom centre goes).
- Do not draw charts, axes, tick marks, arrows, labels, a background, or the mascot; the engine makes those.`);

/** The parser re-sanitizes the scaled geometry when the film mounts. */
export function fitDrawingLayout(art: string, drawings: Drawing[]): string {
  const layouts = new Map(drawings.flatMap(drawing => drawing.layout ? [[drawing.id, drawing.layout] as const] : []));
  if (!layouts.size) return art;
  return art.replace(/<svg\b[^>]*>[\s\S]*?<\/svg\s*>/g, svg => {
    const entry = Object.entries(parseFilmArt(svg))[0];
    if (!entry) return svg;
    const [id, piece] = entry;
    const layout = layouts.get(id);
    if (!layout) return svg;
    const { width, height } = layout;
    const sx = width / piece.w, sy = height / piece.h;
    const scaled = Object.fromEntries(Object.entries(piece.spots).map(([name, [x, y]]) =>
      [name, [(x * sx).toFixed(4), (y * sy).toFixed(4)]]));
    const spots = Object.entries({ ...layout.spots, ...scaled }).map(([name, [x, y]]) => `${name}:${x},${y}`).join(" ");
    const body = sx === 1 && sy === 1 ? piece.html : `<g transform="scale(${sx} ${sy})">${piece.html}</g>`;
    return `<svg id="${id}" viewBox="0 0 ${width} ${height}" data-spots="${spots}">${body}</svg>`;
  });
}

const planOf = (b: Beat) => (b as Partial<FilmBeat>).film ?? { treatment: "drawing", breath: 0.45, duringBreath: "" };

/** Returns "" when the scene needs no drawn pieces (pure maths or charts). */
export async function generateFilmArt({ drawings, beats, provider }: { drawings: Drawing[]; beats: Beat[]; provider: LLMProvider }): Promise<string> {
  if (!drawings.length) return "";
  const planned = drawings.every(d => d.layout);
  const prompt = `${artRules()}${drawings.some(d => d.layout) ? "\nOutput exactly one SVG per listed drawing ID, using that ID verbatim. Never turn a listed part into a separate SVG. Match each storyboard width, height and named spot, with the part names on nested groups. Draw the contact geometry at those coordinates." : ""}
${dataRule(["scenes"])}
${dataBlock("scenes", `Drawings wanted: ${JSON.stringify(drawings)}\nWhat happens to them:\n${beats.map((b, i) => `${i + 1}. ${b.visualIntent} Then: ${planOf(b).duringBreath}`).join("\n")}`)}
${dataReminder(["scenes"])}
At most 10 pieces. Output only the <svg> elements.`;
  const draw = async (group: Drawing[]) => {
    const others = new Set(drawings.filter(d => !group.includes(d)).map(d => d.id));
    const only = others.size ? `\nOthers are drawing the rest at the same time. Draw only: ${group.map(d => d.id).join(", ")}.` : "";
    for (let attempt = 0; attempt < 2; attempt++) {
      let text: string;
      try { text = await ask(provider, "art", prompt + only, attempt ? 240 : 45); } // one call in many hangs: ask again rather than wait
      catch (e) { if (attempt || !/timed out/i.test(String(e))) throw e; continue; }
      const pieces = (fitDrawingLayout(text, drawings).match(/<svg\b[^>]*>[\s\S]*?<\/svg\s*>/g) ?? []).filter(svg => { const [id] = Object.keys(parseFilmArt(svg)); return id && !others.has(id); });
      if (pieces.length) return pieces;
    }
    throw new Error("The drawings could not be read");
  };
  // Sizes and contact points come from the storyboard, so the pieces can be drawn side by side.
  const groups: Drawing[][] = planned ? drawings.slice(0, ART_CALLS).map((_, i) => drawings.filter((_, j) => j % ART_CALLS === i)) : [drawings];
  return (await Promise.all(groups.map(draw))).flat().join("\n");
}
const ART_CALLS = 3;

// ---- Cue sheet ----------------------------------------------------------------------------------

const mathRules = promptKnob("maths", "Animation: maths and graphs (added when a scene needs them)", String.raw`Maths (the engine computes every position, slope and number from the function, so never work them out or type them yourself)
In PLACE:
axes ID x y w h xmin xmax ymin ymax     x,y is the bottom centre of the box; the axis lines are drawn inside it
mark ID AXES value "text"               small tick on the x axis with its text under it
plot ID AXES "2x^2+1" from to           a white curve; x is the variable; + - * / ^ and sin cos exp ln sqrt are known. Add   with DOT   and it only grows as far as DOT has travelled
dot ID PLOT xvalue                      solid dot riding on the curve;  add   ring   for a hollow one
through ID DOT1 DOT2 length             the straight line through two dots, live as they move; when they meet it is the tangent
tangent ID DOT length                   the tangent at one dot, live
step ID DOT1 DOT2 "run" "climb"         the two sides of the slope triangle, parts run and rise, hidden until on
area ID PLOT from to                    shaded area under the curve
drop ID DOT                             dashed line from a dot down to the axis
num ID x y size "slope {slope LINE}"    live number: {slope LINE} {x DOT} {y DOT} {gap LINE} {area AREA}; add a digit for the decimals, {slope LINE 1}
math ID x y size "LaTeX"                typeset equation centred on x,y; size 90-120 (a character is about half that wide, so a long one needs 1000 units). Name a term with [[name|tex]], e.g. "\frac{[[top|2xh]]}{[[bot|h]]}" . Real LaTeX, single backslashes. No text sentences in it.
In STEPS:
show ID       axes and curves draw themselves, an equation writes itself
move DOT value seconds                  the dot slides along its curve; everything attached follows
morph EQ1 EQ2                           equation EQ1 turns into EQ2: terms with the same name or the same symbol travel to their new place, the rest fades. Afterwards it is still called EQ1 but looks like EQ2 and has EQ2's term names. Never show EQ2 itself
morph PLOT1 PLOT2                       the curve bends into the other function; dots and areas on it follow
light EQ.name | dim EQ.name     a term lights up, or stops being lit but stays
off EQ.name | strike EQ.name     a term disappears, or is crossed out (follow a strike with the morph that removes it)
put mascot DOT                          he stands on the dot and rides along with it
Layout: the graph gets the left or centre 60 percent, big (at least 800 wide, 600 high); the equation or number gets its own black area beside it, never on top of a curve or a line's path. Long lines leave the box, so mind what they cross. Give the same quantity the same accent in the picture and in the equation at the same moment. Do not use piece/bar/label for anything these can draw.

`);

/** One line per drawn piece: size, spots and parts, so the model stages what was actually drawn. */
export function describePieces(art: string): string {
  return Object.entries(parseFilmArt(art)).map(([id, piece]) => pieceDescription(id, piece.w, piece.h, piece.spots,
    [...piece.html.matchAll(/<g\b[^>]*\bid="([\w-]+)"/g)].map(m => m[1].replace(/^[a-z_]+-/i, "")))).join("\n");
}

function pieceDescription(id: string, width: number, height: number, spots: Record<string, [number, number]>, parts: string[]): string {
  const points = Object.entries(spots).map(([name, [x, y]]) => `${name}:${x},${y}`).join(" ");
  return `${id} ${width}x${height}${width >= 700 ? " (surroundings)" : ""}.${points ? ` spots (from its top left, unscaled): ${points}.` : ""}${parts.length ? ` parts: ${parts.join(" ")}.` : ""}`;
}

const motionRules = promptKnob("motion", "Animation (cue sheet)", `You animate a narrated, minimalist black-and-white explainer. The art is drawn and an engine does the acting: every move already has anticipation, arcs, weight and settle, and living things blink. You decide staging, timing and camera.

THE WORLD is a big black canvas; y grows downward. At zoom 1 the camera frame is 1600 wide and 900 tall. Leave the bottom 90 units of any frame empty. Different ideas may live in different areas of the world.

PIECES (natural size, scaled when placed; x,y is always the bottom centre). Parts named glow... are hidden until on.
{{pieces}}
mascot 150x200, the Tangenter: a chibi stick figure with a huge round head. Place him at scale 1.4-2 so his face reads.

Output two blocks of plain text, nothing else.

PLACE (one per line)
piece ID ART x y scale          an actor: the word piece, your own ID, then the drawing's name from the list above, like   piece first circle 400 700 1   ; the same drawing can be placed many times under different IDs
point ID x y                    a named spot
bar ID x y w h #F5F5F4          chart bar standing on x,y (white, or #6F6F6D for a quiet one)
line ID #F5F5F4 "svg path"      a line in world units, drawn on when shown (axes in #6F6F6D)
label ID x y size "text"        white text centred on x,y; size 34-56, at most 3 words
Everything is hidden until shown. No two things may overlap unless one sits in the other.

STEPS (one per line, in order)
BEAT CUE VERB ...               like   3 "the newcomer" light first   or   3 end+0.4 hide first
BEAT is a bare number. CUE is either "words" in double quotes, 1-4 consecutive words copied exactly from that beat (the move lands as they are spoken), or end+N, N seconds after the beat's last word, for what plays out in the silence.
cam x y zoom                    glide so that x,y is the centre of the frame (first step of the scene sets the opening frame; zoom 0.7-1.8)
show ID... [at ID.spot|point]   arrives; bars grow, lines are drawn
hide ID...                      leaves quietly
put ID TARGET                   hops in an arc and lands with weight; TARGET is a point, a spot written ACTOR.spot, or another actor to stand on
kick ID left|right              gets knocked up and out, tumbling away; to use it again: show ID at ...
on ID.part | off ID.part        a part appears / disappears
slide ID dx dy                  glides by this much; the mascot walks
light ID | light ID.part        its white parts turn the accent colour; dim ID turns it back
pulse ID | shake ID             draw the eye | a shudder
mood ID happy|sad|shock|wince|think|proud|cheer|carry|point    mascot acting: wince = something hurts or goes wrong, think = hand on his chin, carry = both arms up, point = a pointing stick held out to the right, its tip about one of his widths beside him
look ID TARGET                  mascot's eyes follow

Look
- Pieces marked (surroundings) are shown as quiet chalk outlines on black; everything else is an actor, a solid white shape. Few actors at once, big, with plenty of black around them. Never scale surroundings below 0.6.
- A lit part or actor is the single thing to watch, and whatever a sentence is about should be lit while it is said. A part that is only an outline (glow...) is switched on AND lit with the same cue.
- Two white actors that touch melt into one shape. Light one of them before they meet, or keep them apart.
- Actors never pass in front of labels or other actors on their way in: show them where they belong, or bring them in from the empty side.
- The mascot, when he is used, is a performer: at least 260 units tall on screen, on a surface (the top edge of a thing, a bar, the ground), close to the action, looking at it, changing mood when something happens. He is hidden again when his part is over.
- A label has 60 units of clear black around it and names what is right above it. When it stops being true, it goes.
- Bar charts: bars at most 180 wide and 350 high, the bar that matters white, the others #6F6F6D, a label under each.

{{maths}}Rhythm
- One thing moves at a time. Give each move at least 0.7 s before the next one starts, and let an important change sit still for half a second.
- Never pile several events on the same words. If a beat has more to show than its words can carry, play the rest in its silence with end+0.2, end+1.0 and so on, inside the seconds you are given.
- 2-4 steps per beat is normal. Setup steps for the same instant may share a cue.
- At most ONE thing is lit in the accent at any time; dim the old one first.
- The camera moves rarely, at most once per beat, and is still while something important happens. The subject fills at least half the frame width.
- A number or equation on screen uses only values given in the narration block below. If it gives none, show none; never make one up.
- Everything on screen must agree with the narration at every moment. Hide what the previous idea leaves behind.

`, "{{pieces}} becomes the list of drawings, {{maths}} the maths rules.");

function motionPrompt(pieces: string, beats: Beat[], spoken: string[]): string {
  const maths = beats.some(b => /math|graph/.test(planOf(b).treatment));
  const parts: Record<string, string> = { pieces: neutralize(pieces), maths: maths ? mathRules() : "" };
  // The drawn pieces must reach the model even when an edited prompt lost its {{pieces}}.
  const rules = motionRules(), text = rules.includes("{{pieces}}") ? rules : `${rules}\nPIECES\n{{pieces}}\n`;
  return `${text.replace(/\{\{(pieces|maths)\}\}/g, (_, name: string) => parts[name])}${dataRule(["narration"])}
${dataBlock("narration", beats.map((b, i) => `${i + 1}. ${spoken[i]}\n   (${planOf(b).treatment}) ${b.visualIntent}\n   silence of ${breathOf(b)} s after it: ${planOf(b).duringBreath}`).join("\n"))}
${dataReminder(["narration"])}
`;
}

const VERBS = new Set("cam show hide put kick on off slide light dim pulse shake mood look move morph strike".split(" "));

/** Undo slips models make often: "piece NAME ID" in the wrong order, and an unquoted cue that itself contains a
 *  verb ("in on two show K"), which only the narration can split, and "off" on a lit formula term, written to stop
 *  the light but leaving a hole in the formula. Everything else passes through untouched. */
export function tidySheet(sheet: string, pieces: Iterable<string>, spoken: string[]): string {
  const known = new Set([...pieces, "mascot"]);
  const norm = (w: string) => w.toLowerCase().replace(/[^a-z0-9]/g, "");
  const lines = spoken.map(say => ` ${say.split(/\s+/).map(norm).filter(Boolean).join(" ")} `);
  const maths = new Set([...sheet.matchAll(/^\s*math\s+(\S+)/gm)].map(m => m[1])), lit = new Set<string>();
  const relight = (line: string) => {
    const m = /^(\s*\d+\s+(?:"[^"]*"|end\s*\+\s*[\d.]+)\s+)(light|dim|off)\s+((\S+)\.\S+)\s*$/.exec(line);
    if (!m || !maths.has(m[4])) return line;
    if (m[2] === "light") lit.add(m[3]); else if (lit.delete(m[3])) return `${m[1]}dim ${m[3]}`;
    return line;
  };
  return sheet.replace(/```\w*/g, "").split("\n").map(line => {
    const piece = /^\s*(?:piece\s+)?(\S+)\s+([a-z][\w-]*)(\s+-?[\d.]+\s+-?[\d.]+\s+[\d.]+.*)$/.exec(line);
    if (piece && known.has(piece[1]) && !known.has(piece[2])) return `piece ${piece[2]} ${piece[1]}${piece[3]}`;
    const step = /^\s*(?:BEAT\s+)?(\d+)\.?\s+(?!")(?!end\s*\+)(\S.*)$/i.exec(line);
    if (!step) return line;
    const tokens = step[2].split(/\s+/), say = lines[Number(step[1]) - 1] ?? "";
    // The longest cue that is really spoken wins, so a verb inside the cue does not cut it short.
    let last = 0;
    tokens.forEach((t, i) => { if (i && VERBS.has(t) && say.includes(` ${tokens.slice(0, i).map(norm).filter(Boolean).join(" ")} `)) last = i; });
    return last > 0 ? `${step[1]} "${tokens.slice(0, last).join(" ")}" ${tokens.slice(last).join(" ")}` : line;
  }).map(relight).join("\n").trim();
}

export type CueSheet = { sheet: string; prompt: string };

export async function generateCueSheet({ art, drawings, beats, spoken, provider }: ({ art: string; drawings?: never } | { art?: never; drawings: Drawing[] }) & { beats: Beat[]; spoken: string[]; provider: LLMProvider }): Promise<CueSheet> {
  const pieces = drawings?.map(d => d.id) ?? Object.keys(parseFilmArt(art ?? ""));
  const description = drawings?.map(d => d.layout ? pieceDescription(d.id, d.layout.width, d.layout.height, d.layout.spots, d.parts) : "").join("\n")
    ?? describePieces(art ?? "");
  const prompt = motionPrompt(description, beats, spoken);
  for (let attempt = 0; attempt < 2; attempt++) {
    const sheet = tidySheet(await ask(provider, "motion", prompt + "Output PLACE then STEPS.", 240), pieces, spoken);
    const film = parseFilm(sheet);
    if (film.items.length && film.steps.length) return { sheet, prompt };
  }
  throw new Error("The cue sheet could not be read");
}

export function cuesStillMatch(cues: CueSheet, before: string[], after: string[]): boolean {
  if (before.length !== after.length) return false;
  const changed = new Set(after.flatMap((say, i) => say === before[i] ? [] : [i]));
  if (!changed.size) return true;
  const timing: FilmTiming = { says: after, t: after.map(say => say.split(/\s+/).map((_, i) => i)), segs: after.map(() => [0, 1]) };
  return parseFilm(cues.sheet).steps.every(step => !changed.has(step.beat) || cueAt(timing, step) !== null);
}

/** Word times on the scene WAV's clock. `t[b]` has one time per whitespace token of the spoken beat; tokens the
 *  aligner skipped sit between their neighbours. */
export function filmTiming(spoken: string[], clips: BeatAudio[], segments: { start: number; end: number }[]): FilmTiming {
  const norm = (w: string) => w.toLowerCase().replace(/[^a-z0-9']/g, "");
  let offset = 0;
  const t = spoken.map((say, b) => {
    const { words, duration } = clips[b];
    let next = 0;
    const times = say.split(/\s+/).filter(Boolean).map(token => {
      const at = words.findIndex((w, i) => i >= next && i < next + 4 && norm(w.word) === norm(token));
      if (at < 0) return undefined;
      next = at + 1;
      return offset + words[at].start;
    });
    let previous = segments[b].start;
    const filled = times.map((time, i) => {
      if (time === undefined) {
        const ahead = times.findIndex((x, j) => j > i && x !== undefined);
        const until = ahead < 0 ? segments[b].end : times[ahead]!;
        time = previous + (until - previous) / ((ahead < 0 ? times.length : ahead) - i + 1);
      }
      return previous = time;
    });
    offset += duration;
    return filled.map(x => Math.round(x * 1000) / 1000);
  });
  return { says: spoken, t, segs: segments.map(s => [s.start, s.end]) };
}

// ---- Repairs ------------------------------------------------------------------------------------

/** Apply "- old / + new / = anchor" line edits. Unknown anchors are skipped, so a bad edit cannot damage the sheet. */
export function applyEdits(sheet: string, edits: string): { sheet: string; applied: number } {
  const lines = sheet.split("\n");
  const same = (s: string) => s.trim().replace(/\s+/g, " ");
  let at: number | undefined, applied = 0;
  for (const edit of edits.split("\n")) {
    const m = /^\s*([-+=])\s+(.*)$/.exec(edit);
    if (!m) continue;
    if (m[1] === "+") {
      if (at === undefined) continue;
      lines.splice(at++, 0, m[2].trim());
      applied++;
      continue;
    }
    const found = lines.findIndex(line => same(line) === same(m[2]));
    at = found < 0 ? undefined : found;
    if (found < 0) continue;
    if (m[1] === "-") { lines.splice(found, 1); applied++; } else at = found + 1;
  }
  return { sheet: lines.join("\n"), applied };
}

const repairRules = promptKnob("repair", "Repairs", `Things you may use to fix them: bigger scale for small pieces, closer or better centred camera, moving labels, hiding leftovers, starting an action earlier. Moving parts can only be faded, not moved. The mascot sitting on or riding a graph is fine if he covers nothing important.
Output only edits, one per line, nothing else:
- <exact existing line>        removes it
+ <new line>                   put it directly after the line it replaces or follows; a + line goes where the previous - line was, or after a line quoted as = <exact existing line>
Fix the worst problems; do not rewrite the scene.`);

/** One round of targeted edits for concrete problems. Returns the old sheet when the answer is unusable. */
export async function repairCueSheet({ cues, notes, provider }: { cues: CueSheet; notes: string[]; provider: LLMProvider }): Promise<string> {
  if (!notes.length) return cues.sheet;
  const edits = await ask(provider, "repair", `${cues.prompt}
You already wrote this cue sheet:
${dataBlock("previous_answer", cues.sheet)}
A geometry check and a supervisor who watched it found these problems (some notes may be mistaken; use your judgement, and keep what already works):
${neutralize(notes.slice(0, 24).join("\n"))}
${repairRules()}`, 180);
  const next = applyEdits(cues.sheet, edits);
  const film = parseFilm(next.sheet);
  return next.applied && film.items.length && film.steps.length ? next.sheet : cues.sheet;
}

const reviewRules = promptKnob("review", "Visual check", `You are the last check before release. List only mistakes a viewer would notice: something said that is not shown, a thing in the wrong place, a subject that is tiny, off to one side or cropped by the frame edge, labels touching things or covered, leftovers from an earlier idea, a sentence contradicted by the picture. Be concrete. At most 8 lines, worst first, each: TIME | what is wrong | what it should look like. If nothing is wrong answer OK.`);

/** The supervisor: a cheap vision model looks at frames of the finished scene and lists what a viewer would notice. */
export async function reviewFrames({ image, beats, timing, provider }: { image: string; beats: Beat[]; timing: FilmTiming; provider: LLMProvider }): Promise<string[]> {
  const answer = await ask(provider, "check", `The image shows frames of an animated explainer, each with its time above it. The look is meant to be minimal: cream shapes and quiet olive-grey outlines on black, one red accent. The bottom strip is left empty on purpose.
${dataRule(["narration"])}
${dataBlock("narration", beats.map((b, i) => `${timing.segs[i][0].toFixed(1)}-${timing.segs[i][1].toFixed(1)} s: ${timing.says[i]} [${b.visualIntent} Then: ${planOf(b).duringBreath}]`).join("\n"))}
${dataReminder(["narration"])}
${reviewRules()}`, 120, { images: [image], system: undefined });
  return answer.split("\n").map(line => line.trim()).filter(line => line.split("|").length >= 3).slice(0, 8);
}

// ---- One scene, start to finish -----------------------------------------------------------------

/** On-screen numbers that neither the narration nor the source states. Axis ticks and {live} numbers are computed, so
 *  they pass. In an equation without variables even small numbers are facts; elsewhere "2x" may use its small ones. */
export function inventedNumbers(sheet: string, support: number[]): { id: string; numbers: string[] }[] {
  return parseFilm(sheet).items.flatMap(item => {
    if (item.kind !== "label" && item.kind !== "num" && item.kind !== "math") return [];
    const text = item.kind === "math"
      ? (item.tex ?? "").replace(/\[\[[^|\]]*\|/g, " ").replace(/\\[a-zA-Z]+|[{}\]]/g, " ")
      : (item.text ?? "").replace(/\{[^}]*\}/g, " ");
    const plain = item.kind === "math" && !/[a-zA-Z]/.test(text);
    const numbers = plain ? numbersIn(text).filter(n => !supported(n, support)).map(n => n.raw) : unsupportedNumbers(text, support);
    return numbers.length ? [{ id: item.id, numbers: [...new Set(numbers)] }] : [];
  });
}

/** Keep these things off the screen: drop them from every show, and drop morphs that would reveal them. */
export function neverShow(sheet: string, ids: string[]): string {
  const gone = new Set(ids);
  return sheet.split("\n").flatMap(line => {
    const step = /^(\s*\d+\.?\s+(?:"[^"]*"|end\S*)\s+)(show|morph)\s+(.*)$/.exec(line);
    if (!step) return [line];
    const words = step[3].split(/\s+/), at = words.indexOf("at"), names = at < 0 ? words : words.slice(0, at);
    if (!names.some(name => gone.has(name))) return [line];
    const left = step[2] === "show" ? names.filter(name => !gone.has(name)) : [];
    return left.length ? [`${step[1]}show ${[...left, ...(at < 0 ? [] : words.slice(at))].join(" ")}`] : [];
  }).join("\n");
}

const unusable = (notes: string[]) => notes.filter(n => /^(unreadable|unknown|cue not spoken|bad cam|cannot|no )/.test(n)).length;

export const filmTex = (sheet: string) =>
  prepareFilmTex(parseFilm(sheet).items.flatMap(item => item.kind === "math" && item.tex ? [item.tex] : []));

/** Turn a cue sheet into a playable scene: tidy geometry first, then (when there is time) the supervisor's notes. */
export async function finishFilm({ cues, art, beats, drawings = [], timing, tools, provider, review, reviewBudgetMs, localEdits, opening, source }: {
  cues: CueSheet; art: string; beats: Beat[]; drawings?: Drawing[]; timing: FilmTiming; tools: FilmTools; provider: LLMProvider; review: boolean;
  reviewBudgetMs?: () => number; localEdits?: boolean; opening?: boolean;
  /** Section text on-screen numbers are checked against, beside the narration. */
  source: string;
}): Promise<FilmScene> {
  const make = async (sheet: string): Promise<FilmScene> => ({
    sheet, art, timing, tex: await filmTex(sheet), plan: { beats, drawings },
  });
  const support = supportSet(source, ...timing.says);
  const inspect = async (film: FilmScene) => [
    ...inventedNumbers(film.sheet, support).map(({ id, numbers }) => `${id} shows ${numbers.join(", ")}, which neither the narration nor the source says: use their numbers or remove it`),
    ...await tools.inspect(film),
  ];
  let film = await make(cues.sheet);
  let notes = await inspect(film);
  if (localEdits && notes.length) {
    const noteKey = (note: string) => note.replace(/ \(.* s, \d+ frames\)$/, "");
    const tryLocal = async (sheet: string) => {
      if (sheet === film.sheet) return false;
      const next = await make(sheet), left = await inspect(next);
      const previous = new Set(notes.map(noteKey));
      if (left.length >= notes.length || left.some(note => !previous.has(noteKey(note)))) return false;
      film = next;
      notes = left;
      return true;
    };
    await tryLocal(snapFilmCues(film.sheet, timing));
    await tryLocal(readableFilmText(film.sheet, notes));
    for (const alternatives of [labelAlternatives, mascotAlternatives]) {
      for (const candidate of alternatives(film.sheet, notes)) {
        if (await tryLocal(candidate)) break;
      }
    }
  }
  // A repair is kept only when it leaves no more geometry problems than before, so it can never make a scene worse.
  const repair = async (wanted: string[], allowed: number, repairProvider = provider, signal?: AbortSignal) => {
    try {
      const sheet = await repairCueSheet({ cues: { ...cues, sheet: film.sheet }, notes: wanted, provider: repairProvider });
      if (sheet === film.sheet) return;
      const next = await make(sheet), left = await inspect(next);
      if (!signal?.aborted && left.length <= allowed && unusable(left) <= unusable(notes)) { film = next; notes = left; }
    } catch (e) { devlog(`film: repair skipped (${String(e).slice(0, 80)})`); }
  };
  const textIds = new Set(parseFilm(film.sheet).items.filter(item => ["label", "num", "math"].includes(item.kind)).map(item => item.id));
  const repairNotes = localEdits && opening ? notes.filter(note => {
    const overlap = /^(\S+) overlaps (\S+) \(/.exec(note);
    return !overlap || textIds.has(overlap[1]) || textIds.has(overlap[2]);
  }) : notes;
  // Work that only polishes the scene stops when playback needs it.
  const inTime = async (what: string, work: (provider: LLMProvider, signal: AbortSignal) => Promise<void>) => {
    const budget = reviewBudgetMs?.() ?? Infinity;
    const controller = new AbortController();
    const bounded: LLMProvider = {
      complete: (prompt, options) => provider.complete(prompt, { ...options, signal: controller.signal }),
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (budget <= 0) controller.abort();
      else if (Number.isFinite(budget)) await Promise.race([
        new Promise<void>(resolve => { timer = setTimeout(() => { controller.abort(); resolve(); }, budget); }),
        work(bounded, controller.signal),
      ]);
      else await work(bounded, controller.signal);
      if (controller.signal.aborted) devlog(`film: ${what} skipped (playback deadline)`);
    } catch (e) {
      devlog(`film: ${what} skipped (${String(e).slice(0, 80)})`);
    } finally { clearTimeout(timer); }
  };
  if (repairNotes.length && autoRepair()) {
    // The opening has no deadline, and a scene with broken steps or many flaws is worth waiting for.
    if (opening || unusable(notes) || notes.length > 3) await repair(repairNotes, notes.length - 1);
    else await inTime("small repair", (bounded, signal) => repair(repairNotes, notes.length - 1, bounded, signal));
  }
  if (unusable(notes) > parseFilm(film.sheet).steps.length / 4) throw new Error(`Cue sheet has ${notes.length} problems: ${notes[0]}`);
  if (review) await inTime("visual check", async (bounded, signal) => {
    const image = await tools.frames(film);
    if (!image || signal.aborted) return;
    const seen = await reviewFrames({ image, beats, timing, provider: bounded });
    if (seen.length && !signal.aborted) await repair([...notes, ...seen], notes.length, bounded, signal);
  });
  const invented = inventedNumbers(film.sheet, support);
  if (invented.length) {
    devlog(`film: removed invented number(s) ${invented.map(i => i.numbers.join(", ")).join("; ")}`);
    film = await make(neverShow(film.sheet, invented.map(i => i.id)));
  }
  if (notes.length) devlog(`film: ${notes.length} note(s) left: ${notes.slice(0, 3).join("; ")}`);
  return film;
}

/** Make a finished scene again from its storyboard, with today's prompts and models: only the animation, or the drawings too. */
export async function remakeFilm({ film, provider, source, tools, redraw }: { film: FilmScene; provider: LLMProvider; source: string; tools: FilmTools; redraw: boolean }): Promise<FilmScene> {
  if (!film.plan) throw new Error("This scene was made before storyboards were saved, so it can't be made again. You can still edit it.");
  const { beats, drawings } = film.plan;
  const art = redraw ? await generateFilmArt({ drawings, beats, provider }) : film.art;
  const cues = await generateCueSheet({ art, beats, spoken: film.timing.says, provider });
  return finishFilm({ cues, art, beats, drawings, timing: film.timing, tools, provider, review: false, source });
}
