import { fetchBortleEstimate } from '../api/client';
import { state } from '../state/store';
import { reverseGeocodeName, selectLocation, setStatusBanner } from './locationAndNav';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let baseMap: any = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let fallbackLayer: any = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let satelliteIrLayer: any = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let rainRadarLayer: any = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let spotMarkersLayer: any = null;
let gmapErrorCount = 0;
let mapClickDebounceTimer: ReturnType<typeof setTimeout> | null = null;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createGoogleTileLayer(mode: 'gmap_dark' | 'gmap_hybrid' | 'gmap_terrain'): any {
  if (mode === 'gmap_hybrid') {
    return L.tileLayer('https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}&hl=vi', {
      maxZoom: 20,
      subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
      attribution: '&copy; Google Maps Satellite'
    });
  }
  if (mode === 'gmap_terrain') {
    return L.tileLayer('https://mt1.google.com/vt/lyrs=p&x={x}&y={y}&z={z}&hl=vi', {
      maxZoom: 20,
      subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
      attribution: '&copy; Google Maps Terrain'
    });
  }
  return L.tileLayer('https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&hl=vi', {
    maxZoom: 20,
    className: 'gmap-dark-filter',
    subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
    attribution: '&copy; Google Maps'
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function attachTileFallback(layer: any): any {
  layer.on('tileerror', () => {
    gmapErrorCount++;
    if (gmapErrorCount >= 6 && !fallbackLayer && state.map) {
      fallbackLayer = L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap & CARTO'
      }).addTo(state.map);
      setStatusBanner('Đã chuyển sang bản đồ nền dự phòng (CARTO Dark)', 'ok');
    }
  });
  return layer;
}

export function setGoogleMapLayer(mode: 'gmap_dark' | 'gmap_hybrid' | 'gmap_terrain'): void {
  if (!state.map) return;
  if (fallbackLayer) {
    state.map.removeLayer(fallbackLayer);
    fallbackLayer = null;
    gmapErrorCount = 0;
  }
  if (baseMap) state.map.removeLayer(baseMap);
  baseMap = attachTileFallback(createGoogleTileLayer(mode)).addTo(state.map);
  state.gmapStyleMode = mode;

  (['gmap_dark', 'gmap_hybrid', 'gmap_terrain'] as const).forEach(m => {
    const btn = document.getElementById(`btn-layer-${m}`);
    if (!btn) return;
    btn.className =
      m === mode
        ? 'px-2.5 py-1.5 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 transition'
        : 'px-2.5 py-1.5 rounded-xl text-slate-300 hover:bg-white/10 transition';
  });
}

export async function initWeatherTileLayers(): Promise<void> {
  try {
    const res = (await fetch('https://api.rainviewer.com/public/weather-maps.json').then(r => r.json())) as {
      satellite?: { infrared?: Array<{ path: string }> };
      radar?: { past?: Array<{ path: string }> };
    };
    if (res?.satellite?.infrared && res.satellite.infrared.length > 0) {
      const latestSat = res.satellite.infrared[res.satellite.infrared.length - 1];
      satelliteIrLayer = L.tileLayer(`https://tilecache.rainviewer.com${latestSat.path}/256/{z}/{x}/{y}/0/0_0.png`, {
        opacity: 0.45,
        maxNativeZoom: 7,
        maxZoom: 20,
        zIndex: 190
      });
    }
    if (res?.radar?.past && res.radar.past.length > 0) {
      const latestPast = res.radar.past[res.radar.past.length - 1];
      rainRadarLayer = L.tileLayer(`https://tilecache.rainviewer.com${latestPast.path}/256/{z}/{x}/{y}/2/1_1.png`, {
        opacity: 0.58,
        maxNativeZoom: 7,
        maxZoom: 20,
        zIndex: 200
      });
    }
    if (!state.map) return;
    if (state.overlayMode === 'ir_sat') {
      if (satelliteIrLayer) {
        satelliteIrLayer.addTo(state.map);
      } else if (rainRadarLayer) {
        cycleSatelliteOverlay();
      } else {
        state.overlayMode = 'radar';
        cycleSatelliteOverlay();
      }
    } else if (state.overlayMode === 'radar' && rainRadarLayer) {
      rainRadarLayer.addTo(state.map);
    }
  } catch {
    // ignore optional satellite layer failure
  }
}

export function cycleSatelliteOverlay(): void {
  const btn = document.getElementById('btn-radar-layer');
  if (!btn || !state.map) return;
  if (satelliteIrLayer && state.map.hasLayer(satelliteIrLayer)) state.map.removeLayer(satelliteIrLayer);
  if (rainRadarLayer && state.map.hasLayer(rainRadarLayer)) state.map.removeLayer(rainRadarLayer);

  if (state.overlayMode === 'ir_sat') {
    state.overlayMode = 'radar';
    if (rainRadarLayer) rainRadarLayer.addTo(state.map);
    btn.className =
      'w-10 py-1.5 rounded-xl bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 flex flex-col items-center justify-center transition';
    btn.innerHTML = `<i class="fa-solid fa-cloud-showers-heavy text-xs"></i><span id="radar-btn-lbl" class="text-[8px] font-bold mt-0.5 leading-none">Radar</span>`;
    setStatusBanner('Lớp phủ: Radar Mưa Doppler (Cập nhật 10 phút)', 'ok');
  } else if (state.overlayMode === 'radar') {
    state.overlayMode = 'off';
    btn.className = 'w-10 py-1.5 rounded-xl hover:bg-white/10 flex flex-col items-center justify-center text-slate-400 transition';
    btn.innerHTML = `<i class="fa-solid fa-layer-group text-xs"></i><span id="radar-btn-lbl" class="text-[8px] font-bold mt-0.5 leading-none">Tắt phủ</span>`;
    setStatusBanner('Đã tắt lớp phủ mây vệ tinh / radar', 'ok');
  } else {
    state.overlayMode = 'ir_sat';
    if (satelliteIrLayer) satelliteIrLayer.addTo(state.map);
    btn.className =
      'w-10 py-1.5 rounded-xl bg-amber-500/20 text-amber-300 border border-amber-500/40 flex flex-col items-center justify-center transition';
    btn.innerHTML = `<i class="fa-solid fa-satellite-dish text-xs"></i><span id="radar-btn-lbl" class="text-[8px] font-bold mt-0.5 leading-none">IR Mây</span>`;
    setStatusBanner('Lớp phủ: Vệ tinh Hồng ngoại Himawari (Soi biển mây)', 'ok');
  }
}

export function renderDefaultSpotMarkers(): void {
  if (!spotMarkersLayer || !state.map) return;
  spotMarkersLayer.clearLayers();
  const zoom = state.map.getZoom();

  state.spots.forEach((spot, idx) => {
    const fillCol = spot.isTrek ? '#f59e0b' : '#10b981';
    const dot = L.circleMarker([spot.lat, spot.lon], {
      radius: spot.isTrek ? 6.5 : 5.5,
      fillColor: fillCol,
      color: '#ffffff',
      weight: 1.5,
      fillOpacity: 0.95
    }).addTo(spotMarkersLayer);

    const onSelect = () => selectLocation(spot.lat, spot.lon, spot.name, spot.bortle, spot.elev);
    dot.on('click', onSelect);

    const showLabel = zoom >= 9 || (zoom >= 8 && idx % 2 === 0) || idx % 3 === 0;
    if (showLabel) {
      const dotColor = spot.isTrek ? 'bg-amber-400' : 'bg-emerald-400';
      const label = L.marker([spot.lat, spot.lon], {
        icon: L.divIcon({
          className: 'map-spot-label',
          html: `<div class="spot-text mt-2 -ml-10 text-center"><span class="w-1.5 h-1.5 rounded-full ${dotColor} inline-block"></span>${spot.short}</div>`
        })
      }).addTo(spotMarkersLayer);
      label.on('click', onSelect);
    }
  });
}

export function initMap(): void {
  const map = L.map('map', {
    center: [state.currentSpot.lat, state.currentSpot.lon],
    zoom: 7,
    zoomControl: false
  });
  state.map = map;
  (window as unknown as Record<string, unknown>).map = map;

  baseMap = attachTileFallback(createGoogleTileLayer('gmap_dark')).addTo(map);
  void initWeatherTileLayers();

  const pinIcon = L.divIcon({
    className: 'custom-pin',
    html: `<div class="relative w-6 h-6 rounded-full bg-rose-500 border-2 border-white shadow-[0_0_16px_rgba(244,63,94,0.85)] flex items-center justify-center pulse-marker"><div class="w-2 h-2 rounded-full bg-white"></div></div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12]
  });
  state.activePin = L.marker([state.currentSpot.lat, state.currentSpot.lon], {
    icon: pinIcon,
    zIndexOffset: 1000
  }).addTo(map);

  spotMarkersLayer = L.layerGroup().addTo(map);
  renderDefaultSpotMarkers();
  map.on('zoomend', () => renderDefaultSpotMarkers());

  map.on('click', (e: { latlng: { lat: number; lng: number } }) => {
    if (mapClickDebounceTimer) clearTimeout(mapClickDebounceTimer);
    mapClickDebounceTimer = setTimeout(async () => {
      const lat = parseFloat(e.latlng.lat.toFixed(4));
      const lon = parseFloat(e.latlng.lng.toFixed(4));
      const bortle = await fetchBortleEstimate(lat, lon);
      void selectLocation(lat, lon, `Tọa độ (${lat}, ${lon})`, bortle);
      void reverseGeocodeName(lat, lon);
    }, 350);
  });
}
