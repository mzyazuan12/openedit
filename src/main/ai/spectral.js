"use strict";
// Noise reduction. The steady noise level of every frequency band is learned
// from the quietest moments of the clip, then each short frame is turned down
// where it does not rise above that level (a Wiener gain with the
// "decision-directed" smoothing of Ephraim and Malah, which avoids the watery
// artefacts of plain subtraction). Output is sample-aligned with the input.

const N = 2048;
const HOP = N / 4;
const HALF = N / 2;
const BUCKETS = 160; // 1 dB steps from -150 dB
const QUIET = 0.15; // share of frames taken as "only noise"
const NOISE_BIAS = 1.7; // the quietest frames sit below the average noise

const cosT = new Float64Array(HALF);
const sinT = new Float64Array(HALF);
const rev = new Uint16Array(N);
const win = new Float64Array(N);
for (let i = 0; i < HALF; i += 1) {
  cosT[i] = Math.cos((2 * Math.PI * i) / N);
  sinT[i] = -Math.sin((2 * Math.PI * i) / N);
}
for (let i = 0, bits = Math.log2(N); i < N; i += 1) {
  let r = 0;
  for (let b = 0; b < bits; b += 1) r |= ((i >> b) & 1) << (bits - 1 - b);
  rev[i] = r;
  win[i] = Math.sin((Math.PI * i) / N); // squared, these sum to 2 at this hop
}

function fft(re, im) {
  for (let i = 0; i < N; i += 1) {
    const j = rev[i];
    if (j > i) {
      const a = re[i]; re[i] = re[j]; re[j] = a;
      const b = im[i]; im[i] = im[j]; im[j] = b;
    }
  }
  for (let size = 2; size <= N; size *= 2) {
    const half = size / 2;
    const step = N / size;
    for (let s = 0; s < N; s += size) {
      for (let k = 0, t = 0; k < half; k += 1, t += step) {
        const p = s + k;
        const q = p + half;
        const xr = re[q] * cosT[t] - im[q] * sinT[t];
        const xi = re[q] * sinT[t] + im[q] * cosT[t];
        re[q] = re[p] - xr; im[q] = im[p] - xi;
        re[p] += xr; im[p] += xi;
      }
    }
  }
}

// samples: interleaved, 1 or 2 channels. amount: 0..1. Returns a new array.
function denoise(samples, channels, amount, onProgress = () => {}) {
  const total = Math.floor(samples.length / channels);
  const frames = Math.ceil(total / HOP) + 3;
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const power = new Float64Array(HALF + 1);
  const right = channels > 1 ? 1 : 0;

  // Both channels share one transform (left real, right imaginary).
  const analyse = (f) => {
    const from = (f - 3) * HOP;
    for (let i = 0; i < N; i += 1) {
      const p = from + i;
      const inside = p >= 0 && p < total;
      re[i] = inside ? samples[p * channels] * win[i] : 0;
      im[i] = inside && right ? samples[p * channels + 1] * win[i] : 0;
    }
    fft(re, im);
    for (let k = 0; k <= HALF; k += 1) {
      const m = (N - k) % N;
      power[k] = (re[k] * re[k] + im[k] * im[k] + re[m] * re[m] + im[m] * im[m]) / 2;
    }
  };

  // Pass 1: the noise level of each band.
  const histogram = new Uint32Array((HALF + 1) * BUCKETS);
  const smooth = new Float64Array(HALF + 1);
  let counted = 0;
  for (let f = 3; f < frames - 3; f += 1) {
    analyse(f);
    let sum = 0;
    for (let k = 0; k <= HALF; k += 1) sum += power[k];
    if (sum < 1e-9) continue; // digital silence says nothing about the noise
    for (let k = 0; k <= HALF; k += 1) {
      smooth[k] = counted ? smooth[k] * 0.7 + power[k] * 0.3 : power[k];
      const db = Math.round(10 * Math.log10(smooth[k] + 1e-15)) + 150;
      histogram[k * BUCKETS + Math.min(BUCKETS - 1, Math.max(0, db))] += 1;
    }
    counted += 1;
    if (f % 200 === 0) onProgress((f / frames) * 0.4);
  }
  const out = new Float32Array(samples.length);
  if (!counted) {
    out.set(samples);
    return out;
  }
  const noise = new Float64Array(HALF + 1);
  for (let k = 0; k <= HALF; k += 1) {
    let seen = 0;
    let b = 0;
    while (b < BUCKETS - 1 && (seen += histogram[k * BUCKETS + b]) < counted * QUIET) b += 1;
    noise[k] = 10 ** ((b - 150) / 10) * NOISE_BIAS;
  }

  // Pass 2: turn each band down to where it stands out from the noise.
  const lowest = 10 ** (-(6 + 24 * amount) / 20);
  const kept = new Float64Array(HALF + 1).fill(1); // last frame's clean / noise
  for (let f = 0; f < frames; f += 1) {
    analyse(f);
    for (let k = 0; k <= HALF; k += 1) {
      const post = power[k] / noise[k];
      const prior = 0.96 * kept[k] + 0.04 * Math.max(0, post - 1);
      const gain = Math.max(lowest, prior / (1 + prior));
      kept[k] = gain * gain * post;
      re[k] *= gain; im[k] *= gain;
      if (k > 0 && k < HALF) { re[N - k] *= gain; im[N - k] *= gain; }
    }
    // Inverse transform: swap the parts, transform, swap back.
    fft(im, re);
    const from = (f - 3) * HOP;
    for (let i = 0; i < N; i += 1) {
      const p = from + i;
      if (p < 0 || p >= total) continue;
      const w = win[i] / (2 * N);
      out[p * channels] += re[i] * w;
      if (right) out[p * channels + 1] += im[i] * w;
    }
    if (f % 200 === 0) onProgress(0.4 + (f / frames) * 0.6);
  }
  return out;
}

module.exports = { denoise };
