export default {
  id: "mosaic",
  name: "Mosaic",
  category: "video",
  group: "Basic",
  params: [
    { key: "intensity", label: "Tile size", type: "range", min: 0, max: 100, step: 1, default: 40, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
// Hexagonal tiles with grout lines.
vec4 apply(vec2 uv) {
  float s = mix(0.008, 0.07, u_intensity);
  vec2 p = centered(uv) / s;
  vec2 r = vec2(1.0, 1.7320508);
  vec2 h = r * 0.5;
  vec2 a = mod(p, r) - h;
  vec2 b = mod(p - h, r) - h;
  vec2 g = dot(a, a) < dot(b, b) ? a : b;
  vec4 c = srcAt(uncentered((p - g) * s));
  vec2 ag = abs(g);
  float hd = max(dot(ag, vec2(0.5, 0.8660254)), ag.x);
  float grout = smoothstep(0.43, 0.5, hd);
  return vec4(c.rgb * (1.0 - 0.55 * grout) + 0.04 * (1.0 - grout), c.a);
}
`,
};
