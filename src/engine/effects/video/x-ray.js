export default {
  id: "x-ray",
  name: "X-Ray",
  category: "video",
  group: "Color",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 100, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
float sobelAt(vec2 uv, float s) {
  vec2 t = texel() * s;
  float tl = luma(srcAt(uv + vec2(-t.x, t.y)).rgb);
  float tc = luma(srcAt(uv + vec2(0.0, t.y)).rgb);
  float tr = luma(srcAt(uv + vec2(t.x, t.y)).rgb);
  float ml = luma(srcAt(uv + vec2(-t.x, 0.0)).rgb);
  float mr = luma(srcAt(uv + vec2(t.x, 0.0)).rgb);
  float bl = luma(srcAt(uv + vec2(-t.x, -t.y)).rgb);
  float bc = luma(srcAt(uv + vec2(0.0, -t.y)).rgb);
  float br = luma(srcAt(uv + vec2(t.x, -t.y)).rgb);
  float gx = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl);
  float gy = (tl + 2.0 * tc + tr) - (bl + 2.0 * bc + br);
  return length(vec2(gx, gy));
}

vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  float l = 1.0 - luma(src.rgb);
  float e = sobelAt(uv, max(1.0, u_resolution.y / 540.0));
  float v = clamp(spow(l, 1.4) + e * 0.6, 0.0, 1.0);
  vec3 col = mix(vec3(0.0, 0.02, 0.06), vec3(0.75, 0.95, 1.0), v);
  return vec4(mix(src.rgb, col, u_intensity), src.a);
}
`,
};
