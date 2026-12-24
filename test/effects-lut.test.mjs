import test from "node:test";
import assert from "node:assert/strict";
import { parseCubeLut, lutToStrip, identityLut } from "../src/engine/effects/index.js";
import { sampleLut } from "../src/engine/effects/filter/lut.js";

function cubeText(size, fn, header = "") {
  const lines = [`# test LUT`, `TITLE "Test"`, header, `LUT_3D_SIZE ${size}`, ""];
  for (let b = 0; b < size; b++)
    for (let g = 0; g < size; g++)
      for (let r = 0; r < size; r++) {
        const c = fn(r / (size - 1), g / (size - 1), b / (size - 1));
        lines.push(c.map((x) => x.toFixed(6)).join(" "));
      }
  return lines.join("\r\n");
}

test("parses a 3D .cube in red-fastest order", () => {
  const lut = parseCubeLut(cubeText(3, (r, g, b) => [r, g * 0.5, 1 - b]));
  assert.equal(lut.size, 3);
  assert.equal(lut.title, "Test");
  assert.equal(lut.data.length, 27 * 3);
  // entry (r=2, g=1, b=0) is index (0*3 + 1)*3 + 2 = 5
  assert.deepEqual(Array.from(lut.data.slice(15, 18)).map((x) => +x.toFixed(4)), [1, 0.25, 1]);
  assert.deepEqual(Array.from(lut.data.slice(-3)), [1, 0.5, 0]);
});

test("ignores comments, blank lines and unknown keywords", () => {
  const text = cubeText(2, (r, g, b) => [r, g, b]).replace("LUT_3D_SIZE 2", "LUT_IN_VIDEO_RANGE\n# hi\nLUT_3D_SIZE 2 # trailing");
  const lut = parseCubeLut(text);
  assert.equal(lut.size, 2);
  assert.deepEqual(sampleLut(lut, 0.25, 0.5, 0.75).map((x) => +x.toFixed(6)), [0.25, 0.5, 0.75]);
});

test("rejects malformed files", () => {
  assert.throws(() => parseCubeLut("LUT_3D_SIZE 2\n0 0 0\n"), /expected 8 entries/);
  assert.throws(() => parseCubeLut("0 0 0\n"), /no LUT_3D_SIZE/);
  assert.throws(() => parseCubeLut("LUT_3D_SIZE 2\n0 0 zz\n"), /bad number/);
  assert.throws(() => parseCubeLut(42), TypeError);
});

test("expands 1D LUTs to a 33^3 cube", () => {
  const lines = ["LUT_1D_SIZE 3", "0 0 0", "0.25 0.5 0.75", "1 1 1"];
  const lut = parseCubeLut(lines.join("\n"));
  assert.equal(lut.size, 33);
  const out = sampleLut(lut, 0.5, 0.5, 0.5);
  assert.deepEqual(out.map((x) => +x.toFixed(4)), [0.25, 0.5, 0.75]);
});

test("resamples a non-unit DOMAIN to 0..1 inputs", () => {
  // Grid spans 0..2 and stores the input value: so after resampling to 0..1
  // the LUT must map x -> x (for x in 0..1).
  const text = cubeText(5, (r, g, b) => [r * 2, g * 2, b * 2], "DOMAIN_MIN 0 0 0\nDOMAIN_MAX 2 2 2");
  const lut = parseCubeLut(text);
  for (const x of [0, 0.3, 0.5, 1]) {
    const v = sampleLut(lut, x, x, x);
    for (const c of v) assert.ok(Math.abs(c - x) < 1e-5, `${x} -> ${c}`);
  }
});

test("lutToStrip packs tiles: blue picks the tile, red is x, green is y", () => {
  const lut = parseCubeLut(cubeText(4, (r, g, b) => [r, g, b]));
  const s = lutToStrip(lut);
  assert.equal(s.width, 16);
  assert.equal(s.height, 4);
  assert.equal(s.cols, 4);
  assert.equal(s.rgba.length, 16 * 4 * 4);
  const px = (x, y) => Array.from(s.rgba.slice((y * s.width + x) * 4, (y * s.width + x) * 4 + 4));
  // blue index 2, red 1, green 3 -> tile 2 at x = 8 + 1, y = 3
  assert.deepEqual(px(9, 3), [85, 255, 170, 255]);
  assert.deepEqual(px(0, 0), [0, 0, 0, 255]);
  assert.deepEqual(px(15, 3), [255, 255, 255, 255]);
});

test("lutToStrip wraps into a grid when the strip would be too wide", () => {
  const lut = identityLut(33);
  const strip = lutToStrip(lut);
  assert.equal(strip.width, 33 * 33);
  assert.equal(strip.cols, 33);
  const grid = lutToStrip(lut, { maxWidth: 200 });
  assert.equal(grid.cols, 6);
  assert.equal(grid.width, 6 * 33);
  assert.equal(grid.height, Math.ceil(33 / 6) * 33);
  // blue 7 -> tile column 1, row 1; red 32, green 0 -> x = 33 + 32, y = 33
  const o = (33 * grid.width + 65) * 4;
  assert.deepEqual(Array.from(grid.rgba.slice(o, o + 3)), [255, 0, Math.round((7 / 32) * 255)]);
  const big = lutToStrip(identityLut(65));
  assert.ok(big.width <= 4096 && big.height <= 4096);
});
