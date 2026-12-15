# 🧰 Utility Hub

A fast, private, local-first Windows utility dashboard — the small tools you usually have to hunt down on an ad-heavy website or pay for, in one app that runs entirely on your device.

**No accounts. No uploads. No tracking. No backend.** Your files never leave your machine.

Built with Tauri 2 (tiny native shell) + React/Vite/TypeScript/Tailwind, packaged as a Windows exe.

## What it is

Open the app and you land on a dashboard of tools — each card says what the tool does in one line. Click a tool, do your 1–2 jobs, download the result. Every tool page includes a short **"How to use"** guide (steps + tips) because the point is that it's easier than the website you were avoiding.

### The Top 10 tools (v1)

| Tool | What it does |
|---|---|
| **Merge & Reorder PDFs** | Join PDFs into one, in your order (job-application / study / rental packs are guided presets) |
| **Split & Extract PDFs** | Split by page range or extract pages into a new PDF |
| **Images → PDF** | Turn a stack of photos/scans into one PDF |
| **Annotate & Sign PDFs** (Sprint 8) | Text, notes, pen, highlights, arrows, signature — flattened into a new PDF |
| **Compress Images** | Batch-shrink JPG/PNG/WebP with before/after sizes |
| **Convert & Resize Images** | PNG ↔ JPG ↔ WebP, plus resize |
| **Image Editor** (Sprint 6) | Levels/curves/histogram, presets, clone stamp & retouch brushes, perspective & liquify, overlays — Photoshop's daily 90%, simplified |
| **QR Code Generator** | Text/URL/Wi-Fi QR codes, custom size/color, PNG/SVG |
| **JSON Formatter** | Format, validate (with useful errors), minify |
| **Hash / Checksum** | SHA-256 etc. of text or files; compare two hashes |
| **Text Toolkit** | Word counts, case, dedupe/sort lines, find & replace |
| **Document Writer** (Sprint 7) | Markdown editor with live page preview, templates, export PDF/DOCX/HTML — Word's daily 90% |
| **Password Generator** | Crypto-secure passwords/passphrases + strength meter |

Status: see `docs/ROADMAP.md` for sprint progress and what's deferred (and why).

## Run it (web dev mode)

Requires Node 18+.

```powershell
npm install
npm run dev        # http://localhost:5173
npm run build      # production web build -> dist/
```

## Run it (Windows desktop app)

Requires Rust (MSVC tooling) + WebView2 (preinstalled on Windows 10/11):

```powershell
npm install
npm run tauri dev      # desktop app in dev mode
npm run tauri build    # Windows exe + installer -> src-tauri/target/release/
```

The build produces both an NSIS installer and a portable `utility-hub.exe` you can run unpacked.

## Privacy

100% client-side processing. Files are handled in memory and only leave the app when *you* download the result. Preferences (favorites, recents) are stored locally on your device. Works fully offline / in airplane mode.

## Project docs

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — how it's built and why (Tauri, registry pattern, packaging)
- [`docs/ROADMAP.md`](docs/ROADMAP.md) — Top-10 list, sprint plan, deferred ideas
- [`AGENTS.md`](AGENTS.md) — contributor/agent guardrails
- [`WORKLOG.md`](WORKLOG.md) — decision/change log

## Tech stack

React + Vite + TypeScript + Tailwind CSS · Tauri 2 (Rust) · `pdf-lib` (PDFs) · `qrcode` (QR) · Canvas API (images) · Web Crypto (hash/password) · Lucide icons

## License

MIT
