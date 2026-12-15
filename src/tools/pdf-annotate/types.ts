/**
 * Annotation model for PDF Annotate & Sign.
 *
 * Coordinates: all positions/sizes are RELATIVE to the page (0..1), measured
 * from the page's TOP-LEFT corner (matching pdf.js viewport space). Font and
 * stroke sizes are in PDF points. `flatten.ts` converts to pdf-lib's
 * bottom-left origin at export — the single place that conversion happens.
 */

export interface RelPoint {
  x: number;
  y: number;
}

export type AnnotFont = "helvetica" | "times" | "courier";
export type AnnotFontStyle = "regular" | "bold" | "italic" | "boldItalic";

interface AnnBase {
  id: string;
  page: number; // 0-based page index
}

export interface TextAnn extends AnnBase {
  kind: "text";
  x: number; // top-left
  y: number;
  text: string;
  font: AnnotFont;
  style: AnnotFontStyle;
  fontSize: number; // points
  color: string; // hex
}

export interface NoteAnn extends AnnBase {
  kind: "note";
  x: number; // top-left of the note marker
  y: number;
  text: string;
  color: string;
}

export interface DrawAnn extends AnnBase {
  kind: "draw";
  points: RelPoint[];
  color: string;
  width: number; // points
  opacity: number; // 0..1
}

export interface ShapeAnn extends AnnBase {
  kind: "shape";
  shape: "rect" | "ellipse" | "arrow";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  width: number; // points
  opacity: number;
}

export interface HighlightAnn extends AnnBase {
  kind: "highlight";
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  opacity: number;
}

export interface SignatureAnn extends AnnBase {
  kind: "signature";
  x: number; // centre
  y: number;
  widthRel: number; // relative to page width
  aspect: number; // height / width of the source image
  src: string; // data URL (PNG)
  opacity: number;
}

export type Annotation = TextAnn | NoteAnn | DrawAnn | ShapeAnn | HighlightAnn | SignatureAnn;

export function cloneAnnotations(anns: Annotation[]): Annotation[] {
  return anns.map((a) => ({ ...a }) as Annotation);
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return { r: 0, g: 0, b: 0 };
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/** Approximate rendered width of a text annotation in page-relative units (for hit-testing). */
export function textWidthRel(ann: TextAnn, pageWpt: number): number {
  const longest = ann.text.split("\n").reduce((m, l) => Math.max(m, l.length), 0);
  return ((longest * ann.fontSize * 0.52) / pageWpt) || 0.05;
}
