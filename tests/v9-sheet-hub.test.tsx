import '@testing-library/jest-dom/vitest';
import React from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { TransactionsView } from '../src/features/TransactionsView';
import { WorksheetView } from '../src/features/WorksheetView';
import { FinanceProvider, useFinance } from '../src/store/FinanceContext';
import type { MonthlyWorksheet } from '../src/types/finance';
import { matchPlaidTransactionToSheetOption } from '../src/utils/finance';
import { getMonthKey } from '../src/utils/format';
import { getBudgetSheetOptions } from '../src/utils/worksheet';
import { readSavedState, renderWithProviders, seedStorage, thisMonthDate } from './helpers';

const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <FinanceProvider username="v9tester">{children}</FinanceProvider>
);

describe('v9 Budget Sheet as Master Hub (Except Debts) + Pickers + Plaid Pull', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  describe('getBudgetSheetOptions & matchPlaidTransactionToSheetOption', () => {
    it('extracts income (including linked Daily Pay Tracker) and nested expense leaves while excluding debts', () => {
      const sheet: MonthlyWorksheet = {
        monthKey: '2026-12',
        incomeSources: [
          {
            id: 'inc-job',
            name: 'Main Job',
            amount: 0,
            linkedGridId: 'g1',
            depositMethod: 'paper_check',
            receivedDate: '2026-12-07',
            clearingDays: 2,
            availableDate: '2026-12-09',
          },
        ],
        taxesCurrent: 0,
        taxesFuture: 0,
        expenses: [
          { id: 'exp-rent', name: 'Housing', current: 1400, future: 1450 },
          {
            id: 'exp-subs',
            name: 'Subscriptions',
            current: 0,
            future: 0,
            children: [
              { id: 'exp-stream', name: 'Streaming', current: 25, future: 25 },
            ],
          },
        ],
        debts: [{ id: 'debt-car', name: 'Car Loan', current: 350, future: 350 }],
        earningsGrids: [
          {
            id: 'g1',
            name: 'Weekly Gig',
            days: {
              mon: [500, 500, 500, 500],
              tue: [0, 0, 0, 0],
              wed: [0, 0, 0, 0],
              thu: [0, 0, 0, 0],
              fri: [0, 0, 0, 0],
              sat: [0, 0, 0, 0],
              sun: [0, 0, 0, 0],
            },
            adjustment: [0, 0, 0, 0],
          },
        ],
        updatedAt: '2026-12-07T00:00:00Z',
      };

      const incomeOpts = getBudgetSheetOptions(sheet, 'income');
      expect(incomeOpts).toHaveLength(1);
      expect(incomeOpts[0]).toMatchObject({
        sheetItemId: 'inc:inc-job',
        amount: 2000,
        depositMethod: 'paper_check',
        clearingDays: 2,
        availableDate: '2026-12-09',
      });

      const expOpts = getBudgetSheetOptions(sheet, 'expense');
      expect(expOpts.map((o) => o.sheetItemId)).toEqual(['exp:exp-rent', 'exp:exp-stream']);
      expect(expOpts[1]).toMatchObject({
        label: 'Subscriptions › Streaming',
        category: 'Subscriptions',
        amount: 25,
      });
      // Debts stay completely separate
      expect(expOpts.some((o) => o.name === 'Car Loan')).toBe(false);

      const matched = matchPlaidTransactionToSheetOption(
        { description: 'Streaming Video Plus', category: 'Subscriptions', type: 'expense' },
        expOpts
      );
      expect(matched?.sheetItemId).toBe('exp:exp-stream');
    });
  });

  describe('Auto-Sync to Regular Bills & Monthly Limits (Except Debts) + Plaid Sync/Pull', () => {
    it('auto-syncs recurring & budgets on sheet edits, cleans deleted rows, preserves manual rows, and keeps debts independent', () => {
      const month = getMonthKey();
      const { result } = renderHook(() => useFinance(), { wrapper });

      act(() => {
        result.current.addRecurring({
          name: 'Manual Gym',
          type: 'expense',
          amount: 45,
          category: 'Healthcare',
          frequency: 'monthly',
          nextDueDate: thisMonthDate(15),
          paymentMethod: 'Checking',
          isActive: true,
        });
        result.current.upsertBudget('Dining', 200);
        result.current.updateWorksheet(month, (prev) => ({
          ...prev,
          incomeSources: [{ id: 'i1', name: 'Main Job', amount: 4000 }],
          expenses: [
            { id: 'e1', name: 'Housing', current: 1400, future: 1450 },
            {
              id: 'e2',
              name: 'Subscriptions',
              current: 0,
              future: 0,
              children: [{ id: 'e2a', name: 'Streaming', current: 20, future: 25 }],
            },
          ],
          debts: [{ id: 'd1', name: 'Student Loan', current: 300, future: 300 }],
        }));
      });

      // Auto-synced recurring, budgets & debts
      expect(result.current.debts).toHaveLength(1);
      expect(result.current.debts[0]).toMatchObject({ name: 'Student Loan', minimumPayment: 300, sheetItemId: 'debt:d1' });
      expect(result.current.recurring.some((r) => r.sheetItemId === 'inc:i1' && r.amount === 4000)).toBe(true);
      expect(result.current.recurring.some((r) => r.sheetItemId === 'exp:e2a' && r.amount === 20)).toBe(true);
      expect(result.current.recurring.some((r) => r.name === 'Manual Gym' && !r.sheetItemId)).toBe(true);
      expect(result.current.budgets.find((b) => b.sheetItemId === 'exp:e1')?.limit).toBe(1450);
      expect(result.current.budgets.find((b) => b.category === 'Dining' && !b.sheetItemId)?.limit).toBe(200);

      // Delete Streaming from sheet -> removes sheet-linked recurring item, keeps manual items
      act(() => {
        result.current.updateWorksheet(month, (prev) => ({
          ...prev,
          expenses: [{ id: 'e1', name: 'Housing', current: 1400, future: 1450 }],
        }));
      });
      expect(result.current.recurring.some((r) => r.sheetItemId === 'exp:e2a')).toBe(false);
      expect(result.current.recurring.some((r) => r.name === 'Manual Gym')).toBe(true);
    });

    it('syncPlaidData auto-matches sheetItemId (no double-count) and applyPlaidTransactionsToWorksheet pulls bank amounts into sheet', () => {
      const month = getMonthKey();
      const { result } = renderHook(() => useFinance(), { wrapper });

      act(() => {
        result.current.updateWorksheet(month, (prev) => ({
          ...prev,
          incomeSources: [{ id: 'i1', name: 'Acme Payroll', amount: 3000 }],
          expenses: [{ id: 'e1', name: 'Housing', current: 0, future: 1500 }],
        }));
      });

      act(() => {
        result.current.syncPlaidData(
          [
            {
              name: 'Summit Checking',
              institutionName: 'Summit Bank',
              mask: '8821',
              type: 'checking',
              balance: 5200,
              currency: 'USD',
              source: 'plaid',
              plaidAccountId: 'pa-1',
              plaidItemId: 'item-1',
            },
          ],
          [
            {
              type: 'expense',
              amount: 1480,
              category: 'Housing',
              description: 'Housing Rent Portal',
              date: thisMonthDate(2),
              paymentMethod: 'Bank Transfer',
              accountId: 'pa-1',
              plaidTransactionId: 'ptx-1',
              source: 'plaid',
            },
            {
              type: 'expense',
              amount: 42,
              category: 'Dining',
              description: 'Neighborhood Cafe',
              date: thisMonthDate(3),
              paymentMethod: 'Bank Transfer',
              accountId: 'pa-1',
              plaidTransactionId: 'ptx-2',
              source: 'plaid',
            },
          ]
        );
      });

      const housingTx = result.current.transactions.find((t) => t.plaidTransactionId === 'ptx-1');
      expect(housingTx?.sheetItemId).toBe('exp:e1');

      let pullRes = { updatedCount: 0, addedCount: 0 };
      act(() => {
        pullRes = result.current.applyPlaidTransactionsToWorksheet(month);
      });
      expect(pullRes.updatedCount).toBeGreaterThanOrEqual(1);
      expect(result.current.worksheets?.[month].expenses[0].current).toBe(1480);
    });
  });

  describe('Budget-Sheet-First Quick Add & Money Log Pickers + End-to-End Master Hub Flow', () => {
    it('Quick Add auto-fills Budget Sheet income/expense without double-counting while Outside Budget Sheet adds on top', async () => {
      const user = userEvent.setup();
      const month = getMonthKey();
      seedStorage({
        profile: { username: 'hubuser', displayName: 'Hub User' },
        state: {
          accounts: [
            {
              id: 'plaid-chk',
              name: 'Everyday Checking',
              institutionName: 'Summit Bank',
              mask: '4242',
              type: 'checking',
              balance: 4000,
              currency: 'USD',
              source: 'plaid',
              plaidAccountId: 'pa-chk',
              createdAt: '2026-12-01T00:00:00Z',
            },
          ],
          worksheets: {
            [month]: {
              monthKey: month,
              incomeSources: [
                {
                  id: 'inc-main',
                  name: 'Main Job',
                  amount: 2000,
                  depositMethod: 'paper_check',
                  receivedDate: '2026-12-07',
                  clearingDays: 2,
                  availableDate: '2026-12-09',
                },
              ],
              taxesCurrent: 0,
              taxesFuture: 0,
              expenses: [
                { id: 'exp-rent', name: 'Rent', current: 1400, future: 1400 },
              ],
              debts: [{ id: 'debt-1', name: 'Car Note', current: 250, future: 250 }],
              earningsGrids: [],
              updatedAt: '2026-12-07T00:00:00Z',
            },
          },
        },
      });
      render(<App />);
      const nav = () => screen.getByRole('navigation');

      // Trigger a Budget Sheet edit in the UI so auto-sync runs (just like a user editing Budget Sheet)
      await user.click(within(nav()).getByRole('button', { name: 'Budget Sheet' }));
      const rentToday = screen.getByLabelText('Rent Today');
      fireEvent.focus(rentToday);
      fireEvent.change(rentToday, { target: { value: '1400' } });
      fireEvent.blur(rentToday);
      await user.click(within(nav()).getByRole('button', { name: 'Home' }));

      // Home starts with Budget Sheet numbers (2000 in, 1650 out = 1400 rent + 250 debt) and Bank Synced badge
      expect(screen.getAllByText('$2,000.00').length).toBeGreaterThan(0);
      expect(screen.getAllByText('$1,650.00').length).toBeGreaterThan(0);
      expect(screen.getByText(/Bank Synced \(Plaid · 1\)/i)).toBeInTheDocument();

      // 1) Quick Add Money In -> expand optional Budget Sheet link -> choose Main Job -> auto-fills $2,000 & clearing timing, zero double-count
      await user.click(screen.getByRole('button', { name: 'Add Entry' }));
      const qaDialog1 = screen.getByRole('dialog');
      await user.click(within(qaDialog1).getByRole('button', { name: /money in \(income\)/i }));
      await user.click(within(qaDialog1).getByRole('button', { name: /or link to a budget sheet item/i }));
      await user.selectOptions(within(qaDialog1).getByLabelText(/choose from budget sheet/i), 'inc:inc-main');

      expect((within(qaDialog1).getByLabelText(/amount/i) as HTMLInputElement).value).toBe('2000');
      expect((within(qaDialog1).getByLabelText(/description/i) as HTMLInputElement).value).toBe('Main Job');
      expect((within(qaDialog1).getByLabelText('Deposit Type') as HTMLSelectElement).value).toBe('paper_check');
      expect(within(qaDialog1).getByText(/Summit Bank · Everyday Checking \(••••4242\) \[Bank Synced\]/)).toBeInTheDocument();
      await user.selectOptions(within(qaDialog1).getByLabelText(/bank account \(optional\)/i), 'plaid-chk');
      await user.click(within(qaDialog1).getByRole('button', { name: /save entry/i }));

      // Still $2,000.00 incoming (zero double-counting!)
      expect(screen.getAllByText('$2,000.00').length).toBeGreaterThan(0);
      expect(readSavedState('hubuser')?.transactions[0]).toMatchObject({
        sheetItemId: 'inc:inc-main',
        amount: 2000,
        accountId: 'plaid-chk',
      });

      // 2) Quick Add Money Out -> defaults to Outside Budget Sheet Extra Expense ($35 Food) adding on top (1650 + 35 = 1685)
      await user.click(screen.getByRole('button', { name: 'Add Entry' }));
      const qaDialog2 = screen.getByRole('dialog');
      await user.click(within(qaDialog2).getByRole('button', { name: /money out \(expense\)/i }));
      expect(within(qaDialog2).queryByLabelText(/choose from budget sheet/i)).not.toBeInTheDocument();
      await user.type(within(qaDialog2).getByLabelText(/amount/i), '35');
      await user.type(within(qaDialog2).getByLabelText(/description/i), 'Street Tacos');
      await user.click(within(qaDialog2).getByRole('button', { name: /save entry/i }));

      expect(screen.getAllByText('$1,685.00').length).toBeGreaterThan(0);

      // 3) Budget Sheet auto-synced Regular Bills & Monthly Limits (with From Budget Sheet badges), Debts remain empty!
      await user.click(within(nav()).getByRole('button', { name: /^money log/i }));
      await user.click(screen.getByRole('tab', { name: /monthly limits/i }));
      expect(screen.getByText('From Budget Sheet')).toBeInTheDocument();
      expect(screen.getByRole('progressbar', { name: 'Rent limit usage' })).toBeInTheDocument();

      await user.click(screen.getByRole('tab', { name: /regular bills/i }));
      expect(screen.getAllByText('From Budget Sheet').length).toBeGreaterThanOrEqual(2);

      await user.click(within(nav()).getByRole('button', { name: 'Goals & Debts' }));
      await user.click(screen.getByRole('tab', { name: /^debts$/i }));
      expect(screen.getByText('Car Note', { selector: 'h3' })).toBeInTheDocument();
      expect(screen.getByText('Synced with Budget Sheet')).toBeInTheDocument();
    });

    it('Money Log TransactionsView modal picks Budget Sheet item and WorksheetView Pull Bank Info into Sheet works', async () => {
      const user = userEvent.setup();
      const month = getMonthKey();

      renderWithProviders(<TransactionsView />, {
        state: {
          worksheets: {
            [month]: {
              monthKey: month,
              incomeSources: [{ id: 'i-ws', name: 'Consulting', amount: 900 }],
              taxesCurrent: 0,
              taxesFuture: 0,
              expenses: [{ id: 'e-ws', name: 'Internet', current: 75, future: 75 }],
              debts: [],
              earningsGrids: [],
              updatedAt: '2026-12-07T00:00:00Z',
            },
          },
        },
      });

      await user.click(screen.getAllByRole('button', { name: /add entry/i })[0]);
      const dialog = screen.getByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: /link to a budget sheet item instead/i }));
      await user.selectOptions(within(dialog).getByLabelText('From Your Budget Sheet'), 'exp:e-ws');
      expect((within(dialog).getByLabelText(/amount/i) as HTMLInputElement).value).toBe('75');
      expect((within(dialog).getByLabelText(/what was it for/i) as HTMLInputElement).value).toBe('Internet');
      await user.click(within(dialog).getByRole('button', { name: /save entry/i }));

      expect(screen.getAllByText('Internet').length).toBeGreaterThan(0);
      expect(readSavedState()?.transactions[0]).toMatchObject({
        sheetItemId: 'exp:e-ws',
        description: 'Internet',
        amount: 75,
      });

      cleanup();
      renderWithProviders(<WorksheetView />, {
        state: {
          accounts: [
            {
              id: 'p1',
              name: 'Bank Checking',
              type: 'checking',
              balance: 3500,
              currency: 'USD',
              source: 'plaid',
              plaidAccountId: 'pa-1',
              createdAt: '2026-12-01T00:00:00Z',
            },
          ],
          transactions: [
            {
              id: 'ptx-1',
              type: 'expense',
              amount: 140,
              category: 'Utilities',
              description: 'Utilities AutoPay',
              date: thisMonthDate(4),
              paymentMethod: 'Bank Transfer',
              source: 'plaid',
              plaidTransactionId: 'ptx-1',
              createdAt: '2026-12-04T00:00:00Z',
            },
          ],
          worksheets: {
            [month]: {
              monthKey: month,
              incomeSources: [],
              taxesCurrent: 0,
              taxesFuture: 0,
              expenses: [{ id: 'u1', name: 'Utilities', current: 0, future: 150 }],
              debts: [],
              earningsGrids: [],
              updatedAt: '2026-12-07T00:00:00Z',
            },
          },
        },
      });

      expect(screen.getByText('Bank Info (Plaid)')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /pull bank info into sheet/i }));
      expect((screen.getByLabelText('Utilities Today') as HTMLInputElement).value).toBe('140');
    });
  });
});
