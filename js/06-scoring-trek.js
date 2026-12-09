    // =========================================================================
    // 5. ENGINE TÍNH ĐIỂM CHUẨN HÓA ĐỊA HÌNH VIỆT NAM + QUÉT KHUNG GIỜ VÀNG 24H
    // =========================================================================
    function dewPointFromTempRH(tempC, rhPct) {
        const rh = Math.max(5, Math.min(100, rhPct));
        const a = 17.625, b = 243.04;
        const gamma = Math.log(rh / 100) + (a * tempC) / (b + tempC);
        const td = (b * gamma) / (a - gamma);
        return Math.min(tempC, td);
    }

    function applyLapseRateCorrection(rawTemp, rawDew, modelGridElev, realPeakElev, profileHourly = null, idx = null) {
        const elevDiff = realPeakElev - modelGridElev;
        if (Math.abs(elevDiff) < 30) {
            return { adjTemp: rawTemp, adjDew: rawDew, lapseShift: 0, source: 'exact' };
        }

        // Tính độ lệch nhiệt độ (anomaly) giữa mực realPeakElev và modelGridElev ngay trong profile khí quyển tự do
        // Sau đó cộng ΔT_free-air vào temperature_2m bề mặt để vừa giữ nghịch nhiệt vừa bảo toàn biên độ ngày-đêm trên đỉnh núi
        if (profileHourly && idx !== null && idx !== undefined) {
            const pts = [];
            PLEVELS.forEach(p => {
                const gh = profileHourly[`geopotential_height_${p}hPa`]?.[idx];
                const t = profileHourly[`temperature_${p}hPa`]?.[idx];
                const rh = profileHourly[`relative_humidity_${p}hPa`]?.[idx];
                if (gh != null && t != null) {
                    pts.push({ h: gh, t, rh: rh != null ? rh : null });
                }
            });

            if (pts.length >= 2) {
                pts.sort((a, b) => a.h - b.h);
                const minH = pts[0].h;
                const maxH = pts[pts.length - 1].h;

                const interpFreeAir = (targetH) => {
                    if (targetH <= minH) {
                        const p0 = pts[0], p1 = pts[1];
                        const lapse = Math.max(-0.0085, Math.min(0.004, (p1.t - p0.t) / Math.max(50, p1.h - p0.h)));
                        return { t: p0.t + lapse * (targetH - p0.h), rh: p0.rh };
                    }
                    if (targetH >= maxH) {
                        const pA = pts[pts.length - 2], pB = pts[pts.length - 1];
                        const lapse = Math.max(-0.0085, Math.min(0.004, (pB.t - pA.t) / Math.max(50, pB.h - pA.h)));
                        return { t: pB.t + lapse * (targetH - pB.h), rh: pB.rh };
                    }
                    for (let k = 0; k < pts.length - 1; k++) {
                        if (targetH >= pts[k].h && targetH <= pts[k + 1].h) {
                            const frac = (targetH - pts[k].h) / Math.max(1, pts[k + 1].h - pts[k].h);
                            const tVal = pts[k].t + frac * (pts[k + 1].t - pts[k].t);
                            const rhVal = (pts[k].rh != null && pts[k + 1].rh != null)
                                ? pts[k].rh + frac * (pts[k + 1].rh - pts[k].rh)
                                : (pts[k].rh ?? pts[k + 1].rh ?? null);
                            return { t: tVal, rh: rhVal };
                        }
                    }
                    return null;
                };

                if (realPeakElev >= minH - 350 && realPeakElev <= maxH + 450 && modelGridElev >= minH - 350 && modelGridElev <= maxH + 450) {
                    const freePeak = interpFreeAir(realPeakElev);
                    const freeGrid = interpFreeAir(modelGridElev);
                    if (freePeak && freeGrid && !isNaN(freePeak.t) && !isNaN(freeGrid.t)) {
                        const deltaTFree = freePeak.t - freeGrid.t;
                        const adjTemp = parseFloat((rawTemp + deltaTFree).toFixed(1));
                        const rawRH = relHumFromDew(rawTemp, Math.min(rawDew, rawTemp));
                        const deltaRHFree = (freePeak.rh != null && freeGrid.rh != null)
                            ? Math.max(-25, Math.min(25, freePeak.rh - freeGrid.rh))
                            : 0;
                        const adjRH = Math.max(10, Math.min(100, rawRH + deltaRHFree));
                        const adjDew = parseFloat(dewPointFromTempRH(adjTemp, adjRH).toFixed(1));
                        return {
                            adjTemp,
                            adjDew,
                            lapseShift: parseFloat(deltaTFree.toFixed(1)),
                            source: 'free-air-anomaly'
                        };
                    }
                }
            }
        }

        // Fallback theo chuẩn khí quyển tiêu chuẩn khi không có dữ liệu mực áp suất
        const tempShift = -(elevDiff / 100) * 0.65;
        const dewShift = -(elevDiff / 100) * 0.15;
        const adjTemp = parseFloat((rawTemp + tempShift).toFixed(1));
        const adjDew = parseFloat(Math.min(adjTemp, rawDew + dewShift).toFixed(1));
        return { adjTemp, adjDew, lapseShift: parseFloat(tempShift.toFixed(1)), source: 'standard' };
    }

    function decodeWMOCode(code, isNight = false) {
        const c = Number(code || 0);
        if (c === 0) return isNight
            ? { icon: "🌙", label: "Trời quang sao (Đêm)" }
            : { icon: "☀️", label: "Trời quang mây tạnh" };
        if (c === 1) return isNight
            ? { icon: "🌙", label: "Ít mây, quang sao" }
            : { icon: "🌤️", label: "Ít mây, nắng đẹp" };
        if (c === 2) return isNight
            ? { icon: "☁️", label: "Mây rải rác (Đêm)" }
            : { icon: "⛅", label: "Mây rải rác" };
        if (c === 3) return { icon: "☁️", label: "Trời nhiều mây, âm u" };
        if (c === 45 || c === 48) return { icon: "🌫️", label: "Sương mù dày / Sương muối" };
        if (c >= 51 && c <= 57) return { icon: "🌦️", label: "Mưa phùn / Mưa bụi núi cao" };
        if (c >= 61 && c <= 65) return { icon: "🌧️", label: "Mưa rào nhẹ đến vừa" };
        if (c >= 66 && c <= 77) return { icon: "❄️", label: "Mưa băng giá / Băng tuyết" };
        if (c >= 80 && c <= 82) return { icon: "⛈️", label: "Mưa rào bất chợt" };
        if (c >= 95) return { icon: "⚡", label: "Dông lốc & Sấm sét" };
        return { icon: "⛅", label: "Mây thay đổi" };
    }

    function degToCompassVN(deg) {
        const dirs = ["B", "ĐB", "Đ", "ĐN", "N", "TN", "T", "TB"];
        return dirs[Math.round(((deg || 0) % 360) / 45) % 8];
    }

    function getDailyMetric(dObj, varName, idx, fallback = 0) {
        if (!dObj) return fallback;
        if (Array.isArray(dObj[varName]) && dObj[varName][idx] !== null && dObj[varName][idx] !== undefined) return dObj[varName][idx];
        const ecmwfKey = `${varName}_ecmwf_ifs025`;
        if (Array.isArray(dObj[ecmwfKey]) && dObj[ecmwfKey][idx] !== null && dObj[ecmwfKey][idx] !== undefined) return dObj[ecmwfKey][idx];
        const gfsKey = `${varName}_gfs_seamless`;
        if (Array.isArray(dObj[gfsKey]) && dObj[gfsKey][idx] !== null && dObj[gfsKey][idx] !== undefined) return dObj[gfsKey][idx];
        return fallback;
    }

    function parseHourFromIsoTime(isoTimeStr, fallbackHr) {
        if (!isoTimeStr || !isoTimeStr.includes('T')) return fallbackHr;
        const timePart = isoTimeStr.split('T')[1];
        const parts = timePart.split(':');
        const h = parseInt(parts[0], 10);
        const m = parseInt(parts[1] || '0', 10);
        if (isNaN(h)) return fallbackHr;
        return Math.min(23, Math.max(0, m >= 30 ? h + 1 : h));
    }

    // Phát hiện nhiễu sương mù bề mặt ô lưới thấp (khi đỉnh thực cao hơn grid > 250m và profile xác nhận đỉnh nằm trên mây)
    function isValleyGridFogArtifact({
        peakElev, gridElev = peakElev, rainMm = 0, wmoCode = 0, visKm = 10,
        cMid = 0, peakRH = 80, hasProfile = false, profileTopASL = null,
        orographicUpliftM = 0, peakFreeRH = null, peakFreeCC = null
    }) {
        const elevGap = peakElev - gridElev;
        if (elevGap <= 250 || rainMm >= 0.15) return false;
        const rawLooksFoggy = (wmoCode === 45 || wmoCode === 48 || visKm <= 2.2);
        if (!rawLooksFoggy) return false;

        if (hasProfile) {
            const topBelowPeak = profileTopASL == null || (profileTopASL + orographicUpliftM * 0.65 < peakElev - 25);
            const freeAirDry = (peakFreeRH == null || peakFreeRH < 88) && (peakFreeCC == null || peakFreeCC < 70);
            return topBelowPeak && freeAirDry;
        }
        return peakElev > 2200 && elevGap > 450 && cMid < 75 && peakRH < 88;
    }

    // Đánh giá sương mù/mây bao phủ trực tiếp tại đỉnh (đã loại bỏ nhiễu sương mù ô lưới thung lũng thấp)
    function evaluatePeakFogStatus({
        peakElev, gridElev = peakElev, cLow, cMid, cTot = 0, rh, temp, dew, visKm,
        cloudBaseASL, rainMm = 0, wmoCode = 0,
        hasProfile = false, profileTopASL = null, orographicUpliftM = 0,
        peakFreeRH = null, peakFreeCC = null
    }) {
        const elevGap = peakElev - gridElev;
        const gridArtifact = isValleyGridFogArtifact({
            peakElev, gridElev, rainMm, wmoCode, visKm, cMid, peakRH: rh,
            hasProfile, profileTopASL, orographicUpliftM, peakFreeRH, peakFreeCC
        });
        const isGridSurfaceTrapped = elevGap > 250 && rainMm < 0.15 && (gridArtifact || (wmoCode !== 45 && wmoCode !== 48));
        const effVisKm = isGridSurfaceTrapped ? Math.max(visKm, 12.0) : visKm;

        if (effVisKm <= 1.8) return true;
        if ((wmoCode === 45 || wmoCode === 48) && !gridArtifact) return true;
        if ((rainMm >= 0.25 || (wmoCode >= 51 && wmoCode <= 99)) && (rh >= 85 || cLow >= 65 || cMid >= 75 || cTot >= 85 || effVisKm <= 5.5)) {
            return true;
        }
        if (effVisKm >= 6.0 && rh < 86 && rainMm < 0.15) return false;
        if (peakElev > 2200) {
            return (cMid >= 82 && rh >= 90 && effVisKm <= 5.5)
                || ((cLow + cMid) >= 145 && rh >= 88 && (elevGap <= 300 || cMid >= 65))
                || (temp - dew <= 0.4 && rh >= 95 && (cMid >= 55 || (elevGap <= 250 && (cLow + cMid) >= 50)) && effVisKm <= 5.5);
        }
        return (cLow >= 80 && rh >= 89 && cloudBaseASL <= peakElev + 30 && effVisKm <= 5.5)
            || ((cLow + cMid) >= 145 && rh >= 88 && cloudBaseASL <= peakElev + 50)
            || (temp - dew <= 0.5 && rh >= 94 && (cLow >= 45 || cMid >= 65) && effVisKm <= 5.5);
    }

    // Đồng bộ khí tượng thực tế tại cao độ đỉnh núi (Tầm nhìn, WMO Code, Chỉ số sương) từ kết quả 3D
    function resolveSummitAtmosphere({
        peakElev, gridElev = peakElev, rawVisKm, rawWmoCode, peakTemp, peakDew,
        peakRH, cLow = 0, cMid = 0, cHigh = 0, rainMm = 0, isNight = false, cloudMetrics
    }) {
        const elevGap = peakElev - gridElev;
        const isFogged = !!cloudMetrics?.isPeakFoggedIn;
        const gridBiasCorrected = !!cloudMetrics?.gridBiasCorrected || (
            !isFogged && elevGap > 250 && rainMm < 0.15 && (rawWmoCode === 45 || rawWmoCode === 48 || rawVisKm < 4.5)
        );

        let effVisKm = rawVisKm;
        if (isFogged) {
            effVisKm = parseFloat(Math.min(rawVisKm, rainMm >= 0.5 ? 0.8 : 1.4).toFixed(1));
        } else if (gridBiasCorrected || (elevGap > 250 && rawVisKm < 5.0 && rainMm < 0.15)) {
            const clearEst = 22.0 - (cMid * 0.06) - (cHigh * 0.03) - Math.max(0, peakRH - 70) * 0.15;
            effVisKm = parseFloat(Math.max(10.5, Math.min(24.0, clearEst)).toFixed(1));
        }

        let effWmoCode = rawWmoCode;
        if (isFogged && rawWmoCode < 45) {
            effWmoCode = peakTemp <= 0 ? 48 : 45;
        } else if (!isFogged && (rawWmoCode === 45 || rawWmoCode === 48)) {
            const upperSky = Math.max(cMid, cHigh * 0.75);
            effWmoCode = upperSky >= 75 ? 3 : upperSky >= 40 ? 2 : upperSky >= 15 ? 1 : 0;
        }

        const wmo = decodeWMOCode(effWmoCode, isNight);
        if (gridBiasCorrected && !isFogged && (rawWmoCode === 45 || rawWmoCode === 48)) {
            wmo.label = `${wmo.label} (Trên biển mây)`;
        }

        const dewSpread = Math.max(0, peakTemp - peakDew);
        const continuousFog = clamp01((2.5 - dewSpread) / 2.5) * 52 + clamp01((10 - effVisKm) / 8.5) * 48;
        const fogRisk = isFogged
            ? Math.max(85, Math.min(100, Math.round(continuousFog)))
            : Math.min(45, Math.max(2, Math.round(continuousFog * 0.65)));

        return {
            visKm: effVisKm,
            wmoCode: effWmoCode,
            wmo,
            fogRisk,
            gridBiasCorrected
        };
    }

    // ===== PROFILE ENGINE START (v18.0 Cloud-Sea Physics): Tách 2 chế độ Biển mây + Đệm nâng nén nghịch nhiệt + Giờ tan mây =====
    const PLEVELS = [950, 925, 900, 850, 800, 750, 700, 600];
    const PROFILE_VARS = PLEVELS.flatMap(p => [
        `temperature_${p}hPa`, `relative_humidity_${p}hPa`, `cloud_cover_${p}hPa`,
        `geopotential_height_${p}hPa`, `wind_speed_${p}hPa`
    ]).join(',');
    const SUPP_HOURLY_VARS = [
        "visibility", "freezing_level_height",
        ...[950, 900, 800, 750].flatMap(p => [
            `temperature_${p}hPa`, `relative_humidity_${p}hPa`, `cloud_cover_${p}hPa`,
            `geopotential_height_${p}hPa`, `wind_speed_${p}hPa`
        ])
    ].join(',');
    const SUPP_DAILY_VARS = "uv_index_max";
    const AUX_HOURLY_VARS = "temperature_2m,dew_point_2m,cloud_cover_low,cloud_cover_mid,cloud_cover_high";

    function mergeSupplementalForecast(primaryPeakObj, suppPeakObj) {
        if (!primaryPeakObj || !suppPeakObj) return primaryPeakObj;
        ['hourly', 'daily'].forEach(section => {
            if (!primaryPeakObj[section] || !suppPeakObj[section]) return;
            Object.keys(suppPeakObj[section]).forEach(key => {
                if (key === 'time') return;
                const suppArr = suppPeakObj[section][key];
                if (!Array.isArray(suppArr)) return;
                if (!Array.isArray(primaryPeakObj[section][key])) {
                    primaryPeakObj[section][key] = [...suppArr];
                } else {
                    const targetArr = primaryPeakObj[section][key];
                    for (let i = 0; i < Math.min(targetArr.length, suppArr.length); i++) {
                        if (targetArr[i] === null || targetArr[i] === undefined) {
                            targetArr[i] = suppArr[i];
                        }
                    }
                }
            });
        });
        return primaryPeakObj;
    }

    function calcOpticalHorizonBlock(midHourly, farHourly, idx, peakElev) {
        const low80 = midHourly?.cloud_cover_low?.[idx] ?? 0;
        const mid80 = midHourly?.cloud_cover_mid?.[idx] ?? 0;
        const high80 = midHourly?.cloud_cover_high?.[idx] ?? 0;

        const low160 = farHourly?.cloud_cover_low?.[idx] ?? 0;
        const mid160 = farHourly?.cloud_cover_mid?.[idx] ?? 0;
        const high160 = farHourly?.cloud_cover_high?.[idx] ?? 0;

        let block80 = 0, block160 = 0;
        if (peakElev >= 2000) {
            block80 = Math.max(mid80 * 0.5, high80 * 0.8);
            block160 = Math.max(mid160 * 0.5, high160 * 0.8);
        } else if (peakElev >= 1200) {
            block80 = Math.max(low80 * 0.4, mid80 * 0.75, high80 * 0.65);
            block160 = Math.max(mid160 * 0.75, high160 * 0.7);
        } else {
            block80 = Math.max(low80, mid80 * 0.85, high80 * 0.45);
            block160 = Math.max(low160 * 0.85, mid160 * 0.85, high160 * 0.55);
        }
        return Math.round(block80 * 0.6 + block160 * 0.4);
    }

    // Ngưỡng bão hòa RH thích ứng theo cao độ (thung lũng thấp 76% -> đỉnh >3000m 87%)
    function getDynamicRHThreshold(h) {
        return Math.max(76, Math.min(87, 76 + (h - 700) / 220));
    }

    function calcPrevWindowRain(precipArr, endIdx, lookbackHrs = 12) {
        if (!Array.isArray(precipArr) || endIdx <= 0) return 0;
        let sum = 0;
        const startIdx = Math.max(0, endIdx - lookbackHrs);
        for (let k = startIdx; k < endIdx; k++) {
            sum += Number(precipArr[k] ?? 0);
        }
        return parseFloat(sum.toFixed(1));
    }

    function clamp01(x) { return Math.max(0, Math.min(1, x)); }

    function relHumFromDew(t, td) {
        const a = 17.625, b = 243.04;
        return Math.min(100, 100 * Math.exp((a * td) / (b + td) - (a * t) / (b + t)));
    }

    function getEffectiveValleyElev(peakElev, rawValleyElev) {
        if (peakElev <= 300) return rawValleyElev;
        const maxDrop = peakElev > 2200 ? 1250 : peakElev > 1400 ? 800 : 550;
        return Math.max(rawValleyElev, peakElev - maxDrop);
    }

    function buildProfileNodes(hourly, idx, valleyElev, vTemp, vDew, vCLow, peakElev) {
        const nodes = [{
            h: valleyElev,
            T: vTemp,
            Td: Math.min(vDew, vTemp),
            RH: relHumFromDew(vTemp, Math.min(vDew, vTemp)),
            cc: vCLow,
            ws: null,
            anchor: true
        }];
        if (!hourly) return nodes;
        PLEVELS.forEach(p => {
            const gh = hourly[`geopotential_height_${p}hPa`]?.[idx];
            const T = hourly[`temperature_${p}hPa`]?.[idx];
            const RH = hourly[`relative_humidity_${p}hPa`]?.[idx];
            if (gh == null || T == null || RH == null) return;
            if (gh < valleyElev + 40 || gh > peakElev + 1800) return;
            nodes.push({
                h: gh, T, RH,
                cc: hourly[`cloud_cover_${p}hPa`]?.[idx] ?? 0,
                ws: hourly[`wind_speed_${p}hPa`]?.[idx] ?? null,
                anchor: false
            });
        });
        nodes.sort((a, b) => a.h - b.h);
        return nodes;
    }

    function findSaturatedLayers(nodes) {
        const thr = nodes.map(n => getDynamicRHThreshold(n.h));
        const m = nodes.map((n, idx) => (n.cc >= 50 && n.RH >= thr[idx] - 5)
            ? Math.max(n.RH, thr[idx] + Math.min(9.5, (n.cc - 50) * 0.22))
            : n.RH);
        const exc = m.map((val, idx) => val - thr[idx]);

        const valleyLCLFloor = nodes[0] ? (nodes[0].h + Math.max(0, Math.round(125 * (nodes[0].T - (nodes[0].Td ?? nodes[0].T))))) : 0;
        const crossZero = (a, b) => {
            const f = exc[a] / Math.max(0.1, exc[a] - exc[b]);
            const rawH = nodes[a].h + f * (nodes[b].h - nodes[a].h);
            return (a === 0 || b === 0) ? Math.max(rawH, valleyLCLFloor) : rawH;
        };

        const layers = [];
        let i = 0;
        while (i < nodes.length) {
            if (exc[i] >= 0) {
                let j = i;
                while (j + 1 < nodes.length && exc[j + 1] >= 0) j++;
                const open = j === nodes.length - 1;
                let startNodeIdx = i;
                let base = startNodeIdx === 0
                    ? Math.max(nodes[0].h, valleyLCLFloor)
                    : crossZero(startNodeIdx, startNodeIdx - 1);
                const top = open ? nodes[j].h + 140 : crossZero(j, j + 1);

                // Nếu đáy thung lũng khô khiến LCL cao hơn cả đỉnh của nút bão hòa thấp nhất, loại bỏ phần giả dưới LCL
                if (base >= top - 25) {
                    if (startNodeIdx === 1 && j > 1) {
                        startNodeIdx = 2;
                        base = crossZero(startNodeIdx, startNodeIdx - 1);
                    }
                    if (base >= top - 25) {
                        i = j + 1;
                        continue;
                    }
                }

                let maxRH = 0, maxExcess = 0, maxCC = 0, sumCC = 0, density = 0;
                for (let k = startNodeIdx; k <= j; k++) {
                    maxRH = Math.max(maxRH, nodes[k].RH);
                    maxExcess = Math.max(maxExcess, exc[k]);
                    maxCC = Math.max(maxCC, nodes[k].cc);
                    sumCC += nodes[k].cc;
                }
                for (let k = startNodeIdx; k < j; k++) {
                    const segDz = Math.max(10, nodes[k + 1].h - nodes[k].h);
                    const avgExc = Math.max(0, (exc[k] + exc[k + 1]) / 2);
                    density += Math.pow(avgExc, 1.35) * segDz;
                }
                if (startNodeIdx === j) {
                    density = Math.pow(Math.max(1, exc[startNodeIdx]), 1.35) * Math.max(80, top - base);
                }

                layers.push({
                    base, top, maxRH, maxExcess, maxCC,
                    meanCC: sumCC / (j - startNodeIdx + 1),
                    density,
                    open
                });
                i = j + 1;
            } else {
                i++;
            }
        }
        return layers;
    }

    function interpAt(nodes, h, key) {
        const pts = nodes.filter(n => n[key] !== null && n[key] !== undefined);
        if (!pts.length) return null;
        if (h <= pts[0].h) return pts[0][key];
        if (h >= pts[pts.length - 1].h) return pts[pts.length - 1][key];
        for (let k = 0; k < pts.length - 1; k++) {
            if (h >= pts[k].h && h <= pts[k + 1].h) {
                const f = (h - pts[k].h) / Math.max(1, pts[k + 1].h - pts[k].h);
                return pts[k][key] + f * (pts[k + 1][key] - pts[k][key]);
            }
        }
        return null;
    }

    function analyzeInversionAtTop(nodes, top) {
        const t0 = interpAt(nodes, top, 'T');
        const rh0 = interpAt(nodes, top, 'RH');
        let bestDeltaT = -99;
        let maxRhDrop = 0;
        [150, 300, 500, 800].forEach(d => {
            const t = interpAt(nodes, top + d, 'T');
            const rh = interpAt(nodes, top + d, 'RH');
            if (t !== null && t0 !== null) bestDeltaT = Math.max(bestDeltaT, t - t0);
            if (rh !== null && rh0 !== null && d <= 500) maxRhDrop = Math.max(maxRhDrop, rh0 - rh);
        });
        const t500 = interpAt(nodes, top + 500, 'T');
        const lapse = (t0 !== null && t500 !== null) ? (t0 - t500) / 0.5 : 6.5;
        return {
            delta: bestDeltaT <= -99 ? -99 : parseFloat(bestDeltaT.toFixed(1)),
            lapse: parseFloat(lapse.toFixed(1)),
            rhDrop: Math.round(maxRhDrop)
        };
    }

    function inferTopoType(peakElev, reliefDrop) {
        if (peakElev >= 2200) return 'high_ridge';
        if (reliefDrop < 280 && peakElev >= 650) return 'isolated_peak';
        if (reliefDrop >= 550 && peakElev >= 1200) return 'saddle_ridge';
        return 'valley_basin';
    }

    function getSpotValleyPoint(spot) {
        if (spot && typeof spot.valLat === 'number' && typeof spot.valLon === 'number') {
            return { lat: spot.valLat, lon: spot.valLon };
        }
        return getDestinationPoint(spot.lat, spot.lon, 4.5, spot.windAspect ?? 135);
    }

    // Tính độ đồng trục giữa hướng gió thổi tới và hướng sườn đón gió (+1: thổi thẳng lên sườn đón gió; -1: gió khuất sườn/Phơn)
    function calcOrographicWindAlignment(windDirDeg, windAspectDeg) {
        if (windDirDeg === null || windDirDeg === undefined || windAspectDeg === null || windAspectDeg === undefined) {
            return 0;
        }
        const diffRad = ((windDirDeg - windAspectDeg) * Math.PI) / 180;
        return parseFloat(Math.cos(diffRad).toFixed(2));
    }

    // Khoảng cách an toàn thực tế phân biệt Biển mây thung lũng, Mây luồn sống núi & Đỉnh cao >2200m
    function clearanceFactor(d, isOrographicSpillover = false, peakElev = 1600, topoType = 'valley_basin') {
        if (isOrographicSpillover) {
            if (d < -35) return 0;
            if (d < 20) return 0.65 + 0.35 * (d + 35) / 55;
            if (d <= 240) return 1.0;
            if (d <= 600) return 1.0 - 0.35 * (d - 240) / 360;
            return Math.max(0.25, 0.65 - 0.4 * (d - 600) / 700);
        }
        if (d < 10) return 0;
        if (d < 75) return 0.55 + 0.45 * (d - 10) / 65;

        // Đỉnh cao >2200m (Fansipan, Pu Ta Leng, Tà Chì Nhù, Ngọc Linh) nhìn biển mây tầng 850hPa ở khoảng cách 100-1350m vẫn đạt tầm nhìn đại dương mây trọn vẹn
        const idealMaxD = (topoType === 'high_ridge' || peakElev >= 2200)
            ? 1350
            : peakElev >= 1500
                ? 780
                : 550;
        const fadeEndD = idealMaxD + 550;

        if (d <= idealMaxD) return 1.0;
        if (d <= fadeEndD) return 1.0 - 0.25 * (d - idealMaxD) / 550;
        if (d <= fadeEndD + 650) return 0.75 - 0.35 * (d - fadeEndD) / 650;
        return Math.max(0.25, 0.40 - 0.15 * (d - (fadeEndD + 650)) / 800);
    }

    // Ước tính độ bền & giờ tan mây sau bình minh dựa vào độ dày, mật độ LWC, nghịch nhiệt và mây tầng trên
    function estimateCloudBurnOff({ thickness, density, hasTrueInversion, maxInvDelta, hasDrySubsidenceCap, cMid, cHigh, effWind }) {
        if (!thickness || thickness < 40) return "Tan sớm trước 06:30";
        let persistenceScore = (thickness / 120) + ((density || 0) / 1600);
        if (hasTrueInversion) persistenceScore += 1.2 + Math.min(1.5, maxInvDelta * 0.5);
        else if (hasDrySubsidenceCap) persistenceScore += 0.8;
        if ((cMid + cHigh) >= 80) persistenceScore += 0.9;
        if (effWind >= 18) persistenceScore -= 0.9;

        if (persistenceScore >= 4.2) return "Bền vững • Giữ mây tới 09:00–10:30";
        if (persistenceScore >= 2.7) return "Ổn định • Thường tan dần sau 08:00–08:45";
        if (persistenceScore >= 1.6) return "Mỏng • Săn sớm trước 07:15–07:45";
        return "Tan nhanh ngay khi nắng lên (~06:45)";
    }

    function calculateUnifiedCloudSeaMetrics(args) {
        const {
            peakElev, gridElev = peakElev, valleyElev: rawValleyElev,
            vTemp, vDew, vCLow, peakTemp, peakDew, peakRH,
            cLow, cMid, cHigh, wind, windDirDeg = null, windAspect = null, topoType: rawTopoType = null,
            visKm, rainMm = 0, prevRainMm = 0, wmoCode = 0, solarHour = null, profileSrc
        } = args;
        const reliefDropRaw = Math.max(0, peakElev - rawValleyElev);
        const topoType = rawTopoType || inferTopoType(peakElev, reliefDropRaw);
        const oroAlign = calcOrographicWindAlignment(windDirDeg, windAspect);

        const valleyElev = getEffectiveValleyElev(peakElev, rawValleyElev);
        const valleyLiftM = Math.max(0, valleyElev - rawValleyElev);
        const effVTemp = parseFloat((vTemp - (valleyLiftM / 100) * 0.65).toFixed(2));
        const effVDew = parseFloat(Math.min(effVTemp, vDew - (valleyLiftM / 100) * 0.15).toFixed(2));

        if (!profileSrc || !profileSrc.hourly) {
            return calculateLegacyCloudSeaMetrics({ ...args, valleyElev, vTemp: effVTemp, vDew: effVDew });
        }
        const nodes = buildProfileNodes(profileSrc.hourly, profileSrc.idx, valleyElev, effVTemp, effVDew, vCLow, peakElev);
        if (nodes.length < 4) {
            return calculateLegacyCloudSeaMetrics({ ...args, valleyElev, vTemp: effVTemp, vDew: effVDew });
        }

        const reliefDrop = Math.max(0, peakElev - valleyElev);
        const layers = findSaturatedLayers(nodes);
        const below = layers.filter(l => l.base < peakElev - 20);
        let main = below.length ? { ...below.reduce((a, b) => (b.top > a.top ? b : a)) } : null;
        const upperLayers = layers.filter(l => l.base >= peakElev - 20 && l.base < peakElev + 2000);
        const lowestUpperLayer = upperLayers.length ? upperLayers.reduce((a, b) => (b.base < a.base ? b : a)) : null;
        const lclBase = valleyElev + Math.max(0, Math.round(125 * (effVTemp - effVDew)));

        // Sương mù bức xạ thung lũng nông: chỉ kích hoạt khi bầu trời tầng trung/cao đủ thoáng để mất nhiệt bức xạ đêm
        const valleyDewSpread = effVTemp - effVDew;
        const upperSkyOpen = (cMid * 0.7 + cHigh * 0.3) <= 55;
        let isRadiationValleyFog = false;
        if (!main && reliefDrop >= 80 && valleyDewSpread <= 1.7 && wind <= 10 && rainMm === 0 && upperSkyOpen && (vCLow >= 18 || valleyDewSpread <= 1.0)) {
            const radTop = Math.round(valleyElev + Math.min(reliefDrop * 0.65, 220));
            main = {
                base: valleyElev,
                top: radTop,
                maxRH: Math.round(relHumFromDew(effVTemp, Math.min(effVDew, effVTemp))),
                maxExcess: Math.max(2, (1.9 - valleyDewSpread) * 4),
                maxCC: Math.max(vCLow, 45),
                meanCC: Math.max(vCLow, 40),
                density: Math.max(700, (1.9 - valleyDewSpread) * 1500),
                open: false
            };
            isRadiationValleyFog = true;
        }

        // Phân tích nắp nghịch nhiệt sơ bộ trước để tính độ nén mây chống leo sườn
        const preInv = main ? analyzeInversionAtTop(nodes, main.top) : { delta: -99, lapse: 6.5, rhDrop: 0 };
        const capSuppression = preInv.delta >= 1.5 ? 0.55 : preInv.delta >= 0.2 ? 0.75 : 1.0;

        // Vùng đệm nâng địa hình (Orographic Buffer) có tính độ dốc địa hình, góc đón gió & lực nén nghịch nhiệt
        const wsTopInit = main ? interpAt(nodes, main.top, 'ws') : null;
        const effWind = wsTopInit !== null ? 0.6 * wsTopInit + 0.4 * wind : wind;
        const slopeFactor = clamp01(reliefDrop / 900);
        const windwardMultiplier = 1 + 0.42 * oroAlign; // Gió đón sườn đẩy mây leo cao hơn (+42%), gió khuất sườn giảm nâng (-42%)
        const orographicUpliftM = Math.max(5, Math.round((20 + Math.max(0, effWind - 4) * (3.2 + 1.4 * slopeFactor)) * windwardMultiplier * capSuppression));

        const peakFreeRH = interpAt(nodes, peakElev, 'RH');
        const peakFreeCC = interpAt(nodes, peakElev, 'cc');
        const peakFreeWS = interpAt(nodes, peakElev, 'ws');
        const elevGap = peakElev - gridElev;

        const gridBiasCorrected = isValleyGridFogArtifact({
            peakElev, gridElev, rainMm, wmoCode, visKm, cMid, peakRH,
            hasProfile: true,
            profileTopASL: main ? main.top : null,
            orographicUpliftM,
            peakFreeRH,
            peakFreeCC
        });

        const hasActivePrecip = (rainMm > 0.2) || (wmoCode >= 51 && wmoCode <= 99) || ((wmoCode === 45 || wmoCode === 48) && !gridBiasCorrected);
        const thickCloudMass = ((cLow + cMid) >= 145 && (elevGap <= 300 || cMid >= 65)) || (cMid >= 82 && peakRH >= 86);
        const effVisKm = (elevGap > 250 && rainMm < 0.15 && (gridBiasCorrected || (wmoCode !== 45 && wmoCode !== 48))) ? Math.max(visKm, 12.0) : visKm;

        const surfaceSupportsFog = (
            peakRH >= 89 ||
            (peakFreeRH !== null && peakFreeRH >= 90) ||
            effVisKm <= 4.5 ||
            (peakTemp - peakDew <= 0.7 && peakRH >= 86) ||
            (hasActivePrecip && (peakRH >= 82 || cLow >= 60 || cMid >= 65)) ||
            (thickCloudMass && peakRH >= 86)
        );

        let topClamped = false;
        const fogByProfile = !!main && (main.top + orographicUpliftM * 0.65 >= peakElev - 8) && surfaceSupportsFog;
        const fogByUpperLayer = upperLayers.some(l => l.base <= peakElev + 15 && l.top >= peakElev - 10 && l.maxCC >= 55 && (peakRH >= 86 || (peakFreeRH !== null && peakFreeRH >= 86)));
        let isPeakFoggedIn = fogByProfile || fogByUpperLayer || evaluatePeakFogStatus({
            peakElev, gridElev, cLow, cMid, cTot: Math.max(cLow, cMid, cHigh), rh: peakRH, temp: peakTemp, dew: peakDew, visKm: effVisKm,
            cloudBaseASL: main ? main.base : lclBase,
            rainMm, wmoCode,
            hasProfile: true,
            profileTopASL: main ? main.top : null,
            orographicUpliftM,
            peakFreeRH,
            peakFreeCC
        });

        if (main && main.top >= peakElev && (peakRH >= 89 || (cLow + cMid) >= 145 || rainMm > 0.2)) {
            isPeakFoggedIn = true;
        }

        if (main && !isPeakFoggedIn && main.top >= peakElev - 30) {
            if (cMid < 50 && peakRH < 86 && rainMm === 0 && effWind <= 18) {
                // Profile thô cho đỉnh mây sát đỉnh núi nhưng bầu trời thoáng: chặn ở ngưỡng -30m (không bịa khoảng cách)
                main.top = Math.max(main.base + 80, peakElev - 30);
                topClamped = true;
            } else {
                isPeakFoggedIn = true;
            }
        }

        const inv = (main && !isPeakFoggedIn) ? analyzeInversionAtTop(nodes, main.top) : { delta: -99, lapse: 6.5, rhDrop: 0 };
        const hasTrueInversion = inv.delta >= 0.2;
        const hasDrySubsidenceCap = !hasTrueInversion && inv.lapse <= 4.5 && inv.rhDrop >= 18;
        const isIsothermalCap = !hasTrueInversion && !hasDrySubsidenceCap && inv.lapse <= 4.5 && inv.delta > -99;

        let inversionStrength = "Không có";
        if (inv.delta >= 2) inversionStrength = `Rất mạnh (+${inv.delta}°C)`;
        else if (hasTrueInversion) inversionStrength = `Nghịch nhiệt vừa (+${inv.delta}°C)`;
        else if (hasDrySubsidenceCap) inversionStrength = `Nắp khô sụt giáng (-${inv.rhDrop}% RH)`;
        else if (isIsothermalCap) inversionStrength = `Ổn định đẳng nhiệt (${inv.lapse}°C/km)`;
        else if (inv.delta > -99) inversionStrength = `Không có (Giảm ${inv.lapse}°C/km)`;

        const pts = { L: 0, C: 0, I: 0, W: 0, S: 0 };
        let cloudType = "Không biển mây";
        let regimeLabel = "Khí quyển khô";
        let cloudBadgeColor = "bg-slate-800 text-slate-300";
        let cloudSeaScore = 3;
        let thickness = 0, clearance = null, effectiveClearance = null, confidence = "Trung bình";
        let localCloudTop = null;

        if (main) {
            thickness = Math.round(Math.max(0, main.top - Math.max(main.base, valleyElev)));
            clearance = Math.round(peakElev - main.top);
            effectiveClearance = Math.round(clearance - orographicUpliftM);
        }

        const postRainBoost = (rainMm === 0 && prevRainMm >= 1.5 && prevRainMm <= 22 && effWind <= 16)
            ? (prevRainMm >= 3 && prevRainMm <= 14 ? 10 : 6)
            : 0;

        if (peakElev > 120 && reliefDrop > 60) {
            if (isPeakFoggedIn) {
                cloudType = "Mù đỉnh";
                regimeLabel = "Đỉnh chìm trong mây/sương mù";
                cloudBadgeColor = "bg-amber-500/20 text-amber-300 border border-amber-500/40";
                cloudSeaScore = Math.min(18, Math.max(8, Math.round(vCLow * 0.15)));
                pts.L = cloudSeaScore;
                confidence = fogByProfile ? "Cao" : "Trung bình";
            } else if (!main && lowestUpperLayer === null && lclBase < peakElev - 40 && (effVTemp - effVDew) <= 3.5 && Math.max(vCLow, cLow) >= 44) {
                // Chỉ kích hoạt khi LCL thực sự nằm dưới đỉnh núi & không có lớp bão hòa phía trên giải thích cLow
                const effLow = Math.max(vCLow, cLow);
                const subGridTop = Math.min(peakElev - 45, lclBase + Math.max(120, Math.round((peakElev - lclBase) * 0.62)));
                const estClearance = Math.max(45, peakElev - subGridTop);
                localCloudTop = Math.round(subGridTop);
                thickness = Math.max(80, localCloudTop - lclBase);
                clearance = Math.round(estClearance);
                effectiveClearance = clearance;
                const isoBonus = topoType === 'isolated_peak' ? 1.15 : 1.0;
                pts.L = Math.min(34, Math.round(30 * clamp01(effLow / 92) * isoBonus));
                pts.C = Math.round(20 * clearanceFactor(estClearance, false, peakElev, topoType));
                pts.I = hasTrueInversion ? 10 : hasDrySubsidenceCap ? 7 : isIsothermalCap ? 5 : 2;
                pts.W = Math.round(8 * (effWind <= 12 ? 1 : effWind <= 20 ? 0.6 : effWind <= 28 ? 0.25 : 0));
                const skyBlock = Math.max(cMid ?? 0, (cHigh ?? 0) * 0.5);
                const skyF = clamp01(1 - (skyBlock - 40) / 60);
                pts.S = Math.min(16, Math.round(8 * skyF) + ((effVTemp - effVDew) <= 2.5 ? 4 : 1) + Math.round(postRainBoost * 0.6));
                cloudSeaScore = Math.min(82, Math.max(35, pts.L + pts.C + pts.I + pts.W + pts.S));
                cloudType = cloudSeaScore >= 52 ? "Biển mây" : "Mây thung lũng";
                regimeLabel = "Mây tầng thấp địa phương dưới đỉnh";
                cloudBadgeColor = cloudSeaScore >= 52
                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                    : "bg-sky-500/20 text-sky-300 border border-sky-500/30";
                confidence = "Trung bình (mây thấp địa phương)";
            } else if (!main) {
                const isCloudCeilingAbove = lowestUpperLayer !== null || (lclBase >= peakElev - 40 && Math.max(vCLow, cLow) >= 35);
                if (isCloudCeilingAbove) {
                    const deckBase = lowestUpperLayer ? Math.round(lowestUpperLayer.base) : lclBase;
                    const aboveGap = Math.max(20, deckBase - peakElev);
                    cloudSeaScore = Math.max(2, Math.min(15, Math.round(14 - aboveGap / 80)));
                    pts.L = cloudSeaScore;
                    cloudType = "Mây trên đỉnh";
                    regimeLabel = `Trần mây nằm cao hơn đỉnh (+${aboveGap}m)`;
                    cloudBadgeColor = "bg-indigo-500/15 text-indigo-300 border border-indigo-500/30";
                    confidence = lowestUpperLayer ? "Cao (ECMWF đa tầng)" : "Trung bình";
                } else {
                    cloudSeaScore = Math.max(2, Math.min(24, Math.round(vCLow * 0.25 + ((effVTemp - effVDew) <= 2 ? 4 : 0) + postRainBoost * 0.35)));
                    pts.L = cloudSeaScore;
                    if (vCLow >= 15 && lclBase < peakElev) {
                        cloudType = "Mây thưa";
                        regimeLabel = "Mây phân tán nhẹ";
                        cloudBadgeColor = "bg-sky-500/15 text-sky-300 border border-sky-500/30";
                    } else if ((effVTemp - effVDew) <= 1.2 && peakRH >= 90 && effWind <= 10) {
                        cloudType = "Sương nhẹ";
                        regimeLabel = "Sương ẩm sát mặt đất";
                        cloudBadgeColor = "bg-teal-500/15 text-teal-300 border border-teal-500/30";
                    }
                    confidence = (vCLow >= 38) ? "Thấp (mây thấp nhưng profile không bão hòa)" : "Cao";
                }
            } else {
                // Hệ số bức xạ nhiệt ban ngày (09:30 - 16:00): nắng đốt nóng sườn núi làm bốc hơi mây thung lũng khô
                const isMiddaySun = (solarHour !== null && solarHour >= 9 && solarHour <= 16);
                const valleyDryGap = Math.max(0, effVTemp - effVDew);
                const solarEvapFactor = isMiddaySun
                    ? (valleyDryGap >= 4.0 && peakRH < 82 ? 0.38 : valleyDryGap >= 2.5 ? 0.62 : 0.85)
                    : 1.0;

                // Phân định 2 chế độ động lực học: Mây luồn tràn sườn (Orographic Spillover) vs Biển mây thung lũng ổn định
                const minSpillWind = (topoType === 'saddle_ridge' && oroAlign >= 0.35) ? 7 : 9;
                const isOrographicSpillover = (
                    effectiveClearance >= -20 &&
                    effectiveClearance <= 135 &&
                    effWind >= minSpillWind &&
                    effWind <= 24 &&
                    oroAlign >= -0.25 &&
                    peakRH < 88 &&
                    reliefDrop >= 300 &&
                    (!isMiddaySun || (vCLow >= 55 && valleyDryGap <= 2.8))
                );

                const satStrength = clamp01(main.maxExcess / 11);
                const densityNorm = clamp01((main.density || 0) / 2800);
                const cover = clamp01(
                    0.50 * Math.max(vCLow, cLow * 0.9, main.maxCC) / 100 +
                    0.30 * satStrength +
                    0.20 * densityNorm
                );
                const thkRaw = clamp01(thickness / 230);
                const thkF = thickness >= 70 ? thkRaw : thkRaw * 0.55;
                pts.L = Math.round(38 * cover * (0.42 + 0.58 * thkF));
                pts.C = Math.round(24 * clearanceFactor(effectiveClearance, isOrographicSpillover, peakElev, topoType));

                const invRatio = inv.delta >= 2 ? 1
                    : hasTrueInversion ? 0.6 + 0.4 * clamp01((inv.delta - 0.2) / 1.8)
                    : hasDrySubsidenceCap ? 0.52 + 0.25 * clamp01((inv.rhDrop - 18) / 22)
                    : isIsothermalCap ? 0.35
                    : isOrographicSpillover ? 0.35 : 0.1;
                pts.I = Math.round(14 * invRatio);

                let windHoldRatio = isOrographicSpillover
                    ? (effWind <= 18 ? 0.95 : effWind <= 24 ? 0.65 : 0.15)
                    : (effWind <= 11 ? 1.0 : effWind <= 18 ? 0.72 : effWind <= 26 ? 0.32 : 0);
                // Thưởng/phạt theo hướng gió đón sườn hoặc gió khuất sườn (hiệu ứng Phơn)
                if (oroAlign >= 0.4 && effWind >= 6 && effWind <= 17) {
                    windHoldRatio = Math.min(1.0, windHoldRatio + 0.18);
                } else if (oroAlign <= -0.45 && effWind >= 12) {
                    windHoldRatio = Math.max(0, windHoldRatio - 0.30);
                }
                pts.W = Math.round(8 * windHoldRatio);

                const skyBlock = Math.max(cMid ?? 0, (cHigh ?? 0) * 0.5);
                let skyF = clamp01(1 - (skyBlock - 40) / 65);
                if (upperLayers.some(l => l.maxCC >= 75 && l.base < peakElev + 800)) skyF = Math.min(skyF, 0.35);
                const dep = effVTemp - effVDew;
                const moistF = dep <= 1.2 ? 1 : dep <= 2.8 ? 0.6 : 0.2;
                pts.S = Math.min(18, Math.round(9 * skyF) + Math.round(5 * moistF) + Math.round(postRainBoost * 0.6));

                const thickGate = clamp01((thickness - 25) / 115);
                ['C', 'I', 'W', 'S'].forEach(k => { pts[k] = Math.round(pts[k] * (0.35 + 0.65 * thickGate)); });

                let raw = Math.round((pts.L + pts.C + pts.I + pts.W + pts.S) * solarEvapFactor);
                if (clearance > 1800) raw = Math.min(raw, 38);
                if (rainMm > 0.2) {
                    const rainDrop = rainMm >= 2.0 ? 28 : rainMm >= 0.6 ? 18 : 10;
                    raw = Math.max(5, raw - rainDrop);
                }
                raw = Math.min(99, Math.max(2, raw));
                if (raw < pts.L + pts.C + pts.I + pts.W + pts.S) {
                    let over = (pts.L + pts.C + pts.I + pts.W + pts.S) - raw;
                    ['L', 'C', 'S', 'I', 'W'].forEach(k => {
                        const cut = Math.min(pts[k], over);
                        pts[k] -= cut; over -= cut;
                    });
                }
                cloudSeaScore = Math.max(2, pts.L + pts.C + pts.I + pts.W + pts.S);

                if (isOrographicSpillover && cover >= 0.38) {
                    cloudType = "Mây luồn";
                    regimeLabel = "Mây tràn sườn / Vờn sống núi";
                    cloudBadgeColor = "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40";
                } else if (effectiveClearance < 75 && cover >= 0.38) {
                    cloudType = "Mây luồn";
                    regimeLabel = "Biển mây dâng sát đỉnh";
                    cloudBadgeColor = "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40";
                } else if (cover >= 0.40 && thickness >= 100 && cloudSeaScore >= 45) {
                    cloudType = "Biển mây";
                    regimeLabel = isRadiationValleyFog ? "Sương bức xạ thung lũng" : hasTrueInversion ? "Biển mây nghịch nhiệt" : "Biển mây thung lũng";
                    cloudBadgeColor = "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40";
                } else if (thickness < 100) {
                    cloudType = "Sương nhẹ";
                    regimeLabel = "Lớp mây mỏng dưới lũng";
                    cloudBadgeColor = "bg-teal-500/15 text-teal-300 border border-teal-500/30";
                } else {
                    cloudType = "Mây thưa";
                    regimeLabel = "Mây rải rác dưới thung lũng";
                    cloudBadgeColor = "bg-sky-500/15 text-sky-300 border border-sky-500/30";
                }

                const agree = (Math.max(vCLow, cLow) >= 38) === (main.maxExcess >= 3);
                confidence = isRadiationValleyFog
                    ? "Trung bình (sương bức xạ thung lũng)"
                    : nodes.length < 4 ? "Trung bình (dữ liệu chuẩn ECMWF)" : agree ? "Cao (ECMWF đa tầng)" : "Trung bình";
                if (topClamped) confidence = "Thấp (đỉnh mây sát đỉnh núi, profile thô)";
            }
        }

        const burnOffEstimate = (!isPeakFoggedIn && main && cloudSeaScore >= 35 && (solarHour === null || solarHour <= 10 || solarHour >= 17))
            ? estimateCloudBurnOff({
                thickness,
                density: main.density,
                hasTrueInversion,
                maxInvDelta: inv.delta > -99 ? inv.delta : 0,
                hasDrySubsidenceCap,
                cMid: cMid ?? 0,
                cHigh: cHigh ?? 0,
                effWind
            })
            : null;

        const baseUse = main ? Math.round(main.base) : (lowestUpperLayer ? Math.round(lowestUpperLayer.base) : lclBase);
        return {
            engine: 'profile',
            cloudBaseASL: baseUse,
            cloudTopASL: main ? Math.round(main.top) : localCloudTop,
            upperCloudBase: (!main && lowestUpperLayer) ? Math.round(lowestUpperLayer.base) : (lclBase >= peakElev - 40 && Math.max(vCLow, cLow) >= 35 ? lclBase : null),
            upperCloudTop: (!main && lowestUpperLayer) ? Math.round(lowestUpperLayer.top) : null,
            cloudThickness: thickness,
            clearance,
            effectiveClearance,
            orographicUpliftM,
            postRainBoost,
            confidence,
            regimeLabel,
            burnOffEstimate,
            peakToBaseDiff: baseUse - peakElev,
            cloudSeaScore,
            cloudType,
            cloudBadgeColor,
            isPeakFoggedIn,
            gridBiasCorrected,
            peakElev,
            gridElev,
            peakFreeWS: peakFreeWS !== null ? Math.round(peakFreeWS) : null,
            hasTrueInversion,
            hasDrySubsidenceCap,
            isIsothermalCap,
            maxInvDelta: inv.delta > -99 ? inv.delta : 0,
            actualTempDelta: inv.delta > -99 ? inv.delta : 0,
            actualLapseRate: inv.lapse,
            inversionStrength,
            inversionBonus: pts.I,
            breakdown: {
                ptsValleyCloud: pts.L, ptsHeightMargin: pts.C, ptsInversionCap: pts.I,
                ptsWindHold: pts.W, ptsClarity: pts.S
            }
        };
    }
    // ===== PROFILE ENGINE END =====

    // Bản cũ (dùng làm fallback khi API không trả về dữ liệu mực áp suất)
    function calculateLegacyCloudSeaMetrics(args) {
        const { peakElev, valleyElev, vTemp, vDew, vCLow, peakTemp, peakDew, peakRH, cLow, cMid, cHigh, wind, visKm, rainMm = 0, wmoCode = 0, t850, t925, gh850 } = args;
        const reliefDrop = Math.max(0, peakElev - valleyElev);
        const valleyLCL_AGL = Math.max(0, Math.round(125 * (vTemp - vDew)));
        const cloudBaseASL = valleyElev + valleyLCL_AGL;
        const peakToBaseDiff = cloudBaseASL - peakElev;

        // Kiểm tra nghịch nhiệt thực sự (nhiệt độ tăng dần theo độ cao: ΔT > 0) qua các mực 925hPa (~750m) & 850hPa (~1500m)
        const invDelta925 = (valleyElev < 680 && t925 !== null && t925 !== undefined) ? (t925 - vTemp) : -99;
        const invDelta850 = (valleyElev < 1400 && t850 !== null && t850 !== undefined) ? (t850 - vTemp) : -99;
        const invDeltaMid = (t850 !== null && t850 !== undefined && t925 !== null && t925 !== undefined) ? (t850 - t925) : -99;
        const maxInvDelta = parseFloat(Math.max(invDelta925, invDelta850, invDeltaMid).toFixed(1));

        const upperRefTemp = peakElev >= 1100 ? (t850 ?? peakTemp) : (t925 ?? peakTemp);
        const upperRefElev = peakElev >= 1100 ? (gh850 ?? 1510) : Math.max(750, peakElev);
        const actualTempDelta = parseFloat((upperRefTemp - vTemp).toFixed(1));
        const elevSpanKm = Math.max(0.25, (upperRefElev - valleyElev) / 1000);
        const actualLapseRate = parseFloat((-actualTempDelta / elevSpanKm).toFixed(2));

        let inversionStrength = "Không có";
        let inversionBonus = 0;
        let hasTrueInversion = false;
        let isIsothermalCap = false;

        if (maxInvDelta >= 1.5) {
            inversionStrength = `Rất mạnh (+${maxInvDelta}°C)`;
            inversionBonus = 18;
            hasTrueInversion = true;
        } else if (maxInvDelta > 0.0) {
            inversionStrength = `Nghịch nhiệt vừa (+${maxInvDelta}°C)`;
            inversionBonus = 12;
            hasTrueInversion = true;
        } else if (actualLapseRate <= 2.5) {
            inversionStrength = `Ổn định đẳng nhiệt (${actualLapseRate}°C/km)`;
            inversionBonus = 5;
            isIsothermalCap = true;
        } else {
            inversionStrength = `Không có (Giảm ${actualLapseRate}°C/km)`;
            inversionBonus = 0;
        }

        const isPeakFoggedIn = evaluatePeakFogStatus({
            peakElev, gridElev: args.gridElev ?? peakElev, cLow, cMid, cTot: Math.max(cLow, cMid, cHigh), rh: peakRH, temp: peakTemp, dew: peakDew, visKm, cloudBaseASL, rainMm, wmoCode
        });
        const hasRealValleyCloud = vCLow >= 38;
        const isLightValleyMist = !isPeakFoggedIn && vCLow < 15 && (vTemp - vDew <= 1.2) && peakRH >= 90 && wind <= 10;

        let ptsValleyCloud = 0;
        let ptsHeightMargin = 0;
        let ptsInversionCap = 0;
        let ptsWindHold = 0;
        let ptsClarity = 0;
        let cloudType = "Không biển mây";
        let cloudBadgeColor = "bg-slate-800 text-slate-300";
        let cloudSeaScore = 5;

        if (peakElev > 120 && reliefDrop > 60) {
            if (isPeakFoggedIn) {
                cloudType = "Mù đỉnh";
                cloudBadgeColor = "bg-amber-500/20 text-amber-300 border border-amber-500/40";
                cloudSeaScore = Math.min(18, Math.max(8, Math.round(vCLow * 0.15)));
                ptsValleyCloud = cloudSeaScore;
            } else {
                // Tính điểm từng thành phần minh bạch và cộng tổng chính xác 100%
                if (vCLow < 15) {
                    ptsValleyCloud = Math.round(vCLow * 0.6);
                } else if (vCLow < 38) {
                    ptsValleyCloud = Math.round(vCLow * 0.65);
                } else {
                    ptsValleyCloud = Math.min(40, Math.round(vCLow * 0.48));
                }

                if (vCLow >= 15 && peakToBaseDiff <= -30 && peakToBaseDiff >= -1850) {
                    ptsHeightMargin = vCLow >= 38 ? 25 : 12;
                }

                if (vCLow >= 12 || (vTemp - vDew) <= 1.5) {
                    ptsInversionCap = inversionBonus;
                } else {
                    ptsInversionCap = Math.min(inversionBonus, 3);
                }

                if (vCLow >= 12) {
                    ptsWindHold = wind <= 10 ? 12 : wind <= 16 ? 6 : 0;
                } else {
                    ptsWindHold = wind <= 10 ? 3 : 0;
                }

                if (vCLow >= 15) {
                    ptsClarity = ((cHigh ?? 20) <= 45 && (cMid ?? 20) <= 50) ? 8 : 4;
                } else {
                    ptsClarity = visKm >= 7 ? 3 : 1;
                }

                let rawSum = ptsValleyCloud + ptsHeightMargin + ptsInversionCap + ptsWindHold + ptsClarity;
                if (rawSum > 99) {
                    ptsValleyCloud = Math.max(0, ptsValleyCloud - (rawSum - 99));
                    rawSum = 99;
                }
                cloudSeaScore = Math.max(2, rawSum);

                if (hasRealValleyCloud && peakToBaseDiff <= -30 && peakToBaseDiff >= -1850) {
                    cloudType = "Biển mây";
                    cloudBadgeColor = "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40";
                } else if (vCLow >= 32 || (peakElev <= 2200 && cLow >= 32)) {
                    cloudType = "Mây luồn";
                    cloudBadgeColor = "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40";
                } else if (vCLow >= 15) {
                    cloudType = "Mây thưa";
                    cloudBadgeColor = "bg-sky-500/15 text-sky-300 border border-sky-500/30";
                } else if (isLightValleyMist) {
                    cloudType = "Sương nhẹ";
                    cloudBadgeColor = "bg-teal-500/15 text-teal-300 border border-teal-500/30";
                } else {
                    cloudType = "Không biển mây";
                    cloudBadgeColor = "bg-slate-800 text-slate-300";
                }
            }
        }

        let legacyCloudTop = null;
        let legacyThickness = 0;
        let legacyClearance = null;
        if (isPeakFoggedIn) {
            legacyCloudTop = Math.max(peakElev + 60, cloudBaseASL + 220);
            legacyThickness = Math.max(120, legacyCloudTop - cloudBaseASL);
            legacyClearance = Math.round(peakElev - legacyCloudTop);
        } else if (peakElev > 120 && reliefDrop > 60 && vCLow >= 15 && peakToBaseDiff <= -30) {
            const maxAllowedTop = peakElev - (hasTrueInversion ? 90 : 60);
            const estThick = Math.round(140 + (Math.min(100, vCLow) / 100) * 320);
            legacyCloudTop = Math.min(maxAllowedTop, Math.max(cloudBaseASL + 90, cloudBaseASL + estThick));
            legacyThickness = Math.max(60, legacyCloudTop - cloudBaseASL);
            legacyClearance = Math.round(peakElev - legacyCloudTop);
        }

        return {
            engine: 'legacy',
            cloudBaseASL,
            cloudTopASL: legacyCloudTop,
            cloudThickness: legacyThickness,
            clearance: legacyClearance,
            effectiveClearance: legacyClearance,
            confidence: 'Trung bình (ước tính mực thấp)',
            peakToBaseDiff,
            cloudSeaScore,
            cloudType,
            cloudBadgeColor,
            isPeakFoggedIn,
            hasTrueInversion,
            isIsothermalCap,
            maxInvDelta,
            inversionStrength,
            actualTempDelta,
            actualLapseRate,
            inversionBonus,
            breakdown: { ptsValleyCloud, ptsHeightMargin, ptsInversionCap, ptsWindHold, ptsClarity }
        };
    }


    // =========================================================================
    // ENGINE AN TOÀN TREKKING CHUYÊN SÂU (v18.0):
    // Wet-Cold Hypothermia | Băng giá <= 0°C | Dông Sét đa tầng & ΔCAPE | Trơn trượt 72h | Turnaround Time
    // =========================================================================
    const FROST_SIGNATURE_PEAKS = [
        {
            pattern: /fansipan/i,
            title: "Fansipan (3.143m — Nóc nhà Đông Dương)",
            note: "Địa hình chóp đá mở trên 3.100m đón trực diện không khí lạnh tầng cao; khi nhiệt độ ≤ 0°C hoặc mực đóng băng hạ dưới 3.143m, lan can sắt và bậc đá rất dễ phủ băng giá (rime ice) trơn trượt cực độ."
        },
        {
            pattern: /phia oắc/i,
            title: "Phia Oắc (1.931m — Cửa ngõ gió mùa Đông Bắc)",
            note: "Nằm trực diện hành lang gió mùa Đông Bắc tại Cao Bằng nên nhiệt độ giảm sâu đột ngột; độ ẩm cao kết hợp mây mù thường xuyên tạo băng giá bám dày trên cành cây và mặt đường lên đỉnh."
        },
        {
            pattern: /pu ta leng/i,
            title: "Pu Ta Leng (3.049m — Rừng rậm ẩm độ cao lớn)",
            note: "Đỉnh cao trên 3.000m có thảm rừng rậm ẩm ướt và gió lùa mạnh; nhiệt độ ≤ 0°C gây đóng băng bề mặt đá rêu, sương muối và nguy cơ hạ thân nhiệt nhanh nếu quần áo bị ẩm."
        },
        {
            pattern: /tà chì nhù|phu sa phìn|lùng cúng|ky quan san|nhìu cồ san/i,
            title: "Đỉnh mở sống trâu > 2.900m (Hoàng Liên Sơn)",
            note: "Đoạn gần đỉnh là đồi trọc/sống trâu không có tán rừng che gió; gió giật kết hợp mây mù ẩm gây mất nhiệt cực nhanh ngay cả khi nhiệt độ còn ở mức 2–6°C."
        }
    ];

    function getSignatureFrostProfile(spotName) {
        if (!spotName) return null;
        return FROST_SIGNATURE_PEAKS.find(p => p.pattern.test(spotName)) || null;
    }

    // Cảm giác lạnh Wind Chill + Hiệu chỉnh mất nhiệt khi ẩm ướt/mưa mù (Wet-Cold Penalty)
    function calcWindChillAndApparent(tempC, windKmh, rhPct = 80, rainMm = 0, isFogged = false) {
        const T = Number(tempC ?? 15);
        const V = Math.max(0, Number(windKmh ?? 0));
        const RH = Math.max(0, Math.min(100, Number(rhPct ?? 80)));

        let baseFeels = T;
        let isWindChill = false;

        if (T <= 10.0 && V > 4.8) {
            const vPow = Math.pow(V, 0.16);
            baseFeels = 13.12 + 0.6215 * T - 11.37 * vPow + 0.3965 * T * vPow;
            isWindChill = true;
        } else if (T <= 10.0) {
            baseFeels = T;
            isWindChill = true;
        } else {
            const e = (RH / 100) * 6.105 * Math.exp((17.27 * T) / (237.7 + T));
            const vMs = V / 3.6;
            baseFeels = T + 0.33 * e - 0.70 * vMs - 4.00;
        }

        let wetColdPenalty = 0;
        if (T <= 15.0) {
            const isWet = rainMm >= 0.2 || isFogged || RH >= 94;
            if (isWet) {
                const windFactor = Math.min(2.2, 0.6 + V / 18);
                const rainBoost = rainMm >= 1.5 ? 1.5 : rainMm >= 0.2 ? 1.1 : 0.75;
                wetColdPenalty = parseFloat((1.6 * windFactor * rainBoost).toFixed(1));
            }
        }

        const effectiveFeels = parseFloat((baseFeels - wetColdPenalty).toFixed(1));
        return {
            feelsLike: effectiveFeels,
            dryFeelsLike: parseFloat(baseFeels.toFixed(1)),
            wetColdPenalty,
            isWindChill,
            chillDrop: parseFloat((effectiveFeels - T).toFixed(1))
        };
    }

    // Ước tính độ cao đóng băng 0°C (Freezing Level ASL) từ API ECMWF + nội suy profile thẳng đứng 6 mực áp suất
    function estimateFreezingLevelASL(apiFreezingM, peakElev, peakTemp, profileHourly, idx) {
        if (profileHourly && idx !== null && idx !== undefined) {
            const pts = [];
            PLEVELS.forEach(p => {
                const gh = profileHourly[`geopotential_height_${p}hPa`]?.[idx];
                const t = profileHourly[`temperature_${p}hPa`]?.[idx];
                if (gh != null && t != null) pts.push({ h: gh, t });
            });
            pts.sort((a, b) => a.h - b.h);
            const crossings = [];
            for (let i = 0; i < pts.length - 1; i++) {
                if ((pts[i].t >= 0 && pts[i + 1].t <= 0) || (pts[i].t <= 0 && pts[i + 1].t >= 0)) {
                    const dt = pts[i].t - pts[i + 1].t;
                    const frac = Math.abs(dt) < 0.05 ? 0.5 : pts[i].t / dt;
                    crossings.push(Math.round(pts[i].h + frac * (pts[i + 1].h - pts[i].h)));
                }
            }
            if (crossings.length > 0) {
                return crossings.reduce((best, h) =>
                    Math.abs(h - peakElev) < Math.abs(best - peakElev) ? h : best
                , crossings[0]);
            }
        }
        if (apiFreezingM !== null && apiFreezingM !== undefined && !isNaN(apiFreezingM)) {
            const rawFrz = Math.round(Number(apiFreezingM));
            if (peakTemp <= 0 && rawFrz > peakElev + 120) {
                return Math.round(peakElev + (peakTemp / 6.5) * 1000);
            }
            return rawFrz;
        }
        return Math.round(peakElev + (peakTemp / 6.5) * 1000);
    }

    // Đánh giá Băng giá, Sương muối & Nguy cơ Hạ thân nhiệt (Wet-Cold Hypothermia)
    function evaluateFrostAndIceRisk({ spotName, peakElev, temp, tempMin, windChill, windChillMin, rh, cTot, wind, rainMm = 0, freezingLevelASL }) {
        const sigProfile = getSignatureFrostProfile(spotName);
        const effTemp = Math.min(Number(temp ?? 15), Number(tempMin ?? 15));
        const effWC = Math.min(Number(windChill ?? 15), Number(windChillMin ?? 15));
        const inFreezeZone = freezingLevelASL <= peakElev;
        const isWetCold = (effTemp <= 11 && (rainMm >= 0.3 || rh >= 93) && wind >= 14);

        if (effTemp <= 0 || inFreezeZone) {
            const isRime = (rh ?? 85) >= 85;
            return {
                level: 'ICE_FREEZE',
                shortBadge: isRime ? '❄️ Băng giá ≤ 0°C' : '🧊 Sương muối ≤ 0°C',
                headline: isRime
                    ? `CẢNH BÁO BĂNG GIÁ & ĐÓNG BĂNG (${effTemp}°C)`
                    : `CẢNH BÁO SƯƠNG MUỐI & RÉT ĐÓNG BĂNG (${effTemp}°C)`,
                detail: isRime
                    ? `Nhiệt độ đỉnh hạ tới ${effTemp}°C (cảm giác lạnh ${effWC}°C) kèm ẩm cao ${rh}%, mực 0°C ở ${freezingLevelASL}m. Nguy cơ đóng băng cành cây, băng trơn trên bậc đá/sống núi.`
                    : `Nhiệt độ đỉnh hạ tới ${effTemp}°C (cảm giác lạnh ${effWC}°C), trời quang ban đêm gây bức xạ lạnh mạnh, xuất hiện sương muối trắng và đóng băng vũng nước.`,
                sigProfile,
                badgeClass: 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/50'
            };
        }
        if (effTemp <= 2.5 || effWC <= -1.0) {
            return {
                level: 'FROST_WATCH',
                shortBadge: '🧊 Sương muối & Hạ thân nhiệt',
                headline: `CẢNH BÁO SƯƠNG MUỐI & HẠ THÂN NHIỆT (Đỉnh ${effTemp}°C • Cảm giác ${effWC}°C)`,
                detail: `Nhiệt độ không khí ${effTemp}°C nhưng mặt đá/cỏ ban đêm dễ hạ ≤ 0°C gây sương muối; gió ẩm kéo cảm giác lạnh xuống ${effWC}°C — nguy cơ hạ thân nhiệt cao nếu dừng nghỉ lâu.`,
                sigProfile,
                badgeClass: 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
            };
        }
        if (isWetCold || effTemp <= 6.5 || effWC <= 3.5) {
            return {
                level: 'COLD_ADVISORY',
                shortBadge: isWetCold ? '🌧️ Rét ẩm hạ thân nhiệt' : '🥶 Rét đậm núi cao',
                headline: isWetCold
                    ? `CẢNH BÁO RÉT ẨM HẠ THÂN NHIỆT (Đỉnh ${effTemp}°C • Cảm giác ${effWC}°C)`
                    : `RÉT ĐẬM VÙNG CAO (Đỉnh ${effTemp}°C • Cảm giác ${effWC}°C)`,
                detail: isWetCold
                    ? `Mưa/sương mù ẩm ướt kết hợp gió ${wind} km/h làm cơ thể mất nhiệt nhanh gấp 3–4 lần (cảm giác thực tế ${effWC}°C). Bắt buộc mặc áo khoác chống nước/chắn gió (hardshell) và giữ khô lớp trong.`
                    : `Chưa tới ngưỡng đóng băng (mực 0°C ở ${freezingLevelASL}m) nhưng gió đỉnh núi khiến cảm giác lạnh thực tế chỉ còn ${effWC}°C. Cần áo giữ nhiệt chống gió.`,
                sigProfile,
                badgeClass: 'bg-indigo-500/20 text-indigo-200 border border-indigo-400/40'
            };
        }
        return {
            level: 'NONE',
            shortBadge: '',
            headline: `Nhiệt độ an toàn (Thấp nhất ${effTemp}°C • Cảm giác lạnh ${effWC}°C)`,
            detail: `Không có nguy cơ băng giá hay hạ thân nhiệt (mực đóng băng 0°C ở độ cao ${freezingLevelASL}m, cao hơn đỉnh ${Math.max(0, freezingLevelASL - peakElev)}m).`,
            sigProfile,
            badgeClass: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
        };
    }

    // Đánh giá nguy cơ dông & sét đa tầng: CAPE + tốc độ tăng CAPE + ẩm tầng trung + kích hoạt địa hình
    function evaluateThunderRisk(capeVal, wmoCode = 0, options = {}) {
        const cape = Math.round(Number(capeVal ?? 0));
        const wmo = Number(wmoCode ?? 0);
        const { capeJump3h = 0, rh850 = 75, peakElev = 1500, wind = 10, hr = 14 } = options;

        const isAfternoon = hr >= 11 && hr <= 18;
        const oroTriggerBonus = (peakElev >= 1400 && isAfternoon && wind >= 10 && rh850 >= 78) ? 180 : 0;
        const rapidGrowthBonus = capeJump3h >= 350 ? 220 : capeJump3h >= 180 ? 100 : 0;
        const dryMidPenalty = rh850 < 45 ? -200 : 0;

        const effectiveCape = Math.max(0, cape + oroTriggerBonus + rapidGrowthBonus + dryMidPenalty);

        if (wmo >= 95 || effectiveCape >= 1450) {
            return {
                level: 'EXTREME',
                cape,
                effectiveCape,
                label: 'Nguy hiểm Sét & Dông mạnh',
                shortLabel: `⚡ Dông mạnh (${cape} J/kg)`,
                advice: 'Năng lượng đối lưu cực lớn — nguy cơ sét đánh trực tiếp trên đỉnh trọc và sống núi. Tuyệt đối rời đỉnh trước trưa.',
                badgeClass: 'bg-rose-500/25 text-rose-200 border border-rose-500/50',
                textColor: 'text-rose-400'
            };
        }
        if (effectiveCape >= 520 || (wmo >= 80 && cape >= 280)) {
            return {
                level: 'HIGH',
                cape,
                effectiveCape,
                label: 'Nguy cơ Dông & Sét cao',
                shortLabel: `⚡ Nguy cơ sét (${cape} J/kg)`,
                advice: `Mây đối lưu bùng phát nhanh${capeJump3h >= 180 ? ` (+${capeJump3h} J/kg/3h)` : ''} kết hợp nâng địa hình, dễ kèm mưa dông và sấm sét trên sống núi. Cần hạ độ cao sớm.`,
                badgeClass: 'bg-amber-500/25 text-amber-200 border border-amber-500/50',
                textColor: 'text-amber-300'
            };
        }
        if (effectiveCape >= 180) {
            return {
                level: 'MODERATE',
                cape,
                effectiveCape,
                label: 'Đối lưu trung bình (theo dõi chiều)',
                shortLabel: `🌩️ CAPE ${cape} J/kg`,
                advice: 'Có thể xuất hiện mây vũ tích cục bộ chiều muộn; theo dõi mây đen phát triển nhanh từ phía thung lũng.',
                badgeClass: 'bg-yellow-500/15 text-yellow-200 border border-yellow-500/35',
                textColor: 'text-yellow-300'
            };
        }
        return {
            level: 'LOW',
            cape,
            effectiveCape,
            label: 'Ít nguy cơ dông sét',
            shortLabel: `✅ CAPE ${cape} J/kg`,
            advice: 'Khí quyển ổn định, năng lượng đối lưu thấp, hầu như không có nguy cơ sét đánh.',
            badgeClass: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30',
            textColor: 'text-emerald-400'
        };
    }

    // Tính số giờ ánh sáng ban ngày & giờ cuối nên xuống núi (Turnaround Time) có tính gió giật, sương mù và mưa trơn
    function calcDaylightAndDescent({
        dateStr, lat, lon, peakElev, reliefDrop, ssHorizonAngle = 0,
        capeMax = 0, thunderPeakHour = 15, rain24h = 0, prev24hRain = 0,
        gustMax = 20, isFoggedDay = false
    }) {
        const refDate = new Date(`${dateStr}T12:00:00+07:00`);
        const times = SunCalc.getTimes(refDate, lat, lon);

        const fmtHHMM = (d) => {
            if (!d || isNaN(d.getTime())) return "--:--";
            const vnMs = d.getTime() + 7 * 3600 * 1000;
            const vnD = new Date(vnMs);
            return `${String(vnD.getUTCHours()).padStart(2, '0')}:${String(vnD.getUTCMinutes()).padStart(2, '0')}`;
        };

        const srDate = times.sunrise || new Date(`${dateStr}T06:10:00+07:00`);
        const ssDate = times.sunset || new Date(`${dateStr}T17:25:00+07:00`);
        const duskDate = times.dusk || new Date(ssDate.getTime() + 24 * 60000);

        const daylightMins = Math.max(60, Math.round((ssDate.getTime() - srDate.getTime()) / 60000));
        const dlHrs = Math.floor(daylightMins / 60);
        const dlMins = daylightMins % 60;

        // Hiệu chỉnh mất nắng chiều do dãy núi cao chắn hướng Tây (từ quét 10-mốc DEM)
        const terrainLossMins = ssHorizonAngle > 2.5 ? Math.min(45, Math.round((ssHorizonAngle - 2.0) * 4)) : 0;
        const effectiveSunsetDate = new Date(ssDate.getTime() - terrainLossMins * 60000);

        // Thời gian hạ sơn ước tính từ đỉnh về chân núi/lán nghỉ theo độ cao & độ dốc địa hình
        let baseDescentMins = 90;
        let descentTierLabel = "Núi thấp / Đồi (cơ sở 1h30 hạ sơn)";
        if (peakElev >= 2500 || reliefDrop >= 1400) {
            baseDescentMins = 180;
            descentTierLabel = "Đỉnh cao >2.500m (cơ sở 3h00 hạ sơn)";
        } else if (peakElev >= 1500 || reliefDrop >= 800) {
            baseDescentMins = 120;
            descentTierLabel = "Núi trung bình 1.500–2.500m (cơ sở 2h00 hạ sơn)";
        }

        // Cộng thêm thời gian dự phòng giảm tốc độ do đường trơn ướt, gió giật mạnh hoặc sương mù
        let slowDownMins = 0;
        const slowReasons = [];
        if (rain24h >= 20 || (rain24h + prev24hRain) >= 35) {
            slowDownMins += 30;
            slowReasons.push("đường lầy trơn (+30p)");
        } else if (rain24h >= 8 || prev24hRain >= 15) {
            slowDownMins += 15;
            slowReasons.push("đá rêu ẩm (+15p)");
        }
        if (gustMax >= 45) {
            slowDownMins += 20;
            slowReasons.push(`gió giật ${gustMax}km/h (+20p)`);
        }
        if (isFoggedDay) {
            slowDownMins += 15;
            slowReasons.push("mù tầm nhìn thấp (+15p)");
        }

        const totalDescentMins = baseDescentMins + slowDownMins;
        let safeDescentDate = new Date(effectiveSunsetDate.getTime() - totalDescentMins * 60000);
        let adjustmentNote = `Rời đỉnh trước ${fmtHHMM(safeDescentDate)} để xuống chân núi trước lúc tắt nắng (${fmtHHMM(effectiveSunsetDate)})${slowReasons.length ? ` [đã cộng dự phòng: ${slowReasons.join(', ')}]` : ''}.`;

        // Nếu chiều có dông sét mạnh (CAPE >= 500), đẩy giờ xuống núi sớm trước giờ đỉnh dông ít nhất 60 phút
        if (capeMax >= 500 && thunderPeakHour >= 11 && thunderPeakHour <= 17) {
            const stormCutoffDate = new Date(`${dateStr}T${String(Math.max(10, thunderPeakHour - 1)).padStart(2, '0')}:00:00+07:00`);
            if (stormCutoffDate.getTime() < safeDescentDate.getTime()) {
                safeDescentDate = stormCutoffDate;
                adjustmentNote = `⚠️ Đẩy sớm do nguy cơ dông/sét chiều lúc ${String(thunderPeakHour).padStart(2, '0')}:00 (CAPE ${capeMax} J/kg) — nên rời sống núi trước ${fmtHHMM(safeDescentDate)}.`;
            }
        }

        const forestDarkDate = new Date(effectiveSunsetDate.getTime() - 25 * 60000);

        return {
            srStr: fmtHHMM(srDate),
            ssStr: fmtHHMM(ssDate),
            effectiveSsStr: fmtHHMM(effectiveSunsetDate),
            forestDarkStr: fmtHHMM(forestDarkDate),
            civilDuskStr: fmtHHMM(duskDate),
            daylightMins,
            daylightShort: `${dlHrs}h${String(dlMins).padStart(2, '0')}p`,
            daylightLong: `${dlHrs} giờ ${dlMins} phút`,
            terrainLossMins,
            descentMins: totalDescentMins,
            descentTierLabel,
            safeDescentStr: fmtHHMM(safeDescentDate),
            adjustmentNote
        };
    }

    function updateOverviewTrekAlertBanner(today) {
        const banner = document.getElementById('trek-alert-banner');
        const iconEl = document.getElementById('trek-alert-icon');
        const textEl = document.getElementById('trek-alert-text');
        if (!banner || !today) return;

        const alerts = [];
        if (today.frostRisk.level === 'ICE_FREEZE') {
            alerts.push(`<strong>${today.frostRisk.shortBadge}</strong>: Đỉnh hạ tới <strong>${today.tempMin}°C</strong> (Cảm giác <strong>${today.windChillMin}°C</strong>), mực 0°C ở <strong>${today.freezingLevelMin}m</strong>.`);
        } else if (today.frostRisk.level === 'FROST_WATCH' || today.frostRisk.level === 'COLD_ADVISORY') {
            alerts.push(`<strong>${today.frostRisk.shortBadge}</strong>: Đỉnh <strong>${today.tempMin}°C</strong>, cảm giác lạnh <strong>${today.windChillMin}°C</strong>.`);
        } else if (today.frostRisk.sigProfile) {
            alerts.push(`<strong>🏔️ Lưu ý địa hình (${currentSpot.short})</strong>: Đỉnh thấp nhất <strong>${today.tempMin}°C</strong> (Cảm giác <strong>${today.windChillMin}°C</strong>), mực 0°C ở <strong>${today.freezingLevelMin}m</strong>.`);
        }

        if (today.capeMax >= 500) {
            alerts.push(`<strong>⚡ Dông & Sét (CAPE ${today.capeMax} J/kg)</strong> lúc ~${String(today.thunderPeakHour).padStart(2, '0')}:00 — xuống núi trước <strong>${today.daylightInfo.safeDescentStr}</strong>.`);
        }
        if (today.rain48h >= 40 || today.rain24h >= 25) {
            alerts.push(`<strong>🌧️ Mưa lớn tích lũy</strong>: 24h tới <strong>${today.rain24h}mm</strong> • 48h tới <strong>${today.rain48h}mm</strong> (đường trơn, suối dâng).`);
        }

        if (alerts.length > 0) {
            banner.classList.remove('hidden');
            const isSevere = today.frostRisk.level === 'ICE_FREEZE' || today.capeMax >= 1500 || today.rain24h >= 40;
            banner.className = isSevere
                ? "rounded-xl px-3 py-2 bg-rose-950/80 border border-rose-500/55 text-[11px] text-rose-100 flex items-start gap-2"
                : "rounded-xl px-3 py-2 bg-amber-950/70 border border-amber-500/45 text-[11px] text-amber-100 flex items-start gap-2";
            iconEl.className = today.frostRisk.level === 'ICE_FREEZE'
                ? "fa-solid fa-snowflake text-cyan-300 mt-0.5"
                : today.capeMax >= 500
                    ? "fa-solid fa-bolt text-amber-300 mt-0.5"
                    : "fa-solid fa-person-hiking text-amber-300 mt-0.5";
            textEl.innerHTML = alerts.join(' ');
        } else {
            banner.classList.add('hidden');
        }
    }

    function build7DaysFromECMWFPrimary(batchRes) {
        const [peakD, valD, eastMidD, eastFarD, westMidD, westFarD] = batchRes;
        const h = peakD.hourly;
        const d = peakD.daily;
        const gridElev = currentSpot.modelGridElevation || currentSpot.elevation;

        weatherDaysCache = [];
        const rawDaysList = [];
        const totalHourlySlots = Array.isArray(h?.time) ? h.time.length : 0;
        const totalDailySlots = Array.isArray(d?.time) ? d.time.length : 0;
        const actualForecastDays = Math.min(10, Math.floor(totalHourlySlots / 24), totalDailySlots);
        for (let dayIdx = 0; dayIdx < actualForecastDays; dayIdx++) {
            const srTimeRaw = d.sunrise?.[dayIdx] || `${d.time[dayIdx]}T06:15`;
            const ssTimeRaw = d.sunset?.[dayIdx] || `${d.time[dayIdx]}T17:25`;
            const srHourExact = parseHourFromIsoTime(srTimeRaw, 6);
            const ssHourExact = parseHourFromIsoTime(ssTimeRaw, 17);

            const srIdx = dayIdx * 24 + srHourExact;
            const noonIdx = dayIdx * 24 + 13;
            const ssIdx = dayIdx * 24 + ssHourExact;
            const nightIdx = dayIdx * 24 + 22;

            const rawTemp = h.temperature_2m[srIdx] ?? 15;
            const rawDew = h.dew_point_2m[srIdx] ?? 13;
            const corrected = applyLapseRateCorrection(rawTemp, rawDew, gridElev, currentSpot.elevation, h, srIdx);

            const wmoCode = d.weather_code?.[dayIdx] ?? h.weather_code?.[noonIdx] ?? 1;
            const rainProb = Math.round(d.precipitation_probability_max?.[dayIdx] ?? h.precipitation_probability?.[noonIdx] ?? 0);
            const rainMm = parseFloat(Number(d.precipitation_sum?.[dayIdx] ?? 0).toFixed(1));
            const uvMax = parseFloat(Number(d.uv_index_max?.[dayIdx] ?? 5).toFixed(1));
            const pressureHpa = Math.round(h.surface_pressure?.[srIdx] || 1012);
            const windDirDeg = Math.round(h.wind_direction_10m?.[srIdx] || 45);

            const hourly24 = [];
            const rawTemps24 = [];
            for (let hr = 0; hr < 24; hr++) {
                const idx = dayIdx * 24 + hr;
                const tRaw = h.temperature_2m[idx] ?? rawTemp;
                const dRaw = h.dew_point_2m[idx] ?? rawDew;
                rawTemps24.push(tRaw);
                const corr = applyLapseRateCorrection(tRaw, dRaw, gridElev, currentSpot.elevation, h, idx);
                const wCode = Math.round(h.weather_code?.[idx] ?? 1);
                const cTot = Math.round(h.cloud_cover?.[idx] ?? 0);
                const cLowH = Math.round(h.cloud_cover_low?.[idx] ?? 0);
                const cMidH = Math.round(h.cloud_cover_mid?.[idx] ?? 0);
                const cHighH = Math.round(h.cloud_cover_high?.[idx] ?? 0);
                const rhH = Math.round(h.relative_humidity_2m?.[idx] ?? 80);
                const windH = Math.round(h.wind_speed_10m?.[idx] ?? 8);
                const gustH = Math.round(h.wind_gusts_10m?.[idx] ?? windH * 1.4);
                const wDirH = Math.round(h.wind_direction_10m?.[idx] ?? windDirDeg);
                const visKmH = parseFloat(((h.visibility?.[idx] ?? 10000) / 1000).toFixed(1));
                const rProbH = Math.round(h.precipitation_probability?.[idx] ?? 0);
                const rMmH = parseFloat((h.precipitation?.[idx] ?? 0).toFixed(1));

                const vTH = valD.hourly.temperature_2m?.[idx] ?? tRaw;
                const vDH = valD.hourly.dew_point_2m?.[idx] ?? dRaw;
                const vCLowH = Math.round(valD.hourly.cloud_cover_low?.[idx] ?? cLowH);
                const t850 = h.temperature_850hPa?.[idx] ?? null;
                const t925 = h.temperature_925hPa?.[idx] ?? null;
                const gh850 = h.geopotential_height_850hPa?.[idx] != null ? Math.round(h.geopotential_height_850hPa[idx]) : null;

                const corrPeakRH = Math.round(relHumFromDew(corr.adjTemp, corr.adjDew));
                const prev12hRain = calcPrevWindowRain(h.precipitation, idx, 12);

                const cloudMetrics = calculateUnifiedCloudSeaMetrics({
                    peakElev: currentSpot.elevation,
                    gridElev,
                    valleyElev: currentSpot.valleyElevation,
                    vTemp: vTH,
                    vDew: vDH,
                    vCLow: vCLowH,
                    peakTemp: corr.adjTemp,
                    peakDew: corr.adjDew,
                    peakRH: corrPeakRH,
                    cLow: cLowH,
                    cMid: cMidH,
                    cHigh: cHighH,
                    wind: windH,
                    windDirDeg: wDirH,
                    windAspect: currentSpot.windAspect,
                    topoType: currentSpot.topoType,
                    visKm: visKmH,
                    rainMm: rMmH,
                    prevRainMm: prev12hRain,
                    wmoCode: wCode,
                    solarHour: hr,
                    t850, t925, gh850,
                    profileSrc: { hourly: h, idx }
                });

                const summitAtm = resolveSummitAtmosphere({
                    peakElev: currentSpot.elevation,
                    gridElev,
                    rawVisKm: visKmH,
                    rawWmoCode: wCode,
                    peakTemp: corr.adjTemp,
                    peakDew: corr.adjDew,
                    peakRH: corrPeakRH,
                    cLow: cLowH,
                    cMid: cMidH,
                    cHigh: cHighH,
                    rainMm: rMmH,
                    isNight: hr < srHourExact || hr >= ssHourExact,
                    cloudMetrics
                });
                const effVisKmH = summitAtm.visKm;
                const effWmoCodeH = summitAtm.wmoCode;
                const fogRisk = summitAtm.fogRisk;

                // Hiệu chỉnh gió đỉnh cao > 350m so với ô lưới thung lũng từ profile áp suất
                const elevGapH = currentSpot.elevation - gridElev;
                const effWindH = (elevGapH > 350 && cloudMetrics.peakFreeWS !== null)
                    ? Math.round(Math.max(windH, Math.min(cloudMetrics.peakFreeWS * 1.15, 0.55 * windH + 0.45 * cloudMetrics.peakFreeWS)))
                    : windH;
                const effGustH = Math.max(gustH, Math.round(effWindH * 1.38));

                const solarFactor = (hr >= 6 && hr <= 18) ? Math.sin(((hr - 6) / 12) * Math.PI) : 0;
                const uvHr = parseFloat((uvMax * solarFactor * (1 - cTot * 0.005)).toFixed(1));

                // Chỉ số Trekking theo giờ: Wind Chill + Wet-Cold, CAPE đa tầng, Độ cao đóng băng 0°C, Mưa tích lũy 24/48h
                const wcObj = calcWindChillAndApparent(corr.adjTemp, effWindH, corrPeakRH, rMmH, cloudMetrics.isPeakFoggedIn);
                const wcGustObj = calcWindChillAndApparent(corr.adjTemp, effGustH, corrPeakRH, rMmH, cloudMetrics.isPeakFoggedIn);
                const capeH = Math.round(h.cape?.[idx] ?? 0);
                const capePrev3 = idx >= 3 ? Math.round(h.cape?.[idx - 3] ?? capeH) : capeH;
                const capeJump3h = Math.max(0, capeH - capePrev3);
                const rh850H = Math.round(h.relative_humidity_850hPa?.[idx] ?? rhH);
                const freezingLevelH = estimateFreezingLevelASL(
                    h.freezing_level_height?.[idx],
                    currentSpot.elevation,
                    corr.adjTemp,
                    h,
                    idx
                );
                let rainNext24 = 0, rainNext48 = 0;
                const totalHrsAvail = Array.isArray(h.precipitation) ? h.precipitation.length : 0;
                for (let k = idx; k < Math.min(totalHrsAvail, idx + 48); k++) {
                    const pVal = Number(h.precipitation[k] ?? 0);
                    if (k < idx + 24) rainNext24 += pVal;
                    rainNext48 += pVal;
                }

                hourly24.push({
                    hr,
                    timeStr: `${String(hr).padStart(2, '0')}:00`,
                    temp: corr.adjTemp,
                    windChill: wcObj.feelsLike,
                    windChillGust: wcGustObj.feelsLike,
                    isWindChill: wcObj.isWindChill,
                    chillDrop: wcObj.chillDrop,
                    dew: corr.adjDew,
                    rh: corrPeakRH,
                    rawGridRh: rhH,
                    wind: effWindH,
                    gust: effGustH,
                    windDirDeg: wDirH,
                    windDirText: degToCompassVN(wDirH),
                    cTot, cLow: cLowH, cMid: cMidH, cHigh: cHighH,
                    vTemp: parseFloat(vTH.toFixed(1)),
                    vDew: parseFloat(vDH.toFixed(1)),
                    vCLow: vCLowH,
                    visKm: effVisKmH,
                    rawGridVisKm: visKmH,
                    gridBiasCorrected: summitAtm.gridBiasCorrected,
                    rainProb: rProbH,
                    rainMm: rMmH,
                    rainNext24: parseFloat(rainNext24.toFixed(1)),
                    rainNext48: parseFloat(rainNext48.toFixed(1)),
                    cape: capeH,
                    thunderRisk: evaluateThunderRisk(capeH, effWmoCodeH, {
                        capeJump3h,
                        rh850: rh850H,
                        peakElev: currentSpot.elevation,
                        wind: effWindH,
                        hr
                    }),
                    freezingLevelASL: freezingLevelH,
                    fogRisk,
                    uv: uvHr,
                    cloudBaseASL: cloudMetrics.cloudBaseASL,
                    cloudSeaScore: cloudMetrics.cloudSeaScore,
                    cloudMetrics,
                    t850: t850 != null ? parseFloat(t850.toFixed(1)) : null,
                    t925: t925 != null ? parseFloat(t925.toFixed(1)) : null,
                    actualTempDelta: cloudMetrics.actualTempDelta,
                    actualLapseRate: cloudMetrics.actualLapseRate,
                    inversionStrength: cloudMetrics.inversionStrength,
                    inversionBonus: cloudMetrics.inversionBonus,
                    wmoCode: effWmoCodeH,
                    rawWmoCode: wCode,
                    wmo: summitAtm.wmo
                });
            }

            const srSlot = hourly24[srHourExact] || hourly24[6];
            const ssSlot = hourly24[ssHourExact] || hourly24[17];
            const noonSlot = hourly24[13] || srSlot;

            const srTimePart = (srTimeRaw.split('T')[1] || '06:15').split(':');
            const srMin = parseInt(srTimePart[1] || '15', 10) || 0;
            const ssTimePart = (ssTimeRaw.split('T')[1] || '17:25').split(':');
            const ssMin = parseInt(ssTimePart[1] || '25', 10) || 0;

            const preSrHr = Math.max(0, srHourExact - 1);
            const preSrIdx = dayIdx * 24 + preSrHr;
            const preSrSlot = hourly24[preSrHr] || srSlot;
            const wPreSr = srMin < 30 ? 0.45 : 0.55;
            const wAtSr = 1 - wPreSr;

            const preSsHr = Math.max(0, ssHourExact - 1);
            const preSsIdx = dayIdx * 24 + preSsHr;
            const preSsSlot = hourly24[preSsHr] || ssSlot;
            const wPreSs = ssMin < 30 ? 0.55 : 0.45;
            const wAtSs = 1 - wPreSs;

            const rh = srSlot?.rh ?? Math.round(h.relative_humidity_2m?.[srIdx] ?? 80);
            const cLow = Math.round(h.cloud_cover_low?.[srIdx] ?? 0);
            const cMid = Math.round(h.cloud_cover_mid?.[srIdx] ?? 0);
            const cHigh = Math.round(h.cloud_cover_high?.[srIdx] ?? 0);
            const cTot = Math.round(h.cloud_cover?.[srIdx] ?? 0);
            const wind = srSlot?.wind ?? Math.round(h.wind_speed_10m?.[srIdx] ?? 8);
            const visKm = srSlot?.visKm ?? parseFloat(((h.visibility?.[srIdx] ?? 10000) / 1000).toFixed(1));

            // Cửa sổ quang học ráng bình minh (trước & trong bình minh ~30-45 phút)
            const srCLow = Math.round((preSrSlot?.cLow ?? cLow) * wPreSr + (srSlot?.cLow ?? cLow) * wAtSr);
            const srCMid = Math.round((preSrSlot?.cMid ?? cMid) * wPreSr + (srSlot?.cMid ?? cMid) * wAtSr);
            const srCHigh = Math.round((preSrSlot?.cHigh ?? cHigh) * wPreSr + (srSlot?.cHigh ?? cHigh) * wAtSr);
            const srCTot = Math.round((preSrSlot?.cTot ?? cTot) * wPreSr + (srSlot?.cTot ?? cTot) * wAtSr);
            const srVisKm = parseFloat(((preSrSlot?.visKm ?? visKm) * wPreSr + (srSlot?.visKm ?? visKm) * wAtSr).toFixed(1));
            const srIsFoggedIn = Boolean(srSlot?.cloudMetrics?.isPeakFoggedIn);

            const vTemp = valD.hourly.temperature_2m?.[srIdx] ?? rawTemp;
            const vDew = valD.hourly.dew_point_2m?.[srIdx] ?? rawDew;
            const vCLow = Math.round(valD.hourly.cloud_cover_low?.[srIdx] ?? cLow);

            // Tổ hợp mây chắn chân trời tại 2 mốc quang học (80km & 160km) quét theo cửa sổ ráng bình minh/hoàng hôn
            const eastBlockPre = calcOpticalHorizonBlock(eastMidD.hourly, eastFarD.hourly, preSrIdx, currentSpot.elevation);
            const eastBlockAt = calcOpticalHorizonBlock(eastMidD.hourly, eastFarD.hourly, srIdx, currentSpot.elevation);
            const eastBlockVal = Math.round(eastBlockPre * wPreSr + eastBlockAt * wAtSr);

            const westBlockPre = calcOpticalHorizonBlock(westMidD.hourly, westFarD.hourly, preSsIdx, currentSpot.elevation);
            const westBlockAt = calcOpticalHorizonBlock(westMidD.hourly, westFarD.hourly, ssIdx, currentSpot.elevation);
            const westBlockVal = Math.round(westBlockPre * wPreSs + westBlockAt * wAtSs);

            // Cửa sổ quang học ráng hoàng hôn (giờ vàng trước & lúc mặt trời lặn)
            const rawSsCTot = Math.round(h.cloud_cover?.[ssIdx] ?? 0);
            const rawSsCHigh = Math.round(h.cloud_cover_high?.[ssIdx] ?? 0);
            const rawSsCMid = Math.round(h.cloud_cover_mid?.[ssIdx] ?? 0);
            const rawSsCLow = Math.round(h.cloud_cover_low?.[ssIdx] ?? 0);
            const rawSsVisKm = ssSlot?.visKm ?? ((h.visibility?.[ssIdx] ?? 10000) / 1000);

            const ssCTot = Math.round((preSsSlot?.cTot ?? rawSsCTot) * wPreSs + (ssSlot?.cTot ?? rawSsCTot) * wAtSs);
            const ssCHigh = Math.round((preSsSlot?.cHigh ?? rawSsCHigh) * wPreSs + (ssSlot?.cHigh ?? rawSsCHigh) * wAtSs);
            const ssCMid = Math.round((preSsSlot?.cMid ?? rawSsCMid) * wPreSs + (ssSlot?.cMid ?? rawSsCMid) * wAtSs);
            const ssCLow = Math.round((preSsSlot?.cLow ?? rawSsCLow) * wPreSs + (ssSlot?.cLow ?? rawSsCLow) * wAtSs);
            const ssVisKm = parseFloat(((preSsSlot?.visKm ?? rawSsVisKm) * wPreSs + (ssSlot?.visKm ?? rawSsVisKm) * wAtSs).toFixed(1));
            const ssIsFoggedIn = Boolean(ssSlot?.cloudMetrics?.isPeakFoggedIn);
            const nightCloud = Math.round(h.cloud_cover?.[nightIdx] ?? 0);

            const dayStartIdx = dayIdx * 24;
            let sum24 = 0, sum48 = 0, prev24 = 0;
            const totalHrs = Array.isArray(h.precipitation) ? h.precipitation.length : 0;
            for (let k = dayStartIdx; k < Math.min(totalHrs, dayStartIdx + 48); k++) {
                const pv = Number(h.precipitation[k] ?? 0);
                if (k < dayStartIdx + 24) sum24 += pv;
                sum48 += pv;
            }
            if (dayIdx > 0) {
                for (let k = (dayIdx - 1) * 24; k < dayStartIdx; k++) {
                    prev24 += Number(h.precipitation?.[k] ?? 0);
                }
            }
            const rain24h = parseFloat(Math.max(rainMm, sum24).toFixed(1));
            const rain48h = parseFloat(sum48.toFixed(1));
            const prev24hRain = parseFloat(prev24.toFixed(1));

            const rawTMax = d.temperature_2m_max?.[dayIdx] ?? Math.max(...rawTemps24);
            const rawTMin = d.temperature_2m_min?.[dayIdx] ?? Math.min(...rawTemps24);
            const rawHrMax = Math.max(...rawTemps24);
            const rawHrMin = Math.min(...rawTemps24);
            const corrHrMax = Math.max(...hourly24.map(x => x.temp));
            const corrHrMin = Math.min(...hourly24.map(x => x.temp));
            const tempMax = parseFloat((corrHrMax + Math.max(0, rawTMax - rawHrMax)).toFixed(1));
            const tempMin = parseFloat((corrHrMin + Math.min(0, rawTMin - rawHrMin)).toFixed(1));

            rawDaysList.push({
                dayIdx, dateStr: d.time[dayIdx],
                rain24h, rain48h, prev24hRain,
                srHourExact, ssHourExact,
                srTime: srTimeRaw.split('T')[1],
                ssTime: ssTimeRaw.split('T')[1],
                temp: corrected.adjTemp,
                tempMax, tempMin,
                dew: corrected.adjDew,
                lapseShift: corrected.lapseShift,
                gridElev,
                wmoCode: ((wmoCode === 45 || wmoCode === 48) && noonSlot && !noonSlot.cloudMetrics?.isPeakFoggedIn) ? noonSlot.wmoCode : wmoCode,
                wmoInfo: ((wmoCode === 45 || wmoCode === 48) && noonSlot && !noonSlot.cloudMetrics?.isPeakFoggedIn) ? noonSlot.wmo : decodeWMOCode(wmoCode),
                rainProb, rainMm, uvMax, pressureHpa,
                windDirDeg,
                windDirText: degToCompassVN(windDirDeg),
                hourly24,
                rh, visKm, ssVisKm,
                cTot, cLow, cMid, cHigh, wind,
                vTemp, vDew, vCLow,
                t850: h.temperature_850hPa?.[srIdx] ?? null,
                t925: h.temperature_925hPa?.[srIdx] ?? null,
                gh850: h.geopotential_height_850hPa?.[srIdx] != null ? Math.round(h.geopotential_height_850hPa[srIdx]) : null,
                eastBlock: eastBlockVal,
                westBlock: westBlockVal,
                isRain48Partial: (totalHrs - dayStartIdx) < 48,
                srCTot, srCHigh, srCMid, srCLow, srVisKm, srIsFoggedIn,
                ssCTot, ssCHigh, ssCMid, ssCLow, ssVisKm, ssIsFoggedIn, nightCloud
            });
        }
        for (let idxDay = 0; idxDay < rawDaysList.length; idxDay++) {
            const nextHourly = rawDaysList[idxDay + 1]?.hourly24 || null;
            weatherDaysCache.push(computeDayScores(rawDaysList[idxDay], nextHourly));
        }
    }

    function calcNightStargazingMetrics(raw, nextDayHourly24, bortleVal = 3.5, lat = 21.3, lon = 104.4) {
        const dateBase = new Date(`${raw.dateStr}T00:00:00+07:00`);
        const moonIllum = SunCalc.getMoonIllumination(new Date(`${raw.dateStr}T23:00:00+07:00`));
        const moonFrac = Math.max(0, Math.min(1, moonIllum.fraction ?? 0));

        // Quét cửa sổ đêm thực tế từ 20:00 tối hôm nay đến 04:00 rạng sáng hôm sau
        const nightOffsets = [20, 21, 22, 23, 24, 25, 26, 27, 28];
        const slotScores = [];

        for (const off of nightOffsets) {
            const dayOffset = Math.floor(off / 24);
            const hrOfDay = off % 24;
            const tObj = new Date(dateBase.getTime() + off * 3600 * 1000);

            const sunAltDeg = SunCalc.getPosition(tObj, lat, lon).altitude * 180 / Math.PI;
            if (sunAltDeg > -12) continue;

            let hSlot = null;
            if (dayOffset === 0 && Array.isArray(raw.hourly24)) {
                hSlot = raw.hourly24[hrOfDay] || null;
            } else if (dayOffset === 1 && Array.isArray(nextDayHourly24)) {
                hSlot = nextDayHourly24[hrOfDay] || null;
            }

            const cTot = hSlot ? hSlot.cTot : (raw.nightCloud ?? 50);
            const cLow = hSlot ? hSlot.cLow : Math.round(cTot * 0.4);
            const cMid = hSlot ? hSlot.cMid : Math.round(cTot * 0.4);
            const cHigh = hSlot ? hSlot.cHigh : Math.round(cTot * 0.4);
            const fogRisk = hSlot ? (hSlot.fogRisk ?? 0) : 0;
            const visKm = hSlot ? (hSlot.visKm ?? 10) : 10;
            const rh = hSlot ? (hSlot.rh ?? 80) : 80;

            // Mây tầng thấp/trung cản sao mạnh hơn mây mỏng tầng cao
            const effCloud = Math.min(100, Math.max(
                cTot * 0.85,
                cLow * 1.0 + cMid * 0.85 + cHigh * 0.35
            ));

            // 1. Độ thoáng mây (0 - 50đ)
            const clearSkyPts = effCloud >= 88
                ? Math.max(0, (100 - effCloud) * 0.4)
                : 50 * Math.pow(clamp01(1 - effCloud / 100), 1.15);

            // 2. Độ tối Bortle (0 - 25đ)
            const bortlePts = 25 * clamp01((9.0 - Number(bortleVal || 4)) / 8.0);

            // 3. Độ ít chói của Mặt Trăng (0 - 15đ)
            const moonPos = SunCalc.getMoonPosition(tObj, lat, lon);
            const moonAltDeg = moonPos.altitude * 180 / Math.PI;
            let moonGlare = 0;
            if (moonAltDeg > 0) {
                const altFactor = clamp01(moonAltDeg / 25);
                const cloudShield = 1 - 0.65 * clamp01(effCloud / 100);
                moonGlare = moonFrac * altFactor * cloudShield;
            }
            const moonPts = 15 * (1 - moonGlare);

            // 4. Độ trong trẻo khí quyển / sương mù đỉnh / độ ẩm (0 - 10đ)
            const fogPen = clamp01(fogRisk / 80) * 6;
            const visPen = visKm < 5 ? clamp01((5 - visKm) / 4) * 3 : 0;
            const humPen = rh >= 94 ? ((rh - 93) / 7) * 2 : 0;
            const clarityPts = Math.max(0, 10 - (fogPen + visPen + humPen));

            const total = Math.round(clearSkyPts + bortlePts + moonPts + clarityPts);
            slotScores.push({
                hr: hrOfDay,
                dayOffset,
                hrLabel: `${String(hrOfDay).padStart(2, '0')}:00`,
                score: Math.min(99, Math.max(2, total)),
                effCloud: Math.round(effCloud),
                moonAltDeg: parseFloat(moonAltDeg.toFixed(1)),
                fogRisk
            });
        }

        if (!slotScores.length) {
            return {
                stargazingScore: 15,
                bestHour: 23,
                bestHourLabel: "23:00",
                bestAstroIsNextDay: false,
                bestEveningHour: 23,
                avgNightCloud: raw.nightCloud ?? 50,
                ratingLabel: "Chưa đủ dữ liệu đêm",
                moonPct: Math.round(moonFrac * 100)
            };
        }

        // Trung bình 3 mốc giờ đẹp nhất trong đêm
        const sorted = [...slotScores].sort((a, b) => b.score - a.score);
        const eveningSlots = slotScores.filter(s => s.dayOffset === 0).sort((a, b) => b.score - a.score);
        const topSlice = sorted.slice(0, Math.min(3, sorted.length));
        const stargazingScore = Math.round(topSlice.reduce((s, x) => s + x.score, 0) / topSlice.length);
        const avgNightCloud = Math.round(slotScores.reduce((s, x) => s + x.effCloud, 0) / slotScores.length);

        let ratingLabel = "Kém (nhiều mây / sương)";
        if (stargazingScore >= 75) ratingLabel = "Rất đẹp (trời quang, ít nhiễu)";
        else if (stargazingScore >= 55) ratingLabel = "Khá tốt (ngắm sao rõ)";
        else if (stargazingScore >= 35) ratingLabel = "Trung bình (có mây/trăng xen kẽ)";

        return {
            stargazingScore,
            bestHour: sorted[0].hr,
            bestHourLabel: sorted[0].hrLabel,
            bestAstroIsNextDay: sorted[0].dayOffset === 1,
            bestEveningHour: eveningSlots[0]?.hr ?? 23,
            avgNightCloud,
            ratingLabel,
            moonPct: Math.round(moonFrac * 100)
        };
    }

    function computeDayScores(raw, nextDayHourly24 = null) {
        const morningEndHr = getMorningEndHr(raw.srHourExact);
        let bestMorningSlot = raw.hourly24[raw.srHourExact] || raw.hourly24[6];
        for (let hr = 4; hr <= morningEndHr; hr++) {
            const slot = raw.hourly24[hr];
            if (slot && slot.cloudSeaScore > (bestMorningSlot?.cloudSeaScore ?? -1)) {
                bestMorningSlot = slot;
            }
        }
        const dayCloudMetrics = (bestMorningSlot && bestMorningSlot.cloudMetrics) ? bestMorningSlot.cloudMetrics : calculateUnifiedCloudSeaMetrics({
            peakElev: currentSpot.elevation,
            gridElev: raw.gridElev || currentSpot.elevation,
            valleyElev: currentSpot.valleyElevation,
            vTemp: raw.vTemp,
            vDew: raw.vDew,
            vCLow: raw.vCLow,
            peakTemp: raw.temp,
            peakDew: raw.dew,
            peakRH: raw.rh,
            cLow: raw.cLow,
            cMid: raw.cMid,
            cHigh: raw.cHigh,
            wind: raw.wind,
            windDirDeg: raw.windDirDeg,
            windAspect: currentSpot.windAspect,
            topoType: currentSpot.topoType,
            visKm: raw.visKm,
            rainMm: raw.rainMm,
            wmoCode: raw.wmoCode,
            t850: raw.t850,
            t925: raw.t925,
            gh850: raw.gh850
        });

        let peakWindowHour = raw.srHourExact ?? 6;
        let maxHourCloudScore = -1;
        let bestNightSlot = null;

        const isGoldenHour = (hr) => (hr >= 4 && hr <= 10) || (hr >= 16 && hr <= 19);
        raw.hourly24.forEach(s => {
            if (isGoldenHour(s.hr) && s.cloudSeaScore > maxHourCloudScore) {
                maxHourCloudScore = s.cloudSeaScore;
                peakWindowHour = s.hr;
            }
            if ((s.hr <= 4 || s.hr >= 20) && (!bestNightSlot || s.cloudSeaScore > bestNightSlot.cloudSeaScore)) {
                bestNightSlot = s;
            }
        });

        const fmtWindowParts = (slots) => {
            const morning = slots.filter(s => s.hr >= 4 && s.hr <= 10).map(s => `${String(s.hr).padStart(2, '0')}h`);
            const evening = slots.filter(s => s.hr >= 16 && s.hr <= 19).map(s => `${String(s.hr).padStart(2, '0')}h`);
            const parts = [];
            if (morning.length > 0) parts.push(`Sáng ${morning.join(', ')}`);
            if (evening.length > 0) parts.push(`Chiều ${evening.join(', ')}`);
            return parts.join(' • ');
        };

        const goodHrs = raw.hourly24.filter(slot => slot.cloudSeaScore >= 60 && isGoldenHour(slot.hr));
        const modHrs = raw.hourly24.filter(slot => slot.cloudSeaScore >= 35 && isGoldenHour(slot.hr));
        let bestCloudWindowLabel = `Không có khung giờ biển mây rõ rệt (Đỉnh ${String(peakWindowHour).padStart(2, '0')}:00 • ${maxHourCloudScore}%)`;

        if (goodHrs.length > 0) {
            bestCloudWindowLabel = `Biển mây: ${fmtWindowParts(goodHrs)} (Đỉnh ${String(peakWindowHour).padStart(2, '0')}:00 • ${maxHourCloudScore}%)`;
        } else if (modHrs.length > 0) {
            bestCloudWindowLabel = `Mây luồn / sương nhẹ: ${fmtWindowParts(modHrs)} (Đỉnh ${String(peakWindowHour).padStart(2, '0')}:00 • ${maxHourCloudScore}%)`;
        }

        // Nhãn hiển thị trên thẻ 7 ngày phản ánh đúng thời điểm xuất hiện biển mây (Sáng vs Đêm)
        let cardCloudType = dayCloudMetrics.cloudType;
        let cardCloudBadgeColor = dayCloudMetrics.cloudBadgeColor;
        if (cardCloudType !== "Biển mây" && cardCloudType !== "Mây luồn" && bestNightSlot && bestNightSlot.cloudSeaScore >= 60) {
            cardCloudType = "Biển mây (Đêm)";
            cardCloudBadgeColor = "bg-indigo-500/20 text-indigo-300 border border-indigo-500/40";
        }

        const peakSlot = raw.hourly24[peakWindowHour] || raw.hourly24[6];
        const srTerrainPenalty = (currentSpot.srHorizonAngle || 0) > 2.5 ? Math.min(35, Math.round((currentSpot.srHorizonAngle - 2.5) * 6)) : 0;
        const ssTerrainPenalty = (currentSpot.ssHorizonAngle || 0) > 2.5 ? Math.min(35, Math.round((currentSpot.ssHorizonAngle - 2.5) * 6)) : 0;

        const srCLow = raw.srCLow ?? raw.cLow;
        const srCMid = raw.srCMid ?? raw.cMid;
        const srCHigh = raw.srCHigh ?? raw.cHigh;
        const srCTot = raw.srCTot ?? raw.cTot;
        const srVisKm = raw.srVisKm ?? raw.visKm;
        const srIsFoggedIn = raw.srIsFoggedIn ?? Boolean(raw.hourly24?.[raw.srHourExact]?.cloudMetrics?.isPeakFoggedIn);

        const srCloudMetrics = raw.hourly24?.[raw.srHourExact]?.cloudMetrics || dayCloudMetrics;
        const srCloudTopASL = srCloudMetrics?.cloudTopASL ?? null;
        const isPeakAboveSrCloudSea = !srIsFoggedIn && (srCloudTopASL !== null && srCloudTopASL < currentSpot.elevation - 50);

        const isSrBlockedByLowCloud = isPeakAboveSrCloudSea
            ? false
            : currentSpot.elevation < 1200
                ? srCLow >= 75
                : currentSpot.elevation < 2000
                    ? srCLow >= 92
                    : false;
        let sunriseScore = 0;
        if (srIsFoggedIn || isSrBlockedByLowCloud || srVisKm <= 2.5 || raw.eastBlock >= 75) {
            sunriseScore = 0;
        } else if (srCTot >= 90 && srCMid >= 70) {
            sunriseScore = Math.max(2, Math.round((100 - srCTot) * 0.55));
        } else {
            const idealCloudBonus = srCHigh >= 20 && srCHigh <= 75 ? srCHigh * 0.65 : srCHigh * 0.3;
            const idealMidBonus = srCMid >= 15 && srCMid <= 65 ? srCMid * 0.45 : srCMid * 0.15;
            const lowCloudPenalty = isPeakAboveSrCloudSea
                ? srCLow * 0.05
                : currentSpot.elevation >= 2000 ? srCLow * 0.08 : currentSpot.elevation >= 1200 ? srCLow * 0.25 : srCLow * 0.55;
            sunriseScore = Math.round(Math.max(2, Math.min(95, idealCloudBonus + idealMidBonus + (100 - raw.eastBlock) * 0.38 - lowCloudPenalty - srTerrainPenalty)));
        }

        let sunsetScore = 0;
        const ssCLow = raw.ssCLow ?? 0;
        const ssCMid = raw.ssCMid ?? 0;
        const ssCHigh = raw.ssCHigh ?? 0;
        const ssCTot = raw.ssCTot ?? Math.max(ssCLow, ssCMid, ssCHigh);
        const ssVisKm = raw.ssVisKm ?? raw.visKm;
        const ssIsFoggedIn = raw.ssIsFoggedIn ?? Boolean(raw.hourly24?.[raw.ssHourExact]?.cloudMetrics?.isPeakFoggedIn);
        const ssCloudMetrics = raw.hourly24?.[raw.ssHourExact]?.cloudMetrics || null;
        const ssCloudTopASL = ssCloudMetrics?.cloudTopASL ?? null;
        const isPeakAboveSsCloudSea = !ssIsFoggedIn && (ssCloudTopASL !== null && ssCloudTopASL < currentSpot.elevation - 50);

        const isSsBlockedByLowCloud = isPeakAboveSsCloudSea
            ? false
            : currentSpot.elevation < 1200
                ? ssCLow >= 75
                : currentSpot.elevation < 2000
                    ? ssCLow >= 92
                    : false;
        if (ssIsFoggedIn || isSsBlockedByLowCloud || ssVisKm <= 2.5 || raw.westBlock >= 75) {
            sunsetScore = 0;
        } else if (ssCTot >= 90 && ssCMid >= 70) {
            sunsetScore = Math.max(2, Math.round((100 - ssCTot) * 0.55));
        } else {
            const idealSsHigh = ssCHigh >= 20 && ssCHigh <= 75 ? ssCHigh * 0.65 : ssCHigh * 0.3;
            const idealSsMid = ssCMid >= 15 && ssCMid <= 65 ? ssCMid * 0.45 : ssCMid * 0.15;
            const ssLowPenalty = isPeakAboveSsCloudSea
                ? ssCLow * 0.05
                : currentSpot.elevation >= 2000 ? ssCLow * 0.08 : currentSpot.elevation >= 1200 ? ssCLow * 0.25 : ssCLow * 0.55;
            sunsetScore = Math.round(Math.max(2, Math.min(95, idealSsHigh + idealSsMid + (100 - raw.westBlock) * 0.38 - ssLowPenalty - ssTerrainPenalty)));
        }

        const nightDateObj = new Date(`${raw.dateStr}T23:00:00+07:00`);
        const moonIllum = SunCalc.getMoonIllumination(nightDateObj);
        const moonPct = Math.round(moonIllum.fraction * 100);
        const moonPosNight = SunCalc.getMoonPosition(nightDateObj, currentSpot.lat, currentSpot.lon);
        const moonAltDegNight = moonPosNight.altitude * 180 / Math.PI;

        const stargazingMetrics = calcNightStargazingMetrics(
            raw,
            nextDayHourly24,
            currentSpot.bortle,
            currentSpot.lat,
            currentSpot.lon
        );
        const skyQualityScore = stargazingMetrics.stargazingScore;
        const astroScore = stargazingMetrics.stargazingScore;
        const nightCloud = stargazingMetrics.avgNightCloud;
        const bestAstroHour = stargazingMetrics.bestHour;
        const bestAstroHourLabel = stargazingMetrics.bestHourLabel;
        const bestAstroIsNextDay = stargazingMetrics.bestAstroIsNextDay;
        const bestEveningHour = stargazingMetrics.bestEveningHour;
        const astroRatingLabel = stargazingMetrics.ratingLabel;

        // Lõi Ngân Hà: tính riêng khung giờ mọc >12° sau chạng vạng thiên văn + đánh giá mây/trăng trong đúng khung giờ đó
        const mwInfo = getBestMilkyWayWindow(raw.dateStr, currentSpot.lat, currentSpot.lon, raw, nextDayHourly24, currentSpot.bortle);

        const moonTimes = SunCalc.getMoonTimes(new Date(`${raw.dateStr}T12:00:00+07:00`), currentSpot.lat, currentSpot.lon);
        const moonSetStr = moonTimes.set
            ? (() => {
                const vnMs = moonTimes.set.getTime() + 7 * 3600 * 1000;
                const vnD = new Date(vnMs);
                return `${String(vnD.getUTCHours()).padStart(2, '0')}:${String(vnD.getUTCMinutes()).padStart(2, '0')}`;
            })()
            : "02:15";
        const moonStatusNote = moonAltDegNight <= 0 ? `Đã lặn (${moonSetStr})` : `Lặn lúc ${moonSetStr}`;

        // Tổng hợp chỉ số Trekking trong 24h của ngày
        let windChillMin = 99, coldestHour = 5, capeMax = 0, thunderPeakHour = 15, freezingLevelMin = 9999;
        let maxWmoCode = 0;
        raw.hourly24.forEach(s => {
            if (s.windChill < windChillMin) {
                windChillMin = s.windChill;
                coldestHour = s.hr;
            }
            if (s.cape > capeMax) {
                capeMax = s.cape;
                thunderPeakHour = s.hr;
            }
            if (s.freezingLevelASL < freezingLevelMin) {
                freezingLevelMin = s.freezingLevelASL;
            }
            if ((s.wmoCode || 0) > maxWmoCode) maxWmoCode = s.wmoCode || 0;
        });
        if (windChillMin >= 99) windChillMin = raw.tempMin;
        if (freezingLevelMin >= 9999) freezingLevelMin = Math.round(currentSpot.elevation + (raw.tempMin / 6.5) * 1000);

        const coldestSlot = raw.hourly24[coldestHour] || raw.hourly24[5] || {};
        const gustMax = Math.max(...raw.hourly24.map(s => s.gust || 0), raw.wind || 0);
        const fogHoursCount = raw.hourly24.filter(s => s.hr >= 6 && s.hr <= 17 && s.cloudMetrics?.isPeakFoggedIn).length;
        const frostRisk = evaluateFrostAndIceRisk({
            spotName: currentSpot.name,
            peakElev: currentSpot.elevation,
            temp: coldestSlot.temp ?? raw.tempMin,
            tempMin: raw.tempMin,
            windChill: coldestSlot.windChill ?? windChillMin,
            windChillMin,
            rh: coldestSlot.rh ?? raw.rh,
            cTot: coldestSlot.cTot ?? raw.cTot,
            wind: coldestSlot.wind ?? raw.wind,
            rainMm: Math.max(coldestSlot.rainMm ?? 0, (raw.rain24h ?? 0) / 8),
            freezingLevelASL: freezingLevelMin
        });
        const thunderSummary = evaluateThunderRisk(capeMax, maxWmoCode, {
            rh850: raw.rh,
            peakElev: currentSpot.elevation,
            wind: raw.wind,
            hr: thunderPeakHour
        });
        const daylightInfo = calcDaylightAndDescent({
            dateStr: raw.dateStr,
            lat: currentSpot.lat,
            lon: currentSpot.lon,
            peakElev: currentSpot.elevation,
            reliefDrop: currentSpot.reliefDrop || Math.max(0, currentSpot.elevation - currentSpot.valleyElevation),
            ssHorizonAngle: currentSpot.ssHorizonAngle || 0,
            capeMax,
            thunderPeakHour,
            rain24h: raw.rain24h ?? raw.rainMm,
            prev24hRain: raw.prev24hRain ?? 0,
            gustMax,
            isFoggedDay: fogHoursCount >= 4
        });

        return {
            ...raw,
            windChillMin,
            coldestHour,
            capeMax,
            thunderPeakHour,
            freezingLevelMin,
            frostRisk,
            thunderSummary,
            daylightInfo,
            horizonConfidence: raw.dayIdx <= 2
                ? { label: 'Tin cậy cao', badge: 'text-emerald-400', note: 'Dự báo ngắn hạn (Ngày 1–3)' }
                : raw.dayIdx <= 6
                    ? { label: 'Tin cậy khá', badge: 'text-sky-400', note: 'Dự báo trung hạn (Ngày 4–7)' }
                    : { label: 'Xu hướng xa', badge: 'text-amber-300', note: 'Dự báo tầm xa (Ngày 8–10 • Kiểm tra lại trước 48h)' },
            srCLow, srCMid, srCHigh, srCTot, srVisKm, srIsFoggedIn,
            ssCLow, ssCMid, ssCHigh, ssCTot, ssVisKm, ssIsFoggedIn,
            moonPct, moonSetStr, moonStatusNote,
            nightCloud, bestAstroHour, bestAstroHourLabel, bestAstroIsNextDay, bestEveningHour, astroRatingLabel,
            sunriseScore, sunsetScore, astroScore, skyQualityScore,
            milkyWayVisible: mwInfo.visible, mwPhotoScore: mwInfo.mwPhotoScore, mwRatingLabel: mwInfo.mwRatingLabel,
            cloudSeaScore: dayCloudMetrics.cloudSeaScore,
            cloudType: cardCloudType,
            cloudBadgeColor: cardCloudBadgeColor,
            cloudBaseASL: dayCloudMetrics.cloudBaseASL,
            cloudTopASL: dayCloudMetrics.cloudTopASL ?? null,
            cloudEngine: dayCloudMetrics.engine || 'legacy',
            cloudConfidence: dayCloudMetrics.confidence || '--',
            peakToBaseDiff: dayCloudMetrics.peakToBaseDiff,
            bestCloudWindowLabel, peakWindowHour,
            peakSlotScore: maxHourCloudScore,
            peakInversion: peakSlot ? {
                strength: peakSlot.inversionStrength,
                delta: peakSlot.actualTempDelta,
                t850: peakSlot.t850,
                t925: peakSlot.t925
            } : { strength: dayCloudMetrics.inversionStrength, delta: dayCloudMetrics.actualTempDelta, t850: 0, t925: 0 },
            breakdown: dayCloudMetrics.breakdown
        };
    }

    function render7DayForecastCards() {
        const container = document.getElementById('forecast-days-list');
        if (!weatherDaysCache.length) {
            container.innerHTML = `
                <div class="sr-card rounded-2xl p-4 text-center space-y-2">
                    <i class="fa-solid fa-wifi text-rose-400 text-lg"></i>
                    <div class="text-xs font-bold text-white">Không tải được dữ liệu khí tượng trực tuyến</div>
                    <button onclick="retryLiveFetch()" class="px-4 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold mt-1">Thử kết nối lại</button>
                </div>
            `;
            return;
        }

        const maxAvailableDays = weatherDaysCache.length;
        const daysToShow = showAll7Days ? maxAvailableDays : Math.min(3, maxAvailableDays);
        const dayNames = ["Chủ Nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"];

        let html = '';
        for (let i = 0; i < daysToShow; i++) {
            const m = weatherDaysCache[i];
            const dt = new Date(`${m.dateStr}T12:00:00+07:00`);
            const horizonTag = i === 0
                ? `<span class="text-[9px] text-emerald-400 font-bold block">HÔM NAY</span>`
                : i >= 7
                    ? `<span class="text-[8.5px] text-amber-300/90 font-semibold block">Tầm xa N${i + 1}</span>`
                    : '';
            const dName = `${dayNames[dt.getDay()]}${horizonTag}`;
            const dShort = `${dt.getDate()}/${dt.getMonth() + 1}`;

            const srBg = m.sunriseScore >= 55 ? 'bg-gradient-to-br from-orange-500 to-amber-600 text-white' : 'bg-[#1a202c] text-slate-200';
            const ssBg = m.sunsetScore >= 55 ? 'bg-gradient-to-br from-rose-500 to-orange-600 text-white' : 'bg-[#1a202c] text-slate-200';
            const astBg = m.astroScore >= 55 ? 'bg-gradient-to-br from-indigo-600 to-purple-700 text-white' : 'bg-[#1a202c] text-slate-200';

            html += `
                <div onclick="openDetailModal('weather', ${i})" class="sr-card hover:border-emerald-400/40 rounded-2xl p-2.5 cursor-pointer transition">
                    <div class="grid grid-cols-12 gap-1.5 items-center">
                        <div class="col-span-3 pr-1">
                            <div class="text-xs font-bold text-white leading-tight">${dName}</div>
                            <div class="text-[10px] text-slate-400">${dShort}</div>
                            <div class="mt-1 inline-block px-1.5 py-0.5 rounded text-[9px] font-semibold ${m.cloudBadgeColor}">
                                ${m.cloudType}
                            </div>
                        </div>

                        <div class="col-span-3 rounded-xl p-1.5 text-center ${srBg}">
                            <div class="text-[9px] opacity-85">Bình Minh</div>
                            <div class="text-base font-extrabold leading-tight my-0.5">${m.sunriseScore}%</div>
                            <div class="text-[9px] font-mono opacity-80">${m.srTime}</div>
                        </div>

                        <div class="col-span-3 rounded-xl p-1.5 text-center ${ssBg}">
                            <div class="text-[9px] opacity-85">Hoàng Hôn</div>
                            <div class="text-base font-extrabold leading-tight my-0.5">${m.sunsetScore}%</div>
                            <div class="text-[9px] font-mono opacity-80">${m.ssTime}</div>
                        </div>

                        <div class="col-span-3 rounded-xl p-1.5 text-center ${astBg}">
                            <div class="text-[9px] opacity-85">Trời đêm</div>
                            <div class="text-base font-extrabold leading-tight my-0.5">${m.astroScore}%</div>
                            <div class="text-[9px] font-mono opacity-80">${m.bestAstroHourLabel || '23:00'}${m.milkyWayVisible && (m.mwPhotoScore ?? 0) >= 50 ? ' 🌌' : ''}</div>
                        </div>
                    </div>

                    <div class="flex items-center justify-between text-[10px] text-slate-400 mt-2 pt-1.5 border-t border-white/5 font-mono">
                        <span title="Mây tầng thấp thung lũng"><i class="fa-solid fa-smog text-emerald-400 mr-0.5"></i>Lũng ${m.vCLow}%</span>
                        <span title="Tổng độ che phủ mây bầu trời"><i class="fa-solid fa-cloud text-slate-400 mr-0.5"></i>Trời ${m.cTot}%</span>
                        <span><i class="fa-solid fa-droplet text-cyan-500 mr-0.5"></i>${m.rh}%</span>
                        <span><i class="fa-solid fa-temperature-half text-rose-400 mr-0.5"></i>${m.temp}°</span>
                        <span><i class="fa-solid fa-eye text-emerald-400 mr-0.5"></i>${m.visKm}km</span>
                    </div>
                </div>
            `;
        }

        container.innerHTML = html;
    }

    function toggle7Days() {
        showAll7Days = !showAll7Days;
        document.getElementById('btn-7days').innerHTML = showAll7Days 
            ? `<i class="fa-solid fa-chevron-up"></i> Thu gọn dự báo` 
            : `<i class="fa-solid fa-sparkles"></i> Xem đủ 10 ngày dự báo (Mở rộng)`;
        render7DayForecastCards();
    }

