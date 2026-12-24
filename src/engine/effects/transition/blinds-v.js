export default {
  id: "blinds-v",
  name: "Blinds Vertical",
  category: "transition",
  group: "Wipe",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float f = fract(uv.x * 10.0);
  float t = sweep(easeInOut(u_progress), f, 0.12);
  return mix(fromAt(uv), toAt(uv), t);
}
`,
};
