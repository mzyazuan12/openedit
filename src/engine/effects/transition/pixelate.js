export default {
  id: "pixelate",
  name: "Pixelate",
  category: "transition",
  group: "Distort",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float p = u_progress;
  float cell = floor(bump(p) * max(u_resolution.y, 1.0) / 14.0);
  vec2 q = uv;
  if (cell >= 2.0) {
    vec2 c = vec2(cell) / u_resolution;
    q = (floor(uv / c) + 0.5) * c;
  }
  return mix(fromAt(q), toAt(q), smoothstep(0.4, 0.6, p));
}
`,
};
