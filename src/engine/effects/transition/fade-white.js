export default {
  id: "fade-white",
  name: "Fade Through White",
  category: "transition",
  group: "Basic",
  params: [],
  preview: { progress: 0.3 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec4 k = vec4(vec3(1.0), 1.0);
  float p = u_progress;
  if (p < 0.5) return mix(fromAt(uv), k, smoothstep(0.0, 1.0, p * 2.0));
  return mix(k, toAt(uv), smoothstep(0.0, 1.0, p * 2.0 - 1.0));
}
`,
};
