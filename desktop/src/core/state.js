// The single source of truth: current worksheet, prefs, collapsed cards, active tab.
// Persistence is debounced through io/storage.js.

import { $ } from './utils.js';
import { wsName } from './defaults.js';
import { saveWorksheet, setMeta, setMetaDebounced } from '../io/storage.js';

export const state = {
  S: null,                                        // current worksheet
  prefs: { font: 'sans', density: 'roomy' },      // style preferences
  myDefaults: null,                               // user's saved re-rate defaults
  collapsed: new Set(),                           // collapsed card ids
  curTab: 'summary',
  flip: false                                     // re-rate flip-mode (scenario strip)
};

let saveT = null;
let firstPending = 0;
let saveInFlight = false;
let saveAgain = false;

// Called on every edit: marks dirty, debounces a save, refreshes the brand line.
export function changed() {
  state.S.updated = Date.now();
  setStatus('Saving');
  clearTimeout(saveT);
  if (!firstPending) firstPending = Date.now();
  if (Date.now() - firstPending > 1500) { saveNow(); return; }
  saveT = setTimeout(saveNow, 300);
  updateBrand();
}

export async function saveNow() {
  clearTimeout(saveT);
  firstPending = 0;
  if (!state.S) return;
  if (saveInFlight) { saveAgain = true; return; }
  saveInFlight = true;
  try {
    do {
      saveAgain = false;
      const ok = await saveWorksheet(state.S);
      // Remember which worksheet was open so the next start restores it.
      if (ok) setMeta('current', state.S.id);
      setStatus(ok
        ? 'Saved · ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : 'Not saved (storage blocked)');
    } while (saveAgain);
  } finally {
    saveInFlight = false;
  }
}

export function updateBrand() { $('#brandName').textContent = wsName(state.S); }

export function setStatus(t) { const e = $('#status'); if (e) e.textContent = t; }

/* ---------- collapsed cards ---------- */

export function isCollapsed(id) { return state.collapsed.has(id); }

export function toggleCollapsed(id) {
  if (state.collapsed.has(id)) state.collapsed.delete(id);
  else state.collapsed.add(id);
  setMetaDebounced('collapsed', JSON.stringify(Array.from(state.collapsed)));
}
