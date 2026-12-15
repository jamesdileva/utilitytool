import { useEffect, useMemo, useRef, useState } from "react";
import { Download, FileText, FolderOpen, Save } from "lucide-react";
import { DraftBanner, DraftToggle, useToolDraft } from "../../components/DraftControls";
import { ErrorBox, Field, GhostButton, PrimaryButton, Select, SuccessBox, TextArea, TextInput } from "../../components/ui";
import { saveBlob, saveText } from "../../lib/download";
import { slugifyTitle } from "./slug";
import { blocksToHtml, buildHtmlDocument, parseMarkdown, type DocSettings } from "./markdown";
import { DEFAULT_TEMPLATE, TEMPLATES, type DocTemplate } from "./templates";

interface DraftPayload {
  title: string;
  content: string;
  font: DocSettings["font"];
  page: DocSettings["page"];
}

function parseDraftPayload(text: string): DraftPayload | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === "object" && typeof (parsed as DraftPayload).content === "string") {
      const p = parsed as DraftPayload;
      return {
        title: typeof p.title === "string" ? p.title : "Untitled document",
        content: p.content,
        font: p.font === "sans" || p.font === "mono" ? p.font : "serif",
        page: p.page === "letter" ? "letter" : "a4",
      };
    }
  } catch {
    return null;
  }
  return null;
}

const CHEATSHEET = [
  "# Heading 1 · ## Heading 2 · ### Heading 3",
  "**bold** · *italic* · ***both*** · `code`",
  "- bullet list · 1. numbered list",
  "> quote · --- rule · ``` code block ```",
  "[link text](https://example.com)",
  "| Table | Header | (separator row: |---|---|)",
];

export default function DocumentWriter() {
  const [title, setTitle] = useState(DEFAULT_TEMPLATE.title);
  const [content, setContent] = useState(DEFAULT_TEMPLATE.content);
  const [settings, setSettings] = useState<DocSettings>({ font: "serif", page: "a4" });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pendingTemplate, setPendingTemplate] = useState<DocTemplate | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const draft = useToolDraft("document-writer");

  const payload = useMemo<DraftPayload>(
    () => ({ title, content, font: settings.font, page: settings.page }),
    [title, content, settings],
  );
  useEffect(() => {
    draft.saveText(JSON.stringify(payload));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload, draft.saveText]);

  const blocks = useMemo(() => parseMarkdown(content), [content]);
  const previewHtml = useMemo(() => blocksToHtml(blocks, settings), [blocks, settings]);
  const stats = useMemo(() => {
    const trimmed = content.trim();
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    return { words, lines: content ? content.split("\n").length : 0, chars: content.length };
  }, [content]);

  const fileStem = () => slugifyTitle(title);

  const applyTemplate = (tpl: DocTemplate) => {
    setContent(tpl.content);
    setTitle(tpl.title);
    setPendingTemplate(null);
    setError(null);
    setDone(`Template “${tpl.name}” loaded — replace the bracketed placeholders with your details.`);
  };

  const chooseTemplate = (tplId: string) => {
    const tpl = TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    if (content.trim() && content.trim() !== tpl.content.trim()) {
      setPendingTemplate(tpl);
    } else {
      applyTemplate(tpl);
    }
    setError(null);
    setDone(null);
  };

  const loadMdFile = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    try {
      const text = await f.text();
      if (content.trim() && text.trim() !== content.trim()) {
        // Loading replaces the editor — keep it simple and predictable.
        setContent(text);
      } else {
        setContent(text);
      }
      const stem = f.name.replace(/\.[^.]+$/, "");
      if (stem) setTitle(stem);
      setError(null);
      setDone(`Loaded ${f.name}.`);
    } catch {
      setError(`Couldn't read ${f.name}.`);
    }
  };

  const runExport = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    setDone(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : `${label} export failed. Please try again.`);
    } finally {
      setBusy(null);
    }
  };

  const exportPdf = () =>
    runExport("PDF", async () => {
      if (!content.trim()) throw new Error("Write something first — the document is empty.");
      const { exportPdf: build } = await import("./pdfExport");
      const blob = await build(blocks, title, settings);
      const name = `${fileStem()}.pdf`;
      await saveBlob(blob, name);
      setDone(`Saved ${name}.`);
    });

  const exportDocx = () =>
    runExport("DOCX", async () => {
      if (!content.trim()) throw new Error("Write something first — the document is empty.");
      const { exportDocx: build } = await import("./docxExport");
      const blob = await build(blocks, title, settings);
      const name = `${fileStem()}.docx`;
      await saveBlob(blob, name);
      setDone(`Saved ${name} — opens in Word, LibreOffice, and Google Docs.`);
    });

  const exportHtml = () =>
    runExport("HTML", async () => {
      if (!content.trim()) throw new Error("Write something first — the document is empty.");
      const html = buildHtmlDocument(blocks, title, settings);
      const name = `${fileStem()}.html`;
      await saveText(html, name, "text/html;charset=utf-8");
      setDone(`Saved ${name} (standalone file, works offline).`);
    });

  const saveMd = () =>
    runExport("Markdown", async () => {
      const name = `${fileStem()}.md`;
      await saveText(content, name, "text/markdown;charset=utf-8");
      setDone(`Saved ${name}.`);
    });

  const aspect = settings.page === "a4" ? "210 / 297" : "8.5 / 11";

  return (
    <div className="space-y-4">
      <DraftBanner
        draft={draft}
        onRestore={(rec) => {
          const parsed = rec.text ? parseDraftPayload(rec.text) : null;
          if (parsed) {
            setTitle(parsed.title);
            setContent(parsed.content);
            setSettings({ font: parsed.font, page: parsed.page });
          } else if (rec.text) {
            setContent(rec.text);
          }
          draft.dismiss();
        }}
      />
      <DraftToggle draft={draft} />

      {pendingTemplate ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <p className="min-w-0 flex-1 text-sm text-amber-900">
            Replace the current document with the <strong>{pendingTemplate.name}</strong> template?
          </p>
          <PrimaryButton type="button" onClick={() => applyTemplate(pendingTemplate)}>
            Replace document
          </PrimaryButton>
          <GhostButton type="button" onClick={() => setPendingTemplate(null)}>
            Keep writing
          </GhostButton>
        </div>
      ) : null}

      {/* toolbar */}
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-48 flex-1">
          <Field label="Document title">
            <TextInput
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Untitled document"
              aria-label="Document title"
            />
          </Field>
        </div>
        <Field label="Template">
          <Select defaultValue="" onChange={(e) => chooseTemplate(e.target.value)} aria-label="Load a template">
            <option value="" disabled>
              Choose template…
            </option>
            {TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Page">
          <Select value={settings.page} onChange={(e) => setSettings((s) => ({ ...s, page: e.target.value as DocSettings["page"] }))} aria-label="Page size">
            <option value="a4">A4</option>
            <option value="letter">Letter</option>
          </Select>
        </Field>
        <Field label="Font">
          <Select value={settings.font} onChange={(e) => setSettings((s) => ({ ...s, font: e.target.value as DocSettings["font"] }))} aria-label="Document font">
            <option value="serif">Serif</option>
            <option value="sans">Sans</option>
            <option value="mono">Mono</option>
          </Select>
        </Field>
        <GhostButton type="button" onClick={() => fileRef.current?.click()}>
          <FolderOpen className="h-4 w-4" aria-hidden /> Open .md
        </GhostButton>
        <input
          ref={fileRef}
          type="file"
          accept=".md,text/markdown,text/plain"
          className="hidden"
          onChange={(e) => {
            void loadMdFile(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* editor */}
        <div className="space-y-2">
          <Field label={`Markdown — ${stats.words} words · ${stats.lines} lines · ${stats.chars} characters`}>
            <TextArea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={26}
              spellCheck={false}
              placeholder={"# My document\n\nWrite in markdown — the preview updates as you type."}
              aria-label="Document markdown"
            />
          </Field>
          <details className="rounded-xl bg-slate-50 px-4 py-3">
            <summary className="cursor-pointer text-sm font-medium text-slate-700">Markdown cheatsheet</summary>
            <ul className="mt-2 space-y-1 font-mono text-xs text-slate-600">
              {CHEATSHEET.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-slate-500">
              Tables show in preview/HTML/DOCX; in PDF they render as wrapped text rows. Links must start with http(s):// or mailto:.
            </p>
          </details>
        </div>

        {/* preview */}
        <div className="space-y-2">
          <p className="text-xs font-semibold tracking-wide text-slate-600 uppercase">
            Preview — {settings.page === "a4" ? "A4" : "Letter"} page (flow preview; PDF/DOCX paginate for real)
          </p>
          <div className="max-h-[720px] overflow-y-auto rounded-xl bg-slate-200/70 p-4">
            <div
              className="mx-auto bg-white px-[9%] py-[11%] shadow-lg"
              style={{ aspectRatio: aspect, fontFamily: undefined }}
              aria-label="Document preview"
            >
              {content.trim() ? (
                <div dangerouslySetInnerHTML={{ __html: previewHtml }} />
              ) : (
                <p className="text-sm text-slate-400 italic">Start writing — the page will fill in here.</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* export */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <span className="mr-1 flex items-center gap-1.5 text-sm font-semibold text-slate-800">
          <FileText className="h-4 w-4 text-teal-700" aria-hidden /> Export
        </span>
        <PrimaryButton type="button" onClick={() => void exportPdf()} disabled={busy !== null || !content.trim()}>
          <Download className="h-4 w-4" aria-hidden /> {busy === "PDF" ? "Building PDF…" : "Export PDF"}
        </PrimaryButton>
        <GhostButton type="button" onClick={() => void exportDocx()} disabled={busy !== null || !content.trim()}>
          <Download className="h-4 w-4" aria-hidden /> {busy === "DOCX" ? "Building DOCX…" : "Export DOCX"}
        </GhostButton>
        <GhostButton type="button" onClick={() => void exportHtml()} disabled={busy !== null || !content.trim()}>
          <Download className="h-4 w-4" aria-hidden /> {busy === "HTML" ? "Building HTML…" : "Export HTML"}
        </GhostButton>
        <GhostButton type="button" onClick={() => void saveMd()} disabled={busy !== null || !content.trim()}>
          <Save className="h-4 w-4" aria-hidden /> {busy === "Markdown" ? "Saving…" : "Save .md"}
        </GhostButton>
        <span className="text-xs text-slate-500">Filenames come from the document title above.</span>
      </div>

      <ErrorBox message={error} />
      <SuccessBox message={done} />
    </div>
  );
}
