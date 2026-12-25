/** Chalk colours a course can have. No red: red means picked or playing. */
export const COURSE_COLORS = { sky: ['Sky', '#8fbccd'], gold: ['Gold', '#e6be62'], lilac: ['Lilac', '#bda6d6'], leaf: ['Leaf', '#a7c27a'], clay: ['Clay', '#d99a6c'], mint: ['Mint', '#7cc4ae'], pink: ['Pink', '#e2a9bd'], sand: ['Sand', '#cfc6a4'] } as const;
export type CourseColor = keyof typeof COURSE_COLORS;
export const courseColors = Object.keys(COURSE_COLORS) as CourseColor[];
const known = (c?: string): c is CourseColor => !!c && c in COURSE_COLORS;
/** The colour used least so far, the first of them if several. */
export const nextColor = (used: (string | undefined)[]) => courseColors.reduce((best, c) => used.filter(u => u === c).length < used.filter(u => u === best).length ? c : best);
/** Courses made before colours get one each, in order; it is saved with the next change. */
export function colorCourses<T extends { parentId?: string | null; color?: string }>(folders: T[]): (T & { color?: CourseColor })[] {
  const used = folders.map(f => f.parentId ? undefined : f.color);
  return folders.map(f => {
    if (f.parentId || known(f.color)) return f as T & { color?: CourseColor };
    const color = nextColor(used);
    used.push(color);
    return { ...f, color };
  });
}
const onBlack = (hex: string, part: number) => `rgb(${[1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * part)).join(' ')})`;
/** Sets --c, the course's colour, its dark shades and its see-through one for glass (used by .tl-tint) for everything inside. */
export const colorStyle = (color?: string) => {
  if (!known(color)) return;
  const c = COURSE_COLORS[color][1];
  return { '--c': c, '--c1': onBlack(c, .19), '--c2': onBlack(c, .29), '--c3': onBlack(c, .44), '--cg': onBlack(c, .24).replace(')', ' / .5)') } as React.CSSProperties;
};
