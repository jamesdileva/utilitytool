import { useEffect, useMemo, useState } from "react";
import { Download, FolderSearch, Play, Search, ShieldAlert, Trash2 } from "lucide-react";
import { DesktopOnly } from "../../components/DesktopOnly";
import { RecycleDeletePanel, type RecycleItem } from "../../components/RecycleDeletePanel";
import { Checkbox, ChipButton, cn, ErrorBox, Field, GhostButton, PrimaryButton, SuccessBox, TextInput } from "../../components/ui";
import {
  cancelScan,
  deleteRegistryKey,
  exportRegistryKey,
  formatModified,
  listInstalledApps,
  pickFolders,
  runUninstaller,
  scanOrphans,
  scanProjectJunk,
  scanRegistryLeftovers,
  type InstalledApp,
  type OrphansResult,
  type ProjectJunkResult,
  type RegistryMatch,
  type ScanProgress,
} from "../../lib/fileTools";
import { formatBytes } from "../../lib/files";

type Tab = "installed" | "orphans" | "projects" | "registry";

export default function AppCleaner() {
  const [tab, setTab] = useState<Tab>("installed");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  // installed apps
  const [apps, setApps] = useState<InstalledApp[]>([]);
  const [appsLoading, setAppsLoading] = useState(false);
  const [appSearch, setAppSearch] = useState("");
  const [confirmApp, setConfirmApp] = useState<InstalledApp | null>(null);
  const [quiet, setQuiet] = useState(false);
  const [runningUninstall, setRunningUninstall] = useState(false);
  const [lastUninstalled, setLastUninstalled] = useState<{ name: string; publisher: string } | null>(null);

  // progress shared by scans
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [scanning, setScanning] = useState(false);

  // orphans
  const [orphans, setOrphans] = useState<OrphansResult | null>(null);
  const [orphanSelected, setOrphanSelected] = useState<string[]>([]);

  // project junk
  const [projectRoot, setProjectRoot] = useState("");
  const [junk, setJunk] = useState<ProjectJunkResult | null>(null);
  const [junkSelected, setJunkSelected] = useState<string[]>([]);

  // registry leftovers
  const [regAppName, setRegAppName] = useState("");
  const [regPublisher, setRegPublisher] = useState("");
  const [regMatches, setRegMatches] = useState<RegistryMatch[]>([]);
  const [exportedKeys, setExportedKeys] = useState<string[]>([]);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [regBusy, setRegBusy] = useState<string | null>(null);

  const loadApps = async () => {
    setAppsLoading(true);
    setError(null);
    try {
      setApps(await listInstalledApps());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAppsLoading(false);
    }
  };

  useEffect(() => {
    void loadApps();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredApps = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    if (!q) return apps;
    return apps.filter((a) => `${a.name} ${a.publisher}`.toLowerCase().includes(q));
  }, [apps, appSearch]);

  const doUninstall = async () => {
    if (!confirmApp) return;
    setRunningUninstall(true);
    setError(null);
    setDone(null);
    try {
      const started = await runUninstaller(confirmApp.id, quiet);
      setLastUninstalled({ name: confirmApp.name, publisher: confirmApp.publisher });
      setDone(
        `Uninstaller launched (pid ${started.pid}) for “${confirmApp.name}”. Follow its prompts; when it finishes, open the Registry tab and scan for leftovers with this app's name pre-filled.`,
      );
      setConfirmApp(null);
      setQuiet(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunningUninstall(false);
    }
  };

  const runOrphanScan = async () => {
    setScanning(true);
    setError(null);
    setDone(null);
    setOrphanSelected([]);
    setProgress(null);
    try {
      const res = await scanOrphans((p) => setProgress(p));
      setOrphans(res);
      if (res.folders.length === 0) setDone("No orphaned folders found — everything in AppData/ProgramData matches an installed app or a known-active folder.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg === "cancelled" ? "Scan cancelled." : msg);
    } finally {
      setScanning(false);
      setProgress(null);
    }
  };

  const pickProjectRoot = async () => {
    const picked = await pickFolders(false);
    if (picked[0]) setProjectRoot(picked[0]);
  };

  const runJunkScan = async () => {
    if (!projectRoot.trim()) return;
    setScanning(true);
    setError(null);
    setDone(null);
    setJunkSelected([]);
    setProgress(null);
    try {
      const res = await scanProjectJunk(projectRoot.trim(), (p) => setProgress(p));
      setJunk(res);
      if (res.entries.length === 0) setDone("No generated junk folders found under this root (node_modules, target, dist, caches… came up empty).");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg === "cancelled" ? "Scan cancelled." : msg);
    } finally {
      setScanning(false);
      setProgress(null);
    }
  };

  const runRegistryScan = async () => {
    if (!regAppName.trim() && !regPublisher.trim()) return;
    setRegBusy("scan");
    setError(null);
    setDone(null);
    setExportedKeys([]);
    setConfirmDeleteKey(null);
    try {
      const matches = await scanRegistryLeftovers(regAppName.trim(), regPublisher.trim());
      setRegMatches(matches);
      if (matches.length === 0) {
        setDone("No matching registry keys under HKCU\\Software or HKLM\\Software. (Apps also stash data under other hives — this scan covers the Software roots only.)");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRegBusy(null);
    }
  };

  const regKeyId = (m: RegistryMatch) => `${m.hive}|${m.path}`;

  const exportKey = async (m: RegistryMatch) => {
    setRegBusy(regKeyId(m));
    setError(null);
    try {
      const { save } = await import("@tauri-apps/plugin-dialog");
      const dest = await save({
        defaultPath: `${m.name.replace(/[^\w.-]+/g, "-")}-backup.reg`,
        filters: [{ name: "Registry backup", extensions: ["reg"] }],
      });
      if (!dest) return;
      await exportRegistryKey(m.hive, m.path, dest);
      setExportedKeys((prev) => [...new Set([...prev, regKeyId(m)])]);
      setDone(`Backed up HKCU\\Software\\${m.path} → ${dest}. You can now delete it below; double-clicking the .reg later restores it.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRegBusy(null);
    }
  };

  const deleteKey = async (m: RegistryMatch) => {
    setRegBusy(regKeyId(m));
    setError(null);
    try {
      await deleteRegistryKey(m.hive, m.path);
      setRegMatches((prev) => prev.filter((x) => regKeyId(x) !== regKeyId(m)));
      setConfirmDeleteKey(null);
      setDone(`Deleted HKCU\\Software\\${m.path}. (Restore anytime by double-clicking its .reg backup.)`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRegBusy(null);
    }
  };

  const orphanSizeByPath = useMemo(() => {
    const map = new Map<string, number>();
    orphans?.folders.forEach((f) => map.set(f.path, f.size));
    return map;
  }, [orphans]);
  const junkSizeByPath = useMemo(() => {
    const map = new Map<string, number>();
    junk?.entries.forEach((e) => map.set(e.path, e.size));
    return map;
  }, [junk]);

  const orphanItems: RecycleItem[] = orphanSelected.map((path) => ({ path, size: orphanSizeByPath.get(path) ?? 0 }));
  const junkItems: RecycleItem[] = junkSelected.map((path) => ({ path, size: junkSizeByPath.get(path) ?? 0 }));

  const toggle = (setSel: (fn: (prev: string[]) => string[]) => void, path: string, on: boolean) =>
    setSel((prev) => (on ? [...new Set([...prev, path])] : prev.filter((p) => p !== path)));

  return (
    <DesktopOnly>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden />
          <p>
            <strong>Safety first:</strong> nothing is ever pre-selected for deletion. Review each item, and
            deletions go to the <strong>Recycle Bin</strong> (restorable). Portable apps don't appear in the
            registry, so orphan results can include false positives — when in doubt, keep it.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Cleaner sections">
          <ChipButton active={tab === "installed"} onClick={() => setTab("installed")}>Installed apps</ChipButton>
          <ChipButton active={tab === "orphans"} onClick={() => setTab("orphans")}>Orphaned folders</ChipButton>
          <ChipButton active={tab === "projects"} onClick={() => setTab("projects")}>Project junk</ChipButton>
          <ChipButton active={tab === "registry"} onClick={() => setTab("registry")}>Registry leftovers</ChipButton>
        </div>

        {scanning ? (
          <div className="flex items-center gap-3" role="status">
            <p className="min-w-0 flex-1 truncate text-sm text-slate-600">
              {progress?.phase ?? "scanning"}… {progress?.files.toLocaleString() ?? 0} files
              {progress?.current ? <span className="block truncate font-mono text-xs text-slate-400">{progress.current}</span> : null}
            </p>
            <GhostButton type="button" onClick={() => void cancelScan()}>Cancel</GhostButton>
          </div>
        ) : null}

        <ErrorBox message={error} />
        <SuccessBox message={done} />

        {tab === "installed" ? (
          <div className="space-y-3">
            {confirmApp ? (
              <div className="space-y-3 rounded-2xl border border-red-200 bg-red-50 p-4">
                <h3 className="font-semibold text-red-900">Uninstall “{confirmApp.name}”?</h3>
                <p className="text-sm text-red-900/90">
                  This runs the app's own uninstaller exactly as registered in Windows:
                </p>
                <code className="block break-all rounded-lg bg-white px-3 py-2 font-mono text-xs text-slate-800">
                  {quiet && confirmApp.quiet_uninstall ? confirmApp.quiet_uninstall : confirmApp.uninstall}
                </code>
                {confirmApp.quiet_uninstall ? (
                  <Checkbox
                    label="Use the quiet (no-prompts) uninstall string"
                    checked={quiet}
                    onChange={setQuiet}
                  />
                ) : (
                  <p className="text-xs text-red-800/80">This app has no quiet uninstall string — its uninstaller window will open.</p>
                )}
                <p className="text-xs text-red-800/80">
                  The uninstaller may ask for administrator rights (Windows UAC prompt) and may offer to keep some data — its choices are yours to make there. Utility Hub does not run this via a shell; the executable and arguments come straight from the registry entry.
                </p>
                <div className="flex flex-wrap gap-2">
                  <PrimaryButton type="button" onClick={() => void doUninstall()} disabled={runningUninstall}>
                    <Play className="h-4 w-4" aria-hidden /> {runningUninstall ? "Launching…" : "Run uninstaller"}
                  </PrimaryButton>
                  <GhostButton type="button" onClick={() => { setConfirmApp(null); setQuiet(false); }} disabled={runningUninstall}>
                    Cancel
                  </GhostButton>
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-52 flex-1">
                <Field label="Search installed apps">
                  <TextInput value={appSearch} onChange={(e) => setAppSearch(e.target.value)} placeholder="Filter by name or publisher…" aria-label="Search installed apps" />
                </Field>
              </div>
              <GhostButton type="button" onClick={() => void loadApps()} disabled={appsLoading}>
                {appsLoading ? "Loading…" : "Refresh list"}
              </GhostButton>
              <span className="text-xs text-slate-500">{filteredApps.length} app{filteredApps.length === 1 ? "" : "s"}</span>
            </div>

            {apps.length === 0 && !appsLoading ? (
              <p className="text-sm text-slate-500">No installed apps read yet — click Refresh list.</p>
            ) : (
              <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
                {filteredApps.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-slate-800">{a.name}</span>
                      <span className="block truncate text-xs text-slate-500">
                        {[a.publisher, a.version, a.estimated_size ? `~${formatBytes(a.estimated_size)}` : ""].filter(Boolean).join(" · ") || "—"}
                      </span>
                      {a.install_location ? (
                        <span className="block truncate font-mono text-[11px] text-slate-400" title={a.install_location}>
                          {a.install_location}
                        </span>
                      ) : null}
                    </span>
                    <GhostButton type="button" onClick={() => { setConfirmApp(a); setQuiet(false); }}>
                      Uninstall…
                    </GhostButton>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}

        {tab === "orphans" ? (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">
              Scans <span className="font-mono">AppData\Local</span>, <span className="font-mono">AppData\Roaming</span>, and{" "}
              <span className="font-mono">ProgramData</span> top-level folders and flags those matching no installed app or publisher.
              Folders belonging to apps are excluded automatically. Portable apps aren't in the registry, so treat every match as "probably leftover — verify", never auto-delete.
            </p>
            <PrimaryButton type="button" onClick={() => void runOrphanScan()} disabled={scanning}>
              <FolderSearch className="h-4 w-4" aria-hidden /> {scanning ? "Scanning…" : "Scan for orphaned folders"}
            </PrimaryButton>
            {orphans ? (
              <>
                <p className="text-sm text-slate-600" role="status">
                  {orphans.folders.length} candidate folder{orphans.folders.length === 1 ? "" : "s"} · {orphans.matched_installed} matched an installed
                  app (excluded) · {orphans.excluded_common} known-active excluded. Nothing is ticked — tick only folders you're sure about.
                </p>
                <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
                  {orphans.folders.map((f) => (
                    <li key={f.path} className="flex items-start gap-2 px-3 py-2.5">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 shrink-0 accent-teal-700"
                        checked={orphanSelected.includes(f.path)}
                        onChange={(e) => toggle(setOrphanSelected, f.path, e.target.checked)}
                        aria-label={`Select orphan folder ${f.path}`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-mono text-xs text-slate-700" title={f.path}>
                          {f.path}
                        </span>
                        <span className="block text-xs text-slate-500">
                          {formatBytes(f.size)} · last touched {formatModified(f.modified)} · {f.reason}
                        </span>
                      </span>
                      <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold", f.confidence === "high" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600")}>
                        {f.confidence} confidence
                      </span>
                    </li>
                  ))}
                </ul>
                <RecycleDeletePanel
                  items={orphanItems}
                  onDeleted={(paths) => {
                    setOrphans((prev) => (prev ? { ...prev, folders: prev.folders.filter((f) => !paths.includes(f.path)) } : prev));
                    setOrphanSelected((prev) => prev.filter((p) => !paths.includes(p)));
                  }}
                />
              </>
            ) : null}
          </div>
        ) : null}

        {tab === "projects" ? (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">
              Finds <strong>generated</strong> folders in your projects — <span className="font-mono">node_modules</span>,{" "}
              <span className="font-mono">target</span>, <span className="font-mono">.venv</span>, <span className="font-mono">dist</span>,{" "}
              <span className="font-mono">build</span>, caches — by size and age. Source code and{" "}
              <span className="font-mono">.git</span> are never offered for deletion; only the regenerable junk is listed, and only what you tick.
            </p>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-64 flex-1">
                <Field label="Projects root folder">
                  <TextInput
                    value={projectRoot}
                    onChange={(e) => setProjectRoot(e.target.value)}
                    placeholder="C:\Users\you\Projects"
                    aria-label="Projects root folder"
                  />
                </Field>
              </div>
              <GhostButton type="button" onClick={() => void pickProjectRoot()} disabled={scanning}>
                Browse…
              </GhostButton>
              <PrimaryButton type="button" onClick={() => void runJunkScan()} disabled={scanning || !projectRoot.trim()}>
                <Search className="h-4 w-4" aria-hidden /> {scanning ? "Scanning…" : "Scan project junk"}
              </PrimaryButton>
            </div>
            {junk ? (
              <>
                <p className="text-sm text-slate-600" role="status">
                  Found {junk.entries.length} generated folder{junk.entries.length === 1 ? "" : "s"} totalling{" "}
                  <strong>{formatBytes(junk.total_size)}</strong>. Nothing is ticked.
                </p>
                <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
                  {junk.entries.map((e) => (
                    <li key={e.path} className="flex items-start gap-2 px-3 py-2.5">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 shrink-0 accent-teal-700"
                        checked={junkSelected.includes(e.path)}
                        onChange={(ev) => toggle(setJunkSelected, e.path, ev.target.checked)}
                        aria-label={`Select generated folder ${e.path}`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-mono text-xs text-slate-700" title={e.path}>
                          {e.path}
                        </span>
                        <span className="block text-xs text-slate-500">
                          {e.kind} · {formatBytes(e.size)} · {e.files.toLocaleString()} files · touched {formatModified(e.modified)}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
                <RecycleDeletePanel
                  items={junkItems}
                  onDeleted={(paths) => {
                    setJunk((prev) =>
                      prev
                        ? {
                            ...prev,
                            entries: prev.entries.filter((e) => !paths.includes(e.path)),
                            total_size: prev.entries.filter((e) => !paths.includes(e.path)).reduce((s, e) => s + e.size, 0),
                          }
                        : prev,
                    );
                    setJunkSelected((prev) => prev.filter((p) => !paths.includes(p)));
                  }}
                />
              </>
            ) : null}
          </div>
        ) : null}

        {tab === "registry" ? (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">
              After uninstalling an app, scan here for leftover keys under <span className="font-mono">HKCU\Software</span> and{" "}
              <span className="font-mono">HKLM\Software</span> matching the app/publisher name. HKCU keys can be deleted only after exporting a{" "}
              <span className="font-mono">.reg</span> backup; HKLM keys are listed read-only (they need elevation).
            </p>
            {lastUninstalled ? (
              <GhostButton
                type="button"
                onClick={() => {
                  setRegAppName(lastUninstalled.name);
                  setRegPublisher(lastUninstalled.publisher);
                }}
              >
                Use last uninstalled app: {lastUninstalled.name}
              </GhostButton>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="App name">
                <TextInput value={regAppName} onChange={(e) => setRegAppName(e.target.value)} placeholder="e.g. SomeApp" aria-label="App name for registry scan" />
              </Field>
              <Field label="Publisher (optional)">
                <TextInput value={regPublisher} onChange={(e) => setRegPublisher(e.target.value)} placeholder="e.g. Some Vendor Inc." aria-label="Publisher for registry scan" />
              </Field>
            </div>
            <PrimaryButton type="button" onClick={() => void runRegistryScan()} disabled={regBusy !== null || (!regAppName.trim() && !regPublisher.trim())}>
              <Search className="h-4 w-4" aria-hidden /> {regBusy === "scan" ? "Scanning…" : "Scan registry leftovers"}
            </PrimaryButton>

            {regMatches.length > 0 ? (
              <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
                {regMatches.map((m) => {
                  const keyId = regKeyId(m);
                  const exported = exportedKeys.includes(keyId);
                  const isHkcu = m.hive === "HKCU";
                  return (
                    <li key={keyId} className="space-y-2 px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", isHkcu ? "bg-sky-50 text-sky-700" : "bg-slate-100 text-slate-500")}>
                          {m.hive}
                        </span>
                        <span className="min-w-0 flex-1 truncate font-mono text-xs text-slate-700" title={`${m.hive}\\Software\\${m.path}`}>
                          Software\{m.path}
                        </span>
                        <span className="text-xs text-slate-500">{m.value_count} values</span>
                      </div>
                      {isHkcu ? (
                        <div className="flex flex-wrap items-center gap-2 pl-1">
                          <GhostButton type="button" disabled={regBusy !== null} onClick={() => void exportKey(m)}>
                            <Download className="h-3.5 w-3.5" aria-hidden /> {exported ? "Re-export backup (.reg)" : "Export backup (.reg)"}
                          </GhostButton>
                          {confirmDeleteKey === keyId ? (
                            <>
                              <PrimaryButton type="button" disabled={regBusy !== null} onClick={() => void deleteKey(m)}>
                                <Trash2 className="h-3.5 w-3.5" aria-hidden /> Confirm delete (backup saved)
                              </PrimaryButton>
                              <GhostButton type="button" onClick={() => setConfirmDeleteKey(null)}>
                                Cancel
                              </GhostButton>
                            </>
                          ) : (
                            <GhostButton type="button" disabled={!exported || regBusy !== null} onClick={() => setConfirmDeleteKey(keyId)} title={exported ? undefined : "Export a .reg backup first"}>
                              <Trash2 className="h-3.5 w-3.5" aria-hidden /> Delete key…
                            </GhostButton>
                          )}
                          {!exported ? <span className="text-xs text-slate-400">Export a backup first to enable deletion.</span> : null}
                        </div>
                      ) : (
                        <p className="pl-1 text-xs text-slate-400">Read-only — deleting HKLM keys needs elevation and is intentionally not offered here.</p>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
    </DesktopOnly>
  );
}
