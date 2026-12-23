import type { LiveItem } from "./state";
import { clamp, ease, lerp } from "./geometry";

export function screenX(axes: LiveItem, value: number): number {
  return (
    axes.x - axes.w / 2 + ((value - axes.x0) / (axes.x1 - axes.x0)) * axes.w
  );
}

export function screenY(axes: LiveItem, value: number): number {
  return axes.y - ((value - axes.y0) / (axes.y1 - axes.y0)) * axes.h;
}

export function functionAt(plot: LiveItem, time: number) {
  let evaluate = plot.evaluate!;
  for (const event of plot.events) {
    if (event.at > time) break;
    if (!event.morph) continue;
    const before = evaluate;
    const after = event.morph.evaluate!;
    const progress = ease.io(clamp((time - event.at) / 1.2));
    evaluate =
      progress >= 1 ? after : (x) => lerp(before(x), after(x), progress);
  }
  return evaluate;
}

export function dotValue(dot: LiveItem, time: number): number {
  let value = dot.v;
  for (const event of dot.events) {
    if (event.at > time) break;
    if (event.verb !== "move") continue;
    const target = +event.args[1];
    const duration =
      +event.args[2] || clamp(Math.abs(target - value) * 1.1, 0.9, 3);
    value = lerp(value, target, ease.io(clamp((time - event.at) / duration)));
  }
  return value;
}

export function dotAt(dot: LiveItem, time: number) {
  const plot = dot.plot!;
  const value = dotValue(dot, time);
  const height = functionAt(plot, time)(value);
  return {
    x: screenX(plot.axes!, value),
    y: screenY(plot.axes!, height),
    height,
  };
}

export function slope(line: LiveItem, time: number): number {
  const first = line.firstDot!;
  const evaluate = functionAt(first.plot!, time);
  const start = dotValue(first, time);
  const end = dotValue(line.secondDot!, time);
  return Math.abs(end - start) < 1e-4
    ? (evaluate(start + 1e-4) - evaluate(start - 1e-4)) / 2e-4
    : (evaluate(end) - evaluate(start)) / (end - start);
}

export function integral(area: LiveItem, time: number): number {
  const evaluate = functionAt(area.plot!, time);
  const intervals = 200;
  const width = (area.b - area.a) / intervals;
  let sum = evaluate(area.a) + evaluate(area.b);
  for (let i = 1; i < intervals; i++)
    sum += evaluate(area.a + i * width) * (i % 2 ? 4 : 2);
  return (sum * width) / 3;
}

export function fillNumbers(
  text: string,
  time: number,
  by: Record<string, LiveItem>,
): string {
  return text.replace(
    /\{(\w+) (\w+)(?: (\d))?\}/g,
    (_match, operation, id, digits = 2) => {
      const item = by[id];
      if (!item || item.kind === "none") return "?";
      let value = NaN;
      if (operation === "slope" && item.firstDot) value = slope(item, time);
      if (operation === "gap" && item.firstDot && item.secondDot)
        value = Math.abs(
          dotValue(item.secondDot, time) - dotValue(item.firstDot, time),
        );
      if (operation === "x" && item.kind === "dot")
        value = dotValue(item, time);
      if (operation === "y" && item.kind === "dot")
        value = dotAt(item, time).height;
      if (operation === "area" && item.kind === "area")
        value = integral(item, time);
      if (!Number.isFinite(value)) return "?";
      const formatted = value.toFixed(digits);
      return (
        /^-0\.?0*$/.test(formatted) ? formatted.slice(1) : formatted
      ).replace("-", "−");
    },
  );
}
