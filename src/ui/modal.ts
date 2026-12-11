import { state } from '../state/store';
import type { DayForecastResult } from '../types';
import { buildCelestialTimelineSVG, buildVerticalCloudProfileSVG } from './charts';

let sliderRafId: number | null = null;

export function ensembleLine(m: DayForecastResult): string {
  const e = m.ens;
  if (!e) return '';
  const cloud = e.valleyCloudPct != null ? `Mây thấp ở lũng ${e.valleyCloudPct}% • ` : '';
  return `${cloud}Mưa ≥1mm ${e.rainPct}% • Nhiệt 06h chênh ${(e.dawnHigh - e.dawnLow).toFixed(1)}°C giữa các kịch bản`;
}

export function updateModalHeaderTitle(): void {
  const m = state.weatherDaysCache[state.selectedDayIndex];
  const dtStr = m
    ? `${String(state.selectedHourInDay).padStart(2, '0')}:00 • ${m.dateStr.split('-').reverse().slice(0, 2).join('/')}`
    : '';
  const el = document.getElementById('modal-location-name');
  if (el) el.innerText = `${state.currentSpot.name}${dtStr ? ' • ' + dtStr : ''}`;
}

export function openDetailModal(
  tab: 'weather' | 'cloud' | 'trek' | 'sun' | 'astro' = 'weather',
  dayIdx = 0
): void {
  state.selectedDayIndex = dayIdx;
  state.activeModalTab = tab;
  const m = state.weatherDaysCache[dayIdx];
  if (m) {
    if (tab === 'cloud') state.selectedHourInDay = m.peakWindowHour;
    else if (tab === 'trek')
      state.selectedHourInDay = m.capeMax >= 500 ? m.thunderPeakHour : m.coldestHour ?? m.srHourExact ?? 6;
    else if (tab === 'astro')
      state.selectedHourInDay = m.bestAstroIsNextDay ? m.bestEveningHour ?? 23 : m.bestAstroHour ?? 23;
    else state.selectedHourInDay = m.srHourExact ?? 6;
  }
  document.getElementById('detail-modal')?.classList.remove('hidden');
  updateModalHeaderTitle();
  const gmapEl = document.getElementById('modal-gmap') as HTMLAnchorElement | null;
  if (gmapEl) gmapEl.href = `https://www.google.com/maps?q=${state.currentSpot.lat},${state.currentSpot.lon}`;
  switchModalTab(tab);
}

export function closeDetailModal(): void {
  document.getElementById('detail-modal')?.classList.add('hidden');
}

export function switchModalTab(tab: 'weather' | 'cloud' | 'trek' | 'sun' | 'astro'): void {
  state.activeModalTab = tab;
  (['weather', 'cloud', 'trek', 'sun', 'astro'] as const).forEach(t => {
    const btn = document.getElementById(`mtab-${t}`);
    if (!btn) return;
    btn.className =
      t === tab
        ? 'py-2 rounded-xl bg-emerald-600 text-white transition shadow'
        : 'py-2 rounded-xl text-slate-400 hover:text-white transition';
  });
  renderModalContent();
}

export function selectHourlyPoint(hr: number): void {
  state.selectedHourInDay = hr;
  updateModalHeaderTitle();
  renderModalContent();
}

export function setModalDay(dayIdx: number): void {
  state.selectedDayIndex = dayIdx;
  renderModalContent();
}

export function jumpToAstroNextDay(dayIdx: number, hr: number): void {
  state.selectedDayIndex = dayIdx;
  state.selectedHourInDay = hr;
  updateModalHeaderTitle();
  renderModalContent();
}

export function handleSmoothHourSlide(hr: number): void {
  if (hr === state.selectedHourInDay) return;
  state.selectedHourInDay = hr;

  const slider = document.getElementById('celestial-hour-slider') as HTMLInputElement | null;
  if (slider) {
    slider.style.setProperty('--slider-pct', `${((hr / 23) * 100).toFixed(1)}%`);
    const selX = 18 + (hr / 23) * (460 - 36);
    const sunYs = JSON.parse(slider.dataset.sunYs || '[]') as number[];
    const selY = sunYs[hr] ?? 82;
    const shortDate = slider.dataset.shortDate || '';

    const line = document.getElementById('celestial-guide-line');
    const dot = document.getElementById('celestial-guide-dot');
    const dateTxt = document.getElementById('celestial-guide-date');
    const badge = document.getElementById('celestial-badge-time');

    if (line) {
      line.setAttribute('x1', String(selX));
      line.setAttribute('x2', String(selX));
    }
    if (dot) {
      dot.setAttribute('cx', String(selX));
      dot.setAttribute('cy', String(selY));
    }
    if (dateTxt) {
      dateTxt.setAttribute('x', String(selX));
    }
    if (badge) {
      badge.textContent = `${String(hr).padStart(2, '0')}:00 • ${shortDate}`;
    }
  }

  document.querySelectorAll('#celestial-quick-hours button').forEach(node => {
    const btn = node as HTMLElement;
    const qh = parseInt(btn.dataset.qhr || '-1', 10);
    btn.className =
      qh === hr
        ? 'shrink-0 min-w-[46px] px-1.5 py-1.5 rounded-xl border text-center transition bg-emerald-500/20 border-emerald-400 text-white shadow'
        : 'shrink-0 min-w-[46px] px-1.5 py-1.5 rounded-xl border text-center transition bg-[#151b23] border-white/5 text-slate-400 hover:text-white hover:border-white/20';
    if (qh === hr) btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  });

  updateModalHeaderTitle();

  if (sliderRafId) cancelAnimationFrame(sliderRafId);
  sliderRafId = requestAnimationFrame(() => {
    const box = document.getElementById('celestial-timeline-box');
    const body = document.getElementById('modal-dynamic-body');
    if (!box || !body) return;

    const preservedBox = box;
    renderModalContent();
    const newBox = document.getElementById('celestial-timeline-box');
    if (newBox && newBox.parentNode) {
      newBox.parentNode.replaceChild(preservedBox, newBox);
    }
  });
}

export function renderModalContent(): void {
  const body = document.getElementById('modal-dynamic-body');
  const daySelectorContainer = document.getElementById('modal-day-selector');
  if (!body || !daySelectorContainer) return;

  if (!state.weatherDaysCache.length) {
    daySelectorContainer.innerHTML = '';
    body.innerHTML = `
                <div class="sr-card rounded-2xl p-6 text-center space-y-3">
                    <i class="fa-solid fa-satellite-dish text-rose-400 text-2xl"></i>
                    <div class="text-sm font-bold text-white">Chưa nhận được phản hồi từ máy chủ khí tượng</div>
                    <button onclick="retryLiveFetch()" class="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white">Tải dữ liệu thật ngay</button>
                </div>
            `;
    return;
  }

  const m = state.weatherDaysCache[state.selectedDayIndex] || state.weatherDaysCache[0];
  const hrSlot = m.hourly24[state.selectedHourInDay] || m.hourly24[6];
  updateModalHeaderTitle();

  daySelectorContainer.innerHTML = state.weatherDaysCache
    .map((day, idx) => {
      const dt = new Date(`${day.dateStr}T12:00:00+07:00`);
      const lbl = idx === 0 ? 'Hôm nay' : `${dt.getDate()}/${dt.getMonth() + 1}`;
      const farDot = idx >= 7 ? `<span class="ml-1 text-[9px] text-amber-400">•</span>` : '';
      return `<button data-mday="${idx}" onclick="setModalDay(${idx})" class="px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap border transition ${idx === state.selectedDayIndex ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300' : 'bg-[#141920] border-white/10 text-slate-400'}">${lbl}${farDot}</button>`;
    })
    .join('');
  requestAnimationFrame(() => {
    const activeDayBtn = daySelectorContainer.querySelector(`[data-mday="${state.selectedDayIndex}"]`);
    if (activeDayBtn) activeDayBtn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  });

  const ensBox = m.ens
    ? `<div class="px-3 py-2 rounded-xl bg-[#0e1217] border border-white/10 text-[11px] text-slate-300"><strong class="${m.horizonConfidence.badge}">${m.horizonConfidence.label}</strong> • ${m.ens.members} kịch bản ECMWF ENS<br>${ensembleLine(m)}</div>`
    : '';
  const farHorizonNotice =
    ensBox +
    (state.selectedDayIndex >= 7
      ? `<div class="px-3 py-2 rounded-xl bg-amber-950/50 border border-amber-500/35 text-[11px] text-amber-200 flex items-center gap-2"><i class="fa-solid fa-clock-rotate-left text-amber-400"></i><span><strong>${state.selectedDayIndex >= 10 ? 'Chỉ tham khảo xu thế' : 'Dự báo tầm xa'} (Ngày ${state.selectedDayIndex + 1}/${state.weatherDaysCache.length}):</strong> ${state.selectedDayIndex >= 10 ? 'Giờ và vị trí mưa/mây có thể lệch cả ngày.' : 'Khung giờ mưa/mây có thể xê dịch ±3–6 tiếng.'} Số liệu từng giờ được nội suy từ bước 3–6 giờ. Nên kiểm tra lại trước khi xuất phát 48 giờ.</span></div>`
      : '');

  if (state.activeModalTab === 'weather') {
    const uvLabel =
      hrSlot.uv >= 8 ? 'Rất cao' : hrSlot.uv >= 6 ? 'Cao' : hrSlot.uv >= 3 ? 'Trung bình' : 'Thấp';
    const uvColor =
      hrSlot.uv >= 6 ? 'text-rose-400' : hrSlot.uv >= 3 ? 'text-amber-300' : 'text-emerald-400';

    body.innerHTML = `
                ${farHorizonNotice}
                ${buildCelestialTimelineSVG(m)}

                <div class="sr-card rounded-3xl p-5 text-center space-y-1.5">
                    <div class="text-4xl mb-1">${hrSlot.wmo.icon}</div>
                    <div class="text-lg font-extrabold text-white">${hrSlot.wmo.label}</div>
                    <div class="text-xs text-slate-400 font-medium">
                        Mây ${hrSlot.cTot}% • mưa ${hrSlot.rainProb}% • <span class="text-white font-bold">${hrSlot.temp}°C</span>
                    </div>
                    ${hrSlot.gridBiasCorrected ? `<div class="inline-block mt-1 px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-500/35 text-[10px] text-cyan-300 font-medium">📡 Đã lọc sương mù ô lưới thấp (${state.currentSpot.modelGridElevation}m) • Đỉnh thực ${state.currentSpot.elevation}m thoáng trên mây</div>` : ''}
                </div>

                <div class="flex items-center gap-2 text-sm font-bold text-slate-200 px-1 pt-1">
                    <i class="fa-solid fa-temperature-half text-rose-400"></i> Môi trường & Gió (${hrSlot.timeStr})
                </div>

                <div class="grid grid-cols-2 gap-2.5">
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center justify-between">
                            <span class="flex items-center gap-1.5"><i class="fa-solid fa-temperature-half text-rose-400"></i> Nhiệt độ</span>
                            <span class="text-[10px] font-mono text-slate-500">${m.tempMin}°..${m.tempMax}°</span>
                        </div>
                        <div class="text-xl font-extrabold text-white mt-1 font-mono">${hrSlot.temp}°C</div>
                        <div class="mini-bar-track"><div class="mini-bar-fill bg-gradient-to-r from-cyan-400 via-emerald-400 to-rose-400" style="width:${Math.max(8, Math.min(100, ((hrSlot.temp + 5) / 40) * 100))}%"></div></div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center justify-between">
                            <span class="flex items-center gap-1.5"><i class="fa-solid fa-droplet text-sky-400"></i> Độ ẩm</span>
                            <span class="text-[10px] font-mono text-sky-300">${hrSlot.rh >= 90 ? 'Rất ẩm' : hrSlot.rh >= 70 ? 'Ẩm' : 'Khô ráo'}</span>
                        </div>
                        <div class="text-xl font-extrabold text-white mt-1 font-mono">${hrSlot.rh}%</div>
                        <div class="mini-bar-track"><div class="mini-bar-fill bg-gradient-to-r from-sky-500 to-cyan-300" style="width:${hrSlot.rh}%"></div></div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center justify-between">
                            <span class="flex items-center gap-1.5"><i class="fa-solid fa-water text-cyan-400"></i> Điểm sương</span>
                            <span class="text-[10px] font-mono text-slate-400">Δ ${(hrSlot.temp - hrSlot.dew).toFixed(1)}°</span>
                        </div>
                        <div class="text-xl font-extrabold text-white mt-1 font-mono">${hrSlot.dew}°C</div>
                        <div class="text-[10px] text-slate-400 mt-1">${hrSlot.temp - hrSlot.dew <= 1.5 ? 'Sát bão hòa ngưng tụ' : 'Chưa bão hòa tại đỉnh'}</div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center justify-between">
                            <span class="flex items-center gap-1.5"><i class="fa-solid fa-wind text-teal-300"></i> Gió đỉnh</span>
                            <span class="w-5 h-5 rounded-full bg-teal-500/15 border border-teal-400/35 flex items-center justify-center text-teal-300 text-[10px]" title="Góc gió ${hrSlot.windDirDeg}°">
                                <i class="fa-solid fa-location-arrow wind-compass-arrow" style="transform: rotate(${(hrSlot.windDirDeg + 135) % 360}deg)"></i>
                            </span>
                        </div>
                        <div class="text-xl font-extrabold text-white mt-1 font-mono">${hrSlot.wind} <span class="text-xs font-bold text-teal-300">km/h ${hrSlot.windDirText}</span></div>
                        <div class="mini-bar-track"><div class="mini-bar-fill bg-gradient-to-r from-emerald-400 to-amber-400" style="width:${Math.min(100, (hrSlot.wind / 50) * 100)}%"></div></div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center gap-1.5"><i class="fa-solid fa-hurricane text-slate-300"></i> Gió giật</div>
                        <div class="text-xl font-extrabold ${hrSlot.gust >= 45 ? 'text-amber-300' : 'text-white'} mt-1 font-mono">${hrSlot.gust} km/h</div>
                        <div class="mini-bar-track"><div class="mini-bar-fill bg-gradient-to-r from-slate-400 to-rose-400" style="width:${Math.min(100, (hrSlot.gust / 70) * 100)}%"></div></div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center justify-between">
                            <span class="flex items-center gap-1.5"><i class="fa-solid fa-cloud text-slate-300"></i> Mây tổng</span>
                            <span class="text-[9.5px] font-mono text-slate-400">L:${hrSlot.cLow} M:${hrSlot.cMid} H:${hrSlot.cHigh}</span>
                        </div>
                        <div class="text-xl font-extrabold text-white mt-1 font-mono">${hrSlot.cTot}%</div>
                        <div class="mini-bar-track"><div class="mini-bar-fill bg-gradient-to-r from-sky-400 to-indigo-400" style="width:${hrSlot.cTot}%"></div></div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center gap-1.5"><i class="fa-solid fa-eye text-amber-400"></i> Tầm nhìn</div>
                        <div class="text-xl font-extrabold text-white mt-1 font-mono">${hrSlot.visKm} km</div>
                        <div class="mini-bar-track"><div class="mini-bar-fill bg-gradient-to-r from-amber-400 to-emerald-400" style="width:${Math.min(100, (hrSlot.visKm / 24) * 100)}%"></div></div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center gap-1.5"><i class="fa-solid fa-cloud-rain text-sky-400"></i> Mưa</div>
                        <div class="text-xl font-extrabold text-white mt-1 font-mono">${hrSlot.rainMm}mm <span class="text-xs font-normal text-sky-300">(${hrSlot.rainProb}%)</span></div>
                        <div class="mini-bar-track"><div class="mini-bar-fill bg-gradient-to-r from-sky-400 to-blue-500" style="width:${hrSlot.rainProb}%"></div></div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center gap-1.5"><i class="fa-solid fa-smog text-emerald-400"></i> Chỉ số sương</div>
                        <div class="text-xl font-extrabold text-emerald-400 mt-1 font-mono">${hrSlot.fogRisk}%</div>
                        <div class="mini-bar-track"><div class="mini-bar-fill bg-gradient-to-r from-emerald-400 to-amber-400" style="width:${hrSlot.fogRisk}%"></div></div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center gap-1.5"><i class="fa-solid fa-sun text-amber-400"></i> UV Index</div>
                        <div class="text-xl font-extrabold ${uvColor} mt-1 font-mono">${hrSlot.uv} <span class="text-xs font-sans">(${uvLabel})</span></div>
                        <div class="mini-bar-track"><div class="mini-bar-fill bg-gradient-to-r from-emerald-400 via-amber-400 to-rose-500" style="width:${Math.min(100, (hrSlot.uv / 12) * 100)}%"></div></div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center gap-1.5"><i class="fa-solid fa-snowflake text-cyan-300"></i> ${hrSlot.isWindChill ? 'Cảm giác lạnh (Wind Chill)' : 'Nhiệt độ cảm nhận'}</div>
                        <div class="text-xl font-extrabold ${hrSlot.windChill <= 0 ? 'text-cyan-300' : 'text-white'} mt-1 font-mono">${hrSlot.windChill}°C</div>
                        <div class="text-[10px] text-slate-400 mt-0.5">Khi gió giật: ${hrSlot.windChillGust}°C</div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center gap-1.5"><i class="fa-solid fa-icicles text-sky-300"></i> Độ cao đóng băng (0°C)</div>
                        <div class="text-xl font-extrabold text-sky-300 mt-1 font-mono">${hrSlot.freezingLevelASL}m</div>
                        <div class="text-[10px] ${hrSlot.freezingLevelASL <= state.currentSpot.elevation ? 'text-rose-300 font-bold' : 'text-slate-400'} mt-0.5">${hrSlot.freezingLevelASL <= state.currentSpot.elevation ? '⚠️ Đỉnh nằm trên mực 0°C' : `Cao hơn đỉnh ${hrSlot.freezingLevelASL - state.currentSpot.elevation}m`}</div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center gap-1.5"><i class="fa-solid fa-bolt text-amber-400"></i> Dông & Sét (CAPE)</div>
                        <div class="text-xl font-extrabold ${hrSlot.thunderRisk.textColor} mt-1 font-mono">${hrSlot.cape} J/kg</div>
                        <div class="text-[10px] text-slate-400 mt-0.5">${hrSlot.thunderRisk.label}</div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center gap-1.5"><i class="fa-solid fa-cloud-showers-water text-blue-400"></i> Mưa tích lũy 24/48h</div>
                        <div class="text-xl font-extrabold text-white mt-1 font-mono">${hrSlot.rainNext24} / ${hrSlot.rainNext48}mm</div>
                        <div class="text-[10px] text-slate-400 mt-0.5">Tính từ ${hrSlot.timeStr} tới</div>
                    </div>
                </div>
            `;
  } else if (state.activeModalTab === 'cloud') {
    const cm = hrSlot.cloudMetrics;
    const bd = cm.breakdown;
    const slotVTemp = hrSlot.vTemp ?? m.vTemp;
    const slotVDew = hrSlot.vDew ?? m.vDew;

    const gridBiasNote = cm.gridBiasCorrected
      ? ` <span class="text-cyan-300">(Đã hiệu chỉnh loại bỏ nhiễu sương mù ô lưới mô hình ${cm.gridElev}m — đỉnh thực ${state.currentSpot.elevation}m nằm hoàn toàn trên lớp mây)</span>.`
      : '';
    const heightSummaryHtml = cm.isPeakFoggedIn
      ? `Đỉnh đứng cao <strong>${state.currentSpot.elevation}m</strong> đang nằm trong mây mù dày đặc (tầm nhìn <strong>${hrSlot.visKm}km</strong>), che khuất tầm nhìn biển mây.`
      : cm.upperCloudBase != null
        ? `Đỉnh đứng cao <strong>${state.currentSpot.elevation}m</strong>, đáy thung lũng lân cận cao <strong>${state.currentSpot.valleyElevation}m</strong>. Không khí thung lũng khô nên mực ngưng kết (LCL) bị đẩy lên <strong>${cm.upperCloudBase}m</strong> (cao hơn đỉnh <strong>+${Math.max(0, cm.upperCloudBase - state.currentSpot.elevation)}m</strong>) — mây nằm phía trên đầu chứ không tạo biển mây dưới chân.${gridBiasNote}`
        : hrSlot.vCLow < 15
          ? `Đỉnh đứng cao <strong>${state.currentSpot.elevation}m</strong>, đáy thung lũng lân cận cao <strong>${state.currentSpot.valleyElevation}m</strong>. Đáy mây lý thuyết theo điểm sương ở ~<strong>${cm.cloudBaseASL}m</strong>, nhưng độ phủ mây tầng thấp lúc <strong>${hrSlot.timeStr}</strong> chỉ <strong>${hrSlot.vCLow}%</strong> nên chưa hình thành biển mây dưới thung lũng.${gridBiasNote}`
          : `Đỉnh đứng cao <strong>${state.currentSpot.elevation}m</strong>, đáy thung lũng lân cận cao <strong>${state.currentSpot.valleyElevation}m</strong>. ${
              cm.cloudTopASL != null
                ? `Lớp mây bão hòa từ <strong>${cm.cloudBaseASL}m</strong> đến <strong>${cm.cloudTopASL}m</strong> (dày ${cm.cloudThickness}m), đỉnh mây ${(cm.clearance ?? 0) >= 0 ? `nằm dưới đỉnh núi <strong>${cm.clearance}m</strong>` : `vượt đỉnh núi <strong>${-(cm.clearance ?? 0)}m</strong>`}. Độ tin cậy dữ liệu: <strong>${cm.confidence}</strong>.${gridBiasNote}`
                : `Đáy mây ngưng kết tại cao độ <strong>${cm.cloudBaseASL}m</strong> (${cm.peakToBaseDiff < 0 ? `thấp hơn đỉnh ${Math.abs(cm.peakToBaseDiff)}m` : `cao hơn đỉnh +${cm.peakToBaseDiff}m`}).${gridBiasNote}`
            }`;

    const inversionExplainHtml = cm.hasTrueInversion
      ? `Lớp không khí ấm phía trên (<strong>+${cm.maxInvDelta}°C</strong>) hoạt động như nắp đậy giữ biển mây nén chặt dưới thung lũng, khó bị bốc hơi tan sớm.`
      : cm.hasDrySubsidenceCap
        ? `Không khí khô trên cao sụt giáng tạo ranh giới ẩm sắc nét (<strong>${cm.inversionStrength}</strong>), ép mặt biển mây phẳng lì dù nhiệt độ chưa đảo chiều dương.`
        : cm.isIsothermalCap
          ? `Khí quyển ổn định đẳng nhiệt (giảm <strong>${cm.actualLapseRate}°C/km</strong>) giúp hạn chế đối lưu bốc mây, tuy nhiên chưa hình thành nắp nghịch nhiệt đảo chiều thực sự.`
          : `Không có nghịch nhiệt (nhiệt độ giảm đều <strong>${cm.actualLapseRate}°C/km</strong> theo độ cao), mây thung lũng dễ đối lưu bốc lên cao và tan nhanh khi nắng lên.`;

    const jumpPeakBtnHtml =
      state.selectedHourInDay !== m.peakWindowHour && m.peakSlotScore > cm.cloudSeaScore
        ? `<button onclick="selectHourlyPoint(${m.peakWindowHour})" class="w-full py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-[11px] font-bold transition">⚡ Chuyển nhanh tới giờ cao điểm trong ngày (${String(m.peakWindowHour).padStart(2, '0')}:00 • ${m.peakSlotScore}%)</button>`
        : '';

    body.innerHTML = `
                ${farHorizonNotice}
                ${buildCelestialTimelineSVG(m)}

                <div class="p-4 rounded-3xl bg-emerald-950/35 border border-emerald-500/30 space-y-2.5">
                    <div class="flex items-center justify-between">
                        <span class="text-xs font-extrabold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                            <i class="fa-solid fa-mountain"></i> SĂN MÂY 3D (${hrSlot.timeStr})
                        </span>
                        <span class="text-2xl font-black text-emerald-400">${cm.cloudSeaScore}%</span>
                    </div>
                    <div class="text-sm font-bold text-white">${m.dateStr} • ${cm.cloudType === 'Biển mây' ? 'Có biển mây dưới chân' : cm.cloudType}</div>
                    <div class="text-xs font-semibold text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-3 py-1.5">
                        ⏰ ${m.bestCloudWindowLabel}
                    </div>
                    ${cm.burnOffEstimate ? `<div class="text-xs font-medium text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-1.5">🌤️ Cơ chế: <strong>${cm.regimeLabel || cm.cloudType}</strong> • ${cm.burnOffEstimate}</div>` : ''}
                    ${jumpPeakBtnHtml}
                    <p class="text-xs text-slate-300 leading-relaxed">
                        ${heightSummaryHtml}
                    </p>
                </div>

                ${buildVerticalCloudProfileSVG(m, hrSlot, cm)}

                <div class="sr-card rounded-2xl p-4 space-y-2.5">
                    <div class="flex items-center justify-between">
                        <span class="text-xs font-bold text-slate-400 uppercase tracking-wider">PHÂN TÍCH NGUỒN ĐIỂM SĂN MÂY (${hrSlot.timeStr})</span>
                        <span class="text-[11px] font-mono font-bold text-emerald-400">Tổng = ${cm.cloudSeaScore}%</span>
                    </div>
                    <div class="space-y-2 text-xs">
                        <div class="flex justify-between items-center">
                            <span class="text-slate-300">Lớp mây bão hòa (độ phủ mây thấp ${hrSlot.vCLow}%)</span>
                            <span class="font-mono font-bold text-emerald-400">+${bd.ptsValleyCloud}</span>
                        </div>
                        <div class="flex justify-between items-center">
                            <span class="text-slate-300">Khoảng cách an toàn đỉnh – mây${(cm.orographicUpliftM ?? 0) > 0 ? ` (đệm gió ${cm.orographicUpliftM}m)` : ''}</span>
                            <span class="font-mono font-bold ${bd.ptsHeightMargin > 0 ? 'text-emerald-400' : 'text-slate-400'}">+${bd.ptsHeightMargin}</span>
                        </div>
                        <div class="flex justify-between items-center">
                            <span class="text-slate-300">Nắp nghịch nhiệt / nắp khô (${cm.inversionStrength})</span>
                            <span class="font-mono font-bold ${bd.ptsInversionCap > 0 ? 'text-amber-300' : 'text-slate-400'}">+${bd.ptsInversionCap}</span>
                        </div>
                        <div class="flex justify-between items-center">
                            <span class="text-slate-300">Độ êm gió giữ mây (${hrSlot.wind} km/h ${hrSlot.windDirText})</span>
                            <span class="font-mono font-bold ${bd.ptsWindHold > 0 ? 'text-emerald-400' : 'text-slate-400'}">+${bd.ptsWindHold}</span>
                        </div>
                        <div class="flex justify-between items-center">
                            <span class="text-slate-300">Bầu trời trên đỉnh, độ ẩm & hồi ẩm sau mưa${(cm.postRainBoost ?? 0) > 0 ? ` (+${cm.postRainBoost})` : ''}</span>
                            <span class="font-mono font-bold ${bd.ptsClarity > 0 ? 'text-emerald-400' : 'text-slate-400'}">+${bd.ptsClarity}</span>
                        </div>
                    </div>
                </div>

                <div class="sr-card rounded-2xl p-4 space-y-2 border-l-4 ${cm.hasTrueInversion ? 'border-amber-400' : cm.isIsothermalCap ? 'border-cyan-400' : 'border-slate-600'}">
                    <div class="flex items-center justify-between">
                        <span class="text-xs font-extrabold text-amber-300 uppercase tracking-wider">🌡️ LỚP NGHỊCH NHIỆT (INVERSION CAP)</span>
                        <span class="text-xs font-mono font-bold text-white">${cm.inversionStrength}</span>
                    </div>
                    <p class="text-xs text-slate-300 leading-relaxed">
                        Nhiệt độ mực cao 850hPa (~1500m): <strong>${hrSlot.t850 ?? '--'}°C</strong> • Mực 925hPa (~750m): <strong>${hrSlot.t925 ?? '--'}°C</strong> • Thung lũng: <strong>${slotVTemp}°C</strong>.
                        ${inversionExplainHtml}
                    </p>
                </div>

                <div class="sr-card rounded-2xl p-4 space-y-3">
                    <div class="text-xs font-bold text-slate-400 uppercase tracking-wider">DỮ LIỆU MÔ HÌNH HỢP NHẤT (${hrSlot.timeStr})</div>
                    <div class="grid grid-cols-3 gap-2 text-center text-xs">
                        <div class="bg-[#0e1217] p-2.5 rounded-xl border border-emerald-500/40">
                            <div class="text-[10px] text-emerald-400 font-bold">MÂY TẦNG THẤP</div>
                            <div class="text-base font-extrabold text-white mt-1">${hrSlot.cLow}%</div>
                            <div class="text-[10px] text-slate-400">Lũng: ${hrSlot.vCLow}%</div>
                        </div>
                        <div class="bg-[#0e1217] p-2.5 rounded-xl border border-cyan-500/30">
                            <div class="text-[10px] text-cyan-400 font-bold">ĐIỂM SƯƠNG LŨNG</div>
                            <div class="text-base font-extrabold text-white mt-1">${Number(slotVDew).toFixed(1)}°C</div>
                            <div class="text-[10px] text-slate-400">Nhiệt: ${Number(slotVTemp).toFixed(1)}°C</div>
                        </div>
                        <div class="bg-[#0e1217] p-2.5 rounded-xl border border-amber-500/30">
                            <div class="text-[10px] text-amber-400 font-bold">GIÓ ĐỈNH NÚI</div>
                            <div class="text-base font-extrabold text-white mt-1">${hrSlot.wind} km/h</div>
                            <div class="text-[10px] text-slate-400">Hướng ${hrSlot.windDirText}</div>
                        </div>
                    </div>
                </div>
            `;
  } else if (state.activeModalTab === 'trek') {
    const frost = m.frostRisk;
    const dl = m.daylightInfo;
    const hrThunder = hrSlot.thunderRisk;
    const frzDiffHr = hrSlot.freezingLevelASL - state.currentSpot.elevation;

    const safety = m.trekSafety;
    const hrSafety = hrSlot.trekSafety;
    const {
      safetyScore,
      safetyBadge,
      safetyBg,
      trailStateLabel,
      summaryHtml,
      pillars,
      bestWindowLabel,
      avoidWindowLabel,
      gearChecklist,
      exposureFactor
    } = safety;

    const pillarRows = [
      { icon: '🌡️', label: 'Nhiệt & Hạ thân nhiệt / Nắng nóng', risk: pillars.thermal },
      { icon: '⚡', label: 'Dông sét & Đối lưu (CAPE)', risk: pillars.storm },
      { icon: '💨', label: `Gió đỉnh & Sống núi (Hệ số ${exposureFactor}x)`, risk: pillars.wind },
      { icon: '🌧️', label: 'Mưa tích lũy & Trơn trượt / Suối', risk: pillars.trailHydro },
      { icon: '🌫️', label: 'Tầm nhìn & Sương mù định hướng', risk: pillars.visibility }
    ]
      .map(p => {
        const barCol =
          p.risk >= 70 ? 'bg-rose-500' : p.risk >= 45 ? 'bg-amber-400' : p.risk >= 25 ? 'bg-sky-400' : 'bg-emerald-400';
        const txtCol =
          p.risk >= 70
            ? 'text-rose-300'
            : p.risk >= 45
              ? 'text-amber-300'
              : p.risk >= 25
                ? 'text-sky-300'
                : 'text-emerald-300';
        const statusTxt = p.risk >= 70 ? 'Cao' : p.risk >= 45 ? 'Trung bình' : p.risk >= 25 ? 'Nhẹ' : 'An toàn';
        return `
                    <div class="space-y-1">
                        <div class="flex items-center justify-between text-[11px]">
                            <span class="text-slate-300 font-medium">${p.icon} ${p.label}</span>
                            <span class="font-mono font-bold ${txtCol}">${p.risk}/100 (${statusTxt})</span>
                        </div>
                        <div class="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                            <div class="h-full rounded-full ${barCol} transition-all duration-300" style="width:${Math.max(4, p.risk)}%"></div>
                        </div>
                    </div>
                `;
      })
      .join('');

    const gearHtml = (gearChecklist || [])
      .map(
        g => `
                <div class="flex items-start gap-2 text-xs text-slate-200 bg-[#0e1217] px-3 py-2 rounded-xl border border-white/5">
                    <span class="shrink-0">${g.icon}</span>
                    <span>${g.text}</span>
                </div>
            `
      )
      .join('');

    const sigFrostHtml = frost.sigProfile
      ? `
                <div class="mt-2.5 p-2.5 rounded-xl bg-cyan-950/50 border border-cyan-400/35 text-[11px] text-cyan-100 leading-relaxed">
                    <div class="font-bold text-cyan-300 mb-0.5">🏔️ Đặc thù băng giá ${frost.sigProfile.title}:</div>
                    ${frost.sigProfile.note}
                </div>
            `
      : '';

    const scoreColorClass =
      safetyScore >= 75
        ? 'text-emerald-400'
        : safetyScore >= 55
          ? 'text-amber-300'
          : safetyScore >= 35
            ? 'text-orange-400'
            : 'text-rose-400';
    const scoreBarColor =
      safetyScore >= 75
        ? 'from-emerald-500 to-teal-300'
        : safetyScore >= 55
          ? 'from-amber-500 to-yellow-300'
          : safetyScore >= 35
            ? 'from-orange-500 to-amber-400'
            : 'from-rose-600 to-rose-400';

    body.innerHTML = `
                ${farHorizonNotice}
                ${buildCelestialTimelineSVG(m)}

                <div class="p-4 rounded-3xl border ${safetyBg} space-y-3">
                    <div class="flex items-center justify-between gap-2">
                        <div>
                            <span class="text-[10.5px] font-extrabold uppercase tracking-wider opacity-85">🥾 CHỈ SỐ AN TOÀN TREKKING 3D</span>
                            <div class="text-sm font-black mt-0.5">${safetyBadge}</div>
                        </div>
                        <div class="text-right shrink-0">
                            <div class="text-2xl font-black font-mono ${scoreColorClass}">${safetyScore}<span class="text-xs opacity-70">/100</span></div>
                            <div class="text-[10px] font-mono opacity-80">${state.currentSpot.elevation}m ASL</div>
                        </div>
                    </div>

                    <div class="w-full h-2 rounded-full bg-black/40 overflow-hidden">
                        <div class="h-full rounded-full bg-gradient-to-r ${scoreBarColor} transition-all duration-300" style="width:${safetyScore}%"></div>
                    </div>

                    <p class="text-xs leading-relaxed opacity-95">
                        ${summaryHtml}
                    </p>

                    <div class="rounded-2xl bg-black/35 border border-white/10 p-2.5 space-y-1 text-xs">
                        <div class="flex items-center justify-between">
                            <span class="font-bold text-slate-200">⏱️ Lúc ${hrSlot.timeStr}: <span class="${hrSafety.colorClass}">${hrSafety.badge} (${hrSafety.score}/100)</span></span>
                            <span class="text-[10px] font-mono text-slate-400">Yếu tố chính: ${hrSafety.dominantLabel}</span>
                        </div>
                        <div class="text-[11px] text-slate-300">${hrSafety.advice}</div>
                    </div>

                    <div class="grid grid-cols-1 gap-1.5 text-[11px] pt-0.5">
                        <div class="px-2.5 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-200">
                            ✅ <strong>Khung giờ leo lý tưởng:</strong> ${bestWindowLabel}
                        </div>
                        ${avoidWindowLabel ? `<div class="px-2.5 py-1.5 rounded-xl bg-rose-500/15 border border-rose-400/30 text-rose-200">⚠️ <strong>Khung giờ hạn chế:</strong> ${avoidWindowLabel}</div>` : ''}
                    </div>
                </div>

                <div class="sr-card rounded-2xl p-4 space-y-2.5">
                    <div class="flex items-center justify-between">
                        <span class="text-xs font-extrabold text-slate-200 uppercase tracking-wider">📊 PHÂN TÍCH 5 TRỤ CỘT RỦI RO TRONG NGÀY</span>
                        <span class="text-[10px] font-mono text-slate-400">0 = Êm • 100 = Cực đoan</span>
                    </div>
                    <div class="space-y-2.5 pt-1">
                        ${pillarRows}
                    </div>
                </div>

                <div class="sr-card rounded-2xl p-4 space-y-3 border-l-4 ${frost.level === 'ICE_FREEZE' ? 'border-cyan-400' : frost.level === 'FROST_WATCH' ? 'border-sky-400' : 'border-emerald-500'}">
                    <div class="flex items-center justify-between">
                        <span class="text-xs font-extrabold text-cyan-300 uppercase tracking-wider">❄️ CẢM GIÁC LẠNH & BĂNG GIÁ (${hrSlot.timeStr})</span>
                        <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${frost.badgeClass}">${frost.shortBadge || 'Bình thường'}</span>
                    </div>

                    <div class="grid grid-cols-3 gap-2 text-center">
                        <div class="bg-[#0e1217] p-2.5 rounded-xl border border-white/5">
                            <div class="text-[10px] text-slate-400 font-bold">CẢM GIÁC LẠNH</div>
                            <div class="text-base font-black ${hrSlot.windChill <= 0 ? 'text-cyan-300' : 'text-white'} mt-1 font-mono">${hrSlot.windChill}°C</div>
                            <div class="text-[10px] text-slate-400">Thấp nhất: ${m.windChillMin}°C</div>
                        </div>
                        <div class="bg-[#0e1217] p-2.5 rounded-xl border border-white/5">
                            <div class="text-[10px] text-slate-400 font-bold">NHIỆT ĐỘ ĐỈNH</div>
                            <div class="text-base font-black ${hrSlot.temp <= 0 ? 'text-cyan-300' : 'text-amber-300'} mt-1 font-mono">${hrSlot.temp}°C</div>
                            <div class="text-[10px] text-slate-400">Min/Max: ${m.tempMin}°/${m.tempMax}°</div>
                        </div>
                        <div class="bg-[#0e1217] p-2.5 rounded-xl border border-white/5">
                            <div class="text-[10px] text-slate-400 font-bold">MỰC ĐÓNG BĂNG</div>
                            <div class="text-base font-black text-sky-300 mt-1 font-mono">${hrSlot.freezingLevelASL}m</div>
                            <div class="text-[10px] ${frzDiffHr <= 0 ? 'text-rose-300 font-bold' : 'text-slate-400'}">${frzDiffHr <= 0 ? `Dưới đỉnh ${-frzDiffHr}m` : `Trên đỉnh +${frzDiffHr}m`}</div>
                        </div>
                    </div>

                    <div class="text-xs text-slate-200 leading-relaxed">
                        <strong>${frost.headline}:</strong> ${frost.detail}
                        <span class="block text-[11px] text-slate-400 mt-1">Gió lúc ${hrSlot.timeStr}: <strong>${hrSlot.wind} km/h</strong> (giật <strong>${hrSlot.gust} km/h</strong> ➔ cảm giác lạnh tức thời <strong>${hrSlot.windChillGust}°C</strong> • Cực đại ngày <strong>${m.gustMax ?? hrSlot.gust} km/h</strong>).</span>
                    </div>
                    ${sigFrostHtml}
                </div>

                <div class="sr-card rounded-2xl p-4 space-y-3 border-l-4 ${m.capeMax >= 500 ? 'border-amber-400' : 'border-blue-400'}">
                    <div class="flex items-center justify-between">
                        <span class="text-xs font-extrabold text-amber-300 uppercase tracking-wider">⚡ DÔNG SÉT (CAPE) & MƯA 24/48H</span>
                        <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${hrThunder.badgeClass}">${hrThunder.shortLabel}</span>
                    </div>

                    <div class="grid grid-cols-3 gap-2 text-center">
                        <div class="bg-[#0e1217] p-2.5 rounded-xl border border-white/5">
                            <div class="text-[10px] text-amber-400 font-bold">CAPE (${hrSlot.timeStr})</div>
                            <div class="text-base font-black ${hrThunder.textColor} mt-1 font-mono">${hrSlot.cape} <span class="text-[10px]">J/kg</span></div>
                            <div class="text-[10px] text-slate-400">Đỉnh: ${m.capeMax} (${String(m.thunderPeakHour).padStart(2, '0')}h)</div>
                        </div>
                        <div class="bg-[#0e1217] p-2.5 rounded-xl border border-white/5">
                            <div class="text-[10px] text-sky-400 font-bold">MƯA TÍCH LŨY 24H</div>
                            <div class="text-base font-black text-white mt-1 font-mono">${m.rain24h} mm</div>
                            <div class="text-[10px] text-slate-400">Cực đại giờ: ${m.maxHourlyRainMm ?? hrSlot.rainMm}mm/h</div>
                        </div>
                        <div class="bg-[#0e1217] p-2.5 rounded-xl border border-white/5">
                            <div class="text-[10px] text-blue-400 font-bold">MƯA TÍCH LŨY 48H</div>
                            <div class="text-base font-black text-white mt-1 font-mono">${m.rain48h} mm${m.isRain48Partial ? ' <span class="text-[10px] font-normal text-slate-400">(24h cuối)</span>' : ''}</div>
                            <div class="text-[10px] text-slate-400">Từ ${hrSlot.timeStr}: ${hrSlot.rainNext48}mm</div>
                        </div>
                    </div>

                    <div class="text-xs text-slate-300 leading-relaxed space-y-1">
                        <div>• <strong>Nguy cơ dông sét:</strong> ${hrThunder.advice}</div>
                        <div>• <strong>Tình trạng đường mòn:</strong> <span class="font-bold ${trailStateLabel.color}">${trailStateLabel.text}</span>${m.prev24hRain > 0 ? ` (24h trước đó đã mưa <strong>${m.prev24hRain}mm</strong>)` : ''}.</div>
                    </div>
                </div>

                <div class="sr-card rounded-2xl p-4 space-y-3 border-l-4 border-emerald-400">
                    <div class="flex items-center justify-between">
                        <span class="text-xs font-extrabold text-emerald-400 uppercase tracking-wider">☀️ ÁNH SÁNG BAN NGÀY & GIỜ XUỐNG NÚI</span>
                        <span class="text-xs font-mono font-bold text-amber-300">${dl.daylightShort} sáng</span>
                    </div>

                    <div class="grid grid-cols-2 gap-2.5">
                        <div class="bg-[#0e1217] p-3 rounded-xl border border-white/5">
                            <div class="text-[10px] text-slate-400 uppercase font-bold">Tổng giờ ánh sáng ban ngày</div>
                            <div class="text-lg font-black text-amber-300 mt-0.5 font-mono">${dl.daylightLong}</div>
                            <div class="text-[10px] text-slate-400 mt-1 font-mono">🌅 ${dl.srStr} ➔ 🌇 ${dl.ssStr} (Chạng vạng ${dl.civilDuskStr})</div>
                        </div>
                        <div class="bg-emerald-950/35 p-3 rounded-xl border border-emerald-500/35">
                            <div class="text-[10px] text-emerald-300 uppercase font-bold">Giờ cuối nên rời đỉnh xuống núi</div>
                            <div class="text-xl font-black text-emerald-400 mt-0.5 font-mono">≤ ${dl.safeDescentStr}</div>
                            <div class="text-[10px] text-slate-300 mt-1">Tối tán rừng lúc ~${dl.forestDarkStr}</div>
                        </div>
                    </div>

                    <div class="text-xs text-slate-300 leading-relaxed space-y-1">
                        <div>• <strong>Khuyến nghị quay đầu (Turnaround Time):</strong> ${dl.adjustmentNote}</div>
                        <div>• <strong>Cơ sở tính toán:</strong> ${dl.descentTierLabel}${dl.terrainLossMins > 0 ? ` • Núi cao hướng Tây (${state.currentSpot.ssBlockingRidgeElev}m, góc ${state.currentSpot.ssHorizonAngle}°) che nắng sớm ~${dl.terrainLossMins} phút.` : '.'}</div>
                    </div>
                </div>

                <div class="sr-card rounded-2xl p-4 space-y-2.5 border-l-4 border-cyan-400">
                    <div class="flex items-center justify-between">
                        <span class="text-xs font-extrabold text-cyan-300 uppercase tracking-wider">🎒 TRANG BỊ & CHECKLIST THEO THỜI TIẾT</span>
                        <span class="text-[10px] font-mono text-slate-400">Tự động hóa</span>
                    </div>
                    <div class="space-y-1.5">
                        ${gearHtml}
                    </div>
                </div>
            `;
  } else if (state.activeModalTab === 'sun') {
    const srDelayMins =
      (state.currentSpot.srHorizonAngle || 0) > 2.5
        ? Math.min(45, Math.round((state.currentSpot.srHorizonAngle - 2.0) * 4))
        : 0;
    const ssEarlyMins =
      (state.currentSpot.ssHorizonAngle || 0) > 2.5
        ? Math.min(45, Math.round((state.currentSpot.ssHorizonAngle - 2.0) * 4))
        : 0;
    const srRidgeNote =
      srDelayMins > 0
        ? `<span class="text-amber-300">⛰️ Có dãy núi cao ${state.currentSpot.srBlockingRidgeElev}m chắn góc ${state.currentSpot.srHorizonAngle}° hướng Đông (Mặt Trời ló rạng muộn hơn ~${srDelayMins} phút).</span>`
        : `<span class="text-emerald-400">✅ Chân trời địa hình hướng Đông thoáng (góc chắn ${state.currentSpot.srHorizonAngle || 0}°).</span>`;

    const ssRidgeNote =
      ssEarlyMins > 0
        ? `<span class="text-amber-300">⛰️ Có dãy núi cao ${state.currentSpot.ssBlockingRidgeElev}m chắn góc ${state.currentSpot.ssHorizonAngle}° hướng Tây (Mặt Trời khuất núi sớm hơn ~${ssEarlyMins} phút).</span>`
        : `<span class="text-emerald-400">✅ Chân trời địa hình hướng Tây thoáng (góc chắn ${state.currentSpot.ssHorizonAngle || 0}°).</span>`;

    const srFogNote = m.srIsFoggedIn
      ? `<span class="text-rose-300 block mt-1">🌫️ Đỉnh đang chìm trong sương mù/mây đặc lúc bình minh (tầm nhìn ~${m.srVisKm ?? m.visKm}km).</span>`
      : '';
    const ssFogNote = m.ssIsFoggedIn
      ? `<span class="text-rose-300 block mt-1">🌫️ Đỉnh đang chìm trong sương mù/mây đặc lúc hoàng hôn (tầm nhìn ~${m.ssVisKm ?? m.visKm}km).</span>`
      : '';

    body.innerHTML = `
                <div class="sr-card rounded-2xl p-4 space-y-2.5">
                    <div class="flex justify-between items-center">
                        <div>
                            <div class="text-xs font-bold text-amber-400 uppercase">🌅 RÁNG BÌNH MINH (${m.srTime})</div>
                            <div class="text-xs text-slate-400 mt-0.5">Cửa sổ ráng 80–160km + Quét 10-mốc DEM</div>
                        </div>
                        <div class="text-2xl font-black text-amber-400">${m.sunriseScore}%</div>
                    </div>
                    <p class="text-xs text-slate-300 leading-relaxed">Mây cản chân trời quang học (80–160km): <strong>${m.eastBlock}%</strong> • Mây cao/trung đón nắng: <strong>${m.srCHigh ?? m.cHigh}% / ${m.srCMid ?? m.cMid}%</strong>.<br>${srRidgeNote}${srFogNote}</p>
                </div>

                <div class="sr-card rounded-2xl p-4 space-y-2.5">
                    <div class="flex justify-between items-center">
                        <div>
                            <div class="text-xs font-bold text-rose-400 uppercase">🌇 RÁNG HOÀNG HÔN (${m.ssTime})</div>
                            <div class="text-xs text-slate-400 mt-0.5">Cửa sổ ráng 80–160km + Quét 10-mốc DEM</div>
                        </div>
                        <div class="text-2xl font-black text-rose-400">${m.sunsetScore}%</div>
                    </div>
                    <p class="text-xs text-slate-300 leading-relaxed">Mây cản chân trời quang học (80–160km): <strong>${m.westBlock}%</strong> • Mây cao/trung đón nắng: <strong>${m.ssCHigh ?? m.cHigh}% / ${m.ssCMid ?? m.cMid}%</strong>.<br>${ssRidgeNote}${ssFogNote}</p>
                </div>
            `;
  } else {
    const celPt = m.celestial24?.[state.selectedHourInDay] || m.celestial24?.[0];
    const gcNow = {
      altDeg: celPt?.gcAltDeg ?? 0,
      azDeg: celPt?.gcAzDeg ?? 180,
      azCompass: celPt?.gcAzCompass ?? 'Nam'
    };
    const mwWindow = m.mwWindow || {
      visible: m.milkyWayVisible,
      maxAlt: 0,
      mwPhotoScore: m.mwPhotoScore,
      mwRatingLabel: m.mwRatingLabel,
      summary: 'Dữ liệu lõi Ngân Hà đang được đồng bộ từ máy chủ.'
    };
    const shortDateStr = m.dateStr.split('-').reverse().slice(0, 2).join('/');
    const nextDayObj = state.weatherDaysCache[state.selectedDayIndex + 1];
    const nextDayJumpBtn =
      m.bestAstroIsNextDay && nextDayObj
        ? `<button onclick="jumpToAstroNextDay(${state.selectedDayIndex + 1}, ${m.bestAstroHour})" class="mt-1.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-500/20 hover:bg-purple-500/30 border border-purple-400/40 text-[10.5px] font-semibold text-purple-200 transition">Xem rạng sáng ${nextDayObj.dateStr.split('-').reverse().slice(0, 2).join('/')} (${m.bestAstroHourLabel}) →</button>`
        : '';

    const moonPctHr = celPt?.moonPct ?? m.moonPct ?? 0;
    const moonAltHr = celPt?.moonAltDeg ?? 0;
    const moonAltText = moonAltHr > 0 ? `Cao ${moonAltHr}°` : `Dưới chân trời (${moonAltHr}°)`;
    const hrEffCloud = hrSlot.effCloud ?? hrSlot.cTot ?? 0;

    body.innerHTML = `
                ${farHorizonNotice}
                ${buildCelestialTimelineSVG(m)}
                <div class="sr-card rounded-2xl p-4 space-y-3">
                    <div class="grid grid-cols-2 gap-2.5">
                        <div class="bg-[#0e1217] border border-purple-500/25 rounded-xl p-3">
                            <div class="text-[10px] font-bold text-purple-300 uppercase">🌌 ĐỘ QUANG TRỜI ĐÊM</div>
                            <div class="text-2xl font-black text-purple-400 mt-0.5">${m.astroScore}%</div>
                            <div class="text-[10.5px] text-slate-300 mt-0.5">Đẹp nhất: <strong class="text-white">${m.bestAstroHourLabel || '23:00'}${m.bestAstroIsNextDay ? ' (rạng sáng hôm sau)' : ''}</strong></div>
                            <div class="text-[10px] text-emerald-300/90 mt-0.5">${m.astroRatingLabel || ''}</div>
                            ${nextDayJumpBtn}
                        </div>

                        <div class="bg-[#0e1217] border border-indigo-500/25 rounded-xl p-3">
                            <div class="text-[10px] font-bold text-indigo-300 uppercase">✨ SĂN LÕI NGÂN HÀ</div>
                            <div class="text-2xl font-black ${mwWindow.visible ? 'text-indigo-300' : 'text-slate-500'} mt-0.5">${mwWindow.visible ? `${mwWindow.mwPhotoScore}%` : 'Khuất'}</div>
                            <div class="text-[10.5px] text-slate-300 mt-0.5">Bortle vùng: <strong class="text-white">${state.currentSpot.bortle}</strong></div>
                            <div class="text-[10px] ${mwWindow.visible ? 'text-indigo-200/90' : 'text-slate-400'} mt-0.5">${mwWindow.mwRatingLabel || ''}</div>
                        </div>
                    </div>

                    <div class="bg-purple-950/35 border border-purple-500/30 rounded-xl p-3 text-xs text-purple-200 leading-relaxed">
                        🔭 <strong>Tọa độ Tâm Ngân Hà (Sagittarius A*) lúc ${hrSlot.timeStr} (${shortDateStr}):</strong><br>
                        Độ cao (Alt): <strong class="text-white">${gcNow.altDeg}°</strong> (${gcNow.altDeg > 0 ? 'Trên đường chân trời' : 'Dưới chân trời'}) • Phương vị (Az): <strong class="text-white">${gcNow.azCompass} (${gcNow.azDeg}°)</strong>
                    </div>

                    <div class="bg-[#0e1217] border border-white/10 rounded-xl p-3 text-xs text-slate-300 leading-relaxed">
                        ✨ ${mwWindow.summary}
                    </div>

                    <div class="grid grid-cols-2 gap-2 text-xs">
                        <div class="bg-[#0e1217] p-2.5 rounded-xl">
                            <span class="text-slate-400 block text-[10px]">Mặt Trăng lúc ${hrSlot.timeStr}</span>
                            <span class="font-bold text-amber-300">${moonPctHr}% • ${moonAltText}</span>
                            <span class="text-[10px] text-slate-400 block mt-0.5">${m.moonStatusNote || 'Lặn lúc ' + m.moonSetStr}</span>
                        </div>
                        <div class="bg-[#0e1217] p-2.5 rounded-xl">
                            <span class="text-slate-400 block text-[10px]">Mây quang học lúc ${hrSlot.timeStr}</span>
                            <span class="font-bold text-cyan-300">${hrEffCloud}%</span>
                            <span class="text-[10px] text-slate-400 block mt-0.5">TB cả đêm: ${m.nightCloud}%</span>
                        </div>
                    </div>
                </div>
            `;
  }
}
