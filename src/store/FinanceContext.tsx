import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { AuthContext } from './AuthContext';
import type {
  AccountType,
  Budget,
  CategoryRule,
  DebtItem,
  FinanceState,
  FinancialAccount,
  MonthlyWorksheet,
  NewAccountInput,
  NewCategoryRuleInput,
  NewDebtInput,
  NewGoalInput,
  NewRecurringInput,
  NewTransactionInput,
  RecurringItem,
  SavingsGoal,
  SheetLineItem,
  Transaction,
  TransactionType,
} from '../types/finance';
import {
  advanceRecurringDate,
  applyCategoryRulesToTransaction,
  calculateAvailableDate,
  matchPlaidTransactionToSheetOption,
} from '../utils/finance';
import {
  cloneWorksheetForMonth,
  computeLineItemTotals,
  createEmptyWorksheet,
  getBudgetSheetOptions,
  promoteSheetFutureValues,
  resolveBudgetSheetOptionForPeriod,
  resolveIncomeSourceAmount,
} from '../utils/worksheet';
import { getMonthKey, getTodayISO } from '../utils/format';

export const DATA_STORAGE_PREFIX = 'verdeledger-data-v2:';
export const SHOW_PLANNED_STORAGE_KEY = 'verdeledger-show-planned';

function loadShowPlannedFromStorage(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return window.localStorage.getItem(SHOW_PLANNED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function getUserDataStorageKey(username?: string): string {
  const safe = username?.trim().toLowerCase() || 'default';
  return `${DATA_STORAGE_PREFIX}${safe}`;
}

export function createEmptyState(currency = 'USD'): FinanceState {
  return {
    transactions: [],
    budgets: [],
    goals: [],
    recurring: [],
    accounts: [],
    debts: [],
    rules: [],
    customExpenseCategories: [],
    customIncomeCategories: [],
    worksheets: {},
    lastPlaidSyncAt: undefined,
    currency,
  };
}

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function normalizeLoadedState(
  rawValue: unknown,
  fallbackCurrency = 'USD'
): FinanceState | null {
  if (!rawValue || typeof rawValue !== 'object') return null;
  const c = rawValue as Record<string, unknown>;
  if (!Array.isArray(c.transactions) || !Array.isArray(c.budgets)) {
    return null;
  }
  return {
    transactions: c.transactions as Transaction[],
    budgets: c.budgets as Budget[],
    goals: Array.isArray(c.goals) ? (c.goals as SavingsGoal[]) : [],
    recurring: Array.isArray(c.recurring) ? (c.recurring as RecurringItem[]) : [],
    accounts: Array.isArray(c.accounts) ? (c.accounts as FinancialAccount[]) : [],
    debts: Array.isArray(c.debts) ? (c.debts as DebtItem[]) : [],
    rules: Array.isArray(c.rules) ? (c.rules as CategoryRule[]) : [],
    customExpenseCategories: Array.isArray(c.customExpenseCategories)
      ? (c.customExpenseCategories as string[])
      : [],
    customIncomeCategories: Array.isArray(c.customIncomeCategories)
      ? (c.customIncomeCategories as string[])
      : [],
    worksheets:
      c.worksheets &&
      typeof c.worksheets === 'object' &&
      !Array.isArray(c.worksheets)
        ? (c.worksheets as Record<string, MonthlyWorksheet>)
        : {},
    lastPlaidSyncAt:
      typeof c.lastPlaidSyncAt === 'string' ? c.lastPlaidSyncAt : undefined,
    currency:
      typeof c.currency === 'string' && c.currency.trim()
        ? c.currency
        : fallbackCurrency,
  };
}

function loadStateForKey(
  storageKey: string,
  fallbackCurrency = 'USD'
): FinanceState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createEmptyState(fallbackCurrency);
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) {
      return createEmptyState(fallbackCurrency);
    }
    const parsed: unknown = JSON.parse(raw);
    return (
      normalizeLoadedState(parsed, fallbackCurrency) ??
      createEmptyState(fallbackCurrency)
    );
  } catch {
    return createEmptyState(fallbackCurrency);
  }
}

function persistStateToStorage(storageKey: string, data: FinanceState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(data));
  } catch {
    // Ignore storage quota / privacy errors
  }
}

function getSignedBalanceDelta(
  txType: TransactionType,
  amount: number,
  accountType: AccountType
): number {
  const safeAmount = Math.abs(amount);
  if (accountType === 'credit' || accountType === 'loan') {
    return txType === 'expense' ? safeAmount : -safeAmount;
  }
  return txType === 'income' ? safeAmount : -safeAmount;
}

function adjustAccountsForTransaction(
  accounts: FinancialAccount[],
  accountId: string | undefined,
  txType: TransactionType,
  amount: number,
  multiplier: 1 | -1
): FinancialAccount[] {
  if (!accountId || !Number.isFinite(amount) || amount === 0) return accounts;
  return accounts.map((acc) => {
    if (acc.id !== accountId || acc.source !== 'manual') return acc;
    const delta = getSignedBalanceDelta(txType, amount, acc.type) * multiplier;
    return {
      ...acc,
      balance: Number((acc.balance + delta).toFixed(2)),
    };
  });
}

function collectLeafItems(
  items: SheetLineItem[],
  topParentName?: string
): Array<{ item: SheetLineItem; topParentName: string }> {
  const result: Array<{ item: SheetLineItem; topParentName: string }> = [];
  for (const item of items) {
    const groupName = topParentName || item.name;
    if (item.children && item.children.length > 0) {
      result.push(...collectLeafItems(item.children, groupName));
    } else {
      result.push({ item, topParentName: groupName });
    }
  }
  return result;
}

function syncSheetDerivedItems(
  data: FinanceState,
  sheet: MonthlyWorksheet
): { recurring: RecurringItem[]; budgets: Budget[]; debts: DebtItem[] } {
  const existingRecBySheetId = new Map<string, RecurringItem>();
  for (const r of data.recurring) {
    if (r.sheetItemId) {
      existingRecBySheetId.set(r.sheetItemId, r);
    }
  }

  const desiredSheetRecs: RecurringItem[] = [];

  for (const src of sheet.incomeSources) {
    const sheetItemId = `inc:${src.id}`;
    const existing = existingRecBySheetId.get(sheetItemId);
    const fullAmount = Number(
      resolveIncomeSourceAmount(src, sheet.earningsGrids).toFixed(2)
    );
    const periodAmount =
      existing?.sheetPeriod !== undefined
        ? resolveBudgetSheetOptionForPeriod(sheet, sheetItemId, existing.sheetPeriod)
        : null;
    const amount = periodAmount !== null ? periodAmount : fullAmount;
    const receivedDate = src.receivedDate || existing?.receivedDate;
    const clearingDays =
      src.clearingDays !== undefined ? src.clearingDays : existing?.clearingDays;
    const availableDate =
      src.availableDate ||
      (receivedDate && clearingDays !== undefined
        ? calculateAvailableDate(receivedDate, clearingDays)
        : existing?.availableDate);
    const nextDueDate =
      src.receivedDate && src.receivedDate !== existing?.receivedDate
        ? src.receivedDate
        : existing?.nextDueDate || src.receivedDate || `${sheet.monthKey}-01`;

    desiredSheetRecs.push({
      id: existing?.id ?? generateId('rec'),
      sheetItemId,
      sheetPeriod: existing?.sheetPeriod,
      name: src.name.trim() || 'Income Source',
      type: 'income',
      amount,
      category: 'Salary',
      frequency: existing?.frequency ?? 'monthly',
      nextDueDate,
      paymentMethod:
        existing?.paymentMethod ||
        (src.depositMethod === 'paper_check' ? 'Paper Check' : 'Direct Deposit'),
      isActive: existing ? existing.isActive : true,
      notes: existing?.notes,
      lastLoggedDate: existing?.lastLoggedDate,
      depositMethod: src.depositMethod ?? existing?.depositMethod,
      receivedDate,
      clearingDays,
      availableDate,
    });
  }

  for (const { item, topParentName } of collectLeafItems(sheet.expenses)) {
    const sheetItemId = `exp:${item.id}`;
    const existing = existingRecBySheetId.get(sheetItemId);
    const rawCurrent = Number(item.current) || 0;
    const rawFuture = Number(item.future) || 0;
    const fullAmount = Number(
      Math.max(0, rawCurrent > 0 ? rawCurrent : rawFuture).toFixed(2)
    );
    const periodAmount =
      existing?.sheetPeriod !== undefined
        ? resolveBudgetSheetOptionForPeriod(sheet, sheetItemId, existing.sheetPeriod)
        : null;
    const amount = periodAmount !== null ? periodAmount : fullAmount;
    const category =
      topParentName.trim() || item.name.trim() || existing?.category || 'Other';

    desiredSheetRecs.push({
      id: existing?.id ?? generateId('rec'),
      sheetItemId,
      sheetPeriod: existing?.sheetPeriod,
      name: item.name.trim() || category,
      type: 'expense',
      amount,
      category,
      frequency: existing?.frequency ?? 'monthly',
      nextDueDate: existing?.nextDueDate || `${sheet.monthKey}-01`,
      paymentMethod: existing?.paymentMethod || 'Bank Account',
      isActive: existing ? existing.isActive : true,
      notes: existing?.notes,
      lastLoggedDate: existing?.lastLoggedDate,
    });
  }

  const manualRecurring = data.recurring.filter((r) => !r.sheetItemId);
  const nextRecurring: RecurringItem[] = [
    ...manualRecurring,
    ...desiredSheetRecs,
  ];

  const manualBudgets = data.budgets.filter((b) => !b.sheetItemId);
  const manualBudgetCats = new Set(
    manualBudgets.map((b) => b.category.toLowerCase())
  );
  const existingBudgetBySheetId = new Map<string, Budget>();
  for (const b of data.budgets) {
    if (b.sheetItemId) {
      existingBudgetBySheetId.set(b.sheetItemId, b);
    }
  }

  const desiredSheetBudgets: Budget[] = [];
  for (const item of sheet.expenses) {
    const cleanName = item.name.trim();
    if (!cleanName) continue;
    const totals = computeLineItemTotals(item);
    const limit = totals.future > 0 ? totals.future : totals.current;
    if (limit <= 0) continue;
    if (manualBudgetCats.has(cleanName.toLowerCase())) continue;

    const sheetItemId = `exp:${item.id}`;
    const existing = existingBudgetBySheetId.get(sheetItemId);
    desiredSheetBudgets.push({
      id: existing?.id ?? generateId('bud'),
      sheetItemId,
      category: cleanName,
      limit: Number(limit.toFixed(2)),
    });
  }

  const nextBudgets: Budget[] = [...manualBudgets, ...desiredSheetBudgets];

  // Sync sheet.debts monthly payments <-> state.debts (preserving balance, apr, lender, dueDay)
  const claimedManualDebtIds = new Set<string>();
  const existingDebtBySheetId = new Map<string, DebtItem>();
  for (const d of data.debts) {
    if (d.sheetItemId) {
      existingDebtBySheetId.set(d.sheetItemId, d);
    }
  }

  const desiredSheetDebts: DebtItem[] = [];
  for (const { item } of collectLeafItems(sheet.debts)) {
    const cleanName = item.name.trim();
    if (!cleanName) continue;
    const rawCurrent = Number(item.current) || 0;
    const rawFuture = Number(item.future) || 0;
    const amount = Number(
      Math.max(0, rawCurrent > 0 ? rawCurrent : rawFuture).toFixed(2)
    );
    const sheetItemId = `debt:${item.id}`;

    let matched = existingDebtBySheetId.get(sheetItemId);
    if (!matched) {
      const manualMatch = data.debts.find(
        (d) =>
          !d.sheetItemId &&
          !claimedManualDebtIds.has(d.id) &&
          d.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      if (manualMatch) {
        matched = manualMatch;
        claimedManualDebtIds.add(manualMatch.id);
      }
    }

    if (matched) {
      desiredSheetDebts.push({
        ...matched,
        sheetItemId,
        name: cleanName,
        minimumPayment: amount,
      });
    } else if (amount > 0) {
      desiredSheetDebts.push({
        id: generateId('debt'),
        sheetItemId,
        name: cleanName,
        balance: amount,
        apr: 0,
        minimumPayment: amount,
        createdAt: new Date().toISOString(),
      });
    }
  }

  const preservedManualDebts = data.debts.filter(
    (d) => !d.sheetItemId && !claimedManualDebtIds.has(d.id)
  );
  const nextDebts: DebtItem[] = [...preservedManualDebts, ...desiredSheetDebts];

  return { recurring: nextRecurring, budgets: nextBudgets, debts: nextDebts };
}

function updateDebtLeafInTree(
  items: SheetLineItem[],
  targetId: string,
  updates: Partial<NewDebtInput>
): { items: SheetLineItem[]; changed: boolean } {
  let changed = false;
  const nextItems = items.map((item) => {
    if (item.children && item.children.length > 0) {
      const sub = updateDebtLeafInTree(item.children, targetId, updates);
      if (sub.changed) {
        changed = true;
        return { ...item, children: sub.items };
      }
      return item;
    }
    if (item.id === targetId) {
      changed = true;
      const nextPayment =
        updates.minimumPayment !== undefined
          ? Math.max(0, Number(updates.minimumPayment) || 0)
          : item.current;
      return {
        ...item,
        name: updates.name !== undefined ? updates.name : item.name,
        current: nextPayment,
        future: nextPayment === 0 && updates.minimumPayment === 0 ? 0 : item.future,
      };
    }
    return item;
  });
  return { items: nextItems, changed };
}

interface InternalStoreState {
  ownerKey: string;
  data: FinanceState;
}

type FinanceAction =
  | { type: 'LOAD_FOR_USER'; payload: { ownerKey: string; data: FinanceState } }
  | { type: 'ADD_TRANSACTION'; payload: Transaction }
  | {
      type: 'UPDATE_TRANSACTION';
      payload: { id: string; updates: Partial<NewTransactionInput> };
    }
  | { type: 'DELETE_TRANSACTION'; payload: string }
  | { type: 'IMPORT_TRANSACTIONS'; payload: Transaction[] }
  | { type: 'REPLACE_TRANSACTIONS'; payload: Transaction[] }
  | { type: 'UPSERT_BUDGET'; payload: { category: string; limit: number } }
  | { type: 'DELETE_BUDGET'; payload: string }
  | { type: 'ADD_GOAL'; payload: SavingsGoal }
  | {
      type: 'UPDATE_GOAL';
      payload: {
        id: string;
        updates: Partial<Omit<SavingsGoal, 'id' | 'createdAt'>>;
      };
    }
  | { type: 'DELETE_GOAL'; payload: string }
  | { type: 'ADJUST_GOAL_AMOUNT'; payload: { id: string; delta: number } }
  | { type: 'ADD_RECURRING'; payload: RecurringItem }
  | {
      type: 'UPDATE_RECURRING';
      payload: { id: string; updates: Partial<NewRecurringInput> };
    }
  | { type: 'DELETE_RECURRING'; payload: string }
  | { type: 'TOGGLE_RECURRING'; payload: string }
  | {
      type: 'LOG_RECURRING';
      payload: {
        recurringId: string;
        transaction: Transaction;
        nextDueDate: string;
        loggedDate: string;
      };
    }
  | { type: 'ADD_ACCOUNT'; payload: FinancialAccount }
  | {
      type: 'UPDATE_ACCOUNT';
      payload: { id: string; updates: Partial<NewAccountInput> };
    }
  | { type: 'DELETE_ACCOUNT'; payload: string }
  | {
      type: 'SYNC_PLAID_DATA';
      payload: {
        accounts: FinancialAccount[];
        transactions: Transaction[];
        syncedAt: string;
      };
    }
  | { type: 'DISCONNECT_PLAID_ITEM'; payload: string }
  | { type: 'ADD_DEBT'; payload: DebtItem }
  | {
      type: 'UPDATE_DEBT';
      payload: { id: string; updates: Partial<NewDebtInput>; monthKey?: string };
    }
  | { type: 'DELETE_DEBT'; payload: string }
  | {
      type: 'RECORD_DEBT_PAYMENT';
      payload: {
        debtId: string;
        amount: number;
        transaction?: Transaction;
      };
    }
  | { type: 'ADD_RULE'; payload: CategoryRule }
  | {
      type: 'UPDATE_RULE';
      payload: { id: string; updates: Partial<NewCategoryRuleInput> };
    }
  | { type: 'DELETE_RULE'; payload: string }
  | {
      type: 'ADD_CUSTOM_CATEGORY';
      payload: { txType: TransactionType; name: string };
    }
  | {
      type: 'REMOVE_CUSTOM_CATEGORY';
      payload: { txType: TransactionType; name: string };
    }
  | {
      type: 'SAVE_WORKSHEET';
      payload: { monthKey: string; sheet: MonthlyWorksheet };
    }
  | {
      type: 'UPDATE_WORKSHEET';
      payload: {
        monthKey: string;
        updater: (prev: MonthlyWorksheet) => MonthlyWorksheet;
      };
    }
  | { type: 'CLEAR_WORKSHEET'; payload: string }
  | {
      type: 'APPLY_PLAID_TO_WORKSHEET';
      payload: {
        monthKey: string;
        sheet: MonthlyWorksheet;
        transactions: Transaction[];
      };
    }
  | { type: 'IMPORT_BACKUP'; payload: FinanceState }
  | { type: 'SET_CURRENCY'; payload: string }
  | { type: 'CLEAR_ALL_DATA' };

function financeReducer(
  state: InternalStoreState,
  action: FinanceAction
): InternalStoreState {
  const data = state.data;
  const withData = (next: FinanceState): InternalStoreState => ({
    ...state,
    data: next,
  });

  switch (action.type) {
    case 'LOAD_FOR_USER':
      return {
        ownerKey: action.payload.ownerKey,
        data: action.payload.data,
      };

    case 'ADD_TRANSACTION': {
      const tx = action.payload;
      const nextAccounts = adjustAccountsForTransaction(
        data.accounts,
        tx.accountId,
        tx.type,
        tx.amount,
        1
      );
      return withData({
        ...data,
        accounts: nextAccounts,
        transactions: [tx, ...data.transactions],
      });
    }

    case 'UPDATE_TRANSACTION': {
      const existing = data.transactions.find((t) => t.id === action.payload.id);
      if (!existing) return state;

      const updatedTx: Transaction = {
        ...existing,
        ...action.payload.updates,
        amount:
          action.payload.updates.amount !== undefined
            ? Math.abs(action.payload.updates.amount)
            : existing.amount,
      };
      if (
        updatedTx.type === 'income' &&
        action.payload.updates.availableDate === undefined &&
        (action.payload.updates.receivedDate !== undefined ||
          action.payload.updates.clearingDays !== undefined) &&
        updatedTx.receivedDate
      ) {
        updatedTx.availableDate = calculateAvailableDate(
          updatedTx.receivedDate,
          updatedTx.clearingDays ?? 0
        );
      }

      let nextAccounts = adjustAccountsForTransaction(
        data.accounts,
        existing.accountId,
        existing.type,
        existing.amount,
        -1
      );
      nextAccounts = adjustAccountsForTransaction(
        nextAccounts,
        updatedTx.accountId,
        updatedTx.type,
        updatedTx.amount,
        1
      );

      return withData({
        ...data,
        accounts: nextAccounts,
        transactions: data.transactions.map((tx) =>
          tx.id === action.payload.id ? updatedTx : tx
        ),
      });
    }

    case 'DELETE_TRANSACTION': {
      const existing = data.transactions.find((t) => t.id === action.payload);
      const nextAccounts = existing
        ? adjustAccountsForTransaction(
            data.accounts,
            existing.accountId,
            existing.type,
            existing.amount,
            -1
          )
        : data.accounts;
      return withData({
        ...data,
        accounts: nextAccounts,
        transactions: data.transactions.filter((tx) => tx.id !== action.payload),
      });
    }

    case 'IMPORT_TRANSACTIONS':
      return withData({
        ...data,
        transactions: [...action.payload, ...data.transactions],
      });

    case 'REPLACE_TRANSACTIONS':
      return withData({
        ...data,
        transactions: action.payload,
      });

    case 'UPSERT_BUDGET': {
      const normalized = action.payload.category.trim();
      const safeLimit = Math.max(0, action.payload.limit);
      const existing = data.budgets.find(
        (b) => b.category.toLowerCase() === normalized.toLowerCase()
      );
      if (existing) {
        return withData({
          ...data,
          budgets: data.budgets.map((b) =>
            b.id === existing.id
              ? { ...b, category: normalized, limit: safeLimit }
              : b
          ),
        });
      }
      const newBudget: Budget = {
        id: generateId('budget'),
        category: normalized,
        limit: safeLimit,
      };
      return withData({
        ...data,
        budgets: [...data.budgets, newBudget],
      });
    }

    case 'DELETE_BUDGET':
      return withData({
        ...data,
        budgets: data.budgets.filter((b) => b.id !== action.payload),
      });

    case 'ADD_GOAL':
      return withData({
        ...data,
        goals: [action.payload, ...data.goals],
      });

    case 'UPDATE_GOAL':
      return withData({
        ...data,
        goals: data.goals.map((g) =>
          g.id === action.payload.id
            ? {
                ...g,
                ...action.payload.updates,
                targetAmount:
                  action.payload.updates.targetAmount !== undefined
                    ? Math.max(1, action.payload.updates.targetAmount)
                    : g.targetAmount,
                currentAmount:
                  action.payload.updates.currentAmount !== undefined
                    ? Math.max(0, action.payload.updates.currentAmount)
                    : g.currentAmount,
              }
            : g
        ),
      });

    case 'DELETE_GOAL':
      return withData({
        ...data,
        goals: data.goals.filter((g) => g.id !== action.payload),
      });

    case 'ADJUST_GOAL_AMOUNT':
      return withData({
        ...data,
        goals: data.goals.map((g) =>
          g.id === action.payload.id
            ? {
                ...g,
                currentAmount: Math.max(0, g.currentAmount + action.payload.delta),
              }
            : g
        ),
      });

    case 'ADD_RECURRING':
      return withData({
        ...data,
        recurring: [action.payload, ...data.recurring],
      });

    case 'UPDATE_RECURRING':
      return withData({
        ...data,
        recurring: data.recurring.map((item) =>
          item.id === action.payload.id
            ? {
                ...item,
                ...action.payload.updates,
                amount:
                  action.payload.updates.amount !== undefined
                    ? Math.abs(action.payload.updates.amount)
                    : item.amount,
              }
            : item
        ),
      });

    case 'DELETE_RECURRING':
      return withData({
        ...data,
        recurring: data.recurring.filter((item) => item.id !== action.payload),
      });

    case 'TOGGLE_RECURRING':
      return withData({
        ...data,
        recurring: data.recurring.map((item) =>
          item.id === action.payload ? { ...item, isActive: !item.isActive } : item
        ),
      });

    case 'LOG_RECURRING':
      return withData({
        ...data,
        transactions: [action.payload.transaction, ...data.transactions],
        recurring: data.recurring.map((item) =>
          item.id === action.payload.recurringId
            ? {
                ...item,
                nextDueDate: action.payload.nextDueDate,
                lastLoggedDate: action.payload.loggedDate,
              }
            : item
        ),
      });

    case 'ADD_ACCOUNT':
      return withData({
        ...data,
        accounts: [action.payload, ...data.accounts],
      });

    case 'UPDATE_ACCOUNT':
      return withData({
        ...data,
        accounts: data.accounts.map((acc) =>
          acc.id === action.payload.id ? { ...acc, ...action.payload.updates } : acc
        ),
      });

    case 'DELETE_ACCOUNT':
      return withData({
        ...data,
        accounts: data.accounts.filter((acc) => acc.id !== action.payload),
      });

    case 'SYNC_PLAID_DATA':
      return withData({
        ...data,
        accounts: action.payload.accounts,
        transactions: action.payload.transactions,
        lastPlaidSyncAt: action.payload.syncedAt,
      });

    case 'DISCONNECT_PLAID_ITEM':
      return withData({
        ...data,
        accounts: data.accounts.filter((acc) => acc.plaidItemId !== action.payload),
      });

    case 'ADD_DEBT':
      return withData({
        ...data,
        debts: [action.payload, ...data.debts],
      });

    case 'UPDATE_DEBT': {
      const targetDebt = data.debts.find((d) => d.id === action.payload.id);
      const nextDebts = data.debts.map((d) =>
        d.id === action.payload.id ? { ...d, ...action.payload.updates } : d
      );

      let nextWorksheets = data.worksheets;
      if (
        targetDebt?.sheetItemId?.startsWith('debt:') &&
        (action.payload.updates.minimumPayment !== undefined ||
          action.payload.updates.name !== undefined) &&
        data.worksheets
      ) {
        const targetLeafId = targetDebt.sheetItemId.slice(5);
        const preferredMonth = action.payload.monthKey;
        const candidateKeys = preferredMonth && data.worksheets[preferredMonth]
          ? [
              preferredMonth,
              ...Object.keys(data.worksheets).filter((k) => k !== preferredMonth),
            ]
          : Object.keys(data.worksheets);

        for (const mk of candidateKeys) {
          const sheet = data.worksheets[mk];
          if (!sheet) continue;
          const updatedTree = updateDebtLeafInTree(
            sheet.debts,
            targetLeafId,
            action.payload.updates
          );
          if (updatedTree.changed) {
            nextWorksheets = {
              ...data.worksheets,
              [mk]: {
                ...sheet,
                debts: updatedTree.items,
                updatedAt: new Date().toISOString(),
              },
            };
            break;
          }
        }
      }

      return withData({
        ...data,
        debts: nextDebts,
        worksheets: nextWorksheets,
      });
    }

    case 'DELETE_DEBT':
      return withData({
        ...data,
        debts: data.debts.filter((d) => d.id !== action.payload),
      });

    case 'RECORD_DEBT_PAYMENT': {
      const nextDebts = data.debts.map((d) =>
        d.id === action.payload.debtId
          ? {
              ...d,
              balance: Math.max(
                0,
                Number((d.balance - action.payload.amount).toFixed(2))
              ),
            }
          : d
      );
      const tx = action.payload.transaction;
      const nextAccounts = tx
        ? adjustAccountsForTransaction(
            data.accounts,
            tx.accountId,
            tx.type,
            tx.amount,
            1
          )
        : data.accounts;
      return withData({
        ...data,
        accounts: nextAccounts,
        debts: nextDebts,
        transactions: tx ? [tx, ...data.transactions] : data.transactions,
      });
    }

    case 'ADD_RULE':
      return withData({
        ...data,
        rules: [action.payload, ...data.rules],
      });

    case 'UPDATE_RULE':
      return withData({
        ...data,
        rules: data.rules.map((r) =>
          r.id === action.payload.id ? { ...r, ...action.payload.updates } : r
        ),
      });

    case 'DELETE_RULE':
      return withData({
        ...data,
        rules: data.rules.filter((r) => r.id !== action.payload),
      });

    case 'ADD_CUSTOM_CATEGORY': {
      const listKey =
        action.payload.txType === 'income'
          ? 'customIncomeCategories'
          : 'customExpenseCategories';
      const currentList = data[listKey];
      if (
        currentList.some(
          (c) => c.toLowerCase() === action.payload.name.toLowerCase()
        )
      ) {
        return state;
      }
      return withData({
        ...data,
        [listKey]: [...currentList, action.payload.name],
      });
    }

    case 'REMOVE_CUSTOM_CATEGORY': {
      const listKey =
        action.payload.txType === 'income'
          ? 'customIncomeCategories'
          : 'customExpenseCategories';
      return withData({
        ...data,
        [listKey]: data[listKey].filter(
          (c) => c.toLowerCase() !== action.payload.name.toLowerCase()
        ),
      });
    }

    case 'SAVE_WORKSHEET': {
      const savedSheet: MonthlyWorksheet = {
        ...action.payload.sheet,
        monthKey: action.payload.monthKey,
        updatedAt: new Date().toISOString(),
      };
      const synced = syncSheetDerivedItems(data, savedSheet);
      return withData({
        ...data,
        recurring: synced.recurring,
        budgets: synced.budgets,
        debts: synced.debts,
        worksheets: {
          ...(data.worksheets ?? {}),
          [action.payload.monthKey]: savedSheet,
        },
      });
    }

    case 'UPDATE_WORKSHEET': {
      const current =
        (data.worksheets ?? {})[action.payload.monthKey] ??
        createEmptyWorksheet(action.payload.monthKey);
      const updated = action.payload.updater(current);
      const savedSheet: MonthlyWorksheet = {
        ...updated,
        monthKey: action.payload.monthKey,
        updatedAt: new Date().toISOString(),
      };
      const synced = syncSheetDerivedItems(data, savedSheet);
      return withData({
        ...data,
        recurring: synced.recurring,
        budgets: synced.budgets,
        debts: synced.debts,
        worksheets: {
          ...(data.worksheets ?? {}),
          [action.payload.monthKey]: savedSheet,
        },
      });
    }

    case 'APPLY_PLAID_TO_WORKSHEET': {
      const savedSheet: MonthlyWorksheet = {
        ...action.payload.sheet,
        monthKey: action.payload.monthKey,
        updatedAt: new Date().toISOString(),
      };
      const synced = syncSheetDerivedItems(data, savedSheet);
      return withData({
        ...data,
        transactions: action.payload.transactions,
        recurring: synced.recurring,
        budgets: synced.budgets,
        debts: synced.debts,
        worksheets: {
          ...(data.worksheets ?? {}),
          [action.payload.monthKey]: savedSheet,
        },
      });
    }

    case 'CLEAR_WORKSHEET': {
      const nextWorksheets = { ...(data.worksheets ?? {}) };
      delete nextWorksheets[action.payload];
      return withData({
        ...data,
        worksheets: nextWorksheets,
      });
    }

    case 'IMPORT_BACKUP':
      return withData(action.payload);

    case 'SET_CURRENCY':
      return withData({
        ...data,
        currency: action.payload || 'USD',
      });

    case 'CLEAR_ALL_DATA':
      return withData(createEmptyState(data.currency));

    default:
      return state;
  }
}

export interface PlaidSyncResult {
  addedAccounts: number;
  updatedAccounts: number;
  addedTransactions: number;
  updatedTransactions: number;
}

export type BackupImportResult =
  | {
      ok: true;
      counts: {
        transactions: number;
        accounts: number;
        budgets: number;
        goals: number;
        recurring: number;
        debts: number;
      };
    }
  | { ok: false; error: string };

export interface FinanceContextValue {
  state: FinanceState;
  transactions: Transaction[];
  budgets: Budget[];
  goals: SavingsGoal[];
  recurring: RecurringItem[];
  accounts: FinancialAccount[];
  debts: DebtItem[];
  rules: CategoryRule[];
  customExpenseCategories: string[];
  customIncomeCategories: string[];
  worksheets: Record<string, MonthlyWorksheet>;
  lastPlaidSyncAt?: string;
  lastSavedAt: string | null;
  selectedMonth: string;
  setSelectedMonth: (monthKey: string) => void;
  showPlanned: boolean;
  setShowPlanned: (show: boolean) => void;
  currency: string;
  addTransaction: (input: NewTransactionInput) => Transaction;
  updateTransaction: (id: string, updates: Partial<NewTransactionInput>) => void;
  deleteTransaction: (id: string) => void;
  importTransactions: (items: NewTransactionInput[]) => number;
  upsertBudget: (category: string, limit: number) => void;
  deleteBudget: (id: string) => void;
  addGoal: (input: NewGoalInput) => SavingsGoal;
  updateGoal: (
    id: string,
    updates: Partial<Omit<SavingsGoal, 'id' | 'createdAt'>>
  ) => void;
  deleteGoal: (id: string) => void;
  contributeToGoal: (id: string, amount: number) => void;
  withdrawFromGoal: (id: string, amount: number) => void;
  addRecurring: (input: NewRecurringInput) => RecurringItem;
  updateRecurring: (id: string, updates: Partial<NewRecurringInput>) => void;
  deleteRecurring: (id: string) => void;
  toggleRecurring: (id: string) => void;
  logRecurringAsTransaction: (
    id: string,
    dateOverride?: string
  ) => Transaction | null;
  addAccount: (input: NewAccountInput) => FinancialAccount;
  updateAccount: (id: string, updates: Partial<NewAccountInput>) => void;
  deleteAccount: (id: string) => void;
  syncPlaidData: (
    incomingAccounts: NewAccountInput[],
    incomingTransactions: NewTransactionInput[],
    syncedAt?: string
  ) => PlaidSyncResult;
  disconnectPlaidItem: (itemId: string) => void;
  addDebt: (input: NewDebtInput) => DebtItem;
  updateDebt: (id: string, updates: Partial<NewDebtInput>) => void;
  deleteDebt: (id: string) => void;
  recordDebtPayment: (
    debtId: string,
    amount: number,
    logAsTransaction?: boolean,
    accountId?: string
  ) => Transaction | null;
  addRule: (input: NewCategoryRuleInput) => CategoryRule;
  updateRule: (id: string, updates: Partial<NewCategoryRuleInput>) => void;
  deleteRule: (id: string) => void;
  applyRulesToExistingTransactions: () => number;
  addCustomCategory: (type: TransactionType, name: string) => boolean;
  removeCustomCategory: (type: TransactionType, name: string) => void;
  saveWorksheet: (monthKey: string, sheet: MonthlyWorksheet) => void;
  updateWorksheet: (
    monthKey: string,
    updater: (prev: MonthlyWorksheet) => MonthlyWorksheet
  ) => void;
  copyWorksheetFromMonth: (fromMonthKey: string, toMonthKey: string) => boolean;
  promoteFutureToCurrent: (monthKey: string) => void;
  clearWorksheet: (monthKey: string) => void;
  syncWorksheetToTransactions: (
    monthKey: string
  ) => { added: number; updated: number };
  importBudgetLimitsFromWorksheet: (monthKey: string) => number;
  syncWorksheetDebtsToDebtTracker: (monthKey: string) => number;
  applyPlaidTransactionsToWorksheet: (
    monthKey: string
  ) => { updatedCount: number; addedCount: number };
  exportBackupJSON: () => string;
  importBackupJSON: (jsonString: string) => BackupImportResult;
  setCurrency: (currency: string) => void;
  clearAllData: () => void;
}

const FinanceContext = createContext<FinanceContextValue | undefined>(undefined);

export const FinanceProvider: React.FC<{
  children: React.ReactNode;
  username?: string;
}> = ({ children, username }) => {
  const auth = useContext(AuthContext);
  const effectiveUsername = username ?? auth?.activeUser?.username ?? 'default';
  const fallbackCurrency = auth?.activeUser?.currency ?? 'USD';
  const authDataRevision = auth?.dataRevision ?? 0;
  const storageKey = getUserDataStorageKey(effectiveUsername);

  const [storeState, rawDispatch] = useReducer(
    financeReducer,
    { ownerKey: storageKey, fallbackCurrency },
    (init) => ({
      ownerKey: init.ownerKey,
      data: loadStateForKey(init.ownerKey, init.fallbackCurrency),
    })
  );

  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getMonthKey());
  const selectedMonthRef = useRef<string>(selectedMonth);
  selectedMonthRef.current = selectedMonth;
  const [showPlanned, setShowPlannedState] = useState<boolean>(() =>
    loadShowPlannedFromStorage()
  );

  const setShowPlanned = useCallback((show: boolean) => {
    setShowPlannedState(show);
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(SHOW_PLANNED_STORAGE_KEY, String(show));
      } catch {
        // Ignore storage write errors
      }
    }
  }, []);

  const lastRevisionRef = useRef<number>(authDataRevision);
  const latestStateRef = useRef<InternalStoreState>(storeState);
  if (latestStateRef.current.ownerKey === storeState.ownerKey) {
    latestStateRef.current = storeState;
  }

  const dispatchAndPersist = useCallback(
    (action: FinanceAction) => {
      const next = financeReducer(latestStateRef.current, action);
      latestStateRef.current = next;
      if (next.ownerKey === storageKey) {
        persistStateToStorage(storageKey, next.data);
        setLastSavedAt(new Date().toISOString());
      }
      rawDispatch(action);
    },
    [storageKey]
  );

  useEffect(() => {
    if (
      storeState.ownerKey !== storageKey ||
      authDataRevision !== lastRevisionRef.current
    ) {
      lastRevisionRef.current = authDataRevision;
      const loaded = loadStateForKey(storageKey, fallbackCurrency);
      const next: InternalStoreState = { ownerKey: storageKey, data: loaded };
      latestStateRef.current = next;
      rawDispatch({
        type: 'LOAD_FOR_USER',
        payload: { ownerKey: storageKey, data: loaded },
      });
    }
  }, [storageKey, storeState.ownerKey, fallbackCurrency, authDataRevision]);

  useEffect(() => {
    if (storeState.ownerKey !== storageKey) return;
    persistStateToStorage(storageKey, storeState.data);
  }, [storeState, storageKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleBeforeUnload = () => {
      if (latestStateRef.current.ownerKey === storageKey) {
        persistStateToStorage(storageKey, latestStateRef.current.data);
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [storageKey]);

  const state = storeState.data;

  const addTransaction = useCallback(
    (input: NewTransactionInput): Transaction => {
      const receivedDate = input.receivedDate || input.date;
      const computedAvailable =
        input.type === 'income' && !input.availableDate && input.receivedDate && input.clearingDays !== undefined
          ? calculateAvailableDate(receivedDate, input.clearingDays)
          : input.availableDate;
      const newTx: Transaction = {
        ...input,
        availableDate: computedAvailable,
        amount: Math.abs(Number(input.amount) || 0),
        source: input.source ?? 'manual',
        id: generateId('tx'),
        createdAt: new Date().toISOString(),
      };
      dispatchAndPersist({ type: 'ADD_TRANSACTION', payload: newTx });
      return newTx;
    },
    [dispatchAndPersist]
  );

  const updateTransaction = useCallback(
    (id: string, updates: Partial<NewTransactionInput>) => {
      dispatchAndPersist({
        type: 'UPDATE_TRANSACTION',
        payload: { id, updates },
      });
    },
    [dispatchAndPersist]
  );

  const deleteTransaction = useCallback(
    (id: string) => {
      dispatchAndPersist({ type: 'DELETE_TRANSACTION', payload: id });
    },
    [dispatchAndPersist]
  );

  const importTransactions = useCallback(
    (items: NewTransactionInput[]): number => {
      const now = new Date().toISOString();
      const rules = latestStateRef.current.data.rules;
      const created: Transaction[] = items.map((item, idx) => {
        const ruled = applyCategoryRulesToTransaction(item, rules).tx;
        return {
          ...ruled,
          amount: Math.abs(Number(ruled.amount) || 0),
          source: ruled.source ?? 'csv',
          id: generateId(`imp-${idx}`),
          createdAt: now,
        };
      });
      if (created.length > 0) {
        dispatchAndPersist({ type: 'IMPORT_TRANSACTIONS', payload: created });
      }
      return created.length;
    },
    [dispatchAndPersist]
  );

  const upsertBudget = useCallback(
    (category: string, limit: number) => {
      dispatchAndPersist({ type: 'UPSERT_BUDGET', payload: { category, limit } });
    },
    [dispatchAndPersist]
  );

  const deleteBudget = useCallback(
    (id: string) => {
      dispatchAndPersist({ type: 'DELETE_BUDGET', payload: id });
    },
    [dispatchAndPersist]
  );

  const addGoal = useCallback(
    (input: NewGoalInput): SavingsGoal => {
      const goal: SavingsGoal = {
        ...input,
        targetAmount: Math.max(1, Number(input.targetAmount) || 0),
        currentAmount: Math.max(0, Number(input.currentAmount) || 0),
        id: generateId('goal'),
        createdAt: new Date().toISOString(),
      };
      dispatchAndPersist({ type: 'ADD_GOAL', payload: goal });
      return goal;
    },
    [dispatchAndPersist]
  );

  const updateGoal = useCallback(
    (id: string, updates: Partial<Omit<SavingsGoal, 'id' | 'createdAt'>>) => {
      dispatchAndPersist({ type: 'UPDATE_GOAL', payload: { id, updates } });
    },
    [dispatchAndPersist]
  );

  const deleteGoal = useCallback(
    (id: string) => {
      dispatchAndPersist({ type: 'DELETE_GOAL', payload: id });
    },
    [dispatchAndPersist]
  );

  const contributeToGoal = useCallback(
    (id: string, amount: number) => {
      const valid = Number(amount);
      if (!Number.isFinite(valid) || valid === 0) return;
      dispatchAndPersist({
        type: 'ADJUST_GOAL_AMOUNT',
        payload: { id, delta: valid },
      });
    },
    [dispatchAndPersist]
  );

  const withdrawFromGoal = useCallback(
    (id: string, amount: number) => {
      const valid = Math.abs(Number(amount));
      if (!Number.isFinite(valid) || valid === 0) return;
      dispatchAndPersist({
        type: 'ADJUST_GOAL_AMOUNT',
        payload: { id, delta: -valid },
      });
    },
    [dispatchAndPersist]
  );

  const addRecurring = useCallback(
    (input: NewRecurringInput): RecurringItem => {
      const item: RecurringItem = {
        ...input,
        amount: Math.abs(Number(input.amount) || 0),
        id: generateId('rec'),
      };
      dispatchAndPersist({ type: 'ADD_RECURRING', payload: item });
      return item;
    },
    [dispatchAndPersist]
  );

  const updateRecurring = useCallback(
    (id: string, updates: Partial<NewRecurringInput>) => {
      dispatchAndPersist({ type: 'UPDATE_RECURRING', payload: { id, updates } });
    },
    [dispatchAndPersist]
  );

  const deleteRecurring = useCallback(
    (id: string) => {
      dispatchAndPersist({ type: 'DELETE_RECURRING', payload: id });
    },
    [dispatchAndPersist]
  );

  const toggleRecurring = useCallback(
    (id: string) => {
      dispatchAndPersist({ type: 'TOGGLE_RECURRING', payload: id });
    },
    [dispatchAndPersist]
  );

  const logRecurringAsTransaction = useCallback(
    (id: string, dateOverride?: string): Transaction | null => {
      const target = latestStateRef.current.data.recurring.find(
        (r) => r.id === id
      );
      if (!target) return null;

      const loggedDate = dateOverride || getTodayISO();
      const computedAvailable =
        target.type === 'income'
          ? target.clearingDays !== undefined
            ? calculateAvailableDate(loggedDate, target.clearingDays)
            : target.availableDate || loggedDate
          : undefined;
      const tx: Transaction = {
        id: generateId('tx'),
        type: target.type,
        amount: target.amount,
        category: target.category,
        description: target.name,
        date: loggedDate,
        paymentMethod: target.paymentMethod,
        notes: target.notes || `Regular bill (${target.frequency})`,
        recurringId: target.id,
        sheetItemId: target.sheetItemId,
        depositMethod: target.type === 'income' ? target.depositMethod : undefined,
        receivedDate: target.type === 'income' ? loggedDate : undefined,
        clearingDays: target.type === 'income' ? target.clearingDays : undefined,
        availableDate: computedAvailable,
        source: 'manual',
        createdAt: new Date().toISOString(),
      };
      const nextDueDate = advanceRecurringDate(target.nextDueDate, target.frequency);

      dispatchAndPersist({
        type: 'LOG_RECURRING',
        payload: {
          recurringId: target.id,
          transaction: tx,
          nextDueDate,
          loggedDate,
        },
      });
      return tx;
    },
    [dispatchAndPersist]
  );

  const addAccount = useCallback(
    (input: NewAccountInput): FinancialAccount => {
      const account: FinancialAccount = {
        ...input,
        balance: Number(input.balance) || 0,
        source: input.source ?? 'manual',
        id: generateId('acc'),
        createdAt: new Date().toISOString(),
      };
      dispatchAndPersist({ type: 'ADD_ACCOUNT', payload: account });
      return account;
    },
    [dispatchAndPersist]
  );

  const updateAccount = useCallback(
    (id: string, updates: Partial<NewAccountInput>) => {
      dispatchAndPersist({ type: 'UPDATE_ACCOUNT', payload: { id, updates } });
    },
    [dispatchAndPersist]
  );

  const deleteAccount = useCallback(
    (id: string) => {
      dispatchAndPersist({ type: 'DELETE_ACCOUNT', payload: id });
    },
    [dispatchAndPersist]
  );

  const syncPlaidData = useCallback(
    (
      incomingAccounts: NewAccountInput[],
      incomingTransactions: NewTransactionInput[],
      syncedAt: string = new Date().toISOString()
    ): PlaidSyncResult => {
      const current = latestStateRef.current.data;
      let addedAccounts = 0;
      let updatedAccounts = 0;
      let addedTransactions = 0;
      let updatedTransactions = 0;

      const nextAccounts = [...current.accounts];
      const plaidAccountIdToLocalId = new Map<string, string>();

      for (const acc of nextAccounts) {
        if (acc.plaidAccountId) {
          plaidAccountIdToLocalId.set(acc.plaidAccountId, acc.id);
        }
      }

      for (const inc of incomingAccounts) {
        if (inc.plaidAccountId) {
          const existingIdx = nextAccounts.findIndex(
            (a) => a.plaidAccountId === inc.plaidAccountId
          );
          if (existingIdx !== -1) {
            const existing = nextAccounts[existingIdx];
            nextAccounts[existingIdx] = {
              ...existing,
              ...inc,
              id: existing.id,
              createdAt: existing.createdAt,
              lastSyncedAt: inc.lastSyncedAt ?? syncedAt,
            };
            plaidAccountIdToLocalId.set(inc.plaidAccountId, existing.id);
            updatedAccounts++;
            continue;
          }
        }
        const createdAcc: FinancialAccount = {
          ...inc,
          source: inc.source ?? 'plaid',
          lastSyncedAt: inc.lastSyncedAt ?? syncedAt,
          id: generateId('acc'),
          createdAt: syncedAt,
        };
        if (createdAcc.plaidAccountId) {
          plaidAccountIdToLocalId.set(createdAcc.plaidAccountId, createdAcc.id);
        }
        nextAccounts.unshift(createdAcc);
        addedAccounts++;
      }

      const nextTransactions = [...current.transactions];
      const newTxsToPrepend: Transaction[] = [];
      const activeSheet =
        current.worksheets?.[selectedMonthRef.current] ??
        current.worksheets?.[getMonthKey()];
      const activeSheetOptions = getBudgetSheetOptions(activeSheet);

      for (const rawTxIn of incomingTransactions) {
        const txIn = applyCategoryRulesToTransaction(rawTxIn, current.rules).tx;
        const mappedAccountId =
          (txIn.accountId && plaidAccountIdToLocalId.get(txIn.accountId)) ||
          txIn.accountId;
        const matchedOption = txIn.sheetItemId
          ? undefined
          : matchPlaidTransactionToSheetOption(txIn, activeSheetOptions);
        const resolvedSheetItemId =
          txIn.sheetItemId || matchedOption?.sheetItemId;

        if (txIn.plaidTransactionId) {
          const existingIdx = nextTransactions.findIndex(
            (t) => t.plaidTransactionId === txIn.plaidTransactionId
          );
          if (existingIdx !== -1) {
            const existing = nextTransactions[existingIdx];
            nextTransactions[existingIdx] = {
              ...existing,
              ...txIn,
              sheetItemId: existing.sheetItemId || resolvedSheetItemId,
              amount: Math.abs(Number(txIn.amount) || 0),
              accountId: mappedAccountId,
              source: 'plaid',
              id: existing.id,
              createdAt: existing.createdAt,
            };
            updatedTransactions++;
            continue;
          }
        }

        newTxsToPrepend.push({
          ...txIn,
          sheetItemId: resolvedSheetItemId,
          amount: Math.abs(Number(txIn.amount) || 0),
          accountId: mappedAccountId,
          source: txIn.source ?? 'plaid',
          id: generateId('ptx'),
          createdAt: syncedAt,
        });
        addedTransactions++;
      }

      dispatchAndPersist({
        type: 'SYNC_PLAID_DATA',
        payload: {
          accounts: nextAccounts,
          transactions: [...newTxsToPrepend, ...nextTransactions],
          syncedAt,
        },
      });

      return {
        addedAccounts,
        updatedAccounts,
        addedTransactions,
        updatedTransactions,
      };
    },
    [dispatchAndPersist]
  );

  const disconnectPlaidItem = useCallback(
    (itemId: string) => {
      dispatchAndPersist({ type: 'DISCONNECT_PLAID_ITEM', payload: itemId });
    },
    [dispatchAndPersist]
  );

  const addDebt = useCallback(
    (input: NewDebtInput): DebtItem => {
      const debt: DebtItem = {
        ...input,
        balance: Math.max(0, Number(input.balance) || 0),
        apr: Math.max(0, Number(input.apr) || 0),
        minimumPayment: Math.max(0, Number(input.minimumPayment) || 0),
        id: generateId('debt'),
        createdAt: new Date().toISOString(),
      };
      dispatchAndPersist({ type: 'ADD_DEBT', payload: debt });
      return debt;
    },
    [dispatchAndPersist]
  );

  const updateDebt = useCallback(
    (id: string, updates: Partial<NewDebtInput>) => {
      dispatchAndPersist({
        type: 'UPDATE_DEBT',
        payload: { id, updates, monthKey: selectedMonthRef.current },
      });
    },
    [dispatchAndPersist]
  );

  const deleteDebt = useCallback(
    (id: string) => {
      dispatchAndPersist({ type: 'DELETE_DEBT', payload: id });
    },
    [dispatchAndPersist]
  );

  const recordDebtPayment = useCallback(
    (
      debtId: string,
      amount: number,
      logAsTransaction = true,
      accountId?: string
    ): Transaction | null => {
      const current = latestStateRef.current.data;
      const target = current.debts.find((d) => d.id === debtId);
      const safeAmount = Math.abs(Number(amount) || 0);
      if (!target || safeAmount <= 0) return null;

      let tx: Transaction | undefined;
      if (logAsTransaction) {
        const linkedAcc = accountId
          ? current.accounts.find((a) => a.id === accountId)
          : undefined;
        tx = {
          id: generateId('tx'),
          type: 'expense',
          amount: safeAmount,
          category: 'Other',
          description: `Debt Payment: ${target.name}`,
          date: getTodayISO(),
          paymentMethod: linkedAcc ? linkedAcc.name : 'Bank Transfer',
          accountId,
          notes: target.lender ? `Lender: ${target.lender}` : 'Debt payment',
          source: 'manual',
          createdAt: new Date().toISOString(),
        };
      }

      dispatchAndPersist({
        type: 'RECORD_DEBT_PAYMENT',
        payload: { debtId, amount: safeAmount, transaction: tx },
      });

      return tx ?? null;
    },
    [dispatchAndPersist]
  );

  const addRule = useCallback(
    (input: NewCategoryRuleInput): CategoryRule => {
      const rule: CategoryRule = {
        ...input,
        matchText: input.matchText.trim(),
        tags: (input.tags ?? []).map((t) => t.trim()).filter(Boolean),
        id: generateId('rule'),
        createdAt: new Date().toISOString(),
      };
      dispatchAndPersist({ type: 'ADD_RULE', payload: rule });
      return rule;
    },
    [dispatchAndPersist]
  );

  const updateRule = useCallback(
    (id: string, updates: Partial<NewCategoryRuleInput>) => {
      dispatchAndPersist({ type: 'UPDATE_RULE', payload: { id, updates } });
    },
    [dispatchAndPersist]
  );

  const deleteRule = useCallback(
    (id: string) => {
      dispatchAndPersist({ type: 'DELETE_RULE', payload: id });
    },
    [dispatchAndPersist]
  );

  const applyRulesToExistingTransactions = useCallback((): number => {
    const current = latestStateRef.current.data;
    let changedCount = 0;
    const nextTransactions = current.transactions.map((tx) => {
      const res = applyCategoryRulesToTransaction(tx, current.rules);
      if (res.changed) {
        changedCount++;
        return res.tx;
      }
      return tx;
    });
    if (changedCount > 0) {
      dispatchAndPersist({
        type: 'REPLACE_TRANSACTIONS',
        payload: nextTransactions,
      });
    }
    return changedCount;
  }, [dispatchAndPersist]);

  const addCustomCategory = useCallback(
    (type: TransactionType, name: string): boolean => {
      const trimmed = name.trim();
      if (!trimmed) return false;
      const current = latestStateRef.current.data;
      const existing =
        type === 'income'
          ? current.customIncomeCategories
          : current.customExpenseCategories;
      if (existing.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
        return false;
      }
      dispatchAndPersist({
        type: 'ADD_CUSTOM_CATEGORY',
        payload: { txType: type, name: trimmed },
      });
      return true;
    },
    [dispatchAndPersist]
  );

  const removeCustomCategory = useCallback(
    (type: TransactionType, name: string) => {
      dispatchAndPersist({
        type: 'REMOVE_CUSTOM_CATEGORY',
        payload: { txType: type, name },
      });
    },
    [dispatchAndPersist]
  );

  const saveWorksheet = useCallback(
    (monthKey: string, sheet: MonthlyWorksheet) => {
      dispatchAndPersist({ type: 'SAVE_WORKSHEET', payload: { monthKey, sheet } });
    },
    [dispatchAndPersist]
  );

  const updateWorksheet = useCallback(
    (monthKey: string, updater: (prev: MonthlyWorksheet) => MonthlyWorksheet) => {
      dispatchAndPersist({
        type: 'UPDATE_WORKSHEET',
        payload: { monthKey, updater },
      });
    },
    [dispatchAndPersist]
  );

  const copyWorksheetFromMonth = useCallback(
    (fromMonthKey: string, toMonthKey: string): boolean => {
      const source = (latestStateRef.current.data.worksheets ?? {})[fromMonthKey];
      if (!source) return false;
      const cloned = cloneWorksheetForMonth(source, toMonthKey);
      dispatchAndPersist({
        type: 'SAVE_WORKSHEET',
        payload: { monthKey: toMonthKey, sheet: cloned },
      });
      return true;
    },
    [dispatchAndPersist]
  );

  const promoteFutureToCurrent = useCallback(
    (monthKey: string) => {
      dispatchAndPersist({
        type: 'UPDATE_WORKSHEET',
        payload: {
          monthKey,
          updater: (prev) => promoteSheetFutureValues(prev),
        },
      });
    },
    [dispatchAndPersist]
  );

  const clearWorksheet = useCallback(
    (monthKey: string) => {
      dispatchAndPersist({ type: 'CLEAR_WORKSHEET', payload: monthKey });
    },
    [dispatchAndPersist]
  );

  const syncWorksheetToTransactions = useCallback(
    (monthKey: string): { added: number; updated: number } => {
      const current = latestStateRef.current.data;
      const sheet = current.worksheets?.[monthKey];
      if (!sheet) return { added: 0, updated: 0 };

      const desiredItems: Array<{
        sheetItemId: string;
        type: TransactionType;
        amount: number;
        category: string;
        description: string;
        date?: string;
        depositMethod?: Transaction['depositMethod'];
        receivedDate?: string;
        clearingDays?: number;
        availableDate?: string;
      }> = [];

      for (const src of sheet.incomeSources) {
        const amount = resolveIncomeSourceAmount(src, sheet.earningsGrids);
        if (amount > 0) {
          const receivedDate = src.receivedDate;
          const availableDate =
            src.availableDate ||
            (receivedDate && src.clearingDays !== undefined
              ? calculateAvailableDate(receivedDate, src.clearingDays)
              : receivedDate);
          desiredItems.push({
            sheetItemId: `sheet-inc:${src.id}`,
            type: 'income',
            amount,
            category: 'Salary',
            description: src.name || 'Budget Sheet Income',
            date:
              receivedDate && receivedDate.startsWith(monthKey)
                ? receivedDate
                : `${monthKey}-01`,
            depositMethod: src.depositMethod,
            receivedDate,
            clearingDays: src.clearingDays,
            availableDate,
          });
        }
      }

      for (const { item, topParentName } of collectLeafItems(sheet.expenses)) {
        const amount = Number(item.current) || 0;
        if (amount > 0) {
          desiredItems.push({
            sheetItemId: `sheet-exp:${item.id}`,
            type: 'expense',
            amount,
            category: item.name.trim() || topParentName.trim() || 'Other',
            description:
              topParentName && topParentName !== item.name
                ? `${topParentName}: ${item.name}`
                : item.name,
          });
        }
      }

      for (const { item } of collectLeafItems(sheet.debts)) {
        const amount = Number(item.current) || 0;
        if (amount > 0) {
          desiredItems.push({
            sheetItemId: `sheet-debt:${item.id}`,
            type: 'expense',
            amount,
            category: 'Debts',
            description: item.name || 'Debt Payment',
          });
        }
      }

      const taxes = Number(sheet.taxesCurrent) || 0;
      if (taxes > 0) {
        desiredItems.push({
          sheetItemId: 'sheet-taxes',
          type: 'expense',
          amount: taxes,
          category: 'Taxes',
          description: 'Taxes (Budget Sheet)',
        });
      }

      const nextTxs = [...current.transactions];
      const newTxs: Transaction[] = [];
      let added = 0;
      let updated = 0;
      const now = new Date().toISOString();

      for (const item of desiredItems) {
        const idx = nextTxs.findIndex(
          (t) =>
            t.sheetItemId === item.sheetItemId && t.date.slice(0, 7) === monthKey
        );
        if (idx !== -1) {
          nextTxs[idx] = {
            ...nextTxs[idx],
            type: item.type,
            amount: item.amount,
            category: item.category,
            description: item.description,
            date: item.date ?? nextTxs[idx].date,
            depositMethod: item.depositMethod,
            receivedDate: item.receivedDate,
            clearingDays: item.clearingDays,
            availableDate: item.availableDate,
            source: 'sheet',
          };
          updated++;
        } else {
          newTxs.push({
            id: generateId('stx'),
            type: item.type,
            amount: item.amount,
            category: item.category,
            description: item.description,
            date: item.date ?? `${monthKey}-01`,
            paymentMethod: 'Checking',
            sheetItemId: item.sheetItemId,
            depositMethod: item.depositMethod,
            receivedDate: item.receivedDate,
            clearingDays: item.clearingDays,
            availableDate: item.availableDate,
            source: 'sheet',
            notes: 'Copied from Budget Sheet',
            createdAt: now,
          });
          added++;
        }
      }

      if (added > 0 || updated > 0) {
        dispatchAndPersist({
          type: 'REPLACE_TRANSACTIONS',
          payload: [...newTxs, ...nextTxs],
        });
      }
      return { added, updated };
    },
    [dispatchAndPersist]
  );

  const importBudgetLimitsFromWorksheet = useCallback(
    (monthKey: string): number => {
      const sheet = latestStateRef.current.data.worksheets?.[monthKey];
      if (!sheet) return 0;
      let count = 0;
      for (const item of sheet.expenses) {
        const totals = computeLineItemTotals(item);
        const limit = totals.future > 0 ? totals.future : totals.current;
        if (limit > 0 && item.name.trim()) {
          dispatchAndPersist({
            type: 'UPSERT_BUDGET',
            payload: { category: item.name.trim(), limit },
          });
          count++;
        }
      }
      return count;
    },
    [dispatchAndPersist]
  );

  const syncWorksheetDebtsToDebtTracker = useCallback(
    (monthKey: string): number => {
      const current = latestStateRef.current.data;
      const sheet = current.worksheets?.[monthKey];
      if (!sheet) return 0;

      let count = 0;
      for (const { item } of collectLeafItems(sheet.debts)) {
        const payment = item.current > 0 ? item.current : item.future;
        if (payment <= 0 || !item.name.trim()) continue;
        const existing = current.debts.find(
          (d) => d.name.toLowerCase() === item.name.trim().toLowerCase()
        );
        if (existing) {
          dispatchAndPersist({
            type: 'UPDATE_DEBT',
            payload: {
              id: existing.id,
              updates: { minimumPayment: payment },
            },
          });
        } else {
          dispatchAndPersist({
            type: 'ADD_DEBT',
            payload: {
              id: generateId('debt'),
              name: item.name.trim(),
              balance: payment,
              apr: 0,
              minimumPayment: payment,
              createdAt: new Date().toISOString(),
            },
          });
        }
        count++;
      }
      return count;
    },
    [dispatchAndPersist]
  );

  const applyPlaidTransactionsToWorksheet = useCallback(
    (monthKey: string): { updatedCount: number; addedCount: number } => {
      const current = latestStateRef.current.data;
      const monthPlaidTxs = current.transactions.filter(
        (tx) => tx.source === 'plaid' && getMonthKey(tx.date) === monthKey
      );
      if (monthPlaidTxs.length === 0) {
        return { updatedCount: 0, addedCount: 0 };
      }

      const baseSheet =
        current.worksheets?.[monthKey] ?? createEmptyWorksheet(monthKey);
      const options = getBudgetSheetOptions(baseSheet);
      const optionById = new Map(options.map((opt) => [opt.sheetItemId, opt]));

      const matchedTotals = new Map<string, number>();
      const txAssignedId = new Map<string, string>();
      const unmatchedGroups = new Map<
        string,
        {
          name: string;
          type: TransactionType;
          amount: number;
          txIds: string[];
        }
      >();

      for (const tx of monthPlaidTxs) {
        const normalizedExisting = tx.sheetItemId
          ? tx.sheetItemId.replace(/^sheet-/, '')
          : '';
        const directMatch = normalizedExisting
          ? optionById.get(normalizedExisting)
          : undefined;
        const matched =
          directMatch ?? matchPlaidTransactionToSheetOption(tx, options);

        if (matched) {
          matchedTotals.set(
            matched.sheetItemId,
            Number(
              ((matchedTotals.get(matched.sheetItemId) ?? 0) + tx.amount).toFixed(
                2
              )
            )
          );
          txAssignedId.set(tx.id, matched.sheetItemId);
        } else {
          const label =
            (tx.merchantName || tx.description || tx.category || '').trim() ||
            (tx.type === 'income' ? 'Bank Deposit' : 'Bank Expense');
          const key = `${tx.type}:${label.toLowerCase()}`;
          const prevGroup = unmatchedGroups.get(key);
          if (prevGroup) {
            prevGroup.amount = Number((prevGroup.amount + tx.amount).toFixed(2));
            prevGroup.txIds.push(tx.id);
          } else {
            unmatchedGroups.set(key, {
              name: label,
              type: tx.type,
              amount: Number(tx.amount.toFixed(2)),
              txIds: [tx.id],
            });
          }
        }
      }

      let updatedCount = 0;
      let addedCount = 0;

      const nextIncomeSources = baseSheet.incomeSources.map((src) => {
        const total = matchedTotals.get(`inc:${src.id}`);
        if (total === undefined) return src;
        updatedCount++;
        return {
          ...src,
          amount: total,
        };
      });

      const updateExpenseNodes = (items: SheetLineItem[]): SheetLineItem[] =>
        items.map((item) => {
          if (item.children && item.children.length > 0) {
            return {
              ...item,
              children: updateExpenseNodes(item.children),
            };
          }
          const total = matchedTotals.get(`exp:${item.id}`);
          if (total === undefined) return item;
          updatedCount++;
          return {
            ...item,
            current: total,
          };
        });

      const nextExpenses = updateExpenseNodes(baseSheet.expenses);

      for (const group of unmatchedGroups.values()) {
        if (group.type === 'income') {
          const newId = generateId('inc');
          nextIncomeSources.push({
            id: newId,
            name: group.name,
            amount: group.amount,
          });
          for (const txId of group.txIds) {
            txAssignedId.set(txId, `inc:${newId}`);
          }
          addedCount++;
        } else {
          const newId = generateId('item');
          nextExpenses.push({
            id: newId,
            name: group.name,
            current: group.amount,
            future: group.amount,
          });
          for (const txId of group.txIds) {
            txAssignedId.set(txId, `exp:${newId}`);
          }
          addedCount++;
        }
      }

      const nextSheet: MonthlyWorksheet = {
        ...baseSheet,
        incomeSources: nextIncomeSources,
        expenses: nextExpenses,
        updatedAt: new Date().toISOString(),
      };

      const nextTransactions = current.transactions.map((tx) => {
        const assigned = txAssignedId.get(tx.id);
        return assigned && tx.sheetItemId !== assigned
          ? { ...tx, sheetItemId: assigned }
          : tx;
      });

      dispatchAndPersist({
        type: 'APPLY_PLAID_TO_WORKSHEET',
        payload: {
          monthKey,
          sheet: nextSheet,
          transactions: nextTransactions,
        },
      });

      return { updatedCount, addedCount };
    },
    [dispatchAndPersist]
  );

  const exportBackupJSON = useCallback((): string => {
    return JSON.stringify(
      {
        app: 'VerdeLedger',
        version: 2,
        username: effectiveUsername,
        exportedAt: new Date().toISOString(),
        state: latestStateRef.current.data,
      },
      null,
      2
    );
  }, [effectiveUsername]);

  const importBackupJSON = useCallback(
    (jsonString: string): BackupImportResult => {
      try {
        const parsed: unknown = JSON.parse(jsonString);
        if (!parsed || typeof parsed !== 'object') {
          return { ok: false, error: 'Invalid backup JSON structure.' };
        }
        const obj = parsed as Record<string, unknown>;
        const candidateState =
          obj.state && typeof obj.state === 'object'
            ? obj.state
            : obj.data && typeof obj.data === 'object'
            ? obj.data
            : obj;
        const normalized = normalizeLoadedState(
          candidateState,
          latestStateRef.current.data.currency
        );
        if (!normalized) {
          return {
            ok: false,
            error: 'Backup file does not contain valid VerdeLedger financial data.',
          };
        }
        dispatchAndPersist({ type: 'IMPORT_BACKUP', payload: normalized });
        return {
          ok: true,
          counts: {
            transactions: normalized.transactions.length,
            accounts: normalized.accounts.length,
            budgets: normalized.budgets.length,
            goals: normalized.goals.length,
            recurring: normalized.recurring.length,
            debts: normalized.debts.length,
          },
        };
      } catch {
        return { ok: false, error: 'Could not parse JSON backup file.' };
      }
    },
    [dispatchAndPersist]
  );

  const setCurrency = useCallback(
    (currency: string) => {
      dispatchAndPersist({ type: 'SET_CURRENCY', payload: currency });
    },
    [dispatchAndPersist]
  );

  const clearAllData = useCallback(() => {
    dispatchAndPersist({ type: 'CLEAR_ALL_DATA' });
  }, [dispatchAndPersist]);

  const value = useMemo<FinanceContextValue>(
    () => ({
      state,
      transactions: state.transactions,
      budgets: state.budgets,
      goals: state.goals,
      recurring: state.recurring,
      accounts: state.accounts,
      debts: state.debts,
      rules: state.rules,
      customExpenseCategories: state.customExpenseCategories,
      customIncomeCategories: state.customIncomeCategories,
      worksheets: state.worksheets ?? {},
      lastPlaidSyncAt: state.lastPlaidSyncAt,
      lastSavedAt,
      selectedMonth,
      setSelectedMonth,
      showPlanned,
      setShowPlanned,
      currency: state.currency,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      importTransactions,
      upsertBudget,
      deleteBudget,
      addGoal,
      updateGoal,
      deleteGoal,
      contributeToGoal,
      withdrawFromGoal,
      addRecurring,
      updateRecurring,
      deleteRecurring,
      toggleRecurring,
      logRecurringAsTransaction,
      addAccount,
      updateAccount,
      deleteAccount,
      syncPlaidData,
      disconnectPlaidItem,
      addDebt,
      updateDebt,
      deleteDebt,
      recordDebtPayment,
      addRule,
      updateRule,
      deleteRule,
      applyRulesToExistingTransactions,
      addCustomCategory,
      removeCustomCategory,
      saveWorksheet,
      updateWorksheet,
      copyWorksheetFromMonth,
      promoteFutureToCurrent,
      clearWorksheet,
      syncWorksheetToTransactions,
      importBudgetLimitsFromWorksheet,
      syncWorksheetDebtsToDebtTracker,
      applyPlaidTransactionsToWorksheet,
      exportBackupJSON,
      importBackupJSON,
      setCurrency,
      clearAllData,
    }),
    [
      state,
      lastSavedAt,
      selectedMonth,
      showPlanned,
      setShowPlanned,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      importTransactions,
      upsertBudget,
      deleteBudget,
      addGoal,
      updateGoal,
      deleteGoal,
      contributeToGoal,
      withdrawFromGoal,
      addRecurring,
      updateRecurring,
      deleteRecurring,
      toggleRecurring,
      logRecurringAsTransaction,
      addAccount,
      updateAccount,
      deleteAccount,
      syncPlaidData,
      disconnectPlaidItem,
      addDebt,
      updateDebt,
      deleteDebt,
      recordDebtPayment,
      addRule,
      updateRule,
      deleteRule,
      applyRulesToExistingTransactions,
      addCustomCategory,
      removeCustomCategory,
      saveWorksheet,
      updateWorksheet,
      copyWorksheetFromMonth,
      promoteFutureToCurrent,
      clearWorksheet,
      syncWorksheetToTransactions,
      importBudgetLimitsFromWorksheet,
      syncWorksheetDebtsToDebtTracker,
      applyPlaidTransactionsToWorksheet,
      exportBackupJSON,
      importBackupJSON,
      setCurrency,
      clearAllData,
    ]
  );

  return (
    <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>
  );
};

export function useFinance(): FinanceContextValue {
  const ctx = useContext(FinanceContext);
  if (!ctx) {
    throw new Error('useFinance must be used within a FinanceProvider');
  }
  return ctx;
}
