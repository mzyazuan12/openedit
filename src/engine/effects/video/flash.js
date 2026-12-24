export default {
  id: "flash",
  name: "Flash",
  category: "video",
  group: "Light",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 80, scale: 0.01 },
    { key: "speed", label: "Speed", type: "range", min: 0, max: 100, step: 1, default: 30, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec4 c = srcAt(uv);
  float rate = 0.3 + u_speed * 3.0;
  float f = spow(1.0 - fract(u_time * rate), 6.0);
  vec3 col = mix(c.rgb, vec3(1.0), f * u_intensity);
  return vec4(col + c.rgb * f * 0.3 * u_intensity, c.a);
}
`,
};
