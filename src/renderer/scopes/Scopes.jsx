// The scopes strip under the player. It reads the composited frame back at a
// small size whenever the player has drawn a new one.

import { useEffect, useRef, useState } from "react";
import { toTenBit } from "./math.js";
import { drawHistogram, drawParade, drawVectorscope, drawWaveform } from "./draw.js";
import "./scopes.css";

export const SCOPES = [
  { id: "parade", label: "RGB parade", draw: drawParade, levels: true },
  { id: "waveform", label: "Waveform", draw: drawWaveform, levels: true },
  { id: "vectorscope", label: "Vectorscope", draw: drawVectorscope },
  { id: "histogram", label: "Histogram", draw: drawHistogram },
];
export const DEFAULT_SCOPES = ["parade", "waveform", "vectorscope"];

const SAMPLE_WIDTH = 256;
const INTERVAL = 100; // ms between updates while playing

// `player` is the engine Player; `shown` lists scope ids.
export function Scopes({ player, shown = DEFAULT_SCOPES }) {
  const canvases = useRef(new Map());
  const redraw = useRef(() => {});

  useEffect(() => {
    if (!player) return undefined;
    const sample = document.createElement("canvas");
    const context = sample.getContext("2d", { willReadFrequently: true });
    let timer = null;
    let last = 0;

    const draw = () => {
      timer = null;
      last = performance.now();
      const source = player.compositor.gl.canvas;
      if (!source.width || !source.height) return;
      sample.width = Math.min(SAMPLE_WIDTH, source.width);
      sample.height = Math.max(1, Math.round((source.height / source.width) * sample.width));
      context.drawImage(source, 0, 0, sample.width, sample.height);
      const picture = context.getImageData(0, 0, sample.width, sample.height);
      const ratio = window.devicePixelRatio || 1;
      for (const scope of SCOPES) {
        const canvas = canvases.current.get(scope.id);
        if (!canvas) continue;
        const width = canvas.clientWidth;
        const height = canvas.clientHeight;
        if (!width || !height) continue;
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
        const ctx = canvas.getContext("2d");
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        scope.draw(ctx, width, height, picture);
      }
    };
    // Coalesces bursts, and always draws the frame the player ends on.
    const schedule = () => {
      if (timer == null) timer = setTimeout(draw, Math.max(0, INTERVAL - (performance.now() - last)));
    };
    redraw.current = schedule;
    const off = player.on((event) => event.type === "rendered" && schedule());
    const observer = new ResizeObserver(schedule);
    for (const canvas of canvases.current.values()) observer.observe(canvas);
    player.requestRender();
    return () => {
      off();
      observer.disconnect();
      if (timer != null) clearTimeout(timer);
    };
  }, [player, shown.join()]);

  return (
    <div className="sc-strip">
      {SCOPES.filter((s) => shown.includes(s.id)).map((scope) => (
        <ScopeBox key={scope.id} scope={scope} register={(el) => (el ? canvases.current.set(scope.id, el) : canvases.current.delete(scope.id))} />
      ))}
    </div>
  );
}

function ScopeBox({ scope, register }) {
  const [hover, setHover] = useState(null); // { y, value }
  const move = (event) => {
    if (!scope.levels) return;
    const box = event.currentTarget.getBoundingClientRect();
    const y = Math.max(0, Math.min(box.height, event.clientY - box.top));
    setHover({ y, value: toTenBit(255 * (1 - y / box.height)) });
  };
  return (
    <div className="sc-box" title={scope.label}>
      <div className="sc-plot" onPointerMove={move} onPointerLeave={() => setHover(null)}>
        <canvas ref={register} aria-label={scope.label} />
        {hover && <div className="sc-line" style={{ top: hover.y }}><span className={hover.y < 16 ? "below" : ""}>{hover.value}</span></div>}
      </div>
    </div>
  );
}
