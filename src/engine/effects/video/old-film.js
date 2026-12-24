export default {
  id: "old-film",
  name: "Old Film",
  category: "video",
  group: "Retro",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 70, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
// Vertical scratches and dust specks, re-rolled every film frame.
vec3 filmDamage(vec2 uv, vec3 col, float k, float frame) {
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float x = hash11(frame * 0.37 + fi * 3.7) + (vnoise(vec2(uv.y * 3.0, frame + fi)) - 0.5) * 0.01;
    float on = step(0.55, hash11(frame * 1.3 + fi * 7.1));
    float d = abs(uv.x - x) * u_resolution.x;
    float line = (1.0 - smoothstep(0.0, 1.2, d)) * on * (0.6 + 0.4 * vnoise(vec2(uv.y * 20.0, fi)));
    col = mix(col, vec3(0.95), line * 0.7 * k);
  }
  vec2 cellUV = uv * vec2(aspectRatio(), 1.0) * 28.0;
  vec2 cell = floor(cellUV);
  float h = hash12(cell + frame * 7.31);
  if (h > 1.0 - 0.025 * k) {
    vec2 c = hash22(cell + frame) * 0.6 + 0.2;
    float r = 0.06 + 0.12 * hash12(cell * 3.1 + frame);
    float speck = 1.0 - smoothstep(r * 0.5, r, length(fract(cellUV) - c));
    col = mix(col, vec3(h > 1.0 - 0.0125 * k ? 0.05 : 0.9), speck * 0.85);
  }
  return col;
}

vec4 apply(vec2 uv) {
  float frame = floor(u_time * 18.0);
  float k = u_intensity;
  vec2 q = uv + vec2(0.0, (hash11(frame) - 0.5) * 0.008 * k);
  vec4 src = srcAt(q);
  float l = luma(src.rgb);
  vec3 sepia = mix(vec3(0.12, 0.08, 0.04), vec3(1.0, 0.9, 0.72), l);
  vec3 col = mix(src.rgb, sepia, 0.85 * k);
  col *= 1.0 + (hash11(frame * 2.3) - 0.5) * 0.18 * k;
  vec2 g = floor(uv * u_resolution);
  col += (hash12(g + frame * 31.0) - 0.5) * 0.14 * k;
  col = filmDamage(uv, col, k, frame);
  float v = length(centered(uv)) / (0.5 * length(vec2(aspectRatio(), 1.0)));
  col *= 1.0 - smoothstep(0.55, 1.05, v) * 0.75 * k;
  return vec4(clamp(col, 0.0, 1.0), src.a);
}
`,
};
