// Re-rate math: 1st-million factors, auto load + HNOA, ILF pricing, % vs actual.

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
