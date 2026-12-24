# Openedit

A free, open-source video editor for the desktop. Multi-track timeline, titles, effects, captions and AI tools that run on your own computer. No account, no watermark, no upload.

![Openedit editing a three-clip project](docs/images/editor.png)

> **Early version, in active development.** It edits and exports real videos today, but it is not finished. See [Not done yet](#not-done-yet).

## What it does

**Editing**
- Multi-track timeline with a magnetic main track, snapping, split, trim, ripple delete, markers and undo
- Position, scale, rotation, opacity, crop and flip, all with keyframes
- Speed changes, reverse and freeze frame
- Text and stickers stay attached to the clip they sit on

**Look**
- 60 filters, plus your own `.cube` LUTs
- 50 video effects and 47 transitions
- 64 in, out and loop animations
- Masks, chroma key and 23 blend modes

**Sound**
- Volume, fades and loudness targets (applied on export)
- 23 built-in sound effects
- Voice recording

**AI tools, on your computer**
- Automatic captions with word timing, or import SRT, VTT, LRC and TXT
- Text to speech
- Background removal
- Noise reduction and voice enhancement
- Beat detection
- Auto reframe for vertical video

**Export**
- MP4 up to 4K, with resolution, frame rate and bitrate controls

## Run it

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

- Stabilisation, motion tracking and optical-flow slow motion
- Colour wheels, curves and HSL
- Compound clips, voice changer, project templates and caption file export
- Export is slower than real time
- No packaged app to download; run it from source for now

## How it is built

Electron and React for the interface, WebGL2 for the picture, FFmpeg for reading and writing files. The preview and the exporter share one render engine, so what you see is what you get. The full tour is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```bash
npm test        # run the tests
npm run dev     # run with live reload
```

Bug reports and pull requests are welcome.

## Licence

Openedit's own code is [MIT](LICENSE). FFmpeg is a separate program installed through `ffmpeg-static` and `ffprobe-static`, under its own GPL licence. AI models keep their own licences.

Openedit is an independent project. All its effects, icons and sounds are original.
