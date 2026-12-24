export default {
  id: "crt",
  name: "CRT",
  category: "video",
  group: "Retro",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 70, scale: 0.01 },
    { key: "curve", label: "Curvature", type: "range", min: 0, max: 100, step: 1, default: 50, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float k = u_intensity;
  vec2 p = uv * 2.0 - 1.0;
  p *= 1.0 + u_curve * 0.12 * (p.yx * p.yx);
  vec2 q = p * 0.5 + 0.5;
  if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return vec4(0.0, 0.0, 0.0, 1.0);
  vec2 t = texel();
  vec4 src = srcAt(q);
  vec3 col = src.rgb;
  vec3 glow = (srcAt(q + vec2(t.x * 2.0, 0.0)).rgb + srcAt(q - vec2(t.x * 2.0, 0.0)).rgb) * 0.5;
  col = max(col, glow * 0.85);
  float lines = max(u_resolution.y / 3.0, 120.0);
  float scan = 0.5 + 0.5 * cos(q.y * lines * TAU);
  col *= mix(1.0, 0.65 + 0.35 * scan, k);
  float m = mod(floor(uv.x * u_resolution.x), 3.0);
  vec3 mask = m < 0.5 ? vec3(1.0, 0.75, 0.75) : (m < 1.5 ? vec3(0.75, 1.0, 0.75) : vec3(0.75, 0.75, 1.0));
  col *= mix(vec3(1.0), mask, 0.6 * k);
  col *= 1.0 + 0.25 * k;
  col *= 1.0 - 0.03 * k * sin(u_time * 50.0);
  vec2 e = abs(p);
  float vig = smoothstep(1.0, 0.85, max(e.x, e.y));
  return vec4(clamp(col * mix(1.0, vig, k), 0.0, 1.0), src.a);
}
`,
};
