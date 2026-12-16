import React, { useEffect, useState, useCallback } from 'react';
import {
  Megaphone,
  Save,
  RefreshCw,
  Clock,
  Gauge,
  Palette,
  Power,
  CheckCircle2,
  AlertCircle,
  Eye,
  Trash2,
} from 'lucide-react';
import { authFetch, setSessionToken } from '../services/authSession';
import {
  AnnouncementIntervalUnit,
  AnnouncementScrollSpeed,
  AnnouncementTheme,
  PlatformAnnouncement,
} from '../types';
import { HeaderAnnouncementMarquee } from './HeaderAnnouncementMarquee';

interface VendorAnnouncementTabProps {
  language?: 'en' | 'sw';
  onStatusChange?: (enabled: boolean) => void;
}

const DEFAULT_ANNOUNCEMENT: PlatformAnnouncement = {
  enabled: false,
  title: 'TANGAZO MUHIMU',
  message: '',
  theme: 'INFO',
  intervalValue: 5,
  intervalUnit: 'MINUTES',
  displayDurationSeconds: 30,
  scrollSpeed: 'NORMAL',
};

const INTERVAL_PRESETS: Array<{
  labelSw: string;
  labelEn: string;
  value: number;
  unit: AnnouncementIntervalUnit;
}> = [
  { labelSw: 'Muda Wote (Bila Kusimama)', labelEn: 'Continuous (Always On)', value: 0, unit: 'MINUTES' },
  { labelSw: 'Kila Sekunde 30', labelEn: 'Every 30 Secs', value: 30, unit: 'SECONDS' },
  { labelSw: 'Kila Dakika 1', labelEn: 'Every 1 Min', value: 1, unit: 'MINUTES' },
  { labelSw: 'Kila Dakika 5', labelEn: 'Every 5 Mins', value: 5, unit: 'MINUTES' },
  { labelSw: 'Kila Dakika 15', labelEn: 'Every 15 Mins', value: 15, unit: 'MINUTES' },
  { labelSw: 'Kila Dakika 30', labelEn: 'Every 30 Mins', value: 30, unit: 'MINUTES' },
  { labelSw: 'Kila Saa 1', labelEn: 'Every 1 Hour', value: 1, unit: 'HOURS' },
];

const DURATION_PRESETS = [20, 30, 45, 60, 120];

export const VendorAnnouncementTab: React.FC<VendorAnnouncementTabProps> = ({
  language = 'sw',
  onStatusChange,
}) => {
  const isSw = language === 'sw';
  const [form, setForm] = useState<PlatformAnnouncement>(DEFAULT_ANNOUNCEMENT);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadAnnouncement = useCallback(async () => {
    setIsLoading(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/announcement?_t=${Date.now()}`, { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && data?.announcement) {
        const merged: PlatformAnnouncement = {
          ...DEFAULT_ANNOUNCEMENT,
          ...data.announcement,
        };
        setForm(merged);
        onStatusChange?.(Boolean(merged.enabled && merged.message?.trim()));
      } else {
        setForm(DEFAULT_ANNOUNCEMENT);
        onStatusChange?.(false);
      }
    } catch {
      setFeedback({
        type: 'error',
        text: isSw
          ? 'Imeshindwa kupakia mipangilio ya tangazo kutoka server.'
          : 'Failed to load announcement configuration from server.',
      });
    } finally {
      setIsLoading(false);
    }
  }, [isSw, onStatusChange]);

  useEffect(() => {
    loadAnnouncement();
  }, [loadAnnouncement]);

  const postAnnouncementWithAuthRetry = async (payload: PlatformAnnouncement): Promise<Response> => {
    let res = await authFetch('/api/vendor/announcement', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (res.status === 401) {
      // Attempt to restore fresh session token from HttpOnly session cookie and retry once
      try {
        const sessRes = await fetch('/api/auth/session', {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
          headers: { 'X-Requested-With': 'XMLHttpRequest' },
        });
        if (sessRes.ok) {
          const sessData = await sessRes.json().catch(() => null);
          if (sessData?.authenticated && sessData?.token) {
            setSessionToken(sessData.token);
            res = await authFetch('/api/vendor/announcement', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });
          }
        }
      } catch {
        // Fall through to error handling below
      }
    }

    return res;
  };

  const handleSave = async (overrideForm?: PlatformAnnouncement) => {
    const payload = overrideForm || {
      ...form,
      enabled: true,
    };
    setFeedback(null);

    if (payload.enabled && !payload.message.trim()) {
      setFeedback({
        type: 'error',
        text: isSw
          ? 'Tafadhali andika ujumbe wa tangazo kabla ya kuliwasha na kulihifadhi.'
          : 'Please enter an announcement message before enabling and publishing.',
      });
      return;
    }

    setIsSaving(true);
    try {
      const res = await postAnnouncementWithAuthRetry(payload);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401) {
          throw new Error(
            isSw
              ? 'Kipindi chako cha kuingia (session) kimeisha. Tafadhali toka (Logout) kisha ingia tena kama Vendor.'
              : 'Your session expired. Please log out and sign in again as Vendor.'
          );
        }
        throw new Error(data?.error || (isSw ? 'Imeshindwa kuhifadhi tangazo.' : 'Failed to save announcement.'));
      }
      if (data?.announcement) {
        setForm(data.announcement);
        onStatusChange?.(Boolean(data.announcement.enabled && data.announcement.message?.trim()));
      } else {
        setForm(payload);
        onStatusChange?.(Boolean(payload.enabled && payload.message?.trim()));
      }
      setFeedback({
        type: 'success',
        text: payload.enabled
          ? isSw
            ? 'Tangazo limehifadhiwa (ON) na linatembea sasa kwenye header za wamiliki wa biashara!'
            : 'Announcement saved (ON) and broadcast live to all business owners!'
          : isSw
          ? 'Tangazo limezimwa (OFF) na kuhifadhiwa.'
          : 'Announcement disabled (OFF) and saved.',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || (isSw ? 'Hitilafu wakati wa kuhifadhi tangazo.' : 'Error saving announcement.'),
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleEnabled = async () => {
    const nextEnabled = !form.enabled;
    if (nextEnabled && !form.message.trim()) {
      setForm((prev) => ({ ...prev, enabled: true }));
      setFeedback({
        type: 'error',
        text: isSw
          ? 'Andika ujumbe wa tangazo hapo chini kisha bonyeza "Hifadhi & Tangaza Sasa".'
          : 'Enter your announcement message below, then click "Save & Publish".',
      });
      return;
    }
    const updated: PlatformAnnouncement = {
      ...form,
      enabled: nextEnabled,
    };
    setForm(updated);
    await handleSave(updated);
  };

  const handleDisableKeepMessage = async () => {
    const disabled: PlatformAnnouncement = {
      ...form,
      enabled: false,
    };
    setForm(disabled);
    await handleSave(disabled);
  };

  const handleClearAndDisable = async () => {
    const cleared: PlatformAnnouncement = {
      ...form,
      enabled: false,
      message: '',
    };
    setForm(cleared);
    await handleSave(cleared);
  };

  const formatIntervalSummary = () => {
    const val = Number(form.intervalValue || 0);
    if (!Number.isFinite(val) || val <= 0) {
      return isSw
        ? 'Tangazo litapita kwa kutembea muda wote bila kusimama kwenye header za wamiliki wa biashara.'
        : 'The announcement will continuously scroll across business owners’ headers without stopping.';
    }
    const unitLabelSw =
      form.intervalUnit === 'HOURS'
        ? val === 1
          ? 'saa 1'
          : `masaa ${val}`
        : form.intervalUnit === 'MINUTES'
        ? `dakika ${val}`
        : `sekunde ${val}`;
    const unitLabelEn =
      form.intervalUnit === 'HOURS'
        ? `${val} ${val === 1 ? 'hour' : 'hours'}`
        : form.intervalUnit === 'MINUTES'
        ? `${val} ${val === 1 ? 'minute' : 'minutes'}`
        : `${val} ${val === 1 ? 'second' : 'seconds'}`;

    return isSw
      ? `Tangazo litaonekana likitembea kwa sekunde ${form.displayDurationSeconds}, kisha litajificha na kurudi tena baada ya kila ${unitLabelSw}.`
      : `The announcement will scroll for ${form.displayDurationSeconds}s, hide, and automatically reappear every ${unitLabelEn}.`;
  };

  const themeOptions: Array<{
    id: AnnouncementTheme;
    labelSw: string;
    labelEn: string;
    swatch: string;
  }> = [
    { id: 'INFO', labelSw: 'Bluu (Taarifa)', labelEn: 'Blue (Info)', swatch: 'bg-blue-600' },
    { id: 'SUCCESS', labelSw: 'Kijani (Ofa / Habari Njema)', labelEn: 'Green (Promo / Good News)', swatch: 'bg-emerald-600' },
    { id: 'WARNING', labelSw: 'Chungwa (Tahadhari)', labelEn: 'Amber (Warning)', swatch: 'bg-amber-500' },
    { id: 'URGENT', labelSw: 'Nyekundu (Dharura)', labelEn: 'Red (Urgent)', swatch: 'bg-rose-600' },
  ];

  const speedOptions: Array<{
    id: AnnouncementScrollSpeed;
    labelSw: string;
    labelEn: string;
  }> = [
    { id: 'SLOW', labelSw: 'Polepole (Rahisi Kusoma)', labelEn: 'Slow (Easy Read)' },
    { id: 'NORMAL', labelSw: 'Kawaida', labelEn: 'Normal' },
    { id: 'FAST', labelSw: 'Haraka', labelEn: 'Fast' },
  ];

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-200 dark:border-slate-800 p-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Megaphone className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-black text-gray-900 dark:text-white tracking-tight">
                {isSw ? 'Matangazo ya Header (Wamiliki wa Biashara)' : 'Header Announcements (Business Owners)'}
              </h2>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                {isSw
                  ? 'Weka tangazo litakalopita kwa kutembea (scrolling ticker) juu ya header za akaunti zote za wamiliki wa biashara, na panga muda wa kujirudia.'
                  : 'Publish a scrolling ticker announcement shown in every business owner’s header with configurable repeat intervals.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={loadAnnouncement}
              disabled={isLoading || isSaving}
              className="px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 hover:bg-gray-100 dark:hover:bg-slate-700 text-xs font-bold text-gray-700 dark:text-gray-200 flex items-center gap-1.5 transition-all"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>{isSw ? 'Onyesha Upya' : 'Refresh'}</span>
            </button>

            <button
              type="button"
              onClick={handleToggleEnabled}
              disabled={isSaving}
              className={`px-4 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 transition-all shadow-sm disabled:opacity-60 ${
                form.enabled
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Power className="w-4 h-4" />
              <span>
                {form.enabled
                  ? isSw
                    ? 'TANGAZO LIMEWASHWA (ON)'
                    : 'ANNOUNCEMENT ON'
                  : isSw
                  ? 'TANGAZO LIMEZIMWA (OFF)'
                  : 'ANNOUNCEMENT OFF'}
              </span>
            </button>
          </div>
        </div>

        {/* Feedback Alert */}
        {feedback && (
          <div
            className={`mt-5 px-4 py-3 rounded-2xl border flex items-center gap-2.5 text-sm font-semibold ${
              feedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}
      </div>

      {/* Live Preview Card */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-200 dark:border-slate-800 p-6 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-gray-800 dark:text-gray-200">
            <Eye className="w-4 h-4 text-blue-600" />
            <span>{isSw ? 'Muonekano wa Moja kwa Moja (Live Header Preview)' : 'Live Header Marquee Preview'}</span>
          </div>
          <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">
            {isSw ? 'Weka kipanya juu kusimamisha maandishi' : 'Hover over banner to pause'}
          </span>
        </div>

        <HeaderAnnouncementMarquee
          language={language}
          isVendorAccount={false}
          previewAnnouncement={form}
        />

        <p className="text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/40 rounded-xl px-3.5 py-2.5 flex items-center gap-2">
          <Clock className="w-4 h-4 shrink-0" />
          <span>{formatIntervalSummary()}</span>
        </p>
      </div>

      {/* Editor Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Content & Style */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-3xl border border-gray-200 dark:border-slate-800 p-6 shadow-sm space-y-5">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">
              {isSw ? 'Kichwa Kifupi cha Lebo (Hiari)' : 'Short Badge Title (Optional)'}
            </label>
            <input
              type="text"
              maxLength={80}
              value={form.title || ''}
              onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
              placeholder={isSw ? 'Mfano: TANGAZO MUHIMU, OFA YA MWEZI, MATENGENEZO' : 'e.g. IMPORTANT NOTICE, PROMO, MAINTENANCE'}
              className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 text-sm font-semibold text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                {isSw ? 'Ujumbe wa Tangazo (Utakaoonekana Ukitembea)' : 'Announcement Message (Scrolling Text)'}
              </label>
              <span className="text-xs font-semibold text-gray-400">
                {(form.message || '').length} / 1000
              </span>
            </div>
            <textarea
              rows={4}
              maxLength={1000}
              value={form.message || ''}
              onChange={(e) => setForm((prev) => ({ ...prev, message: e.target.value }))}
              placeholder={
                isSw
                  ? 'Mfano: Karibu Nexus POS! Kumbuka kulipia kifurushi chako kabla ya tarehe ya mwisho ili kuendelea kufurahia huduma bila usumbufu...'
                  : 'e.g. Welcome to Nexus POS! Please renew your subscription before expiry to avoid service interruption...'
              }
              className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 text-sm font-medium text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y"
            />
          </div>

          {/* Theme */}
          <div>
            <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2.5">
              <Palette className="w-3.5 h-3.5" />
              <span>{isSw ? 'Rangi ya Tangazo' : 'Banner Color Theme'}</span>
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {themeOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, theme: opt.id }))}
                  className={`p-3 rounded-xl border text-left transition-all flex items-center gap-2 ${
                    form.theme === opt.id
                      ? 'border-blue-600 ring-2 ring-blue-500/20 bg-blue-50/70 dark:bg-blue-950/40'
                      : 'border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className={`w-3.5 h-3.5 rounded-full shrink-0 ${opt.swatch}`} />
                  <span className="text-xs font-bold text-gray-800 dark:text-gray-200 leading-tight">
                    {isSw ? opt.labelSw : opt.labelEn}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Scroll Speed */}
          <div>
            <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2.5">
              <Gauge className="w-3.5 h-3.5" />
              <span>{isSw ? 'Kasi ya Kutembea (Scroll Speed)' : 'Scroll Speed'}</span>
            </label>
            <div className="grid grid-cols-3 gap-2.5">
              {speedOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, scrollSpeed: opt.id }))}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-all ${
                    form.scrollSpeed === opt.id
                      ? 'bg-[#007AFF] text-white border-[#007AFF] shadow-sm'
                      : 'bg-gray-50 dark:bg-slate-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-slate-700 hover:bg-gray-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {isSw ? opt.labelSw : opt.labelEn}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Repeat Time Interval Settings */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-3xl border border-gray-200 dark:border-slate-800 p-6 shadow-sm space-y-5">
          <div>
            <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2.5">
              <Clock className="w-3.5 h-3.5 text-blue-600" />
              <span>{isSw ? 'Muda wa Kujirudia (Time Interval)' : 'Repeat Time Interval'}</span>
            </label>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
              {isSw
                ? 'Chagua tangazo lipite muda wote au lirudie kuonekana kila baada ya muda fulani.'
                : 'Choose continuous display or set how often the announcement repeats.'}
            </p>

            {/* Quick Presets */}
            <div className="flex flex-wrap gap-2 mb-4">
              {INTERVAL_PRESETS.map((preset) => {
                const isSelected =
                  form.intervalValue === preset.value &&
                  (preset.value === 0 || form.intervalUnit === preset.unit);
                return (
                  <button
                    key={`${preset.value}-${preset.unit}`}
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        intervalValue: preset.value,
                        intervalUnit: preset.unit,
                      }))
                    }
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                      isSelected
                        ? 'bg-[#007AFF] text-white border-[#007AFF] shadow-sm'
                        : 'bg-gray-50 dark:bg-slate-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-slate-700 hover:bg-gray-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {isSw ? preset.labelSw : preset.labelEn}
                  </button>
                );
              })}
            </div>

            {/* Custom Interval Value & Unit */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-gray-500 dark:text-gray-400 mb-1">
                  {isSw ? 'Kila Baada Ya (0 = Muda Wote)' : 'Every (0 = Continuous)'}
                </label>
                <input
                  type="number"
                  min={0}
                  max={1440}
                  value={form.intervalValue}
                  onChange={(e) => {
                    const val = Math.max(0, Math.min(1440, parseInt(e.target.value || '0', 10) || 0));
                    setForm((prev) => ({ ...prev, intervalValue: val }));
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 text-sm font-bold text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-gray-500 dark:text-gray-400 mb-1">
                  {isSw ? 'Kipimo cha Muda' : 'Time Unit'}
                </label>
                <select
                  value={form.intervalUnit}
                  disabled={form.intervalValue <= 0}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      intervalUnit: e.target.value as AnnouncementIntervalUnit,
                    }))
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 text-sm font-bold text-gray-900 dark:text-white disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="SECONDS">{isSw ? 'Sekunde' : 'Seconds'}</option>
                  <option value="MINUTES">{isSw ? 'Dakika' : 'Minutes'}</option>
                  <option value="HOURS">{isSw ? 'Masaa' : 'Hours'}</option>
                </select>
              </div>
            </div>
          </div>

          {/* Display Duration Per Cycle (when interval > 0) */}
          {form.intervalValue > 0 && (
            <div className="pt-4 border-t border-gray-100 dark:border-slate-800 space-y-2.5">
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                {isSw
                  ? 'Muda wa Tangazo Kukaa Kila Linapotokea (Sekunde)'
                  : 'Display Duration Each Appearance (Seconds)'}
              </label>
              <div className="flex flex-wrap gap-2">
                {DURATION_PRESETS.map((secs) => (
                  <button
                    key={secs}
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, displayDurationSeconds: secs }))}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                      form.displayDurationSeconds === secs
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-gray-50 dark:bg-slate-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-slate-700 hover:bg-gray-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {secs}s
                  </button>
                ))}
              </div>
              <input
                type="number"
                min={10}
                max={600}
                value={form.displayDurationSeconds}
                onChange={(e) => {
                  const val = Math.max(10, Math.min(600, parseInt(e.target.value || '30', 10) || 30));
                  setForm((prev) => ({ ...prev, displayDurationSeconds: val }));
                }}
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 text-sm font-bold text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          )}

          {/* Action Buttons */}
          {feedback && (
            <div
              className={`px-3.5 py-2.5 rounded-xl border flex items-center gap-2 text-xs font-semibold ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="pt-4 border-t border-gray-100 dark:border-slate-800 flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={() => handleSave({ ...form, enabled: true })}
              disabled={isSaving}
              className="flex-1 py-3 px-5 rounded-2xl bg-[#007AFF] hover:bg-blue-600 disabled:opacity-60 text-white font-bold text-sm shadow-md shadow-blue-500/20 flex items-center justify-center gap-2 transition-all"
            >
              {isSaving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>{isSw ? 'Hifadhi & Tangaza Sasa' : 'Save & Publish'}</span>
            </button>

            <button
              type="button"
              onClick={handleDisableKeepMessage}
              disabled={isSaving || !form.enabled}
              className="py-3 px-4 rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-950/60 disabled:opacity-45 text-amber-800 dark:text-amber-300 font-bold text-sm flex items-center justify-center gap-1.5 transition-all"
              title={isSw ? 'Zima tangazo bila kufuta ujumbe' : 'Turn off announcement without clearing text'}
            >
              <Power className="w-4 h-4" />
              <span>{isSw ? 'Zima' : 'Turn Off'}</span>
            </button>

            <button
              type="button"
              onClick={handleClearAndDisable}
              disabled={isSaving}
              className="py-3 px-3.5 rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-bold text-sm flex items-center justify-center gap-1.5 transition-all"
              title={isSw ? 'Futa ujumbe na zima tangazo' : 'Clear message and disable announcement'}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          {form.updatedAt && (
            <p className="text-[11px] text-gray-400 dark:text-gray-500 text-right">
              {isSw ? 'Imesasishwa mwisho:' : 'Last updated:'}{' '}
              {new Date(form.updatedAt).toLocaleString()}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
