import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import type { Block, DocSettings, Inline } from "./markdown";

/**
 * DOCX export via the `docx` library — the markdown block AST maps onto real
 * Word styles (headings, lists with numbering definitions, tables, shaded
 * code), so the file opens natively in Word/LibreOffice/Google Docs.
 */

const DOC_FONT: Record<DocSettings["font"], string> = {
  serif: "Times New Roman",
  sans: "Calibri",
  mono: "Consolas",
};

const PAGE_DXA = {
  a4: { width: 11906, height: 16838 },
  letter: { width: 12240, height: 15840 },
};

interface RunOpts {
  bold?: boolean;
  italics?: boolean;
  size?: number; // half-points
}

function runsFromInline(tokens: Inline[], docFont: string, opts: RunOpts = {}): Array<TextRun | ExternalHyperlink> {
  const size = opts.size ?? 22;
  const out: Array<TextRun | ExternalHyperlink> = [];
  for (const tok of tokens) {
    switch (tok.t) {
      case "text":
        out.push(new TextRun({ text: tok.text, font: docFont, size, bold: opts.bold, italics: opts.italics }));
        break;
      case "code":
        out.push(
          new TextRun({ text: tok.text, font: "Consolas", size: Math.max(16, size - 2), bold: opts.bold, italics: opts.italics }),
        );
        break;
      case "bold":
        out.push(...runsFromInline(tok.children, docFont, { ...opts, bold: true }));
        break;
      case "italic":
        out.push(...runsFromInline(tok.children, docFont, { ...opts, italics: true }));
        break;
      case "link":
        out.push(
          new ExternalHyperlink({
            children: runsFromInline(tok.children, docFont, opts) as TextRun[],
            link: tok.url,
          }),
        );
        break;
    }
  }
  return out;
}

export async function exportDocx(blocks: Block[], title: string, settings: DocSettings): Promise<Blob> {
  const font = DOC_FONT[settings.font];
  const children: Array<Paragraph | Table> = [];

  for (const block of blocks) {
    switch (block.kind) {
      case "heading": {
        const level =
          block.level === 1
            ? HeadingLevel.HEADING_1
            : block.level === 2
              ? HeadingLevel.HEADING_2
              : HeadingLevel.HEADING_3;
        children.push(
          new Paragraph({
            heading: level,
            spacing: { before: block.level === 1 ? 120 : 240, after: 120 },
            children: runsFromInline(block.text, font, { bold: true, size: block.level === 1 ? 36 : block.level === 2 ? 30 : 26 }),
          }),
        );
        break;
      }
      case "paragraph":
        children.push(new Paragraph({ spacing: { after: 160 }, children: runsFromInline(block.text, font) }));
        break;
      case "list":
        for (const item of block.items) {
          children.push(
            new Paragraph({
              spacing: { after: 60 },
              ...(block.ordered
                ? { numbering: { reference: "docwriter-numbers", level: 0 } }
                : { bullet: { level: 0 } }),
              children: runsFromInline(item, font),
            }),
          );
        }
        children.push(new Paragraph({ spacing: { after: 80 }, children: [] }));
        break;
      case "quote":
        children.push(
          new Paragraph({
            spacing: { after: 160 },
            indent: { left: 360 },
            border: { left: { style: BorderStyle.SINGLE, size: 12, color: "0F766E", space: 8 } },
            children: runsFromInline(block.text, font, { italics: true }),
          }),
        );
        break;
      case "hr":
        children.push(
          new Paragraph({
            spacing: { before: 120, after: 120 },
            border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "CBD5E1", space: 1 } },
            children: [],
          }),
        );
        break;
      case "code":
        for (const line of block.text.split("\n")) {
          children.push(
            new Paragraph({
              spacing: { after: 0 },
              shading: { type: ShadingType.CLEAR, fill: "F1F5F9" },
              children: [new TextRun({ text: line || " ", font: "Consolas", size: 20 })],
            }),
          );
        }
        children.push(new Paragraph({ spacing: { after: 120 }, children: [] }));
        break;
      case "table": {
        const border = { style: BorderStyle.SINGLE, size: 4, color: "CBD5E1", space: 0 };
        const makeRow = (cells: Inline[][], header: boolean) =>
          new TableRow({
            tableHeader: header,
            children: cells.map(
              (cell) =>
                new TableCell({
                  children: [
                    new Paragraph({
                      children: runsFromInline(cell, font, { bold: header, size: 21 }),
                    }),
                  ],
                }),
            ),
          });
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border },
            rows: [makeRow(block.header, true), ...block.rows.map((r) => makeRow(r, false))],
          }),
        );
        children.push(new Paragraph({ spacing: { after: 120 }, children: [] }));
        break;
      }
    }
  }

  const page = PAGE_DXA[settings.page];
  const doc = new Document({
    title: title || "Untitled",
    creator: "Utility Hub — Document Writer",
    numbering: {
      config: [
        {
          reference: "docwriter-numbers",
          levels: [
            {
              level: 0,
              format: LevelFormat.DECIMAL,
              text: "%1.",
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 720, hanging: 360 } } },
            },
          ],
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: page,
            margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 },
          },
        },
        children,
      },
    ],
  });

  return Packer.toBlob(doc);
}
