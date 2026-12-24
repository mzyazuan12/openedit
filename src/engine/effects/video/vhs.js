export default {
  id: "vhs",
  name: "VHS",
  category: "video",
  group: "Retro",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 65, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float t = u_time;
  float k = u_intensity;
  float wob = (vnoise(vec2(uv.y * 8.0, t * 2.0)) - 0.5) * 0.006 * k + (vnoise(vec2(uv.y * 90.0, t * 25.0)) - 0.5) * 0.002 * k;
  float band = 1.0 - fract(t * 0.12);
  float inBand = 1.0 - smoothstep(0.0, 0.035, abs(uv.y - band));
  float frame = floor(t * 30.0);
  wob += inBand * (hash12(vec2(floor(uv.y * 220.0), frame)) - 0.5) * 0.045 * k;
  vec2 q = vec2(uv.x + wob, uv.y);
  vec4 src = srcAt(q);
  vec3 c0 = src.rgb;
  vec3 cb = vec3(0.0);
  for (int i = 0; i < 7; i++) cb += srcAt(q + vec2((float(i) - 1.5) * 0.0035 * k, 0.0)).rgb;
  cb /= 7.0;
  vec3 col = vec3(luma(c0)) + (cb - vec3(luma(cb)));
  col = mix(c0, col, k);
  col = saturateColor(col, 1.0 + 0.25 * k) * vec3(1.02, 1.0, 0.96);
  float n = hash12(floor(uv * u_resolution / vec2(2.0, 1.0)) + frame * 13.0);
  col += (n - 0.5) * 0.1 * k + inBand * n * 0.35 * k;
  col *= 1.0 - 0.1 * k * step(0.5, fract(uv.y * u_resolution.y * 0.25));
  float bottom = 1.0 - smoothstep(0.0, 0.035, uv.y);
  col = mix(col, vec3(n * 0.8), bottom * 0.75 * k);
  return vec4(clamp(col, 0.0, 1.0), src.a);
}
`,
};
