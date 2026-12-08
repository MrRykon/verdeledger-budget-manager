import '@testing-library/jest-dom/vitest';
import React from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { AccountView } from '../src/features/AccountView';
import { AnalyticsView } from '../src/features/AnalyticsView';
import { GoalsHub } from '../src/features/GoalsHub';
import { MoneyLogHub } from '../src/features/MoneyLogHub';
import { RecurringView } from '../src/features/RecurringView';
import { TransactionsView } from '../src/features/TransactionsView';
import { ACCOUNTS_STORAGE_KEY } from '../src/store/AuthContext';
import { FinanceProvider, useFinance } from '../src/store/FinanceContext';
import type { UserProfile } from '../src/types/finance';
import { getTodayISO } from '../src/utils/format';
import { readSavedState, renderWithProviders, seedStorage, thisMonthDate } from './helpers';

const storeWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <FinanceProvider username="v5tester">{children}</FinanceProvider>
);

describe('v5 progressive disclosure, hubs & smart finance integrations', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  describe('FinanceContext Auto-Categorization Rules', () => {
    it('adds, toggles, deletes rules, applies to existing transactions, and auto-runs on CSV import', () => {
      const { result } = renderHook(() => useFinance(), { wrapper: storeWrapper });

      act(() => {
        result.current.addTransaction({
          type: 'expense',
          amount: 45,
          category: 'Other',
          description: 'TRADER JOES #109',
          date: '2026-05-05',
          paymentMethod: 'Credit Card',
        });
      });

      let ruleId = '';
      act(() => {
        ruleId = result.current.addRule({
          matchText: 'trader joe',
          matchField: 'any',
          category: 'Groceries',
          type: 'expense',
          tags: ['food', 'weekly'],
          enabled: true,
        }).id;
      });
      expect(result.current.rules).toHaveLength(1);

      let updatedCount = 0;
      act(() => {
        updatedCount = result.current.applyRulesToExistingTransactions();
      });
      expect(updatedCount).toBe(1);
      expect(result.current.transactions[0].category).toBe('Groceries');
      expect(result.current.transactions[0].tags).toEqual(['food', 'weekly']);

      act(() => {
        result.current.importTransactions([
          {
            type: 'expense',
            amount: 19,
            category: 'Other',
            description: 'TRADER JOE WINE',
            date: '2026-05-06',
            paymentMethod: 'Credit Card',
          },
        ]);
      });
      expect(result.current.transactions[0].category).toBe('Groceries');
      expect(result.current.transactions[0].tags).toEqual(['food', 'weekly']);

      act(() => {
        result.current.updateRule(ruleId, { enabled: false });
      });
      expect(result.current.rules[0].enabled).toBe(false);

      act(() => {
        result.current.deleteRule(ruleId);
      });
      expect(result.current.rules).toHaveLength(0);
    });
  });

  describe('TransactionsView progressive disclosure: More Options, Auto-Rules, Splits & Tags', () => {
    it('tucks Auto-Rules and CSV inside More Options, creates a rule, and applies to existing', async () => {
      const user = userEvent.setup();
      renderWithProviders(<TransactionsView />, {
        state: {
          transactions: [
            {
              id: 'tx-1',
              type: 'expense',
              amount: 14,
              category: 'Other',
              description: 'Blue Bottle Coffee',
              date: thisMonthDate(4),
              paymentMethod: 'Credit Card',
              createdAt: '2026-05-04T00:00:00Z',
            },
          ],
        },
      });

      // Hidden by default on clean view
      expect(screen.queryByRole('button', { name: /auto-rules/i })).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /more options/i }));
      await user.click(screen.getByRole('button', { name: /auto-rules/i }));
      await user.type(screen.getByLabelText(/if text contains/i), 'blue bottle');
      await user.selectOptions(screen.getByLabelText(/put in category/i), 'Dining');
      await user.type(screen.getByLabelText(/add tags/i), 'coffee, morning');
      await user.click(screen.getByRole('button', { name: /add rule/i }));

      await user.click(screen.getByRole('button', { name: /apply rules now/i }));
      expect(screen.getByRole('status')).toHaveTextContent(/updated 1/i);
      expect(readSavedState()?.transactions[0].category).toBe('Dining');
      expect(readSavedState()?.transactions[0].tags).toEqual(['coffee', 'morning']);
    });

    it('creates a split transaction with tags via More Options (Optional) inside entry modal', async () => {
      const user = userEvent.setup();
      renderWithProviders(<TransactionsView />);

      await user.click(screen.getAllByRole('button', { name: /add entry/i })[0]);
      const dialog = screen.getByRole('dialog');
      await user.type(within(dialog).getByLabelText(/^amount$/i), '100');
      await user.type(within(dialog).getByLabelText(/what was it for/i), 'Costco Bulk');

      await user.click(within(dialog).getByRole('button', { name: /more options \(optional\)/i }));
      await user.type(within(dialog).getByLabelText(/tags/i), 'bulk, family');

      await user.click(
        within(dialog).getByRole('checkbox', { name: /split across multiple categories/i })
      );
      const split1Amt = within(dialog).getByLabelText('Split 1 amount');
      const split2Amt = within(dialog).getByLabelText('Split 2 amount');
      await user.selectOptions(within(dialog).getByLabelText('Split 1 category'), 'Groceries');
      await user.clear(split1Amt);
      await user.type(split1Amt, '60');
      await user.selectOptions(within(dialog).getByLabelText('Split 2 category'), 'Shopping');
      await user.clear(split2Amt);
      await user.type(split2Amt, '40');
      await user.click(within(dialog).getByRole('button', { name: /save entry/i }));

      expect(screen.getByText(/Split \(2\)/)).toBeInTheDocument();
      expect(screen.getByText('bulk')).toBeInTheDocument();
      expect(readSavedState()?.transactions[0].splits).toHaveLength(2);
    });
  });

  describe('MoneyLogHub & GoalsHub sub-tab navigation', () => {
    it('switches cleanly between All Entries, Monthly Limits, and Regular Bills inside MoneyLogHub', async () => {
      const user = userEvent.setup();
      renderWithProviders(<MoneyLogHub />);
      expect(screen.getByRole('heading', { name: 'All Entries' })).toBeInTheDocument();
      await user.click(screen.getByRole('tab', { name: /monthly limits/i }));
      expect(screen.getByRole('heading', { name: 'Monthly Limits' })).toBeInTheDocument();
      await user.click(screen.getByRole('tab', { name: /regular bills/i }));
      expect(screen.getByRole('heading', { name: 'Regular Bills & Paychecks' })).toBeInTheDocument();
    });

    it('switches cleanly between Savings Goals, Debts, and My Balances inside GoalsHub', async () => {
      const user = userEvent.setup();
      renderWithProviders(<GoalsHub />);
      expect(screen.getByRole('heading', { name: 'Savings Goals' })).toBeInTheDocument();
      await user.click(screen.getByRole('tab', { name: /debts/i }));
      expect(screen.getByRole('heading', { name: 'Debts & Payoff Plan' })).toBeInTheDocument();
      await user.click(screen.getByRole('tab', { name: /my balances/i }));
      expect(screen.getByRole('heading', { name: 'My Balances' })).toBeInTheDocument();
    });
  });

  describe('AnalyticsView & RecurringView collapsible details', () => {
    it('tucks 50/30/20 & Money Health Score behind Detailed Breakdown in AnalyticsView', async () => {
      const user = userEvent.setup();
      renderWithProviders(<AnalyticsView />, {
        state: {
          transactions: [
            {
              id: 'i1',
              type: 'income',
              amount: 5000,
              category: 'Salary',
              description: 'Pay',
              date: thisMonthDate(1),
              paymentMethod: 'Bank Transfer',
              createdAt: '2026-05-01T00:00:00Z',
            },
            {
              id: 'e1',
              type: 'expense',
              amount: 2000,
              category: 'Housing',
              description: 'Rent',
              date: thisMonthDate(2),
              paymentMethod: 'Checking',
              createdAt: '2026-05-02T00:00:00Z',
            },
          ],
        },
      });
      expect(screen.queryByText(/50 \/ 30 \/ 20 Guide/i)).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /detailed breakdown/i }));
      expect(screen.getByText(/50 \/ 30 \/ 20 Guide/i)).toBeInTheDocument();
      expect(screen.getAllByText(/Money Health Score/i).length).toBeGreaterThan(0);
    });

    it('renders upcoming 30-day schedule toggle & projected balance in RecurringView', async () => {
      const user = userEvent.setup();
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      renderWithProviders(<RecurringView />, {
        state: {
          accounts: [
            {
              id: 'a1',
              name: 'Checking',
              type: 'checking',
              balance: 3000,
              currency: 'USD',
              source: 'manual',
              createdAt: '2026-01-01T00:00:00Z',
            },
          ],
          recurring: [
            {
              id: 'r1',
              name: 'Fiber Internet',
              type: 'expense',
              amount: 80,
              category: 'Utilities',
              frequency: 'monthly',
              nextDueDate: getTodayISO(tomorrow),
              paymentMethod: 'Checking',
              isActive: true,
            },
          ],
        },
      });
      await user.click(screen.getByRole('button', { name: /view 30-day schedule/i }));
      expect(screen.getAllByText('$2,920.00').length).toBeGreaterThan(0);
    });
  });

  describe('AccountView Optional Financial Details & Custom Info', () => {
    it('saves filingStatus, riskTolerance, and customFields on UserProfile', async () => {
      const user = userEvent.setup();
      renderWithProviders(<AccountView />);

      await user.type(screen.getByLabelText('New info label'), 'Payday');
      await user.type(screen.getByLabelText('New info value'), '1st & 15th');
      await user.click(screen.getByRole('button', { name: /add info/i }));

      await user.click(screen.getByRole('button', { name: /optional financial details/i }));
      await user.selectOptions(screen.getByLabelText('Tax Filing Status'), 'married_joint');
      await user.selectOptions(screen.getByLabelText('Comfort With Risk'), 'aggressive');
      await user.click(screen.getByRole('button', { name: /save profile/i }));

      const profiles = JSON.parse(
        window.localStorage.getItem(ACCOUNTS_STORAGE_KEY) ?? '[]'
      ) as UserProfile[];
      expect(profiles[0]).toMatchObject({
        filingStatus: 'married_joint',
        riskTolerance: 'aggressive',
        customFields: [expect.objectContaining({ label: 'Payday', value: '1st & 15th' })],
      });
    });
  });

  describe('App v5 UX: Silent Ctrl+K Command Palette, Alerts Bell & QuickAdd More details', () => {
    it('opens Command Palette via Ctrl+K, navigates hubs, and opens Alerts Bell popover', async () => {
      const user = userEvent.setup();
      seedStorage({
        profile: { username: 'v5user', displayName: 'V5 User' },
        state: {
          accounts: [
            {
              id: 'cc-1',
              name: 'Rewards Visa',
              type: 'credit',
              balance: 1800,
              creditLimit: 2000,
              currency: 'USD',
              source: 'manual',
              createdAt: '2026-01-01T00:00:00Z',
            },
          ],
          budgets: [{ id: 'b1', category: 'Dining', limit: 100 }],
          transactions: [
            {
              id: 't1',
              type: 'expense',
              amount: 140,
              category: 'Dining',
              description: 'Steakhouse',
              date: thisMonthDate(3),
              paymentMethod: 'Credit Card',
              createdAt: '2026-05-03T00:00:00Z',
            },
          ],
        },
      });
      render(<App />);

      // Reminders Bell popover navigates directly to Monthly Limits inside Money Log
      await user.click(screen.getByRole('button', { name: /^Reminders \(/i }));
      expect(screen.getByText(/Dining is over your monthly limit/i)).toBeInTheDocument();
      await user.click(screen.getByText(/Dining is over your monthly limit/i));
      expect(screen.getByRole('heading', { level: 1, name: 'Money Log' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Monthly Limits' })).toBeInTheDocument();

      // Command Palette via Ctrl+K (still works silently even though button was removed from TopBar)
      fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
      const palette = screen.getByRole('dialog', { name: /quick jump search/i });
      await user.click(within(palette).getByText('Goals & Debts'));
      expect(screen.getByRole('heading', { level: 1, name: 'Goals & Debts' })).toBeInTheDocument();

      // QuickAdd Tags inside More details (optional)
      await user.click(screen.getByRole('button', { name: 'Add Entry' }));
      const qaDialog = screen.getByRole('dialog');
      await user.type(within(qaDialog).getByLabelText(/amount/i), '22');
      await user.type(within(qaDialog).getByLabelText(/description/i), 'Taxi Ride');
      await user.click(within(qaDialog).getByRole('button', { name: /more details \(optional\)/i }));
      await user.type(within(qaDialog).getByLabelText(/tags/i), 'travel, business');
      await user.click(within(qaDialog).getByRole('button', { name: /save entry/i }));
      await waitFor(() =>
        expect(readSavedState('v5user')?.transactions[0].tags).toEqual(['travel', 'business'])
      );
    });
  });
});
