import { VN_LIGHT_SOURCES } from '../data/spots.ts';
import type { GeoPoint, InternalSpot, TopoType } from '../types.ts';

export const OPENMETEO_PROXY_BASE = "https://openmeteo-proxy.tuandeptrai-thpt.workers.dev";
export const OPENMETEO_DIRECT_BASE = "https://api.open-meteo.com";
export const OPENMETEO_ENSEMBLE_BASE = "https://ensemble-api.open-meteo.com";

export const CACHE_TTL_FORECAST_MS = 30 * 60 * 1000;
export const CACHE_TTL_TERRAIN_MS = 7 * 24 * 3600 * 1000;
export const CACHE_TTL_ENSEMBLE_MS = 3 * 3600 * 1000;
export const CACHE_TTL_SKY_WX_MS = 3600 * 1000;
export const CACHE_TTL_SKY_DEM_MS = 30 * 86400 * 1000;

interface CacheEntry<T> {
  ts: number;
  data: T;
}

const serverCache = new Map<string, CacheEntry<unknown>>();
const storedHorizonAngles = new Map<string, number>();

export function getServerCache<T>(key: string, ttlMs: number): T | null {
  const entry = serverCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts < ttlMs) {
    return entry.data as T;
  }
  return null;
}

export function getServerCacheWithAge<T>(key: string): { ts: number; data: T } | null {
  const entry = serverCache.get(key);
  if (!entry) return null;
  return { ts: entry.ts, data: entry.data as T };
}

export function setServerCache<T>(key: string, data: T): void {
  if (serverCache.size > 1200) {
    const firstKey = serverCache.keys().next().value;
    if (firstKey) serverCache.delete(firstKey);
  }
  serverCache.set(key, { ts: Date.now(), data });
}

export function setStoredHorizonAngle(lat: number, lon: number, angle: number): void {
  storedHorizonAngles.set(`sr_hz_${lat.toFixed(4)}_${lon.toFixed(4)}`, angle);
}

export function getStoredHorizonAngle(lat: number, lon: number): number {
  return storedHorizonAngles.get(`sr_hz_${lat.toFixed(4)}_${lon.toFixed(4)}`) ?? 0;
}

export function parseLatLon(latRaw: unknown, lonRaw: unknown): { lat: number; lon: number } | null {
  const lat = Number(latRaw);
  const lon = Number(lonRaw);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}

export function sleepMs(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

const ALLOWED_UPSTREAM_PREFIXES = [
  OPENMETEO_PROXY_BASE,
  OPENMETEO_DIRECT_BASE,
  OPENMETEO_ENSEMBLE_BASE,
  'https://nominatim.openstreetmap.org/',
  'https://geocoding-api.open-meteo.com/'
];

export async function fetchJsonSafe<T = unknown>(
  url: string,
  timeoutMs = 11000,
  options: { retries?: number; retryDelayMs?: number; headers?: Record<string, string> } = {}
): Promise<T> {
  if (!ALLOWED_UPSTREAM_PREFIXES.some(prefix => url.startsWith(prefix))) {
    throw new Error('Blocked non-allowlisted upstream URL');
  }
  const { retries = 2, retryDelayMs = 1100, headers = {} } = options;

  async function attemptFetchLoop(targetUrl: string, maxRetries: number): Promise<T> {
    let lastErr: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const controller = new AbortController();
      const timerId = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(targetUrl, {
          signal: controller.signal,
          headers: {
            Accept: 'application/json',
            ...headers
          }
        });
        clearTimeout(timerId);
        if (!response.ok) {
          const isRetryable = [429, 502, 503, 504, 522, 524].includes(response.status);
          if (isRetryable && attempt < maxRetries) {
            const jitter = Math.floor(Math.random() * 250);
            await sleepMs(retryDelayMs * Math.pow(2, attempt) + jitter);
            continue;
          }
          throw new Error(`HTTP ${response.status}`);
        }
        return (await response.json()) as T;
      } catch (e) {
        clearTimeout(timerId);
        lastErr = e;
        if (attempt < maxRetries) {
          const jitter = Math.floor(Math.random() * 250);
          await sleepMs(retryDelayMs * Math.pow(2, attempt) + jitter);
          continue;
        }
      }
    }
    throw lastErr;
  }

  try {
    return await attemptFetchLoop(url, retries);
  } catch (primaryErr) {
    if (url.startsWith(OPENMETEO_PROXY_BASE)) {
      const fallbackUrl = OPENMETEO_DIRECT_BASE + url.slice(OPENMETEO_PROXY_BASE.length);
      return await attemptFetchLoop(fallbackUrl, 1);
    }
    throw primaryErr;
  }
}

export function getDestinationPoint(lat: number, lon: number, distanceKm: number, bearingDeg: number): GeoPoint {
  const R = 6371;
  const brng = (bearingDeg * Math.PI) / 180;
  const lat1 = (lat * Math.PI) / 180;
  const lon1 = (lon * Math.PI) / 180;
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(distanceKm / R) +
      Math.cos(lat1) * Math.sin(distanceKm / R) * Math.cos(brng)
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(distanceKm / R) * Math.cos(lat1),
      Math.cos(distanceKm / R) - Math.sin(lat1) * Math.sin(lat2)
    );
  return {
    lat: parseFloat(((lat2 * 180) / Math.PI).toFixed(4)),
    lon: parseFloat(((lon2 * 180) / Math.PI).toFixed(4))
  };
}

export function estimateVNLightPollution(lat: number, lon: number): number {
  let maxCalculatedBortle = 2.1;
  VN_LIGHT_SOURCES.forEach(src => {
    const dKm = Math.sqrt(Math.pow((lat - src.lat) * 111.3, 2) + Math.pow((lon - src.lon) * 105.0, 2));
    if (dKm < src.radius * 1.8) {
      const decay = Math.exp(-Math.pow(dKm / (src.radius * 0.65), 1.4));
      const b = 2.1 + (src.maxBortle - 2.1) * decay;
      if (b > maxCalculatedBortle) maxCalculatedBortle = b;
    }
  });
  return parseFloat(Math.min(9.0, maxCalculatedBortle).toFixed(1));
}

export function inferTopoType(peakElev: number, reliefDrop: number): TopoType {
  if (peakElev >= 2200) return 'high_ridge';
  if (reliefDrop < 280 && peakElev >= 650) return 'isolated_peak';
  if (reliefDrop >= 550 && peakElev >= 1200) return 'saddle_ridge';
  return 'valley_basin';
}

export function getSpotValleyPoint(spot: InternalSpot): GeoPoint {
  if (spot && typeof spot.valLat === 'number' && typeof spot.valLon === 'number') {
    return { lat: spot.valLat, lon: spot.valLon };
  }
  return getDestinationPoint(spot.lat, spot.lon, 4.5, spot.windAspect ?? 135);
}
