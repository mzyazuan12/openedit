// Clip LUT (.cube or .3dl, packed by filter/lut.js lutToStrip) with optional
// skin-tone protection.

import { SKIN_GLSL } from "../retouch/_skin.js";

export default {
  id: "lut",
  name: "LUT",
  category: "color",
  group: "Color",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 100, scale: 0.01 },
    { key: "protect", label: "Protect skin tone", type: "bool", default: false },
  ],
  uniforms: [
    { name: "u_lut", type: "sampler2D" },
    { name: "u_lutSize", type: "float" },
    { name: "u_lutCols", type: "float" },
  ],
  glsl: /* glsl */ `${SKIN_GLSL}
vec3 lutTile(float b, vec2 rg) {
  float row = floor((b + 0.5) / u_lutCols);
  float col = b - row * u_lutCols;
  float rows = ceil(u_lutSize / u_lutCols - 1e-4);
  vec2 texSize = vec2(u_lutCols, rows) * u_lutSize;
  vec2 p = vec2(col, row) * u_lutSize + rg + 0.5;
  return texture(u_lut, p / texSize).rgb;
}

vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  if (u_lutSize < 2.0) return src;
  vec3 s = clamp(src.rgb, 0.0, 1.0) * (u_lutSize - 1.0);
  float b0 = floor(s.b);
  float b1 = min(b0 + 1.0, u_lutSize - 1.0);
  vec3 graded = mix(lutTile(b0, s.rg), lutTile(b1, s.rg), s.b - b0);
  float k = u_intensity * (1.0 - 0.7 * u_protect * skinMask(src.rgb));
  return vec4(mix(src.rgb, graded, k), src.a);
}
`,
};
