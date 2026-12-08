import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  type CloudSyncConfig,
  clearCloudSyncConfig,
  decodeCloudPairCode,
  findOrCreateVaultGist,
  loadCloudSyncConfig,
  pullVaultFromCloud,
  pushVaultToCloud,
  saveCloudSyncConfig,
} from '../services/cloudSync';
import type { AccountTransferBundle } from '../utils/accountTransfer';
import { AuthContext } from './AuthContext';
import { useFinance } from './FinanceContext';

export type CloudSyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export type CloudConnectResult =
  | { ok: true; username: string }
  | { ok: false; requiresPin?: boolean; error: string };

export type CloudSyncNowResult = {
  ok: boolean;
  error?: string;
  action?: 'pushed' | 'pulled' | 'noop';
};

export interface CloudSyncContextValue {
  config: CloudSyncConfig | null;
  isConnected: boolean;
  syncStatus: CloudSyncStatus;
  lastSyncedAt: string | null;
  syncError: string | null;
  lastPullNotice: string | null;
  clearPullNotice: () => void;
  connectWithToken: (token: string, pin?: string) => Promise<CloudConnectResult>;
  connectFromPairInput: (
    rawInput: string,
    pin?: string
  ) => Promise<CloudConnectResult>;
  syncNow: (mode?: 'auto' | 'push' | 'pull') => Promise<CloudSyncNowResult>;
  disconnectCloudSync: () => void;
}

export const CloudSyncContext = createContext<CloudSyncContextValue | undefined>(
  undefined
);

const AUTO_PUSH_DEBOUNCE_MS = 1200;
const AUTO_PULL_INTERVAL_MS = 30000;

function toEpochMs(iso?: string | null): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

export const CloudSyncProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const auth = useContext(AuthContext);
  const finance = useFinance();

  const activeUser = auth?.activeUser ?? null;
  const authLastSavedAt = auth?.lastSavedAt ?? null;
  const financeLastSavedAt = finance.lastSavedAt;
  const financeState = finance.state;

  const [config, setConfig] = useState<CloudSyncConfig | null>(() =>
    loadCloudSyncConfig()
  );
  const [syncStatus, setSyncStatus] = useState<CloudSyncStatus>(() =>
    loadCloudSyncConfig() ? 'synced' : 'idle'
  );
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastPullNotice, setLastPullNotice] = useState<string | null>(null);

  const isConnected = Boolean(
    config &&
      config.token &&
      config.gistId &&
      activeUser &&
      config.username === activeUser.username
  );

  const configRef = useRef(config);
  configRef.current = config;
  const activeUserRef = useRef(activeUser);
  activeUserRef.current = activeUser;
  const stateRef = useRef(financeState);
  stateRef.current = financeState;
  const authSavedRef = useRef(authLastSavedAt);
  authSavedRef.current = authLastSavedAt;
  const financeSavedRef = useRef(financeLastSavedAt);
  financeSavedRef.current = financeLastSavedAt;

  const suppressNextPushRef = useRef(false);
  const lastObservedLocalMarkerRef = useRef<string | null>(null);
  const lastAppliedRemoteRef = useRef<string | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const syncInFlightRef = useRef(false);

  const clearPullNotice = useCallback(() => {
    setLastPullNotice(null);
  }, []);

  const persistConfig = useCallback((next: CloudSyncConfig | null) => {
    configRef.current = next;
    setConfig(next);
    if (next) {
      saveCloudSyncConfig(next);
    } else {
      clearCloudSyncConfig();
    }
  }, []);

  const applyPulledBundle = useCallback(
    (
      bundle: AccountTransferBundle,
      pin?: string,
      options?: { skipPinCheck?: boolean }
    ) => {
      if (!auth) {
        return { ok: false as const, error: 'Authentication context unavailable.' };
      }
      suppressNextPushRef.current = true;
      lastAppliedRemoteRef.current = bundle.exportedAt;
      const res = auth.importAccountBundle(bundle, pin, options);
      if (!res.ok) {
        suppressNextPushRef.current = false;
      }
      return res;
    },
    [auth]
  );

  const pushCurrentState = useCallback(
    async (overrideCfg?: CloudSyncConfig): Promise<CloudSyncNowResult> => {
      const cfg = overrideCfg ?? configRef.current;
      const user = activeUserRef.current;
      if (!cfg || !user || cfg.username !== user.username) {
        return { ok: false, error: 'Cloud Sync is not connected for this account.' };
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setSyncStatus('offline');
        return { ok: false, error: 'You appear to be offline.' };
      }

      setSyncStatus('syncing');
      setSyncError(null);
      const exportedAt = new Date().toISOString();
      const bundle: AccountTransferBundle = {
        version: 1,
        exportedAt,
        profile: user,
        data: stateRef.current,
      };

      const res = await pushVaultToCloud(cfg.token, cfg.gistId, bundle);
      if (!res.ok) {
        setSyncStatus(
          typeof navigator !== 'undefined' && navigator.onLine === false
            ? 'offline'
            : 'error'
        );
        setSyncError(res.error);
        return { ok: false, error: res.error };
      }

      const updatedCfg: CloudSyncConfig = {
        ...cfg,
        lastSyncedAt: exportedAt,
      };
      persistConfig(updatedCfg);
      setSyncStatus('synced');
      setSyncError(null);
      return { ok: true, action: 'pushed' };
    },
    [persistConfig]
  );

  const syncNow = useCallback(
    async (
      mode: 'auto' | 'push' | 'pull' = 'auto'
    ): Promise<CloudSyncNowResult> => {
      const cfg = configRef.current;
      const user = activeUserRef.current;
      if (!cfg || !user || cfg.username !== user.username) {
        return { ok: false, error: 'Cloud Sync is not connected.' };
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setSyncStatus('offline');
        return { ok: false, error: 'You appear to be offline.' };
      }
      if (syncInFlightRef.current) {
        return { ok: true, action: 'noop' };
      }

      syncInFlightRef.current = true;
      setSyncStatus('syncing');
      setSyncError(null);

      try {
        if (mode === 'push') {
          return await pushCurrentState(cfg);
        }

        const pulled = await pullVaultFromCloud(cfg.token, cfg.gistId);
        if (!pulled.ok) {
          setSyncStatus(
            typeof navigator !== 'undefined' && navigator.onLine === false
              ? 'offline'
              : 'error'
          );
          setSyncError(pulled.error);
          return { ok: false, error: pulled.error };
        }

        const remoteTime = toEpochMs(pulled.bundle.exportedAt);
        const lastSyncedMs = toEpochMs(cfg.lastSyncedAt);
        const localSavedMs = Math.max(
          toEpochMs(financeSavedRef.current),
          toEpochMs(authSavedRef.current)
        );
        const baselineMs = Math.max(lastSyncedMs, localSavedMs);

        const shouldPull =
          mode === 'pull' ||
          (remoteTime > baselineMs &&
            pulled.bundle.exportedAt !== lastAppliedRemoteRef.current);

        if (shouldPull) {
          const importRes = applyPulledBundle(pulled.bundle, undefined, {
            skipPinCheck: user.username === pulled.bundle.profile.username,
          });
          if (!importRes.ok) {
            setSyncStatus('error');
            setSyncError(importRes.error);
            return { ok: false, error: importRes.error };
          }
          const syncedTime = pulled.bundle.exportedAt || new Date().toISOString();
          persistConfig({ ...cfg, lastSyncedAt: syncedTime });
          setSyncStatus('synced');
          setSyncError(null);
          setLastPullNotice('Synced latest changes from another device.');
          return { ok: true, action: 'pulled' };
        }

        if (localSavedMs > lastSyncedMs) {
          return await pushCurrentState(cfg);
        }

        const nowIso = cfg.lastSyncedAt || new Date().toISOString();
        if (!cfg.lastSyncedAt) {
          persistConfig({ ...cfg, lastSyncedAt: nowIso });
        }
        setSyncStatus('synced');
        setSyncError(null);
        return { ok: true, action: 'noop' };
      } finally {
        syncInFlightRef.current = false;
      }
    },
    [applyPulledBundle, persistConfig, pushCurrentState]
  );

  const connectWithToken = useCallback(
    async (token: string, pin?: string): Promise<CloudConnectResult> => {
      const cleanToken = token.trim();
      if (!cleanToken) {
        return { ok: false, error: 'Please paste your GitHub Sync Token.' };
      }

      setSyncStatus('syncing');
      setSyncError(null);

      const user = activeUserRef.current;
      const nowIso = new Date().toISOString();
      const initialBundle: AccountTransferBundle | undefined = user
        ? {
            version: 1,
            exportedAt: nowIso,
            profile: user,
            data: stateRef.current,
          }
        : undefined;

      const found = await findOrCreateVaultGist(cleanToken, initialBundle);
      if (!found.ok) {
        setSyncStatus('error');
        setSyncError(found.error);
        return { ok: false, error: found.error };
      }

      if (found.existingBundle) {
        const remoteBundle = found.existingBundle;
        const isSameSignedUser =
          Boolean(user) && user?.username === remoteBundle.profile.username;
        const localHasActivity =
          stateRef.current.transactions.length > 0 ||
          Object.keys(stateRef.current.worksheets ?? {}).length > 0 ||
          stateRef.current.accounts.length > 0;
        const localSavedMs = Math.max(
          toEpochMs(financeSavedRef.current),
          toEpochMs(authSavedRef.current)
        );
        const remoteMs = toEpochMs(remoteBundle.exportedAt);

        if (isSameSignedUser && localHasActivity && localSavedMs > remoteMs && initialBundle) {
          const pushRes = await pushVaultToCloud(
            cleanToken,
            found.gistId,
            initialBundle
          );
          if (!pushRes.ok) {
            setSyncStatus('error');
            setSyncError(pushRes.error);
            return { ok: false, error: pushRes.error };
          }
          persistConfig({
            token: cleanToken,
            gistId: found.gistId,
            username: user!.username,
            lastSyncedAt: nowIso,
            autoSync: true,
          });
          setSyncStatus('synced');
          return { ok: true, username: user!.username };
        }

        const importRes = applyPulledBundle(remoteBundle, pin, {
          skipPinCheck: isSameSignedUser,
        });
        if (!importRes.ok) {
          setSyncStatus('idle');
          if (!importRes.requiresPin) {
            setSyncError(importRes.error);
          }
          return {
            ok: false,
            requiresPin: importRes.requiresPin,
            error: importRes.error,
          };
        }

        persistConfig({
          token: cleanToken,
          gistId: found.gistId,
          username: importRes.profile.username,
          lastSyncedAt: remoteBundle.exportedAt || nowIso,
          autoSync: true,
        });
        setSyncStatus('synced');
        return { ok: true, username: importRes.profile.username };
      }

      if (!user) {
        setSyncStatus('error');
        return {
          ok: false,
          error: 'No existing Cloud Vault found for that token.',
        };
      }

      persistConfig({
        token: cleanToken,
        gistId: found.gistId,
        username: user.username,
        lastSyncedAt: nowIso,
        autoSync: true,
      });
      setSyncStatus('synced');
      return { ok: true, username: user.username };
    },
    [applyPulledBundle, persistConfig]
  );

  const connectFromPairInput = useCallback(
    async (rawInput: string, pin?: string): Promise<CloudConnectResult> => {
      const decoded = decodeCloudPairCode(rawInput);
      if (!decoded.ok) {
        return { ok: false, error: decoded.error };
      }

      setSyncStatus('syncing');
      setSyncError(null);

      const pulled = await pullVaultFromCloud(decoded.token, decoded.gistId);
      if (!pulled.ok) {
        setSyncStatus('error');
        setSyncError(pulled.error);
        return { ok: false, error: pulled.error };
      }

      const isSameSignedUser =
        activeUserRef.current?.username === pulled.bundle.profile.username;
      const importRes = applyPulledBundle(pulled.bundle, pin, {
        skipPinCheck: isSameSignedUser,
      });
      if (!importRes.ok) {
        setSyncStatus('idle');
        return {
          ok: false,
          requiresPin: importRes.requiresPin,
          error: importRes.error,
        };
      }

      persistConfig({
        token: decoded.token,
        gistId: decoded.gistId,
        username: importRes.profile.username,
        lastSyncedAt: pulled.bundle.exportedAt || new Date().toISOString(),
        autoSync: true,
      });
      setSyncStatus('synced');
      return { ok: true, username: importRes.profile.username };
    },
    [applyPulledBundle, persistConfig]
  );

  const disconnectCloudSync = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    persistConfig(null);
    setSyncStatus('idle');
    setSyncError(null);
    setLastPullNotice(null);
  }, [persistConfig]);

  // Debounced auto-push on local financial or profile saves
  const localMarker = `${financeLastSavedAt ?? ''}|${authLastSavedAt ?? ''}`;
  useEffect(() => {
    if (!isConnected || !config?.autoSync) {
      lastObservedLocalMarkerRef.current = localMarker;
      return;
    }

    if (lastObservedLocalMarkerRef.current === null) {
      lastObservedLocalMarkerRef.current = localMarker;
      return;
    }

    if (localMarker === lastObservedLocalMarkerRef.current) {
      return;
    }
    lastObservedLocalMarkerRef.current = localMarker;

    if (suppressNextPushRef.current) {
      suppressNextPushRef.current = false;
      return;
    }

    if (!financeLastSavedAt && !authLastSavedAt) {
      return;
    }

    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void pushCurrentState();
    }, AUTO_PUSH_DEBOUNCE_MS);
  }, [
    isConnected,
    config?.autoSync,
    localMarker,
    financeLastSavedAt,
    authLastSavedAt,
    pushCurrentState,
  ]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  // Auto-pull on connect, focus, visibilitychange, online, and 30s interval
  useEffect(() => {
    if (!isConnected || !config?.autoSync) return;

    void syncNow('auto');

    const handleFocusOrOnline = () => {
      void syncNow('auto');
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void syncNow('auto');
      }
    };

    window.addEventListener('focus', handleFocusOrOnline);
    window.addEventListener('online', handleFocusOrOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncNow('auto');
      }
    }, AUTO_PULL_INTERVAL_MS);

    return () => {
      window.removeEventListener('focus', handleFocusOrOnline);
      window.removeEventListener('online', handleFocusOrOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.clearInterval(intervalId);
    };
  }, [isConnected, config?.autoSync, config?.gistId, syncNow]);

  const value = useMemo<CloudSyncContextValue>(
    () => ({
      config,
      isConnected,
      syncStatus,
      lastSyncedAt: config?.lastSyncedAt ?? null,
      syncError,
      lastPullNotice,
      clearPullNotice,
      connectWithToken,
      connectFromPairInput,
      syncNow,
      disconnectCloudSync,
    }),
    [
      config,
      isConnected,
      syncStatus,
      syncError,
      lastPullNotice,
      clearPullNotice,
      connectWithToken,
      connectFromPairInput,
      syncNow,
      disconnectCloudSync,
    ]
  );

  return (
    <CloudSyncContext.Provider value={value}>
      {children}
    </CloudSyncContext.Provider>
  );
};

export function useCloudSync(): CloudSyncContextValue {
  const ctx = useContext(CloudSyncContext);
  if (!ctx) {
    throw new Error('useCloudSync must be used within a CloudSyncProvider');
  }
  return ctx;
}
