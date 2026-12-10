// "Create PDF" path: rasterize the fixed-layout HTML with html2canvas and
// assemble pages with jsPDF (headers, footers, page numbers).
//
// Heavy libs (html2canvas, jspdf) are lazy-loaded via dynamic import() so
// they're fetched as separate chunks only when the user actually exports.

import { state } from '../core/state.js';
import { wsName } from '../core/defaults.js';
import { buildHtml, setPaper, pageMetrics, pdfCss } from './build.js';

// Lazy singletons for the two heavy PDF libraries.
let _html2canvas = null;
let _jsPDF = null;
async function loadPdfLibs() {
  if (!_html2canvas) {
    var m1 = await import('html2canvas');
    _html2canvas = m1.default || m1;
  }
  if (!_jsPDF) {
    var m2 = await import('jspdf');
    _jsPDF = m2.jsPDF;
  }
}

// Reusable offscreen iframe — created once, reused across exports (#9).
// Avoids the cost of creating, writing, and tearing down a frame each time.
var _pdfFrame = null;
function getFrame() {
  if (_pdfFrame && document.body.contains(_pdfFrame)) return _pdfFrame;
  var f = document.createElement('iframe');
  f.setAttribute('aria-hidden', 'true');
  f.style.cssText = 'position:fixed;left:-10000px;top:0;width:' + (pageMetrics().CSSW + 40) + 'px;height:1200px;border:0;opacity:0;pointer-events:none';
  document.body.appendChild(f);
  var d = f.contentDocument;
  d.open();
  d.write('<!doctype html><html><head><meta charset="utf-8"><style>' + pdfCss() + '</style></head><body><div id="flow"></div></body></html>');
  d.close();
  _pdfFrame = f;
  return f;
}

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

export async function makePdf(opts, progress) {
  opts = opts || {};
  progress = progress || function () { };
  setPaper(opts.paper === 'a4' ? 'a4' : 'letter');
  await loadPdfLibs();
  var m = pageMetrics();
  var f = getFrame(), d = f.contentDocument, flow = d.getElementById('flow');
  try {
    flow.innerHTML = buildHtml(opts.scope || 'current', opts.skip !== false);
    if (d.fonts && d.fonts.ready) await d.fonts.ready;
    await sleep(30);
    var blocks = Array.prototype.slice.call(flow.children), H = blocks.map(function (b) { return b.offsetHeight; });
    var heads = {};
    blocks.forEach(function (b, i) { if (b.dataset.th) heads[b.dataset.th] = { el: b, h: H[i] }; });
    var pages = [], cur = [], used = 0;
    function np() { if (cur.length) pages.push(cur); cur = []; used = 0; }
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i];
      if (b.dataset.newpage && cur.length) np();
      var need = H[i], j = i;
      while (blocks[j].dataset.keep && j + 1 < blocks.length) { need += H[j + 1]; j++; }
      var tt = b.dataset.t;
      if (cur.length && used + Math.min(need, m.PAGEH) > m.PAGEH) {
        np();
        if (tt && heads[tt]) { cur.push({ el: heads[tt].el, clone: true }); used += heads[tt].h; }
      }
      cur.push({ el: b });
      used += H[i];
    }
    np();
    var dbg = pages.map(function (pg) { return pg.map(function (it) { return (it.clone ? 'H' : '') + H[blocks.indexOf(it.el)] + ':' + it.el.className.replace('blk ', ''); }); });
    progress(0.1);
    var shots = [];
    for (var p = 0; p < pages.length; p++) {
      var pg = d.createElement('div');
      pg.className = 'page';
      pages[p].forEach(function (it, ix) {
        var e = it.clone ? it.el.cloneNode(true) : it.el;
        if (ix === 0) e.classList.add('first');
        pg.appendChild(e);
      });
      flow.innerHTML = '';
      flow.appendChild(pg);
      var cv = await _html2canvas(pg, { scale: opts.scale || 2, backgroundColor: '#ffffff', logging: false, useCORS: false, windowWidth: m.CSSW + 40 });
      var cssH = cv.height / (opts.scale || 2), sliceH = m.PAGEH * (opts.scale || 2);
      for (var y = 0; y < cv.height; y += sliceH) {
        var hh = Math.min(sliceH, cv.height - y);
        var c2 = document.createElement('canvas');
        c2.width = cv.width; c2.height = hh;
        var cx = c2.getContext('2d');
        cx.fillStyle = '#fff'; cx.fillRect(0, 0, c2.width, hh);
        cx.drawImage(cv, 0, y, cv.width, hh, 0, 0, cv.width, hh);
        shots.push({ url: c2.toDataURL('image/jpeg', 0.9), h: hh / (opts.scale || 2) });
        c2.width = c2.height = 0;
      }
      cv.width = cv.height = 0;
      progress(0.1 + 0.8 * (p + 1) / pages.length);
      await sleep(0);
    }
    var doc = new _jsPDF({ unit: 'pt', format: opts.paper === 'a4' ? 'a4' : 'letter', compress: true });
    var S = state.S, name = wsName(S);
    var date = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
    doc.setProperties({ title: 'Risk summary - ' + name, subject: 'Excess casualty risk summary', creator: 'Risk Summary' });
    shots.forEach(function (s, i) {
      if (i) doc.addPage();
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(110, 118, 130);
      doc.text('RISK SUMMARY  |  ' + name.toUpperCase(), m.ML, 32);
      doc.text(date, m.PW - m.MR, 32, { align: 'right' });
      doc.setDrawColor(122, 31, 43); doc.setLineWidth(0.8); doc.line(m.ML, 38, m.PW - m.MR, 38);
      doc.addImage(s.url, 'JPEG', m.ML, m.MT, m.PW - m.ML - m.MR, s.h * m.K, undefined, 'FAST');
      doc.setDrawColor(217, 222, 230); doc.setLineWidth(0.5); doc.line(m.ML, m.PH - 30, m.PW - m.MR, m.PH - 30);
      doc.text('Confidential. For underwriting use.', m.ML, m.PH - 18);
      doc.text('Page ' + (i + 1) + ' of ' + shots.length, m.PW - m.MR, m.PH - 18, { align: 'right' });
    });
    progress(1);
    return { blob: doc.output('blob'), pages: shots.length, debug: dbg, pageH: m.PAGEH };
  } finally {
    // Frame is reused on subsequent exports — just clear the content.
    if (d && d.getElementById('flow')) d.getElementById('flow').innerHTML = '';
  }
}
