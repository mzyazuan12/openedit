export default {
  id: "film-grain",
  name: "Film Grain",
  category: "video",
  group: "Retro",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 55, scale: 0.01 },
    { key: "scratches", label: "Scratches & dust", type: "range", min: 0, max: 100, step: 1, default: 50, scale: 0.01 },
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
  vec4 src = srcAt(uv);
  float frame = floor(u_time * 24.0);
  vec2 g = floor(uv * u_resolution);
  float n = (hash12(g + frame * 41.0) + hash12(g * 1.37 + frame * 13.0) + hash12(g * 0.71 + frame * 5.0)) / 3.0 - 0.5;
  float l = luma(src.rgb);
  vec3 col = src.rgb + n * 0.32 * u_intensity * (0.4 + 0.6 * (1.0 - abs(l * 2.0 - 1.0)));
  col = filmDamage(uv, col, u_scratches, frame);
  return vec4(clamp(col, 0.0, 1.0), src.a);
}
`,
};
