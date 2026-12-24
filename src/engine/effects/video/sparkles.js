export default {
  id: "sparkles",
  name: "Sparkles",
  category: "video",
  group: "Light",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 70, scale: 0.01 },
    { key: "speed", label: "Speed", type: "range", min: 0, max: 100, step: 1, default: 50, scale: 0.01 },
    { key: "color", label: "Color", type: "color", default: "#fff4d6" },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  vec2 p = uv * vec2(aspectRatio(), 1.0) * 9.0;
  vec3 add = vec3(0.0);
  for (int j = 0; j < 2; j++) {
    vec2 q = p * (1.0 + float(j) * 0.7) + float(j) * 13.1;
    vec2 cell = floor(q);
    for (int dy = -1; dy <= 1; dy++)
      for (int dx = -1; dx <= 1; dx++) {
        vec2 cc = cell + vec2(float(dx), float(dy));
        float h = hash12(cc + 0.5);
        if (h < 0.45) continue;
        vec2 c = cc + hash22(cc) * 0.8 + 0.1;
        vec2 d = q - c;
        float phase = u_time * (0.6 + u_speed * 3.0) + h * 20.0;
        float tw = spow(max(0.0, sin(phase)), 6.0);
        float s = 0.2 + 0.5 * hash12(cc * 1.3);
        vec2 r = rot2(0.6 + h) * d;
        float star = exp(-abs(d.x) * 40.0 / s) * exp(-abs(d.y) * 3.0 / s) + exp(-abs(d.y) * 40.0 / s) * exp(-abs(d.x) * 3.0 / s);
        star += 0.5 * (exp(-abs(r.x) * 60.0 / s) * exp(-abs(r.y) * 6.0 / s) + exp(-abs(r.y) * 60.0 / s) * exp(-abs(r.x) * 6.0 / s));
        star += exp(-dot(d, d) * 200.0 / s);
        add += u_color * star * tw;
      }
  }
  vec3 col = 1.0 - (1.0 - src.rgb) * (1.0 - clamp(add * u_intensity, 0.0, 1.0));
  return vec4(col, src.a);
}
`,
};
