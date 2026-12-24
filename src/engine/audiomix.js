// Offline audio mixdown for export: every audible segment is decoded,
// rendered with its speed, processing chain, volume and fades, and summed at
// its timeline position into interleaved Float32 PCM.

import { segmentEnd, US } from "./project.js";
import { audioTimeline } from "./resolve.js";
import { normalizeGain } from "./loudness.js";
import { decodeUrl, loudnessOf } from "./audio/analysis.js";
import { renderClip } from "./audio/render.js";
import { loudnessTargetOf } from "./audio/gain.js";

export function isAudible(material, segment) {
  if (!material || segment.freeze || segment.audioDetached) return false;
  return material.kind === "audio" || (material.kind === "video" && material.hasAudio !== false);
}

// The file a clip's sound comes from: the material, or a processed copy
// (noise reduction, separation) that starts `from` µs into the source.
export function audioSourceOf(material, segment, urlFor) {
  const override = segment.audioOverride;
  if (override?.path) return { url: urlFor({ path: override.path }), path: override.path, offsetUs: override.from || 0 };
  return { url: urlFor(material), path: material.path, offsetUs: 0 };
}

// Returns { pcm: Float32Array (interleaved), sampleRate, channels }.
export async function mixdown(project, { urlFor, range = null, sampleRate = 48000, channels = 2, decode = decodeUrl } = {}) {
  // Disabled clips drop out and compound clips unpack onto extra tracks.
  project = audioTimeline(project);
  const start = range?.start ?? 0;
  const end = range?.end ?? project.tracks.reduce((m, t) => Math.max(m, ...t.segments.map(segmentEnd), 0), 0);
  const length = Math.max(1, Math.ceil(((end - start) / US) * sampleRate));
  const mix = [new Float32Array(length), new Float32Array(length)];

  for (const track of project.tracks) {
    if (track.muted) continue;
    for (const segment of track.segments) {
      const material = project.materials[segment.materialId];
      if (!isAudible(material, segment)) continue;
      if (segmentEnd(segment) <= start || segment.start >= end) continue;
      const source = audioSourceOf(material, segment, urlFor);
      const audio = await decode(source.url, sampleRate, source.path);
      if (!audio) continue;
      const target = loudnessTargetOf(segment);
      const loudGain = target != null ? normalizeGain(await loudnessOf(source.url, sampleRate, source.path), target) : 1;
      const clip = renderClip(audio.channels, segment, { sampleRate, offsetUs: source.offsetUs, upTo: end - segment.start, gain: loudGain });
      // Where the clip starts in the output (negative: it began before the range).
      const at = Math.round(((segment.start - start) / US) * sampleRate);
      for (let c = 0; c < 2; c += 1) {
        const from = Math.max(0, -at);
        const to = Math.min(clip[c].length, length - at);
        for (let i = from; i < to; i += 1) mix[c][at + i] += clip[c][i];
      }
    }
  }
  const pcm = new Float32Array(length * channels);
  for (let i = 0; i < length; i += 1) {
    if (channels === 1) pcm[i] = (mix[0][i] + mix[1][i]) / 2;
    else for (let c = 0; c < channels; c += 1) pcm[i * channels + c] = mix[c % 2][i];
  }
  return { pcm, sampleRate, channels };
}
