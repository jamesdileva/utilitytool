# Future testing — smoke gate record & manual test plan

Living record for the sprint smoke gates (see `AGENTS.md` → "Sprint workflow", step 5).
Update this file + `WORKLOG.md` as items pass. A sprint gate is closed only when
every box is checked or an explicit waiver with a reason is recorded here.

## Sprint 0 (v0.1.0) — gate status: PARTIAL PASS

| Check | Result | Date | Notes |
|---|---|---|---|
| Automated UI smoke (`npm run test:smoke`, Playwright/Edge, production build) | ✅ 11/11 | 2026-12-15 | All 10 tools exercised incl. uploads/downloads/error paths (see `test-results/`) |
| Large real-world PDF (`scripts/test-large-pdf.mjs`) | ✅ Pass | 2026-12-15 | 284-page / 2.67 MiB PDF: UI reported 284 pages, extracted 1–10 and 11–20, merged back to exactly 20 pages |
| Packaged exe launches + landing renders | ✅ Pass | 2026-12-15 | `utility-hub.exe` screenshot-verified |
| Owner click-through (navigation/visual) | ✅ Pass | 2026-12-15 | "Clicked in and everything looked great" — features not yet tried by owner |
| Owner feature checklist in the exe (below) | ⏳ Pending | — | Native dialogs + real files automation can't reach |

**How to re-run the automated tests**

```powershell
npm run test:smoke                                      # build + 11-check UI smoke test
node scripts/test-large-pdf.mjs <path-to-a-big-pdf>     # split 1-10 + 11-20, merge back, verify
```

## Dummy test docs (`test-docs/` — committed, intentionally flawed)

| File | Tool | Try this | Expected result |
|---|---|---|---|
| `text-messy.txt` | Text Toolkit | Paste in → stats check | 10 words, 10 lines; `banana` appears 3×, plus duplicates/empty lines/mixed case |
| `text-messy.txt` | Text Toolkit | "Trim each line", then "Remove duplicate lines", then "Remove empty lines" | Leading spaces gone from `cherry`; 8 unique lines after dedupe; 9 lines before dedupe minus its duplicates — verify counts as you go |
| `text-messy.txt` | Text Toolkit | Find `banana`, replace with `orange`, Replace all | 3 replacements reported; `BANANA` (uppercase) untouched (replace is case-sensitive) |
| `text-messy.txt` | Text Toolkit | UPPERCASE, then Sort A–Z | All-caps text, lines alphabetised |
| `text-counts.txt` | Text Toolkit | Paste in | 17 words, 2 sentences, 1 line |
| `json-valid.json` | JSON Formatter | Load file → Format (2 spaces) | Valid badge; tidy 2-space output |
| `json-invalid.json` | JSON Formatter | Load/paste → look at error | Invalid flagged with line/column near the trailing comma on the `"tools"` array |
| `json-minified.json` | JSON Formatter | Format, then Minify | Pretty-prints, then collapses back to one line |
| `hash-abc.txt` | Hash / Checksum | Hash file contents as text `abc`, SHA-256 | `ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad`; paste it into Compare → Match |

PDFs for manual tests: use any large local PDF (kept out of git — see `.gitignore` `/*.pdf`).
The automated smoke script generates its own tiny PDF fixtures.

## Manual feature checklist — packaged exe (pending)

Run in `src-tauri/target/release/utility-hub.exe` (or the NSIS installer), not the browser:

- [ ] **Merge:** drag-drop 2 real PDFs, reorder with ↑/↓, Merge → native Save dialog → open result, page order correct
- [ ] **Split:** extract a range from a real PDF; then "Every page separate" on a small PDF and observe the sequential save dialogs in the exe
- [ ] **Images → PDF:** drag in phone photos (one sideways — note it stays sideways), A4 style, open the PDF
- [ ] **Compress:** real JPG photo → before/after sizes sane, image not visibly ruined; Download all works
- [ ] **Convert:** PNG with transparency → JPG (white background expected) and → WebP
- [ ] **QR:** generate link QR, scan with phone camera → correct URL; Wi-Fi QR joins the network
- [ ] **JSON:** `json-invalid.json` error location is actually where the file is broken
- [ ] **Text:** run the `test-docs/text-messy.txt` sequence above
- [ ] **Password:** generate + copy into a text editor (clipboard works in the exe); passphrase mode reads sensibly
- [ ] **Hash:** downloaded installer checksum — hash the setup `.exe`, compare with itself pasted in → Match
- [ ] **Persistence:** star a favorite, use a tool (recents), close + reopen the exe → both survive
- [ ] **Keyboard:** `Ctrl+K` focuses search on the dashboard; `Esc` returns from a tool
- [ ] **Error paths:** password-protected PDF shows the friendly message (not a crash); HEIC photo shows the "export as JPG" message

## Sprint 4 additions (pending manual pass in the exe)

Automated equivalents pass in the browser build (`npm run test:smoke`, 14/14 — incl. draft save→reload→restore and keyboard checks). Verify the desktop-specific storage behaviour:

- [ ] **Drafts survive app restarts:** Text Toolkit → enable "Save a draft on this device" → type something → close the exe → reopen → banner offers restore → text comes back
- [ ] **Draft toggle-off sticks:** turn the draft toggle off, close + reopen the exe → no banner (orphaned drafts clean themselves unseen)
- [ ] **File draft:** PDF Merge with the toggle on, close + reopen → Restore brings the same filenames back
- [ ] **Keyboard in exe:** `Ctrl+K` focuses search, `Esc` exits a tool, Tab reaches tool cards with a visible focus ring

## Sprint 6 Image Editor Lite (pending — manual pass after implementation)

- [ ] **Exposure rescue:** badly underexposed photo → exposure/highlights/clarity sliders → exported JPG looks usable, histogram visibly shifts right
- [ ] **Levels/curves:** flat grey scan → levels black/white points + an S-curve → contrast restored without clipping skin tones to mush
- [ ] **Presets:** Vivid Pop / Matte Fade / Mono (channel mix) each visibly change the photo; Reset returns to the unedited look
- [ ] **Clone stamp:** paint a small distracting object (bin, sign edge) away — source marker follows the stroke offset
- [ ] **Spot fix + skin smooth:** blemish dabbed away; skin softened without turning waxy at low opacity
- [ ] **Red-eye:** flash portrait with red eyes → red-eye brush over each eye → red gone, pupil stays dark
- [ ] **Dodge/burn:** burn a distracting bright background corner, dodge a shadowed face — gradual, no hard brush circles
- [ ] **Perspective:** photo of a document/sign taken at an angle → drag corners → text rectangle-straight, Apply, export
- [ ] **Liquify:** subtle pinch on a portrait (small strength) — push/pull works; crank it and confirm the "cartoonish" warning in the guide matches reality
- [ ] **Overlays:** text caption moved/resized, second photo overlaid at 50% opacity with Multiply blend, arrow drawn — all present in the export, gone after Delete
- [ ] **Undo/redo:** stack survives brushes + warp + presets; working-size disclosure matches the original photo dimensions

## Sprint 7 Document Writer (pending — manual pass after implementation)

Use `test-docs/document-sample.md` (exercises every supported feature):

- [ ] **Preview:** load the sample → headings, lists, quote, table, code block, and link all render; the long URL wraps inside the page instead of overflowing
- [ ] **Templates:** Letter template exports ready to send (recipient/date/body/sign-off); Résumé skeleton headings in order
- [ ] **PDF export:** opens in a PDF reader, multiple pages if long, no clipped lines, page breaks not mid-word; Letter page size respected
- [ ] **DOCX export:** opens in Word/LibreOffice/Google Docs with heading styles, bold/italic, lists, table, and code block intact
- [ ] **HTML export:** standalone file looks right in a browser with no network (inline CSS only)
- [ ] **Switch Letter→A4 + font Serif→Sans:** preview and PDF both follow; DOCX follows page size/font
- [ ] **Draft:** enable draft toggle, write, close/reopen exe → restore banner brings back title + text + settings
- [ ] **Load/Save .md:** sample saved from the editor reopens with identical preview

## Sprint 8 PDF Annotate & Sign (pending — manual pass after implementation)

- [ ] **Sign-off flow:** open a real multipage form/letter → draw signature on the pad → place on the signature line → export → reopened PDF shows the signature exactly where placed (check at Fit zoom *and* 200%)
- [ ] **Text + note:** add a text box mid-page and a sticky note in the margin → both survive flatten in the right positions; note text is edited from the inspector
- [ ] **Pen/arrow/highlight:** freehand circle around a clause, an arrow to a figure, a highlight over a paragraph — all present after export, none shifted
- [ ] **Zoom alignment:** annotate at Fit, switch to 200% (annotations must not drift), annotate more, export, verify
- [ ] **Page navigation on a big file:** the 284-page root test PDF — jump to page 200, annotate, jump back, export (page count unchanged, annotation on the right page)
- [ ] **Undo/delete:** undo a stroke, delete a text box with the Delete key, redo — inspector always matches the page
- [ ] **Encrypted PDF:** password-protected copy shows the friendly message, no crash/hang
- [ ] **Rotated page:** a landscape/rotated-page PDF — note whether flattened annotations align (known limitation area from the plan; record findings here)

## Sprint 5 hardening (pending — true clean-machine pass)

The automated clean-room simulation (`scripts/clean-room.ps1`) passed on the dev machine. Still to verify on a machine that has never seen this repo (Windows Sandbox, a VM, or a friend/family PC):

- [ ] **Fresh-machine launch:** copy only the portable `utility-hub.exe` over (no Node/Rust installed or on PATH) → launches, dashboard renders, a PDF merge + a download work (native save dialog included)
- [ ] **Installer:** run `utility-hub_*_x64-setup.exe` → Start menu entry appears → app runs → uninstall via Settings → Apps removes it cleanly
- [ ] **SmartScreen:** first run shows the expected unsigned-app warning → "More info → Run anyway" proceeds normally
- [ ] **Checksum:** `Get-FileHash` on the downloaded setup exe matches the published SHA256SUMS value
- [ ] **Single-instance:** double-clicking the exe (or the shortcut) twice focuses the one window instead of opening a second
- [ ] **WebView2-missing machine (if handy):** on a machine without the runtime, observe the failure mode and confirm the README remedy text matches reality

## Sprint 9 File Tools (pending — SAFETY-FIRST manual pass after implementation)

Test on **sacrificial copies/folders first** (e.g. a `test-sacrifice` folder with copies of duplicates and junk-named folders). Never first-test deletions on real projects or real AppData.

- [ ] **Duplicates:** sacrificial folder with 3 copies of a file + 2 renamed copies of another → groups correct, wasted size right → recycle the extras → files appear in the Windows Recycle Bin and Restore brings them back
- [ ] **System-root guard:** try scanning `C:\Windows` (or selecting it as a root) → backend refuses/excludes with a clear message; deletion of a system path is impossible even if forced
- [ ] **Batch rename:** copy a folder of dummy files → find/replace + numbering preview → deliberately create a collision (two files → same name) → detected and execution blocked → clean plan renames correctly → rename a locked/in-use file → partial failure rolls back already-renamed files
- [ ] **Installed apps:** list matches Settings → Apps for a few known apps (names/publishers/sizes sane); uninstall command preview shows the exact parsed command for one app
- [ ] **Uninstall (harmless app only):** install a tiny throwaway/test app first, uninstall it *through the tool* (try quiet OFF, then note quiet behaviour on a second throwaway if available) → post-uninstall leftover scan lists its folders/keys
- [ ] **Orphan hunter false positives:** run on this machine → any *active* app's folder flagged is a bug to note here (portable apps are the expected false-positive class — record which)
- [ ] **Project junk:** scan `C:\Users\j\Projects` (sacrificial subset first) → reported dirs are generated (`node_modules`, `target`, …) with believable sizes; no source/`.git` folder is ever offered for deletion; recycle one small `node_modules`, confirm the project still opens and can reinstall
- [ ] **Registry leftovers:** after the throwaway uninstall, HKCU key export `.reg` is created before any HKCU deletion; HKLM entries show read-only; deleting the HKCU key then re-importing the `.reg` restores it
- [ ] **Restore point:** with the offer enabled, observe whether this account can create one (admin?) — record success/failure text; deletion to Recycle Bin remains the safety net either way

## Sprint 10 Audio Trimmer (pending — manual pass after implementation)

- [ ] **Voice memo trim:** record/speak a 20 s clip → select the middle 8 s on the waveform → export WAV → plays at 8 s (±0.1 s), no clicks at the cut points (fade-in/out 0.5 s)
- [ ] **Normalize:** quiet recording, Normalize on → peak near −1 dBFS, no crunchy clipping; gain +12 dB into a loud section warns/clips audibly as the meter suggests
- [ ] **Speed:** 1.5× export sounds faster *and* higher (tape-style, as labelled); 0.75× slower/deeper; durations scale exactly
- [ ] **MP3:** 192 kbps export plays everywhere (phone, car, browser), file ~1.4 MB/min stereo; WAV export noticeably larger but bit-identical source quality
- [ ] **Formats in:** MP3/OGG/M4A voice notes decode and trim; a >200 MB file (if handy) shows the size warning instead of hanging
- [ ] **Preview:** play-selection honours the handles; loop toggle repeats cleanly; stopping mid-play is instant

## Sprint 11 Video Trimmer (pending — manual pass after implementation)

Use a real phone/screen recording clip (not just the generated fixture):

- [ ] **Fast copy trim:** trim a 30 s section → completes in ~1 s; note the actual start vs requested (keyframe snap) and confirm the UI warning predicted it honestly
- [ ] **Precise re-encode:** same section, precise mode → starts within a frame of requested; note the time it took for a 30 s 1080p clip (progress bar sanity)
- [ ] **Extract audio:** export the soundtrack as MP3 → plays in car/phone apps → open it in Audio Trimmer and trim it there (the Sprint 10 bridge works end-to-end)
- [ ] **Offline proof:** airplane mode (or network cable pulls) → first video trim still works (bundled core, no downloads console-side)
- [ ] **Big file:** a >500 MB recording shows the memory warning path instead of a frozen tab
- [ ] **Formats:** WebM/MOV/MKV inputs — record which preview and which trim (deterministic behaviour either way); MP4 output plays in VLC/browser/phone
- [ ] **Preview loop:** play-selection loops the region only; seeking near the end doesn't overshoot into the next minutes

## Known limitations to observe during the manual pass

- Split "every page"/batch downloads trigger one save dialog per file in the desktop app — acceptable for v1, noted in each tool's tips.
- HEIC/RAW camera formats are unsupported by the browser canvas and fail with a plain-language message (by design — no heavyweight decoder in v1).
- Encrypted PDFs can't be opened locally (`pdf-lib`); the tools say so instead of failing silently.
