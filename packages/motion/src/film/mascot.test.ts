import { describe, expect, it } from "vitest";
import { act, armJoints, BONE, change, drawMascot, legJoints, LOADERS, LOOKS, STATES, type State } from "./mascot";

const names = Object.keys(STATES) as State[], far = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const times = Array.from({ length: 24 }, (_, i) => i * .13);

describe("the mascot", () => {
  it("never stretches an arm or a leg, in any state or on the way between two", () => {
    for (const a of names) for (const b of names) for (const k of [0, .3, .6, 1]) {
      const pose = change(STATES[a](.4), STATES[b](.9), k);
      for (const front of [true, false]) {
        const arm = armJoints(pose, front), leg = legJoints(pose, front);
        expect(far(arm.a, arm.b)).toBeCloseTo(BONE.arm); expect(far(arm.b, arm.c)).toBeCloseTo(BONE.fore);
        expect(far(leg.a, leg.b)).toBeCloseTo(BONE.thigh, 1); expect(far(leg.b, leg.c)).toBeCloseTo(BONE.shin, 1);
      }
    }
  });
  it("holds raised hands beside his head, where they can be seen", () => {
    for (const name of ["shock", "cheer"] as const) for (const t of times) {
      const pose = STATES[name](t);
      for (const front of [true, false]) {
        const [x, y] = armJoints(pose, front).c, middle = 75 + pose.x;
        expect(Math.abs(x - middle)).toBeGreaterThan(34); expect(y - pose.y - (pose.hip - 158)).toBeLessThan(118);
      }
    }
  });
  it("moves without jumps through a film: moods, a walk to the left, a jump", () => {
    const at = (time: number) => {
      const moods = [["shock", 1], ["sad", 2], ["wince", 2.2], ["happy", 3], ["point", 6]].map(([name, at]) => ({ name: name as string, at: at as number })).filter(m => m.at <= time);
      return act({ time, moods, ...(time > 4 ? { walk: { at: 4, lasts: 1.2, total: -200, far: -200 * Math.min(1, (time - 4) / 1.2) } } : {}), ...(time > 7 ? { leap: { at: 7, lasts: .55 } } : {}) });
    };
    let before = at(0);
    for (let t = 1 / 60; t < 8.5; t += 1 / 60) {
      const now = at(t);
      for (const front of [true, false]) if (Math.abs(t - 2.2) > .02) expect(far(armJoints(now.pose, front).c, armJoints(before.pose, front).c), `hand at ${t.toFixed(2)}`).toBeLessThan(15);
      if (now.flip !== before.flip) expect(Math.abs(now.pose.face.x + 9)).toBeLessThan(2.5); // mirrored only while he faces us
      before = now;
    }
    expect(at(4.6).flip).toBe(true); expect(at(6).flip).toBe(false);
  });
  it("draws every state, look and loading face with finite points", () => {
    for (const look of Object.values(LOOKS)) for (const t of times) {
      const shapes = [...names.flatMap(n => drawMascot(STATES[n](t), look)), ...Object.values(LOADERS).flatMap(l => l(t, look))];
      expect(shapes.every(s => s.points.length > 2 && s.points.flat().every(Number.isFinite))).toBe(true);
    }
  });
  it("still plays the moods of films made before", () => {
    for (const name of ["happy", "shock", "wince", "carry", "point", "flat", "no such mood"]) expect(() => act({ time: 2, moods: [{ name, at: 1 }] })).not.toThrow();
  });
});
