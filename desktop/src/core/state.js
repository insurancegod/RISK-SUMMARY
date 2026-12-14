// The single source of truth: current worksheet, prefs, collapsed cards, active tab.
// Persistence is debounced through io/storage.js.

import { $ } from './utils.js';
import { wsName } from './defaults.js';
import { saveWorksheet, setMeta, setMetaDebounced, isTauri } from '../io/storage.js';
import { invoke } from '@tauri-apps/api/core';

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
let saveFails = 0;
let retryT = null;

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

// Flush any save still sitting in the debounce timer (window blur / close).
// Without this, closing the window <300ms after the last keystroke loses the edit.
export function flushPending() {
  if (saveT || firstPending) saveNow();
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
      if (ok) {
        saveFails = 0;
        // Cancel any pending auto-retry: a stale timer firing after a
        // successful save would trigger a redundant saveNow().
        clearTimeout(retryT);
        retryT = null;
        hideSaveError();
        // Remember which worksheet was open so the next start restores it.
        setMeta('current', state.S.id);
        setStatus('Saved · ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      } else {
        saveFails++;
        showSaveError();
        setStatus('Not saved (storage blocked)');
        // Auto-retry with backoff so a transient failure recovers on its own.
        clearTimeout(retryT);
        retryT = setTimeout(saveNow, Math.min(30000, 1000 * Math.pow(2, saveFails - 1)));
      }
    } while (saveAgain);
  } finally {
    saveInFlight = false;
  }
}

export function updateBrand() { $('#brandName').textContent = wsName(state.S); }

export function setStatus(t) { const e = $('#status'); if (e) e.textContent = t; }

/* ---------- save-failure banner ---------- */
// A failed save must stay visible: the status line gets overwritten by the
// next keystroke's "Saving", so failures get their own persistent banner with
// retry + recovery-copy escape hatches. Cleared only by a successful save.

function showSaveError() {
  let b = $('#saveError');
  if (!b) {
    b = document.createElement('div');
    b.id = 'saveError';
    b.className = 'save-error';
    b.setAttribute('role', 'alert');
    b.innerHTML = '<span class="se-msg"></span>' +
      '<button class="btn se-retry" type="button">Retry now</button>' +
      '<button class="btn se-copy" type="button">Download recovery copy</button>' +
      '<button class="btn se-x" type="button" aria-label="Dismiss">×</button>';
    document.body.appendChild(b);
    b.querySelector('.se-retry').addEventListener('click', function () { saveNow(); });
    b.querySelector('.se-copy').addEventListener('click', downloadRecoveryCopy);
    b.querySelector('.se-x').addEventListener('click', hideSaveError);
  }
  b.querySelector('.se-msg').textContent =
    'Not saved — the write to storage failed (' + saveFails + '×, retrying). ' +
    'Changes exist only in memory until this succeeds.';
  b.classList.add('on');
}

function hideSaveError() {
  const b = $('#saveError');
  if (b) b.classList.remove('on');
  clearTimeout(retryT);
  retryT = null;
}

// Emergency export so the user never loses work to a broken storage layer.
// Native save dialog in Tauri; browser download elsewhere. Never throws.
async function downloadRecoveryCopy() {
  try {
    const text = JSON.stringify(state.S, null, 1);
    const name = ('risk-summary-recovery-' + wsName(state.S) + '-' +
      new Date().toISOString().slice(0, 10)).replace(/[^\w\-.]+/g, '-').toLowerCase() + '.json';
    if (isTauri) {
      const bytes = Array.from(new TextEncoder().encode(text));
      await invoke('save_file_dialog', { defaultName: name, contents: bytes });
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
  } catch (e) { /* recovery copy is best-effort; the banner stays up */ }
}

/* ---------- collapsed cards ---------- */

export function isCollapsed(id) { return state.collapsed.has(id); }

export function toggleCollapsed(id) {
  if (state.collapsed.has(id)) state.collapsed.delete(id);
  else state.collapsed.add(id);
  setMetaDebounced('collapsed', JSON.stringify(Array.from(state.collapsed)));
}
