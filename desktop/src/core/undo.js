// Undo/redo for structural edits (sections, rows, columns, resets).
// Typing uses the platform's normal per-field undo.
//
// Snapshots use structuredClone (2-4x faster than JSON round-trip) with a
// JSON.stringify fallback for the dedup check (cheap string compare).

import { state, saveNow, updateBrand } from './state.js';
import { migrate } from './defaults.js';
import { clone } from './utils.js';
import { render } from '../views/tabs.js';
import { toast } from '../ui/toast.js';

const MAX = 30;
let undoStack = [];   // [{snap: clonedState, hash: string}]
let redoStack = [];

function hash(s) { return JSON.stringify(s); }

export function snapshot() {
  const h = hash(state.S);
  if (undoStack.length && undoStack[undoStack.length - 1].hash === h) return false;
  undoStack.push({ snap: clone(state.S), hash: h });
  if (undoStack.length > MAX) undoStack.shift();
  redoStack = [];
  return true;
}

function popTo(entry) {
  state.S = migrate(clone(entry.snap));
  saveNow();
  render();
  updateBrand();
}

export function doUndo() {
  if (!undoStack.length) { toast('Nothing to undo'); return; }
  redoStack.push({ snap: clone(state.S), hash: hash(state.S) });
  if (redoStack.length > MAX) redoStack.shift();
  popTo(undoStack.pop());
  toast('Undone');
}

export function doRedo() {
  if (!redoStack.length) { toast('Nothing to redo'); return; }
  undoStack.push({ snap: clone(state.S), hash: hash(state.S) });
  if (undoStack.length > MAX) undoStack.shift();
  popTo(redoStack.pop());
  toast('Redone');
}

// Drop the most recent snapshot (used when an action bails out mid-way).
export function popSnapshot() { undoStack.pop(); }
