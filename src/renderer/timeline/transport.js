// Moving the playhead: seeking, J/K/L shuttle and preview-axis skimming.

import { useEditor } from "../store.js";
import { hub } from "../hub.js";
import { mediaUrl } from "../bridge.js";
import { projectDuration } from "../../engine/project.js";
import { resolveFrame } from "../../engine/resolve.js";

const MAX_RATE = 16;

function clampTime(t) {
  return Math.max(0, Math.min(Math.round(t), projectDuration(useEditor.getState().project)));
}

// Moves the playhead and keeps store.time and the player together, even right
// after an edit that changed the length.
export function seek(t) {
  endSkim();
  const { project } = useEditor.getState();
  const at = clampTime(t);
  useEditor.setState({ time: at });
  const player = hub.player;
  if (!player) return;
  if (player.project !== project) player.setProject(project);
  player.seek(at);
}

// ------------------------------------------------------------------ shuttle
// L plays at 1x, 2x, 4x … 16x; J the same backwards; K stops. The player runs
// 1x itself; other rates step it frame by frame (picture only).

let rate = 0;
let frame = null;
let position = 0;
let last = 0;

export function stopShuttle() {
  if (frame != null) cancelAnimationFrame(frame);
  frame = null;
  rate = 0;
}

export function shuttleRate() {
  if (frame != null) return rate;
  return hub.player?.playing ? 1 : 0;
}

export function shuttle(direction) {
  const player = hub.player;
  if (!player) return;
  endSkim();
  const current = shuttleRate();
  stopShuttle();
  if (!direction) {
    player.pause();
    return;
  }
  const next = Math.sign(current) === direction ? Math.max(-MAX_RATE, Math.min(MAX_RATE, current * 2)) : direction;
  if (next === 1) {
    player.play();
    return;
  }
  player.pause();
  rate = next;
  position = useEditor.getState().time;
  last = performance.now();
  const step = (now) => {
    if (player.playing) return stopShuttle();
    position += (now - last) * 1000 * rate;
    last = now;
    const end = projectDuration(useEditor.getState().project);
    seek(position);
    if ((rate < 0 && position <= 0) || (rate > 0 && position >= end)) return stopShuttle();
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
}

export function togglePlay() {
  endSkim();
  if (frame != null) {
    stopShuttle();
    return;
  }
  hub.player?.toggle();
}

// ----------------------------------------------------------------- skimming
// The preview axis shows the frame under the pointer without moving the
// playhead, with a short burst of the sound there.

let skimming = false;
let lastScrub = 0;
let scrubStop = null;
const voices = new Map(); // materialId → <audio>

export function skim(t, mode = "both") {
  const player = hub.player;
  if (!player || player.playing || frame != null) return;
  const at = clampTime(t);
  skimming = true;
  if (mode !== "sound") {
    player.time = at;
    player.requestRender();
  }
  scrubSound(at);
}

export function endSkim() {
  if (!skimming) return;
  skimming = false;
  stopSound();
  const player = hub.player;
  if (!player || player.playing) return;
  player.time = useEditor.getState().time;
  player.requestRender();
}

function stopSound() {
  clearTimeout(scrubStop);
  for (const element of voices.values()) element.pause();
}

function scrubSound(t) {
  const now = performance.now();
  if (now - lastScrub < 90) return;
  lastScrub = now;
  const { audio } = resolveFrame(useEditor.getState().project, t);
  stopSound();
  for (const item of audio.slice(0, 3)) {
    if (item.gain <= 0) continue;
    let element = voices.get(item.material.id);
    if (!element) {
      element = new Audio(mediaUrl(item.material));
      element.preload = "auto";
      voices.set(item.material.id, element);
    }
    element.volume = Math.min(1, item.gain);
    element.currentTime = item.sourceTime / 1e6;
    element.play().catch(() => {});
  }
  scrubStop = setTimeout(stopSound, 110);
}
