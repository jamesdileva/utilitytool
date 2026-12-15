import { saveBlob } from "./download";
import { baseName, extOf } from "./files";

export type ConvertFormat = "image/jpeg" | "image/png" | "image/webp";
export const FORMAT_EXT: Record<ConvertFormat, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export interface ConvertOptions {
  format: ConvertFormat;
  quality: number; // 0..1 (ignored for PNG)
  /** Longest-edge cap in px; 0 = keep original size. Aspect ratio is preserved. */
  maxEdge: number;
}

export interface ConvertedImage {
  blob: Blob;
  url: string;
  name: string;
  width: number;
  height: number;
}

function canvasToBlob(canvas: HTMLCanvasElement, type: ConvertFormat, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Canvas could not encode that image."))),
      type,
      quality,
    );
  });
}

interface LoadedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

/**
 * Load a drawable image. Fast path is createImageBitmap, but some webviews reject
 * files that decode fine as <img> (observed in Edge) — so the fallback draws from
 * the decoded HTMLImageElement directly instead of allocating a second bitmap.
 */
async function loadImage(file: File): Promise<LoadedImage> {
  try {
    const bmp = await createImageBitmap(file);
    return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return {
        source: img,
        width: img.naturalWidth,
        height: img.naturalHeight,
        close: () => URL.revokeObjectURL(url),
      };
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
  }
}

/** Convert + optionally downscale an image entirely in-memory. JPEG gets a white background (no alpha). */
export async function convertImage(file: File, opts: ConvertOptions): Promise<ConvertedImage> {
  const loaded = await loadImage(file);
  const scale = opts.maxEdge > 0 && Math.max(loaded.width, loaded.height) > opts.maxEdge
    ? opts.maxEdge / Math.max(loaded.width, loaded.height)
    : 1;
  const width = Math.max(1, Math.round(loaded.width * scale));
  const height = Math.max(1, Math.round(loaded.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    loaded.close();
    throw new Error("Canvas is not available in this browser/webview.");
  }

  if (opts.format === "image/jpeg") {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(loaded.source, 0, 0, width, height);
  loaded.close();

  const blob = await canvasToBlob(canvas, opts.format, opts.quality);
  const ext = FORMAT_EXT[opts.format];
  return {
    blob,
    url: URL.createObjectURL(blob),
    name: `${baseName(file.name)}.${ext}`,
    width,
    height,
  };
}

/** Encode any image file as PNG bytes (for embedding in PDFs). */
export async function imageToPngBlob(file: File): Promise<Blob> {
  const loaded = await loadImage(file);
  const canvas = document.createElement("canvas");
  canvas.width = loaded.width;
  canvas.height = loaded.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    loaded.close();
    throw new Error("Canvas is not available in this browser/webview.");
  }
  ctx.drawImage(loaded.source, 0, 0);
  loaded.close();
  return canvasToBlob(canvas, "image/png", 1);
}

export function isSupportedImage(file: File): boolean {
  if (file.type.startsWith("image/")) return true;
  return ["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"].includes(extOf(file.name));
}

export async function downloadConverted(img: ConvertedImage): Promise<void> {
  await saveBlob(img.blob, img.name);
}
