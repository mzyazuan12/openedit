export default {
  id: "slide-right",
  name: "Slide Right",
  category: "transition",
  group: "Slide",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
// The incoming clip slides in, moving right, over the outgoing one.
const vec2 DIR = vec2(1.0, 0.0);
vec4 apply(vec2 uv) {
  float e = easeInOut(u_progress);
  vec2 q = uv + DIR * (1.0 - e);
  if (inBounds(q) > 0.5) return toAt(q);
  float outside = max(max(-q.x, q.x - 1.0), max(-q.y, q.y - 1.0));
  float shadow = bump(u_progress) * 0.4 * (1.0 - smoothstep(0.0, 0.08, outside));
  vec4 f = fromAt(uv);
  return vec4(f.rgb * (1.0 - shadow), f.a);
}
`,
};
