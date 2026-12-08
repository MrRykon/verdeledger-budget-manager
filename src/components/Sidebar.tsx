import {
  BarChart3,
  FileSpreadsheet,
  Home,
  ReceiptText,
  Target,
  UserCircle2,
  Wallet,
  X,
} from 'lucide-react';
import type { ActiveTab, UserProfile } from '../types/finance';
import { formatCurrency } from '../utils/format';

interface SidebarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  alertCount: number;
  monthlyNetCashFlow: number;
  currency: string;
  activeUser: UserProfile | null;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  icon: typeof Home;
}> = [
  { id: 'dashboard', label: 'Home', icon: Home },
  { id: 'sheet', label: 'Budget Sheet', icon: FileSpreadsheet },
  { id: 'transactions', label: 'Money Log', icon: ReceiptText },
  { id: 'goals', label: 'Goals & Debts', icon: Target },
  { id: 'analytics', label: 'Charts', icon: BarChart3 },
  { id: 'account', label: 'My Profile', icon: UserCircle2 },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  alertCount,
  monthlyNetCashFlow,
  currency,
  activeUser,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const initial = (activeUser?.displayName || activeUser?.username || 'U')
    .charAt(0)
    .toUpperCase();

  return (
    <>
      <div
        className={`drawer-backdrop ${mobileOpen ? 'open' : ''}`}
        onClick={onCloseMobile}
        aria-hidden="true"
      />
      <aside
        className={`sidebar ${mobileOpen ? 'open' : ''}`}
        aria-label="Primary navigation"
      >
        <div className="sidebar-brand">
          <div className="sidebar-logo" aria-hidden="true">
            <Wallet size={19} />
          </div>
          <div className="sidebar-brand-text">
            <span className="sidebar-brand-name">VerdeLedger</span>
            <span className="sidebar-brand-sub">Simple Money Tracker</span>
          </div>
          {mobileOpen && (
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              style={{ marginLeft: 'auto' }}
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
            >
              <X size={18} />
            </button>
          )}
        </div>

        <nav className="sidebar-nav">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                className={`nav-item ${isActive ? 'active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => {
                  onSelectTab(id);
                  onCloseMobile();
                }}
              >
                <Icon size={18} />
                <span>{label}</span>
                {id === 'transactions' && alertCount > 0 && (
                  <span
                    className="nav-item-badge"
                    title={`${alertCount} limit alert${alertCount === 1 ? '' : 's'}`}
                  >
                    {alertCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          {activeUser && (
            <button
              type="button"
              className="sidebar-user-btn"
              onClick={() => {
                onSelectTab('account');
                onCloseMobile();
              }}
              aria-label={`Open profile for ${activeUser.displayName}`}
            >
              <span
                className="user-avatar"
                style={{
                  backgroundColor: activeUser.avatarColor || 'var(--primary)',
                }}
              >
                {initial}
              </span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div
                  style={{
                    fontSize: 14,
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {activeUser.displayName}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  @{activeUser.username}
                </div>
              </div>
            </button>
          )}

          <div className="sidebar-networth-pill">
            <div className="sidebar-networth-label">Left This Month</div>
            <div
              className="sidebar-networth-value tabular-nums"
              style={{
                color:
                  monthlyNetCashFlow >= 0 ? 'var(--success)' : 'var(--danger)',
              }}
            >
              {monthlyNetCashFlow >= 0 ? '+' : ''}
              {formatCurrency(monthlyNetCashFlow, currency)}
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
