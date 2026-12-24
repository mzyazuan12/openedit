// Small inline icons for the text panels (our own drawings).
const PATHS = {
  bold: <path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zm0 7h7a3.5 3.5 0 0 1 0 7H7z" />,
  italic: <path d="M10 5h8M6 19h8M14 5l-4 14" />,
  underline: <path d="M7 4v7a5 5 0 0 0 10 0V4M6 20h12" />,
  "align-left": <path d="M4 6h16M4 10h10M4 14h16M4 18h10" />,
  "align-center": <path d="M4 6h16M7 10h10M4 14h16M7 18h10" />,
  "align-right": <path d="M4 6h16M10 10h10M4 14h16M10 18h10" />,
  "vertical-top": <path d="M18 4v16M14 4v10M10 4v16M6 4v10" />,
  "vertical-center": <path d="M18 4v16M14 7v10M10 4v16M6 7v10" />,
  "vertical-bottom": <path d="M18 4v16M14 10v10M10 4v16M6 10v10" />,
  "obj-left": <path d="M4 3v18M8 7h12v4H8zM8 14h7v4H8z" />,
  "obj-hcenter": <path d="M12 3v18M5 7h14v4H5zM8 14h8v4H8z" />,
  "obj-right": <path d="M20 3v18M4 7h12v4H4zM9 14h7v4H9z" />,
  "obj-top": <path d="M3 4h18M7 8h4v12H7zM14 8h4v7h-4z" />,
  "obj-middle": <path d="M3 12h18M7 5h4v14H7zM14 8h4v8h-4z" />,
  "obj-bottom": <path d="M3 20h18M7 4h4v12H7zM14 9h4v7h-4z" />,
  "dist-h": <path d="M4 3v18M20 3v18M10 7h4v10h-4z" />,
  "dist-v": <path d="M3 4h18M3 20h18M7 10h10v4H7z" />,
  reset: <path d="M5 12a7 7 0 1 0 2.2-5.1M5 4v4h4" />,
  chevron: <path d="M6 9l6 6 6-6" />,
  up: <path d="M7 14l5-5 5 5" />,
  down: <path d="M7 10l5 5 5-5" />,
  left: <path d="M14 7l-5 5 5 5" />,
  right: <path d="M10 7l5 5-5 5" />,
  back: <path d="M11 6l-6 6 6 6M5 12h14" />,
  search: <path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4 4" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  trash: <path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" />,
  none: <path d="M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM6.5 6.5l11 11" />,
  star: <path d="M12 4l2.4 5 5.6.7-4.1 3.8 1.1 5.5-5-2.8-5 2.8 1.1-5.5L4 9.7 9.6 9z" />,
  keyword: <path d="M5 19h14M7 15l8-10 3 2.5-8 10H7z" />,
  filler: <path d="M4 7h7M4 12h5M4 17h7M14 9l6 6M20 9l-6 6" />,
  bilingual: <path d="M4 5h9M8.5 5v2c0 3-2 5-4.5 6M6 9c1 2 3 3.500 5 4M13 20l3.500-9 3.500 9M14.500 17h4" />,
  replace: <path d="M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM14.5 14.5L20 20M7 10h6M11 8l2 2-2 2" />,
  trashclick: <path d="M4 7h12M8 7V4h4v3M6 7l1 13h6l.5-6M17 13v7l2-2 2 3" />,
  eyedropper: <path d="M14 6l4 4M16 4a2.800 2.800 0 0 1 4 4l-2 2-4-4zM14 8l-9 9v2h2l9-9" />,
  import: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
  script: <path d="M6 4h9l3 3v13H6zM9 10h6M9 14h6" />,
  play: <path d="M8 5l11 7-11 7z" />,
};

export function TextIcon({ name, size = 14, fill = false, style }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={style} aria-hidden="true">
      {PATHS[name] || null}
    </svg>
  );
}
