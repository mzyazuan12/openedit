// Pure helpers for the home screen: what to show, in which order, and how the
// numbers read. Times of projects are ms; durations are µs.

export const SORTS = [["modified", "Last modified"], ["created", "Date created"], ["name", "Name"]];
export const FILTERS = [["all", "All"], ["landscape", "Landscape"], ["portrait", "Portrait"], ["square", "Square"], ["capcut", "From CapCut"]];

export function matchesFilter(project, filter) {
  if (filter === "all" || !filter) return true;
  if (filter === "capcut") return project.importedFrom === "capcut";
  const w = project.width || 0;
  const h = project.height || 0;
  if (!w || !h) return false;
  if (filter === "square") return w === h;
  return filter === "landscape" ? w > h : h > w;
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function compare(sort) {
  if (sort === "name") return (a, b) => byName.compare(a.name, b.name);
  const key = sort === "created" ? "createdAt" : "updatedAt";
  return (a, b) => (b[key] || 0) - (a[key] || 0);
}

// Each sort has a natural direction (newest first, A to Z); `reversed` flips it.
export function sortItems(items, sort = "modified", reversed = false) {
  const out = [...items].sort(compare(sort));
  return reversed ? out.reverse() : out;
}

// A search looks through every folder; otherwise only the open one is shown.
export function visibleProjects(projects, { folderId = null, query = "", filter = "all", sort = "modified", reversed = false } = {}) {
  const q = query.trim().toLowerCase();
  const list = projects.filter(
    (p) => (q ? p.name.toLowerCase().includes(q) : (p.folderId || null) === folderId) && matchesFilter(p, filter)
  );
  return sortItems(list, sort, reversed);
}

export function visibleFolders(folders, { folderId = null, query = "", filter = "all", sort = "modified", reversed = false } = {}) {
  if (filter !== "all") return [];
  const q = query.trim().toLowerCase();
  const list = folders.filter((f) => (q ? f.name.toLowerCase().includes(q) : (f.parentId || null) === folderId));
  return sortItems(list, sort, reversed);
}

// Folders from the top down to `folderId`.
export function folderPath(folders, folderId) {
  const out = [];
  const seen = new Set();
  let id = folderId;
  while (id && !seen.has(id)) {
    seen.add(id);
    const folder = folders.find((f) => f.id === id);
    if (!folder) break;
    out.unshift(folder);
    id = folder.parentId;
  }
  return out;
}

export function folderCount(folder, projects, folders) {
  return projects.filter((p) => p.folderId === folder.id).length + folders.filter((f) => f.parentId === folder.id).length;
}

export function formatSize(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return "0K";
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))}K`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)}M`;
  return `${(n / 1024 ** 3).toFixed(1)}G`;
}

export function formatDuration(us) {
  const total = Math.floor((Number(us) || 0) / 1e6);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (v) => String(v).padStart(2, "0");
  return h ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

// "MM/DD", with the year in front when it is not the current one.
export function formatDate(ms, now = Date.now()) {
  if (!ms) return "";
  const d = new Date(ms);
  const pad = (v) => String(v).padStart(2, "0");
  const text = `${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
  return d.getFullYear() === new Date(now).getFullYear() ? text : `${d.getFullYear()}/${text}`;
}

export function middleElide(text, max = 18) {
  const chars = [...String(text || "")];
  if (chars.length <= max) return chars.join("");
  const head = Math.ceil((max - 1) / 2);
  const tail = Math.floor((max - 1) / 2);
  return `${chars.slice(0, head).join("")}…${chars.slice(chars.length - tail).join("")}`;
}

export function rectsTouch(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}
