// Spreadsheet formulas in table cells, Excel-style: a cell whose content
// starts with "=" holds a formula; the cell DISPLAYS the computed result and
// shows the formula again while it is focused (edit mode). State always keeps
// the raw formula string, so undo/history/storage are unaffected.
//
// Scope (deliberately basic, same-table only):
//   - operators: + - * / and parentheses, unary minus
//   - refs: A1 .. AZ99 (the same letters views/table.js paints in the gutters)
//   - ranges: A1:B3, legal only as function arguments
//   - functions: SUM AVERAGE MIN MAX COUNT ROUND ABS (case-insensitive)
//   - blanks count as 0 in arithmetic and are skipped by aggregations;
//     text in arithmetic is #VALUE!
//   - errors render as Excel-style tokens: #REF! #DIV/0! #VALUE! #NAME?
//     #CYCLE! (circular reference) #ERROR! (syntax)

import { state } from '../core/state.js';
import { num } from '../core/utils.js';

var ERR = {
  REF: '#REF!', DIV: '#DIV/0!', VALUE: '#VALUE!',
  NAME: '#NAME?', CYCLE: '#CYCLE!', SYNTAX: '#ERROR!'
};

function err(token) { var e = new Error(token); e.rsToken = token; throw e; }

export function isFormula(raw) {
  return typeof raw === 'string' && raw.charAt(0) === '=';
}

/* ---------- references ---------- */

// Column letters -> index, mirroring views/table.js colLetter():
// A-Z = 0-25, AA-AZ = 26-51. (Beyond 51 columns the gutters paint numbers,
// so letter refs stop there by design.)
function colIdx(letters) {
  if (letters.length === 1) return letters.charCodeAt(0) - 65;
  return 26 + (letters.charCodeAt(0) - 65) * 26 + (letters.charCodeAt(1) - 65);
}

/* ---------- tokenizer ---------- */

function tokenize(src) {
  var toks = [], i = 0, n = src.length;
  while (i < n) {
    var c = src.charAt(i);
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      var j = i;
      while (j < n && /[0-9.]/.test(src.charAt(j))) j++;
      var txt = src.slice(i, j);
      if ((txt.match(/\./g) || []).length > 1) err(ERR.SYNTAX);
      toks.push({ t: 'num', v: parseFloat(txt) });
      i = j; continue;
    }
    if (/[A-Za-z]/.test(c)) {
      var k = i;
      while (k < n && /[A-Za-z]/.test(src.charAt(k))) k++;
      var letters = src.slice(i, k);
      var d = k;
      while (d < n && /[0-9]/.test(src.charAt(d))) d++;
      var digits = src.slice(k, d);
      i = d;
      if (src.charAt(k) === '(') { toks.push({ t: 'fn', v: letters.toUpperCase() }); continue; }
      if (digits && /^[A-Z]{1,2}$/i.test(letters)) {
        toks.push({ t: 'ref', r: parseInt(digits, 10) - 1, c: colIdx(letters.toUpperCase()) });
        continue;
      }
      err(digits ? ERR.REF : ERR.NAME);   // ABC1 is a bad ref; a bare word is an unknown name
    }
    if ('+-*/():,'.indexOf(c) >= 0) { toks.push({ t: c }); i++; continue; }
    err(ERR.SYNTAX);
  }
  return toks;
}

/* ---------- parser (recursive descent) ---------- */

function parse(src) {
  var toks = tokenize(src), p = 0;
  function peek() { return toks[p]; }
  function eat(t) { if (!toks[p] || toks[p].t !== t) err(ERR.SYNTAX); return toks[p++]; }

  function expr() {
    var v = term();
    while (peek() && (peek().t === '+' || peek().t === '-')) {
      var op = toks[p++].t;
      v = { t: 'bin', op: op, a: v, b: term() };
    }
    return v;
  }
  function term() {
    var v = unary();
    while (peek() && (peek().t === '*' || peek().t === '/')) {
      var op = toks[p++].t;
      v = { t: 'bin', op: op, a: v, b: unary() };
    }
    return v;
  }
  function unary() {
    if (peek() && (peek().t === '-' || peek().t === '+')) {
      var op = toks[p++].t;
      return { t: 'un', op: op, a: unary() };
    }
    return primary();
  }
  function primary() {
    var tk = peek();
    if (!tk) err(ERR.SYNTAX);
    if (tk.t === 'num') { p++; return { t: 'num', v: tk.v }; }
    if (tk.t === 'ref') { p++; return { t: 'ref', r: tk.r, c: tk.c }; }
    if (tk.t === '(') { p++; var v = expr(); eat(')'); return v; }
    if (tk.t === 'fn') {
      p++; eat('(');
      var args = [];
      if (peek() && peek().t !== ')') {
        args.push(arg());
        while (peek() && peek().t === ',') { p++; args.push(arg()); }
      }
      eat(')');
      return { t: 'fn', name: tk.v, args: args };
    }
    err(ERR.SYNTAX);
  }
  // Function arguments may be ranges (A1:B3); anywhere else a colon is a syntax error.
  function arg() {
    if (peek() && peek().t === 'ref' && toks[p + 1] && toks[p + 1].t === ':') {
      var a = toks[p]; p += 2;
      if (!peek() || peek().t !== 'ref') err(ERR.SYNTAX);
      var b = toks[p++];
      return { t: 'range', a: a, b: b };
    }
    return expr();
  }

  var ast = expr();
  if (p !== toks.length) err(ERR.SYNTAX);
  return ast;
}

/* ---------- evaluator ---------- */

// Cell values are tagged so aggregations can skip text/blanks while plain
// arithmetic treats blanks as 0 and text as #VALUE!.
function cellVal(tbl, r, c, stack) {
  if (r < 0 || r >= tbl.rows.length || c < 0 || c >= tbl.cols.length) err(ERR.REF);
  var row = tbl.rows[r];
  var col = tbl.cols[c];
  var raw = row.cells[col.id];
  if (isFormula(raw)) {
    var key = r + ',' + c;
    if (stack.set[key]) err(ERR.CYCLE);
    stack.set[key] = 1;
    try { return { k: 'n', v: evalNode(parse(raw.slice(1)), tbl, stack) }; }
    finally { delete stack.set[key]; }
  }
  if (raw == null || String(raw).trim() === '') return { k: 'b' };
  var n = num(raw);
  return n == null ? { k: 't', s: String(raw) } : { k: 'n', v: n };
}

function toNum(x) {
  if (typeof x === 'number') return x;   // sub-expression results are already numbers
  if (x.k === 'n') return x.v;
  if (x.k === 'b') return 0;
  err(ERR.VALUE);
}

function evalNode(node, tbl, stack) {
  if (node.t === 'num') return node.v;
  if (node.t === 'ref') return toNum(cellVal(tbl, node.r, node.c, stack));
  if (node.t === 'un') {
    var v = toNum(evalNode(node.a, tbl, stack));
    return node.op === '-' ? -v : v;
  }
  if (node.t === 'bin') {
    var a = toNum(evalNode(node.a, tbl, stack));
    var b = toNum(evalNode(node.b, tbl, stack));
    if (node.op === '+') return a + b;
    if (node.op === '-') return a - b;
    if (node.op === '*') return a * b;
    if (b === 0) err(ERR.DIV);
    return a / b;
  }
  if (node.t === 'range') {
    if (!stack.depth) err(ERR.VALUE);   // a range outside a function is meaningless
    var out = [];
    var r0 = Math.min(node.a.r, node.b.r), r1 = Math.max(node.a.r, node.b.r);
    var c0 = Math.min(node.a.c, node.b.c), c1 = Math.max(node.a.c, node.b.c);
    for (var r = r0; r <= r1; r++) {
      for (var c = c0; c <= c1; c++) out.push(cellVal(tbl, r, c, stack));
    }
    return out;
  }
  if (node.t === 'fn') {
    stack.depth++;
    var vals = node.args.map(function (a) { return evalNode(a, tbl, stack); });
    stack.depth--;
    return callFn(node.name, vals);
  }
  err(ERR.SYNTAX);
}

function scalar(a) {
  if (Array.isArray(a)) err(ERR.VALUE);   // ROUND/ABS take numbers, not ranges
  return a;
}

function numsOf(vals) {
  var out = [];
  vals.forEach(function (a) {
    if (Array.isArray(a)) a.forEach(function (x) { if (x.k === 'n') out.push(x.v); });
    else if (typeof a === 'number') out.push(a);   // scalar expr arg
  });
  return out;
}

function callFn(name, args) {
  var ns = numsOf(args);
  if (name === 'SUM') return ns.reduce(function (a, b) { return a + b; }, 0);
  if (name === 'COUNT') return ns.length;
  if (name === 'MIN') return ns.length ? Math.min.apply(null, ns) : 0;
  if (name === 'MAX') return ns.length ? Math.max.apply(null, ns) : 0;
  if (name === 'AVERAGE') {
    if (!ns.length) err(ERR.DIV);
    return ns.reduce(function (a, b) { return a + b; }, 0) / ns.length;
  }
  if (name === 'ABS') return Math.abs(scalar(args[0]));
  if (name === 'ROUND') {
    var v = scalar(args[0]);
    var d = args.length > 1 ? scalar(args[1]) : 0;
    var f = Math.pow(10, d);
    return Math.round(v * f) / f;
  }
  err(ERR.NAME);
}

/* ---------- display ---------- */

// Number formatting: integers plain, otherwise 10 significant digits with
// trailing zeros dropped (Excel-like; no locale separators so TSV round-trips).
function fmtVal(v) {
  if (v == null || !isFinite(v)) return '';
  if (Number.isInteger(v)) return String(v);
  return String(parseFloat(v.toPrecision(10)));
}

export function rawCell(tbl, ri, ci) {
  if (!tbl || !tbl.rows[ri] || !tbl.cols[ci]) return '';
  return tbl.rows[ri].cells[tbl.cols[ci].id] || '';
}

// Raw state string for a '...rows.N.cells.ID' path ('' when unresolvable).
export function rawAtCellPath(cellPath) {
  var m = /\.rows\.(\d+)\.cells\.(.+)$/.exec(cellPath || '');
  if (!m) return '';
  var tbl = getTable(tablePathFromCell(cellPath));
  if (!tbl || !tbl.rows[+m[1]]) return '';
  return tbl.rows[+m[1]].cells[m[2]] || '';
}

// What a cell shows: the computed result for formulas, the raw string otherwise.
export function cellDisplay(tbl, ri, ci) {
  var raw = rawCell(tbl, ri, ci);
  if (!isFormula(raw)) return raw;
  try { return fmtVal(evalNode(parse(raw.slice(1)), tbl, { depth: 0, set: {} })); }
  catch (e) { return e.rsToken || ERR.SYNTAX; }
}

/* ---------- live refresh + state lookup ---------- */

export function getTable(tblPath) {
  if (!tblPath || !state.S) return null;
  return tblPath.split('.').reduce(function (o, k) { return o == null ? o : o[k]; }, state.S);
}

// 'sheets.pricing.rows.2.cells.abc' -> 'sheets.pricing'
export function tablePathFromCell(cellPath) {
  var m = /^(.*)\.rows\.\d+\.cells\.[^.]+$/.exec(cellPath || '');
  return m ? m[1] : null;
}

// Recompute every formula cell of one table in the DOM after an edit.
// The focused cell is skipped: while editing it shows its formula text.
export function refreshTable(tblPath) {
  var tbl = getTable(tblPath);
  if (!tbl) return;
  var host = document.querySelector('table.grid[data-tbl="' + tblPath + '"]');
  if (!host) return;
  tbl.rows.forEach(function (r, ri) {
    tbl.cols.forEach(function (c, ci) {
      if (!isFormula(r.cells[c.id])) return;
      var td = host.querySelector('[data-cell="' + tblPath + '.rows.' + ri + '.cells.' + c.id + '"]');
      if (!td || td === document.activeElement) return;
      td.textContent = cellDisplay(tbl, ri, ci);
    });
  });
}

/* ---------- edit-mode swap (focus shows formula, blur shows result) ---------- */

export function wireFormulas() {
  function coordsOf(td) {
    var path = td.dataset && td.dataset.cell;
    var m = /\.rows\.(\d+)\.cells\.(.+)$/.exec(path || '');
    if (!m) return null;
    var tbl = getTable(tablePathFromCell(path));
    if (!tbl) return null;
    var ci = -1;
    for (var i = 0; i < tbl.cols.length; i++) if (tbl.cols[i].id === m[2]) { ci = i; break; }
    if (ci < 0) return null;
    return { tbl: tbl, ri: +m[1], ci: ci, raw: tbl.rows[+m[1]].cells[m[2]] };
  }

  document.addEventListener('focusin', function (e) {
    var td = e.target.closest && e.target.closest('td[data-cell]');
    if (!td) return;
    var co = coordsOf(td);
    if (!co || !isFormula(co.raw)) return;
    // "Fresh" edit session: nothing typed since focus yet. The first
    // Delete/Backspace on a fresh formula cell clears the cell (Excel
    // parity) instead of eating a character of the formula.
    td.dataset.freshEdit = '1';
    if (td.textContent !== co.raw) {
      td.textContent = co.raw;
      var rg = document.createRange();
      rg.selectNodeContents(td);
      rg.collapse(false);
      var s = getSelection();
      s.removeAllRanges();
      s.addRange(rg);
    }
  });

  // Any keystroke that reaches a cell ends the fresh-edit window.
  document.addEventListener('input', function (e) {
    var td = e.target.closest && e.target.closest('td[data-cell]');
    if (td && td.dataset) delete td.dataset.freshEdit;
  }, true);

  document.addEventListener('focusout', function (e) {
    var td = e.target.closest && e.target.closest('td[data-cell]');
    if (!td) return;
    var co = coordsOf(td);
    if (!co || !isFormula(co.raw)) return;
    td.textContent = cellDisplay(co.tbl, co.ri, co.ci);
  });
}
