    // =========================================================================
    // 4. ENGINE ECMWF IFS + QUÉT ĐỊA HÌNH CHÂN TRỜI 10-MỐC DEM + LAPSE-RATE
    // ========================================================================= 

    function getDestinationPoint(lat, lon, distanceKm, bearingDeg) {
        const R = 6371;
        const brng = bearingDeg * Math.PI / 180;
        const lat1 = lat * Math.PI / 180;
        const lon1 = lon * Math.PI / 180;
        const lat2 = Math.asin(Math.sin(lat1) * Math.cos(distanceKm / R) + Math.cos(lat1) * Math.sin(distanceKm / R) * Math.cos(brng));
        const lon2 = lon1 + Math.atan2(Math.sin(brng) * Math.sin(distanceKm / R) * Math.cos(lat1), Math.cos(distanceKm / R) - Math.sin(lat1) * Math.sin(lat2));
        return { lat: parseFloat((lat2 * 180 / Math.PI).toFixed(4)), lon: parseFloat((lon2 * 180 / Math.PI).toFixed(4)) };
    }

    function estimateVNLightPollution(lat, lon) {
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

    async function fetchJsonSafe(url, timeoutMs = 11000, options = {}) {
        const { signal: externalSignal = null, retries = 2, retryDelayMs = 1100 } = options;

        async function attemptFetchLoop(targetUrl, maxRetries) {
            for (let attempt = 0; attempt <= maxRetries; attempt++) {
                if (externalSignal?.aborted) {
                    throw new DOMException('Aborted', 'AbortError');
                }

                const timeoutController = new AbortController();
                const onExternalAbort = () => timeoutController.abort();
                if (externalSignal) {
                    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
                }
                const timerId = setTimeout(() => timeoutController.abort(), timeoutMs);

                try {
                    const response = await fetch(targetUrl, { signal: timeoutController.signal });
                    clearTimeout(timerId);
                    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);

                    if (!response.ok) {
                        const isRetryableStatus = [429, 502, 503, 504, 522, 524].includes(response.status);
                        if (isRetryableStatus && attempt < maxRetries) {
                            const jitter = Math.floor(Math.random() * 250);
                            await sleepMs(retryDelayMs * Math.pow(2, attempt) + jitter, externalSignal);
                            continue;
                        }
                        throw new Error("HTTP " + response.status);
                    }
                    return await response.json();
                } catch (e) {
                    clearTimeout(timerId);
                    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);

                    if (externalSignal?.aborted) {
                        throw new DOMException('Aborted', 'AbortError');
                    }
                    if (attempt < maxRetries) {
                        const jitter = Math.floor(Math.random() * 250);
                        await sleepMs(retryDelayMs * Math.pow(2, attempt) + jitter, externalSignal);
                        continue;
                    }
                    throw e;
                }
            }
        }

        try {
            return await attemptFetchLoop(url, retries);
        } catch (primaryErr) {
            if (externalSignal?.aborted || primaryErr?.name === 'AbortError') {
                throw primaryErr;
            }
            // Dự phòng tự động sang api.open-meteo.com nếu Worker Proxy gặp sự cố hoặc hết hạn mức
            if (typeof url === 'string' && url.startsWith(OPENMETEO_PROXY_BASE)) {
                const fallbackUrl = OPENMETEO_DIRECT_BASE + url.slice(OPENMETEO_PROXY_BASE.length);
                return await attemptFetchLoop(fallbackUrl, 1);
            }
            throw primaryErr;
        }
    }

    async function analyzeTerrainAndHorizon(lat, lon, srAz, ssAz, fallbackPeak = null, fallbackValley = null, signal = null) {
        const demCacheKey = `sr_dem_v17_${lat.toFixed(4)}_${lon.toFixed(4)}_${Math.round(srAz)}_${Math.round(ssAz)}`;
        const cachedDem = getCacheItem(demCacheKey, CACHE_TTL_TERRAIN_MS);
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
            const res = await fetchJsonSafe(`${OPENMETEO_PROXY_BASE}/v1/elevation?latitude=${lats}&longitude=${lons}`, 10500, { signal, retries: 2, retryDelayMs: 900 });
            const elevs = res.elevation;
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
                const effectiveDeltaH = (hElev - earthCurvDropM) - peakElev;
                const angleDeg = Math.atan2(effectiveDeltaH, pt.distKm * 1000) * 180 / Math.PI;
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
                const effectiveDeltaH = (hElev - earthCurvDropM) - peakElev;
                const angleDeg = Math.atan2(effectiveDeltaH, pt.distKm * 1000) * 180 / Math.PI;
                if (angleDeg > ssMaxAngleDeg) {
                    ssMaxAngleDeg = angleDeg;
                    ssBlockingRidgeElev = Math.round(hElev);
                }
            });

            const terrainResult = {
                peakElev,
                valleyPt,
                srHorizonAngle: parseFloat(srMaxAngleDeg.toFixed(1)),
                srBlockingRidgeElev,
                ssHorizonAngle: parseFloat(ssMaxAngleDeg.toFixed(1)),
                ssBlockingRidgeElev
            };
            setCacheItem(demCacheKey, terrainResult);
            return terrainResult;
        } catch (e) {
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

    // Góc chắn núi hướng Tây đã quét DEM trước đó (nếu có) để Bảng 48 điểm tính giờ xuống núi đồng bộ với Popup
    function getStoredHorizonAngle(lat, lon) {
        try {
            const v = parseFloat(localStorage.getItem(`sr_hz_${lat.toFixed(4)}_${lon.toFixed(4)}`));
            return isNaN(v) ? 0 : v;
        } catch (e) { return 0; }
    }

    function retryLiveFetch() {
        selectLocation(currentSpot.lat, currentSpot.lon, currentSpot.name, currentSpot.bortle, currentSpot.elevation || null, currentSpot.valleyElevation || null, true);
    }

    async function selectLocation(lat, lon, name, bortle = null, knownPeak = null, knownValley = null, forceRefresh = false) {
        if (!forceRefresh && weatherDaysCache.length > 0 && Math.abs(currentSpot.lat - lat) < 0.0001 && Math.abs(currentSpot.lon - lon) < 0.0001) {
            document.getElementById('floating-popup').classList.remove('hidden');
            switchPopupView('overview');
            return;
        }
        if (activeLocationAbortController) activeLocationAbortController.abort();
        if (activeGeoAbortController) activeGeoAbortController.abort();
        const locController = new AbortController();
        activeLocationAbortController = locController;
        const locSignal = locController.signal;

        const matchedPreset = VIETNAM_SPOTS.find(s => Math.abs(s.lat - lat) < 0.005 && Math.abs(s.lon - lon) < 0.005);
        currentSpot = {
            lat, lon, name,
            bortle: bortle || estimateVNLightPollution(lat, lon),
            topoType: matchedPreset?.topoType || null,
            windAspect: matchedPreset?.windAspect ?? null,
            presetValPt: (matchedPreset?.valLat && matchedPreset?.valLon) ? { lat: matchedPreset.valLat, lon: matchedPreset.valLon } : null
        };

        updateBookmarkButton();
        activePin.setLatLng([lat, lon]);
        map.panTo([lat, lon]);

        const popEl = document.getElementById('floating-popup');
        popEl.classList.remove('hidden', 'popup-minimized');
        const minBtn = document.getElementById('btn-min-popup');
        if (minBtn) minBtn.innerHTML = `<i class="fa-solid fa-chevron-down"></i>`;
        switchPopupView('overview');

        document.getElementById('popup-title').innerText = name;
        document.getElementById('popup-bortle').innerText = `Bortle ${currentSpot.bortle}`;
        document.getElementById('ov-bortle').innerText = `Bortle ${currentSpot.bortle}`;
        document.getElementById('ov-coords').innerText = `${lat}, ${lon}`;
        document.getElementById('btn-gmap').href = `https://www.google.com/maps?q=${lat},${lon}`;

        const bortleDesc = currentSpot.bortle <= 3.0 ? "Trời tối lý tưởng" : currentSpot.bortle <= 4.5 ? "Nông thôn / Vùng cao" : currentSpot.bortle <= 6.5 ? "Vùng đệm / Nhà kính" : "Đô thị sáng";
        document.getElementById('popup-bortle-desc').innerText = `(${bortleDesc})`;
        document.getElementById('ov-bortle-type').innerText = bortleDesc;
        const bPin = document.getElementById('ov-bortle-pin');
        if (bPin) {
            const bPct = Math.max(6, Math.min(94, ((Number(currentSpot.bortle || 3.3) - 1) / 8) * 100));
            bPin.style.left = `${bPct.toFixed(1)}%`;
        }

        const starsCount = Math.max(1, Math.min(5, Math.round(6 - currentSpot.bortle * 0.6)));
        document.getElementById('popup-stars').innerText = '★'.repeat(starsCount) + '☆'.repeat(5 - starsCount);

        setStatusBanner("Đang tải ECMWF IFS + Quét núi chân trời 10-mốc DEM...", "loading");
        const now = new Date();
        const sunTimes = SunCalc.getTimes(now, lat, lon);
        const rawSrAz = sunTimes.sunrise && !isNaN(sunTimes.sunrise.getTime())
            ? (SunCalc.getPosition(sunTimes.sunrise, lat, lon).azimuth * 180 / Math.PI + 180) % 360
            : 90;
        const rawSsAz = sunTimes.sunset && !isNaN(sunTimes.sunset.getTime())
            ? (SunCalc.getPosition(sunTimes.sunset, lat, lon).azimuth * 180 / Math.PI + 180) % 360
            : 270;
        const srAz = isNaN(rawSrAz) ? 90 : rawSrAz;
        const ssAz = isNaN(rawSsAz) ? 270 : rawSsAz;
        const eastMidPt = getDestinationPoint(lat, lon, 80, srAz);
        const eastFarPt = getDestinationPoint(lat, lon, 160, srAz);
        const westMidPt = getDestinationPoint(lat, lon, 80, ssAz);
        const westFarPt = getDestinationPoint(lat, lon, 160, ssAz);

        const terrain = await analyzeTerrainAndHorizon(lat, lon, srAz, ssAz, knownPeak, knownValley, locSignal);
        if (locSignal.aborted) return;
        if (currentSpot.presetValPt) {
            terrain.valleyPt = {
                lat: currentSpot.presetValPt.lat,
                lon: currentSpot.presetValPt.lon,
                elevation: knownValley !== null ? knownValley : terrain.valleyPt.elevation
            };
        }
        currentSpot.elevation = terrain.peakElev;
        currentSpot.valleyElevation = Math.round(terrain.valleyPt.elevation);
        currentSpot.reliefDrop = Math.max(0, currentSpot.elevation - currentSpot.valleyElevation);
        if (!currentSpot.topoType) {
            currentSpot.topoType = inferTopoType(currentSpot.elevation, currentSpot.reliefDrop);
        }
        currentSpot.srHorizonAngle = terrain.srHorizonAngle;
        currentSpot.srBlockingRidgeElev = terrain.srBlockingRidgeElev;
        currentSpot.ssHorizonAngle = terrain.ssHorizonAngle;
        currentSpot.ssBlockingRidgeElev = terrain.ssBlockingRidgeElev;
        try { localStorage.setItem(`sr_hz_${lat.toFixed(4)}_${lon.toFixed(4)}`, String(terrain.ssHorizonAngle || 0)); } catch (e) {}

        document.getElementById('ov-elevation').innerText = `${currentSpot.elevation}m`;
        const topoLabels = { valley_basin: 'Lòng chảo', saddle_ridge: 'Sống núi', high_ridge: 'Đỉnh cao', isolated_peak: 'Núi đơn' };
        document.getElementById('ov-valley-elev').innerText = `Lũng: ${currentSpot.valleyElevation}m • ${topoLabels[currentSpot.topoType] || 'Địa hình'}`;

        const peakHourlyVars = `temperature_2m,relative_humidity_2m,dew_point_2m,precipitation_probability,precipitation,weather_code,surface_pressure,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,wind_speed_10m,wind_gusts_10m,wind_direction_10m,visibility,cape,freezing_level_height,${PROFILE_VARS}`;
        const peakDailyVars = "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,uv_index_max,sunrise,sunset";
        const auxLats = `${terrain.valleyPt.lat},${eastMidPt.lat},${eastFarPt.lat},${westMidPt.lat},${westFarPt.lat}`;
        const auxLons = `${terrain.valleyPt.lon},${eastMidPt.lon},${eastFarPt.lon},${westMidPt.lon},${westFarPt.lon}`;

        // Điểm đỉnh lấy đầy đủ profile mực áp suất; 5 điểm phụ (lũng + 4 mốc quang học) chỉ lấy biến nhẹ; bổ sung best_match cho visibility, UV, 950/900hPa
        async function fetchForecastBundle(model, timeoutMs) {
            const base = `${OPENMETEO_PROXY_BASE}/v1/forecast?models=${model}&timezone=Asia%2FBangkok&forecast_days=10`;
            const [peakRes, auxRes] = await Promise.all([
                fetchJsonSafe(`${base}&latitude=${lat}&longitude=${lon}&hourly=${peakHourlyVars}&daily=${peakDailyVars}`, timeoutMs, { signal: locSignal, retries: 2, retryDelayMs: 1100 }),
                fetchJsonSafe(`${base}&latitude=${auxLats}&longitude=${auxLons}&hourly=${AUX_HOURLY_VARS}`, timeoutMs, { signal: locSignal, retries: 2, retryDelayMs: 1100 })
            ]);
            let suppRes = null;
            if (model === 'ecmwf_ifs025') {
                suppRes = await fetchJsonSafe(
                    `${OPENMETEO_PROXY_BASE}/v1/forecast?models=best_match&timezone=Asia%2FBangkok&forecast_days=10&latitude=${lat}&longitude=${lon}&hourly=${SUPP_HOURLY_VARS}&daily=${SUPP_DAILY_VARS}`,
                    Math.min(timeoutMs, 9000),
                    { signal: locSignal, retries: 1, retryDelayMs: 900 }
                ).catch(() => null);
            }
            const peakObj = mergeSupplementalForecast(
                Array.isArray(peakRes) ? peakRes[0] : peakRes,
                Array.isArray(suppRes) ? suppRes[0] : suppRes
            );
            const auxArr = Array.isArray(auxRes) ? auxRes : [auxRes];
            if (!peakObj?.hourly?.time?.length || auxArr.length < 5) {
                throw new Error("Incomplete weather arrays");
            }
            return [peakObj, ...auxArr];
        }

        const spotCacheKey = `sr_spot_v261_10d_${lat.toFixed(4)}_${lon.toFixed(4)}`;
        const cachedSpotBundle = !forceRefresh ? getCacheItem(spotCacheKey, CACHE_TTL_FORECAST_MS) : null;

        if (cachedSpotBundle && Array.isArray(cachedSpotBundle.batch) && cachedSpotBundle.batch.length === 6) {
            currentSpot.modelGridElevation = Math.round(cachedSpotBundle.batch[0].elevation || currentSpot.elevation);
            build7DaysFromECMWFPrimary(cachedSpotBundle.batch);
            setStatusBanner(`${cachedSpotBundle.modelLabel} (Cache) • Bấm để làm mới trực tiếp`, "ok");
        } else {
            try {
                const ecmwfBatch = await fetchForecastBundle('ecmwf_ifs025', 13000);
                if (locSignal.aborted) return;

                if (Array.isArray(ecmwfBatch) && ecmwfBatch.length === 6 && ecmwfBatch[0].hourly) {
                    currentSpot.modelGridElevation = Math.round(ecmwfBatch[0].elevation || currentSpot.elevation);
                    build7DaysFromECMWFPrimary(ecmwfBatch);
                    const modelLabel = "ECMWF IFS (Worker Proxy) • Quét Núi Chân Trời 10-Mốc DEM + Nghịch Nhiệt 850hPa";
                    setCacheItem(spotCacheKey, { batch: ecmwfBatch, modelLabel });
                    setStatusBanner(modelLabel, "ok");
                } else {
                    throw new Error("ECMWF batch incomplete");
                }
            } catch (err1) {
                if (locSignal.aborted || err1?.name === 'AbortError') return;
                try {
                    await sleepMs(800, locSignal);
                    const stdRes = await fetchForecastBundle('best_match', 12000);
                    if (locSignal.aborted) return;

                    if (Array.isArray(stdRes) && stdRes.length === 6 && stdRes[0].hourly) {
                        currentSpot.modelGridElevation = Math.round(stdRes[0].elevation || currentSpot.elevation);
                        build7DaysFromECMWFPrimary(stdRes);
                        const modelLabel = "High-Res Best Match • Hiệu chỉnh cao độ & Nghịch nhiệt";
                        setCacheItem(spotCacheKey, { batch: stdRes, modelLabel });
                        setStatusBanner(modelLabel, "ok");
                    } else {
                        throw new Error("Incomplete standard response");
                    }
                } catch (err2) {
                    if (locSignal.aborted || err2?.name === 'AbortError') return;
                    let staleRecovered = false;
                    try {
                        const rawStale = localStorage.getItem(spotCacheKey);
                        if (rawStale) {
                            const parsedStale = JSON.parse(rawStale);
                            if (parsedStale?.data?.batch?.length === 6) {
                                currentSpot.modelGridElevation = Math.round(parsedStale.data.batch[0].elevation || currentSpot.elevation);
                                build7DaysFromECMWFPrimary(parsedStale.data.batch);
                                const ageHrs = Math.max(1, Math.round((Date.now() - parsedStale.ts) / 3600000));
                                setStatusBanner(`Chế độ Offline • Đang dùng bản lưu cách đây ${ageHrs} giờ`, "ok");
                                staleRecovered = true;
                            }
                        }
                    } catch (eStale) {}
                    if (!staleRecovered) {
                        weatherDaysCache = [];
                        const is429 = String(err1?.message || '').includes('429') || String(err2?.message || '').includes('429');
                        setStatusBanner(
                            is429
                                ? "API Open-Meteo đang giới hạn tần suất (429) • Đợi 15 giây rồi bấm thử lại"
                                : "Mất kết nối máy chủ khí tượng & chưa có bản lưu offline • Bấm thử lại",
                            "error"
                        );
                    }
                }
            }
        }
        if (locSignal.aborted) return;

        if (weatherDaysCache.length > 0) {
            const today = weatherDaysCache[0];
            checkRunToRunDelta(lat, lon, today);

            if (today.cloudTopASL != null) {
                const gap = currentSpot.elevation - today.cloudTopASL;
                document.getElementById('ov-cloud-base').innerText = `Đỉnh mây: ${today.cloudTopASL}m (${gap >= 0 ? 'dưới đỉnh ' + gap : 'trên đỉnh ' + (-gap)}m)`;
            } else if (today.upperCloudBase != null) {
                const aboveGap = Math.max(0, today.upperCloudBase - currentSpot.elevation);
                document.getElementById('ov-cloud-base').innerText = `Trần mây: ${today.upperCloudBase}m (trên đỉnh +${aboveGap}m)`;
            } else {
                const relToPeak = today.cloudBaseASL - currentSpot.elevation;
                document.getElementById('ov-cloud-base').innerText = `Đáy mây: ${today.cloudBaseASL}m (${relToPeak >= 0 ? '+' : ''}${relToPeak}m)`;
            }
            const cScore = today.peakSlotScore ?? today.cloudSeaScore ?? 0;
            const heroPill = document.getElementById('popup-cloud-hero-pill');
            if (heroPill) {
                heroPill.classList.remove('hidden');
                heroPill.innerText = `☁️ Mây ${cScore}%`;
                heroPill.className = cScore >= 65
                    ? "px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-500/25 text-emerald-300 border border-emerald-400/50 whitespace-nowrap cloud-hot-badge"
                    : cScore >= 40
                        ? "px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-sky-500/20 text-sky-300 border border-sky-400/40 whitespace-nowrap"
                        : "px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/10 text-slate-300 border border-white/10 whitespace-nowrap";
            }
            const qCloud = document.getElementById('ov-quick-cloud');
            const qSr = document.getElementById('ov-quick-sr');
            const qSs = document.getElementById('ov-quick-ss');
            const qAstro = document.getElementById('ov-quick-astro');
            if (qCloud) qCloud.innerText = `${cScore}%`;
            if (qSr) qSr.innerText = `${today.sunriseScore ?? 0}%`;
            if (qSs) qSs.innerText = `${today.sunsetScore ?? 0}%`;
            if (qAstro) qAstro.innerText = `${today.astroScore ?? 0}%`;
            document.getElementById('ov-wmo-icon').innerText = today.wmoInfo.icon;
            document.getElementById('ov-wmo-desc').innerText = today.wmoInfo.label;
            document.getElementById('ov-wmo-sub').innerText = `Mưa: ${today.rainProb}% (${today.rainMm}mm) • Gió ${today.windDirText} ${today.wind}km/h`;
            document.getElementById('ov-temp-range').innerText = `${today.tempMin}° / ${today.tempMax}°`;
            document.getElementById('ov-cloud-window').innerText = today.bestCloudWindowLabel;

            // Cập nhật dải thông số Trekking nhanh trên Popup
            const wcMin = today.windChillMin;
            const wcEl = document.getElementById('ov-trek-wc');
            wcEl.innerText = `${wcMin}°C`;
            wcEl.className = `text-xs font-extrabold font-mono mt-0.5 ${wcMin <= 0 ? 'text-cyan-300' : wcMin <= 5 ? 'text-sky-300' : 'text-white'}`;
            const frzDiff = today.freezingLevelMin - currentSpot.elevation;
            document.getElementById('ov-trek-freeze').innerText = frzDiff <= 0
                ? `❄️ Băng ≤0°C (${today.freezingLevelMin}m)`
                : `Mực 0°C: ${today.freezingLevelMin}m`;

            const capeEl = document.getElementById('ov-trek-cape');
            capeEl.innerText = `CAPE ${today.capeMax}`;
            capeEl.className = `text-xs font-extrabold font-mono mt-0.5 ${today.capeMax >= 1500 ? 'text-rose-400' : today.capeMax >= 500 ? 'text-amber-300' : 'text-emerald-300'}`;
            document.getElementById('ov-trek-rain48').innerText = `24/48h: ${today.rain24h}/${today.rain48h}mm`;

            document.getElementById('ov-trek-descent').innerText = `≤ ${today.daylightInfo.safeDescentStr}`;
            document.getElementById('ov-trek-daylight').innerText = `Sáng: ${today.daylightInfo.daylightShort}`;

            updateOverviewTrekAlertBanner(today);
        } else {
            document.getElementById('ov-cloud-base').innerText = `Đáy mây: Chưa có dữ liệu`;
            document.getElementById('ov-wmo-desc').innerText = `Chưa có dữ liệu thời tiết`;
            document.getElementById('trek-alert-banner').classList.add('hidden');
        }

        render7DayForecastCards();
        if (!document.getElementById('detail-modal').classList.contains('hidden')) {
            renderModalContent();
        }
    }

    // So sánh với lần xem trước của chính người dùng, chỉ khi cách >= 3 giờ (khả năng cao là lần chạy mô hình khác).
    // Không ghi đè mốc cũ nếu chưa đủ 3 giờ để mốc so sánh không bị trượt theo mỗi lần mở.
    function checkRunToRunDelta(lat, lon, todayData) {
        const banner = document.getElementById('run-delta-banner');
        const textEl = document.getElementById('run-delta-text');
        const storageKey = `sr_run_${lat.toFixed(2)}_${lon.toFixed(2)}_${todayData.dateStr}`;
        const MIN_GAP_MS = 3 * 3600 * 1000;
        try {
            const prevRaw = localStorage.getItem(storageKey);
            const snapshot = JSON.stringify({ vCLow: todayData.vCLow, cloudSeaScore: todayData.cloudSeaScore, ts: Date.now() });
            if (!prevRaw) {
                localStorage.setItem(storageKey, snapshot);
            } else {
                const prev = JSON.parse(prevRaw);
                const ageMs = Date.now() - (prev.ts || 0);
                if (ageMs >= MIN_GAP_MS) {
                    localStorage.setItem(storageKey, snapshot);
                    const diff = Math.abs(todayData.vCLow - prev.vCLow);
                    if (diff >= 22) {
                        const ageH = Math.round(ageMs / 3600000);
                        banner.classList.remove('hidden');
                        textEl.innerHTML = `<strong>Độ ổn định: Thấp</strong> — Mây tầng thấp thung lũng thay đổi <strong>${diff}%</strong> so với lần bạn xem cách đây ~${ageH} giờ (có thể do mô hình cập nhật), nên theo dõi thêm trước khi xuất phát xa.`;
                        return;
                    }
                }
            }
        } catch (e) {}
        banner.classList.add('hidden');
    }

    function setStatusBanner(text, type) {
        const icon = document.getElementById('status-icon');
        document.getElementById('storm-status-text').innerText = text;
        if (type === "ok") icon.className = "fa-solid fa-satellite text-emerald-400";
        else if (type === "error") icon.className = "fa-solid fa-triangle-exclamation text-rose-400";
        else icon.className = "fa-solid fa-spinner fa-spin text-cyan-400";
    }

