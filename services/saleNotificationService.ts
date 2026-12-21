import { authFetch } from './authSession';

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

export interface ConnectedPushDevice {
  id: string;
  deviceLabel: string;
  username: string;
  role: string;
  updatedAt: string;
}

const PREF_ENABLED_KEY = 'nexus_sale_notif_enabled';
const PREF_SOUND_KEY = 'nexus_sale_notif_sound';
const ALERTS_STORAGE_PREFIX = 'nexus_sale_alerts_';
const MAX_RECENT_ALERTS = 20;
const MAX_SEEN_IDS = 250;

const seenSaleIds = new Set<string>();
let swMessageListenerBound = false;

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

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Device';
  const ua = navigator.userAgent || '';
  if (/iphone/i.test(ua)) return 'iPhone';
  if (/ipad/i.test(ua)) return 'iPad';
  if (/android/i.test(ua)) return 'Android Phone';
  if (/windows/i.test(ua)) return 'Windows PC';
  if (/macintosh|mac os x/i.test(ua)) return 'Mac';
  if (/linux/i.test(ua)) return 'Linux PC';
  return 'Browser Device';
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

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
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

export async function syncPushSubscriptionWithServer(opts?: {
  language?: string;
}): Promise<{ subscribed: boolean; deviceCount?: number }> {
  if (!isPushSupported() || Notification.permission !== 'granted' || !isSaleNotificationsEnabled()) {
    return { subscribed: false };
  }

  try {
    const keyRes = await authFetch('/api/push/public-key', { cache: 'no-store' });
    if (!keyRes.ok) return { subscribed: false };
    const keyJson = await keyRes.json().catch(() => null);
    if (!keyJson?.enabled || !keyJson?.publicKey) {
      return { subscribed: false };
    }

    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
    ]);
    if (!registration || !registration.pushManager) {
      return { subscribed: false };
    }

    const appServerKey = urlBase64ToUint8Array(keyJson.publicKey);
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey as BufferSource,
      });
    }

    const subRes = await authFetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: subscription.toJSON(),
        deviceLabel: detectDeviceLabel(),
        language: opts?.language === 'en' ? 'en' : 'sw',
      }),
    });

    if (!subRes.ok) return { subscribed: false };
    const subJson = await subRes.json().catch(() => null);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus:push-devices-updated', { detail: { deviceCount: subJson?.deviceCount } }));
    }
    return { subscribed: true, deviceCount: Number(subJson?.deviceCount || 0) };
  } catch {
    return { subscribed: false };
  }
}

export async function unsubscribeDeviceFromPush(): Promise<void> {
  if (!isPushSupported()) return;
  try {
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
    ]);
    const subscription = registration ? await registration.pushManager?.getSubscription() : null;
    if (subscription) {
      const endpoint = subscription.endpoint;
      await authFetch('/api/push/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint }),
      }).catch(() => {});
      await subscription.unsubscribe().catch(() => {});
    }
  } catch {
    // Ignore unsubscribe errors during logout
  }
}

export async function getPushDeviceStatus(): Promise<{ deviceCount: number; devices: ConnectedPushDevice[] }> {
  try {
    const res = await authFetch('/api/push/status', { cache: 'no-store' });
    if (!res.ok) return { deviceCount: 0, devices: [] };
    const json = await res.json().catch(() => null);
    return {
      deviceCount: Number(json?.deviceCount || 0),
      devices: Array.isArray(json?.devices) ? json.devices : [],
    };
  } catch {
    return { deviceCount: 0, devices: [] };
  }
}

export async function triggerTestPushAllDevices(opts: {
  language?: string;
  storeName?: string;
}): Promise<{ ok: boolean; sent: number; deviceCount: number }> {
  try {
    const res = await authFetch('/api/push/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        language: opts.language === 'en' ? 'en' : 'sw',
        storeName: opts.storeName || 'Nexus POS',
      }),
    });
    if (!res.ok) return { ok: false, sent: 0, deviceCount: 0 };
    const json = await res.json().catch(() => null);
    return {
      ok: Boolean(json?.success),
      sent: Number(json?.sent || 0),
      deviceCount: Number(json?.deviceCount || 0),
    };
  } catch {
    return { ok: false, sent: 0, deviceCount: 0 };
  }
}

export async function requestSaleNotificationPermission(opts?: {
  language?: string;
}): Promise<NotificationPermission | 'unsupported'> {
  if (!isBrowserNotificationSupported()) return 'unsupported';
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted') {
      setSaleNotificationsEnabled(true);
      void syncPushSubscriptionWithServer({ language: opts?.language });
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus:sale-notif-prefs-changed'));
    }
    return result;
  } catch {
    return Notification.permission;
  }
}

export function bindServiceWorkerSaleListener(getContext: () => {
  tenantId: string;
  language: string;
  storeName?: string;
}): void {
  if (swMessageListenerBound || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  swMessageListenerBound = true;
  navigator.serviceWorker.addEventListener('message', (event) => {
    const data = event?.data;
    if (data?.type === 'NEXUS_PUSH_SALE' && data.sale && data.sale.id) {
      const ctx = getContext();
      void notifySaleCreated(data.sale, {
        tenantId: ctx.tenantId,
        language: ctx.language,
        currency: data.sale.currency || 'TZS',
        storeName: ctx.storeName,
        skipNativeOs: true,
      });
    }
  });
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
    skipNativeOs?: boolean;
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

  if (!sale.isTest) {
    const existing = getRecentSaleAlerts(opts.tenantId);
    if (!existing.some((a) => a.id === enriched.id)) {
      saveRecentSaleAlerts(opts.tenantId, [enriched, ...existing]);
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nexus:sale-notification', { detail: enriched }));
  }

  if (isSaleSoundEnabled() || sale.isTest) {
    playSaleChime();
  }

  if (!opts.skipNativeOs) {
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
}

export async function sendTestSaleNotification(opts: {
  tenantId?: string;
  language?: string;
  currency?: string;
  storeName?: string;
}): Promise<{ osShown: boolean; pushSent: number; deviceCount: number; permission: NotificationPermission | 'unsupported' }> {
  let perm = getNotificationPermission();
  if (perm === 'default') {
    perm = await requestSaleNotificationPermission({ language: opts.language });
  } else if (perm === 'granted') {
    await syncPushSubscriptionWithServer({ language: opts.language });
  }

  const pushRes = await triggerTestPushAllDevices({
    language: opts.language,
    storeName: opts.storeName,
  });

  if (!pushRes.ok || pushRes.sent === 0) {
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
  }

  return {
    osShown: perm === 'granted',
    pushSent: pushRes.sent,
    deviceCount: pushRes.deviceCount,
    permission: perm,
  };
}
