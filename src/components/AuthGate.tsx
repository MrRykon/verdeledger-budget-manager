import { useState, type FormEvent } from 'react';
import { ChevronDown, ChevronUp, Lock, Moon, Sun, UserPlus, Wallet } from 'lucide-react';
import { normalizeUsername, useAuth } from '../store/AuthContext';
import { Badge } from './Badge';

interface AuthGateProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY'];

export function AuthGate({ theme, onToggleTheme }: AuthGateProps) {
  const { profiles, createProfile, signIn } = useAuth();
  const [mode, setMode] = useState<'create' | 'signin'>(
    profiles.length > 0 ? 'signin' : 'create'
  );

  // Create profile state (3 simple required/primary fields + optional drawer)
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [showOptional, setShowOptional] = useState(false);
  const [email, setEmail] = useState('');
  const [monthlyIncomeTarget, setMonthlyIncomeTarget] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  // Sign-in state
  const [selectedUsername, setSelectedUsername] = useState<string | null>(null);
  const [signInPin, setSignInPin] = useState('');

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
    if (!hasPin) {
      const res = signIn(targetUsername);
      if (!res.ok) setError(res.error);
      return;
    }
    setSelectedUsername(targetUsername);
    setSignInPin('');
  };

  const handlePinSignIn = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedUsername) return;
    setError('');
    const res = signIn(selectedUsername, signInPin);
    if (!res.ok) {
      setError(res.error);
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

        {profiles.length > 0 && (
          <div className="auth-tabs" role="tablist" aria-label="Account access">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signin'}
              className={`auth-tab-btn ${mode === 'signin' ? 'active' : ''}`}
              onClick={() => {
                setMode('signin');
                setError('');
              }}
            >
              Sign In ({profiles.length})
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
              }}
            >
              Create New Account
            </button>
          </div>
        )}

        {mode === 'signin' && profiles.length > 0 ? (
          <div className="form-grid">
            <div>
              <h2 style={{ fontSize: 18, fontWeight: 700 }}>Welcome back</h2>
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
                      handleProfileClick(profile.username, Boolean(profile.pinHash))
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
                      <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--primary)' }}>
                        Open
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {selectedUsername && (
              <form className="feature-form-card" onSubmit={handlePinSignIn}>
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
                    value={signInPin}
                    onChange={(e) => setSignInPin(e.target.value)}
                    autoFocus
                    required
                  />
                  <button type="submit" className="btn btn-primary">
                    Unlock
                  </button>
                </div>
              </form>
            )}

            {error && <p className="form-error">{error}</p>}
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
          Everything stays private on this device. No sign-up fees, no fake sample numbers.
        </p>
      </div>
    </div>
  );
}
