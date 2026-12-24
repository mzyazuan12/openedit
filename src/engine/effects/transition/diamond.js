export default {
  id: "diamond",
  name: "Diamond",
  category: "transition",
  group: "Shape",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec2 p = abs(centered(uv));
  float v = (p.x + p.y) / (0.5 * aspectRatio() + 0.5);
  float t = sweep(easeInOut(u_progress), v, 0.05);
  return mix(fromAt(uv), toAt(uv), t);
}
`,
};
