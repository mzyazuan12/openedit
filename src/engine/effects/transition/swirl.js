export default {
  id: "swirl",
  name: "Swirl",
  category: "transition",
  group: "Distort",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float p = u_progress;
  vec2 pc = centered(uv);
  float d = length(pc);
  float ang = bump(p) * 6.0 * spow(max(0.0, 1.0 - d / 0.9), 2.0);
  vec2 q = uncentered(rot2(ang) * pc);
  return mix(fromAt(q), toAt(q), smoothstep(0.3, 0.7, p));
}
`,
};
