import { useState } from "react";
import { PDFDocument } from "pdf-lib";
import { Scissors } from "lucide-react";
import { Dropzone } from "../../components/Dropzone";
import { FileList, type FileRow } from "../../components/FileList";
import { ChipButton, ErrorBox, Field, PrimaryButton, SectionTitle, SuccessBox, TextInput } from "../../components/ui";
import { saveBlob } from "../../lib/download";
import { baseName, blobFromBytes, errorMessage, id, readArrayBuffer, stamp } from "../../lib/files";

type Mode = "ranges" | "each" | "everyN";

/** Parse "1-3, 5, 9-11" (1-based) into sorted unique 0-based page indices, validated against pageCount. */
export function parseRanges(input: string, pageCount: number): number[] {
  const pages = new Set<number>();
  for (const raw of input.split(",")) {
    const part = raw.trim();
    if (!part) continue;
    const m = part.match(/^(\d+)\s*-\s*(\d+)$/) ?? part.match(/^(\d+)$/);
    if (!m) throw new Error(`Couldn't understand “${part}”. Use page numbers and ranges like 1-3, 5, 9-11.`);
    const start = Number(m[1]);
    const end = m[2] !== undefined ? Number(m[2]) : start;
    if (start < 1 || end < start) throw new Error(`Range “${part}” is backwards — the first number must be smaller.`);
    if (end > pageCount) throw new Error(`“${part}” goes past the end — this PDF has ${pageCount} pages.`);
    for (let p = start; p <= end; p += 1) pages.add(p - 1);
  }
  if (pages.size === 0) throw new Error("Type at least one page number or range, e.g. 1-3, 5.");
  return [...pages].sort((a, b) => a - b);
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export default function PdfSplit() {
  const [file, setFile] = useState<FileRow | null>(null);
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode>("ranges");
  const [ranges, setRanges] = useState("");
  const [everyN, setEveryN] = useState("5");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const pick = async (picked: File[]) => {
    setError(null);
    setDone(null);
    const pdf = picked.find((f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
    if (!pdf) {
      setError("That wasn't a PDF file. Drop a .pdf to split it.");
      return;
    }
    try {
      const doc = await PDFDocument.load(await readArrayBuffer(pdf));
      setFile({ id: id(), file: pdf });
      setPageCount(doc.getPageCount());
    } catch {
      setFile(null);
      setPageCount(null);
      setError(`“${pdf.name}” couldn't be opened. If it's password-protected, remove the password first.`);
    }
  };

  const split = async () => {
    if (!file || pageCount === null) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const src = await PDFDocument.load(await readArrayBuffer(file.file));
      const all = src.getPageIndices();

      let groups: number[][];
      if (mode === "ranges") groups = [parseRanges(ranges, pageCount)];
      else if (mode === "each") groups = all.map((p) => [p]);
      else {
        const n = Number(everyN);
        if (!Number.isInteger(n) || n < 1) throw new Error("“Every N pages” must be a whole number of 1 or more.");
        groups = chunk(all, n);
      }

      const stem = baseName(file.file.name);
      for (let i = 0; i < groups.length; i += 1) {
        const out = await PDFDocument.create();
        const pages = await out.copyPages(src, groups[i]);
        pages.forEach((p) => out.addPage(p));
        const label =
          groups.length === 1
            ? `${stem}-extract-${stamp()}.pdf`
            : `${stem}-part-${i + 1}-of-${groups.length}.pdf`;
        await saveBlob(blobFromBytes(await out.save(), "application/pdf"), label);
      }
      setDone(
        `Done — created ${groups.length} file${groups.length === 1 ? "" : "s"} from ${pageCount} pages. ` +
          (groups.length > 1 ? "Your browser may save them one after another." : ""),
      );
    } catch (err) {
      setError(errorMessage(err, "Splitting failed. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <Dropzone
        accept="application/pdf,.pdf"
        multiple={false}
        onFiles={pick}
        label="Drop a PDF to split"
        hint="One PDF at a time."
      />

      {file ? (
        <div>
          <SectionTitle>Your PDF</SectionTitle>
          <FileList
            items={[file]}
            reorderable={false}
            onMove={() => undefined}
            onRemove={() => {
              setFile(null);
              setPageCount(null);
            }}
          />
          {pageCount !== null ? <p className="mt-2 text-sm text-slate-500">{pageCount} pages</p> : null}
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="How to split">
          <div className="flex flex-wrap gap-2 pt-1">
            <ChipButton active={mode === "ranges"} onClick={() => setMode("ranges")}>Extract pages</ChipButton>
            <ChipButton active={mode === "each"} onClick={() => setMode("each")}>Every page separate</ChipButton>
            <ChipButton active={mode === "everyN"} onClick={() => setMode("everyN")}>Every N pages</ChipButton>
          </div>
        </Field>

        {mode === "ranges" ? (
          <Field label="Pages to extract" hint={pageCount ? `Between 1 and ${pageCount}. Example: 2-5, 8` : "Example: 2-5, 8"}>
            <TextInput value={ranges} onChange={(e) => setRanges(e.target.value)} placeholder="1-3, 5" />
          </Field>
        ) : mode === "everyN" ? (
          <Field label="Pages per file" hint="Whole numbers, 1 or more.">
            <TextInput inputMode="numeric" value={everyN} onChange={(e) => setEveryN(e.target.value)} />
          </Field>
        ) : (
          <p className="self-end text-sm text-slate-500">Creates one single-page PDF per page.</p>
        )}
      </div>

      {pageCount !== null && mode !== "ranges" ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {mode === "each"
            ? `This creates ${pageCount} single-page PDFs — you'll save each one in turn (your browser may ask to allow multiple downloads; the desktop app shows a save dialog per file).`
            : `This creates multiple files — you'll save each one in turn (browser: allow multiple downloads if asked; desktop app: one save dialog per file).`}
        </p>
      ) : null}

      <ErrorBox message={error} />
      <SuccessBox message={done} />

      <PrimaryButton onClick={split} disabled={!file || busy}>
        <Scissors className="h-4 w-4" aria-hidden />
        {busy ? "Splitting…" : "Split PDF"}
      </PrimaryButton>
    </div>
  );
}
