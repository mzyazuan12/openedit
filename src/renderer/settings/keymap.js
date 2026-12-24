// Keymap presets. The editor's key handler is written for the default keymap,
// so another preset is applied by translating each key press into the default
// key that does the same thing (or dropping it when the preset leaves that
// combination unbound). Pure functions.

export const KEYMAPS = [
  { id: "default", name: "Default" },
  { id: "fcpx", name: "Final Cut Pro" },
];

// [preset combo, default combo]. A combo is "cmd+shift+alt+key".
const FCPX = [
  ["a", "v"],                       // select tool
  ["b", "c"],                       // split tool
  ["cmd+b", "cmd+k"],               // split
  ["cmd+shift+b", "cmd+shift+k"],   // split all tracks
  ["]", "a"],                       // select right of the playhead
  ["[", "shift+a"],                 // select left of the playhead
  ["cmd+shift+c", "cmd+alt+c"],     // copy attributes
  ["cmd+shift+v", "cmd+alt+v"],     // paste attributes
  ["n", "s"],                       // auto snapping
  ["p", "shift+backspace"],         // main track magnet
  ["`", "cmd+l"],                   // linkage
  ["s", "shift+p"],                 // preview axis
  ["v", "shift+e"],                 // show / hide clip
  ["cmd+shift+f", "`"],             // full screen
];

// Default combinations that do nothing under the preset.
const FCPX_UNBOUND = ["c", "cmd+k", "cmd+shift+k", "shift+a", "cmd+alt+c", "cmd+alt+v", "shift+backspace", "cmd+l", "shift+p", "shift+e"];

const CODES = { BracketLeft: "[", BracketRight: "]", Backquote: "`" };

function comboOf(event) {
  // Option changes the typed character on macOS, so letters come from `code`.
  const code = String(event.code || "");
  let key = String(event.key || "").toLowerCase();
  if (/^Key[A-Z]$/.test(code) && event.altKey) key = code.slice(3).toLowerCase();
  if (CODES[code]) key = CODES[code];
  const parts = [];
  if (event.metaKey || event.ctrlKey) parts.push("cmd");
  if (event.shiftKey) parts.push("shift");
  if (event.altKey) parts.push("alt");
  parts.push(key);
  return parts.join("+");
}

function eventFor(combo, source) {
  const parts = combo.split("+");
  const key = parts.pop();
  const code = /^[a-z]$/.test(key) ? `Key${key.toUpperCase()}` : key === "`" ? "Backquote" : key === "backspace" ? "Backspace" : "";
  return {
    key,
    code,
    metaKey: parts.includes("cmd"),
    ctrlKey: false,
    shiftKey: parts.includes("shift"),
    altKey: parts.includes("alt"),
    target: source.target,
    preventDefault: () => source.preventDefault?.(),
  };
}

// Returns the event the default key handler should see, or null to ignore it.
export function translateKey(event, keymap = "default") {
  if (keymap !== "fcpx") return event;
  const combo = comboOf(event);
  const hit = FCPX.find(([from]) => from === combo);
  if (hit) return eventFor(hit[1], event);
  return FCPX_UNBOUND.includes(combo) ? null : event;
}

const LABELS = {
  fcpx: {
    "Split": "⌘B",
    "Split all tracks": "⇧⌘B",
    "Select / split tool": "A / B",
    "Select right / left of playhead": "] / [",
    "Copy / paste attributes": "⇧⌘C / ⇧⌘V",
    "Show / hide clip": "V",
    "Auto snapping": "N",
    "Main track magnet": "P",
    "Linkage": "`",
    "Preview axis": "S",
    "Full screen": "⇧⌘F",
  },
};

// Rewrites the shortcut list of the Shortcuts window for a preset.
// groups: [[title, [[label, keys]]]]
export function applyKeymapToGroups(groups, keymap) {
  const labels = LABELS[keymap];
  if (!labels) return groups;
  return groups.map(([title, rows]) => [title, rows.map(([label, keys]) => [label, labels[label] || keys])]);
}
