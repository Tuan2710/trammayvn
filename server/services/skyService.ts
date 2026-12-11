import { analyzeSkyHorizon360 } from '../engines/terrainEngine.ts';
import type { SkyHorizonLayers } from '../types.ts';
import {
  CACHE_TTL_SKY_WX_MS,
  OPENMETEO_PROXY_BASE,
  estimateVNLightPollution,
  fetchJsonSafe,
  getServerCache,
  setServerCache
} from '../utils/geoAndHttp.ts';

export async function getSkySiteData(
  lat: number,
  lon: number
): Promise<{ bortle: number; wx: Record<string, unknown> | null; layers: SkyHorizonLayers | null }> {
  const bortle = estimateVNLightPollution(lat, lon);
  const wxKey = `sr_spot_skywx_${lat.toFixed(3)}_${lon.toFixed(3)}`;

  const wxPromise = (async () => {
    const cached = getServerCache<Record<string, unknown>>(wxKey, CACHE_TTL_SKY_WX_MS);
    if (cached) return cached;
    try {
      const r = await fetchJsonSafe<{ hourly?: Record<string, unknown> & { time?: string[] } }>(
        `${OPENMETEO_PROXY_BASE}/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=Asia%2FBangkok&forecast_days=14&hourly=cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,temperature_2m,dew_point_2m,wind_speed_10m`,
        12000,
        { retries: 1 }
      );
      if (!r?.hourly?.time) return null;
      setServerCache(wxKey, r.hourly);
      return r.hourly;
    } catch {
      return null;
    }
  })();

  const [wx, layers] = await Promise.all([wxPromise, analyzeSkyHorizon360(lat, lon)]);
  return { bortle, wx, layers };
}
