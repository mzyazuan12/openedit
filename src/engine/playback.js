// The player: owns the compositor and the decoders, runs the clock, and
// renders the project at the current time. The editor and the exporter both
// use it; the exporter calls renderExact() frame by frame.

import { projectDuration, frameDuration } from "./project.js";
import { resolveFrame, upcomingSegments } from "./resolve.js";
import { Compositor } from "./compositor.js";
import { Sources } from "./sources.js";
import { renderText } from "./text.js";

export class Player {
  constructor(canvas, { registry = null, urlFor, getAnimation = null, preserveDrawingBuffer = false, audio = true } = {}) {
    this.project = null;
    this.time = 0;
    this.playing = false;
    this.listeners = new Set();
    this.getAnimation = getAnimation;
    this.audioContext = audio && typeof AudioContext !== "undefined" ? new AudioContext() : null;
    this.sources = new Sources({ urlFor, audioContext: this.audioContext });
    this.compositor = new Compositor(canvas, {
      registry,
      preserveDrawingBuffer,
      textSource: (layer, scale) => renderText(layer, scale, { canvasWidth: this.project.canvas.width, canvasHeight: this.project.canvas.height }),
    });
    this.frameHandle = null;
    this.clockStart = 0;
    this.timeAtStart = 0;
    this.dirty = true;
    this.loopRange = null; // { start, end } to loop playback
    this.tick = this.tick.bind(this);
  }

  setRegistry(registry) {
    this.compositor.setRegistry(registry);
    this.requestRender();
  }

  setProject(project) {
    this.project = project;
    this.requestRender();
  }

  // Preview resolution: the canvas keeps the project's aspect ratio, at most
  // `maxWidth` × `maxHeight` device pixels.
  setPreviewSize(maxWidth, maxHeight) {
    if (!this.project) return;
    const { width, height } = this.project.canvas;
    const scale = Math.min(maxWidth / width, maxHeight / height, 1);
    this.compositor.resize(width * scale, height * scale);
    this.requestRender();
  }

  on(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(event) {
    for (const listener of this.listeners) listener(event);
  }

  duration() {
    return this.project ? projectDuration(this.project) : 0;
  }

  seek(time) {
    const clamped = Math.max(0, Math.min(Math.round(time), this.duration()));
    this.time = clamped;
    if (this.playing) {
      this.clockStart = performance.now();
      this.timeAtStart = clamped;
    }
    this.emit({ type: "time", time: clamped });
    this.requestRender();
  }

  play() {
    if (this.playing || !this.project) return;
    if (this.time >= this.duration() - frameDuration(this.project)) this.time = this.loopRange?.start ?? 0;
    this.audioContext?.resume?.();
    this.playing = true;
    this.clockStart = performance.now();
    this.timeAtStart = this.time;
    this.emit({ type: "state", playing: true });
    this.requestRender();
  }

  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.sources.pauseAll();
    this.emit({ type: "state", playing: false });
    this.requestRender();
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  requestRender() {
    this.dirty = true;
    this.settleFrames = 0;
    if (!this.frameHandle) this.frameHandle = requestAnimationFrame(this.tick);
  }

  tick() {
    this.frameHandle = null;
    if (!this.project) return;
    if (this.playing) {
      const elapsed = (performance.now() - this.clockStart) * 1000;
      let time = this.timeAtStart + elapsed;
      const end = this.loopRange?.end ?? this.duration();
      if (time >= end) {
        if (this.loopRange) {
          time = this.loopRange.start;
          this.clockStart = performance.now();
          this.timeAtStart = time;
        } else {
          time = end;
          this.time = time;
          this.renderNow();
          this.pause();
          this.emit({ type: "time", time });
          return;
        }
      }
      this.time = Math.round(time);
      this.emit({ type: "time", time: this.time });
      this.renderNow();
      this.frameHandle = requestAnimationFrame(this.tick);
      return;
    }
    if (this.dirty) {
      this.renderNow();
      // Paused: keep redrawing briefly until seeks land and frames decode.
      this.settleFrames = (this.settleFrames || 0) + 1;
      if (this.settleFrames < 30) this.frameHandle = requestAnimationFrame(this.tick);
      else this.dirty = false;
    }
  }

  renderNow() {
    if (!this.project) return;
    const frame = resolveFrame(this.project, this.time, { getAnimation: this.getAnimation });
    this.sources.sync(frame, upcomingSegments(this.project, this.time), { playing: this.playing });
    this.compositor.render(frame, this.sources, this.project);
    this.lastFrame = frame;
  }

  // Exact render for export or snapshots: waits for every decoder.
  async renderExact(time, { keep = false } = {}) {
    const frame = resolveFrame(this.project, time, { getAnimation: this.getAnimation });
    await this.sources.settle(frame);
    return this.compositor.render(frame, this.sources, this.project, { keep });
  }

  snapshot(type = "image/jpeg", quality = 0.85) {
    this.renderNow();
    return this.compositor.gl.canvas.toDataURL(type, quality);
  }

  dispose() {
    this.pause();
    if (this.frameHandle) cancelAnimationFrame(this.frameHandle);
    this.sources.dispose();
    this.audioContext?.close?.();
  }
}
