import React, { useEffect, useRef, useState } from 'react';
import { Bell, BellOff, CheckCircle2, Smartphone, Volume2, VolumeX, Trash2, Sparkles } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import {
  SaleNotificationPayload,
  clearSaleAlerts,
  formatSaleAmount,
  getNotificationPermission,
  getRecentSaleAlerts,
  isBrowserNotificationSupported,
  isIOSNotInstalled,
  isSaleNotificationsEnabled,
  isSaleSoundEnabled,
  markAllSaleAlertsRead,
  requestSaleNotificationPermission,
  sendTestSaleNotification,
  setSaleNotificationsEnabled,
  setSaleSoundEnabled,
} from '../services/saleNotificationService';

interface SaleNotificationBellProps {
  variant?: 'header' | 'mobile-header';
}

export const SaleNotificationBell: React.FC<SaleNotificationBellProps> = ({ variant = 'header' }) => {
  const { settings, user, activeBranch } = useStore();
  const isSw = (settings?.language || 'sw') === 'sw';
  const tenantId = user?.tenantId || settings?.tenantId || 'default';
  const currency = 'TZS';

  const [isOpen, setIsOpen] = useState(false);
  const [enabled, setEnabled] = useState<boolean>(() => isSaleNotificationsEnabled());
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isSaleSoundEnabled());
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermission()
  );
  const [alerts, setAlerts] = useState<SaleNotificationPayload[]>(() => getRecentSaleAlerts(tenantId));
  const [testFeedback, setTestFeedback] = useState<string>('');
  const containerRef = useRef<HTMLDivElement>(null);

  const unreadCount = alerts.filter((a) => !a.read).length;
  const iosNeedsInstall = isIOSNotInstalled();

  useEffect(() => {
    setAlerts(getRecentSaleAlerts(tenantId));
  }, [tenantId]);

  useEffect(() => {
    const syncAlerts = () => setAlerts(getRecentSaleAlerts(tenantId));
    const syncPrefs = () => {
      setEnabled(isSaleNotificationsEnabled());
      setSoundEnabled(isSaleSoundEnabled());
      setPermission(getNotificationPermission());
    };
    window.addEventListener('nexus:sale-alerts-updated', syncAlerts);
    window.addEventListener('nexus:sale-notif-prefs-changed', syncPrefs);
    return () => {
      window.removeEventListener('nexus:sale-alerts-updated', syncAlerts);
      window.removeEventListener('nexus:sale-notif-prefs-changed', syncPrefs);
    };
  }, [tenantId]);

  useEffect(() => {
    const onOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, []);

  const handleToggleOpen = () => {
    const next = !isOpen;
    setIsOpen(next);
    setTestFeedback('');
    if (next && unreadCount > 0) {
      markAllSaleAlertsRead(tenantId);
    }
  };

  const handleToggleEnabled = () => {
    const next = !enabled;
    setSaleNotificationsEnabled(next);
    setEnabled(next);
    if (next && getNotificationPermission() === 'default') {
      void requestSaleNotificationPermission().then((p) => setPermission(p));
    }
  };

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSaleSoundEnabled(next);
    setSoundEnabled(next);
  };

  const handleRequestPermission = async () => {
    const res = await requestSaleNotificationPermission();
    setPermission(res);
    if (res === 'granted') {
      setTestFeedback(
        isSw
          ? 'Notification zimewashwa kwenye kifaa hiki!'
          : 'Notifications enabled on this device!'
      );
    } else if (res === 'denied') {
      setTestFeedback(
        isSw
          ? 'Umezuia notification kwenye browser. Ruhusu kwenye Settings ya site/simu.'
          : 'Notifications are blocked in your browser site settings.'
      );
    }
  };

  const handleTest = async () => {
    const result = await sendTestSaleNotification({
      tenantId,
      language: settings?.language || 'sw',
      currency,
      storeName: activeBranch?.name || settings?.storeName || 'Nexus POS',
    });
    setPermission(result.permission);
    if (result.osShown) {
      setTestFeedback(
        isSw ? 'Arifa ya jaribio imetumwa!' : 'Test notification sent!'
      );
    } else if (result.permission === 'denied') {
      setTestFeedback(
        isSw
          ? 'Arifa ya ndani imeonekana. Ruhusu browser notifications ili zitokee hata nje ya app.'
          : 'In-app toast shown. Allow browser notifications for system alerts.'
      );
    } else {
      setTestFeedback(
        isSw
          ? 'Arifa ya ndani imeonekana!'
          : 'In-app notification shown!'
      );
    }
  };

  const isMobile = variant === 'mobile-header';

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={handleToggleOpen}
        className={
          isMobile
            ? 'relative p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0'
            : `relative flex items-center justify-center p-2 rounded-full border transition-all shadow-xs shrink-0 ${
                enabled
                  ? 'bg-emerald-50/90 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100'
                  : 'bg-gray-100 dark:bg-slate-800 text-gray-500 dark:text-gray-400 border-gray-200 dark:border-slate-700 hover:bg-gray-200'
              }`
        }
        title={isSw ? 'Arifa za Mauzo (Simu & Kompyuta)' : 'Sale Notifications (Phone & Computer)'}
        aria-label={isSw ? 'Arifa za Mauzo' : 'Sale Notifications'}
      >
        {enabled ? <Bell className="w-4 h-4 shrink-0" /> : <BellOff className="w-4 h-4 shrink-0" />}
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center shadow-xs">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          className={`${
            isMobile ? 'fixed right-3 left-3 sm:left-auto sm:w-80 top-[68px]' : 'absolute right-0 mt-2 w-80'
          } bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-slate-800 p-3.5 z-[90] font-sans`}
        >
          <div className="flex items-center justify-between pb-2.5 mb-2.5 border-b border-gray-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <Bell className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-gray-900 dark:text-white">
                  {isSw ? 'Arifa za Mauzo' : 'Sale Notifications'}
                </h4>
                <p className="text-[10px] text-gray-400">
                  {isSw ? 'Kompyuta & Simu (Real-time)' : 'Computer & Phone (Real-time)'}
                </p>
              </div>
            </div>
            {alerts.length > 0 && (
              <button
                type="button"
                onClick={() => clearSaleAlerts(tenantId)}
                className="p-1.5 text-gray-400 hover:text-rose-500 rounded-lg transition-colors"
                title={isSw ? 'Futa historia' : 'Clear history'}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="space-y-2 mb-3">
            <div className="flex items-center justify-between px-2.5 py-2 rounded-xl bg-gray-50 dark:bg-slate-800/70">
              <span className="text-xs font-semibold text-gray-700 dark:text-gray-200">
                {isSw ? 'Pokea arifa za mauzo' : 'Enable sale alerts'}
              </span>
              <button
                type="button"
                onClick={handleToggleEnabled}
                className={`w-10 h-6 rounded-full p-0.5 transition-colors ${
                  enabled ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-slate-600'
                }`}
                aria-pressed={enabled}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    enabled ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between px-2.5 py-2 rounded-xl bg-gray-50 dark:bg-slate-800/70">
              <span className="text-xs font-semibold text-gray-700 dark:text-gray-200 flex items-center gap-1.5">
                {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-emerald-500" /> : <VolumeX className="w-3.5 h-3.5 text-gray-400" />}
                <span>{isSw ? 'Sauti ya arifa' : 'Alert sound'}</span>
              </span>
              <button
                type="button"
                onClick={handleToggleSound}
                className={`w-10 h-6 rounded-full p-0.5 transition-colors ${
                  soundEnabled ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-slate-600'
                }`}
                aria-pressed={soundEnabled}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    soundEnabled ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {isBrowserNotificationSupported() && permission === 'default' && (
              <button
                type="button"
                onClick={handleRequestPermission}
                className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors shadow-xs"
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>
                  {isSw ? 'Washa Notification za Simu / PC' : 'Allow Phone / PC Notifications'}
                </span>
              </button>
            )}

            {permission === 'granted' && (
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {isSw
                    ? 'Notification za simu/kompyuta zimewashwa'
                    : 'Device notifications are active'}
                </span>
              </div>
            )}

            {permission === 'denied' && (
              <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-xl px-2.5 py-2 leading-snug">
                {isSw
                  ? 'Browser imezuia notification. Fungua Settings ya site kwenye browser yako na uweke "Allow Notifications".'
                  : 'Notifications are blocked in your browser. Enable them in site settings.'}
              </p>
            )}

            {iosNeedsInstall && (
              <p className="text-[11px] text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 rounded-xl px-2.5 py-2 leading-snug">
                {isSw
                  ? 'Kwenye iPhone: Bonyeza Share kisha "Add to Home Screen" ili upokee notification za simu moja kwa moja.'
                  : 'On iPhone: Tap Share then "Add to Home Screen" to receive native push alerts.'}
              </p>
            )}

            <button
              type="button"
              onClick={handleTest}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl border border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-800 text-gray-700 dark:text-gray-200 text-xs font-semibold transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              <span>{isSw ? 'Jaribu Notification' : 'Test Notification'}</span>
            </button>

            {testFeedback && (
              <p className="text-[11px] text-center text-emerald-600 dark:text-emerald-400 font-medium">
                {testFeedback}
              </p>
            )}
          </div>

          <div className="border-t border-gray-100 dark:border-slate-800 pt-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block mb-1.5 px-1">
              {isSw ? 'Mauzo ya hivi karibuni' : 'Recent sales'}
            </span>
            {alerts.length === 0 ? (
              <p className="text-[11px] text-gray-400 text-center py-4">
                {isSw
                  ? 'Bado hakuna arifa mpya za mauzo.'
                  : 'No recent sale alerts yet.'}
              </p>
            ) : (
              <div className="max-h-52 overflow-y-auto space-y-1.5 pr-0.5">
                {alerts.slice(0, 10).map((alert) => (
                  <div
                    key={alert.id}
                    className="px-2.5 py-2 rounded-xl bg-gray-50/90 dark:bg-slate-800/50 border border-gray-100 dark:border-slate-800 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400 truncate">
                        {formatSaleAmount(alert.totalAmount, alert.currency || currency)}
                      </p>
                      <p className="text-[10px] text-gray-500 dark:text-gray-400 truncate">
                        {[alert.branchName, alert.cashierName, alert.paymentMethod]
                          .filter(Boolean)
                          .join(' • ') || (isSw ? 'Mauzo' : 'Sale')}
                      </p>
                    </div>
                    <span className="text-[10px] text-gray-400 shrink-0">
                      {alert.receivedAt
                        ? new Date(alert.receivedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
