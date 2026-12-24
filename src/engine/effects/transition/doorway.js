export default {
  id: "doorway",
  name: "Doorway",
  category: "transition",
  group: "Motion",
  params: [],
  preview: { progress: 0.5 },
  glsl: /* glsl */ `
// The outgoing clip opens like two doors onto the incoming clip.
vec4 apply(vec2 uv) {
  float e = easeInOut(u_progress);
  float h = 0.5 * (1.0 - e);
  float s = 0.6 + 0.4 * e;
  vec2 q = 0.5 + (uv - 0.5) / s;
  vec4 bg = inBounds(q) > 0.5 ? toAt(q) : vec4(0.0, 0.0, 0.0, 1.0);
  bg.rgb *= 0.5 + 0.5 * e;
  float x = -1.0;
  float side = 0.0;
  if (uv.x <= h) { x = uv.x / h; side = 0.0; }
  else if (uv.x >= 1.0 - h) { x = (1.0 - uv.x) / h; side = 1.0; }
  if (x < 0.0) return bg;
  float sy = 1.0 + 0.35 * e * x;
  float y = 0.5 + (uv.y - 0.5) / sy;
  if (y < 0.0 || y > 1.0) return bg;
  float fx = side < 0.5 ? x * 0.5 : 1.0 - x * 0.5;
  vec4 f = fromAt(vec2(fx, y));
  return vec4(f.rgb * (1.0 - 0.45 * e), f.a);
}
`,
};
