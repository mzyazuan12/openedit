// Small line icons drawn for these panels.
const PATHS = {
  reset: "M5.5 9.5A7 7 0 1 1 5 13 M5 4.5v5h5",
  chevron: "M8 10l4 4 4-4",
  eyedropper: "M4 20l1-4 9-9 3 3-9 9z M13 6l2-2a2.1 2.1 0 0 1 3 0l2 2a2.1 2.1 0 0 1 0 3l-2 2",
  link: "M10 14a4 4 0 0 0 5.6 0l2.8-2.8a4 4 0 0 0-5.6-5.6l-1 1 M14 10a4 4 0 0 0-5.6 0l-2.8 2.8a4 4 0 0 0 5.6 5.6l1-1",
  unlink: "M9 7l1-1.4a4 4 0 0 1 6 5.4l-1.4 1.4 M15 17l-1 1.4a4 4 0 0 1-6-5.4L9.4 11.6",
  none: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M5.6 5.6l12.8 12.8",
  help: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.5v.5 M12 17v.01",
  brush: "M19 4l-8 8 M11 12c-3 0-3 3-6 6 3 2 8 1 8-3",
  eraser: "M4 16l9-10 7 6-7 8H8z M9 11l7 6",
  text: "M5 6h14 M12 6v13",
  plus: "M12 5v14 M5 12h14",
  trash: "M5 7h14 M10 7V4h4v3 M7 7l1 13h8l1-13",
  rotate: "M19 12a7 7 0 1 1-2-4.9 M19 4v4h-4",
  round: "M5 19v-6a8 8 0 0 1 8-8h6",
  feather: "M6 15l6-6 6 6 M6 10l6-6 6 6",
  expand: "M15 6l-6 6 6 6 M20 6l-6 6 6 6",
};

export function Icon({ name, size = 16, stroke = 1.5 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name] || PATHS.none} />
    </svg>
  );
}

// Mask shape tiles.
export function ShapeIcon({ id }) {
  const fill = { fill: "currentColor", stroke: "none" };
  return (
    <svg width="30" height="30" viewBox="0 0 30 30" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      {id === "linear" && <><rect x="3" y="15" width="24" height="10" {...fill} /><path d="M3 15h24 M3 5h24v10H3z" opacity="0.5" /></>}
      {id === "filmstrip" && <><rect x="3" y="6" width="24" height="6" {...fill} /><rect x="3" y="18" width="24" height="6" {...fill} /></>}
      {id === "mirror" && <rect x="3" y="10" width="24" height="10" {...fill} />}
      {id === "circle" && <circle cx="15" cy="15" r="11" {...fill} />}
      {id === "rectangle" && <rect x="4" y="6" width="22" height="18" {...fill} />}
      {id === "star" && <path d="M15 3l3.4 7.6 8.1.8-6.1 5.5 1.8 8.1L15 20.8 7.8 25l1.8-8.1-6.1-5.5 8.1-.8z" {...fill} />}
      {id === "heart" && <path d="M15 26C6 19.5 3 15.5 3 11a6 6 0 0 1 12-2 6 6 0 0 1 12 2c0 4.5-3 8.5-12 15z" {...fill} />}
      {id === "text" && <path d="M6 7h18 M15 7v17" strokeWidth="3.5" />}
      {id === "brush" && <path d="M25 5L14 16 M14 16c-4 0-4 4-8 8 4 2.5 10.5 1.5 10.5-4" />}
      {id === "pen" && <path d="M5 25l4-12 11-8 5 5-8 11zM5 25l8-8 M14 16.5a1.5 1.5 0 1 0 0-.1" />}
      {id === "none" && <path d="M15 4a11 11 0 1 0 0 22a11 11 0 1 0 0-22z M7.5 7.5l15 15" />}
    </svg>
  );
}
