export default {
  id: "blur",
  name: "Blur",
  category: "video",
  group: "Basic",
  params: [
    { key: "intensity", label: "Amount", type: "range", min: 0, max: 100, step: 1, default: 40, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float r = u_intensity * 0.06;
  if (r <= 0.0) return srcAt(uv);
  vec4 s = vec4(0.0);
  float wsum = 0.0;
  for (int i = 0; i < 40; i++) {
    float fi = float(i);
    float a = fi * 2.399963;
    float rad = sqrt((fi + 0.5) / 40.0);
    vec2 o = vec2(cos(a), sin(a)) * rad * r / vec2(aspectRatio(), 1.0);
    float w = exp(-rad * rad * 2.0);
    s += srcAt(uv + o) * w;
    wsum += w;
  }
  return s / wsum;
}
`,
};
