import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, Play, Repeat, Square, Upload } from "lucide-react";
import { Dropzone } from "../../components/Dropzone";
import { Checkbox, ChipButton, ErrorBox, Field, GhostButton, PrimaryButton, SectionTitle, Select, SuccessBox, TextInput } from "../../components/ui";
import { dbToLinear, estimateBytes, formatClock, peakInRange, processSamples } from "../../lib/audio";
import { saveBlob } from "../../lib/download";
import { formatBytes, extOf, baseName, stamp } from "../../lib/files";
import { computePeaks } from "./peaks";
import { encodeWav } from "./wav";

const MAX_FILE_BYTES = 200 * 1024 * 1024;

interface FileInfo {
  name: string;
  size: number;
}

function floatToInt16(data: Float32Array, from: number, to: number): Int16Array {
  const out = new Int16Array(to - from);
  for (let i = from; i < to; i += 1) {
    const v = Math.max(-1, Math.min(1, data[i]));
    out[i - from] = Math.round(v * 32767);
  }
  return out;
}

export default function AudioTrimmer() {
  const [buffer, setBuffer] = useState<AudioBuffer | null>(null);
  const [fileInfo, setFileInfo] = useState<FileInfo | null>(null);
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const [fadeIn, setFadeIn] = useState(0);
  const [fadeOut, setFadeOut] = useState(0);
  const [gainDb, setGainDb] = useState(0);
  const [normalize, setNormalize] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [loopSelection, setLoopSelection] = useState(false);
  const [format, setFormat] = useState<"wav" | "mp3">("wav");
  const [mp3Bitrate, setMp3Bitrate] = useState(192);
  const [playing, setPlaying] = useState<"selection" | "full" | null>(null);
  const [playhead, setPlayhead] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const playTokenRef = useRef(0);
  const startedRef = useRef<{ ctxTime: number; offset: number; rate: number; from: number; to: number } | null>(null);
  const dragRef = useRef<"start" | "end" | "new" | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const openRef = useRef<HTMLInputElement>(null);

  const duration = buffer?.duration ?? 0;
  const peaks = useMemo(() => (buffer ? computePeaks(buffer, 1000) : []), [buffer]);
  const selectionDur = Math.max(0, selection.end - selection.start);
  const outputDur = selectionDur / speed;
  const channels = buffer ? Math.min(2, buffer.numberOfChannels) : 2;
  const estimate = buffer ? estimateBytes(outputDur, channels, buffer.sampleRate, format, mp3Bitrate) : 0;

  const selectionPeak = useMemo(() => {
    if (!buffer || selectionDur <= 0) return 0;
    const datas: Float32Array[] = [];
    for (let c = 0; c < buffer.numberOfChannels; c += 1) datas.push(buffer.getChannelData(c));
    return peakInRange(datas, selection.start, selection.end, buffer.sampleRate);
  }, [buffer, selection, selectionDur]);
  const willClip = !normalize && selectionPeak * dbToLinear(gainDb) > 1;

  /* --------------------------------- playback --------------------------------- */

  const ensureContext = (): AudioContext => {
    if (!audioCtxRef.current) audioCtxRef.current = new AudioContext();
    if (audioCtxRef.current.state === "suspended") void audioCtxRef.current.resume();
    return audioCtxRef.current;
  };

  const stopPlayback = useCallback(() => {
    playTokenRef.current += 1;
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    try {
      sourceRef.current?.stop();
    } catch { /* already stopped */ }
    sourceRef.current = null;
    startedRef.current = null;
    setPlaying(null);
  }, []);

  useEffect(() => {
    return () => {
      playTokenRef.current += 1;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      try { sourceRef.current?.stop(); } catch { /* noop */ }
      void audioCtxRef.current?.close();
    };
  }, []);

  const play = (kind: "selection" | "full") => {
    if (!buffer) return;
    stopPlayback();
    const ctx = ensureContext();
    const from = kind === "selection" ? selection.start : 0;
    const to = kind === "selection" ? selection.end : buffer.duration;
    const segDur = Math.max(0.01, to - from);
    const looping = kind === "selection" && loopSelection;

    const gainFactor = normalize
      ? selectionPeak > 0
        ? Math.pow(10, -1 / 20) / selectionPeak
        : 1
      : dbToLinear(gainDb);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = speed;
    const gain = ctx.createGain();
    const t0 = ctx.currentTime + 0.06;
    const heardDur = segDur / speed;
    if (looping) {
      gain.gain.setValueAtTime(gainFactor, t0);
      src.loop = true;
      src.loopStart = from;
      src.loopEnd = to;
    } else {
      const fi = Math.min(fadeIn, heardDur);
      const fo = Math.min(fadeOut, heardDur);
      gain.gain.setValueAtTime(fi > 0.01 ? 0 : gainFactor, t0);
      if (fi > 0.01) gain.gain.linearRampToValueAtTime(gainFactor, t0 + fi);
      if (fo > 0.01) {
        gain.gain.setValueAtTime(gainFactor, t0 + Math.max(0, heardDur - fo));
        gain.gain.linearRampToValueAtTime(0, t0 + heardDur);
      }
    }
    src.connect(gain);
    gain.connect(ctx.destination);
    sourceRef.current = src;
    const token = playTokenRef.current;
    startedRef.current = { ctxTime: t0, offset: from, rate: speed, from, to };
    setPlaying(kind);
    setPlayhead(from);
    src.onended = () => {
      if (playTokenRef.current === token) stopPlayback();
    };
    src.start(t0, from, looping ? undefined : segDur);

    const tick = () => {
      if (playTokenRef.current !== token) return;
      const st = startedRef.current;
      if (st && ctx) {
        const elapsed = Math.max(0, ctx.currentTime - st.ctxTime) * st.rate;
        let pos = st.offset + elapsed;
        if (pos >= st.to) pos = looping ? st.from + ((pos - st.from) % Math.max(0.01, st.to - st.from)) : st.to;
        setPlayhead(pos);
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  /* ------------------------------- waveform draw ------------------------------- */

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !buffer) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const W = canvas.width;
    const H = canvas.height;
    const mid = H / 2;
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, W, H);

    const selX0 = (selection.start / duration) * W;
    const selX1 = (selection.end / duration) * W;
    ctx.fillStyle = "rgba(148,163,184,0.18)";
    ctx.fillRect(0, 0, selX0, H);
    ctx.fillRect(selX1, 0, W - selX1, H);

    ctx.strokeStyle = "rgba(148,163,184,0.35)";
    ctx.beginPath();
    ctx.moveTo(0, mid);
    ctx.lineTo(W, mid);
    ctx.stroke();

    const colW = W / Math.max(1, peaks.length);
    peaks.forEach((p, i) => {
      const x = i * colW;
      const inside = x >= selX0 && x <= selX1;
      ctx.strokeStyle = inside ? "#2dd4bf" : "#64748b";
      ctx.lineWidth = Math.max(1, colW * 0.72);
      ctx.beginPath();
      ctx.moveTo(x + colW / 2, mid - p.max * mid * 0.92);
      ctx.lineTo(x + colW / 2, mid - p.min * mid * 0.92);
      ctx.stroke();
    });

    // Selection handles
    ctx.fillStyle = "#f8fafc";
    for (const hx of [selX0, selX1]) {
      ctx.fillRect(hx - 1.5, 0, 3, H);
      ctx.beginPath();
      ctx.arc(hx, 14, 6, 0, Math.PI * 2);
      ctx.arc(hx, H - 14, 6, 0, Math.PI * 2);
      ctx.fill();
    }

    if (playing) {
      const px = (playhead / duration) * W;
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, H);
      ctx.stroke();
    }
  }, [buffer, peaks, selection, duration, playhead, playing]);

  const fracToSec = (e: React.PointerEvent<HTMLCanvasElement>): number => {
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    return frac * duration;
  };

  const onCanvasDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!buffer) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = (e.clientX - rect.left) / rect.width;
    const nearStart = Math.abs(frac - selection.start / duration) * rect.width < 12;
    const nearEnd = Math.abs(frac - selection.end / duration) * rect.width < 12;
    const sec = fracToSec(e);
    if (nearStart) dragRef.current = "start";
    else if (nearEnd) dragRef.current = "end";
    else {
      dragRef.current = "new";
      setSelection({ start: sec, end: Math.min(duration, sec + 0.05) });
    }
  };

  const onCanvasMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const mode = dragRef.current;
    if (!mode || !buffer) return;
    const sec = fracToSec(e);
    if (mode === "start") setSelection((s) => ({ ...s, start: Math.min(sec, s.end - 0.05) }));
    else if (mode === "end") setSelection((s) => ({ ...s, end: Math.max(sec, s.start + 0.05) }));
    else setSelection((s) => ({ start: Math.min(s.start, sec), end: Math.max(s.end, sec) }));
  };

  const onCanvasUp = () => {
    if (dragRef.current === "new") {
      setSelection((s) => (s.end - s.start < 0.05 ? { start: s.start, end: Math.min(duration, s.start + 0.05) } : s));
    }
    dragRef.current = null;
  };

  /* ---------------------------------- loading --------------------------------- */

  const loadFile = async (file: File) => {
    setError(null);
    setDone(null);
    stopPlayback();
    if (file.size > MAX_FILE_BYTES) {
      setError(`"${file.name}" is ${formatBytes(file.size)} — too large to decode safely in memory here (limit 200 MB). Trim/compress it elsewhere first, or split it.`);
      return;
    }
    try {
      const ctx = ensureContext();
      const arr = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arr.slice(0));
      setBuffer(decoded);
      setFileInfo({ name: file.name, size: file.size });
      setSelection({ start: 0, end: decoded.duration });
      setFadeIn(0);
      setFadeOut(0);
      setGainDb(0);
      setNormalize(false);
      setSpeed(1);
      setPlayhead(0);
      setDone(`Loaded ${file.name} — ${formatClock(decoded.duration)}, ${decoded.numberOfChannels === 1 ? "mono" : decoded.numberOfChannels === 2 ? "stereo" : `${decoded.numberOfChannels} channels`}, ${decoded.sampleRate} Hz. Drag on the waveform to select what to keep.`);
    } catch {
      setError(`Couldn't decode "${file.name}". It may be corrupted, or a codec this browser doesn't support (common for some FLAC/Opus-in-MP4 files).`);
      setBuffer(null);
      setFileInfo(null);
    }
  };

  /* ---------------------------------- export ---------------------------------- */

  const renderEdited = async (): Promise<{ channels: Float32Array[]; sampleRate: number }> => {
    if (!buffer) throw new Error("No audio loaded.");
    const selDur = selection.end - selection.start;
    if (selDur < 0.05) throw new Error("Selection is too short — drag a longer region on the waveform.");
    const outRate = format === "mp3"
      ? Math.min(48000, Math.max(8000, buffer.sampleRate))
      : buffer.sampleRate;
    const outCh = Math.min(2, buffer.numberOfChannels);
    const outDur = selDur / speed;
    const offline = new OfflineAudioContext(outCh, Math.max(1, Math.ceil(outDur * outRate)), outRate);
    const src = offline.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = speed;
    src.connect(offline.destination);
    src.start(0, selection.start, selDur);
    const rendered = await offline.startRendering();
    const datas: Float32Array[] = [];
    for (let c = 0; c < rendered.numberOfChannels; c += 1) datas.push(rendered.getChannelData(c));
    const processed = processSamples(datas, rendered.sampleRate, {
      gainDb,
      normalize,
      fadeInSec: fadeIn,
      fadeOutSec: fadeOut,
    });
    return { channels: processed, sampleRate: rendered.sampleRate };
  };

  const exportAudio = async () => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const { channels: processed, sampleRate } = await renderEdited();
      const stem = baseName(fileInfo?.name ?? "audio");
      let blob: Blob;
      let name: string;
      if (format === "wav") {
        blob = encodeWav(processed, sampleRate);
        name = `${stem}-trimmed-${stamp()}.wav`;
      } else {
        const { Mp3Encoder } = await import("@breezystack/lamejs");
        const enc = new Mp3Encoder(processed.length, sampleRate, mp3Bitrate);
        const parts: Uint8Array[] = [];
        const CHUNK = 16384;
        const total = processed[0].length;
        for (let i = 0; i < total; i += CHUNK) {
          const to = Math.min(total, i + CHUNK);
          const left = floatToInt16(processed[0], i, to);
          if (processed.length > 1) {
            parts.push(new Uint8Array(enc.encodeBuffer(left, floatToInt16(processed[1], i, to))));
          } else {
            parts.push(new Uint8Array(enc.encodeBuffer(left)));
          }
        }
        parts.push(new Uint8Array(enc.flush()));
        blob = new Blob(parts as BlobPart[], { type: "audio/mpeg" });
        name = `${stem}-trimmed-${stamp()}.mp3`;
      }
      await saveBlob(blob, name);
      setDone(`Saved ${name} — ${formatClock(outputDur)} of audio (${formatBytes(blob.size)}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed. The file may be too large for one pass — try a shorter selection.");
    } finally {
      setBusy(false);
    }
  };

  const setStartInput = (v: string) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return;
    setSelection((s) => ({ ...s, start: Math.min(Math.max(0, n), s.end - 0.05) }));
  };
  const setEndInput = (v: string) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return;
    setSelection((s) => ({ ...s, end: Math.max(Math.min(duration, n), s.start + 0.05) }));
  };

  /* ------------------------------------ UI ------------------------------------ */

  if (!buffer) {
    return (
      <div className="space-y-5">
        <Dropzone
          accept="audio/*,.wav,.mp3,.ogg,.m4a,.flac"
          multiple={false}
          onFiles={(files) => {
            if (files[0]) void loadFile(files[0]);
          }}
          label="Drop an audio file to trim"
          hint="WAV, MP3, OGG, M4A. Decoded entirely on your device — nothing is uploaded."
        />
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            ["Trim to the good part", "Drag on the waveform (or type start/end seconds) to keep exactly the section you want."],
            ["Polish it", "Fade in/out, gain or normalize to −1 dBFS, and tape-style speed changes (0.5×–2×) before you export."],
            ["Shareable exports", "Lossless WAV for keeping, MP3 (128/192/320 kbps) for sending. Sizes are estimated before you export."],
            ["Private by design", "Decoding and rendering happen locally with WebAudio — voice notes and recordings never leave the machine."],
          ].map(([t, d]) => (
            <div key={t} className="rounded-xl bg-slate-50 px-4 py-3">
              <h3 className="text-sm font-semibold text-slate-800">{t}</h3>
              <p className="mt-1 text-sm text-slate-600">{d}</p>
            </div>
          ))}
        </div>
        <ErrorBox message={error} />
        <SuccessBox message={done} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <GhostButton type="button" onClick={() => openRef.current?.click()}>
          <Upload className="h-4 w-4" aria-hidden /> Open audio
        </GhostButton>
        <input
          ref={openRef}
          type="file"
          accept="audio/*,.wav,.mp3,.ogg,.m4a,.flac"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void loadFile(f);
            e.target.value = "";
          }}
        />
        <span className="min-w-0 truncate text-sm text-slate-600" title={fileInfo?.name}>
          {fileInfo?.name} · {formatClock(duration)} · {buffer.sampleRate} Hz · {buffer.numberOfChannels === 1 ? "mono" : `${buffer.numberOfChannels} ch`}
          {fileInfo ? ` · ${formatBytes(fileInfo.size)}` : ""}
        </span>
      </div>

      {/* waveform */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <SectionTitle>Waveform — drag to select, drag the ends to adjust</SectionTitle>
        <canvas
          ref={canvasRef}
          width={1200}
          height={220}
          className="block h-[180px] w-full cursor-crosshair touch-none rounded-lg"
          onPointerDown={onCanvasDown}
          onPointerMove={onCanvasMove}
          onPointerUp={onCanvasUp}
          aria-label="Audio waveform. Drag to select the part to keep."
        />
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <Field label="Start (seconds)">
            <TextInput type="number" min={0} max={duration} step={0.1} value={selection.start.toFixed(2)} onChange={(e) => setStartInput(e.target.value)} aria-label="Trim start in seconds" />
          </Field>
          <Field label="End (seconds)">
            <TextInput type="number" min={0} max={duration} step={0.1} value={selection.end.toFixed(2)} onChange={(e) => setEndInput(e.target.value)} aria-label="Trim end in seconds" />
          </Field>
          <div className="flex items-end pb-1 text-sm text-slate-600">
            Selection {formatClock(selectionDur)} → export {formatClock(outputDur)} (~{formatBytes(estimate)})
          </div>
        </div>
      </div>

      {/* preview transport */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        {playing ? (
          <PrimaryButton type="button" onClick={stopPlayback}>
            <Square className="h-4 w-4" aria-hidden /> Stop
          </PrimaryButton>
        ) : (
          <>
            <PrimaryButton type="button" onClick={() => play("selection")}>
              <Play className="h-4 w-4" aria-hidden /> Play selection
            </PrimaryButton>
            <GhostButton type="button" onClick={() => play("full")}>
              <Play className="h-4 w-4" aria-hidden /> Play full
            </GhostButton>
          </>
        )}
        <Checkbox label="Loop selection" checked={loopSelection} onChange={setLoopSelection} />
        <span className="text-xs text-slate-500">
          Preview uses your gain/fade/speed settings{loopSelection ? " (fades pause while looping)" : ""}.
        </span>
        <span className="ml-auto font-mono text-sm text-slate-600" aria-live="polite">
          {formatClock(playhead)} / {formatClock(duration)}
        </span>
      </div>

      {/* edits */}
      <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2">
        <div className="space-y-3">
          <SectionTitle>Fades</SectionTitle>
          <Field label={`Fade in (${fadeIn.toFixed(1)}s)`}>
            <input type="range" min={0} max={5} step={0.1} value={fadeIn} aria-label="Fade in seconds" className="w-full" onChange={(e) => setFadeIn(Number(e.target.value))} />
          </Field>
          <Field label={`Fade out (${fadeOut.toFixed(1)}s)`}>
            <input type="range" min={0} max={5} step={0.1} value={fadeOut} aria-label="Fade out seconds" className="w-full" onChange={(e) => setFadeOut(Number(e.target.value))} />
          </Field>
        </div>
        <div className="space-y-3">
          <SectionTitle>Volume</SectionTitle>
          <div className="flex gap-1.5">
            <ChipButton active={!normalize} onClick={() => setNormalize(false)}>Gain slider</ChipButton>
            <ChipButton active={normalize} onClick={() => setNormalize(true)}>Normalize −1 dB</ChipButton>
          </div>
          <Field label={`Gain (${gainDb > 0 ? "+" : ""}${gainDb} dB)`}>
            <input type="range" min={-24} max={12} step={1} value={gainDb} disabled={normalize} aria-label="Gain in decibels" className="w-full" onChange={(e) => setGainDb(Number(e.target.value))} />
          </Field>
          {willClip ? (
            <p className="text-xs font-medium text-red-700" role="alert">
              Heads-up: this gain pushes peaks past 0 dBFS — loud parts will clip. Normalize avoids that.
            </p>
          ) : null}
          <Field label={`Speed (${speed.toFixed(2)}×, pitch follows)`}>
            <input type="range" min={0.5} max={2} step={0.05} value={speed} aria-label="Playback speed" className="w-full" onChange={(e) => setSpeed(Number(e.target.value))} />
          </Field>
        </div>
      </div>

      {/* export */}
      <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <Field label="Export format">
          <Select value={format} onChange={(e) => setFormat(e.target.value as "wav" | "mp3")} aria-label="Export format">
            <option value="wav">WAV (lossless)</option>
            <option value="mp3">MP3 (small)</option>
          </Select>
        </Field>
        {format === "mp3" ? (
          <Field label="MP3 bitrate">
            <Select value={mp3Bitrate} onChange={(e) => setMp3Bitrate(Number(e.target.value))} aria-label="MP3 bitrate">
              <option value={128}>128 kbps</option>
              <option value={192}>192 kbps</option>
              <option value={320}>320 kbps</option>
            </Select>
          </Field>
        ) : null}
        <PrimaryButton type="button" onClick={() => void exportAudio()} disabled={busy || selectionDur < 0.05}>
          <Download className="h-4 w-4" aria-hidden /> {busy ? "Rendering…" : `Export ${format.toUpperCase()} (~${formatBytes(estimate)})`}
        </PrimaryButton>
        <span className="flex items-center gap-1 text-xs text-slate-500">
          <Repeat className="h-3.5 w-3.5" aria-hidden />
          Speed changes pitch (tape-style). MP3 is lossy; WAV keeps full quality.
        </span>
      </div>

      <p className="text-xs text-slate-500">
        Input hint: {extOf(fileInfo?.name ?? "")} · Decoding happens locally; files over 200 MB are refused to protect memory. Long files render in one pass — a 10-minute export can take a few seconds.
      </p>

      <ErrorBox message={error} />
      <SuccessBox message={done} />
    </div>
  );
}
