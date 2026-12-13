import { beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { GIPHY_FLAG, giphyKey, giphySearch, hasGiphyKey, resetGiphyKey, resolveGifs, saveGiphyKey } from "./giphy";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
beforeEach(() => { localStorage.clear(); resetGiphyKey(); vi.mocked(invoke).mockReset(); });
import type { Scene } from "@motion/dsl/schema";

it("searches GIPHY and fills gif srcs", async () => {
  const fetchFn = vi.fn(async () => new Response(JSON.stringify({ data: [{ images: { downsized_medium: { url: "https://g/1.gif" } } }] })));
  const scene = { scene: "s", beats: [], objects: [{ id: "g", type: "gif", query: "mind blown" }] } as unknown as Scene;
  await resolveGifs(scene, giphySearch("KEY", fetchFn as unknown as typeof fetch));
  expect((scene.objects[0] as { src?: string }).src).toBe("https://g/1.gif");
  expect(String((fetchFn.mock.calls[0] as unknown[])[0])).toContain("q=mind%20blown");
});

it("skips banned queries and survives failures", async () => {
  const search = giphySearch("K", (async () => { throw new Error("offline"); }) as unknown as typeof fetch);
  expect(await giphySearch("K", fetch)("nsfw stuff")).toBeNull();
  const scene = { scene: "s", beats: [], objects: [{ id: "g", type: "gif", query: "wow" }] } as unknown as Scene;
  await resolveGifs(scene, search);
  expect((scene.objects[0] as { src?: string }).src).toBeUndefined();
});

it("passes generation cancellation to a running GIF fetch", async () => {
  const controller = new AbortController();
  const fetchFn = vi.fn<typeof fetch>((_, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
  }));
  const scene = { scene: "s", beats: [], objects: [{ id: "g", type: "gif", query: "wow" }] } as unknown as Scene;
  const pending = resolveGifs(scene, giphySearch("KEY", fetchFn), controller.signal);
  const child = fetchFn.mock.calls[0][1]?.signal;
  expect(child?.aborted).toBe(false);
  controller.abort();
  await pending;
  expect(child?.aborted).toBe(true);
  expect((scene.objects[0] as { src?: string }).src).toBeUndefined();
});

it("without the flag, finds a key saved before the flag existed and sets the flag", async () => {
  expect(hasGiphyKey()).toBe(false);
  vi.mocked(invoke).mockResolvedValue("OLD");
  expect(await giphyKey()).toBe("OLD");
  expect(hasGiphyKey()).toBe(true);
});

it("with the flag, reads the keychain once per session", async () => {
  localStorage.setItem(GIPHY_FLAG, "1");
  vi.mocked(invoke).mockResolvedValue("K");
  expect(await giphyKey()).toBe("K");
  expect(await giphyKey()).toBe("K");
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(invoke).toHaveBeenCalledWith("get_secret", { name: "giphy" });
});

it("a keychain error reads as no key", async () => {
  localStorage.setItem(GIPHY_FLAG, "1");
  vi.mocked(invoke).mockRejectedValue("no keyring backend");
  expect(await giphyKey()).toBeNull();
});

it("saving sets the flag and caches the key; removing clears both", async () => {
  vi.mocked(invoke).mockResolvedValue(undefined);
  await saveGiphyKey("abc");
  expect(localStorage.getItem(GIPHY_FLAG)).toBe("1");
  expect(await giphyKey()).toBe("abc");
  expect(invoke).toHaveBeenCalledTimes(1); // only set_secret, no re-read
  await saveGiphyKey("");
  expect(localStorage.getItem(GIPHY_FLAG)).toBeNull();
  expect(await giphyKey()).toBeNull();
  expect(invoke).toHaveBeenLastCalledWith("set_secret", { name: "giphy", value: "" });
});

it("a failed save leaves the flag alone", async () => {
  vi.mocked(invoke).mockRejectedValue("denied");
  await expect(saveGiphyKey("abc")).rejects.toBe("denied");
  expect(hasGiphyKey()).toBe(false);
});

it("simplifies empty searches, prefers lighter hits and preserves alternatives in a single request per query", async () => {
  const hit = (name: string) => ({ images: { fixed_height: { url: "https://g/" + name }, original: { url: "https://g/big" } } });
  const fetchFn = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ data: [] }))
    .mockResolvedValueOnce(Response.json({ data: [{}, hit("one"), hit("two"), hit("three")] }));
  const scene: Scene = { scene: "s", beats: [], objects: ["a", "b"].map(id => ({ id, type: "gif", query: "funny traffic jam" })) };
  await resolveGifs(scene, giphySearch("KEY", fetchFn));
  expect(fetchFn).toHaveBeenCalledTimes(2);
  expect(String(fetchFn.mock.calls[1][0])).toContain("q=traffic%20jam&");
  for (const gif of scene.objects) expect(gif).toMatchObject({ src: "https://g/one", alternates: ["https://g/two", "https://g/three"] });
});

it("lets narration proceed when an adapter stalls and ignores late hits", async () => {
  vi.useFakeTimers();
  try {
    const scene: Scene = { scene: "s", beats: [], objects: [{ id: "a", type: "gif", query: "traffic jam" }] };
    let done!: (url: string) => void;
    const pending = resolveGifs(scene, () => new Promise(resolve => { done = resolve; }));
    await vi.advanceTimersByTimeAsync(1200);
    await pending;
    done("https://g/late");
    await Promise.resolve();
    expect(scene.objects[0]).not.toHaveProperty("src");
    expect(vi.getTimerCount()).toBe(0);
  } finally { vi.useRealTimers(); }
});

it("bounds long queries, reuses equivalent searches and skips duplicate or malformed hits", async () => {
  const hit=(id:string,url:string)=>({id,images:{fixed_height:{url}}});
  const fn=vi.fn<typeof fetch>().mockResolvedValue(Response.json({data:[
    null, hit("one","https://g/a"),hit("one","https://g/dup"),hit("two","https://g/b")
  ]}));
  const query="traffic jam ".repeat(8);
  const scene:Scene={scene:"s",beats:[],objects:[query,query.toUpperCase()].map((query,i)=>({id:"g"+i,type:"gif",query}))};
  await resolveGifs(scene,giphySearch("KEY",fn));
  expect(fn).toHaveBeenCalledOnce();
  expect(new URL(String(fn.mock.calls[0][0])).searchParams.get("q")!.length).toBeLessThanOrEqual(50);
  for (const g of scene.objects) expect(g).toMatchObject({src:"https://g/a",alternates:["https://g/b"]});
});

it("never retries authorization or quota failures and never searches with an empty key",async()=>{
  for (const status of [401,403,429]) {
    const fn=vi.fn<typeof fetch>().mockResolvedValue(new Response(null,{status}));
    expect(await giphySearch("",fn)("funny traffic jam")).toBeNull();
    expect(await giphySearch("KEY",fn)("funny traffic jam")).toBeNull();
    expect(fn).toHaveBeenCalledOnce();
  }
});
