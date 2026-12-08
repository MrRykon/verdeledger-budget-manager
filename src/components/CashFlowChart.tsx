import { useState } from 'react';
import type { MonthlySummary, UnifiedMonthSummary } from '../types/finance';
import { formatCurrency, formatMonthLabel, formatShortMonthLabel } from '../utils/format';

interface CashFlowChartProps {
  data: Array<MonthlySummary | UnifiedMonthSummary>;
  currency?: string;
}

export function CashFlowChart({ data, currency = 'USD' }: CashFlowChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (data.length === 0) {
    return (
      <div className="empty-state">
        Add income or spending to see your monthly chart.
      </div>
    );
  }

  const maxVal = Math.max(
    100,
    ...data.flatMap((d) => [d.income, d.expenses])
  );
  const magnitude = Math.pow(10, Math.floor(Math.log10(maxVal)));
  const niceMax = Math.ceil(maxVal / magnitude) * magnitude;

  const width = 620;
  const height = 248;
  const padLeft = 58;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 34;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;
  const groupW = chartW / data.length;
  const barW = Math.min(22, Math.max(10, groupW * 0.26));
  const barGap = 6;

  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null;

  const formatCompactTick = (val: number): string => {
    if (val >= 1000) {
      const k = val / 1000;
      return `$${Number.isInteger(k) ? k : k.toFixed(1)}k`;
    }
    return `$${val.toFixed(0)}`;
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
            <span className="legend-dot" style={{ backgroundColor: 'var(--success)' }} />
            Money In
          </span>
          <span>
            <span className="legend-dot" style={{ backgroundColor: 'var(--danger)' }} />
            Money Out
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
            <span style={{ color: 'var(--success)' }}>
              +{formatCurrency(hovered.income, currency)}
            </span>
            <span style={{ color: 'var(--danger)' }}>
              -{formatCurrency(hovered.expenses, currency)}
            </span>
            <span
              style={{
                color: hovered.netCashFlow >= 0 ? 'var(--primary)' : 'var(--danger)',
                fontWeight: 600,
              }}
            >
              Left {hovered.netCashFlow >= 0 ? '+' : ''}
              {formatCurrency(hovered.netCashFlow, currency)}
            </span>
          </div>
        ) : (
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Hover a month for exact totals
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
        role="img"
        aria-label="6-month money in versus money out bar chart"
      >
        {ticks.map((t) => {
          const y = padTop + chartH * (1 - t);
          const val = niceMax * t;
          return (
            <g key={t}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="var(--border)"
                strokeDasharray={t === 0 ? undefined : '4 4'}
                strokeWidth={1}
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                fontSize={11}
                fill="var(--text-muted)"
              >
                {formatCompactTick(val)}
              </text>
            </g>
          );
        })}

        {data.map((item, idx) => {
          const centerX = padLeft + groupW * idx + groupW / 2;
          const incomeH = (item.income / niceMax) * chartH;
          const expenseH = (item.expenses / niceMax) * chartH;
          const incomeY = padTop + chartH - incomeH;
          const expenseY = padTop + chartH - expenseH;
          const isHovered = hoveredIdx === idx;

          return (
            <g
              key={item.monthKey}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              style={{ cursor: 'pointer' }}
            >
              <rect
                x={centerX - groupW * 0.44}
                y={padTop}
                width={groupW * 0.88}
                height={chartH}
                rx={8}
                fill={isHovered ? 'var(--surface-hover)' : 'transparent'}
              />
              <rect
                x={centerX - barW - barGap / 2}
                y={incomeY}
                width={barW}
                height={Math.max(2, incomeH)}
                rx={4}
                fill="var(--success)"
                opacity={hoveredIdx === null || isHovered ? 0.94 : 0.4}
              />
              <rect
                x={centerX + barGap / 2}
                y={expenseY}
                width={barW}
                height={Math.max(2, expenseH)}
                rx={4}
                fill="var(--danger)"
                opacity={hoveredIdx === null || isHovered ? 0.9 : 0.4}
              />
              <text
                x={centerX}
                y={height - 10}
                textAnchor="middle"
                fontSize={12}
                fontWeight={isHovered ? 700 : 500}
                fill={isHovered ? 'var(--text)' : 'var(--text-muted)'}
              >
                {formatShortMonthLabel(item.monthKey)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
