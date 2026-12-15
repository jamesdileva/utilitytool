import { useEffect, useRef, useState } from "react";
import { FileAudio, Play, Scissors, Upload } from "lucide-react";
import { Dropzone } from "../../components/Dropzone";
import { Checkbox, ChipButton, ErrorBox, Field, GhostButton, PrimaryButton, SectionTitle, Select, SuccessBox, TextInput } from "../../components/ui";
import { saveBlob } from "../../lib/download";
import { baseName, extOf, formatBytes, stamp } from "../../lib/files";
import { extractAudio, probeDuration, trimVideo } from "./ffmpegRunner";

const MAX_FILE_BYTES = 500 * 1024 * 1024;
const fmtTime = (sec: number) => {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
};

export default function VideoTrimmer() {
  const [file, setFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [previewBroken, setPreviewBroken] = useState(false);
  const [duration, setDuration] = useState(0);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [mode, setMode] = useState<"copy" | "reencode">("copy");
  const [crf, setCrf] = useState(23);
  const [extractFormat, setExtractFormat] = useState<"mp3" | "wav">("mp3");
  const [extractBitrate, setExtractBitrate] = useState(192);
  const [extractTrimmed, setExtractTrimmed] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const openRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  const selDur = Math.max(0, end - start);

  const loadFile = async (f: File) => {
    setError(null);
    setDone(null);
    setBusy(null);
    setProgress(null);
    if (f.size > MAX_FILE_BYTES) {
      setError(`"${f.name}" is ${formatBytes(f.size)} — over the 500 MB in-memory limit for video processing here. Trim/split it elsewhere first.`);
      return;
    }
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    const url = URL.createObjectURL(f);
    urlRef.current = url;
    setFile(f);
    setVideoUrl(url);
    setPreviewBroken(false);
    setDuration(0);
    setStart(0);
    setEnd(0);
  };

  const onLoadedMetadata = () => {
    const v = videoRef.current;
    if (!v || !Number.isFinite(v.duration)) return;
    setDuration(v.duration);
    setStart(0);
    setEnd(v.duration);
  };

  const onVideoError = async () => {
    // Browser can't preview this container/codec — ffmpeg usually still can.
    setPreviewBroken(true);
    if (!file) return;
    setBusy("Probing duration with ffmpeg…");
    try {
      const d = await probeDuration(file);
      if (d && d > 0) {
        setDuration(d);
        setStart(0);
        setEnd(d);
        setDone("This browser can't preview the video, but trimming works — the duration came from ffmpeg itself.");
      } else {
        setError("Couldn't read this video's duration. It may use a codec/container ffmpeg can't decode either.");
      }
    } catch {
      setError("Couldn't read this video. It may be corrupted or in a format ffmpeg can't decode.");
    } finally {
      setBusy(null);
    }
  };

  const playSelection = () => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = start;
    void v.play();
  };

  const onTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.currentTime >= end && end > start) {
      v.pause();
      v.currentTime = start;
    }
  };

  const setStartInput = (val: string) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return;
    setStart(Math.min(Math.max(0, n), Math.max(0, end - 0.05)));
  };
  const setEndInput = (val: string) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return;
    setEnd(Math.max(Math.min(duration, n), start + 0.05));
  };

  const runTrim = async () => {
    if (!file) return;
    if (selDur < 0.05) {
      setError("Selection is too short — choose at least a few frames.");
      return;
    }
    setBusy(mode === "copy" ? "Copy-trimming (fast)…" : "Re-encoding (precise, slower)…");
    setProgress(null);
    setError(null);
    setDone(null);
    try {
      const blob = await trimVideo(file, {
        start,
        duration: selDur,
        mode,
        crf,
        onProgress: (r) => setProgress(r),
      });
      const name = `${baseName(file.name)}-trimmed-${stamp()}.mp4`;
      await saveBlob(blob, name);
      setDone(
        `Saved ${name} (${formatBytes(blob.size)}). ${
          mode === "copy"
            ? "Copy mode: the start snapped to the nearest keyframe, so the opening moments are approximate."
            : "Precise mode: frame-accurate start/end."
        }`,
      );
    } catch {
      setError("Trimming failed. The file may use a codec this ffmpeg build can't decode, or memory ran out on a very large file.");
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  const runExtract = async () => {
    if (!file) return;
    setBusy("Extracting audio…");
    setProgress(null);
    setError(null);
    setDone(null);
    try {
      const blob = await extractAudio(file, {
        start: extractTrimmed ? start : 0,
        duration: extractTrimmed ? selDur : null,
        format: extractFormat,
        bitrateKbps: extractBitrate,
        onProgress: (r) => setProgress(r),
      });
      const name = `${baseName(file.name)}-audio-${stamp()}.${extractFormat}`;
      await saveBlob(blob, name);
      setDone(`Saved ${name} (${formatBytes(blob.size)}). Open it in Audio Trimmer to trim/polish further.`);
    } catch {
      setError("Audio extraction failed. This file may have no audio track, or ffmpeg couldn't decode it.");
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  if (!file) {
    return (
      <div className="space-y-5">
        <Dropzone
          accept="video/*,.mp4,.webm,.mov,.mkv,.avi"
          multiple={false}
          onFiles={(files) => {
            if (files[0]) void loadFile(files[0]);
          }}
          label="Drop a video to trim"
          hint="MP4, WebM, MOV, MKV… Processing runs locally with a bundled ffmpeg (WASM) — nothing uploads."
        />
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            ["Fast copy trim", "Stream-copy cuts in milliseconds for sharing/meme clipping. The start snaps to the nearest keyframe — the UI says so before you export."],
            ["Precise re-encode", "Frame-accurate start/end with quality control. Slower (single-thread WASM) — minutes for long clips, seconds for short ones."],
            ["Extract the audio", "Pull the soundtrack out as MP3/WAV, trimmed or full — then polish it in Audio Trimmer."],
            ["Offline & private", "The ffmpeg core is bundled in the app (that's why the installer is ~22 MB). No uploads, no CDN after install."],
          ].map(([t, d]) => (
            <div key={t} className="rounded-xl bg-slate-50 px-4 py-3">
              <h3 className="text-sm font-semibold text-slate-800">{t}</h3>
              <p className="mt-1 text-sm text-slate-600">{d}</p>
            </div>
          ))}
        </div>
        <ErrorBox message={error} />
      </div>
    );
  }

  const selPctStart = duration > 0 ? (start / duration) * 100 : 0;
  const selPctW = duration > 0 ? (selDur / duration) * 100 : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <GhostButton type="button" onClick={() => openRef.current?.click()} disabled={busy !== null}>
          <Upload className="h-4 w-4" aria-hidden /> Open video
        </GhostButton>
        <input
          ref={openRef}
          type="file"
          accept="video/*,.mp4,.webm,.mov,.mkv,.avi"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void loadFile(f);
            e.target.value = "";
          }}
        />
        <span className="min-w-0 truncate text-sm text-slate-600" title={file.name}>
          {file.name} · .{extOf(file.name)} · {formatBytes(file.size)}
          {duration > 0 ? ` · ${fmtTime(duration)}` : ""}
        </span>
      </div>

      {previewBroken ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">
          Your browser can't preview this container/codec — trimming still works (duration read by ffmpeg). The exported MP4 will preview normally.
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="space-y-3">
          {!previewBroken && videoUrl ? (
            <video
              ref={videoRef}
              src={videoUrl}
              controls
              playsInline
              className="w-full rounded-2xl bg-black"
              onLoadedMetadata={onLoadedMetadata}
              onError={() => void onVideoError()}
              onTimeUpdate={onTimeUpdate}
            />
          ) : (
            <div className="flex h-48 items-center justify-center rounded-2xl bg-slate-900 text-center text-sm text-slate-300">
              No preview for this format — trimming below still works.
            </div>
          )}

          {/* selection bar */}
          <div className="relative h-3 overflow-hidden rounded-full bg-slate-200" aria-hidden>
            <div className="absolute inset-y-0 bg-teal-500/70" style={{ left: `${selPctStart}%`, width: `${selPctW}%` }} />
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            <Field label="Start (seconds)">
              <TextInput type="number" min={0} max={duration} step={0.1} value={start.toFixed(2)} onChange={(e) => setStartInput(e.target.value)} aria-label="Trim start in seconds" />
            </Field>
            <Field label="End (seconds)">
              <TextInput type="number" min={0} max={duration} step={0.1} value={end.toFixed(2)} onChange={(e) => setEndInput(e.target.value)} aria-label="Trim end in seconds" />
            </Field>
            <div className="flex items-end gap-2 pb-1">
              <GhostButton type="button" onClick={playSelection} disabled={previewBroken}>
                <Play className="h-4 w-4" aria-hidden /> Play selection
              </GhostButton>
              <span className="text-sm text-slate-600">{fmtTime(selDur)} selected</span>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <SectionTitle>Trim</SectionTitle>
            <div className="flex flex-wrap gap-1.5">
              <ChipButton active={mode === "copy"} onClick={() => setMode("copy")}>Fast copy</ChipButton>
              <ChipButton active={mode === "reencode"} onClick={() => setMode("reencode")}>Precise re-encode</ChipButton>
            </div>
            {mode === "copy" ? (
              <p className="text-xs text-slate-500">
                Near-instant (spike: ~0.1 s). The start snaps to the nearest keyframe — the clip may begin a few seconds before your chosen time. Perfect for quick clips.
              </p>
            ) : (
              <>
                <Field label={`Quality (CRF ${crf} — lower = better)`}>
                  <input type="range" min={14} max={32} step={1} value={crf} aria-label="Re-encode quality CRF" className="w-full" onChange={(e) => setCrf(Number(e.target.value))} />
                </Field>
                <p className="text-xs text-slate-500">
                  Frame-accurate, but slower (single-thread WASM: roughly 9× slower than native ffmpeg). Short clips take seconds; long ones minutes.
                </p>
              </>
            )}
            <PrimaryButton type="button" onClick={() => void runTrim()} disabled={busy !== null || selDur < 0.05} className="w-full">
              <Scissors className="h-4 w-4" aria-hidden /> {busy ? busy : "Trim video (MP4)"}
            </PrimaryButton>
          </section>

          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <SectionTitle>Extract audio</SectionTitle>
            <Checkbox label="Only the trimmed selection" checked={extractTrimmed} onChange={setExtractTrimmed} />
            <div className="grid grid-cols-2 gap-2">
              <Field label="Format">
                <Select value={extractFormat} onChange={(e) => setExtractFormat(e.target.value as "mp3" | "wav")} aria-label="Extracted audio format">
                  <option value="mp3">MP3</option>
                  <option value="wav">WAV</option>
                </Select>
              </Field>
              {extractFormat === "mp3" ? (
                <Field label="Bitrate">
                  <Select value={extractBitrate} onChange={(e) => setExtractBitrate(Number(e.target.value))} aria-label="Extracted audio bitrate">
                    <option value={128}>128 kbps</option>
                    <option value={192}>192 kbps</option>
                    <option value={320}>320 kbps</option>
                  </Select>
                </Field>
              ) : null}
            </div>
            <GhostButton type="button" onClick={() => void runExtract()} disabled={busy !== null} className="w-full">
              <FileAudio className="h-4 w-4" aria-hidden /> {busy === "Extracting audio…" ? "Extracting…" : "Extract audio"}
            </GhostButton>
            <p className="text-xs text-slate-500">Then open it in Audio Trimmer to fade, normalize, or change speed.</p>
          </section>
        </div>
      </div>

      {busy ? (
        <div role="status" className="space-y-1.5">
          <p className="text-sm text-slate-600">
            {busy}
            {progress !== null ? ` — ${Math.round(progress * 100)}%` : " (first run loads the bundled ffmpeg engine, a few seconds)"}
          </p>
          <div className="h-2 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full bg-teal-600 transition-all" style={{ width: `${progress !== null ? progress * 100 : 8}%` }} />
          </div>
        </div>
      ) : null}

      <ErrorBox message={error} />
      <SuccessBox message={done} />
    </div>
  );
}
