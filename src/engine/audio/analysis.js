// Decoded audio files and their loudness, cached per URL and shared by the
// preview, the exporter, ducking and the meter.

import { integratedLoudness } from "../loudness.js";

const decoded = new Map(); // `${rate}|${url}` → Promise<{ channels, sampleRate } | null>
const loudness = new Map(); // url → LUFS of the whole file

function stereo(buffer) {
  const left = buffer.getChannelData(0);
  if (buffer.numberOfChannels < 2) return [left, left];
  if (buffer.numberOfChannels < 6) return [left, buffer.getChannelData(1)];
  // 5.1: fold the centre into both sides.
  const centre = buffer.getChannelData(2);
  return [left, buffer.getChannelData(1)].map((x) => Float32Array.from(x, (v, i) => v + centre[i] * Math.SQRT1_2));
}

// Generated sounds are data URLs. The page's connect policy does not let them
// be fetched, so their bytes are read directly.
export function dataUrlBytes(url) {
  const comma = url.indexOf(",");
  const body = url.slice(comma + 1);
  if (!url.slice(0, comma).endsWith(";base64")) return new TextEncoder().encode(decodeURIComponent(body));
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function fetchDecode(url, sampleRate) {
  const data = url.startsWith("data:") ? dataUrlBytes(url).buffer : await (await fetch(url)).arrayBuffer();
  const context = new OfflineAudioContext(2, 1, sampleRate);
  const buffer = await context.decodeAudioData(data);
  return { channels: stereo(buffer), sampleRate: buffer.sampleRate };
}

// Resolves null when the file cannot be decoded. `fallbackPath` lets the
// desktop app extract the sound with FFmpeg for codecs Chromium cannot read.
export function decodeUrl(url, sampleRate = 48000, fallbackPath = null) {
  const key = `${sampleRate}|${url}`;
  if (!decoded.has(key)) {
    const promise = fetchDecode(url, sampleRate).catch(async () => {
      const api = globalThis.openedit;
      if (!fallbackPath || !api?.audio?.extract) return null;
      try {
        const wav = await api.audio.extract({ path: fallbackPath });
        return await fetchDecode(api.media.fileUrl(wav.path), sampleRate);
      } catch {
        return null;
      }
    });
    decoded.set(key, promise);
    // Keep the cache from growing without bound across projects.
    if (decoded.size > 24) decoded.delete(decoded.keys().next().value);
  }
  return decoded.get(key);
}

export async function loudnessOf(url, sampleRate = 48000, fallbackPath = null) {
  if (!loudness.has(url)) {
    const audio = await decodeUrl(url, sampleRate, fallbackPath);
    loudness.set(url, audio ? integratedLoudness(audio.channels, audio.sampleRate) : -Infinity);
  }
  return loudness.get(url);
}

export const mono = ([left, right]) => Float32Array.from(left, (v, i) => (v + right[i]) / 2);
