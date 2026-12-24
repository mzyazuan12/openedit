// Frame statistics for Auto adjust, Color correction and Color match.
// Every function takes RGBA bytes (any size; alpha below 8 is skipped).

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function channelStats(rgba) {
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  const sum = [0, 0, 0];
  let n = 0;
  let sat = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 8) continue;
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    hist[0][r] += 1;
    hist[1][g] += 1;
    hist[2][b] += 1;
    hist[3][Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)] += 1;
    sum[0] += r;
    sum[1] += g;
    sum[2] += b;
    const max = Math.max(r, g, b);
    sat += max ? (max - Math.min(r, g, b)) / max : 0;
    n += 1;
  }
  const percentile = (c, p) => {
    const target = p * n;
    let acc = 0;
    for (let v = 0; v < 256; v += 1) {
      acc += hist[c][v];
      if (acc > target) return v / 255;
    }
    return 1;
  };
  const count = Math.max(1, n);
  return {
    count: n,
    mean: sum.map((v) => v / count / 255),
    saturation: sat / count,
    low: [0, 1, 2].map((c) => percentile(c, 0.005)),
    high: [0, 1, 2].map((c) => percentile(c, 0.995)),
    lumaLow: percentile(3, 0.02),
    lumaMid: percentile(3, 0.5),
    lumaHigh: percentile(3, 0.98),
  };
}

// Auto adjust: per-channel auto levels (black and white points, which also
// removes a cast) and a gamma that brings the median towards mid grey.
export function autoLevels(rgba) {
  const s = channelStats(rgba);
  if (!s.count) return { black: [0, 0, 0], white: [1, 1, 1], gamma: [1, 1, 1] };
  const lumaBlack = s.lumaLow;
  const lumaWhite = s.lumaHigh;
  const black = [0, 1, 2].map((c) => clamp(lumaBlack * 0.5 + s.low[c] * 0.5, 0, 0.25));
  const white = [0, 1, 2].map((c) => clamp(lumaWhite * 0.5 + s.high[c] * 0.5, 0.65, 1));
  const mid = clamp((s.lumaMid - (black[0] + black[1] + black[2]) / 3) / Math.max(0.1, (white[0] + white[1] + white[2]) / 3 - (black[0] + black[1] + black[2]) / 3), 0.05, 0.95);
  // Move the median a third of the way to 0.46.
  const goal = mid + (0.46 - mid) / 3;
  const g = clamp(Math.log(goal) / Math.log(mid), 0.7, 1.4);
  return { black, white, gamma: [g, g, g] };
}

// The shader's white balance (adjust.js) for one colour, so the slider values
// that neutralise a frame can be solved for.
function whiteBalance(rgb, temp, tint) {
  const locus = (T) => {
    const x = T <= 4000
      ? -0.2661239e9 / T ** 3 - 0.2343589e6 / T ** 2 + 0.8776956e3 / T + 0.17991
      : -3.0258469e9 / T ** 3 + 2.1070379e6 / T ** 2 + 0.2226347e3 / T + 0.24039;
    const y = T <= 2222
      ? -1.1063814 * x ** 3 - 1.3481102 * x * x + 2.18555832 * x - 0.20219683
      : T <= 4000
        ? -0.9549476 * x ** 3 - 1.37418593 * x * x + 2.09137015 * x - 0.16748867
        : 3.081758 * x ** 3 - 5.8733867 * x * x + 3.75112997 * x - 0.37001483;
    const d = -2 * x + 12 * y + 3;
    return [(4 * x) / d, (6 * y) / d];
  };
  const white = (T, shift) => {
    const a = locus(T);
    const b = locus(T + 60);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let n = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
    if (n[1] < 0) n = [-n[0], -n[1]];
    const u = a[0] - n[0] * shift * 0.01;
    const v = a[1] - n[1] * shift * 0.01;
    const d = 2 * u - 8 * v + 4;
    const x = (3 * u) / d;
    const y = (2 * v) / d;
    return [x / y, 1, (1 - x - y) / y];
  };
  const mul = (m, v) => m.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
  const inverse = ([[a, b, c], [d, e, f], [g, h, i]]) => {
    const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
    return [[(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det], [(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det], [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det]];
  };
  const A = [[0.8951, 0.2664, -0.1614], [-0.7502, 1.7135, 0.0367], [0.0389, -0.0685, 1.0296]];
  const M = [[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]];
  const T = 6500 - 1970 * temp + 876 * temp * temp - 2630 * temp ** 3;
  const from = mul(A, white(6500, 0));
  const to = mul(A, white(T, tint));
  const cone = mul(A, mul(M, rgb)).map((v, i) => (v * to[i]) / from[i]);
  return mul(inverse(M), mul(inverse(A), cone));
}

function solve(measure) {
  let lo = -0.8;
  let hi = 0.8;
  const rising = measure(hi) > measure(lo);
  for (let i = 0; i < 24; i += 1) {
    const mid = (lo + hi) / 2;
    if (measure(mid) > 0 === rising) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

// Temperature and tint (slider units / 100) that would make `mean` neutral.
export function neutralBalance(mean) {
  let temp = 0;
  let tint = 0;
  for (let pass = 0; pass < 3; pass += 1) {
    temp = solve((t) => {
      const c = whiteBalance(mean, t, tint);
      return c[0] - c[2];
    });
    tint = solve((t) => {
      const c = whiteBalance(mean, temp, t);
      return c[1] - (c[0] + c[2]) / 2;
    });
  }
  return { temperature: temp, tint };
}

// Color correction: values for the Basic sliders (-100..100), derived from the
// frame's exposure, contrast, saturation and grey-world white balance.
export function autoCorrection(rgba) {
  const s = channelStats(rgba);
  const zero = { brightness: 0, contrast: 0, highlights: 0, shadows: 0, saturation: 0, tint: 0, temperature: 0, whites: 0, blacks: 0 };
  if (!s.count) return zero;
  // Grey-world estimate, corrected most of the way (a scene need not average grey).
  const balance = neutralBalance(s.mean);
  const round = (v, lo, hi) => Math.round(clamp(v, lo, hi)) || 0;
  return {
    brightness: round((0.46 - s.lumaMid) * 80, -30, 30),
    contrast: round((0.85 - (s.lumaHigh - s.lumaLow)) * 30, -12, 18),
    highlights: round((0.92 - s.lumaHigh) * 40, -35, 15),
    shadows: round((0.12 - s.lumaLow) * 60, -10, 30),
    saturation: round((0.32 - s.saturation) * 40, -15, 15),
    temperature: round(balance.temperature * 75, -50, 50),
    tint: round(balance.tint * 75, -35, 35),
    whites: round((0.95 - s.lumaHigh) * 30, 0, 15),
    blacks: round((0.04 - s.lumaLow) * 30, -8, 8),
  };
}

export function rgbToLab(r, g, b) {
  const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const R = lin(r);
  const G = lin(g);
  const B = lin(b);
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

// Mean and standard deviation in CIE Lab, for Color match (statistics transfer).
export function labStats(rgba) {
  const sum = [0, 0, 0];
  const sq = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 8) continue;
    const lab = rgbToLab(rgba[i] / 255, rgba[i + 1] / 255, rgba[i + 2] / 255);
    for (let c = 0; c < 3; c += 1) {
      sum[c] += lab[c];
      sq[c] += lab[c] * lab[c];
    }
    n += 1;
  }
  const count = Math.max(1, n);
  const mean = sum.map((v) => v / count);
  return { mean, std: sq.map((v, c) => Math.sqrt(Math.max(0, v / count - mean[c] * mean[c]))) };
}
