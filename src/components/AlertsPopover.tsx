import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Target,
} from 'lucide-react';
import type { GoalsHubSubTab } from '../features/GoalsHub';
import type { MoneyLogSubTab } from '../features/MoneyLogHub';
import { useFinance } from '../store/FinanceContext';
import type { ActiveTab } from '../types/finance';
import {
  calculateGoalProgress,
  calculateNetWorth,
  calculateUnifiedBudgetProgress,
  getBudgetAlerts,
} from '../utils/finance';
import { formatCurrency, formatDate, getTodayISO } from '../utils/format';
import { Badge } from './Badge';

export interface AlertNavigationTarget {
  moneyLogSubTab?: MoneyLogSubTab;
  goalsSubTab?: GoalsHubSubTab;
}

interface AlertsPopoverProps {
  onNavigate: (tab: ActiveTab, target?: AlertNavigationTarget) => void;
}

interface ActionableAlert {
  id: string;
  severity: 'danger' | 'warning' | 'info';
  title: string;
  detail: string;
  tab: ActiveTab;
  target?: AlertNavigationTarget;
  kind: 'budget' | 'recurring' | 'credit' | 'goal';
}

export function AlertsPopover({ onNavigate }: AlertsPopoverProps) {
  const { state, selectedMonth, recurring, accounts, debts, goals, currency } =
    useFinance();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const alerts = useMemo<ActionableAlert[]>(() => {
    const list: ActionableAlert[] = [];

    // 1. Over-limit & near-limit monthly budgets (includes Budget Sheet + Money Log)
    const budgetAlerts = getBudgetAlerts(
      calculateUnifiedBudgetProgress(state, selectedMonth)
    );
    for (const item of budgetAlerts) {
      list.push({
        id: `bud-${item.budget.id}`,
        severity: item.status === 'exceeded' ? 'danger' : 'warning',
        title:
          item.status === 'exceeded'
            ? `${item.budget.category} is over your monthly limit`
            : `${item.budget.category} is getting close to your limit`,
        detail: `${formatCurrency(item.spent, currency)} spent of ${formatCurrency(
          item.budget.limit,
          currency
        )} (${item.percentage.toFixed(0)}%)`,
        tab: 'transactions',
        target: { moneyLogSubTab: 'limits' },
        kind: 'budget',
      });
    }

    // 2. Regular bills due within 7 days (or past due)
    const today = new Date();
    const cutoff = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + 7
    );
    const cutoffISO = getTodayISO(cutoff);

    for (const item of recurring) {
      if (!item.isActive || item.type !== 'expense' || !item.nextDueDate) continue;
      if (item.nextDueDate <= cutoffISO) {
        list.push({
          id: `rec-${item.id}`,
          severity: item.nextDueDate < getTodayISO(today) ? 'danger' : 'warning',
          title: `Bill due soon: ${item.name}`,
          detail: `${formatCurrency(item.amount, currency)} due ${formatDate(
            item.nextDueDate
          )}`,
          tab: 'transactions',
          target: { moneyLogSubTab: 'bills' },
          kind: 'recurring',
        });
      }
    }

    // 3. High credit card balances (> 30% of limit)
    const nw = calculateNetWorth(accounts, debts);
    if (nw.totalCreditLimit > 0 && nw.creditUtilization > 30) {
      list.push({
        id: 'credit-util',
        severity: nw.creditUtilization >= 50 ? 'danger' : 'warning',
        title: `Credit cards are at ${nw.creditUtilization.toFixed(0)}% of your limit`,
        detail: `${formatCurrency(nw.totalCreditBalance, currency)} used of ${formatCurrency(
          nw.totalCreditLimit,
          currency
        )} total limit`,
        tab: 'goals',
        target: { goalsSubTab: 'balances' },
        kind: 'credit',
      });
    }

    // 4. Savings goals due soon or past target date
    for (const goal of goals) {
      const gp = calculateGoalProgress(goal, today);
      if (gp.isCompleted || gp.daysRemaining === null) continue;
      if (gp.daysRemaining <= 7) {
        list.push({
          id: `goal-${goal.id}`,
          severity: gp.daysRemaining < 0 ? 'danger' : 'info',
          title:
            gp.daysRemaining < 0
              ? `Goal date passed: ${goal.name}`
              : `Goal date coming up: ${goal.name}`,
          detail: `${formatCurrency(gp.remaining, currency)} left to save`,
          tab: 'goals',
          target: { goalsSubTab: 'goals' },
          kind: 'goal',
        });
      }
    }

    return list;
  }, [state, selectedMonth, recurring, accounts, debts, goals, currency]);

  const getIcon = (alert: ActionableAlert) => {
    const color =
      alert.severity === 'danger'
        ? 'var(--danger)'
        : alert.severity === 'warning'
          ? 'var(--warning)'
          : 'var(--primary)';
    if (alert.kind === 'recurring')
      return <CalendarClock size={16} style={{ color, flexShrink: 0 }} />;
    if (alert.kind === 'credit')
      return <CreditCard size={16} style={{ color, flexShrink: 0 }} />;
    if (alert.kind === 'goal')
      return <Target size={16} style={{ color, flexShrink: 0 }} />;
    return <AlertTriangle size={16} style={{ color, flexShrink: 0 }} />;
  };

  return (
    <div className="alerts-wrap" ref={wrapRef}>
      <button
        type="button"
        className="btn btn-secondary btn-icon alerts-bell-btn"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={
          alerts.length > 0
            ? `Reminders (${alerts.length})`
            : 'Reminders (all clear)'
        }
        aria-expanded={open}
        title="Reminders & Alerts"
      >
        <Bell size={17} />
        {alerts.length > 0 && (
          <span className="alerts-count">{alerts.length}</span>
        )}
      </button>

      {open && (
        <div
          className="alerts-popover"
          role="dialog"
          aria-label="Reminders and alerts"
        >
          <div className="alerts-popover-header">
            <strong style={{ fontSize: 14 }}>Reminders</strong>
            <Badge tone={alerts.length > 0 ? 'warning' : 'success'}>
              {alerts.length} {alerts.length === 1 ? 'item' : 'items'}
            </Badge>
          </div>

          {alerts.length === 0 ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '12px 6px',
                fontSize: 13,
                color: 'var(--text-muted)',
              }}
            >
              <CheckCircle2 size={16} style={{ color: 'var(--success)' }} />
              <span>Everything looks good — no upcoming bills or limits to worry about.</span>
            </div>
          ) : (
            <div className="list-stack" style={{ gap: 8 }}>
              {alerts.map((alert) => (
                <button
                  key={alert.id}
                  type="button"
                  className="alert-row"
                  onClick={() => {
                    onNavigate(alert.tab, alert.target);
                    setOpen(false);
                  }}
                >
                  {getIcon(alert)}
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>
                      {alert.title}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {alert.detail}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
