// Rich-text format bar: bold/italic/underline/lists/sizes/colors over
// contenteditable areas, with selection tracking so focus can be restored.
// The bar is expandable (Apple-Pencil style): a compact core row plus an
// animated "More" row; open/closed state persists in meta.

import { $, $$ } from '../core/utils.js';
import { toast } from './toast.js';
import { getMeta, setMeta } from '../io/storage.js';

let savedRange = null;
let lastRich = null;

export function fmtState() {
  const bar = $('#fmtbar');
  if (!bar) return;
  const on = lastRich && document.body.contains(lastRich);
  bar.classList.toggle('disabled', !on);
  ['bold', 'italic', 'underline', 'strikeThrough', 'insertUnorderedList', 'insertOrderedList'].forEach(function (c) {
    const b = bar.querySelector('[data-cmd="' + c + '"]');
    if (b) {
      let st = false;
      try { st = on && document.queryCommandState(c); } catch (e) { }
      b.classList.toggle('on', !!st);
    }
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
  // Expand / collapse ("More" row), persisted across sessions.
  const bar = $('#fmtbar');
  const exp = $('#fmtExpand');
  function setOpen(open, persist) {
    bar.classList.toggle('open', open);
    exp.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (persist) setMeta('fmtbar', open ? 'open' : '');
  }
  exp.addEventListener('click', function () {
    setOpen(!bar.classList.contains('open'), true);
  });
  getMeta('fmtbar').then(function (v) { setOpen(v === 'open', false); });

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
