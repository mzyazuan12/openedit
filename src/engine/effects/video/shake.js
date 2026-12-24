export default {
  id: "shake",
  name: "Shake",
  category: "video",
  group: "Motion",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 50, scale: 0.01 },
    { key: "speed", label: "Speed", type: "range", min: 0, max: 100, step: 1, default: 50, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float t = u_time * (4.0 + u_speed * 22.0);
  vec2 off = (vec2(vnoise(vec2(t, 1.3)), vnoise(vec2(4.7, t))) - 0.5) * 0.09 * u_intensity;
  float ang = (vnoise(vec2(t * 0.8, 9.1)) - 0.5) * 0.08 * u_intensity;
  float z = 1.0 + 0.1 * u_intensity;
  vec2 p = rot2(ang) * centered(uv) / z;
  return srcAt(mirrorUV(uncentered(p) + off));
}
`,
};
