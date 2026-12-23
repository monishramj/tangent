# Rethink handoff (2026-12-23)

Approved: chalk look, maths style, voice direction, library views. Commits to `ui/desktop-revamp` are allowed; no push, never main.

## Next, in order
Done 2026-12-23: item 2 (all five commits, ff03267). Item 1 is ported and committed (tsc clean, 1,316 tests pass) but not yet reviewed: compare frames with the prototype and try it in the real app.
1. Engine port `packages/motion/src/film/**` (written by a Sol worker): review against `chalk/chalk-engine.js`, get `bunx tsc --noEmit` and tests clean. The pre-commit hook type-checks the whole tree, so nothing can be committed before that.
2. Commit in five parts: (a) the staged index as is, desktop library; (b) `docs/areas/library.md docs/history.md src/App.tsx src/App.test.tsx src/home src/player/PlayerScreen.tsx src/storage/watchProgress.ts`; (c) motion polish: `CLAUDE.md docs/motion-identity.md packages/motion/src/dsl packages/motion/src/stage src/dev/samples.ts src/gen/scene.ts src/gen/scene.test.ts`; (d) this folder without `audio/` and `films.html`; (e) the engine port with `packages/motion/{package.json,src/index.ts}`, `bun.lock`, `docs/areas/motion.md`. Leave `demo/*.mp4` out.
3. Haiku against Sonnet: compare motion sheets at medium and low effort (`chalk/call.sh`, `chalk/sheet.py`). Haiku at medium spent 20k thinking tokens and 91 s on the script ($0.011), so low effort matters.
4. App generation: `src/gen/film.ts` (prompts from `chalk/script-prompt.txt` and `chalk/pipe.py`; repair from `chalk/repair.py` and `applyfix.py`), a film branch in `streamVideo.ts`, `effort` in `CompleteOpts` + `claudeCli.ts` + `llm.rs` (keep in sync), optional `film` field on the scene event and `StoredScene`, a canvas `FilmStage` in `PlayerScreen.tsx`, Settings quality (default Haiku, Best Sonnet). Keep grounding and fact checks. Keep `scene.beats[].say` and the timeline so captions and the tutor work.
5. First scene now takes over 2 minutes: run art and audio in parallel, play scene 1 before its visual check.
6. Colab notebook for the distilled voice (speed test first), then replace Pocket and the aligner.

## Decision: model choice (2026-12-23)
Settings lets people pick any model their provider offers (Haiku, Sonnet, Opus, Codex models). One picker for the whole video by default (Haiku), with an optional "Advanced" part that sets a model per step: script, drawings, animation, visual check, repairs. Show a rough cost per minute only for models we measured. Extend the allowlists in `llm.rs` and `claudeCli.ts` together. Never switch models silently.
