// Text-to-speech for text clips, using the local voices.

import { useEditor } from "../store.js";
import { bridge } from "../bridge.js";
import { createMaterial, findSegment } from "../../engine/project.js";
import * as ops from "../../engine/ops.js";
import { listCaptions } from "../../engine/captions/model.js";

const store = () => useEditor.getState();

function spoken(project, segment) {
  const material = project.materials[segment.materialId];
  return String(segment.text ?? material.text ?? "").trim();
}

// The voiceover clip made for a text clip, if it is still on the timeline.
export function speechFor(project, textSegmentId) {
  for (const track of project.tracks) {
    for (const segment of track.segments) {
      const material = project.materials[segment.materialId];
      if (material?.tts?.textSegmentId === textSegmentId) return { segment, material };
    }
  }
  return null;
}

async function speakOne(segmentId, voice, speed) {
  const before = findSegment(store().project, segmentId);
  if (!before) return false;
  const text = spoken(store().project, before.segment);
  if (!text) return false;
  const result = await bridge.ai.tts({ text, voice, speed });
  // The project may have changed while the voice was being made.
  let { project } = store();
  const found = findSegment(project, segmentId);
  if (!found) return false;
  const tts = { voice, text, speed, textSegmentId: segmentId };
  const patch = { name: `Voice: ${text.slice(0, 24)}`, path: result.path, duration: result.duration, tts };
  const existing = speechFor(project, segmentId);
  if (existing) {
    project = ops.updateMaterial(project, existing.material.id, patch);
    project = ops.updateSegment(project, existing.segment.id, { duration: result.duration, sourceStart: 0 });
  } else {
    const audio = createMaterial("audio", { ...patch, imported: true, addedAt: Date.now() });
    project = ops.addMaterial(project, audio);
    project = ops.addClip(project, audio.id, { at: found.segment.start }).project;
  }
  store().commit(project, { label: "Text to speech", mergeKey: `tts:${segmentId}` });
  return true;
}

// Speaks one text clip, or every caption with `all`.
export async function generateSpeech(segmentId, { voice, speed = 1, all = false, onProgress = null }) {
  const ids = all ? listCaptions(store().project).map((c) => c.segment.id) : [segmentId];
  let made = 0;
  for (let i = 0; i < ids.length; i += 1) {
    onProgress?.(i, ids.length);
    if (await speakOne(ids[i], voice, speed)) made += 1;
  }
  return made;
}

// "Update speech according to script": remake the voice after an edit.
export async function refreshSpeech(segmentId) {
  if (!bridge.ai) return;
  const { project } = store();
  const found = findSegment(project, segmentId);
  if (!found || !project.materials[found.segment.materialId]?.ttsAuto) return;
  const speech = speechFor(project, segmentId);
  if (!speech || speech.material.tts.text === spoken(project, found.segment)) return;
  try {
    await speakOne(segmentId, speech.material.tts.voice, speech.material.tts.speed || 1);
  } catch (error) {
    store().showToast(`Couldn't update the speech: ${error.message}`);
  }
}
