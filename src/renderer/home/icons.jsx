// Openedit's own line icons for the home screen and settings (16 px grid).
const PATHS = {
  home: "M2 7.5 8 2.5l6 5 M3.5 7v6.5h9V7",
  templates: "M2.5 2.5h4.5v4.5H2.5z M9 2.5h4.5v4.5H9z M2.5 9h4.5v4.5H2.5z M9 9h4.5v4.5H9z",
  settings: "M8 5.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z M6.8 1.8h2.4l.3 1.6 1.2.7 1.5-.5 1.2 2.1-1.2 1.1v1.4l1.2 1.1-1.2 2.1-1.5-.5-1.2.7-.3 1.6H6.8l-.3-1.6-1.2-.7-1.5.5-1.2-2.1 1.2-1.1V6.8L2.6 5.700l1.2-2.1 1.5.5 1.2-.7z",
  search: "M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z M10.5 10.5 14 14",
  grid: "M2.5 2.5h4.5v4.5H2.5z M9 2.5h4.5v4.5H9z M2.5 9h4.5v4.5H2.5z M9 9h4.5v4.5H9z",
  list: "M5.5 4h8 M5.5 8h8 M5.5 12h8 M2.500 4h.01 M2.500 8h.01 M2.500 12h.01",
  chevronDown: "M4 6l4 4 4-4",
  chevronRight: "M6 4l4 4-4 4",
  chevronLeft: "M10 4 6 8l4 4",
  trash: "M2.5 4.5h11 M6 4.5v-2h4v2 M4 4.5l.7 9h6.6l.7-9",
  import: "M8 2v7.5 M5 7l3 3 3-3 M2.5 10.500v3h11v-3",
  sort: "M4.500 3v10 M2.500 11l2 2 2-2 M9 4h5 M9 8h3.500 M9 12h2",
  filter: "M2 3h12L9.500 8.500V13l-3-1.500v-3z",
  folder: "M1.5 3.5h4.500l1.500 1.500h7v8h-13z",
  folderPlus: "M1.5 3.5h4.500l1.500 1.500h7v8h-13z M8 7.500v4 M6 9.500h4",
  plus: "M8 3v10 M3 8h10",
  close: "M4 4l8 8 M12 4l-8 8",
  more: "M3.500 8h.01 M8 8h.01 M12.500 8h.01",
  check: "M3 8.500 6.500 12 13 4.500",
  help: "M8 1.500a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13z M6.200 6.200c0-1 .8-1.700 1.800-1.700s1.800.7 1.800 1.700C9.800 7.600 8 7.700 8 9.200 M8 11.400h.01",
  captions: "M2 3.500h12v9H2z M4.500 8h2.500 M9 8h2.500 M4.500 10.500h7",
  voice: "M2.500 8h1 M5.500 5v6 M8 2.500v11 M10.500 5v6 M13.500 7v2",
  cutout: "M8 2.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z M3 14c0-3 2.200-4.800 5-4.800s5 1.800 5 4.800 M1.500 4V1.500H4 M12 1.500h2.500V4",
  arrowDown: "M8 3v10 M4.500 9.500 8 13l3.500-3.500",
  arrowUp: "M8 13V3 M4.500 6.500 8 3l3.500 3.500",
};

export function HomeIcon({ name, size = 16, stroke = 1.3 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name] || PATHS.more} />
    </svg>
  );
}
