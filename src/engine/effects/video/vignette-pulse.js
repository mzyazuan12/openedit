export default {
  id: "vignette-pulse",
  name: "Vignette Pulse",
  category: "video",
  group: "Light",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 70, scale: 0.01 },
    { key: "speed", label: "Speed", type: "range", min: 0, max: 100, step: 1, default: 40, scale: 0.01 },
    { key: "color", label: "Color", type: "color", default: "#000000" },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec4 c = srcAt(uv);
  float beat = 0.5 + 0.5 * sin(u_time * (1.0 + u_speed * 10.0));
  float v = length(centered(uv)) / (0.5 * length(vec2(aspectRatio(), 1.0)));
  float inner = mix(0.75, 0.3, beat);
  float m = smoothstep(inner, inner + 0.6, v) * u_intensity;
  return vec4(mix(c.rgb, u_color, m), c.a);
}
`,
};
