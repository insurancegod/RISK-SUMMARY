import { chromium } from 'playwright';
const b = await chromium.launch();
const m = await b.newPage({ viewport: { width: 390, height: 844 } });
await m.goto('http://localhost:1420', { waitUntil: 'networkidle' });
await m.evaluate(async () => { await import('/src/io/file-ops.js').then(x => x.loadExample()); });
await m.waitForTimeout(600);
const probe = async (css) => m.evaluate((css) => {
  const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s);
  const w = document.documentElement.scrollWidth;
  s.remove();
  return w;
}, css);
console.log('base', await m.evaluate(() => document.documentElement.scrollWidth));
console.log('kv hidden', await probe('.kv{display:none!important}'));
console.log('card-h hidden', await probe('.card-h{display:none!important}'));
console.log('addbar hidden', await probe('.addbar{display:none!important}'));
console.log('rt hidden', await probe('.rt{display:none!important}'));
console.log('lrow hidden', await probe('.lrow{display:none!important}'));
console.log('gh hidden', await probe('.gh{display:none!important}'));
console.log('title nowrap?', await m.evaluate(() => {
  const t = document.querySelector('.card-h .title');
  return getComputedStyle(t).whiteSpace + ' minW=' + getComputedStyle(t).minWidth;
}));
await b.close();
