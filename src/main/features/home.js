"use strict";
// Home screen services: project listing with sizes and folders, Trash,
// importing Openedit projects and CapCut drafts, app settings (JSON file),
// cache management and preview proxies.
//
// register(ipcMain, ctx) where ctx = { ffmpegPath, ffprobePath, app, BrowserWindow }.
// Optional ctx fields (used by tests): dialog, trashItem, fileUrl, projectsRoot,
// capcutRoot, settingsFile, probe.
//
// Layout inside the projects root:
//   <root>/<id>/project.json           projects (owned by ../projects.js)
//   <root>/.home/folders.json          folders and which project is in which
//   <root>/.trash/<id>/                trashed projects (+ .trashed.json)

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const { createProjects, atomicWrite, projectDuration, newId, defaultRoot } = require("../projects");
const { fileUrl: protocolFileUrl } = require("../protocol");

const DAY = 86_400_000;
const TRASH_DAYS = 30;
const MAX_FOLDER_DEPTH = 10;
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const CACHE_DIRS = ["thumbnails", "waveforms", "proxies", "edit-proxies"];

// Only the settings the main process itself needs; the renderer keeps the full
// list of defaults in src/renderer/settings/defaults.js.
const MAIN_DEFAULTS = Object.freeze({
  projectsRoot: "",
  cacheDir: "",
  cacheAutoDelete: true,
  cacheDays: 30,
  hardwareDecode: true,
  hardwareEncode: true,
});

// ------------------------------------------------------------------ settings

function settingsPath(app) {
  return path.join(app.getPath("userData"), "openedit-settings.json");
}

function readSettingsFile(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

function readSettingsSync(app, file = null) {
  return { ...MAIN_DEFAULTS, ...readSettingsFile(file || settingsPath(app)) };
}

// Keeps only plain JSON scalars under safe keys, and only absolute folder paths.
function sanitizePatch(patch) {
  const out = {};
  if (!patch || typeof patch !== "object") return out;
  for (const [key, value] of Object.entries(patch)) {
    if (!/^[A-Za-z][A-Za-z0-9]{0,40}$/.test(key) || key === "constructor" || key === "prototype") continue;
    if (value === null || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) out[key] = value;
    else if (typeof value === "string" && value.length <= 2000) {
      if ((key === "projectsRoot" || key === "cacheDir") && value && !path.isAbsolute(value)) continue;
      out[key] = value;
    }
  }
  return out;
}

// Where projects live. main.js must use this same function for its own project
// store so both agree (see the integration notes).
function projectsRoot(app) {
  const s = readSettingsSync(app);
  if (s.projectsRoot) return s.projectsRoot;
  try {
    return path.join(app.getPath("videos"), "Openedit", "Projects");
  } catch {
    return defaultRoot();
  }
}

// The media cache folder. A folder the user picked gets its own sub-folder so
// clearing the cache can never touch other files in it.
function cacheDir(app) {
  const s = readSettingsSync(app);
  if (s.cacheDir) return path.join(s.cacheDir, "Openedit Cache");
  return path.join(app.getPath("userData"), "cache");
}

// Command line switches that must be set before the app is ready.
function applyStartupFlags(app) {
  if (!readSettingsSync(app).hardwareDecode) app.commandLine.appendSwitch("disable-accelerated-video-decode");
}

// ------------------------------------------------------------------- helpers

async function exists(p) {
  try {
    await fsp.access(p);
    return true;
  } catch {
    return false;
  }
}

async function readJson(file) {
  return JSON.parse(await fsp.readFile(file, "utf8"));
}

async function dirSize(dir) {
  let total = 0;
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += await dirSize(full);
    else if (entry.isFile()) total += (await fsp.stat(full).catch(() => null))?.size || 0;
  }
  return total;
}

// Project folder size plus the media files it refers to (each counted once).
async function projectSize(dir, project) {
  let total = await dirSize(dir);
  const seen = new Set();
  for (const m of Object.values(project.materials || {})) {
    const p = m && m.path;
    if (typeof p !== "string" || !path.isAbsolute(p) || seen.has(p) || p.startsWith(dir + path.sep)) continue;
    seen.add(p);
    const stat = await fsp.stat(p).catch(() => null);
    total += stat?.isFile() ? stat.size : Number(m.size) || 0;
  }
  return total;
}

function cleanName(name, fallback = "") {
  return String(name || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 200) || fallback;
}

// ------------------------------------------------------------------- service

function createHome({
  root,
  trashItem = null,
  fileUrl = protocolFileUrl,
  now = () => Date.now(),
  capcutRoot = path.join(os.homedir(), "Movies", "CapCut", "User Data", "Projects", "com.lveditor.draft"),
  ffmpegPath = null,
  probe = null,
} = {}) {
  const projects = createProjects({ root, fileUrl, now });
  const trashRoot = path.join(root, ".trash");
  const metaFile = path.join(root, ".home", "folders.json");
  let queue = Promise.resolve();

  // All changes to folders and the trash run one after another.
  function serial(fn) {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  }

  const checkId = (id) => {
    if (typeof id !== "string" || !ID_RE.test(id)) throw new Error(`Invalid project id: ${id}`);
    return id;
  };
  const dirOf = (id) => path.join(root, checkId(id));
  const trashOf = (id) => path.join(trashRoot, checkId(id));

  async function readMeta() {
    try {
      const data = await readJson(metaFile);
      return { folders: Array.isArray(data.folders) ? data.folders : [], assign: data.assign && typeof data.assign === "object" ? data.assign : {} };
    } catch {
      return { folders: [], assign: {} };
    }
  }

  async function writeMeta(meta) {
    await fsp.mkdir(path.dirname(metaFile), { recursive: true });
    await atomicWrite(metaFile, JSON.stringify(meta));
  }

  async function summarize(dir, id) {
    const project = await readJson(path.join(dir, "project.json")).catch(() => readJson(path.join(dir, "project.json.bak")));
    let cover = null;
    const coverFile = path.join(dir, "cover.jpg");
    const stat = await fsp.stat(coverFile).catch(() => null);
    if (stat) cover = `${fileUrl(coverFile)}?v=${Math.round(stat.mtimeMs)}`;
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
      size: await projectSize(dir, project),
      importedFrom: project.importedFrom?.app || null,
      path: dir,
    };
  }

  async function scan(base) {
    let entries;
    try {
      entries = await fsp.readdir(base, { withFileTypes: true });
    } catch (e) {
      if (e.code === "ENOENT") return [];
      throw e;
    }
    const items = await Promise.all(
      entries
        .filter((d) => d.isDirectory() && ID_RE.test(d.name))
        .map((d) => summarize(path.join(base, d.name), d.name).catch(() => null))
    );
    return items.filter(Boolean);
  }

  async function list() {
    const [items, meta] = await Promise.all([scan(root), readMeta()]);
    const folderIds = new Set(meta.folders.map((f) => f.id));
    return {
      root,
      folders: meta.folders,
      projects: items
        .map((p) => ({ ...p, folderId: folderIds.has(meta.assign[p.id]) ? meta.assign[p.id] : null }))
        .sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt),
    };
  }

  // ----------------------------------------------------------------- folders
  function depthOf(folders, id) {
    let depth = 0;
    const seen = new Set();
    while (id && !seen.has(id)) {
      seen.add(id);
      depth += 1;
      id = folders.find((f) => f.id === id)?.parentId || null;
    }
    return depth;
  }

  function createFolder(name, parentId = null) {
    return serial(async () => {
      const meta = await readMeta();
      const clean = cleanName(name);
      if (!clean) throw new Error("Name cannot be empty");
      const parent = parentId && meta.folders.some((f) => f.id === parentId) ? parentId : null;
      if (depthOf(meta.folders, parent) >= MAX_FOLDER_DEPTH) throw new Error(`Folders can be nested up to ${MAX_FOLDER_DEPTH} levels`);
      const folder = { id: `fld_${now().toString(36)}${crypto.randomBytes(4).toString("hex")}`, name: clean, parentId: parent, createdAt: now(), updatedAt: now() };
      meta.folders.push(folder);
      await writeMeta(meta);
      return folder;
    });
  }

  function renameFolder(id, name) {
    return serial(async () => {
      const meta = await readMeta();
      const folder = meta.folders.find((f) => f.id === id);
      if (!folder) throw new Error("Folder not found");
      const clean = cleanName(name);
      if (!clean) throw new Error("Name cannot be empty");
      folder.name = clean;
      folder.updatedAt = now();
      await writeMeta(meta);
      return folder;
    });
  }

  // Removing a folder keeps its contents: they move up one level.
  function deleteFolder(id) {
    return serial(async () => {
      const meta = await readMeta();
      const folder = meta.folders.find((f) => f.id === id);
      if (!folder) return false;
      meta.folders = meta.folders.filter((f) => f.id !== id);
      for (const f of meta.folders) if (f.parentId === id) f.parentId = folder.parentId || null;
      for (const [projectId, folderId] of Object.entries(meta.assign)) {
        if (folderId !== id) continue;
        if (folder.parentId) meta.assign[projectId] = folder.parentId;
        else delete meta.assign[projectId];
      }
      await writeMeta(meta);
      return true;
    });
  }

  // Moves projects and folders into `folderId` (null = top level).
  function move({ projectIds = [], folderIds = [] } = {}, folderId = null) {
    return serial(async () => {
      const meta = await readMeta();
      const target = folderId ? meta.folders.find((f) => f.id === folderId) : null;
      if (folderId && !target) throw new Error("Folder not found");
      for (const id of projectIds) {
        checkId(id);
        if (folderId) meta.assign[id] = folderId;
        else delete meta.assign[id];
      }
      for (const id of folderIds) {
        const folder = meta.folders.find((f) => f.id === id);
        if (!folder) continue;
        // Never move a folder into itself or one of its descendants.
        let at = folderId;
        const seen = new Set();
        while (at && at !== id && !seen.has(at)) {
          seen.add(at);
          at = meta.folders.find((f) => f.id === at)?.parentId || null;
        }
        if (at === id) throw new Error("A folder cannot be moved into itself");
        folder.parentId = folderId || null;
      }
      await writeMeta(meta);
      return true;
    });
  }

  async function rename(id, name) {
    const clean = cleanName(name);
    if (!clean) throw new Error("Name cannot be empty");
    return projects.rename(checkId(id), clean);
  }

  function duplicate(ids) {
    return serial(async () => {
      const meta = await readMeta();
      const made = [];
      for (const id of ids) {
        const copy = await projects.duplicate(checkId(id));
        if (meta.assign[id]) meta.assign[copy.id] = meta.assign[id];
        made.push(copy.id);
      }
      await writeMeta(meta);
      return made;
    });
  }

  // ------------------------------------------------------------------- trash
  function trash(ids) {
    return serial(async () => {
      const meta = await readMeta();
      await fsp.mkdir(trashRoot, { recursive: true });
      let moved = 0;
      for (const id of ids) {
        if (!(await exists(dirOf(id)))) continue;
        const target = trashOf(id);
        if (await exists(target)) await destroy(target);
        await fsp.rename(dirOf(id), target);
        await fsp.writeFile(path.join(target, ".trashed.json"), JSON.stringify({ deletedAt: now(), folderId: meta.assign[id] || null }));
        delete meta.assign[id];
        moved += 1;
      }
      await writeMeta(meta);
      return moved;
    });
  }

  // Removes a folder for good: to the system Trash when possible, so even this
  // can still be undone from Finder.
  async function destroy(dir) {
    if (trashItem) {
      try {
        await trashItem(dir);
        return;
      } catch {
        // Fall through: some volumes have no system Trash.
      }
    }
    await fsp.rm(dir, { recursive: true, force: true });
  }

  async function trashMeta(id) {
    try {
      return await readJson(path.join(trashOf(id), ".trashed.json"));
    } catch {
      const stat = await fsp.stat(trashOf(id)).catch(() => null);
      return { deletedAt: stat ? Math.round(stat.mtimeMs) : now(), folderId: null };
    }
  }

  // Lists the trash, removing anything older than 30 days first.
  function trashList() {
    return serial(async () => {
      const items = await scan(trashRoot);
      const out = [];
      for (const item of items) {
        const { deletedAt } = await trashMeta(item.id);
        const age = now() - deletedAt;
        if (age >= TRASH_DAYS * DAY) {
          await destroy(trashOf(item.id));
          continue;
        }
        out.push({ ...item, deletedAt, daysLeft: Math.max(1, Math.ceil(TRASH_DAYS - age / DAY)) });
      }
      return out.sort((a, b) => b.deletedAt - a.deletedAt);
    });
  }

  function restore(ids) {
    return serial(async () => {
      const meta = await readMeta();
      let restored = 0;
      for (const id of ids) {
        const from = trashOf(id);
        if (!(await exists(from))) continue;
        const info = await trashMeta(id);
        let newIdentity = id;
        if (await exists(dirOf(id))) newIdentity = newId();
        await fsp.rm(path.join(from, ".trashed.json"), { force: true });
        await fsp.rename(from, dirOf(newIdentity));
        if (newIdentity !== id) {
          const file = path.join(dirOf(newIdentity), "project.json");
          const project = await readJson(file);
          await atomicWrite(file, JSON.stringify({ ...project, id: newIdentity }));
        }
        if (info.folderId && meta.folders.some((f) => f.id === info.folderId)) meta.assign[newIdentity] = info.folderId;
        restored += 1;
      }
      await writeMeta(meta);
      return restored;
    });
  }

  function deleteForever(ids) {
    return serial(async () => {
      let removed = 0;
      for (const id of ids) {
        if (!(await exists(trashOf(id)))) continue;
        await destroy(trashOf(id));
        removed += 1;
      }
      return removed;
    });
  }

  async function emptyTrash() {
    const ids = (await fsp.readdir(trashRoot).catch(() => [])).filter((n) => ID_RE.test(n));
    return deleteForever(ids);
  }

  // ----------------------------------------------------------------- imports
  async function freeId(wanted) {
    if (wanted && ID_RE.test(wanted) && !(await exists(dirOf(wanted))) && !(await exists(trashOf(wanted)))) return wanted;
    return newId();
  }

  async function assignTo(projectId, folderId) {
    if (!folderId) return;
    await serial(async () => {
      const meta = await readMeta();
      if (!meta.folders.some((f) => f.id === folderId)) return;
      meta.assign[projectId] = folderId;
      await writeMeta(meta);
    });
  }

  // Finds project files under `source`: the file itself, a project folder, or a
  // folder that holds several project folders.
  async function findProjectFiles(source) {
    const stat = await fsp.stat(source);
    if (stat.isFile()) return [source];
    const own = path.join(source, "project.json");
    if (await exists(own)) return [own];
    const found = [];
    for (const entry of await fsp.readdir(source, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      const file = path.join(source, entry.name, "project.json");
      if (await exists(file)) found.push(file);
    }
    return found;
  }

  async function importProjects(sources, folderId = null) {
    const imported = [];
    const failed = [];
    for (const source of sources) {
      let files = [];
      try {
        files = await findProjectFiles(source);
        if (!files.length) failed.push({ path: source, error: "No Openedit project found here" });
      } catch (e) {
        failed.push({ path: source, error: e.message });
      }
      for (const file of files) {
        try {
          const project = await readJson(file);
          if (project?.format !== "openedit-project") throw new Error("Not an Openedit project file");
          const id = await freeId(project.id);
          const dir = dirOf(id);
          await fsp.mkdir(dir, { recursive: true });
          const from = path.dirname(file);
          // Only a folder that is itself a project brings its side files along.
          if (path.basename(file) === "project.json") {
            for (const entry of await fsp.readdir(from, { withFileTypes: true })) {
              if (/^project\.json/.test(entry.name) || entry.name.endsWith(".tmp") || entry.name.startsWith(".")) continue;
              await fsp.cp(path.join(from, entry.name), path.join(dir, entry.name), { recursive: true });
            }
          }
          const stamp = now();
          const copy = { ...project, id, createdAt: project.createdAt || stamp, updatedAt: stamp };
          await atomicWrite(path.join(dir, "project.json"), JSON.stringify(copy), { backup: false });
          await assignTo(id, folderId);
          imported.push({ id, name: copy.name || "Untitled", warnings: [] });
        } catch (e) {
          failed.push({ path: file, error: e.message });
        }
      }
    }
    return { imported, failed };
  }

  // ------------------------------------------------------------ CapCut drafts
  const draftFile = async (dir) => {
    for (const name of ["draft_info.json", "draft_content.json"]) {
      if (await exists(path.join(dir, name))) return path.join(dir, name);
    }
    return null;
  };

  async function describeDraft(dir) {
    const file = await draftFile(dir);
    if (!file) return null;
    const meta = await readJson(path.join(dir, "draft_meta_info.json")).catch(() => null);
    const stat = await fsp.stat(file);
    const coverFile = path.join(dir, "draft_cover.jpg");
    const modified = Number(meta?.tm_draft_modified) > 0 ? Math.round(Number(meta.tm_draft_modified) / 1000) : Math.round(stat.mtimeMs);
    return {
      path: dir,
      name: cleanName(meta?.draft_name, path.basename(dir)),
      duration: Number(meta?.tm_duration) || 0,
      size: Number(meta?.draft_timeline_materials_size) || stat.size,
      modified,
      cover: (await exists(coverFile)) ? fileUrl(coverFile) : null,
    };
  }

  // Drafts in `base` (CapCut's own folder by default). Read only.
  async function listDrafts(base = capcutRoot) {
    const single = await describeDraft(base).catch(() => null);
    if (single) return { root: base, drafts: [single] };
    let entries;
    try {
      entries = await fsp.readdir(base, { withFileTypes: true });
    } catch (e) {
      if (e.code === "ENOENT") return { root: base, drafts: [], missing: true };
      return { root: base, drafts: [], missing: true, error: e.message };
    }
    const drafts = await Promise.all(
      entries.filter((d) => d.isDirectory() && !d.name.startsWith(".")).map((d) => describeDraft(path.join(base, d.name)).catch(() => null))
    );
    return { root: base, drafts: drafts.filter(Boolean).sort((a, b) => b.modified - a.modified) };
  }

  async function writeCover(project, dir) {
    if (!ffmpegPath) return;
    const main = project.tracks.find((t) => t.main);
    const segment = main?.segments.find((s) => {
      const m = project.materials[s.materialId];
      return m && !m.missing && (m.kind === "video" || m.kind === "image");
    });
    if (!segment) return;
    const material = project.materials[segment.materialId];
    const at = material.kind === "video" ? (segment.sourceStart || 0) / 1e6 : 0;
    const out = path.join(dir, "cover.jpg");
    const args = ["-hide_banner", "-v", "error", "-y"];
    if (at > 0) args.push("-ss", at.toFixed(3));
    args.push("-i", material.path, "-frames:v", "1", "-an", "-vf", "scale=480:-2:flags=bicubic", "-q:v", "4", "-f", "image2", out);
    await new Promise((resolve) => {
      const child = spawn(ffmpegPath, args, { stdio: "ignore", windowsHide: true });
      child.on("error", resolve);
      child.on("close", resolve);
    });
  }

  // Adds what only the files can tell (size, codec, whether a proxy is needed)
  // and flags media that is no longer there.
  async function inspectMedia(project, warnings) {
    const missing = [];
    for (const material of Object.values(project.materials)) {
      if (!material.path || !["video", "audio", "image"].includes(material.kind)) continue;
      if (!(await exists(material.path))) {
        material.missing = true;
        missing.push(material.name || material.path);
        continue;
      }
      if (!probe) continue;
      try {
        const info = await probe(material.path);
        for (const key of ["width", "height", "size", "rotation"]) if (info[key]) material[key] = info[key];
        if (material.kind !== "image" && info.duration) material.duration = info.duration;
        if (material.kind === "video") {
          material.fps = info.fps || material.fps;
          material.hasAudio = info.hasAudio;
          material.needsProxy = info.needsProxy;
        }
      } catch (e) {
        warnings.push({ code: "unreadable", message: `"${material.name}" could not be read: ${e.message}` });
      }
    }
    if (missing.length) warnings.push({ code: "missing-media", message: `${missing.length} media file(s) were not found: ${missing.slice(0, 5).join(", ")}` });
  }

  async function importDraft(dir, { folderId = null, imageDuration } = {}) {
    const file = await draftFile(dir);
    if (!file) throw new Error("No draft_info.json in this folder");
    let draft;
    try {
      draft = await readJson(file);
    } catch {
      throw new Error("The draft file is encrypted or damaged and cannot be read");
    }
    const meta = await readJson(path.join(dir, "draft_meta_info.json")).catch(() => null);
    const engine = await import(pathToFileURL(path.join(__dirname, "..", "..", "engine", "draft-import.js")).href);
    const options = { meta, draftDir: dir, fileUrl, name: cleanName(meta?.draft_name) || undefined, now: now() };
    if (imageDuration > 0) options.imageDuration = Math.round(imageDuration);
    const { project, warnings } = engine.draftToProject(draft, options);
    project.id = await freeId(null);
    project.updatedAt = now(); // shows up first under "Last modified"
    const target = dirOf(project.id);
    await inspectMedia(project, warnings);
    await fsp.mkdir(target, { recursive: true });
    await atomicWrite(path.join(target, "project.json"), JSON.stringify(project), { backup: false });
    await writeCover(project, target).catch(() => {});
    await assignTo(project.id, folderId);
    return { id: project.id, name: project.name, warnings };
  }

  return {
    root, projects, list, createFolder, renameFolder, deleteFolder, move, rename, duplicate,
    trash, trashList, restore, deleteForever, emptyTrash, importProjects, listDrafts, importDraft,
  };
}

// --------------------------------------------------------------------- cache

async function cacheInfo(dir) {
  const parts = {};
  for (const name of CACHE_DIRS) parts[name] = await dirSize(path.join(dir, name));
  return {
    dir,
    proxyDir: path.join(dir, "edit-proxies"),
    cacheSize: parts.thumbnails + parts.waveforms + parts.proxies,
    proxySize: parts["edit-proxies"],
  };
}

// kind: "cache" (thumbnails, waveforms, decoding proxies) or "proxy".
async function clearCache(dir, kind = "cache") {
  const names = kind === "proxy" ? ["edit-proxies"] : ["thumbnails", "waveforms", "proxies"];
  for (const name of names) await fsp.rm(path.join(dir, name), { recursive: true, force: true });
  return cacheInfo(dir);
}

// Deletes cache files not used for `days` days. Returns how many went.
async function pruneCache(dir, days, now = Date.now()) {
  if (!(days > 0)) return 0;
  let removed = 0;
  async function walk(folder) {
    const entries = await fsp.readdir(folder, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile()) {
        const stat = await fsp.stat(full).catch(() => null);
        if (stat && now - Math.max(stat.mtimeMs, stat.atimeMs) > days * DAY) {
          await fsp.rm(full, { force: true });
          removed += 1;
        }
      }
    }
  }
  for (const name of CACHE_DIRS) await walk(path.join(dir, name));
  return removed;
}

// ------------------------------------------------------------- edit proxies

function proxyArgs(input, output) {
  return ["-hide_banner", "-v", "error", "-nostats", "-y", "-i", input,
    "-map", "0:v:0", "-map", "0:a:0?",
    // Short side 720, never upscaled, even dimensions.
    "-vf", "scale='if(gt(iw,ih),-2,min(720,iw))':'if(gt(iw,ih),min(720,ih),-2)':flags=bicubic,setsar=1,format=yuv420p",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-g", "30",
    "-c:a", "aac", "-b:a", "160k", "-ac", "2",
    "-movflags", "+faststart", "-f", "mp4", output];
}

function createProxies({ ffmpegPath, dir }) {
  const jobs = new Map();
  let queue = Promise.resolve();

  async function make(source) {
    if (typeof source !== "string" || !path.isAbsolute(source)) throw new Error("Proxy needs a file path");
    const stat = await fsp.stat(source);
    const key = crypto.createHash("sha1").update(`${source}\n${stat.size}\n${Math.round(stat.mtimeMs)}`).digest("hex");
    const out = path.join(dir, `${key}.mp4`);
    if (await exists(out)) return { path: out };
    if (jobs.has(out)) return jobs.get(out);
    const job = queue.then(async () => {
      await fsp.mkdir(dir, { recursive: true });
      const tmp = `${out}.${process.pid}.tmp`;
      try {
        await new Promise((resolve, reject) => {
          const child = spawn(ffmpegPath, proxyArgs(source, tmp), { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
          let stderr = "";
          child.stderr.on("data", (c) => (stderr = (stderr + c).slice(-4000)));
          child.on("error", reject);
          child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`Proxy failed: ${stderr.trim().split("\n").pop() || code}`))));
        });
        await fsp.rename(tmp, out);
      } finally {
        await fsp.rm(tmp, { force: true });
      }
      return { path: out };
    });
    queue = job.catch(() => {});
    jobs.set(out, job);
    job.finally(() => jobs.delete(out)).catch(() => {});
    return job;
  }

  return { make };
}

// ----------------------------------------------------------------------- IPC

function register(ipcMain, ctx) {
  const { app, BrowserWindow } = ctx;
  const electron = () => require("electron");
  const dialog = () => ctx.dialog || electron().dialog;
  const trashItem = ctx.trashItem || ((p) => electron().shell.trashItem(p));
  const settingsFile = ctx.settingsFile || settingsPath(app);
  const root = ctx.projectsRoot || projectsRoot(app);
  const media = cacheDir(app);
  let probe = ctx.probe || null;
  if (!probe) {
    try {
      probe = require("../probe").probeFile;
    } catch {
      probe = null;
    }
  }
  const home = createHome({ root, trashItem, fileUrl: ctx.fileUrl, capcutRoot: ctx.capcutRoot, ffmpegPath: ctx.ffmpegPath, probe });
  const proxies = createProxies({ ffmpegPath: ctx.ffmpegPath, dir: path.join(media, "edit-proxies") });

  const startSettings = readSettingsSync(app, settingsFile);
  if (startSettings.cacheAutoDelete) pruneCache(media, startSettings.cacheDays).catch(() => {});

  let settingsQueue = Promise.resolve();
  const writeSettings = (patch) => {
    const next = settingsQueue.then(async () => {
      const data = { ...readSettingsFile(settingsFile), ...sanitizePatch(patch) };
      await fsp.mkdir(path.dirname(settingsFile), { recursive: true });
      await atomicWrite(settingsFile, JSON.stringify(data, null, 2));
      return data;
    });
    settingsQueue = next.catch(() => {});
    return next;
  };

  const win = (event) => (BrowserWindow && event?.sender ? BrowserWindow.fromWebContents(event.sender) || undefined : undefined);
  const open = async (event, options) => {
    const parent = win(event);
    const result = parent ? await dialog().showOpenDialog(parent, options) : await dialog().showOpenDialog(options);
    return result.canceled ? [] : result.filePaths;
  };
  const handle = (channel, fn) => ipcMain.handle(channel, (event, ...args) => fn(event, ...args));
  const ids = (value) => (Array.isArray(value) ? value : [value]).filter((v) => typeof v === "string");

  handle("home:list", () => home.list());
  handle("home:create-folder", (_e, name, parentId) => home.createFolder(name, parentId));
  handle("home:rename-folder", (_e, id, name) => home.renameFolder(id, name));
  handle("home:delete-folder", (_e, id) => home.deleteFolder(id));
  handle("home:move", (_e, items, folderId) => home.move(items, folderId));
  handle("home:rename", (_e, id, name) => home.rename(id, name));
  handle("home:duplicate", (_e, list) => home.duplicate(ids(list)));
  handle("home:trash", (_e, list) => home.trash(ids(list)));
  handle("home:trash-list", () => home.trashList());
  handle("home:restore", (_e, list) => home.restore(ids(list)));
  handle("home:delete-forever", (_e, list) => home.deleteForever(ids(list)));
  handle("home:empty-trash", () => home.emptyTrash());

  // The file dialog runs here so the renderer never passes arbitrary paths in.
  handle("home:import-projects", async (event, folderId) => {
    const sources = await open(event, {
      title: "Import project",
      message: "Choose Openedit project folders or project files",
      properties: ["openFile", "openDirectory", "multiSelections"],
      filters: [{ name: "Openedit project", extensions: ["json"] }],
    });
    return sources.length ? home.importProjects(sources, folderId) : { imported: [], failed: [], canceled: true };
  });

  // Draft folders the user has been shown; only these can be imported.
  const known = new Set();
  const remember = (result) => {
    for (const d of result.drafts) known.add(d.path);
    return result;
  };
  handle("home:capcut-list", async () => remember(await home.listDrafts()));
  handle("home:capcut-choose", async (event) => {
    const [dir] = await open(event, { title: "Choose a CapCut draft folder", properties: ["openDirectory"] });
    return dir ? remember(await home.listDrafts(dir)) : null;
  });
  handle("home:capcut-import", (_e, dir, options) => {
    if (!known.has(dir)) throw new Error("Choose the draft from the list first");
    return home.importDraft(dir, options || {});
  });

  handle("settings:get", () => readSettingsFile(settingsFile));
  handle("settings:set", (_e, patch) => writeSettings(patch));
  handle("settings:choose-folder", async (event, current) => {
    const [dir] = await open(event, { title: "Choose a folder", defaultPath: typeof current === "string" && current ? current : undefined, properties: ["openDirectory", "createDirectory"] });
    return dir || null;
  });
  handle("settings:paths", () => ({
    projectsRoot: root,
    defaultProjectsRoot: path.join(app.getPath("videos"), "Openedit", "Projects"),
    cacheDir: media,
    version: app.getVersion ? app.getVersion() : "",
  }));
  handle("settings:cache-info", () => cacheInfo(media));
  handle("settings:cache-clear", (_e, kind) => clearCache(media, kind));
  handle("settings:make-proxy", (_e, source) => proxies.make(source));

  return { home, proxies };
}

module.exports = {
  register, createHome, createProxies, proxyArgs, cacheInfo, clearCache, pruneCache,
  readSettingsSync, sanitizePatch, projectsRoot, cacheDir, applyStartupFlags, TRASH_DAYS,
};
