// Subtitle import/export: SRT, WebVTT, LRC, ASS/SSA and plain text. Times are
// µs. A cue is { start, end, text, sub?, words? }; `sub` is the second line of
// a bilingual caption, word times are on the same clock as the cue.

export const MAX_SUBTITLE_BYTES = 3 * 1024 * 1024;
export const IMPORT_EXTENSIONS = [".srt", ".lrc", ".ass", ".ssa", ".vtt"];
export const EXPORT_FORMATS = [
  { id: "srt", label: "SRT", extension: "srt", mime: "application/x-subrip" },
  { id: "txt", label: "TXT", extension: "txt", mime: "text/plain" },
  { id: "lrc", label: "LRC", extension: "lrc", mime: "text/plain" },
  { id: "vtt", label: "VTT", extension: "vtt", mime: "text/vtt" },
  { id: "ass", label: "ASS", extension: "ass", mime: "text/x-ssa" },
];

// Bytes of a subtitle file -> text (UTF-8, UTF-16 with BOM, else a legacy
// code page guess).
export function decodeSubtitleBytes(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length > MAX_SUBTITLE_BYTES) throw new Error("Caption files must be 3 MB or smaller.");
  const decode = (encoding, data, fatal = false) => new TextDecoder(encoding, { fatal }).decode(data);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return decode("utf-16le", bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return decode("utf-16be", bytes.subarray(2));
  try {
    return decode("utf-8", bytes, true).replace(/^\uFEFF/, "");
  } catch {
    try {
      return decode("gb18030", bytes, true);
    } catch {
      return decode("windows-1252", bytes);
    }
  }
}

function parseClock(text) {
  const m = text.trim().replace(",", ".").match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?$/);
  if (!m) return null;
  const [, h = "0", min, s, ms = "0"] = m;
  return Math.round(((Number(h) * 60 + Number(min)) * 60 + Number(s) + Number(ms.padEnd(3, "0")) / 1000) * 1e6);
}

export function detectFormat(text) {
  const source = String(text);
  if (/^\s*\[(Script Info|V4\+? Styles|Events)\]/im.test(source) || /^Dialogue:/m.test(source)) return "ass";
  if (source.includes("-->")) return /^\uFEFF?WEBVTT/.test(source) ? "vtt" : "srt";
  if (/^\s*\[\d+:\d+/m.test(source)) return "lrc";
  return null;
}

// Returns { cues, failed, format }: `failed` counts entries that could not be read.
export function parseSubtitleFile(text) {
  const source = String(text).replace(/\r\n?/g, "\n").replace(/^\uFEFF/, "");
  const format = detectFormat(source);
  if (!format) return { cues: [], failed: 0, format: null };
  const result = format === "ass" ? parseAss(source) : format === "lrc" ? parseLrc(source) : parseSrt(source);
  result.cues.sort((a, b) => a.start - b.start);
  return { ...result, format };
}

export function parseSubtitles(text) {
  return parseSubtitleFile(text).cues;
}

function parseSrt(source) {
  const cues = [];
  let failed = 0;
  for (const block of source.split(/\n[ \t]*\n/)) {
    const lines = block.split("\n").filter((l) => l.trim() !== "" && !/^WEBVTT/.test(l.trim()));
    if (!lines.length || /^(NOTE|STYLE|REGION)\b/.test(lines[0])) continue;
    const timing = lines.findIndex((l) => l.includes("-->"));
    if (timing < 0) {
      if (!/^\s*\d+\s*$/.test(lines.join(""))) failed += 1;
      continue;
    }
    const [a, b] = lines[timing].split("-->");
    const start = parseClock(a);
    const end = parseClock(b.trim().split(/\s+/)[0] || "");
    if (start == null || end == null || end <= start) {
      failed += 1;
      continue;
    }
    const body = lines.slice(timing + 1).join("\n").replace(/<[^>]+>/g, "").replace(/\{\\[^}]*\}/g, "").trim();
    if (body) cues.push({ start, end, text: body });
  }
  return { cues, failed };
}

function parseLrc(source) {
  const rows = [];
  let failed = 0;
  const offsetTag = source.match(/^\[offset:\s*([+-]?\d+)\]/im);
  // A positive LRC offset shows lyrics sooner.
  const offset = offsetTag ? -Number(offsetTag[1]) * 1000 : 0;
  const at = (min, sec) => Math.max(0, Math.round((Number(min) * 60 + Number(sec)) * 1e6) + offset);
  for (const line of source.split("\n")) {
    if (!line.trim()) continue;
    const stamps = [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!stamps.length) {
      if (!/^\s*\[[a-z#]+:.*\]\s*$/i.test(line)) failed += 1;
      continue;
    }
    const rest = line.replace(/\[[^\]]*\]/g, "");
    // Enhanced LRC carries <mm:ss.xx> stamps before every word.
    const parts = rest.split(/<(\d+):(\d+(?:\.\d+)?)>/);
    const words = [];
    for (let i = 1; i + 2 < parts.length + 1; i += 3) {
      const word = (parts[i + 2] || "").trim();
      if (word) words.push({ start: at(parts[i], parts[i + 1]), text: word });
      else if (words.length) words[words.length - 1].end = at(parts[i], parts[i + 1]);
    }
    const body = rest.replace(/<\d+:\d+(?:\.\d+)?>/g, "").replace(/\s+/g, " ").trim();
    for (const m of stamps) rows.push({ start: at(m[1], m[2]), text: body, words: stamps.length === 1 && words.length ? words : null });
  }
  rows.sort((a, b) => a.start - b.start);
  const cues = [];
  rows.forEach((row, i) => {
    if (!row.text) return; // an empty line only ends the previous one
    let next = i + 1;
    while (rows[next] && rows[next].start === row.start) next += 1;
    const end = rows[next]?.start ?? row.start + 4e6;
    const cue = { start: row.start, end, text: row.text };
    if (row.words) cue.words = row.words.map((w, k) => ({ start: w.start, end: w.end ?? row.words[k + 1]?.start ?? end, text: w.text }));
    cues.push(cue);
  });
  return { cues, failed };
}

function parseAss(source) {
  const cues = [];
  let failed = 0;
  let columns = ["layer", "start", "end", "style", "name", "marginl", "marginr", "marginv", "effect", "text"];
  let section = "";
  for (const line of source.split("\n")) {
    const head = line.match(/^\s*\[(.+)\]\s*$/);
    if (head) {
      section = head[1].toLowerCase();
      continue;
    }
    if (section && section !== "events") continue;
    if (/^Format:/i.test(line)) {
      columns = line.slice(7).split(",").map((c) => c.trim().toLowerCase());
      continue;
    }
    if (!/^Dialogue:/i.test(line)) continue;
    const parts = line.slice(9).split(",");
    if (parts.length < columns.length) {
      failed += 1;
      continue;
    }
    const values = parts.slice(0, columns.length - 1);
    values.push(parts.slice(columns.length - 1).join(","));
    const row = Object.fromEntries(columns.map((c, i) => [c, values[i]]));
    const start = parseClock(row.start || "");
    const end = parseClock(row.end || "");
    let body = row.text || "";
    if (/\{[^}]*\\p[1-9]/.test(body)) continue; // vector drawing, not a caption
    body = body.replace(/\{[^}]*\}/g, "").replace(/\\N/gi, "\n").replace(/\\h/g, " ").trim();
    if (start == null || end == null || end <= start) {
      failed += 1;
      continue;
    }
    if (body) cues.push({ start, end, text: body });
  }
  return { cues, failed };
}

// Two cues with identical timing are a bilingual pair.
export function pairBilingual(cues) {
  const out = [];
  for (const cue of cues) {
    const last = out[out.length - 1];
    if (last && !last.sub && last.start === cue.start && last.end === cue.end) last.sub = cue.text;
    else out.push({ ...cue });
  }
  return out;
}

function clock(us, sep) {
  const ms = Math.max(0, Math.round(us / 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(h)}:${p(m)}:${p(s)}${sep}${p(r, 3)}`;
}

const body = (cue) => (cue.sub ? `${cue.text}\n${cue.sub}` : cue.text);

export function toSrt(cues) {
  return cues.map((c, i) => `${i + 1}\n${clock(c.start, ",")} --> ${clock(c.end, ",")}\n${body(c).replace(/\n{2,}/g, "\n")}\n`).join("\n");
}

export function toVtt(cues) {
  return `WEBVTT\n\n${cues.map((c) => `${clock(c.start, ".")} --> ${clock(c.end, ".")}\n${body(c).replace(/\n{2,}/g, "\n")}\n`).join("\n")}`;
}

export function toTxt(cues) {
  return cues.map((c) => body(c)).join("\n") + (cues.length ? "\n" : "");
}

export function toLrc(cues) {
  const stamp = (us) => {
    const cs = Math.max(0, Math.round(us / 10000));
    const p = (n) => String(n).padStart(2, "0");
    return `[${p(Math.floor(cs / 6000))}:${p(Math.floor((cs % 6000) / 100))}.${p(cs % 100)}]`;
  };
  const lines = [];
  cues.forEach((c, i) => {
    for (const text of body(c).split("\n")) lines.push(`${stamp(c.start)}${text}`);
    // An empty stamp clears the line when the next one does not follow directly.
    if (!cues[i + 1] || cues[i + 1].start - c.end > 10000) lines.push(stamp(c.end));
  });
  return lines.join("\n") + (lines.length ? "\n" : "");
}

function assColor(hex, fallback = "FFFFFF") {
  const value = /^#?[0-9a-f]{6}/i.test(hex || "") ? String(hex).replace("#", "").slice(0, 6) : fallback;
  return `&H00${value.slice(4, 6)}${value.slice(2, 4)}${value.slice(0, 2)}`.toUpperCase();
}

export function toAss(cues, { width = 1920, height = 1080, font = "Arial", size = 60, color = "#ffffff", outline = "#000000", outlineWidth = 3, bold = false, italic = false, marginV = null } = {}) {
  const stamp = (us) => {
    const cs = Math.max(0, Math.round(us / 10000));
    const p = (n) => String(n).padStart(2, "0");
    return `${Math.floor(cs / 360000)}:${p(Math.floor((cs % 360000) / 6000))}:${p(Math.floor((cs % 6000) / 100))}.${p(cs % 100)}`;
  };
  const escape = (text) => text.replace(/\{/g, "(").replace(/\}/g, ")").replace(/\n/g, "\\N");
  const style = `Style: Default,${String(font).split(",")[0].replace(/['"]/g, "")},${Math.round(size)},${assColor(color)},${assColor(color)},${assColor(outline, "000000")},&H80000000,${bold ? -1 : 0},${italic ? -1 : 0},0,0,100,100,0,0,1,${outlineWidth},0,2,60,60,${marginV ?? Math.round(height * 0.08)},1`;
  return [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    style,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...cues.map((c) => `Dialogue: 0,${stamp(c.start)},${stamp(c.end)},Default,,0,0,0,,${escape(body(c))}`),
    "",
  ].join("\n");
}

export function formatSubtitles(cues, format, options) {
  if (format === "srt") return toSrt(cues);
  if (format === "vtt") return toVtt(cues);
  if (format === "txt") return toTxt(cues);
  if (format === "lrc") return toLrc(cues);
  if (format === "ass") return toAss(cues, options);
  throw new Error(`Unknown caption format: ${format}`);
}
