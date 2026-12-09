// Undo/redo for structural edits (sections, rows, columns, resets).
// Typing uses the platform's normal per-field undo.

import { state, saveNow, updateBrand } from './state.js';
import { migrate } from './defaults.js';
import { render } from '../views/tabs.js';
import { toast } from '../ui/toast.js';

const MAX = 30;
let undoStack = [];
let redoStack = [];

export function snapshot() {
  const j = JSON.stringify(state.S);
  if (undoStack.length && undoStack[undoStack.length - 1] === j) return false;
  undoStack.push(j);
  if (undoStack.length > MAX) undoStack.shift();
  redoStack = [];
  return true;
}

function popTo(j) {
  state.S = migrate(JSON.parse(j));
  saveNow();
  render();
  updateBrand();
}

export function doUndo() {
  if (!undoStack.length) { toast('Nothing to undo'); return; }
  redoStack.push(JSON.stringify(state.S));
  if (redoStack.length > MAX) redoStack.shift();
  popTo(undoStack.pop());
  toast('Undone');
}

export function doRedo() {
  if (!redoStack.length) { toast('Nothing to redo'); return; }
  undoStack.push(JSON.stringify(state.S));
  if (undoStack.length > MAX) undoStack.shift();
  popTo(redoStack.pop());
  toast('Redone');
}

// Drop the most recent snapshot (used when an action bails out mid-way).
export function popSnapshot() { undoStack.pop(); }
