# End-User UX Audit — Risk Summary v2.1

Method: every end-user-facing surface was walked in both modes (desktop app and
browser), against the implementation plan and against real underwriter workflows
(copying from Excel/Word/PDF, negotiating on a broker call, renewal prep).
Verdicts: **kept** (already logical), **changed** (fixed in this pass),
**noted** (deliberate future work).

## 1. Navigation and chrome

| Surface | Verdict | Notes |
|---|---|---|
| Tab order (Summary → Re-rate → Pricing → Schedule → Auto → Loss history → Named insureds) | kept | Matches the worksheet's own sheet order and the underwriting narrative (risk first, price last). |
| Topbar (File / Vault / Style / PDF) | kept | File holds everything structural; PDF is the output action; Vault/Style are mode-specific. |
| Sticky format bar on every tab | changed | Was always present but fully dimmed with no focused field; now only the format controls dim — the dictation mic stays live (it works regardless of focus). |
| Status line ("Saved · hh:mm") | kept | Doubles as the save-completion signal the smoke test waits on. |
| Browser-mode gaps | changed | Hidden Vault/History buttons now come with a one-line "need the desktop app" note (plan F4 wording). |

## 2. Summary tab

- **Account fields** (kv rows): kept. Enter moves between fields; the mic on each
  row dictates into that field.
- **Section cards**: chevron collapse kept (state remembered). Section tools now
  read ⠿ (drag reorder) · mic · Up · Down · **Duplicate** · Remove — the old
  "Copy" label collided with clipboard "Copy", which now means exactly one thing.
- **Drag-to-reorder**: added. Pointer-event drag (HTML5 DnD never starts under
  automation and is unreliable on touch anyway), live insertion line, Esc
  cancels, snapshot per move so Cmd+Z reverses. Up/Down remain for keyboard.

## 3. Text editing and formatting

- **Format bar**: kept (B/I/U/S, block style, size, color, lists, indent,
  highlight, clear, undo/redo) — the command set matches what Word exposes and
  what underwriters actually use. Selection tracking restores focus, so toolbar
  clicks never lose the caret.
- **Paste in**: changed. Rich fields accept sanitized HTML (Word junk stripped by
  the whitelist) **or** plain text run through `unwrapProse`: PDF line wraps are
  re-joined mid-sentence, split hyphens repaired, blank lines stay paragraphs.
  Table-ish clipboard content is *not* unwrapped (lists survive).
- **Paste into tables**: changed. Order of detection: Excel TSV → Word/HTML
  tables → CSV (quoted fields, `,` or `;`) → multi-line column fill. Column
  mapping follows the **visible** column order (fixed a misalignment that
  appeared once columns were reordered).

## 4. Tables (all five sheets + table sections) — spreadsheet model added

- **Gutters**: column letters (A…) and row numbers (1…) render on every table.
  Click a letter = select column, a number = select row, a cell = select cell,
  drag = range, Shift+click extends.
- **Floating toolbar** on selection: Copy / Row ↑↓ / Col ◀▶ / Clear, with the
  selection label and cell count. Disabled states prevent nonsense moves.
- **Copy out**: Cmd+C (or the toolbar) writes TSV *and* HTML to the clipboard in
  one go, so the selection pastes into Excel as a grid and into Word as a table.
- **Moves**: toolbar or Alt+arrows; snapshot + undo; cells are keyed by column
  id so data follows a reordered column automatically.
- **Kept**: Enter moves down a row, pasting Excel blocks, add row/column,
  per-column delete.

## 5. Re-rate tab

- Headline + formula line kept — the formula shows the arithmetic, which is the
  trust anchor for a broker call.
- **Scenario chips + flip mode**: kept; flip mode now persists across reloads.
- **Print scenario table**: kept (custom print scope, one page).
- Radio-selected factor/ILF rows, HNOA basis select: kept — the green "selected"
  path is visually unambiguous.

## 6. Dictation

- Three entry points, all funneling through one toggle: per-field mic, the
  format-bar mic (always on screen), Cmd+Shift+Space. Target resolution:
  last-focused field, else first rich field on the tab.
- Recording state is visible on whichever mic started it; Esc cancels; the first
  multi-second model load now toasts instead of looking frozen.
- Audio capture now uses AudioWorklet (dedicated audio thread) instead of
  ScriptProcessorNode, preventing main-thread audio glitches. Falls back to
  ScriptProcessor for older browsers.
- Insertion goes through `execCommand('insertText')` so state, debounced save,
  and native undo behave exactly like typing.

## 7. File dialog, history, vault, renewal

- File dialog: list + new/duplicate/example + JSON import/export + history +
  "Mark as renewal of…". Renewal pairing links a worksheet to a parent account
  so History can show "diff vs last year".
- History: throttled automatic snapshots + labelled checkpoints + prune; diff is
  structural (header/sections/losses/rerate) with word-level LCS on rich text;
  "Open as copy" now migrates old snapshots like every other load path.
- Vault: attach → extract → search → in-app viewer; `attachment_ids` on the
  worksheet keeps exports carrying the reference list.

## 8. Performance (applied)

The following performance optimizations are built into the codebase:

| Surface | Change |
|---|---|
| Initial load | Heavy libs (html2canvas, jsPDF, pdf.js) lazy-loaded via dynamic `import()` — initial bundle ~322 KB (was ~1.3 MB) |
| PDF export | Native print is now the primary/default path (instant, selectable text); rasterized PDF is the secondary opt-in |
| PDF export (raster) | Offscreen iframe is reused across exports instead of recreated each time |
| Section edits | Single-card DOM patch (`patchSection`) for kv/yr/grp/row/col actions — no full tab rebuild |
| Undo | `structuredClone` for snapshots (2–4× faster than JSON serialization) |
| Prefs / meta | Debounced batching (`setMetaDebounced`) coalesces rapid toggles into one storage write |
| Book Memory | Parallel worksheet loading via `Promise.all` instead of sequential round-trips |
| Dictation | AudioWorklet for audio capture (dedicated thread, no main-thread glitches) |
| Build | Vite manual chunk splitting (`vendor-pdf`, `vendor-pdfjs`) for better caching |

## 9. Noted (deliberate future work, not done now)

- Sticky table header rows for very long sheets (two-row header complicates it).
- Column resize handles; cell-level formulas/cross-sheet references.
- Global (background) dictation hotkey via tauri-plugin-global-shortcut.
- Scenario-vs-scenario delta columns in the PDF; "bundle with attachments" export.
- Code-signing/notarization so first-launch OS warnings disappear entirely.
