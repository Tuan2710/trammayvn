    // =========================================================================
    // 2. KHỞI TẠO GOOGLE MAPS (TỐI / VỆ TINH HYBRID / ĐỊA HÌNH TERRAIN) + HIMAWARI
    // =========================================================================
    const map = L.map('map', {
        center: [currentSpot.lat, currentSpot.lon],
        zoom: 7,
        zoomControl: false
    });

    function createGoogleTileLayer(mode) {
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
        // Mặc định: Google Maps đường phố áp dụng bộ lọc Dark Mode thiên văn sắc nét
        return L.tileLayer('https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&hl=vi', {
            maxZoom: 20,
            className: 'gmap-dark-filter',
            subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
            attribution: '&copy; Google Maps'
        });
    }

    let gmapErrorCount = 0;
    let fallbackLayer = null;
    function attachTileFallback(layer) {
        layer.on('tileerror', () => {
            gmapErrorCount++;
            if (gmapErrorCount >= 6 && !fallbackLayer) {
                fallbackLayer = L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
                    maxZoom: 19,
                    attribution: '&copy; OpenStreetMap & CARTO'
                }).addTo(map);
                setStatusBanner("Đã chuyển sang bản đồ nền dự phòng (CARTO Dark)", "ok");
            }
        });
        return layer;
    }

    let baseMap = attachTileFallback(createGoogleTileLayer('gmap_dark')).addTo(map);

    function setGoogleMapLayer(mode) {
        if (fallbackLayer) { map.removeLayer(fallbackLayer); fallbackLayer = null; gmapErrorCount = 0; }
        map.removeLayer(baseMap);
        baseMap = attachTileFallback(createGoogleTileLayer(mode)).addTo(map);
        gmapStyleMode = mode;

        ['gmap_dark', 'gmap_hybrid', 'gmap_terrain'].forEach(m => {
            const btn = document.getElementById(`btn-layer-${m}`);
            if (!btn) return;
            btn.className = m === mode
                ? "px-2.5 py-1.5 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 transition"
                : "px-2.5 py-1.5 rounded-xl text-slate-300 hover:bg-white/10 transition";
        });
    }

    let satelliteIrLayer = null;
    let rainRadarLayer = null;

    async function initWeatherTileLayers() {
        try {
            const res = await fetch('https://api.rainviewer.com/public/weather-maps.json').then(r => r.json());
            if (res && res.satellite && res.satellite.infrared && res.satellite.infrared.length > 0) {
                const latestSat = res.satellite.infrared[res.satellite.infrared.length - 1];
                satelliteIrLayer = L.tileLayer(`https://tilecache.rainviewer.com${latestSat.path}/256/{z}/{x}/{y}/0/0_0.png`, {
                    opacity: 0.45,
                    maxNativeZoom: 7,
                    maxZoom: 20,
                    zIndex: 190
                });
            }
            if (res && res.radar && res.radar.past && res.radar.past.length > 0) {
                const latestPast = res.radar.past[res.radar.past.length - 1];
                rainRadarLayer = L.tileLayer(`https://tilecache.rainviewer.com${latestPast.path}/256/{z}/{x}/{y}/2/1_1.png`, {
                    opacity: 0.58,
                    maxNativeZoom: 7,
                    maxZoom: 20,
                    zIndex: 200
                });
            }
            if (overlayMode === 'ir_sat') {
                if (satelliteIrLayer) {
                    satelliteIrLayer.addTo(map);
                } else if (rainRadarLayer) {
                    cycleSatelliteOverlay();
                } else {
                    overlayMode = 'radar';
                    cycleSatelliteOverlay();
                }
            } else if (overlayMode === 'radar' && rainRadarLayer) {
                rainRadarLayer.addTo(map);
            }
        } catch (e) {}
    }
    initWeatherTileLayers();

    function cycleSatelliteOverlay() {
        const btn = document.getElementById('btn-radar-layer');
        if (satelliteIrLayer && map.hasLayer(satelliteIrLayer)) map.removeLayer(satelliteIrLayer);
        if (rainRadarLayer && map.hasLayer(rainRadarLayer)) map.removeLayer(rainRadarLayer);

        if (overlayMode === 'ir_sat') {
            overlayMode = 'radar';
            if (rainRadarLayer) rainRadarLayer.addTo(map);
            btn.className = "w-10 py-1.5 rounded-xl bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 flex flex-col items-center justify-center transition";
            btn.innerHTML = `<i class="fa-solid fa-cloud-showers-heavy text-xs"></i><span id="radar-btn-lbl" class="text-[8px] font-bold mt-0.5 leading-none">Radar</span>`;
            setStatusBanner("Lớp phủ: Radar Mưa Doppler (Cập nhật 10 phút)", "ok");
        } else if (overlayMode === 'radar') {
            overlayMode = 'off';
            btn.className = "w-10 py-1.5 rounded-xl hover:bg-white/10 flex flex-col items-center justify-center text-slate-400 transition";
            btn.innerHTML = `<i class="fa-solid fa-layer-group text-xs"></i><span id="radar-btn-lbl" class="text-[8px] font-bold mt-0.5 leading-none">Tắt phủ</span>`;
            setStatusBanner("Đã tắt lớp phủ mây vệ tinh / radar", "ok");
        } else {
            overlayMode = 'ir_sat';
            if (satelliteIrLayer) satelliteIrLayer.addTo(map);
            btn.className = "w-10 py-1.5 rounded-xl bg-amber-500/20 text-amber-300 border border-amber-500/40 flex flex-col items-center justify-center transition";
            btn.innerHTML = `<i class="fa-solid fa-satellite-dish text-xs"></i><span id="radar-btn-lbl" class="text-[8px] font-bold mt-0.5 leading-none">IR Mây</span>`;
            setStatusBanner("Lớp phủ: Vệ tinh Hồng ngoại Himawari (Soi biển mây)", "ok");
        }
    }

    const pinIcon = L.divIcon({
        className: 'custom-pin',
        html: `<div class="relative w-6 h-6 rounded-full bg-rose-500 border-2 border-white shadow-[0_0_16px_rgba(244,63,94,0.85)] flex items-center justify-center pulse-marker"><div class="w-2 h-2 rounded-full bg-white"></div></div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12]
    });
    const activePin = L.marker([currentSpot.lat, currentSpot.lon], { icon: pinIcon, zIndexOffset: 1000 }).addTo(map);

    const spotMarkersLayer = L.layerGroup().addTo(map);

    function renderDefaultSpotMarkers() {
        spotMarkersLayer.clearLayers();
        const zoom = map.getZoom();

        VIETNAM_SPOTS.forEach((spot, idx) => {
            const fillCol = spot.isTrek ? '#f59e0b' : '#10b981';
            const dot = L.circleMarker([spot.lat, spot.lon], {
                radius: spot.isTrek ? 6.5 : 5.5,
                fillColor: fillCol,
                color: '#ffffff',
                weight: 1.5,
                fillOpacity: 0.95
            }).addTo(spotMarkersLayer);

            const onSelect = () => selectLocation(spot.lat, spot.lon, spot.name, spot.bortle, spot.elev, spot.valElev);
            dot.on('click', onSelect);

            // Khi zoom xa (< 8) hiển thị các đỉnh lớn cách nhau để không rối chữ; khi zoom gần (>= 8) hiện toàn bộ tên + độ cao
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
    renderDefaultSpotMarkers();
    map.on('zoomend', () => renderDefaultSpotMarkers());

    let mapClickDebounceTimer = null;
    map.on('click', (e) => {
        clearTimeout(mapClickDebounceTimer);
        mapClickDebounceTimer = setTimeout(() => {
            const lat = parseFloat(e.latlng.lat.toFixed(4));
            const lon = parseFloat(e.latlng.lng.toFixed(4));
            const bortle = estimateVNLightPollution(lat, lon);
            selectLocation(lat, lon, `Tọa độ (${lat}, ${lon})`, bortle);
            reverseGeocodeName(lat, lon);
        }, 350);
    });

    async function reverseGeocodeName(lat, lon) {
        if (activeGeoAbortController) activeGeoAbortController.abort();
        const controller = new AbortController();
        activeGeoAbortController = controller;
        try {
            const geo = await fetchJsonSafe(
                `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&zoom=12&accept-language=vi`,
                7500,
                { signal: controller.signal, retries: 1, retryDelayMs: 900 }
            );
            if (controller.signal.aborted) return;
            if (Math.abs(currentSpot.lat - lat) > 0.0001 || Math.abs(currentSpot.lon - lon) > 0.0001) return;
            if (geo && geo.address) {
                const place = geo.address.peak || geo.address.village || geo.address.suburb || geo.address.town || geo.address.county || geo.address.city || "";
                const state = geo.address.state || geo.address.province || "";
                if (place || state) {
                    currentSpot.name = `${place}${place && state ? ', ' : ''}${state}`;
                    document.getElementById('popup-title').innerText = currentSpot.name;
                    updateModalHeaderTitle();
                }
            }
        } catch (err) {}
    }

