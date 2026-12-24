// Keyword highlighting. A caption's keywords are stored on its material as
// normalised words; the renderer colours matching words. Automatic picking is a
// local heuristic: numbers, names and the longest content words.

import { normalizeWord, tokenize } from "./layout.js";
import { listCaptions } from "./model.js";

const STOP = new Set(("a an the and or but if so of to in on at for with from by as is are was were be been being am do does did done have has had i you he she it we they me him her us them my your his its our their this that these those there here what which who whom when where why how all any both each few more most other some such no nor not only own same than too very can will just should would could might must shall may about into over under again further then once because while during before after above below up down out off also really like actually basically going want get got gonna wanna know think thing things something anything everything someone anyone people make made take say said see look well right yeah okay gonna " +
  "el la los las un una y o pero de en por para con que es son " +
  "le les une et ou mais dans pour avec qui est sont " +
  "der die das ein eine und oder aber mit für ist sind nicht").split(/\s+/));

export function pickKeywords(text, limit = 2) {
  const words = [];
  let first = true;
  for (const token of tokenize(text)) {
    if (token.space) continue;
    const word = normalizeWord(token.text);
    if (word && !STOP.has(word)) {
      let score = 0;
      if (/\p{N}/u.test(word)) score += 6;
      if (!first && /^\p{Lu}/u.test(token.text)) score += 3;
      if (word.length >= 5) score += Math.min(5, word.length - 3);
      if (score >= 2) words.push({ word, score });
    }
    first = /[.!?]$/.test(token.text);
  }
  const best = [...words].sort((a, b) => b.score - a.score).slice(0, limit).map((w) => w.word);
  return [...new Set(best)];
}

export function autoHighlight(project, segmentIds = null) {
  const ids = segmentIds && new Set(segmentIds);
  const next = structuredClone(project);
  for (const c of listCaptions(next)) {
    if (ids && !ids.has(c.segment.id)) continue;
    c.material.keywords = pickKeywords(c.text);
  }
  return next;
}

export function toggleKeyword(project, segmentId, word) {
  const next = structuredClone(project);
  const caption = listCaptions(next).find((c) => c.segment.id === segmentId);
  const key = normalizeWord(word);
  if (!caption || !key) return project;
  const list = new Set(caption.material.keywords || []);
  if (list.has(key)) list.delete(key);
  else list.add(key);
  caption.material.keywords = [...list];
  return next;
}

export function clearKeywords(project) {
  const next = structuredClone(project);
  for (const c of listCaptions(next)) delete c.material.keywords;
  return next;
}
