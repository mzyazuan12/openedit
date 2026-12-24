export default {
  id: "radial-blur",
  name: "Radial Blur",
  category: "video",
  group: "Basic",
  params: [
    { key: "intensity", label: "Amount", type: "range", min: 0, max: 100, step: 1, default: 50, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
// Rotational blur around the centre.
vec4 apply(vec2 uv) {
  float a = u_intensity * 0.18;
  vec2 p = centered(uv);
  vec4 acc = vec4(0.0);
  float jitter = hash12(uv * u_resolution) / 20.0;
  for (int i = 0; i < 20; i++) {
    float t = (float(i) / 20.0 + jitter - 0.5) * a;
    acc += srcAt(uncentered(rot2(t) * p));
  }
  return acc / 20.0;
}
`,
};
