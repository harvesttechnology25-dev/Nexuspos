import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  MessageSquare,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Clock,
  Smartphone,
  X,
  History,
  ArrowDownLeft,
  ArrowUpRight,
  ShieldCheck,
  Loader2,
} from 'lucide-react';
import { authFetch } from '../services/authSession';
import {
  DALIPAY_PROVIDERS,
  detectTanzaniaNetwork,
  formatTanzaniaLocalPhone,
} from '../services/dalipayService';
import {
  DaliPayProvider,
  SmsPackage,
  SmsTransaction,
  TenantSmsWalletResponse,
} from '../types';

interface TenantSmsWalletPanelProps {
  language?: 'en' | 'sw';
  businessName?: string;
  customerName?: string;
  defaultPhone?: string;
  tenantId?: string;
}

export const TenantSmsWalletPanel: React.FC<TenantSmsWalletPanelProps> = ({
  language = 'sw',
  businessName = '',
  customerName = '',
  defaultPhone = '',
  tenantId,
}) => {
  const isSw = language === 'sw';
  const [wallet, setWallet] = useState<TenantSmsWalletResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  // Checkout Modal State
  const [selectedPkg, setSelectedPkg] = useState<SmsPackage | null>(null);
  const [phone, setPhone] = useState(defaultPhone || '');
  const [provider, setProvider] = useState<DaliPayProvider>('Mpesa');
  const [checkoutStep, setCheckoutStep] = useState<'FORM' | 'PENDING' | 'COMPLETED' | 'FAILED'>('FORM');
  const [checkoutMsg, setCheckoutMsg] = useState('');
  const [activeRef, setActiveRef] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const loadWallet = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await authFetch(`/api/sms/wallet?_t=${Date.now()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Imeshindwa kupakia salio la SMS.');
      }
      setWallet(data as TenantSmsWalletResponse);
      window.dispatchEvent(
        new CustomEvent('nexus-sms-balance-updated', { detail: { balance: data.balance } })
      );
    } catch (err: any) {
      setError(err?.message || (isSw ? 'Imeshindwa kupakia taarifa za SMS.' : 'Failed to load SMS wallet.'));
    } finally {
      setIsLoading(false);
    }
  }, [isSw]);

  useEffect(() => {
    loadWallet();
    return () => stopPolling();
  }, [loadWallet, stopPolling]);

  useEffect(() => {
    const onBalanceEvent = (evt: Event) => {
      const bal = (evt as CustomEvent<{ balance?: number }>).detail?.balance;
      if (typeof bal === 'number') {
        setWallet((prev) => (prev ? { ...prev, balance: bal } : prev));
      }
    };
    window.addEventListener('nexus-sms-balance-updated', onBalanceEvent);
    return () => window.removeEventListener('nexus-sms-balance-updated', onBalanceEvent);
  }, []);

  useEffect(() => {
    if (defaultPhone && !phone) {
      setPhone(defaultPhone);
      const info = detectTanzaniaNetwork(defaultPhone);
      if (info.type !== 'UNKNOWN') setProvider(info.provider);
    }
  }, [defaultPhone, phone]);

  const openBuyModal = (pkg: SmsPackage) => {
    stopPolling();
    setSelectedPkg(pkg);
    setCheckoutStep('FORM');
    setCheckoutMsg('');
    setActiveRef(null);
    if (defaultPhone) {
      setPhone(defaultPhone);
      const info = detectTanzaniaNetwork(defaultPhone);
      if (info.type !== 'UNKNOWN') setProvider(info.provider);
    }
  };

  const closeModal = () => {
    stopPolling();
    setSelectedPkg(null);
    setCheckoutStep('FORM');
    setActiveRef(null);
  };

  const startPollingOrder = useCallback(
    (reference: string) => {
      stopPolling();
      let attempts = 0;
      pollTimerRef.current = window.setInterval(async () => {
        attempts += 1;
        if (attempts > 45) {
          stopPolling();
          return;
        }
        try {
          const res = await authFetch(`/api/sms/purchase/status/${encodeURIComponent(reference)}?_t=${Date.now()}`, {
            cache: 'no-store',
          });
          if (!res.ok) return;
          const data = await res.json();
          if (data.status === 'COMPLETED') {
            stopPolling();
            setCheckoutStep('COMPLETED');
            setCheckoutMsg(
              isSw
                ? `Malipo yamethibitishwa! Salio lako jipya ni SMS ${Number(data.walletBalance || 0).toLocaleString()}.`
                : `Payment confirmed! Your new balance is ${Number(data.walletBalance || 0).toLocaleString()} SMS.`
            );
            await loadWallet();
          } else if (data.status === 'FAILED' || data.status === 'CANCELLED') {
            stopPolling();
            setCheckoutStep('FAILED');
            setCheckoutMsg(
              data?.order?.failureReason ||
                (isSw ? 'Malipo hayakukamilika. Tafadhali jaribu tena.' : 'Payment failed or was cancelled.')
            );
          }
        } catch {}
      }, 3000);
    },
    [isSw, loadWallet, stopPolling]
  );

  const handleInitiatePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPkg) return;
    setIsSubmitting(true);
    setCheckoutMsg('');
    try {
      const localPhone = formatTanzaniaLocalPhone(phone);
      const res = await authFetch('/api/sms/purchase/initiate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          packageId: selectedPkg.id,
          phone: localPhone,
          provider,
          businessName,
          customerName,
          tenantId,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Imeshindwa kuanzisha malipo.');
      }

      setActiveRef(data.reference);
      if (data.status === 'COMPLETED') {
        setCheckoutStep('COMPLETED');
        setCheckoutMsg(
          isSw
            ? `Malipo yamethibitishwa! Salio lako jipya ni SMS ${Number(data.newBalance || 0).toLocaleString()}.`
            : `Payment confirmed! New balance: ${Number(data.newBalance || 0).toLocaleString()} SMS.`
        );
        await loadWallet();
      } else {
        setCheckoutStep('PENDING');
        setCheckoutMsg(
          data.message ||
            (isSw
              ? 'Ombi limetumwa kwenye simu yako. Tafadhali weka PIN kuthibitisha malipo.'
              : 'Payment prompt sent to your phone. Enter your PIN to confirm.')
        );
        startPollingOrder(data.reference);
      }
    } catch (err: any) {
      setCheckoutStep('FAILED');
      setCheckoutMsg(err?.message || (isSw ? 'Hitilafu wakati wa kuanzisha malipo.' : 'Failed to initiate payment.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const detectedNet = detectTanzaniaNetwork(phone);

  const txLabel = (tx: SmsTransaction) => {
    switch (tx.type) {
      case 'PACKAGE_PURCHASE':
        return isSw ? 'Umenunua Kifurushi' : 'Package Purchase';
      case 'MANUAL_ALLOCATION':
        return isSw ? 'Umeongezewa na Vendor' : 'Granted by Vendor';
      case 'MANUAL_DEDUCTION':
        return isSw ? 'Imepunguzwa' : 'Deduction';
      case 'SMS_SENT':
        return isSw ? 'SMS Imetumwa' : 'SMS Sent';
      case 'SMS_REFUND':
        return isSw ? 'SMS Imerudishwa' : 'SMS Refund';
      default:
        return tx.type;
    }
  };

  return (
    <div className="space-y-6 mb-8 pb-8 border-b border-gray-100 dark:border-slate-700">
      {/* Balance Hero Card */}
      <div className="rounded-3xl bg-gradient-to-br from-[#007AFF] to-blue-700 text-white p-6 shadow-lg shadow-blue-500/20 flex flex-col md:flex-row md:items-center md:justify-between gap-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-blue-100 text-xs font-bold uppercase tracking-wider">
            <MessageSquare className="w-4 h-4" />
            <span>{isSw ? 'Salio Lako la SMS' : 'Your SMS Balance'}</span>
          </div>
          <div className="flex items-baseline gap-2.5">
            <span className="text-4xl font-black tabular-nums">
              {isLoading && !wallet ? '—' : (wallet?.balance ?? 0).toLocaleString()}
            </span>
            <span className="text-sm font-bold text-blue-100">SMS Credits</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
            <span className="px-2.5 py-1 rounded-full bg-white/15 font-semibold">
              Sender ID: {wallet?.senderId || 'NEXUS'}
            </span>
            <span
              className={`px-2.5 py-1 rounded-full font-semibold flex items-center gap-1 ${
                wallet?.platformSmsReady ? 'bg-emerald-400/25 text-white' : 'bg-amber-400/30 text-white'
              }`}
            >
              {wallet?.platformSmsReady ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <Clock className="w-3.5 h-3.5" />
              )}
              {wallet?.platformSmsReady
                ? isSw ? 'Huduma Iko Tayari' : 'Service Ready'
                : isSw ? 'Inasubiri Mipangilio ya Vendor' : 'Awaiting Vendor Setup'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="px-4 py-2.5 rounded-2xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <History className="w-4 h-4" />
            <span>{isSw ? 'Historia' : 'History'}</span>
          </button>
          <button
            type="button"
            onClick={loadWallet}
            disabled={isLoading}
            className="px-4 py-2.5 rounded-2xl bg-white text-[#007AFF] hover:bg-blue-50 text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            <span>{isSw ? 'Sasisha Salio' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Available SMS Packages */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-black text-gray-900 dark:text-white flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-[#007AFF]" />
              <span>{isSw ? 'Nunua Kifurushi cha SMS' : 'Buy SMS Package'}</span>
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {isSw
                ? 'Lipia kwa M-Pesa / Tigo Pesa / Airtel Money / HaloPesa / AzamPesa — SMS zinaingia moja kwa moja kwenye akaunti yako.'
                : 'Pay via mobile money — SMS credits are added to your account immediately after confirmation.'}
            </p>
          </div>
        </div>

        {!wallet || wallet.packages.length === 0 ? (
          <div className="p-6 rounded-2xl bg-gray-50 dark:bg-slate-900 border border-dashed border-gray-200 dark:border-slate-700 text-center text-xs text-gray-500 dark:text-gray-400">
            {isSw
              ? 'Hakuna vifurushi vya SMS vinavyopatikana kwa sasa. Wasiliana na Vendor.'
              : 'No SMS packages are currently available. Please contact your vendor.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {wallet.packages.map((pkg) => {
              const rate = pkg.credits > 0 ? Math.round(pkg.priceTZS / pkg.credits) : 0;
              const outOfStock = (wallet.masterPoolAvailable ?? 0) < pkg.credits;
              return (
                <div
                  key={pkg.id}
                  className={`rounded-2xl p-5 border flex flex-col justify-between gap-4 bg-white dark:bg-slate-900 transition-all ${
                    pkg.popular
                      ? 'border-[#007AFF] ring-1 ring-[#007AFF]/20 shadow-md shadow-blue-500/10'
                      : 'border-gray-200 dark:border-slate-700 hover:border-[#007AFF]/50'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="font-black text-sm text-gray-900 dark:text-white">{pkg.name}</h4>
                      {pkg.popular && (
                        <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-100 text-[#007AFF] dark:bg-blue-950 dark:text-blue-300 flex items-center gap-0.5">
                          <Sparkles className="w-2.5 h-2.5" />
                          {isSw ? 'MAARUFU' : 'TOP'}
                        </span>
                      )}
                    </div>
                    <div className="pt-1">
                      <p className="text-2xl font-black text-[#007AFF] tabular-nums">
                        {pkg.credits.toLocaleString()} <span className="text-xs font-bold text-gray-500">SMS</span>
                      </p>
                      <p className="text-base font-black text-gray-900 dark:text-white tabular-nums">
                        TZS {pkg.priceTZS.toLocaleString()}
                      </p>
                      <p className="text-[11px] text-gray-400">~TZS {rate.toLocaleString()} / SMS</p>
                    </div>
                    {pkg.description && (
                      <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
                        {pkg.description}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={outOfStock || !wallet.dalipayConfigured}
                    onClick={() => openBuyModal(pkg)}
                    className={`w-full py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                      pkg.popular
                        ? 'bg-[#007AFF] hover:bg-blue-600 text-white'
                        : 'bg-gray-900 hover:bg-gray-800 dark:bg-white dark:hover:bg-gray-100 text-white dark:text-slate-900'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>
                      {outOfStock
                        ? isSw ? 'Salio Mkuu Halitoshi' : 'Temporarily Unavailable'
                        : !wallet.dalipayConfigured
                          ? isSw ? 'Malipo Hayajaunganishwa' : 'Payments Unavailable'
                          : isSw ? 'Nunua Sasa' : 'Buy Now'}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Collapsible Recent History */}
      {showHistory && wallet && (
        <div className="rounded-2xl border border-gray-200 dark:border-slate-700 overflow-hidden bg-gray-50/50 dark:bg-slate-900/50">
          <div className="px-4 py-3 border-b border-gray-200 dark:border-slate-700 flex items-center justify-between">
            <h4 className="text-xs font-black uppercase tracking-wider text-gray-700 dark:text-gray-300">
              {isSw ? 'Historia ya Salio la SMS' : 'SMS Credit History'}
            </h4>
            <button
              type="button"
              onClick={() => setShowHistory(false)}
              className="text-xs text-gray-500 hover:text-gray-800 dark:hover:text-white cursor-pointer"
            >
              {isSw ? 'Funga' : 'Close'}
            </button>
          </div>
          {wallet.transactions.length === 0 ? (
            <p className="p-6 text-center text-xs text-gray-400">
              {isSw ? 'Bado huna miamala ya SMS.' : 'No SMS transactions yet.'}
            </p>
          ) : (
            <div className="max-h-64 overflow-y-auto divide-y divide-gray-100 dark:divide-slate-800">
              {wallet.transactions.map((tx) => {
                const pos = tx.creditsDelta >= 0;
                return (
                  <div key={tx.id} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-gray-900 dark:text-white truncate">{txLabel(tx)}</p>
                      <p className="text-gray-500 dark:text-gray-400 truncate">
                        {new Date(tx.createdAt).toLocaleString(isSw ? 'sw-TZ' : 'en-US')}
                        {tx.packageName ? ` • ${tx.packageName}` : ''}
                        {tx.note ? ` • ${tx.note}` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p
                        className={`font-black tabular-nums flex items-center justify-end gap-0.5 ${
                          pos ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {pos ? <ArrowDownLeft className="w-3.5 h-3.5" /> : <ArrowUpRight className="w-3.5 h-3.5" />}
                        {pos ? '+' : ''}
                        {tx.creditsDelta.toLocaleString()} SMS
                      </p>
                      {typeof tx.balanceAfter === 'number' && (
                        <p className="text-[10px] text-gray-400">
                          {isSw ? 'Salio:' : 'Bal:'} {tx.balanceAfter.toLocaleString()}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* DaliPay SMS Package Checkout Modal */}
      {selectedPkg && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-200 dark:border-slate-800 shadow-2xl w-full max-w-md p-6 space-y-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-lg font-black text-gray-900 dark:text-white">
                  {isSw ? 'Lipia Kifurushi cha SMS' : 'Pay for SMS Package'}
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  {selectedPkg.name} • {selectedPkg.credits.toLocaleString()} SMS
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                className="p-1.5 rounded-xl hover:bg-gray-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5 text-gray-500" />
              </button>
            </div>

            <div className="rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-900 p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-bold text-blue-700 dark:text-blue-300">
                  {isSw ? 'Jumla ya Kulipa' : 'Total to Pay'}
                </p>
                <p className="text-2xl font-black text-gray-900 dark:text-white tabular-nums">
                  TZS {selectedPkg.priceTZS.toLocaleString()}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs font-bold text-blue-700 dark:text-blue-300">
                  {isSw ? 'Utapokea' : 'You Receive'}
                </p>
                <p className="text-xl font-black text-[#007AFF] tabular-nums">
                  +{selectedPkg.credits.toLocaleString()} SMS
                </p>
              </div>
            </div>

            {checkoutStep === 'FORM' && (
              <form onSubmit={handleInitiatePurchase} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                    {isSw ? 'Namba ya Simu ya Malipo' : 'Mobile Money Phone Number'}
                  </label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPhone(val);
                      const info = detectTanzaniaNetwork(val);
                      if (info.type !== 'UNKNOWN') setProvider(info.provider);
                    }}
                    placeholder="0754123456"
                    className="w-full px-4 py-3 rounded-xl bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-sm font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                  />
                  {detectedNet.type !== 'UNKNOWN' && (
                    <p className="text-[11px] font-semibold mt-1" style={{ color: detectedNet.color }}>
                      {detectedNet.brandIcon} {detectedNet.name}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                    {isSw ? 'Chagua Mtandao' : 'Select Network'}
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {DALIPAY_PROVIDERS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setProvider(p.id)}
                        className={`py-2 px-2 rounded-xl border text-[11px] font-bold transition-all cursor-pointer ${
                          provider === p.id
                            ? 'border-[#007AFF] bg-blue-50 text-[#007AFF] dark:bg-blue-950/60 dark:text-blue-300'
                            : 'border-gray-200 dark:border-slate-700 text-gray-600 dark:text-gray-300'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2 text-[11px] text-gray-500 dark:text-gray-400">
                  <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>
                    {isSw
                      ? 'Malipo yanathibitishwa kiotomatiki kupitia DaliPay.'
                      : 'Payments are verified automatically via DaliPay.'}
                  </span>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-3 rounded-2xl bg-[#007AFF] hover:bg-blue-600 text-white font-black text-sm flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Smartphone className="w-4 h-4" />}
                  <span>
                    {isSubmitting
                      ? isSw ? 'Inatuma ombi...' : 'Sending prompt...'
                      : isSw ? 'Lipa Sasa (Tuma Ombi la PIN)' : 'Pay Now (Send PIN Prompt)'}
                  </span>
                </button>
              </form>
            )}

            {checkoutStep === 'PENDING' && (
              <div className="text-center py-4 space-y-3">
                <Loader2 className="w-10 h-10 text-[#007AFF] animate-spin mx-auto" />
                <h4 className="font-black text-gray-900 dark:text-white">
                  {isSw ? 'Inasubiri Uthibitisho wa Simu...' : 'Waiting for Confirmation...'}
                </h4>
                <p className="text-xs text-gray-500 dark:text-gray-400">{checkoutMsg}</p>
                {activeRef && (
                  <p className="text-[11px] font-mono text-gray-400">Ref: {activeRef}</p>
                )}
              </div>
            )}

            {checkoutStep === 'COMPLETED' && (
              <div className="text-center py-4 space-y-3">
                <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
                <h4 className="font-black text-lg text-gray-900 dark:text-white">
                  {isSw ? 'Hongera! SMS Zimeongezwa!' : 'Success! SMS Credits Added!'}
                </h4>
                <p className="text-xs text-gray-600 dark:text-gray-300">{checkoutMsg}</p>
                <button
                  type="button"
                  onClick={closeModal}
                  className="w-full py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm cursor-pointer"
                >
                  {isSw ? 'Funga & Endelea' : 'Done'}
                </button>
              </div>
            )}

            {checkoutStep === 'FAILED' && (
              <div className="text-center py-4 space-y-3">
                <AlertCircle className="w-12 h-12 text-rose-500 mx-auto" />
                <h4 className="font-black text-gray-900 dark:text-white">
                  {isSw ? 'Malipo Hayakukamilika' : 'Payment Failed'}
                </h4>
                <p className="text-xs text-rose-600 dark:text-rose-400">{checkoutMsg}</p>
                <button
                  type="button"
                  onClick={() => setCheckoutStep('FORM')}
                  className="w-full py-2.5 rounded-2xl bg-gray-900 dark:bg-white text-white dark:text-slate-900 font-bold text-sm cursor-pointer"
                >
                  {isSw ? 'Jaribu Tena' : 'Try Again'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
