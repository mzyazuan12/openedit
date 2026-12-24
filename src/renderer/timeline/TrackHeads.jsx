// The track head column: type icon, lock, hide, mute, settings and the cover.

import { useEditor } from "../store.js";
import * as ops from "../../engine/ops.js";
import { sourceTimeAt } from "../../engine/resolve.js";
import { TIcon } from "./icons.jsx";
import { useTimelineUI } from "./ui.js";
import { TRACK_HEIGHTS, dragPointer, trackHeight } from "./geometry.js";

const KIND_NAMES = { video: "Video track", audio: "Audio track", text: "Text track", sticker: "Sticker track", effect: "Effect track", filter: "Filter track", adjust: "Adjustment track" };

const commit = (next, label) => useEditor.getState().commit(next, { label });
const project = () => useEditor.getState().project;

function settingsMenu(event, track) {
  event.preventDefault();
  event.stopPropagation();
  const all = project().tracks;
  const muted = all.every((t) => t.muted);
  const hidden = all.every((t) => t.hidden);
  useTimelineUI.getState().openMenu(event.clientX, event.clientY, [
    {
      label: "Track height",
      submenu: TRACK_HEIGHTS.map(([id, label]) => ({ label, checked: (track.height || "default") === id, onClick: () => commit(ops.setTrack(project(), track.id, { height: id }), "Track height") })),
    },
    { separator: true },
    { label: muted ? "Unmute all tracks" : "Mute all tracks", onClick: () => commit(ops.setAllTracks(project(), { muted: !muted }), "Mute all") },
    { label: hidden ? "Show all tracks" : "Hide all tracks", onClick: () => commit(ops.setAllTracks(project(), { hidden: !hidden }), "Hide all") },
  ]);
}

export function TrackHeads({ rows, height, headRef }) {
  const collapsed = useTimelineUI((s) => s.headsCollapsed);
  return (
    <div className={`tl-heads ${collapsed ? "collapsed" : ""}`}>
      <div ref={headRef} style={{ position: "relative", height }}>
        {rows.map(({ track, top, height: h, lane }) => (
          <div key={track.id} className={`tl-head ${track.main ? "main" : ""}`} style={{ top, height: h + lane }} onContextMenu={(e) => settingsMenu(e, track)}>
            <div className="tl-head-icons" style={{ height: h }}>
              <span className="tl-kind" title={KIND_NAMES[track.kind]}><TIcon name={track.kind} size={16} /></span>
              {!collapsed && (
                <>
                  <button className={track.locked ? "on" : ""} title={track.locked ? "Unlock track" : "Lock track"} onClick={() => commit(ops.setTrack(project(), track.id, { locked: !track.locked }), "Lock track")}>
                    <TIcon name={track.locked ? "lock" : "unlock"} />
                  </button>
                  {track.kind !== "audio" ? (
                    <button className={track.hidden ? "on" : ""} title={track.hidden ? "Show track" : "Hide track"} onClick={() => commit(ops.setTrack(project(), track.id, { hidden: !track.hidden }), "Hide track")}>
                      <TIcon name={track.hidden ? "eyeOff" : "eye"} />
                    </button>
                  ) : <span className="tl-gap" />}
                  {track.kind === "audio" || track.kind === "video" ? (
                    <button className={track.muted ? "on" : ""} title={track.muted ? "Unmute clip audio" : "Mute clip audio"} onClick={() => commit(ops.setTrack(project(), track.id, { muted: !track.muted }), "Mute track")}>
                      <TIcon name={track.muted ? "mute" : "volume"} />
                    </button>
                  ) : <span className="tl-gap" />}
                  <button title="Track settings" onClick={(e) => settingsMenu(e, track)}><TIcon name="more" /></button>
                </>
              )}
              {!collapsed && track.main && <Cover />}
            </div>
            <div className="tl-head-resize" title="Drag to change track height" onPointerDown={(e) => {
              e.stopPropagation();
              const base = project();
              const y0 = e.clientY;
              const h0 = trackHeight(track);
              dragPointer((ev) => {
                const next = Math.round(Math.max(18, Math.min(160, h0 + ev.clientY - y0)));
                useEditor.getState().commit(ops.setTrack(base, track.id, { height: next }), { mergeKey: `height:${track.id}`, label: "Track height" });
              });
            }} />
          </div>
        ))}
      </div>
      <div className="tl-head-divider" title={collapsed ? "Expand panel" : "Hide panel"} onClick={() => useTimelineUI.setState({ headsCollapsed: !collapsed })} />
    </div>
  );
}

// The cover button shows the chosen frame ({ time } on the timeline).
function Cover() {
  const cover = useEditor((s) => s.project.cover);
  const main = useEditor((s) => s.project.tracks.find((t) => t.main));
  const materials = useEditor((s) => s.project.materials);
  const mediaInfo = useEditor((s) => s.mediaInfo);
  let image = null;
  const segment = cover && main?.segments.find((g) => cover.time >= g.start && cover.time < g.start + g.duration);
  const list = segment && mediaInfo[segment.materialId]?.thumbnails;
  if (list?.length) {
    const length = materials[segment.materialId]?.duration;
    const at = length ? sourceTimeAt(segment, cover.time) / length : 0;
    image = list[Math.max(0, Math.min(list.length - 1, Math.floor(at * list.length)))];
  }
  return (
    <div className="tl-cover">
      <button title="Click to edit cover" onClick={() => useEditor.setState({ dialogs: { cover: true } })}>
        {image && <img src={image} alt="" />}
        <TIcon name="cover" size={18} />
      </button>
      {cover && <button className="tl-cover-remove" title="Remove cover" onClick={() => commit({ ...project(), cover: null }, "Remove cover")}><TIcon name="close" size={8} /></button>}
    </div>
  );
}
