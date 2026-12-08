import '@testing-library/jest-dom/vitest';
import React from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { AccountView } from '../src/features/AccountView';
import { BudgetsView } from '../src/features/BudgetsView';
import { WorksheetView } from '../src/features/WorksheetView';
import { ACCOUNTS_STORAGE_KEY } from '../src/store/AuthContext';
import { FinanceProvider, useFinance } from '../src/store/FinanceContext';
import type { FinanceState } from '../src/types/finance';
import {
  calculateUnifiedBudgetProgress,
  calculateUnifiedCategoryBreakdown,
  calculateUnifiedMonthSummary,
  calculateUnifiedMonthlyTrends,
  getUnifiedMonthEntries,
} from '../src/utils/finance';
import { getMonthKey } from '../src/utils/format';
import { readSavedState, renderWithProviders, seedStorage, thisMonthDate } from './helpers';

const storeWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <FinanceProvider username="v6tester">{children}</FinanceProvider>
);

describe('v6 Connected Tracking, Instant Auto-Save & Manual Balance Sync', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  describe('Synchronous Auto-Save & Functional updateWorksheet', () => {
    it('applies back-to-back updateWorksheet calls without dropping edits and persists synchronously', () => {
      const month = getMonthKey();
      const { result } = renderHook(() => useFinance(), { wrapper: storeWrapper });

      act(() => {
        result.current.updateWorksheet(month, (prev) => ({
          ...prev,
          incomeSources: [{ id: 'inc-1', name: 'Paycheck', amount: 4500 }],
        }));
        result.current.updateWorksheet(month, (prev) => ({
          ...prev,
          expenses: [{ id: 'exp-1', name: 'Housing', current: 1400, future: 1500 }],
        }));
        result.current.updateWorksheet(month, (prev) => ({
          ...prev,
          taxesCurrent: 350,
          taxesFuture: 350,
        }));
      });

      const saved = readSavedState('v6tester');
      expect(saved?.worksheets?.[month].incomeSources).toHaveLength(1);
      expect(saved?.worksheets?.[month].expenses).toHaveLength(1);
      expect(saved?.worksheets?.[month].taxesCurrent).toBe(350);
      expect(result.current.lastSavedAt).not.toBeNull();
    });

    it('auto-saves WorksheetView cell edits immediately and shows Saved indicator', async () => {
      const user = userEvent.setup();
      renderWithProviders(<WorksheetView />);
      await user.click(screen.getAllByRole('button', { name: /load starter categories \(\$0\)/i })[0]);

      const incInput = screen.getByLabelText('Primary Income amount');
      fireEvent.focus(incInput);
      fireEvent.change(incInput, { target: { value: '5000' } });
      fireEvent.blur(incInput);

      const housingInput = screen.getByLabelText('Housing Today');
      fireEvent.focus(housingInput);
      fireEvent.change(housingInput, { target: { value: '1200' } });
      fireEvent.blur(housingInput);

      const saved = readSavedState();
      const month = getMonthKey();
      expect(saved?.worksheets?.[month].incomeSources[0].amount).toBe(5000);
      expect(saved?.worksheets?.[month].expenses[0].current).toBe(1200);
      expect(screen.getByText(/Saved ✓/)).toBeInTheDocument();
    });

    it('auto-saves AccountView profile edits on blur and BudgetsView limit edits on save/blur', async () => {
      const user = userEvent.setup();
      renderWithProviders(<AccountView />);

      const nameInput = screen.getByLabelText('Your Name');
      await user.clear(nameInput);
      await user.type(nameInput, 'Casey Taylor');
      fireEvent.blur(nameInput);

      const rawProfiles = JSON.parse(window.localStorage.getItem(ACCOUNTS_STORAGE_KEY) ?? '[]');
      expect(rawProfiles[0].displayName).toBe('Casey Taylor');

      cleanup();
      renderWithProviders(<BudgetsView />, {
        state: { budgets: [{ id: 'b1', category: 'Groceries', limit: 400 }] },
      });
      await user.click(screen.getByRole('button', { name: 'Edit Groceries limit' }));
      const limitInput = screen.getByLabelText('New limit for Groceries');
      await user.clear(limitInput);
      await user.type(limitInput, '550');
      await user.click(screen.getByRole('button', { name: /^save$/i }));

      expect(readSavedState()?.budgets[0].limit).toBe(550);
      expect(screen.getByText(/Saved ✓/)).toBeInTheDocument();
    });
  });

  describe('Unified Cross-Page Math (Zero Double-Counting)', () => {
    const month = '2026-12';
    const baseState: FinanceState = {
      transactions: [
        {
          id: 'tx-1',
          type: 'expense',
          amount: 100,
          category: 'Groceries',
          description: 'Market',
          date: '2026-12-03',
          paymentMethod: 'Checking',
          createdAt: '2026-12-03T10:00:00Z',
        },
        {
          id: 'tx-synced',
          type: 'expense',
          amount: 1200,
          category: 'Housing',
          description: 'Housing',
          date: '2026-12-01',
          paymentMethod: 'Budget Sheet',
          source: 'sheet',
          sheetItemId: 'sheet-exp:exp-housing',
          createdAt: '2026-12-01T10:00:00Z',
        },
      ],
      budgets: [
        { id: 'b1', category: 'Housing', limit: 1500 },
        { id: 'b2', category: 'Food', limit: 500 },
      ],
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
          incomeSources: [{ id: 'inc-1', name: 'Paycheck', amount: 4500 }],
          taxesCurrent: 400,
          taxesFuture: 400,
          expenses: [
            { id: 'exp-housing', name: 'Housing', current: 1200, future: 1200 },
            { id: 'exp-food', name: 'Food', current: 250, future: 300 },
          ],
          debts: [{ id: 'debt-1', name: 'Car Loan', current: 300, future: 300 }],
          earningsGrids: [],
          updatedAt: '2026-12-07T00:00:00Z',
        },
      },
    };

    it('merges Money Log and Budget Sheet without double-counting synced sheetItemId rows', () => {
      const entries = getUnifiedMonthEntries(baseState, month);
      // 2 ledger txs + 1 sheet income + 1 unsynced sheet expense (Food) + 1 debt + 1 tax = 6
      expect(entries).toHaveLength(6);

      const summary = calculateUnifiedMonthSummary(baseState, month);
      // Income: 4500 (from sheet)
      // Expenses: 100 (ledger Groceries) + 1200 (synced Housing, NOT doubled!) + 250 (sheet Food) + 300 (sheet Car Loan) + 400 (sheet Taxes) = 2250
      expect(summary.income).toBe(4500);
      expect(summary.expenses).toBe(2250);
      expect(summary.netCashFlow).toBe(2250);
      expect(summary.hasSheetData).toBe(true);

      const breakdown = calculateUnifiedCategoryBreakdown(baseState, month, 'expense');
      expect(breakdown.find((b) => b.category === 'Housing')?.amount).toBe(1200);
      expect(breakdown.find((b) => b.category === 'Food')?.amount).toBe(250);
      expect(breakdown.find((b) => b.category === 'Taxes')?.amount).toBe(400);

      const trends = calculateUnifiedMonthlyTrends(baseState, 2, month);
      expect(trends.find((m) => m.monthKey === month)?.expenses).toBe(2250);

      const budgetProgress = calculateUnifiedBudgetProgress(baseState, month);
      expect(budgetProgress.find((p) => p.budget.category === 'Housing')?.spent).toBe(1200);
      expect(budgetProgress.find((p) => p.budget.category === 'Food')?.spent).toBe(250);
    });
  });

  describe('Manual Account Auto-Balance Sync & Plaid Isolation', () => {
    it('adjusts manual account balance on add/update/delete/debt payment, leaving Plaid accounts untouched', () => {
      const { result } = renderHook(() => useFinance(), { wrapper: storeWrapper });

      let manualId = '';
      let plaidId = '';
      let debtId = '';
      act(() => {
        manualId = result.current.addAccount({
          name: 'Manual Checking',
          type: 'checking',
          balance: 1000,
          currency: 'USD',
          source: 'manual',
        }).id;
        plaidId = result.current.addAccount({
          name: 'Plaid Checking',
          type: 'checking',
          balance: 2000,
          currency: 'USD',
          source: 'plaid',
          plaidAccountId: 'pa-1',
        }).id;
        debtId = result.current.addDebt({
          name: 'Auto Loan',
          balance: 1000,
          apr: 5,
          minimumPayment: 100,
          linkedAccountId: manualId,
        }).id;
      });

      let txId = '';
      act(() => {
        txId = result.current.addTransaction({
          type: 'expense',
          amount: 150,
          category: 'Groceries',
          description: 'Groceries',
          date: thisMonthDate(2),
          paymentMethod: 'Checking',
          accountId: manualId,
        }).id;
        result.current.addTransaction({
          type: 'expense',
          amount: 500,
          category: 'Shopping',
          description: 'Plaid Spend',
          date: thisMonthDate(2),
          paymentMethod: 'Bank Transfer',
          accountId: plaidId,
        });
      });

      expect(result.current.accounts.find((a) => a.id === manualId)?.balance).toBe(850);
      expect(result.current.accounts.find((a) => a.id === plaidId)?.balance).toBe(2000);

      act(() => {
        result.current.updateTransaction(txId, { amount: 250 });
      });
      expect(result.current.accounts.find((a) => a.id === manualId)?.balance).toBe(750);

      act(() => {
        result.current.recordDebtPayment(debtId, 200, true, manualId);
      });
      expect(result.current.accounts.find((a) => a.id === manualId)?.balance).toBe(550);

      act(() => {
        result.current.deleteTransaction(txId);
      });
      expect(result.current.accounts.find((a) => a.id === manualId)?.balance).toBe(800);
    });
  });

  describe('Full End-to-End Connected UI Flow (Budget Sheet -> Home -> Charts -> Limits -> Debts -> Copy to Money Log)', () => {
    it('live-connects Budget Sheet across Home, Sidebar, Charts, Monthly Limits & Debts without double-counting', async () => {
      const user = userEvent.setup();
      seedStorage({
        profile: { username: 'connuser', displayName: 'Connected User' },
        state: {
          accounts: [
            {
              id: 'acc-manual',
              name: 'Everyday Checking',
              type: 'checking',
              balance: 3000,
              currency: 'USD',
              source: 'manual',
              createdAt: '2026-01-01T00:00:00Z',
            },
          ],
        },
      });
      render(<App />);

      const nav = () => screen.getByRole('navigation');

      // 1. Enter Income, Expenses, Debts, Taxes in Budget Sheet
      await user.click(within(nav()).getByRole('button', { name: 'Budget Sheet' }));
      await user.click(screen.getAllByRole('button', { name: /load starter categories \(\$0\)/i })[0]);

      const incInput = screen.getByLabelText('Primary Income amount');
      fireEvent.focus(incInput);
      fireEvent.change(incInput, { target: { value: '4500' } });
      fireEvent.blur(incInput);

      const housingInput = screen.getByLabelText('Housing Today');
      fireEvent.focus(housingInput);
      fireEvent.change(housingInput, { target: { value: '1200' } });
      fireEvent.blur(housingInput);

      const cardInput = screen.getByLabelText('Credit Card Today');
      fireEvent.focus(cardInput);
      fireEvent.change(cardInput, { target: { value: '300' } });
      fireEvent.blur(cardInput);

      const utilInput = screen.getByLabelText('Utilities Today');
      fireEvent.focus(utilInput);
      fireEvent.change(utilInput, { target: { value: '400' } });
      fireEvent.blur(utilInput);

      // 2. Navigate to Home -> verify KPIs, Sidebar Left This Month, Budget Sheet card, My Balances card & TopBar Saved badge
      await user.click(within(nav()).getByRole('button', { name: 'Home' }));
      expect(screen.getByLabelText('Changes saved')).toBeInTheDocument();
      expect(screen.getAllByText('$4,500.00').length).toBeGreaterThan(0); // Money Coming In + Total Income
      expect(screen.getAllByText('$1,900.00').length).toBeGreaterThan(0); // Money Going Out (1200 + 300 + 400)
      expect(screen.getAllByText('+$2,600.00').length).toBeGreaterThan(0); // Left Over + Sidebar Left This Month
      expect(screen.getByRole('button', { name: /edit budget sheet/i })).toBeInTheDocument();
      expect(screen.getByText('My Balances')).toBeInTheDocument();

      // 3. Navigate to Charts -> verify Budget Sheet categories appear immediately
      await user.click(within(nav()).getByRole('button', { name: 'Charts' }));
      expect(screen.getAllByText('$4,500.00').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Housing').length).toBeGreaterThan(0);

      // 4. Navigate to Money Log -> Monthly Limits -> Use Budget Sheet for Limits
      await user.click(within(nav()).getByRole('button', { name: /^money log/i }));
      await user.click(screen.getByRole('tab', { name: /monthly limits/i }));
      await user.click(screen.getByRole('button', { name: /use budget sheet for limits/i }));
      expect(screen.getByRole('progressbar', { name: 'Housing limit usage' })).toBeInTheDocument();

      // 5. Add a Money Log entry linked to Everyday Checking -> verify My Balances decreases automatically
      await user.click(screen.getByRole('tab', { name: /all entries/i }));
      await user.click(within(screen.getByRole('main')).getAllByRole('button', { name: /add entry/i })[0]);
      const dialog = screen.getByRole('dialog');
      await user.type(within(dialog).getByLabelText(/amount/i), '200');
      await user.type(within(dialog).getByLabelText(/what was it for/i), 'Auto Repair');
      await user.click(within(dialog).getByRole('button', { name: /more options \(optional\)/i }));
      await user.selectOptions(within(dialog).getByLabelText(/account \(optional\)/i), 'acc-manual');
      await user.click(within(dialog).getByRole('button', { name: /save entry/i }));

      await user.click(within(nav()).getByRole('button', { name: 'Goals & Debts' }));
      await user.click(screen.getByRole('tab', { name: /debts/i }));
      await user.click(screen.getByRole('button', { name: /pull debts from budget sheet/i }));
      expect(screen.getByText('Credit Card', { selector: 'h3' })).toBeInTheDocument();

      await user.click(screen.getByRole('tab', { name: /my balances/i }));
      expect(screen.getAllByText('$2,800.00').length).toBeGreaterThan(0); // 3000 - 200

      // 6. Copy Budget Sheet to Money Log -> verify Home does NOT double-count (Expenses = 1900 + 200 = 2100)
      await user.click(within(nav()).getByRole('button', { name: 'Budget Sheet' }));
      await user.click(screen.getByRole('button', { name: /copy to money log/i }));
      await user.click(within(nav()).getByRole('button', { name: 'Home' }));
      expect(screen.getAllByText('$4,500.00').length).toBeGreaterThan(0);
      expect(screen.getAllByText('$2,100.00').length).toBeGreaterThan(0);
      expect(screen.getAllByText('+$2,400.00').length).toBeGreaterThan(0);
    });
  });
});
