/**
 * Document Writer markdown engine.
 *
 * A deliberately small markdown subset (headings, paragraphs, lists, quotes,
 * rules, code fences, tables, links, bold/italic/code) parsed into a block AST.
 * The same AST drives the live preview, PDF export, DOCX export, and HTML
 * export so outputs cannot drift apart. All text is HTML-escaped before it
 * reaches the preview — there is no raw-HTML passthrough by design.
 */

export type Inline =
  | { t: "text"; text: string }
  | { t: "bold"; children: Inline[] }
  | { t: "italic"; children: Inline[] }
  | { t: "code"; text: string }
  | { t: "link"; url: string; children: Inline[] };

export type Block =
  | { kind: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; text: Inline[] }
  | { kind: "paragraph"; text: Inline[] }
  | { kind: "list"; ordered: boolean; items: Inline[][] }
  | { kind: "quote"; text: Inline[] }
  | { kind: "code"; text: string }
  | { kind: "hr" }
  | { kind: "table"; header: Inline[][]; rows: Inline[][][] };

export interface DocSettings {
  font: "serif" | "sans" | "mono";
  page: "a4" | "letter";
}

export const FONT_FAMILY_CSS: Record<DocSettings["font"], string> = {
  serif: "Georgia, 'Times New Roman', Times, serif",
  sans: "'Segoe UI', system-ui, -apple-system, Arial, sans-serif",
  mono: "'Cascadia Code', Consolas, 'Courier New', monospace",
};

function isAllowedUrl(url: string): boolean {
  return /^(https?:\/\/|mailto:)/i.test(url) && !/[\s"'`]/.test(url);
}

/** Parse inline markdown (bold/italic/code/links) into tokens. */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let buf = "";
  const flush = () => {
    if (buf) {
      out.push({ t: "text", text: buf });
      buf = "";
    }
  };
  let i = 0;
  while (i < text.length) {
    // ***bold italic***
    if (text.startsWith("***", i)) {
      const end = text.indexOf("***", i + 3);
      if (end > i + 3) {
        flush();
        out.push({ t: "bold", children: [{ t: "italic", children: parseInline(text.slice(i + 3, end)) }] });
        i = end + 3;
        continue;
      }
    }
    // **bold**
    if (text.startsWith("**", i)) {
      const end = text.indexOf("**", i + 2);
      if (end > i + 2) {
        flush();
        out.push({ t: "bold", children: parseInline(text.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }
    // *italic*
    if (text[i] === "*" && text[i + 1] !== "*") {
      const end = text.indexOf("*", i + 1);
      if (end > i + 1) {
        flush();
        out.push({ t: "italic", children: parseInline(text.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    // `code`
    if (text[i] === "`") {
      const end = text.indexOf("`", i + 1);
      if (end > i + 1) {
        flush();
        out.push({ t: "code", text: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    // [label](url)
    if (text[i] === "[") {
      const m = text.slice(i).match(/^\[([^\]]+)\]\(([^)\s]+)\)/);
      if (m && isAllowedUrl(m[2])) {
        flush();
        out.push({ t: "link", url: m[2], children: parseInline(m[1]) });
        i += m[0].length;
        continue;
      }
    }
    buf += text[i];
    i += 1;
  }
  flush();
  return out;
}

function splitTableRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  return s.split("|").map((c) => c.trim());
}

function isTableSeparator(line: string): boolean {
  const s = line.trim();
  return s.includes("-") && /^\|?[\s:|-]+\|?$/.test(s) && !/[^-\s:|]/.test(s);
}

/** Parse markdown source into blocks. */
export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let para: string[] = [];
  let listOrdered: boolean | null = null;
  let listItems: Inline[][] = [];

  const flushPara = () => {
    if (para.length === 0) return;
    blocks.push({ kind: "paragraph", text: parseInline(para.map((l) => l.trim()).join(" ")) });
    para = [];
  };
  const flushList = () => {
    if (listOrdered === null || listItems.length === 0) return;
    blocks.push({ kind: "list", ordered: listOrdered, items: listItems });
    listItems = [];
    listOrdered = null;
  };
  const flushAll = () => {
    flushPara();
    flushList();
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Code fence
    if (trimmed.startsWith("```")) {
      flushAll();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1; // closing fence (or EOF)
      blocks.push({ kind: "code", text: codeLines.join("\n") });
      continue;
    }

    // Blank line separates blocks
    if (trimmed === "") {
      flushAll();
      i += 1;
      continue;
    }

    // Table: header row followed by separator row
    if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      flushAll();
      const header = splitTableRow(line).map(parseInline);
      i += 2;
      const rows: Inline[][][] = [];
      while (i < lines.length && lines[i].trim() !== "" && lines[i].includes("|")) {
        rows.push(splitTableRow(lines[i]).map(parseInline));
        i += 1;
      }
      blocks.push({ kind: "table", header, rows });
      continue;
    }

    // Heading
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flushAll();
      blocks.push({
        kind: "heading",
        level: Math.min(6, heading[1].length) as 1 | 2 | 3 | 4 | 5 | 6,
        text: parseInline(heading[2].trim()),
      });
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^(\s*-{3,}|\s*\*{3,}|\s*_{3,})\s*$/.test(line)) {
      flushAll();
      blocks.push({ kind: "hr" });
      i += 1;
      continue;
    }

    // Blockquote (consecutive > lines form one block)
    if (/^\s*>/.test(line)) {
      flushAll();
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ""));
        i += 1;
      }
      blocks.push({ kind: "quote", text: parseInline(quoteLines.map((l) => l.trim()).join(" ")) });
      continue;
    }

    // Lists
    const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (bullet || numbered) {
      flushPara();
      const ordered = Boolean(numbered);
      if (listOrdered !== null && listOrdered !== ordered) flushList();
      listOrdered = ordered;
      listItems.push(parseInline((bullet ?? numbered)![1].trim()));
      i += 1;
      continue;
    }

    // Paragraph line
    flushList();
    para.push(line);
    i += 1;
  }
  flushAll();
  return blocks;
}

/* ------------------------------- HTML output ------------------------------- */

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function inlineToHtml(tokens: Inline[]): string {
  return tokens
    .map((tok) => {
      switch (tok.t) {
        case "text":
          return escapeHtml(tok.text);
        case "bold":
          return `<strong>${inlineToHtml(tok.children)}</strong>`;
        case "italic":
          return `<em>${inlineToHtml(tok.children)}</em>`;
        case "code":
          return `<code style="background:#f1f5f9;padding:1px 4px;border-radius:4px;font-family:Consolas,'Courier New',monospace;font-size:0.9em">${escapeHtml(tok.text)}</code>`;
        case "link":
          return `<a href="${escapeHtml(tok.url)}" style="color:#0f766e;text-decoration:underline">${inlineToHtml(tok.children)}</a>`;
      }
    })
    .join("");
}

export function inlineToPlainText(tokens: Inline[]): string {
  return tokens
    .map((tok) => {
      switch (tok.t) {
        case "text":
        case "code":
          return tok.text;
        case "bold":
        case "italic":
        case "link":
          return inlineToPlainText(tok.children);
      }
    })
    .join("");
}

const HEADING_SIZES = [26, 21, 17, 15, 13, 12];

export function blocksToHtml(blocks: Block[], settings: DocSettings): string {
  const parts = blocks.map((b) => {
    switch (b.kind) {
      case "heading": {
        const size = HEADING_SIZES[b.level - 1];
        const top = b.level === 1 ? 4 : 14;
        return `<h${b.level} style="font-size:${size}px;line-height:1.25;margin:${top}px 0 8px;font-weight:700">${inlineToHtml(b.text)}</h${b.level}>`;
      }
      case "paragraph":
        return `<p style="margin:0 0 10px;line-height:1.55">${inlineToHtml(b.text)}</p>`;
      case "list": {
        const tag = b.ordered ? "ol" : "ul";
        const items = b.items
          .map((item) => `<li style="margin:3px 0;line-height:1.5">${inlineToHtml(item)}</li>`)
          .join("");
        return `<${tag} style="margin:0 0 12px;padding-left:24px">${items}</${tag}>`;
      }
      case "quote":
        return `<blockquote style="margin:0 0 12px;padding:2px 0 2px 14px;border-left:3px solid #0f766e;color:#334155;line-height:1.55">${inlineToHtml(b.text)}</blockquote>`;
      case "hr":
        return `<hr style="border:none;border-top:1px solid #cbd5e1;margin:14px 0"/>`;
      case "code":
        return `<pre style="background:#f1f5f9;padding:10px 12px;border-radius:8px;overflow-x:auto;font-family:Consolas,'Courier New',monospace;font-size:12.5px;line-height:1.5;margin:0 0 12px;white-space:pre-wrap">${escapeHtml(b.text)}</pre>`;
      case "table": {
        const cell = (c: Inline[], head: boolean) =>
          `<td style="border:1px solid #cbd5e1;padding:6px 8px;${head ? "background:#f8fafc;font-weight:700;" : ""}">${inlineToHtml(c)}</td>`;
        const headRow = `<tr>${b.header.map((c) => cell(c, true)).join("")}</tr>`;
        const bodyRows = b.rows.map((r) => `<tr>${r.map((c) => cell(c, false)).join("")}</tr>`).join("");
        return `<table style="border-collapse:collapse;width:100%;margin:0 0 12px;font-size:13.5px">${headRow}${bodyRows}</table>`;
      }
    }
  });
  return `<div style="font-family:${FONT_FAMILY_CSS[settings.font]};font-size:15px;color:#111827">${parts.join("\n")}</div>`;
}

/** Standalone HTML file (inline CSS only — opens offline anywhere). */
export function buildHtmlDocument(blocks: Block[], title: string, settings: DocSettings): string {
  const inner = blocksToHtml(blocks, settings);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title || "Untitled")}</title>
<style>body{margin:0;background:#e2e8f0}#page{background:#fff;max-width:760px;margin:32px auto;padding:64px 72px;box-shadow:0 4px 24px rgba(15,23,42,.12);min-height:900px}@media print{body{background:#fff}#page{box-shadow:none;margin:0;max-width:none}}</style>
</head>
<body><main id="page">${inner}</main></body>
</html>`;
}
