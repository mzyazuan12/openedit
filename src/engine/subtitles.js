// Subtitle import/export: SRT, WebVTT and LRC. Times are µs.

function parseClock(text) {
  const m = text.trim().replace(",", ".").match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?$/);
  if (!m) return null;
  const [, h = "0", min, s, ms = "0"] = m;
  return Math.round(((Number(h) * 60 + Number(min)) * 60 + Number(s) + Number(ms.padEnd(3, "0")) / 1000) * 1e6);
}

export function parseSubtitles(text) {
  const source = String(text).replace(/\r/g, "").replace(/^\uFEFF/, "");
  if (/^\s*\[\d+:\d+/m.test(source) && !source.includes("-->")) return parseLrc(source);
  const cues = [];
  for (const block of source.split(/\n{2,}/)) {
    const lines = block.split("\n").filter((l) => l.trim() !== "" && l.trim() !== "WEBVTT");
    const timing = lines.findIndex((l) => l.includes("-->"));
    if (timing < 0) continue;
    const [a, b] = lines[timing].split("-->");
    const start = parseClock(a);
    const end = parseClock(b.trim().split(/\s+/)[0]);
    if (start == null || end == null || end <= start) continue;
    const body = lines.slice(timing + 1).join("\n").replace(/<[^>]+>/g, "").trim();
    if (body) cues.push({ start, end, text: body });
  }
  return cues.sort((x, y) => x.start - y.start);
}

function parseLrc(source) {
  const rows = [];
  for (const line of source.split("\n")) {
    const stamps = [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    const body = line.replace(/\[[^\]]*\]/g, "").trim();
    for (const m of stamps) rows.push({ start: Math.round((Number(m[1]) * 60 + Number(m[2])) * 1e6), text: body });
  }
  rows.sort((a, b) => a.start - b.start);
  return rows.filter((r) => r.text).map((r, i) => ({ ...r, end: rows[i + 1]?.start ?? r.start + 4e6 }));
}

function clock(us, sep) {
  const ms = Math.round(us / 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(h)}:${p(m)}:${p(s)}${sep}${p(r, 3)}`;
}

export function toSrt(cues) {
  return cues.map((c, i) => `${i + 1}\n${clock(c.start, ",")} --> ${clock(c.end, ",")}\n${c.text}\n`).join("\n");
}

export function toVtt(cues) {
  return `WEBVTT\n\n${cues.map((c) => `${clock(c.start, ".")} --> ${clock(c.end, ".")}\n${c.text}\n`).join("\n")}`;
}
