// Builds a procedural colour "look" (filter) from a small grading recipe.
// Every look has one param, "intensity" (0..100, default 80), which maps onto
// the standard u_intensity uniform and mixes original -> graded. At 0 the
// filter is an exact identity.
//
// Recipe fields (all optional), applied in this order:
//   exposure     stops, in linear light
//   temp, tint   white balance, -1..1, in linear light
//   mixer        3x3 channel mixer rows [[rr,rg,rb],[gr,gg,gb],[br,bg,bb]]
//   lift, gamma, gain   per channel [r,g,b]: c = spow(gain*c + lift*(1-c), 1/gamma)
//   contrast     -1..1 linear contrast around pivot (default 0.45)
//   curve        0..1 S-curve strength (negative flattens)
//   roll         0..1 highlight roll-off
//   hue          degrees of hue rotation
//   saturation   multiplier (1 = unchanged), vibrance 0..1 (boosts dull colours)
//   keepHue      { hue: 0..1, width: 0..0.5 } everything else goes grey (spot colour)
//   mono         [wr,wg,wb] black & white mix weights
//   duo          [[dark rgb], [light rgb]] maps luminance onto a two-colour ramp, amount duoAmount (default 1)
//   bleach       0..1 bleach-bypass (luminance overlay, desaturate)
//   shadows, highlights  [r,g,b] split-toning colours with shadowsAmount / highlightsAmount
//   fade         0..1 lifted blacks
//   vignette     0..1
//   grain        0..1 (animated with u_time)

const f = (x) => {
  const n = Number(x);
  if (!Number.isFinite(n)) throw new Error(`bad number in look: ${x}`);
  const s = String(Math.round(n * 1e6) / 1e6);
  return /[.e]/.test(s) ? s : `${s}.0`;
};
const v3 = (a) => `vec3(${f(a[0])}, ${f(a[1])}, ${f(a[2])})`;

export function lookGlsl(r) {
  const s = [];
  if (r.exposure || r.temp || r.tint) {
    s.push(`{ vec3 lin = spow(max(c, 0.0), vec3(2.2));`);
    if (r.exposure) s.push(`  lin *= ${f(Math.pow(2, r.exposure))};`);
    if (r.temp || r.tint) {
      const t = r.temp || 0;
      const g = r.tint || 0;
      s.push(`  vec3 wb = vec3(${f(1 + 0.28 * t + 0.1 * g)}, ${f(1 + 0.04 * t - 0.22 * g)}, ${f(1 - 0.32 * t + 0.1 * g)});`);
      s.push(`  lin *= wb / luma(wb);`);
    }
    s.push(`  c = spow(max(lin, 0.0), vec3(${f(1 / 2.2)})); }`);
  }
  if (r.mixer) {
    const m = r.mixer;
    s.push(`c = vec3(dot(c, ${v3(m[0])}), dot(c, ${v3(m[1])}), dot(c, ${v3(m[2])}));`);
  }
  if (r.lift || r.gamma || r.gain) {
    const lift = r.lift || [0, 0, 0];
    const gain = r.gain || [1, 1, 1];
    const gamma = r.gamma || [1, 1, 1];
    s.push(`c = spow(max(${v3(gain)} * c + ${v3(lift)} * (1.0 - c), 0.0), vec3(${f(1 / gamma[0])}, ${f(1 / gamma[1])}, ${f(1 / gamma[2])}));`);
  }
  s.push(`c = clamp(c, 0.0, 1.0);`);
  if (r.contrast) s.push(`c = clamp((c - ${f(r.pivot ?? 0.45)}) * ${f(1 + r.contrast)} + ${f(r.pivot ?? 0.45)}, 0.0, 1.0);`);
  if (r.curve) s.push(`c = mix(c, c * c * (3.0 - 2.0 * c), ${f(r.curve)});`);
  if (r.roll) s.push(`c = c / (1.0 + c * ${f(r.roll)}) * ${f(1 + r.roll)};`);
  if (r.hue) s.push(`c = clamp(hueRotate(c, ${f((r.hue * Math.PI) / 180)}), 0.0, 1.0);`);
  if (r.saturation !== undefined && r.saturation !== 1) s.push(`c = clamp(mix(vec3(luma(c)), c, ${f(r.saturation)}), 0.0, 1.0);`);
  if (r.vibrance) {
    s.push(`{ float ch = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));`);
    s.push(`  c = clamp(mix(vec3(luma(c)), c, 1.0 + ${f(r.vibrance)} * (1.0 - ch) * 1.5), 0.0, 1.0); }`);
  }
  if (r.keepHue) {
    s.push(`{ vec3 hsv = rgb2hsv(c); float dh = abs(fract(hsv.x - ${f(r.keepHue.hue)} + 0.5) - 0.5);`);
    s.push(`  float keep = (1.0 - smoothstep(${f(r.keepHue.width * 0.6)}, ${f(r.keepHue.width)}, dh)) * smoothstep(0.12, 0.3, hsv.y);`);
    s.push(`  c = mix(vec3(luma(c)), c, keep); }`);
  }
  if (r.mono) {
    const w = r.mono;
    const sum = w[0] + w[1] + w[2];
    s.push(`c = vec3(clamp(dot(c, ${v3(w.map((x) => x / sum))}), 0.0, 1.0));`);
  }
  if (r.bleach) {
    s.push(`{ float l = luma(c); vec3 o = mix(2.0 * c * l, 1.0 - 2.0 * (1.0 - c) * (1.0 - l), step(0.5, l));`);
    s.push(`  c = mix(c, mix(vec3(l), o, 0.55), ${f(r.bleach)}); }`);
  }
  if (r.duo) {
    s.push(`c = mix(c, mix(${v3(r.duo[0])}, ${v3(r.duo[1])}, smoothstep(0.0, 1.0, luma(c))), ${f(r.duoAmount ?? 1)});`);
  }
  if (r.shadows || r.highlights) {
    s.push(`{ float l = luma(c);`);
    if (r.shadows) s.push(`  c += (${v3(r.shadows)} - 0.5) * ${f(r.shadowsAmount ?? 0.3)} * (1.0 - smoothstep(0.0, 0.6, l));`);
    if (r.highlights) s.push(`  c += (${v3(r.highlights)} - 0.5) * ${f(r.highlightsAmount ?? 0.3)} * smoothstep(0.4, 1.0, l);`);
    s.push(`  c = clamp(c, 0.0, 1.0); }`);
  }
  if (r.fade) s.push(`c = c * ${f(1 - r.fade * 0.22)} + ${f(r.fade * 0.16)};`);
  if (r.vignette) {
    s.push(`{ vec2 q = (uv - 0.5) * vec2(aspectRatio(), 1.0) / max(aspectRatio(), 1.0);`);
    s.push(`  c *= 1.0 - ${f(r.vignette * 0.8)} * smoothstep(0.3, 1.0, length(q) * 1.414); }`);
  }
  if (r.grain) {
    s.push(`{ vec2 g = floor(uv * u_resolution) + floor(u_time * 24.0) * 41.0;`);
    s.push(`  c += (hash12(g) + hash12(g * 1.37 + 3.1) - 1.0) * ${f(r.grain * 0.12)}; }`);
  }
  return `vec3 lookGrade(vec3 c, vec2 uv) {
  ${s.join("\n  ")}
  return clamp(c, 0.0, 1.0);
}

vec4 apply(vec2 uv) {
  vec4 src = srcAt(uv);
  vec3 g = lookGrade(clamp(src.rgb, 0.0, 1.0), uv);
  return vec4(mix(src.rgb, g, u_intensity), src.a);
}
`;
}

export function look(id, name, group, recipe, extra = {}) {
  return {
    id,
    name,
    category: "filter",
    group,
    params: [{ key: "intensity", label: "Intensity", type: "range", min: 0, max: 100, step: 1, default: 80, scale: 0.01 }],
    recipe,
    glsl: lookGlsl(recipe),
    ...extra,
  };
}
