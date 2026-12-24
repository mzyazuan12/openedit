export default {
  id: "page-curl",
  name: "Page Curl",
  category: "transition",
  group: "Motion",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
// The outgoing page lifts from the bottom-right corner and folds back over itself.
vec4 apply(vec2 uv) {
  float e = easeInOut(u_progress);
  vec2 dir = normalize(vec2(1.0, -0.45));
  vec2 pc = centered(uv);
  float x = dot(pc, dir);
  float m = 0.5 * (aspectRatio() * abs(dir.x) + abs(dir.y));
  float fw = 0.2;
  float L = mix(m + 0.02, -m - fw - 0.02, e);
  if (x > L) {
    vec4 t = toAt(uv);
    float sh = (1.0 - smoothstep(0.0, fw, x - L)) * 0.5;
    return vec4(t.rgb * (1.0 - sh), t.a);
  }
  float back = L - x;
  float reflected = L + back;
  if (back < fw && reflected <= m) {
    vec2 q = uncentered(pc + dir * 2.0 * back);
    vec4 f = fromAt(q);
    float shade = 0.75 + 0.25 * sin(back / fw * PI * 0.5 + 0.4);
    vec3 paper = mix(f.rgb, vec3(0.93, 0.92, 0.9), 0.65) * shade;
    return vec4(paper, 1.0);
  }
  vec4 f = fromAt(uv);
  float sh = (1.0 - smoothstep(0.0, 0.06, back - min(fw, m - L))) * 0.25 * step(L, m);
  return vec4(f.rgb * (1.0 - sh), f.a);
}
`,
};
