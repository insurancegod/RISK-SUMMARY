// Rich-text format bar: bold/italic/underline/lists/sizes/colors over
// contenteditable areas, with selection tracking so focus can be restored.

import { $, $$ } from '../core/utils.js';
import { toast } from './toast.js';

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
  lastRich.focus({ preventScroll: true });
  if (savedRange) {
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(savedRange);
  }
  return true;
}

export function wireFormatBar() {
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
    b.addEventListener('click', function () {
      if (!restore()) return toast('Tap into a text box first');
      const c = b.dataset.cmd, v = b.dataset.v || null;
      if (c === 'hilite') {
        document.execCommand('styleWithCSS', false, true);
        document.execCommand('hiliteColor', false, '#fff3a3');
        document.execCommand('styleWithCSS', false, false);
      } else {
        document.execCommand(c, false, v);
      }
      lastRich.dispatchEvent(new Event('input', { bubbles: true }));
      fmtState();
    });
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
