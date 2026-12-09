// Re-rate tab: headline price, 1st-million factors, auto fleet, ILFs, comparison grids.

import { state } from '../core/state.js';
import { $, esc, money, pct, fmtF, fmtNum, fmtMoneyInput, findById } from '../core/utils.js';
import { calc, scenarioSetup } from '../core/calc.js';

function radio(name, val, on, label) {
  return '<label class="radio"><input type="radio" name="' + name + '" value="' + val + '"' + (on ? ' checked' : '') + ' data-sel="' + name + '">' + (label || '') + '</label>';
}

function numIn(path, v, cls, aria, money_) {
  return '<input class="cell ' + (cls || '') + '" inputmode="decimal" autocomplete="off" data-num="' + path + '"' + (money_ ? ' data-money="1"' : '') + ' value="' + esc(money_ ? fmtMoneyInput(v) : (/factors|ilfs/.test(path) ? fmtDec(v) : fmtNum(v))) + '" aria-label="' + esc(aria || '') + '">';
}

function txtIn(path, v, aria) {
  return '<input class="cell txt" data-val="' + path + '" value="' + esc(v) + '" aria-label="' + esc(aria || '') + '">';
}

function fmtDec(v) { if (v == null) return ''; var t = String(v); var d = (t.split('.')[1] || '').length; return d <= 2 ? v.toFixed(2) : t; }

export function renderRerate() {
  const r = state.S.rerate;
  var h = '';
  h += '<div class="headline"><div><div class="lab">Selected technical price <span data-out="selLimitLabel"></span></div><div class="big" data-out="sel"></div><div class="formula" data-out="formula"></div></div>' +
     '<div class="inline"><button class="btn" data-act="rrSaveDefaults">Save setup as my defaults</button><button class="btn" data-act="rrReset">Reset factors</button></div></div>';
  // scenario chips + flip mode
  var scList = r.scenarios || [];
  h += '<div class="chipsrow">';
  scList.forEach(function (sc, si) {
    h += '<span class="chip"><span class="cn" data-act="chipApply" data-i="' + si + '" title="Apply this scenario">' + esc(sc.name) + '</span><button class="cx" data-act="chipDel" data-i="' + si + '" aria-label="Delete scenario">&times;</button></span>';
  });
  h += '<button class="btn small" data-act="chipSave">+ Save current</button>';
  h += '<button class="btn small' + (state.flip ? ' primary' : '') + '" data-act="chipFlip">Flip mode</button>';
  h += '</div>';
  if (state.flip) {
    h += '<div class="flipstrip">';
    scList.forEach(function (sc, si) {
      h += '<div class="fs" data-act="chipApply" data-i="' + si + '" title="Apply this scenario"><div class="fn">' + esc(sc.name) + '</div><div class="fp" data-out="flip.' + sc.id + '"></div></div>';
    });
    h += '</div>';
    h += '<div class="inline" style="margin-top:6px"><button class="btn small" data-act="chipPrint" title="Print all scenario prices side by side">Print scenario table</button></div>';
  }
  // CGL premium
  h += '<div class="card"><div class="card-h gray"><span class="title">CGL premium</span></div><div class="card-b"><div class="inline"><label><input class="cell txt" style="width:15em" data-val="rerate.primaryLabel" value="' + esc(r.primaryLabel) + '" aria-label="Primary label"></label><label>$' + numIn('rerate.primary', r.primary, 'big', 'Primary CGL premium', true) + '</label></div></div></div>';
  // factors
  h += '<div class="card"><div class="card-h"><span class="title">1st million factor</span></div><div class="card-b"><div class="scroll"><table class="grid"><thead><tr><th>Use</th><th>Factor name</th><th class="num">Factor</th><th class="num">1st million w/o auto</th><th class="num">1st million w/ auto</th><th></th></tr></thead><tbody>';
  r.factors.forEach(function (f, i) {
    h += '<tr class="' + (f.id === r.selFactor ? 'sel' : '') + '" data-frow="' + f.id + '"><td>' + radio('selFactor', f.id, f.id === r.selFactor) + '</td><td>' + txtIn('rerate.factors.' + i + '.label', f.label, 'Factor name') + '</td><td class="num">' + numIn('rerate.factors.' + i + '.value', f.value, '', 'Factor') + '</td><td class="num out" data-out="fw.' + f.id + '"></td><td class="num out" data-out="wa.' + f.id + '"></td><td><button class="x" data-act="facDel" data-i="' + i + '" aria-label="Remove factor">&times;</button></td></tr>';
  });
  h += '</tbody></table></div><div class="addbar"><button class="btn small" data-act="facAdd">Add factor</button></div><p class="note">1st million w/o auto = primary x factor. 1st million w/ auto adds the total auto load below. The selected row is the green path.</p></div></div>';
  // auto
  h += '<div class="card"><div class="card-h"><span class="title">Auto fleet count and per unit rates</span></div><div class="card-b"><div class="scroll"><table class="grid"><thead><tr><th>Class</th><th class="num">Count</th><th class="num">Per unit rate</th><th class="num">Premium</th><th></th></tr></thead><tbody>';
  r.autoClasses.forEach(function (a, i) {
    h += '<tr><td>' + txtIn('rerate.autoClasses.' + i + '.label', a.label, 'Class') + '</td><td class="num">' + numIn('rerate.autoClasses.' + i + '.count', a.count, '', 'Count') + '</td><td class="num">' + numIn('rerate.autoClasses.' + i + '.rate', a.rate, '', 'Rate', true) + '</td><td class="num out" data-out="ap.' + a.id + '"></td><td><button class="x" data-act="acDel" data-i="' + i + '" aria-label="Remove class">&times;</button></td></tr>';
  });
  h += '<tr class="sub"><td colspan="3">Auto premium</td><td class="num" data-out="autoPrem"></td><td></td></tr>';
  h += '<tr class="sub"><td colspan="3"><span class="inline" style="gap:6px">HNOA surcharge ' + numIn('rerate.hnoaPct', r.hnoaPct, 'pctin', 'HNOA percent') + '% of <select data-val="rerate.hnoaBasis" aria-label="HNOA basis"><option value="auto"' + (r.hnoaBasis === 'auto' ? ' selected' : '') + '>auto premium</option><option value="primary"' + (r.hnoaBasis === 'primary' ? ' selected' : '') + '>primary CGL premium</option></select></span></td><td class="num" data-out="hnoa"></td><td></td></tr>';
  h += '<tr class="tot"><td colspan="3">Total auto load</td><td class="num" data-out="autoLoad"></td><td></td></tr>';
  h += '</tbody></table></div><div class="addbar"><button class="btn small" data-act="acAdd">Add class</button></div></div></div>';
  // ILF table
  h += '<div class="card"><div class="card-h"><span class="title">ILF factors</span></div><div class="card-b"><div class="scroll"><table class="grid"><thead><tr><th>Use</th><th>ILF name</th>';
  r.limits.forEach(function (l, li) {
    h += '<th class="num"><div style="display:flex;gap:4px;align-items:center">' + radio('selLimit', l.id, l.id === r.selLimit) + '<input class="cell txt" style="min-width:4.5em" data-val="rerate.limits.' + li + '.label" value="' + esc(l.label) + '" aria-label="Limit label"><button class="x" data-act="limDel" data-i="' + li + '" aria-label="Remove limit">&times;</button></div></th>';
  });
  h += '<th></th></tr></thead><tbody>';
  r.ilfs.forEach(function (il, i) {
    h += '<tr class="' + (il.id === r.selIlf ? 'sel' : '') + '"><td>' + radio('selIlf', il.id, il.id === r.selIlf) + '</td><td>' + txtIn('rerate.ilfs.' + i + '.label', il.label, 'ILF name') + '</td>';
    r.limits.forEach(function (l) { h += '<td class="num">' + numIn('rerate.ilfs.' + i + '.vals.' + l.id, il.vals[l.id], '', 'ILF ' + l.label) + '</td>'; });
    h += '<td><button class="x" data-act="ilfDel" data-i="' + i + '" aria-label="Remove ILF">&times;</button></td></tr>';
  });
  h += '</tbody></table></div><div class="addbar"><button class="btn small" data-act="ilfAdd">Add ILF row</button><button class="btn small" data-act="limAdd">Add limit / layer</button></div><p class="note">Each column is a lead limit or layer with its own ILFs. The radio in the column header picks the limit for the headline price. Leave an ILF blank (for example Max ILF) until you have it.</p></div></div>';
  // pricing per limit
  r.limits.forEach(function (l, li) {
    h += '<div class="card"><div class="card-h gray"><span class="title">Re-rated pricing of <span data-out="limLabel.' + l.id + '">' + esc(l.label) + '</span> and comparison to actual UL pricing</span></div><div class="card-b">';
    h += '<div class="inline" style="margin-bottom:8px"><label>Actual lead <span data-out="limLabel2.' + l.id + '">' + esc(l.label) + '</span> pricing $' + numIn('rerate.limits.' + li + '.actual', l.actual, '', 'Actual pricing', true) + '</label></div>';
    h += '<div class="scroll"><table class="grid"><thead><tr><th>ILF</th><th class="num">ILF</th>';
    r.factors.forEach(function (f) { h += '<th class="num"><span data-out="fl.' + l.id + '.' + f.id + '">' + esc(f.label) + '</span> 1st million</th><th class="num">% from actual</th>'; });
    h += '</tr></thead><tbody>';
    r.ilfs.forEach(function (il) {
      h += '<tr class="' + (il.id === r.selIlf ? 'sel' : '') + '"><td data-out="il.' + l.id + '.' + il.id + '">' + esc(il.label) + '</td><td class="num" data-out="ilfv.' + l.id + '.' + il.id + '"></td>';
      r.factors.forEach(function (f) {
        var sc = (l.id === r.selLimit && il.id === r.selIlf && f.id === r.selFactor) ? ' selcell' : (f.id === r.selFactor ? ' selcol' : '');
        h += '<td class="num out' + sc + '" data-out="p.' + l.id + '.' + il.id + '.' + f.id + '"></td><td class="num out' + sc + '" data-out="c.' + l.id + '.' + il.id + '.' + f.id + '"></td>';
      });
      h += '</tr>';
    });
    h += '</tbody></table></div></div></div>';
  });
  $('#main').innerHTML = h;
  recalc();
}

export function recalc() {
  if (state.curTab !== 'rerate' || !state.S) return;
  const r = state.S.rerate;
  const o = calc(r);
  const set = function (k, v) { const e = document.querySelector('[data-out="' + k + '"]'); if (e) e.textContent = v; };
  r.factors.forEach(function (f) { set('fw.' + f.id, money(o.fw[f.id])); set('wa.' + f.id, money(o.wa[f.id])); });
  r.autoClasses.forEach(function (a) { set('ap.' + a.id, money(a._prem)); });
  set('autoPrem', money(o.autoPrem)); set('hnoa', money(o.hnoa)); set('autoLoad', money(o.autoLoad));
  r.limits.forEach(function (l) {
    r.ilfs.forEach(function (il) {
      set('ilfv.' + l.id + '.' + il.id, il.vals[l.id] == null ? '' : il.vals[l.id].toFixed(2));
      r.factors.forEach(function (f) {
        set('p.' + l.id + '.' + il.id + '.' + f.id, money(o.price[l.id][il.id][f.id]));
        set('c.' + l.id + '.' + il.id + '.' + f.id, pct(o.pct[l.id][il.id][f.id]));
      });
    });
    set('limLabel.' + l.id, l.label);
    r.factors.forEach(function (f) { set('fl.' + l.id + '.' + f.id, f.label); });
    r.ilfs.forEach(function (il) { set('il.' + l.id + '.' + il.id, il.label); });
    set('limLabel2.' + l.id, l.label);
  });
  const L = r.limits[findById(r.limits, r.selLimit)];
  const F = r.factors[findById(r.factors, r.selFactor)];
  const I = r.ilfs[findById(r.ilfs, r.selIlf)];
  set('selLimitLabel', L ? '(' + L.label + ')' : '');
  set('sel', o.sel == null ? 'Enter an ILF for the selected row' : money(o.sel) + (o.selPct != null ? '  (' + (o.selPct >= 0 ? '+' : '') + pct(o.selPct) + ' vs actual)' : ''));
  const fx = F && F.value != null ? F.value : null;
  const iv = I && L ? I.vals[L.id] : null;
  set('formula', (F && I && L)
    ? ('Primary ' + money(r.primary || 0) + ' x ' + (fx == null ? '?' : fmtF(fx)) + ' = ' + money(o.fw[F.id]) + ' + auto load ' + money(o.autoLoad) + ' = ' + money(o.wa[F.id]) + ' x ILF ' + (iv == null ? '?' : iv.toFixed(2)) + ' = ' + (o.sel == null ? '?' : money(o.sel)))
    : '');
  // flip-mode strip: price each saved scenario against current account facts
  if (state.flip) {
    (r.scenarios || []).forEach(function (sc) {
      const res2 = calc(scenarioSetup(r, sc));
      const e2 = document.querySelector('[data-out="flip.' + sc.id + '"]');
      if (e2) e2.textContent = res2.sel == null ? '—' : money(res2.sel);
    });
  }
}

// Print-ready scenario comparison table (plan F5 export v1): every saved
// scenario priced against the CURRENT account facts. Consumed by the
// chipPrint action via preparePrint's custom object scope.
export function scenarioTableHtml() {
  const r = state.S.rerate;
  const rows = (r.scenarios || []).map(function (sc) {
    const res = calc(scenarioSetup(r, sc));
    const I = (r.ilfs || []).filter(function (x) { return x.id === sc.selIlf; })[0]
      || r.ilfs[findById(r.ilfs, r.selIlf)];
    const price = res.sel == null ? '—' : money(res.sel);
    return '<tr><td>' + esc(sc.name) + '</td><td>' + esc(I ? I.label : '—') +
      '</td><td class="num">' + price + '</td></tr>';
  }).join('');
  return '<div class="blk tb" data-keep="1"><table class="pt">' +
    '<tr><th>Scenario</th><th>Selected ILF</th><th class="num">Technical price</th></tr>' +
    rows + '</table></div>' +
    '<p class="muted">All scenarios priced against current account facts — ' +
    new Date().toLocaleDateString() + '.</p>';
}
