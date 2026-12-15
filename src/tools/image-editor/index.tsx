import { useCallback, useEffect, useRef, useState } from "react";
import {
  Download,
  FlipHorizontal,
  FlipVertical,
  ImagePlus,
  Redo2,
  RotateCcw,
  RotateCw,
  Trash2,
  Type,
  Undo2,
  Upload,
} from "lucide-react";
import { Dropzone } from "../../components/Dropzone";
import {
  Checkbox,
  ChipButton,
  cn,
  ErrorBox,
  Field,
  GhostButton,
  PrimaryButton,
  SectionTitle,
  Select,
  SuccessBox,
} from "../../components/ui";
import { saveBlob } from "../../lib/download";
import { formatBytes, id, stamp } from "../../lib/files";
import { FORMAT_EXT, isSupportedImage, type ConvertFormat } from "../../lib/image";
import {
  DEFAULT_ADJUSTMENTS,
  applyPixelAdjustments,
  applyUnsharp,
  blurPatch,
  cloneAdjustments,
  cloneCanvas,
  createCanvas,
  cropCanvas,
  cloneDab,
  dabPatch,
  dodgeBurnDab,
  liquifyDab,
  redeyePatch,
  rotateFlipCanvas,
  warpQuad,
  whitenPatch,
  type Adjustments,
  type BrushKind,
  type LiquifyMode,
  type Point,
} from "./engine";
import { PRESETS } from "./presets";

const WORKING_MAX = 2560;

/* ---------------------------------- types ---------------------------------- */

type Tab = "adjust" | "retouch" | "transform" | "composite";
type TransformSub = "crop" | "rotate" | "perspective";

export type Overlay =
  | { id: string; kind: "text"; text: string; x: number; y: number; fontSize: number; color: string; bold: boolean }
  | { id: string; kind: "photo"; src: string; x: number; y: number; widthRel: number; opacity: number; blend: string }
  | { id: string; kind: "shape"; shape: "rect" | "ellipse" | "arrow"; x1: number; y1: number; x2: number; y2: number; color: string; width: number };

interface Snapshot {
  base: string; // jpeg data URL
  adj: Adjustments;
  overlays: Overlay[];
}

interface StrokeState {
  snapshot: HTMLCanvasElement | null;
  start: Point;
  last: Point;
}

type DragState =
  | { type: "persp"; index: number }
  | { type: "crop"; start: Point }
  | { type: "overlay"; id: string; dx: number; dy: number; orig: Overlay }
  | { type: "shape"; shape: "rect" | "ellipse" | "arrow"; start: Point }
  | { type: "curve"; index: number }
  | null;

const FULL_CROP = { x: 0, y: 0, w: 1, h: 1 };
const defaultQuad = (): Point[] => [
  { x: 0.08, y: 0.08 },
  { x: 0.92, y: 0.08 },
  { x: 0.92, y: 0.92 },
  { x: 0.08, y: 0.92 },
];

/* ------------------------------- small controls ------------------------------ */

function SliderRow(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  display?: string;
  disabled?: boolean;
  onChange: (v: number) => void;
  onGestureStart?: () => void;
  onGestureEnd?: () => void;
}) {
  return (
    <div
      onPointerDownCapture={props.onGestureStart}
      onPointerUpCapture={props.onGestureEnd}
      onFocusCapture={props.onGestureStart}
      onBlurCapture={props.onGestureEnd}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-slate-600">{props.label}</span>
        <span className="font-mono text-xs text-slate-500">
          {props.display ?? props.value}
        </span>
      </div>
      <input
        type="range"
        aria-label={props.label}
        className="w-full disabled:opacity-40"
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        value={props.value}
        disabled={props.disabled}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
    </div>
  );
}

const BRUSH_INFO: Array<{ kind: BrushKind; label: string; hint: string }> = [
  { kind: "clone", label: "Clone Stamp", hint: "Set a source point (button below or Shift+click), then paint to copy that area elsewhere — removes small objects, fixes repeating textures." },
  { kind: "spot", label: "Spot Fix", hint: "Dab blemishes/dust: replaces the dab with a blurred sample of itself. Honest blur-patch, not AI content-aware fill." },
  { kind: "dodge", label: "Dodge", hint: "Paint to lighten shadowed areas (faces, details) gradually." },
  { kind: "burn", label: "Burn", hint: "Paint to darken and add depth (backgrounds, vignette areas). Build up in layers." },
  { kind: "redeye", label: "Red-Eye", hint: "Brush over red eyes from flash photos — reds are darkened and desaturated." },
  { kind: "whiten", label: "Whiten", hint: "Brush teeth/nails/white fabric: brightens highlights and removes colour cast." },
  { kind: "smooth", label: "Skin Smooth", hint: "Brush skin to blend a softened copy — low opacity looks natural, high opacity looks airbrushed." },
  { kind: "liquifyPush", label: "Liquify Push", hint: "Drag to push pixels along — slim, straighten, nudge shapes. Subtle + slow beats dramatic." },
  { kind: "liquifyPinch", label: "Pinch In", hint: "Hold/click-dab to pull pixels toward the brush centre." },
  { kind: "liquifyBloat", label: "Bloat Out", hint: "Push pixels away from the brush centre. Easy to overdo — go gentle." },
];

const isLiquify = (k: BrushKind): k is Extract<BrushKind, "liquifyPush" | "liquifyPinch" | "liquifyBloat"> =>
  k === "liquifyPush" || k === "liquifyPinch" || k === "liquifyBloat";
const needsSnapshot = (k: BrushKind) =>
  k === "clone" || k === "spot" || k === "smooth" || k === "redeye" || k === "whiten" || isLiquify(k);

/* --------------------------------- component --------------------------------- */

export default function ImageEditor() {
  const [origInfo, setOrigInfo] = useState<{ w: number; h: number } | null>(null);
  const [workInfo, setWorkInfo] = useState<{ w: number; h: number } | null>(null);
  const [adj, setAdj] = useState<Adjustments>(cloneAdjustments(DEFAULT_ADJUSTMENTS));
  const [tab, setTab] = useState<Tab>("adjust");
  const [transformSub, setTransformSub] = useState<TransformSub>("crop");
  const [brushKind, setBrushKind] = useState<BrushKind>("clone");
  const [brushSize, setBrushSize] = useState(120);
  const [brushOpacity, setBrushOpacity] = useState(0.7);
  const [liquifyStrength, setLiquifyStrength] = useState(0.6);
  const [cloneSource, setCloneSource] = useState<Point | null>(null);
  const [pendingClone, setPendingClone] = useState(false);
  const [cropRect, setCropRect] = useState(FULL_CROP);
  const [fineAngle, setFineAngle] = useState(0);
  const [perspActive, setPerspActive] = useState(false);
  const [perspPoints, setPerspPoints] = useState<Point[]>(defaultQuad);
  const [overlays, setOverlays] = useState<Overlay[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [shapeCreate, setShapeCreate] = useState<"rect" | "ellipse" | "arrow" | null>(null);
  const [shapeDraft, setShapeDraft] = useState<Overlay | null>(null);
  const [newTextColor] = useState("#ffffff");
  const [shapeColor, setShapeColor] = useState("#dc2626");
  const [shapeWidth, setShapeWidth] = useState(6);
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [exportFormat, setExportFormat] = useState<ConvertFormat>("image/jpeg");
  const [exportQuality, setExportQuality] = useState(90);
  const [exportWidth, setExportWidth] = useState(0);
  const [undoStack, setUndoStack] = useState<Snapshot[]>([]);
  const [redoStack, setRedoStack] = useState<Snapshot[]>([]);
  const [_, setPhotoTick] = useState(0);
  const [, setBaseVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const originalCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const histRef = useRef<HTMLCanvasElement>(null);
  const mainFileRef = useRef<HTMLInputElement>(null);
  const overlayFileRef = useRef<HTMLInputElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const strokeRef = useRef<StrokeState | null>(null);
  const dragRef = useRef<DragState>(null);
  const preGestureRef = useRef<Snapshot | null>(null);
  const rafRef = useRef<number | null>(null);
  const photoCacheRef = useRef(new Map<string, HTMLImageElement>());

  const hasImage = workInfo !== null;
  const selected = overlays.find((o) => o.id === selectedId) ?? null;

  /* ------------------------------ history ------------------------------ */

  const serialize = useCallback((): Snapshot | null => {
    const base = baseCanvasRef.current;
    if (!base) return null;
    return {
      base: base.toDataURL("image/jpeg", 0.92),
      adj: cloneAdjustments(adj),
      overlays: overlays.map((o) => ({ ...o })),
    };
  }, [adj, overlays]);

  const pushHistory = useCallback(
    (snap?: Snapshot | null) => {
      const s = snap ?? serialize();
      if (!s) return;
      setUndoStack((prev) => [...prev.slice(-24), s]);
      setRedoStack([]);
    },
    [serialize],
  );

  const setBaseCanvas = useCallback((canvas: HTMLCanvasElement) => {
    baseCanvasRef.current = canvas;
    setWorkInfo({ w: canvas.width, h: canvas.height });
    setBaseVersion((v) => v + 1);
    setCloneSource(null);
  }, []);

  const restoreSnapshot = useCallback(
    async (snap: Snapshot) => {
      const img = new Image();
      img.src = snap.base;
      await img.decode();
      const canvas = createCanvas(img.naturalWidth, img.naturalHeight);
      canvas.getContext("2d")?.drawImage(img, 0, 0);
      setBaseCanvas(canvas);
      setAdj(cloneAdjustments(snap.adj));
      setOverlays(snap.overlays.map((o) => ({ ...o })));
      setSelectedId(null);
      setCropRect(FULL_CROP);
      setPerspActive(false);
    },
    [setBaseCanvas],
  );

  const undo = async () => {
    const prev = undoStack[undoStack.length - 1];
    if (!prev) return;
    const current = serialize();
    setUndoStack((s) => s.slice(0, -1));
    if (current) setRedoStack((s) => [...s, current]);
    await restoreSnapshot(prev);
  };

  const redo = async () => {
    const nxt = redoStack[redoStack.length - 1];
    if (!nxt) return;
    const current = serialize();
    setRedoStack((s) => s.slice(0, -1));
    if (current) setUndoStack((s) => [...s, current]);
    await restoreSnapshot(nxt);
  };

  /** Slider gesture capture: snapshot taken at gesture start, pushed to undo on gesture end. */
  const gestureStart = () => {
    if (!preGestureRef.current) preGestureRef.current = serialize();
  };
  const gestureEnd = () => {
    if (preGestureRef.current) {
      pushHistory(preGestureRef.current);
      preGestureRef.current = null;
    }
  };

  /* -------------------------------- loading -------------------------------- */

  const loadFile = async (file: File) => {
    setError(null);
    setDone(null);
    if (!isSupportedImage(file)) {
      setError("That file doesn't look like a supported image. Try JPG, PNG, or WebP (HEIC needs converting first).");
      return;
    }
    try {
      const loaded = await loadDrawable(file);
      const scale = Math.min(1, WORKING_MAX / Math.max(loaded.w, loaded.h));
      const w = Math.max(1, Math.round(loaded.w * scale));
      const h = Math.max(1, Math.round(loaded.h * scale));
      const canvas = createCanvas(w, h);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas is not available in this browser/webview.");
      ctx.drawImage(loaded.source, 0, 0, w, h);
      loaded.close();

      originalCanvasRef.current = cloneCanvas(canvas);
      setOrigInfo({ w: loaded.w, h: loaded.h });
      setBaseCanvas(canvas);
      setAdj(cloneAdjustments(DEFAULT_ADJUSTMENTS));
      setOverlays([]);
      setSelectedId(null);
      setCropRect(FULL_CROP);
      setPerspPoints(defaultQuad());
      setPerspActive(false);
      setFineAngle(0);
      setUndoStack([]);
      setRedoStack([]);
      setTab("adjust");
      setDone(`Loaded ${file.name} (${loaded.w}×${loaded.h}).`);
    } catch {
      setError(`Couldn't open "${file.name}". It may be corrupted or in an unsupported format (HEIC/RAW need converting to JPG first).`);
    }
  };

  const loadFiles = (files: File[]) => {
    if (files[0]) void loadFile(files[0]);
  };

  /* -------------------------------- rendering -------------------------------- */

  const getPhotoImg = (ov: Extract<Overlay, { kind: "photo" }>): HTMLImageElement | null => {
    const cache = photoCacheRef.current;
    const hit = cache.get(ov.id);
    if (hit) return hit.complete && hit.naturalWidth > 0 ? hit : null;
    const img = new Image();
    img.onload = () => setPhotoTick((t) => t + 1);
    img.src = ov.src;
    cache.set(ov.id, img);
    return null;
  };

  const drawOverlays = (ctx: CanvasRenderingContext2D, w: number, h: number, preview: boolean) => {
    const all = shapeDraft ? [...overlays, shapeDraft] : overlays;
    for (const ov of all) {
      ctx.save();
      if (ov.kind === "text") {
        const px = ov.x * w;
        const py = ov.y * h;
        ctx.font = `${ov.bold ? "700 " : ""}${ov.fontSize}px system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineWidth = Math.max(1, ov.fontSize / 10);
        ctx.strokeStyle = "rgba(0,0,0,0.45)";
        ctx.strokeText(ov.text, px, py);
        ctx.fillStyle = ov.color;
        ctx.fillText(ov.text, px, py);
        if (preview && ov.id === selectedId) {
          const tw = ctx.measureText(ov.text).width;
          ctx.setLineDash([8, 6]);
          ctx.strokeStyle = "#0f766e";
          ctx.lineWidth = 2;
          ctx.strokeRect(px - tw / 2 - 10, py - ov.fontSize * 0.75, tw + 20, ov.fontSize * 1.5);
          ctx.setLineDash([]);
        }
      } else if (ov.kind === "photo") {
        const img = getPhotoImg(ov);
        if (img) {
          const pw = ov.widthRel * w;
          const ph = (pw * img.naturalHeight) / Math.max(1, img.naturalWidth);
          ctx.globalAlpha = ov.opacity;
          ctx.globalCompositeOperation = ov.blend as GlobalCompositeOperation;
          ctx.drawImage(img, ov.x * w - pw / 2, ov.y * h - ph / 2, pw, ph);
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = "source-over";
          if (preview && ov.id === selectedId) {
            ctx.setLineDash([8, 6]);
            ctx.strokeStyle = "#0f766e";
            ctx.lineWidth = 2;
            ctx.strokeRect(ov.x * w - pw / 2, ov.y * h - ph / 2, pw, ph);
            ctx.setLineDash([]);
          }
        }
      } else {
        const x1 = ov.x1 * w;
        const y1 = ov.y1 * h;
        const x2 = ov.x2 * w;
        const y2 = ov.y2 * h;
        ctx.strokeStyle = ov.color;
        ctx.lineWidth = ov.width;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        if (ov.shape === "rect") {
          ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
        } else if (ov.shape === "ellipse") {
          ctx.beginPath();
          ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          const ang = Math.atan2(y2 - y1, x2 - x1);
          const head = Math.max(12, ov.width * 3.2);
          ctx.beginPath();
          ctx.moveTo(x2, y2);
          ctx.lineTo(x2 - head * Math.cos(ang - Math.PI / 6), y2 - head * Math.sin(ang - Math.PI / 6));
          ctx.moveTo(x2, y2);
          ctx.lineTo(x2 - head * Math.cos(ang + Math.PI / 6), y2 - head * Math.sin(ang + Math.PI / 6));
          ctx.stroke();
        }
        if (preview && ov.id === selectedId) {
          ctx.setLineDash([8, 6]);
          ctx.strokeStyle = "#0f766e";
          ctx.lineWidth = 2;
          ctx.strokeRect(Math.min(x1, x2) - 8, Math.min(y1, y2) - 8, Math.abs(x2 - x1) + 16, Math.abs(y2 - y1) + 16);
          ctx.setLineDash([]);
        }
      }
      ctx.restore();
    }
  };

  const drawHistogram = (data: Uint8ClampedArray) => {
    const hc = histRef.current;
    if (!hc) return;
    const hctx = hc.getContext("2d");
    if (!hctx) return;
    const W = hc.width;
    const H = hc.height;
    const binsR = new Float32Array(256);
    const binsG = new Float32Array(256);
    const binsB = new Float32Array(256);
    const binsL = new Float32Array(256);
    const total = data.length / 4;
    const step = Math.max(1, Math.floor(total / 60000));
    let max = 1;
    for (let i = 0; i < data.length; i += 4 * step) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      binsR[r] += 1;
      binsG[g] += 1;
      binsB[b] += 1;
      binsL[Math.round((r + g + b) / 3)] += 1;
    }
    for (let i = 0; i < 256; i += 1) max = Math.max(max, binsR[i], binsG[i], binsB[i], binsL[i]);
    hctx.clearRect(0, 0, W, H);
    hctx.fillStyle = "#0f172a";
    hctx.fillRect(0, 0, W, H);
    const draw = (bins: Float32Array, color: string, alpha: number) => {
      hctx.beginPath();
      hctx.moveTo(0, H);
      for (let i = 0; i < 256; i += 1) {
        hctx.lineTo((i / 255) * W, H - (bins[i] / max) * (H - 4));
      }
      hctx.lineTo(W, H);
      hctx.closePath();
      hctx.globalAlpha = alpha;
      hctx.fillStyle = color;
      hctx.fill();
      hctx.globalAlpha = 1;
    };
    draw(binsR, "#ef4444", 0.55);
    draw(binsG, "#22c55e", 0.55);
    draw(binsB, "#3b82f6", 0.55);
    draw(binsL, "#f8fafc", 0.85);
  };

  /** Full render pipeline into any target canvas. */
  const renderTo = useCallback(
    (target: HTMLCanvasElement, preview: boolean) => {
      const base = baseCanvasRef.current;
      const ctx = target.getContext("2d");
      if (!base || !ctx) return;
      const w = target.width;
      const h = target.height;
      ctx.clearRect(0, 0, w, h);

      const exposureFactor = Math.pow(2, adj.exposure);
      const filterStr = `brightness(${exposureFactor * (1 + adj.brightness / 100)}) contrast(${1 + adj.contrast / 100}) saturate(${Math.max(0, 1 + adj.saturation / 100)})`;

      ctx.save();
      ctx.filter = filterStr;
      if (preview && perspActive && tab === "transform" && transformSub === "perspective") {
        const quadPx = perspPoints.map((p) => ({ x: p.x * w, y: p.y * h }));
        warpQuad(ctx, base, quadPx, w, h);
      } else {
        ctx.drawImage(base, 0, 0, w, h);
      }
      ctx.restore();

      const img = ctx.getImageData(0, 0, w, h);
      applyPixelAdjustments(img, adj);
      ctx.putImageData(img, 0, 0);
      if (preview) drawHistogram(img.data);

      const stroking = strokeRef.current !== null;
      if (!stroking) {
        if (adj.clarity !== 0) applyUnsharp(target, (adj.clarity / 100) * 0.9, 10);
        if (adj.sharpen !== 0) applyUnsharp(target, (adj.sharpen / 100) * 1.5, 3);
      }

      drawOverlays(ctx, w, h, preview);

      if (preview && tab === "transform" && transformSub === "crop") {
        const cx = cropRect.x * w;
        const cy = cropRect.y * h;
        const cw = cropRect.w * w;
        const ch = cropRect.h * h;
        ctx.save();
        ctx.fillStyle = "rgba(2,6,23,0.55)";
        ctx.fillRect(0, 0, w, cy);
        ctx.fillRect(0, cy + ch, w, h - cy - ch);
        ctx.fillRect(0, cy, cx, ch);
        ctx.fillRect(cx + cw, cy, w - cx - cw, ch);
        ctx.strokeStyle = "#14b8a6";
        ctx.lineWidth = Math.max(2, w / 600);
        ctx.setLineDash([10, 7]);
        ctx.strokeRect(cx, cy, cw, ch);
        ctx.setLineDash([]);
        ctx.restore();
      }

      if (preview && perspActive && tab === "transform" && transformSub === "perspective") {
        ctx.save();
        ctx.strokeStyle = "#14b8a6";
        ctx.lineWidth = Math.max(2, w / 600);
        ctx.beginPath();
        perspPoints.forEach((p, i) => {
          const px = p.x * w;
          const py = p.y * h;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.closePath();
        ctx.stroke();
        for (const p of perspPoints) {
          ctx.beginPath();
          ctx.arc(p.x * w, p.y * h, Math.max(8, w / 110), 0, Math.PI * 2);
          ctx.fillStyle = "#0f766e";
          ctx.fill();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 3;
          ctx.stroke();
        }
        ctx.restore();
      }

      if (preview && brushKind === "clone" && cloneSource) {
        ctx.save();
        ctx.strokeStyle = "#f59e0b";
        ctx.lineWidth = Math.max(2, w / 700);
        ctx.beginPath();
        ctx.arc(cloneSource.x, cloneSource.y, brushSize / 2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cloneSource.x - brushSize / 2, cloneSource.y);
        ctx.lineTo(cloneSource.x + brushSize / 2, cloneSource.y);
        ctx.moveTo(cloneSource.x, cloneSource.y - brushSize / 2);
        ctx.lineTo(cloneSource.x, cloneSource.y + brushSize / 2);
        ctx.stroke();
        ctx.restore();
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    },
    [adj, overlays, perspActive, perspPoints, cropRect, tab, transformSub, cloneSource, brushKind, brushSize, shapeDraft, selectedId],
  );

  const renderPreview = useCallback(() => {
    const c = previewRef.current;
    if (c) renderTo(c, true);
  }, [renderTo]);

  useEffect(() => {
    renderPreview();
  }, [renderPreview, workInfo]);

  const scheduleRender = () => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      renderPreview();
    });
  };

  /* ------------------------------- pointer input ------------------------------ */

  const getPos = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const canvas = previewRef.current;
    const rect = canvas?.getBoundingClientRect();
    if (!canvas || !rect) return { x: 0, y: 0 };
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const updateCursor = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const el = cursorRef.current;
    const canvas = previewRef.current;
    if (!el || !canvas) return;
    const brushish = tab === "retouch";
    if (!brushish) {
      el.style.opacity = "0";
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const scale = rect.width / canvas.width;
    const d = Math.max(6, brushSize * scale);
    el.style.width = `${d}px`;
    el.style.height = `${d}px`;
    el.style.left = `${e.clientX - rect.left}px`;
    el.style.top = `${e.clientY - rect.top}px`;
    el.style.opacity = "1";
  };

  const applyDab = (pos: Point, prev: Point) => {
    const base = baseCanvasRef.current;
    if (!base) return;
    const ctx = base.getContext("2d");
    const stroke = strokeRef.current;
    if (!ctx || !stroke) return;
    const snap = stroke.snapshot;

    if (brushKind === "dodge") dodgeBurnDab(ctx, pos.x, pos.y, brushSize, "dodge", brushOpacity);
    else if (brushKind === "burn") dodgeBurnDab(ctx, pos.x, pos.y, brushSize, "burn", brushOpacity);
    else if (brushKind === "clone" && snap && cloneSource) {
      const srcX = cloneSource.x + (pos.x - stroke.start.x);
      const srcY = cloneSource.y + (pos.y - stroke.start.y);
      cloneDab(ctx, snap, pos.x, pos.y, srcX, srcY, brushSize, brushOpacity);
    } else if (brushKind === "spot" && snap) {
      dabPatch(ctx, snap, pos.x, pos.y, brushSize, brushOpacity, blurPatch(Math.max(1, brushSize * 0.07)));
    } else if (brushKind === "smooth" && snap) {
      dabPatch(ctx, snap, pos.x, pos.y, brushSize, brushOpacity, blurPatch(Math.max(1, brushSize * 0.14)));
    } else if (brushKind === "redeye" && snap) {
      dabPatch(ctx, snap, pos.x, pos.y, brushSize, Math.min(1, brushOpacity + 0.2), redeyePatch);
    } else if (brushKind === "whiten" && snap) {
      dabPatch(ctx, snap, pos.x, pos.y, brushSize, brushOpacity, whitenPatch);
    } else if (isLiquify(brushKind) && snap) {
      const mode: LiquifyMode =
        brushKind === "liquifyPush" ? "push" : brushKind === "liquifyPinch" ? "pinch" : "bloat";
      const vec = mode === "push" ? { x: pos.x - prev.x, y: pos.y - prev.y } : { x: 0, y: 0 };
      liquifyDab(ctx, snap, pos.x, pos.y, brushSize / 2, mode, vec, liquifyStrength, Math.min(1, brushOpacity + 0.15));
    }
  };

  const dabAlongStroke = (to: Point) => {
    const stroke = strokeRef.current;
    if (!stroke) return;
    const step = Math.max(2, brushSize / 5);
    let { x, y } = stroke.last;
    const dx = to.x - x;
    const dy = to.y - y;
    const dist = Math.hypot(dx, dy);
    if (dist < step && brushKind !== "liquifyPush") return;
    const steps = Math.min(60, Math.max(1, Math.floor(dist / step)));
    for (let i = 1; i <= steps; i += 1) {
      const p = { x: x + (dx * i) / steps, y: y + (dy * i) / steps };
      applyDab(p, stroke.last);
      stroke.last = p;
    }
    scheduleRender();
  };

  const hitOverlay = (pos: Point): Overlay | null => {
    const base = baseCanvasRef.current;
    const canvas = previewRef.current;
    if (!base || !canvas) return null;
    const w = canvas.width;
    const h = canvas.height;
    for (let i = overlays.length - 1; i >= 0; i -= 1) {
      const ov = overlays[i];
      if (ov.kind === "text") {
        const ctx = canvas.getContext("2d");
        ctx?.save();
        if (ctx) ctx.font = `${ov.bold ? "700 " : ""}${ov.fontSize}px system-ui, sans-serif`;
        const tw = ctx ? ctx.measureText(ov.text).width : ov.fontSize * 4;
        ctx?.restore();
        if (Math.abs(pos.x - ov.x * w) <= tw / 2 + 8 && Math.abs(pos.y - ov.y * h) <= ov.fontSize * 0.8) return ov;
      } else if (ov.kind === "photo") {
        const img = photoCacheRef.current.get(ov.id);
        const pw = ov.widthRel * w;
        const ph = img ? (pw * img.naturalHeight) / Math.max(1, img.naturalWidth) : pw;
        if (Math.abs(pos.x - ov.x * w) <= pw / 2 && Math.abs(pos.y - ov.y * h) <= ph / 2) return ov;
      } else {
        const x1 = ov.x1 * w;
        const x2 = ov.x2 * w;
        const y1 = ov.y1 * h;
        const y2 = ov.y2 * h;
        const pad = Math.max(10, ov.width * 2);
        if (pos.x >= Math.min(x1, x2) - pad && pos.x <= Math.max(x1, x2) + pad && pos.y >= Math.min(y1, y2) - pad && pos.y <= Math.max(y1, y2) + pad) return ov;
      }
    }
    return null;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!hasImage) return;
    const pos = getPos(e);
    e.currentTarget.setPointerCapture(e.pointerId);

    if (tab === "transform" && transformSub === "perspective" && perspActive) {
      const canvas = previewRef.current;
      const rect = canvas?.getBoundingClientRect();
      const tol = rect && canvas ? 34 * (canvas.width / rect.width) : 30;
      let best = -1;
      let bestDist = Infinity;
      const w = canvas?.width ?? 1;
      const h = canvas?.height ?? 1;
      perspPoints.forEach((p, i) => {
        const d = Math.hypot(pos.x - p.x * w, pos.y - p.y * h);
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      });
      if (best >= 0 && bestDist <= tol) dragRef.current = { type: "persp", index: best };
      return;
    }

    if (tab === "transform" && transformSub === "crop") {
      dragRef.current = { type: "crop", start: pos };
      const w = previewRef.current?.width ?? 1;
      const h = previewRef.current?.height ?? 1;
      setCropRect({ x: pos.x / w, y: pos.y / h, w: 0, h: 0 });
      return;
    }

    if (tab === "composite") {
      if (shapeCreate) {
        dragRef.current = { type: "shape", shape: shapeCreate, start: pos };
        const w = previewRef.current?.width ?? 1;
        const h = previewRef.current?.height ?? 1;
        setShapeDraft({
          id: "draft",
          kind: "shape",
          shape: shapeCreate,
          x1: pos.x / w,
          y1: pos.y / h,
          x2: pos.x / w,
          y2: pos.y / h,
          color: shapeColor,
          width: shapeWidth,
        });
        return;
      }
      const hit = hitOverlay(pos);
      if (hit) {
        pushHistory();
        setSelectedId(hit.id);
        const w = previewRef.current?.width ?? 1;
        const h = previewRef.current?.height ?? 1;
        const anchor =
          hit.kind === "shape"
            ? { x: (hit.x1 * w + hit.x2 * w) / 2, y: (hit.y1 * h + hit.y2 * h) / 2 }
            : { x: hit.x * w, y: hit.y * h };
        dragRef.current = { type: "overlay", id: hit.id, dx: anchor.x - pos.x, dy: anchor.y - pos.y, orig: hit };
      } else {
        setSelectedId(null);
      }
      return;
    }

    if (tab === "retouch") {
      if (brushKind === "clone" && (e.shiftKey || pendingClone)) {
        setCloneSource(pos);
        setPendingClone(false);
        return;
      }
      const base = baseCanvasRef.current;
      if (!base) return;
      pushHistory();
      strokeRef.current = {
        snapshot: needsSnapshot(brushKind) ? cloneCanvas(base) : null,
        start: pos,
        last: pos,
      };
      applyDab(pos, pos);
      scheduleRender();
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    updateCursor(e);
    if (!hasImage) return;
    const pos = getPos(e);
    const drag = dragRef.current;
    const w = previewRef.current?.width ?? 1;
    const h = previewRef.current?.height ?? 1;
    const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

    if (drag?.type === "persp") {
      setPerspPoints((prev) => prev.map((p, i) => (i === drag.index ? { x: clamp01(pos.x / w), y: clamp01(pos.y / h) } : p)));
      return;
    }
    if (drag?.type === "crop") {
      const x = Math.min(drag.start.x, pos.x) / w;
      const y = Math.min(drag.start.y, pos.y) / h;
      setCropRect({ x, y, w: Math.abs(pos.x - drag.start.x) / w, h: Math.abs(pos.y - drag.start.y) / h });
      return;
    }
    if (drag?.type === "shape") {
      setShapeDraft((prev) =>
        prev && prev.kind === "shape" ? { ...prev, x2: clamp01(pos.x / w), y2: clamp01(pos.y / h) } : prev,
      );
      return;
    }
    if (drag?.type === "overlay") {
      const cx = (pos.x + drag.dx) / w;
      const cy = (pos.y + drag.dy) / h;
      setOverlays((prev) =>
        prev.map((ov) => {
          if (ov.id !== drag.id) return ov;
          if (ov.kind === "shape") {
            const ow = drag.orig.kind === "shape" ? drag.orig.x2 - drag.orig.x1 : 0;
            const oh = drag.orig.kind === "shape" ? drag.orig.y2 - drag.orig.y1 : 0;
            const x1 = clamp01(cx - ow / 2);
            const y1 = clamp01(cy - oh / 2);
            return { ...ov, x1, y1, x2: x1 + ow, y2: y1 + oh };
          }
          return { ...ov, x: clamp01(cx), y: clamp01(cy) };
        }),
      );
      return;
    }
    if (strokeRef.current) dabAlongStroke(pos);
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (drag?.type === "shape" && shapeDraft && shapeDraft.kind === "shape") {
      const sdx = Math.abs(shapeDraft.x2 - shapeDraft.x1);
      const sdy = Math.abs(shapeDraft.y2 - shapeDraft.y1);
      if (sdx > 0.005 || sdy > 0.005) {
        pushHistory();
        const created: Overlay = { ...shapeDraft, id: id() };
        setOverlays((prev) => [...prev, created]);
        setSelectedId(created.id);
      }
      setShapeDraft(null);
      setShapeCreate(null);
    }
    dragRef.current = null;
    if (strokeRef.current) {
      strokeRef.current = null;
      renderPreview();
    }
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch { /* already released */ }
  };

  /* ------------------------------- transform actions ------------------------------ */

  const applyCrop = () => {
    const base = baseCanvasRef.current;
    if (!base) return;
    const x = Math.round(cropRect.x * base.width);
    const y = Math.round(cropRect.y * base.height);
    const w = Math.round(cropRect.w * base.width);
    const h = Math.round(cropRect.h * base.height);
    if (w < 8 || h < 8) {
      setError("Crop area is too small — drag a bigger box.");
      return;
    }
    pushHistory();
    setBaseCanvas(cropCanvas(base, x, y, w, h));
    setCropRect(FULL_CROP);
    setError(null);
    setDone("Crop applied. Undo brings the full frame back.");
  };

  const setCropRatio = (ratio: number | null) => {
    if (!workInfo) return;
    if (ratio === null) {
      setCropRect(FULL_CROP);
      return;
    }
    // ratio = width/height; fit centred in the frame.
    const frameRatio = workInfo.w / workInfo.h;
    let cw = 0.8;
    let ch = (cw * workInfo.h) / workInfo.w / ratio;
    if (ch > 0.8) {
      ch = 0.8;
      cw = (ch * workInfo.w) / workInfo.h * ratio;
    }
    void frameRatio;
    setCropRect({ x: (1 - cw) / 2, y: (1 - ch) / 2, w: cw, h: ch });
  };

  const bakeRotate = (angle: number, flipX: boolean, flipY: boolean) => {
    const base = baseCanvasRef.current;
    if (!base) return;
    pushHistory();
    setBaseCanvas(rotateFlipCanvas(base, angle, flipX, flipY));
    setCropRect(FULL_CROP);
    setPerspPoints(defaultQuad());
    setDone("Rotation applied.");
  };

  const applyPerspective = () => {
    const base = baseCanvasRef.current;
    if (!base) return;
    pushHistory();
    const out = createCanvas(base.width, base.height);
    const ctx = out.getContext("2d");
    if (!ctx) return;
    const quadPx = perspPoints.map((p) => ({ x: p.x * base.width, y: p.y * base.height }));
    warpQuad(ctx, base, quadPx, base.width, base.height);
    setBaseCanvas(out);
    setPerspActive(false);
    setDone("Perspective applied — transparent corners are outside the straightened quad.");
  };

  const resetAll = () => {
    const orig = originalCanvasRef.current;
    if (!orig) return;
    pushHistory();
    setBaseCanvas(cloneCanvas(orig));
    setAdj(cloneAdjustments(DEFAULT_ADJUSTMENTS));
    setOverlays([]);
    setSelectedId(null);
    setCropRect(FULL_CROP);
    setPerspPoints(defaultQuad());
    setPerspActive(false);
    setDone("Reverted to the loaded image.");
  };

  /* --------------------------------- overlays --------------------------------- */

  const addTextOverlay = () => {
    pushHistory();
    const ov: Overlay = {
      id: id(),
      kind: "text",
      text: "Your text",
      x: 0.5,
      y: 0.5,
      fontSize: Math.max(18, Math.round((workInfo?.w ?? 800) * 0.06)),
      color: newTextColor,
      bold: true,
    };
    setOverlays((prev) => [...prev, ov]);
    setSelectedId(ov.id);
  };

  const onOverlayPhotoChosen = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    const src = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(new Error("read failed"));
      r.readAsDataURL(f);
    }).catch(() => "");
    if (!src) {
      setError(`Couldn't read "${f.name}" as an overlay photo.`);
      return;
    }
    pushHistory();
    const ov: Overlay = { id: id(), kind: "photo", src, x: 0.5, y: 0.5, widthRel: 0.45, opacity: 1, blend: "normal" };
    setOverlays((prev) => [...prev, ov]);
    setSelectedId(ov.id);
  };

  const updateSelected = (patch: Partial<Overlay>) => {
    setOverlays((prev) => prev.map((o) => (o.id === selectedId ? ({ ...o, ...patch } as Overlay) : o)));
  };

  const deleteSelected = () => {
    if (!selectedId) return;
    pushHistory();
    setOverlays((prev) => prev.filter((o) => o.id !== selectedId));
    setSelectedId(null);
  };

  /* ---------------------------------- export ---------------------------------- */

  const exportImage = async () => {
    const base = baseCanvasRef.current;
    if (!base) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const final = createCanvas(base.width, base.height);
      renderTo(final, false);

      let out: HTMLCanvasElement = final;
      const targetW = exportWidth > 0 && exportWidth < base.width ? exportWidth : 0;
      if (targetW > 0) {
        const th = Math.round((targetW * base.height) / base.width);
        const resized = createCanvas(targetW, th);
        resized.getContext("2d")?.drawImage(final, 0, 0, targetW, th);
        out = resized;
      }
      if (exportFormat === "image/jpeg") {
        const white = createCanvas(out.width, out.height);
        const wctx = white.getContext("2d");
        if (wctx) {
          wctx.fillStyle = "#ffffff";
          wctx.fillRect(0, 0, white.width, white.height);
          wctx.drawImage(out, 0, 0);
        }
        out = white;
      }
      const blob = await new Promise<Blob | null>((res) =>
        out.toBlob((b) => res(b), exportFormat, exportQuality / 100),
      );
      if (!blob) throw new Error("Export failed in this browser/webview.");
      const name = `utility-hub-edited-${stamp()}.${FORMAT_EXT[exportFormat]}`;
      await saveBlob(blob, name);
      setDone(`Saved ${name} (${out.width}×${out.height}, ${formatBytes(blob.size)}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  /* --------------------------------- curves ---------------------------------- */

  const curvePointFromEvent = (e: React.PointerEvent<HTMLElement>): Point => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.min(255, Math.max(0, Math.round(((e.clientX - rect.left) / rect.width) * 255)));
    const y = Math.min(255, Math.max(0, Math.round(255 - ((e.clientY - rect.top) / rect.height) * 255)));
    return { x, y };
  };

  const curvePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if ((e.target as Element).getAttribute("data-curve-point") !== null) return; // handled by circle
    const p = curvePointFromEvent(e);
    if (adj.curve.length >= 10) return;
    gestureStart();
    const next = [...adj.curve, p].sort((a, b) => a.x - b.x);
    setAdj((prev) => ({ ...prev, curve: next }));
    const idx = next.findIndex((pt) => pt.x === p.x && pt.y === p.y);
    dragRef.current = { type: "curve", index: idx };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const curvePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (drag?.type !== "curve") return;
    const p = curvePointFromEvent(e);
    setAdj((prev) => {
      const pts = [...prev.curve].sort((a, b) => a.x - b.x);
      const cur = pts[drag.index];
      if (!cur) return prev;
      const isEnd = cur.x === 0 || cur.x === 255;
      const lo = drag.index > 0 ? pts[drag.index - 1].x + 1 : 0;
      const hi = drag.index < pts.length - 1 ? pts[drag.index + 1].x - 1 : 255;
      const nx = isEnd ? cur.x : Math.min(hi, Math.max(lo, p.x));
      pts[drag.index] = { x: nx, y: p.y };
      return { ...prev, curve: pts };
    });
  };

  const curvePointerUp = () => {
    if (dragRef.current?.type === "curve") {
      dragRef.current = null;
      gestureEnd();
    }
  };

  /* ----------------------------------- UI ----------------------------------- */

  const updateAdj = (patch: Partial<Adjustments>) => setAdj((prev) => ({ ...prev, ...patch }));
  const adjSlider = (label: string, key: "exposure" | "brightness" | "contrast" | "saturation" | "vibrance" | "temperature" | "tint" | "highlights" | "shadows" | "sharpen" | "clarity" | "sepia" | "monoR" | "monoG" | "monoB", min: number, max: number, step = 1) => (
    <SliderRow
      label={label}
      value={adj[key]}
      min={min}
      max={max}
      step={step}
      display={key === "exposure" ? `${adj.exposure > 0 ? "+" : ""}${adj.exposure.toFixed(1)} EV` : `${Math.round(adj[key])}`}
      onChange={(v) => updateAdj({ [key]: v } as Partial<Adjustments>)}
      onGestureStart={gestureStart}
      onGestureEnd={gestureEnd}
    />
  );

  if (!hasImage) {
    return (
      <div className="space-y-5">
        <Dropzone accept="image/*" onFiles={loadFiles} label="Drop a photo to edit" hint="JPG, PNG or WebP. Works at up to 2560px — larger photos are downscaled for editing speed (noted in the editor)." />
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            ["Fix the shot", "Exposure, levels, curves, histogram, highlights and shadows — rescue dark or flat photos properly."],
            ["Retouch", "Clone stamp away distractions, spot-fix blemishes, dodge & burn, kill red-eye, whiten teeth, smooth skin."],
            ["Straighten anything", "Perspective warp fixes keystoned documents and signs; liquify nudges shapes subtly."],
            ["Finish & share", "One-click looks (Vivid, Matte, Mono…), text/photo overlays with blend modes, export JPG/PNG/WebP."],
          ].map(([t, d]) => (
            <div key={t} className="rounded-xl bg-slate-50 px-4 py-3">
              <h3 className="text-sm font-semibold text-slate-800">{t}</h3>
              <p className="mt-1 text-sm text-slate-600">{d}</p>
            </div>
          ))}
        </div>
        <ErrorBox message={error} />
      </div>
    );
  }

  const brushInfo = BRUSH_INFO.find((b) => b.kind === brushKind);
  const curvePts = [...adj.curve].sort((a, b) => a.x - b.x);
  const curvePath = curvePts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x},${255 - p.y}`).join(" ");

  return (
    <div className="space-y-4">
      {/* toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <GhostButton type="button" onClick={() => mainFileRef.current?.click()}>
          <Upload className="h-4 w-4" aria-hidden /> Open photo
        </GhostButton>
        <input
          ref={mainFileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            loadFiles(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        <GhostButton type="button" onClick={() => void undo()} disabled={undoStack.length === 0} aria-label="Undo">
          <Undo2 className="h-4 w-4" aria-hidden /> Undo
        </GhostButton>
        <GhostButton type="button" onClick={() => void redo()} disabled={redoStack.length === 0} aria-label="Redo">
          <Redo2 className="h-4 w-4" aria-hidden /> Redo
        </GhostButton>
        <div className="flex items-center gap-1" role="group" aria-label="Zoom">
          <ChipButton active={zoom === "fit"} onClick={() => setZoom("fit")}>Fit</ChipButton>
          {[0.5, 1, 2].map((z) => (
            <ChipButton key={z} active={zoom === z} onClick={() => setZoom(z)}>
              {Math.round(z * 100)}%
            </ChipButton>
          ))}
        </div>
        <span className="text-xs text-slate-500">
          Working {workInfo?.w}×{workInfo?.h}
          {origInfo && (origInfo.w !== workInfo?.w || origInfo.h !== workInfo?.h)
            ? ` · downscaled from ${origInfo.w}×${origInfo.h} for editing speed`
            : ""}
        </span>
        <GhostButton type="button" onClick={resetAll} className="ml-auto">
          Reset all
        </GhostButton>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        {/* canvas viewport */}
        <div className="relative overflow-auto rounded-2xl border border-slate-200 bg-slate-200/70 p-4" style={{ maxHeight: "72vh" }}>
          <div
            className="relative mx-auto"
            style={{ width: zoom === "fit" ? "100%" : (workInfo?.w ?? 1) * zoom }}
          >
            <canvas
              ref={previewRef}
              width={workInfo?.w ?? 1}
              height={workInfo?.h ?? 1}
              className={cn("block rounded-sm shadow-lg", tab === "retouch" ? "cursor-none touch-none" : "cursor-crosshair touch-none")}
              style={{ width: "100%", height: "auto" }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerLeave={() => {
                if (cursorRef.current) cursorRef.current.style.opacity = "0";
                if (strokeRef.current) {
                  strokeRef.current = null;
                  renderPreview();
                }
              }}
              aria-label="Photo editing canvas"
            />
            <div
              ref={cursorRef}
              aria-hidden
              className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white opacity-0 shadow-[0_0_0_1px_rgba(0,0,0,0.6)] mix-blend-difference"
            />
          </div>
        </div>

        {/* side panels */}
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Editor tools">
            {(
              [
                ["adjust", "Adjust"],
                ["retouch", "Retouch"],
                ["transform", "Transform"],
                ["composite", "Overlay"],
              ] as Array<[Tab, string]>
            ).map(([t, label]) => (
              <ChipButton key={t} active={tab === t} onClick={() => setTab(t)}>
                {label}
              </ChipButton>
            ))}
          </div>

          {tab === "adjust" ? (
            <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div>
                <SectionTitle>Histogram</SectionTitle>
                <canvas ref={histRef} width={264} height={72} className="w-full rounded-lg" aria-label="Luminance and colour histogram" />
              </div>

              <div>
                <SectionTitle>One-click looks</SectionTitle>
                <div className="grid grid-cols-2 gap-2">
                  {PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      title={p.description}
                      onClick={() => {
                        pushHistory();
                        setAdj(cloneAdjustments(p.adj));
                      }}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left text-sm font-medium text-slate-800 transition hover:border-teal-600 hover:bg-teal-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
                <GhostButton
                  type="button"
                  className="mt-2"
                  onClick={() => {
                    pushHistory();
                    setAdj(cloneAdjustments(DEFAULT_ADJUSTMENTS));
                  }}
                >
                  Reset adjustments
                </GhostButton>
              </div>

              <div className="space-y-2">
                <SectionTitle>Light</SectionTitle>
                {adjSlider("Exposure", "exposure", -2, 2, 0.1)}
                {adjSlider("Brightness", "brightness", -100, 100)}
                {adjSlider("Contrast", "contrast", -100, 100)}
                {adjSlider("Highlights", "highlights", -100, 100)}
                {adjSlider("Shadows", "shadows", -100, 100)}
              </div>

              <div className="space-y-2">
                <SectionTitle>Colour</SectionTitle>
                {adjSlider("Saturation", "saturation", -100, 100)}
                {adjSlider("Vibrance", "vibrance", -100, 100)}
                {adjSlider("Temperature", "temperature", -100, 100)}
                {adjSlider("Tint", "tint", -100, 100)}
                {adjSlider("Sepia", "sepia", 0, 100)}
              </div>

              <div className="space-y-2">
                <SectionTitle>Detail</SectionTitle>
                {adjSlider("Sharpen", "sharpen", 0, 100)}
                {adjSlider("Clarity", "clarity", -100, 100)}
              </div>

              <div className="space-y-2">
                <SectionTitle>Levels</SectionTitle>
                <SliderRow label="Input black point" value={adj.inBlack} min={0} max={254} onChange={(v) => updateAdj({ inBlack: Math.min(v, adj.inWhite - 1) })} onGestureStart={gestureStart} onGestureEnd={gestureEnd} />
                <SliderRow label="Input white point" value={adj.inWhite} min={1} max={255} onChange={(v) => updateAdj({ inWhite: Math.max(v, adj.inBlack + 1) })} onGestureStart={gestureStart} onGestureEnd={gestureEnd} />
                <SliderRow label="Gamma (%)" value={adj.gammaPct} min={20} max={300} onChange={(v) => updateAdj({ gammaPct: v })} onGestureStart={gestureStart} onGestureEnd={gestureEnd} />
                <SliderRow label="Output black" value={adj.outBlack} min={0} max={254} onChange={(v) => updateAdj({ outBlack: Math.min(v, adj.outWhite - 1) })} onGestureStart={gestureStart} onGestureEnd={gestureEnd} />
                <SliderRow label="Output white" value={adj.outWhite} min={1} max={255} onChange={(v) => updateAdj({ outWhite: Math.max(v, adj.outBlack + 1) })} onGestureStart={gestureStart} onGestureEnd={gestureEnd} />
              </div>

              <div>
                <SectionTitle>Curves</SectionTitle>
                <div
                  className="relative overflow-hidden rounded-lg border border-slate-300 bg-slate-900"
                  onPointerDown={curvePointerDown}
                  onPointerMove={curvePointerMove}
                  onPointerUp={curvePointerUp}
                >
                  <svg viewBox="0 0 255 255" className="block h-44 w-full touch-none" preserveAspectRatio="none" aria-label="RGB curve editor. Click to add a point, drag points to adjust, double-click a point to remove it.">
                    {[63.75, 127.5, 191.25].map((g) => (
                      <g key={g} stroke="#334155" strokeWidth="1">
                        <line x1={g} y1="0" x2={g} y2="255" />
                        <line x1="0" y1={g} x2="255" y2={g} />
                      </g>
                    ))}
                    <line x1="0" y1="255" x2="255" y2="0" stroke="#475569" strokeDasharray="5 5" />
                    <path d={curvePath} fill="none" stroke="#2dd4bf" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
                    {curvePts.map((p, i) => (
                      <circle
                        key={`${p.x}-${p.y}-${i}`}
                        data-curve-point="1"
                        cx={p.x}
                        cy={255 - p.y}
                        r="7"
                        fill="#0f766e"
                        stroke="#ffffff"
                        strokeWidth="2"
                        className="cursor-move"
                        onPointerDown={(e) => {
                          gestureStart();
                          dragRef.current = { type: "curve", index: i };
                          (e.target as Element).setPointerCapture?.(e.pointerId);
                          e.stopPropagation();
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          if (curvePts.length > 2 && p.x !== 0 && p.x !== 255) {
                            pushHistory();
                            setAdj((prev) => ({ ...prev, curve: prev.curve.filter((_, j) => j !== i) }));
                          }
                        }}
                      />
                    ))}
                  </svg>
                </div>
                <p className="mt-1 text-xs text-slate-500">Master RGB curve: click to add a point (max 10), drag to bend tones, double-click a point to remove it.</p>
              </div>

              <div className="space-y-2">
                <Checkbox label="Black & white (channel mix)" checked={adj.mono} onChange={(v) => updateAdj({ mono: v })} />
                {adjSlider("Mix red", "monoR", 0, 100)}
                {adjSlider("Mix green", "monoG", 0, 100)}
                {adjSlider("Mix blue", "monoB", 0, 100)}
              </div>
            </div>
          ) : null}

          {tab === "retouch" ? (
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div>
                <SectionTitle>Brush</SectionTitle>
                <div className="flex flex-wrap gap-1.5">
                  {BRUSH_INFO.map((b) => (
                    <ChipButton key={b.kind} active={brushKind === b.kind} onClick={() => setBrushKind(b.kind)}>
                      {b.label}
                    </ChipButton>
                  ))}
                </div>
                {brushInfo ? <p className="mt-2 text-sm text-slate-600">{brushInfo.hint}</p> : null}
              </div>

              <div className="space-y-2">
                <SliderRow label="Brush size" value={brushSize} min={5} max={500} display={`${brushSize}px`} onChange={setBrushSize} />
                <SliderRow label="Opacity" value={Math.round(brushOpacity * 100)} min={10} max={100} display={`${Math.round(brushOpacity * 100)}%`} onChange={(v) => setBrushOpacity(v / 100)} />
                {isLiquify(brushKind) ? (
                  <SliderRow label="Warp strength" value={Math.round(liquifyStrength * 100)} min={10} max={200} display={`${Math.round(liquifyStrength * 100)}%`} onChange={(v) => setLiquifyStrength(v / 100)} />
                ) : null}
              </div>

              {brushKind === "clone" ? (
                <div className="space-y-2 rounded-xl bg-amber-50 px-3 py-2.5">
                  <p className="text-sm text-amber-900">
                    Source point:{" "}
                    <strong>{cloneSource ? "set (amber circle)" : "not set yet"}</strong>
                  </p>
                  <GhostButton type="button" onClick={() => setPendingClone((v) => !v)} aria-pressed={pendingClone}>
                    {pendingClone ? "Now click the photo to set the source…" : "Set source point, then click photo"}
                  </GhostButton>
                  <p className="text-xs text-amber-800">Or hold Shift and click the photo. The source follows your stroke at a fixed offset.</p>
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === "transform" ? (
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Transform tools">
                <ChipButton active={transformSub === "crop"} onClick={() => setTransformSub("crop")}>Crop</ChipButton>
                <ChipButton active={transformSub === "rotate"} onClick={() => setTransformSub("rotate")}>Rotate / Flip</ChipButton>
                <ChipButton active={transformSub === "perspective"} onClick={() => setTransformSub("perspective")}>Perspective</ChipButton>
              </div>

              {transformSub === "crop" ? (
                <div className="space-y-3">
                  <p className="text-sm text-slate-600">Drag on the photo to draw the crop box, or pick a ratio.</p>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ["Full frame", null],
                        ["1:1", 1],
                        ["4:3", 4 / 3],
                        ["3:2", 3 / 2],
                        ["16:9", 16 / 9],
                        ["3:4", 3 / 4],
                      ] as Array<[string, number | null]>
                    ).map(([label, ratio]) => (
                      <ChipButton key={label} active={ratio === null ? cropRect.w === 1 && cropRect.h === 1 : false} onClick={() => setCropRatio(ratio)}>
                        {label}
                      </ChipButton>
                    ))}
                  </div>
                  <PrimaryButton type="button" onClick={applyCrop}>Apply crop</PrimaryButton>
                </div>
              ) : null}

              {transformSub === "rotate" ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    <GhostButton type="button" onClick={() => bakeRotate(-90, false, false)}>
                      <RotateCcw className="h-4 w-4" aria-hidden /> 90° left
                    </GhostButton>
                    <GhostButton type="button" onClick={() => bakeRotate(90, false, false)}>
                      <RotateCw className="h-4 w-4" aria-hidden /> 90° right
                    </GhostButton>
                    <GhostButton type="button" onClick={() => bakeRotate(0, true, false)}>
                      <FlipHorizontal className="h-4 w-4" aria-hidden /> Flip ↔
                    </GhostButton>
                    <GhostButton type="button" onClick={() => bakeRotate(0, false, true)}>
                      <FlipVertical className="h-4 w-4" aria-hidden /> Flip ↕
                    </GhostButton>
                  </div>
                  <SliderRow label="Fine rotate (straighten)" value={fineAngle} min={-45} max={45} step={0.5} display={`${fineAngle.toFixed(1)}°`} onChange={setFineAngle} />
                  <PrimaryButton type="button" onClick={() => bakeRotate(fineAngle, false, false)} disabled={fineAngle === 0}>
                    Apply rotation
                  </PrimaryButton>
                  <p className="text-xs text-slate-500">Rotations bake into the photo (Undo restores). Transparent corners appear outside the rotated frame — crop after rotating to remove them.</p>
                </div>
              ) : null}

              {transformSub === "perspective" ? (
                <div className="space-y-3">
                  <p className="text-sm text-slate-600">
                    Drag the four corners onto the subject's corners (e.g. a document's page edges), then Apply.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <PrimaryButton type="button" onClick={() => setPerspActive((v) => !v)} aria-pressed={perspActive}>
                      {perspActive ? "Hide warp handles" : "Show warp handles"}
                    </PrimaryButton>
                    <GhostButton type="button" onClick={() => setPerspPoints(defaultQuad())}>
                      Reset corners
                    </GhostButton>
                    <PrimaryButton type="button" onClick={applyPerspective} disabled={!perspActive}>
                      Apply perspective
                    </PrimaryButton>
                  </div>
                  <p className="text-xs text-slate-500">Areas outside the quad become transparent (export to JPG fills them white). Undo restores the pre-warp photo.</p>
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === "composite" ? (
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div>
                <SectionTitle>Add</SectionTitle>
                <div className="flex flex-wrap gap-2">
                  <GhostButton type="button" onClick={addTextOverlay}>
                    <Type className="h-4 w-4" aria-hidden /> Text
                  </GhostButton>
                  <GhostButton type="button" onClick={() => overlayFileRef.current?.click()}>
                    <ImagePlus className="h-4 w-4" aria-hidden /> Photo overlay
                  </GhostButton>
                  <input
                    ref={overlayFileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      void onOverlayPhotoChosen(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </div>
                <div className="mt-3">
                  <p className="mb-1.5 text-xs font-medium text-slate-600">Draw a shape (then drag on the photo)</p>
                  <div className="flex flex-wrap gap-1.5">
                    <ChipButton active={shapeCreate === "rect"} onClick={() => setShapeCreate(shapeCreate === "rect" ? null : "rect")}>Rectangle</ChipButton>
                    <ChipButton active={shapeCreate === "ellipse"} onClick={() => setShapeCreate(shapeCreate === "ellipse" ? null : "ellipse")}>Ellipse</ChipButton>
                    <ChipButton active={shapeCreate === "arrow"} onClick={() => setShapeCreate(shapeCreate === "arrow" ? null : "arrow")}>Arrow</ChipButton>
                  </div>
                  <div className="mt-2 flex items-center gap-3">
                    <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
                      Colour
                      <input type="color" value={shapeColor} onChange={(e) => setShapeColor(e.target.value)} className="h-8 w-10 cursor-pointer rounded border border-slate-300" aria-label="Shape and new-text colour" />
                    </label>
                    <span className="text-xs text-slate-500">New shapes use this colour.</span>
                  </div>
                  <div className="mt-2 max-w-52">
                    <SliderRow label="New shape line width" value={shapeWidth} min={1} max={40} display={`${shapeWidth}px`} onChange={setShapeWidth} />
                  </div>
                </div>
              </div>

              {selected ? (
                <div className="space-y-3 rounded-xl bg-slate-50 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-800">
                      {selected.kind === "text" ? "Text overlay" : selected.kind === "photo" ? "Photo overlay" : `${selected.shape} overlay`}
                    </span>
                    <GhostButton type="button" onClick={deleteSelected}>
                      <Trash2 className="h-4 w-4" aria-hidden /> Delete
                    </GhostButton>
                  </div>
                  {selected.kind === "text" ? (
                    <>
                      <Field label="Text">
                        <input
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:ring-2 focus:ring-teal-600/30 focus:outline-none"
                          value={selected.text}
                          onChange={(e) => updateSelected({ text: e.target.value } as Partial<Overlay>)}
                          aria-label="Overlay text"
                        />
                      </Field>
                      <SliderRow label="Font size" value={selected.fontSize} min={10} max={320} display={`${selected.fontSize}px`} onChange={(v) => updateSelected({ fontSize: v } as Partial<Overlay>)} onGestureStart={gestureStart} onGestureEnd={gestureEnd} />
                      <div className="flex items-center gap-3">
                        <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
                          Colour
                          <input type="color" value={selected.color} onChange={(e) => updateSelected({ color: e.target.value } as Partial<Overlay>)} className="h-8 w-10 cursor-pointer rounded border border-slate-300" aria-label="Text colour" />
                        </label>
                        <Checkbox label="Bold" checked={selected.bold} onChange={(v) => updateSelected({ bold: v } as Partial<Overlay>)} />
                      </div>
                    </>
                  ) : null}
                  {selected.kind === "photo" ? (
                    <>
                      <SliderRow label="Size" value={Math.round(selected.widthRel * 100)} min={10} max={95} display={`${Math.round(selected.widthRel * 100)}%`} onChange={(v) => updateSelected({ widthRel: v / 100 } as Partial<Overlay>)} onGestureStart={gestureStart} onGestureEnd={gestureEnd} />
                      <SliderRow label="Opacity" value={Math.round(selected.opacity * 100)} min={10} max={100} display={`${Math.round(selected.opacity * 100)}%`} onChange={(v) => updateSelected({ opacity: v / 100 } as Partial<Overlay>)} onGestureStart={gestureStart} onGestureEnd={gestureEnd} />
                      <Field label="Blend mode">
                        <Select value={selected.blend} onChange={(e) => updateSelected({ blend: e.target.value } as Partial<Overlay>)}>
                          <option value="normal">Normal</option>
                          <option value="multiply">Multiply (darkens)</option>
                          <option value="screen">Screen (lightens)</option>
                          <option value="overlay">Overlay</option>
                          <option value="soft-light">Soft light</option>
                        </Select>
                      </Field>
                    </>
                  ) : null}
                  {selected.kind === "shape" ? (
                    <>
                      <SliderRow label="Line width" value={selected.width} min={1} max={40} display={`${selected.width}px`} onChange={(v) => updateSelected({ width: v } as Partial<Overlay>)} onGestureStart={gestureStart} onGestureEnd={gestureEnd} />
                      <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
                        Colour
                        <input type="color" value={selected.color} onChange={(e) => updateSelected({ color: e.target.value } as Partial<Overlay>)} className="h-8 w-10 cursor-pointer rounded border border-slate-300" aria-label="Shape colour" />
                      </label>
                    </>
                  ) : null}
                  <p className="text-xs text-slate-500">Drag the selected item on the photo to move it.</p>
                </div>
              ) : (
                <p className="text-sm text-slate-500">Click an overlay on the photo to select and edit it.</p>
              )}
            </div>
          ) : null}

          {/* export */}
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <SectionTitle>Export</SectionTitle>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Format">
                <Select value={exportFormat} onChange={(e) => setExportFormat(e.target.value as ConvertFormat)}>
                  <option value="image/jpeg">JPG</option>
                  <option value="image/png">PNG</option>
                  <option value="image/webp">WebP</option>
                </Select>
              </Field>
              <Field label="Resize width">
                <Select value={exportWidth} onChange={(e) => setExportWidth(Number(e.target.value))}>
                  <option value={0}>Working size ({workInfo?.w}px)</option>
                  {workInfo && workInfo.w > 1920 ? <option value={1920}>1920px</option> : null}
                  {workInfo && workInfo.w > 1280 ? <option value={1280}>1280px</option> : null}
                  {workInfo && workInfo.w > 800 ? <option value={800}>800px</option> : null}
                </Select>
              </Field>
            </div>
            {exportFormat !== "image/png" ? (
              <SliderRow label="Quality" value={exportQuality} min={10} max={100} display={`${exportQuality}%`} onChange={setExportQuality} />
            ) : null}
            <PrimaryButton type="button" onClick={() => void exportImage()} disabled={busy} className="w-full">
              <Download className="h-4 w-4" aria-hidden /> {busy ? "Exporting…" : "Export edited photo"}
            </PrimaryButton>
          </div>
        </div>
      </div>

      <ErrorBox message={error} />
      <SuccessBox message={done} />
    </div>
  );
}

/** Load a drawable image (bitmap fast-path, <img> fallback) with dimensions. */
async function loadDrawable(file: File): Promise<{ source: CanvasImageSource; w: number; h: number; close: () => void }> {
  try {
    const bmp = await createImageBitmap(file);
    return { source: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return {
        source: img,
        w: img.naturalWidth,
        h: img.naturalHeight,
        close: () => URL.revokeObjectURL(url),
      };
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
  }
}
