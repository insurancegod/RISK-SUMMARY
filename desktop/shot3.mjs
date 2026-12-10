import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto('http://localhost:1420', { waitUntil: 'networkidle' });
await p.evaluate(async () => { await import('/src/io/file-ops.js').then(m => m.loadExample()); });
await p.waitForTimeout(800);
// File dialog
await p.click('#btnFile'); await p.waitForTimeout(400);
await p.screenshot({ path: '/tmp/dlg-file.png' });
await p.keyboard.press('Escape'); await p.waitForTimeout(300);
// Style dialog
await p.click('#btnStyle'); await p.waitForTimeout(400);
await p.screenshot({ path: '/tmp/dlg-style.png' });
await p.keyboard.press('Escape'); await p.waitForTimeout(300);
// PDF dialog
await p.click('#btnPdf'); await p.waitForTimeout(400);
await p.screenshot({ path: '/tmp/dlg-pdf.png' });
await p.keyboard.press('Escape'); await p.waitForTimeout(300);
// shortcuts dialog
await p.keyboard.press('Meta+/').catch(()=>{});
await p.waitForTimeout(400);
await p.screenshot({ path: '/tmp/dlg-keys.png' });
await p.keyboard.press('Escape');
// title focus jitter check
const before = await p.evaluate(() => { const t = document.querySelector('.card-h .title'); const r = t.getBoundingClientRect(); return r.x; });
await p.evaluate(() => document.querySelector('.card-h .title').focus());
await p.waitForTimeout(200);
const after = await p.evaluate(() => { const t = document.querySelector('.card-h .title'); const r = t.getBoundingClientRect(); return r.x; });
console.log('title x before/after focus:', before, after);
await p.screenshot({ path: '/tmp/title-focus.png', clip: {x:340,y:360,width:780,height:80} });
await b.close();
