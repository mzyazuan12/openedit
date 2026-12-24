// Reads source audio along a time map (output sample → input sample position,
// non-decreasing), either resampling (pitch follows speed) or with WSOLA time
// stretching (pitch kept). Used for clip speed and speed curves in export.

const sampleAt = (x, pos) => {
  if (pos < 0 || pos > x.length - 1) return 0;
  const i = Math.floor(pos);
  const f = pos - i;
  return f ? x[i] * (1 - f) + x[i + 1] * f : x[i];
};

export function resample(channels, map, length) {
  return channels.map((x) => {
    const out = new Float32Array(length);
    for (let i = 0; i < length; i += 1) out[i] = sampleAt(x, map(i));
    return out;
  });
}

// Waveform-similarity overlap-add: each output grain is taken near where the
// map says, shifted to the position that best continues the previous grain.
export function timeStretch(channels, map, length, sampleRate) {
  const size = 2 * Math.round(sampleRate * 0.02); // 40 ms grains
  const hop = size / 2;
  const reach = Math.round(sampleRate * 0.012);
  const window = new Float32Array(size);
  for (let i = 0; i < size; i += 1) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
  const out = channels.map(() => new Float32Array(length));
  const total = channels[0].length;
  const mono = channels.length > 1 ? Float32Array.from(channels[0], (v, i) => (v + channels[1][i]) / 2) : channels[0];

  const score = (at, target, stride) => {
    let sum = 0;
    let energy = 1e-9;
    for (let i = 0; i < size; i += stride) {
      const a = mono[at + i] || 0;
      sum += a * (mono[target + i] || 0);
      energy += a * a;
    }
    return sum / Math.sqrt(energy);
  };

  let previous = null;
  for (let o = -hop; o < length; o += hop) {
    const centre = o + hop;
    // The map is only defined inside the output; extend it linearly outside.
    const inside = Math.min(length - 1, Math.max(0, centre));
    const rate = Math.max(0, map(Math.min(length - 1, inside + 1)) - map(Math.max(0, inside - 1))) / Math.max(1, Math.min(length - 1, inside + 1) - Math.max(0, inside - 1));
    const ideal = Math.round(map(inside) + (centre - inside) * rate - hop);
    let at = ideal;
    if (previous != null) {
      const target = previous + hop;
      // Unit speed continues exactly; no search needed.
      if (Math.abs(target - ideal) <= 1) at = target;
      else if (target >= 0 && target < total) {
        let best = -Infinity;
        for (let d = -reach; d <= reach; d += 4) {
          const s = score(ideal + d, target, 4);
          if (s > best) { best = s; at = ideal + d; }
        }
        const coarse = at;
        best = -Infinity;
        for (let d = -3; d <= 3; d += 1) {
          const s = score(coarse + d, target, 2);
          if (s > best) { best = s; at = coarse + d; }
        }
      }
    }
    previous = at;
    for (let c = 0; c < channels.length; c += 1) {
      const x = channels[c];
      const y = out[c];
      for (let i = 0; i < size; i += 1) {
        const j = o + i;
        const s = at + i;
        if (j >= 0 && j < length && s >= 0 && s < total) y[j] += x[s] * window[i];
      }
    }
  }
  return out;
}
