# Motion engine, DSL, templates, style

Area note. Newest Log entries first, ≤ 6 lines each.
- Design: [motion-identity.md](../motion-identity.md)

## Contract

### Rendering: custom engine + scene DSL (decided)
- The LLM emits a **constrained, schema-validated JSON DSL**, not free-form animation code.
  - Why: reliable from weak/local models, cheap targeted retries, trivially streamable, and every object has an ID in a scene graph we own, so the tutor can target it.
- **Live playback in-app (PixiJS on Canvas/WebGL). No MP4 rendering during playback.** Per-scene cost = LLM generation + TTS. MP4 export is an optional v1 feature.
- **Animations anchor to narration words, not seconds** (see *Audio–visual sync*).
- Keep the core tiny:
  - Primitives: text, **KineticText**, KaTeX math, shapes, arrows, lines, plots/axes, media (gif/image)
  - ~8 actions: create, fade, move, transform/morph, highlight, indicate, camera, wait (+ `op` for computed components)
  - Transitions between beats/scenes: hard cut, whip, push, match-cut
  - Domain components that grow with my courses: `Array`, `Tree` (MVP) → `Heap`, `Graph`, `Datapath`, `Pipeline`, `Distribution`, 3D transform helpers
  - A TS escape hatch for rare custom visuals

### Scene DSL v0 (DRAFT, to review)
```json
{
  "scene": "s03-heapify",
  "objects": [
    { "id": "title", "type": "KineticText", "text": "HEAPIFY", "variant": "slam" },
    { "id": "h", "type": "Heap", "kind": "max", "init": [3, 9, 7, 1, 4] }
  ],
  "beats": [
    {
      "say": "Heapify fixes one broken spot in a heap.",
      "actions": [
        { "at": "Heapify", "do": "create", "target": "title" },
        { "at": "broken spot", "do": "highlight", "target": "h.slot[0]", "color": "burgundy" }
      ],
      "cite": "p. 287"
    },
    {
      "say": "The parent swaps with its bigger child. Then we check again, one level down.",
      "actions": [
        { "at": "swaps", "do": "op", "target": "h", "op": "siftDown", "args": [0] }
      ],
      "transition": "cut"
    },
    { "reaction": { "intent": "satisfying click", "maxSec": 2 } }
  ]
}
```
(Worked check: max-heap `[3,9,7,1,4]`, `siftDown(0)`: 3 swaps with its bigger child 9 → `[9,3,7,1,4]`; at slot 1, 3 swaps with its bigger child 4 → `[9,4,7,1,3]`. The component computes this, not the LLM.)
- `say` = display/spoken source text; math-to-speech converts it to the TTS string, and anchors match against `say`.
- Addressing: `obj.slot[i]` = a **position** (array index / heap slot); `obj.val(9)` = an **element identity** that follows the value through ops. Both needed: "highlight the root" vs "follow the 9".
- `op` actions on computed components run the real algorithm; the compiler expands one `op` into its step animations spread across the anchor gap.
- `reaction` beats: optional gif interstitial, no narration.
- Open on the schema: multi-anchor ranges (`"from": … "to": …`), camera DSL, how branch scenes reference the parent scene graph.

### Visual style: first style pack = "black × Code Report" (decided; replaces dark academia)
- **App UI and scenes share it:** pure black base, white type at a few opacities, neutral grays, one restrained accent. No hues by default. The app shell UI (React + React Bits + Hugeicons) is already built this way.
- **Type:** clean system sans for headlines and UI (big kinetic headlines stay bold and tight), mono for code and LEGv8.
- **Motion:** Code Report-style energy (fast cuts, whip transitions, big animated text that slams in, keyword scale-punches, word-by-word reveals pinned to narration), full-screen graphics, graphs, and visualizations. **Never** a static frame with bullet points.
- **Reaction gifs** between content beats (see below) as punctuation.
- Style is a swappable layer (palette, type, easing, transition set, texture), so other packs can come later.

## Dogfood courses (Fall 2026) → visual vocabulary
- **CS 251** (data structures & algorithms): array/pointer traces, tree rotations, heaps, graph traversals. **MVP dogfood course.**
- **CS 250** (computer architecture, LEGv8, zyBook): datapath/pipeline diagrams, signals through muxes/ALU, instruction encoding.
- **STAT 350**: distributions morphing, shaded areas, sampling simulations.
- **CS 334** (graphics): matrices acting on geometry, 3D transforms, rasterization.

## Tree component
- `Tree` has a `kind`: `bst` (default), `avl`, `redblack`, `btree`, `heap`, `generic`. Each kind owns its ops, registered by kind. Node data is nested (`keys`, `children`, optional `color`) so B-trees (many keys per node) fit; level-order arrays stay as shorthand for binary kinds.
- Array heaps: max by default, `heap: "min"` option.

- Text overflowing its box at small player sizes (chat bubbles, venn circles, any fitted text): the 18 px font floor was absolute, so small stages couldn't shrink text to fit. The floor now scales with stage height (`minFont(h) = min(18, 0.02·h)` in `stage/layout.ts`). Venn items get a row-height `maxH`, two-set items are centred in their crescent and three-set items sit inside their own circle.

- Heapify demo removed from the app (Home button + App "demo" screen). `@motion/stage/demo` stays as a test fixture.

- Layout: shapes and Math pack 3 per row, and big components get their own row, with cell sizes (`cw`/`ch`) that shapes fit into. Arrows are trimmed to box edges and sit under the boxes, and boxes are opaque.

## Log
- 2026-12-25 `mountFilm` takes `live: { pace, at }` for a film on screen and has `usable` (the asked frame can be drawn) before `ready`, and `moving(t)`. `bake.ts` orders its pictures by when they are seen, one chalk variant of everything before the other two (the first stands in), and limits the chalk filter to each shape's own area. Test: "beside a playing film" in `film.test.ts`.
- 2026-12-24 Films are drawn in the app's colours: black, cream, olive and red. Saved scripts and drawings keep their old colour codes; `painted()` in `bake.ts` changes them only when painting, so older videos change too. Stored pictures have a new key (`olive:`) and are drawn again once.
- 2026-12-24 Fixed film quality bakes at the selected backing width. The stage holds the last frame while re-baking, frees the old rasters and canvas, and tries the next width when allocation fails. Auto keeps its 1424-pixel cap. Cache fixture, M4 Max, headless Chromium: 0.4 ms median draw submission across all five widths. Peak browser RSS delta rose from 140 MiB on Auto to 198 MiB at 4K.
- 2026-12-24 A light grey shape (#C9C9C7) is left out of the outline look only when it lies inside a bigger shape. On its own it used to vanish, so a grey sun or moon was missing. Found in the packaged 0.3.0 test; films already saved are fixed too. Test in `film.test.ts`.
- 2026-12-24 `parseFilm` reads Windows line endings; every step line was dropped before (found by the Windows checks). Test in `film.test.ts`.
- 2026-12-24 The mascot is drawn from a pose, not from baked parts (`packages/motion/src/film/mascot.ts`): circle head right on the body, two eyes, a small mouth, arms and legs of fixed length that bend. `STATES` holds how he acts, `change` blends any two, `act` turns a film's events (mood, slide, put, look) into a pose. Moods: happy, sad, shock, wince, think, proud, cheer, carry, point (old names still work; an unknown one stands still).
  His steps follow the ground he covers, so his feet do not slide; fast slides become a run; to the left he is mirrored. While fading he is drawn on a layer first.
  Evidence: `mascot.test.ts` (limb length, raised hands beside the head, no jumps); film frames looked at in Chrome. Not verified: a newly generated film.

- 2026-12-23 Letters are chalk too, calmer than the drawings (`LETTER_CHALK` 0.65, equations 0.52; full strength eats `=` and `-`). One baked picture per letter and size, so live numbers stay cheap: about 2 ms a frame, unchanged. `letterChalk: 0` gives plain letters; `chalk` scales the drawings.
  Evidence: three strengths compared side by side in Orca. Not verified: WKWebView fonts.

- 2026-12-23 Film engine: `visible(time)` lists on-screen pieces with their boxes, `MASCOT_ART` is exported (append it last so generated art cannot replace it), `measureOnly` checks a film without rasterising.

- 2026-12-23 Reviewed the film port in Orca's browser: `light` wrote `p` where the renderer reads `progress`, so the accent never showed. Fixed, with a test.
  120 frames across the three fixture films now match the prototype with zero differing pixels; problems and audits are the same.
  Not verified: playback in WKWebView (needs the player wiring).

- 2026-12-23 Ported the chalk film engine to TypeScript with audio-time seeking, three baked chalk variants and camera hold for text.
  Model-written SVG is rebuilt from an allowlist. Equations use lazy MathJax glyph preparation with per-equation errors.
  Evidence includes all three fixtures, 22 film tests, a clean TypeScript check and 1,316 passing full-suite tests.
  Visual parity and native Tauri/WKWebView playback remain unverified.

- 2026-11-15 Scene swap regression: clip each moving Pixi/DOM viewport before compositing; hide the outgoing layer at opacity zero.
  Root cause: PR #15 slid unbounded scene graphs, so camera zoom, edge objects and oversized backdrops crossed into the incoming scene.
  Evidence: renderer boundary regression fails before the fix; full motion/player suites + TypeScript; Orca before/after frames in `docs/ui-review/scene-transition/`.
  Audio clock, deterministic slide timing and SceneQueue's 0.6 s hold unchanged. Not verified: native Tauri/WKWebView playback.

- 2026-11-15 Step 16: oldest objects above 8 visible fade over 0.3 s after their final narration/action; Tangenter stays.
  Compiler stores aligned phrase ends; legacy timelines preserve targets through their spoken beat; validator rules unchanged.
  Evidence: retirement/anchor/seek tests, renderer canvas+DOM composition tests, affected suite and TypeScript check.
  Not verified: real GPU frames; no standalone frame-snapshot tool (only live Stage snapshots).
