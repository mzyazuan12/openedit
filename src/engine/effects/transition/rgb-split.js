export default {
  id: "rgb-split",
  name: "RGB Split",
  category: "transition",
  group: "Distort",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float p = u_progress;
  float k = bump(p);
  vec2 o = vec2(0.06 * k * k, 0.012 * k);
  float m = smoothstep(0.35, 0.65, p);
  vec4 r = mix(fromAt(uv + o), toAt(uv + o), m);
  vec4 g = mix(fromAt(uv), toAt(uv), m);
  vec4 b = mix(fromAt(uv - o), toAt(uv - o), m);
  return vec4(r.r, g.g, b.b, g.a);
}
`,
};
