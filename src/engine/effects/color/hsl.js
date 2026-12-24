// Eight hue bands plus picked colours. The per-hue deltas are built on the CPU
// (_math.js hslTexture): r = hue shift / 90 degrees, g = saturation, b = light.

import { HSL_GLSL } from "./_hslglsl.js";

export default {
  id: "hsl",
  name: "HSL",
  category: "color",
  group: "Color",
  params: [],
  uniforms: [{ name: "u_hsl", type: "sampler2D" }],
  glsl: /* glsl */ `${HSL_GLSL}
vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  vec3 c = clamp(src.rgb, 0.0, 1.0);
  vec3 hsl = rgb2hsl(c);
  vec3 d = (texture(u_hsl, vec2((hsl.x + 0.5) / 360.0, 0.5)).rgb * 255.0 - 128.0) / 127.0;
  if (max(abs(d.x), max(abs(d.y), abs(d.z))) < 0.002) return src;
  // Greys have no hue: fade the adjustment out as chroma goes to zero.
  float chroma = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  d *= smoothstep(0.0, 0.04, chroma);
  float h = mod(hsl.x + d.x * 90.0, 360.0);
  float ds = d.y < 0.0 ? d.y : d.y * 0.5;
  float s = hsl.y * (1.0 + ds);
  float l = hsl.z;
  float k = l >= 0.5 ? s : 2.0 * l * s;
  float dl = d.z;
  if (dl <= 0.0) l += k * (1.0 - l) * dl;
  else l += k * (1.15 - l) * dl * (1.0 - ds);
  return vec4(hsl2rgb(vec3(h, clamp(s, 0.0, 1.0), clamp(l, 0.0, 1.0))), src.a);
}
`,
};
