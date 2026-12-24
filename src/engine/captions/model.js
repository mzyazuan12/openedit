// Caption track model. A caption is a text clip whose material has
// `caption: true`; it lives on a text track and carries per-word timing in
// segment.words ([{ start, end, text }] in µs from the clip's source origin,
// so a split or trimmed clip keeps its timing). `material.sub` is the second
// line of a bilingual caption. Every function is pure: project in, project out.

import { US, createMaterial, createSegment, createTrack, findSegment, segmentEnd } from "../project.js";
import { graphemes, normalizeWord, tokenize, wordRanges } from "./layout.js";
import { guessLanguage, isSpaceless, joinText, maxCharsFor, splitText } from "./language.js";

export const CAPTION_STYLE = Object.freeze({
  size: 48, color: "#ffffff", bold: false, align: "center", maxWidth: 0.85, stroke: { color: "#000000", thickness: 40 },
});
export const CAPTION_Y = 0.74;
const MIN = 100_000;

const transformFor = (y) => ({ x: 0, y, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, flipH: false, flipV: false });

function clone(project) {
  const next = structuredClone(project);
  next.updatedAt = Date.now();
  return next;
}

export function isCaption(project, segment) {
  const material = project.materials[segment?.materialId];
  return material?.kind === "text" && Boolean(material.caption);
}

export function listCaptions(project) {
  const out = [];
  for (const track of project.tracks) {
    for (const segment of track.segments) {
      if (!isCaption(project, segment)) continue;
      const material = project.materials[segment.materialId];
      out.push({ segment, material, track, start: segment.start, end: segmentEnd(segment), text: segment.text ?? material.text ?? "", sub: material.sub || "" });
    }
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

export const captionMaterialIds = (project) => listCaptions(project).map((c) => c.material.id);

function placeTrack(project) {
  const track = createTrack("text");
  const top = project.tracks.findIndex((t) => t.kind === "text");
  project.tracks.splice(top >= 0 ? top : 0, 0, track);
  return track;
}

const free = (track, start, end) => !track.locked && !track.segments.some((s) => s.start < end && segmentEnd(s) > start);

// Adds many captions at once. Cue times (and word times) are timeline µs.
export function addCaptions(project, cues, { style = CAPTION_STYLE, y = CAPTION_Y, captionAnim = null, lyrics = false, templateId = null, language = null } = {}) {
  const next = clone(project);
  const tracks = next.tracks.filter((t) => t.kind === "text" && t.segments.some((s) => next.materials[s.materialId]?.caption));
  const segmentIds = [];
  for (const cue of [...cues].sort((a, b) => a.start - b.start)) {
    const start = Math.max(0, Math.round(cue.start));
    const duration = Math.max(MIN, Math.round(cue.end - cue.start));
    const material = createMaterial("text", {
      name: String(cue.text).slice(0, 30) || "Caption",
      text: cue.text,
      caption: true,
      style: structuredClone(style),
      ...(cue.sub ? { sub: cue.sub } : {}),
      ...(lyrics ? { lyric: true } : {}),
      ...(templateId ? { captionTemplate: templateId } : {}),
      ...(language ? { language } : {}),
    });
    next.materials[material.id] = material;
    const fields = { start, duration, transform: transformFor(y) };
    if (cue.words?.length) fields.words = cue.words.map((w) => ({ start: Math.max(0, Math.round(w.start - start)), end: Math.max(0, Math.round(w.end - start)), text: w.text }));
    if (captionAnim) fields.captionAnim = structuredClone(captionAnim);
    const segment = createSegment(material, fields);
    let track = tracks.find((t) => free(t, start, start + duration));
    if (!track) {
      track = placeTrack(next);
      tracks.push(track);
    }
    track.segments.push(segment);
    track.segments.sort((a, b) => a.start - b.start);
    segmentIds.push(segment.id);
  }
  return { project: next, segmentIds };
}

// Gives new word timings to edited text: words that survive keep their times,
// new ones share the gap between their neighbours.
export function retimeWords(words, text, duration) {
  if (!words?.length) return words;
  const groups = [];
  for (const token of tokenize(text)) {
    if (token.space) continue;
    if (groups[token.word] == null) groups[token.word] = token.text;
    else groups[token.word] += token.text;
  }
  const fresh = groups.filter(Boolean);
  if (!fresh.length) return [];
  const a = words.map((w) => normalizeWord(w.text));
  const b = fresh.map(normalizeWord);
  // Longest common subsequence of old and new words.
  const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) table[i][j] = a[i] && a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  }
  const match = new Array(b.length).fill(-1);
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] && a[i] === b[j]) match[j++] = i++;
    else if (table[i + 1][j] >= table[i][j + 1]) i += 1;
    else j += 1;
  }
  const out = fresh.map((value, j) => (match[j] >= 0 ? { start: words[match[j]].start, end: words[match[j]].end, text: value } : { start: null, end: null, text: value }));
  const spanEnd = words[words.length - 1].end || duration;
  for (let j = 0; j < out.length; ) {
    if (out[j].start != null) {
      j += 1;
      continue;
    }
    let k = j;
    while (k < out.length && out[k].start == null) k += 1;
    // Unmatched run j..k-1 takes over the old words it replaces. With no
    // silence to use, it shares the time of the neighbouring word.
    let first = j;
    let last = k;
    let from = j > 0 ? out[j - 1].end : Math.min(words[0].start, k < out.length ? out[k].start : words[0].start);
    let to = k < out.length ? out[k].start : Math.max(spanEnd, from);
    if (to - from < (k - j) * 80_000) {
      if (j > 0) {
        first = j - 1;
        from = out[first].start;
      } else if (k < out.length) {
        last = k + 1;
        to = out[k].end;
      }
    }
    const total = out.slice(first, last).reduce((n, w) => n + w.text.length, 0) || 1;
    let at = from;
    for (let m = first; m < last; m += 1) {
      const share = ((to - from) * out[m].text.length) / total;
      out[m].start = Math.round(at);
      at += share;
      out[m].end = Math.round(at);
    }
    j = k;
  }
  return out;
}

export function setCaptionText(project, segmentId, text) {
  const next = clone(project);
  const found = findSegment(next, segmentId);
  if (!found) return project;
  const { segment } = found;
  const material = next.materials[segment.materialId];
  material.text = text;
  material.name = text.slice(0, 30) || "Caption";
  delete segment.text;
  if (segment.words) segment.words = retimeWords(segment.words, text, segment.duration);
  return next;
}

export function setCaptionSub(project, segmentId, sub) {
  const next = clone(project);
  const found = findSegment(next, segmentId);
  if (!found) return project;
  const material = next.materials[found.segment.materialId];
  if (sub) material.sub = sub;
  else delete material.sub;
  return next;
}

function splitProportional(value, ratio) {
  if (!value) return ["", ""];
  const spaces = [...value.matchAll(/\s+/g)].map((m) => m.index);
  const target = value.length * ratio;
  const at = spaces.length ? spaces.reduce((best, i) => (Math.abs(i - target) < Math.abs(best - target) ? i : best), spaces[0]) : Math.round(target);
  return [value.slice(0, at).trim(), value.slice(at).trim()];
}

// Splits a caption at a character position of its text.
export function splitCaption(project, segmentId, charIndex) {
  const found = findSegment(project, segmentId);
  if (!found) return { project, segmentId: null };
  const material = project.materials[found.segment.materialId];
  const text = found.segment.text ?? material.text ?? "";
  const head = text.slice(0, charIndex).trim();
  const tail = text.slice(charIndex).trim();
  if (!head || !tail || found.segment.duration < MIN * 2 || found.track.locked) return { project, segmentId: null };
  const next = clone(project);
  const { segment, track } = findSegment(next, segmentId);
  const origin = segment.sourceStart || 0;
  let at = Math.round((segment.duration * head.length) / (head.length + tail.length));
  const words = segment.words;
  let firstWords = null;
  let secondWords = null;
  if (words?.length) {
    const ranges = wordRanges(text, words);
    let cut = ranges.findIndex((r) => r && r.start >= charIndex);
    if (cut < 0) cut = words.length;
    if (cut > 0 && cut < words.length) at = words[cut].start - origin;
    at = Math.min(segment.duration - MIN, Math.max(MIN, at));
    firstWords = words.slice(0, cut);
    secondWords = words.slice(cut).map((w) => ({ ...w, start: Math.max(0, w.start - origin - at), end: Math.max(0, w.end - origin - at) }));
  }
  at = Math.min(segment.duration - MIN, Math.max(MIN, at));

  const original = next.materials[segment.materialId];
  const [subHead, subTail] = splitProportional(original.sub, head.length / (head.length + tail.length));
  const copy = createMaterial("text", { ...structuredClone(original), name: tail.slice(0, 30), text: tail, ...(subTail ? { sub: subTail } : {}) });
  copy.id = createMaterial("text").id;
  if (!subTail) delete copy.sub;
  next.materials[copy.id] = copy;

  const second = structuredClone(segment);
  second.id = createSegment(copy).id;
  second.materialId = copy.id;
  second.start = segment.start + at;
  second.duration = segment.duration - at;
  second.sourceStart = 0;
  delete second.text;
  if (secondWords) second.words = secondWords;
  if (second.animations) second.animations.in = null;

  original.text = head;
  original.name = head.slice(0, 30);
  if (subHead) original.sub = subHead;
  else delete original.sub;
  segment.duration = at;
  delete segment.text;
  if (firstWords) segment.words = firstWords;
  if (segment.animations) segment.animations.out = null;

  track.segments.push(second);
  track.segments.sort((a, b) => a.start - b.start);
  return { project: next, segmentId: second.id };
}

function dropSegments(project, ids) {
  for (const track of project.tracks) track.segments = track.segments.filter((s) => !ids.has(s.id));
  project.tracks = project.tracks.filter((t) => t.main || t.segments.length > 0);
  return project;
}

export function mergeCaptions(project, firstId, secondId) {
  const a0 = findSegment(project, firstId);
  const b0 = findSegment(project, secondId);
  if (!a0 || !b0 || firstId === secondId || a0.track.locked || b0.track.locked) return project;
  const next = clone(project);
  const a = findSegment(next, firstId).segment;
  const b = findSegment(next, secondId).segment;
  const ma = next.materials[a.materialId];
  const mb = next.materials[b.materialId];
  const originA = a.sourceStart || 0;
  const originB = b.sourceStart || 0;
  const shift = b.start - a.start;
  const words = [
    ...(a.words || []).map((w) => ({ ...w, start: w.start - originA, end: w.end - originA })),
    ...(b.words || []).map((w) => ({ ...w, start: w.start - originB + shift, end: w.end - originB + shift })),
  ];
  ma.text = joinText(a.text ?? ma.text ?? "", b.text ?? mb.text ?? "");
  ma.name = ma.text.slice(0, 30);
  if (ma.sub || mb.sub) ma.sub = joinText(ma.sub || "", mb.sub || "");
  delete a.text;
  a.duration = Math.max(segmentEnd(a), segmentEnd(b)) - a.start;
  a.sourceStart = 0;
  // Timings only make sense when both halves had them.
  if (a.words?.length && b.words?.length) a.words = words;
  else delete a.words;
  return dropSegments(next, new Set([secondId]));
}

export function deleteCaptions(project, segmentIds) {
  return dropSegments(clone(project), new Set(segmentIds));
}

// Moves captions in time. The shift is clamped so nothing starts before 0.
export function shiftCaptions(project, segmentIds, delta) {
  const ids = new Set(segmentIds || listCaptions(project).map((c) => c.segment.id));
  const starts = listCaptions(project).filter((c) => ids.has(c.segment.id)).map((c) => c.start);
  if (!starts.length) return project;
  const by = Math.max(Math.round(delta), -Math.min(...starts));
  const next = clone(project);
  for (const track of next.tracks) {
    for (const segment of track.segments) if (ids.has(segment.id)) segment.start += by;
    track.segments.sort((a, b) => a.start - b.start);
  }
  return next;
}

export function setCaptionTimes(project, segmentId, start, end) {
  const next = clone(project);
  const found = findSegment(next, segmentId);
  if (!found) return project;
  found.segment.start = Math.max(0, Math.round(start));
  found.segment.duration = Math.max(MIN, Math.round(end - found.segment.start));
  found.track.segments.sort((a, b) => a.start - b.start);
  return next;
}

// Adds an empty caption after `segmentId`: in the gap when there is one,
// otherwise in the second half of that caption.
export function insertCaptionAfter(project, segmentId) {
  const list = listCaptions(project);
  const i = list.findIndex((c) => c.segment.id === segmentId);
  if (i < 0) return { project, segmentId: null };
  const current = list[i];
  const following = current.track.segments.find((s) => s.start >= current.end);
  const gap = following ? following.start - current.end : 2 * US;
  const next = clone(project);
  const found = findSegment(next, segmentId);
  const source = next.materials[found.segment.materialId];
  let start = current.end;
  let duration = Math.min(2 * US, gap);
  if (gap < 300_000) {
    if (current.segment.duration < MIN * 2) return { project, segmentId: null };
    const half = Math.round(current.segment.duration / 2);
    found.segment.duration = half;
    start = current.start + half;
    duration = current.segment.duration - half;
  }
  const material = createMaterial("text", { name: "Caption", text: "", caption: true, style: structuredClone(source.style || CAPTION_STYLE) });
  next.materials[material.id] = material;
  const segment = createSegment(material, { start, duration, transform: structuredClone(found.segment.transform) });
  if (found.segment.captionAnim) segment.captionAnim = structuredClone(found.segment.captionAnim);
  found.track.segments.push(segment);
  found.track.segments.sort((a, b) => a.start - b.start);
  return { project: next, segmentId: segment.id };
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function findMatches(project, query, { matchCase = false } = {}) {
  if (!query) return [];
  const re = new RegExp(escapeRe(query), matchCase ? "g" : "gi");
  const out = [];
  for (const c of listCaptions(project)) {
    for (const field of ["text", "sub"]) {
      for (const m of c[field].matchAll(re)) out.push({ segmentId: c.segment.id, field, index: m.index, length: m[0].length });
    }
  }
  return out;
}

// Replaces every match, or only `only` (one entry of findMatches).
export function replaceInCaptions(project, query, replacement, { matchCase = false, only = null } = {}) {
  const matches = only ? [only] : findMatches(project, query, { matchCase });
  if (!matches.length) return { project, count: 0 };
  let next = project;
  const groups = new Map();
  for (const m of matches) {
    const key = `${m.segmentId}|${m.field}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  }
  for (const list of groups.values()) {
    const { segmentId, field } = list[0];
    const caption = listCaptions(next).find((c) => c.segment.id === segmentId);
    if (!caption) continue;
    let value = caption[field];
    for (const m of [...list].sort((a, b) => b.index - a.index)) value = value.slice(0, m.index) + replacement + value.slice(m.index + m.length);
    next = field === "text" ? setCaptionText(next, segmentId, value) : setCaptionSub(next, segmentId, value);
  }
  return { project: next, count: matches.length };
}

// Merges a style patch into captions (all of them by default). A key set to
// null removes that decoration.
export function applyStyleToCaptions(project, patch, segmentIds = null) {
  const ids = segmentIds && new Set(segmentIds);
  const next = clone(project);
  for (const c of listCaptions(next)) {
    if (ids && !ids.has(c.segment.id)) continue;
    c.material.style = { ...(c.material.style || {}), ...structuredClone(patch) };
  }
  return next;
}

export function patchCaptionSegments(project, patch, segmentIds = null) {
  const ids = segmentIds && new Set(segmentIds);
  const next = clone(project);
  for (const c of listCaptions(next)) {
    if (ids && !ids.has(c.segment.id)) continue;
    for (const [key, value] of Object.entries(patch)) {
      c.segment[key] = value && typeof value === "object" && !Array.isArray(value) && c.segment[key] ? { ...c.segment[key], ...value } : structuredClone(value);
    }
  }
  return next;
}

// Cues for export, in timeline order.
export function captionCues(project, { bilingual = true, only = null } = {}) {
  return listCaptions(project)
    .filter((c) => c.text.trim() && (!only || (only === "lyrics" ? c.material.lyric : !c.material.lyric)))
    .map((c) => {
      const origin = c.segment.sourceStart || 0;
      const words = c.segment.words?.map((w) => ({ start: c.start + w.start - origin, end: c.start + w.end - origin, text: w.text }));
      return { start: c.start, end: c.end, text: c.text, ...(bilingual && c.sub ? { sub: c.sub } : {}), ...(words ? { words } : {}) };
    });
}

// A pasted script becomes captions timed by reading speed.
export function scriptToCues(script, { start = 0, language = guessLanguage(script), maxChars = maxCharsFor(language) } = {}) {
  const speed = isSpaceless(language) || language === "ko" ? 5 : 15; // characters per second
  let at = Math.round(start);
  return splitText(script, language, maxChars).map((text) => {
    const duration = Math.round(Math.min(7, Math.max(1, graphemes(text).length / speed)) * US);
    const cue = { start: at, end: at + duration, text };
    at += duration;
    return cue;
  });
}
