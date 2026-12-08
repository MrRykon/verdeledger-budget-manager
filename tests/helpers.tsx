import '@testing-library/jest-dom/vitest';
import React from 'react';
import { render } from '@testing-library/react';
import { AuthProvider, ACCOUNTS_STORAGE_KEY, ACTIVE_USER_STORAGE_KEY } from '../src/store/AuthContext';
import { FinanceProvider, createEmptyState, getUserDataStorageKey } from '../src/store/FinanceContext';
import type { FinanceState, UserProfile } from '../src/types/finance';
import { getMonthKey } from '../src/utils/format';

export const TEST_USER = 'tester';

export function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    username: TEST_USER,
    displayName: 'Test User',
    currency: 'USD',
    payFrequency: 'biweekly',
    targetSavingsRate: 20,
    emergencyFundMonths: 6,
    householdSize: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

/** A date inside the current month (so views that default to "this month" see it). */
export function thisMonthDate(day = 1): string {
  return `${getMonthKey()}-${String(day).padStart(2, '0')}`;
}

export function makeState(partial: Partial<FinanceState> = {}): FinanceState {
  return { ...createEmptyState('USD'), ...partial };
}

export function seedStorage(options: { state?: Partial<FinanceState>; profile?: Partial<UserProfile>; signedIn?: boolean } = {}) {
  const profile = makeProfile(options.profile);
  window.localStorage.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify([profile]));
  if (options.signedIn !== false) {
    window.localStorage.setItem(ACTIVE_USER_STORAGE_KEY, profile.username);
  }
  if (options.state) {
    window.localStorage.setItem(
      getUserDataStorageKey(profile.username),
      JSON.stringify(makeState(options.state))
    );
  }
  return profile;
}

/** Render a feature view inside Auth + Finance providers with optional pre-seeded data. */
export function renderWithProviders(
  ui: React.ReactElement,
  options: { state?: Partial<FinanceState>; profile?: Partial<UserProfile> } = {}
) {
  seedStorage({ state: options.state, profile: options.profile });
  return render(
    <AuthProvider>
      <FinanceProvider username={TEST_USER}>{ui}</FinanceProvider>
    </AuthProvider>
  );
}

export function readSavedState(username = TEST_USER): FinanceState | null {
  const raw = window.localStorage.getItem(getUserDataStorageKey(username));
  return raw ? (JSON.parse(raw) as FinanceState) : null;
}
