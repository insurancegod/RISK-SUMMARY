// Rich-text format bar: bold/italic/underline/lists/sizes/colors over
// contenteditable areas, with selection tracking so focus can be restored.
// The bar is expandable (Apple-Pencil style): a compact core row plus an
// animated "More" row; open/closed state persists in meta. The section-add
// bar lives at the bottom of this rail so structure and formatting stay together.

import { $, $$ } from '../core/utils.js';
import { state } from '../core/state.js';
import { toast } from './toast.js';
import { getMeta, setMeta } from '../io/storage.js';

let savedRange = null;
let lastRich = null;

export function fmtState() {
  const bar = $('#fmtbar');
  if (!bar) return;
  // The section-add bar lives in the format rail on the Summary tab; it is a
  // summary-only control, so hide it everywhere else.
  const addbar = $('#fmtAdd');
  if (addbar) addbar.classList.toggle('hide', state.curTab !== 'summary');
  const on = lastRich && document.body.contains(lastRich);
  bar.classList.toggle('disabled', !on);
  ['bold', 'italic', 'underline', 'strikeThrough', 'insertUnorderedList', 'insertOrderedList'].forEach(function (c) {
    // the strip and the expanded panel each carry a copy of the command
    $$('[data-cmd="' + c + '"]', bar).forEach(function (b) {
      let st = false;
      try { st = on && document.queryCommandState(c); } catch (e) { }
      b.classList.toggle('on', !!st);
    });
  });
}

function restore() {
  if (!lastRich || !document.body.contains(lastRich)) return false;
  const s = getSelection();
  // A live selection inside the field always wins (keyboard-shortcut path);
  // the saved range is only for toolbar clicks that would steal focus, and
  // only while its nodes are still in the document (re-renders detach them).
  if (!(s.rangeCount && lastRich.contains(s.anchorNode)) && savedRange &&
      document.contains(savedRange.startContainer)) {
    s.removeAllRanges();
    s.addRange(savedRange);
  }
  lastRich.focus({ preventScroll: true });
  return true;
}

// Shared command path: used by the bar buttons AND the keyboard shortcuts
// (Cmd+Shift+L etc. route through here so both behave identically).
export function fmtCommand(cmd, v) {
  if (!restore()) { toast('Tap into a text box first'); return false; }
  if (cmd === 'hilite') {
    document.execCommand('styleWithCSS', false, true);
    document.execCommand('hiliteColor', false, '#fff3a3');
    document.execCommand('styleWithCSS', false, false);
  } else {
    document.execCommand(cmd, false, v || null);
  }
  lastRich.dispatchEvent(new Event('input', { bubbles: true }));
  fmtState();
  return true;
}

export function wireFormatBar() {
  // Expand / collapse the vertical panel; state persisted across sessions.
  const bar = $('#fmtbar');
  const exp = $('#fmtExpand');
  const col = $('#fmtCollapse');
  function setOpen(open, persist) {
    bar.classList.toggle('open', open);
    if (exp) exp.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (col) col.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (persist) setMeta('fmtbar', open ? 'open' : '');
  }
  if (exp) exp.addEventListener('click', function () { setOpen(true, true); });
  if (col) col.addEventListener('click', function () { setOpen(false, true); });
  getMeta('fmtbar').then(function (v) { setOpen(v === 'open', false); });

  // The rail is sticky under the topbar; publish the topbar height as a CSS
  // var so the rail never slides underneath it (topbar wraps on narrow widths).
  function setTopH() {
    const tb = $('.topbar');
    document.documentElement.style.setProperty('--topH', tb ? tb.offsetHeight + 'px' : '0px');
  }
  setTopH();
  window.addEventListener('resize', setTopH);

  document.addEventListener('selectionchange', function () {
    const s = getSelection();
    if (!s.rangeCount) return;
    const n = s.anchorNode;
    const el = n && (n.nodeType === 1 ? n : n.parentElement);
    const rt = el && el.closest && el.closest('[data-rich]');
    const ae = document.activeElement;
    if (rt && ae && (ae === rt || rt.contains(ae) || ae.contains(rt))) {
      savedRange = s.getRangeAt(0).cloneRange();
      lastRich = rt;
    }
    fmtState();
  });

  $$('#fmtbar [data-cmd]').forEach(function (b) {
    b.addEventListener('mousedown', function (e) { e.preventDefault(); });
    b.addEventListener('touchstart', function (e) { e.preventDefault(); b.click(); }, { passive: false });
    b.addEventListener('click', function () { fmtCommand(b.dataset.cmd, b.dataset.v || null); });
  });

  $('#fmtBlock').addEventListener('change', function (e) {
    if (!restore()) return;
    document.execCommand('formatBlock', false, e.target.value);
    e.target.value = '';
    lastRich.dispatchEvent(new Event('input', { bubbles: true }));
  });
  $('#fmtSize').addEventListener('change', function (e) {
    if (!restore()) return;
    document.execCommand('fontSize', false, e.target.value);
    e.target.value = '';
    lastRich.dispatchEvent(new Event('input', { bubbles: true }));
  });
  $('#fmtColor').addEventListener('change', function (e) {
    if (!restore()) return;
    document.execCommand('foreColor', false, e.target.value);
    e.target.value = '';
    lastRich.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
