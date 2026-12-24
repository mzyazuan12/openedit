// The colour pipeline of one clip or adjustment layer, as an ordered list of
// passes: curves, primary wheels, log wheels, basic, sharpen + grain +
// vignette, dehaze/backlight, HSL, clarity, LUT, colour correction, colour
// match, auto adjust. A pass appears only when it would change the picture.
//
// segment.adjust holds the flat Basic sliders plus the optional groups
//   dehaze, backlight                      0..100
//   off      { basic, hsl, curves, wheels, lut }   group switched off
//   curves   { all, red, green, blue }     flat Bezier vertex lists
//   wheels   { intensity, primary, log, rangeDown, rangeUp }
//   hsl      { red: { h, s, l }, ..., picks: [{ color, h, s, l }] }
//   lut      { materialId, intensity, protectSkin }
//   correct  { on, intensity, values }
//   match    { on, intensity, source: { mean, std }, target: { mean, std } }
//   auto     { on, intensity, black, white, gamma }
//   mask     a mask object (see the compositor); limits where the result shows

import { hasCurves, curvesTexture, hasHsl, hslTexture, hasPrimary, hasLog, primaryUniforms, logUniforms } from "./_math.js";

export const BASIC_KEYS = ["brightness", "contrast", "saturation", "exposure", "lightSensation", "temperature", "tint", "hue", "highlights", "shadows", "whites", "blacks", "fade"];
export const DETAIL_KEYS = ["sharpen", "grain", "vignette"];

const nonZero = (v) => Math.abs(Number(v) || 0) > 1e-6;
const pick = (source, keys) => Object.fromEntries(keys.map((k) => [k, source[k] || 0]));
const zeros = () => Object.fromEntries([...BASIC_KEYS, ...DETAIL_KEYS, "clarity"].map((k) => [k, 0]));

function adjustPass(values) {
  return { category: "adjust", id: "adjust", params: { ...zeros(), ...values } };
}

export function colorPlan(adjust) {
  if (!adjust) return [];
  const off = adjust.off || {};
  const passes = [];
  if (!off.curves && hasCurves(adjust.curves)) {
    passes.push({ category: "color", id: "curves", params: {}, textures: [{ uniform: "u_curves", key: `curves:${JSON.stringify(adjust.curves)}`, build: () => curvesTexture(adjust.curves) }] });
  }
  const wheels = adjust.wheels;
  if (!off.wheels && wheels) {
    const params = { intensity: wheels.intensity ?? 100 };
    if (params.intensity > 0 && hasPrimary(wheels)) passes.push({ category: "color", id: "wheels", params, uniforms: primaryUniforms(wheels) });
    if (params.intensity > 0 && hasLog(wheels)) passes.push({ category: "color", id: "logwheels", params, uniforms: logUniforms(wheels) });
  }
  if (!off.basic) {
    if (BASIC_KEYS.some((k) => nonZero(adjust[k]))) passes.push(adjustPass(pick(adjust, BASIC_KEYS)));
    if (DETAIL_KEYS.some((k) => nonZero(adjust[k]))) passes.push(adjustPass(pick(adjust, DETAIL_KEYS)));
    if (nonZero(adjust.dehaze) || nonZero(adjust.backlight)) passes.push({ category: "color", id: "dehaze", params: { dehaze: adjust.dehaze || 0, backlight: adjust.backlight || 0 } });
  }
  if (!off.hsl && hasHsl(adjust.hsl)) {
    passes.push({ category: "color", id: "hsl", params: {}, textures: [{ uniform: "u_hsl", key: `hsl:${JSON.stringify(adjust.hsl)}`, build: () => hslTexture(adjust.hsl) }] });
  }
  if (!off.basic && nonZero(adjust.clarity)) passes.push(adjustPass({ clarity: adjust.clarity }));
  const lut = adjust.lut;
  if (!off.lut && lut?.materialId && (lut.intensity ?? 100) > 0) {
    passes.push({ category: "color", id: "lut", params: { intensity: lut.intensity ?? 100, protect: Boolean(lut.protectSkin) }, lutMaterial: lut.materialId });
  }
  const correct = adjust.correct;
  if (correct?.on && correct.values) {
    const k = (correct.intensity ?? 80) / 80;
    const values = Object.fromEntries(Object.entries(correct.values).map(([key, v]) => [key, Math.max(-100, Math.min(100, v * k))]));
    if (Object.values(values).some(nonZero)) passes.push(adjustPass(values));
  }
  const match = adjust.match;
  if (match?.on && match.source && match.target && (match.intensity ?? 85) > 0) {
    passes.push({
      category: "color",
      id: "match",
      params: { intensity: match.intensity ?? 85 },
      uniforms: { u_srcMean: match.source.mean, u_srcStd: match.source.std, u_dstMean: match.target.mean, u_dstStd: match.target.std },
    });
  }
  const auto = adjust.auto;
  if (auto?.on && auto.black && (auto.intensity ?? 100) > 0) {
    passes.push({ category: "color", id: "levels", params: { intensity: auto.intensity ?? 100 }, uniforms: { u_black: auto.black, u_white: auto.white, u_gamma: auto.gamma } });
  }
  return passes;
}
