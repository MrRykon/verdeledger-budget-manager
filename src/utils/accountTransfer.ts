import type { FinanceState, UserProfile } from '../types/finance';

export const MAX_QR_URL_LENGTH = 2200;
const LIVE_APP_FALLBACK_URL =
  'https://mrrykon.github.io/verdeledger-budget-manager/';

export interface AccountTransferBundle {
  version: 1;
  exportedAt: string;
  profile: UserProfile;
  data: FinanceState;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  const base64 = btoa(binary);
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str: string): Uint8Array {
  let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4 !== 0) {
    base64 += '=';
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function gzipBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('gzip');
  const bufPromise = new Response(cs.readable).arrayBuffer();
  const writer = cs.writable.getWriter();
  await writer.write(new Uint8Array(bytes));
  await writer.close();
  return new Uint8Array(await bufPromise);
}

async function gunzipBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('gzip');
  const bufPromise = new Response(ds.readable).arrayBuffer();
  const writer = ds.writable.getWriter();
  await writer.write(new Uint8Array(bytes));
  await writer.close();
  return new Uint8Array(await bufPromise);
}

function isValidProfileShape(value: unknown): value is UserProfile {
  if (!value || typeof value !== 'object') return false;
  const p = value as Record<string, unknown>;
  return (
    typeof p.username === 'string' &&
    p.username.trim().length >= 2 &&
    typeof p.displayName === 'string' &&
    p.displayName.trim().length > 0
  );
}

function normalizeTransferData(
  value: unknown,
  fallbackCurrency = 'USD'
): FinanceState | null {
  if (!value || typeof value !== 'object') return null;
  const c = value as Record<string, unknown>;
  if (!Array.isArray(c.transactions) || !Array.isArray(c.budgets)) {
    return null;
  }
  return {
    transactions: c.transactions as FinanceState['transactions'],
    budgets: c.budgets as FinanceState['budgets'],
    goals: Array.isArray(c.goals) ? (c.goals as FinanceState['goals']) : [],
    recurring: Array.isArray(c.recurring)
      ? (c.recurring as FinanceState['recurring'])
      : [],
    accounts: Array.isArray(c.accounts)
      ? (c.accounts as FinanceState['accounts'])
      : [],
    debts: Array.isArray(c.debts) ? (c.debts as FinanceState['debts']) : [],
    rules: Array.isArray(c.rules) ? (c.rules as FinanceState['rules']) : [],
    customExpenseCategories: Array.isArray(c.customExpenseCategories)
      ? (c.customExpenseCategories as string[])
      : [],
    customIncomeCategories: Array.isArray(c.customIncomeCategories)
      ? (c.customIncomeCategories as string[])
      : [],
    worksheets:
      c.worksheets &&
      typeof c.worksheets === 'object' &&
      !Array.isArray(c.worksheets)
        ? (c.worksheets as FinanceState['worksheets'])
        : {},
    lastPlaidSyncAt:
      typeof c.lastPlaidSyncAt === 'string' ? c.lastPlaidSyncAt : undefined,
    currency:
      typeof c.currency === 'string' && c.currency.trim()
        ? c.currency
        : fallbackCurrency,
  };
}

export async function encodeAccountTransferCode(
  profile: UserProfile,
  data: FinanceState
): Promise<string> {
  const bundle: AccountTransferBundle = {
    version: 1,
    exportedAt: new Date().toISOString(),
    profile,
    data,
  };
  const json = JSON.stringify(bundle);
  const utf8 = new TextEncoder().encode(json);

  if (typeof CompressionStream !== 'undefined') {
    try {
      const compressed = await gzipBytes(utf8);
      return `VL1Z:${bytesToBase64Url(compressed)}`;
    } catch {
      // Fall back to uncompressed VL1:
    }
  }
  return `VL1:${bytesToBase64Url(utf8)}`;
}

export function extractTransferCodeFromHash(hash: string): string | null {
  if (!hash) return null;
  const cleaned = hash.startsWith('#') ? hash.slice(1) : hash;
  const idx = cleaned.indexOf('transfer=');
  if (idx === -1) return null;
  const after = cleaned.slice(idx + 'transfer='.length);
  const ampIdx = after.indexOf('&');
  const rawVal = ampIdx === -1 ? after : after.slice(0, ampIdx);
  if (!rawVal.trim()) return null;
  try {
    const decoded = decodeURIComponent(rawVal).trim();
    return decoded || null;
  } catch {
    return rawVal.trim() || null;
  }
}

export function buildPhoneTransferUrl(code: string): string {
  let baseUrl = LIVE_APP_FALLBACK_URL;
  if (typeof window !== 'undefined' && window.location) {
    const { protocol, hostname, origin, pathname } = window.location;
    if (
      protocol !== 'file:' &&
      hostname !== 'localhost' &&
      hostname !== '127.0.0.1' &&
      origin &&
      origin !== 'null'
    ) {
      baseUrl = `${origin}${pathname}`;
    }
  }
  return `${baseUrl}#transfer=${encodeURIComponent(code)}`;
}

export async function decodeAccountTransferCode(
  rawInput: string
): Promise<
  | { ok: true; bundle: AccountTransferBundle }
  | { ok: false; error: string }
> {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      ok: false,
      error:
        'Please paste a Sync Code, Phone Login Link, or choose an Account File.',
    };
  }

  let payload = trimmed;
  const hashIdx = trimmed.indexOf('#');
  if (hashIdx !== -1 && trimmed.slice(hashIdx).includes('transfer=')) {
    const extracted = extractTransferCodeFromHash(trimmed.slice(hashIdx));
    if (extracted) payload = extracted;
  } else if (trimmed.startsWith('transfer=')) {
    const extracted = extractTransferCodeFromHash(trimmed);
    if (extracted) payload = extracted;
  }

  try {
    let jsonText = '';
    if (payload.startsWith('VL1Z:')) {
      if (typeof DecompressionStream === 'undefined') {
        return {
          ok: false,
          error:
            'This browser cannot read compressed sync codes. Please use an Account File (.json) instead.',
        };
      }
      const compressedBytes = base64UrlToBytes(payload.slice(5).trim());
      const decompressed = await gunzipBytes(compressedBytes);
      jsonText = new TextDecoder().decode(decompressed);
    } else if (payload.startsWith('VL1:')) {
      const utf8Bytes = base64UrlToBytes(payload.slice(4).trim());
      jsonText = new TextDecoder().decode(utf8Bytes);
    } else {
      jsonText = payload;
    }

    const parsed: unknown = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object') {
      return {
        ok: false,
        error: 'That code or file does not look like a VerdeLedger account.',
      };
    }

    const obj = parsed as Record<string, unknown>;
    if (!isValidProfileShape(obj.profile)) {
      return {
        ok: false,
        error: 'Account profile information is missing or invalid.',
      };
    }

    const normalizedData = normalizeTransferData(
      obj.data,
      obj.profile.currency || 'USD'
    );
    if (!normalizedData) {
      return {
        ok: false,
        error: 'Account financial data is missing or invalid.',
      };
    }

    return {
      ok: true,
      bundle: {
        version: 1,
        exportedAt:
          typeof obj.exportedAt === 'string'
            ? obj.exportedAt
            : new Date().toISOString(),
        profile: obj.profile,
        data: normalizedData,
      },
    };
  } catch {
    return {
      ok: false,
      error:
        'Could not read that Sync Code or Account File. Please copy the full code or link and try again.',
    };
  }
}
