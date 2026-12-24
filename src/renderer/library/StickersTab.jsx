// Material panel › Stickers: drawn shapes, animated stickers and imported
// GIF / APNG / WebP files.

import { useCallback, useRef, useState } from "react";
import { useEditor } from "../store.js";
import { ANIMATED, SHAPES, drawSticker, groupsOf } from "../../engine/library/stickers.js";
import { STICKER_ACCEPT, addAnimatedSticker, addImportedSticker, addStaticSticker, importSticker, staticStickerFields } from "./media.js";
import { useAdd } from "./useAdd.js";
import { Card, Cards, Preview, Search, Section } from "./ui.jsx";

function ColorRow({ color, onChange }) {
  return (
    <div className="lib-row">
      <label className="lib-row"><input type="checkbox" checked={color !== null} onChange={(e) => onChange(e.target.checked ? "#7c6cff" : null)} />Custom color</label>
      {color !== null && <input type="color" value={color} aria-label="Sticker color" onChange={(e) => onChange(e.target.value)} />}
    </div>
  );
}

export function ShapeStickers() {
  const [color, setColor] = useState(null);
  const [query, setQuery] = useState("");
  const add = useAdd();
  const q = query.trim().toLowerCase();
  const list = SHAPES.filter((s) => !q || `${s.name} ${s.group}`.toLowerCase().includes(q));
  const drag = (design) => (event) => {
    const fields = staticStickerFields(design, color || design.color);
    event.dataTransfer.setData("application/x-openedit", JSON.stringify({ generate: { kind: "sticker", fields } }));
    event.dataTransfer.effectAllowed = "copy";
  };
  return (
    <div className="lib-root">
      <Search value={query} onChange={setQuery} placeholder="Search shapes" />
      <ColorRow color={color} onChange={setColor} />
      {groupsOf(list).map((group) => (
        <Section key={group} title={group}>
          <Cards kind="sticker">
            {list.filter((s) => s.group === group).map((design) => (
              <ShapeCard key={design.id} design={design} color={color || design.color} onDragStart={drag(design)} onClick={() => add.run(design.id, () => addStaticSticker(design, color || design.color))} />
            ))}
          </Cards>
        </Section>
      ))}
      {!list.length && <div className="lib-empty">No content</div>}
    </div>
  );
}

function ShapeCard({ design, color, ...rest }) {
  const draw = useCallback((ctx, size) => drawSticker(ctx, design, size, color), [design, color]);
  return <Card title={design.name} {...rest}><Preview draw={draw} width={64} height={64} /></Card>;
}

function AnimatedCard({ design, color, add }) {
  const [hover, setHover] = useState(false);
  const draw = useCallback((ctx, size, _h, t) => drawSticker(ctx, design, size, color, t / design.seconds), [design, color]);
  return (
    <Card title={design.name} progress={add.progressOf(design.id)} onHover={setHover}
      onClick={() => add.run(design.id, (onProgress) => addAnimatedSticker(design, color, { onProgress }))}>
      <Preview draw={draw} width={72} height={72} seconds={design.seconds} still={0.4} playing={hover} />
    </Card>
  );
}

export function AnimatedStickers() {
  const [color, setColor] = useState(null);
  const add = useAdd();
  return (
    <div className="lib-root">
      <ColorRow color={color} onChange={setColor} />
      <Section title="Animated">
        <Cards kind="sticker">{ANIMATED.map((design) => <AnimatedCard key={design.id} design={design} color={color || design.color} add={add} />)}</Cards>
      </Section>
    </div>
  );
}

const KEY = "openedit.importedStickers";
const readImported = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    return [];
  }
};

export function LocalStickers() {
  const [items, setItems] = useState(readImported);
  const [working, setWorking] = useState(null); // { name, progress }
  const [over, setOver] = useState(false);
  const input = useRef(null);
  const toast = (message) => useEditor.getState().showToast(message);

  const keep = (next) => {
    setItems(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      toast("The sticker list is full. It is kept until you close Openedit.");
    }
  };

  const read = async (files) => {
    let list = readImported();
    for (const file of files) {
      setWorking({ name: file.name, progress: 0 });
      try {
        const sticker = await importSticker(file, { onProgress: (progress) => setWorking({ name: file.name, progress }) });
        list = [sticker, ...list.filter((s) => s.id !== sticker.id)].slice(0, 40);
        keep(list);
      } catch (error) {
        console.error(error);
        toast(`Couldn't import ${file.name}: ${error.message}`);
      }
    }
    setWorking(null);
  };

  return (
    <div className="lib-root">
      <div className={`lib-drop ${over ? "over" : ""}`} role="button" tabIndex={0}
        onClick={() => !working && input.current.click()} onKeyDown={(e) => e.key === "Enter" && !working && input.current.click()}
        onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); if (!working) read([...e.dataTransfer.files]); }}>
        {working ? `Importing ${working.name}… ${Math.round(working.progress * 100)}%` : "Import"}
        <span className="lib-note">GIF, APNG, animated WebP or PNG</span>
      </div>
      <input ref={input} type="file" multiple accept={STICKER_ACCEPT} style={{ display: "none" }} onChange={(e) => { const files = [...e.target.files]; e.target.value = ""; read(files); }} />
      <Cards kind="sticker">
        {items.map((sticker) => (
          <Card key={sticker.id} title={sticker.name} onClick={() => addImportedSticker(sticker)}
            tools={<button type="button" title="Delete" onClick={() => keep(items.filter((s) => s.id !== sticker.id))}>✕</button>}>
            <img src={sticker.preview} alt="" />
          </Card>
        ))}
      </Cards>
    </div>
  );
}
