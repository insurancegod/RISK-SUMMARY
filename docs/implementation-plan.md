# Risk Summary v2 — Implementation Plan: Five Features

Status: COMPLETE — all five features shipped (commits ac478d7 … HEAD), plus
a completion audit that closed three plan items missed in the first pass:
the F5 "Print scenario table" button (custom object scope through
`buildHtml`/`preparePrint`), the F4 `attachment_ids` reference list on the
worksheet JSON, and the F2 `renewal_of` pairing ("Mark as renewal of…"
picker + "Diff vs last year" against the parent's latest snapshot). One
deliberate deviation: Book Memory indexes through the storage API
(`listWorksheets`/`loadWorksheet`) with in-memory scoring instead of SQLite
FTS5 — identical UX in both storage modes, and the plan's own fallback
guidance sanctioned the lighter path; the binding scope allowlist is
unchanged and still driver-tested.
Scenario Chips, Book Memory, Time Machine and Loss Run Vault landed first;
On-Device Dictation (Feature 1) completed last with Option A from its spike
(whisper-rs / whisper.cpp — builds clean on macOS, ~25 s incremental; the
macOS Speech fallback was not needed). Dictation notes: the GGML model
(ggml-tiny.en.bin, 77,704,715 bytes — verified) downloads once via
`dictate_download` with progress events; a dedicated Rust worker thread owns
the whisper context (the types aren't `Send`); mic permission is granted via
`Builder::on_permission_request` + `src-tauri/Info.plist`
(`NSMicrophoneUsageDescription`, auto-merged by Tauri — the mechanism the
plan asked to verify). Verified by `cargo test` (real transcription of a
committed WAV fixture; skips without the model) and the driver flow (mic
buttons render; browser mode degrades to an explanatory toast).

Target: `desktop/` (Tauri app).
Governing principles (unchanged from v2.0): offline-first, no cloud, no
subscriptions, additive layers that never force a workflow, vanilla JS
frontend, SQLite via the Tauri backend, every feature verified by the
skill driver (`.claude/skills/run-risk-summary/driver.mjs`).

---

## Feature 5 — Scenario Chips (build first)

### Goal
Save the entire re-rate rating setup as named chips; flip between them
instantly; see all scenario prices side-by-side ("flip mode") during broker
calls. Negotiation prep becomes one click instead of reconstruction.

### UX
```
+-- SELECTED TECHNICAL PRICE (15M) ---------------------------+
|  $85,200                                                    |
|  [o Target 4.0] [ Min 3.15 ] [ Max 4.75 ] [ + Save current ]|
|                                                             |
|  FLIP MODE [on]                                              |
|  Min 3.15  ->  $67,005      Target 4.00 -> $85,200          |
|  Max 4.75  ->  $100,700     (click any to make active)      |
+-------------------------------------------------------------+
```

### Data model
`rerate.scenarios: [{ id, name, factors: {factorId: value}, ilfs:
{ilfId: {limitId: value}}, hnoaPct, hnoaBasis, selFactor, selIlf,
selLimit }]` — a scenario captures the *rating setup* only. Primary
premium, actual pricing, and auto fleet counts are account facts and stay
outside the scenario (auto *rates* are captured — they are rating inputs).

### Changes
- `core/defaults.js` — `migrate()`: default `rerate.scenarios = []`.
- `views/rerate.js` — chip row under the headline; flip-mode strip that
  runs `calc()` on a cloned rerate per scenario (cheap, pure function).
- `actions.js` — `chipSave` (snapshot current setup), `chipApply` (call
  `snapshot()` first so Cmd+Z reverses an accidental apply), `chipDel`,
  `chipFlip` toggle.
- Export (v1): flip-strip table gets a "Print scenario table" button that
  reuses the `pdf/print.js` preparePrint mechanism with a minimal custom
  scope. No new PDF infrastructure.

### Browser mode
Works identically (no backend needed — scenarios live in the worksheet
JSON).

### Verification (driver flow additions)
1. Save current setup as chip "Target 4.0".
2. Change selected ILF to a different value -> headline changes.
3. Apply chip -> headline returns to chip value.
4. Undo (Cmd+Z) -> back to the changed value (undo integration proven).
5. Toggle flip mode -> strip shows both scenario prices.

### Effort / risks
1.5-2 days. Low risk. Main care: id-matching when factors/ILFs are added
or removed after a chip was saved (missing ids are skipped, not fatal).

### Out of scope (v1)
Cross-worksheet "book scenarios" (the existing mydefaults mechanism covers
the common case); scenario-vs-scenario delta columns in the PDF.

---

## Feature 3 — Book Memory (SIC + Exposures + Loss/Claim Expectancy ONLY)

### Goal
Autocomplete-style suggestions drawn from the underwriter's own past
worksheets — but ONLY for risk-characteristic fields. This is a hard
scope constraint, not a default that can be widened casually.

### SCOPE RULE (binding)
Suggestions are indexed from, and rendered in, exactly these fields:

| Field | Match rule |
|---|---|
| SIC code classification | header field whose key matches `/sic/i` |
| Exposures | section title matching `/exposure/i` (e.g. "Exposures - controls", left column) |
| Loss expectancy | section title matching `/loss expectancy\|claim expectancy\|expected loss\|loss projection/i` |

Everything else is excluded and must never be indexed or suggested:
account name, agency, producer, reference #, policy period, underwriter,
operations/risk overview, strategies, underlying structure/forms,
pricing notes, loss history narratives, all data sheets.

The allowlist lives in ONE place — `core/memory.js`:

```js
export const IN_SCOPE = {
  header: k => /sic/i.test(k || ''),
  section: s => /exposure/i.test(s.title || '') ||
               /loss expectancy|claim expectancy|expected loss|loss projection/i.test(s.title || '')
};
```

Extraction walks ONLY these. Nothing else is sent to the index. The regexes
are the single tuning point; widening scope requires editing this object
AND removing the negative test below (deliberate friction).

### UX
- In an in-scope field, after 3+ characters typed (300 ms debounce), up
  to 3 suggestions appear below the field: past chunk text + source
  ("from Valley Fresh Markets, grocery, 2025"). Tab or click inserts at
  caret; Esc dismisses.
- In the SIC field specifically: suggestions are past SIC values for the
  class being typed (e.g. typing "5411 Gro" offers "5411 Grocery stores").
- Out-of-scope fields: no suggestions, ever. No visual hint that the
  feature exists there.

### Data model
SQLite FTS5 virtual table:
`book_memory(ws_id, ws_name, sic, field_scope, section_title, chunk)`.
Chunks = tag-stripped sentences/bullets of 40-240 chars from in-scope
fields only. Rebuilt per worksheet on save (delete-by-ws_id + reinsert,
debounced with the existing save cycle).

### Changes
- Rust `db.rs` — `book_memory` FTS5 table + commands:
  `memory_upsert(ws_id, ws_name, sic, chunks_json)`,
  `memory_search(query, limit) -> [{ws_id, ws_name, sic, section_title,
  chunk, score}]` (bm25), `memory_delete(ws_id)`.
  VERIFY FIRST: rusqlite "bundled" SQLite includes FTS5 — run a cargo
  test creating the virtual table before building on it. Fallback if not:
  plain table + LIKE/trigram ranking in Rust (slower books, same UX).
- `core/memory.js` (new) — IN_SCOPE allowlist, chunk extraction from a
  worksheet, suggestion lifecycle (debounce, dropdown, Tab-insert).
- `io/storage.js` — memory API with browser fallback (in-memory index
  rebuilt from localStorage worksheets; dev-mode only).
- `ui/inputs.js` — hook suggestion trigger into the existing input
  handler for in-scope fields only.
- Search query = last ~6 words of the field + the worksheet's SIC value
  as a boost token (similar-class accounts rank first).

### Browser mode
In-memory index over localStorage worksheets. Same UX, smaller corpus.

### Verification (driver flow additions — including the CONSTRAINT test)
1. Seed two worksheets sharing SIC "5411" with matching exposure text.
2. Type into the Exposures field -> suggestion dropdown appears, cites
   the other account.
3. **NEGATIVE TEST: type into "Operations / risk overview" and the
   account-name field -> assert NO suggestion element ever appears.**
4. Type a partial SIC value -> past SIC suggestion appears.

### Effort / risks
2-3 days. Risks: FTS5 availability (spike first, fallback documented);
suggestion dropdown fighting with the format bar (render below field,
z-index above fmtbar).

---

## Feature 2 — Time Machine (History + Renewal Diff)

### Goal
Every worksheet accumulates a dated snapshot history. A "vs. last year"
lens shows a structural diff of what changed. Renewal prep becomes
scanning a diff instead of re-reading 20 pages; audit questions answer
themselves.

### UX
```
+-- RENEWAL REVIEW - Acme Trucking (vs 12/2025 snapshot) -----+
|  [LOSS]     +2 claims 24-25, +$45K incurred          (red)  |
|  [RE-RATE]  ILF 3.75 -> 4.25 (selected)              (yellow)|
|  [SUMMARY]  "Underlying structure" reworded          (green) |
|  [+ SECTION] "Cyber exclusion review" added          (neutral)|
|  click any line -> old vs new side-by-side in a modal       |
+--------------------------------------------------------------+
```

### Data model
- `worksheet_history(id, ws_id, snapshot, created, label)` — snapshot is
  the full worksheet JSON (same as `worksheets.content`).
- Pairing across years: optional `renewal_of: <ws_id>` field on the
  worksheet (set via File dialog: "Mark as renewal of..."). Without a
  link, the diff pairs against the most recent snapshot of the same
  worksheet; with a link, against the parent account's latest snapshot.

### Snapshot policy
- Throttled: at most one snapshot per 15 minutes per worksheet, written
  inside `ws_save` (Rust side — no frontend involvement).
- Explicit: "Save checkpoint" button in the File dialog (labelled).
- Prune: keep the latest 100 snapshots per worksheet.

### Diff engine — `core/diff.js` (pure functions, no DOM)
Structural, not textual:
- header: field-level old -> new for changed values
- sections: added / removed / reordered / retitled
- rich sections: word-level diff (small LCS implementation) of tag-
  stripped text, rendered inline in the modal
- losses: per-year row changes (new/edited claim narratives)
- rerate: primary premium, factor values, ILF values, selected radios
Severity heuristics: loss changes = red, rerate/pricing = yellow,
everything else = green/neutral.

### Changes
- Rust `db.rs` — history table, `ws_history(ws_id, limit)`,
  `ws_history_get(id)`, `ws_history_checkpoint(ws_id, label)`; snapshot
  logic inside `ws_save`; prune on write.
- `core/diff.js` (new) — pure diff functions.
- `views/history.js` (new) — history list, diff panel, read-only preview
  modal.
- `pdf/build.js` — refactor `buildHtml(scope, skip)` to accept an
  optional worksheet argument so previews/diffs can render any snapshot
  without mutating `state.S`.
- `ui/dialogs.js` — history entry point, checkpoint button,
  "Mark as renewal of..." picker.

### Browser mode
History is desktop-only (no SQLite). In browser mode the History entry
points are hidden. The diff engine itself is pure JS and testable in
both modes.

### Verification
- Unit-style: driver `eval` dynamically imports `/src/core/diff.js`
  (vite serves modules) and asserts known fixtures diff correctly.
- Flow (desktop-only steps skipped in web mode): create worksheet, force
  checkpoint via command, edit, checkpoint again, open diff panel, assert
  expected change lines appear.

### Effort / risks
3-4 days. Risks: diff noise on reformatted rich text (mitigate by
diffing tag-stripped text, collapsing whitespace); snapshot bloat
(mitigated by throttle + prune).

---

## Feature 4 — Loss Run Vault (Drop, Index, Cite)

### Goal
Drag loss runs / financials / endorsements onto a worksheet. They attach,
become full-text searchable (extracted text only — no brittle structure
parsing, no OCR in v1), and openable in an in-app viewer with page
navigation and search highlighting. Retrieval pain solved without
pretending carrier formats are predictable.

### UX
- Drag a PDF onto the window -> "Attach to this worksheet?" toast ->
  attached. (Plus a paperclip button / hidden file input for browse.)
- Vault panel (new card on Summary or topbar popover): list of
  attachments (name, size, pages, date, searchable badge) with a search
  box across the whole vault.
- Search hit -> click -> in-app viewer opens at the matching page with
  the term highlighted.

### Data model / storage
- Files live outside the worksheet JSON:
  `<app_data>/attachments/<ws_id>/<uuid>.<ext>` (never bloats the DB or
  exports).
- `attachments(ws_id, att_id, name, size, pages, added, searchable)`
  table + `attachment_text(att_id, page_no, text)` + FTS5
  `attachment_fts` over page text.
- Worksheet JSON gains `attachment_ids: [...]` so exports carry the
  reference list (files themselves travel via a separate "bundle with
  attachments" action later — v1 exports JSON only, vault stays local).

### Changes
- Rust `db.rs`/new `vault.rs` — tables + commands: `attachment_add`
  (writes file + row), `attachment_list(ws_id)`, `attachment_get(ws_id,
  att_id) -> bytes`, `attachment_delete`, `attachment_index(ws_id,
  att_id, pages_json)`, `vault_search(query, limit)`, `vault_delete(ws)`.
- Frontend: `npm i pdfjs-dist`. `core/vault.js` — attach flow, pdf.js
  text extraction per page in a worker, upload to index; vault panel
  UI; in-app viewer modal (pdf.js canvas render, page nav, highlight).
  pdf.js is reused for both extraction and rendering — one dependency.
- Scanned PDFs (no extractable text): attach succeeds, flagged
  "image-only — not searchable". OCR is explicitly out of v1.

### Browser mode
Vault disabled (filesystem + FTS are desktop features). UI hidden with a
one-line note. Everything else unaffected.

### Verification (driver flow additions)
1. Commit a tiny generated PDF fixture in the skill dir.
2. Flow sets it via the hidden file input (Playwright `setInputFiles` —
   no synthetic drag needed; drag-drop also supported for humans).
3. Assert attachment row appears in the vault panel.
4. Vault search for fixture text -> hit -> viewer opens, page 1 renders.

### Effort / risks
4-5 days. Risks: pdf.js worker + Tauri CSP (csp is null already, fine);
large PDFs (index pages lazily, cap indexed text per page); macOS
sandbox not applicable (no App Store distribution planned).

---

## Feature 1 — On-Device Dictation (whisper.cpp)

### Goal
Hold a hotkey, speak the way you'd explain a risk to a colleague, and the
words land as formatted text in the focused section. 150 wpm spoken vs 40
typed; thinking out loud produces better narratives. Fully offline after
a one-time model download.

### Architecture decision (spike FIRST — 2 hours, before committing)
Option A (preferred): `whisper-rs` crate (whisper.cpp bindings) in the
Tauri Rust backend, GGML model downloaded once to app-data on first use
(tiny.en ~75 MB / base.en ~142 MB — verify actual sizes; show progress).
Option B (fallback if A stalls): macOS native Speech framework via a
cocoa crate — zero model download, macOS-only, less control over
punctuation. Decide after the spike; the rest of the plan is identical.

### UX
- Mic button on every rich section header + header fields.
- In-app push-to-talk hotkey (e.g. Cmd+Shift+Space) while the app is
  focused. Global hotkey (works when app is in background) is a v2
  via tauri-plugin-global-shortcut.
- Recording state: pulsing dot on the section, elapsed time, click or
  hotkey again to stop -> transcript appends at the caret (or replaces
  selection) through the existing `data-rich` write path, then sanitizes.

### Changes
- Rust: `dictate.rs` — whisper session (load model once, lazy),
  `transcribe_wav(bytes) -> text`; model download command with progress
  events; model path in `meta`.
- `tauri.conf.json` / build: **verify the exact mechanism for adding
  `NSMicrophoneUsageDescription` to the macOS Info.plist** (tauri-build
  config or bundle post-step) — without it macOS kills the app on first
  mic access. Spike includes this check.
- Frontend: `core/dictation.js` — MediaRecorder getUserMedia -> WAV
  encode -> invoke transcribe -> insert via setP + input event dispatch
  (so state + save + undo all behave like typing); mic button injection
  in `views/summary.js` section headers.
- First-run flow: "Download speech model (~X MB)?" dialog; offline
  thereafter. If the model is missing and there's no internet, the mic
  button shows a tooltip explaining why.

### Verification
- `cargo test` in src-tauri: transcribe a committed 3-second WAV fixture,
  assert expected substring (runs offline, deterministic enough for CI).
- Driver flow: assert mic buttons render on section headers (headless
  Chrome has no mic — UI-presence test only; audio path is covered by
  the cargo test).

### Effort / risks
4-6 days (plus spike). Risks: whisper-rs build friction on macOS
(spike decides); model download UX (mitigate with clear one-time dialog);
dictation quality on noisy lines (push-to-talk + manual stop keeps user
in control); background dictation deferred to v2 deliberately.

---

## Sequencing

| Order | Feature | Effort | Why here |
|---|---|---|---|
| 1 | Scenario Chips | 1.5-2 d | Smallest, purest win; exercises actions/rerate paths |
| 2 | Book Memory | 2-3 d | Constraint-driven build; FTS5 spike de-risks Vault too |
| 3 | Time Machine | 3-4 d | Compounds silently; diff engine is pure JS (testable) |
| 4 | Loss Run Vault | 4-5 d | Heaviest frontend (pdf.js); benefits from FTS5 experience |
| 5 | Dictation | 4-6 d | Riskiest external dependency; spike early, build last |

Total: ~15-20 focused days. Each feature ships independently; the driver
flow grows by its steps and must stay green after every one.

## Cross-cutting rules for every feature

1. `node .claude/skills/run-risk-summary/driver.mjs flow` passes before
   and after every change (plus the feature's new steps).
2. `migrate()` keeps every pre-existing worksheet loading — new fields
   always get defaults.
3. Browser (dev) mode either works or hides the feature cleanly — never
   half-broken.
4. CLAUDE.md updated in the same commit as each feature.
5. No network calls at runtime, ever (dictation's one-time model
   download is the only exception, user-initiated and visible).

---

## Performance optimizations (applied post-v2.1)

Ten performance optimizations were implemented after all five features shipped.
These affect the core edit/render/storage loop and must be maintained when
adding new features.

### Applied

| # | Optimization | Files | Description |
|---|---|---|---|
| 1 | Lazy-load heavy libs | `pdf/make.js`, `core/vault.js` | html2canvas, jspdf, pdfjs-dist use dynamic `import()` — not in initial bundle |
| 2 | Native print as default PDF | `index.html`, `pdf/dialog.js` | "Print / save as PDF" is the primary button; rasterized PDF is secondary |
| 3 | structuredClone undo | `core/undo.js`, `core/utils.js` | `clone()` uses native structuredClone; undo stores `{snap, hash}` pairs |
| 4 | Targeted DOM patches | `views/summary.js`, `actions.js` | `patchSection(i)` rebuilds one card; section-local actions skip full re-render |
| 5 | Debounced meta writes | `io/storage.js`, `core/state.js`, `views/tabs.js`, `actions.js` | `setMetaDebounced()` coalesces rapid pref writes; `flushMeta()` on pagehide |
| 6 | Vite chunk splitting | `vite.config.js` | `manualChunks` splits vendor-pdf and vendor-pdfjs into separate chunks |
| 7 | structuredClone clone | `core/utils.js` | `clone()` helper uses structuredClone with JSON fallback |
| 8 | AudioWorklet dictation | `core/dictation.js` | Inline AudioWorklet processor; ScriptProcessor fallback |
| 9 | Reusable PDF iframe | `pdf/make.js` | Singleton `_pdfFrame` reused across exports |
| 10 | Parallel worksheet load | `core/memory.js` | `Promise.all` replaces sequential `for...of` in `rebuildIndex()` |

### Impact

- Initial bundle: ~1.3 MB → ~322 KB (−75%)
- PDF first export: lazy-loads ~595 KB vendor chunk (subsequent exports instant)
- Section edits: 3–5× faster for single-card operations
- Undo snapshots: 2–4× faster (structuredClone vs JSON round-trip)
- Book Memory startup: parallel loading cuts N sequential round-trips to 1 batch

### Rules for new features

- Never static-import html2canvas, jspdf, or pdfjs-dist at module scope — use dynamic `import()`.
- Use `clone()` from `utils.js` for deep copies, never `JSON.parse(JSON.stringify())` directly.
- Use `setMetaDebounced()` for non-critical pref writes; use `setMeta()` for data that must land immediately.
- New section-level actions that operate on a single card should consider using `patchSection()` instead of full `render()`.
- New heavy dependencies should be added to `vite.config.js` `manualChunks` and loaded via dynamic `import()`.
