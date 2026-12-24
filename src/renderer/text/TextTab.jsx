// The "Text" tab: Basic, Templates, Bubble and Effects.

import { useState } from "react";
import { useEditor } from "../store.js";
import { US } from "../../engine/project.js";
import { renderText, DEFAULT_TEXT_STYLE } from "../../engine/text.js";
import { CHAR_SPACING, CURVE, DEFAULT_BACKGROUND, DEFAULT_GLOW, DEFAULT_SHADOW, DEFAULT_STROKE, FONT_SIZE, LINE_SPACING, pxToSize, sizeToPx, strokePx } from "../../engine/captions/units.js";
import { DECORATION_RESET, STYLE_PRESETS, TEXT_EFFECTS } from "../../engine/captions/effects.js";
import { BUBBLES } from "../../engine/captions/bubbles.js";
import { TEXT_TEMPLATES, getTemplate, templateDefaults } from "../../engine/captions/templates.js";
import { listCaptions } from "../../engine/captions/model.js";
import { Checkbox, Chips, ColorCombo, Combo, Group, Row, Segmented, SliderBlock, Switch, Tile, TileGrid, ValueBox } from "./controls.jsx";
import { Keyframes } from "./Keyframes.jsx";
import { TextIcon } from "./icons.jsx";
import { TextPreview } from "./Preview.jsx";
import { familyOf, fontValue, useFonts } from "./fonts.js";
import { applyTemplate, editTemplateField, editText, liveStyle, patchClip, patchTemplate, templateFields, writeClip, writeDecoration, writeStyle } from "./actions.js";
import { savePreset } from "./userPresets.js";
import { refreshSpeech } from "./speech.js";

const SUBS = [{ id: "basic", label: "Basic" }, { id: "templates", label: "Templates" }, { id: "bubble", label: "Bubble" }, { id: "effects", label: "Effects" }];

export function TextTab({ segment, material }) {
  const [sub, setSub] = useState("basic");
  const [all, setAll] = useState(true);
  const caption = Boolean(material.caption);
  const applyAll = caption && all;
  const time = useEditor((s) => s.time);
  const local = Math.max(0, Math.min(segment.duration, time - segment.start));
  const style = liveStyle(material, segment, local);
  const template = material.template ? getTemplate(material.template.id) : null;
  const items = template ? SUBS.slice(0, 2) : SUBS;
  const active = items.some((s) => s.id === sub) ? sub : "basic";
  const props = { segment, material, style, local, all: applyAll, template };

  const reset = () => {
    if (template) return patchTemplate(segment.id, { colors: {}, style: {}, fieldStyles: {} });
    const keep = { ...DECORATION_RESET, font: DEFAULT_TEXT_STYLE.font, size: sizeToPx(FONT_SIZE.default), bold: false, italic: false, underline: false, case: "none", charSpacing: 0, lineSpacing: 0, align: "center", vertical: false, bubble: null, curve: null };
    writeStyle(segment.id, keep, { all: applyAll, label: "Reset text" });
    writeClip(segment.id, "transform", { x: 0, y: caption ? 0.74 : 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0 }, { all: applyAll });
    writeClip(segment.id, "opacity", 1, { all: applyAll });
  };

  return (
    <div className="txt-tab">
      <Segmented items={items} value={active} onChange={setSub} />
      {caption && <div className="txt-applyall"><Checkbox checked={all} onChange={setAll} label="Apply to all" /></div>}
      <div className="txt-scroll">
        {active === "basic" && (template ? <TemplateBasic {...props} /> : <Basic {...props} />)}
        {active === "templates" && <Templates {...props} />}
        {active === "bubble" && <Bubbles {...props} />}
        {active === "effects" && <Effects {...props} />}
      </div>
      {active === "basic" && (
        <div className="txt-bottom">
          {!template && <button type="button" className="txt-btn" style={{ width: 92 }} onClick={() => savePreset(style, material.text) && useEditor.getState().showToast("Preset saved. Find it under Text > Add text.")}>Save as preset</button>}
          <button type="button" className="txt-btn" style={{ width: 72 }} onClick={reset}>Reset</button>
        </div>
      )}
    </div>
  );
}

function TextBox({ value, onChange, onDone, placeholder, rows = 3 }) {
  return <textarea className="txt-textbox" rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} onBlur={onDone} onKeyDown={(e) => e.stopPropagation()} />;
}

function Basic({ segment, material, style, all }) {
  const set = (patch, mergeKey) => writeStyle(segment.id, patch, { all, mergeKey });
  const { family, options } = useFonts(style.font);
  const size = Math.round(pxToSize(style.size) * 10) / 10;
  const charSpacing = style.charSpacing ?? Math.round(((style.letterSpacing || 0) / style.size) * 100);
  const lineSpacing = style.lineSpacing ?? Math.round(((style.lineHeight || 1.2) - 1.2) * 100);
  const toggle = (key) => (
    <button type="button" className={`txt-toggle ${style[key] ? "on" : ""}`} title={key[0].toUpperCase() + key.slice(1)} onClick={() => set({ [key]: !style[key] }, key)}><TextIcon name={key} /></button>
  );
  const alignments = [
    ["align-left", "Align left", { align: "left", vertical: false }, !style.vertical && style.align === "left"],
    ["align-center", "Align center", { align: "center", vertical: false }, !style.vertical && style.align === "center"],
    ["align-right", "Align right", { align: "right", vertical: false }, !style.vertical && style.align === "right"],
    ["vertical-top", "Vertical, align top", { vertical: true, valign: "top" }, style.vertical && (style.valign || "top") === "top"],
    ["vertical-center", "Vertical, align middle", { vertical: true, valign: "middle" }, style.vertical && style.valign === "middle"],
    ["vertical-bottom", "Vertical, align bottom", { vertical: true, valign: "bottom" }, style.vertical && style.valign === "bottom"],
  ];
  const hasSub = Boolean(material.sub);
  return (
    <>
      <div className="txt-block">
        <TextBox value={segment.text ?? material.text ?? ""} onChange={(v) => editText(segment.id, v)} onDone={() => refreshSpeech(segment.id)} placeholder="Enter text" />
        {material.caption && <TextBox rows={2} value={material.sub || ""} onChange={(v) => editText(segment.id, v, { sub: true })} placeholder="Enter sub caption" />}
        {hasSub && (
          <SliderBlock label="Second line size" min={30} max={120} suffix="%" value={Math.round((style.sub?.size ?? 0.7) * 100)} onChange={(v) => writeDecoration(segment.id, "sub", "size", v / 100, { size: 0.7 }, { all })} />
        )}
      </div>
      <div className="txt-block">
        <Row label="Font">
          <Combo searchable value={family} options={options} onChange={(f) => set({ font: fontValue(f) })} renderOption={(o) => <span style={{ fontFamily: `'${familyOf(o.value)}'` }}>{o.label}</span>} />
        </Row>
        <SliderBlock label="Font size" value={size} min={FONT_SIZE.min} max={FONT_SIZE.max} typedMax={FONT_SIZE.typedMax} reset={FONT_SIZE.default}
          onChange={(v) => set({ size: sizeToPx(v) }, "size")} keyframe={<Keyframes segment={segment} paths={["style.size"]} />} />
        <Row label="Pattern"><span className="txt-toggles">{toggle("bold")}{toggle("underline")}{toggle("italic")}</span></Row>
        <Row label="Case">
          <span className="txt-group3">
            {[["upper", "TT", "UPPERCASE"], ["lower", "tt", "lowercase"], ["title", "Tt", "Capitalize first letter"]].map(([id, label, title]) => (
              <button key={id} type="button" title={title} className={style.case === id ? "on" : ""} onClick={() => set({ case: style.case === id ? "none" : id })}>{label}</button>
            ))}
          </span>
        </Row>
        <Row label="Color" keyframe={<Keyframes segment={segment} paths={["style.color"]} />}>
          <ColorCombo value={style.fill?.stops?.[0]?.[1] || style.color} onChange={(color) => set({ color, fill: null }, "color")} />
        </Row>
      </div>
      <div className="txt-block">
        <div className="txt-spacing">
          <span className="txt-rlabel">Spacing</span>
          <span>Character</span>
          <ValueBox label="Character spacing" value={charSpacing} min={CHAR_SPACING.min} max={CHAR_SPACING.max} onChange={(v) => set({ charSpacing: v }, "charSpacing")} />
          <span>Line</span>
          <ValueBox label="Line spacing" value={lineSpacing} min={LINE_SPACING.min} max={LINE_SPACING.max} onChange={(v) => set({ lineSpacing: v }, "lineSpacing")} />
        </div>
        <Row label="Alignment">
          <span className="txt-alignbar">
            {alignments.map(([icon, title, patch, on]) => <button key={icon} type="button" title={title} className={on ? "on" : ""} onClick={() => set(patch)}><TextIcon name={icon} /></button>)}
          </span>
        </Row>
      </div>
      <PresetStyles segment={segment} all={all} />
      <Transform segment={segment} material={material} all={all} />
      <Group title="Blend" keyframe={<Keyframes segment={segment} paths={["opacity"]} />} onReset={() => writeClip(segment.id, "opacity", 1, { all })}>
        <Live segment={segment} path="opacity" fallback={1}>
          {(value) => <SliderBlock label="Opacity" min={0} max={100} suffix="%" value={Math.round(value * 100)} onChange={(v) => writeClip(segment.id, "opacity", v / 100, { all })} />}
        </Live>
      </Group>
      <Stroke segment={segment} style={style} all={all} />
      <Background segment={segment} style={style} all={all} />
      <Glow segment={segment} style={style} all={all} />
      <Shadow segment={segment} style={style} all={all} />
      <Curve segment={segment} style={style} all={all} />
    </>
  );
}

// A clip value at the playhead, keyframes applied.
function Live({ segment, path, fallback = 0, children }) {
  const time = useEditor((s) => s.time);
  const keys = segment.keyframes?.[path];
  if (keys?.length) {
    const local = time - segment.start;
    const before = [...keys].reverse().find((k) => k.t <= local) || keys[0];
    const after = keys.find((k) => k.t >= local) || keys[keys.length - 1];
    const span = after.t - before.t;
    return children(span > 0 ? before.v + ((after.v - before.v) * (local - before.t)) / span : before.v);
  }
  const value = path.split(".").reduce((v, k) => v?.[k], segment);
  return children(value ?? fallback);
}

function PresetStyles({ segment, all }) {
  const [open, setOpen] = useState(false);
  const shown = open ? STYLE_PRESETS : STYLE_PRESETS.slice(0, 6);
  return (
    <div className="txt-block">
      <div className="txt-plainhead">
        <span>Preset style</span>
        <button type="button" className="txt-link" onClick={() => setOpen(!open)}>{open ? "Hide" : "Expand"}</button>
      </div>
      <div className="txt-swatchgrid">
        {shown.map((preset) => (
          <button key={preset.id} type="button" title={preset.name} onClick={() => writeStyle(segment.id, { ...DECORATION_RESET, ...preset.style }, { all, label: "Preset style" })}>
            <TextPreview material={{ kind: "text", text: "T", style: { ...DECORATION_RESET, ...preset.style, size: 150 } }} size={36} />
          </button>
        ))}
      </div>
    </div>
  );
}

// Width and height of the text box as drawn, in canvas pixels.
function boxSize(project, material, segment) {
  const { width, height } = project.canvas;
  const out = renderText({ material, segment, local: segment.duration / 2, progress: 0.5 }, 0.5, { canvasWidth: width, canvasHeight: height });
  const t = segment.transform || {};
  if (!out) return null;
  const sx = 2 * (t.scale ?? 1) * (t.scaleX ?? 1);
  const sy = 2 * (t.scale ?? 1) * (t.scaleY ?? 1);
  return { w: out.content.width * sx, h: out.content.height * sy, x: out.content.x * sx, y: out.content.y * sy };
}

function Transform({ segment, material, all }) {
  const project = useEditor((s) => s.project);
  const { width, height } = project.canvas;
  const t = segment.transform || {};
  const [uniform, setUniform] = useState((t.scaleX ?? 1) === (t.scaleY ?? 1));
  const set = (path, value) => writeClip(segment.id, path, value, { all });
  const align = (axis, side) => {
    const box = boxSize(project, material, segment);
    if (!box) return;
    // Move so the visible box, not the clip origin, meets the edge or centre.
    if (axis === "x") set("transform.x", (side * (width - box.w) - 2 * box.x) / width);
    else set("transform.y", (side * (height - box.h) - 2 * box.y) / height);
  };
  const bar = [
    ["obj-left", "Align left", "x", -1], ["obj-hcenter", "Align center", "x", 0], ["obj-right", "Align right", "x", 1],
    ["obj-top", "Align top", "y", -1], ["obj-middle", "Align middle", "y", 0], ["obj-bottom", "Align bottom", "y", 1],
  ];
  const paths = ["transform.scale", "transform.x", "transform.y", "transform.rotation"];
  return (
    <Group title="Transform" keyframe={<Keyframes segment={segment} paths={paths} />} onReset={() => set("transform", { x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0 })}>
      <Live segment={segment} path="transform.scale" fallback={1}>
        {(scale) => uniform ? (
          <SliderBlock label="Scale" min={1} max={500} typedMax={5000} suffix="%" value={Math.round(scale * 100)} onChange={(v) => set("transform.scale", v / 100)} keyframe={<Keyframes segment={segment} paths={["transform.scale"]} />} />
        ) : (
          <>
            {["scaleX", "scaleY"].map((key) => (
              <SliderBlock key={key} label={key === "scaleX" ? "Width scale" : "Height scale"} min={1} max={500} typedMax={5000} suffix="%" value={Math.round(scale * (t[key] ?? 1) * 100)} onChange={(v) => set(`transform.${key}`, v / 100 / (scale || 1))} />
            ))}
          </>
        )}
      </Live>
      <Row label="Uniform scale">
        <span style={{ marginLeft: "auto" }}>
          <Switch on={uniform} onChange={(on) => { setUniform(on); if (on) patchClip(segment.id, { transform: { scaleX: 1, scaleY: 1 } }, { all }); }} />
        </span>
      </Row>
      <Row label="Position" keyframe={<Keyframes segment={segment} paths={["transform.x", "transform.y"]} />}>
        {[["x", width, 1], ["y", height, -1]].map(([axis, extent, sign]) => (
          <Live key={axis} segment={segment} path={`transform.${axis}`}>
            {(v) => (
              <span className="txt-axis">
                <em>{axis.toUpperCase()}</em>
                <ValueBox label={`Position ${axis}`} width={68} min={-9999} max={9999} value={Math.round((v * sign * extent) / 2) || 0} onChange={(px) => set(`transform.${axis}`, (px * sign * 2) / extent)} />
              </span>
            )}
          </Live>
        ))}
      </Row>
      <Live segment={segment} path="transform.rotation">
        {(rotation) => (
          <Row label="Rotate" keyframe={<Keyframes segment={segment} paths={["transform.rotation"]} />}>
            <ValueBox label="Rotate" width={86} min={-9999} max={9999} step={0.5} suffix="°" value={rotation} onChange={(v) => set("transform.rotation", v)} />
            <Dial value={rotation} onChange={(v) => set("transform.rotation", v)} />
          </Row>
        )}
      </Live>
      <div className="txt-objbar">
        {bar.map(([icon, title, axis, side]) => <button key={icon} type="button" title={title} onClick={() => align(axis, side)}><TextIcon name={icon} /></button>)}
        <i />
        <button type="button" title="Distribute horizontally (select three or more clips)" disabled><TextIcon name="dist-h" /></button>
        <button type="button" title="Distribute vertically (select three or more clips)" disabled><TextIcon name="dist-v" /></button>
      </div>
    </Group>
  );
}

function Dial({ value, onChange }) {
  const turn = (event) => {
    const box = event.currentTarget.getBoundingClientRect();
    const degrees = (Math.atan2(event.clientX - box.left - box.width / 2, box.top + box.height / 2 - event.clientY) * 180) / Math.PI;
    onChange(event.shiftKey ? Math.round(degrees / 15) * 15 : Math.round(degrees * 2) / 2);
  };
  return (
    <span className="txt-dial" title="Rotate" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); turn(e); }} onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && turn(e)}>
      <i style={{ transform: `rotate(${value}deg)` }} />
    </span>
  );
}

function Stroke({ segment, style, all }) {
  const stroke = style.stroke;
  const px = style.size;
  const thickness = stroke ? stroke.thickness ?? Math.round(((stroke.width || 0) / strokePx(100, px)) * 100) : DEFAULT_STROKE.thickness;
  const write = (next, mergeKey) => writeStyle(segment.id, { stroke: next }, { all, mergeKey: `stroke.${mergeKey}` });
  const base = { color: stroke?.color || DEFAULT_STROKE.color, thickness };
  return (
    <Group title="Stroke" checked={Boolean(stroke)} onCheck={(on) => write(on ? { ...DEFAULT_STROKE } : null, "on")} onReset={() => write({ ...DEFAULT_STROKE }, "reset")}>
      <Row label="Color"><ColorCombo value={base.color} onChange={(color) => write({ ...base, color }, "color")} /></Row>
      <SliderBlock label="Thickness" min={0} max={100} value={thickness} onChange={(v) => write({ ...base, thickness: v }, "thickness")} keyframe={<Keyframes segment={segment} paths={["style.stroke.thickness"]} />} />
    </Group>
  );
}

function StyleTiles({ items, value, onChange }) {
  return (
    <div className="txt-styletiles">
      {items.map((item) => (
        <button key={item.id} type="button" title={item.label} className={value === item.id ? "on" : ""} onClick={() => onChange(item.id)}>
          <TextPreview material={{ kind: "text", text: item.text, style: item.style }} size={60} />
        </button>
      ))}
    </div>
  );
}

// Older px-based decorations are replaced by the unit-based form when edited.
const unitForm = (value, fallback) => (value?.units === "cc" ? value : { ...fallback, ...(value?.color ? { color: value.color } : {}) });

function Background({ segment, style, all }) {
  const bg = unitForm(style.background, DEFAULT_BACKGROUND);
  const write = (patch, mergeKey) => writeStyle(segment.id, { background: patch && { ...bg, ...patch } }, { all, mergeKey: `background.${mergeKey}` });
  const slider = (label, key, min, max, factor = 1, keyframe = false) => (
    <SliderBlock label={label} min={min} max={max} suffix={key === "opacity" ? "%" : ""} value={Math.round((bg[key] ?? DEFAULT_BACKGROUND[key]) * factor)} onChange={(v) => write({ [key]: v / factor }, key)} keyframe={keyframe ? <Keyframes segment={segment} paths={[`style.background.${key}`]} /> : undefined} />
  );
  const preview = (kind) => ({ size: 170, color: "#000000", background: { ...DEFAULT_BACKGROUND, color: "#ffffff", style: kind } });
  return (
    <Group title="Background" checked={Boolean(style.background)} onCheck={(on) => writeStyle(segment.id, { background: on ? { ...DEFAULT_BACKGROUND } : null, curve: on ? null : style.curve }, { all })} onReset={() => write({ ...DEFAULT_BACKGROUND }, "reset")}>
      <StyleTiles value={bg.style} onChange={(id) => write({ style: id }, "style")} items={[{ id: "box", label: "Block", text: "Aa\nBbbb", style: preview("box") }, { id: "lines", label: "Lines", text: "Aa\nBbbb", style: preview("lines") }]} />
      <Row label="Color"><ColorCombo value={bg.color} onChange={(color) => write({ color }, "color")} /></Row>
      {slider("Opacity", "opacity", 0, 100, 100, true)}
      {slider("Rounded rectangle", "round", 0, 100, 1, true)}
      {slider("Height", "height", 0, 100)}
      {slider("Width", "width", 0, 100)}
      {slider("Y-offset", "offsetY", 0, 100)}
      {slider("X-offset", "offsetX", 0, 100)}
    </Group>
  );
}

function Glow({ segment, style, all }) {
  const glow = unitForm(style.glow, DEFAULT_GLOW);
  const write = (patch, mergeKey) => writeStyle(segment.id, { glow: patch && { ...glow, ...patch } }, { all, mergeKey: `glow.${mergeKey}` });
  const slider = (label, key, min, max) => (
    <SliderBlock label={label} min={min} max={max} value={Math.round(glow[key] ?? DEFAULT_GLOW[key])} onChange={(v) => write({ [key]: v }, key)} keyframe={<Keyframes segment={segment} paths={[`style.glow.${key}`]} />} />
  );
  const preview = (kind) => ({ size: 190, color: "#ffffff", glow: { ...DEFAULT_GLOW, intensity: 90, range: 50, style: kind, angleX: 40, angleY: 40 } });
  return (
    <Group title="Glow" checked={Boolean(style.glow)} onCheck={(on) => writeStyle(segment.id, { glow: on ? { ...DEFAULT_GLOW } : null }, { all })} onReset={() => write({ ...DEFAULT_GLOW }, "reset")}>
      <StyleTiles value={glow.style} onChange={(id) => write({ style: id }, "style")} items={["soft", "radial", "directional"].map((id) => ({ id, label: id[0].toUpperCase() + id.slice(1), text: "Aa", style: preview(id) }))} />
      <Row label="Color"><ColorCombo value={glow.color} onChange={(color) => write({ color }, "color")} /></Row>
      {slider("Intensity", "intensity", 10, 100)}
      {slider("Range", "range", 10, 100)}
      {glow.style === "directional" && (
        <>
          {slider("Horizontal offset", "angleX", -50, 50)}
          {slider("Vertical offset", "angleY", -50, 50)}
        </>
      )}
    </Group>
  );
}

function Shadow({ segment, style, all }) {
  const shadow = unitForm(style.shadow, DEFAULT_SHADOW);
  const write = (patch, mergeKey) => writeStyle(segment.id, { shadow: patch && { ...shadow, ...patch } }, { all, mergeKey: `shadow.${mergeKey}` });
  const slider = (label, key, min, max, suffix = "", factor = 1) => (
    <SliderBlock label={label} min={min} max={max} suffix={suffix} centered={min < 0} value={Math.round((shadow[key] ?? DEFAULT_SHADOW[key]) * factor)} onChange={(v) => write({ [key]: v / factor }, key)} keyframe={<Keyframes segment={segment} paths={[`style.shadow.${key}`]} />} />
  );
  return (
    <Group title="Shadow" checked={Boolean(style.shadow)} onCheck={(on) => writeStyle(segment.id, { shadow: on ? { ...DEFAULT_SHADOW } : null }, { all })} onReset={() => write({ ...DEFAULT_SHADOW }, "reset")}>
      <Row label="Color"><ColorCombo value={shadow.color} onChange={(color) => write({ color }, "color")} /></Row>
      {slider("Opacity", "opacity", 0, 100, "%", 100)}
      {slider("Bluriness", "blurriness", 0, 100, "%")}
      {slider("Distance", "distance", 0, 100)}
      {slider("Angle", "angle", -180, 180, "°")}
    </Group>
  );
}

function Curve({ segment, style, all }) {
  const curve = style.curve;
  const blocked = Boolean(style.background) || style.underline || style.vertical;
  const write = (next, mergeKey) => writeStyle(segment.id, { curve: next }, { all, mergeKey: `curve.${mergeKey}` });
  const preview = (shape, angle) => ({ size: 130, curve: angle ? { shape, angle } : null });
  return (
    <Group title="Curve" onReset={() => write(null, "reset")}>
      {blocked && <div className="txt-note">Turn off Background, Underline and vertical text to curve the text.</div>}
      <div className={blocked ? "txt-disabled" : ""}>
        <StyleTiles
          value={curve?.angle ? curve.shape || "arc" : "none"}
          onChange={(id) => write(id === "none" ? null : { shape: id === "down" ? "arc" : id, angle: id === "down" ? -CURVE.reset : CURVE.reset }, "shape")}
          items={[{ id: "none", label: "None", text: "ABC", style: preview("arc", 0) }, { id: "arc", label: "Arch", text: "ABCDE", style: preview("arc", 120) }, { id: "down", label: "Sag", text: "ABCDE", style: preview("arc", -120) }, { id: "wave", label: "Wave", text: "ABCDE", style: preview("wave", 160) }]}
        />
        {Boolean(curve?.angle) && (
          <SliderBlock label="Strength" centered min={CURVE.min} max={CURVE.max} value={curve.angle} onChange={(angle) => write({ ...curve, angle }, "angle")} keyframe={<Keyframes segment={segment} paths={["style.curve.angle"]} />} />
        )}
      </div>
    </Group>
  );
}

// Template clips: one box per field, the design's colours, size and position.
function TemplateBasic({ segment, material, template, all }) {
  const fields = { ...templateDefaults(template), ...material.template.fields };
  const colors = { ...template.colors, ...material.template.colors };
  return (
    <>
      <div className="txt-block">
        {template.fields.map((f) => (
          <label key={f.key} className="txt-field">
            <span>{f.label}</span>
            <TextBox rows={1} value={fields[f.key]} onChange={(v) => editTemplateField(segment.id, f.key, v)} />
          </label>
        ))}
      </div>
      {Object.keys(colors).length > 0 && (
        <div className="txt-block">
          {Object.entries(colors).map(([key, value]) => (
            <Row key={key} label={key[0].toUpperCase() + key.slice(1)}>
              <ColorCombo value={value} onChange={(color) => patchTemplate(segment.id, { colors: { ...material.template.colors, [key]: color } }, `color.${key}`)} />
            </Row>
          ))}
        </div>
      )}
      <Transform segment={segment} material={material} all={all} />
      <Group title="Blend" keyframe={<Keyframes segment={segment} paths={["opacity"]} />}>
        <Live segment={segment} path="opacity" fallback={1}>
          {(value) => <SliderBlock label="Opacity" min={0} max={100} suffix="%" value={Math.round(value * 100)} onChange={(v) => writeClip(segment.id, "opacity", v / 100)} />}
        </Live>
      </Group>
    </>
  );
}

const CATEGORIES = ["All", ...new Set(TEXT_TEMPLATES.map((t) => t.category))];

function Templates({ segment, material }) {
  const [category, setCategory] = useState("All");
  const captioned = useEditor((s) => listCaptions(s.project).length);
  return (
    <div className="txt-block">
      <Chips items={CATEGORIES.map((c) => ({ id: c, label: c }))} value={category} onChange={setCategory} />
      {material.caption && <div className="txt-note">A template replaces this caption's look only ({captioned} captions keep theirs).</div>}
      <TileGrid>
        {TEXT_TEMPLATES.filter((t) => category === "All" || t.category === category).map((tpl) => (
          <Tile key={tpl.id} title={tpl.name} selected={material.template?.id === tpl.id} onClick={() => applyTemplate(segment.id, tpl.id)}>
            <TextPreview material={{ kind: "text", ...templateFields(tpl) }} segment={{ duration: tpl.duration * US }} animate size={60} />
          </Tile>
        ))}
      </TileGrid>
    </div>
  );
}

function Bubbles({ segment, style, all }) {
  const bubble = style.bubble;
  const def = bubble && BUBBLES.find((b) => b.id === bubble.id);
  const set = (next, mergeKey) => writeStyle(segment.id, { bubble: next }, { all, mergeKey: `bubble.${mergeKey}`, label: "Text bubble" });
  return (
    <div className="txt-block">
      <TileGrid>
        <Tile title="None" selected={!bubble} onClick={() => set(null, "id")}><TextIcon name="none" size={22} /></Tile>
        {BUBBLES.map((b) => (
          <Tile key={b.id} title={b.name} selected={bubble?.id === b.id} onClick={() => set({ id: b.id }, "id")}>
            <TextPreview material={{ kind: "text", text: "Text", style: { size: 120, bubble: { id: b.id } } }} size={60} />
          </Tile>
        ))}
      </TileGrid>
      {def && (
        <>
          <Row label="Bubble"><ColorCombo value={bubble.color || def.color} onChange={(color) => set({ ...bubble, color }, "color")} /></Row>
          <Row label="Text"><ColorCombo value={bubble.textColor || def.textColor} onChange={(textColor) => set({ ...bubble, textColor }, "textColor")} /></Row>
        </>
      )}
    </div>
  );
}

const GROUPS = ["All", ...new Set(TEXT_EFFECTS.map((e) => e.group))];

function Effects({ segment, all }) {
  const [group, setGroup] = useState("All");
  const [selected, setSelected] = useState(null);
  const apply = (effect) => {
    setSelected(effect?.id || "none");
    writeStyle(segment.id, { ...DECORATION_RESET, ...(effect?.style || {}) }, { all, label: "Text effect" });
  };
  return (
    <div className="txt-block">
      <Chips items={GROUPS.map((g) => ({ id: g, label: g }))} value={group} onChange={setGroup} />
      <TileGrid>
        <Tile title="None" selected={selected === "none"} onClick={() => apply(null)}><TextIcon name="none" size={22} /></Tile>
        {TEXT_EFFECTS.filter((e) => group === "All" || e.group === group).map((effect) => (
          <Tile key={effect.id} title={effect.name} selected={selected === effect.id} onClick={() => apply(effect)}>
            <TextPreview material={{ kind: "text", text: "Aa", style: { ...effect.style, size: 200, bold: true } }} size={60} />
          </Tile>
        ))}
      </TileGrid>
    </div>
  );
}
