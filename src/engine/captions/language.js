// Per-language caption line limits, language guessing and line breaking.

import { graphemes, tokenize } from "./layout.js";

const CHARS_15 = new Set(["zh", "yue"]);
const CHARS_32 = new Set(["ja", "ko", "th"]);
const CHARS_60 = new Set(["bg", "cs", "hu", "km", "ur", "da", "fi", "he", "iw", "ne", "no", "nn", "pa", "ps", "sv", "el", "az", "ha", "ku", "sw", "uk", "sd", "zu", "kn", "ml", "mr", "ta", "te"]);
const NO_SPACE = new Set(["zh", "yue", "ja", "th", "lo", "my", "km", "bo"]);

export const baseLanguage = (language) => String(language || "").toLowerCase().split(/[-_]/)[0];

export function maxCharsFor(language) {
  const l = baseLanguage(language);
  if (CHARS_15.has(l)) return 15;
  if (CHARS_32.has(l)) return 32;
  if (CHARS_60.has(l)) return 60;
  return 55;
}

export const isSpaceless = (language) => NO_SPACE.has(baseLanguage(language));

export function guessLanguage(text) {
  const s = String(text);
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(s)) return "ja";
  if (/\p{Script=Hangul}/u.test(s)) return "ko";
  if (/\p{Script=Han}/u.test(s)) return "zh";
  if (/\p{Script=Thai}/u.test(s)) return "th";
  if (/\p{Script=Arabic}/u.test(s)) return "ar";
  if (/\p{Script=Cyrillic}/u.test(s)) return "ru";
  if (/\p{Script=Devanagari}/u.test(s)) return "hi";
  return "en";
}

// Joins two caption fragments the way the language writes them.
export function joinText(a, b) {
  const left = String(a).trim();
  const right = String(b).trim();
  if (!left) return right;
  if (!right) return left;
  const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}。、！？，]/u;
  return cjk.test(left.slice(-1)) && cjk.test(right[0]) ? left + right : `${left} ${right}`;
}

const SENTENCE_END = /[.!?。！？…]["'”’»)]*\s*$/;
const CLAUSE_END = /[,;:，、；：—–]["'”’»)]*\s*$/;

const length = (s) => graphemes(s.trim()).length;

// Splits long text into caption-sized pieces: at sentence ends, then clause
// punctuation, then word boundaries, each at most `maxChars` characters.
export function splitText(text, language = guessLanguage(text), maxChars = maxCharsFor(language)) {
  const out = [];
  for (const paragraph of String(text).split(/\n+/)) {
    const tokens = tokenize(paragraph);
    let current = [];
    const flush = (count = current.length) => {
      const piece = current.slice(0, count).map((t) => t.text).join("").trim();
      if (piece) out.push(piece);
      current = current.slice(count);
      while (current.length && current[0].space) current.shift();
    };
    for (const token of tokens) {
      const joined = current.map((t) => t.text).join("") + token.text;
      if (!token.space && current.length && length(joined) > maxChars && !/^[。、，．！？!?,.:;]/.test(token.text)) {
        // Prefer a clause break in the second half of the line.
        let cut = current.length;
        let seen = "";
        for (let i = 0; i < current.length; i += 1) {
          seen += current[i].text;
          if (CLAUSE_END.test(seen) && length(seen) >= maxChars * 0.45) cut = i + 1;
        }
        flush(cut);
        if (length(current.map((t) => t.text).join("") + token.text) > maxChars) flush();
      }
      current.push(token);
      if (!token.space && SENTENCE_END.test(current.map((t) => t.text).join("")) && !/\b(mr|mrs|ms|dr|prof|st|vs|etc)\.$/i.test(token.text)) {
        flush();
      }
    }
    flush();
  }
  return out;
}

// Breaks one caption into at most two balanced lines.
export function wrapCaption(text, language = guessLanguage(text), maxChars = maxCharsFor(language)) {
  const flat = String(text).replace(/\s*\n\s*/g, isSpaceless(language) ? "" : " ").trim();
  if (graphemes(flat).length <= maxChars) return flat;
  const tokens = tokenize(flat);
  let best = null;
  let left = "";
  for (let i = 0; i < tokens.length - 1; i += 1) {
    left += tokens[i].text;
    const a = left.trim();
    const b = flat.slice(left.length).trim();
    if (!a || !b || /^[。、，．！？!?,.:;]/.test(b)) continue;
    let score = Math.max(length(a), length(b));
    if (CLAUSE_END.test(a) || SENTENCE_END.test(a)) score -= maxChars * 0.15;
    if (!best || score < best.score) best = { a, b, score };
  }
  return best ? `${best.a}\n${best.b}` : flat;
}
