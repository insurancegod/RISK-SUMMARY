#!/usr/bin/env node
// Driver for the Risk Summary desktop app.
//
// Two surfaces:
//   1. Web mode (primary harness): the same frontend served by vite at
//      :1420, driven headless via Playwright + the installed Chrome.
//      Full DOM control, screenshots, downloads, window.RS eval.
//   2. Native window (visual check): raises the Tauri app window if it is
//      running and captures it with screencapture.
//
// Usage:
//   node driver.mjs shot <file.png>            screenshot the web-mode app
//   node driver.mjs flow                        full user-journey smoke test
//   node driver.mjs eval "<js expr>"            evaluate against window.RS
//   node driver.mjs desktop-shot <file.png>     capture the native Tauri window
//
// Exit code 0 = success. `flow` prints one PASS/FAIL line per step.

import { chromium } from 'playwright';
import { execSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';

const APP_URL = 'http://localhost:1420/';
const SHOT_VP = { width: 1280, height: 900 };

/* ---------- helpers ---------- */

function sh(cmd) { return execSync(cmd, { encoding: 'utf8' }).trim(); }

async function serverUp() {
  try {
    const r = await fetch(APP_URL, { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch { return false; }
}

// Start `npm run dev` if nothing is serving :1420 yet.
async function ensureServer() {
  if (await serverUp()) return;
  const log = spawn('npm', ['run', 'dev'], {
    cwd: new URL('../../..', import.meta.url).pathname,
    detached: true, stdio: 'ignore'
  });
  log.unref();
  for (let i = 0; i < 40; i++) {
    await new Promise(r => setTimeout(r, 500));
    if (await serverUp()) return;
  }
  throw new Error('vite dev server did not come up on :1420 (see /tmp/rs-vite.log)');
}

async function openPage() {
  await ensureServer();
  const browser = await chromium.launch({ channel: 'chrome' });
  const context = await browser.newContext({ viewport: SHOT_VP, acceptDownloads: true });
  const page = await context.newPage();
  page.on('pageerror', e => console.error('PAGE ERROR:', e.message));
  await page.goto(APP_URL, { waitUntil: 'networkidle' });
  await page.waitForSelector('.tab');
  return { browser, context, page };
}

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  — ' + detail : ''));
  if (!ok) failures++;
}

/* ---------- subcommands ---------- */

async function cmdShot(file) {
  const { browser, page } = await openPage();
  await page.screenshot({ path: file, fullPage: false });
  await browser.close();
  console.log('wrote ' + file);
}

async function cmdEval(expr) {
  const { browser, page } = await openPage();
  const v = await page.evaluate(expr);
  console.log(typeof v === 'object' ? JSON.stringify(v, null, 1) : String(v));
  await browser.close();
}

async function cmdFlow() {
  const { browser, context, page } = await openPage();

  // 1. Load example data through the real UI path (File dialog -> Load example)
  await page.click('#btnFile');
  await page.waitForSelector('#dlgFile[open]');
  await page.click('#btnExample');
  await page.waitForFunction(() => document.getElementById('brandName').textContent.includes('Sample Retail'));
  check('load example via File dialog', true);

  // 2. Summary rendered with sections
  const cards = await page.locator('.card').count();
  check('summary cards rendered', cards >= 9, cards + ' cards');
  await page.screenshot({ path: '/tmp/rs-flow-summary.png' });

  // 3. Re-rate math: example sets primary 100,000 / factor 0.20 / auto 2x500 + 30% HNOA / ILF 4.00
  //    fw=20,000  autoLoad=1,300  wa=21,300  sel=21,300 x 4.00 = $85,200
  await page.click('.tab[data-tab="rerate"]');
  await page.waitForSelector('[data-out="sel"]');
  const sel = await page.locator('[data-out="sel"]').textContent();
  check('re-rate headline computes', sel.includes('$85,200'), sel.trim());
  await page.screenshot({ path: '/tmp/rs-flow-rerate.png' });

  // 4. Edit a numeric field and see the headline update live (no reload)
  //    (200,000 x 0.20 + 1,300) x 4.00 = $165,200
  await page.fill('input[data-num="rerate.primary"]', '200000');
  await page.waitForFunction(() => document.querySelector('[data-out="sel"]').textContent.includes('$165,200'));
  const sel2 = await page.locator('[data-out="sel"]').textContent();
  check('live recalc on edit', sel2.includes('$165,200'), sel2.trim());

  // 5. Persistence across reload (localStorage in web mode).
  // Wait for the debounced save to actually land (status flips to "Saved ·")
  // so the reload can't outrun it.
  await page.waitForFunction(() => (document.getElementById('status').textContent || '').startsWith('Saved'), { timeout: 5000 });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.tab');
  const brand = await page.locator('#brandName').textContent();
  check('worksheet persists across reload', brand.includes('Sample Retail'), brand.trim());
  await page.click('.tab[data-tab="rerate"]');
  const primaryVal = await page.inputValue('input[data-num="rerate.primary"]');
  check('edited value persists', primaryVal.replace(/[, ]/g, '') === '200000', primaryVal);

  // 6. PDF export produces a real PDF file via download
  await page.click('#btnPdf');
  await page.waitForSelector('#dlgPdf[open]');
  await page.click('#btnMakePdf');
  // the app renders a "Download" anchor into #pdfOut once the PDF is built
  const dlLink = page.locator('#pdfOut a[download]');
  await dlLink.waitFor({ state: 'visible', timeout: 120000 });
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    dlLink.click()
  ]);
  const pdfPath = '/tmp/rs-flow-export.pdf';
  await dl.saveAs(pdfPath);
  const head = readFileSync(pdfPath).subarray(0, 5).toString();
  const size = statSync(pdfPath).size;
  check('PDF download is a real PDF', head === '%PDF-' && size > 20000, head + ', ' + (size / 1024).toFixed(0) + ' KB');
  await page.click('#dlgPdf [data-close]');   // don't leave the modal blocking later steps

  // 7. Scenario chips: save setup, mutate ILF, apply chip, flip mode
  await page.click('.tab[data-tab="rerate"]');
  await page.waitForSelector('[data-act="chipSave"]');
  await page.click('[data-act="chipSave"]');
  await page.waitForSelector('.chip .cn');
  const chipName = await page.locator('.chip .cn').first().textContent();
  check('scenario chip saved', chipName.includes('4.00'), chipName);

  // mutate the selected ILF 4.00 -> 5.00; headline must move
  const ilfSel = await page.evaluate(() => {
    const r = RS.state.rerate;
    const idx = r.ilfs.findIndex(x => x.id === r.selIlf);
    return 'input[data-num="rerate.ilfs.' + idx + '.vals.' + r.selLimit + '"]';
  });
  await page.fill(ilfSel, '5');
  await page.waitForFunction(() => document.querySelector('[data-out="sel"]').textContent.includes('$206,500'));
  check('ILF edit moves headline', true);

  // apply the chip -> rating setup returns to ILF 4.00 (primary stays 200,000)
  await page.click('.chip .cn');
  await page.waitForFunction(() => document.querySelector('[data-out="sel"]').textContent.includes('$165,200'));
  check('chip apply restores scenario', true);

  // flip mode shows every scenario priced against current account facts
  await page.click('[data-act="chipFlip"]');
  await page.waitForSelector('.flipstrip');
  const strip = await page.locator('.flipstrip').textContent();
  check('flip mode lists scenario prices', strip.includes('$165,200'), strip.slice(0, 60));

  // print scenario table: custom-scope print pipeline (window.print() is a
  // no-op headless; assert the print host got the composed table)
  await page.click('[data-act="chipPrint"]');
  await page.waitForFunction(() => {
    const p = document.getElementById('printArea');
    return p && p.innerHTML.includes('Scenario comparison');
  }, { timeout: 5000 });
  const printTxt = await page.evaluate(() => document.getElementById('printArea').textContent);
  check('scenario table print scope built', printTxt.includes('$165,200'), printTxt.slice(0, 60));

  // 8. Book Memory — seeded corpus + STRICT scope tests
  // Seed a second worksheet with in-scope content (SIC + exposures) directly
  // into localStorage (web mode), then reload so the index picks it up.
  await page.evaluate(() => {
    const ws = {
      v: 1, id: 'seedacct', created: Date.now(), updated: Date.now(),
      header: [
        { id: 'sh1', k: 'Account', v: 'Seeded Co.' },
        { id: 'sh2', k: 'SIC code classification', v: '5411 Grocery stores' }
      ],
      sections: [
        { id: 'ss1', type: 'twocol', title: 'Exposures - controls', lt: 'Exposures', rt: 'Controls',
          left: '<ul><li>Premises slip and fall exposure from wet floors near dairy cases</li><li>Products liability from private label goods</li></ul>',
          right: '' }
      ],
      rerate: {}, sheets: {}
    };
    localStorage.setItem('rs.v1.ws.seedacct', JSON.stringify(ws));
    const ix = JSON.parse(localStorage.getItem('rs.v1.index') || '[]');
    ix.unshift({ id: 'seedacct', name: 'Seeded Co.', updated: Date.now() });
    localStorage.setItem('rs.v1.index', JSON.stringify(ix));
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.tab');
  // flip mode was toggled on in step 7 — it must survive the reload
  await page.click('.tab[data-tab="rerate"]');
  check('flip mode persists across reload', (await page.locator('.flipstrip').count()) > 0);
  await page.click('.tab[data-tab="summary"]');
  await page.waitForTimeout(700);   // let the memory index build

  // POSITIVE: typing into the Exposures field suggests from the seeded corpus
  const expSel = await page.evaluate(() => {
    const i = RS.state.sections.findIndex(s => /exposure/i.test(s.title || ''));
    return '[data-rich="sections.' + i + '.left"]';
  });
  await page.click(expSel);
  await page.type(expSel, 'premises slip and fall exposure', { delay: 12 });
  await page.waitForSelector('#memDrop:not(.hide)', { timeout: 6000 });
  const dropText = await page.locator('#memDrop').textContent();
  check('book memory suggests from seeded corpus', dropText.includes('Seeded Co.'), dropText.slice(0, 70));

  // NEGATIVE 1: operations overview must NEVER suggest (out of scope)
  await page.keyboard.press('Escape');
  const opsSel = await page.evaluate(() => {
    const i = RS.state.sections.findIndex(s => /operations/i.test(s.title || ''));
    return '[data-rich="sections.' + i + '.html"]';
  });
  await page.click(opsSel);
  await page.type(opsSel, 'premises slip and fall exposure', { delay: 12 });
  await page.waitForTimeout(800);
  const opsVisible = (await page.locator('#memDrop').count()) > 0 && await page.locator('#memDrop').isVisible();
  check('SCOPE: no suggestions in operations overview', !opsVisible);

  // NEGATIVE 2: account name field must NEVER suggest (out of scope)
  await page.click('[data-txt="header.0.v"]');
  await page.type('[data-txt="header.0.v"]', 'grocery stores', { delay: 12 });
  await page.waitForTimeout(800);
  const acctVisible = (await page.locator('#memDrop').count()) > 0 && await page.locator('#memDrop').isVisible();
  check('SCOPE: no suggestions in account field', !acctVisible);

  // POSITIVE 2: SIC field suggests past values; Tab inserts (replaces)
  await page.click('[data-txt="header.6.v"]');
  await page.type('[data-txt="header.6.v"]', '5411 Gro', { delay: 12 });
  await page.waitForSelector('#memDrop:not(.hide)', { timeout: 6000 });
  await page.keyboard.press('Tab');
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-txt="header.6.v"]');
    return el && el.innerText.trim() === '5411 Grocery stores';
  }, { timeout: 3000 });
  check('SIC suggestion inserts on Tab', true);

  // 8b. Worksheet carries the vault reference list (plan F4)
  const hasAttField = await page.evaluate(() => Array.isArray(RS.state.attachment_ids));
  check('worksheet carries attachment_ids reference list', hasAttField);

  // 8c. Renewal pairing (Time Machine link) via the File dialog picker
  await page.click('#btnFile');
  await page.waitForSelector('#dlgFile[open]');
  await page.click('#btnRenewal');
  await page.waitForSelector('[data-rn="seedacct"]');
  await page.click('[data-rn="seedacct"]');
  await page.waitForFunction(() => RS.state.renewal_of === 'seedacct', { timeout: 3000 });
  check('renewal link set via picker', true);
  await page.click('#btnRenewal');
  await page.waitForSelector('#rnClear');
  const noteTxt = await page.locator('#renewalNote').textContent();
  check('renewal note shows parent name', noteTxt.includes('Seeded Co.'), noteTxt);
  await page.click('#rnClear');
  await page.waitForFunction(() => RS.state.renewal_of === '', { timeout: 3000 });
  check('renewal link cleared', true);
  await page.click('#dlgFile [data-close]');

  // 9. Time Machine — structural diff engine (pure JS, testable in web mode)
  const diffOut = await page.evaluate(async () => {
    const m = await import('/src/core/diff.js');
    const old = {
      header: [{ id: 'h1', k: 'Account', v: 'Acme' }],
      sections: [
        { id: 's1', type: 'rich', title: 'Overview', html: '<p>Regional carrier with a private fleet.</p>' },
        { id: 's2', type: 'losses', title: 'Loss history',
          groups: [{ id: 'g1', name: 'CGL', rows: [{ id: 'r1', year: '24-25', html: '<p>1 claim</p>' }] }] }
      ],
      rerate: {
        primary: 100000, hnoaPct: 30, hnoaBasis: 'auto',
        factors: [{ id: 'f1', label: 'Min', value: 0.12 }],
        ilfs: [{ id: 'i1', label: 'Min ILF', vals: { L1: 3 } }],
        limits: [{ id: 'L1', label: '15M', actual: null }], autoClasses: []
      }
    };
    const now = JSON.parse(JSON.stringify(old));
    now.header[0].v = 'Acme Trucking Inc';
    now.sections[0].html = '<p>Regional carrier with a private fleet of 40 tractors.</p>';
    now.sections.push({ id: 's3', type: 'rich', title: 'Cyber exclusion review', html: '<p>New section.</p>' });
    now.sections[1].groups[0].rows[0].html = '<p>2 claims</p>';
    now.rerate.primary = 120000;
    const d = m.diffWorksheets(old, now);
    return {
      header: d.header.length,
      kinds: d.sections.map(s => s.kind).sort().join(','),
      losses: d.losses.length,
      rerate: d.rerate.map(x => x.field).join(','),
      severity: d.severity
    };
  });
  check('diff: header change detected', diffOut.header === 1, JSON.stringify(diffOut));
  check('diff: added + content sections', diffOut.kinds === 'added,content', diffOut.kinds);
  check('diff: loss change detected', diffOut.losses === 1);
  check('diff: rerate primary change', diffOut.rerate.includes('Primary premium'), diffOut.rerate);
  check('diff: severity red when losses change', diffOut.severity === 'red', diffOut.severity);

  // 10. Vault — desktop-only (SQLite + filesystem); button hidden in browser mode
  const vaultHidden = !(await page.locator('#btnVault').isVisible());
  check('vault button hidden in browser mode', vaultHidden);
  check('desktop-only note explains hidden vault/history', await page.locator('#desktopOnlyNote').isVisible());

  // 11. Dictation — UI presence + graceful browser-mode behavior.
  // Headless Chrome has no mic; the audio/transcription path is covered by
  // the cargo test (src-tauri: dictate::tests::transcribes_speech_fixture).
  const micCount = await page.locator('[data-mic]').count();
  check('mic buttons render (sections + account fields)', micCount >= 10, micCount + ' mic buttons');
  await page.click('[data-mic]');
  await page.waitForFunction(() => document.getElementById('toast').classList.contains('on'), { timeout: 4000 });
  const toastTxt = await page.locator('#toast').textContent();
  check('browser mode: mic click explains desktop-only', /desktop/i.test(toastTxt), toastTxt);

  // 12. Always-accessible controls: format-bar mic + drag-to-reorder
  check('format-bar dictation mic present', (await page.locator('#fmtMic').count()) === 1);
  await page.click('#fmtMic');
  await page.waitForFunction(() => document.getElementById('toast').classList.contains('on'), { timeout: 4000 });
  const barToast = await page.locator('#toast').textContent();
  check('format-bar mic explains desktop-only in browser mode', /desktop/i.test(barToast), barToast);

  // drag section 0 by its grip onto section 2 (upper half) -> [1,2,0,...]
  const t0 = await page.evaluate(() => RS.state.sections.map(s => s.title));
  const secCards = page.locator('#main .card[data-sec]:not([data-sec="acct"])');
  await secCards.nth(0).locator('[data-grip]').dragTo(secCards.nth(2), { targetPosition: { x: 60, y: 8 } });
  // upper-half drop on card 2 inserts section 0 at index 1: [1,0,2,…]
  await page.waitForFunction((first) => RS.state.sections[1] && RS.state.sections[1].title === first, t0[0], { timeout: 4000 });
  const t1 = await page.evaluate(() => RS.state.sections.map(s => s.title));
  // upper-half drop on card 2 inserts section 0 *before* it: [1,0,2,…]
  check('drag grip reorders sections', t1[0] === t0[1] && t1[1] === t0[0] && t1[2] === t0[2], t1.slice(0, 3).join(' | '));
  // and Cmd+Z puts it back
  await page.keyboard.press('Meta+z');
  await page.waitForFunction((first) => RS.state.sections[0] && RS.state.sections[0].title === first, t0[0], { timeout: 4000 });
  check('reorder is undoable', true);

  // 13. Table selection, clipboard, moves, paste cleanup
  await page.click('.tab[data-tab="pricing"]');
  await page.waitForSelector('table.grid td.plain');
  await page.click('td.gut[data-gut="1"]');          // row-number gutter = select row
  await page.waitForSelector('#seltbar:not(.hide)');
  const selTxt = await page.locator('#seltbar').textContent();
  check('row gutter selects row + toolbar appears', /Row 2/.test(selTxt), selTxt.slice(0, 40));

  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost:1420' });
  await page.evaluate(() => document.execCommand('copy'));
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  check('selected row copies as TSV', clip.split('\n').length === 1 && clip.split('\t').length >= 5, clip.slice(0, 50));

  const rowsBefore = await page.evaluate(() => RS.state.sheets.pricing.rows.map(r => Object.values(r.cells)[0]).join('|'));
  await page.click('#seltbar [data-sact="rowUp"]');
  await page.waitForFunction((b) => RS.state.sheets.pricing.rows.map(r => Object.values(r.cells)[0]).join('|') !== b, rowsBefore);
  check('selected row moves up', true);

  // CSV paste into a table cell (quoted field with an embedded comma)
  await page.evaluate(() => {
    const cell = document.querySelector('td.plain[data-cell]');
    const dt = new DataTransfer();
    dt.setData('text/plain', 'alpha,beta\n"gamma,inc",delta');
    cell.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  const csvVals = await page.evaluate(() => {
    const v = r => Object.values(r.cells);
    return v(RS.state.sheets.pricing.rows[0]).slice(0, 2).join('/') + '/' +
           v(RS.state.sheets.pricing.rows[1]).slice(0, 2).join('/');
  });
  check('CSV paste into table (quoted fields)', csvVals === 'alpha/beta/gamma,inc/delta', csvVals);

  // column select via letter + move right
  await page.click('th.colh[data-hcol="0"]');
  await page.waitForFunction(() => /Column A/.test((document.querySelector('#selLabel') || {}).textContent || ''), { timeout: 3000 });
  const colsBefore = await page.evaluate(() => RS.state.sheets.pricing.cols.map(c => c.label).join('|'));
  await page.click('#seltbar [data-sact="colRight"]');
  await page.waitForFunction((b) => RS.state.sheets.pricing.cols.map(c => c.label).join('|') !== b, colsBefore);
  check('column letter selects + moves right', true);
  await page.click('#seltbar [data-sact="clear"]');
  await page.waitForFunction(() => document.getElementById('seltbar').classList.contains('hide'));
  check('selection clears', true);

  // PDF-style wrapped plain text pasted into a rich field unwraps to prose
  await page.click('.tab[data-tab="summary"]');
  const rich = '[data-rich="sections.0.html"]';
  await page.click(rich);
  await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    const dt = new DataTransfer();
    dt.setData('text/plain', 'Regional carrier with a\nprivate fleet of forty tractors operating\nacross three states.');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, rich);
  const richTxt = await page.locator(rich).innerText();
  check('wrapped PDF paste unwraps to prose', richTxt.includes('a private fleet') && !richTxt.includes('with a\n'), richTxt.slice(0, 60));

  await browser.close();
  console.log(failures ? '\n' + failures + ' STEP(S) FAILED' : '\nALL STEPS PASSED');
  process.exit(failures ? 1 : 0);
}

function cmdDesktopShot(file) {
  let bounds;
  try {
    bounds = sh(`osascript -e 'tell application "System Events" to tell (first process whose name contains "risk-summary") to get {position, size} of front window'`);
  } catch {
    console.error('Native app is not running. Start it with: cd desktop && npm run tauri dev');
    process.exit(1);
  }
  const [x, y, w, h] = bounds.split(',').map(s => parseInt(s, 10));
  // clip to screen so screencapture never grabs outside the display
  const scr = sh(`osascript -e 'tell application "Finder" to get bounds of window of desktop'`).split(', ').map(Number);
  const sw = scr[2] - scr[0], shh = scr[3] - scr[1];
  const cx = Math.max(x, scr[0]), cy = Math.max(y, scr[1] + 25);
  const cw = Math.min(w, scr[0] + sw - cx), ch = Math.min(h, scr[1] + shh - cy);
  sh(`osascript -e 'tell application "System Events" to tell (first process whose name contains "risk-summary") to set frontmost to true'`);
  return new Promise(resolve => setTimeout(() => {
    sh(`screencapture -x -R${cx},${cy},${cw},${ch} "${file}"`);
    console.log('wrote ' + file + '  (' + cw + 'x' + ch + ' from window at ' + x + ',' + y + ')');
    resolve();
  }, 700));
}

/* ---------- main ---------- */

const [cmd, ...args] = process.argv.slice(2);
try {
  if (cmd === 'shot') await cmdShot(args[0]);
  else if (cmd === 'flow') await cmdFlow();
  else if (cmd === 'eval') await cmdEval(args[0]);
  else if (cmd === 'desktop-shot') await cmdDesktopShot(args[0]);
  else {
    console.log('usage: driver.mjs <shot|flow|eval|desktop-shot> [args]');
    process.exit(cmd ? 1 : 0);
  }
} catch (e) {
  console.error('ERROR:', e.message);
  process.exit(1);
}
