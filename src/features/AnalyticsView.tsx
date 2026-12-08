import React, { useContext, useMemo, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Lightbulb,
  PieChart,
  Target,
  TrendingUp,
} from 'lucide-react';
import { AuthContext } from '../store/AuthContext';
import { useFinance } from '../store/FinanceContext';
import {
  calculate503020Breakdown,
  calculateFinancialHealthScore,
  calculateGoalProgress,
  calculateNetWorth,
  calculateUnifiedCategoryBreakdown,
  calculateUnifiedMonthSummary,
  calculateUnifiedMonthlyTrends,
  generateInsights,
  getRecentMonthKeys,
} from '../utils/finance';
import {
  formatCurrency,
  formatMonthLabel,
  formatPercentage,
  formatShortMonthLabel,
  getMonthKey,
} from '../utils/format';
import { computeLineItemTotals } from '../utils/worksheet';

export const AnalyticsView: React.FC = () => {
  const auth = useContext(AuthContext);
  const {
    state,
    transactions,
    budgets,
    goals,
    accounts,
    debts,
    worksheets,
    selectedMonth,
    setSelectedMonth,
    currency,
  } = useFinance();

  const currentMonth = getMonthKey();
  const [showDetailed, setShowDetailed] = useState(false);
  const [activeSliceCategory, setActiveSliceCategory] = useState<string | null>(
    null
  );
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);

  const monthOptions = useMemo(() => {
    const set = new Set<string>(getRecentMonthKeys(6, currentMonth));
    set.add(selectedMonth);
    for (const tx of transactions) {
      if (tx.date.length >= 7) set.add(tx.date.slice(0, 7));
    }
    for (const mk of Object.keys(worksheets)) {
      set.add(mk);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [transactions, worksheets, currentMonth, selectedMonth]);

  const summary = useMemo(
    () => calculateUnifiedMonthSummary(state, selectedMonth),
    [state, selectedMonth]
  );

  const netWorthSummary = useMemo(
    () => calculateNetWorth(accounts, debts),
    [accounts, debts]
  );

  const healthScore = useMemo(
    () =>
      calculateFinancialHealthScore(
        state,
        auth?.activeUser ?? null,
        selectedMonth
      ),
    [state, auth?.activeUser, selectedMonth]
  );

  const rule503020 = useMemo(
    () => calculate503020Breakdown(transactions, selectedMonth),
    [transactions, selectedMonth]
  );

  const trends = useMemo(
    () => calculateUnifiedMonthlyTrends(state, 6, selectedMonth),
    [state, selectedMonth]
  );

  const expenseBreakdown = useMemo(
    () => calculateUnifiedCategoryBreakdown(state, selectedMonth, 'expense'),
    [state, selectedMonth]
  );

  const incomeBreakdown = useMemo(
    () => calculateUnifiedCategoryBreakdown(state, selectedMonth, 'income'),
    [state, selectedMonth]
  );

  const sheetComparisonItems = useMemo(() => {
    const sheet = worksheets[selectedMonth];
    if (!sheet || sheet.expenses.length === 0) return [];
    return sheet.expenses
      .map((item) => {
        const totals = computeLineItemTotals(item);
        return {
          id: item.id,
          name: item.name,
          today: totals.current,
          planned: totals.future,
        };
      })
      .filter((row) => row.today > 0 || row.planned > 0)
      .slice(0, 8);
  }, [worksheets, selectedMonth]);

  const targetSavingsRate = auth?.activeUser?.targetSavingsRate ?? 20;

  const insights = useMemo(
    () =>
      generateInsights(transactions, budgets, goals, selectedMonth, currency, {
        accounts,
        debts,
        profile: auth?.activeUser ?? null,
      }),
    [
      transactions,
      budgets,
      goals,
      selectedMonth,
      currency,
      accounts,
      debts,
      auth?.activeUser,
    ]
  );

  const maxTrendValue = useMemo(() => {
    const peak = trends.reduce(
      (max, m) => Math.max(max, m.income, m.expenses),
      0
    );
    return peak > 0 ? peak : 1000;
  }, [trends]);

  const chartHeight = 200;
  const chartTopPad = 16;
  const chartBottomPad = 32;
  const plotHeight = chartHeight - chartTopPad - chartBottomPad;

  // Area chart geometry for 6-month Net Flow
  const areaGeometry = useMemo(() => {
    const w = 560;
    const h = 160;
    const padX = 28;
    const padY = 18;
    const usableW = w - padX * 2;
    const usableH = h - padY * 2;

    const minVal = Math.min(0, ...trends.map((t) => t.netCashFlow));
    const maxVal = Math.max(100, ...trends.map((t) => t.netCashFlow));
    const range = maxVal - minVal || 1;
    const zeroY = padY + ((maxVal - 0) / range) * usableH;

    const points = trends.map((t, i) => {
      const x =
        trends.length > 1
          ? padX + (i / (trends.length - 1)) * usableW
          : padX + usableW / 2;
      const y = padY + ((maxVal - t.netCashFlow) / range) * usableH;
      return { ...t, x, y };
    });

    const linePath = points
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const areaPath =
      points.length > 0
        ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${zeroY.toFixed(1)} L ${points[0].x.toFixed(1)} ${zeroY.toFixed(1)} Z`
        : '';

    return { w, h, zeroY, points, linePath, areaPath };
  }, [trends]);

  // Interactive Donut geometry
  const donutSegments = useMemo(() => {
    const total = expenseBreakdown.reduce((s, item) => s + item.amount, 0);
    const radius = 58;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;

    return expenseBreakdown.slice(0, 7).map((item) => {
      const fraction = total > 0 ? item.amount / total : 0;
      const segLen = fraction * circumference;
      const segment = {
        ...item,
        radius,
        circumference,
        dashArray: `${segLen.toFixed(2)} ${(circumference - segLen).toFixed(2)}`,
        dashOffset: -offset,
      };
      offset += segLen;
      return segment;
    });
  }, [expenseBreakdown]);

  const highlightedSlice =
    donutSegments.find((s) => s.category === activeSliceCategory) ??
    donutSegments[0] ??
    null;

  const gradeBadgeClass =
    healthScore.grade === 'Excellent' || healthScore.grade === 'Good'
      ? 'badge-success'
      : healthScore.grade === 'Fair'
      ? 'badge-warning'
      : 'badge-danger';

  const maxSheetBar = useMemo(
    () =>
      sheetComparisonItems.reduce(
        (max, r) => Math.max(max, r.today, r.planned),
        0
      ) || 100,
    [sheetComparisonItems]
  );

  return (
    <div className="feature-page">
      <div className="feature-header">
        <div className="feature-title-group">
          <h2 className="feature-title">Charts & Summary</h2>
          <p className="feature-subtitle">
            Includes both your Money Log and Budget Sheet for{' '}
            {formatMonthLabel(selectedMonth)} without double-counting.
          </p>
        </div>

        <div className="feature-actions">
          <select
            className="select"
            aria-label="Select month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
          >
            {monthOptions.map((mk) => (
              <option key={mk} value={mk}>
                {formatMonthLabel(mk)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="feature-kpi-grid">
        <div className="feature-kpi-card">
          <span className="feature-kpi-label">Money Coming In</span>
          <span className="feature-kpi-value is-positive">
            {formatCurrency(summary.income, currency)}
          </span>
          <span className="feature-kpi-meta">
            {summary.hasSheetData
              ? 'Budget Sheet + Money Log'
              : formatMonthLabel(selectedMonth)}
          </span>
        </div>
        <div className="feature-kpi-card">
          <span className="feature-kpi-label">Money Going Out</span>
          <span className="feature-kpi-value is-negative">
            {formatCurrency(summary.expenses, currency)}
          </span>
          <span className="feature-kpi-meta">
            {expenseBreakdown.length} spending category(ies)
          </span>
        </div>
        <div className="feature-kpi-card">
          <span className="feature-kpi-label">Left Over</span>
          <span
            className={`feature-kpi-value ${
              summary.netCashFlow >= 0 ? 'is-positive' : 'is-negative'
            }`}
          >
            {formatCurrency(summary.netCashFlow, currency)}
          </span>
          <span className="feature-kpi-meta">Money in minus money out</span>
        </div>
        <div className="feature-kpi-card">
          <span className="feature-kpi-label">Percent Saved</span>
          <span
            className={`feature-kpi-value ${
              summary.savingsRate >= targetSavingsRate
                ? 'is-positive'
                : summary.savingsRate >= 0
                ? ''
                : 'is-negative'
            }`}
          >
            {formatPercentage(summary.savingsRate)}
          </span>
          <span className="feature-kpi-meta">
            Your goal: {targetSavingsRate}%
          </span>
        </div>
        {(accounts.length > 0 || debts.length > 0) && (
          <div className="feature-kpi-card">
            <span className="feature-kpi-label">Total Net Worth</span>
            <span
              className={`feature-kpi-value ${
                netWorthSummary.netWorth >= 0 ? 'is-positive' : 'is-negative'
              }`}
            >
              {formatCurrency(netWorthSummary.netWorth, currency)}
            </span>
            <span className="feature-kpi-meta">
              Own {formatCurrency(netWorthSummary.totalAssets, currency)} • Owe{' '}
              {formatCurrency(netWorthSummary.totalLiabilities, currency)}
            </span>
          </div>
        )}
      </div>

      <div className="analytics-grid">
        {/* 6-Month Income vs Spending Bar Chart */}
        <div className="card analytics-span-full">
          <div className="section-heading">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <TrendingUp size={18} />
              Income vs. Spending by Month
            </span>
            <div className="chart-legend">
              <span className="legend-item">
                <span
                  className="legend-swatch"
                  style={{ backgroundColor: 'var(--success)' }}
                />
                Money In
              </span>
              <span className="legend-item">
                <span
                  className="legend-swatch"
                  style={{ backgroundColor: 'var(--danger)' }}
                />
                Money Out
              </span>
            </div>
          </div>

          <div className="trend-chart-wrap">
            <svg
              className="trend-svg"
              viewBox={`0 0 600 ${chartHeight}`}
              role="img"
              aria-label="6-month income versus spending bar chart"
            >
              {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                const y = chartTopPad + plotHeight * (1 - ratio);
                return (
                  <line
                    key={ratio}
                    x1={20}
                    y1={y}
                    x2={580}
                    y2={y}
                    stroke="var(--border)"
                    strokeDasharray={ratio === 0 ? undefined : '4 4'}
                  />
                );
              })}
              {trends.map((m, idx) => {
                const groupWidth = 540 / trends.length;
                const centerX = 30 + idx * groupWidth + groupWidth / 2;
                const barW = 20;
                const gap = 6;
                const incomeH = (m.income / maxTrendValue) * plotHeight;
                const expenseH = (m.expenses / maxTrendValue) * plotHeight;
                const baseY = chartTopPad + plotHeight;

                return (
                  <g key={m.monthKey}>
                    <rect
                      x={centerX - barW - gap / 2}
                      y={baseY - incomeH}
                      width={barW}
                      height={Math.max(2, incomeH)}
                      rx={4}
                      fill="var(--success)"
                    >
                      <title>
                        {formatMonthLabel(m.monthKey)} Money In:{' '}
                        {formatCurrency(m.income, currency)}
                      </title>
                    </rect>
                    <rect
                      x={centerX + gap / 2}
                      y={baseY - expenseH}
                      width={barW}
                      height={Math.max(2, expenseH)}
                      rx={4}
                      fill="var(--danger)"
                    >
                      <title>
                        {formatMonthLabel(m.monthKey)} Money Out:{' '}
                        {formatCurrency(m.expenses, currency)}
                      </title>
                    </rect>
                    <text
                      x={centerX}
                      y={chartHeight - 10}
                      textAnchor="middle"
                      fontSize="12"
                      fill="var(--text-muted)"
                    >
                      {formatShortMonthLabel(m.monthKey)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* 6-Month Balance / Net Flow Area Graph */}
        <div className="card">
          <div className="section-heading">
            <span>6-Month Left Over (Net Flow) Trend</span>
            {hoveredTrendIdx !== null && areaGeometry.points[hoveredTrendIdx] && (
              <span className="badge badge-primary tabular-nums">
                {formatShortMonthLabel(areaGeometry.points[hoveredTrendIdx].monthKey)}:{' '}
                {formatCurrency(
                  areaGeometry.points[hoveredTrendIdx].netCashFlow,
                  currency
                )}
              </span>
            )}
          </div>
          <div className="trend-chart-wrap">
            <svg
              className="trend-svg"
              style={{ minWidth: 320 }}
              viewBox={`0 0 ${areaGeometry.w} ${areaGeometry.h + 24}`}
              role="img"
              aria-label="6-month net cash flow area graph"
            >
              <line
                x1={20}
                y1={areaGeometry.zeroY}
                x2={areaGeometry.w - 20}
                y2={areaGeometry.zeroY}
                stroke="var(--border-strong)"
                strokeDasharray="4 4"
              />
              {areaGeometry.areaPath && (
                <path
                  d={areaGeometry.areaPath}
                  fill="var(--primary)"
                  fillOpacity={0.14}
                />
              )}
              {areaGeometry.linePath && (
                <path
                  d={areaGeometry.linePath}
                  fill="none"
                  stroke="var(--primary)"
                  strokeWidth={2.5}
                />
              )}
              {areaGeometry.points.map((pt, idx) => (
                <g key={pt.monthKey}>
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={hoveredTrendIdx === idx ? 6 : 4.5}
                    fill={pt.netCashFlow >= 0 ? 'var(--primary)' : 'var(--danger)'}
                    stroke="var(--surface)"
                    strokeWidth={2}
                    onMouseEnter={() => setHoveredTrendIdx(idx)}
                    onMouseLeave={() => setHoveredTrendIdx(null)}
                    style={{ cursor: 'pointer' }}
                  >
                    <title>
                      {formatMonthLabel(pt.monthKey)} Left Over:{' '}
                      {formatCurrency(pt.netCashFlow, currency)}
                    </title>
                  </circle>
                  <text
                    x={pt.x}
                    y={areaGeometry.h + 14}
                    textAnchor="middle"
                    fontSize="11"
                    fill="var(--text-muted)"
                  >
                    {formatShortMonthLabel(pt.monthKey)}
                  </text>
                </g>
              ))}
            </svg>
          </div>
        </div>

        {/* Interactive Spending Breakdown Donut */}
        <div className="card">
          <div className="section-heading">
            <span>Interactive Spending Breakdown</span>
          </div>
          {donutSegments.length === 0 ? (
            <div className="empty-state">
              <p>No spending recorded for {formatMonthLabel(selectedMonth)}.</p>
            </div>
          ) : (
            <div className="donut-interactive-wrap">
              <svg
                className="donut-svg"
                viewBox="0 0 160 160"
                role="img"
                aria-label="Interactive spending breakdown donut chart"
              >
                <g transform="rotate(-90 80 80)">
                  {donutSegments.map((seg) => {
                    const isActive =
                      highlightedSlice?.category === seg.category;
                    return (
                      <circle
                        key={seg.category}
                        cx={80}
                        cy={80}
                        r={seg.radius}
                        fill="transparent"
                        stroke={seg.color}
                        strokeWidth={isActive ? 22 : 18}
                        strokeDasharray={seg.dashArray}
                        strokeDashoffset={seg.dashOffset}
                        style={{ cursor: 'pointer', transition: 'stroke-width 0.15s ease' }}
                        onMouseEnter={() => setActiveSliceCategory(seg.category)}
                        onClick={() => setActiveSliceCategory(seg.category)}
                      >
                        <title>
                          {seg.category}: {formatCurrency(seg.amount, currency)} (
                          {seg.percentage.toFixed(1)}%)
                        </title>
                      </circle>
                    );
                  })}
                </g>
                <text
                  x={80}
                  y={74}
                  textAnchor="middle"
                  fontSize="12"
                  fill="var(--text-muted)"
                >
                  {highlightedSlice?.category ?? 'Total'}
                </text>
                <text
                  x={80}
                  y={94}
                  textAnchor="middle"
                  fontSize="14"
                  fontWeight="700"
                  fill="var(--text)"
                >
                  {highlightedSlice
                    ? formatCurrency(highlightedSlice.amount, currency)
                    : formatCurrency(0, currency)}
                </text>
              </svg>

              <div className="donut-legend-list">
                {donutSegments.map((seg) => (
                  <button
                    key={seg.category}
                    type="button"
                    className={`donut-legend-btn ${
                      highlightedSlice?.category === seg.category ? 'is-active' : ''
                    }`}
                    onClick={() => setActiveSliceCategory(seg.category)}
                    onMouseEnter={() => setActiveSliceCategory(seg.category)}
                  >
                    <span className="category-pill">
                      <span
                        className="category-dot"
                        style={{ backgroundColor: seg.color }}
                      />
                      <span>{seg.category}</span>
                    </span>
                    <span className="tabular-nums" style={{ fontWeight: 600 }}>
                      {formatCurrency(seg.amount, currency)} ({seg.percentage.toFixed(0)}%)
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Budget Sheet: Today vs Planned Comparison Bar Chart */}
        {sheetComparisonItems.length > 0 && (
          <div className="card analytics-span-full">
            <div className="section-heading">
              <span>Budget Sheet: Today vs. Planned</span>
              <div className="chart-legend">
                <span className="legend-item">
                  <span
                    className="legend-swatch"
                    style={{ backgroundColor: 'var(--primary)' }}
                  />
                  Today
                </span>
                <span className="legend-item">
                  <span
                    className="legend-swatch"
                    style={{ backgroundColor: '#6366f1' }}
                  />
                  Planned
                </span>
              </div>
            </div>

            <div className="today-planned-chart">
              {sheetComparisonItems.map((row) => (
                <div key={row.id} className="tp-row">
                  <div className="tp-row-label">
                    <strong>{row.name}</strong>
                    <span className="tabular-nums" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Today {formatCurrency(row.today, currency)} vs. Planned{' '}
                      {formatCurrency(row.planned, currency)}
                    </span>
                  </div>
                  <div className="tp-bars-pair">
                    <div className="progress-track">
                      <div
                        className="progress-fill"
                        style={{
                          width: `${Math.min(100, (row.today / maxSheetBar) * 100)}%`,
                          backgroundColor: 'var(--primary)',
                        }}
                      />
                    </div>
                    <div className="progress-track">
                      <div
                        className="progress-fill"
                        style={{
                          width: `${Math.min(100, (row.planned / maxSheetBar) * 100)}%`,
                          backgroundColor: '#6366f1',
                        }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Savings Goals & Debt Progress Bars */}
        {(goals.length > 0 || debts.length > 0) && (
          <div className="card analytics-span-full">
            <div className="section-heading">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <Target size={18} />
                Savings Goals &amp; Debt Progress
              </span>
            </div>
            <div className="analytics-grid">
              <div className="breakdown-list">
                <h4 style={{ fontSize: 14, color: 'var(--text-muted)' }}>
                  Savings Goals ({goals.length})
                </h4>
                {goals.length === 0 ? (
                  <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    No savings goals yet.
                  </p>
                ) : (
                  goals.map((g) => {
                    const prog = calculateGoalProgress(g);
                    return (
                      <div key={g.id} className="breakdown-row">
                        <div className="breakdown-row-top">
                          <strong>{g.name}</strong>
                          <span className="tabular-nums">
                            {formatCurrency(g.currentAmount, currency)} /{' '}
                            {formatCurrency(g.targetAmount, currency)} (
                            {prog.percentage.toFixed(0)}%)
                          </span>
                        </div>
                        <div className="progress-track">
                          <div
                            className="progress-fill status-ok"
                            style={{ width: `${Math.min(100, prog.percentage)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="breakdown-list">
                <h4 style={{ fontSize: 14, color: 'var(--text-muted)' }}>
                  Tracked Debts ({debts.length})
                </h4>
                {debts.length === 0 ? (
                  <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    No debts listed.
                  </p>
                ) : (
                  debts.map((d) => (
                    <div key={d.id} className="breakdown-row">
                      <div className="breakdown-row-top">
                        <strong>{d.name}</strong>
                        <span className="tabular-nums">
                          {formatCurrency(d.balance, currency)} owed •{' '}
                          {d.apr.toFixed(1)}% APR
                        </span>
                      </div>
                      <div className="progress-track">
                        <div
                          className={`progress-fill ${
                            d.balance === 0 ? 'status-ok' : 'status-warning'
                          }`}
                          style={{ width: d.balance === 0 ? '100%' : '60%' }}
                        />
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        <div className="card">
          <div className="section-heading">
            <span>Where Your Money Went</span>
          </div>
          {expenseBreakdown.length === 0 ? (
            <div className="empty-state">
              <p>No spending recorded for {formatMonthLabel(selectedMonth)}.</p>
            </div>
          ) : (
            <div className="breakdown-list">
              {expenseBreakdown.map((item) => (
                <div key={item.category} className="breakdown-row">
                  <div className="breakdown-row-top">
                    <span className="category-pill">
                      <span
                        className="category-dot"
                        style={{ backgroundColor: item.color }}
                      />
                      <span>{item.category}</span>
                      <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                        ({item.count})
                      </span>
                    </span>
                    <span className="tabular-nums" style={{ fontWeight: 600 }}>
                      {formatCurrency(item.amount, currency)} (
                      {item.percentage.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{
                        width: `${Math.min(100, item.percentage)}%`,
                        backgroundColor: item.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="section-heading">
            <span>Where Your Income Came From</span>
          </div>
          {incomeBreakdown.length === 0 ? (
            <div className="empty-state">
              <p>No income recorded for {formatMonthLabel(selectedMonth)}.</p>
            </div>
          ) : (
            <div className="breakdown-list">
              {incomeBreakdown.map((item) => (
                <div key={item.category} className="breakdown-row">
                  <div className="breakdown-row-top">
                    <span className="category-pill">
                      <span
                        className="category-dot"
                        style={{ backgroundColor: item.color }}
                      />
                      <span>{item.category}</span>
                      <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                        ({item.count})
                      </span>
                    </span>
                    <span className="tabular-nums" style={{ fontWeight: 600 }}>
                      {formatCurrency(item.amount, currency)} (
                      {item.percentage.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{
                        width: `${Math.min(100, item.percentage)}%`,
                        backgroundColor: item.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card analytics-span-full">
          <div className="section-heading">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <Lightbulb size={18} />
              Helpful Notes for You
            </span>
          </div>
          <div className="insights-list">
            {insights.map((insight) => (
              <div
                key={insight.id}
                className={`insight-card severity-${insight.severity}`}
              >
                <div className="insight-title">{insight.title}</div>
                <div className="insight-desc">{insight.description}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="card analytics-span-full">
          <div
            className="section-heading"
            style={{ marginBottom: showDetailed ? 14 : 0 }}
          >
            <span>Detailed Breakdown (Needs / Wants / Health Score)</span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              aria-expanded={showDetailed}
              onClick={() => setShowDetailed((v) => !v)}
            >
              {showDetailed ? (
                <>
                  Hide Details <ChevronUp size={14} />
                </>
              ) : (
                <>
                  Detailed Breakdown <ChevronDown size={14} />
                </>
              )}
            </button>
          </div>

          {showDetailed && (
            <div className="analytics-grid">
              <div className="card" style={{ boxShadow: 'none' }}>
                <div className="section-heading">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <Activity size={18} />
                    Money Health Score
                  </span>
                  <span className={`badge ${gradeBadgeClass}`}>
                    {healthScore.score}/100 • {healthScore.grade}
                  </span>
                </div>

                <div className="health-score-list">
                  {healthScore.factors.map((factor) => {
                    const pct =
                      factor.maxScore > 0
                        ? (factor.score / factor.maxScore) * 100
                        : 0;
                    return (
                      <div key={factor.id} className="breakdown-row">
                        <div className="breakdown-row-top">
                          <span style={{ fontWeight: 600 }}>{factor.label}</span>
                          <span className="tabular-nums" style={{ fontSize: 13 }}>
                            <strong>
                              {factor.score}/{factor.maxScore}
                            </strong>{' '}
                            <span style={{ color: 'var(--text-muted)' }}>
                              ({factor.detail})
                            </span>
                          </span>
                        </div>
                        <div className="progress-track">
                          <div
                            className={`progress-fill ${
                              pct >= 75
                                ? 'status-ok'
                                : pct >= 45
                                ? 'status-warning'
                                : 'status-exceeded'
                            }`}
                            style={{ width: `${Math.min(100, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="card" style={{ boxShadow: 'none' }}>
                <div className="section-heading">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <PieChart size={18} />
                    50 / 30 / 20 Guide
                  </span>
                </div>

                <div className="breakdown-list">
                  {[
                    {
                      key: 'needs',
                      label: 'Essentials / Needs (Aim ≤ 50%)',
                      bucket: rule503020.needs,
                      color: '#0f766e',
                    },
                    {
                      key: 'wants',
                      label: 'Extras / Wants (Aim ≤ 30%)',
                      bucket: rule503020.wants,
                      color: '#f59e0b',
                    },
                    {
                      key: 'savings',
                      label: 'Savings (Aim ≥ 20%)',
                      bucket: rule503020.savings,
                      color: '#10b981',
                    },
                  ].map((row) => (
                    <div key={row.key} className="breakdown-row">
                      <div className="breakdown-row-top">
                        <span style={{ fontWeight: 600 }}>{row.label}</span>
                        <div className="row-actions">
                          <span className="tabular-nums" style={{ fontWeight: 600 }}>
                            {formatCurrency(row.bucket.amount, currency)} (
                            {row.bucket.percentageOfIncome.toFixed(1)}%)
                          </span>
                          <span
                            className={`badge ${
                              row.bucket.status === 'on-track'
                                ? 'badge-success'
                                : 'badge-warning'
                            }`}
                          >
                            {row.bucket.status === 'on-track'
                              ? 'On Track'
                              : row.bucket.status === 'over'
                              ? 'High'
                              : 'Low'}
                          </span>
                        </div>
                      </div>
                      <div className="progress-track">
                        <div
                          className="progress-fill"
                          style={{
                            width: `${Math.min(100, row.bucket.percentageOfIncome)}%`,
                            backgroundColor: row.color,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
