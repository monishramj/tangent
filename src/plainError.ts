import { devlog } from "./devlog";
import { Blocked } from "./llm/steady";
import { noteError } from "./report";

/** Plain user-facing text for a technical error; the raw detail goes to devlog only (principle 4). */
export function plainError(e: unknown, fallback = "Something went wrong. Try again."): string {
  const raw = e instanceof Error ? e.message : String(e);
  devlog(`error ${raw}`);
  if (e instanceof Blocked) return e.message;
  noteError(raw);
  if (/No space left|disk full|ENOSPC|os error (28|112)\b/i.test(raw)) return "Your disk is full. Free some space, then try again.";
  if (/sidecar (stopped|did not start)/i.test(raw)) return "The part of Tangent that reads and speaks stopped working. Try again. If it keeps happening, restart Tangent.";
  if (/^The library has not loaded/.test(raw)) return raw; // already plain, app-authored
  if (/^There is not enough free space/.test(raw)) return raw;
  if (/Unable to play scene|audio failed to load|MEDIA_ERR|Failed to fetch.*(wav|audio)/i.test(raw)) return "Couldn't load this scene's audio. Try again.";
  if (/Failed to fetch|NetworkError|network|urlopen error|^Could not download|offline|ENOTFOUND|timed? ?out/i.test(raw)) return "Couldn't reach the network. Check your connection and try again.";
  if (/PDFium library|PDFium unavailable/i.test(raw)) return "Tangent's PDF reader couldn't start.";
  if (/PDFium could not open PDF \(error 4\)|incorrect password|password required/i.test(raw)) return "This PDF requires a password.";
  if (/PDFium could not open PDF|must contain a PDF|bad PDF|PDF data format|failed to load document|No PDF pages/i.test(raw)) return "This PDF may be damaged or unreadable.";
  if (/page must be in|could not load page/i.test(raw)) return "This page couldn't be read from the PDF.";
  if (/ENOENT|No such file|FileNotFoundError|cannot find the (?:file|path) specified|not found/i.test(raw)) return "Couldn't find that file. It may have been moved or deleted.";
  if (/EACCES|permission denied|not permitted/i.test(raw)) return "Tangent doesn't have permission to open that file.";
  return fallback;
}
