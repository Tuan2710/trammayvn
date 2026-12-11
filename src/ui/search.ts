import { fetchBortleEstimate, type GeocodeSearchItem, searchGeocode } from '../api/client';
import { state } from '../state/store';
import { escapeHtml, escapeJsStr } from '../utils/html';
import { reverseGeocodeName, selectLocation } from './locationAndNav';

let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let lastGeoItems: GeocodeSearchItem[] = [];

export function toggleSearch(): void {
  const bar = document.getElementById('search-bar');
  const res = document.getElementById('search-results');
  const chips = document.getElementById('quick-peaks-bar');
  if (!bar || !res) return;
  bar.classList.toggle('hidden');
  if (!bar.classList.contains('hidden')) {
    if (chips) chips.classList.add('opacity-0', 'pointer-events-none');
    (document.getElementById('search-input') as HTMLInputElement | null)?.focus();
    renderPresetSpotsList('');
  } else {
    if (chips) chips.classList.remove('opacity-0', 'pointer-events-none');
    res.classList.add('hidden');
  }
}

export function parseGoogleMapsOrCoords(text: string): { lat: number; lon: number; label: string } | null {
  const clean = text.trim();
  const atMatch = clean.match(/@(-?\d+\.\d+),\s*(-?\d+\.\d+)/);
  if (atMatch) return { lat: parseFloat(atMatch[1]), lon: parseFloat(atMatch[2]), label: 'Điểm từ Google Maps' };

  const qMatch = clean.match(/[?&](?:q|ll)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/);
  if (qMatch) return { lat: parseFloat(qMatch[1]), lon: parseFloat(qMatch[2]), label: 'Điểm từ Google Maps' };

  const d3Match = clean.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  if (d3Match) return { lat: parseFloat(d3Match[1]), lon: parseFloat(d3Match[2]), label: 'Điểm từ Google Maps' };

  const coordMatch = clean.match(/^(-?\d+\.\d+)\s*[,;\s]\s*(-?\d+\.\d+)$/);
  if (coordMatch) {
    return {
      lat: parseFloat(coordMatch[1]),
      lon: parseFloat(coordMatch[2]),
      label: `Tọa độ (${coordMatch[1]}, ${coordMatch[2]})`
    };
  }

  return null;
}

export function handleSearchInput(e: KeyboardEvent): void {
  const input = document.getElementById('search-input') as HTMLInputElement | null;
  const q = (input?.value || '').trim();
  if (e.key === 'Enter') {
    executeGlobalSearch();
    return;
  }
  renderPresetSpotsList(q);

  if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
  if (q.length >= 2) {
    searchDebounceTimer = setTimeout(() => {
      void searchGlobalGeocoding(q);
    }, 400);
  }
}

export function renderPresetSpotsList(q: string): void {
  const res = document.getElementById('search-results');
  if (!res) return;
  res.classList.remove('hidden');

  const parsedCoord = parseGoogleMapsOrCoords(q);
  let topHtml = '';
  if (parsedCoord) {
    topHtml = `
                <div onclick="jumpToSearchedPoint(${parsedCoord.lat}, ${parsedCoord.lon}, '${escapeJsStr(parsedCoord.label)}');" class="p-3 bg-emerald-950/60 hover:bg-emerald-900/70 cursor-pointer flex items-center justify-between text-xs border-b border-emerald-500/30">
                    <div>
                        <div class="font-bold text-emerald-300"><i class="fa-solid fa-map-pin mr-1.5"></i>Đi tới tọa độ Google Maps</div>
                        <div class="text-[10px] text-slate-300 font-mono mt-0.5">${parsedCoord.lat}, ${parsedCoord.lon}</div>
                    </div>
                    <span class="px-2 py-1 rounded bg-emerald-500 text-black font-bold text-[10px]">MỞ NGAY</span>
                </div>
            `;
  } else if (q.includes('maps.app.goo.gl') || q.includes('goo.gl/maps')) {
    topHtml = `
                <div class="p-3 bg-amber-950/60 text-xs text-amber-200 border-b border-amber-500/30">
                    <i class="fa-solid fa-circle-info mr-1"></i> Link rút gọn <strong>maps.app.goo.gl</strong> không chứa sẵn tọa độ. Hãy mở link trên trình duyệt, copy URL đầy đủ (chứa <code>@lat,lon</code>) hoặc dán số tọa độ vào đây!
                </div>
            `;
  }

  const matches = state.spots.filter(s => s.name.toLowerCase().includes(q.toLowerCase()));
  const presetHtml = matches
    .map(
      s => `
            <div onclick="selectLocation(${s.lat}, ${s.lon}, '${escapeJsStr(s.name)}', ${s.bortle}, ${s.elev}); toggleSearch();" class="p-2.5 hover:bg-white/10 cursor-pointer flex justify-between items-center text-xs">
                <div>
                    <span class="font-medium text-white">${escapeHtml(s.name)}</span>
                    <span class="block text-[10px] text-slate-400">Điểm săn ảnh đề xuất</span>
                </div>
                <span class="text-[10px] text-emerald-400 font-mono">Bortle ${s.bortle}</span>
            </div>
        `
    )
    .join('');

  res.innerHTML = topHtml + presetHtml + `<div id="global-geo-results"></div>`;
}

export function jumpToGeoItem(i: number): void {
  const it = lastGeoItems[i];
  if (it) void jumpToSearchedPoint(it.lat, it.lon, it.name);
}

export async function searchGlobalGeocoding(query: string): Promise<void> {
  const parsed = parseGoogleMapsOrCoords(query);
  if (parsed) return;

  const targetContainer = document.getElementById('global-geo-results');
  if (!targetContainer) return;
  targetContainer.innerHTML = `<div class="p-2.5 text-[11px] text-cyan-300"><i class="fa-solid fa-spinner fa-spin mr-1.5"></i>Đang tìm địa điểm "${escapeHtml(query)}" trên Google Maps & OSM...</div>`;

  if (state.activeSearchAbortController) state.activeSearchAbortController.abort();
  const searchCtrl = new AbortController();
  state.activeSearchAbortController = searchCtrl;

  try {
    const items = await searchGeocode(query, searchCtrl.signal);
    if (searchCtrl.signal.aborted) return;

    if (items.length === 0) {
      targetContainer.innerHTML = `<div class="p-2.5 text-[11px] text-slate-400">Không tìm thấy địa danh "${escapeHtml(query)}". Hãy thử dán tọa độ từ Google Maps (VD: 21.1489, 105.1614).</div>`;
      return;
    }

    lastGeoItems = items;
    targetContainer.innerHTML = items
      .map(
        (item, gi) => `
                <div onclick="jumpToGeoItem(${gi})" class="p-2.5 hover:bg-white/10 cursor-pointer flex justify-between items-start gap-2 text-xs border-t border-white/5">
                    <div>
                        <div class="font-semibold text-emerald-300 leading-snug"><i class="fa-solid fa-location-dot text-rose-400 mr-1"></i>${escapeHtml(item.name)}</div>
                        <div class="text-[10px] text-slate-400 font-mono mt-0.5">${item.lat}, ${item.lon} • ${escapeHtml(item.source)}</div>
                    </div>
                    <i class="fa-solid fa-arrow-up-right-from-square text-slate-500 text-[10px] mt-1"></i>
                </div>
            `
      )
      .join('');
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') return;
    targetContainer.innerHTML = `<div class="p-2.5 text-[11px] text-rose-400">Lỗi tìm kiếm trực tuyến. Bạn có thể dán trực tiếp tọa độ (Lat, Lon).</div>`;
  }
}

export function executeGlobalSearch(): void {
  const input = document.getElementById('search-input') as HTMLInputElement | null;
  const q = (input?.value || '').trim();
  if (!q) return;
  const parsed = parseGoogleMapsOrCoords(q);
  if (parsed) {
    void jumpToSearchedPoint(parsed.lat, parsed.lon, parsed.label);
  } else {
    void searchGlobalGeocoding(q);
  }
}

export async function jumpToSearchedPoint(lat: number, lon: number, label: string): Promise<void> {
  toggleSearch();
  if (state.map) state.map.setView([lat, lon], 13);
  const bortle = await fetchBortleEstimate(lat, lon);
  void selectLocation(lat, lon, label, bortle);
  if (label.startsWith('Điểm từ') || label.startsWith('Tọa độ')) {
    void reverseGeocodeName(lat, lon);
  }
}
