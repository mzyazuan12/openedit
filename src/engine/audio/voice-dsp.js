// The clip audio processing chain: pitch / formant shift, filters, echo,
// reverb, modulation, distortion, compressor. Preview runs it inside an
// AudioWorklet and export runs it directly, so both sound the same.
//
// This file must stay free of imports: the worklet loads it on its own.
//
// A chain is described by a list of plain objects ({ type, ...params }) and
// processes stereo Float32 blocks in place. Output does not depend on how the
// signal is cut into blocks.

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const semitonesToRatio = (semitones) => Math.pow(2, semitones / 12);

// Deterministic noise (0..1) so generated impulses and crackle are repeatable.
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

// RBJ biquad cookbook: normalised coefficients { b0, b1, b2, a1, a2 } (a0 = 1).
export function biquadCoefficients(type, freq, rate, { q = Math.SQRT1_2, gain = 0 } = {}) {
  const w0 = (2 * Math.PI * clamp(freq, 1, rate * 0.49)) / rate;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const A = Math.pow(10, gain / 40);
  const alpha = sin / (2 * q);
  let b0, b1, b2, a0, a1, a2;
  switch (type) {
    case "lowpass":
      b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = b0; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha; break;
    case "highpass":
      b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = b0; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha; break;
    case "bandpass":
      b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha; break;
    case "peaking":
      b0 = 1 + alpha * A; b1 = -2 * cos; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cos; a2 = 1 - alpha / A; break;
    case "lowshelf": {
      const s = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 - (A - 1) * cos + s); b1 = 2 * A * (A - 1 - (A + 1) * cos); b2 = A * (A + 1 - (A - 1) * cos - s);
      a0 = A + 1 + (A - 1) * cos + s; a1 = -2 * (A - 1 + (A + 1) * cos); a2 = A + 1 + (A - 1) * cos - s; break;
    }
    case "highshelf": {
      const s = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 + (A - 1) * cos + s); b1 = -2 * A * (A - 1 + (A + 1) * cos); b2 = A * (A + 1 + (A - 1) * cos - s);
      a0 = A + 1 - (A - 1) * cos + s; a1 = 2 * (A - 1 - (A + 1) * cos); a2 = A + 1 - (A - 1) * cos - s; break;
    }
    default:
      throw new Error(`Unknown biquad type ${type}`);
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

// ---------------------------------------------------------------- FFT
const fftPlans = new Map();

function fftPlan(n) {
  let plan = fftPlans.get(n);
  if (plan) return plan;
  const rev = new Uint32Array(n);
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    rev[i] = j;
  }
  const cos = new Float64Array(n / 2);
  const sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i += 1) {
    cos[i] = Math.cos((2 * Math.PI * i) / n);
    sin[i] = Math.sin((2 * Math.PI * i) / n);
  }
  plan = { rev, cos, sin };
  fftPlans.set(n, plan);
  return plan;
}

// In-place radix-2 FFT. `inverse` includes the 1/n scale.
export function fft(re, im, inverse = false) {
  const n = re.length;
  const { rev, cos, sin } = fftPlan(n);
  for (let i = 0; i < n; i += 1) {
    const j = rev[i];
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const step = n / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k += 1) {
        const wr = cos[k * step];
        const wi = sign * sin[k * step];
        const a = i + k;
        const b = a + half;
        const tr = re[b] * wr - im[b] * wi;
        const ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i += 1) { re[i] /= n; im[i] /= n; }
}

// ---------------------------------------------------------------- pitch shifter
// Phase vocoder with peak phase locking (Laroche & Dolson): each spectral peak
// and its neighbourhood moves as one block. `formant` scales the spectral
// envelope independently of pitch. `robot` > 0 gives every frame zero phase,
// which makes a monotone voice at that frequency; `whisper` randomises phase.
export const PITCH_FRAME = 2048;
const PITCH_HOP = 512;

export class PitchChannel {
  constructor(sampleRate, size = PITCH_FRAME) {
    this.rate = sampleRate;
    this.size = size;
    this.ratio = 1;
    this.formant = 1;
    this.robot = 0;
    this.whisper = 0;
    this.hop = PITCH_HOP;
    this.window = new Float64Array(size);
    for (let i = 0; i < size; i += 1) this.window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
    const bins = size / 2 + 1;
    this.input = new Float64Array(size);
    this.accum = new Float64Array(size * 2);
    this.ready = new Float64Array(size);
    this.fill = 0;
    this.readPos = 0;
    this.re = new Float64Array(size);
    this.im = new Float64Array(size);
    this.outRe = new Float64Array(size);
    this.outIm = new Float64Array(size);
    this.mag = new Float64Array(bins);
    this.phase = new Float64Array(bins);
    this.lastPhase = new Float64Array(bins);
    this.rotation = new Float64Array(bins);
    this.nextRotation = new Float64Array(bins);
    this.env = new Float64Array(bins);
    this.prefix = new Float64Array(bins + 1);
    this.random = rng(7);
    this.latency = size;
  }

  set({ ratio = 1, formant = ratio, robot = 0, whisper = 0 }) {
    this.ratio = clamp(ratio, 0.25, 4);
    this.formant = clamp(formant, 0.25, 4);
    this.robot = robot;
    this.whisper = whisper;
    const hop = robot > 0 ? clamp(Math.round(this.rate / robot), 128, this.size / 2) : PITCH_HOP;
    if (hop !== this.hop) {
      this.hop = hop;
      this.fill = 0;
      this.readPos = 0;
      this.accum.fill(0);
      this.ready.fill(0);
    }
  }

  process(buffer, n) {
    const size = this.size;
    for (let i = 0; i < n; i += 1) {
      const hop = this.hop;
      // New samples enter at the end of the analysis frame.
      this.input[size - hop + this.fill] = buffer[i];
      buffer[i] = this.ready[this.fill];
      this.fill += 1;
      if (this.fill >= hop) {
        this.fill = 0;
        this.frame();
        this.input.copyWithin(0, hop);
      }
    }
  }

  envelope() {
    const { mag, env, prefix } = this;
    const bins = mag.length;
    const half = Math.max(2, Math.round((300 * this.size) / this.rate));
    let src = mag;
    for (let pass = 0; pass < 2; pass += 1) {
      prefix[0] = 0;
      for (let k = 0; k < bins; k += 1) prefix[k + 1] = prefix[k] + src[k];
      for (let k = 0; k < bins; k += 1) {
        const lo = Math.max(0, k - half);
        const hi = Math.min(bins - 1, k + half);
        env[k] = (prefix[hi + 1] - prefix[lo]) / (hi - lo + 1);
      }
      src = env;
    }
  }

  envAt(x) {
    const env = this.env;
    if (x <= 0) return env[0];
    const last = env.length - 1;
    if (x >= last) return env[last];
    const i = Math.floor(x);
    return env[i] + (env[i + 1] - env[i]) * (x - i);
  }

  frame() {
    const { size, re, im, outRe, outIm, mag, phase, window, hop } = this;
    const bins = size / 2 + 1;
    for (let i = 0; i < size; i += 1) {
      re[i] = this.input[i] * window[i];
      im[i] = 0;
    }
    fft(re, im);
    for (let k = 0; k < bins; k += 1) {
      mag[k] = Math.hypot(re[k], im[k]);
      phase[k] = Math.atan2(im[k], re[k]);
    }
    outRe.fill(0);
    outIm.fill(0);
    const correct = Math.abs(this.formant - this.ratio) > 0.005;
    if (correct) this.envelope();

    if (this.robot > 0 || this.whisper > 0) {
      for (let k = 0; k < bins; k += 1) {
        const source = k / this.ratio;
        const i = Math.floor(source);
        if (i >= bins - 1) continue;
        let value = mag[i] + (mag[i + 1] - mag[i]) * (source - i);
        if (correct) value *= clamp(this.envAt(k / this.formant) / Math.max(1e-9, this.envAt(source)), 0, 8);
        // πk centres the zero-phase pulse inside the window.
        const angle = this.robot > 0 ? Math.PI * k : this.random() * 2 * Math.PI;
        outRe[k] = value * Math.cos(angle);
        outIm[k] = value * Math.sin(angle);
      }
    } else if (Math.abs(this.ratio - 1) < 1e-4 && !correct) {
      for (let k = 0; k < bins; k += 1) {
        outRe[k] = re[k];
        outIm[k] = im[k];
      }
    } else {
      this.shiftPeaks(outRe, outIm, bins, correct);
    }
    this.lastPhase.set(phase);

    for (let k = 1; k < size / 2; k += 1) {
      outRe[size - k] = outRe[k];
      outIm[size - k] = -outIm[k];
    }
    fft(outRe, outIm, true);
    // Hann analysis × Hann synthesis overlapped every `hop` sums to 0.375 · size / hop.
    // Zeroed or random phases add up in power rather than amplitude, so those
    // frames get the square root of it.
    const overlap = (0.375 * size) / hop;
    const norm = this.robot > 0 || this.whisper > 0 ? 1 / Math.sqrt(overlap) : 1 / overlap;
    const accum = this.accum;
    for (let i = 0; i < size; i += 1) accum[i] += outRe[i] * window[i] * norm;
    for (let i = 0; i < hop; i += 1) this.ready[i] = accum[i];
    accum.copyWithin(0, hop, size * 2);
    accum.fill(0, size * 2 - hop);
  }

  shiftPeaks(outRe, outIm, bins, correct) {
    const { re, im, mag, phase, lastPhase, rotation, nextRotation, size, hop, ratio } = this;
    const peaks = [];
    for (let k = 2; k < bins - 2; k += 1) {
      if (mag[k] > mag[k - 1] && mag[k] >= mag[k + 1] && mag[k] > mag[k - 2] && mag[k] >= mag[k + 2]) peaks.push(k);
    }
    if (!peaks.length) peaks.push(1);
    let start = 0;
    nextRotation.fill(0);
    for (let p = 0; p < peaks.length; p += 1) {
      const peak = peaks[p];
      const end = p + 1 < peaks.length ? Math.floor((peak + peaks[p + 1]) / 2) : bins - 1;
      const expected = (2 * Math.PI * peak * hop) / size;
      let delta = phase[peak] - lastPhase[peak] - expected;
      delta -= 2 * Math.PI * Math.round(delta / (2 * Math.PI));
      const trueBin = peak + (delta * size) / (2 * Math.PI * hop);
      const shift = trueBin * (ratio - 1);
      const whole = Math.round(shift);
      const theta = (rotation[peak] + (2 * Math.PI * shift * hop) / size) % (2 * Math.PI);
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      for (let k = start; k <= end; k += 1) {
        nextRotation[k] = theta;
        const j = k + whole;
        if (j < 0 || j >= bins) continue;
        const gain = correct ? clamp(this.envAt(j / this.formant) / Math.max(1e-9, this.env[k]), 0, 8) : 1;
        outRe[j] += (re[k] * c - im[k] * s) * gain;
        outIm[j] += (re[k] * s + im[k] * c) * gain;
      }
      start = end + 1;
    }
    this.rotation.set(nextRotation);
  }
}

class PitchNode {
  constructor(rate) {
    this.channels = [new PitchChannel(rate), new PitchChannel(rate)];
    this.latency = PITCH_FRAME;
  }
  update(d) {
    for (const channel of this.channels) channel.set(d);
  }
  process(L, R, n) {
    this.channels[0].process(L, n);
    this.channels[1].process(R, n);
  }
}

// ---------------------------------------------------------------- simple nodes
class FilterNode {
  constructor(rate) {
    this.rate = rate;
    this.state = new Float64Array(8);
    this.c = { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 };
  }
  update({ filter = "lowpass", freq = 1000, q = Math.SQRT1_2, gain = 0 }) {
    this.c = biquadCoefficients(filter, freq, this.rate, { q, gain });
  }
  process(L, R, n) {
    this.run(L, n, 0);
    this.run(R, n, 4);
  }
  run(x, n, o) {
    const { b0, b1, b2, a1, a2 } = this.c;
    const s = this.state;
    let x1 = s[o], x2 = s[o + 1], y1 = s[o + 2], y2 = s[o + 3];
    for (let i = 0; i < n; i += 1) {
      const v = x[i];
      let y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      if (y < 1e-20 && y > -1e-20) y = 0;
      x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y;
    }
    s[o] = x1; s[o + 1] = x2; s[o + 2] = y1; s[o + 3] = y2;
  }
}

class DelayLine {
  constructor(length) {
    this.data = new Float32Array(length);
    this.pos = 0;
  }
  push(v) {
    this.data[this.pos] = v;
    this.pos = (this.pos + 1) % this.data.length;
  }
  // Sample `delay` samples ago (fractional), 1 = the last pushed one.
  read(delay) {
    const len = this.data.length;
    let at = this.pos - delay;
    while (at < 0) at += len;
    const i = Math.floor(at);
    const f = at - i;
    return this.data[i % len] * (1 - f) + this.data[(i + 1) % len] * f;
  }
}

class EchoNode {
  constructor(rate) {
    this.rate = rate;
    this.lines = [new DelayLine(rate * 2), new DelayLine(rate * 2)];
    this.low = [0, 0];
    this.delay = rate * 0.25;
    this.feedback = 0.3;
    this.mix = 0.3;
    this.damp = 0.3;
  }
  update({ time = 0.25, feedback = 0.3, mix = 0.3, damp = 0.3 }) {
    this.delay = clamp(Math.round(time * this.rate), 1, this.rate * 2 - 1);
    this.feedback = clamp(feedback, 0, 0.92);
    this.mix = clamp(mix, 0, 1);
    this.damp = clamp(damp, 0, 0.95);
  }
  process(L, R, n) {
    [L, R].forEach((x, c) => {
      const line = this.lines[c];
      let low = this.low[c];
      for (let i = 0; i < n; i += 1) {
        const wet = line.read(this.delay);
        low = wet * (1 - this.damp) + low * this.damp;
        line.push(x[i] + low * this.feedback);
        x[i] += wet * this.mix;
      }
      this.low[c] = low;
    });
  }
}

// A delay whose length wobbles: vibrato (mix 1), chorus (mix < 1), tape wow.
class WobbleNode {
  constructor(rate) {
    this.rate = rate;
    this.lines = [new DelayLine(Math.ceil(rate * 0.1)), new DelayLine(Math.ceil(rate * 0.1))];
    this.t = 0;
    this.update({});
  }
  update({ freq = 5, depth = 0.002, base = 0.006, mix = 1, spread = 0 }) {
    this.freq = freq;
    this.depth = depth * this.rate;
    this.base = Math.max(base, depth + 0.0005) * this.rate;
    this.mix = clamp(mix, 0, 1);
    this.spread = spread;
  }
  process(L, R, n) {
    for (let i = 0; i < n; i += 1) {
      const w = (2 * Math.PI * this.freq * this.t) / this.rate;
      this.t += 1;
      for (let c = 0; c < 2; c += 1) {
        const x = c ? R : L;
        const line = this.lines[c];
        line.push(x[i]);
        const wet = line.read(this.base + this.depth * Math.sin(w + c * this.spread));
        x[i] = x[i] * (1 - this.mix) + wet * this.mix;
      }
    }
  }
}

class TremoloNode {
  constructor(rate) {
    this.rate = rate;
    this.t = 0;
    this.update({});
  }
  update({ freq = 6, depth = 0.5 }) {
    this.freq = freq;
    this.depth = clamp(depth, 0, 1);
  }
  process(L, R, n) {
    for (let i = 0; i < n; i += 1) {
      const g = 1 - this.depth * (0.5 + 0.5 * Math.sin((2 * Math.PI * this.freq * this.t) / this.rate));
      this.t += 1;
      L[i] *= g;
      R[i] *= g;
    }
  }
}

class RingNode {
  constructor(rate) {
    this.rate = rate;
    this.t = 0;
    this.update({});
  }
  update({ freq = 40, mix = 0.5 }) {
    this.freq = freq;
    this.mix = clamp(mix, 0, 1);
  }
  process(L, R, n) {
    for (let i = 0; i < n; i += 1) {
      const m = 1 - this.mix + this.mix * Math.SQRT2 * Math.sin((2 * Math.PI * this.freq * this.t) / this.rate);
      this.t += 1;
      L[i] *= m;
      R[i] *= m;
    }
  }
}

class DistortionNode {
  update({ drive = 4, mix = 1, level = 0.7 }) {
    this.drive = Math.max(1, drive);
    this.mix = clamp(mix, 0, 1);
    this.level = level;
  }
  process(L, R, n) {
    const norm = this.level / Math.tanh(this.drive);
    for (const x of [L, R]) {
      for (let i = 0; i < n; i += 1) x[i] = x[i] * (1 - this.mix) + Math.tanh(x[i] * this.drive) * norm * this.mix;
    }
  }
}

// Sample-rate and bit-depth reduction.
class CrushNode {
  constructor(rate) {
    this.rate = rate;
    this.count = 0;
    this.held = [0, 0];
    this.update({});
  }
  update({ rate = 8000, bits = 8 }) {
    this.step = Math.max(1, this.rate / rate);
    this.levels = Math.pow(2, clamp(bits, 2, 16) - 1);
  }
  process(L, R, n) {
    for (let i = 0; i < n; i += 1) {
      if (this.count <= 0) {
        this.held = [Math.round(L[i] * this.levels) / this.levels, Math.round(R[i] * this.levels) / this.levels];
        this.count += this.step;
      }
      this.count -= 1;
      L[i] = this.held[0];
      R[i] = this.held[1];
    }
  }
}

// Hiss and record crackle.
class NoiseNode {
  constructor(rate) {
    this.rate = rate;
    this.random = rng(99);
    this.click = 0;
    this.low = 0;
    this.update({});
  }
  update({ hiss = 0.005, crackle = 0 }) {
    this.hiss = hiss;
    this.crackle = crackle;
  }
  process(L, R, n) {
    const chance = (this.crackle * 25) / this.rate;
    for (let i = 0; i < n; i += 1) {
      const white = this.random() * 2 - 1;
      this.low = this.low * 0.6 + white * 0.4;
      if (this.random() < chance) this.click = (this.random() - 0.5) * this.crackle;
      const v = this.low * this.hiss + this.click;
      this.click *= 0.85;
      L[i] += v;
      R[i] += v;
    }
  }
}

class CompressorNode {
  constructor(rate) {
    this.rate = rate;
    this.env = 0;
    this.update({});
  }
  update({ threshold = -24, ratio = 3, attack = 0.005, release = 0.12, makeup = 0 }) {
    this.threshold = threshold;
    this.slope = 1 - 1 / Math.max(1, ratio);
    this.up = Math.exp(-1 / (attack * this.rate));
    this.down = Math.exp(-1 / (release * this.rate));
    this.makeup = Math.pow(10, makeup / 20);
  }
  process(L, R, n) {
    let env = this.env;
    for (let i = 0; i < n; i += 1) {
      const level = Math.max(Math.abs(L[i]), Math.abs(R[i]));
      const k = level > env ? this.up : this.down;
      env = level + (env - level) * k;
      const db = env > 1e-6 ? 20 * Math.log10(env) : -120;
      const reduction = db > this.threshold ? (db - this.threshold) * this.slope : 0;
      const g = Math.pow(10, -reduction / 20) * this.makeup;
      L[i] *= g;
      R[i] *= g;
    }
    this.env = env;
  }
}

class ChannelNode {
  update({ mode = "left" }) {
    this.mode = mode;
  }
  process(L, R, n) {
    if (this.mode === "left") R.set(L.subarray(0, n));
    else if (this.mode === "right") L.set(R.subarray(0, n));
    else if (this.mode === "mono") {
      for (let i = 0; i < n; i += 1) L[i] = R[i] = (L[i] + R[i]) * 0.5;
    }
  }
}

class GainNode_ {
  update({ gain = 1 }) {
    this.gain = gain;
  }
  process(L, R, n) {
    for (let i = 0; i < n; i += 1) {
      L[i] *= this.gain;
      R[i] *= this.gain;
    }
  }
}

// ---------------------------------------------------------------- reverb
// Generated impulse response: decaying noise that gets darker as it decays.
export function impulseResponse(rate, { decay = 1.5, preDelay = 0.01, damping = 0.4, seed = 5 } = {}) {
  const random = rng(seed);
  const length = Math.max(1, Math.round((decay + preDelay) * rate));
  const out = new Float32Array(length);
  const skip = Math.round(preDelay * rate);
  let low = 0;
  let energy = 0;
  for (let i = skip; i < length; i += 1) {
    const t = (i - skip) / rate;
    const darkness = clamp(damping * (0.4 + (1.2 * t) / decay), 0, 0.96);
    low = (random() * 2 - 1) * (1 - darkness) + low * darkness;
    out[i] = low * Math.pow(10, (-3 * t) / decay);
    energy += out[i] * out[i];
  }
  const scale = energy > 0 ? 1 / Math.sqrt(energy) : 0;
  for (let i = 0; i < length; i += 1) out[i] *= scale;
  return out;
}

const BLOCK = 1024;

// Uniformly partitioned FFT convolution. The wet signal is one block late,
// which reads as pre-delay.
export class Convolver {
  constructor(impulse) {
    const size = BLOCK * 2;
    this.parts = [];
    for (let start = 0; start < impulse.length; start += BLOCK) {
      const re = new Float64Array(size);
      const im = new Float64Array(size);
      re.set(impulse.subarray(start, start + BLOCK));
      fft(re, im);
      this.parts.push([Float32Array.from(re.subarray(0, BLOCK + 1)), Float32Array.from(im.subarray(0, BLOCK + 1))]);
    }
    this.history = this.parts.map(() => [new Float32Array(BLOCK + 1), new Float32Array(BLOCK + 1)]);
    this.head = 0;
    this.window = new Float64Array(size);
    this.ready = new Float32Array(BLOCK);
    this.fill = 0;
    this.re = new Float64Array(size);
    this.im = new Float64Array(size);
  }

  // Replaces x[i] with dry·x[i] + wet·(x * impulse).
  process(x, n, dry, wet) {
    for (let i = 0; i < n; i += 1) {
      this.window[BLOCK + this.fill] = x[i];
      x[i] = x[i] * dry + this.ready[this.fill] * wet;
      this.fill += 1;
      if (this.fill === BLOCK) {
        this.fill = 0;
        this.block();
      }
    }
  }

  block() {
    const size = BLOCK * 2;
    const { re, im, window, parts, history } = this;
    for (let i = 0; i < size; i += 1) {
      re[i] = window[i];
      im[i] = 0;
    }
    fft(re, im);
    this.head = (this.head + parts.length - 1) % parts.length;
    const [hr, hi] = history[this.head];
    for (let k = 0; k <= BLOCK; k += 1) {
      hr[k] = re[k];
      hi[k] = im[k];
    }
    re.fill(0);
    im.fill(0);
    for (let p = 0; p < parts.length; p += 1) {
      const [pr, pi] = parts[p];
      const [xr, xi] = history[(this.head + p) % parts.length];
      for (let k = 0; k <= BLOCK; k += 1) {
        re[k] += xr[k] * pr[k] - xi[k] * pi[k];
        im[k] += xr[k] * pi[k] + xi[k] * pr[k];
      }
    }
    for (let k = 1; k < BLOCK; k += 1) {
      re[size - k] = re[k];
      im[size - k] = -im[k];
    }
    fft(re, im, true);
    for (let i = 0; i < BLOCK; i += 1) this.ready[i] = re[BLOCK + i];
    window.copyWithin(0, BLOCK);
  }
}

class ReverbNode {
  constructor(rate) {
    this.rate = rate;
    this.key = "";
    this.mix = 0.3;
  }
  update({ decay = 1.5, preDelay = 0.01, damping = 0.4, mix = 0.3 }) {
    this.mix = clamp(mix, 0, 1);
    // Rounded so that dragging a slider does not rebuild the response every step.
    const d = Math.round(decay * 5) / 5;
    const key = `${d}|${preDelay}|${damping}`;
    if (key === this.key) return;
    this.key = key;
    this.channels = [5, 11].map((seed) => new Convolver(impulseResponse(this.rate, { decay: d, preDelay, damping, seed })));
  }
  process(L, R, n) {
    const dry = 1 - this.mix * 0.5;
    this.channels[0].process(L, n, dry, this.mix);
    this.channels[1].process(R, n, dry, this.mix);
  }
}

// ---------------------------------------------------------------- chain
const NODES = {
  pitch: PitchNode,
  filter: FilterNode,
  echo: EchoNode,
  wobble: WobbleNode,
  tremolo: TremoloNode,
  ring: RingNode,
  distortion: DistortionNode,
  crush: CrushNode,
  noise: NoiseNode,
  compressor: CompressorNode,
  channel: ChannelNode,
  gain: GainNode_,
  reverb: ReverbNode,
};

export class VoiceChain {
  constructor(sampleRate, spec = []) {
    this.rate = sampleRate;
    this.nodes = [];
    this.setSpec(spec);
  }

  // Keeps the state of nodes whose type stays in place (no clicks on edits).
  setSpec(spec) {
    const next = (spec || []).filter((d) => NODES[d.type]);
    this.nodes = next.map((d, i) => {
      const old = this.nodes[i];
      const node = old && old.type === d.type ? old.node : new NODES[d.type](this.rate);
      node.update(d);
      return { type: d.type, node };
    });
  }

  // Samples by which the output lags the input.
  get latency() {
    return this.nodes.reduce((sum, { node }) => sum + (node.latency || 0), 0);
  }

  process(L, R, n = L.length) {
    for (const { node } of this.nodes) node.process(L, R, n);
  }
}

// Runs a whole clip through a chain and removes the latency. `specAt(sample)`
// may supply a new description as the clip goes (keyframed parameters).
export function processOffline(left, right, sampleRate, spec, specAt = null) {
  const chain = new VoiceChain(sampleRate, spec);
  const latency = chain.latency;
  const total = left.length + latency;
  const L = new Float32Array(total);
  const R = new Float32Array(total);
  L.set(left);
  R.set(right);
  const step = specAt ? 1024 : 4096;
  for (let i = 0; i < total; i += step) {
    const n = Math.min(step, total - i);
    if (specAt) chain.setSpec(specAt(i));
    chain.process(L.subarray(i, i + n), R.subarray(i, i + n), n);
  }
  return [L.slice(latency), R.slice(latency)];
}

// ---------------------------------------------------------------- worklet
if (typeof registerProcessor === "function" && typeof AudioWorkletProcessor === "function") {
  class VoiceProcessor extends AudioWorkletProcessor {
    constructor(options) {
      super();
      // eslint-disable-next-line no-undef
      this.chain = new VoiceChain(sampleRate, options.processorOptions?.spec);
      this.alive = true;
      this.port.onmessage = ({ data }) => {
        if (data.stop) this.alive = false;
        else this.chain.setSpec(data.spec);
      };
    }

    process(inputs, outputs) {
      const [left, right = new Float32Array(left.length)] = outputs[0];
      const input = inputs[0];
      if (input && input.length) {
        left.set(input[0]);
        right.set(input[1] || input[0]);
      }
      this.chain.process(left, right, left.length);
      return this.alive;
    }
  }
  registerProcessor("oe-voice", VoiceProcessor);
}
