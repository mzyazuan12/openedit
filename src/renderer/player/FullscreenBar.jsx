// The floating toolbar shown while the player fills the screen.

import { useState } from "react";
import { useEditor } from "../store.js";
import { formatTimecode } from "../../engine/project.js";
import { ExitFullIcon, MutedIcon, PauseIcon, PlayIcon, VolumeIcon } from "./icons.jsx";

export function FullscreenBar({ player, duration, fps, volume, setVolume, onExit }) {
  const time = useEditor((s) => s.time);
  const playing = useEditor((s) => s.playing);
  const [hover, setHover] = useState(null); // { x, time }
  const [sound, setSound] = useState(false);
  const done = duration > 0 ? Math.min(1, time / duration) : 0;

  const at = (event) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(box.width, event.clientX - box.left));
    return { x, time: (x / box.width) * duration };
  };
  const scrub = (event) => {
    event.preventDefault();
    const bar = event.currentTarget;
    player.seek(at(event).time);
    bar.setPointerCapture(event.pointerId);
  };

  return (
    <div className="ply-full" onDoubleClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
      <button title="Play (Space)" onClick={() => player.toggle()}>{playing ? <PauseIcon /> : <PlayIcon />}</button>
      <span className="ply-fulltime">{formatTimecode(time, fps)} / {formatTimecode(duration, fps)}</span>
      <div className="ply-progress" role="slider" aria-label="Seek" aria-valuemin={0} aria-valuemax={duration} aria-valuenow={time}
        onPointerDown={scrub}
        onPointerMove={(e) => { const point = at(e); setHover(point); if (e.buttons & 1) player.seek(point.time); }}
        onPointerLeave={() => setHover(null)}>
        <div className="ply-track"><div style={{ width: `${done * 100}%` }} /></div>
        <i style={{ left: `${done * 100}%` }} />
        {hover && <span style={{ left: hover.x }}>{formatTimecode(hover.time, fps)}</span>}
      </div>
      <em>|</em>
      <span className="ply-anchor">
        <button title="Volume" onClick={() => setSound((s) => !s)}>{volume ? <VolumeIcon /> : <MutedIcon />}</button>
        {sound && (
          <div className="ply-volume">
            <input type="range" aria-label="Volume" min="0" max="100" value={Math.round(volume * 100)} onChange={(e) => setVolume(Number(e.target.value) / 100)} />
          </div>
        )}
      </span>
      <button title="Exit full screen (Esc)" onClick={onExit}><ExitFullIcon /></button>
    </div>
  );
}
