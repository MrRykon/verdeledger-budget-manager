import '@testing-library/jest-dom/vitest';
import React from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { RecurringView } from '../src/features/RecurringView';
import { TransactionsView } from '../src/features/TransactionsView';
import { WorksheetView } from '../src/features/WorksheetView';
import { FinanceProvider, SHOW_PLANNED_STORAGE_KEY, useFinance } from '../src/store/FinanceContext';
import type { MonthlyWorksheet } from '../src/types/finance';
import { calculateDailySafeSpend, getNextPaycheckAndWarnings } from '../src/utils/finance';
import { getMonthKey, getTodayISO } from '../src/utils/format';
import { getSheetPeriodChoices, resolveBudgetSheetOptionForPeriod } from '../src/utils/worksheet';
import { readSavedState, renderWithProviders, seedStorage, thisMonthDate } from './helpers';

const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <FinanceProvider username="v10tester">{children}</FinanceProvider>
);

describe('v10 Refinements: Debts Sync, Overview Cleanup, Biweekly Period Pull, Privacy & Mobile Nav', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute('data-privacy');
  });

  afterEach(() => {
    cleanup();
    document.documentElement.removeAttribute('data-privacy');
  });

  describe('Bi-directional Budget Sheet Debts <-> Goals & Debts Sync', () => {
    it('syncs sheet.debts payment to DebtItem while preserving balance & APR, and syncs DebtView edits back to Budget Sheet', async () => {
      const user = userEvent.setup();
      const month = getMonthKey();
      seedStorage({
        profile: { username: 'debtuser', displayName: 'Debt User' },
        state: {
          debts: [
            {
              id: 'd-car',
              name: 'Auto Loan',
              lender: 'Summit CU',
              balance: 8400,
              apr: 5.9,
              minimumPayment: 220,
              dueDay: 12,
              createdAt: '2026-01-01T00:00:00Z',
            },
          ],
          worksheets: {
            [month]: {
              monthKey: month,
              incomeSources: [],
              taxesCurrent: 0,
              taxesFuture: 0,
              expenses: [],
              debts: [{ id: 'sd-1', name: 'Auto Loan', current: 250, future: 250 }],
              earningsGrids: [],
              updatedAt: '2026-12-07T00:00:00Z',
            },
          },
        },
      });

      render(<App />);
      const nav = () => screen.getByRole('navigation');

      // 1) Update Auto Loan payment in Budget Sheet -> 325
      await user.click(within(nav()).getByRole('button', { name: 'Budget Sheet' }));
      const autoToday = screen.getByLabelText('Auto Loan Today');
      fireEvent.focus(autoToday);
      fireEvent.change(autoToday, { target: { value: '325' } });
      fireEvent.blur(autoToday);

      // Verify Debts updated minimumPayment to 325 while preserving balance 8400 & APR 5.9!
      const afterSheet = readSavedState('debtuser');
      expect(afterSheet?.debts[0]).toMatchObject({
        name: 'Auto Loan',
        lender: 'Summit CU',
        balance: 8400,
        apr: 5.9,
        minimumPayment: 325,
        dueDay: 12,
        sheetItemId: 'debt:sd-1',
      });

      // 2) In Goals & Debts -> Debts, edit Auto Loan minimumPayment -> 400 -> syncs back to Budget Sheet!
      await user.click(within(nav()).getByRole('button', { name: 'Goals & Debts' }));
      await user.click(screen.getByRole('tab', { name: /^debts$/i }));
      expect(screen.getByText('Synced with Budget Sheet')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Edit Auto Loan' }));
      const dialog = screen.getByRole('dialog');
      const minInput = within(dialog).getByLabelText(/minimum monthly payment/i);
      await user.clear(minInput);
      await user.type(minInput, '400');
      await user.click(within(dialog).getByRole('button', { name: /save changes/i }));

      expect(readSavedState('debtuser')?.worksheets?.[month].debts[0].current).toBe(400);
    });
  });

  describe('Budget Sheet Overview Cleanup (No Taxes Row & Show/Hide Planned Persistence)', () => {
    it('hides Dedicated Taxes row and hides Planned columns by default until Show Planned is toggled', async () => {
      const user = userEvent.setup();
      renderWithProviders(<WorksheetView />);

      await user.click(screen.getAllByRole('button', { name: /load starter categories \(\$0\)/i })[0]);
      expect(screen.queryByLabelText('Taxes Today')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Housing Planned')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /use planned as today/i })).not.toBeInTheDocument();
      expect(window.localStorage.getItem(SHOW_PLANNED_STORAGE_KEY)).toBeNull();

      await user.click(screen.getByRole('button', { name: /show planned/i }));
      expect(screen.getByLabelText('Housing Planned')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /use planned as today/i })).toBeInTheDocument();
      expect(window.localStorage.getItem(SHOW_PLANNED_STORAGE_KEY)).toBe('true');

      // Persists across remount
      cleanup();
      renderWithProviders(<WorksheetView />);
      expect(screen.getByLabelText('Housing Planned')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /hide planned/i }));
      expect(window.localStorage.getItem(SHOW_PLANNED_STORAGE_KEY)).toBe('false');
    });
  });

  describe('Period-Aware Biweekly Paycheck Pull & Daily Pay Tracker Auto-Recalc', () => {
    it('computes Period 1 (Weeks 1-2) and Period 2 (Weeks 3-4) and auto-recalculates synced biweekly RecurringItem on grid edits', async () => {
      const user = userEvent.setup();
      const month = getMonthKey();
      const sheetWithGrid: MonthlyWorksheet = {
        monthKey: month,
        incomeSources: [{ id: 'inc-1', name: 'Job Pay', amount: 0, linkedGridId: 'grid-1' }],
        taxesCurrent: 0,
        taxesFuture: 0,
        expenses: [],
        debts: [],
        earningsGrids: [
          {
            id: 'grid-1',
            name: 'Daily Pay',
            days: {
              mon: [400, 467, 127, 100], // Period 1 = 867, Period 2 = 227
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

      expect(resolveBudgetSheetOptionForPeriod(sheetWithGrid, 'inc:inc-1', 'period1')).toBe(867);
      expect(resolveBudgetSheetOptionForPeriod(sheetWithGrid, 'inc:inc-1', 'period2')).toBe(227);
      const choices = getSheetPeriodChoices(sheetWithGrid, 'inc:inc-1', 'biweekly');
      expect(choices.some((c) => c.period === 'period1' && c.amount === 867)).toBe(true);
      expect(choices.some((c) => c.period === 'period2' && c.amount === 227)).toBe(true);

      // UI test in RecurringView: Pull Amount from Budget Sheet -> Period 2 ($227)
      renderWithProviders(<RecurringView />, {
        state: { worksheets: { [month]: sheetWithGrid } },
      });

      await user.click(screen.getAllByRole('button', { name: /add bill or paycheck/i })[0]);
      const dialog = screen.getByRole('dialog');
      await user.selectOptions(within(dialog).getByLabelText(/^type$/i), 'income');
      await user.selectOptions(within(dialog).getByLabelText(/how often/i), 'biweekly');
      await user.selectOptions(within(dialog).getByLabelText(/pull amount from budget sheet/i), 'inc:inc-1');

      expect(within(dialog).getByRole('button', { name: /Period 1 \(Weeks 1–2\): \$867\.00/i })).toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: /Period 2 \(Weeks 3–4\): \$227\.00/i }));
      await user.click(within(dialog).getByRole('button', { name: /^use amount$/i }));

      expect((within(dialog).getByLabelText(/^amount$/i) as HTMLInputElement).value).toBe('227');
      await user.click(within(dialog).getByRole('button', { name: /^save$/i }));

      expect(readSavedState()?.recurring[0]).toMatchObject({
        sheetItemId: 'inc:inc-1',
        sheetPeriod: 'period2',
        amount: 227,
      });

      // Hook test: editing Daily Pay Tracker auto-recalculates recurring item with sheetPeriod='period1'
      cleanup();
      window.localStorage.clear();
      const { result } = renderHook(() => useFinance(), { wrapper });
      act(() => {
        result.current.saveWorksheet(month, sheetWithGrid);
      });
      const syncedRec = result.current.recurring.find((r) => r.sheetItemId === 'inc:inc-1')!;
      act(() => {
        result.current.updateRecurring(syncedRec.id, { frequency: 'biweekly', sheetPeriod: 'period1', amount: 867 });
      });
      act(() => {
        result.current.updateWorksheet(month, (prev) => ({
          ...prev,
          earningsGrids: prev.earningsGrids.map((g) => ({
            ...g,
            days: { ...g.days, mon: [500, 500, 127, 100] },
          })),
        }));
      });
      expect(result.current.recurring.find((r) => r.id === syncedRec.id)?.amount).toBe(1000);
    });
  });

  describe('Everyday Refocus (Quick Chips, Source Filters), Daily Safe Spend, Next Paycheck, Privacy Mode & Bottom Nav', () => {
    it('TransactionsView defaults to Outside Budget Sheet, applies 1-tap quick chips, and filters by source', async () => {
      const user = userEvent.setup();
      renderWithProviders(<TransactionsView />, {
        state: {
          transactions: [
            {
              id: 't-ext',
              type: 'expense',
              amount: 6,
              category: 'Dining',
              description: 'Latte',
              date: thisMonthDate(2),
              paymentMethod: 'Cash',
              source: 'manual',
              createdAt: '2026-12-02T00:00:00Z',
            },
            {
              id: 't-sheet',
              type: 'expense',
              amount: 1400,
              category: 'Housing',
              description: 'Rent',
              date: thisMonthDate(1),
              paymentMethod: 'Checking',
              source: 'sheet',
              sheetItemId: 'exp:e1',
              createdAt: '2026-12-01T00:00:00Z',
            },
          ],
        },
      });

      await user.click(screen.getByRole('button', { name: 'Outside Budget Sheet' }));
      expect(screen.getByText('Latte')).toBeInTheDocument();
      expect(screen.queryByText('Rent')).not.toBeInTheDocument();

      await user.click(screen.getAllByRole('button', { name: /add entry/i })[0]);
      const dialog = screen.getByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: 'Coffee' }));
      await user.type(within(dialog).getByLabelText(/amount/i), '5.50');
      await user.click(within(dialog).getByRole('button', { name: /save entry/i }));

      expect(readSavedState()?.transactions.find((t) => t.description === 'Coffee')?.sheetItemId).toBeUndefined();
    });

    it('computes Daily Safe Spend & Next Paycheck warnings and renders Privacy Mode + Mobile Bottom Nav in App', async () => {
      const user = userEvent.setup();
      const safe = calculateDailySafeSpend(620, '2026-12', new Date(2026, 11, 1));
      expect(safe.daysRemaining).toBe(31);
      expect(safe.dailyAmount).toBe(20);

      const today = new Date();
      const in2Days = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 2);
      const in5Days = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 5);
      const np = getNextPaycheckAndWarnings(
        [
          {
            id: 'r-bill',
            name: 'Electric Bill',
            type: 'expense',
            amount: 120,
            category: 'Utilities',
            frequency: 'monthly',
            nextDueDate: getTodayISO(in2Days),
            paymentMethod: 'Checking',
            isActive: true,
          },
          {
            id: 'r-pay',
            name: 'Payday Check',
            type: 'income',
            amount: 1800,
            category: 'Salary',
            frequency: 'biweekly',
            nextDueDate: getTodayISO(in5Days),
            paymentMethod: 'Check',
            depositMethod: 'paper_check',
            clearingDays: 2,
            isActive: true,
          },
        ],
        getTodayISO(today)
      );
      expect(np.nextPaycheck?.name).toBe('Payday Check');
      expect(np.daysUntilPaycheck).toBe(5);
      expect(np.billsBeforePaycheck).toHaveLength(1);
      expect(np.billsBeforePaycheckTotal).toBe(120);

      seedStorage({
        profile: { username: 'v10app', displayName: 'V10 User' },
        state: {
          transactions: [
            {
              id: 'i1',
              type: 'income',
              amount: 3000,
              category: 'Salary',
              description: 'Pay',
              date: thisMonthDate(1),
              paymentMethod: 'Bank Transfer',
              createdAt: '2026-12-01T00:00:00Z',
            },
          ],
          recurring: [
            {
              id: 'r-bill',
              name: 'Electric Bill',
              type: 'expense',
              amount: 120,
              category: 'Utilities',
              frequency: 'monthly',
              nextDueDate: getTodayISO(in2Days),
              paymentMethod: 'Checking',
              isActive: true,
            },
            {
              id: 'r-pay',
              name: 'Payday Check',
              type: 'income',
              amount: 1800,
              category: 'Salary',
              frequency: 'biweekly',
              nextDueDate: getTodayISO(in5Days),
              paymentMethod: 'Check',
              depositMethod: 'paper_check',
              clearingDays: 2,
              isActive: true,
            },
          ],
        },
      });
      render(<App />);

      // Daily Safe Spend + Next Paycheck info/warning visible on Home
      expect(screen.getByText(/safe to spend for the next/i)).toBeInTheDocument();
      expect(screen.getByText(/Next Paycheck/i)).toBeInTheDocument();

      // Privacy Mode toggles data-privacy="true"
      await user.click(screen.getByRole('button', { name: 'Hide amounts' }));
      expect(document.documentElement.getAttribute('data-privacy')).toBe('true');
      await user.click(screen.getByRole('button', { name: 'Show amounts' }));
      expect(document.documentElement.getAttribute('data-privacy')).toBeNull();

      // Mobile Bottom Nav renders 6 compact tabs & navigates cleanly
      const mobileNav = screen.getByRole('group', { name: 'Mobile quick navigation' });
      expect(within(mobileNav).getAllByRole('button')).toHaveLength(6);
      await user.click(within(mobileNav).getByRole('button', { name: 'Charts' }));
      expect(screen.getByRole('heading', { level: 1, name: 'Charts' })).toBeInTheDocument();
    });
  });
});
