// The timeline's own line icons (24 × 24 grid).

const PATHS = {
  select: "M6 3.5l12.5 9-5.6 1-2.6 5.6z",
  splitTool: "M12 3v10 M8 13h8l-4 8z",
  selectRight: "M4 4v16 M8 12h12 M15 7l5 5-5 5",
  selectLeft: "M20 4v16 M16 12H4 M9 7l-5 5 5 5",
  caret: "M7 10l5 5 5-5",
  undo: "M9 7L5 11l4 4 M5 11h9a5 5 0 0 1 0 10h-2",
  redo: "M15 7l4 4-4 4 M19 11h-9a5 5 0 0 0 0 10h2",
  split: "M12 3v18 M8 6H4v12h4 M16 6h4v12h-4",
  deleteLeft: "M13 3v18 M13 6h7v12h-7 M9 6H5v12h4",
  deleteRight: "M11 3v18 M11 6H4v12h7 M15 6h4v12h-4",
  trash: "M5 7h14 M9.5 7V4.5h5V7 M7 7l.8 13h8.4L17 7 M10.5 10.5v6 M13.5 10.5v6",
  freeze: "M4 5h16v14H4z M12 8v8 M8.5 10l7 4 M8.5 14l7-4",
  reverse: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M15.5 8v8L9 12z",
  mirror: "M12 3v18 M9 7L3.5 17H9z M15 7l5.5 10H15z",
  rotate: "M5 9h10v10H5z M9 4h6a5 5 0 0 1 5 5v2 M17.5 9l2.5 2.5L22 9",
  crop: "M7 3v14h14 M3 7h14v14",
  detach: "M4 6h16v7H4z M5 18h1 M8 16v4 M11 17v2 M14 15.5v5 M17 17v2 M20 18h-.5",
  mic: "M12 3.5a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0v-5a3 3 0 0 0-3-3z M6 11a6 6 0 0 0 12 0 M12 17v4 M8.5 21h7",
  magnet: "M5 4v8a7 7 0 0 0 14 0V4h-4.5v8a2.5 2.5 0 0 1-5 0V4z M5 8h4.5 M14.5 8H19",
  snap: "M12 3v18 M4 8h4v8H4z M16 8h4v8h-4z",
  linkage: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2",
  axis: "M12 3v3 M12 9v3 M12 15v3 M12 21v0 M7 8l-3 4 3 4 M17 8l3 4-3 4",
  fit: "M4 6v12 M20 6v12 M7 12h10 M9.5 9.5L7 12l2.5 2.5 M14.5 9.5L17 12l-2.5 2.5",
  zoomOut: "M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16z M8.5 12h7",
  zoomIn: "M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16z M8.5 12h7 M12 8.5v7",
  back: "M11 6l-6 6 6 6 M5 12h14",
  chevronRight: "M9 6l6 6-6 6",
  video: "M4 6h16v12H4z M8 6v12 M16 6v12 M4 12h4 M16 12h4",
  audio: "M9 18V6l10-2v12 M9 18a2.5 2.5 0 1 1-5 0a2.5 2.5 0 0 1 5 0z M19 16a2.5 2.5 0 1 1-5 0a2.5 2.5 0 0 1 5 0z",
  text: "M5 6h14 M12 6v13 M9 19h6",
  sticker: "M12 4a8 8 0 1 0 8 8l-8-8z M12 4v5a3 3 0 0 0 3 3h5",
  effect: "M11 4l1.8 5.2L18 11l-5.2 1.8L11 18l-1.8-5.2L4 11l5.2-1.8z M18 15v5 M15.5 17.5h5",
  filter: "M9 5a5 5 0 1 0 0 10a5 5 0 1 0 0-10z M15 9a5 5 0 1 0 0 10a5 5 0 1 0 0-10z",
  adjust: "M5 7h14 M5 12h14 M5 17h14 M9 5v4 M15 10v4 M11 15v4",
  compound: "M4 8h12v12H4z M8 8V4h12v12h-4",
  lock: "M6 11h12v9H6z M8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  unlock: "M6 11h12v9H6z M8.5 11V8a3.5 3.5 0 0 1 6.8-1.2",
  eye: "M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z M12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z",
  eyeOff: "M4 4l16 16 M10 6.2c.6-.1 1.3-.2 2-.2 5.500 0 9 6 9 6a16 16 0 0 1-2.800 3.300 M6.500 7.600C4.300 9.200 3 12 3 12s3.500 6 9 6c1.400 0 2.700-.400 3.800-1",
  volume: "M4 9.5h4l5-4v13l-5-4H4z M16 9a4.500 4.500 0 0 1 0 6 M18.500 6.500a8 8 0 0 1 0 11",
  mute: "M4 9.5h4l5-4v13l-5-4H4z M16.500 9.500l5 5 M21.500 9.500l-5 5",
  more: "M6 12h.01 M12 12h.01 M18 12h.01",
  cover: "M4 6h10 M4 6v13h14v-7 M7 16l3-4 2.500 3 M15 8.500l4.500-4.500 1.800 1.800-4.500 4.500H15z",
  media: "M4 6h16v12H4z M7 15l3.500-4 2.500 3 2-2 2.500 3",
  link: "M9 15l6-6 M8 11l-2 2a3.500 3.500 0 0 0 5 5l2-2 M16 13l2-2a3.500 3.500 0 0 0-5-5l-2 2",
  close: "M6 6l12 12 M18 6L6 18",
  plus: "M12 5v14 M5 12h14",
  minus: "M5 12h14",
  diamond: "M12 5l7 7-7 7-7-7z",
  prev: "M14 7l-5 5 5 5",
  next: "M10 7l5 5-5 5",
  check: "M5 12.500l4.500 4.500L19 7.500",
};

const HEAVY = new Set(["more"]);

export function TIcon({ name, size = 16, fill = false }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth={HEAVY.has(name) ? 3 : 1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: "block", flex: "none" }}>
      <path d={PATHS[name]} />
    </svg>
  );
}
