export default {
  id: "swirl",
  name: "Swirl",
  category: "video",
  group: "Motion",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 50, scale: 0.01 },
    { key: "speed", label: "Speed", type: "range", min: 0, max: 100, step: 1, default: 20, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec2 p = centered(uv);
  float d = length(p);
  float wob = 1.0 + 0.25 * sin(u_time * (0.5 + u_speed * 4.0));
  float ang = u_intensity * 5.0 * wob * spow(max(0.0, 1.0 - d / 0.85), 2.0);
  return srcAt(uncentered(rot2(ang) * p));
}
`,
};
