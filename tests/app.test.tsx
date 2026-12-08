import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { ACCOUNTS_STORAGE_KEY, ACTIVE_USER_STORAGE_KEY, hashPin } from '../src/store/AuthContext';
import { getUserDataStorageKey } from '../src/store/FinanceContext';
import type { UserProfile } from '../src/types/finance';
import { readSavedState, seedStorage, thisMonthDate } from './helpers';

const nav = () => screen.getByRole('navigation');

async function createAccountViaGate(
  user: ReturnType<typeof userEvent.setup>,
  fields: { username: string; displayName: string; email?: string; income?: string; pin?: string }
) {
  await user.type(screen.getByLabelText('Your Name'), fields.displayName);
  await user.type(screen.getByLabelText('Pick a Username'), fields.username);
  if (fields.email || fields.income || fields.pin) {
    await user.click(screen.getByRole('button', { name: /add more details \(optional\)/i }));
    if (fields.email) await user.type(screen.getByLabelText(/email/i), fields.email);
    if (fields.income) await user.type(screen.getByLabelText(/monthly income \(optional\)/i), fields.income);
    if (fields.pin) await user.type(screen.getByLabelText(/4-digit pin/i), fields.pin);
  }
  await user.click(screen.getByRole('button', { name: /start my budget/i }));
}

describe('App (v5) — beginner-friendly 6-tab shell, auth gate & zero Plaid', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
  });

  afterEach(() => {
    cleanup();
  });

  describe('AuthGate', () => {
    it('first visit shows 3 simple fields upfront with optional details collapsed', () => {
      render(<App />);
      expect(screen.getByRole('heading', { name: 'Get started in seconds' })).toBeInTheDocument();
      expect(screen.getByLabelText('Your Name')).toBeInTheDocument();
      expect(screen.getByLabelText('Pick a Username')).toBeInTheDocument();
      expect(screen.getByLabelText('Currency')).toBeInTheDocument();
      expect(screen.queryByLabelText(/4-digit pin/i)).not.toBeInTheDocument();
      expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    });

    it('creates an account, signs in, and lands on a simple Home screen with 3-step guide', async () => {
      const user = userEvent.setup();
      render(<App />);
      await createAccountViaGate(user, {
        username: 'alex_morgan',
        displayName: 'Alex Morgan',
        email: 'alex@example.com',
        income: '5500',
      });

      expect(await screen.findByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
      expect(screen.getByText('Hi, Alex Morgan')).toBeInTheDocument();
      expect(screen.getByText('3 Easy Steps to Get Started')).toBeInTheDocument();
      expect(screen.getByText('Money Coming In')).toBeInTheDocument();
      expect(screen.getByText('Money Going Out')).toBeInTheDocument();
      expect(screen.getByText('Left Over')).toBeInTheDocument();

      const profiles = JSON.parse(window.localStorage.getItem(ACCOUNTS_STORAGE_KEY) ?? '[]') as UserProfile[];
      expect(profiles).toHaveLength(1);
      expect(profiles[0]).toMatchObject({
        username: 'alex_morgan',
        displayName: 'Alex Morgan',
        email: 'alex@example.com',
        monthlyIncomeTarget: 5500,
      });
      expect(window.localStorage.getItem(ACTIVE_USER_STORAGE_KEY)).toBe('alex_morgan');
      expect(readSavedState('alex_morgan')?.transactions).toHaveLength(0);
    });

    it('shows validation errors for duplicate usernames and bad PINs', async () => {
      const user = userEvent.setup();
      seedStorage({ signedIn: false, profile: { username: 'taken', displayName: 'Taken' } });
      render(<App />);

      await user.click(screen.getByRole('tab', { name: /create new account/i }));
      await createAccountViaGate(user, { username: 'taken', displayName: 'Another' });
      expect(await screen.findByText(/already exists/i)).toBeInTheDocument();
      expect(screen.queryByRole('navigation')).not.toBeInTheDocument();

      await user.clear(screen.getByLabelText('Pick a Username'));
      await user.type(screen.getByLabelText('Pick a Username'), 'fresh-user');
      await user.click(screen.getByRole('button', { name: /add more details \(optional\)/i }));
      await user.type(screen.getByLabelText(/4-digit pin/i), '12');
      await user.click(screen.getByRole('button', { name: /start my budget/i }));
      expect(await screen.findByText(/PIN must be 4 to 8 digits/i)).toBeInTheDocument();
    });

    it('PIN-protected profiles require the correct PIN to unlock', async () => {
      const user = userEvent.setup();
      seedStorage({ signedIn: false, profile: { username: 'locked', displayName: 'Locked User', pinHash: hashPin('4321') } });
      render(<App />);

      await user.click(screen.getByRole('button', { name: /locked user/i }));
      const pin = screen.getByLabelText(/enter pin for @locked/i);
      await user.type(pin, '0000');
      await user.click(screen.getByRole('button', { name: /unlock/i }));
      expect(await screen.findByText(/incorrect pin/i)).toBeInTheDocument();

      await user.clear(pin);
      await user.type(pin, '4321');
      await user.click(screen.getByRole('button', { name: /unlock/i }));
      expect(await screen.findByText('Hi, Locked User')).toBeInTheDocument();
    });
  });

  describe('Simple 6-tab Shell & Uncluttered TopBar', () => {
    beforeEach(() => {
      seedStorage({ profile: { username: 'tester', displayName: 'Test User' } });
    });

    it('has NO Reset Demo, NO Clear button in TopBar, NO Search Ctrl+K button in TopBar, and NO Plaid anywhere', () => {
      render(<App />);
      expect(screen.queryByText(/reset demo/i)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /clear all data/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /search & commands/i })).not.toBeInTheDocument();
      expect(screen.queryByText(/plaid/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/acme corp/i)).not.toBeInTheDocument();
    });

    it('navigates all 6 clean tabs and updates TopBar heading', async () => {
      const user = userEvent.setup();
      render(<App />);
      const tabs: Array<[string, string]> = [
        ['Budget Sheet', 'Budget Sheet'],
        ['Money Log', 'Money Log'],
        ['Goals & Debts', 'Goals & Debts'],
        ['Charts', 'Charts'],
        ['My Profile', 'My Profile'],
        ['Home', 'Home'],
      ];
      expect(within(nav()).getAllByRole('button')).toHaveLength(6);
      for (const [label, title] of tabs) {
        const btn = within(nav()).getByRole('button', {
          name: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`),
        });
        await user.click(btn);
        expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
        expect(btn).toHaveAttribute('aria-current', 'page');
      }
    });

    it('Quick Add modal creates a transaction and hides the 3-step onboarding card', async () => {
      const user = userEvent.setup();
      render(<App />);
      expect(screen.getByText('3 Easy Steps to Get Started')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Add Entry' }));
      const dialog = screen.getByRole('dialog');
      await user.type(within(dialog).getByLabelText(/amount/i), '33.50');
      await user.type(within(dialog).getByLabelText(/description/i), 'Bookstore Purchase');
      await user.click(within(dialog).getByRole('button', { name: /save entry/i }));

      expect(await screen.findByText('Saved "Bookstore Purchase"')).toBeInTheDocument();
      expect(screen.queryByText('3 Easy Steps to Get Started')).not.toBeInTheDocument();

      await user.click(within(nav()).getByRole('button', { name: 'Money Log' }));
      expect(screen.getByText('Bookstore Purchase')).toBeInTheDocument();
    });

    it('toggles light/dark theme and persists selection', async () => {
      const user = userEvent.setup();
      render(<App />);
      expect(document.documentElement.getAttribute('data-theme')).toBe('light');
      await user.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
      expect(window.localStorage.getItem('budget-manager-theme')).toBe('dark');
    });

    it('Home displays Money Coming In, Money Going Out, Left Over, Budget Sheet summary & Goals', () => {
      window.localStorage.clear();
      seedStorage({
        profile: { displayName: 'Data User' },
        state: {
          transactions: [
            { id: 'i', type: 'income', amount: 4000, category: 'Salary', description: 'Paycheck', date: thisMonthDate(1), paymentMethod: 'Bank Transfer', createdAt: '2026-05-01T00:00:00Z' },
            { id: 'e', type: 'expense', amount: 1200, category: 'Housing', description: 'Rent', date: thisMonthDate(2), paymentMethod: 'Checking', createdAt: '2026-05-02T00:00:00Z' },
          ],
          goals: [{ id: 'g', name: 'Vacation', targetAmount: 2000, currentAmount: 500, deadline: '2030-01-01', createdAt: '2026-01-01T00:00:00Z' }],
        },
      });
      render(<App />);

      expect(screen.getByText('Hi, Data User')).toBeInTheDocument();
      expect(screen.getAllByText('$4,000.00').length).toBeGreaterThan(0);
      expect(screen.getAllByText('$1,200.00').length).toBeGreaterThan(0);
      expect(screen.getAllByText('+$2,800.00').length).toBeGreaterThan(0);
      expect(screen.getByText('Vacation')).toBeInTheDocument();
      expect(screen.getByText('Paycheck')).toBeInTheDocument();
    });

    it('isolates data per user across sign out / switch account', async () => {
      window.localStorage.clear();
      const user = userEvent.setup();
      render(<App />);

      await createAccountViaGate(user, { username: 'alice', displayName: 'Alice' });
      await screen.findByText('Hi, Alice');
      await user.click(screen.getByRole('button', { name: 'Add Entry' }));
      const dialog = screen.getByRole('dialog');
      await user.type(within(dialog).getByLabelText(/amount/i), '11');
      await user.type(within(dialog).getByLabelText(/description/i), 'Alice Only');
      await user.click(within(dialog).getByRole('button', { name: /save entry/i }));

      await user.click(within(nav()).getByRole('button', { name: 'My Profile' }));
      await user.click(screen.getByRole('button', { name: /switch account \/ log out/i }));
      await user.click(await screen.findByRole('tab', { name: /create new account/i }));
      await createAccountViaGate(user, { username: 'bob', displayName: 'Bob' });
      await screen.findByText('Hi, Bob');
      await user.click(within(nav()).getByRole('button', { name: 'Money Log' }));
      expect(screen.queryByText('Alice Only')).not.toBeInTheDocument();

      await user.click(within(nav()).getByRole('button', { name: 'My Profile' }));
      await user.click(screen.getByRole('button', { name: /switch account \/ log out/i }));
      await user.click(await screen.findByRole('button', { name: /alice/i }));
      await screen.findByText('Hi, Alice');
      await user.click(within(nav()).getByRole('button', { name: 'Money Log' }));
      expect(screen.getByText('Alice Only')).toBeInTheDocument();

      expect(window.localStorage.getItem(getUserDataStorageKey('alice'))).toContain('Alice Only');
      expect(window.localStorage.getItem(getUserDataStorageKey('bob'))).not.toContain('Alice Only');
    });
  });
});
