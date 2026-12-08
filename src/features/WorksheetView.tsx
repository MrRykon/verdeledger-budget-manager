import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Download,
  FileSpreadsheet,
  Landmark,
  Link2,
  Plus,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import { useFinance } from '../store/FinanceContext';
import type {
  DailyEarningsGrid,
  DepositMethod,
  MonthlyWorksheet,
  SheetIncomeSource,
  SheetLineItem,
} from '../types/finance';
import { downloadCSV } from '../utils/csv';
import {
  DEPOSIT_METHOD_OPTIONS,
  calculateAvailableDate,
  getDefaultClearingDays,
  isIncomeAvailable,
} from '../utils/finance';
import {
  formatCurrency,
  formatDate,
  formatMonthLabel,
  getMonthKey,
  getTodayISO,
} from '../utils/format';
import {
  WEEKDAY_KEYS,
  WEEKDAY_LABELS,
  type WeekdayKey,
  computeEarningsGridTotals,
  computeLineItemTotals,
  computeWorksheetSummary,
  createBlankStarterWorksheet,
  createEmptyEarningsGrid,
  createEmptyWorksheet,
  exportWorksheetToCSV,
  resolveIncomeSourceAmount,
} from '../utils/worksheet';

function makeLocalId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getAdjacentMonthKey(monthKey: string, offset: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  const year = match ? Number(match[1]) : new Date().getFullYear();
  const month = match ? Number(match[2]) - 1 : new Date().getMonth();
  return getMonthKey(new Date(year, month + offset, 1));
}

interface SheetNumberInputProps {
  value: number;
  ariaLabel: string;
  onCommit: (nextValue: number) => void;
}

const SheetNumberInput: React.FC<SheetNumberInputProps> = ({
  value,
  ariaLabel,
  onCommit,
}) => {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  return (
    <input
      type="number"
      step="0.01"
      className="ws-cell-input ws-cell-num"
      aria-label={ariaLabel}
      value={focused ? draft : String(value)}
      onFocus={() => {
        setFocused(true);
        setDraft(value === 0 ? '' : String(value));
      }}
      onBlur={() => {
        setFocused(false);
        const parsed = Number(draft);
        const safe = Number.isFinite(parsed) ? parsed : 0;
        setDraft(String(safe));
        onCommit(safe);
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const parsed = Number(raw);
        onCommit(raw === '' || !Number.isFinite(parsed) ? 0 : parsed);
      }}
    />
  );
};

function updateLineItemInTree(
  items: SheetLineItem[],
  targetId: string,
  updater: (item: SheetLineItem) => SheetLineItem
): SheetLineItem[] {
  return items.map((item) => {
    if (item.id === targetId) {
      return updater(item);
    }
    if (item.children && item.children.length > 0) {
      return {
        ...item,
        children: updateLineItemInTree(item.children, targetId, updater),
      };
    }
    return item;
  });
}

function removeLineItemInTree(
  items: SheetLineItem[],
  targetId: string
): SheetLineItem[] {
  return items
    .filter((item) => item.id !== targetId)
    .map((item) => {
      if (item.children && item.children.length > 0) {
        return {
          ...item,
          children: removeLineItemInTree(item.children, targetId),
        };
      }
      return item;
    });
}

export const WorksheetView: React.FC = () => {
  const {
    worksheets,
    accounts,
    transactions,
    selectedMonth,
    setSelectedMonth,
    showPlanned,
    setShowPlanned,
    lastSavedAt,
    currency,
    saveWorksheet,
    updateWorksheet,
    copyWorksheetFromMonth,
    promoteFutureToCurrent,
    clearWorksheet,
    syncWorksheetToTransactions,
    applyPlaidTransactionsToWorksheet,
  } = useFinance();

  const currentMonth = getMonthKey();
  const todayISO = getTodayISO();
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const [expandedTimingIds, setExpandedTimingIds] = useState<
    Record<string, boolean>
  >({});
  const [notice, setNotice] = useState('');

  const monthOptions = useMemo(() => {
    const set = new Set<string>(Object.keys(worksheets));
    set.add(selectedMonth);
    for (let offset = -6; offset <= 3; offset++) {
      set.add(getAdjacentMonthKey(currentMonth, offset));
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [worksheets, currentMonth, selectedMonth]);

  const sheet: MonthlyWorksheet = useMemo(
    () => worksheets[selectedMonth] ?? createEmptyWorksheet(selectedMonth),
    [worksheets, selectedMonth]
  );

  const summary = useMemo(() => computeWorksheetSummary(sheet), [sheet]);

  const sheetIncomeAvailability = useMemo(() => {
    let availableNow = 0;
    let clearingSoon = 0;
    for (const src of sheet.incomeSources) {
      const amt = resolveIncomeSourceAmount(src, sheet.earningsGrids);
      const availDate =
        src.availableDate ||
        (src.receivedDate && src.clearingDays !== undefined
          ? calculateAvailableDate(src.receivedDate, src.clearingDays)
          : src.receivedDate);
      if (isIncomeAvailable({ receivedDate: src.receivedDate, availableDate: availDate }, todayISO)) {
        availableNow += amt;
      } else {
        clearingSoon += amt;
      }
    }
    return { availableNow, clearingSoon };
  }, [sheet.incomeSources, sheet.earningsGrids, todayISO]);

  const isSheetEmpty =
    sheet.incomeSources.length === 0 &&
    sheet.expenses.length === 0 &&
    sheet.debts.length === 0 &&
    sheet.earningsGrids.length === 0 &&
    sheet.taxesCurrent === 0 &&
    sheet.taxesFuture === 0;

  const prevMonthKey = getAdjacentMonthKey(selectedMonth, -1);
  const copySourceKey = useMemo(() => {
    if (worksheets[prevMonthKey]) return prevMonthKey;
    const other = Object.keys(worksheets)
      .filter((k) => k !== selectedMonth)
      .sort((a, b) => b.localeCompare(a))[0];
    return other ?? '';
  }, [worksheets, prevMonthKey, selectedMonth]);

  const commitSheet = (updater: (prev: MonthlyWorksheet) => MonthlyWorksheet) => {
    updateWorksheet(selectedMonth, updater);
  };

  const handleLoadStarter = () => {
    saveWorksheet(selectedMonth, createBlankStarterWorksheet(selectedMonth));
    setNotice(
      `Loaded starter categories ($0) for ${formatMonthLabel(selectedMonth)}.`
    );
  };

  const handleCopyPrevMonth = () => {
    if (!copySourceKey) {
      setNotice('No previous month sheet found to copy from.');
      return;
    }
    const ok = copyWorksheetFromMonth(copySourceKey, selectedMonth);
    if (ok) {
      setNotice(
        `Copied layout and numbers from ${formatMonthLabel(copySourceKey)}.`
      );
    }
  };

  const handlePromoteFuture = () => {
    promoteFutureToCurrent(selectedMonth);
    setNotice('Copied all Planned numbers into Today.');
  };

  const plaidAccounts = useMemo(
    () => accounts.filter((a) => a.source === 'plaid'),
    [accounts]
  );

  const monthPlaidTxs = useMemo(
    () =>
      transactions.filter(
        (tx) => tx.source === 'plaid' && getMonthKey(tx.date) === selectedMonth
      ),
    [transactions, selectedMonth]
  );

  const plaidBalanceTotal = useMemo(
    () =>
      plaidAccounts.reduce(
        (sum, acc) =>
          acc.type === 'credit' || acc.type === 'loan'
            ? sum - acc.balance
            : sum + acc.balance,
        0
      ),
    [plaidAccounts]
  );

  const handlePullPlaidInfo = () => {
    const res = applyPlaidTransactionsToWorksheet(selectedMonth);
    if (res.updatedCount === 0 && res.addedCount === 0) {
      setNotice(
        `No synced bank transactions found for ${formatMonthLabel(selectedMonth)}.`
      );
      return;
    }
    setNotice(
      `Pulled bank info into ${formatMonthLabel(selectedMonth)} Budget Sheet: ${res.updatedCount} updated, ${res.addedCount} added (zero double-counting).`
    );
  };

  const handleSyncToMoneyLog = () => {
    const res = syncWorksheetToTransactions(selectedMonth);
    setNotice(
      `Synced to Money Log: ${res.added} added, ${res.updated} updated (Home & Charts never double-count).`
    );
  };

  const handleExportCSV = () => {
    const csv = exportWorksheetToCSV(sheet);
    downloadCSV(`budget-sheet-${selectedMonth}.csv`, csv);
    setNotice(`Downloaded ${formatMonthLabel(selectedMonth)} spreadsheet.`);
  };

  const handleClearSheet = () => {
    clearWorksheet(selectedMonth);
    setNotice(`Cleared sheet for ${formatMonthLabel(selectedMonth)}.`);
  };

  const addIncomeSource = () => {
    commitSheet((prev) => ({
      ...prev,
      incomeSources: [
        ...prev.incomeSources,
        {
          id: makeLocalId('inc'),
          name: `Income ${prev.incomeSources.length + 1}`,
          amount: 0,
        },
      ],
    }));
  };

  const updateIncomeSource = (
    id: string,
    updates: Partial<SheetIncomeSource>
  ) => {
    commitSheet((prev) => ({
      ...prev,
      incomeSources: prev.incomeSources.map((src) =>
        src.id === id ? { ...src, ...updates } : src
      ),
    }));
  };

  const deleteIncomeSource = (id: string) => {
    commitSheet((prev) => ({
      ...prev,
      incomeSources: prev.incomeSources.filter((src) => src.id !== id),
    }));
  };

  const addTopLevelRow = (section: 'expenses' | 'debts') => {
    commitSheet((prev) => ({
      ...prev,
      [section]: [
        ...prev[section],
        {
          id: makeLocalId(section === 'expenses' ? 'exp' : 'debt'),
          name:
            section === 'expenses'
              ? `Expense ${prev.expenses.length + 1}`
              : `Debt ${prev.debts.length + 1}`,
          current: 0,
          future: 0,
        },
      ],
    }));
  };

  const addSubItem = (section: 'expenses' | 'debts', parentId: string) => {
    setCollapsedIds((prev) => ({ ...prev, [parentId]: false }));
    commitSheet((prev) => ({
      ...prev,
      [section]: updateLineItemInTree(prev[section], parentId, (parent) => {
        const existingChildren = parent.children ?? [];
        const newChild: SheetLineItem = {
          id: makeLocalId('sub'),
          name: `Item ${existingChildren.length + 1}`,
          current: 0,
          future: 0,
        };
        return {
          ...parent,
          children: [...existingChildren, newChild],
        };
      }),
    }));
  };

  const updateLineItem = (
    section: 'expenses' | 'debts',
    itemId: string,
    updates: Partial<SheetLineItem>
  ) => {
    commitSheet((prev) => ({
      ...prev,
      [section]: updateLineItemInTree(prev[section], itemId, (item) => ({
        ...item,
        ...updates,
      })),
    }));
  };

  const deleteLineItem = (section: 'expenses' | 'debts', itemId: string) => {
    commitSheet((prev) => ({
      ...prev,
      [section]: removeLineItemInTree(prev[section], itemId),
    }));
  };

  const addEarningsGrid = () => {
    commitSheet((prev) => ({
      ...prev,
      earningsGrids: [
        ...prev.earningsGrids,
        createEmptyEarningsGrid(
          `Daily Pay Tracker ${prev.earningsGrids.length + 1}`
        ),
      ],
    }));
  };

  const updateGrid = (
    gridId: string,
    updater: (g: DailyEarningsGrid) => DailyEarningsGrid
  ) => {
    commitSheet((prev) => ({
      ...prev,
      earningsGrids: prev.earningsGrids.map((g) =>
        g.id === gridId ? updater(g) : g
      ),
    }));
  };

  const deleteGrid = (gridId: string) => {
    commitSheet((prev) => ({
      ...prev,
      earningsGrids: prev.earningsGrids.filter((g) => g.id !== gridId),
      incomeSources: prev.incomeSources.map((src) =>
        src.linkedGridId === gridId ? { ...src, linkedGridId: undefined } : src
      ),
    }));
  };

  const linkGridToIncomeRow = (gridId: string, incomeId: string) => {
    commitSheet((prev) => ({
      ...prev,
      incomeSources: prev.incomeSources.map((src) => {
        if (src.id === incomeId) {
          return { ...src, linkedGridId: gridId };
        }
        if (src.linkedGridId === gridId) {
          return { ...src, linkedGridId: undefined };
        }
        return src;
      }),
    }));
  };

  const toggleCollapse = (id: string) => {
    setCollapsedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const expenseParentIds = useMemo(() => {
    const ids: string[] = [];
    const walk = (items: SheetLineItem[]) => {
      for (const item of items) {
        if (item.children && item.children.length > 0) {
          ids.push(item.id);
          walk(item.children);
        }
      }
    };
    walk(sheet.expenses);
    return ids;
  }, [sheet.expenses]);

  const allExpensesCollapsed =
    expenseParentIds.length > 0 &&
    expenseParentIds.every((id) => Boolean(collapsedIds[id]));

  const handleToggleAllExpenses = () => {
    const nextVal = !allExpensesCollapsed;
    setCollapsedIds((prev) => {
      const updated = { ...prev };
      for (const id of expenseParentIds) {
        updated[id] = nextVal;
      }
      return updated;
    });
  };

  const renderLineItemRows = (
    section: 'expenses' | 'debts',
    items: SheetLineItem[],
    depth = 0
  ): React.ReactNode[] => {
    const rows: React.ReactNode[] = [];
    for (const item of items) {
      const hasChildren = Boolean(item.children && item.children.length > 0);
      const isCollapsed = Boolean(collapsedIds[item.id]);
      const totals = computeLineItemTotals(item);

      rows.push(
        <tr key={item.id} className={hasChildren ? 'ws-parent-row' : undefined}>
          <td style={{ paddingLeft: depth * 22 + 10 }}>
            <div className="ws-name-cell">
              {hasChildren ? (
                <button
                  type="button"
                  className="ws-expand-btn"
                  aria-label={`Toggle ${item.name} breakdown`}
                  onClick={() => toggleCollapse(item.id)}
                >
                  {isCollapsed ? (
                    <ChevronRight size={14} />
                  ) : (
                    <ChevronDown size={14} />
                  )}
                </button>
              ) : (
                <span className="ws-depth-spacer" />
              )}
              <input
                type="text"
                className="ws-cell-input"
                aria-label={`${section === 'expenses' ? 'Expense' : 'Debt'} name ${item.name}`}
                value={item.name}
                onChange={(e) =>
                  updateLineItem(section, item.id, { name: e.target.value })
                }
              />
            </div>
          </td>
          <td className="ws-num-col">
            {hasChildren ? (
              <div className="ws-autosum-cell">
                <span className="ws-autosum-badge">Auto-sum</span>
                <span>{formatCurrency(totals.current, currency)}</span>
              </div>
            ) : (
              <SheetNumberInput
                value={item.current}
                ariaLabel={`${item.name} Today`}
                onCommit={(val) =>
                  updateLineItem(section, item.id, { current: val })
                }
              />
            )}
          </td>
          {showPlanned && (
            <td className="ws-num-col">
              {hasChildren ? (
                <div className="ws-autosum-cell">
                  <span>{formatCurrency(totals.future, currency)}</span>
                </div>
              ) : (
                <SheetNumberInput
                  value={item.future}
                  ariaLabel={`${item.name} Planned`}
                  onCommit={(val) =>
                    updateLineItem(section, item.id, { future: val })
                  }
                />
              )}
            </td>
          )}
          <td className="ws-actions-col">
            <div className="row-actions">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-label={`Break down ${item.name}`}
                onClick={() => addSubItem(section, item.id)}
              >
                + Break Down
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-label={`Remove ${item.name}`}
                onClick={() => deleteLineItem(section, item.id)}
              >
                <Trash2 size={14} />
                Remove
              </button>
            </div>
          </td>
        </tr>
      );

      if (hasChildren && !isCollapsed && item.children) {
        rows.push(...renderLineItemRows(section, item.children, depth + 1));
      }
    }
    return rows;
  };

  return (
    <div className="ws-page">
      <div className="feature-header">
        <div className="feature-title-group">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h2 className="feature-title">Budget Sheet</h2>
            <span className="badge badge-success" aria-label="Auto-save status">
              <Check size={12} />
              {lastSavedAt ? 'Saved ✓' : 'Auto-save on'}
            </span>
          </div>
          <p className="feature-subtitle">
            Start here — every income, bill, subscription, and debt payment you
            enter automatically updates Home, Money Log options, Monthly Limits,
            Regular Bills, Debts, and Charts.
          </p>
        </div>

        <div className="ws-toolbar">
          <select
            className="select"
            style={{ width: 'auto', minWidth: 145 }}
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
            className="btn btn-secondary btn-sm"
            onClick={handleLoadStarter}
          >
            <FileSpreadsheet size={15} />
            Load Starter Categories ($0)
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!copySourceKey}
            onClick={handleCopyPrevMonth}
          >
            <Copy size={15} />
            Copy Last Month
          </button>

          <button
            type="button"
            className={`btn btn-sm ${
              showPlanned ? 'btn-primary' : 'btn-secondary'
            }`}
            aria-pressed={showPlanned}
            onClick={() => setShowPlanned(!showPlanned)}
          >
            {showPlanned ? 'Hide Planned' : 'Show Planned'}
          </button>

          {showPlanned && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={isSheetEmpty}
              onClick={handlePromoteFuture}
            >
              <ArrowRightLeft size={15} />
              Use Planned as Today
            </button>
          )}

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={isSheetEmpty}
            onClick={handleSyncToMoneyLog}
          >
            <Send size={15} />
            Copy to Money Log
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={isSheetEmpty}
            onClick={handleExportCSV}
          >
            <Download size={15} />
            Download Spreadsheet (CSV)
          </button>

          <button
            type="button"
            className="btn btn-danger btn-sm"
            disabled={isSheetEmpty}
            onClick={handleClearSheet}
          >
            <Trash2 size={15} />
            Clear Sheet
          </button>
        </div>
      </div>

      {notice && (
        <div className="form-notice" role="status">
          {notice}
        </div>
      )}

      {(plaidAccounts.length > 0 || monthPlaidTxs.length > 0) && (
        <div
          className="card ws-bank-strip"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Landmark size={18} />
            <div>
              <strong>Bank Info (Plaid)</strong>
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                {plaidAccounts.length > 0
                  ? `${plaidAccounts.length} linked bank account${plaidAccounts.length === 1 ? '' : 's'} · Net balance ${formatCurrency(plaidBalanceTotal, currency)}`
                  : 'Bank transactions synced'}
                {` · ${monthPlaidTxs.length} synced transaction${monthPlaidTxs.length === 1 ? '' : 's'} in ${formatMonthLabel(selectedMonth)}`}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={monthPlaidTxs.length === 0}
            onClick={handlePullPlaidInfo}
          >
            <RefreshCw size={14} />
            Pull Bank Info into Sheet
          </button>
        </div>
      )}

      {isSheetEmpty && (
        <div className="card empty-state">
          <FileSpreadsheet size={28} />
          <h3>
            Your {formatMonthLabel(selectedMonth)} Budget Sheet is empty ($0)
          </h3>
          <p>
            Click "Load Starter Categories ($0)" to start with everyday bills
            like Housing and Groceries, or add your own rows below.
          </p>
          <div className="row-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleLoadStarter}
            >
              <FileSpreadsheet size={16} />
              Load Starter Categories ($0)
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={addIncomeSource}
            >
              <Plus size={16} />
              Add Income Row
            </button>
          </div>
        </div>
      )}

      {/* Top Summary Grid */}
      <div className="ws-summary-grid">
        {/* Income Sources Card */}
        <div className="card">
          <div className="ws-card-header">
            <div>
              <h3 className="ws-card-title">Income Sources</h3>
              <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Type your paychecks, link a Daily Pay Tracker, or set check
                clearing dates.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={addIncomeSource}
            >
              <Plus size={14} />
              Add Income Row
            </button>
          </div>

          {sheetIncomeAvailability.clearingSoon > 0 && (
            <div className="ws-availability-bar" role="status">
              <span>
                <strong>Available Now:</strong>{' '}
                {formatCurrency(sheetIncomeAvailability.availableNow, currency)}
              </span>
              <span>
                <strong>Clearing Soon:</strong>{' '}
                {formatCurrency(sheetIncomeAvailability.clearingSoon, currency)}
              </span>
            </div>
          )}

          <div className="table-wrap">
            <table className="ws-table">
              <thead>
                <tr>
                  <th>Source</th>
                  <th className="ws-num-col">Amount</th>
                  <th style={{ textAlign: 'right', width: 150 }}></th>
                </tr>
              </thead>
              <tbody>
                {sheet.incomeSources.length === 0 ? (
                  <tr>
                    <td colSpan={3} style={{ color: 'var(--text-muted)' }}>
                      No income rows yet ($0.00).
                    </td>
                  </tr>
                ) : (
                  sheet.incomeSources.map((src) => {
                    const linkedGrid = src.linkedGridId
                      ? sheet.earningsGrids.find(
                          (g) => g.id === src.linkedGridId
                        )
                      : undefined;
                    const resolvedAmount = resolveIncomeSourceAmount(
                      src,
                      sheet.earningsGrids
                    );
                    const timingOpen = Boolean(expandedTimingIds[src.id]);
                    const computedAvail =
                      src.availableDate ||
                      (src.receivedDate && src.clearingDays !== undefined
                        ? calculateAvailableDate(src.receivedDate, src.clearingDays)
                        : src.receivedDate);
                    const isAvailNow = isIncomeAvailable(
                      { receivedDate: src.receivedDate, availableDate: computedAvail },
                      todayISO
                    );

                    return (
                      <React.Fragment key={src.id}>
                        <tr>
                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                              <input
                                type="text"
                                className="ws-cell-input"
                                aria-label={`Income source ${src.name}`}
                                value={src.name}
                                onChange={(e) =>
                                  updateIncomeSource(src.id, {
                                    name: e.target.value,
                                  })
                                }
                              />
                              {(src.receivedDate || computedAvail) && (
                                <div>
                                  <span
                                    className={`badge ${
                                      isAvailNow ? 'badge-success' : 'badge-warning'
                                    }`}
                                  >
                                    {isAvailNow
                                      ? 'Available'
                                      : `Available ${formatDate(computedAvail || '')}`}
                                  </span>
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="ws-num-col">
                            {linkedGrid ? (
                              <div className="ws-linked-box">
                                <span className="badge badge-primary">
                                  <Link2 size={11} />
                                  {linkedGrid.name}
                                </span>
                                <strong className="tabular-nums">
                                  {formatCurrency(resolvedAmount, currency)}
                                </strong>
                              </div>
                            ) : (
                              <SheetNumberInput
                                value={src.amount}
                                ariaLabel={`${src.name} amount`}
                                onCommit={(val) =>
                                  updateIncomeSource(src.id, { amount: val })
                                }
                              />
                            )}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <div className="row-actions">
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                aria-label={`Paycheck timing for ${src.name}`}
                                aria-expanded={timingOpen}
                                onClick={() =>
                                  setExpandedTimingIds((prev) => ({
                                    ...prev,
                                    [src.id]: !prev[src.id],
                                  }))
                                }
                              >
                                <Clock size={13} />
                                Timing
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                aria-label={`Remove income ${src.name}`}
                                onClick={() => deleteIncomeSource(src.id)}
                              >
                                <Trash2 size={14} />
                                Remove
                              </button>
                            </div>
                          </td>
                        </tr>
                        {timingOpen && (
                          <tr className="ws-timing-subrow">
                            <td colSpan={3}>
                              <div className="ws-timing-grid">
                                <div className="form-field">
                                  <label
                                    className="form-label"
                                    htmlFor={`ws-dm-${src.id}`}
                                  >
                                    Deposit Type
                                  </label>
                                  <select
                                    id={`ws-dm-${src.id}`}
                                    className="select"
                                    value={src.depositMethod ?? 'direct_deposit'}
                                    onChange={(e) => {
                                      const method = e.target.value as DepositMethod;
                                      const days = getDefaultClearingDays(method);
                                      const recDate = src.receivedDate || todayISO;
                                      updateIncomeSource(src.id, {
                                        depositMethod: method,
                                        receivedDate: recDate,
                                        clearingDays: days,
                                        availableDate: calculateAvailableDate(
                                          recDate,
                                          days
                                        ),
                                      });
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
                                  <label
                                    className="form-label"
                                    htmlFor={`ws-rec-${src.id}`}
                                  >
                                    Check Received Date
                                  </label>
                                  <input
                                    id={`ws-rec-${src.id}`}
                                    type="date"
                                    className="input"
                                    value={src.receivedDate ?? ''}
                                    onChange={(e) => {
                                      const recDate = e.target.value;
                                      const days =
                                        src.clearingDays ??
                                        getDefaultClearingDays(src.depositMethod);
                                      updateIncomeSource(src.id, {
                                        receivedDate: recDate || undefined,
                                        clearingDays: days,
                                        availableDate: recDate
                                          ? calculateAvailableDate(recDate, days)
                                          : undefined,
                                      });
                                    }}
                                  />
                                </div>

                                <div className="form-field">
                                  <label
                                    className="form-label"
                                    htmlFor={`ws-days-${src.id}`}
                                  >
                                    Hold Days
                                  </label>
                                  <input
                                    id={`ws-days-${src.id}`}
                                    type="number"
                                    min="0"
                                    max="30"
                                    className="input"
                                    value={
                                      src.clearingDays ??
                                      getDefaultClearingDays(src.depositMethod)
                                    }
                                    onChange={(e) => {
                                      const days = Math.max(
                                        0,
                                        Number(e.target.value) || 0
                                      );
                                      const recDate = src.receivedDate || todayISO;
                                      updateIncomeSource(src.id, {
                                        receivedDate: recDate,
                                        clearingDays: days,
                                        availableDate: calculateAvailableDate(
                                          recDate,
                                          days
                                        ),
                                      });
                                    }}
                                  />
                                </div>

                                <div className="form-field">
                                  <label
                                    className="form-label"
                                    htmlFor={`ws-avail-${src.id}`}
                                  >
                                    Money Available Date
                                  </label>
                                  <input
                                    id={`ws-avail-${src.id}`}
                                    type="date"
                                    className="input"
                                    value={computedAvail ?? ''}
                                    onChange={(e) =>
                                      updateIncomeSource(src.id, {
                                        availableDate:
                                          e.target.value || undefined,
                                      })
                                    }
                                  />
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total Income</td>
                  <td className="ws-num-col">
                    {formatCurrency(summary.totalIncome, currency)}
                  </td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Overview Card */}
        <div className="card">
          <div className="ws-card-header">
            <div>
              <h3 className="ws-card-title">
                {showPlanned
                  ? 'Monthly Overview (Today vs. Planned)'
                  : 'Monthly Overview'}
              </h3>
              <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {showPlanned
                  ? 'Today shows what you spend now. Planned lets you test changes before making them.'
                  : 'Live totals from your Income Sources, Debts, and Expenses. Click Show Planned above anytime to model changes.'}
              </p>
            </div>
          </div>

          <div className="table-wrap">
            <table className="ws-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="ws-num-col">Today</th>
                  {showPlanned && <th className="ws-num-col">Planned</th>}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Total Income</td>
                  <td className="ws-num-col">
                    {formatCurrency(summary.totalIncome, currency)}
                  </td>
                  {showPlanned && (
                    <td className="ws-num-col">
                      {formatCurrency(summary.totalIncome, currency)}
                    </td>
                  )}
                </tr>
                <tr>
                  <td>Debts (Total)</td>
                  <td className="ws-num-col">
                    {formatCurrency(summary.totalDebtsCurrent, currency)}
                  </td>
                  {showPlanned && (
                    <td className="ws-num-col">
                      {formatCurrency(summary.totalDebtsFuture, currency)}
                    </td>
                  )}
                </tr>
                <tr>
                  <td>Expenses (Total)</td>
                  <td className="ws-num-col">
                    {formatCurrency(summary.totalExpensesCurrent, currency)}
                  </td>
                  {showPlanned && (
                    <td className="ws-num-col">
                      {formatCurrency(summary.totalExpensesFuture, currency)}
                    </td>
                  )}
                </tr>
              </tbody>
              <tfoot>
                <tr className="ws-diff-row">
                  <td>Money Left Over</td>
                  <td
                    className={`ws-num-col ${
                      summary.differenceCurrent >= 0
                        ? 'ws-diff-positive'
                        : 'ws-diff-negative'
                    }`}
                  >
                    {formatCurrency(summary.differenceCurrent, currency)}
                  </td>
                  {showPlanned && (
                    <td
                      className={`ws-num-col ${
                        summary.differenceFuture >= 0
                          ? 'ws-diff-positive'
                          : 'ws-diff-negative'
                      }`}
                    >
                      {formatCurrency(summary.differenceFuture, currency)}
                    </td>
                  )}
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>

      {/* Main Expenses Breakdown Table */}
      <div className="card">
        <div className="ws-card-header">
          <div>
            <h3 className="ws-card-title">Expenses</h3>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Click "+ Break Down" on any row to split it into smaller items
              that add up automatically.
            </span>
          </div>
          <div className="row-actions">
            {expenseParentIds.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleToggleAllExpenses}
              >
                {allExpensesCollapsed ? 'Expand All' : 'Collapse All'}
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => addTopLevelRow('expenses')}
            >
              <Plus size={14} />
              Add Expense Row
            </button>
          </div>
        </div>

        <div className="table-wrap">
          <table className="ws-table">
            <thead>
              <tr>
                <th>Category</th>
                <th className="ws-num-col">Today</th>
                {showPlanned && <th className="ws-num-col">Planned</th>}
                <th className="ws-actions-col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {sheet.expenses.length === 0 ? (
                <tr>
                  <td
                    colSpan={showPlanned ? 4 : 3}
                    style={{ color: 'var(--text-muted)' }}
                  >
                    No expense rows yet. Click "Add Expense Row" or "Load Starter
                    Categories ($0)".
                  </td>
                </tr>
              ) : (
                renderLineItemRows('expenses', sheet.expenses)
              )}
            </tbody>
            <tfoot>
              <tr>
                <td>Total Expenses</td>
                <td className="ws-num-col">
                  {formatCurrency(summary.totalExpensesCurrent, currency)}
                </td>
                {showPlanned && (
                  <td className="ws-num-col">
                    {formatCurrency(summary.totalExpensesFuture, currency)}
                  </td>
                )}
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Debts Breakdown Table */}
      <div className="card">
        <div className="ws-card-header">
          <div>
            <h3 className="ws-card-title">Monthly Debt Payments</h3>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              These monthly payments sync automatically with Goals &amp; Debts
              and feed into your Monthly Overview above.
            </span>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => addTopLevelRow('debts')}
          >
            <Plus size={14} />
            Add Debt Row
          </button>
        </div>

        <div className="table-wrap">
          <table className="ws-table">
            <thead>
              <tr>
                <th>Debt</th>
                <th className="ws-num-col">Today</th>
                {showPlanned && <th className="ws-num-col">Planned</th>}
                <th className="ws-actions-col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {sheet.debts.length === 0 ? (
                <tr>
                  <td
                    colSpan={showPlanned ? 4 : 3}
                    style={{ color: 'var(--text-muted)' }}
                  >
                    No debt rows yet ($0.00).
                  </td>
                </tr>
              ) : (
                renderLineItemRows('debts', sheet.debts)
              )}
            </tbody>
            <tfoot>
              <tr>
                <td>Total Debts</td>
                <td className="ws-num-col">
                  {formatCurrency(summary.totalDebtsCurrent, currency)}
                </td>
                {showPlanned && (
                  <td className="ws-num-col">
                    {formatCurrency(summary.totalDebtsFuture, currency)}
                  </td>
                )}
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Daily Pay Trackers */}
      <div className="card">
        <div className="ws-card-header">
          <div>
            <h3
              className="ws-card-title"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}
            >
              <CalendarDays size={18} />
              Daily Pay Tracker
            </h3>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Enter what you earn each day (Mon–Sun) across 4 weeks and link it
              to an Income row so your monthly total updates automatically.
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={addEarningsGrid}
          >
            <Plus size={14} />
            Add Daily Pay Tracker
          </button>
        </div>

        {sheet.earningsGrids.length === 0 ? (
          <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
            No daily pay trackers added yet. Great if your pay varies day by day.
          </p>
        ) : (
          <div className="ws-grids-stack">
            {sheet.earningsGrids.map((grid) => {
              const totals = computeEarningsGridTotals(grid);
              const linkedIncome = sheet.incomeSources.find(
                (src) => src.linkedGridId === grid.id
              );

              return (
                <div key={grid.id} className="feature-form-card">
                  <div className="ws-grid-header">
                    <input
                      type="text"
                      className="input"
                      style={{ maxWidth: 260, fontWeight: 600 }}
                      aria-label={`Tracker name ${grid.name}`}
                      value={grid.name}
                      onChange={(e) =>
                        updateGrid(grid.id, (g) => ({
                          ...g,
                          name: e.target.value,
                        }))
                      }
                    />

                    <div className="ws-grid-controls">
                      <select
                        className="select"
                        style={{ width: 'auto', minWidth: 195 }}
                        aria-label={`Link ${grid.name} to income row`}
                        value={linkedIncome?.id ?? ''}
                        onChange={(e) =>
                          linkGridToIncomeRow(grid.id, e.target.value)
                        }
                      >
                        <option value="">Not linked to Income row</option>
                        {sheet.incomeSources.map((src) => (
                          <option key={src.id} value={src.id}>
                            Link → {src.name}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        aria-label={`Remove ${grid.name}`}
                        onClick={() => deleteGrid(grid.id)}
                      >
                        <Trash2 size={14} />
                        Remove
                      </button>
                    </div>
                  </div>

                  <div className="table-wrap">
                    <table className="ws-table ws-grid-table">
                      <thead>
                        <tr>
                          <th className="ws-grid-day-col">Day</th>
                          <th className="ws-num-col">Week 1</th>
                          <th className="ws-num-col">Week 2</th>
                          <th className="ws-num-col">Week 3</th>
                          <th className="ws-num-col">Week 4</th>
                        </tr>
                      </thead>
                      <tbody>
                        {WEEKDAY_KEYS.map((dayKey: WeekdayKey) => (
                          <tr key={dayKey}>
                            <td className="ws-grid-day-col">
                              {WEEKDAY_LABELS[dayKey]}
                            </td>
                            {[0, 1, 2, 3].map((w) => (
                              <td key={w} className="ws-num-col">
                                <SheetNumberInput
                                  value={grid.days[dayKey]?.[w] ?? 0}
                                  ariaLabel={`${grid.name} ${WEEKDAY_LABELS[dayKey]} Week ${w + 1}`}
                                  onCommit={(val) =>
                                    updateGrid(grid.id, (g) => {
                                      const nextArr = [
                                        ...(g.days[dayKey] ?? [0, 0, 0, 0]),
                                      ];
                                      nextArr[w] = val;
                                      return {
                                        ...g,
                                        days: {
                                          ...g.days,
                                          [dayKey]: nextArr,
                                        },
                                      };
                                    })
                                  }
                                />
                              </td>
                            ))}
                          </tr>
                        ))}

                        <tr className="ws-grid-adj-row">
                          <td className="ws-grid-day-col">Adjustments</td>
                          {[0, 1, 2, 3].map((w) => (
                            <td key={w} className="ws-num-col">
                              <SheetNumberInput
                                value={grid.adjustment[w] ?? 0}
                                ariaLabel={`${grid.name} Adjustments Week ${w + 1}`}
                                onCommit={(val) =>
                                  updateGrid(grid.id, (g) => {
                                    const nextAdj = [...g.adjustment];
                                    nextAdj[w] = val;
                                    return { ...g, adjustment: nextAdj };
                                  })
                                }
                              />
                            </td>
                          ))}
                        </tr>
                      </tbody>
                      <tfoot>
                        <tr>
                          <td>Week Totals</td>
                          {totals.weekTotals.map((wt, idx) => (
                            <td key={idx} className="ws-num-col">
                              {formatCurrency(wt, currency)}
                            </td>
                          ))}
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  <div className="ws-period-strip">
                    <div className="ws-period-pill">
                      <span>Period 1 (W1–W2):</span>
                      <strong>
                        {formatCurrency(totals.period1Total, currency)}
                      </strong>
                    </div>
                    <div className="ws-period-pill">
                      <span>Period 2 (W3–W4):</span>
                      <strong>
                        {formatCurrency(totals.period2Total, currency)}
                      </strong>
                    </div>
                    <div className="ws-period-pill">
                      <span>Adjustments:</span>
                      <strong>
                        {formatCurrency(totals.adjustmentTotal, currency)}
                      </strong>
                    </div>
                    <div className="ws-period-pill is-grand">
                      <span>Grand Total:</span>
                      <strong>
                        {formatCurrency(totals.grandTotal, currency)}
                      </strong>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
