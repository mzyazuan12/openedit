// The "Animation" tab of text clips: In, Out, Loop and (captions) Captions.

import { useState } from "react";
import { useEditor } from "../store.js";
import { US } from "../../engine/project.js";
import { listAnimations, getAnimation } from "../registry.js";
import { CAPTION_ANIMATIONS, TEXT_IN, TEXT_LOOP, TEXT_OUT, getTextAnimation } from "../../engine/captions/animations.js";
import { KEYWORD_COLOR } from "../../engine/captions/units.js";
import { patchClip } from "./actions.js";
import { Checkbox, Chips, ColorCombo, Row, Segmented, Slider, Tile, TileGrid, ValueBox } from "./controls.jsx";
import { TextIcon } from "./icons.jsx";
import { TextPreview } from "./Preview.jsx";

const TEXT_LISTS = { in: TEXT_IN, out: TEXT_OUT, loop: TEXT_LOOP };
const SAMPLE = { kind: "text", text: "ABC", style: { size: 190, bold: true } };
const WORDS = [{ start: 0, end: 800_000, text: "Say" }, { start: 800_000, end: 1_600_000, text: "it" }, { start: 1_600_000, end: 2_600_000, text: "loud" }];
const slot = (tab) => (tab === "loop" ? "combo" : tab); // registry loops are "combo"

export function AnimationTab({ segment, material }) {
  const caption = Boolean(material.caption);
  const [tab, setTab] = useState(caption ? "captions" : "in");
  const [all, setAll] = useState(true);
  const applyAll = caption && all;
  const items = [{ id: "in", label: "In" }, { id: "out", label: "Out" }, { id: "loop", label: "Loop" }, ...(caption || segment.words ? [{ id: "captions", label: "Captions" }] : [])];
  const active = items.some((i) => i.id === tab) ? tab : "in";
  return (
    <div className="txt-tab">
      <Segmented items={items} value={active} onChange={setTab} />
      {caption && <div className="txt-applyall"><Checkbox checked={all} onChange={setAll} label="Apply to all" /></div>}
      {active === "captions" ? <CaptionAnimations segment={segment} all={applyAll} /> : <Slot key={active} tab={active} segment={segment} material={material} all={applyAll} />}
    </div>
  );
}

function Slot({ tab, segment, material, all }) {
  const own = segment.textAnim?.[tab];
  const shared = segment.animations?.[slot(tab)];
  const textDef = own?.id && getTextAnimation(tab, own.id);
  const preset = shared?.id && getAnimation(slot(tab), shared.id);
  const registry = listAnimations(slot(tab), { text: true });
  const value = segment.duration / US;

  // One animation per slot: a per-letter one replaces a clip one and back.
  const choose = (spec, fromText) => patchClip(segment.id, { textAnim: { [tab]: fromText ? spec : null }, animations: { [slot(tab)]: fromText ? null : spec } }, { all, label: "Text animation" });
  const set = (patch) => patchClip(segment.id, textDef ? { textAnim: { [tab]: { ...own, ...patch } } } : { animations: { [slot(tab)]: { ...shared, ...patch } } }, { all, label: "Animation", mergeKey: `anim.${tab}` });

  const length = tab === "loop"
    ? (textDef ? own.period || textDef.period : shared?.period || preset?.period || US) / US
    : (textDef ? own.duration || textDef.duration : shared?.duration || 0.5 * US) / US;
  const setLength = (seconds) => set(tab === "loop" ? { period: Math.round(seconds * US) } : { duration: Math.round(seconds * US) });
  const max = tab === "loop" ? 5 : Math.max(0.1, Math.round(value * 10) / 10);
  const current = textDef ? `text:${own.id}` : preset ? `clip:${shared.id}` : "none";

  return (
    <>
      <div className="txt-scroll">
        <div className="txt-block">
          <TileGrid>
            <Tile title="None" label="None" selected={current === "none"} onClick={() => patchClip(segment.id, { textAnim: { [tab]: null }, animations: { [slot(tab)]: null } }, { all })}><TextIcon name="none" size={22} /></Tile>
            {TEXT_LISTS[tab].map((a) => (
              <Tile key={a.id} label={a.name} selected={current === `text:${a.id}`} onClick={() => choose({ id: a.id, ...(tab === "loop" ? {} : { duration: Math.min(a.duration || 0.8 * US, segment.duration) }) }, true)}>
                <TextPreview material={SAMPLE} segment={{ textAnim: { [tab]: { id: a.id, ...(tab === "loop" ? {} : { duration: 1.2 * US }) } } }} animate size={60} />
              </Tile>
            ))}
            {registry.filter((a) => !TEXT_LISTS[tab].some((t) => t.name === a.name)).map((a) => (
              <Tile key={a.id} label={a.name} selected={current === `clip:${a.id}`} onClick={() => choose({ id: a.id, ...(tab === "loop" ? { period: Math.round((a.period || 1) * US) } : { duration: Math.min(Math.round((a.defaultDuration || 0.5) * US), segment.duration) }) }, false)}>
                <TextPreview material={SAMPLE} anim={a} getAnimation={getAnimation} animate size={60} />
              </Tile>
            ))}
          </TileGrid>
        </div>
      </div>
      {textDef && (textDef.unit === "char" || textDef.unit === "word") && (
        <div className="txt-params">
          <Row label="Animation style">
            <Chips items={[{ id: "word", label: "By word" }, { id: "char", label: "By character" }]} value={own.unit || textDef.unit} onChange={(unit) => set({ unit })} />
          </Row>
          {textDef.directions && (
            <Row label="Direction">
              <Chips items={textDef.directions.map((d) => ({ id: d, label: d[0].toUpperCase() + d.slice(1) }))} value={own.direction || textDef.directions[0]} onChange={(direction) => set({ direction })} />
            </Row>
          )}
        </div>
      )}
      {current !== "none" && (
        <div className="txt-bottom left">
          <span>{tab === "loop" ? "Speed" : "Duration"}</span>
          <Slider value={length} min={0.1} max={max} step={0.1} onChange={setLength} />
          <ValueBox label={tab === "loop" ? "Speed" : "Duration"} value={length} min={0.1} max={max} step={0.1} suffix="s" onChange={setLength} />
        </div>
      )}
    </>
  );
}

function CaptionAnimations({ segment, all }) {
  const anim = segment.captionAnim;
  const color = anim?.color || KEYWORD_COLOR;
  const set = (next) => patchClip(segment.id, { captionAnim: next && { id: next.id, color: next.color } }, { all, label: "Caption animation" });
  return (
    <div className="txt-scroll">
      <div className="txt-block">
        <TileGrid>
          <Tile title="None" label="None" selected={!anim} onClick={() => set(null)}><TextIcon name="none" size={22} /></Tile>
          {CAPTION_ANIMATIONS.map((a) => (
            <Tile key={a.id} label={a.name} selected={anim?.id === a.id} onClick={() => set({ id: a.id, color })}>
              <TextPreview material={{ kind: "text", text: "Say it loud", style: { size: 150, bold: true, maxWidth: 0.4 } }} segment={{ words: WORDS, captionAnim: { id: a.id, color: KEYWORD_COLOR }, duration: 2_800_000 }} at={1_000_000} animate size={60} />
            </Tile>
          ))}
        </TileGrid>
        {anim && <Row label="Highlight color"><ColorCombo value={color} onChange={(c) => set({ ...anim, color: c })} /></Row>}
        {anim && !segment.words && <div className="txt-note">This caption has no speech timings, so words are spread evenly over its length.</div>}
      </div>
    </div>
  );
}
