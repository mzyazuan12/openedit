// Real previews: tiles are drawn by the same renderer as the video.

import { useEffect, useRef, useState } from "react";
import { renderText } from "../../engine/text.js";

export function TextPreview({ material, segment = null, size = 62, width = size, height = size, at = null, animate = false, getAnimation = null, anim = null }) {
  const ref = useRef(null);
  const [hover, setHover] = useState(false);
  const signature = JSON.stringify([material, segment, at, anim?.id]);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    const ctx = canvas.getContext("2d");
    const duration = segment?.duration || 3_000_000;
    let fit = null;
    const draw = (local) => {
      const layer = { material, segment: { duration, ...(segment || {}) }, local, progress: local / duration };
      const out = renderText(layer, 0.25, { canvasWidth: 1920, canvasHeight: 1080 });
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!out) return;
      fit ||= Math.min((canvas.width * 0.86) / Math.max(1, out.content.width), (canvas.height * 0.8) / Math.max(1, out.content.height));
      let w = out.width * fit;
      let h = out.height * fit;
      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      if (anim && getAnimation) {
        const d = anim.transform(Math.min(1, local / 1_000_000), { duration: 1 });
        ctx.globalAlpha = Math.max(0, Math.min(1, d.opacity ?? 1));
        ctx.translate((d.x || 0) * canvas.width * 0.5, -(d.y || 0) * canvas.height * 0.5);
        ctx.rotate((-(d.rotation || 0) * Math.PI) / 180);
        w *= (d.scale ?? 1) * (d.scaleX ?? 1);
        h *= (d.scale ?? 1) * (d.scaleY ?? 1);
      }
      const k = w / out.width;
      ctx.drawImage(out.canvas, -w / 2 - out.content.x * k, -h / 2 - out.content.y * k, w, h);
      ctx.restore();
    };
    const still = at ?? duration / 2;
    if (!(animate && hover)) {
      // Fit on the settled frame, so animations do not change the scale.
      draw(still);
      return undefined;
    }
    draw(still);
    let frame = 0;
    const start = performance.now();
    const loop = () => {
      draw(((performance.now() - start) * 1000) % duration);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [signature, hover, width, height]);
  return <canvas ref={ref} style={{ width, height, display: "block" }} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} />;
}
