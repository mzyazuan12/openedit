export default {
  id: "burn",
  name: "Burn",
  category: "transition",
  group: "Stylized",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float p = u_progress;
  float n = fbm(uv * vec2(aspectRatio(), 1.0) * 3.0);
  float th = p * 1.5 - 0.3;
  float t = smoothstep(n - 0.015, n + 0.015, th);
  float edge = n - th;
  float on = step(0.0, edge);
  float glow = (1.0 - smoothstep(0.0, 0.07, edge)) * on;
  float charred = (1.0 - smoothstep(0.0, 0.18, edge)) * on;
  vec4 f = fromAt(uv);
  f.rgb = f.rgb * (1.0 - 0.85 * charred) + vec3(1.0, 0.45, 0.1) * glow * 1.3;
  return mix(f, toAt(uv), t);
}
`,
};
