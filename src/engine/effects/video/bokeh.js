export default {
  id: "bokeh",
  name: "Bokeh Lights",
  category: "video",
  group: "Light",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 70, scale: 0.01 },
    { key: "speed", label: "Speed", type: "range", min: 0, max: 100, step: 1, default: 30, scale: 0.01 },
    { key: "size", label: "Size", type: "range", min: 10, max: 100, step: 1, default: 50, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  vec2 p = uv * vec2(aspectRatio(), 1.0);
  vec3 add = vec3(0.0);
  float t = u_time * (0.02 + u_speed * 0.15);
  for (int i = 0; i < 28; i++) {
    float fi = float(i);
    vec2 h = hash22(vec2(fi, 3.7));
    vec2 c = vec2(h.x * aspectRatio(), fract(h.y + t * (0.4 + 0.6 * hash11(fi * 1.7))));
    c.x += sin(t * 6.0 + fi) * 0.03;
    float r = (0.02 + 0.07 * hash11(fi * 9.1)) * (0.4 + u_size);
    float d = length(p - c);
    float disc = 1.0 - smoothstep(r * 0.88, r, d);
    float rim = smoothstep(r * 0.6, r * 0.95, d) * disc;
    float tw = 0.6 + 0.4 * sin(u_time * 2.0 + fi * 1.3);
    vec3 tint = hsv2rgb(vec3(0.02 + 0.14 * hash11(fi * 5.3), 0.55, 1.0));
    add += tint * (disc * 0.22 + rim * 0.2) * tw;
  }
  vec3 col = src.rgb * (1.0 - 0.25 * u_intensity);
  col = 1.0 - (1.0 - col) * (1.0 - clamp(add * u_intensity, 0.0, 1.0));
  return vec4(col, src.a);
}
`,
};
