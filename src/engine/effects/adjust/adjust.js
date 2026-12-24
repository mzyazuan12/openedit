// Basic colour adjustment. Every slider is 0 at rest and the pass is an exact
// identity when all of them are 0 (checked on the GPU).
//
// UI units: -100..100 (sharpen, clarity, grain, fade: 0..100).
// Shader units: UI value * 0.01, so -1..1 / 0..1.
//
// Operation order: whites/blacks, exposure, brightness, highlight, shadow,
// contrast, fade, saturation, hue, temperature/tint, light sensation, grain,
// vignette. Sharpen and clarity read neighbouring source pixels, so the
// colour pipeline (effects/color/_plan.js) runs them as separate passes.
// All maths is on gamma-encoded RGB.

const signed = (key, label) => ({ key, label, type: "range", min: -100, max: 100, step: 1, default: 0, scale: 0.01 });
const unsigned = (key, label) => ({ key, label, type: "range", min: 0, max: 100, step: 1, default: 0, scale: 0.01 });

export default {
  id: "adjust",
  name: "Adjust",
  category: "adjust",
  group: "Basic",
  params: [
    signed("brightness", "Exposure"),
    signed("contrast", "Contrast"),
    signed("saturation", "Saturation"),
    signed("exposure", "Exposure (linear)"),
    signed("lightSensation", "Brilliance"),
    signed("temperature", "Temp"),
    signed("tint", "Tint"),
    signed("hue", "Hue"),
    signed("highlights", "Highlight"),
    signed("shadows", "Shadow"),
    signed("whites", "Whites"),
    signed("blacks", "Blacks"),
    unsigned("fade", "Fade"),
    unsigned("sharpen", "Sharpen"),
    unsigned("clarity", "Clarity"),
    signed("vignette", "Vignette"),
    unsigned("grain", "Grain"),
  ],
  glsl: /* glsl */ `
float lumaBt601(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

// Directional unsharp mask on luma: only the strongest edge direction of the
// 3x3 neighbourhood is boosted.
vec3 sharpenAt(vec2 uv, vec3 c, float amount) {
  vec2 t = texel();
  float y = lumaBt601(c);
  float l = lumaBt601(srcAt(uv + vec2(-t.x, 0.0)).rgb), r = lumaBt601(srcAt(uv + vec2(t.x, 0.0)).rgb);
  float u = lumaBt601(srcAt(uv + vec2(0.0, t.y)).rgb), d = lumaBt601(srcAt(uv + vec2(0.0, -t.y)).rgb);
  float ul = lumaBt601(srcAt(uv + vec2(-t.x, t.y)).rgb), dr = lumaBt601(srcAt(uv + vec2(t.x, -t.y)).rgb);
  float ur = lumaBt601(srcAt(uv + vec2(t.x, t.y)).rgb), dl = lumaBt601(srcAt(uv + vec2(-t.x, -t.y)).rgb);
  float f = 2.0 * y - l - r;
  float g = 2.0 * y - u - d;
  if (abs(g) > abs(f) + 0.01) f = g;
  g = 2.0 * y - ul - dr;
  if (abs(g) > abs(f) + 0.01) f = g;
  g = 2.0 * y - ur - dl;
  if (abs(g) > abs(f) + 0.01) f = g;
  return c + vec3(1.6 * amount * f * 0.5);
}

float valueOf(vec3 c) { return max(c.r, max(c.g, c.b)); }

float ringValue(vec2 uv, float radiusPx, float phase) {
  vec2 t = texel() * radiusPx;
  float s = valueOf(srcAt(uv).rgb);
  for (int i = 0; i < 12; i++) {
    float a = float(i) * (TAU / 12.0) + phase;
    s += valueOf(srcAt(uv + vec2(cos(a), sin(a)) * t).rgb);
    s += valueOf(srcAt(uv + vec2(cos(a + 0.26), sin(a + 0.26)) * t * 0.55).rgb);
  }
  return s / 25.0;
}

float boostBand(float d) { return d + 0.55 * d * exp(-d * d / 0.045); }

// Local contrast on the value channel at three scales, with a small
// saturation lift.
vec3 clarityAt(vec2 uv, vec3 c, float amount) {
  float h = max(u_resolution.y, 1.0);
  float v = valueOf(c);
  float b1 = ringValue(uv, max(1.0, h * 0.006), 0.1);
  float b2 = ringValue(uv, max(2.0, h * 0.018), 0.35);
  float b3 = ringValue(uv, max(3.0, h * 0.05), 0.6);
  float nv = clamp(b3 + boostBand(v - b1) + boostBand(b1 - b2) + boostBand(b2 - b3), 0.0, 1.0);
  vec3 hsv = rgb2hsv(c);
  hsv.y = min(1.0, hsv.y * 1.12);
  hsv.z = nv;
  return mix(c, hsv2rgb(hsv), amount);
}

// ---- temperature / tint: chromatic adaptation between two whites ----
vec2 locusXY(float T) {
  float x = T <= 4000.0
    ? -0.2661239e9 / (T * T * T) - 0.2343589e6 / (T * T) + 0.8776956e3 / T + 0.179910
    : -3.0258469e9 / (T * T * T) + 2.1070379e6 / (T * T) + 0.2226347e3 / T + 0.240390;
  float x2 = x * x, x3 = x2 * x;
  float y = T <= 2222.0 ? -1.1063814 * x3 - 1.34811020 * x2 + 2.18555832 * x - 0.20219683
    : T <= 4000.0 ? -0.9549476 * x3 - 1.37418593 * x2 + 2.09137015 * x - 0.16748867
    : 3.0817580 * x3 - 5.87338670 * x2 + 3.75112997 * x - 0.37001483;
  return vec2(x, y);
}
vec2 toUV(vec2 xy) { float d = -2.0 * xy.x + 12.0 * xy.y + 3.0; return vec2(4.0 * xy.x, 6.0 * xy.y) / d; }
vec3 whiteXYZ(float T, float tint) {
  vec2 a = toUV(locusXY(T));
  vec2 b = toUV(locusXY(T + 60.0));
  vec2 dir = normalize(b - a);
  vec2 n = vec2(-dir.y, dir.x);
  if (n.y < 0.0) n = -n;
  vec2 uv = a - n * tint * 0.01;
  float d = 2.0 * uv.x - 8.0 * uv.y + 4.0;
  vec2 xy = vec2(3.0 * uv.x, 2.0 * uv.y) / d;
  return vec3(xy.x / xy.y, 1.0, (1.0 - xy.x - xy.y) / xy.y);
}
vec3 whiteBalance(vec3 c, float temp, float tint) {
  float t = temp;
  float T = 6500.0 - 1970.0 * t + 876.0 * t * t - 2630.0 * t * t * t;
  mat3 A = transpose(mat3(0.8951, 0.2664, -0.1614, -0.7502, 1.7135, 0.0367, 0.0389, -0.0685, 1.0296));
  mat3 toXYZ = transpose(mat3(0.4124, 0.3576, 0.1805, 0.2126, 0.7152, 0.0722, 0.0193, 0.1192, 0.9505));
  vec3 cone0 = A * whiteXYZ(6500.0, 0.0);
  vec3 cone1 = A * whiteXYZ(T, tint);
  vec3 k = cone1 / cone0;
  mat3 D = mat3(k.x, 0.0, 0.0, 0.0, k.y, 0.0, 0.0, 0.0, k.z);
  return inverse(toXYZ) * inverse(A) * D * A * toXYZ * c;
}

// ---- tone ----
float brightnessCurve(float x, float b) {
  float p = b > 0.0 ? 1.0 + 5.0 * b : 1.0 / (1.0 - 2.5 * b);
  if (b < 0.0) x += 0.01 * b * x;
  return 1.0 - spow(1.0 - clamp(x, 0.0, 1.0), p);
}

float contrastCurve(float x, float c) {
  const float P = 0.435;
  if (c <= 1.0) return c * (x - P) + P;
  float a = exp(8.33 * c - 12.16) + 5.82 * c - 1.72;
  float s = 1.0 / (1.0 + exp(-a * (x - P)));
  float end = x < P ? 0.0 : 1.0;
  float sEnd = 1.0 / (1.0 + exp(-a * (end - P)));
  float kP = a * 0.25;
  float k = a * s * (1.0 - s);
  float kEnd = a * sEnd * (1.0 - sEnd);
  float w = (kP - k) / max(kP - kEnd, 1e-5);
  return s + P - 0.5 + w * w * (end - (sEnd + P - 0.5));
}

float shadowCurve(float x, float p) { return spow(x, p) + (p - 1.0) * (x * x - x * x * x); }
float highlightCurve(float x, float p) {
  float u = 1.0 - x;
  return 1.0 - spow(u, p) - (p - 1.0) * (u * u - u * u * u);
}

float fadeCurve(float x, float a) {
  if (x < 0.5) return x + 0.82 * a * spow(0.5 - x, 1.6);
  return x - 0.59 * a * (x - 0.5) * (x - 0.5);
}

// y of the cubic bezier easing (x1, y1, x2, y2) at x.
float bezierY(float x1, float y1, float x2, float y2, float x) {
  float lo = 0.0, hi = 1.0, t = 0.5;
  for (int i = 0; i < 16; i++) {
    t = 0.5 * (lo + hi);
    float m = 1.0 - t;
    float bx = 3.0 * m * m * t * x1 + 3.0 * m * t * t * x2 + t * t * t;
    if (bx < x) lo = t; else hi = t;
  }
  float m = 1.0 - t;
  return 3.0 * m * m * t * y1 + 3.0 * m * t * t * y2 + t * t * t;
}

vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  vec3 c = clamp(src.rgb, 0.0, 1.0);

  if (u_sharpen > 0.0) c = clamp(sharpenAt(uv, c, u_sharpen), 0.0, 1.0);
  if (u_clarity > 0.0) c = clamp(clarityAt(uv, c, u_clarity), 0.0, 1.0);

  // Whites / blacks: move the white and black points of a straight line.
  if (u_whites != 0.0 || u_blacks != 0.0) {
    float w = u_whites, b = u_blacks;
    float xw = w >= 0.0 ? 1.0 - w * 0.5 : 1.0;
    float yw = w >= 0.0 ? 1.0 : 1.0 + w * 0.5;
    float xb = b >= 0.0 ? 0.0 : -b * 0.5;
    float yb = b >= 0.0 ? b * 0.5 : 0.0;
    xw = max(xw, 0.005);
    yw = max(yw, 0.005);
    xb = min(xb, xw - 0.005);
    yb = min(yb, yw - 0.005);
    float slope = (yw - yb) / (xw - xb);
    c = clamp(c * slope + (yb - slope * xb), 0.0, 1.0);
  }

  if (u_exposure != 0.0) c = clamp(spow(spow(c, vec3(2.2)) * exp2(u_exposure * 2.0), vec3(1.0 / 2.2)), 0.0, 1.0);

  if (u_brightness != 0.0) {
    float t = u_brightness;
    float b = t <= 0.0 ? t : (t <= 0.7 ? 0.3 * t : 0.6333 * t - 0.2333);
    c = vec3(brightnessCurve(c.r, b), brightnessCurve(c.g, b), brightnessCurve(c.b, b));
  }

  if (u_highlights != 0.0) {
    float t = u_highlights;
    float p = 1.0 + 0.503 * t + 0.183 * t * t + 0.147 * t * t * t + 0.067 * t * t * t * t;
    c = clamp(vec3(highlightCurve(c.r, p), highlightCurve(c.g, p), highlightCurve(c.b, p)), 0.0, 1.0);
  }
  if (u_shadows != 0.0) {
    float t = u_shadows;
    float p = 1.0 - 0.503 * t + 0.183 * t * t - 0.147 * t * t * t + 0.067 * t * t * t * t;
    c = clamp(vec3(shadowCurve(c.r, p), shadowCurve(c.g, p), shadowCurve(c.b, p)), 0.0, 1.0);
  }

  if (u_contrast != 0.0) {
    float k = u_contrast > 0.0 ? 1.0 + 0.6 * u_contrast : 1.0 + 0.4 * u_contrast;
    c = clamp(vec3(contrastCurve(c.r, k), contrastCurve(c.g, k), contrastCurve(c.b, k)), 0.0, 1.0);
  }

  if (u_fade > 0.0) c = clamp(vec3(fadeCurve(c.r, u_fade), fadeCurve(c.g, u_fade), fadeCurve(c.b, u_fade)), 0.0, 1.0);

  if (u_saturation != 0.0) {
    float gray = dot(c, vec3(0.208540, 0.702086, 0.089374));
    c = clamp(gray + (1.0 + u_saturation) * (c - gray), 0.0, 1.0);
  }
  if (u_hue != 0.0) c = clamp(hueRotate(c, u_hue * PI), 0.0, 1.0);

  if (u_temperature != 0.0 || u_tint != 0.0) c = clamp(whiteBalance(c, u_temperature, u_tint), 0.0, 1.0);

  // Brilliance: a soft midtone lift with a little contrast, or the reverse.
  if (u_lightSensation > 0.0) {
    vec3 lift = 1.0 - (1.0 - c) * (1.0 - c);
    vec3 s = lift * lift * (3.0 - 2.0 * lift);
    c = mix(c, mix(lift, s, 0.25), 0.6 * u_lightSensation);
  } else if (u_lightSensation < 0.0) {
    c = mix(c, c * c, -0.6 * u_lightSensation);
  }

  // Grain: the same noise on every channel, re-rolled every frame.
  if (u_grain > 0.0) {
    float seed = floor(u_time * 30.0);
    float n = hash12(floor(uv * u_resolution) + vec2(seed * 37.0, seed * 17.0));
    c += (n - 0.5) * 0.25 * u_grain;
  }

  // Vignette: elliptical on non-square frames; negative values go to white.
  if (u_vignette != 0.0) {
    float x = u_vignette * 0.5 + 0.5;
    float P = u_vignette > 0.0 ? 2.0 * bezierY(0.2, 0.45, 0.63, 0.81, x) - 1.0 : 2.0 * bezierY(0.65, 0.2, 0.81, 0.63, x) - 1.0;
    float d = length(2.0 * uv - 1.0);
    if (u_vignette > 0.0) {
      float w = smoothstep(mix(1.0, 0.1, abs(P)) * 1.415, mix(1.4, 0.85, abs(P)) * 1.415, d);
      c = mix(c, vec3(0.0), w);
    } else {
      float w = smoothstep(mix(1.0, 0.2, abs(u_vignette)) * 1.415, mix(1.5, 0.9, abs(P)) * 1.415, d);
      c = mix(c, vec3(1.0), w);
    }
  }

  return vec4(clamp(c, 0.0, 1.0), src.a);
}
`,
};
