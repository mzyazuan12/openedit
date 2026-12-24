export default {
  id: "invert",
  name: "Invert",
  category: "video",
  group: "Stylize",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 100, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec4 c = srcAt(uv);
  return vec4(mix(c.rgb, 1.0 - c.rgb, u_intensity), c.a);
}
`,
};
