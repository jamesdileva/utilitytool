# Roadmap — sprints & the Top-10 tool list

## Selection criteria for the Top 10

A tool earns a slot only if **all** are true:

1. People routinely Google it and land on an ad-heavy site, a paywall, or an upload-first service.
2. It can be done **100% locally** in the browser/webview — no backend, no API key, no network.
3. It does **1–2 jobs** well (one clear input → one clear output).
4. Its heavy dependencies can be lazy-loaded so the landing page stays instant.

## The Top 10 (v1)

| # | Tool | Category | Does | Replaces |
|---|---|---|---|---|
| 1 | **Merge & Reorder PDFs** | PDF | Join multiple PDFs into one; reorder/remove pages-files before merging | Adobe/med-online PDF mergers |
| 2 | **Split & Extract PDFs** | PDF | Split by ranges/every-N pages, or extract selected pages to a new PDF | PDF splitters |
| 3 | **Images → PDF** | PDF | Multiple images (ordered) → one PDF, fit-page options | image-to-pdf converters |
| 4 | **Compress Images** | Images | Batch JPG/PNG/WebP: resize + quality → smaller files, before/after sizes | TinyPNG-style sites |
| 5 | **Convert & Resize Images** | Images | PNG/JPG/WebP conversion + width/height resize | converter sites |
| 6 | **QR Code Generator** | Generators | Text/URL/Wi-Fi QR, size + color, PNG/SVG download | QR generator sites (often paywalled for hi-res) |
| 7 | **JSON Formatter** | Developer | Format/minify/validate with line:col errors, copy/download | JSON formatter sites |
| 8 | **Hash / Checksum** | Developer | SHA-1/256/384/512 of text *or file*; compare two hashes | checksum generators |
| 9 | **Text Toolkit** | Text | Word/char/line counts, case conversion, trim/dedupe/sort lines, find & replace | word-counter & text-cleaner sites |
| 10 | **Password Generator** | Generators | Crypto-secure passwords/passphrases + strength meter, copy only | password generator sites |

### Workflows (not separate tools — Sprint 3 presets over PDF Merge)

From the original README vision, folded into Merge & Reorder as named presets + tutorials:

- 🧾 **Job Application Packager** — resume + cover letter + certificates, in order, one PDF.
- 📚 **Study Pack Builder** — slides + notes + assignments in study order.
- 🏠 **Rental Application Packager** — ID + proof of income + references.
- 🧾 Receipt Combiner — receipts in date order (manual order; auto-detection deferred).

## Sprint execution checklist (every sprint, no exceptions)

Governed by `AGENTS.md` → "Sprint workflow". Each sprint, in order:

- [ ] **Plan** — sprint goal + exit criteria written here; WORKLOG stub created
- [ ] **Scope** — in/out list agreed; deferrals named, not silently dropped
- [ ] **Implement** — on branch `sprint-N-<slug>` (never straight to `main`)
- [ ] **Test** — `npm run build` ✅ · `npm run test:smoke` ✅ (pass count recorded) · `npm run tauri build` ✅ when packaging/native code changed
- [ ] **Smoke gate** — automated screenshots reviewed + human checklist in the packaged exe, recorded in WORKLOG. **No gate, no next sprint.**
- [ ] **Commit & push** — branch pushed → merged to `main` → `main` pushed → branch deleted; WORKLOG updated in the same series

## Sprint plan

### Sprint 0 — Foundations & landing ✅ (this kickoff)
Docs (AGENTS/WORKLOG/ARCHITECTURE/ROADMAP), Vite+React+TS+Tailwind+Tauri scaffold, tool registry, landing dashboard (search, categories, favorites, recents), shared primitives (dropzone, file list, guide, download abstraction). *Exit criteria:* `npm run build` green; landing renders all 10 cards from the registry; each card's guide visible.

### Sprint 1 — PDF core
Merge & Reorder, Split & Extract, Images → PDF (`pdf-lib`). File order/remove, page ranges, plain-language errors for corrupt/encrypted PDFs. *Exit criteria:* real PDFs merge/split/images→PDF in browser **and** packaged exe.

### Sprint 2 — Images + QR
Compress Images, Convert & Resize (Canvas), QR Generator (`qrcode` lib, lazy). *Exit criteria:* batch flows with before/after sizes; QR downloads at chosen resolution.

### Sprint 3 — Text / Dev / Security + workflows
JSON Formatter, Hash/Checksum, Text Toolkit, Password Generator. Workflow presets on PDF Merge (job/study/rental packs) as guided tutorials. *Exit criteria:* standalone tools usable without touching files; presets documented.

### Sprint 4 — Polish & persistence
Keyboard: `/` or Ctrl+K focuses search, Esc back to dashboard. Empty/error states everywhere. **IndexedDB drafts** (opt-in save/restore of sessions on-device). Accessibility pass (labels, focus, contrast). *Exit criteria:* airplane-mode test — full app usable offline in exe.

### Sprint 5 — Windows packaging 🚀
Tauri release build: NSIS installer + portable exe from `src-tauri/target/release/`. Clean-machine smoke test (no Node/Rust). README install/run instructions. Signing decision documented. *Exit criteria:* exe runs every tool on a machine that never saw the source.

## Explicitly deferred (with reasons — revisit quarterly)

| Idea | Why deferred |
|---|---|
| Video/audio compress & convert | ffmpeg.wasm ≈ 30 MB+ and slow; busts the "small exe, fast landing" budget. Revisit if a native FFmpeg-sidecar Tauri pattern proves safe. |
| PDF → Word/Excel, OCR | Client-side results are inaccurate/misleading; heavy engines (tesseract.js). Honest tools only. |
| AI summaries, chat, currency, weather, etc. | Need a network service or API key — violates local-only (AGENTS.md #3). |
| PDF compress (true recompression) | `pdf-lib` can't recompress streams meaningfully; image-downscale variant only, labelled experimental, if ever. |
| Cloud sync / accounts / telemetry | Contradicts the product promise. Never without a new architecture decision. |
| macOS / Linux / mobile builds | Windows-first per the brief; Tauri makes later ports cheap but untested ports are just bugs. |

## "Easier to use" backlog (landing-page ideas)

- Search by keyword/synonym ("join pdf" → Merge) via registry `keywords`.
- Favorites (pin) + Recents row on the dashboard.
- Per-tool guide: numbered steps, 2–3 tips, and a "files never leave this device" privacy line.
- Before/after file sizes on image/PDF outputs; friendly errors ("That PDF looks encrypted — remove its password first").
- Keyboard-first: Ctrl+K search, Enter opens top hit, Esc returns home.
