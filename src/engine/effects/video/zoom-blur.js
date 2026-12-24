export default {
  id: "zoom-blur",
  name: "Zoom Blur",
  category: "video",
  group: "Basic",
  params: [
    { key: "intensity", label: "Amount", type: "range", min: 0, max: 100, step: 1, default: 50, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float s = u_intensity * 0.22;
  vec4 acc = vec4(0.0);
  float jitter = hash12(uv * u_resolution) / 20.0;
  for (int i = 0; i < 20; i++) {
    float k = 1.0 - s * (float(i) / 20.0 + jitter);
    acc += srcAt(0.5 + (uv - 0.5) * k);
  }
  return acc / 20.0;
}
`,
};
