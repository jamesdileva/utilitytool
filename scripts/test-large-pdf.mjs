/**
 * Large-PDF round-trip test through the real UI (split -> merge -> verify).
 *
 * Usage: node scripts/test-large-pdf.mjs <path-to-real-pdf>
 *   e.g. node scripts/test-large-pdf.mjs The-Hot-Zone-Richard-Preston-1.pdf
 *
 * Requires a production build (dist/). Uses system Edge via playwright-core.
 * Extracts pages 1-10 and 11-20 with Split & Extract, merges them back with
 * Merge & Reorder, then verifies page counts with pdf-lib. Outputs land in
 * test-results/ (git-ignored). The source PDF is never committed.
 */
import { chromium } from "playwright-core";
import { PDFDocument } from "pdf-lib";
import { spawn, execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "test-results");
const PORT = 4173;
const BASE = `http://localhost:${PORT}`;
const PDF_PATH = process.argv[2];

if (!PDF_PATH || !existsSync(PDF_PATH)) {
  console.error("Usage: node scripts/test-large-pdf.mjs <path-to-pdf>");
  process.exit(1);
}

const EDGE_CANDIDATES = [
  process.env.EDGE_PATH,
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
].filter(Boolean);
const edge = EDGE_CANDIDATES.find((p) => existsSync(p));
if (!edge) {
  console.error("System Edge not found. Set EDGE_PATH to msedge.exe.");
  process.exit(1);
}

async function pageCount(file) {
  const doc = await PDFDocument.load(readFileSync(file));
  return doc.getPageCount();
}

async function waitForServer(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Preview server did not start at ${url}`);
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const total = await pageCount(PDF_PATH);
  const sizeMiB = (statSync(PDF_PATH).size / (1024 * 1024)).toFixed(2);
  console.log(`Source: ${path.basename(PDF_PATH)} — ${total} pages, ${sizeMiB} MiB`);
  if (total < 20) throw new Error("PDF needs at least 20 pages for the 1-10 / 11-20 round-trip.");

  const preview = spawn(
    process.execPath,
    [path.join(ROOT, "node_modules", "vite", "bin", "vite.js"), "preview", "--port", String(PORT), "--strictPort"],
    { cwd: ROOT, stdio: "ignore" },
  );
  await waitForServer(BASE);

  const browser = await chromium.launch({ executablePath: edge, headless: true });
  const page = await (await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } })).newPage();
  page.setDefaultTimeout(60000);

  const downloadTo = async (locator, dest) => {
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), locator.click()]);
    await dl.saveAs(dest);
    return dest;
  };
  const tool = async (id, heading) => {
    await page.goto(`${BASE}/#/tool/${id}`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: heading }).waitFor();
    await page.waitForFunction(() => !document.body.innerText.includes("Loading "), null, { timeout: 15000 }).catch(() => {});
  };

  try {
    // 1) Split out pages 1-10 and 11-20.
    await tool("pdf-split", "Split & Extract PDFs");
    await page.locator('input[type="file"]').first().setInputFiles(path.resolve(PDF_PATH));
    await page.getByText(`${total} pages`, { exact: true }).waitFor();
    console.log(`  UI reported ${total} pages correctly`);

    await page.getByPlaceholder("1-3, 5").fill("1-10");
    const part1 = path.join(OUT, "large-test-part1.pdf");
    await downloadTo(page.getByRole("button", { name: /Split PDF/ }), part1);
    await page.getByText(/created 1 file/).waitFor();
    console.log(`  Extract 1-10 -> ${await pageCount(part1)} pages`);

    await page.getByPlaceholder("1-3, 5").fill("11-20");
    const part2 = path.join(OUT, "large-test-part2.pdf");
    await downloadTo(page.getByRole("button", { name: /Split PDF/ }), part2);
    await page.getByText(/created 1 file/).waitFor();
    console.log(`  Extract 11-20 -> ${await pageCount(part2)} pages`);

    // 2) Merge them back.
    await tool("pdf-merge", "Merge & Reorder PDFs");
    await page.locator('input[type="file"]').first().setInputFiles([part1, part2]);
    await page.getByText("large-test-part1.pdf").waitFor();
    await page.getByText("large-test-part2.pdf").waitFor();
    const merged = path.join(OUT, "large-test-merged.pdf");
    await downloadTo(page.getByRole("button", { name: /Merge PDFs/ }), merged);
    await page.getByText(/Merged 2 PDFs/).waitFor();
    const mergedPages = await pageCount(merged);
    console.log(`  Merged back -> ${mergedPages} pages (${(statSync(merged).size / 1024).toFixed(0)} KiB)`);
    if (mergedPages !== 20) throw new Error(`Expected 20 merged pages, got ${mergedPages}`);

    console.log(`\nPASS large-PDF round-trip: ${total}-page source, split 1-10 + 11-20, merged back to ${mergedPages} pages.`);
  } finally {
    await browser.close().catch(() => {});
    if (preview.pid) {
      await new Promise((resolve) => execFile("taskkill", ["/pid", String(preview.pid), "/T", "/F"], () => resolve()));
    }
  }
}

main().catch((err) => {
  console.error(`FAIL large-PDF test: ${err?.stack ?? err}`);
  process.exit(1);
});
