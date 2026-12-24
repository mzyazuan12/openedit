export default {
  id: "wave",
  name: "Wave",
  category: "video",
  group: "Motion",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 40, scale: 0.01 },
    { key: "speed", label: "Speed", type: "range", min: 0, max: 100, step: 1, default: 50, scale: 0.01 },
    { key: "frequency", label: "Frequency", type: "range", min: 1, max: 100, step: 1, default: 30 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float t = u_time * (0.5 + u_speed * 5.0);
  float f = 2.0 + u_frequency * 0.4;
  vec2 q = uv;
  q.x += sin(uv.y * f + t) * 0.025 * u_intensity;
  q.y += cos(uv.x * f * 0.7 + t * 1.3) * 0.012 * u_intensity;
  return srcAt(mirrorUV(q));
}
`,
};
