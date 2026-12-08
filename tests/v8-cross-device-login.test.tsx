import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { AccountView } from '../src/features/AccountView';
import { ACTIVE_USER_STORAGE_KEY, hashPin } from '../src/store/AuthContext';
import type { FinanceState, UserProfile } from '../src/types/finance';
import { buildPhoneTransferUrl, encodeAccountTransferCode } from '../src/utils/accountTransfer';
import { readSavedState, renderWithProviders, thisMonthDate } from './helpers';

const pcProfile: UserProfile = {
  username: 'pc_user',
  displayName: 'PC User',
  currency: 'USD',
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

const pcData: FinanceState = {
  transactions: [
    {
      id: 'tx-pc-1',
      type: 'expense',
      amount: 185,
      category: 'Groceries',
      description: 'PC Market Run',
      date: thisMonthDate(3),
      paymentMethod: 'Checking',
      createdAt: '2026-12-03T00:00:00Z',
    },
  ],
  budgets: [{ id: 'b1', category: 'Groceries', limit: 600 }],
  goals: [],
  recurring: [],
  accounts: [],
  debts: [],
  rules: [],
  customExpenseCategories: [],
  customIncomeCategories: [],
  worksheets: {
    [thisMonthDate(1).slice(0, 7)]: {
      monthKey: thisMonthDate(1).slice(0, 7),
      incomeSources: [{ id: 'inc-pc', name: 'PC Salary', amount: 4800 }],
      taxesCurrent: 400,
      taxesFuture: 400,
      expenses: [{ id: 'exp-pc', name: 'Rent', current: 1500, future: 1500 }],
      debts: [],
      earningsGrids: [],
      updatedAt: '2026-12-07T00:00:00Z',
    },
  },
  currency: 'USD',
};

describe('v8 Always-Visible Log In & PC-to-Phone Account Transfer', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.history.replaceState(null, '', '/');
  });

  it('always shows both Log In and Create Account tabs on an empty browser and guides unknown usernames', async () => {
    const user = userEvent.setup();
    render(<App />);

    const logInTab = screen.getByRole('tab', { name: /^log in$/i });
    const createTab = screen.getByRole('tab', { name: /^create account$/i });
    expect(logInTab).toBeInTheDocument();
    expect(createTab).toBeInTheDocument();

    await user.click(logInTab);
    expect(screen.getByRole('heading', { name: /log in to your account/i })).toBeInTheDocument();
    expect(screen.getByText(/log in from your pc \/ another device/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/^username$/i), 'pc_user');
    await user.click(screen.getByRole('button', { name: /^log in$/i }));

    expect(
      await screen.findByText(/couldn't find "@pc_user" on this device yet/i)
    ).toBeInTheDocument();
    expect(screen.getAllByText(/log in from your pc \/ another device/i).length).toBeGreaterThan(0);
  });

  it('transfers PC account + Budget Sheet + Money Log to fresh phone via Sync Code and Account File', async () => {
    const user = userEvent.setup();
    const code = await encodeAccountTransferCode(pcProfile, pcData);

    // 1) Via Sync Code pasted into Log In -> From Another Device
    render(<App />);
    await user.click(screen.getByRole('tab', { name: /^log in$/i }));
    fireEvent.change(screen.getByLabelText(/sync code \(vl1:\.\.\.\) or phone login link/i), {
      target: { value: code },
    });
    await user.click(screen.getByRole('button', { name: /log in & load my data/i }));

    expect(await screen.findByText('Hi, PC User')).toBeInTheDocument();
    expect(screen.getAllByText('$4,800.00').length).toBeGreaterThan(0);
    // Outflow: 185 (Money Log) + 1500 (Rent) + 400 (Taxes) = 2085
    expect(screen.getAllByText('$2,085.00').length).toBeGreaterThan(0);
    expect(window.localStorage.getItem(ACTIVE_USER_STORAGE_KEY)).toBe('pc_user');
    expect(readSavedState('pc_user')?.transactions[0].description).toBe('PC Market Run');

    cleanup();
    window.localStorage.clear();

    // 2) Via Account File (.json) upload
    render(<App />);
    await user.click(screen.getByRole('tab', { name: /^log in$/i }));
    const fileJson = JSON.stringify({ version: 1, exportedAt: '2026-12-07T00:00:00Z', profile: pcProfile, data: pcData });
    const file = new File([fileJson], 'verdeledger-account-pc_user.json', { type: 'application/json' });
    if (typeof file.text !== 'function') {
      Object.defineProperty(file, 'text', { value: () => Promise.resolve(fileJson) });
    }
    await user.upload(screen.getByLabelText('Upload Account File'), file);

    expect(await screen.findByText('Hi, PC User')).toBeInTheDocument();
    expect(screen.getByText('PC Market Run')).toBeInTheDocument();
  });

  it('automatically logs in from #transfer= URL hash, cleans hash, and shows welcome toast', async () => {
    const code = await encodeAccountTransferCode(pcProfile, pcData);
    const fullUrl = buildPhoneTransferUrl(code);
    window.history.replaceState(null, '', fullUrl.slice(fullUrl.indexOf('#')));

    render(<App />);

    expect(await screen.findByText('Hi, PC User')).toBeInTheDocument();
    expect(await screen.findByText('Loaded @pc_user from another device')).toBeInTheDocument();
    expect(window.location.hash).toBe('');
    expect(screen.getAllByText('$4,800.00').length).toBeGreaterThan(0);
    expect(screen.getByText('PC Market Run')).toBeInTheDocument();
  });

  it('requires correct PIN before unlocking PIN-protected Sync Code and #transfer= URL hash', async () => {
    const user = userEvent.setup();
    const lockedProfile: UserProfile = {
      ...pcProfile,
      username: 'locked_pc',
      displayName: 'Locked PC',
      pinHash: hashPin('2468'),
    };
    const code = await encodeAccountTransferCode(lockedProfile, pcData);

    // 1) PIN-protected Sync Code in Log In tab
    render(<App />);
    await user.click(screen.getByRole('tab', { name: /^log in$/i }));
    fireEvent.change(screen.getByLabelText(/sync code \(vl1:\.\.\.\) or phone login link/i), {
      target: { value: code },
    });
    await user.click(screen.getByRole('button', { name: /log in & load my data/i }));

    expect(await screen.findByText(/enter pin to unlock @locked_pc/i)).toBeInTheDocument();
    const syncPinInput = document.querySelector('#auth-transfer-unlock-pin') as HTMLInputElement;
    await user.type(syncPinInput, '0000');
    await user.click(screen.getByRole('button', { name: /unlock & log in/i }));
    expect(await screen.findByText(/incorrect pin/i)).toBeInTheDocument();

    await user.clear(syncPinInput);
    await user.type(syncPinInput, '2468');
    await user.click(screen.getByRole('button', { name: /unlock & log in/i }));
    expect(await screen.findByText('Hi, Locked PC')).toBeInTheDocument();

    cleanup();
    window.localStorage.clear();

    // 2) PIN-protected #transfer= URL hash
    window.history.replaceState(null, '', `#transfer=${encodeURIComponent(code)}`);
    render(<App />);
    expect(await screen.findByRole('heading', { name: /unlock your account/i })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Account PIN'), '9999');
    await user.click(screen.getByRole('button', { name: /unlock & log in/i }));
    expect(await screen.findByText(/incorrect pin/i)).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Account PIN'));
    await user.type(screen.getByLabelText('Account PIN'), '2468');
    await user.click(screen.getByRole('button', { name: /unlock & log in/i }));
    expect(await screen.findByText('Hi, Locked PC')).toBeInTheDocument();
  });

  it('re-importing a newer bundle for an already-signed-in local user updates FinanceContext in memory via dataRevision', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Create @pc_user locally with $0
    await user.type(screen.getByLabelText('Your Name'), 'Old Name');
    await user.type(screen.getByLabelText('Pick a Username'), 'pc_user');
    await user.click(screen.getByRole('button', { name: /start my budget/i }));
    expect(await screen.findByText('Hi, Old Name')).toBeInTheDocument();
    expect(screen.queryByText('PC Market Run')).not.toBeInTheDocument();

    // Sign out, import newer pc_user bundle via Log In -> Sync Code -> updates in memory immediately
    await user.click(within(screen.getByRole('navigation')).getByRole('button', { name: 'My Profile' }));
    await user.click(screen.getByRole('button', { name: /switch account \/ log out/i }));

    const newerCode = await encodeAccountTransferCode(
      { ...pcProfile, displayName: 'Updated PC User' },
      pcData
    );
    fireEvent.change(
      await screen.findByLabelText(/sync code \(vl1:\.\.\.\) or phone login link/i),
      { target: { value: newerCode } }
    );
    await user.click(screen.getByRole('button', { name: /log in & load my data/i }));

    expect(await screen.findByText('Hi, Updated PC User')).toBeInTheDocument();
    expect(screen.getByText('PC Market Run')).toBeInTheDocument();
    expect(screen.getAllByText('$4,800.00').length).toBeGreaterThan(0);
  });

  it('renders AccountView PC-to-Phone card with scannable QR code and copy/download actions', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    renderWithProviders(<AccountView />, {
      profile: { username: 'qr_tester', displayName: 'QR Tester' },
      state: { transactions: pcData.transactions },
    });

    expect(screen.getByText(/log in on your phone \/ another device/i)).toBeInTheDocument();
    const qrImg = await screen.findByAltText(/qr code to log into @qr_tester on your phone/i);
    expect(qrImg).toHaveAttribute('src', expect.stringContaining('data:image/png;base64'));

    const copyLinkBtn = screen.getByRole('button', { name: /copy phone login link/i });
    await waitFor(() => expect(copyLinkBtn).toBeEnabled());
    fireEvent.click(copyLinkBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining('#transfer=')));
    expect(screen.getByRole('button', { name: /copy sync code/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /download account file \(\.json\)/i })).toBeInTheDocument();
  });
});
