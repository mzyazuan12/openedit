// Renders one frame of the project at any size with the export engine, in its
// own off-screen canvas, so the preview is left alone.

import { Player } from "../../engine/playback.js";
import { projectDuration } from "../../engine/project.js";
import { createFrameProvider } from "../../engine/export/frame-provider.js";
import { bridge, mediaUrl } from "../bridge.js";
import { registry, getAnimation } from "../registry.js";

export async function renderStill(project, time, width, height) {
  width = Math.max(2, Math.round(width));
  height = Math.max(2, Math.round(height));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const player = new Player(canvas, { registry, urlFor: mediaUrl, getAnimation, preserveDrawingBuffer: true, audio: false });
  player.project = project;
  player.compositor.resize(width, height);
  const provider = createFrameProvider({ sources: player.sources, decoder: bridge.xport || null, fps: project.fps || 30, width, height });
  player.frameProvider = provider;
  try {
    const last = Math.max(0, projectDuration(project) - 1);
    await player.renderExact(Math.max(0, Math.min(last, Math.round(time))));
    const copy = document.createElement("canvas");
    copy.width = player.compositor.width;
    copy.height = player.compositor.height;
    copy.getContext("2d").drawImage(canvas, 0, 0);
    return copy;
  } finally {
    await provider.close().catch(() => {});
    player.dispose();
    player.compositor.gl.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

export function canvasBytes(canvas, type = "image/png", quality = 0.95) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(async (blob) => {
      if (!blob) return reject(new Error("Could not encode the picture"));
      resolve(new Uint8Array(await blob.arrayBuffer()));
    }, type, quality);
  });
}
