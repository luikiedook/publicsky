import { useId } from 'react';
import { CloudRain, Radio } from 'lucide-react';
import type { NextHourForecast, UnitSystem } from '../../../shared/types';
import { formatPrecipRate } from '../../lib/format';

interface NextHourPrecipProps {
  nextHour: NextHourForecast;
  units: UnitSystem;
}

/**
 * Dark Sky-inspired hyperlocal next-hour precipitation graph.
 * Anchored at t=0 by live NEXRAD Doppler reflectivity and extended via 3 km HRRR 15-min curves.
 */
export function NextHourPrecip({ nextHour, units }: NextHourPrecipProps) {
  const gradId = useId();
  const { headline, sublabel, hasPrecip, radarGroundTruth, points } = nextHour;

  // Determine vertical scale (cap at least 10 mm/hr so light rain looks calm and heavy rain climbs high)
  const maxRate = Math.max(10, ...points.map((p) => p.precipRateMmHr * 1.15));
  const width = 560;
  const height = 132;
  const padLeft = 44;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 26;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const xFor = (idx: number) =>
    padLeft + (idx / Math.max(1, points.length - 1)) * chartW;
  const yFor = (mmHr: number) =>
    padTop + chartH - Math.min(1, mmHr / maxRate) * chartH;

  const lineCoords = points.map((p, idx) => ({
    x: xFor(idx),
    y: yFor(p.precipRateMmHr),
    point: p,
  }));

  const linePath = lineCoords
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');

  const areaPath =
    lineCoords.length > 0
      ? `${linePath} L ${lineCoords[lineCoords.length - 1].x.toFixed(1)} ${(padTop + chartH).toFixed(1)} L ${lineCoords[0].x.toFixed(1)} ${(padTop + chartH).toFixed(1)} Z`
      : '';

  const dominantSnow = points.some((p) => p.precipType === 'snow');
  const dominantMix = points.some((p) => p.precipType === 'mix');
  const strokeColor = dominantSnow ? '#67e8f9' : dominantMix ? '#a78bfa' : '#38bdf8';

  const guides = [
    { label: 'Heavy', mmHr: 7.6 },
    { label: 'Mod', mmHr: 2.5 },
    { label: 'Light', mmHr: 0.6 },
  ];

  const peakPoint = points.reduce(
    (best, cur) => (cur.precipRateMmHr > best.precipRateMmHr ? cur : best),
    points[0],
  );

  return (
    <section aria-label="Next-hour precipitation" className="ps-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <CloudRain
            size={18}
            className="mt-0.5 shrink-0"
            style={{ color: hasPrecip ? strokeColor : 'var(--text-secondary)' }}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold leading-snug">{headline}</h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              {sublabel}
            </p>
          </div>
        </div>

        <div
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-2xs font-medium tabular-nums shrink-0"
          style={{
            backgroundColor: 'var(--bg-surface-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          <Radio
            size={12}
            className={
              radarGroundTruth.available && radarGroundTruth.dbz !== null
                ? 'text-sky-400'
                : 'text-emerald-400'
            }
            aria-hidden="true"
          />
          {radarGroundTruth.available ? (
            radarGroundTruth.dbz !== null ? (
              <span>NEXRAD {Math.round(radarGroundTruth.dbz)} dBZ</span>
            ) : (
              <span>NEXRAD Dry</span>
            )
          ) : (
            <span>HRRR 15-min</span>
          )}
        </div>
      </div>

      {hasPrecip ? (
        <div className="mt-3">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-auto w-full overflow-visible"
            role="img"
            aria-label={`Next-hour precipitation chart. ${headline}. Peak rate ${formatPrecipRate(peakPoint?.precipRateMmHr ?? 0, units)}.`}
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={strokeColor} stopOpacity="0.45" />
                <stop offset="100%" stopColor={strokeColor} stopOpacity="0.03" />
              </linearGradient>
            </defs>

            {guides.map((g) => {
              const y = yFor(g.mmHr);
              return (
                <g key={g.label}>
                  <line
                    x1={padLeft}
                    x2={width - padRight}
                    y1={y}
                    y2={y}
                    stroke="currentColor"
                    strokeOpacity="0.12"
                    strokeDasharray="3 4"
                  />
                  <text
                    x={padLeft - 6}
                    y={y + 3}
                    textAnchor="end"
                    style={{ fontSize: 'calc(10px * var(--font-scale-display))' }}
                    fill="var(--text-muted)"
                  >
                    {g.label}
                  </text>
                </g>
              );
            })}

            <line
              x1={padLeft}
              x2={width - padRight}
              y1={padTop + chartH}
              y2={padTop + chartH}
              stroke="currentColor"
              strokeOpacity="0.18"
            />

            <path d={areaPath} fill={`url(#${gradId})`} />
            <path
              d={linePath}
              fill="none"
              stroke={strokeColor}
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />

            {lineCoords.map(({ x, point }, idx) => {
              if (point.minutesFromNow % 15 !== 0) return null;
              return (
                <text
                  key={idx}
                  x={x}
                  y={height - 6}
                  textAnchor={idx === 0 ? 'start' : idx === lineCoords.length - 1 ? 'end' : 'middle'}
                  style={{ fontSize: 'calc(10.5px * var(--font-scale-display))' }}
                  fill="var(--text-secondary)"
                  className="tabular-nums"
                >
                  {point.minutesFromNow === 0 ? 'Now' : `${point.minutesFromNow}m`}
                </text>
              );
            })}
          </svg>

          {peakPoint && peakPoint.precipRateMmHr > 0 && (
            <div
              className="mt-1 flex flex-wrap items-center justify-between gap-1 text-2xs tabular-nums"
              style={{ color: 'var(--text-secondary)' }}
            >
              <span>Peak rate: {formatPrecipRate(peakPoint.precipRateMmHr, units)}</span>
              <span>
                {radarGroundTruth.available
                  ? 't=0 anchored to live NEXRAD Doppler'
                  : '15-min HRRR curve'}
              </span>
            </div>
          )}
        </div>
      ) : (
        <div
          className="mt-3 flex items-center justify-between rounded-xl px-3 py-2 text-xs tabular-nums"
          style={{
            backgroundColor: 'var(--bg-surface-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          <span>Now</span>
          <div className="mx-3 h-1 flex-1 rounded-full bg-current opacity-15" />
          <span>+15m</span>
          <div className="mx-3 h-1 flex-1 rounded-full bg-current opacity-15" />
          <span>+30m</span>
          <div className="mx-3 h-1 flex-1 rounded-full bg-current opacity-15" />
          <span>+45m</span>
          <div className="mx-3 h-1 flex-1 rounded-full bg-current opacity-15" />
          <span>+60m</span>
        </div>
      )}
    </section>
  );
}
