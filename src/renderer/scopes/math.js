// Video scope maths on a downscaled RGBA picture: waveform, RGB parade,
// vectorscope (BT.709) and histogram. No DOM, so it is unit tested
// (test/export-scopes.test.mjs).

export const LEVELS = 256;

export const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// Chroma of an 8-bit RGB colour, both in -127.5..127.5.
export function chroma(r, g, b) {
  const y = luma(r, g, b);
  return [(b - y) / 1.8556, (r - y) / 1.5748];
}

// Density of each level per column: counts[column * LEVELS + level].
function columns(data, width, height, count, value) {
  const counts = new Uint32Array(count * LEVELS);
  for (let x = 0; x < width; x += 1) {
    const column = Math.min(count - 1, Math.floor((x * count) / width));
    const base = column * LEVELS;
    for (let y = 0; y < height; y += 1) {
      const i = (y * width + x) * 4;
      counts[base + value(data, i)] += 1;
    }
  }
  return counts;
}

export function waveform(data, width, height, count = width) {
  return columns(data, width, height, count, (d, i) => Math.round(luma(d[i], d[i + 1], d[i + 2])));
}

// One waveform per channel: [red, green, blue].
export function parade(data, width, height, count = width) {
  return [0, 1, 2].map((c) => columns(data, width, height, count, (d, i) => d[i + c]));
}

export function histogram(data) {
  const out = { r: new Uint32Array(LEVELS), g: new Uint32Array(LEVELS), b: new Uint32Array(LEVELS), y: new Uint32Array(LEVELS) };
  for (let i = 0; i < data.length; i += 4) {
    out.r[data[i]] += 1;
    out.g[data[i + 1]] += 1;
    out.b[data[i + 2]] += 1;
    out.y[Math.round(luma(data[i], data[i + 1], data[i + 2]))] += 1;
  }
  return out;
}

// Position of a colour on a size × size vectorscope: Cb to the right, Cr up,
// with the full chroma range reaching the circle's edge.
export function vectorPoint(r, g, b, size) {
  const [cb, cr] = chroma(r, g, b);
  const half = (size - 1) / 2;
  return [Math.round(half + (cb / 127.5) * half), Math.round(half - (cr / 127.5) * half)];
}

export function vectorscope(data, size = 128) {
  const counts = new Uint32Array(size * size);
  for (let i = 0; i < data.length; i += 4) {
    const [x, y] = vectorPoint(data[i], data[i + 1], data[i + 2], size);
    counts[y * size + x] += 1;
  }
  return counts;
}

// Where the colour-bar targets sit, at 75% amplitude.
export const TARGETS = [["R", 191, 0, 0], ["M", 191, 0, 191], ["B", 0, 0, 191], ["C", 0, 191, 191], ["G", 0, 191, 0], ["Y", 191, 191, 0]];

// The skin-tone line: about 123 degrees counter-clockwise from +Cb.
export const SKIN_ANGLE = 123;

// Brightness 0..255 for a count, lifted so single pixels still show.
export function intensity(count, full) {
  if (!count) return 0;
  return Math.min(255, Math.round(60 + 195 * Math.min(1, Math.log1p(count) / Math.log1p(Math.max(2, full)))));
}

// Graticule readout: an 8-bit level on the 0..1023 scale.
export const toTenBit = (level) => Math.round((level / 255) * 1023);
