// Reads pixels of a clip's source (cropped like the compositor crops it) for
// auto adjust, colour correction, colour match, mask tracking and thumbnails.

import { mediaUrl } from "../bridge.js";
import { sourceTimeAt } from "../../engine/resolve.js";

const wait = (target, name, ms = 8000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => done(reject, new Error("The clip could not be read.")), ms);
    const ok = () => done(resolve);
    const bad = () => done(reject, new Error("The clip could not be read."));
    const done = (fn, arg) => {
      clearTimeout(timer);
      target.removeEventListener(name, ok);
      target.removeEventListener("error", bad);
      fn(arg);
    };
    target.addEventListener(name, ok);
    target.addEventListener("error", bad);
  });

// The media segment to measure: the clip itself, or for an adjustment layer
// the main-track clip under the playhead.
export function mediaSegmentFor(project, segment, time) {
  const kind = project.materials[segment.materialId]?.kind;
  if (kind === "video" || kind === "image") return segment;
  const t = Math.min(segment.start + segment.duration - 1, Math.max(segment.start, time));
  const main = project.tracks.find((track) => track.main);
  return main?.segments.find((s) => t >= s.start && t < s.start + s.duration && ["video", "image"].includes(project.materials[s.materialId]?.kind)) || null;
}

export async function openFrames(project, segment, width = 192) {
  const material = segment && project.materials[segment.materialId];
  if (!material || (material.kind !== "video" && material.kind !== "image")) throw new Error("Select a video or image clip.");
  const element = material.kind === "image" ? new Image() : document.createElement("video");
  element.crossOrigin = "anonymous";
  if (material.kind === "video") {
    element.muted = true;
    element.preload = "auto";
  }
  const loaded = wait(element, material.kind === "image" ? "load" : "loadeddata");
  element.src = mediaUrl(material);
  await loaded;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const crop = segment.crop || { x: 0, y: 0, w: 1, h: 1 };
  return {
    canvas,
    // Pixels of the frame shown at timeline time `time`.
    async at(time) {
      const w = element.videoWidth || element.naturalWidth;
      const h = element.videoHeight || element.naturalHeight;
      if (material.kind === "video") {
        const t = Math.min(segment.start + segment.duration - 1, Math.max(segment.start, time));
        const seconds = sourceTimeAt(segment, t) / 1e6;
        if (Math.abs(element.currentTime - seconds) > 0.001) {
          const seeked = wait(element, "seeked");
          element.currentTime = seconds;
          await seeked;
        }
      }
      canvas.width = width;
      canvas.height = Math.max(2, Math.round((width * h * crop.h) / Math.max(1, w * crop.w)));
      context.drawImage(element, crop.x * w, crop.y * h, crop.w * w, crop.h * h, 0, 0, canvas.width, canvas.height);
      return context.getImageData(0, 0, canvas.width, canvas.height);
    },
    close() {
      if (material.kind === "video") {
        element.removeAttribute("src");
        element.load();
      }
    },
  };
}

export async function grabFrame(project, segment, time, width) {
  const frames = await openFrames(project, segment, width);
  try {
    const image = await frames.at(time);
    return { data: image.data, width: image.width, height: image.height, url: frames.canvas.toDataURL("image/jpeg", 0.8) };
  } finally {
    frames.close();
  }
}
