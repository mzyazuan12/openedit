export default {
  id: "wind",
  name: "Wind",
  category: "transition",
  group: "Stylized",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float p = u_progress;
  float r = hash12(vec2(floor(uv.y * u_resolution.y / 3.0), 3.0));
  float v = uv.x * 0.7 + r * 0.3;
  float t = sweep(p, v, 0.12);
  float s = sweep(p, v, 0.45);
  vec4 f = fromAt(vec2(uv.x - 0.12 * s * s, uv.y));
  f.rgb = mix(f.rgb, vec3(1.0), 0.25 * s * (1.0 - t));
  return mix(f, toAt(uv), t);
}
`,
};
