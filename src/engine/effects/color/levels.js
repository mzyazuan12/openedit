// Auto adjust: per-channel black point, white point and gamma measured from
// the clip (see _analysis.js autoLevels).

export default {
  id: "levels",
  name: "Auto adjust",
  category: "color",
  group: "Color",
  params: [{ key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 100, scale: 0.01 }],
  uniforms: [
    { name: "u_black", type: "vec3" },
    { name: "u_white", type: "vec3" },
    { name: "u_gamma", type: "vec3" },
  ],
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  vec3 c = clamp((src.rgb - u_black) / max(u_white - u_black, vec3(0.05)), 0.0, 1.0);
  c = spow(c, u_gamma);
  return vec4(mix(src.rgb, c, u_intensity), src.a);
}
`,
};
