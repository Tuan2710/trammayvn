import { CACHE_TTL_FORECAST_MS } from '../state/store';
import type {
  BoardSpotItem,
  EnsembleDayUpdate,
  ForecastResponsePayload,
  PublicSpot,
  SkySiteResponse
} from '../types';
import { getCacheItem, getCacheItemWithAge, setCacheItem } from '../utils/html';

export interface GeocodeSearchItem {
  name: string;
  lat: number;
  lon: number;
  source: string;
}

export interface ReverseGeocodeResult {
  place: string;
  state: string;
  displayName: string;
}

export async function fetchSpots(): Promise<PublicSpot[]> {
  const res = await fetch('/api/spots');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { spots: PublicSpot[] };
  return data.spots || [];
}

export async function fetchBortleEstimate(lat: number, lon: number, signal?: AbortSignal): Promise<number> {
  try {
    const res = await fetch(`/api/bortle?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`, { signal });
    if (!res.ok) return 3.5;
    const data = (await res.json()) as { bortle?: number };
    return typeof data.bortle === 'number' ? data.bortle : 3.5;
  } catch {
    return 3.5;
  }
}

export async function searchGeocode(query: string, signal?: AbortSignal): Promise<GeocodeSearchItem[]> {
  const res = await fetch(`/api/geocode/search?q=${encodeURIComponent(query)}`, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { items?: GeocodeSearchItem[] };
  return data.items || [];
}

export async function reverseGeocode(lat: number, lon: number, signal?: AbortSignal): Promise<ReverseGeocodeResult> {
  const res = await fetch(
    `/api/geocode/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`,
    { signal }
  );
  if (!res.ok) return { place: '', state: '', displayName: '' };
  return (await res.json()) as ReverseGeocodeResult;
}

export async function fetchForecast(
  lat: number,
  lon: number,
  options: {
    name: string;
    bortle?: number | null;
    knownPeak?: number | null;
    forceRefresh?: boolean;
    signal?: AbortSignal;
  }
): Promise<ForecastResponsePayload> {
  const cacheKey = `sr_shell_spot_v28_${lat.toFixed(4)}_${lon.toFixed(4)}`;
  if (!options.forceRefresh) {
    const cached = getCacheItem<ForecastResponsePayload>(cacheKey, CACHE_TTL_FORECAST_MS);
    if (cached && Array.isArray(cached.days) && cached.days.length > 0) {
      return {
        ...cached,
        fromCache: true,
        modelLabel: cached.modelLabel.includes('(Cache)')
          ? cached.modelLabel
          : `${cached.modelLabel} (Cache) • Bấm để làm mới trực tiếp`
      };
    }
  }

  const params = new URLSearchParams({
    lat: String(lat),
    lon: String(lon),
    name: options.name
  });
  if (options.bortle != null) params.set('bortle', String(options.bortle));
  if (options.knownPeak != null) params.set('knownPeak', String(options.knownPeak));
  if (options.forceRefresh) params.set('force', '1');

  try {
    const res = await fetch(`/api/forecast?${params.toString()}`, { signal: options.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const payload = (await res.json()) as ForecastResponsePayload;
    if (Array.isArray(payload.days) && payload.days.length > 0) {
      setCacheItem(cacheKey, payload);
    }
    return payload;
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    const stale = getCacheItemWithAge<ForecastResponsePayload>(cacheKey);
    if (stale?.data && Array.isArray(stale.data.days) && stale.data.days.length > 0) {
      const ageHrs = Math.max(1, Math.round((Date.now() - stale.ts) / 3600000));
      return {
        ...stale.data,
        fromCache: true,
        modelLabel: `Chế độ Offline • Đang dùng bản lưu cách đây ${ageHrs} giờ`
      };
    }
    throw err;
  }
}

export async function fetchEnsemble(
  lat: number,
  lon: number,
  forceRefresh = false,
  signal?: AbortSignal
): Promise<Record<string, EnsembleDayUpdate>> {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lon) });
  if (forceRefresh) params.set('force', '1');
  const res = await fetch(`/api/ensemble?${params.toString()}`, { signal });
  if (!res.ok) return {};
  const data = (await res.json()) as { updates?: Record<string, EnsembleDayUpdate> };
  return data.updates || {};
}

export async function fetchBoardWeather(forceRefresh = false): Promise<BoardSpotItem[]> {
  const boardCacheKey = 'sr_shell_board_v28_14d';
  if (!forceRefresh) {
    const cached = getCacheItem<BoardSpotItem[]>(boardCacheKey, CACHE_TTL_FORECAST_MS);
    if (Array.isArray(cached) && cached.length > 0) {
      return cached;
    }
  }
  const params = new URLSearchParams();
  if (forceRefresh) params.set('force', '1');
  const url = params.toString() ? `/api/board?${params.toString()}` : '/api/board';
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const data = (await res.json()) as { board?: BoardSpotItem[] };
  const list = data.board || [];
  if (list.length > 0) {
    setCacheItem(boardCacheKey, list);
  }
  return list;
}

export async function fetchSkySite(lat: number, lon: number): Promise<SkySiteResponse> {
  const res = await fetch(`/api/sky-site?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return (await res.json()) as SkySiteResponse;
}
