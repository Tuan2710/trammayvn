import * as SunCalc from 'suncalc';
import type { CelestialHourPoint, HourlyForecastSlot, MilkyWayWindowResult } from '../types.ts';
import { clamp01, degToCompassVN } from './cloudSeaPhysics.ts';

export function getMorningEndHr(srHour?: number | null): number {
  return Math.min(10, (srHour ?? 6) + 2);
}

export function sunriseHourVN(dateObj: Date, lat: number, lon: number): number {
  const t = SunCalc.getTimes(dateObj, lat, lon).sunrise;
  if (!t || isNaN(t.getTime())) return 6;
  const vn = new Date(t.getTime() + 7 * 3600 * 1000);
  return Math.min(23, vn.getUTCHours() + (vn.getUTCMinutes() >= 30 ? 1 : 0));
}

export function getGalacticCenterAltAz(dateObj: Date, latDeg: number, lonDeg: number) {
  const RA_HOURS = 17 + 45 / 60 + 40.04 / 3600;
  const DEC_DEG = -(29 + 0 / 60 + 28.1 / 3600);

  const JD = dateObj.getTime() / 86400000 + 2440587.5;
  const D = JD - 2451545.0;

  let GMST = 18.697374558 + 24.06570982441908 * D;
  GMST = ((GMST % 24) + 24) % 24;

  let LST = GMST + lonDeg / 15.0;
  LST = ((LST % 24) + 24) % 24;

  const HA_hours = LST - RA_HOURS;
  const HA_rad = ((HA_hours * 15.0) * Math.PI) / 180.0;
  const dec_rad = (DEC_DEG * Math.PI) / 180.0;
  const lat_rad = (latDeg * Math.PI) / 180.0;

  const sinAlt = Math.sin(dec_rad) * Math.sin(lat_rad) + Math.cos(dec_rad) * Math.cos(lat_rad) * Math.cos(HA_rad);
  const altRad = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  const altDeg = (altRad * 180.0) / Math.PI;

  const azY = -Math.sin(HA_rad) * Math.cos(dec_rad);
  const azX = Math.cos(lat_rad) * Math.sin(dec_rad) - Math.sin(lat_rad) * Math.cos(dec_rad) * Math.cos(HA_rad);
  const azDeg = ((Math.atan2(azY, azX) * 180.0) / Math.PI + 360.0) % 360.0;

  return {
    altDeg: parseFloat(altDeg.toFixed(1)),
    azDeg: Math.round(azDeg),
    azCompass: degToCompassVN(azDeg)
  };
}

export function calcNightStargazingMetrics(
  raw: { dateStr: string; hourly24?: HourlyForecastSlot[]; nightCloud?: number },
  nextDayHourly24: HourlyForecastSlot[] | null,
  bortleVal = 3.5,
  lat = 21.3,
  lon = 104.4
) {
  const dateBase = new Date(`${raw.dateStr}T00:00:00+07:00`);
  const moonIllum = SunCalc.getMoonIllumination(new Date(`${raw.dateStr}T23:00:00+07:00`));
  const moonFrac = Math.max(0, Math.min(1, moonIllum.fraction ?? 0));

  const nightOffsets = [20, 21, 22, 23, 24, 25, 26, 27, 28];
  const slotScores: Array<{
    hr: number;
    dayOffset: number;
    hrLabel: string;
    score: number;
    effCloud: number;
    moonAltDeg: number;
    fogRisk: number;
  }> = [];

  for (const off of nightOffsets) {
    const dayOffset = Math.floor(off / 24);
    const hrOfDay = off % 24;
    const tObj = new Date(dateBase.getTime() + off * 3600 * 1000);

    const sunAltDeg = (SunCalc.getPosition(tObj, lat, lon).altitude * 180) / Math.PI;
    if (sunAltDeg > -12) continue;

    let hSlot: HourlyForecastSlot | null = null;
    if (dayOffset === 0 && Array.isArray(raw.hourly24)) {
      hSlot = raw.hourly24[hrOfDay] || null;
    } else if (dayOffset === 1 && Array.isArray(nextDayHourly24)) {
      hSlot = nextDayHourly24[hrOfDay] || null;
    }

    const cTot = hSlot ? hSlot.cTot : (raw.nightCloud ?? 50);
    const cLow = hSlot ? hSlot.cLow : Math.round(cTot * 0.4);
    const cMid = hSlot ? hSlot.cMid : Math.round(cTot * 0.4);
    const cHigh = hSlot ? hSlot.cHigh : Math.round(cTot * 0.4);
    const fogRisk = hSlot ? (hSlot.fogRisk ?? 0) : 0;
    const visKm = hSlot ? (hSlot.visKm ?? 10) : 10;
    const rh = hSlot ? (hSlot.rh ?? 80) : 80;
    const rainMm = hSlot ? (hSlot.rainMm ?? 0) : 0;

    const effCloud = Math.min(100, Math.max(cTot * 0.85, cLow * 1.0 + cMid * 0.85 + cHigh * 0.35));
    const skyOpenFactor = Math.pow(clamp01(1 - effCloud / 100), 1.35);

    const clearSkyPts = effCloud >= 90 ? 0 : 50 * skyOpenFactor;
    const bortlePts = 25 * clamp01((9.0 - Number(bortleVal || 4)) / 8.0) * (0.15 + 0.85 * skyOpenFactor);

    const moonPos = SunCalc.getMoonPosition(tObj, lat, lon);
    const moonAltDeg = (moonPos.altitude * 180) / Math.PI;
    let moonGlare = 0;
    if (moonAltDeg > 0) {
      const altFactor = clamp01(moonAltDeg / 25);
      const cloudShield = 1 - 0.65 * clamp01(effCloud / 100);
      moonGlare = moonFrac * altFactor * cloudShield;
    }
    const moonPts = 15 * (1 - moonGlare) * skyOpenFactor;

    const fogPen = clamp01(fogRisk / 80) * 6;
    const visPen = visKm < 5 ? clamp01((5 - visKm) / 4) * 3 : 0;
    const humPen = rh >= 94 ? ((rh - 93) / 7) * 2 : 0;
    const clarityPts = Math.max(0, 10 - (fogPen + visPen + humPen)) * skyOpenFactor;

    const rainNightPen = rainMm >= 0.3 ? 35 : rainMm > 0 ? 15 : 0;
    const total = rainMm >= 0.8 ? 2 : Math.round(Math.max(2, clearSkyPts + bortlePts + moonPts + clarityPts - rainNightPen));
    slotScores.push({
      hr: hrOfDay,
      dayOffset,
      hrLabel: `${String(hrOfDay).padStart(2, '0')}:00`,
      score: Math.min(99, Math.max(2, total)),
      effCloud: Math.round(effCloud),
      moonAltDeg: parseFloat(moonAltDeg.toFixed(1)),
      fogRisk
    });
  }

  if (!slotScores.length) {
    return {
      stargazingScore: 15,
      bestHour: 23,
      bestHourLabel: '23:00',
      bestAstroIsNextDay: false,
      bestEveningHour: 23,
      avgNightCloud: raw.nightCloud ?? 50,
      ratingLabel: 'Chưa đủ dữ liệu đêm',
      moonPct: Math.round(moonFrac * 100)
    };
  }

  const sorted = [...slotScores].sort((a, b) => b.score - a.score);
  const eveningSlots = slotScores.filter(s => s.dayOffset === 0).sort((a, b) => b.score - a.score);
  const topSlice = sorted.slice(0, Math.min(3, sorted.length));
  const stargazingScore = Math.round(topSlice.reduce((s, x) => s + x.score, 0) / topSlice.length);
  const avgNightCloud = Math.round(slotScores.reduce((s, x) => s + x.effCloud, 0) / slotScores.length);

  let ratingLabel = 'Kém (nhiều mây / sương)';
  if (stargazingScore >= 75) ratingLabel = 'Rất đẹp (trời quang, ít nhiễu)';
  else if (stargazingScore >= 55) ratingLabel = 'Khá tốt (ngắm sao rõ)';
  else if (stargazingScore >= 35) ratingLabel = 'Trung bình (có mây/trăng xen kẽ)';

  return {
    stargazingScore,
    bestHour: sorted[0].hr,
    bestHourLabel: sorted[0].hrLabel,
    bestAstroIsNextDay: sorted[0].dayOffset === 1,
    bestEveningHour: eveningSlots[0]?.hr ?? 23,
    avgNightCloud,
    ratingLabel,
    moonPct: Math.round(moonFrac * 100)
  };
}

export function getBestMilkyWayWindow(
  dateStr: string,
  lat: number,
  lon: number,
  raw: { hourly24?: HourlyForecastSlot[]; nightCloud?: number } | null = null,
  nextDayHourly24: HourlyForecastSlot[] | null = null,
  bortleVal = 3.5
): MilkyWayWindowResult {
  const base = new Date(`${dateStr}T18:00:00+07:00`);
  const bestHrs: string[] = [];
  let maxAlt = -90;
  let bestTime = '';
  let bestDir = '';
  const mwSlotScores: number[] = [];

  for (let offset = 0; offset <= 11; offset++) {
    const t = new Date(base.getTime() + offset * 3600 * 1000);
    const sunAlt = (SunCalc.getPosition(t, lat, lon).altitude * 180) / Math.PI;
    const gc = getGalacticCenterAltAz(t, lat, lon);

    if (sunAlt <= -12 && gc.altDeg >= 12) {
      const vnDate = new Date(t.getTime() + 7 * 3600 * 1000);
      const hrOfDay = vnDate.getUTCHours();
      const dayOffset = offset >= 6 ? 1 : 0;
      const hrStr = `${String(hrOfDay).padStart(2, '0')}:00`;
      bestHrs.push(hrStr);
      if (gc.altDeg > maxAlt) {
        maxAlt = gc.altDeg;
        bestTime = hrStr;
        bestDir = `${gc.azCompass} (${gc.azDeg}°)`;
      }

      let hSlot: HourlyForecastSlot | null = null;
      if (dayOffset === 0 && Array.isArray(raw?.hourly24)) hSlot = raw.hourly24[hrOfDay] || null;
      else if (dayOffset === 1 && Array.isArray(nextDayHourly24)) hSlot = nextDayHourly24[hrOfDay] || null;

      const cTot = hSlot ? hSlot.cTot : (raw?.nightCloud ?? 45);
      const cLow = hSlot ? hSlot.cLow : Math.round(cTot * 0.4);
      const cMid = hSlot ? hSlot.cMid : Math.round(cTot * 0.4);
      const cHigh = hSlot ? hSlot.cHigh : Math.round(cTot * 0.4);
      const fogRisk = hSlot ? (hSlot.fogRisk ?? 0) : 0;
      const visKm = hSlot ? (hSlot.visKm ?? 10) : 10;
      const rainMm = hSlot ? (hSlot.rainMm ?? 0) : 0;

      const effCloud = Math.min(100, Math.max(cTot * 0.85, cLow * 1.0 + cMid * 0.85 + cHigh * 0.35));
      const mwSkyOpen = Math.pow(clamp01(1 - effCloud / 100), 1.35);

      const clearPts = effCloud >= 90 ? 0 : 45 * mwSkyOpen;
      const bortlePts = 22 * clamp01((8.5 - Number(bortleVal || 4)) / 7.5) * (0.15 + 0.85 * mwSkyOpen);
      const altPts = 15 * clamp01((gc.altDeg - 10) / 28) * mwSkyOpen;

      const moonIllum = SunCalc.getMoonIllumination(t);
      const moonFrac = clamp01(moonIllum.fraction ?? 0);
      const moonAltDeg = (SunCalc.getMoonPosition(t, lat, lon).altitude * 180) / Math.PI;
      let moonGlare = 0;
      if (moonAltDeg > 0) {
        moonGlare = moonFrac * clamp01(moonAltDeg / 22) * (1 - 0.6 * clamp01(effCloud / 100));
      }
      const moonPts = 18 * (1 - moonGlare) * mwSkyOpen;
      const fogPen = (clamp01(fogRisk / 75) * 8 + (visKm < 5 ? clamp01((5 - visKm) / 4) * 4 : 0)) * mwSkyOpen;
      const rainMwPen = rainMm >= 0.3 ? 35 : rainMm > 0 ? 15 : 0;

      const slotMwScore =
        rainMm >= 0.8 ? 2 : Math.min(99, Math.max(2, Math.round(clearPts + bortlePts + altPts + moonPts - fogPen - rainMwPen)));
      mwSlotScores.push(slotMwScore);
    }
  }
  if (bestHrs.length === 0) {
    return {
      visible: false,
      maxAlt: 0,
      mwPhotoScore: 0,
      mwRatingLabel: 'Khuất chân trời',
      summary:
        'Tâm Ngân Hà nằm thấp dưới chân trời trong khung giờ tối mùa này (Mùa lõi Ngân Hà đẹp nhất từ tháng 2 đến tháng 10).'
    };
  }

  const sortedMw = [...mwSlotScores].sort((a, b) => b - a);
  const topMw = sortedMw.slice(0, Math.min(3, sortedMw.length));
  const mwPhotoScore = topMw.length ? Math.round(topMw.reduce((s, v) => s + v, 0) / topMw.length) : 0;
  let mwRatingLabel = 'Khó chụp (mây/trăng dày)';
  if (mwPhotoScore >= 75) mwRatingLabel = 'Rất lý tưởng săn lõi';
  else if (mwPhotoScore >= 55) mwRatingLabel = 'Khá tốt để phơi sáng';
  else if (mwPhotoScore >= 35) mwRatingLabel = 'Trung bình (canh khoảng quang)';

  return {
    visible: true,
    maxAlt,
    mwPhotoScore,
    mwRatingLabel,
    summary: `Lõi Ngân Hà mọc rõ từ <strong>${bestHrs[0]}</strong> đến <strong>${bestHrs[bestHrs.length - 1]}</strong> • Đạt đỉnh cao nhất <strong>${maxAlt}°</strong> lúc <strong>${bestTime}</strong> tại hướng <strong>${bestDir}</strong> (Khả năng chụp lõi: <strong>${mwPhotoScore}%</strong> – ${mwRatingLabel}).`
  };
}

export function buildCelestial24(dateStr: string, lat: number, lon: number): CelestialHourPoint[] {
  const dateBase = new Date(`${dateStr}T00:00:00+07:00`);
  const list: CelestialHourPoint[] = [];
  for (let hr = 0; hr <= 23; hr++) {
    const tObj = new Date(dateBase.getTime() + hr * 3600 * 1000);
    const sunAltDeg = (SunCalc.getPosition(tObj, lat, lon).altitude * 180) / Math.PI;
    const moonAltDeg = (SunCalc.getMoonPosition(tObj, lat, lon).altitude * 180) / Math.PI;
    const moonPct = Math.round((SunCalc.getMoonIllumination(tObj).fraction ?? 0) * 100);
    const gcPos = getGalacticCenterAltAz(tObj, lat, lon);
    list.push({
      hr,
      sunAltDeg: parseFloat(sunAltDeg.toFixed(1)),
      moonAltDeg: parseFloat(moonAltDeg.toFixed(1)),
      moonPct,
      gcAltDeg: gcPos.altDeg,
      gcAzDeg: gcPos.azDeg,
      gcAzCompass: gcPos.azCompass
    });
  }
  return list;
}
