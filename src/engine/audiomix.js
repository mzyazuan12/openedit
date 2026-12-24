// Offline audio mixdown for export: every audible segment is decoded,
// placed at its timeline position with its speed, volume, fades and
// keyframed volume, and rendered to interleaved Float32 PCM.

import { segmentEnd, US } from "./project.js";
import { valueAt } from "./keyframes.js";

import { integratedLoudness, normalizeGain } from "./loudness.js";

const decoded = new Map();
const loudness = new Map(); // url → LUFS of the whole file

function measure(url, buffer) {
  if (!loudness.has(url)) {
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
    loudness.set(url, integratedLoudness(channels, buffer.sampleRate));
  }
  return loudness.get(url);
}

async function decode(context, url) {
  if (decoded.has(url)) return decoded.get(url);
  const promise = fetch(url)
    .then((response) => response.arrayBuffer())
    .then((data) => context.decodeAudioData(data))
    .catch(() => null);
  decoded.set(url, promise);
  return promise;
}

function reversed(context, buffer) {
  const out = context.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
  for (let c = 0; c < buffer.numberOfChannels; c += 1) {
    const src = buffer.getChannelData(c);
    const dst = out.getChannelData(c);
    for (let i = 0, n = src.length; i < n; i += 1) dst[i] = src[n - 1 - i];
  }
  return out;
}

// Returns { pcm: Float32Array (interleaved), sampleRate, channels }.
export async function mixdown(project, { urlFor, range = null, sampleRate = 48000, channels = 2 } = {}) {
  const start = range?.start ?? 0;
  const end = range?.end ?? project.tracks.reduce((m, t) => Math.max(m, ...t.segments.map(segmentEnd), 0), 0);
  const length = Math.max(1, Math.ceil(((end - start) / US) * sampleRate));
  const context = new OfflineAudioContext(channels, length, sampleRate);

  for (const track of project.tracks) {
    if (track.muted) continue;
    for (const segment of track.segments) {
      const material = project.materials[segment.materialId];
      if (!material || segment.freeze) continue;
      if (material.kind !== "audio" && !(material.kind === "video" && material.hasAudio !== false)) continue;
      const segStart = segment.start;
      const segEnd = segmentEnd(segment);
      if (segEnd <= start || segStart >= end) continue;
      const url = urlFor(material);
      let buffer = await decode(context, url);
      if (!buffer) continue;
      // Loudness normalisation: true means the streaming target (-14 LUFS).
      const target = segment.normalize === true ? -14 : typeof segment.normalize === "number" ? segment.normalize : null;
      const loudGain = target != null ? normalizeGain(measure(url, buffer), target) : 1;
      const speed = segment.speed || 1;
      const source = context.createBufferSource();
      let offset = segment.sourceStart / US;
      if (segment.reverse) {
        buffer = reversed(context, buffer);
        offset = buffer.duration - (segment.sourceStart + segment.duration * speed) / US;
      }
      source.buffer = buffer;
      source.playbackRate.value = speed;
      const gain = context.createGain();
      source.connect(gain).connect(context.destination);

      // Gain envelope: volume (or its keyframes) × fades, sampled every 20 ms.
      const when = Math.max(0, (segStart - start) / US);
      const clipFrom = Math.max(0, start - segStart); // µs into the clip
      const duration = (Math.min(segEnd, end) - Math.max(segStart, start)) / US;
      const steps = Math.max(2, Math.ceil(duration / 0.02));
      const curve = new Float32Array(steps);
      for (let i = 0; i < steps; i += 1) {
        const local = clipFrom + (i / (steps - 1)) * duration * US;
        let v = segment.keyframes?.volume?.length ? valueAt(segment.keyframes.volume, local) : segment.volume ?? 1;
        if (segment.fadeIn > 0 && local < segment.fadeIn) v *= local / segment.fadeIn;
        if (segment.fadeOut > 0 && local > segment.duration - segment.fadeOut) v *= Math.max(0, (segment.duration - local) / segment.fadeOut);
        curve[i] = Math.max(0, v * loudGain);
      }
      gain.gain.setValueCurveAtTime(curve, when, Math.max(0.001, duration));
      source.start(when, Math.max(0, offset + (clipFrom / US) * speed), duration * speed);
    }
  }
  const rendered = await context.startRendering();
  const pcm = new Float32Array(rendered.length * channels);
  const data = Array.from({ length: channels }, (_, c) => rendered.getChannelData(Math.min(c, rendered.numberOfChannels - 1)));
  for (let i = 0; i < rendered.length; i += 1) for (let c = 0; c < channels; c += 1) pcm[i * channels + c] = data[c][i];
  return { pcm, sampleRate, channels };
}
