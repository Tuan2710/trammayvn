import { state } from '../state/store';
import {
  drawRoundRectCanvas,
  parseClockToHourFloat,
  wrapCanvasText
} from '../utils/html';

let copyBriefTimer: ReturnType<typeof setTimeout> | null = null;
let exportCardTimer: ReturnType<typeof setTimeout> | null = null;

function setCopyBtnState(html: string, isError = false): void {
  const btn = document.getElementById('btn-copy-brief');
  if (!btn) return;
  if (copyBriefTimer) clearTimeout(copyBriefTimer);
  btn.innerHTML = html;
  btn.className = isError
    ? 'px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/40 text-[10px] font-bold text-rose-300 transition'
    : 'px-2 py-0.5 rounded-full bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-[10px] font-bold text-emerald-300 transition';
  copyBriefTimer = setTimeout(() => {
    btn.innerHTML = `<i class="fa-regular fa-copy mr-1"></i>Chép tóm tắt`;
    btn.className =
      'px-2 py-0.5 rounded-full bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-[10px] font-bold text-emerald-300 transition';
  }, 2200);
}

function fallbackCopyText(text: string): boolean {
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
  } catch {
    ok = false;
  }
  host.removeChild(ta);
  return ok;
}

export async function copyTrekBrief(): Promise<void> {
  if (!state.weatherDaysCache.length) {
    setCopyBtnState(`<i class="fa-solid fa-triangle-exclamation mr-1"></i>Chưa có dữ liệu`, true);
    return;
  }
  const m = state.weatherDaysCache[state.selectedDayIndex] || state.weatherDaysCache[0];
  const hrSlot = m.hourly24?.[state.selectedHourInDay] || m.hourly24?.[6];
  const safety = m.trekSafety;
  const frzLevel = hrSlot?.freezingLevelASL ?? m.freezingLevelMin;
  const frzNote = frzLevel ? ` | Mực 0°C: ${frzLevel}m` : '';
  const text = [
    `📍 ${state.currentSpot.name} (${state.currentSpot.elevation}m)`,
    `📅 Ngày ${m.dateStr} • Soi lúc ${hrSlot?.timeStr || '06:00'}`,
    `🛡️ Điểm an toàn Trekking: ${safety.safetyScore}/100 — ${safety.safetyBadge}`,
    `⏰ Khung giờ leo lý tưởng: ${safety.bestWindowLabel}`,
    `📝 Nhận định: ${safety.summaryPlain} (${safety.trailStateLabel.text})`,
    `☁️ Săn mây: ${hrSlot?.cloudSeaScore ?? m.cloudSeaScore}% (${hrSlot?.cloudMetrics?.cloudType || m.cloudType}) | ${m.bestCloudWindowLabel}`,
    `🌡️ Nhiệt độ: ${hrSlot?.temp ?? m.temp}°C (Cảm giác ${hrSlot?.windChill ?? m.windChillMin}°C) | Min/Max: ${m.tempMin}°~${m.tempMax}°C${frzNote}`,
    `💨 Gió đỉnh: ${hrSlot?.wind ?? m.wind} km/h (Giật cực đại ${m.gustMax ?? hrSlot?.gust ?? m.wind} km/h)`,
    `🌧️ Mưa 24/48h: ${m.rain24h ?? m.rainMm}/${m.rain48h ?? m.rainMm}mm | CAPE dông: ${m.capeMax ?? 0} J/kg`,
    `🥾 Giờ xuống núi an toàn: ≤ ${m.daylightInfo?.safeDescentStr || '--:--'} (Ánh sáng ${m.daylightInfo?.daylightShort || '--'})`
  ].join('\n');

  let copied = false;
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      copied = fallbackCopyText(text);
    }
  } else {
    copied = fallbackCopyText(text);
  }

  if (copied) {
    setCopyBtnState(`<i class="fa-solid fa-check mr-1"></i>Đã chép`);
  } else {
    setCopyBtnState(`<i class="fa-solid fa-xmark mr-1"></i>Lỗi chép`, true);
    window.prompt('Trình duyệt chặn tự động chép. Hãy nhấn Ctrl+C để sao chép nội dung dưới đây:', text);
  }
}

export function setExportBtnState(html: string, isError = false): void {
  const btn = document.getElementById('btn-export-card');
  if (!btn) return;
  if (exportCardTimer) clearTimeout(exportCardTimer);
  btn.innerHTML = html;
  btn.className = isError
    ? 'px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/40 text-[10px] font-bold text-rose-300 transition'
    : 'px-2 py-0.5 rounded-full bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-[10px] font-bold text-cyan-300 transition';
  exportCardTimer = setTimeout(() => {
    btn.innerHTML = `<i class="fa-solid fa-image mr-1"></i>Xuất thẻ ảnh`;
    btn.className =
      'px-2 py-0.5 rounded-full bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-[10px] font-bold text-cyan-300 transition';
  }, 2500);
}

export function exportTrekCardImage(): void {
  if (!state.weatherDaysCache.length) {
    setExportBtnState(`<i class="fa-solid fa-triangle-exclamation mr-1"></i>Chưa có dữ liệu`, true);
    return;
  }
  try {
    const m = state.weatherDaysCache[state.selectedDayIndex] || state.weatherDaysCache[0];
    const hrSlot = m.hourly24?.[state.selectedHourInDay] || m.hourly24?.[6];
    const cm = hrSlot?.cloudMetrics;
    const safety = m.trekSafety;
    const dl = m.daylightInfo;

    const W = 1080;
    const H = 1680;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable');

    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, '#070a0f');
    bgGrad.addColorStop(0.5, '#0d131c');
    bgGrad.addColorStop(1, '#091118');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    const glowGrad = ctx.createRadialGradient(W * 0.85, H * 0.1, 40, W * 0.85, H * 0.1, 520);
    glowGrad.addColorStop(0, 'rgba(16, 185, 129, 0.16)');
    glowGrad.addColorStop(1, 'rgba(16, 185, 129, 0)');
    ctx.fillStyle = glowGrad;
    ctx.fillRect(0, 0, W, H);

    drawRoundRectCanvas(ctx, 36, 36, W - 72, H - 72, 40);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#34d399';
    ctx.font = '800 24px Inter, sans-serif';
    ctx.fillText('TRẠM MÂY v28.0 • TREK-SAFE 3D & TOPO-PHYSICS', 80, 102);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 22px monospace';
    const dtLabel = `NGÀY ${m.dateStr.split('-').reverse().join('/')} • SOI ${hrSlot?.timeStr || '06:00'}`;
    ctx.fillText(dtLabel, 80, 138);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 44px Inter, sans-serif';
    let nextY = wrapCanvasText(ctx, state.currentSpot.name, 80, 210, W - 160, 54, 2);

    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 24px monospace';
    ctx.fillText(
      `⛰️ Đỉnh ${state.currentSpot.elevation}m • Lũng ${state.currentSpot.valleyElevation}m • Bortle ${state.currentSpot.bortle} • ${state.currentSpot.lat}, ${state.currentSpot.lon}`,
      80,
      nextY + 12
    );
    nextY += 54;

    const bannerColors =
      safety.safetyLevel === 'DANGER'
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
    ctx.font = '800 25px Inter, sans-serif';
    ctx.fillText(`[${safety.safetyScore}/100] ${safety.safetyBadge}`, 110, nextY + 46);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '500 21px Inter, sans-serif';
    wrapCanvasText(ctx, `${safety.summaryPlain} (${safety.trailStateLabel.text})`, 110, nextY + 84, W - 220, 30, 3);
    nextY += 196;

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
    ctx.fillText(`🌅 ${dl?.srStr || m.srTime || '--:--'}  |  🌇 ${dl?.ssStr || m.ssTime || '--:--'}`, chartX + chartW - 26, chartY + 38);
    ctx.textAlign = 'left';

    const plotX = chartX + 68;
    const plotY = chartY + 64;
    const plotW = chartW - 94;
    const plotH = 165;

    const srHrFloat = parseClockToHourFloat(dl?.srStr || m.srTime, m.srHourExact ?? 6);
    const ssHrFloat = parseClockToHourFloat(dl?.ssStr || m.ssTime, m.ssHourExact ?? 17);
    const duskHrFloat = parseClockToHourFloat(dl?.civilDuskStr, Math.min(23.5, ssHrFloat + 0.45));
    const xOfHour = (hrFloat: number) => plotX + (Math.max(0, Math.min(23, hrFloat)) / 23) * plotW;

    ctx.save();
    drawRoundRectCanvas(ctx, plotX, plotY, plotW, plotH, 10);
    ctx.clip();

    const nightPreW = Math.max(0, xOfHour(srHrFloat) - plotX);
    if (nightPreW > 0) {
      ctx.fillStyle = 'rgba(88, 28, 135, 0.24)';
      ctx.fillRect(plotX, plotY, nightPreW, plotH);
    }

    const nightPostX = Math.min(plotX + plotW, xOfHour(duskHrFloat));
    const nightPostW = Math.max(0, plotX + plotW - nightPostX);
    if (nightPostW > 0) {
      ctx.fillStyle = 'rgba(88, 28, 135, 0.24)';
      ctx.fillRect(nightPostX, plotY, nightPostW, plotH);
    }

    const srBandX = Math.max(plotX, xOfHour(srHrFloat - 0.75));
    const srBandW = Math.max(8, Math.min(plotX + plotW, xOfHour(srHrFloat + 0.75)) - srBandX);
    const srGrad = ctx.createLinearGradient(srBandX, plotY, srBandX, plotY + plotH);
    srGrad.addColorStop(0, 'rgba(251, 146, 60, 0.34)');
    srGrad.addColorStop(1, 'rgba(251, 146, 60, 0.03)');
    ctx.fillStyle = srGrad;
    ctx.fillRect(srBandX, plotY, srBandW, plotH);

    const ssBandX = Math.max(plotX, xOfHour(ssHrFloat - 0.75));
    const ssBandW = Math.max(8, Math.min(plotX + plotW, xOfHour(ssHrFloat + 0.75)) - ssBandX);
    const ssGrad = ctx.createLinearGradient(ssBandX, plotY, ssBandX, plotY + plotH);
    ssGrad.addColorStop(0, 'rgba(244, 63, 94, 0.32)');
    ssGrad.addColorStop(1, 'rgba(244, 63, 94, 0.03)');
    ctx.fillStyle = ssGrad;
    ctx.fillRect(ssBandX, plotY, ssBandW, plotH);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    [0, 50, 100].forEach(pct => {
      const gy = plotY + plotH * (1 - pct / 100);
      ctx.beginPath();
      ctx.moveTo(plotX, gy);
      ctx.lineTo(plotX + plotW, gy);
      ctx.stroke();
    });

    const slots24 = Array.from({ length: 24 }, (_, hIdx) => {
      const s = m.hourly24?.[hIdx];
      return {
        hr: hIdx,
        cTot: Math.max(0, Math.min(100, Number(s?.cTot ?? m.cTot ?? 0))),
        cLow: Math.max(0, Math.min(100, Number(s?.cLow ?? m.cLow ?? 0)))
      };
    });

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

    const curHrNum = Number(hrSlot?.hr ?? state.selectedHourInDay ?? 6);
    const curLineX = xOfHour(curHrNum);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(curLineX, plotY);
    ctx.lineTo(curLineX, plotY + plotH);
    ctx.stroke();

    ctx.restore();

    ctx.fillStyle = '#64748b';
    ctx.font = '600 15px monospace';
    ctx.textAlign = 'right';
    ctx.fillText('100%', plotX - 8, plotY + 12);
    ctx.fillText('50%', plotX - 8, plotY + plotH * 0.5 + 5);
    ctx.fillText('0%', plotX - 8, plotY + plotH);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 15px monospace';
    ctx.textAlign = 'center';
    [0, 3, 6, 9, 12, 15, 18, 21].forEach(hTick => {
      ctx.fillText(`${String(hTick).padStart(2, '0')}h`, xOfHour(hTick), plotY + plotH + 22);
    });
    ctx.textAlign = 'left';

    const legY = plotY + plotH + 52;
    const legendItems = [
      { color: '#2dd4bf', label: `Mây thấp/tổng ${hrSlot?.cLow ?? m.cLow}%/${hrSlot?.cTot ?? m.cTot}%` },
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

    const cardW = (W - 184) / 2;
    const cardH = 265;
    const cards = [
      {
        title: '☁️ SĂN MÂY 3D VẬT LÝ',
        accent: '#34d399',
        big: `${hrSlot?.cloudSeaScore ?? m.cloudSeaScore}% • ${cm?.cloudType || m.cloudType}`,
        line1: `Đỉnh mây: ${cm?.cloudTopASL != null ? cm.cloudTopASL + 'm' : 'Chưa hình thành'} | Đáy: ${cm?.cloudBaseASL ?? m.cloudBaseASL}m`,
        line2: `Nghịch nhiệt: ${cm?.inversionStrength || m.peakInversion?.strength || '--'}`,
        line3: m.bestCloudWindowLabel
      },
      {
        title: '🌡️ NHIỆT ĐỘ & BĂNG GIÁ',
        accent: '#38bdf8',
        big: `${hrSlot?.temp ?? m.temp}°C (WC ${hrSlot?.windChill ?? m.windChillMin}°C)`,
        line1: `Biên độ ngày: ${m.tempMin}°C ~ ${m.tempMax}°C`,
        line2: `Mực đóng băng 0°C: ${hrSlot?.freezingLevelASL ?? m.freezingLevelMin}m ASL`,
        line3: m.frostRisk?.shortBadge ? `Cảnh báo: ${m.frostRisk.shortBadge}` : 'Nhiệt độ trong ngưỡng an toàn'
      },
      {
        title: '⚡ DÔNG SÉT & MƯA TÍCH LŨY',
        accent: '#fbbf24',
        big: `CAPE ${m.capeMax ?? 0} J/kg`,
        line1: `Mưa 24h: ${m.rain24h ?? m.rainMm}mm • Mưa 48h: ${m.rain48h ?? m.rainMm}mm`,
        line2: `Gió ${hrSlot?.timeStr || '06:00'}: ${hrSlot?.wind ?? m.wind} km/h ${hrSlot?.windDirText || m.windDirText} (Giật ${hrSlot?.gust ?? m.wind} km/h)`,
        line3: hrSlot?.thunderRisk?.label || 'Khí quyển ổn định'
      },
      {
        title: '🥾 ÁNH SÁNG & GIỜ HẠ SƠN',
        accent: '#a78bfa',
        big: `Xuống núi ≤ ${dl?.safeDescentStr || '--:--'}`,
        line1: `Ánh sáng ban ngày: ${dl?.daylightLong || '--'}`,
        line2: `Bình minh ${dl?.srStr || m.srTime} • Hoàng hôn ${dl?.ssStr || m.ssTime}`,
        line3: `Tối tán rừng ~${dl?.forestDarkStr || '--:--'} • Chạng vạng ${dl?.civilDuskStr || '--:--'}`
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

    ctx.fillStyle = '#64748b';
    ctx.font = '600 19px monospace';
    ctx.fillText('Nguồn: Open-Meteo (ECMWF, GFS, ICON) + DEM • Trạm Mây', 80, H - 72);

    const slug = (state.currentSpot.short || 'trammay')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .toLowerCase();
    const link = document.createElement('a');
    link.download = `trammay_${slug}_${m.dateStr}.png`;
    link.href = canvas.toDataURL('image/png');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setExportBtnState(`<i class="fa-solid fa-check mr-1"></i>Đã tải ảnh`);
  } catch {
    setExportBtnState(`<i class="fa-solid fa-xmark mr-1"></i>Lỗi xuất ảnh`, true);
  }
}
