export default {
  id: "snow",
  name: "Snow",
  category: "video",
  group: "Weather",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 70, scale: 0.01 },
    { key: "speed", label: "Speed", type: "range", min: 0, max: 100, step: 1, default: 40, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  vec3 col = mix(src.rgb, src.rgb * vec3(0.92, 0.96, 1.05) + 0.04, u_intensity * 0.6);
  float flakes = 0.0;
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float scale = 6.0 + fi * 5.0;
    float fall = u_time * (0.05 + u_speed * 0.35) * (1.0 + fi * 0.3);
    vec2 p = uv * vec2(aspectRatio(), 1.0) * scale + vec2(sin(u_time * 0.6 + fi) * 0.6, fall * scale);
    vec2 cell = floor(p);
    vec2 f = fract(p);
    float h = hash12(cell + fi * 17.0);
    if (h > 0.35) {
      vec2 c = 0.2 + 0.6 * hash22(cell + fi * 3.0);
      c.x += sin(u_time * 1.5 + h * 30.0) * 0.12;
      float r = (0.06 + 0.1 * hash12(cell * 2.3)) * (1.4 - fi * 0.2);
      flakes += (1.0 - smoothstep(r * 0.4, r, length(f - c))) * (1.0 - fi * 0.15);
    }
  }
  col = mix(col, vec3(1.0), clamp(flakes * u_intensity, 0.0, 1.0));
  return vec4(col, src.a);
}
`,
};
