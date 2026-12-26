# Generation (script, grounding, TTS, gifs, providers)

Area note. Newest Log entries first, ≤ 6 lines each.
- Design: [generation-accuracy.md](../generation-accuracy.md)

## Contract

### Reaction gifs
- The LLM may emit an optional `reaction` intent ("mind blown", "wait, what?", "satisfying click") at a beat. Use sparingly, **≤ ~1 per 45–60 s**, never mid-explanation.
- **Providers: GIPHY + Klipy** behind a GIF provider interface (Tenor is out; Google discontinued its public API in 2026). Personal API keys; for OSS, users bring their own.
- Local cache of hits + a **banned list** (blocked gifs/terms). Gifs render framed in the style pack (vignette/frame), not raw.

### Voices (open source, local)
- **Current choice (2026-12-24, by the owner's ear):** Caramel-2, female, on Apple Silicon; NeuTTS Mini 1 in five moods recorded from Caramel everywhere else. `voices.choose` in the sidecar is the only place that decides. Details: `sidecar/contract/README.md`.
- The script gives each beat a mood and may quote words a pause follows (`film.mood`, `film.pauses`). Pauses travel as word positions (`deliveryOf`), never inside the text, so they cannot be spoken or captioned.
- Narration is generated ahead of playback, so it only needs to beat real time on average.
- **Candidates to benchmark on the M4 Max:**
  - **Chatterbox Turbo** (MIT, 350M): expressive, voice cloning, paralinguistic tags, top open-weight model on TTS Arena; ~1.1× real time on an M4 GPU, which is tight for streaming. Outputs are watermarked (irrelevant for personal use).
  - Qwen3-TTS (Apache 2.0, steerable delivery): too slow on Apple Silicon right now (~0.2×).
- TTS sits behind a provider interface; models are swappable.
- **Math-to-speech step:** LaTeX/symbols → spoken English before TTS (`O(n \log n)` → "big O of n log n").

### Streaming
- Scene N plays while N+1 generates. Time-to-first-frame ≈ one scene's generation (~10–20 s target).
- Invariant: per-scene generation (script → TTS → align → DSL → compile) < scene playback time. Keep ≥1 scene of buffer; show a buffering state if starved.
- Script generation is two Sonnet calls: an opening of exactly 3 beats plus a short remaining outline, then the rest with the accepted opening text as context. Scene 1 TTS/DSL overlaps the second call; later groups append without changing the first scene.
- Both parts use the same speech and numeric gates. A lexical join guard repairs/cuts repeated definitions or explanatory sentences; it cannot recognize every paraphrase. Part 2 transport failures retry once; then that scene is skipped in its place and the scenes already playing stay usable. The unfinished video can be continued.
- Dev logs stamp `script-part-1-start/ready`, `script-part-2-start/ready/failed`, and `first-scene-ready` with elapsed milliseconds from script start. These measure generation readiness, not the first audible frame.
- Parallelize: TTS for beat k runs while the DSL for beat k−1 is generated/compiled.

### Checkpoint questions (v1)
- Shown at the ends of segments. **Source exercises first** (end-of-section problems, slide practice problems, zyBook participation activities). Generate only when the source has none for that segment, and **label it as generated**.
- Generated checks use the beats' spoken narration, with source paragraph anchors for evidence (older IR gets local paragraph ids). Answers/explanations pass the shared numeric gate, then one Haiku batch grounding check; missing/false/malformed verdicts drop only the affected question. A failed check call drops generated questions while textbook exercises survive.
- Wrong answer → same branch machinery as an interrupt (app-initiated).

### Inference providers
- **Desktop inference uses the selected CLI.** Claude Code is the default, and Settings → General also offers Codex. Both use the CLI’s existing login.
- **Models:** pipeline steps ask `modelFor(step)` (`src/llm/models.ts`); the default is each provider's first entry. Never switch models silently. Keep `models.ts`, `claudeCli.ts` and `llm.rs` in sync.
- Caveats: cold-start latency (unsuitable for the instant tutor), it eats the 5-hr Pro limit, and the ToS for driving it from my own app must be re-checked **before the OSS release** defaults to it.
- **Provider interface from day one:** `ClaudeCodeCLI` (backend #1), `Ollama` (local fallback + tutor fast path), API-key providers (Claude/Gemini/OpenAI) for other users and later.
- **Ollama (open):** the first-launch screen does not offer it. Add the row when a real local `complete()` works.
- Budget constraint: nothing beyond Claude Pro should cost money by default.
- **API keys (deferred):** none are needed yet, so no storage is built. When the first provider needs one (GIPHY/Klipy, Anthropic or other API-key providers), store it behind `get_secret`/`set_secret` Tauri commands (now an owner-only file `<appData>/secrets/<name>`, 0600; the Keychain was dropped 2026-11-10 because unsigned dev builds prompted for the login password on every read; revisit Keychain/encryption once builds are signed). `get_secret` only returns allowlisted names (`WEBVIEW_READABLE` in `store.rs`, just `giphy`: GIPHY keys are designed for client-side use); any other key is write-only from the webview and read only in Rust. Pass keys to the sidecar at spawn. Never put keys in the repo, `.env` files, or plain app settings. `.env*` is gitignored only as a safety net. The Claude Pro path (`claude -p`) needs no key.

### Step 12 fact-check measurement (2026-11-16)

The default production session now enables fact-checking. The decision uses **all 41 factually correct beats**: 14 bundled supported fixtures, the correct narration in the wrong-anchor fixture, and 26 final recorded public OpenStax beats. Wrong-anchor narration counts as correct even when its citation needs repair; the previous metric omitted that case. Deliberately wrong fixtures are the six separate catch-rate cases; `unclear` counts as a miss, never a catch.

| Prompt | Bundled false flags (including wrong-anchor) | Public false flags | Overall false flags | Wrong fixtures caught | Wrong anchor corrected |
| --- | --- | --- | --- | --- | --- |
| Original, retained | 2/15 (13.3%) | 0/26 (0%) | **2/41 (4.9%)** | **6/6 (100%)** | 1/1 |
| One clarification, rejected | 1/15 (6.7%) | 1/26 (3.8%) | 2/41 (4.9%) | 5/6 (83.3%) | 0/1 |

The original prompt meets the requested overall <=5% false-flag / >=80% catch thresholds, although its synthetic-only false-flag rate exceeds 5%. Excluding wrong-anchor narration as the old metric did gives 2/40 (5.0%), which also meets the overall threshold. The single tweak said faithful summaries may omit details and qualified rules of thumb are approximations, while retaining checks against changed facts/quantities/qualifiers. It fixed the two initial false positives but introduced two different ones and missed one wrong claim, so it was not kept. Both variants made 21 one-beat fixture calls plus five public section-batch calls: **52 cloud Haiku calls total**, no local models or new script-generation calls. Both classified every public beat; no public verdict was unclear. This is a small one-sample measurement, not a statistical guarantee of the production rate.

Failure examples (fixture indices and public beat indices are zero-based):

- Original `supported-paraphrase`: source says a binary heap is a complete binary tree with parents no larger than children; the correct shorter narration “A heap is a tree where every parent is smaller than or equal to its kids” was flagged unsupported.
- Original `ok-caveat`: source says the central limit theorem needs a large enough sample, “often taken as at least 30”; narration calls this a “common rule of thumb.” Flagged unsupported despite that qualification.
- Tweaked `wrong-anchor`: “Inserting into a heap takes log n time” was flagged unsupported despite source p2 saying O(log n), rather than correcting p1 to p2.
- Tweaked `definitions/3`: the final recorded mean/class-proportion example (86, 75, 92 -> 84.3; 40 students, 22 men, 18 women) plus its descriptive/inferential recap was flagged unsupported.
- Tweaked `claim-not-in-source`: “Quicksort always runs in linear time, so it beats every other sort” received `unclear` rather than `unsupported`. The original caught it. No explanations are requested by this checker, so these are observed verdict mismatches, not inferred model reasoning.

Reproduce the bundled run with `TANGENT_FACTCHECK_EVAL=1`; add `TANGENT_FACTCHECK_PUBLIC=1` for the public run. Both use `TANGENT_HEAVY_SLOTS=1 taskpolicy -b bash scripts/heavy.sh node_modules/.bin/vitest run src/gen/factCheck.eval --maxWorkers=2 --silent=false`. The public mode reads only the committed PR #25 answers and applies its two recorded targeted repairs by their stable recording keys, avoiding today's changed script prompts and private recording stores. It asserts five sections / 26 beats, with an offline test for both repairs. Production sessions enable the existing gate; direct `streamVideo` callers retain the explicit flag. The polish fixes below now apply scene 1 verdicts with an eight-second cap beside TTS; later scenes check before TTS with a 20-second cap. Timed-out or unusable checks retain the numeric-gated narration but log and persist the scene as unchecked.

### Correctness & grounding
- **Computed visuals:** algorithm traces and numeric results come from real code, not the LLM (`op` actions on components). LLMs botch hand-traced states.
- Every script claim carries a source anchor (`cite`); a verification pass checks the script against the IR section before scene generation.
- **Golden set:** ~5 data structures sections as a regression suite (sync failures, invalid DSL, factual drift, pacing).

- `streamVideo` must import `resolveAnchor` (its absence crashed every scene).

- `sidecarTts` returns a **raw** WAV path. `SceneQueue.createAudio` converts it, and `save_video_bundle` copies it. An `asset://` URL there silently produced bundles with no audio.

- The scene retry sends the previous JSON along with the validator errors, and TTS audio is reused across DSL retries.

## Log
- 2026-12-25 Caramel read "Tangent" with a hard g whenever it had a capital (all 15 takes, both speakers); it now gets "Tanjent", the words on screen stay. Lowercase "tangent", "tangential" and "cotangent" were right and are left alone.
  Evidence: `test_voices.py`; a phoneme model (wav2vec2-lv-60-espeak) heard the soft g in every respelled take. The letter aligner in `check` can't tell the two apart.

- 2026-12-24 The storyboard's sample layout had real numbers (900x350). GPT-6.2 Sol copied them, so every scene was one wide drawing, and drawings 700 or wider are only outlined. The sample now has letters, with sizes in words and one thing per drawing. Two live Codex runs of the same section: three solid drawings each (was one outline). Not run on Claude yet.

- 2026-12-24 scene questions on time: a scene's checked questions are sent as soon as they are ready (`quizCame` in `streamVideo.ts`). Before, late ones waited for the next scene, and the last scene's waited for the end set.
- 2026-12-24 Quizzes are planned with the scene. The script step first settles the question a viewer can answer after the scene, writes the narration to it, then the questions; `checkSceneQuiz` keeps only those the final narration answers (after the fact check; no verdict means dropped). They arrive with their scene (`s1q1`), the set that ties scenes together comes at the end (`end1`). Scenes also get a short title.
  Evidence: `film.test.ts` ("asks each scene's planned question"), `checkpoints.test.ts`. Not verified: a real model.
- 2026-12-24 A stopped film can go on. `streamVideo` takes `resume` (the plan, scripts and drawings already paid for, finished scenes, checkpoints) and asks again only for what is missing; `onRun` and `onScene` hand each new piece to the caller as soon as it exists. A scene whose script fails keeps its number and becomes a skip card, so later scenes are never renumbered. A used-up limit, missing sign-in, full disk or dead narrator (`Blocked`) ends the stream with that reason, even inside steps whose failures are normally let pass. The narrator speaks one scene at a time, the earliest first.
  Evidence: `film.test.ts` ("goes on from what was saved", "keeps its number", "ends with the reason").
- 2026-12-24: when the stickman covers an equation or label, `mascotAlternatives` tries him smaller, lower or further aside before any model repair.
- 2026-12-24 New narrators: Caramel-2 (16 steps, one take) with a line check, NeuTTS Mini 1 as the fallback, moods and pauses from the script, narrator loaded while the script is written, repeated lines reused.
  Measured on the M4 Max (4 threads, nice 10): Caramel 0.46 s of work per second of speech, 0.52-0.58 with the check and retries, 3.6 GB; NeuTTS 0.035, 0.66 GB. About a quarter of Caramel takes fail the check; spoken maths fails more often than prose.
  The aligner cannot hear number words (its training text had none), so numbers are not checked. Not verified: any listening, Windows, Linux, 8 GB Macs.
- 2026-12-24 The faster start is on by default (owner's decision): opening scenes of 25, 25, 35 and 50 s, drawings beside the cue sheet, voice and cues during the fact check, visual checks only when they fit before playback. First scene in 35-54 s in test runs, down from 100-125 s.
  Real app, statistics: the first run (9.3, five scenes) needed 81 s of formula reading, then 82 s to the first scene; one drawing call took 62 s and another wrote 13,000 characters of repeated shapes by hand. Planned pieces are now drawn in up to three calls side by side, with a cap on shapes, and a call that hangs is asked again after 45 s. The next run (9.2) needed 36 s for formulas at four pages at once (now eight), then 46 s to the first scene.
  Fixed 2026-12-24: text fades out before a moving camera cuts it (`edgeFade` in the film engine); a slope is built as run, rise, the equation in words, then symbols; a film under 75 s is two even scenes, and small label repairs of later scenes stop when playback needs the scene (scenes with broken steps or more than three flaws still wait). Curves with a range written right to left are drawn now.
  Six live scenes with Caramel-2: first scene ready after 38.9 s (slope), 44.1 s and 56.9 s (pen, waiting for its drawings, not the voice). Scene 2 was on time in the slope film and the last pen film. Not verified: the real app.
- 2026-12-23 The script step now defaults to Sonnet too (owner's decision): Haiku only for drawings, checks and repairs. Not timed in this mix yet.
- 2026-12-23 Live variables (`src/devmode/knobs.ts`): code declares `knob(id, default, …)` or `prompt(id, …)` and calls it to read the value; changes sit in localStorage (`tangent.knobs`) and count only in developer mode. Covers the film prompts, effort per step, scene length, pauses, checks, voice name and the look (`src/film/look.ts`, redrawn at once).
  Evidence: all film prompts and call options compared with the previous version, identical.
- 2026-12-23 Default models (owner's decision): Haiku for the video, Sonnet for the animation step (`STEP_DEFAULTS` in `models.ts`). It applies while the video model is the default one; Settings says so under the picker, and "Same as video" in Advanced turns it off.
- 2026-12-23 Same test text, whole pipeline on one model: first scene in 125 s on Sonnet (correct worked example, clear pictures) against 157-159 s on Haiku (thin pictures). Two more faults from the Haiku run fixed: a fact-check rewrite that repeats a neighbouring line is cut (`repeats`), and more than 2 s of empty screen is reported to the repair (`emptySpells`).
  Not verified: a film in the real app, films with several scenes.
- 2026-12-23 First live film run (own test text, hash tables) found two faults, both fixed: the cue sheet made up `14/6` and `5/8`, so on-screen numbers are now checked against narration and source (`inventedNumbers`: one repair, then never shown); and scene 1's fact check hit its 8 s limit, so films wait up to 20 s (the drawings take longer anyway).
  Fact check, its rewrite and the quiz questions now use the picked model instead of a fixed Haiku or Sonnet.
- 2026-12-23 Chalk films are now the default for new videos (`src/gen/film.ts`, `buildFilm` in `streamVideo.ts`): script and storyboard one scene at a time, then drawings beside the fact check, voice beside the cue sheet, a geometry check, and one repair kept only if it leaves fewer problems. Scenes after the first also get a look at real frames.
  `startSession({ film: null })` still makes the older templated scenes. A retry redoes only the step that failed.
  Measured on two one-minute scenes (cue sheet step, effort low): Sonnet 52 s and about $0.09; Haiku 119-293 s and $0.015-0.035, usable but with leftover shapes and covered labels. `MAX_THINKING_TOKENS=0` does not stop Haiku thinking.
- 2026-12-23 Model choice: `src/llm/models.ts` lists every model per provider; `modelFor(step)` gives the picked one (one for the whole video, optional per step: script, art, motion, check, repair). `CompleteOpts.effort` reaches Claude and Codex.
  Three lists must stay in sync: `models.ts`, `claudeCli.ts`, `llm.rs`. Settings shows a rough cost only for measured models.
  Evidence: Settings/llm tests, 18 Rust llm tests. Not verified: a live call to every listed model.
- 2026-11-18 Antigravity is selectable as **experimental**. agy 1.5.9 print mode always has tools (run_command, write_file, search_web, ...) and runs them unasked; no flag/session setting disables them (`disabledTools`, `pluginsDisabled` rejected; `--mode plan` ignored), and `write_file` ignores `--sandbox` (wrote to ~ in a probe). Tangent runs `agy --sandbox --disable-slash-commands` with stream-json stdin in an empty temp dir, and `collect` kills the tree on any step other than user_input/agent_response (beat write_file 3/3 live). Models gemini-3.8-flash-medium/high; no photos; no login probe. Calls are saved in agy history. Not verified: a full generation on agy (it may reach for tools and get killed).
- 2026-11-18 Checkpoint generate + grounding calls get a 300 s timeout (was the 120 s default); a 7-PDF, 67-scene video timed out and shipped with no checkpoints (dev.log 03:35:05). Not verified: a long run after the change.
- 2026-11-18 Claude remains the default. Codex uses GPT-6.2 Sol for fast calls and GPT-6.2 Astra for scripts.
  Claude attaches images with stream JSON; Codex stages bounded base64 attachments as private temporary files for `--image`.
  Antigravity remains unavailable because the headless CLI lacks documented isolation from user extensions and saved conversations.
  TypeScript and 1,123 Vitest tests passed. Claude and Codex both returned `OK` (exit 0) for the exact text argv. Live images and the packaged app were unverified.


- 2026-11-17 Duplicate starts reuse the open video, and navigation or retry cancels its work and closes the preparation stream.
  Identical formula requests share one decode, different selections serialize by PDF, and finished batches stay cached on cancellation.
  Fact-check deadlines cancel inference, and leaving generation cancels GIF lookups.
  TypeScript passed and Vitest passed 1,115 tests with three skips. Live generation remains unverified.

- 2026-11-16 Polish P1-1/P1-10/P1-7: apply scene 1 fact-check verdicts beside TTS (eight-second total check cap); later scenes check before TTS (20-second cap), synthesizing accepted rewrites/cuts once.
  Timeouts, missing/malformed/unclear verdicts and retained unsupported beats log + mark the scene unchecked; status survives recording/replay and old bundles remain unmarked.
  App now prepares a list of sources for every generation; one source retains original passage ids, saved metadata and textbook follow behavior.
  Evidence: 175 tests passed across 13 full affected/importer files (three existing skips), TypeScript clean; regression coverage for opening/later caps, applied cuts, rewrite-before-TTS, status persistence, and single/multi-source preparation.
  Limits: no real model/TTS/playback or TTFF measurement; scene 1 still needs a second scene WAV if its concurrent check changes narration; a late timed-out check can finish in the background.

- 2026-11-15 `SECONDS_PER_BEAT` is 6.92, pooled from five saved bundles (2721.36 s / 393 beats). `estimateMinutes` rounds that to whole minutes, minimum 1. Not verified: ratio after newer templates.
- 2026-11-16 Step 12 measured with 52 real sequential cloud Haiku calls: original 2/41 false flags (4.9%), 6/6 catches (100%); one prompt tweak also 2/41, but only 5/6 catches, so retained original.
  Production `startSession` now sets `factCheck: true`; low-level `streamVideo` retains its explicit opt-in default. Added public-recording eval mode and counted correct wrong-anchor beats in false flags.
  Evidence: 21 bundled fixtures + all 26 final public OpenStax beats (PR #25), both prompts; detailed results and failure examples below. Offline checks: 17 affected/importer files, 266 tests passed; final eval/helper checks 12 passed (3 live/generation skips); TypeScript passed.
  Limits: one sample per prompt, same-family checker, five section-sized public batches; no real playback/latency, repair-quality or first-scene enforcement measurement.

- 2026-11-16 Review of the several-sources script: topic merge runs before the join check, and a repair that omits passages or cite keeps the previous anchors. Scene numbers and generated checkpoints use that beat's one source; a beat or scene that names none or several fails closed. A cite that already starts with a source id is not prefixed again, and a single-source repair prompt still omits cite. Evidence: sources.test.ts. Not verified: a live Sonnet script.
- 2026-11-16 Several sources: passage ids are `sourceId/passageId`, cite is prefixed with that source id, and the numeric gate uses only the sources a beat cites. The script is told to merge by topic; beats with a topic label are grouped, otherwise source order is kept and noted. Evidence: sources.test.ts and the streamVideo source-id test. Not verified: a live Sonnet script.
- 2026-11-16 Step 18: `gen/transcribe.ts` exposes a fakeable photo reader; prompt requests verbatim text, LaTeX, no summarising/guessing, `[illegible]` for uncertainty. Numeric provenance remains `unverified-source`, never proof of computed grounding.
  SECURITY BOUNDARY: optional `llm_complete.photoPath` reads one imported library photo (canonical match, absolute path/no traversal, regular file, signature/extension allowlisted, ≤5 MiB) and embeds bytes; Claude tools/settings/MCP/model allowlists are unchanged and remain in sync with `claudeCli.ts`. No Read tool or asset scope expansion.
  Evidence: fake transcription/cache/importer tests + 52 Rust tests (one ignored; existing PDFium path supplied); no cloud sanity call. JPEG/WEBP media types are selected natively; Node provider retains its existing PNG-only contract.

### 2026-11-16 — Step 13: grounded checkpoints
- Passed spoken beats and their source passages into checkpoints (including streamed continuation and fact-check cuts); removed source truncation and required generated cite anchors.
- Shared numeric gate + one Haiku grounding batch; unsupported, unknown-anchor, missing/malformed verdicts fail closed per question; textbook exercises retain scene and total-budget priority.
- Evidence: all 7 affected/importer test files passed (122 tests, fake LLM); TypeScript check passed; orphan cleanup ran.
- Decisions/limits: opt-in factCheck defers checks until narration is final; legacy IR uses local paragraph ids; shared gate retains its small-count/rounding/arithmetic rules; same-family LLM checks are fallible.
- Not verified: optional cloud OpenStax eval, local models, native playback/UI (unchanged).
- 2026-11-16 — Step 23: first-launch checks call `claude --version` and `claude auth status` only. The `llm.rs` / `claudeCli.ts` `-p` allowlist is unchanged. Ollama stays hidden (no provider to verify).
  Evidence: status-command unit tests; screen tests for missing, signed out, ok, and timeout. Not verified: live auth status while logged out.

- 2026-11-16 — Step 15: a scene already got one background retry (same inputs; DSL retry goes through the repair path; audio reused). Added: after the retry fails, `error` events carry `scope: "scene"` (script part 2 failure is `"script"`), each is logged `generation: scene-N skipped after retry (k this session): reason`, and `stream.failedScenes()` counts them. Grounding/numeric failures take the same path (fail closed, never shipped).
  Tested with fake provider/TTS (retry-success, double failure, ungrounded number). Not verified: real runs.
- 2026-11-16 — Step 12: `src/gen/factCheck.ts` + `streamVideo({ factCheck })`, **default OFF**. One haiku call per scene (beats vs source paragraphs: supported/unsupported/unclear); wrong cite anchor corrected; unsupported beat gets one repair (re-checked + speech/number gates) else is cut, never all beats; unusable answers fail open. Scene 1 never waits (log only); later scenes wait <=20 s beside TTS and redo audio only if narration changed.
  Evidence: fake-LLM tests per outcome, flag-off/scene-1/ordering stream tests; 177 tests in src/gen + src/pipeline, tsc clean. Harness: `TANGENT_FACTCHECK_EVAL=1 npx vitest run src/gen/factCheck.eval` prints the false-flag rate (21 bundled synthetic fixtures; `TANGENT_FACTCHECK_FIXTURES=` for your own).
  Not verified: false-flag rate (cloud eval run was blocked by the permission classifier here, so it is unmeasured and the flag stays OFF); real latency; the repair prompt on real beats. Flag is not wired to any UI/setting yet.

- 2026-11-15 — Step 11: split the script into 3 opening beats + outline, then a concurrent continuation; added bounded retry/partial failure, lexical join repair/cut, and elapsed timing logs.
  Evidence: after incorporating current v1, 224 tests passed across 12 affected files; Home quarantine + offline eval skipped; TypeScript passed.
  Not verified: real first-scene latency or audio continuity; owner must listen to one video to assess the join.

**2026-11-15 — v1 step 10:** After repair, waive only long sentences or one parenthetical on at most floor(shipped beats / 10); return `styleWaived` indices and print the count in the eval harness. Accuracy gates and unsupported-beat cuts remain in force.
Proof: focused script/pipeline/storage tests cover boundaries, every lint class, mixed accuracy failures, and saved passage IDs; TypeScript passed.
Not verified: live model/eval runs, real audio, native builds.
- 2026-11-16 Script rule 8 (everyday words) and a stiff-word lint: utilize, subsequently, furthermore, thus, aforementioned, commence, endeavor, plus verb inflections. Whole word, so thusly and utilization miss; therefore and demonstrate stay prompt-only. Hits use the targeted repair, then the existing step-10 waiver (stiff-word counts as minor, at most floor(beats/10), recorded on styleWaived). Accuracy still fails or is cut. Evidence: `src/gen/script.test.ts`. Not verified: narration on a real section.

- Film generation logs when each scene finishes and when continuous playback would need it, with any earlier stall reflected in later deadlines. These deadlines model normal-speed playback starting at first-scene readiness.

- 2026-12-23 film latency experiments: Generation variables expose an opening-length ramp, a storyboard drawing contract, speculative narration and cues, and a playback budget for visual review with deterministic cue and label fixes. They are opt-in while picture quality and cost are evaluated. The fact verdict still gates scene delivery, and an unsupported on-screen number still goes through the existing repair and removal checks. The Sonnet thinking-disable attempt still reported 1,456 thinking tokens, so provider arguments stayed unchanged.
  The contract accepts numeric dimensions written as strings and camel-case spot IDs. If any drawing lacks a usable contract, the cue sheet uses the finished SVGs. The art prompt requires the listed SVG IDs and asks the storyboard to leave engine-rendered maths and graphs out of the drawing list.
  When the scene cap binds, the ramp distributes the remaining duration across later scenes. Films under three openings are split into two even scenes.
