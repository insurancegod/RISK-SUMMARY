import { chromium } from 'playwright';
const b = await chromium.launch();
const m = await b.newPage({ viewport: { width: 390, height: 844 } });
await m.goto('http://localhost:1420', { waitUntil: 'networkidle' });
await m.evaluate(async () => { await import('/src/io/file-ops.js').then(x => x.loadExample()); });
await m.waitForTimeout(600);
const info = await m.evaluate(() => {
  const out = { scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth, wide: [] };
  document.querySelectorAll('*').forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.right > window.innerWidth + 1 && r.width > 40) {
      out.wide.push(el.tagName + '.' + (el.className && el.className.baseVal !== undefined ? '' : String(el.className).slice(0,40)) + ' w=' + Math.round(r.width) + ' right=' + Math.round(r.right));
    }
  });
  out.wide = out.wide.slice(0, 25);
  return out;
});
console.log(JSON.stringify(info, null, 1));
await b.close();
