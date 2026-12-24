// Stereo level meter for the player: RMS bars with a held peak and a clip
// lamp. Reads the analysers the player's sound passes through.

import { useEffect, useRef } from "react";
import { hub } from "../hub.js";
import { levelOf, toDb } from "../../engine/audio/dsp.js";
import "./audio.css";

const FLOOR = -60;

// Calls `onLevels([{ rms, peak, hold, clipped }, ...])` every frame (dBFS).
export function useAudioLevels(onLevels, player = null) {
  const callback = useRef(onLevels);
  callback.current = onLevels;
  useEffect(() => {
    let frame;
    let last = performance.now();
    const state = [0, 1].map(() => ({ rms: FLOOR, peak: FLOOR, hold: FLOOR, held: 0, clipped: 0 }));
    const block = new Float32Array(2048);
    const tick = (now) => {
      const dt = (now - last) / 1000;
      last = now;
      const active = player || hub.player;
      const nodes = active?.sources?.meterNodes?.();
      [nodes?.left, nodes?.right].forEach((analyser, c) => {
        const s = state[c];
        let rms = FLOOR;
        let peak = FLOOR;
        if (analyser && active.playing) {
          analyser.getFloatTimeDomainData(block);
          const level = levelOf(block);
          rms = toDb(level.rms, FLOOR);
          peak = toDb(level.peak, FLOOR);
          if (level.peak >= 1) s.clipped = now;
        }
        // Instant attack, 40 dB/s fall.
        s.rms = Math.max(rms, s.rms - 40 * dt);
        s.peak = Math.max(peak, s.peak - 40 * dt);
        if (peak >= s.hold || now - s.held > 1200) {
          s.hold = peak;
          s.held = now;
        }
      });
      callback.current(state.map((s) => ({ rms: s.rms, peak: s.peak, hold: s.hold, clipped: now - s.clipped < 1500 && s.clipped > 0 })));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [player]);
}

export function AudioMeter({ player = null, width = 14, height = 160 }) {
  const canvas = useRef(null);
  const drawn = useRef("");
  useAudioLevels((levels) => {
    const el = canvas.current;
    if (!el) return;
    const signature = levels.map((l) => `${l.rms.toFixed(1)},${l.hold.toFixed(1)},${l.clipped}`).join();
    if (signature === drawn.current) return;
    drawn.current = signature;
    const ratio = window.devicePixelRatio || 1;
    if (el.width !== Math.round(width * ratio)) {
      el.width = Math.round(width * ratio);
      el.height = Math.round(height * ratio);
    }
    const ctx = el.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const bar = (width - 2) / 2;
    const y = (db) => height - ((Math.max(FLOOR, Math.min(0, db)) - FLOOR) / -FLOOR) * (height - 4);
    const gradient = ctx.createLinearGradient(0, height, 0, 4);
    gradient.addColorStop(0, "#2f9e6b");
    gradient.addColorStop(0.75, "#4cc38a");
    gradient.addColorStop(0.9, "#d4a500");
    gradient.addColorStop(1, "#e5484d");
    levels.forEach((level, c) => {
      const x = c * (bar + 2);
      ctx.fillStyle = "rgba(255,255,255,0.08)";
      ctx.fillRect(x, 4, bar, height - 4);
      ctx.fillStyle = gradient;
      ctx.fillRect(x, y(level.rms), bar, height - y(level.rms));
      if (level.hold > FLOOR) ctx.fillRect(x, y(level.hold), bar, 1);
      ctx.fillStyle = level.clipped ? "#e5484d" : "rgba(255,255,255,0.08)";
      ctx.fillRect(x, 0, bar, 3);
    });
  }, player);
  return <canvas ref={canvas} className="au-meter" style={{ width, height }} aria-label="Audio level" />;
}
