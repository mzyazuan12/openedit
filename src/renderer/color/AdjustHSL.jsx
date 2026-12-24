// Adjust > HSL: eight colour bands plus colours picked from the picture.

import { useEffect, useState } from "react";
import { HSL_BANDS, MAX_PICKS } from "../../engine/effects/color/_math.js";
import { Group, Slider } from "./ui.jsx";
import { Icon } from "./icons.jsx";
import { write, reset, useValue } from "./edit.js";
import { useOverlay, startEyedropper, stopEyedropper } from "./overlayStore.js";

// Track gradients per band: hue ends, saturation end, lightness ends.
const GRADIENTS = {
  red: [["#E644E6", "#E69444"], "#F20000", ["#3E0000", "#FFFFFF"]],
  orange: [["#E64444", "#F2F224"], "#F27900", ["#592200", "#FFCBAB"]],
  yellow: [["#E69444", "#45E644"], "#FFFF00", ["#3E3E06", "#FFFF96"]],
  green: [["#F2F224", "#45E6E6"], "#00F200", ["#063D06", "#BFFFBF"]],
  cyan: [["#45E644", "#4595E6"], "#00F2F2", ["#004A4A", "#BFFFFF"]],
  blue: [["#45E6E6", "#9545E6"], "#0079F2", ["#06063D", "#BFDFFF"]],
  purple: [["#4595E6", "#E644E6"], "#7900F2", ["#22063D", "#DFBFFF"]],
  magenta: [["#9545E6", "#E64444"], "#F200F2", ["#3D063D", "#FFCCFF"]],
};

export function AdjustHSL({ segment }) {
  const [selected, setSelected] = useState("red");
  const picking = useOverlay((s) => Boolean(s.eyedropper));
  useEffect(() => () => stopEyedropper(), [segment.id]);
  const picks = segment.adjust?.hsl?.picks || [];
  const pickIndex = selected.startsWith("pick:") ? Number(selected.slice(5)) : -1;
  const pick = picks[pickIndex];
  const band = HSL_BANDS.find((b) => b.id === selected) || HSL_BANDS[0];
  const addPick = () => {
    if (picking) return stopEyedropper();
    return startEyedropper(segment.id, (color) => {
      const next = [...picks, { color, h: 0, s: 0, l: 0 }].slice(-MAX_PICKS);
      write(segment.id, { "adjust.hsl.picks": next }, "hsl-pick");
      setSelected(`pick:${next.length - 1}`);
    });
  };
  const swatch = (key, color, label) => (
    <button type="button" key={key} title={label} aria-label={label} className={`clr-swatch ${selected === key ? "on" : ""}`} style={{ borderColor: selected === key ? "#fff" : color, "--clr-swatch": color }} onClick={() => setSelected(key)} />
  );
  return (
    <div className="clr-content">
      <Group title="Basic" collapsible={false} onReset={() => { reset(segment.id, { "adjust.hsl": {}, "adjust.off.hsl": false }); setSelected("red"); }}>
        <div className="clr-swatches">
          <button type="button" className={`clr-swatch pick ${picking ? "on" : ""}`} title="Color picker" aria-label="Color picker" onClick={addPick}><Icon name="eyedropper" size={14} /></button>
          {picks.map((p, i) => swatch(`pick:${i}`, p.color, `Picked colour ${i + 1}`))}
          {HSL_BANDS.map((b) => swatch(b.id, b.color, b.id[0].toUpperCase() + b.id.slice(1)))}
        </div>
        {pick ? (
          <PickSliders segment={segment} picks={picks} index={pickIndex} />
        ) : (
          <BandSliders key={band.id} segment={segment} band={band.id} />
        )}
        {pick && <button type="button" className="clr-btn" style={{ alignSelf: "flex-start" }} onClick={() => { write(segment.id, { "adjust.hsl.picks": picks.filter((_, i) => i !== pickIndex) }, "hsl-remove"); setSelected("red"); }}>Remove colour</button>}
      </Group>
    </div>
  );
}

const rows = [["h", "Hue"], ["s", "Saturation"], ["l", "Lightness"]];
const gradientsFor = ([hue, sat, light]) => ({ h: hue, s: ["#7F7F7F", sat], l: light });

function BandSliders({ segment, band }) {
  const gradients = gradientsFor(GRADIENTS[band]);
  return <div className="clr-block">{rows.map(([key, label]) => <BandSlider key={key} segment={segment} path={`adjust.hsl.${band}.${key}`} label={label} gradient={gradients[key]} />)}</div>;
}

function BandSlider({ segment, path, label, gradient }) {
  const value = useValue(segment, path);
  return <Slider label={label} min={-100} value={value} gradient={gradient} onChange={(v) => write(segment.id, { [path]: v })} />;
}

function PickSliders({ segment, picks, index }) {
  const pick = picks[index];
  const gradients = { h: null, s: ["#7F7F7F", pick.color], l: ["#000000", pick.color, "#FFFFFF"] };
  return (
    <div className="clr-block">
      {rows.map(([key, label]) => (
        <Slider key={key} label={label} min={-100} value={pick[key] || 0} gradient={gradients[key]} onChange={(v) => write(segment.id, { "adjust.hsl.picks": picks.map((p, i) => (i === index ? { ...p, [key]: v } : p)) }, `hsl-pick-${index}-${key}`)} />
      ))}
    </div>
  );
}
