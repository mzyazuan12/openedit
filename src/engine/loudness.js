// Integrated loudness (ITU-R BS.1770-4 / EBU R128) of planar float channels:
// K-weighting (high shelf + high pass), 400 ms blocks with 75% overlap,
// absolute gate at -70 LUFS and relative gate 10 LU below the ungated mean.

function biquad(x, b0, b1, b2, a1, a2) {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i += 1) {
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

// Filter coefficients for any sample rate (derived from the BS.1770 48 kHz design).
function kWeight(x, rate) {
  // Stage 1: high shelf, +4 dB above ~1.5 kHz.
  {
    const f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
    const K = Math.tan((Math.PI * f0) / rate);
    const Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416);
    const a0 = 1 + K / Q + K * K;
    x = biquad(x, (Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0);
  }
  // Stage 2: high pass at ~38 Hz.
  {
    const f0 = 38.13547087602444, Q = 0.5003270373238773;
    const K = Math.tan((Math.PI * f0) / rate);
    const a0 = 1 + K / Q + K * K;
    x = biquad(x, 1 / a0, -2 / a0, 1 / a0, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0);
  }
  return x;
}

export function integratedLoudness(channels, rate) {
  if (!channels.length || !channels[0].length) return -Infinity;
  const weighted = channels.slice(0, 5).map((c) => kWeight(c, rate));
  const block = Math.round(0.4 * rate);
  const hop = Math.round(0.1 * rate);
  const powers = [];
  for (let start = 0; start + block <= weighted[0].length; start += hop) {
    let sum = 0;
    for (const ch of weighted) {
      let s = 0;
      for (let i = start; i < start + block; i += 1) s += ch[i] * ch[i];
      sum += s / block; // channel weights are 1.0 for L/R/C
    }
    powers.push(sum);
  }
  if (!powers.length) return -Infinity;
  const lufs = (p) => -0.691 + 10 * Math.log10(p);
  const abs = powers.filter((p) => lufs(p) > -70);
  if (!abs.length) return -Infinity;
  const mean = abs.reduce((a, b) => a + b, 0) / abs.length;
  const rel = abs.filter((p) => lufs(p) > lufs(mean) - 10);
  return lufs(rel.reduce((a, b) => a + b, 0) / rel.length);
}

// Linear gain that brings `measured` LUFS to `target`, capped at +20 dB.
export function normalizeGain(measured, target = -14) {
  if (!Number.isFinite(measured)) return 1;
  return Math.pow(10, Math.min(20, target - measured) / 20);
}
