import { useState } from "react";
import { History, Trash2 } from "lucide-react";
import { createRestorePoint, deleteToRecycleBin } from "../lib/fileTools";
import { formatBytes } from "../lib/files";
import { Checkbox, DangerButton, ErrorBox, GhostButton, SuccessBox } from "./ui";

export interface RecycleItem {
  path: string;
  size: number;
}

/**
 * Two-step Recycle Bin deletion with an optional System Restore point.
 * Items are only ever what the caller checked — this panel never selects
 * anything itself. Deletions are reversible from the Windows Recycle Bin.
 */
export function RecycleDeletePanel({
  items,
  onDeleted,
  disabled,
}: {
  items: RecycleItem[];
  onDeleted: (paths: string[]) => void;
  disabled?: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const [wantRestorePoint, setWantRestorePoint] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (items.length === 0) return null;
  const total = items.reduce((s, i) => s + i.size, 0);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    setDone(null);
    let prefix = "";
    try {
      if (wantRestorePoint) {
        const rp = await createRestorePoint();
        prefix = rp.success
          ? "Restore point created. "
          : `Restore point skipped (${rp.message}) — the Recycle Bin is your safety net here. `;
      }
      const paths = items.map((i) => i.path);
      await deleteToRecycleBin(paths);
      setDone(`${prefix}Moved ${items.length} item${items.length === 1 ? "" : "s"} (${formatBytes(total)}) to the Recycle Bin. Restore them anytime from Windows Explorer's Recycle Bin.`);
      setConfirming(false);
      onDeleted(paths);
    } catch (err) {
      setError(`${prefix}${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 p-4">
      <p className="text-sm font-medium text-amber-900">
        <strong>
          {items.length} item{items.length === 1 ? "" : "s"} selected · {formatBytes(total)}
        </strong>{" "}
        — these go to the Windows Recycle Bin (restorable), never permanent deletion.
      </p>
      <ol className="max-h-36 overflow-y-auto rounded-lg bg-white/70 px-3 py-2 font-mono text-xs text-amber-900">
        {items.slice(0, 30).map((i) => (
          <li key={i.path} className="truncate" title={i.path}>
            {i.path}
          </li>
        ))}
        {items.length > 30 ? <li>…and {items.length - 30} more</li> : null}
      </ol>
      <Checkbox
        label="Create a System Restore point first (needs administrator rights; skipped gracefully if not available)"
        checked={wantRestorePoint}
        onChange={setWantRestorePoint}
      />
      {!confirming ? (
        <DangerButton type="button" disabled={disabled || busy} onClick={() => setConfirming(true)}>
          <Trash2 className="h-4 w-4" aria-hidden /> Review deletion…
        </DangerButton>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <DangerButton type="button" disabled={disabled || busy} onClick={() => void confirm()}>
            <History className="h-4 w-4" aria-hidden />
            {busy ? "Working…" : `Yes, move ${items.length} item${items.length === 1 ? "" : "s"} to Recycle Bin`}
          </DangerButton>
          <GhostButton type="button" disabled={busy} onClick={() => setConfirming(false)}>
            Cancel
          </GhostButton>
        </div>
      )}
      <ErrorBox message={error} />
      <SuccessBox message={done} />
    </div>
  );
}
