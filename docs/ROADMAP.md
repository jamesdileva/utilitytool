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

### Sprint 5 — Windows packaging & hardening closer ✅ (implemented on `sprint-5-hardening`; true clean-machine run deferred to `future-testing.md`)
Packaging itself shipped in Sprint 0 (NSIS/MSI/portable exe every sprint since). This closer finishes the original Sprint 5 remainders:
- **Clean-room test (must):** no Windows Sandbox/VM on the dev machine (verified), so the honest substitute is `scripts/clean-room.ps1` — copies the built exe *outside* the repo to an isolated folder, launches it with a stripped PATH (no Node/Rust on it) and a fresh temp profile (LOCALAPPDATA/APPDATA), screenshots the landing inside the packaged exe, and verifies clean close. A true clean-machine run (friend/family PC or Sandbox-enabled machine) stays on the `future-testing.md` checklist — recorded, not faked.
- **Signing decision (must, documented):** artifacts verified `NotSigned`. Decision: ship v1 unsigned with SmartScreen instructions ("More info → Run anyway") + SHA-256 checksums published per release via `scripts/release-checksums.ps1`; revisit code-signing (OV/EV cert cost + identity) only when distributing publicly beyond the owner.
- **Single-instance (must):** second launch focuses the existing window instead of spawning duplicates (Tauri single-instance plugin).
- **README install instructions (must):** installer vs portable exe, SmartScreen steps, WebView2 requirement/troubleshooting, checksum verification.
- **Out:** auto-updater, code-signing purchase, macOS/Linux, file associations/deep-links, window-state persistence plugin.
- **Exit criteria:** clean-room script passes with screenshot · `npm run build` + `npm run test:smoke` ✅ · `npm run tauri build` ✅ sizes+signature status recorded · README reviewed as a first-time installer would read it. Human clean-machine + SmartScreen walkthrough deferred to `future-testing.md` end-of-project pass (recorded, not skipped silently).

## Later sprints — simplified flagship clones (the "90% rule")

Owner direction (2026-12-15): after v1, simplify the big paywalled programs people rent monthly
(Photoshop, Word, Acrobat…) to **~90% of daily-use features with 10% of the interface** — one screen,
presets/templates over options, zero bloat. Honest exclusions stay excluded (no generative AI, no
pixel-perfect Word pagination, no plugin ecosystems). Two guardrails still apply: 100% local,
and each clone is still 1–2 jobs shipped as its own tool page.

### Sprint 6 — Image Editor Lite ("Photoshop, minus Photoshop") ✅ implemented (fuller tier; human gate deferred to end-of-project)
**Goal (owner direction):** not phone-gallery rotate/crop — the valuable pro edits people pay for:
correct a badly shot photo, retouch skin/blemishes, fix red-eye, straighten a keystoned document
photo, rescue a scanned page. One image, one screen, presets over panels.

**Baseline (included, not the headline):** open JPG/PNG/WebP (HEIC still out), crop ratios + free crop,
rotate 90°/flip/fine-rotate, zoom fit/100% in a scroll viewport, undo/redo history, export
JPG/PNG/WebP with quality + resize. Working canvas capped at 2560px longest edge (UI discloses
downscale from originals — honest limit, existing Compress tool covers full-res batch work).

**Tier A — Correction (must):** exposure, brightness, contrast, saturation, vibrance, temperature/tint,
highlights/shadows, sharpen, clarity (local contrast), basic Levels (black/white point + gamma),
master RGB Curves editor (draggable points), live histogram. Fast path via `ctx.filter`; LUT/pixel
ops for vibrance/temperature/levels/curves; slider input throttled to animation frames.

**Tier B — Presets (must):** one-click looks that set the Tier A state (non-destructive, resettable):
Vivid Pop, Matte Fade, Warm Film, Cool Clean, Portrait Soft, Mono (B&W with channel-mix weights),
Sepia. No AI "filters" — only math we can explain.

**Tier C — Retouch brushes (must):** common brush size/opacity, interpolated dabs along strokes:
clone stamp (click sets source, stroke paints the offset sample), spot fix (blurred sampled patch —
labelled honestly, *not* content-aware), dodge, burn, red-eye (desaturate/darken reds under brush),
teeth whiten (brighten + desaturate highlights under brush), skin smooth (blend a blurred copy).

**Tier D — Pro transform (must, owner chose fuller tier; perspective first):**
1. **Perspective straighten:** draggable 4-corner quad over the image, live triangle-mesh warp
   preview, Apply bakes (transparent corners kept or edge-extend fill choice).
2. **Liquify lite:** push (drag displaces pixels), pinch/bloat brushes with falloff, strength control.
   Defaults stay subtle — cartoonish results are the user's choice, warned in the guide.

**Tier E — Composite/annotate (must):** text overlays (text/size/colour/bold, drag to move, delete),
photo overlay (add image, drag/scale/opacity, blend modes: normal/multiply/screen/overlay/soft-light),
shape/arrow drawing for screenshots. Overlays stay editable until export flatten.

**Out (explicit):** layers/masks/selection tools (lasso/magic wand), PSD read/write, generative fill,
content-aware object removal, AI background removal (most-demanded but model-size/quality risk —
separate research spike after Sprint 6, not promised here), batch editing, RAW/HEIC, CMYK/print,
panorama/HDR merge.

> **End-of-project discussion list (owner, 2026-12-15):** revisit the "Out" items once the core
> editor ships — especially **generative fill** and **content-aware removal**, which may be worth
> adding. Honest constraint to evaluate then: both need AI models. Options to weigh at that time:
> bundled ONNX models (exe size balloons past the current 2.3 MB), a user-downloaded model pack on
> first use (breaks the offline, zero-setup promise), or classical patch-based approximations
> (Sprint 6's clone/spot tools — no magic claimed). Same evaluation applies to AI background
> removal. No decision until that discussion.

**Architecture:** `src/tools/image-editor/` — `index.tsx` (state/history/layout), `engine.ts`
(pixel LUTs, patch brushes, triangle warp, liquify displacement — pure-ish, canvas-in/out),
`presets.ts`, `panels.tsx` (Adjust/Retouch/Transform/Overlay UI), `types.ts`. Pipeline: base canvas
(baked edits: brushes/warp/crop) → adjustments baked at render → overlays → export canvas.
Registry entry + guide (with honest "working size" and liquify warnings) ships with the tool.

**Exit criteria:** Tiers A–E all functional · `npm run build` ✅ · smoke extended (open→preset→brush
stroke→undo→export download) ✅ recorded · `npm run tauri build` ✅ sizes recorded · manual checks
added to `future-testing.md` (real photo: exposure rescue, clone-stamp object removal, red-eye flash
photo, keystoned document straightened) — human pass deferred to end-of-project per owner, automated
gate must pass before merge.

### Sprint 7 — Document Writer ("Word, minus Word") ✅ implemented (Markdown model + DOCX; human gate deferred to end-of-project)
**Owner decisions:** editing model = **Markdown + live A4 preview** (same source drives every export;
rich-text WYSIWYG rejected as export-fidelity/paste risk); **DOCX export included in v1** (`docx` npm
library, lazy chunk, fully offline generation).

- **Editor (must):** title field + markdown textarea with a one-line syntax cheat-sheet; live page
  preview (A4/Letter aspect, shadow page, honest flow wording — not pixel-identical Word pagination).
  Own small parser → block AST (`markdown.ts`): headings 1–3(+4–6 styled as 3), paragraphs, bullet &
  numbered lists, quotes, horizontal rules, code fences, links (http/https/mailto only), inline
  bold/italic/code, tables (preview + DOCX; PDF renders rows as wrapped text in v1). All input escaped
  before HTML generation — no raw-HTML injection path.
- **Templates (must):** Blank, Letter, Résumé skeleton, Meeting Notes, Report/Essay. One click replaces
  the document (with confirm-free undo via draft/Reset-to-template note). Invoice stays a later
  candidate (needs table layout + totals, its own scope).
- **Exports (must):**
  - **PDF** (`pdfExport.ts`, `pdf-lib`): real layout engine — A4/Letter, margins, serif/sans/mono
    standard fonts (regular/bold/italic/bold-italic), word-wrap (overlong tokens char-split), lists
    with markers, quotes indented, code blocks on shaded boxes, automatic page breaks. Long documents
    paginate; nothing silently truncates.
  - **DOCX** (`docxExport.ts`, `docx` lib): styles for headings/body, bold/italic/code runs, bullet &
    numbered lists, quotes, tables, page size + font from settings. Opens in Word/LibreOffice/Docs.
  - **HTML** (standalone file, inline CSS mirroring the preview) + plain-text download of the markdown.
  - Filenames slugified from the document title.
- **Settings (must):** page size (A4/Letter), font (Serif/Sans/Mono) — applied consistently to preview,
  PDF, and DOCX. Word count/reading time reuse Text Toolkit logic where practical.
- **Drafts (must):** reuse Sprint 4 `useToolDraft` — opt-in toggle saves `{title, content, font,
  pageSize}` as JSON text to IndexedDB; restore banner on return. Load/save `.md` files too.
- **Out:** WYSIWYG editing, tracked changes/comments/collaboration, macros, headers/footers/page
  numbers, embedded images, .doc (legacy), pixel-perfect Word pagination claims.
- **Architecture:** `src/tools/document-writer/{index.tsx, markdown.ts, pdfExport.ts, docxExport.ts,
  templates.ts}` — AST is the single source for preview/PDF/DOCX/HTML so exports can't drift apart.
- **Exit criteria:** a template letter exported to PDF + DOCX opens cleanly in Word/LibreOffice
  (manual check listed in `future-testing.md`) · `npm run build` ✅ · smoke extended (template load →
  preview renders → PDF header/page-count assert, DOCX zip-header assert, HTML download) ✅ recorded ·
  `npm run tauri build` ✅ sizes recorded (note the lazy `docx` chunk size honestly). Sample doc with
  every syntax feature: `test-docs/document-sample.md`.

### Sprint 8 — PDF Annotate & Sign ("Acrobat, minus Acrobat") ✅ implemented (core tier; human gate deferred to end-of-project)
**Owner decisions:** scope = **core annotations** (form filling deferred, continuous-scroll deferred);
signature = **draw pad + upload**. All signatures are convenience images flattened into the PDF —
the guide states plainly they are *not* certified legal e-signatures.

- **Rendering (must):** `pdfjs-dist` lazy-loaded by this tool only, worker via Vite `?url` asset
  (works in browser + Tauri webview; verified in build). Current-page canvas render with
  cancellation on page/zoom change, prev/next + page-number input, zoom Fit/100/150/200%.
  Password-protected files fail with the friendly plain-language message (pdf.js password exception
  mapped). Rotated pages: rendering follows pdf.js; flatten alignment on rotated pages is a stated
  limitation to verify in manual testing.
- **Annotations (must)** — per-page, stored in relative (0–1) page coordinates so zoom can't drift them:
  text boxes (click-to-place, content/font family+style/size/colour in the inspector), sticky notes,
  freehand pen strokes, arrows/rectangles/ellipses, translucent highlight rectangles, and a one-click
  date stamp. Create by tool-click/drag; select by clicking; drag to move; Delete key/button removes;
  inspector edits the selected item (text, colour, stroke width, opacity, font size, signature width).
  Undo/redo over annotation snapshots.
- **Signature (must):** draw pad (pointer canvas → transparent PNG) **or** upload a signature image;
  either becomes a placeable overlay (click to place, drag to move, width/opacity sliders).
- **Flatten/export (must):** `pdf-lib` draws every annotation into a *new* PDF (original untouched):
  text with standard fonts, highlight rectangles (opacity), pen strokes as joined segments with round
  joints, shape strokes, note markers, embedded signature PNGs. Coordinate flip (pdf.js top-left →
  PDF bottom-left) handled in one tested conversion helper (`flatten.ts`) — this is the sprint's
  highest-risk code and gets a visual screenshot check.
- **Draft stretch (only if core lands clean):** reuse Sprint 4 `saveDraft` directly to persist
  {file blob + annotations JSON} behind the opt-in toggle. Not an exit blocker.
- **Out:** form-field filling (deferred candidate), continuous multi-page scroll view (deferred),
  editing underlying text/images, certified e-signatures/legal workflows, OCR, redaction (visual
  cover boxes would mislead — excluded), comments/collaboration, PDF layers/attachments.
- **Architecture:** `src/tools/pdf-annotate/{index.tsx, types.ts, flatten.ts, SignaturePad.tsx}` —
  SVG overlay (`viewBox` = page points) for strokes/shapes/highlights + positioned DOM for
  text/notes/signatures; pdf.js and pdf-lib both lazy (tool chunk only).
- **Exit criteria:** annotate+sign a real multi-page PDF in the exe, reopened output shows every
  annotation in the right place · `npm run build` ✅ · smoke extended (open fixture → canvas renders →
  text annotation → signature pad stroke → place → undo → export `%PDF-` + page-count assert) ✅
  recorded · screenshot-verified overlay/flatten alignment · `npm run tauri build` ✅ sizes recorded
  (pdf.js chunk reported honestly). Manual checklist in `future-testing.md` (284-page navigation,
  zoom-change alignment, encrypted file, rotated page behaviour).

### Sprint 9 — File Tools: duplicates, batch rename & app leftover scanner ✅ implemented (full tier, desktop-only; human safety pass deferred to `future-testing.md`)
**Owner decisions:** full scope incl. registry uninstaller execution; deletions via **Windows Recycle Bin**
(SHFileOperation), review-first, **nothing pre-ticked**; owner projects live under `C:\Users\j\Projects`
(full of stale data, but nothing important may be deleted by false positives — safety design below).

Three new registry tools (category *Files*, desktop-only — in browser they show a clear "desktop app" notice):
1. **Duplicate Finder** — pick folders → size-group → SHA-256 hash groups (partial-hash prefilter) →
   wasted-space groups with per-file size/age → checkbox review → Recycle Bin.
2. **Batch Rename** — pick a folder → preview pipeline (find/replace, prefix/suffix, numbering
   start/step/pad, case, extension) with collision detection → execute with rollback-on-failure.
3. **App Leftover Scanner & Uninstaller** — tabs: *Installed apps* (registry HKLM/HKCU/WOW6432Node:
   name/publisher/version/location/size; Uninstall runs the parsed command — backend re-reads the
   registry entry, tokenizes quotes, never via shell, exact command shown before confirming,
   quiet-string optional off by default) · *Orphaned folders* (top-level AppData Local/Roaming +
   ProgramData folders matching no installed app/publisher, confidence + size + last-used) ·
   *Project junk* (under a chosen projects root: generated dirs only — `node_modules`, `target`,
   `.venv`/`venv`, `__pycache__`, `dist`/`build`/`out`/`bin`/`obj`, `.next`, caches — sized and aged;
   whole projects and `.git` are never deletion candidates) · *Registry leftovers* (post-uninstall scan
   of HKCU/HKLM\Software key names vs app/publisher; HKCU deletable only after `reg export` backup to a
   quarantine folder, HKLM listed read-only).

**Safety guardrails (exit-blocking):** deletion targets always user-checked (no pre-selection);
backend hard-denies system roots (`C:\Windows`, `Program Files`, drive/profile roots) even if the UI
asks; Recycle Bin restore path explained in-guide; best-effort System Restore point offered before
deletion batches (needs admin — failure warns and never blocks, since Recycle Bin is the safety net);
orphan confidence is heuristic and labelled as such (portable apps don't appear in the registry —
false positives are expected and the UI must say so).

**Architecture:** Rust commands in `src-tauri/src/file_tools.rs` registered in `lib.rs` —
`list_installed_apps`, `run_uninstaller` (by registry key id, re-read backend-side), `scan_duplicates`
(Channel progress + cancel flag), `scan_orphans`, `scan_project_junk`, `scan_registry_leftovers`,
`export_registry_key` (via `reg.exe`), `delete_registry_key_hkcu`, `delete_to_recycle_bin`
(`windows` crate SHFileOperationW, FOF_ALLOWUNDO), `create_restore_point` (best-effort PowerShell),
`list_dir_entries`, `execute_rename` (validate-collisions-then-rename with reverse rollback).
Crates: `winreg`, `sha2`, `windows` (Shell features). Capabilities: add `dialog:allow-open`;
custom commands need no fs-plugin scope. Rust unit tests for name normalization/matching/grouping/
rename-validation pure functions (`cargo test` joins the gate). Browser mode: tools detect non-Tauri
and explain desktop-only instead of failing.

**Exit criteria:** duplicates found in a sacrificial test folder and recycled (restorable) ·
batch rename preview catches a deliberate collision and a clean rename round-trips ·
orphan/project-junk reports reviewed against this machine (false positives recorded honestly) ·
one harmless app uninstalled via the tool + leftover scan listed its keys · `npm run build`,
`cargo test`, `npm run test:smoke` (desktop-only notices + cards), `npm run tauri build` ✅ recorded.
Manual safety checklist in `future-testing.md` — real deletions only on sacrificial copies first.

### Sprint 10 — Audio Trimmer ✅ implemented (owner split: audio here, video = Sprint 11)
**Owner decisions:** separate Audio tool now (most audio people handle comes from video, but audio-only
files deserve their own simple path); exports **WAV + MP3**; feature tier = trim core **+ speed**.

- **Input (must):** WAV/MP3/OGG/M4A (WebAudio `decodeAudioData` — codec support follows the system);
  undecodable/oversized files fail with a plain message (warn past ~200 MB decoded — in-memory model).
- **Waveform editor (must):** peak waveform canvas (min/max columns from channel data), drag to select
  the trim region with handles + numeric start/end (seconds), zoom-to-selection not in v1. Selection
  duration / resulting size estimate shown before export.
- **Edits (must):** trim to selection; fade-in/fade-out (0–5 s, applied at the selection edges);
  volume gain slider (−24…+12 dB with clipping warning) **or** Normalize (peak → −1 dBFS) — one or the
  other per export; speed 0.5×–2× rendered offline (pitch follows tape-style; labelled honestly,
  no pitch-preserving stretch in v1).
- **Preview (must):** play selection / play full via AudioBufferSource + GainNode, stop, loop-selection
  toggle. Preview applies gain/fades audibly where cheap (gain node + scheduled fade ramps).
- **Export (must):** WAV (own PCM16 encoder in `src/lib/audio.ts`, interleaved, keeps channels/rate)
  and MP3 (`@breezystack/lamejs`, lazy in-tool chunk, 128/192/320 kbps select). Render pipeline:
  OfflineAudioContext applies speed → trim slicing is sample-accurate reads from the decoded buffer →
  gain/normalize + fade envelope computed on samples → encode. Filename from source stem + suffix.
- **Out:** pitch-preserving stretch, reverse (deferred candidate), effects/EQ/reverb, multitrack,
  OGG/FLAC encoding, metadata editing, recording.
- **Architecture:** `src/tools/audio-trimmer/{index.tsx, wav.ts, peaks.ts}` + shared sample math
  (fades/gain/normalize) in `src/lib/audio.ts` so Sprint 11 video-audio can reuse it. Registry +
  guide (memory limits, speed = tape-style pitch change, MP3 is lossy by design).
- **Exit criteria:** trim a real voice clip (selection + fade + normalize) → WAV and MP3 both play back
  at the expected duration (±0.1 s) · `npm run build` ✅ · smoke extended (generated WAV fixture →
  decode → trim via UI/numeric → export WAV header/duration + MP3 header asserts) ✅ recorded ·
  `npm run tauri build` ✅ sizes recorded. Manual checks in `future-testing.md` (real voice memo,
  podcast snippet from a video's extracted audio later, clipping audibility).

### Sprint 11 — Video Trimmer ✅ implemented (WASM-bundled; human gate deferred to end-of-project)
**Spike results (measured 2026-12-15, this machine):** ffmpeg.wasm **copy trim 84 ms** and ultrafast
re-encode **2.3 s** for a 4 s 720p segment in Edge (single-thread core, CDN-loaded in the spike);
native ffmpeg copy 90 ms / ultrafast 0.25 s / medium 0.67 s (same segment). Sizes: `@ffmpeg/core`
tarball 19.68 MiB compressed (single ESM wasm = 32,232,419 bytes raw; package's second UMD copy is
not bundled), multi-thread core needs SharedArrayBuffer/COOP-COEP (unavailable in Tauri custom
protocol — single-thread only). Native sidecar: gyan essentials zip = **114 MiB** download alone;
local shared build folder = 243 MiB — installer would balloon to ~100 MB+. **Decision (owner):
bundle the single-thread ESM core as a Vite asset** (offline, no sidecar/AV issues; installer grows
to an estimated ~22 MB — measured at the gate). First implementation task is proving the bundled-asset
load path (`load({coreURL, wasmURL, workerURL})` from `?url` imports) in build + Tauri — the spike
loaded from CDN, bundling/offline is the risk to burn down first.

- **Editor (must):** open video (MP4/WebM/MOV/MKV where the browser can preview; decode for ffmpeg is
  broader than preview — unsupported preview still trims via ffmpeg probed duration, labelled honestly);
  `<video>` preview with seek + play-selection (loop-in-region preview, timeupdate enforcement);
  trim by numeric start/end (+ drag timeline range if cheap), duration/output-size estimates per mode.
- **Trim modes (must, labelled honestly in UI):**
  - *Fast copy* (`-c copy`, input-seek): near-instant, but the start snaps to the nearest keyframe —
    output may begin a few seconds early / differ from the requested start. Say so before exporting.
  - *Precise re-encode* (libx264 ultrafast default, CRF quality select): frame-accurate, slower
    (progress bar; wasm ≈9× native on the spike segment — minutes-scale for long clips, warned).
  Output MP4 (H.264 + AAC, faststart moov) — WebM only if the bundled core's encoders prove present.
- **Extract audio (must):** export the trimmed (or full) soundtrack as MP3/WAV via ffmpeg directly —
  the bridge to Sprint 10's Audio Trimmer (mention it in both guides).
- **Engine care (must):** virtual-FS memory limits stated (large files warn past ~500 MB — wasm FS
  holds input+output in RAM); progress events wired to a determinate bar with time-remaining fallback;
  core loads lazily on first video-tool use with its own loading state; GPL/LGPL license notices for
  the bundled ffmpeg core recorded in the tool guide/README (implementation task).
- **Out:** transitions/effects/titles, multi-track editing, subtitles burn-in, speed ramping (Sprint 10
  audio speed is tape-style only — video speed is a later candidate), AV1/high-bitrate guarantees.
- **Architecture:** `src/tools/video-trimmer/{index.tsx, ffmpegRunner.ts}` — runner module owns the
  singleton FFmpeg instance, bundled-asset URLs, exec wrappers (copy/re-encode/extract), and progress.
- **Exit criteria:** bundled-core load proven offline (dist contains exactly one wasm asset; app works
  with network disabled) · trim a real-ish clip both modes + extract MP3, durations verified (±0.5 s
  copy-keyframe caveat aside; ±0.1 s re-encode) · `npm run build` ✅ · smoke extended (fixture video →
  UI trim → MP4 header/ftyp + duration probe asserts) ✅ recorded · `npm run tauri build` ✅ with the
  actual installer size reported honestly. Manual checks in `future-testing.md`.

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
