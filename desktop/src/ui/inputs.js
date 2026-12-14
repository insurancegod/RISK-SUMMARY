// Global input handling: every edit funnels through here into state +
// debounced save. Also keyboard shortcuts, Enter-to-move-down navigation,
// Excel/CSV paste into tables, and rich-text paste sanitizing.

import { state, changed, saveNow, updateBrand } from '../core/state.js';
import { num, fmtMoneyInput, uid, selectAll } from '../core/utils.js';
import { sanitize } from '../core/sanitize.js';
import { doUndo, doRedo, snapshot } from '../core/undo.js';
import { setTab, TABS, render } from '../views/tabs.js';
import { recalc, renderRerate } from '../views/rerate.js';
import { refreshTable, tablePathFromCell } from '../views/formulas.js';
import { fmtCommand } from './formatbar.js';
import { openShortcuts } from './dialogs.js';
import * as memory from '../core/memory.js';
import { toast } from './toast.js';

// Route in-scope edits to Book Memory. Out-of-scope fields hide any
// open dropdown and never trigger suggestions (the binding scope rule).
function memoryFor(path, text, el) {
  const parts = path.split('.');
  if (parts[0] === 'header' && state.S.header[+parts[1]]) {
    memory.handleFieldInput('header', state.S.header[+parts[1]], text, el);
  } else if (parts[0] === 'sections' && state.S.sections[+parts[1]]) {
    memory.handleFieldInput('section', state.S.sections[+parts[1]], text, el);
  }
}

function setP(path, v) {
  const ks = path.split('.');
  let o = state.S;
  for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]];
  o[ks[ks.length - 1]] = v;
}
function getP(path) { return path.split('.').reduce(function (o, k) { return o == null ? o : o[k]; }, state.S); }

let wiredInputs = false;
export function wireInputEvents() {
  if (wiredInputs) return;   // guard against stacked listeners on re-init/HMR
  wiredInputs = true;
  document.addEventListener('input', function (e) {
    const t = e.target, d = t.dataset;
    if (d.rich) { setP(d.rich, t.innerHTML); changed(); memoryFor(d.rich, t.innerText, t); return; }
    if (d.txt) {
      setP(d.txt, t.innerText.replace(/\n$/, ''));
      changed();
      if (/^header/.test(d.txt)) { updateBrand(); memoryFor(d.txt, t.innerText, t); }
      return;
    }
    if (d.cell) { setP(d.cell, t.innerText.replace(/\n$/, '')); changed(); refreshTable(tablePathFromCell(d.cell)); return; }
    if (d.num) { setP(d.num, num(t.value)); changed(); recalc(); return; }
    if (d.val && t.tagName !== 'SELECT') { setP(d.val, t.value); changed(); recalc(); return; }
  });

  document.addEventListener('change', function (e) {
    const t = e.target, d = t.dataset;
    if (d.sel) { state.S.rerate[d.sel] = t.value; changed(); renderRerate(); return; }
    if (d.val && t.tagName === 'SELECT') { setP(d.val, t.value); changed(); recalc(); return; }
  });

  document.addEventListener('focusout', function (e) {
    const t = e.target;
    if (t.dataset && t.dataset.money) { const v = num(t.value); t.value = fmtMoneyInput(v); }
  });

  /* ---------- paste ---------- */

  // Word/Excel HTML table -> grid of strings (first table wins).
  function gridFromHtmlTable(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const table = doc.querySelector('table');
    if (!table) return null;
    const grid = [];
    Array.prototype.forEach.call(table.rows, function (tr) {
      const line = [];
      Array.prototype.forEach.call(tr.cells, function (td) {
        line.push((td.textContent || '').replace(/\s+/g, ' ').trim());
      });
      grid.push(line);
    });
    return grid.filter(function (l) { return l.length; });
  }

  // CSV (comma or semicolon, quoted fields with embedded separators) -> TSV.
  function csvToTsv(text) {
    const delim = (text.split('\n')[0].split(';').length > text.split('\n')[0].split(',').length) ? ';' : ',';
    const rows = [];
    let row = [], field = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else quoted = false;
        } else field += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === delim) { row.push(field); field = ''; }
      else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else if (ch !== '\r') field += ch;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows.map(function (r) { return r.join('\t'); }).join('\n');
  }

  // PDF/Word plain-text paste cleanup: re-join lines that were wrapped
  // mid-sentence (nothing ended the previous line, the next line isn't a
  // list item), de-hyphenate word splits, keep blank-line paragraphs.
  function unwrapProse(text) {
    const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      let line = lines[i];
      if (!out.length || line === '') { out.push(line); continue; }
      const prev = out[out.length - 1];
      const listStart = /^\s*([-•*·—–]|\d+[.)]|[a-z][.)])\s/.test(line);
      const prevEnds = /[.!?:…"”]$/.test(prev);
      const hyphen = /-$/.test(prev) && /^[a-z]/.test(line);
      if (prev !== '' && !prevEnds && !listStart) {
        out[out.length - 1] = hyphen ? prev.replace(/-$/, '') + line : prev + ' ' + line;
      } else out.push(line);
    }
    return out.join('\n');
  }

  function pasteIntoTable(cell, payload) {
    const m = /^(.*\.rows)\.(\d+)\.cells\.(.*)$/.exec(cell.dataset.cell);
    if (!m) return;
    const rows = getP(m[1]);
    const startRow = +m[2], colId = m[3];
    const grid = Array.isArray(payload) ? payload
      : payload.replace(/^\n|\n$/g, '').split('\n').map(function (line) { return line.split('\t'); });
    const curRow = rows[startRow];
    if (!curRow) return;
    // Column order must follow the VISIBLE cols array, not the cells-object
    // key order (they diverge once columns are reordered).
    const tbl = getP(m[1].replace(/\.rows$/, ''));
    const colIds = tbl && tbl.cols ? tbl.cols.map(function (c) { return c.id; })
      : Object.keys(curRow.cells);
    const ci = colIds.indexOf(colId);
    if (ci < 0) return;
    // Snapshot before mutating so Cmd+Z can undo a table paste.
    snapshot();
    grid.forEach(function (line, dr) {
      line.forEach(function (val, dc) {
        let r = rows[startRow + dr];
        if (!r) {
          const o = { id: uid(), cells: {} };
          colIds.forEach(function (id) { o.cells[id] = ''; });
          rows.push(o);
          r = rows[rows.length - 1];
        }
        const id = colIds[ci + dc];
        if (id != null) r.cells[id] = val;
      });
    });
    changed();
    render();
    const endRow = startRow + grid.length - 1;
    const endCol = Math.min(ci + (grid[0] ? grid[0].length : 1) - 1, colIds.length - 1);
    const lastId = colIds[endCol];
    const el = document.querySelector('[data-cell="' + m[1] + '.' + endRow + '.cells.' + lastId + '"]');
    if (el) el.focus();
  }

  document.addEventListener('paste', function (e) {
    const cd = e.clipboardData;
    if (!cd) return;
    const t = e.target;
    if (t && t.dataset && t.dataset.cell != null) {
      // Excel TSV first; then Word/HTML tables; then CSV (commas/semicolons).
      const html = cd.getData('text/html');
      if (html && /<t[dh][\s>]/i.test(html)) {
        const grid = gridFromHtmlTable(html);
        if (grid && grid.length) { e.preventDefault(); pasteIntoTable(t, grid); return; }
      }
      const tx = cd.getData('text/plain');
      if (tx && tx.indexOf('\t') >= 0) {          // Excel TSV
        e.preventDefault();
        pasteIntoTable(t, tx);
        return;
      }
      if (tx && /[,;]/.test(tx)) {                // CSV (newlines = row breaks)
        e.preventDefault();
        pasteIntoTable(t, csvToTsv(tx));
        return;
      }
      if (tx && tx.indexOf('\n') >= 0) {          // multi-line single column
        e.preventDefault();
        pasteIntoTable(t, tx);
        return;
      }
    }
    const rt = t.closest && t.closest('[data-rich]');
    if (!rt) return;
    const h = cd.getData('text/html'), txt = cd.getData('text/plain');
    e.preventDefault();
    if (h) { document.execCommand('insertHTML', false, sanitize(h)); }
    else { document.execCommand('insertText', false, unwrapProse(txt)); }
  });

  /* ---------- Enter moves down ---------- */

  function addRowAndFocus(cellPath) {
    const m = /^(.*\.rows)\.(\d+)\.cells\.(.*)$/.exec(cellPath);
    if (!m) return false;
    const rows = getP(m[1]);
    if (!rows || !rows.length) return false;
    const colIds = Object.keys(rows[0].cells);
    // Snapshot before mutating so Cmd+Z can undo an Enter-added row.
    snapshot();
    const o = { id: uid(), cells: {} };
    colIds.forEach(function (id) { o.cells[id] = ''; });
    rows.push(o);
    changed();
    render();
    const newIdx = rows.length - 1;
    const newPath = m[1] + '.' + newIdx + '.cells.' + m[3];
    const el = document.querySelector('[data-cell="' + newPath + '"]');
    if (el) { el.focus(); selectAll(el); }
    return true;
  }

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || e.shiftKey) return;
    const t = e.target;
    if (t && t.dataset && t.dataset.cell != null) {
      e.preventDefault();
      const tr = t.parentNode;
      const rows = Array.prototype.slice.call(tr.parentNode.children);
      const ri = rows.indexOf(tr);
      // Same child index in the next row = same column (the row gutter is
      // index 0 of every row, so columns stay aligned).
      const ci = Array.prototype.slice.call(tr.children).indexOf(t);
      const next = rows[ri + 1] && rows[ri + 1].children[ci];
      if (next && next.dataset.cell != null) { next.focus(); selectAll(next); }
      else addRowAndFocus(t.dataset.cell);
    } else if (t && t.dataset && t.dataset.txt && t.closest('.kv')) {
      e.preventDefault();
      const kv = t.closest('.kv');
      const fields = Array.prototype.slice.call(kv.querySelectorAll('[data-txt]'));
      const idx = fields.indexOf(t);
      const nf = fields[idx + 1];
      if (nf) { nf.focus(); selectAll(nf); }
    }
  });

  // Book Memory keyboard: Tab inserts the top suggestion, Esc dismisses.
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Tab' && memory.hasSuggestions()) {
      const t = e.target;
      if (t && (t.dataset.txt || t.dataset.rich)) { e.preventDefault(); memory.acceptTop(); }
    } else if (e.key === 'Escape' && memory.hasSuggestions()) {
      memory.hideSuggestions();
    }
  });
}

// Move the section containing the focused element up/down (Cmd+Shift+↑/↓).
function moveFocusedSection(dir) {
  const ae = document.activeElement;
  const card = ae && ae.closest && ae.closest('.card[data-sec]');
  const secId = card ? card.dataset.sec : null;
  if (!secId || secId === 'acct') { toast('Click into the section you want to move'); return; }
  const idx = state.S.sections.findIndex(function (s) { return s.id === secId; });
  const to = idx + dir;
  if (idx < 0 || to < 0 || to >= state.S.sections.length) return;
  snapshot();
  const s = state.S.sections.splice(idx, 1)[0];
  state.S.sections.splice(to, 0, s);
  changed();
  render();
}

// Insert an empty row under the focused table row (Cmd+Shift+A).
function addRowAtFocused() {
  const ae = document.activeElement;
  const cell = ae && ae.dataset && ae.dataset.cell;
  if (!cell) { toast('Click into a table first'); return; }
  const m = /^(.*\.rows)\.(\d+)\.cells\.(.*)$/.exec(cell);
  if (!m) return;
  const rows = getP(m[1]);
  const cur = rows[+m[2]];
  if (!cur) return;
  // Snapshot before mutating so Cmd+Z can undo an added row.
  snapshot();
  const o = { id: uid(), cells: {} };
  Object.keys(cur.cells).forEach(function (id) { o.cells[id] = ''; });
  rows.splice(+m[2] + 1, 0, o);
  changed();
  render();
  const el = document.querySelector('[data-cell="' + m[1] + '.' + (+m[2] + 1) + '.cells.' + m[3] + '"]');
  if (el) el.focus();
}

let wiredShortcuts = false;
export function wireShortcuts() {
  if (wiredShortcuts) return;   // guard against stacked listeners on re-init/HMR
  wiredShortcuts = true;
  document.addEventListener('keydown', function (e) {
    const mod = e.metaKey || e.ctrlKey;
    if (!mod) return;
    const k = (e.key || '').toLowerCase();
    const ae = document.activeElement;
    const ed = ae && (ae.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || ''));
    const n = parseInt(k, 10);

    // Shortcut sheet
    if (k === '/') { e.preventDefault(); openShortcuts(); return; }

    // Formatting shortcuts (route through the format bar's command path).
    // Inside an editable, the browser's native Cmd+B/I/U already applies —
    // don't double-apply; elsewhere route through fmtCommand.
    if (e.shiftKey) {
      if (k === 'l') { e.preventDefault(); fmtCommand('insertUnorderedList'); return; }
      if (k === 'o') { e.preventDefault(); fmtCommand('insertOrderedList'); return; }
      if (k === 'h') { e.preventDefault(); fmtCommand('hilite'); return; }
      if (k === 'x') { e.preventDefault(); fmtCommand('strikeThrough'); return; }
      if (k === 'k') { e.preventDefault(); fmtCommand('removeFormat'); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); moveFocusedSection(-1); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); moveFocusedSection(1); return; }
      if (k === 'a') { e.preventDefault(); addRowAtFocused(); return; }
      // unhandled shift combo (e.g. Cmd+Shift+Z redo) — fall through
    }
    if (!ed && (k === 'b' || k === 'i' || k === 'u')) {
      e.preventDefault();
      fmtCommand({ b: 'bold', i: 'italic', u: 'underline' }[k]);
      return;
    }

    if (n >= 1 && n <= TABS.length) {
      e.preventDefault();
      setTab(TABS[n - 1][0]);
      window.scrollTo(0, 0);
      return;
    }
    if (k === 'z' && !e.shiftKey && !ed) { e.preventDefault(); doUndo(); }
    else if ((k === 'z' && e.shiftKey || k === 'y') && !ed) { e.preventDefault(); doRedo(); }
    else if (k === 's') { e.preventDefault(); saveNow().then(function () { toast('Saved'); }); }
  });
}
