import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { KeyRound, Wallet } from 'lucide-react';
import type { AlertNavigationTarget } from './components/AlertsPopover';
import { AuthGate } from './components/AuthGate';
import { CommandPalette } from './components/CommandPalette';
import { MobileBottomNav } from './components/MobileBottomNav';
import { QuickAddTransactionModal } from './components/QuickAddTransactionModal';
import { Sidebar } from './components/Sidebar';
import { ToastRegion, type ToastItem } from './components/Toast';
import { TopBar } from './components/TopBar';
import { AccountView } from './features/AccountView';
import { AnalyticsView } from './features/AnalyticsView';
import { GoalsHub, type GoalsHubSubTab } from './features/GoalsHub';
import { MoneyLogHub, type MoneyLogSubTab } from './features/MoneyLogHub';
import { WorksheetView } from './features/WorksheetView';
import { Dashboard } from './pages/Dashboard';
import { AuthProvider, useAuth } from './store/AuthContext';
import { FinanceProvider, useFinance } from './store/FinanceContext';
import type { ActiveTab, NewTransactionInput } from './types/finance';
import {
  decodeAccountTransferCode,
  extractTransferCodeFromHash,
  type AccountTransferBundle,
} from './utils/accountTransfer';
import {
  calculateUnifiedBudgetProgress,
  calculateUnifiedMonthSummary,
  getBudgetAlerts,
} from './utils/finance';

const THEME_STORAGE_KEY = 'budget-manager-theme';
const PRIVACY_STORAGE_KEY = 'verdeledger-privacy-mode';

const TAB_META: Record<ActiveTab, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'Home',
    subtitle: 'Your live summary across Budget Sheet, Money Log, and Balances',
  },
  sheet: {
    title: 'Budget Sheet',
    subtitle: 'Compare what you have today versus what you planned',
  },
  transactions: {
    title: 'Money Log',
    subtitle: 'Your entries, monthly spending limits, and regular bills',
  },
  goals: {
    title: 'Goals & Debts',
    subtitle: 'Savings goals, debts to pay off, and connected bank balances',
  },
  analytics: {
    title: 'Charts',
    subtitle: 'Easy-to-read charts combining your Money Log and Budget Sheet',
  },
  account: {
    title: 'My Profile',
    subtitle: 'Your personal details, cross-device login, categories & backups',
  },
};

function getInitialTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined' || !window.localStorage) return 'light';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage read errors
  }
  return 'light';
}

function getInitialPrivacy(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return window.localStorage.getItem(PRIVACY_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

interface AppShellProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  privacyMode: boolean;
  onTogglePrivacy: () => void;
  welcomeNotice: string | null;
  onConsumeWelcomeNotice: () => void;
}

function AppShell({
  theme,
  onToggleTheme,
  privacyMode,
  onTogglePrivacy,
  welcomeNotice,
  onConsumeWelcomeNotice,
}: AppShellProps) {
  const { activeUser, lastSavedAt: authLastSavedAt } = useAuth();
  const {
    state,
    accounts,
    worksheets,
    selectedMonth,
    lastSavedAt: financeLastSavedAt,
    customExpenseCategories,
    customIncomeCategories,
    currency,
    addTransaction,
  } = useFinance();

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [moneyLogSubTab, setMoneyLogSubTab] = useState<MoneyLogSubTab>('entries');
  const [goalsSubTab, setGoalsSubTab] = useState<GoalsHubSubTab>('goals');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  const pushToast = (
    message: string,
    tone: ToastItem['tone'] = 'success'
  ) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  };

  useEffect(() => {
    if (!welcomeNotice) return;
    pushToast(welcomeNotice, 'success');
    onConsumeWelcomeNotice();
  }, [welcomeNotice, onConsumeWelcomeNotice]);

  const dismissToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const handleNavigate = (tab: ActiveTab, target?: AlertNavigationTarget) => {
    if (target?.moneyLogSubTab) {
      setMoneyLogSubTab(target.moneyLogSubTab);
    }
    if (target?.goalsSubTab) {
      setGoalsSubTab(target.goalsSubTab);
    }
    setActiveTab(tab);
  };

  const unifiedSummary = useMemo(
    () => calculateUnifiedMonthSummary(state, selectedMonth),
    [state, selectedMonth]
  );

  const alertCount = useMemo(() => {
    const progress = calculateUnifiedBudgetProgress(state, selectedMonth);
    return getBudgetAlerts(progress).length;
  }, [state, selectedMonth]);

  const combinedLastSavedAt = useMemo(() => {
    if (!financeLastSavedAt) return authLastSavedAt;
    if (!authLastSavedAt) return financeLastSavedAt;
    return financeLastSavedAt >= authLastSavedAt
      ? financeLastSavedAt
      : authLastSavedAt;
  }, [financeLastSavedAt, authLastSavedAt]);

  const handleQuickAddSubmit = (input: NewTransactionInput) => {
    addTransaction(input);
    pushToast(`Saved "${input.description}"`, 'success');
  };

  const meta = TAB_META[activeTab];

  return (
    <div className="app-shell">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={(tab) => handleNavigate(tab)}
        alertCount={alertCount}
        monthlyNetCashFlow={unifiedSummary.netCashFlow}
        currency={currency}
        activeUser={activeUser}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="app-main">
        <TopBar
          title={meta.title}
          subtitle={meta.subtitle}
          theme={theme}
          privacyMode={privacyMode}
          activeUser={activeUser}
          lastSavedAt={combinedLastSavedAt}
          onToggleTheme={onToggleTheme}
          onTogglePrivacy={onTogglePrivacy}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onQuickAdd={() => setQuickAddOpen(true)}
          onNavigate={handleNavigate}
          onOpenAccount={() => handleNavigate('account')}
        />

        <main className="app-content">
          {activeTab === 'dashboard' && (
            <Dashboard
              onNavigate={handleNavigate}
              onQuickAdd={() => setQuickAddOpen(true)}
            />
          )}
          {activeTab === 'sheet' && <WorksheetView />}
          {activeTab === 'transactions' && (
            <MoneyLogHub initialSubTab={moneyLogSubTab} />
          )}
          {activeTab === 'goals' && <GoalsHub initialSubTab={goalsSubTab} />}
          {activeTab === 'analytics' && <AnalyticsView />}
          {activeTab === 'account' && <AccountView />}
        </main>
      </div>

      <CommandPalette
        open={paletteOpen}
        theme={theme}
        onClose={() => setPaletteOpen(false)}
        onNavigate={handleNavigate}
        onQuickAdd={() => setQuickAddOpen(true)}
        onToggleTheme={onToggleTheme}
        onPrintReport={() => window.print()}
      />

      <QuickAddTransactionModal
        open={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
        onSubmit={handleQuickAddSubmit}
        customExpenseCategories={customExpenseCategories}
        customIncomeCategories={customIncomeCategories}
        accounts={accounts}
        activeWorksheet={worksheets[selectedMonth]}
        currency={currency}
      />

      <ToastRegion toasts={toasts} onDismiss={dismissToast} />
      <MobileBottomNav
        activeTab={activeTab}
        onSelectTab={(tab) => handleNavigate(tab)}
      />
    </div>
  );
}

interface AppEntryProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  privacyMode: boolean;
  onTogglePrivacy: () => void;
}

function AppEntry({
  theme,
  onToggleTheme,
  privacyMode,
  onTogglePrivacy,
}: AppEntryProps) {
  const { activeUser, isAuthenticated, importAccountBundle } = useAuth();
  const [pendingHashBundle, setPendingHashBundle] =
    useState<AccountTransferBundle | null>(null);
  const [hashPin, setHashPin] = useState('');
  const [hashError, setHashError] = useState('');
  const [welcomeNotice, setWelcomeNotice] = useState<string | null>(null);

  useEffect(() => {
    const code = extractTransferCodeFromHash(window.location.hash);
    if (!code) return;

    // Immediately clean transfer payload from URL bar
    window.history.replaceState(
      null,
      '',
      window.location.pathname + window.location.search
    );

    let cancelled = false;
    void (async () => {
      const decoded = await decodeAccountTransferCode(code);
      if (cancelled) return;
      if (!decoded.ok) {
        setHashError(decoded.error);
        return;
      }

      const imported = importAccountBundle(decoded.bundle);
      if (imported.ok) {
        setWelcomeNotice(
          `Loaded @${imported.profile.username} from another device`
        );
      } else if (imported.requiresPin) {
        setPendingHashBundle(decoded.bundle);
        setHashPin('');
        setHashError('');
      } else {
        setHashError(imported.error);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [importAccountBundle]);

  const handleUnlockHashBundle = (e: FormEvent) => {
    e.preventDefault();
    if (!pendingHashBundle) return;
    setHashError('');
    const res = importAccountBundle(pendingHashBundle, hashPin);
    if (res.ok) {
      setWelcomeNotice(`Loaded @${res.profile.username} from another device`);
      setPendingHashBundle(null);
      setHashPin('');
    } else {
      setHashError(res.error);
    }
  };

  if (pendingHashBundle) {
    return (
      <div className="auth-gate">
        <div className="auth-gate-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="sidebar-logo" aria-hidden="true">
              <Wallet size={20} />
            </div>
            <div>
              <h1 style={{ fontSize: 20, fontWeight: 800 }}>
                Unlock Your Account
              </h1>
              <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                Enter the PIN for @{pendingHashBundle.profile.username} (
                {pendingHashBundle.profile.displayName}) to open your budget on this device.
              </p>
            </div>
          </div>

          <form className="form-grid" onSubmit={handleUnlockHashBundle}>
            <div>
              <label className="field-label" htmlFor="hash-unlock-pin">
                Account PIN
              </label>
              <input
                id="hash-unlock-pin"
                type="password"
                inputMode="numeric"
                className="input"
                placeholder="4-8 digit PIN"
                value={hashPin}
                onChange={(e) => setHashPin(e.target.value)}
                autoFocus
                required
              />
            </div>

            {hashError && <p className="form-error">{hashError}</p>}

            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setPendingHashBundle(null);
                  setHashError('');
                }}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>
                <KeyRound size={16} />
                <span>Unlock &amp; Log In</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !activeUser) {
    return (
      <AuthGate
        theme={theme}
        onToggleTheme={onToggleTheme}
        initialNotice={hashError}
      />
    );
  }

  return (
    <FinanceProvider username={activeUser.username}>
      <AppShell
        theme={theme}
        onToggleTheme={onToggleTheme}
        privacyMode={privacyMode}
        onTogglePrivacy={onTogglePrivacy}
        welcomeNotice={welcomeNotice}
        onConsumeWelcomeNotice={() => setWelcomeNotice(null)}
      />
    </FinanceProvider>
  );
}

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  const [privacyMode, setPrivacyMode] = useState<boolean>(getInitialPrivacy);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage write errors
    }
  }, [theme]);

  useEffect(() => {
    if (privacyMode) {
      document.documentElement.setAttribute('data-privacy', 'true');
    } else {
      document.documentElement.removeAttribute('data-privacy');
    }
    try {
      window.localStorage.setItem(PRIVACY_STORAGE_KEY, String(privacyMode));
    } catch {
      // Ignore storage write errors
    }
  }, [privacyMode]);

  const toggleTheme = () =>
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));

  const togglePrivacy = () => setPrivacyMode((prev) => !prev);

  return (
    <AuthProvider>
      <AppEntry
        theme={theme}
        onToggleTheme={toggleTheme}
        privacyMode={privacyMode}
        onTogglePrivacy={togglePrivacy}
      />
    </AuthProvider>
  );
}

export default App;
