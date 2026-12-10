# Risk Summary — Desktop App

Offline desktop app for commercial casualty underwriters (primary or excess).
Built with Tauri v2 + Vite. No internet, no server, no browser required —
data lives in a local SQLite database.

## Run in development

    npm install
    npm run tauri dev        # opens the native app window with hot reload

(Or `npm run dev` + open http://localhost:1420 in a browser to work on the
frontend alone — it falls back to localStorage in that mode.)

## Build installers

    npm run tauri build      # .app / .dmg on macOS, .msi/.exe on Windows,
                             # .AppImage/.deb on Linux (run on each platform,
                             # or let GitHub Actions do it — see below)

Output lands in `src-tauri/target/release/bundle/`.

## Release pipeline

Push a version tag and GitHub Actions builds all three platforms and
**publishes the release immediately** — fixed `/releases/latest/download/...`
URLs, no GitHub login needed to download:

    git tag v2.0.1
    git push origin v2.0.1

- `../.github/workflows/release.yml` — installers per platform plus the portable
  `windows-x64.zip`: unzip and run `Risk Summary\Risk Summary.exe` directly
  (nothing is installed; unsigned build, so SmartScreen warns once on first run).
- `../.github/workflows/post-release.yml` — regenerates the single-file web app
  with `python3 app/build.py`, uploads it as `Risk-Summary-Browser.html` (the
  zero-install download that runs anywhere with just a browser), then writes
  `SHA256SUMS` covering every asset (`sha256sum -c SHA256SUMS`).

Builds are unsigned for now; add code-signing secrets when ready to distribute
publicly. The dictation model (~74 MB) is fetched once in-app over ordinary HTTPS,
or placed manually as `ggml-tiny.en.bin` in the app-data models folder for fully
offline installs.

## Where data lives

- macOS:  `~/Library/Application Support/com.risksummary.desktop/risk-summary.db`
- Windows: `%APPDATA%\com.risksummary.desktop\risk-summary.db`
- Linux:  `~/.local/share/com.risksummary.desktop/risk-summary.db`

The database has two tables: `worksheets` (one row per worksheet, full JSON)
and `meta` (prefs, saved re-rate defaults, UI state). Schema:
`src-tauri/migrations/001_initial.sql`.

## Layout

    src/
      main.js            boot + wiring (flushes debounced meta on pagehide)
      core/              state, defaults, calc, sanitize, undo, utils, memory, dictation, vault
      io/                storage (SQLite via Tauri / localStorage fallback, debounced meta batching),
                         file-ops (JSON import/export, native dialogs)
      ui/                shell dialogs, format bar, inputs, toasts, modals
      views/             summary / rerate / sheets / tabs renderers + targeted patchSection
      pdf/               fixed-layout HTML builder, lazy-loaded jsPDF assembly, native print path
    src-tauri/
      src/db.rs          SQLite commands (ws_*, meta_*)
      src/files.rs       native save/open dialogs
      migrations/        schema

## Performance architecture

Heavy vendor libraries are **not** in the initial bundle (~322 KB). They are
lazy-loaded via dynamic `import()` and split into separate Vite chunks:

| Chunk | Size | Loaded when |
|---|---|---|
| Main app (`index-*.js`) | ~114 KB | Always (boot) |
| `vendor-pdf` (html2canvas + jsPDF) | ~595 KB | First PDF export |
| `vendor-pdfjs` (pdf.js) | ~491 KB | First vault open |

Other optimizations: native print as the default PDF path, targeted DOM
patches for single-section edits (no full tab rebuild), `structuredClone` for
undo snapshots, debounced meta writes, AudioWorklet dictation, parallel
worksheet loading for Book Memory, and a reusable offscreen PDF iframe.

See `CLAUDE.md` (repo root) for the full architecture reference.
