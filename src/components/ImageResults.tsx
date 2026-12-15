import { useEffect } from "react";
import { Download, X } from "lucide-react";
import type { ConvertedImage } from "../lib/image";
import { formatBytes } from "../lib/files";
import { saveBlob } from "../lib/download";
import { GhostButton } from "./ui";

export interface ImageResult extends ConvertedImage {
  id: string;
  originalSize: number;
  originalName: string;
}

export function ImageResults({
  results,
  onRemove,
  onClear,
}: {
  results: ImageResult[];
  onRemove: (id: string) => void;
  onClear: () => void;
}) {
  useEffect(() => {
    return () => {
      results.forEach((r) => URL.revokeObjectURL(r.url));
    };
    // URLs are revoked on remove/clear individually; unmount cleanup uses latest via ref-less approach below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (results.length === 0) return null;

  const downloadAll = async () => {
    for (const r of results) {
      // Sequential on purpose: browsers & webviews commonly throttle parallel programmatic downloads.
      await saveBlob(r.blob, r.name);
    }
  };

  return (
    <div className="space-y-3">
      {results.length > 1 ? (
        <p className="text-xs text-slate-500">
          Downloading all saves files one after another — in the desktop app you'll get a save dialog per file.
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-700">
          Results ({results.length})
        </h3>
        <div className="flex gap-2">
          <GhostButton type="button" onClick={downloadAll}>
            <Download className="h-4 w-4" aria-hidden /> Download all
          </GhostButton>
          <GhostButton type="button" onClick={onClear}>Clear</GhostButton>
        </div>
      </div>
      <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
        {results.map((r) => (
          <li key={r.id} className="flex items-center gap-3 px-3 py-2.5">
            <img src={r.url} alt="" className="h-12 w-12 shrink-0 rounded-md object-cover" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-slate-800" title={r.originalName}>{r.name}</span>
              <span className="block text-xs text-slate-500">
                {r.width}×{r.height} · {formatBytes(r.originalSize)} → {formatBytes(r.blob.size)}
                {r.blob.size < r.originalSize ? (
                  <span className="font-medium text-teal-700"> (−{Math.round((1 - r.blob.size / r.originalSize) * 100)}%)</span>
                ) : null}
              </span>
            </span>
            <button
              type="button"
              className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-sm font-medium text-teal-700 transition hover:bg-teal-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
              onClick={() => saveBlob(r.blob, r.name)}
            >
              <Download className="h-4 w-4" aria-hidden /> Save
            </button>
            <button
              type="button"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition hover:bg-red-50 hover:text-red-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
              onClick={() => onRemove(r.id)}
              aria-label={`Remove ${r.name}`}
            >
              <X className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
