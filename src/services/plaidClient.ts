import type {
  AccountType,
  NewAccountInput,
  NewDebtInput,
  NewRecurringInput,
  NewTransactionInput,
} from '../types/finance';

export const PLAID_SERVER_URL_KEY = 'verdeledger-plaid-server-url';
export const DEFAULT_PLAID_SERVER_URL = 'http://localhost:8787';

export function getPlaidServerUrl(): string {
  if (typeof window === 'undefined' || !window.localStorage) {
    return DEFAULT_PLAID_SERVER_URL;
  }
  try {
    const stored = window.localStorage.getItem(PLAID_SERVER_URL_KEY);
    return stored && stored.trim() ? stored.trim() : DEFAULT_PLAID_SERVER_URL;
  } catch {
    return DEFAULT_PLAID_SERVER_URL;
  }
}

export function setPlaidServerUrl(url: string): string {
  const normalized = url.trim().replace(/\/+$/, '') || DEFAULT_PLAID_SERVER_URL;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(PLAID_SERVER_URL_KEY, normalized);
    } catch {
      // Ignore storage errors
    }
  }
  return normalized;
}

export interface PlaidLinkedItemSummary {
  itemId: string;
  institutionName?: string;
  institutionId?: string;
  username?: string;
  linkedAt?: string;
}

export interface PlaidHealthResponse {
  ok: boolean;
  configured: boolean;
  env?: string;
  linkedItemCount?: number;
  items?: PlaidLinkedItemSummary[];
  offline?: boolean;
  error?: string;
}

export interface PlaidAccountDTO {
  plaidAccountId: string;
  itemId: string;
  institutionName?: string;
  name: string;
  officialName?: string;
  mask?: string;
  type: string;
  subtype?: string;
  currentBalance: number;
  availableBalance?: number | null;
  limit?: number | null;
  isoCurrencyCode?: string;
  lastSyncedAt?: string;
}

export interface PlaidTransactionDTO {
  plaidTransactionId: string;
  accountId: string;
  merchantName?: string;
  description: string;
  amount: number;
  type: 'income' | 'expense';
  category: string;
  date: string;
  pending?: boolean;
  paymentChannel?: string;
  location?: string;
  notes?: string;
}

export interface PlaidLiabilitiesResponse {
  ok?: boolean;
  liabilities?: Array<{
    name: string;
    lender?: string;
    balance: number;
    apr: number;
    minimumPayment: number;
    dueDay?: number;
  }>;
  error?: string;
  configured?: boolean;
}

export interface PlaidRecurringResponse {
  ok?: boolean;
  recurring?: Array<{
    name: string;
    type: 'income' | 'expense';
    amount: number;
    category: string;
    frequency: 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';
    nextDueDate: string;
    paymentMethod?: string;
  }>;
  error?: string;
  configured?: boolean;
}

export interface PlaidIdentityResponse {
  ok?: boolean;
  identities?: Array<{
    institutionName?: string;
    names: string[];
    emails: string[];
    addresses: string[];
  }>;
  error?: string;
  configured?: boolean;
}

async function requestJson<T>(
  path: string,
  options?: RequestInit,
  baseUrl?: string
): Promise<{ ok: true; data: T } | { ok: false; offline: boolean; error: string; status?: number }> {
  const root = (baseUrl ?? getPlaidServerUrl()).replace(/\/+$/, '');
  try {
    const res = await fetch(`${root}${path}`, {
      headers: {
        'Content-Type': 'application/json',
        ...(options?.headers ?? {}),
      },
      ...options,
    });

    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const msg =
        typeof json.error === 'string'
          ? json.error
          : `Server responded with status ${res.status}`;
      return { ok: false, offline: false, error: msg, status: res.status };
    }
    return { ok: true, data: json as T };
  } catch (err) {
    return {
      ok: false,
      offline: true,
      error:
        err instanceof Error
          ? err.message
          : 'Could not reach the local bank sync server.',
    };
  }
}

export async function checkPlaidHealth(
  baseUrl?: string
): Promise<PlaidHealthResponse> {
  const res = await requestJson<PlaidHealthResponse>('/api/plaid/health', undefined, baseUrl);
  if (!res.ok) {
    return {
      ok: false,
      configured: false,
      offline: res.offline,
      error: res.error,
      items: [],
      linkedItemCount: 0,
    };
  }
  return res.data;
}

export async function createPlaidLinkToken(
  username?: string,
  baseUrl?: string
): Promise<{ link_token: string }> {
  const res = await requestJson<{ link_token: string }>(
    '/api/plaid/create-link-token',
    {
      method: 'POST',
      body: JSON.stringify({ username: username || 'default' }),
    },
    baseUrl
  );
  if (!res.ok) {
    throw new Error(res.error);
  }
  return res.data;
}

export async function exchangePlaidPublicToken(
  publicToken: string,
  metadata?: { institution?: { name?: string; institution_id?: string } },
  username?: string,
  baseUrl?: string
): Promise<{
  itemId: string;
  institutionName?: string;
  accounts: PlaidAccountDTO[];
}> {
  const res = await requestJson<{
    itemId: string;
    institutionName?: string;
    accounts: PlaidAccountDTO[];
  }>(
    '/api/plaid/exchange-public-token',
    {
      method: 'POST',
      body: JSON.stringify({
        public_token: publicToken,
        institutionName: metadata?.institution?.name,
        institutionId: metadata?.institution?.institution_id,
        username: username || 'default',
      }),
    },
    baseUrl
  );
  if (!res.ok) {
    throw new Error(res.error);
  }
  return res.data;
}

export async function fetchPlaidAccounts(
  username?: string,
  baseUrl?: string
): Promise<{ accounts: PlaidAccountDTO[] }> {
  const query = username ? `?username=${encodeURIComponent(username)}` : '';
  const res = await requestJson<{ accounts: PlaidAccountDTO[] }>(
    `/api/plaid/accounts${query}`,
    undefined,
    baseUrl
  );
  if (!res.ok) {
    throw new Error(res.error);
  }
  return res.data;
}

export async function syncPlaidTransactions(
  username?: string,
  baseUrl?: string
): Promise<{
  accounts: PlaidAccountDTO[];
  transactions: PlaidTransactionDTO[];
  syncedAt?: string;
}> {
  const res = await requestJson<{
    accounts: PlaidAccountDTO[];
    transactions: PlaidTransactionDTO[];
    syncedAt?: string;
  }>(
    '/api/plaid/sync-transactions',
    {
      method: 'POST',
      body: JSON.stringify({ username: username || 'default' }),
    },
    baseUrl
  );
  if (!res.ok) {
    throw new Error(res.error);
  }
  return res.data;
}

export async function fetchPlaidLiabilities(
  username?: string,
  baseUrl?: string
): Promise<PlaidLiabilitiesResponse> {
  const res = await requestJson<PlaidLiabilitiesResponse>(
    '/api/plaid/liabilities',
    {
      method: 'POST',
      body: JSON.stringify({ username: username || 'default' }),
    },
    baseUrl
  );
  if (!res.ok) {
    throw new Error(res.error);
  }
  return res.data;
}

export async function fetchPlaidRecurring(
  username?: string,
  baseUrl?: string
): Promise<PlaidRecurringResponse> {
  const res = await requestJson<PlaidRecurringResponse>(
    '/api/plaid/recurring',
    {
      method: 'POST',
      body: JSON.stringify({ username: username || 'default' }),
    },
    baseUrl
  );
  if (!res.ok) {
    throw new Error(res.error);
  }
  return res.data;
}

export async function fetchPlaidIdentity(
  username?: string,
  baseUrl?: string
): Promise<PlaidIdentityResponse> {
  const res = await requestJson<PlaidIdentityResponse>(
    '/api/plaid/identity',
    {
      method: 'POST',
      body: JSON.stringify({ username: username || 'default' }),
    },
    baseUrl
  );
  if (!res.ok) {
    throw new Error(res.error);
  }
  return res.data;
}

export async function disconnectPlaidItemApi(
  itemId: string,
  baseUrl?: string
): Promise<{ ok: boolean }> {
  const res = await requestJson<{ ok: boolean }>(
    `/api/plaid/items/${encodeURIComponent(itemId)}`,
    { method: 'DELETE' },
    baseUrl
  );
  if (!res.ok) {
    throw new Error(res.error);
  }
  return res.data;
}

export function mapPlaidAccountToInput(
  dto: PlaidAccountDTO,
  defaultCurrency = 'USD'
): NewAccountInput {
  const rawType = (dto.type || '').toLowerCase();
  const subtype = (dto.subtype || '').toLowerCase();
  let mappedType: AccountType = 'checking';

  if (rawType === 'credit' || subtype.includes('credit')) {
    mappedType = 'credit';
  } else if (rawType === 'loan' || subtype.includes('loan') || subtype.includes('mortgage')) {
    mappedType = 'loan';
  } else if (rawType === 'investment' || rawType === 'brokerage') {
    mappedType = 'investment';
  } else if (subtype.includes('savings') || subtype.includes('cd') || subtype.includes('money market')) {
    mappedType = 'savings';
  }

  return {
    name: dto.name,
    officialName: dto.officialName,
    institutionName: dto.institutionName,
    mask: dto.mask,
    type: mappedType,
    subtype: dto.subtype,
    balance: Number(dto.currentBalance) || 0,
    availableBalance:
      dto.availableBalance !== null && dto.availableBalance !== undefined
        ? Number(dto.availableBalance)
        : undefined,
    creditLimit:
      dto.limit !== null && dto.limit !== undefined
        ? Number(dto.limit)
        : undefined,
    currency: dto.isoCurrencyCode || defaultCurrency,
    source: 'plaid',
    plaidAccountId: dto.plaidAccountId,
    plaidItemId: dto.itemId,
    lastSyncedAt: dto.lastSyncedAt ?? new Date().toISOString(),
  };
}

export function mapPlaidTransactionToInput(
  dto: PlaidTransactionDTO
): NewTransactionInput {
  return {
    type: dto.type,
    amount: Math.abs(Number(dto.amount) || 0),
    category: dto.category || 'Other',
    description: dto.description || dto.merchantName || 'Bank Transaction',
    merchantName: dto.merchantName,
    date: dto.date,
    paymentMethod: dto.paymentChannel === 'online' ? 'Digital Wallet' : 'Bank Transfer',
    paymentChannel: dto.paymentChannel,
    location: dto.location,
    notes: dto.notes,
    pending: dto.pending,
    accountId: dto.accountId,
    plaidTransactionId: dto.plaidTransactionId,
    source: 'plaid',
  };
}

export function mapPlaidLiabilityToDebtInput(item: {
  name: string;
  lender?: string;
  balance: number;
  apr: number;
  minimumPayment: number;
  dueDay?: number;
}): NewDebtInput {
  return {
    name: item.name,
    lender: item.lender,
    balance: Math.max(0, Number(item.balance) || 0),
    apr: Math.max(0, Number(item.apr) || 0),
    minimumPayment: Math.max(0, Number(item.minimumPayment) || 0),
    dueDay: item.dueDay,
  };
}

export function mapPlaidRecurringToInput(item: {
  name: string;
  type: 'income' | 'expense';
  amount: number;
  category: string;
  frequency: 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';
  nextDueDate: string;
  paymentMethod?: string;
}): NewRecurringInput {
  return {
    name: item.name,
    type: item.type,
    amount: Math.abs(Number(item.amount) || 0),
    category: item.category || 'Other',
    frequency: item.frequency,
    nextDueDate: item.nextDueDate,
    paymentMethod: item.paymentMethod || 'Bank Transfer',
    isActive: true,
  };
}

interface PlaidWindow extends Window {
  Plaid?: {
    create: (config: {
      token: string;
      onSuccess: (
        publicToken: string,
        metadata: { institution?: { name?: string; institution_id?: string } }
      ) => void;
      onExit?: (err: unknown) => void;
    }) => { open: () => void };
  };
}

let plaidScriptPromise: Promise<void> | null = null;

export function loadPlaidLinkScript(): Promise<void> {
  const win = window as PlaidWindow;
  if (win.Plaid) return Promise.resolve();
  if (plaidScriptPromise) return plaidScriptPromise;

  plaidScriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      plaidScriptPromise = null;
      reject(new Error('Could not load Plaid Link script.'));
    };
    document.head.appendChild(script);
  });
  return plaidScriptPromise;
}

export async function openPlaidLink(config: {
  token: string;
  onSuccess: (
    publicToken: string,
    metadata: { institution?: { name?: string; institution_id?: string } }
  ) => void;
  onExit?: (err: unknown) => void;
}): Promise<void> {
  await loadPlaidLinkScript();
  const win = window as PlaidWindow;
  if (!win.Plaid) {
    throw new Error('Plaid Link is unavailable.');
  }
  const handler = win.Plaid.create(config);
  handler.open();
}
