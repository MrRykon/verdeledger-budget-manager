import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Edit2,
  Plus,
  Search,
  SlidersHorizontal,
  Split,
  Tag,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { useFinance } from '../store/FinanceContext';
import type {
  DepositMethod,
  NewTransactionInput,
  RuleMatchField,
  Transaction,
  TransactionSortOption,
  TransactionSplit,
  TransactionType,
} from '../types/finance';
import {
  DEPOSIT_METHOD_OPTIONS,
  PAYMENT_METHODS,
  calculateAvailableDate,
  filterAndSortTransactions,
  getCategoryColor,
  getDefaultClearingDays,
  getExpenseCategories,
  getIncomeCategories,
  isIncomeAvailable,
} from '../utils/finance';
import { downloadCSV, exportTransactionsToCSV, parseTransactionsFromCSV } from '../utils/csv';
import {
  formatCurrency,
  formatDate,
  formatMonthLabel,
  getTodayISO,
} from '../utils/format';
import { getBudgetSheetOptions } from '../utils/worksheet';

interface SplitRowDraft {
  id: string;
  category: string;
  amount: string;
  notes: string;
}

interface TransactionFormState {
  type: TransactionType;
  amount: string;
  category: string;
  description: string;
  date: string;
  paymentMethod: string;
  accountId: string;
  sheetItemId: string;
  depositMethod: DepositMethod;
  receivedDate: string;
  clearingDays: string;
  availableDate: string;
  tagsText: string;
  notes: string;
  isSplit: boolean;
  splits: SplitRowDraft[];
}

function makeInitialForm(
  tx: Transaction | null | undefined,
  expenseCategories: string[]
): TransactionFormState {
  const today = getTodayISO();
  if (tx) {
    const hasSplits = Boolean(tx.splits && tx.splits.length > 0);
    const dm = tx.depositMethod ?? 'direct_deposit';
    const recDate = tx.receivedDate || tx.date;
    const days = tx.clearingDays ?? getDefaultClearingDays(dm);
    return {
      type: tx.type,
      amount: String(tx.amount),
      category: tx.category,
      description: tx.description,
      date: tx.date,
      paymentMethod: tx.paymentMethod,
      accountId: tx.accountId ?? '',
      sheetItemId: tx.sheetItemId ? tx.sheetItemId.replace(/^sheet-/, '') : '',
      depositMethod: dm,
      receivedDate: recDate,
      clearingDays: String(days),
      availableDate:
        tx.availableDate || calculateAvailableDate(recDate, days),
      tagsText: (tx.tags ?? []).join(', '),
      notes: tx.notes ?? '',
      isSplit: hasSplits,
      splits: hasSplits
        ? (tx.splits ?? []).map((s) => ({
            id: s.id,
            category: s.category,
            amount: String(s.amount),
            notes: s.notes ?? '',
          }))
        : [],
    };
  }
  return {
    type: 'expense',
    amount: '',
    category: expenseCategories[1] ?? expenseCategories[0] ?? 'Other',
    description: '',
    date: today,
    paymentMethod: PAYMENT_METHODS[0],
    accountId: '',
    sheetItemId: '',
    depositMethod: 'direct_deposit',
    receivedDate: today,
    clearingDays: '0',
    availableDate: today,
    tagsText: '',
    notes: '',
    isSplit: false,
    splits: [],
  };
}

export const TransactionsView: React.FC = () => {
  const {
    transactions,
    accounts,
    rules,
    worksheets,
    selectedMonth,
    customExpenseCategories,
    customIncomeCategories,
    currency,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    importTransactions,
    addRule,
    updateRule,
    deleteRule,
    applyRulesToExistingTransactions,
  } = useFinance();

  const expenseCategories = useMemo(
    () => getExpenseCategories(customExpenseCategories),
    [customExpenseCategories]
  );
  const incomeCategories = useMemo(
    () => getIncomeCategories(customIncomeCategories),
    [customIncomeCategories]
  );
  const allCategories = useMemo(
    () => Array.from(new Set([...expenseCategories, ...incomeCategories])),
    [expenseCategories, incomeCategories]
  );

  const accountNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const acc of accounts) {
      map.set(acc.id, acc.mask ? `${acc.name} (••${acc.mask})` : acc.name);
    }
    return map;
  }, [accounts]);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all');
  const [sourceFilter, setSourceFilter] = useState<
    'all' | 'outside' | 'sheet' | 'plaid'
  >('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [tagFilter, setTagFilter] = useState('all');
  const [monthFilter, setMonthFilter] = useState('all');
  const [sortBy, setSortBy] = useState<TransactionSortOption>('date-desc');

  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [showRulesPanel, setShowRulesPanel] = useState(false);
  const [ruleMatchText, setRuleMatchText] = useState('');
  const [ruleMatchField, setRuleMatchField] = useState<RuleMatchField>('any');
  const [ruleType, setRuleType] = useState<'any' | TransactionType>('expense');
  const [ruleCategory, setRuleCategory] = useState<string>(
    expenseCategories[1] ?? 'Groceries'
  );
  const [ruleTagsText, setRuleTagsText] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [showModalExtras, setShowModalExtras] = useState(false);
  const [showSheetLinker, setShowSheetLinker] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [form, setForm] = useState<TransactionFormState>(() =>
    makeInitialForm(null, expenseCategories)
  );
  const [formError, setFormError] = useState('');
  const [feedback, setFeedback] = useState<{
    kind: 'notice' | 'error';
    text: string;
  } | null>(null);
  const [pendingUndoTx, setPendingUndoTx] = useState<Transaction | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  const handleDeleteWithUndo = (tx: Transaction) => {
    deleteTransaction(tx.id);
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
    }
    setPendingUndoTx(tx);
    setFeedback({
      kind: 'notice',
      text: `Removed "${tx.description}".`,
    });
    undoTimerRef.current = window.setTimeout(() => {
      undoTimerRef.current = null;
      setPendingUndoTx(null);
    }, 5000);
  };

  const handleUndoDelete = () => {
    if (!pendingUndoTx) return;
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    const { id: _id, createdAt: _createdAt, ...input } = pendingUndoTx;
    addTransaction(input);
    setFeedback({
      kind: 'notice',
      text: `Restored "${pendingUndoTx.description}".`,
    });
    setPendingUndoTx(null);
  };

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    for (const tx of transactions) {
      if (tx.date.length >= 7) {
        set.add(tx.date.slice(0, 7));
      }
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [transactions]);

  const availableCategories = useMemo(() => {
    const set = new Set<string>(allCategories);
    for (const tx of transactions) {
      if (tx.category) set.add(tx.category);
      for (const sp of tx.splits ?? []) {
        if (sp.category) set.add(sp.category);
      }
    }
    return Array.from(set);
  }, [allCategories, transactions]);

  const availableTags = useMemo(() => {
    const set = new Set<string>();
    for (const tx of transactions) {
      for (const t of tx.tags ?? []) {
        if (t.trim()) set.add(t.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [transactions]);

  const filteredTransactions = useMemo(() => {
    const base = filterAndSortTransactions(transactions, {
      search,
      type: typeFilter,
      category: categoryFilter,
      tag: tagFilter,
      monthKey: monthFilter,
      sortBy,
    });
    if (sourceFilter === 'all') return base;
    if (sourceFilter === 'outside') {
      return base.filter((tx) => !tx.sheetItemId && tx.source !== 'plaid');
    }
    if (sourceFilter === 'sheet') {
      return base.filter((tx) => Boolean(tx.sheetItemId));
    }
    return base.filter((tx) => tx.source === 'plaid');
  }, [
    transactions,
    search,
    typeFilter,
    sourceFilter,
    categoryFilter,
    tagFilter,
    monthFilter,
    sortBy,
  ]);

  const summary = useMemo(() => {
    let income = 0;
    let expenses = 0;
    for (const tx of filteredTransactions) {
      if (tx.type === 'income') income += tx.amount;
      else expenses += tx.amount;
    }
    return {
      income,
      expenses,
      net: income - expenses,
      count: filteredTransactions.length,
    };
  }, [filteredTransactions]);

  const hasActiveFilters =
    search.trim() !== '' ||
    typeFilter !== 'all' ||
    sourceFilter !== 'all' ||
    categoryFilter !== 'all' ||
    tagFilter !== 'all' ||
    monthFilter !== 'all';

  const openAddModal = () => {
    setEditingTx(null);
    setForm(makeInitialForm(null, expenseCategories));
    setShowModalExtras(false);
    setShowSheetLinker(false);
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (tx: Transaction) => {
    setEditingTx(tx);
    setForm(makeInitialForm(tx, expenseCategories));
    setShowSheetLinker(Boolean(tx.sheetItemId));
    setShowModalExtras(
      Boolean(
        tx.notes ||
          tx.accountId ||
          (tx.tags && tx.tags.length > 0) ||
          (tx.splits && tx.splits.length > 0)
      )
    );
    setFormError('');
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setEditingTx(null);
    setFormError('');
  };

  const handleTypeChange = (nextType: TransactionType) => {
    const validCategories =
      nextType === 'income' ? incomeCategories : expenseCategories;
    const nextCategory = validCategories.includes(form.category)
      ? form.category
      : validCategories[0] ?? 'Other';
    setForm((prev) => ({
      ...prev,
      type: nextType,
      category: nextCategory,
      sheetItemId: '',
    }));
  };

  const activeSheet = worksheets[selectedMonth];
  const sheetOptionsForType = useMemo(
    () => getBudgetSheetOptions(activeSheet, form.type),
    [activeSheet, form.type]
  );

  const handleSelectBudgetSheetOption = (selectedId: string) => {
    if (!selectedId) {
      setForm((prev) => ({ ...prev, sheetItemId: '' }));
      return;
    }
    const opt = sheetOptionsForType.find((o) => o.sheetItemId === selectedId);
    if (!opt) {
      setForm((prev) => ({ ...prev, sheetItemId: selectedId }));
      return;
    }
    setForm((prev) => {
      const nextDate = opt.receivedDate || prev.date;
      const nextDm = opt.depositMethod ?? prev.depositMethod;
      const nextClearing =
        opt.clearingDays !== undefined
          ? String(opt.clearingDays)
          : prev.clearingDays;
      const nextAvail =
        opt.availableDate ||
        (opt.type === 'income' && opt.receivedDate && opt.clearingDays !== undefined
          ? calculateAvailableDate(opt.receivedDate, opt.clearingDays)
          : prev.availableDate);
      return {
        ...prev,
        sheetItemId: opt.sheetItemId,
        description: opt.name,
        category: opt.category || prev.category,
        amount: opt.amount > 0 ? String(opt.amount) : prev.amount,
        date: nextDate,
        depositMethod: nextDm,
        receivedDate: opt.receivedDate || nextDate,
        clearingDays: nextClearing,
        availableDate: nextAvail,
      };
    });
  };

  const toggleSplitMode = (enabled: boolean) => {
    if (!enabled) {
      setForm((prev) => ({ ...prev, isSplit: false, splits: [] }));
      return;
    }
    const total = Number(form.amount) || 0;
    const half = total > 0 ? (total / 2).toFixed(2) : '';
    const altCat =
      expenseCategories.find((c) => c !== form.category) ?? form.category;
    setForm((prev) => ({
      ...prev,
      isSplit: true,
      splits:
        prev.splits.length > 0
          ? prev.splits
          : [
              {
                id: `sp-${Date.now()}-1`,
                category: prev.category,
                amount: half,
                notes: '',
              },
              {
                id: `sp-${Date.now()}-2`,
                category: altCat,
                amount: total > 0 ? (total - Number(half)).toFixed(2) : '',
                notes: '',
              },
            ],
    }));
  };

  const addSplitRow = () => {
    const choices = form.type === 'income' ? incomeCategories : expenseCategories;
    setForm((prev) => ({
      ...prev,
      splits: [
        ...prev.splits,
        {
          id: `sp-${Date.now()}-${prev.splits.length + 1}`,
          category: choices[0] ?? 'Other',
          amount: '',
          notes: '',
        },
      ],
    }));
  };

  const updateSplitRow = (
    id: string,
    field: keyof Omit<SplitRowDraft, 'id'>,
    value: string
  ) => {
    setForm((prev) => ({
      ...prev,
      splits: prev.splits.map((row) =>
        row.id === id ? { ...row, [field]: value } : row
      ),
    }));
  };

  const removeSplitRow = (id: string) => {
    setForm((prev) => ({
      ...prev,
      splits: prev.splits.filter((row) => row.id !== id),
    }));
  };

  const splitTotal = useMemo(
    () => form.splits.reduce((s, row) => s + (Number(row.amount) || 0), 0),
    [form.splits]
  );

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = Number(form.amount);
    if (!form.description.trim()) {
      setFormError('Please write a short description (like "Groceries" or "Paycheck").');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError('Please enter an amount greater than 0.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) {
      setFormError('Please pick a valid date.');
      return;
    }

    let parsedSplits: TransactionSplit[] | undefined;
    if (form.isSplit) {
      if (form.splits.length < 2) {
        setFormError('Please include at least 2 categories when splitting an entry.');
        return;
      }
      const cleanSplits: TransactionSplit[] = [];
      let sum = 0;
      for (const row of form.splits) {
        const amt = Number(row.amount);
        if (!Number.isFinite(amt) || amt <= 0) {
          setFormError('Each split line needs an amount greater than 0.');
          return;
        }
        sum += amt;
        cleanSplits.push({
          id: row.id,
          category: row.category || form.category,
          amount: Number(amt.toFixed(2)),
          notes: row.notes.trim() || undefined,
        });
      }
      if (Math.abs(sum - parsedAmount) > 0.01) {
        setFormError(
          `Split amounts (${sum.toFixed(2)}) must add up to the total (${parsedAmount.toFixed(2)}).`
        );
        return;
      }
      parsedSplits = cleanSplits;
    }

    const parsedTags = form.tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const clearingDays = Math.max(0, Number(form.clearingDays) || 0);
    const recDate = form.receivedDate || form.date;

    const payload: NewTransactionInput = {
      type: form.type,
      amount: parsedAmount,
      category: parsedSplits
        ? parsedSplits[0].category
        : form.category.trim() || 'Other',
      description: form.description.trim(),
      date: form.date,
      paymentMethod: form.paymentMethod.trim() || 'Checking',
      accountId: form.accountId || undefined,
      sheetItemId: form.sheetItemId || undefined,
      depositMethod: form.type === 'income' ? form.depositMethod : undefined,
      receivedDate: form.type === 'income' ? recDate : undefined,
      clearingDays: form.type === 'income' ? clearingDays : undefined,
      availableDate:
        form.type === 'income'
          ? form.availableDate || calculateAvailableDate(recDate, clearingDays)
          : undefined,
      tags: parsedTags.length > 0 ? Array.from(new Set(parsedTags)) : undefined,
      splits: parsedSplits,
      notes: form.notes.trim() || undefined,
    };

    if (editingTx) {
      updateTransaction(editingTx.id, payload);
      setFeedback({ kind: 'notice', text: `Saved changes to "${payload.description}".` });
    } else {
      addTransaction(payload);
      setFeedback({ kind: 'notice', text: `Added "${payload.description}".` });
    }
    closeModal();
  };

  const handleAddRule = (e: React.FormEvent) => {
    e.preventDefault();
    const needle = ruleMatchText.trim();
    if (!needle) return;
    const tags = ruleTagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    addRule({
      matchText: needle,
      matchField: ruleMatchField,
      category: ruleCategory,
      type: ruleType === 'any' ? undefined : ruleType,
      tags: tags.length > 0 ? tags : undefined,
      enabled: true,
    });
    setRuleMatchText('');
    setRuleTagsText('');
    setFeedback({
      kind: 'notice',
      text: `Added rule: entries matching "${needle}" go to ${ruleCategory}.`,
    });
  };

  const handleApplyRules = () => {
    const count = applyRulesToExistingTransactions();
    setFeedback({
      kind: 'notice',
      text:
        count > 0
          ? `Updated ${count} existing entry(ies) using your rules.`
          : 'All existing entries already match your rules.',
    });
  };

  const handleExportCSV = () => {
    const csv = exportTransactionsToCSV(filteredTransactions);
    downloadCSV(`money-log-${getTodayISO()}.csv`, csv);
    setFeedback({
      kind: 'notice',
      text: `Downloaded ${filteredTransactions.length} entries as a spreadsheet file.`,
    });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const { transactions: parsed, errors } = parseTransactionsFromCSV(text);
      if (parsed.length === 0) {
        setFeedback({
          kind: 'error',
          text: errors[0] || 'No valid entries found in that file.',
        });
        return;
      }
      const count = importTransactions(parsed);
      const warnSuffix =
        errors.length > 0 ? ` (${errors.length} row(s) skipped)` : '';
      setFeedback({
        kind: 'notice',
        text: `Imported ${count} entry(ies)${warnSuffix}.`,
      });
    } catch {
      setFeedback({
        kind: 'error',
        text: 'Could not read the selected file.',
      });
    }
  };

  const categoryChoices =
    form.type === 'income' ? incomeCategories : expenseCategories;

  const ruleCategoryChoices =
    ruleType === 'income'
      ? incomeCategories
      : ruleType === 'expense'
      ? expenseCategories
      : allCategories;

  return (
    <div className="feature-page">
      <div className="feature-header">
        <div className="feature-title-group">
          <h2 className="feature-title">All Entries</h2>
          <p className="feature-subtitle">
            Log everyday spending &amp; extra income outside your Budget Sheet
            (coffee, groceries, side cash) and review your full history.
          </p>
        </div>

        <div className="feature-actions">
          <button
            type="button"
            className="btn btn-secondary"
            aria-expanded={showMoreOptions}
            onClick={() => setShowMoreOptions((v) => !v)}
          >
            <SlidersHorizontal size={16} />
            More Options
            {showMoreOptions ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
          <button type="button" className="btn btn-primary" onClick={openAddModal}>
            <Plus size={16} />
            Add Entry
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={feedback.kind === 'error' ? 'form-error' : 'form-notice'}
          role="status"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <span>{feedback.text}</span>
          {pendingUndoTx && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleUndoDelete}
            >
              Undo
            </button>
          )}
        </div>
      )}

      {showMoreOptions && (
        <div className="card feature-form-card">
          <div className="section-heading" style={{ marginBottom: 0 }}>
            <span>Extra Tools & Filters</span>
            <div className="row-actions">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                aria-label="Import CSV file"
                onChange={handleImportFile}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={14} />
                Import CSV
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleExportCSV}
                disabled={filteredTransactions.length === 0}
              >
                <Download size={14} />
                Export CSV
              </button>
              <button
                type="button"
                className={`btn btn-sm ${
                  showRulesPanel ? 'btn-primary' : 'btn-secondary'
                }`}
                onClick={() => setShowRulesPanel((v) => !v)}
              >
                <Wand2 size={14} />
                Auto-Rules ({rules.length})
              </button>
            </div>
          </div>

          <div className="filter-bar">
            <select
              className="select"
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="all">All Categories</option>
              {availableCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              className="select"
              aria-label="Filter by tag"
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
            >
              <option value="all">All Tags</option>
              {availableTags.map((t) => (
                <option key={t} value={t}>
                  #{t}
                </option>
              ))}
            </select>

            <select
              className="select"
              aria-label="Filter by month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
            >
              <option value="all">All Months</option>
              {availableMonths.map((mk) => (
                <option key={mk} value={mk}>
                  {formatMonthLabel(mk)}
                </option>
              ))}
            </select>

            <select
              className="select"
              aria-label="Sort entries"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as TransactionSortOption)}
            >
              <option value="date-desc">Newest First</option>
              <option value="date-asc">Oldest First</option>
              <option value="amount-desc">Largest Amount</option>
              <option value="amount-asc">Smallest Amount</option>
            </select>
          </div>
        </div>
      )}

      {showMoreOptions && showRulesPanel && (
        <div className="card feature-form-card">
          <div className="section-heading" style={{ marginBottom: 0 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <Wand2 size={18} />
              Auto-Categorization Rules
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={rules.length === 0 || transactions.length === 0}
              onClick={handleApplyRules}
            >
              Apply Rules Now
            </button>
          </div>
          <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
            Automatically pick a category when an imported entry matches a word
            like "Grocery" or "Coffee".
          </p>

          <form className="feature-form-grid" onSubmit={handleAddRule}>
            <div className="form-field">
              <label className="form-label" htmlFor="rule-match-text">
                If Text Contains
              </label>
              <input
                id="rule-match-text"
                type="text"
                className="input"
                placeholder="e.g., Supermarket, Coffee"
                value={ruleMatchText}
                onChange={(e) => setRuleMatchText(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="rule-match-field">
                Look In
              </label>
              <select
                id="rule-match-field"
                className="select"
                value={ruleMatchField}
                onChange={(e) =>
                  setRuleMatchField(e.target.value as RuleMatchField)
                }
              >
                <option value="any">Description or Merchant</option>
                <option value="description">Description only</option>
                <option value="merchant">Merchant only</option>
              </select>
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="rule-type">
                Entry Type
              </label>
              <select
                id="rule-type"
                className="select"
                value={ruleType}
                onChange={(e) =>
                  setRuleType(e.target.value as 'any' | TransactionType)
                }
              >
                <option value="expense">Money Out</option>
                <option value="income">Money In</option>
                <option value="any">Either</option>
              </select>
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="rule-category">
                Put In Category
              </label>
              <select
                id="rule-category"
                className="select"
                value={ruleCategory}
                onChange={(e) => setRuleCategory(e.target.value)}
              >
                {ruleCategoryChoices.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="rule-tags">
                Add Tags (optional)
              </label>
              <input
                id="rule-tags"
                type="text"
                className="input"
                placeholder="e.g., weekly, work"
                value={ruleTagsText}
                onChange={(e) => setRuleTagsText(e.target.value)}
              />
            </div>

            <div className="form-field" style={{ justifyContent: 'flex-end' }}>
              <button type="submit" className="btn btn-primary">
                <Plus size={16} />
                Add Rule
              </button>
            </div>
          </form>

          {rules.length > 0 && (
            <div className="rules-list">
              {rules.map((rule) => (
                <div key={rule.id} className="rule-row">
                  <div className="rule-row-info">
                    <span className="badge badge-neutral">{rule.matchField}</span>
                    <strong>"{rule.matchText}"</strong>
                    <span>→</span>
                    <span className="category-pill">
                      <span
                        className="category-dot"
                        style={{ backgroundColor: getCategoryColor(rule.category) }}
                      />
                      {rule.category}
                    </span>
                    {rule.tags &&
                      rule.tags.map((t) => (
                        <span key={t} className="tag-pill">
                          #{t}
                        </span>
                      ))}
                  </div>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() =>
                        updateRule(rule.id, { enabled: !rule.enabled })
                      }
                    >
                      {rule.enabled ? 'Enabled' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-label={`Delete rule ${rule.matchText}`}
                      onClick={() => deleteRule(rule.id)}
                    >
                      <Trash2 size={14} />
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="feature-kpi-grid">
        <div className="feature-kpi-card">
          <span className="feature-kpi-label">Money In</span>
          <span className="feature-kpi-value is-positive">
            {formatCurrency(summary.income, currency)}
          </span>
          <span className="feature-kpi-meta">{summary.count} entry(ies) shown</span>
        </div>
        <div className="feature-kpi-card">
          <span className="feature-kpi-label">Money Out</span>
          <span className="feature-kpi-value is-negative">
            {formatCurrency(summary.expenses, currency)}
          </span>
          <span className="feature-kpi-meta">Total spent in this list</span>
        </div>
        <div className="feature-kpi-card">
          <span className="feature-kpi-label">Left Over</span>
          <span
            className={`feature-kpi-value ${
              summary.net >= 0 ? 'is-positive' : 'is-negative'
            }`}
          >
            {formatCurrency(summary.net, currency)}
          </span>
          <span className="feature-kpi-meta">Money in minus money out</span>
        </div>
      </div>

      {/* Simple Search & Quick Filter Pills */}
      <div className="card">
        <div className="simple-filter-row">
          <div className="search-input-wrap" style={{ flex: 1, minWidth: 220 }}>
            <Search size={16} className="search-input-icon" />
            <input
              type="search"
              className="input"
              aria-label="Search entries"
              placeholder="Search by description or category..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="row-actions" role="group" aria-label="Filter by money direction">
            <button
              type="button"
              className={`btn btn-sm ${
                typeFilter === 'all' ? 'btn-primary' : 'btn-secondary'
              }`}
              onClick={() => setTypeFilter('all')}
            >
              All
            </button>
            <button
              type="button"
              className={`btn btn-sm ${
                typeFilter === 'expense' ? 'btn-primary' : 'btn-secondary'
              }`}
              onClick={() => setTypeFilter('expense')}
            >
              Money Out
            </button>
            <button
              type="button"
              className={`btn btn-sm ${
                typeFilter === 'income' ? 'btn-primary' : 'btn-secondary'
              }`}
              onClick={() => setTypeFilter('income')}
            >
              Money In
            </button>
            {hasActiveFilters && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setSearch('');
                  setTypeFilter('all');
                  setSourceFilter('all');
                  setCategoryFilter('all');
                  setTagFilter('all');
                  setMonthFilter('all');
                }}
              >
                Show All
              </button>
            )}
          </div>
        </div>

        <div
          className="row-actions"
          role="group"
          aria-label="Filter by source"
          style={{ marginTop: 10 }}
        >
          {(
            [
              ['all', 'All Sources'],
              ['outside', 'Outside Budget Sheet'],
              ['sheet', 'From Budget Sheet'],
              ['plaid', 'Bank Synced'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              className={`btn btn-sm ${
                sourceFilter === val ? 'btn-primary' : 'btn-secondary'
              }`}
              onClick={() => setSourceFilter(val)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="card">
        {filteredTransactions.length === 0 ? (
          <div className="empty-state">
            <h3>No entries yet</h3>
            <p>
              {transactions.length === 0
                ? 'Click "+ Add Entry" above to record your first income or expense.'
                : 'No entries match your search. Click "Show All" to see everything.'}
            </p>
            <button type="button" className="btn btn-primary" onClick={openAddModal}>
              <Plus size={16} />
              Add Entry
            </button>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="tx-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>What It Was For</th>
                  <th>Category</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredTransactions.map((tx) => {
                  const accountLabel = tx.accountId
                    ? accountNameById.get(tx.accountId)
                    : undefined;
                  const hasSplits = Boolean(tx.splits && tx.splits.length > 0);
                  const isClearingIncome =
                    tx.type === 'income' && !isIncomeAvailable(tx);
                  return (
                    <tr key={tx.id}>
                      <td style={{ whiteSpace: 'nowrap' }}>{formatDate(tx.date)}</td>
                      <td>
                        <div className="tx-desc-cell">
                          <span className="tx-desc-title">{tx.description}</span>
                          {(tx.notes ||
                            accountLabel ||
                            tx.source === 'plaid' ||
                            tx.source === 'sheet' ||
                            tx.pending ||
                            isClearingIncome ||
                            (tx.tags && tx.tags.length > 0)) && (
                            <div className="tx-meta-badges">
                              {isClearingIncome && tx.availableDate && (
                                <span className="badge badge-warning">
                                  Clears {formatDate(tx.availableDate)}
                                </span>
                              )}
                              {tx.source === 'plaid' && (
                                <span className="badge badge-primary">
                                  Bank Synced
                                </span>
                              )}
                              {tx.source === 'sheet' && (
                                <span className="badge badge-primary">
                                  Budget Sheet
                                </span>
                              )}
                              {tx.pending && (
                                <span className="badge badge-warning">
                                  Pending
                                </span>
                              )}
                              {accountLabel && (
                                <span className="tx-desc-note">{accountLabel}</span>
                              )}
                              {tx.tags?.map((t) => (
                                <span key={t} className="tag-pill">
                                  <Tag size={10} />
                                  {t}
                                </span>
                              ))}
                              {tx.notes && (
                                <span className="tx-desc-note">{tx.notes}</span>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                      <td>
                        {hasSplits ? (
                          <div className="tx-desc-cell">
                            <span className="badge badge-primary">
                              <Split size={11} />
                              Split ({tx.splits?.length})
                            </span>
                            <span className="tx-desc-note">
                              {tx.splits
                                ?.map(
                                  (s) =>
                                    `${s.category}: ${formatCurrency(
                                      s.amount,
                                      currency
                                    )}`
                                )
                                .join(' • ')}
                            </span>
                          </div>
                        ) : (
                          <span className="category-pill">
                            <span
                              className="category-dot"
                              style={{
                                backgroundColor: getCategoryColor(tx.category),
                              }}
                            />
                            {tx.category}
                          </span>
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <span className={`tx-amount ${tx.type}`}>
                          {tx.type === 'income' ? '+' : '-'}
                          {formatCurrency(tx.amount, currency)}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            aria-label={`Edit ${tx.description}`}
                            onClick={() => openEditModal(tx)}
                          >
                            <Edit2 size={14} />
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            aria-label={`Delete ${tx.description}`}
                            onClick={() => handleDeleteWithUndo(tx)}
                          >
                            <Trash2 size={14} />
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div
          className="feature-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tx-modal-title"
        >
          <form className="feature-modal" onSubmit={handleSave}>
            <div className="feature-modal-header">
              <h3 id="tx-modal-title" className="feature-modal-title">
                {editingTx ? 'Edit Entry' : 'Add Money In or Out'}
              </h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label="Close"
                onClick={closeModal}
              >
                <X size={18} />
              </button>
            </div>

            {formError && <div className="form-error">{formError}</div>}

            <div className="feature-form-grid">
              <div className="form-field form-field-full">
                <span className="form-label">Is this money going out or coming in?</span>
                <div className="type-toggle-row">
                  <button
                    type="button"
                    className={`btn ${
                      form.type === 'expense' ? 'btn-primary' : 'btn-secondary'
                    }`}
                    style={{ flex: 1 }}
                    onClick={() => handleTypeChange('expense')}
                  >
                    Money Out (Expense)
                  </button>
                  <button
                    type="button"
                    className={`btn ${
                      form.type === 'income' ? 'btn-primary' : 'btn-secondary'
                    }`}
                    style={{ flex: 1 }}
                    onClick={() => handleTypeChange('income')}
                  >
                    Money In (Income)
                  </button>
                </div>
              </div>

              {form.type === 'expense' && (
                <div className="form-field form-field-full">
                  <span className="form-label">Quick everyday chips</span>
                  <div className="quick-chips-row">
                    {[
                      { label: 'Coffee', category: 'Dining' },
                      { label: 'Groceries', category: 'Groceries' },
                      { label: 'Lunch / Food', category: 'Dining' },
                      { label: 'Gas', category: 'Transportation' },
                      { label: 'Shopping', category: 'Shopping' },
                    ].map((chip) => {
                      const matchedCat =
                        expenseCategories.find(
                          (c) => c.toLowerCase() === chip.category.toLowerCase()
                        ) ??
                        expenseCategories[0] ??
                        'Other';
                      return (
                        <button
                          key={chip.label}
                          type="button"
                          className={`quick-chip-btn ${
                            form.description === chip.label ? 'is-active' : ''
                          }`}
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              sheetItemId: '',
                              description: chip.label,
                              category: matchedCat,
                            }))
                          }
                        >
                          {chip.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {sheetOptionsForType.length > 0 && (
                <div className="form-field form-field-full">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ justifyContent: 'flex-start', paddingLeft: 0 }}
                    aria-expanded={showSheetLinker}
                    onClick={() => setShowSheetLinker((v) => !v)}
                  >
                    {showSheetLinker ? (
                      <ChevronUp size={15} />
                    ) : (
                      <ChevronDown size={15} />
                    )}
                    Link to a Budget Sheet item instead
                  </button>

                  {showSheetLinker && (
                    <div style={{ marginTop: 6 }}>
                      <label className="form-label" htmlFor="tx-sheet-item">
                        From Your Budget Sheet
                      </label>
                      <select
                        id="tx-sheet-item"
                        className="select"
                        value={form.sheetItemId}
                        onChange={(e) =>
                          handleSelectBudgetSheetOption(e.target.value)
                        }
                      >
                        <option value="">
                          {form.type === 'income'
                            ? 'Outside Budget Sheet (Other Income)'
                            : 'Outside Budget Sheet (Extra Expense — e.g. Food, Coffee)'}
                        </option>
                        {sheetOptionsForType.map((opt) => (
                          <option key={opt.sheetItemId} value={opt.sheetItemId}>
                            {opt.label}
                            {opt.amount > 0
                              ? ` — ${formatCurrency(opt.amount, currency)}`
                              : ''}
                          </option>
                        ))}
                      </select>
                      {form.sheetItemId && (
                        <span className="field-hint">
                          Amount filled from your Budget Sheet (editable if
                          different) — linked so Home &amp; Charts never
                          double-count.
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="form-field">
                <label className="form-label" htmlFor="tx-amount">
                  Amount
                </label>
                <input
                  id="tx-amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  className="input"
                  placeholder="0.00"
                  value={form.amount}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, amount: e.target.value }))
                  }
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="tx-date">
                  Date
                </label>
                <input
                  id="tx-date"
                  type="date"
                  required
                  className="input"
                  value={form.date}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, date: e.target.value }))
                  }
                />
              </div>

              <div className="form-field form-field-full">
                <label className="form-label" htmlFor="tx-description">
                  What was it for?
                </label>
                <input
                  id="tx-description"
                  type="text"
                  required
                  className="input"
                  placeholder="e.g., Weekly groceries, Electric bill, Paycheck"
                  value={form.description}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, description: e.target.value }))
                  }
                />
              </div>

              {!form.isSplit && (
                <div className="form-field form-field-full">
                  <label className="form-label" htmlFor="tx-category">
                    Category
                  </label>
                  <select
                    id="tx-category"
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
                    {!categoryChoices.includes(form.category) && (
                      <option value={form.category}>{form.category}</option>
                    )}
                  </select>
                </div>
              )}

              {accounts.length > 0 && (
                <div className="form-field form-field-full">
                  <label className="form-label" htmlFor="tx-account">
                    Bank Account (optional)
                  </label>
                  <select
                    id="tx-account"
                    className="select"
                    value={form.accountId}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        accountId: e.target.value,
                      }))
                    }
                  >
                    <option value="">None / Cash</option>
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.institutionName ? `${acc.institutionName} · ` : ''}
                        {acc.name}
                        {acc.mask ? ` (••••${acc.mask})` : ''}
                        {acc.source === 'plaid' ? ' — Bank Synced' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {form.type === 'income' && (
                <>
                  <div className="form-field">
                    <label className="form-label" htmlFor="tx-deposit-method">
                      Deposit Type
                    </label>
                    <select
                      id="tx-deposit-method"
                      className="select"
                      value={form.depositMethod}
                      onChange={(e) => {
                        const dm = e.target.value as DepositMethod;
                        const days = getDefaultClearingDays(dm);
                        const recDate = form.receivedDate || form.date;
                        setForm((prev) => ({
                          ...prev,
                          depositMethod: dm,
                          clearingDays: String(days),
                          availableDate: calculateAvailableDate(recDate, days),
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
                    <label className="form-label" htmlFor="tx-received-date">
                      Check Received Date
                    </label>
                    <input
                      id="tx-received-date"
                      type="date"
                      className="input"
                      value={form.receivedDate}
                      onChange={(e) => {
                        const recDate = e.target.value;
                        const days = Math.max(0, Number(form.clearingDays) || 0);
                        setForm((prev) => ({
                          ...prev,
                          receivedDate: recDate,
                          availableDate: recDate
                            ? calculateAvailableDate(recDate, days)
                            : prev.availableDate,
                        }));
                      }}
                    />
                  </div>

                  <div className="form-field">
                    <label className="form-label" htmlFor="tx-hold-days">
                      Hold Days
                    </label>
                    <input
                      id="tx-hold-days"
                      type="number"
                      min="0"
                      max="30"
                      className="input"
                      value={form.clearingDays}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const days = Math.max(0, Number(raw) || 0);
                        const recDate = form.receivedDate || form.date;
                        setForm((prev) => ({
                          ...prev,
                          clearingDays: raw,
                          availableDate: calculateAvailableDate(recDate, days),
                        }));
                      }}
                    />
                  </div>

                  <div className="form-field">
                    <label className="form-label" htmlFor="tx-available-date">
                      Money Available Date
                    </label>
                    <input
                      id="tx-available-date"
                      type="date"
                      className="input"
                      value={form.availableDate}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          availableDate: e.target.value,
                        }))
                      }
                    />
                  </div>
                </>
              )}

              <div className="form-field form-field-full">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ justifyContent: 'flex-start', paddingLeft: 0 }}
                  onClick={() => setShowModalExtras((v) => !v)}
                >
                  {showModalExtras ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                  More Options (Optional)
                </button>
              </div>

              {showModalExtras && (
                <>
                  <div className="form-field">
                    <label className="form-label" htmlFor="tx-method">
                      How You Paid
                    </label>
                    <select
                      id="tx-method"
                      className="select"
                      value={form.paymentMethod}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          paymentMethod: e.target.value,
                        }))
                      }
                    >
                      {PAYMENT_METHODS.map((pm) => (
                        <option key={pm} value={pm}>
                          {pm}
                        </option>
                      ))}
                      {!(PAYMENT_METHODS as readonly string[]).includes(
                        form.paymentMethod
                      ) && (
                        <option value={form.paymentMethod}>
                          {form.paymentMethod}
                        </option>
                      )}
                    </select>
                  </div>

                  <div className="form-field form-field-full">
                    <label className="form-label" htmlFor="tx-tags">
                      Labels / Tags (optional, separated by commas)
                    </label>
                    <input
                      id="tx-tags"
                      type="text"
                      className="input"
                      placeholder="e.g., vacation, work, shared"
                      value={form.tagsText}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, tagsText: e.target.value }))
                      }
                    />
                  </div>

                  <div className="form-field form-field-full">
                    <label className="form-label" htmlFor="tx-notes">
                      Notes (optional)
                    </label>
                    <input
                      id="tx-notes"
                      type="text"
                      className="input"
                      placeholder="Anything else to remember"
                      value={form.notes}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, notes: e.target.value }))
                      }
                    />
                  </div>

                  <div className="form-field form-field-full">
                    <label
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={form.isSplit}
                        onChange={(e) => toggleSplitMode(e.target.checked)}
                      />
                      <span>Split across multiple categories</span>
                    </label>
                  </div>

                  {form.isSplit && (
                    <div className="form-field form-field-full split-editor">
                      <div className="split-editor-header">
                        <strong>Split Categories</strong>
                        <span className="tabular-nums" style={{ fontSize: 12 }}>
                          Added up: {formatCurrency(splitTotal, currency)} /{' '}
                          {formatCurrency(Number(form.amount) || 0, currency)}
                        </span>
                      </div>
                      {form.splits.map((row, idx) => (
                        <div key={row.id} className="split-row">
                          <select
                            className="select"
                            aria-label={`Split ${idx + 1} category`}
                            value={row.category}
                            onChange={(e) =>
                              updateSplitRow(row.id, 'category', e.target.value)
                            }
                          >
                            {categoryChoices.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            className="input"
                            aria-label={`Split ${idx + 1} amount`}
                            placeholder="0.00"
                            value={row.amount}
                            onChange={(e) =>
                              updateSplitRow(row.id, 'amount', e.target.value)
                            }
                          />
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            aria-label={`Remove split ${idx + 1}`}
                            disabled={form.splits.length <= 2}
                            onClick={() => removeSplitRow(row.id)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={addSplitRow}
                      >
                        <Plus size={14} />
                        Add Another Category
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="form-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={closeModal}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                {editingTx ? 'Save Changes' : 'Save Entry'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
