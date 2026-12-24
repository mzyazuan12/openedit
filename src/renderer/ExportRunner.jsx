// Runs inside the hidden export window: renders every frame with the same
// engine as the preview and streams it to the main process encoder.

import { useEffect, useRef, useState } from "react";
import { bridge, mediaUrl } from "./bridge.js";
import { Player } from "../engine/playback.js";
import { normalizeProject, US } from "../engine/project.js";
import { mixdown } from "../engine/audiomix.js";
import { registry, getAnimation } from "./registry.js";

export function ExportRunner({ jobId }) {
  const canvasRef = useRef(null);
  const [status, setStatus] = useState("Starting…");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const job = await bridge.export.job(jobId);
        const project = normalizeProject(job.project);
        const audioOnly = Boolean(job.audioOnly);
        const range = job.range || { start: 0, end: job.duration };
        if (!audioOnly) {
          const canvas = canvasRef.current;
          canvas.width = job.width;
          canvas.height = job.height;
          const player = new Player(canvas, { registry, urlFor: mediaUrl, getAnimation, preserveDrawingBuffer: true, audio: false });
          player.setProject(project);
          player.compositor.resize(job.width, job.height);
          const frameUs = US / job.fps;
          const frames = job.frames ?? Math.max(1, Math.round(((range.end - range.start) / US) * job.fps));
          for (let i = 0; i < frames && !cancelled; i += 1) {
            const t = Math.round(range.start + i * frameUs);
            const target = await player.renderExact(t, { keep: true });
            const pixels = player.compositor.gl.read(target);
            player.compositor.gl.release(target);
            await bridge.export.frame(jobId, pixels);
            if (i % 15 === 0) setStatus(`Frame ${i + 1} of ${frames}`);
          }
          player.dispose();
        }
        if (job.includeAudio !== false) {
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
