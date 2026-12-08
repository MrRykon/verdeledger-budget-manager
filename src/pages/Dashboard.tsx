import { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  Clock,
  FileSpreadsheet,
  Landmark,
  Plus,
  Target,
  Wallet,
} from 'lucide-react';
import type { AlertNavigationTarget } from '../components/AlertsPopover';
import { Badge } from '../components/Badge';
import { Card } from '../components/Card';
import { CashFlowChart } from '../components/CashFlowChart';
import { CategoryDonutChart } from '../components/CategoryDonutChart';
import { useAuth } from '../store/AuthContext';
import { useFinance } from '../store/FinanceContext';
import type { ActiveTab } from '../types/finance';
import {
  calculateCashAvailability,
  calculateDailySafeSpend,
  calculateGoalProgress,
  calculateMonthComparison,
  calculateNetWorth,
  calculateUnifiedCategoryBreakdown,
  calculateUnifiedMonthlyTrends,
  calculateUnifiedMonthSummary,
  filterAndSortTransactions,
  getCategoryColor,
  getDepositMethodLabel,
  getNextPaycheckAndWarnings,
  getRecentMonthKeys,
} from '../utils/finance';
import {
  formatCurrency,
  formatDate,
  formatMonthLabel,
  formatPercentage,
  getMonthKey,
} from '../utils/format';
import {
  computeLineItemTotals,
  computeWorksheetSummary,
} from '../utils/worksheet';

interface DashboardProps {
  onNavigate: (tab: ActiveTab, target?: AlertNavigationTarget) => void;
  onQuickAdd: () => void;
}

export function Dashboard({ onNavigate, onQuickAdd }: DashboardProps) {
  const { activeUser } = useAuth();
  const {
    state,
    transactions,
    budgets,
    goals,
    accounts,
    debts,
    recurring,
    worksheets,
    selectedMonth,
    setSelectedMonth,
    showPlanned,
    currency,
  } = useFinance();

  const currentMonthKey = getMonthKey();

  const monthOptions = useMemo(() => {
    const base = getRecentMonthKeys(6, currentMonthKey);
    if (!base.includes(selectedMonth)) {
      base.push(selectedMonth);
    }
    return [...base].sort((a, b) => b.localeCompare(a));
  }, [currentMonthKey, selectedMonth]);

  const summary = useMemo(
    () => calculateUnifiedMonthSummary(state, selectedMonth),
    [state, selectedMonth]
  );

  const cashAvailability = useMemo(
    () => calculateCashAvailability(state, selectedMonth),
    [state, selectedMonth]
  );

  const dailySafeSpend = useMemo(
    () =>
      calculateDailySafeSpend(
        cashAvailability.availableLeftOver,
        selectedMonth
      ),
    [cashAvailability.availableLeftOver, selectedMonth]
  );

  const paycheckInfo = useMemo(
    () => getNextPaycheckAndWarnings(recurring),
    [recurring]
  );

  const monthComparison = useMemo(
    () => calculateMonthComparison(state, selectedMonth),
    [state, selectedMonth]
  );

  const trends = useMemo(
    () => calculateUnifiedMonthlyTrends(state, 6, selectedMonth),
    [state, selectedMonth]
  );

  const categoryBreakdown = useMemo(
    () => calculateUnifiedCategoryBreakdown(state, selectedMonth, 'expense'),
    [state, selectedMonth]
  );

  const netWorthSummary = useMemo(
    () => calculateNetWorth(accounts, debts),
    [accounts, debts]
  );

  const recentTransactions = useMemo(
    () =>
      filterAndSortTransactions(transactions, { sortBy: 'date-desc' }).slice(0, 6),
    [transactions]
  );

  const isEmptyLedger =
    transactions.length === 0 &&
    accounts.length === 0 &&
    budgets.length === 0 &&
    goals.length === 0 &&
    debts.length === 0 &&
    Object.keys(worksheets).length === 0;

  const activeWorksheet = worksheets[selectedMonth];
  const worksheetSummary = useMemo(
    () => (activeWorksheet ? computeWorksheetSummary(activeWorksheet) : null),
    [activeWorksheet]
  );

  const topSheetItems = useMemo(() => {
    if (!activeWorksheet) return [];
    const expRows = activeWorksheet.expenses.map((item) => {
      const totals = computeLineItemTotals(item);
      return {
        id: `exp-${item.id}`,
        name: item.name || 'Expense',
        kind: 'Expense',
        current: totals.current,
        future: totals.future,
      };
    });
    const debtRows = activeWorksheet.debts.map((item) => {
      const totals = computeLineItemTotals(item);
      return {
        id: `debt-${item.id}`,
        name: item.name || 'Debt',
        kind: 'Debt',
        current: totals.current,
        future: totals.future,
      };
    });
    return [...expRows, ...debtRows]
      .filter((row) => row.current > 0 || (showPlanned && row.future > 0))
      .slice(0, 5);
  }, [activeWorksheet, showPlanned]);

  const hasVisualData =
    summary.income > 0 ||
    summary.expenses > 0 ||
    trends.some((t) => t.income > 0 || t.expenses > 0);

  const incomeSubtitle =
    summary.fromSheetIncome > 0 && summary.fromLedgerIncome > 0
      ? `Includes Budget Sheet (${formatCurrency(summary.fromSheetIncome, currency)}) + Money Log (${formatCurrency(summary.fromLedgerIncome, currency)})`
      : summary.fromSheetIncome > 0
        ? 'From your Budget Sheet'
        : `Paychecks and other income in ${formatMonthLabel(selectedMonth)}`;

  const expenseSubtitle =
    summary.fromSheetExpenses > 0 && summary.fromLedgerExpenses > 0
      ? `Includes Budget Sheet (${formatCurrency(summary.fromSheetExpenses, currency)}) + Money Log (${formatCurrency(summary.fromLedgerExpenses, currency)})`
      : summary.fromSheetExpenses > 0
        ? 'From your Budget Sheet (expenses & debt payments)'
        : summary.transactionCount === 0
          ? 'No spending recorded yet this month'
          : `${summary.transactionCount} entries logged this month`;

  const leftOverMessage =
    summary.income === 0 && summary.expenses === 0
      ? 'Add money in or out to see what is left'
      : summary.netCashFlow >= 0
        ? 'You spent less than you earned'
        : 'You spent more than you earned';

  const formatCountdown = (days: number) => {
    if (days <= 0) return 'Available today';
    if (days === 1) return 'Available in 1 day';
    return `Available in ${days} days`;
  };

  return (
    <div className="dashboard-stack">
      <div className="dashboard-header-bar">
        <div>
          <h2 style={{ fontSize: 23, fontWeight: 800 }}>
            Hi, {activeUser?.displayName || 'there'}
          </h2>
          <p className="section-subtitle" style={{ fontSize: 14 }}>
            Your Budget Sheet updates Home, Money Log, Monthly Limits, Regular Bills, Debts, and Charts for{' '}
            {formatMonthLabel(selectedMonth)}.
          </p>
        </div>

        <div
          className="no-print"
          style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}
        >
          <label htmlFor="dashboard-month-select" className="sr-only">
            Choose month
          </label>
          <select
            id="dashboard-month-select"
            className="select"
            style={{ width: 'auto', minWidth: 148 }}
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
          >
            {monthOptions.map((key) => (
              <option key={key} value={key}>
                {formatMonthLabel(key)}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn btn-primary"
            onClick={onQuickAdd}
          >
            <Plus size={16} />
            <span>Add Money In / Out</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => onNavigate('sheet')}
          >
            <FileSpreadsheet size={16} />
            <span>Open Budget Sheet</span>
          </button>
        </div>
      </div>

      {/* 3 Big Summary Cards */}
      <div className="kpi-grid">
        <Card className="kpi-card">
          <div className="kpi-top">
            <span className="kpi-label">Money Coming In</span>
            <div
              className="kpi-icon"
              style={{ backgroundColor: 'var(--success-soft)', color: 'var(--success)' }}
            >
              <ArrowUpRight size={19} />
            </div>
          </div>
          <div
            className="kpi-value tabular-nums"
            style={{ color: 'var(--success)' }}
          >
            {formatCurrency(summary.income, currency)}
          </div>
          {cashAvailability.pendingIncome > 0 && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                flexWrap: 'wrap',
                fontSize: 12,
              }}
            >
              <span className="tabular-nums" style={{ fontWeight: 600 }}>
                Available now: {formatCurrency(cashAvailability.availableIncome, currency)}
              </span>
              <Badge tone="warning">
                +{formatCurrency(cashAvailability.pendingIncome, currency)} clearing soon
              </Badge>
            </div>
          )}
          <div className="kpi-meta">
            <span>{incomeSubtitle}</span>
          </div>
        </Card>

        <Card className="kpi-card">
          <div className="kpi-top">
            <span className="kpi-label">Money Going Out</span>
            <div
              className="kpi-icon"
              style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
            >
              <ArrowDownRight size={19} />
            </div>
          </div>
          <div className="kpi-value tabular-nums">
            {formatCurrency(summary.expenses, currency)}
          </div>
          {monthComparison.hasPreviousData && (
            <div
              style={{
                fontSize: 12,
                fontWeight: 600,
                color:
                  monthComparison.expenseDelta < 0
                    ? 'var(--success)'
                    : monthComparison.expenseDelta > 0
                      ? 'var(--warning)'
                      : 'var(--text-muted)',
              }}
            >
              {monthComparison.expenseDelta < 0 ? (
                <>
                  &darr;{' '}
                  <span className="tabular-nums">
                    {formatCurrency(Math.abs(monthComparison.expenseDelta), currency)}
                  </span>{' '}
                  less than {formatMonthLabel(monthComparison.previousMonthKey)}
                </>
              ) : monthComparison.expenseDelta > 0 ? (
                <>
                  &uarr;{' '}
                  <span className="tabular-nums">
                    {formatCurrency(monthComparison.expenseDelta, currency)}
                  </span>{' '}
                  more than {formatMonthLabel(monthComparison.previousMonthKey)}
                </>
              ) : (
                `Same as ${formatMonthLabel(monthComparison.previousMonthKey)}`
              )}
            </div>
          )}
          <div className="kpi-meta">
            <span>{expenseSubtitle}</span>
          </div>
        </Card>

        <Card className="kpi-card">
          <div className="kpi-top">
            <span className="kpi-label">Left Over</span>
            <div
              className="kpi-icon"
              style={{ backgroundColor: 'var(--primary-soft)', color: 'var(--primary)' }}
            >
              <Wallet size={19} />
            </div>
          </div>
          <div
            className="kpi-value tabular-nums"
            style={{
              color:
                summary.income === 0 && summary.expenses === 0
                  ? 'var(--text)'
                  : summary.netCashFlow >= 0
                    ? 'var(--success)'
                    : 'var(--danger)',
            }}
          >
            {summary.netCashFlow >= 0 ? '+' : ''}
            {formatCurrency(summary.netCashFlow, currency)}
          </div>
          {cashAvailability.pendingIncome > 0 && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                flexWrap: 'wrap',
                fontSize: 12,
              }}
            >
              <span className="tabular-nums" style={{ fontWeight: 600 }}>
                Available now:{' '}
                {cashAvailability.availableLeftOver >= 0 ? '+' : ''}
                {formatCurrency(cashAvailability.availableLeftOver, currency)}
              </span>
              <Badge tone="warning">
                +{formatCurrency(cashAvailability.pendingIncome, currency)} clearing soon
              </Badge>
            </div>
          )}
          {cashAvailability.availableLeftOver > 0 &&
            dailySafeSpend.daysRemaining > 0 && (
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--primary)',
                }}
              >
                About{' '}
                <span className="tabular-nums">
                  {formatCurrency(dailySafeSpend.dailyAmount, currency)}/day
                </span>{' '}
                safe to spend for the next {dailySafeSpend.daysRemaining}{' '}
                {dailySafeSpend.daysRemaining === 1 ? 'day' : 'days'}
              </div>
            )}
          <div className="kpi-meta">
            <span>{leftOverMessage}</span>
          </div>
        </Card>
      </div>

      {/* Next Paycheck & Bill Timing Banner */}
      {paycheckInfo.nextPaycheck && (
        <Card>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                className="kpi-icon"
                style={{
                  backgroundColor: 'var(--primary-soft)',
                  color: 'var(--primary)',
                }}
              >
                <CalendarClock size={18} />
              </div>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700 }}>
                  Next paycheck: {paycheckInfo.nextPaycheck.name} (
                  <span className="tabular-nums">
                    {formatCurrency(paycheckInfo.nextPaycheck.amount, currency)}
                  </span>
                  )
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                  Arrives {formatDate(paycheckInfo.nextPaycheck.nextDueDate)}
                  {paycheckInfo.availableDate &&
                  paycheckInfo.availableDate >
                    paycheckInfo.nextPaycheck.nextDueDate
                    ? ` · Money available ${formatDate(paycheckInfo.availableDate)}`
                    : ''}
                </div>
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              {paycheckInfo.daysUntilPaycheck !== null && (
                <Badge tone="primary">
                  {paycheckInfo.daysUntilPaycheck <= 0
                    ? 'Due today'
                    : paycheckInfo.daysUntilPaycheck === 1
                      ? 'In 1 day'
                      : `In ${paycheckInfo.daysUntilPaycheck} days`}
                </Badge>
              )}
              {paycheckInfo.billsBeforePaycheck.length > 0 && (
                <Badge tone="warning">
                  <AlertTriangle size={12} />
                  {paycheckInfo.billsBeforePaycheck.length}{' '}
                  {paycheckInfo.billsBeforePaycheck.length === 1
                    ? 'bill'
                    : 'bills'}{' '}
                  (
                  <span className="tabular-nums">
                    {formatCurrency(
                      paycheckInfo.billsBeforePaycheckTotal,
                      currency
                    )}
                  </span>
                  ) due before paycheck clears
                </Badge>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-sm no-print"
                onClick={() =>
                  onNavigate('transactions', { moneyLogSubTab: 'bills' })
                }
              >
                <span>View Bills</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </div>
        </Card>
      )}

      {/* Checks Clearing Soon Card */}
      {cashAvailability.pendingChecks.length > 0 && (
        <Card>
          <div className="section-header" style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                className="kpi-icon"
                style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}
              >
                <Clock size={18} />
              </div>
              <div>
                <h3 className="section-title">Checks Clearing Soon</h3>
                <p className="section-subtitle">
                  Paychecks received that are still waiting for bank hold days to finish
                </p>
              </div>
            </div>
            <Badge tone="warning">
              {cashAvailability.pendingChecks.length}{' '}
              {cashAvailability.pendingChecks.length === 1 ? 'check' : 'checks'}
            </Badge>
          </div>

          <div className="list-stack" style={{ gap: 8 }}>
            {cashAvailability.pendingChecks.map((check) => (
              <div key={check.id} className="list-row">
                <div className="list-row-left">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span className="list-row-title">{check.name}</span>
                    <Badge tone="neutral">
                      {getDepositMethodLabel(check.depositMethod)}
                    </Badge>
                    <Badge tone="warning">
                      {formatCountdown(check.daysUntilAvailable)}
                    </Badge>
                  </div>
                  <span className="list-row-sub">
                    Received {formatDate(check.receivedDate)} &rarr; Available{' '}
                    <strong>{formatDate(check.availableDate)}</strong>
                  </span>
                </div>
                <div
                  className="list-row-amount tabular-nums"
                  style={{ color: 'var(--warning)' }}
                >
                  +{formatCurrency(check.amount, currency)}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* 3-Step Getting Started Guide when empty */}
      {isEmptyLedger && (
        <Card className="no-print">
          <div className="section-header" style={{ marginBottom: 6 }}>
            <div>
              <h3 className="section-title">3 Easy Steps to Get Started</h3>
              <p className="section-subtitle">
                Start with your Budget Sheet — it updates Home, Money Log choices, Limits, Regular Bills, Debts, and Charts automatically.
              </p>
            </div>
            <Badge tone="primary">Getting Started</Badge>
          </div>

          <div className="onboarding-grid">
            <button
              type="button"
              className="onboarding-step"
              onClick={() => onNavigate('sheet')}
            >
              <Badge tone="primary">Step 1</Badge>
              <strong style={{ fontSize: 15 }}>Start in your Budget Sheet</strong>
              <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                Enter your income, bills, and debt payments once to power your whole budget.
              </span>
            </button>

            <button
              type="button"
              className="onboarding-step"
              onClick={onQuickAdd}
            >
              <Badge tone="success">Step 2</Badge>
              <strong style={{ fontSize: 15 }}>Add everyday spending</strong>
              <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                Log coffee, groceries, or extra income outside your Budget Sheet in seconds.
              </span>
            </button>

            <button
              type="button"
              className="onboarding-step"
              onClick={() => onNavigate('goals', { goalsSubTab: 'goals' })}
            >
              <Badge tone="neutral">Step 3</Badge>
              <strong style={{ fontSize: 15 }}>Add a Savings Goal or Balance</strong>
              <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                Track what you are saving toward, connect a bank, or enter your balances.
              </span>
            </button>
          </div>
        </Card>
      )}

      {/* Your Budget Sheet Live Breakdown Card */}
      {summary.hasSheetData && worksheetSummary && (
        <Card>
          <div className="section-header" style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                className="kpi-icon"
                style={{ backgroundColor: 'var(--primary-soft)', color: 'var(--primary)' }}
              >
                <FileSpreadsheet size={18} />
              </div>
              <div>
                <h3 className="section-title">
                  Your Budget Sheet ({formatMonthLabel(selectedMonth)})
                </h3>
                <p className="section-subtitle">
                  {showPlanned
                    ? 'Live numbers from your Budget Sheet — Today vs. Planned'
                    : 'Live numbers from your Budget Sheet'}
                </p>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm no-print"
              onClick={() => onNavigate('sheet')}
            >
              <span>Edit Budget Sheet</span>
              <ArrowRight size={14} />
            </button>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
              gap: 12,
              marginBottom: topSheetItems.length > 0 ? 14 : 0,
            }}
          >
            <div
              className="list-row"
              style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}
            >
              <span style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 600 }}>
                Total Income
              </span>
              <strong className="tabular-nums" style={{ fontSize: 18 }}>
                {formatCurrency(worksheetSummary.totalIncome, currency)}
              </strong>
            </div>

            <div
              className="list-row"
              style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}
            >
              <span style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 600 }}>
                Today&apos;s Spending
              </span>
              <strong className="tabular-nums" style={{ fontSize: 18 }}>
                {formatCurrency(worksheetSummary.totalOutflowCurrent, currency)}
              </strong>
            </div>

            <div
              className="list-row"
              style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}
            >
              <span style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 600 }}>
                {showPlanned ? 'Left Over (Today)' : 'Money Left Over'}
              </span>
              <strong
                className="tabular-nums"
                style={{
                  fontSize: 18,
                  color:
                    worksheetSummary.differenceCurrent >= 0
                      ? 'var(--success)'
                      : 'var(--danger)',
                }}
              >
                {worksheetSummary.differenceCurrent >= 0 ? '+' : ''}
                {formatCurrency(worksheetSummary.differenceCurrent, currency)}
              </strong>
            </div>

            {showPlanned && (
              <div
                className="list-row"
                style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}
              >
                <span style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 600 }}>
                  Left Over (Planned)
                </span>
                <strong
                  className="tabular-nums"
                  style={{
                    fontSize: 18,
                    color:
                      worksheetSummary.differenceFuture >= 0
                        ? 'var(--success)'
                        : 'var(--danger)',
                  }}
                >
                  {worksheetSummary.differenceFuture >= 0 ? '+' : ''}
                  {formatCurrency(worksheetSummary.differenceFuture, currency)}
                </strong>
              </div>
            )}
          </div>

          {topSheetItems.length > 0 && (
            <div className="list-stack" style={{ gap: 8 }}>
              {topSheetItems.map((row) => (
                <div key={row.id} className="list-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontWeight: 600, fontSize: 14 }}>{row.name}</span>
                    <Badge tone="neutral">{row.kind}</Badge>
                  </div>
                  <div className="tabular-nums" style={{ fontSize: 13 }}>
                    <span>
                      {showPlanned ? 'Today: ' : ''}
                      <strong>{formatCurrency(row.current, currency)}</strong>
                    </span>
                    {showPlanned && (
                      <span style={{ color: 'var(--text-muted)', marginLeft: 12 }}>
                        Planned: {formatCurrency(row.future, currency)}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Monthly Visuals Row */}
      {hasVisualData && (
        <div className="dashboard-grid-2">
          <Card>
            <div className="section-header">
              <div>
                <h3 className="section-title">6-Month Income vs. Spending</h3>
                <p className="section-subtitle">
                  Compare money coming in and going out over recent months
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm no-print"
                onClick={() => onNavigate('analytics')}
              >
                <span>Charts</span>
                <ArrowRight size={14} />
              </button>
            </div>
            <CashFlowChart data={trends} currency={currency} />
          </Card>

          <Card>
            <div className="section-header">
              <div>
                <h3 className="section-title">Where Your Money Went</h3>
                <p className="section-subtitle">
                  Hover or tap any slice for {formatMonthLabel(selectedMonth)}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm no-print"
                onClick={() => onNavigate('analytics')}
              >
                <span>Charts</span>
                <ArrowRight size={14} />
              </button>
            </div>
            <CategoryDonutChart items={categoryBreakdown} currency={currency} />
          </Card>
        </div>
      )}

      {/* My Balances Summary Card */}
      {(accounts.length > 0 || debts.length > 0) && (
        <Card>
          <div className="section-header" style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                className="kpi-icon"
                style={{ backgroundColor: 'var(--primary-soft)', color: 'var(--primary)' }}
              >
                <Landmark size={18} />
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <h3 className="section-title">My Balances</h3>
                  {accounts.some((a) => a.source === 'plaid') && (
                    <Badge tone="primary">
                      Bank Synced (Plaid &middot;{' '}
                      {accounts.filter((a) => a.source === 'plaid').length})
                    </Badge>
                  )}
                </div>
                <p className="section-subtitle">
                  Your cash, bank accounts, cards, and debts in one place
                </p>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm no-print"
              onClick={() => onNavigate('goals', { goalsSubTab: 'balances' })}
            >
              <span>Manage Balances</span>
              <ArrowRight size={14} />
            </button>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: 12,
            }}
          >
            <div
              className="list-row"
              style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}
            >
              <span style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 600 }}>
                What You Own
              </span>
              <strong
                className="tabular-nums"
                style={{ fontSize: 18, color: 'var(--success)' }}
              >
                {formatCurrency(netWorthSummary.totalAssets, currency)}
              </strong>
            </div>

            <div
              className="list-row"
              style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}
            >
              <span style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 600 }}>
                What You Owe
              </span>
              <strong
                className="tabular-nums"
                style={{ fontSize: 18, color: 'var(--danger)' }}
              >
                {formatCurrency(netWorthSummary.totalLiabilities, currency)}
              </strong>
            </div>

            <div
              className="list-row"
              style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}
            >
              <span style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 600 }}>
                Total Net Worth
              </span>
              <strong
                className="tabular-nums"
                style={{
                  fontSize: 18,
                  color:
                    netWorthSummary.netWorth >= 0
                      ? 'var(--text)'
                      : 'var(--danger)',
                }}
              >
                {formatCurrency(netWorthSummary.netWorth, currency)}
              </strong>
            </div>
          </div>
        </Card>
      )}

      {/* Savings Goals & Recent Activity */}
      <div className="dashboard-grid-equal">
        <Card>
          <div className="section-header">
            <div>
              <h3 className="section-title">Savings Goals</h3>
              <p className="section-subtitle">
                See how close you are to the things you are saving for
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm no-print"
              onClick={() => onNavigate('goals', { goalsSubTab: 'goals' })}
            >
              <span>See All</span>
              <ArrowRight size={14} />
            </button>
          </div>

          {goals.length === 0 ? (
            <div className="empty-state" style={{ padding: '24px 12px' }}>
              <Target size={24} style={{ color: 'var(--text-muted)' }} />
              <span>No savings goals yet. Add one anytime in Goals &amp; Debts.</span>
            </div>
          ) : (
            <div className="list-stack">
              {goals.slice(0, 4).map((goal) => {
                const progress = calculateGoalProgress(goal);
                return (
                  <div
                    key={goal.id}
                    className="list-row"
                    style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <span style={{ fontWeight: 600, fontSize: 14 }}>
                        {goal.name}
                      </span>
                      <span className="tabular-nums" style={{ fontSize: 13 }}>
                        <strong>{formatCurrency(goal.currentAmount, currency)}</strong>{' '}
                        of {formatCurrency(goal.targetAmount, currency)}
                      </span>
                    </div>
                    <div className="progress-track">
                      <div
                        className="progress-fill"
                        style={{
                          width: `${Math.min(100, progress.percentage)}%`,
                          backgroundColor: goal.color || 'var(--primary)',
                        }}
                      />
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: 12,
                        color: 'var(--text-muted)',
                      }}
                    >
                      <span>{formatPercentage(progress.percentage, 0)} saved</span>
                      <span>
                        {progress.isCompleted
                          ? 'Goal reached!'
                          : `${formatCurrency(progress.remaining, currency)} left to go`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card>
          <div className="section-header">
            <div>
              <h3 className="section-title">Recent Activity</h3>
              <p className="section-subtitle">
                Your latest money in and money out entries
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm no-print"
              onClick={() => onNavigate('transactions', { moneyLogSubTab: 'entries' })}
            >
              <span>See All</span>
              <ArrowRight size={14} />
            </button>
          </div>

          {recentTransactions.length === 0 ? (
            <div className="empty-state" style={{ padding: '24px 12px' }}>
              <span>
                No entries in Money Log yet. Click &ldquo;Add Money In / Out&rdquo; above to log one.
              </span>
            </div>
          ) : (
            <div className="list-stack">
              {recentTransactions.map((tx) => {
                const isIncome = tx.type === 'income';
                return (
                  <div key={tx.id} className="list-row">
                    <div className="list-row-left">
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          flexWrap: 'wrap',
                        }}
                      >
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            backgroundColor: getCategoryColor(tx.category),
                            flexShrink: 0,
                          }}
                        />
                        <span className="list-row-title">
                          {tx.merchantName || tx.description}
                        </span>
                        {tx.source === 'plaid' && (
                          <Badge tone="primary">Bank Synced</Badge>
                        )}
                        {tx.source === 'sheet' && (
                          <Badge tone="neutral">Budget Sheet</Badge>
                        )}
                        {isIncome &&
                          tx.availableDate &&
                          tx.availableDate > (tx.receivedDate || tx.date) && (
                            <Badge tone="warning">
                              Clears {formatDate(tx.availableDate)}
                            </Badge>
                          )}
                      </div>
                      <span className="list-row-sub">
                        {tx.category} &middot; {formatDate(tx.date)}
                      </span>
                    </div>
                    <div
                      className="list-row-amount tabular-nums"
                      style={{
                        color: isIncome ? 'var(--success)' : 'var(--text)',
                      }}
                    >
                      {isIncome ? '+' : '-'}
                      {formatCurrency(tx.amount, currency)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
