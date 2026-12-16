import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  XCircle,
  Clock,
  RefreshCw,
  Search,
  Download,
  TrendingUp,
  Smartphone,
  Wallet,
  Filter,
  AlertTriangle,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  BarChart,
  Bar,
  Legend,
} from 'recharts';
import { DaliPayTransaction } from '../types';

interface VendorRevenueTransactionsTabProps {
  transactions: DaliPayTransaction[];
  isLoading: boolean;
  onRefresh: () => void;
  language: 'en' | 'sw';
}

type DatePreset = 'ALL' | 'TODAY' | '7D' | '30D' | 'THIS_MONTH' | 'THIS_YEAR' | 'CUSTOM';
type TxStatusFilter = 'ALL' | 'COMPLETED' | 'FAILED' | 'PENDING';

function toLocalYMD(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const VendorRevenueTransactionsTab: React.FC<VendorRevenueTransactionsTabProps> = ({
  transactions,
  isLoading,
  onRefresh,
  language,
}) => {
  const isSw = language === 'sw';
  const [datePreset, setDatePreset] = useState<DatePreset>('30D');
  const [startDate, setStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return toLocalYMD(d);
  });
  const [endDate, setEndDate] = useState<string>(() => toLocalYMD(new Date()));
  const [statusFilter, setStatusFilter] = useState<TxStatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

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
    } else if (preset === 'THIS_YEAR') {
      const d = new Date(now.getFullYear(), 0, 1);
      setStartDate(toLocalYMD(d));
      setEndDate(todayStr);
    }
  };

  const isFailedStatus = (status?: string) => status === 'FAILED' || status === 'CANCELLED';

  const dateFilteredTransactions = useMemo(() => {
    const startMs = startDate ? new Date(`${startDate}T00:00:00`).getTime() : null;
    const endMs = endDate ? new Date(`${endDate}T23:59:59.999`).getTime() : null;

    return (transactions || []).filter((tx) => {
      const rawDate = tx.completedAt || tx.createdAt;
      if (!rawDate) return !startMs && !endMs;
      const ts = new Date(rawDate).getTime();
      if (Number.isNaN(ts)) return true;
      if (startMs !== null && ts < startMs) return false;
      if (endMs !== null && ts > endMs) return false;
      return true;
    });
  }, [transactions, startDate, endDate]);

  const metrics = useMemo(() => {
    let totalRevenue = 0;
    let successfulCount = 0;
    let failedCount = 0;
    let failedAmount = 0;
    let pendingCount = 0;
    let pendingAmount = 0;

    const byDateMap = new Map<
      string,
      { date: string; revenue: number; successful: number; failed: number; pending: number }
    >();
    const byProviderMap = new Map<string, { provider: string; revenue: number; count: number; failed: number }>();

    for (const tx of dateFilteredTransactions) {
      const amount = Number(tx.amount || 0);
      const rawDate = tx.completedAt || tx.createdAt || new Date().toISOString();
      const dateKey = String(rawDate).slice(0, 10);
      const providerKey = String(tx.provider || tx.channel || 'Mpesa');

      const day = byDateMap.get(dateKey) || {
        date: dateKey,
        revenue: 0,
        successful: 0,
        failed: 0,
        pending: 0,
      };
      const prov = byProviderMap.get(providerKey) || {
        provider: providerKey,
        revenue: 0,
        count: 0,
        failed: 0,
      };

      if (tx.status === 'COMPLETED') {
        totalRevenue += amount;
        successfulCount += 1;
        day.revenue += amount;
        day.successful += 1;
        prov.revenue += amount;
        prov.count += 1;
      } else if (isFailedStatus(tx.status)) {
        failedCount += 1;
        failedAmount += amount;
        day.failed += 1;
        prov.failed += 1;
      } else {
        pendingCount += 1;
        pendingAmount += amount;
        day.pending += 1;
      }

      byDateMap.set(dateKey, day);
      byProviderMap.set(providerKey, prov);
    }

    const totalCount = dateFilteredTransactions.length;
    const successRate = totalCount > 0 ? Math.round((successfulCount / totalCount) * 1000) / 10 : 0;
    const avgRevenue = successfulCount > 0 ? Math.round(totalRevenue / successfulCount) : 0;

    const dailySeries = Array.from(byDateMap.values()).sort((a, b) => a.date.localeCompare(b.date));
    const providerSeries = Array.from(byProviderMap.values()).sort((a, b) => b.revenue - a.revenue);

    return {
      totalCount,
      totalRevenue,
      successfulCount,
      failedCount,
      failedAmount,
      pendingCount,
      pendingAmount,
      successRate,
      avgRevenue,
      dailySeries,
      providerSeries,
    };
  }, [dateFilteredTransactions]);

  const visibleTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dateFilteredTransactions.filter((tx) => {
      if (statusFilter === 'COMPLETED' && tx.status !== 'COMPLETED') return false;
      if (statusFilter === 'PENDING' && tx.status !== 'PENDING') return false;
      if (statusFilter === 'FAILED' && !isFailedStatus(tx.status)) return false;

      if (q) {
        const hay = [
          tx.businessName,
          tx.reference,
          tx.externalId,
          tx.dalipayReference,
          tx.phone,
          tx.provider,
          tx.channel,
          tx.username,
          tx.customerName,
          tx.plan,
          tx.failureReason,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [dateFilteredTransactions, statusFilter, searchQuery]);

  const handleExportCsv = () => {
    const headers = [
      'Date',
      'Reference',
      'Business Name',
      'Business Type',
      'Phone',
      'Provider',
      'Plan',
      'Amount (TZS)',
      'Status',
      'Failure Reason',
    ];
    const escapeCell = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = visibleTransactions.map((tx) =>
      [
        tx.completedAt || tx.createdAt || '',
        tx.externalId || tx.reference || '',
        tx.businessName || '',
        tx.businessType || '',
        tx.phone || '',
        tx.provider || tx.channel || '',
        tx.plan || '',
        Number(tx.amount || 0),
        tx.status || '',
        tx.failureReason || '',
      ]
        .map(escapeCell)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `nexus_vendor_revenue_${startDate || 'all'}_to_${endDate || 'now'}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Date Range & Quick Presets Bar */}
      <div className="bg-white dark:bg-slate-900 p-5 sm:p-6 rounded-3xl shadow-xs border border-gray-100 dark:border-slate-800 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-black text-gray-900 dark:text-white flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-[#007AFF]" />
              <span>
                {isSw ? 'Ripoti ya Mapato & Miamala (Date Range)' : 'Revenue & Payment Transactions Report'}
              </span>
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              {isSw
                ? 'Chagua tarehe kuona mapato yote ya subscription, miamala iliyofanikiwa (Successful) na iliyoshindwa (Failed).'
                : 'Filter by date range to analyze subscription revenue, successful payments, and failed transactions.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isSw ? 'Pakua CSV' : 'Export CSV'}</span>
            </button>
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              className="px-3.5 py-2 bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>{isSw ? 'Onyesha Upya' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {/* Preset Pills + Custom Date Pickers */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pt-2 border-t border-gray-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'TODAY', labelSw: 'Leo', labelEn: 'Today' },
                { id: '7D', labelSw: 'Siku 7', labelEn: '7 Days' },
                { id: '30D', labelSw: 'Siku 30', labelEn: '30 Days' },
                { id: 'THIS_MONTH', labelSw: 'Mwezi Huu', labelEn: 'This Month' },
                { id: 'THIS_YEAR', labelSw: 'Mwaka Huu', labelEn: 'This Year' },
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

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-xs border border-gray-100 dark:border-slate-800 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">
              {isSw ? 'Jumla ya Mapato' : 'Total Revenue'}
            </p>
            <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
              TZS {metrics.totalRevenue.toLocaleString()}
            </p>
            <p className="text-[11px] text-gray-500 mt-1">
              {isSw
                ? `Wastani: TZS ${metrics.avgRevenue.toLocaleString()} / muamala`
                : `Avg: TZS ${metrics.avgRevenue.toLocaleString()} / payment`}
            </p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 flex items-center justify-center shrink-0">
            <Wallet className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-xs border border-gray-100 dark:border-slate-800 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">
              {isSw ? 'Imefanikiwa (Successful)' : 'Successful Transactions'}
            </p>
            <p className="text-2xl font-black text-gray-900 dark:text-white mt-1">{metrics.successfulCount}</p>
            <p className="text-[11px] text-emerald-600 font-semibold mt-1">
              {metrics.successRate}% {isSw ? 'kiwango cha mafanikio' : 'success rate'}
            </p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-xs border border-gray-100 dark:border-slate-800 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">
              {isSw ? 'Imeshindwa (Failed)' : 'Failed Transactions'}
            </p>
            <p className="text-2xl font-black text-rose-600 mt-1">{metrics.failedCount}</p>
            <p className="text-[11px] text-rose-600 font-semibold mt-1">
              TZS {metrics.failedAmount.toLocaleString()} {isSw ? 'haijakamilika' : 'uncollected'}
            </p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 flex items-center justify-center shrink-0">
            <XCircle className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-xs border border-gray-100 dark:border-slate-800 flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">
              {isSw ? 'Inasubiri (Pending)' : 'Pending Transactions'}
            </p>
            <p className="text-2xl font-black text-amber-600 mt-1">{metrics.pendingCount}</p>
            <p className="text-[11px] text-amber-600 font-semibold mt-1">
              TZS {metrics.pendingAmount.toLocaleString()}
            </p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 flex items-center justify-center shrink-0">
            <Clock className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 p-6 rounded-3xl shadow-xs border border-gray-100 dark:border-slate-800">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-black text-gray-900 dark:text-white">
                {isSw ? 'Mwenendo wa Mapato kwa Tarehe (TZS)' : 'Revenue Trend by Date (TZS)'}
              </h3>
              <p className="text-[11px] text-gray-500">
                {startDate && endDate
                  ? `${startDate} — ${endDate}`
                  : isSw
                  ? 'Historia yote ya malipo'
                  : 'All recorded history'}
              </p>
            </div>
          </div>

          {metrics.dailySeries.length > 0 ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={metrics.dailySeries} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="vendorRevGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10B981" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))}
                  />
                  <Tooltip
                    formatter={(value: any, name: any) =>
                      name === 'revenue'
                        ? [`TZS ${Number(value || 0).toLocaleString()}`, isSw ? 'Mapato' : 'Revenue']
                        : [value, name]
                    }
                    contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }}
                  />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    stroke="#10B981"
                    strokeWidth={2.5}
                    fill="url(#vendorRevGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex flex-col items-center justify-center text-gray-400 text-xs">
              <TrendingUp className="w-8 h-8 mb-2 opacity-40" />
              <span>{isSw ? 'Hakuna miamala katika kipindi hiki.' : 'No transactions in this date range.'}</span>
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl shadow-xs border border-gray-100 dark:border-slate-800">
          <h3 className="text-base font-black text-gray-900 dark:text-white mb-1">
            {isSw ? 'Miamala: Successful vs Failed' : 'Transactions: Successful vs Failed'}
          </h3>
          <p className="text-[11px] text-gray-500 mb-4">
            {isSw ? 'Ulinganisho wa miamala kwa siku' : 'Daily status comparison'}
          </p>

          {metrics.dailySeries.length > 0 ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.dailySeries.slice(-14)} margin={{ top: 10, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={(d) => String(d).slice(5)} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748b' }} />
                  <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="successful" name={isSw ? 'Imefanikiwa' : 'Successful'} fill="#10B981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="failed" name={isSw ? 'Imeshindwa' : 'Failed'} fill="#F43F5E" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex flex-col items-center justify-center text-gray-400 text-xs">
              <Filter className="w-8 h-8 mb-2 opacity-40" />
              <span>{isSw ? 'Hakuna data ya kulinganisha.' : 'No comparison data.'}</span>
            </div>
          )}
        </div>
      </div>

      {/* Transactions Ledger Table */}
      <div className="bg-white dark:bg-slate-900 p-6 sm:p-8 rounded-3xl shadow-xs border border-gray-100 dark:border-slate-800 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h3 className="text-lg font-black text-gray-900 dark:text-white flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-[#007AFF]" />
              <span>{isSw ? 'Orodha ya Miamala Yote (Successful / Failed / Pending)' : 'All Payment Transactions'}</span>
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              {isSw
                ? `Inaonyesha miamala ${visibleTransactions.length} kati ya ${dateFilteredTransactions.length} kwenye kipindi ulichochagua.`
                : `Showing ${visibleTransactions.length} of ${dateFilteredTransactions.length} transactions in selected range.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isSw ? 'Tafuta duka, simu, kumbukumbu...' : 'Search business, phone, ref...'}
                className="w-full pl-9 pr-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-medium text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>

            <div className="flex flex-wrap bg-gray-100 dark:bg-slate-800 p-1 rounded-xl text-xs font-bold text-gray-600 dark:text-gray-300">
              <button
                type="button"
                onClick={() => setStatusFilter('ALL')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  statusFilter === 'ALL' ? 'bg-white dark:bg-slate-700 text-gray-900 dark:text-white shadow-xs' : ''
                }`}
              >
                {isSw ? 'Zote' : 'All'} ({metrics.totalCount})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('COMPLETED')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  statusFilter === 'COMPLETED' ? 'bg-white dark:bg-slate-700 text-emerald-600 shadow-xs' : ''
                }`}
              >
                {isSw ? 'Imefanikiwa' : 'Successful'} ({metrics.successfulCount})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('FAILED')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  statusFilter === 'FAILED' ? 'bg-white dark:bg-slate-700 text-rose-600 shadow-xs' : ''
                }`}
              >
                {isSw ? 'Imeshindwa' : 'Failed'} ({metrics.failedCount})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('PENDING')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  statusFilter === 'PENDING' ? 'bg-white dark:bg-slate-700 text-amber-600 shadow-xs' : ''
                }`}
              >
                {isSw ? 'Inasubiri' : 'Pending'} ({metrics.pendingCount})
              </button>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-gray-100 dark:border-slate-800 text-gray-400 uppercase tracking-wider">
                <th className="py-3 px-4 font-bold">{isSw ? 'Tarehe & Muda' : 'Date & Time'}</th>
                <th className="py-3 px-4 font-bold">{isSw ? 'Kumbukumbu (Ref)' : 'Reference'}</th>
                <th className="py-3 px-4 font-bold">{isSw ? 'Biashara / Mmiliki' : 'Business / Owner'}</th>
                <th className="py-3 px-4 font-bold">{isSw ? 'Simu & Mtandao' : 'Phone & Provider'}</th>
                <th className="py-3 px-4 font-bold">{isSw ? 'Kifurushi' : 'Plan'}</th>
                <th className="py-3 px-4 font-bold">{isSw ? 'Kiasi (TZS)' : 'Amount'}</th>
                <th className="py-3 px-4 font-bold">{isSw ? 'Hali ya Muamala' : 'Status'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-slate-800 font-medium">
              {visibleTransactions.map((tx) => {
                const failed = isFailedStatus(tx.status);
                const completed = tx.status === 'COMPLETED';
                return (
                  <tr key={tx.id || tx.reference} className="hover:bg-gray-50/80 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="py-3.5 px-4 text-gray-500 dark:text-gray-400 whitespace-nowrap">
                      {tx.createdAt ? new Date(tx.createdAt).toLocaleString() : '—'}
                    </td>
                    <td className="py-3.5 px-4 font-mono font-bold text-gray-900 dark:text-white whitespace-nowrap">
                      <div>{tx.externalId || tx.reference}</div>
                      {tx.dalipayReference && (
                        <div className="text-[10px] font-normal text-gray-400">{tx.dalipayReference}</div>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-gray-900 dark:text-white">{tx.businessName || 'Biashara'}</div>
                      <div className="text-[10px] text-gray-400">
                        {tx.username ? `@${tx.username}` : ''}{' '}
                        {tx.businessType ? `• ${tx.businessType.replace('_', ' ')}` : ''}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className="font-mono text-gray-700 dark:text-gray-200">{tx.phone || '—'}</span>
                      <span className="ml-2 px-1.5 py-0.5 rounded text-[10px] bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-gray-300 font-bold">
                        {tx.provider || tx.channel || 'Mpesa'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                        {tx.plan === 'ANNUAL'
                          ? isSw ? 'Mwaka 1' : 'Annual'
                          : tx.plan === 'SEMI_ANNUAL'
                          ? isSw ? 'Miezi 6' : '6 Months'
                          : tx.plan === 'QUARTERLY'
                          ? isSw ? 'Miezi 3' : '3 Months'
                          : isSw ? 'Mwezi 1' : 'Monthly'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-black text-gray-900 dark:text-white whitespace-nowrap">
                      TZS {Number(tx.amount || 0).toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wide inline-flex items-center gap-1.5 border ${
                          completed
                            ? 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                            : failed
                            ? 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800'
                            : 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            completed ? 'bg-emerald-600' : failed ? 'bg-rose-600' : 'bg-amber-500'
                          }`}
                        />
                        <span>
                          {completed
                            ? isSw ? 'IMEFANIKIWA (SUCCESS)' : 'SUCCESSFUL'
                            : failed
                            ? isSw ? 'IMESHINDWA (FAILED)' : 'FAILED'
                            : isSw ? 'INASUBIRI (PENDING)' : 'PENDING'}
                        </span>
                      </span>
                      {failed && (tx.failureReason || tx.message) && (
                        <div
                          className="text-[10px] text-rose-600 dark:text-rose-400 mt-1 flex items-center gap-1 max-w-[220px]"
                          title={tx.failureReason || tx.message || ''}
                        >
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span className="truncate">{tx.failureReason || tx.message}</span>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}

              {!isLoading && visibleTransactions.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-gray-400">
                    {isSw
                      ? 'Hakuna miamala inayolingana na tarehe au vichujio ulivyochagua.'
                      : 'No transactions match the selected date range or filters.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
