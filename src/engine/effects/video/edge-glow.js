export default {
  id: "edge-glow",
  name: "Edge Glow",
  category: "video",
  group: "Stylize",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 70, scale: 0.01 },
    { key: "color", label: "Glow color", type: "color", default: "#38e8ff" },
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
  float s = max(1.0, u_resolution.y / 540.0);
  float e = smoothstep(0.08, 0.6, sobelAt(uv, s));
  float halo = smoothstep(0.05, 0.8, sobelAt(uv, s * 3.0));
  vec3 col = src.rgb * (1.0 - 0.55 * u_intensity) + u_color * (e * 1.4 + halo * 0.6) * u_intensity;
  return vec4(clamp(col, 0.0, 1.0), src.a);
}
`,
};
