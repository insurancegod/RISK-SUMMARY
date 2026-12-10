// Unified storage. Inside Tauri it talks to the SQLite database through
// invoke(); in a plain browser (npm run dev) it falls back to localStorage
// using the same rs.v1.* keys the web version used, so old data carries over.

import { invoke } from '@tauri-apps/api/core';
import { wsName } from '../core/defaults.js';

const LS = 'rs.v1.';

export const isTauri = typeof window !== 'undefined' && !!window.__TAURI_INTERNALS__;

// Nothing to do: the Rust side opens/creates the DB during setup.
export async function initStorage() { /* no-op */ }

/* ---------- meta / prefs ---------- */

export async function getMeta(key) {
  if (isTauri) {
    try { return await invoke('meta_get', { key }); } catch (e) { return null; }
  }
  try { const v = localStorage.getItem(LS + key); return v == null ? null : v; } catch (e) { return null; }
}

export async function setMeta(key, value) {
  if (isTauri) {
    try { await invoke('meta_set', { key, value: String(value) }); return true; } catch (e) { return false; }
  }
  try { localStorage.setItem(LS + key, String(value)); return true; } catch (e) { return false; }
}

/* ---------- debounced meta batching ---------- */

// Collect rapid setMeta calls into a single batch flush. Avoids N synchronous
// SQLite writes for rapid pref toggles (collapse, tab switch, flip mode).
var _metaBuf = {};
var _metaT = null;

export function setMetaDebounced(key, value) {
  _metaBuf[key] = String(value);
  clearTimeout(_metaT);
  _metaT = setTimeout(_flushMeta, 200);
}

// Immediately flush any pending meta writes (call before unload, etc.).
export function flushMeta() {
  if (_metaT) { clearTimeout(_metaT); _metaT = null; }
  return _flushMeta();
}

async function _flushMeta() {
  var keys = Object.keys(_metaBuf);
  if (!keys.length) return;
  var batch = {};
  keys.forEach(function (k) { batch[k] = _metaBuf[k]; });
  _metaBuf = {};
  if (isTauri) {
    for (var k in batch) {
      try { await invoke('meta_set', { key: k, value: batch[k] }); } catch (e) { /* best-effort */ }
    }
    return true;
  }
  try {
    for (var k2 in batch) localStorage.setItem(LS + k2, batch[k2]);
    return true;
  } catch (e) { return false; }
}

/* ---------- worksheets ---------- */

// [{id, name, updated}] newest first.
export async function listWorksheets() {
  if (isTauri) {
    try { return await invoke('ws_list'); } catch (e) { return []; }
  }
  try { return JSON.parse(localStorage.getItem(LS + 'index') || '[]'); } catch (e) { return []; }
}

// Raw worksheet object or null. Callers run migrate() on the result.
export async function loadWorksheet(id) {
  let raw = null;
  if (isTauri) {
    try { raw = await invoke('ws_get', { id }); } catch (e) { raw = null; }
  } else {
    try { raw = localStorage.getItem(LS + 'ws.' + id); } catch (e) { raw = null; }
  }
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

export async function saveWorksheet(ws) {
  if (isTauri) {
    try {
      await invoke('ws_save', {
        id: ws.id,
        name: wsName(ws),
        created: ws.created || 0,
        updated: ws.updated || 0,
        content: JSON.stringify(ws)
      });
      return true;
    } catch (e) { return false; }
  }
  try {
    localStorage.setItem(LS + 'ws.' + ws.id, JSON.stringify(ws));
    let ix = [];
    try { ix = JSON.parse(localStorage.getItem(LS + 'index') || '[]'); } catch (e) { ix = []; }
    ix = ix.filter(function (x) { return x.id !== ws.id; });
    ix.unshift({ id: ws.id, name: wsName(ws), updated: ws.updated });
    localStorage.setItem(LS + 'index', JSON.stringify(ix));
    localStorage.setItem(LS + 'current', ws.id);
    return true;
  } catch (e) { return false; }
}

export async function deleteWorksheet(id) {
  if (isTauri) {
    try { await invoke('ws_delete', { id }); return true; } catch (e) { return false; }
  }
  try {
    localStorage.removeItem(LS + 'ws.' + id);
    const ix = JSON.parse(localStorage.getItem(LS + 'index') || '[]').filter(function (x) { return x.id !== id; });
    localStorage.setItem(LS + 'index', JSON.stringify(ix));
    return true;
  } catch (e) { return false; }
}

/* ---------- worksheet history (Time Machine; desktop only) ---------- */

export async function historyList(wsId) {
  if (!isTauri) return [];
  try { return await invoke('ws_history', { wsId }); } catch (e) { return []; }
}

export async function historyGet(id) {
  if (!isTauri) return null;
  try { return await invoke('ws_history_get', { id }); } catch (e) { return null; }
}

export async function historyCheckpoint(wsId, label) {
  if (!isTauri) return false;
  try { await invoke('ws_history_checkpoint', { wsId, label }); return true; } catch (e) { return false; }
}
