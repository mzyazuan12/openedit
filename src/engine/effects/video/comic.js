export default {
  id: "comic",
  name: "Comic",
  category: "video",
  group: "Stylize",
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
  vec3 c = saturateColor(src.rgb, 1.5);
  c = floor(c * 4.0 + 0.5) / 4.0;
  float l = luma(src.rgb);
  vec2 p = rot2(PI * 0.25) * (uv * u_resolution) / max(u_resolution.y / 160.0, 3.0);
  float dots = 1.0 - smoothstep(0.25, 0.32, length(fract(p) - 0.5));
  c *= 1.0 - dots * 0.35 * (1.0 - smoothstep(0.2, 0.5, l));
  float e = smoothstep(0.25, 0.45, sobelAt(uv, max(1.0, u_resolution.y / 540.0)));
  c = mix(c, vec3(0.05), e);
  return vec4(mix(src.rgb, clamp(c, 0.0, 1.0), u_intensity), src.a);
}
`,
};
