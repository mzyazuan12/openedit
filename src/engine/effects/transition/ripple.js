export default {
  id: "ripple",
  name: "Ripple",
  category: "transition",
  group: "Distort",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float p = u_progress;
  float amp = 0.035 * bump(p);
  vec2 pc = centered(uv);
  float d = length(pc);
  vec2 dirv = d > 1e-5 ? pc / d : vec2(0.0);
  vec2 off = dirv * sin(d * 42.0 - p * 26.0) * amp / vec2(aspectRatio(), 1.0);
  return mix(fromAt(uv + off), toAt(uv + off), smoothstep(0.25, 0.75, p));
}
`,
};
