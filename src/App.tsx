import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Clock,
  Search,
  ShieldCheck,
  Star,
  WifiOff,
  Wrench,
} from "lucide-react";
import { CATEGORIES, TOOLS, toolById } from "./tools/registry";
import { ToolCard, categoryStyle } from "./components/ToolCard";
import { Guide } from "./components/Guide";
import { ChipButton, cn } from "./components/ui";
import { loadFavorites, loadRecents, pushRecent, saveFavorites } from "./lib/prefs";

/** Hash routing: `#/` landing, `#/tool/<id>` a tool. Works in browser + Tauri webview. */
function parseRoute(): { view: "home" } | { view: "tool"; id: string } {
  const hash = window.location.hash.replace(/^#\/?/, "");
  const m = hash.match(/^tool\/([\w-]+)/);
  if (m) return { view: "tool", id: m[1] };
  return { view: "home" };
}

function matches(tool: (typeof TOOLS)[number], q: string): boolean {
  const haystack = `${tool.name} ${tool.tagline} ${tool.category} ${tool.keywords.join(" ")}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => haystack.includes(w));
}

export default function App() {
  const [route, setRoute] = useState(parseRoute);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("All");
  const [favsOnly, setFavsOnly] = useState(false);
  const [favorites, setFavorites] = useState<string[]>(loadFavorites);
  const [recents, setRecents] = useState<string[]>(loadRecents);
  const searchRef = useRef<HTMLInputElement>(null);
  const toolHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const onHash = () => setRoute(parseRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const tool = route.view === "tool" ? toolById(route.id) : undefined;

  // Record recents + scroll to top whenever entering a tool.
  useEffect(() => {
    if (route.view === "tool" && tool) {
      setRecents(pushRecent(tool.id));
      window.scrollTo({ top: 0 });
      toolHeadingRef.current?.focus({ preventScroll: true });
    }
  }, [route, tool]);

  // Ctrl+K focuses search; Esc leaves a tool.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (route.view === "home") {
          searchRef.current?.focus();
          searchRef.current?.select();
        } else {
          goHome();
        }
      }
      if (e.key === "Escape" && route.view === "tool") goHome();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.view]);

  const goHome = useCallback(() => {
    window.location.hash = "/";
  }, []);

  const openTool = useCallback((id: string) => {
    window.location.hash = `/tool/${id}`;
  }, []);

  const toggleFavorite = useCallback((id: string) => {
    setFavorites((prev) => {
      const next = prev.includes(id) ? prev.filter((f) => f !== id) : [...prev, id];
      saveFavorites(next);
      return next;
    });
  }, []);

  // One lazy component per tool id; recreated only when the tool changes.
  const LazyTool = useMemo(() => (tool ? lazy(tool.load) : null), [tool]);

  const filtered = useMemo(
    () =>
      TOOLS.filter(
        (t) =>
          (category === "All" || t.category === category) &&
          (!favsOnly || favorites.includes(t.id)) &&
          matches(t, query),
      ),
    [query, category, favsOnly, favorites],
  );

  const recentTools = recents.map(toolById).filter((t): t is NonNullable<typeof t> => Boolean(t));
  const related = tool ? TOOLS.filter((t) => t.category === tool.category && t.id !== tool.id) : [];

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="flex items-center justify-between px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={goHome}
            className="flex items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            aria-label="Utility Hub home"
          >
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-teal-700 text-white">
              <Wrench className="h-5 w-5" aria-hidden />
            </span>
            <span className="text-left leading-tight">
              <span className="block text-base font-bold text-slate-900">Utility Hub</span>
              <span className="block text-[11px] font-medium tracking-wide text-slate-500 uppercase">
                Local tools · No uploads
              </span>
            </span>
          </button>
          <div className="hidden items-center gap-4 text-xs font-medium text-slate-500 sm:flex">
            <span className="flex items-center gap-1"><ShieldCheck className="h-4 w-4 text-teal-700" aria-hidden /> 100% on-device</span>
            <span className="flex items-center gap-1"><WifiOff className="h-4 w-4 text-teal-700" aria-hidden /> Works offline</span>
            <span className="rounded-full bg-slate-100 px-2.5 py-1">{TOOLS.length} tools</span>
          </div>
          {route.view === "tool" ? (
            <button
              type="button"
              onClick={goHome}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 sm:hidden"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden /> All tools
            </button>
          ) : null}
        </div>
      </header>

      {route.view === "home" || !tool ? (
        <main className="flex-1 px-4 pb-14 sm:px-6">
          {/* Hero + search */}
          <section className="mt-4 overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-slate-900 to-teal-900 px-6 py-10 text-white sm:px-10">
            <h1 className="max-w-2xl text-3xl font-bold tracking-tight sm:text-4xl">
              The small tools you usually have to hunt down — minus the ads, paywalls, and uploads.
            </h1>
            <p className="mt-3 max-w-xl text-sm text-slate-300 sm:text-base">
              Merge PDFs, shrink images, make QR codes… each tool does one or two jobs, runs entirely on this device,
              and won't ask you to create an account.
            </p>
            <div className="relative mt-6 max-w-xl">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-slate-400" aria-hidden />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search tools — try “join pdf”, “shrink”, “qr”…"
                className="w-full rounded-xl border-0 bg-white py-3 pr-16 pl-11 text-sm text-slate-900 shadow-lg placeholder:text-slate-400 focus:ring-2 focus:ring-teal-400 focus:outline-none"
                aria-label="Search tools"
              />
              <kbd className="absolute top-1/2 right-3 -translate-y-1/2 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-semibold text-slate-500">
                Ctrl K
              </kbd>
            </div>
            <p className="mt-3 text-xs text-slate-400">
              {TOOLS.length} tools · {CATEGORIES.length} categories · every file stays on your machine
            </p>
          </section>

          {/* Recents */}
          {recentTools.length > 0 && !query ? (
            <section aria-label="Recently used" className="mt-8">
              <h2 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-700">
                <Clock className="h-4 w-4 text-slate-400" aria-hidden /> Recently used
              </h2>
              <div className="flex flex-wrap gap-2">
                {recentTools.map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => openTool(t.id)}
                      className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm transition hover:border-teal-600 hover:text-teal-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                    >
                      <Icon className="h-4 w-4 text-teal-700" aria-hidden /> {t.name}
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* Filters */}
          <section aria-label="Tool filters" className="mt-8 flex flex-wrap items-center gap-2">
            <ChipButton active={category === "All"} onClick={() => setCategory("All")}>All tools</ChipButton>
            {CATEGORIES.map((c) => (
              <ChipButton key={c} active={category === c} onClick={() => setCategory(c)}>{c}</ChipButton>
            ))}
            <span className="mx-1 hidden h-5 w-px bg-slate-300 sm:block" aria-hidden />
            <ChipButton active={favsOnly} onClick={() => setFavsOnly((v) => !v)}>
              <span className="inline-flex items-center gap-1">
                <Star className="h-3.5 w-3.5" aria-hidden /> Favorites{favorites.length ? ` (${favorites.length})` : ""}
              </span>
            </ChipButton>
          </section>

          {/* Grid */}
          {filtered.length > 0 ? (
            <section aria-label="Tools" className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((t) => (
                <ToolCard key={t.id} tool={t} favorite={favorites.includes(t.id)} onToggleFavorite={toggleFavorite} />
              ))}
            </section>
          ) : (
            <div className="mt-10 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
              <Search className="mx-auto h-8 w-8 text-slate-300" aria-hidden />
              <p className="mt-3 font-medium text-slate-700">No tools match “{query}”</p>
              <p className="mt-1 text-sm text-slate-500">Try a shorter word — “pdf”, “image”, “hash” — or clear the filters.</p>
              <button
                type="button"
                className="mt-4 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                onClick={() => {
                  setQuery("");
                  setCategory("All");
                  setFavsOnly(false);
                }}
              >
                Show all tools
              </button>
            </div>
          )}

          {/* First-visit explainer */}
          <section aria-label="How Utility Hub works" className="mt-12 grid gap-4 md:grid-cols-3">
            {[
              { title: "1 · Pick a tool", text: "Every card says in one line what the tool does. Open it and you'll find a short “How to use” guide under the tool." },
              { title: "2 · Do your one job", text: "Drop a file or paste some text, press the one big button, and download the result. Nothing is uploaded in between." },
              { title: "3 · Close it, done", text: "Files live only in memory while a tool is open. Close the tab or app and they're gone — no account, no history, no tracking." },
            ].map((s) => (
              <div key={s.title} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="font-semibold text-slate-900">{s.title}</h3>
                <p className="mt-1.5 text-sm text-slate-600">{s.text}</p>
              </div>
            ))}
          </section>
        </main>
      ) : (
        <main className="flex-1 px-4 py-6 sm:px-6">
          <button
            type="button"
            onClick={goHome}
            className="mb-4 inline-flex items-center gap-1.5 rounded-lg text-sm font-medium text-teal-800 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden /> All tools
            <span className="text-slate-400">(Esc)</span>
          </button>

          <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3.5">
              <span className={cn("inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl", categoryStyle(tool.category).iconBox)}>
                {(() => {
                  const Icon = tool.icon;
                  return <Icon className="h-7 w-7" aria-hidden />;
                })()}
              </span>
              <div>
                <h1 ref={toolHeadingRef} tabIndex={-1} className="text-2xl font-bold tracking-tight text-slate-900 focus:outline-none">{tool.name}</h1>
                <p className="mt-0.5 text-sm text-slate-600">{tool.tagline}</p>
                <span className={cn("mt-2 inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold", categoryStyle(tool.category).chip)}>
                  {tool.category}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => toggleFavorite(tool.id)}
              aria-pressed={favorites.includes(tool.id)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            >
              <Star className={favorites.includes(tool.id) ? "h-4 w-4 text-amber-500" : "h-4 w-4 text-slate-400"} fill={favorites.includes(tool.id) ? "currentColor" : "none"} aria-hidden />
              {favorites.includes(tool.id) ? "Favorited" : "Favorite"}
            </button>
          </div>

          <section aria-label={tool.name} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <Suspense fallback={<p className="py-10 text-center text-sm text-slate-500">Loading {tool.name}…</p>}>
              {LazyTool ? <LazyTool /> : null}
            </Suspense>
          </section>

          <div className="mt-5">
            <Guide guide={tool.guide} />
          </div>

          {related.length > 0 ? (
            <section aria-label={`More ${tool.category} tools`} className="mt-8">
              <h2 className="mb-2 text-sm font-semibold tracking-wide text-slate-600 uppercase">More {tool.category} tools</h2>
              <div className="flex flex-wrap gap-2">
                {related.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => openTool(t.id)}
                    className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-sm transition hover:border-teal-600 hover:text-teal-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                  >
                    {t.name} <span aria-hidden>→</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    goHome();
                    setCategory(tool.category);
                  }}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-2 text-sm font-medium text-teal-800 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                >
                  Browse all {tool.category} tools →
                </button>
              </div>
            </section>
          ) : null}
        </main>
      )}

      <footer className="border-t border-slate-200 px-4 py-5 text-center text-xs text-slate-500 sm:px-6">
        Utility Hub runs entirely on your device — no accounts, no uploads, no tracking.
        {route.view === "tool" ? " Press Esc to return to all tools." : ""}
      </footer>
    </div>
  );
}
