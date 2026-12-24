export default {
  id: "glitch",
  name: "Glitch",
  category: "video",
  group: "Glitch",
  params: [
    { key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 60, scale: 0.01 },
    { key: "speed", label: "Speed", type: "range", min: 0, max: 100, step: 1, default: 50, scale: 0.01 },
  ],
  preview: { time: 1.25 },
  glsl: /* glsl */ `
vec4 apply(vec2 uv) {
  float t = floor(u_time * (6.0 + u_speed * 20.0));
  float k = u_intensity;
  float burst = step(0.55, hash11(t * 3.1));
  float row = floor(uv.y * 32.0);
  float on = step(0.7, hash12(vec2(row * 1.7, t + 3.0)));
  float shift = (hash12(vec2(row, t)) - 0.5) * 0.16 * k * on * (0.25 + 0.75 * burst);
  vec2 q = vec2(uv.x + shift, uv.y);
  vec2 blk = floor(uv * vec2(10.0, 16.0));
  if (hash12(blk + t) > 1.0 - 0.1 * k * burst) q += (hash22(blk + t) - 0.5) * 0.12;
  float ca = 0.012 * k * (0.4 + burst);
  vec4 c = srcAt(q);
  c.r = srcAt(q + vec2(ca, 0.0)).r;
  c.b = srcAt(q - vec2(ca, 0.0)).b;
  float line = step(0.5, hash12(vec2(floor(uv.y * u_resolution.y / 2.0), t)));
  c.rgb *= 1.0 - 0.18 * k * line * burst;
  if (hash12(blk * 1.9 + t) > 1.0 - 0.03 * k * burst) c.rgb = vec3(c.g, c.b, c.r);
  return c;
}
`,
};
