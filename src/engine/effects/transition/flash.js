export default {
  id: "flash",
  name: "Flash",
  category: "transition",
  group: "Light",
  params: [],
  preview: { progress: 0.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float p = u_progress;
  vec4 c = mix(fromAt(uv), toAt(uv), smoothstep(0.42, 0.58, p));
  float f = spow(bump(p), 3.0);
  return vec4(mix(c.rgb, vec3(1.0), f), c.a);
}
`,
};
