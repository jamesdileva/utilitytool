import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage } from "pdf-lib";
import { blobFromBytes } from "../../lib/files";
import { hexToRgb, type Annotation, type AnnotFont, type AnnotFontStyle } from "./types";

/**
 * Flatten annotations into a copy of the PDF with pdf-lib.
 *
 * Coordinate conversion (the one place it happens): annotations store
 * top-left-origin relative coords; pdf-lib draws from the BOTTOM-left.
 *   pdfX = relX * pageW
 *   pdfY(baseline/box-bottom) = pageH - relY_from_top * pageH  (adjusted per kind)
 */

const FONT_MAP: Record<AnnotFont, Record<AnnotFontStyle, StandardFonts>> = {
  helvetica: {
    regular: StandardFonts.Helvetica,
    bold: StandardFonts.HelveticaBold,
    italic: StandardFonts.HelveticaOblique,
    boldItalic: StandardFonts.HelveticaBoldOblique,
  },
  times: {
    regular: StandardFonts.TimesRoman,
    bold: StandardFonts.TimesRomanBold,
    italic: StandardFonts.TimesRomanItalic,
    boldItalic: StandardFonts.TimesRomanBoldItalic,
  },
  courier: {
    regular: StandardFonts.Courier,
    bold: StandardFonts.CourierBold,
    italic: StandardFonts.CourierOblique,
    boldItalic: StandardFonts.CourierBoldOblique,
  },
};

function dataUrlToBytes(src: string): Uint8Array {
  const comma = src.indexOf(",");
  const b64 = comma >= 0 ? src.slice(comma + 1) : src;
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function flattenAnnotations(sourceBytes: ArrayBuffer, annotations: Annotation[]): Promise<Blob> {
  const doc = await PDFDocument.load(sourceBytes.slice(0));
  const fontCache = new Map<string, PDFFont>();
  const imageCache = new Map<string, PDFImage>();

  const getFont = async (family: AnnotFont, style: AnnotFontStyle): Promise<PDFFont> => {
    const key = `${family}-${style}`;
    const hit = fontCache.get(key);
    if (hit) return hit;
    const embedded = await doc.embedFont(FONT_MAP[family][style]);
    fontCache.set(key, embedded);
    return embedded;
  };

  const getImage = async (src: string): Promise<PDFImage> => {
    const hit = imageCache.get(src);
    if (hit) return hit;
    const embedded = await doc.embedPng(dataUrlToBytes(src));
    imageCache.set(src, embedded);
    return embedded;
  };

  for (const ann of annotations) {
    const page = doc.getPage(ann.page);
    if (!page) continue;
    const { width: pw, height: ph } = page.getSize();
    const X = (rel: number) => rel * pw;
    const fromTop = (rel: number) => rel * ph; // distance from top edge, points
    const col = (hex: string) => {
      const { r, g, b } = hexToRgb(hex);
      return rgb(r / 255, g / 255, b / 255);
    };

    switch (ann.kind) {
      case "text": {
        if (!ann.text.trim()) break;
        const font = await getFont(ann.font, ann.style);
        const lineHeight = ann.fontSize * 1.25;
        let baseline = ph - fromTop(ann.y) - ann.fontSize;
        for (const line of ann.text.split("\n")) {
          page.drawText(line, { x: X(ann.x), y: baseline, size: ann.fontSize, font, color: col(ann.color) });
          baseline -= lineHeight;
        }
        break;
      }
      case "note": {
        const size = 22;
        const x = X(ann.x);
        const yBottom = ph - fromTop(ann.y) - size;
        page.drawRectangle({ x, y: yBottom, width: size, height: size, color: col(ann.color) });
        // Two inner lines suggest the note icon (Acrobat-style marker).
        const lineColor = rgb(0.35, 0.3, 0.1);
        page.drawLine({ start: { x: x + 5, y: yBottom + size - 8 }, end: { x: x + size - 5, y: yBottom + size - 8 }, thickness: 1.6, color: lineColor });
        page.drawLine({ start: { x: x + 5, y: yBottom + size - 14 }, end: { x: x + size - 8, y: yBottom + size - 14 }, thickness: 1.6, color: lineColor });
        break;
      }
      case "highlight": {
        page.drawRectangle({
          x: X(ann.x),
          y: ph - fromTop(ann.y + ann.h),
          width: ann.w * pw,
          height: ann.h * ph,
          color: col(ann.color),
          opacity: ann.opacity,
        });
        break;
      }
      case "draw": {
        const pts = ann.points.map((p) => ({ x: X(p.x), y: ph - fromTop(p.y) }));
        const color = col(ann.color);
        for (let i = 0; i < pts.length; i += 1) {
          page.drawCircle({ x: pts[i].x, y: pts[i].y, size: ann.width / 2, color, opacity: ann.opacity });
          if (i > 0) {
            page.drawLine({ start: pts[i - 1], end: pts[i], thickness: ann.width, color, opacity: ann.opacity });
          }
        }
        break;
      }
      case "shape": {
        const color = col(ann.color);
        const x1 = X(ann.x1);
        const x2 = X(ann.x2);
        const y1Top = fromTop(ann.y1);
        const y2Top = fromTop(ann.y2);
        if (ann.shape === "rect") {
          page.drawRectangle({
            x: Math.min(x1, x2),
            y: ph - Math.max(y1Top, y2Top),
            width: Math.abs(x2 - x1),
            height: Math.abs(y2Top - y1Top),
            borderColor: color,
            borderWidth: ann.width,
            opacity: ann.opacity,
          });
        } else if (ann.shape === "ellipse") {
          page.drawEllipse({
            x: (x1 + x2) / 2,
            y: ph - (y1Top + y2Top) / 2,
            xScale: Math.abs(x2 - x1) / 2,
            yScale: Math.abs(y2Top - y1Top) / 2,
            borderColor: color,
            borderWidth: ann.width,
            opacity: ann.opacity,
          });
        } else {
          const start = { x: x1, y: ph - y1Top };
          const end = { x: x2, y: ph - y2Top };
          page.drawLine({ start, end, thickness: ann.width, color, opacity: ann.opacity });
          const ang = Math.atan2(end.y - start.y, end.x - start.x);
          const head = Math.max(12, ann.width * 3.5);
          for (const s of [-1, 1]) {
            page.drawLine({
              start: end,
              end: { x: end.x - head * Math.cos(ang + (s * Math.PI) / 6), y: end.y - head * Math.sin(ang + (s * Math.PI) / 6) },
              thickness: ann.width,
              color,
              opacity: ann.opacity,
            });
          }
        }
        break;
      }
      case "signature": {
        const img = await getImage(ann.src);
        const wPt = ann.widthRel * pw;
        const hPt = wPt * (ann.aspect || img.height / img.width);
        page.drawImage(img, {
          x: X(ann.x) - wPt / 2,
          y: ph - fromTop(ann.y) - hPt / 2,
          width: wPt,
          height: hPt,
          opacity: ann.opacity,
        });
        break;
      }
    }
  }

  const bytes = await doc.save();
  return blobFromBytes(bytes, "application/pdf");
}
