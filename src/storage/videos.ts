import { invoke } from "@tauri-apps/api/core";
import type { Scene } from "@motion/dsl/schema";
import type { Timeline } from "@motion/dsl/compile";
import type { PipelineEvent } from "../pipeline/streamVideo";
import type { Checkpoint } from "../gen/checkpoints";
import type { BeatBoxes } from "../follow/types";
import type { DetailLevel } from "../gen/script";
import { giphyKey, giphySearch, resolveGifs, type GifSearch } from "../media/giphy";
import type { FilmScene } from "../film/types";

export type StoredScene = { sceneId: string; scene: Scene; timeline: Timeline; film?: FilmScene; audioFile: string; durationSec: number; factCheck?: "checked" | "unchecked"; passages?: BeatBoxes; passageIds?: string[][]; sourceIds?: string[] };
export type VideoBundle = {
  id: string; title: string; createdAt: number; complete: boolean;
  source: {
    pdfPath: string; sectionId: string; sectionTitle: string;
    /** Present when the video was built from more than one source. */
    id?: string;
    also?: { id: string; pdfPath: string; sectionId: string; sectionTitle: string }[];
  };
  scenes: StoredScene[];
  /** While it is being made: scenes that finished before an earlier one did. Never played until that one is there. */
  ahead?: StoredScene[];
  checkpoints?: Checkpoint[];
  detail?: DetailLevel; // how granular the script was (overview … complete)
};
/** audioFile is a temp path when saving and an absolute app-data path when loaded. */
export type VideoStore = {
  save(b: VideoBundle): Promise<VideoBundle>;
  list(): Promise<VideoBundle[]>;
  load(id: string): Promise<VideoBundle>;
  remove(id: string): Promise<void>;
};

export const tauriVideoStore: VideoStore = {
  save: bundle => invoke("save_video_bundle", { bundle }),
  list: async () => { const r = await invoke<unknown>("list_video_bundles"); return Array.isArray(r) ? r as VideoBundle[] : []; },
  load: id => invoke("load_video_bundle", { id }),
  remove: id => invoke("delete_video_bundle", { id }),
};

/** In-memory stand-in with the same contract (audioFile resolved to videos/<id>/<sceneId>.wav). */
export function fakeVideoStore(seed: VideoBundle[] = []): VideoStore & { bundles: Map<string, VideoBundle> } {
  const bundles = new Map(seed.map(b => [b.id, b]));
  const inside = (id: string) => (s: StoredScene) => ({ ...s, audioFile: `/data/videos/${id}/${s.sceneId}.wav` });
  const resolved = (b: VideoBundle): VideoBundle => structuredClone({ ...b, scenes: b.scenes.map(inside(b.id)), ...(b.ahead ? { ahead: b.ahead.map(inside(b.id)) } : {}) });
  return {
    bundles,
    async save(b) { const r = resolved(b); bundles.set(b.id, r); return structuredClone(r); },
    async list() { return [...bundles.values()].sort((a, b) => b.createdAt - a.createdAt).map(b => structuredClone(b)); },
    async load(id) { const b = bundles.get(id); if (!b) throw new Error(`no video ${id}`); return structuredClone(b); },
    async remove(id) { bundles.delete(id); },
  };
}

export const videoDuration = (b: VideoBundle) => b.scenes.reduce((n, s) => n + s.durationSec, 0);

type SceneEvent = Extract<PipelineEvent, { type: "scene" }>;

/**
 * Tee a pipeline stream into the store: save after every scene (so a partial watch survives),
 * mark complete only if the stream ends cleanly with no scene errors. Save failures never break playback.
 */
export function recordStream(stream: AsyncIterable<PipelineEvent>, meta: { id?: string; title: string; source: VideoBundle["source"]; detail?: DetailLevel }, store: VideoStore = tauriVideoStore, onError: (e: unknown) => void = () => {}): AsyncIterable<PipelineEvent> {
  const bundle: VideoBundle = { id: meta.id ?? `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, title: meta.title, detail: meta.detail, createdAt: Date.now(), complete: false, source: meta.source, scenes: [] };
  let chain: Promise<unknown> = Promise.resolve();
  const persist = () => { const snap = structuredClone(bundle); chain = chain.then(() => store.save(snap)).catch(onError); return chain; };
  return (async function* () {
    let clean = true;
    let finished = false;
    try {
      for await (const ev of stream) {
        if (ev.type === "scene") {
          const e: SceneEvent = ev;
          bundle.scenes.push({ sceneId: e.sceneId, scene: e.scene, timeline: e.timeline, audioFile: e.wavPath, durationSec: e.timeline.totalSec, ...(e.film ? { film: e.film } : {}), ...(e.factCheck ? { factCheck: e.factCheck } : {}), ...(e.passages ? { passages: e.passages } : {}), ...(e.passageIds ? { passageIds: e.passageIds } : {}), ...(e.sourceIds?.length ? { sourceIds: e.sourceIds } : {}) });
          void persist();
        } else if (ev.type === "checkpoints") { bundle.checkpoints = ev.items; void persist(); }
        else clean = false;
        yield ev;
      }
      finished = true;
    } finally {
      if (finished && clean && bundle.scenes.length) { bundle.complete = true; void persist(); }
    }
  })();
}

/** Checkpoints count the scenes that were planned. Where one was never made, move them to the scenes that are here. */
function checkpointsIn({ scenes, checkpoints }: VideoBundle) {
  if (!scenes.every(s => /^scene-\d+$/.test(s.sceneId))) return checkpoints;
  return checkpoints?.map(c => ({ ...c, afterScene: scenes.findIndex(s => s.sceneId === `scene-${c.afterScene + 1}`) })).filter(c => c.afterScene >= 0);
}

/** Stored scenes as pipeline events: no LLM, no TTS. */
export async function* replayStream(b: VideoBundle, gifSearch?: GifSearch | null): AsyncGenerator<PipelineEvent> {
  let search: Promise<GifSearch | null> | undefined;
  for (const s of b.scenes) {
    let scene = s.scene;
    if (scene.objects.some(o => o.type === "gif" && !o.src && o.query)) {
      search ??= gifSearch === undefined ? giphyKey().then(key => key ? giphySearch(key) : null) : Promise.resolve(gifSearch);
      const resolved = structuredClone(scene);
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        // Resolve a copy so a late lookup cannot mutate a scene already playing.
        scene = await Promise.race([
          search.then(async fn => { await resolveGifs(resolved, fn); return resolved; }),
          new Promise<Scene>(resolve => { timer = setTimeout(() => resolve(scene), 1500); }),
        ]);
      } finally { clearTimeout(timer); }
    }
    yield { type: "scene", sceneId: s.sceneId, scene, timeline: s.timeline, wavPath: s.audioFile, generationMs: 0, ...(s.film ? { film: s.film } : {}), ...(s.factCheck ? { factCheck: s.factCheck } : {}), ...(s.passages ? { passages: s.passages } : {}), ...(s.passageIds ? { passageIds: s.passageIds } : {}), ...(s.sourceIds?.length ? { sourceIds: s.sourceIds } : {}) };
  }
  const items = checkpointsIn(b);
  if (items?.length) yield { type: "checkpoints", items };
}
