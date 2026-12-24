// The floating "Record" window: count-in, record from a chosen microphone
// while the project plays, and drop the take on an audio track.

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useEditor } from "../store.js";
import { bridge } from "../bridge.js";
import { hub } from "../hub.js";
import { setEnhance } from "./actions.js";
import * as ops from "../../engine/ops.js";
import { createMaterial } from "../../engine/project.js";
import { levelOf, toDb } from "../../engine/audio/dsp.js";
import { Param, Combo, CheckRow } from "./controls.jsx";
import "./audio.css";

const BARS = 47;
const clock = (s) => [Math.floor(s / 3600), Math.floor(s / 60) % 60, Math.floor(s) % 60].map((n) => String(n).padStart(2, "0")).join(":");

export function VoiceoverRecorder({ onClose }) {
  const [phase, setPhase] = useState("idle"); // idle | count | live | saving
  const [count, setCount] = useState(3);
  const [seconds, setSeconds] = useState(0);
  const [devices, setDevices] = useState([]);
  const [device, setDevice] = useState("default");
  const [volume, setVolume] = useState(100);
  const [echo, setEcho] = useState(true);
  const [mute, setMute] = useState(true);
  const [enhance, setEnhance] = useState(false);
  const [denied, setDenied] = useState(false);
  const [position, setPosition] = useState({ x: Math.max(16, window.innerWidth - 340), y: 80 });
  const mic = useRef(null); // { stream, context, gain, analyser, output }
  const take = useRef(null);
  const timers = useRef([]);
  const meter = useRef(null);
  const wasMuted = useRef(false);
  const volumeRef = useRef(volume);
  volumeRef.current = volume;

  const closeMic = () => {
    mic.current?.stream.getTracks().forEach((t) => t.stop());
    mic.current?.context.close();
    mic.current = null;
  };

  const openMic = async () => {
    closeMic();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: device === "default" ? undefined : { exact: device }, echoCancellation: echo, noiseSuppression: false, autoGainControl: false } });
      const context = new AudioContext();
      const source = context.createMediaStreamSource(stream);
      const gain = context.createGain();
      gain.gain.value = volumeRef.current / 100;
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      const output = context.createMediaStreamDestination();
      source.connect(gain);
      gain.connect(analyser);
      gain.connect(output);
      mic.current = { stream, context, gain, analyser, output };
      setDenied(false);
      const all = await navigator.mediaDevices.enumerateDevices();
      setDevices(all.filter((d) => d.kind === "audioinput" && d.deviceId !== "default"));
    } catch (error) {
      console.warn("microphone", error);
      setDenied(true);
    }
  };

  useEffect(() => {
    openMic();
    return closeMic;
  }, [device, echo]);

  useEffect(() => {
    if (mic.current) mic.current.gain.gain.value = volume / 100;
  }, [volume]);

  useEffect(() => {
    let frame;
    const block = new Float32Array(2048);
    const tick = () => {
      const bars = meter.current?.children;
      if (bars) {
        let lit = 0;
        if (mic.current) {
          mic.current.analyser.getFloatTimeDomainData(block);
          lit = Math.round(((toDb(levelOf(block).rms, -60) + 60) / 60) * BARS);
        }
        for (let i = 0; i < bars.length; i += 1) bars[i].className = i < lit ? "on" : "";
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [denied]);

  const clearTimers = () => {
    timers.current.forEach(clearInterval);
    timers.current = [];
  };
  useEffect(() => () => {
    clearTimers();
    if (take.current?.recorder.state === "recording") take.current.recorder.stop();
    if (take.current && hub.player?.sources) hub.player.sources.muted = wasMuted.current;
  }, []);

  const finish = async (chunks, at, elapsed) => {
    setPhase("saving");
    try {
      const blob = new Blob(chunks, { type: "audio/webm" });
      const saved = bridge.ai?.saveRecording
        ? await bridge.ai.saveRecording(new Uint8Array(await blob.arrayBuffer()))
        : { path: URL.createObjectURL(blob), duration: Math.round(elapsed * 1e6) };
      const s = useEditor.getState();
      const audio = createMaterial("audio", { name: "Voiceover", recorded: true, path: saved.path, url: bridge.ai ? undefined : saved.path, duration: saved.duration, imported: true, addedAt: Date.now() });
      let project = ops.addMaterial(s.project, audio);
      const added = ops.addClip(project, audio.id, { at });
      s.commit(added.project, { label: "Record voiceover", select: [added.segmentId] });
      s.loadMediaInfo(audio);
      if (enhance) setEnhance(added.segmentId, true);
    } catch (error) {
      useEditor.getState().showToast(`Could not save the recording: ${error.message}`);
    }
    setPhase("idle");
    setSeconds(0);
  };

  const stopTake = () => {
    clearTimers();
    hub.player?.pause();
    if (take.current && hub.player?.sources) hub.player.sources.muted = wasMuted.current;
    if (take.current?.recorder.state === "recording") take.current.recorder.stop();
  };

  const startTake = () => {
    if (!mic.current) return;
    const at = useEditor.getState().time;
    const chunks = [];
    const recorder = new MediaRecorder(mic.current.output.stream, { mimeType: "audio/webm" });
    const began = performance.now();
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.onstop = () => finish(chunks, at, (performance.now() - began) / 1000);
    take.current = { recorder };
    recorder.start();
    setPhase("live");
    if (hub.player) {
      wasMuted.current = hub.player.sources.muted;
      hub.player.sources.muted = mute;
      hub.player.play();
    }
    timers.current.push(setInterval(() => setSeconds((performance.now() - began) / 1000), 200));
  };

  const press = () => {
    if (phase === "live") return stopTake();
    if (phase === "count") {
      clearTimers();
      return setPhase("idle");
    }
    if (phase !== "idle" || !mic.current) return;
    hub.player?.pause();
    setPhase("count");
    let left = 3;
    setCount(left);
    timers.current.push(setInterval(() => {
      left -= 1;
      if (left > 0) return setCount(left);
      clearTimers();
      startTake();
    }, 1000));
  };

  const drag = (event) => {
    const dx = event.clientX - position.x;
    const dy = event.clientY - position.y;
    const move = (e) => setPosition({ x: Math.max(0, e.clientX - dx), y: Math.max(0, e.clientY - dy) });
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const status = { idle: "Recording not started", count: "Waiting to record", live: "Recording", saving: "Saving..." }[phase];

  return createPortal(
    <div className="au-recorder" style={{ left: position.x, top: position.y }}>
      <div className="au-recorder-title" onPointerDown={drag}>
        <span>Record</span>
        <button type="button" className="au-iconbtn" title="Close" onPointerDown={(e) => e.stopPropagation()} onClick={() => { stopTake(); onClose(); }}>✕</button>
      </div>
      {denied ? (
        <div className="au-permission">
          <strong>Microphone access needed</strong>
          <span className="au-hint">Allow Openedit to use the microphone in your system settings, then try again.</span>
          <button type="button" className="au-btn primary" style={{ height: 24 }} onClick={openMic}>Allow</button>
        </div>
      ) : (
        <div className="au-recorder-body">
          <div className="au-card">
            <div className="au-card-top">
              <button type="button" className={`au-rec ${phase === "live" ? "live" : ""}`} disabled={phase === "saving"} onClick={press} title={phase === "live" ? "Click to end recording" : "Click to start recording"} />
              <div>
                <div className="au-timer">{phase === "count" ? count : clock(seconds)}</div>
                <div className="au-status">{status}</div>
              </div>
            </div>
            <div className="au-vu" ref={meter}>{Array.from({ length: BARS }, (_, i) => <i key={i} />)}</div>
            <div className="au-divider" />
            <span className="au-label" style={{ marginBottom: 4 }}>Input device</span>
            <Combo className="" value={device} disabled={phase !== "idle"} onChange={setDevice}
              options={[{ value: "default", label: "Default" }, ...devices.map((d, i) => ({ value: d.deviceId, label: d.label || `Microphone ${i + 1}` }))]} />
            <div className="au-devstatus">{mic.current ? "Microphone ready" : "Opening the microphone..."}</div>
            <div style={{ marginTop: 16 }}>
              <Param label="Volume" value={volume} min={0} max={200} step={1} defaultValue={100} onChange={setVolume} />
            </div>
          </div>
          <div>
            <CheckRow on={echo} onChange={setEcho} label="Echo reduction" disabled={phase !== "idle"} />
            <div className="au-option-hint">Turn on to avoid echo from the speaker</div>
          </div>
          <div style={{ borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: 8 }}>
            <CheckRow on={mute} onChange={setMute} label="Mute project" disabled={phase !== "idle"} />
            <div className="au-option-hint">Keeps the timeline silent while you record</div>
          </div>
          <div style={{ borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: 8 }}>
            <CheckRow on={enhance} onChange={setEnhance} label="Enhance voice" />
            <div className="au-option-hint">Improve sound quality</div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
}
