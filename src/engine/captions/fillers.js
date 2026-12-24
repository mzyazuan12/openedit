// "Remove filler words": finds filler words, immediate repeats and long pauses
// in caption word timings, and cuts the matching time out of the timeline.

import { findSegment } from "../project.js";
import * as ops from "../ops.js";
import { normalizeWord, wordRanges } from "./layout.js";
import { baseLanguage, guessLanguage, joinText } from "./language.js";
import { listCaptions } from "./model.js";

export const MIN_PAUSE = 800_000;
const PAUSE_PADDING = 100_000; // silence kept on each side of a cut pause
const MIN_CUT = 66_000;

// `always` words are fillers wherever they are; `hedge` words or phrases only
// when set off by a pause or a comma.
export const FILLERS = {
  en: { always: ["um", "umm", "uh", "uhh", "uhm", "er", "erm", "ah", "hmm", "mm", "mhm", "huh"], hedge: ["like", "you know", "i mean", "sort of", "kind of", "basically", "actually", "literally", "so yeah"] },
  es: { always: ["eh", "em", "mmm", "este"], hedge: ["o sea", "pues", "bueno", "digamos"] },
  fr: { always: ["euh", "heu", "bah", "hein", "hum"], hedge: ["ben", "genre", "du coup", "tu vois", "en fait"] },
  de: { always: ["äh", "ähm", "öh", "öhm", "hm", "mhm"], hedge: ["also", "halt", "quasi", "sozusagen"] },
  pt: { always: ["hum", "hã", "ahn", "éé"], hedge: ["tipo", "né", "então", "sabe"] },
  it: { always: ["ehm", "uhm", "mmm", "eh"], hedge: ["cioè", "tipo", "allora", "insomma"] },
  nl: { always: ["eh", "ehm", "uhm"], hedge: ["zeg maar", "weet je"] },
  ru: { always: ["э", "эм", "ээ", "мм"], hedge: ["ну", "типа", "как бы", "короче"] },
  tr: { always: ["ııı", "eee", "hmm"], hedge: ["şey", "yani", "işte"] },
  id: { always: ["eh", "em", "hmm", "eee"], hedge: ["anu", "gitu", "apa namanya"] },
  hi: { always: ["अं", "उम", "हम्म"], hedge: ["मतलब", "यानी"] },
  ur: { always: ["اں", "ہمم"], hedge: ["مطلب", "یعنی"] },
  ar: { always: ["امم", "آه"], hedge: ["يعني"] },
  ja: { always: ["えー", "ええと", "えーと", "あのー", "そのー", "えっと", "うーん"], hedge: ["あの", "その", "まあ", "なんか"] },
  ko: { always: ["음", "어", "으음", "에"], hedge: ["그", "이제", "뭐", "약간"] },
  zh: { always: ["嗯", "呃", "啊", "唔", "额"], hedge: ["那个", "就是", "然后", "这个"] },
};

const PUNCTUATED = /[,.;:，、。；：…—-]["'”’)]*$/;

// Flat list of timed words on the timeline, in order.
export function timelineWords(project) {
  const out = [];
  for (const c of listCaptions(project)) {
    const origin = c.segment.sourceStart || 0;
    const ranges = c.segment.words?.length ? wordRanges(c.text, c.segment.words) : [];
    (c.segment.words || []).forEach((w, index) => {
      const start = c.start + w.start - origin;
      const end = c.start + w.end - origin;
      if (end <= c.start || start >= c.end) return;
      // The caption text carries the punctuation and spelling the user sees.
      const range = ranges[index];
      const after = range ? c.text.slice(range.end).match(/^[,.;:!?，、。！？…—-]+/)?.[0] || "" : "";
      out.push({ segmentId: c.segment.id, index, text: w.text, punctuated: PUNCTUATED.test(w.text + after), start: Math.max(c.start, start), end: Math.min(c.end, end) });
    });
  }
  return out.sort((a, b) => a.start - b.start);
}

// Items { id, type: "filler"|"repeat"|"pause", text, words: [{segmentId,
// index}], start, end } (timeline µs).
export function detectFillers(project, { language = null, minPause = MIN_PAUSE } = {}) {
  const words = timelineWords(project);
  const lang = baseLanguage(language) || guessLanguage(words.map((w) => w.text).join(" "));
  const lists = FILLERS[lang] || FILLERS.en;
  const always = new Set(lists.always);
  const hedge = lists.hedge.map((p) => p.split(" "));
  const norm = words.map((w) => normalizeWord(w.text));
  const used = new Set();
  const items = [];
  const add = (type, from, to, start, end) => {
    const list = words.slice(from, to + 1);
    for (let i = from; i <= to; i += 1) used.add(i);
    items.push({ id: `${type}-${from}`, type, text: list.reduce((s, w) => joinText(s, w.text), ""), words: list.map((w) => ({ segmentId: w.segmentId, index: w.index })), start, end });
  };
  const gapBefore = (i) => (i > 0 ? words[i].start - words[i - 1].end : Infinity);
  const gapAfter = (i) => (i < words.length - 1 ? words[i + 1].start - words[i].end : Infinity);

  for (let i = 0; i < words.length; i += 1) {
    if (used.has(i) || !norm[i]) continue;
    if (always.has(norm[i])) {
      add("filler", i, i, words[i].start, words[i].end);
      continue;
    }
    const phrase = hedge.find((p) => p.every((part, k) => norm[i + k] === part));
    if (phrase) {
      const last = i + phrase.length - 1;
      const leading = i === 0 || words[i - 1].punctuated || gapBefore(i) >= 150_000;
      const trailing = words[last].punctuated || gapAfter(last) >= 150_000;
      if (leading && trailing) add("filler", i, last, words[i].start, words[last].end);
    }
  }
  // Immediate repeats: "the the", "I was I was". The first copy is removed.
  for (let size = 3; size >= 1; size -= 1) {
    for (let i = 0; i + size * 2 <= words.length; i += 1) {
      let same = true;
      for (let k = 0; k < size; k += 1) {
        if (!norm[i + k] || norm[i + k] !== norm[i + size + k] || used.has(i + k)) same = false;
      }
      if (!same || words[i + size - 1].punctuated && /[.!?。！？]$/.test(words[i + size - 1].text)) continue;
      if (words[i + size].start - words[i + size - 1].end > 1_500_000) continue;
      add("repeat", i, i + size - 1, words[i].start, Math.max(words[i + size - 1].end, words[i + size].start));
    }
  }
  for (let i = 1; i < words.length; i += 1) {
    const gap = words[i].start - words[i - 1].end;
    if (gap >= minPause) {
      items.push({ id: `pause-${i}`, type: "pause", text: `${(gap / 1e6).toFixed(1)}s`, words: [], start: words[i - 1].end + PAUSE_PADDING, end: words[i].start - PAUSE_PADDING });
    }
  }
  return items.sort((a, b) => a.start - b.start);
}

export function mergeRanges(ranges, minimum = MIN_CUT) {
  const sorted = ranges.map((r) => ({ start: Math.round(r.start), end: Math.round(r.end) })).filter((r) => r.end > r.start).sort((a, b) => a.start - b.start);
  const out = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end + 30_000) last.end = Math.max(last.end, r.end);
    else out.push({ ...r });
  }
  return out.filter((r) => r.end - r.start >= minimum);
}

// Where timeline time `t` lands once the ranges are cut out.
export function remapTime(ranges, t) {
  let removed = 0;
  for (const r of ranges) {
    if (t <= r.start) break;
    removed += Math.min(t, r.end) - r.start;
  }
  return t - removed;
}

const isMedia = (track) => track.kind === "video" || track.kind === "audio";

// Cuts `ranges` out of every unlocked track: media clips are split and the
// pieces dropped; text, stickers and effects shrink; later clips move left.
// Commit the result with { base: result } so linkage does not shift it again.
export function cutRanges(project, ranges) {
  const cuts = mergeRanges(ranges);
  if (!cuts.length) return project;
  let next = project;
  for (const cut of [...cuts].reverse()) {
    for (const time of [cut.end, cut.start]) {
      const ids = next.tracks.filter(isMedia).flatMap((t) => t.segments.map((s) => s.id));
      if (ids.length) next = ops.splitAt(next, time, ids);
    }
  }
  next = structuredClone(next);
  next.updatedAt = Date.now();
  const inside = (t) => cuts.some((r) => t > r.start && t < r.end);
  // Old main positions are needed before anything moves.
  for (const track of next.tracks) {
    if (track.locked) continue;
    const kept = [];
    for (const segment of track.segments) {
      const start = segment.start;
      const end = start + segment.duration;
      if (isMedia(track)) {
        if (inside(start + segment.duration / 2)) continue;
        segment.start = remapTime(cuts, start);
        kept.push(segment);
        continue;
      }
      const newStart = remapTime(cuts, start);
      const newEnd = remapTime(cuts, end);
      if (newEnd - newStart < ops.MIN_DURATION) continue;
      const origin = segment.sourceStart || 0;
      const local = (value) => Math.min(newEnd - newStart, Math.max(0, remapTime(cuts, start + value) - newStart));
      if (segment.words) {
        segment.words = segment.words.map((w) => ({ ...w, start: local(w.start - origin), end: local(w.end - origin) }));
        segment.sourceStart = 0;
      }
      if (segment.keyframes) {
        for (const [key, list] of Object.entries(segment.keyframes)) segment.keyframes[key] = list.map((k) => ({ ...k, t: local(k.t) }));
      }
      segment.start = newStart;
      segment.duration = newEnd - newStart;
      kept.push(segment);
    }
    track.segments = kept;
  }
  next.markers = next.markers.map((m) => ({ ...m, time: remapTime(cuts, m.time) }));
  next.tracks = next.tracks.filter((t) => t.main || t.segments.length > 0);
  return ops.reflowMain(next);
}

// Removes the chosen items: their words leave the captions, then their time is
// cut from the timeline.
export function removeFillers(project, items) {
  if (!items.length) return project;
  const drop = new Map();
  for (const item of items) {
    for (const w of item.words) {
      if (!drop.has(w.segmentId)) drop.set(w.segmentId, new Set());
      drop.get(w.segmentId).add(w.index);
    }
  }
  let next = structuredClone(project);
  const empty = [];
  for (const [segmentId, indexes] of drop) {
    const found = findSegment(next, segmentId);
    if (!found) continue;
    const { segment } = found;
    const material = next.materials[segment.materialId];
    let text = segment.text ?? material.text ?? "";
    const ranges = wordRanges(text, segment.words || []);
    for (const i of [...indexes].sort((a, b) => b - a)) {
      const range = ranges[i];
      if (!range) continue;
      const tail = text.slice(range.end).match(/^[,.;:，、。；：…]*[ \t]*/)[0];
      text = text.slice(0, range.start) + text.slice(range.end + tail.length);
    }
    text = text.replace(/[ \t]{2,}/g, " ").replace(/[ \t]*,\s*$/, "").trim();
    material.text = text;
    material.name = text.slice(0, 30) || "Caption";
    delete segment.text;
    segment.words = (segment.words || []).filter((w, i) => !indexes.has(i));
    if (!text) empty.push(segmentId);
  }
  next = cutRanges(next, items);
  if (empty.length) {
    const ids = new Set(empty);
    for (const track of next.tracks) track.segments = track.segments.filter((s) => !ids.has(s.id));
    next.tracks = next.tracks.filter((t) => t.main || t.segments.length > 0);
  }
  return next;
}
