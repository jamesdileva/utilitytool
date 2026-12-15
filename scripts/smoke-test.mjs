/**
 * Automated smoke test for Utility Hub (web build).
 *
 * Runs the production build (`vite preview`) in system Edge via playwright-core
 * (no bundled browser download) and exercises every tool end-to-end:
 * landing/search, PDF merge/split, images->PDF, compress/convert downloads,
 * QR preview+download, JSON format/validate, text transforms (incl. dedupe),
 * password generation, and a known-answer SHA-256 check.
 *
 * Usage: npm run build && node scripts/smoke-test.mjs   (or: npm run test:smoke)
 * Screenshots land in test-results/ (git-ignored). Exit code 1 on any failure.
 */
import { chromium } from "playwright-core";
import { PDFDocument } from "pdf-lib";
import { spawn, execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "test-results");
const FIX = path.join(OUT, "fixtures");
const PORT = 4173;
const BASE = `http://localhost:${PORT}`;

// 1x1 transparent PNG
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=",
  "base64",
);

const EDGE_CANDIDATES = [
  process.env.EDGE_PATH,
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
].filter(Boolean);

function findEdge() {
  const hit = EDGE_CANDIDATES.find((p) => existsSync(p));
  if (!hit) throw new Error("System Edge not found. Set EDGE_PATH to msedge.exe.");
  return hit;
}

async function makePdf(pages) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) doc.addPage([320, 200]);
  return Buffer.from(await doc.save());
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

const ONLY = process.argv[2] ?? "";
const results = [];
async function check(name, fn) {
  if (ONLY && !name.toLowerCase().includes(ONLY.toLowerCase())) return;
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  PASS  ${name}`);
  } catch (err) {
    const detail = String(err?.message ?? err).replace(/\s+/g, " ").slice(0, 600);
    results.push({ name, ok: false, error: detail });
    console.log(`  FAIL  ${name}\n        ${detail}`);
  }
}

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

async function main() {
  mkdirSync(FIX, { recursive: true });
  const pdfA = path.join(FIX, "a.pdf");
  const pdfB = path.join(FIX, "b.pdf");
  const pdfSplit = path.join(FIX, "split.pdf");
  const png = path.join(FIX, "px.png");
  writeFileSync(pdfA, await makePdf(2));
  writeFileSync(pdfB, await makePdf(1));
  writeFileSync(pdfSplit, await makePdf(3));
  writeFileSync(png, PNG_1PX);

  // 2-second stereo 440 Hz tone WAV fixture (PCM16) for the audio trimmer.
  const tonePath = path.join(FIX, "tone.wav");
  {
    const rate = 44100;
    const frames = rate * 2;
    const buf = Buffer.alloc(44 + frames * 4);
    buf.write("RIFF", 0);
    buf.writeUInt32LE(36 + frames * 4, 4);
    buf.write("WAVEfmt ", 8);
    buf.writeUInt32LE(16, 16);
    buf.writeUInt16LE(1, 20);
    buf.writeUInt16LE(2, 22);
    buf.writeUInt32LE(rate, 24);
    buf.writeUInt32LE(rate * 4, 28);
    buf.writeUInt16LE(4, 32);
    buf.writeUInt16LE(16, 34);
    buf.write("data", 36);
    buf.writeUInt32LE(frames * 4, 40);
    for (let i = 0; i < frames; i += 1) {
      const v = Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 0.5 * 32767);
      buf.writeInt16LE(v, 44 + i * 4);
      buf.writeInt16LE(v, 44 + i * 4 + 2);
    }
    writeFileSync(tonePath, buf);
  }

  // Launch Vite's bin directly with Node: cross-platform, no shell (avoids DEP0190 noise).
  const preview = spawn(
    process.execPath,
    [path.join(ROOT, "node_modules", "vite", "bin", "vite.js"), "preview", "--port", String(PORT), "--strictPort"],
    { cwd: ROOT, stdio: "ignore" },
  );
  await waitForServer(BASE);

  const browser = await chromium.launch({ executablePath: findEdge(), headless: true });
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);

  const shot = async (id) => page.screenshot({ path: path.join(OUT, `smoke-${id}.png`) });
  const tool = async (id, heading) => {
    await page.goto(`${BASE}/#/tool/${id}`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: heading }).waitFor();
    // The heading is static shell chrome; wait out the Suspense fallback so the
    // lazy tool chunk is actually mounted before interacting.
    await page.waitForFunction(() => !document.body.innerText.includes("Loading "), null, { timeout: 15000 }).catch(() => {});
  };
  const upload = async (files) => {
    await page.locator('input[type="file"]').first().setInputFiles(files);
  };
  const clickDownload = async (locator) => {
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 20000 }), locator.click()]);
    return dl.suggestedFilename();
  };

  try {
    await check("landing: 10 tool cards + search filters", async () => {
      await page.goto(BASE, { waitUntil: "networkidle" });
      assert((await page.locator("article").count()) === 18, "expected 18 tool cards");
      assert((await page.locator('a[href^="#/tool/"]').count()) === 18, "expected 18 tool card links");
      await shot("landing");
      await page.getByPlaceholder(/Search tools/).fill("join pdf");
      await page.waitForFunction(() => document.querySelectorAll("article").length === 1);
      assert((await page.locator('a[href^="#/tool/"]').count()) === 1, "search should leave one tool link");
      assert(
        (await page.locator("article").first().innerText()).includes("Merge & Reorder PDFs"),
        "search 'join pdf' should isolate Merge",
      );
      await page.getByPlaceholder(/Search tools/).fill("");
    });

    await check("pdf-merge: merges 2 PDFs and downloads", async () => {
      await tool("pdf-merge", "Merge & Reorder PDFs");
      await upload([pdfA, pdfB]);
      await page.getByText("a.pdf").waitFor();
      await page.getByText("b.pdf").waitFor();
      await shot("pdf-merge");
      const name = await clickDownload(page.getByRole("button", { name: /Merge PDFs/ }));
      assert(name.endsWith(".pdf"), `expected pdf download, got ${name}`);
      await page.getByText(/Merged 2 PDFs/).waitFor();
    });

    await check("pdf-split: extracts range, rejects out-of-range page", async () => {
      await tool("pdf-split", "Split & Extract PDFs");
      await upload(pdfSplit);
      await page.getByText("3 pages").waitFor();
      await page.getByPlaceholder("1-3, 5").fill("1-2");
      const name = await clickDownload(page.getByRole("button", { name: /Split PDF/ }));
      assert(name.endsWith(".pdf"), `expected pdf download, got ${name}`);
      await page.getByText(/created 1 file/).waitFor();
      await shot("pdf-split");
      await page.getByPlaceholder("1-3, 5").fill("9");
      await page.getByRole("button", { name: /Split PDF/ }).click();
      await page.getByText(/past the end/).waitFor();
    });

    await check("pdf-annotate: renders page, text+signature, undo, flatten export", async () => {
      await tool("pdf-annotate", "Annotate & Sign PDFs");
      await upload(pdfA);
      await page.getByText(/Opened/).waitFor();
      await page.waitForTimeout(800); // pdf.js first render
      const area = page.locator('div[aria-label^="PDF page"]').first();
      const box = await area.boundingBox();
      assert(box && box.width > 100, "annotated page canvas not laid out");
      await page.getByRole("button", { name: /^Text$/ }).click();
      await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.3);
      await page.getByLabel("Annotation text").fill("Smoke test annotation");
      await page.getByText("Smoke test annotation").waitFor();
      await page.getByRole("button", { name: "Signature" }).click();
      await page.getByRole("button", { name: /Draw signature/ }).click();
      const padBox = await page.locator('canvas[aria-label="Signature drawing pad"]').boundingBox();
      assert(padBox && padBox.width > 100, "signature pad not laid out");
      await page.mouse.move(padBox.x + padBox.width * 0.2, padBox.y + padBox.height * 0.6);
      await page.mouse.down();
      await page.mouse.move(padBox.x + padBox.width * 0.6, padBox.y + padBox.height * 0.3, { steps: 6 });
      await page.mouse.up();
      await page.getByRole("button", { name: /Use this signature/ }).click();
      await page.getByText(/Signature ready/).waitFor();
      await page.mouse.click(box.x + box.width * 0.65, box.y + box.height * 0.65);
      await page.getByText(/2 annotations on this page/).waitFor();
      await shot("pdf-annotate");
      await page.getByRole("button", { name: "Undo annotation" }).click();
      await page.getByText(/1 annotation on this page/).waitFor();
      const [dl] = await Promise.all([
        page.waitForEvent("download", { timeout: 30000 }),
        page.getByRole("button", { name: /Save annotated PDF/ }).click(),
      ]);
      const outBytes = readFileSync(await dl.path());
      assert(outBytes.subarray(0, 5).toString() === "%PDF-", "annotated export missing %PDF- header");
      const outDoc = await PDFDocument.load(outBytes);
      assert(outDoc.getPageCount() === 2, `expected 2 pages preserved, got ${outDoc.getPageCount()}`);
    });

    await check("images-to-pdf: creates PDF from PNG and downloads", async () => {
      await tool("images-to-pdf", "Images → PDF");
      await upload(png);
      await page.getByText("px.png").waitFor();
      await shot("images-to-pdf");
      const name = await clickDownload(page.getByRole("button", { name: /Create PDF/ }));
      assert(name.endsWith(".pdf"), `expected pdf download, got ${name}`);
    });

    await check("image-compress: processes and downloads a smaller-format file", async () => {
      await tool("image-compress", "Compress Images");
      await upload(png);
      await page.getByText("px.png").waitFor();
      await page.getByRole("button", { name: /Compress all/ }).click();
      await page.getByText(/Results \(1\)/).waitFor();
      await shot("image-compress");
      const name = await clickDownload(page.getByRole("button", { name: "Save" }).first());
      assert(name.endsWith(".png"), `expected png download, got ${name}`);
    });

    await check("image-convert: converts PNG to JPG and downloads", async () => {
      await tool("image-convert", "Convert & Resize Images");
      await upload(png);
      await page.getByText("px.png").waitFor();
      await page.locator("select").first().selectOption({ label: "JPG (.jpg)" });
      await page.getByRole("button", { name: /Convert images/ }).click();
      await page.getByText(/Results \(1\)/).waitFor();
      await shot("image-convert");
      const name = await clickDownload(page.getByRole("button", { name: "Save" }).first());
      assert(name.endsWith(".jpg"), `expected jpg download, got ${name}`);
    });

    await check("image-editor: open, preset, brush stroke, undo, export", async () => {
      await tool("image-editor", "Image Editor");
      await upload(png);
      await page.getByText(/Working 1×1/).waitFor();
      await page.getByRole("button", { name: "Vivid Pop" }).click();
      await page.getByRole("button", { name: "Retouch" }).click();
      await page.getByRole("button", { name: "Dodge" }).click();
      const canvas = page.locator('canvas[aria-label="Photo editing canvas"]');
      const box = await canvas.boundingBox();
      assert(box && box.width > 50, "editor canvas not laid out");
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      await page.mouse.move(cx - 20, cy);
      await page.mouse.down();
      await page.mouse.move(cx + 20, cy, { steps: 5 });
      await page.mouse.up();
      await shot("image-editor");
      await page.getByRole("button", { name: "Undo" }).click();
      await page.waitForTimeout(400);
      const name = await clickDownload(page.getByRole("button", { name: /Export edited photo/ }));
      assert(name.endsWith(".jpg"), `expected jpg download, got ${name}`);
    });

    await check("audio-trimmer: trim tone 0.5-1.5s -> WAV duration + MP3 frame asserts", async () => {
      await tool("audio-trimmer", "Audio Trimmer");
      await upload(tonePath);
      await page.getByText(/tone\.wav/).first().waitFor();
      await page.waitForTimeout(600); // decode + waveform draw
      await page.getByLabel("Trim start in seconds").fill("0.5");
      await page.getByLabel("Trim end in seconds").fill("1.5");
      await shot("audio-trimmer");
      const downloadPath = async (locator) => {
        const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), locator.click()]);
        return dl.path();
      };
      const wavBytes = readFileSync(await downloadPath(page.getByRole("button", { name: /Export WAV/ })));
      assert(wavBytes.subarray(0, 4).toString() === "RIFF", "WAV export missing RIFF header");
      const wavRate = wavBytes.readUInt32LE(24);
      const wavCh = wavBytes.readUInt16LE(22);
      const wavDur = wavBytes.readUInt32LE(40) / (wavRate * wavCh * 2);
      assert(Math.abs(wavDur - 1) < 0.1, `expected ~1.0s WAV after trim, got ${wavDur.toFixed(2)}s`);
      await page.getByLabel("Export format").selectOption("mp3");
      const mp3Bytes = readFileSync(await downloadPath(page.getByRole("button", { name: /Export MP3/ })));
      assert(mp3Bytes.length > 5000, `MP3 export suspiciously small (${mp3Bytes.length} bytes)`);
      assert(mp3Bytes[0] === 0xff && (mp3Bytes[1] & 0xe0) === 0xe0, "MP3 export missing frame-sync header");
    });

    await check("video-trimmer: copy+precise trim (ftyp/duration) and audio extract", async () => {
      // Minimal MP4 mvhd duration reader (timescale/duration are BE uint32 in mvhd v0).
      const mp4Duration = (buf) => {
        const readBoxes = (start, end) => {
          let off = start;
          while (off + 8 <= end) {
            const size = buf.readUInt32BE(off);
            const type = buf.subarray(off + 4, off + 8).toString();
            if (size < 8) break;
            if (type === "mvhd") {
              const version = buf[off + 8];
              const tsOff = off + (version === 1 ? 20 : 12) + 8;
              const timescale = buf.readUInt32BE(tsOff);
              const dur = buf.readUInt32BE(tsOff + 4);
              return timescale > 0 ? dur / timescale : 0;
            }
            if (type === "moov") {
              const inner = readBoxes(off + 8, Math.min(end, off + size));
              if (inner > 0) return inner;
            }
            off += size;
          }
          return 0;
        };
        return readBoxes(0, buf.length);
      };
      const downloadPath = async (locator) => {
        const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 90000 }), locator.click()]);
        return dl.path();
      };

      await tool("video-trimmer", "Video Trimmer");
      await upload(path.join(ROOT, "test-docs/sample-video.mp4"));
      await page.getByText(/0:04\.0/).first().waitFor();
      await page.getByLabel("Trim start in seconds").fill("1");
      await page.getByLabel("Trim end in seconds").fill("3");
      await shot("video-trimmer");

      const copyBytes = readFileSync(
        await downloadPath(page.getByRole("button", { name: /Trim video \(MP4\)/ })),
      );
      assert(copyBytes.subarray(4, 8).toString() === "ftyp", "copy export missing MP4 ftyp box");
      const copyDur = mp4Duration(copyBytes);
      assert(copyDur > 1 && copyDur < 4.5, `copy duration out of expected range: ${copyDur.toFixed(2)}s`);

      await page.getByRole("button", { name: "Precise re-encode" }).click();
      await page.getByLabel("Trim end in seconds").fill("2");
      const reBytes = readFileSync(
        await downloadPath(page.getByRole("button", { name: /Trim video \(MP4\)/ })),
      );
      assert(reBytes.subarray(4, 8).toString() === "ftyp", "re-encode export missing MP4 ftyp box");
      const reDur = mp4Duration(reBytes);
      assert(Math.abs(reDur - 1) < 0.35, `precise duration expected ~1s, got ${reDur.toFixed(2)}s`);

      const mp3Bytes = readFileSync(await downloadPath(page.getByRole("button", { name: /Extract audio/ })));
      assert(mp3Bytes.length > 3000, `extracted MP3 suspiciously small (${mp3Bytes.length} bytes)`);
      assert(
        (mp3Bytes[0] === 0xff && (mp3Bytes[1] & 0xe0) === 0xe0) || mp3Bytes.subarray(0, 3).toString() === "ID3",
        "extracted MP3 missing frame-sync/ID3 header",
      );
    });

    await check("qr-generator: live preview + PNG download", async () => {
      await tool("qr-generator", "QR Code Generator");
      await page.getByPlaceholder("https://your-link.com").fill("https://example.com/smoke");
      await page.locator('img[alt="QR code preview"]').waitFor();
      await shot("qr-generator");
      const name = await clickDownload(page.getByRole("button", { name: /Download PNG/ }));
      assert(name.endsWith(".png"), `expected png download, got ${name}`);
    });

    await check("json-formatter: validates, flags errors, formats", async () => {
      await tool("json-formatter", "JSON Formatter");
      const ta = page.locator("textarea").first();
      await ta.fill('{"a": 1,}');
      await page.getByText(/Invalid JSON/).first().waitFor();
      await ta.fill('{"a":1,"b":[1,2,3]}');
      await page.getByText(/Valid JSON/).first().waitFor();
      await page.getByRole("button", { name: /^Format$/ }).click();
      const v = await ta.inputValue();
      assert(v.includes('\n  "a": 1'), `format did not pretty-print:\n${v}`);
      await shot("json-formatter");
      const name = await clickDownload(page.getByRole("button", { name: /Download \.json/ }));
      assert(name.endsWith(".json"), `expected json download, got ${name}`);
    });

    await check("text-toolkit: stats, uppercase, dedupe lines", async () => {
      await tool("text-toolkit", "Text Toolkit");
      const ta = page.locator("textarea").first();
      await ta.fill("hello world\nhello world\nbye");
      await page.getByRole("button", { name: "UPPERCASE" }).click();
      assert((await ta.inputValue()).includes("HELLO WORLD"), "uppercase transform failed");
      await page.getByRole("button", { name: /Remove duplicate lines/ }).click();
      const v = await ta.inputValue();
      assert(v.split("\n").filter((l) => l === "HELLO WORLD").length === 1, `dedupe failed:\n${v}`);
      await shot("text-toolkit");
    });

    await check("document-writer: sample preview + PDF/DOCX/HTML exports valid", async () => {
      await tool("document-writer", "Document Writer");
      const sample = readFileSync(path.join(ROOT, "test-docs/document-sample.md"), "utf8");
      await page.locator("textarea").first().fill(sample);
      await page.waitForTimeout(500);
      await page.getByText(/Quarterly Report/).first().waitFor();
      await shot("document-writer");
      const downloadPath = async (locator) => {
        const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), locator.click()]);
        return dl.path();
      };
      const pdfPath = await downloadPath(page.getByRole("button", { name: /Export PDF/ }));
      const pdfBytes = readFileSync(pdfPath);
      assert(pdfBytes.subarray(0, 5).toString() === "%PDF-", "PDF export missing %PDF- header");
      const pdf = await PDFDocument.load(pdfBytes);
      assert(pdf.getPageCount() >= 1, "PDF export has no pages");
      const docxPath = await downloadPath(page.getByRole("button", { name: /Export DOCX/ }));
      const docxBytes = readFileSync(docxPath);
      assert(docxBytes[0] === 0x50 && docxBytes[1] === 0x4b, "DOCX export missing PK zip header");
      const htmlPath = await downloadPath(page.getByRole("button", { name: /Export HTML/ }));
      const html = readFileSync(htmlPath, "utf8");
      assert(html.toLowerCase().includes("<!doctype html") && html.includes("Quarterly"), "HTML export malformed");
    });

    await check("document-writer: draft round-trip preserves title+settings", async () => {
      await tool("document-writer", "Document Writer");
      await page.getByLabel(/Save a draft on this device/).check();
      await page.getByLabel("Document title").fill("Draft Smoke Doc");
      await page.locator("textarea").first().fill("# draft-doc-unique-789");
      await page.waitForTimeout(1500);
      await page.reload({ waitUntil: "networkidle" });
      await page.getByText(/Saved draft found/).waitFor();
      await page.getByRole("button", { name: /Restore draft/ }).click();
      assert((await page.getByLabel("Document title").inputValue()) === "Draft Smoke Doc", "draft title not restored");
      assert((await page.locator("textarea").first().inputValue()).includes("draft-doc-unique-789"), "draft content not restored");
      await page.getByLabel(/Save a draft on this device/).uncheck();
      await page.waitForTimeout(800);
    });

    await check("file-tools: desktop-only notice in browser for all 3 tools", async () => {
      for (const [id, heading] of [
        ["duplicate-finder", "Duplicate Finder"],
        ["batch-rename", "Batch Rename"],
        ["app-cleaner", "App Cleaner & Leftovers"],
      ]) {
        await tool(id, heading);
        await page.getByText(/Desktop app only/).waitFor();
      }
    });

    await check("password-generator: generates strong secret + entropy", async () => {
      await tool("password-generator", "Password Generator");
      const code = page.locator("code").first();
      await code.waitFor();
      const first = (await code.innerText()).trim();
      assert(first.length >= 8, `password too short: ${first.length}`);
      await page.getByRole("button", { name: /Generate/ }).click();
      const second = (await code.innerText()).trim();
      assert(second.length >= 8 && second !== first, "regeneration did not produce a new password");
      await page.getByText(/bits of entropy/).waitFor();
      await shot("password-generator");
    });

    await check("keyboard: Ctrl+K focuses search, Esc exits tool, heading focus", async () => {
      await page.goto(BASE, { waitUntil: "networkidle" });
      await page.keyboard.press("Control+K");
      await page.waitForFunction(
        () => document.activeElement === document.querySelector('input[aria-label="Search tools"]'),
      );
      await page.locator('a[href="#/tool/pdf-merge"]').click();
      await page.getByRole("heading", { name: "Merge & Reorder PDFs" }).waitFor();
      await page.waitForFunction(() => document.activeElement?.tagName === "H1");
      await page.keyboard.press("Escape");
      await page.getByPlaceholder(/Search tools/).waitFor();
    });

    await check("drafts: text draft saves, reloads, restores, clears", async () => {
      await tool("text-toolkit", "Text Toolkit");
      const ta = page.locator("textarea").first();
      await page.getByLabel(/Save a draft on this device/).check();
      await ta.fill("draft-smoke-unique-123");
      await page.waitForTimeout(1500); // debounce (600ms) + IndexedDB write
      await page.reload({ waitUntil: "networkidle" });
      await page.getByText(/Saved draft found/).waitFor();
      await shot("text-draft");
      await page.getByRole("button", { name: /Restore draft/ }).click();
      assert((await ta.inputValue()).includes("draft-smoke-unique-123"), "restored text mismatch");
      await page.getByLabel(/Save a draft on this device/).uncheck();
      await page.waitForTimeout(800); // let the delete transaction commit
      await page.reload({ waitUntil: "networkidle" });
      await page.waitForTimeout(800);
      assert((await page.getByText(/Saved draft found/).count()) === 0, "draft banner should be gone after toggle-off clear");
    });

    await check("drafts: file draft (pdf-merge) saves and restores filenames", async () => {
      await tool("pdf-merge", "Merge & Reorder PDFs");
      await page.getByLabel(/Save a draft on this device/).check();
      await upload(pdfA);
      await page.getByText("a.pdf").waitFor();
      await page.waitForTimeout(1500);
      await page.reload({ waitUntil: "networkidle" });
      await page.getByText(/Saved draft found/).waitFor();
      await page.getByRole("button", { name: /Restore draft/ }).click();
      await page.getByText("a.pdf").waitFor();
      await page.getByLabel(/Save a draft on this device/).uncheck();
    });

    await check("hash-generator: SHA-256('abc') known-answer", async () => {
      await tool("hash-generator", "Hash / Checksum");
      await page.locator("textarea").first().fill("abc");
      await page.getByRole("button", { name: /Hash with SHA-256/ }).click();
      await page.getByText("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad").waitFor();
      await shot("hash-generator");
    });
  } finally {
    await browser.close().catch(() => {});
    if (preview.pid) {
      await new Promise((resolve) => {
        execFile("taskkill", ["/pid", String(preview.pid), "/T", "/F"], () => resolve());
      });
    }
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\nSmoke: ${results.length - failed.length}/${results.length} passed. Screenshots: ${OUT}`);
  if (failed.length > 0) {
    console.log(`Failures: ${failed.map((f) => f.name).join("; ")}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(`Smoke test crashed: ${err?.stack ?? err}`);
  process.exit(1);
});
