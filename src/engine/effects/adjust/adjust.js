// One-pass colour adjustment. Every slider is 0 at rest and the pass is an
// exact identity when all of them are 0 (checked on the GPU).
//
// UI units: -100..100 (sharpen, clarity, vignette, grain, fade: 0..100).
// Shader units: UI value * 0.01, so -1..1 / 0..1.

const signed = (key, label) => ({ key, label, type: "range", min: -100, max: 100, step: 1, default: 0, scale: 0.01 });
const unsigned = (key, label) => ({ key, label, type: "range", min: 0, max: 100, step: 1, default: 0, scale: 0.01 });

export default {
  id: "adjust",
  name: "Adjust",
  category: "adjust",
  group: "Basic",
  params: [
    signed("brightness", "Brightness"),
    signed("contrast", "Contrast"),
    signed("saturation", "Saturation"),
    signed("exposure", "Exposure"),
    signed("lightSensation", "Light"),
    signed("temperature", "Temperature"),
    signed("tint", "Tint"),
    signed("hue", "Hue"),
    signed("highlights", "Highlights"),
    signed("shadows", "Shadows"),
    signed("whites", "Whites"),
    signed("blacks", "Blacks"),
    unsigned("fade", "Fade"),
    unsigned("sharpen", "Sharpen"),
    unsigned("clarity", "Clarity"),
    unsigned("vignette", "Vignette"),
    unsigned("grain", "Grain"),
  ],
  glsl: /* glsl */ `
vec3 boxAround(vec2 uv, vec2 step) {
  vec3 s = srcAt(uv + vec2(step.x, 0.0)).rgb + srcAt(uv - vec2(step.x, 0.0)).rgb
         + srcAt(uv + vec2(0.0, step.y)).rgb + srcAt(uv - vec2(0.0, step.y)).rgb;
  return s * 0.25;
}

vec3 wideBlur(vec2 uv, float radiusPx) {
  vec2 t = texel() * radiusPx;
  vec3 s = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    float a = float(i) * (TAU / 8.0) + 0.3;
    s += srcAt(uv + vec2(cos(a), sin(a)) * t).rgb;
    s += srcAt(uv + vec2(cos(a + 0.39), sin(a + 0.39)) * t * 0.5).rgb;
  }
  return s / 16.0;
}

vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  vec3 c = clamp(src.rgb, 0.0, 1.0);

  // Detail: sharpen (unsharp mask on neighbour taps) and clarity (local contrast on mids).
  if (u_sharpen > 0.0) {
    vec3 blur = boxAround(uv, texel() * 1.2);
    c = clamp(c + (c - blur) * u_sharpen * 2.5, 0.0, 1.0);
  }
  if (u_clarity > 0.0) {
    float radius = max(u_resolution.y, 1.0) * 0.012;
    vec3 local = wideBlur(uv, radius);
    float l = luma(c);
    float mids = 1.0 - spow(abs(l * 2.0 - 1.0), 2.0);
    c = clamp(c + (c - local) * u_clarity * 1.6 * mids, 0.0, 1.0);
  }

  // Linear-light stage: exposure, white balance.
  if (u_exposure != 0.0 || u_temperature != 0.0 || u_tint != 0.0) {
    vec3 lin = spow(max(c, 0.0), vec3(2.2));
    lin *= exp2(u_exposure * 2.0);
    vec3 wb = vec3(1.0 + 0.28 * u_temperature, 1.0 + 0.04 * u_temperature - 0.22 * u_tint, 1.0 - 0.32 * u_temperature);
    wb *= vec3(1.0 + 0.1 * u_tint, 1.0, 1.0 + 0.1 * u_tint);
    lin *= wb / max(luma(wb), 1e-3);
    c = spow(max(lin, 0.0), vec3(1.0 / 2.2));
  }
  c = clamp(c, 0.0, 1.0);

  // Light: brighten while protecting highlights (or the reverse).
  if (u_lightSensation > 0.0) c = 1.0 - spow(1.0 - c, vec3(1.0 + u_lightSensation * 1.2));
  else if (u_lightSensation < 0.0) c = spow(c, vec3(1.0 - u_lightSensation * 0.9));

  // Brightness: midtone gamma.
  if (u_brightness != 0.0) c = spow(max(c, 0.0), vec3(exp2(-u_brightness * 0.85)));

  // Contrast: around mid grey, softened at the ends.
  if (u_contrast != 0.0) {
    float k = u_contrast > 0.0 ? 1.0 + u_contrast * 1.2 : 1.0 + u_contrast * 0.75;
    vec3 lin = (c - 0.5) * k + 0.5;
    vec3 s = c * c * (3.0 - 2.0 * c);
    c = u_contrast > 0.0 ? mix(lin, s, 0.35 * u_contrast) : lin;
  }
  c = clamp(c, 0.0, 1.0);

  // Tone ranges, driven by luminance masks.
  float L = luma(c);
  if (u_highlights != 0.0) c += u_highlights * 0.32 * smoothstep(0.35, 1.0, L) * (u_highlights > 0.0 ? (1.0 - c) : c);
  if (u_shadows != 0.0) c += u_shadows * 0.38 * spow(1.0 - smoothstep(0.0, 0.65, L), 1.5) * (u_shadows > 0.0 ? (1.0 - c) * 0.9 + 0.1 : c);
  if (u_whites != 0.0) c += u_whites * 0.25 * c * c;
  if (u_blacks != 0.0) c += u_blacks * 0.18 * (1.0 - c) * (1.0 - c);
  c = clamp(c, 0.0, 1.0);

  // Saturation (positive is vibrance-weighted so skin does not burn).
  if (u_saturation != 0.0) {
    float l = luma(c);
    float chroma = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
    float amount = u_saturation > 0.0 ? 1.0 + u_saturation * (1.3 - 0.6 * chroma) : 1.0 + u_saturation;
    c = mix(vec3(l), c, amount);
  }

  if (u_hue != 0.0) c = hueRotate(c, u_hue * PI);
  c = clamp(c, 0.0, 1.0);

  // Fade: lift blacks and soften the top.
  if (u_fade > 0.0) c = mix(c, c * 0.8 + 0.14, u_fade);

  // Vignette.
  if (u_vignette > 0.0) {
    vec2 p = (uv - 0.5) * vec2(aspectRatio(), 1.0) / max(aspectRatio(), 1.0);
    float d = length(p) * 1.414;
    c *= 1.0 - u_vignette * 0.85 * smoothstep(0.35, 1.05, d);
  }

  // Grain: luminance noise strongest in the mids, re-rolled every frame.
  if (u_grain > 0.0) {
    float frame = floor(u_time * 24.0);
    float n = hash12(floor(uv * u_resolution) + frame * 37.0) + hash12(floor(uv * u_resolution) * 1.7 + frame * 11.0) - 1.0;
    float l = luma(c);
    c += n * u_grain * 0.16 * (0.35 + 0.65 * (1.0 - abs(l * 2.0 - 1.0)));
  }

  return vec4(clamp(c, 0.0, 1.0), src.a);
}
`,
};
