import { state } from '../state/store';
import type { CloudSeaMetrics, DayForecastResult, HourlyForecastSlot } from '../types';

export function buildCelestialTimelineSVG(m: DayForecastResult): string {
  const width = 460;
  const height = 115;
  const horizonY = 82;

  const rawAlts =
    Array.isArray(m.celestial24) && m.celestial24.length > 0
      ? m.celestial24
      : Array.from({ length: 24 }, (_, hr) => ({
          hr,
          sunAltDeg: 0,
          moonAltDeg: 0,
          moonPct: m.moonPct ?? 0,
          gcAltDeg: 0,
          gcAzDeg: 180,
          gcAzCompass: 'Nam'
        }));

  const maxPeakAlt = Math.max(
    52,
    ...rawAlts.map(a => Math.max(a.sunAltDeg, a.moonAltDeg, a.gcAltDeg))
  );

  const sunPts: Array<{ x: number; y: number; above: boolean }> = [];
  const moonPts: Array<{ x: number; y: number; above: boolean }> = [];
  const gcPts: Array<{ x: number; y: number; above: boolean; altDeg: number; azDeg: number }> = [];

  rawAlts.forEach(pt => {
    const x = 18 + (pt.hr / 23) * (width - 36);
    const ySun = horizonY - (pt.sunAltDeg / maxPeakAlt) * 58;
    sunPts.push({ x, y: Math.max(18, Math.min(102, ySun)), above: pt.sunAltDeg > -6 });

    const yMoon = horizonY - (pt.moonAltDeg / maxPeakAlt) * 58;
    moonPts.push({ x, y: Math.max(18, Math.min(102, yMoon)), above: pt.moonAltDeg > 0 });

    const yGc = horizonY - (pt.gcAltDeg / maxPeakAlt) * 58;
    gcPts.push({
      x,
      y: Math.max(18, Math.min(102, yGc)),
      above: pt.gcAltDeg > 5,
      altDeg: pt.gcAltDeg,
      azDeg: pt.gcAzDeg
    });
  });

  const toPath = (pts: Array<{ x: number; y: number }>) =>
    pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

  const selX = 18 + (state.selectedHourInDay / 23) * (width - 36);
  const selSunY = sunPts[state.selectedHourInDay]?.y || horizonY;
  const shortDate = m.dateStr.split('-').reverse().slice(0, 2).join('/');

  const hourTicks = [0, 3, 6, 9, 12, 15, 18, 21];
  const tickHtml = hourTicks
    .map(h => {
      const tx = 18 + (h / 23) * (width - 36);
      const isSel = Math.abs(h - state.selectedHourInDay) <= 1;
      return `<text x="${tx}" y="14" text-anchor="middle" fill="${isSel ? '#fbbf24' : '#64748b'}" font-size="10" font-family="JetBrains Mono" font-weight="${isSel ? '700' : '500'}">${String(h).padStart(2, '0')}:00</text>`;
    })
    .join('');

  const clickZones = Array.from({ length: 24 }, (_, hr) => {
    const zx = 18 + (hr / 23) * (width - 36) - 9;
    return `<rect x="${zx}" y="0" width="18" height="${height}" fill="transparent" class="cursor-pointer" onclick="selectHourlyPoint(${hr})" />`;
  }).join('');

  const sliderPct = ((state.selectedHourInDay / 23) * 100).toFixed(1) + '%';

  return `
            <div id="celestial-timeline-box" class="bg-[#0e1217] rounded-2xl p-3 border border-white/10 space-y-2">
                <div class="flex items-center justify-between text-[11px] px-1">
                    <span class="text-slate-400">Kéo thanh trượt hoặc chạm biểu đồ:</span>
                    <span id="celestial-badge-time" class="px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/50 text-amber-300 font-mono font-bold">${String(state.selectedHourInDay).padStart(2, '0')}:00 • ${shortDate}</span>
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

                    <rect x="18" y="20" width="${((5 / 23) * (width - 36)).toFixed(1)}" height="${horizonY - 20}" fill="url(#nightZoneGrad)" rx="4" />
                    <rect x="${(18 + (5 / 23) * (width - 36)).toFixed(1)}" y="20" width="${((2 / 23) * (width - 36)).toFixed(1)}" height="${horizonY - 20}" fill="url(#goldenZoneGrad)" />
                    <rect x="${(18 + (17 / 23) * (width - 36)).toFixed(1)}" y="20" width="${((2 / 23) * (width - 36)).toFixed(1)}" height="${horizonY - 20}" fill="url(#goldenZoneGrad)" />
                    <rect x="${(18 + (19 / 23) * (width - 36)).toFixed(1)}" y="20" width="${((4 / 23) * (width - 36)).toFixed(1)}" height="${horizonY - 20}" fill="url(#nightZoneGrad)" rx="4" />

                    ${tickHtml}

                    <line x1="10" y1="${horizonY}" x2="${width - 10}" y2="${horizonY}" stroke="rgba(255,255,255,0.14)" stroke-width="1" />

                    <path d="${toPath(gcPts)}" fill="none" stroke="#a855f7" stroke-width="2.2" stroke-linecap="round" opacity="0.85" />
                    <path d="${toPath(moonPts)}" fill="none" stroke="#38bdf8" stroke-width="2" stroke-dasharray="3,2" stroke-linecap="round" />
                    <path d="${toPath(sunPts)}" fill="none" stroke="#f59e0b" stroke-width="2.5" stroke-linecap="round" />

                    <line id="celestial-guide-line" x1="${selX}" y1="20" x2="${selX}" y2="${horizonY + 14}" stroke="#ffffff" stroke-width="1.2" stroke-dasharray="2,2" opacity="0.75" />
                    <circle id="celestial-guide-dot" cx="${selX}" cy="${selSunY}" r="4.5" fill="#ffffff" stroke="#f59e0b" stroke-width="2" />

                    <text id="celestial-guide-date" x="${selX}" y="${horizonY + 30}" text-anchor="middle" fill="#94a3b8" font-size="9.5" font-family="JetBrains Mono">${shortDate}</text>

                    ${clickZones}
                </svg>

                <div class="px-1 py-1.5">
                    <input
                        id="celestial-hour-slider"
                        type="range"
                        min="0"
                        max="23"
                        step="1"
                        value="${state.selectedHourInDay}"
                        style="--slider-pct: ${sliderPct}"
                        data-sun-ys='${JSON.stringify(sunPts.map(p => Number(p.y.toFixed(1))))}'
                        data-short-date="${shortDate}"
                        oninput="handleSmoothHourSlide(parseInt(this.value, 10))"
                        onchange="selectHourlyPoint(parseInt(this.value, 10))"
                        class="smooth-hour-slider"
                    >
                </div>

                <div class="flex items-center justify-center gap-5 text-[11px] font-medium text-slate-300 pt-0.5">
                    <span class="flex items-center gap-1.5"><span class="w-3 h-0.5 bg-amber-400 inline-block"></span> Mặt Trời</span>
                    <span class="flex items-center gap-1.5"><span class="w-3 h-0.5 bg-sky-400 inline-block"></span> Mặt Trăng</span>
                    <span class="flex items-center gap-1.5"><span class="w-3 h-0.5 bg-purple-400 inline-block"></span> Tâm Ngân Hà</span>
                </div>
                ${state.activeModalTab === 'astro' ? `<div class="text-center text-[10px] text-slate-400">Trục 00h–23h ngày <strong>${shortDate}</strong> (00h–04h là rạng sáng • 20h–23h là tối cùng ngày)</div>` : ''}

                <div id="celestial-quick-hours" class="flex gap-1.5 overflow-x-auto pt-1 pb-1 no-scrollbar">
                    ${m.hourly24
                      .map(slot => {
                        const isSel = state.selectedHourInDay === slot.hr;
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
                      })
                      .join('')}
                </div>
            </div>
        `;
}

export function buildVerticalCloudProfileSVG(
  _m: DayForecastResult,
  hrSlot: HourlyForecastSlot,
  cm: CloudSeaMetrics
): string {
  const peakElev = Math.round(state.currentSpot.elevation || 1680);
  const valleyElev = Math.round(state.currentSpot.valleyElevation || 950);
  const cloudBase = cm.cloudBaseASL != null ? Math.round(cm.cloudBaseASL) : null;
  const hasUpperDeck =
    cm.upperCloudBase != null && (cm.cloudSeaScore < 35 || (cloudBase != null && cloudBase >= peakElev - 20));
  const hasBelowCloud =
    cm.isPeakFoggedIn ||
    (cm.cloudTopASL != null && (cm.cloudThickness > 20 || cm.cloudTopASL > valleyElev + 20)) ||
    (!hasUpperDeck && cm.cloudSeaScore >= 35 && cloudBase != null && cloudBase < peakElev - 20);
  const cloudTop = hasBelowCloud
    ? cm.cloudTopASL != null
      ? Math.round(cm.cloudTopASL)
      : cm.isPeakFoggedIn
        ? Math.max(peakElev + 60, (cloudBase ?? valleyElev) + 180)
        : Math.min(
            peakElev - 50,
            Math.max(
              (cloudBase ?? valleyElev) + 120,
              Math.round((cloudBase ?? valleyElev) + (peakElev - (cloudBase ?? valleyElev)) * 0.55)
            )
          )
    : hasUpperDeck
      ? cm.upperCloudTop != null
        ? Math.round(cm.upperCloudTop)
        : Math.round((cm.upperCloudBase ?? peakElev) + 260)
      : null;
  const displayClearance =
    cm.clearance != null
      ? cm.clearance
      : hasBelowCloud && cloudTop != null
        ? Math.round(peakElev - cloudTop)
        : null;
  const displayBase = hasUpperDeck && cm.upperCloudBase != null ? Math.round(cm.upperCloudBase) : cloudBase;
  const upliftTop =
    hasBelowCloud && cloudTop != null && (cm.orographicUpliftM ?? 0) > 0
      ? Math.round(cloudTop + (cm.orographicUpliftM ?? 0))
      : cloudTop;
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

  const yOf = (elev: number) => {
    const clamped = Math.max(minH, Math.min(maxH, elev));
    return padT + plotH * (1 - (clamped - minH) / spanH);
  };

  const yValley = yOf(valleyElev);
  const yPeak = yOf(peakElev);
  const peakX = padL + plotW * 0.72;
  const valleyStartX = padL + plotW * 0.28;

  const gridSteps = [0, 0.33, 0.67, 1].map(f => Math.round((minH + f * spanH) / 50) * 50);
  const gridHtml = gridSteps
    .map(hVal => {
      const gy = yOf(hVal);
      return `
                <line x1="${padL}" y1="${gy.toFixed(1)}" x2="${width - padR}" y2="${gy.toFixed(1)}" stroke="rgba(255,255,255,0.07)" stroke-width="1" />
                <text x="${padL - 6}" y="${(gy + 3).toFixed(1)}" text-anchor="end" fill="#64748b" font-size="9.5" font-family="JetBrains Mono">${hVal}m</text>
            `;
    })
    .join('');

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

  let freezeHtml = '';
  if (frzElev != null && frzElev >= minH && frzElev <= maxH) {
    const yFrz = yOf(frzElev);
    freezeHtml = `
                <line x1="${padL}" y1="${yFrz.toFixed(1)}" x2="${width - padR}" y2="${yFrz.toFixed(1)}" stroke="#93c5fd" stroke-width="1" stroke-dasharray="4,4" opacity="0.75" />
                <text x="${padL + 8}" y="${Math.max(padT + 10, yFrz - 3).toFixed(1)}" fill="#93c5fd" font-size="8.5" font-family="JetBrains Mono">❄️ Mực 0°C: ${frzElev}m</text>
            `;
  }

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

                    <polygon points="${terrainPoints}" fill="url(#mountainGrad)" stroke="#34d399" stroke-width="1.6" stroke-linejoin="round" />

                    <circle cx="${peakX.toFixed(1)}" cy="${yPeak.toFixed(1)}" r="4.5" fill="#f43f5e" stroke="#ffffff" stroke-width="1.5" />
                    <text x="${peakX.toFixed(1)}" y="${Math.max(padT + 10, yPeak - 8).toFixed(1)}" text-anchor="middle" fill="#ffffff" font-size="9.5" font-weight="800" font-family="JetBrains Mono">
                        📍 Đỉnh ${peakElev}m
                    </text>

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
                        <span class="${cm.isPeakFoggedIn ? 'text-amber-300' : hasUpperDeck ? 'text-indigo-300' : displayClearance != null ? 'text-emerald-400' : 'text-slate-400'} font-bold">${cm.isPeakFoggedIn ? 'Chìm trong mù' : displayClearance != null ? (displayClearance >= 0 ? 'Dưới đỉnh ' + displayClearance + 'm' : 'Vượt đỉnh ' + (-displayClearance) + 'm') : hasUpperDeck && displayBase != null ? 'Trên đỉnh +' + Math.max(0, displayBase - peakElev) + 'm' : 'Trời quang'}</span>
                    </div>
                </div>
            </div>
        `;
}
