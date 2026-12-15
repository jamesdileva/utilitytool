import { DEFAULT_ADJUSTMENTS, type Adjustments } from "./engine";

export interface Preset {
  id: string;
  name: string;
  description: string;
  /** Full adjustment replacement (merged over defaults) so Reset == this preset exactly. */
  adj: Adjustments;
}

function preset(id: string, name: string, description: string, patch: Partial<Adjustments>): Preset {
  return {
    id,
    name,
    description,
    adj: { ...DEFAULT_ADJUSTMENTS, curve: DEFAULT_ADJUSTMENTS.curve.map((p) => ({ ...p })), ...patch },
  };
}

const S_CURVE = [
  { x: 0, y: 0 },
  { x: 64, y: 48 },
  { x: 128, y: 128 },
  { x: 192, y: 208 },
  { x: 255, y: 255 },
];

export const PRESETS: Preset[] = [
  preset("vivid", "Vivid Pop", "Saturated, punchy travel-photo look", {
    saturation: 32,
    vibrance: 38,
    contrast: 14,
    exposure: 0.1,
    sharpen: 25,
    clarity: 12,
    curve: S_CURVE,
  }),
  preset("matte", "Matte Fade", "Soft lifted blacks, gentle haze", {
    brightness: 6,
    contrast: -16,
    saturation: -16,
    highlights: 30,
    shadows: 38,
    sepia: 8,
    curve: [
      { x: 0, y: 26 },
      { x: 128, y: 126 },
      { x: 255, y: 248 },
    ],
  }),
  preset("warm-film", "Warm Film", "Golden-hour film warmth and grain-free glow", {
    temperature: 38,
    sepia: 26,
    saturation: 6,
    contrast: 6,
    highlights: 12,
  }),
  preset("cool", "Cool Clean", "Crisp cool tones for product shots", {
    temperature: -34,
    saturation: -6,
    contrast: 8,
    highlights: 10,
    sharpen: 18,
  }),
  preset("portrait", "Portrait Soft", "Gentle lift, softened contrast for faces", {
    shadows: 28,
    highlights: -12,
    saturation: -4,
    vibrance: 14,
    temperature: 10,
    clarity: -8,
  }),
  preset("mono", "Mono", "Black & white with channel-mix control", {
    mono: true,
    monoR: 30,
    monoG: 59,
    monoB: 11,
    contrast: 18,
    brightness: 4,
    sharpen: 12,
  }),
  preset("sepia-vintage", "Sepia Vintage", "Old-print warmth, faded contrast", {
    sepia: 62,
    temperature: 16,
    contrast: -8,
    saturation: -14,
    brightness: 4,
  }),
];
