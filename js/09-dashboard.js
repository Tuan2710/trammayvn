    // =========================================================================
    // 8. BẢNG DỰ BÁO THỜI TIẾT TỔNG HỢP TẤT CẢ CÁC ĐIỂM SĂN ẢNH VIỆT NAM
    // =========================================================================
    let allSpotsWeatherCache = [];
    let activeRegionFilter = 'all';
    let activeBoardDay = 0;

    function openWeatherDashboard() {
        document.getElementById('weather-dashboard-modal').classList.remove('hidden');
        if (allSpotsWeatherCache.length > 0) {
            renderAllSpotsWeatherBoard();
            return;
        }
        loadAllSpotsWeather(false);
    }

    function closeWeatherDashboard() {
        document.getElementById('weather-dashboard-modal').classList.add('hidden');
    }

    function filterWeatherRegion(reg) {
        activeRegionFilter = reg;
        document.querySelectorAll('#region-filter-btns button').forEach(btn => {
            const isAct = btn.getAttribute('data-reg') === reg;
            btn.className = isAct
                ? "px-3 py-1.5 rounded-xl bg-emerald-600 text-white transition"
                : "px-3 py-1.5 rounded-xl bg-[#141920] text-slate-400 hover:text-white border border-white/10 transition";
        });
        renderAllSpotsWeatherBoard();
    }

    function renderBoardDayButtons() {
        const container = document.getElementById('board-day-btns');
        if (!container) return;
        const sampleDays = allSpotsWeatherCache[0]?.days || [];
        if (!sampleDays.length) return;
        if (activeBoardDay >= sampleDays.length) activeBoardDay = 0;

        const dayNamesShort = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
        container.innerHTML = sampleDays.map((dObj, idx) => {
            const dt = new Date(`${dObj.dateStr}T12:00:00+07:00`);
            const label = idx === 0
                ? "Hôm nay"
                : idx === 1
                    ? "Ngày mai"
                    : `${dayNamesShort[dt.getDay()]} ${dt.getDate()}/${dt.getMonth() + 1}`;
            const isAct = idx === activeBoardDay;
            return `<button onclick="switchBoardDay(${idx})" data-bday="${idx}" class="px-2.5 py-1.5 rounded-xl whitespace-nowrap transition ${isAct ? 'bg-amber-500/20 border border-amber-400 text-amber-300' : 'bg-[#141920] border border-white/10 text-slate-400 hover:text-white'}">${label}</button>`;
        }).join('');
    }

    function switchBoardDay(dayIdx) {
        activeBoardDay = dayIdx;
        renderBoardDayButtons();
        renderAllSpotsWeatherBoard();
    }

    async function loadAllSpotsWeather(forceRefresh = false) {
        const listEl = document.getElementById('all-spots-weather-list');
        const boardCacheKey = 'sr_all_spots_v262_10d_board';

        if (!forceRefresh) {
            const cachedBoard = getCacheItem(boardCacheKey, CACHE_TTL_FORECAST_MS);
            if (Array.isArray(cachedBoard) && cachedBoard.length === VIETNAM_SPOTS.length) {
                allSpotsWeatherCache = cachedBoard;
                renderAllSpotsWeatherBoard();
                return;
            }
        }

        listEl.innerHTML = `
            <div class="col-span-full sr-card rounded-2xl p-8 text-center space-y-2">
                <i class="fa-solid fa-spinner fa-spin text-emerald-400 text-2xl"></i>
                <div class="text-sm font-bold text-white" id="board-load-progress">Đang đồng bộ thời tiết ECMWF cho 48 đỉnh Trekking & Săn Mây Việt Nam...</div>
                <div class="text-xs text-slate-400">Chia lô chống nghẽn API + Hiệu chỉnh cao độ thực địa + Nghịch nhiệt 850hPa</div>
            </div>
        `;

        const allValleyPts = VIETNAM_SPOTS.map(s => getSpotValleyPoint(s));
        const dailyVars = "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,sunrise,sunset";

        async function fetchBoardInChunks(modelName, includeProfile) {
            const hourlyVars = includeProfile
                ? `temperature_2m,dew_point_2m,relative_humidity_2m,precipitation,weather_code,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,wind_speed_10m,wind_gusts_10m,wind_direction_10m,visibility,cape,freezing_level_height,${PROFILE_VARS}`
                : `temperature_2m,dew_point_2m,relative_humidity_2m,precipitation,weather_code,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,wind_speed_10m,wind_gusts_10m,wind_direction_10m,visibility,cape,freezing_level_height`;

            const chunkSize = 11; // Chia lô 11 điểm/nhóm cho gói dữ liệu 10 ngày chống nghẽn Proxy
            const peakResults = [];
            const valResults = [];

            for (let i = 0; i < VIETNAM_SPOTS.length; i += chunkSize) {
                const progEl = document.getElementById('board-load-progress');
                if (progEl) {
                    progEl.innerText = `Đang đồng bộ nhóm ${Math.floor(i / chunkSize) + 1}/${Math.ceil(VIETNAM_SPOTS.length / chunkSize)} (${Math.min(i + chunkSize, VIETNAM_SPOTS.length)}/${VIETNAM_SPOTS.length} đỉnh)...`;
                }
                const sChunk = VIETNAM_SPOTS.slice(i, i + chunkSize);
                const vChunk = allValleyPts.slice(i, i + chunkSize);

                const sLats = sChunk.map(p => p.lat).join(',');
                const sLons = sChunk.map(p => p.lon).join(',');
                const pUrl = `${OPENMETEO_PROXY_BASE}/v1/forecast?daily=${dailyVars}&hourly=${hourlyVars}&models=${modelName}&timezone=Asia%2FBangkok&forecast_days=10&latitude=${sLats}&longitude=${sLons}`;
                const vUrl = `${OPENMETEO_PROXY_BASE}/v1/forecast?hourly=${AUX_HOURLY_VARS}&models=${modelName}&timezone=Asia%2FBangkok&forecast_days=10&latitude=${vChunk.map(p => p.lat).join(',')}&longitude=${vChunk.map(p => p.lon).join(',')}`;
                const suppBoardPromise = modelName === 'ecmwf_ifs025'
                    ? fetchJsonSafe(`${OPENMETEO_PROXY_BASE}/v1/forecast?hourly=${SUPP_HOURLY_VARS}&models=best_match&timezone=Asia%2FBangkok&forecast_days=10&latitude=${sLats}&longitude=${sLons}`, 11000, { retries: 1, retryDelayMs: 900 }).catch(() => null)
                    : Promise.resolve(null);

                const [pRes, vRes, sRes] = await Promise.all([
                    fetchJsonSafe(pUrl, 14000, { retries: 2, retryDelayMs: 1200 }),
                    fetchJsonSafe(vUrl, 14000, { retries: 2, retryDelayMs: 1200 }),
                    suppBoardPromise
                ]);

                if (!Array.isArray(pRes) || !Array.isArray(vRes) || pRes.length !== sChunk.length || vRes.length !== vChunk.length) {
                    throw new Error("Chunk response incomplete");
                }
                if (Array.isArray(sRes) && sRes.length === pRes.length) {
                    pRes.forEach((pItem, k) => mergeSupplementalForecast(pItem, sRes[k]));
                }
                peakResults.push(...pRes);
                valResults.push(...vRes);

                if (i + chunkSize < VIETNAM_SPOTS.length) {
                    await sleepMs(340);
                }
            }
            return { peakResults, valResults };
        }

        try {
            let bundle;
            try {
                bundle = await fetchBoardInChunks('ecmwf_ifs025', true);
            } catch (errEcmwf) {
                await sleepMs(1200);
                bundle = await fetchBoardInChunks('best_match', false);
            }

            const { peakResults, valResults } = bundle;
            allSpotsWeatherCache = VIETNAM_SPOTS.map((spot, idx) => {
                const pRes = peakResults[idx];
                const vRes = valResults[idx];

                const gridElev = Math.round(pRes.elevation || spot.elev);

                const boardDaysCount = Math.min(10, Array.isArray(pRes.daily?.time) ? pRes.daily.time.length : 3, Math.floor((pRes.hourly?.temperature_2m?.length || 0) / 24));
                const days = Array.from({ length: boardDaysCount }, (_, dIdx) => {
                    const srHrBoard = parseHourFromIsoTime(pRes.daily.sunrise?.[dIdx], 6);
                    const srIdx = dIdx * 24 + srHrBoard;
                    const rawTMaxD = pRes.daily.temperature_2m_max[dIdx] ?? 20;
                    const rawTMinD = pRes.daily.temperature_2m_min[dIdx] ?? 12;
                    const dawnCorr = applyLapseRateCorrection(
                        pRes.hourly.temperature_2m[srIdx] ?? rawTMinD,
                        pRes.hourly.dew_point_2m[srIdx] ?? (rawTMinD - 1),
                        gridElev,
                        spot.elev,
                        pRes.hourly,
                        srIdx
                    );
                    const rh = Math.round(pRes.hourly.relative_humidity_2m[srIdx] ?? 80);
                    const cLow = Math.round(pRes.hourly.cloud_cover_low[srIdx] ?? 30);
                    const vCLow = Math.round(vRes.hourly.cloud_cover_low[srIdx] ?? cLow);

                    let bestMorningMetrics = null;
                    let bestCloudHour = srHrBoard;
                    const boardMorningEnd = getMorningEndHr(srHrBoard);
                    let wcMin = 99, capeMax = 0, thunderPeakHr = 15, frzMin = 9999, sum24 = 0, sum48 = 0, boardFogDayHrs = 0;
                    let corrMinHr = 99, corrMaxHr = -99, rawMinHr = 99, rawMaxHr = -99;
                    const totalH = Array.isArray(pRes.hourly.temperature_2m) ? pRes.hourly.temperature_2m.length : 0;
                    for (let hr = 0; hr < 24; hr++) {
                        const hIdx = dIdx * 24 + hr;
                        if (hIdx >= totalH) break;
                        const rawHrT = pRes.hourly.temperature_2m[hIdx] ?? rawTMinD;
                        if (rawHrT < rawMinHr) rawMinHr = rawHrT;
                        if (rawHrT > rawMaxHr) rawMaxHr = rawHrT;
                        const hCorr = applyLapseRateCorrection(
                            rawHrT,
                            pRes.hourly.dew_point_2m[hIdx] ?? (rawHrT - 1),
                            gridElev,
                            spot.elev,
                            pRes.hourly,
                            hIdx
                        );
                        if (hCorr.adjTemp < corrMinHr) corrMinHr = hCorr.adjTemp;
                        if (hCorr.adjTemp > corrMaxHr) corrMaxHr = hCorr.adjTemp;
                        const hWind = Math.round(pRes.hourly.wind_speed_10m?.[hIdx] ?? 8);
                        const hRh = Math.round(pRes.hourly.relative_humidity_2m?.[hIdx] ?? rh);
                        const hCLowAll = Math.round(pRes.hourly.cloud_cover_low?.[hIdx] ?? 30);
                        const hCMidAll = Math.round(pRes.hourly.cloud_cover_mid?.[hIdx] ?? 10);
                        const hCHighAll = Math.round(pRes.hourly.cloud_cover_high?.[hIdx] ?? 10);
                        const hVisKmAll = parseFloat(((pRes.hourly.visibility?.[hIdx] ?? 10000) / 1000).toFixed(1));
                        const hRainMmAll = parseFloat((pRes.hourly.precipitation?.[hIdx] ?? 0).toFixed(1));
                        const hWmoAll = Math.round(pRes.hourly.weather_code?.[hIdx] ?? 0);
                        const corrPeakRHAll = Math.round(relHumFromDew(hCorr.adjTemp, hCorr.adjDew));
                        const vTAll = vRes.hourly.temperature_2m?.[hIdx] ?? hCorr.adjTemp;
                        const vDAll = vRes.hourly.dew_point_2m?.[hIdx] ?? hCorr.adjDew;
                        const vCLowAll = Math.round(vRes.hourly.cloud_cover_low?.[hIdx] ?? hCLowAll);
                        const prev12hRainAll = calcPrevWindowRain(pRes.hourly.precipitation, hIdx, 12);

                        const mSlot = calculateUnifiedCloudSeaMetrics({
                            peakElev: spot.elev,
                            gridElev,
                            valleyElev: spot.valElev,
                            vTemp: vTAll,
                            vDew: vDAll,
                            vCLow: vCLowAll,
                            peakTemp: hCorr.adjTemp,
                            peakDew: hCorr.adjDew,
                            peakRH: corrPeakRHAll,
                            cLow: hCLowAll,
                            cMid: hCMidAll,
                            cHigh: hCHighAll,
                            wind: hWind,
                            windDirDeg: Math.round(pRes.hourly.wind_direction_10m?.[hIdx] ?? 90),
                            windAspect: spot.windAspect,
                            topoType: spot.topoType,
                            visKm: hVisKmAll,
                            rainMm: hRainMmAll,
                            prevRainMm: prev12hRainAll,
                            wmoCode: hWmoAll,
                            solarHour: hr,
                            t850: pRes.hourly.temperature_850hPa?.[hIdx],
                            t925: pRes.hourly.temperature_925hPa?.[hIdx],
                            gh850: pRes.hourly.geopotential_height_850hPa?.[hIdx],
                            profileSrc: { hourly: pRes.hourly, idx: hIdx }
                        });

                        const isFogHr = Boolean(mSlot.isPeakFoggedIn);
                        if (isFogHr && hr >= 6 && hr <= 17) boardFogDayHrs++;
                        const elevGapBoard = spot.elev - gridElev;
                        const effWindBoard = (elevGapBoard > 350 && mSlot.peakFreeWS !== null)
                            ? Math.round(Math.max(hWind, Math.min(mSlot.peakFreeWS * 1.15, 0.55 * hWind + 0.45 * mSlot.peakFreeWS)))
                            : hWind;
                        const wc = calcWindChillAndApparent(hCorr.adjTemp, effWindBoard, corrPeakRHAll, hRainMmAll, isFogHr).feelsLike;
                        if (wc < wcMin) wcMin = wc;
                        const cp = Math.round(pRes.hourly.cape?.[hIdx] ?? 0);
                        if (cp > capeMax) { capeMax = cp; thunderPeakHr = hr; }
                        const fz = estimateFreezingLevelASL(pRes.hourly.freezing_level_height?.[hIdx], spot.elev, hCorr.adjTemp, pRes.hourly, hIdx);
                        if (fz < frzMin) frzMin = fz;

                        // Đồng bộ cửa sổ buổi sáng (04:00 -> sunrise+2h) giống Popup chính
                        if (hr >= 4 && hr <= boardMorningEnd) {
                            if (!bestMorningMetrics || mSlot.cloudSeaScore > bestMorningMetrics.cloudSeaScore) {
                                bestMorningMetrics = mSlot;
                                bestCloudHour = hr;
                            }
                        }
                    }
                    const metrics = bestMorningMetrics || { cloudSeaScore: 0 };
                    const tMin = corrMinHr < 99
                        ? parseFloat((corrMinHr + Math.min(0, rawTMinD - rawMinHr)).toFixed(1))
                        : parseFloat((rawTMinD + dawnCorr.lapseShift).toFixed(1));
                    const tMax = corrMaxHr > -99
                        ? parseFloat((corrMaxHr + Math.max(0, rawTMaxD - rawMaxHr)).toFixed(1))
                        : parseFloat((rawTMaxD + dawnCorr.lapseShift).toFixed(1));
                    for (let k = dIdx * 24; k < Math.min(totalH, dIdx * 24 + 48); k++) {
                        const pv = Number(pRes.hourly.precipitation?.[k] ?? 0);
                        if (k < dIdx * 24 + 24) sum24 += pv;
                        sum48 += pv;
                    }
                    if (wcMin >= 99) wcMin = tMin;
                    if (frzMin >= 9999) frzMin = Math.round(spot.elev + (tMin / 6.5) * 1000);
                    const rainMm = parseFloat(Number(pRes.daily.precipitation_sum[dIdx] ?? 0).toFixed(1));
                    const rain24h = parseFloat(Math.max(rainMm, sum24).toFixed(1));
                    const rain48h = parseFloat(sum48.toFixed(1));
                    const frostRisk = evaluateFrostAndIceRisk({
                        spotName: spot.name,
                        peakElev: spot.elev,
                        temp: dawnCorr.adjTemp,
                        tempMin: tMin,
                        windChill: wcMin,
                        windChillMin: wcMin,
                        rh,
                        cTot: Math.round(pRes.hourly.cloud_cover?.[srIdx] ?? cLow),
                        wind: Math.round(pRes.hourly.wind_speed_10m?.[srIdx] ?? 8),
                        rainMm: rain24h / 8,
                        freezingLevelASL: frzMin
                    });
                    let boardGustMax = 0, boardPrev24 = 0;
                    for (let k = dIdx * 24; k < Math.min(totalH, dIdx * 24 + 24); k++) {
                        boardGustMax = Math.max(boardGustMax, Math.round(pRes.hourly.wind_gusts_10m?.[k] ?? 0));
                    }
                    if (dIdx > 0) {
                        for (let k = (dIdx - 1) * 24; k < dIdx * 24; k++) boardPrev24 += Number(pRes.hourly.precipitation?.[k] ?? 0);
                    }
                    const daylightInfo = calcDaylightAndDescent({
                        dateStr: pRes.daily.time[dIdx],
                        lat: spot.lat,
                        lon: spot.lon,
                        peakElev: spot.elev,
                        reliefDrop: Math.max(0, spot.elev - spot.valElev),
                        ssHorizonAngle: getStoredHorizonAngle(spot.lat, spot.lon),
                        capeMax,
                        thunderPeakHour: thunderPeakHr,
                        rain24h,
                        prev24hRain: parseFloat(boardPrev24.toFixed(1)),
                        isFoggedDay: boardFogDayHrs >= 4,
                        gustMax: Math.max(boardGustMax, Math.round(pRes.daily.wind_speed_10m_max[dIdx] ?? 0))
                    });

                    const rawDailyWmo = Math.round(pRes.daily.weather_code[dIdx] ?? 1);
                    const noonHIdx = Math.min(totalH - 1, dIdx * 24 + 13);
                    const noonCorr = applyLapseRateCorrection(
                        pRes.hourly.temperature_2m?.[noonHIdx] ?? tMax,
                        pRes.hourly.dew_point_2m?.[noonHIdx] ?? (tMax - 2),
                        gridElev, spot.elev, pRes.hourly, noonHIdx
                    );
                    const noonAtm = resolveSummitAtmosphere({
                        peakElev: spot.elev,
                        gridElev,
                        rawVisKm: parseFloat(((pRes.hourly.visibility?.[noonHIdx] ?? 10000) / 1000).toFixed(1)),
                        rawWmoCode: rawDailyWmo,
                        peakTemp: noonCorr.adjTemp,
                        peakDew: noonCorr.adjDew,
                        peakRH: Math.round(relHumFromDew(noonCorr.adjTemp, noonCorr.adjDew)),
                        cLow: Math.round(pRes.hourly.cloud_cover_low?.[noonHIdx] ?? 20),
                        cMid: Math.round(pRes.hourly.cloud_cover_mid?.[noonHIdx] ?? 20),
                        cHigh: Math.round(pRes.hourly.cloud_cover_high?.[noonHIdx] ?? 20),
                        rainMm: rain24h / 12,
                        isNight: false,
                        cloudMetrics: bestMorningMetrics
                    });

                    return {
                        dateStr: pRes.daily.time[dIdx],
                        wmo: noonAtm.wmo,
                        tMax, tMin,
                        windChillMin: wcMin,
                        freezingLevelMin: frzMin,
                        frostRisk,
                        capeMax,
                        rain24h,
                        rain48h,
                        isRain48Partial: (totalH - dIdx * 24) < 48,
                        dawnHour: srHrBoard,
                        daylightInfo,
                        dawnTemp: dawnCorr.adjTemp,
                        rh,
                        cLow: vCLow, cTot: Math.round(pRes.hourly.cloud_cover?.[srIdx] ?? cLow),
                        rainProb: Math.round(pRes.daily.precipitation_probability_max[dIdx] ?? 0),
                        rainMm,
                        windMax: Math.round(pRes.daily.wind_speed_10m_max[dIdx] ?? 10),
                        hasCloudSea: metrics.cloudSeaScore >= 65,
                        cloudSeaScore: metrics.cloudSeaScore,
                        bestCloudHour
                    };
                });
                return { spot, days };
            });

            setCacheItem(boardCacheKey, allSpotsWeatherCache);
            renderAllSpotsWeatherBoard();
        } catch (err) {
            const is429 = String(err?.message || '').includes('429');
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

    function renderAllSpotsWeatherBoard() {
        const listEl = document.getElementById('all-spots-weather-list');
        if (!allSpotsWeatherCache.length) return;
        renderBoardDayButtons();

        // Cập nhật dải KPI nhanh theo ngày đang chọn
        const kpiEl = document.getElementById('board-kpi-strip');
        if (kpiEl) {
            let cloudCount = 0, frostCount = 0, stormRainCount = 0;
            allSpotsWeatherCache.forEach(item => {
                const dItem = item.days[activeBoardDay] || item.days[0];
                if (dItem.hasCloudSea) cloudCount++;
                if (dItem.tMin <= 2.5 || dItem.windChillMin <= 0 || dItem.frostRisk?.level === 'ICE_FREEZE' || dItem.frostRisk?.level === 'FROST_WATCH') frostCount++;
                if (dItem.capeMax >= 500 || dItem.rain24h >= 25) stormRainCount++;
            });
            kpiEl.innerHTML = `
                <div onclick="filterWeatherRegion('cloudsea')" class="sr-card rounded-2xl p-2.5 cursor-pointer hover:border-emerald-400/50">
                    <div class="text-[10px] text-slate-400 font-bold">☁️ KÈO BIỂN MÂY</div>
                    <div class="text-lg font-black text-emerald-400 font-mono mt-0.5">${cloudCount}<span class="text-xs text-slate-500 font-normal">/${allSpotsWeatherCache.length}</span></div>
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

        const searchQ = (document.getElementById('board-search-input')?.value || '').trim().toLowerCase();
        const sortMode = document.getElementById('board-sort-select')?.value || 'default';

        const filtered = allSpotsWeatherCache.filter(item => {
            if (searchQ && !item.spot.name.toLowerCase().includes(searchQ) && !(item.spot.elevHint || '').toLowerCase().includes(searchQ)) {
                return false;
            }
            const d = item.days[activeBoardDay] || item.days[0];
            if (activeRegionFilter === 'all') return true;
            if (activeRegionFilter === 'cloudsea') return d.hasCloudSea === true;
            if (activeRegionFilter === 'cloudsea10d') return item.days.some(dayItem => dayItem.hasCloudSea === true);
            if (activeRegionFilter === 'trek') return item.spot.isTrek === true;
            if (activeRegionFilter === 'frost') {
                return d.tMin <= 2.5 || d.windChillMin <= 0 || d.frostRisk.level === 'ICE_FREEZE' || d.frostRisk.level === 'FROST_WATCH' || !!d.frostRisk.sigProfile;
            }
            return item.spot.region === activeRegionFilter;
        });

        if (sortMode === 'cloud_desc') {
            filtered.sort((a, b) => ((b.days[activeBoardDay] || b.days[0]).cloudSeaScore ?? 0) - ((a.days[activeBoardDay] || a.days[0]).cloudSeaScore ?? 0));
        } else if (sortMode === 'temp_asc') {
            filtered.sort((a, b) => ((a.days[activeBoardDay] || a.days[0]).tMin ?? 99) - ((b.days[activeBoardDay] || b.days[0]).tMin ?? 99));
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

        listEl.innerHTML = filtered.map(item => {
            const { spot, days } = item;
            const d = days[activeBoardDay] || days[0];
            return `
                <div onclick="closeWeatherDashboard(); selectLocation(${spot.lat}, ${spot.lon}, '${escapeJsStr(spot.name)}', ${spot.bortle}, ${spot.elev}, ${spot.valElev});" class="sr-card hover:border-emerald-400/50 rounded-2xl p-3.5 cursor-pointer transition space-y-2.5">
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
                        ${d.hasCloudSea
                            ? `<span class="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold">☁️ Biển mây ${d.cloudSeaScore}% (${String(d.bestCloudHour ?? 6).padStart(2, '0')}h)</span>`
                            : (() => {
                                const best10d = days.reduce((best, cur) => (cur.cloudSeaScore > (best?.cloudSeaScore ?? -1) ? cur : best), null);
                                if (activeRegionFilter === 'cloudsea10d' && best10d && best10d.hasCloudSea) {
                                    const bDt = new Date(`${best10d.dateStr}T12:00:00+07:00`);
                                    return `<span class="px-2 py-0.5 rounded-full bg-teal-500/20 text-teal-300 border border-teal-500/40 text-[10px] font-bold">🔥 Đỉnh mây ${bDt.getDate()}/${bDt.getMonth() + 1}: ${best10d.cloudSeaScore}%</span>`;
                                }
                                return `<span class="px-2 py-0.5 rounded-full bg-white/5 text-slate-400 text-[10px]">Lũng ${d.cLow}% • Trời ${d.cTot ?? d.cLow}%</span>`;
                            })()
                        }
                    </div>

                    <div class="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono pt-0.5 text-slate-300">
                        <span class="${d.windChillMin <= 0 ? 'text-cyan-300 font-bold' : ''}">🥶 WC ${d.windChillMin}°C • 0°C:${d.freezingLevelMin}m</span>
                        <span class="${d.capeMax >= 500 ? 'text-amber-300 font-bold' : 'text-slate-400'}">⚡ CAPE ${d.capeMax}</span>
                        <span class="text-emerald-300">☀️ ${d.daylightInfo.daylightShort} • Xuống ≤${d.daylightInfo.safeDescentStr}</span>
                        ${d.frostRisk.shortBadge ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-sans font-bold ${d.frostRisk.badgeClass}">${d.frostRisk.shortBadge}</span>` : ''}
                    </div>
                </div>
            `;
        }).join('');
    }

    function initIdleStandbyState() {
        currentSpot.elevation = currentSpot.elev || 1680;
        currentSpot.valleyElevation = currentSpot.valElev || 950;
        currentSpot.reliefDrop = Math.max(0, currentSpot.elevation - currentSpot.valleyElevation);
        document.getElementById('popup-title').innerText = currentSpot.name;
        document.getElementById('popup-bortle').innerText = `Bortle ${currentSpot.bortle}`;
        document.getElementById('ov-bortle').innerText = `Bortle ${currentSpot.bortle}`;
        document.getElementById('ov-elevation').innerText = `${currentSpot.elevation}m`;
        const topoLabels = { valley_basin: 'Lòng chảo', saddle_ridge: 'Sống núi', high_ridge: 'Đỉnh cao', isolated_peak: 'Núi đơn' };
        document.getElementById('ov-valley-elev').innerText = `Lũng: ${currentSpot.valleyElevation}m • ${topoLabels[currentSpot.topoType] || 'Địa hình'}`;
        document.getElementById('ov-coords').innerText = `${currentSpot.lat}, ${currentSpot.lon}`;
        document.getElementById('btn-gmap').href = `https://www.google.com/maps?q=${currentSpot.lat},${currentSpot.lon}`;
        document.getElementById('ov-wmo-icon').innerText = '🛰️';
        document.getElementById('ov-wmo-desc').innerText = 'Chế độ chờ chủ động (0 Request)';
        document.getElementById('ov-wmo-sub').innerText = 'Chạm điểm trên bản đồ hoặc bấm Quét ngay';
        document.getElementById('ov-temp-range').innerText = '--° / --°';
        document.getElementById('ov-cloud-base').innerText = 'Đáy mây: Chờ quét';
        document.getElementById('ov-cloud-window').innerHTML = `
            <button onclick="retryLiveFetch()" class="mt-1 px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 font-bold transition">
                <i class="fa-solid fa-bolt mr-1"></i>Quét thời tiết điểm này
            </button>
        `;
        setStatusBanner("Chế độ tiết kiệm request • Bấm vào điểm hoặc nút Quét để tải dữ liệu", "ok");
    }

    let copyBriefTimer = null;

    function setCopyBtnState(html, isError = false) {
        const btn = document.getElementById('btn-copy-brief');
        if (!btn) return;
        clearTimeout(copyBriefTimer);
        btn.innerHTML = html;
        btn.className = isError
            ? "px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/40 text-[10px] font-bold text-rose-300 transition"
            : "px-2 py-0.5 rounded-full bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-[10px] font-bold text-emerald-300 transition";
        copyBriefTimer = setTimeout(() => {
            btn.innerHTML = `<i class="fa-regular fa-copy mr-1"></i>Chép tóm tắt`;
            btn.className = "px-2 py-0.5 rounded-full bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-[10px] font-bold text-emerald-300 transition";
        }, 2200);
    }

    function fallbackCopyText(text) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-9999px';
        ta.style.left = '-9999px';
        ta.style.opacity = '0';
        const host = document.getElementById('detail-modal') || document.body;
        host.appendChild(ta);
        ta.focus();
        ta.select();
        ta.setSelectionRange(0, text.length);
        let ok = false;
        try {
            ok = document.execCommand('copy');
        } catch (e) {
            ok = false;
        }
        host.removeChild(ta);
        return ok;
    }

    function evaluateDailyTrekSafety(m) {
        const frost = m.frostRisk || {};
        let safetyLevel = 'SAFE';
        let safetyBadge = '🟢 THUẬN LỢI TREKKING';
        let safetyBg = 'bg-emerald-950/40 border-emerald-500/35 text-emerald-300';
        const riskNotes = [];

        if (frost.level === 'ICE_FREEZE') {
            safetyLevel = 'DANGER';
            riskNotes.push(`Nhiệt độ đỉnh hạ tới <strong>${m.tempMin}°C</strong> (Wind Chill <strong>${m.windChillMin}°C</strong>) — có băng giá/sương muối trên đường mòn.`);
        } else if (frost.level === 'FROST_WATCH') {
            if (safetyLevel === 'SAFE') safetyLevel = 'WARN';
            riskNotes.push(`Rét hại & nguy cơ sương muối (đỉnh <strong>${m.tempMin}°C</strong>, cảm giác lạnh <strong>${m.windChillMin}°C</strong>).`);
        } else if (frost.level === 'COLD_ADVISORY') {
            if (safetyLevel === 'SAFE') safetyLevel = 'WARN';
            riskNotes.push(`Trời rét sâu trên đỉnh (đỉnh <strong>${m.tempMin}°C</strong>, cảm giác lạnh <strong>${m.windChillMin}°C</strong>) — cần giữ ấm kỹ.`);
        }

        if (m.capeMax >= 1500) {
            safetyLevel = 'DANGER';
            riskNotes.push(`Nguy hiểm dông & sét mạnh (<strong>CAPE ${m.capeMax} J/kg</strong> lúc ${String(m.thunderPeakHour).padStart(2, '0')}:00) trên sống núi/đỉnh trống.`);
        } else if (m.capeMax >= 500) {
            if (safetyLevel === 'SAFE') safetyLevel = 'WARN';
            riskNotes.push(`Nguy cơ dông & sét buổi chiều (<strong>CAPE ${m.capeMax} J/kg</strong> lúc ${String(m.thunderPeakHour).padStart(2, '0')}:00) — cần rời đỉnh sớm.`);
        }

        if (m.rain24h >= 40 || m.rain48h >= 65) {
            safetyLevel = 'DANGER';
            riskNotes.push(`Mưa lớn tích lũy (<strong>${m.rain24h}mm/24h</strong> • <strong>${m.rain48h}mm/48h</strong>) gây sạt lở, lũ suối và trơn trượt nghiêm trọng.`);
        } else if (m.rain24h >= 15 || m.rain48h >= 30 || (m.prev24hRain || 0) >= 20) {
            if (safetyLevel === 'SAFE') safetyLevel = 'WARN';
            riskNotes.push(`Đường mòn ẩm ướt/lầy lội (mưa 24h: <strong>${m.rain24h}mm</strong>, 48h: <strong>${m.rain48h}mm</strong>${m.prev24hRain > 0 ? `, hôm trước đã mưa ${m.prev24hRain}mm` : ''}).`);
        }

        if (safetyLevel === 'DANGER') {
            safetyBadge = '🔴 NGUY HIỂM — CÂN NHẮC HOÃN / HẠ ĐỘ CAO SỚM';
            safetyBg = 'bg-rose-950/55 border-rose-500/45 text-rose-200';
        } else if (safetyLevel === 'WARN') {
            safetyBadge = '🟡 CẦN LƯU Ý & CHUẨN BỊ KỸ TRANG BỊ';
            safetyBg = 'bg-amber-950/45 border-amber-500/40 text-amber-200';
        }

        const trailStateLabel = (m.rain48h >= 50 || m.rain24h >= 30)
            ? { text: "Lầy lội • Suối dâng & Trơn trượt cao", color: "text-rose-400" }
            : (m.rain48h >= 15 || m.rain24h >= 8 || (m.prev24hRain || 0) >= 12)
                ? { text: "Đường ẩm • Đá rêu trơn & Có vắt", color: "text-amber-300" }
                : { text: "Đường khô ráo • Độ bám tốt", color: "text-emerald-400" };

        const summaryHtml = riskNotes.length > 0
            ? riskNotes.join(' ')
            : 'Điều kiện nhiệt độ, gió, dông sét và lượng mưa trong ngày tương đối ổn định cho hành trình leo núi.';

        const summaryPlain = summaryHtml.replace(/<[^>]*>/g, '');

        return {
            safetyLevel,
            safetyBadge,
            safetyBg,
            riskNotes,
            trailStateLabel,
            summaryHtml,
            summaryPlain
        };
    }

    async function copyTrekBrief() {
        if (!weatherDaysCache.length) {
            setCopyBtnState(`<i class="fa-solid fa-triangle-exclamation mr-1"></i>Chưa có dữ liệu`, true);
            return;
        }
        const m = weatherDaysCache[selectedDayIndex] || weatherDaysCache[0];
        const hrSlot = m.hourly24?.[selectedHourInDay] || m.hourly24?.[6] || {};
        const safety = evaluateDailyTrekSafety(m);
        const frzLevel = hrSlot.freezingLevelASL ?? m.freezingLevelMin;
        const frzNote = frzLevel ? ` | Mực 0°C: ${frzLevel}m` : '';
        const text = [
            `📍 ${currentSpot.name} (${currentSpot.elevation}m)`,
            `📅 Ngày ${m.dateStr} • Soi lúc ${hrSlot.timeStr || '06:00'}`,
            `🛡️ Đánh giá an toàn: ${safety.safetyBadge}`,
            `📝 Nhận định: ${safety.summaryPlain} (${safety.trailStateLabel.text})`,
            `☁️ Săn mây: ${hrSlot.cloudSeaScore ?? m.cloudSeaScore}% (${hrSlot.cloudMetrics?.cloudType || m.cloudType}) | ${m.bestCloudWindowLabel}`,
            `🌡️ Nhiệt độ: ${hrSlot.temp ?? m.temp}°C (Cảm giác ${hrSlot.windChill ?? m.windChillMin}°C) | Min/Max: ${m.tempMin}°~${m.tempMax}°C${frzNote}`,
            `🌧️ Mưa 24/48h: ${m.rain24h ?? m.rainMm}/${m.rain48h ?? m.rainMm}mm | CAPE dông: ${m.capeMax ?? 0} J/kg`,
            `🥾 Giờ xuống núi an toàn: ≤ ${m.daylightInfo?.safeDescentStr || '--:--'} (Ánh sáng ${m.daylightInfo?.daylightShort || '--'})`
        ].join('\n');

        let copied = false;
        if (navigator.clipboard && window.isSecureContext) {
            try {
                await navigator.clipboard.writeText(text);
                copied = true;
            } catch (e) {
                copied = fallbackCopyText(text);
            }
        } else {
            copied = fallbackCopyText(text);
        }

        if (copied) {
            setCopyBtnState(`<i class="fa-solid fa-check mr-1"></i>Đã chép`);
        } else {
            setCopyBtnState(`<i class="fa-solid fa-xmark mr-1"></i>Lỗi chép`, true);
            window.prompt("Trình duyệt chặn tự động chép. Hãy nhấn Ctrl+C để sao chép nội dung dưới đây:", text);
        }
    }


    let exportCardTimer = null;

    function setExportBtnState(html, isError = false) {
        const btn = document.getElementById('btn-export-card');
        if (!btn) return;
        clearTimeout(exportCardTimer);
        btn.innerHTML = html;
        btn.className = isError
            ? "px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/40 text-[10px] font-bold text-rose-300 transition"
            : "px-2 py-0.5 rounded-full bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-[10px] font-bold text-cyan-300 transition";
        exportCardTimer = setTimeout(() => {
            btn.innerHTML = `<i class="fa-solid fa-image mr-1"></i>Xuất thẻ ảnh`;
            btn.className = "px-2 py-0.5 rounded-full bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-[10px] font-bold text-cyan-300 transition";
        }, 2500);
    }

    function drawRoundRectCanvas(ctx, x, y, w, h, r) {
        const radius = Math.min(r, w / 2, h / 2);
        ctx.beginPath();
        ctx.moveTo(x + radius, y);
        ctx.arcTo(x + w, y, x + w, y + h, radius);
        ctx.arcTo(x + w, y + h, x, y + h, radius);
        ctx.arcTo(x, y + h, x, y, radius);
        ctx.arcTo(x, y, x + w, y, radius);
        ctx.closePath();
    }

    function wrapCanvasText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 3) {
        const words = String(text || '').split(' ');
        let line = '';
        let curY = y;
        let linesDrawn = 0;
        for (let n = 0; n < words.length; n++) {
            const testLine = line ? (line + ' ' + words[n]) : words[n];
            if (ctx.measureText(testLine).width > maxWidth && line) {
                linesDrawn++;
                if (linesDrawn >= maxLines) {
                    ctx.fillText(line + '...', x, curY);
                    return curY + lineHeight;
                }
                ctx.fillText(line, x, curY);
                line = words[n];
                curY += lineHeight;
            } else {
                line = testLine;
            }
        }
        if (line) {
            ctx.fillText(line, x, curY);
            curY += lineHeight;
        }
        return curY;
    }

    function exportTrekCardImage() {
        if (!weatherDaysCache.length) {
            setExportBtnState(`<i class="fa-solid fa-triangle-exclamation mr-1"></i>Chưa có dữ liệu`, true);
            return;
        }
        try {
            const m = weatherDaysCache[selectedDayIndex] || weatherDaysCache[0];
            const hrSlot = m.hourly24?.[selectedHourInDay] || m.hourly24?.[6] || {};
            const cm = hrSlot.cloudMetrics || {};
            const safety = evaluateDailyTrekSafety(m);
            const dl = m.daylightInfo || {};

            const W = 1080;
            const H = 1680;
            const canvas = document.createElement('canvas');
            canvas.width = W;
            canvas.height = H;
            const ctx = canvas.getContext('2d');

            // Background gradient Dark OLED
            const bgGrad = ctx.createLinearGradient(0, 0, W, H);
            bgGrad.addColorStop(0, '#070a0f');
            bgGrad.addColorStop(0.5, '#0d131c');
            bgGrad.addColorStop(1, '#091118');
            ctx.fillStyle = bgGrad;
            ctx.fillRect(0, 0, W, H);

            // Subtle radial glow
            const glowGrad = ctx.createRadialGradient(W * 0.85, H * 0.10, 40, W * 0.85, H * 0.10, 520);
            glowGrad.addColorStop(0, 'rgba(16, 185, 129, 0.16)');
            glowGrad.addColorStop(1, 'rgba(16, 185, 129, 0)');
            ctx.fillStyle = glowGrad;
            ctx.fillRect(0, 0, W, H);

            // Outer frame
            drawRoundRectCanvas(ctx, 36, 36, W - 72, H - 72, 40);
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
            ctx.lineWidth = 2;
            ctx.stroke();

            // Header bar
            ctx.fillStyle = '#34d399';
            ctx.font = '800 24px Inter, sans-serif';
            ctx.fillText('TRẠM MÂY v26.1 • TOPO-PHYSICS 3D', 80, 102);

            ctx.fillStyle = '#94a3b8';
            ctx.font = '600 22px monospace';
            const dtLabel = `NGÀY ${m.dateStr.split('-').reverse().join('/')} • SOI ${hrSlot.timeStr || '06:00'}`;
            ctx.fillText(dtLabel, 80, 138);

            // Spot Name
            ctx.fillStyle = '#ffffff';
            ctx.font = '900 44px Inter, sans-serif';
            let nextY = wrapCanvasText(ctx, currentSpot.name, 80, 210, W - 160, 54, 2);

            // Elevation & Bortle sub-bar
            ctx.fillStyle = '#38bdf8';
            ctx.font = '700 24px monospace';
            ctx.fillText(
                `⛰️ Đỉnh ${currentSpot.elevation}m • Lũng ${currentSpot.valleyElevation}m • Bortle ${currentSpot.bortle} • ${currentSpot.lat}, ${currentSpot.lon}`,
                80,
                nextY + 12
            );
            nextY += 54;

            // Safety Banner Box
            const bannerColors = safety.safetyLevel === 'DANGER'
                ? { bg: 'rgba(159, 18, 57, 0.42)', border: '#f43f5e', title: '#fecdd3' }
                : safety.safetyLevel === 'WARN'
                    ? { bg: 'rgba(146, 64, 14, 0.42)', border: '#f59e0b', title: '#fde68a' }
                    : { bg: 'rgba(6, 78, 59, 0.45)', border: '#10b981', title: '#a7f3d0' };

            drawRoundRectCanvas(ctx, 80, nextY, W - 160, 168, 28);
            ctx.fillStyle = bannerColors.bg;
            ctx.fill();
            ctx.strokeStyle = bannerColors.border;
            ctx.lineWidth = 2.5;
            ctx.stroke();

            ctx.fillStyle = bannerColors.title;
            ctx.font = '800 26px Inter, sans-serif';
            ctx.fillText(safety.safetyBadge, 110, nextY + 46);

            ctx.fillStyle = '#e2e8f0';
            ctx.font = '500 21px Inter, sans-serif';
            wrapCanvasText(ctx, `${safety.summaryPlain} (${safety.trailStateLabel.text})`, 110, nextY + 84, W - 220, 30, 3);
            nextY += 196;

            // =====================================================================
            // BIỂU ĐỒ 24H: MÂY (TỔNG & THẤP) + BÌNH MINH + HOÀNG HÔN + ĐÊM
            // =====================================================================
            const chartX = 80;
            const chartY = nextY;
            const chartW = W - 160;
            const chartH = 310;

            drawRoundRectCanvas(ctx, chartX, chartY, chartW, chartH, 28);
            ctx.fillStyle = '#111722';
            ctx.fill();
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
            ctx.lineWidth = 1.5;
            ctx.stroke();

            ctx.fillStyle = '#e2e8f0';
            ctx.font = '800 21px Inter, sans-serif';
            ctx.fillText('📊 BIỂU ĐỒ MÂY • BÌNH MINH • HOÀNG HÔN • ĐÊM (24H)', chartX + 26, chartY + 38);

            ctx.fillStyle = '#94a3b8';
            ctx.font = '600 17px monospace';
            ctx.textAlign = 'right';
            ctx.fillText(`🌅 ${dl.srStr || m.srTime || '--:--'}  |  🌇 ${dl.ssStr || m.ssTime || '--:--'}`, chartX + chartW - 26, chartY + 38);
            ctx.textAlign = 'left';

            const plotX = chartX + 68;
            const plotY = chartY + 64;
            const plotW = chartW - 94;
            const plotH = 165;

            const parseClockToHourFloat = (hhmm, fallbackHr) => {
                if (!hhmm || typeof hhmm !== 'string' || !hhmm.includes(':')) return fallbackHr;
                const [hh, mm] = hhmm.split(':').map(Number);
                if (isNaN(hh)) return fallbackHr;
                return Math.max(0, Math.min(23.99, hh + (isNaN(mm) ? 0 : mm / 60)));
            };

            const srHrFloat = parseClockToHourFloat(dl.srStr || m.srTime, m.srHourExact ?? 6);
            const ssHrFloat = parseClockToHourFloat(dl.ssStr || m.ssTime, m.ssHourExact ?? 17);
            const duskHrFloat = parseClockToHourFloat(dl.civilDuskStr, Math.min(23.5, ssHrFloat + 0.45));
            const xOfHour = (hrFloat) => plotX + (Math.max(0, Math.min(23, hrFloat)) / 23) * plotW;

            // Nền vùng ĐÊM (00h -> Bình minh & Chạng vạng -> 23h)
            ctx.save();
            drawRoundRectCanvas(ctx, plotX, plotY, plotW, plotH, 10);
            ctx.clip();

            const nightPreW = Math.max(0, xOfHour(srHrFloat) - plotX);
            if (nightPreW > 0) {
                ctx.fillStyle = 'rgba(88, 28, 135, 0.24)';
                ctx.fillRect(plotX, plotY, nightPreW, plotH);
            }

            const nightPostX = Math.min(plotX + plotW, xOfHour(duskHrFloat));
            const nightPostW = Math.max(0, (plotX + plotW) - nightPostX);
            if (nightPostW > 0) {
                ctx.fillStyle = 'rgba(88, 28, 135, 0.24)';
                ctx.fillRect(nightPostX, plotY, nightPostW, plotH);
            }

            // Vùng BÌNH MINH (±45 phút quanh giờ bình minh)
            const srBandX = Math.max(plotX, xOfHour(srHrFloat - 0.75));
            const srBandW = Math.max(8, Math.min(plotX + plotW, xOfHour(srHrFloat + 0.75)) - srBandX);
            const srGrad = ctx.createLinearGradient(srBandX, plotY, srBandX, plotY + plotH);
            srGrad.addColorStop(0, 'rgba(251, 146, 60, 0.34)');
            srGrad.addColorStop(1, 'rgba(251, 146, 60, 0.03)');
            ctx.fillStyle = srGrad;
            ctx.fillRect(srBandX, plotY, srBandW, plotH);

            // Vùng HOÀNG HÔN (±45 phút quanh giờ hoàng hôn)
            const ssBandX = Math.max(plotX, xOfHour(ssHrFloat - 0.75));
            const ssBandW = Math.max(8, Math.min(plotX + plotW, xOfHour(ssHrFloat + 0.75)) - ssBandX);
            const ssGrad = ctx.createLinearGradient(ssBandX, plotY, ssBandX, plotY + plotH);
            ssGrad.addColorStop(0, 'rgba(244, 63, 94, 0.32)');
            ssGrad.addColorStop(1, 'rgba(244, 63, 94, 0.03)');
            ctx.fillStyle = ssGrad;
            ctx.fillRect(ssBandX, plotY, ssBandW, plotH);

            // Lưới ngang 0% - 50% - 100%
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
            ctx.lineWidth = 1;
            [0, 50, 100].forEach(pct => {
                const gy = plotY + plotH * (1 - pct / 100);
                ctx.beginPath();
                ctx.moveTo(plotX, gy);
                ctx.lineTo(plotX + plotW, gy);
                ctx.stroke();
            });

            // Chuỗi 24 giờ cho Mây tổng & Mây tầng thấp
            const slots24 = Array.from({ length: 24 }, (_, hIdx) => {
                const s = m.hourly24?.[hIdx];
                return {
                    hr: hIdx,
                    cTot: Math.max(0, Math.min(100, Number(s?.cTot ?? m.cTot ?? 0))),
                    cLow: Math.max(0, Math.min(100, Number(s?.cLow ?? m.cLow ?? 0)))
                };
            });

            // Vùng & đường Mây tầng thấp (xanh ngọc)
            ctx.beginPath();
            slots24.forEach((pt, i) => {
                const px = xOfHour(pt.hr);
                const py = plotY + plotH * (1 - pt.cLow / 100);
                if (i === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            });
            ctx.lineTo(xOfHour(23), plotY + plotH);
            ctx.lineTo(xOfHour(0), plotY + plotH);
            ctx.closePath();
            ctx.fillStyle = 'rgba(45, 212, 191, 0.20)';
            ctx.fill();

            ctx.beginPath();
            slots24.forEach((pt, i) => {
                const px = xOfHour(pt.hr);
                const py = plotY + plotH * (1 - pt.cLow / 100);
                if (i === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            });
            ctx.strokeStyle = '#2dd4bf';
            ctx.lineWidth = 3;
            ctx.stroke();

            // Đường Mây tổng (xanh dương nhạt / xám sáng)
            ctx.beginPath();
            slots24.forEach((pt, i) => {
                const px = xOfHour(pt.hr);
                const py = plotY + plotH * (1 - pt.cTot / 100);
                if (i === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            });
            ctx.strokeStyle = '#94a3b8';
            ctx.lineWidth = 2.5;
            ctx.stroke();

            // Đường dọc mốc Bình minh (cam) & Hoàng hôn (đỏ hồng)
            const srLineX = xOfHour(srHrFloat);
            ctx.strokeStyle = '#fb923c';
            ctx.lineWidth = 2;
            ctx.setLineDash([5, 4]);
            ctx.beginPath();
            ctx.moveTo(srLineX, plotY);
            ctx.lineTo(srLineX, plotY + plotH);
            ctx.stroke();

            const ssLineX = xOfHour(ssHrFloat);
            ctx.strokeStyle = '#fb7185';
            ctx.beginPath();
            ctx.moveTo(ssLineX, plotY);
            ctx.lineTo(ssLineX, plotY + plotH);
            ctx.stroke();
            ctx.setLineDash([]);

            // Đường mốc giờ đang soi
            const curHrNum = Number(hrSlot.hr ?? selectedHourInDay ?? 6);
            const curLineX = xOfHour(curHrNum);
            ctx.strokeStyle = '#facc15';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(curLineX, plotY);
            ctx.lineTo(curLineX, plotY + plotH);
            ctx.stroke();

            ctx.restore();

            // Nhãn % trục tung bên trái
            ctx.fillStyle = '#64748b';
            ctx.font = '600 15px monospace';
            ctx.textAlign = 'right';
            ctx.fillText('100%', plotX - 8, plotY + 12);
            ctx.fillText('50%', plotX - 8, plotY + plotH * 0.5 + 5);
            ctx.fillText('0%', plotX - 8, plotY + plotH);
            ctx.textAlign = 'left';

            // Nhãn giờ trục hoành (00h..21h)
            ctx.fillStyle = '#94a3b8';
            ctx.font = '600 15px monospace';
            ctx.textAlign = 'center';
            [0, 3, 6, 9, 12, 15, 18, 21].forEach(hTick => {
                ctx.fillText(`${String(hTick).padStart(2, '0')}h`, xOfHour(hTick), plotY + plotH + 22);
            });
            ctx.textAlign = 'left';

            // Chú thích 4 yếu tố: Mây, Bình minh, Hoàng hôn, Đêm
            const legY = plotY + plotH + 52;
            const legendItems = [
                { color: '#2dd4bf', label: `Mây thấp/tổng ${hrSlot.cLow ?? m.cLow}%/${hrSlot.cTot ?? m.cTot}%` },
                { color: '#fb923c', label: `Bình minh ${m.sunriseScore ?? 0}%` },
                { color: '#fb7185', label: `Hoàng hôn ${m.sunsetScore ?? 0}%` },
                { color: '#c084fc', label: `Đêm ${m.astroScore ?? 0}% (Mây ${m.nightCloud ?? 0}%)` }
            ];
            let legX = chartX + 24;
            ctx.font = '600 16px Inter, sans-serif';
            legendItems.forEach(item => {
                ctx.fillStyle = item.color;
                ctx.beginPath();
                ctx.arc(legX + 7, legY - 5, 6, 0, Math.PI * 2);
                ctx.fill();

                ctx.fillStyle = '#cbd5e1';
                ctx.fillText(item.label, legX + 20, legY);
                legX += ctx.measureText(item.label).width + 42;
            });

            nextY = chartY + chartH + 24;

            // 2x2 Metric Cards
            const cardW = (W - 184) / 2;
            const cardH = 265;
            const cards = [
                {
                    title: '☁️ SĂN MÂY 3D VẬT LÝ',
                    accent: '#34d399',
                    big: `${hrSlot.cloudSeaScore ?? m.cloudSeaScore}% • ${cm.cloudType || m.cloudType}`,
                    line1: `Đỉnh mây: ${cm.cloudTopASL != null ? cm.cloudTopASL + 'm' : 'Chưa hình thành'} | Đáy: ${cm.cloudBaseASL ?? m.cloudBaseASL}m`,
                    line2: `Nghịch nhiệt: ${cm.inversionStrength || m.peakInversion?.strength || '--'}`,
                    line3: m.bestCloudWindowLabel
                },
                {
                    title: '🌡️ NHIỆT ĐỘ & BĂNG GIÁ',
                    accent: '#38bdf8',
                    big: `${hrSlot.temp ?? m.temp}°C (WC ${hrSlot.windChill ?? m.windChillMin}°C)`,
                    line1: `Biên độ ngày: ${m.tempMin}°C ~ ${m.tempMax}°C`,
                    line2: `Mực đóng băng 0°C: ${hrSlot.freezingLevelASL ?? m.freezingLevelMin}m ASL`,
                    line3: m.frostRisk?.shortBadge ? `Cảnh báo: ${m.frostRisk.shortBadge}` : 'Nhiệt độ trong ngưỡng an toàn'
                },
                {
                    title: '⚡ DÔNG SÉT & MƯA TÍCH LŨY',
                    accent: '#fbbf24',
                    big: `CAPE ${m.capeMax ?? 0} J/kg`,
                    line1: `Mưa 24h: ${m.rain24h ?? m.rainMm}mm • Mưa 48h: ${m.rain48h ?? m.rainMm}mm`,
                    line2: `Gió ${hrSlot.timeStr || '06:00'}: ${hrSlot.wind ?? m.wind} km/h ${hrSlot.windDirText || m.windDirText} (Giật ${hrSlot.gust ?? m.wind} km/h)`,
                    line3: hrSlot.thunderRisk?.label || 'Khí quyển ổn định'
                },
                {
                    title: '🥾 ÁNH SÁNG & GIỜ HẠ SƠN',
                    accent: '#a78bfa',
                    big: `Xuống núi ≤ ${dl.safeDescentStr || '--:--'}`,
                    line1: `Ánh sáng ban ngày: ${dl.daylightLong || '--'}`,
                    line2: `Bình minh ${dl.srStr || m.srTime} • Hoàng hôn ${dl.ssStr || m.ssTime}`,
                    line3: `Tối tán rừng ~${dl.forestDarkStr || '--:--'} • Chạng vạng ${dl.civilDuskStr || '--:--'}`
                }
            ];

            cards.forEach((c, idx) => {
                const col = idx % 2;
                const row = Math.floor(idx / 2);
                const cx = 80 + col * (cardW + 24);
                const cy = nextY + row * (cardH + 22);

                drawRoundRectCanvas(ctx, cx, cy, cardW, cardH, 26);
                ctx.fillStyle = '#131922';
                ctx.fill();
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
                ctx.lineWidth = 1.5;
                ctx.stroke();

                ctx.fillStyle = c.accent;
                ctx.font = '800 20px Inter, sans-serif';
                ctx.fillText(c.title, cx + 26, cy + 44);

                ctx.fillStyle = '#ffffff';
                ctx.font = '900 32px Inter, sans-serif';
                ctx.fillText(c.big, cx + 26, cy + 94);

                ctx.fillStyle = '#cbd5e1';
                ctx.font = '500 19px Inter, sans-serif';
                ctx.fillText(c.line1, cx + 26, cy + 138);
                ctx.fillText(c.line2, cx + 26, cy + 172);

                ctx.fillStyle = '#94a3b8';
                ctx.font = '500 18px Inter, sans-serif';
                wrapCanvasText(ctx, c.line3, cx + 26, cy + 208, cardW - 52, 24, 2);
            });

            // Footer
            ctx.fillStyle = '#64748b';
            ctx.font = '600 19px monospace';
            ctx.fillText('Nguồn dữ liệu: ECMWF IFS 0.25° + DEM 10-Mốc Chân Trời • Xuất từ Trạm Mây', 80, H - 72);

            const slug = (currentSpot.short || 'trammay')
                .normalize('NFD')
                .replace(/[̀-ͯ]/g, '')
                .replace(/[^a-zA-Z0-9]+/g, '_')
                .toLowerCase();
            const link = document.createElement('a');
            link.download = `trammay_${slug}_${m.dateStr}.png`;
            link.href = canvas.toDataURL('image/png');
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setExportBtnState(`<i class="fa-solid fa-check mr-1"></i>Đã tải ảnh`);
        } catch (err) {
            setExportBtnState(`<i class="fa-solid fa-xmark mr-1"></i>Lỗi xuất ảnh`, true);
        }
    }

    window.addEventListener('load', () => {
        try {
            Object.keys(localStorage).forEach(k => {
                if (k.startsWith('sr_spot_v210_') || k.startsWith('sr_scan_v210_') || k.startsWith('sr_all_spots_v210_')) {
                    localStorage.removeItem(k);
                }
            });
        } catch (e) {}
        setTimeout(() => {
            updateSavedBadge();
            map.invalidateSize();
            selectLocation(currentSpot.lat, currentSpot.lon, currentSpot.name, currentSpot.bortle, currentSpot.elev, currentSpot.valElev);
        }, 150);
    });
