// Generic editable table renderer, used by the data sheets and table
// sections. Carries spreadsheet-style chrome — column letters on top, row
// numbers on the left — because those gutters are the selection handles
// (click = select row/column, drag over cells = select range); see
// ui/selection.js.

import { esc } from '../core/utils.js';
import { cellDisplay } from './formulas.js';

export function colLetter(ci) {
  return ci < 26 ? String.fromCharCode(65 + ci)
    : ci < 52 ? 'A' + String.fromCharCode(65 + ci - 26)
    : String(ci + 1);
}

export function tableHtml(t, path, extra) {
  var h = '<div class="scroll"><table class="grid" data-tbl="' + path + '"><thead>' +
    '<tr class="colrow"><th class="gut"></th>' + t.cols.map(function (c, ci) {
      return '<th class="gut colh" data-hcol="' + ci + '" title="Select column ' + colLetter(ci) + '">' + colLetter(ci) + '</th>';
    }).join('') + '<th class="gut"></th></tr>' +
    '<tr><th class="gut"></th>' + t.cols.map(function (c, ci) {
      return '<th><span class="edit" contenteditable="plaintext-only" data-txt="' + path + '.cols.' + ci + '.label">' + esc(c.label) + '</span><button class="x colx" data-act="colDel" data-path="' + path + '" data-i="' + ci + '" aria-label="Remove column">&times;</button></th>';
    }).join('') + '<th style="width:28px"></th></tr></thead><tbody>';
  t.rows.forEach(function (r, ri) {
    h += '<tr><td class="gut rowh" data-gut="' + ri + '" title="Select row ' + (ri + 1) + '">' + (ri + 1) + '</td>' +
      t.cols.map(function (c, ci) {
        return '<td class="plain" contenteditable="plaintext-only" data-cell="' + path + '.rows.' + ri + '.cells.' + c.id + '">' + esc(cellDisplay(t, ri, ci)) + '</td>';
      }).join('') +
      '<td><button class="x" data-act="rowDel" data-path="' + path + '" data-i="' + ri + '" aria-label="Remove row">&times;</button></td></tr>';
  });
  h += '</tbody></table></div><div class="addbar"><button class="btn small" data-act="rowAdd" data-path="' + path + '">Add row</button><button class="btn small" data-act="colAdd" data-path="' + path + '">Add column</button>' + (extra || '') + '</div>' +
    '<p class="note">Spreadsheet formulas work here: start a cell with = and it computes (e.g. =A1*B2 or =SUM(C1:C9)). The cell shows the result; click it to edit the formula.</p>';
  return h;
}
