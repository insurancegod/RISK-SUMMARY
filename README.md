# Risk Summary v2 (Nov 2026)

Open `risk-summary.html` in Chrome or Safari. It works offline as one file, with no
installs, no server, and no internet connection.

- Summary sheet, Re-rate sheet (editable factors and ILFs), Pricing, Schedule, Auto, Loss history, Named insureds.
- Saves in the browser as you type. `sample-worksheet.json` is a test account.

## Ease of use
- **Tab badges** — a dot marks sheets that already have data.
- **Ctrl/Cmd+1–7** switches tabs; the last tab you used reopens after a reload.
- **Enter moves down** a column in tables (and between account fields); on the last row, Enter adds a new row.
- **Paste from Excel/CSV** — paste tab-separated values into any table to fill many cells at once.
- **Duplicate section** copies a card (with all its content) below itself.
- **Collapsible cards** — click the chevron on any section header to fold it; state is remembered.
- **Load example** in the File dialog fills a realistic sample worksheet so you can see the tool in action.
- **Saved timestamp** — the status line shows when the current worksheet was last saved.

## Backups (File)
- "Save this worksheet to folder…" — writes straight into a folder you pick, using the
  browser's File System Access API (Chrome/Edge). Falls back to the JSON download if
  that API is unavailable.
- "Open from folder…" — opens a folder picker, lists the saved risk-summary JSONs in it,
  and lets you re-open one to keep working on it.
- "Save this worksheet (JSON)" — one worksheet to a file.
- "Save all worksheets (one file)" — every worksheet on the device in one file.
- "Open a saved file" accepts either kind; for an all-worksheets file it asks before
  replacing worksheets that are already on the device.
- The dialog shows when you last saved a file backup.

## PDF export (PDF dialog)
- "Print / save as text PDF" — the browser's own PDF: text stays selectable and
  searchable, small file. Pick "Save as PDF" in the print dialog. Each sheet starts
  on its own page.
- "Create PDF" — fixed layout that looks exactly like the screen, with page headers,
  footers, and page numbers. One sheet or all sheets, Letter or A4.

## Keyboard
- Cmd/Ctrl+Z undo, Cmd/Ctrl+Shift+Z (or Ctrl+Y) redo — reverses removed sections,
  rows, columns, resets. Typing uses normal per-field undo.
- Cmd/Ctrl+S saves on the device immediately.

## Folders and rebuilding
- `app/` source (`shell.html`, `style.css`, `app.js`, `pdf.js`) and `build.py`.
  Rebuild with `python3 app/build.py` — regenerates `risk-summary.html` in place.
- `vendor/` the two bundled libraries (html2canvas, jsPDF), inlined into the build;
  the built file needs nothing from disk.
- `test/` browser tests (Playwright, written for the Linux container paths),
  `screenshots-rs/` test screenshots, `src/` source photos and the Nov 20 template.
- The older Sep 2026 version is in `../13-Risk_Summary/`.
