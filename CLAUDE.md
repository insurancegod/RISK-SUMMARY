# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this repo is

Offline risk-summary worksheets for commercial casualty underwriters (primary or excess). Two products live here:

- **`desktop/`** — the current product: Tauri v2 desktop app (SQLite storage, native dialogs, installer builds). This is where new work happens.
- **Root (`app/`, `risk-summary.html`, `vendor/`)** — the legacy single-file web version, kept for reference. `app.js` there is one big IIFE; the desktop app is its modularized successor. Don't mix the two codebases; port features forward, not backward.
- `test/` — legacy Playwright tests for the **web** version, written for Linux container paths; they drive `window.RS` (the desktop app also exposes this compat surface). Not runnable on macOS as-is.

## Commands

```bash
# Desktop app (from repo root)
cd desktop
npm run tauri dev                      # run app with hot reload (vite on port 1420, strictPort)
npm run tauri build                    # release installers (.dmg/.msi/.AppImage) in src-tauri/target/release/bundle/
npx tauri build --debug --bundles app  # fast verification build (~1-2 min; NOTE: `npm run tauri build --debug` does NOT work — npm eats the flag)
npm run dev                            # frontend-only in a browser (falls back to localStorage)
npm run build                          # vite production build only (~1s) — verifies JS compiles
cd src-tauri && cargo check            # Rust compile check
cd src-tauri && cargo test             # Rust unit tests (dictation transcription test skips without the speech model; see below)

# Legacy web version
python3 app/build.py                   # regenerates risk-summary.html by inlining app/* + vendor/*
```

No linter or JS unit tests. The smoke-test suite is the skill driver:
`cd desktop && node .claude/skills/run-risk-summary/driver.mjs flow` — drives
the real UI headless (Playwright + Chrome against vite :1420) and verifies
load-example, re-rate math, live recalc, persistence, and PDF export. See
`desktop/.claude/skills/run-risk-summary/SKILL.md`. Rust needs rustc ≥ 1.94
(tauri-plugin-dialog); machine is on 1.100 via rustup.

Releases: push a `v*` tag → `.github/workflows/release.yml` builds Win/macOS/Linux and attaches installers to a **draft** GitHub release.

## Architecture (desktop/)

### Data model — the worksheet JSON

The entire app state is one JSON object (`state.S`): `{v, id, created, updated, header[], sections[], rerate{}, renewal_of, attachment_ids[], sheets{pricing,schedule,auto,losses,named}}`. `renewal_of` pairs a worksheet with a parent account for the Time Machine "vs last year" diff; `attachment_ids` is the Loss Run Vault reference list (files live outside the JSON). Sections have `type: rich | losses | twocol | kv | table`. Every editable element is addressed by a **string path** (`"sections.0.groups.1.rows.2.html"`) and carries a unique `id` for structural refs (selected factor/ILF/limit, table columns). `migrate()` (core/defaults.js) fills missing keys from `newWorksheet(null)` on load — keep it working so old JSON files open.

### Frontend conventions (vanilla ES modules, no framework)

- **Single source of truth**: `core/state.js` exports `state` (mutable object: `S`, `prefs`, `myDefaults`, `collapsed`, `curTab`). Mutate `state.S` directly; call `changed()` after edits (debounced save) or `saveNow()` to force.
- **data-attribute protocol**: views render HTML with `data-rich` / `data-txt` / `data-cell` / `data-num` / `data-val` / `data-sel` attributes; `ui/inputs.js` handles all input/change/paste/keydown globally and writes into `state.S` via path setters. New editable fields must follow this protocol, not add per-element listeners.
- **Render = full innerHTML rebuild with targeted patches**: `views/tabs.js render()` re-renders the active tab from state. Keystrokes never re-render (they mutate state silently); only `recalc()` updates re-rate output cells in place. Structural actions in `actions.js` end with `changed(); render()`, **but** section-local actions (kvAdd, kvDel, yrAdd, yrDel, grpAdd, grpDel, rowAdd, rowDel, colAdd, colDel) use `patchSection(i)` from `views/summary.js` — a targeted DOM update that rebuilds only the changed card's body instead of the entire tab. `patchSection` falls back to full `render()` if the card isn't found (e.g. wrong tab).
- **Actions**: `[data-act]` buttons dispatch through the `acts` map in `actions.js`. An action that bails mid-way must `return false` (dispatcher pops the undo snapshot via `popSnapshot()`).
- **Tables are spreadsheet-like**: `views/table.js` renders column letters (`th.colh[data-hcol]`) and row numbers (`td.gut[data-gut]`) plus `data-tbl` on each table; `ui/selection.js` keeps ephemeral selection state (never in the worksheet JSON), paints highlights, shows a floating `#seltbar` toolbar, and answers the document `copy` event with TSV + HTML clipboard data. Row/column moves splice `cols`/`rows` (cells are keyed by column id, so reordering cols moves data with them) and snapshot for undo.
- **Table formulas (Excel-style)**: a cell whose content starts with `=` holds a formula; `views/formulas.js` owns the parser/evaluator (same-table refs `A1`..`AZ99` matching the gutter letters, ranges in function args, `SUM AVERAGE MIN MAX COUNT ROUND ABS`, Excel-style error tokens incl. `#CYCLE!`). State keeps the formula string; cell render, clipboard copy and PDF export all show the computed value via `cellDisplay()`. Focusing a formula cell swaps its text to the formula and back on blur (`wireFormulas`); `refreshTable()` recomputes dependents in place after each cell edit (skipping the focused cell). Delete/Backspace with a selection clears those cells' contents, as does the floating toolbar's Clear button (both undoable; the keyboard path only fires when focus is outside an editable, or on a freshly focused formula cell, so in-cell typing keeps native char deletion and Esc stays deselect-only). `pdf/build.js` keeps original row indices so filtered rows still reference gutter numbers.
- **Paste pipeline** (`ui/inputs.js`): into table cells — Excel TSV → Word/HTML tables (`gridFromHtmlTable`) → CSV (`csvToTsv`, quoted fields); column mapping follows the visible `cols` array, not cells-object key order. Into rich fields — sanitized HTML, or plain text run through `unwrapProse` (repairs PDF line wraps and split hyphens, keeps blank-line paragraphs).
- **Section reorder**: pointer-event drag (`wireSectionDrag` in `views/summary.js`) snapshots before moving, so Cmd+Z reverses it; Up/Down buttons are the keyboard/touch path. (Pointer events, not HTML5 DnD — headless browsers never start a native drag from synthetic input.)
- **Dictation is keyboard-only by design**: Cmd+Shift+M funnels through `core/dictation.js toggle()` (target = last-focused editable, else first rich field on the tab); the expanded format bar advertises the key; there are deliberately no mic buttons.
- **Format bar is expandable** (`ui/formatbar.js`): compact core row + animated "More" row (open state persisted in meta `fmtbar`); keyboard shortcuts route through the exported `fmtCommand()`; Cmd+/ opens the shortcut sheet (`openShortcuts` in `ui/dialogs.js`). New shortcuts: ⌘⇧L/⌘⇧O lists, ⌘⇧H highlight, ⌘⇧X strike, ⌘⇧K clear, ⌘⇧↑/↓ move section, ⌘⇧A add row.
- **Undo**: `core/undo.js` snapshots `state.S` before structural edits (Cmd+Z/Y outside inputs). Snapshots use `structuredClone` (via `clone()` from `utils.js`, 2–4× faster than `JSON.parse(JSON.stringify())`) with a `JSON.stringify` hash only for the dedup check. Stack stores `{snap: clonedObject, hash: string}` pairs. Typing uses native per-field undo.
- **Clone helper**: `utils.js clone()` uses native `structuredClone` with a `JSON.parse(JSON.stringify())` fallback for older runtimes. All code that deep-copies state uses this — don't call `JSON.parse(JSON.stringify())` directly.
- **Storage is dual-backend**: `io/storage.js` detects `window.__TAURI_INTERNALS__` → invokes Rust commands (`ws_list/ws_get/ws_save/ws_delete/meta_get/meta_set`); otherwise localStorage with `rs.v1.*` keys — deliberately the same keys as the legacy web version so browser data carries over. All storage functions are async in both modes. A **debounced** variant `setMetaDebounced(key, value)` coalesces rapid pref writes (collapse toggle, tab switch, flip mode) into a single 200ms batch; `flushMeta()` forces any pending batch immediately (called on `pagehide`/`visibilitychange`). Use `setMetaDebounced` for non-critical prefs; use `setMeta` for data that must land immediately.
- **Parallel worksheet loading**: `core/memory.js rebuildIndex()` loads all worksheets concurrently via `Promise.all` (was sequential). The chunk cache per-worksheet avoids re-reading unchanged worksheets.

### PDF (two paths, one builder)

`pdf/build.js buildHtml(scope, skip)` produces fixed-layout HTML.

**Native print** (default, primary button): `pdf/print.js` injects the HTML into the platform print engine — instant, text stays selectable/searchable, small file. This is the recommended path for most users.

**Rasterized PDF** (secondary button): `pdf/make.js` rasterizes the HTML with html2canvas and assembles with jsPDF (headers/footers/page numbers). Use when pixel-perfect layout fidelity matters more than file size.

Both paths are wired in `pdf/dialog.js`. jspdf must stay ≥ 4.2.1 (security advisories affect ≤ 4.2.0).

**Lazy loading**: html2canvas, jspdf, and pdfjs-dist are all loaded via dynamic `import()` — they are not in the initial bundle. Vite splits them into separate chunks (`vendor-pdf` ~595 KB, `vendor-pdfjs` ~491 KB) fetched only on first use (PDF export or vault open). The initial app bundle is ~322 KB (was ~1.3 MB before the split).

**Reusable iframe**: `pdf/make.js` maintains a singleton offscreen iframe (`_pdfFrame`) that's created once and reused across exports. Between exports the frame's content is cleared, not the frame destroyed — avoids repeated iframe creation/layout costs.

### Vite build configuration

`vite.config.js` uses `build.rollupOptions.output.manualChunks` to split heavy vendor libraries into separate chunks (`vendor-pdf`: jspdf + html2canvas; `vendor-pdfjs`: pdfjs-dist). Combined with dynamic `import()`, this ensures these chunks are only fetched when the user actually opens the PDF export dialog or Loss Run Vault. The main app bundle contains only application code (~114 KB gzipped to ~37 KB).

### Rust backend (src-tauri/)

- `db.rs` — rusqlite (bundled) at `app_data_dir()/risk-summary.db`; schema applied idempotently at startup from `migrations/001_initial.sql` via `include_str!`. Tables: `worksheets` (full JSON in `content`) and `meta` (KV: prefs, mydefaults, collapsed, current, lasttab, lastExport, whisper_model).
- `files.rs` — native save/open dialogs via `tauri_plugin_dialog::DialogExt` + `blocking_save_file()`/`blocking_pick_file()` (Rust-side dialogs need no frontend ACL entries).
- `dictate.rs` — on-device dictation (whisper-rs / whisper.cpp). A dedicated worker thread owns the `WhisperContext` (loaded lazily on first job — the whisper types are not `Send`, so the context never crosses threads); jobs arrive over an mpsc channel. `dictate_download` fetches ggml-tiny.en.bin (~74 MB, one-time, user-initiated) from HuggingFace into `<app_data>/models/` with `dictate-progress` events; `dictate_transcribe` takes 16-bit PCM WAV bytes, resamples to 16 kHz, returns text. Mic permission is granted via `Builder::on_permission_request`; `NSMicrophoneUsageDescription` lives in `src-tauri/Info.plist`, which Tauri merges automatically into dev + bundled apps.
- Custom app commands require no capability entries; `capabilities/default.json` only grants `core:default`. If you add plugin commands to the frontend, add the matching permission there.
- tauri.conf.json: `identifier: com.risksummary.desktop`, dev URL http://localhost:1420 (must match vite.config.js strictPort).

### Dictation (feature 1 of the v2.1 plan)

- Frontend: `core/dictation.js` — mic buttons are `[data-mic="<path>"]` (rendered by `views/summary.js` on section headers + account fields); recording via **AudioWorklet** (preferred, runs on a dedicated audio thread) with a **ScriptProcessorNode** fallback for older browsers → OfflineAudioContext resample → WAV encode → `dictate_transcribe` → transcript inserted with `execCommand('insertText')` so the normal input handler covers state/save/undo. Hotkey Cmd+Shift+M toggles; Esc cancels. Browser mode: buttons render, clicks toast "requires the desktop app".
- The AudioWorklet processor source is embedded inline (`RECORDER_PROCESSOR_SRC`) to avoid a separate file — it's registered as a blob URL at recording start. The processor transfers Float32Array buffers to the main thread with zero-copy (`postMessage(copy, [copy.buffer])`).
- Tests: `cargo test` in src-tauri covers WAV parsing/resampling always; `transcribes_speech_fixture` transcribes `src-tauri/tests/fixtures/dictation-sample.wav` and **skips** unless a model exists (`RS_WHISPER_MODEL` env or the app-data default). The driver flow only asserts mic-button presence + graceful browser-mode toast (headless Chrome has no mic).

### Other non-obvious details

- `window.RS` in main.js is a compat surface for the legacy tests and debugging — keep it updated if you rename public functions.
- Rich-text paste is whitelist-sanitized (`core/sanitize.js`); don't widen `OK_TAGS`/`OK_CSS` casually.
- Folder buttons (`#folderRow`) are hidden in Tauri mode (native dialogs replace File System Access API); don't wire them for desktop.
- The web build inlines `vendor/` libs; the desktop app uses npm `html2canvas` + `jspdf` + `pdfjs-dist` instead.
- `vault.js` is statically imported by `main.js` (for `wireVault` boot) but also dynamically imported by `ui/dialogs.js`. Vite warns about this but the chunking is still correct — the heavy lib (`pdfjs-dist`) inside vault.js is lazy-loaded via `async function pdfjs()`, so it's split into its own chunk regardless.

## Performance architecture (optimizations applied)

These are the ten performance optimizations built into the codebase. Understanding them is critical before making changes — some touch the core edit/render/storage loop.

### 1. Lazy-loaded heavy libraries

`html2canvas`, `jspdf`, and `pdfjs-dist` are **not** in the initial bundle. They use `await import(...)` at the call site:
- `pdf/make.js`: `loadPdfLibs()` does dynamic imports of html2canvas + jspdf, cached in singletons.
- `core/vault.js`: `async function pdfjs()` does dynamic import of pdfjs-dist, cached.

If you add a new heavy dependency, follow this pattern — never static-import it at module scope.

### 2. Native print as default PDF path

The PDF dialog's primary button is now "Print / save as PDF" (native platform print engine). The rasterized html2canvas + jsPDF path is the secondary "Rasterized PDF" button. This is in `index.html` button order + styling.

### 3. structuredClone for undo snapshots

`core/undo.js` stores `{snap: clonedObject, hash: string}` pairs. The snapshot itself uses `clone()` (which calls `structuredClone`); `JSON.stringify` is only used for the dedup hash comparison (cheap string equality). Both undo and redo stacks use the same format.

### 4. Targeted DOM patches for section-local actions

`views/summary.js` exports `patchSection(i)` which rebuilds only one card's `.card-b` innerHTML. `actions.js` uses this for `kvAdd`, `kvDel`, `yrAdd`, `yrDel`, `grpAdd`, `grpDel`, `rowAdd`, `rowDel`, `colAdd`, `colDel` when the action path matches `sections.N...` and the current tab is `summary`. Everything else (section add/delete/duplicate, tab switches, re-rate changes) still does full `render()`.

### 5. Debounced meta batching

`io/storage.js` exports `setMetaDebounced(key, value)` which buffers writes and flushes after 200ms of inactivity. Used by: collapse toggle (`state.js`), tab switch (`tabs.js`), flip mode (`actions.js`). `flushMeta()` forces a write immediately — called on `pagehide` and `visibilitychange` in `main.js`. Use `setMeta` (immediate) for data that must persist right now (e.g. `mydefaults`); use `setMetaDebounced` for rapid toggles.

### 6. Vite manual chunk splitting

`vite.config.js` `build.rollupOptions.output.manualChunks` splits `jspdf` + `html2canvas` into `vendor-pdf` and `pdfjs-dist` into `vendor-pdfjs`. These chunks are fetched lazily. Result: initial bundle dropped from ~1.3 MB to ~322 KB.

### 7. structuredClone over JSON round-trip

`utils.js clone()` uses native `structuredClone` (available in all Tauri targets: Safari 15.4+, Chromium 98+) with a JSON fallback. This is used everywhere that deep-copies state: `calc.js scenarioSetup()`, `actions.js rrReset/rrSaveDefaults/chipSave`, `undo.js` snapshots, `defaults.js newWorksheet`. Never use `JSON.parse(JSON.stringify(obj))` directly.

### 8. AudioWorklet for dictation

`core/dictation.js` uses AudioWorklet (inline processor via blob URL) to capture audio on a dedicated thread. This prevents main-thread audio glitches during recording. Falls back to ScriptProcessorNode if `actx.audioWorklet` is unavailable. The processor transfers Float32Array buffers with zero-copy (`postMessage(data, [data.buffer])`).

### 9. Reusable PDF iframe

`pdf/make.js` creates one offscreen iframe (`_pdfFrame`) on first PDF export and reuses it for all subsequent exports. The frame's `#flow` content is cleared between exports (`innerHTML = ''`) instead of destroying and recreating the frame. `getFrame()` checks if the cached frame is still in the DOM (it could have been removed externally).

### 10. Parallel worksheet loading for Book Memory

`core/memory.js rebuildIndex()` loads all worksheets concurrently via `Promise.all(ix.map(async ...))`. Previously it was a sequential `for...of` loop with N round-trips. Combined with the per-worksheet chunk cache (only re-reads worksheets whose `updated` stamp changed), startup cost drops dramatically for large worksheet collections.
