<div align="center">

<img src="assets/app-icon.png" width="120" alt="Tangent icon" />

# Tangent

Turn a textbook section into a narrated video, drawn in chalk. Pause it any time and ask a question.

[![License: PolyForm Shield](https://img.shields.io/badge/license-PolyForm%20Shield-blue.svg)](LICENSE)
[![Latest release](https://img.shields.io/github/v/release/monishramj/tangent?label=release)](https://github.com/monishramj/tangent/releases/latest)
![Platforms](https://img.shields.io/badge/platforms-macOS%20%7C%20Windows%20%7C%20Linux-lightgrey)
![Status](https://img.shields.io/badge/status-beta-orange)

<img src="docs/readme/player.png" width="760" alt="A Tangent video about caches: blocks fighting over one slot while a chalk stickman despairs" />

</div>

Give Tangent a textbook PDF, slides, a Word file or a photo of your notes and pick a section. It writes a script meant to be heard, reads it aloud on your own computer, and draws along as it speaks.

- **Ask anything.** Pause and ask about what is on the screen. The answer knows what was just said.
- **Get quizzed.** The video stops now and then with a question, or take them all as one quiz.
- **Follow the book.** Your own pages open next to the video and move along with it.
- **Keep your courses together.** Every course has a map of its sections, and Tangent remembers where you stopped.
- **Pick the voice.** Caramel or NeuTTS Mini, with different speakers in each.

> **Beta.** Tested by hand on a Mac only. The Linux version has also been run on a server; Windows is checked by automated tests only.

| Ask about what is on the screen | Your library |
| --- | --- |
| ![The player with the chat open next to the video](docs/readme/ask.png) | ![Home, with the last video, recent courses and all videos](docs/readme/home.png) |

## Install

Get the installer for your system from [the latest release](https://github.com/monishramj/tangent/releases/latest).

- **macOS** (Apple Silicon): open the `.dmg` and drag Tangent to Applications. The app is not notarized by Apple yet, so macOS may refuse to open it. Try to open it once, then go to System Settings, Privacy & Security, and click Open Anyway. Or run `xattr -dr com.apple.quarantine /Applications/Tangent.app`.
- **Windows** (x64): run the `-setup.exe` or the `.msi`. It isn't signed yet, so SmartScreen warns you. Click More info, then Run anyway.
- **Linux** (x64): use the `.AppImage` (`chmod +x` it first), the `.deb` or the `.rpm`.

## First launch

A short setup shows you how Tangent works, lets you hear and pick a voice, and connects the AI that writes your videos. That is [Claude Code](https://code.claude.com) or [Codex](https://developers.openai.com/codex/cli): install one and log in with your own account. No API key is needed.

Meanwhile it downloads its tools, up to 1.5 GB, and the voice:

| Voice | Size | Runs on |
| --- | --- | --- |
| Caramel | 3.7 GB | Macs with Apple Silicon and 12 GB of memory or more |
| NeuTTS Mini | 80 MB | everything else |

If you cancel or lose the connection, it goes on where it stopped.

Whether an app may run on a user's Claude Code login is still being checked against Anthropic's terms. See [docs/open-source.md](docs/open-source.md).

## How it works

```
PDF / PPTX / DOCX / photo
  -> sections (Docling)
  -> a script written for speech (Claude Code or Codex)
  -> math and numbers made speakable, checked against the source
  -> narration on your computer (Caramel-2 or NeuTTS Mini 1), with the time of every word
  -> chalk drawings that move with the words
  -> the player, with quizzes and the tutor
```

A video starts as soon as its first part is ready, and the rest is made while you watch. Saved videos play again without the AI.

Tangent is a [Tauri](https://tauri.app) app (Rust) with a React front end and a Python sidecar run through `uv`. The animation engine is in `packages/motion`. Notes on each part are in [docs/areas](docs/areas/).

## Privacy

Reading your files and speaking happen on your computer. Only the text needed to write a script or answer a question leaves it, through your own Claude or OpenAI account. Tangent stores no API keys for them; an optional GIPHY key is kept in a file only you can read.

If something breaks, Report a problem in the app shows you everything it would send, without file names, before you post it yourself.

This repository and the installers contain no one's textbook. The only book text is a few short passages from OpenStax, used in tests under their [CC BY 4.0 licence](docs/eval-set.md).

## Development

You need [bun](https://bun.sh), [uv](https://docs.astral.sh/uv/), Rust, and `claude` or `codex` logged in.

```sh
bun install
bunx tauri dev
```

[Testing](docs/testing-and-ci.md) · [Releasing](docs/release.md) · [All project notes](docs/README.md) · [Changelog](CHANGELOG.md)

## Credits

Built on [Docling](https://github.com/docling-project/docling), [Caramel-2](https://cloudy.so/caramel) by Cloudy, [NeuTTS](https://github.com/neuphonic/neutts) by Neuphonic, [PDFium](https://pdfium.googlesource.com/pdfium/), [Tauri](https://tauri.app), [PixiJS](https://pixijs.com), [React Bits](https://reactbits.dev), [Lucide](https://lucide.dev), [Hugeicons](https://hugeicons.com), [KaTeX](https://katex.org) and [Motion](https://motion.dev). Licences are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

[PolyForm Shield 1.0.0](LICENSE) © 2026 Monish Ramesh J

You can read, use, change and share Tangent for free, including at school and inside your company. You can't use it to offer a product that competes with Tangent, such as a renamed copy, whether paid or free. Parts made by others keep their own licences, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Versions published up to commit `5a73c00` were released under MIT.
