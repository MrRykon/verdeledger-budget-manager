import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ACCOUNTS_STORAGE_KEY,
  ACTIVE_USER_STORAGE_KEY,
  AuthProvider,
  hashPin,
  normalizeUsername,
  useAuth,
} from '../src/store/AuthContext';
import { FinanceProvider, getUserDataStorageKey, useFinance } from '../src/store/FinanceContext';

const authWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <AuthProvider>{children}</AuthProvider>
);

const fullWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <AuthProvider>
    <FinanceProvider>{children}</FinanceProvider>
  </AuthProvider>
);

describe('AuthContext helpers', () => {
  it('normalizes usernames', () => {
    expect(normalizeUsername('  Jane Doe  ')).toBe('jane-doe');
    expect(normalizeUsername('A.B_c-9!@#')).toBe('a.b_c-9');
    expect(normalizeUsername('')).toBe('');
  });

  it('hashes PINs deterministically without storing the raw PIN', () => {
    expect(hashPin('1234')).toBe(hashPin(' 1234 '));
    expect(hashPin('1234')).not.toBe(hashPin('1235'));
    expect(hashPin('1234')).not.toContain('1234');
  });
});

describe('AuthContext provider', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('starts unauthenticated with no profiles', () => {
    const { result } = renderHook(() => useAuth(), { wrapper: authWrapper });
    expect(result.current.profiles).toEqual([]);
    expect(result.current.activeUser).toBeNull();
    expect(result.current.isAuthenticated).toBe(false);
  });

  it('throws when useAuth is used outside AuthProvider', () => {
    expect(() => renderHook(() => useAuth())).toThrow(/AuthProvider/);
  });

  it('creates a profile, signs in automatically, and persists it', () => {
    const { result } = renderHook(() => useAuth(), { wrapper: authWrapper });

    let res: ReturnType<typeof result.current.createProfile> | undefined;
    act(() => {
      res = result.current.createProfile({
        username: 'Jane Doe',
        displayName: '  Jane  ',
        email: 'jane@example.com',
        currency: 'EUR',
        monthlyIncomeTarget: 5200,
      });
    });

    expect(res?.ok).toBe(true);
    expect(result.current.isAuthenticated).toBe(true);
    expect(result.current.activeUser).toMatchObject({
      username: 'jane-doe',
      displayName: 'Jane',
      email: 'jane@example.com',
      currency: 'EUR',
      monthlyIncomeTarget: 5200,
      payFrequency: 'biweekly',
      targetSavingsRate: 20,
      emergencyFundMonths: 6,
      householdSize: 1,
    });
    expect(result.current.activeUser?.pinHash).toBeUndefined();

    const stored = JSON.parse(window.localStorage.getItem(ACCOUNTS_STORAGE_KEY) ?? '[]');
    expect(stored).toHaveLength(1);
    expect(stored[0].username).toBe('jane-doe');
    expect(window.localStorage.getItem(ACTIVE_USER_STORAGE_KEY)).toBe('jane-doe');
  });

  it('rejects invalid input: short/duplicate usernames, empty display name, bad PIN', () => {
    const { result } = renderHook(() => useAuth(), { wrapper: authWrapper });

    let res: ReturnType<typeof result.current.createProfile> | undefined;
    act(() => {
      res = result.current.createProfile({ username: 'a', displayName: 'A' });
    });
    expect(res).toMatchObject({ ok: false });

    act(() => {
      res = result.current.createProfile({ username: 'sam', displayName: '   ' });
    });
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/display name/i) });

    act(() => {
      res = result.current.createProfile({ username: 'sam', displayName: 'Sam', pin: '12' });
    });
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/PIN/) });

    act(() => {
      res = result.current.createProfile({ username: 'sam', displayName: 'Sam' });
    });
    expect(res?.ok).toBe(true);

    act(() => {
      res = result.current.createProfile({ username: 'SAM', displayName: 'Other Sam' });
    });
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/already exists/i) });
    expect(result.current.profiles).toHaveLength(1);
  });

  it('enforces PIN on sign-in and never stores the raw PIN', () => {
    const { result } = renderHook(() => useAuth(), { wrapper: authWrapper });

    act(() => {
      result.current.createProfile({ username: 'locked', displayName: 'Locked', pin: '4321' });
    });
    expect(window.localStorage.getItem(ACCOUNTS_STORAGE_KEY)).not.toContain('4321');
    expect(result.current.activeUser?.pinHash).toBe(hashPin('4321'));

    act(() => {
      result.current.signOut();
    });
    expect(result.current.isAuthenticated).toBe(false);
    expect(window.localStorage.getItem(ACTIVE_USER_STORAGE_KEY)).toBeNull();

    let res: ReturnType<typeof result.current.signIn> | undefined;
    act(() => {
      res = result.current.signIn('locked');
    });
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/PIN is required/i) });

    act(() => {
      res = result.current.signIn('locked', '0000');
    });
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/incorrect pin/i) });
    expect(result.current.isAuthenticated).toBe(false);

    act(() => {
      res = result.current.signIn('LOCKED', '4321');
    });
    expect(res?.ok).toBe(true);
    expect(result.current.activeUser?.username).toBe('locked');

    expect(result.current.verifyPin('locked', '4321')).toBe(true);
    expect(result.current.verifyPin('locked', '1111')).toBe(false);
    expect(result.current.verifyPin('ghost', '1111')).toBe(false);
  });

  it('signing in to an unknown account fails', () => {
    const { result } = renderHook(() => useAuth(), { wrapper: authWrapper });
    let res: ReturnType<typeof result.current.signIn> | undefined;
    act(() => {
      res = result.current.signIn('nobody');
    });
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/not found/i) });
  });

  it('updates profile fields, sets and removes a PIN', () => {
    const { result } = renderHook(() => useAuth(), { wrapper: authWrapper });
    act(() => {
      result.current.createProfile({ username: 'pat', displayName: 'Pat' });
    });

    let res: ReturnType<typeof result.current.updateProfile> | undefined;
    act(() => {
      res = result.current.updateProfile({
        displayName: 'Patricia',
        occupation: 'Engineer',
        location: 'Austin, TX',
        targetSavingsRate: 35,
        emergencyFundMonths: 9,
        monthlyIncomeTarget: 8000,
        pin: '9999',
      });
    });
    expect(res?.ok).toBe(true);
    expect(result.current.activeUser).toMatchObject({
      displayName: 'Patricia',
      occupation: 'Engineer',
      location: 'Austin, TX',
      targetSavingsRate: 35,
      emergencyFundMonths: 9,
      monthlyIncomeTarget: 8000,
      pinHash: hashPin('9999'),
    });

    act(() => {
      res = result.current.updateProfile({ displayName: '   ' });
    });
    expect(res).toMatchObject({ ok: false });
    expect(result.current.activeUser?.displayName).toBe('Patricia');

    act(() => {
      res = result.current.updateProfile({ pin: 'abc' });
    });
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/PIN/) });

    act(() => {
      res = result.current.updateProfile({ removePin: true });
    });
    expect(res?.ok).toBe(true);
    expect(result.current.activeUser?.pinHash).toBeUndefined();
  });

  it('updateProfile fails when nobody is signed in', () => {
    const { result } = renderHook(() => useAuth(), { wrapper: authWrapper });
    let res: ReturnType<typeof result.current.updateProfile> | undefined;
    act(() => {
      res = result.current.updateProfile({ displayName: 'X' });
    });
    expect(res).toMatchObject({ ok: false });
  });

  it('restores the active session from localStorage after remount', () => {
    const first = renderHook(() => useAuth(), { wrapper: authWrapper });
    act(() => {
      first.result.current.createProfile({ username: 'kim', displayName: 'Kim' });
    });
    first.unmount();

    const second = renderHook(() => useAuth(), { wrapper: authWrapper });
    expect(second.result.current.isAuthenticated).toBe(true);
    expect(second.result.current.activeUser?.username).toBe('kim');
  });

  it('survives corrupted stored profiles', () => {
    window.localStorage.setItem(ACCOUNTS_STORAGE_KEY, '{not json');
    window.localStorage.setItem(ACTIVE_USER_STORAGE_KEY, 'ghost');
    const { result } = renderHook(() => useAuth(), { wrapper: authWrapper });
    expect(result.current.profiles).toEqual([]);
    expect(result.current.activeUser).toBeNull();
  });

  it('deleting a profile removes it and its namespaced data and signs out', () => {
    const { result } = renderHook(() => useAuth(), { wrapper: authWrapper });
    act(() => {
      result.current.createProfile({ username: 'gone', displayName: 'Gone' });
      result.current.createProfile({ username: 'stay', displayName: 'Stay' });
    });
    window.localStorage.setItem(getUserDataStorageKey('gone'), '{"transactions":[],"budgets":[]}');
    window.localStorage.setItem(getUserDataStorageKey('stay'), '{"transactions":[],"budgets":[]}');

    act(() => {
      result.current.signIn('gone');
    });
    act(() => {
      result.current.deleteProfile('gone');
    });

    expect(result.current.profiles.map((p) => p.username)).toEqual(['stay']);
    expect(result.current.activeUser).toBeNull();
    expect(window.localStorage.getItem(getUserDataStorageKey('gone'))).toBeNull();
    expect(window.localStorage.getItem(getUserDataStorageKey('stay'))).not.toBeNull();
  });
});

describe('multi-user data isolation (AuthProvider + FinanceProvider)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('starts every new account completely empty (no demo data)', () => {
    const { result } = renderHook(() => ({ auth: useAuth(), fin: useFinance() }), {
      wrapper: fullWrapper,
    });
    act(() => {
      result.current.auth.createProfile({ username: 'fresh', displayName: 'Fresh', currency: 'GBP' });
    });
    expect(result.current.fin.transactions).toHaveLength(0);
    expect(result.current.fin.budgets).toHaveLength(0);
    expect(result.current.fin.goals).toHaveLength(0);
    expect(result.current.fin.recurring).toHaveLength(0);
    expect(result.current.fin.accounts).toHaveLength(0);
    expect(result.current.fin.debts).toHaveLength(0);
    expect(result.current.fin.currency).toBe('GBP');
  });

  it('keeps each user’s data separate and restores it on switching back', () => {
    const { result } = renderHook(() => ({ auth: useAuth(), fin: useFinance() }), {
      wrapper: fullWrapper,
    });

    act(() => {
      result.current.auth.createProfile({ username: 'alice', displayName: 'Alice' });
    });
    act(() => {
      result.current.fin.addTransaction({
        type: 'income',
        amount: 1000,
        category: 'Salary',
        description: 'Alice Pay',
        date: '2026-05-01',
        paymentMethod: 'Checking',
      });
      result.current.fin.addDebt({ name: 'Alice Loan', balance: 500, apr: 5, minimumPayment: 50 });
    });
    expect(result.current.fin.transactions).toHaveLength(1);

    act(() => {
      result.current.auth.createProfile({ username: 'bob', displayName: 'Bob' });
    });
    // Bob must not see Alice's data
    expect(result.current.auth.activeUser?.username).toBe('bob');
    expect(result.current.fin.transactions).toHaveLength(0);
    expect(result.current.fin.debts).toHaveLength(0);

    act(() => {
      result.current.fin.addTransaction({
        type: 'expense',
        amount: 25,
        category: 'Dining',
        description: 'Bob Lunch',
        date: '2026-05-02',
        paymentMethod: 'Cash',
      });
    });
    expect(result.current.fin.transactions.map((t) => t.description)).toEqual(['Bob Lunch']);

    act(() => {
      result.current.auth.signIn('alice');
    });
    expect(result.current.fin.transactions.map((t) => t.description)).toEqual(['Alice Pay']);
    expect(result.current.fin.debts).toHaveLength(1);

    // Namespaced storage keys
    const alice = JSON.parse(window.localStorage.getItem(getUserDataStorageKey('alice')) ?? 'null');
    const bob = JSON.parse(window.localStorage.getItem(getUserDataStorageKey('bob')) ?? 'null');
    expect(alice.transactions).toHaveLength(1);
    expect(bob.transactions).toHaveLength(1);
    expect(alice.transactions[0].description).toBe('Alice Pay');
    expect(bob.transactions[0].description).toBe('Bob Lunch');
  });
});
