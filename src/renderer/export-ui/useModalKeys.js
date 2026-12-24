// While a window of ours is open, Escape closes it and the editor's keyboard
// shortcuts stay quiet. The window's root element also stops key events from
// bubbling, which covers focus inside it.

import { useEffect, useRef } from "react";
import { useEditor } from "../store.js";

export function useModalKeys(onClose) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const key = (event) => {
      // The cover editor opens on top of the export window and owns the keys.
      if (useEditor.getState().dialogs?.cover) return;
      if (event.key === "Escape") {
        if (document.querySelector(".xp-pop")) return; // an open drop-down closes first
        event.preventDefault();
        event.stopImmediatePropagation();
        close.current();
      } else if (!event.target.closest?.(".xp-bg")) {
        event.stopPropagation();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, []);
}
