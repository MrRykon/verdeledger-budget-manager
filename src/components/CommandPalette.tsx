import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  FileSpreadsheet,
  Home,
  Moon,
  Plus,
  Printer,
  ReceiptText,
  Search,
  Sun,
  Target,
  UserCircle2,
} from 'lucide-react';
import { useFinance } from '../store/FinanceContext';
import type { ActiveTab } from '../types/finance';
import { formatCurrency, formatDate } from '../utils/format';
import type { AlertNavigationTarget } from './AlertsPopover';

interface CommandPaletteProps {
  open: boolean;
  theme: 'light' | 'dark';
  onClose: () => void;
  onNavigate: (tab: ActiveTab, target?: AlertNavigationTarget) => void;
  onQuickAdd: () => void;
  onToggleTheme: () => void;
  onPrintReport: () => void;
}

interface PaletteEntry {
  id: string;
  group: string;
  title: string;
  subtitle?: string;
  action: () => void;
}

export function CommandPalette({
  open,
  theme,
  onClose,
  onNavigate,
  onQuickAdd,
  onToggleTheme,
  onPrintReport,
}: CommandPaletteProps) {
  const { transactions, accounts, budgets, goals, debts, recurring, currency } =
    useFinance();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 10);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open, onClose]);

  const allEntries = useMemo<PaletteEntry[]>(() => {
    const quickActions: PaletteEntry[] = [
      {
        id: 'act-quick-add',
        group: 'Quick Actions',
        title: 'Add Money In or Out',
        subtitle: 'Record a new expense or income',
        action: () => {
          onClose();
          onQuickAdd();
        },
      },
      {
        id: 'act-theme',
        group: 'Quick Actions',
        title:
          theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        subtitle: 'Change screen colors',
        action: () => {
          onToggleTheme();
          onClose();
        },
      },
      {
        id: 'act-print',
        group: 'Quick Actions',
        title: 'Print / Save PDF Summary',
        subtitle: 'Print this page or save as PDF',
        action: () => {
          onClose();
          onPrintReport();
        },
      },
      {
        id: 'nav-dashboard',
        group: 'Pages',
        title: 'Home',
        action: () => {
          onNavigate('dashboard');
          onClose();
        },
      },
      {
        id: 'nav-sheet',
        group: 'Pages',
        title: 'Budget Sheet',
        subtitle: 'Compare Today vs. Planned income, expenses & daily pay',
        action: () => {
          onNavigate('sheet');
          onClose();
        },
      },
      {
        id: 'nav-transactions',
        group: 'Pages',
        title: 'Money Log',
        subtitle: 'All entries, monthly limits, and regular bills',
        action: () => {
          onNavigate('transactions', { moneyLogSubTab: 'entries' });
          onClose();
        },
      },
      {
        id: 'nav-goals',
        group: 'Pages',
        title: 'Goals & Debts',
        subtitle: 'Savings goals, debts, and account balances',
        action: () => {
          onNavigate('goals', { goalsSubTab: 'goals' });
          onClose();
        },
      },
      {
        id: 'nav-analytics',
        group: 'Pages',
        title: 'Charts',
        subtitle: 'Where your money went and monthly trends',
        action: () => {
          onNavigate('analytics');
          onClose();
        },
      },
      {
        id: 'nav-account',
        group: 'Pages',
        title: 'My Profile',
        subtitle: 'Your name, categories, backups & settings',
        action: () => {
          onNavigate('account');
          onClose();
        },
      },
    ];

    const txEntries: PaletteEntry[] = transactions.slice(0, 40).map((tx) => ({
      id: `tx-${tx.id}`,
      group: 'Money Log',
      title: tx.merchantName || tx.description,
      subtitle: `${tx.category} · ${formatDate(tx.date)} · ${
        tx.type === 'income' ? '+' : '-'
      }${formatCurrency(tx.amount, currency)}`,
      action: () => {
        onNavigate('transactions', { moneyLogSubTab: 'entries' });
        onClose();
      },
    }));

    const accountEntries: PaletteEntry[] = accounts.map((acc) => ({
      id: `acc-${acc.id}`,
      group: 'Balances',
      title: acc.name,
      subtitle: `${formatCurrency(acc.balance, acc.currency || currency)}`,
      action: () => {
        onNavigate('goals', { goalsSubTab: 'balances' });
        onClose();
      },
    }));

    const budgetEntries: PaletteEntry[] = budgets.map((b) => ({
      id: `bud-${b.id}`,
      group: 'Monthly Limits',
      title: `${b.category} Limit`,
      subtitle: `${formatCurrency(b.limit, currency)} per month`,
      action: () => {
        onNavigate('transactions', { moneyLogSubTab: 'limits' });
        onClose();
      },
    }));

    const goalEntries: PaletteEntry[] = goals.map((g) => ({
      id: `goal-${g.id}`,
      group: 'Savings Goals',
      title: g.name,
      subtitle: `${formatCurrency(g.currentAmount, currency)} of ${formatCurrency(
        g.targetAmount,
        currency
      )}`,
      action: () => {
        onNavigate('goals', { goalsSubTab: 'goals' });
        onClose();
      },
    }));

    const debtEntries: PaletteEntry[] = debts.map((d) => ({
      id: `debt-${d.id}`,
      group: 'Debts',
      title: d.name,
      subtitle: `${formatCurrency(d.balance, currency)} · ${d.apr}% interest`,
      action: () => {
        onNavigate('goals', { goalsSubTab: 'debts' });
        onClose();
      },
    }));

    const recurringEntries: PaletteEntry[] = recurring.map((r) => ({
      id: `rec-${r.id}`,
      group: 'Regular Bills',
      title: r.name,
      subtitle: `${r.frequency} · ${formatCurrency(r.amount, currency)}`,
      action: () => {
        onNavigate('transactions', { moneyLogSubTab: 'bills' });
        onClose();
      },
    }));

    return [
      ...quickActions,
      ...accountEntries,
      ...txEntries,
      ...budgetEntries,
      ...goalEntries,
      ...debtEntries,
      ...recurringEntries,
    ];
  }, [
    transactions,
    accounts,
    budgets,
    goals,
    debts,
    recurring,
    currency,
    theme,
    onClose,
    onNavigate,
    onQuickAdd,
    onToggleTheme,
    onPrintReport,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allEntries.slice(0, 10);
    return allEntries
      .filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          (item.subtitle ?? '').toLowerCase().includes(q) ||
          item.group.toLowerCase().includes(q)
      )
      .slice(0, 18);
  }, [allEntries, query]);

  const grouped = useMemo(() => {
    const map = new Map<string, PaletteEntry[]>();
    for (const entry of filtered) {
      const list = map.get(entry.group) ?? [];
      list.push(entry);
      map.set(entry.group, list);
    }
    return Array.from(map.entries());
  }, [filtered]);

  if (!open) return null;

  const getGroupIcon = (id: string) => {
    if (id === 'act-quick-add') return <Plus size={15} />;
    if (id === 'act-theme')
      return theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />;
    if (id === 'act-print') return <Printer size={15} />;
    if (id === 'nav-dashboard') return <Home size={15} />;
    if (id === 'nav-sheet') return <FileSpreadsheet size={15} />;
    if (id === 'nav-transactions') return <ReceiptText size={15} />;
    if (id === 'nav-goals') return <Target size={15} />;
    if (id === 'nav-analytics') return <BarChart3 size={15} />;
    if (id === 'nav-account') return <UserCircle2 size={15} />;
    return <ArrowRight size={15} />;
  };

  return (
    <div
      className="cmd-palette-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Quick jump search"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cmd-palette">
        <div className="cmd-input-row">
          <Search size={17} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          <input
            ref={inputRef}
            type="text"
            className="cmd-input"
            placeholder="Search or jump to a page..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Quick jump search"
          />
          <span className="cmd-kbd">ESC</span>
        </div>

        <div className="cmd-results">
          {grouped.length === 0 ? (
            <div className="empty-state" style={{ padding: '24px 12px' }}>
              Nothing matched your search.
            </div>
          ) : (
            grouped.map(([groupName, entries]) => (
              <div key={groupName}>
                <div className="cmd-group-label">{groupName}</div>
                {entries.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className="cmd-item"
                    onClick={entry.action}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        minWidth: 0,
                      }}
                    >
                      <span style={{ color: 'var(--primary)', flexShrink: 0 }}>
                        {getGroupIcon(entry.id)}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontWeight: 600,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {entry.title}
                        </div>
                        {entry.subtitle && (
                          <div
                            style={{
                              fontSize: 12,
                              color: 'var(--text-muted)',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {entry.subtitle}
                          </div>
                        )}
                      </div>
                    </div>
                    <ArrowRight
                      size={14}
                      style={{ color: 'var(--text-muted)', flexShrink: 0 }}
                    />
                  </button>
                ))}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
