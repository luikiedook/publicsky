import type { ModelConfidence, UnitSystem } from '../../../shared/types';
import { ModalDialog } from '../../components/ModalDialog';
import { formatPrecipAmount, formatTemp } from '../../lib/format';

interface ModelCompareDialogProps {
  open: boolean;
  onClose: () => void;
  confidence: ModelConfidence;
  units: UnitSystem;
}

const MODEL_COLORS: Record<string, string> = {
  nws: '#38bdf8',
  hrrr: '#34d399',
  nbm: '#fbbf24',
  ecmwf: '#c084fc',
  gfs: '#fb7185',
};

export function ModelCompareDialog({
  open,
  onClose,
  confidence,
  units,
}: ModelCompareDialogProps) {
  const activeModels = confidence.models.filter((m) => m.available);

  // Build 24-hour multi-model overlay chart bounds
  const allTemps = activeModels.flatMap((m) =>
    m.hourlyTemps.map((p) => p.tempF).filter((t): t is number => t !== null),
  );
  const minT = allTemps.length ? Math.min(...allTemps) - 2 : 40;
  const maxT = allTemps.length ? Math.max(...allTemps) + 2 : 70;
  const spanT = Math.max(4, maxT - minT);

  const w = 480;
  const h = 150;
  const padL = 36;
  const padR = 12;
  const padT = 12;
  const padB = 24;
  const cw = w - padL - padR;
  const ch = h - padT - padB;

  const yFor = (tempF: number) => padT + ch - ((tempF - minT) / spanT) * ch;

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Forecast Model Comparison"
      subtitle={confidence.label}
    >
      <div className="space-y-4">
        <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          {confidence.summary} PublicSky blends official NWS human-refined forecasts with NOAA HRRR,
          NBM, and ECMWF so you get a single clear forecast with full transparency underneath.
        </p>

        {/* Multi-model 24h temperature overlay chart */}
        {allTemps.length > 0 && (
          <div
            className="rounded-xl p-3"
            style={{ backgroundColor: 'var(--bg-surface-subtle)' }}
          >
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold">Next 24h Temperature Spread</span>
              <div className="flex flex-wrap gap-2.5 text-2xs">
                {activeModels.map((m) => (
                  <span key={m.id} className="inline-flex items-center gap-1">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: MODEL_COLORS[m.id] ?? '#94a3b8' }}
                    />
                    <span>{m.name}</span>
                  </span>
                ))}
              </div>
            </div>

            <svg
              viewBox={`0 0 ${w} ${h}`}
              className="h-auto w-full"
              role="img"
              aria-label="24-hour multi-model temperature comparison chart"
            >
              {[minT, (minT + maxT) / 2, maxT].map((val, idx) => {
                const y = yFor(val);
                return (
                  <g key={idx}>
                    <line
                      x1={padL}
                      x2={w - padR}
                      y1={y}
                      y2={y}
                      stroke="currentColor"
                      strokeOpacity="0.12"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={padL - 6}
                      y={y + 3.5}
                      textAnchor="end"
                      style={{ fontSize: 'calc(10px * var(--font-scale-display))' }}
                      fill="var(--text-muted)"
                      className="tabular-nums"
                    >
                      {formatTemp(val, units)}
                    </text>
                  </g>
                );
              })}

              {activeModels.map((model) => {
                const pts = model.hourlyTemps
                  .map((p, idx) => {
                    if (p.tempF === null) return null;
                    const x =
                      padL +
                      (idx / Math.max(1, model.hourlyTemps.length - 1)) * cw;
                    return `${x.toFixed(1)},${yFor(p.tempF).toFixed(1)}`;
                  })
                  .filter((p): p is string => p !== null);

                if (pts.length < 2) return null;
                return (
                  <polyline
                    key={model.id}
                    points={pts.join(' ')}
                    fill="none"
                    stroke={MODEL_COLORS[model.id] ?? '#94a3b8'}
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                );
              })}

              {[0, 6, 12, 18, 23].map((hr) => {
                const x = padL + (hr / 23) * cw;
                return (
                  <text
                    key={hr}
                    x={x}
                    y={h - 6}
                    textAnchor={hr === 0 ? 'start' : hr === 23 ? 'end' : 'middle'}
                    style={{ fontSize: 'calc(10px * var(--font-scale-display))' }}
                    fill="var(--text-muted)"
                    className="tabular-nums"
                  >
                    {hr === 0 ? 'Now' : `+${hr}h`}
                  </text>
                );
              })}
            </svg>
          </div>
        )}

        {/* Per-model summary table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr
                style={{
                  borderBottom: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                <th className="py-2 pr-3 font-medium">Source</th>
                <th className="py-2 px-2 font-medium text-right">24h H / L</th>
                <th className="py-2 px-2 font-medium text-right">24h Precip</th>
                <th className="py-2 pl-2 font-medium text-right">Day 3 H / L</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
              {confidence.models.map((m) => (
                <tr key={m.id} style={{ borderColor: 'var(--border-hairline)' }}>
                  <td className="py-2.5 pr-3">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: MODEL_COLORS[m.id] ?? '#94a3b8' }}
                        aria-hidden="true"
                      />
                      <div>
                        <div className="font-semibold">{m.name}</div>
                        <div className="text-2xs" style={{ color: 'var(--text-muted)' }}>
                          {m.subtitle}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="py-2.5 px-2 text-right font-medium">
                    {m.available
                      ? `${formatTemp(m.next24hHighF, units)} / ${formatTemp(m.next24hLowF, units)}`
                      : 'N/A'}
                  </td>
                  <td className="py-2.5 px-2 text-right">
                    {m.next24hPrecipIn !== null
                      ? formatPrecipAmount(m.next24hPrecipIn, units)
                      : '—'}
                  </td>
                  <td className="py-2.5 pl-2 text-right">
                    {m.day3HighF !== null
                      ? `${formatTemp(m.day3HighF, units)} / ${formatTemp(m.day3LowF, units)}`
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </ModalDialog>
  );
}
