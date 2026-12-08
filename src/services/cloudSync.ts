import {
  type AccountTransferBundle,
  decodeAccountTransferCode,
} from '../utils/accountTransfer';

export const CLOUD_SYNC_STORAGE_KEY = 'verdeledger-cloud-sync-v1';
export const VAULT_FILENAME = 'verdeledger-vault.json';
export const VAULT_DESCRIPTION = 'VerdeLedger Private Cloud Vault';
export const GITHUB_TOKEN_CREATE_URL =
  'https://github.com/settings/tokens/new?scopes=gist&description=VerdeLedger+Cloud+Sync';

const LIVE_APP_FALLBACK_URL =
  'https://mrrykon.github.io/verdeledger-budget-manager/';
const GITHUB_API_BASE = 'https://api.github.com';

export interface CloudSyncConfig {
  token: string;
  gistId: string;
  username: string;
  lastSyncedAt?: string;
  autoSync: boolean;
}

export function loadCloudSyncConfig(): CloudSyncConfig | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(CLOUD_SYNC_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const obj = parsed as Record<string, unknown>;
    if (
      typeof obj.token !== 'string' ||
      !obj.token.trim() ||
      typeof obj.gistId !== 'string' ||
      !obj.gistId.trim() ||
      typeof obj.username !== 'string' ||
      !obj.username.trim()
    ) {
      return null;
    }
    return {
      token: obj.token.trim(),
      gistId: obj.gistId.trim(),
      username: obj.username.trim().toLowerCase(),
      lastSyncedAt:
        typeof obj.lastSyncedAt === 'string' ? obj.lastSyncedAt : undefined,
      autoSync: obj.autoSync !== false,
    };
  } catch {
    return null;
  }
}

export function saveCloudSyncConfig(config: CloudSyncConfig): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      CLOUD_SYNC_STORAGE_KEY,
      JSON.stringify({
        token: config.token.trim(),
        gistId: config.gistId.trim(),
        username: config.username.trim().toLowerCase(),
        lastSyncedAt: config.lastSyncedAt,
        autoSync: config.autoSync,
      })
    );
  } catch {
    // Ignore storage write failures
  }
}

export function clearCloudSyncConfig(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(CLOUD_SYNC_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function buildGithubHeaders(token: string): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token.trim()}`,
    'Content-Type': 'application/json',
  };
}

async function readGithubError(res: Response): Promise<string> {
  if (res.status === 401) {
    return 'GitHub token is invalid or expired. Please create a new token with the gist scope.';
  }
  if (res.status === 403) {
    return 'GitHub token lacks permission or hit rate limits. Make sure the gist box is checked.';
  }
  if (res.status === 404) {
    return 'Private Cloud Vault Gist was not found on GitHub.';
  }
  try {
    const body = (await res.json()) as { message?: string };
    if (body?.message) return body.message;
  } catch {
    // Ignore JSON parse errors
  }
  return `GitHub sync request failed (HTTP ${res.status}).`;
}

interface GithubGistFile {
  content?: string;
  truncated?: boolean;
  raw_url?: string;
}

interface GithubGistResponse {
  id: string;
  updated_at?: string;
  files?: Record<string, GithubGistFile | undefined>;
}

export async function pullVaultFromCloud(
  token: string,
  gistId: string
): Promise<
  | { ok: true; bundle: AccountTransferBundle; updatedAt: string }
  | { ok: false; error: string }
> {
  const cleanToken = token.trim();
  const cleanGistId = gistId.trim();
  if (!cleanToken || !cleanGistId) {
    return { ok: false, error: 'Missing GitHub token or Gist ID.' };
  }

  try {
    const res = await fetch(
      `${GITHUB_API_BASE}/gists/${encodeURIComponent(cleanGistId)}`,
      {
        method: 'GET',
        headers: buildGithubHeaders(cleanToken),
      }
    );
    if (!res.ok) {
      return { ok: false, error: await readGithubError(res) };
    }

    const gist = (await res.json()) as GithubGistResponse;
    const vaultFile = gist.files?.[VAULT_FILENAME];
    if (!vaultFile) {
      return {
        ok: false,
        error: `Cloud Vault Gist is missing ${VAULT_FILENAME}.`,
      };
    }

    let rawContent = vaultFile.content ?? '';
    if ((!rawContent || vaultFile.truncated) && vaultFile.raw_url) {
      const rawRes = await fetch(vaultFile.raw_url, {
        headers: { Authorization: `Bearer ${cleanToken}` },
      });
      if (!rawRes.ok) {
        return { ok: false, error: await readGithubError(rawRes) };
      }
      rawContent = await rawRes.text();
    }

    const decoded = await decodeAccountTransferCode(rawContent);
    if (!decoded.ok) {
      return { ok: false, error: decoded.error };
    }

    return {
      ok: true,
      bundle: decoded.bundle,
      updatedAt: gist.updated_at || decoded.bundle.exportedAt,
    };
  } catch {
    return {
      ok: false,
      error: 'Could not reach GitHub. Check your internet connection.',
    };
  }
}

export async function pushVaultToCloud(
  token: string,
  gistId: string,
  bundle: AccountTransferBundle
): Promise<
  | { ok: true; updatedAt: string }
  | { ok: false; error: string }
> {
  const cleanToken = token.trim();
  const cleanGistId = gistId.trim();
  if (!cleanToken || !cleanGistId) {
    return { ok: false, error: 'Missing GitHub token or Gist ID.' };
  }

  try {
    const res = await fetch(
      `${GITHUB_API_BASE}/gists/${encodeURIComponent(cleanGistId)}`,
      {
        method: 'PATCH',
        headers: buildGithubHeaders(cleanToken),
        body: JSON.stringify({
          description: VAULT_DESCRIPTION,
          files: {
            [VAULT_FILENAME]: {
              content: JSON.stringify(bundle, null, 2),
            },
          },
        }),
      }
    );
    if (!res.ok) {
      return { ok: false, error: await readGithubError(res) };
    }
    const updated = (await res.json()) as GithubGistResponse;
    return {
      ok: true,
      updatedAt: updated.updated_at || bundle.exportedAt,
    };
  } catch {
    return {
      ok: false,
      error: 'Could not reach GitHub. Changes are saved locally and will sync when online.',
    };
  }
}

export async function findOrCreateVaultGist(
  token: string,
  initialBundle?: AccountTransferBundle
): Promise<
  | {
      ok: true;
      gistId: string;
      existingBundle: AccountTransferBundle | null;
      updatedAt?: string;
    }
  | { ok: false; error: string }
> {
  const cleanToken = token.trim();
  if (!cleanToken) {
    return { ok: false, error: 'Please paste your GitHub Personal Access Token.' };
  }

  try {
    const listRes = await fetch(`${GITHUB_API_BASE}/gists?per_page=100`, {
      method: 'GET',
      headers: buildGithubHeaders(cleanToken),
    });
    if (!listRes.ok) {
      return { ok: false, error: await readGithubError(listRes) };
    }

    const gists = (await listRes.json()) as GithubGistResponse[];
    const existing = Array.isArray(gists)
      ? gists.find((g) => Boolean(g.files && g.files[VAULT_FILENAME]))
      : undefined;

    if (existing) {
      const listedFile = existing.files?.[VAULT_FILENAME];
      if (listedFile?.content && !listedFile.truncated) {
        const decoded = await decodeAccountTransferCode(listedFile.content);
        if (decoded.ok) {
          return {
            ok: true,
            gistId: existing.id,
            existingBundle: decoded.bundle,
            updatedAt: existing.updated_at || decoded.bundle.exportedAt,
          };
        }
      }

      const pulled = await pullVaultFromCloud(cleanToken, existing.id);
      if (!pulled.ok) {
        return pulled;
      }
      return {
        ok: true,
        gistId: existing.id,
        existingBundle: pulled.bundle,
        updatedAt: pulled.updatedAt,
      };
    }

    if (!initialBundle) {
      return {
        ok: false,
        error:
          'No VerdeLedger Cloud Vault found on this GitHub token yet. Turn on Live Cloud Sync on your first device first.',
      };
    }

    const createRes = await fetch(`${GITHUB_API_BASE}/gists`, {
      method: 'POST',
      headers: buildGithubHeaders(cleanToken),
      body: JSON.stringify({
        description: VAULT_DESCRIPTION,
        public: false,
        files: {
          [VAULT_FILENAME]: {
            content: JSON.stringify(initialBundle, null, 2),
          },
        },
      }),
    });
    if (!createRes.ok) {
      return { ok: false, error: await readGithubError(createRes) };
    }

    const created = (await createRes.json()) as GithubGistResponse;
    return {
      ok: true,
      gistId: created.id,
      existingBundle: null,
      updatedAt: created.updated_at || initialBundle.exportedAt,
    };
  } catch {
    return {
      ok: false,
      error: 'Could not reach GitHub. Check your internet connection.',
    };
  }
}

function encodeBase64UrlUtf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function decodeBase64UrlUtf8(encoded: string): string {
  let base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4 !== 0) {
    base64 += '=';
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function encodeCloudPairCode(
  token: string,
  gistId: string,
  username: string
): string {
  const payload = JSON.stringify({
    t: token.trim(),
    g: gistId.trim(),
    u: username.trim().toLowerCase(),
  });
  return `VLC1:${encodeBase64UrlUtf8(payload)}`;
}

export function extractCloudPairFromHash(hash: string): string | null {
  if (!hash) return null;
  const cleaned = hash.startsWith('#') ? hash.slice(1) : hash;
  const idx = cleaned.indexOf('cloudpair=');
  if (idx === -1) return null;
  const after = cleaned.slice(idx + 'cloudpair='.length);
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

export function decodeCloudPairCode(
  rawInput: string
):
  | { ok: true; token: string; gistId: string; username: string }
  | { ok: false; error: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: 'Please paste a Phone Pairing Link or VLC1 pairing code.',
    };
  }

  let code = trimmed;
  const hashIdx = trimmed.indexOf('#');
  if (hashIdx !== -1 && trimmed.slice(hashIdx).includes('cloudpair=')) {
    const extracted = extractCloudPairFromHash(trimmed.slice(hashIdx));
    if (extracted) code = extracted;
  } else if (trimmed.includes('cloudpair=')) {
    const extracted = extractCloudPairFromHash(trimmed);
    if (extracted) code = extracted;
  }

  if (!code.startsWith('VLC1:')) {
    return {
      ok: false,
      error: 'That does not look like a VerdeLedger Cloud Pairing code (VLC1:...).',
    };
  }

  try {
    const json = decodeBase64UrlUtf8(code.slice(5).trim());
    const parsed: unknown = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'Invalid cloud pairing code.' };
    }
    const obj = parsed as Record<string, unknown>;
    const token = typeof obj.t === 'string' ? obj.t.trim() : '';
    const gistId = typeof obj.g === 'string' ? obj.g.trim() : '';
    const username = typeof obj.u === 'string' ? obj.u.trim().toLowerCase() : '';
    if (!token || !gistId || !username) {
      return { ok: false, error: 'Cloud pairing code is missing required fields.' };
    }
    return { ok: true, token, gistId, username };
  } catch {
    return {
      ok: false,
      error: 'Could not read that Cloud Pairing code. Copy the full link or code and try again.',
    };
  }
}

export function buildCloudPairUrl(code: string): string {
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
  return `${baseUrl}#cloudpair=${encodeURIComponent(code)}`;
}
