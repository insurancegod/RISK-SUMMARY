// Loss Run Vault: attach PDFs to the current worksheet, extract page text
// with pdf.js (no OCR — scanned files are flagged unsearchable), search
// across the vault, and view pages in-app. Desktop only (needs SQLite +
// filesystem); the topbar button is hidden in browser mode.

import { invoke } from '@tauri-apps/api/core';
import { state, changed } from './state.js';
import { $, esc, uid } from './utils.js';
import { isTauri } from '../io/storage.js';
import { toast } from '../ui/toast.js';
import { closeDlg } from '../ui/modal.js';

// Lazy-load pdf.js only when the vault is actually used — avoids bundling
// the 1.2 MB worker + parser into the initial load. Vite splits it into
// a separate chunk that's fetched on first call.
let _pdfjsLib = null;
async function pdfjs() {
  if (!_pdfjsLib) {
    _pdfjsLib = await import('pdfjs-dist');
    _pdfjsLib.GlobalWorkerOptions.workerSrc =
      new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  }
  return _pdfjsLib;
}

let vaultDlg = null, viewDlg = null;
let docCache = {};          // attId -> pdf.js document promise
let viewState = { attId: null, page: 1, pages: 0 };

/* ---------- extraction ---------- */

async function extractPages(bytes) {
  const lib = await pdfjs();
  const doc = await lib.getDocument({ data: bytes }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const text = tc.items.map(function (it) { return it.str || ''; }).join(' ');
    pages.push({ page: p, text: text });
  }
  return pages;
}

/* ---------- attach ---------- */

export async function attachFile(file) {
  if (!isTauri) { toast('Vault is desktop-only'); return; }
  if (!/\.pdf$/i.test(file.name)) { toast('Attach PDF files only'); return; }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const attId = uid();
  try {
    await invoke('attachment_add', {
      wsId: state.S.id, attId: attId, name: file.name,
      bytes: Array.from(bytes)
    });
  } catch (e) { toast('Could not save attachment: ' + e); return; }
  // Exports carry the reference list (the files themselves stay local).
  if (!Array.isArray(state.S.attachment_ids)) state.S.attachment_ids = [];
  state.S.attachment_ids.push(attId);
  changed();
  toast('Attached ' + file.name);
  // index text in the background
  try {
    const pages = await extractPages(bytes.slice());
    await invoke('attachment_index', { attId: attId, pages: pages });
  } catch (e) { /* scanned or odd PDF — stays unsearchable */ }
  refreshList();
}

export async function purgeVault(wsId) {
  if (!isTauri) return;
  try { await invoke('vault_delete_ws', { wsId: wsId }); } catch (e) { }
  docCache = {};
  // Reset viewer state too: a still-open viewer's attId now points at deleted
  // bytes, and gotoPage() would error fetching a gone document.
  viewState = { attId: null, page: 1, pages: 0 };
}

/* ---------- dialogs ---------- */

function ensureVaultDlg() {
  if (vaultDlg) return vaultDlg;
  vaultDlg = document.createElement('dialog');
  vaultDlg.id = 'dlgVault';
  vaultDlg.innerHTML =
    '<div class="dlg-h"><span>Vault — attachments for this worksheet</span><button class="btn ghost" data-close>Close</button></div>' +
    '<div class="dlg-b" style="max-height:70vh;overflow:auto">' +
    '<div class="row"><button class="btn" id="btnVaultAttach">Attach PDF…</button>' +
    '<input type="file" id="vaultFile" accept=".pdf,application/pdf" class="hide"></div>' +
    '<div class="row"><input class="cell txt" id="vaultSearch" placeholder="Search all attachments…" style="flex:1">' +
    '<button class="btn" id="btnVaultSearch">Search</button></div>' +
    '<div id="vaultHits"></div><div id="vaultList"></div></div>';
  document.body.appendChild(vaultDlg);
  vaultDlg.querySelector('[data-close]').addEventListener('click', function () { closeDlg(vaultDlg); });
  vaultDlg.querySelector('#btnVaultAttach').addEventListener('click', function () { vaultDlg.querySelector('#vaultFile').click(); });
  vaultDlg.querySelector('#vaultFile').addEventListener('change', function (e) {
    const f = e.target.files[0];
    if (f) attachFile(f);
    e.target.value = '';
  });
  vaultDlg.querySelector('#btnVaultSearch').addEventListener('click', doSearch);
  vaultDlg.querySelector('#vaultSearch').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') doSearch();
  });
  vaultDlg.addEventListener('click', async function (e) {
    const del = e.target.closest('[data-vdel]');
    if (del) {
      if (!confirm('Remove this attachment?')) return;
      await invoke('attachment_delete', { attId: del.dataset.vdel }).catch(function () { });
      delete docCache[del.dataset.vdel];
      if (Array.isArray(state.S.attachment_ids)) {
        state.S.attachment_ids = state.S.attachment_ids.filter(function (x) { return x !== del.dataset.vdel; });
        changed();
      }
      refreshList();
      return;
    }
    const open = e.target.closest('[data-vopen]');
    if (open) { openViewer(open.dataset.vopen, 1); return; }
    const hit = e.target.closest('[data-vhit]');
    if (hit) { openViewer(hit.dataset.vhit, +hit.dataset.vpage); }
  });
  return vaultDlg;
}

function ensureViewDlg() {
  if (viewDlg) return viewDlg;
  viewDlg = document.createElement('dialog');
  viewDlg.id = 'dlgVaultView';
  viewDlg.innerHTML =
    '<div class="dlg-h"><span id="vvTitle">Attachment</span><button class="btn ghost" data-close>Close</button></div>' +
    '<div class="dlg-b"><div class="inline" style="margin-bottom:8px">' +
    '<button class="btn small" id="vvPrev">&lsaquo; Prev</button><span id="vvPage"></span><button class="btn small" id="vvNext">Next &rsaquo;</button></div>' +
    '<div id="vvWrap" style="overflow:auto;max-height:65vh"><canvas id="vvCanvas"></canvas></div></div>';
  document.body.appendChild(viewDlg);
  viewDlg.querySelector('[data-close]').addEventListener('click', function () { closeDlg(viewDlg); });
  viewDlg.querySelector('#vvPrev').addEventListener('click', function () { gotoPage(viewState.page - 1); });
  viewDlg.querySelector('#vvNext').addEventListener('click', function () { gotoPage(viewState.page + 1); });
  return viewDlg;
}

async function refreshList() {
  if (!vaultDlg || !vaultDlg.open) return;
  let rows = [];
  try { rows = await invoke('attachment_list', { wsId: state.S.id }); } catch (e) { }
  const box = vaultDlg.querySelector('#vaultList');
  box.innerHTML = rows.length ? rows.map(function (r) {
    return '<div class="histrow"><span class="hlabel"><b>' + esc(r.name) + '</b> · ' +
      (r.size / 1024).toFixed(0) + ' KB · ' + new Date(r.added).toLocaleDateString() +
      (r.searchable ? '' : ' · <i>image-only, not searchable</i>') + '</span>' +
      '<button class="btn small" data-vopen="' + r.att_id + '">Open</button>' +
      '<button class="btn small ghost danger" data-vdel="' + r.att_id + '">Remove</button></div>';
  }).join('') : '<p class="note">No attachments yet. Attach PDFs with the button above, or drag them onto the app window.</p>';
}

async function doSearch() {
  const q = vaultDlg.querySelector('#vaultSearch').value.trim();
  const box = vaultDlg.querySelector('#vaultHits');
  if (!q) { box.innerHTML = ''; return; }
  let hits = [];
  try { hits = await invoke('vault_search', { query: q, limit: 20 }); } catch (e) { }
  box.innerHTML = hits.length
    ? '<div class="hd" style="font-weight:700;text-transform:uppercase;font-size:.75em;color:var(--muted);margin:10px 0 4px">Search hits</div>' +
      hits.map(function (h) {
        return '<div class="hi" style="padding:4px 0;cursor:pointer" data-vhit="' + h.att_id + '" data-vpage="' + h.page + '">' +
          '<b>' + esc(h.name) + '</b> p.' + h.page + '<br><span style="color:var(--muted);font-size:.9em">' + esc(h.snippet) + '</span></div>';
      }).join('')
    : '<p class="note">No matches for "' + esc(q) + '".</p>';
}

/* ---------- viewer ---------- */

async function getDoc(attId) {
  if (!docCache[attId]) {
    docCache[attId] = (async function () {
      const lib = await pdfjs();
      const bytes = await invoke('attachment_get', { attId: attId });
      return lib.getDocument({ data: new Uint8Array(bytes) }).promise;
    })();
  }
  return docCache[attId];
}

async function gotoPage(n) {
  if (!viewState.attId || n < 1 || n > viewState.pages) return;
  viewState.page = n;
  const doc = await getDoc(viewState.attId);
  const page = await doc.getPage(n);
  const viewport = page.getViewport({ scale: 1.4 });
  const canvas = viewDlg.querySelector('#vvCanvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvasContext: canvas.getContext('2d'), viewport: viewport }).promise;
  viewDlg.querySelector('#vvPage').textContent = 'Page ' + n + ' of ' + viewState.pages;
}

export async function openViewer(attId, page) {
  ensureViewDlg();
  try {
    const doc = await getDoc(attId);
    viewState = { attId: attId, page: 1, pages: doc.numPages };
    viewDlg.querySelector('#vvTitle').textContent = 'Attachment — page ' + page + '/' + doc.numPages;
    if (viewDlg.showModal) viewDlg.showModal(); else viewDlg.setAttribute('open', '');
    await gotoPage(Math.min(Math.max(1, page), doc.numPages));
  } catch (e) { toast('Could not open attachment: ' + e); }
}

/* ---------- wiring ---------- */

export async function openVault() {
  ensureVaultDlg();
  vaultDlg.querySelector('#vaultHits').innerHTML = '';
  // Open first: refreshList() early-returns while the dialog is closed, so
  // refreshing before showModal() left the attachment list empty on open.
  if (vaultDlg.showModal) vaultDlg.showModal(); else vaultDlg.setAttribute('open', '');
  await refreshList();
}

export function wireVault() {
  const btn = $('#btnVault');
  if (!btn) return;
  if (!isTauri) {
    // Hidden, not missing: one line tells browser users why (plan F4).
    btn.classList.add('hide');
    const note = $('#desktopOnlyNote');
    if (note) note.classList.remove('hide');
    return;
  }
  btn.addEventListener('click', function () { openVault(); });

  // drag & drop anywhere on the window attaches to the current worksheet.
  // Files attach sequentially (concurrent calls race on attachment_ids and
  // interleave toasts); non-PDF files are counted and reported in one toast.
  document.addEventListener('dragover', function (e) { e.preventDefault(); });
  document.addEventListener('drop', function (e) {
    e.preventDefault();
    if (!e.dataTransfer || !e.dataTransfer.files) return;
    var files = Array.prototype.slice.call(e.dataTransfer.files);
    var pdfs = files.filter(function (f) { return /\.pdf$/i.test(f.name); });
    var skipped = files.length - pdfs.length;
    (async function () {
      for (var i = 0; i < pdfs.length; i++) await attachFile(pdfs[i]);
      if (skipped) toast('Skipped ' + skipped + ' non-PDF ' + (skipped === 1 ? 'file' : 'files') + ' — PDFs only');
    })();
  });
}
