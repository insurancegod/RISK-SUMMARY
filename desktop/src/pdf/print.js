// "Print / save as text PDF" path: inject the same fixed-layout HTML into a
// hidden host and hand off to the platform print engine, so text stays
// selectable and searchable and the file is small.

import { buildHtml, pdfCss } from './build.js';

export function preparePrint(scope, skip, paper) {
  var host = document.getElementById('printArea');
  if (!host) { host = document.createElement('div'); host.id = 'printArea'; document.body.appendChild(host); }
  host.innerHTML = buildHtml(scope || 'current', skip !== false);
  var st = document.getElementById('printStyle');
  if (!st) { st = document.createElement('style'); st.id = 'printStyle'; document.head.appendChild(st); }
  st.textContent = '@page{size:' + (paper === 'a4' ? 'A4' : 'letter') + ';margin:0.55in 0.6in 0.65in}'
    + '#printArea{display:none}'
    + '@media print{'
    + pdfCss()
    + 'body.printing .topbar,body.printing main,body.printing dialog,body.printing .toast{display:none!important}'
    + 'body.printing #printArea{display:block}'
    + '#printArea .sheet-h{break-before:page}'
    + '#printArea .sheet-h:first-child{break-before:auto}'
    + '#printArea [data-keep],#printArea .sec-t,#printArea .blk.tb{break-inside:avoid}'
    + '#printArea [data-keep]{break-after:avoid}'
    + '}';
  return host;
}
