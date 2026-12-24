export default {
  id: "halftone",
  name: "Halftone",
  category: "video",
  group: "Stylize",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 100, scale: 0.01 },
    { key: "dot", label: "Dot size", type: "range", min: 2, max: 40, step: 1, default: 10 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  float cellPx = max(max(u_dot, 2.0) * u_resolution.y / 540.0, 3.0);
  mat2 R = rot2(PI * 0.25);
  vec2 p = R * (uv * u_resolution) / cellPx;
  vec2 cid = floor(p);
  vec2 g = fract(p) - 0.5;
  vec2 cuv = (transpose(R) * ((cid + 0.5) * cellPx)) / u_resolution;
  vec3 c = srcAt(cuv).rgb;
  float dark = 1.0 - luma(c);
  float r = sqrt(dark) * 0.62;
  float aa = 1.5 / cellPx;
  float d = 1.0 - smoothstep(r - aa, r + aa, length(g));
  vec3 paper = vec3(0.98, 0.96, 0.9);
  vec3 ink = saturateColor(c, 1.4) * 0.75;
  vec3 col = mix(paper, ink, d);
  return vec4(mix(src.rgb, col, u_intensity), src.a);
}
`,
};
