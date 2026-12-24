// Dehaze (dark-channel estimate of the haze) and backlight correction (local
// shadow lift). Skin tones are lifted and dehazed a little less.

import { SKIN_GLSL } from "../retouch/_skin.js";

const amount = (key, label) => ({ key, label, type: "range", min: 0, max: 100, step: 1, default: 0, scale: 0.01 });

export default {
  id: "dehaze",
  name: "Dehaze",
  category: "color",
  group: "Color",
  params: [amount("dehaze", "Dehaze"), amount("backlight", "Backlight correction")],
  glsl: /* glsl */ `${SKIN_GLSL}
vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  vec3 c = clamp(src.rgb, 0.0, 1.0);
  if (u_dehaze <= 0.0 && u_backlight <= 0.0) return src;
  vec2 t = texel() * max(2.0, u_resolution.y * 0.03);
  float dark = min(c.r, min(c.g, c.b));
  float darkSum = dark, lumaSum = luma(c);
  for (int i = 0; i < 16; i++) {
    float a = float(i) * (TAU / 16.0);
    vec3 s = srcAt(uv + vec2(cos(a), sin(a)) * t * (mod(float(i), 2.0) < 0.5 ? 1.0 : 0.45)).rgb;
    float d = min(s.r, min(s.g, s.b));
    dark = min(dark, d);
    darkSum += d;
    lumaSum += luma(s);
  }
  float protect = 1.0 - 0.35 * skinMask(c);
  if (u_dehaze > 0.0) {
    const float A = 0.95;
    float haze = mix(dark, darkSum / 17.0, 0.5);
    float tr = max(1.0 - 0.8 * u_dehaze * protect * haze / A, 0.3);
    c = clamp((c - A) / tr + A, 0.0, 1.0);
  }
  if (u_backlight > 0.0) {
    float local = lumaSum / 17.0;
    float w = 1.0 - smoothstep(0.1, 0.65, mix(local, luma(c), 0.4));
    c = mix(c, 1.0 - (1.0 - c) * (1.0 - c) * (1.0 - 0.5 * c), u_backlight * w * protect);
  }
  return vec4(clamp(c, 0.0, 1.0), src.a);
}
`,
};
