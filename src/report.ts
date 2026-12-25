import { invoke } from "@tauri-apps/api/core";
import { getChoice, providerLabels } from "./llm/registry";
import { version } from "../package.json";

const NEW_ISSUE = "https://github.com/monishramj/tangent/issues/new";
const recent: string[] = [];

/** Reports are public: no folder or file names, addresses or keys, only what went wrong. */
export const scrub = (text: string) => text
  .replace(/(["'“‘])(?:file:\/\/)?(?:~|[A-Za-z]:)?[\\/].*?["'”’]/g, "<file>")
  .replace(/(?:file:\/\/)?(?:~|\b[A-Za-z]:)?(?:[\\/][^\\/\n:]+)*[\\/][^\\/\n:]*\.[A-Za-z0-9]{1,5}\b/g, "<file>")
  .replace(/(?:~|\b[A-Za-z]:)?[\\/](?:Users|home)[\\/][^\\/\s]+(?:[\\/][^\s:]*)*/gi, "<folder>")
  .replace(/[^\s/\\"'<>]+\.(?:pdf|pptx?|docx?|jpe?g|png|heic|md|txt)\b/gi, "<file>")
  .replace(/[^\s@<>"']+@[^\s@<>"']+\.\w+/g, "<email>")
  .replace(/\b(?:sk|key|token|ghp|xox[a-z])[-_][\w-]{8,}/gi, "<key>");

/** Keeps the last few errors, in memory only, for a report the person may choose to send. */
export function noteError(raw: string) {
  const line = scrub(raw).split("\n")[0].slice(0, 300);
  if (line !== recent[recent.length - 1]) recent.push(line);
  if (recent.length > 5) recent.shift();
}

const system = () => /Mac/.test(navigator.platform) ? "macOS" : /Win/.test(navigator.platform) ? "Windows" : "Linux";
export const reportDetails = () => [`Tangent ${version}, ${system()}, ${providerLabels[getChoice()]}`, ...(recent.length ? ["Last errors:", ...recent.map(e => `- ${e}`)] : [])].join("\n");

export const reportText = (what: string, details: string) => `${what.trim()}${details ? `\n\n---\n\`\`\`\n${details.replace(/```/g, "'''")}\n\`\`\`` : ""}`;
export function reportUrl(what: string, details: string): string {
  const [title] = what.trim().split("\n");
  const url = `${NEW_ISSUE}?${new URLSearchParams({ title: title.length > 80 ? `${title.slice(0, 79)}…` : title, body: reportText(what, details) })}`;
  return url.length > 7500 && what.length > 100 ? reportUrl(`${what.slice(0, what.length * .8)}…`, details) : url; // GitHub refuses longer ones
}

const ASK = "tangent:report";
/** Opens the report sheet from anywhere (ReportHost in App shows it). */
export const askReport = () => window.dispatchEvent(new Event(ASK));
export function onAskReport(show: () => void) {
  window.addEventListener(ASK, show);
  return () => window.removeEventListener(ASK, show);
}

/** Opens a web page in the person's browser: a webview opens none by itself. */
export async function openLink(url: string) {
  if ("__TAURI_INTERNALS__" in window) await invoke("open_link", { url });
  else window.open(url, "_blank", "noreferrer");
}
