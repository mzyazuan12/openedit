export default {
  id: "echo",
  name: "Slow Shutter",
  category: "video",
  group: "Motion",
  params: [
    { key: "intensity", label: "Trail", type: "range", min: 0, max: 100, step: 1, default: 50, scale: 0.01 },
    { key: "angle", label: "Direction", type: "range", min: 0, max: 360, step: 1, default: 0 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
// Single-frame approximation of a long exposure: a fading trail of ghost copies.
vec4 apply(vec2 uv) {
  vec2 dir = vec2(cos(radians(u_angle)), sin(radians(u_angle))) / vec2(aspectRatio(), 1.0);
  float len = u_intensity * 0.22;
  vec4 acc = srcAt(uv);
  float wsum = 1.0;
  for (int i = 1; i < 16; i++) {
    float f = float(i) / 15.0;
    float w = spow(1.0 - f, 1.2) * 0.8;
    acc += srcAt(uv - dir * len * f) * w;
    wsum += w;
  }
  vec4 trail = acc / wsum;
  vec4 c = srcAt(uv);
  return vec4(mix(c.rgb, trail.rgb, 0.8), c.a);
}
`,
};
