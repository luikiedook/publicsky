import type {
  DailyPoint,
  ForecastResponse,
  HourlyPoint,
  RadarMapMode,
  UnitSystem,
  WeatherIconKey,
} from '../../../shared/types';
import { compassDirection } from '../../../shared/weatherCodes';
import {
  formatClockTime,
  formatDayName,
  formatHourLabel,
  formatHourWithWeekday,
  formatMonthDay,
  formatPrecipAmount,
  formatTemp,
  formatTempDelta,
  formatUvCategory,
  formatWeekdayMonthDay,
  formatWind,
  tempToColor,
} from '../../lib/format';

export interface ShareCardArtifact {
  blob: Blob;
  previewUrl: string;
  filename: string;
  title: string;
  text: string;
}

interface CardTheme {
  bgTop: string;
  bgMid: string;
  bgBottom: string;
  glow: string;
  accent: string;
}

export function getShareCardTheme(icon: WeatherIconKey, isDay: boolean): CardTheme {
  switch (icon) {
    case 'thunderstorm':
      return {
        bgTop: '#0b1021',
        bgMid: '#181c36',
        bgBottom: '#0f172a',
        glow: 'rgba(250, 204, 21, 0.22)',
        accent: '#fbbf24',
      };
    case 'rain':
    case 'heavy-rain':
    case 'drizzle':
      return {
        bgTop: '#091529',
        bgMid: '#112545',
        bgBottom: '#0b1526',
        glow: 'rgba(56, 189, 248, 0.24)',
        accent: '#38bdf8',
      };
    case 'snow':
    case 'heavy-snow':
    case 'freezing-rain':
    case 'sleet':
      return {
        bgTop: '#0d1b33',
        bgMid: '#193254',
        bgBottom: '#0f1c30',
        glow: 'rgba(103, 232, 249, 0.26)',
        accent: '#67e8f9',
      };
    case 'clear-day':
    case 'partly-cloudy-day':
      return isDay
        ? {
            bgTop: '#0b2244',
            bgMid: '#133a6b',
            bgBottom: '#0b1930',
            glow: 'rgba(251, 191, 36, 0.24)',
            accent: '#38bdf8',
          }
        : {
            bgTop: '#070e1f',
            bgMid: '#101d3b',
            bgBottom: '#091124',
            glow: 'rgba(129, 140, 248, 0.22)',
            accent: '#818cf8',
          };
    case 'clear-night':
    case 'partly-cloudy-night':
      return {
        bgTop: '#060c1c',
        bgMid: '#111d3a',
        bgBottom: '#081020',
        glow: 'rgba(129, 140, 248, 0.24)',
        accent: '#818cf8',
      };
    default:
      return {
        bgTop: '#0d1628',
        bgMid: '#1a2740',
        bgBottom: '#0c1424',
        glow: 'rgba(148, 163, 184, 0.2)',
        accent: '#38bdf8',
      };
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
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

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  // Add ellipsis only if words were genuinely omitted beyond maxLines
  const normalizedOriginal = words.join(' ');
  const joined = lines.join(' ');
  if (joined.length < normalizedOriginal.length && lines.length > 0) {
    let last = lines[lines.length - 1];
    while (last.length > 4 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1).trimEnd();
    }
    lines[lines.length - 1] = `${last}…`;
  }
  return lines;
}

function drawBrandMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  ctx.save();
  drawRoundedRect(ctx, x, y, size, size, size * 0.26);
  const grad = ctx.createLinearGradient(x, y, x + size, y + size);
  grad.addColorStop(0, '#0ea5e9');
  grad.addColorStop(1, '#2563eb');
  ctx.fillStyle = grad;
  ctx.fill();

  // Subtle sun disc + cloud silhouette inside badge
  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  ctx.arc(x + size * 0.62, y + size * 0.36, size * 0.16, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(x + size * 0.38, y + size * 0.62, size * 0.16, 0, Math.PI * 2);
  ctx.arc(x + size * 0.54, y + size * 0.56, size * 0.19, 0, Math.PI * 2);
  ctx.arc(x + size * 0.68, y + size * 0.64, size * 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCloudShape(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  fill: string,
): void {
  ctx.save();
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(cx - 22 * scale, cy + 8 * scale, 18 * scale, 0, Math.PI * 2);
  ctx.arc(cx - 4 * scale, cy - 6 * scale, 24 * scale, 0, Math.PI * 2);
  ctx.arc(cx + 20 * scale, cy + 4 * scale, 19 * scale, 0, Math.PI * 2);
  ctx.rect(cx - 22 * scale, cy + 4 * scale, 42 * scale, 22 * scale);
  ctx.fill();
  ctx.restore();
}

function drawWeatherVector(
  ctx: CanvasRenderingContext2D,
  icon: WeatherIconKey,
  cx: number,
  cy: number,
  scale = 1,
): void {
  ctx.save();
  if (icon === 'clear-day' || icon === 'partly-cloudy-day') {
    const sunX = icon === 'partly-cloudy-day' ? cx + 16 * scale : cx;
    const sunY = icon === 'partly-cloudy-day' ? cy - 16 * scale : cy;
    const sunR = (icon === 'partly-cloudy-day' ? 20 : 28) * scale;
    const glow = ctx.createRadialGradient(sunX, sunY, sunR * 0.2, sunX, sunY, sunR * 2.1);
    glow.addColorStop(0, 'rgba(251, 191, 36, 0.55)');
    glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR * 2.1, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();

    if (icon === 'partly-cloudy-day') {
      drawCloudShape(ctx, cx - 4 * scale, cy + 12 * scale, scale * 0.92, '#e2e8f0');
    }
  } else if (icon === 'clear-night' || icon === 'partly-cloudy-night') {
    const mx = icon === 'partly-cloudy-night' ? cx + 14 * scale : cx;
    const my = icon === 'partly-cloudy-night' ? cy - 16 * scale : cy;
    const mr = (icon === 'partly-cloudy-night' ? 19 : 26) * scale;
    ctx.fillStyle = '#c7d2fe';
    ctx.beginPath();
    ctx.arc(mx, my, mr, 0.25 * Math.PI, 1.85 * Math.PI);
    ctx.arc(mx + mr * 0.42, my - mr * 0.22, mr * 0.82, 1.75 * Math.PI, 0.35 * Math.PI, true);
    ctx.closePath();
    ctx.fill();
    if (icon === 'partly-cloudy-night') {
      drawCloudShape(ctx, cx - 6 * scale, cy + 12 * scale, scale * 0.9, '#cbd5e1');
    }
  } else if (icon === 'wind') {
    ctx.strokeStyle = '#5eead4';
    ctx.lineWidth = 5 * scale;
    ctx.lineCap = 'round';
    for (const dy of [-16, 0, 16]) {
      ctx.beginPath();
      ctx.moveTo(cx - 34 * scale, cy + dy * scale);
      ctx.lineTo(cx + (dy === 0 ? 34 : 20) * scale, cy + dy * scale);
      ctx.stroke();
    }
  } else {
    const cloudY =
      icon === 'cloudy' || icon === 'fog' ? cy : cy - 10 * scale;
    drawCloudShape(
      ctx,
      cx,
      cloudY,
      scale * 0.95,
      icon === 'thunderstorm' || icon === 'heavy-rain' ? '#94a3b8' : '#cbd5e1',
    );

    if (icon === 'fog') {
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.75)';
      ctx.lineWidth = 4 * scale;
      ctx.lineCap = 'round';
      for (const dy of [24, 36]) {
        ctx.beginPath();
        ctx.moveTo(cx - 28 * scale, cy + dy * scale);
        ctx.lineTo(cx + 28 * scale, cy + dy * scale);
        ctx.stroke();
      }
    } else if (icon === 'rain' || icon === 'heavy-rain' || icon === 'drizzle') {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = (icon === 'drizzle' ? 3.5 : 4.5) * scale;
      ctx.lineCap = 'round';
      const drops = icon === 'heavy-rain' ? [-22, -7, 8, 23] : [-16, 0, 16];
      for (const dx of drops) {
        ctx.beginPath();
        ctx.moveTo(cx + dx * scale, cy + 20 * scale);
        ctx.lineTo(cx + (dx - 5) * scale, cy + 38 * scale);
        ctx.stroke();
      }
    } else if (icon === 'snow' || icon === 'heavy-snow' || icon === 'sleet' || icon === 'freezing-rain') {
      ctx.fillStyle = '#a5f3fc';
      const flakes = [-20, 0, 20];
      for (const dx of flakes) {
        ctx.beginPath();
        ctx.arc(cx + dx * scale, cy + 28 * scale, 4.5 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (icon === 'thunderstorm') {
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.moveTo(cx + 2 * scale, cy + 10 * scale);
      ctx.lineTo(cx - 12 * scale, cy + 30 * scale);
      ctx.lineTo(cx - 1 * scale, cy + 30 * scale);
      ctx.lineTo(cx - 8 * scale, cy + 48 * scale);
      ctx.lineTo(cx + 14 * scale, cy + 24 * scale);
      ctx.lineTo(cx + 3 * scale, cy + 24 * scale);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

function slugifyFilename(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 36) || 'weather'
  );
}

function formatCardTimestamp(timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toLocaleString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }
}

async function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Could not encode PNG image.'));
      },
      'image/png',
      1,
    );
  });
}

const FONT_STACK =
  'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

/**
 * Render a clean, crisp 1080×1080 shareable PNG card of today's forecast.
 */
export async function renderForecastShareCard(
  forecast: ForecastResponse,
  units: UnitSystem,
): Promise<ShareCardArtifact> {
  const W = 1080;
  const H = 1080;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const { current, daily, hourly, nextHour, alerts, location } = forecast;
  const today = daily[0];
  const theme = getShareCardTheme(current.icon, current.isDay);

  // Atmospheric gradient backdrop
  const bg = ctx.createLinearGradient(0, 0, W * 0.4, H);
  bg.addColorStop(0, theme.bgTop);
  bg.addColorStop(0.55, theme.bgMid);
  bg.addColorStop(1, theme.bgBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Ambient glow orb behind hero temperature
  const orb = ctx.createRadialGradient(W * 0.78, H * 0.24, 30, W * 0.78, H * 0.24, 420);
  orb.addColorStop(0, theme.glow);
  orb.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = orb;
  ctx.fillRect(0, 0, W, H);

  // Subtle card border vignette
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 24, 24, W - 48, H - 48, 36);
  ctx.stroke();

  const padX = 72;

  // Top bar: Brand mark + publicsky.app pill
  drawBrandMark(ctx, padX, 62, 48);
  ctx.fillStyle = '#f8fafc';
  ctx.font = `700 28px ${FONT_STACK}`;
  ctx.textBaseline = 'middle';
  ctx.fillText('PublicSky', padX + 64, 87);

  const pillText = 'publicsky.app';
  ctx.font = `600 22px ${FONT_STACK}`;
  const pillW = ctx.measureText(pillText).width + 44;
  drawRoundedRect(ctx, W - padX - pillW, 64, pillW, 44, 22);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#e2e8f0';
  ctx.textAlign = 'center';
  ctx.fillText(pillText, W - padX - pillW / 2, 87);
  ctx.textAlign = 'left';

  // Location & timestamp
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 50px ${FONT_STACK}`;
  ctx.textBaseline = 'alphabetic';
  const locLines = wrapTextLines(ctx, location.name, W - padX * 2, 1);
  ctx.fillText(locLines[0] || location.name, padX, 192);

  ctx.fillStyle = 'rgba(203, 213, 225, 0.85)';
  ctx.font = `500 25px ${FONT_STACK}`;
  ctx.fillText(formatCardTimestamp(location.timezone), padX, 232);

  // Optional active NWS alert banner pill
  let heroTop = 278;
  if (alerts.length > 0) {
    const topAlert = alerts[0];
    const isSevere = topAlert.severity === 'Extreme' || topAlert.severity === 'Severe';
    drawRoundedRect(ctx, padX, 254, W - padX * 2, 52, 16);
    ctx.fillStyle = isSevere ? 'rgba(244, 63, 94, 0.24)' : 'rgba(245, 158, 11, 0.22)';
    ctx.fill();
    ctx.strokeStyle = isSevere ? 'rgba(251, 113, 133, 0.55)' : 'rgba(251, 191, 36, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = isSevere ? '#fecdd3' : '#fde68a';
    ctx.font = `700 22px ${FONT_STACK}`;
    ctx.textBaseline = 'middle';
    const alertLabel =
      alerts.length > 1
        ? `⚠  ${topAlert.event}  (+${alerts.length - 1} more)`
        : `⚠  ${topAlert.event}`;
    const trimmed = wrapTextLines(ctx, alertLabel, W - padX * 2 - 40, 1)[0];
    ctx.fillText(trimmed, padX + 20, 280);
    ctx.textBaseline = 'alphabetic';
    heroTop = 330;
  }

  // Hero temperature + vector weather icon
  const tempText = formatTemp(current.tempF, units);
  ctx.fillStyle = '#ffffff';
  ctx.font = `300 164px ${FONT_STACK}`;
  ctx.fillText(tempText, padX - 6, heroTop + 136);
  const tempW = ctx.measureText(tempText).width;

  // Condition & Hi/Lo next to temp
  const infoX = Math.min(padX + tempW + 32, 430);
  ctx.fillStyle = '#f8fafc';
  ctx.font = `600 36px ${FONT_STACK}`;
  const condLine = wrapTextLines(ctx, current.condition, W - infoX - 210, 1)[0];
  ctx.fillText(condLine, infoX, heroTop + 58);

  ctx.fillStyle = 'rgba(203, 213, 225, 0.9)';
  ctx.font = `500 26px ${FONT_STACK}`;
  ctx.fillText(`Feels like ${formatTemp(current.feelsLikeF, units)}`, infoX, heroTop + 100);

  if (today) {
    ctx.fillStyle = theme.accent;
    ctx.font = `600 26px ${FONT_STACK}`;
    ctx.fillText(
      `H ${formatTemp(today.tempHighF, units)}   ·   L ${formatTemp(today.tempLowF, units)}`,
      infoX,
      heroTop + 138,
    );
  }

  // Hero icon on right
  drawWeatherVector(ctx, current.icon, W - padX - 88, heroTop + 78, 1.55);

  // Dark Sky summary headline
  const headlineY = heroTop + 194;
  ctx.fillStyle = '#e2e8f0';
  ctx.font = `500 30px ${FONT_STACK}`;
  const headlineLines = wrapTextLines(ctx, forecast.headline, W - padX * 2, 2);
  headlineLines.forEach((line, idx) => {
    ctx.fillText(line, padX, headlineY + idx * 40);
  });

  // Middle glass card: Next-Hour Rain Curve (if precip) OR 6-Hour Forecast Strip
  const panelY = headlineY + headlineLines.length * 40 + 28;
  const panelH = 236;
  drawRoundedRect(ctx, padX, panelY, W - padX * 2, panelH, 26);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  if (nextHour.hasPrecip && nextHour.points.length >= 2) {
    ctx.fillStyle = '#7dd3fc';
    ctx.font = `700 24px ${FONT_STACK}`;
    ctx.fillText(nextHour.headline, padX + 30, panelY + 42);

    ctx.fillStyle = 'rgba(203, 213, 225, 0.78)';
    ctx.font = `500 19px ${FONT_STACK}`;
    ctx.fillText(nextHour.sublabel, padX + 30, panelY + 70);

    // Draw smooth precipitation curve
    const chartLeft = padX + 36;
    const chartRight = W - padX - 36;
    const chartTop = panelY + 94;
    const chartBottom = panelY + panelH - 46;
    const chartW = chartRight - chartLeft;
    const chartH = chartBottom - chartTop;
    const maxRate = Math.max(8, ...nextHour.points.map((p) => p.precipRateMmHr * 1.15));

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(chartLeft, chartBottom);
    ctx.lineTo(chartRight, chartBottom);
    ctx.stroke();

    const coords = nextHour.points.map((pt, i) => ({
      x: chartLeft + (i / Math.max(1, nextHour.points.length - 1)) * chartW,
      y: chartBottom - Math.min(1, pt.precipRateMmHr / maxRate) * chartH,
      pt,
    }));

    const areaGrad = ctx.createLinearGradient(0, chartTop, 0, chartBottom);
    areaGrad.addColorStop(0, 'rgba(56, 189, 248, 0.55)');
    areaGrad.addColorStop(1, 'rgba(56, 189, 248, 0.04)');

    ctx.beginPath();
    coords.forEach((c, i) => (i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y)));
    ctx.lineTo(coords[coords.length - 1].x, chartBottom);
    ctx.lineTo(coords[0].x, chartBottom);
    ctx.closePath();
    ctx.fillStyle = areaGrad;
    ctx.fill();

    ctx.beginPath();
    coords.forEach((c, i) => (i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y)));
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.fillStyle = 'rgba(203, 213, 225, 0.85)';
    ctx.font = `600 18px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    coords.forEach((c, i) => {
      if (c.pt.minutesFromNow % 15 !== 0) return;
      const lbl = c.pt.minutesFromNow === 0 ? 'Now' : `+${c.pt.minutesFromNow}m`;
      const alignX = i === 0 ? c.x + 14 : i === coords.length - 1 ? c.x - 16 : c.x;
      ctx.fillText(lbl, alignX, panelY + panelH - 18);
    });
    ctx.textAlign = 'left';
  } else {
    // 6-hour forecast strip
    ctx.fillStyle = 'rgba(203, 213, 225, 0.82)';
    ctx.font = `700 19px ${FONT_STACK}`;
    ctx.fillText('NEXT 6 HOURS', padX + 30, panelY + 38);

    const hours = hourly.slice(0, 6);
    const colW = (W - padX * 2 - 40) / Math.max(1, hours.length);
    ctx.textAlign = 'center';
    hours.forEach((h, i) => {
      const cx = padX + 20 + colW * i + colW / 2;
      ctx.fillStyle = i === 0 ? theme.accent : 'rgba(203, 213, 225, 0.85)';
      ctx.font = `600 21px ${FONT_STACK}`;
      ctx.fillText(formatHourLabel(h.time, i), cx, panelY + 80);

      drawWeatherVector(ctx, h.icon, cx, panelY + 126, 0.45);

      ctx.fillStyle = '#ffffff';
      ctx.font = `700 28px ${FONT_STACK}`;
      ctx.fillText(formatTemp(h.tempF, units), cx, panelY + 186);

      if (h.precipProb >= 15) {
        ctx.fillStyle = '#7dd3fc';
        ctx.font = `600 18px ${FONT_STACK}`;
        ctx.fillText(`${Math.round(h.precipProb)}%`, cx, panelY + 214);
      }
    });
    ctx.textAlign = 'left';
  }

  // Bottom 4-metric strip
  const metricsY = panelY + panelH + 22;
  const metricsH = 104;
  const metrics = [
    {
      label: 'WIND',
      value: `${formatWind(current.windSpeedMph, units)} ${compassDirection(current.windDirDeg)}`.trim(),
    },
    { label: 'HUMIDITY', value: `${current.humidity}%` },
    { label: 'DEW POINT', value: formatTemp(current.dewPointF, units) },
    { label: 'UV INDEX', value: current.uvIndex !== null ? `${Math.round(current.uvIndex)}` : '—' },
  ];
  const gap = 16;
  const tileW = (W - padX * 2 - gap * 3) / 4;
  metrics.forEach((m, i) => {
    const tx = padX + i * (tileW + gap);
    drawRoundedRect(ctx, tx, metricsY, tileW, metricsH, 20);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.fillStyle = 'rgba(148, 163, 184, 0.9)';
    ctx.font = `700 17px ${FONT_STACK}`;
    ctx.fillText(m.label, tx + 22, metricsY + 38);

    ctx.fillStyle = '#f8fafc';
    ctx.font = `700 28px ${FONT_STACK}`;
    ctx.fillText(m.value, tx + 22, metricsY + 78);
  });

  // Footer attribution
  ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
  ctx.font = `500 20px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.fillText(
    'NOAA / NWS · 3 km HRRR · Live NEXRAD  ·  Ad-free & private at publicsky.app',
    W / 2,
    H - 46,
  );
  ctx.textAlign = 'left';

  const blob = await canvasToPngBlob(canvas);
  const previewUrl = URL.createObjectURL(blob);

  return {
    blob,
    previewUrl,
    filename: `publicsky-${slugifyFilename(location.name)}-forecast.png`,
    title: `${location.name} Weather — ${formatTemp(current.tempF, units)} ${current.condition}`,
    text: `${location.name}: ${formatTemp(current.tempF, units)} and ${current.condition}. ${forecast.headline} — via publicsky.app`,
  };
}

export interface RadarSnapshotInput {
  mapCanvas: HTMLCanvasElement;
  overlayCanvas?: HTMLCanvasElement | null;
  pinScreenPos?: { x: number; y: number } | null;
  forecast: ForecastResponse;
  units: UnitSystem;
  mapMode: RadarMapMode;
  frameLabel: string;
  lightningSummary?: string | null;
}

/**
 * Composite the live MapLibre radar (or wind + streamlines overlay) into a sleek 1200×900 PNG card.
 */
export async function renderRadarShareCard(
  input: RadarSnapshotInput,
): Promise<ShareCardArtifact> {
  const { mapCanvas, overlayCanvas, pinScreenPos, forecast, units, mapMode, frameLabel, lightningSummary } =
    input;
  const W = 1200;
  const H = 900;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  // Dark frame background
  ctx.fillStyle = '#09101d';
  ctx.fillRect(0, 0, W, H);

  // Center-crop cover draw of map canvas into full canvas
  const srcW = mapCanvas.width || 1;
  const srcH = mapCanvas.height || 1;
  const scale = Math.max(W / srcW, H / srcH);
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const offsetX = (W - drawW) / 2;
  const offsetY = (H - drawH) / 2;

  ctx.drawImage(mapCanvas, offsetX, offsetY, drawW, drawH);

  if (overlayCanvas && overlayCanvas.width > 0 && overlayCanvas.height > 0) {
    ctx.drawImage(overlayCanvas, offsetX, offsetY, drawW, drawH);
  }

  // Draw crisp location pin on the captured map
  if (pinScreenPos && mapCanvas.clientWidth > 0 && mapCanvas.clientHeight > 0) {
    const cssToCanvasX = srcW / mapCanvas.clientWidth;
    const cssToCanvasY = srcH / mapCanvas.clientHeight;
    const px = offsetX + pinScreenPos.x * cssToCanvasX * scale;
    const py = offsetY + pinScreenPos.y * cssToCanvasY * scale;
    if (px > 30 && px < W - 30 && py > 100 && py < H - 120) {
      ctx.beginPath();
      ctx.arc(px, py, 16, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(px, py, 8, 0, Math.PI * 2);
      ctx.fillStyle = '#38bdf8';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }
  }

  // Top translucent vignette + header bar
  const topGrad = ctx.createLinearGradient(0, 0, 0, 145);
  topGrad.addColorStop(0, 'rgba(9, 16, 29, 0.90)');
  topGrad.addColorStop(0.75, 'rgba(9, 16, 29, 0.58)');
  topGrad.addColorStop(1, 'rgba(9, 16, 29, 0)');
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, W, 145);

  drawBrandMark(ctx, 40, 32, 46);
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 32px ${FONT_STACK}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(forecast.location.name, 102, 58);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = `600 20px ${FONT_STACK}`;
  const modeTitle = mapMode === 'wind' ? 'Live Wind Streamlines' : 'Live Doppler Radar';
  ctx.fillText(`${modeTitle}  ·  ${frameLabel}`, 102, 86);

  // Top-right publicsky.app pill
  const tagText = 'publicsky.app';
  ctx.font = `600 20px ${FONT_STACK}`;
  const tagW = ctx.measureText(tagText).width + 38;
  drawRoundedRect(ctx, W - 40 - tagW, 34, tagW, 42, 21);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.80)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(tagText, W - 40 - tagW / 2, 55);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // Optional nearby lightning badge
  if (lightningSummary && mapMode === 'radar') {
    ctx.font = `700 20px ${FONT_STACK}`;
    const lText = `⚡ ${lightningSummary}`;
    const lw = ctx.measureText(lText).width + 36;
    drawRoundedRect(ctx, 40, 108, lw, 40, 14);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#fde68a';
    ctx.textBaseline = 'middle';
    ctx.fillText(lText, 58, 128);
    ctx.textBaseline = 'alphabetic';
  }

  // Bottom translucent bar with current temp + headline + legend gradient
  const botGrad = ctx.createLinearGradient(0, H - 150, 0, H);
  botGrad.addColorStop(0, 'rgba(9, 16, 29, 0)');
  botGrad.addColorStop(0.35, 'rgba(9, 16, 29, 0.72)');
  botGrad.addColorStop(1, 'rgba(9, 16, 29, 0.94)');
  ctx.fillStyle = botGrad;
  ctx.fillRect(0, H - 150, W, 150);

  const summaryText = `${formatTemp(forecast.current.tempF, units)}  ·  ${forecast.current.condition}  ·  Wind ${formatWind(forecast.current.windSpeedMph, units)} ${compassDirection(forecast.current.windDirDeg)}`.trim();
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 26px ${FONT_STACK}`;
  ctx.fillText(summaryText, 40, H - 64);

  ctx.fillStyle = 'rgba(203, 213, 225, 0.88)';
  ctx.font = `500 20px ${FONT_STACK}`;
  const subLine = wrapTextLines(
    ctx,
    `${forecast.headline} · Ad-free NOAA radar at publicsky.app`,
    W - 80,
    1,
  )[0];
  ctx.fillText(subLine, 40, H - 30);

  const blob = await canvasToPngBlob(canvas);
  const previewUrl = URL.createObjectURL(blob);

  return {
    blob,
    previewUrl,
    filename: `publicsky-${slugifyFilename(forecast.location.name)}-${mapMode}.png`,
    title: `${forecast.location.name} ${mapMode === 'wind' ? 'Wind Map' : 'Live Radar'}`,
    text: `${forecast.location.name} ${mapMode === 'wind' ? 'wind map' : 'live radar'} (${frameLabel}) — via publicsky.app`,
  };
}

/**
 * Render a clean 1080×1080 PNG forecast card for a specific future hour (e.g. "5 PM, Wednesday").
 */
export async function renderHourlyShareCard(
  forecast: ForecastResponse,
  hour: HourlyPoint,
  units: UnitSystem,
  surroundingHours: HourlyPoint[] = [],
): Promise<ShareCardArtifact> {
  const W = 1080;
  const H = 1080;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const { location, current } = forecast;
  const theme = getShareCardTheme(hour.icon, hour.isDay);
  const hourTitle = formatHourWithWeekday(hour.time);
  const dateLabel = formatMonthDay(hour.time.slice(0, 10));

  // Atmospheric gradient backdrop
  const bg = ctx.createLinearGradient(0, 0, W * 0.4, H);
  bg.addColorStop(0, theme.bgTop);
  bg.addColorStop(0.55, theme.bgMid);
  bg.addColorStop(1, theme.bgBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const orb = ctx.createRadialGradient(W * 0.78, H * 0.24, 30, W * 0.78, H * 0.24, 420);
  orb.addColorStop(0, theme.glow);
  orb.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = orb;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 24, 24, W - 48, H - 48, 36);
  ctx.stroke();

  const padX = 72;

  // Top bar: Brand + publicsky.app pill
  drawBrandMark(ctx, padX, 62, 48);
  ctx.fillStyle = '#f8fafc';
  ctx.font = `700 28px ${FONT_STACK}`;
  ctx.textBaseline = 'middle';
  ctx.fillText('PublicSky', padX + 64, 87);

  const pillText = 'publicsky.app';
  ctx.font = `600 22px ${FONT_STACK}`;
  const pillW = ctx.measureText(pillText).width + 44;
  drawRoundedRect(ctx, W - padX - pillW, 64, pillW, 44, 22);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#e2e8f0';
  ctx.textAlign = 'center';
  ctx.fillText(pillText, W - padX - pillW / 2, 87);
  ctx.textAlign = 'left';

  // Location + Forecast time badge
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 48px ${FONT_STACK}`;
  ctx.textBaseline = 'alphabetic';
  const locLine = wrapTextLines(ctx, location.name, W - padX * 2, 1)[0];
  ctx.fillText(locLine, padX, 186);

  const badgeLabel = `FORECAST  ·  ${hourTitle.toUpperCase()} (${dateLabel.toUpperCase()})`;
  ctx.font = `700 20px ${FONT_STACK}`;
  const badgeW = Math.min(W - padX * 2, ctx.measureText(badgeLabel).width + 36);
  drawRoundedRect(ctx, padX, 206, badgeW, 42, 14);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#7dd3fc';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    wrapTextLines(ctx, badgeLabel, badgeW - 24, 1)[0],
    padX + 18,
    227,
  );
  ctx.textBaseline = 'alphabetic';

  // Hero temperature + condition + icon
  const heroTop = 282;
  const tempText = formatTemp(hour.tempF, units);
  ctx.fillStyle = '#ffffff';
  ctx.font = `300 156px ${FONT_STACK}`;
  ctx.fillText(tempText, padX - 6, heroTop + 130);
  const tempW = ctx.measureText(tempText).width;

  const infoX = Math.min(padX + tempW + 30, 420);
  ctx.fillStyle = '#f8fafc';
  ctx.font = `600 34px ${FONT_STACK}`;
  ctx.fillText(wrapTextLines(ctx, hour.condition, W - infoX - 210, 1)[0], infoX, heroTop + 52);

  ctx.fillStyle = 'rgba(203, 213, 225, 0.9)';
  ctx.font = `500 25px ${FONT_STACK}`;
  ctx.fillText(`Feels like ${formatTemp(hour.feelsLikeF, units)}`, infoX, heroTop + 94);

  const diffF = hour.tempF - current.tempF;
  const deltaText =
    Math.abs(diffF) < 1.5
      ? 'Same temp as now'
      : `${formatTempDelta(diffF, units)} ${diffF > 0 ? 'warmer' : 'cooler'} than now`;
  ctx.fillStyle = theme.accent;
  ctx.font = `600 23px ${FONT_STACK}`;
  ctx.fillText(deltaText, infoX, heroTop + 132);

  drawWeatherVector(ctx, hour.icon, W - padX - 88, heroTop + 74, 1.5);

  // 2x4 detailed metrics grid (mirrors Hour Detail sheet!)
  const gridY = 456;
  const precipDetail =
    hour.snowIn >= 0.1
      ? `${hour.precipProb}% · ${formatPrecipAmount(hour.snowIn, units)} snow`
      : hour.precipIn >= 0.01
        ? `${hour.precipProb}% · ${formatPrecipAmount(hour.precipIn, units)}`
        : `${hour.precipProb}%`;

  const windDir = compassDirection(hour.windDirDeg);
  const windText = `${windDir ? `${windDir} ` : ''}${formatWind(hour.windSpeedMph, units)}`;
  const gustText =
    hour.windGustMph !== null && hour.windGustMph > hour.windSpeedMph + 1
      ? formatWind(hour.windGustMph, units)
      : 'None';

  const tiles = [
    { label: 'PRECIPITATION', value: precipDetail },
    { label: 'WIND', value: windText },
    { label: 'WIND GUSTS', value: gustText },
    { label: 'HUMIDITY', value: `${Math.round(hour.humidity)}%` },
    { label: 'DEW POINT', value: formatTemp(hour.dewPointF, units) },
    { label: 'CLOUD COVER', value: `${Math.round(hour.cloudCover)}%` },
    { label: 'UV INDEX', value: `${Math.round(hour.uvIndex)} (${formatUvCategory(hour.uvIndex)})` },
    { label: 'FEELS LIKE', value: formatTemp(hour.feelsLikeF, units) },
  ];

  const colGap = 16;
  const rowGap = 14;
  const tileW = (W - padX * 2 - colGap) / 2;
  const tileH = 82;

  tiles.forEach((tile, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const tx = padX + col * (tileW + colGap);
    const ty = gridY + row * (tileH + rowGap);

    drawRoundedRect(ctx, tx, ty, tileW, tileH, 18);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.fillStyle = 'rgba(148, 163, 184, 0.92)';
    ctx.font = `700 16px ${FONT_STACK}`;
    ctx.fillText(tile.label, tx + 22, ty + 31);

    ctx.fillStyle = '#f8fafc';
    ctx.font = `700 25px ${FONT_STACK}`;
    ctx.fillText(wrapTextLines(ctx, tile.value, tileW - 44, 1)[0], tx + 22, ty + 64);
  });

  // Surrounding hours trend strip at bottom
  const stripY = gridY + 4 * (tileH + rowGap) + 12;
  const stripH = 142;
  const windowHours = surroundingHours.length >= 3 ? surroundingHours.slice(0, 5) : [hour];
  drawRoundedRect(ctx, padX, stripY, W - padX * 2, stripH, 22);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.lineWidth = 1.25;
  ctx.stroke();

  const colW = (W - padX * 2 - 24) / Math.max(1, windowHours.length);
  ctx.textAlign = 'center';
  windowHours.forEach((h, i) => {
    const cx = padX + 12 + colW * i + colW / 2;
    const isSelected = h.time === hour.time;
    if (isSelected) {
      drawRoundedRect(ctx, padX + 18 + colW * i, stripY + 12, colW - 12, stripH - 24, 16);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.20)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.fillStyle = isSelected ? '#7dd3fc' : 'rgba(203, 213, 225, 0.82)';
    ctx.font = `700 19px ${FONT_STACK}`;
    ctx.fillText(formatHourLabel(h.time, 1), cx, stripY + 40);

    drawWeatherVector(ctx, h.icon, cx, stripY + 76, 0.36);

    ctx.fillStyle = '#ffffff';
    ctx.font = `700 24px ${FONT_STACK}`;
    ctx.fillText(formatTemp(h.tempF, units), cx, stripY + 118);
  });
  ctx.textAlign = 'left';

  ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
  ctx.font = `500 20px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.fillText(
    'NOAA / NWS · 3 km HRRR  ·  Ad-free & private at publicsky.app',
    W / 2,
    H - 42,
  );
  ctx.textAlign = 'left';

  const blob = await canvasToPngBlob(canvas);
  const previewUrl = URL.createObjectURL(blob);

  return {
    blob,
    previewUrl,
    filename: `publicsky-${slugifyFilename(location.name)}-${slugifyFilename(hourTitle)}.png`,
    title: `${location.name} (${hourTitle}) — ${formatTemp(hour.tempF, units)} ${hour.condition}`,
    text: `${location.name} forecast for ${hourTitle}: ${formatTemp(hour.tempF, units)}, ${hour.condition} (${hour.precipProb}% precip) — via publicsky.app`,
  };
}

/**
 * Render a clean 1080×1080 PNG forecast card for a specific day in the 7-day forecast.
 */
export async function renderDailyShareCard(
  forecast: ForecastResponse,
  day: DailyPoint,
  dayIndex: number,
  units: UnitSystem,
): Promise<ShareCardArtifact> {
  const W = 1080;
  const H = 1080;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const { location } = forecast;
  const theme = getShareCardTheme(day.icon, true);
  const dateHeading =
    dayIndex === 0
      ? `Today · ${formatWeekdayMonthDay(day.date)}`
      : formatWeekdayMonthDay(day.date);

  const bg = ctx.createLinearGradient(0, 0, W * 0.4, H);
  bg.addColorStop(0, theme.bgTop);
  bg.addColorStop(0.55, theme.bgMid);
  bg.addColorStop(1, theme.bgBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const orb = ctx.createRadialGradient(W * 0.78, H * 0.24, 30, W * 0.78, H * 0.24, 420);
  orb.addColorStop(0, theme.glow);
  orb.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = orb;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 24, 24, W - 48, H - 48, 36);
  ctx.stroke();

  const padX = 72;

  // Top bar
  drawBrandMark(ctx, padX, 62, 48);
  ctx.fillStyle = '#f8fafc';
  ctx.font = `700 28px ${FONT_STACK}`;
  ctx.textBaseline = 'middle';
  ctx.fillText('PublicSky', padX + 64, 87);

  const pillText = 'publicsky.app';
  ctx.font = `600 22px ${FONT_STACK}`;
  const pillW = ctx.measureText(pillText).width + 44;
  drawRoundedRect(ctx, W - padX - pillW, 64, pillW, 44, 22);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#e2e8f0';
  ctx.textAlign = 'center';
  ctx.fillText(pillText, W - padX - pillW / 2, 87);
  ctx.textAlign = 'left';

  // Location & Day pill
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 48px ${FONT_STACK}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(wrapTextLines(ctx, location.name, W - padX * 2, 1)[0], padX, 186);

  const dayBadge = `DAILY FORECAST  ·  ${dateHeading.toUpperCase()}`;
  ctx.font = `700 20px ${FONT_STACK}`;
  const badgeW = Math.min(W - padX * 2, ctx.measureText(dayBadge).width + 36);
  drawRoundedRect(ctx, padX, 206, badgeW, 42, 14);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#7dd3fc';
  ctx.textBaseline = 'middle';
  ctx.fillText(wrapTextLines(ctx, dayBadge, badgeW - 24, 1)[0], padX + 18, 227);
  ctx.textBaseline = 'alphabetic';

  // High / Low hero + icon
  const heroTop = 286;
  ctx.fillStyle = '#ffffff';
  ctx.font = `300 132px ${FONT_STACK}`;
  const hiText = formatTemp(day.tempHighF, units);
  ctx.fillText(hiText, padX - 4, heroTop + 114);
  const hiW = ctx.measureText(hiText).width;

  ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
  ctx.font = `300 84px ${FONT_STACK}`;
  const loText = `/ ${formatTemp(day.tempLowF, units)}`;
  ctx.fillText(loText, padX + hiW + 14, heroTop + 114);

  ctx.fillStyle = '#f8fafc';
  ctx.font = `600 32px ${FONT_STACK}`;
  ctx.fillText(
    `${day.shortCondition}${day.precipProb >= 15 ? `  ·  ${day.precipProb}% precip` : ''}`,
    padX,
    heroTop + 164,
  );

  drawWeatherVector(ctx, day.icon, W - padX - 88, heroTop + 76, 1.55);

  // Day narrative summary
  const sumY = heroTop + 216;
  ctx.fillStyle = '#e2e8f0';
  ctx.font = `500 26px ${FONT_STACK}`;
  const sumLines = wrapTextLines(ctx, day.summary, W - padX * 2, 3);
  sumLines.forEach((line, idx) => {
    ctx.fillText(line, padX, sumY + idx * 36);
  });

  // Hourly progression across the day (up to 6 evenly spaced slots)
  const panelY = Math.max(608, sumY + sumLines.length * 36 + 24);
  const panelH = 224;
  drawRoundedRect(ctx, padX, panelY, W - padX * 2, panelH, 24);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = 'rgba(203, 213, 225, 0.82)';
  ctx.font = `700 18px ${FONT_STACK}`;
  ctx.fillText('HOURLY PROGRESSION', padX + 28, panelY + 36);

  const sampleHours: HourlyPoint[] = [];
  if (day.hourly.length <= 6) {
    sampleHours.push(...day.hourly);
  } else {
    const step = (day.hourly.length - 1) / 5;
    for (let i = 0; i < 6; i++) {
      sampleHours.push(day.hourly[Math.round(i * step)]);
    }
  }

  if (sampleHours.length > 0) {
    const colW = (W - padX * 2 - 40) / sampleHours.length;
    ctx.textAlign = 'center';
    sampleHours.forEach((h, i) => {
      const cx = padX + 20 + colW * i + colW / 2;
      ctx.fillStyle = 'rgba(203, 213, 225, 0.88)';
      ctx.font = `600 20px ${FONT_STACK}`;
      ctx.fillText(formatHourLabel(h.time, 1), cx, panelY + 76);

      drawWeatherVector(ctx, h.icon, cx, panelY + 120, 0.42);

      ctx.fillStyle = '#ffffff';
      ctx.font = `700 26px ${FONT_STACK}`;
      ctx.fillText(formatTemp(h.tempF, units), cx, panelY + 178);

      if (h.precipProb >= 15) {
        ctx.fillStyle = '#7dd3fc';
        ctx.font = `600 17px ${FONT_STACK}`;
        ctx.fillText(`${Math.round(h.precipProb)}%`, cx, panelY + 204);
      }
    });
    ctx.textAlign = 'left';
  } else {
    ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
    ctx.font = `500 22px ${FONT_STACK}`;
    ctx.fillText('Full day outlook powered by NOAA/NWS & open models.', padX + 28, panelY + 116);
  }

  // Bottom 4-metric strip
  const metricsY = panelY + panelH + 20;
  const metricsH = 104;
  const precipVal =
    day.snowIn >= 0.1
      ? `${formatPrecipAmount(day.snowIn, units)} snow`
      : day.precipIn >= 0.01
        ? formatPrecipAmount(day.precipIn, units)
        : `${day.precipProb}%`;

  const metrics = [
    { label: 'PRECIP', value: precipVal },
    { label: 'MAX WIND', value: formatWind(day.windMaxMph, units) },
    { label: 'UV MAX', value: `${Math.round(day.uvMax)} (${formatUvCategory(day.uvMax)})` },
    {
      label: 'DAYLIGHT',
      value:
        day.sunrise && day.sunset
          ? `${formatClockTime(day.sunrise).replace(' AM', 'a')}–${formatClockTime(day.sunset).replace(' PM', 'p')}`
          : '—',
    },
  ];
  const gap = 16;
  const tileW = (W - padX * 2 - gap * 3) / 4;
  metrics.forEach((m, i) => {
    const tx = padX + i * (tileW + gap);
    drawRoundedRect(ctx, tx, metricsY, tileW, metricsH, 20);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.fillStyle = 'rgba(148, 163, 184, 0.9)';
    ctx.font = `700 16px ${FONT_STACK}`;
    ctx.fillText(m.label, tx + 20, metricsY + 36);

    ctx.fillStyle = '#f8fafc';
    ctx.font = `700 23px ${FONT_STACK}`;
    ctx.fillText(wrapTextLines(ctx, m.value, tileW - 36, 1)[0], tx + 20, metricsY + 76);
  });

  ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
  ctx.font = `500 20px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.fillText(
    'NOAA / NWS · NBM · ECMWF  ·  Ad-free & private at publicsky.app',
    W / 2,
    H - 42,
  );
  ctx.textAlign = 'left';

  const blob = await canvasToPngBlob(canvas);
  const previewUrl = URL.createObjectURL(blob);

  return {
    blob,
    previewUrl,
    filename: `publicsky-${slugifyFilename(location.name)}-${day.date}.png`,
    title: `${location.name} (${dateHeading}) — H ${formatTemp(day.tempHighF, units)} / L ${formatTemp(day.tempLowF, units)}`,
    text: `${location.name} forecast for ${dateHeading}: High ${formatTemp(day.tempHighF, units)}, Low ${formatTemp(day.tempLowF, units)} · ${day.shortCondition} — via publicsky.app`,
  };
}

/**
 * Render a clean 1080×1080 Dark Sky-style 7-Day Forecast PNG card with proportional gradient range bars.
 */
export async function renderWeeklyShareCard(
  forecast: ForecastResponse,
  units: UnitSystem,
): Promise<ShareCardArtifact> {
  const W = 1080;
  const H = 1080;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const { location, daily, current } = forecast;
  const days = daily.slice(0, 7);
  const theme = getShareCardTheme(current.icon, current.isDay);

  const bg = ctx.createLinearGradient(0, 0, W * 0.4, H);
  bg.addColorStop(0, theme.bgTop);
  bg.addColorStop(0.55, theme.bgMid);
  bg.addColorStop(1, theme.bgBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const orb = ctx.createRadialGradient(W * 0.82, H * 0.18, 25, W * 0.82, H * 0.18, 400);
  orb.addColorStop(0, theme.glow);
  orb.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = orb;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 24, 24, W - 48, H - 48, 36);
  ctx.stroke();

  const padX = 72;

  // Top bar
  drawBrandMark(ctx, padX, 62, 48);
  ctx.fillStyle = '#f8fafc';
  ctx.font = `700 28px ${FONT_STACK}`;
  ctx.textBaseline = 'middle';
  ctx.fillText('PublicSky', padX + 64, 87);

  const pillText = 'publicsky.app';
  ctx.font = `600 22px ${FONT_STACK}`;
  const pillW = ctx.measureText(pillText).width + 44;
  drawRoundedRect(ctx, W - padX - pillW, 64, pillW, 44, 22);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#e2e8f0';
  ctx.textAlign = 'center';
  ctx.fillText(pillText, W - padX - pillW / 2, 87);
  ctx.textAlign = 'left';

  // Location & date span
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 48px ${FONT_STACK}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(wrapTextLines(ctx, location.name, W - padX * 2, 1)[0], padX, 186);

  const rangeText =
    days.length >= 2
      ? `7-Day Forecast  ·  ${formatMonthDay(days[0].date)} – ${formatMonthDay(days[days.length - 1].date)}`
      : '7-Day Forecast';
  ctx.fillStyle = '#7dd3fc';
  ctx.font = `600 24px ${FONT_STACK}`;
  ctx.fillText(rangeText, padX, 226);

  // Glass container for 7-day rows
  const boxY = 258;
  const boxH = 724;
  drawRoundedRect(ctx, padX, boxY, W - padX * 2, boxH, 28);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const weekMin = Math.min(...days.map((d) => d.tempLowF));
  const weekMax = Math.max(...days.map((d) => d.tempHighF));
  const weekSpan = Math.max(1, weekMax - weekMin);

  const rowH = (boxH - 36) / Math.max(1, days.length);
  const barX = padX + 390;
  const barW = W - padX * 2 - 498;

  days.forEach((day, idx) => {
    const ry = boxY + 18 + idx * rowH;
    const midY = ry + rowH / 2;

    if (idx > 0) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padX + 28, ry);
      ctx.lineTo(W - padX - 28, ry);
      ctx.stroke();
    }

    // Day name & short date
    ctx.fillStyle = idx === 0 ? '#7dd3fc' : '#ffffff';
    ctx.font = `700 26px ${FONT_STACK}`;
    ctx.textBaseline = 'middle';
    ctx.fillText(formatDayName(day.date, idx), padX + 32, midY - 12);

    ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
    ctx.font = `500 18px ${FONT_STACK}`;
    ctx.fillText(formatMonthDay(day.date), padX + 32, midY + 16);

    // Weather vector icon
    drawWeatherVector(ctx, day.icon, padX + 196, midY, 0.44);

    // Precip probability
    if (day.precipProb >= 15) {
      ctx.fillStyle = '#38bdf8';
      ctx.font = `700 21px ${FONT_STACK}`;
      ctx.fillText(`${Math.round(day.precipProb)}%`, padX + 240, midY);
    }

    // Low temp
    ctx.fillStyle = 'rgba(203, 213, 225, 0.85)';
    ctx.font = `600 26px ${FONT_STACK}`;
    ctx.textAlign = 'right';
    ctx.fillText(formatTemp(day.tempLowF, units), barX - 18, midY);

    // Proportional Dark Sky gradient range bar
    const trackH = 14;
    const trackY = midY - trackH / 2;
    drawRoundedRect(ctx, barX, trackY, barW, trackH, 7);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
    ctx.fill();

    const leftFrac = (day.tempLowF - weekMin) / weekSpan;
    const widthFrac = Math.max(0.1, (day.tempHighF - day.tempLowF) / weekSpan);
    const fillX = barX + leftFrac * barW;
    const fillW = Math.min(barW - leftFrac * barW, widthFrac * barW);

    const barGrad = ctx.createLinearGradient(fillX, 0, fillX + fillW, 0);
    barGrad.addColorStop(0, tempToColor(day.tempLowF));
    barGrad.addColorStop(0.5, tempToColor((day.tempLowF + day.tempHighF) / 2));
    barGrad.addColorStop(1, tempToColor(day.tempHighF));

    drawRoundedRect(ctx, fillX, trackY, fillW, trackH, 7);
    ctx.fillStyle = barGrad;
    ctx.fill();

    // High temp
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 28px ${FONT_STACK}`;
    ctx.textAlign = 'right';
    ctx.fillText(formatTemp(day.tempHighF, units), W - padX - 30, midY);
    ctx.textAlign = 'left';
  });

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.85)';
  ctx.font = `500 20px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.fillText(
    'NOAA / NWS · NBM · ECMWF  ·  Ad-free & private at publicsky.app',
    W / 2,
    H - 42,
  );
  ctx.textAlign = 'left';

  const blob = await canvasToPngBlob(canvas);
  const previewUrl = URL.createObjectURL(blob);

  return {
    blob,
    previewUrl,
    filename: `publicsky-${slugifyFilename(location.name)}-7day.png`,
    title: `${location.name} 7-Day Forecast`,
    text: `${location.name} 7-day weather forecast — via publicsky.app`,
  };
}
