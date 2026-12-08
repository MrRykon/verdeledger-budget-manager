import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import cors from 'cors';
import { Configuration, PlaidApi, PlaidEnvironments, Products, CountryCode } from 'plaid';
import {
  getItemById,
  getItemsForUser,
  getPublicItems,
  removeItem,
  updateItemCursor,
  upsertItem,
} from './plaidStore.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '.env') });

const PORT = Number(process.env.PORT || 8787);
const PLAID_CLIENT_ID = (process.env.PLAID_CLIENT_ID || '').trim();
const PLAID_SECRET = (process.env.PLAID_SECRET || '').trim();
const PLAID_ENV = (process.env.PLAID_ENV || 'sandbox').trim().toLowerCase();
const COUNTRY_CODES = (process.env.PLAID_COUNTRY_CODES || 'US')
  .split(',')
  .map((c) => c.trim().toUpperCase())
  .filter(Boolean);
const PRODUCTS = (process.env.PLAID_PRODUCTS || 'transactions')
  .split(',')
  .map((p) => p.trim().toLowerCase())
  .filter(Boolean);

const isConfigured = Boolean(PLAID_CLIENT_ID && PLAID_SECRET);

function resolvePlaidEnv(envName) {
  if (envName === 'production') return PlaidEnvironments.production;
  if (envName === 'development') return PlaidEnvironments.development || PlaidEnvironments.sandbox;
  return PlaidEnvironments.sandbox;
}

const plaidClient = isConfigured
  ? new PlaidApi(
      new Configuration({
        basePath: resolvePlaidEnv(PLAID_ENV),
        baseOptions: {
          headers: {
            'PLAID-CLIENT-ID': PLAID_CLIENT_ID,
            'PLAID-SECRET': PLAID_SECRET,
          },
        },
      })
    )
  : null;

const app = express();
app.use(cors());
app.use(express.json());

function requireConfigured(res) {
  if (!isConfigured || !plaidClient) {
    res.status(503).json({
      error: 'Plaid credentials are not configured in server/.env.',
      configured: false,
    });
    return false;
  }
  return true;
}

function mapAccountType(plaidType, subtype) {
  const t = String(plaidType || '').toLowerCase();
  const s = String(subtype || '').toLowerCase();
  if (t === 'credit') return 'credit';
  if (t === 'loan') return 'loan';
  if (t === 'investment' || t === 'brokerage') return 'investment';
  if (s === 'savings' || s === 'money market' || s === 'cd') return 'savings';
  return 'checking';
}

function mapPlaidAccount(acc, item) {
  const syncedAt = new Date().toISOString();
  return {
    plaidAccountId: acc.account_id,
    itemId: item.itemId,
    institutionName: item.institutionName || 'Linked Bank',
    name: acc.name || acc.official_name || 'Bank Account',
    officialName: acc.official_name || undefined,
    mask: acc.mask || undefined,
    type: mapAccountType(acc.type, acc.subtype),
    subtype: acc.subtype || undefined,
    currentBalance: Number(acc.balances?.current ?? 0),
    availableBalance:
      acc.balances?.available !== null && acc.balances?.available !== undefined
        ? Number(acc.balances.available)
        : undefined,
    limit:
      acc.balances?.limit !== null && acc.balances?.limit !== undefined
        ? Number(acc.balances.limit)
        : undefined,
    isoCurrencyCode: acc.balances?.iso_currency_code || 'USD',
    lastSyncedAt: syncedAt,
  };
}

function mapPlaidCategory(pfcPrimary, legacyCategories) {
  const primary = String(pfcPrimary || '').toUpperCase();
  const mapping = {
    INCOME: 'Salary',
    TRANSFER_IN: 'Other',
    TRANSFER_OUT: 'Other',
    LOAN_PAYMENTS: 'Housing',
    BANK_FEES: 'Other',
    ENTERTAINMENT: 'Entertainment',
    FOOD_AND_DRINK: 'Dining',
    GENERAL_MERCHANDISE: 'Shopping',
    HOME_IMPROVEMENT: 'Housing',
    MEDICAL: 'Healthcare',
    PERSONAL_CARE: 'Other',
    GENERAL_SERVICES: 'Utilities',
    GOVERNMENT_AND_NON_PROFIT: 'Other',
    TRANSPORTATION: 'Transportation',
    TRAVEL: 'Travel',
    RENT_AND_UTILITIES: 'Utilities',
  };
  if (mapping[primary]) return mapping[primary];
  if (Array.isArray(legacyCategories) && legacyCategories[0]) {
    return legacyCategories[0];
  }
  return 'Other';
}

function mapPlaidTransaction(tx) {
  const rawAmount = Number(tx.amount ?? 0);
  const isIncome = rawAmount < 0;
  const pfcDetailed = tx.personal_finance_category?.detailed;
  const counterparties = Array.isArray(tx.counterparties)
    ? tx.counterparties.map((c) => c.name).filter(Boolean).join(', ')
    : '';
  const locationParts = [tx.location?.city, tx.location?.region].filter(Boolean);
  const noteParts = [
    pfcDetailed ? `Plaid: ${pfcDetailed}` : '',
    counterparties ? `Counterparty: ${counterparties}` : '',
    tx.website ? `Web: ${tx.website}` : '',
  ].filter(Boolean);

  return {
    plaidTransactionId: tx.transaction_id,
    accountId: tx.account_id,
    merchantName: tx.merchant_name || undefined,
    description: tx.name || tx.merchant_name || 'Bank Transaction',
    amount: Math.abs(rawAmount),
    type: isIncome ? 'income' : 'expense',
    category: mapPlaidCategory(tx.personal_finance_category?.primary, tx.category),
    date: tx.date || tx.authorized_date || new Date().toISOString().slice(0, 10),
    pending: Boolean(tx.pending),
    paymentChannel: tx.payment_channel || undefined,
    location: locationParts.length > 0 ? locationParts.join(', ') : undefined,
    notes: noteParts.length > 0 ? noteParts.join(' | ') : undefined,
    source: 'plaid',
  };
}

app.get('/api/plaid/health', (req, res) => {
  const username = typeof req.query.username === 'string' ? req.query.username : undefined;
  const items = getPublicItems(username);
  res.json({
    ok: true,
    configured: isConfigured,
    env: PLAID_ENV,
    linkedItemCount: items.length,
    items,
  });
});

app.post('/api/plaid/create-link-token', async (req, res) => {
  if (!requireConfigured(res)) return;
  try {
    const username = String(req.body?.username || 'default');
    const response = await plaidClient.linkTokenCreate({
      user: { client_user_id: username },
      client_name: 'VerdeLedger',
      products: PRODUCTS.map((p) => Products[p] || p),
      country_codes: COUNTRY_CODES.map((c) => CountryCode[c] || c),
      language: 'en',
    });
    res.json({ link_token: response.data.link_token });
  } catch (err) {
    res.status(500).json({
      error: err?.response?.data?.error_message || err?.message || 'Failed to create link token.',
    });
  }
});

app.post('/api/plaid/exchange-public-token', async (req, res) => {
  if (!requireConfigured(res)) return;
  try {
    const { public_token, institutionName, institutionId, username } = req.body || {};
    if (!public_token) {
      res.status(400).json({ error: 'public_token is required.' });
      return;
    }

    const exchangeRes = await plaidClient.itemPublicTokenExchange({ public_token });
    const { access_token, item_id } = exchangeRes.data;

    const record = {
      itemId: item_id,
      accessToken: access_token,
      institutionName: institutionName || 'Linked Bank',
      institutionId: institutionId || '',
      cursor: null,
      username: username || 'default',
      linkedAt: new Date().toISOString(),
    };
    upsertItem(record);

    const accountsRes = await plaidClient.accountsGet({ access_token });
    const accounts = (accountsRes.data.accounts || []).map((acc) =>
      mapPlaidAccount(acc, record)
    );

    res.json({
      itemId: item_id,
      institutionName: record.institutionName,
      accounts,
    });
  } catch (err) {
    res.status(500).json({
      error: err?.response?.data?.error_message || err?.message || 'Failed to exchange public token.',
    });
  }
});

app.get('/api/plaid/accounts', async (req, res) => {
  if (!requireConfigured(res)) return;
  try {
    const username = typeof req.query.username === 'string' ? req.query.username : undefined;
    const items = getItemsForUser(username);
    const accounts = [];

    for (const item of items) {
      const accountsRes = await plaidClient.accountsGet({ access_token: item.accessToken });
      for (const acc of accountsRes.data.accounts || []) {
        accounts.push(mapPlaidAccount(acc, item));
      }
    }

    res.json({
      accounts,
      lastSyncedAt: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({
      error: err?.response?.data?.error_message || err?.message || 'Failed to load Plaid accounts.',
    });
  }
});

function normalizeRecurringFrequency(freq) {
  const f = String(freq || '').toUpperCase();
  if (f === 'WEEKLY') return 'weekly';
  if (f === 'BIWEEKLY') return 'biweekly';
  if (f === 'ANNUALLY' || f === 'YEARLY') return 'yearly';
  if (f === 'SEMI_MONTHLY' || f === 'QUARTERLY') return 'quarterly';
  return 'monthly';
}

function parseDueDay(dateStr) {
  if (typeof dateStr !== 'string') return undefined;
  const match = /^\d{4}-\d{2}-(\d{2})$/.exec(dateStr);
  return match ? Number(match[1]) : undefined;
}

app.post('/api/plaid/sync-transactions', async (req, res) => {
  if (!requireConfigured(res)) return;
  try {
    const username = typeof req.body?.username === 'string' ? req.body.username : undefined;
    const items = getItemsForUser(username);
    const added = [];
    const modified = [];
    const removed = [];
    const accounts = [];

    for (const item of items) {
      const accountsRes = await plaidClient.accountsGet({ access_token: item.accessToken });
      for (const acc of accountsRes.data.accounts || []) {
        accounts.push(mapPlaidAccount(acc, item));
      }

      let cursor = item.cursor || undefined;
      let hasMore = true;
      while (hasMore) {
        const syncRes = await plaidClient.transactionsSync({
          access_token: item.accessToken,
          cursor,
        });
        for (const tx of syncRes.data.added || []) {
          added.push(mapPlaidTransaction(tx));
        }
        for (const tx of syncRes.data.modified || []) {
          modified.push(mapPlaidTransaction(tx));
        }
        for (const rem of syncRes.data.removed || []) {
          if (rem.transaction_id) removed.push(rem.transaction_id);
        }
        hasMore = Boolean(syncRes.data.has_more);
        cursor = syncRes.data.next_cursor;
      }

      if (cursor) {
        updateItemCursor(item.itemId, cursor);
      }
    }

    const syncedAt = new Date().toISOString();
    res.json({
      accounts,
      transactions: [...added, ...modified],
      added,
      modified,
      removed,
      syncedAt,
      lastSyncedAt: syncedAt,
    });
  } catch (err) {
    res.status(500).json({
      error: err?.response?.data?.error_message || err?.message || 'Failed to sync transactions.',
    });
  }
});

app.post('/api/plaid/liabilities', async (req, res) => {
  if (!requireConfigured(res)) return;
  try {
    const username = typeof req.body?.username === 'string' ? req.body.username : undefined;
    const items = getItemsForUser(username);
    const liabilities = [];

    for (const item of items) {
      try {
        const liabRes = await plaidClient.liabilitiesGet({ access_token: item.accessToken });
        const accMap = new Map(
          (liabRes.data.accounts || []).map((a) => [a.account_id, a])
        );
        const data = liabRes.data.liabilities || {};

        for (const c of data.credit || []) {
          const acc = accMap.get(c.account_id);
          const aprObj = (c.aprs || []).find((a) => a.apr_type === 'purchase_apr') || (c.aprs || [])[0];
          liabilities.push({
            plaidAccountId: c.account_id,
            name: acc?.name || 'Credit Card',
            lender: item.institutionName,
            type: 'credit',
            balance: Number(acc?.balances?.current ?? c.last_statement_balance ?? 0),
            apr: Number(aprObj?.apr_percentage ?? 0),
            minimumPayment: Number(c.minimum_payment_amount ?? 0),
            dueDay: parseDueDay(c.next_payment_due_date),
            nextPaymentDueDate: c.next_payment_due_date || undefined,
          });
        }

        for (const s of data.student || []) {
          const acc = accMap.get(s.account_id);
          liabilities.push({
            plaidAccountId: s.account_id,
            name: s.loan_name || acc?.name || 'Student Loan',
            lender: item.institutionName,
            type: 'loan',
            balance: Number(acc?.balances?.current ?? 0),
            apr: Number(s.interest_rate_percentage ?? 0),
            minimumPayment: Number(s.minimum_payment_amount ?? 0),
            dueDay: parseDueDay(s.next_payment_due_date),
            nextPaymentDueDate: s.next_payment_due_date || undefined,
          });
        }

        for (const m of data.mortgage || []) {
          const acc = accMap.get(m.account_id);
          liabilities.push({
            plaidAccountId: m.account_id,
            name: acc?.name || 'Mortgage',
            lender: item.institutionName,
            type: 'loan',
            balance: Number(acc?.balances?.current ?? 0),
            apr: Number(m.interest_rate?.percentage ?? 0),
            minimumPayment: Number(m.last_payment_amount ?? 0),
            dueDay: parseDueDay(m.next_payment_due_date),
            nextPaymentDueDate: m.next_payment_due_date || undefined,
          });
        }
      } catch {
        // Skip items that do not support liabilities product
      }
    }

    res.json({ ok: true, liabilities });
  } catch (err) {
    res.status(500).json({
      error: err?.response?.data?.error_message || err?.message || 'Failed to fetch liabilities.',
    });
  }
});

app.post('/api/plaid/recurring', async (req, res) => {
  if (!requireConfigured(res)) return;
  try {
    const username = typeof req.body?.username === 'string' ? req.body.username : undefined;
    const items = getItemsForUser(username);
    const inflows = [];
    const outflows = [];
    const recurring = [];
    const fallbackDue = new Date().toISOString().slice(0, 10);

    for (const item of items) {
      try {
        const recRes = await plaidClient.transactionsRecurringGet({
          access_token: item.accessToken,
        });
        for (const stream of recRes.data.inflow_streams || []) {
          const mapped = {
            name: stream.merchant_name || stream.description || 'Recurring Income',
            type: 'income',
            amount: Math.abs(Number(stream.last_amount?.amount ?? stream.average_amount?.amount ?? 0)),
            category: mapPlaidCategory(stream.personal_finance_category?.primary),
            frequency: normalizeRecurringFrequency(stream.frequency),
            nextDueDate: stream.predicted_next_date || stream.last_date || fallbackDue,
            paymentMethod: 'Bank Transfer',
          };
          inflows.push(mapped);
          recurring.push(mapped);
        }
        for (const stream of recRes.data.outflow_streams || []) {
          const mapped = {
            name: stream.merchant_name || stream.description || 'Recurring Bill',
            type: 'expense',
            amount: Math.abs(Number(stream.last_amount?.amount ?? stream.average_amount?.amount ?? 0)),
            category: mapPlaidCategory(stream.personal_finance_category?.primary),
            frequency: normalizeRecurringFrequency(stream.frequency),
            nextDueDate: stream.predicted_next_date || stream.last_date || fallbackDue,
            paymentMethod: 'Bank Transfer',
          };
          outflows.push(mapped);
          recurring.push(mapped);
        }
      } catch {
        // Skip items that do not support recurring transactions
      }
    }

    res.json({ ok: true, recurring, inflows, outflows });
  } catch (err) {
    res.status(500).json({
      error: err?.response?.data?.error_message || err?.message || 'Failed to fetch recurring streams.',
    });
  }
});

app.post('/api/plaid/identity', async (req, res) => {
  if (!requireConfigured(res)) return;
  try {
    const username = typeof req.body?.username === 'string' ? req.body.username : undefined;
    const items = getItemsForUser(username);
    const identities = [];

    for (const item of items) {
      try {
        const idRes = await plaidClient.identityGet({ access_token: item.accessToken });
        for (const acc of idRes.data.accounts || []) {
          for (const owner of acc.owners || []) {
            identities.push({
              itemId: item.itemId,
              institutionName: item.institutionName,
              names: owner.names || [],
              emails: (owner.emails || []).map((e) => e.data),
              addresses: (owner.addresses || []).map((a) =>
                [a.data?.city, a.data?.region].filter(Boolean).join(', ')
              ),
            });
          }
        }
      } catch {
        // Skip items that do not support identity product
      }
    }

    res.json({ ok: true, identities });
  } catch (err) {
    res.status(500).json({
      error: err?.response?.data?.error_message || err?.message || 'Failed to fetch identity.',
    });
  }
});

app.delete('/api/plaid/items/:itemId', async (req, res) => {
  try {
    const { itemId } = req.params;
    const item = getItemById(itemId);
    if (item && isConfigured && plaidClient) {
      try {
        await plaidClient.itemRemove({ access_token: item.accessToken });
      } catch {
        // Still remove locally even if Plaid item was already invalidated
      }
    }
    const deleted = removeItem(itemId);
    res.json({ ok: true, deleted, itemId });
  } catch (err) {
    res.status(500).json({
      error: err?.message || 'Failed to remove Plaid item.',
    });
  }
});

app.listen(PORT, () => {
  console.log(
    `VerdeLedger Plaid server listening on http://localhost:${PORT} (configured=${isConfigured}, env=${PLAID_ENV})`
  );
});
