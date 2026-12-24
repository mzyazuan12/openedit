// Gray frames of a clip's source for the tracker: from FFmpeg in the desktop
// app, otherwise by seeking a video element.

import { bridge, mediaUrl } from "../bridge.js";

const WIDTH = 384;
const MAX_FRAMES = 1500;

const provider = ({ width, height, count, fps, data }) => ({
  width, height, count, fps,
  get: (i) => data.subarray(i * width * height, (i + 1) * width * height),
});

async function fromElement(material, { startUs, durationUs, fps, signal, onProgress }) {
  const video = document.createElement("video");
  video.muted = true;
  video.crossOrigin = "anonymous";
  video.preload = "auto";
  video.src = mediaUrl(material);
  const once = (name) => new Promise((resolve, reject) => {
    video.addEventListener(name, resolve, { once: true });
    video.addEventListener("error", () => reject(new Error("This video cannot be read.")), { once: true });
  });
  await once("loadeddata");
  const width = Math.min(WIDTH, video.videoWidth);
  const height = Math.max(2, Math.round((width * video.videoHeight) / video.videoWidth));
  const count = Math.max(1, Math.min(MAX_FRAMES, Math.floor((durationUs / 1e6) * fps)));
  const rate = count / (durationUs / 1e6);
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const data = new Uint8Array(count * width * height);
  for (let i = 0; i < count; i += 1) {
    if (signal?.aborted) throw new Error("Cancelled");
    const wait = once("seeked");
    video.currentTime = startUs / 1e6 + (i + 0.5) / rate;
    await wait;
    context.drawImage(video, 0, 0, width, height);
    const rgba = context.getImageData(0, 0, width, height).data;
    for (let p = 0, q = i * width * height; p < rgba.length; p += 4, q += 1) data[q] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
    onProgress?.((i + 1) / count);
  }
  video.removeAttribute("src");
  return provider({ width, height, count, fps: rate, data });
}

export async function loadFrames(material, { startUs, durationUs, jobId, signal, onProgress }) {
  const fps = Math.min(30, material.fps || 30);
  if (!bridge.videoTools || /^(data|blob):/.test(material.path || "")) return fromElement(material, { startUs, durationUs, fps, signal, onProgress });
  const off = bridge.videoTools.onProgress((p) => p.jobId === jobId && onProgress?.(p.progress));
  const cancel = () => bridge.videoTools.cancel(jobId);
  signal?.addEventListener("abort", cancel);
  try {
    return provider(await bridge.videoTools.frames({ jobId, input: material.path, startUs, durationUs, fps, width: WIDTH }));
  } finally {
    off?.();
    signal?.removeEventListener("abort", cancel);
  }
}
