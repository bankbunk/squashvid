import { useEffect, useId, useMemo, useRef } from 'react';

type LoaderVariant = 0 | 1 | 2 | 3;

const LAST_LOADER_KEY = 'squash_last_loader_v1';
const BASE_BARS = [
  { y: 7, hl: 9 },
  { y: 12, hl: 5 },
  { y: 17, hl: 2 },
] as const;

const RIBBON_FILLET = 5.0;
const PERIODS_MS: Record<LoaderVariant, number> = {
  0: 3000, // Tri-Axis Rotor
  1: 2600, // Hydraulic Cascade
  2: 3000, // Cinema Aperture
  3: 3100, // Ribbon Orbit
};

const clamp = (v: number, lo = 0, hi = 1): number => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smoothstep = (t: number): number => t * t * (3 - 2 * t);
const easeInOutCubic = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeInOutQuint = (t: number): number =>
  t < 0.5 ? 16 * t * t * t * t * t : 1 - Math.pow(-2 * t + 2, 5) / 2;
const seg = (p: number, a: number, b: number): number => clamp((p - a) / (b - a), 0, 1);

function unitSpeedTravel(u: number, total: number, f = RIBBON_FILLET): number {
  if (u <= 0) return 0;
  const dur = total + f;
  if (u >= dur) return total;
  if (u < f) return (u * u) / (2 * f);
  if (u > total) {
    const r = dur - u;
    return total - (r * r) / (2 * f);
  }
  return u - f * 0.5;
}

interface CompiledTrack {
  pts: Array<[number, number]>;
  cum: number[];
  total: number;
  len: number;
  ringLen: number;
  entryEnd: number;
  exitStart: number;
  launch: number;
  travel: number;
}

interface RibbonData {
  tracks: CompiledTrack[];
  maxFinish: number;
}

let cachedRibbonData: RibbonData | null = null;

function getRibbonData(): RibbonData {
  if (cachedRibbonData) return cachedRibbonData;
  const R = 8.6;
  const CX = 12;
  const CY = 12;
  const rad = (d: number) => (d * Math.PI) / 180;
  const pt = (d: number): [number, number] => [
    CX + R * Math.sin(rad(d)),
    CY - R * Math.cos(rad(d)),
  ];
  const tan = (d: number): [number, number] => [Math.cos(rad(d)), Math.sin(rad(d))];
  const bez = (
    p0: [number, number],
    p1: [number, number],
    p2: [number, number],
    p3: [number, number],
    n = 48,
  ): Array<[number, number]> =>
    Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n;
      const u = 1 - t;
      return [
        u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
        u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
      ];
    });
  const arc = (d0: number, d1: number, n = 260): Array<[number, number]> =>
    Array.from({ length: n + 1 }, (_, i) => pt(d0 + ((d1 - d0) * i) / n));
  const linePts = (a: [number, number], b: [number, number], n = 24): Array<[number, number]> =>
    Array.from({ length: n + 1 }, (_, i) => [
      a[0] + ((b[0] - a[0]) * i) / n,
      a[1] + ((b[1] - a[1]) * i) / n,
    ]);
  const polyLen = (pts: Array<[number, number]>): number =>
    pts.reduce((acc, p, i) => (i ? acc + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);

  const compile = (segs: Array<Array<[number, number]>>) => {
    const pts: Array<[number, number]> = [];
    for (const s of segs) {
      for (let i = 0; i < s.length; i++) {
        if (pts.length && Math.hypot(pts[pts.length - 1][0] - s[i][0], pts[pts.length - 1][1] - s[i][1]) < 1e-6) {
          continue;
        }
        pts.push(s[i]);
      }
    }
    const cum = [0];
    for (let i = 1; i < pts.length; i++) {
      cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    }
    return { pts, cum, total: cum[cum.length - 1] };
  };

  const pIn0 = pt(100);
  const tIn0 = tan(100);
  const pOut0 = pt(260);
  const tOut0 = tan(260);
  const bIn0 = bez([21, 7], [22.6, 7], [pIn0[0] - tIn0[0] * 2.8, pIn0[1] - tIn0[1] * 2.8], pIn0);
  const bOut0 = bez(pOut0, [pOut0[0] + tOut0[0] * 2.8, pOut0[1] + tOut0[1] * 2.8], [1.4, 7], [3, 7]);

  const pIn1 = pt(120);
  const tIn1 = tan(120);
  const pOut1 = pt(240);
  const tOut1 = tan(240);
  const bIn1 = bez([17, 12], [19.3, 12], [pIn1[0] - tIn1[0] * 2.5, pIn1[1] - tIn1[1] * 2.5], pIn1);
  const bOut1 = bez(pOut1, [pOut1[0] + tOut1[0] * 2.5, pOut1[1] + tOut1[1] * 2.5], [4.7, 12], [7, 12]);

  const pIn2 = pt(265);
  const tIn2 = tan(265);
  const pOut2 = pt(95);
  const tOut2 = tan(95);
  const bIn2 = bez([10, 17], [6.6, 17], [pIn2[0] - tIn2[0] * 3.4, pIn2[1] - tIn2[1] * 3.4], pIn2);
  const bOut2 = bez(pOut2, [pOut2[0] + tOut2[0] * 3.4, pOut2[1] + tOut2[1] * 3.4], [17.4, 17], [14, 17]);

  const e0 = polyLen(bIn0);
  const e1 = polyLen(bIn1);
  const e2 = polyLen(bIn2);
  const x1 = polyLen(bOut1);
  const x2 = polyLen(bOut2);
  const third = (2 * Math.PI * R) / 3;
  const ringLen = 10.4;
  const launch0 = 0;
  const launch1 = rad(120 - 100) * R + (e0 - e1) + third;
  const launch2 = rad(265 - 100 - 120) * R + (e0 - e2);

  const t0 = compile([linePts([3, 7], [21, 7]), bIn0, arc(100, 260 + 360 * 2), bOut0, linePts([3, 7], [21, 7])]);
  const t1 = compile([linePts([7, 12], [17, 12]), bIn1, arc(120, 240 + 360 * 2), bOut1, linePts([7, 12], [17, 12])]);
  const t2 = compile([linePts([14, 17], [10, 17]), bIn2, arc(265, 95 + 360 * 3), bOut2, linePts([14, 17], [10, 17])]);

  const tracks: CompiledTrack[] = [
    { ...t0, len: 18, ringLen, entryEnd: e0 + 16, exitStart: t0.total - 18 - 14, launch: launch0, travel: t0.total - 18 },
    { ...t1, len: 10, ringLen, entryEnd: e1 + 14, exitStart: t1.total - 10 - x1 - 10, launch: launch1, travel: t1.total - 10 },
    { ...t2, len: 4, ringLen, entryEnd: e2 + 16, exitStart: t2.total - 4 - x2 - 14, launch: launch2, travel: t2.total - 4 },
  ];
  const maxFinish = Math.max(...tracks.map((tr) => tr.launch + tr.travel + RIBBON_FILLET));
  cachedRibbonData = { tracks, maxFinish };
  return cachedRibbonData;
}

function sampleTrackPoint(tr: CompiledTrack, s: number): [number, number] {
  const { pts, cum } = tr;
  const clamped = clamp(s, 0, tr.total);
  let lo = 0;
  let hi = cum.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= clamped) lo = mid;
    else hi = mid;
  }
  const span = cum[hi] - cum[lo];
  const frac = span > 1e-6 ? (clamped - cum[lo]) / span : 0;
  return [
    pts[lo][0] + (pts[hi][0] - pts[lo][0]) * frac,
    pts[lo][1] + (pts[hi][1] - pts[lo][1]) * frac,
  ];
}

function sliceRibbonPath(tr: CompiledTrack, sStart: number, sEnd: number, samples = 30): string {
  let d = '';
  for (let i = 0; i <= samples; i++) {
    const s = sStart + ((sEnd - sStart) * i) / samples;
    const [x, y] = sampleTrackPoint(tr, s);
    d += (i === 0 ? 'M ' : ' L ') + x.toFixed(3) + ' ' + y.toFixed(3);
  }
  return d;
}

function renderVariant(root: SVGSVGElement, variant: LoaderVariant, p: number): void {
  if (variant === 0) {
    // #1 Tri-Axis Rotor
    const gather = easeInOutCubic(seg(p, 0.10, 0.28));
    const release = easeInOutCubic(seg(p, 0.72, 0.90));
    const morph = gather * (1 - release);
    const spin = easeInOutQuint(seg(p, 0.26, 0.76)) * 360;
    const targetAngles = [-60, 0, 60];
    const targetHalf = 7.5;
    const gRot = root.querySelector('.g-rot');
    if (gRot) gRot.setAttribute('transform', `rotate(${spin.toFixed(3)} 12 12)`);
    for (let i = 0; i < 3; i++) {
      const el = root.querySelector(`.l${i}`);
      if (!el) continue;
      const y = lerp(BASE_BARS[i].y, 12, morph);
      const hl = lerp(BASE_BARS[i].hl, targetHalf, morph);
      const ang = lerp(0, targetAngles[i], morph);
      const yStr = y.toFixed(3);
      el.setAttribute('x1', (12 - hl).toFixed(3));
      el.setAttribute('x2', (12 + hl).toFixed(3));
      el.setAttribute('y1', yStr);
      el.setAttribute('y2', yStr);
      el.setAttribute('transform', `rotate(${ang.toFixed(3)} 12 ${yStr})`);
    }
    return;
  }

  if (variant === 1) {
    // #2 Hydraulic Cascade (exact OG square-cap widths & fixed per-bar colors)
    const phase = p * 4;
    const step = phase - Math.floor(phase);
    const t = easeInOutCubic(seg(step, 0.08, 0.92));
    const shift = ((Math.floor(phase) % 4) + 4) % 4;
    const states = [
      { y: lerp(2.0, 7.0, t), hl: 9 },
      { y: lerp(7.0, 12.0, t), hl: lerp(9, 5, t) },
      { y: lerp(12.0, 17.0, t), hl: lerp(5, 2, t) },
      { y: lerp(17.0, 22.0, t), hl: 2 },
    ];
    for (let i = 0; i < 4; i++) {
      const idx = (((i - shift) % 4) + 4) % 4;
      const el = root.querySelector(`.b${idx}`);
      if (!el) continue;
      const s = states[i];
      const yStr = s.y.toFixed(3);
      el.setAttribute('x1', (12 - s.hl).toFixed(3));
      el.setAttribute('x2', (12 + s.hl).toFixed(3));
      el.setAttribute('y1', yStr);
      el.setAttribute('y2', yStr);
    }
    return;
  }

  if (variant === 2) {
    // #3 Cinema Aperture (exact 30°-mitered 4-point polygon beams)
    const toTri = easeInOutCubic(seg(p, 0.10, 0.29));
    const fromTri = easeInOutCubic(seg(p, 0.72, 0.90));
    const m = toTri * (1 - fromTri);
    const rot = easeInOutQuint(seg(p, 0.27, 0.75)) * 360;
    const hw = 2.45 * 0.5;
    const rIn = 4.15;
    const sqrt3 = Math.sqrt(3);
    const outerEnd = (rIn + hw) * sqrt3;
    const innerEnd = (rIn - hw) * sqrt3;
    const triTargets = [
      { cx: 12, cy: 12 - rIn, ang: 0 },
      { cx: 12 + rIn * Math.sin((2 * Math.PI) / 3), cy: 12 - rIn * Math.cos((2 * Math.PI) / 3), ang: 120 },
      { cx: 12 + rIn * Math.sin((4 * Math.PI) / 3), cy: 12 - rIn * Math.cos((4 * Math.PI) / 3), ang: 240 },
    ];
    const gTri = root.querySelector('.g-tri');
    if (gTri) gTri.setAttribute('transform', `rotate(${rot.toFixed(3)} 12 12)`);
    for (let i = 0; i < 3; i++) {
      const el = root.querySelector(`.l${i}`);
      if (!el) continue;
      const cx = lerp(12, triTargets[i].cx, m);
      const cy = lerp(BASE_BARS[i].y, triTargets[i].cy, m);
      const ang = lerp(0, triTargets[i].ang, m);
      const outH = lerp(BASE_BARS[i].hl, outerEnd, m);
      const inH = lerp(BASE_BARS[i].hl, innerEnd, m);
      const pts = [
        `${(cx - outH).toFixed(3)},${(cy - hw).toFixed(3)}`,
        `${(cx + outH).toFixed(3)},${(cy - hw).toFixed(3)}`,
        `${(cx + inH).toFixed(3)},${(cy + hw).toFixed(3)}`,
        `${(cx - inH).toFixed(3)},${(cy + hw).toFixed(3)}`,
      ].join(' ');
      el.setAttribute('points', pts);
      el.setAttribute('transform', `rotate(${ang.toFixed(3)} ${cx.toFixed(3)} ${cy.toFixed(3)})`);
    }
    const core = root.querySelector('.core');
    if (core) {
      const coreOp = m * (0.4 + 0.6 * Math.sin(seg(p, 0.29, 0.72) * Math.PI));
      core.setAttribute('opacity', coreOp.toFixed(3));
      core.setAttribute('transform', `rotate(${(-rot * 0.75).toFixed(2)} 12 12)`);
    }
    return;
  }

  // #4 Ribbon Orbit (zero-dip Bar 2 sweep, unit-speed 120° tri-symmetry, square caps)
  const ribbon = getRibbonData();
  const runT = seg(p, 0.06, 0.92);
  const S = runT * ribbon.maxFinish;
  for (let i = 0; i < 3; i++) {
    const tr = ribbon.tracks[i];
    const localS = unitSpeedTravel(S - tr.launch, tr.travel);
    const toEven = smoothstep(seg(localS, 0, tr.entryEnd));
    const fromEven = smoothstep(seg(localS, tr.exitStart, tr.travel));
    const curLen = lerp(tr.len, tr.ringLen, toEven * (1 - fromEven));
    const sHead = tr.len + localS;
    const sTail = Math.max(0, sHead - curLen);
    const el = root.querySelector(`.p${i}`);
    if (el) el.setAttribute('d', sliceRibbonPath(tr, sTail, sHead, 30));
  }
}

function pickRandomVariant(): LoaderVariant {
  const all: LoaderVariant[] = [0, 1, 2, 3];
  let prev = -1;
  try {
    const raw = window.sessionStorage.getItem(LAST_LOADER_KEY);
    if (raw !== null) prev = Number(raw);
  } catch {
    /* ignore */
  }
  const pool = all.filter((v) => v !== prev);
  const pick = pool[Math.floor(Math.random() * pool.length)] ?? 0;
  try {
    window.sessionStorage.setItem(LAST_LOADER_KEY, String(pick));
  } catch {
    /* ignore */
  }
  return pick;
}

interface SquashLoaderProps {
  exiting?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

export function SquashLoader({ exiting = false, error = null, onRetry }: SquashLoaderProps) {
  const variant = useMemo<LoaderVariant>(() => pickRandomVariant(), []);
  const clipId = `hc-clip-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    const root = svgRef.current;
    if (!root) return;

    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const period = PERIODS_MS[variant];
    // Render crisp resting frame immediately on frame 0
    try {
      renderVariant(root, variant, 0);
    } catch {
      /* ignore */
    }

    let rafId: number | null = null;
    let lastTs: number | null = null;
    let accMs = 0;

    const tick = (now: number) => {
      if (document.hidden || mq.matches) {
        rafId = null;
        lastTs = null;
        return;
      }
      rafId = requestAnimationFrame(tick);
      if (lastTs === null) lastTs = now;
      const dt = Math.max(0, Math.min(50, now - lastTs));
      lastTs = now;
      accMs += dt;
      const p = (((accMs % period) + period) % period) / period;
      try {
        renderVariant(root, variant, p);
      } catch {
        /* ignore */
      }
    };

    const start = () => {
      if (rafId === null && !document.hidden && !mq.matches) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const onVis = () => {
      if (document.hidden) {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        lastTs = null;
      } else {
        start();
      }
    };

    const onMotion = () => {
      if (mq.matches) {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        lastTs = null;
        try {
          renderVariant(root, variant, 0);
        } catch {
          /* ignore */
        }
      } else {
        start();
      }
    };

    start();
    document.addEventListener('visibilitychange', onVis);
    mq.addEventListener('change', onMotion);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVis);
      mq.removeEventListener('change', onMotion);
    };
  }, [variant]);

  return (
    <div
      className={`void-splash${exiting ? ' is-exiting' : ''}`}
      role={error ? 'alert' : 'status'}
      aria-live={error ? 'assertive' : 'polite'}
      aria-busy={!error}
    >
      <span className="sr-only">{error ? error : 'Loading Squash'}</span>
      <div className="void-splash-mark" aria-hidden="true">
        {variant === 0 ? (
          <svg ref={svgRef} viewBox="0 0 24 24" fill="none" strokeLinecap="square">
            <g className="g-rot">
              <line className="l0" x1="3" y1="7" x2="21" y2="7" stroke="#34d399" strokeWidth="2.45" />
              <line className="l1" x1="7" y1="12" x2="17" y2="12" stroke="#10b981" strokeWidth="2.45" />
              <line className="l2" x1="10" y1="17" x2="14" y2="17" stroke="#34d399" strokeWidth="2.45" />
            </g>
          </svg>
        ) : variant === 1 ? (
          <svg ref={svgRef} viewBox="0 0 24 24" fill="none" strokeLinecap="square">
            <defs>
              <clipPath id={clipId}>
                <rect x="0" y="4.8" width="24" height="14.4" />
              </clipPath>
            </defs>
            <g clipPath={`url(#${clipId})`}>
              <line className="b0" x1="3" y1="2" x2="21" y2="2" stroke="#34d399" strokeWidth="2.45" />
              <line className="b1" x1="3" y1="7" x2="21" y2="7" stroke="#10b981" strokeWidth="2.45" />
              <line className="b2" x1="7" y1="12" x2="17" y2="12" stroke="#34d399" strokeWidth="2.45" />
              <line className="b3" x1="10" y1="17" x2="14" y2="17" stroke="#10b981" strokeWidth="2.45" />
            </g>
          </svg>
        ) : variant === 2 ? (
          <svg ref={svgRef} viewBox="0 0 24 24" fill="none">
            <g className="g-tri">
              <polygon className="l0" fill="#34d399" />
              <polygon className="l1" fill="#10b981" />
              <polygon className="l2" fill="#34d399" />
            </g>
            <rect className="core" x="10.85" y="10.85" width="2.3" height="2.3" fill="#34d399" opacity="0" />
          </svg>
        ) : (
          <svg ref={svgRef} viewBox="0 0 24 24" fill="none" strokeLinecap="square" strokeLinejoin="round">
            <path className="p0" d="M 3 7 L 21 7" stroke="#34d399" strokeWidth="2.45" />
            <path className="p1" d="M 7 12 L 17 12" stroke="#10b981" strokeWidth="2.45" />
            <path className="p2" d="M 14 17 L 10 17" stroke="#34d399" strokeWidth="2.45" />
          </svg>
        )}
      </div>

      {error ? (
        <div className="void-splash-err">
          <div className="alert err">{error}</div>
          {onRetry ? (
            <button type="button" className="btn btn-sm btn-primary" onClick={onRetry}>
              Retry
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
