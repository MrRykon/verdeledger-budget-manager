import {
  Check,
  Cloud,
  CloudOff,
  Eye,
  EyeOff,
  Menu,
  Moon,
  Plus,
  RefreshCw,
  Sun,
} from 'lucide-react';
import { useCloudSync } from '../store/CloudSyncContext';
import type { ActiveTab, UserProfile } from '../types/finance';
import { AlertsPopover, type AlertNavigationTarget } from './AlertsPopover';

interface TopBarProps {
  title: string;
  subtitle: string;
  theme: 'light' | 'dark';
  privacyMode: boolean;
  activeUser: UserProfile | null;
  lastSavedAt: string | null;
  onToggleTheme: () => void;
  onTogglePrivacy: () => void;
  onOpenMobileMenu: () => void;
  onQuickAdd: () => void;
  onNavigate: (tab: ActiveTab, target?: AlertNavigationTarget) => void;
  onOpenAccount: () => void;
}

export function TopBar({
  title,
  subtitle,
  theme,
  privacyMode,
  activeUser,
  lastSavedAt,
  onToggleTheme,
  onTogglePrivacy,
  onOpenMobileMenu,
  onQuickAdd,
  onNavigate,
  onOpenAccount,
}: TopBarProps) {
  const { isConnected, syncStatus, syncError, lastSyncedAt, syncNow } =
    useCloudSync();

  const initial = (activeUser?.displayName || activeUser?.username || 'U')
    .charAt(0)
    .toUpperCase();
  const shortName =
    activeUser?.displayName.split(/\s+/)[0] || activeUser?.username || 'Profile';

  const cloudBadgeTone =
    syncStatus === 'error'
      ? 'badge-danger'
      : syncStatus === 'offline'
        ? 'badge-warning'
        : syncStatus === 'syncing'
          ? 'badge-primary'
          : 'badge-success';

  const cloudLabel =
    syncStatus === 'syncing'
      ? 'Syncing…'
      : syncStatus === 'offline'
        ? 'Offline'
        : syncStatus === 'error'
          ? 'Retry'
          : 'Synced';

  const cloudTitle =
    syncStatus === 'error'
      ? `Cloud Sync error: ${syncError || 'Click to retry'}`
      : lastSyncedAt
        ? `Cloud Sync active (last synced ${new Date(lastSyncedAt).toLocaleTimeString()}) — click to sync now`
        : 'Click to sync with cloud now';

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="btn btn-secondary btn-icon mobile-menu-btn"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
        >
          <Menu size={18} />
        </button>
        <div className="topbar-title-group">
          <h1 className="topbar-title">{title}</h1>
          <span className="topbar-subtitle">{subtitle}</span>
        </div>
      </div>

      <div className="topbar-actions">
        {isConnected ? (
          <button
            type="button"
            className={`badge ${cloudBadgeTone}`}
            style={{ border: 'none', cursor: 'pointer' }}
            onClick={() => void syncNow('auto')}
            title={cloudTitle}
            aria-label={`Cloud Sync: ${cloudLabel}`}
          >
            {syncStatus === 'offline' ? (
              <CloudOff size={12} />
            ) : syncStatus === 'syncing' ? (
              <RefreshCw size={12} />
            ) : (
              <Cloud size={12} />
            )}
            <span className="saved-pill-label">{cloudLabel}</span>
          </button>
        ) : (
          lastSavedAt && (
            <span
              className="badge badge-success"
              title={`Auto-saved locally at ${new Date(lastSavedAt).toLocaleTimeString()}`}
              aria-label="Changes saved"
            >
              <Check size={12} />
              <span className="saved-pill-label">Saved</span>
            </span>
          )
        )}

        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={onQuickAdd}
          aria-label="Add Entry"
        >
          <Plus size={16} />
          <span>
            Add <span className="topbar-quick-prefix">Entry</span>
          </span>
        </button>

        <AlertsPopover onNavigate={onNavigate} />

        <button
          type="button"
          className="btn btn-secondary btn-icon"
          onClick={onTogglePrivacy}
          aria-label={privacyMode ? 'Show amounts' : 'Hide amounts'}
          title={privacyMode ? 'Show amounts' : 'Hide amounts'}
          aria-pressed={privacyMode}
        >
          {privacyMode ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>

        {activeUser && (
          <button
            type="button"
            className="topbar-user-pill"
            onClick={onOpenAccount}
            title={`Signed in as ${activeUser.displayName} — open My Profile`}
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
            <span className="topbar-action-label">{shortName}</span>
          </button>
        )}

        <button
          type="button"
          className="btn btn-secondary btn-icon"
          onClick={onToggleTheme}
          aria-label={
            theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
          }
          title={
            theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
          }
        >
          {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
        </button>
      </div>
    </header>
  );
}
