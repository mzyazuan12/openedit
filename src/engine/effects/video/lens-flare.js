export default {
  id: "lens-flare",
  name: "Lens Flare",
  category: "video",
  group: "Light",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 70, scale: 0.01 },
    { key: "x", label: "Light X", type: "range", min: 0, max: 100, step: 1, default: 25, scale: 0.01 },
    { key: "y", label: "Light Y", type: "range", min: 0, max: 100, step: 1, default: 75, scale: 0.01 },
    { key: "speed", label: "Speed", type: "range", min: 0, max: 100, step: 1, default: 20, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec3 ghost(vec2 p, vec2 at, float r, vec3 tint) {
  float d = length(p - at);
  float disc = (1.0 - smoothstep(r * 0.7, r, d)) * 0.1;
  float ring = (1.0 - smoothstep(0.0, r * 0.12, abs(d - r * 0.9))) * 0.12;
  return tint * (disc + ring);
}
vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  float t = u_time * u_speed;
  vec2 L = vec2(u_x, u_y) + vec2(sin(t * 0.6), cos(t * 0.45)) * 0.04;
  vec2 p = centered(uv);
  vec2 l = centered(L);
  vec2 d = p - l;
  float r = length(d);
  vec3 f = vec3(1.0, 0.92, 0.75) * spow(max(0.0, 1.0 - r * 1.6), 5.0) * 1.6;
  f += vec3(1.0, 0.8, 0.6) * 0.025 / (r + 0.02);
  f += vec3(0.85, 0.85, 1.0) * exp(-abs(d.y) * 120.0) * exp(-abs(d.x) * 2.5) * 0.7;
  float rays = spow(0.5 + 0.5 * sin(atan(d.y, d.x) * 12.0 + t), 8.0) * exp(-r * 5.0) * 0.4;
  f += vec3(1.0, 0.9, 0.8) * rays;
  f += ghost(p, -l * 0.4, 0.06, vec3(0.4, 1.0, 0.6));
  f += ghost(p, -l * 0.8, 0.12, vec3(0.5, 0.6, 1.0));
  f += ghost(p, l * 0.3, 0.04, vec3(1.0, 0.6, 0.3));
  f += ghost(p, -l * 1.3, 0.2, vec3(1.0, 0.45, 0.8));
  vec3 col = 1.0 - (1.0 - src.rgb) * (1.0 - clamp(f * u_intensity, 0.0, 1.0));
  return vec4(col, src.a);
}
`,
};
