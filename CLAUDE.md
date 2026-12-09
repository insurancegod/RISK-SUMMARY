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
- **Render = full innerHTML rebuild**: `views/tabs.js render()` re-renders the active tab from state. Keystrokes never re-render (they mutate state silently); only `recalc()` updates re-rate output cells in place. Structural actions in `actions.js` end with `changed(); render()`.
- **Actions**: `[data-act]` buttons dispatch through the `acts` map in `actions.js`. An action that bails mid-way must `return false` (dispatcher pops the undo snapshot via `popSnapshot()`).
- **Tables are spreadsheet-like**: `views/table.js` renders column letters (`th.colh[data-hcol]`) and row numbers (`td.gut[data-gut]`) plus `data-tbl` on each table; `ui/selection.js` keeps ephemeral selection state (never in the worksheet JSON), paints highlights, shows a floating `#seltbar` toolbar, and answers the document `copy` event with TSV + HTML clipboard data. Row/column moves splice `cols`/`rows` (cells are keyed by column id, so reordering cols moves data with them) and snapshot for undo.
- **Paste pipeline** (`ui/inputs.js`): into table cells — Excel TSV → Word/HTML tables (`gridFromHtmlTable`) → CSV (`csvToTsv`, quoted fields); column mapping follows the visible `cols` array, not cells-object key order. Into rich fields — sanitized HTML, or plain text run through `unwrapProse` (repairs PDF line wraps and split hyphens, keeps blank-line paragraphs).
- **Section reorder**: pointer-event drag (`wireSectionDrag` in `views/summary.js`) snapshots before moving, so Cmd+Z reverses it; Up/Down buttons are the keyboard/touch path. (Pointer events, not HTML5 DnD — headless browsers never start a native drag from synthetic input.)
- **Dictation is keyboard-only by design**: Cmd+Shift+Space funnels through `core/dictation.js toggle()` (target = last-focused editable, else first rich field on the tab); the expanded format bar advertises the key; there are deliberately no mic buttons.
- **Format bar is expandable** (`ui/formatbar.js`): compact core row + animated "More" row (open state persisted in meta `fmtbar`); keyboard shortcuts route through the exported `fmtCommand()`; Cmd+/ opens the shortcut sheet (`openShortcuts` in `ui/dialogs.js`). New shortcuts: ⌘⇧L/⌘⇧O lists, ⌘⇧H highlight, ⌘⇧X strike, ⌘⇧K clear, ⌘⇧↑/↓ move section, ⌘⇧A add row.
- **Undo**: `core/undo.js` snapshots `JSON.stringify(state.S)` before structural edits (Cmd+Z/Y outside inputs). Typing uses native per-field undo.
- **Storage is dual-backend**: `io/storage.js` detects `window.__TAURI_INTERNALS__` → invokes Rust commands (`ws_list/ws_get/ws_save/ws_delete/meta_get/meta_set`); otherwise localStorage with `rs.v1.*` keys — deliberately the same keys as the legacy web version so browser data carries over. All storage functions are async in both modes.

### PDF (two paths, one builder)

`pdf/build.js buildHtml(scope, skip)` produces fixed-layout HTML; `pdf/make.js` rasterizes it with html2canvas and assembles with jsPDF (headers/footers/page numbers); `pdf/print.js` injects it for the platform print engine (selectable text). Both are wired in `pdf/dialog.js`. jspdf must stay ≥ 4.2.1 (security advisories affect ≤ 4.2.0).

### Rust backend (src-tauri/)

- `db.rs` — rusqlite (bundled) at `app_data_dir()/risk-summary.db`; schema applied idempotently at startup from `migrations/001_initial.sql` via `include_str!`. Tables: `worksheets` (full JSON in `content`) and `meta` (KV: prefs, mydefaults, collapsed, current, lasttab, lastExport, whisper_model).
- `files.rs` — native save/open dialogs via `tauri_plugin_dialog::DialogExt` + `blocking_save_file()`/`blocking_pick_file()` (Rust-side dialogs need no frontend ACL entries).
- `dictate.rs` — on-device dictation (whisper-rs / whisper.cpp). A dedicated worker thread owns the `WhisperContext` (loaded lazily on first job — the whisper types are not `Send`, so the context never crosses threads); jobs arrive over an mpsc channel. `dictate_download` fetches ggml-tiny.en.bin (~74 MB, one-time, user-initiated) from HuggingFace into `<app_data>/models/` with `dictate-progress` events; `dictate_transcribe` takes 16-bit PCM WAV bytes, resamples to 16 kHz, returns text. Mic permission is granted via `Builder::on_permission_request`; `NSMicrophoneUsageDescription` lives in `src-tauri/Info.plist`, which Tauri merges automatically into dev + bundled apps.
- Custom app commands require no capability entries; `capabilities/default.json` only grants `core:default`. If you add plugin commands to the frontend, add the matching permission there.
- tauri.conf.json: `identifier: com.risksummary.desktop`, dev URL http://localhost:1420 (must match vite.config.js strictPort).

### Dictation (feature 1 of the v2.1 plan)

- Frontend: `core/dictation.js` — mic buttons are `[data-mic="<path>"]` (rendered by `views/summary.js` on section headers + account fields); recording via ScriptProcessor → OfflineAudioContext resample → WAV encode → `dictate_transcribe` → transcript inserted with `execCommand('insertText')` so the normal input handler covers state/save/undo. Hotkey Cmd+Shift+Space toggles; Esc cancels. Browser mode: buttons render, clicks toast "requires the desktop app".
- Tests: `cargo test` in src-tauri covers WAV parsing/resampling always; `transcribes_speech_fixture` transcribes `src-tauri/tests/fixtures/dictation-sample.wav` and **skips** unless a model exists (`RS_WHISPER_MODEL` env or the app-data default). The driver flow only asserts mic-button presence + graceful browser-mode toast (headless Chrome has no mic).

### Other non-obvious details

- `window.RS` in main.js is a compat surface for the legacy tests and debugging — keep it updated if you rename public functions.
- Rich-text paste is whitelist-sanitized (`core/sanitize.js`); don't widen `OK_TAGS`/`OK_CSS` casually.
- Folder buttons (`#folderRow`) are hidden in Tauri mode (native dialogs replace File System Access API); don't wire them for desktop.
- The web build inlines `vendor/` libs; the desktop app uses npm `html2canvas` + `jspdf` instead.
