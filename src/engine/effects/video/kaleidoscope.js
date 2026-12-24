export default {
  id: "kaleidoscope",
  name: "Kaleidoscope",
  category: "video",
  group: "Split",
  params: [
    { key: "segments", label: "Segments", type: "range", min: 3, max: 16, step: 1, default: 6 },
    { key: "speed", label: "Speed", type: "range", min: 0, max: 100, step: 1, default: 20, scale: 0.01 },
    { key: "intensity", label: "Zoom", type: "range", min: 0, max: 100, step: 1, default: 100, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec2 p = centered(uv);
  float r = length(p);
  float a = atan(p.y, p.x) + u_time * u_speed * 0.6;
  float seg = TAU / floor(max(u_segments, 2.0) + 0.5);
  a = mod(a, seg);
  a = abs(a - seg * 0.5);
  vec2 q = vec2(cos(a), sin(a)) * r * (0.6 + 0.8 * (1.0 - u_intensity * 0.5));
  return srcAt(mirrorUV(uncentered(q) + vec2(0.08 * sin(u_time * u_speed), 0.0)));
}
`,
};
