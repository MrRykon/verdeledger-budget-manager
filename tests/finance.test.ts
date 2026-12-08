import { describe, expect, it } from 'vitest';
import type { Budget, RecurringItem, SavingsGoal, Transaction } from '../src/types/finance';
import {
  advanceRecurringDate,
  calculateBudgetProgress,
  calculateCategoryBreakdown,
  calculateGoalProgress,
  calculateMonthlySummary,
  calculateMonthlyTrends,
  estimateMonthlyRecurringTotals,
  filterAndSortTransactions,
  generateInsights,
  getBudgetAlerts,
  getRecentMonthKeys,
} from '../src/utils/finance';

const sampleTransactions: Transaction[] = [
  {
    id: 'tx-1',
    type: 'income',
    amount: 5000,
    category: 'Salary',
    description: 'Monthly paycheck',
    date: '2026-05-01',
    paymentMethod: 'Bank Transfer',
    createdAt: '2026-05-01T09:00:00Z',
  },
  {
    id: 'tx-2',
    type: 'expense',
    amount: 1500,
    category: 'Housing',
    description: 'Apartment rent',
    date: '2026-05-02',
    paymentMethod: 'Checking',
    createdAt: '2026-05-02T10:00:00Z',
  },
  {
    id: 'tx-3',
    type: 'expense',
    amount: 400,
    category: 'Groceries',
    description: 'Supermarket run',
    date: '2026-05-05',
    paymentMethod: 'Credit Card',
    notes: 'Weekly produce',
    createdAt: '2026-05-05T14:00:00Z',
  },
  {
    id: 'tx-4',
    type: 'expense',
    amount: 250,
    category: 'Dining',
    description: 'Bistro dinner',
    date: '2026-05-10',
    paymentMethod: 'Credit Card',
    createdAt: '2026-05-10T20:00:00Z',
  },
  {
    id: 'tx-5',
    type: 'income',
    amount: 3200,
    category: 'Freelance',
    description: 'Client project',
    date: '2026-04-15',
    paymentMethod: 'Bank Transfer',
    createdAt: '2026-04-15T12:00:00Z',
  },
  {
    id: 'tx-6',
    type: 'expense',
    amount: 3500,
    category: 'Travel',
    description: 'Flight & hotel',
    date: '2026-04-20',
    paymentMethod: 'Credit Card',
    createdAt: '2026-04-20T18:00:00Z',
  },
];

describe('finance utilities', () => {
  describe('calculateMonthlySummary & calculateMonthlyTrends', () => {
    it('computes income, expenses, net cash flow, and savings rate for a month', () => {
      const summary = calculateMonthlySummary(sampleTransactions, '2026-05');
      expect(summary.monthKey).toBe('2026-05');
      expect(summary.income).toBe(5000);
      expect(summary.expenses).toBe(2150);
      expect(summary.netCashFlow).toBe(2850);
      expect(summary.savingsRate).toBeCloseTo(57, 5);
      expect(summary.transactionCount).toBe(4);
    });

    it('handles deficit months and zero-income months safely', () => {
      const april = calculateMonthlySummary(sampleTransactions, '2026-04');
      expect(april.netCashFlow).toBe(-300);
      expect(april.savingsRate).toBeCloseTo((-300 / 3200) * 100, 4);

      const empty = calculateMonthlySummary(sampleTransactions, '2026-01');
      expect(empty.income).toBe(0);
      expect(empty.expenses).toBe(0);
      expect(empty.netCashFlow).toBe(0);
      expect(empty.savingsRate).toBe(0);
      expect(empty.transactionCount).toBe(0);
    });

    it('returns recent month keys in chronological order across year boundaries', () => {
      const keys = getRecentMonthKeys(6, '2026-02');
      expect(keys).toEqual([
        '2025-09',
        '2025-10',
        '2025-11',
        '2025-12',
        '2026-01',
        '2026-02',
      ]);

      const trends = calculateMonthlyTrends(sampleTransactions, 2, '2026-05');
      expect(trends.map((t) => t.monthKey)).toEqual(['2026-04', '2026-05']);
      expect(trends[0].expenses).toBe(3500);
      expect(trends[1].income).toBe(5000);
    });
  });

  describe('calculateCategoryBreakdown', () => {
    it('aggregates and sorts expenses by category with accurate percentages', () => {
      const breakdown = calculateCategoryBreakdown(sampleTransactions, 'expense', '2026-05');
      expect(breakdown.map((b) => b.category)).toEqual(['Housing', 'Groceries', 'Dining']);
      expect(breakdown[0].amount).toBe(1500);
      expect(breakdown[0].percentage).toBeCloseTo((1500 / 2150) * 100, 4);
      const totalPct = breakdown.reduce((acc, item) => acc + item.percentage, 0);
      expect(totalPct).toBeCloseTo(100, 4);
    });
  });

  describe('calculateBudgetProgress & getBudgetAlerts', () => {
    const budgets: Budget[] = [
      { id: 'b-ok', category: 'Housing', limit: 2000 }, // 1500 / 2000 = 75% -> ok
      { id: 'b-warn', category: 'Groceries', limit: 500 }, // 400 / 500 = 80% -> warning (boundary)
      { id: 'b-100', category: 'Dining', limit: 250 }, // 250 / 250 = 100% -> warning (not >100)
      { id: 'b-over', category: 'Travel', limit: 200 }, // 3500 / 200 in 2026-04 -> exceeded
      { id: 'b-zero', category: 'Entertainment', limit: 0 }, // 0 spent -> ok
    ];

    it('classifies ok, warning (>=80% & <=100%), and exceeded (>100%) thresholds accurately', () => {
      const mayProgress = calculateBudgetProgress(budgets, sampleTransactions, '2026-05');
      const byCategory = Object.fromEntries(mayProgress.map((p) => [p.budget.category, p]));

      expect(byCategory.Housing.status).toBe('ok');
      expect(byCategory.Housing.percentage).toBeCloseTo(75, 4);
      expect(byCategory.Housing.remaining).toBe(500);

      expect(byCategory.Groceries.status).toBe('warning');
      expect(byCategory.Groceries.percentage).toBeCloseTo(80, 4);

      expect(byCategory.Dining.status).toBe('warning');
      expect(byCategory.Dining.percentage).toBeCloseTo(100, 4);

      expect(byCategory.Entertainment.status).toBe('ok');
      expect(byCategory.Entertainment.percentage).toBe(0);

      const mayAlerts = getBudgetAlerts(mayProgress);
      expect(mayAlerts.map((a) => a.budget.category)).toEqual(['Dining', 'Groceries']);

      const aprilProgress = calculateBudgetProgress(
        [{ id: 'b-travel', category: 'Travel', limit: 3000 }],
        sampleTransactions,
        '2026-04'
      );
      expect(aprilProgress[0].status).toBe('exceeded');
      expect(aprilProgress[0].remaining).toBe(-500);
      expect(aprilProgress[0].percentage).toBeCloseTo((3500 / 3000) * 100, 4);
    });

    it('marks zero-limit budgets with spending > 0 as exceeded', () => {
      const progress = calculateBudgetProgress(
        [{ id: 'b-zero-spent', category: 'Dining', limit: 0 }],
        sampleTransactions,
        '2026-05'
      );
      expect(progress[0].status).toBe('exceeded');
      expect(progress[0].percentage).toBe(100);
      expect(progress[0].remaining).toBe(-250);
    });
  });

  describe('filterAndSortTransactions', () => {
    it('filters by search query, type, category, and month, and sorts properly', () => {
      const searchMatches = filterAndSortTransactions(sampleTransactions, {
        search: 'produce',
      });
      expect(searchMatches.map((t) => t.id)).toEqual(['tx-3']);

      const expensesByAmount = filterAndSortTransactions(sampleTransactions, {
        type: 'expense',
        monthKey: '2026-05',
        sortBy: 'amount-asc',
      });
      expect(expensesByAmount.map((t) => t.id)).toEqual(['tx-4', 'tx-3', 'tx-2']);

      const byCategory = filterAndSortTransactions(sampleTransactions, {
        category: 'Salary',
      });
      expect(byCategory.map((t) => t.id)).toEqual(['tx-1']);
    });
  });

  describe('calculateGoalProgress', () => {
    it('calculates completion, capping at 100%, remaining amount, and daysRemaining', () => {
      const goal: SavingsGoal = {
        id: 'g-1',
        name: 'Emergency Fund',
        targetAmount: 10000,
        currentAmount: 4500,
        deadline: '2026-06-15',
        createdAt: '2026-01-01T00:00:00Z',
      };
      const result = calculateGoalProgress(goal, new Date(2026, 5, 1)); // June 1, 2026
      expect(result.percentage).toBeCloseTo(45, 4);
      expect(result.remaining).toBe(5500);
      expect(result.isCompleted).toBe(false);
      expect(result.daysRemaining).toBe(14);

      const funded: SavingsGoal = {
        ...goal,
        currentAmount: 12000,
      };
      const fundedResult = calculateGoalProgress(funded, new Date(2026, 5, 1));
      expect(fundedResult.percentage).toBe(100);
      expect(fundedResult.remaining).toBe(0);
      expect(fundedResult.isCompleted).toBe(true);
    });
  });

  describe('recurring utilities', () => {
    it('advances recurring dates accurately including month-end clamping', () => {
      expect(advanceRecurringDate('2026-05-01', 'weekly')).toBe('2026-05-08');
      expect(advanceRecurringDate('2026-05-01', 'biweekly')).toBe('2026-05-15');
      expect(advanceRecurringDate('2026-01-31', 'monthly')).toBe('2026-02-28');
      expect(advanceRecurringDate('2026-01-31', 'quarterly')).toBe('2026-04-30');
      expect(advanceRecurringDate('2024-02-29', 'yearly')).toBe('2025-02-28');
    });

    it('estimates monthly recurring totals ignoring inactive items', () => {
      const items: RecurringItem[] = [
        {
          id: 'r-1',
          name: 'Salary',
          type: 'income',
          amount: 2000,
          category: 'Salary',
          frequency: 'biweekly',
          nextDueDate: '2026-05-15',
          paymentMethod: 'Bank Transfer',
          isActive: true,
        },
        {
          id: 'r-2',
          name: 'Rent',
          type: 'expense',
          amount: 1500,
          category: 'Housing',
          frequency: 'monthly',
          nextDueDate: '2026-06-01',
          paymentMethod: 'Checking',
          isActive: true,
        },
        {
          id: 'r-3',
          name: 'Paused Gym',
          type: 'expense',
          amount: 100,
          category: 'Healthcare',
          frequency: 'monthly',
          nextDueDate: '2026-06-01',
          paymentMethod: 'Credit Card',
          isActive: false,
        },
      ];

      const totals = estimateMonthlyRecurringTotals(items);
      expect(totals.monthlyIncome).toBeCloseTo(2000 * (26 / 12), 4);
      expect(totals.monthlyExpenses).toBeCloseTo(1500, 4);
      expect(totals.netMonthlyRecurring).toBeCloseTo(totals.monthlyIncome - 1500, 4);
    });
  });

  describe('generateInsights', () => {
    it('generates actionable insights for active months and fallback for empty months', () => {
      const emptyInsights = generateInsights(sampleTransactions, [], [], '2026-01');
      expect(emptyInsights).toHaveLength(1);
      expect(emptyInsights[0].id).toBe('no-transactions');

      const mayInsights = generateInsights(
        sampleTransactions,
        [{ id: 'b-1', category: 'Groceries', limit: 450 }],
        [
          {
            id: 'g-1',
            name: 'Laptop',
            targetAmount: 1000,
            currentAmount: 1000,
            deadline: '2026-12-31',
            createdAt: '2026-01-01T00:00:00Z',
          },
        ],
        '2026-05'
      );
      const ids = mayInsights.map((i) => i.id);
      expect(ids).toContain('strong-savings');
      expect(ids).toContain('budget-warning');
      expect(ids).toContain('top-category');
      expect(ids).toContain('goals-completed');
    });
  });
});
