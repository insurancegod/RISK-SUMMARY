// Re-rate math: 1st-million factors, auto load + HNOA, ILF pricing, % vs actual.

import { clone } from './utils.js';

// Build a rerate-shaped object with a saved scenario's rating setup
// overlaid on the current one. Account facts (primary premium, actual
// pricing, auto fleet counts) stay untouched; scenario captures factor
// values, ILF values, auto per-unit rates, HNOA, and the selections.
export function scenarioSetup(r, sc) {
  var o = clone(r);
  o.scenarios = [];
  (sc.factors || []).forEach(function (f) {
    o.factors.forEach(function (x) { if (x.id === f.id) x.value = f.value; });
  });
  (sc.ilfs || []).forEach(function (il) {
    o.ilfs.forEach(function (x) { if (x.id === il.id) x.vals = Object.assign({}, x.vals, il.vals || {}); });
  });
  (sc.autos || []).forEach(function (a) {
    o.autoClasses.forEach(function (x) { if (x.id === a.id) x.rate = a.rate; });
  });
  if (sc.hnoaPct != null) o.hnoaPct = sc.hnoaPct;
  if (sc.hnoaBasis) o.hnoaBasis = sc.hnoaBasis;
  if (sc.selFactor) o.selFactor = sc.selFactor;
  if (sc.selIlf) o.selIlf = sc.selIlf;
  if (sc.selLimit) o.selLimit = sc.selLimit;
  return o;
}

export function calc(r) {
  var P = r.primary || 0, out = { fw: {}, wa: {}, price: {}, pct: {} };
  r.factors.forEach(function (f) { out.fw[f.id] = f.value == null ? null : P * f.value; });
  var ap = 0;
  r.autoClasses.forEach(function (a) { a._prem = (a.count || 0) * (a.rate || 0); ap += a._prem; });
  out.autoPrem = ap;
  out.hnoaBase = r.hnoaBasis === 'primary' ? P : ap;
  out.hnoa = (r.hnoaPct || 0) / 100 * out.hnoaBase;
  out.autoLoad = ap + out.hnoa;
  r.factors.forEach(function (f) { out.wa[f.id] = out.fw[f.id] == null ? null : out.fw[f.id] + out.autoLoad; });
  r.limits.forEach(function (l) {
    out.price[l.id] = {}; out.pct[l.id] = {};
    r.ilfs.forEach(function (il) {
      var v = il.vals[l.id];
      out.price[l.id][il.id] = {}; out.pct[l.id][il.id] = {};
      r.factors.forEach(function (f) {
        var w = out.wa[f.id];
        var p = (v == null || w == null) ? null : w * v;
        out.price[l.id][il.id][f.id] = p;
        out.pct[l.id][il.id][f.id] = (p != null && l.actual) ? p / l.actual - 1 : null;
      });
    });
  });
  var sl = r.selLimit, si = r.selIlf, sf = r.selFactor;
  out.sel = (out.price[sl] && out.price[sl][si]) ? out.price[sl][si][sf] : null;
  out.selPct = (out.pct[sl] && out.pct[sl][si]) ? out.pct[sl][si][sf] : null;
  return out;
}
