    // =========================================================================
    // 7. CÁC TIỆN ÍCH ĐIỀU KHIỂN GIAO DIỆN
    // =========================================================================
    function switchPopupView(view) {
        if (view === 'overview') {
            document.getElementById('popup-view-overview').classList.remove('hidden');
            document.getElementById('popup-view-forecast').classList.add('hidden');
        } else {
            document.getElementById('popup-view-overview').classList.add('hidden');
            document.getElementById('popup-view-forecast').classList.remove('hidden');
        }
    }

    function openMainPopup(view) {
        document.getElementById('floating-popup').classList.remove('hidden');
        switchPopupView(view);
    }

    function toggleMinimizePopup() {
        const pop = document.getElementById('floating-popup');
        const btn = document.getElementById('btn-min-popup');
        const isMin = pop.classList.toggle('popup-minimized');
        if (btn) {
            btn.innerHTML = isMin
                ? `<i class="fa-solid fa-chevron-up"></i>`
                : `<i class="fa-solid fa-chevron-down"></i>`;
        }
    }

    function closePopup() {
        document.getElementById('floating-popup').classList.add('hidden');
    }

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            if (!document.getElementById('detail-modal').classList.contains('hidden')) { closeDetailModal(); return; }
            if (!document.getElementById('weather-dashboard-modal').classList.contains('hidden')) { closeWeatherDashboard(); return; }
            if (!document.getElementById('drawer-modal').classList.contains('hidden')) { closeDrawer(); return; }
            if (!document.getElementById('search-bar').classList.contains('hidden')) { toggleSearch(); return; }
        }
        if (e.key === '/' && document.activeElement?.tagName !== 'INPUT') {
            e.preventDefault();
            if (document.getElementById('search-bar').classList.contains('hidden')) toggleSearch();
        }
    });

    function locateUser() {
        if (navigator.geolocation) {
            setStatusBanner("Đang định vị GPS...", "loading");
            navigator.geolocation.getCurrentPosition(pos => {
                const lat = parseFloat(pos.coords.latitude.toFixed(4));
                const lon = parseFloat(pos.coords.longitude.toFixed(4));
                selectLocation(lat, lon, "Vị trí hiện tại của bạn");
                reverseGeocodeName(lat, lon);
            }, () => {
                setStatusBanner("Trình duyệt chưa cấp quyền vị trí GPS", "error");
            });
        }
    }

    function jumpPresetSpot(idx) {
        const spot = VIETNAM_SPOTS[idx];
        if (!spot) return;
        map.flyTo([spot.lat, spot.lon], 11, { duration: 0.9 });
        selectLocation(spot.lat, spot.lon, spot.name, spot.bortle, spot.elev, spot.valElev);
    }

    function updateSavedBadge() {
        const badge = document.getElementById('saved-count-badge');
        if (!badge) return;
        if (savedSpots.length > 0) {
            badge.classList.remove('hidden');
            badge.innerText = savedSpots.length;
        } else {
            badge.classList.add('hidden');
        }
    }

    function isCurrentSpotSaved() {
        return savedSpots.some(s =>
            s.name === currentSpot.name ||
            (Math.abs(s.lat - currentSpot.lat) < 0.0005 && Math.abs(s.lon - currentSpot.lon) < 0.0005)
        );
    }

    function updateBookmarkButton() {
        const btn = document.getElementById('btn-bookmark');
        if (!btn) return;
        btn.innerHTML = isCurrentSpotSaved()
            ? `<i class="fa-solid fa-bookmark text-emerald-400"></i>`
            : `<i class="fa-regular fa-bookmark text-slate-300"></i>`;
    }

    function saveCurrentSpot() {
        const existingIdx = savedSpots.findIndex(s =>
            s.name === currentSpot.name ||
            (Math.abs(s.lat - currentSpot.lat) < 0.0005 && Math.abs(s.lon - currentSpot.lon) < 0.0005)
        );
        if (existingIdx === -1) {
            savedSpots.push({
                lat: currentSpot.lat,
                lon: currentSpot.lon,
                name: currentSpot.name,
                bortle: currentSpot.bortle,
                elev: currentSpot.elevation ?? currentSpot.elev ?? null,
                valElev: currentSpot.valleyElevation ?? currentSpot.valElev ?? null
            });
        } else {
            savedSpots.splice(existingIdx, 1);
        }
        localStorage.setItem('trammay_saved_vn', JSON.stringify(savedSpots));
        updateBookmarkButton();
        updateSavedBadge();
    }

    function openSavedSpot(i) {
        const sp = savedSpots[i];
        if (!sp) return;
        closeDrawer();
        selectLocation(sp.lat, sp.lon, sp.name, sp.bortle, sp.elev ?? null, sp.valElev ?? null);
    }

    function deleteSavedSpot(i, ev) {
        if (ev) ev.stopPropagation();
        savedSpots.splice(i, 1);
        localStorage.setItem('trammay_saved_vn', JSON.stringify(savedSpots));
        updateBookmarkButton();
        updateSavedBadge();
        navAction('saved');
    }

    function closeDrawer() {
        document.getElementById('drawer-modal').classList.add('hidden');
    }

    function navAction(tab) {
        ['map', 'weather', 'saved', 'settings'].forEach(t => {
            const el = document.getElementById(`nav-${t}`);
            if (!el) return;
            el.className = t === tab 
                ? "bottom-nav-pill active-nav flex flex-col items-center justify-center w-20 py-1.5 rounded-2xl relative"
                : "bottom-nav-pill flex flex-col items-center justify-center w-20 py-1.5 rounded-2xl text-slate-400 hover:text-white relative";
        });
        if (tab === 'map') openMainPopup('overview');
        if (tab === 'weather') openWeatherDashboard();
        if (tab === 'saved') {
            document.getElementById('drawer-title').innerText = "Địa điểm săn ảnh đã lưu";
            document.getElementById('drawer-body').innerHTML = savedSpots.length 
                ? savedSpots.map((s, si) => `
                    <div onclick="openSavedSpot(${si});" class="sr-card p-3 rounded-xl flex justify-between items-center cursor-pointer hover:border-emerald-400/50">
                        <div>
                            <div class="font-bold text-white">${escapeHtml(s.name)}</div>
                            <div class="text-[10px] text-slate-400 font-mono">${s.lat}, ${s.lon} • Bortle ${s.bortle}${s.elev ? ` • ${s.elev}m` : ''}</div>
                        </div>
                        <div class="flex items-center gap-2">
                            <button onclick="deleteSavedSpot(${si}, event)" title="Xóa điểm đã lưu" class="w-7 h-7 rounded-lg bg-rose-500/15 text-rose-300 hover:bg-rose-500/30 flex items-center justify-center">
                                <i class="fa-solid fa-trash-can text-xs"></i>
                            </button>
                            <i class="fa-solid fa-chevron-right text-slate-500"></i>
                        </div>
                    </div>
                  `).join('')
                : `<div class="text-slate-400 text-center py-6">Chưa có địa điểm nào được lưu. Hãy bấm biểu tượng Bookmark trên thẻ địa điểm.</div>`;
            document.getElementById('drawer-modal').classList.remove('hidden');
        }
        if (tab === 'settings') {
            document.getElementById('drawer-title').innerText = "Cài đặt nền Google Maps & Lớp phủ";
            document.getElementById('drawer-body').innerHTML = `
                <div class="space-y-2.5">
                    <div class="text-slate-400 text-[11px]">Chọn chế độ hiển thị Google Maps:</div>
                    <div class="grid grid-cols-3 gap-2">
                        <button onclick="setGoogleMapLayer('gmap_dark'); closeDrawer();" class="p-2.5 rounded-xl border ${gmapStyleMode === 'gmap_dark' ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300' : 'border-white/10 bg-[#0e1217] text-slate-300'} font-bold text-[11px]">🌑 G.Map Tối</button>
                        <button onclick="setGoogleMapLayer('gmap_hybrid'); closeDrawer();" class="p-2.5 rounded-xl border ${gmapStyleMode === 'gmap_hybrid' ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300' : 'border-white/10 bg-[#0e1217] text-slate-300'} font-bold text-[11px]">🛰️ Vệ Tinh</button>
                        <button onclick="setGoogleMapLayer('gmap_terrain'); closeDrawer();" class="p-2.5 rounded-xl border ${gmapStyleMode === 'gmap_terrain' ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300' : 'border-white/10 bg-[#0e1217] text-slate-300'} font-bold text-[11px]">⛰️ Địa Hình</button>
                    </div>
                    <button onclick="renderDefaultSpotMarkers(); closeDrawer();" class="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/15 font-bold text-white mt-2">Khôi phục danh sách 48 điểm Trekking & Săn Mây</button>
                </div>
            `;
            document.getElementById('drawer-modal').classList.remove('hidden');
        }
    }

