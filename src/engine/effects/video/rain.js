export default {
  id: "rain",
  name: "Rain",
  category: "video",
  group: "Weather",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 70, scale: 0.01 },
    { key: "speed", label: "Speed", type: "range", min: 0, max: 100, step: 1, default: 60, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float k = u_intensity;
  vec2 ripple = vec2((vnoise(uv * 40.0 + u_time * 3.0) - 0.5) * 0.004 * k, 0.0);
  vec4 src = srcAt(uv + ripple);
  vec3 col = mix(src.rgb, src.rgb * vec3(0.82, 0.88, 0.98), k * 0.7);
  float streaks = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    vec2 p = uv * vec2(aspectRatio(), 1.0);
    p.x += p.y * 0.18;
    float cols = 70.0 + fi * 50.0;
    float x = p.x * cols;
    float colId = floor(x);
    float h = hash12(vec2(colId, fi));
    float fall = u_time * (1.5 + u_speed * 4.0) * (0.8 + 0.4 * h) * (1.0 + fi * 0.25);
    float y = p.y * (2.0 + fi) + fall + h * 10.0;
    float seg = fract(y);
    float drop = smoothstep(0.0, 0.05, seg) * (1.0 - smoothstep(0.05, 0.35 - fi * 0.08, seg));
    float w = 1.0 - smoothstep(0.0, 0.18, abs(fract(x) - 0.5));
    streaks += drop * w * step(0.35, h) * (0.8 - fi * 0.2);
  }
  col = mix(col, vec3(0.88, 0.92, 1.0), clamp(streaks * 0.9 * k, 0.0, 1.0));
  return vec4(col, src.a);
}
`,
};
