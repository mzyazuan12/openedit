export default {
  id: "dissolve",
  name: "Dissolve",
  category: "transition",
  group: "Basic",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float n = hash12(floor(uv * u_resolution / 2.0));
  float t = smoothstep(n - 0.08, n + 0.08, u_progress * 1.16 - 0.08);
  return mix(fromAt(uv), toAt(uv), t);
}
`,
};
