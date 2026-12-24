export default {
  id: "split-4",
  name: "Split 4",
  category: "video",
  group: "Split",
  params: [
    { key: "border", label: "Border", type: "range", min: 0, max: 10, step: 1, default: 2 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
float dividerAt(vec2 uv) {
  vec2 px = uv * u_resolution;
  float w = max(1.0, u_resolution.y / 270.0) * u_border;
  float d = 1e9;
  for (int i = 1; i < 2; i++) d = min(d, abs(px.x - u_resolution.x * float(i) / 2.0));
  for (int i = 1; i < 2; i++) d = min(d, abs(px.y - u_resolution.y * float(i) / 2.0));
  return 1.0 - smoothstep(w * 0.5, w * 0.5 + 1.0, d);
}
vec4 apply(vec2 uv) {
  vec4 c = srcAt(fract(uv * 2.0));
  return vec4(mix(c.rgb, vec3(0.0), dividerAt(uv)), c.a);
}
`,
};
