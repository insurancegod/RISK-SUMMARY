// Generic editable table renderer, used by the data sheets and table sections.

import { esc } from '../core/utils.js';

export function tableHtml(t, path, extra) {
  var h = '<div class="scroll"><table class="grid"><thead><tr>' + t.cols.map(function (c, ci) {
    return '<th><span class="edit" contenteditable="plaintext-only" data-txt="' + path + '.cols.' + ci + '.label">' + esc(c.label) + '</span><button class="x colx" data-act="colDel" data-path="' + path + '" data-i="' + ci + '" aria-label="Remove column">&times;</button></th>';
  }).join('') + '<th style="width:28px"></th></tr></thead><tbody>';
  t.rows.forEach(function (r, ri) {
    h += '<tr>' + t.cols.map(function (c) {
      return '<td class="plain" contenteditable="plaintext-only" data-cell="' + path + '.rows.' + ri + '.cells.' + c.id + '">' + esc(r.cells[c.id] || '') + '</td>';
    }).join('') + '<td><button class="x" data-act="rowDel" data-path="' + path + '" data-i="' + ri + '" aria-label="Remove row">&times;</button></td></tr>';
  });
  h += '</tbody></table></div><div class="addbar"><button class="btn small" data-act="rowAdd" data-path="' + path + '">Add row</button><button class="btn small" data-act="colAdd" data-path="' + path + '">Add column</button>' + (extra || '') + '</div>';
  return h;
}
