import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Edit2,
  FileSpreadsheet,
  Plus,
  Trash2,
} from 'lucide-react';
import { useFinance } from '../store/FinanceContext';
import {
  calculateUnifiedBudgetProgress,
  calculateUnifiedCategoryBreakdown,
  getBudgetAlerts,
  getCategoryColor,
  getExpenseCategories,
  getRecentMonthKeys,
} from '../utils/finance';
import { formatCurrency, formatMonthLabel, getMonthKey } from '../utils/format';

export const BudgetsView: React.FC = () => {
  const {
    state,
    transactions,
    budgets,
    worksheets,
    customExpenseCategories,
    selectedMonth,
    setSelectedMonth,
    lastSavedAt,
    currency,
    upsertBudget,
    deleteBudget,
    importBudgetLimitsFromWorksheet,
  } = useFinance();

  const expenseCategories = useMemo(
    () => getExpenseCategories(customExpenseCategories),
    [customExpenseCategories]
  );

  const currentMonth = getMonthKey();

  const [newCategory, setNewCategory] = useState<string>(
    expenseCategories[0] ?? 'Housing'
  );
  const [newLimit, setNewLimit] = useState('');
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');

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

  const progressList = useMemo(
    () => calculateUnifiedBudgetProgress(state, selectedMonth),
    [state, selectedMonth]
  );

  const alerts = useMemo(() => getBudgetAlerts(progressList), [progressList]);

  const totals = useMemo(() => {
    const totalLimit = progressList.reduce((sum, p) => sum + p.budget.limit, 0);
    const totalSpent = progressList.reduce((sum, p) => sum + p.spent, 0);
    return {
      totalLimit,
      totalSpent,
      remaining: totalLimit - totalSpent,
    };
  }, [progressList]);

  const unbudgetedCategories = useMemo(() => {
    const budgetedSet = new Set(budgets.map((b) => b.category.toLowerCase()));
    const breakdown = calculateUnifiedCategoryBreakdown(
      state,
      selectedMonth,
      'expense'
    );
    return breakdown.filter((item) => !budgetedSet.has(item.category.toLowerCase()));
  }, [budgets, state, selectedMonth]);

  const sheetHasExpenses = Boolean(
    worksheets[selectedMonth]?.expenses &&
      worksheets[selectedMonth].expenses.length > 0
  );

  const handleAddOrUpdateBudget = (e: React.FormEvent) => {
    e.preventDefault();
    const limit = Number(newLimit);
    if (!Number.isFinite(limit) || limit <= 0) {
      setFormError('Please enter a monthly limit greater than 0.');
      return;
    }
    setFormError('');
    upsertBudget(newCategory, limit);
    setNewLimit('');
    setNotice(`Saved monthly limit for ${newCategory} ✓`);
  };

  const handleUseBudgetSheet = () => {
    const count = importBudgetLimitsFromWorksheet(selectedMonth);
    if (count > 0) {
      setNotice(
        `Updated ${count} monthly limit(s) from your ${formatMonthLabel(
          selectedMonth
        )} Budget Sheet ✓`
      );
    } else {
      setNotice(
        `No non-zero expense rows found in your ${formatMonthLabel(
          selectedMonth
        )} Budget Sheet.`
      );
    }
  };

  const startInlineEdit = (id: string, currentLimit: number) => {
    setEditingId(id);
    setEditValue(String(currentLimit));
  };

  const commitInlineEdit = (category: string) => {
    const parsed = Number(editValue);
    if (Number.isFinite(parsed) && parsed > 0) {
      upsertBudget(category, parsed);
      setNotice(`Updated ${category} limit ✓`);
    }
    setEditingId(null);
  };

  return (
    <div className="feature-page">
      <div className="feature-header">
        <div className="feature-title-group">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h2 className="feature-title">Monthly Limits</h2>
            {lastSavedAt && (
              <span className="badge badge-success">
                <Check size={12} />
                Saved ✓
              </span>
            )}
          </div>
          <p className="feature-subtitle">
            Counts spending from both Money Log and Budget Sheet for{' '}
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
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!sheetHasExpenses}
            onClick={handleUseBudgetSheet}
          >
            <FileSpreadsheet size={16} />
            Use Budget Sheet for Limits
          </button>
        </div>
      </div>

      {notice && (
        <div className="form-notice" role="status">
          {notice}
        </div>
      )}

      <div className="feature-kpi-grid">
        <div className="feature-kpi-card">
          <span className="feature-kpi-label">Total Monthly Limit</span>
          <span className="feature-kpi-value">
            {formatCurrency(totals.totalLimit, currency)}
          </span>
          <span className="feature-kpi-meta">
            Across {progressList.length} category(ies)
          </span>
        </div>
        <div className="feature-kpi-card">
          <span className="feature-kpi-label">Spent So Far</span>
          <span className="feature-kpi-value">
            {formatCurrency(totals.totalSpent, currency)}
          </span>
          <span className="feature-kpi-meta">
            {formatMonthLabel(selectedMonth)}
          </span>
        </div>
        <div className="feature-kpi-card">
          <span className="feature-kpi-label">Left to Spend</span>
          <span
            className={`feature-kpi-value ${
              totals.remaining >= 0 ? 'is-positive' : 'is-negative'
            }`}
          >
            {formatCurrency(totals.remaining, currency)}
          </span>
          <span className="feature-kpi-meta">
            {alerts.length === 0
              ? 'Everything is on track'
              : `${alerts.length} category(ies) need attention`}
          </span>
        </div>
      </div>

      {alerts.length > 0 && (
        <div
          className={`alert-banner ${
            alerts.some((a) => a.status === 'exceeded')
              ? 'is-danger'
              : 'is-warning'
          }`}
          role="alert"
        >
          <AlertTriangle size={20} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Heads up for {formatMonthLabel(selectedMonth)}:</strong>{' '}
            {alerts
              .map(
                (a) =>
                  `${a.budget.category} (${a.percentage.toFixed(0)}%${
                    a.status === 'exceeded' ? ' — Over Limit' : ' — Almost Full'
                  })`
              )
              .join(' • ')}
          </div>
        </div>
      )}

      <form className="card feature-form-card" onSubmit={handleAddOrUpdateBudget}>
        <div className="section-heading" style={{ marginBottom: 0 }}>
          <span>Set or Change a Limit</span>
        </div>
        {formError && <div className="form-error">{formError}</div>}
        <div className="feature-form-grid">
          <div className="form-field">
            <label className="form-label" htmlFor="budget-category">
              Category
            </label>
            <select
              id="budget-category"
              className="select"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
            >
              {expenseCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="budget-limit">
              Monthly Limit ({currency})
            </label>
            <input
              id="budget-limit"
              type="number"
              step="1"
              min="1"
              className="input"
              placeholder="e.g., 500"
              value={newLimit}
              onChange={(e) => setNewLimit(e.target.value)}
            />
          </div>
          <div className="form-field" style={{ justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-primary">
              <Plus size={16} />
              Save Limit
            </button>
          </div>
        </div>
      </form>

      {progressList.length === 0 ? (
        <div className="card empty-state">
          <h3>No monthly limits set yet</h3>
          <p>
            Pick a category above (like Groceries or Dining) and set a monthly
            limit, or click "Use Budget Sheet for Limits" if you filled out your
            Budget Sheet.
          </p>
        </div>
      ) : (
        <div className="feature-cards-grid">
          {progressList.map((item) => {
            const { budget, spent, remaining, percentage, status } = item;
            const fillWidth = Math.min(100, Math.max(0, percentage));
            const statusLabel =
              status === 'exceeded'
                ? 'Over Limit'
                : status === 'warning'
                ? 'Almost Full'
                : 'On Track';
            const badgeClass =
              status === 'exceeded'
                ? 'badge-danger'
                : status === 'warning'
                ? 'badge-warning'
                : 'badge-success';

            return (
              <div key={budget.id} className="card budget-card">
                <div className="card-top-row">
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 8,
                      }}
                    >
                      <span className="category-pill" style={{ fontSize: 16 }}>
                        <span
                          className="category-dot"
                          style={{
                            backgroundColor: getCategoryColor(budget.category),
                          }}
                        />
                        <strong>{budget.category}</strong>
                      </span>
                      {budget.sheetItemId && (
                        <span className="badge badge-primary">
                          From Budget Sheet
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="row-actions">
                    <span className={`badge ${badgeClass}`}>
                      {status === 'ok' ? (
                        <CheckCircle2 size={12} />
                      ) : (
                        <AlertTriangle size={12} />
                      )}
                      {statusLabel}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-label={`Edit ${budget.category} limit`}
                      onClick={() => startInlineEdit(budget.id, budget.limit)}
                    >
                      <Edit2 size={14} />
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-label={`Remove ${budget.category} limit`}
                      onClick={() => deleteBudget(budget.id)}
                    >
                      <Trash2 size={14} />
                      Remove
                    </button>
                  </div>
                </div>

                {editingId === budget.id ? (
                  <div className="budget-inline-edit">
                    <input
                      type="number"
                      min="1"
                      step="1"
                      className="input"
                      aria-label={`New limit for ${budget.category}`}
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      onBlur={() => {
                        const parsed = Number(editValue);
                        if (Number.isFinite(parsed) && parsed > 0) {
                          upsertBudget(budget.category, parsed);
                          setNotice(`Updated ${budget.category} limit ✓`);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => commitInlineEdit(budget.category)}
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setEditingId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="budget-numbers">
                    <span>
                      <strong>{formatCurrency(spent, currency)}</strong> spent of{' '}
                      {formatCurrency(budget.limit, currency)}
                    </span>
                    <span className="tabular-nums">
                      {percentage.toFixed(0)}%
                    </span>
                  </div>
                )}

                <div
                  className="progress-track"
                  role="progressbar"
                  aria-valuenow={Math.round(percentage)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${budget.category} limit usage`}
                >
                  <div
                    className={`progress-fill status-${status}`}
                    style={{ width: `${fillWidth}%` }}
                  />
                </div>

                <div
                  style={{
                    fontSize: 13,
                    color:
                      remaining < 0 ? 'var(--danger)' : 'var(--text-muted)',
                    fontWeight: remaining < 0 ? 600 : 400,
                  }}
                >
                  {remaining >= 0
                    ? `${formatCurrency(remaining, currency)} left to spend`
                    : `${formatCurrency(Math.abs(remaining), currency)} over your limit`}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {unbudgetedCategories.length > 0 && (
        <div className="card">
          <div className="section-heading">
            <span>
              Categories Without a Limit in {formatMonthLabel(selectedMonth)}
            </span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {unbudgetedCategories.map((item) => (
              <div
                key={item.category}
                className="badge badge-neutral"
                style={{ padding: '6px 12px', gap: 8 }}
              >
                <span
                  className="category-dot"
                  style={{ backgroundColor: item.color }}
                />
                <span>
                  {item.category}: {formatCurrency(item.amount, currency)}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: '2px 6px' }}
                  onClick={() => {
                    setNewCategory(item.category);
                    setNewLimit(String(Math.ceil(item.amount / 50) * 50 || 100));
                  }}
                >
                  Set Limit
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
