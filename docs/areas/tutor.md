# Tutor / interrupts

Area note. Read with `CLAUDE.md`. Newest Log entries first, ≤ 6 lines each.


## Contract

### Tutor / interrupts
- Fast path: on pause + question, respond within ~2 s (voice, PocketTTS) and start **drawing annotations on the current scene via the DSL** (circle, highlight, arrow to `object.id`).
- Context passed: IR section, transcript up to the current word, the live scene graph (object IDs + states), the active question thread and relevant passages.
- The instant response can't depend on Claude Code CLI cold start → a small local model (Ollama) handles acknowledge + annotate, and Claude produces the substantive answer.
- v1 slow path: stream an **animated branch** through the same scene pipeline, then rejoin.
- After a branch, resume at the **start of the current beat**, not the exact word.

- Tutor gets the real narration transcript (was empty) and thread history for follow-ups.

## Log
- 2026-12-13 Matched hints, calculations, causes and location questions to the missing step. Kept the current subject through short replies and filtered repeated and unavailable slot targets locally. 59 focused tests passed with motion. Real model answers still need listening.
- 2026-12-12 Added teaching targets for individual grouped items and fraction parts. The tutor gets the current partition and the newly visible slices after a cut. Covered in the focused suite with timeline state tests. Native interrupt playback pending.
- 2026-12-12 A chart exposes only revealed values to the tutor. Labels fit around bars, point values and category names.
  Tested label placement and checked both example plots in a browser. Live tutor output remains untested.
- 2026-12-12 Short replies keep the last concrete problem in context. Repeated confusion prompts a different example or explanation.
  Tests cover topic changes, acknowledgments and repeated follow-ups. No live model evaluation.
- 2026-12-12 Follow-ups use the opening, relevant earlier exchange, latest turns, prior marks and current passages.
  The prompt asks for a smaller step and a different explanation when the student is stuck.
  Reopening a thread seeks to the paused frame. Each reply can restore its own labels, pointers and links.

**2026-11-15 — v1 step 10:** Prefer the narrated beat’s source paragraphs before keyword retrieval, within the existing passage budget. Carry optional passage IDs through scene events and saved bundles; load cached section text for replay, with keyword fallback for older bundles.
Proof: retrieval paraphrase/budget tests, active-beat/gap selection, live-player and saved-video prompt tests passed; TypeScript passed.
Not verified: live tutor/model answers or native playback; cached IR is required to resolve IDs.
