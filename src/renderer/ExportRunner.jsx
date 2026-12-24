// Runs inside the hidden export window: renders every frame with the same
// engine as the preview and streams it to the main process encoder.

import { useEffect, useRef, useState } from "react";
import { bridge, mediaUrl } from "./bridge.js";
import { Player } from "../engine/playback.js";
import { normalizeProject } from "../engine/project.js";
import { preloadStickers } from "../engine/library/preload.js";
import { mixdown } from "../engine/audiomix.js";
import { createFrameProvider } from "../engine/export/frame-provider.js";
import { readFrame } from "../engine/export/frame-output.js";
import { frameCount, outputTime } from "../engine/export/frame-plan.js";
import { registry, getAnimation } from "./registry.js";

// Frames handed to the encoder but not yet accepted.
const IN_FLIGHT = 3;

export function ExportRunner({ jobId }) {
  const canvasRef = useRef(null);
  const [status, setStatus] = useState("Starting…");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const job = await bridge.export.job(jobId);
        const project = normalizeProject(job.project);
        await preloadStickers(project);
        const range = job.range || { start: 0, end: job.duration };
        if (!job.audioOnly) await renderFrames(canvasRef.current, job, project, range, () => cancelled, setStatus);
        if (!cancelled && job.includeAudio !== false && job.codec !== "gif") {
          const { pcm, sampleRate, channels } = await mixdown(project, { urlFor: mediaUrl, range });
          await bridge.export.audio(jobId, pcm, sampleRate, channels);
        }
        await bridge.export.finish(jobId);
        setStatus("Done");
      } catch (error) {
        console.error(error);
        setStatus(`Failed: ${error.message}`);
        bridge.export.fail?.(jobId, String(error.message || error));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [jobId]);

  return (
    <div style={{ padding: 20 }}>
      <div>{status}</div>
      <canvas ref={canvasRef} style={{ width: 320 }} />
    </div>
  );
}

async function renderFrames(canvas, job, project, range, isCancelled, setStatus) {
  await document.fonts?.ready;
  canvas.width = job.width;
  canvas.height = job.height;
  const player = new Player(canvas, { registry, urlFor: mediaUrl, getAnimation, audio: false });
  // Assigned directly: setProject() would also start the preview loop.
  player.project = project;
  player.compositor.resize(job.width, job.height);
  const provider = createFrameProvider({ sources: player.sources, decoder: bridge.xport || null, fps: job.fps, width: job.width, height: job.height });
  player.frameProvider = provider;
  if (job.alpha) transparentBackground(player.compositor, project);

  const gl = player.compositor.gl;
  const frames = job.frames ?? frameCount(range, job.fps);
  const inFlight = [];
  const spent = { decode: 0, render: 0, read: 0, write: 0 };
  const began = performance.now();

  const send = async (pixels) => {
    const promise = bridge.export.frame(job.jobId, pixels);
    promise.catch(() => {}); // reported by whoever awaits it
    inFlight.push(promise);
    if (inFlight.length >= IN_FLIGHT) await inFlight.shift();
  };

  try {
    for (let i = 0; i < frames && !isCancelled(); i += 1) {
      let t = outputTime(range.start, i, job.fps);
      if (i === 0 && job.cover) {
        const image = job.cover.image || job.cover.path;
        if (image) {
          const cover = gl.upload(gl.texture(), await coverCanvas(image, job.width, job.height));
          await send(readFrame(gl, cover, job.width, job.height, job.pixels));
          gl.gl.deleteTexture(cover.texture);
          continue;
        }
        if (Number.isFinite(job.cover.time)) t = job.cover.time;
      }
      // renderExact = settle every source, then composite.
      const frameStart = performance.now();
      let settled = frameStart;
      const settle = provider.settle;
      provider.settle = async (frame) => {
        await settle(frame);
        settled = performance.now();
      };
      const target = await player.renderExact(t, { keep: true });
      provider.settle = settle;
      spent.decode += settled - frameStart;
      spent.render += performance.now() - settled;

      let mark = performance.now();
      const pixels = readFrame(gl, target, job.width, job.height, job.pixels);
      gl.release(target);
      spent.read += performance.now() - mark;

      mark = performance.now();
      await send(pixels);
      spent.write += performance.now() - mark;
      if (i % 15 === 0) setStatus(`Frame ${i + 1} of ${frames}`);
    }
    await Promise.all(inFlight);
    const seconds = (performance.now() - began) / 1000;
    const per = (ms) => (ms / Math.max(1, frames)).toFixed(1);
    console.log(`[export] rendered ${frames} frames in ${seconds.toFixed(2)} s (${(frames / seconds).toFixed(1)} fps); per frame ms: sources ${per(spent.decode)}, composite ${per(spent.render)}, readback ${per(spent.read)}, encoder ${per(spent.write)}; decoded ${provider.stats.decoded}, sought ${provider.stats.sought}`);
  } finally {
    await provider.close().catch(() => {});
    player.dispose();
  }
}

// Alpha exports keep the empty canvas empty. A canvas colour or blur the user
// chose is still drawn; the default black is not.
function transparentBackground(compositor, project) {
  const paint = compositor.background;
  if (typeof paint !== "function") return;
  compositor.background = function background(frame, sources, current) {
    const main = frame.layers.find((layer) => layer.main && layer.type === "media");
    const bg = main?.segment?.background || project.canvas.background;
    const plain = !bg || (bg.type === "color" && /^#(000|000000)$/i.test(bg.color || "#000000"));
    if (!plain) return paint.call(this, frame, sources, current);
    const target = this.gl.acquire(this.width, this.height);
    this.gl.clear(target, [0, 0, 0, 0]);
    return target;
  };
}

// A cover picture chosen from disk, fitted into the output frame.
async function coverCanvas(source, width, height) {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = /^(data:|blob:|oe-media:)/.test(source) ? source : mediaUrl({ path: source });
  await image.decode();
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  context.fillStyle = "#000";
  context.fillRect(0, 0, width, height);
  const k = Math.min(width / image.naturalWidth, height / image.naturalHeight);
  const w = image.naturalWidth * k;
  const h = image.naturalHeight * k;
  context.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
  return canvas;
}
