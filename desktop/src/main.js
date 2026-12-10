// Bootstrap: load storage, restore prefs and the current worksheet,
// wire every interaction, render.

import './style.css';
import { initStorage, getMeta, flushMeta, isTauri } from './io/storage.js';
import { state, saveNow, flushPending, updateBrand, setStatus } from './core/state.js';
import { newWorksheet, wsName } from './core/defaults.js';
import { calc } from './core/calc.js';
import { sanitize } from './core/sanitize.js';
import { esc, money, pct, findById } from './core/utils.js';
import { render, setTab, wireTabs, TABS } from './views/tabs.js';
import { wireSectionDrag } from './views/summary.js';
import { SHEETS } from './views/sheets.js';
import { wireInputEvents, wireShortcuts } from './ui/inputs.js';
import { wireSelection, selInfo } from './ui/selection.js';
import { wireActionClicks } from './actions.js';
import { wireFormatBar } from './ui/formatbar.js';
import { wireModals, openDlg, closeDlg } from './ui/modal.js';
import { wireDialogs, applyPrefs } from './ui/dialogs.js';
import { rebuildIndex, setGetters } from './core/memory.js';
import { IN_SCOPE } from './core/memory.js';
import { wireVault } from './core/vault.js';
import { wireDictation, isRecording } from './core/dictation.js';
import { wireFormulas } from './views/formulas.js';
import { toast } from './ui/toast.js';
import { loadWorksheetMigrated, fileBase } from './io/file-ops.js';
import { wirePdfDialog } from './pdf/dialog.js';

async function boot() {
  await initStorage();

  // Restore prefs, saved re-rate defaults, collapsed cards.
  try { const p = JSON.parse(await getMeta('prefs') || 'null'); if (p) state.prefs = p; } catch (e) { }
  try { state.myDefaults = JSON.parse(await getMeta('mydefaults') || 'null'); } catch (e) { }
  try { state.collapsed = new Set(JSON.parse(await getMeta('collapsed') || '[]')); } catch (e) { }
  applyPrefs();

  // Restore last tab and current worksheet (or start a new one).
  const lt = await getMeta('lasttab');
  if (lt && TABS.some(function (t) { return t[0] === lt; })) state.curTab = lt;
  state.flip = (await getMeta('flip')) === '1';

  const curId = await getMeta('current');
  let ws = curId ? await loadWorksheetMigrated(curId) : null;
  state.S = ws || newWorksheet(state.myDefaults);
  await saveNow();
  updateBrand();
  render();

  // Wire everything.
  wireTabs();
  wireInputEvents();
  wireShortcuts();
  wireSelection();
  wireActionClicks();
  wireFormatBar();
  wireModals();
  wireDialogs();
  wirePdfDialog();
  wireVault();
  wireDictation();
  wireSectionDrag();
  wireFormulas();

  // Book Memory: context getters + initial corpus build (fire-and-forget).
  setGetters(function () {
    const sic = (state.S.header || []).filter(function (h) { return IN_SCOPE.header(h.k); })[0];
    return { currentSic: sic ? sic.v : '', wsId: state.S.id };
  });
  rebuildIndex();

  // Flush pending saves and batched meta when the window goes away.
  window.addEventListener('pagehide', function () { saveNow(); flushMeta(); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') { saveNow(); flushMeta(); }
  });
  // Blur (alt-tab, click another window) can precede close on some platforms;
  // flush there too so a quick exit can't outrun the 300ms debounce.
  window.addEventListener('blur', function () { flushPending(); flushMeta(); });

  // Tauri: force the pending save to land before the window actually closes.
  // The handler is awaited by Tauri, so the SQLite write completes first.
  if (isTauri) {
    import('@tauri-apps/api/window').then(function (m) {
      return m.getCurrentWindow().onCloseRequested(async function () {
        await saveNow();
        await flushMeta();
      });
    }).catch(function () { /* pagehide/blur still cover browser mode */ });
  }

  // Compatibility surface for tests/debugging (mirrors the web build's window.RS).
  window.RS = {
    get tab() { return state.curTab; },
    get state() { return state.S; },
    set state(v) { state.S = v; saveNow(); render(); updateBrand(); },
    calc: calc, render: render, setTab: setTab, sanitize: sanitize,
    money: money, pct: pct, prefs: function () { return state.prefs; },
    SHEETS: SHEETS, TABS: TABS, esc: esc, findById: findById,
    toast: toast, openDlg: openDlg, closeDlg: closeDlg,
    fileBase: fileBase, wsName: wsName, isRecording: isRecording,
    selInfo: selInfo
  };
}

boot().catch(function (e) {
  console.error(e);
  setStatus('Startup error: ' + (e && e.message || e));
});
