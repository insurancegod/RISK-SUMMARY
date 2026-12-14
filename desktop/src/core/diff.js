// Structural diff between two worksheet versions — the "Time Machine"
// renewal lens. Pure functions over plain objects; no DOM state needed
// (document.createElement is used only for tag stripping, which works in
// both browser and worker-ish contexts).

export function strip(html) {
  const d = document.createElement('div');
  d.innerHTML = html || '';
  return (d.textContent || '').replace(/\s+/g, ' ').trim();
}

// Word-level LCS diff → [{t:'eq'|'del'|'ins', x}] with runs merged.
export function wordDiff(a, b) {
  const aw = String(a || '').split(' ').filter(Boolean);
  const bw = String(b || '').split(' ').filter(Boolean);
  const n = aw.length, m = bw.length;
  if (n * m > 4000000) {  // huge inputs: coarse fallback
    return a === b ? [] : [{ t: 'ins', x: b }];
  }
  const dp = [];
  for (let i = 0; i <= n; i++) dp.push(new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = aw[i] === bw[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  const push = (t, x) => {
    const last = out[out.length - 1];
    if (last && last.t === t) last.x += ' ' + x; else out.push({ t: t, x: x });
  };
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (aw[i] === bw[j]) { push('eq', aw[i]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { push('del', aw[i]); i++; }
    else { push('ins', bw[j]); j++; }
  }
  while (i < n) { push('del', aw[i]); i++; }
  while (j < m) { push('ins', bw[j]); j++; }
  return out.filter(function (s) { return s.t !== 'eq'; }).length === 0 ? [] : out;
}

function diffRich(d, title, oldHtml, newHtml) {
  const a = strip(oldHtml), b = strip(newHtml);
  if (a === b) return;
  d.sections.push({ kind: 'content', title: title, diff: wordDiff(a, b) });
}

function diffKv(d, ns, os) {
  const oldRows = os.rows || [], newRows = ns.rows || [];
  newRows.forEach(function (nr) {
    const or = oldRows.find(function (x) { return x.id === nr.id; });
    if (!or) d.sections.push({ kind: 'kv', title: ns.title, k: nr.k, oldV: '', newV: nr.v });
    else if ((or.v || '') !== (nr.v || '')) d.sections.push({ kind: 'kv', title: ns.title, k: nr.k, oldV: or.v || '', newV: nr.v || '' });
  });
  oldRows.forEach(function (or) {
    if (!newRows.find(function (x) { return x.id === or.id; }))
      d.sections.push({ kind: 'kv', title: ns.title, k: or.k, oldV: or.v || '', newV: '' });
  });
}

function diffLosses(d, ns, os) {
  const oldG = os.groups || [], newG = ns.groups || [];
  newG.forEach(function (ng) {
    const og = oldG.find(function (x) { return x.id === ng.id; });
    if (!og) { d.losses.push({ kind: 'group', group: ng.name, year: '', note: 'coverage added' }); return; }
    const oldR = og.rows || [], newR = ng.rows || [];
    newR.forEach(function (nr) {
      const or = oldR.find(function (x) { return x.id === nr.id; });
      if (or && (or.html || '') !== (nr.html || ''))
        d.losses.push({ kind: 'loss', group: ng.name, year: nr.year, diff: wordDiff(strip(or.html), strip(nr.html)) });
    });
    // Rows DELETED from a surviving group (e.g. a year removed) — report as a
    // full-content deletion so removals surface instead of silently vanishing.
    oldR.forEach(function (or) {
      if (!newR.find(function (x) { return x.id === or.id; }))
        d.losses.push({ kind: 'loss', group: og.name, year: or.year, diff: wordDiff(strip(or.html), '') });
    });
  });
  oldG.forEach(function (og) {
    if (!newG.find(function (x) { return x.id === og.id; }))
      d.losses.push({ kind: 'group', group: og.name, year: '', note: 'coverage removed' });
  });
}

function diffTable(d, ns, os) {
  const ot = ns.table || {}, oo = os.table || {};
  const added = (ot.rows || []).length - (oo.rows || []).length;
  let cellsChanged = 0;
  (ot.rows || []).forEach(function (nr) {
    const or = (oo.rows || []).find(function (x) { return x.id === nr.id; });
    if (!or) return;
    Object.keys(nr.cells || {}).forEach(function (cid) {
      if ((or.cells || {})[cid] !== nr.cells[cid]) cellsChanged++;
    });
  });
  const parts = [];
  if (added > 0) parts.push(added + ' row' + (added > 1 ? 's' : '') + ' added');
  if (added < 0) parts.push((-added) + ' row' + (added < -1 ? 's' : '') + ' removed');
  if (cellsChanged) parts.push(cellsChanged + ' cell' + (cellsChanged > 1 ? 's' : '') + ' changed');
  if ((ot.cols || []).length !== (oo.cols || []).length) parts.push('columns changed');
  if (parts.length) d.sections.push({ kind: 'table', title: ns.title, summary: parts.join(', ') });
}

function diffRerate(d, oR, nR) {
  if ((oR.primary || 0) !== (nR.primary || 0)) d.rerate.push({ field: 'Primary premium', oldV: String(oR.primary || 0), newV: String(nR.primary || 0) });
  if ((oR.hnoaPct || 0) !== (nR.hnoaPct || 0)) d.rerate.push({ field: 'HNOA %', oldV: String(oR.hnoaPct || 0), newV: String(nR.hnoaPct || 0) });
  (nR.factors || []).forEach(function (nf) {
    const of = (oR.factors || []).find(function (x) { return x.id === nf.id; });
    if (of && (of.value == null) !== (nf.value == null)) d.rerate.push({ field: 'Factor ' + nf.label, oldV: String(of.value), newV: String(nf.value) });
    else if (of && of.value !== nf.value) d.rerate.push({ field: 'Factor ' + nf.label, oldV: String(of.value), newV: String(nf.value) });
  });
  (nR.ilfs || []).forEach(function (nil) {
    const oil = (oR.ilfs || []).find(function (x) { return x.id === nil.id; });
    if (!oil) return;
    Object.keys(nil.vals || {}).forEach(function (lid) {
      const ov = (oil.vals || {})[lid];
      const nv = nil.vals[lid];
      if (ov !== nv) {
        const lim = (nR.limits || []).find(function (l) { return l.id === lid; });
        d.rerate.push({ field: 'ILF ' + nil.label + (lim ? ' (' + lim.label + ')' : ''), oldV: String(ov), newV: String(nv) });
      }
    });
  });
  if ((oR.scenarios || []).length !== (nR.scenarios || []).length)
    d.rerate.push({ field: 'Scenarios', oldV: String((oR.scenarios || []).length), newV: String((nR.scenarios || []).length) });
}

export function diffWorksheets(oldWs, newWs) {
  const d = { header: [], sections: [], rerate: [], losses: [], severity: 'green' };
  const oldH = oldWs.header || [], newH = newWs.header || [];
  newH.forEach(function (nf) {
    const of = oldH.find(function (x) { return x.id === nf.id; });
    if (!of) d.header.push({ k: nf.k, oldV: '', newV: nf.v || '' });
    else if ((of.v || '') !== (nf.v || '')) d.header.push({ k: nf.k, oldV: of.v || '', newV: nf.v || '' });
  });
  oldH.forEach(function (of) {
    if (!newH.find(function (x) { return x.id === of.id; })) d.header.push({ k: of.k, oldV: of.v || '', newV: '' });
  });
  const oldS = oldWs.sections || [], newS = newWs.sections || [];
  newS.forEach(function (ns) {
    const os = oldS.find(function (x) { return x.id === ns.id; });
    if (!os) { d.sections.push({ kind: 'added', title: ns.title }); return; }
    if ((os.title || '') !== (ns.title || '')) d.sections.push({ kind: 'retitled', title: os.title || '', newTitle: ns.title || '' });
    if (ns.type === 'rich') diffRich(d, ns.title, os.html, ns.html);
    else if (ns.type === 'twocol') {
      diffRich(d, (ns.title || '') + ' — ' + (ns.lt || ''), os.left, ns.left);
      diffRich(d, (ns.title || '') + ' — ' + (ns.rt || ''), os.right, ns.right);
    }
    else if (ns.type === 'kv') diffKv(d, ns, os);
    else if (ns.type === 'losses') diffLosses(d, ns, os);
    else if (ns.type === 'table') diffTable(d, ns, os);
  });
  oldS.forEach(function (os) {
    if (!newS.find(function (x) { return x.id === os.id; })) d.sections.push({ kind: 'removed', title: os.title });
  });
  diffRerate(d, oldWs.rerate || {}, newWs.rerate || {});
  if (d.losses.length) d.severity = 'red';
  else if (d.rerate.length || d.header.length || d.sections.some(function (s) { return s.kind !== 'content'; })) d.severity = 'yellow';
  return d;
}
