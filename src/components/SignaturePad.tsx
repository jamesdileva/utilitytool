import { useRef, useState } from "react";
import { Eraser, PenLine } from "lucide-react";
import { GhostButton, PrimaryButton } from "./ui";

interface SignaturePadProps {
  onUse: (dataUrl: string, aspect: number) => void;
  onCancel: () => void;
}

/** Draw-a-signature pad: pointer strokes on a transparent canvas → PNG data URL. */
export function SignaturePad({ onUse, onCancel }: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const lastRef = useRef<{ x: number; y: number } | null>(null);
  const [hasInk, setHasInk] = useState(false);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const start = (e: React.PointerEvent<HTMLCanvasElement>) => {
    drawingRef.current = true;
    lastRef.current = pos(e);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const p = pos(e);
    ctx.strokeStyle = "#1e3a8a";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(lastRef.current.x, lastRef.current.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    lastRef.current = p;
    if (!hasInk) setHasInk(true);
  };

  const end = () => {
    drawingRef.current = false;
    lastRef.current = null;
  };

  const clear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasInk(false);
  };

  return (
    <div className="space-y-2 rounded-xl border border-teal-200 bg-teal-50/60 p-3">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-teal-900">
        <PenLine className="h-4 w-4" aria-hidden /> Draw your signature, then place it on the page
      </p>
      <canvas
        ref={canvasRef}
        width={560}
        height={180}
        className="w-full cursor-crosshair touch-none rounded-lg border border-slate-300 bg-white"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerLeave={end}
        aria-label="Signature drawing pad"
      />
      <div className="flex flex-wrap gap-2">
        <PrimaryButton type="button" disabled={!hasInk} onClick={() => canvasRef.current && onUse(canvasRef.current.toDataURL("image/png"), canvasRef.current.height / canvasRef.current.width)}>
          Use this signature
        </PrimaryButton>
        <GhostButton type="button" onClick={clear} disabled={!hasInk}>
          <Eraser className="h-4 w-4" aria-hidden /> Clear
        </GhostButton>
        <GhostButton type="button" onClick={onCancel}>
          Cancel
        </GhostButton>
      </div>
      <p className="text-xs text-teal-800/80">
        This places your drawn signature as an image in the PDF — a convenience copy for everyday forms, not a certified digital signature.
      </p>
    </div>
  );
}
