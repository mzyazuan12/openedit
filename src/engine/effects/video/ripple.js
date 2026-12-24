export default {
  id: "ripple",
  name: "Ripple",
  category: "video",
  group: "Motion",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 40, scale: 0.01 },
    { key: "speed", label: "Speed", type: "range", min: 0, max: 100, step: 1, default: 50, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec2 p = centered(uv);
  float d = length(p);
  vec2 n = d > 1e-5 ? p / d : vec2(0.0);
  float t = u_time * (1.0 + u_speed * 8.0);
  float w = sin(d * 45.0 - t * 2.0) * exp(-d * 1.5);
  vec2 q = uv + n * w * 0.02 * u_intensity / vec2(aspectRatio(), 1.0);
  vec4 c = srcAt(mirrorUV(q));
  return vec4(c.rgb * (1.0 + w * 0.12 * u_intensity), c.a);
}
`,
};
