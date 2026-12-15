import { ArrowLeftRight, Braces, Clapperboard, Copy, Eraser, Fingerprint, KeyRound, Layers, Minimize2, Music, PenLine, PenTool, Pencil, QrCode, Scissors, SlidersHorizontal, Type, Image as ImageIcon } from "lucide-react";
import type { ToolDef } from "./types";

/**
 * SINGLE SOURCE OF TRUTH for the tool catalog.
 * The landing dashboard, search, categories, and routing are generated from this list.
 * Adding a tool = new folder in src/tools/<id>/ + one entry here (with its guide).
 */
export const TOOLS: ToolDef[] = [
  {
    id: "pdf-merge",
    name: "Merge & Reorder PDFs",
    tagline: "Join several PDFs into one file, in exactly your order.",
    category: "PDF",
    icon: Layers,
    keywords: ["join pdf", "combine pdf", "merge files", "stitch pdf", "application pack"],
    guide: {
      steps: [
        "Drag in the PDFs (or click to browse). They're listed in merge order.",
        "Use the ↑ ↓ arrows to put them in the order you want — this is also how the workflow packs work (resume first, certificates last, etc.).",
        "Remove anything you added by mistake with the × button.",
        "Click “Merge PDFs” and save the combined file.",
      ],
      tips: [
        "Building a job application pack? Order it: cover letter → résumé → certificates/transcripts.",
        "Study pack: slides first, then notes, then assignments — one PDF to revise from.",
        "Rental pack: ID → proof of income → references. Landlords love a single tidy file.",
        "Encrypted/password-protected PDFs can't be opened locally — remove the password in your PDF reader first.",
      ],
    },
    load: () => import("./pdf-merge"),
  },
  {
    id: "pdf-split",
    name: "Split & Extract PDFs",
    tagline: "Cut a PDF into pieces, or pull out just the pages you need.",
    category: "PDF",
    icon: Scissors,
    keywords: ["split pdf", "extract pages", "separate pages", "cut pdf", "page range"],
    guide: {
      steps: [
        "Drop in one PDF. You'll see how many pages it has.",
        "Choose a mode: extract a page range (e.g. 2–5, 8), split every page into its own file, or split every N pages.",
        "For ranges, type page numbers separated by commas: 1-3, 5, 9-11.",
        "Click “Split PDF” and save the result(s).",
      ],
      tips: [
        "Need only page 3 as a standalone file? Range mode with a single page does exactly that.",
        "Splitting every page creates one download per page — allow multiple downloads in your browser if asked.",
        "Ranges are checked against the real page count, so typos fail safely with a message instead of a broken file.",
      ],
    },
    load: () => import("./pdf-split"),
  },
  {
    id: "images-to-pdf",
    name: "Images → PDF",
    tagline: "Turn photos and scans into one clean PDF document.",
    category: "PDF",
    icon: ImageIcon,
    keywords: ["jpg to pdf", "png to pdf", "photos to pdf", "scan to pdf", "images into document"],
    guide: {
      steps: [
        "Add your images (JPG, PNG, WebP…). They appear in order.",
        "Reorder with ↑ ↓ if needed — e.g. scan page 1, 2, 3…",
        "Pick a page style: A4/Letter fits whole images on standard pages; “Fit image size” keeps each photo's own dimensions.",
        "Click “Create PDF” and save it.",
      ],
      tips: [
        "For scanned documents, A4/Letter looks most professional when printed or emailed.",
        "Rotate a sideways phone photo in your photo app first — the PDF keeps the image as-is.",
        "Large phone photos make large PDFs; run them through Compress Images first if file size matters.",
      ],
    },
    load: () => import("./images-to-pdf"),
  },
  {
    id: "image-compress",
    name: "Compress Images",
    tagline: "Shrink JPG/PNG/WebP files in a batch, with before/after sizes.",
    category: "Images",
    icon: Minimize2,
    keywords: ["shrink image", "reduce file size", "compress jpg", "smaller photos", "tiny png alternative"],
    guide: {
      steps: [
        "Drop in your images — as many as you like.",
        "Choose a maximum size (longest edge) and a quality level. Quality 70–80% is the sweet spot for photos.",
        "Click “Compress all”. You'll see each file's size before and after.",
        "Download files one by one, or all at once.",
      ],
      tips: [
        "Email/attachment limit (often 10–25 MB)? Set the longest edge to 1920px and quality ~75% — usually plenty.",
        "Screenshots and text-heavy PNGs compress poorly at low quality — raise quality until edges look clean.",
        "Nothing is uploaded, so client files and ID scans are safe to compress here.",
      ],
    },
    load: () => import("./image-compress"),
  },
  {
    id: "image-convert",
    name: "Convert & Resize Images",
    tagline: "PNG ↔ JPG ↔ WebP conversion, plus resize by width.",
    category: "Images",
    icon: ArrowLeftRight,
    keywords: ["convert png to jpg", "jpg to png", "webp", "resize image", "change format"],
    guide: {
      steps: [
        "Add the image(s) you want to convert.",
        "Pick the output format: JPG for photos/small files, PNG for transparency/crisp graphics, WebP for the web.",
        "Optionally set a target width (height scales automatically). Leave it blank to keep the original size.",
        "Convert, then download the result(s).",
      ],
      tips: [
        "JPG has no transparency — transparent areas become white. Use PNG/WebP if you need transparency.",
        "Converting JPG→PNG won't add quality back; it just makes a bigger file. Go the other way for size.",
        "WebP is usually 25–35% smaller than JPG at the same visual quality.",
      ],
    },
    load: () => import("./image-convert"),
  },
  {
    id: "image-editor",
    name: "Image Editor",
    tagline: "Fix and retouch one photo properly: levels, curves, clone stamp, perspective.",
    category: "Images",
    icon: SlidersHorizontal,
    keywords: ["photo editor", "photoshop lite", "retouch", "levels", "curves", "clone stamp", "red eye", "perspective", "liquify", "fix photo"],
    guide: {
      steps: [
        "Open a photo. Adjust tab: fix exposure/contrast first, then colour (saturation, vibrance, temperature), watching the histogram — a healthy photo's hump sits in the middle without slamming the edges.",
        "Try a one-click look (Vivid Pop, Matte Fade, Mono…). Presets only set sliders — tweak from there or Reset adjustments.",
        "Retouch tab: pick a brush. Clone Stamp — set a source point (Shift+click), then paint to copy clean texture over distractions. Spot Fix dabs blemishes. Dodge lightens, Burn darkens. Red-Eye/Whiten/Smooth are targeted: brush only where needed.",
        "Transform tab: Crop by dragging, fine-rotate to straighten horizons, or Perspective — drag the four corners onto your subject's corners and Apply to fix keystoning in document/sign photos.",
        "Overlay tab: add text, a second photo (blend modes!), or draw a shape/arrow; click it on the photo to edit or delete.",
        "Export in the format/quality you need. Undo/Redo covers every step; Reset all returns to the loaded photo.",
      ],
      tips: [
        "This is the valuable 90% of Photoshop for everyday photos — deliberately without layers, PSD, or AI guessing. Be suspicious of any 'magic erase' that promises otherwise offline.",
        "Photos larger than 2560px are downscaled for editing speed (the editor says so) — for full-resolution batch work use Compress/Convert instead.",
        "Liquify is easy to overdo: small strength, short strokes, check at 100% zoom. Cartoonish is one drag away.",
        "Curves: drag points to bend tones (S-curve = contrast), double-click a point to remove it, click empty graph to add one.",
        "Clone stamp source follows your stroke at a fixed offset — set it on clean texture near the blemish, not on the blemish itself.",
        "Spot Fix/Smooth are honest blur-patch tools, not content-aware AI — for removing whole objects, clone stamp from a matching area works better.",
      ],
    },
    load: () => import("./image-editor"),
  },
  {
    id: "document-writer",
    name: "Document Writer",
    tagline: "Write in markdown, export clean PDF/DOCX/HTML — Word's daily 90%, no subscription.",
    category: "Text",
    icon: PenLine,
    keywords: ["word processor", "document", "docx", "write letter", "resume builder", "markdown editor", "word alternative", "invoice letter"],
    guide: {
      steps: [
        "Pick a template (Letter, Résumé, Meeting Notes, Report) or start Blank — then replace the [bracketed] placeholders. Templates ask before replacing text you've written.",
        "Write in markdown on the left; the page on the right updates live. You only need: # headings, **bold**, *italic*, - lists, > quotes, --- rules, `code`, and [links](https://…). The cheatsheet under the editor has them all.",
        "Check the preview carries your meaning (it's a flow preview — Word paginates slightly differently, that's normal). Switch A4/Letter and Serif/Sans/Mono to taste.",
        "Export: PDF for sending/printing, DOCX for Word/LibreOffice editing, HTML for the web, or Save .md to keep editing later. Filenames come from your title.",
        "Optional: turn on Save a draft (under the toolbar) so a long document survives closing the app — restore is offered, never forced.",
      ],
      tips: [
        "One markdown source drives all three exports, so the PDF, DOCX, and HTML versions can't drift apart.",
        "Tables preview beautifully and export as real tables to DOCX/HTML; in PDF v1 they render as text rows — put critical numbers in lists if PDF is the main channel.",
        "Long URLs and words wrap instead of overflowing — but a link with no spaces still needs breaking by the reader software, that's normal.",
        "Letters land on one A4/Letter page when you keep them tight — the PDF export paginates longer documents automatically.",
        "Everything is escaped by design: pasting text with <angle brackets> shows them literally, it can't inject formatting or scripts into your export.",
      ],
    },
    load: () => import("./document-writer"),
  },
  {
    id: "pdf-annotate",
    name: "Annotate & Sign PDFs",
    tagline: "Text, notes, pen, highlights and your signature — baked into a new PDF.",
    category: "PDF",
    icon: PenTool,
    keywords: ["annotate pdf", "sign pdf", "signature", "fill and sign", "markup pdf", "highlight pdf", "acrobat alternative"],
    guide: {
      steps: [
        "Open a PDF. Use ‹ › / page number to move around, Fit/100/150/200% to zoom. Annotations stick to the page you add them on.",
        "Pick a tool, then click or drag on the page: Text (click to place), Note (sticky marker), Pen (freehand drag), Arrow/Rectangle/Ellipse (drag), Highlight (drag a translucent box over text).",
        "Click any annotation with the Select tool to edit it in the panel below the page — wording, font, colour, stroke width, opacity — or drag it somewhere better. Delete key removes it; Undo/Redo covers mistakes.",
        "Signature: draw it on the pad (or upload an image), then click the page where it belongs. Drag to move, slider to resize.",
        "Save annotated PDF — everything is flattened into a new file; your original is never modified.",
      ],
      tips: [
        "This is Acrobat's daily core without the subscription — deliberately no certified e-signature claims: a placed signature here is an image copy, fine for everyday forms, not a cryptographic signature.",
        "Annotations are stored relative to the page, so zooming in and out never shifts them. Rotated (landscape) pages are the exception — check the exported file if a page was sideways.",
        "Password-protected PDFs can't be annotated locally — remove the password in your reader first.",
        "Date stamp button drops today's date as a ready-made text box — handy on forms.",
        "Big documents (hundreds of pages) render one page at a time, so jumping to page 200 stays light.",
      ],
    },
    load: () => import("./pdf-annotate"),
  },
  {
    id: "duplicate-finder",
    name: "Duplicate Finder",
    tagline: "Find exact duplicate files across your folders — recycle the copies, keep the disk.",
    category: "Files",
    icon: Copy,
    keywords: ["duplicate files", "find duplicates", "dedupe files", "same file twice", "free disk space", "clean duplicates"],
    guide: {
      steps: [
        "Add the folders likely to hold copies (Downloads, Pictures, a project tree — not the whole drive for a first pass).",
        "Set a minimum file size (1 MB+ catches the worthwhile space quickly) and Find duplicates. Big scans show live progress and can be cancelled.",
        "Review each group: identical SHA-256 content, shown with size and dates. Use Keep oldest/newest to tick the rest, or tick copies by hand.",
        "Review the deletion summary (paths + total size), optionally create a restore point, then move to the Recycle Bin — restorable in Explorer if you change your mind.",
      ],
      tips: [
        "Desktop-only by design (it needs real filesystem access) — in a browser tab the tool explains itself instead of failing.",
        "Duplicates are verified by full-file hash, not just names/sizes. Files that merely share a name are never grouped.",
        "System folders (Windows, Program Files) are refused by an independent backend safety check, even if picked by accident.",
        "Camera-photo libraries (Lightroom/RAW + JPG pairs) are *not* duplicates — different content, different hashes, never grouped.",
      ],
    },
    load: () => import("./duplicate-finder"),
  },
  {
    id: "batch-rename",
    name: "Batch Rename",
    tagline: "Rename a whole folder at once — with a preview that blocks collisions.",
    category: "Files",
    icon: Pencil,
    keywords: ["batch rename", "rename files", "bulk rename", "number files", "find and replace filenames"],
    guide: {
      steps: [
        "Choose a folder. The file list loads (subfolders are shown as excluded — v1 renames files only).",
        "Compose rules: find/replace in names, case changes, prefix/suffix, sequential numbering (start/step/zero-pad/position), or a replacement extension.",
        "Read the preview: changed names are struck-through originals with teal new names; problems (duplicate targets, collisions with existing files, invalid characters) are flagged red and block execution.",
        "Rename — if anything fails mid-way, already-renamed files roll back to their original names automatically.",
      ],
      tips: [
        "Preview order is alphabetical and numbering follows it — sort your files by name before numbering photos (IMG_0001… style works well).",
        "A target that collides with a file you're *not* renaming is blocked, even if that file would later move — rename in two passes if needed.",
        "Case-only renames (photo.jpg → PHOTO.jpg) are supported and treated as real changes.",
        "Keep originals safe: test the rule set on a copy of the folder first if the names matter (the preview is exact, but habits vary).",
      ],
    },
    load: () => import("./batch-rename"),
  },
  {
    id: "app-cleaner",
    name: "App Cleaner & Leftovers",
    tagline: "Uninstall apps cleanly, then hunt the AppData and registry leftovers they forgot.",
    category: "Files",
    icon: Eraser,
    keywords: ["uninstall apps", "leftover files", "orphaned folders", "appdata cleaner", "remove app data", "project junk", "clean registry leftovers"],
    guide: {
      steps: [
        "Installed apps: search the registry-derived list (HKLM/HKCU/WOW6432Node). Uninstall… shows the exact command that will run — confirm there, follow the app's own uninstaller (it may prompt for admin), then use the Registry tab to sweep leftovers.",
        "Orphaned folders: scan AppData/ProgramData top-level folders that match no installed app/publisher. Confidence + size + last-touched age are shown; portable apps don't register, so verify before ticking anything.",
        "Project junk: point it at your projects root. It reports only generated folders (node_modules, target, .venv, dist, build, caches…) by size — source and .git are never candidates. Recycle the stale ones; your tools regenerate them on demand.",
        "Registry leftovers: enter the uninstalled app's name/publisher, scan HKCU/HKLM Software keys. HKCU keys delete only after you export a .reg backup (double-clicking it later restores the key); HKLM stays read-only.",
        "Every file deletion goes to the Recycle Bin after a two-step review with totals — with an optional System Restore point first (needs admin; skipped gracefully otherwise).",
      ],
      tips: [
        "Nothing is ever pre-ticked. The app's whole safety model is: scan → read → tick → review totals → Recycle Bin.",
        "After uninstalling, some apps legitimately leave settings behind in case you reinstall — the Registry tab shows candidates, you decide.",
        "A folder like AppData\\Local\\Temp or shared framework caches are excluded by design; personal Documents folders are never labelled orphans.",
        "If an uninstaller hangs or errors, close it manually — Utility Hub only launches it; the uninstall UI belongs to that app (admin prompts included).",
        "Desktop-only tool (registry + filesystem access) — the browser tab shows an explanation instead of a broken feature.",
      ],
    },
    load: () => import("./app-cleaner"),
  },
  {
    id: "audio-trimmer",
    name: "Audio Trimmer",
    tagline: "Trim, fade and polish audio — export WAV or MP3, all on your device.",
    category: "Audio",
    icon: Music,
    keywords: ["audio trimmer", "cut mp3", "trim audio", "voice note editor", "fade audio", "normalize audio", "mp3 cutter"],
    guide: {
      steps: [
        "Drop in a WAV/MP3/OGG/M4A file. It decodes locally — nothing uploads.",
        "Drag on the waveform to select the part to keep (handles and numeric start/end stay in sync). The export duration and estimated size update live.",
        "Polish: fade in/out (0–5 s), gain or Normalize to −1 dBFS, and tape-style speed (0.5×–2×, pitch follows the speed).",
        "Preview the selection (loop toggle available) — preview honours gain, fades, and speed.",
        "Export WAV (lossless, large) or MP3 at 128/192/320 kbps (small, lossy). Filenames keep your source name plus a -trimmed suffix.",
      ],
      tips: [
        "Normalize is the safe loudness fix for quiet voice notes; the gain slider + clip warning is for deliberate boosts.",
        "Speed here is tape-style: 1.5× sounds faster *and* higher. There is no pitch-preserving stretch in v1 (stated, not hidden).",
        "Files over 200 MB are refused to protect memory — trim/split huge recordings elsewhere first.",
        "MP3 export resamples anything above 48 kHz down for encoder compatibility; WAV keeps your exact sample rate.",
        "Video files aren't decoded here yet (Sprint 11) — extract the audio track first if your clip lives in a video.",
      ],
    },
    load: () => import("./audio-trimmer"),
  },
  {
    id: "video-trimmer",
    name: "Video Trimmer",
    tagline: "Cut clips fast or frame-accurately, and pull the audio out — bundled ffmpeg, offline.",
    category: "Video",
    icon: Clapperboard,
    keywords: ["video trimmer", "cut video", "trim mp4", "shorten video", "extract audio from video", "clip video"],
    guide: {
      steps: [
        "Open a video. Preview plays in the page (some containers like MKV may not preview in-browser — trimming still works, the duration is read by ffmpeg).",
        "Set start/end seconds (Play selection loops your region so you can judge the cut).",
        "Fast copy: near-instant stream copy — but the start snaps to the nearest keyframe, so the opening may precede your chosen time by a few seconds. The export result says so too.",
        "Precise re-encode: frame-accurate, slower (single-thread WASM — roughly 9× slower than native ffmpeg; short clips take seconds, long ones minutes, with a progress bar). CRF slider trades size vs quality (23 is the balanced default).",
        "Extract audio exports the soundtrack (selection or full) as MP3/WAV — then polish it in Audio Trimmer.",
      ],
      tips: [
        "Outputs are MP4 (H.264 + AAC, faststart) for maximum compatibility. Files over 500 MB are refused — the WASM filesystem holds input+output in RAM.",
        "The ffmpeg core is bundled in the app (that's why the installer is ~22 MB) and works fully offline after install. Bundled ffmpeg is subject to FFmpeg's LGPL/GPL licensing — see the project's license notices.",
        "Copy mode is best for quick shares/clips from long recordings; precise mode is for exact speech boundaries in podcasts/interviews.",
        "First trim in a session spends a few seconds loading the bundled engine — after that, copy cuts are effectively instant.",
      ],
    },
    load: () => import("./video-trimmer"),
  },
  {
    id: "qr-generator",
    name: "QR Code Generator",
    tagline: "Make QR codes for links, text, or Wi-Fi — free, hi-res, no sign-up.",
    category: "Generators",
    icon: QrCode,
    keywords: ["qr code", "qr maker", "wifi qr", "link qr", "barcode"],
    guide: {
      steps: [
        "Choose what the code contains: a link/text, or Wi-Fi details (network name + password).",
        "Type your content. For Wi-Fi, people scan and join without typing the password.",
        "Adjust size and colours if you like (dark code on light background scans best).",
        "Download as PNG (print/share) or SVG (infinitely scalable for print shops).",
      ],
      tips: [
        "Test-scan your finished code with your phone camera before printing hundreds of flyers.",
        "Keep the quiet margin (border) around the code — scanners need it.",
        "Long text makes dense, hard-to-scan codes. Short links work best.",
      ],
    },
    load: () => import("./qr-generator"),
  },
  {
    id: "json-formatter",
    name: "JSON Formatter",
    tagline: "Format, validate, and minify JSON — with errors you can actually find.",
    category: "Developer",
    icon: Braces,
    keywords: ["json beautify", "json validate", "json lint", "pretty print", "minify json"],
    guide: {
      steps: [
        "Paste your JSON, or load a .json file.",
        "Click “Format” to pretty-print it (or “Minify” to shrink it to one line).",
        "If it's invalid, the error tells you the line and column — fix it there and format again.",
        "Copy the result or download it as a .json file.",
      ],
      tips: [
        "Copy raw API responses straight from devtools here to read them properly.",
        "2-space indent is the common default; pick 4 if your team prefers it.",
        "Validate before you ship config files — trailing commas are the #1 JSON killer.",
      ],
    },
    load: () => import("./json-formatter"),
  },
  {
    id: "text-toolkit",
    name: "Text Toolkit",
    tagline: "Word counts, case changes, and line cleanup for any text.",
    category: "Text",
    icon: Type,
    keywords: ["word counter", "character count", "case converter", "dedupe lines", "clean text", "word count"],
    guide: {
      steps: [
        "Paste or type your text. Word/character/line counts update live.",
        "Use the buttons to transform everything at once: change case, trim lines, remove duplicates, sort lines…",
        "For find & replace, type both fields and click “Replace all”.",
        "Copy the result or download it as a .txt file.",
      ],
      tips: [
        "“Remove duplicate lines” is magic for cleaning copied lists and logs.",
        "Character counts include spaces; the “no spaces” count is beside it for tweet/post limits.",
        "Transformations apply to the whole box — copy your original first if you're experimenting.",
      ],
    },
    load: () => import("./text-toolkit"),
  },
  {
    id: "password-generator",
    name: "Password Generator",
    tagline: "Strong, random passwords and passphrases — generated on your device.",
    category: "Generators",
    icon: KeyRound,
    keywords: ["random password", "strong password", "passphrase", "secure password maker"],
    guide: {
      steps: [
        "Pick “Password” for maximum strength per character, or “Passphrase” for something memorable (correct-horse-battery-style).",
        "Set length/word count and which character types to include.",
        "Click generate, review the strength meter, and copy it into your password manager.",
        "Never reuse a generated password across sites — one unique password per account.",
      ],
      tips: [
        "16+ random characters (or 5+ passphrase words) beats any “clever” human password.",
        "Exclude ambiguous characters (l, 1, O, 0) if you'll type it on a TV/router config screen.",
        "Generated passwords exist only in this tab's memory — closing the tool clears the history list.",
      ],
    },
    load: () => import("./password-generator"),
  },
  {
    id: "hash-generator",
    name: "Hash / Checksum",
    tagline: "SHA hashes of text or files — verify downloads aren't corrupted.",
    category: "Developer",
    icon: Fingerprint,
    keywords: ["sha256", "checksum", "hash generator", "verify download", "md5 alternative", "file hash"],
    guide: {
      steps: [
        "Choose “Text” or “File”, then pick an algorithm (SHA-256 is the common standard).",
        "Type/paste the text, or drop a file (disk images, installers, anything).",
        "Copy the hex digest. If you were given an expected hash, paste it in “Compare” to get a match/mismatch verdict.",
        "For downloads: compute the hash of your downloaded file and compare it to the publisher's — identical means intact.",
      ],
      tips: [
        "SHA-1/MD5 are legacy — fine for corruption checks, not for security. Prefer SHA-256+.",
        "Compare is case-insensitive and ignores surrounding whitespace.",
        "Hashing happens locally; your file isn't sent anywhere to be hashed.",
      ],
    },
    load: () => import("./hash-generator"),
  },
];

export const CATEGORIES: string[] = [...new Set(TOOLS.map((t) => t.category))];

export function toolById(id: string): ToolDef | undefined {
  return TOOLS.find((t) => t.id === id);
}
