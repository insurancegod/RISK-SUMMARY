// Book Memory — suggestions drawn from the underwriter's own past
// worksheets, strictly scoped to risk-characteristic fields.
//
// BINDING SCOPE RULE (see docs/implementation-plan.md, Feature 3):
// suggestions are indexed from, and rendered in, ONLY:
//   - header fields whose key matches /sic/i            (SIC code)
//   - sections titled like exposure / loss expectancy /
//     claim expectancy / expected loss / loss projection
// Nothing else is ever indexed or suggested. Widening this requires
// editing IN_SCOPE *and* removing the negative test in the driver flow.
//
// Pure module: no dependency on core/state.js (callers pass context),
// so it works in both Tauri and browser modes over the same storage API.

import { listWorksheets, loadWorksheet } from '../io/storage.js';
import { esc } from './utils.js';
import { wsName } from './defaults.js';

export const IN_SCOPE = {
  header: function (k) { return /sic/i.test(k || ''); },
  section: function (s) {
    var t = (s && s.title) || '';
    return /exposure/i.test(t) ||
           /loss expectancy|claim expectancy|expected loss|loss projection/i.test(t);
  }
};

/* ---------- corpus extraction ---------- */

function stripTags(html) {
  var d = document.createElement('div');
  d.innerHTML = html || '';
  return (d.textContent || '').replace(/\s+/g, ' ').trim();
}

function toChunks(text) {
  // Split at sentence terminators (terminator stays with the preceding
  // chunk) and paragraph breaks. Sentinel split instead of a lookbehind
  // regex: lookbehind fails to PARSE on Safari/WKWebView < 16.4, which is
  // inside this app's stated target range (see utils.js structuredClone note)
  // and would take down the whole module on those WebViews.
  return String(text)
    .replace(/([.!?])(\s+)/g, '$1\u0000')
    .replace(/\n+/g, '\u0000')
    .split('\u0000')
    .map(function (s) { return s.replace(/^[-•*]\s*/, '').trim(); })
    .filter(function (s) { return s.length >= 40 && s.length <= 240; });
}

export function extractChunks(ws) {
  var out = [];
  var sicField = (ws.header || []).filter(function (h) { return IN_SCOPE.header(h.k); })[0];
  var sic = sicField ? (sicField.v || '').trim() : '';
  var name = wsName(ws);
  if (sic) out.push({ wsId: ws.id, wsName: name, sic: sic, scope: 'sic', title: 'SIC code', chunk: sic });
  (ws.sections || []).forEach(function (s) {
    if (!IN_SCOPE.section(s)) return;
    var parts = [];
    if (s.type === 'rich') parts.push(s.html);
    else if (s.type === 'twocol') parts.push(s.left, s.right);
    parts.forEach(function (html) {
      toChunks(stripTags(html)).forEach(function (c) {
        out.push({ wsId: ws.id, wsName: name, sic: sic, scope: 'section', title: s.title || '', chunk: c });
      });
    });
  });
  return out;
}

/* ---------- index ---------- */

let index = [];
let builtAt = 0;
const CACHE_MS = 15000;
// Per-worksheet chunk cache keyed by the row's `updated` stamp. With hundreds
// of saved summaries, rebuilding means re-reading and re-parsing EVERY
// worksheet; the cache makes a rebuild one cheap list query plus only the
// worksheets whose content actually changed.
const chunkCache = {};

// The corpus excludes the live worksheet (callers pass excludeWsId), so it
// only changes when OTHER worksheets change — rare. Cache the build for a
// short TTL instead of re-reading every worksheet on each input pause;
// callers that mutate the corpus (delete/import) call invalidateIndex().
export async function rebuildIndex(force) {
  if (!force && Date.now() - builtAt < CACHE_MS) return;
  try {
    const ix = await listWorksheets();
    const seen = {};
    ix.forEach(function (x) { seen[x.id] = true; });

    // Load all worksheets in parallel (was sequential — N round-trips → 1 batch).
    const results = await Promise.all(ix.map(async function (x) {
      const hit = chunkCache[x.id];
      if (hit && hit.updated === x.updated) return hit.chunks;
      const ws = await loadWorksheet(x.id);
      if (ws) {
        const chunks = extractChunks(ws);
        chunkCache[x.id] = { updated: x.updated, chunks: chunks };
        return chunks;
      } else {
        delete chunkCache[x.id];
        return null;
      }
    }));

    const all = [];
    results.forEach(function (chunks) { if (chunks) all.push.apply(all, chunks); });
    Object.keys(chunkCache).forEach(function (k) { if (!seen[k]) delete chunkCache[k]; });
    index = all;
    builtAt = Date.now();
  } catch (e) { /* keep the previous index on failure */ }
}

export function invalidateIndex() {
  builtAt = 0;
  Object.keys(chunkCache).forEach(function (k) { delete chunkCache[k]; });
}

/* ---------- scoring ---------- */

function tokens(s) { return (String(s).toLowerCase().match(/[a-z0-9]{3,}/g) || []); }

function scoreChunk(q, chunk) {
  const ct = tokens(chunk);
  let hit = 0;
  const seen = {};
  q.forEach(function (t) {
    if (seen[t]) return;
    seen[t] = 1;
    if (ct.indexOf(t) >= 0) hit++;
    else if (ct.some(function (c) { return c.indexOf(t) === 0; })) hit += 0.5;  // partial prefix
  });
  if (!hit) return 0;
  return hit / Math.min(q.length, Math.max(1, ct.length));
}

export function suggest(query, opts) {
  const q = tokens(query);
  if (q.length < 2) return [];
  const curSic = (opts.currentSic || '').toLowerCase();
  return index
    .filter(function (c) { return c.wsId !== opts.excludeWsId; })
    .map(function (c) {
      let s = scoreChunk(q, c.chunk);
      if (!s) return null;
      if (curSic && c.sic && c.sic.toLowerCase() === curSic) s *= 1.5;  // same-class boost
      return { c: c, score: s };
    })
    .filter(Boolean)
    .sort(function (a, b) { return b.score - a.score; })
    .slice(0, 3)
    .map(function (x) { return x.c; });
}

/* ---------- dropdown UI ---------- */

let dropEl = null;
let active = null;   // { items, target, scope }
let timer = null;

function ensureDrop() {
  if (!dropEl) {
    dropEl = document.createElement('div');
    dropEl.id = 'memDrop';
    dropEl.className = 'hide';
    document.body.appendChild(dropEl);
    dropEl.addEventListener('mousedown', function (e) {
      e.preventDefault();
      const it = e.target.closest('[data-mi]');
      if (it) accept(+it.dataset.mi);
    });
  }
  return dropEl;
}

function showSuggestions(items, targetEl, scope) {
  active = { items: items, target: targetEl, scope: scope };
  const d = ensureDrop();
  d.innerHTML = items.map(function (c, i) {
    return '<div class="mi" data-mi="' + i + '">' +
      '<div class="mt">' + esc(c.chunk.slice(0, 140)) + '</div>' +
      '<div class="ms">from ' + esc(c.wsName) + (c.sic ? ' · ' + esc(c.sic) : '') + ' — ' + esc(c.title) + '</div></div>';
  }).join('') + '<div class="mh">Tab or click to insert · Esc to dismiss</div>';
  const r = targetEl.getBoundingClientRect();
  d.style.left = Math.max(8, r.left + window.scrollX) + 'px';
  d.style.top = (r.bottom + window.scrollY + 4) + 'px';
  d.classList.remove('hide');
}

export function hideSuggestions() {
  if (dropEl) dropEl.classList.add('hide');
  active = null;
}

export function hasSuggestions() { return !!(active && active.items.length && dropEl && !dropEl.classList.contains('hide')); }

function accept(i) {
  if (!active) return;
  const c = active.items[i];
  const el = active.target;
  if (!c || !el || !document.body.contains(el)) { hideSuggestions(); return; }
  if (active.scope === 'sic') {
    // SIC is a single value — replace, don't append
    el.textContent = c.chunk;
  } else {
    const cur = (el.innerText || '').trim();
    const sep = cur && !/[.!?]$/.test(cur) ? '. ' : (cur ? ' ' : '');
    el.appendChild(document.createTextNode(sep + c.chunk));
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  hideSuggestions();
}

export function acceptTop() { if (active && active.items.length) accept(0); }

/* ---------- entry point called by the input handler ---------- */

// kind: 'header' | 'section'; ctx: {k} or {title}; text: current field text; el: the field element
export function handleFieldInput(kind, ctx, text, el) {
  const inScope = kind === 'header' ? IN_SCOPE.header(ctx.k) : IN_SCOPE.section(ctx);
  if (!inScope) { clearTimeout(timer); hideSuggestions(); return; }
  clearTimeout(timer);
  timer = setTimeout(function () {
    rebuildIndex().then(function () {
      const items = suggest(text, optsFor(kind, ctx));
      if (items.length && document.body.contains(el)) showSuggestions(items, el, kind === 'header' ? 'sic' : 'section');
      else hideSuggestions();
    });
  }, 300);
}

// currentSic / wsId are read lazily from the live worksheet via a getter
// injected by main.js to keep this module free of a state.js dependency.
let getters = null;
export function setGetters(fn) { getters = fn; }
function optsFor(kind) {
  const g = getters ? getters() : {};
  return { currentSic: g.currentSic || '', excludeWsId: g.wsId || null };
}
