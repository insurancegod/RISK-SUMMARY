import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto('http://localhost:1420', { waitUntil: 'networkidle' });
await p.evaluate(async () => { await import('/src/io/file-ops.js').then(m => m.loadExample()); });
await p.waitForTimeout(1000);
const tabs = ['Summary','Re-rate','Pricing','Schedule','Auto','Loss history','Named insureds'];
for (const t of tabs) {
  await p.click(`.tab:has-text("${t}")`).catch(()=>{});
  await p.waitForTimeout(500);
  const name = t.replace(/\W+/g,'');
  await p.screenshot({ path: `/tmp/tab-${name}.png` });
  await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await p.waitForTimeout(300);
  await p.screenshot({ path: `/tmp/tab-${name}-b.png` });
  await p.evaluate(() => window.scrollTo(0, 0));
}
await b.close();
console.log('done');
