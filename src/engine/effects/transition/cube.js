export default {
  id: "cube",
  name: "Cube",
  category: "transition",
  group: "Motion",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
// Two faces of a box turning left (flat approximation with perspective squeeze).
vec4 apply(vec2 uv) {
  float e = easeInOut(u_progress);
  float edge = 1.0 - e;
  float persp = 0.22 * bump(e);
  vec4 bg = vec4(0.0, 0.0, 0.0, 1.0);
  if (uv.x < edge) {
    float x = uv.x / edge;
    float s = 1.0 - persp * (1.0 - x);
    vec2 q = vec2(x, 0.5 + (uv.y - 0.5) / s);
    if (q.y < 0.0 || q.y > 1.0) return bg;
    vec4 c = fromAt(q);
    return vec4(c.rgb * (1.0 - 0.5 * e), c.a);
  }
  float x = (uv.x - edge) / max(e, 1e-5);
  float s = 1.0 - persp * x;
  vec2 q = vec2(x, 0.5 + (uv.y - 0.5) / s);
  if (q.y < 0.0 || q.y > 1.0) return bg;
  vec4 c = toAt(q);
  return vec4(c.rgb * (1.0 - 0.5 * (1.0 - e)), c.a);
}
`,
};
