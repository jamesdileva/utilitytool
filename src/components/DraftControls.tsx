import { useCallback, useEffect, useRef, useState } from "react";
import { FolderOpen, Trash2 } from "lucide-react";
import { clearDraft, loadDraft, saveDraft, type DraftRecord } from "../lib/drafts";
import type { FileRow } from "./FileList";
import { Checkbox, GhostButton, PrimaryButton } from "./ui";

const prefKey = (toolId: string) => `utilityhub:draft-enabled:${toolId}`;

/**
 * Opt-in draft hook for one tool.
 * - `enabled` mirrors the per-tool toggle (localStorage preference, default OFF).
 * - While enabled, call saveFiles/saveText as state changes (debounced inside).
 * - On mount, if a draft exists, `record` is set and `bannerVisible` is true;
 *   the tool renders <DraftBanner> and decides how to restore it.
 */
export function useToolDraft(toolId: string) {
  const [enabled, setEnabledState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(prefKey(toolId)) === "1";
    } catch {
      return false;
    }
  });
  const [record, setRecord] = useState<DraftRecord | null>(null);
  const [bannerVisible, setBannerVisible] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Saves are armed only after the initial load settles — otherwise a mounted
  // tool's empty initial state would wipe a stored draft before its banner shows.
  const readyRef = useRef(false);

  const initiallyEnabled = useRef(enabled);
  useEffect(() => {
    let cancelled = false;
    loadDraft(toolId)
      .then((draft) => {
        if (cancelled || !draft) return;
        // Toggle was off at mount: this draft is orphaned (e.g. its delete was
        // interrupted by closing the app). Clean it unseen rather than showing it.
        if (!initiallyEnabled.current) {
          void clearDraft(toolId);
          return;
        }
        setRecord(draft);
        setBannerVisible(true);
      })
      .finally(() => {
        if (!cancelled) readyRef.current = true;
      });
    return () => {
      cancelled = true;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [toolId]);

  const setEnabled = useCallback(
    (value: boolean) => {
      setEnabledState(value);
      try {
        if (value) localStorage.setItem(prefKey(toolId), "1");
        else localStorage.removeItem(prefKey(toolId));
      } catch { /* best-effort preference */ }
      if (!value) {
        // Cancel any pending debounced save, or it would recreate the draft after clearing.
        if (timer.current) clearTimeout(timer.current);
        void clearDraft(toolId);
        setRecord(null);
        setBannerVisible(false);
      }
    },
    [toolId],
  );

  const schedule = useCallback(
    (build: () => DraftRecord | null) => {
      if (!readyRef.current) return;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        const draft = build();
        if (draft) void saveDraft(draft);
        else void clearDraft(toolId);
      }, 600);
    },
    [toolId],
  );

  const saveFiles = useCallback(
    (rows: FileRow[]) => {
      if (!enabled) return;
      schedule(() =>
        rows.length === 0
          ? null
          : {
              toolId,
              savedAt: Date.now(),
              files: rows.map((r) => ({
                name: r.file.name,
                type: r.file.type,
                lastModified: r.file.lastModified,
                blob: r.file,
              })),
            },
      );
    },
    [enabled, schedule, toolId],
  );

  const saveText = useCallback(
    (text: string) => {
      if (!enabled) return;
      schedule(() => (text ? { toolId, savedAt: Date.now(), text } : null));
    },
    [enabled, schedule, toolId],
  );

  const discard = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    void clearDraft(toolId);
    setRecord(null);
    setBannerVisible(false);
  }, [toolId]);

  const dismiss = useCallback(() => setBannerVisible(false), []);

  return { enabled, setEnabled, record, bannerVisible, saveFiles, saveText, discard, dismiss };
}

export type ToolDraft = ReturnType<typeof useToolDraft>;

export function DraftToggle({ draft }: { draft: ToolDraft }) {
  return (
    <div className="rounded-xl bg-slate-50 px-4 py-3">
      <Checkbox
        label="Save a draft on this device"
        checked={draft.enabled}
        onChange={draft.setEnabled}
      />
      <p className="mt-1 text-xs text-slate-500">
        Off by default. When on, your current files/text are saved privately in this app on this device
        (never uploaded) so you can pick up where you left off. Turning it off deletes the draft.
      </p>
    </div>
  );
}

export function DraftBanner({
  draft,
  onRestore,
}: {
  draft: ToolDraft;
  onRestore: (record: DraftRecord) => void;
}) {
  if (!draft.bannerVisible || !draft.record) return null;
  const when = new Date(draft.record.savedAt).toLocaleString();
  const what = draft.record.files
    ? `${draft.record.files.length} file${draft.record.files.length === 1 ? "" : "s"}`
    : "your text";
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
      <p className="min-w-0 flex-1 text-sm text-amber-900">
        <strong>Saved draft found</strong> — {what} from {when}.
      </p>
      <PrimaryButton
        type="button"
        onClick={() => {
          if (draft.record) onRestore(draft.record);
        }}
      >
        <FolderOpen className="h-4 w-4" aria-hidden /> Restore draft
      </PrimaryButton>
      <GhostButton type="button" onClick={draft.discard}>
        <Trash2 className="h-4 w-4" aria-hidden /> Discard
      </GhostButton>
    </div>
  );
}
