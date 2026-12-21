export interface SaleNotificationPayload {
  id: string;
  totalAmount: number;
  currency?: string;
  paymentMethod?: string;
  status?: string;
  branchId?: string;
  branchName?: string;
  cashierName?: string;
  itemCount?: number;
  date?: string;
  receivedAt?: string;
  read?: boolean;
  isTest?: boolean;
}

const PREF_ENABLED_KEY = 'nexus_sale_notif_enabled';
const PREF_SOUND_KEY = 'nexus_sale_notif_sound';
const ALERTS_STORAGE_PREFIX = 'nexus_sale_alerts_';
const MAX_RECENT_ALERTS = 20;
const MAX_SEEN_IDS = 250;

const seenSaleIds = new Set<string>();

function safeGet(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function isSaleNotificationsEnabled(): boolean {
  const raw = safeGet(PREF_ENABLED_KEY);
  return raw === null ? true : raw === '1';
}

export function setSaleNotificationsEnabled(enabled: boolean): void {
  safeSet(PREF_ENABLED_KEY, enabled ? '1' : '0');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nexus:sale-notif-prefs-changed'));
  }
}

export function isSaleSoundEnabled(): boolean {
  const raw = safeGet(PREF_SOUND_KEY);
  return raw === null ? true : raw === '1';
}

export function setSaleSoundEnabled(enabled: boolean): void {
  safeSet(PREF_SOUND_KEY, enabled ? '1' : '0');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nexus:sale-notif-prefs-changed'));
  }
}

export function isBrowserNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isBrowserNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export function isIOSNotInstalled(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent.toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(ua);
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;
  return isIOS && !isStandalone;
}

export async function requestSaleNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!isBrowserNotificationSupported()) return 'unsupported';
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted') {
      setSaleNotificationsEnabled(true);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus:sale-notif-prefs-changed'));
    }
    return result;
  } catch {
    return Notification.permission;
  }
}

export function playSaleChime(): void {
  try {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;

    const playTone = (freq: number, startOffset: number, duration: number, gainPeak: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    // Crisp dual-tone register chime
    playTone(880, 0, 0.22, 0.12);
    playTone(1174.66, 0.11, 0.32, 0.14);

    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 800);
  } catch {
    // Ignore autoplay/audio device restrictions
  }
}

function getAlertsKey(tenantId?: string): string {
  const safeTenant = (tenantId || 'default').trim() || 'default';
  return `${ALERTS_STORAGE_PREFIX}${safeTenant}`;
}

export function getRecentSaleAlerts(tenantId?: string): SaleNotificationPayload[] {
  const raw = safeGet(getAlertsKey(tenantId));
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_RECENT_ALERTS) : [];
  } catch {
    return [];
  }
}

function saveRecentSaleAlerts(tenantId: string | undefined, alerts: SaleNotificationPayload[]): void {
  safeSet(getAlertsKey(tenantId), JSON.stringify(alerts.slice(0, MAX_RECENT_ALERTS)));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nexus:sale-alerts-updated', { detail: { tenantId: tenantId || 'default' } }));
  }
}

export function markAllSaleAlertsRead(tenantId?: string): void {
  const current = getRecentSaleAlerts(tenantId);
  if (current.length === 0) return;
  const updated = current.map((a) => ({ ...a, read: true }));
  saveRecentSaleAlerts(tenantId, updated);
}

export function clearSaleAlerts(tenantId?: string): void {
  saveRecentSaleAlerts(tenantId, []);
}

export function formatSaleAmount(amount: number, currency = 'TZS'): string {
  const num = Number.isFinite(amount) ? amount : 0;
  try {
    return `${currency} ${Math.round(num).toLocaleString()}`;
  } catch {
    return `${currency} ${num}`;
  }
}

function trackSeenId(id: string): boolean {
  if (!id) return true;
  if (seenSaleIds.has(id)) return false;
  seenSaleIds.add(id);
  if (seenSaleIds.size > MAX_SEEN_IDS) {
    const first = seenSaleIds.values().next().value;
    if (first) seenSaleIds.delete(first);
  }
  return true;
}

async function showNativeOsNotification(
  title: string,
  body: string,
  tag: string
): Promise<boolean> {
  if (!isBrowserNotificationSupported() || Notification.permission !== 'granted') {
    return false;
  }

  const options: NotificationOptions & { vibrate?: number[]; renotify?: boolean } = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
    renotify: false,
    vibrate: [150, 80, 150],
    data: { url: '/' },
  };

  // Prefer Service Worker registration (required on Android Chrome & installed PWAs)
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
      ]);
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return true;
      }
    } catch {
      // Fall through to desktop Notification constructor
    }
  }

  try {
    const n = new Notification(title, options);
    n.onclick = () => {
      try {
        window.focus();
        n.close();
      } catch {
        // ignore
      }
    };
    return true;
  } catch {
    return false;
  }
}

export async function notifySaleCreated(
  sale: SaleNotificationPayload,
  opts: {
    tenantId?: string;
    language?: string;
    currency?: string;
    storeName?: string;
    skipDedupe?: boolean;
  } = {}
): Promise<void> {
  if (!sale || !sale.id) return;
  if (!isSaleNotificationsEnabled() && !sale.isTest) return;

  if (!opts.skipDedupe && !sale.isTest && !trackSeenId(String(sale.id))) {
    return;
  }

  const sw = (opts.language || 'sw') === 'sw';
  const currency = sale.currency || opts.currency || 'TZS';
  const formattedTotal = formatSaleAmount(Number(sale.totalAmount || 0), currency);

  const enriched: SaleNotificationPayload = {
    ...sale,
    currency,
    receivedAt: new Date().toISOString(),
    read: false,
  };

  // Persist into per-tenant alert feed (skip test alerts)
  if (!sale.isTest) {
    const existing = getRecentSaleAlerts(opts.tenantId);
    if (!existing.some((a) => a.id === enriched.id)) {
      saveRecentSaleAlerts(opts.tenantId, [enriched, ...existing]);
    }
  }

  // Always dispatch in-app toast event
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nexus:sale-notification', { detail: enriched }));
  }

  if (isSaleSoundEnabled() || sale.isTest) {
    playSaleChime();
  }

  const titlePrefix = sale.isTest
    ? (sw ? 'Jaribio la Arifa ya Mauzo' : 'Test Sale Alert')
    : (sw ? 'Mauzo Mapya!' : 'New Sale!');
  const title = `${titlePrefix} — ${formattedTotal}`;

  const parts: string[] = [];
  if (sale.branchName) parts.push(sale.branchName);
  if (sale.cashierName) parts.push(sale.cashierName);
  if (sale.paymentMethod) parts.push(sale.paymentMethod);
  if (typeof sale.itemCount === 'number' && sale.itemCount > 0) {
    parts.push(sw ? `Bidhaa ${sale.itemCount}` : `${sale.itemCount} item(s)`);
  }
  const body =
    parts.length > 0
      ? parts.join(' • ')
      : (opts.storeName || (sw ? 'Muamala mpya umekamilika.' : 'A new sale has been completed.'));

  await showNativeOsNotification(title, body, `nexus-sale-${sale.id}`);
}

export async function sendTestSaleNotification(opts: {
  tenantId?: string;
  language?: string;
  currency?: string;
  storeName?: string;
}): Promise<{ osShown: boolean; permission: NotificationPermission | 'unsupported' }> {
  let perm = getNotificationPermission();
  if (perm === 'default') {
    perm = await requestSaleNotificationPermission();
  }

  const testSale: SaleNotificationPayload = {
    id: `test_${Date.now()}`,
    totalAmount: 45000,
    currency: opts.currency || 'TZS',
    paymentMethod: 'CASH',
    status: 'COMPLETED',
    branchName: opts.storeName || 'Tawi Kuu',
    cashierName: (opts.language || 'sw') === 'sw' ? 'Keshia' : 'Cashier',
    itemCount: 3,
    date: new Date().toISOString(),
    isTest: true,
  };

  await notifySaleCreated(testSale, { ...opts, skipDedupe: true });

  return {
    osShown: perm === 'granted',
    permission: perm,
  };
}
