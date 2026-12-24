// Primary colour wheels: lift, gamma, gain and offset, each with a luma value,
// per-channel values and a saturation value. Parameter mapping in _math.js.

import { HSL_GLSL } from "./_hslglsl.js";

const vec3 = (name) => ({ name, type: "vec3" });
const float = (name) => ({ name, type: "float" });

export default {
  id: "wheels",
  name: "Color wheels",
  category: "color",
  group: "Color",
  params: [{ key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 100, scale: 0.01 }],
  uniforms: [
    vec3("u_lift"), vec3("u_gamma"), vec3("u_gain"), vec3("u_offset"),
    float("u_liftY"), float("u_gammaY"), float("u_gainY"),
    float("u_liftS"), float("u_gammaS"), float("u_gainS"), float("u_offsetS"),
  ],
  glsl: /* glsl */ `${HSL_GLSL}
float wheelOp(float x, float lift, float gamma, float gain, float offset) {
  lift = min(lift, 0.4995);
  float liftX = lift / (lift - 0.5);
  float gainX = 1.0 / max(gain, 0.001);
  liftX = min(liftX, gainX - 0.0005);
  float y = (x - offset - liftX) / (gainX - liftX) + offset;
  float a = abs(y);
  return a < 1e-6 ? y : sign(y) * pow(a, gamma);
}

vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  vec3 o = clamp(src.rgb, 0.0, 1.0);
  vec3 c = o + u_offset;
  float y0 = luma(c);
  float yw = wheelOp(y0, u_liftY, u_gammaY, u_gainY, luma(u_offset));
  c = vec3(
    wheelOp(c.r, u_lift.r, u_gamma.r, u_gain.r, u_offset.r),
    wheelOp(c.g, u_lift.g, u_gamma.g, u_gain.g, u_offset.g),
    wheelOp(c.b, u_lift.b, u_gamma.b, u_gain.b, u_offset.b));
  c = clamp(c + (yw - luma(c)), 0.0, 1.0);
  float yc = luma(c);
  float ds = u_offsetS
    + (wheelOp(yc, u_liftS, 1.0, 1.0, 0.0) - yc)
    + (wheelOp(yc, 0.0, u_gammaS, 1.0, 0.0) - yc)
    + (wheelOp(yc, 0.0, 1.0, u_gainS, 0.0) - yc);
  ds = clamp(ds, -1.0, 2.0);
  if (abs(ds) > 1e-5) {
    vec3 hsl = rgb2hsl(c);
    hsl.y = clamp(hsl.y * (1.0 + ds), 0.0, 1.0);
    c = hsl2rgb(hsl);
  }
  return vec4(mix(o, c, u_intensity), src.a);
}
`,
};
