import { useEffect, useState } from "react";
import { Minimize2 } from "lucide-react";
import { Dropzone } from "../../components/Dropzone";
import { FileList, type FileRow } from "../../components/FileList";
import { ImageResults, type ImageResult } from "../../components/ImageResults";
import { ErrorBox, Field, PrimaryButton, SectionTitle, Select, SuccessBox } from "../../components/ui";
import { DraftBanner, DraftToggle, useToolDraft } from "../../components/DraftControls";
import { draftFilesToFiles } from "../../lib/drafts";
import { formatBytes, id } from "../../lib/files";
import { convertImage, isSupportedImage, type ConvertFormat } from "../../lib/image";

const EDGE_OPTIONS = [
  { label: "Original size (quality only)", value: 0 },
  { label: "Max 2560px (large screens)", value: 2560 },
  { label: "Max 1920px (Full HD)", value: 1920 },
  { label: "Max 1280px (laptop / email)", value: 1280 },
  { label: "Max 800px (thumbnails / chat)", value: 800 },
];

function keepFormat(file: File): ConvertFormat {
  if (file.type === "image/png") return "image/png";
  if (file.type === "image/webp") return "image/webp";
  return "image/jpeg"; // JPG and everything else → JPEG (smallest safe default)
}

export default function ImageCompress() {
  const [files, setFiles] = useState<FileRow[]>([]);
  const [results, setResults] = useState<ImageResult[]>([]);
  const [maxEdge, setMaxEdge] = useState(1920);
  const [qualityPct, setQualityPct] = useState(78);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const draft = useToolDraft("image-compress");
  useEffect(() => {
    draft.saveFiles(files);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, draft.saveFiles]);

  const addFiles = (picked: File[]) => {
    setError(null);
    setDone(null);
    const ok = picked.filter(isSupportedImage);
    if (ok.length < picked.length) setError("Some files weren't recognizable images and were skipped.");
    setFiles((prev) => [...prev, ...ok.map((file) => ({ id: id(), file }))]);
  };

  const revoke = (list: ImageResult[]) => list.forEach((r) => URL.revokeObjectURL(r.url));

  const compress = async () => {
    setBusy(true);
    setError(null);
    setDone(null);
    revoke(results);
    setResults([]);
    const out: ImageResult[] = [];
    const failures: string[] = [];
    for (const { file } of files) {
      try {
        const converted = await convertImage(file, {
          format: keepFormat(file),
          quality: qualityPct / 100,
          maxEdge,
        });
        out.push({ ...converted, id: id(), originalSize: file.size, originalName: file.name });
      } catch {
        failures.push(file.name);
      }
    }
    setResults(out);
    setBusy(false);
    if (failures.length > 0) {
      setError(`Couldn't process: ${failures.join(", ")}. They may be in an unsupported format (e.g. HEIC from iPhones — export as JPG first).`);
    }
    if (out.length > 0) {
      const before = files.reduce((s, f) => s + f.file.size, 0);
      const after = out.reduce((s, r) => s + r.blob.size, 0);
      setDone(
        `Compressed ${out.length} image${out.length === 1 ? "" : "s"}: ${formatBytes(before)} → ${formatBytes(after)}` +
          (after < before ? ` (−${Math.round((1 - after / before) * 100)}%).` : "."),
      );
    }
  };

  return (
    <div className="space-y-5">
      <Dropzone accept="image/*" onFiles={addFiles} label="Drop images to compress" hint="Batch-friendly: add as many as you need." />

      <DraftBanner
        draft={draft}
        onRestore={(rec) => {
          if (rec.files) setFiles(draftFilesToFiles(rec.files).map((file) => ({ id: id(), file })));
          draft.dismiss();
        }}
      />
      <DraftToggle draft={draft} />

      {files.length > 0 ? (
        <div>
          <SectionTitle>Images to compress</SectionTitle>
          <FileList
            items={files}
            reorderable={false}
            onMove={() => undefined}
            onRemove={(i) => setFiles((prev) => prev.filter((_, j) => j !== i))}
          />
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Maximum size" hint="Longest edge. Original pixels are never upscaled.">
          <Select value={maxEdge} onChange={(e) => setMaxEdge(Number(e.target.value))}>
            {EDGE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </Select>
        </Field>
        <Field label={`Quality: ${qualityPct}%`} hint="70–85% is the visual sweet spot for photos. Lower = smaller but softer.">
          <input
            type="range"
            min={10}
            max={100}
            step={1}
            value={qualityPct}
            onChange={(e) => setQualityPct(Number(e.target.value))}
            className="h-10 w-full"
            aria-label="Compression quality"
          />
        </Field>
      </div>
      <p className="text-xs text-slate-500">Format is kept (PNG stays PNG, WebP stays WebP, everything else becomes JPG) — use Convert &amp; Resize to change formats.</p>

      <ErrorBox message={error} />
      <SuccessBox message={done} />

      <PrimaryButton onClick={compress} disabled={files.length === 0 || busy}>
        <Minimize2 className="h-4 w-4" aria-hidden />
        {busy ? "Compressing…" : "Compress all"}
      </PrimaryButton>

      <ImageResults
        results={results}
        onRemove={(rid) => {
          setResults((prev) => {
            const hit = prev.find((r) => r.id === rid);
            if (hit) URL.revokeObjectURL(hit.url);
            return prev.filter((r) => r.id !== rid);
          });
        }}
        onClear={() => {
          revoke(results);
          setResults([]);
        }}
      />
    </div>
  );
}
