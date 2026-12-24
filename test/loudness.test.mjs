import test from "node:test";
import assert from "node:assert/strict";
import { integratedLoudness, normalizeGain } from "../src/engine/loudness.js";

test("BS.1770 reference tones: 0 dBFS 997 Hz reads -3.01 LUFS mono, 0 LUFS stereo", () => {
  const rate = 48000;
  const n = rate * 3;
  const sine = new Float32Array(n);
  for (let i = 0; i < n; i += 1) sine[i] = Math.sin((2 * Math.PI * 997 * i) / rate);
  // BS.1770 reference: a 0 dBFS 997 Hz sine on one channel reads -3.01 LUFS.
  const one = integratedLoudness([sine], rate);
  assert.ok(Math.abs(one - -3.01) < 0.1, `one channel ${one}`);
  const two = integratedLoudness([sine, sine], rate);
  assert.ok(Math.abs(two - 0) < 0.1, `stereo ${two}`);
  const quiet = sine.map((v) => v * 0.1);
  const q = integratedLoudness([quiet, quiet], rate);
  assert.ok(Math.abs(q - -20) < 0.1, `quiet ${q}`);
  assert.ok(Math.abs(20 * Math.log10(normalizeGain(q, -14)) - 6) < 0.1);
});
