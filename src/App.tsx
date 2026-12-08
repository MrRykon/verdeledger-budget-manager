import { useEffect, useMemo, useState } from 'react';
import type { AlertNavigationTarget } from './components/AlertsPopover';
import { AuthGate } from './components/AuthGate';
import { CommandPalette } from './components/CommandPalette';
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
  calculateUnifiedBudgetProgress,
  calculateUnifiedMonthSummary,
  getBudgetAlerts,
} from './utils/finance';

const THEME_STORAGE_KEY = 'budget-manager-theme';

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
    subtitle: 'Your personal details, categories, backups, and settings',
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

interface AppShellProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

function AppShell({ theme, onToggleTheme }: AppShellProps) {
  const { activeUser, lastSavedAt: authLastSavedAt } = useAuth();
  const {
    state,
    accounts,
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
          activeUser={activeUser}
          lastSavedAt={combinedLastSavedAt}
          onToggleTheme={onToggleTheme}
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
      />

      <ToastRegion toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

function AppEntry({ theme, onToggleTheme }: AppShellProps) {
  const { activeUser, isAuthenticated } = useAuth();

  if (!isAuthenticated || !activeUser) {
    return <AuthGate theme={theme} onToggleTheme={onToggleTheme} />;
  }

  return (
    <FinanceProvider username={activeUser.username}>
      <AppShell theme={theme} onToggleTheme={onToggleTheme} />
    </FinanceProvider>
  );
}

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage write errors
    }
  }, [theme]);

  const toggleTheme = () =>
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));

  return (
    <AuthProvider>
      <AppEntry theme={theme} onToggleTheme={toggleTheme} />
    </AuthProvider>
  );
}

export default App;
