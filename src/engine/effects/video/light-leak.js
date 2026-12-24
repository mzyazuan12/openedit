export default {
  id: "light-leak",
  name: "Light Leak",
  category: "video",
  group: "Light",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 75, scale: 0.01 },
    { key: "speed", label: "Speed", type: "range", min: 0, max: 100, step: 1, default: 40, scale: 0.01 },
    { key: "color", label: "Color", type: "color", default: "#ff7a2e" },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  float t = u_time * (0.05 + u_speed * 0.5);
  vec2 p = centered(uv);
  float a = aspectRatio();
  vec2 c1 = vec2(-0.5 * a - 0.1 + 0.25 * sin(t * 1.3), 0.25 + 0.2 * sin(t * 0.7));
  vec2 c2 = vec2(0.5 * a + 0.05 + 0.2 * cos(t * 0.9), -0.3 + 0.25 * cos(t * 1.1));
  float n = fbm(p * 1.5 + vec2(t * 0.6, -t * 0.4));
  float l1 = spow(max(0.0, 1.0 - length((p - c1) * vec2(0.7, 1.0)) / 0.9), 2.0) * (0.6 + 0.8 * n);
  float l2 = spow(max(0.0, 1.0 - length((p - c2) * vec2(0.8, 1.0)) / 0.7), 2.0) * (0.5 + 0.8 * n);
  vec3 leak = (u_color * l1 * 1.4 + vec3(1.0, 0.25, 0.45) * l2 * 1.1 + vec3(1.0, 0.85, 0.5) * spow(l1, 3.0)) * 1.8;
  vec3 col = 1.0 - (1.0 - src.rgb) * (1.0 - clamp(leak * u_intensity, 0.0, 1.0));
  return vec4(col, src.a);
}
`,
};
