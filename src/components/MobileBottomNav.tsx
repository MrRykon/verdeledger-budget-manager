import {
  BarChart3,
  FileSpreadsheet,
  Home,
  ReceiptText,
  Target,
  UserCircle2,
} from 'lucide-react';
import type { ActiveTab } from '../types/finance';

interface MobileBottomNavProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
}

const MOBILE_NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  icon: typeof Home;
}> = [
  { id: 'dashboard', label: 'Home', icon: Home },
  { id: 'sheet', label: 'Sheet', icon: FileSpreadsheet },
  { id: 'transactions', label: 'Money', icon: ReceiptText },
  { id: 'goals', label: 'Goals', icon: Target },
  { id: 'analytics', label: 'Charts', icon: BarChart3 },
  { id: 'account', label: 'Profile', icon: UserCircle2 },
];

export function MobileBottomNav({
  activeTab,
  onSelectTab,
}: MobileBottomNavProps) {
  return (
    <div
      className="mobile-bottom-nav no-print"
      role="group"
      aria-label="Mobile quick navigation"
    >
      {MOBILE_NAV_ITEMS.map(({ id, label, icon: Icon }) => {
        const isActive = activeTab === id;
        return (
          <button
            key={id}
            type="button"
            className={`mobile-bottom-item ${isActive ? 'active' : ''}`}
            aria-current={isActive ? 'page' : undefined}
            onClick={() => onSelectTab(id)}
          >
            <Icon size={18} />
            <span className="mobile-bottom-label">{label}</span>
          </button>
        );
      })}
    </div>
  );
}
