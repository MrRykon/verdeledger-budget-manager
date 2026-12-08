import { describe, expect, it } from 'vitest';
import type {
  DebtItem,
  FinancialAccount,
  Transaction,
  UserProfile,
} from '../src/types/finance';
import {
  calculateDebtPayoffPlan,
  calculateNetWorth,
  filterAndSortTransactions,
  generateInsights,
  getExpenseCategories,
  getIncomeCategories,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
} from '../src/utils/finance';

function acct(partial: Partial<FinancialAccount> & Pick<FinancialAccount, 'id' | 'type' | 'balance'>): FinancialAccount {
  return {
    name: partial.id,
    currency: 'USD',
    source: 'manual',
    createdAt: '2026-01-01T00:00:00Z',
    ...partial,
  };
}

function debt(partial: Partial<DebtItem> & Pick<DebtItem, 'id' | 'balance' | 'apr' | 'minimumPayment'>): DebtItem {
  return {
    name: partial.id,
    createdAt: '2026-01-01T00:00:00Z',
    ...partial,
  };
}

describe('custom category helpers', () => {
  it('returns built-in categories when no custom ones are provided', () => {
    expect(getExpenseCategories()).toEqual([...EXPENSE_CATEGORIES]);
    expect(getIncomeCategories()).toEqual([...INCOME_CATEGORIES]);
  });

  it('appends custom categories, trimming and de-duplicating case-insensitively', () => {
    const expense = getExpenseCategories(['Pet Care', '  Childcare ', 'groceries', '', 'pet care']);
    expect(expense).toContain('Pet Care');
    expect(expense).toContain('Childcare');
    expect(expense.filter((c) => c.toLowerCase() === 'groceries')).toHaveLength(1);
    expect(expense.filter((c) => c.toLowerCase() === 'pet care')).toHaveLength(1);
    expect(expense.slice(0, EXPENSE_CATEGORIES.length)).toEqual([...EXPENSE_CATEGORIES]);

    const income = getIncomeCategories(['Side Hustle', 'salary']);
    expect(income).toContain('Side Hustle');
    expect(income.filter((c) => c.toLowerCase() === 'salary')).toHaveLength(1);
  });
});

describe('calculateNetWorth', () => {
  it('returns all zeros for no accounts or debts', () => {
    expect(calculateNetWorth([], [])).toEqual({
      totalAssets: 0,
      totalLiabilities: 0,
      netWorth: 0,
      totalCreditBalance: 0,
      totalCreditLimit: 0,
      creditUtilization: 0,
    });
  });

  it('splits assets and liabilities and computes credit utilization', () => {
    const accounts = [
      acct({ id: 'chk', type: 'checking', balance: 2500 }),
      acct({ id: 'sav', type: 'savings', balance: 10000 }),
      acct({ id: 'inv', type: 'investment', balance: 5000 }),
      acct({ id: 'cash', type: 'cash', balance: 100 }),
      acct({ id: 'cc1', type: 'credit', balance: 1000, creditLimit: 5000 }),
      acct({ id: 'cc2', type: 'credit', balance: 500, creditLimit: 5000 }),
      acct({ id: 'loan', type: 'loan', balance: 8000 }),
    ];
    const nw = calculateNetWorth(accounts, []);
    expect(nw.totalAssets).toBe(17600);
    expect(nw.totalLiabilities).toBe(9500);
    expect(nw.netWorth).toBe(8100);
    expect(nw.totalCreditBalance).toBe(1500);
    expect(nw.totalCreditLimit).toBe(10000);
    expect(nw.creditUtilization).toBeCloseTo(15, 5);
  });

  it('treats a negative checking balance as a liability', () => {
    const nw = calculateNetWorth([acct({ id: 'od', type: 'checking', balance: -200 })], []);
    expect(nw.totalAssets).toBe(0);
    expect(nw.totalLiabilities).toBe(200);
    expect(nw.netWorth).toBe(-200);
  });

  it('adds standalone debts but skips debts linked to an existing account (no double counting)', () => {
    const accounts = [acct({ id: 'cc', type: 'credit', balance: 1200, creditLimit: 4000 })];
    const debts = [
      debt({ id: 'd-linked', balance: 1200, apr: 22, minimumPayment: 40, linkedAccountId: 'cc' }),
      debt({ id: 'd-student', balance: 15000, apr: 5, minimumPayment: 180 }),
      debt({ id: 'd-orphan', balance: 300, apr: 10, minimumPayment: 25, linkedAccountId: 'does-not-exist' }),
    ];
    const nw = calculateNetWorth(accounts, debts);
    expect(nw.totalLiabilities).toBe(1200 + 15000 + 300);
    expect(nw.netWorth).toBe(-(1200 + 15000 + 300));
  });

  it('reports 0% utilization when no credit limit is set', () => {
    const nw = calculateNetWorth([acct({ id: 'cc', type: 'credit', balance: 400 })], []);
    expect(nw.creditUtilization).toBe(0);
    expect(nw.totalLiabilities).toBe(400);
  });
});

describe('calculateDebtPayoffPlan', () => {
  const debts: DebtItem[] = [
    debt({ id: 'card', name: 'Credit Card', balance: 5000, apr: 24, minimumPayment: 150 }),
    debt({ id: 'car', name: 'Car Loan', balance: 3000, apr: 6, minimumPayment: 120 }),
    debt({ id: 'small', name: 'Store Card', balance: 500, apr: 18, minimumPayment: 25 }),
  ];

  it('returns an empty, payable plan when there are no active debts', () => {
    const plan = calculateDebtPayoffPlan([], 100, 'avalanche');
    expect(plan.totalMonths).toBe(0);
    expect(plan.totalInterestPaid).toBe(0);
    expect(plan.payoffOrder).toEqual([]);
    expect(plan.canPayOff).toBe(true);

    const paidOff = calculateDebtPayoffPlan(
      [debt({ id: 'z', balance: 0, apr: 10, minimumPayment: 10 })],
      0,
      'snowball'
    );
    expect(paidOff.payoffOrder).toEqual([]);
  });

  it('orders avalanche by highest APR and snowball by lowest balance', () => {
    const avalanche = calculateDebtPayoffPlan(debts, 200, 'avalanche');
    const snowball = calculateDebtPayoffPlan(debts, 200, 'snowball');

    expect(avalanche.payoffOrder.map((d) => d.debtId)).toEqual(['card', 'small', 'car']);
    expect(snowball.payoffOrder.map((d) => d.debtId)).toEqual(['small', 'car', 'card']);
    expect(avalanche.strategy).toBe('avalanche');
    expect(snowball.strategy).toBe('snowball');
  });

  it('pays off everything and avalanche never costs more interest than snowball', () => {
    const avalanche = calculateDebtPayoffPlan(debts, 200, 'avalanche');
    const snowball = calculateDebtPayoffPlan(debts, 200, 'snowball');

    expect(avalanche.canPayOff).toBe(true);
    expect(snowball.canPayOff).toBe(true);
    expect(avalanche.totalMonths).toBeGreaterThan(0);
    expect(avalanche.totalInterestPaid).toBeGreaterThan(0);
    expect(avalanche.totalInterestPaid).toBeLessThanOrEqual(snowball.totalInterestPaid + 0.01);
  });

  it('total paid equals principal plus interest', () => {
    const plan = calculateDebtPayoffPlan(debts, 100, 'avalanche');
    const principal = debts.reduce((s, d) => s + d.balance, 0);
    expect(plan.totalPaid).toBeCloseTo(principal + plan.totalInterestPaid, 1);
  });

  it('extra payments shorten the payoff timeline and reduce interest', () => {
    const base = calculateDebtPayoffPlan(debts, 0, 'avalanche');
    const boosted = calculateDebtPayoffPlan(debts, 300, 'avalanche');
    expect(boosted.totalMonths).toBeLessThan(base.totalMonths);
    expect(boosted.totalInterestPaid).toBeLessThan(base.totalInterestPaid);
    expect(boosted.extraMonthlyPayment).toBe(300);
  });

  it('computes a single zero-interest debt exactly', () => {
    const plan = calculateDebtPayoffPlan(
      [debt({ id: 'z', balance: 1000, apr: 0, minimumPayment: 100 })],
      0,
      'avalanche'
    );
    expect(plan.canPayOff).toBe(true);
    expect(plan.totalMonths).toBe(10);
    expect(plan.totalInterestPaid).toBe(0);
    expect(plan.totalPaid).toBe(1000);
    expect(plan.payoffOrder[0].monthsToPayoff).toBe(10);
  });

  it('flags a debt as unpayable when the minimum payment does not cover interest', () => {
    const plan = calculateDebtPayoffPlan(
      [debt({ id: 'bad', balance: 10000, apr: 36, minimumPayment: 50 })],
      0,
      'avalanche'
    );
    expect(plan.canPayOff).toBe(false);
    expect(plan.totalMonths).toBe(600);
  });

  it('clamps negative extra payments to zero', () => {
    const plan = calculateDebtPayoffPlan(debts, -500, 'avalanche');
    expect(plan.extraMonthlyPayment).toBe(0);
  });

  it('rolls freed-up minimums into remaining debts (snowball effect)', () => {
    // With 0 extra, the small debt frees its minimum for the next debt, so total
    // time must be shorter than paying every debt in isolation.
    const plan = calculateDebtPayoffPlan(debts, 0, 'snowball');
    const isolated = debts.map(
      (d) => calculateDebtPayoffPlan([d], 0, 'snowball').totalMonths
    );
    expect(plan.totalMonths).toBeLessThanOrEqual(Math.max(...isolated));
  });
});

describe('transactions with merchantName and location', () => {
  const txs: Transaction[] = [
    {
      id: 'p1',
      type: 'expense',
      amount: 12.5,
      category: 'Dining',
      description: 'POS PURCHASE 8842',
      merchantName: 'Blue Bottle Coffee',
      date: '2026-05-04',
      paymentMethod: 'Debit Card',
      location: 'Oakland, CA',
      source: 'csv',
      createdAt: '2026-05-04T10:00:00Z',
    },
    {
      id: 'm1',
      type: 'expense',
      amount: 40,
      category: 'Groceries',
      description: 'Market',
      date: '2026-05-05',
      paymentMethod: 'Cash',
      source: 'manual',
      createdAt: '2026-05-05T10:00:00Z',
    },
  ];

  it('search matches merchantName and location', () => {
    expect(filterAndSortTransactions(txs, { search: 'blue bottle' }).map((t) => t.id)).toEqual(['p1']);
    expect(filterAndSortTransactions(txs, { search: 'oakland' }).map((t) => t.id)).toEqual(['p1']);
  });
});

describe('generateInsights with profile, accounts and debts context', () => {
  const baseTxs: Transaction[] = [
    {
      id: 'i1',
      type: 'income',
      amount: 4000,
      category: 'Salary',
      description: 'Pay',
      date: '2026-05-01',
      paymentMethod: 'Bank Transfer',
      createdAt: '2026-05-01T00:00:00Z',
    },
    {
      id: 'e1',
      type: 'expense',
      amount: 3400,
      category: 'Housing',
      description: 'Rent+stuff',
      date: '2026-05-02',
      paymentMethod: 'Checking',
      createdAt: '2026-05-02T00:00:00Z',
    },
  ];

  const profile = (target: number): UserProfile => ({
    username: 'sam',
    displayName: 'Sam',
    currency: 'USD',
    targetSavingsRate: target,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  });

  it('uses the profile target savings rate instead of the default 20%', () => {
    // 15% savings rate: below default 20% target, above a 10% target.
    const defaultInsights = generateInsights(baseTxs, [], [], '2026-05', 'USD');
    expect(defaultInsights.map((i) => i.id)).not.toContain('strong-savings');

    const relaxed = generateInsights(baseTxs, [], [], '2026-05', 'USD', {
      profile: profile(10),
    });
    expect(relaxed.map((i) => i.id)).toContain('strong-savings');

    const strict = generateInsights(baseTxs, [], [], '2026-05', 'USD', {
      profile: profile(40),
    });
    expect(strict.map((i) => i.id)).not.toContain('strong-savings');
  });

  it('does not throw when accounts/debts context is supplied and still returns insights', () => {
    const insights = generateInsights(baseTxs, [], [], '2026-05', 'USD', {
      accounts: [acct({ id: 'cc', type: 'credit', balance: 4000, creditLimit: 5000 })],
      debts: [debt({ id: 'd', balance: 9000, apr: 21, minimumPayment: 200 })],
      profile: profile(20),
    });
    expect(insights.length).toBeGreaterThan(0);
    for (const i of insights) {
      expect(i.id).toBeTruthy();
      expect(i.title).toBeTruthy();
      expect(['info', 'success', 'warning', 'danger']).toContain(i.severity);
    }
  });
});
