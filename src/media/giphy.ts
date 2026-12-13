// GIPHY lookup for `gif` objects. Resolved at generation time and backfilled on replay when a saved GIF has no URL.
// A missing clip never supplies text to the lesson. Alternate URLs are tried on decode failure.
import { invoke } from "@tauri-apps/api/core";
import type { Scene } from "@motion/dsl/schema";

export type GifSearch = (query: string, signal?: AbortSignal) => Promise<string | string[] | null>;
const BANNED = /\b(nsfw|sexy|gore|blood|drunk)\b/i;

// Secrets are an owner-only file in app data (the Keychain prompted for the login password on every unsigned rebuild). A non-secret localStorage flag says whether a
// key exists (the Settings UI reads only the flag). giphyKey runs at generation/replay time and reads the secret once per
// session even without the flag, so a key saved before the flag existed is still found.
export const GIPHY_FLAG = "tangent.giphy.set";
export function hasGiphyKey(): boolean {
  try { return localStorage.getItem(GIPHY_FLAG) === "1"; } catch { return false; }
}
function setFlag(on: boolean) {
  try { if (on) localStorage.setItem(GIPHY_FLAG, "1"); else localStorage.removeItem(GIPHY_FLAG); } catch { /* flag is a convenience */ }
}

let key: Promise<string | null> | undefined;
export const giphyKey = (): Promise<string | null> =>
  key ??= invoke<string | null>("get_secret", { name: "giphy" }).then(k => { setFlag(!!k); return k || null; }, () => null);
/** Store (non-empty) or delete (empty) the key, keep the flag in step, and cache the new value without re-reading. */
export async function saveGiphyKey(value: string): Promise<void> {
  await invoke("set_secret", { name: "giphy", value });
  setFlag(!!value);
  key = Promise.resolve(value || null);
}
export const resetGiphyKey = () => { key = undefined; };

// GIPHY limits q to 50 characters. Slice by code point so encoding a cut
// emoji cannot abort an entire scene's lookups.
function searchTerm(query: string) {
  const normalized = query.trim().replace(/\s+/g," ");
  const chars = Array.from(normalized);
  if (chars.length <= 50) return normalized;
  const first = chars.slice(0,50).join("");
  return first.replace(/\s+\S*$/, "").trim() || first;
}

/** Prefer small animated renditions. Keep a few different hits for offline or broken CDN links. */
export function giphySearch(apiKey: string, fetchFn: typeof fetch = fetch): GifSearch {
  return async (query, signal) => {
    const q = searchTerm(query);
    if (!q || !apiKey.trim() || BANNED.test(query)) return null;
    const simple = q.replace(/\b(?:a|an|the|is|are|gif|meme|animation|animated|funny|clip)\b/gi, " ").replace(/\s+/g, " ").trim();
    const shorter = simple === q && q.split(" ").length > 2 ? q.split(" ").slice(-2).join(" ") : simple;
    for (const term of new Set([q, shorter])) {
      if (!term || signal?.aborted) continue;
      const url = `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(apiKey)}&q=${encodeURIComponent(term)}&limit=5&rating=pg-13&lang=en`;
      const r = await fetchFn(url, { signal });
      if (!r.ok) return null;
      const hits = ((await r.json()) as { data?: { id?:string; images?: Record<string, { url?: string }> }[] })?.data;
      if (!Array.isArray(hits)) return null;
      const seen = new Set<string>();
      const urls = new Set<string>();
      for (const hit of hits) {
        if (!hit?.images || (hit.id && seen.has(hit.id))) continue;
        for (const size of ["fixed_height", "fixed_width", "downsized", "downsized_medium", "original"]) {
          const src = hit.images[size]?.url;
          if (typeof src !== "string" || !src.startsWith("https://")) continue;
          if (hit.id) seen.add(hit.id);
          urls.add(src);
          break;
        }
        if (urls.size >= 3) break;
      }
      if (urls.size) return [...urls];
    }
    return null;
  };
}

/** One deadline for all cutaways in a scene, including retries and uncooperative adapters. */
export async function resolveGifs(scene: Scene, search: GifSearch | null, signal?: AbortSignal, deadlineMs = 1200): Promise<void> {
  if (!search || signal?.aborted || !scene.objects.some(o => o.type === "gif" && !o.src && o.query)) return;
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal?.addEventListener("abort", stop, { once: true });
  const deadline = setTimeout(stop, deadlineMs);
  const stopped = new Promise<void>(resolve => controller.signal.addEventListener("abort", () => resolve(), { once: true }));
  try {
    const pending = new Map<string, ReturnType<GifSearch>>();
    const lookups = scene.objects.map(async o => {
      if (o.type !== "gif" || o.src || !o.query) return;
      const query = searchTerm(o.query);
      if (!query || BANNED.test(o.query)) return;
      const key = query.toLowerCase();
      try {
        if (!pending.has(key)) pending.set(key, search(query, controller.signal));
        const hit = await pending.get(key);
        if (!hit || controller.signal.aborted) return;
        const [src, ...others] = Array.isArray(hit) ? hit : [hit];
        if (src) o.src = src;
        if (others.length) o.alternates = others.slice(0, 2);
      } catch { /* No cutaway on a network failure. */ }
    });
    await Promise.race([Promise.all(lookups), stopped]);
  } finally {
    clearTimeout(deadline);
    signal?.removeEventListener("abort", stop);
  }
}
