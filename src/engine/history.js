// Undo/redo as a stack of project snapshots. Projects are immutable values
// (ops.js never mutates), so a snapshot is just a reference.
//
// Rapid edits with the same `mergeKey` (dragging a slider, nudging a clip)
// collapse into one undo step when they arrive within `mergeMs`.

export class History {
  constructor(initial, { limit = 200, mergeMs = 600 } = {}) {
    this.past = [];
    this.present = initial;
    this.future = [];
    this.limit = limit;
    this.mergeMs = mergeMs;
    this.lastKey = null;
    this.lastAt = 0;
  }

  push(next, { mergeKey = null, label = "" } = {}) {
    if (next === this.present) return this.present;
    const now = Date.now();
    const merge = mergeKey && mergeKey === this.lastKey && now - this.lastAt < this.mergeMs;
    if (!merge) {
      this.past.push({ project: this.present, label });
      if (this.past.length > this.limit) this.past.shift();
    }
    this.present = next;
    this.future = [];
    this.lastKey = mergeKey;
    this.lastAt = now;
    return next;
  }

  // Replaces the current state without an undo step (e.g. loading media info).
  replace(next) {
    this.present = next;
    return next;
  }

  get canUndo() {
    return this.past.length > 0;
  }

  get canRedo() {
    return this.future.length > 0;
  }

  undo() {
    const previous = this.past.pop();
    if (!previous) return this.present;
    this.future.push({ project: this.present, label: previous.label });
    this.present = previous.project;
    this.lastKey = null;
    return this.present;
  }

  redo() {
    const next = this.future.pop();
    if (!next) return this.present;
    this.past.push({ project: this.present, label: next.label });
    this.present = next.project;
    this.lastKey = null;
    return this.present;
  }

  reset(project) {
    this.past = [];
    this.future = [];
    this.present = project;
    this.lastKey = null;
  }
}
