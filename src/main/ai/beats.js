"use strict";
// Beat tracker (own implementation, pure JS, tested on synthetic clicks).
//
// 1. Onset strength: log-magnitude spectral flux (half-wave rectified,
//    summed over 30 Hz..8 kHz), high-passed and normalised.
// 2. Tempo: autocorrelation of the onset envelope over 30..300 BPM, weighted
//    by a log-normal prior around 120 BPM (1 octave spread), peak refined by
//    parabolic interpolation.
// 3. Beats: dynamic programming (Ellis 2007): each frame's score is its local
//    onset strength plus the best predecessor score penalised by how far the
//    gap is from one beat period (log-ratio squared).
// 4. Each beat is snapped to the strongest nearby onset with sub-frame
//    interpolation; BPM is the least-squares slope of the beat times.

const SR = 22050;
const N_FFT = 1024;
const HOP = 128;

// In-place iterative radix-2 FFT on (re, im).
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < half; k += 1) {
        const a = i + k;
        const b = a + half;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

// Onset strength envelope, one value per hop. Frames are centred on t * hop.
function onsetEnvelope(samples, sr = SR, { nFft = N_FFT, hop = HOP } = {}) {
  const frames = Math.max(1, Math.floor(samples.length / hop) + 1);
  const window = new Float32Array(nFft);
  for (let i = 0; i < nFft; i += 1) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / nFft);
  const lo = Math.max(1, Math.floor((30 * nFft) / sr));
  const hi = Math.min(nFft / 2, Math.ceil((8000 * nFft) / sr));
  const bins = hi - lo;
  let prev = new Float32Array(bins);
  let cur = new Float32Array(bins);
  const re = new Float64Array(nFft);
  const im = new Float64Array(nFft);
  const env = new Float32Array(frames);
  const half = nFft / 2;
  for (let t = 0; t < frames; t += 1) {
    const c = t * hop;
    for (let i = 0; i < nFft; i += 1) {
      const k = c - half + i;
      re[i] = k >= 0 && k < samples.length ? samples[k] * window[i] : 0;
      im[i] = 0;
    }
    fft(re, im);
    let flux = 0;
    for (let b = 0; b < bins; b += 1) {
      const k = lo + b;
      const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
      const v = Math.log1p(100 * mag);
      cur[b] = v;
      if (t > 0) {
        const d = v - prev[b];
        if (d > 0) flux += d;
      }
    }
    env[t] = flux / bins;
    const tmp = prev;
    prev = cur;
    cur = tmp;
  }
  // High-pass: remove a ~0.5 s moving average, keep the positive part.
  const w = Math.max(1, Math.round((0.25 * sr) / hop));
  const out = new Float32Array(frames);
  let acc = 0;
  const pre = new Float64Array(frames + 1);
  for (let t = 0; t < frames; t += 1) pre[t + 1] = pre[t] + env[t];
  for (let t = 0; t < frames; t += 1) {
    const a = Math.max(0, t - w);
    const b = Math.min(frames, t + w + 1);
    const mean = (pre[b] - pre[a]) / (b - a);
    out[t] = Math.max(0, env[t] - mean);
    acc += out[t] * out[t];
  }
  const std = Math.sqrt(acc / frames) || 1;
  for (let t = 0; t < frames; t += 1) out[t] /= std;
  return { envelope: out, frameRate: sr / hop, hop, sr };
}

// Beat period in frames (fractional) from the onset envelope.
function estimatePeriod(envelope, frameRate, { minBpm = 30, maxBpm = 300, startBpm = 120, stdOctaves = 1 } = {}) {
  const n = envelope.length;
  const minLag = Math.max(1, Math.floor((60 * frameRate) / maxBpm));
  const maxLag = Math.min(n - 1, Math.ceil((60 * frameRate) / minBpm));
  if (maxLag <= minLag + 2) return null;
  const ac = new Float64Array(maxLag + 2);
  for (let lag = minLag - 1; lag <= maxLag + 1; lag += 1) {
    if (lag < 1) continue;
    let s = 0;
    for (let t = lag; t < n; t += 1) s += envelope[t] * envelope[t - lag];
    ac[lag] = s / (n - lag);
  }
  let best = -1;
  let bestScore = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    const bpm = (60 * frameRate) / lag;
    const prior = Math.exp(-0.5 * (Math.log2(bpm / startBpm) / stdOctaves) ** 2);
    const score = ac[lag] * prior;
    if (score > bestScore && ac[lag] >= ac[lag - 1] && ac[lag] >= ac[lag + 1]) {
      bestScore = score;
      best = lag;
    }
  }
  if (best < 0) return null;
  const a = ac[best - 1];
  const b = ac[best];
  const c = ac[best + 1];
  const denom = a - 2 * b + c;
  const delta = denom !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / denom)) : 0;
  return best + delta;
}

// Dynamic-programming beat placement. Returns beat frame indices (integers).
function placeBeats(envelope, period, { tightness = 100 } = {}) {
  const n = envelope.length;
  // Local score: onset envelope smoothed by a Gaussian of width period/32.
  const sigma = Math.max(1, period / 32);
  const radius = Math.ceil(3 * sigma);
  const kernel = [];
  for (let i = -radius; i <= radius; i += 1) kernel.push(Math.exp(-0.5 * (i / sigma) ** 2));
  const local = new Float64Array(n);
  for (let t = 0; t < n; t += 1) {
    let s = 0;
    for (let i = -radius; i <= radius; i += 1) {
      const k = t + i;
      if (k >= 0 && k < n) s += envelope[k] * kernel[i + radius];
    }
    local[t] = s;
  }
  const cum = new Float64Array(n);
  const back = new Int32Array(n).fill(-1);
  const lo = Math.round(period / 2);
  const hi = Math.round(2 * period);
  for (let t = 0; t < n; t += 1) {
    let best = -Infinity;
    let arg = -1;
    for (let tau = t - hi; tau <= t - lo; tau += 1) {
      if (tau < 0) continue;
      const pen = -tightness * Math.log((t - tau) / period) ** 2;
      const v = cum[tau] + pen;
      if (v > best) {
        best = v;
        arg = tau;
      }
    }
    cum[t] = local[t] + (arg >= 0 ? Math.max(0, best) : 0);
    back[t] = arg >= 0 && best > 0 ? arg : -1;
  }
  // Last beat: the last local maximum of the cumulative score that is above
  // half the median of all local maxima.
  const maxima = [];
  for (let t = 1; t < n - 1; t += 1) if (cum[t] > cum[t - 1] && cum[t] >= cum[t + 1]) maxima.push(t);
  if (!maxima.length) return [];
  const sorted = maxima.map((t) => cum[t]).sort((x, y) => x - y);
  const median = sorted[Math.floor(sorted.length / 2)];
  let last = maxima[maxima.length - 1];
  for (let i = maxima.length - 1; i >= 0; i -= 1) {
    if (cum[maxima[i]] >= 0.5 * median) {
      last = maxima[i];
      break;
    }
  }
  const beats = [];
  for (let t = last; t >= 0; t = back[t]) beats.push(t);
  beats.reverse();
  // Trim weak beats at both ends (silence before/after the music).
  let rms = 0;
  for (const b of beats) rms += local[b] * local[b];
  rms = Math.sqrt(rms / beats.length);
  const strong = (b) => local[b] >= 0.5 * rms;
  let s = 0;
  let e = beats.length;
  while (s < e && !strong(beats[s])) s += 1;
  while (e > s && !strong(beats[e - 1])) e -= 1;
  return beats.slice(s, e);
}

// Snaps a beat frame to the strongest onset within ±radius frames, with
// parabolic sub-frame refinement. Returns a fractional frame position.
function refineBeat(envelope, frame, radius) {
  let best = frame;
  for (let t = Math.max(1, frame - radius); t <= Math.min(envelope.length - 2, frame + radius); t += 1) {
    if (envelope[t] > envelope[best]) best = t;
  }
  if (best <= 0 || best >= envelope.length - 1) return best;
  const a = envelope[best - 1];
  const b = envelope[best];
  const c = envelope[best + 1];
  const denom = a - 2 * b + c;
  return denom < 0 ? best + Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / denom)) : best;
}

function linearBpm(times) {
  const n = times.length;
  if (n < 2) return 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i += 1) {
    sx += i;
    sy += times[i];
    sxx += i * i;
    sxy += i * times[i];
  }
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  return slope > 0 ? 60 / slope : 0;
}

// Spectral flux peaks as soon as an attack enters the analysis window, i.e.
// before the window is centred on it. Measured on clicks, kicks and noise
// bursts the peak leads the true onset by 12-15 ms; beats are shifted by this.
const ONSET_LEAD_SEC = 0.013;

// samples: mono Float32Array at `sr`. Returns { beats: seconds[], bpm }.
// level 2 keeps every other beat (the stronger phase), like the reference's
// "Beat 2" density.
function detectBeats(samples, sr = SR, { level = 1, startBpm = 120 } = {}) {
  const { envelope, frameRate, hop } = onsetEnvelope(samples, sr);
  const period = estimatePeriod(envelope, frameRate, { startBpm });
  if (!period) return { beats: [], bpm: 0 };
  const frames = placeBeats(envelope, period);
  const radius = Math.max(1, Math.round(period / 8));
  let times = frames.map((f) => (refineBeat(envelope, f, radius) * hop) / sr + ONSET_LEAD_SEC);
  // The last half window is zero-padded; its flux is an artefact of the cut.
  const end = (samples.length - N_FFT / 2) / sr;
  times = times.filter((t, i) => t >= 0 && t <= end && (i === 0 || t > times[i - 1]));
  if (times.length < 2) return { beats: [], bpm: 0 };
  const bpm = times.length >= 4 ? linearBpm(times) : (60 * frameRate) / period;
  if (level === 2 && times.length > 2) {
    const strength = (phase) => times.reduce((s, t, i) => (i % 2 === phase ? s + envelope[Math.round((t * sr) / hop)] || 0 : s), 0);
    const phase = strength(0) >= strength(1) ? 0 : 1;
    times = times.filter((_, i) => i % 2 === phase);
  }
  return { beats: times, bpm: Math.round(bpm * 10) / 10 };
}

module.exports = { SR, HOP, N_FFT, fft, onsetEnvelope, estimatePeriod, placeBeats, refineBeat, linearBpm, detectBeats };
