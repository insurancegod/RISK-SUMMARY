// Structural edit actions driven by [data-act] buttons: sections, rows,
// columns, factors, ILFs, limits, reset/defaults, auto-count apply.

import { state, changed, toggleCollapsed } from './core/state.js';
import { $$, clone, uid, pad2, selectAll, findById } from './core/utils.js';
import { FACTORY_RERATE, table, yrs } from './core/defaults.js';
import { scenarioSetup } from './core/calc.js';
import { snapshot, popSnapshot } from './core/undo.js';
import { render } from './views/tabs.js';
import { patchSection } from './views/summary.js';
import { scenarioTableHtml } from './views/rerate.js';
import { preparePrint } from './pdf/print.js';
import { toast } from './ui/toast.js';
import { setMeta, setMetaDebounced } from './io/storage.js';

// path helper (operates on the current worksheet)
function getP(path) { return path.split('.').reduce(function (o, k) { return o == null ? o : o[k]; }, state.S); }

function closeSecMenus() {
  document.querySelectorAll('.secmenu.open').forEach(function (w) {
    w.classList.remove('open');
    var b = w.querySelector('[data-secmenu-btn]');
    if (b) b.setAttribute('aria-expanded', 'false');
    var d = w.querySelector('[data-secdel].arm');
    if (d) { d.classList.remove('arm'); d.textContent = 'Remove'; }
  });
}

export function wireActionClicks() {
  // Section-title edit convention (comment 4): the title is contenteditable
  // and stretches across the header bar, and the whole bar is the collapse
  // target. Convention: single click collapses/expands; a click on the
  // ALREADY-FOCUSED title places the caret for renaming. Focus is suppressed
  // on mousedown over an unfocused title (the browser would otherwise focus
  // it before the click handler runs); the Account card is exempt.
  document.addEventListener('mousedown', function (e) {
    if (e.button !== 0) return;
    var t = e.target.closest && e.target.closest('.card-h .title');
    if (!t) return;
    var card = t.closest('.card');
    // only section cards participate in the collapse convention; static
    // card titles (Re-rate/Sheets) keep native focus/text-selection
    if (!card || !card.dataset.sec || card.dataset.sec === 'acct') return;
    if (document.activeElement !== t) e.preventDefault();
  }, true);

  document.addEventListener('click', function (e) {
    // collapse toggle on any card chevron
    var cc = e.target.closest('[data-collapse]');
    if (cc) {
      toggleCollapsed(cc.dataset.collapse);
      var card = cc.closest('.card');
      if (card) card.classList.toggle('collapsed');
      return;
    }

    // Section ⋯ menu: open/close the popover, and the inline two-step Remove.
    var mb = e.target.closest('[data-secmenu-btn]');
    if (mb) {
      var wrap = mb.closest('.secmenu');
      var willOpen = !wrap.classList.contains('open');
      closeSecMenus();
      if (willOpen) { wrap.classList.add('open'); mb.setAttribute('aria-expanded', 'true'); }
      e.stopPropagation();
      return;
    }

    // Click anywhere on a section header bar to collapse/expand (comment 4).
    // The title is contenteditable and stretches across the bar: click on the
    // unfocused title collapses and focuses it (so Cmd+Shift+↑/↓ keep
    // targeting this section); a click on the focused title either edits it
    // (expanded) or expands the card (collapsed). Grip, ⋯ menu, and open
    // popover keep their own behaviors.
    var hdr = e.target.closest('.card-h');
    if (hdr && !e.target.closest('[data-grip], [data-secmenu], .secmenu-pop')) {
      var card = hdr.closest('.card');
      var secId = card && card.dataset.sec;
      if (secId && secId !== 'acct') {
        var t = e.target.closest('.title');
        if (t && document.activeElement === t) {
          if (card.classList.contains('collapsed')) {
            toggleCollapsed(secId);
            card.classList.remove('collapsed');
          }
          return;   // expanded + focused: let the click place the caret for rename
        }
        toggleCollapsed(secId);
        card.classList.toggle('collapsed');
        if (t) t.focus({ preventScroll: true });   // keep the keyboard path targeting this section
        return;
      }
    }
    var del = e.target.closest('[data-secdel]');
    if (del) {
      // First click arms the confirm; a second click on the same button removes.
      if (!del.classList.contains('arm')) {
        del.classList.add('arm');
        del.textContent = 'Confirm removal?';
        return;
      }
      // routed through the normal dispatcher so snapshot/undo behave like any structural edit
      var i = del.dataset.secdel;
      var fake = document.createElement('button');
      fake.dataset.act = 'secDel'; fake.dataset.i = i;
      fake.style.display = 'none';
      document.body.appendChild(fake);
      fake.click();
      fake.remove();
      closeSecMenus();
      e.stopPropagation();
      return;
    }
    // Any click outside an open menu closes it.
    if (!e.target.closest('.secmenu')) closeSecMenus();

    var b = e.target.closest('[data-act]');
    if (!b) return;
    var a = b.dataset.act, i = +b.dataset.i, p = b.dataset.path;
    const S = state.S, r = S.rerate;

    const acts = {
      secUp: function () { if (i > 0) { var s = S.sections.splice(i, 1)[0]; S.sections.splice(i - 1, 0, s); } },
      secDown: function () { if (i < S.sections.length - 1) { var s = S.sections.splice(i, 1)[0]; S.sections.splice(i + 1, 0, s); } },
      secDel: function () { S.sections.splice(i, 1); },
      secDup: function () {
        var s = S.sections[i];
        if (!s) return false;
        var c = clone(s);
        c.id = uid();
        c.title = (s.title || 'Section') + ' (copy)';
        if (c.groups) c.groups.forEach(function (g) { g.id = uid(); g.rows.forEach(function (rr) { rr.id = uid(); }); });
        if (c.rows) c.rows.forEach(function (rr) { rr.id = uid(); });
        if (c.cols) c.cols.forEach(function (cc2) { cc2.id = uid(); });
        S.sections.splice(i + 1, 0, c);
      },
      secAdd: function () {
        var t = b.dataset.type, s = { id: uid(), type: t, title: 'New section' };
        if (t === 'rich') s.html = '';
        if (t === 'twocol') { s.lt = 'Left'; s.rt = 'Right'; s.left = ''; s.right = ''; }
        if (t === 'kv') s.rows = [{ id: uid(), k: 'Field', v: '' }];
        if (t === 'table') s.table = table(['Column 1', 'Column 2', 'Column 3'], [['', '', '']]);
        S.sections.push(s);
        setTimeout(function () {
          var c = $$('.card');
          c = c[c.length - 1];
          if (c) {
            c.scrollIntoView({ behavior: 'smooth', block: 'center' });
            var tt = c.querySelector('.title');
            if (tt) { tt.focus(); selectAll(tt); }
          }
        }, 30);
      },
      kvAdd: function () { getP(p).push({ id: uid(), k: 'Field', v: '' }); },
      kvDel: function () { getP(p).splice(i, 1); },
      yrAdd: function () {
        var g = getP(p), last = g.rows[g.rows.length - 1], y = '';
        if (last) { var m = /^(\d{2})-(\d{2})$/.exec(last.year.trim()); if (m) y = pad2(+m[1] + 1) + '-' + pad2(+m[2] + 1); }
        g.rows.push({ id: uid(), year: y, html: '' });
      },
      yrDel: function () { getP(p).rows.splice(i, 1); },
      grpAdd: function () { var s = getP(p); s.groups.push({ id: uid(), name: 'AUTO', rows: yrs() }); },
      grpDel: function () { var s = getP(p); if (!confirm('Remove ' + s.groups[i].name + ' loss years?')) return false; s.groups.splice(i, 1); },
      rowAdd: function () { var t = getP(p), o = { id: uid(), cells: {} }; t.cols.forEach(function (c) { o.cells[c.id] = ''; }); t.rows.push(o); },
      rowDel: function () { getP(p).rows.splice(i, 1); },
      colAdd: function () { var t = getP(p); t.cols.push({ id: uid(), label: 'New column' }); },
      colDel: function () { var t = getP(p); if (t.cols.length < 2) return false; if (!confirm('Remove column "' + t.cols[i].label + '"?')) return false; t.cols.splice(i, 1); },
      facAdd: function () { r.factors.push({ id: uid(), label: 'Factor ' + (r.factors.length + 1), value: null }); },
      facDel: function () { if (r.factors.length < 2) return false; var f = r.factors.splice(i, 1)[0]; if (r.selFactor === f.id) r.selFactor = r.factors[r.factors.length - 1].id; },
      acAdd: function () { r.autoClasses.push({ id: uid(), label: 'Class', count: null, rate: null }); },
      acDel: function () { r.autoClasses.splice(i, 1); },
      ilfAdd: function () { var o = { id: uid(), label: 'ILF ' + (r.ilfs.length + 1), vals: {} }; r.limits.forEach(function (l) { o.vals[l.id] = null; }); r.ilfs.push(o); },
      ilfDel: function () { if (r.ilfs.length < 2) return false; var x = r.ilfs.splice(i, 1)[0]; if (r.selIlf === x.id) r.selIlf = r.ilfs[r.ilfs.length - 1].id; },
      limAdd: function () { var l = { id: uid(), label: 'New limit', actual: null }; r.limits.push(l); r.ilfs.forEach(function (il) { il.vals[l.id] = null; }); },
      limDel: function () {
        if (r.limits.length < 2) return false;
        var l = r.limits[i];
        if (!confirm('Remove the ' + l.label + ' column?')) return false;
        r.limits.splice(i, 1);
        r.ilfs.forEach(function (il) { delete il.vals[l.id]; });
        if (r.selLimit === l.id) r.selLimit = r.limits[0].id;
      },
      rrReset: function () {
        var md = state.myDefaults;
        var useMine = md && confirm('Reset to your saved defaults? Choose Cancel for the original template factors.');
        var d = clone(useMine ? md : FACTORY_RERATE());
        if (!useMine && !confirm('Reset factors, ILFs, limits, HNOA and auto rates to the original template values? Primary premium and auto counts stay.')) return false;
        d.primary = r.primary; d.primaryLabel = r.primaryLabel;
        d.autoClasses.forEach(function (a) {
          var m = r.autoClasses.filter(function (x) { return x.label.toLowerCase() === a.label.toLowerCase(); })[0];
          if (m) a.count = m.count;
        });
        S.rerate = d;
        toast('Rating setup reset');
      },
      rrSaveDefaults: function () {
        var d = clone(r);
        d.primary = null;
        d.limits.forEach(function (l) { l.actual = null; });
        d.autoClasses.forEach(function (a) { a.count = null; });
        state.myDefaults = d;
        setMeta('mydefaults', JSON.stringify(d));
        toast('Saved. New worksheets start with this setup.');
        return false;
      },
      chipSave: function () {
        var I = r.ilfs[findById(r.ilfs, r.selIlf)];
        var L = r.limits[findById(r.limits, r.selLimit)];
        var v = I && L ? I.vals[L.id] : null;
        var name = (v == null ? 'Scenario' : v.toFixed(2)) + (L ? ' · ' + L.label : '');
        if (!r.scenarios) r.scenarios = [];
        r.scenarios.push({
          id: uid(), name: name,
          factors: r.factors.map(function (f) { return { id: f.id, value: f.value }; }),
          ilfs: r.ilfs.map(function (il) { return { id: il.id, vals: clone(il.vals || {}) }; }),
          autos: r.autoClasses.map(function (a) { return { id: a.id, rate: a.rate }; }),
          hnoaPct: r.hnoaPct, hnoaBasis: r.hnoaBasis,
          selFactor: r.selFactor, selIlf: r.selIlf, selLimit: r.selLimit
        });
        toast('Scenario saved: ' + name);
      },
      chipApply: function () {
        var sc = (r.scenarios || [])[i];
        if (!sc) return false;
        var o = scenarioSetup(r, sc);
        r.factors = o.factors;
        r.ilfs = o.ilfs;
        r.autoClasses = o.autoClasses;
        r.hnoaPct = o.hnoaPct; r.hnoaBasis = o.hnoaBasis;
        r.selFactor = o.selFactor; r.selIlf = o.selIlf; r.selLimit = o.selLimit;
        toast('Scenario applied: ' + sc.name);
      },
      chipDel: function () { if (r.scenarios) r.scenarios.splice(i, 1); },
      chipFlip: function () {
        state.flip = !state.flip;
        setMetaDebounced('flip', state.flip ? '1' : '');   // the strip survives reloads
      },
      // Print the flip-strip as a one-page table (plan F5 export v1):
      // same print pipeline as the PDF dialog, minimal custom scope.
      chipPrint: function () {
        preparePrint({ title: 'Scenario comparison', html: scenarioTableHtml() }, true, 'letter');
        document.body.classList.add('printing');
        var off = function () {
          document.body.classList.remove('printing');
          window.removeEventListener('afterprint', off);
        };
        window.addEventListener('afterprint', off);
        try { window.print(); } catch (e) { /* headless / blocked — table is built */ }
        // Don't clear .printing synchronously: async print engines (e.g. Firefox)
        // may not have captured the page yet, and removing the class early makes
        // the printed page show the app UI. Clear on afterprint; the timeout is a
        // fallback for engines that never fire the event.
        setTimeout(off, 2000);
        return false;   // no state change — skip the undo snapshot
      },
      autoApply: function () {
        var t = S.sheets.auto, cc = t.cols.filter(function (c) { return /class/i.test(c.label); })[0];
        if (!cc) { alert('Add a column named Class first.'); return false; }
        var counts = {};
        t.rows.forEach(function (rw) {
          var k = (rw.cells[cc.id] || '').trim();
          if (k) { counts[k.toLowerCase()] = counts[k.toLowerCase()] || { n: 0, label: k }; counts[k.toLowerCase()].n++; }
        });
        r.autoClasses.forEach(function (a) { var c = counts[a.label.toLowerCase()]; a.count = c ? c.n : null; if (c) c.used = 1; });
        Object.keys(counts).forEach(function (k) { if (!counts[k].used) r.autoClasses.push({ id: uid(), label: counts[k].label, count: counts[k].n, rate: null }); });
        toast('Counts applied to Re-rate');
        // No `return false` here: the action completes, so it keeps its undo
        // snapshot and the dispatcher's changed()+render() (return false is
        // reserved for mid-way bails, which pop the snapshot).
      }
    };

    if (!acts[a]) return;
    var pushed = snapshot();
    var res = acts[a]();
    if (res === false) { if (pushed) popSnapshot(); return; }
    changed();

    // Targeted patch for section-local actions (kv/yr/grp add/del) — avoids
    // a full tab re-render. Falls back to full render for everything else.
    var secIdx = (p && p.match(/^sections\.(\d+)/)) ? +RegExp.$1 : -1;
    var localActions = { kvAdd:1, kvDel:1, yrAdd:1, yrDel:1, grpAdd:1, grpDel:1, rowAdd:1, rowDel:1, colAdd:1, colDel:1 };
    if (secIdx >= 0 && localActions[a] && state.curTab === 'summary') {
      patchSection(secIdx);
    } else {
      render();
    }
  });
}
