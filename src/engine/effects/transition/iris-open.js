export default {
  id: "iris-open",
  name: "Iris Open",
  category: "transition",
  group: "Shape",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float R = 0.5 * length(vec2(aspectRatio(), 1.0));
  float v = length(centered(uv)) / R;
  float t = sweep(easeInOut(u_progress), v, 0.05);
  return mix(fromAt(uv), toAt(uv), t);
}
`,
};
