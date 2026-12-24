export default {
  id: "tilt-shift",
  name: "Tilt Shift",
  category: "video",
  group: "Basic",
  params: [
    { key: "intensity", label: "Blur", type: "range", min: 0, max: 100, step: 1, default: 60, scale: 0.01 },
    { key: "focus", label: "Focus height", type: "range", min: 0, max: 100, step: 1, default: 50, scale: 0.01 },
    { key: "band", label: "Focus band", type: "range", min: 5, max: 80, step: 1, default: 25, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float d = max(abs(uv.y - u_focus) - u_band * 0.5, 0.0);
  float r = u_intensity * 0.05 * smoothstep(0.0, 0.25, d);
  vec4 s = vec4(0.0);
  for (int i = 0; i < 24; i++) {
    float fi = float(i);
    float a = fi * 2.399963;
    vec2 o = vec2(cos(a), sin(a)) * sqrt((fi + 0.5) / 24.0) * r / vec2(aspectRatio(), 1.0);
    s += srcAt(uv + o);
  }
  s /= 24.0;
  return vec4(saturateColor(s.rgb, 1.0 + 0.35 * u_intensity), s.a);
}
`,
};
