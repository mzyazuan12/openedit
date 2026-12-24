import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createLibrary, checkSpec } = require("../src/main/features/library.js");
const { ffmpegPath, run } = require("../src/main/bins.js");

const frame = (w, h, rgba) => new Uint8Array(Array.from({ length: w * h }, () => rgba).flat());

async function temp(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "oe-library-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

async function pixels(file, args = []) {
  const { stdout } = await run(ffmpegPath, ["-v", "error", ...args, "-i", file, "-f", "rawvideo", "-pix_fmt", "rgba", "-"]);
  return stdout;
}

async function render(library, spec, colors) {
  const job = await library.videoBegin(spec);
  if (job.done) return job;
  for (const color of colors) await library.videoFrame(job.id, frame(spec.width, spec.height, color));
  return library.videoFinish(job.id);
}

test("rejects impossible sizes", () => {
  for (const bad of [{ width: 3, height: 2 }, { width: 8192, height: 2 }, { width: 2, height: 2, repeat: 0 }]) {
    assert.throws(() => checkSpec({ key: "a", fps: 30, ...bad }));
  }
});

test("encodes a loop, repeats it and reuses the file", async (t) => {
  const library = createLibrary({ ffmpegPath, directory: await temp(t) });
  const spec = { key: "red", width: 64, height: 32, fps: 10, repeat: 3 };
  const made = await render(library, spec, Array.from({ length: 10 }, () => [255, 0, 0, 255]));
  assert.equal(made.duration, 3_000_000);
  const raw = await pixels(made.path);
  assert.equal(raw.length / (64 * 32 * 4), 30);
  assert.ok(raw[0] > 235 && raw[1] < 25 && raw[2] < 25, `colour survived: ${[...raw.subarray(0, 4)]}`);
  const again = await library.videoBegin(spec);
  assert.equal(again.done, true);
  assert.equal(again.path, made.path);
});

test("keeps transparency, also after repeating", async (t) => {
  const library = createLibrary({ ffmpegPath, directory: await temp(t) });
  const made = await render(library, { key: "half", width: 32, height: 32, fps: 10, alpha: true, repeat: 2 }, Array.from({ length: 5 }, () => [0, 255, 0, 64]));
  const raw = await pixels(made.path, ["-c:v", "libvpx-vp9"]);
  assert.equal(raw.length / (32 * 32 * 4), 10);
  for (const at of [3, raw.length - 1]) assert.ok(Math.abs(raw[at] - 64) < 8, `alpha ${raw[at]}`);
});

test("cancel and bad frames leave nothing behind", async (t) => {
  const dir = await temp(t);
  const library = createLibrary({ ffmpegPath, directory: dir });
  const job = await library.videoBegin({ key: "x", width: 16, height: 16, fps: 10 });
  await assert.rejects(library.videoFrame(job.id, new Uint8Array(4)), /wrong size/);
  await library.videoCancel(job.id);
  await assert.rejects(library.videoFinish(job.id), /no longer running/);
  assert.deepEqual(await fs.readdir(path.join(dir, "videos")), []);
});

test("templates keep their own copy of fixed media", async (t) => {
  const dir = await temp(t);
  const library = createLibrary({ ffmpegPath, directory: path.join(dir, "lib") });
  const source = path.join(dir, "song.mp3");
  await fs.writeFile(source, "abc");
  const template = {
    format: "openedit-template", version: 1, id: "tpl_1", name: "One", createdAt: 1, slots: [], texts: [],
    project: { materials: { a: { id: "a", kind: "audio", path: source }, b: { id: "b", kind: "image", path: "data:image/png;base64,AA" }, c: { id: "c", placeholder: true } } },
  };
  const saved = await library.saveTemplate(template);
  assert.notEqual(saved.project.materials.a.path, source);
  await fs.rm(source);
  assert.equal(await fs.readFile(saved.project.materials.a.path, "utf8"), "abc");
  assert.equal(saved.project.materials.b.path, "data:image/png;base64,AA");
  await library.renameTemplate("tpl_1", "Two");
  assert.deepEqual((await library.listTemplates()).map((x) => x.name), ["Two"]);
  await library.deleteTemplate("tpl_1");
  assert.deepEqual(await library.listTemplates(), []);
  assert.equal(await fs.readFile(saved.project.materials.a.path, "utf8"), "abc", "projects made from it still work");
  await assert.rejects(library.saveTemplate({ ...template, id: "../x" }), /Invalid/);
});
