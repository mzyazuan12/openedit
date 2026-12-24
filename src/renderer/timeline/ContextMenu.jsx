// Right-click and drop-down menus: 28 px rows, ticks, right-aligned shortcuts
// and submenus.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTimelineUI } from "./ui.js";
import { TIcon } from "./icons.jsx";

export function ContextMenu() {
  const menu = useTimelineUI((s) => s.menu);
  const close = useTimelineUI((s) => s.closeMenu);
  useEffect(() => {
    if (!menu) return undefined;
    const outside = (e) => {
      if (!e.target.closest?.(".tl-menu")) close();
    };
    const escape = (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close();
    };
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", escape, true);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("blur", close);
    };
  }, [menu, close]);
  if (!menu) return null;
  return <MenuList items={menu.items} x={menu.x} y={menu.y} />;
}

function MenuList({ items, x, y }) {
  const ref = useRef(null);
  const [place, setPlace] = useState({ left: x, top: y });
  const [open, setOpen] = useState(null);
  const close = useTimelineUI((s) => s.closeMenu);
  useLayoutEffect(() => {
    const box = ref.current.getBoundingClientRect();
    setPlace({
      left: Math.max(4, Math.min(x, window.innerWidth - box.width - 4)),
      top: Math.max(4, Math.min(y, window.innerHeight - box.height - 4)),
    });
    setOpen(null);
  }, [x, y, items]);
  return (
    <div className="tl-menu" ref={ref} style={place} onContextMenu={(e) => e.preventDefault()}>
      {items.map((item, i) => {
        if (item.separator) return <div key={i} className="tl-menu-sep" />;
        if (item.swatches) {
          return (
            <div key={i} className="tl-menu-swatches">
              <span>{item.label}</span>
              <div>
                {item.swatches.map((color) => (
                  <button key={color || "none"} className={`tl-swatch ${color ? "" : "none"}`} style={{ background: color || "transparent" }}
                    title={color ? "Label colour" : "No colour"} onClick={() => { close(); item.onPick(color); }} />
                ))}
              </div>
            </div>
          );
        }
        return (
          <div key={i} className="tl-menu-row" onPointerEnter={(e) => setOpen(item.submenu && !item.disabled ? { i, rect: e.currentTarget.getBoundingClientRect() } : null)}>
            <button disabled={item.disabled} onClick={() => {
              if (item.submenu) return;
              if (!item.keepOpen) close();
              item.onClick?.();
            }}>
              <span className="tl-menu-tick">{item.checked ? <TIcon name="check" size={14} /> : null}</span>
              <span className="tl-menu-label">{item.label}</span>
              {item.shortcut && <span className="tl-menu-key">{item.shortcut}</span>}
              {item.submenu && <TIcon name="chevronRight" size={12} />}
            </button>
          </div>
        );
      })}
      {open && items[open.i]?.submenu && <MenuList items={items[open.i].submenu} x={open.rect.right + 2} y={open.rect.top - 6} />}
    </div>
  );
}
