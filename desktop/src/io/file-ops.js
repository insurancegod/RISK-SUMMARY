// File operations: JSON save/load, all-worksheets bundles, example data,
// and delivery of generated files (native save dialog in Tauri, download in browser).

import { invoke } from '@tauri-apps/api/core';
import { state, saveNow, updateBrand } from '../core/state.js';
import { $, uid, esc } from '../core/utils.js';
import { newWorksheet, migrate, wsName } from '../core/defaults.js';
import { sanitizeWs } from '../core/sanitize.js';
import { isTauri, listWorksheets, loadWorksheet, saveWorksheet, getMeta, setMeta } from './storage.js';
import { invalidateIndex } from '../core/memory.js';
import { render } from '../views/tabs.js';
import { closeDlg } from '../ui/modal.js';
import { toast } from '../ui/toast.js';

export function fileBase() {
  return ('risk-summary-' + wsName(state.S)).replace(/[^\w\-]+/g, '-').replace(/-+/g, '-').replace(/-$/, '').toLowerCase();
}

/* ---------- delivery ---------- */

// Browser mode: object-URL download + share row inside `box`.
function deliverBlob(blob, name, box) {
  const url = URL.createObjectURL(blob);
  let file = null;
  try { file = new File([blob], name, { type: blob.type }); } catch (e) { }
  const canShare = !!(file && navigator.canShare && navigator.canShare({ files: [file] }));
  box.innerHTML = '<div class="row">' +
    (canShare ? '<button class="btn primary" data-share>Share or save to Files</button>' : '') +
    '<a class="btn' + (canShare ? '' : ' primary') + '" href="' + url + '" download="' + esc(name) + '">Download ' + (/\.pdf$/.test(name) ? 'PDF' : 'file') + '</a>' +
    '<a class="btn" href="' + url + '" target="_blank" rel="noopener">Open</a></div>';
  const sb = box.querySelector('[data-share]');
  if (sb) sb.addEventListener('click', function () { navigator.share({ files: [file], title: name }).catch(function () { }); });
  box.classList.remove('hide');
}

// Save a generated file: native dialog on desktop, download in the browser.
// Returns the saved path (Tauri) or null (browser).
export async function deliverOrSave(blob, name, box) {
  if (isTauri) {
    const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
    const p = await invoke('save_file_dialog', { defaultName: name, contents: bytes });
    if (p) {
      box.innerHTML = '<div class="row"><span class="note" style="margin:0">Saved to ' + esc(p) + '</span></div>';
      box.classList.remove('hide');
      return p;
    }
    return null;
  }
  deliverBlob(blob, name, box);
  return null;
}

export async function markExported() { await setMeta('lastExport', String(Date.now())); }

/* ---------- worksheet JSON ---------- */

export async function saveWorksheetJson() {
  await saveNow();
  const text = JSON.stringify(state.S, null, 1);
  const name = fileBase() + '.json';
  if (isTauri) {
    const bytes = Array.from(new TextEncoder().encode(text));
    const p = await invoke('save_file_dialog', { defaultName: name, contents: bytes });
    if (p) { await markExported(); toast('Saved file'); }
    return;
  }
  deliverBlob(new Blob([text], { type: 'application/json' }), name, $('#jsonOut'));
  await markExported();
}

export async function saveAllWorksheets() {
  await saveNow();
  const ix = await listWorksheets();
  const all = [];
  for (const x of ix) {
    const w = await loadWorksheet(x.id);
    if (w) all.push(w);
  }
  if (!all.length) { alert('No worksheets saved yet.'); return; }
  const d = new Date();
  const ds = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const bundle = { bundle: 1, created: Date.now(), count: all.length, worksheets: all };
  const text = JSON.stringify(bundle, null, 1);
  const name = 'risk-summary-all-worksheets-' + ds + '.json';
  if (isTauri) {
    const bytes = Array.from(new TextEncoder().encode(text));
    const p = await invoke('save_file_dialog', { defaultName: name, contents: bytes });
    if (p) { await markExported(); toast('Saved file'); }
    return;
  }
  deliverBlob(new Blob([text], { type: 'application/json' }), name, $('#jsonOut'));
  await markExported();
}

/* ---------- opening files ---------- */

export async function openSavedFile() {
  if (isTauri) {
    const r = await invoke('open_file_dialog');
    if (!r) return;
    handleFileText(r[1]);
    return;
  }
  $('#fileIn').click();
}

// Browser-mode <input type=file> handler.
export function wireFileInput() {
  $('#fileIn').addEventListener('change', function (e) {
    const f = e.target.files[0];
    if (!f) return;
    const rd = new FileReader();
    rd.onload = function () { handleFileText(rd.result); };
    rd.readAsText(f);
    e.target.value = '';
  });
}

export function handleFileText(text) {
  let st;
  try { st = JSON.parse(text); } catch (e) { alert('That file is not a risk summary JSON file.'); return; }
  if (st && st.bundle && st.worksheets) { importBundle(st); return; }
  try { adoptWsFile(st); } catch (e) { alert('That file is not a risk summary JSON file.'); }
}

export async function loadWorksheetMigrated(id) {
  const raw = await loadWorksheet(id);
  return raw ? migrate(raw) : null;
}

function adoptWsFile(st) {
  if (!st || !st.sections || !st.rerate) throw new Error('not a worksheet');
  st = migrate(sanitizeWs(st));
  listWorksheets().then(function (ix) {
    if (ix.some(function (x) { return x.id === st.id; }) &&
        !confirm('A worksheet with this account is already saved. Replace it? Cancel loads it as a new copy.')) {
      st.id = uid();
    }
    state.S = st;
    saveNow().then(function () {
      invalidateIndex();
      render();
      updateBrand();
      closeDlg('#dlgFile');
      toast('Loaded ' + wsName(state.S));
    });
  });
}

function importBundle(b) {
  const ws = (b.worksheets || []).map(function (x) {
    try { return migrate(sanitizeWs(x)); } catch (e) { return null; }
  }).filter(Boolean);
  if (!ws.length) { alert('That file has no worksheets in it.'); return; }
  listWorksheets().then(async function (ix) {
    const dups = ws.filter(function (w) { return ix.some(function (x) { return x.id === w.id; }); });
    let asNew = false;
    if (dups.length && !confirm(dups.length + ' of ' + ws.length + ' worksheets are already saved. OK replaces them. Cancel imports everything as new copies.')) {
      asNew = true;
    }
    let n = 0;
    for (const w of ws) {
      if (asNew && ix.some(function (x) { return x.id === w.id; })) w.id = uid();
      await saveWorksheet(w);
      n++;
    }
    state.S = (await loadWorksheetMigrated(ws[0].id)) || state.S;
    state.curTab = 'summary';
    await saveNow();
    invalidateIndex();
    render();
    updateBrand();
    closeDlg('#dlgFile');
    toast('Imported ' + n + ' worksheet' + (n > 1 ? 's' : ''));
  });
}

/* ---------- example data ---------- */

export async function loadExample() {
  const ex = newWorksheet(null);
  ex.header[0].v = 'Sample Retail Co.'; ex.header[1].v = 'REF-000123'; ex.header[2].v = 'Sample Agency';
  ex.header[3].v = '01/01/2027 to 01/01/2028'; ex.header[4].v = 'J. Smith'; ex.header[5].v = '15M lead';
  ex.header[6].v = '5411 Grocery stores'; ex.header[7].v = 'W. Graham';
  ex.sections[0].html = '<h2>Overview</h2><p>The insured operates a regional chain of retail stores with distribution centers and a private fleet.</p>';
  ex.sections[1].groups[0].rows[2].html = '<p>2 claims, $45,000 incurred. <b>Closed.</b></p>';
  ex.sections[2].html = '<ul><li>Maintain attachment</li><li>Review ILF against guide</li></ul>';
  ex.rerate.primary = 100000;
  ex.rerate.autoClasses[0].count = 2;
  ex.rerate.autoClasses[0].rate = 500;
  ex.sheets.auto.rows[1].cells[ex.sheets.auto.cols[3].id] = 'Light';
  state.S = ex;
  await saveNow();
  state.curTab = 'summary';
  render();
  updateBrand();
  closeDlg('#dlgFile');
  toast('Loaded example data');
}

/* ---------- folder save/open (browser File System Access API only) ---------- */

let folderFiles = [];

export async function saveToFolder() {
  const b = new Blob([JSON.stringify(state.S, null, 1)], { type: 'application/json' });
  const name = fileBase() + '.json';
  if (window.showDirectoryPicker) {
    try {
      const dir = await window.showDirectoryPicker();
      const h = await dir.getFileHandle(name, { create: true });
      const w = await h.createWritable();
      await w.write(b);
      await w.close();
      await markExported();
      toast('Saved to your folder');
      return true;
    } catch (e) { if (e && e.name === 'AbortError') return false; }
  }
  deliverBlob(b, name, $('#jsonOut'));
  await markExported();
  return true;
}

export async function openFromFolder() {
  if (!window.showDirectoryPicker) {
    alert('This browser cannot open a folder picker. Use the Open-a-saved-file button instead.');
    return false;
  }
  try {
    const dir = await window.showDirectoryPicker();
    folderFiles = [];
    for await (const e of dir.values()) {
      if (e.isFile && /\.json$/i.test(e.name)) {
        try {
          const f = await e.getFile();
          const st = JSON.parse(await f.text());
          folderFiles.push({ name: e.name, st: st });
        } catch (e) { }
      }
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return false;
    alert('Could not open that folder.');
    return false;
  }
  const w = $('#folderPickWrap');
  if (!folderFiles.length) { w.classList.add('hide'); toast('No risk-summary JSON files in that folder'); return false; }
  const sel = $('#folderPick');
  sel.innerHTML = folderFiles.map(function (x) {
    const o = document.createElement('option');
    o.value = x.name;
    o.textContent = x.name;
    return o;
  }).join('');
  w.classList.remove('hide');
  sel.focus();
  return true;
}

export function loadFolderFile(name) {
  const f = folderFiles.filter(function (x) { return x.name === name; })[0];
  if (!f) return;
  try { handleFileText(JSON.stringify(f.st)); } catch (e) { }
}
