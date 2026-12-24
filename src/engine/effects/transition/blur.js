export default {
  id: "blur",
  name: "Blur",
  category: "transition",
  group: "Distort",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float p = u_progress;
  float r = bump(p) * 0.045;
  vec4 a = vec4(0.0);
  vec4 b = vec4(0.0);
  for (int i = 0; i < 24; i++) {
    float fi = float(i);
    float ang = fi * 2.399963;
    float rad = sqrt((fi + 0.5) / 24.0) * r;
    vec2 o = vec2(cos(ang), sin(ang)) * rad / vec2(aspectRatio(), 1.0);
    a += fromAt(uv + o);
    b += toAt(uv + o);
  }
  return mix(a / 24.0, b / 24.0, smoothstep(0.3, 0.7, p));
}
`,
};
