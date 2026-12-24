// Turns a library design into real project media: pictures become PNG data
// URLs, moving things become video files, static stickers become sticker
// materials. All of them save, reload and export like anything else.

import { useEditor } from "../store.js";
import { createMaterial, US } from "../../engine/project.js";
import * as ops from "../../engine/ops.js";
import { assetSize, frameTimeline, repeatsFor } from "../../engine/library/generators.js";
import { drawSticker } from "../../engine/library/stickers.js";
import { preloadStickers } from "../../engine/library/preload.js";
import { libraryIpc } from "./api.js";

const DEFAULT_LENGTH = 3 * US;
const ANIMATED_SIZE = 480;

function canvasOf(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return { canvas, ctx: canvas.getContext("2d", { willReadFrequently: true }) };
}

// Renders `count` frames with draw(ctx, i) and returns the encoded file.
export async function renderVideo({ key, width, height, fps = 30, alpha = false, repeat = 1, count, draw, onProgress = null }) {
  const api = libraryIpc();
  const job = await api.video.begin({ key, width, height, fps, alpha, repeat });
  if (job.done) return job;
  const { ctx } = canvasOf(width, height);
  try {
    for (let i = 0; i < count; i += 1) {
      ctx.save();
      await draw(ctx, i);
      ctx.restore();
      await api.video.frame(job.id, new Uint8Array(ctx.getImageData(0, 0, width, height).data.buffer));
      onProgress?.((i + 1) / count);
    }
    return await api.video.finish(job.id);
  } catch (error) {
    await api.video.cancel(job.id);
    throw error;
  }
}

// Puts a material on the timeline at the playhead, reusing one already in the
// project for the same design.
export function placeMaterial(key, kind, fields, { duration = DEFAULT_LENGTH, overlay = false, clip = null, label = "Add from library" } = {}) {
  const state = useEditor.getState();
  let { project } = state;
  let material = Object.values(project.materials).find((m) => m.generated === key);
  const isNew = !material;
  if (isNew) {
    material = createMaterial(kind, { ...fields, generated: key });
    project = ops.addMaterial(project, material);
  }
  const length = material.duration ? Math.min(duration, material.duration) : duration;
  const result = ops.addClip(project, material.id, { at: state.time, duration: length, overlay });
  const next = clip ? ops.updateSegment(result.project, result.segmentId, clip) : result.project;
  state.commit(next, { label, select: [result.segmentId] });
  if (isNew && material.path && !material.path.startsWith("data:")) useEditor.getState().loadMediaInfo(material);
  return result.segmentId;
}

const clipFor = (item) => (item.blend ? { blend: item.blend } : null);

export async function addLibraryItem(item, { onProgress } = {}) {
  const { project } = useEditor.getState();
  const { width, height } = assetSize(project.canvas, item.size);
  const key = `lib:${item.id}:${width}x${height}`;
  const options = { overlay: Boolean(item.overlay), clip: clipFor(item) };
  const existing = Object.values(project.materials).find((m) => m.generated === key);
  if (existing) return placeMaterial(key, existing.kind, existing, { ...options, duration: item.once ? existing.duration : DEFAULT_LENGTH });
  const listed = { name: item.name, imported: true, addedAt: Date.now() };
  if (item.kind === "image") {
    const { canvas, ctx } = canvasOf(width, height);
    item.draw(ctx, width, height, 0);
    // Gradients are several times smaller as JPEG, and they live in the project.
    const url = item.group === "Gradients" ? canvas.toDataURL("image/jpeg", 0.95) : canvas.toDataURL("image/png");
    return placeMaterial(key, "image", { ...listed, url, path: url, width, height }, options);
  }
  const cycle = item.seconds;
  const media = await renderVideo({
    key, width, height, fps: item.fps, repeat: item.once ? 1 : repeatsFor(cycle, 24),
    count: Math.round(cycle * item.fps), draw: (ctx, i) => item.draw(ctx, width, height, i / item.fps), onProgress,
  });
  const fields = { ...listed, path: media.path, duration: media.duration, width, height, fps: media.fps, hasAudio: false };
  return placeMaterial(key, "video", fields, { ...options, duration: item.once ? media.duration : DEFAULT_LENGTH });
}

// ----------------------------------------------------------------- stickers

export function staticStickerFields(design, color) {
  const { canvas, ctx } = canvasOf(512, 512);
  drawSticker(ctx, design, 512, color);
  return { name: design.name, src: canvas.toDataURL("image/png"), generated: `sticker:${design.id}:${color}` };
}

export function addStaticSticker(design, color) {
  const fields = staticStickerFields(design, color);
  preloadStickers({ materials: { s: { kind: "sticker", src: fields.src } } });
  return placeMaterial(fields.generated, "sticker", fields);
}

// Moving stickers are transparent videos on an overlay track.
const stickerClip = (scale) => {
  return { transform: { x: 0, y: 0, scale, scaleX: 1, scaleY: 1, rotation: 0, flipH: false, flipV: false } };
};

export async function addAnimatedSticker(design, color, { onProgress } = {}) {
  const fps = 30;
  const count = Math.round(design.seconds * fps);
  const key = `anim:${design.id}:${color}`;
  const size = ANIMATED_SIZE;
  const media = await renderVideo({
    key, width: size, height: size, fps, alpha: true, repeat: repeatsFor(design.seconds, 12), count, onProgress,
    draw: (ctx, i) => drawSticker(ctx, design, size, color, i / count),
  });
  const fields = { name: design.name, path: media.path, duration: media.duration, width: size, height: size, fps, hasAudio: false, alpha: true };
  return placeMaterial(key, "video", fields, { overlay: true, clip: stickerClip(0.35), label: "Add sticker" });
}

// ------------------------------------------------- GIF / APNG / WebP import

const TYPES = { gif: "image/gif", png: "image/png", apng: "image/png", webp: "image/webp", jpg: "image/jpeg", jpeg: "image/jpeg" };
export const STICKER_ACCEPT = ".gif,.png,.apng,.webp,.jpg,.jpeg";
const MAX_FILE = 40 * 1024 * 1024;

async function digestOf(bytes) {
  const hash = await crypto.subtle.digest("SHA-1", bytes);
  return Array.from(new Uint8Array(hash).slice(0, 10), (b) => b.toString(16).padStart(2, "0")).join("");
}

// Reads a picture file into a sticker: { name, fields, animated, preview }.
export async function importSticker(file, { onProgress } = {}) {
  if (typeof ImageDecoder === "undefined") throw new Error("This system cannot decode animated images.");
  if (file.size > MAX_FILE) throw new Error("Stickers can be up to 40 MB.");
  const type = TYPES[file.name.split(".").pop().toLowerCase()] || file.type;
  const bytes = await file.arrayBuffer();
  const hash = await digestOf(bytes.slice(0));
  const decoder = new ImageDecoder({ data: bytes, type, preferAnimation: true });
  try {
    await decoder.tracks.ready;
    await decoder.completed;
    const total = Math.min(600, decoder.tracks.selectedTrack?.frameCount || 1);
    const { image: first } = await decoder.decode({ frameIndex: 0 });
    const limit = total > 1 ? 640 : 1024;
    const k = Math.min(1, limit / Math.max(first.displayWidth, first.displayHeight));
    const even = (v) => Math.max(2, Math.round((v * k) / 2) * 2);
    const width = even(first.displayWidth);
    const height = even(first.displayHeight);
    const preview = canvasOf(width, height);
    preview.ctx.drawImage(first, 0, 0, width, height);
    first.close();
    const url = preview.canvas.toDataURL("image/png");
    const name = file.name.replace(/\.[^.]+$/, "");
    if (total === 1) return { id: hash, name, animated: false, preview: url, fields: { name, src: url, generated: `import:${hash}` } };

    const durations = [];
    for (let i = 0; i < total; i += 1) {
      const { image } = await decoder.decode({ frameIndex: i });
      durations.push(image.duration || 100_000);
      image.close();
    }
    const fps = 30;
    const timeline = frameTimeline(durations, fps);
    const media = await renderVideo({
      key: `import:${hash}`, width, height, fps, alpha: true, repeat: repeatsFor(timeline.length / fps, 12), count: timeline.length, onProgress,
      draw: async (ctx, i) => {
        const { image } = await decoder.decode({ frameIndex: timeline[i] });
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(image, 0, 0, width, height);
        image.close();
      },
    });
    return { id: hash, name, animated: true, preview: url, fields: { name, path: media.path, duration: media.duration, width, height, fps, hasAudio: false, alpha: true, generated: `import:${hash}` } };
  } finally {
    decoder.close();
  }
}

export function addImportedSticker(sticker) {
  const { generated } = sticker.fields;
  if (!sticker.animated) {
    preloadStickers({ materials: { s: { kind: "sticker", src: sticker.fields.src } } });
    return placeMaterial(generated, "sticker", sticker.fields, { label: "Add sticker" });
  }
  return placeMaterial(generated, "video", sticker.fields, { overlay: true, clip: stickerClip(0.35), label: "Add sticker" });
}
