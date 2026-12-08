import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLOUD_SYNC_STORAGE_KEY,
  GITHUB_TOKEN_CREATE_URL,
  VAULT_DESCRIPTION,
  VAULT_FILENAME,
  buildCloudPairUrl,
  clearCloudSyncConfig,
  decodeCloudPairCode,
  encodeCloudPairCode,
  extractCloudPairFromHash,
  findOrCreateVaultGist,
  loadCloudSyncConfig,
  pullVaultFromCloud,
  pushVaultToCloud,
  saveCloudSyncConfig,
} from '../src/services/cloudSync';
import type { AccountTransferBundle } from '../src/utils/accountTransfer';

const FAKE_SYNC_TOKEN = 'test-token-placeholder-001';

const sampleBundle: AccountTransferBundle = {
  version: 1,
  exportedAt: '2026-12-08T00:00:00.000Z',
  profile: {
    username: 'alex_morgan',
    displayName: 'Alex Morgan',
    currency: 'USD',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-08T00:00:00.000Z',
  },
  data: {
    transactions: [],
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

describe('cloudSync service (Private GitHub Gist Vault)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('persists, loads, and clears CloudSyncConfig in localStorage', () => {
    expect(GITHUB_TOKEN_CREATE_URL).toContain('scopes=gist');
    expect(loadCloudSyncConfig()).toBeNull();

    saveCloudSyncConfig({
      token: FAKE_SYNC_TOKEN,
      gistId: 'gist-abc',
      username: 'Alex_Morgan',
      lastSyncedAt: '2026-12-08T00:00:00Z',
      autoSync: true,
    });

    const loaded = loadCloudSyncConfig();
    expect(loaded).toEqual({
      token: FAKE_SYNC_TOKEN,
      gistId: 'gist-abc',
      username: 'alex_morgan',
      lastSyncedAt: '2026-12-08T00:00:00Z',
      autoSync: true,
    });
    expect(window.localStorage.getItem(CLOUD_SYNC_STORAGE_KEY)).toContain('gist-abc');

    clearCloudSyncConfig();
    expect(loadCloudSyncConfig()).toBeNull();
  });

  it('findOrCreateVaultGist creates a secret (public: false) gist when none exists, or reuses an existing vault gist', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');

    // 1) No existing vault gist -> POST with public: false
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ id: 'new-secret-gist', updated_at: '2026-12-08T00:01:00Z' }),
          { status: 201 }
        )
      );

    const created = await findOrCreateVaultGist(FAKE_SYNC_TOKEN, sampleBundle);
    expect(created).toMatchObject({ ok: true, gistId: 'new-secret-gist', existingBundle: null });

    const postCall = fetchMock.mock.calls[1];
    expect(postCall[0]).toBe('https://api.github.com/gists');
    const postBody = JSON.parse(String((postCall[1] as RequestInit).body));
    expect(postBody.public).toBe(false);
    expect(postBody.description).toBe(VAULT_DESCRIPTION);
    expect(postBody.files[VAULT_FILENAME].content).toContain('alex_morgan');

    // 2) Existing vault gist found -> reuses gistId and decodes existingBundle
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          {
            id: 'existing-gist-99',
            updated_at: '2026-12-08T00:05:00Z',
            files: {
              [VAULT_FILENAME]: { content: JSON.stringify(sampleBundle) },
            },
          },
        ]),
        { status: 200 }
      )
    );
    const reused = await findOrCreateVaultGist(FAKE_SYNC_TOKEN);
    expect(reused.ok).toBe(true);
    if (reused.ok) {
      expect(reused.gistId).toBe('existing-gist-99');
      expect(reused.existingBundle?.profile.username).toBe('alex_morgan');
    }
  });

  it('pushVaultToCloud (PATCH) and pullVaultFromCloud (GET) handle success, 401, and offline failures', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ id: 'g1', updated_at: '2026-12-08T01:00:00Z' }), { status: 200 })
    );
    const pushed = await pushVaultToCloud(FAKE_SYNC_TOKEN, 'g1', sampleBundle);
    expect(pushed).toEqual({ ok: true, updatedAt: '2026-12-08T01:00:00Z' });
    expect((fetchMock.mock.calls[0][1] as RequestInit).method).toBe('PATCH');

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 'g1',
          updated_at: '2026-12-08T01:05:00Z',
          files: { [VAULT_FILENAME]: { content: JSON.stringify(sampleBundle) } },
        }),
        { status: 200 }
      )
    );
    const pulled = await pullVaultFromCloud(FAKE_SYNC_TOKEN, 'g1');
    expect(pulled.ok).toBe(true);
    if (pulled.ok) {
      expect(pulled.bundle.profile.username).toBe('alex_morgan');
    }

    // 401 Unauthorized
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Bad credentials' }), { status: 401 }));
    const unauth = await pullVaultFromCloud(FAKE_SYNC_TOKEN, 'g1');
    expect(unauth.ok).toBe(false);
    if (!unauth.ok) {
      expect(unauth.error).toMatch(/invalid or expired/i);
    }

    // Network offline
    fetchMock.mockRejectedValueOnce(new Error('Network down'));
    const offline = await pushVaultToCloud(FAKE_SYNC_TOKEN, 'g1', sampleBundle);
    expect(offline.ok).toBe(false);
    if (!offline.ok) {
      expect(offline.error).toMatch(/could not reach github/i);
    }
  });

  it('encodes & decodes VLC1: pairing codes and #cloudpair= URLs cleanly', () => {
    const code = encodeCloudPairCode(FAKE_SYNC_TOKEN, 'gist-xyz', 'Alex_Morgan');
    expect(code.startsWith('VLC1:')).toBe(true);

    const url = buildCloudPairUrl(code);
    expect(url).toContain('#cloudpair=');
    const hash = url.slice(url.indexOf('#'));
    expect(extractCloudPairFromHash(hash)).toBe(code);

    const decodedFromCode = decodeCloudPairCode(code);
    expect(decodedFromCode).toEqual({
      ok: true,
      token: FAKE_SYNC_TOKEN,
      gistId: 'gist-xyz',
      username: 'alex_morgan',
    });

    const decodedFromUrl = decodeCloudPairCode(url);
    expect(decodedFromUrl).toEqual({
      ok: true,
      token: FAKE_SYNC_TOKEN,
      gistId: 'gist-xyz',
      username: 'alex_morgan',
    });

    expect(decodeCloudPairCode('not-valid').ok).toBe(false);
  });
});
