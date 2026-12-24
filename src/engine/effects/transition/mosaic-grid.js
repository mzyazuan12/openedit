export default {
  id: "mosaic-grid",
  name: "Mosaic Grid",
  category: "transition",
  group: "Stylized",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float p = u_progress;
  vec2 n = vec2(max(floor(8.0 * aspectRatio() + 0.5), 1.0), 8.0);
  vec2 cell = floor(uv * n);
  vec2 f = fract(uv * n);
  float te = easeInOut(sweep(p, hash12(cell + 7.0), 0.3));
  vec2 d = f - 0.5;
  float half_ = 0.5 * (1.0 - te);
  if (te < 1.0 && max(abs(d.x), abs(d.y)) <= half_) {
    vec4 c = fromAt((cell + 0.5 + d / (1.0 - te)) / n);
    return vec4(c.rgb * (1.0 - 0.35 * te), c.a);
  }
  return toAt(uv);
}
`,
};
