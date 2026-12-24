# Rethink handoff (2026-12-23)

Approved: chalk look, maths style, voice direction, library views. Commits to `ui/desktop-revamp` are allowed; no push, never main.

## Done (2026-12-23)
1. Engine port reviewed: accent bug fixed, 120 frames match the prototype exactly.
2. Earlier work committed.
3. Haiku against Sonnet on the cue sheet (effort low, one-minute scenes): Sonnet 52 s, about $0.09, clean. Haiku 74-293 s, $0.015-0.035, tells the story but leaves shapes behind and covers labels; it can be slower than playback. Switching its thinking off did not work (`MAX_THINKING_TOKENS=0` is ignored). Whole pipeline on one model, first scene ready: Sonnet 125 s with correct, clear pictures; Haiku 157-159 s with thin ones. Decided: Sonnet for script and animation, Haiku for the rest.
4. App generation: `src/gen/film.ts`, `buildFilm` in `streamVideo.ts`, `src/film/FilmStage.tsx`, saved videos, per-beat pauses, model choice in Settings. On-screen numbers are checked against narration and source.

5. Letters are chalk too, a little calmer than the drawings.
6. Developer panel: prompts, variables, live scene editing, AI calls and the log, without a rebuild. "Animate again" has not been run on a live model yet.

## Next, in order
5. First scene: drawings run beside the fact check, voice beside the cue sheet, no visual check for scene 1. Measured live on Haiku: 157 s (script 21, drawings 31, cue sheet 74, repair 31). The cue sheet is the slow part.
6. Voice: compare Phonon 31M, ZONOS3-Mini and Caramel 2 on the same narration and let the owner listen (NeuTTS Mini 1 needs a gated download and caps free commercial use at $1M a year). If Caramel still wins: run `voice/caramel-speed-test.ipynb` on a Colab GPU (the owner has to do this) and report the last table. Then make the training set and train the small model (tiny-voca recipe), then replace Pocket and the aligner.
7. Generate a film with several scenes (only one-scene films were run live) and see whether playback stalls between scenes.
8. Last, once everything else is done (owner's wish): play a film in the real app (WKWebView): sound, seeking, pausing, asking the tutor, reopening a saved video, and smoothness. One frame costs about 2 ms to draw, but Orca's tab throttles any canvas (a trivial one got 26 fps), so smoothness could not be judged there.

## Decision: model choice (2026-12-23)
Settings lets people pick any model their provider offers (Haiku, Sonnet, Opus, Codex models). One picker for the whole video by default (Haiku, with Sonnet for script and animation), with an optional "Advanced" part that sets a model per step: script, drawings, animation, visual check, repairs. Show a rough cost per minute only for models we measured. Extend the allowlists in `llm.rs` and `claudeCli.ts` together. Never switch models silently.
