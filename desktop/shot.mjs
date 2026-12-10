import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto('http://localhost:1420', { waitUntil: 'networkidle' });
await p.waitForTimeout(800);
// load example data if possible
try {
  const btn = await p.$('[data-act="loadExample"], text=/example/i');
  if (btn) { await btn.click(); await p.waitForTimeout(1200); }
} catch {}
await p.screenshot({ path: '/tmp/rs-top.png' });
await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
await p.waitForTimeout(400);
await p.screenshot({ path: '/tmp/rs-bottom.png' });
// list tabs
const tabs = await p.$$eval('.tab', els => els.map(e => e.textContent.trim()));
console.log('TABS:', JSON.stringify(tabs));
await b.close();
