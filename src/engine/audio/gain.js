// A clip's gain at a moment: volume (or its keyframes) × fades. Preview and
// export both use this, so they match.

import { valueAt } from "../keyframes.js";
import { fadeGain } from "./fades.js";

export function segmentGain(segment, local) {
  if (segment.audioDetached) return 0;
  // The "Basic" group's checkbox turns volume and fades off.
  if (segment.audioBasicOff) return 1;
  const keys = segment.keyframes?.volume;
  const volume = keys?.length ? valueAt(keys, local) : segment.volume ?? 1;
  return Math.max(0, volume * fadeGain(segment, local));
}

// LUFS target of a clip with loudness normalisation on, or null.
export function loudnessTargetOf(segment) {
  if (segment.normalize === true) return -14;
  return typeof segment.normalize === "number" ? segment.normalize : null;
}
