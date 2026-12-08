import { act, renderHook } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { FinanceProvider, useFinance } from '../src/store/FinanceContext';
import type { FinanceState } from '../src/types/finance';
import {
  DEPOSIT_METHOD_OPTIONS,
  calculateAvailableDate,
  calculateCashAvailability,
  getDefaultClearingDays,
  getDepositMethodLabel,
  isIncomeAvailable,
} from '../src/utils/finance';

const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) =>
  React.createElement(FinanceProvider, { username: 'paychecktester', children });

describe('v7 Paycheck Received vs. Available Dates', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  describe('DEPOSIT_METHOD_OPTIONS & calculateAvailableDate', () => {
    it('provides smart clearing defaults and plain-English labels', () => {
      expect(DEPOSIT_METHOD_OPTIONS).toHaveLength(5);
      expect(getDefaultClearingDays('direct_deposit')).toBe(0);
      expect(getDefaultClearingDays('cash')).toBe(0);
      expect(getDefaultClearingDays('mobile_check')).toBe(1);
      expect(getDefaultClearingDays('paper_check')).toBe(2);
      expect(getDefaultClearingDays('bank_transfer')).toBe(2);
      expect(getDepositMethodLabel('paper_check')).toBe('Paper Check');
      expect(getDepositMethodLabel('mobile_check')).toBe('Mobile Check Deposit');
    });

    it('returns receivedDate when clearingDays is 0 and skips Sat/Sun when businessDaysOnly is true', () => {
      // 2026-12-04 is a Friday
      expect(calculateAvailableDate('2026-12-04', 0)).toBe('2026-12-04');
      // Friday + 1 business day = Monday Dec 7 (skips Sat Dec 5 & Sun Dec 6)
      expect(calculateAvailableDate('2026-12-04', 1, true)).toBe('2026-12-07');
      // Friday + 2 business days = Tuesday Dec 8
      expect(calculateAvailableDate('2026-12-04', 2, true)).toBe('2026-12-08');
      // Calendar days mode does not skip weekends
      expect(calculateAvailableDate('2026-12-04', 2, false)).toBe('2026-12-06');
    });

    it('evaluates isIncomeAvailable accurately against asOfDate', () => {
      expect(
        isIncomeAvailable(
          { receivedDate: '2026-12-04', availableDate: '2026-12-08' },
          '2026-12-07'
        )
      ).toBe(false);
      expect(
        isIncomeAvailable(
          { receivedDate: '2026-12-04', availableDate: '2026-12-08' },
          '2026-12-08'
        )
      ).toBe(true);
    });
  });

  describe('calculateCashAvailability (Money Log + Budget Sheet without double-counting)', () => {
    it('separates Available Now vs. Clearing Soon checks without double-counting synced sheet items', () => {
      const month = '2026-12';
      const asOf = '2026-12-07';
      const state: FinanceState = {
        transactions: [
          {
            id: 'tx-dd',
            type: 'income',
            amount: 2000,
            category: 'Salary',
            description: 'Direct Deposit Paycheck',
            date: '2026-12-01',
            paymentMethod: 'Bank Transfer',
            depositMethod: 'direct_deposit',
            receivedDate: '2026-12-01',
            clearingDays: 0,
            availableDate: '2026-12-01',
            createdAt: '2026-12-01T00:00:00Z',
          },
          {
            id: 'tx-check',
            type: 'income',
            amount: 950,
            category: 'Freelance',
            description: 'Client Paper Check',
            date: '2026-12-07',
            paymentMethod: 'Check',
            depositMethod: 'paper_check',
            receivedDate: '2026-12-07',
            clearingDays: 2,
            availableDate: '2026-12-09',
            createdAt: '2026-12-07T00:00:00Z',
          },
          {
            id: 'tx-synced-sheet',
            type: 'income',
            amount: 1500,
            category: 'Salary',
            description: 'Synced Sheet Income',
            date: '2026-12-07',
            paymentMethod: 'Budget Sheet',
            source: 'sheet',
            sheetItemId: 'sheet-inc:inc-synced',
            depositMethod: 'mobile_check',
            receivedDate: '2026-12-07',
            clearingDays: 2,
            availableDate: '2026-12-09',
            createdAt: '2026-12-07T00:00:00Z',
          },
          {
            id: 'tx-exp',
            type: 'expense',
            amount: 600,
            category: 'Housing',
            description: 'Utilities & Groceries',
            date: '2026-12-02',
            paymentMethod: 'Checking',
            createdAt: '2026-12-02T00:00:00Z',
          },
        ],
        budgets: [],
        goals: [],
        recurring: [],
        accounts: [],
        debts: [],
        rules: [],
        customExpenseCategories: [],
        customIncomeCategories: [],
        currency: 'USD',
        worksheets: {
          [month]: {
            monthKey: month,
            incomeSources: [
              {
                id: 'inc-synced',
                name: 'Synced Sheet Income',
                amount: 1500,
                depositMethod: 'mobile_check',
                receivedDate: '2026-12-07',
                clearingDays: 2,
                availableDate: '2026-12-09',
              },
              {
                id: 'inc-unsynced',
                name: 'Bonus Paper Check',
                amount: 400,
                depositMethod: 'paper_check',
                receivedDate: '2026-12-07',
                clearingDays: 3,
                availableDate: '2026-12-10',
              },
            ],
            taxesCurrent: 0,
            taxesFuture: 0,
            expenses: [{ id: 'e1', name: 'Internet', current: 100, future: 100 }],
            debts: [],
            earningsGrids: [],
            updatedAt: '2026-12-07T00:00:00Z',
          },
        },
      };

      const avail = calculateCashAvailability(state, month, asOf);
      expect(avail.availableIncome).toBe(2000);
      // 950 (tx-check) + 1500 (synced sheet once) + 400 (unsynced sheet) = 2850
      expect(avail.pendingIncome).toBe(2850);
      // 2000 available - (600 ledger + 100 sheet) = 1300
      expect(avail.availableLeftOver).toBe(1300);
      expect(avail.pendingChecks).toHaveLength(3);
      expect(avail.pendingChecks[0].daysUntilAvailable).toBe(2);
      expect(avail.pendingChecks[2].name).toBe('Bonus Paper Check');
      expect(avail.pendingChecks[2].daysUntilAvailable).toBe(3);
    });
  });

  describe('FinanceContext automatic clearing date computation & propagation', () => {
    it('auto-computes availableDate on addTransaction/updateTransaction, logRecurringAsTransaction, and syncWorksheetToTransactions', () => {
      const { result } = renderHook(() => useFinance(), { wrapper });

      let txId = '';
      act(() => {
        txId = result.current.addTransaction({
          type: 'income',
          amount: 800,
          category: 'Salary',
          description: 'Paper Paycheck',
          date: '2026-12-04',
          paymentMethod: 'Check',
          depositMethod: 'paper_check',
          receivedDate: '2026-12-04',
          clearingDays: 2,
        }).id;
      });
      expect(result.current.transactions[0].availableDate).toBe('2026-12-08');

      act(() => {
        result.current.updateTransaction(txId, { availableDate: '2026-12-11' });
      });
      expect(result.current.transactions[0].availableDate).toBe('2026-12-11');

      let recId = '';
      act(() => {
        recId = result.current.addRecurring({
          name: 'Biweekly Paper Check',
          type: 'income',
          amount: 1200,
          category: 'Salary',
          frequency: 'biweekly',
          nextDueDate: '2026-12-04',
          paymentMethod: 'Check',
          isActive: true,
          depositMethod: 'paper_check',
          clearingDays: 2,
        }).id;
      });

      act(() => {
        result.current.logRecurringAsTransaction(recId, '2026-12-04');
      });
      expect(result.current.transactions[0]).toMatchObject({
        description: 'Biweekly Paper Check',
        depositMethod: 'paper_check',
        receivedDate: '2026-12-04',
        clearingDays: 2,
        availableDate: '2026-12-08',
      });

      act(() => {
        result.current.updateWorksheet('2026-12', (prev) => ({
          ...prev,
          incomeSources: [
            {
              id: 'inc-ws',
              name: 'Sheet Check',
              amount: 600,
              depositMethod: 'mobile_check',
              receivedDate: '2026-12-07',
              clearingDays: 1,
              availableDate: '2026-12-08',
            },
          ],
        }));
      });

      act(() => {
        result.current.syncWorksheetToTransactions('2026-12');
      });
      const synced = result.current.transactions.find(
        (t) => t.sheetItemId === 'sheet-inc:inc-ws'
      );
      expect(synced).toMatchObject({
        depositMethod: 'mobile_check',
        receivedDate: '2026-12-07',
        clearingDays: 1,
        availableDate: '2026-12-08',
      });
    });
  });
});
