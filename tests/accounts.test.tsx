import '@testing-library/jest-dom/vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AccountsView } from '../src/features/AccountsView';
import type { FinancialAccount } from '../src/types/finance';
import { readSavedState, renderWithProviders } from './helpers';

function acct(
  partial: Partial<FinancialAccount> & Pick<FinancialAccount, 'id' | 'name' | 'type' | 'balance'>
): FinancialAccount {
  return {
    currency: 'USD',
    source: 'manual',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...partial,
  };
}

describe('AccountsView (My Balances — v5)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('starts empty with calm Connect Your Bank (Plaid) card & collapsed Setup Guide', () => {
    renderWithProviders(<AccountsView />);
    expect(screen.getByRole('heading', { name: 'My Balances' })).toBeInTheDocument();
    expect(screen.getByText(/no accounts or cards added yet/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /connect your bank \(plaid\)/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /setup guide & server settings/i })).toBeInTheDocument();
  });

  it('adds, edits inline balance, edits details, and removes an account or card', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AccountsView />);

    await user.click(screen.getAllByRole('button', { name: /add account or card/i })[0]);
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/account name/i), 'Main Checking');
    await user.type(within(dialog).getByLabelText(/current balance/i), '2500.75');
    await user.type(within(dialog).getByLabelText(/bank \/ institution/i), 'Local Credit Union');
    await user.type(within(dialog).getByLabelText(/last 4 digits/i), '4242');
    await user.click(within(dialog).getByRole('button', { name: /^add account$/i }));

    expect(screen.getByText('Main Checking')).toBeInTheDocument();
    expect(screen.getByText('Local Credit Union')).toBeInTheDocument();
    expect(screen.getByText('•••• 4242')).toBeInTheDocument();
    expect(readSavedState()?.accounts[0]).toMatchObject({
      name: 'Main Checking',
      balance: 2500.75,
      institutionName: 'Local Credit Union',
      mask: '4242',
    });

    // Inline balance update
    await user.click(screen.getByRole('button', { name: /update balance/i }));
    const balInput = screen.getByLabelText('New balance for Main Checking');
    await user.clear(balInput);
    await user.type(balInput, '3100');
    await user.click(screen.getByRole('button', { name: /^save$/i }));
    expect(readSavedState()?.accounts[0].balance).toBe(3100);

    // Edit account modal
    await user.click(screen.getByRole('button', { name: /^edit$/i }));
    const editDialog = screen.getByRole('dialog');
    const nameInput = within(editDialog).getByLabelText(/account name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Primary Checking');
    await user.click(within(editDialog).getByRole('button', { name: /save changes/i }));
    expect(screen.getByText('Primary Checking')).toBeInTheDocument();

    // Remove account
    await user.click(screen.getByRole('button', { name: /^remove$/i }));
    expect(screen.queryByText('Primary Checking')).not.toBeInTheDocument();
    expect(readSavedState()?.accounts).toHaveLength(0);
  });

  it('computes What You Own, What You Owe, and Total Net Worth across accounts and debts', () => {
    renderWithProviders(<AccountsView />, {
      state: {
        accounts: [
          acct({ id: '1', name: 'Checking', type: 'checking', balance: 3000 }),
          acct({ id: '2', name: 'Savings', type: 'savings', balance: 7000 }),
          acct({ id: '3', name: 'Visa', type: 'credit', balance: 1000, creditLimit: 4000 }),
        ],
        debts: [
          {
            id: 'd1',
            name: 'Student Loan',
            balance: 6000,
            apr: 5,
            minimumPayment: 100,
            createdAt: '2026-01-01T00:00:00Z',
          },
        ],
      },
    });

    const ownCard = screen.getByText('What You Own').closest('.feature-kpi-card') as HTMLElement;
    const oweCard = screen.getByText('What You Owe').closest('.feature-kpi-card') as HTMLElement;
    const nwCard = screen.getByText('Total Net Worth').closest('.feature-kpi-card') as HTMLElement;

    expect(within(ownCard).getByText('$10,000.00')).toBeInTheDocument();
    expect(within(oweCard).getByText('$7,000.00')).toBeInTheDocument();
    expect(within(nwCard).getByText('$3,000.00')).toBeInTheDocument();
    expect(screen.getByText(/25% of \$4,000\.00/)).toBeInTheDocument();
  });
});
