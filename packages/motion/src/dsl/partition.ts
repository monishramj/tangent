import { z } from "zod";

export const grouping = {
  count: z.number().int().min(2).max(30),
  groups: z.number().int().min(2).max(6),
};
export const canGroup = ({count, groups}: {count:number; groups:number}) => count >= groups;
export function groupAnswer(count: number, groups: number) {
  const spare = count % groups;
  return Math.floor(count / groups) + " each" + (spare ? "  ·  " + spare + " left over" : "");
}

export const fraction = {
  numerator: z.number().int().min(0),
  denominator: z.number().int().min(2).max(16),
  split: z.number().int().min(2).max(8).optional(),
};
type Fraction = {numerator:number; denominator:number; split?:number};
export const canSplit = (f: Fraction) => f.numerator <= f.denominator && f.denominator * (f.split ?? 1) <= 24;
export function fractionText(f: Fraction, subdivided = false) {
  const k = subdivided ? f.split ?? 1 : 1;
  return (f.numerator * k) + "/" + (f.denominator * k);
}

// Keep the same physical tokens during division. Deal one to each group
// in turn. Anything that cannot fill a final round stays on the table.
export function groupLayout(count: number, groups: number) {
  const each = Math.floor(count / groups), spare = count % groups;
  const width = 1240 / groups;
  // Among grids which keep the objects large, prefer complete rows.
  const score = (c: number) => Math.min(116, (width - 32) / c, 320 / Math.ceil(each/c))
    * (each % c === 0 ? 1.18 : 1) - Math.abs(c - Math.ceil(each/c));
  let cols = 1;
  for (let c = 2; c <= each; c++) if (score(c) > score(cols)) cols = c;
  const rows = Math.ceil(each / cols);
  const cell = Math.min(116, (width - 32) / cols, 320 / rows);
  const gridCols = Math.ceil(Math.sqrt(count * 2.4));
  const gridRows = Math.ceil(count / gridCols);
  const pitch = Math.min(128, 1080/gridCols, 420/gridRows);
  const offset = (i:number, n:number, w:number) => (i - (n - 1)/2)*w;
  const center = (group:number) => 720 + offset(group, groups, width);
  const pieces = Array.from({length: count}, (_,i) => {
    const group = i % groups, index = Math.floor(i/groups);
    const left = index === each;
    const row = Math.floor(index / cols);
    const startRow = Math.floor(i / gridCols);
    return {
      startX: 720 + offset(i % gridCols, Math.min(gridCols,count-startRow*gridCols), pitch),
      startY: 400 + offset(startRow,gridRows,pitch),
      x: left ? 720 + offset(group,spare,86) : center(group) + offset(index%cols,Math.min(cols,each-row*cols),cell),
      y: left ? 601 : (spare ? 318 : 386) + offset(row, rows, cell),
      size: left ? 72 : cell,
      left,
    };
  });
  return {pieces, pitch, width, center, baseline: (spare ? 318 : 386) + rows * cell / 2 + 23};
}
