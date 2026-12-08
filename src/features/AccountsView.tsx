import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Edit2,
  Landmark,
  Link2,
  Plus,
  RefreshCw,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import {
  type PlaidHealthResponse,
  checkPlaidHealth,
  createPlaidLinkToken,
  disconnectPlaidItemApi,
  exchangePlaidPublicToken,
  fetchPlaidLiabilities,
  fetchPlaidRecurring,
  getPlaidServerUrl,
  mapPlaidAccountToInput,
  mapPlaidLiabilityToDebtInput,
  mapPlaidRecurringToInput,
  mapPlaidTransactionToInput,
  openPlaidLink,
  setPlaidServerUrl,
  syncPlaidTransactions,
} from '../services/plaidClient';
import { AuthContext } from '../store/AuthContext';
import { useFinance } from '../store/FinanceContext';
import type {
  AccountType,
  FinancialAccount,
  NewAccountInput,
} from '../types/finance';
import { calculateNetWorth } from '../utils/finance';
import { formatCurrency, formatDate, formatMonthLabel, getMonthKey } from '../utils/format';

const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  checking: 'Checking Account',
  savings: 'Savings Account',
  cash: 'Cash',
  credit: 'Credit Card',
  investment: 'Investments',
  loan: 'Loan',
};

interface AccountFormState {
  name: string;
  type: AccountType;
  balance: string;
  institutionName: string;
  mask: string;
  creditLimit: string;
}

function makeAccountForm(acc?: FinancialAccount | null): AccountFormState {
  if (acc) {
    return {
      name: acc.name,
      type: acc.type,
      balance: String(acc.balance),
      institutionName: acc.institutionName ?? '',
      mask: acc.mask ?? '',
      creditLimit: acc.creditLimit !== undefined ? String(acc.creditLimit) : '',
    };
  }
  return {
    name: '',
    type: 'checking',
    balance: '',
    institutionName: '',
    mask: '',
    creditLimit: '',
  };
}

export const AccountsView: React.FC = () => {
  const auth = useContext(AuthContext);
  const username = auth?.activeUser?.username;

  const {
    accounts,
    debts,
    transactions,
    selectedMonth,
    lastPlaidSyncAt,
    currency,
    addAccount,
    updateAccount,
    deleteAccount,
    syncPlaidData,
    disconnectPlaidItem,
    addDebt,
    addRecurring,
    applyPlaidTransactionsToWorksheet,
  } = useFinance();

  const netWorth = useMemo(
    () => calculateNetWorth(accounts, debts),
    [accounts, debts]
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<FinancialAccount | null>(
    null
  );
  const [form, setForm] = useState<AccountFormState>(() => makeAccountForm());
  const [formError, setFormError] = useState('');

  const [editingBalanceId, setEditingBalanceId] = useState<string | null>(null);
  const [balanceDraft, setBalanceDraft] = useState('');
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Plaid Bank Sync State
  const [serverUrl, setServerUrl] = useState(() => getPlaidServerUrl());
  const [health, setHealth] = useState<PlaidHealthResponse>({
    ok: false,
    configured: false,
    offline: true,
    items: [],
    linkedItemCount: 0,
  });
  const [busySync, setBusySync] = useState(false);
  const [showSetupGuide, setShowSetupGuide] = useState(false);

  const refreshHealth = useCallback(async (urlOverride?: string) => {
    const res = await checkPlaidHealth(urlOverride);
    setHealth(res);
  }, []);

  useEffect(() => {
    void refreshHealth();
  }, [refreshHealth]);

  const handleSaveServerUrl = async () => {
    const saved = setPlaidServerUrl(serverUrl);
    setServerUrl(saved);
    await refreshHealth(saved);
    setNotice(`Checked bank sync server at ${saved}.`);
  };

  const handleConnectBank = async () => {
    setErrorMsg('');
    setNotice('');
    setBusySync(true);
    try {
      const { link_token } = await createPlaidLinkToken(username, serverUrl);
      await openPlaidLink({
        token: link_token,
        onSuccess: async (publicToken, metadata) => {
          try {
            const exchanged = await exchangePlaidPublicToken(
              publicToken,
              metadata,
              username,
              serverUrl
            );
            const synced = await syncPlaidTransactions(username, serverUrl);
            const mappedAccounts = (
              synced.accounts.length > 0 ? synced.accounts : exchanged.accounts
            ).map((a) => mapPlaidAccountToInput(a, currency));
            const mappedTxs = synced.transactions.map(mapPlaidTransactionToInput);
            const result = syncPlaidData(
              mappedAccounts,
              mappedTxs,
              synced.syncedAt
            );
            await refreshHealth(serverUrl);
            setNotice(
              `Connected ${exchanged.institutionName || 'bank'}: ${result.addedAccounts} account(s) and ${result.addedTransactions} entry(ies) synced.`
            );
          } catch (err) {
            setErrorMsg(
              err instanceof Error ? err.message : 'Failed to finish bank connection.'
            );
          } finally {
            setBusySync(false);
          }
        },
        onExit: () => {
          setBusySync(false);
        },
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not start bank connection. Check Setup Guide below.'
      );
      setBusySync(false);
    }
  };

  const handleSyncNow = async () => {
    setErrorMsg('');
    setNotice('');
    setBusySync(true);
    try {
      const synced = await syncPlaidTransactions(username, serverUrl);
      const mappedAccounts = synced.accounts.map((a) =>
        mapPlaidAccountToInput(a, currency)
      );
      const mappedTxs = synced.transactions.map(mapPlaidTransactionToInput);
      const result = syncPlaidData(mappedAccounts, mappedTxs, synced.syncedAt);
      await refreshHealth(serverUrl);
      setNotice(
        `Bank sync complete: ${result.addedAccounts} new account(s), ${result.updatedAccounts} updated, ${result.addedTransactions} new entry(ies).`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not sync bank accounts.'
      );
    } finally {
      setBusySync(false);
    }
  };

  const handleDisconnectBank = async (itemId: string, label?: string) => {
    setErrorMsg('');
    try {
      await disconnectPlaidItemApi(itemId, serverUrl);
    } catch {
      // Remove local copy even if server is offline
    }
    disconnectPlaidItem(itemId);
    await refreshHealth(serverUrl);
    setNotice(`Disconnected ${label || 'bank connection'}.`);
  };

  const handleImportLiabilities = async () => {
    setErrorMsg('');
    setBusySync(true);
    try {
      const res = await fetchPlaidLiabilities(username, serverUrl);
      const list = res.liabilities ?? [];
      for (const item of list) {
        addDebt(mapPlaidLiabilityToDebtInput(item));
      }
      setNotice(
        list.length > 0
          ? `Imported ${list.length} debt(s) from your connected bank.`
          : 'No credit or loan liabilities were returned by your connected bank.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not fetch bank liabilities.'
      );
    } finally {
      setBusySync(false);
    }
  };

  const handleImportRecurring = async () => {
    setErrorMsg('');
    setBusySync(true);
    try {
      const res = await fetchPlaidRecurring(username, serverUrl);
      const list = res.recurring ?? [];
      for (const item of list) {
        addRecurring(mapPlaidRecurringToInput(item));
      }
      setNotice(
        list.length > 0
          ? `Imported ${list.length} regular bill(s) / paycheck(s) from your bank.`
          : 'No recurring bills were detected yet.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not fetch recurring bills.'
      );
    } finally {
      setBusySync(false);
    }
  };

  const monthPlaidTxCount = useMemo(
    () =>
      transactions.filter(
        (tx) => tx.source === 'plaid' && getMonthKey(tx.date) === selectedMonth
      ).length,
    [transactions, selectedMonth]
  );

  const handleUpdateSheetFromBank = () => {
    setErrorMsg('');
    const res = applyPlaidTransactionsToWorksheet(selectedMonth);
    if (res.updatedCount === 0 && res.addedCount === 0) {
      setNotice(
        `No synced bank transactions found for ${formatMonthLabel(selectedMonth)}.`
      );
      return;
    }
    setNotice(
      `Updated ${formatMonthLabel(selectedMonth)} Budget Sheet from bank: ${res.updatedCount} row(s) updated, ${res.addedCount} new row(s) added.`
    );
  };

  const openAdd = () => {
    setEditingAccount(null);
    setForm(makeAccountForm(null));
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (acc: FinancialAccount) => {
    setEditingAccount(acc);
    setForm(makeAccountForm(acc));
    setFormError('');
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const balance = Number(form.balance || 0);
    if (!form.name.trim()) {
      setFormError('Please enter a name for this account or card.');
      return;
    }
    if (!Number.isFinite(balance)) {
      setFormError('Please enter a valid number for the current balance.');
      return;
    }

    const creditLimit =
      form.type === 'credit' && form.creditLimit.trim()
        ? Math.max(0, Number(form.creditLimit) || 0)
        : undefined;

    const payload: NewAccountInput = {
      name: form.name.trim(),
      type: form.type,
      balance,
      institutionName: form.institutionName.trim() || undefined,
      mask: form.mask.trim() || undefined,
      creditLimit,
      currency,
      source: 'manual',
    };

    if (editingAccount) {
      updateAccount(editingAccount.id, payload);
      setNotice(`Updated "${payload.name}".`);
    } else {
      addAccount(payload);
      setNotice(`Added "${payload.name}".`);
    }
    setModalOpen(false);
    setEditingAccount(null);
  };

  const startBalanceEdit = (acc: FinancialAccount) => {
    setEditingBalanceId(acc.id);
    setBalanceDraft(String(acc.balance));
  };

  const saveBalanceEdit = (acc: FinancialAccount) => {
    const parsed = Number(balanceDraft);
    if (Number.isFinite(parsed)) {
      updateAccount(acc.id, { balance: parsed });
      setNotice(`Updated balance for "${acc.name}".`);
    }
    setEditingBalanceId(null);
  };

  const linkedItems = health.items ?? [];
  const hasPlaidAccounts =
    linkedItems.length > 0 || accounts.some((a) => a.source === 'plaid');

  const statusBadge = health.ok
    ? health.configured
      ? { label: 'Ready to Connect', cls: 'badge-success' }
      : { label: 'Keys Needed', cls: 'badge-warning' }
    : { label: 'Bank Sync Off', cls: 'badge-neutral' };

  return (
    <div className="accounts-page">
      <div className="feature-header">
        <div className="feature-title-group">
          <h2 className="feature-title">My Balances</h2>
          <p className="feature-subtitle">
            Keep track of your cash, bank accounts, savings, and credit cards in
            one place.
          </p>
        </div>

        <div className="feature-actions">
          <button type="button" className="btn btn-primary" onClick={openAdd}>
            <Plus size={16} />
            Add Account or Card
          </button>
        </div>
      </div>

      {notice && (
        <div className="form-notice" role="status">
          {notice}
        </div>
      )}
      {errorMsg && (
        <div className="form-error" role="alert">
          {errorMsg}
        </div>
      )}

      <div className="feature-kpi-grid">
        <div className="feature-kpi-card">
          <span className="feature-kpi-label">What You Own</span>
          <span className="feature-kpi-value is-positive">
            {formatCurrency(netWorth.totalAssets, currency)}
          </span>
          <span className="feature-kpi-meta">
            Cash, checking, savings & investments
          </span>
        </div>
        <div className="feature-kpi-card">
          <span className="feature-kpi-label">What You Owe</span>
          <span
            className={`feature-kpi-value ${
              netWorth.totalLiabilities > 0 ? 'is-negative' : ''
            }`}
          >
            {formatCurrency(netWorth.totalLiabilities, currency)}
          </span>
          <span className="feature-kpi-meta">
            Credit cards, loans & tracked debts
          </span>
        </div>
        <div className="feature-kpi-card">
          <span className="feature-kpi-label">Total Net Worth</span>
          <span
            className={`feature-kpi-value ${
              netWorth.netWorth >= 0 ? 'is-positive' : 'is-negative'
            }`}
          >
            {formatCurrency(netWorth.netWorth, currency)}
          </span>
          <span className="feature-kpi-meta">
            What you own minus what you owe
          </span>
        </div>
      </div>

      {/* Calm, Beginner-Friendly Bank Sync Card */}
      <div className="card bank-sync-card">
        <div className="bank-sync-header">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <h3 style={{ fontSize: 16, fontWeight: 700 }}>
                Connect Your Bank (Plaid)
              </h3>
              <span className={`badge ${statusBadge.cls}`}>
                {statusBadge.label}
              </span>
            </div>
            <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
              Optional: automatically pull balances and transactions from your
              bank when the local sync server is running.
              {lastPlaidSyncAt
                ? ` Last synced ${formatDate(lastPlaidSyncAt.slice(0, 10))}.`
                : ''}
            </p>
          </div>

          <div className="bank-sync-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busySync || !health.ok || !health.configured}
              onClick={handleConnectBank}
            >
              <Link2 size={14} />
              Connect Bank
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busySync || !health.ok || !health.configured}
              onClick={handleSyncNow}
            >
              <RefreshCw size={14} />
              Sync Now
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-expanded={showSetupGuide}
              onClick={() => setShowSetupGuide((v) => !v)}
            >
              Setup Guide & Server Settings
              {showSetupGuide ? (
                <ChevronUp size={14} />
              ) : (
                <ChevronDown size={14} />
              )}
            </button>
          </div>
        </div>

        {linkedItems.length > 0 && (
          <div className="bank-linked-list">
            {linkedItems.map((item) => (
              <div key={item.itemId} className="bank-linked-item">
                <div>
                  <strong>{item.institutionName || 'Connected Bank'}</strong>
                  {item.linkedAt && (
                    <span
                      style={{
                        fontSize: 12,
                        color: 'var(--text-muted)',
                        marginLeft: 8,
                      }}
                    >
                      Connected {formatDate(item.linkedAt.slice(0, 10))}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    handleDisconnectBank(item.itemId, item.institutionName)
                  }
                >
                  <Unlink size={14} />
                  Disconnect
                </button>
              </div>
            ))}
          </div>
        )}

        {(hasPlaidAccounts || monthPlaidTxCount > 0) && (
          <div className="bank-sync-actions">
            {hasPlaidAccounts && health.ok && health.configured && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busySync}
                  onClick={handleImportLiabilities}
                >
                  Import Debts from Bank
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busySync}
                  onClick={handleImportRecurring}
                >
                  Import Regular Bills from Bank
                </button>
              </>
            )}
            {monthPlaidTxCount > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busySync}
                onClick={handleUpdateSheetFromBank}
              >
                Update Budget Sheet from Bank
              </button>
            )}
          </div>
        )}

        {showSetupGuide && (
          <div className="bank-setup-panel">
            <div>
              <strong>How to turn on automatic bank sync (optional):</strong>
              <ol style={{ margin: '6px 0 0 18px', padding: 0, lineHeight: 1.7 }}>
                <li>
                  Copy <code>server/.env.example</code> to{' '}
                  <code>server/.env</code> and paste your free Plaid Sandbox
                  keys (<code>PLAID_CLIENT_ID</code> &amp;{' '}
                  <code>PLAID_SECRET</code>).
                </li>
                <li>
                  Run <code>npm.cmd run server</code> in the project folder to
                  start the local sync helper.
                </li>
                <li>Click Check Connection below, then click Connect Bank.</li>
              </ol>
            </div>

            <div className="bank-setup-url-row">
              <label
                htmlFor="plaid-server-url"
                style={{ fontWeight: 600, fontSize: 13 }}
              >
                Sync Server Address:
              </label>
              <input
                id="plaid-server-url"
                type="url"
                className="input"
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleSaveServerUrl}
              >
                Save &amp; Check Connection
              </button>
            </div>
          </div>
        )}
      </div>

      {accounts.length === 0 ? (
        <div className="card empty-state">
          <Landmark size={28} />
          <h3>No accounts or cards added yet</h3>
          <p>
            Add your checking account, savings, cash on hand, or credit cards to
            see your total net worth at a glance. Adding expenses in Money Log
            updates manual account balances automatically.
          </p>
          <button type="button" className="btn btn-primary" onClick={openAdd}>
            <Plus size={16} />
            Add Account or Card
          </button>
        </div>
      ) : (
        <div className="accounts-cards-grid">
          {accounts.map((acc) => {
            const isOwed = acc.type === 'credit' || acc.type === 'loan';
            const isPlaid = acc.source === 'plaid';
            const utilPct =
              acc.type === 'credit' && acc.creditLimit && acc.creditLimit > 0
                ? (Math.max(0, acc.balance) / acc.creditLimit) * 100
                : null;

            return (
              <div key={acc.id} className="card account-card">
                <div className="account-card-top">
                  <div>
                    <h3 style={{ fontSize: 17, fontWeight: 700 }}>{acc.name}</h3>
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 6,
                        marginTop: 5,
                      }}
                    >
                      <span
                        className={`badge ${
                          isOwed ? 'badge-warning' : 'badge-primary'
                        }`}
                      >
                        {ACCOUNT_TYPE_LABELS[acc.type]}
                      </span>
                      {isPlaid && (
                        <span className="badge badge-success">Bank Synced</span>
                      )}
                      {acc.institutionName && (
                        <span className="badge badge-neutral">
                          {acc.institutionName}
                        </span>
                      )}
                      {acc.mask && (
                        <span className="badge badge-neutral">
                          •••• {acc.mask}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {editingBalanceId === acc.id ? (
                  <div className="account-inline-balance">
                    <input
                      type="number"
                      step="0.01"
                      className="input"
                      aria-label={`New balance for ${acc.name}`}
                      value={balanceDraft}
                      onChange={(e) => setBalanceDraft(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => saveBalanceEdit(acc)}
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setEditingBalanceId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div>
                    <div
                      className={`account-balance-big ${
                        isOwed && acc.balance > 0 ? 'is-debt' : ''
                      }`}
                    >
                      {formatCurrency(acc.balance, currency)}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {isOwed ? 'Amount owed' : 'Current balance'}
                      {acc.availableBalance !== undefined &&
                        ` • Available: ${formatCurrency(
                          acc.availableBalance,
                          currency
                        )}`}
                    </div>
                  </div>
                )}

                {utilPct !== null && acc.creditLimit && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: 12,
                        color: 'var(--text-muted)',
                      }}
                    >
                      <span>Card Limit Used</span>
                      <span className="tabular-nums">
                        {utilPct.toFixed(0)}% of{' '}
                        {formatCurrency(acc.creditLimit, currency)}
                      </span>
                    </div>
                    <div className="progress-track">
                      <div
                        className={`progress-fill ${
                          utilPct > 50
                            ? 'status-exceeded'
                            : utilPct > 30
                            ? 'status-warning'
                            : 'status-ok'
                        }`}
                        style={{ width: `${Math.min(100, utilPct)}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="account-actions-footer">
                  {!isPlaid && (
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => startBalanceEdit(acc)}
                      >
                        Update Balance
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => openEdit(acc)}
                      >
                        <Edit2 size={14} />
                        Edit
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      deleteAccount(acc.id);
                      setNotice(`Removed "${acc.name}".`);
                    }}
                  >
                    <Trash2 size={14} />
                    Remove
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div
          className="feature-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="acc-modal-title"
        >
          <form className="feature-modal" onSubmit={handleSave}>
            <div className="feature-modal-header">
              <h3 id="acc-modal-title" className="feature-modal-title">
                {editingAccount
                  ? 'Edit Account or Card'
                  : 'Add Account or Card'}
              </h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="Close modal"
                onClick={() => setModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            {formError && <div className="form-error">{formError}</div>}

            <div className="feature-form-grid">
              <div className="form-field form-field-full">
                <label className="form-label" htmlFor="acc-name">
                  Account Name
                </label>
                <input
                  id="acc-name"
                  type="text"
                  required
                  className="input"
                  placeholder="e.g., Main Checking, Cash Wallet, Visa Card"
                  value={form.name}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="acc-type">
                  Type
                </label>
                <select
                  id="acc-type"
                  className="select"
                  value={form.type}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      type: e.target.value as AccountType,
                    }))
                  }
                >
                  {Object.entries(ACCOUNT_TYPE_LABELS).map(([val, label]) => (
                    <option key={val} value={val}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="acc-balance">
                  {form.type === 'credit' || form.type === 'loan'
                    ? 'Amount Currently Owed'
                    : 'Current Balance'}
                </label>
                <input
                  id="acc-balance"
                  type="number"
                  step="0.01"
                  required
                  className="input"
                  placeholder="0.00"
                  value={form.balance}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, balance: e.target.value }))
                  }
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="acc-bank">
                  Bank / Institution (optional)
                </label>
                <input
                  id="acc-bank"
                  type="text"
                  className="input"
                  placeholder="e.g., Local Credit Union"
                  value={form.institutionName}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      institutionName: e.target.value,
                    }))
                  }
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="acc-mask">
                  Last 4 Digits (optional)
                </label>
                <input
                  id="acc-mask"
                  type="text"
                  maxLength={4}
                  className="input"
                  placeholder="1234"
                  value={form.mask}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, mask: e.target.value }))
                  }
                />
              </div>

              {form.type === 'credit' && (
                <div className="form-field form-field-full">
                  <label className="form-label" htmlFor="acc-limit">
                    Credit Limit (optional)
                  </label>
                  <input
                    id="acc-limit"
                    type="number"
                    min="0"
                    step="50"
                    className="input"
                    placeholder="e.g., 5000"
                    value={form.creditLimit}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        creditLimit: e.target.value,
                      }))
                    }
                  />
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
                {editingAccount ? 'Save Changes' : 'Add Account'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
