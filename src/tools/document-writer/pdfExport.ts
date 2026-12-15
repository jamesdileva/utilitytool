import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { blobFromBytes } from "../../lib/files";
import { inlineToPlainText, type Block, type DocSettings, type Inline } from "./markdown";

/**
 * PDF layout engine: renders the markdown block AST onto A4/Letter pages with
 * proper wrapping and pagination. Tables render as wrapped text rows in v1
 * (DOCX/HTML get real tables) — stated honestly in the tool guide.
 */

type SegFont = "regular" | "bold" | "italic" | "boldItalic" | "code" | "codeBold" | "codeItalic" | "codeBoldItalic";

interface Seg {
  text: string;
  font: SegFont;
  underline: boolean;
}

type FontSet = Record<SegFont, PDFFont>;

const FONT_NAMES: Record<DocSettings["font"], Record<"regular" | "bold" | "italic" | "boldItalic", StandardFonts>> = {
  serif: {
    regular: StandardFonts.TimesRoman,
    bold: StandardFonts.TimesRomanBold,
    italic: StandardFonts.TimesRomanItalic,
    boldItalic: StandardFonts.TimesRomanBoldItalic,
  },
  sans: {
    regular: StandardFonts.Helvetica,
    bold: StandardFonts.HelveticaBold,
    italic: StandardFonts.HelveticaOblique,
    boldItalic: StandardFonts.HelveticaBoldOblique,
  },
  mono: {
    regular: StandardFonts.Courier,
    bold: StandardFonts.CourierBold,
    italic: StandardFonts.CourierOblique,
    boldItalic: StandardFonts.CourierBoldOblique,
  },
};

function segFont(bold: boolean, italic: boolean, code: boolean): SegFont {
  if (code) return bold && italic ? "codeBoldItalic" : bold ? "codeBold" : italic ? "codeItalic" : "code";
  return bold && italic ? "boldItalic" : bold ? "bold" : italic ? "italic" : "regular";
}

function flatten(tokens: Inline[], bold = false, italic = false, underline = false): Seg[] {
  const out: Seg[] = [];
  for (const tok of tokens) {
    switch (tok.t) {
      case "text":
        out.push({ text: tok.text, font: segFont(bold, italic, false), underline });
        break;
      case "code":
        out.push({ text: tok.text, font: segFont(bold, italic, true), underline });
        break;
      case "bold":
        out.push(...flatten(tok.children, true, italic, underline));
        break;
      case "italic":
        out.push(...flatten(tok.children, bold, true, underline));
        break;
      case "link":
        out.push(...flatten(tok.children, bold, italic, true));
        break;
    }
  }
  return out;
}

function remapFont(seg: Seg, mode: "bold" | "italic"): Seg {
  const map: Record<SegFont, SegFont> = {
    regular: mode === "bold" ? "bold" : "italic",
    bold: "bold",
    italic: "boldItalic",
    boldItalic: "boldItalic",
    code: mode === "bold" ? "codeBold" : "codeItalic",
    codeBold: "codeBold",
    codeItalic: "codeBoldItalic",
    codeBoldItalic: "codeBoldItalic",
  };
  return { ...seg, font: map[seg.font] };
}

interface Frag {
  text: string;
  font: PDFFont;
  size: number;
  underline: boolean;
  width: number;
}

interface ResolvedSeg {
  text: string;
  font: PDFFont;
  underline: boolean;
}

function resolve(segs: Seg[], fonts: FontSet): ResolvedSeg[] {
  return segs.map((s) => ({ text: s.text, font: fonts[s.font], underline: s.underline }));
}

/** Greedy word-wrap into lines of fragments. Overlong words are char-split. */
function layoutLines(segs: ResolvedSeg[], size: number, maxWidth: number): Frag[][] {
  interface Atom {
    text: string;
    font: PDFFont;
    underline: boolean;
    width: number;
    isSpace: boolean;
  }
  const atoms: Atom[] = [];
  for (const seg of segs) {
    const pieces = seg.text.split(/(\s+)/).filter((p) => p !== "");
    for (const piece of pieces) {
      if (/^\s+$/.test(piece)) {
        atoms.push({ text: " ", font: seg.font, underline: seg.underline, width: seg.font.widthOfTextAtSize(" ", size), isSpace: true });
      } else if (piece !== "") {
        atoms.push({ text: piece, font: seg.font, underline: seg.underline, width: seg.font.widthOfTextAtSize(piece, size), isSpace: false });
      }
    }
  }

  const lines: Frag[][] = [];
  let line: Frag[] = [];
  let lineWidth = 0;
  let pendingSpace: Atom | null = null;

  const flushLine = () => {
    lines.push(line);
    line = [];
    lineWidth = 0;
    pendingSpace = null;
  };

  const splitWord = (atom: Atom): string[] => {
    const chunks: string[] = [];
    let current = "";
    for (const ch of atom.text) {
      const trial = current + ch;
      if (current !== "" && atom.font.widthOfTextAtSize(trial, size) > maxWidth) {
        chunks.push(current);
        current = ch;
      } else {
        current = trial;
      }
    }
    if (current) chunks.push(current);
    return chunks;
  };

  for (const atom of atoms) {
    if (atom.isSpace) {
      if (line.length > 0) pendingSpace = atom;
      continue;
    }
    const spaceW = pendingSpace && line.length > 0 ? pendingSpace.width : 0;
    if (atom.width > maxWidth) {
      if (line.length > 0) flushLine();
      const chunks = splitWord(atom);
      chunks.forEach((chunk, idx) => {
        const frag: Frag = { text: chunk, font: atom.font, size, underline: atom.underline, width: atom.font.widthOfTextAtSize(chunk, size) };
        if (idx === chunks.length - 1) {
          line = [frag];
          lineWidth = frag.width;
        } else {
          lines.push([frag]);
        }
      });
      pendingSpace = null;
      continue;
    }
    if (line.length > 0 && lineWidth + spaceW + atom.width > maxWidth) {
      flushLine();
      line = [{ text: atom.text, font: atom.font, size, underline: atom.underline, width: atom.width }];
      lineWidth = atom.width;
    } else {
      if (pendingSpace && line.length > 0) {
        line.push({ text: " ", font: pendingSpace.font, size, underline: pendingSpace.underline, width: pendingSpace.width });
        lineWidth += pendingSpace.width;
      }
      line.push({ text: atom.text, font: atom.font, size, underline: atom.underline, width: atom.width });
      lineWidth += atom.width;
    }
    pendingSpace = null;
  }
  if (line.length > 0) lines.push(line);
  return lines;
}

const PAGE_SIZES = {
  a4: { w: 595.28, h: 841.89 },
  letter: { w: 612, h: 792 },
};

export async function exportPdf(blocks: Block[], title: string, settings: DocSettings): Promise<Blob> {
  const doc = await PDFDocument.create();
  doc.setTitle(title || "Untitled");
  doc.setAuthor("Utility Hub — Document Writer");
  doc.setCreator("Utility Hub");

  const names = FONT_NAMES[settings.font];
  const regular = await doc.embedFont(names.regular);
  const boldF = await doc.embedFont(names.bold);
  const italicF = await doc.embedFont(names.italic);
  const boldItalicF = await doc.embedFont(names.boldItalic);
  const mono = await doc.embedFont(StandardFonts.Courier);
  const monoBold = await doc.embedFont(StandardFonts.CourierBold);
  const monoItalic = await doc.embedFont(StandardFonts.CourierOblique);
  const monoBoldItalic = await doc.embedFont(StandardFonts.CourierBoldOblique);
  const fonts: FontSet = {
    regular,
    bold: boldF,
    italic: italicF,
    boldItalic: boldItalicF,
    code: mono,
    codeBold: monoBold,
    codeItalic: monoItalic,
    codeBoldItalic: monoBoldItalic,
  };

  const { w: pageW, h: pageH } = PAGE_SIZES[settings.page];
  const marginX = 56;
  const marginTop = 64;
  const marginBottom = 56;
  const contentW = pageW - marginX * 2;
  const topY = pageH - marginTop;

  let page = doc.addPage([pageW, pageH]);
  let y = topY; // top boundary of the next text line box

  const newPage = () => {
    page = doc.addPage([pageW, pageH]);
    y = topY;
  };

  interface DrawOpts {
    size: number;
    lineHeight: number;
    spaceBefore?: number;
    spaceAfter?: number;
    indent?: number;
    quoteBar?: boolean;
    onFirstLine?: (x: number, baselineY: number) => void;
  }

  const drawLines = (lines: Frag[][], opts: DrawOpts) => {
    const { size, lineHeight, indent = 0, quoteBar = false } = opts;
    let first = true;
    if (opts.spaceBefore && y < topY - 1) y -= opts.spaceBefore;
    for (const line of lines) {
      const baseline = y - size;
      if (baseline < marginBottom) {
        newPage();
      }
      const lineBaseline = y - size;
      let x = marginX + indent;
      if (quoteBar) {
        page.drawRectangle({
          x: marginX + indent - 12,
          y: y - lineHeight + 2,
          width: 2.5,
          height: lineHeight - 2,
          color: rgb(0.059, 0.463, 0.431),
        });
      }
      for (const frag of line) {
        page.drawText(frag.text, { x, y: lineBaseline, size: frag.size, font: frag.font, color: rgb(0.067, 0.094, 0.153) });
        if (frag.underline) {
          page.drawRectangle({ x, y: lineBaseline - 1.5, width: frag.width, height: 0.9, color: rgb(0.059, 0.463, 0.431) });
        }
        x += frag.width;
      }
      if (first && opts.onFirstLine) opts.onFirstLine(marginX + indent, lineBaseline);
      first = false;
      y -= lineHeight;
    }
    y -= opts.spaceAfter ?? 0;
  };

  const drawSegments = (segs: Seg[], opts: DrawOpts & { maxWidth?: number }) => {
    const lines = layoutLines(resolve(segs, fonts), opts.size, opts.maxWidth ?? contentW - (opts.indent ?? 0));
    drawLines(lines, opts);
  };

  const drawCodeBlock = (text: string) => {
    const size = 9.5;
    const lineHeight = 14;
    const font = fonts.code;
    const rectFill = rgb(0.945, 0.965, 0.984);
    y -= 4;
    for (const rawLine of text.split("\n")) {
      // Wrap long code lines by characters, preserving leading spaces.
      const chunks: string[] = [];
      let current = "";
      for (const ch of rawLine) {
        const trial = current + ch;
        if (current.trim() !== "" && font.widthOfTextAtSize(trial, size) > contentW - 16) {
          chunks.push(current);
          current = ch;
        } else {
          current = trial;
        }
      }
      chunks.push(current);
      for (const chunk of chunks) {
        if (y - lineHeight < marginBottom) newPage();
        page.drawRectangle({ x: marginX, y: y - lineHeight + 3, width: contentW, height: lineHeight, color: rectFill });
        page.drawText(chunk === "" ? " " : chunk, { x: marginX + 8, y: y - size - 2, size, font, color: rgb(0.067, 0.094, 0.153) });
        y -= lineHeight;
      }
    }
    y -= 10;
  };

  const drawTableRow = (cells: Inline[][], header: boolean) => {
    const text = cells.map((c) => inlineToPlainText(c)).join("  |  ");
    const segs: Seg[] = [{ text, font: header ? "bold" : "regular", underline: false }];
    drawSegments(segs, { size: 9.5, lineHeight: 14, spaceAfter: 3 });
    if (header) {
      if (y < marginBottom + 8) newPage();
      page.drawRectangle({ x: marginX, y: y + 5, width: contentW, height: 1, color: rgb(0.796, 0.835, 0.882) });
    }
  };

  const HEADING_STYLES: Record<number, { size: number; before: number; after: number }> = {
    1: { size: 24, before: 6, after: 10 },
    2: { size: 19, before: 14, after: 8 },
    3: { size: 15.5, before: 12, after: 7 },
    4: { size: 13, before: 10, after: 6 },
    5: { size: 12.5, before: 10, after: 6 },
    6: { size: 12, before: 10, after: 6 },
  };

  for (const block of blocks) {
    switch (block.kind) {
      case "heading": {
        const st = HEADING_STYLES[block.level];
        drawSegments(flatten(block.text).map((s) => remapFont(s, "bold")), {
          size: st.size,
          lineHeight: st.size * 1.25,
          spaceBefore: st.before,
          spaceAfter: st.after,
        });
        break;
      }
      case "paragraph":
        drawSegments(flatten(block.text), { size: 11, lineHeight: 16, spaceAfter: 9 });
        break;
      case "list": {
        block.items.forEach((item, idx) => {
          const marker = block.ordered ? `${idx + 1}.` : "•";
          const markerW = fonts.regular.widthOfTextAtSize(marker, 11);
          drawSegments(flatten(item), {
            size: 11,
            lineHeight: 16,
            indent: 20,
            spaceAfter: idx === block.items.length - 1 ? 9 : 3,
            onFirstLine: (x, baselineY) => {
              page.drawText(marker, { x: x - 20 + Math.max(0, 20 - markerW - 6), y: baselineY, size: 11, font: fonts.regular, color: rgb(0.067, 0.094, 0.153) });
            },
          });
        });
        break;
      }
      case "quote":
        drawSegments(flatten(block.text).map((s) => remapFont(s, "italic")), {
          size: 11,
          lineHeight: 16,
          indent: 18,
          spaceAfter: 10,
          quoteBar: true,
        });
        break;
      case "hr":
        if (y - 16 < marginBottom) newPage();
        y -= 7;
        page.drawRectangle({ x: marginX, y, width: contentW, height: 1, color: rgb(0.796, 0.835, 0.882) });
        y -= 11;
        break;
      case "code":
        drawCodeBlock(block.text);
        break;
      case "table":
        drawTableRow(block.header, true);
        for (const row of block.rows) drawTableRow(row, false);
        break;
    }
  }

  const bytes = await doc.save();
  return blobFromBytes(bytes, "application/pdf");
}
