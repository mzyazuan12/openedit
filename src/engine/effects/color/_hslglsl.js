// HSL <-> RGB shared by the HSL and colour-wheel shaders.
export const HSL_GLSL = /* glsl */ `
vec3 rgb2hsl(vec3 c) {
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
  float d = mx - mn, l = 0.5 * (mx + mn);
  if (d < 1e-6) return vec3(0.0, 0.0, l);
  float s = d / max(1.0 - abs(2.0 * l - 1.0), 1e-6);
  float h = mx == c.r ? mod((c.g - c.b) / d, 6.0) : (mx == c.g ? (c.b - c.r) / d + 2.0 : (c.r - c.g) / d + 4.0);
  return vec3(h * 60.0, min(s, 1.0), l);
}
vec3 hsl2rgb(vec3 c) {
  vec3 k = mod(vec3(0.0, 8.0, 4.0) + c.x / 30.0, 12.0);
  float a = c.y * min(c.z, 1.0 - c.z);
  return c.z - a * clamp(min(k - 3.0, 9.0 - k), -1.0, 1.0);
}
`;
