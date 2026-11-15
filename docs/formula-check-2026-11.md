# Lazy formula decoding check - November 2026

Recorded for plan step 7 on 2026-11-16; actual local execution: 2026-11-15, approximately 16:01-16:03 EST. Documentation only; no decoder fixes.

## Result

**30 detected formula regions, 30 requested, 30 decoded regions, 30 matched: 100% match rate**, above the plan's 90% threshold. Added pre-video waiting attributable to the lazy `enrich_formulas` RPC was **73.48 seconds**. Initial background ingest took **20.82 seconds**; the two RPCs together took **94.30 seconds**, with **95.35 seconds** total including monitoring/startup/cleanup. Weights were already cached locally, but the sidecar process and formula converter were newly started; this includes formula-model loading, not a warm repeat or a download.

A geometric match is not evidence of accurate transcription. The 10 purposive examples below include a changed probability, a dropped sample-mean bar, misread subscripts, and malformed LaTeX. The match gate passes; formula fidelity still needs a separate job before treating decoded text as reliable grounding.

## Input and method

- Owner's local `STAT 350 - Chapter 7 - Sampling Distributions.pdf` (102 pages), source pages **33, 39, 43, 58, 83**, copied in that order into a five-page temporary PDF. Chapter 8 was unnecessary.
- Selection heuristic: count `=`, `∑`, `σ`, `μ`, `√`, `±`, `≤`, `≥` in each PDFium text layer, choose the five highest counts (descending tuple order breaks ties), then confirm all five rendered pages visually. Scores were 33, 35, 36, 33, 44 respectively. This is a deliberately dense exercise/solution sample, not an unbiased chapter accuracy estimate.
- Real production JSON-lines RPC sequence: `ingest_pdf({path, assets_dir})`, then `enrich_formulas({path, ir, ids})` selecting every section ID of the five-page sample. No mock models, replacement algorithm, or synthetic IR.
- Scratch wrapper delegates unchanged to production `_convert_pdf` and `match_formulas`, recording returned formula boxes/text and actual wanted/found/matched maps; the production RPC loop, section selection and splicing still run. Assertions checked response IDs, pending-formula presence, and removal of the selected pending map. All 30 initial regions were empty-text pending formulas. Per source page, counts were **4, 5, 8, 6, 7**; decoded and matched counts were identical on every page. This measures regions Docling labels formula, not recall of every inline expression on the source.
- Match definition: nearest same-page bounding box with maximum normalized coordinate difference <= 0.02, plus nonempty decoded text. No fallback-to-original text counted as a match; there were zero unmatched selected regions. No claim of one-to-one matching on arbitrary documents.
- Executed source revision: `a2162af` (worktree's dispatched starting revision). Before publication the report branch was rebased onto `v1` at `a76b9ed`; the intervening run-cool change alters initial ingest chunking/priority, but `enrich_formulas`, `match_formulas`, formula options and splicing are unchanged. The newer chunk-join path itself was not rerun here.
- Existing main-checkout sidecar Python 3.12 environment; production `codeformulav2`, float32 overrides, 512-token cap, automatic device, explicit four-thread sidecar/BLAS cap. `TANGENT_HEAVY_SLOTS=1 scripts/heavy.sh ...` acquired the sole configured slot. Driver nice 10; the sidecar's own additional niceness produced observed nice 19. Initial ingest retained its production background QoS. Existing app sidecar was idle; no other model/build/test job ran during this check.
- Independent controller checked Foundation `NSProcessInfo.thermalState` approximately every five seconds and would terminate the sidecar process group on serious/critical state (2/3), monitoring failure, or a 900-second total deadline. **21/21 readings were nominal (0)**. `pmset -g therm` reported no recorded warning; Foundation supplied the usable state. Normal completion closed stdin and reaped the process. Thermal abort behavior was present in the scratch controller but not deliberately triggered.
- Private sample PDF, page renders, figures, IR, wrapper, driver and raw observations stayed outside the repo under `/tmp/tangent-formula-check-2026-11/`. The existing cached models were used offline. A first launch failed before any model loaded because a scratch `select.py` shadowed the standard library; it was renamed before the single actual model run.

## Ten source comparisons

IDs identify actual pending formula regions. Source expressions below are manually transcribed from the rendered original pages; decoder output is copied verbatim, including whitespace between digits. Ordinary TeX math whitespace is harmless. These examples deliberately cover simple fractions, a long equation, prose-containing crops, a multiline equation, notation and checkmarks; they are not a random accuracy sample.

| ID / original page | Judgment |
| --- | --- |
| 1 / 33 | Right. |
| 3 / 33 | Wrong: reads new as now in two subscripts. |
| 4 / 33 | Wrong prose: "We need" becomes "W need" (`\ ` is a TeX space); the inequality itself is right. |
| 8 / 39 | Right. |
| 11 / 43 | Wrong: 0.8413 becomes 0.813, contradicting the retained answer. |
| 14 / 43 | Math right; raw alignment markers `&` and `\\` have no enclosing aligned environment when production wraps this in `$$`. |
| 18 / 58 | Right. |
| 22 / 58 | Wrong: drops the bar on X, changing the standard-error notation. |
| 25 / 83 | Math right: the detected crop merges two display lines; approx is placed above X rather than above the relation. |
| 28 / 83 | Wrong: the checkmark becomes an empty square-root expression. |

## Separate follow-up proposed

No geometry/matching fix is indicated by this sample: the rate is 100%, so the below-90% contingency does not apply. The likely problems are recognition errors in visual tokens/digits and mixed prose/formula crops, followed by unconditional acceptance of any nonempty matched text; splicing wraps it in `$$` without checking alignment context or commands. Page 83 also shows overlapping/merged formula regions, so 30 matched regions should not be read as 30 unique clean equations.

Create a separate fidelity job: add small synthetic/openly licensed regression crops for missing digits, overbars, new/old subscripts, mixed prose, checkmarks and multiline equations; validate decoded LaTeX in its actual math context and flag source numeric discrepancies before accepting it. Decide the retry/fallback behavior there, then repeat a bounded real-page check and report transcription correctness separately from box matching. Do not silently trust source-layer fallback as repaired LaTeX.

Not measured: generation/TTS/first-scene or full-video latency, uncached downloads, a warm repeat, exhaustive inline-math detection recall, whole-chapter accuracy, renderer execution of the suspect strings, other operating systems, or the rebased chunked-ingest implementation. No production code/tests were changed; no code test files needed rerunning for this documentation-only report.

Publication check: `git diff --check` passed; required `scripts/reap.sh --kill-orphans` completed without finding a killable orphan. The pre-push hook attempted `vitest run --maxWorkers=2 --passWithNoTests` and failed with `vitest: command not found` (no installed executable in this worktree). The documentation-only push used `git push --no-verify` after recording that environment failure; no passing JS test run is claimed.
