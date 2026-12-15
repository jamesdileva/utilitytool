import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Circle,
  Download,
  Highlighter,
  MousePointer2,
  PenLine,
  Signature,
  Square,
  StickyNote,
  Trash2,
  Type,
  Upload,
} from "lucide-react";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { Dropzone } from "../../components/Dropzone";
import { SignaturePad } from "../../components/SignaturePad";
import {
  ChipButton,
  cn,
  ErrorBox,
  Field,
  GhostButton,
  PrimaryButton,
  SectionTitle,
  Select,
  SuccessBox,
  TextInput,
} from "../../components/ui";
import { saveBlob } from "../../lib/download";
import { formatBytes, id, stamp } from "../../lib/files";
import { flattenAnnotations } from "./flatten";
import {
  cloneAnnotations,
  textWidthRel,
  type Annotation,
  type AnnotFont,
  type AnnotFontStyle,
  type RelPoint,
  type SignatureAnn,
} from "./types";

type Tool = "select" | "text" | "note" | "pen" | "arrow" | "rect" | "ellipse" | "highlight" | "signature";

interface PendingSig {
  src: string;
  aspect: number;
}

const FONT_CSS: Record<AnnotFont, string> = {
  helvetica: "Helvetica, Arial, sans-serif",
  times: "Georgia, 'Times New Roman', Times, serif",
  courier: "'Courier New', Courier, monospace",
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

let workerConfigured = false;

export default function PdfAnnotate() {
  const [fileInfo, setFileInfo] = useState<{ name: string; size: number } | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageInput, setPageInput] = useState("1");
  const [pageSize, setPageSize] = useState({ w: 612, h: 792 });
  const [rotated, setRotated] = useState(false);
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [containerW, setContainerW] = useState(800);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [tool, setTool] = useState<Tool>("select");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pendingSig, setPendingSig] = useState<PendingSig | null>(null);
  const [sigPadOpen, setSigPadOpen] = useState(false);
  const [draftStroke, setDraftStroke] = useState<RelPoint[] | null>(null);
  const [shapeDraft, setShapeDraft] = useState<Annotation | null>(null);
  const [undoStack, setUndoStack] = useState<Annotation[][]>([]);
  const [redoStack, setRedoStack] = useState<Annotation[][]>([]);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [docTick, setDocTick] = useState(0);

  const pdfDocRef = useRef<import("pdfjs-dist").PDFDocumentProxy | null>(null);
  const sourceBytesRef = useRef<ArrayBuffer | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const openRef = useRef<HTMLInputElement>(null);
  const sigFileRef = useRef<HTMLInputElement>(null);
  const renderTaskRef = useRef<{ promise: Promise<unknown>; cancel: () => void } | null>(null);
  const renderSeqRef = useRef(0);
  const dragRef = useRef<{ id: string; start: RelPoint; orig: Annotation } | null>(null);
  const createDragRef = useRef<{ start: RelPoint } | null>(null);

  const loaded = fileInfo !== null;
  const currentAnns = annotations.filter((a) => a.page === pageIndex);
  const selected = annotations.find((a) => a.id === selectedId) ?? null;
  const displayScale = zoom === "fit" ? containerW / Math.max(1, pageSize.w) : (96 / 72) * zoom;

  useEffect(() => {
    setPageInput(String(pageIndex + 1));
  }, [pageIndex]);

  /* ------------------------------ container size ------------------------------ */

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w) setContainerW(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [loaded]);

  /* --------------------------------- loading --------------------------------- */

  const loadFile = async (file: File) => {
    setError(null);
    setDone(null);
    setBusy(true);
    try {
      const pdfjs = await import("pdfjs-dist");
      if (!workerConfigured) {
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
        workerConfigured = true;
      }
      const bytes = await file.arrayBuffer();
      sourceBytesRef.current = bytes;
      const doc = await pdfjs.getDocument({ data: bytes.slice(0) }).promise;
      pdfDocRef.current = doc;
      setFileInfo({ name: file.name, size: file.size });
      setPageCount(doc.numPages);
      setPageIndex(0);
      setAnnotations([]);
      setUndoStack([]);
      setRedoStack([]);
      setSelectedId(null);
      setPendingSig(null);
      setSigPadOpen(false);
      setTool("select");
      setDocTick((t) => t + 1);
      setDone(`Opened “${file.name}” — ${doc.numPages} page${doc.numPages === 1 ? "" : "s"}. Pick a tool above, then click or drag on the page.`);
    } catch (err) {
      const name = (err as { name?: string })?.name ?? "";
      const msg = err instanceof Error ? err.message : "";
      if (name.includes("Password") || /password/i.test(msg)) {
        setError(`“${file.name}” is password-protected and can't be annotated locally. Remove its password in your PDF reader first, then open it here.`);
      } else if (name.includes("InvalidPDF") || /invalid/i.test(msg)) {
        setError(`“${file.name}” doesn't look like a readable PDF (it may be corrupted or not a PDF at all).`);
      } else {
        setError(`Couldn't open “${file.name}”. ${msg || "Please try a different PDF."}`);
      }
      pdfDocRef.current = null;
      sourceBytesRef.current = null;
      setFileInfo(null);
    } finally {
      setBusy(false);
    }
  };

  /* --------------------------------- rendering -------------------------------- */

  useEffect(() => {
    const doc = pdfDocRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas) return;
    let cancelled = false;
    const seq = (renderSeqRef.current += 1);

    (async () => {
      try {
        const page = await doc.getPage(pageIndex + 1);
        if (cancelled || seq !== renderSeqRef.current) return;
        const vp1 = page.getViewport({ scale: 1 });
        setPageSize({ w: vp1.width, h: vp1.height });
        setRotated(Math.abs(page.rotate % 360) !== 0);

        const scale = zoom === "fit" ? containerW / Math.max(1, vp1.width) : (96 / 72) * zoom;
        const targetW = Math.min(2800, Math.max(50, Math.round(vp1.width * scale)));
        const renderScale = targetW / vp1.width;
        const viewport = page.getViewport({ scale: renderScale });
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        renderTaskRef.current?.cancel();
        const task = page.render({ canvas, canvasContext: ctx, viewport });
        renderTaskRef.current = task;
        await task.promise;
      } catch (err) {
        const name = (err as { name?: string })?.name ?? "";
        if (name !== "RenderingCancelledException" && seq === renderSeqRef.current) {
          setError("Page rendering hiccuped — try switching pages or zooming again.");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docTick, pageIndex, zoom, containerW]);

  /* --------------------------------- history --------------------------------- */

  const pushHistory = () => {
    setUndoStack((prev) => [...prev.slice(-29), cloneAnnotations(annotations)]);
    setRedoStack([]);
  };

  const undo = () => {
    const prev = undoStack[undoStack.length - 1];
    if (!prev) return;
    setRedoStack((s) => [...s, cloneAnnotations(annotations)]);
    setUndoStack((s) => s.slice(0, -1));
    setAnnotations(cloneAnnotations(prev));
    setSelectedId(null);
  };

  const redo = () => {
    const nxt = redoStack[redoStack.length - 1];
    if (!nxt) return;
    setUndoStack((s) => [...s, cloneAnnotations(annotations)]);
    setRedoStack((s) => s.slice(0, -1));
    setAnnotations(cloneAnnotations(nxt));
    setSelectedId(null);
  };

  const updateAnn = (id_: string, patch: Partial<Annotation>) => {
    setAnnotations((prev) => prev.map((a) => (a.id === id_ ? ({ ...a, ...patch } as Annotation) : a)));
  };

  const deleteSelected = () => {
    if (!selectedId) return;
    pushHistory();
    setAnnotations((prev) => prev.filter((a) => a.id !== selectedId));
    setSelectedId(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "Delete" || e.key === "Backspace") && selectedId) {
        const t = e.target as HTMLElement;
        if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
        e.preventDefault();
        deleteSelected();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, annotations]);

  /* ------------------------------ pointer handling ----------------------------- */

  const getRel = (e: React.PointerEvent<HTMLElement>): RelPoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: clamp01((e.clientX - rect.left) / rect.width), y: clamp01((e.clientY - rect.top) / rect.height) };
  };

  const hitTest = (pos: RelPoint): Annotation | null => {
    const anns = annotations.filter((a) => a.page === pageIndex);
    for (let i = anns.length - 1; i >= 0; i -= 1) {
      const a = anns[i];
      const padX = 8 / pageSize.w;
      const padY = 8 / pageSize.h;
      if (a.kind === "text") {
        const w = textWidthRel(a, pageSize.w);
        const h = (a.text.split("\n").length * a.fontSize * 1.3) / pageSize.h;
        if (pos.x >= a.x - padX && pos.x <= a.x + w + padX && pos.y >= a.y - padY && pos.y <= a.y + h + padY) return a;
      } else if (a.kind === "note") {
        const w = 22 / pageSize.w;
        const h = 22 / pageSize.h;
        if (pos.x >= a.x - padX && pos.x <= a.x + w + padX && pos.y >= a.y - padY && pos.y <= a.y + h + padY) return a;
      } else if (a.kind === "signature") {
        const w = a.widthRel;
        const h = (w * a.aspect * pageSize.w) / pageSize.h;
        if (Math.abs(pos.x - a.x) <= w / 2 + padX && Math.abs(pos.y - a.y) <= h / 2 + padY) return a;
      } else if (a.kind === "draw") {
        const xs = a.points.map((p) => p.x);
        const ys = a.points.map((p) => p.y);
        if (pos.x >= Math.min(...xs) - padX - 0.01 && pos.x <= Math.max(...xs) + padX + 0.01 && pos.y >= Math.min(...ys) - padY - 0.01 && pos.y <= Math.max(...ys) + padY + 0.01) return a;
      } else if (a.kind === "shape") {
        if (pos.x >= Math.min(a.x1, a.x2) - padX && pos.x <= Math.max(a.x1, a.x2) + padX && pos.y >= Math.min(a.y1, a.y2) - padY && pos.y <= Math.max(a.y1, a.y2) + padY) return a;
      } else if (a.kind === "highlight") {
        if (pos.x >= a.x && pos.x <= a.x + a.w && pos.y >= a.y && pos.y <= a.y + a.h) return a;
      }
    }
    return null;
  };

  const moveAnnotation = (orig: Annotation, start: RelPoint, pos: RelPoint): Annotation => {
    const dx = pos.x - start.x;
    const dy = pos.y - start.y;
    switch (orig.kind) {
      case "text":
      case "note":
        return { ...orig, x: clamp01(orig.x + dx), y: clamp01(orig.y + dy) };
      case "signature":
        return { ...orig, x: clamp01(orig.x + dx), y: clamp01(orig.y + dy) };
      case "highlight":
        return { ...orig, x: clamp01(orig.x + dx), y: clamp01(orig.y + dy) };
      case "draw":
        return { ...orig, points: orig.points.map((p) => ({ x: clamp01(p.x + dx), y: clamp01(p.y + dy) })) };
      case "shape":
        return { ...orig, x1: clamp01(orig.x1 + dx), y1: clamp01(orig.y1 + dy), x2: clamp01(orig.x2 + dx), y2: clamp01(orig.y2 + dy) };
    }
  };

  const addAnn = (ann: Annotation) => {
    pushHistory();
    setAnnotations((prev) => [...prev, ann]);
    setSelectedId(ann.id);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!loaded) return;
    const pos = getRel(e);
    e.currentTarget.setPointerCapture(e.pointerId);

    if (tool === "signature") {
      if (!pendingSig) return;
      const ann: SignatureAnn = {
        id: id(),
        kind: "signature",
        page: pageIndex,
        x: pos.x,
        y: pos.y,
        widthRel: 0.32,
        aspect: pendingSig.aspect,
        src: pendingSig.src,
        opacity: 1,
      };
      addAnn(ann);
      setPendingSig(null);
      setTool("select");
      setDone(null);
      return;
    }
    if (tool === "text") {
      addAnn({
        id: id(), kind: "text", page: pageIndex, x: pos.x, y: pos.y,
        text: "New text", font: "helvetica", style: "regular",
        fontSize: Math.max(10, Math.round(pageSize.h * 0.022)), color: "#111827",
      });
      setTool("select");
      return;
    }
    if (tool === "note") {
      addAnn({ id: id(), kind: "note", page: pageIndex, x: pos.x, y: pos.y, text: "Note", color: "#fde68a" });
      setTool("select");
      return;
    }
    if (tool === "pen") {
      pushHistory();
      setDraftStroke([pos]);
      return;
    }
    if (tool === "highlight") {
      createDragRef.current = { start: pos };
      setShapeDraft({ id: "draft", kind: "highlight", page: pageIndex, x: pos.x, y: pos.y, w: 0, h: 0, color: "#facc15", opacity: 0.35 });
      return;
    }
    if (tool === "arrow" || tool === "rect" || tool === "ellipse") {
      createDragRef.current = { start: pos };
      setShapeDraft({
        id: "draft", kind: "shape", shape: tool, page: pageIndex,
        x1: pos.x, y1: pos.y, x2: pos.x, y2: pos.y,
        color: "#dc2626", width: 2.5, opacity: 1,
      });
      return;
    }
    // select tool
    const hit = hitTest(pos);
    if (hit) {
      pushHistory();
      setSelectedId(hit.id);
      dragRef.current = { id: hit.id, start: pos, orig: hit };
    } else {
      setSelectedId(null);
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pos = getRel(e);
    if (draftStroke) {
      const last = draftStroke[draftStroke.length - 1];
      if (Math.hypot(pos.x - last.x, pos.y - last.y) > 0.0015) setDraftStroke([...draftStroke, pos]);
      return;
    }
    if (createDragRef.current && shapeDraft) {
      const s = createDragRef.current.start;
      if (shapeDraft.kind === "highlight") {
        setShapeDraft({
          ...shapeDraft,
          x: Math.min(s.x, pos.x), y: Math.min(s.y, pos.y),
          w: Math.abs(pos.x - s.x), h: Math.abs(pos.y - s.y),
        });
      } else if (shapeDraft.kind === "shape") {
        setShapeDraft({ ...shapeDraft, x2: pos.x, y2: pos.y });
      }
      return;
    }
    const drag = dragRef.current;
    if (drag) {
      const moved = moveAnnotation(drag.orig, drag.start, pos);
      setAnnotations((prev) => prev.map((a) => (a.id === drag.id ? moved : a)));
    }
  };

  const onPointerUp = () => {
    if (draftStroke) {
      if (draftStroke.length >= 2) {
        const ann: Annotation = {
          id: id(), kind: "draw", page: pageIndex, points: draftStroke,
          color: "#dc2626", width: 2.5, opacity: 1,
        };
        setAnnotations((prev) => [...prev, ann]);
        setSelectedId(ann.id);
      }
      setDraftStroke(null);
    }
    if (createDragRef.current && shapeDraft) {
      const valid =
        shapeDraft.kind === "highlight"
          ? shapeDraft.w > 0.008 && shapeDraft.h > 0.008
          : shapeDraft.kind === "shape" &&
            (Math.abs(shapeDraft.x2 - shapeDraft.x1) > 0.008 || Math.abs(shapeDraft.y2 - shapeDraft.y1) > 0.008);
      if (valid) {
        const ann = { ...shapeDraft, id: id() } as Annotation;
        setAnnotations((prev) => [...prev, ann]);
        setSelectedId(ann.id);
        setTool("select");
      }
      setShapeDraft(null);
    }
    createDragRef.current = null;
    dragRef.current = null;
  };

  /* --------------------------------- signature --------------------------------- */

  const onSigFile = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    try {
      const src = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(new Error("read failed"));
        r.readAsDataURL(f);
      });
      const img = new Image();
      img.src = src;
      await img.decode();
      setPendingSig({ src, aspect: img.naturalHeight / Math.max(1, img.naturalWidth) });
      setSigPadOpen(false);
      setError(null);
      setDone("Signature image ready — click the page where it should go.");
    } catch {
      setError(`Couldn't read "${f.name}" as a signature image.`);
    }
  };

  const usePadSignature = (dataUrl: string, aspect: number) => {
    // Aspect comes from the pad canvas itself (560×180) — arm placement
    // synchronously so a fast click on the page isn't lost to an async load.
    setPendingSig({ src: dataUrl, aspect: aspect || 180 / 560 });
    setSigPadOpen(false);
    setDone("Signature drawn — now click the page where it should go.");
  };

  const addDateStamp = () => {
    const text = new Date().toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
    addAnn({
      id: id(), kind: "text", page: pageIndex, x: 0.5, y: 0.08,
      text, font: "helvetica", style: "bold",
      fontSize: Math.max(10, Math.round(pageSize.h * 0.018)), color: "#111827",
    });
    setDone(null);
  };

  /* ---------------------------------- export ---------------------------------- */

  const exportAnnotated = async () => {
    const bytes = sourceBytesRef.current;
    if (!bytes || !fileInfo) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const blob = await flattenAnnotations(bytes, annotations);
      const stem = fileInfo.name.replace(/\.pdf$/i, "");
      const name = `${stem}-annotated-${stamp()}.pdf`;
      await saveBlob(blob, name);
      setDone(`Saved ${name} — your annotations are baked in. The original file is untouched.`);
    } catch {
      setError("Flattening failed. If the PDF has unusual content, try saving a fresh copy from your PDF reader first.");
    } finally {
      setBusy(false);
    }
  };

  const gotoPage = (n: number) => {
    const clamped = Math.min(pageCount, Math.max(1, n));
    setPageIndex(clamped - 1);
  };

  /* ------------------------------ overlay rendering ----------------------------- */

  const renderSvgAnnotations = () => {
    const all: Annotation[] = [
      ...currentAnns,
      ...(draftStroke ? [{ id: "draft", kind: "draw" as const, page: pageIndex, points: draftStroke, color: "#dc2626", width: 2.5, opacity: 1 }] : []),
      ...(shapeDraft ? [shapeDraft] : []),
    ];
    const pt = (p: RelPoint) => `${p.x * pageSize.w},${p.y * pageSize.h}`;
    return (
      <svg className="absolute inset-0 h-full w-full" viewBox={`0 0 ${pageSize.w} ${pageSize.h}`} preserveAspectRatio="none" aria-hidden>
        {all.map((a) => {
          if (a.kind === "highlight") {
            return (
              <g key={a.id}>
                <rect x={a.x * pageSize.w} y={a.y * pageSize.h} width={a.w * pageSize.w} height={a.h * pageSize.h} fill={a.color} opacity={a.opacity} />
                {a.id === selectedId && <rect x={a.x * pageSize.w} y={a.y * pageSize.h} width={a.w * pageSize.w} height={a.h * pageSize.h} fill="none" stroke="#0f766e" strokeWidth={1.5} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />}
              </g>
            );
          }
          if (a.kind === "draw") {
            return (
              <polyline
                key={a.id}
                points={a.points.map(pt).join(" ")}
                fill="none"
                stroke={a.color}
                strokeWidth={a.width}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={a.opacity}
                vectorEffect="non-scaling-stroke"
              />
            );
          }
          if (a.kind === "shape") {
            const x1 = a.x1 * pageSize.w;
            const y1 = a.y1 * pageSize.h;
            const x2 = a.x2 * pageSize.w;
            const y2 = a.y2 * pageSize.h;
            return (
              <g key={a.id}>
                {a.shape === "rect" && (
                  <rect x={Math.min(x1, x2)} y={Math.min(y1, y2)} width={Math.abs(x2 - x1)} height={Math.abs(y2 - y1)} fill="none" stroke={a.color} strokeWidth={a.width} opacity={a.opacity} vectorEffect="non-scaling-stroke" />
                )}
                {a.shape === "ellipse" && (
                  <ellipse cx={(x1 + x2) / 2} cy={(y1 + y2) / 2} rx={Math.abs(x2 - x1) / 2} ry={Math.abs(y2 - y1) / 2} fill="none" stroke={a.color} strokeWidth={a.width} opacity={a.opacity} vectorEffect="non-scaling-stroke" />
                )}
                {a.shape === "arrow" && (
                  <>
                    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={a.color} strokeWidth={a.width} opacity={a.opacity} vectorEffect="non-scaling-stroke" />
                    {(() => {
                      const ang = Math.atan2(y2 - y1, x2 - x1);
                      const head = Math.max(10, a.width * 3.5) / displayScale;
                      const ux = x2 - head * Math.cos(ang - Math.PI / 6);
                      const uy = y2 - head * Math.sin(ang - Math.PI / 6);
                      const vx = x2 - head * Math.cos(ang + Math.PI / 6);
                      const vy = y2 - head * Math.sin(ang + Math.PI / 6);
                      return (
                        <>
                          <line x1={x2} y1={y2} x2={ux} y2={uy} stroke={a.color} strokeWidth={a.width} opacity={a.opacity} vectorEffect="non-scaling-stroke" />
                          <line x1={x2} y1={y2} x2={vx} y2={vy} stroke={a.color} strokeWidth={a.width} opacity={a.opacity} vectorEffect="non-scaling-stroke" />
                        </>
                      );
                    })()}
                  </>
                )}
                {a.id === selectedId && (
                  <rect x={Math.min(x1, x2) - 6} y={Math.min(y1, y2) - 6} width={Math.abs(x2 - x1) + 12} height={Math.abs(y2 - y1) + 12} fill="none" stroke="#0f766e" strokeWidth={1.5} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
                )}
              </g>
            );
          }
          return null;
        })}
      </svg>
    );
  };

  /* ------------------------------------ UI ------------------------------------ */

  if (!loaded) {
    return (
      <div className="space-y-5">
        <Dropzone
          accept="application/pdf,.pdf"
          multiple={false}
          onFiles={(files) => {
            if (files[0]) void loadFile(files[0]);
          }}
          label="Drop a PDF to annotate"
          hint="Text, notes, pen, highlights, arrows — and your signature. Export bakes everything into a new PDF."
        />
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            ["Annotate like Acrobat", "Text boxes, sticky notes, freehand circles, arrows, and highlight rectangles — moved, edited, deleted, undone, then flattened into the file."],
            ["Sign it", "Draw your signature on the pad (or upload one) and click where it goes. A convenience copy for everyday forms — the guide is plain about what it isn't."],
            ["100% local", "Pages render on your device with pdf.js; your document is never uploaded. The original file is never modified — export writes a new one."],
            ["Big files welcome", "Page-by-page rendering keeps a 284-page document light. Jump around freely — annotations stick to their pages."],
          ].map(([t, d]) => (
            <div key={t} className="rounded-xl bg-slate-50 px-4 py-3">
              <h3 className="text-sm font-semibold text-slate-800">{t}</h3>
              <p className="mt-1 text-sm text-slate-600">{d}</p>
            </div>
          ))}
        </div>
        <ErrorBox message={error} />
        <SuccessBox message={done} />
      </div>
    );
  }

  const TOOLS: Array<{ id: Tool; label: string; icon: React.ReactNode }> = [
    { id: "select", label: "Select", icon: <MousePointer2 className="h-3.5 w-3.5" aria-hidden /> },
    { id: "text", label: "Text", icon: <Type className="h-3.5 w-3.5" aria-hidden /> },
    { id: "note", label: "Note", icon: <StickyNote className="h-3.5 w-3.5" aria-hidden /> },
    { id: "pen", label: "Pen", icon: <PenLine className="h-3.5 w-3.5" aria-hidden /> },
    { id: "arrow", label: "Arrow", icon: <ArrowUpRight className="h-3.5 w-3.5" aria-hidden /> },
    { id: "rect", label: "Rectangle", icon: <Square className="h-3.5 w-3.5" aria-hidden /> },
    { id: "ellipse", label: "Ellipse", icon: <Circle className="h-3.5 w-3.5" aria-hidden /> },
    { id: "highlight", label: "Highlight", icon: <Highlighter className="h-3.5 w-3.5" aria-hidden /> },
    { id: "signature", label: "Signature", icon: <Signature className="h-3.5 w-3.5" aria-hidden /> },
  ];

  return (
    <div className="space-y-4">
      {/* toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <GhostButton type="button" onClick={() => openRef.current?.click()}>
          <Upload className="h-4 w-4" aria-hidden /> Open PDF
        </GhostButton>
        <input
          ref={openRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void loadFile(f);
            e.target.value = "";
          }}
        />
        <span className="max-w-56 truncate text-xs text-slate-500" title={fileInfo?.name}>
          {fileInfo?.name} · {fileInfo ? formatBytes(fileInfo.size) : ""}
        </span>
        <GhostButton type="button" onClick={undo} disabled={undoStack.length === 0} aria-label="Undo annotation">
          Undo
        </GhostButton>
        <GhostButton type="button" onClick={redo} disabled={redoStack.length === 0} aria-label="Redo annotation">
          Redo
        </GhostButton>
        <GhostButton type="button" onClick={addDateStamp}>
          <Calendar className="h-4 w-4" aria-hidden /> Date stamp
        </GhostButton>
        <PrimaryButton type="button" onClick={() => void exportAnnotated()} disabled={busy} className="ml-auto">
          <Download className="h-4 w-4" aria-hidden /> {busy ? "Saving…" : "Save annotated PDF"}
        </PrimaryButton>
      </div>

      {/* page nav + zoom */}
      <div className="flex flex-wrap items-center gap-2">
        <GhostButton type="button" onClick={() => gotoPage(pageIndex)} disabled={pageIndex === 0} aria-label="Previous page">
          <ChevronLeft className="h-4 w-4" aria-hidden />
        </GhostButton>
        <label className="flex items-center gap-1 text-sm text-slate-600">
          Page
          <input
            className="w-14 rounded-lg border border-slate-300 bg-white px-2 py-1 text-center text-sm focus:border-teal-600 focus:ring-2 focus:ring-teal-600/30 focus:outline-none"
            value={pageInput}
            inputMode="numeric"
            aria-label="Page number"
            onChange={(e) => setPageInput(e.target.value)}
            onBlur={() => {
              const n = Number(pageInput);
              if (Number.isFinite(n)) gotoPage(n);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                const n = Number(pageInput);
                if (Number.isFinite(n)) gotoPage(n);
              }
            }}
          />
          of {pageCount}
        </label>
        <GhostButton type="button" onClick={() => gotoPage(pageIndex + 2)} disabled={pageIndex >= pageCount - 1} aria-label="Next page">
          <ChevronRight className="h-4 w-4" aria-hidden />
        </GhostButton>
        <span className="mx-1 h-5 w-px bg-slate-200" aria-hidden />
        <div className="flex items-center gap-1" role="group" aria-label="Zoom">
          <ChipButton active={zoom === "fit"} onClick={() => setZoom("fit")}>Fit</ChipButton>
          {[1, 1.5, 2].map((z) => (
            <ChipButton key={z} active={zoom === z} onClick={() => setZoom(z)}>
              {Math.round(z * 100)}%
            </ChipButton>
          ))}
        </div>
        <span className="text-xs text-slate-500">{currentAnns.length} annotation{currentAnns.length === 1 ? "" : "s"} on this page</span>
      </div>

      {rotated ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          This page is rotated — annotations render correctly here, but flattened positions on rotated pages may land offset. Check the exported file before sending it on.
        </p>
      ) : null}

      {/* tools */}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Annotation tools">
        {TOOLS.map((t) => (
          <ChipButton key={t.id} active={tool === t.id} onClick={() => setTool(t.id)}>
            <span className="inline-flex items-center gap-1.5">
              {t.icon}
              {t.label}
            </span>
          </ChipButton>
        ))}
      </div>

      {tool === "signature" ? (
        <div className="space-y-3">
          {pendingSig ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-sm text-teal-900" role="status">
              <span className="flex-1">Signature ready — click the page where it should go.</span>
              <GhostButton type="button" onClick={() => setPendingSig(null)}>Cancel placement</GhostButton>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <PrimaryButton type="button" onClick={() => setSigPadOpen((v) => !v)} aria-pressed={sigPadOpen}>
                <PenLine className="h-4 w-4" aria-hidden /> Draw signature
              </PrimaryButton>
              <GhostButton type="button" onClick={() => sigFileRef.current?.click()}>
                <Upload className="h-4 w-4" aria-hidden /> Upload signature image
              </GhostButton>
              <input
                ref={sigFileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  void onSigFile(e.target.files);
                  e.target.value = "";
                }}
              />
            </div>
          )}
          {sigPadOpen && !pendingSig ? (
            <SignaturePad
              onUse={usePadSignature}
              onCancel={() => setSigPadOpen(false)}
            />
          ) : null}
          <p className="text-xs text-slate-500">
            Tip: after placing, drag to move it, and use the inspector (below the page) to resize. Press Esc on the keyboard is not needed — just pick Select when finished.
          </p>
        </div>
      ) : null}

      {/* page viewport */}
      <div ref={containerRef} className="overflow-auto rounded-2xl border border-slate-200 bg-slate-200/70 p-4" style={{ maxHeight: "75vh" }}>
        <div
          className="relative mx-auto shadow-lg"
          style={{
            width: zoom === "fit" ? "100%" : pageSize.w * (96 / 72) * zoom,
            cursor: tool === "select" ? "default" : "crosshair",
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          role="application"
          aria-label={`PDF page ${pageIndex + 1} annotation area`}
        >
          <canvas ref={canvasRef} width={612} height={792} className="block h-auto w-full bg-white" />
          {renderSvgAnnotations()}
          {currentAnns.map((a) => {
            if (a.kind === "text") {
              return (
                <div
                  key={a.id}
                  className={cn("pointer-events-none absolute whitespace-pre", a.id === selectedId && "outline-2 outline-dashed outline-teal-600 outline-offset-2")}
                  style={{
                    left: `${a.x * 100}%`,
                    top: `${a.y * 100}%`,
                    fontSize: a.fontSize * displayScale,
                    lineHeight: 1.25,
                    color: a.color,
                    fontFamily: FONT_CSS[a.font],
                    fontWeight: a.style === "bold" || a.style === "boldItalic" ? 700 : 400,
                    fontStyle: a.style === "italic" || a.style === "boldItalic" ? "italic" : "normal",
                  }}
                >
                  {a.text}
                </div>
              );
            }
            if (a.kind === "note") {
              const s = Math.max(20, 22 * displayScale);
              return (
                <div
                  key={a.id}
                  className={cn("pointer-events-none absolute flex items-center justify-center rounded font-bold text-amber-900 shadow", a.id === selectedId && "ring-2 ring-teal-600")}
                  style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%`, width: s, height: s, backgroundColor: a.color, fontSize: Math.max(10, s * 0.55) }}
                >
                  !
                </div>
              );
            }
            if (a.kind === "signature") {
              return (
                <img
                  key={a.id}
                  src={a.src}
                  alt="Signature"
                  draggable={false}
                  className={cn("pointer-events-none absolute -translate-x-1/2 -translate-y-1/2", a.id === selectedId && "outline-2 outline-dashed outline-teal-600 outline-offset-2")}
                  style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%`, width: `${a.widthRel * 100}%`, opacity: a.opacity }}
                />
              );
            }
            return null;
          })}
        </div>
      </div>

      {/* inspector */}
      {selected ? (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <SectionTitle>
              {selected.kind === "text"
                ? "Text box"
                : selected.kind === "note"
                  ? "Sticky note"
                  : selected.kind === "draw"
                    ? "Pen stroke"
                    : selected.kind === "signature"
                      ? "Signature"
                      : selected.kind === "highlight"
                        ? "Highlight"
                        : `${selected.shape} shape`}
            </SectionTitle>
            <GhostButton type="button" onClick={deleteSelected}>
              <Trash2 className="h-4 w-4" aria-hidden /> Delete (Del key)
            </GhostButton>
          </div>

          {(selected.kind === "text" || selected.kind === "note") && (
            <Field label={selected.kind === "text" ? "Text" : "Note text"}>
              <TextInput
                value={selected.text}
                aria-label={selected.kind === "text" ? "Annotation text" : "Note text"}
                onChange={(e) => updateAnn(selected.id, { text: e.target.value } as Partial<Annotation>)}
                onBlur={pushHistory}
                onFocus={pushHistory}
              />
            </Field>
          )}

          {selected.kind === "text" ? (
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Font">
                <Select value={selected.font} onChange={(e) => updateAnn(selected.id, { font: e.target.value as AnnotFont } as Partial<Annotation>)}>
                  <option value="helvetica">Helvetica</option>
                  <option value="times">Times</option>
                  <option value="courier">Courier</option>
                </Select>
              </Field>
              <Field label="Style">
                <Select value={selected.style} onChange={(e) => updateAnn(selected.id, { style: e.target.value as AnnotFontStyle } as Partial<Annotation>)}>
                  <option value="regular">Regular</option>
                  <option value="bold">Bold</option>
                  <option value="italic">Italic</option>
                  <option value="boldItalic">Bold italic</option>
                </Select>
              </Field>
              <Field label={`Size (${selected.fontSize}pt)`}>
                <input type="range" min={8} max={54} value={selected.fontSize} aria-label="Text size" className="w-full" onChange={(e) => updateAnn(selected.id, { fontSize: Number(e.target.value) } as Partial<Annotation>)} onPointerUp={pushHistory} />
              </Field>
              <Field label="Colour">
                <input type="color" value={selected.color} aria-label="Text colour" className="h-10 w-full cursor-pointer rounded-lg border border-slate-300 bg-white" onChange={(e) => updateAnn(selected.id, { color: e.target.value } as Partial<Annotation>)} />
              </Field>
            </div>
          ) : null}

          {selected.kind === "note" ? (
            <label className="flex items-center gap-2 text-sm text-slate-700">
              Colour
              <input type="color" value={selected.color} aria-label="Note colour" className="h-9 w-12 cursor-pointer rounded border border-slate-300" onChange={(e) => updateAnn(selected.id, { color: e.target.value } as Partial<Annotation>)} />
            </label>
          ) : null}

          {(selected.kind === "draw" || selected.kind === "shape") && (
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="flex items-center gap-2 text-sm text-slate-700">
                Colour
                <input type="color" value={selected.color} aria-label="Stroke colour" className="h-9 w-12 cursor-pointer rounded border border-slate-300" onChange={(e) => updateAnn(selected.id, { color: e.target.value } as Partial<Annotation>)} />
              </label>
              <Field label={`Stroke width (${selected.width}pt)`}>
                <input type="range" min={0.5} max={12} step={0.5} value={selected.width} aria-label="Stroke width" className="w-full" onChange={(e) => updateAnn(selected.id, { width: Number(e.target.value) } as Partial<Annotation>)} onPointerUp={pushHistory} />
              </Field>
              <Field label={`Opacity (${Math.round(selected.opacity * 100)}%)`}>
                <input type="range" min={10} max={100} value={Math.round(selected.opacity * 100)} aria-label="Opacity" className="w-full" onChange={(e) => updateAnn(selected.id, { opacity: Number(e.target.value) / 100 } as Partial<Annotation>)} onPointerUp={pushHistory} />
              </Field>
            </div>
          )}

          {selected.kind === "highlight" ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex items-center gap-2 text-sm text-slate-700">
                Colour
                <input type="color" value={selected.color} aria-label="Highlight colour" className="h-9 w-12 cursor-pointer rounded border border-slate-300" onChange={(e) => updateAnn(selected.id, { color: e.target.value } as Partial<Annotation>)} />
              </label>
              <Field label={`Opacity (${Math.round(selected.opacity * 100)}%)`}>
                <input type="range" min={5} max={90} value={Math.round(selected.opacity * 100)} aria-label="Highlight opacity" className="w-full" onChange={(e) => updateAnn(selected.id, { opacity: Number(e.target.value) / 100 } as Partial<Annotation>)} onPointerUp={pushHistory} />
              </Field>
            </div>
          ) : null}

          {selected.kind === "signature" ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={`Width (${Math.round(selected.widthRel * 100)}% of page)`}>
                <input type="range" min={8} max={80} value={Math.round(selected.widthRel * 100)} aria-label="Signature width" className="w-full" onChange={(e) => updateAnn(selected.id, { widthRel: Number(e.target.value) / 100 } as Partial<Annotation>)} onPointerUp={pushHistory} />
              </Field>
              <Field label={`Opacity (${Math.round(selected.opacity * 100)}%)`}>
                <input type="range" min={20} max={100} value={Math.round(selected.opacity * 100)} aria-label="Signature opacity" className="w-full" onChange={(e) => updateAnn(selected.id, { opacity: Number(e.target.value) / 100 } as Partial<Annotation>)} onPointerUp={pushHistory} />
              </Field>
            </div>
          ) : null}

          <p className="text-xs text-slate-500">Drag the item on the page to move it. Changes save into the exported PDF — the original file is never modified.</p>
        </div>
      ) : (
        <p className="text-xs text-slate-500">
          {tool === "select"
            ? "Select tool: click an annotation to edit or drag it. Delete key removes the selection."
            : tool === "text"
              ? "Click the page to place a text box, then type in the inspector below."
              : tool === "pen"
                ? "Drag on the page to draw."
                : tool === "signature"
                  ? "Draw or upload a signature above, then click the page to place it."
                  : "Drag on the page to draw the annotation."}
        </p>
      )}

      <ErrorBox message={error} />
      <SuccessBox message={done} />
    </div>
  );
}
