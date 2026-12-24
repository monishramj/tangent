import { expect, it, vi } from "vitest";
import { memoryJsonStore } from "@/storage/store";
import type { VideoBundle } from "@/storage/videos";
import { cropTo, forgetThumb, prepareThumbs, thumbKey, thumbScene } from "./thumbs";

const video = (id: string, sheets: (string | null)[]) => ({ id, scenes: sheets.map((sheet, i) => ({ sceneId: `scene-${i + 1}`, durationSec: 5, ...(sheet === null ? {} : { film: { sheet, art: "", timing: {}, tex: {} } }) })) }) as unknown as VideoBundle;

it("takes the fullest of the opening scenes and none from a video made before films", () => {
  expect(thumbScene(video("a", ["one", "one\ntwo\nthree", "one"]))?.sceneId).toBe("scene-2");
  expect(thumbScene(video("b", [null, null]))).toBeUndefined();
});
it("crops to the drawing at 16:9, inside the frame", () => {
  expect(cropTo([])).toEqual([0, 0, 1600, 900]);
  const [x, y, w, h] = cropTo([{ box: [1400, 700, 1580, 880] }]);
  expect([w, h]).toEqual([1000, 562.5]);
  expect([x + w <= 1600, y + h <= 900]).toEqual([true, true]);
  expect(cropTo([{ box: [0, 0, 1600, 900] }])).toEqual([0, 0, 1600, 900]);
});
it("draws each picture once, stores it, and draws again only when the scene changes", async () => {
  const store = memoryJsonStore(), draw = vi.fn(async () => "data:image/jpeg,x"), go = () => new AbortController().signal;
  const v = video("t1", ["one"]);
  await prepareThumbs([v], store, go(), draw);
  await prepareThumbs([v], store, go(), draw);
  expect(draw).toHaveBeenCalledTimes(1);
  expect(store.data.get(thumbKey("t1"))).toMatchObject({ url: "data:image/jpeg,x" });
  await prepareThumbs([video("t1", ["one\ntwo"])], store, go(), draw);
  expect(draw).toHaveBeenCalledTimes(2);
  forgetThumb("t1", store);
  await Promise.resolve();
  expect(store.data.has(thumbKey("t1"))).toBe(false);
});
