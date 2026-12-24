// Motion blur for movement inside the video: a gradient-based optical flow
// estimate between the previous frame and this one, then a blur along it.

export default {
  id: "flowblur",
  name: "Motion blur",
  category: "motion",
  group: "Motion",
  params: [
    { key: "amount", label: "Blur", type: "range", min: 0, max: 100, step: 1, default: 50, scale: 0.01 },
    { key: "blend", label: "Blend", type: "range", min: 0, max: 100, step: 1, default: 100, scale: 0.01 },
    { key: "direction", label: "Direction", type: "select", options: ["both", "forward", "backward"], default: "both" },
  ],
  uniforms: [{ name: "u_prev", type: "sampler2D" }],
  glsl: /* glsl */ `
float lumaPrev(vec2 uv) { return luma(texture(u_prev, uv).rgb); }
float lumaNow(vec2 uv) { return luma(srcAt(uv).rgb); }

// Flow in pixels from the previous frame to this one, at one window scale.
vec2 flowAt(vec2 uv, float spacing, vec2 guess) {
  vec2 t = texel() * spacing;
  float xx = 0.0, yy = 0.0, xy = 0.0, xt = 0.0, yt = 0.0;
  for (int j = -2; j <= 2; j++) {
    for (int i = -2; i <= 2; i++) {
      vec2 p = uv + vec2(float(i), float(j)) * t;
      vec2 q = p - guess * texel();
      float ix = 0.5 * (lumaPrev(q + vec2(t.x, 0.0)) - lumaPrev(q - vec2(t.x, 0.0)));
      float iy = 0.5 * (lumaPrev(q + vec2(0.0, t.y)) - lumaPrev(q - vec2(0.0, t.y)));
      float it = lumaNow(p) - lumaPrev(q);
      xx += ix * ix; yy += iy * iy; xy += ix * iy; xt += ix * it; yt += iy * it;
    }
  }
  float det = xx * yy - xy * xy + 1e-5;
  vec2 d = -vec2(yy * xt - xy * yt, xx * yt - xy * xt) / det;
  return guess + clamp(d, vec2(-1.5), vec2(1.5)) * spacing;
}

vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  vec2 v = flowAt(uv, 8.0, vec2(0.0));
  v = flowAt(uv, 4.0, v);
  v = flowAt(uv, 2.0, v);
  float limit = 0.06 * u_resolution.y;
  float len = length(v);
  if (len < 0.35) return src;
  v *= min(1.0, limit / len);
  vec2 step = v * texel() * u_amount * 1.6;
  vec4 sum = vec4(0.0);
  const int N = 16;
  for (int i = 0; i < N; i++) {
    float f = float(i) / float(N - 1);
    // Direction: 0 both, 1 forward, 2 backward.
    float o = u_direction < 0.5 ? f - 0.5 : (u_direction < 1.5 ? f : -f);
    sum += srcAt(uv + step * o);
  }
  return mix(src, sum / float(N), u_blend);
}
`,
};
