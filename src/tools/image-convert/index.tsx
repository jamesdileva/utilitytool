import { useEffect, useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { Dropzone } from "../../components/Dropzone";
import { FileList, type FileRow } from "../../components/FileList";
import { ImageResults, type ImageResult } from "../../components/ImageResults";
import { ErrorBox, Field, PrimaryButton, SectionTitle, Select, SuccessBox, TextInput } from "../../components/ui";
import { DraftBanner, DraftToggle, useToolDraft } from "../../components/DraftControls";
import { draftFilesToFiles } from "../../lib/drafts";
import { id } from "../../lib/files";
import { convertImage, FORMAT_EXT, isSupportedImage, type ConvertFormat } from "../../lib/image";

export default function ImageConvert() {
  const [files, setFiles] = useState<FileRow[]>([]);
  const [results, setResults] = useState<ImageResult[]>([]);
  const [format, setFormat] = useState<ConvertFormat>("image/jpeg");
  const [widthInput, setWidthInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const draft = useToolDraft("image-convert");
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

  const convert = async () => {
    const w = widthInput.trim() === "" ? 0 : Number(widthInput);
    if (widthInput.trim() !== "" && (!Number.isInteger(w) || w < 1)) {
      setError("Target width must be a whole number of pixels (or blank for original size).");
      return;
    }
    setBusy(true);
    setError(null);
    setDone(null);
    revoke(results);
    setResults([]);
    const out: ImageResult[] = [];
    const failures: string[] = [];
    for (const { file } of files) {
      try {
        const converted = await convertImage(file, { format, quality: 0.92, maxEdge: w });
        out.push({ ...converted, id: id(), originalSize: file.size, originalName: file.name });
      } catch {
        failures.push(file.name);
      }
    }
    setResults(out);
    setBusy(false);
    if (failures.length > 0) {
      setError(`Couldn't convert: ${failures.join(", ")}. Unsupported format? Try exporting it as JPG/PNG first.`);
    }
    if (out.length > 0) {
      setDone(`Converted ${out.length} image${out.length === 1 ? "" : "s"} to ${FORMAT_EXT[format].toUpperCase()}.`);
    }
  };

  return (
    <div className="space-y-5">
      <Dropzone accept="image/*" onFiles={addFiles} label="Drop images to convert" hint="Input can be any mix; all become the chosen format." />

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
          <SectionTitle>Images to convert</SectionTitle>
          <FileList
            items={files}
            reorderable={false}
            onMove={() => undefined}
            onRemove={(i) => setFiles((prev) => prev.filter((_, j) => j !== i))}
          />
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Output format" hint="JPG = photos & small files · PNG = transparency · WebP = smallest for web.">
          <Select value={format} onChange={(e) => setFormat(e.target.value as ConvertFormat)}>
            <option value="image/jpeg">JPG (.jpg)</option>
            <option value="image/png">PNG (.png)</option>
            <option value="image/webp">WebP (.webp)</option>
          </Select>
        </Field>
        <Field label="Resize width (px, optional)" hint="Blank keeps original size. Height scales automatically; images are never enlarged.">
          <TextInput
            inputMode="numeric"
            value={widthInput}
            onChange={(e) => setWidthInput(e.target.value)}
            placeholder="e.g. 1280"
          />
        </Field>
      </div>

      <ErrorBox message={error} />
      <SuccessBox message={done} />

      <PrimaryButton onClick={convert} disabled={files.length === 0 || busy}>
        <ArrowLeftRight className="h-4 w-4" aria-hidden />
        {busy ? "Converting…" : "Convert images"}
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
