export default {
  id: "cross-zoom",
  name: "Cross Zoom",
  category: "transition",
  group: "Motion",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float p = u_progress;
  float s = bump(p) * 0.4;
  vec4 a = vec4(0.0);
  vec4 b = vec4(0.0);
  for (int i = 0; i < 14; i++) {
    float k = 1.0 - s * float(i) / 13.0;
    vec2 q = 0.5 + (uv - 0.5) * k;
    a += fromAt(q);
    b += toAt(q);
  }
  vec4 c = mix(a / 14.0, b / 14.0, smoothstep(0.4, 0.6, p));
  return vec4(c.rgb + vec3(0.3) * spow(bump(p), 4.0), c.a);
}
`,
};
