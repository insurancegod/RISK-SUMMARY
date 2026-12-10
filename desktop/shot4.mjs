import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto('http://localhost:1420', { waitUntil: 'networkidle' });
await p.click('#btnStyle'); await p.waitForTimeout(300);
const ff = await p.evaluate(() => getComputedStyle(document.querySelector('.serif-label')).fontFamily);
console.log('serif-label font:', ff);
await p.keyboard.press('Escape');
// mobile
const m = await b.newPage({ viewport: { width: 390, height: 844 } });
await m.goto('http://localhost:1420', { waitUntil: 'networkidle' });
await m.evaluate(async () => { await import('/src/io/file-ops.js').then(x => x.loadExample()); });
await m.waitForTimeout(800);
await m.screenshot({ path: '/tmp/mobile-top.png' });
await b.close();
