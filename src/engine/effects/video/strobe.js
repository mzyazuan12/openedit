export default {
  id: "strobe",
  name: "Strobe",
  category: "video",
  group: "Glitch",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 80, scale: 0.01 },
    { key: "speed", label: "Speed", type: "range", min: 0, max: 100, step: 1, default: 50, scale: 0.01 },
    { key: "mode", label: "Mode", type: "select", options: ["Black", "White", "Invert"], default: "Black" },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec4 c = srcAt(uv);
  float rate = 2.0 + u_speed * 14.0;
  float off = step(0.5, fract(u_time * rate));
  vec3 alt = u_mode < 0.5 ? vec3(0.0) : (u_mode < 1.5 ? vec3(1.0) : 1.0 - c.rgb);
  return vec4(mix(c.rgb, alt, off * u_intensity), c.a);
}
`,
};
