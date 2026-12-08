import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PLAID_SERVER_URL,
  PLAID_SERVER_URL_KEY,
  checkPlaidHealth,
  createPlaidLinkToken,
  disconnectPlaidItemApi,
  exchangePlaidPublicToken,
  fetchPlaidLiabilities,
  fetchPlaidRecurring,
  getPlaidServerUrl,
  mapPlaidAccountToInput,
  mapPlaidLiabilityToDebtInput,
  mapPlaidRecurringToInput,
  mapPlaidTransactionToInput,
  setPlaidServerUrl,
  syncPlaidTransactions,
} from '../src/services/plaidClient';

describe('plaidClient helpers & offline safety', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('persists configurable server URL with clean normalization', () => {
    expect(getPlaidServerUrl()).toBe(DEFAULT_PLAID_SERVER_URL);
    const saved = setPlaidServerUrl('http://127.0.0.1:9999///');
    expect(saved).toBe('http://127.0.0.1:9999');
    expect(window.localStorage.getItem(PLAID_SERVER_URL_KEY)).toBe('http://127.0.0.1:9999');
    expect(getPlaidServerUrl()).toBe('http://127.0.0.1:9999');
  });

  it('returns clean offline status when bank sync server is unreachable', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Failed to fetch'));
    const health = await checkPlaidHealth('http://localhost:8787');
    expect(health.ok).toBe(false);
    expect(health.configured).toBe(false);
    expect(health.offline).toBe(true);
    expect(health.items).toEqual([]);
  });

  it('parses health, link token, token exchange, sync, liabilities, recurring & disconnect APIs', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, configured: true, env: 'sandbox', linkedItemCount: 1, items: [] }), { status: 200 })
    );
    const h = await checkPlaidHealth();
    expect(h).toMatchObject({ ok: true, configured: true, env: 'sandbox' });

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ link_token: 'link-sandbox-abc' }), { status: 200 })
    );
    expect(await createPlaidLinkToken('alex')).toEqual({ link_token: 'link-sandbox-abc' });

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ itemId: 'item-1', institutionName: 'Ally Bank', accounts: [] }), { status: 200 })
    );
    expect(
      await exchangePlaidPublicToken('pub-123', { institution: { name: 'Ally Bank', institution_id: 'ins_1' } }, 'alex')
    ).toMatchObject({ itemId: 'item-1', institutionName: 'Ally Bank' });

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ accounts: [], transactions: [], syncedAt: '2026-12-07T00:00:00Z' }), { status: 200 })
    );
    expect(await syncPlaidTransactions('alex')).toMatchObject({ syncedAt: '2026-12-07T00:00:00Z' });

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, liabilities: [] }), { status: 200 })
    );
    expect(await fetchPlaidLiabilities('alex')).toEqual({ ok: true, liabilities: [] });

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, recurring: [] }), { status: 200 })
    );
    expect(await fetchPlaidRecurring('alex')).toEqual({ ok: true, recurring: [] });

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), { status: 200 })
    );
    expect(await disconnectPlaidItemApi('item-1')).toEqual({ ok: true });
  });

  it('throws server JSON error on non-OK HTTP 503 responses', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'Plaid keys missing', configured: false }), { status: 503 })
    );
    await expect(createPlaidLinkToken('alex')).rejects.toThrow('Plaid keys missing');
  });

  it('maps Plaid account, transaction, liability & recurring DTOs cleanly', () => {
    const acc = mapPlaidAccountToInput({
      plaidAccountId: 'pa-1',
      itemId: 'item-1',
      institutionName: 'Summit Bank',
      name: 'Everyday Checking',
      mask: '1234',
      type: 'depository',
      subtype: 'checking',
      currentBalance: 3250,
      availableBalance: 3200,
    });
    expect(acc).toMatchObject({
      name: 'Everyday Checking',
      type: 'checking',
      balance: 3250,
      availableBalance: 3200,
      source: 'plaid',
      plaidAccountId: 'pa-1',
      plaidItemId: 'item-1',
    });

    const credit = mapPlaidAccountToInput({
      plaidAccountId: 'pa-2',
      itemId: 'item-1',
      name: 'Cashback Card',
      type: 'credit',
      subtype: 'credit card',
      currentBalance: 450,
      limit: 5000,
    });
    expect(credit).toMatchObject({ type: 'credit', balance: 450, creditLimit: 5000 });

    const tx = mapPlaidTransactionToInput({
      plaidTransactionId: 'ptx-1',
      accountId: 'acc-1',
      merchantName: 'Corner Market',
      description: 'CORNER MKT #4',
      amount: -42.5,
      type: 'expense',
      category: 'Groceries',
      date: '2026-12-05',
      paymentChannel: 'in store',
    });
    expect(tx).toMatchObject({
      amount: 42.5,
      type: 'expense',
      category: 'Groceries',
      source: 'plaid',
      plaidTransactionId: 'ptx-1',
    });

    const debt = mapPlaidLiabilityToDebtInput({
      name: 'Visa Card',
      lender: 'Summit Bank',
      balance: 900,
      apr: 19.99,
      minimumPayment: 35,
      dueDay: 15,
    });
    expect(debt).toMatchObject({ name: 'Visa Card', balance: 900, apr: 19.99, minimumPayment: 35, dueDay: 15 });

    const rec = mapPlaidRecurringToInput({
      name: 'Fiber Internet',
      type: 'expense',
      amount: 70,
      category: 'Utilities',
      frequency: 'monthly',
      nextDueDate: '2026-12-15',
    });
    expect(rec).toMatchObject({ name: 'Fiber Internet', amount: 70, frequency: 'monthly', isActive: true });
  });
});
