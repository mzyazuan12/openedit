export default {
  id: "zoom-in",
  name: "Zoom In",
  category: "transition",
  group: "Motion",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float p = u_progress;
  vec2 d = uv - 0.5;
  vec4 a = fromAt(0.5 + d / (1.0 + 1.6 * p * p));
  vec4 b = toAt(0.5 + d / (1.0 + 0.7 * (1.0 - p) * (1.0 - p)));
  return mix(a, b, smoothstep(0.3, 0.7, p));
}
`,
};
