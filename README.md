# Risk Summary v2 (Dec 2026)

Offline risk-summary worksheets for commercial casualty underwriters. The current
product is the **desktop app** in `desktop/` (Tauri + SQLite, native dialogs,
installers); the single-file web build (`risk-summary.html`) is kept for reference
and as the zero-install fallback.

## Download — any OS, one click

Push a `v*` tag and the release publishes **immediately** (no draft-gated
review): `.github/workflows/release.yml` builds installers for macOS / Windows /
Linux, `post-release.yml` then adds `Risk-Summary-Browser.html` and `SHA256SUMS`.
Everything lives on GitHub Releases only — no third-party hosts, nothing fetched
at runtime.

| Need | Version-free link | First launch |
|---|---|---|
| Any OS, zero install, zero prompts | `/releases/latest/download/Risk-Summary-Browser.html` | open the single file in Chrome/Edge/Safari — full app offline; data stays in that browser |
| Windows desktop app | `/releases/latest/download/windows-x64.zip` | double-click `Risk Summary\Risk Summary.exe`; nothing is installed — unsigned, so SmartScreen warns once: *More info → Run anyway* |
| macOS | Releases page (`…_aarch64.dmg` / `…_x64.dmg`) | unsigned — right-click the app → *Open* past Gatekeeper once |
| Linux | Releases page (`.AppImage` / `.deb`) | `chmod +x Risk-….AppImage`, then run |

Integrity without code-signing: every release ships a `SHA256SUMS` — run
`sha256sum -c SHA256SUMS` beside the downloaded files.

Dictation (desktop only) fetches its ~74 MB speech model once, on first use;
if your network blocks it, drop `ggml-tiny.en.bin` into the app's data/models
folder yourself — transcription is fully offline after that, on every platform.

Building from source: Node 18+ and Rust stable, then `cd desktop && npm install &&
npm run tauri build`.

- Summary sheet, Re-rate sheet (editable factors and ILFs), Pricing, Schedule, Auto, Loss history, Named insureds.
- Saves in the browser as you type. `sample-worksheet.json` is a test account.

## Ease of use
- **Tab badges** — a dot marks sheets that already have data.
- **Ctrl/Cmd+1–7** switches tabs; the last tab you used reopens after a reload.
- **Enter moves down** a column in tables (and between account fields); on the last row, Enter adds a new row.
- **Spreadsheet-style tables** — column letters across the top, row numbers down
  the left. Click a cell, drag across cells for a range, click a row number for
  the whole row, click a letter for the whole column. A floating toolbar offers
  Copy / move row / move column / clear; Cmd+C copies the selection as an
  Excel- and Word-friendly table (TSV + HTML on the clipboard at once).
  Alt+↑/↓ and Alt+←/→ move a selected row/column; Esc clears.
- **Formulas in table cells** — start a cell with `=` and it computes like
  Excel: `=A1*B2`, `=SUM(C1:C9)`, parentheses, and `AVERAGE MIN MAX COUNT
  ROUND ABS`, with Excel-style error display (`#DIV/0!`, `#REF!`, `#CYCLE!`…).
  The cell shows the result and clicking it lets you edit the formula;
  select cells (or a row/column) and press Delete to clear their contents.
  Clipboard copies and PDFs carry the computed value.
- **Paste from anywhere, cleaned** — Excel tab-separated blocks, CSV (quoted
  fields included), and Word/HTML tables all land in the table grid aligned to
  the columns you see (even after columns are reordered). Prose pasted from PDFs
  into a text section is re-joined: mid-sentence line wraps and word-splitting
  hyphens are repaired, blank lines stay paragraphs.
- **Section reorder by drag** — ⠿ grip on a section header; insertion point is
  highlighted; Cmd/Ctrl+Z reverses.
- **Duplicate section** copies a card (with all its content) below itself.
- **Drag to reorder** — grab the ⠿ grip on any section header and drop it where
  you want the section; the insertion point is highlighted, and Cmd/Ctrl+Z
  reverses a reorder. Up/Down buttons remain for keyboard/touch.
- **Expandable format bar** — the sticky toolbar shows the everyday controls
  (B/I/U/S, style, size, color); **More** expands it Apple-Pencil-style to
  lists, indent, highlight, clear and undo/redo, plus chips that spell out the
  🎙 dictation key (⌘⇧M) and the shortcut sheet (⌘/). Open/closed state is
  remembered between sessions.
- **Dictation by keyboard only** — ⌘⇧M anywhere: your words land in the
  focused field (or the last one you were in); Esc cancels. No buttons to hunt.
- **⌘/ shortcut sheet** — every shortcut, grouped, on demand.
- **Collapsible cards** — click the chevron on any section header to fold it; state is remembered.
- **Load example** in the File dialog fills a realistic sample worksheet so you can see the tool in action.
- **Saved timestamp** — the status line shows when the current worksheet was last saved.

## PDF export (PDF dialog)
- **"Print / save as PDF"** (primary) — the system's native PDF engine: instant,
  text stays selectable and searchable, small file. Pick "Save as PDF" in the
  print dialog. Each sheet starts on its own page.
- **"Rasterized PDF"** (secondary) — fixed layout that looks exactly like the
  screen, with page headers, footers, and page numbers. One sheet or all sheets,
  Letter or A4. Use when pixel-perfect fidelity matters more than file size.

Heavy PDF libraries (html2canvas, jsPDF, pdf.js) are lazy-loaded only when
needed — they're not in the initial app bundle, keeping startup fast.

## Keyboard
- Cmd/Ctrl+Z undo, Cmd/Ctrl+Shift+Z (or Ctrl+Y) redo — reverses removed sections,
  rows, columns, resets, and section reordering. Typing uses normal per-field undo.
- Cmd/Ctrl+S saves on the device immediately.
- Alt+Up / Alt+Down moves the section whose title is focused.

## Section order
- Drag the grip (⠿) at the left of a section header to reorder; a line shows where
  it will land. The Account card stays fixed at the top.
- The ↑ / ↓ buttons on each section header are the touch / no-drag path.
- Order prints in the same sequence and is saved with the worksheet.

## Performance

The app is built for responsiveness:

- **~322 KB initial bundle** — heavy libraries (html2canvas ~595 KB, jsPDF,
  pdf.js ~491 KB) are lazy-loaded on demand via Vite code splitting.
- **Native print as default** — the primary PDF path uses the platform's print
  engine (instant, selectable text); the rasterized path is opt-in.
- **Targeted DOM patches** — editing a single section card (add/remove rows,
  fields, or loss groups) updates only that card, not the entire tab.
- **Debounced pref writes** — rapid tab switches or collapse toggles coalesce
  into one batched storage write instead of N individual SQLite calls.
- **structuredClone** — undo snapshots and state cloning use the native
  structured clone algorithm (2–4× faster than JSON serialization).
- **AudioWorklet dictation** — audio capture runs on a dedicated thread,
  preventing glitches during recording.
- **Parallel worksheet loading** — Book Memory loads all saved worksheets
  concurrently for fast startup with large collections.
- **Reusable PDF frame** — the offscreen iframe for PDF rendering is created
  once and reused, eliminating repeated layout costs.

## Folders and rebuilding
- `app/` source (`shell.html`, `style.css`, `app.js`, `pdf.js`) and `build.py`.
  Rebuild with `python3 app/build.py` — regenerates `risk-summary.html` in place.
- `vendor/` the two bundled libraries (html2canvas, jsPDF), inlined into the build;
  the built file needs nothing from disk.
- `test/` browser tests (Playwright, written for the Linux container paths),
  `screenshots-rs/` test screenshots, `reference-assets/` source photos and the
  Nov 20 template (reference material only — nothing builds from it).
- The older Sep 2026 version is in `../13-Risk_Summary/`.
