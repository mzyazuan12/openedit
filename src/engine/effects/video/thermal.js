export default {
  id: "thermal",
  name: "Thermal",
  category: "video",
  group: "Color",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 100, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec3 heat(float t) {
  t = clamp(t, 0.0, 1.0);
  vec3 c0 = vec3(0.02, 0.0, 0.12);
  vec3 c1 = vec3(0.25, 0.0, 0.6);
  vec3 c2 = vec3(0.85, 0.05, 0.45);
  vec3 c3 = vec3(1.0, 0.45, 0.0);
  vec3 c4 = vec3(1.0, 0.9, 0.2);
  vec3 c5 = vec3(1.0, 1.0, 0.95);
  if (t < 0.2) return mix(c0, c1, t / 0.2);
  if (t < 0.45) return mix(c1, c2, (t - 0.2) / 0.25);
  if (t < 0.7) return mix(c2, c3, (t - 0.45) / 0.25);
  if (t < 0.9) return mix(c3, c4, (t - 0.7) / 0.2);
  return mix(c4, c5, (t - 0.9) / 0.1);
}
vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  vec2 t = texel() * 2.0;
  float l = (luma(src.rgb) * 2.0 + luma(srcAt(uv + t).rgb) + luma(srcAt(uv - t).rgb)) / 4.0;
  return vec4(mix(src.rgb, heat(l), u_intensity), src.a);
}
`,
};
