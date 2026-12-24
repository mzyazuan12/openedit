"use strict";
// Streaming peak computation over mono signed 16-bit little-endian PCM.

class PeakAccumulator {
  // sampleRate: PCM rate; peaksPerSecond: output resolution.
  constructor(sampleRate, peaksPerSecond) {
    if (!(sampleRate > 0) || !(peaksPerSecond > 0)) throw new Error("sampleRate and peaksPerSecond must be positive");
    this.samplesPerPeak = sampleRate / peaksPerSecond;
    this.peaks = [];
    this.current = 0;
    this.count = 0; // samples consumed in total
    this.nextBoundary = this.samplesPerPeak;
    this.carry = null; // odd byte left over between chunks
  }

  push(chunk) {
    let buf = chunk;
    if (this.carry) {
      buf = Buffer.concat([this.carry, chunk]);
      this.carry = null;
    }
    const usable = buf.length - (buf.length % 2);
    if (usable < buf.length) this.carry = Buffer.from(buf.subarray(usable));
    for (let i = 0; i < usable; i += 2) {
      const v = Math.abs(buf.readInt16LE(i));
      if (v > this.current) this.current = v;
      this.count += 1;
      if (this.count >= this.nextBoundary) {
        this.peaks.push(this.current);
        this.current = 0;
        this.nextBoundary += this.samplesPerPeak;
      }
    }
  }

  // Peaks in 0..1, rounded to 3 decimals. A trailing partial window counts.
  finish() {
    const out = this.peaks.slice();
    if (this.count > 0 && this.count > this.nextBoundary - this.samplesPerPeak) out.push(this.current);
    return out.map((v) => Math.round((Math.min(v, 32768) / 32768) * 1000) / 1000);
  }
}

function computePeaks(pcm, sampleRate, peaksPerSecond) {
  const acc = new PeakAccumulator(sampleRate, peaksPerSecond);
  acc.push(pcm);
  return acc.finish();
}

// Decode rate for a given resolution: low, but at least ~20 samples per peak.
function decodeRate(peaksPerSecond) {
  return Math.min(48000, Math.max(8000, Math.ceil(peaksPerSecond * 20)));
}

module.exports = { PeakAccumulator, computePeaks, decodeRate };
