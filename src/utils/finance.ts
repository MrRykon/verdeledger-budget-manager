import type {
  Breakdown503020,
  Budget,
  BudgetProgress,
  BudgetSheetEntryOption,
  BudgetStatus,
  CashAvailabilitySummary,
  CashFlowEvent,
  CashFlowForecast,
  CategoryBreakdownItem,
  CategoryRule,
  DebtItem,
  DebtPayoffItemSummary,
  DebtPayoffPlan,
  DebtPayoffStrategy,
  DepositMethod,
  FinanceState,
  FinancialAccount,
  FinancialHealthScore,
  FinancialInsight,
  HealthScoreFactor,
  MonthlySummary,
  NetWorthSummary,
  PendingCheckItem,
  RecurringFrequency,
  RecurringItem,
  SavingsGoal,
  SheetLineItem,
  Transaction,
  TransactionFilterOptions,
  TransactionType,
  UnifiedEntry,
  UnifiedMonthSummary,
  UserProfile,
} from '../types/finance';
import {
  formatCurrency,
  formatMonthLabel,
  getMonthKey,
  getTodayISO,
} from './format';
import { resolveIncomeSourceAmount } from './worksheet';

export const EXPENSE_CATEGORIES = [
  'Housing',
  'Groceries',
  'Dining',
  'Utilities',
  'Transportation',
  'Healthcare',
  'Entertainment',
  'Shopping',
  'Travel',
  'Education',
  'Subscriptions',
  'Other',
] as const;

export const INCOME_CATEGORIES = [
  'Salary',
  'Freelance',
  'Investments',
  'Bonus',
  'Gifts',
  'Refunds',
  'Other',
] as const;

export const ALL_CATEGORIES = Array.from(
  new Set([...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES])
);

export const PAYMENT_METHODS = [
  'Checking',
  'Credit Card',
  'Debit Card',
  'Bank Transfer',
  'Digital Wallet',
  'Cash',
] as const;

export const DEPOSIT_METHOD_OPTIONS: ReadonlyArray<{
  value: DepositMethod;
  label: string;
  defaultClearingDays: number;
}> = [
  { value: 'direct_deposit', label: 'Direct Deposit', defaultClearingDays: 0 },
  { value: 'paper_check', label: 'Paper Check', defaultClearingDays: 2 },
  { value: 'mobile_check', label: 'Mobile Check Deposit', defaultClearingDays: 1 },
  { value: 'bank_transfer', label: 'Bank Transfer (ACH)', defaultClearingDays: 2 },
  { value: 'cash', label: 'Cash', defaultClearingDays: 0 },
];

export function getDefaultClearingDays(method?: DepositMethod): number {
  const found = DEPOSIT_METHOD_OPTIONS.find((opt) => opt.value === method);
  return found ? found.defaultClearingDays : 0;
}

export function getDepositMethodLabel(method?: DepositMethod): string {
  const found = DEPOSIT_METHOD_OPTIONS.find((opt) => opt.value === method);
  return found ? found.label : 'Direct Deposit';
}

export function calculateAvailableDate(
  receivedDate: string,
  clearingDays: number,
  businessDaysOnly = true
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((receivedDate || '').trim());
  if (!match) {
    return receivedDate || getTodayISO();
  }
  const safeDays = Math.max(0, Math.floor(Number(clearingDays) || 0));
  if (safeDays === 0) {
    return match[0];
  }

  const cursor = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3])
  );

  let remaining = safeDays;
  while (remaining > 0) {
    cursor.setDate(cursor.getDate() + 1);
    const dayOfWeek = cursor.getDay();
    if (!businessDaysOnly || (dayOfWeek !== 0 && dayOfWeek !== 6)) {
      remaining--;
    }
  }

  const y = cursor.getFullYear();
  const m = String(cursor.getMonth() + 1).padStart(2, '0');
  const d = String(cursor.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isIncomeAvailable(
  item: { date?: string; receivedDate?: string; availableDate?: string },
  asOfDate: string = getTodayISO()
): boolean {
  const effectiveDate = item.availableDate || item.receivedDate || item.date;
  if (!effectiveDate) return true;
  return effectiveDate <= asOfDate;
}

export const NEEDS_CATEGORIES = new Set<string>([
  'Housing',
  'Groceries',
  'Utilities',
  'Transportation',
  'Healthcare',
  'Education',
]);

export const CATEGORY_COLORS: Record<string, string> = {
  Housing: '#0f766e',
  Groceries: '#10b981',
  Dining: '#f59e0b',
  Utilities: '#0284c7',
  Transportation: '#6366f1',
  Healthcare: '#ec4899',
  Entertainment: '#8b5cf6',
  Shopping: '#f97316',
  Travel: '#14b8a6',
  Education: '#3b82f6',
  Subscriptions: '#a855f7',
  Salary: '#059669',
  Freelance: '#0d9488',
  Investments: '#2563eb',
  Bonus: '#16a34a',
  Gifts: '#db2777',
  Refunds: '#65a30d',
  Other: '#64748b',
};

export function getExpenseCategories(
  customExpenseCategories: string[] = []
): string[] {
  const merged: string[] = [...EXPENSE_CATEGORIES];
  for (const cat of customExpenseCategories) {
    const trimmed = cat.trim();
    if (
      trimmed &&
      !merged.some((c) => c.toLowerCase() === trimmed.toLowerCase())
    ) {
      merged.push(trimmed);
    }
  }
  return merged;
}

export function getIncomeCategories(
  customIncomeCategories: string[] = []
): string[] {
  const merged: string[] = [...INCOME_CATEGORIES];
  for (const cat of customIncomeCategories) {
    const trimmed = cat.trim();
    if (
      trimmed &&
      !merged.some((c) => c.toLowerCase() === trimmed.toLowerCase())
    ) {
      merged.push(trimmed);
    }
  }
  return merged;
}

export function getCategoryColor(category: string): string {
  return CATEGORY_COLORS[category] ?? '#64748b';
}

export function getTransactionSlices(
  tx: Transaction
): Array<{ category: string; amount: number }> {
  if (!tx.splits || tx.splits.length === 0) {
    return [{ category: tx.category, amount: tx.amount }];
  }
  const slices: Array<{ category: string; amount: number }> = [];
  let splitTotal = 0;
  for (const split of tx.splits) {
    const amt = Math.max(0, Number(split.amount) || 0);
    if (amt <= 0) continue;
    slices.push({
      category: split.category || tx.category,
      amount: amt,
    });
    splitTotal += amt;
  }
  if (slices.length === 0) {
    return [{ category: tx.category, amount: tx.amount }];
  }
  const remainder = tx.amount - splitTotal;
  if (remainder > 0.005) {
    slices.push({ category: tx.category, amount: Number(remainder.toFixed(2)) });
  }
  return slices;
}

export function matchCategoryRule(
  tx: Pick<Transaction, 'description' | 'merchantName' | 'type'>,
  rules: CategoryRule[]
): CategoryRule | null {
  const desc = (tx.description ?? '').toLowerCase();
  const merchant = (tx.merchantName ?? '').toLowerCase();

  for (const rule of rules) {
    if (!rule.enabled) continue;
    const needle = rule.matchText.trim().toLowerCase();
    if (!needle) continue;
    if (rule.type && rule.type !== tx.type) continue;

    if (rule.matchField === 'description' && desc.includes(needle)) {
      return rule;
    }
    if (rule.matchField === 'merchant' && merchant.includes(needle)) {
      return rule;
    }
    if (
      rule.matchField === 'any' &&
      (desc.includes(needle) || merchant.includes(needle))
    ) {
      return rule;
    }
  }
  return null;
}

export function applyCategoryRulesToTransaction<
  T extends Pick<
    Transaction,
    'description' | 'merchantName' | 'type' | 'category' | 'tags'
  >
>(tx: T, rules: CategoryRule[]): { tx: T; changed: boolean } {
  const matched = matchCategoryRule(tx, rules);
  if (!matched) {
    return { tx, changed: false };
  }

  const nextCategory = matched.category || tx.category;
  const existingTags = tx.tags ?? [];
  const ruleTags = (matched.tags ?? []).map((t) => t.trim()).filter(Boolean);
  const mergedTags = Array.from(new Set([...existingTags, ...ruleTags]));

  const categoryChanged = nextCategory !== tx.category;
  const tagsChanged =
    mergedTags.length !== existingTags.length ||
    mergedTags.some((tag, i) => tag !== existingTags[i]);

  if (!categoryChanged && !tagsChanged) {
    return { tx, changed: false };
  }

  return {
    tx: {
      ...tx,
      category: nextCategory,
      tags: mergedTags.length > 0 ? mergedTags : undefined,
    },
    changed: true,
  };
}

export function getRecentMonthKeys(
  count: number,
  refMonthKey: string = getMonthKey()
): string[] {
  const safeCount = Math.max(1, Math.floor(count));
  const match = /^(\d{4})-(\d{2})$/.exec(refMonthKey);
  const baseYear = match ? Number(match[1]) : new Date().getFullYear();
  const baseMonth = match ? Number(match[2]) - 1 : new Date().getMonth();

  const keys: string[] = [];
  for (let i = safeCount - 1; i >= 0; i--) {
    const d = new Date(baseYear, baseMonth - i, 1);
    keys.push(getMonthKey(d));
  }
  return keys;
}

export function filterTransactionsByMonth(
  transactions: Transaction[],
  monthKey: string
): Transaction[] {
  if (!monthKey || monthKey === 'all') return transactions;
  return transactions.filter((tx) => tx.date.slice(0, 7) === monthKey);
}

export function filterAndSortTransactions(
  transactions: Transaction[],
  options: TransactionFilterOptions = {}
): Transaction[] {
  const {
    search = '',
    type = 'all',
    category = 'all',
    tag = 'all',
    monthKey = 'all',
    sortBy = 'date-desc',
  } = options;

  const query = search.trim().toLowerCase();

  const filtered = transactions.filter((tx) => {
    if (type !== 'all' && tx.type !== type) return false;
    if (category && category !== 'all') {
      const slices = getTransactionSlices(tx);
      const matchesCat =
        tx.category === category || slices.some((s) => s.category === category);
      if (!matchesCat) return false;
    }
    if (tag && tag !== 'all') {
      const txTags = tx.tags ?? [];
      if (!txTags.some((t) => t.toLowerCase() === tag.toLowerCase())) {
        return false;
      }
    }
    if (monthKey && monthKey !== 'all' && tx.date.slice(0, 7) !== monthKey) {
      return false;
    }
    if (query) {
      const haystack = [
        tx.description,
        tx.merchantName ?? '',
        tx.category,
        tx.paymentMethod,
        tx.notes ?? '',
        tx.location ?? '',
        ...(tx.tags ?? []),
        ...(tx.splits?.map((s) => s.category) ?? []),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    switch (sortBy) {
      case 'date-asc':
        return a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt);
      case 'amount-desc':
        return b.amount - a.amount || b.date.localeCompare(a.date);
      case 'amount-asc':
        return a.amount - b.amount || b.date.localeCompare(a.date);
      case 'date-desc':
      default:
        return b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt);
    }
  });
}

export function calculateMonthlySummary(
  transactions: Transaction[],
  monthKey: string
): MonthlySummary {
  const monthTxs = filterTransactionsByMonth(transactions, monthKey);
  let income = 0;
  let expenses = 0;

  for (const tx of monthTxs) {
    if (tx.type === 'income') {
      income += tx.amount;
    } else if (tx.type === 'expense') {
      expenses += tx.amount;
    }
  }

  const netCashFlow = income - expenses;
  const savingsRate = income > 0 ? (netCashFlow / income) * 100 : 0;

  return {
    monthKey,
    income,
    expenses,
    netCashFlow,
    savingsRate,
    transactionCount: monthTxs.length,
  };
}

export function calculateMonthlyTrends(
  transactions: Transaction[],
  months = 6,
  refMonthKey: string = getMonthKey()
): MonthlySummary[] {
  const keys = getRecentMonthKeys(months, refMonthKey);
  return keys.map((key) => calculateMonthlySummary(transactions, key));
}

export function calculateCategoryBreakdown(
  transactions: Transaction[],
  type: TransactionType = 'expense',
  monthKey?: string
): CategoryBreakdownItem[] {
  const scoped = monthKey
    ? filterTransactionsByMonth(transactions, monthKey)
    : transactions;

  const totals = new Map<string, { amount: number; txIds: Set<string> }>();
  let grandTotal = 0;

  for (const tx of scoped) {
    if (tx.type !== type) continue;
    const slices = getTransactionSlices(tx);
    for (const slice of slices) {
      grandTotal += slice.amount;
      const prev = totals.get(slice.category) ?? {
        amount: 0,
        txIds: new Set<string>(),
      };
      prev.amount += slice.amount;
      prev.txIds.add(tx.id);
      totals.set(slice.category, prev);
    }
  }

  return Array.from(totals.entries())
    .map(([category, data]) => ({
      category,
      amount: Number(data.amount.toFixed(2)),
      percentage: grandTotal > 0 ? (data.amount / grandTotal) * 100 : 0,
      count: data.txIds.size,
      color: getCategoryColor(category),
    }))
    .sort((a, b) => b.amount - a.amount);
}

export function calculateBudgetProgress(
  budgets: Budget[],
  transactions: Transaction[],
  monthKey: string
): BudgetProgress[] {
  const monthExpenses = filterTransactionsByMonth(transactions, monthKey).filter(
    (tx) => tx.type === 'expense'
  );

  const spentByCategory = new Map<string, number>();
  for (const tx of monthExpenses) {
    for (const slice of getTransactionSlices(tx)) {
      spentByCategory.set(
        slice.category,
        (spentByCategory.get(slice.category) ?? 0) + slice.amount
      );
    }
  }

  return budgets
    .map((budget) => {
      const spent = Number((spentByCategory.get(budget.category) ?? 0).toFixed(2));
      const limit = Math.max(0, budget.limit);
      const remaining = Number((limit - spent).toFixed(2));

      let percentage = 0;
      if (limit > 0) {
        percentage = (spent / limit) * 100;
      } else if (spent > 0) {
        percentage = 100;
      }

      let status: BudgetStatus = 'ok';
      if ((limit > 0 && percentage > 100) || (limit === 0 && spent > 0)) {
        status = 'exceeded';
      } else if (limit > 0 && percentage >= 80) {
        status = 'warning';
      }

      return {
        budget,
        spent,
        remaining,
        percentage,
        status,
      };
    })
    .sort((a, b) => b.percentage - a.percentage);
}

export function getBudgetAlerts(progressList: BudgetProgress[]): BudgetProgress[] {
  return progressList
    .filter((item) => item.status === 'warning' || item.status === 'exceeded')
    .sort((a, b) => b.percentage - a.percentage);
}

export function calculateGoalProgress(
  goal: SavingsGoal,
  refDate: Date = new Date()
): {
  percentage: number;
  remaining: number;
  isCompleted: boolean;
  daysRemaining: number | null;
} {
  const target = Math.max(0, goal.targetAmount);
  const current = Math.max(0, goal.currentAmount);
  const remaining = Math.max(0, target - current);
  const percentage =
    target > 0 ? Math.min(100, (current / target) * 100) : current > 0 ? 100 : 0;
  const isCompleted = target > 0 ? current >= target : false;

  let daysRemaining: number | null = null;
  if (goal.deadline) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(goal.deadline);
    if (match) {
      const deadlineDate = new Date(
        Number(match[1]),
        Number(match[2]) - 1,
        Number(match[3])
      );
      const todayMidnight = new Date(
        refDate.getFullYear(),
        refDate.getMonth(),
        refDate.getDate()
      );
      const diffMs = deadlineDate.getTime() - todayMidnight.getTime();
      daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
    }
  }

  return {
    percentage,
    remaining,
    isCompleted,
    daysRemaining,
  };
}

export function advanceRecurringDate(
  dateStr: string,
  frequency: RecurringFrequency
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const base = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date();

  const year = base.getFullYear();
  const month = base.getMonth();
  const day = base.getDate();

  let next: Date;
  switch (frequency) {
    case 'weekly':
      next = new Date(year, month, day + 7);
      break;
    case 'biweekly':
      next = new Date(year, month, day + 14);
      break;
    case 'monthly': {
      const targetMonth = month + 1;
      const lastDay = new Date(year, targetMonth + 1, 0).getDate();
      next = new Date(year, targetMonth, Math.min(day, lastDay));
      break;
    }
    case 'quarterly': {
      const targetMonth = month + 3;
      const lastDay = new Date(year, targetMonth + 1, 0).getDate();
      next = new Date(year, targetMonth, Math.min(day, lastDay));
      break;
    }
    case 'yearly': {
      const lastDay = new Date(year + 1, month + 1, 0).getDate();
      next = new Date(year + 1, month, Math.min(day, lastDay));
      break;
    }
  }

  const y = next.getFullYear();
  const m = String(next.getMonth() + 1).padStart(2, '0');
  const d = String(next.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function estimateMonthlyRecurringTotals(recurring: RecurringItem[]): {
  monthlyIncome: number;
  monthlyExpenses: number;
  netMonthlyRecurring: number;
} {
  const factor: Record<RecurringFrequency, number> = {
    weekly: 52 / 12,
    biweekly: 26 / 12,
    monthly: 1,
    quarterly: 1 / 3,
    yearly: 1 / 12,
  };

  let monthlyIncome = 0;
  let monthlyExpenses = 0;

  for (const item of recurring) {
    if (!item.isActive) continue;
    const monthlyValue = item.amount * factor[item.frequency];
    if (item.type === 'income') {
      monthlyIncome += monthlyValue;
    } else {
      monthlyExpenses += monthlyValue;
    }
  }

  return {
    monthlyIncome,
    monthlyExpenses,
    netMonthlyRecurring: monthlyIncome - monthlyExpenses,
  };
}

export function calculateNetWorth(
  accounts: FinancialAccount[],
  debts: DebtItem[]
): NetWorthSummary {
  let totalAssets = 0;
  let totalLiabilities = 0;
  let totalCreditBalance = 0;
  let totalCreditLimit = 0;

  const accountIds = new Set(accounts.map((a) => a.id));

  for (const acc of accounts) {
    const bal = Number.isFinite(acc.balance) ? acc.balance : 0;
    if (acc.type === 'credit' || acc.type === 'loan') {
      const owed = Math.max(0, bal);
      totalLiabilities += owed;
      if (acc.type === 'credit') {
        totalCreditBalance += owed;
        totalCreditLimit += Math.max(0, acc.creditLimit ?? 0);
      }
    } else {
      if (bal >= 0) {
        totalAssets += bal;
      } else {
        totalLiabilities += Math.abs(bal);
      }
    }
  }

  for (const debt of debts) {
    if (debt.linkedAccountId && accountIds.has(debt.linkedAccountId)) {
      continue;
    }
    totalLiabilities += Math.max(0, Number.isFinite(debt.balance) ? debt.balance : 0);
  }

  const netWorth = totalAssets - totalLiabilities;
  const creditUtilization =
    totalCreditLimit > 0 ? (totalCreditBalance / totalCreditLimit) * 100 : 0;

  return {
    totalAssets,
    totalLiabilities,
    netWorth,
    totalCreditBalance,
    totalCreditLimit,
    creditUtilization,
  };
}

export function calculateDebtPayoffPlan(
  debts: DebtItem[],
  extraMonthlyPayment = 0,
  strategy: DebtPayoffStrategy = 'avalanche'
): DebtPayoffPlan {
  const activeDebts = debts.filter((d) => d.balance > 0.005);
  const safeExtra = Math.max(
    0,
    Number.isFinite(extraMonthlyPayment) ? extraMonthlyPayment : 0
  );

  if (activeDebts.length === 0) {
    return {
      strategy,
      extraMonthlyPayment: safeExtra,
      totalMonths: 0,
      totalInterestPaid: 0,
      totalPaid: 0,
      payoffOrder: [],
      canPayOff: true,
    };
  }

  const ordered = [...activeDebts].sort((a, b) => {
    if (strategy === 'avalanche') {
      return b.apr - a.apr || a.balance - b.balance;
    }
    return a.balance - b.balance || b.apr - a.apr;
  });

  const sim = ordered.map((d) => ({
    debtId: d.id,
    name: d.name,
    startingBalance: d.balance,
    balance: d.balance,
    apr: Math.max(0, d.apr),
    minimumPayment: Math.max(0, d.minimumPayment),
    monthsToPayoff: 0,
    totalInterestPaid: 0,
    totalPaid: 0,
    paidOff: false,
  }));

  const MAX_MONTHS = 600;
  let month = 0;

  while (month < MAX_MONTHS && sim.some((d) => !d.paidOff)) {
    month++;

    for (const d of sim) {
      if (d.paidOff) continue;
      const monthlyRate = d.apr / 100 / 12;
      const interest = d.balance * monthlyRate;
      d.balance += interest;
      d.totalInterestPaid += interest;
    }

    let extraPool = safeExtra;
    for (const d of sim) {
      if (d.paidOff) {
        extraPool += d.minimumPayment;
        continue;
      }
      const payment = Math.min(d.balance, d.minimumPayment);
      d.balance -= payment;
      d.totalPaid += payment;
      if (d.minimumPayment > payment) {
        extraPool += d.minimumPayment - payment;
      }
      if (d.balance <= 0.005) {
        d.balance = 0;
        d.paidOff = true;
        d.monthsToPayoff = month;
      }
    }

    for (const d of sim) {
      if (extraPool <= 0.001) break;
      if (d.paidOff) continue;
      const payment = Math.min(d.balance, extraPool);
      d.balance -= payment;
      d.totalPaid += payment;
      extraPool -= payment;
      if (d.balance <= 0.005) {
        d.balance = 0;
        d.paidOff = true;
        d.monthsToPayoff = month;
      }
    }
  }

  const canPayOff = sim.every((d) => d.paidOff);
  for (const d of sim) {
    if (!d.paidOff) {
      d.monthsToPayoff = MAX_MONTHS;
    }
  }

  const payoffOrder: DebtPayoffItemSummary[] = sim.map((d) => ({
    debtId: d.debtId,
    name: d.name,
    startingBalance: d.startingBalance,
    apr: d.apr,
    monthsToPayoff: d.monthsToPayoff,
    totalInterestPaid: Number(d.totalInterestPaid.toFixed(2)),
    totalPaid: Number(d.totalPaid.toFixed(2)),
  }));

  const totalInterestPaid = Number(
    payoffOrder.reduce((s, d) => s + d.totalInterestPaid, 0).toFixed(2)
  );
  const totalPaid = Number(
    payoffOrder.reduce((s, d) => s + d.totalPaid, 0).toFixed(2)
  );

  return {
    strategy,
    extraMonthlyPayment: safeExtra,
    totalMonths: canPayOff ? month : MAX_MONTHS,
    totalInterestPaid,
    totalPaid,
    payoffOrder,
    canPayOff,
  };
}

export function calculate503020Breakdown(
  transactions: Transaction[],
  monthKey: string
): Breakdown503020 {
  const monthTxs = filterTransactionsByMonth(transactions, monthKey);
  let income = 0;
  let needsAmount = 0;
  let wantsAmount = 0;

  for (const tx of monthTxs) {
    if (tx.type === 'income') {
      income += tx.amount;
      continue;
    }
    if (tx.type === 'expense') {
      for (const slice of getTransactionSlices(tx)) {
        if (NEEDS_CATEGORIES.has(slice.category)) {
          needsAmount += slice.amount;
        } else {
          wantsAmount += slice.amount;
        }
      }
    }
  }

  const savingsAmount = Math.max(0, income - (needsAmount + wantsAmount));
  const needsPct = income > 0 ? (needsAmount / income) * 100 : 0;
  const wantsPct = income > 0 ? (wantsAmount / income) * 100 : 0;
  const savingsPct = income > 0 ? (savingsAmount / income) * 100 : 0;

  return {
    monthKey,
    income: Number(income.toFixed(2)),
    needs: {
      amount: Number(needsAmount.toFixed(2)),
      percentageOfIncome: Number(needsPct.toFixed(1)),
      targetPercentage: 50,
      status: needsPct > 50 ? 'over' : 'on-track',
    },
    wants: {
      amount: Number(wantsAmount.toFixed(2)),
      percentageOfIncome: Number(wantsPct.toFixed(1)),
      targetPercentage: 30,
      status: wantsPct > 30 ? 'over' : 'on-track',
    },
    savings: {
      amount: Number(savingsAmount.toFixed(2)),
      percentageOfIncome: Number(savingsPct.toFixed(1)),
      targetPercentage: 20,
      status: savingsPct >= 20 ? 'on-track' : 'under',
    },
  };
}

export function calculateFinancialHealthScore(
  state: FinanceState,
  profile: UserProfile | null | undefined,
  monthKey: string
): FinancialHealthScore {
  const summary = calculateMonthlySummary(state.transactions, monthKey);
  const progress = calculateBudgetProgress(
    state.budgets,
    state.transactions,
    monthKey
  );
  const netWorth = calculateNetWorth(state.accounts, state.debts);

  const targetSavingsRate = profile?.targetSavingsRate ?? 20;
  const targetRunwayMonths = profile?.emergencyFundMonths ?? 6;

  // 1. Savings Rate (25 pts)
  let savingsScore = 0;
  if (summary.income > 0 && summary.savingsRate > 0) {
    const ratio =
      targetSavingsRate > 0 ? summary.savingsRate / targetSavingsRate : 1;
    savingsScore = Math.round(Math.min(25, Math.max(0, ratio * 25)));
  }

  // 2. Budget Adherence (20 pts)
  let budgetScore = 5;
  if (progress.length > 0) {
    const exceededCount = progress.filter((b) => b.status === 'exceeded').length;
    const warningCount = progress.filter((b) => b.status === 'warning').length;
    budgetScore = Math.max(0, 20 - exceededCount * 6 - warningCount * 2);
  }

  // 3. Emergency Runway (20 pts)
  const liquidCash = state.accounts
    .filter(
      (a) => a.type === 'checking' || a.type === 'savings' || a.type === 'cash'
    )
    .reduce((s, a) => s + Math.max(0, a.balance), 0);
  const monthlyBurn =
    summary.expenses > 0
      ? summary.expenses
      : (profile?.monthlyIncomeTarget ?? 0) * 0.7;
  let runwayScore = 0;
  if (liquidCash > 0) {
    if (monthlyBurn <= 0) {
      runwayScore = 15;
    } else if (targetRunwayMonths <= 0) {
      runwayScore = 20;
    } else {
      const monthsCovered = liquidCash / monthlyBurn;
      runwayScore = Math.round(
        Math.min(20, (monthsCovered / targetRunwayMonths) * 20)
      );
    }
  }

  // 4. Debt & Credit Health (20 pts)
  let debtScore = 10;
  if (state.accounts.length > 0 || state.debts.length > 0) {
    let score = 20;
    if (netWorth.creditUtilization > 50) score -= 8;
    else if (netWorth.creditUtilization > 30) score -= 4;
    else if (netWorth.creditUtilization > 10) score -= 1;

    if (netWorth.totalLiabilities > 0) {
      if (netWorth.totalAssets === 0) {
        score -= 8;
      } else {
        const debtToAsset = netWorth.totalLiabilities / netWorth.totalAssets;
        if (debtToAsset > 1) score -= 8;
        else if (debtToAsset > 0.5) score -= 4;
        else if (debtToAsset > 0.25) score -= 2;
      }
    }
    debtScore = Math.max(0, score);
  }

  // 5. Tracking & Goals Momentum (15 pts)
  let momentumScore = 0;
  if (state.transactions.length > 0) momentumScore += 5;
  if (state.accounts.length > 0 || state.budgets.length > 0) momentumScore += 5;
  if (state.goals.length > 0) {
    const avgGoalRatio =
      state.goals.reduce(
        (s, g) =>
          s + (g.targetAmount > 0 ? Math.min(1, g.currentAmount / g.targetAmount) : 0),
        0
      ) / state.goals.length;
    momentumScore += Math.round(2 + avgGoalRatio * 3);
  }

  const factors: HealthScoreFactor[] = [
    {
      id: 'savings-rate',
      label: 'Savings Rate',
      score: savingsScore,
      maxScore: 25,
      detail:
        summary.income > 0
          ? `${summary.savingsRate.toFixed(1)}% vs ${targetSavingsRate}% target`
          : 'No income recorded this month',
    },
    {
      id: 'budget-adherence',
      label: 'Budget Discipline',
      score: budgetScore,
      maxScore: 20,
      detail:
        progress.length > 0
          ? `${progress.filter((p) => p.status === 'ok').length}/${
              progress.length
            } budgets on track`
          : 'No monthly budgets configured yet',
    },
    {
      id: 'emergency-runway',
      label: 'Emergency Runway',
      score: runwayScore,
      maxScore: 20,
      detail:
        liquidCash > 0 && monthlyBurn > 0
          ? `${(liquidCash / monthlyBurn).toFixed(
              1
            )} mo vs ${targetRunwayMonths} mo goal`
          : liquidCash > 0
          ? 'Liquid cash tracked'
          : 'Add checking/savings balances',
    },
    {
      id: 'debt-credit',
      label: 'Debt & Credit',
      score: debtScore,
      maxScore: 20,
      detail:
        netWorth.totalCreditLimit > 0
          ? `${netWorth.creditUtilization.toFixed(1)}% credit utilization`
          : netWorth.totalLiabilities > 0
          ? 'Active debt balances tracked'
          : 'Low/no liabilities',
    },
    {
      id: 'tracking-goals',
      label: 'Tracking & Goals',
      score: momentumScore,
      maxScore: 15,
      detail: `${state.transactions.length} tx • ${state.goals.length} goal(s)`,
    },
  ];

  const totalScore = Math.max(
    0,
    Math.min(
      100,
      factors.reduce((sum, f) => sum + f.score, 0)
    )
  );

  const grade: FinancialHealthScore['grade'] =
    totalScore >= 80
      ? 'Excellent'
      : totalScore >= 60
      ? 'Good'
      : totalScore >= 40
      ? 'Fair'
      : 'Needs Attention';

  return {
    score: totalScore,
    grade,
    factors,
  };
}

export function calculateCashFlowForecast(
  accounts: FinancialAccount[],
  recurring: RecurringItem[],
  days = 30,
  refDate: Date = new Date()
): CashFlowForecast {
  const safeDays = Math.max(1, Math.floor(days));
  const startingLiquidBalance = accounts
    .filter(
      (a) => a.type === 'checking' || a.type === 'savings' || a.type === 'cash'
    )
    .reduce((sum, a) => sum + (Number.isFinite(a.balance) ? a.balance : 0), 0);

  const todayISO = getTodayISO(refDate);
  const endDate = new Date(
    refDate.getFullYear(),
    refDate.getMonth(),
    refDate.getDate() + safeDays
  );
  const endISO = getTodayISO(endDate);

  const rawEvents: Array<Omit<CashFlowEvent, 'projectedBalance'>> = [];

  for (const item of recurring) {
    if (!item.isActive || !item.nextDueDate) continue;
    let cursor = item.nextDueDate;
    let guard = 0;

    // Advance past dates up to todayISO so stale schedules project into window
    while (cursor < todayISO && guard < 120) {
      cursor = advanceRecurringDate(cursor, item.frequency);
      guard++;
    }

    while (cursor <= endISO && guard < 240) {
      rawEvents.push({
        date: cursor,
        recurringId: item.id,
        name: item.name,
        type: item.type,
        amount: item.amount,
        category: item.category,
      });
      cursor = advanceRecurringDate(cursor, item.frequency);
      guard++;
    }
  }

  rawEvents.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));

  let running = startingLiquidBalance;
  let lowest = startingLiquidBalance;
  let projectedInflows = 0;
  let projectedOutflows = 0;

  const events: CashFlowEvent[] = rawEvents.map((ev) => {
    if (ev.type === 'income') {
      running += ev.amount;
      projectedInflows += ev.amount;
    } else {
      running -= ev.amount;
      projectedOutflows += ev.amount;
    }
    if (running < lowest) {
      lowest = running;
    }
    return {
      ...ev,
      projectedBalance: Number(running.toFixed(2)),
    };
  });

  return {
    days: safeDays,
    startingLiquidBalance: Number(startingLiquidBalance.toFixed(2)),
    projectedInflows: Number(projectedInflows.toFixed(2)),
    projectedOutflows: Number(projectedOutflows.toFixed(2)),
    projectedEndingBalance: Number(running.toFixed(2)),
    lowestProjectedBalance: Number(lowest.toFixed(2)),
    events,
  };
}

export interface InsightsContextOptions {
  accounts?: FinancialAccount[];
  debts?: DebtItem[];
  profile?: UserProfile | null;
}

export function generateInsights(
  transactions: Transaction[],
  budgets: Budget[],
  goals: SavingsGoal[],
  monthKey: string,
  currency = 'USD',
  options?: InsightsContextOptions
): FinancialInsight[] {
  const insights: FinancialInsight[] = [];
  const summary = calculateMonthlySummary(transactions, monthKey);
  const progress = calculateBudgetProgress(budgets, transactions, monthKey);
  const alerts = getBudgetAlerts(progress);
  const breakdown = calculateCategoryBreakdown(transactions, 'expense', monthKey);
  const targetSavingsRate = options?.profile?.targetSavingsRate ?? 20;

  if (summary.transactionCount === 0) {
    insights.push({
      id: 'no-transactions',
      severity: 'info',
      title: `No entries yet for ${formatMonthLabel(monthKey)}`,
      description:
        'Add an entry in Money Log or fill in your Budget Sheet to see your monthly summary and insights.',
    });
  } else {
    if (summary.netCashFlow < 0) {
      insights.push({
        id: 'negative-cashflow',
        severity: 'danger',
        title: 'Expenses exceed income this month',
        description: `You are running a deficit of ${formatCurrency(
          Math.abs(summary.netCashFlow),
          currency
        )} in ${formatMonthLabel(monthKey)}. Review discretionary categories to rebalance.`,
      });
    } else if (summary.savingsRate >= targetSavingsRate) {
      insights.push({
        id: 'strong-savings',
        severity: 'success',
        title: `Strong ${summary.savingsRate.toFixed(1)}% savings rate`,
        description: `You saved ${formatCurrency(
          summary.netCashFlow,
          currency
        )} in ${formatMonthLabel(
          monthKey
        )}, beating your ${targetSavingsRate}% target.`,
      });
    } else if (summary.income > 0) {
      insights.push({
        id: 'moderate-savings',
        severity: 'info',
        title: `Savings rate is ${summary.savingsRate.toFixed(1)}%`,
        description: `Net cash flow is ${formatCurrency(
          summary.netCashFlow,
          currency
        )}. Aim for your ${targetSavingsRate}% target by trimming top variable expenses.`,
      });
    }
  }

  const exceeded = alerts.filter((a) => a.status === 'exceeded');
  const warnings = alerts.filter((a) => a.status === 'warning');

  if (exceeded.length > 0) {
    const top = exceeded[0];
    insights.push({
      id: 'budget-exceeded',
      severity: 'danger',
      title: `${exceeded.length} ${
        exceeded.length === 1 ? 'budget' : 'budgets'
      } over limit`,
      description: `${top.budget.category} is at ${top.percentage.toFixed(
        0
      )}% (${formatCurrency(top.spent, currency)} of ${formatCurrency(
        top.budget.limit,
        currency
      )}).`,
    });
  }

  if (warnings.length > 0) {
    const top = warnings[0];
    insights.push({
      id: 'budget-warning',
      severity: 'warning',
      title: `${warnings.length} ${
        warnings.length === 1 ? 'category' : 'categories'
      } nearing budget limit`,
      description: `${top.budget.category} has reached ${top.percentage.toFixed(
        0
      )}% of its monthly limit with ${formatCurrency(
        Math.max(0, top.remaining),
        currency
      )} remaining.`,
    });
  }

  if (breakdown.length > 0) {
    const topCategory = breakdown[0];
    insights.push({
      id: 'top-category',
      severity: 'info',
      title: `Top spending category: ${topCategory.category}`,
      description: `${topCategory.category} accounts for ${topCategory.percentage.toFixed(
        1
      )}% (${formatCurrency(topCategory.amount, currency)}) of your monthly expenses.`,
    });
  }

  if (options?.accounts && options.accounts.length > 0) {
    const nw = calculateNetWorth(options.accounts, options.debts ?? []);
    if (nw.creditUtilization > 30) {
      insights.push({
        id: 'credit-utilization',
        severity: 'warning',
        title: `Credit utilization is ${nw.creditUtilization.toFixed(1)}%`,
        description: `Keeping credit utilization below 30% helps credit health (${formatCurrency(
          nw.totalCreditBalance,
          currency
        )} of ${formatCurrency(nw.totalCreditLimit, currency)} limit).`,
      });
    }
    const liquidCash = options.accounts
      .filter((a) => a.type === 'checking' || a.type === 'savings' || a.type === 'cash')
      .reduce((s, a) => s + Math.max(0, a.balance), 0);
    const targetMonths = options.profile?.emergencyFundMonths ?? 6;
    if (summary.expenses > 0 && targetMonths > 0) {
      const coveredMonths = liquidCash / summary.expenses;
      insights.push({
        id: 'emergency-runway',
        severity: coveredMonths >= targetMonths ? 'success' : 'info',
        title: `Emergency runway: ${coveredMonths.toFixed(1)} months`,
        description: `Liquid balances (${formatCurrency(
          liquidCash,
          currency
        )}) vs. your ${targetMonths}-month target at current monthly spend.`,
      });
    }
  }

  const highAprDebts = (options?.debts ?? []).filter(
    (d) => d.balance > 0 && d.apr >= 15
  );
  if (highAprDebts.length > 0) {
    const highest = [...highAprDebts].sort((a, b) => b.apr - a.apr)[0];
    insights.push({
      id: 'high-apr-debt',
      severity: 'warning',
      title: `High-interest debt alert (${highest.apr.toFixed(1)}% APR)`,
      description: `Prioritizing ${highest.name} (${formatCurrency(
        highest.balance,
        currency
      )}) via the Avalanche strategy saves the most interest.`,
    });
  }

  const completedGoals = goals.filter(
    (g) => g.targetAmount > 0 && g.currentAmount >= g.targetAmount
  );
  if (completedGoals.length > 0) {
    insights.push({
      id: 'goals-completed',
      severity: 'success',
      title: `${completedGoals.length} savings ${
        completedGoals.length === 1 ? 'goal' : 'goals'
      } funded`,
      description: `Completed: ${completedGoals
        .map((g) => g.name)
        .join(', ')}. Consider setting a new milestone.`,
    });
  }

  return insights;
}

function collectSheetLeafItems(
  items: SheetLineItem[],
  topParentName?: string
): Array<{ item: SheetLineItem; topParentName: string }> {
  const result: Array<{ item: SheetLineItem; topParentName: string }> = [];
  for (const item of items) {
    const groupName = topParentName || item.name;
    if (item.children && item.children.length > 0) {
      result.push(...collectSheetLeafItems(item.children, groupName));
    } else {
      result.push({ item, topParentName: groupName });
    }
  }
  return result;
}

function normalizeSheetItemId(id: string | undefined): string {
  if (!id) return '';
  return id.replace(/^sheet-/, '');
}

export function getUnifiedMonthEntries(
  state: FinanceState,
  monthKey: string
): UnifiedEntry[] {
  const monthTxs = filterTransactionsByMonth(state.transactions, monthKey);
  const syncedSheetIds = new Set<string>();
  const entries: UnifiedEntry[] = [];

  for (const tx of monthTxs) {
    if (tx.sheetItemId) {
      syncedSheetIds.add(tx.sheetItemId);
      syncedSheetIds.add(normalizeSheetItemId(tx.sheetItemId));
    }
    entries.push({
      id: tx.id,
      source: 'ledger',
      type: tx.type,
      amount: tx.amount,
      category: tx.category,
      description: tx.description,
      date: tx.date,
      sheetItemId: tx.sheetItemId,
      transaction: tx,
    });
  }

  const sheet = state.worksheets?.[monthKey];
  if (!sheet) {
    return entries;
  }

  for (const src of sheet.incomeSources) {
    const sheetItemId = `sheet-inc:${src.id}`;
    if (
      syncedSheetIds.has(sheetItemId) ||
      syncedSheetIds.has(`inc:${src.id}`)
    ) {
      continue;
    }
    const amount = resolveIncomeSourceAmount(src, sheet.earningsGrids);
    if (amount > 0) {
      entries.push({
        id: sheetItemId,
        source: 'sheet',
        type: 'income',
        amount,
        category: 'Salary',
        description: src.name || 'Budget Sheet Income',
        date: `${monthKey}-01`,
        sheetItemId,
      });
    }
  }

  for (const { item, topParentName } of collectSheetLeafItems(sheet.expenses)) {
    const sheetItemId = `sheet-exp:${item.id}`;
    if (
      syncedSheetIds.has(sheetItemId) ||
      syncedSheetIds.has(`exp:${item.id}`)
    ) {
      continue;
    }
    const amount = Number(item.current) || 0;
    if (amount > 0) {
      const cat = item.name.trim() || topParentName.trim() || 'Other';
      entries.push({
        id: sheetItemId,
        source: 'sheet',
        type: 'expense',
        amount,
        category: cat,
        description:
          topParentName && topParentName !== item.name
            ? `${topParentName}: ${item.name}`
            : item.name,
        date: `${monthKey}-01`,
        sheetItemId,
      });
    }
  }

  for (const { item } of collectSheetLeafItems(sheet.debts)) {
    const sheetItemId = `sheet-debt:${item.id}`;
    if (
      syncedSheetIds.has(sheetItemId) ||
      syncedSheetIds.has(`debt:${item.id}`)
    ) {
      continue;
    }
    const amount = Number(item.current) || 0;
    if (amount > 0) {
      entries.push({
        id: sheetItemId,
        source: 'sheet',
        type: 'expense',
        amount,
        category: 'Debts',
        description: item.name || 'Debt Payment',
        date: `${monthKey}-01`,
        sheetItemId,
      });
    }
  }

  const taxes = Number(sheet.taxesCurrent) || 0;
  if (taxes > 0 && !syncedSheetIds.has('sheet-taxes')) {
    entries.push({
      id: 'sheet-taxes',
      source: 'sheet',
      type: 'expense',
      amount: taxes,
      category: 'Taxes',
      description: 'Taxes (Budget Sheet)',
      date: `${monthKey}-01`,
      sheetItemId: 'sheet-taxes',
    });
  }

  return entries;
}

export function calculateUnifiedMonthSummary(
  state: FinanceState,
  monthKey: string
): UnifiedMonthSummary {
  const entries = getUnifiedMonthEntries(state, monthKey);
  let fromLedgerIncome = 0;
  let fromLedgerExpenses = 0;
  let fromSheetIncome = 0;
  let fromSheetExpenses = 0;

  for (const entry of entries) {
    if (entry.source === 'ledger') {
      if (entry.type === 'income') fromLedgerIncome += entry.amount;
      else fromLedgerExpenses += entry.amount;
    } else {
      if (entry.type === 'income') fromSheetIncome += entry.amount;
      else fromSheetExpenses += entry.amount;
    }
  }

  const income = Number((fromLedgerIncome + fromSheetIncome).toFixed(2));
  const expenses = Number((fromLedgerExpenses + fromSheetExpenses).toFixed(2));
  const netCashFlow = Number((income - expenses).toFixed(2));
  const savingsRate = income > 0 ? (netCashFlow / income) * 100 : 0;

  const sheet = state.worksheets?.[monthKey];
  const hasSheetData = Boolean(
    sheet &&
      (sheet.incomeSources.length > 0 ||
        sheet.expenses.length > 0 ||
        sheet.debts.length > 0 ||
        sheet.earningsGrids.length > 0 ||
        sheet.taxesCurrent > 0 ||
        sheet.taxesFuture > 0)
  );

  return {
    monthKey,
    income,
    expenses,
    netCashFlow,
    savingsRate,
    transactionCount: entries.length,
    fromSheetIncome: Number(fromSheetIncome.toFixed(2)),
    fromSheetExpenses: Number(fromSheetExpenses.toFixed(2)),
    fromLedgerIncome: Number(fromLedgerIncome.toFixed(2)),
    fromLedgerExpenses: Number(fromLedgerExpenses.toFixed(2)),
    hasSheetData,
  };
}

export function calculateUnifiedCategoryBreakdown(
  state: FinanceState,
  monthKey: string,
  type: TransactionType = 'expense'
): CategoryBreakdownItem[] {
  const entries = getUnifiedMonthEntries(state, monthKey);
  const totals = new Map<string, { amount: number; ids: Set<string> }>();
  let grandTotal = 0;

  for (const entry of entries) {
    if (entry.type !== type) continue;
    if (entry.source === 'ledger' && entry.transaction) {
      for (const slice of getTransactionSlices(entry.transaction)) {
        grandTotal += slice.amount;
        const prev = totals.get(slice.category) ?? {
          amount: 0,
          ids: new Set<string>(),
        };
        prev.amount += slice.amount;
        prev.ids.add(entry.id);
        totals.set(slice.category, prev);
      }
    } else {
      grandTotal += entry.amount;
      const prev = totals.get(entry.category) ?? {
        amount: 0,
        ids: new Set<string>(),
      };
      prev.amount += entry.amount;
      prev.ids.add(entry.id);
      totals.set(entry.category, prev);
    }
  }

  return Array.from(totals.entries())
    .map(([category, data]) => ({
      category,
      amount: Number(data.amount.toFixed(2)),
      percentage: grandTotal > 0 ? (data.amount / grandTotal) * 100 : 0,
      count: data.ids.size,
      color: getCategoryColor(category),
    }))
    .sort((a, b) => b.amount - a.amount);
}

export function calculateUnifiedMonthlyTrends(
  state: FinanceState,
  months = 6,
  endMonthKey: string = getMonthKey()
): UnifiedMonthSummary[] {
  const keys = getRecentMonthKeys(months, endMonthKey);
  return keys.map((key) => calculateUnifiedMonthSummary(state, key));
}

export function calculateUnifiedBudgetProgress(
  state: FinanceState,
  monthKey: string
): BudgetProgress[] {
  const entries = getUnifiedMonthEntries(state, monthKey);
  const spentByCategory = new Map<string, number>();

  const sheetLeafToTopCategory = new Map<string, string>();
  const sheet = state.worksheets?.[monthKey];
  if (sheet) {
    for (const { item, topParentName } of collectSheetLeafItems(sheet.expenses)) {
      const topClean = topParentName.trim().toLowerCase();
      if (topClean) {
        sheetLeafToTopCategory.set(`exp:${item.id}`, topClean);
      }
    }
  }

  const addSpent = (catLower: string, amount: number) => {
    spentByCategory.set(catLower, (spentByCategory.get(catLower) ?? 0) + amount);
  };

  for (const entry of entries) {
    if (entry.type !== 'expense') continue;
    if (entry.source === 'ledger' && entry.transaction) {
      const normId = normalizeSheetItemId(entry.transaction.sheetItemId);
      const topCat = normId ? sheetLeafToTopCategory.get(normId) : undefined;
      for (const slice of getTransactionSlices(entry.transaction)) {
        const key = slice.category.toLowerCase();
        addSpent(key, slice.amount);
        if (topCat && topCat !== key) {
          addSpent(topCat, slice.amount);
        }
      }
    } else {
      const key = entry.category.toLowerCase();
      addSpent(key, entry.amount);
      const normId = normalizeSheetItemId(entry.sheetItemId);
      const topCat = normId ? sheetLeafToTopCategory.get(normId) : undefined;
      if (topCat && topCat !== key) {
        addSpent(topCat, entry.amount);
      }
    }
  }

  return state.budgets
    .map((budget) => {
      const spent = Number(
        (spentByCategory.get(budget.category.toLowerCase()) ?? 0).toFixed(2)
      );
      const limit = Math.max(0, budget.limit);
      const remaining = Number((limit - spent).toFixed(2));

      let percentage = 0;
      if (limit > 0) {
        percentage = (spent / limit) * 100;
      } else if (spent > 0) {
        percentage = 100;
      }

      let status: BudgetStatus = 'ok';
      if ((limit > 0 && percentage > 100) || (limit === 0 && spent > 0)) {
        status = 'exceeded';
      } else if (limit > 0 && percentage >= 80) {
        status = 'warning';
      }

      return {
        budget,
        spent,
        remaining,
        percentage,
        status,
      };
    })
    .sort((a, b) => b.percentage - a.percentage);
}

function diffDaysYMD(laterDate: string, earlierDate: string): number {
  const a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(laterDate);
  const b = /^(\d{4})-(\d{2})-(\d{2})$/.exec(earlierDate);
  if (!a || !b) return 0;
  const d1 = new Date(Number(a[1]), Number(a[2]) - 1, Number(a[3]));
  const d2 = new Date(Number(b[1]), Number(b[2]) - 1, Number(b[3]));
  return Math.max(0, Math.round((d1.getTime() - d2.getTime()) / (1000 * 60 * 60 * 24)));
}

export function calculateCashAvailability(
  state: FinanceState,
  monthKey: string,
  asOfDate: string = getTodayISO()
): CashAvailabilitySummary {
  const entries = getUnifiedMonthEntries(state, monthKey);
  const sheet = state.worksheets?.[monthKey];

  let availableIncome = 0;
  let pendingIncome = 0;
  let totalExpenses = 0;
  const pendingChecks: PendingCheckItem[] = [];

  for (const entry of entries) {
    if (entry.type === 'expense') {
      totalExpenses += entry.amount;
      continue;
    }

    if (entry.source === 'ledger' && entry.transaction) {
      const tx = entry.transaction;
      const receivedDate = tx.receivedDate || tx.date;
      const availableDate =
        tx.availableDate ||
        (tx.receivedDate && tx.clearingDays !== undefined
          ? calculateAvailableDate(tx.receivedDate, tx.clearingDays)
          : receivedDate);

      if (isIncomeAvailable({ date: tx.date, receivedDate, availableDate }, asOfDate)) {
        availableIncome += entry.amount;
      } else {
        pendingIncome += entry.amount;
        pendingChecks.push({
          id: entry.id,
          source: 'ledger',
          name: entry.description,
          amount: entry.amount,
          depositMethod: tx.depositMethod ?? 'direct_deposit',
          receivedDate,
          availableDate,
          daysUntilAvailable: diffDaysYMD(availableDate, asOfDate),
        });
      }
      continue;
    }

    // Virtual entry from Budget Sheet
    const srcId = entry.sheetItemId?.replace(/^(sheet-)?inc:/, '');
    const sheetSrc = sheet?.incomeSources.find((s) => s.id === srcId);
    const receivedDate = sheetSrc?.receivedDate || entry.date;
    const availableDate =
      sheetSrc?.availableDate ||
      (sheetSrc?.receivedDate && sheetSrc?.clearingDays !== undefined
        ? calculateAvailableDate(sheetSrc.receivedDate, sheetSrc.clearingDays)
        : receivedDate);

    if (isIncomeAvailable({ date: entry.date, receivedDate, availableDate }, asOfDate)) {
      availableIncome += entry.amount;
    } else {
      pendingIncome += entry.amount;
      pendingChecks.push({
        id: entry.id,
        source: 'sheet',
        name: entry.description,
        amount: entry.amount,
        depositMethod: sheetSrc?.depositMethod ?? 'direct_deposit',
        receivedDate,
        availableDate,
        daysUntilAvailable: diffDaysYMD(availableDate, asOfDate),
      });
    }
  }

  pendingChecks.sort((a, b) => a.availableDate.localeCompare(b.availableDate));

  return {
    availableIncome: Number(availableIncome.toFixed(2)),
    pendingIncome: Number(pendingIncome.toFixed(2)),
    availableLeftOver: Number((availableIncome - totalExpenses).toFixed(2)),
    pendingChecks,
  };
}

function normalizeMatchText(value: string | undefined): string {
  return (value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchPlaidTransactionToSheetOption(
  tx: {
    description: string;
    merchantName?: string;
    category: string;
    type: TransactionType;
  },
  options: BudgetSheetEntryOption[]
): BudgetSheetEntryOption | null {
  const candidates = options.filter((opt) => opt.type === tx.type);
  if (candidates.length === 0) return null;

  const txTexts = [
    normalizeMatchText(tx.merchantName),
    normalizeMatchText(tx.description),
  ].filter(Boolean);
  const txCategory = normalizeMatchText(tx.category);
  const txTokens = new Set(
    txTexts
      .join(' ')
      .split(' ')
      .filter((t) => t.length >= 3)
  );

  let bestOption: BudgetSheetEntryOption | null = null;
  let bestScore = 0;

  for (const opt of candidates) {
    const optName = normalizeMatchText(opt.name);
    const optLabel = normalizeMatchText(opt.label);
    const optCategory = normalizeMatchText(opt.category);
    let score = 0;

    for (const txt of txTexts) {
      if (!txt) continue;
      if (optName && txt === optName) {
        score = Math.max(score, 100);
      } else if (optLabel && txt === optLabel) {
        score = Math.max(score, 95);
      } else if (
        optName.length >= 3 &&
        (txt.includes(optName) || optName.includes(txt))
      ) {
        score = Math.max(score, 80);
      }
    }

    if (score < 80 && optName) {
      const optParts = optName
        .split(' ')
        .filter((t) => t.length >= 3);
      if (optParts.length > 0) {
        const overlap = optParts.filter((p) => txTokens.has(p)).length;
        if (overlap > 0) {
          score = Math.max(score, 50 + Math.min(30, overlap * 15));
        }
      }
    }

    if (
      score < 50 &&
      txCategory &&
      txCategory !== 'other' &&
      txCategory !== 'general'
    ) {
      if (optName === txCategory || optCategory === txCategory) {
        score = Math.max(score, 40);
      } else if (
        optName.length >= 3 &&
        (txCategory.includes(optName) || optName.includes(txCategory))
      ) {
        score = Math.max(score, 32);
      } else if (
        optCategory.length >= 3 &&
        (txCategory.includes(optCategory) || optCategory.includes(txCategory))
      ) {
        score = Math.max(score, 28);
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestOption = opt;
    }
  }

  return bestScore >= 28 ? bestOption : null;
}

export function calculateDailySafeSpend(
  availableLeftOver: number,
  monthKey: string,
  refDate: Date = new Date()
): { dailyAmount: number; daysRemaining: number; isCurrentMonth: boolean } {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey.trim());
  const year = match ? Number(match[1]) : refDate.getFullYear();
  const month = match ? Number(match[2]) : refDate.getMonth() + 1;
  const totalDaysInMonth = Math.max(1, new Date(year, month, 0).getDate());
  const currentMonthKey = getMonthKey(refDate);
  const isCurrentMonth = monthKey === currentMonthKey;

  const daysRemaining = isCurrentMonth
    ? Math.max(1, totalDaysInMonth - refDate.getDate() + 1)
    : totalDaysInMonth;

  const dailyAmount =
    availableLeftOver > 0
      ? Number((availableLeftOver / daysRemaining).toFixed(2))
      : 0;

  return {
    dailyAmount,
    daysRemaining,
    isCurrentMonth,
  };
}

export function getNextPaycheckAndWarnings(
  recurring: RecurringItem[],
  asOfDate: string = getTodayISO()
): {
  nextPaycheck: RecurringItem | null;
  daysUntilPaycheck: number | null;
  availableDate: string | null;
  daysUntilAvailable: number | null;
  billsBeforePaycheck: RecurringItem[];
  billsBeforePaycheckTotal: number;
} {
  const activeIncomes = recurring
    .filter((r) => r.isActive && r.type === 'income')
    .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate));

  if (activeIncomes.length === 0) {
    return {
      nextPaycheck: null,
      daysUntilPaycheck: null,
      availableDate: null,
      daysUntilAvailable: null,
      billsBeforePaycheck: [],
      billsBeforePaycheckTotal: 0,
    };
  }

  const upcomingIncome =
    activeIncomes.find((r) => r.nextDueDate >= asOfDate) ?? activeIncomes[0];

  const effectiveAvailableDate =
    upcomingIncome.availableDate &&
    upcomingIncome.availableDate >= upcomingIncome.nextDueDate
      ? upcomingIncome.availableDate
      : upcomingIncome.clearingDays !== undefined
      ? calculateAvailableDate(
          upcomingIncome.nextDueDate,
          upcomingIncome.clearingDays
        )
      : upcomingIncome.nextDueDate;

  const daysUntilPaycheck = diffDaysYMD(upcomingIncome.nextDueDate, asOfDate);
  const daysUntilAvailable = diffDaysYMD(effectiveAvailableDate, asOfDate);

  const billsBeforePaycheck = recurring
    .filter(
      (r) =>
        r.isActive &&
        r.type === 'expense' &&
        r.nextDueDate >= asOfDate &&
        r.nextDueDate < effectiveAvailableDate
    )
    .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate));

  const billsBeforePaycheckTotal = Number(
    billsBeforePaycheck.reduce((sum, b) => sum + b.amount, 0).toFixed(2)
  );

  return {
    nextPaycheck: upcomingIncome,
    daysUntilPaycheck,
    availableDate: effectiveAvailableDate,
    daysUntilAvailable,
    billsBeforePaycheck,
    billsBeforePaycheckTotal,
  };
}

function getPreviousMonthKey(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey.trim());
  if (!match) return monthKey;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const prev = new Date(year, monthIdx - 1, 1);
  return `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
}

export function calculateMonthComparison(
  state: FinanceState,
  monthKey: string
): {
  previousMonthKey: string;
  currentExpenses: number;
  previousExpenses: number;
  expenseDelta: number;
  currentIncome: number;
  previousIncome: number;
  incomeDelta: number;
  hasPreviousData: boolean;
} {
  const previousMonthKey = getPreviousMonthKey(monthKey);
  const currentSummary = calculateUnifiedMonthSummary(state, monthKey);
  const prevSummary = calculateUnifiedMonthSummary(state, previousMonthKey);

  const hasPreviousData =
    prevSummary.income > 0 ||
    prevSummary.expenses > 0 ||
    prevSummary.transactionCount > 0;

  return {
    previousMonthKey,
    currentExpenses: currentSummary.expenses,
    previousExpenses: prevSummary.expenses,
    expenseDelta: Number(
      (currentSummary.expenses - prevSummary.expenses).toFixed(2)
    ),
    currentIncome: currentSummary.income,
    previousIncome: prevSummary.income,
    incomeDelta: Number(
      (currentSummary.income - prevSummary.income).toFixed(2)
    ),
    hasPreviousData,
  };
}
