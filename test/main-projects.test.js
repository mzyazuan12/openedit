"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createProjects, atomicWrite, decodeDataUrl } = require("../src/main/projects");

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "oe-projects-"));
}

function project(id, name, extra = {}) {
  return {
    format: "openedit-project",
    version: 1,
    id,
    name,
    createdAt: 1000,
    updatedAt: 1000,
    fps: 30,
    canvas: { width: 1080, height: 1920, ratio: "9:16" },
    materials: {},
    tracks: [{ id: "t1", kind: "video", main: true, segments: [{ id: "s", start: 0, duration: 3_000_000 }, { id: "s2", start: 3_000_000, duration: 2_500_000 }] }],
    markers: [],
    ...extra,
  };
}

// 1x1 JPEG
const JPEG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";

test("save, list newest first, load", async () => {
  const root = tmp();
  let clock = 5000;
  const store = createProjects({ root, now: () => (clock += 1000) });
  try {
    assert.deepEqual(await store.list(), []);
    await store.save(project("prj_a", "A"));
    await store.save(project("prj_b", "B"), { coverDataUrl: JPEG });
    await store.save(project("prj_c", "C"));
    await store.save({ ...(await store.load("prj_a")), name: "A2" }); // touch A → newest
    const list = await store.list();
    assert.deepEqual(list.map((p) => p.id), ["prj_a", "prj_c", "prj_b"]);
    assert.equal(list[0].name, "A2");
    assert.equal(list[0].duration, 5_500_000);
    assert.equal(list[0].ratio, "9:16");
    assert.equal(list[0].cover, null);
    assert.match(list[2].cover, /^oe-media:\/\/local\/.*cover\.jpg\?v=\d+$/);
    assert.ok(fs.readFileSync(path.join(root, "prj_b", "cover.jpg")).subarray(0, 2).equals(Buffer.from([0xff, 0xd8])));
    const loaded = await store.load("prj_a");
    assert.equal(loaded.name, "A2");
    assert.ok(loaded.updatedAt > 1000);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("atomic save keeps one .bak and leaves no temp files", async () => {
  const root = tmp();
  const store = createProjects({ root });
  try {
    await store.save(project("prj_x", "v1"));
    await store.save(project("prj_x", "v2"));
    await store.save(project("prj_x", "v3"));
    const files = fs.readdirSync(path.join(root, "prj_x")).sort();
    assert.deepEqual(files, ["project.json", "project.json.bak"]);
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, "prj_x", "project.json"))).name, "v3");
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, "prj_x", "project.json.bak"))).name, "v2");
    // Damaged main file → load falls back to the backup.
    fs.writeFileSync(path.join(root, "prj_x", "project.json"), "{ broken");
    assert.equal((await store.load("prj_x")).name, "v2");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("concurrent saves of one project are serialised and all land", async () => {
  const root = tmp();
  const store = createProjects({ root });
  try {
    await Promise.all(Array.from({ length: 10 }, (_, i) => store.save(project("prj_q", `n${i}`))));
    assert.equal((await store.load("prj_q")).name, "n9");
    assert.deepEqual(fs.readdirSync(path.join(root, "prj_q")).sort(), ["project.json", "project.json.bak"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("atomicWrite replaces content via rename", async () => {
  const root = tmp();
  const file = path.join(root, "f.json");
  try {
    await atomicWrite(file, "one");
    await atomicWrite(file, "two");
    assert.equal(fs.readFileSync(file, "utf8"), "two");
    assert.equal(fs.readFileSync(`${file}.bak`, "utf8"), "one");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("duplicate, rename, delete (to trash)", async () => {
  const root = tmp();
  const trashed = [];
  const store = createProjects({ root, trashItem: async (p) => { trashed.push(p); await fsp.rm(p, { recursive: true }); } });
  try {
    await store.save(project("prj_o", "Original"), { coverDataUrl: JPEG });
    const copy = await store.duplicate("prj_o");
    assert.notEqual(copy.id, "prj_o");
    assert.equal(copy.name, "Original copy");
    assert.ok(copy.cover);
    assert.equal((await store.load(copy.id)).id, copy.id);
    assert.deepEqual(fs.readdirSync(path.join(root, copy.id)).sort(), ["cover.jpg", "project.json"]);
    const renamed = await store.rename(copy.id, "  Renamed  ");
    assert.equal(renamed.name, "Renamed");
    await assert.rejects(store.rename(copy.id, " "), /empty/);
    assert.equal(await store.delete("prj_o"), true);
    assert.deepEqual(trashed, [path.join(root, "prj_o")]);
    assert.equal(await store.delete("prj_o"), false);
    assert.deepEqual((await store.list()).map((p) => p.id), [copy.id]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("rejects bad ids, non-projects, and skips junk folders in list", async () => {
  const root = tmp();
  const store = createProjects({ root });
  try {
    await assert.rejects(store.load("../etc"), /Invalid project id/);
    await assert.rejects(store.save({ id: "x" }), /Not an Openedit project/);
    await assert.rejects(store.save(project("../../x", "bad")), /Invalid project id/);
    await assert.rejects(store.load("prj_missing"), /not found/);
    fs.mkdirSync(path.join(root, "junk"));
    fs.writeFileSync(path.join(root, "notes.txt"), "x");
    await store.save(project("prj_ok", "ok"));
    assert.deepEqual((await store.list()).map((p) => p.id), ["prj_ok"]);
    assert.throws(() => decodeDataUrl("http://x"), /data URL/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
