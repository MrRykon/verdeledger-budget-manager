import { describe, expect, it } from 'vitest';
import type { FinanceState, UserProfile } from '../src/types/finance';
import {
  MAX_QR_URL_LENGTH,
  buildPhoneTransferUrl,
  decodeAccountTransferCode,
  encodeAccountTransferCode,
  extractTransferCodeFromHash,
} from '../src/utils/accountTransfer';

const sampleProfile: UserProfile = {
  username: 'alex_morgan',
  displayName: 'Alex Morgan',
  currency: 'USD',
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

const sampleData: FinanceState = {
  transactions: [
    {
      id: 'tx-1',
      type: 'income',
      amount: 4200,
      category: 'Salary',
      description: 'Monthly Paycheck',
      date: '2026-12-07',
      paymentMethod: 'Bank Transfer',
      createdAt: '2026-12-07T00:00:00Z',
    },
  ],
  budgets: [{ id: 'b1', category: 'Groceries', limit: 500 }],
  goals: [],
  recurring: [],
  accounts: [],
  debts: [],
  rules: [],
  customExpenseCategories: ['Pet Care'],
  customIncomeCategories: [],
  worksheets: {
    '2026-12': {
      monthKey: '2026-12',
      incomeSources: [{ id: 'inc-1', name: 'Job', amount: 4200 }],
      taxesCurrent: 300,
      taxesFuture: 300,
      expenses: [{ id: 'e1', name: 'Rent', current: 1450, future: 1450 }],
      debts: [],
      earningsGrids: [],
      updatedAt: '2026-12-07T00:00:00Z',
    },
  },
  currency: 'USD',
};

describe('accountTransfer utility (PC -> Phone transfer)', () => {
  it('exports MAX_QR_URL_LENGTH = 2200', () => {
    expect(MAX_QR_URL_LENGTH).toBe(2200);
  });

  it('encodes and decodes a Sync Code (VL1Z: or VL1:) preserving profile, Budget Sheet & Money Log', async () => {
    const code = await encodeAccountTransferCode(sampleProfile, sampleData);
    expect(code.startsWith('VL1Z:') || code.startsWith('VL1:')).toBe(true);

    const decoded = await decodeAccountTransferCode(code);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.bundle.profile).toMatchObject({
      username: 'alex_morgan',
      displayName: 'Alex Morgan',
    });
    expect(decoded.bundle.data.transactions).toHaveLength(1);
    expect(decoded.bundle.data.budgets).toHaveLength(1);
    expect(decoded.bundle.data.worksheets?.['2026-12'].expenses[0].current).toBe(1450);
  });

  it('builds a #transfer= URL and extracts/decodes directly from the full Phone Login Link or hash', async () => {
    const code = await encodeAccountTransferCode(sampleProfile, sampleData);
    const url = buildPhoneTransferUrl(code);
    expect(url).toContain('#transfer=');
    // In jsdom localhost, falls back to the published GitHub Pages URL
    expect(url.startsWith('https://mrrykon.github.io/verdeledger-budget-manager/#transfer=')).toBe(true);

    const hashPart = url.slice(url.indexOf('#'));
    const extracted = extractTransferCodeFromHash(hashPart);
    expect(extracted).toBe(code);

    const decodedFromUrl = await decodeAccountTransferCode(url);
    expect(decodedFromUrl.ok).toBe(true);
    if (decodedFromUrl.ok) {
      expect(decodedFromUrl.bundle.profile.username).toBe('alex_morgan');
    }
  });

  it('decodes raw JSON Account File bundles and rejects invalid payloads', async () => {
    const jsonBundle = JSON.stringify({
      version: 1,
      exportedAt: '2026-12-07T00:00:00Z',
      profile: sampleProfile,
      data: sampleData,
    });
    const okRes = await decodeAccountTransferCode(jsonBundle);
    expect(okRes.ok).toBe(true);

    expect((await decodeAccountTransferCode('')).ok).toBe(false);
    expect((await decodeAccountTransferCode('VL1:not-valid-base64!!!')).ok).toBe(false);
    expect((await decodeAccountTransferCode(JSON.stringify({ hello: 'world' }))).ok).toBe(false);
  });
});
