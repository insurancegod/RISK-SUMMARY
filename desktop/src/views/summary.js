// Summary tab: account fields + the stack of section cards.

import { state, isCollapsed } from '../core/state.js';
import { $, $$, esc } from '../core/utils.js';
import { tableHtml } from './table.js';
import { micBtn } from '../core/dictation.js';

// The rich field a section's mic button dictates into (first writable spot).
function dictPath(s, i) {
  const p = 'sections.' + i;
  if (s.type === 'rich') return p + '.html';
  if (s.type === 'twocol') return p + '.left';
  if (s.type === 'losses' && s.groups && s.groups[0] && s.groups[0].rows && s.groups[0].rows[0]) {
    return p + '.groups.0.rows.0.html';
  }
  return null;
}

function sectionTools(s, i) {
  const mic = dictPath(s, i);
  return '<span class="tools">' + (mic ? micBtn(mic) : '') +
    '<button class="btn ghost" data-act="secUp" data-i="' + i + '" title="Move up" aria-label="Move up">Up</button><button class="btn ghost" data-act="secDown" data-i="' + i + '" title="Move down" aria-label="Move down">Down</button><button class="btn ghost" data-act="secDup" data-i="' + i + '" title="Duplicate section" aria-label="Duplicate section">Copy</button><button class="btn ghost danger" data-act="secDel" data-i="' + i + '" aria-label="Remove section">Remove</button></span>';
}

function kvHtml(rows, path, one, mic) {
  return '<div class="kv' + (one ? ' one' : '') + '">' + rows.map(function (r, j) {
    return '<div class="row"><div class="k" contenteditable="plaintext-only" data-txt="' + path + '.' + j + '.k">' + esc(r.k) + '</div><div class="v" contenteditable="plaintext-only" data-txt="' + path + '.' + j + '.v">' + esc(r.v) + '</div>' +
      (mic ? micBtn(path + '.' + j + '.v') : '') +
      '<button class="x" data-act="kvDel" data-path="' + path + '" data-i="' + j + '" aria-label="Remove field">&times;</button></div>';
  }).join('') + '</div>' +
  '<div class="addbar"><button class="btn small" data-act="kvAdd" data-path="' + path + '">Add field</button></div>';
}

export function renderSummary() {
  const S = state.S;
  var h = '<div class="card" data-sec="acct"><div class="card-h gray"><span class="title">Account</span><button class="chev" data-collapse="acct" aria-label="Collapse">▾</button></div><div class="card-b" style="padding:0">' + kvHtml(S.header, 'header', false, true) + '</div></div>';
  S.sections.forEach(function (s, i) {
    var p = 'sections.' + i;
    h += '<div class="card' + (isCollapsed(s.id) ? ' collapsed' : '') + '" data-sec="' + s.id + '"><div class="card-h"><span class="title" contenteditable="plaintext-only" data-txt="' + p + '.title">' + esc(s.title) + '</span><button class="chev" data-collapse="' + s.id + '" aria-label="Collapse">▾</button>' + sectionTools(s, i) + '</div><div class="card-b">';
    if (s.type === 'rich') h += '<div class="rt" contenteditable="true" data-rich="' + p + '.html" data-ph="Type here. Use the format bar for bold, lists, headings and size.">' + s.html + '</div>';
    else if (s.type === 'twocol') h += '<div class="twocol"><div><div class="sub" contenteditable="plaintext-only" data-txt="' + p + '.lt">' + esc(s.lt) + '</div><div class="rt" contenteditable="true" data-rich="' + p + '.left" data-ph="Exposures">' + s.left + '</div></div><div><div class="sub" contenteditable="plaintext-only" data-txt="' + p + '.rt">' + esc(s.rt) + '</div><div class="rt" contenteditable="true" data-rich="' + p + '.right" data-ph="Controls">' + s.right + '</div></div></div>';
    else if (s.type === 'kv') h += kvHtml(s.rows, p + '.rows', true);
    else if (s.type === 'losses') {
      s.groups.forEach(function (g, gi) {
        var gp = p + '.groups.' + gi;
        h += '<div class="loss-group"><div class="gh"><input value="' + esc(g.name) + '" data-val="' + gp + '.name" aria-label="Coverage name"><span style="flex:1"></span><button class="btn small" data-act="yrAdd" data-path="' + gp + '">Add year</button><button class="btn small ghost danger" data-act="grpDel" data-path="' + p + '" data-i="' + gi + '">Remove</button></div>';
        g.rows.forEach(function (r, ri) {
          h += '<div class="lrow"><input class="yr" value="' + esc(r.year) + '" data-val="' + gp + '.rows.' + ri + '.year" aria-label="Year"><div class="rt" contenteditable="true" data-rich="' + gp + '.rows.' + ri + '.html" data-ph="Losses, counts, notes"></div><button class="x" data-act="yrDel" data-path="' + gp + '" data-i="' + ri + '" aria-label="Remove year">&times;</button></div>';
        });
        h += '</div>';
      });
      h += '<div class="addbar"><button class="btn small" data-act="grpAdd" data-path="' + p + '">Add coverage</button></div>';
    }
    else if (s.type === 'table') h += tableHtml(s.table, p + '.table');
    h += '</div></div>';
  });
  h += '<div class="addbar"><button class="btn" data-act="secAdd" data-type="rich">Add text section</button><button class="btn" data-act="secAdd" data-type="twocol">Add two-column section</button><button class="btn" data-act="secAdd" data-type="kv">Add field list</button><button class="btn" data-act="secAdd" data-type="table">Add table</button></div>';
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
