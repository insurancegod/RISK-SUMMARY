// PDF dialog wiring: Create PDF (raster) and Print/save-as-text-PDF paths.

import { $ } from '../core/utils.js';
import { openDlg } from '../ui/modal.js';
import { deliverOrSave, fileBase, markExported } from '../io/file-ops.js';
import { makePdf } from './make.js';
import { preparePrint } from './print.js';

export function wirePdfDialog() {
  $('#btnPdf').addEventListener('click', function () {
    $('#pdfOut').classList.add('hide');
    $('#pdfOut').innerHTML = '';
    $('#pdfProg').classList.add('hide');
    openDlg('#dlgPdf');
  });

  $('#btnMakePdf').addEventListener('click', async function () {
    const b = this;
    b.disabled = true;
    const bar = $('#pdfProg');
    bar.classList.remove('hide');
    const fill = bar.firstElementChild;
    fill.style.width = '3%';
    try {
      const res = await makePdf({
        scope: $('input[name=pdfScope]:checked').value,
        paper: $('#pdfPaper').value,
        skip: $('#pdfSkip').checked
      }, function (p) { fill.style.width = Math.round(p * 100) + '%'; });
      const name = fileBase() + '.pdf';
      await deliverOrSave(res.blob, name, $('#pdfOut'));
      await markExported();
      $('#pdfOut').insertAdjacentHTML('afterbegin',
        '<p class="note" style="margin:0">' + res.pages + ' page' + (res.pages > 1 ? 's' : '') + ' ready.</p>');
    } catch (e) {
      alert('Could not build the PDF: ' + (e && e.message || e));
    } finally {
      b.disabled = false;
      setTimeout(function () { bar.classList.add('hide'); }, 400);
    }
  });

  $('#btnPrintPdf').addEventListener('click', function () {
    try {
      preparePrint($('input[name=pdfScope]:checked').value, $('#pdfSkip').checked, $('#pdfPaper').value);
      document.body.classList.add('printing');
      const off = function () {
        document.body.classList.remove('printing');
        window.removeEventListener('afterprint', off);
      };
      window.addEventListener('afterprint', off);
      window.print();
      // Don't clear .printing synchronously — async print engines may not have
      // captured the page yet. Clear on afterprint; timeout is the fallback.
      setTimeout(off, 2000);
    } catch (e) {
      alert('Could not prepare print: ' + (e && e.message || e));
    }
  });
}
