import '@testing-library/jest-dom/vitest';
import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { TransactionsView } from '../src/features/TransactionsView';
import { WorksheetView } from '../src/features/WorksheetView';
import { encodeCloudPairCode } from '../src/services/cloudSync';
import { hashPin } from '../src/store/AuthContext';
import type { AccountTransferBundle } from '../src/utils/accountTransfer';
import { getMonthKey } from '../src/utils/format';
import { readSavedState, renderWithProviders, seedStorage, thisMonthDate } from './helpers';

const FAKE_TOKEN = 'test-token-ui-001';

describe('v11 True Two-Way Live Cloud Sync, README Link & Everyday UX', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.history.replaceState(null, '', '/');
  });

  it('README.md has the prominent Live Website URL right at the top (first 10 lines)', () => {
    const readme = fs.readFileSync(path.resolve(process.cwd(), 'README.md'), 'utf8');
    const first10 = readme.split(/\r?\n/).slice(0, 10).join('\n');
    expect(first10).toContain('https://mrrykon.github.io/verdeledger-budget-manager/');
  });

  it('connects Cloud Sync, auto-pushes Budget Sheet edits, and live-pulls remote Phone updates on focus without reload', async () => {
    const user = userEvent.setup();
    const month = getMonthKey();

    let remoteBundle: AccountTransferBundle | null = null;
    const patchCalls: AccountTransferBundle[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.includes('/gists?per_page=100') && method === 'GET') {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.endsWith('/gists') && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}'));
        remoteBundle = JSON.parse(body.files['verdeledger-vault.json'].content);
        return new Response(
          JSON.stringify({ id: 'gist-live-1', updated_at: new Date().toISOString() }),
          { status: 201 }
        );
      }
      if (url.includes('/gists/gist-live-1') && method === 'PATCH') {
        const body = JSON.parse(String(init?.body ?? '{}'));
        remoteBundle = JSON.parse(body.files['verdeledger-vault.json'].content);
        patchCalls.push(remoteBundle!);
        return new Response(
          JSON.stringify({ id: 'gist-live-1', updated_at: remoteBundle!.exportedAt }),
          { status: 200 }
        );
      }
      if (url.includes('/gists/gist-live-1') && method === 'GET') {
        return new Response(
          JSON.stringify({
            id: 'gist-live-1',
            updated_at: remoteBundle?.exportedAt ?? new Date().toISOString(),
            files: {
              'verdeledger-vault.json': { content: JSON.stringify(remoteBundle) },
            },
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });

    seedStorage({ profile: { username: 'cloud_pc', displayName: 'Cloud PC' } });
    render(<App />);

    const nav = () => screen.getByRole('navigation');

    // 1) Connect Cloud Sync in My Profile
    await user.click(within(nav()).getByRole('button', { name: 'My Profile' }));
    await user.type(screen.getByLabelText(/github sync token/i), FAKE_TOKEN);
    await user.click(screen.getByRole('button', { name: /2\. turn on live cloud sync/i }));

    expect(await screen.findByText('Live Auto-Sync Active')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^cloud sync:/i })).toBeInTheDocument();

    // 2) Edit Budget Sheet -> triggers debounced auto-push (PATCH)
    await user.click(within(nav()).getByRole('button', { name: 'Budget Sheet' }));
    await user.click(screen.getAllByRole('button', { name: /load starter categories \(\$0\)/i })[0]);
    const inc = screen.getByLabelText('Primary Income amount');
    fireEvent.focus(inc);
    fireEvent.change(inc, { target: { value: '5100' } });
    fireEvent.blur(inc);

    await waitFor(
      () => {
        expect(patchCalls.length).toBeGreaterThan(0);
        const latest = patchCalls[patchCalls.length - 1];
        expect(latest.data.worksheets?.[month].incomeSources[0].amount).toBe(5100);
      },
      { timeout: 3500 }
    );

    // 3) Simulate Phone editing the vault remotely -> window focus triggers auto-pull live without reload!
    await user.click(within(nav()).getByRole('button', { name: 'Home' }));
    remoteBundle = {
      ...remoteBundle!,
      exportedAt: '2099-01-01T00:00:00.000Z',
      data: {
        ...remoteBundle!.data,
        transactions: [
          {
            id: 'phone-tx-1',
            type: 'expense',
            amount: 45,
            category: 'Dining',
            description: 'Phone Dinner',
            date: thisMonthDate(4),
            paymentMethod: 'Debit Card',
            createdAt: '2026-12-04T00:00:00Z',
          },
        ],
      },
    };

    window.dispatchEvent(new Event('focus'));
    expect(await screen.findByText('Phone Dinner')).toBeInTheDocument();
    expect(readSavedState('cloud_pc')?.transactions[0].description).toBe('Phone Dinner');
  });

  it('fresh phone logs in via AuthGate Live Cloud Sync and #cloudpair= hash with PIN enforcement', async () => {
    const user = userEvent.setup();
    const lockedBundle: AccountTransferBundle = {
      version: 1,
      exportedAt: '2026-12-08T02:00:00.000Z',
      profile: {
        username: 'phone_sync',
        displayName: 'Phone Sync',
        currency: 'USD',
        pinHash: hashPin('2468'),
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-08T02:00:00Z',
      },
      data: {
        transactions: [
          {
            id: 'tx-c',
            type: 'income',
            amount: 3333,
            category: 'Salary',
            description: 'Cloud Salary',
            date: thisMonthDate(2),
            paymentMethod: 'Bank Transfer',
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
        worksheets: {},
        currency: 'USD',
      },
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/gists/gist-pair-9')) {
        return new Response(
          JSON.stringify({
            id: 'gist-pair-9',
            updated_at: lockedBundle.exportedAt,
            files: { 'verdeledger-vault.json': { content: JSON.stringify(lockedBundle) } },
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify([]), { status: 200 });
    });

    const pairCode = encodeCloudPairCode(FAKE_TOKEN, 'gist-pair-9', 'phone_sync');

    // 1) AuthGate -> Log In -> Cloud Sync pairing code -> PIN prompt -> Home
    render(<App />);
    await user.click(screen.getByRole('tab', { name: /^log in$/i }));
    fireEvent.change(screen.getByLabelText(/github sync token or pairing link/i), {
      target: { value: pairCode },
    });
    await user.click(screen.getByRole('button', { name: /connect & log in/i }));

    expect(await screen.findByText(/enter your account pin to finish connecting/i)).toBeInTheDocument();
    const pinField = document.querySelector('#auth-cloud-unlock-pin') as HTMLInputElement;
    await user.type(pinField, '0000');
    await user.click(screen.getByRole('button', { name: /unlock & connect/i }));
    expect(await screen.findByText(/incorrect pin/i)).toBeInTheDocument();

    await user.clear(pinField);
    await user.type(pinField, '2468');
    await user.click(screen.getByRole('button', { name: /unlock & connect/i }));
    expect(await screen.findByText('Hi, Phone Sync')).toBeInTheDocument();
    expect(screen.getAllByText('$3,333.00').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /cloud sync/i })).toBeInTheDocument();

    // 2) #cloudpair= URL hash -> cleans hash -> PIN prompt -> Home
    cleanup();
    window.localStorage.clear();
    window.history.replaceState(null, '', `#cloudpair=${encodeURIComponent(pairCode)}`);
    render(<App />);

    expect(await screen.findByRole('heading', { name: /unlock your account/i })).toBeInTheDocument();
    expect(window.location.hash).toBe('');
    await user.type(screen.getByLabelText('Account PIN'), '2468');
    await user.click(screen.getByRole('button', { name: /unlock & log in/i }));
    expect(await screen.findByText('Hi, Phone Sync')).toBeInTheDocument();
    expect(screen.getByText('Cloud Salary')).toBeInTheDocument();
  });

  it('supports Undo Delete in TransactionsView, Expand/Collapse All in WorksheetView, and Month-over-Month Comparison on Home', async () => {
    const user = userEvent.setup();

    // 1) Undo Delete in TransactionsView
    renderWithProviders(<TransactionsView />, {
      state: {
        transactions: [
          {
            id: 'tx-undo',
            type: 'expense',
            amount: 8.25,
            category: 'Dining',
            description: 'Coffee Shop',
            date: thisMonthDate(3),
            paymentMethod: 'Cash',
            createdAt: '2026-12-03T00:00:00Z',
          },
        ],
      },
    });
    await user.click(screen.getByRole('button', { name: 'Delete Coffee Shop' }));
    expect(screen.queryByText('Coffee Shop')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^undo$/i }));
    expect(screen.getByText('Coffee Shop')).toBeInTheDocument();
    expect(readSavedState()?.transactions).toHaveLength(1);

    cleanup();

    // 2) Expand All / Collapse All in WorksheetView
    renderWithProviders(<WorksheetView />);
    await user.click(screen.getAllByRole('button', { name: /load starter categories \(\$0\)/i })[0]);
    expect(screen.getByLabelText('Fuel Today')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /collapse all/i }));
    expect(screen.queryByLabelText('Fuel Today')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /expand all/i }));
    expect(screen.getByLabelText('Fuel Today')).toBeInTheDocument();

    cleanup();

    // 3) Month-over-Month Comparison on Home
    const currMonth = getMonthKey();
    const [cy, cm] = currMonth.split('-').map(Number);
    const prevMonth = cm === 1 ? `${cy - 1}-12` : `${cy}-${String(cm - 1).padStart(2, '0')}`;
    seedStorage({
      profile: { username: 'momuser', displayName: 'MoM User' },
      state: {
        transactions: [
          {
            id: 'prev-e',
            type: 'expense',
            amount: 500,
            category: 'Groceries',
            description: 'Prev Market',
            date: `${prevMonth}-10`,
            paymentMethod: 'Checking',
            createdAt: '2026-11-10T00:00:00Z',
          },
          {
            id: 'curr-e',
            type: 'expense',
            amount: 380,
            category: 'Groceries',
            description: 'Curr Market',
            date: `${currMonth}-05`,
            paymentMethod: 'Checking',
            createdAt: '2026-12-05T00:00:00Z',
          },
        ],
      },
    });
    render(<App />);
    expect(screen.getByText(/\$120\.00/)).toBeInTheDocument();
    expect(screen.getByText(/less than/i)).toBeInTheDocument();
  });
});
