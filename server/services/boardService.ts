import { VIETNAM_SPOTS, getPublicSpots } from '../data/spots.ts';
import { getMorningEndHr } from '../engines/astroScoring.ts';
import {
  applyLapseRateCorrection,
  calcPrevWindowRain,
  calculateUnifiedCloudSeaMetrics,
  parseHourFromIsoTime,
  relHumFromDew,
  resolveSummitAtmosphere,
  type HourlyNumericMap
} from '../engines/cloudSeaPhysics.ts';
import {
  calcDaylightAndDescent,
  calcWindChillAndApparent,
  estimateFreezingLevelASL,
  evaluateDailyTrekSafety,
  evaluateFrostAndIceRisk
} from '../engines/trekSafetyEngine.ts';
import type { BoardDayResult, BoardSpotItem, CloudSeaMetrics } from '../types.ts';
import {
  CACHE_TTL_FORECAST_MS,
  OPENMETEO_PROXY_BASE,
  fetchJsonSafe,
  getServerCache,
  getSpotValleyPoint,
  getStoredHorizonAngle,
  setServerCache,
  sleepMs
} from '../utils/geoAndHttp.ts';
import {
  AUX_HOURLY_VARS,
  FORECAST_DAYS,
  PROFILE_VARS,
  SUPP_HOURLY_VARS,
  countValidDays,
  mergeSupplementalForecast,
  type RawOpenMeteoPoint
} from './weatherFetcher.ts';

const BOARD_CACHE_KEY = 'sr_all_spots_v283_14d_board';
let inFlightBoardPromise: Promise<{ items: BoardSpotItem[]; fromCache: boolean }> | null = null;

async function fetchBoardInChunks(modelName: 'ecmwf_ifs025' | 'best_match', includeProfile: boolean) {
  const dailyVars =
    'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,sunrise,sunset';
  const hourlyVars = includeProfile
    ? `temperature_2m,dew_point_2m,relative_humidity_2m,precipitation,weather_code,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,wind_speed_10m,wind_gusts_10m,wind_direction_10m,visibility,cape,freezing_level_height,${PROFILE_VARS}`
    : 'temperature_2m,dew_point_2m,relative_humidity_2m,precipitation,weather_code,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,wind_speed_10m,wind_gusts_10m,wind_direction_10m,visibility,cape,freezing_level_height';

  const allValleyPts = VIETNAM_SPOTS.map(s => getSpotValleyPoint(s));
  const chunkSize = 11;
  const peakResults: RawOpenMeteoPoint[] = [];
  const valResults: RawOpenMeteoPoint[] = [];

  for (let i = 0; i < VIETNAM_SPOTS.length; i += chunkSize) {
    const sChunk = VIETNAM_SPOTS.slice(i, i + chunkSize);
    const vChunk = allValleyPts.slice(i, i + chunkSize);

    const sLats = sChunk.map(p => p.lat).join(',');
    const sLons = sChunk.map(p => p.lon).join(',');
    const pUrl = `${OPENMETEO_PROXY_BASE}/v1/forecast?daily=${dailyVars}&hourly=${hourlyVars}&models=${modelName}&timezone=Asia%2FBangkok&forecast_days=${FORECAST_DAYS}&latitude=${sLats}&longitude=${sLons}`;
    const vUrl = `${OPENMETEO_PROXY_BASE}/v1/forecast?hourly=${AUX_HOURLY_VARS}&models=${modelName}&timezone=Asia%2FBangkok&forecast_days=${FORECAST_DAYS}&latitude=${vChunk.map(p => p.lat).join(',')}&longitude=${vChunk.map(p => p.lon).join(',')}`;
    const suppBoardPromise =
      modelName === 'ecmwf_ifs025'
        ? fetchJsonSafe<RawOpenMeteoPoint[]>(
            `${OPENMETEO_PROXY_BASE}/v1/forecast?hourly=${SUPP_HOURLY_VARS}&models=best_match&timezone=Asia%2FBangkok&forecast_days=${FORECAST_DAYS}&latitude=${sLats}&longitude=${sLons}`,
            11000,
            { retries: 1, retryDelayMs: 900 }
          ).catch(() => null)
        : Promise.resolve(null);

    const [pRes, vRes, sRes] = await Promise.all([
      fetchJsonSafe<RawOpenMeteoPoint[]>(pUrl, 14000, { retries: 2, retryDelayMs: 1200 }),
      fetchJsonSafe<RawOpenMeteoPoint[]>(vUrl, 14000, { retries: 2, retryDelayMs: 1200 }),
      suppBoardPromise
    ]);

    if (!Array.isArray(pRes) || !Array.isArray(vRes) || pRes.length !== sChunk.length || vRes.length !== vChunk.length) {
      throw new Error('Chunk response incomplete');
    }
    if (Array.isArray(sRes) && sRes.length === pRes.length) {
      pRes.forEach((pItem, k) => mergeSupplementalForecast(pItem, sRes[k]));
    }
    peakResults.push(...pRes);
    valResults.push(...vRes);

    if (i + chunkSize < VIETNAM_SPOTS.length) {
      await sleepMs(340);
    }
  }
  return { peakResults, valResults };
}

export async function getAllSpotsWeatherBoard(
  forceRefresh = false
): Promise<{ items: BoardSpotItem[]; fromCache: boolean }> {
  if (!forceRefresh) {
    const cachedBoard = getServerCache<BoardSpotItem[]>(BOARD_CACHE_KEY, CACHE_TTL_FORECAST_MS);
    if (Array.isArray(cachedBoard) && cachedBoard.length === VIETNAM_SPOTS.length) {
      return { items: cachedBoard, fromCache: true };
    }
  }

  if (inFlightBoardPromise) {
    return inFlightBoardPromise;
  }

  inFlightBoardPromise = (async () => {
    try {
      let bundle: { peakResults: RawOpenMeteoPoint[]; valResults: RawOpenMeteoPoint[] };
      try {
        bundle = await fetchBoardInChunks('ecmwf_ifs025', true);
      } catch {
        await sleepMs(1200);
        bundle = await fetchBoardInChunks('best_match', false);
      }

      const { peakResults, valResults } = bundle;
      const publicSpots = getPublicSpots();

      const items: BoardSpotItem[] = VIETNAM_SPOTS.map((spot, idx) => {
        const pRes = peakResults[idx];
        const vRes = valResults[idx];
        const pH = (pRes.hourly || {}) as { time?: string[] } & HourlyNumericMap;
        const vH = (vRes.hourly || {}) as HourlyNumericMap;
        const pD = (pRes.daily || {}) as {
          time?: string[];
          sunrise?: string[];
          weather_code?: Array<number | null | undefined>;
          temperature_2m_max?: Array<number | null | undefined>;
          temperature_2m_min?: Array<number | null | undefined>;
          precipitation_probability_max?: Array<number | null | undefined>;
          precipitation_sum?: Array<number | null | undefined>;
          wind_speed_10m_max?: Array<number | null | undefined>;
        };

        const gridElev = Math.round(pRes.elevation || spot.elev);
        const boardDaysCount = Math.min(Array.isArray(pD.time) ? pD.time.length : 0, countValidDays(pH));
        const days: BoardDayResult[] = Array.from({ length: boardDaysCount }, (_, dIdx) => {
          const srHrBoard = parseHourFromIsoTime(pD.sunrise?.[dIdx], 6);
          const srIdx = dIdx * 24 + srHrBoard;
          const rawTMaxD = pD.temperature_2m_max?.[dIdx] ?? 20;
          const rawTMinD = pD.temperature_2m_min?.[dIdx] ?? 12;
          const dawnCorr = applyLapseRateCorrection(
            pH.temperature_2m?.[srIdx] ?? rawTMinD,
            pH.dew_point_2m?.[srIdx] ?? rawTMinD - 1,
            gridElev,
            spot.elev,
            pH,
            srIdx
          );
          const rh = Math.round(pH.relative_humidity_2m?.[srIdx] ?? 80);
          const cLow = Math.round(pH.cloud_cover_low?.[srIdx] ?? 30);
          const vCLow = Math.round(vH.cloud_cover_low?.[srIdx] ?? cLow);

          let bestMorningMetrics: CloudSeaMetrics | null = null;
          let bestCloudHour = srHrBoard;
          const boardMorningEnd = getMorningEndHr(srHrBoard);
          let wcMin = 99;
          let capeMax = 0;
          let thunderPeakHr = 15;
          let frzMin = 9999;
          let sum24 = 0;
          let sum48 = 0;
          let boardFogDayHrs = 0;
          let boardMaxHrRain = 0;
          let boardVisMin = 24;
          let boardWindMax = 0;
          let corrMinHr = 99;
          let corrMaxHr = -99;
          let rawMinHr = 99;
          let rawMaxHr = -99;
          const totalH = Array.isArray(pH.temperature_2m) ? pH.temperature_2m.length : 0;

          for (let hr = 0; hr < 24; hr++) {
            const hIdx = dIdx * 24 + hr;
            if (hIdx >= totalH) break;
            const rawHrT = pH.temperature_2m?.[hIdx] ?? rawTMinD;
            if (rawHrT < rawMinHr) rawMinHr = rawHrT;
            if (rawHrT > rawMaxHr) rawMaxHr = rawHrT;
            const hCorr = applyLapseRateCorrection(
              rawHrT,
              pH.dew_point_2m?.[hIdx] ?? rawHrT - 1,
              gridElev,
              spot.elev,
              pH,
              hIdx
            );
            if (hCorr.adjTemp < corrMinHr) corrMinHr = hCorr.adjTemp;
            if (hCorr.adjTemp > corrMaxHr) corrMaxHr = hCorr.adjTemp;
            const hWind = Math.round(pH.wind_speed_10m?.[hIdx] ?? 8);
            const hCLowAll = Math.round(pH.cloud_cover_low?.[hIdx] ?? 30);
            const hCMidAll = Math.round(pH.cloud_cover_mid?.[hIdx] ?? 10);
            const hCHighAll = Math.round(pH.cloud_cover_high?.[hIdx] ?? 10);
            const hVisKmAll = parseFloat(((pH.visibility?.[hIdx] ?? 10000) / 1000).toFixed(1));
            const hRainMmAll = parseFloat((pH.precipitation?.[hIdx] ?? 0).toFixed(1));
            const hWmoAll = Math.round(pH.weather_code?.[hIdx] ?? 0);
            const corrPeakRHAll = Math.round(relHumFromDew(hCorr.adjTemp, hCorr.adjDew));
            const vTAll = vH.temperature_2m?.[hIdx] ?? hCorr.adjTemp;
            const vDAll = vH.dew_point_2m?.[hIdx] ?? hCorr.adjDew;
            const vCLowAll = Math.round(vH.cloud_cover_low?.[hIdx] ?? hCLowAll);
            const prev12hRainAll = calcPrevWindowRain(pH.precipitation, hIdx, 12);

            const mSlot = calculateUnifiedCloudSeaMetrics({
              peakElev: spot.elev,
              gridElev,
              valleyElev: spot.valElev,
              vTemp: vTAll,
              vDew: vDAll,
              vCLow: vCLowAll,
              peakTemp: hCorr.adjTemp,
              peakDew: hCorr.adjDew,
              peakRH: corrPeakRHAll,
              cLow: hCLowAll,
              cMid: hCMidAll,
              cHigh: hCHighAll,
              wind: hWind,
              windDirDeg: Math.round(pH.wind_direction_10m?.[hIdx] ?? 90),
              windAspect: spot.windAspect,
              topoType: spot.topoType,
              visKm: hVisKmAll,
              rainMm: hRainMmAll,
              prevRainMm: prev12hRainAll,
              wmoCode: hWmoAll,
              solarHour: hr,
              t850: pH.temperature_850hPa?.[hIdx],
              t925: pH.temperature_925hPa?.[hIdx],
              gh850: pH.geopotential_height_850hPa?.[hIdx],
              profileSrc: { hourly: pH, idx: hIdx }
            });

            const isFogHr = Boolean(mSlot.isPeakFoggedIn);
            if (isFogHr && hr >= 6 && hr <= 17) boardFogDayHrs++;
            if (hRainMmAll > boardMaxHrRain) boardMaxHrRain = hRainMmAll;
            if (hr >= 6 && hr <= 17 && hVisKmAll < boardVisMin) boardVisMin = hVisKmAll;
            const elevGapBoard = spot.elev - gridElev;
            const effWindBoard =
              elevGapBoard > 350 && mSlot.peakFreeWS != null
                ? Math.round(Math.max(hWind, Math.min(mSlot.peakFreeWS * 1.15, 0.55 * hWind + 0.45 * mSlot.peakFreeWS)))
                : hWind;
            if (effWindBoard > boardWindMax) boardWindMax = effWindBoard;
            const wc = calcWindChillAndApparent(hCorr.adjTemp, effWindBoard, corrPeakRHAll, hRainMmAll, isFogHr).feelsLike;
            if (wc < wcMin) wcMin = wc;
            const cp = Math.round(pH.cape?.[hIdx] ?? 0);
            if (cp > capeMax) {
              capeMax = cp;
              thunderPeakHr = hr;
            }
            const fz = estimateFreezingLevelASL(pH.freezing_level_height?.[hIdx], spot.elev, hCorr.adjTemp, pH, hIdx);
            if (fz < frzMin) frzMin = fz;

            if (hr >= 4 && hr <= boardMorningEnd) {
              if (!bestMorningMetrics || mSlot.cloudSeaScore > bestMorningMetrics.cloudSeaScore) {
                bestMorningMetrics = mSlot;
                bestCloudHour = hr;
              }
            }
          }

          const metrics = bestMorningMetrics || { cloudSeaScore: 0 };
          const tMin =
            corrMinHr < 99
              ? parseFloat((corrMinHr + Math.min(0, rawTMinD - rawMinHr)).toFixed(1))
              : parseFloat((rawTMinD + dawnCorr.lapseShift).toFixed(1));
          const tMax =
            corrMaxHr > -99
              ? parseFloat((corrMaxHr + Math.max(0, rawTMaxD - rawMaxHr)).toFixed(1))
              : parseFloat((rawTMaxD + dawnCorr.lapseShift).toFixed(1));
          for (let k = dIdx * 24; k < Math.min(totalH, dIdx * 24 + 48); k++) {
            const pv = Number(pH.precipitation?.[k] ?? 0);
            if (k < dIdx * 24 + 24) sum24 += pv;
            sum48 += pv;
          }
          if (wcMin >= 99) wcMin = tMin;
          if (frzMin >= 9999) frzMin = Math.round(spot.elev + (tMin / 6.5) * 1000);
          const rainMm = parseFloat(Number(pD.precipitation_sum?.[dIdx] ?? 0).toFixed(1));
          const rain24h = parseFloat(Math.max(rainMm, sum24).toFixed(1));
          const rain48h = parseFloat(sum48.toFixed(1));
          const frostRisk = evaluateFrostAndIceRisk({
            spotName: spot.name,
            peakElev: spot.elev,
            temp: dawnCorr.adjTemp,
            tempMin: tMin,
            windChill: wcMin,
            windChillMin: wcMin,
            rh,
            cTot: Math.round(pH.cloud_cover?.[srIdx] ?? cLow),
            wind: Math.round(pH.wind_speed_10m?.[srIdx] ?? 8),
            rainMm: rain24h / 8,
            freezingLevelASL: frzMin
          });
          let boardGustMax = 0;
          let boardPrev24 = 0;
          for (let k = dIdx * 24; k < Math.min(totalH, dIdx * 24 + 24); k++) {
            boardGustMax = Math.max(boardGustMax, Math.round(pH.wind_gusts_10m?.[k] ?? 0));
          }
          if (dIdx > 0) {
            for (let k = (dIdx - 1) * 24; k < dIdx * 24; k++) boardPrev24 += Number(pH.precipitation?.[k] ?? 0);
          }
          const daylightInfo = calcDaylightAndDescent({
            dateStr: pD.time![dIdx],
            lat: spot.lat,
            lon: spot.lon,
            peakElev: spot.elev,
            reliefDrop: Math.max(0, spot.elev - spot.valElev),
            ssHorizonAngle: getStoredHorizonAngle(spot.lat, spot.lon),
            capeMax,
            thunderPeakHour: thunderPeakHr,
            rain24h,
            prev24hRain: parseFloat(boardPrev24.toFixed(1)),
            isFoggedDay: boardFogDayHrs >= 4,
            gustMax: Math.max(boardGustMax, Math.round(pD.wind_speed_10m_max?.[dIdx] ?? 0))
          });

          const rawDailyWmo = Math.round(pD.weather_code?.[dIdx] ?? 1);
          const noonHIdx = Math.min(totalH - 1, dIdx * 24 + 13);
          const noonCorr = applyLapseRateCorrection(
            pH.temperature_2m?.[noonHIdx] ?? tMax,
            pH.dew_point_2m?.[noonHIdx] ?? tMax - 2,
            gridElev,
            spot.elev,
            pH,
            noonHIdx
          );
          const noonAtm = resolveSummitAtmosphere({
            peakElev: spot.elev,
            gridElev,
            rawVisKm: parseFloat(((pH.visibility?.[noonHIdx] ?? 10000) / 1000).toFixed(1)),
            rawWmoCode: rawDailyWmo,
            peakTemp: noonCorr.adjTemp,
            peakDew: noonCorr.adjDew,
            peakRH: Math.round(relHumFromDew(noonCorr.adjTemp, noonCorr.adjDew)),
            cLow: Math.round(pH.cloud_cover_low?.[noonHIdx] ?? 20),
            cMid: Math.round(pH.cloud_cover_mid?.[noonHIdx] ?? 20),
            cHigh: Math.round(pH.cloud_cover_high?.[noonHIdx] ?? 20),
            rainMm: rain24h / 12,
            isNight: false,
            cloudMetrics: bestMorningMetrics
          });

          const boardGustResolved = Math.max(boardGustMax, Math.round(pD.wind_speed_10m_max?.[dIdx] ?? 0));
          const boardWindResolved = Math.max(boardWindMax, Math.round(pD.wind_speed_10m_max?.[dIdx] ?? 10));
          const boardPre = {
            dateStr: pD.time![dIdx],
            wmo: noonAtm.wmo,
            wmoCode: noonAtm.wmoCode,
            tMax,
            tMin,
            tempMax: tMax,
            tempMin: tMin,
            windChillMin: wcMin,
            freezingLevelMin: frzMin,
            frostRisk,
            capeMax,
            thunderPeakHour: thunderPeakHr,
            rain24h,
            rain48h,
            prev24hRain: parseFloat(boardPrev24.toFixed(1)),
            maxHourlyRainMm: parseFloat(boardMaxHrRain.toFixed(1)),
            fogHoursCount: boardFogDayHrs,
            visMin: parseFloat(boardVisMin.toFixed(1)),
            gustMax: boardGustResolved,
            windMax: boardWindResolved,
            isRain48Partial: totalH - dIdx * 24 < 48,
            dawnHour: srHrBoard,
            daylightInfo,
            dawnTemp: dawnCorr.adjTemp,
            rh,
            cLow: vCLow,
            cTot: Math.round(pH.cloud_cover?.[srIdx] ?? cLow),
            rainProb: Math.round(pD.precipitation_probability_max?.[dIdx] ?? 0),
            rainMm,
            hasCloudSea: metrics.cloudSeaScore >= 65,
            cloudSeaScore: metrics.cloudSeaScore,
            bestCloudHour
          };
          return {
            ...boardPre,
            trekSafety: evaluateDailyTrekSafety(boardPre, spot)
          };
        });

        return { spot: publicSpots[idx], days };
      });

      setServerCache(BOARD_CACHE_KEY, items);
      return { items, fromCache: false };
    } finally {
      inFlightBoardPromise = null;
    }
  })();

  return inFlightBoardPromise;
}
