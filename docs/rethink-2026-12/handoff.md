# Rethink handoff (2026-12-23)

Approved: chalk look, maths style, voice direction, library views. Commits to `ui/desktop-revamp` are allowed; no push, never main.

## Done (2026-12-23)
1. Engine port reviewed: accent bug fixed, 120 frames match the prototype exactly.
2. Earlier work committed.
3. Haiku against Sonnet on the cue sheet (effort low, one-minute scenes): Sonnet 52 s, about $0.09, clean. Haiku 74-293 s, $0.015-0.035, tells the story but leaves shapes behind and covers labels; it can be slower than playback. Switching its thinking off did not work (`MAX_THINKING_TOKENS=0` is ignored). Whole pipeline on one model, first scene ready: Sonnet 125 s with correct, clear pictures; Haiku 157-159 s with thin ones. Decided: Sonnet for script and animation, Haiku for the rest.
4. App generation: `src/gen/film.ts`, `buildFilm` in `streamVideo.ts`, `src/film/FilmStage.tsx`, saved videos, per-beat pauses, model choice in Settings. On-screen numbers are checked against narration and source.

5. Letters are chalk too, a little calmer than the drawings.
6. Developer panel: prompts, variables, live scene editing, AI calls and the log, without a rebuild. "Animate again" has not been run on a live model yet.

## Next, in order
5. First scene: drawings run beside the fact check, voice beside the cue sheet, no visual check for scene 1. Measured live on Haiku: 157 s (script 21, drawings 31, cue sheet 74, repair 31). The cue sheet is the slow part.
6. Voice: compare Phonon 31M, ZONOS3-Mini and Caramel 2 on the same narration and let the owner listen (NeuTTS Mini 1 needs a gated download and caps free commercial use at $1M a year). If Caramel still wins: run `voice/caramel-speed-test.ipynb` on a Colab GPU (the owner has to do this) and report the last table. Then make the training set and train the small model (tiny-voca recipe), then replace Pocket and the aligner.
7. Generate a film with several scenes (only one-scene films were run live) and see whether playback stalls between scenes.
8. Last, once everything else is done (owner's wish): play a film in the real app (WKWebView): sound, seeking, pausing, asking the tutor, reopening a saved video, and smoothness. One frame costs about 2 ms to draw, but Orca's tab throttles any canvas (a trivial one got 26 fps), so smoothness could not be judged there.

## Decision: model choice (2026-12-23)
Settings lets people pick any model their provider offers (Haiku, Sonnet, Opus, Codex models). One picker for the whole video by default (Haiku, with Sonnet for script and animation), with an optional "Advanced" part that sets a model per step: script, drawings, animation, visual check, repairs. Show a rough cost per minute only for models we measured. Extend the allowlists in `llm.rs` and `claudeCli.ts` together. Never switch models silently.

## Film latency measurements

The live benchmark uses three original sections about a retractable pen, a drying glaze, and secant slopes. The pen baseline delivered its first scene in 125.0 s (script 18.6 s, drawings 39.2 s, fact check 5.2 s, voice 10.9 s, cue sheet 43.0 s, repair 24.0 s). The glaze baseline delivered in 99.6 s. Some of those stages overlap. The pipeline now logs scene readiness and the corresponding deadline for continuous playback.

The five-scene experiment finished scenes at 109.2, 76.4, 149.2, 163.9 and 198.6 seconds after the request. Continuous normal-speed playback starting at first readiness would need them at 109.2, 130.2, 149.5, 180.6 and 222.4 seconds. Scene 3 had 0.3 seconds of modeled slack and its visual review timed out. This measures availability in the generator. The native player and its rendering lead time still need a live check.

The shorter pen opener pilot was ready at 91.9 seconds. Adding the drawing contract brought a separate pen pilot to 66.4 seconds, with one full cue rewrite after the artist split a single promised drawing into multiple SVG IDs. A fixed-grid replay of the same cue prompt was 16.0 seconds versus 17.9 seconds for the original call, with a smaller pen and a less apparent retraction. Setting the documented thinking limit to zero still produced 1,456 thinking tokens. Neither cue experiment was adopted. [Claude Code environment variables](https://code.claude.com/docs/en/env-vars#environment-variables)

Speculative voice and cues ran while the glaze fact check was in flight. That pilot delivered at 71.0 seconds, with art and repair accounting for most of the remaining time. In the maths pair, readiness moved from 108.2 to 84.1 seconds and API-equivalent model cost rose from $0.239 to $0.325 per minute. The first curve showed only one side and a zoom clipped its title. The four implemented changes remain developer-mode experiments. The acceptance targets for startup, picture quality and cost have not been met.

With the storyboard prompted to use the engine for maths, the repeat finished its first scene in 41.2 s and cost $0.295 per minute, 23% above the measured $0.239 maths baseline. The latest three section results were pen 125.0 → 34.7 s, glaze 99.6 → 53.5 s and maths 108.2 → 41.2 s. The pen's second scene was 5.4 s late. Run lengths in seconds were pen 47.48 → 61.82, glaze 55.92 → 55.20 and maths 51.30 → 65.23. The ramp preserves the prompt's duration budget, with substantial changes in the actual spoken lengths for two sections. The first two baseline runs logged call times and lacked model usage metadata.

Matched frames at 2, 5, 8, 11, 14, 17, 20, 23, 26, 29, 32 and 35 s show weaker pen continuity at the scene cut, and the maths repeat leaves the negative side of the parabola offscreen until the second scene. The newer glaze sequence makes the light scattering clearer. The planned-versus-drawn cue replays used the identical finished art and voice for each section. The drawn-geometry pen replay used smaller art and the drawn-geometry glaze replay briefly left the mascot alone. The planned maths replay showed both arms of the curve from the start. These samples did not establish a consistent picture-quality improvement from switching off the wait for the SVGs.

A second five-scene run started playback at 52.7 s and used $0.215 of API-equivalent model cost per minute. Its scene readiness times were 52.4, 72.7, 96.0, 123.2 and 163.0 s. The corresponding continuous-playback deadlines were 52.4, 72.9, 96.2, 123.4 and 163.1 s. In the muted preview at normal speed the next audio started at each boundary without a queue wait. The fifth picture appeared 1.2 s after that scene's audio started in the preview harness. This shows the generator meeting the availability deadlines on this run, with visual presentation still requiring verification in the native player.
