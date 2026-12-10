// Tab bar state + the render dispatcher.

import { state, setStatus } from '../core/state.js';
import { $, $$ } from '../core/utils.js';
import { setMeta, setMetaDebounced } from '../io/storage.js';
import { renderSummary } from './summary.js';
import { renderRerate } from './rerate.js';
import { renderSheet } from './sheets.js';
import { fmtState } from '../ui/formatbar.js';

export const TABS = [
  ['summary', 'Summary'], ['rerate', 'Re-rate'], ['pricing', 'Pricing'],
  ['schedule', 'Schedule'], ['auto', 'Auto'], ['losses', 'Loss history'], ['named', 'Named insureds']
];

// Does this tab hold any user data? Drives the red dot on the tab button.
export function tabHasData(k) {
  const S0 = state.S;
  if (!S0) return false;
  if (k === 'summary') {
    const hd = (S0.header || []).some(function (h) { return (h.v || '').trim(); });
    const secs = (S0.sections || []).some(function (s) {
      if (s.type === 'rich') return (s.html || '').replace(/<[^>]*>/g, '').trim();
      if (s.type === 'twocol') return (s.left || '').replace(/<[^>]*>/g, '').trim() || (s.right || '').replace(/<[^>]*>/g, '').trim();
      if (s.type === 'kv') return (s.rows || []).some(function (r) { return (r.v || '').trim(); });
      if (s.type === 'losses') return (s.groups || []).some(function (g) { return g.rows.some(function (r) { return (r.html || '').replace(/<[^>]*>/g, '').trim(); }); });
      return true;
    });
    return hd || secs;
  }
  if (k === 'rerate') {
    const r = S0.rerate;
    if (!r) return false;
    if ((r.primary || 0) > 0) return true;
    if ((r.factors || []).some(function (f) { return f.value != null; })) return true;
    if ((r.ilfs || []).some(function (il) { return Object.keys(il.vals || {}).some(function (l) { return il.vals[l] != null; }); })) return true;
    if ((r.autoClasses || []).some(function (a) { return (a.count || 0) > 0 || (a.rate || 0) > 0; })) return true;
    return false;
  }
  const t = S0.sheets && S0.sheets[k];
  if (!t) return false;
  return (t.rows || []).some(function (rw) { return (t.cols || []).some(function (c) { return (rw.cells[c.id] || '').trim(); }); });
}

export function render() {
  $$('.tab').forEach(function (t) {
    const on = t.dataset.tab === state.curTab;
    t.classList.toggle('on', on);
    if (on) setMetaDebounced('lasttab', state.curTab);
    const b = t.querySelector('.dot');
    if (b) b.classList.toggle('show', !on && tabHasData(t.dataset.tab));
  });
  if (state.curTab === 'summary') renderSummary();
  else if (state.curTab === 'rerate') renderRerate();
  else renderSheet(state.curTab);
  fmtState();
}

export function setTab(t) {
  state.curTab = t;
  render();
  window.scrollTo(0, 0);
}

export function wireTabs() {
  $$('.tab').forEach(function (t) {
    t.addEventListener('click', function () { setTab(t.dataset.tab); });
  });
}
