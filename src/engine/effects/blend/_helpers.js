// GLSL helpers shared by the blend modes (W3C compositing formulas).

export const SEPARABLE = /* glsl */ `
float burnCh(float b, float t) {
  if (b >= 1.0) return 1.0;
  if (t <= 0.0) return 0.0;
  return 1.0 - min(1.0, (1.0 - b) / t);
}
float dodgeCh(float b, float t) {
  if (b <= 0.0) return 0.0;
  if (t >= 1.0) return 1.0;
  return min(1.0, b / (1.0 - t));
}
vec3 burn3(vec3 b, vec3 t) { return vec3(burnCh(b.r, t.r), burnCh(b.g, t.g), burnCh(b.b, t.b)); }
vec3 dodge3(vec3 b, vec3 t) { return vec3(dodgeCh(b.r, t.r), dodgeCh(b.g, t.g), dodgeCh(b.b, t.b)); }
vec3 screen3(vec3 b, vec3 t) { return b + t - b * t; }
vec3 hardLight3(vec3 b, vec3 t) {
  return mix(b * 2.0 * t, screen3(b, 2.0 * t - 1.0), step(0.5, t));
}
`;

export const NON_SEPARABLE = /* glsl */ `
float lumOf(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
vec3 clipColor(vec3 c) {
  float l = lumOf(c);
  float n = min(c.r, min(c.g, c.b));
  float x = max(c.r, max(c.g, c.b));
  if (n < 0.0) c = l + (c - l) * l / max(l - n, 1e-6);
  if (x > 1.0) c = l + (c - l) * (1.0 - l) / max(x - l, 1e-6);
  return c;
}
vec3 setLum(vec3 c, float l) { return clipColor(c + (l - lumOf(c))); }
float satOf(vec3 c) { return max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)); }
vec3 setSat(vec3 c, float s) {
  float mn = min(c.r, min(c.g, c.b));
  float mx = max(c.r, max(c.g, c.b));
  float range = mx - mn;
  if (range <= 1e-6) return vec3(0.0);
  return (c - mn) * s / range;
}
`;

export function blendMode(id, name, group, glsl, preamble = "") {
  return { id, name, category: "blend", group, params: [], glsl: `${preamble}\nvec3 blend(vec3 base, vec3 top) {\n  ${glsl}\n}\n` };
}
