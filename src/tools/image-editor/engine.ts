/**
 * Image Editor Lite engine — pure canvas/pixel operations.
 *
 * Pipeline model: the base canvas holds baked edits (brushes, crop, warp).
 * Adjustments are rendered on top at preview/export time (filter string +
 * pixel LUT stage + unsharp pass), overlays draw last. Nothing here touches
 * the network or the filesystem.
 */

export interface CurvePoint {
  x: number; // 0..255 input
  y: number; // 0..255 output
}

export interface Adjustments {
  exposure: number; // -2..2
  brightness: number; // -100..100
  contrast: number; // -100..100
  saturation: number; // -100..100
  vibrance: number; // -100..100
  temperature: number; // -100..100 (cool..warm)
  tint: number; // -100..100 (green..magenta)
  highlights: number; // -100..100
  shadows: number; // -100..100
  sharpen: number; // 0..100
  clarity: number; // -100..100
  sepia: number; // 0..100
  mono: boolean;
  monoR: number; // B&W channel weights 0..100
  monoG: number;
  monoB: number;
  inBlack: number; // levels: input black point 0..254
  inWhite: number; // levels: input white point 1..255
  gammaPct: number; // levels gamma * 100 (100 = neutral)
  outBlack: number;
  outWhite: number;
  curve: CurvePoint[];
}

export const DEFAULT_ADJUSTMENTS: Adjustments = {
  exposure: 0,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  vibrance: 0,
  temperature: 0,
  tint: 0,
  highlights: 0,
  shadows: 0,
  sharpen: 0,
  clarity: 0,
  sepia: 0,
  mono: false,
  monoR: 30,
  monoG: 59,
  monoB: 11,
  inBlack: 0,
  inWhite: 255,
  gammaPct: 100,
  outBlack: 0,
  outWhite: 255,
  curve: [
    { x: 0, y: 0 },
    { x: 255, y: 255 },
  ],
};

export function cloneAdjustments(adj: Adjustments): Adjustments {
  return {
    ...adj,
    curve: adj.curve.map((p) => ({ ...p })),
  };
}

export interface Point {
  x: number;
  y: number;
}

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

/** Combined Levels + master-curve lookup table (input value -> output value). */
export function buildLut(adj: Adjustments): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256);
  // Curve interpolation table first.
  const pts = [...adj.curve].sort((a, b) => a.x - b.x);
  const curveLut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v += 1) {
    if (pts.length === 0) {
      curveLut[v] = v;
      continue;
    }
    if (v <= pts[0].x) {
      curveLut[v] = pts[0].y;
      continue;
    }
    if (v >= pts[pts.length - 1].x) {
      curveLut[v] = pts[pts.length - 1].y;
      continue;
    }
    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i];
      const b = pts[i + 1];
      if (v >= a.x && v <= b.x) {
        const t = b.x === a.x ? 0 : (v - a.x) / (b.x - a.x);
        curveLut[v] = a.y + (b.y - a.y) * t;
        break;
      }
    }
  }
  const range = Math.max(1, adj.inWhite - adj.inBlack);
  const gammaExp = 100 / Math.max(5, adj.gammaPct);
  for (let v = 0; v < 256; v += 1) {
    let t = (v - adj.inBlack) / range;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    t = Math.pow(t, gammaExp);
    const leveled = adj.outBlack + t * (adj.outWhite - adj.outBlack);
    lut[v] = curveLut[clamp255(Math.round(leveled))];
  }
  return lut;
}

/** Pixel stage: LUT (levels+curve) → temperature/tint → vibrance → highlights/shadows → sepia → mono. */
export function applyPixelAdjustments(data: ImageData, adj: Adjustments): void {
  const lut = buildLut(adj);
  const px = data.data;
  const tempA = adj.temperature / 100;
  const tintA = adj.tint / 100;
  const vibA = adj.vibrance / 100;
  const shA = adj.shadows / 100;
  const hiA = adj.highlights / 100;
  const sepiaA = adj.sepia / 100;
  const monoSum = adj.monoR + adj.monoG + adj.monoB;
  const mR = monoSum > 0 ? adj.monoR / monoSum : 1 / 3;
  const mG = monoSum > 0 ? adj.monoG / monoSum : 1 / 3;
  const mB = monoSum > 0 ? adj.monoB / monoSum : 1 / 3;

  for (let i = 0; i < px.length; i += 4) {
    let r = lut[px[i]];
    let g = lut[px[i + 1]];
    let b = lut[px[i + 2]];

    // Temperature (warm/cool) and tint (magenta/green).
    r *= 1 + 0.22 * tempA;
    b *= 1 - 0.22 * tempA;
    g *= 1 + 0.14 * tintA;
    r *= 1 - 0.05 * tintA;
    b *= 1 - 0.05 * tintA;

    // Vibrance: saturation boost that backs off near already-saturated pixels.
    if (vibA !== 0) {
      const avg = (r + g + b) / 3;
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      const sat = mx > 0 ? (mx - mn) / mx : 0;
      const f = 1 + vibA * (1 - sat) * 0.9;
      r = avg + (r - avg) * f;
      g = avg + (g - avg) * f;
      b = avg + (b - avg) * f;
    }

    // Shadows/highlights: luminance-weighted lift/cut.
    if (shA !== 0 || hiA !== 0) {
      const lumN = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      const add = shA * 90 * (1 - lumN) * (1 - lumN) + hiA * 90 * lumN * lumN;
      r += add;
      g += add;
      b += add;
    }

    // Sepia blend (classic matrix).
    if (sepiaA > 0) {
      const sr = r * 0.393 + g * 0.769 + b * 0.189;
      const sg = r * 0.349 + g * 0.686 + b * 0.168;
      const sb = r * 0.272 + g * 0.534 + b * 0.131;
      r += (sr - r) * sepiaA;
      g += (sg - g) * sepiaA;
      b += (sb - b) * sepiaA;
    }

    // Monochrome channel mix.
    if (adj.mono) {
      const lum = r * mR + g * mG + b * mB;
      r = lum;
      g = lum;
      b = lum;
    }

    px[i] = r;
    px[i + 1] = g;
    px[i + 2] = b;
  }
}

/**
 * Unsharp pass built from a downscaled+upscaled blur (radius via divisor).
 * Positive strength sharpens, negative softens. `strength` ~ -1..2.
 */
export function applyUnsharp(target: HTMLCanvasElement, strength: number, divisor: number): void {
  if (strength === 0 || target.width < 4 || target.height < 4) return;
  const w = target.width;
  const h = target.height;
  const small = createCanvas(Math.max(1, Math.round(w / divisor)), Math.max(1, Math.round(h / divisor)));
  const sctx = small.getContext("2d");
  if (!sctx) return;
  sctx.imageSmoothingEnabled = true;
  sctx.drawImage(target, 0, 0, small.width, small.height);

  const blurred = createCanvas(w, h);
  const bctx = blurred.getContext("2d");
  if (!bctx) return;
  bctx.imageSmoothingEnabled = true;
  bctx.drawImage(small, 0, 0, w, h);

  const ctx = target.getContext("2d");
  if (!ctx) return;
  const src = ctx.getImageData(0, 0, w, h);
  const blur = bctx.getImageData(0, 0, w, h);
  const sp = src.data;
  const bp = blur.data;
  for (let i = 0; i < sp.length; i += 4) {
    sp[i] = sp[i] + (sp[i] - bp[i]) * strength;
    sp[i + 1] = sp[i + 1] + (sp[i + 1] - bp[i + 1]) * strength;
    sp[i + 2] = sp[i + 2] + (sp[i + 2] - bp[i + 2]) * strength;
  }
  ctx.putImageData(src, 0, 0);
}

export function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function cloneCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const c = createCanvas(source.width, source.height);
  const ctx = c.getContext("2d");
  ctx?.drawImage(source, 0, 0);
  return c;
}

export function cropCanvas(source: HTMLCanvasElement, x: number, y: number, w: number, h: number): HTMLCanvasElement {
  const c = createCanvas(w, h);
  const ctx = c.getContext("2d");
  ctx?.drawImage(source, x, y, w, h, 0, 0, w, h);
  return c;
}

export function rotateFlipCanvas(
  source: HTMLCanvasElement,
  angleDeg: number,
  flipX: boolean,
  flipY: boolean,
): HTMLCanvasElement {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const outW = Math.ceil(source.width * cos + source.height * sin);
  const outH = Math.ceil(source.width * sin + source.height * cos);
  const c = createCanvas(outW, outH);
  const ctx = c.getContext("2d");
  if (!ctx) return c;
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate(rad);
  ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
  ctx.drawImage(source, -source.width / 2, -source.height / 2);
  return c;
}

/* ---------------------------------- brushes ---------------------------------- */

export type BrushKind =
  | "clone"
  | "spot"
  | "dodge"
  | "burn"
  | "redeye"
  | "whiten"
  | "smooth"
  | "liquifyPush"
  | "liquifyPinch"
  | "liquifyBloat";

function circlePath(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
}

export function dodgeBurnDab(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  mode: "dodge" | "burn",
  opacity: number,
): void {
  ctx.save();
  ctx.globalCompositeOperation = "overlay";
  ctx.globalAlpha = Math.min(1, opacity * 0.55);
  ctx.fillStyle = mode === "dodge" ? "#ffffff" : "#000000";
  circlePath(ctx, x, y, size / 2);
  ctx.fill();
  ctx.restore();
}

export function cloneDab(
  ctx: CanvasRenderingContext2D,
  snapshot: HTMLCanvasElement,
  destX: number,
  destY: number,
  srcX: number,
  srcY: number,
  size: number,
  opacity: number,
): void {
  ctx.save();
  circlePath(ctx, destX, destY, size / 2);
  ctx.clip();
  ctx.globalAlpha = opacity;
  ctx.drawImage(
    snapshot,
    srcX - size / 2,
    srcY - size / 2,
    size,
    size,
    destX - size / 2,
    destY - size / 2,
    size,
    size,
  );
  ctx.restore();
}

/**
 * Apply a patch transform (blur/red-eye/whiten…) in a circular dab sampled
 * from `snapshot`, feathered by a radial alpha mask.
 */
export function dabPatch(
  baseCtx: CanvasRenderingContext2D,
  snapshot: HTMLCanvasElement,
  x: number,
  y: number,
  size: number,
  opacity: number,
  process: (outCtx: CanvasRenderingContext2D, srcPatch: HTMLCanvasElement) => void,
): void {
  const W = snapshot.width;
  const H = snapshot.height;
  const left = Math.max(0, Math.floor(x - size / 2));
  const top = Math.max(0, Math.floor(y - size / 2));
  const right = Math.min(W, Math.ceil(x + size / 2));
  const bottom = Math.min(H, Math.ceil(y + size / 2));
  const bw = right - left;
  const bh = bottom - top;
  if (bw <= 0 || bh <= 0) return;

  const srcPatch = createCanvas(bw, bh);
  srcPatch.getContext("2d")?.drawImage(snapshot, left, top, bw, bh, 0, 0, bw, bh);

  const outPatch = createCanvas(bw, bh);
  const octx = outPatch.getContext("2d");
  if (!octx) return;
  process(octx, srcPatch);

  // Feather the patch edge with a radial alpha mask centred on the dab.
  const grad = octx.createRadialGradient(x - left, y - top, size * 0.18, x - left, y - top, size / 2);
  grad.addColorStop(0, "rgba(0,0,0,1)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  octx.globalCompositeOperation = "destination-in";
  octx.fillStyle = grad;
  octx.fillRect(0, 0, bw, bh);
  octx.globalCompositeOperation = "source-over";

  baseCtx.save();
  baseCtx.globalAlpha = opacity;
  baseCtx.drawImage(outPatch, left, top);
  baseCtx.restore();
}

export function blurPatch(radiusPx: number): (outCtx: CanvasRenderingContext2D, src: HTMLCanvasElement) => void {
  return (outCtx, src) => {
    outCtx.filter = `blur(${radiusPx}px)`;
    outCtx.drawImage(src, 0, 0);
    outCtx.filter = "none";
  };
}

export function redeyePatch(outCtx: CanvasRenderingContext2D, src: HTMLCanvasElement): void {
  outCtx.drawImage(src, 0, 0);
  const img = outCtx.getImageData(0, 0, src.width, src.height);
  const px = img.data;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i];
    const g = px[i + 1];
    const b = px[i + 2];
    if (r > 80 && r > g * 1.35 && r > b * 1.2) {
      const dark = (r + g + b) / 3 * 0.4;
      px[i] = dark;
      px[i + 1] = dark;
      px[i + 2] = dark;
    }
  }
  outCtx.putImageData(img, 0, 0);
}

export function whitenPatch(outCtx: CanvasRenderingContext2D, src: HTMLCanvasElement): void {
  outCtx.drawImage(src, 0, 0);
  const img = outCtx.getImageData(0, 0, src.width, src.height);
  const px = img.data;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i];
    const g = px[i + 1];
    const b = px[i + 2];
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (lum > 90) {
      // Bright highlights only: pull toward white and desaturate (teeth/nails/glints).
      const t = Math.min(1, (lum - 90) / 165) * 0.6;
      px[i] = r + (Math.min(255, lum * 1.35) - r) * t;
      px[i + 1] = g + (Math.min(255, lum * 1.35) - g) * t;
      px[i + 2] = b + (Math.min(255, lum * 1.35) - b) * t;
    }
  }
  outCtx.putImageData(img, 0, 0);
}

export type LiquifyMode = "push" | "pinch" | "bloat";

/** Displace pixels inside a brush disc (sampled from the stroke-start snapshot, feathered at the edge). */
export function liquifyDab(
  baseCtx: CanvasRenderingContext2D,
  snapshot: HTMLCanvasElement,
  cx: number,
  cy: number,
  radius: number,
  mode: LiquifyMode,
  vec: Point,
  strength: number,
  opacity: number,
): void {
  const W = snapshot.width;
  const H = snapshot.height;
  const left = Math.max(0, Math.floor(cx - radius));
  const top = Math.max(0, Math.floor(cy - radius));
  const right = Math.min(W, Math.ceil(cx + radius));
  const bottom = Math.min(H, Math.ceil(cy + radius));
  const bw = right - left;
  const bh = bottom - top;
  if (bw <= 0 || bh <= 0 || radius <= 0) return;

  const sctx = snapshot.getContext("2d");
  if (!sctx) return;
  const srcData = sctx.getImageData(left, top, bw, bh);
  const outData = new ImageData(bw, bh);
  const sp = srcData.data;
  const op = outData.data;

  for (let py = 0; py < bh; py += 1) {
    for (let px = 0; px < bw; px += 1) {
      const gx = left + px;
      const gy = top + py;
      const dx = gx - cx;
      const dy = gy - cy;
      const dist = Math.hypot(dx, dy);
      let sx = gx;
      let sy = gy;
      if (dist < radius) {
        const fall = 1 - (dist / radius) * (dist / radius);
        const f = fall * fall;
        if (mode === "push") {
          sx = gx - vec.x * f * strength;
          sy = gy - vec.y * f * strength;
        } else if (mode === "pinch") {
          const pull = f * strength * 0.3;
          sx = gx + dx * pull;
          sy = gy + dy * pull;
        } else {
          const pushOut = f * strength * 0.3;
          sx = gx - dx * pushOut;
          sy = gy - dy * pushOut;
        }
      }
      const lx = Math.min(bw - 1, Math.max(0, Math.round(sx - left)));
      const ly = Math.min(bh - 1, Math.max(0, Math.round(sy - top)));
      const si = (ly * bw + lx) * 4;
      const di = (py * bw + px) * 4;
      op[di] = sp[si];
      op[di + 1] = sp[si + 1];
      op[di + 2] = sp[si + 2];
      op[di + 3] = sp[si + 3];
    }
  }

  const patch = createCanvas(bw, bh);
  const pctx = patch.getContext("2d");
  if (!pctx) return;
  pctx.putImageData(outData, 0, 0);
  const grad = pctx.createRadialGradient(cx - left, cy - top, radius * 0.35, cx - left, cy - top, radius);
  grad.addColorStop(0, "rgba(0,0,0,1)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  pctx.globalCompositeOperation = "destination-in";
  pctx.fillStyle = grad;
  pctx.fillRect(0, 0, bw, bh);
  pctx.globalCompositeOperation = "source-over";

  baseCtx.save();
  baseCtx.globalAlpha = opacity;
  baseCtx.drawImage(patch, left, top);
  baseCtx.restore();
}

/* ------------------------------- perspective ------------------------------- */

/** Homography mapping the unit square onto `quad` (tl, tr, br, bl). Returns 3x3 row-major matrix. */
function homographyUnitToQuad(quad: Point[]): number[] {
  const unit: Point[] = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  // Unknowns a,b,c,d,e,f,g,h with i=1. Two equations per correspondence.
  const rows: number[][] = [];
  for (let i = 0; i < 4; i += 1) {
    const { x, y } = unit[i];
    const { x: X, y: Y } = quad[i];
    rows.push([x, y, 1, 0, 0, 0, -x * X, -y * X, X]);
    rows.push([0, 0, 0, x, y, 1, -x * Y, -y * Y, Y]);
  }
  // Gaussian elimination with partial pivoting (8 unknowns).
  const n = 8;
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let r = col + 1; r < n; r += 1) {
      if (Math.abs(rows[r][col]) > Math.abs(rows[pivot][col])) pivot = r;
    }
    if (Math.abs(rows[pivot][col]) < 1e-12) continue;
    [rows[col], rows[pivot]] = [rows[pivot], rows[col]];
    const div = rows[col][col];
    for (let j = col; j <= n; j += 1) rows[col][j] /= div;
    for (let r = 0; r < n; r += 1) {
      if (r === col) continue;
      const factor = rows[r][col];
      if (factor === 0) continue;
      for (let j = col; j <= n; j += 1) rows[r][j] -= factor * rows[col][j];
    }
  }
  const sol = rows.map((r) => r[n]);
  return [sol[0], sol[1], sol[2], sol[3], sol[4], sol[5], sol[6], sol[7], 1];
}

function applyHomography(m: number[], x: number, y: number): Point {
  const den = m[6] * x + m[7] * y + m[8];
  return {
    x: (m[0] * x + m[1] * y + m[2]) / den,
    y: (m[3] * x + m[4] * y + m[5]) / den,
  };
}

function drawTriangle(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  s: [Point, Point, Point],
  d: [Point, Point, Point],
): void {
  const den = (s[1].x - s[0].x) * (s[2].y - s[0].y) - (s[2].x - s[0].x) * (s[1].y - s[0].y);
  if (Math.abs(den) < 1e-9) return;
  const a = ((d[1].x - d[0].x) * (s[2].y - s[0].y) - (d[2].x - d[0].x) * (s[1].y - s[0].y)) / den;
  const b = ((d[2].x - d[0].x) * (s[1].x - s[0].x) - (d[1].x - d[0].x) * (s[2].x - s[0].x)) / den;
  const c = ((d[1].y - d[0].y) * (s[2].y - s[0].y) - (d[2].y - d[0].y) * (s[1].y - s[0].y)) / den;
  const dd = ((d[2].y - d[0].y) * (s[1].x - s[0].x) - (d[1].y - d[0].y) * (s[2].x - s[0].x)) / den;
  const e = d[0].x - a * s[0].x - b * s[0].y;
  const f = d[0].y - c * s[0].x - dd * s[0].y;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(d[0].x, d[0].y);
  ctx.lineTo(d[1].x, d[1].y);
  ctx.lineTo(d[2].x, d[2].y);
  ctx.closePath();
  ctx.clip();
  ctx.setTransform(a, b, c, dd, e, f);
  ctx.drawImage(source, 0, 0);
  ctx.restore();
}

/**
 * Warp `source` so its four corners land on `quad` (tl, tr, br, bl in output pixels).
 * Output canvas is outW×outH; areas outside the quad stay transparent.
 */
export function warpQuad(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  quad: Point[],
  _outW: number,
  _outH: number,
): void {
  const m = homographyUnitToQuad(quad);
  const N = 40;
  const grid: Point[][] = [];
  for (let j = 0; j <= N; j += 1) {
    grid.push([]);
    for (let i = 0; i <= N; i += 1) {
      grid[j].push(applyHomography(m, i / N, j / N));
    }
  }
  const srcPt = (i: number, j: number): Point => ({ x: (i / N) * source.width, y: (j / N) * source.height });
  for (let j = 0; j < N; j += 1) {
    for (let i = 0; i < N; i += 1) {
      drawTriangle(
        ctx,
        source,
        [srcPt(i, j), srcPt(i + 1, j), srcPt(i + 1, j + 1)],
        [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1]],
      );
      drawTriangle(
        ctx,
        source,
        [srcPt(i, j), srcPt(i + 1, j + 1), srcPt(i, j + 1)],
        [grid[j][i], grid[j + 1][i + 1], grid[j + 1][i]],
      );
    }
  }
}
