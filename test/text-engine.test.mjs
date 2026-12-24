import test from "node:test";
import assert from "node:assert/strict";
import { arcLayout, fitSize, tokenize, verticalLayout, wrapText, applyCase, wordRanges } from "../src/engine/captions/layout.js";
import { maxCharsFor, splitText, wrapCaption } from "../src/engine/captions/language.js";
import { renderText, setCanvasFactory, layoutBlock } from "../src/engine/text.js";
import { TEXT_TEMPLATES, layoutTemplate, layerState, templateDefaults } from "../src/engine/captions/templates.js";
import { TEXT_EFFECTS, STYLE_PRESETS, applyPreset } from "../src/engine/captions/effects.js";
import { BUBBLES } from "../src/engine/captions/bubbles.js";
import { TEXT_IN, TEXT_OUT, TEXT_LOOP, CAPTION_ANIMATIONS, unitTransform, activeTextAnimations, wordStates } from "../src/engine/captions/animations.js";

// A canvas that records fillText calls; glyphs are half an em wide.
const log = [];
function fakeCanvas() {
  let font = "400 10px x";
  const context = new Proxy({}, {
    get(target, name) {
      if (name === "font") return font;
      if (name === "measureText") return (text) => ({ width: [...text].length * 0.5 * Number(/(\d+(\.\d+)?)px/.exec(font)[1]) });
      if (name === "createLinearGradient" || name === "createRadialGradient") return () => ({ addColorStop() {} });
      if (name === "fillText") return (text, x, y) => log.push({ text, x, y, fill: target.fillStyle, alpha: target.globalAlpha });
      if (name in target) return target[name];
      return () => {};
    },
    set(target, name, value) {
      if (name === "font") font = value;
      else target[name] = value;
      return true;
    },
  });
  return { width: 0, height: 0, getContext: () => context };
}
setCanvasFactory(fakeCanvas);

const measure = (s) => [...s].length * 10;
const layer = (material, segment = {}, extra = {}) => ({ material: { kind: "text", ...material }, segment: { duration: 3e6, ...segment }, local: 1e6, progress: 0.33, ...extra });

test("wrapping by width, characters and CJK", () => {
  assert.deepEqual(wrapText("aaa bbb ccc", { measure, maxWidth: 75 }).map((l) => l.text), ["aaa bbb", "ccc"]);
  assert.deepEqual(wrapText("aaa bbb ccc", { measure, maxChars: 4 }).map((l) => l.text), ["aaa", "bbb", "ccc"]);
  assert.deepEqual(wrapText("一二三四五", { measure, maxWidth: 30 }).map((l) => l.text), ["一二三", "四五"]);
  assert.deepEqual(wrapText("a\n\nb", { measure }).map((l) => l.text), ["a", "", "b"]);
  // Closing punctuation never starts a line.
  assert.deepEqual(wrapText("一二三。四", { measure, maxWidth: 30 }).map((l) => l.text), ["一二三。", "四"]);
});

test("tokens map to timed words, also across CJK characters", () => {
  const words = [{ text: "今天" }, { text: "天气" }];
  assert.deepEqual(tokenize("今天天气", words).map((t) => t.word), [0, 0, 1, 1]);
  assert.deepEqual(wordRanges("Hello, hello world", [{ text: "hello" }, { text: "Hello," }, { text: "world." }]), [{ start: 0, end: 5 }, { start: 7, end: 12 }, { start: 13, end: 18 }]);
  assert.equal(applyCase("don't stop-now", "title"), "Don't Stop-Now");
});

test("curve, vertical and auto-fit maths", () => {
  const up = arcLayout([10, 10, 10], 90);
  assert.ok(up[0].x < 0 && up[2].x > 0 && up[1].y < up[0].y, "positive angle arches upward");
  assert.ok(up[0].rot < 0 && up[2].rot > 0);
  const down = arcLayout([10, 10, 10], -90);
  assert.ok(down[1].y > down[0].y);
  assert.deepEqual(arcLayout([10, 10], 0).map((p) => [p.x, p.y]), [[-5, 0], [5, 0]]);
  // A full circle puts the two ends next to each other.
  const circle = arcLayout(new Array(36).fill(10), 360);
  assert.ok(Math.hypot(circle[0].x - circle[35].x, circle[0].y - circle[35].y) < 11);
  const v = verticalLayout("ab\nc", { advance: 10, columnWidth: 12, valign: "bottom" });
  assert.equal(v.height, 20);
  assert.equal(v.width, 24);
  assert.ok(v.glyphs[2].x > v.glyphs[0].x && v.glyphs[2].y === 5);
  const fitted = fitSize(100, { width: 200, height: 100 }, (px) => ({ width: px * 5, height: px }));
  assert.ok(Math.abs(fitted - 40) < 1);
});

test("caption line limits and splitting", () => {
  assert.deepEqual(["zh-CN", "ja", "en", "uk"].map(maxCharsFor), [15, 32, 55, 60]);
  const parts = splitText("This is the first sentence. And here is a much longer second sentence, which needs to be split into more than one caption line.", "en", 40);
  assert.equal(parts[0], "This is the first sentence.");
  assert.ok(parts.every((p) => p.length <= 40), JSON.stringify(parts));
  const two = wrapCaption("one two three four five six seven eight nine ten eleven", "en", 30);
  assert.equal(two.split("\n").length, 2);
  assert.equal(two.replace("\n", " "), "one two three four five six seven eight nine ten eleven");
});

test("legacy styles keep their pixel meaning and CapCut units work", () => {
  const legacy = layoutBlock({ style: { align: "center", lineHeight: 1.5, letterSpacing: 10, font: "x" }, text: "ab\ncd", px: 100 });
  assert.equal(legacy.width, 110);
  assert.equal(legacy.height, 300);
  const units = layoutBlock({ style: { align: "left", charSpacing: 50, lineSpacing: 30, font: "x" }, text: "ab", px: 100 });
  assert.equal(units.width, 150);
  assert.equal(units.height, 150);
});

test("renders text in every style, preset, bubble, curve and animation", () => {
  const words = [{ start: 0, end: 5e5, text: "Hello" }, { start: 5e5, end: 2e6, text: "there" }];
  for (const preset of [...TEXT_EFFECTS, ...STYLE_PRESETS]) {
    const out = renderText(layer({ text: "Hello there", style: applyPreset({ size: 80 }, preset) }), 0.5);
    assert.ok(out.width > 0 && out.height > 0, preset.id);
  }
  for (const bubble of BUBBLES) assert.ok(renderText(layer({ text: "Hi", style: { bubble: { id: bubble.id } } }), 1).width > 0, bubble.id);
  for (const style of [{ curve: { shape: "arc", angle: 180 } }, { curve: { shape: "wave", angle: 90 } }, { vertical: true, valign: "middle" }, { underline: true, box: { w: 0.2, h: 0.1 }, autoFit: true }, { background: { units: "cc", style: "lines" } }]) {
    assert.ok(renderText(layer({ text: "Hello there\nfriend", sub: "bonjour", style }), 1).height > 0);
  }
  for (const [kind, list] of [["in", TEXT_IN], ["out", TEXT_OUT], ["loop", TEXT_LOOP]]) {
    for (const anim of list) for (const local of [0, 4e5, 2.9e6]) assert.ok(renderText(layer({ text: "Hello there" }, { textAnim: { [kind]: { id: anim.id } } }, { local }), 0.3).width > 0, anim.id);
  }
  for (const anim of CAPTION_ANIMATIONS) {
    for (const local of [0, 6e5, 2.5e6]) assert.ok(renderText(layer({ text: "Hello there", keywords: ["there"] }, { words, captionAnim: { id: anim.id } }, { local }), 0.3).width > 0, anim.id);
    assert.ok(renderText(layer({ text: "no timings here" }, { captionAnim: { id: anim.id } }), 0.3).width > 0);
  }
});

test("spoken word colouring, word reveal and typewriter reveal", () => {
  const words = [{ start: 0, end: 5e5, text: "one" }, { start: 5e5, end: 1e6, text: "two" }];
  const drawn = (material, segment, extra) => {
    log.length = 0;
    renderText(layer(material, segment, extra), 0.77);
    return log.map((l) => [l.text, l.fill]);
  };
  const lit = drawn({ text: "one two", style: { highlight: "#ff0000" } }, { words }, { local: 6e5 });
  assert.deepEqual(lit.map((l) => l[1]), ["rgba(255,255,255,1)", "rgba(255,0,0,1)"]);
  // Splitting or trimming moves sourceStart; word times follow it.
  const trimmed = drawn({ text: "one two", style: { highlight: "#00ff00" } }, { words, sourceStart: 5e5 }, { local: 0 });
  assert.equal(trimmed[1][1], "rgba(0,255,0,1)");
  assert.deepEqual(drawn({ text: "one two" }, { words, captionAnim: { id: "word-reveal" } }, { local: 1e5 }).map((l) => l[0]), ["one"]);
  assert.equal(drawn({ text: "abcdef" }, {}, { reveal: 0.5 }).map((l) => l[0]).join(""), "abc");
});

test("text animations start hidden and settle at identity", () => {
  for (const anim of TEXT_IN) {
    const active = activeTextAnimations({ duration: 3e6, textAnim: { in: { id: anim.id, duration: 1e6 } } }, 0);
    assert.equal(active.length, 1);
    assert.ok(unitTransform(active, 3, 8).alpha < 0.05 || unitTransform(active, 3, 8).scale < 0.05, `${anim.id} should start hidden`);
    const done = unitTransform([{ ...active[0], p: 1 }], 7, 8);
    assert.ok(Math.abs(done.dx) < 1e-6 && Math.abs(done.dy) < 1e-6 && Math.abs(done.scale - 1) < 1e-6 && done.alpha === 1, anim.id);
  }
  for (const anim of TEXT_OUT) {
    const start = unitTransform([{ def: anim, p: 0 }], 0, 5);
    const end = unitTransform([{ def: anim, p: 1 }], 0, 5);
    assert.ok(start.alpha > 0.99, `${anim.id} starts visible`);
    assert.ok(end.alpha < 0.05 || end.scale < 0.05, `${anim.id} ends hidden`);
  }
  assert.deepEqual(wordStates([{ start: 0, end: 10 }, { start: 20, end: 30 }], 25), [{ state: "spoken", progress: 1 }, { state: "active", progress: 0.5 }]);
});

test("templates: at least 20, valid fields, layout and animation", () => {
  assert.ok(TEXT_TEMPLATES.length >= 20);
  assert.equal(new Set(TEXT_TEMPLATES.map((t) => t.id)).size, TEXT_TEMPLATES.length);
  for (const tpl of TEXT_TEMPLATES) {
    const keys = new Set(tpl.fields.map((f) => f.key));
    for (const item of tpl.layers) if (item.type === "text") assert.ok(keys.has(item.field), `${tpl.id} ${item.field}`);
    assert.equal(tpl.layers.filter((l) => l.type === "text").length, tpl.fields.length, tpl.id);
    const { items, bounds } = layoutTemplate(tpl, templateDefaults(tpl), (item, value) => ({ width: value.length * item.size * 0.5, height: item.size * 1.2 }));
    for (const { box } of items) assert.ok([box.x, box.y, box.w, box.h].every(Number.isFinite), tpl.id);
    assert.ok(bounds.x1 - bounds.x0 <= 1920 && bounds.y1 - bounds.y0 <= 1080, tpl.id);
    for (const local of [0, 5e5, 2e6, 2.95e6]) {
      const out = renderText(layer({ text: "", template: { id: tpl.id, fields: {} } }, { duration: 3e6 }, { local }), 0.5);
      assert.ok(out.width > 0 && out.height > 0, tpl.id);
    }
  }
  assert.equal(layerState(["fade", 0, 1], 0, 3).alpha, 0);
  assert.equal(layerState(["fade", 0, 0.5], 1, 3).alpha, 1);
  assert.ok(layerState(["fade", 0, 0.5], 2.99, 3).alpha < 0.1, "layers leave before the clip ends");
});
