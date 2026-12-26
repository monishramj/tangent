# Changelog

All notable changes are documented here, following [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

Historical seed: v0.1.2 is tagged; v0.1.1 and v0.1.3 are taken from version-bump commits `009e699` and `4d0921d` because their tags do not exist. v0.1.3 was built locally, not published.

## [Unreleased]

## [0.3.2] - 2026-12-25

### Added
- A new setup: a chalk board in the middle of your screen that explains Tangent out loud, lets you hear and pick a voice, connects Claude or Codex, and draws itself in while things download. You can tuck it into a corner meanwhile.
- The logo is drawn in when Tangent opens.
- Report a problem: in Settings, in the Help menu and where a video fails. You see everything that is sent, without file names, and post it on GitHub yourself.
- Pick the voice that reads your videos, and who speaks in it: Caramel as a woman or a man, NeuTTS Mini as Caramel, Amelia or Oscar. In setup, and later in Settings, Voice, where you can also delete the files of a voice you don't use.
- First steps for someone new: a short list in the sidebar, from adding a book to answering a question.
- Your first video waits while you try the buttons at its top: press each one to see what it does, or skip. Settings, How it works, explains them too and can show both again.

### Changed
- The library, PDFs, video pictures, player and tutor show chalk outlines that draw themselves, or a chalk ring, while they load, instead of an empty space.

### Fixed
- Links to the install guides open in your browser.
- You can look around the app before Claude or Codex is connected. It used to stop at a page with no way past.
- The Mac's window buttons are level with the bar at the top of the player again.
- Caramel says "Tangent" right at the start of a sentence, no longer with a hard g.

## [0.3.1] - 2026-12-25

### Added
- Search inside a course, and one sheet to change its name and drawing, pin it or hide it.
- A screen for when a video ends: every part at a glance, what to watch next, and a little confetti (can be turned off in Settings).
- Video quality from 720p to 4K, in one settings menu with speed and subtitle size.
- Frosted glass can be turned off in Settings. It also turns itself off on a computer where videos run slowly with it.
- A size slider for the whole app and one for subtitles. Cmd + and Cmd - work too.
- 28 more drawings to choose from for a course.
- Every course has a colour. Its boxes on Home are tinted with it, and its course page draws the chalk line in it.
- When one video covers several sections, each of them shows a small picture with its part and time, and opens the video there.
- A PDF that did not load can be tried again, or found where it was moved to.

### Changed
- Videos play smoother, up to 60 frames a second, and no longer stutter while the next part is prepared. Skipping around shows the picture almost at once.
- In the player, the video's name is in the middle of the top edge with its course's drawing, and an x next to the window buttons closes the video.
- New colours in the app and in every video: black, olive and cream, with red for what is picked or playing.
- Menus, sheets and the bars that float over the page or the video are frosted glass, and box outlines are much quieter.
- All icons are drawn in chalk.
- A course's drawing and colour are picked from one panel, next to its name.
- Smoother opening of sheets, the quiz and the side panel.
- Opening a video is like lights going down: the page fades to black, then the picture comes up and the buttons last. Leaving goes the same way back.
- The player's side panel is darker, and the icons that open it become its top row instead of showing twice.
- The video's name in the player leads to its course.
- Circles around numbers are drawn in chalk too.
- The window has no plain title bar any more: the app reaches the top edge on Mac, Windows and Linux.
- The quiz has a new look, and can repeat only the questions you missed.
- Sections in the player show their number beside the picture.
- Course folders on Home have a frosted front, and a card with the course's drawing slides up when you point at them. Pinned courses in the sidebar are rows in the course's colour.
- Pages slide a little when you go in or back.
- The empty Home has a new chalk drawing and a chalk outline, and rounded boxes fit the buttons inside them.

### Fixed
- At any speed but Normal, a video stopped for a moment at the start of each part.
- The subtitle size menu closed as soon as it was pressed.
- The voice waits until the video's picture is ready. On slow computers it used to talk over a black screen for the first seconds.
- The first picture of a video appears sooner on slow computers.
- Windows and Linux no longer show a menu bar above the app.
- Captions have a reserved space below the picture at every caption size, even when the playback controls appear.

## [0.3.0] - 2026-12-24

### Added
- New chalk-style videos: drawings made for each topic, typeset maths, and a stick figure who reacts to what is said.
- New voices: Caramel-2 on Apple Silicon Macs, NeuTTS Mini 1 on everything else.
- Choose the AI model for a whole video, or for each step.
- A new library: recent videos and courses on Home, a page for each course, watch progress, and right-click menus.
- Course pages for lecture slides and notes.
- A queue for videos being made: leave, stop, continue, or quit and go on later.
- A Settings page, and a list of sections in the player.

### Changed
- Quiz questions are planned with each scene and appear as soon as that scene is ready.
- When the AI limit is reached, the video pauses and says why. Finished scenes are kept, and Continue goes on from there.
- Formulas are read from pictures of the page.
- License: PolyForm Shield 1.0.0 instead of MIT.

### Fixed
- Menus no longer open behind the cards around them.
- Quitting stops every AI call and helper program.
- Captions no longer cover labels in the picture.
- Shapes drawn in light grey no longer go missing.
- Drawings made with Codex are solid and detailed instead of a few thin outlines.
- Animation scripts with Windows line endings are read correctly.

### Known limits
- Tested by hand on an Apple Silicon Mac only. Windows and Linux are checked by automated tests.
- No Intel Mac installer: setup never worked there, because PyTorch and the voices are not made for Intel Macs.
- The first launch after updating downloads the new voice and other files.

## [0.2.1] - 2026-11-18

### Added
- Codex CLI as an AI provider, with per-provider setup checks.
- Antigravity as an experimental AI provider (Gemini subscriptions): sandboxed, stopped the moment it tries a tool, with a warning in setup.
- Read scanned or handwritten PDFs page by page with Claude vision.
- Multi-PDF videos start from the folder page; source menu can move a source to a folder or delete it.
- Developer mode that logs to dev.log.

### Changed
- Leaving or retrying a video cancels its work; duplicate requests are shared.
- Checkpoint questions get more time, so long multi-source videos still get them.
- Each video starts on a fresh audio engine.

### Fixed
- Playback stopping with "Load failed" whenever a scene was skipped.
- Generation stalling while a big PDF was being read; preparation errors spinning forever.
- Outline for PDFs that merge several chapters; "Couldn't build" shown while a video was still preparing.

## [0.2.0] - 2026-11-16

First public beta for macOS, Windows and Linux.

### Added
- Slides, Word documents and photos of handwritten notes as sources; one video can combine sections from several sources.
- Section picker with a brace hierarchy, always visible in the Sections view.
- Video length estimate per detail level on Make a video.
- Fact-checking of every beat against its source paragraphs; checkpoint questions written from the narration.
- Real progress percent while a video generates, centered loading, and a generating indicator in the seek bar.
- One-time first-launch setup (bundled uv and PDFium), Claude Code check, and automatic release builds.

### Changed
- Faster first scene (two-part script), everyday wording in scripts, plain error messages, frosted play button, cleaner scene transitions.
- PDF ingest runs in chunks at low priority, pauses when the Mac is hot, and shows real progress.

### Fixed
- No sound and unloadable PDF pages in the installed macOS app (hardened runtime).
- Long PDFs failing to load pages; previous scene showing through transitions; player controls waking during textbook auto-follow; failed scenes skipped silently; photo notes re-transcribed on launch; formula decoding errors.

## [0.1.3] - 2026-11-13

### Changed
- Decode formulas only for sections selected for video generation.
- Run PDF ingest at background priority with FAST tables and a formula token cap; show indeterminate progress past the reading estimate.

## [0.1.2] - 2026-11-13

### Added
- Native macOS menu, configurable shortcuts, and Settings update controls.
- Sequential multi-PDF uploads and background preparation; cached PDFs open immediately.
- Numeric grounding checks, targeted script repair, and a generation eval harness.

### Changed
- Cap sidecar threads and priority; stop orphaned sidecar process groups.
- Treat missing previews and untidied titles as warnings.

## [0.1.1] - 2026-11-12

### Added
- Personal macOS releases with signed Tauri updater artifacts and in-app update checks.

[Unreleased]: https://github.com/monishramj/tangent/compare/4d0921d...HEAD
[0.1.3]: https://github.com/monishramj/tangent/compare/v0.1.2...4d0921d
[0.1.2]: https://github.com/monishramj/tangent/compare/009e699...v0.1.2
[0.1.1]: https://github.com/monishramj/tangent/commit/009e699
