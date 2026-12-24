export default {
  id: "pixelate",
  name: "Pixelate",
  category: "video",
  group: "Basic",
  params: [
    { key: "intensity", label: "Cell size", type: "range", min: 0, max: 100, step: 1, default: 40, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float cell = max(1.0, floor(u_intensity * max(u_resolution.y, 1.0) / 12.0));
  if (cell < 2.0) return srcAt(uv);
  vec2 c = vec2(cell) / u_resolution;
  return srcAt((floor(uv / c) + 0.5) * c);
}
`,
};
