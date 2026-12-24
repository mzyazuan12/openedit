export default {
  id: "glitch",
  name: "Glitch",
  category: "transition",
  group: "Distort",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float p = u_progress;
  float k = bump(p);
  float tick = floor(p * 14.0);
  float row = floor(uv.y * 28.0);
  float on = step(0.5, hash12(vec2(row * 1.3, tick + 7.0)));
  float shift = (hash12(vec2(row, tick)) - 0.5) * 0.3 * k * on;
  vec2 q = vec2(uv.x + shift, uv.y);
  float sw = step(hash12(vec2(floor(uv.y * 9.0), floor(uv.x * 6.0))), (p - 0.25) / 0.5);
  float ca = 0.025 * k;
  vec4 fa = fromAt(q);
  vec4 ta = toAt(q);
  vec4 A = vec4(fromAt(q + vec2(ca, 0.0)).r, fa.g, fromAt(q - vec2(ca, 0.0)).b, fa.a);
  vec4 B = vec4(toAt(q + vec2(ca, 0.0)).r, ta.g, toAt(q - vec2(ca, 0.0)).b, ta.a);
  return mix(A, B, sw);
}
`,
};
