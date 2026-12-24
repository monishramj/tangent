// Dev check: the real app shell playing a saved chalk film with developer mode on, without Tauri or models.
import { createRoot } from "react-dom/client";
import App from "../App";
import { markChecksPassed } from "../firstLaunch/checks";
import type { FilmScene } from "../film/types";
import { recorded } from "../devmode/calls";
import { setDevOn } from "../devmode/knobs";
import { memoryJsonStore, sourceFor } from "../storage/store";
import { fakeVideoStore, type StoredScene, type VideoBundle } from "../storage/videos";
import sheet from "../../packages/motion/src/film/fixtures/vax-motion.txt?raw";
import art from "../../packages/motion/src/film/fixtures/vax-art.txt?raw";
import timing from "../../packages/motion/src/film/fixtures/vax-timing.json";
import "../index.css";

const film = { sheet, art, timing, tex: {} } as unknown as FilmScene;
const spans = timing.segs as [number, number][], durationSec = spans[spans.length - 1][1] + 1;
const silence = () => {
  const bytes = new Uint8Array(44 + 8000 * Math.ceil(durationSec) * 2), header = new DataView(bytes.buffer);
  for (const [at, text] of [[0, "RIFF"], [8, "WAVEfmt "], [36, "data"]] as const) [...text].forEach((c, i) => header.setUint8(at + i, c.charCodeAt(0)));
  header.setUint32(4, bytes.length - 8, true); header.setUint32(16, 16, true); header.setUint16(20, 1, true); header.setUint16(22, 1, true);
  header.setUint32(24, 8000, true); header.setUint32(28, 16000, true); header.setUint16(32, 2, true); header.setUint16(34, 16, true);
  header.setUint32(40, bytes.length - 44, true);
  return URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
};
const source = sourceFor("/books/Biology.pdf");
const scene = {
  sceneId: "scene-1", scene: { scene: "scene-1", objects: [], beats: (timing.says as string[]).map(say => ({ say, actions: [] })) },
  timeline: { totalSec: durationSec, beats: spans.map(([startSec, endSec]) => ({ startSec, endSec })), events: [] }, film, audioFile: silence(), durationSec,
} as unknown as StoredScene;
const video: VideoBundle = { id: "v1", title: "How vaccines work", createdAt: Date.now(), complete: true, source: { pdfPath: source.pdfPath, sectionId: "s", sectionTitle: "Immunity" }, scenes: [scene] };
markChecksPassed();
setDevOn(true);
void recorded("claude", { complete: async () => '{"beats":[{"say":"Your body keeps a memory of every germ it beats."}]}' }, "Write the narration for one scene about how vaccines work.", { step: "script", model: "sonnet", effort: "low" });
createRoot(document.getElementById("root")!).render(<App provider={{ complete: async () => "{}" }} videoStore={fakeVideoStore([video])}
  store={memoryJsonStore({ library: { folders: [], sources: [source] } })} initial={{ s: "watch", video }} />);
