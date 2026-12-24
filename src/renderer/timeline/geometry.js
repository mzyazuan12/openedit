// Timeline measurements shared by the ruler, tracks and track heads.

export const LEFT = 10;            // time 0 sits this far from the canvas edge
export const RULER = 24;
export const HEAD_WIDTH = 152;     // padding, five 16 px icons and the 38 px cover button
export const HEAD_COLLAPSED = 28;
export const GAP = 4;
export const LANE_ROW = 36;        // one property of an open keyframe panel: caption + keys

const HEIGHTS = {
  main: { short: 44, default: 62, tall: 94 },
  video: { short: 36, default: 50, tall: 78 },
  audio: { short: 32, default: 44, tall: 70 },
  other: { short: 18, default: 24, tall: 36 },
};

export const TRACK_HEIGHTS = [["short", "Short"], ["default", "Default"], ["tall", "Tall"]];

export function trackHeight(track) {
  if (typeof track.height === "number") return track.height;
  const set = track.main ? HEIGHTS.main : HEIGHTS[track.kind] || HEIGHTS.other;
  return set[track.height] || set.default;
}

export function animatedPaths(segment) {
  return Object.keys(segment.keyframes || {}).filter((path) => segment.keyframes[path]?.length);
}

// Rows of the tracks, centred in the view while they are few. `expanded` adds
// room under a track for open keyframe panels.
export function trackLayout(tracks, expanded, viewHeight) {
  const rows = tracks.map((track) => {
    const height = trackHeight(track);
    let lane = 0;
    for (const segment of track.segments) {
      if (expanded[segment.id]) lane = Math.max(lane, Math.max(1, animatedPaths(segment).length) * LANE_ROW);
    }
    return { track, height, lane };
  });
  const block = rows.reduce((sum, row) => sum + row.height + row.lane + GAP, -GAP);
  let y = Math.max(RULER + 8, Math.round(RULER + (viewHeight - RULER - block) / 2));
  for (const row of rows) {
    row.top = y;
    y += row.height + row.lane + GAP;
  }
  return { rows, height: y + 10 };
}

export function clipClass(material, track) {
  return material?.kind || track.kind;
}

export function seconds(us, digits = 1) {
  return `${(us / 1e6).toFixed(digits)}s`;
}

export function toDb(gain) {
  return gain <= 0.001 ? -60 : Math.max(-60, Math.min(20, 20 * Math.log10(gain)));
}

export function fromDb(db) {
  return db <= -59.9 ? 0 : 10 ** (db / 20);
}

// Follows the pointer until it is released.
export function dragPointer(onMove, onUp) {
  const move = (e) => onMove(e);
  const up = (e) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    onUp?.(e);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}
