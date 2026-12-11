import * as SunCalc from 'suncalc';
import { FROST_SIGNATURE_PEAKS } from '../data/spots.ts';
import type {
  DailyTrekSafetyResult,
  DaylightInfoResult,
  FrostRiskResult,
  HourlyForecastSlot,
  HourlyTrekSafetyResult,
  ThunderRiskResult,
  TopoType
} from '../types.ts';
import { inferTopoType } from '../utils/geoAndHttp.ts';
import {
  PLEVELS,
  calcOrographicWindAlignment,
  clamp01,
  type HourlyNumericMap
} from './cloudSeaPhysics.ts';

export function getSignatureFrostProfile(spotName?: string): { title: string; note: string } | null {
  if (!spotName) return null;
  const hit = FROST_SIGNATURE_PEAKS.find(p => p.pattern.test(spotName));
  return hit ? { title: hit.title, note: hit.note } : null;
}

export function getRidgeExposureFactor({
  topoType = 'valley_basin',
  peakElev = 1500,
  reliefDrop = 500,
  oroAlign = 0
}: {
  topoType?: TopoType;
  peakElev?: number;
  reliefDrop?: number;
  oroAlign?: number;
} = {}): number {
  let base = 0.96;
  if (topoType === 'high_ridge' || peakElev >= 2200) base = 1.24;
  else if (topoType === 'saddle_ridge') base = 1.22;
  else if (topoType === 'isolated_peak') base = 1.14;

  const elevBoost = peakElev >= 2800 ? 0.08 : peakElev >= 2000 ? 0.04 : 0;
  const reliefBoost = reliefDrop >= 1200 ? 0.04 : 0;
  const windBoost = oroAlign >= 0.35 ? 0.08 : topoType === 'saddle_ridge' && Math.abs(oroAlign) <= 0.45 ? 0.05 : 0;
  return parseFloat(Math.min(1.42, Math.max(0.9, base + elevBoost + reliefBoost + windBoost)).toFixed(2));
}

export function calcWindChillAndApparent(
  tempC: number,
  windKmh: number,
  rhPct = 80,
  rainMm = 0,
  isFogged = false,
  uvIndex = 0
) {
  const T = Number(tempC ?? 15);
  const V = Math.max(0, Number(windKmh ?? 0));
  const RH = Math.max(0, Math.min(100, Number(rhPct ?? 80)));
  const UV = Math.max(0, Number(uvIndex ?? 0));

  let baseFeels = T;
  let isWindChill = false;
  let isHeatStress = false;

  if (T <= 10.0 && V > 4.8) {
    const vPow = Math.pow(V, 0.16);
    baseFeels = 13.12 + 0.6215 * T - 11.37 * vPow + 0.3965 * T * vPow;
    isWindChill = true;
  } else if (T <= 10.0) {
    baseFeels = T;
    isWindChill = true;
  } else {
    const e = (RH / 100) * 6.105 * Math.exp((17.27 * T) / (237.7 + T));
    const vMs = V / 3.6;
    baseFeels = T + 0.33 * e - 0.7 * vMs - 4.0;
    if (T >= 26.0 && UV > 2) {
      baseFeels += Math.min(3.5, UV * 0.32);
    }
    if (baseFeels >= 29.0) isHeatStress = true;
  }

  let wetColdPenalty = 0;
  if (T <= 15.0) {
    const isWet = rainMm >= 0.2 || isFogged || RH >= 94;
    if (isWet) {
      const windFactor = Math.min(2.2, 0.6 + V / 18);
      const rainBoost = rainMm >= 1.5 ? 1.5 : rainMm >= 0.2 ? 1.1 : 0.75;
      wetColdPenalty = parseFloat((1.6 * windFactor * rainBoost).toFixed(1));
    }
  }

  const effectiveFeels = parseFloat((baseFeels - wetColdPenalty).toFixed(1));
  return {
    feelsLike: effectiveFeels,
    dryFeelsLike: parseFloat(baseFeels.toFixed(1)),
    wetColdPenalty,
    isWindChill,
    isHeatStress,
    chillDrop: parseFloat((effectiveFeels - T).toFixed(1))
  };
}

export function estimateFreezingLevelASL(
  apiFreezingM: number | null | undefined,
  peakElev: number,
  peakTemp: number,
  profileHourly?: HourlyNumericMap | null,
  idx?: number | null
): number {
  if (profileHourly && idx !== null && idx !== undefined) {
    const pts: Array<{ h: number; t: number }> = [];
    PLEVELS.forEach(p => {
      const gh = profileHourly[`geopotential_height_${p}hPa`]?.[idx];
      const t = profileHourly[`temperature_${p}hPa`]?.[idx];
      if (gh != null && t != null) pts.push({ h: gh, t });
    });
    pts.sort((a, b) => a.h - b.h);
    const crossings: number[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      if ((pts[i].t >= 0 && pts[i + 1].t <= 0) || (pts[i].t <= 0 && pts[i + 1].t >= 0)) {
        const dt = pts[i].t - pts[i + 1].t;
        const frac = Math.abs(dt) < 0.05 ? 0.5 : pts[i].t / dt;
        crossings.push(Math.round(pts[i].h + frac * (pts[i + 1].h - pts[i].h)));
      }
    }
    if (crossings.length > 0) {
      return crossings.reduce((best, h) => (Math.abs(h - peakElev) < Math.abs(best - peakElev) ? h : best), crossings[0]);
    }
  }
  if (apiFreezingM !== null && apiFreezingM !== undefined && !isNaN(apiFreezingM)) {
    const rawFrz = Math.round(Number(apiFreezingM));
    if (peakTemp <= 0 && rawFrz > peakElev + 120) {
      return Math.round(peakElev + (peakTemp / 6.5) * 1000);
    }
    return rawFrz;
  }
  return Math.round(peakElev + (peakTemp / 6.5) * 1000);
}

export function evaluateFrostAndIceRisk({
  spotName,
  peakElev,
  temp,
  tempMin,
  windChill,
  windChillMin,
  rh,
  cTot: _cTot,
  wind,
  rainMm = 0,
  freezingLevelASL
}: {
  spotName: string;
  peakElev: number;
  temp: number;
  tempMin: number;
  windChill: number;
  windChillMin: number;
  rh: number;
  cTot?: number;
  wind: number;
  rainMm?: number;
  freezingLevelASL: number;
}): FrostRiskResult {
  const sigProfile = getSignatureFrostProfile(spotName);
  const effTemp = Math.min(Number(temp ?? 15), Number(tempMin ?? 15));
  const effWC = Math.min(Number(windChill ?? 15), Number(windChillMin ?? 15));
  const inFreezeZone = freezingLevelASL <= peakElev;
  const isWetCold = effTemp <= 11 && (rainMm >= 0.3 || rh >= 93) && wind >= 14;

  if (effTemp <= 0 || inFreezeZone) {
    const isRime = (rh ?? 85) >= 85;
    return {
      level: 'ICE_FREEZE',
      shortBadge: isRime ? '❄️ Băng giá ≤ 0°C' : '🧊 Sương muối ≤ 0°C',
      headline: isRime
        ? `CẢNH BÁO BĂNG GIÁ & ĐÓNG BĂNG (${effTemp}°C)`
        : `CẢNH BÁO SƯƠNG MUỐI & RÉT ĐÓNG BĂNG (${effTemp}°C)`,
      detail: isRime
        ? `Nhiệt độ đỉnh hạ tới ${effTemp}°C (cảm giác lạnh ${effWC}°C) kèm ẩm cao ${rh}%, mực 0°C ở ${freezingLevelASL}m. Nguy cơ đóng băng cành cây, băng trơn trên bậc đá/sống núi.`
        : `Nhiệt độ đỉnh hạ tới ${effTemp}°C (cảm giác lạnh ${effWC}°C), trời quang ban đêm gây bức xạ lạnh mạnh, xuất hiện sương muối trắng và đóng băng vũng nước.`,
      sigProfile,
      badgeClass: 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/50'
    };
  }
  if (effTemp <= 2.5 || effWC <= -1.0) {
    return {
      level: 'FROST_WATCH',
      shortBadge: '🧊 Sương muối & Hạ thân nhiệt',
      headline: `CẢNH BÁO SƯƠNG MUỐI & HẠ THÂN NHIỆT (Đỉnh ${effTemp}°C • Cảm giác ${effWC}°C)`,
      detail: `Nhiệt độ không khí ${effTemp}°C nhưng mặt đá/cỏ ban đêm dễ hạ ≤ 0°C gây sương muối; gió ẩm kéo cảm giác lạnh xuống ${effWC}°C — nguy cơ hạ thân nhiệt cao nếu dừng nghỉ lâu.`,
      sigProfile,
      badgeClass: 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
    };
  }
  if (isWetCold || effTemp <= 6.5 || effWC <= 3.5) {
    return {
      level: 'COLD_ADVISORY',
      shortBadge: isWetCold ? '🌧️ Rét ẩm hạ thân nhiệt' : '🥶 Rét đậm núi cao',
      headline: isWetCold
        ? `CẢNH BÁO RÉT ẨM HẠ THÂN NHIỆT (Đỉnh ${effTemp}°C • Cảm giác ${effWC}°C)`
        : `RÉT ĐẬM VÙNG CAO (Đỉnh ${effTemp}°C • Cảm giác ${effWC}°C)`,
      detail: isWetCold
        ? `Mưa/sương mù ẩm ướt kết hợp gió ${wind} km/h làm cơ thể mất nhiệt nhanh gấp 3–4 lần (cảm giác thực tế ${effWC}°C). Bắt buộc mặc áo khoác chống nước/chắn gió (hardshell) và giữ khô lớp trong.`
        : `Chưa tới ngưỡng đóng băng (mực 0°C ở ${freezingLevelASL}m) nhưng gió đỉnh núi khiến cảm giác lạnh thực tế chỉ còn ${effWC}°C. Cần áo giữ nhiệt chống gió.`,
      sigProfile,
      badgeClass: 'bg-indigo-500/20 text-indigo-200 border border-indigo-400/40'
    };
  }
  return {
    level: 'NONE',
    shortBadge: '',
    headline: `Nhiệt độ an toàn (Thấp nhất ${effTemp}°C • Cảm giác lạnh ${effWC}°C)`,
    detail: `Không có nguy cơ băng giá hay hạ thân nhiệt (mực đóng băng 0°C ở độ cao ${freezingLevelASL}m, cao hơn đỉnh ${Math.max(0, freezingLevelASL - peakElev)}m).`,
    sigProfile,
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
  };
}

export function evaluateThunderRisk(
  capeVal: number,
  wmoCode = 0,
  options: { capeJump3h?: number; rh850?: number; peakElev?: number; wind?: number; hr?: number } = {}
): ThunderRiskResult {
  const cape = Math.round(Number(capeVal ?? 0));
  const wmo = Number(wmoCode ?? 0);
  const { capeJump3h = 0, rh850 = 75, peakElev = 1500, wind = 10, hr = 14 } = options;

  const isAfternoon = hr >= 11 && hr <= 18;
  const oroTriggerBonus = peakElev >= 1400 && isAfternoon && wind >= 10 && rh850 >= 78 ? 180 : 0;
  const rapidGrowthBonus = capeJump3h >= 350 ? 220 : capeJump3h >= 180 ? 100 : 0;
  const dryMidPenalty = rh850 < 45 ? -200 : 0;

  const effectiveCape = Math.max(0, cape + oroTriggerBonus + rapidGrowthBonus + dryMidPenalty);

  if (wmo >= 95 || effectiveCape >= 1450) {
    return {
      level: 'EXTREME',
      cape,
      effectiveCape,
      label: 'Nguy hiểm Sét & Dông mạnh',
      shortLabel: `⚡ Dông mạnh (${cape} J/kg)`,
      advice: 'Năng lượng đối lưu cực lớn — nguy cơ sét đánh trực tiếp trên đỉnh trọc và sống núi. Tuyệt đối rời đỉnh trước trưa.',
      badgeClass: 'bg-rose-500/25 text-rose-200 border border-rose-500/50',
      textColor: 'text-rose-400'
    };
  }
  if (effectiveCape >= 520 || (wmo >= 80 && cape >= 280)) {
    return {
      level: 'HIGH',
      cape,
      effectiveCape,
      label: 'Nguy cơ Dông & Sét cao',
      shortLabel: `⚡ Nguy cơ sét (${cape} J/kg)`,
      advice: `Mây đối lưu bùng phát nhanh${capeJump3h >= 180 ? ` (+${capeJump3h} J/kg/3h)` : ''} kết hợp nâng địa hình, dễ kèm mưa dông và sấm sét trên sống núi. Cần hạ độ cao sớm.`,
      badgeClass: 'bg-amber-500/25 text-amber-200 border border-amber-500/50',
      textColor: 'text-amber-300'
    };
  }
  if (effectiveCape >= 180) {
    return {
      level: 'MODERATE',
      cape,
      effectiveCape,
      label: 'Đối lưu trung bình (theo dõi chiều)',
      shortLabel: `🌩️ CAPE ${cape} J/kg`,
      advice: 'Có thể xuất hiện mây vũ tích cục bộ chiều muộn; theo dõi mây đen phát triển nhanh từ phía thung lũng.',
      badgeClass: 'bg-yellow-500/15 text-yellow-200 border border-yellow-500/35',
      textColor: 'text-yellow-300'
    };
  }
  return {
    level: 'LOW',
    cape,
    effectiveCape,
    label: 'Ít nguy cơ dông sét',
    shortLabel: `✅ CAPE ${cape} J/kg`,
    advice: 'Khí quyển ổn định, năng lượng đối lưu thấp, hầu như không có nguy cơ sét đánh.',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30',
    textColor: 'text-emerald-400'
  };
}

export function calcDaylightAndDescent({
  dateStr,
  lat,
  lon,
  peakElev,
  reliefDrop,
  ssHorizonAngle = 0,
  capeMax = 0,
  thunderPeakHour = 15,
  rain24h = 0,
  prev24hRain = 0,
  gustMax = 20,
  isFoggedDay = false
}: {
  dateStr: string;
  lat: number;
  lon: number;
  peakElev: number;
  reliefDrop: number;
  ssHorizonAngle?: number;
  capeMax?: number;
  thunderPeakHour?: number;
  rain24h?: number;
  prev24hRain?: number;
  gustMax?: number;
  isFoggedDay?: boolean;
}): DaylightInfoResult {
  const refDate = new Date(`${dateStr}T12:00:00+07:00`);
  const times = SunCalc.getTimes(refDate, lat, lon);

  const fmtHHMM = (d: Date | undefined) => {
    if (!d || isNaN(d.getTime())) return '--:--';
    const vnMs = d.getTime() + 7 * 3600 * 1000;
    const vnD = new Date(vnMs);
    return `${String(vnD.getUTCHours()).padStart(2, '0')}:${String(vnD.getUTCMinutes()).padStart(2, '0')}`;
  };

  const srDate = times.sunrise || new Date(`${dateStr}T06:10:00+07:00`);
  const ssDate = times.sunset || new Date(`${dateStr}T17:25:00+07:00`);
  const duskDate = times.dusk || new Date(ssDate.getTime() + 24 * 60000);

  const daylightMins = Math.max(60, Math.round((ssDate.getTime() - srDate.getTime()) / 60000));
  const dlHrs = Math.floor(daylightMins / 60);
  const dlMins = daylightMins % 60;

  const terrainLossMins = ssHorizonAngle > 2.5 ? Math.min(45, Math.round((ssHorizonAngle - 2.0) * 4)) : 0;
  const effectiveSunsetDate = new Date(ssDate.getTime() - terrainLossMins * 60000);

  let baseDescentMins = 90;
  let descentTierLabel = 'Núi thấp / Đồi (cơ sở 1h30 hạ sơn)';
  if (peakElev >= 2500 || reliefDrop >= 1400) {
    baseDescentMins = 180;
    descentTierLabel = 'Đỉnh cao >2.500m (cơ sở 3h00 hạ sơn)';
  } else if (peakElev >= 1500 || reliefDrop >= 800) {
    baseDescentMins = 120;
    descentTierLabel = 'Núi trung bình 1.500–2.500m (cơ sở 2h00 hạ sơn)';
  }

  let slowDownMins = 0;
  const slowReasons: string[] = [];
  if (rain24h >= 20 || rain24h + prev24hRain >= 35) {
    slowDownMins += 30;
    slowReasons.push('đường lầy trơn (+30p)');
  } else if (rain24h >= 8 || prev24hRain >= 15) {
    slowDownMins += 15;
    slowReasons.push('đá rêu ẩm (+15p)');
  }
  if (gustMax >= 45) {
    slowDownMins += 20;
    slowReasons.push(`gió giật ${gustMax}km/h (+20p)`);
  }
  if (isFoggedDay) {
    slowDownMins += 15;
    slowReasons.push('mù tầm nhìn thấp (+15p)');
  }

  const totalDescentMins = baseDescentMins + slowDownMins;
  let safeDescentDate = new Date(effectiveSunsetDate.getTime() - totalDescentMins * 60000);
  let adjustmentNote = `Rời đỉnh trước ${fmtHHMM(safeDescentDate)} để xuống chân núi trước lúc tắt nắng (${fmtHHMM(effectiveSunsetDate)})${slowReasons.length ? ` [đã cộng dự phòng: ${slowReasons.join(', ')}]` : ''}.`;

  if (capeMax >= 500 && thunderPeakHour >= 11 && thunderPeakHour <= 17) {
    const stormCutoffDate = new Date(`${dateStr}T${String(Math.max(10, thunderPeakHour - 1)).padStart(2, '0')}:00:00+07:00`);
    if (stormCutoffDate.getTime() < safeDescentDate.getTime()) {
      safeDescentDate = stormCutoffDate;
      adjustmentNote = `⚠️ Đẩy sớm do nguy cơ dông/sét chiều lúc ${String(thunderPeakHour).padStart(2, '0')}:00 (CAPE ${capeMax} J/kg) — nên rời sống núi trước ${fmtHHMM(safeDescentDate)}.`;
    }
  }

  const forestDarkDate = new Date(effectiveSunsetDate.getTime() - 25 * 60000);

  return {
    srStr: fmtHHMM(srDate),
    ssStr: fmtHHMM(ssDate),
    effectiveSsStr: fmtHHMM(effectiveSunsetDate),
    forestDarkStr: fmtHHMM(forestDarkDate),
    civilDuskStr: fmtHHMM(duskDate),
    daylightMins,
    daylightShort: `${dlHrs}h${String(dlMins).padStart(2, '0')}p`,
    daylightLong: `${dlHrs} giờ ${dlMins} phút`,
    terrainLossMins,
    descentMins: totalDescentMins,
    descentTierLabel,
    safeDescentStr: fmtHHMM(safeDescentDate),
    adjustmentNote
  };
}

export function evaluateHourlyTrekSafety(
  slot: Omit<HourlyForecastSlot, 'trekSafety'>,
  ctx: { peakElev?: number; reliefDrop?: number; topoType?: TopoType | null; windAspect?: number | null } = {}
): HourlyTrekSafetyResult {
  const peakElev = Number(ctx.peakElev ?? 1500);
  const reliefDrop = Number(ctx.reliefDrop ?? 500);
  const topoType = ctx.topoType ?? inferTopoType(peakElev, reliefDrop);
  const windAspect = ctx.windAspect ?? null;
  const oroAlign = calcOrographicWindAlignment(slot.windDirDeg, windAspect);
  const exposure = getRidgeExposureFactor({ topoType, peakElev, reliefDrop, oroAlign });

  const temp = Number(slot.temp ?? 16);
  const wc = Number(slot.windChill ?? temp);
  const wcGust = Number(slot.windChillGust ?? wc);
  const wind = Number(slot.wind ?? 10);
  const gust = Number(slot.gust ?? wind * 1.35);
  const rainMm = Number(slot.rainMm ?? 0);
  const rainNext24 = Number(slot.rainNext24 ?? rainMm);
  const rainNext48 = Number(slot.rainNext48 ?? rainNext24);
  const prevRainMm = Number(slot.prevRainMm ?? 0);
  const visKm = Number(slot.visKm ?? 12);
  const fogRisk = Number(slot.fogRisk ?? 0);
  const isFogged = Boolean(slot.cloudMetrics?.isPeakFoggedIn || visKm <= 1.6);
  const wmoCode = Number(slot.wmoCode ?? 0);
  const cape = Number(slot.cape ?? 0);
  const effCape = Number(slot.thunderRisk?.effectiveCape ?? cape);
  const frzElev = Number(slot.freezingLevelASL ?? peakElev + 1200);
  const uv = Number(slot.uv ?? 0);
  const isNight = Boolean(slot.isNight);

  let coldRisk = 0;
  if (temp <= 14 || wc <= 12) {
    const wcEffective = Math.min(wc, wcGust + 1.2);
    coldRisk = clamp01((12 - wcEffective) / 15) * 72;
    if (temp <= 0 || frzElev <= peakElev) {
      coldRisk = Math.max(coldRisk, 82 + clamp01((0 - temp) / 5) * 18);
    } else if (temp <= 2.5) {
      coldRisk = Math.max(coldRisk, 64);
    }
    if ((rainMm >= 0.25 || isFogged) && temp <= 11 && wind >= 12) {
      coldRisk += 14;
    }
  }
  let heatRisk = 0;
  let thermalMode = 'COMFORT';
  if (temp >= 25 || wc >= 27) {
    const apparentHeat = Math.max(temp, wc);
    const openSunMult = topoType === 'saddle_ridge' || peakElev < 1400 ? 1.12 : 1.0;
    heatRisk = (clamp01((apparentHeat - 26) / 12) * 74 + clamp01((uv - 6) / 6) * 18) * openSunMult;
  }
  const thermalRisk = Math.round(Math.min(100, Math.max(coldRisk, heatRisk)));
  if (temp <= 0 || frzElev <= peakElev) thermalMode = 'ICE';
  else if (coldRisk >= 52) thermalMode = 'HYPOTHERMIA';
  else if (coldRisk >= 25) thermalMode = 'COLD';
  else if (heatRisk >= 30) thermalMode = 'HEAT';

  const ridgeLightningMult =
    topoType === 'high_ridge' || topoType === 'saddle_ridge' || topoType === 'isolated_peak' ? 1.16 : 1.0;
  let stormRiskRaw = 0;
  if (wmoCode >= 95) {
    stormRiskRaw = 95;
  } else {
    stormRiskRaw = clamp01((effCape - 120) / 1350) * 86 * ridgeLightningMult;
    if (wmoCode >= 80 && wmoCode <= 82) stormRiskRaw = Math.max(stormRiskRaw, 54);
  }
  const stormRisk = Math.round(Math.min(100, stormRiskRaw));

  const exposedGust = gust * (0.85 + 0.15 * exposure);
  const exposedWind = wind * (0.85 + 0.15 * exposure);
  const windScoreSustained = clamp01((exposedWind - 14) / 38) * 75;
  const windScoreGust = clamp01((exposedGust - 22) / 52) * 95;
  const windRisk = Math.round(Math.min(100, Math.max(windScoreSustained, windScoreGust)));

  const hourlyBurstRisk = rainMm >= 15 ? 95 : rainMm >= 8 ? 76 : rainMm >= 3 ? 52 : rainMm >= 0.4 ? 28 : 0;
  const cum24Risk = clamp01(rainNext24 / 52) * 85;
  const cum48Risk = clamp01(rainNext48 / 80) * 75;
  const antecedentSoilRisk = clamp01(prevRainMm / 25) * 45;
  const blackIceRisk = temp <= 0.5 && (rainMm > 0.1 || prevRainMm > 1.5 || isFogged) ? 88 : 0;
  const trailHydroRisk = Math.round(Math.min(100, Math.max(hourlyBurstRisk, cum24Risk, cum48Risk, antecedentSoilRisk, blackIceRisk)));

  let visRiskRaw = 0;
  if (visKm < 8) {
    visRiskRaw = clamp01((8 - visKm) / 7.2) * 72;
  }
  if (isFogged) {
    visRiskRaw = Math.max(visRiskRaw, topoType === 'high_ridge' || topoType === 'saddle_ridge' ? 64 : 48);
  }
  if (isNight) {
    visRiskRaw += isFogged ? 24 : 14;
  }
  const visibilityRisk = Math.round(Math.min(100, Math.max(visRiskRaw, fogRisk * 0.62)));

  let synergyPenalty = 0;
  if (coldRisk >= 45 && trailHydroRisk >= 35 && windRisk >= 35) synergyPenalty += 14;
  if (stormRisk >= 45 && windRisk >= 45 && (topoType === 'high_ridge' || topoType === 'saddle_ridge')) synergyPenalty += 12;
  if (visibilityRisk >= 58 && (stormRisk >= 45 || coldRisk >= 60 || isNight)) synergyPenalty += 10;

  const pillars = {
    thermal: thermalRisk,
    storm: stormRisk,
    wind: windRisk,
    trailHydro: trailHydroRisk,
    visibility: visibilityRisk
  };

  const sortedVals = Object.values(pillars).sort((a, b) => b - a);
  const blendedRisk =
    0.5 * sortedVals[0] + 0.28 * sortedVals[1] + 0.22 * ((sortedVals[2] + sortedVals[3] + sortedVals[4]) / 3) + synergyPenalty;

  let catastrophicFloor = 0;
  if (wmoCode >= 95 || effCape >= 1650) catastrophicFloor = 78;
  else if (temp <= -1.5 && (wind >= 22 || isFogged)) catastrophicFloor = 76;
  else if (exposedGust >= 75) catastrophicFloor = 78;
  else if (rainMm >= 16) catastrophicFloor = 76;

  const totalRisk = Math.min(100, Math.max(blendedRisk, catastrophicFloor));
  const score = Math.max(0, Math.min(100, Math.round(100 - totalRisk)));

  const pillarMeta = [
    {
      key: 'thermal',
      val: thermalRisk,
      label: thermalMode === 'ICE' ? 'Băng giá ≤0°C' : thermalMode === 'HEAT' ? 'Nắng nóng & UV' : 'Rét & Hạ thân nhiệt'
    },
    { key: 'storm', val: stormRisk, label: 'Dông sét (CAPE)' },
    { key: 'wind', val: windRisk, label: 'Gió giật sống núi' },
    { key: 'trailHydro', val: trailHydroRisk, label: 'Mưa & Trơn trượt' },
    { key: 'visibility', val: visibilityRisk, label: 'Sương mù & Tầm nhìn' }
  ].sort((a, b) => b.val - a.val);

  const dominant = pillarMeta[0];
  let level = 'SAFE';
  let badge = '🟢 An toàn';
  let colorClass = 'text-emerald-400';
  if (score < 35) {
    level = 'DANGER';
    badge = '🔴 Nguy hiểm';
    colorClass = 'text-rose-400';
  } else if (score < 55) {
    level = 'HIGH_RISK';
    badge = '🟠 Rủi ro cao';
    colorClass = 'text-orange-400';
  } else if (score < 75) {
    level = 'WARN';
    badge = '🟡 Cần lưu ý';
    colorClass = 'text-amber-300';
  }

  let advice = 'Thời tiết thuận lợi cho di chuyển trên tuyến.';
  if (dominant.val >= 40) {
    if (dominant.key === 'storm') advice = `Cảnh báo đối lưu (CAPE ${cape} J/kg) — tránh đứng trên đỉnh trọc và sống núi.`;
    else if (dominant.key === 'thermal' && thermalMode === 'ICE') advice = `Nhiệt độ ${temp}°C (WC ${wc}°C), nguy cơ đóng băng trơn trượt & hạ thân nhiệt.`;
    else if (dominant.key === 'thermal' && thermalMode === 'HEAT') advice = `Nắng nóng cảm nhận ${wc}°C (UV ${uv}) — bổ sung điện giải, che chắn nắng.`;
    else if (dominant.key === 'thermal') advice = `Gió lạnh cảm nhận ${wc}°C — giữ khô lớp áo trong, tránh dừng nghỉ lâu nơi hút gió.`;
    else if (dominant.key === 'wind') advice = `Gió giật tới ${gust} km/h trên địa hình trống — hạ thấp trọng tâm khi qua sống núi.`;
    else if (dominant.key === 'trailHydro') advice = `Mưa/ẩm tích lũy lớn — đề phòng đá rêu trơn, sạt lở taluy và nước suối dâng.`;
    else if (dominant.key === 'visibility') advice = `Sương mù dày (tầm nhìn ${visKm}km) — bám sát đoàn, dùng GPS/tracklog tránh lạc lối.`;
  }

  return {
    score,
    level,
    badge,
    colorClass,
    exposure,
    pillars,
    synergyPenalty,
    dominantKey: dominant.key,
    dominantLabel: dominant.val >= 30 ? dominant.label : 'Ổn định',
    thermalMode,
    advice
  };
}

export interface DailyTrekInput {
  frostRisk?: FrostRiskResult;
  tempMin?: number;
  tMin?: number;
  tempMax?: number;
  tMax?: number;
  windChillMin?: number;
  freezingLevelMin?: number;
  capeMax?: number;
  thunderPeakHour?: number;
  rain24h?: number;
  rainMm?: number;
  rain48h?: number;
  prev24hRain?: number;
  maxHourlyRainMm?: number;
  gustMax?: number;
  windMax?: number;
  wind?: number;
  fogHoursCount?: number;
  visMin?: number;
  visKm?: number;
  uvMax?: number;
  wmoCode?: number;
  hourly24?: HourlyForecastSlot[];
  daylightInfo?: DaylightInfoResult;
}

export function evaluateDailyTrekSafety(
  m: DailyTrekInput,
  spotRef: { elevation?: number; elev?: number; valleyElevation?: number; valElev?: number; reliefDrop?: number; topoType?: TopoType | null; windAspect?: number | null } = {}
): DailyTrekSafetyResult {
  const peakElev = Number(spotRef.elevation ?? spotRef.elev ?? 1500);
  const valleyElev = Number(spotRef.valleyElevation ?? spotRef.valElev ?? 700);
  const reliefDrop = Number(spotRef.reliefDrop ?? Math.max(0, peakElev - valleyElev));
  const topoType = spotRef.topoType || inferTopoType(peakElev, reliefDrop);
  const exposureFactor = getRidgeExposureFactor({ topoType, peakElev, reliefDrop, oroAlign: 0 });

  const frost = m.frostRisk || ({} as Partial<FrostRiskResult>);
  const tMin = Number(m.tempMin ?? m.tMin ?? 14);
  const tMax = Number(m.tempMax ?? m.tMax ?? 22);
  const wcMin = Number(m.windChillMin ?? tMin);
  const frzMin = Number(m.freezingLevelMin ?? peakElev + 1200);
  const capeMax = Number(m.capeMax ?? 0);
  const thunderPeakHour = Number(m.thunderPeakHour ?? 15);
  const rain24h = Number(m.rain24h ?? m.rainMm ?? 0);
  const rain48h = Number(m.rain48h ?? rain24h);
  const prev24hRain = Number(m.prev24hRain ?? 0);
  const maxHourlyRainMm = Number(m.maxHourlyRainMm ?? (rain24h > 0 ? parseFloat((rain24h / 5).toFixed(1)) : 0));
  const gustMax = Number(m.gustMax ?? Number(m.windMax ?? m.wind ?? 12) * 1.4);
  const windMax = Number(m.windMax ?? m.wind ?? 12);
  const fogHoursCount = Number(m.fogHoursCount ?? 0);
  const visMin = Number(m.visMin ?? m.visKm ?? 10);
  const uvMax = Number(m.uvMax ?? 6);
  const wmoCode = Number(m.wmoCode ?? 1);

  let hourlyDaytime: Array<{ hr: number; timeStr: string; ts: HourlyTrekSafetyResult }> = [];
  if (Array.isArray(m.hourly24) && m.hourly24.length > 0) {
    hourlyDaytime = m.hourly24
      .filter(s => s.hr >= 5 && s.hr <= 18)
      .map(s => ({
        hr: s.hr,
        timeStr: s.timeStr,
        ts: s.trekSafety || evaluateHourlyTrekSafety(s, { peakElev, reliefDrop, topoType, windAspect: spotRef.windAspect })
      }));
  }

  let coldRisk = 0;
  if (frost.level === 'ICE_FREEZE' || tMin <= 0 || frzMin <= peakElev) {
    coldRisk = Math.min(100, 84 + Math.max(0, (0 - tMin) * 3.5));
  } else if (frost.level === 'FROST_WATCH' || tMin <= 2.5 || wcMin <= -1.0) {
    coldRisk = 66;
  } else if (frost.level === 'COLD_ADVISORY' || tMin <= 6.5 || wcMin <= 3.5) {
    coldRisk = 46;
  } else if (wcMin <= 10) {
    coldRisk = Math.round(clamp01((12 - wcMin) / 10) * 32);
  }
  let heatRisk = 0;
  if (tMax >= 27) {
    const openSunMult = topoType === 'saddle_ridge' || peakElev < 1400 ? 1.12 : 1.0;
    heatRisk = Math.min(95, (clamp01((tMax - 26) / 11) * 72 + clamp01((uvMax - 6) / 6) * 20) * openSunMult);
  }
  const thermalRisk = Math.round(Math.max(coldRisk, heatRisk));

  const ridgeLightningMult =
    topoType === 'high_ridge' || topoType === 'saddle_ridge' || topoType === 'isolated_peak' ? 1.15 : 1.0;
  let stormRisk = 0;
  if (wmoCode >= 95 || capeMax >= 1600) stormRisk = 94;
  else if (capeMax >= 500) stormRisk = Math.min(90, Math.round((50 + clamp01((capeMax - 500) / 1100) * 40) * ridgeLightningMult));
  else if (capeMax >= 180) stormRisk = Math.round(24 + clamp01((capeMax - 180) / 320) * 26);
  else stormRisk = Math.round(clamp01(capeMax / 180) * 18);

  const exposedGust = gustMax * (0.85 + 0.15 * exposureFactor);
  const windRisk = Math.round(
    Math.min(100, Math.max(clamp01((windMax * exposureFactor - 15) / 38) * 76, clamp01((exposedGust - 24) / 50) * 95))
  );

  const burstRisk = maxHourlyRainMm >= 15 ? 95 : maxHourlyRainMm >= 8 ? 78 : maxHourlyRainMm >= 3.5 ? 54 : maxHourlyRainMm >= 0.5 ? 25 : 0;
  const rain24Risk = clamp01(rain24h / 50) * 88;
  const rain48Risk = clamp01(rain48h / 75) * 80;
  const prevSoilRisk = clamp01(prev24hRain / 25) * 48;
  const iceTrailRisk = tMin <= 0.5 && (rain24h >= 1 || prev24hRain >= 2 || fogHoursCount >= 3) ? 86 : 0;
  const trailHydroRisk = Math.round(Math.min(100, Math.max(burstRisk, rain24Risk, rain48Risk, prevSoilRisk, iceTrailRisk)));

  let visibilityRisk = 0;
  if (fogHoursCount >= 7 || visMin <= 1.2) {
    visibilityRisk = topoType === 'high_ridge' || topoType === 'saddle_ridge' ? 68 : 52;
  } else if (fogHoursCount >= 4 || visMin <= 3.0) {
    visibilityRisk = 42;
  } else if (fogHoursCount >= 2 || visMin <= 6.0) {
    visibilityRisk = 24;
  }

  let synergyPenalty = 0;
  const synergyNotes: string[] = [];
  if (coldRisk >= 45 && trailHydroRisk >= 35 && windRisk >= 35) {
    synergyPenalty += 14;
    synergyNotes.push('Tổ hợp Hạ thân nhiệt (Lạnh + Ẩm ướt + Gió mạnh)');
  }
  if (stormRisk >= 48 && windRisk >= 45 && (topoType === 'high_ridge' || topoType === 'saddle_ridge')) {
    synergyPenalty += 12;
    synergyNotes.push('Tổ hợp Dông sét + Gió giật trên sống núi trống');
  }
  if (visibilityRisk >= 52 && (stormRisk >= 45 || coldRisk >= 64)) {
    synergyPenalty += 10;
    synergyNotes.push('Sương mù đặc giảm tầm nhìn kèm thời tiết cực đoan');
  }

  const pillars = {
    thermal: thermalRisk,
    storm: stormRisk,
    wind: windRisk,
    trailHydro: trailHydroRisk,
    visibility: visibilityRisk
  };

  const sortedPillars = Object.values(pillars).sort((a, b) => b - a);
  const dailyBlendedRisk =
    0.48 * sortedPillars[0] +
    0.28 * sortedPillars[1] +
    0.24 * ((sortedPillars[2] + sortedPillars[3] + sortedPillars[4]) / 3) +
    synergyPenalty;

  let finalRisk = dailyBlendedRisk;
  if (hourlyDaytime.length > 0) {
    const avgHrRisk = hourlyDaytime.reduce((acc, item) => acc + (100 - item.ts.score), 0) / hourlyDaytime.length;
    const maxHrRisk = Math.max(...hourlyDaytime.map(item => 100 - item.ts.score));
    finalRisk = Math.max(dailyBlendedRisk, 0.55 * maxHrRisk + 0.45 * avgHrRisk);
  }

  const safetyScore = Math.max(0, Math.min(100, Math.round(100 - Math.min(100, finalRisk))));

  const riskNotes: string[] = [];
  if (frost.level === 'ICE_FREEZE') {
    riskNotes.push(
      `Nhiệt độ đỉnh hạ tới <strong>${tMin}°C</strong> (Wind Chill <strong>${wcMin}°C</strong>, mực 0°C ở <strong>${frzMin}m</strong>) — nguy cơ băng giá/sương muối trên đường mòn.`
    );
  } else if (frost.level === 'FROST_WATCH') {
    riskNotes.push(`Rét hại & nguy cơ sương muối (đỉnh <strong>${tMin}°C</strong>, cảm giác lạnh <strong>${wcMin}°C</strong>).`);
  } else if (frost.level === 'COLD_ADVISORY') {
    riskNotes.push(`Trời rét sâu trên đỉnh (đỉnh <strong>${tMin}°C</strong>, cảm giác lạnh <strong>${wcMin}°C</strong>) — cần giữ ấm kỹ.`);
  } else if (heatRisk >= 45) {
    riskNotes.push(`Nắng nóng trên tuyến (cao nhất <strong>${tMax}°C</strong>, UV <strong>${uvMax}</strong>) — dễ mất nước & say nắng.`);
  }

  if (capeMax >= 1500 || wmoCode >= 95) {
    riskNotes.push(
      `Nguy hiểm dông & sét mạnh (<strong>CAPE ${capeMax} J/kg</strong> lúc ${String(thunderPeakHour).padStart(2, '0')}:00) trên sống núi/đỉnh trống.`
    );
  } else if (capeMax >= 500) {
    riskNotes.push(
      `Nguy cơ dông & sét buổi chiều (<strong>CAPE ${capeMax} J/kg</strong> lúc ${String(thunderPeakHour).padStart(2, '0')}:00) — cần rời đỉnh sớm.`
    );
  }

  if (windRisk >= 68) {
    riskNotes.push(
      `Gió giật mạnh tới <strong>${gustMax} km/h</strong> trên địa hình trống (hệ số phơi lộ ${exposureFactor}x) — nguy cơ mất thăng bằng.`
    );
  } else if (windRisk >= 42) {
    riskNotes.push(`Gió sống núi khá mạnh (giật <strong>${gustMax} km/h</strong>) — lưu ý giữ vững trọng tâm.`);
  }

  if (rain24h >= 40 || rain48h >= 65 || maxHourlyRainMm >= 12) {
    riskNotes.push(
      `Mưa lớn tích lũy (<strong>${rain24h}mm/24h</strong> • <strong>${rain48h}mm/48h</strong>${maxHourlyRainMm >= 8 ? `, cực đại ${maxHourlyRainMm}mm/h` : ''}) gây sạt lở, lũ suối và trơn trượt nghiêm trọng.`
    );
  } else if (rain24h >= 15 || rain48h >= 30 || prev24hRain >= 20) {
    riskNotes.push(
      `Đường mòn ẩm ướt/lầy lội (mưa 24h: <strong>${rain24h}mm</strong>, 48h: <strong>${rain48h}mm</strong>${prev24hRain > 0 ? `, hôm trước đã mưa ${prev24hRain}mm` : ''}).`
    );
  }

  if (visibilityRisk >= 52) {
    riskNotes.push(`Sương mù bao phủ đỉnh <strong>${fogHoursCount} giờ</strong> ban ngày (tầm nhìn thấp ~${visMin}km) — dễ mất phương hướng.`);
  }

  if (synergyNotes.length > 0) {
    riskNotes.push(`<strong>⚠️ Cộng hưởng nguy hiểm:</strong> ${synergyNotes.join('; ')}.`);
  }

  let safetyLevel = 'SAFE';
  let safetyBadge = '🟢 THUẬN LỢI TREKKING';
  let shortTierLabel = 'Thuận lợi';
  let safetyBg = 'bg-emerald-950/40 border-emerald-500/35 text-emerald-300';

  if (safetyScore < 35) {
    safetyLevel = 'DANGER';
    safetyBadge = '🔴 NGUY HIỂM — CÂN NHẮC HOÃN / HẠ ĐỘ CAO SỚM';
    shortTierLabel = 'Nguy hiểm';
    safetyBg = 'bg-rose-950/55 border-rose-500/45 text-rose-200';
  } else if (safetyScore < 55) {
    safetyLevel = 'HIGH_RISK';
    safetyBadge = '🟠 RỦI RO CAO — CHỈ DÀNH CHO TEAM CÓ KINH NGHIỆM';
    shortTierLabel = 'Rủi ro cao';
    safetyBg = 'bg-orange-950/50 border-orange-500/45 text-orange-200';
  } else if (safetyScore < 75) {
    safetyLevel = 'WARN';
    safetyBadge = '🟡 CẦN LƯU Ý & CHUẨN BỊ KỸ TRANG BỊ';
    shortTierLabel = 'Cần lưu ý';
    safetyBg = 'bg-amber-950/45 border-amber-500/40 text-amber-200';
  }

  const trailStateLabel =
    rain48h >= 50 || rain24h >= 30 || maxHourlyRainMm >= 12
      ? { text: 'Lầy lội • Suối dâng & Trơn trượt cao', color: 'text-rose-400' }
      : tMin <= 0.5 && (rain24h >= 1 || prev24hRain >= 2 || fogHoursCount >= 3)
        ? { text: 'Đóng băng bề mặt • Đá trơn cực độ', color: 'text-cyan-300' }
        : rain48h >= 15 || rain24h >= 8 || prev24hRain >= 12
          ? { text: 'Đường ẩm • Đá rêu trơn & Có vắt', color: 'text-amber-300' }
          : { text: 'Đường khô ráo • Độ bám tốt', color: 'text-emerald-400' };

  let bestWindowLabel = `06:00 – ${m.daylightInfo?.safeDescentStr || '15:00'} (Ổn định cả ngày)`;
  let avoidWindowLabel = '';
  if (hourlyDaytime.length > 0) {
    const safeSlots = hourlyDaytime.filter(x => x.ts.score >= 65);
    const riskySlots = hourlyDaytime.filter(x => x.ts.score < 50);
    if (safeSlots.length > 0) {
      const firstHr = String(safeSlots[0].hr).padStart(2, '0') + ':00';
      const lastHr = String(safeSlots[safeSlots.length - 1].hr).padStart(2, '0') + ':00';
      const avgSafe = Math.round(safeSlots.reduce((s, x) => s + x.ts.score, 0) / safeSlots.length);
      bestWindowLabel = `${firstHr} – ${lastHr} (Điểm an toàn TB ${avgSafe}/100)`;
    } else {
      const bestOne = [...hourlyDaytime].sort((a, b) => b.ts.score - a.ts.score)[0];
      bestWindowLabel = `Hạn chế leo — khá nhất lúc ${bestOne.timeStr} (${bestOne.ts.score}/100)`;
    }
    if (riskySlots.length > 0) {
      const rStart = String(riskySlots[0].hr).padStart(2, '0') + ':00';
      const rEnd = String(riskySlots[riskySlots.length - 1].hr).padStart(2, '0') + ':00';
      const worstSlot = [...riskySlots].sort((a, b) => a.ts.score - b.ts.score)[0];
      avoidWindowLabel = `${rStart} – ${rEnd} (${worstSlot.ts.dominantLabel} • ${worstSlot.ts.score}/100)`;
    }
  } else if (capeMax >= 500) {
    bestWindowLabel = `06:00 – ${m.daylightInfo?.safeDescentStr || '12:00'} (Trước dông chiều)`;
    avoidWindowLabel = `Sau ${String(Math.max(11, thunderPeakHour - 1)).padStart(2, '0')}:00 (Nguy cơ dông sét CAPE ${capeMax})`;
  }

  const gearChecklist: Array<{ icon: string; text: string }> = [];
  if (thermalRisk >= 45 && tMin <= 10) {
    gearChecklist.push({
      icon: '🧥',
      text: 'Hệ thống giữ nhiệt 3 lớp: Base-layer thoát mồ hôi + Fleece + Áo khoác chống gió/chống nước (Hardshell).'
    });
  }
  if (tMin <= 1.5 || frzMin <= peakElev) {
    gearChecklist.push({
      icon: '🧤',
      text: 'Găng tay giữ ấm chống nước, mũ len che tai, miếng dán giữ nhiệt & bọc đinh chống trượt (microspikes) nếu đường đóng băng.'
    });
  }
  if (trailHydroRisk >= 35) {
    gearChecklist.push({
      icon: '🥾',
      text: 'Giày trekking đế bám sâu (Vibram), xà cạp chống vắt/bùn, gậy leo núi đôi và túi khô bọc balo/đồ điện tử.'
    });
  }
  if (stormRisk >= 45) {
    gearChecklist.push({
      icon: '⚡',
      text: 'Rời sống núi trống và đỉnh trọc trước giờ dông; tránh trú dưới gốc cây cao đơn độc hoặc vách đá dẫn sét.'
    });
  }
  if (visibilityRisk >= 40) {
    gearChecklist.push({
      icon: '🧭',
      text: 'Tải sẵn bản đồ offline GPX/tracklog, mang còi cứu hộ và đèn pin đội đầu (headlamp) phòng sương mù đặc.'
    });
  }
  if (heatRisk >= 40) {
    gearChecklist.push({
      icon: '💧',
      text: 'Mang tối thiểu 2–2.5L nước + viên điện giải, mũ rộng vành và kem chống nắng SPF50+.'
    });
  }
  if (gearChecklist.length === 0) {
    gearChecklist.push({
      icon: '✅',
      text: 'Trang bị trekking tiêu chuẩn: Giày bám tốt, 1.5–2L nước, áo gió nhẹ, đèn pin dự phòng và tuân thủ giờ quay đầu.'
    });
  }

  const summaryHtml =
    riskNotes.length > 0
      ? riskNotes.join(' ')
      : 'Điều kiện nhiệt độ, gió, dông sét, tầm nhìn và lượng mưa trong ngày đều ở ngưỡng thuận lợi cho hành trình leo núi.';

  const summaryPlain = summaryHtml.replace(/<[^>]*>/g, '');

  return {
    safetyScore,
    safetyLevel,
    safetyBadge,
    shortTierLabel,
    safetyBg,
    exposureFactor,
    pillars,
    synergyNotes,
    bestWindowLabel,
    avoidWindowLabel,
    gearChecklist,
    riskNotes,
    trailStateLabel,
    summaryHtml,
    summaryPlain
  };
}
