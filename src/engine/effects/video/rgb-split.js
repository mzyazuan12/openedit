export default {
  id: "rgb-split",
  name: "RGB Split",
  category: "video",
  group: "Glitch",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 40, scale: 0.01 },
    { key: "angle", label: "Angle", type: "range", min: 0, max: 360, step: 1, default: 0 },
    { key: "speed", label: "Speed", type: "range", min: 0, max: 100, step: 1, default: 30, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float a = radians(u_angle) + sin(u_time * (0.5 + u_speed * 4.0)) * 0.3 * step(0.001, u_speed);
  vec2 o = vec2(cos(a), sin(a)) * 0.022 * u_intensity / vec2(aspectRatio(), 1.0);
  vec4 c = srcAt(uv);
  return vec4(srcAt(uv + o).r, c.g, srcAt(uv - o).b, c.a);
}
`,
};
