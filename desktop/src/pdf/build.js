// Builds the fixed-layout HTML used by both PDF paths:
//  - make.js rasterizes it to images and assembles a jsPDF document
//  - print.js injects it for the browser's native "text PDF" print
// Ported 1:1 from the web version's pdf.js.

import { state } from '../core/state.js';
import { esc, money, pct } from '../core/utils.js';
import { calc } from '../core/calc.js';
import { cellDisplay } from '../views/formulas.js';
import { findById, pad2 } from '../core/utils.js';
import { wsName } from '../core/defaults.js';
import { SHEETS } from '../views/sheets.js';
import { TABS } from '../views/tabs.js';

var PW = 612, PH = 792, ML = 40, MR = 40, MT = 54, MB = 46, CSSW = 760;
var K = (PW - ML - MR) / CSSW, PAGEH = Math.floor((PH - MT - MB) / K);

function txt(html) { var d = document.createElement('div'); d.innerHTML = html || ''; return (d.textContent || '').replace(/\s+/g, ' ').trim(); }

function splitRich(html) {
  var d = document.createElement('div'); d.innerHTML = html || ''; var out = [], inl = [];
  function flush() {
    if (inl.length) {
      var p = document.createElement('p');
      inl.forEach(function (n) { p.appendChild(n); });
      if (p.textContent.trim() || p.querySelector('br')) out.push(p.outerHTML);
      inl = [];
    }
  }
  Array.prototype.slice.call(d.childNodes).forEach(function (n) {
    if (n.nodeType === 3 || (n.nodeType === 1 && /^(B|STRONG|I|EM|U|S|STRIKE|FONT|SPAN|SUB|SUP|MARK|BR|A)$/.test(n.tagName))) {
      inl.push(n);
      if (n.nodeType === 1 && n.tagName === 'BR' && inl.length > 1) { }
      return;
    }
    flush();
    if (n.nodeType !== 1) return;
    if (n.tagName === 'UL' || n.tagName === 'OL') {
      var st = parseInt(n.getAttribute('start') || '1', 10), k = 0;
      Array.prototype.slice.call(n.children).forEach(function (li) {
        out.push(n.tagName === 'OL' ? '<ol start="' + (st + k) + '">' + li.outerHTML + '</ol>' : '<ul>' + li.outerHTML + '</ul>');
        k++;
      });
      return;
    }
    if (n.tagName === 'DIV' && n.children.length && /^(P|DIV|UL|OL|H1|H2|H3|H4)$/.test(n.children[0].tagName)) {
      splitRich(n.innerHTML).forEach(function (x) { out.push(x); });
      return;
    }
    out.push(n.outerHTML);
  });
  flush();
  return out;
}

var tid = 0;
function blk(cls, inner, attrs) { return '<div class="blk ' + (cls || '') + '"' + (attrs || '') + '>' + inner + '</div>'; }
function colgroup(ws) { return '<colgroup>' + ws.map(function (w) { return '<col style="width:' + w + '%">'; }).join('') + '</colgroup>'; }

function tableBlocks(cols, rows, widths) { // cols: [html], rows: [[html]]
  var id = 't' + (tid++), cg = colgroup(widths);
  var h = blk('tb', "<table class='pt'>" + cg + '<tr>' + cols.map(function (c) { return '<th>' + c + '</th>'; }).join('') + '</tr></table>', ' data-th="' + id + '"');
  rows.forEach(function (r) {
    h += blk('tb', "<table class='pt row'>" + cg + '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr></table>', ' data-t="' + id + '"');
  });
  return h;
}

function secTitle(t) { return blk('sec-t', '<div>' + esc(t) + '</div>', ' data-keep="1"'); }
function richBlocks(html, cls) { return splitRich(html).map(function (x) { return blk('rtb ' + (cls || ''), x); }).join(''); }

function sheetHead(name, first, flow) {
  var S = state.S;
  if (flow && !first) return blk('sheet-h flowh', '<div class="acct" style="font-size:16px">' + esc(name) + '</div>', ' data-keep="1"');
  return blk('sheet-h' + (flow && !first ? ' flowh' : ''), '<div class="acct">' + esc(wsName(S)) + '</div><div class="sheet">' + esc(name) + '</div>', ' data-keep="1"' + (first || flow ? '' : ' data-newpage="1"'));
}

function equal(n) { var a = []; for (var i = 0; i < n; i++) a.push(100 / n); return a; }

export function summaryHtml(skip, first) {
  var S = state.S, h = sheetHead('Risk summary', first);
  var hd = S.header, rows = '';
  for (var i = 0; i < hd.length; i += 2) {
    var a = hd[i], b = hd[i + 1];
    rows += '<tr><th>' + esc(a.k) + '</th><td>' + esc(a.v) + '</td>' + (b ? '<th>' + esc(b.k) + '</th><td>' + esc(b.v) + '</td>' : '<th></th><td></td>') + '</tr>';
  }
  h += blk('kvb', "<table class='pt kvt'>" + colgroup([17, 33, 17, 33]) + rows + '</table>');
  S.sections.forEach(function (s) {
    if (s.type === 'rich') {
      if (skip && !txt(s.html)) return;
      h += secTitle(s.title) + (txt(s.html) ? richBlocks(s.html) : blk('rtb', '<p class="muted">None noted.</p>'));
    }
    else if (s.type === 'twocol') {
      var lt = txt(s.left), rt = txt(s.right);
      if (skip && !lt && !rt) return;
      h += secTitle(s.title);
      if (lt.length + rt.length > 2200) {
        h += blk('subt', '<div>' + esc(s.lt) + '</div>', ' data-keep="1"') + richBlocks(s.left) + blk('subt', '<div>' + esc(s.rt) + '</div>', ' data-keep="1"') + richBlocks(s.right);
      } else {
        h += blk('two', "<table class='pt'>" + colgroup([50, 50]) + '<tr><th class="c">' + esc(s.lt) + '</th><th class="c">' + esc(s.rt) + '</th></tr><tr><td class="rtc">' + (s.left || '') + '</td><td class="rtc">' + (s.right || '') + '</td></tr></table>');
      }
    }
    else if (s.type === 'kv') {
      var any = s.rows.some(function (r) { return r.v.trim(); });
      if (skip && !any) return;
      h += secTitle(s.title) + blk('kvb', "<table class='pt kvt'>" + colgroup([32, 68]) + s.rows.map(function (r) { return '<tr><th>' + esc(r.k) + '</th><td>' + esc(r.v) + '</td></tr>'; }).join('') + '</table>');
    }
    else if (s.type === 'losses') {
      h += secTitle(s.title);
      s.groups.forEach(function (g) {
        h += tableBlocks([esc(g.name), 'Losses / notes'], g.rows.map(function (r) { return ['<b>' + esc(r.year) + '</b>', '<div class="rtc">' + (r.html || '') + '</div>']; }), [14, 86]);
      });
    }
    else if (s.type === 'table') {
      // Keep original row indices: formula references use gutter row numbers.
      var rr = s.table.rows.map(function (rw, ix) { return { rw: rw, ix: ix }; })
        .filter(function (x) { return !skip || s.table.cols.some(function (c) { return (x.rw.cells[c.id] || '').trim(); }); });
      if (skip && !rr.length) return;
      h += secTitle(s.title) + tableBlocks(s.table.cols.map(function (c) { return esc(c.label); }), rr.map(function (x) { return s.table.cols.map(function (c, ci) { return esc(cellDisplay(s.table, x.ix, ci)); }); }), equal(s.table.cols.length));
    }
  });
  return h;
}

export function sheetHtml(k, skip, first) {
  var t = state.S.sheets[k];
  var rr = t.rows.map(function (rw, ix) { return { rw: rw, ix: ix }; })
    .filter(function (x) { return !skip || t.cols.some(function (c) { return (x.rw.cells[c.id] || '').trim(); }); });
  if (skip && !rr.length) return null;
  return sheetHead(SHEETS[k], first, true) + blk('spacer', '') + tableBlocks(t.cols.map(function (c) { return esc(c.label); }), rr.map(function (x) { return t.cols.map(function (c, ci) { return esc(cellDisplay(t, x.ix, ci)); }); }), equal(t.cols.length));
}

export function rerateHtml(first) {
  var S = state.S, r = S.rerate, o = calc(r), f = findById;
  var L = r.limits[f(r.limits, r.selLimit)], F = r.factors[f(r.factors, r.selFactor)], I = r.ilfs[f(r.ilfs, r.selIlf)];
  var h = sheetHead('Re-rate', first);
  var iv = (I && L) ? I.vals[L.id] : null;
  h += blk('hl', '<div class="lab">Selected technical price' + (L ? ' (' + esc(L.label) + ')' : '') + '</div><div class="big">' + (o.sel == null ? 'Not priced' : money(o.sel)) + (o.selPct != null ? ' <span class="pc">' + (o.selPct >= 0 ? '+' : '') + pct(o.selPct) + ' vs actual</span>' : '') + '</div><div class="fx">Primary ' + money(r.primary || 0) + ' x ' + (F && F.value != null ? (/\.\d$/.test(String(F.value)) ? F.value.toFixed(2) : F.value) : '?') + ' = ' + (F ? money(o.fw[F.id]) : '') + ' + auto load ' + money(o.autoLoad) + ' = ' + (F ? money(o.wa[F.id]) : '') + ' x ILF ' + (iv == null ? '?' : iv.toFixed(2)) + ' = ' + (o.sel == null ? '?' : money(o.sel)) + '</div>');
  h += secTitle('CGL premium and 1st million factor');
  var t = "<table class='pt'>" + colgroup([10, 30, 15, 22.5, 22.5]) + '<tr><th></th><th>' + esc(r.primaryLabel) + '</th><th class="n">' + money(r.primary || 0) + '</th><th class="n">1st million w/o auto</th><th class="n">1st million w/ auto</th></tr>';
  r.factors.forEach(function (x) {
    var s = x.id === r.selFactor;
    t += '<tr class="' + (s ? 'sel' : '') + '"><td>' + (s ? 'Selected' : '') + '</td><td>' + esc(x.label) + '</td><td class="n">' + (x.value == null ? '' : (/\.\d$/.test(String(x.value)) ? x.value.toFixed(2) : x.value)) + '</td><td class="n out' + (s ? ' sc' : '') + '">' + money(o.fw[x.id]) + '</td><td class="n out' + (s ? ' sc' : '') + '">' + money(o.wa[x.id]) + '</td></tr>';
  });
  h += blk('tbl', t + '</table>');
  h += secTitle('Auto fleet count and per unit rates');
  t = "<table class='pt'>" + colgroup([40, 20, 20, 20]) + '<tr><th>Class</th><th class="n">Count</th><th class="n">Per unit rate</th><th class="n">Premium</th></tr>';
  r.autoClasses.forEach(function (a) { t += '<tr><td>' + esc(a.label) + '</td><td class="n">' + (a.count == null ? '' : a.count) + '</td><td class="n">' + money(a.rate) + '</td><td class="n out">' + money(a._prem) + '</td></tr>'; });
  t += '<tr class="st"><td colspan="3">Auto premium</td><td class="n">' + money(o.autoPrem) + '</td></tr><tr class="st"><td colspan="3">HNOA surcharge (' + (r.hnoaPct || 0) + '% of ' + (r.hnoaBasis === 'primary' ? 'primary CGL premium' : 'auto premium') + ')</td><td class="n">' + money(o.hnoa) + '</td></tr><tr class="st"><td colspan="3">Total auto load</td><td class="n">' + money(o.autoLoad) + '</td></tr>';
  h += blk('tbl', t + '</table>');
  h += secTitle('ILF factors');
  var w = [34].concat(equal(r.limits.length).map(function (x) { return x * 0.66; }));
  t = "<table class='pt'>" + colgroup(w) + '<tr><th>ILF</th>' + r.limits.map(function (l) { return '<th class="n">' + esc(l.label) + (l.id === r.selLimit ? ' (selected)' : '') + '</th>'; }).join('') + '</tr>';
  r.ilfs.forEach(function (il) {
    var s = il.id === r.selIlf;
    t += '<tr class="' + (s ? 'sel' : '') + '"><td>' + esc(il.label) + '</td>' + r.limits.map(function (l) { var v = il.vals[l.id]; return '<td class="n">' + (v == null ? '' : v.toFixed(2)) + '</td>'; }).join('') + '</tr>';
  });
  h += blk('tbl', t + '</table>');
  r.limits.forEach(function (l) {
    h += secTitle('Re-rated pricing of ' + l.label + ' vs actual UL pricing');
    var nf = r.factors.length, cw = equal(nf * 2).map(function (x) { return x * 0.70; });
    t = "<table class='pt'>" + colgroup([20, 10].concat(cw)) + '<tr><th>Actual ' + esc(l.label) + '</th><th class="n" colspan="' + (1 + nf * 2) + '" style="text-align:left">' + (l.actual ? money(l.actual) : 'Not entered') + '</th></tr><tr><th>ILF</th><th class="n">ILF</th>' + r.factors.map(function (x) { return '<th class="n">' + esc(x.label) + '</th><th class="n">% vs actual</th>'; }).join('') + '</tr>';
    r.ilfs.forEach(function (il) {
      var v = il.vals[l.id];
      t += '<tr class="' + (il.id === r.selIlf ? 'sel' : '') + '"><td>' + esc(il.label) + '</td><td class="n">' + (v == null ? '' : v.toFixed(2)) + '</td>';
      r.factors.forEach(function (x) {
        var sc = (l.id === r.selLimit && il.id === r.selIlf && x.id === r.selFactor) ? ' sc' : '';
        t += '<td class="n out' + sc + '">' + money(o.price[l.id][il.id][x.id]) + '</td><td class="n out' + sc + '">' + pct(o.pct[l.id][il.id][x.id]) + '</td>';
      });
      t += '</tr>';
    });
    h += blk('tbl', t + '</table>');
  });
  return h;
}

export function pdfCss() {
  var p = state.prefs;
  var ff = p.font === 'serif' ? 'Georgia,"Times New Roman",Times,serif' : '-apple-system,BlinkMacSystemFont,"Segoe UI","Helvetica Neue",Helvetica,Arial,sans-serif';
  var fs = p.density === 'compact' ? 13 : 14;
  return 'html,body{margin:0;background:#fff}body{font-family:' + ff + ';font-size:' + fs + 'px;line-height:1.42;color:#1d2430;-webkit-font-smoothing:antialiased}' +
  '#flow,.page{width:' + CSSW + 'px;background:#fff}.blk{display:flow-root}' +
  '.sheet-h{padding:0 0 6px;border-bottom:2px solid #7a1f2b}.sheet-h .acct{font-size:21px;font-weight:700;line-height:1.2}.sheet-h .sheet{font-size:11px;text-transform:uppercase;letter-spacing:.09em;color:#7a1f2b;font-weight:700;margin-top:2px}' +
  '.kvb,.tbl,.two,.hl{padding-top:10px}.spacer{height:10px}' +
  '.sec-t{padding-top:12px}.flowh{padding-top:26px}.sec-t div{background:#f6e3d6;font-weight:700;text-transform:uppercase;font-size:11.5px;letter-spacing:.05em;padding:5px 8px;border-left:3px solid #c98a6a}' +
  '.subt{padding-top:8px}.subt div{font-weight:700;text-transform:uppercase;font-size:11px;letter-spacing:.05em;color:#5d6675;padding:2px 8px;border-bottom:1px solid #d9dee6}' +
  '.rtb{padding:5px 8px 0}.rtb>*{margin:0}.rtb h1,.rtb h2{font-size:1.25em;margin:.2em 0 0}.rtb h3,.rtb h4{font-size:1.08em;margin:.15em 0 0}.rtb ul,.rtb ol{padding-left:1.5em}' +
  '.rtc p{margin:0 0 3px}.rtc ul,.rtc ol{margin:0 0 3px;padding-left:1.3em}.rtc h2{font-size:1.15em;margin:0}.rtc h3{font-size:1.05em;margin:0}' +
  '.muted{color:#8a929e;font-style:italic}' +
  'table.pt{width:100%;border-collapse:collapse;table-layout:fixed}table.pt th,table.pt td{border:1px solid #cfd5de;padding:4px 6px;vertical-align:top;text-align:left;overflow-wrap:anywhere;white-space:pre-wrap}' +
  'table.pt.row td{border-top:0}table.pt th{background:#e9ecf1;font-size:.82em;text-transform:uppercase;letter-spacing:.03em}table.pt .rtc{white-space:normal}table.pt th.c{text-align:center}' +
  'table.kvt th{width:auto}table.pt td.n,table.pt th.n{text-align:right;font-variant-numeric:tabular-nums}' +
  'table.pt td.out{background:#f8e9ea;color:#6b1420;font-weight:600}table.pt tr.sel td{background:#dff1e1}table.pt td.out.sc,table.pt tr.sel td.out.sc{background:#2f7d43;color:#fff}table.pt tr.st td{background:#f3f4f7;font-weight:700}' +
  '.hl{}.hl .lab{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#5d6675}.hl .big{font-size:26px;font-weight:700;color:#0f4d22}.hl .big .pc{font-size:14px;color:#5d6675;font-weight:600}.hl .fx{font-size:12px;color:#5d6675}' +
  '.first{padding-top:0!important}.first.sec-t{padding-top:0}';
}

export function buildHtml(scope, skip) {
  tid = 0;
  // Minimal custom scope (plan: scenario-table print / any prebuilt block):
  // {title, html} renders one fixed-layout sheet with the account name in
  // the header and the caller's print-ready HTML below it.
  if (scope && typeof scope === 'object' && scope.html != null) {
    return sheetHead(scope.title || 'Comparison', true) + scope.html;
  }
  var tabs = scope === 'all' ? TABS.map(function (t) { return t[0]; }) : [state.curTab], h = '', first = true;
  tabs.forEach(function (k) {
    var x;
    if (k === 'summary') x = summaryHtml(skip, first);
    else if (k === 'rerate') x = rerateHtml(first);
    else x = sheetHtml(k, skip, first);
    if (x) { h += x; first = false; }
  });
  if (!h) h = sheetHead(scope === 'all' ? 'Risk summary' : SHEETS[state.curTab] || 'Sheet', true) + blk('rtb', '<p class="muted">Nothing entered on this sheet yet.</p>');
  return h;
}

// Switch Letter/A4 and recompute page metrics. Called by make.js before building.
export function setPaper(paper) {
  if (paper === 'a4') { PW = 595.28; PH = 841.89; }
  else { PW = 612; PH = 792; }
  K = (PW - ML - MR) / CSSW;
  PAGEH = Math.floor((PH - MT - MB) / K);
}

export function pageMetrics() { return { PW: PW, PH: PH, ML: ML, MR: MR, MT: MT, MB: MB, CSSW: CSSW, PAGEH: PAGEH, K: K }; }
