import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { arcLayout } from "../src/engine/captions/layout.js";
import { setCanvasFactory, layoutBlock, mergeStyle } from "../src/engine/text.js";

const { register, encodeCaptionText } = createRequire(import.meta.url)("../src/main/features/text.js");

setCanvasFactory(() => ({ getContext: () => ({ font: "", measureText: (t) => ({ width: [...t].length * 10 }) }) }));

test("captions are saved in the chosen encoding", async () => {
  assert.equal(encodeCaptionText("hi").toString("utf8"), "hi");
  assert.deepEqual([...encodeCaptionText("a", "utf-8-bom")], [0xef, 0xbb, 0xbf, 0x61]);
  assert.deepEqual([...encodeCaptionText("a", "utf-16le")], [0xff, 0xfe, 0x61, 0x00]);
  assert.throws(() => encodeCaptionText("a", "latin9"), /encoding/);
  const handlers = {};
  register({ handle: (name, fn) => (handlers[name] = fn) }, {});
  const dir = await mkdtemp(join(tmpdir(), "oe-text-"));
  try {
    const path = join(dir, "a.srt");
    assert.deepEqual(await handlers["captions:save"]({}, { content: "x", path }), { path });
    assert.equal(await readFile(path, "utf8"), "x");
    await assert.rejects(() => handlers["captions:save"]({}, { content: "x", path: join(dir, "a.sh") }), /SRT/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("clip style overrides merge into decorations", () => {
  const style = mergeStyle({ size: 80, shadow: { units: "cc", color: "#000000", distance: 8 } }, { shadow: { distance: 20 }, size: undefined });
  assert.equal(style.size, 80);
  assert.deepEqual(style.shadow, { units: "cc", color: "#000000", distance: 20 });
});

test("spaces keep their width on a curve", () => {
  const block = layoutBlock({ style: { align: "center", curve: { shape: "arc", angle: 1 }, font: "x" }, text: "ab cd", px: 10, perChar: true });
  const [, b, c] = block.glyphs;
  assert.ok(Math.abs(c.cx - b.cx - 20) < 0.5, `${c.cx - b.cx}`);
  assert.equal(arcLayout([10], 90).length, 1);
});
