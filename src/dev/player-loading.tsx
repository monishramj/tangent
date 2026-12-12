import { useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import PlayerScreen from "../player/PlayerScreen";
import type { PipelineEvent, Progress } from "../pipeline/streamVideo";
import { memoryJsonStore } from "../storage/store";
import { scene as heap, timeline as heapTimeline } from "@motion/stage/demo";
import { expandTemplates } from "@motion/dsl/templates";
import { compileOps } from "@motion/dsl/ops";
import { Scene } from "@motion/dsl/schema";
import { TEMPLATE_SAMPLES } from "@motion/dsl/fixtures/samples";
import "../index.css";

// ?mode=tutor replays a saved thread with the real player, renderer and panel.
const tutor = new URLSearchParams(location.search).get("mode") === "tutor";
const say = "The total includes a booking fee. Take that out first. Now split the rest equally between the tickets.";
const words = say.split(" ").map((word, i) => ({ word, start: i * .4, end: i * .4 + .32 }));
const scene = tutor ? Scene.parse(expandTemplates({ beats: [{ say, template: "worked", data: TEMPLATE_SAMPLES.worked }] }).scene) : heap;
const timeline = tutor ? compileOps(scene, [{ words, duration: words.length * .4 }]) : heapTimeline;

// Local silence keeps the real player fixture independent of Tauri, models and network audio.
const bytes = new Uint8Array(44 + 8000 * Math.ceil(timeline.totalSec) * 2);
const header = new DataView(bytes.buffer);
for (const [at, text] of [[0, "RIFF"], [8, "WAVEfmt "], [36, "data"]] as const)
  [...text].forEach((c, i) => header.setUint8(at + i, c.charCodeAt(0)));
header.setUint32(4, bytes.length - 8, true); header.setUint32(16, 16, true);
header.setUint16(20, 1, true); header.setUint16(22, 1, true);
header.setUint32(24, 8000, true); header.setUint32(28, 16000, true);
header.setUint16(32, 2, true); header.setUint16(34, 16, true);
header.setUint32(40, bytes.length - 44, true);
const wavPath = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
const question = "Why divide at the end?";
const store = memoryJsonStore({ "threads-tickets": [{ id: "q", videoId: "tickets", sceneId: "fixture", title: question, t: 6.6, messages: [
  { role: "user", at: 1, text: question },
  { role: "tutor", at: 2, text: "The middle line is the cost of all three tickets together. Each ticket costs the same, so one ticket gets an equal share of that total.",
    annotations: [{ kind: "link", target: "step1", to: "step2" }, { kind: "circle", target: "step2" }, { kind: "label", target: "step2", text: "Price per ticket" }] },
] }] });
const progress: Progress = { step: "animation", scene: 1, scenesReady: 1, scenesTotal: 4, beats: [] };

function Fixture() {
  const [mode, setMode] = useState(new URLSearchParams(location.search).get("mode") ?? "generating");
  const stream = useMemo(() => (async function* (): AsyncIterable<PipelineEvent> {
    if (mode === "waiting") await new Promise(() => {});
    yield { type: "scene", sceneId: "fixture", scene, timeline, wavPath, generationMs: 0 };
    if (mode === "generating" || mode === "buffering") await new Promise(() => {});
  })(), [mode]);
  return <>
    <PlayerScreen key={mode} stream={stream} title={tutor ? "Ticket prices" : "Building a heap"} videoId={tutor ? "tickets" : undefined} store={store}
      progress={tutor || mode === "replay" ? undefined : { ...progress, scenesReady: mode === "done" ? 4 : mode === "waiting" ? 0 : 1 }} />
    {!tutor && <div className="fixed top-20 left-3 z-50 flex gap-2 text-xs">
      {["waiting", "generating", "buffering", "done", "replay"].map(m => <button key={m} className="rounded bg-surface-2 px-3 py-2" aria-pressed={m === mode} onClick={() => setMode(m)}>{m}</button>)}
    </div>}
  </>;
}
createRoot(document.getElementById("root")!).render(<Fixture />);
