# Speed plan: first scene in under 60 seconds, no stalls after it

## Where the time goes now
One live run on Sonnet, one 51 s scene, first scene ready after 125 s:

| Step | Takes | Waits for |
|---|---|---|
| Script and storyboard | 23.8 s | - |
| Rewrite of lines that broke a rule | 1.8 s | script |
| Drawings | 16.6 s | script |
| Fact check (Haiku) | 6.4 s | script, beside the drawings |
| Voice | 4.0 s | fact check, beside the drawings |
| Cue sheet | 67.9 s | drawings |
| Repair | 14.9 s | cue sheet |

Two facts decide the plan:
- **About two thirds of the cue sheet call is hidden thinking.** Two separate Sonnet runs at low effort wrote about 8,000 tokens each, 5,450 of them thinking; the first visible character came after 41 of 52 seconds.
- **Writing time grows with scene length.** Starting the CLI costs under a second, so a warm process is not worth building.

## Targets
1. First scene ready in 60 s or less: median of three different sections, none above 75 s.
2. No wait between scenes in a film of at least five scenes, played at normal speed.
3. The pictures are as good as now. Speed that costs clarity does not ship.
4. Cost per minute of film no more than 15% above today's.

## Changes, in this order
Measure after each one and keep it only if it helps.

### 0. Measure
Record per call: step, start, end, input and output tokens, thinking tokens. Record per scene: when it was ready and when playback needed it. Put a timeline of the last film in the developer panel's Calls tab, only if it is a small addition. Make the test runner repeatable: it takes a section file and writes a timing table and the finished film.
Use three sections of about 400 words that you write yourself: one about a physical thing, one process, one maths. No textbook text.

### 1. A short opening that grows (largest sure gain)
Scenes are about 25, 25, 35 and 50 s long, then the normal length. The opening is a real scene with one surprising idea, 3-4 beats and at most 3 drawings, not a title card. The total length of the film for a chosen level of detail stays the same. Make the lengths one live variable.
Later scenes must be ready before they are needed. By the measured rates the ramp gives (ready / needed, in seconds): scene 1 at 50, scene 2 at 64 / 75, scene 3 at 93 / 100, scene 4 at 135 / 135, scene 5 at 182 / 185. Scene 4 has no slack, so change 5 matters.

### 2. Cue sheet and drawings at the same time
The cue sheet waits for the drawings only to learn their size, spots and parts. Let the script decide those instead: each drawing gets a width, height, named parts and named spots with coordinates. The drawings prompt must follow them exactly, and the cue sheet prompt lists them.
Then make the drawings fit, without a model: scale a drawing whose viewBox differs to the agreed size; use agreed spots when the drawing omits them. A step that names a part the drawing lacks goes to the normal repair.
Risk: spots chosen before the drawing exists can miss, for example a hand that is not where the script said. Compare the same three storyboards both ways. If contact points look worse, keep this for scene 1 only, or drop it and say so.

### 3. Less thinking in the cue sheet
Try in this order, and keep the first that does not hurt the pictures:
- a documented way to limit or turn off thinking for Sonnet in the installed Claude CLI (check its help and official docs; `MAX_THINKING_TOKENS=0` is known not to work on Haiku);
- prompt wording that removes the reasons to plan at length: a fixed layout grid with named places (left, centre, right, label row) so positions are chosen, not calculated; a short worked example for a drawing scene and for a maths scene; "write PLACE at once";
- both.
Keep the thinking effort a live variable per step. Users can still pick any model.

### 4. Start on what will probably stay
Start the voice and the cue sheet while the fact check still runs. If the check changes a line, redo the voice, and redo the cue sheet only when a cue it uses is no longer spoken or the changed beat's picture is now wrong. Nothing may play before the check has answered or timed out, exactly as today. Never weaken the fact check or the number checks to save time.

### 5. Fix simple faults without a model, and polish only when there is time
- Move a label to the nearest free place, raise text that is too small, and match a cue that is not spoken word for word to the nearest spoken words. These replace a model repair when nothing else is wrong.
- Scene 1 calls the repair model only for faults a viewer would notice: unreadable lines, missing things, an empty screen, made-up numbers, words covered or cut off.
- Later scenes get the visual check and its repair only if they finish before playback needs them. Otherwise the scene goes out after the geometry check, and the log says the visual check was skipped.

## Not doing
- Playing half a scene while the rest is written: much more complex, and a short opening gives the same result.
- Making anything before the user asks for a video: it spends their tokens on videos they may never watch. Warming up the voice model and the drawing engine is fine.
- Changing the default models. Sonnet for script and animation stays.

## Proof
- Before and after table: each step, all three sections.
- The same three sections as finished films, before and after, with contact sheets at the same moments.
- One film of at least five scenes with ready and needed times for every scene.
- Unit tests for the ramp, the size contract, the fact check changing a line mid-flight, the fixes without a model, and skipping the visual check when late.
