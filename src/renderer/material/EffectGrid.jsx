// Cards of effects, transitions and filters.

import { useEffect, useRef, useState } from "react";
import { useEditor } from "../store.js";
import { Icon } from "../components/Icon.jsx";
import { listEffects } from "../registry.js";
import { US } from "../../engine/project.js";
import { dragData } from "./drag.js";
import { drawStill, play } from "./preview.js";

const FAVORITES = "openedit.favorites";
const NAMES = { video: "effects", transition: "transitions", filter: "filters" };

function favorites() {
  try {
    return JSON.parse(localStorage.getItem(FAVORITES) || "[]");
  } catch {
    return [];
  }
}

function apply(category, effect) {
  const s = useEditor.getState();
  if (category !== "transition") {
    s.addGenerated(...payload(category, effect), { duration: 3 * US });
    return;
  }
  const { segments } = s.project.tracks.find((t) => t.main);
  const cut = (g, i) => i < segments.length - 1;
  const segment = segments.filter(cut).find((g) => g.id === s.selection[0]) || segments.filter(cut).sort((a, b) => Math.abs(a.start + a.duration - s.time) - Math.abs(b.start + b.duration - s.time))[0];
  if (!segment) return s.showToast("Put two clips on the main track to add a transition between them.");
  s.update(segment.id, { transition: { id: effect.id, duration: segment.transition?.duration || Math.round((effect.defaultDuration || 0.5) * US) } });
  useEditor.setState({ selection: [segment.id], inspectorTab: "transition" });
}

const payload = (category, effect) => (category === "filter" ? ["filter", { name: effect.name, filterId: effect.id }] : ["effect", { name: effect.name, effectId: effect.id }]);

export function EffectGrid({ category, group }) {
  const [query, setQuery] = useState("");
  const [stars, setStars] = useState(favorites);
  const all = listEffects(category).filter((e) => e.id !== "lut");
  const keyOf = (e) => `${category}:${e.id}`;
  // A search looks through every group.
  const list = query
    ? all.filter((e) => e.name.toLowerCase().includes(query.toLowerCase()))
    : all.filter((e) => (group === "favorites" ? stars.includes(keyOf(e)) : (e.group || "All") === group));
  const star = (effect) => {
    const key = keyOf(effect);
    const next = stars.includes(key) ? stars.filter((k) => k !== key) : [...stars, key];
    localStorage.setItem(FAVORITES, JSON.stringify(next));
    setStars(next);
  };
  return (
    <>
      <label className="msearch wide"><Icon name="search" size={14} /><input placeholder={`Search for ${NAMES[category]}`} value={query} onChange={(e) => setQuery(e.target.value)} /></label>
      {!query && <div className="section-h">{group === "favorites" ? "Favorites" : group}</div>}
      <div className="mcards">
        {list.map((effect) => <Card key={effect.id} category={category} effect={effect} starred={stars.includes(keyOf(effect))} onStar={() => star(effect)} />)}
      </div>
      {!list.length && <div className="empty">{group === "favorites" && !query ? "Your favorite items will appear here." : "No content"}</div>}
    </>
  );
}

function Card({ category, effect, starred, onStar }) {
  const canvas = useRef(null);
  const stop = useRef(null);
  useEffect(() => {
    const target = canvas.current;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      drawStill(target, category, effect).catch((error) => console.warn("preview", effect.id, error));
    });
    observer.observe(target);
    return () => {
      observer.disconnect();
      stop.current?.();
    };
  }, [category, effect]);
  const start = () => {
    stop.current?.();
    stop.current = play(canvas.current, category, effect);
  };
  const end = () => {
    stop.current?.();
    stop.current = null;
  };
  const data = category === "transition" ? { transition: effect.id } : { generate: { kind: payload(category, effect)[0], fields: payload(category, effect)[1] } };
  return (
    <div className="mcard" draggable title={effect.name} onDragStart={(e) => dragData(e, data)} onClick={() => apply(category, effect)} onPointerEnter={start} onPointerLeave={end}>
      <div className="mart">
        <canvas ref={canvas} width="172" height="172" />
        <button type="button" className={`mstar ${starred ? "on" : ""}`} title={starred ? "Remove from favorites" : "Add to favorites"} onClick={(e) => { e.stopPropagation(); onStar(); }}><Icon name="star" size={11} fill={starred} /></button>
        <span className="madd" title="Add to track"><Icon name="plus" size={11} stroke={2.6} /></span>
      </div>
      <span className="mname">{effect.name}</span>
    </div>
  );
}
