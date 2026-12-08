import { describe, expect, it } from 'vitest';
import type {
  Budget,
  CategoryRule,
  FinanceState,
  FinancialAccount,
  RecurringItem,
  Transaction,
  UserProfile,
} from '../src/types/finance';
import {
  applyCategoryRulesToTransaction,
  calculate503020Breakdown,
  calculateBudgetProgress,
  calculateCashFlowForecast,
  calculateCategoryBreakdown,
  calculateFinancialHealthScore,
  filterAndSortTransactions,
  getTransactionSlices,
  matchCategoryRule,
} from '../src/utils/finance';

describe('v3 smart finance utilities', () => {
  describe('split transactions & tags', () => {
    const splitTx: Transaction = {
      id: 'tx-split',
      type: 'expense',
      amount: 120,
      category: 'Shopping',
      description: 'Target Run',
      date: '2026-05-10',
      paymentMethod: 'Credit Card',
      tags: ['household', 'weekly'],
      splits: [
        { id: 's1', category: 'Groceries', amount: 75 },
        { id: 's2', category: 'Healthcare', amount: 25 },
      ],
      createdAt: '2026-05-10T10:00:00Z',
    };

    it('attributes split slices + remainder to each category without double-counting', () => {
      const slices = getTransactionSlices(splitTx);
      expect(slices).toEqual([
        { category: 'Groceries', amount: 75 },
        { category: 'Healthcare', amount: 25 },
        { category: 'Shopping', amount: 20 },
      ]);

      const breakdown = calculateCategoryBreakdown([splitTx], 'expense', '2026-05');
      const total = breakdown.reduce((s, item) => s + item.amount, 0);
      expect(total).toBe(120);
      expect(Object.fromEntries(breakdown.map((b) => [b.category, b.amount]))).toEqual({
        Groceries: 75,
        Healthcare: 25,
        Shopping: 20,
      });

      const budgets: Budget[] = [
        { id: 'b1', category: 'Groceries', limit: 100 },
        { id: 'b2', category: 'Shopping', limit: 100 },
      ];
      const progress = calculateBudgetProgress(budgets, [splitTx], '2026-05');
      expect(progress.find((p) => p.budget.category === 'Groceries')?.spent).toBe(75);
      expect(progress.find((p) => p.budget.category === 'Shopping')?.spent).toBe(20);
    });

    it('filters transactions by tag case-insensitively', () => {
      const other: Transaction = {
        id: 'tx-other',
        type: 'expense',
        amount: 15,
        category: 'Dining',
        description: 'Coffee',
        date: '2026-05-11',
        paymentMethod: 'Cash',
        tags: ['work'],
        createdAt: '2026-05-11T08:00:00Z',
      };
      expect(
        filterAndSortTransactions([splitTx, other], { tag: 'HOUSEHOLD' }).map((t) => t.id)
      ).toEqual(['tx-split']);
    });
  });

  describe('auto-categorization rules', () => {
    const rules: CategoryRule[] = [
      {
        id: 'r-disabled',
        matchText: 'starbucks',
        matchField: 'any',
        category: 'Shopping',
        enabled: false,
        createdAt: '2026-05-01T00:00:00Z',
      },
      {
        id: 'r-merchant',
        matchText: 'starbucks',
        matchField: 'merchant',
        category: 'Dining',
        type: 'expense',
        tags: ['coffee', 'daily'],
        enabled: true,
        createdAt: '2026-05-01T00:00:00Z',
      },
      {
        id: 'r-desc',
        matchText: 'payroll',
        matchField: 'description',
        category: 'Salary',
        type: 'income',
        tags: ['paycheck'],
        enabled: true,
        createdAt: '2026-05-01T00:00:00Z',
      },
    ];

    it('matches enabled rules by field and optional type and merges tags without duplicates', () => {
      const tx = {
        description: 'POS PURCHASE 991',
        merchantName: 'Starbucks #402',
        type: 'expense' as const,
        category: 'Other',
        tags: ['daily'],
      };

      expect(matchCategoryRule(tx, rules)?.id).toBe('r-merchant');
      const applied = applyCategoryRulesToTransaction(tx, rules);
      expect(applied.changed).toBe(true);
      expect(applied.tx.category).toBe('Dining');
      expect(applied.tx.tags).toEqual(['daily', 'coffee']);

      // Wrong type should not match r-merchant
      expect(
        matchCategoryRule(
          { description: 'Refund', merchantName: 'Starbucks', type: 'income' },
          rules
        )
      ).toBeNull();
    });
  });

  describe('50/30/20 breakdown, Financial Health Score & 30-day Cash-Flow Forecast', () => {
    it('calculates 50/30/20 breakdown including split categories', () => {
      const txs: Transaction[] = [
        {
          id: 'inc',
          type: 'income',
          amount: 5000,
          category: 'Salary',
          description: 'Pay',
          date: '2026-05-01',
          paymentMethod: 'Bank Transfer',
          createdAt: '2026-05-01T00:00:00Z',
        },
        {
          id: 'rent',
          type: 'expense',
          amount: 2000,
          category: 'Housing',
          description: 'Rent',
          date: '2026-05-02',
          paymentMethod: 'Checking',
          createdAt: '2026-05-02T00:00:00Z',
        },
        {
          id: 'split',
          type: 'expense',
          amount: 1000,
          category: 'Entertainment', // Want
          description: 'Mixed',
          date: '2026-05-03',
          paymentMethod: 'Credit Card',
          splits: [{ id: 's1', category: 'Groceries', amount: 400 }], // Need (400) + Want remainder (600)
          createdAt: '2026-05-03T00:00:00Z',
        },
      ];

      const bd = calculate503020Breakdown(txs, '2026-05');
      expect(bd.income).toBe(5000);
      expect(bd.needs.amount).toBe(2400); // 48%
      expect(bd.needs.percentageOfIncome).toBeCloseTo(48, 1);
      expect(bd.needs.status).toBe('on-track');
      expect(bd.wants.amount).toBe(600); // 12%
      expect(bd.wants.status).toBe('on-track');
      expect(bd.savings.amount).toBe(2000); // 40%
      expect(bd.savings.status).toBe('on-track');
    });

    it('computes Financial Health Score (0-100) and factor breakdown', () => {
      const state: FinanceState = {
        transactions: [
          {
            id: 'i1',
            type: 'income',
            amount: 5000,
            category: 'Salary',
            description: 'Pay',
            date: '2026-05-01',
            paymentMethod: 'Checking',
            createdAt: '2026-05-01T00:00:00Z',
          },
          {
            id: 'e1',
            type: 'expense',
            amount: 2000,
            category: 'Housing',
            description: 'Rent',
            date: '2026-05-02',
            paymentMethod: 'Checking',
            createdAt: '2026-05-02T00:00:00Z',
          },
        ],
        budgets: [{ id: 'b1', category: 'Housing', limit: 3000 }],
        goals: [
          {
            id: 'g1',
            name: 'Emergency',
            targetAmount: 10000,
            currentAmount: 10000,
            deadline: '2026-12-31',
            createdAt: '2026-01-01T00:00:00Z',
          },
        ],
        recurring: [],
        accounts: [
          {
            id: 'a1',
            name: 'Savings',
            type: 'savings',
            balance: 12000,
            currency: 'USD',
            source: 'manual',
            createdAt: '2026-01-01T00:00:00Z',
          },
        ],
        debts: [],
        customExpenseCategories: [],
        customIncomeCategories: [],
        rules: [],
        currency: 'USD',
      };
      const profile: UserProfile = {
        username: 'alex',
        displayName: 'Alex',
        currency: 'USD',
        targetSavingsRate: 20,
        emergencyFundMonths: 6,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      };

      const health = calculateFinancialHealthScore(state, profile, '2026-05');
      expect(health.score).toBe(100);
      expect(health.grade).toBe('Excellent');
      expect(health.factors).toHaveLength(5);
    });

    it('projects 30-day cash-flow forecast from liquid accounts and active recurring items', () => {
      const accounts: FinancialAccount[] = [
        {
          id: 'chk',
          name: 'Checking',
          type: 'checking',
          balance: 2000,
          currency: 'USD',
          source: 'manual',
          createdAt: '2026-01-01T00:00:00Z',
        },
        {
          id: 'cc',
          name: 'Credit Card',
          type: 'credit',
          balance: 500, // non-liquid, excluded from starting liquid balance
          currency: 'USD',
          source: 'manual',
          createdAt: '2026-01-01T00:00:00Z',
        },
      ];
      const recurring: RecurringItem[] = [
        {
          id: 'r-rent',
          name: 'Rent',
          type: 'expense',
          amount: 1500,
          category: 'Housing',
          frequency: 'monthly',
          nextDueDate: '2026-05-05',
          paymentMethod: 'Checking',
          isActive: true,
        },
        {
          id: 'r-pay',
          name: 'Paycheck',
          type: 'income',
          amount: 2500,
          category: 'Salary',
          frequency: 'biweekly',
          nextDueDate: '2026-05-10',
          paymentMethod: 'Bank Transfer',
          isActive: true,
        },
        {
          id: 'r-paused',
          name: 'Paused',
          type: 'expense',
          amount: 999,
          category: 'Other',
          frequency: 'monthly',
          nextDueDate: '2026-05-03',
          paymentMethod: 'Checking',
          isActive: false,
        },
      ];

      const forecast = calculateCashFlowForecast(
        accounts,
        recurring,
        30,
        new Date(2026, 4, 1) // May 1, 2026 -> window May 1..May 31
      );

      expect(forecast.startingLiquidBalance).toBe(2000);
      expect(forecast.projectedOutflows).toBe(1500);
      expect(forecast.projectedInflows).toBe(5000); // May 10 & May 24
      expect(forecast.lowestProjectedBalance).toBe(500); // after May 5 rent
      expect(forecast.projectedEndingBalance).toBe(5500);
      expect(forecast.events).toHaveLength(3);
    });
  });
});
