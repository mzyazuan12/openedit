export default {
  id: "posterize",
  name: "Posterize",
  category: "video",
  group: "Stylize",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 100, scale: 0.01 },
    { key: "levels", label: "Levels", type: "range", min: 2, max: 16, step: 1, default: 5 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  float n = max(u_levels, 2.0) - 1.0;
  vec3 c = floor(src.rgb * n + 0.5) / n;
  return vec4(mix(src.rgb, c, u_intensity), src.a);
}
`,
};
