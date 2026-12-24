export default {
  id: "mix",
  name: "Mix",
  category: "transition",
  group: "Basic",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  return mix(fromAt(uv), toAt(uv), u_progress);
}
`,
};
