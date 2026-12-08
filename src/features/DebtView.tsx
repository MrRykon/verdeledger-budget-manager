import React, { useMemo, useState } from 'react';
import {
  CreditCard,
  DollarSign,
  Edit2,
  FileSpreadsheet,
  Plus,
  Trash2,
  TrendingDown,
  X,
} from 'lucide-react';
import { useFinance } from '../store/FinanceContext';
import type {
  DebtItem,
  DebtPayoffStrategy,
  NewDebtInput,
} from '../types/finance';
import { calculateDebtPayoffPlan } from '../utils/finance';
import { formatCurrency } from '../utils/format';

interface DebtFormState {
  name: string;
  lender: string;
  balance: string;
  apr: string;
  minimumPayment: string;
  dueDay: string;
  linkedAccountId: string;
}

function makeDebtForm(debt?: DebtItem | null): DebtFormState {
  if (debt) {
    return {
      name: debt.name,
      lender: debt.lender ?? '',
      balance: String(debt.balance),
      apr: String(debt.apr),
      minimumPayment: String(debt.minimumPayment),
      dueDay: debt.dueDay !== undefined ? String(debt.dueDay) : '',
      linkedAccountId: debt.linkedAccountId ?? '',
    };
  }
  return {
    name: '',
    lender: '',
    balance: '',
    apr: '',
    minimumPayment: '',
    dueDay: '15',
    linkedAccountId: '',
  };
}

export const DebtView: React.FC = () => {
  const {
    debts,
    accounts,
    worksheets,
    selectedMonth,
    currency,
    addDebt,
    updateDebt,
    deleteDebt,
    recordDebtPayment,
    syncWorksheetDebtsToDebtTracker,
  } = useFinance();

  const [strategy, setStrategy] = useState<DebtPayoffStrategy>('avalanche');
  const [extraPayment, setExtraPayment] = useState('150');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingDebt, setEditingDebt] = useState<DebtItem | null>(null);
  const [form, setForm] = useState<DebtFormState>(() => makeDebtForm());
  const [formError, setFormError] = useState('');

  const [paymentInputs, setPaymentInputs] = useState<Record<string, string>>({});
  const [logPaymentAsTx, setLogPaymentAsTx] = useState(true);
  const [notice, setNotice] = useState('');

  const parsedExtra = Math.max(0, Number(extraPayment) || 0);

  const activePlan = useMemo(
    () => calculateDebtPayoffPlan(debts, parsedExtra, strategy),
    [debts, parsedExtra, strategy]
  );

  const avalanchePlan = useMemo(
    () => calculateDebtPayoffPlan(debts, parsedExtra, 'avalanche'),
    [debts, parsedExtra]
  );

  const snowballPlan = useMemo(
    () => calculateDebtPayoffPlan(debts, parsedExtra, 'snowball'),
    [debts, parsedExtra]
  );

  const totals = useMemo(() => {
    const totalBalance = debts.reduce((s, d) => s + Math.max(0, d.balance), 0);
    const totalMin = debts.reduce(
      (s, d) => s + (d.balance > 0 ? Math.max(0, d.minimumPayment) : 0),
      0
    );
    const weightedApr =
      totalBalance > 0
        ? debts.reduce((s, d) => s + d.balance * d.apr, 0) / totalBalance
        : 0;
    return { totalBalance, totalMin, weightedApr };
  }, [debts]);

  const openAdd = () => {
    setEditingDebt(null);
    setForm(makeDebtForm(null));
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (debt: DebtItem) => {
    setEditingDebt(debt);
    setForm(makeDebtForm(debt));
    setFormError('');
    setModalOpen(true);
  };

  const handleSaveDebt = (e: React.FormEvent) => {
    e.preventDefault();
    const balance = Number(form.balance);
    const apr = Number(form.apr || 0);
    const minimumPayment = Number(form.minimumPayment);
    const dueDay = form.dueDay.trim() ? Number(form.dueDay) : undefined;

    if (!form.name.trim()) {
      setFormError('Please enter a name for this debt.');
      return;
    }
    if (!Number.isFinite(balance) || balance < 0) {
      setFormError('Amount owed must be 0 or greater.');
      return;
    }
    if (!Number.isFinite(apr) || apr < 0) {
      setFormError('Interest rate must be 0 or greater.');
      return;
    }
    if (!Number.isFinite(minimumPayment) || minimumPayment < 0) {
      setFormError('Minimum monthly payment must be 0 or greater.');
      return;
    }

    const payload: NewDebtInput = {
      name: form.name.trim(),
      lender: form.lender.trim() || undefined,
      balance,
      apr,
      minimumPayment,
      dueDay:
        dueDay !== undefined && Number.isFinite(dueDay)
          ? Math.max(1, Math.min(31, Math.round(dueDay)))
          : undefined,
      linkedAccountId: form.linkedAccountId || undefined,
    };

    if (editingDebt) {
      updateDebt(editingDebt.id, payload);
      setNotice(`Saved changes to "${payload.name}".`);
    } else {
      addDebt(payload);
      setNotice(`Added "${payload.name}" to your debts.`);
    }
    setModalOpen(false);
    setEditingDebt(null);
  };

  const handleRecordPayment = (debt: DebtItem) => {
    const raw = paymentInputs[debt.id] ?? String(debt.minimumPayment || '');
    const amt = Number(raw);
    if (!Number.isFinite(amt) || amt <= 0) return;

    recordDebtPayment(debt.id, amt, logPaymentAsTx, debt.linkedAccountId);
    setPaymentInputs((prev) => ({ ...prev, [debt.id]: '' }));
    setNotice(
      `Recorded ${formatCurrency(amt, currency)} payment toward "${debt.name}".`
    );
  };

  const interestDiff = Math.abs(
    snowballPlan.totalInterestPaid - avalanchePlan.totalInterestPaid
  );

  const sheetHasDebts = Boolean(
    worksheets[selectedMonth]?.debts &&
      worksheets[selectedMonth].debts.length > 0
  );

  const handlePullFromSheet = () => {
    const count = syncWorksheetDebtsToDebtTracker(selectedMonth);
    setNotice(
      count > 0
        ? `Pulled ${count} debt(s) from your Budget Sheet ✓`
        : 'No non-zero debt rows found in your Budget Sheet.'
    );
  };

  return (
    <div className="feature-page">
      <div className="feature-header">
        <div className="feature-title-group">
          <h2 className="feature-title">Debts & Payoff Plan</h2>
          <p className="feature-subtitle">
            See everything you owe and find out how quickly you can pay it off.
          </p>
        </div>

        <div className="feature-actions">
          {sheetHasDebts && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handlePullFromSheet}
            >
              <FileSpreadsheet size={16} />
              Pull Debts from Budget Sheet
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={openAdd}>
            <Plus size={16} />
            Add Debt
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
          <span className="feature-kpi-label">Total Owed</span>
          <span
            className={`feature-kpi-value ${
              totals.totalBalance > 0 ? 'is-negative' : 'is-positive'
            }`}
          >
            {formatCurrency(totals.totalBalance, currency)}
          </span>
          <span className="feature-kpi-meta">{debts.length} debt(s) listed</span>
        </div>
        <div className="feature-kpi-card">
          <span className="feature-kpi-label">Minimum Payments / Mo</span>
          <span className="feature-kpi-value">
            {formatCurrency(totals.totalMin, currency)}
          </span>
          <span className="feature-kpi-meta">Smallest monthly payment total</span>
        </div>
        <div className="feature-kpi-card">
          <span className="feature-kpi-label">Average Interest Rate</span>
          <span className="feature-kpi-value">
            {totals.weightedApr.toFixed(1)}%
          </span>
          <span className="feature-kpi-meta">Across what you owe</span>
        </div>
        <div className="feature-kpi-card">
          <span className="feature-kpi-label">Time Until Debt-Free</span>
          <span className="feature-kpi-value is-positive">
            {debts.length === 0 || totals.totalBalance === 0
              ? 'Debt Free'
              : activePlan.canPayOff
              ? `${activePlan.totalMonths} mo`
              : '600+ mo'}
          </span>
          <span className="feature-kpi-meta">
            Total interest: {formatCurrency(activePlan.totalInterestPaid, currency)}
          </span>
        </div>
      </div>

      {debts.some((d) => d.balance > 0) && (
        <div className="card">
          <div className="section-heading">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <TrendingDown size={18} />
              Compare Payoff Plans
            </span>
          </div>

          <div className="debt-sim-controls">
            <div className="row-actions" style={{ flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn btn-sm ${
                  strategy === 'avalanche' ? 'btn-primary' : 'btn-secondary'
                }`}
                onClick={() => setStrategy('avalanche')}
              >
                Pay highest interest first (saves most)
              </button>
              <button
                type="button"
                className={`btn btn-sm ${
                  strategy === 'snowball' ? 'btn-primary' : 'btn-secondary'
                }`}
                onClick={() => setStrategy('snowball')}
              >
                Pay smallest debt first (quickest wins)
              </button>
            </div>

            <div className="debt-extra-field">
              <label className="form-label" htmlFor="debt-extra-payment">
                Extra Monthly Payment ({currency})
              </label>
              <input
                id="debt-extra-payment"
                type="number"
                min="0"
                step="25"
                className="input"
                style={{ width: 130 }}
                value={extraPayment}
                onChange={(e) => setExtraPayment(e.target.value)}
              />
            </div>
          </div>

          <div className="debt-compare-grid">
            <div
              className={`insight-card ${
                strategy === 'avalanche' ? 'severity-success' : 'severity-info'
              }`}
            >
              <div className="insight-title">
                Highest Interest First: {avalanchePlan.totalMonths} months
              </div>
              <div className="insight-desc">
                Interest paid:{' '}
                <strong>
                  {formatCurrency(avalanchePlan.totalInterestPaid, currency)}
                </strong>
                {avalanchePlan.totalInterestPaid <=
                  snowballPlan.totalInterestPaid &&
                  interestDiff > 0.5 &&
                  ` (saves ${formatCurrency(interestDiff, currency)})`}
              </div>
            </div>

            <div
              className={`insight-card ${
                strategy === 'snowball' ? 'severity-success' : 'severity-info'
              }`}
            >
              <div className="insight-title">
                Smallest Debt First: {snowballPlan.totalMonths} months
              </div>
              <div className="insight-desc">
                Interest paid:{' '}
                <strong>
                  {formatCurrency(snowballPlan.totalInterestPaid, currency)}
                </strong>
                {' — knocks out small balances fastest'}
              </div>
            </div>
          </div>

          {!activePlan.canPayOff && (
            <div className="form-error" style={{ marginTop: 12 }}>
              Your monthly payments do not cover the monthly interest yet. Try
              adding a bit more to Extra Monthly Payment.
            </div>
          )}

          <div className="table-wrap" style={{ marginTop: 14 }}>
            <table className="tx-table">
              <thead>
                <tr>
                  <th>Payoff Order</th>
                  <th>Interest Rate</th>
                  <th style={{ textAlign: 'right' }}>Amount Owed</th>
                  <th style={{ textAlign: 'right' }}>Months</th>
                  <th style={{ textAlign: 'right' }}>Interest Paid</th>
                </tr>
              </thead>
              <tbody>
                {activePlan.payoffOrder.map((item, idx) => (
                  <tr key={item.debtId}>
                    <td>
                      <strong>
                        {idx + 1}. {item.name}
                      </strong>
                    </td>
                    <td>{item.apr.toFixed(2)}%</td>
                    <td style={{ textAlign: 'right' }} className="tabular-nums">
                      {formatCurrency(item.startingBalance, currency)}
                    </td>
                    <td style={{ textAlign: 'right' }} className="tabular-nums">
                      {item.monthsToPayoff} mo
                    </td>
                    <td style={{ textAlign: 'right' }} className="tabular-nums">
                      {formatCurrency(item.totalInterestPaid, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {debts.length === 0 ? (
        <div className="card empty-state">
          <CreditCard size={28} />
          <h3>No debts listed</h3>
          <p>
            Add any credit card balance, car loan, or student loan to track
            payments and see your debt-free date.
          </p>
          <button type="button" className="btn btn-primary" onClick={openAdd}>
            <Plus size={16} />
            Add First Debt
          </button>
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 13,
                color: 'var(--text-muted)',
              }}
            >
              <input
                type="checkbox"
                checked={logPaymentAsTx}
                onChange={(e) => setLogPaymentAsTx(e.target.checked)}
              />
              Also add debt payments to Money Log
            </label>
          </div>

          <div className="feature-cards-grid">
            {debts.map((debt) => {
              const linkedAcc = debt.linkedAccountId
                ? accounts.find((a) => a.id === debt.linkedAccountId)
                : undefined;

              return (
                <div key={debt.id} className="card goal-card">
                  <div className="card-top-row">
                    <div>
                      <h3 style={{ fontSize: 16, fontWeight: 700 }}>
                        {debt.name}
                      </h3>
                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          gap: 6,
                          marginTop: 4,
                        }}
                      >
                        {debt.lender && (
                          <span className="badge badge-neutral">
                            {debt.lender}
                          </span>
                        )}
                        <span
                          className={`badge ${
                            debt.apr >= 15 ? 'badge-danger' : 'badge-warning'
                          }`}
                        >
                          {debt.apr.toFixed(1)}% interest
                        </span>
                        {linkedAcc && (
                          <span className="badge badge-primary">
                            Linked: {linkedAcc.name}
                          </span>
                        )}
                        {debt.sheetItemId && (
                          <span className="badge badge-primary">
                            Synced with Budget Sheet
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="row-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        aria-label={`Edit ${debt.name}`}
                        onClick={() => openEdit(debt)}
                      >
                        <Edit2 size={14} />
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        aria-label={`Remove ${debt.name}`}
                        onClick={() => deleteDebt(debt.id)}
                      >
                        <Trash2 size={14} />
                        Remove
                      </button>
                    </div>
                  </div>

                  <div className="recurring-meta-grid">
                    <div className="recurring-meta-item">
                      <span>Remaining Balance</span>
                      <strong className="tabular-nums">
                        {formatCurrency(debt.balance, currency)}
                      </strong>
                    </div>
                    <div className="recurring-meta-item">
                      <span>Minimum Monthly</span>
                      <strong className="tabular-nums">
                        {formatCurrency(debt.minimumPayment, currency)}/mo
                      </strong>
                    </div>
                    {debt.dueDay !== undefined && (
                      <div className="recurring-meta-item">
                        <span>Due Day</span>
                        <strong>Day {debt.dueDay}</strong>
                      </div>
                    )}
                  </div>

                  {debt.balance > 0 && (
                    <div className="goal-quick-row">
                      <input
                        type="number"
                        min="1"
                        step="0.01"
                        className="input goal-custom-input"
                        aria-label={`Payment amount for ${debt.name}`}
                        placeholder={String(debt.minimumPayment || 100)}
                        value={paymentInputs[debt.id] ?? ''}
                        onChange={(e) =>
                          setPaymentInputs((prev) => ({
                            ...prev,
                            [debt.id]: e.target.value,
                          }))
                        }
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => handleRecordPayment(debt)}
                      >
                        <DollarSign size={14} />
                        Record Payment
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {modalOpen && (
        <div
          className="feature-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="debt-modal-title"
        >
          <form className="feature-modal" onSubmit={handleSaveDebt}>
            <div className="feature-modal-header">
              <h3 id="debt-modal-title" className="feature-modal-title">
                {editingDebt ? 'Edit Debt' : 'Add Debt'}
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
              <div className="form-field form-field-full">
                <label className="form-label" htmlFor="debt-name">
                  Debt Name
                </label>
                <input
                  id="debt-name"
                  type="text"
                  required
                  className="input"
                  placeholder="e.g., Auto Loan, Credit Card"
                  value={form.name}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="debt-lender">
                  Company / Lender (optional)
                </label>
                <input
                  id="debt-lender"
                  type="text"
                  className="input"
                  placeholder="e.g., Local Credit Union"
                  value={form.lender}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, lender: e.target.value }))
                  }
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="debt-balance">
                  Amount Owed
                </label>
                <input
                  id="debt-balance"
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  className="input"
                  value={form.balance}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, balance: e.target.value }))
                  }
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="debt-apr">
                  Interest Rate (% APR)
                </label>
                <input
                  id="debt-apr"
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  className="input"
                  value={form.apr}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, apr: e.target.value }))
                  }
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="debt-min">
                  Minimum Monthly Payment
                </label>
                <input
                  id="debt-min"
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  className="input"
                  value={form.minimumPayment}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      minimumPayment: e.target.value,
                    }))
                  }
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="debt-due-day">
                  Due Day of Month
                </label>
                <input
                  id="debt-due-day"
                  type="number"
                  min="1"
                  max="31"
                  className="input"
                  value={form.dueDay}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, dueDay: e.target.value }))
                  }
                />
              </div>

              {accounts.length > 0 && (
                <div className="form-field form-field-full">
                  <label className="form-label" htmlFor="debt-linked-account">
                    Link to Account in My Balances (optional)
                  </label>
                  <select
                    id="debt-linked-account"
                    className="select"
                    value={form.linkedAccountId}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        linkedAccountId: e.target.value,
                      }))
                    }
                  >
                    <option value="">None (separate debt)</option>
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({acc.type})
                      </option>
                    ))}
                  </select>
                </div>
              )}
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
                {editingDebt ? 'Save Changes' : 'Save Debt'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
