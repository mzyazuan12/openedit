export default {
  id: "night-vision",
  name: "Night Vision",
  category: "video",
  group: "Color",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 100, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  float frame = floor(u_time * 30.0);
  float l = luma(src.rgb);
  l = spow(clamp(l * 1.8, 0.0, 1.0), 0.8);
  float n = hash12(floor(uv * u_resolution) + frame * 17.0);
  l += (n - 0.5) * 0.2;
  vec3 col = vec3(0.1, 1.0, 0.25) * l + vec3(0.02, 0.08, 0.02);
  col *= 0.9 + 0.1 * step(0.5, fract(uv.y * u_resolution.y * 0.5));
  col *= 0.97 + 0.03 * sin(u_time * 40.0);
  float v = length(centered(uv)) / (0.5 * length(vec2(aspectRatio(), 1.0)));
  col *= 1.0 - smoothstep(0.6, 1.05, v);
  return vec4(mix(src.rgb, clamp(col, 0.0, 1.0), u_intensity), src.a);
}
`,
};
