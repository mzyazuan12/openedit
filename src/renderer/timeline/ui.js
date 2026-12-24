// Timeline-only view state (not part of the project, not undoable).

import { create } from "zustand";

export const useTimelineUI = create((set, get) => ({
  expanded: {},          // segmentId → keyframe lane open
  headsCollapsed: false, // track head column folded to icons
  menu: null,            // { x, y, items }
  dialog: null,          // { type: "marker"|"markers"|"replace"|"curve", ... }
  skimMode: "both",      // preview axis: "both" (picture and sound) | "sound"

  toggleExpanded(id) {
    set({ expanded: { ...get().expanded, [id]: !get().expanded[id] } });
  },
  openMenu(x, y, items) {
    set({ menu: { x, y, items } });
  },
  closeMenu() {
    if (get().menu) set({ menu: null });
  },
  openDialog(dialog) {
    set({ dialog, menu: null });
  },
  closeDialog() {
    if (get().dialog) set({ dialog: null });
  },
}));
