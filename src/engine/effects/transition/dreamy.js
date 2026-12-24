export default {
  id: "dreamy",
  name: "Dreamy",
  category: "transition",
  group: "Stylized",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float p = u_progress;
  float k = bump(p);
  vec2 off = vec2(sin(uv.y * 18.0 + p * 10.0), cos(uv.x * 14.0 + p * 8.0)) * 0.015 * k;
  float m = smoothstep(0.3, 0.7, p);
  vec4 c = mix(fromAt(uv + off), toAt(uv + off), m);
  vec4 g = mix(fromAt(uv + off * 3.0), toAt(uv - off * 3.0), m);
  vec3 dream = max(c.rgb, g.rgb) * 1.08 + 0.06;
  return vec4(mix(c.rgb, dream, 0.6 * k), c.a);
}
`,
};
