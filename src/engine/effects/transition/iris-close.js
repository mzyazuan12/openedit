export default {
  id: "iris-close",
  name: "Iris Close",
  category: "transition",
  group: "Shape",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
// The outgoing clip shrinks into a closing circle.
vec4 apply(vec2 uv) {
  float R = 0.5 * length(vec2(aspectRatio(), 1.0));
  float v = length(centered(uv)) / R;
  float keep = sweep(1.0 - easeInOut(u_progress), v, 0.05);
  return mix(toAt(uv), fromAt(uv), keep);
}
`,
};
