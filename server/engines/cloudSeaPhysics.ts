import type { CloudSeaMetrics, TopoType, WmoDecoded } from '../types.ts';
import { inferTopoType } from '../utils/geoAndHttp.ts';

export const PLEVELS = [950, 925, 900, 850, 800, 750, 700, 600] as const;

export type HourlyNumericMap = Record<string, Array<number | null | undefined> | undefined>;

export function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

export function relHumFromDew(t: number, td: number): number {
  const a = 17.625;
  const b = 243.04;
  return Math.min(100, 100 * Math.exp((a * td) / (b + td) - (a * t) / (b + t)));
}

export function dewPointFromTempRH(tempC: number, rhPct: number): number {
  const rh = Math.max(5, Math.min(100, rhPct));
  const a = 17.625;
  const b = 243.04;
  const gamma = Math.log(rh / 100) + (a * tempC) / (b + tempC);
  const td = (b * gamma) / (a - gamma);
  return Math.min(tempC, td);
}

export function applyLapseRateCorrection(
  rawTemp: number,
  rawDew: number,
  modelGridElev: number,
  realPeakElev: number,
  profileHourly: HourlyNumericMap | null = null,
  idx: number | null = null
): { adjTemp: number; adjDew: number; lapseShift: number; source: 'exact' | 'free-air-anomaly' | 'standard' } {
  const elevDiff = realPeakElev - modelGridElev;
  if (Math.abs(elevDiff) < 30) {
    return { adjTemp: rawTemp, adjDew: rawDew, lapseShift: 0, source: 'exact' };
  }

  if (profileHourly && idx !== null && idx !== undefined) {
    const pts: Array<{ h: number; t: number; rh: number | null }> = [];
    PLEVELS.forEach(p => {
      const gh = profileHourly[`geopotential_height_${p}hPa`]?.[idx];
      const t = profileHourly[`temperature_${p}hPa`]?.[idx];
      const rh = profileHourly[`relative_humidity_${p}hPa`]?.[idx];
      if (gh != null && t != null) {
        pts.push({ h: gh, t, rh: rh != null ? rh : null });
      }
    });

    if (pts.length >= 2) {
      pts.sort((a, b) => a.h - b.h);
      const minH = pts[0].h;
      const maxH = pts[pts.length - 1].h;

      const interpFreeAir = (targetH: number) => {
        if (targetH <= minH) {
          const p0 = pts[0];
          const p1 = pts[1];
          const lapse = Math.max(-0.0085, Math.min(0.004, (p1.t - p0.t) / Math.max(50, p1.h - p0.h)));
          return { t: p0.t + lapse * (targetH - p0.h), rh: p0.rh };
        }
        if (targetH >= maxH) {
          const pA = pts[pts.length - 2];
          const pB = pts[pts.length - 1];
          const lapse = Math.max(-0.0085, Math.min(0.004, (pB.t - pA.t) / Math.max(50, pB.h - pA.h)));
          return { t: pB.t + lapse * (targetH - pB.h), rh: pB.rh };
        }
        for (let k = 0; k < pts.length - 1; k++) {
          if (targetH >= pts[k].h && targetH <= pts[k + 1].h) {
            const frac = (targetH - pts[k].h) / Math.max(1, pts[k + 1].h - pts[k].h);
            const tVal = pts[k].t + frac * (pts[k + 1].t - pts[k].t);
            const r0 = pts[k].rh;
            const r1 = pts[k + 1].rh;
            const rhVal = r0 != null && r1 != null ? r0 + frac * (r1 - r0) : (r0 ?? r1 ?? null);
            return { t: tVal, rh: rhVal };
          }
        }
        return null;
      };

      if (
        realPeakElev >= minH - 350 &&
        realPeakElev <= maxH + 450 &&
        modelGridElev >= minH - 350 &&
        modelGridElev <= maxH + 450
      ) {
        const freePeak = interpFreeAir(realPeakElev);
        const freeGrid = interpFreeAir(modelGridElev);
        if (freePeak && freeGrid && !isNaN(freePeak.t) && !isNaN(freeGrid.t)) {
          const deltaTFree = freePeak.t - freeGrid.t;
          const adjTemp = parseFloat((rawTemp + deltaTFree).toFixed(1));
          const rawRH = relHumFromDew(rawTemp, Math.min(rawDew, rawTemp));
          const deltaRHFree =
            freePeak.rh != null && freeGrid.rh != null ? Math.max(-25, Math.min(25, freePeak.rh - freeGrid.rh)) : 0;
          const adjRH = Math.max(10, Math.min(100, rawRH + deltaRHFree));
          const adjDew = parseFloat(dewPointFromTempRH(adjTemp, adjRH).toFixed(1));
          return {
            adjTemp,
            adjDew,
            lapseShift: parseFloat(deltaTFree.toFixed(1)),
            source: 'free-air-anomaly'
          };
        }
      }
    }
  }

  const tempShift = -(elevDiff / 100) * 0.65;
  const dewShift = -(elevDiff / 100) * 0.15;
  const adjTemp = parseFloat((rawTemp + tempShift).toFixed(1));
  const adjDew = parseFloat(Math.min(adjTemp, rawDew + dewShift).toFixed(1));
  return { adjTemp, adjDew, lapseShift: parseFloat(tempShift.toFixed(1)), source: 'standard' };
}

export function decodeWMOCode(code: number, isNight = false): WmoDecoded {
  const c = Number(code || 0);
  if (c === 0) return isNight ? { icon: '🌙', label: 'Trời quang sao (Đêm)' } : { icon: '☀️', label: 'Trời quang mây tạnh' };
  if (c === 1) return isNight ? { icon: '🌙', label: 'Ít mây, quang sao' } : { icon: '🌤️', label: 'Ít mây, nắng đẹp' };
  if (c === 2) return isNight ? { icon: '☁️', label: 'Mây rải rác (Đêm)' } : { icon: '⛅', label: 'Mây rải rác' };
  if (c === 3) return { icon: '☁️', label: 'Trời nhiều mây, âm u' };
  if (c === 45 || c === 48) return { icon: '🌫️', label: 'Sương mù dày / Sương muối' };
  if (c >= 51 && c <= 57) return { icon: '🌦️', label: 'Mưa phùn / Mưa bụi núi cao' };
  if (c >= 61 && c <= 65) return { icon: '🌧️', label: 'Mưa rào nhẹ đến vừa' };
  if (c >= 66 && c <= 77) return { icon: '❄️', label: 'Mưa băng giá / Băng tuyết' };
  if (c >= 80 && c <= 82) return { icon: '⛈️', label: 'Mưa rào bất chợt' };
  if (c >= 95) return { icon: '⚡', label: 'Dông lốc & Sấm sét' };
  return { icon: '⛅', label: 'Mây thay đổi' };
}

export function degToCompassVN(deg: number): string {
  const dirs = ['B', 'ĐB', 'Đ', 'ĐN', 'N', 'TN', 'T', 'TB'];
  return dirs[Math.round(((deg || 0) % 360) / 45) % 8];
}

export function parseHourFromIsoTime(isoTimeStr: string | undefined, fallbackHr: number): number {
  if (!isoTimeStr || !isoTimeStr.includes('T')) return fallbackHr;
  const timePart = isoTimeStr.split('T')[1];
  const parts = timePart.split(':');
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1] || '0', 10);
  if (isNaN(h)) return fallbackHr;
  return Math.min(23, Math.max(0, m >= 30 ? h + 1 : h));
}

export function isValleyGridFogArtifact({
  peakElev,
  gridElev = peakElev,
  rainMm = 0,
  wmoCode = 0,
  visKm = 10,
  cMid = 0,
  peakRH = 80,
  hasProfile = false,
  profileTopASL = null,
  orographicUpliftM = 0,
  peakFreeRH = null,
  peakFreeCC = null
}: {
  peakElev: number;
  gridElev?: number;
  rainMm?: number;
  wmoCode?: number;
  visKm?: number;
  cMid?: number;
  peakRH?: number;
  hasProfile?: boolean;
  profileTopASL?: number | null;
  orographicUpliftM?: number;
  peakFreeRH?: number | null;
  peakFreeCC?: number | null;
}): boolean {
  const elevGap = peakElev - gridElev;
  if (elevGap <= 250 || rainMm >= 0.15) return false;
  const rawLooksFoggy = wmoCode === 45 || wmoCode === 48 || visKm <= 2.2;
  if (!rawLooksFoggy) return false;

  if (hasProfile) {
    const topBelowPeak = profileTopASL == null || profileTopASL + orographicUpliftM * 0.65 < peakElev - 25;
    const freeAirDry = (peakFreeRH == null || peakFreeRH < 88) && (peakFreeCC == null || peakFreeCC < 70);
    return topBelowPeak && freeAirDry;
  }
  return peakElev > 2200 && elevGap > 450 && cMid < 75 && peakRH < 88;
}

export function evaluatePeakFogStatus({
  peakElev,
  gridElev = peakElev,
  cLow,
  cMid,
  cTot = 0,
  rh,
  temp,
  dew,
  visKm,
  cloudBaseASL,
  rainMm = 0,
  wmoCode = 0,
  hasProfile = false,
  profileTopASL = null,
  orographicUpliftM = 0,
  peakFreeRH = null,
  peakFreeCC = null
}: {
  peakElev: number;
  gridElev?: number;
  cLow: number;
  cMid: number;
  cTot?: number;
  rh: number;
  temp: number;
  dew: number;
  visKm: number;
  cloudBaseASL: number;
  rainMm?: number;
  wmoCode?: number;
  hasProfile?: boolean;
  profileTopASL?: number | null;
  orographicUpliftM?: number;
  peakFreeRH?: number | null;
  peakFreeCC?: number | null;
}): boolean {
  const elevGap = peakElev - gridElev;
  const gridArtifact = isValleyGridFogArtifact({
    peakElev,
    gridElev,
    rainMm,
    wmoCode,
    visKm,
    cMid,
    peakRH: rh,
    hasProfile,
    profileTopASL,
    orographicUpliftM,
    peakFreeRH,
    peakFreeCC
  });
  const isGridSurfaceTrapped = elevGap > 250 && rainMm < 0.15 && (gridArtifact || (wmoCode !== 45 && wmoCode !== 48));
  const effVisKm = isGridSurfaceTrapped ? Math.max(visKm, 12.0) : visKm;

  if (effVisKm <= 1.8) return true;
  if ((wmoCode === 45 || wmoCode === 48) && !gridArtifact) return true;
  if (
    (rainMm >= 0.25 || (wmoCode >= 51 && wmoCode <= 99)) &&
    (rh >= 85 || cLow >= 65 || cMid >= 75 || cTot >= 85 || effVisKm <= 5.5)
  ) {
    return true;
  }
  if (effVisKm >= 6.0 && rh < 86 && rainMm < 0.15) return false;
  if (peakElev > 2200) {
    return (
      (cMid >= 82 && rh >= 90 && effVisKm <= 5.5) ||
      (cLow + cMid >= 145 && rh >= 88 && (elevGap <= 300 || cMid >= 65)) ||
      (temp - dew <= 0.4 && rh >= 95 && (cMid >= 55 || (elevGap <= 250 && cLow + cMid >= 50)) && effVisKm <= 5.5)
    );
  }
  return (
    (cLow >= 80 && rh >= 89 && cloudBaseASL <= peakElev + 30 && effVisKm <= 5.5) ||
    (cLow + cMid >= 145 && rh >= 88 && cloudBaseASL <= peakElev + 50) ||
    (temp - dew <= 0.5 && rh >= 94 && (cLow >= 45 || cMid >= 65) && effVisKm <= 5.5)
  );
}

export function resolveSummitAtmosphere({
  peakElev,
  gridElev = peakElev,
  rawVisKm,
  rawWmoCode,
  peakTemp,
  peakDew,
  peakRH,
  cLow = 0,
  cMid = 0,
  cHigh = 0,
  rainMm = 0,
  isNight = false,
  cloudMetrics
}: {
  peakElev: number;
  gridElev?: number;
  rawVisKm: number;
  rawWmoCode: number;
  peakTemp: number;
  peakDew: number;
  peakRH: number;
  cLow?: number;
  cMid?: number;
  cHigh?: number;
  rainMm?: number;
  isNight?: boolean;
  cloudMetrics?: CloudSeaMetrics | null;
}): { visKm: number; wmoCode: number; wmo: WmoDecoded; fogRisk: number; gridBiasCorrected: boolean } {
  const elevGap = peakElev - gridElev;
  const isFogged = !!cloudMetrics?.isPeakFoggedIn;
  const gridBiasCorrected =
    !!cloudMetrics?.gridBiasCorrected ||
    (!isFogged && elevGap > 250 && rainMm < 0.15 && (rawWmoCode === 45 || rawWmoCode === 48 || rawVisKm < 4.5));

  let effVisKm = rawVisKm;
  if (isFogged) {
    effVisKm = parseFloat(Math.min(rawVisKm, rainMm >= 0.5 ? 0.8 : 1.4).toFixed(1));
  } else if (gridBiasCorrected || (elevGap > 250 && rawVisKm < 5.0 && rainMm < 0.15)) {
    const clearEst = 22.0 - cMid * 0.06 - cHigh * 0.03 - Math.max(0, peakRH - 70) * 0.15;
    effVisKm = parseFloat(Math.max(10.5, Math.min(24.0, clearEst)).toFixed(1));
  }

  let effWmoCode = rawWmoCode;
  if (isFogged && rawWmoCode < 45) {
    effWmoCode = peakTemp <= 0 ? 48 : 45;
  } else if (!isFogged && (rawWmoCode === 45 || rawWmoCode === 48)) {
    const upperSky = Math.max(cMid, cHigh * 0.75);
    effWmoCode = upperSky >= 75 ? 3 : upperSky >= 40 ? 2 : upperSky >= 15 ? 1 : 0;
  }

  const wmo = decodeWMOCode(effWmoCode, isNight);
  if (gridBiasCorrected && !isFogged && (rawWmoCode === 45 || rawWmoCode === 48)) {
    wmo.label = `${wmo.label} (Trên biển mây)`;
  }

  const dewSpread = Math.max(0, peakTemp - peakDew);
  const continuousFog = clamp01((2.5 - dewSpread) / 2.5) * 52 + clamp01((10 - effVisKm) / 8.5) * 48;
  const fogRisk = isFogged
    ? Math.max(85, Math.min(100, Math.round(continuousFog)))
    : Math.min(45, Math.max(2, Math.round(continuousFog * 0.65)));

  return {
    visKm: effVisKm,
    wmoCode: effWmoCode,
    wmo,
    fogRisk,
    gridBiasCorrected
  };
}

export function calcOpticalHorizonBlock(
  midHourly: HourlyNumericMap | undefined,
  farHourly: HourlyNumericMap | undefined,
  idx: number,
  peakElev: number
): number {
  const low80 = midHourly?.cloud_cover_low?.[idx] ?? 0;
  const mid80 = midHourly?.cloud_cover_mid?.[idx] ?? 0;
  const high80 = midHourly?.cloud_cover_high?.[idx] ?? 0;

  const low160 = farHourly?.cloud_cover_low?.[idx] ?? 0;
  const mid160 = farHourly?.cloud_cover_mid?.[idx] ?? 0;
  const high160 = farHourly?.cloud_cover_high?.[idx] ?? 0;

  let block80 = 0;
  let block160 = 0;
  if (peakElev >= 2000) {
    block80 = Math.max(mid80 * 0.5, high80 * 0.8);
    block160 = Math.max(mid160 * 0.5, high160 * 0.8);
  } else if (peakElev >= 1200) {
    block80 = Math.max(low80 * 0.4, mid80 * 0.75, high80 * 0.65);
    block160 = Math.max(mid160 * 0.75, high160 * 0.7);
  } else {
    block80 = Math.max(low80, mid80 * 0.85, high80 * 0.45);
    block160 = Math.max(low160 * 0.85, mid160 * 0.85, high160 * 0.55);
  }
  return Math.round(block80 * 0.6 + block160 * 0.4);
}

export function getDynamicRHThreshold(h: number): number {
  return Math.max(76, Math.min(87, 76 + (h - 700) / 220));
}

export function calcPrevWindowRain(precipArr: Array<number | null | undefined> | undefined, endIdx: number, lookbackHrs = 12): number {
  if (!Array.isArray(precipArr) || endIdx <= 0) return 0;
  let sum = 0;
  const startIdx = Math.max(0, endIdx - lookbackHrs);
  for (let k = startIdx; k < endIdx; k++) {
    sum += Number(precipArr[k] ?? 0);
  }
  return parseFloat(sum.toFixed(1));
}

export function getEffectiveValleyElev(peakElev: number, rawValleyElev: number): number {
  if (peakElev <= 300) return rawValleyElev;
  const maxDrop = peakElev > 2200 ? 1250 : peakElev > 1400 ? 800 : 550;
  return Math.max(rawValleyElev, peakElev - maxDrop);
}

interface ProfileNode {
  h: number;
  T: number;
  Td?: number;
  RH: number;
  cc: number;
  ws: number | null;
  anchor: boolean;
}

interface SaturatedLayer {
  base: number;
  top: number;
  maxRH: number;
  maxExcess: number;
  maxCC: number;
  meanCC: number;
  density: number;
  open: boolean;
}

function buildProfileNodes(
  hourly: HourlyNumericMap,
  idx: number,
  valleyElev: number,
  vTemp: number,
  vDew: number,
  vCLow: number,
  peakElev: number
): ProfileNode[] {
  const nodes: ProfileNode[] = [
    {
      h: valleyElev,
      T: vTemp,
      Td: Math.min(vDew, vTemp),
      RH: relHumFromDew(vTemp, Math.min(vDew, vTemp)),
      cc: vCLow,
      ws: null,
      anchor: true
    }
  ];
  if (!hourly) return nodes;
  PLEVELS.forEach(p => {
    const gh = hourly[`geopotential_height_${p}hPa`]?.[idx];
    const T = hourly[`temperature_${p}hPa`]?.[idx];
    const RH = hourly[`relative_humidity_${p}hPa`]?.[idx];
    if (gh == null || T == null || RH == null) return;
    if (gh < valleyElev + 40 || gh > peakElev + 1800) return;
    nodes.push({
      h: gh,
      T,
      RH,
      cc: hourly[`cloud_cover_${p}hPa`]?.[idx] ?? 0,
      ws: hourly[`wind_speed_${p}hPa`]?.[idx] ?? null,
      anchor: false
    });
  });
  nodes.sort((a, b) => a.h - b.h);
  return nodes;
}

function findSaturatedLayers(nodes: ProfileNode[]): SaturatedLayer[] {
  const thr = nodes.map(n => getDynamicRHThreshold(n.h));
  const m = nodes.map((n, idx) =>
    n.cc >= 50 && n.RH >= thr[idx] - 5 ? Math.max(n.RH, thr[idx] + Math.min(9.5, (n.cc - 50) * 0.22)) : n.RH
  );
  const exc = m.map((val, idx) => val - thr[idx]);

  const valleyLCLFloor = nodes[0]
    ? nodes[0].h + Math.max(0, Math.round(125 * (nodes[0].T - (nodes[0].Td ?? nodes[0].T))))
    : 0;
  const crossZero = (a: number, b: number) => {
    const f = exc[a] / Math.max(0.1, exc[a] - exc[b]);
    const rawH = nodes[a].h + f * (nodes[b].h - nodes[a].h);
    return a === 0 || b === 0 ? Math.max(rawH, valleyLCLFloor) : rawH;
  };

  const layers: SaturatedLayer[] = [];
  let i = 0;
  while (i < nodes.length) {
    if (exc[i] >= 0) {
      let j = i;
      while (j + 1 < nodes.length && exc[j + 1] >= 0) j++;
      const open = j === nodes.length - 1;
      let startNodeIdx = i;
      let base = startNodeIdx === 0 ? Math.max(nodes[0].h, valleyLCLFloor) : crossZero(startNodeIdx, startNodeIdx - 1);
      const top = open ? nodes[j].h + 140 : crossZero(j, j + 1);

      if (base >= top - 25) {
        if (startNodeIdx === 1 && j > 1) {
          startNodeIdx = 2;
          base = crossZero(startNodeIdx, startNodeIdx - 1);
        }
        if (base >= top - 25) {
          i = j + 1;
          continue;
        }
      }

      let maxRH = 0;
      let maxExcess = 0;
      let maxCC = 0;
      let sumCC = 0;
      let density = 0;
      for (let k = startNodeIdx; k <= j; k++) {
        maxRH = Math.max(maxRH, nodes[k].RH);
        maxExcess = Math.max(maxExcess, exc[k]);
        maxCC = Math.max(maxCC, nodes[k].cc);
        sumCC += nodes[k].cc;
      }
      for (let k = startNodeIdx; k < j; k++) {
        const segDz = Math.max(10, nodes[k + 1].h - nodes[k].h);
        const avgExc = Math.max(0, (exc[k] + exc[k + 1]) / 2);
        density += Math.pow(avgExc, 1.35) * segDz;
      }
      if (startNodeIdx === j) {
        density = Math.pow(Math.max(1, exc[startNodeIdx]), 1.35) * Math.max(80, top - base);
      }

      layers.push({
        base,
        top,
        maxRH,
        maxExcess,
        maxCC,
        meanCC: sumCC / (j - startNodeIdx + 1),
        density,
        open
      });
      i = j + 1;
    } else {
      i++;
    }
  }
  return layers;
}

function interpAt(nodes: ProfileNode[], h: number, key: 'T' | 'RH' | 'cc' | 'ws'): number | null {
  const pts = nodes.filter(n => n[key] !== null && n[key] !== undefined);
  if (!pts.length) return null;
  if (h <= pts[0].h) return pts[0][key] as number;
  if (h >= pts[pts.length - 1].h) return pts[pts.length - 1][key] as number;
  for (let k = 0; k < pts.length - 1; k++) {
    if (h >= pts[k].h && h <= pts[k + 1].h) {
      const f = (h - pts[k].h) / Math.max(1, pts[k + 1].h - pts[k].h);
      const a = pts[k][key] as number;
      const b = pts[k + 1][key] as number;
      return a + f * (b - a);
    }
  }
  return null;
}

function analyzeInversionAtTop(nodes: ProfileNode[], top: number) {
  const t0 = interpAt(nodes, top, 'T');
  const rh0 = interpAt(nodes, top, 'RH');
  let bestDeltaT = -99;
  let maxRhDrop = 0;
  [150, 300, 500, 800].forEach(d => {
    const t = interpAt(nodes, top + d, 'T');
    const rh = interpAt(nodes, top + d, 'RH');
    if (t !== null && t0 !== null) bestDeltaT = Math.max(bestDeltaT, t - t0);
    if (rh !== null && rh0 !== null && d <= 500) maxRhDrop = Math.max(maxRhDrop, rh0 - rh);
  });
  const t500 = interpAt(nodes, top + 500, 'T');
  const lapse = t0 !== null && t500 !== null ? (t0 - t500) / 0.5 : 6.5;
  return {
    delta: bestDeltaT <= -99 ? -99 : parseFloat(bestDeltaT.toFixed(1)),
    lapse: parseFloat(lapse.toFixed(1)),
    rhDrop: Math.round(maxRhDrop)
  };
}

export function calcOrographicWindAlignment(windDirDeg: number | null | undefined, windAspectDeg: number | null | undefined): number {
  if (windDirDeg === null || windDirDeg === undefined || windAspectDeg === null || windAspectDeg === undefined) {
    return 0;
  }
  const diffRad = ((windDirDeg - windAspectDeg) * Math.PI) / 180;
  return parseFloat(Math.cos(diffRad).toFixed(2));
}

function clearanceFactor(d: number, isOrographicSpillover = false, peakElev = 1600, topoType: TopoType = 'valley_basin'): number {
  if (isOrographicSpillover) {
    if (d < -35) return 0;
    if (d < 20) return 0.65 + (0.35 * (d + 35)) / 55;
    if (d <= 240) return 1.0;
    if (d <= 600) return 1.0 - (0.35 * (d - 240)) / 360;
    return Math.max(0.25, 0.65 - (0.4 * (d - 600)) / 700);
  }
  if (d < 10) return 0;
  if (d < 75) return 0.55 + (0.45 * (d - 10)) / 65;

  const idealMaxD = topoType === 'high_ridge' || peakElev >= 2200 ? 1350 : peakElev >= 1500 ? 780 : 550;
  const fadeEndD = idealMaxD + 550;

  if (d <= idealMaxD) return 1.0;
  if (d <= fadeEndD) return 1.0 - (0.25 * (d - idealMaxD)) / 550;
  if (d <= fadeEndD + 650) return 0.75 - (0.35 * (d - fadeEndD)) / 650;
  return Math.max(0.25, 0.4 - (0.15 * (d - (fadeEndD + 650))) / 800);
}

function estimateCloudBurnOff({
  thickness,
  density,
  hasTrueInversion,
  maxInvDelta,
  hasDrySubsidenceCap,
  cMid,
  cHigh,
  effWind
}: {
  thickness: number;
  density: number;
  hasTrueInversion: boolean;
  maxInvDelta: number;
  hasDrySubsidenceCap: boolean;
  cMid: number;
  cHigh: number;
  effWind: number;
}): string {
  if (!thickness || thickness < 40) return 'Tan sớm trước 06:30';
  let persistenceScore = thickness / 120 + (density || 0) / 1600;
  if (hasTrueInversion) persistenceScore += 1.2 + Math.min(1.5, maxInvDelta * 0.5);
  else if (hasDrySubsidenceCap) persistenceScore += 0.8;
  if (cMid + cHigh >= 80) persistenceScore += 0.9;
  if (effWind >= 18) persistenceScore -= 0.9;

  if (persistenceScore >= 4.2) return 'Bền vững • Giữ mây tới 09:00–10:30';
  if (persistenceScore >= 2.7) return 'Ổn định • Thường tan dần sau 08:00–08:45';
  if (persistenceScore >= 1.6) return 'Mỏng • Săn sớm trước 07:15–07:45';
  return 'Tan nhanh ngay khi nắng lên (~06:45)';
}

export interface UnifiedCloudSeaArgs {
  peakElev: number;
  gridElev?: number;
  valleyElev: number;
  vTemp: number;
  vDew: number;
  vCLow: number;
  peakTemp: number;
  peakDew: number;
  peakRH: number;
  cLow: number;
  cMid: number;
  cHigh: number;
  wind: number;
  windDirDeg?: number | null;
  windAspect?: number | null;
  topoType?: TopoType | null;
  visKm: number;
  rainMm?: number;
  prevRainMm?: number;
  wmoCode?: number;
  solarHour?: number | null;
  t850?: number | null;
  t925?: number | null;
  gh850?: number | null;
  profileSrc?: { hourly: HourlyNumericMap; idx: number } | null;
}

export function calculateUnifiedCloudSeaMetrics(args: UnifiedCloudSeaArgs): CloudSeaMetrics {
  const {
    peakElev,
    gridElev = peakElev,
    valleyElev: rawValleyElev,
    vTemp,
    vDew,
    vCLow,
    peakTemp,
    peakDew,
    peakRH,
    cLow,
    cMid,
    cHigh,
    wind,
    windDirDeg = null,
    windAspect = null,
    topoType: rawTopoType = null,
    visKm,
    rainMm = 0,
    prevRainMm = 0,
    wmoCode = 0,
    solarHour = null,
    profileSrc
  } = args;

  const reliefDropRaw = Math.max(0, peakElev - rawValleyElev);
  const topoType = rawTopoType || inferTopoType(peakElev, reliefDropRaw);
  const oroAlign = calcOrographicWindAlignment(windDirDeg, windAspect);

  const valleyElev = getEffectiveValleyElev(peakElev, rawValleyElev);
  const valleyLiftM = Math.max(0, valleyElev - rawValleyElev);
  const effVTemp = parseFloat((vTemp - (valleyLiftM / 100) * 0.65).toFixed(2));
  const effVDew = parseFloat(Math.min(effVTemp, vDew - (valleyLiftM / 100) * 0.15).toFixed(2));

  if (!profileSrc || !profileSrc.hourly) {
    return calculateLegacyCloudSeaMetrics({ ...args, valleyElev, vTemp: effVTemp, vDew: effVDew });
  }
  const nodes = buildProfileNodes(profileSrc.hourly, profileSrc.idx, valleyElev, effVTemp, effVDew, vCLow, peakElev);
  if (nodes.length < 4) {
    return calculateLegacyCloudSeaMetrics({ ...args, valleyElev, vTemp: effVTemp, vDew: effVDew });
  }

  const reliefDrop = Math.max(0, peakElev - valleyElev);
  const layers = findSaturatedLayers(nodes);
  const below = layers.filter(l => l.base < peakElev - 20);
  let main: SaturatedLayer | null = below.length ? { ...below.reduce((a, b) => (b.top > a.top ? b : a)) } : null;
  const upperLayers = layers.filter(l => l.base >= peakElev - 20 && l.base < peakElev + 2000);
  const lowestUpperLayer = upperLayers.length ? upperLayers.reduce((a, b) => (b.base < a.base ? b : a)) : null;
  const lclBase = valleyElev + Math.max(0, Math.round(125 * (effVTemp - effVDew)));

  const valleyDewSpread = effVTemp - effVDew;
  const upperSkyOpen = cMid * 0.7 + cHigh * 0.3 <= 55;
  let isRadiationValleyFog = false;
  if (!main && reliefDrop >= 80 && valleyDewSpread <= 1.7 && wind <= 10 && rainMm === 0 && upperSkyOpen && (vCLow >= 18 || valleyDewSpread <= 1.0)) {
    const radTop = Math.round(valleyElev + Math.min(reliefDrop * 0.65, 220));
    main = {
      base: valleyElev,
      top: radTop,
      maxRH: Math.round(relHumFromDew(effVTemp, Math.min(effVDew, effVTemp))),
      maxExcess: Math.max(2, (1.9 - valleyDewSpread) * 4),
      maxCC: Math.max(vCLow, 45),
      meanCC: Math.max(vCLow, 40),
      density: Math.max(700, (1.9 - valleyDewSpread) * 1500),
      open: false
    };
    isRadiationValleyFog = true;
  }

  const preInv = main ? analyzeInversionAtTop(nodes, main.top) : { delta: -99, lapse: 6.5, rhDrop: 0 };
  const capSuppression = preInv.delta >= 1.5 ? 0.55 : preInv.delta >= 0.2 ? 0.75 : 1.0;

  const wsTopInit = main ? interpAt(nodes, main.top, 'ws') : null;
  const effWind = wsTopInit !== null ? 0.6 * wsTopInit + 0.4 * wind : wind;
  const slopeFactor = clamp01(reliefDrop / 900);
  const windwardMultiplier = 1 + 0.42 * oroAlign;
  const orographicUpliftM = Math.max(
    5,
    Math.round((20 + Math.max(0, effWind - 4) * (3.2 + 1.4 * slopeFactor)) * windwardMultiplier * capSuppression)
  );

  const peakFreeRH = interpAt(nodes, peakElev, 'RH');
  const peakFreeCC = interpAt(nodes, peakElev, 'cc');
  const peakFreeWS = interpAt(nodes, peakElev, 'ws');
  const elevGap = peakElev - gridElev;

  const gridBiasCorrected = isValleyGridFogArtifact({
    peakElev,
    gridElev,
    rainMm,
    wmoCode,
    visKm,
    cMid,
    peakRH,
    hasProfile: true,
    profileTopASL: main ? main.top : null,
    orographicUpliftM,
    peakFreeRH,
    peakFreeCC
  });

  const hasActivePrecip = rainMm > 0.2 || (wmoCode >= 51 && wmoCode <= 99) || ((wmoCode === 45 || wmoCode === 48) && !gridBiasCorrected);
  const thickCloudMass = (cLow + cMid >= 145 && (elevGap <= 300 || cMid >= 65)) || (cMid >= 82 && peakRH >= 86);
  const effVisKm =
    elevGap > 250 && rainMm < 0.15 && (gridBiasCorrected || (wmoCode !== 45 && wmoCode !== 48)) ? Math.max(visKm, 12.0) : visKm;

  const surfaceSupportsFog =
    peakRH >= 89 ||
    (peakFreeRH !== null && peakFreeRH >= 90) ||
    effVisKm <= 4.5 ||
    (peakTemp - peakDew <= 0.7 && peakRH >= 86) ||
    (hasActivePrecip && (peakRH >= 82 || cLow >= 60 || cMid >= 65)) ||
    (thickCloudMass && peakRH >= 86);

  let topClamped = false;
  const fogByProfile = !!main && main.top + orographicUpliftM * 0.65 >= peakElev - 8 && surfaceSupportsFog;
  const fogByUpperLayer = upperLayers.some(
    l => l.base <= peakElev + 15 && l.top >= peakElev - 10 && l.maxCC >= 55 && (peakRH >= 86 || (peakFreeRH !== null && peakFreeRH >= 86))
  );
  let isPeakFoggedIn =
    fogByProfile ||
    fogByUpperLayer ||
    evaluatePeakFogStatus({
      peakElev,
      gridElev,
      cLow,
      cMid,
      cTot: Math.max(cLow, cMid, cHigh),
      rh: peakRH,
      temp: peakTemp,
      dew: peakDew,
      visKm: effVisKm,
      cloudBaseASL: main ? main.base : lclBase,
      rainMm,
      wmoCode,
      hasProfile: true,
      profileTopASL: main ? main.top : null,
      orographicUpliftM,
      peakFreeRH,
      peakFreeCC
    });

  if (main && main.top >= peakElev && (peakRH >= 89 || cLow + cMid >= 145 || rainMm > 0.2)) {
    isPeakFoggedIn = true;
  }

  if (main && !isPeakFoggedIn && main.top >= peakElev - 30) {
    if (cMid < 50 && peakRH < 86 && rainMm === 0 && effWind <= 18) {
      main.top = Math.max(main.base + 80, peakElev - 30);
      topClamped = true;
    } else {
      isPeakFoggedIn = true;
    }
  }

  const inv = main && !isPeakFoggedIn ? analyzeInversionAtTop(nodes, main.top) : { delta: -99, lapse: 6.5, rhDrop: 0 };
  const hasTrueInversion = inv.delta >= 0.2;
  const hasDrySubsidenceCap = !hasTrueInversion && inv.lapse <= 4.5 && inv.rhDrop >= 18;
  const isIsothermalCap = !hasTrueInversion && !hasDrySubsidenceCap && inv.lapse <= 4.5 && inv.delta > -99;

  let inversionStrength = 'Không có';
  if (inv.delta >= 2) inversionStrength = `Rất mạnh (+${inv.delta}°C)`;
  else if (hasTrueInversion) inversionStrength = `Nghịch nhiệt vừa (+${inv.delta}°C)`;
  else if (hasDrySubsidenceCap) inversionStrength = `Nắp khô sụt giáng (-${inv.rhDrop}% RH)`;
  else if (isIsothermalCap) inversionStrength = `Ổn định đẳng nhiệt (${inv.lapse}°C/km)`;
  else if (inv.delta > -99) inversionStrength = `Không có (Giảm ${inv.lapse}°C/km)`;

  const pts = { L: 0, C: 0, I: 0, W: 0, S: 0 };
  let cloudType = 'Không biển mây';
  let regimeLabel = 'Khí quyển khô';
  let cloudBadgeColor = 'bg-slate-800 text-slate-300';
  let cloudSeaScore = 3;
  let thickness = 0;
  let clearance: number | null = null;
  let effectiveClearance: number | null = null;
  let confidence = 'Trung bình';
  let localCloudTop: number | null = null;

  if (main) {
    thickness = Math.round(Math.max(0, main.top - Math.max(main.base, valleyElev)));
    clearance = Math.round(peakElev - main.top);
    effectiveClearance = Math.round(clearance - orographicUpliftM);
  }

  const postRainBoost =
    rainMm === 0 && prevRainMm >= 1.5 && prevRainMm <= 22 && effWind <= 16
      ? prevRainMm >= 3 && prevRainMm <= 14
        ? 10
        : 6
      : 0;

  if (peakElev > 120 && reliefDrop > 60) {
    if (isPeakFoggedIn) {
      cloudType = 'Mù đỉnh';
      regimeLabel = 'Đỉnh chìm trong mây/sương mù';
      cloudBadgeColor = 'bg-amber-500/20 text-amber-300 border border-amber-500/40';
      cloudSeaScore = Math.min(18, Math.max(8, Math.round(vCLow * 0.15)));
      pts.L = cloudSeaScore;
      confidence = fogByProfile ? 'Cao' : 'Trung bình';
    } else if (!main && lowestUpperLayer === null && lclBase < peakElev - 40 && effVTemp - effVDew <= 3.5 && Math.max(vCLow, cLow) >= 44) {
      const effLow = Math.max(vCLow, cLow);
      const subGridTop = Math.min(peakElev - 45, lclBase + Math.max(120, Math.round((peakElev - lclBase) * 0.62)));
      const estClearance = Math.max(45, peakElev - subGridTop);
      localCloudTop = Math.round(subGridTop);
      thickness = Math.max(80, localCloudTop - lclBase);
      clearance = Math.round(estClearance);
      effectiveClearance = clearance;
      const isoBonus = topoType === 'isolated_peak' ? 1.15 : 1.0;
      pts.L = Math.min(34, Math.round(30 * clamp01(effLow / 92) * isoBonus));
      pts.C = Math.round(20 * clearanceFactor(estClearance, false, peakElev, topoType));
      pts.I = hasTrueInversion ? 10 : hasDrySubsidenceCap ? 7 : isIsothermalCap ? 5 : 2;
      pts.W = Math.round(8 * (effWind <= 12 ? 1 : effWind <= 20 ? 0.6 : effWind <= 28 ? 0.25 : 0));
      const skyBlock = Math.max(cMid ?? 0, (cHigh ?? 0) * 0.5);
      const skyF = clamp01(1 - (skyBlock - 40) / 60);
      pts.S = Math.min(16, Math.round(8 * skyF) + (effVTemp - effVDew <= 2.5 ? 4 : 1) + Math.round(postRainBoost * 0.6));
      cloudSeaScore = Math.min(82, Math.max(35, pts.L + pts.C + pts.I + pts.W + pts.S));
      cloudType = cloudSeaScore >= 52 ? 'Biển mây' : 'Mây thung lũng';
      regimeLabel = 'Mây tầng thấp địa phương dưới đỉnh';
      cloudBadgeColor =
        cloudSeaScore >= 52
          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
          : 'bg-sky-500/20 text-sky-300 border border-sky-500/30';
      confidence = 'Trung bình (mây thấp địa phương)';
    } else if (!main) {
      const isCloudCeilingAbove = lowestUpperLayer !== null || (lclBase >= peakElev - 40 && Math.max(vCLow, cLow) >= 35);
      if (isCloudCeilingAbove) {
        const deckBase = lowestUpperLayer ? Math.round(lowestUpperLayer.base) : lclBase;
        const aboveGap = Math.max(20, deckBase - peakElev);
        cloudSeaScore = Math.max(2, Math.min(15, Math.round(14 - aboveGap / 80)));
        pts.L = cloudSeaScore;
        cloudType = 'Mây trên đỉnh';
        regimeLabel = `Trần mây nằm cao hơn đỉnh (+${aboveGap}m)`;
        cloudBadgeColor = 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30';
        confidence = lowestUpperLayer ? 'Cao (ECMWF đa tầng)' : 'Trung bình';
      } else {
        cloudSeaScore = Math.max(
          2,
          Math.min(24, Math.round(vCLow * 0.25 + (effVTemp - effVDew <= 2 ? 4 : 0) + postRainBoost * 0.35))
        );
        pts.L = cloudSeaScore;
        if (vCLow >= 15 && lclBase < peakElev) {
          cloudType = 'Mây thưa';
          regimeLabel = 'Mây phân tán nhẹ';
          cloudBadgeColor = 'bg-sky-500/15 text-sky-300 border border-sky-500/30';
        } else if (effVTemp - effVDew <= 1.2 && peakRH >= 90 && effWind <= 10) {
          cloudType = 'Sương nhẹ';
          regimeLabel = 'Sương ẩm sát mặt đất';
          cloudBadgeColor = 'bg-teal-500/15 text-teal-300 border border-teal-500/30';
        }
        confidence = vCLow >= 38 ? 'Thấp (mây thấp nhưng profile không bão hòa)' : 'Cao';
      }
    } else {
      const isMiddaySun = solarHour !== null && solarHour >= 9 && solarHour <= 16;
      const valleyDryGap = Math.max(0, effVTemp - effVDew);
      const solarEvapFactor = isMiddaySun
        ? valleyDryGap >= 4.0 && peakRH < 82
          ? 0.38
          : valleyDryGap >= 2.5
            ? 0.62
            : 0.85
        : 1.0;

      const minSpillWind = topoType === 'saddle_ridge' && oroAlign >= 0.35 ? 7 : 9;
      const effClrNum = effectiveClearance ?? 0;
      const isOrographicSpillover =
        effClrNum >= -20 &&
        effClrNum <= 135 &&
        effWind >= minSpillWind &&
        effWind <= 24 &&
        oroAlign >= -0.25 &&
        peakRH < 88 &&
        reliefDrop >= 300 &&
        (!isMiddaySun || (vCLow >= 55 && valleyDryGap <= 2.8));

      const satStrength = clamp01(main.maxExcess / 11);
      const densityNorm = clamp01((main.density || 0) / 2800);
      const cover = clamp01((0.5 * Math.max(vCLow, cLow * 0.9, main.maxCC)) / 100 + 0.3 * satStrength + 0.2 * densityNorm);
      const thkRaw = clamp01(thickness / 230);
      const thkF = thickness >= 70 ? thkRaw : thkRaw * 0.55;
      pts.L = Math.round(38 * cover * (0.42 + 0.58 * thkF));
      pts.C = Math.round(24 * clearanceFactor(effClrNum, isOrographicSpillover, peakElev, topoType));

      const invRatio =
        inv.delta >= 2
          ? 1
          : hasTrueInversion
            ? 0.6 + 0.4 * clamp01((inv.delta - 0.2) / 1.8)
            : hasDrySubsidenceCap
              ? 0.52 + 0.25 * clamp01((inv.rhDrop - 18) / 22)
              : isIsothermalCap
                ? 0.35
                : isOrographicSpillover
                  ? 0.35
                  : 0.1;
      pts.I = Math.round(14 * invRatio);

      let windHoldRatio = isOrographicSpillover
        ? effWind <= 18
          ? 0.95
          : effWind <= 24
            ? 0.65
            : 0.15
        : effWind <= 11
          ? 1.0
          : effWind <= 18
            ? 0.72
            : effWind <= 26
              ? 0.32
              : 0;
      if (oroAlign >= 0.4 && effWind >= 6 && effWind <= 17) {
        windHoldRatio = Math.min(1.0, windHoldRatio + 0.18);
      } else if (oroAlign <= -0.45 && effWind >= 12) {
        windHoldRatio = Math.max(0, windHoldRatio - 0.3);
      }
      pts.W = Math.round(8 * windHoldRatio);

      const skyBlock = Math.max(cMid ?? 0, (cHigh ?? 0) * 0.5);
      let skyF = clamp01(1 - (skyBlock - 40) / 65);
      if (upperLayers.some(l => l.maxCC >= 75 && l.base < peakElev + 800)) skyF = Math.min(skyF, 0.35);
      const dep = effVTemp - effVDew;
      const moistF = dep <= 1.2 ? 1 : dep <= 2.8 ? 0.6 : 0.2;
      pts.S = Math.min(18, Math.round(9 * skyF) + Math.round(5 * moistF) + Math.round(postRainBoost * 0.6));

      const thickGate = clamp01((thickness - 25) / 115);
      (['C', 'I', 'W', 'S'] as const).forEach(k => {
        pts[k] = Math.round(pts[k] * (0.35 + 0.65 * thickGate));
      });

      let raw = Math.round((pts.L + pts.C + pts.I + pts.W + pts.S) * solarEvapFactor);
      if ((clearance ?? 0) > 1800) raw = Math.min(raw, 38);
      if (rainMm > 0.2) {
        const rainDrop = rainMm >= 2.0 ? 28 : rainMm >= 0.6 ? 18 : 10;
        raw = Math.max(5, raw - rainDrop);
      }
      raw = Math.min(99, Math.max(2, raw));
      if (raw < pts.L + pts.C + pts.I + pts.W + pts.S) {
        let over = pts.L + pts.C + pts.I + pts.W + pts.S - raw;
        (['L', 'C', 'S', 'I', 'W'] as const).forEach(k => {
          const cut = Math.min(pts[k], over);
          pts[k] -= cut;
          over -= cut;
        });
      }
      cloudSeaScore = Math.max(2, pts.L + pts.C + pts.I + pts.W + pts.S);

      if (isOrographicSpillover && cover >= 0.38) {
        cloudType = 'Mây luồn';
        regimeLabel = 'Mây tràn sườn / Vờn sống núi';
        cloudBadgeColor = 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40';
      } else if (effClrNum < 75 && cover >= 0.38) {
        cloudType = 'Mây luồn';
        regimeLabel = 'Biển mây dâng sát đỉnh';
        cloudBadgeColor = 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40';
      } else if (cover >= 0.4 && thickness >= 100 && cloudSeaScore >= 45) {
        cloudType = 'Biển mây';
        regimeLabel = isRadiationValleyFog
          ? 'Sương bức xạ thung lũng'
          : hasTrueInversion
            ? 'Biển mây nghịch nhiệt'
            : 'Biển mây thung lũng';
        cloudBadgeColor = 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40';
      } else if (thickness < 100) {
        cloudType = 'Sương nhẹ';
        regimeLabel = 'Lớp mây mỏng dưới lũng';
        cloudBadgeColor = 'bg-teal-500/15 text-teal-300 border border-teal-500/30';
      } else {
        cloudType = 'Mây thưa';
        regimeLabel = 'Mây rải rác dưới thung lũng';
        cloudBadgeColor = 'bg-sky-500/15 text-sky-300 border border-sky-500/30';
      }

      const agree = Math.max(vCLow, cLow) >= 38 === main.maxExcess >= 3;
      confidence = isRadiationValleyFog
        ? 'Trung bình (sương bức xạ thung lũng)'
        : nodes.length < 4
          ? 'Trung bình (dữ liệu chuẩn ECMWF)'
          : agree
            ? 'Cao (ECMWF đa tầng)'
            : 'Trung bình';
      if (topClamped) confidence = 'Thấp (đỉnh mây sát đỉnh núi, profile thô)';
    }
  }

  const burnOffEstimate =
    !isPeakFoggedIn && main && cloudSeaScore >= 35 && (solarHour === null || solarHour <= 10 || solarHour >= 17)
      ? estimateCloudBurnOff({
          thickness,
          density: main.density,
          hasTrueInversion,
          maxInvDelta: inv.delta > -99 ? inv.delta : 0,
          hasDrySubsidenceCap,
          cMid: cMid ?? 0,
          cHigh: cHigh ?? 0,
          effWind
        })
      : null;

  const baseUse = main ? Math.round(main.base) : lowestUpperLayer ? Math.round(lowestUpperLayer.base) : lclBase;
  return {
    engine: 'profile',
    cloudBaseASL: baseUse,
    cloudTopASL: main ? Math.round(main.top) : localCloudTop,
    upperCloudBase:
      !main && lowestUpperLayer
        ? Math.round(lowestUpperLayer.base)
        : lclBase >= peakElev - 40 && Math.max(vCLow, cLow) >= 35
          ? lclBase
          : null,
    upperCloudTop: !main && lowestUpperLayer ? Math.round(lowestUpperLayer.top) : null,
    cloudThickness: thickness,
    clearance,
    effectiveClearance,
    orographicUpliftM,
    postRainBoost,
    confidence,
    regimeLabel,
    burnOffEstimate,
    peakToBaseDiff: baseUse - peakElev,
    cloudSeaScore,
    cloudType,
    cloudBadgeColor,
    isPeakFoggedIn,
    gridBiasCorrected,
    peakElev,
    gridElev,
    peakFreeWS: peakFreeWS !== null ? Math.round(peakFreeWS) : null,
    hasTrueInversion,
    hasDrySubsidenceCap,
    isIsothermalCap,
    maxInvDelta: inv.delta > -99 ? inv.delta : 0,
    actualTempDelta: inv.delta > -99 ? inv.delta : 0,
    actualLapseRate: inv.lapse,
    inversionStrength,
    inversionBonus: pts.I,
    breakdown: {
      ptsValleyCloud: pts.L,
      ptsHeightMargin: pts.C,
      ptsInversionCap: pts.I,
      ptsWindHold: pts.W,
      ptsClarity: pts.S
    }
  };
}

export function calculateLegacyCloudSeaMetrics(args: UnifiedCloudSeaArgs): CloudSeaMetrics {
  const { peakElev, valleyElev, vTemp, vDew, vCLow, peakTemp, peakDew, peakRH, cLow, cMid, cHigh, wind, visKm, rainMm = 0, wmoCode = 0, t850, t925, gh850 } = args;
  const reliefDrop = Math.max(0, peakElev - valleyElev);
  const valleyLCL_AGL = Math.max(0, Math.round(125 * (vTemp - vDew)));
  const cloudBaseASL = valleyElev + valleyLCL_AGL;
  const peakToBaseDiff = cloudBaseASL - peakElev;

  const invDelta925 = valleyElev < 680 && t925 !== null && t925 !== undefined ? t925 - vTemp : -99;
  const invDelta850 = valleyElev < 1400 && t850 !== null && t850 !== undefined ? t850 - vTemp : -99;
  const invDeltaMid = t850 !== null && t850 !== undefined && t925 !== null && t925 !== undefined ? t850 - t925 : -99;
  const maxInvDelta = parseFloat(Math.max(invDelta925, invDelta850, invDeltaMid).toFixed(1));

  const upperRefTemp = peakElev >= 1100 ? (t850 ?? peakTemp) : (t925 ?? peakTemp);
  const upperRefElev = peakElev >= 1100 ? (gh850 ?? 1510) : Math.max(750, peakElev);
  const actualTempDelta = parseFloat((upperRefTemp - vTemp).toFixed(1));
  const elevSpanKm = Math.max(0.25, (upperRefElev - valleyElev) / 1000);
  const actualLapseRate = parseFloat((-actualTempDelta / elevSpanKm).toFixed(2));

  let inversionStrength = 'Không có';
  let inversionBonus = 0;
  let hasTrueInversion = false;
  let isIsothermalCap = false;

  if (maxInvDelta >= 1.5) {
    inversionStrength = `Rất mạnh (+${maxInvDelta}°C)`;
    inversionBonus = 18;
    hasTrueInversion = true;
  } else if (maxInvDelta > 0.0) {
    inversionStrength = `Nghịch nhiệt vừa (+${maxInvDelta}°C)`;
    inversionBonus = 12;
    hasTrueInversion = true;
  } else if (actualLapseRate <= 2.5) {
    inversionStrength = `Ổn định đẳng nhiệt (${actualLapseRate}°C/km)`;
    inversionBonus = 5;
    isIsothermalCap = true;
  } else {
    inversionStrength = `Không có (Giảm ${actualLapseRate}°C/km)`;
    inversionBonus = 0;
  }

  const isPeakFoggedIn = evaluatePeakFogStatus({
    peakElev,
    gridElev: args.gridElev ?? peakElev,
    cLow,
    cMid,
    cTot: Math.max(cLow, cMid, cHigh),
    rh: peakRH,
    temp: peakTemp,
    dew: peakDew,
    visKm,
    cloudBaseASL,
    rainMm,
    wmoCode
  });
  const hasRealValleyCloud = vCLow >= 38;
  const isLightValleyMist = !isPeakFoggedIn && vCLow < 15 && vTemp - vDew <= 1.2 && peakRH >= 90 && wind <= 10;

  let ptsValleyCloud = 0;
  let ptsHeightMargin = 0;
  let ptsInversionCap = 0;
  let ptsWindHold = 0;
  let ptsClarity = 0;
  let cloudType = 'Không biển mây';
  let cloudBadgeColor = 'bg-slate-800 text-slate-300';
  let cloudSeaScore = 5;

  if (peakElev > 120 && reliefDrop > 60) {
    if (isPeakFoggedIn) {
      cloudType = 'Mù đỉnh';
      cloudBadgeColor = 'bg-amber-500/20 text-amber-300 border border-amber-500/40';
      cloudSeaScore = Math.min(18, Math.max(8, Math.round(vCLow * 0.15)));
      ptsValleyCloud = cloudSeaScore;
    } else {
      if (vCLow < 15) {
        ptsValleyCloud = Math.round(vCLow * 0.6);
      } else if (vCLow < 38) {
        ptsValleyCloud = Math.round(vCLow * 0.65);
      } else {
        ptsValleyCloud = Math.min(40, Math.round(vCLow * 0.48));
      }

      if (vCLow >= 15 && peakToBaseDiff <= -30 && peakToBaseDiff >= -1850) {
        ptsHeightMargin = vCLow >= 38 ? 25 : 12;
      }

      if (vCLow >= 12 || vTemp - vDew <= 1.5) {
        ptsInversionCap = inversionBonus;
      } else {
        ptsInversionCap = Math.min(inversionBonus, 3);
      }

      if (vCLow >= 12) {
        ptsWindHold = wind <= 10 ? 12 : wind <= 16 ? 6 : 0;
      } else {
        ptsWindHold = wind <= 10 ? 3 : 0;
      }

      if (vCLow >= 15) {
        ptsClarity = (cHigh ?? 20) <= 45 && (cMid ?? 20) <= 50 ? 8 : 4;
      } else {
        ptsClarity = visKm >= 7 ? 3 : 1;
      }

      let rawSum = ptsValleyCloud + ptsHeightMargin + ptsInversionCap + ptsWindHold + ptsClarity;
      if (rawSum > 99) {
        ptsValleyCloud = Math.max(0, ptsValleyCloud - (rawSum - 99));
        rawSum = 99;
      }
      cloudSeaScore = Math.max(2, rawSum);

      if (hasRealValleyCloud && peakToBaseDiff <= -30 && peakToBaseDiff >= -1850) {
        cloudType = 'Biển mây';
        cloudBadgeColor = 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40';
      } else if (vCLow >= 32 || (peakElev <= 2200 && cLow >= 32)) {
        cloudType = 'Mây luồn';
        cloudBadgeColor = 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40';
      } else if (vCLow >= 15) {
        cloudType = 'Mây thưa';
        cloudBadgeColor = 'bg-sky-500/15 text-sky-300 border border-sky-500/30';
      } else if (isLightValleyMist) {
        cloudType = 'Sương nhẹ';
        cloudBadgeColor = 'bg-teal-500/15 text-teal-300 border border-teal-500/30';
      } else {
        cloudType = 'Không biển mây';
        cloudBadgeColor = 'bg-slate-800 text-slate-300';
      }
    }
  }

  let legacyCloudTop: number | null = null;
  let legacyThickness = 0;
  let legacyClearance: number | null = null;
  if (isPeakFoggedIn) {
    legacyCloudTop = Math.max(peakElev + 60, cloudBaseASL + 220);
    legacyThickness = Math.max(120, legacyCloudTop - cloudBaseASL);
    legacyClearance = Math.round(peakElev - legacyCloudTop);
  } else if (peakElev > 120 && reliefDrop > 60 && vCLow >= 15 && peakToBaseDiff <= -30) {
    const maxAllowedTop = peakElev - (hasTrueInversion ? 90 : 60);
    const estThick = Math.round(140 + (Math.min(100, vCLow) / 100) * 320);
    legacyCloudTop = Math.min(maxAllowedTop, Math.max(cloudBaseASL + 90, cloudBaseASL + estThick));
    legacyThickness = Math.max(60, legacyCloudTop - cloudBaseASL);
    legacyClearance = Math.round(peakElev - legacyCloudTop);
  }

  return {
    engine: 'legacy',
    cloudBaseASL,
    cloudTopASL: legacyCloudTop,
    cloudThickness: legacyThickness,
    clearance: legacyClearance,
    effectiveClearance: legacyClearance,
    confidence: 'Trung bình (ước tính mực thấp)',
    peakToBaseDiff,
    cloudSeaScore,
    cloudType,
    cloudBadgeColor,
    isPeakFoggedIn,
    hasTrueInversion,
    isIsothermalCap,
    maxInvDelta,
    inversionStrength,
    actualTempDelta,
    actualLapseRate,
    inversionBonus,
    breakdown: { ptsValleyCloud, ptsHeightMargin, ptsInversionCap, ptsWindHold, ptsClarity }
  };
}
