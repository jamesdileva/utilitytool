import { useMemo, useState } from "react";
import { FolderOpen, Play } from "lucide-react";
import { DesktopOnly } from "../../components/DesktopOnly";
import { Checkbox, ErrorBox, Field, GhostButton, PrimaryButton, SectionTitle, Select, SuccessBox, TextInput } from "../../components/ui";
import { cn } from "../../components/ui";
import { executeRename, listDirEntries, pickFolders, type DirEntryDto, type RenameItem } from "../../lib/fileTools";

type CaseMode = "none" | "lower" | "upper" | "title";

function splitName(name: string): { base: string; ext: string } {
  if (name.startsWith(".") && name.indexOf(".", 1) === -1) return { base: name, ext: "" };
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return { base: name, ext: "" };
  return { base: name.slice(0, dot), ext: name.slice(dot) };
}

export interface PreviewRow {
  entry: DirEntryDto;
  newName: string;
  changed: boolean;
  invalid: string | null;
}

export function computePreview(
  files: DirEntryDto[],
  ops: {
    find: string;
    replace: string;
    prefix: string;
    suffix: string;
    numberStart: number;
    numberStep: number;
    numberPad: number;
    numberAtStart: boolean;
    useNumbering: boolean;
    caseMode: CaseMode;
    newExt: string;
  },
  allNames: string[],
): PreviewRow[] {
  const existingLower = new Set(allNames.map((n) => n.toLowerCase()));
  const rows: PreviewRow[] = files.map((entry, idx) => {
    const { base, ext } = splitName(entry.name);
    let name = base;
    if (ops.find) name = name.split(ops.find).join(ops.replace);
    if (ops.caseMode === "lower") name = name.toLowerCase();
    else if (ops.caseMode === "upper") name = name.toUpperCase();
    else if (ops.caseMode === "title")
      name = name.toLowerCase().replace(/(^|\s|[-_])(\S)/g, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
    const numbering = ops.useNumbering
      ? String(ops.numberStart + idx * ops.numberStep).padStart(Math.max(1, ops.numberPad), "0")
      : "";
    const numbered = ops.numberAtStart ? `${numbering}${name}` : `${name}${numbering}`;
    const withAffixes = `${ops.prefix}${numbered}${ops.suffix}`;
    const finalExt = ops.newExt.trim() ? `.${ops.newExt.trim().replace(/^\./, "")}` : ext;
    const newName = `${withAffixes}${finalExt}`;
    return { entry, newName, changed: newName !== entry.name, invalid: null };
  });

  const targetCounts = new Map<string, number>();
  for (const r of rows) {
    const key = r.newName.toLowerCase();
    targetCounts.set(key, (targetCounts.get(key) ?? 0) + 1);
  }
  for (const r of rows) {
    const invalidChars = /[\\/:*?"<>|]/.test(r.newName);
    if (!r.newName.trim() || r.newName === "." || r.newName === "..") r.invalid = "empty/invalid name";
    else if (invalidChars) r.invalid = "contains invalid characters";
    else if ((targetCounts.get(r.newName.toLowerCase()) ?? 0) > 1) r.invalid = "duplicate target name";
    else if (existingLower.has(r.newName.toLowerCase()) && r.newName.toLowerCase() !== r.entry.name.toLowerCase())
      r.invalid = "target already exists in this folder";
  }
  return rows;
}

export default function BatchRename() {
  const [folder, setFolder] = useState<string | null>(null);
  const [entries, setEntries] = useState<DirEntryDto[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [prefix, setPrefix] = useState("");
  const [suffix, setSuffix] = useState("");
  const [numberStart, setNumberStart] = useState(1);
  const [numberStep, setNumberStep] = useState(1);
  const [numberPad, setNumberPad] = useState(3);
  const [numberAtStart, setNumberAtStart] = useState(false);
  const [caseMode, setCaseMode] = useState<CaseMode>("none");
  const [newExt, setNewExt] = useState("");
  const [useNumbering, setUseNumbering] = useState(false);

  const filesOnly = useMemo(() => entries.filter((e) => !e.is_dir), [entries]);
  const rows: PreviewRow[] = useMemo(
    () =>
      computePreview(
        filesOnly,
        {
          find,
          replace,
          prefix,
          suffix,
          caseMode,
          newExt,
          numberAtStart,
          useNumbering,
          numberStart,
          numberStep,
          numberPad,
        },
        entries.map((e) => e.name),
      ),
    [filesOnly, entries, find, replace, prefix, suffix, caseMode, newExt, numberAtStart, useNumbering, numberStart, numberStep, numberPad],
  );

  const changedRows = rows.filter((r) => r.changed);
  const anyInvalid = rows.some((r) => r.invalid);
  const canExecute = !!folder && !busy && changedRows.length > 0 && !anyInvalid;

  const pick = async () => {
    const picked = await pickFolders(false);
    if (!picked[0]) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const list = await listDirEntries(picked[0]);
      setFolder(picked[0]);
      setEntries(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const execute = async () => {
    if (!folder || !canExecute) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const plan: RenameItem[] = changedRows.map((r) => ({ from_name: r.entry.name, to_name: r.newName }));
      const res = await executeRename(folder, plan);
      if (res.error) {
        setError(res.error);
      } else {
        setDone(`Renamed ${res.applied.length} file${res.applied.length === 1 ? "" : "s"}.`);
      }
      const list = await listDirEntries(folder);
      setEntries(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <DesktopOnly>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <GhostButton type="button" onClick={() => void pick()} disabled={busy}>
            <FolderOpen className="h-4 w-4" aria-hidden /> Choose folder…
          </GhostButton>
          {folder ? (
            <span className="min-w-0 truncate font-mono text-sm text-slate-700" title={folder}>
              {folder}
            </span>
          ) : (
            <span className="text-sm text-slate-500">Rename applies to the files inside one folder (subfolders are listed but not renamed in v1).</span>
          )}
        </div>

        <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Find text">
            <TextInput value={find} onChange={(e) => setFind(e.target.value)} placeholder="e.g. IMG_" aria-label="Find text" />
          </Field>
          <Field label="Replace with">
            <TextInput value={replace} onChange={(e) => setReplace(e.target.value)} placeholder="e.g. holiday-" aria-label="Replace with" />
          </Field>
          <Field label="Case">
            <Select value={caseMode} onChange={(e) => setCaseMode(e.target.value as CaseMode)} aria-label="Case transform">
              <option value="none">Keep case</option>
              <option value="lower">lowercase</option>
              <option value="upper">UPPERCASE</option>
              <option value="title">Title Case</option>
            </Select>
          </Field>
          <Field label="Prefix">
            <TextInput value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder="e.g. 2026-" aria-label="Prefix" />
          </Field>
          <Field label="Suffix (before extension)">
            <TextInput value={suffix} onChange={(e) => setSuffix(e.target.value)} placeholder="e.g. -final" aria-label="Suffix" />
          </Field>
          <Field label="Replace extension (blank = keep)">
            <TextInput value={newExt} onChange={(e) => setNewExt(e.target.value)} placeholder="e.g. jpg" aria-label="Replace extension" />
          </Field>
          <div className="space-y-2 sm:col-span-2 lg:col-span-3">
            <Checkbox label="Add numbering" checked={useNumbering} onChange={setUseNumbering} />
            {useNumbering ? (
              <div className="grid gap-3 sm:grid-cols-4">
                <Field label="Start at">
                  <TextInput inputMode="numeric" value={String(numberStart)} onChange={(e) => setNumberStart(Number(e.target.value) || 0)} aria-label="Numbering start" />
                </Field>
                <Field label="Step">
                  <TextInput inputMode="numeric" value={String(numberStep)} onChange={(e) => setNumberStep(Number(e.target.value) || 0)} aria-label="Numbering step" />
                </Field>
                <Field label="Zero-pad to">
                  <TextInput inputMode="numeric" value={String(numberPad)} onChange={(e) => setNumberPad(Number(e.target.value) || 1)} aria-label="Numbering zero padding" />
                </Field>
                <Field label="Position">
                  <Select value={numberAtStart ? "start" : "end"} onChange={(e) => setNumberAtStart(e.target.value === "start")} aria-label="Numbering position">
                    <option value="end">Before extension</option>
                    <option value="start">At start</option>
                  </Select>
                </Field>
              </div>
            ) : null}
          </div>
        </div>

        <ErrorBox message={error} />
        <SuccessBox message={done} />

        {folder ? (
          <div className="space-y-3">
            <SectionTitle>
              Preview — {filesOnly.length} file{filesOnly.length === 1 ? "" : "s"}
              {entries.some((e) => e.is_dir) ? ` (${entries.filter((e) => e.is_dir).length} subfolder(s) excluded)` : ""}
            </SectionTitle>
            {filesOnly.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-sm text-slate-400">
                No files in this folder.
              </p>
            ) : (
              <ol className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white">
                {rows.map((r) => (
                  <li key={r.entry.path} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2 text-sm">
                    <span className={cn("min-w-0 flex-1 truncate", r.changed ? "text-slate-500 line-through decoration-slate-300" : "text-slate-800")} title={r.entry.name}>
                      {r.entry.name}
                    </span>
                    {r.changed ? (
                      <>
                        <span aria-hidden className="text-slate-300">→</span>
                        <span className={cn("min-w-0 flex-1 truncate font-medium", r.invalid ? "text-red-700" : "text-teal-800")} title={r.newName}>
                          {r.newName}
                        </span>
                      </>
                    ) : null}
                    {r.invalid ? <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">{r.invalid}</span> : null}
                  </li>
                ))}
              </ol>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <PrimaryButton type="button" onClick={() => void execute()} disabled={!canExecute}>
                <Play className="h-4 w-4" aria-hidden /> Rename {changedRows.length} file{changedRows.length === 1 ? "" : "s"}
              </PrimaryButton>
              {anyInvalid ? <span className="text-sm text-red-700">Fix the highlighted names first — nothing will be renamed while any preview row is invalid.</span> : null}
              {changedRows.length === 0 && !anyInvalid ? <span className="text-sm text-slate-500">Adjust the rules above to see the new names here.</span> : null}
            </div>
          </div>
        ) : null}
      </div>
    </DesktopOnly>
  );
}
