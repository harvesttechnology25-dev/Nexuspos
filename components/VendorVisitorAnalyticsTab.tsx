import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Globe,
  MapPin,
  Users,
  Eye,
  RefreshCw,
  Calendar,
  Monitor,
  Smartphone,
  Tablet,
  Search,
  Compass,
  Flag,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  AreaChart,
  Area,
  Legend,
} from 'recharts';
import { authFetch } from '../services/authSession';

export interface VisitorAnalyticsPayload {
  summary: {
    totalVisits: number;
    uniqueVisitors: number;
    tanzaniaVisits: number;
    internationalVisits: number;
    activeContinents: number;
    activeTanzaniaRegions: number;
    totalTanzaniaRegions: number;
  };
  byContinent: Array<{
    continent: string;
    labelSw: string;
    labelEn: string;
    visits: number;
    uniqueVisitors: number;
    percentage: number;
  }>;
  topCountries: Array<{
    countryCode: string;
    countryName: string;
    continent: string;
    visits: number;
    uniqueVisitors: number;
    percentage: number;
  }>;
  tanzaniaRegions: Array<{
    region: string;
    visits: number;
    uniqueVisitors: number;
    percentage: number;
    cities: string[];
  }>;
  allTanzaniaRegions: Array<{
    region: string;
    visits: number;
    uniqueVisitors: number;
    percentage: number;
    cities: string[];
  }>;
  dailyTrend: Array<{
    date: string;
    total: number;
    tanzania: number;
    international: number;
  }>;
  byDevice: {
    desktop: number;
    mobile: number;
    tablet: number;
  };
  recentVisits: Array<{
    id: string;
    visitorId: string;
    visitedAt: string;
    continent: string;
    countryCode: string;
    countryName: string;
    region: string;
    city: string;
    isTanzania: boolean;
    pagePath: string;
    deviceType: 'desktop' | 'mobile' | 'tablet';
  }>;
}

interface VendorVisitorAnalyticsTabProps {
  language: 'en' | 'sw';
}

type DatePreset = 'ALL' | 'TODAY' | '7D' | '30D' | 'THIS_MONTH' | 'CUSTOM';

function toLocalYMD(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const VendorVisitorAnalyticsTab: React.FC<VendorVisitorAnalyticsTabProps> = ({ language }) => {
  const isSw = language === 'sw';
  const [datePreset, setDatePreset] = useState<DatePreset>('30D');
  const [startDate, setStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return toLocalYMD(d);
  });
  const [endDate, setEndDate] = useState<string>(() => toLocalYMD(new Date()));
  const [data, setData] = useState<VisitorAnalyticsPayload | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [showAllTzRegions, setShowAllTzRegions] = useState(false);
  const [tzRegionSearch, setTzRegionSearch] = useState('');
  const [tzPage, setTzPage] = useState(1);
  const [tzRowsPerPage, setTzRowsPerPage] = useState(10);
  const [visitsPage, setVisitsPage] = useState(1);
  const [visitsRowsPerPage, setVisitsRowsPerPage] = useState(10);

  const applyPreset = (preset: DatePreset) => {
    setDatePreset(preset);
    const now = new Date();
    const todayStr = toLocalYMD(now);
    if (preset === 'ALL') {
      setStartDate('');
      setEndDate('');
    } else if (preset === 'TODAY') {
      setStartDate(todayStr);
      setEndDate(todayStr);
    } else if (preset === '7D') {
      const d = new Date(now);
      d.setDate(d.getDate() - 6);
      setStartDate(toLocalYMD(d));
      setEndDate(todayStr);
    } else if (preset === '30D') {
      const d = new Date(now);
      d.setDate(d.getDate() - 29);
      setStartDate(toLocalYMD(d));
      setEndDate(todayStr);
    } else if (preset === 'THIS_MONTH') {
      const d = new Date(now.getFullYear(), now.getMonth(), 1);
      setStartDate(toLocalYMD(d));
      setEndDate(todayStr);
    }
  };

  const fetchAnalytics = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg('');
    try {
      const params = new URLSearchParams();
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const res = await authFetch(`/api/vendor/visitor-analytics${qs}`, {
        headers: { 'Cache-Control': 'no-cache' },
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json) {
        throw new Error(json?.error || 'Imeshindwa kupakia takwimu za watembeleaji.');
      }
      setData(json as VisitorAnalyticsPayload);
    } catch (e: any) {
      setErrorMsg(e?.message || 'Hitilafu wakati wa kupakia takwimu za watembeleaji.');
    } finally {
      setIsLoading(false);
    }
  }, [startDate, endDate]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  const displayedTzRegions = useMemo(() => {
    if (!data) return [];
    const base = showAllTzRegions ? data.allTanzaniaRegions : data.tanzaniaRegions;
    const q = tzRegionSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (r) =>
        r.region.toLowerCase().includes(q) ||
        r.cities.some((c) => c.toLowerCase().includes(q))
    );
  }, [data, showAllTzRegions, tzRegionSearch]);

  const tzTotalPages = Math.max(1, Math.ceil(displayedTzRegions.length / tzRowsPerPage));
  const safeTzPage = Math.min(tzPage, tzTotalPages);
  const tzStartIndex = (safeTzPage - 1) * tzRowsPerPage;
  const paginatedTzRegions = useMemo(
    () => displayedTzRegions.slice(tzStartIndex, tzStartIndex + tzRowsPerPage),
    [displayedTzRegions, tzStartIndex, tzRowsPerPage]
  );

  const recentVisitsList = data?.recentVisits || [];
  const visitsTotalPages = Math.max(1, Math.ceil(recentVisitsList.length / visitsRowsPerPage));
  const safeVisitsPage = Math.min(visitsPage, visitsTotalPages);
  const visitsStartIndex = (safeVisitsPage - 1) * visitsRowsPerPage;
  const paginatedRecentVisits = useMemo(
    () => recentVisitsList.slice(visitsStartIndex, visitsStartIndex + visitsRowsPerPage),
    [recentVisitsList, visitsStartIndex, visitsRowsPerPage]
  );

  useEffect(() => {
    setTzPage(1);
  }, [tzRegionSearch, showAllTzRegions, tzRowsPerPage, startDate, endDate]);

  useEffect(() => {
    setVisitsPage(1);
  }, [visitsRowsPerPage, startDate, endDate]);

  const renderPaginationBar = (opts: {
    totalItems: number;
    currentPage: number;
    totalPages: number;
    rowsPerPage: number;
    startIndex: number;
    onPageChange: (page: number) => void;
    onRowsPerPageChange: (rows: number) => void;
    accentColor: 'blue' | 'emerald';
  }) => {
    if (opts.totalItems === 0) return null;
    const endItem = Math.min(opts.startIndex + opts.rowsPerPage, opts.totalItems);
    const activeBtnClass =
      opts.accentColor === 'emerald'
        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
        : 'bg-[#007AFF] text-white border-[#007AFF] shadow-xs';
    const focusRingClass =
      opts.accentColor === 'emerald' ? 'focus:ring-emerald-500' : 'focus:ring-[#007AFF]';

    const pageNumbers: number[] = [];
    for (let p = 1; p <= opts.totalPages; p++) {
      pageNumbers.push(p);
    }

    return (
      <div className="pt-4 mt-2 border-t border-gray-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label className="text-[11px] font-bold text-gray-500 dark:text-gray-400">
              {isSw ? 'Safu kwa ukurasa:' : 'Rows per page:'}
            </label>
            <select
              value={opts.rowsPerPage}
              onChange={(e) => opts.onRowsPerPageChange(Number(e.target.value))}
              className={`px-2.5 py-1.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-bold text-gray-900 dark:text-white outline-none focus:ring-2 ${focusRingClass} cursor-pointer`}
            >
              {[10, 20, 30].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </div>
          <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400 tabular-nums">
            {isSw
              ? `Inaonyesha ${opts.startIndex + 1}–${endItem} kati ya ${opts.totalItems}`
              : `Showing ${opts.startIndex + 1}–${endItem} of ${opts.totalItems}`}
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            disabled={opts.currentPage <= 1}
            onClick={() => opts.onPageChange(Math.max(1, opts.currentPage - 1))}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isSw ? 'Nyuma' : 'Prev'}</span>
          </button>

          {pageNumbers.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => opts.onPageChange(p)}
              className={`min-w-[32px] h-8 px-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer tabular-nums ${
                p === opts.currentPage
                  ? activeBtnClass
                  : 'border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700'
              }`}
            >
              {p}
            </button>
          ))}

          <button
            type="button"
            disabled={opts.currentPage >= opts.totalPages}
            onClick={() => opts.onPageChange(Math.min(opts.totalPages, opts.currentPage + 1))}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <span className="hidden sm:inline">{isSw ? 'Mbele' : 'Next'}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  const continentChartData = useMemo(() => {
    if (!data) return [];
    return data.byContinent.map((c) => ({
      name: isSw ? c.labelSw : c.labelEn,
      visits: c.visits,
      unique: c.uniqueVisitors,
    }));
  }, [data, isSw]);

  const tzTopChartData = useMemo(() => {
    if (!data) return [];
    return data.tanzaniaRegions.slice(0, 12).map((r) => ({
      region: r.region.replace(' (Zanzibar)', ''),
      visits: r.visits,
      unique: r.uniqueVisitors,
    }));
  }, [data]);

  const tzSharePercent =
    data && data.summary.totalVisits > 0
      ? Math.round((data.summary.tanzaniaVisits / data.summary.totalVisits) * 1000) / 10
      : 0;
  const intlSharePercent =
    data && data.summary.totalVisits > 0
      ? Math.round((data.summary.internationalVisits / data.summary.totalVisits) * 1000) / 10
      : 0;

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header & Date Range Filter */}
      <div className="bg-white dark:bg-slate-900 p-5 sm:p-6 rounded-3xl shadow-xs border border-gray-100 dark:border-slate-800 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-black text-gray-900 dark:text-white flex items-center gap-2">
              <Globe className="w-5 h-5 text-[#007AFF]" />
              <span>
                {isSw
                  ? 'Watembeleaji wa Mfumo — Mabara & Mikoa ya Tanzania'
                  : 'System Visitors — Continents & Tanzania Regions'}
              </span>
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              {isSw
                ? 'Fuatilia watu wanaotembelea mfumo wa Nexus POS kutoka mabara yote duniani, na uchambuzi wa kina wa mikoa yote 31 ya Tanzania.'
                : 'Track visitors across all world continents with dedicated regional drill-down across all 31 regions of Tanzania.'}
            </p>
          </div>

          <button
            type="button"
            onClick={fetchAnalytics}
            disabled={isLoading}
            className="px-4 py-2 bg-[#007AFF] hover:bg-blue-600 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer self-start lg:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>{isSw ? 'Onyesha Upya' : 'Refresh'}</span>
          </button>
        </div>

        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pt-2 border-t border-gray-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'TODAY', labelSw: 'Leo', labelEn: 'Today' },
                { id: '7D', labelSw: 'Siku 7', labelEn: '7 Days' },
                { id: '30D', labelSw: 'Siku 30', labelEn: '30 Days' },
                { id: 'THIS_MONTH', labelSw: 'Mwezi Huu', labelEn: 'This Month' },
                { id: 'ALL', labelSw: 'Muda Wote', labelEn: 'All Time' },
              ] as Array<{ id: DatePreset; labelSw: string; labelEn: string }>
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  datePreset === p.id
                    ? 'bg-[#007AFF] text-white shadow-xs'
                    : 'bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-slate-700'
                }`}
              >
                {isSw ? p.labelSw : p.labelEn}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl px-3 py-1.5">
              <Calendar className="w-3.5 h-3.5 text-gray-400" />
              <span className="text-[11px] font-bold text-gray-500">{isSw ? 'Kuanzia:' : 'From:'}</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setDatePreset('CUSTOM');
                }}
                className="bg-transparent text-xs font-bold text-gray-900 dark:text-white outline-none"
              />
            </div>
            <div className="flex items-center gap-1.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl px-3 py-1.5">
              <Calendar className="w-3.5 h-3.5 text-gray-400" />
              <span className="text-[11px] font-bold text-gray-500">{isSw ? 'Hadi:' : 'To:'}</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setDatePreset('CUSTOM');
                }}
                className="bg-transparent text-xs font-bold text-gray-900 dark:text-white outline-none"
              />
            </div>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
          {errorMsg}
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-xs border border-gray-100 dark:border-slate-800 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">
              {isSw ? 'Jumla ya Ziara' : 'Total Visits'}
            </p>
            <p className="text-3xl font-black text-gray-900 dark:text-white mt-1">
              {(data?.summary.totalVisits || 0).toLocaleString()}
            </p>
            <p className="text-[11px] text-gray-500 mt-1">
              {isSw ? 'Mabara yanayotembelea:' : 'Active continents:'} {data?.summary.activeContinents || 0} / 6
            </p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 flex items-center justify-center shrink-0">
            <Eye className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-xs border border-gray-100 dark:border-slate-800 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">
              {isSw ? 'Wageni Tofauti' : 'Unique Visitors'}
            </p>
            <p className="text-3xl font-black text-indigo-600 dark:text-indigo-400 mt-1">
              {(data?.summary.uniqueVisitors || 0).toLocaleString()}
            </p>
            <p className="text-[11px] text-gray-500 mt-1">
              {isSw ? 'Vifaa tofauti vilivyotembelea' : 'Distinct browsers/devices'}
            </p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 flex items-center justify-center shrink-0">
            <Users className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-xs border border-emerald-200 dark:border-emerald-900/60 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-emerald-600 uppercase tracking-wider">
              {isSw ? 'Watembeleaji Tanzania' : 'Tanzania Visitors'}
            </p>
            <p className="text-3xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
              {(data?.summary.tanzaniaVisits || 0).toLocaleString()}
            </p>
            <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold mt-1">
              {tzSharePercent}% • {isSw ? 'Mikoa' : 'Regions'}: {data?.summary.activeTanzaniaRegions || 0} /{' '}
              {data?.summary.totalTanzaniaRegions || 31}
            </p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 flex items-center justify-center shrink-0">
            <MapPin className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-xs border border-gray-100 dark:border-slate-800 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">
              {isSw ? 'Nje ya Tanzania (Kimataifa)' : 'International Visitors'}
            </p>
            <p className="text-3xl font-black text-amber-600 dark:text-amber-400 mt-1">
              {(data?.summary.internationalVisits || 0).toLocaleString()}
            </p>
            <p className="text-[11px] text-gray-500 mt-1">
              {intlSharePercent}% {isSw ? 'kutoka nchi nyingine' : 'from other countries'}
            </p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 flex items-center justify-center shrink-0">
            <Compass className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* SECTION 1: Continents & Countries Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-3 bg-white dark:bg-slate-900 p-6 rounded-3xl shadow-xs border border-gray-100 dark:border-slate-800 space-y-5">
          <div>
            <h3 className="text-lg font-black text-gray-900 dark:text-white flex items-center gap-2">
              <Globe className="w-5 h-5 text-blue-600" />
              <span>{isSw ? 'Watembeleaji kwa Mabara Tofauti' : 'Visitors by Continent'}</span>
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              {isSw
                ? 'Mgawanyo wa ziara zote za mfumo kwa mabara sita duniani.'
                : 'Distribution of system traffic across all six world continents.'}
            </p>
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={continentChartData} layout="vertical" margin={{ top: 4, right: 20, left: 10, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis type="category" dataKey="name" width={125} tick={{ fontSize: 11, fill: '#334155', fontWeight: 600 }} />
                <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }} />
                <Bar dataKey="visits" name={isSw ? 'Ziara' : 'Visits'} fill="#007AFF" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(data?.byContinent || []).map((c) => (
              <div
                key={c.continent}
                className="p-3.5 rounded-2xl bg-gray-50 dark:bg-slate-800/60 border border-gray-100 dark:border-slate-700 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-gray-900 dark:text-white">
                    {isSw ? c.labelSw : c.labelEn}
                  </span>
                  <span className="text-xs font-black text-[#007AFF]">
                    {c.visits.toLocaleString()} ({c.percentage}%)
                  </span>
                </div>
                <div className="w-full h-2 bg-gray-200 dark:bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#007AFF] rounded-full transition-all duration-300"
                    style={{ width: `${Math.min(100, Math.max(c.visits > 0 ? 4 : 0, c.percentage))}%` }}
                  />
                </div>
                <div className="text-[10px] text-gray-500">
                  {isSw ? 'Wageni tofauti:' : 'Unique visitors:'} <span className="font-bold">{c.uniqueVisitors}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Top Countries + Devices */}
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 p-6 rounded-3xl shadow-xs border border-gray-100 dark:border-slate-800 flex flex-col justify-between space-y-5">
          <div>
            <h3 className="text-base font-black text-gray-900 dark:text-white flex items-center gap-2 mb-1">
              <Flag className="w-4 h-4 text-emerald-600" />
              <span>{isSw ? 'Nchi Zinazoongoza' : 'Top Countries'}</span>
            </h3>
            <p className="text-[11px] text-gray-500 mb-4">
              {isSw ? 'Nchi zilizotembelea mfumo zaidi' : 'Most active countries'}
            </p>

            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {(data?.topCountries || []).length > 0 ? (
                data!.topCountries.map((country, idx) => (
                  <div
                    key={`${country.countryCode}-${idx}`}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-gray-50 dark:bg-slate-800/50 border border-gray-100 dark:border-slate-800"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
                        <span className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 text-[10px] font-mono font-black">
                          {country.countryCode || '—'}
                        </span>
                        <span className="truncate">{country.countryName}</span>
                      </div>
                      <div className="text-[10px] text-gray-400 mt-0.5">{country.continent}</div>
                    </div>
                    <div className="text-right shrink-0 ml-2">
                      <div className="text-xs font-black text-gray-900 dark:text-white">
                        {country.visits.toLocaleString()}
                      </div>
                      <div className="text-[10px] text-gray-500">{country.percentage}%</div>
                    </div>
                  </div>
                ))
              ) : (
                <div className="py-10 text-center text-xs text-gray-400">
                  {isSw ? 'Bado hakuna taarifa za nchi.' : 'No country visits recorded yet.'}
                </div>
              )}
            </div>
          </div>

          {/* Device Breakdown */}
          <div className="pt-4 border-t border-gray-100 dark:border-slate-800">
            <h4 className="text-xs font-black text-gray-500 uppercase tracking-wider mb-3">
              {isSw ? 'Vifaa Vinavyotumika' : 'Devices Used'}
            </h4>
            <div className="grid grid-cols-3 gap-2">
              <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 text-center">
                <Smartphone className="w-4 h-4 text-blue-600 mx-auto mb-1" />
                <div className="text-sm font-black text-gray-900 dark:text-white">{data?.byDevice.mobile || 0}</div>
                <div className="text-[10px] text-gray-500 font-bold">{isSw ? 'Simu' : 'Mobile'}</div>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 text-center">
                <Monitor className="w-4 h-4 text-emerald-600 mx-auto mb-1" />
                <div className="text-sm font-black text-gray-900 dark:text-white">{data?.byDevice.desktop || 0}</div>
                <div className="text-[10px] text-gray-500 font-bold">{isSw ? 'Kompyuta' : 'Desktop'}</div>
              </div>
              <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 text-center">
                <Tablet className="w-4 h-4 text-amber-600 mx-auto mb-1" />
                <div className="text-sm font-black text-gray-900 dark:text-white">{data?.byDevice.tablet || 0}</div>
                <div className="text-[10px] text-gray-500 font-bold">Tablet</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 2: Dedicated Tanzania Regions (Mikoa ya Tanzania) */}
      <div className="bg-white dark:bg-slate-900 p-6 sm:p-8 rounded-3xl shadow-xs border-2 border-emerald-200/80 dark:border-emerald-900/60 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[10px] font-black uppercase tracking-wider mb-1.5">
              <MapPin className="w-3 h-3" />
              <span>{isSw ? 'Uchambuzi Maalum wa Tanzania' : 'Tanzania Regional Drill-Down'}</span>
            </div>
            <h3 className="text-xl font-black text-gray-900 dark:text-white">
              {isSw ? 'Mikoa ya Tanzania Iliyotembelea Mfumo' : 'Tanzania Regions Breakdown'}
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              {isSw
                ? `Mikoa ${data?.summary.activeTanzaniaRegions || 0} kati ya mikoa ${data?.summary.totalTanzaniaRegions || 31} ya Tanzania imerekodi watembeleaji.`
                : `${data?.summary.activeTanzaniaRegions || 0} of ${data?.summary.totalTanzaniaRegions || 31} Tanzania regions have recorded visits.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-56">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={tzRegionSearch}
                onChange={(e) => setTzRegionSearch(e.target.value)}
                placeholder={isSw ? 'Tafuta mkoa (mf. Arusha, Mwanza)...' : 'Search region...'}
                className="w-full pl-9 pr-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-medium text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowAllTzRegions((v) => !v)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                showAllTzRegions
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100'
              }`}
            >
              {showAllTzRegions
                ? isSw ? 'Onyesha Iliyotembelea Pekee' : 'Show Active Only'
                : isSw ? 'Onyesha Mikoa Yote 31' : 'Show All 31 Regions'}
            </button>
          </div>
        </div>

        {tzTopChartData.length > 0 && (
          <div className="h-64 w-full bg-emerald-50/30 dark:bg-slate-800/30 p-4 rounded-2xl border border-emerald-100 dark:border-slate-800">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={tzTopChartData} margin={{ top: 8, right: 16, left: -12, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#d1fae5" vertical={false} />
                <XAxis
                  dataKey="region"
                  tick={{ fontSize: 10, fill: '#334155', fontWeight: 600 }}
                  angle={-20}
                  textAnchor="end"
                  interval={0}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #a7f3d0', fontSize: 12 }} />
                <Bar dataKey="visits" name={isSw ? 'Ziara' : 'Visits'} fill="#10B981" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* Regions Grid */}
        {displayedTzRegions.length > 0 ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {paginatedTzRegions.map((reg, index) => (
                <div
                  key={reg.region}
                  className={`p-4 rounded-2xl border transition-all ${
                    reg.visits > 0
                      ? 'bg-white dark:bg-slate-800/70 border-emerald-200 dark:border-emerald-900/60 shadow-xs'
                      : 'bg-gray-50/70 dark:bg-slate-800/30 border-gray-100 dark:border-slate-800 opacity-70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-6 h-6 rounded-lg text-[11px] font-black flex items-center justify-center shrink-0 ${
                          reg.visits > 0
                            ? 'bg-emerald-600 text-white'
                            : 'bg-gray-200 dark:bg-slate-700 text-gray-500'
                        }`}
                      >
                        {tzStartIndex + index + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-gray-900 dark:text-white truncate">
                          {reg.region}
                        </div>
                        {reg.cities.length > 0 && (
                          <div className="text-[10px] text-gray-400 truncate">
                            {reg.cities.join(', ')}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-black text-emerald-700 dark:text-emerald-400">
                        {reg.visits.toLocaleString()}
                      </div>
                      <div className="text-[10px] text-gray-400">{reg.percentage}%</div>
                    </div>
                  </div>

                  <div className="mt-2.5 w-full h-1.5 bg-gray-100 dark:bg-slate-700 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 rounded-full"
                      style={{ width: `${Math.min(100, Math.max(reg.visits > 0 ? 5 : 0, reg.percentage))}%` }}
                    />
                  </div>

                  <div className="mt-1.5 flex items-center justify-between text-[10px] text-gray-500">
                    <span>
                      {isSw ? 'Wageni tofauti:' : 'Unique:'} <strong>{reg.uniqueVisitors}</strong>
                    </span>
                    <span>{reg.visits > 0 ? (isSw ? 'Hai' : 'Active') : isSw ? 'Hakuna ziara' : 'No visits'}</span>
                  </div>
                </div>
              ))}
            </div>
            {renderPaginationBar({
              totalItems: displayedTzRegions.length,
              currentPage: safeTzPage,
              totalPages: tzTotalPages,
              rowsPerPage: tzRowsPerPage,
              startIndex: tzStartIndex,
              onPageChange: setTzPage,
              onRowsPerPageChange: setTzRowsPerPage,
              accentColor: 'emerald',
            })}
          </>
        ) : (
          <div className="py-10 text-center text-xs text-gray-400">
            {isSw
              ? 'Bado hakuna mkoa wa Tanzania uliorekodiwa katika kipindi hiki. Bofya "Onyesha Mikoa Yote 31" kuona orodha nzima.'
              : 'No Tanzania regional visits recorded in this date range yet.'}
          </div>
        )}
      </div>

      {/* SECTION 3: Daily Traffic Trend & Recent Visits Log */}
      {data && data.dailyTrend.length > 0 && (
        <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl shadow-xs border border-gray-100 dark:border-slate-800">
          <h3 className="text-base font-black text-gray-900 dark:text-white mb-1">
            {isSw ? 'Mwenendo wa Watembeleaji kwa Siku (Tanzania vs Kimataifa)' : 'Daily Traffic Trend (Tanzania vs International)'}
          </h3>
          <p className="text-[11px] text-gray-500 mb-4">
            {isSw ? 'Idadi ya ziara za kila siku katika kipindi ulichochagua' : 'Daily visit volume in the selected date range'}
          </p>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.dailyTrend} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#64748b' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748b' }} />
                <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Area
                  type="monotone"
                  dataKey="tanzania"
                  name="Tanzania"
                  stackId="1"
                  stroke="#10B981"
                  fill="#10B981"
                  fillOpacity={0.3}
                />
                <Area
                  type="monotone"
                  dataKey="international"
                  name={isSw ? 'Kimataifa' : 'International'}
                  stackId="1"
                  stroke="#007AFF"
                  fill="#007AFF"
                  fillOpacity={0.3}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Recent Visits Log */}
      <div className="bg-white dark:bg-slate-900 p-6 sm:p-8 rounded-3xl shadow-xs border border-gray-100 dark:border-slate-800 space-y-4">
        <div>
          <h3 className="text-base font-black text-gray-900 dark:text-white">
            {isSw ? 'Ziara za Hivi Karibuni (Recent Visits)' : 'Recent System Visits'}
          </h3>
          <p className="text-xs text-gray-500 mt-0.5">
            {isSw
              ? 'Orodha ya watembeleaji 50 wa mwisho pamoja na bara, nchi na mkoa wao.'
              : 'Latest 50 visits with continent, country, region/mkoa, and device details.'}
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-gray-100 dark:border-slate-800 text-gray-400 uppercase tracking-wider">
                <th className="py-3 px-4 font-bold">{isSw ? 'Muda' : 'Time'}</th>
                <th className="py-3 px-4 font-bold">{isSw ? 'Bara' : 'Continent'}</th>
                <th className="py-3 px-4 font-bold">{isSw ? 'Nchi' : 'Country'}</th>
                <th className="py-3 px-4 font-bold">{isSw ? 'Mkoa / Eneo' : 'Region / Mkoa'}</th>
                <th className="py-3 px-4 font-bold">{isSw ? 'Kifaa' : 'Device'}</th>
                <th className="py-3 px-4 font-bold">{isSw ? 'Ukurasa' : 'Page'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-slate-800 font-medium">
              {paginatedRecentVisits.map((v) => (
                <tr key={v.id} className="hover:bg-gray-50/80 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 text-gray-500 whitespace-nowrap">
                    {new Date(v.visitedAt).toLocaleString()}
                  </td>
                  <td className="py-3 px-4 font-bold text-gray-800 dark:text-gray-200 whitespace-nowrap">
                    {v.continent}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span className="font-bold text-gray-900 dark:text-white">{v.countryName}</span>
                    {v.countryCode && (
                      <span className="ml-1.5 text-[10px] font-mono text-gray-400">({v.countryCode})</span>
                    )}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    {v.isTanzania ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[11px] font-extrabold border border-emerald-200 dark:border-emerald-800">
                        {v.region || 'Dar es Salaam'}
                      </span>
                    ) : (
                      <span className="text-gray-600 dark:text-gray-300">
                        {v.region || v.city || '—'}
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 capitalize text-gray-600 dark:text-gray-300 whitespace-nowrap">
                    {v.deviceType}
                  </td>
                  <td className="py-3 px-4 font-mono text-gray-500 whitespace-nowrap">{v.pagePath}</td>
                </tr>
              ))}

              {!isLoading && (!data || data.recentVisits.length === 0) && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-gray-400">
                    {isSw
                      ? 'Hakuna ziara zilizorekodiwa kwenye kipindi hiki bado.'
                      : 'No visits recorded in this date range yet.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {renderPaginationBar({
          totalItems: recentVisitsList.length,
          currentPage: safeVisitsPage,
          totalPages: visitsTotalPages,
          rowsPerPage: visitsRowsPerPage,
          startIndex: visitsStartIndex,
          onPageChange: setVisitsPage,
          onRowsPerPageChange: setVisitsRowsPerPage,
          accentColor: 'blue',
        })}
      </div>
    </div>
  );
};
