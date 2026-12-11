import { fetchBoardWeather } from '../api/client';
import { state } from '../state/store';
import { escapeHtml, escapeJsStr } from '../utils/html';
import { selectLocation } from './locationAndNav';

export function openWeatherDashboard(): void {
  document.getElementById('weather-dashboard-modal')?.classList.remove('hidden');
  if (state.allSpotsWeatherCache.length > 0) {
    renderAllSpotsWeatherBoard();
    return;
  }
  loadAllSpotsWeather(false);
}

export function closeWeatherDashboard(): void {
  document.getElementById('weather-dashboard-modal')?.classList.add('hidden');
}

export function filterWeatherRegion(reg: string): void {
  state.activeRegionFilter = reg;
  document.querySelectorAll('#region-filter-btns button').forEach(btn => {
    const isAct = btn.getAttribute('data-reg') === reg;
    btn.className = isAct
      ? 'px-3 py-1.5 rounded-xl bg-emerald-600 text-white transition'
      : 'px-3 py-1.5 rounded-xl bg-[#141920] text-slate-400 hover:text-white border border-white/10 transition';
  });
  renderAllSpotsWeatherBoard();
}

export function renderBoardDayButtons(): void {
  const container = document.getElementById('board-day-btns');
  if (!container) return;
  const sampleDays = state.allSpotsWeatherCache[0]?.days || [];
  if (!sampleDays.length) return;
  if (state.activeBoardDay >= sampleDays.length) state.activeBoardDay = 0;

  const dayNamesShort = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  container.innerHTML = sampleDays
    .map((dObj, idx) => {
      const dt = new Date(`${dObj.dateStr}T12:00:00+07:00`);
      const label =
        idx === 0
          ? 'Hôm nay'
          : idx === 1
            ? 'Ngày mai'
            : `${dayNamesShort[dt.getDay()]} ${dt.getDate()}/${dt.getMonth() + 1}`;
      const isAct = idx === state.activeBoardDay;
      return `<button onclick="switchBoardDay(${idx})" data-bday="${idx}" class="px-2.5 py-1.5 rounded-xl whitespace-nowrap transition ${isAct ? 'bg-amber-500/20 border border-amber-400 text-amber-300' : 'bg-[#141920] border border-white/10 text-slate-400 hover:text-white'}">${label}</button>`;
    })
    .join('');
}

export function switchBoardDay(dayIdx: number): void {
  state.activeBoardDay = dayIdx;
  renderBoardDayButtons();
  renderAllSpotsWeatherBoard();
}

export async function loadAllSpotsWeather(forceRefresh = false): Promise<void> {
  const listEl = document.getElementById('all-spots-weather-list');
  if (!listEl) return;

  if (!forceRefresh && state.allSpotsWeatherCache.length > 0) {
    renderAllSpotsWeatherBoard();
    return;
  }

  listEl.innerHTML = `
            <div class="col-span-full sr-card rounded-2xl p-8 text-center space-y-2">
                <i class="fa-solid fa-spinner fa-spin text-emerald-400 text-2xl"></i>
                <div class="text-sm font-bold text-white" id="board-load-progress">Đang đồng bộ thời tiết ECMWF cho 49 đỉnh Trekking & Săn Mây Việt Nam...</div>
                <div class="text-xs text-slate-400">Chia lô chống nghẽn API + Hiệu chỉnh cao độ thực địa + Nghịch nhiệt 850hPa</div>
            </div>
        `;

  try {
    state.allSpotsWeatherCache = await fetchBoardWeather(forceRefresh);
    renderAllSpotsWeatherBoard();
  } catch (err) {
    const is429 = String((err as Error)?.message || '').includes('429');
    listEl.innerHTML = `
                <div class="col-span-full sr-card rounded-2xl p-6 text-center space-y-2">
                    <i class="fa-solid fa-triangle-exclamation text-rose-400 text-xl"></i>
                    <div class="text-sm font-bold text-white">${is429 ? 'Máy chủ Open-Meteo đang giới hạn tần suất (HTTP 429)' : 'Không tải được bảng thời tiết toàn quốc'}</div>
                    <div class="text-xs text-slate-400">${is429 ? 'Vui lòng chờ khoảng 15–20 giây rồi bấm Thử lại.' : 'Kiểm tra kết nối mạng và thử tải lại dữ liệu.'}</div>
                    <button onclick="loadAllSpotsWeather(true)" class="px-4 py-2 rounded-xl bg-emerald-600 text-xs font-bold text-white">Thử lại</button>
                </div>
            `;
  }
}

export function selectSpotFromBoard(lat: number, lon: number, name: string, bortle: number, elev: number): void {
  closeWeatherDashboard();
  void selectLocation(lat, lon, name, bortle, elev);
}

export function renderAllSpotsWeatherBoard(): void {
  const listEl = document.getElementById('all-spots-weather-list');
  if (!listEl || !state.allSpotsWeatherCache.length) return;
  renderBoardDayButtons();

  const kpiEl = document.getElementById('board-kpi-strip');
  if (kpiEl) {
    let cloudCount = 0;
    let frostCount = 0;
    let stormRainCount = 0;
    state.allSpotsWeatherCache.forEach(item => {
      const dItem = item.days[state.activeBoardDay] || item.days[0];
      if (dItem.hasCloudSea) cloudCount++;
      if (
        dItem.tMin <= 2.5 ||
        dItem.windChillMin <= 0 ||
        dItem.frostRisk?.level === 'ICE_FREEZE' ||
        dItem.frostRisk?.level === 'FROST_WATCH'
      ) {
        frostCount++;
      }
      if (dItem.capeMax >= 500 || dItem.rain24h >= 25) stormRainCount++;
    });
    kpiEl.innerHTML = `
                <div onclick="filterWeatherRegion('cloudsea')" class="sr-card rounded-2xl p-2.5 cursor-pointer hover:border-emerald-400/50">
                    <div class="text-[10px] text-slate-400 font-bold">☁️ KÈO BIỂN MÂY</div>
                    <div class="text-lg font-black text-emerald-400 font-mono mt-0.5">${cloudCount}<span class="text-xs text-slate-500 font-normal">/${state.allSpotsWeatherCache.length}</span></div>
                </div>
                <div onclick="filterWeatherRegion('frost')" class="sr-card rounded-2xl p-2.5 cursor-pointer hover:border-cyan-400/50">
                    <div class="text-[10px] text-slate-400 font-bold">❄️ RÉT HẠI / BĂNG</div>
                    <div class="text-lg font-black text-cyan-300 font-mono mt-0.5">${frostCount}<span class="text-xs text-slate-500 font-normal"> đỉnh</span></div>
                </div>
                <div class="sr-card rounded-2xl p-2.5">
                    <div class="text-[10px] text-slate-400 font-bold">⚡ DÔNG / MƯA LỚN</div>
                    <div class="text-lg font-black text-amber-300 font-mono mt-0.5">${stormRainCount}<span class="text-xs text-slate-500 font-normal"> đỉnh</span></div>
                </div>
            `;
  }

  const searchInput = document.getElementById('board-search-input') as HTMLInputElement | null;
  const sortSelect = document.getElementById('board-sort-select') as HTMLSelectElement | null;
  const searchQ = (searchInput?.value || '').trim().toLowerCase();
  const sortMode = sortSelect?.value || 'default';

  const filtered = state.allSpotsWeatherCache.filter(item => {
    if (searchQ && !item.spot.name.toLowerCase().includes(searchQ) && !(item.spot.elevHint || '').toLowerCase().includes(searchQ)) {
      return false;
    }
    const d = item.days[state.activeBoardDay] || item.days[0];
    if (state.activeRegionFilter === 'all') return true;
    if (state.activeRegionFilter === 'cloudsea') return d.hasCloudSea === true;
    if (state.activeRegionFilter === 'cloudsea10d') return item.days.some(dayItem => dayItem.hasCloudSea === true);
    if (state.activeRegionFilter === 'treksafe') return (d.trekSafety?.safetyScore ?? 0) >= 75;
    if (state.activeRegionFilter === 'trek') return item.spot.isTrek === true;
    if (state.activeRegionFilter === 'frost') {
      return (
        d.tMin <= 2.5 ||
        d.windChillMin <= 0 ||
        d.frostRisk.level === 'ICE_FREEZE' ||
        d.frostRisk.level === 'FROST_WATCH' ||
        !!d.frostRisk.sigProfile
      );
    }
    return item.spot.region === state.activeRegionFilter;
  });

  if (sortMode === 'trek_desc') {
    filtered.sort(
      (a, b) =>
        ((b.days[state.activeBoardDay] || b.days[0]).trekSafety?.safetyScore ?? 0) -
        ((a.days[state.activeBoardDay] || a.days[0]).trekSafety?.safetyScore ?? 0)
    );
  } else if (sortMode === 'trek_risk') {
    filtered.sort(
      (a, b) =>
        ((a.days[state.activeBoardDay] || a.days[0]).trekSafety?.safetyScore ?? 100) -
        ((b.days[state.activeBoardDay] || b.days[0]).trekSafety?.safetyScore ?? 100)
    );
  } else if (sortMode === 'cloud_desc') {
    filtered.sort(
      (a, b) =>
        ((b.days[state.activeBoardDay] || b.days[0]).cloudSeaScore ?? 0) -
        ((a.days[state.activeBoardDay] || a.days[0]).cloudSeaScore ?? 0)
    );
  } else if (sortMode === 'temp_asc') {
    filtered.sort(
      (a, b) =>
        ((a.days[state.activeBoardDay] || a.days[0]).tMin ?? 99) -
        ((b.days[state.activeBoardDay] || b.days[0]).tMin ?? 99)
    );
  } else if (sortMode === 'elev_desc') {
    filtered.sort((a, b) => (b.spot.elev ?? 0) - (a.spot.elev ?? 0));
  }

  if (filtered.length === 0) {
    listEl.innerHTML = `
                <div class="col-span-full sr-card rounded-2xl p-6 text-center text-xs text-slate-400">
                    Không có đỉnh núi nào khớp với bộ lọc hiện tại.
                </div>
            `;
    return;
  }

  listEl.innerHTML = filtered
    .map(item => {
      const { spot, days } = item;
      const d = days[state.activeBoardDay] || days[0];
      const ts = d.trekSafety;
      const tsCol =
        ts.safetyScore >= 75
          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
          : ts.safetyScore >= 55
            ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
            : 'bg-rose-500/20 text-rose-300 border-rose-500/45';

      return `
                <div onclick="selectSpotFromBoard(${spot.lat}, ${spot.lon}, '${escapeJsStr(spot.name)}', ${spot.bortle}, ${spot.elev});" class="sr-card hover:border-emerald-400/50 rounded-2xl p-3.5 cursor-pointer transition space-y-2.5">
                    <div class="flex items-start justify-between gap-2">
                        <div>
                            <div class="text-xs font-extrabold text-white leading-snug">${spot.isTrek ? '🥾 ' : ''}${escapeHtml(spot.name)}</div>
                            <div class="text-[10px] text-slate-400 mt-0.5 font-mono">${spot.elevHint || ''} • Bortle ${spot.bortle}</div>
                        </div>
                        <div class="text-right font-mono shrink-0">
                            <div class="text-base font-black text-amber-300">${d.tMin}° ~ ${d.tMax}°</div>
                            <div class="text-[10px] text-cyan-300">Sáng ${String(d.dawnHour ?? 6).padStart(2, '0')}h: ${d.dawnTemp}°C</div>
                        </div>
                    </div>

                    <div class="flex items-center justify-between bg-[#0e1217] rounded-xl px-2.5 py-2 text-xs">
                        <div class="flex items-center gap-2">
                            <span class="text-xl">${d.wmo.icon}</span>
                            <div>
                                <div class="font-bold text-slate-100 text-[11px]">${d.wmo.label}</div>
                                <div class="text-[10px] text-slate-400">Mưa 24/48h: ${d.rain24h}/${d.rain48h}mm${d.isRain48Partial ? ' (24h cuối)' : ''} • Gió: ${d.windMax}km/h</div>
                            </div>
                        </div>
                        ${
                          d.hasCloudSea
                            ? `<span class="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold">☁️ Biển mây ${d.cloudSeaScore}% (${String(d.bestCloudHour ?? 6).padStart(2, '0')}h)</span>`
                            : (() => {
                                const best10d = days.reduce<(typeof days)[number] | null>(
                                  (best, cur) => (cur.cloudSeaScore > (best?.cloudSeaScore ?? -1) ? cur : best),
                                  null
                                );
                                if (state.activeRegionFilter === 'cloudsea10d' && best10d && best10d.hasCloudSea) {
                                  const bDt = new Date(`${best10d.dateStr}T12:00:00+07:00`);
                                  return `<span class="px-2 py-0.5 rounded-full bg-teal-500/20 text-teal-300 border border-teal-500/40 text-[10px] font-bold">🔥 Đỉnh mây ${bDt.getDate()}/${bDt.getMonth() + 1}: ${best10d.cloudSeaScore}%</span>`;
                                }
                                return `<span class="px-2 py-0.5 rounded-full bg-white/5 text-slate-400 text-[10px]">Lũng ${d.cLow}% • Trời ${d.cTot ?? d.cLow}%</span>`;
                              })()
                        }
                    </div>

                    <div class="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono pt-0.5 text-slate-300">
                        <span class="px-1.5 py-0.5 rounded border text-[9.5px] font-bold ${tsCol}">🛡️ ${ts.safetyScore}/100</span>
                        <span class="${d.windChillMin <= 0 ? 'text-cyan-300 font-bold' : ''}">🥶 WC ${d.windChillMin}°C</span>
                        <span class="${d.capeMax >= 500 ? 'text-amber-300 font-bold' : 'text-slate-400'}">⚡ CAPE ${d.capeMax}</span>
                        <span class="text-emerald-300">🥾 ≤${d.daylightInfo.safeDescentStr}</span>
                        ${d.frostRisk.shortBadge ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-sans font-bold ${d.frostRisk.badgeClass}">${d.frostRisk.shortBadge}</span>` : ''}
                    </div>
                </div>
            `;
    })
    .join('');
}
