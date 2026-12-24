export default {
  id: "sketch",
  name: "Sketch",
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
  float s = max(1.0, u_resolution.y / 720.0);
  float e = sobelAt(uv, s) + 0.5 * sobelAt(uv, s * 2.5);
  float l = luma(src.rgb);
  vec2 px = uv * u_resolution / s;
  float hatch1 = step(0.5, fract((px.x + px.y) / 7.0));
  float hatch2 = step(0.5, fract((px.x - px.y) / 7.0));
  float shade = 1.0 - (1.0 - smoothstep(0.25, 0.55, l)) * 0.25 * hatch1 - (1.0 - smoothstep(0.05, 0.3, l)) * 0.25 * hatch2;
  float ink = 1.0 - smoothstep(0.1, 0.7, e);
  vec3 paper = vec3(0.97, 0.95, 0.9) * (0.97 + 0.03 * vnoise(px * 0.2));
  vec3 col = paper * ink * shade;
  return vec4(mix(src.rgb, col, u_intensity), src.a);
}
`,
};
