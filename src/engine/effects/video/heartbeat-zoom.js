export default {
  id: "heartbeat-zoom",
  name: "Heartbeat",
  category: "video",
  group: "Motion",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 50, scale: 0.01 },
    { key: "bpm", label: "Beats per minute", type: "range", min: 40, max: 180, step: 1, default: 80 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float f = fract(u_time * u_bpm / 60.0);
  float lub = exp(-f * 14.0);
  float dub = step(0.2, f) * exp(-(f - 0.2) * 14.0) * 0.7;
  float pulse = lub + dub;
  float z = 1.0 + 0.12 * u_intensity * pulse;
  vec4 c = srcAt(0.5 + (uv - 0.5) / z);
  float v = smoothstep(0.35, 0.95, length(centered(uv)));
  c.rgb = mix(c.rgb, c.rgb * vec3(1.0, 0.55, 0.55), v * pulse * u_intensity * 0.8);
  return c;
}
`,
};
