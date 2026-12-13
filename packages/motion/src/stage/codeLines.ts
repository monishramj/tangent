/** The tutor and renderer share one character budget, including indentation. */
export function codeLines(lines: string[], reveal = 1) {
  if (reveal >= 1) return lines;
  let remaining = Math.floor(reveal * lines.reduce((n, l) => n + l.length, 0));
  return lines.map(line => {
    const text = line.slice(0, Math.max(0, remaining));
    remaining -= line.length;
    return text;
  });
}
