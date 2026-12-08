import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export interface ToastItem {
  id: string;
  message: string;
  tone?: 'success' | 'warning' | 'danger';
}

interface ToastRegionProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export function ToastRegion({ toasts, onDismiss }: ToastRegionProps) {
  if (toasts.length === 0) return null;

  return (
    <div className="toast-region" aria-live="polite">
      {toasts.map((toast) => {
        const tone = toast.tone ?? 'success';
        const Icon =
          tone === 'success' ? CheckCircle2 : tone === 'warning' ? AlertTriangle : Info;
        const iconColor =
          tone === 'success'
            ? 'var(--success)'
            : tone === 'warning'
              ? 'var(--warning)'
              : 'var(--danger)';

        return (
          <div key={toast.id} className={`toast toast-${tone}`} role="status">
            <Icon size={18} style={{ color: iconColor, flexShrink: 0 }} />
            <span style={{ flex: 1 }}>{toast.message}</span>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              style={{ width: 28, height: 28, padding: 4 }}
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss notification"
            >
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
