// Summary tab: account fields + the stack of section cards.

import { state, isCollapsed, changed } from '../core/state.js';
import { $, $$, esc } from '../core/utils.js';
import { snapshot } from '../core/undo.js';
import { render } from './tabs.js';
import { tableHtml } from './table.js';

/* ---------- drag-to-reorder ---------- */

function cardIdx(card) {
  const id = card && card.dataset ? card.dataset.sec : null;
  if (!id || id === 'acct') return -1;
  for (let i = 0; i < state.S.sections.length; i++) {
    if (state.S.sections[i].id === id) return i;
  }
  return -1;
}

function clearDropMarks() {
  $$('.card.drop-before,.card.drop-after').forEach(function (c) {
    c.classList.remove('drop-before', 'drop-after');
  });
}

// Grip-armed pointer-event drag & drop (pointer events, not HTML5 DnD:
// works for mouse and touch, and survives synthetic/automation input where
// headless browsers never start a native drag). The Up/Down buttons stay as
// the keyboard path. Every reorder snapshots, so Cmd+Z reverses it like any
// other structural action; Esc cancels mid-drag.
export function wireSectionDrag() {
  const main = $('#main');
  let drag = null;   // { idx, card, target, before }

  function sectionCards() {
    return $$('#main .card[data-sec]').filter(function (c) { return cardIdx(c) >= 0; });
  }

  main.addEventListener('pointerdown', function (e) {
    const g = e.target.closest && e.target.closest('[data-grip]');
    if (!g || e.button !== 0) return;
    const card = g.closest('.card');
    const idx = cardIdx(card);
    if (idx < 0) return;
    e.preventDefault();
    drag = { idx: idx, card: card, target: -1, before: true };
    card.classList.add('dragging');
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('keydown', onKey, true);
  });

  function onMove(e) {
    if (!drag) return;
    e.preventDefault();
    clearDropMarks();
    drag.target = -1;
    const cs = sectionCards();
    for (let i = 0; i < cs.length; i++) {
      const c = cs[i];
      if (cardIdx(c) === drag.idx) continue;
      const r = c.getBoundingClientRect();
      if (e.clientY >= r.top && e.clientY <= r.bottom) {
        drag.target = cardIdx(c);
        drag.before = (e.clientY - r.top) < r.height / 2;
        c.classList.add(drag.before ? 'drop-before' : 'drop-after');
        break;
      }
    }
  }

  function finish(commit) {
    if (!drag) return;
    const d = drag;
    drag = null;
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('keydown', onKey, true);
    d.card.classList.remove('dragging');
    clearDropMarks();
    if (!commit || d.target < 0) return;
    let target = d.before ? d.target : d.target + 1;
    if (d.idx < target) target--;      // account for the removal shift
    if (target === d.idx) return;
    snapshot();
    const s = state.S.sections.splice(d.idx, 1)[0];
    state.S.sections.splice(target, 0, s);
    changed();
    render();
  }

  function onUp() { finish(true); }
  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
  }
}

function sectionTools(s, i) {
  // One ⋯ trigger instead of four adjacent text buttons: the destructive
  // Remove no longer sits next to Duplicate, so it can't be mis-clicked.
  // The menu (wired in actions.js) holds Move up / Move down / Duplicate /
  // Remove, with Remove doing an inline two-step confirm instead of a popup.
  return '<span class="tools"><span class="secmenu" data-secmenu="' + i + '">' +
    '<button class="btn ghost secmenu-btn" data-secmenu-btn aria-haspopup="menu" aria-expanded="false" aria-label="Section actions" title="Section actions">⋯</button>' +
    '<span class="secmenu-pop" role="menu">' +
      '<button class="smi" data-act="secUp" data-i="' + i + '" role="menuitem"' + (i === 0 ? ' disabled' : '') + '>Move up</button>' +
      '<button class="smi" data-act="secDown" data-i="' + i + '" role="menuitem">Move down</button>' +
      '<button class="smi" data-act="secDup" data-i="' + i + '" role="menuitem">Duplicate</button>' +
      '<span class="ssep"></span>' +
      '<button class="smi danger" data-secdel="' + i + '" role="menuitem">Remove</button>' +
    '</span></span></span>';
}

// Render just the body HTML for a single section (used by both full render
// and targeted card-patch for fast single-section updates).
function sectionBodyHtml(s, p) {
  var h = '';
  if (s.type === 'rich') h += '<div class="rt" contenteditable="true" data-rich="' + p + '.html" data-ph="Type here. Use the format bar for bold, lists, headings and size.">' + s.html + '</div>';
  else if (s.type === 'twocol') h += '<div class="twocol"><div><div class="sub" contenteditable="plaintext-only" data-txt="' + p + '.lt">' + esc(s.lt) + '</div><div class="rt" contenteditable="true" data-rich="' + p + '.left" data-ph="Exposures">' + s.left + '</div></div><div><div class="sub" contenteditable="plaintext-only" data-txt="' + p + '.rt">' + esc(s.rt) + '</div><div class="rt" contenteditable="true" data-rich="' + p + '.right" data-ph="Controls">' + s.right + '</div></div></div>';
  else if (s.type === 'kv') h += kvHtml(s.rows, p + '.rows', true);
  else if (s.type === 'losses') {
    s.groups.forEach(function (g, gi) {
      var gp = p + '.groups.' + gi;
      h += '<div class="loss-group"><div class="gh"><input value="' + esc(g.name) + '" data-val="' + gp + '.name" aria-label="Coverage name"><span class="spacer"></span><button class="btn small" data-act="yrAdd" data-path="' + gp + '">Add year</button><button class="btn small ghost danger" data-act="grpDel" data-path="' + p + '" data-i="' + gi + '">Remove</button></div>';
      g.rows.forEach(function (r, ri) {
        h += '<div class="lrow"><input class="yr" value="' + esc(r.year) + '" data-val="' + gp + '.rows.' + ri + '.year" aria-label="Year"><div class="rt" contenteditable="true" data-rich="' + gp + '.rows.' + ri + '.html" data-ph="Losses, counts, notes"></div><button class="x" data-act="yrDel" data-path="' + gp + '" data-i="' + ri + '" aria-label="Remove year">&times;</button></div>';
      });
      h += '</div>';
    });
    h += '<div class="addbar"><button class="btn small" data-act="grpAdd" data-path="' + p + '">Add coverage</button></div>';
  }
  else if (s.type === 'table') h += tableHtml(s.table, p + '.table');
  return h;
}

// Targeted DOM patch: rebuild only one section card by its index.
// Used by actions that change a single section (kvAdd, kvDel, yrAdd, yrDel,
// grpAdd, grpDel) so we don't re-render the entire Summary tab.
export function patchSection(i) {
  if (state.curTab !== 'summary') { render(); return; }
  var s = state.S.sections[i];
  if (!s) { render(); return; }
  var card = document.querySelector('.card[data-sec="' + s.id + '"]');
  if (!card) { render(); return; }
  var body = card.querySelector('.card-b');
  if (!body) { render(); return; }
  var p = 'sections.' + i;
  body.innerHTML = sectionBodyHtml(s, p);
  // Rich HTML for loss rows (avoid attribute escaping issues).
  if (s.type === 'losses') {
    s.groups.forEach(function (g, gi) {
      g.rows.forEach(function (r, ri) {
        var e = body.querySelector('[data-rich="' + p + '.groups.' + gi + '.rows.' + ri + '.html"]');
        if (e) e.innerHTML = r.html;
      });
    });
  }
}

function kvHtml(rows, path, one) {
  return '<div class="kv' + (one ? ' one' : '') + '">' + rows.map(function (r, j) {
    return '<div class="row"><div class="k" contenteditable="plaintext-only" data-txt="' + path + '.' + j + '.k">' + esc(r.k) + '</div><div class="v" contenteditable="plaintext-only" data-txt="' + path + '.' + j + '.v">' + esc(r.v) + '</div>' +
      '<button class="x" data-act="kvDel" data-path="' + path + '" data-i="' + j + '" aria-label="Remove field">&times;</button></div>';
  }).join('') + '</div>' +
  '<div class="addbar"><button class="btn small" data-act="kvAdd" data-path="' + path + '">Add field</button></div>';
}

export function renderSummary() {
  const S = state.S;
  var h = '<div class="card" data-sec="acct"><div class="card-h"><span class="title">Account</span><button class="chev" data-collapse="acct" aria-label="Collapse">▾</button></div><div class="card-b kvfull">' + kvHtml(S.header, 'header', false) + '</div></div>';
  S.sections.forEach(function (s, i) {
    var p = 'sections.' + i;
    h += '<div class="card' + (isCollapsed(s.id) ? ' collapsed' : '') + '" data-sec="' + s.id + '"><div class="card-h"><button class="grip" data-grip title="Drag to reorder this section" aria-label="Drag to reorder section">⠿</button><span class="title" contenteditable="plaintext-only" data-txt="' + p + '.title">' + esc(s.title) + '</span><button class="chev" data-collapse="' + s.id + '" aria-label="Collapse">▾</button>' + sectionTools(s, i) + '</div><div class="card-b">' + sectionBodyHtml(s, p) + '</div></div>';
  });
  var m = $('#main');
  m.innerHTML = h;
  // rich html for loss rows set after (avoid attribute escaping issues)
  S.sections.forEach(function (s, i) {
    if (s.type !== 'losses') return;
    s.groups.forEach(function (g, gi) {
      g.rows.forEach(function (r, ri) {
        var e = m.querySelector('[data-rich="sections.' + i + '.groups.' + gi + '.rows.' + ri + '.html"]');
        if (e) e.innerHTML = r.html;
      });
    });
  });
}
