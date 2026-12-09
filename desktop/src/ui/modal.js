// Dialog open/close helpers (native <dialog> with fallback) + [data-close] wiring.

import { $$ } from '../core/utils.js';

export function openDlg(id) {
  const d = document.querySelector(id);
  if (d.showModal) d.showModal(); else d.setAttribute('open', '');
}

export function closeDlg(d) {
  if (typeof d === 'string') d = document.querySelector(d);
  if (d.close) d.close(); else d.removeAttribute('open');
}

export function wireModals() {
  $$('[data-close]').forEach(function (b) {
    b.addEventListener('click', function () { closeDlg(b.closest('dialog')); });
  });
}
