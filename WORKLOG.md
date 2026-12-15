# WORKLOG

Dated log of decisions and changes. Newest first. Update in the same change that does the work.

## 2026-12-15 — Sprint 11: Video Trimmer (spike done — WASM-bundled decision)

**Spike (measured, this machine):** generated a 12 s 720p H.264/AAC sample with system ffmpeg. Native: copy trim 0.09 s, ultrafast re-encode 0.25 s, medium 0.67 s (4 s segment). ffmpeg.wasm in Edge (temp spike project, CDN core): load 1.3 s, **copy trim 84 ms**, ultrafast re-encode **2.3 s**. Sizes: `@ffmpeg/core` tarball 19.68 MiB / single ESM wasm 32.2 MB raw (multi-thread core unusable without SharedArrayBuffer/COOP-COEP in Tauri); native essentials zip 114 MiB, local shared build 243 MiB → sidecar installer ~100 MB+. **Owner decision: bundle single-thread ESM core as Vite asset** (~22 MB installer est., offline, no sidecar). Risks carried into implementation: bundled `?url` load path must be proven first (spike used CDN), wasm FS RAM limits on large files, GPL/LGPL notices for the core, re-encode speed on long clips (progress UI). Full scope in `docs/ROADMAP.md` Sprint 11.

**Delivered:** `src/tools/video-trimmer/` — `ffmpegRunner.ts` (singleton bundled-core loader via `@ffmpeg/core?url` + `@ffmpeg/core/wasm?url`, `trimVideo` copy/re-encode, `extractAudio`, `probeDuration` via ffmpeg log parsing, progress wiring, FS cleanup) and `index.tsx` (video preview with loop-selection enforcement, numeric trim + selection bar, Fast-copy vs Precise-re-encode with CRF, extract-audio MP3/WAV, progress bar, 500 MB guard, preview-unsupported fallback to ffmpeg-probed duration). Registered as tool #18 (new *Video* category) with FFmpeg LGPL/GPL license notice in the guide. **Bundling bug found & fixed:** supplying `classWorkerURL` as a `?url` copy silently hangs `load()` forever (the copied worker's relative imports don't exist in `dist`) — omitting it lets Vite bundle the library's internal worker correctly; documented in the runner.

**Verification:** `npm run build` ✅ — exactly one 30.74 MiB wasm asset emitted, zero external URLs in the video chunk (offline proof) · `npm run test:smoke` **21/21** ✅ (committed 657 KB `test-docs/sample-video.mp4` fixture → copy trim + precise 1 s re-encode with MP4 ftyp + mvhd-duration asserts (±0.35 s) + MP3 extract ID3/frame-sync assert) · `npm run tauri build` ✅ **NSIS 11.19 MiB** / MSI 12.24 MiB (actual — better than the ~22 MB estimate; LZMA on the wasm), exe launch-verified. In-Tauri first-trim (bundled worker under the custom protocol) is on the `future-testing.md` offline-proof checklist (deferred to end-of-project per owner).

## 2026-12-15 — Sprint 10: Audio Trimmer (planned — split from video)

**Owner decisions:** split approved — **Sprint 10 = Audio Trimmer, Sprint 11 = Video Trimmer** (spike-first). Audio exports **WAV + MP3** (lamejs, lazy); features = waveform trim, fades, gain/normalize, tape-style speed 0.5–2×, selection preview. Deferred: pitch-preserving stretch, reverse, EQ/effects, multitrack, recording. Sprint 11 sketch records the ffmpeg wasm-vs-sidecar spike criteria (codec-copy vs re-encode honesty, extract-audio bridge). Full scope in `docs/ROADMAP.md` Sprint 10.

**Delivered:** `src/tools/audio-trimmer/` (`index.tsx` waveform editor with drag/numeric selection, preview transport with loop + playhead, fades/gain-or-normalize/speed controls, offline render; `wav.ts` PCM16 encoder; `peaks.ts` envelope) + shared `src/lib/audio.ts` (peak/gain/normalize/smoothstep-fade sample math, duration/size estimates — reusable by Sprint 11). Exports: WAV (own encoder, source rate) and MP3 via lazy `@breezystack/lamejs` (Int16 conversion, 128/192/320 kbps; >48 kHz sources resample to 48 kHz for the encoder). Registered as tool #17 (new *Audio* category) with honest guide (tape-style speed pitch, 200 MB decode guard, MP3 lossy).

**Verification:** `npm run build` ✅ (lamejs lazy chunk 162 KB) · `npm run test:smoke` **20/20** ✅ (generated 2 s tone WAV → UI trim 0.5–1.5 s → WAV RIFF header + ~1.0 s duration assert; MP3 frame-sync + size assert) · waveform screenshot inspected (selection handles exactly at 25%/75%, dimmed outside region) · `npm run tauri build` ✅ NSIS 3.13 MiB / MSI 4.25 MiB, exe launch-verified. Manual voice-clip checks in `future-testing.md` (deferred to end-of-project per owner).

## 2026-12-15 — Sprint 9: File Tools — duplicates, batch rename, app leftover scanner (planned, full tier)

**Owner decisions:** full scope — registry-driven installed-apps list + parsed uninstall execution (backend re-reads entry, no shell, command shown pre-confirm), orphaned-folder hunter (AppData/ProgramData), post-uninstall leftover scan (files + registry keys; HKCU deletable only after `reg export` backup, HKLM read-only), project-junk report for `C:\Users\j\Projects` (**generated dirs only — whole projects/`.git` never candidates; owner emphasised nothing important may be deleted**). Deletion = Recycle Bin via SHFileOperation, review-first with nothing pre-ticked, backend hard-denies system roots, best-effort restore point (admin may skip). Batch Rename with collision-detecting preview + rollback. Rust backend (`winreg`/`sha2`/`windows` crates), `cargo test` in gate; browser shows desktop-only notice. **Sprint 10 sketched:** separate Audio Trim and Video Trim tools (ffmpeg decision gets its own checkpoint). Full scope in `docs/ROADMAP.md` Sprint 9.

**Delivered:** Rust backend `src-tauri/src/file_tools.rs` (winreg installed-apps from HKLM/HKCU/WOW6432Node with SystemComponent filtering + dedupe; backend re-reads and tokenizes uninstall strings, spawns exe directly — no shell, bare commands refused except system32 msiexec; cancellable progress scans; size→partial→full SHA-256 duplicate grouping; orphan verdicts via normalization + allowlist + age; project-junk scanner that never descends into .git or nested junk; registry leftover scan with reg.exe export backup and HKCU-only deletion; SHFileOperationW Recycle Bin with backend system-path denial; best-effort Checkpoint-Computer restore point; rename plan validation + rollback). Frontend: `src/lib/fileTools.ts`, `DesktopOnly` guard, `RecycleDeletePanel` (two-step confirm + restore-point option), and three tools — Duplicate Finder (keep-oldest/newest helpers), Batch Rename (live collision-checked preview), App Cleaner & Leftovers (Installed/Orphans/Projects/Registry tabs, nothing pre-ticked). Registered as tools #14–16 (Files category); `dialog:allow-open` capability added.

**Verification:** `cargo test` **9 passed** (normalization, command-line tokenization, orphan verdicts, size grouping, rename validation, temp-folder duplicate scan, project-junk synthetic tree proving source/.git untouched, real rename round-trip in temp, system-path recycle denial) + 1 ignored registry test **run explicitly and passing** against this machine's real registry · `npm run build` ✅ · `npm run test:smoke` **19/19** ✅ (landing now 16 cards; desktop-only notices in browser) · `npm run tauri build` ✅ NSIS 3.07 MiB / MSI 4.20 MiB. Honest limit: a synthetic-input drive-through of the exe was started but stopped — it interfered with other open windows on the shared desktop; backend behavior is therefore proven via the Rust integration tests above, and the full human safety checklist (sacrificial folders, throwaway-app uninstall, orphan false positives on this machine incl. `C:\Users\j\Projects`) remains in `future-testing.md` for the end-of-project pass — no real deletions were performed.

## 2026-12-15 — Sprint 5: Windows packaging & hardening closer (in progress)

**Plan/scope:** see `docs/ROADMAP.md` Sprint 5 (expanded). Packaging shipped in Sprint 0; this closer covers the remainders: clean-room test harness (no Sandbox/VM available — verified `WindowsSandbox.exe` absent; isolated-copy + stripped-PATH + temp-profile substitute, true clean-machine run stays on `future-testing.md`), signing decision (artifacts verified `NotSigned` → ship unsigned v1 with SmartScreen instructions + SHA-256 checksums via `scripts/release-checksums.ps1`, revisit certs only for public distribution), single-instance window focus, README install hardening. Out: updater, signing purchase, file associations, other OSes.

**Delivered:** `scripts/clean-room.ps1` (isolated binary copy outside the repo, PATH stripped to system dirs — no Node/Rust — temp-profile env, landing screenshot, single-instance check, clean close), `scripts/release-checksums.ps1` (SHA256SUMS.txt with sizes + Authenticode status per artifact), single-instance plugin (second launch focuses the existing window; `Manager` trait import caught by build), README Install section (installer vs portable, SmartScreen "More info → Run anyway" for unsigned v1, WebView2 requirement + remedy, Get-FileHash verification).

**Verification:** `npm run build` ✅ (via smoke) · `npm run test:smoke` **18/18** ✅ · `npm run tauri build` ✅ NSIS 2.91 MiB / MSI 3.96 MiB, portable 11.02 MiB, all `NotSigned` (verified) · **clean-room PASS** ✅ — copied exe launched with no Node/Rust on PATH, landing screenshot shows all 13 tool cards rendering, second launch produced no duplicate process, clean close. Honest limits: no Windows Sandbox/VM on the dev machine, so the true clean-machine run (fresh Windows install, SmartScreen walkthrough, installer install/uninstall) is on the `future-testing.md` Sprint 5 checklist; WebView2 known-folder profile paths may ignore the temp env redirect (binary independence from the repo/dev-tools is what's proven).

## 2026-12-15 — Sprint 8: PDF Annotate & Sign (planned — core tier)

**Owner decisions:** core annotations only (form filling + continuous scroll deferred as separate candidates); signature by draw pad **and** upload, explicitly convenience images — not certified e-signatures (guide states this). Rendering via lazy `pdfjs-dist` with Vite worker asset; annotations in relative page coordinates over an SVG/DOM overlay; flatten via pdf-lib in one coordinate-conversion helper (flagged highest-risk). Draft persistence is a stretch, not an exit blocker. Out: underlying-text editing, legal e-sign, redaction/OCR/collaboration. Full scope in `docs/ROADMAP.md` Sprint 8.

**Delivered:** `src/tools/pdf-annotate/` — `types.ts` (relative-coordinate annotation model), `flatten.ts` (single pdf-lib coordinate-conversion point: text/fonts, notes, highlights, pen polylines with round joints, shapes/arrows, signature PNGs), `index.tsx` (pdf.js lazy render with cancellation + zoom fit/100/150/200 + page nav, SVG/DOM overlay tools — text, note, pen, arrow, rect, ellipse, highlight, date stamp; select/drag/delete/inspector; undo/redo), `SignaturePad` in `src/components/` (draw→transparent PNG, aspect passed synchronously). Registered as tool #13 with an honest guide (convenience signatures ≠ certified e-signatures; rotated-page caveat). **Draft stretch not taken** — core shipped clean; file+annotations drafts remain a possible fast-follow.

**Verification:** `npm run build` ✅ (pdf.js chunk lazy 444 KB + worker asset 1.2 MB emitted) · `npm run test:smoke` **18/18** ✅ (new annotate check: render→text→pad signature→place→undo→flatten `%PDF-`/page-count; caught a placement race — async image load delaying signature arming — fixed by passing pad aspect synchronously) · drive-through ✅ (fixture PDF: text + scribbled signature placed/selection-inspected in screenshots; exported file independently verified with pypdf — annotation text extractable, signature image embedded, 2 pages preserved) · `npm run tauri build` ✅ NSIS 2.89 MiB / MSI 3.93 MiB (up from 2.43 — pdf.js worker bundled), exe launch-verified. Human checklist (284-page nav, zoom alignment, encrypted/rotated) in `future-testing.md` (deferred to end-of-project per owner).

## 2026-12-15 — Sprint 7: Document Writer (planned — Markdown + DOCX)

**Owner decisions:** editing model = Markdown + live A4/Letter preview (WYSIWYG rejected: paste/export-fidelity risk); **DOCX export included in v1** (`docx` lib, lazy, offline). One block-AST drives preview/PDF/DOCX/HTML so exports can't drift. Templates: Blank, Letter, Résumé skeleton, Meeting Notes, Report/Essay (invoice deferred — needs table/total layout of its own). Drafts reuse Sprint 4 `useToolDraft` (opt-in, JSON payload). Out: WYSIWYG, tracked changes/comments, images, headers/footers, pixel-perfect Word pagination claims. Full scope + architecture + exit criteria in `docs/ROADMAP.md` Sprint 7; syntax fixture `test-docs/document-sample.md`.

**Delivered:** `src/tools/document-writer/` — `markdown.ts` (own block-AST parser: headings/paragraphs/lists/quotes/rules/code/tables/links, inline bold/italic/code nesting, all output HTML-escaped — no raw injection), `pdfExport.ts` (pdf-lib layout: A4/Letter, serif/sans/mono standard-font sets, wrapping incl. char-split overlong URLs, hanging list indents, quote bars, shaded code blocks, pagination), `docxExport.ts` (`docx` lib: Heading styles, numbering-config lists, tables, shaded code, page-size/font sections), `templates.ts` (Blank/Letter/Résumé/Meeting/Report, replace-confirm banner), `slug.ts`, and the editor shell (title, live flow preview, page/font settings, .md load/save, opt-in IndexedDB draft via Sprint 4 machinery). Registered as tool #12 (`document-writer`, Text category) with guide noting the PDF-table limitation honestly.

**Verification:** `npm run build` ✅ (docx chunk lazy 228 KB, pdfExport 5 KB) · `npm run test:smoke` **17/17** ✅ (new: sample-doc preview + PDF `%PDF-` header & page-count assert + DOCX `PK` header + HTML doctype/content; document draft round-trip incl. title) · independent export inspection ✅ (pypdf extracted all sample text incl. wrapped long URL and table rows; DOCX zip contains document.xml with real table + numbering.xml) · `npm run tauri build` ✅ NSIS 2.43 MiB / MSI 3.48 MiB, exe launch-verified. Human Word/LibreOffice open-check in `future-testing.md` (deferred to end-of-project per owner).

## 2026-12-15 — Sprint 6: Image Editor Lite (planned, fuller tier)

**Owner direction:** ship the valuable Photoshop edits, not rotate/crop (every phone already does those).
Chosen scope: **fuller tier** — Tier A correction (exposure/levels/curves/histogram/sharpen/clarity/vibrance/temperature), Tier B one-click presets, Tier C retouch brushes (clone stamp, spot fix, dodge/burn, red-eye, whiten, skin smooth), Tier D pro transform (**perspective straighten first**, then liquify push/pinch), Tier E text/photo/shape overlays. AI background removal explicitly deferred to a later research spike (model bundling size/quality risk) — not promised in Sprint 6. Full scope, architecture, working-size cap (2560px, disclosed in UI), and exit criteria in `docs/ROADMAP.md` Sprint 6.

**Delivered (fuller tier, all groups):** `src/tools/image-editor/` — `engine.ts` (Levels+curves LUT, vibrance/temperature/highlights/shadows/sepia/mono pixel stage, unsharp clarity/sharpen, patch brushes, liquify displacement, homography perspective warp at grid 40), `presets.ts` (7 looks), `index.tsx` (Adjust with live histogram + clickable/draggable curve editor + levels sliders + mono channel mix; Retouch brushes — clone stamp with settable source, spot fix, dodge/burn, red-eye, whiten, skin smooth, liquify push/pinch/bloat; Transform — drag crop + ratios, rotate/flip/fine-rotate, 4-corner perspective with live warp; Composite — text/photo overlays with blend modes, rect/ellipse/arrow shapes; undo/redo history, zoom fit/50/100/200, export JPG/PNG/WebP with quality+resize). Working canvas capped at 2560px with in-UI disclosure. Registered as tool #11 (`image-editor`, Images category) with guide.

**Explicitly out, recorded for end-of-project discussion (owner):** generative fill + content-aware removal flagged as most worth evaluating later — both need AI models (bundled-ONNX exe bloat vs first-use download breaking offline/zero-setup) vs classical approximations (clone/spot ship now). Same evaluation for AI background removal. Layers/PSD/masks/batch/RAW/CMYK/panorama remain out.

**Verification:** `npm run build` ✅ (editor lazy chunk 46 KB) · `npm run test:smoke` **15/15** ✅ (new editor check: open→Vivid preset→dodge stroke→undo→export; smoke caught a canvas fit-zoom collapse bug, fixed) · real-photo drive-through ✅ (900×620 generated photo: perspective handles dragged → live warp → applied; text overlay added/selected — screenshots inspected, mesh grid raised 24→40 for edge quality) · `npm run tauri build` ✅ NSIS 2.36 MiB / MSI 3.41 MiB, exe launch-verified. Human real-photo checklist in `future-testing.md` (deferred to end-of-project per owner).

## 2026-12-15 — Sprint 4: Polish & persistence (in progress)

**Plan/scope:** see `docs/ROADMAP.md` Sprint 4 (expanded). In: opt-in IndexedDB drafts (OFF by default, Restore/Discard banner, never auto-restore) for the 6 file/text tools; a11y (link cards, heading focus, labels); empty-state disabling + multi-download warnings; smoke extended (keyboard, drafts round-trip). Out: new tools, sync, signing, clean-machine test.

**Gate note (owner decision):** the human `future-testing.md` pass is **deferred to the end** by explicit owner choice — features will be tried later and notes brought back for a further polish/hardening pass. Automated gate (build + smoke + tauri build) still applies to this sprint before commit/push.

**Delivered:**
- `src/lib/drafts.ts` (IndexedDB `utilityhub/drafts`, silent-degrade when unavailable) + `src/components/DraftControls.tsx` (`useToolDraft` hook, toggle, Restore/Discard banner). Wired into PDF Merge, Images→PDF, Image Compress, Image Convert, Text Toolkit, JSON Formatter. Drafts OFF by default; toggle-off deletes; banner never auto-restores.
- A11y/polish: tool cards are real links (stretched-link pattern, favourite stays a sibling button), heading receives focus on tool open, `motion-safe` card hover, transform/format buttons disabled on empty input, split/batch multi-download warnings before clicking, QR character-count hint, password history clear, contrast bump in Dropzone, `theme-color` meta.
- Smoke extended 11 → **14 checks**: link cards, Ctrl+K/Esc/heading-focus, text-draft round-trip, file-draft round-trip.

**Verification:** `npm run build` ✅ · `npm run test:smoke` **14/14** ✅ (caught and fixed two draft races: a pending debounced save recreating a just-cleared draft, and an interrupted delete resurrecting one on next launch — fixed via timer cancel + orphan cleanup when the persisted toggle is off) · `npm run tauri build` ✅ NSIS 2.34 MiB / MSI 3.40 MiB (portable exe rebuilt; launch-verified). Offline: no network calls exist in the app (audit + CSP `default-src 'self'`), so airplane-mode holds by construction; exe-side draft persistence is in the pending manual list in `future-testing.md`.

**Gate:** automated ✅ · human pass deferred per owner decision above (end-of-project notes → hardening pass).

## 2026-12-15 — Sprint 0 human smoke (partial) + later-sprint flagship backlog

**Owner smoke pass (partial):** clicked through the exe — navigation/visuals look great. Features not yet tried by owner in the exe, so the Sprint 0 gate stays **partially open**: the manual feature checklist now lives in `future-testing.md` (root) and Sprint 1+ planning is not blocked, but the checklist items remain tracked there until done or waived.

**Large-PDF test (agent-run, real file):** owner placed a 284-page / 2.67 MiB PDF at the repo root. New `scripts/test-large-pdf.mjs` drives the real UI: Split & Extract pages 1–10 and 11–20 → merged back → verified exactly 20 pages with pdf-lib. **Pass.** Root PDFs are now gitignored (`/*.pdf`) — test documents never get committed.

**Test fixtures:** `test-docs/` dummy docs with known expected outcomes — `text-messy.txt` (duplicates ×3 `banana`, empty lines, mixed case: 10 words/10 lines, 8 unique lines), `text-counts.txt` (17 words, 2 sentences), valid/invalid/minified JSON (invalid = trailing comma for the line:col error), `hash-abc.txt` (SHA-256 known answer). Full test menu in `future-testing.md`.

**Backlog decision (owner):** all three flagship lites are wanted as later sprints under a **"90% of daily features, 10% of the interface"** rule — Sprint 6 Image Editor Lite, Sprint 7 Document Writer, Sprint 8 PDF Annotate & Sign, plus a candidate pool (audio trim, duplicate finder, batch rename, local notes, CSV lite, vault, video, background remover). Scoped in `docs/ROADMAP.md` → "Later sprints". No code yet — each gets its own Plan/Scope sprint when its turn comes.

## 2026-12-15 — Sprint process adopted + automated smoke gate (Sprint 0)

**Decision (owner):** every sprint follows Plan → Scope → Implement → Test → Smoke gate (together) → Commit & push, with no sprint starting until the previous smoke gate is recorded. Codified in `AGENTS.md` ("Sprint workflow") and the checklist at the top of `docs/ROADMAP.md`. Sprints land via `sprint-N-<slug>` branches merged to `main`.

**Test gate implemented:** `scripts/smoke-test.mjs` (`npm run test:smoke`, playwright-core + system Edge, no browser download) drives the production build end-to-end — landing/search, all 10 tools incl. real file uploads, downloads, error paths, and a SHA-256 known-answer check. Screenshots in `test-results/` (ignored).

**Result: 11/11 passed** — and the pass earned its keep immediately:

- **Bug found & fixed:** Compress/Convert failed in Edge because `createImageBitmap(File)` rejected a valid PNG and the fallback *also* relied on `createImageBitmap(img)`. `src/lib/image.ts` now falls back to drawing the decoded `HTMLImageElement` directly. Rebuilt + re-smoked green; exe rebuilt with the fix (NSIS 2.34 MiB / MSI 3.39 MiB / portable 10.43 MiB — sizes unchanged).
- Landing assertion was a test bug (strict-mode text match), fixed in the script, not the app.
- Screenshots inspected: landing in the packaged exe (previous entry) + pdf-merge/QR/password in the web build — all render correctly.

**Smoke gate status: automated ✅ · human checklist pending** (owner + agent, in the packaged exe): native Save-dialog downloads, drag-&-drop of a real photo + real PDFs, split-every-page multi-download, QR scan with a phone camera. Sprint 1 does not start until this is recorded here (or explicitly waived).

**Delivery:** Sprint 0 (`sprint-0-foundations`) committed, pushed, and merged to `main` as v0.1.0.

## 2026-12-15 — Project kickoff: docs, stack decisions, scaffold

**Decisions (from owner brainstorm):**
- Desktop packaging: **Tauri 2** (small exe, native dialogs) over Electron (~150MB). Rust 1.98 + Node 24 confirmed installed on dev machine.
- Frontend: **React + Vite + TypeScript + Tailwind CSS** (matches original README promise).
- Scope: **Top-10 tools, no bloat** — PDF core (the original README vision) + general crowd-pleasers people currently hunt on ad/paywall sites (image compress/convert, QR, JSON, text, password, hash). Workflows from the old README (job/study/rental packagers) become *tutorials/presets over PDF Merge* in Sprint 3, not separate tools.
- Removed untracked `confirm.md` (AI summary artifact, not a spec) and git-ignored the name.
- Landing page first: dashboard generated from a tool registry, per-tool "How to use" guides, search/favorites/recents. This is the app's front door in both web and exe.

**Added:**
- `.gitignore` (node/dist/tauri-target/env/installer artifacts; `Cargo.lock` committed).
- `AGENTS.md` (agent + contributor guardrails), this `WORKLOG.md`.
- `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`.
- Rewrote `README.md` to describe the actual (in-progress) project instead of aspirational features.

**Verification:** `node v24.14.1`, `npm 11.11.0`, `cargo/rustc 1.98.0` present.

**Built (v0.1.0, same session):**

- Vite+React+TS+Tailwind v4 scaffold; Tauri 2 shell (`src-tauri/`) with dialog/fs plugins, capabilities scoped to user-chosen save paths, strict CSP, NSIS+MSI bundles.
- **All 10 tools implemented** (not just Sprint 0/1 — tools are small enough that the registry pattern made the full set tractable): PDF Merge & Reorder (+ job/study/rental preset guidance), Split & Extract, Images→PDF, Image Compress, Image Convert & Resize, QR Generator (text/Wi-Fi, PNG/SVG), JSON Formatter (line:col errors), Text Toolkit, Password Generator (crypto RNG + passphrases + entropy meter), Hash/Checksum (SHA-1/256/384/512 + compare). Each tool has registry-driven guide steps/tips.
- Landing dashboard: hero + Ctrl+K search (keyword synonyms), category filters, favorites (★), recents, first-visit explainer; hash routing `#/`, `#/tool/<id>`; per-tool lazy chunks (`pdf-lib`'s 418 KB chunk loads only when a PDF tool opens).
- `npm run build` ✅ green (after fixing lucide `AlertTriangle`→`TriangleAlert`, missing `Minify` icon → `Shrink`, pdf-lib `Uint8Array`→Blob typing via `blobFromBytes`).
- `npm run tauri build` ✅: `utility-hub_0.1.0_x64-setup.exe` (**2.34 MiB** NSIS), `utility-hub_0.1.0_x64_en-US.msi` (3.39 MiB), portable `utility-hub.exe` (10.43 MiB). Identifier fixed to `com.utilityhub.desktop` (`.app` suffix warning) and rebuilt.
- Portable exe smoke-launched: window titled "Utility Hub", landing screenshot-verified rendering inside the webview, clean close.

**Not yet verified (honest gaps):** per-tool E2E in the GUI (especially the native Save dialog flow — needs a human click-through), clean-machine test without Node/Rust, code signing (unsigned → SmartScreen warning is expected for v1). These are Sprint 4/5 exit criteria in `docs/ROADMAP.md`.

## Next

- Human smoke-test pass: one real file through each tool in the packaged exe.
- Sprint 4 polish: IndexedDB opt-in drafts, a11y pass, empty/error states review.
- Sprint 5: clean-machine test, installer polish, signing decision.
