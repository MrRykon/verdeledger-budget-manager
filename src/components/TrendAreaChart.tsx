import { useId, useState } from 'react';
import type { MonthlySummary, UnifiedMonthSummary } from '../types/finance';
import { formatCurrency, formatMonthLabel, formatShortMonthLabel } from '../utils/format';

interface TrendAreaChartProps {
  data: Array<MonthlySummary | UnifiedMonthSummary>;
  currency?: string;
}

export function TrendAreaChart({ data, currency = 'USD' }: TrendAreaChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const gradientId = useId();

  if (data.length === 0) {
    return (
      <div className="empty-state">
        Add monthly entries to see your net cash-flow trend.
      </div>
    );
  }

  const values = data.map((d) => d.netCashFlow);
  const rawMin = Math.min(0, ...values);
  const rawMax = Math.max(100, ...values);
  const range = Math.max(100, rawMax - rawMin);
  const padMax = rawMax + range * 0.1;
  const padMin = rawMin < 0 ? rawMin - range * 0.1 : 0;
  const totalSpan = Math.max(1, padMax - padMin);

  const width = 620;
  const height = 230;
  const padLeft = 60;
  const padRight = 22;
  const padTop = 20;
  const padBottom = 34;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const xForIdx = (idx: number) =>
    data.length === 1
      ? padLeft + chartW / 2
      : padLeft + (idx / (data.length - 1)) * chartW;
  const yForVal = (val: number) =>
    padTop + ((padMax - val) / totalSpan) * chartH;

  const zeroY = yForVal(0);
  const points = data.map((item, idx) => ({
    x: xForIdx(idx),
    y: yForVal(item.netCashFlow),
    item,
  }));

  const linePath = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');

  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${zeroY.toFixed(
          1
        )} L ${points[0].x.toFixed(1)} ${zeroY.toFixed(1)} Z`
      : '';

  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null;
  const ticks = [padMin, (padMin + padMax) / 2, padMax];

  const formatTick = (val: number): string => {
    const abs = Math.abs(val);
    const sign = val < 0 ? '-' : '';
    if (abs >= 1000) {
      const k = abs / 1000;
      return `${sign}$${Number.isInteger(k) ? k : k.toFixed(1)}k`;
    }
    return `${sign}$${abs.toFixed(0)}`;
  };

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
          marginBottom: 10,
          minHeight: 26,
        }}
      >
        <div className="chart-legend">
          <span>
            <span className="legend-dot" style={{ backgroundColor: 'var(--primary)' }} />
            Money Left Over (Monthly Trend)
          </span>
        </div>
        {hovered ? (
          <div
            className="tabular-nums"
            style={{
              fontSize: 12,
              color: 'var(--text-muted)',
              display: 'flex',
              gap: 10,
              flexWrap: 'wrap',
              padding: '2px 8px',
              borderRadius: 6,
              backgroundColor: 'var(--surface-elevated)',
              border: '1px solid var(--border)',
            }}
          >
            <strong style={{ color: 'var(--text)' }}>
              {formatMonthLabel(hovered.monthKey)}:
            </strong>
            <span
              style={{
                color: hovered.netCashFlow >= 0 ? 'var(--success)' : 'var(--danger)',
                fontWeight: 700,
              }}
            >
              {hovered.netCashFlow >= 0 ? '+' : ''}
              {formatCurrency(hovered.netCashFlow, currency)}
            </span>
          </div>
        ) : (
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Hover any point to inspect
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
        role="img"
        aria-label="Monthly net cash flow area trend chart"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.28} />
            <stop offset="100%" stopColor="var(--primary)" stopOpacity={0.02} />
          </linearGradient>
        </defs>

        {ticks.map((val, i) => {
          const y = yForVal(val);
          return (
            <g key={i}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="var(--border)"
                strokeDasharray="4 4"
                strokeWidth={1}
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                fontSize={11}
                fill="var(--text-muted)"
              >
                {formatTick(val)}
              </text>
            </g>
          );
        })}

        {padMin < 0 && (
          <line
            x1={padLeft}
            x2={width - padRight}
            y1={zeroY}
            y2={zeroY}
            stroke="var(--border-strong)"
            strokeWidth={1.2}
          />
        )}

        {areaPath && <path d={areaPath} fill={`url(#${gradientId})`} />}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke="var(--primary)"
            strokeWidth={2.75}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {points.map((pt, idx) => {
          const isHovered = hoveredIdx === idx;
          return (
            <g
              key={pt.item.monthKey}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              style={{ cursor: 'pointer' }}
            >
              <circle
                cx={pt.x}
                cy={pt.y}
                r={18}
                fill="transparent"
              />
              <circle
                cx={pt.x}
                cy={pt.y}
                r={isHovered ? 6 : 4.2}
                fill={
                  pt.item.netCashFlow >= 0 ? 'var(--primary)' : 'var(--danger)'
                }
                stroke="var(--surface)"
                strokeWidth={2}
              />
              <text
                x={pt.x}
                y={height - 10}
                textAnchor="middle"
                fontSize={12}
                fontWeight={isHovered ? 700 : 500}
                fill={isHovered ? 'var(--text)' : 'var(--text-muted)'}
              >
                {formatShortMonthLabel(pt.item.monthKey)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
