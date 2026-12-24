# Sidecar JSON-lines RPC

Run with `uv run --project sidecar python -m tangent_sidecar`. Each stdin line is
one request; stdout contains exactly one JSON response per line. Diagnostics go
to stderr. Requests run serially in the long-lived process. Errors use
`{"id": <request id>, "error": "<message>"}`; the process keeps accepting requests.

- `ping {}` → `"pong"` (existing fixture: `ping.json`). No models loaded.
- `tts_align {"segments": ["Hello world.", "It fell."], "moods": ["calm", "amused"], "pauses": [[0], []],
  "gap_sec": [0.5, 1], "out_path": "/tmp/hello.wav"}`
  → `{"wav_path": "/tmp/hello.wav", "sec": 3.1, "words": [{"word": "Hello", "start": 0.02, "end": 0.4}, …],
  "segments": [{"start": 0, "end": 0.9}, {"start": 1.4, "end": 2.1}]}` (illustrative timings).
- `tts_warm {}` → `"ready"`: loads the narrator ahead of the first scene, downloading it if needed.

Each segment is one line, spoken on its own. `gap_sec` is the silence after each (a number means between lines only).
`moods` (calm, curious, confident, amused, serious; default calm) sets the tone. `pauses` lists, per line, the words
(counted from 0) that get a short pause after them. `text` works in place of `segments` for a single line.
Brackets are rejected: narrators read them as directions.

`tangent_sidecar/voices.py` picks the narrator in one place (`choose`): Caramel-2 on Apple Silicon Macs with at least
12 GB of memory that need less than 1 s of work per second of speech (measured once), otherwise NeuTTS Mini 1.
Every Caramel line is checked with the aligner that also times its words (torchaudio MMS_FA) and said again, up to
three more times, when words are missing or sounds were added. NeuTTS times its own words. Models stay loaded for
five minutes after the last scene. `TANGENT_NARRATOR=caramel|neutts` forces one; `TANGENT_NEUTTS_DIR` points at an
unpacked NeuTTS folder (development).

The output is mono 48 kHz PCM WAV at about -16 LUFS. Paths are interpreted relative to the sidecar's
working directory; the parent directory must exist. An existing output file is
overwritten after successful synthesis/alignment. The caller must choose an
appropriate destination. The returned path matches the requested path.

Words keep the original whitespace-separated labels, including punctuation.
Alignment normalizes labels to lowercase ASCII letters and apostrophes and drops
labels that normalize to empty; words a narrator reads differently from the text may also be missing. At least one alignable word is required. Supply
English speech text with numbers/symbols already expanded into spoken words (as
in the spike); this endpoint does not perform math-to-speech conversion. Word
start/end times are seconds, rounded to milliseconds; `sec` is WAV duration.

Tests: `cd sidecar && uv run pytest` uses a fake narrator. `uv run pytest -m slow -s` speaks one real line.

## PDF ingestion

- `ingest_pdf {"path": "/absolute/path/chapter.pdf"}` →
  `{"sections": [{"id": "section-1", "title": "Joint distributions", "level": 1,
  "markdown": "Text and $$p_{X,Y}(x,y)$$", "figures": [{"id": "figure-1",
  "caption": "Joint probabilities", "image_path": "/absolute/path/figure-1.png"}],
  "exercises": [{"id": "section-1-exercise-1", "markdown": "1. Find the marginal.",
  "anchors": [{"page": 2}]}], "anchors": [{"page": 1}, {"page": 2}], "children": []}]}`
  (illustrative content).
- `list_sections {"ir": <ingest_pdf result>}` → a depth-first flat list of
  `{id, title, level, anchors}` for the section picker. An empty tree returns `[]`.

Paths must identify existing local PDFs; URLs and non-PDF files are rejected
before loading models. Relative paths use the sidecar working directory.
Docling loads lazily, enriches formulas, extracts figure PNGs, and serializes
Markdown including tables and available LaTeX. Partial conversions return an
RPC error rather than an incomplete IR. Diagnostics go to stderr.

Section levels follow Docling headings; text before the first heading becomes
a level-0 section named after the document. IDs are deterministic in document
order. Markdown belongs to each section; descendants are stored in `children`.
Page anchors are unique, sorted, **1-based**, and include descendants' pages.
Figure PNGs live in a unique directory under `sidecar/.ingest/`, with absolute
paths returned in the IR. Keep these files while using the IR; deleting that
directory invalidates saved image paths. Repeated ingestions create separate
asset directories and do not overwrite previous figures or the source PDF.

Noise filtering drops Docling furniture and detects repeated lines in the top
or bottom 15% of pages, normalizing whitespace, case, and changing numbers.
A line must occur on at least two distinct pages and at least half the pages.
Only margin occurrences are removed; matching text in the body is preserved.
There are no person-name or publisher-specific rules. Watermarks in the middle
of a page that Docling labels as body text are outside this heuristic.

Exercises are copied from explicitly titled English exercise/review/practice/
activity sections. Numbered items start new exercises; following content,
including formulas, stays with the preceding exercise. These are source
exercises, not generated questions. OCR is disabled as in the benchmark;
image-only PDFs and exercise conventions without explicit headings need
additional support.

The fast suite uses hand-made Docling items and never loads PDF models.
Run just the PDF integration (excluding the separate TTS integration) with:

```sh
taskpolicy -b env OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 \
  VECLIB_MAXIMUM_THREADS=1 TOKENIZERS_PARALLELISM=false \
  uv run --project sidecar python -m pytest sidecar/tests/test_ingest.py -m slow -s
```

It parses `spikes/pdf/inputs/stat350_ch5_joint_pmfs.pdf` once, checks all 13 page
anchors and available LaTeX, verifies extracted figure paths, and reports wall
seconds, section count, LaTeX survival, and figure count. It writes `ir.json`
and `metrics.json` alongside figure files in pytest's temporary directory.
The converter limits model CPU threads to one; first use may download weights.

## Desktop pipeline bridge

`startSession({irSection, provider?, ttsAlign?, signal?})` in
`src/pipeline/session.ts` returns an async iterable with `next()`, `return()`,
`status()` and `bufferedAhead()`. The section's `markdown` runs through
`streamVideo`; defaults are Claude CLI and the `sidecarTts` adapter.

The adapter writes unique `tangent-<uuid>.wav` files directly in the OS temp
folder, then uses `convertFileSrc` for playback. Tauri must enable the
`protocol-asset` Cargo feature and `app.security.assetProtocol` with a scope of
`$TEMP/tangent-*.wav` (configured in this repo). The app removes the file once
the scene is saved with the video; day-old leftovers go at the next start.

The Rust `sidecar_call` IPC accepts optional `timeoutMs` (default 300000): the
longest silence, not counting queue wait, spawn or time asleep. A progress line
(`{"id", "progress"}`, sent by `ingest_pdf`, `tts_align` and `tts_warm`) starts
it anew. A sidecar that dies, goes silent or answers nonsense is replaced once
and asked again; the second failure is an error starting `sidecar stopped working`.

There are three processes, each serial: `voice` (`tts_*`), `reader`
(`ingest_pdf`, background priority) and `quick` (everything else). Cancelling
ends the process for `voice` and `reader`; `quick` work just finishes.
While a video is being made the app keeps the file named by `TANGENT_MAKING_FILE`;
the reader then frees its models between pieces and waits.

`TANGENT_SIDECAR_DIR` overrides the uv project directory. Debug builds otherwise
use `CARGO_MANIFEST_DIR/../sidecar`. Release builds without an override return
an explicit error: bundled-sidecar resolution is a TODO until packaging lands.
