import React, { useContext, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudOff,
  Copy,
  Download,
  Link2,
  LogOut,
  Plus,
  RefreshCw,
  Save,
  Shield,
  Smartphone,
  Tag,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import { AuthContext } from '../store/AuthContext';
import { CloudSyncContext } from '../store/CloudSyncContext';
import { useFinance } from '../store/FinanceContext';
import {
  GITHUB_TOKEN_CREATE_URL,
  buildCloudPairUrl,
  encodeCloudPairCode,
} from '../services/cloudSync';
import type {
  FilingStatus,
  PayFrequency,
  ProfileCustomField,
  RiskTolerance,
  TransactionType,
} from '../types/finance';
import {
  type AccountTransferBundle,
  MAX_QR_URL_LENGTH,
  buildPhoneTransferUrl,
  encodeAccountTransferCode,
} from '../utils/accountTransfer';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '../utils/finance';
import { getTodayISO } from '../utils/format';

const CURRENCY_OPTIONS = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'CHF'];

export const AccountView: React.FC = () => {
  const auth = useContext(AuthContext);
  const cloud = useContext(CloudSyncContext);
  const activeUser = auth?.activeUser ?? null;

  const {
    state,
    customExpenseCategories,
    customIncomeCategories,
    currency,
    setCurrency,
    addCustomCategory,
    removeCustomCategory,
    exportBackupJSON,
    importBackupJSON,
    clearAllData,
  } = useFinance();

  const [displayName, setDisplayName] = useState(activeUser?.displayName ?? '');
  const [email, setEmail] = useState(activeUser?.email ?? '');
  const [occupation, setOccupation] = useState(activeUser?.occupation ?? '');
  const [location, setLocation] = useState(activeUser?.location ?? '');
  const [householdSize, setHouseholdSize] = useState(
    String(activeUser?.householdSize ?? 1)
  );
  const [profileCurrency, setProfileCurrency] = useState(
    activeUser?.currency ?? currency
  );
  const [monthlyIncomeTarget, setMonthlyIncomeTarget] = useState(
    activeUser?.monthlyIncomeTarget !== undefined
      ? String(activeUser.monthlyIncomeTarget)
      : ''
  );
  const [payFrequency, setPayFrequency] = useState<PayFrequency>(
    activeUser?.payFrequency ?? 'biweekly'
  );
  const [targetSavingsRate, setTargetSavingsRate] = useState(
    String(activeUser?.targetSavingsRate ?? 20)
  );
  const [emergencyFundMonths, setEmergencyFundMonths] = useState(
    String(activeUser?.emergencyFundMonths ?? 6)
  );
  const [filingStatus, setFilingStatus] = useState<FilingStatus | ''>(
    activeUser?.filingStatus ?? ''
  );
  const [riskTolerance, setRiskTolerance] = useState<RiskTolerance | ''>(
    activeUser?.riskTolerance ?? ''
  );
  const [showOptionalFinancial, setShowOptionalFinancial] = useState(false);

  const [customFields, setCustomFields] = useState<ProfileCustomField[]>(
    activeUser?.customFields ?? []
  );
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldValue, setNewFieldValue] = useState('');

  const [bio, setBio] = useState(activeUser?.bio ?? '');
  const [notes, setNotes] = useState(activeUser?.notes ?? '');
  const [newPin, setNewPin] = useState('');

  const [newCatType, setNewCatType] = useState<TransactionType>('expense');
  const [newCatName, setNewCatName] = useState('');

  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);

  const [feedback, setFeedback] = useState<{
    kind: 'notice' | 'error';
    text: string;
  } | null>(null);

  const [syncCode, setSyncCode] = useState('');
  const [transferUrl, setTransferUrl] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrTooLarge, setQrTooLarge] = useState(false);
  const [qrError, setQrError] = useState(false);
  const [transferCopiedLabel, setTransferCopiedLabel] = useState('');

  const [cloudTokenInput, setCloudTokenInput] = useState('');
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudPairUrl, setCloudPairUrl] = useState('');
  const [cloudPairCode, setCloudPairCode] = useState('');
  const [cloudQrUrl, setCloudQrUrl] = useState('');
  const [showOneTimeTransfer, setShowOneTimeTransfer] = useState(true);

  const backupInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const cfg = cloud?.config;
    if (!cloud?.isConnected || !cfg || !activeUser) {
      setCloudPairCode('');
      setCloudPairUrl('');
      setCloudQrUrl('');
      return;
    }
    let cancelled = false;
    const code = encodeCloudPairCode(cfg.token, cfg.gistId, activeUser.username);
    const url = buildCloudPairUrl(code);
    setCloudPairCode(code);
    setCloudPairUrl(url);

    QRCode.toDataURL(url, { width: 184, margin: 2 })
      .then((dataUrl) => {
        if (!cancelled) setCloudQrUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setCloudQrUrl('');
      });

    return () => {
      cancelled = true;
    };
  }, [cloud?.isConnected, cloud?.config, activeUser]);

  const handleConnectCloudSync = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cloud) return;
    setCloudBusy(true);
    const res = await cloud.connectWithToken(cloudTokenInput);
    setCloudBusy(false);
    if (!res.ok) {
      setFeedback({ kind: 'error', text: res.error });
      return;
    }
    setCloudTokenInput('');
    setFeedback({
      kind: 'notice',
      text: `Live Cloud Sync is active for @${res.username}. Changes now auto-sync across your devices.`,
    });
  };

  useEffect(() => {
    if (!activeUser) {
      setSyncCode('');
      setTransferUrl('');
      setQrDataUrl('');
      setQrTooLarge(false);
      return;
    }

    let cancelled = false;
    const generate = async () => {
      try {
        const code = await encodeAccountTransferCode(activeUser, state);
        const url = buildPhoneTransferUrl(code);
        if (cancelled) return;
        setSyncCode(code);
        setTransferUrl(url);

        if (url.length > MAX_QR_URL_LENGTH) {
          setQrTooLarge(true);
          setQrError(false);
          setQrDataUrl('');
        } else {
          setQrTooLarge(false);
          setQrError(false);
          const dataUrl = await QRCode.toDataURL(url, {
            width: 196,
            margin: 2,
          });
          if (!cancelled) {
            setQrDataUrl(dataUrl);
          }
        }
      } catch {
        if (!cancelled) {
          setQrDataUrl('');
          setQrError(true);
        }
      }
    };

    void generate();
    return () => {
      cancelled = true;
    };
  }, [activeUser, state]);

  const copyTransferText = async (text: string, label: string) => {
    if (!text) return;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
      }
      setTransferCopiedLabel(label);
      setFeedback({ kind: 'notice', text: `Copied! (${label})` });
    } catch {
      setTransferCopiedLabel(label);
      setFeedback({ kind: 'notice', text: `${label} ready to share.` });
    }
  };

  const handleDownloadAccountFile = () => {
    if (!activeUser) return;
    const bundle: AccountTransferBundle = {
      version: 1,
      exportedAt: new Date().toISOString(),
      profile: activeUser,
      data: state,
    };
    const json = JSON.stringify(bundle, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `verdeledger-account-${activeUser.username}-${getTodayISO()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setFeedback({
      kind: 'notice',
      text: `Downloaded account file for @${activeUser.username}.`,
    });
  };

  useEffect(() => {
    if (!activeUser) return;
    setDisplayName(activeUser.displayName);
    setEmail(activeUser.email ?? '');
    setOccupation(activeUser.occupation ?? '');
    setLocation(activeUser.location ?? '');
    setHouseholdSize(String(activeUser.householdSize ?? 1));
    setProfileCurrency(activeUser.currency || currency);
    setMonthlyIncomeTarget(
      activeUser.monthlyIncomeTarget !== undefined
        ? String(activeUser.monthlyIncomeTarget)
        : ''
    );
    setPayFrequency(activeUser.payFrequency ?? 'biweekly');
    setTargetSavingsRate(String(activeUser.targetSavingsRate ?? 20));
    setEmergencyFundMonths(String(activeUser.emergencyFundMonths ?? 6));
    setFilingStatus(activeUser.filingStatus ?? '');
    setRiskTolerance(activeUser.riskTolerance ?? '');
    setCustomFields(activeUser.customFields ?? []);
    setBio(activeUser.bio ?? '');
    setNotes(activeUser.notes ?? '');
  }, [activeUser, currency]);

  const handleAddCustomField = () => {
    const label = newFieldLabel.trim();
    const value = newFieldValue.trim();
    if (!label || !value) return;
    const nextFields = [
      ...customFields,
      { id: `cf-${Date.now()}-${customFields.length + 1}`, label, value },
    ];
    setCustomFields(nextFields);
    setNewFieldLabel('');
    setNewFieldValue('');
    if (auth && activeUser) {
      auth.updateProfile({ customFields: nextFields });
      setFeedback({ kind: 'notice', text: 'Saved ✓' });
    }
  };

  const handleRemoveCustomField = (id: string) => {
    const nextFields = customFields.filter((f) => f.id !== id);
    setCustomFields(nextFields);
    if (auth && activeUser) {
      auth.updateProfile({ customFields: nextFields });
      setFeedback({ kind: 'notice', text: 'Saved ✓' });
    }
  };

  const handleSaveProfile = (e?: React.FormEvent, isAutoSave = false) => {
    if (e) e.preventDefault();
    if (!auth || !activeUser) return;
    if (isAutoSave && !displayName.trim()) return;

    const parsedIncome = monthlyIncomeTarget.trim()
      ? Number(monthlyIncomeTarget)
      : undefined;
    const parsedSavings = Number(targetSavingsRate);
    const parsedEmergency = Number(emergencyFundMonths);
    const parsedHousehold = Number(householdSize);

    const res = auth.updateProfile({
      displayName,
      email,
      occupation,
      location,
      householdSize: Number.isFinite(parsedHousehold) ? parsedHousehold : 1,
      currency: profileCurrency,
      monthlyIncomeTarget:
        parsedIncome !== undefined && Number.isFinite(parsedIncome)
          ? Math.max(0, parsedIncome)
          : undefined,
      payFrequency,
      targetSavingsRate: Number.isFinite(parsedSavings)
        ? Math.max(0, Math.min(100, parsedSavings))
        : 20,
      emergencyFundMonths: Number.isFinite(parsedEmergency)
        ? Math.max(0, parsedEmergency)
        : 6,
      filingStatus: filingStatus || undefined,
      riskTolerance: riskTolerance || undefined,
      customFields,
      bio,
      notes,
      pin: !isAutoSave && newPin.trim() ? newPin.trim() : undefined,
    });

    if (!res.ok) {
      if (!isAutoSave) setFeedback({ kind: 'error', text: res.error });
      return;
    }

    setCurrency(profileCurrency);
    if (!isAutoSave) {
      setNewPin('');
      setFeedback({ kind: 'notice', text: 'Your profile has been saved ✓' });
    } else {
      setFeedback({ kind: 'notice', text: 'Saved ✓' });
    }
  };

  const handleRemovePin = () => {
    if (!auth || !activeUser) return;
    const res = auth.updateProfile({ removePin: true });
    if (res.ok) {
      setFeedback({ kind: 'notice', text: 'PIN lock removed.' });
    }
  };

  const handleAddCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCatName.trim();
    if (!trimmed) return;
    const added = addCustomCategory(newCatType, trimmed);
    if (!added) {
      setFeedback({
        kind: 'error',
        text: `Category "${trimmed}" already exists for ${newCatType}.`,
      });
      return;
    }
    setNewCatName('');
    setFeedback({
      kind: 'notice',
      text: `Added custom ${newCatType} category "${trimmed}".`,
    });
  };

  const handleExportBackup = () => {
    const json = exportBackupJSON();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const uname = activeUser?.username ?? 'user';
    link.href = url;
    link.download = `verdeledger-backup-${uname}-${getTodayISO()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setFeedback({ kind: 'notice', text: 'Saved your backup file.' });
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const result = importBackupJSON(text);
      if (!result.ok) {
        setFeedback({ kind: 'error', text: result.error });
        return;
      }
      setFeedback({
        kind: 'notice',
        text: `Backup restored: ${result.counts.transactions} entry(ies), ${result.counts.accounts} account(s), ${result.counts.budgets} limit(s), ${result.counts.goals} goal(s), ${result.counts.debts} debt(s).`,
      });
    } catch {
      setFeedback({ kind: 'error', text: 'Could not read that backup file.' });
    }
  };

  const initials = (activeUser?.displayName || activeUser?.username || 'U')
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="feature-page">
      <div className="feature-header">
        <div className="feature-title-group">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h2 className="feature-title">My Profile</h2>
            {auth?.lastSavedAt && (
              <span className="badge badge-success">
                <Check size={12} />
                Saved ✓
              </span>
            )}
          </div>
          <p className="feature-subtitle">
            Update your name, currency, custom info, categories, or save a backup
            of your data.
          </p>
        </div>

        {auth && activeUser && (
          <div className="feature-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => auth.signOut()}
            >
              <LogOut size={16} />
              Switch Account / Log Out
            </button>
          </div>
        )}
      </div>

      {feedback && (
        <div
          className={feedback.kind === 'error' ? 'form-error' : 'form-notice'}
          role="status"
        >
          {feedback.text}
        </div>
      )}

      {activeUser && (
        <div className="card account-banner-card">
          <div className="account-identity">
            <div
              className="account-avatar-lg"
              style={{
                backgroundColor: activeUser.avatarColor || 'var(--primary)',
              }}
            >
              {initials}
            </div>
            <div>
              <h3 style={{ fontSize: 19, fontWeight: 700 }}>
                {activeUser.displayName}
              </h3>
              <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                @{activeUser.username}
                {activeUser.occupation ? ` • ${activeUser.occupation}` : ''}
                {activeUser.location ? ` • ${activeUser.location}` : ''}
              </p>
            </div>
          </div>
          <div className="account-badges">
            <span className="badge badge-primary">{profileCurrency}</span>
            {activeUser.pinHash ? (
              <span className="badge badge-success">
                <Shield size={12} /> PIN Protected
              </span>
            ) : (
              <span className="badge badge-neutral">No PIN Lock</span>
            )}
          </div>
        </div>
      )}

      {activeUser && cloud && (
        <div className="card transfer-card">
          <div className="section-heading" style={{ marginBottom: 4 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <Cloud size={18} />
              Live Cloud Sync (PC ↔ Phone Auto-Sync)
            </span>
            {cloud.isConnected ? (
              <span className="badge badge-success">Live Auto-Sync Active</span>
            ) : (
              <span className="badge badge-neutral">Optional</span>
            )}
          </div>

          {!cloud.isConnected ? (
            <>
              <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                Automatically keep your Budget Sheet, Money Log, and Balances
                synced live between your PC and phone using a free private
                GitHub Gist vault. Your token stays only on your own devices.
              </p>
              <form
                onSubmit={(e) => void handleConnectCloudSync(e)}
                style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                <div className="row-actions">
                  <a
                    href={GITHUB_TOKEN_CREATE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-secondary"
                  >
                    1. Get Free GitHub Sync Token
                  </a>
                </div>
                <div className="form-field">
                  <label className="form-label" htmlFor="cloud-sync-token">
                    GitHub Sync Token (gist permission)
                  </label>
                  <div className="row-actions">
                    <input
                      id="cloud-sync-token"
                      type="password"
                      className="input"
                      style={{ flex: 1, minWidth: 200 }}
                      placeholder="Paste your GitHub token (ghp_... or github_pat_...)"
                      value={cloudTokenInput}
                      onChange={(e) => setCloudTokenInput(e.target.value)}
                    />
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={cloudBusy || !cloudTokenInput.trim()}
                    >
                      <Cloud size={15} />
                      {cloudBusy ? 'Connecting...' : '2. Turn On Live Cloud Sync'}
                    </button>
                  </div>
                </div>
              </form>
            </>
          ) : (
            <>
              <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                Changes save automatically to your private cloud vault and pull
                live onto your other devices.
                {cloud.lastSyncedAt
                  ? ` Last synced: ${new Date(cloud.lastSyncedAt).toLocaleString()}.`
                  : ''}
              </p>

              {cloud.syncError && (
                <div className="form-error">{cloud.syncError}</div>
              )}

              <div className="row-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={cloud.syncStatus === 'syncing'}
                  onClick={() => void cloud.syncNow('auto')}
                >
                  <RefreshCw size={14} />
                  {cloud.syncStatus === 'syncing' ? 'Syncing...' : 'Sync Now'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    cloud.disconnectCloudSync();
                    setFeedback({
                      kind: 'notice',
                      text: 'Live Cloud Sync disconnected. Your local data remains saved.',
                    });
                  }}
                >
                  <CloudOff size={14} />
                  Disconnect Cloud Sync
                </button>
              </div>

              <div className="transfer-grid" style={{ marginTop: 6 }}>
                <div className="transfer-qr-box">
                  {cloudQrUrl ? (
                    <>
                      <img
                        src={cloudQrUrl}
                        alt={`QR code to pair your phone with Live Cloud Sync for @${activeUser.username}`}
                        className="transfer-qr-img"
                      />
                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        Scan to auto-pair phone
                      </span>
                    </>
                  ) : (
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Generating pairing QR...
                    </span>
                  )}
                </div>

                <div className="transfer-actions-col">
                  <strong style={{ fontSize: 14 }}>Pair Your Phone</strong>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!cloudPairUrl}
                    onClick={() =>
                      void copyTransferText(cloudPairUrl, 'Phone Auto-Sync Link')
                    }
                  >
                    <Link2 size={16} />
                    Copy Phone Auto-Sync Link
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={!cloudPairCode}
                    onClick={() =>
                      void copyTransferText(cloudPairCode, 'Pairing Code')
                    }
                  >
                    <Copy size={16} />
                    Copy Pairing Code
                  </button>
                  <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Private pairing link — only scan or open on your own devices.
                  </p>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {activeUser && (
        <div className="card transfer-card">
          <div className="section-heading" style={{ marginBottom: 4 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <Smartphone size={18} />
              One-Time Transfer (No Token) — Log In on Your Phone / Another Device
            </span>
            <div className="row-actions">
              {transferCopiedLabel && (
                <span className="badge badge-success">Copied!</span>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-expanded={showOneTimeTransfer}
                onClick={() => setShowOneTimeTransfer((v) => !v)}
              >
                {showOneTimeTransfer ? (
                  <>
                    Hide <ChevronUp size={14} />
                  </>
                ) : (
                  <>
                    Show <ChevronDown size={14} />
                  </>
                )}
              </button>
            </div>
          </div>
          {showOneTimeTransfer && (
            <>
              <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                Your data stays private on this device. Use any option below to open
                this exact account and all your numbers on your phone.
              </p>

              <div className="transfer-grid">
                <div className="transfer-qr-box">
                  {qrTooLarge ? (
                    <div className="transfer-qr-fallback">
                      Your account has lots of entries, so the QR code is too large
                      to scan. Use <strong>Copy Phone Login Link</strong>,{' '}
                      <strong>Copy Sync Code</strong>, or{' '}
                      <strong>Download Account File (.json)</strong> instead.
                    </div>
                  ) : qrError ? (
                    <div className="transfer-qr-fallback">
                      Could not render the QR image here. Use{' '}
                      <strong>Copy Phone Login Link</strong>,{' '}
                      <strong>Copy Sync Code</strong>, or{' '}
                      <strong>Download Account File (.json)</strong> instead.
                    </div>
                  ) : qrDataUrl ? (
                    <>
                      <img
                        src={qrDataUrl}
                        alt={`QR code to log into @${activeUser.username} on your phone`}
                        className="transfer-qr-img"
                      />
                      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        Scan with your phone camera
                      </span>
                    </>
                  ) : (
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Generating QR code...
                    </span>
                  )}
                </div>

                <div className="transfer-actions-col">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!transferUrl}
                    onClick={() =>
                      void copyTransferText(transferUrl, 'Phone Login Link')
                    }
                  >
                    <Link2 size={16} />
                    Copy Phone Login Link
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={!syncCode}
                    onClick={() => void copyTransferText(syncCode, 'Sync Code')}
                  >
                    <Copy size={16} />
                    Copy Sync Code
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleDownloadAccountFile}
                  >
                    <Download size={16} />
                    Download Account File (.json)
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      <form
        className="card feature-form-card"
        onSubmit={(e) => handleSaveProfile(e, false)}
        onBlur={(e) => {
          const tag = e.target.tagName;
          if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
            handleSaveProfile(undefined, true);
          }
        }}
      >
        <div className="section-heading" style={{ marginBottom: 0 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <User size={18} />
            Your Details
          </span>
        </div>

        <div className="feature-form-grid">
          <div className="form-field">
            <label className="form-label" htmlFor="prof-display-name">
              Your Name
            </label>
            <input
              id="prof-display-name"
              type="text"
              required
              className="input"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="prof-username">
              Username
            </label>
            <input
              id="prof-username"
              type="text"
              className="input"
              disabled
              value={activeUser ? `@${activeUser.username}` : 'Local Workspace'}
            />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="prof-email">
              Email (optional)
            </label>
            <input
              id="prof-email"
              type="email"
              className="input"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="prof-currency">
              Currency
            </label>
            <select
              id="prof-currency"
              className="select"
              value={profileCurrency}
              onChange={(e) => setProfileCurrency(e.target.value)}
            >
              {CURRENCY_OPTIONS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="prof-income-target">
              Typical Monthly Income
            </label>
            <input
              id="prof-income-target"
              type="number"
              min="0"
              step="50"
              className="input"
              placeholder="e.g., 4500"
              value={monthlyIncomeTarget}
              onChange={(e) => setMonthlyIncomeTarget(e.target.value)}
            />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="prof-pay-freq">
              How Often You Get Paid
            </label>
            <select
              id="prof-pay-freq"
              className="select"
              value={payFrequency}
              onChange={(e) => setPayFrequency(e.target.value as PayFrequency)}
            >
              <option value="weekly">Every week</option>
              <option value="biweekly">Every 2 weeks</option>
              <option value="semimonthly">Twice a month</option>
              <option value="monthly">Once a month</option>
            </select>
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="prof-occupation">
              Job / Occupation (optional)
            </label>
            <input
              id="prof-occupation"
              type="text"
              className="input"
              placeholder="e.g., Nurse, Teacher, Driver"
              value={occupation}
              onChange={(e) => setOccupation(e.target.value)}
            />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="prof-location">
              City (optional)
            </label>
            <input
              id="prof-location"
              type="text"
              className="input"
              placeholder="e.g., Austin, TX"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="prof-pin">
              {activeUser?.pinHash ? 'Change PIN (4-8 digits)' : 'Add a PIN Lock (optional)'}
            </label>
            <input
              id="prof-pin"
              type="password"
              inputMode="numeric"
              className="input"
              placeholder={
                activeUser?.pinHash ? 'Leave blank to keep current' : '4-8 digits'
              }
              value={newPin}
              onChange={(e) => setNewPin(e.target.value)}
            />
          </div>

          <div className="form-field form-field-full">
            <label className="form-label" htmlFor="prof-notes">
              Notes
            </label>
            <textarea
              id="prof-notes"
              rows={2}
              className="textarea"
              placeholder="Any personal reminders or money goals..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <div className="form-field form-field-full">
            <span className="form-label">Add Your Own Info</span>
            <div className="custom-fields-box">
              {customFields.map((field) => (
                <div key={field.id} className="custom-field-row">
                  <input
                    type="text"
                    className="input"
                    aria-label={`Custom field label ${field.label}`}
                    value={field.label}
                    onChange={(e) =>
                      setCustomFields((prev) =>
                        prev.map((f) =>
                          f.id === field.id ? { ...f, label: e.target.value } : f
                        )
                      )
                    }
                  />
                  <input
                    type="text"
                    className="input"
                    aria-label={`Custom field value for ${field.label}`}
                    value={field.value}
                    onChange={(e) =>
                      setCustomFields((prev) =>
                        prev.map((f) =>
                          f.id === field.id ? { ...f, value: e.target.value } : f
                        )
                      )
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label={`Remove ${field.label}`}
                    onClick={() => handleRemoveCustomField(field.id)}
                  >
                    <Trash2 size={14} />
                    Remove
                  </button>
                </div>
              ))}

              <div className="custom-field-row">
                <input
                  type="text"
                  className="input"
                  aria-label="New info label"
                  placeholder="Label (e.g., Payday, Household)"
                  value={newFieldLabel}
                  onChange={(e) => setNewFieldLabel(e.target.value)}
                />
                <input
                  type="text"
                  className="input"
                  aria-label="New info value"
                  placeholder="Detail (e.g., 1st and 15th)"
                  value={newFieldValue}
                  onChange={(e) => setNewFieldValue(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleAddCustomField}
                >
                  <Plus size={14} />
                  Add Info
                </button>
              </div>
            </div>
          </div>

          <div className="form-field form-field-full">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ justifyContent: 'flex-start', paddingLeft: 0 }}
              aria-expanded={showOptionalFinancial}
              onClick={() => setShowOptionalFinancial((v) => !v)}
            >
              {showOptionalFinancial ? (
                <ChevronUp size={15} />
              ) : (
                <ChevronDown size={15} />
              )}
              Optional Financial Details
            </button>
          </div>

          {showOptionalFinancial && (
            <>
              <div className="form-field">
                <label className="form-label" htmlFor="prof-savings-rate">
                  Savings Goal (% of income)
                </label>
                <input
                  id="prof-savings-rate"
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  className="input"
                  value={targetSavingsRate}
                  onChange={(e) => setTargetSavingsRate(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="prof-ef-months">
                  Emergency Savings Goal (Months)
                </label>
                <input
                  id="prof-ef-months"
                  type="number"
                  min="0"
                  step="1"
                  className="input"
                  value={emergencyFundMonths}
                  onChange={(e) => setEmergencyFundMonths(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="prof-household">
                  People in Household
                </label>
                <input
                  id="prof-household"
                  type="number"
                  min="1"
                  step="1"
                  className="input"
                  value={householdSize}
                  onChange={(e) => setHouseholdSize(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="prof-filing-status">
                  Tax Filing Status
                </label>
                <select
                  id="prof-filing-status"
                  className="select"
                  value={filingStatus}
                  onChange={(e) =>
                    setFilingStatus(e.target.value as FilingStatus | '')
                  }
                >
                  <option value="">Not set</option>
                  <option value="single">Single</option>
                  <option value="married_joint">Married Filing Jointly</option>
                  <option value="married_separate">Married Filing Separately</option>
                  <option value="head_of_household">Head of Household</option>
                </select>
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="prof-risk-tolerance">
                  Comfort With Risk
                </label>
                <select
                  id="prof-risk-tolerance"
                  className="select"
                  value={riskTolerance}
                  onChange={(e) =>
                    setRiskTolerance(e.target.value as RiskTolerance | '')
                  }
                >
                  <option value="">Not set</option>
                  <option value="conservative">Cautious (Safe)</option>
                  <option value="moderate">Balanced</option>
                  <option value="aggressive">Growth-Focused</option>
                </select>
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="prof-bio">
                  Short Bio (optional)
                </label>
                <input
                  id="prof-bio"
                  type="text"
                  className="input"
                  placeholder="e.g., Saving for a home"
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                />
              </div>
            </>
          )}
        </div>

        <div className="form-actions">
          {activeUser?.pinHash && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleRemovePin}
            >
              Remove PIN
            </button>
          )}
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!activeUser}
          >
            <Save size={16} />
            Save Profile
          </button>
        </div>
      </form>

      <div className="card feature-form-card">
        <div className="section-heading" style={{ marginBottom: 0 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Tag size={18} />
            Your Custom Categories
          </span>
        </div>
        <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
          Add your own spending or income categories if you want more options
          beyond the standard list.
        </p>

        <form className="feature-form-grid" onSubmit={handleAddCategory}>
          <div className="form-field">
            <label className="form-label" htmlFor="cat-type">
              Category For
            </label>
            <select
              id="cat-type"
              className="select"
              value={newCatType}
              onChange={(e) => setNewCatType(e.target.value as TransactionType)}
            >
              <option value="expense">Spending (Money Out)</option>
              <option value="income">Income (Money In)</option>
            </select>
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="cat-name">
              Category Name
            </label>
            <input
              id="cat-name"
              type="text"
              className="input"
              placeholder="e.g., Pet Care, Childcare, Side Job"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
            />
          </div>
          <div className="form-field" style={{ justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-primary">
              <Plus size={16} />
              Add Category
            </button>
          </div>
        </form>

        <div className="analytics-grid">
          <div>
            <h4 style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 8 }}>
              Custom Spending Categories ({customExpenseCategories.length})
            </h4>
            <div className="category-chip-list">
              {customExpenseCategories.length === 0 ? (
                <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                  None yet ({EXPENSE_CATEGORIES.length} standard categories
                  already included).
                </span>
              ) : (
                customExpenseCategories.map((cat) => (
                  <span key={cat} className="badge badge-primary">
                    {cat}
                    <button
                      type="button"
                      className="chip-remove-btn"
                      aria-label={`Remove spending category ${cat}`}
                      onClick={() => removeCustomCategory('expense', cat)}
                    >
                      ×
                    </button>
                  </span>
                ))
              )}
            </div>
          </div>

          <div>
            <h4 style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 8 }}>
              Custom Income Categories ({customIncomeCategories.length})
            </h4>
            <div className="category-chip-list">
              {customIncomeCategories.length === 0 ? (
                <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                  None yet ({INCOME_CATEGORIES.length} standard categories already
                  included).
                </span>
              ) : (
                customIncomeCategories.map((cat) => (
                  <span key={cat} className="badge badge-success">
                    {cat}
                    <button
                      type="button"
                      className="chip-remove-btn"
                      aria-label={`Remove income category ${cat}`}
                      onClick={() => removeCustomCategory('income', cat)}
                    >
                      ×
                    </button>
                  </span>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="section-heading">
          <span>Backups & Starting Over</span>
        </div>
        <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 14 }}>
          Save a copy of everything to your computer, restore an older copy, or
          clear your data to start fresh.
        </p>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 10,
            alignItems: 'center',
          }}
        >
          <input
            ref={backupInputRef}
            type="file"
            accept=".json,application/json"
            className="sr-only"
            aria-label="Choose backup file to restore"
            onChange={handleImportBackup}
          />
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleExportBackup}
          >
            <Download size={16} />
            Save Backup File
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => backupInputRef.current?.click()}
          >
            <Upload size={16} />
            Restore Backup
          </button>

          {!confirmClear ? (
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => setConfirmClear(true)}
            >
              <Trash2 size={16} />
              Clear All My Data
            </button>
          ) : (
            <div className="row-actions">
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => {
                  clearAllData();
                  setConfirmClear(false);
                  setFeedback({
                    kind: 'notice',
                    text: 'All your financial data has been cleared.',
                  });
                }}
              >
                Yes, Clear All Data
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setConfirmClear(false)}
              >
                Cancel
              </button>
            </div>
          )}

          {auth && activeUser && (
            <>
              {!confirmDeleteAccount ? (
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => setConfirmDeleteAccount(true)}
                >
                  Delete Account
                </button>
              ) : (
                <div className="row-actions">
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => auth.deleteProfile(activeUser.username)}
                  >
                    Yes, Delete @{activeUser.username}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setConfirmDeleteAccount(false)}
                  >
                    Cancel
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
