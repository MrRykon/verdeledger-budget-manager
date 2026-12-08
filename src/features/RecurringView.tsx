import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  Edit2,
  Pause,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useFinance } from '../store/FinanceContext';
import type {
  DepositMethod,
  NewRecurringInput,
  RecurringFrequency,
  RecurringItem,
  SheetPeriodOption,
  TransactionType,
} from '../types/finance';
import {
  DEPOSIT_METHOD_OPTIONS,
  PAYMENT_METHODS,
  calculateAvailableDate,
  calculateCashFlowForecast,
  estimateMonthlyRecurringTotals,
  getCategoryColor,
  getDefaultClearingDays,
  getDepositMethodLabel,
  getExpenseCategories,
  getIncomeCategories,
  getNextPaycheckAndWarnings,
} from '../utils/finance';
import { formatCurrency, formatDate, getTodayISO } from '../utils/format';
import {
  getBudgetSheetOptions,
  getSheetPeriodChoices,
  resolveBudgetSheetOptionForPeriod,
} from '../utils/worksheet';

const FREQUENCY_LABELS: Record<RecurringFrequency, string> = {
  weekly: 'Every week',
  biweekly: 'Every 2 weeks',
  monthly: 'Every month',
  quarterly: 'Every 3 months',
  yearly: 'Once a year',
};

interface RecurringFormState {
  name: string;
  type: TransactionType;
  amount: string;
  category: string;
  frequency: RecurringFrequency;
  nextDueDate: string;
  paymentMethod: string;
  depositMethod: DepositMethod;
  clearingDays: string;
  isActive: boolean;
  notes: string;
  sheetItemId: string;
  sheetPeriod: SheetPeriodOption;
}

function makeRecurringForm(
  item: RecurringItem | null | undefined,
  expenseCategories: string[]
): RecurringFormState {
  if (item) {
    const dm = item.depositMethod ?? 'direct_deposit';
    return {
      name: item.name,
      type: item.type,
      amount: String(item.amount),
      category: item.category,
      frequency: item.frequency,
      nextDueDate: item.nextDueDate,
      paymentMethod: item.paymentMethod,
      depositMethod: dm,
      clearingDays: String(item.clearingDays ?? getDefaultClearingDays(dm)),
      isActive: item.isActive,
      notes: item.notes ?? '',
      sheetItemId: item.sheetItemId ? item.sheetItemId.replace(/^sheet-/, '') : '',
      sheetPeriod: item.sheetPeriod ?? 'full',
    };
  }
  return {
    name: '',
    type: 'expense',
    amount: '',
    category: expenseCategories.includes('Subscriptions')
      ? 'Subscriptions'
      : expenseCategories[0] ?? 'Other',
    frequency: 'monthly',
    nextDueDate: getTodayISO(),
    paymentMethod: PAYMENT_METHODS[1],
    depositMethod: 'direct_deposit',
    clearingDays: '0',
    isActive: true,
    notes: '',
    sheetItemId: '',
    sheetPeriod: 'full',
  };
}

export const RecurringView: React.FC = () => {
  const {
    recurring,
    accounts,
    worksheets,
    selectedMonth,
    customExpenseCategories,
    customIncomeCategories,
    currency,
    addRecurring,
    updateRecurring,
    deleteRecurring,
    toggleRecurring,
    logRecurringAsTransaction,
  } = useFinance();

  const expenseCategories = useMemo(
    () => getExpenseCategories(customExpenseCategories),
    [customExpenseCategories]
  );
  const incomeCategories = useMemo(
    () => getIncomeCategories(customIncomeCategories),
    [customIncomeCategories]
  );

  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all');
  const [showUpcomingSchedule, setShowUpcomingSchedule] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<RecurringItem | null>(null);
  const [form, setForm] = useState<RecurringFormState>(() =>
    makeRecurringForm(null, expenseCategories)
  );
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');

  const monthlyTotals = useMemo(
    () => estimateMonthlyRecurringTotals(recurring),
    [recurring]
  );

  const forecast30 = useMemo(
    () => calculateCashFlowForecast(accounts, recurring, 30),
    [accounts, recurring]
  );

  const paycheckStatus = useMemo(
    () => getNextPaycheckAndWarnings(recurring),
    [recurring]
  );

  const activeSheet = worksheets[selectedMonth];
  const sheetOptionsForType = useMemo(
    () => getBudgetSheetOptions(activeSheet, form.type),
    [activeSheet, form.type]
  );
  const sheetPeriodChoices = useMemo(
    () =>
      form.sheetItemId
        ? getSheetPeriodChoices(activeSheet, form.sheetItemId, form.frequency)
        : [],
    [activeSheet, form.sheetItemId, form.frequency]
  );

  const visibleItems = useMemo(() => {
    return recurring
      .filter((item) => (typeFilter === 'all' ? true : item.type === typeFilter))
      .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate));
  }, [recurring, typeFilter]);

  const activeCount = useMemo(
    () => recurring.filter((r) => r.isActive).length,
    [recurring]
  );

  const openAdd = () => {
    setEditingItem(null);
    setForm(makeRecurringForm(null, expenseCategories));
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (item: RecurringItem) => {
    setEditingItem(item);
    setForm(makeRecurringForm(item, expenseCategories));
    setFormError('');
    setModalOpen(true);
  };

  const handleTypeChange = (nextType: TransactionType) => {
    const valid = nextType === 'income' ? incomeCategories : expenseCategories;
    const category = valid.includes(form.category)
      ? form.category
      : valid[0] ?? 'Other';
    setForm((prev) => ({
      ...prev,
      type: nextType,
      category,
      sheetItemId: '',
      sheetPeriod: 'full',
    }));
  };

  const applySheetPull = (
    targetSheetItemId: string,
    targetPeriod: SheetPeriodOption
  ) => {
    if (!targetSheetItemId) {
      setForm((prev) => ({
        ...prev,
        sheetItemId: '',
        sheetPeriod: 'full',
      }));
      return;
    }
    const opt = sheetOptionsForType.find(
      (o) => o.sheetItemId === targetSheetItemId
    );
    const resolved = resolveBudgetSheetOptionForPeriod(
      activeSheet,
      targetSheetItemId,
      targetPeriod
    );
    setForm((prev) => ({
      ...prev,
      sheetItemId: targetSheetItemId,
      sheetPeriod: targetPeriod,
      name: prev.name.trim() ? prev.name : opt?.name ?? prev.name,
      category: opt?.category || prev.category,
      amount:
        resolved !== null && resolved > 0 ? String(resolved) : prev.amount,
      depositMethod: opt?.depositMethod ?? prev.depositMethod,
      clearingDays:
        opt?.clearingDays !== undefined
          ? String(opt.clearingDays)
          : prev.clearingDays,
      nextDueDate: opt?.receivedDate || prev.nextDueDate,
    }));
  };

  const handleSelectSheetSource = (nextSheetItemId: string) => {
    if (!nextSheetItemId) {
      setForm((prev) => ({ ...prev, sheetItemId: '', sheetPeriod: 'full' }));
      return;
    }
    const choices = getSheetPeriodChoices(
      activeSheet,
      nextSheetItemId,
      form.frequency
    );
    const defaultPeriod = choices[0]?.period ?? 'full';
    const opt = sheetOptionsForType.find(
      (o) => o.sheetItemId === nextSheetItemId
    );
    const resolved = resolveBudgetSheetOptionForPeriod(
      activeSheet,
      nextSheetItemId,
      defaultPeriod
    );
    setForm((prev) => ({
      ...prev,
      sheetItemId: nextSheetItemId,
      sheetPeriod: defaultPeriod,
      name: opt?.name || prev.name,
      category: opt?.category || prev.category,
      amount:
        resolved !== null && resolved > 0 ? String(resolved) : prev.amount,
      depositMethod: opt?.depositMethod ?? prev.depositMethod,
      clearingDays:
        opt?.clearingDays !== undefined
          ? String(opt.clearingDays)
          : prev.clearingDays,
      nextDueDate: opt?.receivedDate || prev.nextDueDate,
    }));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(form.amount);
    if (!form.name.trim()) {
      setFormError('Please enter a name for this bill or paycheck.');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setFormError('Please enter an amount greater than 0.');
      return;
    }

    const clearingDays = Math.max(0, Number(form.clearingDays) || 0);
    const dueDate = form.nextDueDate || getTodayISO();
    const payload: NewRecurringInput = {
      name: form.name.trim(),
      type: form.type,
      amount,
      category: form.category,
      frequency: form.frequency,
      nextDueDate: dueDate,
      paymentMethod: form.paymentMethod,
      depositMethod: form.type === 'income' ? form.depositMethod : undefined,
      clearingDays: form.type === 'income' ? clearingDays : undefined,
      availableDate:
        form.type === 'income'
          ? calculateAvailableDate(dueDate, clearingDays)
          : undefined,
      isActive: form.isActive,
      notes: form.notes.trim() || undefined,
      sheetItemId: form.sheetItemId || undefined,
      sheetPeriod: form.sheetItemId ? form.sheetPeriod : undefined,
    };

    if (editingItem) {
      updateRecurring(editingItem.id, payload);
      setNotice(`Saved changes to "${payload.name}".`);
    } else {
      addRecurring(payload);
      setNotice(`Added "${payload.name}" to your regular bills & paychecks.`);
    }
    setModalOpen(false);
    setEditingItem(null);
  };

  const handleLogTransaction = (item: RecurringItem) => {
    const created = logRecurringAsTransaction(item.id);
    if (created) {
      setNotice(
        `Marked "${created.description}" (${formatCurrency(
          created.amount,
          currency
        )}) as paid and moved the next due date forward.`
      );
    }
  };

  const categoryChoices =
    form.type === 'income' ? incomeCategories : expenseCategories;

  return (
    <div className="feature-page">
      <div className="feature-header">
        <div className="feature-title-group">
          <h2 className="feature-title">Regular Bills & Paychecks</h2>
          <p className="feature-subtitle">
            Keep track of rent, subscriptions, and paychecks that repeat so you
            never miss a due date.
          </p>
        </div>

        <div className="feature-actions">
          <button type="button" className="btn btn-primary" onClick={openAdd}>
            <Plus size={16} />
            Add Bill or Paycheck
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
          <span className="feature-kpi-label">Expected Pay / Month</span>
          <span className="feature-kpi-value is-positive">
            {formatCurrency(monthlyTotals.monthlyIncome, currency)}
          </span>
          <span className="feature-kpi-meta">From active paychecks</span>
        </div>
        <div className="feature-kpi-card">
          <span className="feature-kpi-label">Regular Bills / Month</span>
          <span className="feature-kpi-value is-negative">
            {formatCurrency(monthlyTotals.monthlyExpenses, currency)}
          </span>
          <span className="feature-kpi-meta">From active bills</span>
        </div>
        <div className="feature-kpi-card">
          <span className="feature-kpi-label">Left After Regular Bills</span>
          <span
            className={`feature-kpi-value ${
              monthlyTotals.netMonthlyRecurring >= 0 ? 'is-positive' : 'is-negative'
            }`}
          >
            {formatCurrency(monthlyTotals.netMonthlyRecurring, currency)}
          </span>
          <span className="feature-kpi-meta">
            {activeCount} of {recurring.length} active
          </span>
        </div>
      </div>

      {forecast30.events.length > 0 && (
        <div className="card">
          <div className="section-heading" style={{ marginBottom: showUpcomingSchedule ? 12 : 0 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <CalendarClock size={18} />
              Upcoming 30-Day Schedule ({forecast30.events.length} due soon)
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowUpcomingSchedule((v) => !v)}
            >
              {showUpcomingSchedule ? (
                <>
                  Hide Schedule <ChevronUp size={14} />
                </>
              ) : (
                <>
                  View 30-Day Schedule <ChevronDown size={14} />
                </>
              )}
            </button>
          </div>

          {showUpcomingSchedule && (
            <>
              <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 12 }}>
                Starting cash/checking:{' '}
                <strong>{formatCurrency(forecast30.startingLiquidBalance, currency)}</strong>{' '}
                → Estimated balance in 30 days:{' '}
                <strong>{formatCurrency(forecast30.projectedEndingBalance, currency)}</strong>
              </p>

              <div className="table-wrap">
                <table className="tx-table">
                  <thead>
                    <tr>
                      <th>Due Date</th>
                      <th>Bill / Paycheck</th>
                      <th>Category</th>
                      <th style={{ textAlign: 'right' }}>Amount</th>
                      <th style={{ textAlign: 'right' }}>Estimated Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {forecast30.events.map((ev, idx) => (
                      <tr key={`${ev.recurringId}-${ev.date}-${idx}`}>
                        <td style={{ whiteSpace: 'nowrap' }}>{formatDate(ev.date)}</td>
                        <td>
                          <strong>
                            {ev.name} ({ev.type === 'income' ? 'Paycheck' : 'Bill'})
                          </strong>
                        </td>
                        <td>
                          <span className="category-pill">
                            <span
                              className="category-dot"
                              style={{ backgroundColor: getCategoryColor(ev.category) }}
                            />
                            {ev.category}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <span className={`tx-amount ${ev.type}`}>
                            {ev.type === 'income' ? '+' : '-'}
                            {formatCurrency(ev.amount, currency)}
                          </span>
                        </td>
                        <td
                          style={{
                            textAlign: 'right',
                            fontWeight: 600,
                            color:
                              ev.projectedBalance >= 0
                                ? 'var(--text)'
                                : 'var(--danger)',
                          }}
                          className="tabular-nums"
                        >
                          {formatCurrency(ev.projectedBalance, currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {recurring.length > 0 && (
        <div className="card rec-timeline-strip">
          <div className="rec-timeline-header">
            <strong>Monthly Payday &amp; Bill Timeline</strong>
            {paycheckStatus.nextPaycheck && (
              <span className="badge badge-success">
                Next payday: {paycheckStatus.nextPaycheck.name} (
                {formatDate(paycheckStatus.nextPaycheck.nextDueDate)}
                {paycheckStatus.availableDate &&
                paycheckStatus.availableDate !==
                  paycheckStatus.nextPaycheck.nextDueDate
                  ? ` → Clears ${formatDate(paycheckStatus.availableDate)}`
                  : ''}
                )
              </span>
            )}
          </div>
          <div className="rec-timeline-items">
            {recurring
              .filter((r) => r.isActive)
              .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate))
              .slice(0, 6)
              .map((r) => (
                <div key={`tl-${r.id}`} className="rec-timeline-pill">
                  <span className="rec-timeline-date">
                    {formatDate(r.nextDueDate)}
                  </span>
                  <span className="rec-timeline-name">
                    {r.name} ({r.type === 'income' ? 'Paycheck' : 'Bill'})
                  </span>
                  <span className={`tx-amount ${r.type}`}>
                    {r.type === 'income' ? '+' : '-'}
                    {formatCurrency(r.amount, currency)}
                  </span>
                </div>
              ))}
          </div>
        </div>
      )}

      <div className="feature-actions">
        <button
          type="button"
          className={`btn btn-sm ${
            typeFilter === 'all' ? 'btn-primary' : 'btn-secondary'
          }`}
          onClick={() => setTypeFilter('all')}
        >
          All ({recurring.length})
        </button>
        <button
          type="button"
          className={`btn btn-sm ${
            typeFilter === 'expense' ? 'btn-primary' : 'btn-secondary'
          }`}
          onClick={() => setTypeFilter('expense')}
        >
          Bills
        </button>
        <button
          type="button"
          className={`btn btn-sm ${
            typeFilter === 'income' ? 'btn-primary' : 'btn-secondary'
          }`}
          onClick={() => setTypeFilter('income')}
        >
          Paychecks
        </button>
      </div>

      {visibleItems.length === 0 ? (
        <div className="card empty-state">
          <CalendarClock size={28} />
          <h3>No regular bills or paychecks yet</h3>
          <p>
            Add rent, utilities, subscriptions, or paychecks so you can mark them
            paid in one click.
          </p>
          <button type="button" className="btn btn-primary" onClick={openAdd}>
            <Plus size={16} />
            Add Bill or Paycheck
          </button>
        </div>
      ) : (
        <div className="feature-cards-grid">
          {visibleItems.map((item) => (
            <div
              key={item.id}
              className={`card recurring-card ${
                item.isActive ? '' : 'is-paused'
              }`}
            >
              <div className="card-top-row">
                <div>
                  <h3 style={{ fontSize: 16, fontWeight: 700 }}>{item.name}</h3>
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: 6,
                      marginTop: 6,
                    }}
                  >
                    <span
                      className={`badge ${
                        item.type === 'income' ? 'badge-success' : 'badge-neutral'
                      }`}
                    >
                      {item.type === 'income' ? 'Paycheck' : 'Bill'}
                    </span>
                    <span className="badge badge-primary">
                      {FREQUENCY_LABELS[item.frequency]}
                    </span>
                    <span
                      className={`badge ${
                        item.isActive ? 'badge-success' : 'badge-warning'
                      }`}
                    >
                      {item.isActive ? 'Active' : 'Paused'}
                    </span>
                    {item.sheetItemId && (
                      <span className="badge badge-primary">
                        From Budget Sheet
                      </span>
                    )}
                  </div>
                </div>
                <div
                  className={`tx-amount ${item.type}`}
                  style={{ fontSize: 18 }}
                >
                  {item.type === 'income' ? '+' : '-'}
                  {formatCurrency(item.amount, currency)}
                </div>
              </div>

              <div className="recurring-meta-grid">
                <div className="recurring-meta-item">
                  <span>Category</span>
                  <strong className="category-pill" style={{ display: 'inline-flex' }}>
                    <span
                      className="category-dot"
                      style={{ backgroundColor: getCategoryColor(item.category) }}
                    />
                    {item.category}
                  </strong>
                </div>
                <div className="recurring-meta-item">
                  <span>{item.type === 'income' ? 'Check arrives' : 'Next Due Date'}</span>
                  <strong>{formatDate(item.nextDueDate)}</strong>
                </div>
                {item.type === 'income' && (
                  <div className="recurring-meta-item">
                    <span>Money available</span>
                    <strong>
                      {formatDate(
                        calculateAvailableDate(
                          item.nextDueDate,
                          item.clearingDays ?? getDefaultClearingDays(item.depositMethod)
                        )
                      )}
                      {item.depositMethod ? ` (${getDepositMethodLabel(item.depositMethod)})` : ''}
                    </strong>
                  </div>
                )}
                <div className="recurring-meta-item">
                  <span>Payment Method</span>
                  <strong>{item.paymentMethod}</strong>
                </div>
                <div className="recurring-meta-item">
                  <span>Last Recorded</span>
                  <strong>
                    {item.lastLoggedDate
                      ? formatDate(item.lastLoggedDate)
                      : 'Not yet'}
                  </strong>
                </div>
              </div>

              {item.notes && (
                <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                  {item.notes}
                </p>
              )}

              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  gap: 8,
                  paddingTop: 8,
                  borderTop: '1px solid var(--border)',
                }}
              >
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => handleLogTransaction(item)}
                >
                  <Check size={14} />
                  Mark Paid
                </button>
                <div className="row-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    aria-label={
                      item.isActive
                        ? `Pause ${item.name}`
                        : `Resume ${item.name}`
                    }
                    onClick={() => toggleRecurring(item.id)}
                  >
                    {item.isActive ? <Pause size={13} /> : <Play size={13} />}
                    {item.isActive ? 'Pause' : 'Resume'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label={`Edit ${item.name}`}
                    onClick={() => openEdit(item)}
                  >
                    <Edit2 size={14} />
                    Edit
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label={`Remove ${item.name}`}
                    onClick={() => deleteRecurring(item.id)}
                  >
                    <Trash2 size={14} />
                    Remove
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <div
          className="feature-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="rec-modal-title"
        >
          <form className="feature-modal" onSubmit={handleSave}>
            <div className="feature-modal-header">
              <h3 id="rec-modal-title" className="feature-modal-title">
                {editingItem ? 'Edit Bill or Paycheck' : 'Add Regular Bill or Paycheck'}
              </h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="Close"
                onClick={() => setModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            {formError && <div className="form-error">{formError}</div>}

            <div className="feature-form-grid">
              {sheetOptionsForType.length > 0 && (
                <div className="form-field form-field-full rec-sheet-pull-box">
                  <label className="form-label" htmlFor="rec-sheet-item">
                    Pull Amount from Budget Sheet
                  </label>
                  <select
                    id="rec-sheet-item"
                    className="select"
                    value={form.sheetItemId}
                    onChange={(e) => handleSelectSheetSource(e.target.value)}
                  >
                    <option value="">Custom (manual amount)</option>
                    {sheetOptionsForType.map((opt) => (
                      <option key={opt.sheetItemId} value={opt.sheetItemId}>
                        {opt.label}
                        {opt.amount > 0
                          ? ` — ${formatCurrency(opt.amount, currency)}/mo`
                          : ''}
                      </option>
                    ))}
                  </select>

                  {form.sheetItemId && sheetPeriodChoices.length > 0 && (
                    <div className="rec-period-picker">
                      <div className="rec-period-choices">
                        {sheetPeriodChoices.map((choice) => (
                          <button
                            key={choice.period}
                            type="button"
                            className={`btn btn-sm ${
                              form.sheetPeriod === choice.period
                                ? 'btn-primary'
                                : 'btn-secondary'
                            }`}
                            onClick={() =>
                              applySheetPull(form.sheetItemId, choice.period)
                            }
                          >
                            {choice.label}: {formatCurrency(choice.amount, currency)}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          applySheetPull(form.sheetItemId, form.sheetPeriod)
                        }
                      >
                        Use Amount
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="form-field form-field-full">
                <label className="form-label" htmlFor="rec-name">
                  Name
                </label>
                <input
                  id="rec-name"
                  type="text"
                  required
                  className="input"
                  placeholder="e.g., Internet Bill, Rent, Paycheck"
                  value={form.name}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="rec-type">
                  Type
                </label>
                <select
                  id="rec-type"
                  className="select"
                  value={form.type}
                  onChange={(e) =>
                    handleTypeChange(e.target.value as TransactionType)
                  }
                >
                  <option value="expense">Bill (Money Out)</option>
                  <option value="income">Paycheck (Money In)</option>
                </select>
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="rec-amount">
                  Amount
                </label>
                <input
                  id="rec-amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  className="input"
                  value={form.amount}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, amount: e.target.value }))
                  }
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="rec-category">
                  Category
                </label>
                <select
                  id="rec-category"
                  className="select"
                  value={form.category}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, category: e.target.value }))
                  }
                >
                  {categoryChoices.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="rec-frequency">
                  How Often
                </label>
                <select
                  id="rec-frequency"
                  className="select"
                  value={form.frequency}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      frequency: e.target.value as RecurringFrequency,
                    }))
                  }
                >
                  {Object.entries(FREQUENCY_LABELS).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="rec-due">
                  Next Due Date
                </label>
                <input
                  id="rec-due"
                  type="date"
                  required
                  className="input"
                  value={form.nextDueDate}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, nextDueDate: e.target.value }))
                  }
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="rec-method">
                  Payment Method
                </label>
                <select
                  id="rec-method"
                  className="select"
                  value={form.paymentMethod}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, paymentMethod: e.target.value }))
                  }
                >
                  {PAYMENT_METHODS.map((pm) => (
                    <option key={pm} value={pm}>
                      {pm}
                    </option>
                  ))}
                </select>
              </div>

              {form.type === 'income' && (
                <>
                  <div className="form-field">
                    <label className="form-label" htmlFor="rec-deposit-method">
                      Deposit Type
                    </label>
                    <select
                      id="rec-deposit-method"
                      className="select"
                      value={form.depositMethod}
                      onChange={(e) => {
                        const dm = e.target.value as DepositMethod;
                        setForm((prev) => ({
                          ...prev,
                          depositMethod: dm,
                          clearingDays: String(getDefaultClearingDays(dm)),
                        }));
                      }}
                    >
                      {DEPOSIT_METHOD_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="form-field">
                    <label className="form-label" htmlFor="rec-clearing-days">
                      Bank Hold Days
                    </label>
                    <input
                      id="rec-clearing-days"
                      type="number"
                      min="0"
                      max="30"
                      className="input"
                      value={form.clearingDays}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          clearingDays: e.target.value,
                        }))
                      }
                    />
                  </div>
                </>
              )}

              <div className="form-field form-field-full">
                <label className="form-label" htmlFor="rec-notes">
                  Notes (optional)
                </label>
                <input
                  id="rec-notes"
                  type="text"
                  className="input"
                  value={form.notes}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, notes: e.target.value }))
                  }
                />
              </div>

              <div className="form-field form-field-full">
                <label
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}
                >
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, isActive: e.target.checked }))
                    }
                  />
                  <span>Active (include in monthly totals)</span>
                </label>
              </div>
            </div>

            <div className="form-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setModalOpen(false)}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                {editingItem ? 'Save Changes' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
