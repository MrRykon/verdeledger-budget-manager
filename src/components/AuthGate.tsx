import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Cloud,
  KeyRound,
  Lock,
  LogIn,
  Moon,
  Smartphone,
  Sun,
  Upload,
  UserPlus,
  Wallet,
} from 'lucide-react';
import { normalizeUsername, useAuth } from '../store/AuthContext';
import { useCloudSync } from '../store/CloudSyncContext';
import {
  decodeAccountTransferCode,
  type AccountTransferBundle,
} from '../utils/accountTransfer';
import { Badge } from './Badge';

interface AuthGateProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  initialNotice?: string;
}

const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY'];

export function AuthGate({
  theme,
  onToggleTheme,
  initialNotice = '',
}: AuthGateProps) {
  const { profiles, createProfile, signIn, importAccountBundle } = useAuth();
  const { connectWithToken, connectFromPairInput } = useCloudSync();

  const [mode, setMode] = useState<'create' | 'signin'>(
    profiles.length > 0 ? 'signin' : 'create'
  );

  // Create profile state (3 simple primary fields + optional drawer)
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [showOptional, setShowOptional] = useState(false);
  const [email, setEmail] = useState('');
  const [monthlyIncomeTarget, setMonthlyIncomeTarget] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState(initialNotice);

  // Local profile quick sign-in & manual Username + PIN form
  const [selectedUsername, setSelectedUsername] = useState<string | null>(null);
  const [selectedPin, setSelectedPin] = useState('');
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPin, setLoginPin] = useState('');
  const [loginInfo, setLoginInfo] = useState('');

  // Live Cloud Sync login state
  const [cloudInput, setCloudInput] = useState('');
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudError, setCloudError] = useState('');
  const [pendingCloudInput, setPendingCloudInput] = useState<string | null>(
    null
  );
  const [cloudPin, setCloudPin] = useState('');

  // One-time Cross-device transfer state (Sync Code / Phone Link / Account JSON File)
  const [transferInput, setTransferInput] = useState('');
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferError, setTransferError] = useState('');
  const [pendingTransferBundle, setPendingTransferBundle] =
    useState<AccountTransferBundle | null>(null);
  const [transferPin, setTransferPin] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const normalizedPreview = normalizeUsername(username);

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const parsedIncome = monthlyIncomeTarget.trim()
      ? Number(monthlyIncomeTarget)
      : undefined;
    if (
      parsedIncome !== undefined &&
      (!Number.isFinite(parsedIncome) || parsedIncome < 0)
    ) {
      setError('Monthly income must be a valid number (0 or more).');
      return;
    }

    const res = createProfile({
      username,
      displayName,
      email: email.trim() || undefined,
      currency,
      monthlyIncomeTarget: parsedIncome,
      pin: pin.trim() || undefined,
    });
    if (!res.ok) {
      setError(res.error);
    }
  };

  const handleProfileClick = (targetUsername: string, hasPin: boolean) => {
    setError('');
    setLoginInfo('');
    if (!hasPin) {
      const res = signIn(targetUsername);
      if (!res.ok) setError(res.error);
      return;
    }
    setSelectedUsername(targetUsername);
    setSelectedPin('');
  };

  const handleSelectedPinSignIn = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedUsername) return;
    setError('');
    const res = signIn(selectedUsername, selectedPin);
    if (!res.ok) {
      setError(res.error);
    }
  };

  const handleManualLogIn = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoginInfo('');
    const normalized = normalizeUsername(loginUsername);
    if (!normalized) {
      setError('Please enter your username.');
      return;
    }

    const existsLocally = profiles.some((p) => p.username === normalized);
    if (!existsLocally) {
      setLoginInfo(
        `We couldn't find "@${normalized}" on this device yet. Your budget stays private on the device where you made it — use "Log In with Live Cloud Sync" or "Log In from Your PC / Another Device" below to bring your account here.`
      );
      return;
    }

    const res = signIn(normalized, loginPin);
    if (!res.ok) {
      setError(res.error);
    }
  };

  const runCloudLogin = async (raw: string, enteredPin?: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      setCloudError(
        'Paste your GitHub Sync Token or Pairing Link (VLC1:... / #cloudpair=...).'
      );
      return;
    }
    setCloudError('');
    setCloudBusy(true);
    try {
      const isPairPayload =
        trimmed.startsWith('VLC1:') ||
        trimmed.includes('#cloudpair=') ||
        trimmed.includes('cloudpair=');
      const res = isPairPayload
        ? await connectFromPairInput(trimmed, enteredPin)
        : await connectWithToken(trimmed, enteredPin);

      if (!res.ok) {
        if (res.requiresPin) {
          setPendingCloudInput(trimmed);
          setCloudPin('');
          setCloudError(enteredPin ? res.error : '');
        } else {
          setCloudError(res.error);
        }
      }
    } finally {
      setCloudBusy(false);
    }
  };

  const handleCloudSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await runCloudLogin(cloudInput);
  };

  const handleUnlockCloud = async (e: FormEvent) => {
    e.preventDefault();
    if (!pendingCloudInput) return;
    await runCloudLogin(pendingCloudInput, cloudPin);
  };

  const processTransferPayload = async (rawPayload: string) => {
    setTransferError('');
    setTransferBusy(true);
    try {
      const decoded = await decodeAccountTransferCode(rawPayload);
      if (!decoded.ok) {
        setTransferError(decoded.error);
        return;
      }

      const imported = importAccountBundle(decoded.bundle);
      if (!imported.ok) {
        if (imported.requiresPin) {
          setPendingTransferBundle(decoded.bundle);
          setTransferPin('');
        } else {
          setTransferError(imported.error);
        }
      }
    } finally {
      setTransferBusy(false);
    }
  };

  const handleTransferSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!transferInput.trim()) {
      setTransferError('Paste a Sync Code (VL1:...) or Phone Login Link first.');
      return;
    }
    await processTransferPayload(transferInput);
  };

  const handleTransferFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      await processTransferPayload(text);
    } catch {
      setTransferError('Could not read that account file.');
    }
  };

  const handleUnlockTransferBundle = (e: FormEvent) => {
    e.preventDefault();
    if (!pendingTransferBundle) return;
    setTransferError('');
    const res = importAccountBundle(pendingTransferBundle, transferPin);
    if (!res.ok) {
      setTransferError(res.error);
    }
  };

  return (
    <div className="auth-gate">
      <div className="auth-gate-card">
        <div className="auth-gate-top">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="sidebar-logo" aria-hidden="true">
              <Wallet size={20} />
            </div>
            <div>
              <h1 style={{ fontSize: 21, fontWeight: 800 }}>VerdeLedger</h1>
              <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                Simple personal budget &amp; money tracker
              </p>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onToggleTheme}
            aria-label={
              theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
            }
          >
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </div>

        {/* Always show both Log In and Create Account tabs on every device */}
        <div className="auth-tabs" role="tablist" aria-label="Account access">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signin'}
            className={`auth-tab-btn ${mode === 'signin' ? 'active' : ''}`}
            onClick={() => {
              setMode('signin');
              setError('');
              setLoginInfo('');
              setCloudError('');
              setTransferError('');
            }}
          >
            Log In{profiles.length > 0 ? ` (${profiles.length})` : ''}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'create'}
            className={`auth-tab-btn ${mode === 'create' ? 'active' : ''}`}
            onClick={() => {
              setMode('create');
              setSelectedUsername(null);
              setError('');
              setLoginInfo('');
              setCloudError('');
              setTransferError('');
            }}
          >
            Create Account
          </button>
        </div>

        {mode === 'signin' ? (
          <div className="form-grid">
            {profiles.length > 0 && (
              <>
                <div>
                  <h2 style={{ fontSize: 18, fontWeight: 700 }}>
                    Saved on This Device
                  </h2>
                  <p style={{ fontSize: 14, color: 'var(--text-muted)', marginTop: 2 }}>
                    Click your name below to open your budget.
                  </p>
                </div>

                <div className="auth-profile-list">
                  {profiles.map((profile) => {
                    const initial = (profile.displayName || profile.username)
                      .charAt(0)
                      .toUpperCase();
                    return (
                      <button
                        key={profile.username}
                        type="button"
                        className="auth-profile-btn"
                        onClick={() =>
                          handleProfileClick(
                            profile.username,
                            Boolean(profile.pinHash)
                          )
                        }
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                          <span
                            className="user-avatar"
                            style={{
                              backgroundColor: profile.avatarColor || 'var(--primary)',
                            }}
                          >
                            {initial}
                          </span>
                          <div>
                            <div style={{ fontWeight: 700, fontSize: 15 }}>
                              {profile.displayName}
                            </div>
                            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                              @{profile.username} &middot; {profile.currency}
                            </div>
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          {profile.pinHash && (
                            <Badge tone="neutral">
                              <Lock size={11} />
                              PIN
                            </Badge>
                          )}
                          <span
                            style={{
                              fontSize: 13,
                              fontWeight: 600,
                              color: 'var(--primary)',
                            }}
                          >
                            Open
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {selectedUsername && (
                  <form
                    className="feature-form-card"
                    onSubmit={handleSelectedPinSignIn}
                  >
                    <label className="field-label" htmlFor="auth-signin-pin">
                      Enter PIN for @{selectedUsername}
                    </label>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input
                        id="auth-signin-pin"
                        type="password"
                        inputMode="numeric"
                        placeholder="4-8 digit PIN"
                        className="input"
                        value={selectedPin}
                        onChange={(e) => setSelectedPin(e.target.value)}
                        autoFocus
                        required
                      />
                      <button type="submit" className="btn btn-primary">
                        Unlock
                      </button>
                    </div>
                  </form>
                )}

                <div className="auth-divider">or log in with username</div>
              </>
            )}

            <form className="form-grid" onSubmit={handleManualLogIn}>
              {profiles.length === 0 && (
                <div>
                  <h2 style={{ fontSize: 18, fontWeight: 700 }}>
                    Log In to Your Account
                  </h2>
                  <p style={{ fontSize: 14, color: 'var(--text-muted)', marginTop: 2 }}>
                    Enter your username, or connect with Live Cloud Sync from your PC below.
                  </p>
                </div>
              )}

              <div className="form-row-2">
                <div>
                  <label className="field-label" htmlFor="auth-login-username">
                    Username
                  </label>
                  <input
                    id="auth-login-username"
                    type="text"
                    className="input"
                    placeholder="e.g., alex"
                    value={loginUsername}
                    onChange={(e) => setLoginUsername(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="auth-login-pin">
                    PIN (if set)
                  </label>
                  <input
                    id="auth-login-pin"
                    type="password"
                    inputMode="numeric"
                    className="input"
                    placeholder="Leave blank if none"
                    value={loginPin}
                    onChange={(e) => setLoginPin(e.target.value)}
                  />
                </div>
              </div>

              <button type="submit" className="btn btn-secondary">
                <LogIn size={16} />
                <span>Log In</span>
              </button>

              {loginInfo && <p className="form-notice">{loginInfo}</p>}
              {error && <p className="form-error">{error}</p>}
            </form>

            {/* Live Two-Way Cloud Sync Login (PC <-> Phone) */}
            <div className="auth-transfer-box">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Cloud
                  size={17}
                  style={{ color: 'var(--primary)', flexShrink: 0 }}
                />
                <strong style={{ fontSize: 14 }}>
                  Log In with Live Cloud Sync (PC &harr; Phone)
                </strong>
              </div>
              <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                Paste your GitHub Sync Token or Pairing Link from <strong>My Profile</strong> on your PC to load your account and keep both devices synced automatically.
              </p>

              {pendingCloudInput ? (
                <form className="form-grid" onSubmit={handleUnlockCloud}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      fontSize: 13,
                      fontWeight: 600,
                    }}
                  >
                    <KeyRound size={15} style={{ color: 'var(--primary)' }} />
                    <span>Enter your Account PIN to finish connecting</span>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      id="auth-cloud-unlock-pin"
                      type="password"
                      inputMode="numeric"
                      className="input"
                      placeholder="4-8 digit PIN"
                      value={cloudPin}
                      onChange={(e) => setCloudPin(e.target.value)}
                      autoFocus
                      required
                    />
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={cloudBusy}
                    >
                      {cloudBusy ? 'Unlocking...' : 'Unlock & Connect'}
                    </button>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ justifySelf: 'start' }}
                    onClick={() => {
                      setPendingCloudInput(null);
                      setCloudError('');
                    }}
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <form className="form-grid" onSubmit={handleCloudSubmit}>
                  <div>
                    <label className="field-label" htmlFor="auth-cloud-input">
                      GitHub Sync Token or Pairing Link (VLC1:...)
                    </label>
                    <input
                      id="auth-cloud-input"
                      type="password"
                      className="input"
                      placeholder="Paste token (ghp_...) or VLC1:... pairing link"
                      value={cloudInput}
                      onChange={(e) => setCloudInput(e.target.value)}
                    />
                  </div>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={cloudBusy}
                  >
                    <Cloud size={15} />
                    <span>
                      {cloudBusy ? 'Connecting...' : 'Connect & Log In'}
                    </span>
                  </button>
                </form>
              )}

              {cloudError && <p className="form-error">{cloudError}</p>}
            </div>

            {/* One-Time Transfer (No Token): Sync Code VL1: / File .json */}
            <div className="auth-transfer-box">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Smartphone
                  size={17}
                  style={{ color: 'var(--primary)', flexShrink: 0 }}
                />
                <strong style={{ fontSize: 14 }}>
                  Log In from Your PC / Another Device (One-Time)
                </strong>
              </div>
              <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                Paste a one-time Sync Code (<code>VL1:...</code>), Phone Login Link, or upload an Account File (<code>.json</code>).
              </p>

              {pendingTransferBundle ? (
                <form className="form-grid" onSubmit={handleUnlockTransferBundle}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      fontSize: 13,
                      fontWeight: 600,
                    }}
                  >
                    <KeyRound size={15} style={{ color: 'var(--primary)' }} />
                    <span>
                      Enter PIN to Unlock @{pendingTransferBundle.profile.username}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      id="auth-transfer-unlock-pin"
                      type="password"
                      inputMode="numeric"
                      className="input"
                      placeholder="4-8 digit PIN"
                      value={transferPin}
                      onChange={(e) => setTransferPin(e.target.value)}
                      autoFocus
                      required
                    />
                    <button type="submit" className="btn btn-primary">
                      Unlock &amp; Log In
                    </button>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ justifySelf: 'start' }}
                    onClick={() => {
                      setPendingTransferBundle(null);
                      setTransferError('');
                    }}
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <form className="form-grid" onSubmit={handleTransferSubmit}>
                  <div>
                    <label
                      className="field-label"
                      htmlFor="auth-transfer-input"
                    >
                      Sync Code (VL1:...) or Phone Login Link
                    </label>
                    <input
                      id="auth-transfer-input"
                      type="text"
                      className="input"
                      placeholder="Paste VL1:... code or https://...#transfer=..."
                      value={transferInput}
                      onChange={(e) => setTransferInput(e.target.value)}
                    />
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={transferBusy}
                      style={{ flex: 1 }}
                    >
                      <span>
                        {transferBusy
                          ? 'Loading Account...'
                          : 'Log In & Load My Data'}
                      </span>
                    </button>

                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={transferBusy}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Upload size={15} />
                      <span>Upload Account File (.json)</span>
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".json,application/json"
                      className="sr-only"
                      onChange={handleTransferFileChange}
                      aria-label="Upload Account File"
                    />
                  </div>
                </form>
              )}

              {transferError && <p className="form-error">{transferError}</p>}
            </div>
          </div>
        ) : (
          <form className="form-grid" onSubmit={handleCreate}>
            <div>
              <h2 style={{ fontSize: 18, fontWeight: 700 }}>Get started in seconds</h2>
              <p style={{ fontSize: 14, color: 'var(--text-muted)', marginTop: 2 }}>
                Tell us your name to create a clean, private space for your money.
              </p>
            </div>

            <div>
              <label className="field-label" htmlFor="auth-display-name">
                Your Name
              </label>
              <input
                id="auth-display-name"
                type="text"
                className="input"
                placeholder="e.g., Alex Morgan"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
              />
            </div>

            <div className="form-row-2">
              <div>
                <label className="field-label" htmlFor="auth-username">
                  Pick a Username
                </label>
                <input
                  id="auth-username"
                  type="text"
                  className="input"
                  placeholder="e.g., alex"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
                {username.trim() && (
                  <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Saved as @{normalizedPreview || '...'}
                  </span>
                )}
              </div>

              <div>
                <label className="field-label" htmlFor="auth-currency">
                  Currency
                </label>
                <select
                  id="auth-currency"
                  className="select"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                >
                  {CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ paddingLeft: 4, paddingRight: 8 }}
                onClick={() => setShowOptional((prev) => !prev)}
                aria-expanded={showOptional}
              >
                {showOptional ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                <span>Add more details (optional)</span>
              </button>

              {showOptional && (
                <div
                  className="form-grid"
                  style={{
                    marginTop: 10,
                    padding: 14,
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: 'var(--surface-elevated)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div>
                    <label className="field-label" htmlFor="auth-email">
                      Email (optional)
                    </label>
                    <input
                      id="auth-email"
                      type="email"
                      className="input"
                      placeholder="alex@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>

                  <div className="form-row-2">
                    <div>
                      <label className="field-label" htmlFor="auth-income">
                        Monthly Income (optional)
                      </label>
                      <input
                        id="auth-income"
                        type="number"
                        min="0"
                        step="0.01"
                        className="input"
                        placeholder="e.g., 4000"
                        value={monthlyIncomeTarget}
                        onChange={(e) => setMonthlyIncomeTarget(e.target.value)}
                      />
                    </div>

                    <div>
                      <label className="field-label" htmlFor="auth-pin">
                        4-Digit PIN (optional)
                      </label>
                      <input
                        id="auth-pin"
                        type="password"
                        inputMode="numeric"
                        className="input"
                        placeholder="Leave blank for no PIN"
                        value={pin}
                        onChange={(e) => setPin(e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {error && <p className="form-error">{error}</p>}

            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%', padding: '12px 16px', fontSize: 15 }}
            >
              <UserPlus size={17} />
              <span>Start My Budget</span>
            </button>
          </form>
        )}

        <p style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'center' }}>
          Everything stays private on your device. Turn on Live Cloud Sync in My Profile anytime to auto-sync PC &amp; Phone.
        </p>
      </div>
    </div>
  );
}
