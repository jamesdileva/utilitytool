import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile } from "@ffmpeg/util";
// Bundled offline core (Sprint 11 spike decision): Vite emits these as local
// assets — the wasm MUST be the single ESM copy (~32 MB raw). No CDN at runtime.
import coreURL from "@ffmpeg/core?url";
import wasmURL from "@ffmpeg/core/wasm?url";
// NOTE: deliberately no classWorkerURL. Passing the ffmpeg worker as a ?url
// copy breaks its relative imports in dist (the worker then never starts and
// load() hangs). Omitting it lets Vite bundle @ffmpeg/ffmpeg's internal
// `new Worker(new URL("./worker.js", import.meta.url))` correctly.

/**
 * Singleton ffmpeg.wasm runner for Video Trimmer.
 * Copy-mode trims are near-instant; re-encodes run single-threaded (the
 * multi-thread core needs SharedArrayBuffer/COOP-COEP, unavailable here),
 * so callers show honest progress and mode descriptions.
 */

let ffmpeg: FFmpeg | null = null;
let loadPromise: Promise<FFmpeg> | null = null;

export async function ensureFFmpeg(): Promise<FFmpeg> {
  if (ffmpeg?.loaded) return ffmpeg;
  if (!loadPromise) {
    loadPromise = (async () => {
      const instance = new FFmpeg();
      await instance.load({
        coreURL: coreURL as string,
        wasmURL: wasmURL as string,
      });
      ffmpeg = instance;
      return instance;
    })();
  }
  try {
    return await loadPromise;
  } catch (err) {
    loadPromise = null;
    ffmpeg = null;
    throw err;
  }
}

function extOf(name: string): string {
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot).toLowerCase() : ".mp4";
  return /^\.[a-z0-9]{2,5}$/.test(ext) ? ext : ".mp4";
}

async function withProgress<T>(
  ffmpegInstance: FFmpeg,
  onProgress: ((ratio: number) => void) | undefined,
  fn: () => Promise<T>,
): Promise<T> {
  if (!onProgress) return fn();
  const handler = (e: { progress: number }) => {
    const ratio = typeof e.progress === "number" ? e.progress : 0;
    onProgress(Math.min(1, Math.max(0, ratio)));
  };
  ffmpegInstance.on("progress", handler);
  try {
    return await fn();
  } finally {
    ffmpegInstance.off("progress", handler);
  }
}

async function cleanup(ffmpegInstance: FFmpeg, names: string[]): Promise<void> {
  for (const n of names) {
    try {
      await ffmpegInstance.deleteFile(n);
    } catch { /* already gone */ }
  }
}

export interface TrimOptions {
  start: number;
  duration: number;
  mode: "copy" | "reencode";
  crf: number;
  onProgress?: (ratio: number) => void;
}

export async function trimVideo(file: File, opts: TrimOptions): Promise<Blob> {
  const ffmpegInstance = await ensureFFmpeg();
  const inputName = `input${extOf(file.name)}`;
  const outputName = "output.mp4";
  try {
    await ffmpegInstance.writeFile(inputName, await fetchFile(file));
    const args =
      opts.mode === "copy"
        ? ["-ss", String(opts.start), "-i", inputName, "-t", String(opts.duration), "-c", "copy", "-movflags", "+faststart", outputName]
        : [
            "-ss", String(opts.start), "-i", inputName, "-t", String(opts.duration),
            "-c:v", "libx264", "-preset", "ultrafast", "-crf", String(opts.crf),
            "-c:a", "aac", "-movflags", "+faststart", outputName,
          ];
    await withProgress(ffmpegInstance, opts.onProgress, () => ffmpegInstance.exec(args));
    const data = await ffmpegInstance.readFile(outputName);
    return new Blob([new Uint8Array(data as Uint8Array)], { type: "video/mp4" });
  } finally {
    await cleanup(ffmpegInstance, [inputName, outputName]);
  }
}

export interface ExtractOptions {
  start: number;
  duration: number | null; // null = whole file
  format: "mp3" | "wav";
  bitrateKbps: number;
  onProgress?: (ratio: number) => void;
}

export async function extractAudio(file: File, opts: ExtractOptions): Promise<Blob> {
  const ffmpegInstance = await ensureFFmpeg();
  const inputName = `input${extOf(file.name)}`;
  const outputName = opts.format === "mp3" ? "audio.mp3" : "audio.wav";
  try {
    await ffmpegInstance.writeFile(inputName, await fetchFile(file));
    const args = ["-ss", String(opts.start), "-i", inputName];
    if (opts.duration !== null) args.push("-t", String(opts.duration));
    args.push("-vn");
    if (opts.format === "mp3") args.push("-c:a", "libmp3lame", "-b:a", `${opts.bitrateKbps}k`);
    else args.push("-c:a", "pcm_s16le");
    args.push(outputName);
    await withProgress(ffmpegInstance, opts.onProgress, () => ffmpegInstance.exec(args));
    const data = await ffmpegInstance.readFile(outputName);
    return new Blob([new Uint8Array(data as Uint8Array)], {
      type: opts.format === "mp3" ? "audio/mpeg" : "audio/wav",
    });
  } finally {
    await cleanup(ffmpegInstance, [inputName, outputName]);
  }
}

/** Duration via ffmpeg's own probe output (for containers the browser can't preview). */
export async function probeDuration(file: File): Promise<number | null> {
  const ffmpegInstance = await ensureFFmpeg();
  const inputName = `probe${extOf(file.name)}`;
  const logs: string[] = [];
  const handler = (e: { message: string }) => logs.push(e.message ?? "");
  ffmpegInstance.on("log", handler);
  try {
    await ffmpegInstance.writeFile(inputName, await fetchFile(file));
    await ffmpegInstance.exec(["-i", inputName]).catch(() => 0);
    const text = logs.join("\n");
    const m = text.match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
    if (!m) return null;
    return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  } finally {
    ffmpegInstance.off("log", handler);
    await cleanup(ffmpegInstance, [inputName]);
  }
}
