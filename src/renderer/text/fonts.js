// Installed font families (Local Font Access), with a fallback list.

import { useEffect, useState } from "react";

const FALLBACK = ["Inter", "Arial", "Arial Black", "Arial Rounded MT Bold", "Avenir", "Avenir Next", "Avenir Next Condensed", "Baskerville", "Chalkboard SE", "Courier New", "Didot", "Futura", "Georgia", "Gill Sans", "Helvetica", "Helvetica Neue", "Hoefler Text", "Impact", "Marker Felt", "Menlo", "Noteworthy", "Optima", "Palatino", "Papyrus", "Rockwell", "Snell Roundhand", "Times New Roman", "Trebuchet MS", "Verdana", "PingFang SC", "Hiragino Sans", "Apple SD Gothic Neo"];
let cached = null;

export async function listFonts() {
  if (cached) return cached;
  try {
    const fonts = await window.queryLocalFonts();
    const families = [...new Set(fonts.map((f) => f.family))];
    if (families.length) return (cached = ["Inter", ...families.filter((f) => f !== "Inter").sort((a, b) => a.localeCompare(b))]);
  } catch {
    // Not available or not allowed: use the list of common Mac fonts.
  }
  return FALLBACK;
}

export const familyOf = (font) => String(font || "Inter").split(",")[0].trim().replace(/^['"]|['"]$/g, "");
export const fontValue = (family) => `'${family.replace(/'/g, "")}', 'Helvetica Neue', Arial, sans-serif`;

export function useFonts(currentFont) {
  const [fonts, setFonts] = useState(cached || FALLBACK);
  useEffect(() => {
    let alive = true;
    listFonts().then((list) => alive && setFonts(list));
    return () => (alive = false);
  }, []);
  const family = familyOf(currentFont);
  return { family, options: fonts.includes(family) ? fonts : [family, ...fonts] };
}
