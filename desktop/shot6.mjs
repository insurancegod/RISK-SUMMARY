import { chromium } from 'playwright';
const b = await chromium.launch();
const m = await b.newPage({ viewport: { width: 390, height: 844 } });
await m.goto('http://localhost:1420', { waitUntil: 'networkidle' });
await m.evaluate(async () => { await import('/src/io/file-ops.js').then(x => x.loadExample()); });
await m.waitForTimeout(600);
const info = await m.evaluate(() => {
  const res = [];
  const main = document.querySelector('main');
  // walk down: find deepest elements wider than viewport whose parent is not
  const all = main.querySelectorAll('*');
  for (const el of all) {
    const cs = getComputedStyle(el);
    const mw = parseFloat(cs.minWidth) || 0;
    if (mw > 100) res.push('minWidth ' + mw + ' ' + el.tagName + '.' + String(el.className).slice(0,30));
  }
  // check kv row internals
  const row = main.querySelector('.kv .row');
  if (row) {
    const k = row.querySelector('.k'), v = row.querySelector('.v');
    res.push('row w=' + row.getBoundingClientRect().width);
    res.push('k w=' + k.getBoundingClientRect().width + ' basis=' + getComputedStyle(k).flexBasis + ' scrollW=' + k.scrollWidth);
    res.push('v w=' + v.getBoundingClientRect().width + ' scrollW=' + v.scrollWidth + ' text=' + JSON.stringify(v.textContent.slice(0,30)));
  }
  const gh = main.querySelector('.loss-group .gh');
  if (gh) res.push('gh w=' + gh.getBoundingClientRect().width + ' scrollW=' + gh.scrollWidth);
  const addbar = main.querySelector('.addbar');
  if (addbar) res.push('addbar scrollW=' + addbar.scrollWidth);
  return res;
});
console.log(info.join('\n'));
await b.close();
