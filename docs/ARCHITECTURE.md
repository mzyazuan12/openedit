# Openedit architecture

Openedit is an Electron app. The editor UI and the render engine run in the renderer (React + WebGL2); file access, media probing, thumbnails, waveforms, proxies, AI tools and encoding run in the main process with bundled FFmpeg.

```
src/
  engine/            pure ES modules, shared by the editor and the exporter
    project.js       project schema (times in integer µs), helpers
    ops.js           timeline operations (pure: project in, project out)
    history.js       undo/redo
    keyframes.js     keyframe interpolation and easing
    resolve.js       time → ordered render layers (with transitions, speed, keyframes)
    gl.js            WebGL2 helpers: programs, textures, framebuffers, full-screen passes
    compositor.js    draws the layers for one time into the canvas
    sources.js       decoded frames for video/image materials (video element pool)
    playback.js      clock, play/pause/seek, Web Audio mix
    text.js          text and caption rendering to a canvas texture
    effects/         effect library: adjust, filters, video effects, transitions, masks, blends, animations
    library/         generated stickers, stills and backgrounds
    templates/       saving a project as a template and filling it again
    audio/           voice effects, fades, loudness
    captions/        caption styles, layout and filler-word detection
  main/              Electron main process (CommonJS)
    ai/              AI jobs. Models run in child processes (pool.js, worker.js),
                     so a model that fails cannot close the editor
    features/        project home, export, video tools, library files
  renderer/          React UI
    Editor.jsx       the window: top bar, panel layouts, shortcuts
    material/ library/ text/ color/ audio/ videotools/ inspector/ timeline/ player/
```

## Time

All times are integers in microseconds. Segment fields: `start` (timeline), `duration` (timeline), `sourceStart` (media), `speed`. Source time at timeline time `t` inside a segment is `sourceStart + (t - start) * speed` (reversed: counted back from the end of the source span).

## IPC contract (preload exposes `window.openedit`)

| Call | Args | Returns |
|---|---|---|
| `media.import()` | – | `[{ path, kind, name, duration (µs), width, height, fps, hasAudio, rotation, size }]` after a file dialog |
| `media.probe(path)` | path | same object for one file |
| `media.thumbnails(path, { count, height })` | | `[fileUrl]` evenly spaced frames, cached |
| `media.waveform(path, { peaksPerSecond })` | | `{ peaks: number[] (0..1), peaksPerSecond }`, cached |
| `media.proxy(path)` | | `{ path }` of an H.264 copy when Chromium cannot decode the original |
| `media.fileUrl(path)` | | `oe-media://` URL the renderer can load (range requests supported) |
| `project.list()` / `load(id)` / `save(project)` / `delete(id)` / `duplicate(id)` | | projects live in `~/Movies/Openedit/Projects/<id>/project.json` with `cover.jpg` |
| `export.start(options)` | `{ project, path, width, height, fps, codec, bitrate, format, audioOnly, range }` | `{ jobId }`; the main process opens a hidden export window that renders frames with the same engine |
| `export.frame(jobId, rgbaBuffer)` / `export.audio(jobId, pcmFloat32Interleaved, sampleRate, channels)` / `export.finish(jobId)` / `export.cancel(jobId)` | | used by the export window |
| `export.onProgress(cb)` | | `{ jobId, frame, frames, fps, done, error, path }` |
| `ai.*` | | captions (whisper.cpp), background removal, TTS, beat detection, noise reduction: see `src/main/ai/` |

## Effect contract

Every effect is a module in `src/engine/effects/<category>/<id>.js` default-exporting:

```js
export default {
  id: "glitch",                 // unique within its category
  name: "Glitch",
  category: "video",            // adjust | filter | video | transition | mask | blend | animation | body
  params: [{ key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, default: 50 }],
  glsl: `...`,                  // GLSL ES 3.00 fragment body, see below
};
```

Fragment bodies use these names (the compositor adds `#version 300 es`, precision, `in vec2 v_uv; out vec4 outColor;` and the uniforms):

| Category | Must define | Inputs |
|---|---|---|
| adjust, filter, video, body | `vec4 apply(vec2 uv)` | `uniform sampler2D u_src;` |
| transition | `vec4 apply(vec2 uv)` | `u_from`, `u_to`, `u_progress` (0..1) |
| mask | `float maskAt(vec2 uv)` | `u_center`, `u_size`, `u_rotation`, `u_feather`, `u_invert` |
| blend | `vec3 blend(vec3 base, vec3 top)` | – |

Always available uniforms: `u_resolution` (vec2, pixels), `u_time` (seconds since the segment start), `u_duration` (seconds), `u_progress` (0..1 through the segment or transition), `u_intensity` (0..1), and one `u_<key>` per param (float, ranges mapped to the param's own units; colors as vec3; bools as float 0/1).

Animations (`category: "animation"`) are not shaders: they export `transform(progress) → { x, y, scale, rotation, opacity, blur }` deltas, applied on top of the segment transform during the in/out/combo window.
