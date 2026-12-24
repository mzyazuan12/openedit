export default {
  id: "bw-flash",
  name: "B&W Flash",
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
  float rate = 0.5 + u_speed * 4.0;
  float ph = fract(u_time * rate);
  float bw = step(0.5, ph);
  vec3 g = vec3(luma(c.rgb));
  g = clamp((g - 0.5) * 1.3 + 0.5, 0.0, 1.0);
  vec3 col = mix(c.rgb, g, bw * u_intensity);
  float flash = exp(-mod(ph, 0.5) * 18.0);
  return vec4(mix(col, vec3(1.0), flash * 0.8 * u_intensity), c.a);
}
`,
};
