// Spreadsheet-style table selection: click cells (drag for a range), click
// row numbers for a whole row, click column letters for a whole column.
// A floating toolbar offers Copy / move row / move column / clear, and
// Cmd+C copies the selection as TSV (Excel) + HTML (Word) so it lands
// correctly outside the app. Alt+↑/↓ and Alt+←/→ move a selected single
// row/column; Esc clears. Selection is ephemeral UI state — never part of
// the worksheet JSON.

import { state, changed } from '../core/state.js';
import { snapshot } from '../core/undo.js';
import { $, $$, esc } from '../core/utils.js';
import { render } from '../views/tabs.js';
import { colLetter } from '../views/table.js';
import { cellDisplay, refreshTable, isFormula, rawAtCellPath } from '../views/formulas.js';

let sel = null;        // { path, r0, c0, r1, c1 }
let anchor = null;     // { r, c } for shift/drag extension
let dragging = false;

function getP(path) {
  return path.split('.').reduce(function (o, k) { return o == null ? o : o[k]; }, state.S);
}

// Accepts both the sheet path ('sheets.pricing') and a section table path
// ('sections.3.table' — what data-cell attributes reduce to).
function tableFor(path) {
  if (!path) return null;
  if (/\.table$/.test(path) || path.indexOf('sheets.') === 0) return getP(path);
  if (path.indexOf('sections.') === 0) return getP(path + '.table');
  return null;
}

/* ---------- selection painting ---------- */

function clearMarks() {
  $$('.selx').forEach(function (e) { e.classList.remove('selx'); });
}

function inRange(r, c) {
  return r >= Math.min(sel.r0, sel.r1) && r <= Math.max(sel.r0, sel.r1) &&
         c >= Math.min(sel.c0, sel.c1) && c <= Math.max(sel.c0, sel.c1);
}

function coordsOfCell(td) {
  var m = /\.rows\.(\d+)\.cells\.(.+)$/.exec(td.dataset.cell || '');
  if (!m) return null;
  var t = tableFor(td.dataset.cell.replace(m[0], ''));
  if (!t) return null;
  var ci = -1;
  for (var i = 0; i < t.cols.length; i++) if (t.cols[i].id === m[2]) { ci = i; break; }
  if (ci < 0) return null;
  return { r: +m[1], c: ci, td: td };
}

function paint() {
  clearMarks();
  var bar = $('#seltbar');
  if (!sel) { if (bar) bar.classList.add('hide'); return; }
  var t = tableFor(sel.path);
  if (!t) { sel = null; if (bar) bar.classList.add('hide'); return; }

  $$('table.grid[data-tbl="' + sel.path + '"] td[data-cell]').forEach(function (td) {
    var co = coordsOfCell(td);
    if (co && inRange(co.r, co.c)) {
      td.classList.add('selx');
      var gut = td.parentNode.querySelector('td.gut[data-gut]');
      if (gut) gut.classList.add('selx');
    }
  });
  var tbl = document.querySelector('table.grid[data-tbl="' + sel.path + '"]');
  if (tbl) {
    $$('th.colh', tbl).forEach(function (th) {
      var ci = +th.dataset.hcol;
      if (ci >= Math.min(sel.c0, sel.c1) && ci <= Math.max(sel.c0, sel.c1)) th.classList.add('selx');
    });
  }

  var r0 = Math.min(sel.r0, sel.r1), r1 = Math.max(sel.r0, sel.r1);
  var c0 = Math.min(sel.c0, sel.c1), c1 = Math.max(sel.c0, sel.c1);
  var oneRow = r0 === r1 && c0 === 0 && c1 === t.cols.length - 1;
  var oneCol = c0 === c1 && r0 === 0 && r1 === t.rows.length - 1;
  var allRows = r0 === 0 && r1 === t.rows.length - 1;
  var oneCell = r0 === r1 && c0 === c1;
  var label = oneCell ? 'Cell R' + (r0 + 1) + ' · ' + colLetter(c0)
    : oneRow ? 'Row ' + (r0 + 1)
    : allRows ? 'Column ' + colLetter(c0) + (c1 > c0 ? '–' + colLetter(c1) : '')
    : 'R' + (r0 + 1) + '–' + (r1 + 1) + ' · ' + colLetter(c0) + '–' + colLetter(c1);
  if (bar) {
    bar.classList.remove('hide');
    bar.querySelector('#selLabel').textContent = label + ' · ' +
      ((r1 - r0 + 1) * (c1 - c0 + 1)) + ' cell' + ((r1 - r0 + 1) * (c1 - c0 + 1) === 1 ? '' : 's');
    bar.querySelector('[data-sact="rowUp"]').disabled = !oneRow;
    bar.querySelector('[data-sact="rowDown"]').disabled = !oneRow;
    bar.querySelector('[data-sact="colLeft"]').disabled = !oneCol;
    bar.querySelector('[data-sact="colRight"]').disabled = !oneCol;
  }
}

function setSel(path, r, c, extend) {
  var t = tableFor(path);
  if (!t) return;
  if (extend && anchor && anchor.path === path) {
    sel = { path: path, r0: anchor.r, c0: anchor.c, r1: r, c1: c };
  } else {
    sel = { path: path, r: r, c: c, r0: r, c0: c, r1: r, c1: c };
    anchor = { path: path, r: r, c: c };
  }
  paint();
}

/* ---------- clipboard ---------- */

function selRange() {
  var t = tableFor(sel.path);
  return {
    t: t,
    r0: Math.min(sel.r0, sel.r1), r1: Math.max(sel.r0, sel.r1),
    c0: Math.min(sel.c0, sel.c1), c1: Math.max(sel.c0, sel.c1)
  };
}

function selectionTSV() {
  var g = selRange();
  var out = [];
  for (var r = g.r0; r <= g.r1; r++) {
    var line = [];
    for (var c = g.c0; c <= g.c1; c++) {
      // Clipboard carries computed values, not formulas (Excel parity).
      line.push(g.t.cols[c] && g.t.rows[r] ? String(cellDisplay(g.t, r, c)) : '');
    }
    out.push(line.join('\t'));
  }
  return out.join('\n');
}

function selectionHTML() {
  var g = selRange();
  var h = '<table>';
  for (var r = g.r0; r <= g.r1; r++) {
    h += '<tr>';
    for (var c = g.c0; c <= g.c1; c++) {
      var v = g.t.cols[c] && g.t.rows[r] ? String(cellDisplay(g.t, r, c)) : '';
      h += '<td>' + esc(v) + '</td>';
    }
    h += '</tr>';
  }
  return h + '</table>';
}

export function copySelection() {
  if (!sel) return false;
  // Headless/programmatic path (tests, toolbar): write via the async API.
  if (navigator.clipboard && navigator.clipboard.write) {
    try {
      navigator.clipboard.writeText(selectionTSV()).catch(function () { });
    } catch (e) { /* fall through */ }
  }
  return true;
}

function onCopy(e) {
  if (!sel || !e.clipboardData) return;
  e.preventDefault();
  e.clipboardData.setData('text/plain', selectionTSV());
  e.clipboardData.setData('text/html', selectionHTML());
}

/* ---------- moving rows / columns ---------- */

function moveRow(dir) {
  if (!sel) return;
  var g = selRange();
  var t = g.t;
  if (g.r0 !== g.r1 || t.rows.length < 2) return;
  var to = g.r0 + dir;
  if (to < 0 || to >= t.rows.length) return;
  snapshot();
  var row = t.rows.splice(g.r0, 1)[0];
  t.rows.splice(to, 0, row);
  changed();
  render();
  paint();
}

function moveCol(dir) {
  if (!sel) return;
  var g = selRange();
  var t = g.t;
  if (g.c0 !== g.c1 || t.cols.length < 2) return;
  var to = g.c0 + dir;
  if (to < 0 || to >= t.cols.length) return;
  snapshot();
  var col = t.cols.splice(g.c0, 1)[0];
  t.cols.splice(to, 0, col);
  changed();
  render();
  paint();
}

function clearSel() {
  sel = null;
  anchor = null;
  dragging = false;
  paint();
}

// Clear the contents of the selected cells (Excel's Clear semantics). Used by
// the floating toolbar's Clear button and by Delete/Backspace. Undoable.
// DOM updates are in place — a full render() would detach nodes that a
// continued keystroke stream (or an in-progress edit) is still using.
function clearSelectionContents() {
  if (!sel) return;
  var g = selRange();
  var targets = [];
  for (var r = g.r0; r <= g.r1; r++) {
    for (var c = g.c0; c <= g.c1; c++) {
      if (g.t.rows[r] && g.t.cols[c]) targets.push({ r: r, c: c, row: g.t.rows[r], id: g.t.cols[c].id });
    }
  }
  if (!targets.length) return;
  snapshot();               // BEFORE mutating, or undo saves the cleared state
  targets.forEach(function (t2) { t2.row.cells[t2.id] = ''; });
  changed();
  targets.forEach(function (t2) {
    var td = document.querySelector('[data-cell="' + sel.path + '.rows.' + t2.r + '.cells.' + t2.id + '"]');
    if (td) td.textContent = cellDisplay(g.t, t2.r, t2.c);
  });
  refreshTable(sel.path);   // dependents elsewhere in the table
  // Leave edit mode: a focused cell would swallow the next Cmd+Z as a
  // native text undo instead of the app-level one.
  var afc = document.activeElement;
  if (afc && afc.isContentEditable && afc.closest && afc.closest('td[data-cell]')) afc.blur();
  paint();
}

/* ---------- wiring ---------- */

export function wireSelection() {
  var bar = document.createElement('div');
  bar.id = 'seltbar';
  bar.className = 'hide';
  bar.innerHTML =
    '<span id="selLabel"></span>' +
    '<button class="btn small" data-sact="copy" title="Copy as Excel/Word-friendly table">Copy</button>' +
    '<button class="btn small" data-sact="rowUp" title="Move selected row up (Alt+↑)">Row ↑</button>' +
    '<button class="btn small" data-sact="rowDown" title="Move selected row down (Alt+↓)">Row ↓</button>' +
    '<button class="btn small" data-sact="colLeft" title="Move selected column left (Alt+←)">Col ◀</button>' +
    '<button class="btn small" data-sact="colRight" title="Move selected column right (Alt+→)">Col ▶</button>' +
    '<button class="btn small ghost" data-sact="clear" title="Clear contents of the selected cells (Esc only deselects)">Clear</button>';
  document.body.appendChild(bar);

  bar.addEventListener('mousedown', function (e) { e.preventDefault(); });
  bar.addEventListener('click', function (e) {
    var b = e.target.closest('[data-sact]');
    if (!b || b.disabled) return;
    var a = b.dataset.sact;
    if (a === 'copy') copySelection();
    else if (a === 'rowUp') moveRow(-1);
    else if (a === 'rowDown') moveRow(1);
    else if (a === 'colLeft') moveCol(-1);
    else if (a === 'colRight') moveCol(1);
    else if (a === 'clear') clearSelectionContents();
  });

  document.addEventListener('mousedown', function (e) {
    var td = e.target.closest && e.target.closest('td.plain[data-cell]');
    var gut = e.target.closest && e.target.closest('td.gut[data-gut]');
    var colh = e.target.closest && e.target.closest('th.colh[data-hcol]');
    if (bar.contains(e.target)) return;

    if (gut) {
      e.preventDefault();
      // Clicking a gutter exits cell editing (Excel parity): without the
      // blur, focus stays in the focused cell and Delete/Backspace would
      // be read as in-cell editing instead of clearing the selection.
      var af = document.activeElement;
      if (af && af.isContentEditable) af.blur();
      var g = tableRefFrom(gut);
      if (!g) return;
      var ri = +gut.dataset.gut;
      if (e.shiftKey && anchor && anchor.path === g.path) {
        // shift+number extends the ROW range
        sel = { path: g.path, r0: Math.min(anchor.r, ri), c0: 0,
                r1: Math.max(anchor.r, ri), c1: g.t.cols.length - 1 };
      } else {
        setSel(g.path, ri, 0, false);
        setSel(g.path, ri, g.t.cols.length - 1, true);
      }
      paint();
      dragging = true;
      return;
    }
    if (colh) {
      e.preventDefault();
      var af2 = document.activeElement;
      if (af2 && af2.isContentEditable) af2.blur();
      var g2 = tableRefFrom(colh);
      if (!g2) return;
      var ci = +colh.dataset.hcol;
      if (e.shiftKey && anchor && anchor.path === g2.path) {
        // shift+letter extends the COLUMN range, full height
        sel = { path: g2.path, r0: 0, c0: Math.min(anchor.c, ci),
                r1: g2.t.rows.length - 1, c1: Math.max(anchor.c, ci) };
      } else {
        setSel(g2.path, 0, ci, false);
        setSel(g2.path, g2.t.rows.length - 1, ci, true);
      }
      paint();
      dragging = true;
      return;
    }
    if (td) {
      var co = coordsOfCell(td);
      if (!co) return;
      var path = td.dataset.cell.replace(/\.rows\.\d+\.cells\..*$/, '');
      setSel(path, co.r, co.c, e.shiftKey);
      dragging = true;
      return;
    }
    if (sel) clearSel();
  });

  document.addEventListener('mouseover', function (e) {
    if (!dragging || !sel) return;
    var td = e.target.closest && e.target.closest('td.plain[data-cell]');
    if (!td) return;
    var co = coordsOfCell(td);
    if (!co) return;
    var path = td.dataset.cell.replace(/\.rows\.\d+\.cells\..*$/, '');
    if (path !== sel.path) return;
    sel.r1 = co.r;
    sel.c1 = co.c;
    paint();
  });

  document.addEventListener('mouseup', function () { dragging = false; });

  document.addEventListener('copy', onCopy);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && sel && !dragging) { clearSel(); return; }
    // Delete/Backspace clears the contents of the selected cells (Excel
    // parity — this is how a formula cell or a stuck #ERROR token gets
    // removed without entering it). Only when focus is NOT inside an
    // editable: in-cell typing (and any keystroke stream into a focused
    // field) keeps its native character-deletion behavior.
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel && !dragging) {
      var ae = document.activeElement;
      var tag = (ae && ae.tagName) || '';
      var editable = !!(ae && (ae.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tag)));
      // A freshly focused formula cell (nothing typed yet) clears on the
      // first Delete/Backspace — that is how a wrong formula or a stuck
      // #ERROR token gets removed on keys where Delete is a fn-combo
      // (Mac's "delete" is Backspace). Any keystroke since focus, or a
      // non-formula cell, keeps native character deletion.
      var freshFormula = editable && ae.isContentEditable && ae.dataset &&
        ae.dataset.freshEdit === '1' && isFormula(rawAtCellPath(ae.dataset.cell || ''));
      if (editable && !freshFormula) return;
      e.preventDefault();
      clearSelectionContents();
      return;
    }
    if (!sel || !e.altKey) return;
    var d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (!d) return;
    e.preventDefault();
    if (d[0]) moveRow(d[0]); else moveCol(d[1]);
  });

  // Re-apply marks after any full re-render (render() rebuilds #main).
  // Debounced via rAF: rapid edits fire many childList mutations, and a full
  // repaint per mutation is wasteful — coalesce them into at most one per frame.
  var repaintQueued = false;
  new MutationObserver(function () {
    if (!sel || repaintQueued) return;
    repaintQueued = true;
    requestAnimationFrame(function () { repaintQueued = false; if (sel) paint(); });
  }).observe($('#main'), { childList: true });
}

function tableRefFrom(gutterEl) {
  var tbl = gutterEl.closest && gutterEl.closest('table.grid');
  if (!tbl) return null;
  var path = tbl.dataset.tbl;
  var t = tableFor(path);
  return t ? { path: path, t: t } : null;
}

// Test/compat surface.
export function selInfo() {
  if (!sel) return null;
  return { tsv: selectionTSV(), label: ($('#selLabel') || {}).textContent };
}
