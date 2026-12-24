"use strict";
// Speech-recognition words → caption cues. Pure (tested).
//
// Segmentation follows the reference editor's auto-caption rules:
// - one caption line holds at most `maxChars` characters, by language group:
//   15 for Chinese, 32 for Japanese/Korean/Thai, 55 for the main alphabetic
//   languages and 60 for the others;
// - a caption ends at the end of a sentence;
// - a pause of 0.8 s or more always starts a new caption (the reference's
//   minimum pause length); shorter pauses and clause punctuation are preferred
//   break points once the line is half full;
// - optional `maxWords` (the reference's "words per line" setting, default auto).
// Captions are also kept under 7 s so they stay readable.

const CHARS_15 = new Set(["zh", "yue"]);
const CHARS_32 = new Set(["ja", "ko", "th"]);
const CHARS_55 = new Set(["ar", "bn", "my", "nl", "en", "fr", "de", "id", "it", "kk", "ms", "fil", "tl", "pl", "pt", "ro", "ru", "es", "tr", "vi", "hi"]);
const CHARS_60 = new Set(["bg", "cs", "hu", "km", "ur", "da", "fi", "he", "iw", "ne", "no", "nn", "pa", "ps", "sv", "el", "az", "ha", "ku", "sw", "uk", "sd", "zu", "kn", "ml", "mr", "ta", "te"]);
// Languages written without spaces between words.
const NO_SPACE = new Set(["zh", "yue", "ja", "th", "lo", "my", "km", "bo"]);

function baseLang(language) {
  return String(language || "").toLowerCase().split(/[-_]/)[0];
}

function maxCharsFor(language) {
  const l = baseLang(language);
  if (CHARS_15.has(l)) return 15;
  if (CHARS_32.has(l)) return 32;
  if (CHARS_60.has(l)) return 60;
  return 55;
}

const SENTENCE_END = /[.!?。！？…]["'”’»)]*$/;
const CLAUSE_END = /[,;:，、；：—–-]["'”’»)]*$/;
const ABBREV = /^(mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|e\.g|i\.e)\.$/i;

function endsSentence(text) {
  return SENTENCE_END.test(text) && !ABBREV.test(text);
}

function joinWords(words) {
  let s = "";
  words.forEach((w, i) => {
    s += (i > 0 && w.space ? " " : "") + w.text;
  });
  return s.trim();
}

// Characters as a viewer reads them (code points, not UTF-16 units).
function textLength(text) {
  return [...text].length;
}

const SPECIAL_TOKEN = /^\s*(\[_[A-Z_]+\d*\]|<\|[^|]*\|>)\s*$/;
const NON_SPEECH = /^\s*[\[(（【♪*].*[\])）】♪*]\s*$/;

// whisper.cpp `-ojf` JSON → words [{ start, end, text, space }] (µs, relative
// to the audio). Tokens that do not start with a space continue the previous
// word, except in languages without spaces where every token is a word.
function wordsFromWhisperCpp(json, { language } = {}) {
  const lang = baseLang(language || (json && json.result && json.result.language));
  const perToken = NO_SPACE.has(lang);
  const words = [];
  for (const seg of (json && json.transcription) || []) {
    const segText = String(seg.text || "");
    if (!segText.trim() || NON_SPEECH.test(segText)) continue;
    let current = null;
    for (const tok of seg.tokens || []) {
      let text = String(tok.text || "");
      if (SPECIAL_TOKEN.test(text) || text.startsWith("[_")) continue;
      // A byte-level token that does not decode on its own.
      text = text.replace(/\uFFFD/g, "");
      const fromMs = Math.max(0, Number(tok.offsets && tok.offsets.from) || 0);
      const toMs = Math.max(fromMs, Number(tok.offsets && tok.offsets.to) || 0);
      const from = fromMs * 1000;
      const to = toMs * 1000;
      const space = /^\s/.test(text);
      const trimmed = text.trim();
      if (!trimmed) continue;
      const punctuation = /^[\p{P}\p{S}]+$/u.test(trimmed);
      if (current && (punctuation || (!space && !perToken))) {
        current.text += trimmed;
        // Punctuation tokens are often stamped at the following pause.
        if (!punctuation) current.end = Math.max(current.end, to);
        continue;
      }
      current = { start: from, end: to, text: trimmed, space: perToken ? false : space || words.length > 0 };
      words.push(current);
    }
  }
  return cleanWords(words);
}

// transformers.js ASR output ({ chunks: [{ text, timestamp: [s, e] }] }) → words.
function wordsFromChunks(chunks, { language } = {}) {
  const perToken = NO_SPACE.has(baseLang(language));
  const words = [];
  for (const c of chunks || []) {
    const raw = String(c.text || "");
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const [s, e] = c.timestamp || [];
    const start = Math.round((Number(s) || 0) * 1e6);
    const end = Math.round((Number.isFinite(Number(e)) && e != null ? Number(e) : Number(s) || 0) * 1e6);
    const prev = words[words.length - 1];
    if (prev && /^[\p{P}\p{S}]+$/u.test(trimmed)) {
      prev.text += trimmed;
      continue;
    }
    words.push({ start, end: Math.max(start, end), text: trimmed, space: !perToken && words.length > 0 });
  }
  return cleanWords(words);
}

// Drops bracketed non-speech markers and fixes ordering/overlaps.
function cleanWords(words) {
  const out = [];
  let depth = 0;
  for (const w of words) {
    const t = w.text;
    if (/^[\[(（【]/.test(t)) depth += 1;
    const inside = depth > 0;
    if (/[\])）】]$/.test(t)) depth = Math.max(0, depth - 1);
    if (inside || /^[♪*]+$/.test(t)) continue;
    out.push({ ...w });
  }
  for (let i = 0; i < out.length; i += 1) {
    const w = out[i];
    if (i > 0 && w.start < out[i - 1].start) w.start = out[i - 1].start;
    if (w.end < w.start) w.end = w.start;
    if (i > 0 && out[i - 1].end > w.start) out[i - 1].end = Math.max(out[i - 1].start, w.start);
  }
  return spreadCollapsed(out);
}

const COLLAPSED = 20_000; // shorter than any spoken word
const SPOKEN = 160_000; // a quick word

// After a pause the recogniser often stamps the first words with one and the
// same time. They share the time up to the end of the next properly timed word
// and, when that is too little, part of the pause before them.
function spreadCollapsed(words) {
  for (let i = 0; i < words.length; i += 1) {
    if (words[i].end - words[i].start >= COLLAPSED) continue;
    let last = i;
    while (last + 1 < words.length && words[last].end - words[last].start < COLLAPSED && words[last + 1].start - words[last].end < COLLAPSED) last += 1;
    const run = words.slice(i, last + 1);
    const end = words[last].end;
    const free = i > 0 ? words[i - 1].end : 0;
    const start = Math.max(Math.min(free, words[i].start), Math.min(words[i].start, end - SPOKEN * run.length));
    const letters = run.reduce((n, w) => n + textLength(w.text), 0) || 1;
    let at = start;
    for (const w of run) {
      w.start = Math.round(at);
      at += ((end - start) * textLength(w.text)) / letters;
      w.end = Math.round(at);
    }
    i = last;
  }
  return words;
}

// Best place to break `cur` (index of the first word of the second part),
// looking only in the second half. Prefers clause punctuation, then the
// longest pause. Returns -1 when there is no good break.
function bestBreak(cur) {
  let best = -1;
  let bestScore = 0;
  for (let k = Math.ceil(cur.length / 2); k < cur.length; k += 1) {
    const prev = cur[k - 1];
    const gap = cur[k].start - prev.end;
    let score = gap / 1e6;
    if (CLAUSE_END.test(prev.text)) score += 0.5;
    if (endsSentence(prev.text)) score += 1;
    if (score > bestScore) {
      bestScore = score;
      best = k;
    }
  }
  return bestScore >= 0.15 ? best : -1;
}

function splitCues(words, { language, maxChars, maxWords = null, pause = 800_000, maxDuration = 7_000_000, offset = 0, tail = 300_000 } = {}) {
  const limit = Math.max(4, Number(maxChars) || maxCharsFor(language));
  const wordLimit = Number(maxWords) > 0 ? Math.floor(Number(maxWords)) : Infinity;
  const groups = [];
  let cur = [];
  const flush = (upto = cur.length) => {
    if (upto > 0) groups.push(cur.slice(0, upto));
    cur = cur.slice(upto);
  };
  for (const w of words) {
    if (cur.length) {
      const prev = cur[cur.length - 1];
      const gap = w.start - prev.end;
      const curLen = textLength(joinWords(cur));
      const nextLen = textLength(joinWords([...cur, w]));
      if (gap >= pause || endsSentence(prev.text)) {
        flush();
      } else if (nextLen > limit || cur.length >= wordLimit || w.end - cur[0].start > maxDuration) {
        const k = bestBreak(cur);
        flush(k > 0 ? k : cur.length);
      } else if ((CLAUSE_END.test(prev.text) && curLen >= limit * 0.6) || (gap >= 350_000 && curLen >= limit * 0.4)) {
        flush();
      }
      // A carried-over remainder can still be too long with the new word.
      while (cur.length && (textLength(joinWords([...cur, w])) > limit || cur.length >= wordLimit)) flush(1);
    }
    cur.push(w);
  }
  flush();

  const cues = groups.map((g) => ({
    start: Math.round(g[0].start + offset),
    end: Math.round(g[g.length - 1].end + offset),
    text: joinWords(g),
    words: g.map((w) => ({ start: Math.round(w.start + offset), end: Math.round(w.end + offset), text: w.text })),
  }));
  // Hold each caption a little into the following silence, never overlapping.
  for (let i = 0; i < cues.length; i += 1) {
    const next = cues[i + 1];
    const room = next ? next.start - cues[i].end : tail;
    cues[i].end += Math.max(0, Math.min(tail, room));
    if (cues[i].end <= cues[i].start) cues[i].end = cues[i].start + 100_000;
  }
  return cues.filter((c) => c.text);
}

module.exports = { maxCharsFor, splitCues, wordsFromWhisperCpp, wordsFromChunks, cleanWords, joinWords, textLength, endsSentence, baseLang, NO_SPACE };
