import { fetchSkySite } from '../api/client';
import { state } from '../state/store';
import type { SkyHorizonLayers, SkyWeatherHourly } from '../types';
import { navAction } from '../ui/locationAndNav';
import { getCacheItem, setCacheItem } from '../utils/html';
import { SKY_LINES, SKY_MW, SKY_NAMES, SKY_STARS } from './skyAssets';
import { SkyGL } from './skyGL';

const D = Math.PI / 180;
const STAR_NAMES: Record<number, string> = SKY_NAMES;
const $ = (id: string): HTMLElement | null => document.getElementById(id);
const TZ = 7 * 3600e3;
const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));

const jd = (ms: number): number => ms / 86400000 + 2440587.5;
const lstDeg = (ms: number, lon: number): number =>
  (((280.46061837 + 360.98564736629 * (jd(ms) - 2451545) + lon) % 360) + 360) % 360;
const vec = (ra: number, dec: number): number[] => [
  Math.cos(dec * D) * Math.cos(ra * D),
  Math.cos(dec * D) * Math.sin(ra * D),
  Math.sin(dec * D)
];

function skyMatrix(ms: number, lat: number, lon: number): number[][] {
  const T = (jd(ms) - 2451545) / 36525;
  const as = D / 3600;
  const zeta = (2306.2181 * T + 0.30188 * T * T) * as;
  const z = (2306.2181 * T + 1.09468 * T * T) * as;
  const th = (2004.3109 * T - 0.42665 * T * T) * as;
  const rz = (a: number): number[][] => [
    [Math.cos(a), -Math.sin(a), 0],
    [Math.sin(a), Math.cos(a), 0],
    [0, 0, 1]
  ];
  const ry = (a: number): number[][] => [
    [Math.cos(a), 0, -Math.sin(a)],
    [0, 1, 0],
    [Math.sin(a), 0, Math.cos(a)]
  ];
  const mul = (A: number[][], B: number[][]): number[][] =>
    A.map(r => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  const P = mul(rz(z), mul(ry(th), rz(zeta)));
  const l = lstDeg(ms, lon) * D;
  const sl = Math.sin(l);
  const cl = Math.cos(l);
  const sp = Math.sin(lat * D);
  const cp = Math.cos(lat * D);
  const H = [
    [-sl, cl, 0],
    [-sp * cl, -sp * sl, cp],
    [cp * cl, cp * sl, sp]
  ];
  return mul(H, P);
}

const apply = (M: number[][], v: number[]): number[] => [
  M[0][0] * v[0] + M[0][1] * v[1] + M[0][2] * v[2],
  M[1][0] * v[0] + M[1][1] * v[1] + M[1][2] * v[2],
  M[2][0] * v[0] + M[2][1] * v[1] + M[2][2] * v[2]
];
const altAz = (p: number[]): { alt: number; az: number } => ({
  alt: Math.asin(clamp(p[2], -1, 1)) / D,
  az: (Math.atan2(p[0], p[1]) / D + 360) % 360
});
const fromAltAz = (alt: number, az: number): number[] => [
  Math.cos(alt * D) * Math.sin(az * D),
  Math.cos(alt * D) * Math.cos(az * D),
  Math.sin(alt * D)
];

const EL: Record<string, [number[], number[], number?, string?]> = {
  'Sao Thủy': [
    [0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593],
    [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081],
    -0.2,
    '#d9cbb8'
  ],
  'Sao Kim': [
    [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255],
    [0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418],
    -4.3,
    '#fff6d8'
  ],
  earth: [
    [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0],
    [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0]
  ],
  'Sao Hỏa': [
    [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891],
    [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343],
    0.2,
    '#ff9a6a'
  ],
  'Sao Mộc': [
    [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909],
    [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106],
    -2.4,
    '#ffe9c4'
  ],
  'Sao Thổ': [
    [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448],
    [-0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794],
    0.7,
    '#f2dca0'
  ]
};

function helio(name: string, T: number): [number, number, number] {
  const [e0, r] = EL[name];
  const [a, e, I, L, w, O] = e0.map((v, i) => v + r[i] * T);
  const M = ((((L - w) % 360) + 540) % 360 - 180) * D;
  let E = M;
  for (let i = 0; i < 8; i++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const x = a * (Math.cos(E) - e);
  const y = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const om = (w - O) * D;
  const N = O * D;
  const i = I * D;
  const co = Math.cos(om);
  const so = Math.sin(om);
  const cN = Math.cos(N);
  const sN = Math.sin(N);
  const ci = Math.cos(i);
  const si = Math.sin(i);
  return [
    (co * cN - so * sN * ci) * x + (-so * cN - co * sN * ci) * y,
    (co * sN + so * cN * ci) * x + (-so * sN + co * cN * ci) * y,
    so * si * x + co * si * y
  ];
}

function planets(ms: number) {
  const T = (jd(ms) - 2451545) / 36525;
  const E = helio('earth', T);
  const ob = 23.43928 * D;
  return Object.keys(EL)
    .filter(n => n !== 'earth')
    .map(n => {
      const p = helio(n, T);
      const x = p[0] - E[0];
      const y = p[1] - E[1];
      const z = p[2] - E[2];
      const q = [x, y * Math.cos(ob) - z * Math.sin(ob), y * Math.sin(ob) + z * Math.cos(ob)];
      const r = Math.hypot(...q);
      return { name: n, v: q.map(c => c / r), mag: EL[n][2] ?? 0, color: EL[n][3] ?? '#ffffff' };
    });
}

const TARGETS: Array<[string, number, number]> = [
  ['Tâm Ngân Hà', 266.4, -28.94],
  ['M42 Tinh vân Orion', 83.82, -5.39],
  ['M45 Tua Rua', 56.75, 24.12],
  ['M31 Tiên Nữ', 10.68, 41.27],
  ['M8 Tinh vân Đầm Phá', 270.92, -24.38],
  ['Nam Thập Tự', 187.5, -60.0],
  ['Sao Bắc Cực', 37.95, 89.26]
];

const SHOWERS: Array<[string, number, number, number, number]> = [
  ['Quadrantids', 1, 3, 230, 49],
  ['Lyrids', 4, 22, 271, 34],
  ['Eta Aquariids', 5, 6, 338, -1],
  ['Perseids', 8, 12, 48, 58],
  ['Orionids', 10, 21, 95, 16],
  ['Leonids', 11, 17, 152, 22],
  ['Geminids', 12, 14, 112, 33]
];

const STARS = SKY_STARS.map(s => ({ v: vec(s[0] / 100, s[1] / 100), mag: s[2] / 100, bv: s[3] / 100 }));
const LINES = SKY_LINES.map(([id, ls]) => ({
  id: id as string,
  ls: (ls as number[][]).map(l => {
    const o: number[][] = [];
    for (let i = 0; i < l.length; i += 2) o.push(vec(l[i] / 10, l[i + 1] / 10));
    return o;
  })
}));
const MW = SKY_MW.map(m => ({ v: vec(m[0] / 10, m[1] / 10), lv: m[2] }));
const starColor = (bv: number): string =>
  bv < 0 ? '#a9c4ff' : bv < 0.3 ? '#cfdcff' : bv < 0.6 ? '#f6f7ff' : bv < 0.8 ? '#fff3df' : bv < 1.4 ? '#ffdcab' : '#ffbd85';

interface SkyViewState {
  lat: number;
  lon: number;
  place: string;
  bortle: number;
  gps: boolean;
  time: number;
  live: boolean;
  play: boolean;
  az: number;
  alt: number;
  fov: number;
  ar: boolean;
  basis: { f: number[]; r: number[]; u: number[] } | null;
  azFix: number;
  lines: boolean;
  labels: boolean;
  photo: boolean;
  hideUI: boolean;
  clouds: boolean;
  red: boolean;
  frame: boolean;
  horizon: number[] | false | null;
  layers: SkyHorizonLayers | null;
  wx: SkyWeatherHourly | null;
  open: boolean;
  seq: number;
}

const S: SkyViewState = {
  lat: 21.3132,
  lon: 104.4336,
  place: '',
  bortle: 3.5,
  gps: false,
  time: Date.now(),
  live: true,
  play: false,
  az: 180,
  alt: 35,
  fov: 85,
  ar: false,
  basis: null,
  azFix: 0,
  lines: false,
  labels: true,
  photo: true,
  hideUI: false,
  clouds: true,
  red: false,
  frame: true,
  horizon: null,
  layers: null,
  wx: null,
  open: false,
  seq: 0
};

let cv: HTMLCanvasElement;
let cx: CanvasRenderingContext2D;
let W = 0;
let H = 0;
let raf = 0;
let timer: ReturnType<typeof setInterval> | undefined;
let glow: HTMLCanvasElement;
let GL = false;
let glcv: HTMLCanvasElement;
let lastFrame = 0;
let anim = 0;
let quality = 1;
let slow = 0;
let prevT = 0;

async function loadSiteData(hasExplicitBortle: boolean): Promise<void> {
  const seq = ++S.seq;
  const lat = S.lat;
  const lon = S.lon;
  S.horizon = null;
  S.layers = null;
  S.wx = null;
  if (GL) SkyGL.setHorizon(null);
  info();
  draw();

  const key = `${lat.toFixed(3)}_${lon.toFixed(3)}`;
  const cachedWx = getCacheItem<SkyWeatherHourly>(`sr_shell_skywx_${key}`, 3600e3);
  const cachedHz = getCacheItem<SkyHorizonLayers>(`sr_dem_sky3_${key}`, 30 * 86400e3);

  if (cachedWx && cachedHz && hasExplicitBortle) {
    if (seq === S.seq) {
      S.wx = cachedWx;
      S.layers = cachedHz;
      S.horizon = cachedHz.far.map((v, i) => Math.max(v, cachedHz.mid[i], cachedHz.near[i]));
      if (GL) SkyGL.setHorizon(S.layers);
      info();
      draw();
    }
    return;
  }

  try {
    const res = await fetchSkySite(lat, lon);
    if (seq !== S.seq) return;
    if (!hasExplicitBortle && typeof res.bortle === 'number') {
      S.bortle = res.bortle;
    }
    if (res.wx) {
      setCacheItem(`sr_shell_skywx_${key}`, res.wx);
      S.wx = res.wx;
    } else if (cachedWx) {
      S.wx = cachedWx;
    }
    const hz = res.layers || cachedHz || null;
    if (res.layers) {
      setCacheItem(`sr_dem_sky3_${key}`, res.layers);
    }
    S.layers = hz;
    S.horizon = hz ? hz.far.map((v, i) => Math.max(v, hz.mid[i], hz.near[i])) : false;
    if (GL) SkyGL.setHorizon(S.layers);
    info();
    draw();
  } catch {
    if (seq !== S.seq) return;
    S.wx = cachedWx || null;
    S.layers = cachedHz || null;
    S.horizon = cachedHz ? cachedHz.far.map((v, i) => Math.max(v, cachedHz.mid[i], cachedHz.near[i])) : false;
    if (GL) SkyGL.setHorizon(S.layers);
    info();
    draw();
  }
}

const horizonAt = (az: number): number => {
  if (!S.horizon) return 0;
  const x = (((az % 360) + 360) % 360) / 10;
  const i = Math.floor(x) % 36;
  const f = x - Math.floor(x);
  return S.horizon[i] * (1 - f) + S.horizon[(i + 1) % 36] * f;
};

function wxAt(ms: number) {
  if (!S.wx) return null;
  const key = new Date(ms + TZ).toISOString().slice(0, 13) + ':00';
  const i = S.wx.time.indexOf(key);
  if (i < 0 || S.wx.cloud_cover[i] == null) return null;
  const g = (k: keyof SkyWeatherHourly) => S.wx?.[k]?.[i] as number;
  return {
    total: g('cloud_cover'),
    low: g('cloud_cover_low'),
    mid: g('cloud_cover_mid'),
    high: g('cloud_cover_high'),
    t: g('temperature_2m'),
    td: g('dew_point_2m'),
    wind: g('wind_speed_10m')
  };
}

function sunMoon(ms: number) {
  const d = new Date(ms);
  const s = SunCalc.getPosition(d, S.lat, S.lon);
  const m = SunCalc.getMoonPosition(d, S.lat, S.lon);
  const il = SunCalc.getMoonIllumination(d);
  return {
    sunAlt: s.altitude / D,
    sunAz: (s.azimuth / D + 180) % 360,
    moonAlt: m.altitude / D,
    moonAz: (m.azimuth / D + 180) % 360,
    illum: il.fraction as number,
    phase: il.phase as number
  };
}

function limitMag(sm: ReturnType<typeof sunMoon>): number {
  let m = 7.6 - (clamp(S.bortle, 1, 9) - 1) * 0.48;
  if (sm.moonAlt > 0) m -= 2.4 * sm.illum * Math.sin(sm.moonAlt * D);
  if (sm.sunAlt > -18) m = Math.min(m, sm.sunAlt > -6 ? 1 - (sm.sunAlt + 6) * 0.5 : 1 + (-6 - sm.sunAlt) * 0.42);
  return m;
}

function deepLimit(sm: ReturnType<typeof sunMoon>): number {
  let m = limitMag(sm);
  if (S.photo) m += 2.2 * clamp((-sm.sunAlt - 6) / 12, 0, 1);
  return Math.min(8, m + (S.fov < 60 ? 0.6 : 0));
}

const dot = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const onScreen = (q: number[] | null, m = 20): q is number[] =>
  Boolean(q && q[0] > -m && q[0] < W + m && q[1] > -m && q[1] < H + m);

function renderGL(
  sm: ReturnType<typeof sunMoon>,
  M: number[][],
  P: ReturnType<typeof projector>
): void {
  const lim = limitMag(sm);
  const wx = wxAt(S.time);
  const night = clamp((-sm.sunAlt - 7) / 10, 0, 1);
  const base = clamp((lim - 3.6) / 3, 0, 1);
  const sunV = fromAltAz(sm.sunAlt, sm.sunAz);
  const moonV = fromAltAz(sm.moonAlt, sm.moonAz);
  let moonInfo = null;
  const q = sm.moonAlt > -0.6 ? P.p(moonV) : null;
  if (onScreen(q, 60)) {
    const toward = (target: number[]): number[] => {
      const k = dot(target, moonV);
      const t = target.map((x, i) => x - k * moonV[i]);
      const l = Math.hypot(...t) || 1;
      const n = moonV.map((x, i) => x + (0.01 * t[i]) / l);
      const nl = Math.hypot(...n);
      const p2 = P.p(n.map(x => x / nl));
      if (!p2) return [0, -1];
      const dx = p2[0] - q[0];
      const dy = p2[1] - q[1];
      const len = Math.hypot(dx, dy) || 1;
      return [dx / len, dy / len];
    };
    moonInfo = {
      c: q,
      r: Math.max(S.photo ? 13 : 10, 0.26 * P.k * D * 2),
      north: toward(apply(M, vec(270, 66.56))),
      toSun: toward(sunV)
    };
  }
  SkyGL.render({
    W,
    H,
    dpr: Math.min(1.75, window.devicePixelRatio || 1) * quality,
    k: P.k,
    cam: P.c,
    M,
    sun: sunV,
    moon: moonV,
    moonInfo,
    sunAlt: sm.sunAlt,
    moonAlt: sm.moonAlt,
    illum: sm.illum,
    lp: Math.pow(clamp((S.bortle - 1) / 8, 0, 1), 1.6),
    photo: S.photo,
    lim: deepLimit(sm),
    mw: night * base * (S.photo ? 1.15 : 0.42),
    cloud: S.clouds && wx ? [wx.low / 100, wx.mid / 100, wx.high / 100] : [0, 0, 0],
    t: performance.now() / 1000,
    zoom: clamp(Math.sqrt(85 / S.fov), 0.8, 1.9),
    planets: planets(S.time)
  });
}

function loop(t: number): void {
  if (!S.open) {
    anim = 0;
    return;
  }
  anim = requestAnimationFrame(loop);
  if (prevT) slow = clamp(slow + (t - prevT > 55 ? 1 : -1), 0, 30);
  prevT = t;
  if (slow >= 30 && quality > 0.5) {
    quality *= 0.8;
    slow = 0;
  }
  if (document.hidden || t - lastFrame < 33) return;
  lastFrame = t;
  render();
}

const hidden = (h: number[]): boolean => {
  const p = altAz(h);
  return p.alt < horizonAt(p.az);
};

function camera() {
  if (S.ar && S.basis) return S.basis;
  const f = fromAltAz(S.alt, S.az);
  const r = [Math.cos(S.az * D), -Math.sin(S.az * D), 0];
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  return { f, r, u };
}

function projector() {
  const c = camera();
  const k = Math.min(W, H) / 2 / (2 * Math.tan((S.fov * D) / 4));
  return {
    c,
    k,
    p(v: number[]): number[] | null {
      const z = dot(v, c.f);
      if (z < -0.25) return null;
      const q = (2 * k) / (1 + z);
      return [W / 2 + dot(v, c.r) * q, H / 2 - dot(v, c.u) * q];
    }
  };
}

const label = (t: string, q: number[], color: string, size = 11, dy = -8): void => {
  cx.font = `600 ${size}px Inter,system-ui,sans-serif`;
  cx.fillStyle = color;
  cx.textAlign = 'center';
  cx.fillText(t, q[0], q[1] + dy);
};

const dotAt = (q: number[], r: number, color: string, a = 1): void => {
  cx.globalAlpha = a;
  cx.fillStyle = color;
  cx.beginPath();
  cx.arc(q[0], q[1], r, 0, 7);
  cx.fill();
  cx.globalAlpha = 1;
};

function draw(): void {
  if (!S.open || raf || GL) return;
  raf = requestAnimationFrame(render);
}

function render(): void {
  raf = 0;
  if (!cx || !cv) return;
  const sm = sunMoon(S.time);
  const M = skyMatrix(S.time, S.lat, S.lon);
  const P = projector();
  const lim = limitMag(sm);
  const wx = wxAt(S.time);
  const night = clamp((-sm.sunAlt - 6) / 12, 0, 1);
  const day = clamp((sm.sunAlt + 6) / 12, 0, 1);
  const mix = (a: number[], b: number[], t: number) => a.map((x, i) => Math.round(x + (b[i] - x) * t));
  const moonLit = sm.moonAlt > 0 ? sm.illum * Math.sin(sm.moonAlt * D) : 0;
  const zen = mix(mix([3, 6, 16], [18, 32, 62], moonLit), [70, 130, 210], day);
  const low = mix(mix([14, 20, 36], [34, 50, 82], moonLit), [175, 208, 240], day);

  if (GL) {
    cx.clearRect(0, 0, W, H);
    renderGL(sm, M, P);
  } else {
    const up = [dot([0, 0, 1], P.c.r), -dot([0, 0, 1], P.c.u)];
    const n = Math.hypot(...up) || 1;
    const R = Math.hypot(W, H) / 2;
    const g = cx.createLinearGradient(
      W / 2 - (up[0] / n) * R,
      H / 2 - (up[1] / n) * R,
      W / 2 + (up[0] / n) * R,
      H / 2 + (up[1] / n) * R
    );
    g.addColorStop(0, `rgb(${low.join(',')})`);
    g.addColorStop(1, `rgb(${zen.join(',')})`);
    cx.fillStyle = g;
    cx.fillRect(0, 0, W, H);

    const glowAt = (az: number, alt: number, r: number, color: string) => {
      const q = P.p(fromAltAz(alt, az));
      if (!onScreen(q, r)) return;
      const gr = cx.createRadialGradient(q[0], q[1], 0, q[0], q[1], r);
      gr.addColorStop(0, color);
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      cx.fillStyle = gr;
      cx.fillRect(q[0] - r, q[1] - r, 2 * r, 2 * r);
    };
    const degPx = P.k * D;
    if (sm.sunAlt > -16 && sm.sunAlt < 8) {
      glowAt(sm.sunAz, 0, 60 * degPx, `rgba(255,130,60,${0.55 * (1 - Math.abs(sm.sunAlt + 3) / 14)})`);
    }
    if (night > 0 && S.bortle > 3) {
      for (let a = 0; a < 360; a += 30) {
        glowAt(a, 0, 28 * degPx, `rgba(255,170,100,${0.016 * (S.bortle - 3) * night})`);
      }
    }

    const mwA = clamp((lim - 4.2) / 2.4, 0, 1) * night;
    if (mwA > 0.02) {
      const size = 3.6 * degPx;
      cx.globalCompositeOperation = 'lighter';
      for (const m of MW) {
        const h = apply(M, m.v);
        if (h[2] < -0.02) continue;
        const q = P.p(h);
        if (!onScreen(q, size)) continue;
        cx.globalAlpha = mwA * (0.03 + 0.026 * m.lv) * clamp(h[2] * 4, 0.2, 1);
        cx.drawImage(glow, q[0] - size / 2, q[1] - size / 2, size, size);
      }
      cx.globalCompositeOperation = 'source-over';
      cx.globalAlpha = 1;
    }
  }

  if (S.lines && night > 0.1) {
    cx.strokeStyle = 'rgba(120,160,255,0.28)';
    cx.lineWidth = 1;
    for (const c of LINES) {
      let mid: number[] | null = null;
      for (const l of c.ls) {
        cx.beginPath();
        let prev: number[] | null = null;
        for (const v of l) {
          const h = apply(M, v);
          const q = h[2] > -0.05 ? P.p(h) : null;
          if (q && prev) {
            cx.moveTo(prev[0], prev[1]);
            cx.lineTo(q[0], q[1]);
          }
          prev = q;
          if (q && !mid) mid = q;
        }
        cx.stroke();
      }
      if (S.labels && S.fov < 100 && onScreen(mid, 0)) label(c.id, mid, 'rgba(140,170,240,0.55)', 9, 14);
    }
  }

  const zoom = clamp(Math.sqrt(85 / S.fov), 0.8, 1.9);
  STARS.forEach((s, i) => {
    const sName = STAR_NAMES[i];
    if (s.mag > lim || (GL && (!sName || !S.labels))) return;
    if (GL) {
      const h = apply(M, s.v);
      const q = h[2] > horizonAt(altAz(h).az) * D ? P.p(h) : null;
      if (onScreen(q, 4) && (S.fov < 60 || s.mag < 1.4)) label(sName, q, 'rgba(220,230,255,0.6)', 10, -10);
      return;
    }
    const h = apply(M, s.v);
    if (h[2] < -0.01) return;
    const q = P.p(h);
    if (!onScreen(q, 4)) return;
    const m = s.mag + 0.18 * (1 / Math.max(h[2], 0.08) - 1);
    if (m > lim) return;
    const r = clamp((6.2 - m) * 0.42, 0.45, 3.6) * zoom;
    const col = starColor(s.bv);
    if (m < 1.5) dotAt(q, r * 2.8, col, 0.13);
    dotAt(q, r, col, clamp((lim - m) * 0.55 + 0.25, 0.2, 1));
    if (S.labels && sName && (S.fov < 60 || m < 1.4)) label(sName, q, 'rgba(220,230,255,0.75)', 10);
  });

  for (const p of planets(S.time)) {
    const h = apply(M, p.v);
    if (hidden(h)) continue;
    const q = P.p(h);
    if (!onScreen(q) || p.mag > lim + 0.5) continue;
    if (!GL) {
      dotAt(q, 9, p.color, 0.15);
      dotAt(q, p.mag < -1 ? 4.5 : 3.2, p.color);
    }
    if (S.labels) label(p.name, q, '#ffe2a8', 11, -11);
  }

  if (S.labels && sm.sunAlt < -6) {
    for (const [name, ra, dec] of TARGETS) {
      const h = apply(M, vec(ra, dec));
      if (hidden(h)) continue;
      const q = P.p(h);
      if (!onScreen(q)) continue;
      cx.strokeStyle = 'rgba(94,234,212,0.8)';
      cx.beginPath();
      cx.arc(q[0], q[1], 9, 0, 7);
      cx.stroke();
      label(name, q, '#5eead4', 10, 22);
    }
    const sh = activeShower(S.time);
    if (sh) {
      const h = apply(M, vec(sh[3], sh[4]));
      const q = h[2] > 0 ? P.p(h) : null;
      if (onScreen(q)) {
        cx.strokeStyle = 'rgba(251,191,36,0.8)';
        for (let a = 0; a < 8; a++) {
          const t = (a * Math.PI) / 4;
          cx.beginPath();
          cx.moveTo(q[0] + 8 * Math.cos(t), q[1] + 8 * Math.sin(t));
          cx.lineTo(q[0] + 20 * Math.cos(t), q[1] + 20 * Math.sin(t));
          cx.stroke();
        }
        label(`Tâm phát ${sh[0]}`, q, '#fbbf24', 11, 34);
      }
    }
  }

  const degPx = P.k * D;
  const glowAt2 = (az: number, alt: number, r: number, color: string) => {
    const q = P.p(fromAltAz(alt, az));
    if (!onScreen(q, r)) return;
    const gr = cx.createRadialGradient(q[0], q[1], 0, q[0], q[1], r);
    gr.addColorStop(0, color);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    cx.fillStyle = gr;
    cx.fillRect(q[0] - r, q[1] - r, 2 * r, 2 * r);
  };

  if (GL) {
    const q = sm.moonAlt > 0 ? P.p(fromAltAz(sm.moonAlt, sm.moonAz)) : null;
    if (S.labels && onScreen(q)) label(`Trăng ${Math.round(sm.illum * 100)}%`, q, '#e5e7eb', 11, -18);
  } else if (sm.moonAlt > -0.5) {
    const q = P.p(fromAltAz(sm.moonAlt, sm.moonAz));
    if (onScreen(q)) {
      const r = Math.max(8, 0.6 * degPx);
      glowAt2(sm.moonAz, sm.moonAlt, r * (3 + 8 * sm.illum), `rgba(200,215,255,${0.35 * sm.illum})`);
      const sq = P.p(fromAltAz(sm.sunAlt, sm.sunAz)) || [
        W / 2 + dot(fromAltAz(sm.sunAlt, sm.sunAz), P.c.r) * W * 9,
        H / 2 - dot(fromAltAz(sm.sunAlt, sm.sunAz), P.c.u) * H * 9
      ];
      cx.save();
      cx.translate(q[0], q[1]);
      cx.rotate(Math.atan2(sq[1] - q[1], sq[0] - q[0]));
      dotAt([0, 0], r, '#2a3040');
      cx.fillStyle = '#eef0e6';
      cx.beginPath();
      cx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
      const e = 1 - 2 * sm.illum;
      cx.ellipse(0, 0, Math.abs(e) * r, r, 0, Math.PI / 2, -Math.PI / 2, e > 0);
      cx.fill();
      cx.restore();
      label(`Trăng ${Math.round(sm.illum * 100)}%`, q, '#e5e7eb', 11, -r - 6);
    }
  }
  if (sm.sunAlt > -0.8) {
    const q = P.p(fromAltAz(sm.sunAlt, sm.sunAz));
    if (onScreen(q)) {
      dotAt(q, 26, '#ffd27a', 0.25);
      dotAt(q, 11, '#fff1c0');
      label('Mặt Trời', q, '#fde68a', 11, -18);
    }
  }

  if (!GL) {
    if (S.clouds && wx && wx.total > 5) {
      cx.fillStyle = `rgba(${mix([45, 52, 66], [215, 222, 232], day).join(',')},${(wx.total / 100) * 0.62})`;
      cx.fillRect(0, 0, W, H);
    }

    const pts: Array<{ a: number; top: number; q: number[] | null }> = [];
    for (let a = 0; a < 360; a += 2) {
      const top = horizonAt(a);
      const q = P.p(fromAltAz(top, a));
      pts.push({ a, top, q });
    }
    cx.fillStyle = day > 0.5 ? '#1d2b22' : '#05080a';
    for (let i = 0; i < pts.length; i++) {
      const A = pts[i];
      const B = pts[(i + 1) % pts.length];
      let prevA = A.q;
      let prevB = B.q;
      for (const drop of [6, 15, 30, 50, 72, 89]) {
        const na = Math.max(-89, A.top - drop);
        const nb = Math.max(-89, B.top - drop);
        const qa = P.p(fromAltAz(na, A.a));
        const qb = P.p(fromAltAz(nb, B.a));
        if (prevA && prevB && qa && qb) {
          cx.beginPath();
          cx.moveTo(prevA[0], prevA[1]);
          cx.lineTo(prevB[0], prevB[1]);
          cx.lineTo(qb[0], qb[1]);
          cx.lineTo(qa[0], qa[1]);
          cx.closePath();
          cx.fill();
          cx.strokeStyle = cx.fillStyle;
          cx.stroke();
        }
        prevA = qa;
        prevB = qb;
      }
    }
    cx.strokeStyle = 'rgba(110,231,183,0.45)';
    cx.lineWidth = 1.2;
    cx.beginPath();
    for (let i = 0; i <= pts.length; i++) {
      const A = pts[i % pts.length].q;
      const B = pts[(i + pts.length - 1) % pts.length].q;
      if (A && B && i) {
        cx.moveTo(B[0], B[1]);
        cx.lineTo(A[0], A[1]);
      }
    }
    cx.stroke();
  }
  ['B', 'ĐB', 'Đ', 'ĐN', 'N', 'TN', 'T', 'TB'].forEach((t, i) => {
    const q = P.p(fromAltAz(horizonAt(i * 45), i * 45));
    if (onScreen(q)) label(t, q, i % 2 ? '#94a3b8' : '#fbbf24', i % 2 ? 11 : 15, 20);
  });

  if (S.frame) drawFrame();
  readout(P.c);
}

function optics() {
  const f = +($('sky-focal') as HTMLSelectElement).value;
  const N = +($('sky-ap') as HTMLSelectElement).value;
  const [w, h, px] = ($('sky-sensor') as HTMLSelectElement).value.split(',').map(Number);
  const crop = 36 / w;
  return { f, N, w, h, npf: (35 * N + 30 * px) / f, r500: 500 / (f * crop) };
}

function drawFrame(): void {
  const o = optics();
  const port = ($('sky-orient') as HTMLSelectElement).value === 'p';
  const a = Math.atan((port ? o.h : o.w) / 2 / o.f);
  const b = Math.atan((port ? o.w : o.h) / 2 / o.f);
  const P = projector();
  const half = (t: number) => 2 * P.k * Math.tan(t / 2);
  const x = half(a);
  const y = half(b);
  cx.save();
  cx.setLineDash([6, 5]);
  cx.strokeStyle = 'rgba(251,191,36,0.85)';
  cx.lineWidth = 1.2;
  cx.strokeRect(W / 2 - x, H / 2 - y, 2 * x, 2 * y);
  cx.restore();
}

function readout(c: { f: number[] }): void {
  const p = altAz(c.f);
  const dirs = ['Bắc', 'Đông Bắc', 'Đông', 'Đông Nam', 'Nam', 'Tây Nam', 'Tây', 'Tây Bắc'];
  const el = $('sky-aim');
  if (el) el.textContent = `${dirs[Math.round(p.az / 45) % 8]} ${Math.round(p.az)}° • cao ${Math.round(p.alt)}°`;
}

function activeShower(ms: number) {
  const y = new Date(ms + TZ).getUTCFullYear();
  return SHOWERS.find(s =>
    [y - 1, y, y + 1].some(yy => Math.abs(ms - Date.UTC(yy, s[1] - 1, s[2], 18)) < 3.5 * 86400e3)
  );
}

function nightPlan(): string {
  const vn = new Date(S.time + TZ - 12 * 3600e3);
  const start = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate(), 17) - TZ;
  const slots: Array<{
    t: number;
    sm: ReturnType<typeof sunMoon>;
    core: { alt: number; az: number };
    w: ReturnType<typeof wxAt>;
    dark: boolean;
    clear: boolean;
  }> = [];
  for (let t = start; t <= start + 14 * 3600e3; t += 15 * 60e3) {
    const sm = sunMoon(t);
    const core = altAz(apply(skyMatrix(t, S.lat, S.lon), vec(266.4, -28.94)));
    const w = wxAt(t);
    const dark = sm.sunAlt < -18 && (sm.moonAlt < 0 || sm.illum < 0.15);
    slots.push({ t, sm, core, w, dark, clear: !w || w.total <= 35 });
  }
  const longest = (ok: (s: (typeof slots)[number]) => boolean): [number, number] | null => {
    let best: [number, number] | null = null;
    let a: number | null = null;
    let last: number | null = null;
    for (const s of slots) {
      if (ok(s)) {
        if (a === null) a = s.t;
        last = s.t;
        if (!best || last - a > best[1] - best[0]) best = [a, last];
      } else a = null;
    }
    return best && best[1] > best[0] ? best : null;
  };
  const hm = (t: number) => new Date(t + TZ).toISOString().slice(11, 16);
  const rng = (r: [number, number]) => `${hm(r[0])}–${hm(r[1])}`;
  const dark = longest(s => s.dark);
  const good = longest(s => s.dark && s.clear);
  const mw = longest(s => s.dark && s.core.alt > Math.max(10, horizonAt(s.core.az)));
  const hasWx = slots.some(s => s.w);
  return [
    dark ? `Trời tối (không trăng sáng): <b>${rng(dark)}</b>` : 'Đêm này không có khung trời tối hẳn (trăng sáng).',
    !hasWx
      ? 'Chưa có dự báo mây cho đêm này.'
      : good
        ? `Tối và ít mây: <b class="text-emerald-300">${rng(good)}</b>`
        : '<span class="text-amber-300">Không có khung vừa tối vừa ít mây (≤35%).</span>',
    mw
      ? `Lõi Ngân Hà trên 10°: <b>${rng(mw)}</b>`
      : 'Lõi Ngân Hà không lên khi trời tối đêm này (mùa đẹp khoảng tháng 3–9).'
  ].join('<br>');
}

function info(): void {
  if (!S.open) return;
  const sm = sunMoon(S.time);
  const w = wxAt(S.time);
  const o = optics();
  const sh = activeShower(S.time);
  const placeEl = $('sky-place');
  if (placeEl) placeEl.textContent = `${S.place} (${S.lat.toFixed(4)}, ${S.lon.toFixed(4)})`;
  const d = new Date(S.time + TZ).toISOString();
  const dateEl = $('sky-date') as HTMLInputElement | null;
  if (dateEl && document.activeElement !== dateEl) dateEl.value = d.slice(0, 10);
  const mins = (new Date(S.time + TZ).getUTCHours() * 60 + new Date(S.time + TZ).getUTCMinutes() - 720 + 1440) % 1440;
  const sliderEl = $('sky-slider') as HTMLInputElement | null;
  if (sliderEl) sliderEl.value = String(mins);
  const clockEl = $('sky-clock');
  if (clockEl) clockEl.textContent = `${d.slice(11, 16)} • ${d.slice(8, 10)}/${d.slice(5, 7)}${S.live ? ' • trực tiếp' : ''}`;
  const wxEl = $('sky-wx');
  if (wxEl) {
    wxEl.innerHTML = w
      ? `Mây <b class="${w.total <= 25 ? 'text-emerald-300' : w.total <= 60 ? 'text-amber-300' : 'text-rose-300'}">${w.total}%</b> (thấp ${w.low} • vừa ${w.mid} • cao ${w.high}) • ${w.t}°C${w.td != null && w.t - w.td < 2 ? ' • <span class="text-amber-300">dễ đọng sương ống kính</span>' : ''}`
      : 'Chưa có dự báo mây cho thời điểm này';
  }
  const shotEl = $('sky-shot');
  if (shotEl) {
    shotEl.innerHTML = `Tốc độ tối đa để sao không kéo vệt: <b>${o.npf.toFixed(1)}s</b> (NPF) • ${o.r500.toFixed(1)}s (quy tắc 500)`;
  }
  const planEl = $('sky-plan');
  if (planEl) {
    planEl.innerHTML =
      nightPlan() +
      (sh ? `<br><span class="text-amber-300">Gần cực đại mưa sao băng ${sh[0]} (${sh[2]}/${sh[1]}).</span>` : '');
  }
  const noteEl = $('sky-note');
  if (noteEl) {
    noteEl.textContent = `Bortle ${S.bortle} (ước tính) • ${sm.sunAlt > -18 ? 'trời chưa tối hẳn' : 'trời tối'} • ${S.horizon ? 'địa hình DEM (không gồm cây, nhà)' : S.horizon === false ? 'không tải được địa hình, dùng chân trời phẳng' : 'đang quét địa hình...'}`;
  }
}

const msg = (t: string): void => {
  const el = $('sky-msg');
  if (!el) return;
  el.textContent = t;
  el.classList.toggle('hidden', !t);
};

function setSite(lat: number, lon: number, place: string, bortle: number | null, gps: boolean): void {
  S.lat = lat;
  S.lon = lon;
  S.place = place;
  S.gps = gps;
  S.bortle = bortle ?? 3.5;
  void loadSiteData(bortle != null);
}

function useGps(): void {
  if (!navigator.geolocation) {
    msg('Thiết bị không hỗ trợ GPS. Hãy nhập tọa độ trong mục Cài đặt.');
    return;
  }
  msg('Đang định vị...');
  navigator.geolocation.getCurrentPosition(
    p => {
      if (!S.open) return;
      msg('');
      setSite(
        +p.coords.latitude.toFixed(5),
        +p.coords.longitude.toFixed(5),
        `Vị trí GPS ±${Math.round(p.coords.accuracy)}m`,
        null,
        true
      );
    },
    () => msg('Không lấy được GPS (cần cấp quyền và mở trang qua https). Đang dùng điểm đã chọn trên bản đồ.'),
    { enableHighAccuracy: true, timeout: 12000 }
  );
}

let iosOffset: number | null = null;
let gotSensor = false;

function onOrient(ev: DeviceOrientationEvent): void {
  if (!S.ar || ev.alpha == null) return;
  const e = ev as DeviceOrientationEvent & { webkitCompassHeading?: number };
  let alpha = e.alpha!;
  if (typeof e.webkitCompassHeading === 'number') {
    if (iosOffset === null || Math.abs(e.beta ?? 0) < 45) iosOffset = 360 - e.webkitCompassHeading - e.alpha!;
    alpha = e.alpha! + iosOffset;
  } else if (!e.absolute) return;
  gotSensor = true;
  msg('');
  const a = (alpha - S.azFix) * D;
  const b = (e.beta ?? 0) * D;
  const g = (e.gamma ?? 0) * D;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const cb = Math.cos(b);
  const sb = Math.sin(b);
  const cg = Math.cos(g);
  const sg = Math.sin(g);
  const X = [ca * cg - sa * sb * sg, sa * cg + ca * sb * sg, -cb * sg];
  const Y = [-sa * cb, ca * cb, sb];
  const Z = [ca * sg + sa * sb * cg, sa * sg - ca * sb * cg, cb * cg];
  const winOrient = (window as unknown as { orientation?: number }).orientation ?? 0;
  const o = (screen.orientation?.angle ?? winOrient) * D;
  const r = X.map((x, i) => x * Math.cos(o) - Y[i] * Math.sin(o));
  const u = X.map((x, i) => x * Math.sin(o) + Y[i] * Math.cos(o));
  const f = Z.map(x => -x);
  const norm = (v: number[]) => {
    const l = Math.hypot(...v) || 1;
    return v.map(x => x / l);
  };
  if (S.basis) {
    const mixv = (p: number[], q: number[]) => p.map((x, i) => x * 0.75 + q[i] * 0.25);
    const nf = norm(mixv(S.basis.f, f));
    let nr = mixv(S.basis.r, r);
    const k = dot(nr, nf);
    nr = norm(nr.map((x, i) => x - k * nf[i]));
    S.basis = {
      f: nf,
      r: nr,
      u: [nr[1] * nf[2] - nr[2] * nf[1], nr[2] * nf[0] - nr[0] * nf[2], nr[0] * nf[1] - nr[1] * nf[0]]
    };
  } else {
    S.basis = { f, r, u };
  }
  draw();
}

async function toggleAr(force?: boolean): Promise<void> {
  const on = force ?? !S.ar;
  window.removeEventListener('deviceorientationabsolute', onOrient as EventListener);
  window.removeEventListener('deviceorientation', onOrient);
  if (!on) {
    if (S.basis) {
      const p = altAz(S.basis.f);
      S.az = p.az;
      S.alt = clamp(p.alt, -10, 89);
    }
    S.ar = false;
    S.basis = null;
    msg('');
    $('sky-ar')?.classList.remove('on');
    draw();
    return;
  }
  try {
    if (typeof DeviceOrientationEvent === 'undefined') throw new Error('unsupported');
    const DOE = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
    if (DOE.requestPermission && (await DOE.requestPermission()) !== 'granted') throw new Error('denied');
  } catch {
    msg('Không bật được cảm biến. Cần mở trang qua https và cho phép "Chuyển động & hướng".');
    return;
  }
  S.ar = true;
  S.basis = null;
  gotSensor = false;
  iosOffset = null;
  $('sky-ar')?.classList.add('on');
  window.addEventListener('deviceorientationabsolute', onOrient as EventListener);
  window.addEventListener('deviceorientation', onOrient);
  msg('Giơ máy lên trời. Nếu lệch, vuốt ngang để chỉnh khớp với Trăng hoặc sao sáng.');
  setTimeout(() => {
    if (S.ar && !gotSensor) {
      void toggleAr(false);
      msg('Thiết bị không có la bàn khả dụng. Dùng tay kéo để xoay bầu trời.');
    }
  }, 2500);
}

function resize(): void {
  const box = cv.parentElement!;
  const r = window.devicePixelRatio || 1;
  W = box.clientWidth;
  H = box.clientHeight;
  cv.width = W * r;
  cv.height = H * r;
  cx.setTransform(r, 0, 0, r, 0, 0);
  if (GL) render();
  else draw();
}

function pointAt(i: number): void {
  const [name, ra, dec] = TARGETS[i];
  const p = altAz(apply(skyMatrix(S.time, S.lat, S.lon), vec(ra, dec)));
  if (p.alt < horizonAt(p.az)) {
    msg(`${name} đang ở dưới chân trời vào giờ này.`);
    return;
  }
  msg('');
  if (S.ar) void toggleAr(false);
  S.az = p.az;
  S.alt = clamp(p.alt, 0, 88);
  draw();
}

function setTime(ms: number, live = false): void {
  S.time = ms;
  S.live = live;
  draw();
  info();
}

function init(): void {
  cv = $('sky-canvas') as HTMLCanvasElement;
  cx = cv.getContext('2d')!;
  glcv = $('sky-gl') as HTMLCanvasElement;
  GL = SkyGL.init(glcv);
  if (!GL) {
    glcv.style.display = 'none';
    const modeBtn = $('sky-mode');
    if (modeBtn) modeBtn.style.display = 'none';
  }
  glcv.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    GL = false;
    glcv.style.display = 'none';
    draw();
  });
  glow = document.createElement('canvas');
  glow.width = glow.height = 64;
  const gc = glow.getContext('2d')!;
  const gr = gc.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(190,200,235,1)');
  gr.addColorStop(0.5, 'rgba(170,180,225,0.45)');
  gr.addColorStop(1, 'rgba(160,170,220,0)');
  gc.fillStyle = gr;
  gc.fillRect(0, 0, 64, 64);

  const targetsEl = $('sky-targets')!;
  targetsEl.innerHTML = TARGETS.map((t, i) => `<button data-i="${i}" class="sky-chip">${t[0]}</button>`).join('');
  targetsEl.onclick = e => {
    const b = (e.target as HTMLElement).closest('button');
    if (b) pointAt(+b.dataset.i!);
  };

  const touches = new Map<number, [number, number]>();
  let pinch = 0;
  cv.addEventListener('pointerdown', e => {
    cv.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    pinch = 0;
  });
  cv.addEventListener('pointermove', e => {
    const p = touches.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p[0];
    const dy = e.clientY - p[1];
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) S.fov = clamp((S.fov * pinch) / d, 20, 130);
      pinch = d;
    } else {
      const k = S.fov / Math.min(W, H);
      if (S.ar) S.azFix += dx * k;
      else {
        S.az = (S.az - dx * k + 360) % 360;
        S.alt = clamp(S.alt + dy * k, -20, 89);
      }
    }
    draw();
  });
  const end = (e: PointerEvent) => {
    touches.delete(e.pointerId);
    pinch = 0;
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  cv.addEventListener(
    'wheel',
    e => {
      e.preventDefault();
      S.fov = clamp(S.fov * (e.deltaY > 0 ? 1.1 : 0.9), 20, 130);
      draw();
    },
    { passive: false }
  );

  ($('sky-slider') as HTMLInputElement).oninput = e => {
    const val = Number((e.target as HTMLInputElement).value);
    const day =
      Date.parse(($('sky-date') as HTMLInputElement).value + 'T12:00:00+07:00') -
      (new Date(S.time + TZ).getUTCHours() < 12 ? 86400e3 : 0);
    S.live = false;
    S.time = day + val * 60e3;
    draw();
    info();
  };
  ($('sky-date') as HTMLInputElement).onchange = e => {
    const v = (e.target as HTMLInputElement).value;
    if (!v) return;
    setTime(Date.parse(`${v}T${new Date(S.time + TZ).toISOString().slice(11, 16)}:00+07:00`));
  };
  $('sky-now')!.onclick = () => {
    S.play = false;
    $('sky-play')!.textContent = '▶ Tua';
    setTime(Date.now(), true);
  };
  $('sky-play')!.onclick = () => {
    S.play = !S.play;
    S.live = false;
    $('sky-play')!.textContent = S.play ? '❚❚ Dừng' : '▶ Tua';
  };
  $('sky-gps')!.onclick = useGps;
  $('sky-ar')!.onclick = () => void toggleAr();
  $('sky-close')!.onclick = () => {
    close();
    navAction('map');
  };
  $('sky-more')!.onclick = () => {
    $('sky-panel')!.classList.toggle('hidden');
    resize();
  };
  (['lines', 'labels', 'clouds', 'frame', 'red'] as const).forEach(k => {
    $(`sky-t-${k}`)!.onclick = e => {
      S[k] = !S[k];
      (e.currentTarget as HTMLElement).classList.toggle('on', S[k]);
      if (k === 'red') $('sky-view')!.classList.toggle('sky-red', S.red);
      draw();
    };
  });
  ['sky-focal', 'sky-ap', 'sky-sensor', 'sky-orient'].forEach(id => {
    $(id)!.onchange = () => {
      draw();
      info();
    };
  });
  $('sky-apply')!.onclick = () => {
    const [a, b] = ($('sky-coords') as HTMLInputElement).value.split(/[,\s]+/).filter(Boolean).map(Number);
    if (!(Math.abs(a) <= 90 && Math.abs(b) <= 180)) {
      msg('Tọa độ chưa đúng. Ví dụ: 21.3132, 104.4336');
      return;
    }
    msg('');
    setSite(a, b, 'Tọa độ nhập tay', null, false);
  };
  window.addEventListener('resize', () => S.open && resize());
  $('sky-mode')!.onclick = () => {
    S.photo = !S.photo;
    $('sky-mode')!.textContent = S.photo ? '📷 Ảnh chụp' : '👁 Mắt thường';
    draw();
  };
  $('sky-full')!.onclick = () => {
    S.hideUI = !S.hideUI;
    $('sky-view')!.classList.toggle('sky-clean', S.hideUI);
    $('sky-full')!.textContent = S.hideUI ? '⤡ Hiện bảng' : '⤢ Toàn cảnh';
    resize();
  };
  $('sky-save')!.onclick = savePicture;
}

function savePicture(): void {
  render();
  const out = document.createElement('canvas');
  out.width = cv.width;
  out.height = cv.height;
  const c = out.getContext('2d')!;
  if (GL) c.drawImage(glcv, 0, 0, out.width, out.height);
  c.drawImage(cv, 0, 0);
  const px = out.width / W;
  c.font = `600 ${11 * px}px Inter,system-ui,sans-serif`;
  c.fillStyle = 'rgba(255,255,255,.8)';
  c.fillText(
    `Mô phỏng Trạm Mây • ${S.lat.toFixed(4)}, ${S.lon.toFixed(4)} • ${new Date(S.time + TZ).toISOString().slice(0, 16).replace('T', ' ')}`,
    10 * px,
    out.height - 22 * px
  );
  c.fillText('Ảnh Ngân Hà/Trăng: Solar System Scope (CC BY 4.0)', 10 * px, out.height - 8 * px);
  out.toBlob(b => {
    if (!b) {
      msg('Không lưu được ảnh trên trình duyệt này.');
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b);
    a.download = 'troi-ao.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  });
}

function open(): void {
  if (!cv) init();
  S.open = true;
  $('sky-view')!.classList.remove('hidden');
  S.time = Date.now();
  S.live = true;
  msg('');
  S.lat = state.currentSpot.lat;
  S.lon = state.currentSpot.lon;
  const sm0 = sunMoon(S.time);
  if (sm0.sunAlt > -6) {
    const d = new Date(S.time + TZ).toISOString().slice(0, 10);
    S.time = Date.parse(`${d}T21:00:00+07:00`);
    S.live = false;
    msg('Đang là ban ngày/chạng vạng: hiển thị trước bầu trời 21:00 tối nay.');
    setTimeout(() => S.open && msg(''), 4500);
  }
  setSite(state.currentSpot.lat, state.currentSpot.lon, state.currentSpot.name, state.currentSpot.bortle, false);
  resize();
  info();
  useGps();
  if (GL && !anim) anim = requestAnimationFrame(loop);
  if (timer) clearInterval(timer);
  let tick = 0;
  timer = setInterval(() => {
    if (S.play) setTime(S.time + 5 * 60e3);
    else if (S.live && ++tick % 100 === 0) setTime(Date.now(), true);
  }, 200);
}

function close(): void {
  if (!S.open) return;
  if (S.ar) void toggleAr(false);
  S.open = false;
  S.play = false;
  $('sky-play')!.textContent = '▶ Tua';
  if (timer) clearInterval(timer);
  $('sky-view')!.classList.add('hidden');
}

export const SkyView = {
  open,
  close,
  isOpen: (): boolean => S.open,
  savePicture,
  _test: { isGL: () => GL, S, planets, skyMatrix, apply, altAz, vec, setTime }
};
