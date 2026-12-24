// Pure text layout: tokens, word ranges, line wrapping, curved, wave and
// vertical placement, auto-fit. `measure(text)` returns a width in pixels, so
// everything here runs without a canvas.

const CJK = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\u30FC\\u3000-\\u303F\\uFF00-\\uFF65";
const TOKEN_RE = new RegExp(`\\s+|[${CJK}]|[^\\s${CJK}]+`, "gu");
const NO_BREAK_BEFORE = /^[。、，．！？：；）」』】〉》ー\u3063\u3083\u3085\u3087!?,.:;)\]}]/u;

const segmenter = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter() : null;

export function graphemes(text) {
  if (!segmenter) return [...String(text)];
  return Array.from(segmenter.segment(String(text)), (s) => s.segment);
}

const core = (word) => String(word).toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

export const normalizeWord = core;

// Character range of every timed word inside `text`, searched in order.
export function wordRanges(text, words) {
  const lower = String(text).toLowerCase();
  let cursor = 0;
  return words.map((word) => {
    const needle = core(word.text) || String(word.text).trim().toLowerCase();
    const at = needle ? lower.indexOf(needle, cursor) : -1;
    if (at < 0) return null;
    cursor = at + needle.length;
    return { start: at, end: cursor };
  });
}

// Splits one string into [{ text, start, space, word }]. `word` is the index of
// the timed word the token belongs to, or a running count without timings.
export function tokenize(text, words = null) {
  const source = String(text);
  const ranges = words?.length ? wordRanges(source, words) : null;
  const tokens = [];
  let count = -1;
  let glue = false;
  for (const match of source.matchAll(TOKEN_RE)) {
    const value = match[0];
    const space = /^\s+$/.test(value);
    const token = { text: value, start: match.index, space, word: -1 };
    if (!space) {
      if (ranges) {
        const end = match.index + value.length;
        for (let i = 0; i < ranges.length; i += 1) if (ranges[i] && ranges[i].start < end) token.word = i;
        if (token.word < 0) token.word = 0;
      } else {
        if (!glue || !NO_BREAK_BEFORE.test(value)) count += 1;
        token.word = Math.max(0, count);
        glue = true;
      }
    } else glue = false;
    tokens.push(token);
  }
  return tokens;
}

export function lineWidth(text, measure, spacing = 0) {
  if (!text) return 0;
  return measure(text) + spacing * Math.max(0, graphemes(text).length - 1);
}

// Greedy wrap. Lines break at spaces and between CJK characters, honouring
// hard newlines, `maxWidth` (pixels) and `maxChars` (characters per line).
export function wrapText(text, { measure, maxWidth = Infinity, maxChars = 0, spacing = 0, words = null } = {}) {
  const tokens = tokenize(text, words);
  const lines = [];
  let current = [];
  const textOf = (list) => list.map((t) => t.text).join("");
  const push = () => {
    while (current.length && current[current.length - 1].space) current.pop();
    const value = textOf(current);
    lines.push({ tokens: current, text: value, width: lineWidth(value, measure, spacing) });
    current = [];
  };
  for (const token of tokens) {
    if (token.space && token.text.includes("\n")) {
      const breaks = token.text.split("\n").length - 1;
      for (let i = 0; i < breaks; i += 1) push();
      continue;
    }
    if (token.space) {
      if (current.length) current.push(token);
      continue;
    }
    const candidate = textOf(current) + token.text;
    const tooWide = lineWidth(candidate, measure, spacing) > maxWidth;
    const tooLong = maxChars > 0 && graphemes(candidate).length > maxChars;
    if (current.length && (tooWide || tooLong) && !NO_BREAK_BEFORE.test(token.text)) push();
    current.push(token);
  }
  push();
  return lines;
}

// Places glyphs (by advance width) on an arc of `angle` degrees. Positive
// angles arch upward, negative ones downward. Returns centres relative to the
// middle of the text baseline, y down, with the glyph's rotation in radians.
export function arcLayout(advances, angle) {
  const total = advances.reduce((a, b) => a + b, 0);
  const theta = (Math.abs(angle) * Math.PI) / 180;
  let s = 0;
  return advances.map((w) => {
    const centre = s + w / 2 - total / 2;
    s += w;
    if (theta < 0.001 || total <= 0) return { x: centre, y: 0, rot: 0 };
    const radius = total / theta;
    const phi = centre / radius;
    const sag = radius * (1 - Math.cos(phi));
    const sign = angle > 0 ? 1 : -1;
    // Centre the arc on the text's own middle line.
    const shift = (radius * (1 - Math.cos(theta / 2))) / 2;
    return { x: radius * Math.sin(phi), y: sign * (sag - shift), rot: sign * phi };
  });
}

export function waveLayout(advances, amplitude, cycles = 1.5) {
  const total = advances.reduce((a, b) => a + b, 0) || 1;
  let s = 0;
  return advances.map((w) => {
    const centre = s + w / 2;
    s += w;
    const phase = (centre / total) * cycles * Math.PI * 2;
    const slope = (amplitude * Math.cos(phase) * cycles * Math.PI * 2) / total;
    return { x: centre - total / 2, y: amplitude * Math.sin(phase), rot: Math.atan(slope) };
  });
}

// Vertical typesetting: every paragraph is a column of upright characters.
// CJK columns run right to left. `valign` aligns columns of unequal height.
export function verticalLayout(text, { advance, columnWidth, valign = "top" }) {
  const columns = String(text).split("\n").map((line) => graphemes(line));
  const rtl = new RegExp(`[${CJK}]`, "u").test(text);
  const height = Math.max(1, ...columns.map((c) => c.length)) * advance;
  const width = columns.length * columnWidth;
  const out = [];
  let index = 0;
  columns.forEach((chars, col) => {
    const x = (rtl ? columns.length - 1 - col : col) * columnWidth + columnWidth / 2 - width / 2;
    const used = chars.length * advance;
    const top = -height / 2 + (valign === "bottom" ? height - used : valign === "middle" || valign === "center" ? (height - used) / 2 : 0);
    chars.forEach((text_, row) => {
      out.push({ text: text_, x, y: top + row * advance + advance / 2, column: col, index: index++ });
    });
    index += 1; // the newline
  });
  return { glyphs: out, width, height };
}

// Largest size (<= start) whose block fits the box. `blockSize(px)` returns
// { width, height } for a candidate size.
export function fitSize(start, box, blockSize, min = 8) {
  const fits = (px) => {
    const b = blockSize(px);
    return b.width <= box.width && b.height <= box.height;
  };
  if (fits(start)) return start;
  let lo = min;
  let hi = start;
  for (let i = 0; i < 24 && hi - lo > 0.5; i += 1) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

export function applyCase(text, mode) {
  const value = String(text);
  if (mode === "upper") return value.toUpperCase();
  if (mode === "lower") return value.toLowerCase();
  if (mode === "title") return value.replace(/(^|[\s\-"“(])(\p{Ll})/gu, (m, a, b) => a + b.toUpperCase());
  return value;
}
