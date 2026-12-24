export default {
  id: "duotone",
  name: "Duotone",
  category: "video",
  group: "Color",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 100, scale: 0.01 },
    { key: "dark", label: "Shadows", type: "color", default: "#1b1464" },
    { key: "light", label: "Highlights", type: "color", default: "#ff6b9d" },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  float l = smoothstep(0.02, 0.98, luma(src.rgb));
  vec3 col = mix(u_dark, u_light, l);
  return vec4(mix(src.rgb, col, u_intensity), src.a);
}
`,
};
