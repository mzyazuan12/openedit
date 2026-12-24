// Material panel › Media › Library: pictures and loops generated on this
// computer. Click a card to add it at the playhead.

import { useMemo, useState } from "react";
import { useEditor } from "../store.js";
import { LIBRARY_GROUPS, assetSize, gradient, solid } from "../../engine/library/generators.js";
import { addLibraryItem } from "./media.js";
import { useAdd } from "./useAdd.js";
import { Button, Card, Cards, Preview, Search, Section } from "./ui.jsx";

function LibraryCard({ item, canvas, add }) {
  const [hover, setHover] = useState(false);
  const size = useMemo(() => assetSize(canvas, 240), [canvas.width, canvas.height]);
  return (
    <Card title={item.name} progress={add.progressOf(item.id)} onHover={setHover}
      onClick={() => add.run(item.id, (onProgress) => addLibraryItem(item, { onProgress }))}>
      <Preview draw={item.draw} width={size.width} height={size.height} seconds={item.seconds || 0} still={item.once ? 0.05 : 0.3} playing={hover} />
    </Card>
  );
}

function Custom({ add }) {
  const [color, setColor] = useState("#7c6cff");
  const [from, setFrom] = useState("#ff7a18");
  const [to, setTo] = useState("#1a2a6c");
  const [shape, setShape] = useState("135");
  const addItem = (item) => add.run(item.id, () => addLibraryItem(item));
  return (
    <Section title="Custom">
      <div className="lib-row">
        <input type="color" value={color} aria-label="Color" onChange={(e) => setColor(e.target.value)} />
        <Button onClick={() => addItem(solid(color))}>Add color</Button>
      </div>
      <div className="lib-row" style={{ marginTop: 8 }}>
        <input type="color" value={from} aria-label="Gradient start" onChange={(e) => setFrom(e.target.value)} />
        <input type="color" value={to} aria-label="Gradient end" onChange={(e) => setTo(e.target.value)} />
        <select value={shape} aria-label="Gradient direction" onChange={(e) => setShape(e.target.value)}>
          <option value="90">Left to right</option>
          <option value="180">Top to bottom</option>
          <option value="135">Diagonal</option>
          <option value="radial">Radial</option>
        </select>
        <Button onClick={() => addItem(gradient({ from, to, ...(shape === "radial" ? { radial: true } : { angle: Number(shape) }) }))}>Add gradient</Button>
      </div>
    </Section>
  );
}

export function LibraryTab() {
  const canvas = useEditor((s) => s.project.canvas);
  const [query, setQuery] = useState("");
  const add = useAdd();
  const q = query.trim().toLowerCase();
  const groups = LIBRARY_GROUPS
    .map((g) => ({ ...g, items: g.items.filter((i) => !q || `${i.name} ${g.name}`.toLowerCase().includes(q)) }))
    .filter((g) => g.items.length);
  return (
    <div className="lib-root">
      <Search value={query} onChange={setQuery} placeholder="Search library" />
      {!q && <Custom add={add} />}
      {groups.map((group) => (
        <Section key={group.id} title={group.name}>
          <Cards kind="media">{group.items.map((item) => <LibraryCard key={item.id} item={item} canvas={canvas} add={add} />)}</Cards>
        </Section>
      ))}
      {!groups.length && <div className="lib-empty">No content</div>}
    </div>
  );
}
