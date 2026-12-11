export function escapeJsStr(str: unknown): string {
  return String(str || '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, '\\x27')
    .replace(/"/g, '\\x22')
    .replace(/</g, '\\x3c')
    .replace(/>/g, '\\x3e')
    .replace(/[\r\n]/g, ' ');
}

export function escapeHtml(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getCacheItem<T>(key: string, ttlMs: number): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts?: number; data?: T };
    if (parsed && typeof parsed.ts === 'number' && Date.now() - parsed.ts < ttlMs) {
      return parsed.data ?? null;
    }
  } catch {
    // ignore storage parse failure
  }
  return null;
}

export function getCacheItemWithAge<T>(key: string): { ts: number; data: T } | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts?: number; data?: T };
    if (parsed && typeof parsed.ts === 'number' && parsed.data !== undefined) {
      return { ts: parsed.ts, data: parsed.data };
    }
  } catch {
    // ignore
  }
  return null;
}

export function setCacheItem<T>(key: string, data: T): void {
  try {
    localStorage.setItem(key, JSON.stringify({ ts: Date.now(), data }));
  } catch {
    try {
      Object.keys(localStorage).forEach(k => {
        if (k.startsWith('sr_spot_') || k.startsWith('sr_dem_') || k.startsWith('sr_ens_') || k.startsWith('sr_shell_')) {
          localStorage.removeItem(k);
        }
      });
      localStorage.setItem(key, JSON.stringify({ ts: Date.now(), data }));
    } catch {
      // ignore quota error
    }
  }
}

export function parseClockToHourFloat(hhmm: string | undefined, fallbackHr: number): number {
  if (!hhmm || typeof hhmm !== 'string' || !hhmm.includes(':')) return fallbackHr;
  const [hh, mm] = hhmm.split(':').map(Number);
  if (isNaN(hh)) return fallbackHr;
  return Math.max(0, Math.min(23.99, hh + (isNaN(mm) ? 0 : mm / 60)));
}

export function drawRoundRectCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 3
): number {
  const words = String(text || '').split(' ');
  let line = '';
  let curY = y;
  let linesDrawn = 0;
  for (let n = 0; n < words.length; n++) {
    const testLine = line ? line + ' ' + words[n] : words[n];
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
