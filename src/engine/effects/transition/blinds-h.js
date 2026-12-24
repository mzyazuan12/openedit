export default {
  id: "blinds-h",
  name: "Blinds Horizontal",
  category: "transition",
  group: "Wipe",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float f = fract((1.0 - uv.y) * 8.0);
  float t = sweep(easeInOut(u_progress), f, 0.12);
  return mix(fromAt(uv), toAt(uv), t);
}
`,
};
