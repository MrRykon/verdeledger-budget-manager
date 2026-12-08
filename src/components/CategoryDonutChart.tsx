import { useState } from 'react';
import type { CategoryBreakdownItem } from '../types/finance';
import { formatCurrency, formatPercentage } from '../utils/format';

interface CategoryDonutChartProps {
  items: CategoryBreakdownItem[];
  currency?: string;
  centerLabel?: string;
}

export function CategoryDonutChart({
  items,
  currency = 'USD',
  centerLabel = 'Total Spent',
}: CategoryDonutChartProps) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const total = items.reduce((sum, item) => sum + item.amount, 0);

  if (items.length === 0 || total <= 0) {
    return (
      <div className="empty-state">
        No spending recorded for this month yet.
      </div>
    );
  }

  const size = 172;
  const strokeWidth = 24;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  const topItems = items.slice(0, 5);
  const remainingItems = items.slice(5);
  const displayItems =
    remainingItems.length > 0
      ? [
          ...topItems,
          {
            category: 'Other categories',
            amount: remainingItems.reduce((s, i) => s + i.amount, 0),
            percentage: remainingItems.reduce((s, i) => s + i.percentage, 0),
            count: remainingItems.reduce((s, i) => s + i.count, 0),
            color: '#94a3b8',
          },
        ]
      : topItems;

  const activeItem = activeIdx !== null ? displayItems[activeIdx] : null;
  let cumulativeOffset = 0;

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'auto minmax(0, 1fr)',
        gap: 20,
        alignItems: 'center',
      }}
    >
      <div style={{ position: 'relative', width: size, height: size, margin: '0 auto' }}>
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          role="img"
          aria-label="Spending breakdown by category"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--border)"
            strokeWidth={strokeWidth}
          />
          {displayItems.map((item, idx) => {
            const fraction = item.amount / total;
            const dash = Math.max(0, fraction * circumference - 2);
            const dashOffset = -cumulativeOffset * circumference;
            cumulativeOffset += fraction;
            const isHighlighted = activeIdx === idx;

            return (
              <circle
                key={item.category}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={item.color}
                strokeWidth={isHighlighted ? strokeWidth + 4 : strokeWidth}
                opacity={activeIdx === null || isHighlighted ? 1 : 0.42}
                strokeDasharray={`${dash} ${circumference}`}
                strokeDashoffset={dashOffset}
                transform={`rotate(-90 ${size / 2} ${size / 2})`}
                style={{ cursor: 'pointer', transition: 'opacity 0.15s ease, stroke-width 0.15s ease' }}
                onMouseEnter={() => setActiveIdx(idx)}
                onMouseLeave={() => setActiveIdx(null)}
                onClick={() => setActiveIdx(isHighlighted ? null : idx)}
              />
            );
          })}
        </svg>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            textAlign: 'center',
            padding: 18,
            pointerEvents: 'none',
          }}
        >
          <span
            style={{
              fontSize: 11,
              color: 'var(--text-muted)',
              fontWeight: 600,
              maxWidth: '100%',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {activeItem ? activeItem.category : centerLabel}
          </span>
          <span
            className="tabular-nums"
            style={{ fontSize: 15, fontWeight: 800, color: 'var(--text)', marginTop: 2 }}
          >
            {formatCurrency(activeItem ? activeItem.amount : total, currency)}
          </span>
          {activeItem && (
            <span style={{ fontSize: 11, color: 'var(--primary)', fontWeight: 700 }}>
              {formatPercentage(activeItem.percentage, 1)}
            </span>
          )}
        </div>
      </div>

      <div className="list-stack" style={{ gap: 6 }}>
        {displayItems.map((item, idx) => {
          const isHighlighted = activeIdx === idx;
          return (
            <button
              key={item.category}
              type="button"
              onMouseEnter={() => setActiveIdx(idx)}
              onMouseLeave={() => setActiveIdx(null)}
              onClick={() => setActiveIdx(isHighlighted ? null : idx)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                fontSize: 13,
                padding: '6px 8px',
                borderRadius: 8,
                border: '1px solid transparent',
                borderColor: isHighlighted ? 'var(--border-strong)' : 'transparent',
                backgroundColor: isHighlighted ? 'var(--surface-elevated)' : 'transparent',
                textAlign: 'left',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 3,
                    backgroundColor: item.color,
                    flexShrink: 0,
                  }}
                />
                <span
                  style={{
                    fontWeight: isHighlighted ? 700 : 500,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {item.category}
                </span>
              </div>
              <div className="tabular-nums" style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                  {formatPercentage(item.percentage, 0)}
                </span>
                <span style={{ fontWeight: 600 }}>{formatCurrency(item.amount, currency)}</span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
