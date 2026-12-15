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

### Sprint 4 — Polish & persistence ✅ (implemented on `sprint-4-polish`; human gate deferred to end-of-project hardening per owner — see WORKLOG / `future-testing.md`)
**Goal:** make the shipped v1 feel finished — keyboard already landed in v0.1 (Ctrl+K/Esc), now persistence + polish.
- **In:**
  - **IndexedDB drafts (opt-in, OFF by default):** per-tool toggle "Save a draft on this device" for PDF Merge, Images→PDF, Image Compress, Image Convert, Text Toolkit, JSON Formatter. Debounced save in `src/lib/drafts.ts`; on return, a banner offers Restore/Discard (never auto-restores). Drafts stay on-device; turning the toggle off clears the draft.
  - **A11y pass:** tool cards become real links (`<a href="#/tool/…">`), heading focus management on tool open, `motion-safe` hover, label audit.
  - **Empty/error polish:** disable transform/format actions on empty input, pre-click multi-file warnings (split modes, batch downloads in the exe), QR length hint, password history clear.
  - **Tests:** extend `scripts/smoke-test.mjs` — keyboard shortcuts, link cards, draft save→reload→restore round-trips (text + files).
- **Out:** new tools (Sprint 6+ owns those), cloud sync, drafts ON by default, auto-restore, code signing (Sprint 5 remainder), clean-machine test.
- **Exit criteria:** `npm run build` ✅ · `npm run test:smoke` ✅ (new count recorded) · `npm run tauri build` ✅ sizes recorded · airplane-mode: full app usable offline in the exe (no network calls exist to fail; verified by code audit + exe smoke). Human `future-testing.md` pass **deferred by owner to the end** — notes come back for a hardening pass; recorded as an explicit deferral in WORKLOG, not a silent skip.

### Sprint 5 — Windows packaging 🚀
Tauri release build: NSIS installer + portable exe from `src-tauri/target/release/`. Clean-machine smoke test (no Node/Rust). README install/run instructions. Signing decision documented. *Exit criteria:* exe runs every tool on a machine that never saw the source.

## Later sprints — simplified flagship clones (the "90% rule")

Owner direction (2026-12-15): after v1, simplify the big paywalled programs people rent monthly
(Photoshop, Word, Acrobat…) to **~90% of daily-use features with 10% of the interface** — one screen,
presets/templates over options, zero bloat. Honest exclusions stay excluded (no generative AI, no
pixel-perfect Word pagination, no plugin ecosystems). Two guardrails still apply: 100% local,
and each clone is still 1–2 jobs shipped as its own tool page.

### Sprint 6 — Image Editor Lite ("Photoshop, minus Photoshop")
- **In:** one image at a time — crop (free + aspect presets), rotate/flip, brightness/contrast/saturation/exposure sliders, filter presets (B&W, sepia, blur, sharpen), text overlay, draw/arrow annotation, resize, export JPG/PNG/WebP, simple undo history.
- **Out:** layers, masks/selections, PSD, content-aware/generative fill, batch (Compress/Convert tools already cover batch).
- **Exit:** a real photo edited end-to-end in the exe; smoke test covers crop+adjust+export.

### Sprint 7 — Document Writer ("Word, minus Word")
- **In:** formatted writing surface (headings, bold/italic, lists, alignment) with live page preview, templates (letter, résumé outline, invoice), export PDF + DOCX (+ plain text/HTML), drafts autosaved on-device (needs Sprint 4 IndexedDB).
- **Out:** tracked changes, comments/collaboration, macros, pixel-perfect Word pagination (preview is honest about flow, not identical).
- **Exit:** a template letter exported to PDF and DOCX that opens cleanly in Word/LibreOffice.

### Sprint 8 — PDF Annotate & Sign ("Acrobat, minus Acrobat")
- **In:** render pages in-app (`pdf.js`, lazy), add/move/delete text notes, arrows/freehand, drawn or uploaded signature + date stamp, flatten and save a new PDF.
- **Out:** editing underlying text, certified e-signatures/legal workflows, OCR. (Redaction-like cover boxes must be labelled visual-only if they ever ship.)
- **Exit:** annotate+sign a real multi-page PDF in the exe; signed output reopens with annotations visible.

### Candidate pool (post-Sprint 8, pick by value/effort when we get there)

| Candidate | Replaces | Local feasibility | Notes |
|---|---|---|---|
| Audio Trim & Convert | audio editor sites | ✅ WebAudio: trim/fade/normalize → WAV | MP3 encode needs a small encoder lib; WAV first |
| Duplicate File Finder | duplicate cleaners (often scareware-paywall) | ✅ Desktop-only: Tauri fs scan + SHA-256 (reuses Hash tool) | Exe-only superpower; review-before-delete UX |
| Batch Rename | bulk rename tools | ✅ Desktop-only: preview list, numbering/find-replace patterns | Exe-only; undo = rename back plan |
| Local Notes | note apps (account-walled) | ✅ Markdown + IndexedDB drafts (Sprint 4) | Daily-driver tool; search included |
| CSV/Sheets Lite | spreadsheet sites | ⚠️ Viewer/sort/filter/convert CSV↔XLSX feasible; full formula engine is a spreadsheet — scope hard | "90%" = view + clean + convert, not Excel |
| Password Vault | 1Password-style managers | ⚠️ AES-GCM vault is doable, but security-critical | Only with dedicated tests + threat model; high bar |
| Video Trim/Mute/Resize | video editor sites | ⚠️ ffmpeg.wasm (~30 MB) or native sidecar — evaluate later | Deferred until packaging cost is accepted deliberately |
| Background Remover / Upscaler | AI photo sites | ⚠️ ONNX models work locally but model files are heavy | Deferred; honesty about quality limits required |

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
