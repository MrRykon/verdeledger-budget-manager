import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  FilingStatus,
  PayFrequency,
  ProfileCustomField,
  RiskTolerance,
  UserProfile,
} from '../types/finance';
import type { AccountTransferBundle } from '../utils/accountTransfer';

export const ACCOUNTS_STORAGE_KEY = 'verdeledger-accounts-v2';
export const ACTIVE_USER_STORAGE_KEY = 'verdeledger-active-user-v2';
const DATA_STORAGE_PREFIX = 'verdeledger-data-v2:';

const AVATAR_COLORS = [
  '#059669',
  '#0284c7',
  '#7c3aed',
  '#d97706',
  '#db2777',
  '#0f766e',
];

export function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9._-]/g, '');
}

export function hashPin(pin: string): string {
  const normalized = pin.trim();
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `pin:${(hash >>> 0).toString(16)}`;
}

export interface CreateProfileInput {
  username: string;
  displayName: string;
  email?: string;
  occupation?: string;
  monthlyIncomeTarget?: number;
  payFrequency?: PayFrequency;
  targetSavingsRate?: number;
  emergencyFundMonths?: number;
  householdSize?: number;
  location?: string;
  filingStatus?: FilingStatus;
  riskTolerance?: RiskTolerance;
  customFields?: ProfileCustomField[];
  bio?: string;
  notes?: string;
  currency?: string;
  avatarColor?: string;
  pin?: string;
}

export type ProfileUpdateInput = Partial<
  Omit<UserProfile, 'username' | 'createdAt' | 'updatedAt' | 'pinHash'>
> & {
  pin?: string;
  removePin?: boolean;
};

export type AuthActionResult =
  | { ok: true; profile: UserProfile }
  | { ok: false; error: string };

export interface AuthContextValue {
  profiles: UserProfile[];
  activeUser: UserProfile | null;
  isAuthenticated: boolean;
  lastSavedAt: string | null;
  dataRevision: number;
  createProfile: (input: CreateProfileInput) => AuthActionResult;
  signIn: (username: string, pin?: string) => AuthActionResult;
  signOut: () => void;
  updateProfile: (updates: ProfileUpdateInput) => AuthActionResult;
  importAccountBundle: (
    bundle: AccountTransferBundle,
    pin?: string,
    options?: { skipPinCheck?: boolean }
  ) => AuthActionResult & { requiresPin?: boolean };
  deleteProfile: (username: string) => void;
  verifyPin: (username: string, pin: string) => boolean;
}

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function loadStoredProfiles(): UserProfile[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(ACCOUNTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is UserProfile =>
        Boolean(p) &&
        typeof p === 'object' &&
        typeof (p as UserProfile).username === 'string' &&
        typeof (p as UserProfile).displayName === 'string'
    );
  } catch {
    return [];
  }
}

function loadActiveUsername(profiles: UserProfile[]): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const stored = window.localStorage.getItem(ACTIVE_USER_STORAGE_KEY);
    if (!stored) return null;
    const normalized = normalizeUsername(stored);
    return profiles.some((p) => p.username === normalized) ? normalized : null;
  } catch {
    return null;
  }
}

function writeProfilesToStorage(profiles: UserProfile[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify(profiles));
  } catch {
    // Ignore storage errors
  }
}

function writeActiveUserToStorage(username: string | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (username) {
      window.localStorage.setItem(ACTIVE_USER_STORAGE_KEY, username);
    } else {
      window.localStorage.removeItem(ACTIVE_USER_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [profiles, setProfiles] = useState<UserProfile[]>(() =>
    loadStoredProfiles()
  );
  const [activeUsername, setActiveUsername] = useState<string | null>(() =>
    loadActiveUsername(loadStoredProfiles())
  );
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [dataRevision, setDataRevision] = useState<number>(0);

  const profilesRef = useRef<UserProfile[]>(profiles);
  profilesRef.current = profiles;

  const activeUsernameRef = useRef<string | null>(activeUsername);
  activeUsernameRef.current = activeUsername;

  useEffect(() => {
    writeProfilesToStorage(profiles);
  }, [profiles]);

  useEffect(() => {
    writeActiveUserToStorage(activeUsername);
  }, [activeUsername]);

  const activeUser = useMemo(
    () => profiles.find((p) => p.username === activeUsername) ?? null,
    [profiles, activeUsername]
  );

  const createProfile = useCallback(
    (input: CreateProfileInput): AuthActionResult => {
      const currentProfiles = profilesRef.current;
      const normalized = normalizeUsername(input.username);
      if (normalized.length < 2) {
        return {
          ok: false,
          error:
            'Username must be at least 2 characters (letters, numbers, ., _, -).',
        };
      }
      if (currentProfiles.some((p) => p.username === normalized)) {
        return {
          ok: false,
          error: `Username "@${normalized}" already exists.`,
        };
      }
      const displayName = input.displayName.trim();
      if (!displayName) {
        return { ok: false, error: 'Display name is required.' };
      }
      const trimmedPin = input.pin?.trim();
      if (trimmedPin && !/^\d{4,8}$/.test(trimmedPin)) {
        return {
          ok: false,
          error: 'PIN must be 4 to 8 digits.',
        };
      }

      const now = new Date().toISOString();
      const cleanCustomFields = (input.customFields ?? [])
        .map((f) => ({
          id: f.id,
          label: f.label.trim(),
          value: f.value.trim(),
        }))
        .filter((f) => f.label && f.value);

      const profile: UserProfile = {
        username: normalized,
        displayName,
        email: input.email?.trim() || undefined,
        occupation: input.occupation?.trim() || undefined,
        monthlyIncomeTarget:
          input.monthlyIncomeTarget !== undefined &&
          Number.isFinite(input.monthlyIncomeTarget) &&
          input.monthlyIncomeTarget >= 0
            ? input.monthlyIncomeTarget
            : undefined,
        payFrequency: input.payFrequency ?? 'biweekly',
        targetSavingsRate:
          input.targetSavingsRate !== undefined &&
          Number.isFinite(input.targetSavingsRate)
            ? Math.max(0, Math.min(100, input.targetSavingsRate))
            : 20,
        emergencyFundMonths:
          input.emergencyFundMonths !== undefined &&
          Number.isFinite(input.emergencyFundMonths)
            ? Math.max(0, input.emergencyFundMonths)
            : 6,
        householdSize:
          input.householdSize !== undefined &&
          Number.isFinite(input.householdSize)
            ? Math.max(1, Math.round(input.householdSize))
            : 1,
        location: input.location?.trim() || undefined,
        filingStatus: input.filingStatus,
        riskTolerance: input.riskTolerance,
        customFields: cleanCustomFields.length > 0 ? cleanCustomFields : undefined,
        bio: input.bio?.trim() || undefined,
        notes: input.notes?.trim() || undefined,
        currency: input.currency?.trim() || 'USD',
        avatarColor:
          input.avatarColor ||
          AVATAR_COLORS[currentProfiles.length % AVATAR_COLORS.length],
        pinHash: trimmedPin ? hashPin(trimmedPin) : undefined,
        createdAt: now,
        updatedAt: now,
      };

      const nextProfiles = [...currentProfiles, profile];
      profilesRef.current = nextProfiles;
      activeUsernameRef.current = profile.username;
      writeProfilesToStorage(nextProfiles);
      writeActiveUserToStorage(profile.username);

      setProfiles(nextProfiles);
      setActiveUsername(profile.username);
      setLastSavedAt(now);
      return { ok: true, profile };
    },
    []
  );

  const verifyPin = useCallback((username: string, pin: string): boolean => {
    const normalized = normalizeUsername(username);
    const found = profilesRef.current.find((p) => p.username === normalized);
    if (!found) return false;
    if (!found.pinHash) return true;
    return found.pinHash === hashPin(pin);
  }, []);

  const signIn = useCallback(
    (username: string, pin?: string): AuthActionResult => {
      const normalized = normalizeUsername(username);
      const found = profilesRef.current.find((p) => p.username === normalized);
      if (!found) {
        return { ok: false, error: `Account "@${normalized}" not found.` };
      }
      if (found.pinHash) {
        if (!pin || !pin.trim()) {
          return { ok: false, error: 'PIN is required for this account.' };
        }
        if (found.pinHash !== hashPin(pin)) {
          return { ok: false, error: 'Incorrect PIN.' };
        }
      }
      activeUsernameRef.current = found.username;
      writeActiveUserToStorage(found.username);
      setActiveUsername(found.username);
      return { ok: true, profile: found };
    },
    []
  );

  const signOut = useCallback(() => {
    activeUsernameRef.current = null;
    writeActiveUserToStorage(null);
    setActiveUsername(null);
  }, []);

  const updateProfile = useCallback(
    (updates: ProfileUpdateInput): AuthActionResult => {
      const currentActive =
        profilesRef.current.find(
          (p) => p.username === activeUsernameRef.current
        ) ?? null;
      if (!currentActive) {
        return { ok: false, error: 'No active user signed in.' };
      }
      const trimmedPin = updates.pin?.trim();
      if (trimmedPin && !/^\d{4,8}$/.test(trimmedPin)) {
        return { ok: false, error: 'PIN must be 4 to 8 digits.' };
      }
      const nextDisplayName =
        updates.displayName !== undefined
          ? updates.displayName.trim()
          : currentActive.displayName;
      if (!nextDisplayName) {
        return { ok: false, error: 'Display name cannot be empty.' };
      }

      const { pin: _pin, removePin, ...rest } = updates;
      const nextCustomFields =
        updates.customFields !== undefined
          ? updates.customFields
              .map((f) => ({
                id: f.id,
                label: f.label.trim(),
                value: f.value.trim(),
              }))
              .filter((f) => f.label && f.value)
          : currentActive.customFields;

      const now = new Date().toISOString();
      const updated: UserProfile = {
        ...currentActive,
        ...rest,
        displayName: nextDisplayName,
        email:
          updates.email !== undefined
            ? updates.email.trim() || undefined
            : currentActive.email,
        occupation:
          updates.occupation !== undefined
            ? updates.occupation.trim() || undefined
            : currentActive.occupation,
        location:
          updates.location !== undefined
            ? updates.location.trim() || undefined
            : currentActive.location,
        customFields:
          nextCustomFields && nextCustomFields.length > 0
            ? nextCustomFields
            : undefined,
        bio:
          updates.bio !== undefined
            ? updates.bio.trim() || undefined
            : currentActive.bio,
        notes:
          updates.notes !== undefined
            ? updates.notes.trim() || undefined
            : currentActive.notes,
        pinHash: removePin
          ? undefined
          : trimmedPin
          ? hashPin(trimmedPin)
          : currentActive.pinHash,
        updatedAt: now,
      };

      const nextProfiles = profilesRef.current.map((p) =>
        p.username === currentActive.username ? updated : p
      );
      profilesRef.current = nextProfiles;
      writeProfilesToStorage(nextProfiles);

      setProfiles(nextProfiles);
      setLastSavedAt(now);
      return { ok: true, profile: updated };
    },
    []
  );

  const deleteProfile = useCallback((username: string) => {
    const normalized = normalizeUsername(username);
    const nextProfiles = profilesRef.current.filter(
      (p) => p.username !== normalized
    );
    profilesRef.current = nextProfiles;
    writeProfilesToStorage(nextProfiles);
    setProfiles(nextProfiles);

    if (activeUsernameRef.current === normalized) {
      activeUsernameRef.current = null;
      writeActiveUserToStorage(null);
      setActiveUsername(null);
    }

    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.removeItem(`${DATA_STORAGE_PREFIX}${normalized}`);
      } catch {
        // Ignore storage errors
      }
    }
  }, []);

  const importAccountBundle = useCallback(
    (
      bundle: AccountTransferBundle,
      pin?: string,
      options?: { skipPinCheck?: boolean }
    ): AuthActionResult & { requiresPin?: boolean } => {
      const normalized = normalizeUsername(bundle.profile?.username ?? '');
      const displayName = (bundle.profile?.displayName ?? '').trim();
      if (normalized.length < 2 || !displayName) {
        return {
          ok: false,
          error: 'Account transfer bundle is missing a valid username or name.',
        };
      }

      const bypassPin =
        Boolean(options?.skipPinCheck) &&
        activeUsernameRef.current === normalized;

      if (bundle.profile.pinHash && !bypassPin) {
        if (!pin || !pin.trim()) {
          return {
            ok: false,
            requiresPin: true,
            error: 'PIN is required to unlock this account.',
          };
        }
        if (hashPin(pin) !== bundle.profile.pinHash) {
          return {
            ok: false,
            requiresPin: true,
            error: 'Incorrect PIN.',
          };
        }
      }

      const now = new Date().toISOString();
      const upsertedProfile: UserProfile = {
        ...bundle.profile,
        username: normalized,
        displayName,
        currency: bundle.profile.currency?.trim() || 'USD',
        createdAt: bundle.profile.createdAt || now,
        updatedAt: now,
      };

      const existingIdx = profilesRef.current.findIndex(
        (p) => p.username === normalized
      );
      const nextProfiles =
        existingIdx !== -1
          ? profilesRef.current.map((p, idx) =>
              idx === existingIdx ? upsertedProfile : p
            )
          : [...profilesRef.current, upsertedProfile];

      profilesRef.current = nextProfiles;
      activeUsernameRef.current = normalized;

      writeProfilesToStorage(nextProfiles);
      writeActiveUserToStorage(normalized);
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          window.localStorage.setItem(
            `${DATA_STORAGE_PREFIX}${normalized}`,
            JSON.stringify(bundle.data)
          );
        } catch {
          // Ignore storage errors
        }
      }

      setProfiles(nextProfiles);
      setActiveUsername(normalized);
      setDataRevision((r) => r + 1);
      setLastSavedAt(now);

      return { ok: true, profile: upsertedProfile };
    },
    []
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      profiles,
      activeUser,
      isAuthenticated: Boolean(activeUser),
      lastSavedAt,
      dataRevision,
      createProfile,
      signIn,
      signOut,
      updateProfile,
      importAccountBundle,
      deleteProfile,
      verifyPin,
    }),
    [
      profiles,
      activeUser,
      lastSavedAt,
      dataRevision,
      createProfile,
      signIn,
      signOut,
      updateProfile,
      importAccountBundle,
      deleteProfile,
      verifyPin,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
