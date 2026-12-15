import { useMemo, useState } from "react";
import { Copy, FolderPlus, Search, X } from "lucide-react";
import { DesktopOnly } from "../../components/DesktopOnly";
import { RecycleDeletePanel, type RecycleItem } from "../../components/RecycleDeletePanel";
import { ErrorBox, Field, GhostButton, PrimaryButton, SectionTitle, Select, SuccessBox } from "../../components/ui";
import {
  cancelScan,
  formatModified,
  pickFolders,
  scanDuplicates,
  type DuplicatesResult,
  type ScanProgress,
} from "../../lib/fileTools";
import { formatBytes } from "../../lib/files";

const MIN_SIZE_OPTIONS = [
  { label: "Any size", value: 0 },
  { label: "1 MB and up", value: 1024 * 1024 },
  { label: "10 MB and up", value: 10 * 1024 * 1024 },
  { label: "100 MB and up", value: 100 * 1024 * 1024 },
];

export default function DuplicateFinder() {
  const [roots, setRoots] = useState<string[]>([]);
  const [minSize, setMinSize] = useState(1024 * 1024);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [result, setResult] = useState<DuplicatesResult | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const addFolders = async () => {
    const picked = await pickFolders(true);
    setRoots((prev) => [...new Set([...prev, ...picked])]);
  };

  const scan = async () => {
    if (roots.length === 0) return;
    setScanning(true);
    setError(null);
    setDone(null);
    setSelected([]);
    setResult(null);
    setProgress(null);
    try {
      const res = await scanDuplicates(roots, minSize, (p) => setProgress(p));
      setResult(res);
      if (res.groups.length === 0) {
        setDone(`Scanned ${res.scanned_files.toLocaleString()} files — no duplicates found at this size filter.`);
      }
      if (res.errors.length > 0) {
        setError(`${res.errors.length} folder(s) had problems: ${res.errors.slice(0, 3).join(" · ")}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg === "cancelled" ? "Scan cancelled." : msg);
    } finally {
      setScanning(false);
      setProgress(null);
    }
  };

  const toggle = (path: string, on: boolean) =>
    setSelected((prev) => (on ? [...new Set([...prev, path])] : prev.filter((p) => p !== path)));

  const sizeByPath = useMemo(() => {
    const map = new Map<string, number>();
    result?.groups.forEach((g) => g.files.forEach((f) => map.set(f.path, f.size)));
    return map;
  }, [result]);

  const selectedItems: RecycleItem[] = useMemo(
    () => selected.map((path) => ({ path, size: sizeByPath.get(path) ?? 0 })),
    [selected, sizeByPath],
  );

  /** Keep the oldest (or newest) copy in a group, select the rest. */
  const selectGroup = (paths: string[], keep: "oldest" | "newest") => {
    const files = result?.groups.flatMap((g) => g.files).filter((f) => paths.includes(f.path)) ?? [];
    const sorted = [...files].sort((a, b) => a.modified - b.modified);
    const keeper = keep === "oldest" ? sorted[0] : sorted[sorted.length - 1];
    if (!keeper) return;
    setSelected((prev) => [...new Set([...prev.filter((p) => !paths.includes(p)), ...paths.filter((p) => p !== keeper.path)])]);
  };

  const onDeleted = (paths: string[]) => {
    setResult((prev) =>
      prev
        ? {
            ...prev,
            groups: prev.groups
              .map((g) => ({ ...g, files: g.files.filter((f) => !paths.includes(f.path)) }))
              .filter((g) => g.files.length > 1),
          }
        : prev,
    );
    setSelected((prev) => prev.filter((p) => !paths.includes(p)));
  };

  return (
    <DesktopOnly>
      <div className="space-y-5">
        <div>
          <SectionTitle>Folders to scan</SectionTitle>
          {roots.length > 0 ? (
            <ul className="mb-3 space-y-1.5">
              {roots.map((r) => (
                <li key={r} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                  <span className="min-w-0 flex-1 truncate font-mono text-sm text-slate-800" title={r}>
                    {r}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${r}`}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-red-50 hover:text-red-700"
                    onClick={() => setRoots((prev) => prev.filter((x) => x !== r))}
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <GhostButton type="button" onClick={() => void addFolders()} disabled={scanning}>
            <FolderPlus className="h-4 w-4" aria-hidden /> Add folders…
          </GhostButton>
          <p className="mt-2 text-xs text-slate-500">
            System folders (Windows, Program Files) are refused by the safety check. Tip: scan your Downloads/Pictures/projects folders, not the whole drive, for a fast first pass.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="w-44">
            <Field label="Minimum file size">
              <Select value={minSize} onChange={(e) => setMinSize(Number(e.target.value))} disabled={scanning}>
                {MIN_SIZE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <PrimaryButton type="button" onClick={() => void scan()} disabled={scanning || roots.length === 0}>
            <Search className="h-4 w-4" aria-hidden /> {scanning ? "Scanning…" : "Find duplicates"}
          </PrimaryButton>
          {scanning ? (
            <GhostButton type="button" onClick={() => void cancelScan()}>
              Cancel scan
            </GhostButton>
          ) : null}
        </div>

        {scanning && progress ? (
          <p className="text-sm text-slate-600" role="status">
            {progress.phase}… {progress.files.toLocaleString()} files
            {progress.current ? (
              <span className="block truncate font-mono text-xs text-slate-400" title={progress.current}>
                {progress.current}
              </span>
            ) : null}
          </p>
        ) : null}

        <ErrorBox message={error} />
        <SuccessBox message={done} />

        {result && result.groups.length > 0 ? (
          <div className="space-y-4">
            <p className="text-sm text-slate-700" role="status">
              Found <strong>{result.groups.length} duplicate group{result.groups.length === 1 ? "" : "s"}</strong> wasting{" "}
              <strong>{formatBytes(result.total_wasted)}</strong> across {result.scanned_files.toLocaleString()} scanned files.
              Nothing is selected yet — tick only the copies you don't need (the panel below moves them to the Recycle Bin).
            </p>

            {result.groups.map((g) => (
              <section key={g.hash} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <Copy className="h-4 w-4 text-teal-700" aria-hidden />
                  <span className="font-mono text-xs text-slate-500" title={g.hash}>
                    sha256:{g.hash.slice(0, 12)}…
                  </span>
                  <span className="text-sm font-medium text-slate-800">
                    {g.files.length} copies × {formatBytes(g.size)} ({formatBytes(g.size * (g.files.length - 1))} wasted)
                  </span>
                  <span className="ml-auto flex gap-1.5">
                    <GhostButton type="button" onClick={() => selectGroup(g.files.map((f) => f.path), "oldest")}>
                      Keep oldest
                    </GhostButton>
                    <GhostButton type="button" onClick={() => selectGroup(g.files.map((f) => f.path), "newest")}>
                      Keep newest
                    </GhostButton>
                  </span>
                </div>
                <ul className="divide-y divide-slate-100">
                  {g.files.map((f) => (
                    <li key={f.path} className="flex items-center gap-2 py-1.5">
                      <input
                        type="checkbox"
                        className="h-4 w-4 shrink-0 accent-teal-700"
                        checked={selected.includes(f.path)}
                        onChange={(e) => toggle(f.path, e.target.checked)}
                        aria-label={`Select ${f.path} for recycling`}
                      />
                      <span className="min-w-0 flex-1 truncate font-mono text-xs text-slate-700" title={f.path}>
                        {f.path}
                      </span>
                      <span className="shrink-0 text-xs text-slate-500">{formatModified(f.modified)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}

            <RecycleDeletePanel items={selectedItems} onDeleted={onDeleted} />
          </div>
        ) : null}
      </div>
    </DesktopOnly>
  );
}
