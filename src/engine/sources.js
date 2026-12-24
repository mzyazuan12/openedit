// Keeps one decoder (a <video> element) per active segment and one image per
// still material, and keeps them in step with the timeline.
//
// Preview mode: elements play at the clip's speed and are nudged back when
// they drift. Exact mode (export, paused scrubbing): every element is seeked
// to the exact source time and the caller waits for the frame.

// Sound goes through Web Audio: element → processing chain (voice effects,
// pitch, enhance) → clip gain → master → speakers, with analysers on the
// master for the level meter. The chain is the same code the exporter runs.

import { VoiceChain } from "./audio/voice-dsp.js";
import { chainSpec } from "./audio/voice-presets.js";
import { segmentGain, loudnessTargetOf } from "./audio/gain.js";
import { decodeUrl, loudnessOf } from "./audio/analysis.js";
import { renderClip } from "./audio/render.js";
import { normalizeGain } from "./loudness.js";
import { sourceTimeAt } from "./resolve.js";

const DRIFT_S = 0.15;
const workletLoads = new WeakMap(); // AudioContext → Promise<"worklet" | "script">

function loadWorklet(context) {
  if (!workletLoads.has(context)) {
    const load = context.audioWorklet
      ? context.audioWorklet.addModule(new URL("./audio/voice-dsp.js", import.meta.url)).then(() => "worklet", () => "script")
      : Promise.resolve("script");
    workletLoads.set(context, load);
  }
  return workletLoads.get(context);
}

function waitEvent(target, name, timeoutMs) {
  return new Promise((resolve) => {
    let timer = null;
    const done = () => {
      clearTimeout(timer);
      target.removeEventListener(name, done);
      resolve();
    };
    target.addEventListener(name, done, { once: true });
    timer = setTimeout(done, timeoutMs);
  });
}

export class Sources {
  // urlFor(material) → URL the element can load
  constructor({ urlFor, audioContext = null }) {
    this.urlFor = urlFor;
    this.holdFrames = true; // the preview keeps a clip's last frame while it seeks
    this.videos = new Map(); // segmentId → { element, materialId, source, gain, voice }
    this.images = new Map(); // materialId → HTMLImageElement
    this.idle = [];          // spare video elements
    this.audioContext = audioContext;
    this.playing = false;
    this.muted = false;
    this.master = null;
    this.meters = null;
    this.chainMode = null;          // "worklet" | "script" once the worklet has loaded
    this.loudness = new Map();      // url → LUFS, or null while measuring
    this.reversedClips = new Map(); // segmentId → { key, buffer, node, startedAt, offset }
    if (audioContext) {
      this.master = audioContext.createGain();
      this.master.connect(audioContext.destination);
      loadWorklet(audioContext).then((mode) => (this.chainMode = mode));
    }
  }

  // Left and right analysers on everything that is being heard.
  meterNodes() {
    if (!this.master) return null;
    if (!this.meters) {
      const splitter = this.audioContext.createChannelSplitter(2);
      // Mono clips are up-mixed so both bars move.
      this.master.channelCount = 2;
      this.master.channelCountMode = "explicit";
      this.master.connect(splitter);
      this.meters = [0, 1].map((channel) => {
        const analyser = this.audioContext.createAnalyser();
        analyser.fftSize = 2048;
        splitter.connect(analyser, channel);
        return analyser;
      });
    }
    return { left: this.meters[0], right: this.meters[1] };
  }

  image(material) {
    let image = this.images.get(material.id);
    if (!image) {
      image = new Image();
      image.crossOrigin = "anonymous"; // WebGL refuses pictures without it
      image.decoding = "async";
      image.src = this.urlFor(material);
      this.images.set(material.id, image);
    }
    return image.complete && image.naturalWidth ? image : null;
  }

  video(segment, material) {
    return this.entry(segment.id, material.id, material);
  }

  entry(key, materialId, material) {
    let entry = this.videos.get(key);
    if (entry && entry.materialId !== materialId) {
      this.recycle(key);
      entry = null;
    }
    if (!entry) {
      const element = this.idle.pop() || document.createElement("video");
      element.playsInline = true;
      element.preload = "auto";
      element.crossOrigin = "anonymous";
      const url = this.urlFor(material);
      if (element.dataset.url !== url) {
        element.src = url;
        element.dataset.url = url;
      }
      entry = { element, materialId, gain: null, source: null, voice: null, voiceKey: "" };
      this.attachAudio(entry);
      this.videos.set(key, entry);
    }
    return entry;
  }

  // Routes an element through a gain node so volume can exceed 100 %.
  attachAudio(entry) {
    if (!this.audioContext || entry.source) return;
    try {
      entry.source = this.audioContext.createMediaElementSource(entry.element);
      entry.gain = this.audioContext.createGain();
      entry.source.connect(entry.gain).connect(this.master);
    } catch {
      entry.source = null;
    }
  }

  // Inserts or updates the processing chain between an element and its gain.
  route(entry, spec) {
    if (!entry.source || (!spec.length && !entry.voice)) return;
    const key = JSON.stringify(spec);
    if (!entry.voice) {
      if (!this.chainMode) return;
      entry.voice = this.createChain(spec);
      entry.voiceKey = key;
      entry.source.disconnect();
      entry.source.connect(entry.voice.node).connect(entry.gain);
    } else if (entry.voiceKey !== key) {
      entry.voiceKey = key;
      entry.voice.set(spec);
    }
  }

  createChain(spec) {
    const context = this.audioContext;
    if (this.chainMode === "worklet") {
      const node = new AudioWorkletNode(context, "oe-voice", { outputChannelCount: [2], processorOptions: { spec } });
      return { node, set: (next) => node.port.postMessage({ spec: next }), stop: () => node.port.postMessage({ stop: true }) };
    }
    const chain = new VoiceChain(context.sampleRate, spec);
    const node = context.createScriptProcessor(2048, 2, 2);
    node.onaudioprocess = ({ inputBuffer, outputBuffer }) => {
      const left = outputBuffer.getChannelData(0);
      const right = outputBuffer.getChannelData(1);
      left.set(inputBuffer.getChannelData(0));
      right.set(inputBuffer.getChannelData(Math.min(1, inputBuffer.numberOfChannels - 1)));
      chain.process(left, right, left.length);
    };
    return { node, set: (next) => chain.setSpec(next), stop: () => (node.onaudioprocess = null) };
  }

  setGain(entry, gain) {
    const element = entry.element;
    if (entry.gain) {
      const param = entry.gain.gain;
      if (entry.lastGain == null) param.value = gain;
      else if (entry.lastGain !== gain) param.setTargetAtTime(gain, this.audioContext.currentTime, 0.008);
      entry.lastGain = gain;
      element.volume = 1;
    } else {
      element.volume = Math.min(1, Math.max(0, gain));
    }
    element.muted = gain === 0;
  }

  loudnessGain(segment, url, path) {
    const target = loudnessTargetOf(segment);
    if (target == null || !this.audioContext) return 1;
    if (!this.loudness.has(url)) {
      this.loudness.set(url, null);
      loudnessOf(url, this.audioContext.sampleRate, path).then((value) => this.loudness.set(url, value));
    }
    const measured = this.loudness.get(url);
    return measured == null ? 1 : normalizeGain(measured, target);
  }

  // Elements cannot play backwards, so reversed clips are rendered into a
  // buffer (the same way the exporter does it) and played from there.
  playReversed(segment, material, local) {
    const override = segment.audioOverride;
    const url = this.urlFor(override?.path ? { path: override.path } : material);
    const key = JSON.stringify([url, segment.sourceStart, segment.duration, segment.speed, segment.speedCurve, segment.keepPitch, segment.volume, segment.keyframes, segment.fadeIn, segment.fadeOut, segment.fadeInShape, segment.fadeOutShape, segment.audioBasicOff, chainSpec(segment), segment.normalize]);
    let clip = this.reversedClips.get(segment.id);
    if (!clip || clip.key !== key) {
      this.stopReversed(segment.id);
      clip = { key, buffer: null, node: null, startedAt: 0, offset: 0 };
      this.reversedClips.set(segment.id, clip);
      const context = this.audioContext;
      const path = override?.path || material.path;
      (async () => {
        const audio = await decodeUrl(url, context.sampleRate, path);
        if (!audio) return;
        const target = loudnessTargetOf(segment);
        const gain = target != null ? normalizeGain(await loudnessOf(url, context.sampleRate, path), target) : 1;
        const [left, right] = renderClip(audio.channels, segment, { sampleRate: context.sampleRate, offsetUs: override?.from || 0, gain });
        if (!left.length) return;
        const buffer = context.createBuffer(2, left.length, context.sampleRate);
        buffer.copyToChannel(left, 0);
        buffer.copyToChannel(right, 1);
        clip.buffer = buffer;
      })().catch(() => {});
    }
    if (!clip.buffer) return;
    const at = local / 1e6;
    const now = this.audioContext.currentTime;
    if (clip.node && Math.abs(clip.offset + (now - clip.startedAt) - at) < DRIFT_S) return;
    clip.node?.stop();
    clip.node = null;
    if (at >= clip.buffer.duration) return;
    const node = this.audioContext.createBufferSource();
    node.buffer = clip.buffer;
    node.connect(this.master);
    node.start(now, Math.max(0, at));
    clip.node = node;
    clip.startedAt = now;
    clip.offset = at;
  }

  stopReversed(segmentId, forget = false) {
    const clip = this.reversedClips.get(segmentId);
    if (!clip) return;
    try {
      clip.node?.stop();
    } catch {}
    clip.node = null;
    if (forget) this.reversedClips.delete(segmentId);
  }

  recycle(segmentId) {
    this.stopReversed(segmentId, true);
    const entry = this.videos.get(segmentId);
    if (!entry) return;
    entry.element.pause();
    this.videos.delete(segmentId);
    // Elements wired into Web Audio can't be rewired; only reuse plain ones.
    if (!entry.source && this.idle.length < 6) this.idle.push(entry.element);
    else {
      entry.voice?.stop();
      entry.voice?.node.disconnect();
      entry.gain?.disconnect();
      entry.element.removeAttribute("src");
      entry.element.load();
    }
  }

  elementFor(layer) {
    const material = layer.material;
    if (material.kind === "image") return this.image(material);
    if (material.kind !== "video") return null;
    const entry = this.videos.get(layer.segment.id);
    if (!entry) return null;
    return entry.element.readyState >= 2 ? entry.element : null;
  }

  // Plays or parks one element so that it shows / sounds `target` seconds.
  follow(entry, segment, target, smooth, rate) {
    const element = entry.element;
    if (smooth) {
      const clamped = Math.min(16, Math.max(0.0625, rate));
      if (Math.abs(element.playbackRate - clamped) > 1e-3) element.playbackRate = clamped;
      element.preservesPitch = segment.keepPitch !== false;
      if (Math.abs(element.currentTime - target) > DRIFT_S * Math.max(1, clamped)) element.currentTime = target;
      if (element.paused) element.play().catch(() => {});
    } else {
      if (!element.paused) element.pause();
      if (Math.abs(element.currentTime - target) > 0.5 / 30) element.currentTime = target;
    }
  }

  // Brings decoders in line with a resolved frame plus the clips coming up.
  // `upcoming`: [{ segment, material }] from resolve.upcomingSegments.
  sync(frame, upcoming, { playing }) {
    this.playing = playing;
    const visual = [];
    for (const layer of frame.layers) {
      if (layer.type === "media") visual.push(layer);
      if (layer.type === "transition") {
        if (layer.from?.type === "media") visual.push(layer.from);
        if (layer.to?.type === "media") visual.push(layer.to);
      }
    }
    const keep = new Set();
    const audible = new Map(frame.audio.map((item) => [item.segment.id, item]));
    const timeOf = new Map();
    for (const layer of visual) if (layer.material.kind === "video") timeOf.set(layer.segment.id, { segment: layer.segment, material: layer.material, sourceTime: layer.sourceTime });
    for (const item of frame.audio) if (!timeOf.has(item.segment.id)) timeOf.set(item.segment.id, { segment: item.segment, material: item.material, sourceTime: item.sourceTime });

    for (const [segmentId, info] of timeOf) {
      keep.add(segmentId);
      if (info.material.kind !== "video" && info.material.kind !== "audio") continue;
      const entry = this.video(info.segment, info.material);
      const segment = info.segment;
      const local = frame.time - segment.start;
      const smooth = playing && !segment.reverse && !segment.freeze;
      let rate = segment.speed || 1;
      if (smooth && segment.speedCurve?.length >= 2) {
        const ahead = Math.min(segment.duration, local + 100_000);
        const behind = ahead - 100_000;
        rate = (sourceTimeAt(segment, segment.start + ahead) - sourceTimeAt(segment, segment.start + behind)) / 100_000;
      }
      this.follow(entry, segment, info.sourceTime / 1e6, smooth, rate);

      const item = audible.get(segmentId);
      const audio = item && !this.muted && !item.segment.audioDetached ? item.segment : null;
      const override = audio?.audioOverride?.path ? audio.audioOverride : null;
      let gain = 0;
      if (audio && !segment.reverse) {
        const url = this.urlFor(override ? { path: override.path } : info.material);
        // Clips inside a compound carry the compound's volume in item.gain.
        const level = segmentId.includes("/") ? item.gain : segmentGain(audio, local);
        gain = level * this.loudnessGain(audio, url, override?.path || info.material.path);
      }
      if (audio && segment.reverse && playing && this.audioContext) this.playReversed(audio, info.material, local);
      else this.stopReversed(segmentId);

      if (override) {
        // The processed sound plays from its own element beside the picture.
        const key = `${segmentId}#audio`;
        keep.add(key);
        const alt = this.entry(key, override.path, { path: override.path });
        this.follow(alt, audio, Math.max(0, info.sourceTime - (override.from || 0)) / 1e6, smooth, rate);
        this.route(alt, chainSpec(audio));
        this.setGain(alt, gain);
        this.setGain(entry, 0);
      } else {
        this.route(entry, audio ? chainSpec(audio) : []);
        this.setGain(entry, gain);
      }
    }
    // Warm up decoders for clips about to start.
    for (const { segment, material } of upcoming) {
      if (keep.has(segment.id) || !material || (material.kind !== "video" && material.kind !== "audio")) continue;
      keep.add(segment.id);
      const entry = this.video(segment, material);
      if (!entry.element.paused) entry.element.pause();
      const start = segment.sourceStart / 1e6;
      if (Math.abs(entry.element.currentTime - start) > 0.05 && !entry.element.seeking) entry.element.currentTime = start;
    }
    for (const segmentId of [...this.videos.keys()]) if (!keep.has(segmentId)) this.recycle(segmentId);
  }

  // Exact mode: seeks every element in `frame` and waits until each has the
  // frame decoded. Used for export and still-frame capture.
  async settle(frame) {
    this.sync(frame, [], { playing: false });
    const waits = [];
    const layers = [];
    for (const layer of frame.layers) {
      if (layer.type === "media") layers.push(layer);
      if (layer.type === "transition") layers.push(layer.from, layer.to);
    }
    for (const layer of layers) {
      if (!layer) continue;
      if (layer.material.kind === "image") {
        const image = this.images.get(layer.material.id) || (this.image(layer.material), this.images.get(layer.material.id));
        if (!image.complete) waits.push(waitEvent(image, "load", 5000));
        continue;
      }
      const entry = this.videos.get(layer.segment.id);
      if (!entry) continue;
      const element = entry.element;
      const target = layer.sourceTime / 1e6;
      waits.push((async () => {
        if (element.readyState < 1) await waitEvent(element, "loadedmetadata", 8000);
        const clamped = Math.min(target, Math.max(0, (element.duration || target) - 0.001));
        // sync() may already have started this seek; wait for whichever seek is in flight.
        if (Math.abs(element.currentTime - clamped) > 1e-4) element.currentTime = clamped;
        if (element.seeking) await waitEvent(element, "seeked", 5000);
        // loadeddata fires only once per load; after a seek the frame is ready at canplay.
        if (element.readyState < 2) await waitEvent(element, "canplay", 2000);
        if (element.requestVideoFrameCallback) {
          await new Promise((resolve) => {
            const timer = setTimeout(resolve, 120);
            element.requestVideoFrameCallback(() => {
              clearTimeout(timer);
              resolve();
            });
          });
        }
      })());
    }
    await Promise.all(waits);
  }

  pauseAll() {
    for (const entry of this.videos.values()) entry.element.pause();
    for (const segmentId of this.reversedClips.keys()) this.stopReversed(segmentId);
  }

  dispose() {
    for (const segmentId of [...this.videos.keys()]) this.recycle(segmentId);
    for (const element of this.idle) {
      element.removeAttribute("src");
      element.load();
    }
    this.idle = [];
    this.images.clear();
    this.reversedClips.clear();
    this.meters = null;
  }
}
