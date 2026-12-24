"use strict";
// Project storage: <root>/<id>/project.json (+ project.json.bak, cover.jpg).
// root defaults to ~/Movies/Openedit/Projects; injected in tests.

const fsp = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { fileUrl: defaultFileUrl } = require("./protocol");

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

function defaultRoot() {
  return path.join(os.homedir(), "Movies", "Openedit", "Projects");
}

function newId() {
  return `prj_${Date.now().toString(36)}${crypto.randomBytes(4).toString("hex")}`;
}

function checkId(id) {
  if (typeof id !== "string" || !ID_RE.test(id)) throw new Error(`Invalid project id: ${id}`);
  return id;
}

function projectDuration(project) {
  let end = 0;
  for (const track of (project && project.tracks) || []) {
    for (const s of track.segments || []) end = Math.max(end, (Number(s.start) || 0) + (Number(s.duration) || 0));
  }
  return end;
}

function decodeDataUrl(dataUrl) {
  const m = /^data:(image\/[a-z0-9.+-]+)?(;base64)?,(.*)$/is.exec(String(dataUrl || ""));
  if (!m) throw new Error("Cover must be an image data URL");
  return m[2] ? Buffer.from(m[3], "base64") : Buffer.from(decodeURIComponent(m[3]), "binary");
}

async function readJson(file) {
  return JSON.parse(await fsp.readFile(file, "utf8"));
}

async function writeFileSynced(file, data) {
  const handle = await fsp.open(file, "w");
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

// Writes file atomically (temp + rename) and keeps the previous version as <file>.bak.
async function atomicWrite(file, data, { backup = true } = {}) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  await writeFileSynced(tmp, data);
  try {
    if (backup) {
      try {
        await fsp.copyFile(file, `${file}.bak`);
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
      }
    }
    await fsp.rename(tmp, file);
  } catch (e) {
    await fsp.rm(tmp, { force: true });
    throw e;
  }
}

function createProjects({ root = defaultRoot(), trashItem = null, fileUrl = defaultFileUrl, now = () => Date.now() } = {}) {
  const queues = new Map(); // id → tail promise, serialises writes per project

  const dirOf = (id) => path.join(root, checkId(id));
  const fileOf = (id) => path.join(dirOf(id), "project.json");

  function serial(id, fn) {
    const prev = queues.get(id) || Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    queues.set(id, next);
    next.finally(() => queues.get(id) === next && queues.delete(id)).catch(() => {});
    return next;
  }

  async function summary(id, project) {
    const dir = dirOf(id);
    let cover = null;
    try {
      const stat = await fsp.stat(path.join(dir, "cover.jpg"));
      cover = `${fileUrl(path.join(dir, "cover.jpg"))}?v=${Math.round(stat.mtimeMs)}`;
    } catch {}
    const canvas = project.canvas || {};
    return {
      id,
      name: project.name || "Untitled",
      createdAt: project.createdAt || 0,
      updatedAt: project.updatedAt || 0,
      duration: projectDuration(project),
      cover,
      ratio: canvas.ratio || null,
      width: canvas.width || 0,
      height: canvas.height || 0,
    };
  }

  async function load(id) {
    const file = fileOf(id);
    try {
      return await readJson(file);
    } catch (e) {
      // Fall back to the backup when the main file is missing or damaged.
      try {
        return await readJson(`${file}.bak`);
      } catch {
        throw e.code === "ENOENT" ? new Error(`Project not found: ${id}`) : e;
      }
    }
  }

  async function list() {
    let entries;
    try {
      entries = await fsp.readdir(root, { withFileTypes: true });
    } catch (e) {
      if (e.code === "ENOENT") return [];
      throw e;
    }
    const items = await Promise.all(
      entries
        .filter((d) => d.isDirectory() && ID_RE.test(d.name))
        .map(async (d) => {
          try {
            return await summary(d.name, await load(d.name));
          } catch {
            return null;
          }
        })
    );
    return items.filter(Boolean).sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt);
  }

  async function save(project, { coverDataUrl } = {}) {
    if (!project || typeof project !== "object" || project.format !== "openedit-project") {
      throw new Error("Not an Openedit project");
    }
    const id = checkId(project.id);
    return serial(id, async () => {
      const dir = dirOf(id);
      await fsp.mkdir(dir, { recursive: true });
      const stamp = Math.max(now(), (project.updatedAt || 0) + 1);
      const data = { ...project, updatedAt: stamp, createdAt: project.createdAt || stamp };
      await atomicWrite(fileOf(id), JSON.stringify(data));
      if (coverDataUrl) await atomicWrite(path.join(dir, "cover.jpg"), decodeDataUrl(coverDataUrl), { backup: false });
      return summary(id, data);
    });
  }

  async function remove(id) {
    const dir = dirOf(id);
    try {
      await fsp.access(dir);
    } catch {
      return false;
    }
    if (trashItem) await trashItem(dir);
    else await fsp.rm(dir, { recursive: true, force: true });
    return true;
  }

  async function duplicate(id, { name } = {}) {
    const project = await load(id);
    const copyId = newId();
    const dir = dirOf(copyId);
    await fsp.mkdir(dir, { recursive: true });
    // Copy side files (cover, generated assets) but not the project file or its backups.
    for (const entry of await fsp.readdir(dirOf(id), { withFileTypes: true })) {
      if (/^project\.json/.test(entry.name) || entry.name.endsWith(".tmp")) continue;
      await fsp.cp(path.join(dirOf(id), entry.name), path.join(dir, entry.name), { recursive: true });
    }
    const t = now();
    const copy = { ...project, id: copyId, name: name || `${project.name || "Untitled"} copy`, createdAt: t, updatedAt: t };
    await atomicWrite(fileOf(copyId), JSON.stringify(copy), { backup: false });
    return summary(copyId, copy);
  }

  async function rename(id, name) {
    const clean = String(name || "").trim().slice(0, 200);
    if (!clean) throw new Error("Name cannot be empty");
    const project = await load(id);
    return save({ ...project, name: clean });
  }

  return { root, list, load, save, delete: remove, duplicate, rename, dirOf };
}

module.exports = { createProjects, atomicWrite, projectDuration, decodeDataUrl, defaultRoot, newId };
