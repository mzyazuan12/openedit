// RGB and luma curves. u_curves is 256 x 1: R, G, B channel curves in r, g, b
// and the "All" curve in alpha (see _math.js curvesTexture). The luma curve
// sets the final luminance, so the channel curves act as colour shifts.

export default {
  id: "curves",
  name: "Curves",
  category: "color",
  group: "Color",
  params: [],
  uniforms: [{ name: "u_curves", type: "sampler2D" }],
  glsl: /* glsl */ `
vec4 curveAt(float x) { return texture(u_curves, vec2((clamp(x, 0.0, 1.0) * 255.0 + 0.5) / 256.0, 0.5)); }

vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  vec3 c = clamp(src.rgb, 0.0, 1.0);
  vec3 n = vec3(curveAt(c.r).r, curveAt(c.g).g, curveAt(c.b).b);
  float y0 = luma(c);
  n += curveAt(y0).a - y0 - (luma(n) - y0);
  return vec4(clamp(n, 0.0, 1.0), src.a);
}
`,
};
