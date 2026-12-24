export default {
  id: "spin",
  name: "Spin",
  category: "transition",
  group: "Motion",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float p = u_progress;
  float e = easeInOut(p);
  float z = 1.0 + 1.6 * bump(p);
  vec2 q = centered(uv) / z;
  vec4 a = fromAt(mirrorUV(uncentered(rot2(e * PI) * q)));
  vec4 b = toAt(mirrorUV(uncentered(rot2((e - 1.0) * PI) * q)));
  return mix(a, b, smoothstep(0.35, 0.65, p));
}
`,
};
