import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ChevronDown, ChevronUp, Clock, Link2 } from 'lucide-react';
import type {
  DepositMethod,
  FinancialAccount,
  MonthlyWorksheet,
  NewTransactionInput,
  TransactionType,
} from '../types/finance';
import {
  calculateAvailableDate,
  DEPOSIT_METHOD_OPTIONS,
  getDefaultClearingDays,
  getExpenseCategories,
  getIncomeCategories,
  PAYMENT_METHODS,
} from '../utils/finance';
import { formatCurrency, formatDate, getTodayISO } from '../utils/format';
import { getBudgetSheetOptions } from '../utils/worksheet';
import { Badge } from './Badge';
import { Modal } from './Modal';

interface QuickAddTransactionModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (input: NewTransactionInput) => void;
  customExpenseCategories?: string[];
  customIncomeCategories?: string[];
  accounts?: FinancialAccount[];
  activeWorksheet?: MonthlyWorksheet;
  currency?: string;
}

const EXPENSE_QUICK_CHIPS: ReadonlyArray<{ label: string; category: string }> = [
  { label: 'Coffee', category: 'Dining' },
  { label: 'Groceries', category: 'Groceries' },
  { label: 'Lunch / Food', category: 'Dining' },
  { label: 'Gas', category: 'Transportation' },
  { label: 'Shopping', category: 'Shopping' },
];

export function QuickAddTransactionModal({
  open,
  onClose,
  onSubmit,
  customExpenseCategories = [],
  customIncomeCategories = [],
  accounts = [],
  activeWorksheet,
  currency = 'USD',
}: QuickAddTransactionModalProps) {
  const expenseCategories = useMemo(
    () => getExpenseCategories(customExpenseCategories),
    [customExpenseCategories]
  );
  const incomeCategories = useMemo(
    () => getIncomeCategories(customIncomeCategories),
    [customIncomeCategories]
  );

  const [type, setType] = useState<TransactionType>('expense');
  const [selectedSheetItemId, setSelectedSheetItemId] = useState<string>('');
  const [showSheetLink, setShowSheetLink] = useState(false);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string>(
    expenseCategories[1] ?? 'Groceries'
  );
  const [date, setDate] = useState<string>(getTodayISO());
  const [depositMethod, setDepositMethod] =
    useState<DepositMethod>('direct_deposit');
  const [receivedDate, setReceivedDate] = useState<string>(getTodayISO());
  const [clearingDays, setClearingDays] = useState<string>('0');
  const [availableDate, setAvailableDate] = useState<string>(getTodayISO());
  const [accountId, setAccountId] = useState<string>('');
  const [showMore, setShowMore] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<string>(PAYMENT_METHODS[0]);
  const [tagsInput, setTagsInput] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  const sheetOptions = useMemo(
    () => getBudgetSheetOptions(activeWorksheet, type),
    [activeWorksheet, type]
  );

  useEffect(() => {
    if (open) {
      const today = getTodayISO();
      setError('');
      setSelectedSheetItemId('');
      setShowSheetLink(false);
      setDate(today);
      setReceivedDate(today);
      setAvailableDate(
        calculateAvailableDate(today, Number(clearingDays) || 0)
      );
    }
  }, [open]);

  const baseCategories = type === 'expense' ? expenseCategories : incomeCategories;
  const categories = useMemo(() => {
    if (category && !baseCategories.includes(category)) {
      return [category, ...baseCategories];
    }
    return baseCategories;
  }, [baseCategories, category]);

  const handleTypeChange = (nextType: TransactionType) => {
    setType(nextType);
    setSelectedSheetItemId('');
    const nextList = nextType === 'expense' ? expenseCategories : incomeCategories;
    if (!nextList.includes(category)) {
      setCategory(nextList[0] ?? 'Other');
    }
  };

  const handleSheetSelectionChange = (sheetItemId: string) => {
    setSelectedSheetItemId(sheetItemId);
    if (!sheetItemId) return;
    const opt = sheetOptions.find((o) => o.sheetItemId === sheetItemId);
    if (!opt) return;

    if (opt.type === 'income') {
      const nextMethod = opt.depositMethod ?? 'direct_deposit';
      const nextDays =
        opt.clearingDays !== undefined
          ? opt.clearingDays
          : getDefaultClearingDays(nextMethod);
      const nextReceived = opt.receivedDate || receivedDate || getTodayISO();
      const nextAvail =
        opt.availableDate || calculateAvailableDate(nextReceived, nextDays);

      setDescription(opt.name);
      setCategory(opt.category || 'Salary');
      setAmount(opt.amount > 0 ? String(opt.amount) : '');
      setDepositMethod(nextMethod);
      setReceivedDate(nextReceived);
      setDate(nextReceived);
      setClearingDays(String(nextDays));
      setAvailableDate(nextAvail);
    } else {
      setDescription(opt.label || opt.name);
      setCategory(opt.category || 'Other');
      setAmount(opt.amount > 0 ? String(opt.amount) : '');
    }
  };

  const handleQuickChip = (chip: { label: string; category: string }) => {
    setDescription(chip.label);
    setCategory(chip.category);
    setSelectedSheetItemId('');
  };

  const handleDepositMethodChange = (nextMethod: DepositMethod) => {
    setDepositMethod(nextMethod);
    const defaultDays = getDefaultClearingDays(nextMethod);
    setClearingDays(String(defaultDays));
    setAvailableDate(calculateAvailableDate(receivedDate || date, defaultDays));
  };

  const handleReceivedDateChange = (nextReceived: string) => {
    setReceivedDate(nextReceived);
    setDate(nextReceived);
    const days = Math.max(0, Math.floor(Number(clearingDays) || 0));
    setAvailableDate(calculateAvailableDate(nextReceived, days));
  };

  const handleClearingDaysChange = (rawDays: string) => {
    setClearingDays(rawDays);
    const days = Math.max(0, Math.floor(Number(rawDays) || 0));
    setAvailableDate(calculateAvailableDate(receivedDate || date, days));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Please enter an amount greater than 0.');
      return;
    }
    if (!description.trim()) {
      setError('Please write a short description.');
      return;
    }

    const parsedTags = Array.from(
      new Set(
        tagsInput
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      )
    );

    const parsedDays = Math.max(0, Math.floor(Number(clearingDays) || 0));
    const effectiveReceived = receivedDate || date || getTodayISO();
    const effectiveAvailable =
      availableDate || calculateAvailableDate(effectiveReceived, parsedDays);

    onSubmit({
      type,
      amount: Math.round(parsedAmount * 100) / 100,
      description: description.trim(),
      category,
      date: type === 'income' ? effectiveReceived : date || getTodayISO(),
      paymentMethod,
      accountId: accountId || undefined,
      sheetItemId: selectedSheetItemId || undefined,
      tags: parsedTags.length > 0 ? parsedTags : undefined,
      source: 'manual',
      notes: notes.trim() || undefined,
      ...(type === 'income'
        ? {
            depositMethod,
            receivedDate: effectiveReceived,
            clearingDays: parsedDays,
            availableDate: effectiveAvailable,
          }
        : {}),
    });

    setAmount('');
    setDescription('');
    setTagsInput('');
    setNotes('');
    setAccountId('');
    setSelectedSheetItemId('');
    setShowSheetLink(false);
    setDepositMethod('direct_deposit');
    setClearingDays('0');
    setShowMore(false);
    setError('');
    onClose();
  };

  return (
    <Modal open={open} title="Add Money In or Out" onClose={onClose}>
      <form className="form-grid" onSubmit={handleSubmit}>
        <div>
          <span className="field-label">What kind of entry is this?</span>
          <div className="auth-tabs" role="group" aria-label="Entry type">
            <button
              type="button"
              className={`auth-tab-btn ${type === 'expense' ? 'active' : ''}`}
              onClick={() => handleTypeChange('expense')}
            >
              Money Out (Expense)
            </button>
            <button
              type="button"
              className={`auth-tab-btn ${type === 'income' ? 'active' : ''}`}
              onClick={() => handleTypeChange('income')}
            >
              Money In (Income)
            </button>
          </div>
        </div>

        {type === 'expense' && (
          <div>
            <span className="field-label" style={{ marginBottom: 6 }}>
              Quick pick (everyday spending outside Budget Sheet)
            </span>
            <div className="quick-chips-row">
              {EXPENSE_QUICK_CHIPS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  className="quick-chip"
                  onClick={() => handleQuickChip(chip)}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="form-row-2">
          <div>
            <label className="field-label" htmlFor="qa-amount">
              Amount
            </label>
            <input
              id="qa-amount"
              type="number"
              step="0.01"
              min="0.01"
              placeholder="0.00"
              className="input"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </div>
          {type === 'expense' ? (
            <div>
              <label className="field-label" htmlFor="qa-date">
                Date
              </label>
              <input
                id="qa-date"
                type="date"
                className="input"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
              />
            </div>
          ) : (
            <div>
              <label className="field-label" htmlFor="qa-received-date">
                Check Received Date
              </label>
              <input
                id="qa-received-date"
                type="date"
                className="input"
                value={receivedDate}
                onChange={(e) => handleReceivedDateChange(e.target.value)}
                required
              />
            </div>
          )}
        </div>

        <div>
          <label className="field-label" htmlFor="qa-description">
            Description
          </label>
          <input
            id="qa-description"
            type="text"
            placeholder={
              type === 'expense'
                ? 'e.g., Coffee, grocery trip, lunch'
                : 'e.g., Side work, paycheck, gift'
            }
            className="input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            required
          />
        </div>

        <div className={accounts.length > 0 ? 'form-row-2' : undefined}>
          <div>
            <label className="field-label" htmlFor="qa-category">
              Category
            </label>
            <select
              id="qa-category"
              className="select"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          {accounts.length > 0 && (
            <div>
              <label className="field-label" htmlFor="qa-account">
                Bank Account (Optional)
              </label>
              <select
                id="qa-account"
                className="select"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
              >
                <option value="">Not specified</option>
                {accounts.map((acc) => {
                  const inst = acc.institutionName ? `${acc.institutionName} · ` : '';
                  const mask = acc.mask ? ` (••••${acc.mask})` : '';
                  const synced = acc.source === 'plaid' ? ' [Bank Synced]' : '';
                  return (
                    <option key={acc.id} value={acc.id}>
                      {inst}
                      {acc.name}
                      {mask}
                      {synced}
                    </option>
                  );
                })}
              </select>
            </div>
          )}
        </div>

        {/* Optional Budget Sheet link toggle */}
        {sheetOptions.length > 0 && (
          <div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ paddingLeft: 4, paddingRight: 8 }}
              onClick={() => setShowSheetLink((prev) => !prev)}
              aria-expanded={showSheetLink}
            >
              <Link2 size={14} />
              <span>
                {selectedSheetItemId
                  ? 'Linked to Budget Sheet'
                  : 'Or link to a Budget Sheet item'}
              </span>
              {showSheetLink ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>

            {showSheetLink && (
              <div
                style={{
                  marginTop: 8,
                  padding: 12,
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--surface-elevated)',
                  border: '1px solid var(--border)',
                }}
              >
                <label className="field-label" htmlFor="qa-sheet-item">
                  Choose from Budget Sheet
                </label>
                <select
                  id="qa-sheet-item"
                  className="select"
                  value={selectedSheetItemId}
                  onChange={(e) => handleSheetSelectionChange(e.target.value)}
                >
                  <option value="">
                    {type === 'income'
                      ? 'Outside Budget Sheet (Other Income)'
                      : 'Outside Budget Sheet (Extra Expense)'}
                  </option>
                  {sheetOptions.map((opt) => (
                    <option key={opt.sheetItemId} value={opt.sheetItemId}>
                      {opt.label} — {formatCurrency(opt.amount, currency)}
                    </option>
                  ))}
                </select>
                {selectedSheetItemId && type === 'income' && (
                  <span
                    style={{
                      fontSize: 12,
                      color: 'var(--primary)',
                      display: 'block',
                      marginTop: 4,
                    }}
                  >
                    Amount filled from your Budget Sheet (editable if different)
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {type === 'income' && (
          <div
            className="form-grid"
            style={{
              padding: 14,
              borderRadius: 'var(--radius-sm)',
              backgroundColor: 'var(--surface-elevated)',
              border: '1px solid var(--border)',
              gap: 12,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              <span style={{ fontSize: 13, fontWeight: 700 }}>
                Check &amp; Availability
              </span>
              {availableDate > receivedDate ? (
                <Badge tone="warning">
                  <Clock size={12} />
                  Clears {formatDate(availableDate)}
                </Badge>
              ) : (
                <Badge tone="success">Available right away</Badge>
              )}
            </div>

            <div>
              <label className="field-label" htmlFor="qa-deposit-method">
                Deposit Type
              </label>
              <select
                id="qa-deposit-method"
                className="select"
                value={depositMethod}
                onChange={(e) =>
                  handleDepositMethodChange(e.target.value as DepositMethod)
                }
              >
                {DEPOSIT_METHOD_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-row-2">
              <div>
                <label className="field-label" htmlFor="qa-clearing-days">
                  Bank Hold Days
                </label>
                <input
                  id="qa-clearing-days"
                  type="number"
                  min="0"
                  max="30"
                  step="1"
                  className="input"
                  value={clearingDays}
                  onChange={(e) => handleClearingDaysChange(e.target.value)}
                />
              </div>

              <div>
                <label className="field-label" htmlFor="qa-available-date">
                  Money Available Date
                </label>
                <input
                  id="qa-available-date"
                  type="date"
                  className="input"
                  value={availableDate}
                  onChange={(e) => setAvailableDate(e.target.value)}
                />
              </div>
            </div>
          </div>
        )}

        <div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ paddingLeft: 4, paddingRight: 8 }}
            onClick={() => setShowMore((prev) => !prev)}
            aria-expanded={showMore}
          >
            {showMore ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            <span>More details (optional)</span>
          </button>

          {showMore && (
            <div
              className="form-grid"
              style={{
                marginTop: 10,
                padding: 14,
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--surface-elevated)',
                border: '1px solid var(--border)',
              }}
            >
              <div>
                <label className="field-label" htmlFor="qa-payment">
                  How did you pay?
                </label>
                <select
                  id="qa-payment"
                  className="select"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                >
                  {PAYMENT_METHODS.map((pm) => (
                    <option key={pm} value={pm}>
                      {pm}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-row-2">
                <div>
                  <label className="field-label" htmlFor="qa-tags">
                    Labels / Tags (optional)
                  </label>
                  <input
                    id="qa-tags"
                    type="text"
                    placeholder="e.g., work, shared"
                    className="input"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                  />
                </div>

                <div>
                  <label className="field-label" htmlFor="qa-notes">
                    Notes (optional)
                  </label>
                  <input
                    id="qa-notes"
                    type="text"
                    placeholder="Optional note"
                    className="input"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {error && <p className="form-error">{error}</p>}

        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            Save Entry
          </button>
        </div>
      </form>
    </Modal>
  );
}
