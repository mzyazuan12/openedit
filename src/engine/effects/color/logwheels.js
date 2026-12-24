// Log colour wheels: shadows, midtones, highlights and offset over a movable
// midtone range, with cubic transitions 0.05 either side of each range edge.

import { HSL_GLSL } from "./_hslglsl.js";

const vec3 = (name) => ({ name, type: "vec3" });
const float = (name) => ({ name, type: "float" });

export default {
  id: "logwheels",
  name: "Log wheels",
  category: "color",
  group: "Color",
  params: [{ key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 100, scale: 0.01 }],
  uniforms: [
    vec3("u_shadows"), vec3("u_midtones"), vec3("u_highlights"), vec3("u_offset"),
    float("u_shadowsS"), float("u_midtonesS"), float("u_highlightsS"), float("u_offsetS"),
    float("u_rangeDown"), float("u_rangeUp"),
  ],
  glsl: /* glsl */ `${HSL_GLSL}
float zoneS(float x, float sh, float rd) {
  if (sh > 0.0) return x * (1.0 - sh) + rd * sh;
  float slope = (rd - sh) / max(rd, 1e-4);
  return slope <= 9.0 ? slope * x + sh : 9.0 * x - 8.0 * rd;
}
float zoneH(float x, float hi, float ru) {
  if (hi > 0.0) {
    float room = max(1.0 - ru, 1e-4);
    float slope = (1.0 - ru + hi) / room;
    return slope <= 9.0 ? slope * x - ru * hi / room : 9.0 * x - 8.0 * ru;
  }
  return x * (1.0 + hi) - ru * hi;
}
float midPower(float m) {
  float m2 = m * m, m3 = m2 * m, m4 = m3 * m, m5 = m4 * m, m6 = m5 * m, m7 = m6 * m;
  return max(0.05, 1.0 - 1.10145 * m + 0.906076 * m2 - 0.681492 * m3 - 0.253415 * m4 + 0.272653 * m5 + 1.09324 * m6 - 0.909166 * m7);
}
float zoneM(float x, float mid, float rd, float ru) {
  float w = max(ru - rd, 1e-4);
  float u = clamp((x - rd) / w, 0.0, 1.0);
  float m = midPower(mid);
  float inner = 1.0 - (u <= 0.0 ? 0.0 : pow(u, m));
  float y = 1.0 - (inner <= 0.0 ? 0.0 : pow(inner, 1.0 / m));
  return y * w + rd;
}
float hermite(float x, float a, float b, float ya, float yb, float da, float db) {
  float h = b - a;
  float t = (x - a) / h;
  float t2 = t * t, t3 = t2 * t;
  return (2.0 * t3 - 3.0 * t2 + 1.0) * ya + (t3 - 2.0 * t2 + t) * h * da + (-2.0 * t3 + 3.0 * t2) * yb + (t3 - t2) * h * db;
}
float logOp(float x, float sh, float mid, float hi) {
  float ru = u_rangeUp;
  float rd = min(u_rangeDown, ru);
  const float e = 0.05;
  const float d = 0.002;
  if (x <= rd - e) return zoneS(x, sh, rd);
  if (x >= ru + e) return zoneH(x, hi, ru);
  if (ru - rd < 2.0 * e) {
    float a = rd - e, b = ru + e;
    float ya = zoneS(a, sh, rd), yb = zoneH(b, hi, ru);
    return hermite(x, a, b, ya, yb, (ya - zoneS(a - d, sh, rd)) / d, (zoneH(b + d, hi, ru) - yb) / d);
  }
  if (x < rd + e) {
    float a = rd - e, b = rd + e;
    float ya = zoneS(a, sh, rd), yb = zoneM(b, mid, rd, ru);
    return hermite(x, a, b, ya, yb, (ya - zoneS(a - d, sh, rd)) / d, (zoneM(b + d, mid, rd, ru) - yb) / d);
  }
  if (x > ru - e) {
    float a = ru - e, b = ru + e;
    float ya = zoneM(a, mid, rd, ru), yb = zoneH(b, hi, ru);
    return hermite(x, a, b, ya, yb, (ya - zoneM(a - d, mid, rd, ru)) / d, (zoneH(b + d, hi, ru) - yb) / d);
  }
  return zoneM(x, mid, rd, ru);
}

vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  vec3 o = clamp(src.rgb, 0.0, 1.0);
  vec3 x = o + u_offset;
  vec3 c = clamp(vec3(
    logOp(x.r, u_shadows.r, u_midtones.r, u_highlights.r),
    logOp(x.g, u_shadows.g, u_midtones.g, u_highlights.g),
    logOp(x.b, u_shadows.b, u_midtones.b, u_highlights.b)), 0.0, 1.0);
  float y = luma(c);
  float ds = (logOp(y, u_shadowsS, u_midtonesS, u_highlightsS) - y) * 12.0 + u_offsetS;
  if (abs(ds) > 1e-3) {
    vec3 hsl = rgb2hsl(c);
    hsl.y = clamp(hsl.y * (1.0 + ds), 0.0, 1.0);
    c = hsl2rgb(hsl);
  }
  return vec4(mix(o, c, u_intensity), src.a);
}
`,
};
