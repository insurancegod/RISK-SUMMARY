// File dialog (worksheet list, new/duplicate/example, JSON import/export,
// folder ops in browser mode) and the Style dialog (font/density prefs).

import { $, $$, esc } from '../core/utils.js';
import { state, saveNow, updateBrand, changed } from '../core/state.js';
import { newWorksheet } from '../core/defaults.js';
import { isTauri, listWorksheets, deleteWorksheet, getMeta, setMeta } from '../io/storage.js';
import {
  saveWorksheetJson, saveAllWorksheets, openSavedFile, wireFileInput,
  loadWorksheetMigrated, loadExample,
  saveToFolder, openFromFolder, loadFolderFile
} from '../io/file-ops.js';
import { openDlg, closeDlg } from './modal.js';
import { render } from '../views/tabs.js';
import { openHistory } from '../views/history.js';
import { invalidateIndex } from '../core/memory.js';
import { toast } from './toast.js';

/* ---------- style prefs ---------- */

export function applyPrefs() {
  document.body.classList.toggle('serif', state.prefs.font === 'serif');
  document.body.classList.toggle('compact', state.prefs.density === 'compact');
  $$('[data-pref]').forEach(function (b) {
    b.classList.toggle('primary', state.prefs[b.dataset.pref] === b.dataset.v);
  });
}

function wirePrefs() {
  $$('[data-pref]').forEach(function (b) {
    b.addEventListener('click', function () {
      state.prefs[b.dataset.pref] = b.dataset.v;
      setMeta('prefs', JSON.stringify(state.prefs));
      applyPrefs();
    });
  });
}

/* ---------- backup note ---------- */

async function updateBackupNote() {
  const e = $('#backupNote');
  if (!e) return;
  const t = +(await getMeta('lastExport') || 0);
  e.textContent = t
    ? 'Last file backup: ' + new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : 'No file backup yet on this device. Save one as an extra copy whenever you like.';
}

/* ---------- worksheet list ---------- */

// Search filter for books with hundreds of saved worksheets: the list only
// ever shows matches, with a visible "n of m" count.
let wsQuery = '';

async function renderWsList() {
  await saveNow();
  await updateBackupNote();
  const ix = await listWorksheets();
  const q = wsQuery.trim().toLowerCase();
  const shown = q
    ? ix.filter(function (x) {
        return (x.name || '').toLowerCase().indexOf(q) >= 0 ||
               (x.id || '').toLowerCase().indexOf(q) >= 0;
      })
    : ix;
  const cnt = $('#wsCount');
  if (cnt) cnt.textContent = shown.length + ' of ' + ix.length;
  $('#wslist').innerHTML = shown.length
    ? shown.map(function (x) {
        return '<li class="' + (x.id === state.S.id ? 'cur' : '') + '">' +
          '<span class="nm">' + esc(x.name) + '<br><small>' + new Date(x.updated).toLocaleString() + '</small></span>' +
          (x.id === state.S.id
            ? '<small>Open</small>'
            : '<button class="btn small" data-ws-open="' + x.id + '">Open</button>') +
          '<button class="btn small ghost danger" data-ws-del="' + x.id + '">Delete</button></li>';
      }).join('')
    : '<li><span class="note">No worksheet matches &quot;' + esc(wsQuery.trim()) + '&quot;.</span></li>';
}

/* ---------- renewal pairing (Time Machine) ---------- */

// "Mark as renewal of…" — links this worksheet to a parent account so the
// history dialog can diff against the parent's latest snapshot ("vs last
// year"). Without a link, diffs pair against this worksheet's own history.
async function renderRenewalNote() {
  const el = $('#renewalNote');
  if (!el) return;
  const pid = state.S.renewal_of;
  if (!pid) { el.textContent = ''; return; }
  const list = await listWorksheets();
  const p = list.filter(function (x) { return x.id === pid; })[0];
  el.textContent = p ? 'Renewal of: ' + p.name : 'Renewal of: (missing worksheet ' + pid + ')';
}

async function openRenewalPicker() {
  const list = await listWorksheets();
  const others = list.filter(function (x) { return x.id !== state.S.id; });
  const pid = state.S.renewal_of;
  const parent = pid ? list.filter(function (x) { return x.id === pid; })[0] : null;

  const dlg = document.createElement('dialog');
  dlg.innerHTML =
    '<div class="dlg-h"><span>Mark as renewal of…</span><button class="btn ghost" data-close>Close</button></div>' +
    '<div class="dlg-b" style="max-height:60vh;overflow:auto">' +
    (parent
      ? '<div class="histrow"><span class="hlabel">Currently linked to <b>' + esc(parent.name) + '</b></span>' +
        '<button class="btn small ghost" id="rnClear">Clear link</button></div>'
      : '') +
    (others.length
      ? others.map(function (x) {
          return '<div class="histrow"><span class="hlabel">' + esc(x.name) + '</span>' +
            '<button class="btn small" data-rn="' + x.id + '">Link</button></div>';
        }).join('')
      : '<p class="note">No other worksheets to link to yet.</p>') +
    '<p class="note">Linking lets the History dialog show this year vs. the parent account’s latest snapshot.</p></div>';
  document.body.appendChild(dlg);
  dlg.querySelector('[data-close]').addEventListener('click', function () { dlg.remove(); });
  dlg.addEventListener('click', async function (e) {
    if (e.target.closest('#rnClear')) {
      state.S.renewal_of = '';
      changed();
      dlg.remove();
      await renderRenewalNote();
      toast('Renewal link cleared');
      return;
    }
    const b = e.target.closest('[data-rn]');
    if (!b) return;
    state.S.renewal_of = b.dataset.rn;
    changed();
    const p = list.filter(function (x) { return x.id === b.dataset.rn; })[0];
    dlg.remove();
    await renderRenewalNote();
    toast('Marked as renewal of ' + (p ? p.name : b.dataset.rn));
  });
  if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
}

/* ---------- shortcut sheet (Cmd+/) ---------- */

const SHORTCUTS = [
  ['Navigate', [
    ['⌘1 – ⌘7', 'Switch to tab 1–7'],
    ['⌘/', 'This shortcut sheet'],
    ['⌘S', 'Save now']
  ]],
  ['Formatting', [
    ['⌘B / ⌘I / ⌘U', 'Bold / italic / underline'],
    ['⌘⇧X', 'Strikethrough'],
    ['⌘⇧L', 'Bulleted list'],
    ['⌘⇧O', 'Numbered list'],
    ['⌘⇧H', 'Highlight'],
    ['⌘⇧K', 'Clear formatting'],
    ['⌘Z / ⌘⇧Z', 'Undo / redo']
  ]],
  ['Sections & tables', [
    ['⌘⇧↑ / ⌘⇧↓', 'Move the focused section up / down'],
    ['⌘⇧A', 'Add a row under the focused row'],
    ['Enter', 'Next row (adds one at the end)'],
    ['Alt+↑ / ↓', 'Move the selected row'],
    ['Alt+← / →', 'Move the selected column'],
    ['Esc', 'Clear selection / cancel dictation']
  ]],
  ['Dictation', [
    ['⌘⇧Space', 'Start / stop dictation into the focused field'],
    ['Esc', 'Cancel dictation (audio discarded)']
  ]]
];

export function openShortcuts() {
  let dlg = document.getElementById('dlgShortcuts');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'dlgShortcuts';
    dlg.innerHTML =
      '<div class="dlg-h"><span>Keyboard shortcuts</span><button class="btn ghost" data-close>Close</button></div>' +
      '<div class="dlg-b" style="max-height:70vh;overflow:auto">' +
      SHORTCUTS.map(function (grp) {
        return '<div class="hd" style="font-weight:700;text-transform:uppercase;font-size:.75em;color:var(--muted);margin:10px 0 4px">' + esc(grp[0]) + '</div>' +
          grp[1].map(function (row) {
            return '<div class="histrow"><span class="hlabel"><kbd style="border:1px solid var(--line);border-bottom-width:2px;border-radius:4px;padding:0 6px;background:var(--band)">' + esc(row[0]) + '</kbd></span><span class="note">' + esc(row[1]) + '</span></div>';
          }).join('');
      }).join('') +
      '</div>';
    document.body.appendChild(dlg);
    dlg.querySelector('[data-close]').addEventListener('click', function () { closeDlg(dlg); });
  }
  if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
}

/* ---------- wiring ---------- */

export function wireDialogs() {
  wirePrefs();
  wireFileInput();

  $('#btnFile').addEventListener('click', async function () {
    renderWsList();
    renderRenewalNote();
    openDlg('#dlgFile');
  });

  $('#btnRenewal').addEventListener('click', openRenewalPicker);

  // Worksheet search: filter as you type; Enter opens the first match.
  const wsSearch = $('#wsSearch');
  if (wsSearch) {
    wsSearch.addEventListener('input', function () {
      wsQuery = wsSearch.value;
      renderWsList();
    });
    wsSearch.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      const first = $('#wslist [data-ws-open]');
      if (first) { e.preventDefault(); first.click(); }
    });
  }

  // Style dialog (font + density prefs). The button existed with its dialog
  // and prefs wiring but nothing opened it — a dead topbar button.
  $('#btnStyle').addEventListener('click', function () { openDlg('#dlgStyle'); });

  $('#wslist').addEventListener('click', async function (e) {
    const o = e.target.dataset.wsOpen, d = e.target.dataset.wsDel;
    if (o) {
      const w = await loadWorksheetMigrated(o);
      if (w) {
        state.S = w;
        await saveNow();
        render();
        updateBrand();
        closeDlg('#dlgFile');
      }
    }
    if (d) {
      if (!confirm('Delete this worksheet?')) return;
      const { purgeVault } = await import('../core/vault.js');
      await purgeVault(d);
      await deleteWorksheet(d);
      invalidateIndex();
      if (d === state.S.id) {
        const ix = await listWorksheets();
        state.S = ix.length ? (await loadWorksheetMigrated(ix[0].id)) : newWorksheet(state.myDefaults);
        await saveNow();
        render();
        updateBrand();
      }
      renderWsList();
    }
  });

  $('#btnNew').addEventListener('click', async function () {
    await saveNow();
    state.S = newWorksheet(state.myDefaults);
    await saveNow();
    state.curTab = 'summary';
    render();
    updateBrand();
    closeDlg('#dlgFile');
    toast('New worksheet');
  });

  $('#btnDup').addEventListener('click', async function () {
    await saveNow();
    // duplicate via clone with fresh ids
    const c = JSON.parse(JSON.stringify(state.S));
    c.id = Math.random().toString(36).slice(2, 9);
    const a = c.header.filter(function (h) { return /account/i.test(h.k); })[0];
    if (a) a.v = (a.v || 'Untitled') + ' (copy)';
    state.S = c;
    await saveNow();
    render();
    updateBrand();
    closeDlg('#dlgFile');
    toast('Duplicated');
  });

  $('#btnExample').addEventListener('click', function () { loadExample(); });

  $('#btnSaveJson').addEventListener('click', function () { saveWorksheetJson(); });
  $('#btnSaveAll').addEventListener('click', function () { saveAllWorksheets(); });
  $('#btnLoadJson').addEventListener('click', function () { openSavedFile(); });

  // Time Machine history — desktop only (needs the SQLite history table).
  const bh = $('#btnHistory');
  if (bh) {
    if (isTauri) bh.addEventListener('click', function () { openHistory(); });
    else bh.classList.add('hide');
  }

  // Folder buttons only make sense in the browser build (File System Access API);
  // the desktop app uses native save/open dialogs instead.
  if (!isTauri) {
    $('#btnSaveFolder').addEventListener('click', function () { saveToFolder(); });
    $('#btnOpenFolder').addEventListener('click', async function () { await openFromFolder(); });
    $('#btnFolderLoad').addEventListener('click', function () {
      const n = $('#folderPick').value;
      if (n) loadFolderFile(n);
    });
  } else {
    const row = $('#folderRow');
    if (row) row.classList.add('hide');
  }
}
