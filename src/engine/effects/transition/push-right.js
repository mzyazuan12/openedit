export default {
  id: "push-right",
  name: "Push Right",
  category: "transition",
  group: "Push",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
// Both clips move right: the incoming one pushes the outgoing one out.
const vec2 DIR = vec2(1.0, 0.0);
vec4 apply(vec2 uv) {
  float e = easeInOut(u_progress);
  vec2 qt = uv + DIR * (1.0 - e);
  if (inBounds(qt) > 0.5) return toAt(qt);
  return fromAt(uv - DIR * e);
}
`,
};
