<div align="center">

<img src="docs/logo.svg" width="200" alt="Openedit logo: a ring with a playhead through it">

# Openedit

**A free, open-source video editor for the desktop.**

Cut on a multi-track timeline, then add titles, effects, captions and sound.<br>
The AI tools run on your own computer. No account, no watermark, no upload.

<a href="https://github.com/mzyazuan12/openedit/actions/workflows/test.yml"><img src="https://img.shields.io/github/actions/workflow/status/mzyazuan12/openedit/test.yml?style=flat-square&label=tests" alt="Test status"></a> <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-6f61f0?style=flat-square" alt="MIT licence"></a> <img src="https://img.shields.io/badge/platform-macOS-6f61f0?style=flat-square" alt="Platform: macOS">

<a href="#get-started"><img src="https://img.shields.io/badge/Get_started-6f61f0?style=for-the-badge" height="40" alt="Get started"></a> <a href="docs/FEATURES.md"><img src="https://img.shields.io/badge/All_features-26262b?style=for-the-badge" height="40" alt="All features"></a>

<img src="docs/images/editor.png" width="1000" alt="Openedit with a three-clip project open: media on the left, the player in the middle, settings on the right and the timeline below">

<sub>A three-clip project with two titles, two transitions and a filter.</sub>

</div>

> **Early version, in active development.** Everything listed here works and has been tried in the running app. What is still missing is under [Not done yet](#not-done-yet), and [docs/FEATURES.md](docs/FEATURES.md) goes through every area.

## What it does

**Editing**
- Multi-track timeline with a magnetic main track, snapping, linked clips, split, trim, ripple delete, groups, markers and undo
- Compound clips you can open and edit inside
- Constant and curve speed, reverse, freeze frame and optical-flow slow motion
- Position, scale, rotation, opacity and crop, with keyframes and easing curves
- Four panel layouts and a full keyboard shortcut editor

**Picture**
- 61 filters, 50 effects and 47 transitions, with a live preview on every card
- Basic adjustments, HSL, curves, colour wheels, `.cube` and `.3dl` LUTs, colour match, auto adjust and scopes
- 10 masks, chroma key and 23 blend modes
- Stabilising, motion tracking, noise reduction, deflicker, sharpening and upscaling

**Text and stickers**
- Styled titles, text templates, bubbles, curved text and 64 animations
- Caption templates with word-by-word highlighting
- Shapes, emoji, animated stickers, and your own PNG and GIF files

**Sound**
- Volume with keyframes, fades, loudness targets, ducking and beat markers
- Noise reduction, voice enhancement, and splitting a voice from its music
- Voice changer, voice recording, music beds and sound effects

**AI tools, all on your computer**
- Automatic captions with word timing, and removal of filler words and pauses
- Text to speech
- Background removal
- Auto reframe for vertical video

**Projects and export**
- Project folders, trash, reusable templates, and import of CapCut drafts
- H.264, HEVC, AV1 and ProRes up to 4K, with transparent video in HEVC and ProRes
- MP3, WAV, AAC and FLAC sound, GIF, still frames, and SRT or TXT captions
- Export several clips at once

## Get started

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
git clone https://github.com/mzyazuan12/openedit.git
cd openedit
npm install
npm start
```

Built and tested on macOS. Windows and Linux have not been tested yet.

The AI tools download their models the first time you use them, from about 25 MB to 600 MB each. After that they work offline.

## Not done yet

- Screen recorder and multi-camera editing
- Splitting a clip by scene, charts, relighting and body reshaping
- HDR projects and importing font files
- Anything that needs a company's servers: AI video generation, cloud storage, avatars, stock libraries
- No packaged app to download; run it from source for now

## How it is built

Electron and React for the interface, WebGL2 for the picture, FFmpeg for reading and writing files. The preview and the exporter share one render engine, so what you see is what you get. The full tour is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```bash
npm test        # run the tests
npm run dev     # run with live reload
```

Bug reports and pull requests are welcome.

## Licence

Openedit's own code is [MIT](LICENSE). FFmpeg is a separate program that `npm install` downloads through `ffmpeg-static` and `ffprobe-static`. That build is for your own use and may not be redistributed, so a packaged Openedit needs a different FFmpeg build. AI models keep their own licences.

Openedit is an independent project. All its effects, icons and sounds are original.
