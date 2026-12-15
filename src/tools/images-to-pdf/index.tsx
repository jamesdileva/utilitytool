import { useEffect, useState } from "react";
import { PDFDocument } from "pdf-lib";
import { FilePlus2 } from "lucide-react";
import { Dropzone } from "../../components/Dropzone";
import { FileList, moveItem, type FileRow } from "../../components/FileList";
import { ErrorBox, Field, PrimaryButton, SectionTitle, Select, SuccessBox } from "../../components/ui";
import { DraftBanner, DraftToggle, useToolDraft } from "../../components/DraftControls";
import { draftFilesToFiles } from "../../lib/drafts";
import { saveBlob } from "../../lib/download";
import { blobFromBytes, errorMessage, extOf, id, stamp } from "../../lib/files";
import { imageToPngBlob, isSupportedImage } from "../../lib/image";

const A4 = { w: 595.28, h: 841.89 };
const LETTER = { w: 612, h: 792 };
type PageStyle = "a4" | "letter" | "fit";
const MARGIN = 36; // points

export default function ImagesToPdf() {
  const [files, setFiles] = useState<FileRow[]>([]);
  const [style, setStyle] = useState<PageStyle>("a4");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const draft = useToolDraft("images-to-pdf");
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

  const create = async () => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const doc = await PDFDocument.create();
      for (const { file } of files) {
        const ext = extOf(file.name);
        let embedded;
        if (ext === "jpg" || ext === "jpeg" || file.type === "image/jpeg") {
          embedded = await doc.embedJpg(await file.arrayBuffer());
        } else if (ext === "png" || file.type === "image/png") {
          embedded = await doc.embedPng(await file.arrayBuffer());
        } else {
          // WebP/GIF/AVIF etc: normalize through canvas to PNG.
          embedded = await doc.embedPng(await (await imageToPngBlob(file)).arrayBuffer());
        }

        let pageW: number, pageH: number;
        if (style === "fit") {
          pageW = embedded.width;
          pageH = embedded.height;
        } else {
          const s = style === "a4" ? A4 : LETTER;
          pageW = embedded.width > embedded.height ? s.w : s.h;
          pageH = embedded.width > embedded.height ? s.h : s.w;
        }
        const page = doc.addPage([pageW, pageH]);
        const availW = pageW - MARGIN * 2;
        const availH = pageH - MARGIN * 2;
        const scale = Math.min(availW / embedded.width, availH / embedded.height, style === "fit" ? 1 : Infinity);
        const w = embedded.width * scale;
        const h = embedded.height * scale;
        page.drawImage(embedded, { x: (pageW - w) / 2, y: (pageH - h) / 2, width: w, height: h });
      }
      const name = `utility-hub-images-${stamp()}.pdf`;
      await saveBlob(blobFromBytes(await doc.save(), "application/pdf"), name);
      setDone(`Created ${name} from ${files.length} image${files.length === 1 ? "" : "s"}.`);
    } catch (err) {
      setError(errorMessage(err, "Creating the PDF failed. One of the images may be in an unsupported format."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <Dropzone
        accept="image/*"
        onFiles={addFiles}
        label="Drop images to turn into a PDF"
        hint="JPG, PNG, WebP and more. Order matters — that's the page order."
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
        <SectionTitle>Images in page order</SectionTitle>
        <FileList
          items={files}
          onMove={(i, dir) => setFiles((prev) => moveItem(prev, i, dir))}
          onRemove={(i) => setFiles((prev) => prev.filter((_, j) => j !== i))}
        />
      </div>

      <div className="max-w-xs">
        <Field label="Page style" hint="A4/Letter fit each image on a standard page. “Fit image” keeps the photo's own size.">
          <Select value={style} onChange={(e) => setStyle(e.target.value as PageStyle)}>
            <option value="a4">A4 page</option>
            <option value="letter">Letter page</option>
            <option value="fit">Fit image size</option>
          </Select>
        </Field>
      </div>

      <ErrorBox message={error} />
      <SuccessBox message={done} />

      <PrimaryButton onClick={create} disabled={files.length === 0 || busy}>
        <FilePlus2 className="h-4 w-4" aria-hidden />
        {busy ? "Creating…" : "Create PDF"}
      </PrimaryButton>
    </div>
  );
}
