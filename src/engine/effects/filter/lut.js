// 3D LUT filter plus a pure-JS .cube parser.
//
// Texture layout (what lutToStrip() produces and the shader samples):
//   A LUT of N^3 entries is stored as N square tiles of N x N texels, one tile
//   per blue index b = 0..N-1. Tiles are laid out left to right, `cols` per
//   row, then the next row of tiles (cols = N gives a single N*N x N strip;
//   larger LUTs wrap into a grid so the width stays <= 4096).
//     tile of blue b:   column b % cols, row floor(b / cols)
//     inside the tile:  x = red index, y = green index
//     texel (x, y) of the whole image is byte offset 4 * (y * width + x)
//   Upload with UNPACK_FLIP_Y_WEBGL = false (image row 0 at texture v = 0),
//   TEXTURE_MIN/MAG_FILTER = LINEAR, wrap CLAMP_TO_EDGE, RGBA8.
//   Set u_lutSize = N and u_lutCols = cols. With u_lutSize = 0 the filter is a
//   pass-through (no LUT loaded yet).

export default {
  id: "lut",
  name: "LUT",
  category: "filter",
  group: "Custom",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 100, scale: 0.01 },
    { key: "lutFile", label: "LUT file (.cube, .3dl)", type: "file", accept: [".cube", ".3dl"], default: "" },
  ],
  uniforms: [
    { name: "u_lut", type: "sampler2D" },
    { name: "u_lutSize", type: "float" },
    { name: "u_lutCols", type: "float" },
  ],
  glsl: /* glsl */ `
vec3 lutTile(float b, vec2 rg) {
  float row = floor((b + 0.5) / u_lutCols);
  float col = b - row * u_lutCols;
  float rows = ceil(u_lutSize / u_lutCols - 1e-4);
  vec2 texSize = vec2(u_lutCols, rows) * u_lutSize;
  vec2 p = vec2(col, row) * u_lutSize + rg + 0.5;
  return texture(u_lut, p / texSize).rgb;
}

vec3 lutLookup(vec3 c) {
  vec3 s = clamp(c, 0.0, 1.0) * (u_lutSize - 1.0);
  float b0 = floor(s.b);
  float b1 = min(b0 + 1.0, u_lutSize - 1.0);
  return mix(lutTile(b0, s.rg), lutTile(b1, s.rg), s.b - b0);
}

vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  if (u_lutSize < 2.0) return src;
  return vec4(mix(src.rgb, lutLookup(src.rgb), u_intensity), src.a);
}
`,
};

// Parse an Adobe/Resolve style .cube file.
// Returns { size, data: Float32Array(size^3 * 3), title }, entries in .cube
// order (red fastest, then green, then blue), output values as written.
// 1D LUTs are expanded to a 33^3 cube. A DOMAIN_MIN/MAX (or *_INPUT_RANGE)
// other than 0..1 is resampled so the result always spans inputs 0..1.
export function parseCubeLut(text) {
  if (typeof text !== "string") throw new TypeError("parseCubeLut expects the file text");
  let title = "";
  let size3 = 0;
  let size1 = 0;
  let dmin = [0, 0, 0];
  let dmax = [1, 1, 1];
  const values = [];
  const lines = text.split(/\r\n|\r|\n/);
  for (let ln = 0; ln < lines.length; ln++) {
    const line = lines[ln].replace(/#.*/, "").trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    const key = parts[0].toUpperCase();
    if (key === "TITLE") {
      title = line.slice(5).trim().replace(/^"|"$/g, "");
    } else if (key === "LUT_3D_SIZE") {
      size3 = parseInt(parts[1], 10);
    } else if (key === "LUT_1D_SIZE") {
      size1 = parseInt(parts[1], 10);
    } else if (key === "DOMAIN_MIN") {
      dmin = parts.slice(1, 4).map(Number);
    } else if (key === "DOMAIN_MAX") {
      dmax = parts.slice(1, 4).map(Number);
    } else if (key === "LUT_3D_INPUT_RANGE" || key === "LUT_1D_INPUT_RANGE") {
      const lo = Number(parts[1]);
      const hi = Number(parts[2]);
      dmin = [lo, lo, lo];
      dmax = [hi, hi, hi];
    } else if (/^[-+.\d]/.test(parts[0])) {
      if (parts.length < 3) throw new Error(`.cube line ${ln + 1}: expected 3 numbers`);
      for (let i = 0; i < 3; i++) {
        const n = Number(parts[i]);
        if (!Number.isFinite(n)) throw new Error(`.cube line ${ln + 1}: bad number "${parts[i]}"`);
        values.push(n);
      }
    }
    // Unknown keywords (e.g. LUT_IN_VIDEO_RANGE) are ignored.
  }
  if ([...dmin, ...dmax].some((x) => !Number.isFinite(x)) || dmin.some((x, i) => !(dmax[i] > x))) {
    throw new Error(".cube: bad DOMAIN_MIN / DOMAIN_MAX");
  }

  let lut;
  if (size3) {
    if (size3 < 2 || size3 > 256) throw new Error(`.cube: unsupported LUT_3D_SIZE ${size3}`);
    const expected = size3 * size3 * size3 * 3;
    if (values.length !== expected) throw new Error(`.cube: expected ${expected / 3} entries, found ${values.length / 3}`);
    lut = { size: size3, data: Float32Array.from(values), title };
  } else if (size1) {
    if (size1 < 2 || size1 > 65536) throw new Error(`.cube: unsupported LUT_1D_SIZE ${size1}`);
    if (values.length !== size1 * 3) throw new Error(`.cube: expected ${size1} entries, found ${values.length / 3}`);
    const curve = (ch, x) => {
      const s = Math.min(Math.max(x, 0), 1) * (size1 - 1);
      const i = Math.min(Math.floor(s), size1 - 2);
      const f = s - i;
      return values[i * 3 + ch] * (1 - f) + values[(i + 1) * 3 + ch] * f;
    };
    const n = 33;
    const data = new Float32Array(n * n * n * 3);
    // Domain is applied below for both kinds, so sample the curve on its own grid here.
    for (let b = 0; b < n; b++)
      for (let g = 0; g < n; g++)
        for (let r = 0; r < n; r++) {
          const o = ((b * n + g) * n + r) * 3;
          data[o] = curve(0, r / (n - 1));
          data[o + 1] = curve(1, g / (n - 1));
          data[o + 2] = curve(2, b / (n - 1));
        }
    lut = { size: n, data, title };
  } else {
    throw new Error(".cube: no LUT_3D_SIZE or LUT_1D_SIZE");
  }

  const isUnit = dmin.every((x) => x === 0) && dmax.every((x) => x === 1);
  if (!isUnit) {
    // The grid currently spans dmin..dmax. Resample onto a 0..1 grid.
    const n = lut.size;
    const data = new Float32Array(lut.data.length);
    const rgb = [0, 0, 0];
    for (let b = 0; b < n; b++)
      for (let g = 0; g < n; g++)
        for (let r = 0; r < n; r++) {
          const x = [r, g, b].map((v, ch) => (v / (n - 1) - dmin[ch]) / (dmax[ch] - dmin[ch]));
          sampleLut(lut, x[0], x[1], x[2], rgb);
          data.set(rgb, ((b * n + g) * n + r) * 3);
        }
    lut = { size: n, data, title };
  }
  return lut;
}

// Parse an Autodesk/Lustre style .3dl file: an optional shaper line of input
// grid points, then size^3 integer triples with BLUE varying fastest. Output
// values are normalised by the file's bit depth (from a "Mesh" line when
// present, else from the largest value). Returns the same shape as
// parseCubeLut (red fastest).
export function parse3dlLut(text) {
  if (typeof text !== "string") throw new TypeError("parse3dlLut expects the file text");
  const lines = text.split(/\r\n|\r|\n/);
  const values = [];
  let shaper = null;
  let outBits = 0;
  for (let ln = 0; ln < lines.length; ln += 1) {
    const line = lines[ln].replace(/#.*/, "").trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    if (/^mesh$/i.test(parts[0])) {
      outBits = Number(parts[2]) || 0;
      continue;
    }
    if (!/^[-+.\d]/.test(parts[0])) continue; // "3DMESH", "gamma", "LUT8" and other keywords
    const numbers = parts.map(Number);
    if (numbers.some((n) => !Number.isFinite(n))) throw new Error(`.3dl line ${ln + 1}: bad number`);
    if (numbers.length !== 3 && !shaper && !values.length) shaper = numbers;
    else if (numbers.length === 3) values.push(...numbers);
    else throw new Error(`.3dl line ${ln + 1}: expected 3 numbers`);
  }
  // A three-point shaper line looks like an entry: drop it when the count says so.
  const isCube = (n) => Math.round(Math.cbrt(n)) ** 3 === n;
  if (!shaper && !isCube(values.length / 3) && isCube(values.length / 3 - 1) && values[0] === 0 && values[1] > 0 && values[2] > values[1]) values.splice(0, 3);
  const size = Math.round(Math.cbrt(values.length / 3));
  if (size < 2 || size * size * size * 3 !== values.length) throw new Error(`.3dl: ${values.length / 3} entries is not a cube`);
  let max = 0;
  for (const v of values) if (v > max) max = v;
  let scale = outBits ? 2 ** outBits - 1 : 0;
  if (!scale) scale = max <= 1 ? 1 : [255, 1023, 4095, 16383, 65535].find((m) => max <= m * 1.002) || max;
  const data = new Float32Array(values.length);
  for (let r = 0; r < size; r += 1)
    for (let g = 0; g < size; g += 1)
      for (let b = 0; b < size; b += 1) {
        const src = ((r * size + g) * size + b) * 3;
        const dst = ((b * size + g) * size + r) * 3;
        for (let c = 0; c < 3; c += 1) data[dst + c] = values[src + c] / scale;
      }
  return { size, data, title: "" };
}

// .cube or .3dl, decided by the content.
export function parseLut(text) {
  if (/^\s*(LUT_3D_SIZE|LUT_1D_SIZE)\b/m.test(String(text))) return parseCubeLut(text);
  return parse3dlLut(text);
}

// Trilinear lookup of a parsed LUT at input (r, g, b) in 0..1.
export function sampleLut(lut, r, g, b, out = [0, 0, 0]) {
  const n = lut.size;
  const d = lut.data;
  const s = [r, g, b].map((v) => Math.min(Math.max(v, 0), 1) * (n - 1));
  const i0 = s.map((v) => Math.min(Math.floor(v), n - 2));
  const f = s.map((v, k) => v - i0[k]);
  for (let ch = 0; ch < 3; ch++) {
    let acc = 0;
    for (let corner = 0; corner < 8; corner++) {
      const dx = corner & 1;
      const dy = (corner >> 1) & 1;
      const dz = (corner >> 2) & 1;
      const w = (dx ? f[0] : 1 - f[0]) * (dy ? f[1] : 1 - f[1]) * (dz ? f[2] : 1 - f[2]);
      if (w === 0) continue;
      acc += w * d[(((i0[2] + dz) * n + (i0[1] + dy)) * n + (i0[0] + dx)) * 3 + ch];
    }
    out[ch] = acc;
  }
  return out;
}

export function identityLut(size = 33) {
  const data = new Float32Array(size * size * size * 3);
  for (let b = 0; b < size; b++)
    for (let g = 0; g < size; g++)
      for (let r = 0; r < size; r++) {
        const o = ((b * size + g) * size + r) * 3;
        data[o] = r / (size - 1);
        data[o + 1] = g / (size - 1);
        data[o + 2] = b / (size - 1);
      }
  return { size, data, title: "identity" };
}

// Pack a parsed LUT into RGBA8 texels in the layout documented at the top.
// Returns { width, height, size, cols, rgba: Uint8Array }.
export function lutToStrip(lut, { maxWidth = 4096 } = {}) {
  const n = lut.size;
  const cols = Math.max(1, Math.min(n, Math.floor(maxWidth / n)));
  const rows = Math.ceil(n / cols);
  const width = cols * n;
  const height = rows * n;
  const rgba = new Uint8Array(width * height * 4);
  const q = (v) => Math.round(Math.min(Math.max(v, 0), 1) * 255);
  for (let b = 0; b < n; b++) {
    const tx = (b % cols) * n;
    const ty = Math.floor(b / cols) * n;
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) {
        const src = ((b * n + g) * n + r) * 3;
        const dst = ((ty + g) * width + tx + r) * 4;
        rgba[dst] = q(lut.data[src]);
        rgba[dst + 1] = q(lut.data[src + 1]);
        rgba[dst + 2] = q(lut.data[src + 2]);
        rgba[dst + 3] = 255;
      }
  }
  return { width, height, size: n, cols, rgba };
}
