export default {
  id: "dither",
  name: "Dither",
  category: "video",
  group: "Retro",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 100, scale: 0.01 },
    { key: "levels", label: "Levels", type: "range", min: 2, max: 8, step: 1, default: 2 },
    { key: "pixel", label: "Pixel size", type: "range", min: 1, max: 8, step: 1, default: 2 },
    { key: "dark", label: "Dark", type: "color", default: "#1d2b2a" },
    { key: "light", label: "Light", type: "color", default: "#d9e8c4" },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
float bayer4(vec2 p) {
  vec2 a = mod(p, 2.0);
  vec2 b = mod(floor(p / 2.0), 2.0);
  float v1 = a.x * 2.0 + a.y * 3.0 - 4.0 * a.x * a.y;
  float v2 = b.x * 2.0 + b.y * 3.0 - 4.0 * b.x * b.y;
  return (v1 * 4.0 + v2 + 0.5) / 16.0;
}
vec4 apply(vec2 uv) {
  vec2 px = floor(uv * u_resolution / max(u_pixel, 1.0));
  vec2 quv = (px + 0.5) * max(u_pixel, 1.0) / u_resolution;
  vec4 src = srcAt(quv);
  float lv = max(u_levels, 2.0) - 1.0;
  float l = luma(src.rgb);
  float q = floor(l * lv + bayer4(px)) / lv;
  vec3 col = mix(u_dark, u_light, clamp(q, 0.0, 1.0));
  return vec4(mix(srcAt(uv).rgb, col, u_intensity), src.a);
}
`,
};
