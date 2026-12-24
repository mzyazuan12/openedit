export default {
  id: "film-roll",
  name: "Film Roll",
  category: "transition",
  group: "Stylized",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 filmAt(vec2 uv, float y, float gap) {
  float fy = uv.y - y;
  if (fy >= 0.0 && fy <= 1.0) return fromAt(vec2(uv.x, fy));
  float ty = fy + 1.0 + gap;
  if (ty >= 0.0 && ty <= 1.0) return toAt(vec2(uv.x, ty));
  // Film base between frames, with sprocket holes along both edges.
  float gy = (fy + gap) / gap;
  vec2 cell = vec2(fract(uv.x * 14.0) - 0.5, gy - 0.5);
  float hole = 1.0 - smoothstep(-0.02, 0.02, sdRoundBox(cell * vec2(1.0, 0.5), vec2(0.22, 0.12), 0.06));
  return vec4(mix(vec3(0.06, 0.05, 0.04), vec3(0.85), hole), 1.0);
}

vec4 apply(vec2 uv) {
  float e = easeInOut(u_progress);
  float gap = 0.14;
  float y = e * (1.0 + gap);
  float k = bump(u_progress);
  vec4 acc = vec4(0.0);
  for (int i = 0; i < 9; i++) {
    float o = (float(i) / 8.0 - 0.5) * 0.08 * k;
    acc += filmAt(uv + vec2(0.0, o), y, gap);
  }
  return acc / 9.0;
}
`,
};
