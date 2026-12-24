export default {
  id: "heart",
  name: "Heart",
  category: "transition",
  group: "Shape",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float e = easeInOut(u_progress);
  float R = 0.5 * length(vec2(aspectRatio(), 1.0));
  float s = max(spow(e, 3.0) * R / 0.4, 1e-5);
  float sd = sdHeart(centered(uv) / s) * s;
  float w = 0.012;
  float t = 1.0 - smoothstep(-w, 0.0, sd);
  vec4 c = mix(fromAt(uv), toAt(uv), t);
  float rim = (1.0 - smoothstep(0.0, w * 1.5, abs(sd + w * 0.5))) * bump(u_progress);
  return vec4(mix(c.rgb, vec3(1.0, 0.86, 0.9), rim * 0.8), c.a);
}
`,
};
