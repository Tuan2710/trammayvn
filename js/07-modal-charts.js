    // =========================================================================
    // 6. MÀN HÌNH PHÂN TÍCH CHUYÊN SÂU: BIỂU ĐỒ QUỸ ĐẠO THIÊN VĂN + LƯỚI 10 Ô CHỈ SỐ
    // =========================================================================
    function updateModalHeaderTitle() {
        const m = weatherDaysCache[selectedDayIndex];
        const dtStr = m ? `${String(selectedHourInDay).padStart(2, '0')}:00 • ${m.dateStr.split('-').reverse().slice(0, 2).join('/')}` : '';
        document.getElementById('modal-location-name').innerText = `${currentSpot.name}${dtStr ? ' • ' + dtStr : ''}`;
    }

    function openDetailModal(tab = 'weather', dayIdx = 0) {
        selectedDayIndex = dayIdx;
        activeModalTab = tab;
        const m = weatherDaysCache[dayIdx];
        if (m) {
            if (tab === 'cloud') selectedHourInDay = m.peakWindowHour;
            else if (tab === 'trek') selectedHourInDay = (m.capeMax >= 500) ? m.thunderPeakHour : (m.coldestHour ?? (m.srHourExact ?? 6));
            else if (tab === 'astro') selectedHourInDay = m.bestAstroIsNextDay ? (m.bestEveningHour ?? 23) : (m.bestAstroHour ?? 23);
            else selectedHourInDay = m.srHourExact ?? 6;
        }
        document.getElementById('detail-modal').classList.remove('hidden');
        updateModalHeaderTitle();
        document.getElementById('modal-gmap').href = `https://www.google.com/maps?q=${currentSpot.lat},${currentSpot.lon}`;
        switchModalTab(tab);
    }

    function closeDetailModal() {
        document.getElementById('detail-modal').classList.add('hidden');
    }

    function switchModalTab(tab) {
        activeModalTab = tab;
        ['weather', 'cloud', 'trek', 'sun', 'astro'].forEach(t => {
            const btn = document.getElementById(`mtab-${t}`);
            if (!btn) return;
            btn.className = t === tab 
                ? "py-2 rounded-xl bg-emerald-600 text-white transition shadow"
                : "py-2 rounded-xl text-slate-400 hover:text-white transition";
        });
        renderModalContent();
    }

    function selectHourlyPoint(hr) {
        selectedHourInDay = hr;
        updateModalHeaderTitle();
        renderModalContent();
    }

    let sliderRafId = null;

    function handleSmoothHourSlide(hr) {
        if (hr === selectedHourInDay) return;
        selectedHourInDay = hr;

        const slider = document.getElementById('celestial-hour-slider');
        if (slider) {
            slider.style.setProperty('--slider-pct', `${((hr / 23) * 100).toFixed(1)}%`);
            const selX = 18 + (hr / 23) * (460 - 36);
            const sunYs = JSON.parse(slider.dataset.sunYs || '[]');
            const selY = sunYs[hr] ?? 82;
            const shortDate = slider.dataset.shortDate || '';

            const line = document.getElementById('celestial-guide-line');
            const dot = document.getElementById('celestial-guide-dot');
            const dateTxt = document.getElementById('celestial-guide-date');
            const badge = document.getElementById('celestial-badge-time');

            if (line) { line.setAttribute('x1', selX); line.setAttribute('x2', selX); }
            if (dot) { dot.setAttribute('cx', selX); dot.setAttribute('cy', selY); }
            if (dateTxt) { dateTxt.setAttribute('x', selX); }
            if (badge) { badge.textContent = `${String(hr).padStart(2, '0')}:00 • ${shortDate}`; }
        }

        document.querySelectorAll('#celestial-quick-hours button').forEach(btn => {
            const qh = parseInt(btn.dataset.qhr, 10);
            btn.className = qh === hr
                ? 'shrink-0 min-w-[46px] px-1.5 py-1.5 rounded-xl border text-center transition bg-emerald-500/20 border-emerald-400 text-white shadow'
                : 'shrink-0 min-w-[46px] px-1.5 py-1.5 rounded-xl border text-center transition bg-[#151b23] border-white/5 text-slate-400 hover:text-white hover:border-white/20';
            if (qh === hr) btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        });

        updateModalHeaderTitle();

        if (sliderRafId) cancelAnimationFrame(sliderRafId);
        sliderRafId = requestAnimationFrame(() => {
            const box = document.getElementById('celestial-timeline-box');
            const body = document.getElementById('modal-dynamic-body');
            if (!box || !body) return;

            const preservedBox = box;
            renderModalContent();
            const newBox = document.getElementById('celestial-timeline-box');
            if (newBox && newBox.parentNode) {
                newBox.parentNode.replaceChild(preservedBox, newBox);
            }
        });
    }

    // Vẽ biểu đồ SVG quỹ đạo Mặt Trời, Mặt Trăng & Tâm Ngân Hà tương tác 24h

    // =========================================================================
    // ENGINE THIÊN VĂN CHUẨN XÁC: TỌA ĐỘ THIÊN CẦU TÂM NGÂN HÀ (SAGITTARIUS A*)
    // =========================================================================
    function getGalacticCenterAltAz(dateObj, latDeg, lonDeg) {
        // J2000 coordinates of Galactic Center (Sagittarius A*)
        const RA_HOURS = 17 + 45 / 60 + 40.04 / 3600; // 17.76112h
        const DEC_DEG = -(29 + 0 / 60 + 28.1 / 3600); // -29.0078°

        // Julian Date
        const JD = dateObj.getTime() / 86400000 + 2440587.5;
        const D = JD - 2451545.0;

        // Greenwich Mean Sidereal Time (GMST) in hours
        let GMST = 18.697374558 + 24.06570982441908 * D;
        GMST = ((GMST % 24) + 24) % 24;

        // Local Sidereal Time (LST) in hours
        let LST = GMST + lonDeg / 15.0;
        LST = ((LST % 24) + 24) % 24;

        // Hour Angle (HA) in radians
        const HA_hours = LST - RA_HOURS;
        const HA_rad = (HA_hours * 15.0) * Math.PI / 180.0;
        const dec_rad = DEC_DEG * Math.PI / 180.0;
        const lat_rad = latDeg * Math.PI / 180.0;

        // Altitude (sin Alt = sin Dec * sin Lat + cos Dec * cos Lat * cos HA)
        const sinAlt = Math.sin(dec_rad) * Math.sin(lat_rad) + Math.cos(dec_rad) * Math.cos(lat_rad) * Math.cos(HA_rad);
        const altRad = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
        const altDeg = altRad * 180.0 / Math.PI;

        // Azimuth (đo từ Bắc theo chiều kim đồng hồ: N=0°, E=90°, S=180°, W=270°)
        const azY = -Math.sin(HA_rad) * Math.cos(dec_rad);
        const azX = Math.cos(lat_rad) * Math.sin(dec_rad) - Math.sin(lat_rad) * Math.cos(dec_rad) * Math.cos(HA_rad);
        const azDeg = ((Math.atan2(azY, azX) * 180.0 / Math.PI) + 360.0) % 360.0;

        return {
            altDeg: parseFloat(altDeg.toFixed(1)),
            azDeg: Math.round(azDeg),
            azCompass: degToCompassVN(azDeg)
        };
    }

    function getBestMilkyWayWindow(dateStr, lat, lon, raw = null, nextDayHourly24 = null, bortleVal = 3.5) {
        const base = new Date(`${dateStr}T18:00:00+07:00`);
        let bestHrs = [];
        let maxAlt = -90;
        let bestTime = "";
        let bestDir = "";
        const mwSlotScores = [];

        // Quét từ 18:00 tối hôm nay đến 05:00 sáng hôm sau
        for (let offset = 0; offset <= 11; offset++) {
            const t = new Date(base.getTime() + offset * 3600 * 1000);
            const sunAlt = SunCalc.getPosition(t, lat, lon).altitude * 180 / Math.PI;
            const gc = getGalacticCenterAltAz(t, lat, lon);

            // Điều kiện thiên văn: Mặt Trời lặn sâu dưới -12° (chạng vạng hàng hải/thiên văn) và Tâm Ngân Hà cao >= 12°
            if (sunAlt <= -12 && gc.altDeg >= 12) {
                const vnDate = new Date(t.getTime() + 7 * 3600 * 1000);
                const hrOfDay = vnDate.getUTCHours();
                const dayOffset = offset >= 6 ? 1 : 0; // 18h..23h = 0, 00h..05h = 1
                const hrStr = `${String(hrOfDay).padStart(2, '0')}:00`;
                bestHrs.push(hrStr);
                if (gc.altDeg > maxAlt) {
                    maxAlt = gc.altDeg;
                    bestTime = hrStr;
                    bestDir = `${gc.azCompass} (${gc.azDeg}°)`;
                }

                let hSlot = null;
                if (dayOffset === 0 && Array.isArray(raw?.hourly24)) hSlot = raw.hourly24[hrOfDay] || null;
                else if (dayOffset === 1 && Array.isArray(nextDayHourly24)) hSlot = nextDayHourly24[hrOfDay] || null;

                const cTot = hSlot ? hSlot.cTot : (raw?.nightCloud ?? 45);
                const cLow = hSlot ? hSlot.cLow : Math.round(cTot * 0.4);
                const cMid = hSlot ? hSlot.cMid : Math.round(cTot * 0.4);
                const cHigh = hSlot ? hSlot.cHigh : Math.round(cTot * 0.4);
                const fogRisk = hSlot ? (hSlot.fogRisk ?? 0) : 0;
                const visKm = hSlot ? (hSlot.visKm ?? 10) : 10;

                const effCloud = Math.min(100, Math.max(cTot * 0.85, cLow * 1.0 + cMid * 0.85 + cHigh * 0.35));
                const clearPts = effCloud >= 85 ? Math.max(0, (100 - effCloud) * 0.35) : 45 * Math.pow(clamp01(1 - effCloud / 100), 1.2);
                const bortlePts = 22 * clamp01((8.5 - Number(bortleVal || 4)) / 7.5);
                const altPts = 15 * clamp01((gc.altDeg - 10) / 28);

                const moonIllum = SunCalc.getMoonIllumination(t);
                const moonFrac = clamp01(moonIllum.fraction ?? 0);
                const moonAltDeg = SunCalc.getMoonPosition(t, lat, lon).altitude * 180 / Math.PI;
                let moonGlare = 0;
                if (moonAltDeg > 0) {
                    moonGlare = moonFrac * clamp01(moonAltDeg / 22) * (1 - 0.6 * clamp01(effCloud / 100));
                }
                const moonPts = 18 * (1 - moonGlare);
                const fogPen = clamp01(fogRisk / 75) * 8 + (visKm < 5 ? clamp01((5 - visKm) / 4) * 4 : 0);

                mwSlotScores.push(Math.min(99, Math.max(2, Math.round(clearPts + bortlePts + altPts + moonPts - fogPen))));
            }
        }
        if (bestHrs.length === 0) {
            return {
                visible: false,
                maxAlt: 0,
                mwPhotoScore: 0,
                mwRatingLabel: "Khuất chân trời",
                summary: "Tâm Ngân Hà nằm thấp dưới chân trời trong khung giờ tối mùa này (Mùa lõi Ngân Hà đẹp nhất từ tháng 2 đến tháng 10)."
            };
        }

        const sortedMw = [...mwSlotScores].sort((a, b) => b - a);
        const topMw = sortedMw.slice(0, Math.min(3, sortedMw.length));
        const mwPhotoScore = topMw.length ? Math.round(topMw.reduce((s, v) => s + v, 0) / topMw.length) : 0;
        let mwRatingLabel = "Khó chụp (mây/trăng dày)";
        if (mwPhotoScore >= 75) mwRatingLabel = "Rất lý tưởng săn lõi";
        else if (mwPhotoScore >= 55) mwRatingLabel = "Khá tốt để phơi sáng";
        else if (mwPhotoScore >= 35) mwRatingLabel = "Trung bình (canh khoảng quang)";

        return {
            visible: true,
            maxAlt,
            mwPhotoScore,
            mwRatingLabel,
            summary: `Lõi Ngân Hà mọc rõ từ <strong>${bestHrs[0]}</strong> đến <strong>${bestHrs[bestHrs.length - 1]}</strong> • Đạt đỉnh cao nhất <strong>${maxAlt}°</strong> lúc <strong>${bestTime}</strong> tại hướng <strong>${bestDir}</strong> (Khả năng chụp lõi: <strong>${mwPhotoScore}%</strong> – ${mwRatingLabel}).`
        };
    }

    function buildCelestialTimelineSVG(m) {
        const width = 460;
        const height = 115;
        const horizonY = 82;
        const dateBase = new Date(`${m.dateStr}T00:00:00+07:00`);

        let sunPts = [];
        let moonPts = [];
        let gcPts = [];

        const rawAlts = [];
        for (let hr = 0; hr <= 23; hr++) {
            const tObj = new Date(dateBase.getTime() + hr * 3600 * 1000);
            const sunAltDeg = SunCalc.getPosition(tObj, currentSpot.lat, currentSpot.lon).altitude * 180 / Math.PI;
            const moonAltDeg = SunCalc.getMoonPosition(tObj, currentSpot.lat, currentSpot.lon).altitude * 180 / Math.PI;
            const gcPos = getGalacticCenterAltAz(tObj, currentSpot.lat, currentSpot.lon);
            rawAlts.push({ hr, sunAltDeg, moonAltDeg, gcPos });
        }
        const maxPeakAlt = Math.max(52, ...rawAlts.map(a => Math.max(a.sunAltDeg, a.moonAltDeg, a.gcPos.altDeg)));

        rawAlts.forEach(({ hr, sunAltDeg, moonAltDeg, gcPos }) => {
            const x = 18 + (hr / 23) * (width - 36);
            const ySun = horizonY - (sunAltDeg / maxPeakAlt) * 58;
            sunPts.push({ x, y: Math.max(18, Math.min(102, ySun)), above: sunAltDeg > -6 });

            const yMoon = horizonY - (moonAltDeg / maxPeakAlt) * 58;
            moonPts.push({ x, y: Math.max(18, Math.min(102, yMoon)), above: moonAltDeg > 0 });

            const gcAltDeg = gcPos.altDeg;
            const yGc = horizonY - (gcAltDeg / maxPeakAlt) * 58;
            gcPts.push({ x, y: Math.max(18, Math.min(102, yGc)), above: gcAltDeg > 5, altDeg: gcAltDeg, azDeg: gcPos.azDeg });
        });

        const toPath = (pts) => pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

        const selX = 18 + (selectedHourInDay / 23) * (width - 36);
        const selSunY = sunPts[selectedHourInDay]?.y || horizonY;
        const shortDate = m.dateStr.split('-').reverse().slice(0, 2).join('/');

        // Tạo các điểm click cho 24 giờ
        const hourTicks = [0, 3, 6, 9, 12, 15, 18, 21];
        const tickHtml = hourTicks.map(h => {
            const tx = 18 + (h / 23) * (width - 36);
            const isSel = Math.abs(h - selectedHourInDay) <= 1;
            return `<text x="${tx}" y="14" text-anchor="middle" fill="${isSel ? '#fbbf24' : '#64748b'}" font-size="10" font-family="JetBrains Mono" font-weight="${isSel ? '700' : '500'}">${String(h).padStart(2, '0')}:00</text>`;
        }).join('');

        const clickZones = Array.from({ length: 24 }, (_, hr) => {
            const zx = 18 + (hr / 23) * (width - 36) - 9;
            return `<rect x="${zx}" y="0" width="18" height="${height}" fill="transparent" class="cursor-pointer" onclick="selectHourlyPoint(${hr})" />`;
        }).join('');

        const sliderPct = ((selectedHourInDay / 23) * 100).toFixed(1) + '%';

        return `
            <div id="celestial-timeline-box" class="bg-[#0e1217] rounded-2xl p-3 border border-white/10 space-y-2">
                <div class="flex items-center justify-between text-[11px] px-1">
                    <span class="text-slate-400">Kéo thanh trượt hoặc chạm biểu đồ:</span>
                    <span id="celestial-badge-time" class="px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/50 text-amber-300 font-mono font-bold">${String(selectedHourInDay).padStart(2, '0')}:00 • ${shortDate}</span>
                </div>

                <svg id="celestial-svg" viewBox="0 0 ${width} ${height}" class="w-full h-32 select-none overflow-visible">
                    <defs>
                        <linearGradient id="sunGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.35" />
                            <stop offset="100%" stop-color="#f59e0b" stop-opacity="0.0" />
                        </linearGradient>
                        <linearGradient id="nightZoneGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stop-color="#312e81" stop-opacity="0.22" />
                            <stop offset="100%" stop-color="#1e1b4b" stop-opacity="0.04" />
                        </linearGradient>
                        <linearGradient id="goldenZoneGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.22" />
                            <stop offset="100%" stop-color="#f59e0b" stop-opacity="0.02" />
                        </linearGradient>
                    </defs>

                    <!-- Dải nền khung giờ Đêm / Bình Minh / Ban Ngày / Hoàng Hôn -->
                    <rect x="18" y="20" width="${((5 / 23) * (width - 36)).toFixed(1)}" height="${horizonY - 20}" fill="url(#nightZoneGrad)" rx="4" />
                    <rect x="${(18 + (5 / 23) * (width - 36)).toFixed(1)}" y="20" width="${((2 / 23) * (width - 36)).toFixed(1)}" height="${horizonY - 20}" fill="url(#goldenZoneGrad)" />
                    <rect x="${(18 + (17 / 23) * (width - 36)).toFixed(1)}" y="20" width="${((2 / 23) * (width - 36)).toFixed(1)}" height="${horizonY - 20}" fill="url(#goldenZoneGrad)" />
                    <rect x="${(18 + (19 / 23) * (width - 36)).toFixed(1)}" y="20" width="${((4 / 23) * (width - 36)).toFixed(1)}" height="${horizonY - 20}" fill="url(#nightZoneGrad)" rx="4" />

                    ${tickHtml}

                    <!-- Đường chân trời -->
                    <line x1="10" y1="${horizonY}" x2="${width - 10}" y2="${horizonY}" stroke="rgba(255,255,255,0.14)" stroke-width="1" />

                    <!-- Quỹ đạo Tâm Ngân Hà -->
                    <path d="${toPath(gcPts)}" fill="none" stroke="#a855f7" stroke-width="2.2" stroke-linecap="round" opacity="0.85" />

                    <!-- Quỹ đạo Mặt Trăng -->
                    <path d="${toPath(moonPts)}" fill="none" stroke="#38bdf8" stroke-width="2" stroke-dasharray="3,2" stroke-linecap="round" />

                    <!-- Quỹ đạo Mặt Trời -->
                    <path d="${toPath(sunPts)}" fill="none" stroke="#f59e0b" stroke-width="2.5" stroke-linecap="round" />

                    <!-- Thanh chỉ thị giờ đang chọn (cập nhật mượt qua ID, không render lại DOM) -->
                    <line id="celestial-guide-line" x1="${selX}" y1="20" x2="${selX}" y2="${horizonY + 14}" stroke="#ffffff" stroke-width="1.2" stroke-dasharray="2,2" opacity="0.75" />
                    <circle id="celestial-guide-dot" cx="${selX}" cy="${selSunY}" r="4.5" fill="#ffffff" stroke="#f59e0b" stroke-width="2" />

                    <text id="celestial-guide-date" x="${selX}" y="${horizonY + 30}" text-anchor="middle" fill="#94a3b8" font-size="9.5" font-family="JetBrains Mono">${shortDate}</text>

                    ${clickZones}
                </svg>

                <!-- Thanh kéo 24 giờ mượt mà không bị hủy DOM khi đang giữ tay -->
                <div class="px-1 py-1.5">
                    <input
                        id="celestial-hour-slider"
                        type="range"
                        min="0"
                        max="23"
                        step="1"
                        value="${selectedHourInDay}"
                        style="--slider-pct: ${sliderPct}"
                        data-sun-ys='${JSON.stringify(sunPts.map(p => Number(p.y.toFixed(1))))}'
                        data-short-date="${shortDate}"
                        oninput="handleSmoothHourSlide(parseInt(this.value, 10))"
                        onchange="selectHourlyPoint(parseInt(this.value, 10))"
                        class="smooth-hour-slider"
                    >
                </div>

                <!-- Chú thích 3 đường quỹ đạo -->
                <div class="flex items-center justify-center gap-5 text-[11px] font-medium text-slate-300 pt-0.5">
                    <span class="flex items-center gap-1.5"><span class="w-3 h-0.5 bg-amber-400 inline-block"></span> Mặt Trời</span>
                    <span class="flex items-center gap-1.5"><span class="w-3 h-0.5 bg-sky-400 inline-block"></span> Mặt Trăng</span>
                    <span class="flex items-center gap-1.5"><span class="w-3 h-0.5 bg-purple-400 inline-block"></span> Tâm Ngân Hà</span>
                </div>
                ${activeModalTab === 'astro' ? `<div class="text-center text-[10px] text-slate-400">Trục 00h–23h ngày <strong>${shortDate}</strong> (00h–04h là rạng sáng • 20h–23h là tối cùng ngày)</div>` : ''}

                <!-- Dải thẻ mini 24 giờ trực quan: Icon thời tiết + Nhiệt độ + % Biển mây -->
                <div id="celestial-quick-hours" class="flex gap-1.5 overflow-x-auto pt-1 pb-1 no-scrollbar">
                    ${m.hourly24.map(slot => {
                        const isSel = selectedHourInDay === slot.hr;
                        const cPct = slot.cloudSeaScore ?? 0;
                        const cloudDot = cPct >= 65 ? 'text-emerald-400' : cPct >= 40 ? 'text-sky-400' : 'text-slate-500';
                        return `
                            <button data-qhr="${slot.hr}" onclick="selectHourlyPoint(${slot.hr})" class="shrink-0 min-w-[46px] px-1.5 py-1.5 rounded-xl border text-center transition ${isSel ? 'bg-emerald-500/20 border-emerald-400 text-white shadow' : 'bg-[#151b23] border-white/5 text-slate-400 hover:text-white hover:border-white/20'}">
                                <div class="text-[9.5px] font-mono font-bold ${isSel ? 'text-emerald-300' : ''}">${String(slot.hr).padStart(2, '0')}h</div>
                                <div class="text-xs my-0.5 leading-none">${slot.wmo?.icon || '⛅'}</div>
                                <div class="text-[10px] font-mono font-bold text-slate-200">${Math.round(slot.temp)}°</div>
                                <div class="text-[8.5px] font-mono font-bold ${cloudDot}">☁${cPct}%</div>
                            </button>
                        `;
                    }).join('')}
                </div>
            </div>
        `;
    }

    // Vẽ biểu đồ mặt cắt khí quyển thẳng đứng 3D: Thung lũng -> Đáy/Đỉnh mây -> Đỉnh núi -> Mực 0°C & Nghịch nhiệt
    function buildVerticalCloudProfileSVG(m, hrSlot, cm) {
        const peakElev = Math.round(currentSpot.elevation || 1680);
        const valleyElev = Math.round(currentSpot.valleyElevation || 950);
        const cloudBase = cm.cloudBaseASL != null ? Math.round(cm.cloudBaseASL) : null;
        const hasUpperDeck = cm.upperCloudBase != null && (cm.cloudSeaScore < 35 || (cloudBase != null && cloudBase >= peakElev - 20));
        const hasBelowCloud = cm.isPeakFoggedIn
            || (cm.cloudTopASL != null && (cm.cloudThickness > 20 || cm.cloudTopASL > valleyElev + 20))
            || (!hasUpperDeck && cm.cloudSeaScore >= 35 && cloudBase != null && cloudBase < peakElev - 20);
        const cloudTop = hasBelowCloud
            ? (cm.cloudTopASL != null
                ? Math.round(cm.cloudTopASL)
                : (cm.isPeakFoggedIn
                    ? Math.max(peakElev + 60, (cloudBase ?? valleyElev) + 180)
                    : Math.min(peakElev - 50, Math.max((cloudBase ?? valleyElev) + 120, Math.round((cloudBase ?? valleyElev) + (peakElev - (cloudBase ?? valleyElev)) * 0.55)))))
            : (hasUpperDeck
                ? (cm.upperCloudTop != null ? Math.round(cm.upperCloudTop) : Math.round(cm.upperCloudBase + 260))
                : null);
        const displayClearance = cm.clearance != null
            ? cm.clearance
            : (hasBelowCloud && cloudTop != null ? Math.round(peakElev - cloudTop) : null);
        const displayBase = hasUpperDeck ? Math.round(cm.upperCloudBase) : cloudBase;
        const upliftTop = (hasBelowCloud && cloudTop != null && cm.orographicUpliftM > 0) ? Math.round(cloudTop + cm.orographicUpliftM) : cloudTop;
        const frzElev = hrSlot.freezingLevelASL != null ? Math.round(hrSlot.freezingLevelASL) : null;

        const candidates = [valleyElev, peakElev];
        if ((hasBelowCloud || hasUpperDeck) && displayBase != null) candidates.push(displayBase);
        if (hasBelowCloud && upliftTop != null) candidates.push(upliftTop);
        if (hasUpperDeck && cloudTop != null && cloudTop <= peakElev + 1500) candidates.push(cloudTop);
        if (frzElev != null && frzElev <= peakElev + 1200 && frzElev >= valleyElev - 300) candidates.push(frzElev);

        const minH = Math.max(0, Math.floor((Math.min(...candidates) - 180) / 100) * 100);
        const maxH = Math.ceil((Math.max(...candidates) + 320) / 100) * 100;
        const spanH = Math.max(400, maxH - minH);

        const width = 460;
        const height = 168;
        const padL = 54;
        const padR = 18;
        const padT = 18;
        const padB = 22;
        const plotW = width - padL - padR;
        const plotH = height - padT - padB;

        const yOf = (elev) => {
            const clamped = Math.max(minH, Math.min(maxH, elev));
            return padT + plotH * (1 - (clamped - minH) / spanH);
        };

        const yValley = yOf(valleyElev);
        const yPeak = yOf(peakElev);
        const peakX = padL + plotW * 0.72;
        const valleyStartX = padL + plotW * 0.28;

        // 4 mốc lưới cao độ ngang
        const gridSteps = [0, 0.33, 0.67, 1].map(f => Math.round((minH + f * spanH) / 50) * 50);
        const gridHtml = gridSteps.map(hVal => {
            const gy = yOf(hVal);
            return `
                <line x1="${padL}" y1="${gy.toFixed(1)}" x2="${width - padR}" y2="${gy.toFixed(1)}" stroke="rgba(255,255,255,0.07)" stroke-width="1" />
                <text x="${padL - 6}" y="${(gy + 3).toFixed(1)}" text-anchor="end" fill="#64748b" font-size="9.5" font-family="JetBrains Mono">${hVal}m</text>
            `;
        }).join('');

        // Lớp mây bão hòa & vùng đệm nâng địa hình (tách biệt mây dưới đỉnh vs trần mây trên đỉnh)
        let cloudLayerHtml = '';
        if (hasBelowCloud && displayBase != null && cloudTop != null) {
            const yTop = yOf(cloudTop);
            const yBot = yOf(Math.max(minH, displayBase));
            const boxH = Math.max(6, yBot - yTop);
            const fillCol = cm.isPeakFoggedIn ? 'rgba(251, 191, 36, 0.28)' : 'rgba(56, 189, 248, 0.28)';
            const strokeCol = cm.isPeakFoggedIn ? '#fbbf24' : '#38bdf8';

            cloudLayerHtml += `
                <rect x="${padL}" y="${yTop.toFixed(1)}" width="${plotW}" height="${boxH.toFixed(1)}" fill="${fillCol}" />
                <line x1="${padL}" y1="${yTop.toFixed(1)}" x2="${width - padR}" y2="${yTop.toFixed(1)}" stroke="${strokeCol}" stroke-width="1.6" />
                <line x1="${padL}" y1="${yBot.toFixed(1)}" x2="${width - padR}" y2="${yBot.toFixed(1)}" stroke="${strokeCol}" stroke-width="1" stroke-dasharray="3,3" opacity="0.7" />
                <text x="${padL + 8}" y="${Math.max(padT + 10, yTop + 12).toFixed(1)}" fill="${strokeCol}" font-size="9.5" font-weight="700" font-family="JetBrains Mono">
                    ☁️ Đỉnh mây ${cloudTop}m ${cm.cloudThickness > 0 ? `(dày ${cm.cloudThickness}m)` : ''}
                </text>
            `;

            if (!cm.isPeakFoggedIn && upliftTop != null && upliftTop > cloudTop + 15) {
                const yUplift = yOf(upliftTop);
                cloudLayerHtml += `
                    <line x1="${padL}" y1="${yUplift.toFixed(1)}" x2="${width - padR}" y2="${yUplift.toFixed(1)}" stroke="#22d3ee" stroke-width="1.1" stroke-dasharray="2,3" opacity="0.85" />
                    <text x="${padL + 8}" y="${Math.max(padT + 9, yUplift - 3).toFixed(1)}" text-anchor="start" fill="#67e8f9" font-size="8.5" font-family="JetBrains Mono">+${cm.orographicUpliftM}m đệm gió</text>
                `;
            }

            if (cm.hasTrueInversion || cm.hasDrySubsidenceCap) {
                const yCap = Math.max(padT + 4, yTop - 2);
                cloudLayerHtml += `
                    <line x1="${padL}" y1="${yCap.toFixed(1)}" x2="${width - padR}" y2="${yCap.toFixed(1)}" stroke="#f97316" stroke-width="1.8" stroke-dasharray="6,3" />
                `;
            }
        } else if (hasUpperDeck && displayBase != null && cloudTop != null) {
            const yTop = yOf(cloudTop);
            const yBot = yOf(Math.max(minH, displayBase));
            const boxH = Math.max(8, yBot - yTop);
            cloudLayerHtml += `
                <rect x="${padL}" y="${yTop.toFixed(1)}" width="${plotW}" height="${boxH.toFixed(1)}" fill="rgba(129, 140, 248, 0.22)" />
                <line x1="${padL}" y1="${yBot.toFixed(1)}" x2="${width - padR}" y2="${yBot.toFixed(1)}" stroke="#818cf8" stroke-width="1.5" stroke-dasharray="4,3" />
                <text x="${padL + 8}" y="${Math.max(padT + 10, yBot - 4).toFixed(1)}" fill="#a5b4fc" font-size="9.5" font-weight="700" font-family="JetBrains Mono">
                    ☁️ Trần mây trên đỉnh: ${displayBase}–${cloudTop}m
                </text>
            `;
        }

        // Đường mực đóng băng 0°C nếu nằm trong khung nhìn
        let freezeHtml = '';
        if (frzElev != null && frzElev >= minH && frzElev <= maxH) {
            const yFrz = yOf(frzElev);
            freezeHtml = `
                <line x1="${padL}" y1="${yFrz.toFixed(1)}" x2="${width - padR}" y2="${yFrz.toFixed(1)}" stroke="#93c5fd" stroke-width="1" stroke-dasharray="4,4" opacity="0.75" />
                <text x="${padL + 8}" y="${Math.max(padT + 10, yFrz - 3).toFixed(1)}" fill="#93c5fd" font-size="8.5" font-family="JetBrains Mono">❄️ Mực 0°C: ${frzElev}m</text>
            `;
        }

        // Khối địa hình núi từ thung lũng lên đỉnh
        const terrainPoints = `${padL},${height - padB} ${padL},${yValley.toFixed(1)} ${valleyStartX.toFixed(1)},${yValley.toFixed(1)} ${peakX.toFixed(1)},${yPeak.toFixed(1)} ${width - padR},${(yPeak + (yValley - yPeak) * 0.28).toFixed(1)} ${width - padR},${height - padB}`;

        return `
            <div class="sr-card rounded-2xl p-3.5 space-y-2 border border-white/10">
                <div class="flex items-center justify-between text-[11px]">
                    <span class="font-extrabold text-cyan-300 uppercase tracking-wider flex items-center gap-1.5">
                        <i class="fa-solid fa-layer-group"></i> MẶT CẮT KHÍ QUYỂN THẲNG ĐỨNG (${hrSlot.timeStr})
                    </span>
                    <span class="font-mono text-[10px] text-slate-400">Lũng ${valleyElev}m ➔ Đỉnh ${peakElev}m</span>
                </div>

                <svg viewBox="0 0 ${width} ${height}" class="w-full h-40 select-none overflow-visible">
                    <defs>
                        <linearGradient id="mountainGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stop-color="#10b981" stop-opacity="0.48" />
                            <stop offset="100%" stop-color="#064e3b" stop-opacity="0.85" />
                        </linearGradient>
                    </defs>

                    ${gridHtml}
                    ${cloudLayerHtml}
                    ${freezeHtml}

                    <!-- Khối núi địa hình -->
                    <polygon points="${terrainPoints}" fill="url(#mountainGrad)" stroke="#34d399" stroke-width="1.6" stroke-linejoin="round" />

                    <!-- Điểm đứng trên đỉnh núi -->
                    <circle cx="${peakX.toFixed(1)}" cy="${yPeak.toFixed(1)}" r="4.5" fill="#f43f5e" stroke="#ffffff" stroke-width="1.5" />
                    <text x="${peakX.toFixed(1)}" y="${Math.max(padT + 10, yPeak - 8).toFixed(1)}" text-anchor="middle" fill="#ffffff" font-size="9.5" font-weight="800" font-family="JetBrains Mono">
                        📍 Đỉnh ${peakElev}m
                    </text>

                    <!-- Nhãn đáy thung lũng -->
                    <text x="${(padL + 6).toFixed(1)}" y="${Math.min(height - padB - 4, yValley - 4).toFixed(1)}" fill="#a7f3d0" font-size="9" font-family="JetBrains Mono">
                        Lũng ${valleyElev}m
                    </text>
                </svg>

                <div class="grid grid-cols-3 gap-1.5 text-center text-[10px] font-mono pt-0.5">
                    <div class="bg-[#0e1217] rounded-lg py-1 px-1.5 border border-white/5">
                        <span class="text-slate-400 block text-[9px]">ĐÁY MÂY (LCL)</span>
                        <span class="text-cyan-300 font-bold">${displayBase != null ? displayBase + 'm' : '--'}</span>
                    </div>
                    <div class="bg-[#0e1217] rounded-lg py-1 px-1.5 border border-white/5">
                        <span class="text-slate-400 block text-[9px]">ĐỈNH MÂY</span>
                        <span class="text-sky-300 font-bold">${cloudTop != null ? cloudTop + 'm' : 'Không có'}</span>
                    </div>
                    <div class="bg-[#0e1217] rounded-lg py-1 px-1.5 border border-white/5">
                        <span class="text-slate-400 block text-[9px]">CHÊNH ĐỈNH – MÂY</span>
                        <span class="${cm.isPeakFoggedIn ? 'text-amber-300' : hasUpperDeck ? 'text-indigo-300' : displayClearance != null ? 'text-emerald-400' : 'text-slate-400'} font-bold">${cm.isPeakFoggedIn ? 'Chìm trong mù' : (displayClearance != null ? (displayClearance >= 0 ? 'Dưới đỉnh ' + displayClearance + 'm' : 'Vượt đỉnh ' + (-displayClearance) + 'm') : (hasUpperDeck ? 'Trên đỉnh +' + Math.max(0, displayBase - peakElev) + 'm' : 'Trời quang'))}</span>
                    </div>
                </div>
            </div>
        `;
    }

    function renderModalContent() {
        const body = document.getElementById('modal-dynamic-body');
        const daySelectorContainer = document.getElementById('modal-day-selector');

        if (!weatherDaysCache.length) {
            daySelectorContainer.innerHTML = '';
            body.innerHTML = `
                <div class="sr-card rounded-2xl p-6 text-center space-y-3">
                    <i class="fa-solid fa-satellite-dish text-rose-400 text-2xl"></i>
                    <div class="text-sm font-bold text-white">Chưa nhận được phản hồi từ máy chủ khí tượng</div>
                    <button onclick="retryLiveFetch()" class="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white">Tải dữ liệu thật ngay</button>
                </div>
            `;
            return;
        }

        const m = weatherDaysCache[selectedDayIndex] || weatherDaysCache[0];
        const hrSlot = m.hourly24[selectedHourInDay] || m.hourly24[6];
        updateModalHeaderTitle();

        daySelectorContainer.innerHTML = weatherDaysCache.map((day, idx) => {
            const dt = new Date(`${day.dateStr}T12:00:00+07:00`);
            const lbl = idx === 0 ? "Hôm nay" : `${dt.getDate()}/${dt.getMonth()+1}`;
            const farDot = idx >= 7 ? `<span class="ml-1 text-[9px] text-amber-400">•</span>` : '';
            return `<button data-mday="${idx}" onclick="selectedDayIndex=${idx}; renderModalContent();" class="px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap border transition ${idx === selectedDayIndex ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300' : 'bg-[#141920] border-white/10 text-slate-400'}">${lbl}${farDot}</button>`;
        }).join('');
        requestAnimationFrame(() => {
            const activeDayBtn = daySelectorContainer.querySelector(`[data-mday="${selectedDayIndex}"]`);
            if (activeDayBtn) activeDayBtn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        });

        const farHorizonNotice = selectedDayIndex >= 7
            ? `<div class="px-3 py-2 rounded-xl bg-amber-950/50 border border-amber-500/35 text-[11px] text-amber-200 flex items-center gap-2"><i class="fa-solid fa-clock-rotate-left text-amber-400"></i><span><strong>Dự báo xu hướng tầm xa (Ngày ${selectedDayIndex + 1}/10):</strong> Khung giờ mưa/mây có thể xê dịch ±3–6 tiếng. Nên kiểm tra lại trước khi xuất phát 48 giờ.</span></div>`
            : '';

        if (activeModalTab === 'weather') {
            const uvLabel = hrSlot.uv >= 8 ? 'Rất cao' : hrSlot.uv >= 6 ? 'Cao' : hrSlot.uv >= 3 ? 'Trung bình' : 'Thấp';
            const uvColor = hrSlot.uv >= 6 ? 'text-rose-400' : hrSlot.uv >= 3 ? 'text-amber-300' : 'text-emerald-400';

            body.innerHTML = `
                ${farHorizonNotice}
                ${buildCelestialTimelineSVG(m)}

                <!-- Thẻ tóm tắt trung tâm đồng bộ cao độ đỉnh -->
                <div class="sr-card rounded-3xl p-5 text-center space-y-1.5">
                    <div class="text-4xl mb-1">${hrSlot.wmo.icon}</div>
                    <div class="text-lg font-extrabold text-white">${hrSlot.wmo.label}</div>
                    <div class="text-xs text-slate-400 font-medium">
                        Mây ${hrSlot.cTot}% • mưa ${hrSlot.rainProb}% • <span class="text-white font-bold">${hrSlot.temp}°C</span>
                    </div>
                    ${hrSlot.gridBiasCorrected ? `<div class="inline-block mt-1 px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-500/35 text-[10px] text-cyan-300 font-medium">📡 Đã lọc sương mù ô lưới thấp (${currentSpot.modelGridElevation}m) • Đỉnh thực ${currentSpot.elevation}m thoáng trên mây</div>` : ''}
                </div>

                <!-- Tiêu đề phân mục Môi trường & Gió -->
                <div class="flex items-center gap-2 text-sm font-bold text-slate-200 px-1 pt-1">
                    <i class="fa-solid fa-temperature-half text-rose-400"></i> Môi trường & Gió (${hrSlot.timeStr})
                </div>

                <!-- Lưới 14 thẻ thông số 2 cột trực quan (có thanh tiến trình & la bàn gió) -->
                <div class="grid grid-cols-2 gap-2.5">
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center justify-between">
                            <span class="flex items-center gap-1.5"><i class="fa-solid fa-temperature-half text-rose-400"></i> Nhiệt độ</span>
                            <span class="text-[10px] font-mono text-slate-500">${m.tempMin}°..${m.tempMax}°</span>
                        </div>
                        <div class="text-xl font-extrabold text-white mt-1 font-mono">${hrSlot.temp}°C</div>
                        <div class="mini-bar-track"><div class="mini-bar-fill bg-gradient-to-r from-cyan-400 via-emerald-400 to-rose-400" style="width:${Math.max(8, Math.min(100, ((hrSlot.temp + 5) / 40) * 100))}%"></div></div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center justify-between">
                            <span class="flex items-center gap-1.5"><i class="fa-solid fa-droplet text-sky-400"></i> Độ ẩm</span>
                            <span class="text-[10px] font-mono text-sky-300">${hrSlot.rh >= 90 ? 'Rất ẩm' : hrSlot.rh >= 70 ? 'Ẩm' : 'Khô ráo'}</span>
                        </div>
                        <div class="text-xl font-extrabold text-white mt-1 font-mono">${hrSlot.rh}%</div>
                        <div class="mini-bar-track"><div class="mini-bar-fill bg-gradient-to-r from-sky-500 to-cyan-300" style="width:${hrSlot.rh}%"></div></div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center justify-between">
                            <span class="flex items-center gap-1.5"><i class="fa-solid fa-water text-cyan-400"></i> Điểm sương</span>
                            <span class="text-[10px] font-mono text-slate-400">Δ ${(hrSlot.temp - hrSlot.dew).toFixed(1)}°</span>
                        </div>
                        <div class="text-xl font-extrabold text-white mt-1 font-mono">${hrSlot.dew}°C</div>
                        <div class="text-[10px] text-slate-400 mt-1">${(hrSlot.temp - hrSlot.dew) <= 1.5 ? 'Sát bão hòa ngưng tụ' : 'Chưa bão hòa tại đỉnh'}</div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center justify-between">
                            <span class="flex items-center gap-1.5"><i class="fa-solid fa-wind text-teal-300"></i> Gió đỉnh</span>
                            <span class="w-5 h-5 rounded-full bg-teal-500/15 border border-teal-400/35 flex items-center justify-center text-teal-300 text-[10px]" title="Góc gió ${hrSlot.windDirDeg}°">
                                <i class="fa-solid fa-location-arrow wind-compass-arrow" style="transform: rotate(${(hrSlot.windDirDeg + 135) % 360}deg)"></i>
                            </span>
                        </div>
                        <div class="text-xl font-extrabold text-white mt-1 font-mono">${hrSlot.wind} <span class="text-xs font-bold text-teal-300">km/h ${hrSlot.windDirText}</span></div>
                        <div class="mini-bar-track"><div class="mini-bar-fill bg-gradient-to-r from-emerald-400 to-amber-400" style="width:${Math.min(100, (hrSlot.wind / 50) * 100)}%"></div></div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center gap-1.5"><i class="fa-solid fa-hurricane text-slate-300"></i> Gió giật</div>
                        <div class="text-xl font-extrabold ${hrSlot.gust >= 45 ? 'text-amber-300' : 'text-white'} mt-1 font-mono">${hrSlot.gust} km/h</div>
                        <div class="mini-bar-track"><div class="mini-bar-fill bg-gradient-to-r from-slate-400 to-rose-400" style="width:${Math.min(100, (hrSlot.gust / 70) * 100)}%"></div></div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center justify-between">
                            <span class="flex items-center gap-1.5"><i class="fa-solid fa-cloud text-slate-300"></i> Mây tổng</span>
                            <span class="text-[9.5px] font-mono text-slate-400">L:${hrSlot.cLow} M:${hrSlot.cMid} H:${hrSlot.cHigh}</span>
                        </div>
                        <div class="text-xl font-extrabold text-white mt-1 font-mono">${hrSlot.cTot}%</div>
                        <div class="mini-bar-track"><div class="mini-bar-fill bg-gradient-to-r from-sky-400 to-indigo-400" style="width:${hrSlot.cTot}%"></div></div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center gap-1.5"><i class="fa-solid fa-eye text-amber-400"></i> Tầm nhìn</div>
                        <div class="text-xl font-extrabold text-white mt-1 font-mono">${hrSlot.visKm} km</div>
                        <div class="mini-bar-track"><div class="mini-bar-fill bg-gradient-to-r from-amber-400 to-emerald-400" style="width:${Math.min(100, (hrSlot.visKm / 24) * 100)}%"></div></div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center gap-1.5"><i class="fa-solid fa-cloud-rain text-sky-400"></i> Mưa</div>
                        <div class="text-xl font-extrabold text-white mt-1 font-mono">${hrSlot.rainMm}mm <span class="text-xs font-normal text-sky-300">(${hrSlot.rainProb}%)</span></div>
                        <div class="mini-bar-track"><div class="mini-bar-fill bg-gradient-to-r from-sky-400 to-blue-500" style="width:${hrSlot.rainProb}%"></div></div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center gap-1.5"><i class="fa-solid fa-smog text-emerald-400"></i> Chỉ số sương</div>
                        <div class="text-xl font-extrabold text-emerald-400 mt-1 font-mono">${hrSlot.fogRisk}%</div>
                        <div class="mini-bar-track"><div class="mini-bar-fill bg-gradient-to-r from-emerald-400 to-amber-400" style="width:${hrSlot.fogRisk}%"></div></div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center gap-1.5"><i class="fa-solid fa-sun text-amber-400"></i> UV Index</div>
                        <div class="text-xl font-extrabold ${uvColor} mt-1 font-mono">${hrSlot.uv} <span class="text-xs font-sans">(${uvLabel})</span></div>
                        <div class="mini-bar-track"><div class="mini-bar-fill bg-gradient-to-r from-emerald-400 via-amber-400 to-rose-500" style="width:${Math.min(100, (hrSlot.uv / 12) * 100)}%"></div></div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center gap-1.5"><i class="fa-solid fa-snowflake text-cyan-300"></i> ${hrSlot.isWindChill ? 'Cảm giác lạnh (Wind Chill)' : 'Nhiệt độ cảm nhận'}</div>
                        <div class="text-xl font-extrabold ${hrSlot.windChill <= 0 ? 'text-cyan-300' : 'text-white'} mt-1 font-mono">${hrSlot.windChill}°C</div>
                        <div class="text-[10px] text-slate-400 mt-0.5">Khi gió giật: ${hrSlot.windChillGust}°C</div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center gap-1.5"><i class="fa-solid fa-icicles text-sky-300"></i> Độ cao đóng băng (0°C)</div>
                        <div class="text-xl font-extrabold text-sky-300 mt-1 font-mono">${hrSlot.freezingLevelASL}m</div>
                        <div class="text-[10px] ${hrSlot.freezingLevelASL <= currentSpot.elevation ? 'text-rose-300 font-bold' : 'text-slate-400'} mt-0.5">${hrSlot.freezingLevelASL <= currentSpot.elevation ? '⚠️ Đỉnh nằm trên mực 0°C' : `Cao hơn đỉnh ${hrSlot.freezingLevelASL - currentSpot.elevation}m`}</div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center gap-1.5"><i class="fa-solid fa-bolt text-amber-400"></i> Dông & Sét (CAPE)</div>
                        <div class="text-xl font-extrabold ${hrSlot.thunderRisk.textColor} mt-1 font-mono">${hrSlot.cape} J/kg</div>
                        <div class="text-[10px] text-slate-400 mt-0.5">${hrSlot.thunderRisk.label}</div>
                    </div>
                    <div class="sr-metric-tile">
                        <div class="text-xs text-slate-400 flex items-center gap-1.5"><i class="fa-solid fa-cloud-showers-water text-blue-400"></i> Mưa tích lũy 24/48h</div>
                        <div class="text-xl font-extrabold text-white mt-1 font-mono">${hrSlot.rainNext24} / ${hrSlot.rainNext48}mm</div>
                        <div class="text-[10px] text-slate-400 mt-0.5">Tính từ ${hrSlot.timeStr} tới</div>
                    </div>
                </div>

            `;
        } else if (activeModalTab === 'cloud') {
            const cm = hrSlot.cloudMetrics || calculateUnifiedCloudSeaMetrics({
                peakElev: currentSpot.elevation,
                gridElev: currentSpot.modelGridElevation || currentSpot.elevation,
                valleyElev: currentSpot.valleyElevation,
                vTemp: hrSlot.vTemp ?? m.vTemp,
                vDew: hrSlot.vDew ?? m.vDew,
                vCLow: hrSlot.vCLow ?? m.vCLow,
                peakTemp: hrSlot.temp,
                peakDew: hrSlot.dew,
                peakRH: hrSlot.rh,
                cLow: hrSlot.cLow,
                cMid: hrSlot.cMid,
                cHigh: hrSlot.cHigh,
                wind: hrSlot.wind,
                windDirDeg: hrSlot.windDirDeg,
                windAspect: currentSpot.windAspect,
                topoType: currentSpot.topoType,
                visKm: hrSlot.visKm,
                rainMm: hrSlot.rainMm,
                wmoCode: hrSlot.rawWmoCode ?? hrSlot.wmoCode,
                solarHour: hrSlot.hr,
                t850: hrSlot.t850,
                t925: hrSlot.t925,
                gh850: 1510
            });
            const bd = cm.breakdown;
            const slotVTemp = hrSlot.vTemp ?? m.vTemp;
            const slotVDew = hrSlot.vDew ?? m.vDew;

            const gridBiasNote = cm.gridBiasCorrected
                ? ` <span class="text-cyan-300">(Đã hiệu chỉnh loại bỏ nhiễu sương mù ô lưới mô hình ${cm.gridElev}m — đỉnh thực ${currentSpot.elevation}m nằm hoàn toàn trên lớp mây)</span>.`
                : '';
            const heightSummaryHtml = cm.isPeakFoggedIn
                ? `Đỉnh đứng cao <strong>${currentSpot.elevation}m</strong> đang nằm trong mây mù dày đặc (tầm nhìn <strong>${hrSlot.visKm}km</strong>), che khuất tầm nhìn biển mây.`
                : cm.upperCloudBase != null
                    ? `Đỉnh đứng cao <strong>${currentSpot.elevation}m</strong>, đáy thung lũng lân cận cao <strong>${currentSpot.valleyElevation}m</strong>. Không khí thung lũng khô nên mực ngưng kết (LCL) bị đẩy lên <strong>${cm.upperCloudBase}m</strong> (cao hơn đỉnh <strong>+${Math.max(0, cm.upperCloudBase - currentSpot.elevation)}m</strong>) — mây nằm phía trên đầu chứ không tạo biển mây dưới chân.${gridBiasNote}`
                    : hrSlot.vCLow < 15
                        ? `Đỉnh đứng cao <strong>${currentSpot.elevation}m</strong>, đáy thung lũng lân cận cao <strong>${currentSpot.valleyElevation}m</strong>. Đáy mây lý thuyết theo điểm sương ở ~<strong>${cm.cloudBaseASL}m</strong>, nhưng độ phủ mây tầng thấp lúc <strong>${hrSlot.timeStr}</strong> chỉ <strong>${hrSlot.vCLow}%</strong> nên chưa hình thành biển mây dưới thung lũng.${gridBiasNote}`
                        : `Đỉnh đứng cao <strong>${currentSpot.elevation}m</strong>, đáy thung lũng lân cận cao <strong>${currentSpot.valleyElevation}m</strong>. ${cm.cloudTopASL != null
                            ? `Lớp mây bão hòa từ <strong>${cm.cloudBaseASL}m</strong> đến <strong>${cm.cloudTopASL}m</strong> (dày ${cm.cloudThickness}m), đỉnh mây ${cm.clearance >= 0 ? `nằm dưới đỉnh núi <strong>${cm.clearance}m</strong>` : `vượt đỉnh núi <strong>${-cm.clearance}m</strong>`}. Độ tin cậy dữ liệu: <strong>${cm.confidence}</strong>.${gridBiasNote}`
                            : `Đáy mây ngưng kết tại cao độ <strong>${cm.cloudBaseASL}m</strong> (${cm.peakToBaseDiff < 0 ? `thấp hơn đỉnh ${Math.abs(cm.peakToBaseDiff)}m` : `cao hơn đỉnh +${cm.peakToBaseDiff}m`}).${gridBiasNote}`}`;

            const inversionExplainHtml = cm.hasTrueInversion
                ? `Lớp không khí ấm phía trên (<strong>+${cm.maxInvDelta}°C</strong>) hoạt động như nắp đậy giữ biển mây nén chặt dưới thung lũng, khó bị bốc hơi tan sớm.`
                : cm.hasDrySubsidenceCap
                    ? `Không khí khô trên cao sụt giáng tạo ranh giới ẩm sắc nét (<strong>${cm.inversionStrength}</strong>), ép mặt biển mây phẳng lì dù nhiệt độ chưa đảo chiều dương.`
                    : cm.isIsothermalCap
                        ? `Khí quyển ổn định đẳng nhiệt (giảm <strong>${cm.actualLapseRate}°C/km</strong>) giúp hạn chế đối lưu bốc mây, tuy nhiên chưa hình thành nắp nghịch nhiệt đảo chiều thực sự.`
                        : `Không có nghịch nhiệt (nhiệt độ giảm đều <strong>${cm.actualLapseRate}°C/km</strong> theo độ cao), mây thung lũng dễ đối lưu bốc lên cao và tan nhanh khi nắng lên.`;

            const jumpPeakBtnHtml = (selectedHourInDay !== m.peakWindowHour && m.peakSlotScore > cm.cloudSeaScore)
                ? `<button onclick="selectHourlyPoint(${m.peakWindowHour})" class="w-full py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-[11px] font-bold transition">⚡ Chuyển nhanh tới giờ cao điểm trong ngày (${String(m.peakWindowHour).padStart(2, '0')}:00 • ${m.peakSlotScore}%)</button>`
                : '';

            body.innerHTML = `
                ${farHorizonNotice}
                ${buildCelestialTimelineSVG(m)}

                <div class="p-4 rounded-3xl bg-emerald-950/35 border border-emerald-500/30 space-y-2.5">
                    <div class="flex items-center justify-between">
                        <span class="text-xs font-extrabold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                            <i class="fa-solid fa-mountain"></i> SĂN MÂY 3D (${hrSlot.timeStr})
                        </span>
                        <span class="text-2xl font-black text-emerald-400">${cm.cloudSeaScore}%</span>
                    </div>
                    <div class="text-sm font-bold text-white">${m.dateStr} • ${cm.cloudType === 'Biển mây' ? 'Có biển mây dưới chân' : cm.cloudType}</div>
                    <div class="text-xs font-semibold text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-3 py-1.5">
                        ⏰ ${m.bestCloudWindowLabel}
                    </div>
                    ${cm.burnOffEstimate ? `<div class="text-xs font-medium text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-1.5">🌤️ Cơ chế: <strong>${cm.regimeLabel || cm.cloudType}</strong> • ${cm.burnOffEstimate}</div>` : ''}
                    ${jumpPeakBtnHtml}
                    <p class="text-xs text-slate-300 leading-relaxed">
                        ${heightSummaryHtml}
                    </p>
                </div>

                ${buildVerticalCloudProfileSVG(m, hrSlot, cm)}

                <!-- Phân rã nguồn điểm minh bạch (tổng 5 mục khớp chính xác 100% điểm số) -->
                <div class="sr-card rounded-2xl p-4 space-y-2.5">
                    <div class="flex items-center justify-between">
                        <span class="text-xs font-bold text-slate-400 uppercase tracking-wider">PHÂN TÍCH NGUỒN ĐIỂM SĂN MÂY (${hrSlot.timeStr})</span>
                        <span class="text-[11px] font-mono font-bold text-emerald-400">Tổng = ${cm.cloudSeaScore}%</span>
                    </div>
                    <div class="space-y-2 text-xs">
                        <div class="flex justify-between items-center">
                            <span class="text-slate-300">Lớp mây bão hòa (độ phủ mây thấp ${hrSlot.vCLow}%)</span>
                            <span class="font-mono font-bold text-emerald-400">+${bd.ptsValleyCloud}</span>
                        </div>
                        <div class="flex justify-between items-center">
                            <span class="text-slate-300">Khoảng cách an toàn đỉnh – mây${cm.orographicUpliftM > 0 ? ` (đệm gió ${cm.orographicUpliftM}m)` : ''}</span>
                            <span class="font-mono font-bold ${bd.ptsHeightMargin > 0 ? 'text-emerald-400' : 'text-slate-400'}">+${bd.ptsHeightMargin}</span>
                        </div>
                        <div class="flex justify-between items-center">
                            <span class="text-slate-300">Nắp nghịch nhiệt / nắp khô (${cm.inversionStrength})</span>
                            <span class="font-mono font-bold ${bd.ptsInversionCap > 0 ? 'text-amber-300' : 'text-slate-400'}">+${bd.ptsInversionCap}</span>
                        </div>
                        <div class="flex justify-between items-center">
                            <span class="text-slate-300">Độ êm gió giữ mây (${hrSlot.wind} km/h ${hrSlot.windDirText})</span>
                            <span class="font-mono font-bold ${bd.ptsWindHold > 0 ? 'text-emerald-400' : 'text-slate-400'}">+${bd.ptsWindHold}</span>
                        </div>
                        <div class="flex justify-between items-center">
                            <span class="text-slate-300">Bầu trời trên đỉnh, độ ẩm & hồi ẩm sau mưa${cm.postRainBoost > 0 ? ` (+${cm.postRainBoost})` : ''}</span>
                            <span class="font-mono font-bold ${bd.ptsClarity > 0 ? 'text-emerald-400' : 'text-slate-400'}">+${bd.ptsClarity}</span>
                        </div>
                    </div>
                </div>

                <!-- Chỉ số Nghịch nhiệt Khí quyển (850hPa / 925hPa) -->
                <div class="sr-card rounded-2xl p-4 space-y-2 border-l-4 ${cm.hasTrueInversion ? 'border-amber-400' : cm.isIsothermalCap ? 'border-cyan-400' : 'border-slate-600'}">
                    <div class="flex items-center justify-between">
                        <span class="text-xs font-extrabold text-amber-300 uppercase tracking-wider">🌡️ LỚP NGHỊCH NHIỆT (INVERSION CAP)</span>
                        <span class="text-xs font-mono font-bold text-white">${cm.inversionStrength}</span>
                    </div>
                    <p class="text-xs text-slate-300 leading-relaxed">
                        Nhiệt độ mực cao 850hPa (~1500m): <strong>${hrSlot.t850 ?? '--'}°C</strong> • Mực 925hPa (~750m): <strong>${hrSlot.t925 ?? '--'}°C</strong> • Thung lũng: <strong>${slotVTemp}°C</strong>.
                        ${inversionExplainHtml}
                    </p>
                </div>

                <!-- Đối chiếu tham số ECMWF IFS -->
                <div class="sr-card rounded-2xl p-4 space-y-3">
                    <div class="text-xs font-bold text-slate-400 uppercase tracking-wider">DỮ LIỆU LÕI ECMWF IFS (${hrSlot.timeStr})</div>
                    <div class="grid grid-cols-3 gap-2 text-center text-xs">
                        <div class="bg-[#0e1217] p-2.5 rounded-xl border border-emerald-500/40">
                            <div class="text-[10px] text-emerald-400 font-bold">MÂY TẦNG THẤP</div>
                            <div class="text-base font-extrabold text-white mt-1">${hrSlot.cLow}%</div>
                            <div class="text-[10px] text-slate-400">Lũng: ${hrSlot.vCLow}%</div>
                        </div>
                        <div class="bg-[#0e1217] p-2.5 rounded-xl border border-cyan-500/30">
                            <div class="text-[10px] text-cyan-400 font-bold">ĐIỂM SƯƠNG LŨNG</div>
                            <div class="text-base font-extrabold text-white mt-1">${Number(slotVDew).toFixed(1)}°C</div>
                            <div class="text-[10px] text-slate-400">Nhiệt: ${Number(slotVTemp).toFixed(1)}°C</div>
                        </div>
                        <div class="bg-[#0e1217] p-2.5 rounded-xl border border-amber-500/30">
                            <div class="text-[10px] text-amber-400 font-bold">GIÓ ĐỈNH NÚI</div>
                            <div class="text-base font-extrabold text-white mt-1">${hrSlot.wind} km/h</div>
                            <div class="text-[10px] text-slate-400">Hướng ${hrSlot.windDirText}</div>
                        </div>
                    </div>
                </div>
            `;
        } else if (activeModalTab === 'trek') {
            const frost = m.frostRisk;
            const dl = m.daylightInfo;
            const hrThunder = hrSlot.thunderRisk;
            const frzDiffHr = hrSlot.freezingLevelASL - currentSpot.elevation;

            const safety = evaluateDailyTrekSafety(m);
            const { safetyBadge, safetyBg, trailStateLabel, summaryHtml } = safety;

            const sigFrostHtml = frost.sigProfile ? `
                <div class="mt-2.5 p-2.5 rounded-xl bg-cyan-950/50 border border-cyan-400/35 text-[11px] text-cyan-100 leading-relaxed">
                    <div class="font-bold text-cyan-300 mb-0.5">🏔️ Đặc thù băng giá ${frost.sigProfile.title}:</div>
                    ${frost.sigProfile.note}
                </div>
            ` : '';

            body.innerHTML = `
                ${farHorizonNotice}
                ${buildCelestialTimelineSVG(m)}

                <!-- 1. TỔNG HỢP AN TOÀN TREKKING -->
                <div class="p-4 rounded-3xl border ${safetyBg} space-y-2">
                    <div class="flex items-center justify-between gap-2">
                        <span class="text-xs font-extrabold uppercase tracking-wider">🥾 ĐÁNH GIÁ AN TOÀN TREKKING</span>
                        <span class="text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full bg-black/35">${currentSpot.elevation}m ASL</span>
                    </div>
                    <div class="text-sm font-black">${safetyBadge}</div>
                    <p class="text-xs leading-relaxed opacity-95">
                        ${summaryHtml}
                    </p>
                </div>

                <!-- 2. CẢM GIÁC LẠNH (WIND CHILL), CẢNH BÁO <= 0°C & BĂNG GIÁ -->
                <div class="sr-card rounded-2xl p-4 space-y-3 border-l-4 ${frost.level === 'ICE_FREEZE' ? 'border-cyan-400' : frost.level === 'FROST_WATCH' ? 'border-sky-400' : 'border-emerald-500'}">
                    <div class="flex items-center justify-between">
                        <span class="text-xs font-extrabold text-cyan-300 uppercase tracking-wider">❄️ CẢM GIÁC LẠNH & BĂNG GIÁ (${hrSlot.timeStr})</span>
                        <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${frost.badgeClass}">${frost.shortBadge || 'Bình thường'}</span>
                    </div>

                    <div class="grid grid-cols-3 gap-2 text-center">
                        <div class="bg-[#0e1217] p-2.5 rounded-xl border border-white/5">
                            <div class="text-[10px] text-slate-400 font-bold">CẢM GIÁC LẠNH</div>
                            <div class="text-base font-black ${hrSlot.windChill <= 0 ? 'text-cyan-300' : 'text-white'} mt-1 font-mono">${hrSlot.windChill}°C</div>
                            <div class="text-[10px] text-slate-400">Thấp nhất: ${m.windChillMin}°C</div>
                        </div>
                        <div class="bg-[#0e1217] p-2.5 rounded-xl border border-white/5">
                            <div class="text-[10px] text-slate-400 font-bold">NHIỆT ĐỘ ĐỈNH</div>
                            <div class="text-base font-black ${hrSlot.temp <= 0 ? 'text-cyan-300' : 'text-amber-300'} mt-1 font-mono">${hrSlot.temp}°C</div>
                            <div class="text-[10px] text-slate-400">Min/Max: ${m.tempMin}°/${m.tempMax}°</div>
                        </div>
                        <div class="bg-[#0e1217] p-2.5 rounded-xl border border-white/5">
                            <div class="text-[10px] text-slate-400 font-bold">MỰC ĐÓNG BĂNG</div>
                            <div class="text-base font-black text-sky-300 mt-1 font-mono">${hrSlot.freezingLevelASL}m</div>
                            <div class="text-[10px] ${frzDiffHr <= 0 ? 'text-rose-300 font-bold' : 'text-slate-400'}">${frzDiffHr <= 0 ? `Dưới đỉnh ${-frzDiffHr}m` : `Trên đỉnh +${frzDiffHr}m`}</div>
                        </div>
                    </div>

                    <div class="text-xs text-slate-200 leading-relaxed">
                        <strong>${frost.headline}:</strong> ${frost.detail}
                        <span class="block text-[11px] text-slate-400 mt-1">Gió lúc ${hrSlot.timeStr}: <strong>${hrSlot.wind} km/h</strong> (giật <strong>${hrSlot.gust} km/h</strong> ➔ cảm giác lạnh tức thời <strong>${hrSlot.windChillGust}°C</strong>).</span>
                    </div>
                    ${sigFrostHtml}
                </div>

                <!-- 3. NGUY CƠ DÔNG SÉT (CAPE) & LƯỢNG MƯA TÍCH LŨY 24/48 GIỜ -->
                <div class="sr-card rounded-2xl p-4 space-y-3 border-l-4 ${m.capeMax >= 500 ? 'border-amber-400' : 'border-blue-400'}">
                    <div class="flex items-center justify-between">
                        <span class="text-xs font-extrabold text-amber-300 uppercase tracking-wider">⚡ DÔNG SÉT (CAPE) & MƯA 24/48H</span>
                        <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${hrThunder.badgeClass}">${hrThunder.shortLabel}</span>
                    </div>

                    <div class="grid grid-cols-3 gap-2 text-center">
                        <div class="bg-[#0e1217] p-2.5 rounded-xl border border-white/5">
                            <div class="text-[10px] text-amber-400 font-bold">CAPE (${hrSlot.timeStr})</div>
                            <div class="text-base font-black ${hrThunder.textColor} mt-1 font-mono">${hrSlot.cape} <span class="text-[10px]">J/kg</span></div>
                            <div class="text-[10px] text-slate-400">Đỉnh: ${m.capeMax} (${String(m.thunderPeakHour).padStart(2,'0')}h)</div>
                        </div>
                        <div class="bg-[#0e1217] p-2.5 rounded-xl border border-white/5">
                            <div class="text-[10px] text-sky-400 font-bold">MƯA TÍCH LŨY 24H</div>
                            <div class="text-base font-black text-white mt-1 font-mono">${m.rain24h} mm</div>
                            <div class="text-[10px] text-slate-400">Từ ${hrSlot.timeStr}: ${hrSlot.rainNext24}mm</div>
                        </div>
                        <div class="bg-[#0e1217] p-2.5 rounded-xl border border-white/5">
                            <div class="text-[10px] text-blue-400 font-bold">MƯA TÍCH LŨY 48H</div>
                            <div class="text-base font-black text-white mt-1 font-mono">${m.rain48h} mm${m.isRain48Partial ? ' <span class="text-[10px] font-normal text-slate-400">(24h cuối)</span>' : ''}</div>
                            <div class="text-[10px] text-slate-400">Từ ${hrSlot.timeStr}: ${hrSlot.rainNext48}mm</div>
                        </div>
                    </div>

                    <div class="text-xs text-slate-300 leading-relaxed space-y-1">
                        <div>• <strong>Nguy cơ dông sét:</strong> ${hrThunder.advice}</div>
                        <div>• <strong>Tình trạng đường mòn:</strong> <span class="font-bold ${trailStateLabel.color}">${trailStateLabel.text}</span>${m.prev24hRain > 0 ? ` (24h trước đó đã mưa <strong>${m.prev24hRain}mm</strong>)` : ''}.</div>
                    </div>
                </div>

                <!-- 4. SỐ GIỜ ÁNH SÁNG BAN NGÀY & GIỜ CUỐI NÊN XUỐNG NÚI -->
                <div class="sr-card rounded-2xl p-4 space-y-3 border-l-4 border-emerald-400">
                    <div class="flex items-center justify-between">
                        <span class="text-xs font-extrabold text-emerald-400 uppercase tracking-wider">☀️ ÁNH SÁNG BAN NGÀY & GIỜ XUỐNG NÚI</span>
                        <span class="text-xs font-mono font-bold text-amber-300">${dl.daylightShort} sáng</span>
                    </div>

                    <div class="grid grid-cols-2 gap-2.5">
                        <div class="bg-[#0e1217] p-3 rounded-xl border border-white/5">
                            <div class="text-[10px] text-slate-400 uppercase font-bold">Tổng giờ ánh sáng ban ngày</div>
                            <div class="text-lg font-black text-amber-300 mt-0.5 font-mono">${dl.daylightLong}</div>
                            <div class="text-[10px] text-slate-400 mt-1 font-mono">🌅 ${dl.srStr} ➔ 🌇 ${dl.ssStr} (Chạng vạng ${dl.civilDuskStr})</div>
                        </div>
                        <div class="bg-emerald-950/35 p-3 rounded-xl border border-emerald-500/35">
                            <div class="text-[10px] text-emerald-300 uppercase font-bold">Giờ cuối nên rời đỉnh xuống núi</div>
                            <div class="text-xl font-black text-emerald-400 mt-0.5 font-mono">≤ ${dl.safeDescentStr}</div>
                            <div class="text-[10px] text-slate-300 mt-1">Tối tán rừng lúc ~${dl.forestDarkStr}</div>
                        </div>
                    </div>

                    <div class="text-xs text-slate-300 leading-relaxed space-y-1">
                        <div>• <strong>Khuyến nghị quay đầu (Turnaround Time):</strong> ${dl.adjustmentNote}</div>
                        <div>• <strong>Cơ sở tính toán:</strong> ${dl.descentTierLabel}${dl.terrainLossMins > 0 ? ` • Núi cao hướng Tây (${currentSpot.ssBlockingRidgeElev}m, góc ${currentSpot.ssHorizonAngle}°) che nắng sớm ~${dl.terrainLossMins} phút.` : '.'}</div>
                    </div>
                </div>
            `;
        } else if (activeModalTab === 'sun') {
            const srRidgeNote = (currentSpot.srHorizonAngle || 0) > 2.5
                ? `<span class="text-amber-300">⛰️ Có dãy núi cao ${currentSpot.srBlockingRidgeElev}m chắn góc ${currentSpot.srHorizonAngle}° hướng Đông (Mặt Trời ló rạng muộn hơn ~${Math.round(currentSpot.srHorizonAngle * 4)} phút).</span>`
                : `<span class="text-emerald-400">✅ Chân trời địa hình hướng Đông thoáng (góc chắn ${currentSpot.srHorizonAngle || 0}°).</span>`;

            const ssRidgeNote = (currentSpot.ssHorizonAngle || 0) > 2.5
                ? `<span class="text-amber-300">⛰️ Có dãy núi cao ${currentSpot.ssBlockingRidgeElev}m chắn góc ${currentSpot.ssHorizonAngle}° hướng Tây (Mặt Trời khuất núi sớm hơn ~${Math.round(currentSpot.ssHorizonAngle * 4)} phút).</span>`
                : `<span class="text-emerald-400">✅ Chân trời địa hình hướng Tây thoáng (góc chắn ${currentSpot.ssHorizonAngle || 0}°).</span>`;

            const srFogNote = m.srIsFoggedIn
                ? `<span class="text-rose-300 block mt-1">🌫️ Đỉnh đang chìm trong sương mù/mây đặc lúc bình minh (tầm nhìn ~${m.srVisKm ?? m.visKm}km).</span>`
                : '';
            const ssFogNote = m.ssIsFoggedIn
                ? `<span class="text-rose-300 block mt-1">🌫️ Đỉnh đang chìm trong sương mù/mây đặc lúc hoàng hôn (tầm nhìn ~${m.ssVisKm ?? m.visKm}km).</span>`
                : '';

            body.innerHTML = `
                <div class="sr-card rounded-2xl p-4 space-y-2.5">
                    <div class="flex justify-between items-center">
                        <div>
                            <div class="text-xs font-bold text-amber-400 uppercase">🌅 RÁNG BÌNH MINH (${m.srTime})</div>
                            <div class="text-xs text-slate-400 mt-0.5">Cửa sổ ráng 80–160km + Quét 10-mốc DEM</div>
                        </div>
                        <div class="text-2xl font-black text-amber-400">${m.sunriseScore}%</div>
                    </div>
                    <p class="text-xs text-slate-300 leading-relaxed">Mây cản chân trời quang học (80–160km): <strong>${m.eastBlock}%</strong> • Mây cao/trung đón nắng: <strong>${m.srCHigh ?? m.cHigh}% / ${m.srCMid ?? m.cMid}%</strong>.<br>${srRidgeNote}${srFogNote}</p>
                </div>

                <div class="sr-card rounded-2xl p-4 space-y-2.5">
                    <div class="flex justify-between items-center">
                        <div>
                            <div class="text-xs font-bold text-rose-400 uppercase">🌇 RÁNG HOÀNG HÔN (${m.ssTime})</div>
                            <div class="text-xs text-slate-400 mt-0.5">Cửa sổ ráng 80–160km + Quét 10-mốc DEM</div>
                        </div>
                        <div class="text-2xl font-black text-rose-400">${m.sunsetScore}%</div>
                    </div>
                    <p class="text-xs text-slate-300 leading-relaxed">Mây cản chân trời quang học (80–160km): <strong>${m.westBlock}%</strong> • Mây cao/trung đón nắng: <strong>${m.ssCHigh ?? m.cHigh}% / ${m.ssCMid ?? m.cMid}%</strong>.<br>${ssRidgeNote}${ssFogNote}</p>
                </div>
            `;
        } else {
            const selDateObj = new Date(`${m.dateStr}T${String(selectedHourInDay).padStart(2, '0')}:00:00+07:00`);
            const gcNow = getGalacticCenterAltAz(selDateObj, currentSpot.lat, currentSpot.lon);
            const nextHourly = weatherDaysCache[selectedDayIndex + 1]?.hourly24 || null;
            const mwWindow = getBestMilkyWayWindow(m.dateStr, currentSpot.lat, currentSpot.lon, m, nextHourly, currentSpot.bortle);
            const shortDateStr = m.dateStr.split('-').reverse().slice(0, 2).join('/');
            const nextDayObj = weatherDaysCache[selectedDayIndex + 1];
            const nextDayJumpBtn = (m.bestAstroIsNextDay && nextDayObj)
                ? `<button onclick="selectedDayIndex=${selectedDayIndex + 1}; selectedHourInDay=${m.bestAstroHour}; updateModalHeaderTitle(); renderModalContent();" class="mt-1.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-500/20 hover:bg-purple-500/30 border border-purple-400/40 text-[10.5px] font-semibold text-purple-200 transition">Xem rạng sáng ${nextDayObj.dateStr.split('-').reverse().slice(0, 2).join('/')} (${m.bestAstroHourLabel}) →</button>`
                : '';

            body.innerHTML = `
                ${farHorizonNotice}
                ${buildCelestialTimelineSVG(m)}
                <div class="sr-card rounded-2xl p-4 space-y-3">
                    <div class="grid grid-cols-2 gap-2.5">
                        <div class="bg-[#0e1217] border border-purple-500/25 rounded-xl p-3">
                            <div class="text-[10px] font-bold text-purple-300 uppercase">🌌 ĐỘ QUANG TRỜI ĐÊM</div>
                            <div class="text-2xl font-black text-purple-400 mt-0.5">${m.astroScore}%</div>
                            <div class="text-[10.5px] text-slate-300 mt-0.5">Đẹp nhất: <strong class="text-white">${m.bestAstroHourLabel || '23:00'}${m.bestAstroIsNextDay ? ' (rạng sáng hôm sau)' : ''}</strong></div>
                            <div class="text-[10px] text-emerald-300/90 mt-0.5">${m.astroRatingLabel || ''}</div>
                            ${nextDayJumpBtn}
                        </div>

                        <div class="bg-[#0e1217] border border-indigo-500/25 rounded-xl p-3">
                            <div class="text-[10px] font-bold text-indigo-300 uppercase">✨ SĂN LÕI NGÂN HÀ</div>
                            <div class="text-2xl font-black ${mwWindow.visible ? 'text-indigo-300' : 'text-slate-500'} mt-0.5">${mwWindow.visible ? `${mwWindow.mwPhotoScore}%` : 'Khuất'}</div>
                            <div class="text-[10.5px] text-slate-300 mt-0.5">Bortle vùng: <strong class="text-white">${currentSpot.bortle}</strong></div>
                            <div class="text-[10px] ${mwWindow.visible ? 'text-indigo-200/90' : 'text-slate-400'} mt-0.5">${mwWindow.mwRatingLabel || ''}</div>
                        </div>
                    </div>

                    <div class="bg-purple-950/35 border border-purple-500/30 rounded-xl p-3 text-xs text-purple-200 leading-relaxed">
                        🔭 <strong>Tọa độ Tâm Ngân Hà (Sagittarius A*) lúc ${hrSlot.timeStr} (${shortDateStr}):</strong><br>
                        Độ cao (Alt): <strong class="text-white">${gcNow.altDeg}°</strong> (${gcNow.altDeg > 0 ? 'Trên đường chân trời' : 'Dưới chân trời'}) • Phương vị (Az): <strong class="text-white">${gcNow.azCompass} (${gcNow.azDeg}°)</strong>
                    </div>

                    <div class="bg-[#0e1217] border border-white/10 rounded-xl p-3 text-xs text-slate-300 leading-relaxed">
                        ✨ ${mwWindow.summary}
                    </div>

                    <div class="grid grid-cols-2 gap-2 text-xs">
                        <div class="bg-[#0e1217] p-2.5 rounded-xl">
                            <span class="text-slate-400 block text-[10px]">Độ sáng Mặt Trăng</span>
                            <span class="font-bold text-amber-300">${m.moonPct}% (${m.moonStatusNote || ("Lặn lúc " + m.moonSetStr)})</span>
                        </div>
                        <div class="bg-[#0e1217] p-2.5 rounded-xl">
                            <span class="text-slate-400 block text-[10px]">Độ che phủ mây đêm</span>
                            <span class="font-bold text-cyan-300">${m.nightCloud}%</span>
                        </div>
                    </div>
                </div>
            `;
        }
    }

