# AGENTS.md — instructions for humans & AI agents working in this repo

Read this first, then `docs/ARCHITECTURE.md` and `docs/ROADMAP.md`. Check `WORKLOG.md` for recent decisions before starting.

## Product in one line

Utility Hub: a local-first Windows desktop app (Tauri 2 + React/Vite/TypeScript/Tailwind) — a landing dashboard of ~10 small tools that each do 1–2 jobs and would otherwise require an ad-heavy website, a paywall, or an upload. **No accounts, no tracking, no backend, no uploads. Everything runs on the user's device.**

## Commands

```powershell
npm install          # install deps
npm run dev          # Vite dev server (web mode)
npm run build        # typecheck + production web build -> dist/
npm run tauri dev    # desktop app in dev mode (needs Rust + MSVC tooling)
npm run tauri build  # Windows exe + installer -> src-tauri/target/release/
```

There is no test suite yet. Rule: **never claim a feature works without running `npm run build`** (and, for packaging changes, the Tauri build). Add tests alongside features when a tool's logic is non-trivial.

## Architecture guardrails (do not violate without updating ARCHITECTURE.md)

1. **Registry pattern for tools.** Every tool is one folder under `src/tools/<id>/` plus one entry in `src/tools/registry.ts` (metadata: id, name, tagline, category, icon, keywords, guide steps/tips, lazy loader). The landing page, search, and routing are generated from the registry — never hard-code tool cards/links elsewhere. Adding a tool = new folder + registry entry; removing one = the reverse.
2. **One tool, 1–2 jobs.** If a feature needs a second unrelated feature, it is a second tool. Resist scope creep; defer heavy/network features (see ROADMAP "Explicitly deferred").
3. **Local only.** No `fetch` to third parties, no analytics, no API keys, no accounts. If a tool fundamentally needs a network service, it doesn't belong in v1.
4. **Lazy-load heavy libs.** Tools use `React.lazy` via the registry so `pdf-lib`, `qrcode`, etc. only load when the tool opens. The landing page must stay fast.
5. **Downloads go through `src/lib/download.ts`** (web anchor download in browser; Tauri save-dialog + fs write in desktop). Never wire `a.click()` or Tauri fs directly inside a tool.
6. **Shared UI primitives only once.** Dropzone, file list/reorder, buttons, guide/tutorial section live in `src/components/` — reuse, don't copy-paste per tool.
7. **Persistence is preferences-only for now.** `localStorage` keys prefixed `utilityhub:` hold favorites/recents/settings. User files stay in memory until downloaded; IndexedDB project saving is a later sprint (see ROADMAP).
8. **Routing is hash-based** (`#/`, `#/tool/<id>`) so it works identically in the browser and inside Tauri's webview on `file://`-style origins. Don't introduce history-mode routing.

## Style

- TypeScript strict; no `any` without a comment explaining why.
- Small components, named exports, pure logic in `src/lib/` where testable.
- Tailwind utility classes for styling; theme tokens in `src/index.css`. No inline `style={}` except dynamic values (e.g. progress width).
- User-facing copy: plain, short, no marketing fluff. Every tool ships with guide steps + tips in its registry entry — that's a feature, not documentation debt.
- Errors: show the user a plain-language message in the tool UI (try/catch around file parsing); never leave a silent failure or a raw stack trace.

## Sprint workflow — mandatory loop, every sprint, no exceptions

Every sprint goes through all six steps in order. A sprint is **not done** until step 6 is recorded in `WORKLOG.md`, and the next sprint does not start until the smoke gate (step 4) has passed or been explicitly waived in WORKLOG with a reason.

1. **Plan** — Write the sprint entry in `docs/ROADMAP.md` (goal + exit criteria) and a dated stub in `WORKLOG.md` *before* coding.
2. **Scope** — List what's in and what's explicitly out. If scope changes mid-sprint, update ROADMAP/WORKLOG first, then code. One tool = 1–2 jobs (guardrail #2); cut scope rather than bloating a tool.
3. **Implement** — Branch `sprint-N-<slug>` (e.g. `sprint-1-pdf`). Small commits on the branch are fine; the sprint-end commit must be conventional (`feat:`, `fix:`, `docs:`, `chore:`).
4. **Test** — `npm run build` must pass, then:
   - `npm run test:smoke` — automated Playwright/Edge pass over the production build (`scripts/smoke-test.mjs`). Fix failures and re-run; quote the pass count in WORKLOG.
   - `npm run tauri build` — required whenever frontend assets, `src-tauri/`, or packaging change. Report exe/installer sizes.
5. **Smoke gate (together)** — Automated screenshots are checked, then a short **human checklist** is run in the packaged exe (native save dialogs, real-file drag-drop, anything automation can't reach). Blockers get fixed and steps 3–4 repeat. The human result is recorded in WORKLOG.
6. **Commit & push** — Update `WORKLOG.md` (date, what changed, decisions, verification incl. smoke results) in the same commit series. Push the sprint branch, merge to `main`, push `main`, delete the sprint branch (local + remote).

## Git notes

- `.gitignore` already excludes `node_modules/`, `dist/`, `src-tauri/target/`, `test-results/`, env files, and built installers. `src-tauri/Cargo.lock` **is** committed (it's an app, not a library). Never commit built exes — they're release artifacts from `npm run tauri build`.
- Never commit secrets (there should be none — this app has no keys/backend by design).

## Top-10 tool list (v1) — canonical

PDF: Merge & Reorder · Split & Extract · Images → PDF
Images: Compress · Convert & Resize
Generators: QR Code · Password
Developer: JSON Formatter · Hash / Checksum
Text: Text Toolkit

Full definitions, sprint plan, and deferred list: `docs/ROADMAP.md`.
