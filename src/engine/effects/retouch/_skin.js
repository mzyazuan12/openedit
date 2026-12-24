// Skin-tone likelihood (0..1) from the chroma of a pixel. A colour-range
// estimate, not a face detector: similarly coloured surfaces also match.
export const SKIN_GLSL = /* glsl */ `
float skinMask(vec3 c) {
  float y = dot(c, vec3(0.299, 0.587, 0.114));
  float cb = dot(c, vec3(-0.168736, -0.331264, 0.5)) + 0.5;
  float cr = dot(c, vec3(0.5, -0.418688, -0.081312)) + 0.5;
  float m = smoothstep(0.29, 0.33, cb) * (1.0 - smoothstep(0.475, 0.51, cb));
  m *= smoothstep(0.515, 0.55, cr) * (1.0 - smoothstep(0.66, 0.70, cr));
  return m * smoothstep(0.12, 0.25, y);
}
`;
