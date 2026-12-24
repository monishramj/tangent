import type { Film, FilmStep } from "./parse";
import type { FilmArt } from "./art";
import type {
  Camera,
  Effect,
  FilmEvent,
  FilmTiming,
  ItemPose,
  LiveItem,
  Target,
} from "./state";
import { clamp as cl, ease as E, lerp } from "./geometry";
import { dotAt } from "./math";
const normaliseWord = (word: string) =>
  word.toLowerCase().replace(/[^a-z0-9]/g, "");
export function cueAt(timing: FilmTiming, step: FilmStep): number | null {
  const endOffset = /^end\s*\+\s*([\d.]+)$/.exec(step.cue);
  if (endOffset && Number.isFinite(+endOffset[1])) {
    const segment = timing.segs[step.beat],
      nextSegment = timing.segs[step.beat + 1];
    return segment
      ? Math.min(
          segment[1] + +endOffset[1],
          nextSegment ? Math.max(segment[1], nextSegment[0] - 0.3) : 1e9,
        )
      : null;
  }
  const spokenWords = (timing.says[step.beat] || "")
      .split(/\s+/)
      .map(normaliseWord),
    cueWords = step.cue.split(/\s+/).map(normaliseWord).filter(Boolean);
  if (!cueWords.length) return null;
  for (let i = 0; i + cueWords.length <= spokenWords.length; i++)
    if (cueWords.every((word, offset) => spokenWords[i + offset] === word))
      return timing.t[step.beat]?.[i] ?? null;
  return null;
}

export function createPose(
  film: Film,
  items: LiveItem[],
  art: FilmArt,
  timing: FilmTiming,
  by: Record<string, LiveItem>,
  problems: string[],
  reducedMotion: boolean,
) {
  const cameraCues: (Camera & { at: number })[] = [],
    effects: Effect[] = [],
    busyUntil: Record<string, number> = Object.create(null),
    impactAt: Record<string, number> = Object.create(null);
  let cueKey = "",
    cueEnd = 0;
  const resolveTarget = (address: string): Target | null => {
    if (by[address]?.kind === "dot") {
      const target: Target = (time) => dotAt(by[address], time);
      target.live = true;
      return target;
    }
    if (Object.prototype.hasOwnProperty.call(film.points, address))
      return () => film.points[address];
    const spotMatch = /^(\w+)\.(\w+)$/.exec(address || "");
    if (
      spotMatch &&
      by[spotMatch[1]] &&
      art[by[spotMatch[1]].piece]?.spots?.[spotMatch[2]]
    ) {
      const item = by[spotMatch[1]],
        pieceArt = art[item.piece],
        [spotX, spotY] = pieceArt.spots[spotMatch[2]];
      return (time) => {
        const state = pose(item, time);
        return {
          x: state.x + (spotX - pieceArt.w / 2) * item.s,
          y: state.y + (spotY - pieceArt.h) * item.s,
        };
      };
    }
    if (by[address]) {
      const target: Target = (time) => {
        const item = by[address],
          s = pose(item, time);
        return {
          x: s.x,
          y:
            s.y -
            (item.piece === "belt"
              ? 90 * item.s
              : (item.h || 0) *
                item.s *
                (item.piece === "mascot"
                  ? lerp(
                      0.93,
                      s.mood === "flat" ? 0.8 : 0.93,
                      cl((time - s.moodAt) / 0.25),
                    )
                  : 0.93)),
        };
      };
      target.live = by[address].piece === "mascot";
      return target;
    }
    const coordinateMatch = /^(-?[\d.]+),(-?[\d.]+)$/.exec(address || "");
    if (coordinateMatch)
      return () => ({ x: +coordinateMatch[1], y: +coordinateMatch[2] });
    return null;
  };
  for (const step of film.steps) {
    let at = cueAt(timing, step);
    if (at == null || !Number.isFinite(at) || at > 1800) {
      problems.push("cue not spoken: " + step.line);
      continue;
    }
    {
      const endCue = /^end\s*\+/.test(step.cue);
      at = Math.max(
        0,
        at -
          (endCue
            ? 0
            : step.verb === "put"
              ? 0.42
              : step.verb === "cam"
                ? 0.35
                : 0.12),
      );
    }
    if (step.verb === "cam") {
      let [a, b, c] = step.args
        .join(" ")
        .replace(",", " ")
        .split(/\s+/)
        .map(Number);
      if ([a, b, c].some((v) => !Number.isFinite(v))) {
        problems.push("bad cam: " + step.line);
        continue;
      }
      cameraCues.push({ at, x: a, y: b, z: cl(c, 0.5, 2.2) });
      continue;
    }
    const atIndex = step.args.indexOf("at"),
      ids =
        step.verb === "show"
          ? atIndex > 0
            ? step.args.slice(0, atIndex)
            : step.args.filter((x) => by[x] || x === step.args[0])
          : [
                "hide",
                "pulse",
                "on",
                "off",
                "shake",
                "light",
                "dim",
                "strike",
              ].includes(step.verb)
            ? step.args
            : [step.args[0]],
      cueTime = at;
    let groupIndex = 0;
    for (const raw of ids) {
      const [id, part = ""] = (raw || "").split("."),
        item = by[id];
      if (!item || item.kind === "none") {
        problems.push("unknown " + raw + ": " + step.line);
        continue;
      }
      const key = step.beat + step.cue;
      if (key !== cueKey) {
        cueKey = key;
        cueEnd = 0;
      }
      at = cueTime + (ids.length > 1 ? groupIndex++ * 0.07 : 0);
      if (
        step.verb === "put" ||
        step.verb === "kick" ||
        (step.verb === "show" && atIndex > 0)
      )
        at = Math.max(
          at,
          Math.min(
            cueTime + 1.6,
            Math.max(
              busyUntil[id] || 0,
              step.verb === "put" ? busyUntil[step.args[1]] || 0 : 0,
              step.verb === "kick" ? impactAt[id] || 0 : 0,
            ),
          ),
        );
      if (step.verb === "on" || step.verb === "off" || step.verb === "mood")
        at = Math.max(
          at,
          Math.min(cueTime + 1.6, step.verb === "off" ? 0 : cueEnd),
        );
      if (step.verb === "put") {
        busyUntil[id] = at + 0.5;
        cueEnd = at + 0.5;
        if (by[step.args[1]]) impactAt[step.args[1]] = at + 0.47;
        effects.push({ at: at + 0.53, item: item, kind: "puff" });
      }
      if (step.verb === "kick") {
        effects.push({ at, item: item, kind: "burst" });
        busyUntil[id] = at + 0.15;
      }
      if (step.verb === "show" && atIndex > 0) busyUntil[id] = at + 0.22;
      const event: FilmEvent = { verb: step.verb, at, part, args: step.args };
      if (step.verb === "put" || step.verb === "look") {
        event.target = resolveTarget(step.args[1]) ?? undefined;
        if (!event.target) {
          problems.push("unknown target: " + step.line);
          continue;
        }
      }
      if (step.verb === "show" && atIndex > 0) {
        event.target = resolveTarget(step.args[atIndex + 1]) ?? undefined;
        if (!event.target) {
          problems.push("unknown target: " + step.line);
          continue;
        }
      }
      if (step.verb === "morph") {
        event.morph = by[step.args[1]];
        if (
          !event.morph ||
          event.morph.kind !== item.kind ||
          !["math", "plot"].includes(item.kind)
        ) {
          problems.push("cannot morph: " + step.line);
          continue;
        }
        if (item.kind === "math") Object.assign(item.parts, event.morph.parts);
      }
      if (
        step.verb === "move" &&
        (item.kind !== "dot" ||
          !Number.isFinite(+step.args[1]) ||
          Math.abs(+step.args[1]) > 20000)
      ) {
        problems.push("cannot move: " + step.line);
        continue;
      }
      if (
        (step.verb === "on" || step.verb === "off") &&
        !(item.parts && item.parts[part])
      ) {
        problems.push("unknown part: " + step.line);
        continue;
      }
      item.events.push(event);
    }
  }
  items.forEach(
    (item) => item.events && item.events.sort((a, b) => a.at - b.at),
  );
  items.forEach((item) => {
    const firstAppearance = (item.events || []).find((event) =>
      ["show", "put"].includes(event.verb),
    );
    if (firstAppearance) item.firstShownAt = firstAppearance.at;
  });
  cameraCues.sort((a, b) => a.at - b.at);
  if (cameraCues[0]) cameraCues[0].at = -9;

  const active = new Set<LiveItem>();
  let remainingTargets = 128;
  function pose(item: LiveItem, time: number): ItemPose {
    const state: ItemPose = {
      x: item.x,
      y: item.y,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 0,
      reveal: 0,
      parts: Object.create(null),
      mood: "happy",
      look: null,
      moodAt: -9,
    };
    if (active.size === 0) remainingTargets = 128;
    if (active.has(item) || remainingTargets-- <= 0) return state;
    active.add(item);
    try {
      for (const event of item.events) {
        if (event.at > time) break;
        const elapsed = time - event.at,
          progressAfter = (d: number) => cl(elapsed / d);
        let progress;
        if (event.verb === "show") {
          if (event.target) {
            const target = event.target(event.at);
            state.x = target.x;
            state.y = target.y;
          }
          state.rotation = 0;
          progress = progressAfter(0.5);
          state.opacity = cl(elapsed / 0.1);
          const popScale = [
            "bar",
            "line",
            "math",
            "axes",
            "mark",
            "plot",
            "through",
            "tangent",
            "step",
            "area",
            "drop",
          ].includes(item.kind)
            ? 1
            : E.back(progress);
          state.scaleX = popScale * lerp(1.12, 1, progress);
          state.scaleY = popScale;
          state.reveal =
            E.io(progressAfter(item.kind === "line" ? 0.7 : 0.8)) +
            (item.kind === "bar"
              ? Math.sin(progressAfter(1.1) * Math.PI * 3) *
                0.035 *
                (1 - progressAfter(1.1))
              : 0);
        }
        if (event.verb === "hide") {
          progress = progressAfter(0.28);
          state.opacity *= 1 - progress;
          state.scaleX *= 1 - 0.25 * E.inn(progress);
          state.scaleY *= 1 - 0.25 * E.inn(progress);
        }
        if (event.verb === "put" && event.target) {
          const duration = 0.55,
            target = event.target(
              event.target.live
                ? Math.max(time, event.at + duration)
                : event.at + duration,
            );
          progress = progressAfter(duration);
          if (state.opacity < 1 && progress < 1)
            state.opacity = Math.max(state.opacity, cl(elapsed / 0.1));
          const arcHeight = Math.max(
              90,
              Math.min(320, Math.abs(target.x - state.x) * 0.28 + 90),
            ),
            flight = cl((elapsed - 0.09) / (duration - 0.09)),
            popScale = E.io(flight) * 0.35 + flight * 0.65;
          const initialY = state.y;
          state.x = lerp(state.x, target.x, popScale);
          state.y =
            lerp(initialY, target.y, flight) -
            Math.sin(flight * Math.PI) * arcHeight * (1 - 0.2 * flight);
          state.rotation =
            Math.sin(flight * Math.PI) * 7 * Math.sign(target.x - item.x || 1);
          if (elapsed < 0.09) {
            state.scaleY *= 1 - 0.14 * (elapsed / 0.09);
            state.scaleX *= 1 + 0.1 * (elapsed / 0.09);
          } else if (progress < 1) {
            state.scaleY *= 1.07;
            state.scaleX *= 0.95;
          } else {
            const sinceLanding = elapsed - duration,
              landingBounce =
                Math.exp(-sinceLanding * 10) *
                Math.cos(sinceLanding * 24) *
                0.13;
            state.scaleY *= 1 - landingBounce;
            state.scaleX *= 1 + landingBounce * 0.8;
          }
        }
        if (event.verb === "kick") {
          const direction = event.args[1] === "left" ? -1 : 1,
            duration = 1.25;
          progress = progressAfter(duration);
          state.x += direction * 620 * progress;
          state.y += -760 * progress + 1080 * progress * progress;
          state.rotation += direction * 520 * progress;
          state.opacity *= 1 - cl((progress - 0.72) / 0.28);
          if (progress >= 1) state.opacity = 0;
        }
        if (event.verb === "slide") {
          progress = progressAfter(
            Math.max(0.8, Math.abs(+event.args[1] || 0) / 420),
          );
          progress = item.piece === "mascot" ? progress : E.io(progress);
          state.x += (+event.args[1] || 0) * progress;
          state.y += (+event.args[2] || 0) * progress;
        }
        if (event.verb === "pulse") {
          progress = progressAfter(0.6);
          const popScale = Math.sin(progress * Math.PI) * 0.1;
          state.scaleX *= 1 + popScale;
          state.scaleY *= 1 + popScale;
        }
        if (event.verb === "shake") {
          progress = progressAfter(0.55);
          state.x += Math.sin(progress * 32) * 11 * (1 - progress);
        }
        if (event.verb === "on" || event.verb === "off") {
          state.parts[event.part] = {
            on: event.verb === "on",
            progress:
              event.at <= (item.firstShownAt ?? 1e9) + 0.12
                ? 1
                : E.io(progressAfter(0.35)),
            was: state.parts[event.part]?.on,
            at: event.at,
          };
        }
        if (event.verb === "light" || event.verb === "dim")
          (state.lighting ??= Object.create(null) as NonNullable<
            ItemPose["lighting"]
          >)[event.part || "*"] = {
            on: event.verb === "light",
            progress: E.io(progressAfter(0.3)),
            was: !!state.lighting?.[event.part || "*"]?.on,
          };
        if (event.verb === "mood") {
          state.mood = event.args[1];
          state.moodAt = event.at;
        }
        if (event.verb === "look") state.look = event;
      }
      return state;
    } finally {
      active.delete(item);
    }
  }
  function camAt(time: number): Camera {
    let camera = { x: 800, y: 450, z: 1 };
    cameraCues.forEach((cue, i) => {
      if (cue.at > time) return;
      const nextCue = cameraCues[i + 1],
        duration = Math.min(
          1.25,
          nextCue ? Math.max(0.45, nextCue.at - cue.at) : 1.25,
        ),
        progress = E.io(cl((time - cue.at) / duration));
      const dip =
        1 -
        Math.sin(progress * Math.PI) *
          Math.min(0.16, Math.hypot(cue.x - camera.x, cue.y - camera.y) / 9000);
      camera = {
        x: lerp(camera.x, cue.x, progress),
        y: lerp(camera.y, cue.y, progress),
        z: lerp(camera.z, cue.z, progress) * dip,
      };
    });
    const lastCue = cameraCues.filter((cue) => cue.at <= time).pop(),
      sinceCue = time - (lastCue ? Math.max(0, lastCue.at) : 0);
    if (!reducedMotion) camera.z *= 1 + 0.018 * (1 - Math.exp(-sinceCue / 5));
    return camera;
  }

  return { cam: cameraCues, fx: effects, pose, camAt };
}
