import { Router } from 'express';
import { getPublicSpots } from '../data/spots.ts';
import { getAllSpotsWeatherBoard } from '../services/boardService.ts';
import { getEnsembleForLocation, getForecastForLocation } from '../services/forecastService.ts';
import { getSkySiteData } from '../services/skyService.ts';
import { estimateVNLightPollution, fetchJsonSafe, parseLatLon } from '../utils/geoAndHttp.ts';

interface OsmSearchItem {
  display_name?: string;
  lat?: string;
  lon?: string;
}

interface OpenMeteoGeoResponse {
  results?: Array<{
    name?: string;
    admin1?: string;
    country?: string;
    latitude?: number;
    longitude?: number;
  }>;
}

interface OsmReverseResponse {
  address?: {
    peak?: string;
    village?: string;
    town?: string;
    suburb?: string;
    county?: string;
    city?: string;
    state?: string;
    province?: string;
  };
}

export function createApiRouter(): Router {
  const router = Router();

  router.get('/spots', (_req, res) => {
    res.json({ spots: getPublicSpots() });
  });

  router.get('/bortle', (req, res) => {
    const coords = parseLatLon(req.query.lat, req.query.lon);
    if (!coords) {
      res.status(400).json({ error: 'Invalid lat/lon' });
      return;
    }
    res.json({ bortle: estimateVNLightPollution(coords.lat, coords.lon) });
  });

  router.get('/geocode/search', async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!query || query.length > 200) {
      res.status(400).json({ error: 'Invalid search query' });
      return;
    }

    try {
      const [osmRes, omRes] = await Promise.allSettled([
        fetchJsonSafe<OsmSearchItem[]>(
          `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=5&accept-language=vi`,
          8000,
          { retries: 1, headers: { 'User-Agent': 'TramMayApp/28.0' } }
        ),
        fetchJsonSafe<OpenMeteoGeoResponse>(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=4&language=vi&format=json`,
          8000,
          { retries: 1 }
        )
      ]);

      const items: Array<{ name: string; lat: number; lon: number; source: string }> = [];
      if (osmRes.status === 'fulfilled' && Array.isArray(osmRes.value)) {
        osmRes.value.forEach(p => {
          const lat = parseFloat(String(p.lat ?? ''));
          const lon = parseFloat(String(p.lon ?? ''));
          if (Number.isFinite(lat) && Number.isFinite(lon) && p.display_name) {
            items.push({
              name: p.display_name,
              lat: parseFloat(lat.toFixed(4)),
              lon: parseFloat(lon.toFixed(4)),
              source: 'Bản đồ'
            });
          }
        });
      }
      if (omRes.status === 'fulfilled' && omRes.value && Array.isArray(omRes.value.results)) {
        omRes.value.results.forEach(p => {
          if (typeof p.latitude !== 'number' || typeof p.longitude !== 'number' || !p.name) return;
          const fullName = `${p.name}${p.admin1 ? ', ' + p.admin1 : ''}${p.country ? ' (' + p.country + ')' : ''}`;
          if (!items.some(existing => Math.abs(existing.lat - p.latitude!) < 0.02 && Math.abs(existing.lon - p.longitude!) < 0.02)) {
            items.push({
              name: fullName,
              lat: parseFloat(p.latitude.toFixed(4)),
              lon: parseFloat(p.longitude.toFixed(4)),
              source: 'Trạm khí tượng'
            });
          }
        });
      }

      res.json({ items });
    } catch {
      res.status(502).json({ error: 'Geocoding upstream error' });
    }
  });

  router.get('/geocode/reverse', async (req, res) => {
    const coords = parseLatLon(req.query.lat, req.query.lon);
    if (!coords) {
      res.status(400).json({ error: 'Invalid lat/lon' });
      return;
    }
    try {
      const geo = await fetchJsonSafe<OsmReverseResponse>(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${coords.lat}&lon=${coords.lon}&zoom=13&accept-language=vi`,
        5500,
        { retries: 1, headers: { 'User-Agent': 'TramMayApp/28.0' } }
      );
      if (geo?.address) {
        const place =
          geo.address.peak || geo.address.village || geo.address.town || geo.address.suburb || geo.address.county || geo.address.city || '';
        const state = geo.address.state || geo.address.province || '';
        const displayName = place || state ? `${place}${place && state ? ', ' : ''}${state}` : '';
        res.json({ place, state, displayName });
        return;
      }
      res.json({ place: '', state: '', displayName: '' });
    } catch {
      res.json({ place: '', state: '', displayName: '' });
    }
  });

  router.get('/forecast', async (req, res) => {
    const coords = parseLatLon(req.query.lat, req.query.lon);
    if (!coords) {
      res.status(400).json({ error: 'Invalid lat/lon' });
      return;
    }
    const name = typeof req.query.name === 'string' && req.query.name.trim() ? req.query.name.trim().slice(0, 180) : 'Điểm chọn trên bản đồ';
    const bortleRaw = Number(req.query.bortle);
    const bortle = Number.isFinite(bortleRaw) && bortleRaw >= 1 && bortleRaw <= 9 ? bortleRaw : null;
    const peakRaw = Number(req.query.knownPeak);
    const knownPeak = req.query.knownPeak !== undefined && req.query.knownPeak !== '' && Number.isFinite(peakRaw) ? peakRaw : null;
    const valRaw = Number(req.query.knownValley);
    const knownValley = req.query.knownValley !== undefined && req.query.knownValley !== '' && Number.isFinite(valRaw) ? valRaw : null;
    const forceRefresh = req.query.force === '1' || req.query.force === 'true';

    try {
      const payload = await getForecastForLocation(coords.lat, coords.lon, {
        name,
        bortle,
        knownPeak,
        knownValley,
        forceRefresh
      });
      res.json(payload);
    } catch (err) {
      const errWithCode = err as Error & { statusCode?: number };
      const is429 = errWithCode?.statusCode === 429 || String(errWithCode?.message || '').includes('429');
      res.status(is429 ? 429 : 502).json({ error: is429 ? 'HTTP 429' : 'Forecast upstream unavailable' });
    }
  });

  router.get('/ensemble', async (req, res) => {
    const coords = parseLatLon(req.query.lat, req.query.lon);
    if (!coords) {
      res.status(400).json({ error: 'Invalid lat/lon' });
      return;
    }
    const forceRefresh = req.query.force === '1' || req.query.force === 'true';
    try {
      const updates = await getEnsembleForLocation(coords.lat, coords.lon, forceRefresh);
      res.json({ updates });
    } catch {
      res.json({ updates: {} });
    }
  });

  router.get('/board', async (req, res) => {
    const forceRefresh = req.query.force === '1' || req.query.force === 'true';
    try {
      const payload = await getAllSpotsWeatherBoard(forceRefresh);
      res.json(payload);
    } catch (err) {
      const is429 = String((err as Error)?.message || '').includes('429');
      res.status(is429 ? 429 : 502).json({ error: is429 ? 'HTTP 429' : 'Board upstream unavailable' });
    }
  });

  router.get('/sky-site', async (req, res) => {
    const coords = parseLatLon(req.query.lat, req.query.lon);
    if (!coords) {
      res.status(400).json({ error: 'Invalid lat/lon' });
      return;
    }
    try {
      const payload = await getSkySiteData(coords.lat, coords.lon);
      res.json(payload);
    } catch {
      res.status(502).json({ error: 'Sky site upstream unavailable' });
    }
  });

  return router;
}
