// Small DOM + formatting helpers shared across the app.

export function $(s, r) { return (r || document).querySelector(s); }
export function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

export function uid() { return Math.random().toString(36).slice(2, 9); }

export function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

// structuredClone is 2-4x faster than JSON round-trip for nested objects
// and is available in all Tauri targets (Safari 15.4+, Chromium 98+).
var _sc = typeof structuredClone === 'function' ? structuredClone : function (o) { return JSON.parse(JSON.stringify(o)); };
export function clone(o) { return _sc(o); }

export function num(v) {
  if (v == null) return null;
  var s = String(v).replace(/[$,%\s]/g, '');
  if (s === '' || s === '-' || s === '.') return null;
  var n = parseFloat(s);
  return isFinite(n) ? n : null;
}

export function money(v) {
  if (v == null || !isFinite(v)) return '';
  var n = Math.round(v);
  return (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US');
}

export function pct(v) {
  if (v == null || !isFinite(v)) return '';
  return (v * 100).toFixed(1) + '%';
}

export function fmtF(v) { var t = String(v); return /\.\d$/.test(t) ? v.toFixed(2) : t; }
export function fmtNum(v) { return v == null ? '' : String(v); }

export function fmtMoneyInput(v) {
  return v == null ? '' : (Math.round(v * 100) / 100 === Math.round(v)
    ? Math.round(v).toLocaleString('en-US')
    : v.toLocaleString('en-US', { maximumFractionDigits: 2 }));
}

export function findById(arr, id) { for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return i; return -1; }

export function pad2(n) { n = n % 100; return (n < 10 ? '0' : '') + n; }

export function selectAll(el) {
  var rg = document.createRange();
  rg.selectNodeContents(el);
  var s = getSelection();
  s.removeAllRanges();
  s.addRange(rg);
}
