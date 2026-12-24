// Loads the effects registry if it is present (it is built separately).
const found = import.meta.glob("../engine/effects/index.js", { eager: true });
export const registry = Object.values(found)[0] || null;

export function listEffects(category) {
  try {
    return registry ? registry.listEffects(category) || [] : [];
  } catch {
    return [];
  }
}

export function getAnimation(kind, id) {
  if (!registry) return null;
  try {
    return registry.getEffect("animation", id) || (registry.listEffects("animation", kind) || []).find((a) => a.id === id) || null;
  } catch {
    return null;
  }
}

export function listAnimations(kind, { text = false } = {}) {
  try {
    return (registry?.listEffects("animation", kind) || []).filter((a) => text || !a.text);
  } catch {
    return [];
  }
}
