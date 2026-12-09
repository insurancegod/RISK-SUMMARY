// File dialog (worksheet list, new/duplicate/example, JSON import/export,
// folder ops in browser mode) and the Style dialog (font/density prefs).

import { $, $$, esc } from '../core/utils.js';
import { state, saveNow, updateBrand } from '../core/state.js';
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

async function renderWsList() {
  await saveNow();
  await updateBackupNote();
  const ix = await listWorksheets();
  $('#wslist').innerHTML = ix.map(function (x) {
    return '<li class="' + (x.id === state.S.id ? 'cur' : '') + '">' +
      '<span class="nm">' + esc(x.name) + '<br><small>' + new Date(x.updated).toLocaleString() + '</small></span>' +
      (x.id === state.S.id
        ? '<small>Open</small>'
        : '<button class="btn small" data-ws-open="' + x.id + '">Open</button>') +
      '<button class="btn small ghost danger" data-ws-del="' + x.id + '">Delete</button></li>';
  }).join('');
}

/* ---------- wiring ---------- */

export function wireDialogs() {
  wirePrefs();
  wireFileInput();

  $('#btnFile').addEventListener('click', function () {
    renderWsList();
    openDlg('#dlgFile');
  });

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
