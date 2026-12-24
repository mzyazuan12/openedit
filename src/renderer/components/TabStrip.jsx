// A row of tabs that scrolls sideways. When it is too narrow, a chevron at
// the right jumps to the far end and back.

import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon.jsx";

export function TabStrip({ className, active, children }) {
  const ref = useRef(null);
  const [state, setState] = useState({ over: false, end: false });
  const measure = () => {
    const el = ref.current;
    const over = el.scrollWidth > el.clientWidth + 1;
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2;
    setState((s) => (s.over === over && s.end === end ? s : { over, end }));
  };
  useEffect(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    // Keep the open tab clear of the chevron.
    const el = ref.current;
    const tab = el.querySelector('[aria-selected="true"]');
    if (tab) {
      const left = tab.offsetLeft - el.offsetLeft;
      if (left < el.scrollLeft) el.scrollLeft = left - 8;
      else if (left + tab.offsetWidth > el.scrollLeft + el.clientWidth - 40) el.scrollLeft = left + tab.offsetWidth - el.clientWidth + 40;
    }
    measure();
  }, [active, children.length]);
  const wheel = (e) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) ref.current.scrollLeft += e.deltaY * 0.7;
  };
  return (
    <div className="tabstrip">
      <div className={className} role="tablist" ref={ref} onScroll={measure} onWheel={wheel}>{children}{state.over && <i className="tabstrip-pad" />}</div>
      {state.over && (
        <button type="button" className="tabstrip-more" title={state.end ? "First tabs" : "More tabs"} onClick={() => ref.current.scrollTo({ left: state.end ? 0 : ref.current.scrollWidth, behavior: "smooth" })}>
          <Icon name={state.end ? "chevronLeft" : "chevronRight"} size={14} />
        </button>
      )}
    </div>
  );
}
