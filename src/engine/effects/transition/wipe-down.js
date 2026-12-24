export default {
  id: "wipe-down",
  name: "Wipe Down",
  category: "transition",
  group: "Wipe",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
// A soft edge travels down, revealing the incoming clip behind it.
const vec2 DIR = vec2(0.0, -1.0);
vec4 apply(vec2 uv) {
  float v = 0.5 + dot(uv - 0.5, DIR);
  float t = sweep(easeInOut(u_progress), v, 0.06);
  return mix(fromAt(uv), toAt(uv), t);
}
`,
};
