# Architecture

## Product shape

Local-first Windows utility dashboard. One landing page (the "front door") lists every tool as a card with a one-line description and a short tutorial. Clicking a card opens that tool full-page. Search, favorites, and recently-used tools keep the dashboard useful as the catalog grows.

```
┌─────────────────────────────────────────────────┐
│  Tauri 2 shell (src-tauri, Rust)                │  ← final: Windows .exe / installer
│  ┌───────────────────────────────────────────┐  │
│  │  React + Vite + TS + Tailwind (src/)      │  │
│  │                                           │  │
│  │  Landing dashboard ── registry ──► Tools  │  │
│  │   (search, favorites,        │ lazy-loaded│  │
│  │    recents, categories)      ▼            │  │
│  │                        ┌─ PDF tools       │  │
│  │                        ├─ Image tools     │  │
│  │                        └─ Text/Dev tools  │  │
│  └───────────────────────────────────────────┘  │
└─────────────────────────────────────────────────┘
        ▲ same frontend also runs standalone
        └─ `npm run dev` in any browser (no backend, ever)
```

## Why Tauri 2 (not Electron, not web-only)

- **Exe size:** Tauri bundles the OS webview → ~3–15 MB installer vs Electron's ~150 MB Chromium. The ask was "exe, win-unpack/portable-friendly" — Tauri's single binary + NSIS installer fits; worst case we ship the portable exe from `src-tauri/target/release/`.
- **Same code everywhere:** the React app is the product; Tauri is a thin native shell (window, file dialogs, save dialog). Web build doubles as a zero-install demo/dev mode.
- **Native file UX:** Tauri dialog/fs plugins give real Save-As dialogs and drag-drop paths in the exe, where browser `<a download>` is unreliable inside a webview.
- **Cost:** needs Rust + MSVC Build Tools + WebView2 (preinstalled on Windows 10/11) to *build*. Confirmed present on the dev machine (Rust 1.98).

## Frontend structure

```
src/
  main.tsx                 entry, mounts App
  App.tsx                  shell: header, hash routing, landing vs tool view
  index.css                Tailwind theme tokens + base styles
  tools/
    registry.ts            SINGLE SOURCE OF TRUTH for the catalog (metadata + guide + lazy loader)
    types.ts               ToolDef type shared by registry/landing/router
    pdf-merge/             one folder per tool, default-exported lazy component
    pdf-split/
    images-to-pdf/
    image-compress/
    image-convert/
    qr-generator/
    json-formatter/
    text-toolkit/
    password-generator/
    hash-generator/
  components/
    ToolCard.tsx           landing card (icon, name, tagline, favorite star)
    Dropzone.tsx           drag-drop + click-to-browse file input (shared)
    FileList.tsx           ordered file list with up/down/remove (shared)
    Guide.tsx              "How to use" steps + tips + privacy note, driven by registry data
    ui.tsx                 Button, Field, Select, Slider-ish primitives (shared)
  lib/
    download.ts            web: blob anchor · desktop: Tauri save dialog + fs write
    files.ts               formatBytes, readAsArrayBuffer/Text/DataURL, image helpers
    prefs.ts               localStorage favorites/recents/settings (utilityhub: prefix)
```

### The registry pattern (most important decision)

`src/tools/registry.ts` exports `TOOLS: ToolDef[]`. Each entry carries everything the landing page and tool page need:

```ts
{
  id: 'pdf-merge',            // URL slug: #/tool/pdf-merge
  name: 'Merge & Reorder PDFs',
  tagline: 'Join PDFs into one file, in the order you choose.',
  category: 'PDF',
  icon: FileStack,            // lucide component
  keywords: ['join', 'combine', 'pdf'],
  guide: { steps: [...], tips: [...] },
  load: () => import('./pdf-merge'),   // React.lazy — heavy libs load only on open
}
```

Consequences, all intentional:
- Landing dashboard, search index, category filters, and routes are **generated** from this array. There is no second list to keep in sync.
- Adding tool #11 = new folder + one registry entry. Reviews check the registry diff.
- Tutorials live next to the metadata they describe, so a tool can't ship without its guide.

### Routing

Hash-based, hand-rolled in `App.tsx` (no router dependency):

- `#/` → landing dashboard
- `#/tool/<id>` → tool page (guide section below the tool)
- Unknown id → redirect to landing with a notice.

Why hash: works identically on `vite dev`, static `dist/`, and Tauri's webview origin. No server rewrites, no history-mode breakage in the exe.

### State & persistence

- **In-memory** while a tool works: files are `File`/`Blob` objects in React state, processed and downloaded in the same session. Nothing is uploaded or retained by default.
- **localStorage** (`utilityhub:favorites`, `utilityhub:recents`, `utilityhub:settings`): preferences only — never file contents.
- **IndexedDB (later sprint):** opt-in "save project/draft on this device" for PDF/image sessions, restoring them next launch. Deferred until the core tools are proven; it's a persistence feature, not a processing one.

### Downloads (platform abstraction)

All tools produce a `Blob` + suggested filename and call `saveBlob(blob, name)` from `lib/download.ts`:

- Browser: temporary `<a download>` anchor.
- Tauri: `@tauri-apps/plugin-dialog` save dialog → `@tauri-apps/plugin-fs` write. Detected via `window.__TAURI_INTERNALS__`. This module is the *only* file allowed to import Tauri APIs.

### Native (Tauri) layer

`src-tauri/` — generated by `tauri init`, minimal hand edits:

- `tauri.conf.json`: product name "Utility Hub", window 1280×800 (min 960×640), bundle targets `nsis` (+ `msi` optional), icons generated from a source PNG.
- Capabilities: dialog + fs scoped to user-selected save paths only. No shell, no updater, no network permissions — the app must work airplane-mode.
- CSP: `default-src 'self'`; blobs/images from memory only.

## Tooling / key libraries (lazy per tool)

| Need | Library | Loaded by |
|---|---|---|
| PDF read/write/merge/split | `pdf-lib` | PDF tools |
| QR rendering | `qrcode` | QR tool |
| Image resize/compress/convert | Canvas API (native) | Image tools |
| Icons | `lucide-react` | everywhere (small) |
| JSON/text/hash/password | native (`JSON`, `crypto.getRandomValues`, `crypto.subtle`) | — |

Explicitly **not** in v1 (see ROADMAP deferred): ffmpeg.wasm (video/audio), tesseract.js (OCR), pdf.js rendering (thumbnails — Sprint 2+ if needed).

## Packaging the Windows exe

```powershell
npm run tauri build
# → src-tauri/target/release/utility-hub.exe          (portable binary)
# → src-tauri/target/release/bundle/nsis/*.exe        (installer)
```

- Ship both: installer for normal users, bare exe as the "win-unpack / portable" option (WebView2 runtime required; preinstalled on Win10 1809+/Win11, documented in README).
- Release checklist: build on a clean-ish machine/VM without Node/Rust to prove no dev-runtime dependency; smoke-test every tool in the packaged app (especially save dialogs); note code-signing as a fast-follow (unsigned exe triggers SmartScreen — acceptable for v1, documented honestly).

## Non-goals (v1)

Accounts/cloud sync, analytics/telemetry, auto-updater, plugins/third-party tool loading, macOS/Linux builds, mobile. Each can be revisited deliberately; none may sneak in.
