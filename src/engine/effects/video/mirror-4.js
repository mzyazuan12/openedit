export default {
  id: "mirror-4",
  name: "Mirror 4-Way",
  category: "video",
  group: "Split",
  params: [],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  return srcAt(1.0 - abs(2.0 * uv - 1.0));
}
`,
};
