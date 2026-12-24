// What the player overlay is editing. Panels set it while they are shown.

import { create } from "zustand";

export const useOverlay = create(() => ({
  mask: null,         // { segmentId, base: "mask" | "adjust.mask", canvas: bool }
  eyedropper: null,   // { segmentId, pick(hex) }
  brush: { erase: false, size: 30 },
}));

export const setOverlay = (patch) => useOverlay.setState(patch);

export function startEyedropper(segmentId, pick) {
  setOverlay({ eyedropper: { segmentId, pick } });
}
export const stopEyedropper = () => setOverlay({ eyedropper: null });
