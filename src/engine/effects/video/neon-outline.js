export default {
  id: "neon-outline",
  name: "Neon Outline",
  category: "video",
  group: "Stylize",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 85, scale: 0.01 },
    { key: "speed", label: "Speed", type: "range", min: 0, max: 100, step: 1, default: 40, scale: 0.01 },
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
  float e = smoothstep(0.1, 0.5, sobelAt(uv, s));
  float halo = smoothstep(0.05, 0.7, sobelAt(uv, s * 4.0));
  vec3 hue = hsv2rgb(vec3(fract(uv.x * 0.6 + uv.y * 0.3 + u_time * (0.05 + u_speed * 0.5)), 0.85, 1.0));
  vec3 neon = hue * (e * 1.6 + halo * 0.7) + vec3(1.0) * e * 0.3;
  vec3 col = mix(src.rgb, src.rgb * 0.08 + neon, u_intensity);
  return vec4(clamp(col, 0.0, 1.0), src.a);
}
`,
};
