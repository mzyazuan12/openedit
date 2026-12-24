// Home screen data. Uses window.openedit.home (src/main/features/home.js) when
// the preload exposes it; otherwise the same calls run over the plain project
// bridge with folders and Trash kept in localStorage, so the screen still works
// in a browser.

import { bridge } from "../bridge.js";
import { uid } from "../../engine/project.js";

const KEY = "oe.home";

function read() {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) || "{}");
    return { folders: data.folders || [], assign: data.assign || {}, trashed: data.trashed || {} };
  } catch {
    return { folders: [], assign: {}, trashed: {} };
  }
}

function write(change) {
  const data = read();
  const result = change(data);
  localStorage.setItem(KEY, JSON.stringify(data));
  return result;
}

const DAY = 86_400_000;

async function allProjects() {
  return ((await bridge.project.list()) || []).map((p) => ({ width: 0, height: 0, size: 0, ...p }));
}

function pickProjectFiles() {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.multiple = true;
    input.onchange = () => resolve([...input.files]);
    input.oncancel = () => resolve([]);
    input.click();
  });
}

export const fallbackApi = {
  capcut: null,

  async list() {
    const data = read();
    const projects = (await allProjects())
      .filter((p) => !data.trashed[p.id])
      .map((p) => ({ ...p, folderId: data.assign[p.id] || null }));
    return { projects, folders: data.folders };
  },

  async createFolder(name, parentId = null) {
    return write((d) => {
      const folder = { id: uid("fld"), name: name.trim(), parentId, createdAt: Date.now(), updatedAt: Date.now() };
      d.folders.push(folder);
      return folder;
    });
  },

  async renameFolder(id, name) {
    write((d) => {
      const folder = d.folders.find((f) => f.id === id);
      if (folder) Object.assign(folder, { name: name.trim(), updatedAt: Date.now() });
    });
  },

  async deleteFolder(id) {
    write((d) => {
      const folder = d.folders.find((f) => f.id === id);
      if (!folder) return;
      d.folders = d.folders.filter((f) => f.id !== id);
      for (const f of d.folders) if (f.parentId === id) f.parentId = folder.parentId || null;
      for (const [key, value] of Object.entries(d.assign)) if (value === id) d.assign[key] = folder.parentId || null;
    });
  },

  async move({ projectIds = [], folderIds = [] }, folderId) {
    write((d) => {
      for (const id of projectIds) d.assign[id] = folderId;
      for (const id of folderIds) {
        const folder = d.folders.find((f) => f.id === id);
        let at = folderId;
        while (at && at !== id) at = d.folders.find((f) => f.id === at)?.parentId || null;
        if (folder && at !== id) folder.parentId = folderId;
      }
    });
  },

  rename: (id, name) => bridge.project.rename(id, name),

  async duplicate(ids) {
    const made = [];
    for (const id of ids) {
      let copy = null;
      if (bridge.project.duplicate) copy = await bridge.project.duplicate(id);
      else {
        const source = await bridge.project.load(id);
        const next = { ...source, id: uid("prj"), name: `${source.name} copy`, createdAt: Date.now(), updatedAt: Date.now() };
        await bridge.project.save(next);
        copy = next;
      }
      if (copy?.id) {
        made.push(copy.id);
        write((d) => { d.assign[copy.id] = d.assign[id] || null; });
      }
    }
    return made;
  },

  async trash(ids) {
    write((d) => {
      for (const id of ids) d.trashed[id] = { deletedAt: Date.now() };
    });
    return ids.length;
  },

  async trashList() {
    const expired = Object.entries(read().trashed).filter(([, t]) => Date.now() - t.deletedAt >= 30 * DAY).map(([id]) => id);
    if (expired.length) await fallbackApi.deleteForever(expired);
    const { trashed } = read();
    return (await allProjects())
      .filter((p) => trashed[p.id])
      .map((p) => ({ ...p, deletedAt: trashed[p.id].deletedAt, daysLeft: Math.max(1, Math.ceil(30 - (Date.now() - trashed[p.id].deletedAt) / DAY)) }));
  },

  async restore(ids) {
    write((d) => {
      for (const id of ids) delete d.trashed[id];
    });
    return ids.length;
  },

  async deleteForever(ids) {
    for (const id of ids) await bridge.project.delete(id);
    write((d) => {
      for (const id of ids) {
        delete d.trashed[id];
        delete d.assign[id];
      }
    });
    return ids.length;
  },

  async emptyTrash() {
    return fallbackApi.deleteForever(Object.keys(read().trashed));
  },

  async importProjects(folderId) {
    const files = await pickProjectFiles();
    if (!files.length) return { imported: [], failed: [], canceled: true };
    const imported = [];
    const failed = [];
    const existing = new Set((await allProjects()).map((p) => p.id));
    for (const file of files) {
      try {
        const project = JSON.parse(await file.text());
        if (project?.format !== "openedit-project") throw new Error("Not an Openedit project file");
        const id = existing.has(project.id) || !project.id ? uid("prj") : project.id;
        await bridge.project.save({ ...project, id });
        existing.add(id);
        if (folderId) write((d) => { d.assign[id] = folderId; });
        imported.push({ id, name: project.name, warnings: [] });
      } catch (error) {
        failed.push({ path: file.name, error: error.message });
      }
    }
    return { imported, failed };
  },
};

function nativeApi(home) {
  return {
    ...home,
    capcut: home.capcutList ? { list: home.capcutList, choose: home.capcutChoose, importDraft: home.capcutImport } : null,
  };
}

export const homeApi = bridge.home ? nativeApi(bridge.home) : fallbackApi;
