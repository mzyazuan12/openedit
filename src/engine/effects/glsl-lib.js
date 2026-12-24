// Shared GLSL helpers, inserted by buildFragmentShader() between the uniform
// declarations and the effect body. Every name here is reserved: effect
// bodies must not redefine them.
//
// Conventions used by every effect:
//   - v_uv is (0,0) at the bottom-left of the output and (1,1) at the top-right.
//   - Input textures must be oriented the same way: texture(u_src, vec2(0.0))
//     is the bottom-left of the picture (upload DOM images / video frames with
//     UNPACK_FLIP_Y_WEBGL = true, or flip v in the vertex stage). "Up" in an
//     effect (rain falling, slide up, heart point) is +y.
//   - Colours are straight (not premultiplied) alpha, nominally sRGB 0..1.

export const GLSL_COMMON = /* glsl */ `
#define PI 3.141592653589793
#define TAU 6.283185307179586

// pow() with the base kept above 0: GPU drivers built with fast math may
// return NaN for pow(0.0, y). Use spow everywhere a base can reach 0.
float spow(float x, float y) { return pow(max(x, 1e-7), y); }
vec3 spow(vec3 x, vec3 y) { return pow(max(x, vec3(1e-7)), y); }

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

// Fract-based hashes (no sin), stable across GPUs.
float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1193, 0.1371, 0.1087));
  q += dot(q, q.yzx + 31.17);
  return fract((q.x + q.y) * q.z);
}
float hash11(float x) { return hash12(vec2(x, x * 1.618 + 0.31)); }
vec2 hash22(vec2 p) { return vec2(hash12(p), hash12(p + vec2(17.31, 5.77))); }

// Smooth value noise and a 4-octave sum, both in 0..1.
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + vec2(11.7, 5.3);
    a *= 0.5;
  }
  return s / 0.9375;
}

vec3 rgb2hsv(vec3 c) {
  float mx = max(c.r, max(c.g, c.b));
  float mn = min(c.r, min(c.g, c.b));
  float d = mx - mn;
  float h = 0.0;
  if (d > 1e-6) {
    if (mx == c.r) h = mod((c.g - c.b) / d, 6.0);
    else if (mx == c.g) h = (c.b - c.r) / d + 2.0;
    else h = (c.r - c.g) / d + 4.0;
    h /= 6.0;
  }
  return vec3(h, mx > 1e-6 ? d / mx : 0.0, mx);
}
vec3 hsv2rgb(vec3 c) {
  vec3 k = clamp(abs(mod(c.x * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return c.z * mix(vec3(1.0), k, c.y);
}

// Rotate a colour around the grey axis (angle in radians). Exact identity at 0.
vec3 hueRotate(vec3 c, float a) {
  const vec3 k = vec3(0.5773502691896258);
  float ca = cos(a);
  float sa = sin(a);
  return c * ca + cross(k, c) * sa + k * dot(k, c) * (1.0 - ca);
}

vec3 saturateColor(vec3 c, float s) { return mix(vec3(luma(c)), c, s); }

mat2 rot2(float a) { float c = cos(a); float s = sin(a); return mat2(c, s, -s, c); }

float aspectRatio() { return u_resolution.x / max(u_resolution.y, 1.0); }
vec2 texel() { return 1.0 / max(u_resolution, vec2(1.0)); }
// uv -> centred coordinates in units of the frame height (circles stay round).
vec2 centered(vec2 uv) { return (uv - 0.5) * vec2(aspectRatio(), 1.0); }
vec2 uncentered(vec2 p) { return p / vec2(aspectRatio(), 1.0) + 0.5; }
float inBounds(vec2 uv) { return step(0.0, uv.x) * step(0.0, uv.y) * step(uv.x, 1.0) * step(uv.y, 1.0); }
// Fold any uv back into 0..1 by mirroring (seamless for zooms and rotations).
vec2 mirrorUV(vec2 uv) { return 1.0 - abs(1.0 - mod(abs(uv), 2.0)); }

// Cubic in-out easing.
float easeInOut(float t) { t = clamp(t, 0.0, 1.0); return t < 0.5 ? 4.0 * t * t * t : 1.0 - spow(-2.0 * t + 2.0, 3.0) * 0.5; }
// 0 at both ends of 0..1, 1 in the middle. Exactly 0 at t = 0 and t = 1.
float bump(float t) { return 4.0 * t * (1.0 - t); }

// Signed distances (negative inside).
float sdRoundBox(vec2 p, vec2 b, float r) {
  r = min(r, min(b.x, b.y));
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
// Heart built from a 45-degree square and two discs; spans about -1..1, point down.
float sdHeart(vec2 p) {
  p = p * 0.86 + vec2(0.0, 0.03);
  p.x = abs(p.x);
  vec2 q = rot2(PI * 0.25) * (p - vec2(0.0, -0.1));
  float box = sdRoundBox(q, vec2(0.5), 0.0);
  vec2 centre = vec2(0.35355, 0.25355);
  float disc = length(p - centre) - 0.5;
  // Measured to the outline only (bottom edge and lobe arc), so a soft edge
  // shows no seams where the two shapes overlap.
  vec2 a = vec2(0.0, -0.80711), b = vec2(0.70711, -0.1);
  float h = clamp(dot(p - a, b - a) / dot(b - a, b - a), 0.0, 1.0);
  float edge = length(p - a - (b - a) * h);
  vec2 d = p - centre;
  float arc = d.x + d.y >= 0.0 ? abs(length(d) - 0.5) : min(length(p - b), length(p - vec2(0.0, 0.60711)));
  return (min(box, disc) < 0.0 ? -1.0 : 1.0) * min(edge, arc) / 0.86;
}
// n-pointed star, outer radius r, inner radius r * inner, first point up.
float sdStar(vec2 p, float r, float n, float inner) {
  float an = PI / n;
  if (dot(p, p) < 1e-12) return -r * inner * cos(an);
  float a = atan(p.x, p.y);
  a = mod(a + an, 2.0 * an) - an;
  vec2 q = length(p) * vec2(abs(sin(a)), cos(a));
  vec2 A = vec2(0.0, r);
  vec2 B = inner * r * vec2(sin(an), cos(an));
  vec2 e = B - A;
  vec2 w = q - A;
  float h = clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
  float d = length(w - e * h);
  return d * sign(e.x * w.y - e.y * w.x);
}
`;

// Extra helpers for transitions (need u_from / u_to).
export const GLSL_TRANSITION = /* glsl */ `
vec4 fromAt(vec2 uv) { return texture(u_from, uv); }
vec4 toAt(vec2 uv) { return texture(u_to, uv); }
// Soft 0->1 reveal of a field v in 0..1 as t goes 0->1, exactly 0 at t = 0 and 1 at t = 1.
float sweep(float t, float v, float soft) { return clamp((t * (1.0 + soft) - v) / soft, 0.0, 1.0); }
`;

// Extra helpers for single-input effects (need u_src).
export const GLSL_SOURCE = /* glsl */ `
vec4 srcAt(vec2 uv) { return texture(u_src, uv); }
`;

// Extra helpers for masks (need the mask uniforms).
export const GLSL_MASK = /* glsl */ `
// uv -> mask space: centred on u_center, rotated by -u_rotation (degrees),
// in units of the frame height so shapes keep their aspect.
vec2 maskSpace(vec2 uv) {
  vec2 p = (uv - u_center) * vec2(aspectRatio(), 1.0);
  return rot2(-radians(u_rotation)) * p;
}
// Half extents of the mask box in mask space.
vec2 maskHalfSize() { return max(u_size * vec2(aspectRatio(), 1.0) * 0.5, vec2(1e-4)); }
// Signed distance -> coverage with feather (u_feather is the soft width in frame heights).
float maskCoverage(float sd) {
  float w = max(u_feather * 0.5, 0.75 / max(u_resolution.y, 1.0));
  return 1.0 - smoothstep(-w, w, sd);
}
`;
