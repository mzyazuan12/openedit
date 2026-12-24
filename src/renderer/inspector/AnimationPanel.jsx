// "Animation" for video, image and sticker clips: In, Out and Combo (or Loop).

import { useEffect, useState } from "react";
import { useEditor } from "../store.js";
import { US } from "../../engine/project.js";
import { listAnimations } from "../registry.js";
import { Segmented, Track, ValueBox } from "../color/ui.jsx";
import { Icon } from "../components/Icon.jsx";

export function AnimationPanel({ segment, loop = false }) {
  const [which, setWhich] = useState("in");
  const [query, setQuery] = useState("");
  const update = useEditor((s) => s.update);
  const all = listAnimations(which);
  const list = query ? all.filter((a) => a.name.toLowerCase().includes(query.toLowerCase())) : all;
  const current = segment.animations?.[which];
  const longest = segment.duration / US;
  const choose = (a) => {
    const base = which === "combo" ? segment.duration : Math.min(Math.round((a?.defaultDuration || 0.5) * US), segment.duration);
    update(segment.id, { animations: { [which]: a ? { id: a.id, duration: current?.duration || base } : null } });
  };
  const used = [["in", "In"], ["out", "Out"], ["combo", loop ? "Loop" : "Combo"]];
  const setLength = (slot, seconds) => update(segment.id, { animations: { [slot]: { ...segment.animations[slot], duration: Math.round(seconds * US) } } }, `anim-${slot}`);
  const bars = used.filter(([slot]) => segment.animations?.[slot]);
  return (
    <>
      <Segmented tabs={used} value={which} onChange={setWhich} />
      <div className="ins-search"><input placeholder="Search animations" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
      <div className="ibody ins-tiles">
        <button type="button" className={`ins-tile ${current ? "" : "on"}`} onClick={() => choose(null)}><span><Icon name="close" size={20} /></span>None</button>
        {list.map((a) => (
          <button type="button" key={a.id} className={`ins-tile ${current?.id === a.id ? "on" : ""}`} title={a.name} onClick={() => choose(a)}><Preview anim={a} /><b>{a.name}</b></button>
        ))}
        {!list.length && <div className="empty">No content</div>}
      </div>
      {bars.length > 0 && (
        <div className="ins-foot tall">
          {bars.map(([slot, label]) => (
            <div key={slot} className="ins-duration">
              <span>{bars.length > 1 ? label : "Duration"}</span>
              <Track label={`${label} duration`} min={0.1} max={Math.max(0.2, Math.round(longest * 10) / 10)} step={0.1} value={segment.animations[slot].duration / US} onChange={(v) => setLength(slot, v)} />
              <ValueBox title="Seconds" width={62} min={0.1} max={Math.max(0.2, longest)} step={0.1} value={segment.animations[slot].duration / US} onChange={(v) => setLength(slot, v)} />
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// A small card that plays the movement while the pointer is over it.
function Preview({ anim }) {
  const [p, setP] = useState(null);
  const on = p !== null;
  useEffect(() => {
    if (!on) return undefined;
    const start = performance.now();
    let frame = requestAnimationFrame(function loop() {
      setP(((performance.now() - start) / 900) % 1);
      frame = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(frame);
  }, [on]);
  let d = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
  try {
    d = { ...d, ...anim.transform(p ?? 0.6, { duration: 0.5 }) };
  } catch {
    // An animation that cannot be previewed still shows its card.
  }
  // Animations use +y up and counter-clockwise turns; CSS is the other way.
  const css = `translate(${d.x * 30}px, ${-d.y * 30}px) rotate(${-d.rotation}deg) scale(${d.scale * (d.scaleX ?? 1)}, ${d.scale * (d.scaleY ?? 1)})`;
  return (
    <span onMouseEnter={() => setP(0)} onMouseLeave={() => setP(null)}>
      <i style={{ opacity: d.opacity, transform: css, filter: d.blur ? `blur(${Math.min(6, d.blur * 6)}px)` : undefined }} />
    </span>
  );
}
