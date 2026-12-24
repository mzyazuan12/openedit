export default {
  id: "star",
  name: "Star",
  category: "transition",
  group: "Shape",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float e = easeInOut(u_progress);
  float R = 0.5 * length(vec2(aspectRatio(), 1.0));
  float s = max(spow(e, 2.5) * R / 0.3, 1e-5);
  vec2 p = rot2((1.0 - e) * 1.2) * centered(uv);
  float sd = sdStar(p / s, 1.0, 5.0, 0.5) * s;
  float w = 0.012;
  float t = 1.0 - smoothstep(-w, 0.0, sd);
  vec4 c = mix(fromAt(uv), toAt(uv), t);
  float rim = (1.0 - smoothstep(0.0, w * 1.5, abs(sd + w * 0.5))) * bump(u_progress);
  return vec4(mix(c.rgb, vec3(1.0, 0.95, 0.7), rim * 0.8), c.a);
}
`,
};
