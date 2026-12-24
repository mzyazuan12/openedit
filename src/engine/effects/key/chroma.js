// Chroma key: removes a key colour (green screen by default) and writes the
// result to alpha (straight alpha output).
//
// Distance is measured in the chroma plane (YCbCr without Y) so lighting
// changes on the screen key evenly. Params:
//   color      key colour
//   intensity  0..100 -> u_intensity: how wide a range around the key is removed (0 = off)
//   softness   0..100: width of the semi-transparent edge
//   shadow     0..100: keep shadows cast on the screen as partial alpha
//   spill      0..100: pull the key colour's tint out of what remains

export default {
  id: "chroma",
  name: "Chroma Key",
  category: "key",
  group: "Keying",
  params: [
    { key: "color", label: "Key color", type: "color", default: "#00b140" },
    { key: "intensity", label: "Strength", type: "range", min: 0, max: 100, step: 1, default: 45, scale: 0.01 },
    { key: "softness", label: "Edge softness", type: "range", min: 0, max: 100, step: 1, default: 20, scale: 0.01 },
    { key: "shadow", label: "Shadow", type: "range", min: 0, max: 100, step: 1, default: 0, scale: 0.01 },
    { key: "spill", label: "Spill suppression", type: "range", min: 0, max: 100, step: 1, default: 50, scale: 0.01 },
  ],
  glsl: /* glsl */ `
vec2 chromaOf(vec3 c) {
  return vec2(-0.1146 * c.r - 0.3854 * c.g + 0.5 * c.b, 0.5 * c.r - 0.4542 * c.g - 0.0458 * c.b);
}

vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  if (u_intensity <= 0.0) return src;
  vec3 c = src.rgb;
  vec2 kc = chromaOf(u_color);
  vec2 cc = chromaOf(c);
  float keyLen = max(length(kc), 1e-3);
  vec2 dir = kc / keyLen;

  // Average a few neighbours for the matte so compression noise does not sparkle.
  vec2 t = texel();
  vec2 ccBlur = (cc * 4.0 + chromaOf(srcAt(uv + vec2(t.x, 0.0)).rgb) + chromaOf(srcAt(uv - vec2(t.x, 0.0)).rgb)
               + chromaOf(srcAt(uv + vec2(0.0, t.y)).rgb) + chromaOf(srcAt(uv - vec2(0.0, t.y)).rgb)) / 8.0;
  float dist = length(ccBlur - kc) / keyLen;

  float threshold = u_intensity * 0.9;
  float soft = 0.02 + u_softness * 0.6;
  float alpha = smoothstep(threshold, threshold + soft, dist);

  // Shadows: darker-than-key pixels inside the keyed range keep some opacity.
  float yKey = luma(u_color);
  float y = luma(c);
  float shade = clamp((yKey - y) / max(yKey, 1e-3), 0.0, 1.0);
  alpha = max(alpha, u_shadow * shade * (1.0 - alpha));

  // Spill: remove the component of chroma pointing at the key colour.
  float along = dot(cc, dir);
  if (along > 0.0 && u_spill > 0.0) {
    vec2 cc2 = cc - dir * along * u_spill;
    // Back to RGB with the same luma.
    float Y = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    vec3 rgb = vec3(Y + 1.5748 * cc2.y, Y - 0.1873 * cc2.x - 0.4681 * cc2.y, Y + 1.8556 * cc2.x);
    // Keyed-out shadows keep a neutral tint.
    c = clamp(rgb, 0.0, 1.0);
  }
  return vec4(c, src.a * alpha);
}
`,
};
