import type { EnsembleDayUpdate } from '../types.ts';
import {
  CACHE_TTL_ENSEMBLE_MS,
  OPENMETEO_ENSEMBLE_BASE,
  OPENMETEO_PROXY_BASE,
  fetchJsonSafe,
  getServerCache,
  setServerCache,
  sleepMs
} from '../utils/geoAndHttp.ts';
import { PLEVELS, type HourlyNumericMap } from '../engines/cloudSeaPhysics.ts';

export const FORECAST_DAYS = 14;

export const PROFILE_VARS = PLEVELS.flatMap(p => [
  `temperature_${p}hPa`,
  `relative_humidity_${p}hPa`,
  `cloud_cover_${p}hPa`,
  `geopotential_height_${p}hPa`,
  `wind_speed_${p}hPa`
]).join(',');

export const SUPP_HOURLY_VARS = [
  'visibility',
  'freezing_level_height',
  ...[950, 900, 800, 750].flatMap(p => [
    `temperature_${p}hPa`,
    `relative_humidity_${p}hPa`,
    `cloud_cover_${p}hPa`,
    `geopotential_height_${p}hPa`,
    `wind_speed_${p}hPa`
  ])
].join(',');

export const SUPP_DAILY_VARS = 'uv_index_max';
export const AUX_HOURLY_VARS = 'temperature_2m,dew_point_2m,cloud_cover_low,cloud_cover_mid,cloud_cover_high';

export const BLEND_VARS = [
  'temperature_2m',
  'dew_point_2m',
  'relative_humidity_2m',
  'precipitation',
  'cloud_cover',
  'cloud_cover_low',
  'cloud_cover_mid',
  'cloud_cover_high',
  'wind_speed_10m',
  'wind_gusts_10m'
] as const;

export const BLEND_WEIGHTS = { ecmwf: 0.55, gfs: 0.25, icon: 0.2 } as const;

export interface RawOpenMeteoPoint {
  elevation?: number;
  hourly?: {
    time?: string[];
    [key: string]: unknown;
  };
  daily?: {
    time?: string[];
    [key: string]: unknown;
  };
}

export function blendModels(
  primary: RawOpenMeteoPoint,
  extras: Array<{ key: 'gfs' | 'icon'; data: RawOpenMeteoPoint | null }>
): RawOpenMeteoPoint {
  const ph = primary?.hourly as ({ time?: string[] } & HourlyNumericMap) | undefined;
  if (!ph?.time) return primary;
  const times = ph.time;
  const sources = extras
    .filter(e => e?.data?.hourly?.time)
    .map(e => {
      const eh = e.data!.hourly! as { time: string[] } & HourlyNumericMap;
      return {
        w: BLEND_WEIGHTS[e.key],
        h: eh,
        at: new Map(eh.time.map((t, i) => [t, i]))
      };
    });
  if (!sources.length) return primary;

  BLEND_VARS.forEach(v => {
    const arr = ph[v];
    if (!Array.isArray(arr)) return;
    ph[v] = arr.map((base, i) => {
      let sum = 0;
      let wSum = 0;
      if (base != null) {
        sum += base * BLEND_WEIGHTS.ecmwf;
        wSum += BLEND_WEIGHTS.ecmwf;
      }
      sources.forEach(s => {
        const j = s.at.get(times[i]);
        const x = j === undefined ? null : s.h[v]?.[j];
        if (x != null) {
          sum += x * s.w;
          wSum += s.w;
        }
      });
      return wSum ? Math.round((sum / wSum) * 100) / 100 : null;
    });
  });

  const d = primary.daily as ({ time?: string[] } & Record<string, Array<number | null | undefined> | undefined>) | undefined;
  if (d?.time) {
    d.time.forEach((_, day) => {
      const slice = (v: string) => ((ph[v] || []).slice(day * 24, day * 24 + 24).filter(x => x != null) as number[]);
      const set = (key: string, v: string, fn: (a: number[]) => number) => {
        const arr = slice(v);
        if (arr.length && Array.isArray(d[key])) d[key]![day] = Math.round(fn(arr) * 10) / 10;
      };
      set('temperature_2m_max', 'temperature_2m', a => Math.max(...a));
      set('temperature_2m_min', 'temperature_2m', a => Math.min(...a));
      set('precipitation_sum', 'precipitation', a => a.reduce((s, x) => s + x, 0));
      set('wind_speed_10m_max', 'wind_speed_10m', a => Math.max(...a));
    });
  }
  return primary;
}

export function countValidDays(
  hourly: { temperature_2m?: Array<number | null | undefined> } | Record<string, unknown> | undefined
): number {
  const t = ((hourly as { temperature_2m?: Array<number | null | undefined> } | undefined)?.temperature_2m) || [];
  let n = 0;
  while (n < FORECAST_DAYS && t.slice(n * 24, n * 24 + 24).filter(x => x != null).length >= 18) n++;
  return n;
}

export function mergeSupplementalForecast(
  primaryPeakObj: RawOpenMeteoPoint,
  suppPeakObj: RawOpenMeteoPoint | null | undefined
): RawOpenMeteoPoint {
  if (!primaryPeakObj || !suppPeakObj) return primaryPeakObj;
  (['hourly', 'daily'] as const).forEach(section => {
    const pSec = primaryPeakObj[section] as Record<string, unknown[]> | undefined;
    const sSec = suppPeakObj[section] as Record<string, unknown[]> | undefined;
    if (!pSec || !sSec) return;
    Object.keys(sSec).forEach(key => {
      if (key === 'time') return;
      const suppArr = sSec[key];
      if (!Array.isArray(suppArr)) return;
      if (!Array.isArray(pSec[key])) {
        pSec[key] = [...suppArr];
      } else {
        const targetArr = pSec[key];
        for (let i = 0; i < Math.min(targetArr.length, suppArr.length); i++) {
          if (targetArr[i] === null || targetArr[i] === undefined) {
            targetArr[i] = suppArr[i];
          }
        }
      }
    });
  });
  return primaryPeakObj;
}

export async function fetchForecastBundle(
  lat: number,
  lon: number,
  valleyPt: { lat: number; lon: number },
  eastMidPt: { lat: number; lon: number },
  eastFarPt: { lat: number; lon: number },
  westMidPt: { lat: number; lon: number },
  westFarPt: { lat: number; lon: number },
  model: 'ecmwf_ifs025' | 'best_match',
  timeoutMs: number
): Promise<{ batch: RawOpenMeteoPoint[]; blendedNames: string[] }> {
  const peakHourlyVars = `temperature_2m,relative_humidity_2m,dew_point_2m,precipitation_probability,precipitation,weather_code,surface_pressure,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,wind_speed_10m,wind_gusts_10m,wind_direction_10m,visibility,cape,freezing_level_height,${PROFILE_VARS}`;
  const peakDailyVars =
    'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,uv_index_max,sunrise,sunset';
  const auxLats = `${valleyPt.lat},${eastMidPt.lat},${eastFarPt.lat},${westMidPt.lat},${westFarPt.lat}`;
  const auxLons = `${valleyPt.lon},${eastMidPt.lon},${eastFarPt.lon},${westMidPt.lon},${westFarPt.lon}`;

  const base = `${OPENMETEO_PROXY_BASE}/v1/forecast?models=${model}&timezone=Asia%2FBangkok&forecast_days=${FORECAST_DAYS}`;
  const [peakRes, auxRes] = await Promise.all([
    fetchJsonSafe<RawOpenMeteoPoint | RawOpenMeteoPoint[]>(
      `${base}&latitude=${lat}&longitude=${lon}&hourly=${peakHourlyVars}&daily=${peakDailyVars}`,
      timeoutMs,
      { retries: 2, retryDelayMs: 1100 }
    ),
    fetchJsonSafe<RawOpenMeteoPoint | RawOpenMeteoPoint[]>(
      `${base}&latitude=${auxLats}&longitude=${auxLons}&hourly=${AUX_HOURLY_VARS}`,
      timeoutMs,
      { retries: 2, retryDelayMs: 1100 }
    )
  ]);

  let suppRes: RawOpenMeteoPoint | RawOpenMeteoPoint[] | null = null;
  if (model === 'ecmwf_ifs025') {
    suppRes = await fetchJsonSafe<RawOpenMeteoPoint | RawOpenMeteoPoint[]>(
      `${OPENMETEO_PROXY_BASE}/v1/forecast?models=best_match&timezone=Asia%2FBangkok&forecast_days=${FORECAST_DAYS}&latitude=${lat}&longitude=${lon}&hourly=${SUPP_HOURLY_VARS}&daily=${SUPP_DAILY_VARS}`,
      Math.min(timeoutMs, 9000),
      { retries: 1, retryDelayMs: 900 }
    ).catch(() => null);
  }

  const peakObj = mergeSupplementalForecast(
    Array.isArray(peakRes) ? peakRes[0] : peakRes,
    Array.isArray(suppRes) ? suppRes[0] : suppRes
  );
  const auxArr = Array.isArray(auxRes) ? auxRes : [auxRes];
  if (!peakObj?.hourly?.time?.length || auxArr.length < 5) {
    throw new Error('Incomplete weather arrays');
  }

  const blendedNames: string[] = [];
  if (model === 'ecmwf_ifs025') {
    const extraUrl = (m: string) =>
      `${OPENMETEO_PROXY_BASE}/v1/forecast?models=${m}&timezone=Asia%2FBangkok&forecast_days=${FORECAST_DAYS}&latitude=${lat},${valleyPt.lat}&longitude=${lon},${valleyPt.lon}&hourly=${BLEND_VARS.join(',')}`;
    const [gfs, icon] = await Promise.all(
      ['gfs_seamless', 'icon_seamless'].map(m =>
        fetchJsonSafe<RawOpenMeteoPoint[]>(extraUrl(m), Math.min(timeoutMs, 11000), { retries: 1, retryDelayMs: 900 }).catch(() => null)
      )
    );
    const pick = (res: RawOpenMeteoPoint[] | null, i: number) => (Array.isArray(res) ? res[i] : null);
    [peakObj, auxArr[0]].forEach((target, i) =>
      blendModels(target, [
        { key: 'gfs', data: pick(gfs, i) },
        { key: 'icon', data: pick(icon, i) }
      ])
    );
    if (pick(gfs, 0)?.hourly) blendedNames.push('GFS');
    if (pick(icon, 0)?.hourly) blendedNames.push('ICON');
  }

  return { batch: [peakObj, ...auxArr], blendedNames };
}

function memberSeries(hourly: Record<string, unknown> | undefined, varName: string): Array<Array<number | null>> {
  const re = new RegExp(`^${varName}(_member\\d+)?(_ecmwf_ifs025(_ensemble)?)?$`);
  return Object.keys(hourly || {})
    .filter(k => re.test(k))
    .sort()
    .map(k => hourly![k] as Array<number | null>);
}

function quantile(sorted: number[], q: number): number {
  const p = (sorted.length - 1) * q;
  const lo = Math.floor(p);
  const hi = Math.ceil(p);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (p - lo);
}

interface RawEnsStat {
  members: number;
  rainPct: number;
  valleyCloudPct: number | null;
  dawnLow: number;
  dawnHigh: number;
}

function summarizeEnsemble(
  peakH: ({ time?: string[] } & Record<string, unknown>) | undefined,
  valleyH: ({ time?: string[] } & Record<string, unknown>) | undefined
): Record<string, RawEnsStat> {
  if (!peakH?.time) return {};
  const temps = memberSeries(peakH, 'temperature_2m');
  const rains = memberSeries(peakH, 'precipitation');
  const clouds = memberSeries(valleyH, 'cloud_cover_low');
  const cloudAt = new Map((valleyH?.time || []).map((t, i) => [t, i]));
  const out: Record<string, RawEnsStat> = {};
  for (let start = 0; start + 24 <= peakH.time.length; start += 24) {
    const date = peakH.time[start].slice(0, 10);
    const dawnT: number[] = [];
    const rainFlags: number[] = [];
    const cloudFlags: number[] = [];
    temps.forEach(s => {
      const x = s[start + 6];
      if (x != null) dawnT.push(x);
    });
    rains.forEach(s => {
      const a = s.slice(start, start + 24).filter(x => x != null) as number[];
      if (a.length >= 18) rainFlags.push(a.reduce((p, x) => p + x, 0) >= 1 ? 1 : 0);
    });
    const v0 = cloudAt.get(peakH.time[start]);
    if (v0 !== undefined) {
      clouds.forEach(s => {
        const a = s.slice(v0 + 4, v0 + 8).filter(x => x != null) as number[];
        if (a.length) cloudFlags.push(a.reduce((p, x) => p + x, 0) / a.length >= 50 ? 1 : 0);
      });
    }
    if (dawnT.length < 10 || rainFlags.length < 10) continue;
    dawnT.sort((a, b) => a - b);
    const share = (a: number[]) => a.reduce((p, x) => p + x, 0) / a.length;
    out[date] = {
      members: dawnT.length,
      rainPct: Math.round(share(rainFlags) * 100),
      valleyCloudPct: cloudFlags.length >= 10 ? Math.round(share(cloudFlags) * 100) : null,
      dawnLow: Math.round(quantile(dawnT, 0.1) * 10) / 10,
      dawnHigh: Math.round(quantile(dawnT, 0.9) * 10) / 10
    };
  }
  return out;
}

function calcAgreement(ens: RawEnsStat | undefined, dayIdx: number): number | null {
  if (!ens) return null;
  const agree = (pct: number) => Math.abs(pct - 50) / 50;
  const spread = Math.max(0, Math.min(1, 1 - (ens.dawnHigh - ens.dawnLow - 1) / 6));
  const parts = [agree(ens.rainPct), spread];
  if (ens.valleyCloudPct != null) parts.push(agree(ens.valleyCloudPct));
  const ensScore = parts.reduce((a, b) => a + b, 0) / parts.length;
  const lead = Math.max(0, 1 - dayIdx / 18);
  return Math.round((0.6 * ensScore + 0.4 * lead) * 100);
}

export async function fetchEnsembleForPoint(
  lat: number,
  lon: number,
  valleyPt: { lat: number; lon: number },
  forceRefresh = false
): Promise<Record<string, EnsembleDayUpdate>> {
  const key = `sr_ens_v28_${lat.toFixed(4)}_${lon.toFixed(4)}`;
  let stats = forceRefresh ? null : getServerCache<Record<string, RawEnsStat>>(key, CACHE_TTL_ENSEMBLE_MS);
  if (!stats) {
    const base = `${OPENMETEO_ENSEMBLE_BASE}/v1/ensemble?models=ecmwf_ifs025&timezone=Asia%2FBangkok&forecast_days=${FORECAST_DAYS}`;
    const opt = { retries: 1, retryDelayMs: 1000 };
    const [peak, valley] = await Promise.all([
      fetchJsonSafe<RawOpenMeteoPoint>(`${base}&latitude=${lat}&longitude=${lon}&hourly=temperature_2m,precipitation`, 15000, opt),
      fetchJsonSafe<RawOpenMeteoPoint>(`${base}&latitude=${valleyPt.lat}&longitude=${valleyPt.lon}&hourly=cloud_cover_low`, 15000, opt).catch(
        () => null
      )
    ]);
    stats = summarizeEnsemble(
      peak?.hourly as ({ time?: string[] } & Record<string, unknown>) | undefined,
      valley?.hourly as ({ time?: string[] } & Record<string, unknown>) | undefined
    );
    if (Object.keys(stats).length) setServerCache(key, stats);
  }

  const updates: Record<string, EnsembleDayUpdate> = {};
  const sortedDates = Object.keys(stats).sort();
  sortedDates.forEach((date, dayIdx) => {
    const e = stats![date];
    const agreement = calcAgreement(e, dayIdx);
    const a = agreement ?? 0;
    const label = a >= 70 ? 'Đồng thuận cao' : a >= 45 ? 'Đồng thuận vừa' : 'Còn phân tán';
    updates[date] = {
      ens: { ...e, agreement },
      horizonConfidence: {
        label: `${label} (${a}/100)`,
        badge: a >= 70 ? 'text-emerald-400' : a >= 45 ? 'text-sky-400' : 'text-amber-300',
        note: `${e.members} kịch bản ECMWF ENS • Ngày ${dayIdx + 1}/${FORECAST_DAYS}`
      }
    };
  });
  return updates;
}

export { sleepMs };
