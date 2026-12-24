export default {
  id: "wipe-diagonal",
  name: "Diagonal Wipe",
  category: "transition",
  group: "Wipe",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float v = (uv.x + (1.0 - uv.y)) * 0.5;
  float t = sweep(easeInOut(u_progress), v, 0.08);
  return mix(fromAt(uv), toAt(uv), t);
}
`,
};
