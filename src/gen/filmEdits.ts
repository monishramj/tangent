import { cueAt, parseFilm, type FilmTiming } from "@motion/film";

const word = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

export function snapFilmCues(sheet: string, timing: FilmTiming): string {
  const edits = new Map<string, string>();
  for (const step of parseFilm(sheet).steps) {
    if (cueAt(timing, step) !== null || !step.line.includes(`"${step.cue}"`)) continue;
    const spoken = timing.says[step.beat]?.split(/\s+/).filter(token => word(token)) ?? [];
    const cue = step.cue.split(/\s+/).map(word).filter(Boolean);
    let best = "", longest = 0;
    for (let start = 0; start < spoken.length; start++) {
      for (let offset = 0; offset < cue.length; offset++) {
        let length = 0;
        while (offset + length < cue.length && start + length < spoken.length
          && word(spoken[start + length]) === cue[offset + length]) length++;
        if (length <= longest) continue;
        longest = length;
        best = spoken.slice(start, start + length).map(word).join(" ");
      }
    }
    if (best) edits.set(step.line.trim(), step.line.replace(`"${step.cue}"`, `"${best}"`));
  }
  return sheet.split("\n").map(line => edits.get(line.trim()) ?? line).join("\n");
}

const textItem = /^(label|num|math)\s+(\S+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+([\d.]+)(\s+".*)$/;
export function readableFilmText(sheet: string, notes: string[]): string {
  return sheet.split("\n").map(line => {
    const match = textItem.exec(line.trim());
    if (!match) return line;
    const [, kind, id, x, y, size, content] = match;
    if (!notes.some(note => note.startsWith(`${id} too small`) || note.startsWith(`${id} equation too small`))) return line;
    return `${kind} ${id} ${x} ${y} ${Math.max(Number(size), kind === "math" ? 96 : 46)}${content}`;
  }).join("\n");
}

const shifts = [[0, 80], [0, -80], [80, 0], [-80, 0], [0, 160], [0, -160], [160, 0], [-160, 0]];
export function labelAlternatives(sheet: string, notes: string[]): string[] {
  const lines = sheet.split("\n");
  const index = lines.findIndex(line => {
    const match = textItem.exec(line.trim());
    if (match?.[1] !== "label") return false;
    const id = match[2];
    return notes.some(note => note.startsWith(`${id} overlaps `) || note.includes(` overlaps ${id} (`)
      || note.startsWith(`${id} cut off by the frame`) || note.startsWith(`${id} under the captions`));
  });
  if (index < 0) return [];
  const [, kind, id, x, y, size, content] = textItem.exec(lines[index].trim())!;
  return shifts.map(([dx, dy]) => [
    ...lines.slice(0, index), `${kind} ${id} ${Number(x) + dx} ${Number(y) + dy} ${size}${content}`, ...lines.slice(index + 1),
  ].join("\n"));
}

/** The stickman standing on words or an equation: smaller, and lower or further aside, until he is clear of it. */
export function mascotAlternatives(sheet: string, notes: string[]): string[] {
  const lines = sheet.split("\n");
  for (const [index, line] of lines.entries()) {
    const match = /^piece\s+(\S+)\s+mascot\s+(-?[\d.]+)\s+(-?[\d.]+)\s+([\d.]+)(.*)$/.exec(line.trim());
    if (!match) continue;
    const [, id, x, y, scale, rest] = match;
    if (!notes.some(note => note.startsWith(`${id} overlaps `) || note.includes(` overlaps ${id} (`))) continue;
    return [1, 0.75, 0.55].flatMap(size => [[0, 0], [0, 50], [-160, 0], [160, 0]].map(([dx, dy]) => [
      ...lines.slice(0, index), `piece ${id} mascot ${Number(x) + dx} ${Number(y) + dy} ${+(Number(scale) * size).toFixed(2)}${rest}`, ...lines.slice(index + 1),
    ].join("\n")));
  }
  return [];
}
