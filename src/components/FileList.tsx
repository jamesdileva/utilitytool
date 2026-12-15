import { ArrowDown, ArrowUp, X } from "lucide-react";
import { formatBytes } from "../lib/files";
import { cn } from "./ui";

export interface FileRow {
  id: string;
  file: File;
  meta?: string;
}

interface FileListProps {
  items: FileRow[];
  onMove: (index: number, dir: -1 | 1) => void;
  onRemove: (index: number) => void;
  /** Hide reorder controls for single-file tools. */
  reorderable?: boolean;
  emptyText?: string;
}

export function FileList({ items, onMove, onRemove, reorderable = true, emptyText = "No files yet." }: FileListProps) {
  if (items.length === 0) {
    return <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-sm text-slate-400">{emptyText}</p>;
  }
  const btn =
    "inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 disabled:opacity-30 disabled:hover:bg-transparent";
  return (
    <ol className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
      {items.map((item, i) => (
        <li key={item.id} className="flex items-center gap-2 px-3 py-2.5">
          <span className="w-6 shrink-0 text-center text-xs font-semibold text-slate-400">{i + 1}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-slate-800" title={item.file.name}>
              {item.file.name}
            </span>
            <span className="block text-xs text-slate-500">
              {formatBytes(item.file.size)}
              {item.meta ? ` · ${item.meta}` : ""}
            </span>
          </span>
          {reorderable ? (
            <>
              <button type="button" className={btn} disabled={i === 0} onClick={() => onMove(i, -1)} aria-label={`Move ${item.file.name} up`}>
                <ArrowUp className="h-4 w-4" />
              </button>
              <button
                type="button"
                className={btn}
                disabled={i === items.length - 1}
                onClick={() => onMove(i, 1)}
                aria-label={`Move ${item.file.name} down`}
              >
                <ArrowDown className="h-4 w-4" />
              </button>
            </>
          ) : null}
          <button type="button" className={cn(btn, "hover:bg-red-50 hover:text-red-700")} onClick={() => onRemove(i)} aria-label={`Remove ${item.file.name}`}>
            <X className="h-4 w-4" />
          </button>
        </li>
      ))}
    </ol>
  );
}

/** Immutable move helper shared by tools. */
export function moveItem<T>(list: T[], index: number, dir: -1 | 1): T[] {
  const next = index + dir;
  if (next < 0 || next >= list.length) return list;
  const copy = [...list];
  const [item] = copy.splice(index, 1);
  copy.splice(next, 0, item);
  return copy;
}
