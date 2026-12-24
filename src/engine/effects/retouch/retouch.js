// Face retouch done locally: surface-blur skin smoothing, brightening, warm or
// cool skin tone and detail sharpening. With "skin areas only" on, smoothing,
// brightening and tone follow a skin-colour mask.

import { SKIN_GLSL } from "./_skin.js";

const amount = (key, label) => ({ key, label, type: "range", min: 0, max: 100, step: 1, default: 0, scale: 0.01 });

export default {
  id: "retouch",
  name: "Retouch",
  category: "retouch",
  group: "Face",
  params: [
    amount("smooth", "Smooth"),
    amount("whiten", "Brighten"),
    amount("sharpen", "Sharpen"),
    { key: "tone", label: "Skin tone", type: "range", min: -50, max: 50, step: 1, default: 0, scale: 0.02 },
    { key: "skinOnly", label: "Skin areas only", type: "bool", default: true },
  ],
  glsl: /* glsl */ `${SKIN_GLSL}
// Edge-preserving blur: neighbours count less the more their colour differs.
vec3 surfaceBlur(vec2 uv, vec3 c, float radiusPx, float sigma) {
  vec2 t = texel() * radiusPx;
  vec3 sum = c;
  float total = 1.0;
  float k = 1.0 / (2.0 * sigma * sigma);
  for (int i = 0; i < 48; i++) {
    float f = sqrt((float(i) + 0.5) / 48.0);
    float a = float(i) * 2.39996323;
    vec3 s = srcAt(uv + vec2(cos(a), sin(a)) * f * t).rgb;
    vec3 d = s - c;
    float w = exp(-dot(d, d) * k) * (1.0 - 0.5 * f);
    sum += s * w;
    total += w;
  }
  return sum / total;
}

vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  vec3 c = clamp(src.rgb, 0.0, 1.0);
  float mask = u_skinOnly > 0.5 ? skinMask(c) : 1.0;
  if (u_smooth > 0.0 && mask > 0.0) {
    float radius = max(1.5, u_resolution.y * 0.012 * (0.4 + 0.6 * u_smooth));
    vec3 soft = surfaceBlur(uv, c, radius, 0.06 + 0.1 * u_smooth);
    // Keep a little of the fine texture so skin does not look like plastic.
    c = mix(c, soft + (c - soft) * 0.12, mask * min(1.0, u_smooth * 1.15));
  }
  if (u_whiten > 0.0) {
    vec3 lift = 1.0 - (1.0 - c) * (1.0 - c);
    lift = mix(lift, vec3(luma(lift)), 0.12);
    c = mix(c, lift, 0.55 * u_whiten * mask);
  }
  if (u_tone != 0.0) c = clamp(c + mask * u_tone * vec3(0.07, 0.012, -0.065), 0.0, 1.0);
  if (u_sharpen > 0.0) {
    vec2 t = texel() * 1.3;
    vec3 blur = 0.25 * (srcAt(uv + vec2(t.x, 0.0)).rgb + srcAt(uv - vec2(t.x, 0.0)).rgb + srcAt(uv + vec2(0.0, t.y)).rgb + srcAt(uv - vec2(0.0, t.y)).rgb);
    c += (src.rgb - blur) * u_sharpen * 1.8;
  }
  return vec4(clamp(c, 0.0, 1.0), src.a);
}
`,
};
