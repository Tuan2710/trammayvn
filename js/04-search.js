    // =========================================================================
    // 3. TÌM KIẾM ĐỊA ĐIỂM TOÀN CẦU, LINK GOOGLE MAPS & TỌA ĐỘ
    // =========================================================================
    function toggleSearch() {
        const bar = document.getElementById('search-bar');
        const res = document.getElementById('search-results');
        const chips = document.getElementById('quick-peaks-bar');
        bar.classList.toggle('hidden');
        if (!bar.classList.contains('hidden')) {
            if (chips) chips.classList.add('opacity-0', 'pointer-events-none');
            document.getElementById('search-input').focus();
            renderPresetSpotsList("");
        } else {
            if (chips) chips.classList.remove('opacity-0', 'pointer-events-none');
            res.classList.add('hidden');
        }
    }

    function parseGoogleMapsOrCoords(text) {
        const clean = text.trim();
        const atMatch = clean.match(/@(-?\d+\.\d+),\s*(-?\d+\.\d+)/);
        if (atMatch) return { lat: parseFloat(atMatch[1]), lon: parseFloat(atMatch[2]), label: "Điểm từ Google Maps" };

        const qMatch = clean.match(/[?&](?:q|ll)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/);
        if (qMatch) return { lat: parseFloat(qMatch[1]), lon: parseFloat(qMatch[2]), label: "Điểm từ Google Maps" };

        const d3Match = clean.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
        if (d3Match) return { lat: parseFloat(d3Match[1]), lon: parseFloat(d3Match[2]), label: "Điểm từ Google Maps" };

        const coordMatch = clean.match(/^(-?\d+\.\d+)\s*[,;\s]\s*(-?\d+\.\d+)$/);
        if (coordMatch) return { lat: parseFloat(coordMatch[1]), lon: parseFloat(coordMatch[2]), label: `Tọa độ (${coordMatch[1]}, ${coordMatch[2]})` };

        return null;
    }

    function handleSearchInput(e) {
        const q = document.getElementById('search-input').value.trim();
        if (e.key === 'Enter') {
            executeGlobalSearch();
            return;
        }
        renderPresetSpotsList(q);

        clearTimeout(searchDebounceTimer);
        if (q.length >= 2) {
            searchDebounceTimer = setTimeout(() => {
                searchGlobalGeocoding(q);
            }, 400);
        }
    }

    function renderPresetSpotsList(q) {
        const res = document.getElementById('search-results');
        res.classList.remove('hidden');

        const parsedCoord = parseGoogleMapsOrCoords(q);
        let topHtml = '';
        if (parsedCoord) {
            topHtml = `
                <div onclick="jumpToSearchedPoint(${parsedCoord.lat}, ${parsedCoord.lon}, '${escapeJsStr(parsedCoord.label)}');" class="p-3 bg-emerald-950/60 hover:bg-emerald-900/70 cursor-pointer flex items-center justify-between text-xs border-b border-emerald-500/30">
                    <div>
                        <div class="font-bold text-emerald-300"><i class="fa-solid fa-map-pin mr-1.5"></i>Đi tới tọa độ Google Maps</div>
                        <div class="text-[10px] text-slate-300 font-mono mt-0.5">${parsedCoord.lat}, ${parsedCoord.lon}</div>
                    </div>
                    <span class="px-2 py-1 rounded bg-emerald-500 text-black font-bold text-[10px]">MỞ NGAY</span>
                </div>
            `;
        } else if (q.includes('maps.app.goo.gl') || q.includes('goo.gl/maps')) {
            topHtml = `
                <div class="p-3 bg-amber-950/60 text-xs text-amber-200 border-b border-amber-500/30">
                    <i class="fa-solid fa-circle-info mr-1"></i> Link rút gọn <strong>maps.app.goo.gl</strong> không chứa sẵn tọa độ. Hãy mở link trên trình duyệt, copy URL đầy đủ (chứa <code>@lat,lon</code>) hoặc dán số tọa độ vào đây!
                </div>
            `;
        }

        const matches = VIETNAM_SPOTS.filter(s => s.name.toLowerCase().includes(q.toLowerCase()));
        const presetHtml = matches.map(s => `
            <div onclick="selectLocation(${s.lat}, ${s.lon}, '${escapeJsStr(s.name)}', ${s.bortle}, ${s.elev}, ${s.valElev}); toggleSearch();" class="p-2.5 hover:bg-white/10 cursor-pointer flex justify-between items-center text-xs">
                <div>
                    <span class="font-medium text-white">${escapeHtml(s.name)}</span>
                    <span class="block text-[10px] text-slate-400">Điểm săn ảnh đề xuất</span>
                </div>
                <span class="text-[10px] text-emerald-400 font-mono">Bortle ${s.bortle}</span>
            </div>
        `).join('');

        res.innerHTML = topHtml + presetHtml + `<div id="global-geo-results"></div>`;
    }

    let lastGeoItems = [];
    function jumpToGeoItem(i) {
        const it = lastGeoItems[i];
        if (it) jumpToSearchedPoint(it.lat, it.lon, it.name);
    }

    async function searchGlobalGeocoding(query) {
        const parsed = parseGoogleMapsOrCoords(query);
        if (parsed) return;

        const targetContainer = document.getElementById('global-geo-results');
        if (!targetContainer) return;
        targetContainer.innerHTML = `<div class="p-2.5 text-[11px] text-cyan-300"><i class="fa-solid fa-spinner fa-spin mr-1.5"></i>Đang tìm địa điểm "${escapeHtml(query)}" trên Google Maps & OSM...</div>`;

        if (activeSearchAbortController) activeSearchAbortController.abort();
        const searchCtrl = new AbortController();
        activeSearchAbortController = searchCtrl;

        try {
            const [osmRes, omRes] = await Promise.allSettled([
                fetchJsonSafe(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=5&accept-language=vi`, 8000, { signal: searchCtrl.signal, retries: 1 }),
                fetchJsonSafe(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=4&language=vi&format=json`, 8000, { signal: searchCtrl.signal, retries: 1 })
            ]);
            if (searchCtrl.signal.aborted) return;

            let items = [];
            if (osmRes.status === 'fulfilled' && Array.isArray(osmRes.value)) {
                osmRes.value.forEach(p => {
                    items.push({
                        name: p.display_name,
                        lat: parseFloat(parseFloat(p.lat).toFixed(4)),
                        lon: parseFloat(parseFloat(p.lon).toFixed(4)),
                        source: 'Bản đồ'
                    });
                });
            }
            if (omRes.status === 'fulfilled' && omRes.value && Array.isArray(omRes.value.results)) {
                omRes.value.results.forEach(p => {
                    const fullName = `${p.name}${p.admin1 ? ', ' + p.admin1 : ''}${p.country ? ' (' + p.country + ')' : ''}`;
                    if (!items.some(existing => Math.abs(existing.lat - p.latitude) < 0.02 && Math.abs(existing.lon - p.longitude) < 0.02)) {
                        items.push({
                            name: fullName,
                            lat: parseFloat(p.latitude.toFixed(4)),
                            lon: parseFloat(p.longitude.toFixed(4)),
                            source: 'Trạm khí tượng'
                        });
                    }
                });
            }

            if (items.length === 0) {
                targetContainer.innerHTML = `<div class="p-2.5 text-[11px] text-slate-400">Không tìm thấy địa danh "${escapeHtml(query)}". Hãy thử dán tọa độ từ Google Maps (VD: 21.1489, 105.1614).</div>`;
                return;
            }

            lastGeoItems = items;
            targetContainer.innerHTML = items.map((item, gi) => `
                <div onclick="jumpToGeoItem(${gi})" class="p-2.5 hover:bg-white/10 cursor-pointer flex justify-between items-start gap-2 text-xs border-t border-white/5">
                    <div>
                        <div class="font-semibold text-emerald-300 leading-snug"><i class="fa-solid fa-location-dot text-rose-400 mr-1"></i>${escapeHtml(item.name)}</div>
                        <div class="text-[10px] text-slate-400 font-mono mt-0.5">${item.lat}, ${item.lon} • ${item.source}</div>
                    </div>
                    <i class="fa-solid fa-arrow-up-right-from-square text-slate-500 text-[10px] mt-1"></i>
                </div>
            `).join('');
        } catch (err) {
            targetContainer.innerHTML = `<div class="p-2.5 text-[11px] text-rose-400">Lỗi tìm kiếm trực tuyến. Bạn có thể dán trực tiếp tọa độ (Lat, Lon).</div>`;
        }
    }

    function executeGlobalSearch() {
        const q = document.getElementById('search-input').value.trim();
        if (!q) return;
        const parsed = parseGoogleMapsOrCoords(q);
        if (parsed) {
            jumpToSearchedPoint(parsed.lat, parsed.lon, parsed.label);
        } else {
            searchGlobalGeocoding(q);
        }
    }

    function jumpToSearchedPoint(lat, lon, label) {
        toggleSearch();
        map.setView([lat, lon], 13);
        const bortle = estimateVNLightPollution(lat, lon);
        selectLocation(lat, lon, label, bortle);
        if (label.startsWith("Điểm từ") || label.startsWith("Tọa độ")) {
            reverseGeocodeName(lat, lon);
        }
    }

