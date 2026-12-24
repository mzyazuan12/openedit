import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, access, utimes, cp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const H = require("../src/main/features/home.js");

const DAY = 86_400_000;
const exists = (p) => access(p).then(() => true, () => false);
const tmp = () => mkdtemp(path.join(tmpdir(), "oe-home-"));

function project(id, name, extra = {}) {
  return { format: "openedit-project", version: 1, id, name, createdAt: 1000, updatedAt: 2000, canvas: { width: 1920, height: 1080, ratio: "16:9" }, materials: {}, tracks: [{ main: true, segments: [{ start: 0, duration: 3_000_000 }] }], ...extra };
}

async function add(root, p) {
  await mkdir(path.join(root, p.id), { recursive: true });
  await writeFile(path.join(root, p.id, "project.json"), JSON.stringify(p));
}

async function setup(t, options = {}) {
  const base = await tmp();
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = path.join(base, "Projects");
  await mkdir(root, { recursive: true });
  return { base, root, home: H.createHome({ root, fileUrl: (p) => `oe://${p}`, ...options }) };
}

test("list reports size, duration and folder; media counted once", async (t) => {
  const { base, root, home } = await setup(t);
  const media = path.join(base, "clip.mp4");
  await writeFile(media, Buffer.alloc(5000));
  await add(root, project("p1", "One", { materials: { a: { path: media }, b: { path: media } } }));
  const { projects, folders } = await home.list();
  assert.equal(projects.length, 1);
  assert.equal(folders.length, 0);
  assert.equal(projects[0].duration, 3_000_000);
  assert.equal(projects[0].folderId, null);
  assert.ok(projects[0].size >= 5000 && projects[0].size < 10_000);
});

test("folders: create, nest, move, refuse cycles, delete keeps contents", async (t) => {
  const { root, home } = await setup(t);
  await add(root, project("p1", "One"));
  const a = await home.createFolder("A");
  const b = await home.createFolder("B", a.id);
  await assert.rejects(home.createFolder("  "), /empty/);
  await home.move({ projectIds: ["p1"] }, b.id);
  assert.equal((await home.list()).projects[0].folderId, b.id);
  await assert.rejects(home.move({ folderIds: [a.id] }, b.id), /into itself/);
  await assert.rejects(home.move({ projectIds: ["p1"] }, "nope"), /not found/);
  await home.renameFolder(a.id, "Renamed");
  await home.deleteFolder(b.id);
  const listed = await home.list();
  assert.deepEqual(listed.folders.map((f) => f.name), ["Renamed"]);
  assert.equal(listed.projects[0].folderId, a.id);
});

test("duplicate keeps the folder; rename", async (t) => {
  const { root, home } = await setup(t);
  await add(root, project("p1", "One"));
  const f = await home.createFolder("A");
  await home.move({ projectIds: ["p1"] }, f.id);
  const [copy] = await home.duplicate(["p1"]);
  await home.rename("p1", "Two");
  const { projects } = await home.list();
  assert.equal(projects.length, 2);
  assert.equal(projects.find((p) => p.id === copy).folderId, f.id);
  assert.equal(projects.find((p) => p.id === "p1").name, "Two");
});

test("trash, restore to the same folder, delete forever and empty", async (t) => {
  let clock = 10 * DAY;
  const removed = [];
  const { root, home } = await setup(t, { now: () => clock, trashItem: async (p) => { removed.push(path.basename(p)); await rm(p, { recursive: true }); } });
  await add(root, project("p1", "One"));
  await add(root, project("p2", "Two"));
  await add(root, project("p3", "Three"));
  const f = await home.createFolder("A");
  await home.move({ projectIds: ["p1"] }, f.id);
  assert.equal(await home.trash(["p1", "p2", "p3", "missing"]), 3);
  assert.equal((await home.list()).projects.length, 0);
  let items = await home.trashList();
  assert.equal(items.length, 3);
  assert.equal(items[0].daysLeft, 30);
  assert.equal(await home.restore(["p1"]), 1);
  assert.equal((await home.list()).projects[0].folderId, f.id);
  assert.equal(await exists(path.join(root, "p1", ".trashed.json")), false);
  assert.equal(await home.deleteForever(["p2"]), 1);
  assert.deepEqual(removed, ["p2"]);
  clock += 23 * DAY;
  items = await home.trashList();
  assert.equal(items[0].daysLeft, 7);
  clock += 8 * DAY; // past 30 days: purged on the next look
  assert.equal((await home.trashList()).length, 0);
  assert.deepEqual(removed, ["p2", "p3"]);
  await home.trash(["p1"]);
  assert.equal(await home.emptyTrash(), 1);
});

test("restore gets a new id when the old one is taken; bad ids are refused", async (t) => {
  const { root, home } = await setup(t);
  await add(root, project("p1", "One"));
  await home.trash(["p1"]);
  await add(root, project("p1", "Newer"));
  await home.restore(["p1"]);
  const { projects } = await home.list();
  assert.equal(projects.length, 2);
  assert.equal(new Set(projects.map((p) => p.id)).size, 2);
  await assert.rejects(home.trash(["../x"]), /Invalid project id/);
  await assert.rejects(home.deleteForever([".."]), /Invalid project id/);
});

test("import Openedit project folders and files", async (t) => {
  const { base, root, home } = await setup(t);
  const source = path.join(base, "elsewhere", "px");
  await mkdir(source, { recursive: true });
  await writeFile(path.join(source, "project.json"), JSON.stringify(project("p1", "Outside")));
  await writeFile(path.join(source, "cover.jpg"), "x");
  await add(root, project("p1", "Inside"));
  const file = path.join(base, "single.json");
  await writeFile(file, JSON.stringify(project("s1", "Single")));
  const bad = path.join(base, "bad.json");
  await writeFile(bad, "{}");
  const result = await home.importProjects([path.join(base, "elsewhere"), file, bad]);
  assert.deepEqual(result.imported.map((p) => p.name).sort(), ["Outside", "Single"]);
  assert.equal(result.failed.length, 1);
  const outside = result.imported.find((p) => p.name === "Outside");
  assert.notEqual(outside.id, "p1");
  assert.ok(await exists(path.join(root, outside.id, "cover.jpg")));
  assert.equal(JSON.parse(await readFile(path.join(root, "p1", "project.json"))).name, "Inside");
});

test("CapCut drafts: list and import without changing the draft", async (t) => {
  const base = await tmp();
  t.after(() => rm(base, { recursive: true, force: true }));
  const drafts = path.join(base, "drafts");
  const dir = path.join(drafts, "1217");
  await mkdir(dir, { recursive: true });
  const fixture = new URL("./fixtures/home-synthetic-draft.json", import.meta.url);
  await cp(fixture, path.join(dir, "draft_info.json"));
  await writeFile(path.join(dir, "draft_meta_info.json"), JSON.stringify({ draft_name: "My trip", tm_duration: 9_000_000, tm_draft_modified: 1_700_000_000_000_000 }));
  await mkdir(path.join(drafts, "empty"));
  const root = path.join(base, "Projects");
  const probed = [];
  const home = H.createHome({ root, capcutRoot: drafts, fileUrl: (p) => `oe://${p}`, probe: async (p) => { probed.push(p); return {}; } });
  const listed = await home.listDrafts();
  assert.equal(listed.drafts.length, 1);
  assert.equal(listed.drafts[0].name, "My trip");
  assert.equal(listed.drafts[0].modified, 1_700_000_000_000);
  const before = await readdir(dir);
  const result = await home.importDraft(dir, { imageDuration: 5_000_000 });
  assert.equal(result.name, "My trip");
  assert.ok(result.warnings.some((w) => w.code === "missing-media"));
  assert.deepEqual(await readdir(dir), before);
  const saved = JSON.parse(await readFile(path.join(root, result.id, "project.json")));
  assert.equal(saved.format, "openedit-project");
  assert.equal(saved.importedFrom.app, "capcut");
  assert.ok(Object.values(saved.materials).some((m) => m.missing));
  assert.equal((await home.list()).projects[0].importedFrom, "capcut");

  await writeFile(path.join(dir, "draft_info.json"), "not json");
  await assert.rejects(home.importDraft(dir), /encrypted or damaged/);
  assert.equal((await H.createHome({ root, capcutRoot: path.join(base, "none") }).listDrafts()).missing, true);
});

test("cache: info, clear, prune; settings are sanitised", async (t) => {
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const name of ["thumbnails", "waveforms", "proxies", "edit-proxies"]) {
    await mkdir(path.join(dir, name), { recursive: true });
    await writeFile(path.join(dir, name, "f"), Buffer.alloc(100));
  }
  await writeFile(path.join(dir, "keep.txt"), "mine");
  const old = new Date(Date.now() - 40 * DAY);
  await utimes(path.join(dir, "thumbnails", "f"), old, old);
  assert.equal(await H.pruneCache(dir, 30), 1);
  let info = await H.cacheInfo(dir);
  assert.equal(info.cacheSize, 200);
  assert.equal(info.proxySize, 100);
  info = await H.clearCache(dir, "cache");
  assert.deepEqual([info.cacheSize, info.proxySize], [0, 100]);
  info = await H.clearCache(dir, "proxy");
  assert.equal(info.proxySize, 0);
  assert.ok(await exists(path.join(dir, "keep.txt")));
  assert.deepEqual(H.sanitizePatch({ cacheDays: 15, projectsRoot: "relative", cacheDir: "/abs", x: {}, __proto__x: 1, keymap: "fcpx" }), { cacheDays: 15, cacheDir: "/abs", keymap: "fcpx" });
});

test("register wires every channel and keeps settings in a JSON file", async (t) => {
  const base = await tmp();
  t.after(() => rm(base, { recursive: true, force: true }));
  const channels = new Map();
  const ipcMain = { handle: (name, fn) => channels.set(name, fn) };
  const app = { getPath: (name) => path.join(base, name), getVersion: () => "0.1.0" };
  const draftDir = path.join(base, "d", "1");
  H.register(ipcMain, { app, BrowserWindow: null, ffmpegPath: null, ffprobePath: null, capcutRoot: path.join(base, "d"), fileUrl: (p) => p, probe: async () => ({}), trashItem: async (p) => rm(p, { recursive: true }), dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) } });
  const call = (name, ...args) => channels.get(name)({}, ...args);
  for (const name of ["home:list", "home:create-folder", "home:rename-folder", "home:delete-folder", "home:move", "home:rename", "home:duplicate", "home:trash", "home:trash-list", "home:restore", "home:delete-forever", "home:empty-trash", "home:import-projects", "home:capcut-list", "home:capcut-choose", "home:capcut-import", "settings:get", "settings:set", "settings:choose-folder", "settings:paths", "settings:cache-info", "settings:cache-clear", "settings:make-proxy"]) {
    assert.ok(channels.has(name), name);
  }
  assert.deepEqual(await call("settings:get"), {});
  await call("settings:set", { keymap: "fcpx" });
  await call("settings:set", { cacheDays: 60 });
  assert.deepEqual(await call("settings:get"), { keymap: "fcpx", cacheDays: 60 });
  assert.equal((await call("settings:paths")).projectsRoot, path.join(base, "videos", "Openedit", "Projects"));
  assert.equal((await call("home:import-projects")).canceled, true);
  assert.throws(() => call("home:capcut-import", "/etc"), /Choose the draft/);
  await mkdir(draftDir, { recursive: true });
  await writeFile(path.join(draftDir, "draft_info.json"), JSON.stringify({ tracks: [], materials: {} }));
  assert.equal((await call("home:capcut-list")).drafts.length, 1);
  assert.ok((await call("home:capcut-import", draftDir)).id);
});

test("edit proxies are 720p on the short side and made once", { timeout: 60_000 }, async (t) => {
  const { ffmpegPath, ffprobePath } = require("../src/main/bins.js");
  const { execFileSync } = require("node:child_process");
  const dir = await tmp();
  t.after(() => rm(dir, { recursive: true, force: true }));
  const sizeOf = (file) => execFileSync(ffprobePath, ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file]).toString().trim();
  const proxies = H.createProxies({ ffmpegPath, dir: path.join(dir, "out") });
  for (const [input, expected] of [["1920x1080", "1280,720"], ["1080x1920", "720,1280"]]) {
    const source = path.join(dir, `${input}.mp4`);
    execFileSync(ffmpegPath, ["-v", "error", "-f", "lavfi", "-i", `testsrc=size=${input}:rate=30:duration=0.5`, "-pix_fmt", "yuv420p", source]);
    const [a, b] = await Promise.all([proxies.make(source), proxies.make(source)]);
    assert.equal(a.path, b.path);
    assert.equal(sizeOf(a.path), expected);
  }
  await assert.rejects(proxies.make("relative.mp4"), /file path/);
});
