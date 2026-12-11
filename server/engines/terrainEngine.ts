import type { SkyHorizonLayers, TerrainResult } from '../types.ts';
import {
  CACHE_TTL_SKY_DEM_MS,
  CACHE_TTL_TERRAIN_MS,
  OPENMETEO_PROXY_BASE,
  fetchJsonSafe,
  getDestinationPoint,
  getServerCache,
  setServerCache
} from '../utils/geoAndHttp.ts';

interface ElevationApiResponse {
  elevation?: number[];
}

export async function analyzeTerrainAndHorizon(
  lat: number,
  lon: number,
  srAz: number,
  ssAz: number,
  fallbackPeak: number | null = null,
  fallbackValley: number | null = null
): Promise<TerrainResult> {
  const demCacheKey = `sr_dem_v17_${lat.toFixed(4)}_${lon.toFixed(4)}_${Math.round(srAz)}_${Math.round(ssAz)}`;
  const cachedDem = getServerCache<TerrainResult>(demCacheKey, CACHE_TTL_TERRAIN_MS);
  if (cachedDem) {
    return {
      ...cachedDem,
      peakElev: fallbackPeak !== null ? fallbackPeak : cachedDem.peakElev,
      valleyPt: {
        ...cachedDem.valleyPt,
        elevation: fallbackValley !== null ? Math.min(cachedDem.valleyPt.elevation, fallbackValley) : cachedDem.valleyPt.elevation
      }
    };
  }

  // 16 điểm quét thung lũng (8 hướng x 4km & 8km) + 10 mốc DEM hướng Bình Minh + 10 mốc DEM hướng Hoàng Hôn = 36 điểm
  const bearings = [0, 45, 90, 135, 180, 225, 270, 315];
  const ringPoints = [
    ...bearings.map(b => getDestinationPoint(lat, lon, 4.0, b)),
    ...bearings.map(b => getDestinationPoint(lat, lon, 8.0, b))
  ];
  const horizonDists = [1.5, 3.0, 5.0, 8.0, 12.0, 16.0, 20.0, 26.0, 32.0, 40.0];
  const srHorizonPts = horizonDists.map(d => ({ ...getDestinationPoint(lat, lon, d, srAz), distKm: d }));
  const ssHorizonPts = horizonDists.map(d => ({ ...getDestinationPoint(lat, lon, d, ssAz), distKm: d }));

  const allPts = [...ringPoints, ...srHorizonPts, ...ssHorizonPts];
  const lats = [lat, ...allPts.map(p => p.lat)].join(',');
  const lons = [lon, ...allPts.map(p => p.lon)].join(',');

  try {
    const res = await fetchJsonSafe<ElevationApiResponse>(
      `${OPENMETEO_PROXY_BASE}/v1/elevation?latitude=${lats}&longitude=${lons}`,
      10500,
      { retries: 2, retryDelayMs: 900 }
    );
    const elevs = res.elevation;
    if (!Array.isArray(elevs) || elevs.length < 1 + allPts.length) {
      throw new Error('Incomplete DEM response');
    }
    const peakElev = fallbackPeak !== null ? fallbackPeak : Math.round(elevs[0]);

    let minElev = elevs[1] ?? peakElev;
    let valleyPt = { lat: ringPoints[0].lat, lon: ringPoints[0].lon, elevation: minElev };
    for (let i = 1; i <= ringPoints.length; i++) {
      if (elevs[i] < minElev) {
        minElev = elevs[i];
        valleyPt = { lat: ringPoints[i - 1].lat, lon: ringPoints[i - 1].lon, elevation: minElev };
      }
    }
    if (fallbackValley !== null) {
      valleyPt.elevation = Math.min(Math.round(minElev), fallbackValley);
    }

    // Tính góc ngẩng địa hình (Horizon Angle) có tính độ cong Trái Đất + khúc xạ khí quyển (R_eff ~ 8500km)
    let srMaxAngleDeg = 0;
    let srBlockingRidgeElev = peakElev;
    const srStartIdx = 1 + ringPoints.length;
    srHorizonPts.forEach((pt, idx) => {
      const hElev = elevs[srStartIdx + idx];
      const earthCurvDropM = (pt.distKm * pt.distKm * 1000) / (2 * 8500);
      const effectiveDeltaH = hElev - earthCurvDropM - peakElev;
      const angleDeg = (Math.atan2(effectiveDeltaH, pt.distKm * 1000) * 180) / Math.PI;
      if (angleDeg > srMaxAngleDeg) {
        srMaxAngleDeg = angleDeg;
        srBlockingRidgeElev = Math.round(hElev);
      }
    });

    let ssMaxAngleDeg = 0;
    let ssBlockingRidgeElev = peakElev;
    const ssStartIdx = srStartIdx + srHorizonPts.length;
    ssHorizonPts.forEach((pt, idx) => {
      const hElev = elevs[ssStartIdx + idx];
      const earthCurvDropM = (pt.distKm * pt.distKm * 1000) / (2 * 8500);
      const effectiveDeltaH = hElev - earthCurvDropM - peakElev;
      const angleDeg = (Math.atan2(effectiveDeltaH, pt.distKm * 1000) * 180) / Math.PI;
      if (angleDeg > ssMaxAngleDeg) {
        ssMaxAngleDeg = angleDeg;
        ssBlockingRidgeElev = Math.round(hElev);
      }
    });

    const terrainResult: TerrainResult = {
      peakElev,
      valleyPt,
      srHorizonAngle: parseFloat(srMaxAngleDeg.toFixed(1)),
      srBlockingRidgeElev,
      ssHorizonAngle: parseFloat(ssMaxAngleDeg.toFixed(1)),
      ssBlockingRidgeElev
    };
    setServerCache(demCacheKey, terrainResult);
    return terrainResult;
  } catch {
    const vP = getDestinationPoint(lat, lon, 4.2, 135);
    return {
      peakElev: fallbackPeak || 0,
      valleyPt: { lat: vP.lat, lon: vP.lon, elevation: fallbackValley || 0 },
      srHorizonAngle: 0,
      srBlockingRidgeElev: 0,
      ssHorizonAngle: 0,
      ssBlockingRidgeElev: 0
    };
  }
}

export async function analyzeSkyHorizon360(lat: number, lon: number): Promise<SkyHorizonLayers | null> {
  const key = `sr_dem_sky3_${lat.toFixed(3)}_${lon.toFixed(3)}`;
  const cached = getServerCache<SkyHorizonLayers>(key, CACHE_TTL_SKY_DEM_MS);
  if (cached) return cached;

  const D = Math.PI / 180;
  const dists = [0.4, 1.2, 3, 7, 15, 30];
  const pts: Array<{ lat: number; lon: number }> = [{ lat, lon }];
  for (let a = 0; a < 360; a += 10) {
    dists.forEach(d => pts.push(getDestinationPoint(lat, lon, d, a)));
  }

  try {
    const el: number[] = [];
    for (let i = 0; i < pts.length; i += 100) {
      const part = pts.slice(i, i + 100);
      const r = await fetchJsonSafe<ElevationApiResponse>(
        `${OPENMETEO_PROXY_BASE}/v1/elevation?latitude=${part.map(p => (+p.lat).toFixed(5)).join(',')}&longitude=${part.map(p => (+p.lon).toFixed(5)).join(',')}`,
        11000,
        { retries: 1 }
      );
      if (!r?.elevation || r.elevation.length !== part.length) throw new Error('dem');
      el.push(...r.elevation);
    }
    const eye = el[0] + 2;
    const layer = (j0: number, j1: number) =>
      Array.from({ length: 36 }, (_, i) =>
        Math.round(
          Math.max(
            -12,
            ...dists.slice(j0, j1).map((d, j) => Math.atan2(el[1 + i * 6 + j0 + j] - (d * d * 1000) / 17000 - eye, d * 1000) / D)
          ) * 10
        ) / 10
      );
    const hz: SkyHorizonLayers = { near: layer(0, 2), mid: layer(2, 4), far: layer(4, 6) };
    setServerCache(key, hz);
    return hz;
  } catch {
    return null;
  }
}
