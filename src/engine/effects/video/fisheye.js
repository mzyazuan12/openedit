export default {
  id: "fisheye",
  name: "Fisheye",
  category: "video",
  group: "Motion",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 60, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec2 p = centered(uv);
  float R = 0.5 * length(vec2(aspectRatio(), 1.0));
  float r = length(p) / R;
  float k = u_intensity;
  float f = r < 1.0 ? mix(1.0 - 0.6 * k, 1.0, spow(r, 1.6)) : 1.0;
  vec4 c = srcAt(uncentered(p * f));
  float ring = smoothstep(0.75, 1.0, r) * 0.45 * k;
  return vec4(c.rgb * (1.0 - ring), c.a);
}
`,
};
