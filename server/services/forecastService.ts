import * as SunCalc from 'suncalc';
import { matchPresetSpot } from '../data/spots.ts';
import {
  buildCelestial24,
  calcNightStargazingMetrics,
  getBestMilkyWayWindow,
  getMorningEndHr
} from '../engines/astroScoring.ts';
import {
  applyLapseRateCorrection,
  calcOpticalHorizonBlock,
  calcPrevWindowRain,
  calculateUnifiedCloudSeaMetrics,
  decodeWMOCode,
  degToCompassVN,
  parseHourFromIsoTime,
  relHumFromDew,
  resolveSummitAtmosphere,
  type HourlyNumericMap
} from '../engines/cloudSeaPhysics.ts';
import { analyzeTerrainAndHorizon } from '../engines/terrainEngine.ts';
import {
  calcDaylightAndDescent,
  calcWindChillAndApparent,
  estimateFreezingLevelASL,
  evaluateDailyTrekSafety,
  evaluateFrostAndIceRisk,
  evaluateHourlyTrekSafety,
  evaluateThunderRisk
} from '../engines/trekSafetyEngine.ts';
import type {
  DayForecastResult,
  EnsembleDayUpdate,
  ForecastResponsePayload,
  HourlyForecastSlot,
  SanitizedSpotMeta,
  TopoType
} from '../types.ts';
import {
  CACHE_TTL_FORECAST_MS,
  estimateVNLightPollution,
  getDestinationPoint,
  getServerCache,
  getServerCacheWithAge,
  inferTopoType,
  setServerCache,
  setStoredHorizonAngle
} from '../utils/geoAndHttp.ts';
import {
  countValidDays,
  fetchEnsembleForPoint,
  fetchForecastBundle,
  sleepMs,
  type RawOpenMeteoPoint
} from './weatherFetcher.ts';

const TOPO_LABELS: Record<TopoType, string> = {
  valley_basin: 'Lòng chảo',
  saddle_ridge: 'Sống núi',
  high_ridge: 'Đỉnh cao',
  isolated_peak: 'Núi đơn'
};

interface InternalSpotContext {
  lat: number;
  lon: number;
  name: string;
  short: string;
  bortle: number;
  elevation: number;
  valleyElevation: number;
  reliefDrop: number;
  topoType: TopoType;
  windAspect: number | null;
  srHorizonAngle: number;
  srBlockingRidgeElev: number;
  ssHorizonAngle: number;
  ssBlockingRidgeElev: number;
  modelGridElevation: number;
}

interface RawDayIntermediate {
  dayIdx: number;
  dateStr: string;
  rain24h: number;
  rain48h: number;
  prev24hRain: number;
  srHourExact: number;
  ssHourExact: number;
  srTime: string;
  ssTime: string;
  temp: number;
  tempMax: number;
  tempMin: number;
  dew: number;
  lapseShift: number;
  gridElev: number;
  wmoCode: number;
  wmoInfo: ReturnType<typeof decodeWMOCode>;
  rainProb: number;
  rainMm: number;
  uvMax: number;
  pressureHpa: number;
  windDirDeg: number;
  windDirText: string;
  hourly24: HourlyForecastSlot[];
  rh: number;
  visKm: number;
  ssVisKm: number;
  cTot: number;
  cLow: number;
  cMid: number;
  cHigh: number;
  wind: number;
  vTemp: number;
  vDew: number;
  vCLow: number;
  t850: number | null;
  t925: number | null;
  gh850: number | null;
  eastBlock: number;
  westBlock: number;
  isRain48Partial: boolean;
  srCTot: number;
  srCHigh: number;
  srCMid: number;
  srCLow: number;
  srVisKm: number;
  srRainMm: number;
  srIsFoggedIn: boolean;
  ssCTot: number;
  ssCHigh: number;
  ssCMid: number;
  ssCLow: number;
  ssRainMm: number;
  ssIsFoggedIn: boolean;
  nightCloud: number;
}

function computeDayScores(
  raw: RawDayIntermediate,
  nextDayHourly24: HourlyForecastSlot[] | null,
  spotCtx: InternalSpotContext
): DayForecastResult {
  const morningEndHr = getMorningEndHr(raw.srHourExact);
  let bestMorningSlot = raw.hourly24[raw.srHourExact] || raw.hourly24[6];
  for (let hr = 4; hr <= morningEndHr; hr++) {
    const slot = raw.hourly24[hr];
    if (slot && slot.cloudSeaScore > (bestMorningSlot?.cloudSeaScore ?? -1)) {
      bestMorningSlot = slot;
    }
  }
  const dayCloudMetrics =
    bestMorningSlot && bestMorningSlot.cloudMetrics
      ? bestMorningSlot.cloudMetrics
      : calculateUnifiedCloudSeaMetrics({
          peakElev: spotCtx.elevation,
          gridElev: raw.gridElev || spotCtx.elevation,
          valleyElev: spotCtx.valleyElevation,
          vTemp: raw.vTemp,
          vDew: raw.vDew,
          vCLow: raw.vCLow,
          peakTemp: raw.temp,
          peakDew: raw.dew,
          peakRH: raw.rh,
          cLow: raw.cLow,
          cMid: raw.cMid,
          cHigh: raw.cHigh,
          wind: raw.wind,
          windDirDeg: raw.windDirDeg,
          windAspect: spotCtx.windAspect,
          topoType: spotCtx.topoType,
          visKm: raw.visKm,
          rainMm: raw.rainMm,
          wmoCode: raw.wmoCode,
          t850: raw.t850,
          t925: raw.t925,
          gh850: raw.gh850
        });

  let peakWindowHour = raw.srHourExact ?? 6;
  let maxHourCloudScore = -1;
  let bestNightSlot: HourlyForecastSlot | null = null;

  const isGoldenHour = (hr: number) => (hr >= 4 && hr <= 10) || (hr >= 16 && hr <= 19);
  raw.hourly24.forEach(s => {
    if (isGoldenHour(s.hr) && s.cloudSeaScore > maxHourCloudScore) {
      maxHourCloudScore = s.cloudSeaScore;
      peakWindowHour = s.hr;
    }
    if ((s.hr <= 4 || s.hr >= 20) && (!bestNightSlot || s.cloudSeaScore > bestNightSlot.cloudSeaScore)) {
      bestNightSlot = s;
    }
  });

  const fmtWindowParts = (slots: HourlyForecastSlot[]) => {
    const morning = slots.filter(s => s.hr >= 4 && s.hr <= 10).map(s => `${String(s.hr).padStart(2, '0')}h`);
    const evening = slots.filter(s => s.hr >= 16 && s.hr <= 19).map(s => `${String(s.hr).padStart(2, '0')}h`);
    const parts: string[] = [];
    if (morning.length > 0) parts.push(`Sáng ${morning.join(', ')}`);
    if (evening.length > 0) parts.push(`Chiều ${evening.join(', ')}`);
    return parts.join(' • ');
  };

  const goodHrs = raw.hourly24.filter(slot => slot.cloudSeaScore >= 60 && isGoldenHour(slot.hr));
  const modHrs = raw.hourly24.filter(slot => slot.cloudSeaScore >= 35 && isGoldenHour(slot.hr));
  let bestCloudWindowLabel = `Không có khung giờ biển mây rõ rệt (Đỉnh ${String(peakWindowHour).padStart(2, '0')}:00 • ${maxHourCloudScore}%)`;

  if (goodHrs.length > 0) {
    bestCloudWindowLabel = `Biển mây: ${fmtWindowParts(goodHrs)} (Đỉnh ${String(peakWindowHour).padStart(2, '0')}:00 • ${maxHourCloudScore}%)`;
  } else if (modHrs.length > 0) {
    bestCloudWindowLabel = `Mây luồn / sương nhẹ: ${fmtWindowParts(modHrs)} (Đỉnh ${String(peakWindowHour).padStart(2, '0')}:00 • ${maxHourCloudScore}%)`;
  }

  let cardCloudType = dayCloudMetrics.cloudType;
  let cardCloudBadgeColor = dayCloudMetrics.cloudBadgeColor;
  if (cardCloudType !== 'Biển mây' && cardCloudType !== 'Mây luồn' && bestNightSlot && (bestNightSlot as HourlyForecastSlot).cloudSeaScore >= 60) {
    cardCloudType = 'Biển mây (Đêm)';
    cardCloudBadgeColor = 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40';
  }

  const peakSlot = raw.hourly24[peakWindowHour] || raw.hourly24[6];
  const srTerrainPenalty = (spotCtx.srHorizonAngle || 0) > 2.5 ? Math.min(35, Math.round((spotCtx.srHorizonAngle - 2.5) * 6)) : 0;
  const ssTerrainPenalty = (spotCtx.ssHorizonAngle || 0) > 2.5 ? Math.min(35, Math.round((spotCtx.ssHorizonAngle - 2.5) * 6)) : 0;

  const srCLow = raw.srCLow ?? raw.cLow;
  const srCMid = raw.srCMid ?? raw.cMid;
  const srCHigh = raw.srCHigh ?? raw.cHigh;
  const srCTot = raw.srCTot ?? raw.cTot;
  const srVisKm = raw.srVisKm ?? raw.visKm;
  const srIsFoggedIn = raw.srIsFoggedIn ?? Boolean(raw.hourly24?.[raw.srHourExact]?.cloudMetrics?.isPeakFoggedIn);

  const srCloudMetrics = raw.hourly24?.[raw.srHourExact]?.cloudMetrics || dayCloudMetrics;
  const srCloudTopASL = srCloudMetrics?.cloudTopASL ?? null;
  const isPeakAboveSrCloudSea = !srIsFoggedIn && srCloudTopASL !== null && srCloudTopASL < spotCtx.elevation - 50;

  const isSrBlockedByLowCloud = isPeakAboveSrCloudSea
    ? false
    : spotCtx.elevation < 1200
      ? srCLow >= 75
      : spotCtx.elevation < 2000
        ? srCLow >= 92
        : false;
  const srRainMm = raw.srRainMm ?? raw.hourly24?.[raw.srHourExact]?.rainMm ?? 0;
  let sunriseScore = 0;
  if (srIsFoggedIn || isSrBlockedByLowCloud || srVisKm <= 2.5 || raw.eastBlock >= 85 || srRainMm >= 0.4) {
    sunriseScore = 0;
  } else if (srCTot >= 92 && srCMid >= 75) {
    sunriseScore = Math.max(2, Math.round((100 - srCTot) * 0.5));
  } else {
    const highBell = Math.exp(-Math.pow((srCHigh - 50) / 34, 2));
    const midBell = Math.exp(-Math.pow((srCMid - 40) / 32, 2));
    const idealCloudBonus = (srCHigh > 5 ? 36 * highBell : 0) + (srCMid > 5 ? 24 * midBell : 0);

    const eastClarity =
      raw.eastBlock <= 60 ? (100 - raw.eastBlock) * 0.38 : Math.max(0, ((85 - raw.eastBlock) / 25) * (40 * 0.38));

    const lowCloudPenalty = isPeakAboveSrCloudSea
      ? srCLow * 0.05
      : spotCtx.elevation >= 2000
        ? srCLow * 0.08
        : spotCtx.elevation >= 1200
          ? srCLow * 0.25
          : srCLow * 0.55;

    const srRainPenalty = srRainMm > 0 ? srRainMm * 40 : 0;
    sunriseScore = Math.round(Math.max(2, Math.min(95, idealCloudBonus + eastClarity - lowCloudPenalty - srTerrainPenalty - srRainPenalty)));
  }

  let sunsetScore = 0;
  const ssCLow = raw.ssCLow ?? 0;
  const ssCMid = raw.ssCMid ?? 0;
  const ssCHigh = raw.ssCHigh ?? 0;
  const ssCTot = raw.ssCTot ?? Math.max(ssCLow, ssCMid, ssCHigh);
  const ssVisKm = raw.ssVisKm ?? raw.visKm;
  const ssRainMm = raw.ssRainMm ?? raw.hourly24?.[raw.ssHourExact]?.rainMm ?? 0;
  const ssIsFoggedIn = raw.ssIsFoggedIn ?? Boolean(raw.hourly24?.[raw.ssHourExact]?.cloudMetrics?.isPeakFoggedIn);
  const ssCloudMetrics = raw.hourly24?.[raw.ssHourExact]?.cloudMetrics || null;
  const ssCloudTopASL = ssCloudMetrics?.cloudTopASL ?? null;
  const isPeakAboveSsCloudSea = !ssIsFoggedIn && ssCloudTopASL !== null && ssCloudTopASL < spotCtx.elevation - 50;

  const isSsBlockedByLowCloud = isPeakAboveSsCloudSea
    ? false
    : spotCtx.elevation < 1200
      ? ssCLow >= 75
      : spotCtx.elevation < 2000
        ? ssCLow >= 92
        : false;
  if (ssIsFoggedIn || isSsBlockedByLowCloud || ssVisKm <= 2.5 || raw.westBlock >= 85 || ssRainMm >= 0.4) {
    sunsetScore = 0;
  } else if (ssCTot >= 92 && ssCMid >= 75) {
    sunsetScore = Math.max(2, Math.round((100 - ssCTot) * 0.5));
  } else {
    const ssHighBell = Math.exp(-Math.pow((ssCHigh - 50) / 34, 2));
    const ssMidBell = Math.exp(-Math.pow((ssCMid - 40) / 32, 2));
    const idealSsCloudBonus = (ssCHigh > 5 ? 36 * ssHighBell : 0) + (ssCMid > 5 ? 24 * ssMidBell : 0);

    const westClarity =
      raw.westBlock <= 60 ? (100 - raw.westBlock) * 0.38 : Math.max(0, ((85 - raw.westBlock) / 25) * (40 * 0.38));

    const ssLowPenalty = isPeakAboveSsCloudSea
      ? ssCLow * 0.05
      : spotCtx.elevation >= 2000
        ? ssCLow * 0.08
        : spotCtx.elevation >= 1200
          ? ssCLow * 0.25
          : ssCLow * 0.55;

    const ssRainPenalty = ssRainMm > 0 ? ssRainMm * 40 : 0;
    sunsetScore = Math.round(Math.max(2, Math.min(95, idealSsCloudBonus + westClarity - ssLowPenalty - ssTerrainPenalty - ssRainPenalty)));
  }

  const nightDateObj = new Date(`${raw.dateStr}T23:00:00+07:00`);
  const moonIllum = SunCalc.getMoonIllumination(nightDateObj);
  const moonPct = Math.round(moonIllum.fraction * 100);
  const moonPosNight = SunCalc.getMoonPosition(nightDateObj, spotCtx.lat, spotCtx.lon);
  const moonAltDegNight = (moonPosNight.altitude * 180) / Math.PI;

  const stargazingMetrics = calcNightStargazingMetrics(raw, nextDayHourly24, spotCtx.bortle, spotCtx.lat, spotCtx.lon);
  const skyQualityScore = stargazingMetrics.stargazingScore;
  const astroScore = stargazingMetrics.stargazingScore;
  const nightCloud = stargazingMetrics.avgNightCloud;
  const bestAstroHour = stargazingMetrics.bestHour;
  const bestAstroHourLabel = stargazingMetrics.bestHourLabel;
  const bestAstroIsNextDay = stargazingMetrics.bestAstroIsNextDay;
  const bestEveningHour = stargazingMetrics.bestEveningHour;
  const astroRatingLabel = stargazingMetrics.ratingLabel;

  const mwWindow = getBestMilkyWayWindow(raw.dateStr, spotCtx.lat, spotCtx.lon, raw, nextDayHourly24, spotCtx.bortle);
  const celestial24 = buildCelestial24(raw.dateStr, spotCtx.lat, spotCtx.lon);

  const moonTimes = SunCalc.getMoonTimes(new Date(`${raw.dateStr}T12:00:00+07:00`), spotCtx.lat, spotCtx.lon);
  const moonSetStr = moonTimes.set
    ? (() => {
        const vnMs = moonTimes.set.getTime() + 7 * 3600 * 1000;
        const vnD = new Date(vnMs);
        return `${String(vnD.getUTCHours()).padStart(2, '0')}:${String(vnD.getUTCMinutes()).padStart(2, '0')}`;
      })()
    : '02:15';
  const moonStatusNote = moonAltDegNight <= 0 ? `Đã lặn (${moonSetStr})` : `Lặn lúc ${moonSetStr}`;

  let windChillMin = 99;
  let coldestHour = 5;
  let capeMax = 0;
  let thunderPeakHour = 15;
  let freezingLevelMin = 9999;
  let maxWmoCode = 0;
  raw.hourly24.forEach(s => {
    if (s.windChill < windChillMin) {
      windChillMin = s.windChill;
      coldestHour = s.hr;
    }
    if (s.cape > capeMax) {
      capeMax = s.cape;
      thunderPeakHour = s.hr;
    }
    if (s.freezingLevelASL < freezingLevelMin) {
      freezingLevelMin = s.freezingLevelASL;
    }
    if ((s.wmoCode || 0) > maxWmoCode) maxWmoCode = s.wmoCode || 0;
  });
  if (windChillMin >= 99) windChillMin = raw.tempMin;
  if (freezingLevelMin >= 9999) freezingLevelMin = Math.round(spotCtx.elevation + (raw.tempMin / 6.5) * 1000);

  const coldestSlot = raw.hourly24[coldestHour] || raw.hourly24[5];
  const gustMax = Math.max(...raw.hourly24.map(s => s.gust || 0), raw.wind || 0);
  const windMax = Math.max(...raw.hourly24.map(s => s.wind || 0), raw.wind || 0);
  const maxHourlyRainMm = parseFloat(Math.max(...raw.hourly24.map(s => s.rainMm || 0), 0).toFixed(1));
  const fogHoursCount = raw.hourly24.filter(s => s.hr >= 6 && s.hr <= 17 && s.cloudMetrics?.isPeakFoggedIn).length;
  const daytimeSlots = raw.hourly24.filter(s => s.hr >= 6 && s.hr <= 17);
  const visMin = daytimeSlots.length ? parseFloat(Math.min(...daytimeSlots.map(s => s.visKm ?? 12)).toFixed(1)) : raw.visKm;

  const frostRisk = evaluateFrostAndIceRisk({
    spotName: spotCtx.name,
    peakElev: spotCtx.elevation,
    temp: coldestSlot?.temp ?? raw.tempMin,
    tempMin: raw.tempMin,
    windChill: coldestSlot?.windChill ?? windChillMin,
    windChillMin,
    rh: coldestSlot?.rh ?? raw.rh,
    cTot: coldestSlot?.cTot ?? raw.cTot,
    wind: coldestSlot?.wind ?? raw.wind,
    rainMm: Math.max(coldestSlot?.rainMm ?? 0, (raw.rain24h ?? 0) / 8),
    freezingLevelASL: freezingLevelMin
  });
  const thunderSummary = evaluateThunderRisk(capeMax, maxWmoCode, {
    rh850: raw.rh,
    peakElev: spotCtx.elevation,
    wind: raw.wind,
    hr: thunderPeakHour
  });
  const daylightInfo = calcDaylightAndDescent({
    dateStr: raw.dateStr,
    lat: spotCtx.lat,
    lon: spotCtx.lon,
    peakElev: spotCtx.elevation,
    reliefDrop: spotCtx.reliefDrop || Math.max(0, spotCtx.elevation - spotCtx.valleyElevation),
    ssHorizonAngle: spotCtx.ssHorizonAngle || 0,
    capeMax,
    thunderPeakHour,
    rain24h: raw.rain24h ?? raw.rainMm,
    prev24hRain: raw.prev24hRain ?? 0,
    gustMax,
    isFoggedDay: fogHoursCount >= 4
  });

  const dayObjPre = {
    ...raw,
    windChillMin,
    coldestHour,
    capeMax,
    thunderPeakHour,
    freezingLevelMin,
    gustMax,
    windMax,
    maxHourlyRainMm,
    fogHoursCount,
    visMin,
    frostRisk,
    thunderSummary,
    daylightInfo
  };
  const trekSafety = evaluateDailyTrekSafety(dayObjPre, spotCtx);

  return {
    ...dayObjPre,
    trekSafety,
    horizonConfidence:
      raw.dayIdx <= 2
        ? { label: 'Tin cậy cao', badge: 'text-emerald-400', note: 'Dự báo ngắn hạn (Ngày 1–3)' }
        : raw.dayIdx <= 6
          ? { label: 'Tin cậy khá', badge: 'text-sky-400', note: 'Dự báo trung hạn (Ngày 4–7)' }
          : raw.dayIdx <= 9
            ? { label: 'Xu hướng xa', badge: 'text-amber-300', note: 'Dự báo tầm xa (Ngày 8–10 • Kiểm tra lại trước 48h)' }
            : { label: 'Chỉ tham khảo', badge: 'text-rose-300', note: 'Ngày 11–14 • Chỉ nên xem xu thế, chưa nên chốt lịch' },
    srCLow,
    srCMid,
    srCHigh,
    srCTot,
    srVisKm,
    srIsFoggedIn,
    ssCLow,
    ssCMid,
    ssCHigh,
    ssCTot,
    ssVisKm,
    ssIsFoggedIn,
    moonPct,
    moonSetStr,
    moonStatusNote,
    nightCloud,
    bestAstroHour,
    bestAstroHourLabel,
    bestAstroIsNextDay,
    bestEveningHour,
    astroRatingLabel,
    sunriseScore,
    sunsetScore,
    astroScore,
    skyQualityScore,
    milkyWayVisible: mwWindow.visible,
    mwPhotoScore: mwWindow.mwPhotoScore,
    mwRatingLabel: mwWindow.mwRatingLabel,
    mwWindow,
    celestial24,
    cloudSeaScore: dayCloudMetrics.cloudSeaScore,
    cloudType: cardCloudType,
    cloudBadgeColor: cardCloudBadgeColor,
    cloudBaseASL: dayCloudMetrics.cloudBaseASL,
    cloudTopASL: dayCloudMetrics.cloudTopASL ?? null,
    upperCloudBase: dayCloudMetrics.upperCloudBase ?? null,
    cloudEngine: dayCloudMetrics.engine || 'legacy',
    cloudConfidence: dayCloudMetrics.confidence || '--',
    peakToBaseDiff: dayCloudMetrics.peakToBaseDiff,
    bestCloudWindowLabel,
    peakWindowHour,
    peakSlotScore: maxHourCloudScore,
    peakInversion: peakSlot
      ? {
          strength: peakSlot.inversionStrength,
          delta: peakSlot.actualTempDelta,
          t850: peakSlot.t850,
          t925: peakSlot.t925
        }
      : { strength: dayCloudMetrics.inversionStrength, delta: dayCloudMetrics.actualTempDelta, t850: 0, t925: 0 },
    breakdown: dayCloudMetrics.breakdown
  };
}

function build7DaysFromECMWFPrimary(batchRes: RawOpenMeteoPoint[], spotCtx: InternalSpotContext): DayForecastResult[] {
  const [peakD, valD, eastMidD, eastFarD, westMidD, westFarD] = batchRes;
  const h = (peakD.hourly || {}) as { time?: string[] } & HourlyNumericMap;
  const vH = (valD.hourly || {}) as HourlyNumericMap;
  const emH = (eastMidD.hourly || {}) as HourlyNumericMap;
  const efH = (eastFarD.hourly || {}) as HourlyNumericMap;
  const wmH = (westMidD.hourly || {}) as HourlyNumericMap;
  const wfH = (westFarD.hourly || {}) as HourlyNumericMap;
  const d = (peakD.daily || {}) as {
    time?: string[];
    sunrise?: string[];
    sunset?: string[];
    weather_code?: Array<number | null | undefined>;
    precipitation_probability_max?: Array<number | null | undefined>;
    precipitation_sum?: Array<number | null | undefined>;
    uv_index_max?: Array<number | null | undefined>;
    temperature_2m_max?: Array<number | null | undefined>;
    temperature_2m_min?: Array<number | null | undefined>;
  };
  const gridElev = spotCtx.modelGridElevation || spotCtx.elevation;

  const rawDaysList: RawDayIntermediate[] = [];
  const totalDailySlots = Array.isArray(d?.time) ? d.time.length : 0;
  const actualForecastDays = Math.min(countValidDays(h), totalDailySlots);
  for (let dayIdx = 0; dayIdx < actualForecastDays; dayIdx++) {
    const dateStr = d.time![dayIdx];
    const srTimeRaw = d.sunrise?.[dayIdx] || `${dateStr}T06:15`;
    const ssTimeRaw = d.sunset?.[dayIdx] || `${dateStr}T17:25`;
    const srHourExact = parseHourFromIsoTime(srTimeRaw, 6);
    const ssHourExact = parseHourFromIsoTime(ssTimeRaw, 17);

    const srIdx = dayIdx * 24 + srHourExact;
    const noonIdx = dayIdx * 24 + 13;
    const ssIdx = dayIdx * 24 + ssHourExact;
    const nightIdx = dayIdx * 24 + 22;

    const rawTemp = h.temperature_2m?.[srIdx] ?? 15;
    const rawDew = h.dew_point_2m?.[srIdx] ?? 13;
    const corrected = applyLapseRateCorrection(rawTemp, rawDew, gridElev, spotCtx.elevation, h, srIdx);

    const wmoCode = d.weather_code?.[dayIdx] ?? h.weather_code?.[noonIdx] ?? 1;
    const rainProb = Math.round(d.precipitation_probability_max?.[dayIdx] ?? h.precipitation_probability?.[noonIdx] ?? 0);
    const rainMm = parseFloat(Number(d.precipitation_sum?.[dayIdx] ?? 0).toFixed(1));
    const uvMax = parseFloat(Number(d.uv_index_max?.[dayIdx] ?? 5).toFixed(1));
    const pressureHpa = Math.round(h.surface_pressure?.[srIdx] || 1012);
    const windDirDeg = Math.round(h.wind_direction_10m?.[srIdx] || 45);

    const hourly24: HourlyForecastSlot[] = [];
    const rawTemps24: number[] = [];
    for (let hr = 0; hr < 24; hr++) {
      const idx = dayIdx * 24 + hr;
      const tRaw = h.temperature_2m?.[idx] ?? rawTemp;
      const dRaw = h.dew_point_2m?.[idx] ?? rawDew;
      rawTemps24.push(tRaw);
      const corr = applyLapseRateCorrection(tRaw, dRaw, gridElev, spotCtx.elevation, h, idx);
      const wCode = Math.round(h.weather_code?.[idx] ?? 1);
      const cTot = Math.round(h.cloud_cover?.[idx] ?? 0);
      const cLowH = Math.round(h.cloud_cover_low?.[idx] ?? 0);
      const cMidH = Math.round(h.cloud_cover_mid?.[idx] ?? 0);
      const cHighH = Math.round(h.cloud_cover_high?.[idx] ?? 0);
      const rhH = Math.round(h.relative_humidity_2m?.[idx] ?? 80);
      const windH = Math.round(h.wind_speed_10m?.[idx] ?? 8);
      const gustH = Math.round(h.wind_gusts_10m?.[idx] ?? windH * 1.4);
      const wDirH = Math.round(h.wind_direction_10m?.[idx] ?? windDirDeg);
      const visKmH = parseFloat(((h.visibility?.[idx] ?? 10000) / 1000).toFixed(1));
      const rProbH = Math.round(h.precipitation_probability?.[idx] ?? 0);
      const rMmH = parseFloat((h.precipitation?.[idx] ?? 0).toFixed(1));

      const vTH = vH.temperature_2m?.[idx] ?? tRaw;
      const vDH = vH.dew_point_2m?.[idx] ?? dRaw;
      const vCLowH = Math.round(vH.cloud_cover_low?.[idx] ?? cLowH);
      const t850 = h.temperature_850hPa?.[idx] ?? null;
      const t925 = h.temperature_925hPa?.[idx] ?? null;
      const gh850 = h.geopotential_height_850hPa?.[idx] != null ? Math.round(h.geopotential_height_850hPa[idx] as number) : null;

      const corrPeakRH = Math.round(relHumFromDew(corr.adjTemp, corr.adjDew));
      const prev12hRain = calcPrevWindowRain(h.precipitation, idx, 12);

      const cloudMetrics = calculateUnifiedCloudSeaMetrics({
        peakElev: spotCtx.elevation,
        gridElev,
        valleyElev: spotCtx.valleyElevation,
        vTemp: vTH,
        vDew: vDH,
        vCLow: vCLowH,
        peakTemp: corr.adjTemp,
        peakDew: corr.adjDew,
        peakRH: corrPeakRH,
        cLow: cLowH,
        cMid: cMidH,
        cHigh: cHighH,
        wind: windH,
        windDirDeg: wDirH,
        windAspect: spotCtx.windAspect,
        topoType: spotCtx.topoType,
        visKm: visKmH,
        rainMm: rMmH,
        prevRainMm: prev12hRain,
        wmoCode: wCode,
        solarHour: hr,
        t850,
        t925,
        gh850,
        profileSrc: { hourly: h, idx }
      });

      const summitAtm = resolveSummitAtmosphere({
        peakElev: spotCtx.elevation,
        gridElev,
        rawVisKm: visKmH,
        rawWmoCode: wCode,
        peakTemp: corr.adjTemp,
        peakDew: corr.adjDew,
        peakRH: corrPeakRH,
        cLow: cLowH,
        cMid: cMidH,
        cHigh: cHighH,
        rainMm: rMmH,
        isNight: hr < srHourExact || hr >= ssHourExact,
        cloudMetrics
      });
      const effVisKmH = summitAtm.visKm;
      const effWmoCodeH = summitAtm.wmoCode;
      const fogRisk = summitAtm.fogRisk;

      const elevGapH = spotCtx.elevation - gridElev;
      const effWindH =
        elevGapH > 350 && cloudMetrics.peakFreeWS != null
          ? Math.round(Math.max(windH, Math.min(cloudMetrics.peakFreeWS * 1.15, 0.55 * windH + 0.45 * cloudMetrics.peakFreeWS)))
          : windH;
      const effGustH = Math.max(gustH, Math.round(effWindH * 1.38));

      const solarFactor = hr >= 6 && hr <= 18 ? Math.sin(((hr - 6) / 12) * Math.PI) : 0;
      const uvHr = parseFloat((uvMax * solarFactor * (1 - cTot * 0.005)).toFixed(1));

      const wcObj = calcWindChillAndApparent(corr.adjTemp, effWindH, corrPeakRH, rMmH, cloudMetrics.isPeakFoggedIn, uvHr);
      const wcGustObj = calcWindChillAndApparent(corr.adjTemp, effGustH, corrPeakRH, rMmH, cloudMetrics.isPeakFoggedIn, uvHr);
      const capeH = Math.round(h.cape?.[idx] ?? 0);
      const capePrev3 = idx >= 3 ? Math.round(h.cape?.[idx - 3] ?? capeH) : capeH;
      const capeJump3h = Math.max(0, capeH - capePrev3);
      const rh850H = Math.round(h.relative_humidity_850hPa?.[idx] ?? rhH);
      const freezingLevelH = estimateFreezingLevelASL(
        h.freezing_level_height?.[idx],
        spotCtx.elevation,
        corr.adjTemp,
        h,
        idx
      );
      let rainNext24 = 0;
      let rainNext48 = 0;
      const totalHrsAvail = Array.isArray(h.precipitation) ? h.precipitation.length : 0;
      for (let k = idx; k < Math.min(totalHrsAvail, idx + 48); k++) {
        const pVal = Number(h.precipitation?.[k] ?? 0);
        if (k < idx + 24) rainNext24 += pVal;
        rainNext48 += pVal;
      }

      const thunderObjH = evaluateThunderRisk(capeH, effWmoCodeH, {
        capeJump3h,
        rh850: rh850H,
        peakElev: spotCtx.elevation,
        wind: effWindH,
        hr
      });
      const isNightHr = hr < srHourExact || hr >= ssHourExact;
      const slotPre: Omit<HourlyForecastSlot, 'trekSafety'> = {
        hr,
        timeStr: `${String(hr).padStart(2, '0')}:00`,
        isNight: isNightHr,
        temp: corr.adjTemp,
        windChill: wcObj.feelsLike,
        windChillGust: wcGustObj.feelsLike,
        isWindChill: wcObj.isWindChill,
        isHeatStress: wcObj.isHeatStress,
        chillDrop: wcObj.chillDrop,
        dew: corr.adjDew,
        rh: corrPeakRH,
        rawGridRh: rhH,
        wind: effWindH,
        gust: effGustH,
        windDirDeg: wDirH,
        windDirText: degToCompassVN(wDirH),
        cTot,
        cLow: cLowH,
        cMid: cMidH,
        cHigh: cHighH,
        effCloud: Math.round(Math.min(100, Math.max(cTot * 0.85, cLowH * 1.0 + cMidH * 0.85 + cHighH * 0.35))),
        vTemp: parseFloat(vTH.toFixed(1)),
        vDew: parseFloat(vDH.toFixed(1)),
        vCLow: vCLowH,
        visKm: effVisKmH,
        rawGridVisKm: visKmH,
        gridBiasCorrected: summitAtm.gridBiasCorrected,
        rainProb: rProbH,
        rainMm: rMmH,
        prevRainMm: prev12hRain,
        rainNext24: parseFloat(rainNext24.toFixed(1)),
        rainNext48: parseFloat(rainNext48.toFixed(1)),
        cape: capeH,
        thunderRisk: thunderObjH,
        freezingLevelASL: freezingLevelH,
        fogRisk,
        uv: uvHr,
        cloudBaseASL: cloudMetrics.cloudBaseASL,
        cloudSeaScore: cloudMetrics.cloudSeaScore,
        cloudMetrics,
        t850: t850 != null ? parseFloat(t850.toFixed(1)) : null,
        t925: t925 != null ? parseFloat(t925.toFixed(1)) : null,
        actualTempDelta: cloudMetrics.actualTempDelta,
        actualLapseRate: cloudMetrics.actualLapseRate,
        inversionStrength: cloudMetrics.inversionStrength,
        inversionBonus: cloudMetrics.inversionBonus,
        wmoCode: effWmoCodeH,
        rawWmoCode: wCode,
        wmo: summitAtm.wmo
      };
      const slotObj: HourlyForecastSlot = {
        ...slotPre,
        trekSafety: evaluateHourlyTrekSafety(slotPre, {
          peakElev: spotCtx.elevation,
          reliefDrop: spotCtx.reliefDrop || Math.max(0, spotCtx.elevation - spotCtx.valleyElevation),
          topoType: spotCtx.topoType,
          windAspect: spotCtx.windAspect
        })
      };
      hourly24.push(slotObj);
    }

    const srSlot = hourly24[srHourExact] || hourly24[6];
    const ssSlot = hourly24[ssHourExact] || hourly24[17];
    const noonSlot = hourly24[13] || srSlot;

    const srTimePart = (srTimeRaw.split('T')[1] || '06:15').split(':');
    const srHrRaw = parseInt(srTimePart[0], 10) || 6;
    const srMin = parseInt(srTimePart[1] || '15', 10) || 0;
    const ssTimePart = (ssTimeRaw.split('T')[1] || '17:25').split(':');
    const ssHrRaw = parseInt(ssTimePart[0], 10) || 17;
    const ssMin = parseInt(ssTimePart[1] || '25', 10) || 0;

    const srExactFloat = srHrRaw + srMin / 60;
    const twilightCenter = Math.max(0, srExactFloat - 0.25);
    const baseSrHr = Math.min(22, Math.floor(twilightCenter));
    const nextSrHr = baseSrHr + 1;
    const wAtSr = parseFloat((twilightCenter - baseSrHr).toFixed(2));
    const wPreSr = parseFloat((1 - wAtSr).toFixed(2));

    const preSrIdx = dayIdx * 24 + baseSrHr;
    const atSrIdx = dayIdx * 24 + nextSrHr;
    const preSrSlot = hourly24[baseSrHr] || srSlot;
    const atSrSlot = hourly24[nextSrHr] || srSlot;

    const ssExactFloat = ssHrRaw + ssMin / 60;
    const ssGlowCenter = Math.min(22.9, Math.max(0, ssExactFloat));
    const baseSsHr = Math.min(22, Math.floor(ssGlowCenter));
    const nextSsHr = baseSsHr + 1;
    const wAtSs = parseFloat((ssGlowCenter - baseSsHr).toFixed(2));
    const wPreSs = parseFloat((1 - wAtSs).toFixed(2));

    const preSsIdx = dayIdx * 24 + baseSsHr;
    const atSsIdx = dayIdx * 24 + nextSsHr;
    const preSsSlot = hourly24[baseSsHr] || ssSlot;
    const atSsSlot = hourly24[nextSsHr] || ssSlot;

    const rh = srSlot?.rh ?? Math.round(h.relative_humidity_2m?.[srIdx] ?? 80);
    const cLow = Math.round(h.cloud_cover_low?.[srIdx] ?? 0);
    const cMid = Math.round(h.cloud_cover_mid?.[srIdx] ?? 0);
    const cHigh = Math.round(h.cloud_cover_high?.[srIdx] ?? 0);
    const cTot = Math.round(h.cloud_cover?.[srIdx] ?? 0);
    const wind = srSlot?.wind ?? Math.round(h.wind_speed_10m?.[srIdx] ?? 8);
    const visKm = srSlot?.visKm ?? parseFloat(((h.visibility?.[srIdx] ?? 10000) / 1000).toFixed(1));

    const srCLow = Math.round((preSrSlot?.cLow ?? cLow) * wPreSr + (atSrSlot?.cLow ?? cLow) * wAtSr);
    const srCMid = Math.round((preSrSlot?.cMid ?? cMid) * wPreSr + (atSrSlot?.cMid ?? cMid) * wAtSr);
    const srCHigh = Math.round((preSrSlot?.cHigh ?? cHigh) * wPreSr + (atSrSlot?.cHigh ?? cHigh) * wAtSr);
    const srCTot = Math.round((preSrSlot?.cTot ?? cTot) * wPreSr + (atSrSlot?.cTot ?? cTot) * wAtSr);
    const srVisKm = parseFloat(((preSrSlot?.visKm ?? visKm) * wPreSr + (atSrSlot?.visKm ?? visKm) * wAtSr).toFixed(1));
    const srRainMm = parseFloat(((preSrSlot?.rainMm ?? 0) * wPreSr + (atSrSlot?.rainMm ?? 0) * wAtSr).toFixed(1));
    const srIsFoggedIn = Boolean(
      (preSrSlot?.cloudMetrics?.isPeakFoggedIn && atSrSlot?.cloudMetrics?.isPeakFoggedIn) ||
        (wPreSr >= wAtSr ? preSrSlot?.cloudMetrics?.isPeakFoggedIn : atSrSlot?.cloudMetrics?.isPeakFoggedIn)
    );

    const vTemp = vH.temperature_2m?.[srIdx] ?? rawTemp;
    const vDew = vH.dew_point_2m?.[srIdx] ?? rawDew;
    const vCLow = Math.round(vH.cloud_cover_low?.[srIdx] ?? cLow);

    const eastBlockPre = calcOpticalHorizonBlock(emH, efH, preSrIdx, spotCtx.elevation);
    const eastBlockAt = calcOpticalHorizonBlock(emH, efH, atSrIdx, spotCtx.elevation);
    const eastBlockVal = Math.round(eastBlockPre * wPreSr + eastBlockAt * wAtSr);

    const westBlockPre = calcOpticalHorizonBlock(wmH, wfH, preSsIdx, spotCtx.elevation);
    const westBlockAt = calcOpticalHorizonBlock(wmH, wfH, atSsIdx, spotCtx.elevation);
    const westBlockVal = Math.round(westBlockPre * wPreSs + westBlockAt * wAtSs);

    const rawSsCTot = Math.round(h.cloud_cover?.[ssIdx] ?? 0);
    const rawSsCHigh = Math.round(h.cloud_cover_high?.[ssIdx] ?? 0);
    const rawSsCMid = Math.round(h.cloud_cover_mid?.[ssIdx] ?? 0);
    const rawSsCLow = Math.round(h.cloud_cover_low?.[ssIdx] ?? 0);
    const rawSsVisKm = ssSlot?.visKm ?? (h.visibility?.[ssIdx] ?? 10000) / 1000;

    const ssCTot = Math.round((preSsSlot?.cTot ?? rawSsCTot) * wPreSs + (atSsSlot?.cTot ?? rawSsCTot) * wAtSs);
    const ssCHigh = Math.round((preSsSlot?.cHigh ?? rawSsCHigh) * wPreSs + (atSsSlot?.cHigh ?? rawSsCHigh) * wAtSs);
    const ssCMid = Math.round((preSsSlot?.cMid ?? rawSsCMid) * wPreSs + (atSsSlot?.cMid ?? rawSsCMid) * wAtSs);
    const ssCLow = Math.round((preSsSlot?.cLow ?? rawSsCLow) * wPreSs + (atSsSlot?.cLow ?? rawSsCLow) * wAtSs);
    const ssVisKm = parseFloat(((preSsSlot?.visKm ?? rawSsVisKm) * wPreSs + (atSsSlot?.visKm ?? rawSsVisKm) * wAtSs).toFixed(1));
    const ssRainMm = parseFloat(((preSsSlot?.rainMm ?? 0) * wPreSs + (atSsSlot?.rainMm ?? 0) * wAtSs).toFixed(1));
    const ssIsFoggedIn = Boolean(
      (preSsSlot?.cloudMetrics?.isPeakFoggedIn && atSsSlot?.cloudMetrics?.isPeakFoggedIn) ||
        (wPreSs >= wAtSs ? preSsSlot?.cloudMetrics?.isPeakFoggedIn : atSsSlot?.cloudMetrics?.isPeakFoggedIn)
    );
    const nightCloud = Math.round(h.cloud_cover?.[nightIdx] ?? 0);

    const dayStartIdx = dayIdx * 24;
    let sum24 = 0;
    let sum48 = 0;
    let prev24 = 0;
    const totalHrs = Array.isArray(h.precipitation) ? h.precipitation.length : 0;
    for (let k = dayStartIdx; k < Math.min(totalHrs, dayStartIdx + 48); k++) {
      const pv = Number(h.precipitation?.[k] ?? 0);
      if (k < dayStartIdx + 24) sum24 += pv;
      sum48 += pv;
    }
    if (dayIdx > 0) {
      for (let k = (dayIdx - 1) * 24; k < dayStartIdx; k++) {
        prev24 += Number(h.precipitation?.[k] ?? 0);
      }
    }
    const rain24h = parseFloat(Math.max(rainMm, sum24).toFixed(1));
    const rain48h = parseFloat(sum48.toFixed(1));
    const prev24hRain = parseFloat(prev24.toFixed(1));

    const rawTMax = d.temperature_2m_max?.[dayIdx] ?? Math.max(...rawTemps24);
    const rawTMin = d.temperature_2m_min?.[dayIdx] ?? Math.min(...rawTemps24);
    const rawHrMax = Math.max(...rawTemps24);
    const rawHrMin = Math.min(...rawTemps24);
    const corrHrMax = Math.max(...hourly24.map(x => x.temp));
    const corrHrMin = Math.min(...hourly24.map(x => x.temp));
    const tempMax = parseFloat((corrHrMax + Math.max(0, rawTMax - rawHrMax)).toFixed(1));
    const tempMin = parseFloat((corrHrMin + Math.min(0, rawTMin - rawHrMin)).toFixed(1));

    rawDaysList.push({
      dayIdx,
      dateStr,
      rain24h,
      rain48h,
      prev24hRain,
      srHourExact,
      ssHourExact,
      srTime: srTimeRaw.split('T')[1],
      ssTime: ssTimeRaw.split('T')[1],
      temp: corrected.adjTemp,
      tempMax,
      tempMin,
      dew: corrected.adjDew,
      lapseShift: corrected.lapseShift,
      gridElev,
      wmoCode:
        (wmoCode === 45 || wmoCode === 48) && noonSlot && !noonSlot.cloudMetrics?.isPeakFoggedIn ? noonSlot.wmoCode : wmoCode,
      wmoInfo:
        (wmoCode === 45 || wmoCode === 48) && noonSlot && !noonSlot.cloudMetrics?.isPeakFoggedIn
          ? noonSlot.wmo
          : decodeWMOCode(wmoCode),
      rainProb,
      rainMm,
      uvMax,
      pressureHpa,
      windDirDeg,
      windDirText: degToCompassVN(windDirDeg),
      hourly24,
      rh,
      visKm,
      ssVisKm,
      cTot,
      cLow,
      cMid,
      cHigh,
      wind,
      vTemp,
      vDew,
      vCLow,
      t850: h.temperature_850hPa?.[srIdx] ?? null,
      t925: h.temperature_925hPa?.[srIdx] ?? null,
      gh850: h.geopotential_height_850hPa?.[srIdx] != null ? Math.round(h.geopotential_height_850hPa[srIdx] as number) : null,
      eastBlock: eastBlockVal,
      westBlock: westBlockVal,
      isRain48Partial: totalHrs - dayStartIdx < 48,
      srCTot,
      srCHigh,
      srCMid,
      srCLow,
      srVisKm,
      srRainMm,
      srIsFoggedIn,
      ssCTot,
      ssCHigh,
      ssCMid,
      ssCLow,
      ssRainMm,
      ssIsFoggedIn,
      nightCloud
    });
  }

  const out: DayForecastResult[] = [];
  for (let idxDay = 0; idxDay < rawDaysList.length; idxDay++) {
    const nextHourly = rawDaysList[idxDay + 1]?.hourly24 || null;
    out.push(computeDayScores(rawDaysList[idxDay], nextHourly, spotCtx));
  }
  return out;
}

export async function getForecastForLocation(
  lat: number,
  lon: number,
  options: {
    name?: string;
    bortle?: number | null;
    knownPeak?: number | null;
    knownValley?: number | null;
    forceRefresh?: boolean;
  } = {}
): Promise<ForecastResponsePayload> {
  const { name = 'Điểm chọn trên bản đồ', bortle = null, knownPeak = null, knownValley = null, forceRefresh = false } = options;
  const matchedPreset = matchPresetSpot(lat, lon);
  const resolvedBortle = bortle ?? matchedPreset?.bortle ?? estimateVNLightPollution(lat, lon);

  const now = new Date();
  const sunTimes = SunCalc.getTimes(now, lat, lon);
  const rawSrAz =
    sunTimes.sunrise && !isNaN(sunTimes.sunrise.getTime())
      ? ((SunCalc.getPosition(sunTimes.sunrise, lat, lon).azimuth * 180) / Math.PI + 180) % 360
      : 90;
  const rawSsAz =
    sunTimes.sunset && !isNaN(sunTimes.sunset.getTime())
      ? ((SunCalc.getPosition(sunTimes.sunset, lat, lon).azimuth * 180) / Math.PI + 180) % 360
      : 270;
  const srAz = isNaN(rawSrAz) ? 90 : rawSrAz;
  const ssAz = isNaN(rawSsAz) ? 270 : rawSsAz;
  const eastMidPt = getDestinationPoint(lat, lon, 80, srAz);
  const eastFarPt = getDestinationPoint(lat, lon, 160, srAz);
  const westMidPt = getDestinationPoint(lat, lon, 80, ssAz);
  const westFarPt = getDestinationPoint(lat, lon, 160, ssAz);

  const effPeakFallback = knownPeak ?? matchedPreset?.elev ?? null;
  const effValFallback = knownValley ?? matchedPreset?.valElev ?? null;

  const terrain = await analyzeTerrainAndHorizon(lat, lon, srAz, ssAz, effPeakFallback, effValFallback);
  if (matchedPreset?.valLat && matchedPreset?.valLon) {
    terrain.valleyPt = {
      lat: matchedPreset.valLat,
      lon: matchedPreset.valLon,
      elevation: effValFallback !== null ? effValFallback : terrain.valleyPt.elevation
    };
  }

  const elevation = terrain.peakElev;
  const valleyElevation = Math.round(terrain.valleyPt.elevation);
  const reliefDrop = Math.max(0, elevation - valleyElevation);
  const topoType = matchedPreset?.topoType || inferTopoType(elevation, reliefDrop);

  setStoredHorizonAngle(lat, lon, terrain.ssHorizonAngle || 0);

  const spotCacheKey = `sr_spot_v280_14d_${lat.toFixed(4)}_${lon.toFixed(4)}`;
  const cachedBundle = !forceRefresh
    ? getServerCache<{ batch: RawOpenMeteoPoint[]; modelLabel: string }>(spotCacheKey, CACHE_TTL_FORECAST_MS)
    : null;

  let batch: RawOpenMeteoPoint[];
  let modelLabel: string;
  let fromCache = false;

  const buildSanitizedCtx = (modelGridElevation: number): { ctx: InternalSpotContext; sanitized: SanitizedSpotMeta } => {
    const ctx: InternalSpotContext = {
      lat,
      lon,
      name,
      short: matchedPreset?.short || name,
      bortle: resolvedBortle,
      elevation,
      valleyElevation,
      reliefDrop,
      topoType,
      windAspect: matchedPreset?.windAspect ?? null,
      srHorizonAngle: terrain.srHorizonAngle,
      srBlockingRidgeElev: terrain.srBlockingRidgeElev,
      ssHorizonAngle: terrain.ssHorizonAngle,
      ssBlockingRidgeElev: terrain.ssBlockingRidgeElev,
      modelGridElevation
    };
    const sanitized: SanitizedSpotMeta = {
      lat,
      lon,
      name,
      short: ctx.short,
      bortle: resolvedBortle,
      elevation,
      valleyElevation,
      reliefDrop,
      topoTypeLabel: TOPO_LABELS[topoType] || 'Địa hình',
      srHorizonAngle: terrain.srHorizonAngle,
      srBlockingRidgeElev: terrain.srBlockingRidgeElev,
      ssHorizonAngle: terrain.ssHorizonAngle,
      ssBlockingRidgeElev: terrain.ssBlockingRidgeElev,
      modelGridElevation
    };
    return { ctx, sanitized };
  };

  if (cachedBundle && Array.isArray(cachedBundle.batch) && cachedBundle.batch.length === 6) {
    batch = cachedBundle.batch;
    const gridElev = Math.round(batch[0].elevation || elevation);
    const { ctx, sanitized } = buildSanitizedCtx(gridElev);
    const days = build7DaysFromECMWFPrimary(batch, ctx);
    fromCache = true;
    return {
      spot: sanitized,
      modelLabel: `${cachedBundle.modelLabel} (Cache) • Bấm để làm mới trực tiếp`,
      fromCache,
      days
    };
  }

  try {
    const ecmwf = await fetchForecastBundle(
      lat,
      lon,
      terrain.valleyPt,
      eastMidPt,
      eastFarPt,
      westMidPt,
      westFarPt,
      'ecmwf_ifs025',
      13000
    );
    batch = ecmwf.batch;
    const gridElev = Math.round(batch[0].elevation || elevation);
    const { ctx, sanitized } = buildSanitizedCtx(gridElev);
    const days = build7DaysFromECMWFPrimary(batch, ctx);
    modelLabel = `${['ECMWF IFS', ...ecmwf.blendedNames].join(' + ')} • ${days.length} ngày • DEM 10-mốc + Nghịch nhiệt`;
    setServerCache(spotCacheKey, { batch, modelLabel });
    return { spot: sanitized, modelLabel, fromCache: false, days };
  } catch (err1) {
    try {
      await sleepMs(800);
      const std = await fetchForecastBundle(
        lat,
        lon,
        terrain.valleyPt,
        eastMidPt,
        eastFarPt,
        westMidPt,
        westFarPt,
        'best_match',
        12000
      );
      batch = std.batch;
      const gridElev = Math.round(batch[0].elevation || elevation);
      const { ctx, sanitized } = buildSanitizedCtx(gridElev);
      const days = build7DaysFromECMWFPrimary(batch, ctx);
      modelLabel = 'High-Res Best Match • Hiệu chỉnh cao độ & Nghịch nhiệt';
      setServerCache(spotCacheKey, { batch, modelLabel });
      return { spot: sanitized, modelLabel, fromCache: false, days };
    } catch (err2) {
      const stale = getServerCacheWithAge<{ batch: RawOpenMeteoPoint[]; modelLabel: string }>(spotCacheKey);
      if (stale?.data?.batch?.length === 6) {
        const gridElev = Math.round(stale.data.batch[0].elevation || elevation);
        const { ctx, sanitized } = buildSanitizedCtx(gridElev);
        const days = build7DaysFromECMWFPrimary(stale.data.batch, ctx);
        const ageHrs = Math.max(1, Math.round((Date.now() - stale.ts) / 3600000));
        return {
          spot: sanitized,
          modelLabel: `Chế độ Offline • Đang dùng bản lưu cách đây ${ageHrs} giờ`,
          fromCache: true,
          days
        };
      }
      const msg1 = err1 instanceof Error ? err1.message : '';
      const msg2 = err2 instanceof Error ? err2.message : '';
      if (msg1.includes('429') || msg2.includes('429')) {
        const err429 = new Error('HTTP 429');
        (err429 as Error & { statusCode?: number }).statusCode = 429;
        throw err429;
      }
      throw err2;
    }
  }
}

export async function getEnsembleForLocation(
  lat: number,
  lon: number,
  forceRefresh = false
): Promise<Record<string, EnsembleDayUpdate>> {
  const matchedPreset = matchPresetSpot(lat, lon);
  let valleyPt: { lat: number; lon: number };
  if (matchedPreset?.valLat && matchedPreset?.valLon) {
    valleyPt = { lat: matchedPreset.valLat, lon: matchedPreset.valLon };
  } else {
    const now = new Date();
    const sunTimes = SunCalc.getTimes(now, lat, lon);
    const rawSrAz =
      sunTimes.sunrise && !isNaN(sunTimes.sunrise.getTime())
        ? ((SunCalc.getPosition(sunTimes.sunrise, lat, lon).azimuth * 180) / Math.PI + 180) % 360
        : 90;
    const rawSsAz =
      sunTimes.sunset && !isNaN(sunTimes.sunset.getTime())
        ? ((SunCalc.getPosition(sunTimes.sunset, lat, lon).azimuth * 180) / Math.PI + 180) % 360
        : 270;
    const terrain = await analyzeTerrainAndHorizon(lat, lon, isNaN(rawSrAz) ? 90 : rawSrAz, isNaN(rawSsAz) ? 270 : rawSsAz);
    valleyPt = { lat: terrain.valleyPt.lat, lon: terrain.valleyPt.lon };
  }
  return fetchEnsembleForPoint(lat, lon, valleyPt, forceRefresh);
}
