import { fetchEnsemble, fetchForecast, reverseGeocode } from '../api/client';
import { SkyView } from '../sky/skyView';
import { persistSavedSpots, state } from '../state/store';
import type { DayForecastResult } from '../types';
import { escapeHtml } from '../utils/html';
import { closeWeatherDashboard } from './dashboard';
import { renderDefaultSpotMarkers } from './map';
import { closeDetailModal, ensembleLine, renderModalContent, updateModalHeaderTitle } from './modal';

export function setStatusBanner(text: string, type: 'ok' | 'error' | 'loading'): void {
  const icon = document.getElementById('status-icon');
  const txt = document.getElementById('storm-status-text');
  if (txt) txt.innerText = text;
  if (!icon) return;
  if (type === 'ok') icon.className = 'fa-solid fa-satellite text-emerald-400';
  else if (type === 'error') icon.className = 'fa-solid fa-triangle-exclamation text-rose-400';
  else icon.className = 'fa-solid fa-spinner fa-spin text-cyan-400';
}

export function checkRunToRunDelta(lat: number, lon: number, todayData: DayForecastResult): void {
  const banner = document.getElementById('run-delta-banner');
  const textEl = document.getElementById('run-delta-text');
  if (!banner || !textEl) return;
  const storageKey = `sr_run_${lat.toFixed(2)}_${lon.toFixed(2)}_${todayData.dateStr}`;
  const MIN_GAP_MS = 3 * 3600 * 1000;
  try {
    const prevRaw = localStorage.getItem(storageKey);
    const snapshot = JSON.stringify({
      vCLow: todayData.vCLow,
      cloudSeaScore: todayData.cloudSeaScore,
      ts: Date.now()
    });
    if (!prevRaw) {
      localStorage.setItem(storageKey, snapshot);
    } else {
      const prev = JSON.parse(prevRaw) as { vCLow?: number; ts?: number };
      const ageMs = Date.now() - (prev.ts || 0);
      if (ageMs >= MIN_GAP_MS) {
        localStorage.setItem(storageKey, snapshot);
        const diff = Math.abs(todayData.vCLow - (prev.vCLow ?? todayData.vCLow));
        if (diff >= 22) {
          const ageH = Math.round(ageMs / 3600000);
          banner.classList.remove('hidden');
          textEl.innerHTML = `<strong>Độ ổn định: Thấp</strong> — Mây tầng thấp thung lũng thay đổi <strong>${diff}%</strong> so với lần bạn xem cách đây ~${ageH} giờ (có thể do mô hình cập nhật), nên theo dõi thêm trước khi xuất phát xa.`;
          return;
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  banner.classList.add('hidden');
}

export function updateOverviewTrekAlertBanner(today: DayForecastResult): void {
  const banner = document.getElementById('trek-alert-banner');
  const iconEl = document.getElementById('trek-alert-icon');
  const textEl = document.getElementById('trek-alert-text');
  if (!banner || !iconEl || !textEl || !today) return;

  const safety = today.trekSafety;
  const alerts: string[] = [];

  alerts.push(`<strong>🛡️ An toàn Trekking: ${safety.safetyScore}/100</strong> (${safety.shortTierLabel})`);

  if (today.frostRisk.level === 'ICE_FREEZE') {
    alerts.push(
      `• <strong>${today.frostRisk.shortBadge}</strong>: Đỉnh <strong>${today.tempMin}°C</strong> (WC <strong>${today.windChillMin}°C</strong>), mực 0°C ở <strong>${today.freezingLevelMin}m</strong>.`
    );
  } else if (today.frostRisk.level === 'FROST_WATCH' || today.frostRisk.level === 'COLD_ADVISORY') {
    alerts.push(
      `• <strong>${today.frostRisk.shortBadge}</strong>: Đỉnh <strong>${today.tempMin}°C</strong> (WC <strong>${today.windChillMin}°C</strong>).`
    );
  }

  if (today.capeMax >= 500) {
    alerts.push(
      `• <strong>⚡ Dông sét (CAPE ${today.capeMax})</strong> lúc ~${String(today.thunderPeakHour).padStart(2, '0')}:00 — hạ sơn trước <strong>${today.daylightInfo.safeDescentStr}</strong>.`
    );
  }
  if ((today.gustMax ?? 0) >= 48) {
    alerts.push(`• <strong>💨 Gió giật ${today.gustMax} km/h</strong> trên sống núi.`);
  }
  if (today.rain48h >= 40 || today.rain24h >= 25 || (today.maxHourlyRainMm ?? 0) >= 8) {
    alerts.push(
      `• <strong>🌧️ Mưa 24/48h: ${today.rain24h}/${today.rain48h}mm</strong>${(today.maxHourlyRainMm ?? 0) >= 8 ? ` (cực đại ${today.maxHourlyRainMm}mm/h)` : ''}.`
    );
  }
  if ((today.fogHoursCount ?? 0) >= 6 && alerts.length <= 2) {
    alerts.push(`• <strong>🌫️ Mù đỉnh ${today.fogHoursCount}h</strong> ban ngày (giảm tầm nhìn).`);
  }

  banner.classList.remove('hidden');
  const isSevere = safety.safetyLevel === 'DANGER' || safety.safetyLevel === 'HIGH_RISK';
  const isWarn = safety.safetyLevel === 'WARN';
  banner.className = isSevere
    ? 'rounded-2xl px-3 py-2 bg-rose-950/80 border border-rose-500/55 text-[11px] text-rose-100 flex items-start gap-2'
    : isWarn
      ? 'rounded-2xl px-3 py-2 bg-amber-950/70 border border-amber-500/45 text-[11px] text-amber-100 flex items-start gap-2'
      : 'rounded-2xl px-3 py-2 bg-emerald-950/55 border border-emerald-500/40 text-[11px] text-emerald-100 flex items-start gap-2';
  iconEl.className = isSevere
    ? 'fa-solid fa-triangle-exclamation text-rose-300 mt-0.5'
    : isWarn
      ? 'fa-solid fa-person-hiking text-amber-300 mt-0.5'
      : 'fa-solid fa-shield-halved text-emerald-300 mt-0.5';
  textEl.innerHTML = alerts.join(' ');
}

export function render7DayForecastCards(): void {
  const container = document.getElementById('forecast-days-list');
  if (!container) return;
  if (!state.weatherDaysCache.length) {
    container.innerHTML = `
                <div class="sr-card rounded-2xl p-4 text-center space-y-2">
                    <i class="fa-solid fa-wifi text-rose-400 text-lg"></i>
                    <div class="text-xs font-bold text-white">Không tải được dữ liệu khí tượng trực tuyến</div>
                    <button onclick="retryLiveFetch()" class="px-4 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold mt-1">Thử kết nối lại</button>
                </div>
            `;
    return;
  }

  const maxAvailableDays = state.weatherDaysCache.length;
  const daysToShow = state.showAll7Days ? maxAvailableDays : Math.min(3, maxAvailableDays);
  const dayNames = ['Chủ Nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

  let html = '';
  for (let i = 0; i < daysToShow; i++) {
    const m = state.weatherDaysCache[i];
    const dt = new Date(`${m.dateStr}T12:00:00+07:00`);
    const horizonTag =
      i === 0
        ? `<span class="text-[9px] text-emerald-400 font-bold block">HÔM NAY</span>`
        : i >= 7
          ? `<span class="text-[8.5px] ${i >= 10 ? 'text-rose-300/90' : 'text-amber-300/90'} font-semibold block">${i >= 10 ? 'Tham khảo' : 'Tầm xa'} N${i + 1}</span>`
          : '';
    const dName = `${dayNames[dt.getDay()]}${horizonTag}`;
    const dShort = `${dt.getDate()}/${dt.getMonth() + 1}`;

    const srBg = m.sunriseScore >= 55 ? 'bg-gradient-to-br from-orange-500 to-amber-600 text-white' : 'bg-[#1a202c] text-slate-200';
    const ssBg = m.sunsetScore >= 55 ? 'bg-gradient-to-br from-rose-500 to-orange-600 text-white' : 'bg-[#1a202c] text-slate-200';
    const astBg = m.astroScore >= 55 ? 'bg-gradient-to-br from-indigo-600 to-purple-700 text-white' : 'bg-[#1a202c] text-slate-200';

    html += `
                <div onclick="openDetailModal('weather', ${i})" class="sr-card hover:border-emerald-400/40 rounded-2xl p-2.5 cursor-pointer transition">
                    <div class="grid grid-cols-12 gap-1.5 items-center">
                        <div class="col-span-3 pr-1">
                            <div class="text-xs font-bold text-white leading-tight">${dName}</div>
                            <div class="text-[10px] text-slate-400">${dShort}</div>
                            <div class="mt-1 inline-block px-1.5 py-0.5 rounded text-[9px] font-semibold ${m.cloudBadgeColor}">
                                ${m.cloudType}
                            </div>
                        </div>

                        <div class="col-span-3 rounded-xl p-1.5 text-center ${srBg}">
                            <div class="text-[9px] opacity-85">Bình Minh</div>
                            <div class="text-base font-extrabold leading-tight my-0.5">${m.sunriseScore}%</div>
                            <div class="text-[9px] font-mono opacity-80">${m.srTime}</div>
                        </div>

                        <div class="col-span-3 rounded-xl p-1.5 text-center ${ssBg}">
                            <div class="text-[9px] opacity-85">Hoàng Hôn</div>
                            <div class="text-base font-extrabold leading-tight my-0.5">${m.sunsetScore}%</div>
                            <div class="text-[9px] font-mono opacity-80">${m.ssTime}</div>
                        </div>

                        <div class="col-span-3 rounded-xl p-1.5 text-center ${astBg}">
                            <div class="text-[9px] opacity-85">Trời đêm</div>
                            <div class="text-base font-extrabold leading-tight my-0.5">${m.astroScore}%</div>
                            <div class="text-[9px] font-mono opacity-80">${m.bestAstroHourLabel || '23:00'}${m.milkyWayVisible && (m.mwPhotoScore ?? 0) >= 50 ? ' 🌌' : ''}</div>
                        </div>
                    </div>

                    <div class="mt-1.5 text-[9.5px] leading-snug">
                        <span class="font-bold ${m.horizonConfidence.badge}">${m.horizonConfidence.label}</span>
                        <span class="text-slate-400">${ensembleLine(m)}</span>
                    </div>

                    <div class="flex items-center justify-between text-[10px] text-slate-400 mt-2 pt-1.5 border-t border-white/5 font-mono">
                        <span title="Mây tầng thấp thung lũng"><i class="fa-solid fa-smog text-emerald-400 mr-0.5"></i>Lũng ${m.vCLow}%</span>
                        <span title="Tổng độ che phủ mây bầu trời"><i class="fa-solid fa-cloud text-slate-400 mr-0.5"></i>Trời ${m.cTot}%</span>
                        <span><i class="fa-solid fa-droplet text-cyan-500 mr-0.5"></i>${m.rh}%</span>
                        <span><i class="fa-solid fa-temperature-half text-rose-400 mr-0.5"></i>${m.temp}°</span>
                        <span><i class="fa-solid fa-eye text-emerald-400 mr-0.5"></i>${m.visKm}km</span>
                    </div>
                </div>
            `;
  }

  container.innerHTML = html;
}

export function toggle7Days(): void {
  state.showAll7Days = !state.showAll7Days;
  const btn = document.getElementById('btn-7days');
  if (btn) {
    btn.innerHTML = state.showAll7Days
      ? `<i class="fa-solid fa-chevron-up"></i> Thu gọn dự báo`
      : `<i class="fa-solid fa-sparkles"></i> Xem đủ 14 ngày dự báo (Mở rộng)`;
  }
  render7DayForecastCards();
}

export function switchPopupView(view: 'overview' | 'forecast'): void {
  const ov = document.getElementById('popup-view-overview');
  const fc = document.getElementById('popup-view-forecast');
  if (view === 'overview') {
    ov?.classList.remove('hidden');
    fc?.classList.add('hidden');
  } else {
    ov?.classList.add('hidden');
    fc?.classList.remove('hidden');
  }
}

export function openMainPopup(view: 'overview' | 'forecast'): void {
  document.getElementById('floating-popup')?.classList.remove('hidden');
  switchPopupView(view);
}

export function toggleMinimizePopup(): void {
  const pop = document.getElementById('floating-popup');
  const btn = document.getElementById('btn-min-popup');
  if (!pop) return;
  const isMin = pop.classList.toggle('popup-minimized');
  if (btn) {
    btn.innerHTML = isMin ? `<i class="fa-solid fa-chevron-up"></i>` : `<i class="fa-solid fa-chevron-down"></i>`;
  }
}

export function closePopup(): void {
  document.getElementById('floating-popup')?.classList.add('hidden');
}

function updateBortleDOM(bortleVal: number): void {
  const popupBortle = document.getElementById('popup-bortle');
  const ovBortle = document.getElementById('ov-bortle');
  if (popupBortle) popupBortle.innerText = `Bortle ${bortleVal}`;
  if (ovBortle) ovBortle.innerText = `Bortle ${bortleVal}`;

  const bortleDesc =
    bortleVal <= 3.0
      ? 'Trời tối lý tưởng'
      : bortleVal <= 4.5
        ? 'Nông thôn / Vùng cao'
        : bortleVal <= 6.5
          ? 'Vùng đệm / Nhà kính'
          : 'Đô thị sáng';
  const descEl = document.getElementById('popup-bortle-desc');
  const typeEl = document.getElementById('ov-bortle-type');
  if (descEl) descEl.innerText = `(${bortleDesc})`;
  if (typeEl) typeEl.innerText = bortleDesc;

  const bPin = document.getElementById('ov-bortle-pin');
  if (bPin) {
    const bPct = Math.max(6, Math.min(94, ((Number(bortleVal || 3.3) - 1) / 8) * 100));
    bPin.style.left = `${bPct.toFixed(1)}%`;
  }

  const starsCount = Math.max(1, Math.min(5, Math.round(6 - bortleVal * 0.6)));
  const starsEl = document.getElementById('popup-stars');
  if (starsEl) starsEl.innerText = '★'.repeat(starsCount) + '☆'.repeat(5 - starsCount);
}

export async function reverseGeocodeName(lat: number, lon: number): Promise<void> {
  if (state.activeGeoAbortController) state.activeGeoAbortController.abort();
  const controller = new AbortController();
  state.activeGeoAbortController = controller;
  try {
    const geo = await reverseGeocode(lat, lon, controller.signal);
    if (controller.signal.aborted) return;
    if (Math.abs(state.currentSpot.lat - lat) > 0.0001 || Math.abs(state.currentSpot.lon - lon) > 0.0001) return;
    if (geo.displayName) {
      state.currentSpot.name = geo.displayName;
      const titleEl = document.getElementById('popup-title');
      if (titleEl) titleEl.innerText = state.currentSpot.name;
      updateModalHeaderTitle();
    }
  } catch {
    // ignore reverse geocode errors
  }
}

export async function selectLocation(
  lat: number,
  lon: number,
  name: string,
  bortle: number | null = null,
  knownPeak: number | null = null,
  _knownValley: number | null = null,
  forceRefresh = false
): Promise<void> {
  if (
    !forceRefresh &&
    state.weatherDaysCache.length > 0 &&
    Math.abs(state.currentSpot.lat - lat) < 0.0001 &&
    Math.abs(state.currentSpot.lon - lon) < 0.0001
  ) {
    document.getElementById('floating-popup')?.classList.remove('hidden');
    switchPopupView('overview');
    return;
  }

  if (state.activeLocationAbortController) state.activeLocationAbortController.abort();
  if (state.activeGeoAbortController) state.activeGeoAbortController.abort();
  const locController = new AbortController();
  state.activeLocationAbortController = locController;
  const locSignal = locController.signal;

  const matchedPreset = state.spots.find(s => Math.abs(s.lat - lat) < 0.005 && Math.abs(s.lon - lon) < 0.005);
  const initialBortle = bortle ?? matchedPreset?.bortle ?? 3.5;

  state.currentSpot = {
    lat,
    lon,
    name,
    short: matchedPreset?.short || name.split('-')[0].split('(')[0].trim().slice(0, 18) || 'Đỉnh',
    bortle: initialBortle,
    elevation: knownPeak ?? matchedPreset?.elev ?? 0,
    valleyElevation: 0,
    reliefDrop: 0,
    topoTypeLabel: 'Địa hình',
    srHorizonAngle: 0,
    srBlockingRidgeElev: 0,
    ssHorizonAngle: 0,
    ssBlockingRidgeElev: 0,
    modelGridElevation: knownPeak ?? matchedPreset?.elev ?? 0
  };

  updateBookmarkButton();
  if (state.activePin) state.activePin.setLatLng([lat, lon]);
  if (state.map) state.map.panTo([lat, lon]);

  const popEl = document.getElementById('floating-popup');
  if (popEl) popEl.classList.remove('hidden', 'popup-minimized');
  const minBtn = document.getElementById('btn-min-popup');
  if (minBtn) minBtn.innerHTML = `<i class="fa-solid fa-chevron-down"></i>`;
  switchPopupView('overview');

  const titleEl = document.getElementById('popup-title');
  if (titleEl) titleEl.innerText = name;
  const coordsEl = document.getElementById('ov-coords');
  if (coordsEl) coordsEl.innerText = `${lat}, ${lon}`;
  const gmapEl = document.getElementById('btn-gmap') as HTMLAnchorElement | null;
  if (gmapEl) gmapEl.href = `https://www.google.com/maps?q=${lat},${lon}`;

  updateBortleDOM(initialBortle);

  state.weatherDaysCache = [];
  render7DayForecastCards();
  setStatusBanner('Đang tải ECMWF + GFS + ICON, quét núi chân trời...', 'loading');

  try {
    const payload = await fetchForecast(lat, lon, {
      name,
      bortle,
      knownPeak,
      forceRefresh,
      signal: locSignal
    });
    if (locSignal.aborted) return;

    // Preserve reverse-geocoded name if it resolved while forecast was in-flight
    const resolvedName =
      state.currentSpot.name && state.currentSpot.name !== name ? state.currentSpot.name : payload.spot.name;
    state.currentSpot = {
      ...payload.spot,
      name: resolvedName
    };
    state.weatherDaysCache = payload.days;

    updateBortleDOM(state.currentSpot.bortle);
    if (titleEl) titleEl.innerText = state.currentSpot.name;
    const elevEl = document.getElementById('ov-elevation');
    if (elevEl) elevEl.innerText = `${state.currentSpot.elevation}m`;
    const valEl = document.getElementById('ov-valley-elev');
    if (valEl) valEl.innerText = `Lũng: ${state.currentSpot.valleyElevation}m • ${state.currentSpot.topoTypeLabel}`;

    try {
      localStorage.setItem(
        `sr_hz_${lat.toFixed(4)}_${lon.toFixed(4)}`,
        String(state.currentSpot.ssHorizonAngle || 0)
      );
    } catch {
      // ignore storage errors
    }

    setStatusBanner(payload.modelLabel, 'ok');
  } catch (err) {
    if (locSignal.aborted || (err as Error)?.name === 'AbortError') return;
    state.weatherDaysCache = [];
    const is429 = String((err as Error)?.message || '').includes('429');
    setStatusBanner(
      is429
        ? 'API Open-Meteo đang giới hạn tần suất (429) • Đợi 15 giây rồi bấm thử lại'
        : 'Mất kết nối máy chủ khí tượng & chưa có bản lưu offline • Bấm thử lại',
      'error'
    );
  }

  if (locSignal.aborted) return;

  if (state.weatherDaysCache.length > 0) {
    const today = state.weatherDaysCache[0];
    checkRunToRunDelta(lat, lon, today);

    const cloudBaseEl = document.getElementById('ov-cloud-base');
    if (cloudBaseEl) {
      if (today.cloudTopASL != null) {
        const gap = state.currentSpot.elevation - today.cloudTopASL;
        cloudBaseEl.innerText = `Đỉnh mây: ${today.cloudTopASL}m (${gap >= 0 ? 'dưới đỉnh ' + gap : 'trên đỉnh ' + -gap}m)`;
      } else if (today.upperCloudBase != null) {
        const aboveGap = Math.max(0, today.upperCloudBase - state.currentSpot.elevation);
        cloudBaseEl.innerText = `Trần mây: ${today.upperCloudBase}m (trên đỉnh +${aboveGap}m)`;
      } else {
        const relToPeak = today.cloudBaseASL - state.currentSpot.elevation;
        cloudBaseEl.innerText = `Đáy mây: ${today.cloudBaseASL}m (${relToPeak >= 0 ? '+' : ''}${relToPeak}m)`;
      }
    }

    const cScore = today.peakSlotScore ?? today.cloudSeaScore ?? 0;
    const heroPill = document.getElementById('popup-cloud-hero-pill');
    if (heroPill) {
      heroPill.classList.remove('hidden');
      heroPill.innerText = `☁️ Mây ${cScore}%`;
      heroPill.className =
        cScore >= 65
          ? 'px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-500/25 text-emerald-300 border border-emerald-400/50 whitespace-nowrap cloud-hot-badge'
          : cScore >= 40
            ? 'px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-sky-500/20 text-sky-300 border border-sky-400/40 whitespace-nowrap'
            : 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/10 text-slate-300 border border-white/10 whitespace-nowrap';
    }

    const qCloud = document.getElementById('ov-quick-cloud');
    const qSr = document.getElementById('ov-quick-sr');
    const qSs = document.getElementById('ov-quick-ss');
    const qAstro = document.getElementById('ov-quick-astro');
    if (qCloud) qCloud.innerText = `${cScore}%`;
    if (qSr) qSr.innerText = `${today.sunriseScore ?? 0}%`;
    if (qSs) qSs.innerText = `${today.sunsetScore ?? 0}%`;
    if (qAstro) qAstro.innerText = `${today.astroScore ?? 0}%`;

    const wmoIcon = document.getElementById('ov-wmo-icon');
    const wmoDesc = document.getElementById('ov-wmo-desc');
    const wmoSub = document.getElementById('ov-wmo-sub');
    const tempRange = document.getElementById('ov-temp-range');
    const cloudWin = document.getElementById('ov-cloud-window');
    if (wmoIcon) wmoIcon.innerText = today.wmoInfo.icon;
    if (wmoDesc) wmoDesc.innerText = today.wmoInfo.label;
    if (wmoSub) wmoSub.innerText = `Mưa: ${today.rainProb}% (${today.rainMm}mm) • Gió ${today.windDirText} ${today.wind}km/h`;
    if (tempRange) tempRange.innerText = `${today.tempMin}° / ${today.tempMax}°`;
    if (cloudWin) cloudWin.innerText = today.bestCloudWindowLabel;

    const wcMin = today.windChillMin;
    const wcEl = document.getElementById('ov-trek-wc');
    if (wcEl) {
      wcEl.innerText = `${wcMin}°C`;
      wcEl.className = `text-xs font-extrabold font-mono mt-0.5 ${wcMin <= 0 ? 'text-cyan-300' : wcMin <= 5 ? 'text-sky-300' : 'text-white'}`;
    }
    const frzDiff = today.freezingLevelMin - state.currentSpot.elevation;
    const frzEl = document.getElementById('ov-trek-freeze');
    if (frzEl) {
      frzEl.innerText =
        frzDiff <= 0 ? `❄️ Băng ≤0°C (${today.freezingLevelMin}m)` : `Mực 0°C: ${today.freezingLevelMin}m`;
    }

    const capeEl = document.getElementById('ov-trek-cape');
    if (capeEl) {
      capeEl.innerText = `CAPE ${today.capeMax}`;
      capeEl.className = `text-xs font-extrabold font-mono mt-0.5 ${today.capeMax >= 1500 ? 'text-rose-400' : today.capeMax >= 500 ? 'text-amber-300' : 'text-emerald-300'}`;
    }
    const rain48El = document.getElementById('ov-trek-rain48');
    if (rain48El) rain48El.innerText = `24/48h: ${today.rain24h}/${today.rain48h}mm`;

    const descEl = document.getElementById('ov-trek-descent');
    const dlEl = document.getElementById('ov-trek-daylight');
    if (descEl) descEl.innerText = `≤ ${today.daylightInfo.safeDescentStr}`;
    if (dlEl) dlEl.innerText = `Sáng: ${today.daylightInfo.daylightShort}`;

    updateOverviewTrekAlertBanner(today);
  } else {
    const cloudBaseEl = document.getElementById('ov-cloud-base');
    const wmoDescEl = document.getElementById('ov-wmo-desc');
    if (cloudBaseEl) cloudBaseEl.innerText = 'Đáy mây: Chưa có dữ liệu';
    if (wmoDescEl) wmoDescEl.innerText = 'Chưa có dữ liệu thời tiết';
    document.getElementById('trek-alert-banner')?.classList.add('hidden');
  }

  render7DayForecastCards();
  if (!document.getElementById('detail-modal')?.classList.contains('hidden')) {
    renderModalContent();
  }

  if (state.weatherDaysCache.length > 0) {
    void fetchEnsemble(lat, lon, forceRefresh, locSignal).then(updates => {
      if (locSignal.aborted || !updates || !Object.keys(updates).length) return;
      Object.entries(updates).forEach(([idxStr, update]) => {
        const idx = Number(idxStr);
        const day = state.weatherDaysCache[idx];
        if (day) {
          day.ens = update.ens;
          day.horizonConfidence = update.horizonConfidence;
        }
      });
      render7DayForecastCards();
      if (!document.getElementById('detail-modal')?.classList.contains('hidden')) {
        renderModalContent();
      }
    });
  }
}

export function retryLiveFetch(): void {
  void selectLocation(
    state.currentSpot.lat,
    state.currentSpot.lon,
    state.currentSpot.name,
    state.currentSpot.bortle,
    state.currentSpot.elevation || null,
    null,
    true
  );
}

export function locateUser(): void {
  if (navigator.geolocation) {
    setStatusBanner('Đang định vị GPS...', 'loading');
    navigator.geolocation.getCurrentPosition(
      pos => {
        const lat = parseFloat(pos.coords.latitude.toFixed(4));
        const lon = parseFloat(pos.coords.longitude.toFixed(4));
        void selectLocation(lat, lon, 'Vị trí hiện tại của bạn');
        void reverseGeocodeName(lat, lon);
      },
      () => {
        setStatusBanner('Trình duyệt chưa cấp quyền vị trí GPS', 'error');
      }
    );
  }
}

export function jumpPresetSpot(idx: number): void {
  const spot = state.spots[idx];
  if (!spot) return;
  if (state.map) state.map.flyTo([spot.lat, spot.lon], 11, { duration: 0.9 });
  void selectLocation(spot.lat, spot.lon, spot.name, spot.bortle, spot.elev);
}

export function updateSavedBadge(): void {
  const badge = document.getElementById('saved-count-badge');
  if (!badge) return;
  if (state.savedSpots.length > 0) {
    badge.classList.remove('hidden');
    badge.innerText = String(state.savedSpots.length);
  } else {
    badge.classList.add('hidden');
  }
}

export function isCurrentSpotSaved(): boolean {
  return state.savedSpots.some(
    s =>
      s.name === state.currentSpot.name ||
      (Math.abs(s.lat - state.currentSpot.lat) < 0.0005 && Math.abs(s.lon - state.currentSpot.lon) < 0.0005)
  );
}

export function updateBookmarkButton(): void {
  const btn = document.getElementById('btn-bookmark');
  if (!btn) return;
  btn.innerHTML = isCurrentSpotSaved()
    ? `<i class="fa-solid fa-bookmark text-emerald-400"></i>`
    : `<i class="fa-regular fa-bookmark text-slate-300"></i>`;
}

export function saveCurrentSpot(): void {
  const existingIdx = state.savedSpots.findIndex(
    s =>
      s.name === state.currentSpot.name ||
      (Math.abs(s.lat - state.currentSpot.lat) < 0.0005 && Math.abs(s.lon - state.currentSpot.lon) < 0.0005)
  );
  if (existingIdx === -1) {
    state.savedSpots.push({
      lat: state.currentSpot.lat,
      lon: state.currentSpot.lon,
      name: state.currentSpot.name,
      bortle: state.currentSpot.bortle,
      elev: state.currentSpot.elevation ?? null
    });
  } else {
    state.savedSpots.splice(existingIdx, 1);
  }
  persistSavedSpots();
  updateBookmarkButton();
  updateSavedBadge();
}

export function openSavedSpot(i: number): void {
  const sp = state.savedSpots[i];
  if (!sp) return;
  closeDrawer();
  void selectLocation(sp.lat, sp.lon, sp.name, sp.bortle, sp.elev ?? null);
}

export function deleteSavedSpot(i: number, ev?: Event): void {
  if (ev) ev.stopPropagation();
  state.savedSpots.splice(i, 1);
  persistSavedSpots();
  updateBookmarkButton();
  updateSavedBadge();
  navAction('saved');
}

export function closeDrawer(): void {
  document.getElementById('drawer-modal')?.classList.add('hidden');
}

export function navAction(tab: 'map' | 'weather' | 'sky' | 'saved' | 'settings'): void {
  (['map', 'weather', 'sky', 'saved', 'settings'] as const).forEach(t => {
    const el = document.getElementById(`nav-${t}`);
    if (!el) return;
    el.className =
      t === tab
        ? 'bottom-nav-pill active-nav flex flex-col items-center justify-center w-20 py-1.5 rounded-2xl relative'
        : 'bottom-nav-pill flex flex-col items-center justify-center w-20 py-1.5 rounded-2xl text-slate-400 hover:text-white relative';
  });
  if (tab === 'sky') {
    closeDetailModal();
    closeWeatherDashboard();
    closeDrawer();
    SkyView.open();
    return;
  }
  SkyView.close();
  if (tab === 'map') openMainPopup('overview');
  if (tab === 'weather') {
    const mod = awaitImportOpenDashboard();
    mod();
  }
  if (tab === 'saved') {
    const title = document.getElementById('drawer-title');
    const body = document.getElementById('drawer-body');
    if (title) title.innerText = 'Địa điểm săn ảnh đã lưu';
    if (body) {
      body.innerHTML = state.savedSpots.length
        ? state.savedSpots
            .map(
              (s, si) => `
                    <div onclick="openSavedSpot(${si});" class="sr-card p-3 rounded-xl flex justify-between items-center cursor-pointer hover:border-emerald-400/50">
                        <div>
                            <div class="font-bold text-white">${escapeHtml(s.name)}</div>
                            <div class="text-[10px] text-slate-400 font-mono">${s.lat}, ${s.lon} • Bortle ${s.bortle}${s.elev ? ` • ${s.elev}m` : ''}</div>
                        </div>
                        <div class="flex items-center gap-2">
                            <button onclick="deleteSavedSpot(${si}, event)" title="Xóa điểm đã lưu" class="w-7 h-7 rounded-lg bg-rose-500/15 text-rose-300 hover:bg-rose-500/30 flex items-center justify-center">
                                <i class="fa-solid fa-trash-can text-xs"></i>
                            </button>
                            <i class="fa-solid fa-chevron-right text-slate-500"></i>
                        </div>
                    </div>
                  `
            )
            .join('')
        : `<div class="text-slate-400 text-center py-6">Chưa có địa điểm nào được lưu. Hãy bấm biểu tượng Bookmark trên thẻ địa điểm.</div>`;
    }
    document.getElementById('drawer-modal')?.classList.remove('hidden');
  }
  if (tab === 'settings') {
    const title = document.getElementById('drawer-title');
    const body = document.getElementById('drawer-body');
    if (title) title.innerText = 'Cài đặt nền Google Maps & Lớp phủ';
    if (body) {
      body.innerHTML = `
                <div class="space-y-2.5">
                    <div class="text-slate-400 text-[11px]">Chọn chế độ hiển thị Google Maps:</div>
                    <div class="grid grid-cols-3 gap-2">
                        <button onclick="setGoogleMapLayer('gmap_dark'); closeDrawer();" class="p-2.5 rounded-xl border ${state.gmapStyleMode === 'gmap_dark' ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300' : 'border-white/10 bg-[#0e1217] text-slate-300'} font-bold text-[11px]">🌑 G.Map Tối</button>
                        <button onclick="setGoogleMapLayer('gmap_hybrid'); closeDrawer();" class="p-2.5 rounded-xl border ${state.gmapStyleMode === 'gmap_hybrid' ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300' : 'border-white/10 bg-[#0e1217] text-slate-300'} font-bold text-[11px]">🛰️ Vệ Tinh</button>
                        <button onclick="setGoogleMapLayer('gmap_terrain'); closeDrawer();" class="p-2.5 rounded-xl border ${state.gmapStyleMode === 'gmap_terrain' ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300' : 'border-white/10 bg-[#0e1217] text-slate-300'} font-bold text-[11px]">⛰️ Địa Hình</button>
                    </div>
                    <button onclick="renderDefaultSpotMarkers(); closeDrawer();" class="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/15 font-bold text-white mt-2">Khôi phục danh sách 49 điểm Trekking & Săn Mây</button>
                </div>
            `;
    }
    document.getElementById('drawer-modal')?.classList.remove('hidden');
  }
}

let openDashboardFn: (() => void) | null = null;
export function registerDashboardOpener(fn: () => void): void {
  openDashboardFn = fn;
}

function awaitImportOpenDashboard(): () => void {
  return (
    openDashboardFn ||
    (() => {
      document.getElementById('weather-dashboard-modal')?.classList.remove('hidden');
    })
  );
}

// Keep reference used for tree-shaking / window bindings clarity
export { renderDefaultSpotMarkers };
