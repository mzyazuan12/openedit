export default {
  id: "squeeze",
  name: "Squeeze",
  category: "transition",
  group: "Motion",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float e = easeInOut(u_progress);
  float w = 1.0 - e;
  vec2 d = uv - 0.5;
  if (w > 0.0 && abs(d.x) <= 0.5 * w) {
    vec4 f = fromAt(vec2(0.5 + d.x / w, uv.y));
    return vec4(f.rgb * (1.0 - 0.3 * e), f.a);
  }
  return toAt(0.5 + d / (1.0 + 0.12 * (1.0 - e)));
}
`,
};
