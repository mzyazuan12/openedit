export default {
  id: "color-cycle",
  name: "Color Cycle",
  category: "video",
  group: "Glitch",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 100, scale: 0.01 },
    { key: "speed", label: "Speed", type: "range", min: 0, max: 100, step: 1, default: 40, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec4 c = srcAt(uv);
  float a = u_time * (0.2 + u_speed * 2.0) * TAU + uv.x * 0.6 * u_intensity;
  vec3 col = clamp(hueRotate(c.rgb, a), 0.0, 1.0);
  col = saturateColor(col, 1.0 + 0.3 * u_intensity);
  return vec4(mix(c.rgb, clamp(col, 0.0, 1.0), u_intensity), c.a);
}
`,
};
