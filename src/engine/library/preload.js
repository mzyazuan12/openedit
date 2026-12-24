// Stickers drawn from a data URL are decoded asynchronously, so a renderer
// that needs every frame at once (the exporter) loads them first. Holding the
// Image keeps the decoded copy, and a later load of the same URL is immediate.

const held = new Map();

function stickerSources(project) {
  return [...new Set(Object.values(project.materials || {}).filter((m) => m.kind === "sticker" && m.src).map((m) => m.src))];
}

export async function preloadStickers(project) {
  await Promise.all(stickerSources(project).map((src) => {
    let entry = held.get(src);
    if (!entry) {
      const image = new Image();
      image.src = src;
      entry = { image, ready: image.decode().catch(() => {}) };
      held.set(src, entry);
    }
    return entry.ready;
  }));
}
