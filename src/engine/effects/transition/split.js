export default {
  id: "split",
  name: "Split",
  category: "transition",
  group: "Motion",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
// The outgoing clip splits down the middle and both halves slide away.
vec4 apply(vec2 uv) {
  float e = easeInOut(u_progress);
  float h = 0.5 * e;
  if (uv.x <= 0.5 - h) return fromAt(vec2(uv.x + h, uv.y));
  if (uv.x >= 0.5 + h) return fromAt(vec2(uv.x - h, uv.y));
  vec4 t = toAt(0.5 + (uv - 0.5) / (1.0 + 0.15 * (1.0 - e)));
  float sh = (1.0 - smoothstep(0.0, 0.05, h - abs(uv.x - 0.5))) * 0.45 * bump(u_progress);
  return vec4(t.rgb * (1.0 - sh), t.a);
}
`,
};
