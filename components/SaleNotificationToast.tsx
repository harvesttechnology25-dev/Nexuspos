import React, { useEffect, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { SaleNotificationPayload, formatSaleAmount } from '../services/saleNotificationService';

interface SaleNotificationToastProps {
  language?: string;
  currency?: string;
}

interface ActiveToast extends SaleNotificationPayload {
  toastKey: string;
}

export const SaleNotificationToast: React.FC<SaleNotificationToastProps> = ({
  language = 'sw',
  currency = 'TZS',
}) => {
  const [toasts, setToasts] = useState<ActiveToast[]>([]);
  const isSw = language === 'sw';

  useEffect(() => {
    const handleSaleAlert = (ev: Event) => {
      const detail = (ev as CustomEvent<SaleNotificationPayload>)?.detail;
      if (!detail || !detail.id) return;
      const toastKey = `${detail.id}_${Date.now()}`;
      setToasts((prev) => [{ ...detail, toastKey }, ...prev].slice(0, 3));
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.toastKey !== toastKey));
      }, 6000);
    };

    window.addEventListener('nexus:sale-notification', handleSaleAlert);
    return () => window.removeEventListener('nexus:sale-notification', handleSaleAlert);
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed top-[72px] lg:top-20 right-3 left-3 sm:left-auto sm:w-80 z-[100] flex flex-col gap-2 pointer-events-none font-sans">
      {toasts.map((toast) => (
        <div
          key={toast.toastKey}
          className="pointer-events-auto flex items-start gap-3 p-3.5 rounded-2xl bg-slate-900/95 dark:bg-slate-800/95 text-white border border-emerald-500/40 shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-top-3 duration-200"
        >
          <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
            <Bell className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
              {toast.isTest
                ? (isSw ? 'Jaribio la Arifa' : 'Test Alert')
                : (isSw ? 'Mauzo Mapya!' : 'New Sale!')}
            </p>
            <p className="text-sm font-extrabold text-white truncate">
              {formatSaleAmount(toast.totalAmount, toast.currency || currency)}
            </p>
            <p className="text-[11px] text-slate-300 truncate mt-0.5">
              {[
                toast.branchName,
                toast.cashierName,
                toast.paymentMethod,
                typeof toast.itemCount === 'number' && toast.itemCount > 0
                  ? (isSw ? `Bidhaa ${toast.itemCount}` : `${toast.itemCount} item(s)`)
                  : '',
              ]
                .filter(Boolean)
                .join(' • ')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setToasts((prev) => prev.filter((t) => t.toastKey !== toast.toastKey))}
            className="text-slate-400 hover:text-white p-1 rounded-lg transition-colors shrink-0"
            aria-label={isSw ? 'Funga' : 'Dismiss'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
};
