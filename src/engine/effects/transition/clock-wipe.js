export default {
  id: "clock-wipe",
  name: "Clock Wipe",
  category: "transition",
  group: "Wipe",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec2 p = centered(uv);
  float a = atan(p.x, p.y) / TAU;
  float v = a < 0.0 ? a + 1.0 : a;
  float t = sweep(u_progress, v, 0.015);
  return mix(fromAt(uv), toAt(uv), t);
}
`,
};
