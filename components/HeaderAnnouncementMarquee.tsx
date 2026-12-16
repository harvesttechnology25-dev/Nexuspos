import React, { useEffect, useRef, useState } from 'react';
import { Megaphone, X, AlertTriangle, CheckCircle2, Info, Flame } from 'lucide-react';
import { PlatformAnnouncement } from '../types';

interface HeaderAnnouncementMarqueeProps {
  language?: 'en' | 'sw';
  isVendorAccount?: boolean;
  /** When passed (e.g. inside Vendor Portal live preview), skips fetching/scheduling and renders this preview directly. */
  previewAnnouncement?: PlatformAnnouncement | null;
}

const getIntervalMs = (announcement: PlatformAnnouncement): number => {
  const val = Number(announcement.intervalValue || 0);
  if (!Number.isFinite(val) || val <= 0) return 0;
  const multiplier =
    announcement.intervalUnit === 'HOURS'
      ? 3600000
      : announcement.intervalUnit === 'MINUTES'
      ? 60000
      : 1000;
  return Math.max(5000, Math.round(val * multiplier));
};

const getThemeStyles = (theme: PlatformAnnouncement['theme']) => {
  switch (theme) {
    case 'SUCCESS':
      return {
        bar: 'bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 text-white border-emerald-500/40',
        badge: 'bg-white/20 text-white border-white/25',
        icon: CheckCircle2,
      };
    case 'WARNING':
      return {
        bar: 'bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 text-white border-amber-400/40',
        badge: 'bg-black/15 text-white border-white/25',
        icon: AlertTriangle,
      };
    case 'URGENT':
      return {
        bar: 'bg-gradient-to-r from-rose-600 via-red-600 to-rose-700 text-white border-rose-500/40',
        badge: 'bg-white/20 text-white border-white/30',
        icon: Flame,
      };
    case 'INFO':
    default:
      return {
        bar: 'bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 text-white border-blue-500/40',
        badge: 'bg-white/20 text-white border-white/25',
        icon: Info,
      };
  }
};

const getSpeedClass = (speed: PlatformAnnouncement['scrollSpeed']) => {
  if (speed === 'SLOW') return 'nexus-marquee-slow';
  if (speed === 'FAST') return 'nexus-marquee-fast';
  return 'nexus-marquee-normal';
};

export const HeaderAnnouncementMarquee: React.FC<HeaderAnnouncementMarqueeProps> = ({
  language = 'sw',
  isVendorAccount = false,
  previewAnnouncement,
}) => {
  const isPreview = previewAnnouncement !== undefined;
  const [liveAnnouncement, setLiveAnnouncement] = useState<PlatformAnnouncement | null>(null);
  const [isVisibleInCycle, setIsVisibleInCycle] = useState(true);
  const [dismissedContinuousKey, setDismissedContinuousKey] = useState<string | null>(null);
  const cycleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const announcement = isPreview ? previewAnnouncement : liveAnnouncement;

  // Fetch active platform announcement & listen for real-time SSE broadcasts
  useEffect(() => {
    if (isPreview || isVendorAccount) return;

    let cancelled = false;
    const loadAnnouncement = async () => {
      try {
        const res = await fetch(`/api/announcement?_t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) {
          setLiveAnnouncement(data?.announcement || null);
        }
      } catch {
        // Ignore transient network errors
      }
    };

    loadAnnouncement();
    const pollId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadAnnouncement();
      }
    }, 60000);

    const handleRealtimeUpdate = (evt: Event) => {
      const custom = evt as CustomEvent<PlatformAnnouncement | null>;
      setLiveAnnouncement(custom.detail || null);
      setDismissedContinuousKey(null);
    };

    window.addEventListener('nexus-announcement-updated', handleRealtimeUpdate);

    return () => {
      cancelled = true;
      clearInterval(pollId);
      window.removeEventListener('nexus-announcement-updated', handleRealtimeUpdate);
    };
  }, [isPreview, isVendorAccount]);

  // Schedule visibility according to Vendor-configured repeat time interval
  useEffect(() => {
    if (cycleTimerRef.current) {
      clearTimeout(cycleTimerRef.current);
      cycleTimerRef.current = null;
    }

    if (isPreview) {
      setIsVisibleInCycle(true);
      return;
    }

    if (isVendorAccount || !announcement || !announcement.enabled || !announcement.message?.trim()) {
      setIsVisibleInCycle(false);
      return;
    }

    const intervalMs = getIntervalMs(announcement);
    if (intervalMs <= 0) {
      // Continuous scrolling mode
      setIsVisibleInCycle(true);
      return;
    }

    const showDurationMs = Math.max(10000, Math.min(600000, (announcement.displayDurationSeconds || 30) * 1000));
    let active = true;

    const startShowPhase = () => {
      if (!active) return;
      setIsVisibleInCycle(true);
      cycleTimerRef.current = setTimeout(() => {
        if (!active) return;
        setIsVisibleInCycle(false);
        cycleTimerRef.current = setTimeout(() => {
          startShowPhase();
        }, intervalMs);
      }, showDurationMs);
    };

    startShowPhase();

    return () => {
      active = false;
      if (cycleTimerRef.current) {
        clearTimeout(cycleTimerRef.current);
        cycleTimerRef.current = null;
      }
    };
  }, [
    isPreview,
    isVendorAccount,
    announcement?.enabled,
    announcement?.message,
    announcement?.intervalValue,
    announcement?.intervalUnit,
    announcement?.displayDurationSeconds,
    announcement?.updatedAt,
  ]);

  if (!isPreview && isVendorAccount) return null;
  if (!announcement) return null;
  if (!isPreview && (!announcement.enabled || !announcement.message?.trim())) return null;

  const continuousKey = `${announcement.updatedAt || ''}|${announcement.message}`;
  const isContinuous = getIntervalMs(announcement) <= 0;

  if (!isPreview) {
    if (!isVisibleInCycle) return null;
    if (isContinuous && dismissedContinuousKey === continuousKey) return null;
  }

  const handleDismissCurrentCycle = () => {
    if (isPreview) return;
    if (isContinuous) {
      setDismissedContinuousKey(continuousKey);
      return;
    }
    // Hide immediately and wait for the configured interval before reappearing
    if (cycleTimerRef.current) {
      clearTimeout(cycleTimerRef.current);
      cycleTimerRef.current = null;
    }
    setIsVisibleInCycle(false);
    const intervalMs = getIntervalMs(announcement);
    const showDurationMs = Math.max(10000, Math.min(600000, (announcement.displayDurationSeconds || 30) * 1000));
    const scheduleNext = () => {
      setIsVisibleInCycle(true);
      cycleTimerRef.current = setTimeout(() => {
        setIsVisibleInCycle(false);
        cycleTimerRef.current = setTimeout(scheduleNext, intervalMs);
      }, showDurationMs);
    };
    cycleTimerRef.current = setTimeout(scheduleNext, intervalMs);
  };

  const styles = getThemeStyles(announcement.theme);
  const ThemeIcon = styles.icon;
  const speedClass = getSpeedClass(announcement.scrollSpeed);
  const displayBadge =
    announcement.title?.trim() || (language === 'sw' ? 'TANGAZO' : 'NOTICE');
  const displayMessage =
    announcement.message?.trim() ||
    (language === 'sw'
      ? 'Andika ujumbe wa tangazo lako hapa ili kuona jinsi litakavyotembea kwenye header...'
      : 'Type your announcement message to preview how it scrolls across the header...');

  return (
    <div
      role="status"
      aria-live="polite"
      className={`w-full border-b shadow-sm no-print ${styles.bar} ${isPreview ? 'rounded-xl overflow-hidden' : ''}`}
    >
      <div className="flex items-center gap-2 px-2.5 sm:px-4 h-9">
        <div
          className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-black tracking-wide uppercase ${styles.badge}`}
        >
          <Megaphone className="w-3.5 h-3.5 animate-pulse shrink-0" />
          <span className="max-w-[140px] truncate">{displayBadge}</span>
        </div>

        <div
          className="nexus-marquee-container flex-1 min-w-0"
          title={language === 'sw' ? 'Weka kipanya juu ili kusimamisha na kusoma' : 'Hover to pause and read'}
        >
          <div className={`nexus-marquee-track ${speedClass} text-xs sm:text-sm font-semibold tracking-wide`}>
            <ThemeIcon className="w-3.5 h-3.5 mr-2 shrink-0 opacity-90" />
            <span>{displayMessage}</span>
          </div>
        </div>

        {!isPreview && (
          <button
            type="button"
            onClick={handleDismissCurrentCycle}
            className="shrink-0 p-1 rounded-full hover:bg-white/20 transition-colors text-white/90 hover:text-white"
            aria-label={language === 'sw' ? 'Funga tangazo kwa sasa' : 'Dismiss announcement'}
            title={
              isContinuous
                ? language === 'sw'
                  ? 'Funga tangazo'
                  : 'Dismiss announcement'
                : language === 'sw'
                ? 'Funga kwa mzunguko huu (litarudi tena baada ya muda uliowekwa)'
                : 'Dismiss for this cycle (will reappear after the scheduled interval)'
            }
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};
