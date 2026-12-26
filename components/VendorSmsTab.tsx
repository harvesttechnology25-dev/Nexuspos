import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  MessageSquare,
  Plus,
  Minus,
  RefreshCw,
  Save,
  Send,
  Package,
  Users,
  History,
  Settings2,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Edit3,
  X,
  Lock,
  Unlock,
  Search,
  Sparkles,
  Power,
  Coins,
  ArrowUpRight,
  ArrowDownLeft,
} from 'lucide-react';
import { authFetch } from '../services/authSession';
import {
  SmsPackage,
  SmsProviderType,
  SmsTransaction,
  VendorSmsConfigPublic,
  VendorSmsOverviewResponse,
  VendorSmsTenantRow,
} from '../types';

interface VendorSmsTabProps {
  language?: 'en' | 'sw';
  onPoolBalanceChange?: (balance: number) => void;
}

const DEFAULT_CONFIG: VendorSmsConfigPublic = {
  enabled: true,
  provider: 'NEXTSMS',
  senderId: '',
  username: '',
  customUrl: '',
  hasApiKey: false,
  hasApiSecret: false,
  isConfigured: false,
  configuredViaEnv: false,
  masterPoolBalance: 0,
  totalPurchasedFromAggregator: 0,
  totalAllocatedToUsers: 0,
  totalSentViaPool: 0,
};

const PROVIDER_OPTIONS: Array<{ id: SmsProviderType; label: string; hintSw: string; hintEn: string }> = [
  {
    id: 'NEXTSMS',
    label: 'NextSMS (Tanzania)',
    hintSw: 'Weka API Token (Bearer) au Username + Password (API Secret).',
    hintEn: 'Provide API Token (Bearer) or Username + Password (API Secret).',
  },
  {
    id: 'BEEM',
    label: 'Beem Africa (Tanzania)',
    hintSw: 'Weka API Key na Secret Key kutoka akaunti yako ya Beem.',
    hintEn: 'Provide API Key and Secret Key from your Beem account.',
  },
  {
    id: 'AFRICASTALKING',
    label: "Africa's Talking",
    hintSw: 'Weka Username na API Key kutoka Africa’s Talking.',
    hintEn: "Provide Username and API Key from Africa's Talking.",
  },
  {
    id: 'CUSTOM_HTTP',
    label: 'Custom HTTPS Gateway',
    hintSw: 'Weka HTTPS Endpoint URL (lazima iwe https://).',
    hintEn: 'Provide an HTTPS Endpoint URL (must start with https://).',
  },
];

export const VendorSmsTab: React.FC<VendorSmsTabProps> = ({
  language = 'sw',
  onPoolBalanceChange,
}) => {
  const isSw = language === 'sw';
  const [subTab, setSubTab] = useState<'POOL_API' | 'PACKAGES' | 'USERS' | 'LEDGER'>('POOL_API');
  const [isLoading, setIsLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [config, setConfig] = useState<VendorSmsConfigPublic>(DEFAULT_CONFIG);
  const [packages, setPackages] = useState<SmsPackage[]>([]);
  const [tenants, setTenants] = useState<VendorSmsTenantRow[]>([]);
  const [transactions, setTransactions] = useState<SmsTransaction[]>([]);
  const [dalipayConfigured, setDalipayConfigured] = useState(false);

  // API config form
  const [apiForm, setApiForm] = useState({
    enabled: true,
    provider: 'NEXTSMS' as SmsProviderType,
    senderId: '',
    username: '',
    customUrl: '',
    apiKey: '',
    apiSecret: '',
  });
  const [unlockKey, setUnlockKey] = useState(false);
  const [unlockSecret, setUnlockSecret] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);

  // Top-up pool form
  const [topupCredits, setTopupCredits] = useState<string>('1000');
  const [topupCost, setTopupCost] = useState<string>('');
  const [topupNote, setTopupNote] = useState<string>('');
  const [isToppingUp, setIsToppingUp] = useState(false);

  // Test SMS
  const [testPhone, setTestPhone] = useState('');
  const [testMessage, setTestMessage] = useState(
    'Nexus POS: Majaribio ya SMS Aggregator yamefanikiwa!'
  );
  const [isSendingTest, setIsSendingTest] = useState(false);

  // Packages form modal
  const [pkgModalOpen, setPkgModalOpen] = useState(false);
  const [editingPkg, setEditingPkg] = useState<SmsPackage | null>(null);
  const [pkgForm, setPkgForm] = useState({
    name: '',
    description: '',
    credits: '500',
    priceTZS: '15000',
    active: true,
    popular: false,
  });
  const [isSavingPkg, setIsSavingPkg] = useState(false);
  const [confirmDeletePkgId, setConfirmDeletePkgId] = useState<string | null>(null);

  // Users search & allocate modal
  const [userSearch, setUserSearch] = useState('');
  const [allocateTarget, setAllocateTarget] = useState<VendorSmsTenantRow | null>(null);
  const [allocateMode, setAllocateMode] = useState<'ADD' | 'DEDUCT'>('ADD');
  const [allocateCredits, setAllocateCredits] = useState('100');
  const [allocateAmountTZS, setAllocateAmountTZS] = useState('');
  const [allocateNote, setAllocateNote] = useState('');
  const [returnToPool, setReturnToPool] = useState(true);
  const [isAllocating, setIsAllocating] = useState(false);

  // Ledger filter
  const [ledgerFilter, setLedgerFilter] = useState<string>('ALL');

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
  }, []);

  const loadOverview = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await authFetch(`/api/vendor/sms/overview?_t=${Date.now()}`, { cache: 'no-store' });
      const data: VendorSmsOverviewResponse & { error?: string } = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Imeshindwa kupakia taarifa za SMS.');
      }
      setConfig(data.config);
      setPackages(data.packages || []);
      setTenants(data.tenants || []);
      setTransactions(data.transactions || []);
      setDalipayConfigured(Boolean(data.dalipayConfigured));
      onPoolBalanceChange?.(data.config.masterPoolBalance);

      setApiForm({
        enabled: data.config.enabled,
        provider: data.config.provider,
        senderId: data.config.senderId || '',
        username: data.config.username || '',
        customUrl: data.config.customUrl || '',
        apiKey: '',
        apiSecret: '',
      });
      setUnlockKey(!data.config.hasApiKey);
      setUnlockSecret(!data.config.hasApiSecret);
    } catch (err: any) {
      showToast('error', err?.message || (isSw ? 'Imeshindwa kupakia data za SMS.' : 'Failed to load SMS overview.'));
    } finally {
      setIsLoading(false);
    }
  }, [isSw, onPoolBalanceChange, showToast]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingConfig(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/vendor/sms/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: apiForm.enabled,
          provider: apiForm.provider,
          senderId: apiForm.senderId.trim(),
          username: apiForm.username.trim(),
          customUrl: apiForm.customUrl.trim(),
          apiKey: unlockKey && apiForm.apiKey.trim() ? apiForm.apiKey.trim() : undefined,
          apiSecret: unlockSecret && apiForm.apiSecret.trim() ? apiForm.apiSecret.trim() : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Imeshindwa kuhifadhi mipangilio.');
      setConfig(data.config);
      setApiForm((prev) => ({ ...prev, apiKey: '', apiSecret: '' }));
      setUnlockKey(!data.config.hasApiKey);
      setUnlockSecret(!data.config.hasApiSecret);
      showToast('success', isSw ? 'Mipangilio ya SMS Aggregator imehifadhiwa salama!' : 'SMS aggregator settings saved securely!');
    } catch (err: any) {
      showToast('error', err?.message || 'Hitilafu wakati wa kuhifadhi.');
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleTopupPool = async (e: React.FormEvent) => {
    e.preventDefault();
    const creditsNum = Math.floor(Number(topupCredits));
    if (!Number.isFinite(creditsNum) || creditsNum <= 0) {
      showToast('error', isSw ? 'Weka idadi sahihi ya SMS.' : 'Enter a valid SMS amount.');
      return;
    }
    setIsToppingUp(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/vendor/sms/pool/topup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          credits: creditsNum,
          costTZS: Math.floor(Number(topupCost) || 0),
          note: topupNote.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Imeshindwa kuongeza SMS kwenye Pool.');
      setConfig(data.config);
      onPoolBalanceChange?.(data.config.masterPoolBalance);
      setTopupNote('');
      setTopupCost('');
      showToast(
        'success',
        isSw
          ? `SMS ${creditsNum.toLocaleString()} zimeongezwa! Salio la Pool Kuu sasa ni ${data.config.masterPoolBalance.toLocaleString()}.`
          : `Added ${creditsNum.toLocaleString()} SMS! Master pool is now ${data.config.masterPoolBalance.toLocaleString()}.`
      );
      await loadOverview();
    } catch (err: any) {
      showToast('error', err?.message || 'Imeshindwa kuongeza salio.');
    } finally {
      setIsToppingUp(false);
    }
  };

  const handleSendTestSms = async () => {
    if (!testPhone.trim()) {
      showToast('error', isSw ? 'Weka namba ya simu ya majaribio.' : 'Enter a test phone number.');
      return;
    }
    setIsSendingTest(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/vendor/sms/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: testPhone.trim(), message: testMessage.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'SMS ya majaribio imeshindikana.');
      }
      showToast('success', data.message || (isSw ? 'SMS ya majaribio imetumwa!' : 'Test SMS sent!'));
    } catch (err: any) {
      showToast('error', err?.message || 'Hitilafu ya kutuma SMS ya majaribio.');
    } finally {
      setIsSendingTest(false);
    }
  };

  const openCreatePkg = () => {
    setEditingPkg(null);
    setPkgForm({
      name: '',
      description: '',
      credits: '500',
      priceTZS: '15000',
      active: true,
      popular: false,
    });
    setPkgModalOpen(true);
  };

  const openEditPkg = (pkg: SmsPackage) => {
    setEditingPkg(pkg);
    setPkgForm({
      name: pkg.name,
      description: pkg.description || '',
      credits: String(pkg.credits),
      priceTZS: String(pkg.priceTZS),
      active: pkg.active,
      popular: Boolean(pkg.popular),
    });
    setPkgModalOpen(true);
  };

  const handleSavePkg = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingPkg(true);
    setFeedback(null);
    try {
      const payload = {
        name: pkgForm.name.trim(),
        description: pkgForm.description.trim(),
        credits: Math.floor(Number(pkgForm.credits)),
        priceTZS: Math.floor(Number(pkgForm.priceTZS)),
        active: pkgForm.active,
        popular: pkgForm.popular,
      };
      const url = editingPkg
        ? `/api/vendor/sms/packages/${encodeURIComponent(editingPkg.id)}`
        : '/api/vendor/sms/packages';
      const res = await authFetch(url, {
        method: editingPkg ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Imeshindwa kuhifadhi kifurushi.');
      setPackages(data.packages || []);
      setPkgModalOpen(false);
      showToast(
        'success',
        editingPkg
          ? isSw ? 'Kifurushi kimesasishwa!' : 'Package updated!'
          : isSw ? 'Kifurushi kipya kimeundwa!' : 'Package created!'
      );
    } catch (err: any) {
      showToast('error', err?.message || 'Hitilafu wakati wa kuhifadhi kifurushi.');
    } finally {
      setIsSavingPkg(false);
    }
  };

  const handleTogglePkgActive = async (pkg: SmsPackage) => {
    try {
      const res = await authFetch(`/api/vendor/sms/packages/${encodeURIComponent(pkg.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !pkg.active }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Imeshindwa kubadili hali.');
      setPackages(data.packages || []);
    } catch (err: any) {
      showToast('error', err?.message || 'Hitilafu.');
    }
  };

  const handleDeletePkg = async (pkg: SmsPackage) => {
    try {
      const res = await authFetch(`/api/vendor/sms/packages/${encodeURIComponent(pkg.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Imeshindwa kufuta kifurushi.');
      setPackages(data.packages || []);
      setConfirmDeletePkgId(null);
      showToast('success', isSw ? 'Kifurushi kimefutwa.' : 'Package deleted.');
    } catch (err: any) {
      showToast('error', err?.message || 'Hitilafu.');
    }
  };

  const openAllocateModal = (tenant: VendorSmsTenantRow, mode: 'ADD' | 'DEDUCT') => {
    setAllocateTarget(tenant);
    setAllocateMode(mode);
    setAllocateCredits(mode === 'ADD' ? '100' : '50');
    setAllocateAmountTZS('');
    setAllocateNote('');
    setReturnToPool(true);
  };

  const handleAllocateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allocateTarget) return;
    setIsAllocating(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/vendor/sms/allocate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: allocateTarget.tenantId,
          businessName: allocateTarget.businessName,
          ownerName: allocateTarget.ownerName,
          mode: allocateMode,
          credits: Math.floor(Number(allocateCredits)),
          amountTZS: allocateMode === 'ADD' ? Math.floor(Number(allocateAmountTZS) || 0) : 0,
          note: allocateNote.trim(),
          returnToPool,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Imeshindwa kugawa SMS.');
      setAllocateTarget(null);
      showToast(
        'success',
        allocateMode === 'ADD'
          ? isSw
            ? `SMS zimegawiwa kwa ${allocateTarget.businessName}. Salio lao jipya ni ${Number(data.newBalance).toLocaleString()} SMS.`
            : `SMS granted to ${allocateTarget.businessName}. New balance: ${Number(data.newBalance).toLocaleString()}.`
          : isSw
            ? `SMS zimepunguzwa kutoka ${allocateTarget.businessName}. Salio lao jipya ni ${Number(data.newBalance).toLocaleString()} SMS.`
            : `SMS deducted from ${allocateTarget.businessName}. New balance: ${Number(data.newBalance).toLocaleString()}.`
      );
      await loadOverview();
    } catch (err: any) {
      showToast('error', err?.message || 'Imeshindwa kubadili salio.');
    } finally {
      setIsAllocating(false);
    }
  };

  const filteredTenants = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return tenants;
    return tenants.filter(
      (t) =>
        t.businessName.toLowerCase().includes(q) ||
        t.ownerName.toLowerCase().includes(q) ||
        t.phone.toLowerCase().includes(q) ||
        t.email.toLowerCase().includes(q) ||
        t.tenantId.toLowerCase().includes(q)
    );
  }, [tenants, userSearch]);

  const filteredTransactions = useMemo(() => {
    if (ledgerFilter === 'ALL') return transactions;
    return transactions.filter((t) => t.type === ledgerFilter);
  }, [transactions, ledgerFilter]);

  const selectedProviderMeta = PROVIDER_OPTIONS.find((p) => p.id === apiForm.provider) || PROVIDER_OPTIONS[0];

  const txTypeLabel = (type: SmsTransaction['type']) => {
    switch (type) {
      case 'POOL_TOPUP':
        return { label: isSw ? 'Ongezeko Pool' : 'Pool Top-Up', cls: 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300' };
      case 'PACKAGE_PURCHASE':
        return { label: isSw ? 'Ununuzi Kifurushi' : 'Package Purchase', cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' };
      case 'MANUAL_ALLOCATION':
        return { label: isSw ? 'Ugawaji Vendor' : 'Manual Grant', cls: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300' };
      case 'MANUAL_DEDUCTION':
        return { label: isSw ? 'Upunguzaji Vendor' : 'Manual Deduction', cls: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300' };
      case 'SMS_SENT':
        return { label: isSw ? 'SMS Imetumwa' : 'SMS Sent', cls: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300' };
      case 'SMS_REFUND':
        return { label: isSw ? 'Kurudishiwa' : 'Refund', cls: 'bg-teal-100 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300' };
      default:
        return { label: type, cls: 'bg-slate-100 text-slate-700' };
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-200 dark:border-slate-800 p-6 shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-[#007AFF] flex items-center justify-center shrink-0">
            <MessageSquare className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-black text-gray-900 dark:text-white">
              {isSw ? 'SMS Aggregator Pool & Vifurushi vya Watumiaji' : 'SMS Aggregator Pool & Reseller Packages'}
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
              {isSw
                ? 'Weka API ya SMS (Aggregator), ongeza salio lako mf. SMS 1,000, tengeneza vifurushi vya bei yako, na ugawie watumiaji moja kwa moja au wakishalipa.'
                : 'Connect your aggregator SMS API, top up your master credit pool, set your own packages, and allocate or sell SMS credits to tenants.'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              config.enabled && config.isConfigured
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900'
                : 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900'
            }`}
          >
            {config.enabled && config.isConfigured ? (
              <CheckCircle2 className="w-3.5 h-3.5" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5" />
            )}
            {config.enabled && config.isConfigured
              ? isSw ? 'API Imeunganishwa' : 'API Connected'
              : isSw ? 'API Haijakamilika' : 'API Not Ready'}
          </span>
          <span
            className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
              dalipayConfigured
                ? 'bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-900'
                : 'bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
            }`}
          >
            DaliPay: {dalipayConfigured ? (isSw ? 'Tayari' : 'Ready') : (isSw ? 'Haijawekwa' : 'Not Set')}
          </span>
          <button
            type="button"
            onClick={loadOverview}
            disabled={isLoading}
            className="px-3.5 py-1.5 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>{isSw ? 'Onyesha Upya' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-gradient-to-br from-[#007AFF] to-blue-700 text-white rounded-3xl p-5 shadow-md shadow-blue-500/20">
          <p className="text-xs font-bold uppercase tracking-wider text-blue-100">
            {isSw ? 'Salio la Pool Kuu' : 'Master Pool Balance'}
          </p>
          <p className="text-3xl font-black mt-2 tabular-nums">
            {config.masterPoolBalance.toLocaleString()}
          </p>
          <p className="text-xs text-blue-100 mt-1">
            {isSw ? 'SMS zinazoweza kugawiwa / kuuzwa' : 'SMS ready to allocate or sell'}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-200 dark:border-slate-800 p-5 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
            {isSw ? 'Jumla Zilizonunuliwa' : 'Total Purchased'}
          </p>
          <p className="text-2xl font-black text-gray-900 dark:text-white mt-2 tabular-nums">
            {config.totalPurchasedFromAggregator.toLocaleString()}
          </p>
          <p className="text-xs text-gray-400 mt-1">
            {isSw ? 'Kutoka kwa Aggregator' : 'Added from aggregator'}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-200 dark:border-slate-800 p-5 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
            {isSw ? 'Zilizogawiwa / Kuuzwa' : 'Allocated to Users'}
          </p>
          <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-2 tabular-nums">
            {config.totalAllocatedToUsers.toLocaleString()}
          </p>
          <p className="text-xs text-gray-400 mt-1">
            {isSw ? `Vifurushi ${packages.filter((p) => p.active).length} vinauzwa` : `${packages.filter((p) => p.active).length} active packages`}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-200 dark:border-slate-800 p-5 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
            {isSw ? 'Jumla Zilizotumwa' : 'Total SMS Sent'}
          </p>
          <p className="text-2xl font-black text-indigo-600 dark:text-indigo-400 mt-2 tabular-nums">
            {config.totalSentViaPool.toLocaleString()}
          </p>
          <p className="text-xs text-gray-400 mt-1">
            {isSw ? `Watumiaji ${tenants.length}` : `${tenants.length} businesses`}
          </p>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-4 rounded-2xl border flex items-start justify-between gap-3 text-sm font-semibold ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-200'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Sub-Navigation */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'POOL_API' as const, icon: Settings2, label: isSw ? 'Pool & Aggregator API' : 'Pool & Aggregator API' },
          { id: 'PACKAGES' as const, icon: Package, label: isSw ? `Vifurushi vya SMS (${packages.length})` : `SMS Packages (${packages.length})` },
          { id: 'USERS' as const, icon: Users, label: isSw ? `Gawa kwa Watumiaji (${tenants.length})` : `Allocate to Users (${tenants.length})` },
          { id: 'LEDGER' as const, icon: History, label: isSw ? 'Historia ya SMS' : 'SMS Ledger' },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`px-4 py-2.5 rounded-2xl text-sm font-bold flex items-center gap-2 transition-all cursor-pointer ${
                active
                  ? 'bg-gray-900 text-white dark:bg-white dark:text-slate-900 shadow-sm'
                  : 'bg-white dark:bg-slate-900 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-slate-800 hover:bg-gray-50 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* SUBTAB: POOL & API */}
      {subTab === 'POOL_API' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Top-Up Master Pool */}
          <div className="xl:col-span-5 space-y-6">
            <form
              onSubmit={handleTopupPool}
              className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-200 dark:border-slate-800 p-6 shadow-sm space-y-4"
            >
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-[#007AFF]">
                  <Coins className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-black text-gray-900 dark:text-white">
                    {isSw ? 'Ongeza Salio la SMS Pool' : 'Top Up Master SMS Pool'}
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {isSw
                      ? 'Ukinunua SMS kwa aggregator (mf. 1,000), ziingize hapa ili uweze kuzigawa.'
                      : 'Record SMS credits purchased from your aggregator to distribute.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {[500, 1000, 2500, 5000, 10000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setTopupCredits(String(preset))}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                      topupCredits === String(preset)
                        ? 'bg-[#007AFF] text-white border-[#007AFF]'
                        : 'bg-gray-50 dark:bg-slate-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-slate-700 hover:bg-gray-100'
                    }`}
                  >
                    +{preset.toLocaleString()} SMS
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                    {isSw ? 'Idadi ya SMS' : 'SMS Credits'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10000000}
                    required
                    value={topupCredits}
                    onChange={(e) => setTopupCredits(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                    {isSw ? 'Gharama (TZS - hiari)' : 'Cost (TZS - optional)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={topupCost}
                    onChange={(e) => setTopupCost(e.target.value)}
                    placeholder="mf. 18000"
                    className="w-full px-4 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm font-semibold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                  {isSw ? 'Maelezo / Risiti (hiari)' : 'Note / Receipt Ref (optional)'}
                </label>
                <input
                  type="text"
                  value={topupNote}
                  onChange={(e) => setTopupNote(e.target.value)}
                  placeholder={isSw ? 'mf. Manunuzi ya NextSMS invoice #412' : 'e.g. NextSMS invoice #412'}
                  className="w-full px-4 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
              </div>

              <button
                type="submit"
                disabled={isToppingUp}
                className="w-full py-3 rounded-2xl bg-[#007AFF] hover:bg-blue-600 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{isToppingUp ? (isSw ? 'Inaongeza...' : 'Adding...') : (isSw ? 'Ongeza SMS Kwenye Pool Kuu' : 'Add SMS to Master Pool')}</span>
              </button>
            </form>

            {/* Quick Test SMS */}
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-200 dark:border-slate-800 p-6 shadow-sm space-y-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600">
                  <Send className="w-4 h-4" />
                </div>
                <h3 className="font-black text-gray-900 dark:text-white">
                  {isSw ? 'Jaribu Kutuma SMS' : 'Send Test SMS'}
                </h3>
              </div>
              <input
                type="tel"
                value={testPhone}
                onChange={(e) => setTestPhone(e.target.value)}
                placeholder="0754123456"
                className="w-full px-4 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <textarea
                rows={2}
                value={testMessage}
                onChange={(e) => setTestMessage(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="button"
                onClick={handleSendTestSms}
                disabled={isSendingTest || !config.isConfigured}
                className="w-full py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>{isSendingTest ? (isSw ? 'Inatuma...' : 'Sending...') : (isSw ? 'Tuma SMS ya Majaribio' : 'Send Test SMS')}</span>
              </button>
            </div>
          </div>

          {/* Aggregator API Settings */}
          <form
            onSubmit={handleSaveConfig}
            className="xl:col-span-7 bg-white dark:bg-slate-900 rounded-3xl border border-gray-200 dark:border-slate-800 p-6 shadow-sm space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-gray-100 dark:border-slate-800">
              <div>
                <h3 className="font-black text-lg text-gray-900 dark:text-white">
                  {isSw ? 'Mipangilio ya API ya SMS Aggregator' : 'SMS Aggregator API Configuration'}
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  {isSw
                    ? 'Funguo zako za API zinalindwa kwenye server pekee na hazionyeshwi kwa wamiliki wa maduka.'
                    : 'Your API credentials stay strictly on the server and are never exposed to business owners.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setApiForm((prev) => ({ ...prev, enabled: !prev.enabled }))}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 border cursor-pointer ${
                  apiForm.enabled
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300'
                    : 'bg-gray-100 border-gray-200 text-gray-600 dark:bg-slate-800 dark:border-slate-700 dark:text-gray-400'
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                <span>{apiForm.enabled ? (isSw ? 'Imewashwa' : 'Enabled') : (isSw ? 'Imezimwa' : 'Disabled')}</span>
              </button>
            </div>

            {config.configuredViaEnv && (
              <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-xs text-blue-700 dark:text-blue-300 font-semibold">
                {isSw
                  ? 'Baadhi ya funguo za SMS zimewekwa kupitia Environment Variables (.env) za server.'
                  : 'Some SMS credentials are currently provided via server environment variables.'}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                  {isSw ? 'Mtoa Huduma (Aggregator)' : 'SMS Provider'}
                </label>
                <select
                  value={apiForm.provider}
                  onChange={(e) => setApiForm((prev) => ({ ...prev, provider: e.target.value as SmsProviderType }))}
                  className="w-full px-4 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm font-semibold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                >
                  {PROVIDER_OPTIONS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-gray-500 mt-1">
                  {isSw ? selectedProviderMeta.hintSw : selectedProviderMeta.hintEn}
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                  Sender ID (max 11-15 chars)
                </label>
                <input
                  type="text"
                  maxLength={15}
                  value={apiForm.senderId}
                  onChange={(e) => setApiForm((prev) => ({ ...prev, senderId: e.target.value }))}
                  placeholder="mf. NEXUSPOS"
                  className="w-full px-4 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                  {isSw ? 'Username (NextSMS / Africa’s Talking)' : 'Username'}
                </label>
                <input
                  type="text"
                  autoComplete="off"
                  value={apiForm.username}
                  onChange={(e) => setApiForm((prev) => ({ ...prev, username: e.target.value }))}
                  placeholder={apiForm.provider === 'AFRICASTALKING' ? 'sandbox / live username' : 'Account username'}
                  className="w-full px-4 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
              </div>

              {apiForm.provider === 'CUSTOM_HTTP' && (
                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                    Custom HTTPS Endpoint URL
                  </label>
                  <input
                    type="url"
                    value={apiForm.customUrl}
                    onChange={(e) => setApiForm((prev) => ({ ...prev, customUrl: e.target.value }))}
                    placeholder="https://api.example.com/sms/send"
                    className="w-full px-4 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                  />
                </div>
              )}

              {/* API Key */}
              <div className="md:col-span-2">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-gray-700 dark:text-gray-300">
                    {apiForm.provider === 'NEXTSMS' ? 'API Token / Key' : 'API Key'}
                    {config.hasApiKey && (
                      <span className="ml-2 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                        • {isSw ? 'Imehifadhiwa Salama' : 'Stored Securely'}
                      </span>
                    )}
                  </label>
                  {config.hasApiKey && (
                    <button
                      type="button"
                      onClick={() => setUnlockKey((v) => !v)}
                      className="text-xs font-bold text-[#007AFF] hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      {unlockKey ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                      <span>{unlockKey ? (isSw ? 'Funga' : 'Cancel') : (isSw ? 'Badilisha' : 'Replace')}</span>
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  autoComplete="new-password"
                  disabled={config.hasApiKey && !unlockKey}
                  value={apiForm.apiKey}
                  onChange={(e) => setApiForm((prev) => ({ ...prev, apiKey: e.target.value }))}
                  placeholder={
                    config.hasApiKey && !unlockKey
                      ? '••••••••••••••••••••••••'
                      : isSw ? 'Bandika API Key / Token mpya hapa...' : 'Paste new API Key / Token...'
                  }
                  className="w-full px-4 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm font-mono text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF] disabled:opacity-60"
                />
              </div>

              {/* API Secret */}
              <div className="md:col-span-2">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-gray-700 dark:text-gray-300">
                    {apiForm.provider === 'NEXTSMS' ? 'Password / API Secret (hiari)' : 'API Secret Key'}
                    {config.hasApiSecret && (
                      <span className="ml-2 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                        • {isSw ? 'Imehifadhiwa Salama' : 'Stored Securely'}
                      </span>
                    )}
                  </label>
                  {config.hasApiSecret && (
                    <button
                      type="button"
                      onClick={() => setUnlockSecret((v) => !v)}
                      className="text-xs font-bold text-[#007AFF] hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      {unlockSecret ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                      <span>{unlockSecret ? (isSw ? 'Funga' : 'Cancel') : (isSw ? 'Badilisha' : 'Replace')}</span>
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  autoComplete="new-password"
                  disabled={config.hasApiSecret && !unlockSecret}
                  value={apiForm.apiSecret}
                  onChange={(e) => setApiForm((prev) => ({ ...prev, apiSecret: e.target.value }))}
                  placeholder={
                    config.hasApiSecret && !unlockSecret
                      ? '••••••••••••••••••••••••'
                      : isSw ? 'Bandika Secret Key / Password mpya...' : 'Paste new Secret Key / Password...'
                  }
                  className="w-full px-4 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm font-mono text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF] disabled:opacity-60"
                />
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={isSavingConfig}
                className="px-6 py-3 rounded-2xl bg-[#007AFF] hover:bg-blue-600 text-white font-bold text-sm flex items-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{isSavingConfig ? (isSw ? 'Inahifadhi...' : 'Saving...') : (isSw ? 'Hifadhi Mipangilio ya API' : 'Save API Configuration')}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SUBTAB: PACKAGES */}
      {subTab === 'PACKAGES' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="font-black text-lg text-gray-900 dark:text-white">
                {isSw ? 'Vifurushi vya SMS kwa Wateja Wako' : 'Customer SMS Packages'}
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {isSw
                  ? 'Wamiliki wa biashara wataona vifurushi vilivyowashwa ndani ya Settings → SMS na kulipia kupitia DaliPay.'
                  : 'Business owners see active packages under Settings → SMS and pay securely via DaliPay.'}
              </p>
            </div>
            <button
              type="button"
              onClick={openCreatePkg}
              className="px-4 py-2.5 rounded-2xl bg-[#007AFF] hover:bg-blue-600 text-white font-bold text-sm flex items-center gap-2 cursor-pointer self-start sm:self-auto"
            >
              <Plus className="w-4 h-4" />
              <span>{isSw ? 'Ongeza Kifurushi Kipya' : 'New Package'}</span>
            </button>
          </div>

          {packages.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-dashed border-gray-300 dark:border-slate-700 p-12 text-center">
              <Package className="w-10 h-10 text-gray-300 mx-auto mb-3" />
              <p className="font-bold text-gray-700 dark:text-gray-300">
                {isSw ? 'Bado hujatengeneza vifurushi vya SMS.' : 'No SMS packages created yet.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {packages.map((pkg) => {
                const perSms = pkg.credits > 0 ? Math.round(pkg.priceTZS / pkg.credits) : 0;
                return (
                  <div
                    key={pkg.id}
                    className={`bg-white dark:bg-slate-900 rounded-3xl border p-6 shadow-sm flex flex-col justify-between gap-4 transition-all ${
                      pkg.popular
                        ? 'border-[#007AFF] ring-1 ring-[#007AFF]/20'
                        : 'border-gray-200 dark:border-slate-800'
                    } ${!pkg.active ? 'opacity-65' : ''}`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="font-black text-gray-900 dark:text-white">{pkg.name}</h4>
                            {pkg.popular && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-100 text-[#007AFF] dark:bg-blue-950 dark:text-blue-300 flex items-center gap-1">
                                <Sparkles className="w-3 h-3" />
                                {isSw ? 'MAARUFU' : 'POPULAR'}
                              </span>
                            )}
                          </div>
                          {pkg.description && (
                            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{pkg.description}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleTogglePkgActive(pkg)}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-black cursor-pointer ${
                            pkg.active
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                              : 'bg-gray-200 text-gray-600 dark:bg-slate-800 dark:text-gray-400'
                          }`}
                        >
                          {pkg.active ? (isSw ? 'INAUZWA' : 'ACTIVE') : (isSw ? 'IMEZIMWA' : 'PAUSED')}
                        </button>
                      </div>

                      <div className="bg-gray-50 dark:bg-slate-800/70 rounded-2xl p-4 flex items-baseline justify-between">
                        <div>
                          <p className="text-2xl font-black text-[#007AFF] tabular-nums">
                            {pkg.credits.toLocaleString()} <span className="text-xs font-bold text-gray-500">SMS</span>
                          </p>
                          <p className="text-[11px] text-gray-500 mt-0.5">
                            ~TZS {perSms.toLocaleString()} / SMS
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-lg font-black text-gray-900 dark:text-white tabular-nums">
                            TZS {pkg.priceTZS.toLocaleString()}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100 dark:border-slate-800">
                      {confirmDeletePkgId === pkg.id ? (
                        <>
                          <span className="text-[11px] font-bold text-rose-600 mr-auto">
                            {isSw ? 'Futa kifurushi?' : 'Delete?'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePkgId(null)}
                            className="px-3 py-1.5 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-600 dark:text-gray-300 cursor-pointer"
                          >
                            {isSw ? 'Hapana' : 'No'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeletePkg(pkg)}
                            className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-xs font-bold text-white cursor-pointer"
                          >
                            {isSw ? 'Ndiyo, Futa' : 'Yes, Delete'}
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditPkg(pkg)}
                            className="px-3 py-1.5 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>{isSw ? 'Hariri' : 'Edit'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePkgId(pkg.id)}
                            className="px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-900/50 text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-1.5 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{isSw ? 'Futa' : 'Delete'}</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB: USERS ALLOCATION */}
      {subTab === 'USERS' && (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-200 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-gray-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="font-black text-gray-900 dark:text-white">
                {isSw ? 'Gawa au Punguza SMS kwa Wamiliki wa Biashara' : 'Allocate or Deduct SMS Credits'}
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {isSw
                  ? `Salio la Pool Kuu linalopatikana: ${config.masterPoolBalance.toLocaleString()} SMS`
                  : `Available Master Pool Balance: ${config.masterPoolBalance.toLocaleString()} SMS`}
              </p>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder={isSw ? 'Tafuta duka, mmiliki au simu...' : 'Search business, owner or phone...'}
                className="w-full pl-9 pr-4 py-2 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 dark:bg-slate-800/70 text-xs font-bold uppercase text-gray-500 dark:text-gray-400">
                <tr>
                  <th className="px-5 py-3 text-left">{isSw ? 'Biashara / Mmiliki' : 'Business / Owner'}</th>
                  <th className="px-4 py-3 text-left">{isSw ? 'Aina' : 'Type'}</th>
                  <th className="px-4 py-3 text-right">{isSw ? 'Salio la SMS' : 'SMS Balance'}</th>
                  <th className="px-4 py-3 text-right">{isSw ? 'Zilizopokelewa' : 'Purchased / Granted'}</th>
                  <th className="px-4 py-3 text-right">{isSw ? 'Zilizotumwa' : 'Sent'}</th>
                  <th className="px-5 py-3 text-right">{isSw ? 'Hatua' : 'Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                {filteredTenants.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-gray-400">
                      {isSw ? 'Hakuna mmiliki aliyepatikana.' : 'No matching businesses found.'}
                    </td>
                  </tr>
                ) : (
                  filteredTenants.map((tenant) => (
                    <tr key={tenant.tenantId} className="hover:bg-gray-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-5 py-3.5">
                        <p className="font-bold text-gray-900 dark:text-white">{tenant.businessName}</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          {tenant.ownerName} {tenant.phone ? `• ${tenant.phone}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="px-2 py-0.5 rounded-lg bg-gray-100 dark:bg-slate-800 text-[11px] font-bold text-gray-700 dark:text-gray-300">
                          {tenant.businessType}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right font-black text-[#007AFF] tabular-nums">
                        {tenant.smsBalance.toLocaleString()}
                      </td>
                      <td className="px-4 py-3.5 text-right text-gray-600 dark:text-gray-300 tabular-nums">
                        {tenant.totalPurchasedCredits.toLocaleString()}
                      </td>
                      <td className="px-4 py-3.5 text-right text-gray-600 dark:text-gray-300 tabular-nums">
                        {tenant.totalSentCredits.toLocaleString()}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openAllocateModal(tenant, 'ADD')}
                            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{isSw ? 'Gawa' : 'Give'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openAllocateModal(tenant, 'DEDUCT')}
                            disabled={tenant.smsBalance <= 0}
                            className="px-3 py-1.5 rounded-xl border border-gray-200 dark:border-slate-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-800 text-xs font-bold flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                            <span>{isSw ? 'Punguza' : 'Deduct'}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBTAB: LEDGER */}
      {subTab === 'LEDGER' && (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-200 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-gray-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-black text-gray-900 dark:text-white">
              {isSw ? 'Historia ya Miamala ya SMS' : 'SMS Credit Ledger'}
            </h3>
            <select
              value={ledgerFilter}
              onChange={(e) => setLedgerFilter(e.target.value)}
              className="px-3.5 py-2 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-800 dark:text-gray-200 outline-none"
            >
              <option value="ALL">{isSw ? 'Aina Zote' : 'All Types'}</option>
              <option value="POOL_TOPUP">{isSw ? 'Ongezeko la Pool' : 'Pool Top-ups'}</option>
              <option value="PACKAGE_PURCHASE">{isSw ? 'Ununuzi wa Vifurushi' : 'Package Purchases'}</option>
              <option value="MANUAL_ALLOCATION">{isSw ? 'Ugawaji wa Vendor' : 'Manual Allocations'}</option>
              <option value="MANUAL_DEDUCTION">{isSw ? 'Upunguzaji wa Vendor' : 'Manual Deductions'}</option>
              <option value="SMS_SENT">{isSw ? 'SMS Zilizotumwa' : 'SMS Sent'}</option>
              <option value="SMS_REFUND">{isSw ? 'SMS Zilizorudishwa' : 'Refunds'}</option>
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 dark:bg-slate-800/70 text-xs font-bold uppercase text-gray-500 dark:text-gray-400">
                <tr>
                  <th className="px-5 py-3 text-left">{isSw ? 'Tarehe' : 'Date'}</th>
                  <th className="px-4 py-3 text-left">{isSw ? 'Aina' : 'Type'}</th>
                  <th className="px-4 py-3 text-left">{isSw ? 'Biashara / Maelezo' : 'Business / Note'}</th>
                  <th className="px-4 py-3 text-right">{isSw ? 'SMS' : 'Credits'}</th>
                  <th className="px-4 py-3 text-right">{isSw ? 'Kiasi (TZS)' : 'Amount'}</th>
                  <th className="px-5 py-3 text-right">{isSw ? 'Salio Pool' : 'Pool After'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                {filteredTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-gray-400">
                      {isSw ? 'Hakuna miamala ya SMS bado.' : 'No SMS transactions yet.'}
                    </td>
                  </tr>
                ) : (
                  filteredTransactions.map((tx) => {
                    const meta = txTypeLabel(tx.type);
                    const isPositive = tx.creditsDelta >= 0;
                    return (
                      <tr key={tx.id} className="hover:bg-gray-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-5 py-3 text-xs text-gray-500 dark:text-gray-400 whitespace-nowrap">
                          {new Date(tx.createdAt).toLocaleString(isSw ? 'sw-TZ' : 'en-US')}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${meta.cls}`}>
                            {meta.label}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {tx.businessName && (
                            <p className="font-bold text-gray-900 dark:text-white text-xs">{tx.businessName}</p>
                          )}
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            {tx.packageName ? `${tx.packageName} — ` : ''}
                            {tx.note || tx.messagePreview || ''}
                          </p>
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-black tabular-nums whitespace-nowrap ${
                            isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          <span className="inline-flex items-center gap-0.5">
                            {isPositive ? <ArrowDownLeft className="w-3.5 h-3.5" /> : <ArrowUpRight className="w-3.5 h-3.5" />}
                            {isPositive ? '+' : ''}
                            {tx.creditsDelta.toLocaleString()}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right text-xs font-semibold text-gray-700 dark:text-gray-300 tabular-nums whitespace-nowrap">
                          {tx.amountTZS ? `TZS ${tx.amountTZS.toLocaleString()}` : '—'}
                        </td>
                        <td className="px-5 py-3 text-right text-xs font-bold text-gray-700 dark:text-gray-300 tabular-nums whitespace-nowrap">
                          {typeof tx.poolBalanceAfter === 'number' ? tx.poolBalanceAfter.toLocaleString() : '—'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Package Create / Edit Modal */}
      {pkgModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSavePkg}
            className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-200 dark:border-slate-800 shadow-2xl w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-black text-gray-900 dark:text-white">
                {editingPkg
                  ? isSw ? 'Hariri Kifurushi cha SMS' : 'Edit SMS Package'
                  : isSw ? 'Tengeneza Kifurushi cha SMS' : 'Create SMS Package'}
              </h3>
              <button
                type="button"
                onClick={() => setPkgModalOpen(false)}
                className="p-1.5 rounded-xl hover:bg-gray-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5 text-gray-500" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                {isSw ? 'Jina la Kifurushi' : 'Package Name'}
              </label>
              <input
                type="text"
                required
                value={pkgForm.name}
                onChange={(e) => setPkgForm((p) => ({ ...p, name: e.target.value }))}
                placeholder={isSw ? 'mf. Kifurushi cha Biashara (500 SMS)' : 'e.g. Business 500 SMS'}
                className="w-full px-4 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                  {isSw ? 'Idadi ya SMS' : 'SMS Credits'}
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={pkgForm.credits}
                  onChange={(e) => setPkgForm((p) => ({ ...p, credits: e.target.value }))}
                  className="w-full px-4 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                  {isSw ? 'Bei (TZS)' : 'Price (TZS)'}
                </label>
                <input
                  type="number"
                  min={100}
                  required
                  value={pkgForm.priceTZS}
                  onChange={(e) => setPkgForm((p) => ({ ...p, priceTZS: e.target.value }))}
                  className="w-full px-4 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
              </div>
            </div>

            {Number(pkgForm.credits) > 0 && Number(pkgForm.priceTZS) > 0 && (
              <p className="text-xs font-semibold text-[#007AFF]">
                {isSw ? 'Gharama kwa SMS 1:' : 'Effective rate:'} TZS{' '}
                {Math.round(Number(pkgForm.priceTZS) / Number(pkgForm.credits)).toLocaleString()} / SMS
              </p>
            )}

            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                {isSw ? 'Maelezo Fupi' : 'Description'}
              </label>
              <textarea
                rows={2}
                value={pkgForm.description}
                onChange={(e) => setPkgForm((p) => ({ ...p, description: e.target.value }))}
                className="w-full px-4 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>

            <div className="flex items-center gap-6">
              <label className="flex items-center gap-2 text-xs font-bold text-gray-700 dark:text-gray-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pkgForm.active}
                  onChange={(e) => setPkgForm((p) => ({ ...p, active: e.target.checked }))}
                  className="w-4 h-4 accent-[#007AFF]"
                />
                <span>{isSw ? 'Kifurushi kiuzwe sasa' : 'Active for purchase'}</span>
              </label>
              <label className="flex items-center gap-2 text-xs font-bold text-gray-700 dark:text-gray-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pkgForm.popular}
                  onChange={(e) => setPkgForm((p) => ({ ...p, popular: e.target.checked }))}
                  className="w-4 h-4 accent-[#007AFF]"
                />
                <span>{isSw ? 'Weka beji ya Maarufu' : 'Mark Popular'}</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPkgModalOpen(false)}
                className="px-4 py-2.5 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-700 dark:text-gray-300 cursor-pointer"
              >
                {isSw ? 'Ghairi' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={isSavingPkg}
                className="px-5 py-2.5 rounded-xl bg-[#007AFF] hover:bg-blue-600 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {isSavingPkg ? (isSw ? 'Inahifadhi...' : 'Saving...') : (isSw ? 'Hifadhi Kifurushi' : 'Save Package')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Allocate / Deduct Modal */}
      {allocateTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleAllocateSubmit}
            className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-200 dark:border-slate-800 shadow-2xl w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-black text-gray-900 dark:text-white">
                {allocateMode === 'ADD'
                  ? isSw ? 'Gawa SMS kwa Mtumiaji' : 'Grant SMS Credits'
                  : isSw ? 'Punguza SMS za Mtumiaji' : 'Deduct SMS Credits'}
              </h3>
              <button
                type="button"
                onClick={() => setAllocateTarget(null)}
                className="p-1.5 rounded-xl hover:bg-gray-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5 text-gray-500" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-gray-50 dark:bg-slate-800 text-xs space-y-1">
              <p className="font-black text-gray-900 dark:text-white text-sm">{allocateTarget.businessName}</p>
              <p className="text-gray-500 dark:text-gray-400">
                {isSw ? 'Salio lao la sasa:' : 'Current balance:'}{' '}
                <strong className="text-[#007AFF]">{allocateTarget.smsBalance.toLocaleString()} SMS</strong>
              </p>
              {allocateMode === 'ADD' && (
                <p className="text-gray-500 dark:text-gray-400">
                  {isSw ? 'Salio la Pool Kuu:' : 'Master Pool:'}{' '}
                  <strong className="text-emerald-600">{config.masterPoolBalance.toLocaleString()} SMS</strong>
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                {isSw ? 'Idadi ya SMS' : 'SMS Credits'}
              </label>
              <input
                type="number"
                min={1}
                required
                value={allocateCredits}
                onChange={(e) => setAllocateCredits(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>

            {allocateMode === 'ADD' && (
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                  {isSw ? 'Kiasi alicholipa nje ya mfumo (TZS - hiari)' : 'Offline Payment Received (TZS - optional)'}
                </label>
                <input
                  type="number"
                  min={0}
                  value={allocateAmountTZS}
                  onChange={(e) => setAllocateAmountTZS(e.target.value)}
                  placeholder="0"
                  className="w-full px-4 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
              </div>
            )}

            {allocateMode === 'DEDUCT' && (
              <label className="flex items-center gap-2 text-xs font-bold text-gray-700 dark:text-gray-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={returnToPool}
                  onChange={(e) => setReturnToPool(e.target.checked)}
                  className="w-4 h-4 accent-[#007AFF]"
                />
                <span>{isSw ? 'Rudisha SMS hizi kwenye Pool Kuu' : 'Return credits to Master Pool'}</span>
              </label>
            )}

            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                {isSw ? 'Maelezo (hiari)' : 'Note (optional)'}
              </label>
              <input
                type="text"
                value={allocateNote}
                onChange={(e) => setAllocateNote(e.target.value)}
                placeholder={isSw ? 'mf. Malipo ya M-Pesa ya moja kwa moja' : 'e.g. Direct cash payment'}
                className="w-full px-4 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAllocateTarget(null)}
                className="px-4 py-2.5 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-700 dark:text-gray-300 cursor-pointer"
              >
                {isSw ? 'Ghairi' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={isAllocating}
                className={`px-5 py-2.5 rounded-xl text-white text-xs font-bold cursor-pointer disabled:opacity-60 ${
                  allocateMode === 'ADD' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {isAllocating
                  ? isSw ? 'Inahifadhi...' : 'Saving...'
                  : allocateMode === 'ADD'
                    ? isSw ? 'Thibitisha & Gawa SMS' : 'Confirm & Grant'
                    : isSw ? 'Thibitisha Upunguzaji' : 'Confirm Deduction'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
