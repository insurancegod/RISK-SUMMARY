// Time Machine UI: snapshot list, labelled checkpoints, structural diff
// view, and "open snapshot as copy". Desktop only (needs SQLite history);
// the button is hidden in browser mode.

import { state, saveNow, updateBrand } from '../core/state.js';
import { snapshot } from '../core/undo.js';
import { esc } from '../core/utils.js';
import { wsName, migrate } from '../core/defaults.js';
import { historyList, historyGet, historyCheckpoint } from '../io/storage.js';
import { diffWorksheets } from '../core/diff.js';
import { render } from './tabs.js';
import { toast } from '../ui/toast.js';
import { closeDlg } from '../ui/modal.js';
import { uid } from '../core/utils.js';

let dlg = null;

function fmtDate(ms) {
  return new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function renderDiff(segs) {
  return segs.map(function (s) {
    return s.t === 'eq' ? esc(s.x) : s.t === 'del' ? '<del>' + esc(s.x) + '</del>' : '<ins>' + esc(s.x) + '</ins>';
  }).join(' ');
}

function renderDiffHtml(d) {
  let h = '<div class="sev sev-' + d.severity + '">' + d.severity.toUpperCase() + ' changes</div>';
  if (d.header.length) {
    h += '<div class="hd">Account fields</div>' + d.header.map(function (x) {
      return '<div class="hi">' + esc(x.k) + ': <del>' + esc(x.oldV) + '</del> &rarr; <ins>' + esc(x.newV) + '</ins></div>';
    }).join('');
  }
  d.sections.forEach(function (s) {
    if (s.kind === 'added') h += '<div class="hi">+ Section added: ' + esc(s.title) + '</div>';
    else if (s.kind === 'removed') h += '<div class="hi">&minus; Section removed: ' + esc(s.title) + '</div>';
    else if (s.kind === 'retitled') h += '<div class="hi">Section retitled: ' + esc(s.title) + ' &rarr; ' + esc(s.newTitle) + '</div>';
    else if (s.kind === 'content') h += '<div class="hd">' + esc(s.title) + '</div><div class="hi">' + renderDiff(s.diff) + '</div>';
    else if (s.kind === 'kv') h += '<div class="hi">' + esc(s.title) + ' &middot; ' + esc(s.k) + ': <del>' + esc(s.oldV) + '</del> &rarr; <ins>' + esc(s.newV) + '</ins></div>';
    else if (s.kind === 'table') h += '<div class="hi">' + esc(s.title) + ': ' + esc(s.summary) + '</div>';
  });
  d.losses.forEach(function (s) {
    if (s.kind === 'loss') h += '<div class="hd">Losses &mdash; ' + esc(s.group) + ' ' + esc(s.year) + '</div><div class="hi">' + renderDiff(s.diff) + '</div>';
    else if (s.kind === 'group') h += '<div class="hi">Losses &mdash; ' + esc(s.group) + ': ' + esc(s.note) + '</div>';
  });
  if (d.rerate.length) {
    h += '<div class="hd">Re-rate</div>' + d.rerate.map(function (x) {
      return '<div class="hi">' + esc(x.field) + ': <del>' + esc(x.oldV) + '</del> &rarr; <ins>' + esc(x.newV) + '</ins></div>';
    }).join('');
  }
  if (!d.header.length && !d.sections.length && !d.rerate.length && !d.losses.length)
    h += '<div class="hi note">No changes between these two snapshots.</div>';
  return h;
}

async function showDiff(oldId, newId) {
  const pair = await Promise.all([historyGet(oldId), historyGet(newId)]);
  const box = dlg.querySelector('#histDiff');
  if (!pair[0] || !pair[1]) { box.innerHTML = '<p class="note">Snapshot not found.</p>'; return; }
  let oldWs, newWs;
  try { oldWs = JSON.parse(pair[0]); newWs = JSON.parse(pair[1]); }
  catch (e) { box.innerHTML = '<p class="note">Snapshot could not be parsed.</p>'; return; }
  box.innerHTML = renderDiffHtml(diffWorksheets(oldWs, newWs));
}

async function refresh() {
  const list = await historyList(state.S.id);
  const box = dlg.querySelector('#histList');
  let parentRow = '';
  // Renewal pairing: with a link set, offer a diff against the parent
  // account's latest snapshot — the "vs last year" lens.
  if (state.S.renewal_of) {
    try {
      const psnaps = await historyList(state.S.renewal_of);
      if (psnaps.length) {
        const raw = await historyGet(psnaps[0].id);
        const pws = raw ? JSON.parse(raw) : null;
        if (pws) {
          parentRow = '<div class="histrow"><span class="hlabel">Renewal of <b>' + esc(wsName(pws)) +
            '</b> — latest snapshot ' + fmtDate(psnaps[0].created) + '</span>' +
            '<button class="btn small" data-hren="1">Diff vs last year</button></div>';
        }
      } else {
        parentRow = '<div class="histrow"><span class="hlabel note">Linked to a renewal parent, but it has no snapshots yet.</span></div>';
      }
    } catch (e) { /* pairing is best-effort */ }
  }
  box.innerHTML = parentRow + (list.length ? list.map(function (e, i) {
    return '<div class="histrow"><span class="hdate">' + fmtDate(e.created) + '</span>' +
      '<span class="hlabel">' + (e.label ? esc(e.label) : 'automatic') + '</span>' +
      (i < list.length - 1
        ? '<button class="btn small" data-hdiff="' + e.id + '" data-hprev="' + list[i + 1].id + '">Diff vs previous</button>'
        : '<span class="hlabel">oldest</span>') +
      '<button class="btn small ghost" data-hcopy="' + e.id + '">Open as copy</button></div>';
  }).join('') : '<p class="note">No snapshots yet. Snapshots are saved automatically as you work (about every 15 minutes), or use Checkpoint now.</p>');
  return list;
}

function ensureDlg() {
  if (dlg) return dlg;
  dlg = document.createElement('dialog');
  dlg.id = 'dlgHistory';
  dlg.innerHTML =
    '<div class="dlg-h"><span>Worksheet history</span><button class="btn ghost" data-close>Close</button></div>' +
    '<div class="dlg-b dlg-scroll">' +
    '<div class="inline mb-2"><input class="cell txt" id="histLabel" placeholder="Checkpoint label (optional)" style="width:16em"><button class="btn" id="btnCheckpoint">Checkpoint now</button></div>' +
    '<div id="histList"></div><div id="histDiff" class="histdiff"></div></div>';
  document.body.appendChild(dlg);
  dlg.querySelector('[data-close]').addEventListener('click', function () { closeDlg(dlg); });
  dlg.querySelector('#btnCheckpoint').addEventListener('click', async function () {
    const label = dlg.querySelector('#histLabel').value.trim() || 'checkpoint';
    await historyCheckpoint(state.S.id, label);
    dlg.querySelector('#histLabel').value = '';
    await refresh();
    toast('Checkpoint saved');
  });
  dlg.addEventListener('click', async function (e) {
    const d1 = e.target.closest('[data-hdiff]');
    if (d1) { showDiff(+d1.dataset.hprev, +d1.dataset.hdiff); return; }
    if (e.target.closest('[data-hren]')) {
      const pid = state.S.renewal_of;
      if (!pid) return;
      const psnaps = await historyList(pid);
      if (!psnaps.length) { toast('Renewal parent has no snapshots yet'); return; }
      const raw = await historyGet(psnaps[0].id);
      let pws;
      try { pws = JSON.parse(raw); } catch (e2) { toast('Parent snapshot could not be parsed'); return; }
      dlg.querySelector('#histDiff').innerHTML = renderDiffHtml(diffWorksheets(pws, state.S));
      return;
    }
    const c = e.target.closest('[data-hcopy]');
    if (c) {
      const raw = await historyGet(+c.dataset.hcopy);
      if (!raw) return;
      let ws;
      try { ws = migrate(JSON.parse(raw)); } catch (e2) { toast('Snapshot could not be parsed'); return; }
      ws.id = uid();
      ws.created = Date.now();
      ws.updated = Date.now();
      // Snapshot the worksheet being replaced so the pre-copy state is
      // recoverable via Cmd+Z (open-as-copy is a structural edit).
      snapshot();
      state.S = ws;
      await saveNow();
      render();
      updateBrand();
      closeDlg(dlg);
      toast('Opened snapshot as a new worksheet');
    }
  });
  return dlg;
}

export async function openHistory() {
  ensureDlg();
  await refresh();
  dlg.querySelector('#histDiff').innerHTML = '';
  if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
}
