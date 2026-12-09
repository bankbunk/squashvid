import { useEffect, useRef } from 'react';

// Static V4 — Sandblasted Camera-Body Stipple (0 ongoing CPU, zero outer edge shadow)
const EMERALD_INTENSITY = 0.65;
const GRAIN_FEEL = 0.90;
const UI_MAX_WIDTH = 1240;
const MAX_CYL_SIN = 0.88; // ~62° cylindrical curvature (cos θ >= 0.475, zero edge aliasing)
const NOISE_SZ = 256;

const clamp = (v: number, lo = 0, hi = 1): number => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

function hash2(x: number, y: number, seed: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) * 2.3283064365386963e-10;
}

function vnoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm3(x: number, y: number, seed: number): number {
  return (
    vnoise(x, y, seed) * 0.5714 +
    vnoise(x * 2.07 + 13.1, y * 2.03 + 7.4, seed + 19) * 0.2857 +
    vnoise(x * 4.19 + 31.7, y * 4.11 + 19.2, seed + 43) * 0.1429
  );
}

// Interleaved Gradient Noise for anti-banding & blue-noise-like stipple
function ign(x: number, y: number): number {
  const v = 52.9829189 * ((0.06711056 * x + 0.00583715 * y) % 1);
  return v - Math.floor(v);
}

let cachedNoiseA: Float32Array | null = null;
let cachedNoiseB: Float32Array | null = null;

function getNoiseFields(): { noiseA: Float32Array; noiseB: Float32Array } {
  if (cachedNoiseA && cachedNoiseB) return { noiseA: cachedNoiseA, noiseB: cachedNoiseB };
  const noiseA = new Float32Array(NOISE_SZ * NOISE_SZ);
  const noiseB = new Float32Array(NOISE_SZ * NOISE_SZ);
  for (let y = 0; y < NOISE_SZ; y++) {
    for (let x = 0; x < NOISE_SZ; x++) {
      const nx = x / 32;
      const ny = y / 32;
      const wx = vnoise(nx + 4.2, ny + 1.7, 77) * 0.9;
      const wy = vnoise(nx + 9.8, ny + 6.3, 131) * 0.9;
      noiseA[y * NOISE_SZ + x] = fbm3(nx + wx, ny + wy, 29);
      noiseB[y * NOISE_SZ + x] = fbm3(x / 14, y / 14, 409);
    }
  }
  cachedNoiseA = noiseA;
  cachedNoiseB = noiseB;
  return { noiseA, noiseB };
}

export type BackdropTone = 'emerald' | 'amber' | 'rose';

interface TonePalette {
  under: [number, number, number];
  c0: [number, number, number];
  c1: [number, number, number];
  c2: [number, number, number];
}

const TONE_PALETTES: Record<BackdropTone, TonePalette> = {
  emerald: {
    under: [0, 17.5, 12.2],
    c0: [8, 115, 84],
    c1: [16, 185, 129],
    c2: [52, 211, 153],
  },
  amber: {
    under: [21.0, 12.0, 1.5],
    c0: [128, 76, 8],
    c1: [245, 158, 11],
    c2: [252, 211, 77],
  },
  rose: {
    under: [22.0, 4.5, 8.5],
    c0: [136, 22, 46],
    c1: [244, 63, 94],
    c2: [251, 113, 133],
  },
};

function paintStippleBackdrop(canvas: HTMLCanvasElement, w: number, h: number, tone: BackdropTone): void {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  const pal = TONE_PALETTES[tone] || TONE_PALETTES.emerald;
  const { noiseA, noiseB } = getNoiseFields();
  const cx = w * 0.5;
  const actualUiW = Math.min(UI_MAX_WIDTH, w - 32);
  const uiHalf = actualUiW * 0.5;
  const gutter = Math.max(0, cx - uiHalf);
  const overlap = Math.min(48, Math.max(18, gutter * 0.18));
  const shoulder = Math.max(w * 0.16, uiHalf - overlap);
  const flankW = Math.max(40, cx - shoulder);

  const uArr = new Float32Array(w);
  const arcArr = new Float32Array(w);
  const baseR = new Float32Array(w);
  const baseG = new Float32Array(w);
  const baseB = new Float32Array(w);
  const underK = new Float32Array(w);
  const darkK = new Float32Array(w);
  const darkAmt = new Float32Array(w);
  const emK = new Float32Array(w);

  const em = EMERALD_INTENSITY;
  const gr = GRAIN_FEEL;

  for (let x = 0; x < w; x++) {
    const d = Math.abs(x + 0.5 - cx);
    const cd = clamp(d / Math.max(1, shoulder), 0, 1);
    const cl = (1 - cd * cd) * 2.6;
    let u = 0;
    let cosT = 1;
    let arcX = 0;
    if (d > shoulder) {
      u = clamp((d - shoulder) / flankW, 0, 1);
      const s = u * MAX_CYL_SIN;
      cosT = Math.sqrt(1 - s * s);
      arcX = Math.asin(s) * flankW;
    }
    uArr[x] = u;
    arcArr[x] = arcX;
    const sh = Math.pow(cosT, 1.32);
    baseR[x] = lerp(2.0, 10.6, sh) + cl;
    baseG[x] = lerp(2.8, 12.6, sh) + cl;
    baseB[x] = lerp(4.2, 16.4, sh) + cl;
    underK[x] = Math.pow(u, 1.95) * em;
    darkK[x] = Math.pow(smoothstep(0.01, 0.85, u), 1.35) * (0.45 + 0.55 * gr);
    darkAmt[x] = 0.34 * smoothstep(0.02, 0.7, u);
    emK[x] = Math.pow(smoothstep(0.015, 0.98, u), 1.68) * (0.78 + 0.22 * em);
  }

  const img = ctx.createImageData(w, h);
  const buf = img.data;
  const grainScale = 0.65 + 0.35 * gr;

  for (let y = 0; y < h; y++) {
    const rowOff = y * w * 4;
    const rowNA = (((y * 0.26) | 0) & 255) * NOISE_SZ;
    const rowNB = (((y * 0.68) | 0) & 255) * NOISE_SZ;
    const sy = y * 0.85;
    const isy = sy | 0;

    for (let x = 0; x < w; x++) {
      const u = uArr[x];
      const dither = (ign(x, y) - 0.5) * 1.1;
      let r = baseR[x];
      let g = baseG[x];
      let b = baseB[x];

      if (u > 0.004) {
        const ax = arcArr[x];
        const isLeft = x < cx;
        const sideOff = isLeft ? 0 : 137;
        const nCloud = noiseA[rowNA + ((((ax * 0.28 + sideOff) | 0)) & 255)];
        const nPore = noiseB[rowNB + ((((ax * 0.75 + sideOff) | 0)) & 255)];

        const under = underK[x] * (0.35 + 0.75 * nCloud);
        r += under * pal.under[0];
        g += under * pal.under[1];
        b += under * pal.under[2];

        const sx = ax * 0.85;
        const bn = ign(sx, sy) * 0.54 + ign(sx * 0.5 + 17.3, sy * 0.5 + 31.7) * 0.24 + hash2(x, y, 733) * 0.22;
        if (bn < darkK[x] * (0.45 + 0.55 * nPore) * 0.55) {
          const keep = 1 - darkAmt[x];
          r *= keep;
          g *= keep;
          b *= keep;
        }

        const emDens = clamp(emK[x] * (0.28 + 0.62 * nCloud + 0.34 * nPore), 0, 0.88);
        const bn2 = ign(sx + 43.1, sy + 19.7) * 0.45 + hash2(sx | 0, isy, isLeft ? 277 : 859) * 0.55;
        if (bn2 < emDens) {
          const strength = clamp((emDens - bn2) / Math.max(0.18, emDens), 0, 1);
          const sparkle = hash2(x, y, 919);
          const alpha = clamp((0.10 + 0.52 * strength * (0.45 + 0.75 * sparkle)) * em * grainScale, 0, 0.82);
          let [cr, cg, cb] = pal.c0;
          if (sparkle > 0.88 && u > 0.28) {
            [cr, cg, cb] = pal.c2;
          } else if (sparkle > 0.48) {
            [cr, cg, cb] = pal.c1;
          }
          r += (cr - r) * alpha;
          g += (cg - g) * alpha;
          b += (cb - b) * alpha;
        }
      }

      const mg = (hash2(x, y, 401) - 0.5) * (2.5 + u * 4.5) * gr;
      const dr = r + mg * 0.85 + dither;
      const dg = g + mg + dither;
      const db = b + mg * 0.92 + dither;
      const idx = rowOff + x * 4;
      buf[idx] = dr <= 0 ? 0 : dr >= 255 ? 255 : dr;
      buf[idx + 1] = dg <= 0 ? 0 : dg >= 255 ? 255 : dg;
      buf[idx + 2] = db <= 0 ? 0 : db >= 255 ? 255 : db;
      buf[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
}

export function CylindricalBackdrop({
  tone = 'emerald',
  pulse = false,
}: {
  tone?: BackdropTone;
  pulse?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastBakedRef = useRef<{ w: number; h: number; tone: BackdropTone } | null>(null);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    let idleHandle: number | null = null;
    let initTimer: ReturnType<typeof setTimeout> | null = null;

    const bake = () => {
      const w = Math.max(1, Math.round(document.documentElement.clientWidth || window.innerWidth));
      const h = Math.max(1, Math.round(window.innerHeight));
      const prev = lastBakedRef.current;
      if (prev && prev.w === w && prev.h === h && prev.tone === tone) return;
      lastBakedRef.current = { w, h, tone };
      paintStippleBackdrop(el, w, h, tone);
    };

    if (lastBakedRef.current) {
      initTimer = setTimeout(bake, 0);
    } else if (typeof window.requestIdleCallback === 'function') {
      // Defer initial bake slightly so the first frames of the void splash never hitch
      idleHandle = window.requestIdleCallback(bake, { timeout: 600 });
    } else {
      initTimer = setTimeout(bake, 120);
    }

    const onResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(bake, 140);
    };

    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      window.removeEventListener('resize', onResize);
      if (resizeTimer) clearTimeout(resizeTimer);
      if (initTimer) clearTimeout(initTimer);
      if (idleHandle !== null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleHandle);
      }
    };
  }, [tone]);

  return (
    <canvas
      ref={canvasRef}
      className={`backdrop-canvas${pulse ? ' is-pulse' : ''}`}
      data-tone={tone}
      aria-hidden="true"
    />
  );
}
