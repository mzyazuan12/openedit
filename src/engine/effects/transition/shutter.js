export default {
  id: "shutter",
  name: "Shutter",
  category: "transition",
  group: "Light",
  params: [],
  preview: { progress: 0.3 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float p = u_progress;
  float c = 1.0 - abs(2.0 * p - 1.0);
  c = c * c * (3.0 - 2.0 * c);
  vec4 base = p < 0.5 ? fromAt(uv) : toAt(uv);
  float d = abs(uv.y - 0.5);
  float open = 0.51 * (1.0 - c);
  float blade = smoothstep(open - 0.004, open + 0.004, d);
  float lip = (1.0 - smoothstep(0.0, 0.012, abs(d - open))) * c;
  vec3 col = mix(base.rgb, vec3(0.03), blade) + vec3(0.25) * lip;
  return vec4(col, mix(base.a, 1.0, blade));
}
`,
};
