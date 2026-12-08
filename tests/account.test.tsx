import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountView } from '../src/features/AccountView';
import { ACCOUNTS_STORAGE_KEY, ACTIVE_USER_STORAGE_KEY, hashPin } from '../src/store/AuthContext';
import { getUserDataStorageKey } from '../src/store/FinanceContext';
import type { UserProfile } from '../src/types/finance';
import { readSavedState, renderWithProviders, thisMonthDate } from './helpers';

function savedProfiles(): UserProfile[] {
  return JSON.parse(window.localStorage.getItem(ACCOUNTS_STORAGE_KEY) ?? '[]');
}

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsText(blob);
  });
}

function makeJsonFile(content: string, name = 'backup.json') {
  const file = new File([content], name, { type: 'application/json' });
  if (typeof file.text !== 'function') {
    Object.defineProperty(file, 'text', { value: () => Promise.resolve(content) });
  }
  return file;
}

describe('AccountView (My Account)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('displays the signed-in user identity, handle and PIN status', () => {
    renderWithProviders(<AccountView />, {
      profile: { displayName: 'Alex Morgan', occupation: 'Designer', location: 'Austin, TX', currency: 'EUR' },
    });
    expect(screen.getByRole('heading', { name: 'Alex Morgan', level: 3 })).toBeInTheDocument();
    expect(screen.getByText(/@tester • Designer • Austin, TX/)).toBeInTheDocument();
    expect(screen.getByText('No PIN Lock')).toBeInTheDocument();
    expect((screen.getByLabelText('Username') as HTMLInputElement).value).toBe('@tester');
    expect(screen.getByLabelText('Username')).toBeDisabled();
  });

  it('saves personal & financial info to the profile and persists it', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AccountView />);

    const name = screen.getByLabelText('Your Name');
    await user.clear(name);
    await user.type(name, 'Jordan Lee');
    await user.type(screen.getByLabelText(/email/i), 'jordan@example.com');
    await user.type(screen.getByLabelText(/occupation/i), 'Nurse');
    await user.type(screen.getByLabelText(/city/i), 'Denver, CO');
    await user.type(screen.getByLabelText(/typical monthly income/i), '6400');
    await user.selectOptions(screen.getByLabelText(/how often you get paid/i), 'semimonthly');
    await user.selectOptions(screen.getByLabelText('Currency'), 'EUR');
    await user.type(screen.getByLabelText('Notes'), 'Review insurance in June');

    await user.click(screen.getByRole('button', { name: /optional financial details/i }));
    fireEvent.change(screen.getByLabelText(/savings goal \(% of income\)/i), { target: { value: '35' } });
    fireEvent.change(screen.getByLabelText(/emergency savings goal/i), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText(/people in household/i), { target: { value: '3' } });
    await user.click(screen.getByRole('button', { name: /save profile/i }));

    expect(screen.getByRole('status')).toHaveTextContent(/saved/i);
    const saved = savedProfiles()[0];
    expect(saved).toMatchObject({
      username: 'tester',
      displayName: 'Jordan Lee',
      email: 'jordan@example.com',
      occupation: 'Nurse',
      location: 'Denver, CO',
      monthlyIncomeTarget: 6400,
      payFrequency: 'semimonthly',
      currency: 'EUR',
      targetSavingsRate: 35,
      emergencyFundMonths: 9,
      householdSize: 3,
      notes: 'Review insurance in June',
    });
    expect(readSavedState()?.currency).toBe('EUR');
    expect(screen.getByRole('heading', { name: 'Jordan Lee', level: 3 })).toBeInTheDocument();
  });

  it('clamps out-of-range savings rate and rejects an invalid PIN', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AccountView />);

    await user.click(screen.getByRole('button', { name: /optional financial details/i }));
    const profileForm = screen.getByRole('button', { name: /save profile/i }).closest('form') as HTMLFormElement;
    fireEvent.change(screen.getByLabelText(/savings goal \(% of income\)/i), { target: { value: '250' } });
    await user.type(screen.getByLabelText(/pin lock/i), '12');
    fireEvent.submit(profileForm);
    expect(screen.getByRole('status')).toHaveTextContent(/PIN must be 4 to 8 digits/i);
    expect(savedProfiles()[0].pinHash).toBeUndefined();

    await user.clear(screen.getByLabelText(/pin lock/i));
    fireEvent.submit(profileForm);
    expect(savedProfiles()[0].targetSavingsRate).toBe(100);
  });

  it('sets a PIN (hashed, never stored raw) and can remove it', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AccountView />);

    await user.type(screen.getByLabelText(/pin lock/i), '2468');
    await user.click(screen.getByRole('button', { name: /save profile/i }));

    expect(savedProfiles()[0].pinHash).toBe(hashPin('2468'));
    expect(window.localStorage.getItem(ACCOUNTS_STORAGE_KEY)).not.toContain('2468');
    expect(screen.getByText('PIN Protected')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /remove pin/i }));
    expect(savedProfiles()[0].pinHash).toBeUndefined();
    expect(screen.getByText('No PIN Lock')).toBeInTheDocument();
  });

  it('manages custom expense and income categories (add, duplicate rejection, remove)', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AccountView />);

    await user.type(screen.getByLabelText('Category Name'), 'Pet Care');
    await user.click(screen.getByRole('button', { name: /add category/i }));
    expect(screen.getByText('Pet Care')).toBeInTheDocument();
    expect(readSavedState()?.customExpenseCategories).toEqual(['Pet Care']);

    await user.type(screen.getByLabelText('Category Name'), 'pet care');
    await user.click(screen.getByRole('button', { name: /add category/i }));
    expect(screen.getByRole('status')).toHaveTextContent(/already exists/i);
    expect(readSavedState()?.customExpenseCategories).toEqual(['Pet Care']);

    await user.selectOptions(screen.getByLabelText('Category For'), 'income');
    await user.clear(screen.getByLabelText('Category Name'));
    await user.type(screen.getByLabelText('Category Name'), 'Side Hustle');
    await user.click(screen.getByRole('button', { name: /add category/i }));
    expect(readSavedState()?.customIncomeCategories).toEqual(['Side Hustle']);
    expect(screen.getByText('Custom Income Categories (1)')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove spending category Pet Care' }));
    await user.click(screen.getByRole('button', { name: 'Remove income category Side Hustle' }));
    expect(readSavedState()?.customExpenseCategories).toEqual([]);
    expect(readSavedState()?.customIncomeCategories).toEqual([]);
  });

  it('exports a full JSON backup containing all of the user’s data', async () => {
    const user = userEvent.setup();
    let captured: Blob | null = null;
    Object.defineProperty(URL, 'createObjectURL', {
      value: vi.fn((b: Blob) => {
        captured = b;
        return 'blob:backup';
      }),
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true, writable: true });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    renderWithProviders(<AccountView />, {
      state: {
        transactions: [{ id: 't', type: 'expense', amount: 5, category: 'Dining', description: 'Backup me', date: thisMonthDate(1), paymentMethod: 'Cash', createdAt: '2026-01-01T00:00:00Z' }],
        debts: [{ id: 'd', name: 'Loan', balance: 99, apr: 3, minimumPayment: 9, createdAt: '2026-01-01T00:00:00Z' }],
      },
    });
    await user.click(screen.getByRole('button', { name: /save backup file/i }));

    expect(clickSpy).toHaveBeenCalledTimes(1);
    const parsed = JSON.parse(await readBlob(captured!));
    expect(parsed).toMatchObject({ app: 'VerdeLedger', version: 2, username: 'tester' });
    expect(parsed.state.transactions[0].description).toBe('Backup me');
    expect(parsed.state.debts[0].name).toBe('Loan');
  });

  it('restores a JSON backup via file upload and reports counts', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AccountView />);
    const backup = JSON.stringify({
      app: 'VerdeLedger',
      version: 2,
      state: {
        transactions: [{ id: 'r1', type: 'income', amount: 10, category: 'Gifts', description: 'Restored', date: '2026-05-01', paymentMethod: 'Cash', createdAt: '2026-05-01T00:00:00Z' }],
        budgets: [],
        goals: [],
        recurring: [],
        accounts: [],
        debts: [{ id: 'dd', name: 'Restored Debt', balance: 10, apr: 1, minimumPayment: 1, createdAt: '2026-05-01T00:00:00Z' }],
        customExpenseCategories: ['Hobby'],
        customIncomeCategories: [],
        currency: 'USD',
      },
    });
    await user.upload(screen.getByLabelText(/choose backup file to restore/i), makeJsonFile(backup));

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/restored/i));
    const saved = readSavedState()!;
    expect(saved.transactions[0].description).toBe('Restored');
    expect(saved.customExpenseCategories).toEqual(['Hobby']);
    expect(screen.getByText('Hobby')).toBeInTheDocument();
  });

  it('rejects an invalid backup file and leaves existing data untouched', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AccountView />, { state: { customExpenseCategories: ['Keep'] } });
    await user.upload(screen.getByLabelText(/choose backup file to restore/i), makeJsonFile('{ definitely not json'));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/could not parse json/i));
    expect(readSavedState()!.customExpenseCategories).toEqual(['Keep']);

    await user.upload(screen.getByLabelText(/choose backup file to restore/i), makeJsonFile(JSON.stringify({ hello: 'world' })));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/does not contain valid verdeledger/i));
    expect(readSavedState()!.customExpenseCategories).toEqual(['Keep']);
  });

  it('clearing financial data requires confirmation, can be cancelled, and keeps the profile', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AccountView />, {
      state: { debts: [{ id: 'd', name: 'Loan', balance: 99, apr: 3, minimumPayment: 9, createdAt: '2026-01-01T00:00:00Z' }] },
    });

    await user.click(screen.getByRole('button', { name: /clear all my data/i }));
    await user.click(screen.getByRole('button', { name: /^cancel$/i }));
    expect(readSavedState()!.debts).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: /clear all my data/i }));
    await user.click(screen.getByRole('button', { name: /yes, clear all data/i }));
    expect(screen.getByRole('status')).toHaveTextContent(/cleared/i);
    expect(readSavedState()!.debts).toHaveLength(0);
    expect(savedProfiles()).toHaveLength(1);
  });

  it('deleting the account removes the profile and its namespaced data and signs out', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AccountView />, {
      state: { customExpenseCategories: ['Gone'] },
    });
    expect(window.localStorage.getItem(getUserDataStorageKey('tester'))).not.toBeNull();

    await user.click(screen.getByRole('button', { name: /^delete account$/i }));
    await user.click(screen.getByRole('button', { name: /yes, delete @tester/i }));

    await waitFor(() => expect(savedProfiles()).toHaveLength(0));
    expect(window.localStorage.getItem(ACTIVE_USER_STORAGE_KEY)).toBeNull();
  });

  it('Sign Out clears the active session but keeps the profile', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AccountView />);
    await user.click(screen.getByRole('button', { name: /switch account \/ log out/i }));
    await waitFor(() => expect(window.localStorage.getItem(ACTIVE_USER_STORAGE_KEY)).toBeNull());
    expect(savedProfiles()).toHaveLength(1);
  });

  it('shows standard category counts when no custom categories exist', () => {
    renderWithProviders(<AccountView />);
    const section = screen.getByText('Custom Spending Categories (0)').parentElement as HTMLElement;
    expect(within(section).getByText(/12 standard categories/i)).toBeInTheDocument();
  });
});
