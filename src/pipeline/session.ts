import { convertFileSrc } from "@tauri-apps/api/core";
import { selectedProvider } from "../llm/registry";
import { steady } from "../llm/steady";
import { sidecarTts, warmVoice } from "./sidecarTts";
import { streamVideo } from "./streamVideo";
import { filmTools } from "../film/inspect";

type StreamOptions = Parameters<typeof streamVideo>[0];

/** Start one IR section; consume with for-await and observe status() on the same stream. */
export function startSession({ irSection, provider = selectedProvider, ttsAlign = sidecarTts, signal, onStatus, onProgress, gifSearch, detail, sources, film = filmTools, resume, onRun, onScene }: {
  /** null = the older templated scenes. */
  film?: StreamOptions["film"] | null;
  irSection: { markdown: string; figures?: { id: string; caption: string; image_path: string }[]; exercises?: StreamOptions["exercises"]; passages?: StreamOptions["passages"] };
  sources?: StreamOptions["sources"];
  resume?: StreamOptions["resume"];
  onRun?: StreamOptions["onRun"];
  onScene?: StreamOptions["onScene"];
  onProgress?: StreamOptions["onProgress"];
  gifSearch?: StreamOptions["gifSearch"];
  detail?: StreamOptions["detail"];
  provider?: StreamOptions["provider"];
  ttsAlign?: StreamOptions["ttsAlign"];
  signal?: AbortSignal;
  onStatus?: StreamOptions["onStatus"];
}) {
  if (!irSection.markdown.trim()) throw new Error("Section markdown must not be empty");
  const allSpoken = !!resume?.run && resume.finished.size >= resume.run.plan.length;
  if (ttsAlign === sidecarTts && !allSpoken) void warmVoice(signal);
  const figures = (irSection.figures ?? []).map(f => ({ id: f.id, caption: f.caption, src: convertFileSrc(f.image_path) }));
  return streamVideo({ sectionMarkdown: irSection.markdown, figures, exercises: irSection.exercises, passages: irSection.passages, sources, provider: steady(provider), ttsAlign, signal, onStatus, onProgress, gifSearch, detail, factCheck: true, film: film ?? undefined, resume, onRun, onScene });
}
