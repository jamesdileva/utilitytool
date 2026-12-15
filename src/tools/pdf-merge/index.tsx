import { useEffect, useState } from "react";
import { PDFDocument } from "pdf-lib";
import { Merge } from "lucide-react";
import { Dropzone } from "../../components/Dropzone";
import { FileList, moveItem, type FileRow } from "../../components/FileList";
import { ErrorBox, GhostButton, PrimaryButton, SectionTitle, SuccessBox } from "../../components/ui";
import { DraftBanner, DraftToggle, useToolDraft } from "../../components/DraftControls";
import { draftFilesToFiles } from "../../lib/drafts";
import { saveBlob } from "../../lib/download";
import { blobFromBytes, errorMessage, id, readArrayBuffer, stamp } from "../../lib/files";

const PRESETS = [
  {
    name: "Job Application Pack",
    text: "Cover letter → résumé → certificates. One file an employer can open in order.",
  },
  {
    name: "Study Pack",
    text: "Lecture slides → your notes → assignments. Everything for a topic, in one place.",
  },
  {
    name: "Rental Application Pack",
    text: "ID → proof of income → references/supporting docs, in the order a landlord checks them.",
  },
];

export default function PdfMerge() {
  const [files, setFiles] = useState<FileRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [preset, setPreset] = useState<string | null>(null);
  const draft = useToolDraft("pdf-merge");
  useEffect(() => {
    draft.saveFiles(files);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, draft.saveFiles]);

  const addFiles = (picked: File[]) => {
    setError(null);
    setDone(null);
    const pdfs = picked.filter((f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
    if (pdfs.length < picked.length) {
      setError("Some files weren't PDFs and were skipped. Merge needs PDF files only.");
    }
    setFiles((prev) => [...prev, ...pdfs.map((file) => ({ id: id(), file }))]);
  };

  const merge = async () => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const out = await PDFDocument.create();
      for (const { file } of files) {
        let src: PDFDocument;
        try {
          src = await PDFDocument.load(await readArrayBuffer(file), { ignoreEncryption: false });
        } catch {
          throw new Error(`“${file.name}” couldn't be opened. If it's password-protected, remove the password first, then try again.`);
        }
        const pages = await out.copyPages(src, src.getPageIndices());
        pages.forEach((p) => out.addPage(p));
      }
      const bytes = await out.save();
      const name = `utility-hub-merged-${stamp()}.pdf`;
      await saveBlob(blobFromBytes(bytes, "application/pdf"), name);
      setDone(`Merged ${files.length} PDF${files.length === 1 ? "" : "s"} → ${name}`);
    } catch (err) {
      setError(errorMessage(err, "Merging failed. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <Dropzone
        accept="application/pdf,.pdf"
        onFiles={addFiles}
        label="Drop PDFs here to merge them"
        hint="Add at least two PDFs. The list order below is the merge order."
      />

      <DraftBanner
        draft={draft}
        onRestore={(rec) => {
          if (rec.files) setFiles(draftFilesToFiles(rec.files).map((file) => ({ id: id(), file })));
          draft.dismiss();
        }}
      />
      <DraftToggle draft={draft} />

      <div>
        <SectionTitle>Files in merge order</SectionTitle>
        <FileList
          items={files}
          onMove={(i, dir) => setFiles((prev) => moveItem(prev, i, dir))}
          onRemove={(i) => setFiles((prev) => prev.filter((_, j) => j !== i))}
        />
      </div>

      <div className="flex flex-wrap gap-2 rounded-xl bg-slate-50 px-4 py-3">
        <span className="w-full text-xs font-semibold tracking-wide text-slate-500 uppercase">Workflow presets (just an ordering guide)</span>
        {PRESETS.map((p) => (
          <GhostButton key={p.name} type="button" onClick={() => setPreset(p.name)} aria-pressed={preset === p.name}>
            {p.name}
          </GhostButton>
        ))}
        {preset ? <p className="w-full text-sm text-slate-600">{PRESETS.find((p) => p.name === preset)?.text}</p> : null}
      </div>

      <ErrorBox message={error} />
      <SuccessBox message={done} />

      <div className="flex flex-wrap items-center gap-3">
        <PrimaryButton onClick={merge} disabled={files.length === 0 || busy}>
          <Merge className="h-4 w-4" aria-hidden />
          {busy ? "Merging…" : "Merge PDFs"}
        </PrimaryButton>
        {files.length > 0 ? (
          <span className="text-sm text-slate-500">
            {files.length} file{files.length === 1 ? "" : "s"} ready
          </span>
        ) : null}
      </div>
    </div>
  );
}
