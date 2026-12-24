export default {
  id: "sepia-burn",
  name: "Sepia Burn",
  category: "video",
  group: "Retro",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 70, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  float k = u_intensity;
  float l = luma(src.rgb);
  vec3 sepia = mix(vec3(0.16, 0.08, 0.03), vec3(1.0, 0.86, 0.62), spow(l, 0.9));
  vec3 col = mix(src.rgb, sepia, k);
  float v = length(centered(uv)) / (0.5 * length(vec2(aspectRatio(), 1.0)));
  float n = fbm(uv * vec2(aspectRatio(), 1.0) * 4.0 + u_time * 0.05);
  float burn = smoothstep(0.55, 1.1, v + (n - 0.5) * 0.5);
  col = mix(col, col * vec3(0.55, 0.28, 0.08), burn * k);
  col = mix(col, vec3(0.08, 0.03, 0.0), smoothstep(0.85, 1.25, v + (n - 0.5) * 0.4) * k);
  return vec4(clamp(col, 0.0, 1.0), src.a);
}
`,
};
