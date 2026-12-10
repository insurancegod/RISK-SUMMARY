---
name: run-risk-summary
description: Build, run, screenshot, and smoke-test the Risk Summary Tauri desktop app (casualty underwriting worksheets). Use when asked to run, start, test, screenshot, or verify the risk-summary app or its re-rate/PDF features.
---

# Run: Risk Summary (Tauri desktop app)

Offline risk-summary worksheets for casualty underwriters. Tauri v2 + vanilla
JS frontend + SQLite. Two surfaces, one driver:

- **Web mode** (the automation harness): the identical frontend served by
  vite at `:1420`, driven headless with Playwright + installed Chrome.
  Full DOM control, screenshots, downloads, `window.RS` eval.
- **Native window** (visual check only): the Tauri app itself. WKWebView has
  no remote debugging, so the native app can be screenshotted but not
  driven — automate through web mode, verify the native shell with
  `desktop-shot`.

Driver: `.claude/skills/run-risk-summary/driver.mjs` (paths below are
relative to `desktop/`). Run everything from `desktop/`.

## Prerequisites

- Node 18+, Rust ≥ 1.94 (`rustup update stable` if older), Xcode CLT
- Google Chrome installed (Playwright uses `channel: 'chrome'`; nothing is downloaded)
- `npm install` in `desktop/` (pulls playwright as a devDependency)

## Build

```bash
npm run build                          # vite production build (~1s)
cd src-tauri && cargo check            # Rust compile check
cd src-tauri && cargo test             # unit tests (incl. dictation transcription; see below)
cd .. && npx tauri build --debug --bundles app   # fast full-bundle verification (~1-2 min)
```

`npm run tauri build --debug …` does NOT work — npm swallows `--debug` and
cargo receives a stray `app` argument. Use `npx tauri build …`.

## Run (agent path) — the driver

```bash
node .claude/skills/run-risk-summary/driver.mjs flow        # full smoke test, ~30s
node .claude/skills/run-risk-summary/driver.mjs e2e         # deep battery, ~90s (import/export, prefs, undo, selection, formulas)
node .claude/skills/run-risk-summary/driver.mjs shot /tmp/rs.png
node .claude/skills/run-risk-summary/driver.mjs eval "RS.TABS.length"
node .claude/skills/run-risk-summary/driver.mjs desktop-shot /tmp/rs-native.png
```

- `flow` runs the real user journey and prints one PASS/FAIL line per step
  (exit 0 = all pass): load example via the File dialog → assert summary
  renders → re-rate headline math ($85,200 from factory factors) → live
  recalc on edit → persistence across reload → save-reliability battery (blur
  flushes the debounced save before it elapses; a simulated storage outage shows
  a sticky error banner that survives further keystrokes, offers Retry +
  recovery-copy download, and clears once a save succeeds) → PDF export downloads a real
  `%PDF` file → scenario chips → book-memory scope rules → diff engine →
  dictation is shortcut-only (no mic buttons; hotkey explains browser mode), expandable format bar + shortcut sheet → drag-grip section reorder (+ undo) →
  table row/column selection, clipboard TSV copy, row/column moves, CSV paste
  and PDF-prose unwrap. Dictation is UI-presence only in web mode — headless
  Chrome has no mic; the audio path is covered by
  `cd src-tauri && cargo test`, whose transcription test skips unless the
  whisper model is present: `RS_WHISPER_MODEL=/path/to/ggml-tiny.en.bin` or
  the app-data default). Screenshots land in `/tmp/rs-flow-*.png`; PDF in
  `/tmp/rs-flow-export.pdf`.
- The driver auto-starts `npm run dev` if nothing serves `:1420`.
- `shot`/`eval` open a **fresh browser profile** — empty localStorage, so
  the app boots with a blank worksheet. `eval` runs against `window.RS`
  (the app's public surface: `RS.state`, `RS.calc`, `RS.render`, ...).
- `desktop-shot` raises the native window (if running) and captures exactly
  its bounds via osascript + `screencapture -R`, clipped to the screen.
  Exits 1 with a hint if the app isn't running. macOS only.

## Run (human path)

```bash
npm run tauri dev    # native window with hot reload; close the window to stop
npm run dev          # frontend-only at http://localhost:1420 (localStorage mode)
```

## Test

No JS unit tests. The driver's `flow` **is** the test suite. Legacy
Playwright tests in `../test/` target the old single-file web build and
don't run here.

## Gotchas

- **Silent handler failures lose data.** Input handlers write into state via
  string paths; if one throws, the DOM still shows typed text but nothing
  reaches state or SQLite. The driver's `pageerror` listener surfaces these
  as `PAGE ERROR:` lines — treat any as a hard failure. (A real instance:
  a `const`-reassignment in `ui/inputs.js setP()` silently discarded all
  typing until the driver caught it.)
- **Web mode and desktop mode are separate storage.** Headless Chrome uses
  per-profile localStorage; the desktop app uses SQLite at
  `~/Library/Application Support/com.risksummary.desktop/risk-summary.db`.
  Driving web mode never touches the user's desktop worksheets.
- **PDF export doesn't auto-download.** The app renders a "Download PDF"
  anchor into `#pdfOut` after building; the driver clicks it and captures
  the `download` event. Don't wait for a download without clicking.
- **Port 1420 is strict.** A leftover standalone `npm run dev` blocks
  `tauri dev` with `error when starting dev server`. Free it with
  `lsof -ti :1420 | xargs kill`.
- **Fresh worksheets show red tab dots** on Re-rate/Pricing/Schedule/Auto
  because factory defaults count as "data". Not a bug.
- **jspdf must stay ≥ 4.2.1** (security advisories affect ≤ 4.2.0).
- The native app cannot be clicked/typed into programmatically (WKWebView,
  no CDP). UI changes are verified in web mode; the native window is a
  rendering check only.
- **Lazy-loaded PDF chunks need a network request.** When the driver tests
  PDF export, the `vendor-pdf` chunk (~595 KB) loads for the first time.
  In dev mode (vite :1420) this is served locally and nearly instant; the
  test still works but may add ~1s on the very first export. Subsequent
  exports in the same session reuse the cached module.
- **Targeted section patches can mask render bugs.** Section-local actions
  (kvAdd/kvDel/yrAdd/yrDel/grpAdd/grpDel/rowAdd/rowDel/colAdd/colDel) use
  `patchSection(i)` instead of full `render()`. If a patch target isn't
  found (wrong tab, stale index), it falls back to full render. If you see
  a DOM inconsistency after a section edit, check that the action path
  matches `^sections\.\d+` and that the current tab is `summary`.
- **Debounced meta writes may not flush in tests.** `setMetaDebounced()`
  buffers writes for 200ms. If a test checks meta state immediately after
  a tab switch or collapse toggle, the write may not have landed yet.
  Use `flushMeta()` or add a small wait in test assertions.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `tauri dev`: `error when starting dev server` | Port 1420 busy: `lsof -ti :1420 \| xargs kill` |
| `desktop-shot`: "Native app is not running" | `npm run tauri dev` first |
| `flow` PDF step times out | Look for `PAGE ERROR:` lines above it — html2canvas/jsPDF failures surface there, not in the dialog |
| `flow` PDF step is slow on first run | Normal — the `vendor-pdf` chunk loads for the first time; subsequent exports are faster |
| Playwright `channel: 'chrome'` launch error | Google Chrome not installed; install it or point `executablePath` at a Chromium build |
| Rust: `requires rustc 1.94` | `rustup update stable` |
