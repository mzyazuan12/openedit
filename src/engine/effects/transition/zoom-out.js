export default {
  id: "zoom-out",
  name: "Zoom Out",
  category: "transition",
  group: "Motion",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
// The outgoing clip shrinks away while the incoming one settles behind it.
vec4 apply(vec2 uv) {
  float p = u_progress;
  float e = easeInOut(p);
  vec2 d = uv - 0.5;
  vec4 b = toAt(0.5 + d / (1.0 + 0.5 * (1.0 - e)));
  float s = 1.0 - 0.6 * e;
  vec2 q = 0.5 + d / s;
  float m = smoothstep(0.15, 0.85, p);
  if (inBounds(q) > 0.5) return mix(fromAt(q), b, m);
  vec2 o = abs(q - 0.5) - 0.5;
  float shadow = (1.0 - smoothstep(0.0, 0.06, max(o.x, o.y))) * 0.5 * bump(p);
  return vec4(b.rgb * (1.0 - shadow), b.a);
}
`,
};
