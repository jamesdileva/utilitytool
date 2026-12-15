/**
 * Shared sample math for audio tools (Sprint 10 Audio Trimmer; reused later
 * by Sprint 11 video audio). Pure Float32Array operations — no DOM, no
 * AudioContext — so the logic is testable in isolation.
 */

export interface ProcessOpts {
  gainDb: number; // used when normalize is false
  normalize: boolean; // peak-normalize to -1 dBFS
  fadeInSec: number;
  fadeOutSec: number;
}

/** Linear gain for a dB value. */
export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

/** Peak absolute sample across channels in [startSec, endSec]. */
export function peakInRange(
  channels: Float32Array[],
  startSec: number,
  endSec: number,
  sampleRate: number,
): number {
  let peak = 0;
  const from = Math.max(0, Math.floor(startSec * sampleRate));
  const to = Math.min(channels[0]?.length ?? 0, Math.ceil(endSec * sampleRate));
  for (const data of channels) {
    const end = Math.min(to, data.length);
    for (let i = from; i < end; i += 1) {
      const a = Math.abs(data[i]);
      if (a > peak) peak = a;
    }
  }
  return peak;
}

/** Effective gain factor for an export/preview: normalize target −1 dBFS, else the dB slider. */
export function gainFactorFor(channels: Float32Array[], opts: ProcessOpts, sampleRate: number): number {
  if (!opts.normalize) return dbToLinear(opts.gainDb);
  const peak = peakInRange(channels, 0, (channels[0]?.length ?? 0) / sampleRate, sampleRate);
  if (peak <= 0) return 1;
  return Math.pow(10, -1 / 20) / peak;
}

function smoothstep(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

/**
 * Apply gain/normalize + fade envelopes to copies of the channel data.
 * Fades use a smoothstep curve and are clamped to the buffer duration.
 * Output samples are clamped to [-1, 1] (honest hard limiting — the UI warns
 * about clipping when gain pushes peaks over 0 dBFS).
 */
export function processSamples(
  channels: Float32Array[],
  sampleRate: number,
  opts: ProcessOpts,
): Float32Array[] {
  const gain = gainFactorFor(channels, opts, sampleRate);
  const total = channels[0]?.length ?? 0;
  const fadeInSamples = Math.min(total, Math.max(0, Math.round(opts.fadeInSec * sampleRate)));
  const fadeOutSamples = Math.min(total, Math.max(0, Math.round(opts.fadeOutSec * sampleRate)));

  return channels.map((input) => {
    const out = new Float32Array(input.length);
    for (let i = 0; i < input.length; i += 1) {
      let env = 1;
      if (fadeInSamples > 0 && i < fadeInSamples) env *= smoothstep(i / fadeInSamples);
      if (fadeOutSamples > 0 && i >= total - fadeOutSamples) {
        env *= smoothstep((total - 1 - i) / Math.max(1, fadeOutSamples - 1));
      }
      const v = input[i] * gain * env;
      out[i] = v > 1 ? 1 : v < -1 ? -1 : v;
    }
    return out;
  });
}

/** Approximate exported size in bytes (for the pre-export estimate). */
export function estimateBytes(
  durationSec: number,
  channels: number,
  sampleRate: number,
  format: "wav" | "mp3",
  bitrateKbps: number,
): number {
  if (format === "mp3") return Math.round((durationSec * bitrateKbps * 1000) / 8);
  return 44 + Math.round(durationSec * sampleRate * channels * 2);
}

/** "m:ss.t" clock formatting for editor readouts. */
export function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
}
