import type {
  BoardSpotItem,
  DayForecastResult,
  PublicSpot,
  SanitizedSpotMeta,
  SavedSpotItem
} from '../types';

declare global {
  // Loaded via CDN scripts in index.html
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const L: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const SunCalc: any;
}

export const CACHE_TTL_FORECAST_MS = 30 * 60 * 1000;

export const DEFAULT_SPOT_PUBLIC: PublicSpot = {
  idx: 0,
  name: 'Tà Xùa - Sống lưng khủng long (Sơn La)',
  short: 'Tà Xùa',
  region: 'north',
  isTrek: true,
  elevHint: '1.680m • Săn mây',
  lat: 21.3132,
  lon: 104.4336,
  bortle: 3.3,
  elev: 1680
};

export const INITIAL_CURRENT_SPOT: SanitizedSpotMeta = {
  lat: DEFAULT_SPOT_PUBLIC.lat,
  lon: DEFAULT_SPOT_PUBLIC.lon,
  name: DEFAULT_SPOT_PUBLIC.name,
  short: DEFAULT_SPOT_PUBLIC.short,
  bortle: DEFAULT_SPOT_PUBLIC.bortle,
  elevation: DEFAULT_SPOT_PUBLIC.elev,
  valleyElevation: 950,
  reliefDrop: 730,
  topoTypeLabel: 'Sống núi',
  srHorizonAngle: 0,
  srBlockingRidgeElev: 0,
  ssHorizonAngle: 0,
  ssBlockingRidgeElev: 0,
  modelGridElevation: DEFAULT_SPOT_PUBLIC.elev
};

function loadInitialSavedSpots(): SavedSpotItem[] {
  let list: SavedSpotItem[] = [];
  try {
    list = JSON.parse(
      localStorage.getItem('trammay_saved_vn') ||
        localStorage.getItem('dubao_saved_vn') ||
        localStorage.getItem('skyradar_saved_vn') ||
        '[]'
    ) as SavedSpotItem[];
  } catch {
    list = [];
  }
  const migrations: Array<[number, number, number, number]> = [
    [22.5833, 103.6, 22.58385, 103.58301],
    [22.425, 103.7417, 22.40994, 103.7426],
    [21.5833, 107.4833, 21.65042, 107.43572],
    [21.8433, 106.98, 21.83607, 106.96039],
    [20.6574, 105.0629, 20.745, 104.89],
    [22.6815, 106.2471, 22.78552, 106.31628],
    [22.2667, 103.6833, 22.15017, 103.9702],
    [21.1345, 106.9128, 21.050079, 106.839175]
  ];
  migrations.forEach(([oa, oo, na, no]) => {
    list.forEach(sp => {
      if (Math.abs(sp.lat - oa) < 0.0006 && Math.abs(sp.lon - oo) < 0.0006) {
        sp.lat = na;
        sp.lon = no;
      }
    });
  });
  return list;
}

export interface AppState {
  spots: PublicSpot[];
  currentSpot: SanitizedSpotMeta;
  weatherDaysCache: DayForecastResult[];
  allSpotsWeatherCache: BoardSpotItem[];
  savedSpots: SavedSpotItem[];
  showAll7Days: boolean;
  activeModalTab: 'weather' | 'cloud' | 'trek' | 'sun' | 'astro';
  selectedDayIndex: number;
  selectedHourInDay: number;
  overlayMode: 'ir_sat' | 'radar' | 'off';
  gmapStyleMode: 'gmap_dark' | 'gmap_hybrid' | 'gmap_terrain';
  activeRegionFilter: string;
  activeBoardDay: number;
  activeLocationAbortController: AbortController | null;
  activeGeoAbortController: AbortController | null;
  activeSearchAbortController: AbortController | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  map: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  activePin: any;
}

export const state: AppState = {
  spots: [DEFAULT_SPOT_PUBLIC],
  currentSpot: { ...INITIAL_CURRENT_SPOT },
  weatherDaysCache: [],
  allSpotsWeatherCache: [],
  savedSpots: loadInitialSavedSpots(),
  showAll7Days: false,
  activeModalTab: 'weather',
  selectedDayIndex: 0,
  selectedHourInDay: 6,
  overlayMode: 'ir_sat',
  gmapStyleMode: 'gmap_dark',
  activeRegionFilter: 'all',
  activeBoardDay: 0,
  activeLocationAbortController: null,
  activeGeoAbortController: null,
  activeSearchAbortController: null,
  map: null,
  activePin: null
};

export function persistSavedSpots(): void {
  try {
    localStorage.setItem('trammay_saved_vn', JSON.stringify(state.savedSpots));
  } catch {
    // ignore storage quota errors
  }
}
