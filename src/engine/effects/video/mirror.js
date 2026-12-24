export default {
  id: "mirror",
  name: "Mirror",
  category: "video",
  group: "Split",
  params: [
    { key: "mode", label: "Mirror", type: "select", options: ["Left to right", "Right to left", "Top to bottom", "Bottom to top"], default: "Left to right" },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec2 q = uv;
  if (u_mode < 0.5) q.x = uv.x < 0.5 ? uv.x : 1.0 - uv.x;
  else if (u_mode < 1.5) q.x = uv.x > 0.5 ? uv.x : 1.0 - uv.x;
  else if (u_mode < 2.5) q.y = uv.y > 0.5 ? uv.y : 1.0 - uv.y;
  else q.y = uv.y < 0.5 ? uv.y : 1.0 - uv.y;
  return srcAt(q);
}
`,
};
