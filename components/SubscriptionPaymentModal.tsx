import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../context/StoreContext';
import { 
  Crown, Smartphone, ShieldCheck, CheckCircle2, Clock, 
  X, AlertCircle, Loader2, Sparkles, KeyRound, ArrowRight,
  ExternalLink, CreditCard, RefreshCw
} from 'lucide-react';
import { SubscriptionPlan, DaliPayProvider, UserRole } from '../types';
import { 
  getSubscriptionPlans,
  DALIPAY_PROVIDERS,
  detectTanzaniaNetwork, 
  formatTanzaniaLocalPhone,
  formatTZSCurrency, 
  initiateDaliPayPayment, 
  checkDaliPayStatus,
  activateSubscriptionManually
} from '../services/dalipayService';

interface SubscriptionPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultPlan?: SubscriptionPlan;
}

export const SubscriptionPaymentModal: React.FC<SubscriptionPaymentModalProps> = ({
  isOpen,
  onClose,
  defaultPlan = 'MONTHLY'
}) => {
  const { user, settings, daysRemaining, renewSubscriptionWithDaliPay } = useStore();
  const [activeTab, setActiveTab] = useState<'MOBILE_MONEY' | 'MANUAL'>('MOBILE_MONEY');

  const isVendor = user?.role === UserRole.VENDOR || user?.username === 'vendor';
  const tenantBusinessName = (!isVendor && user?.businessName) ? user.businessName : (settings.storeName || 'Nexus POS Store');
  const activeSub = (!isVendor && user?.userSubscription) ? user.userSubscription : settings.subscription;

  const availablePlans = getSubscriptionPlans(settings.subscriptionPricing);

  const [selectedPlanId, setSelectedPlanId] = useState<SubscriptionPlan>(
    defaultPlan === 'TRIAL' ? 'MONTHLY' : defaultPlan
  );

  useEffect(() => {
    if (isOpen && defaultPlan && defaultPlan !== 'TRIAL') {
      setSelectedPlanId(defaultPlan);
    }
  }, [isOpen, defaultPlan]);

  const selectedPlan = availablePlans.find(p => p.id === selectedPlanId) || availablePlans[1];

  // Payment states
  const [phone, setPhone] = useState(() => formatTanzaniaLocalPhone(settings.storePhone || ''));
  const [selectedProvider, setSelectedProvider] = useState<DaliPayProvider>(() => detectTanzaniaNetwork(settings.storePhone || '').provider);
  const [providerManuallyPicked, setProviderManuallyPicked] = useState(false);
  const [isInitiating, setIsInitiating] = useState(false);
  const [isPolling, setIsPolling] = useState(false);
  const [isCheckingNow, setIsCheckingNow] = useState(false);
  const [activeReference, setActiveReference] = useState<string | null>(null);
  const [activeUuid, setActiveUuid] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [isSuccess, setIsSuccess] = useState(false);

  // Manual key state
  const [manualKey, setManualKey] = useState('');
  const [manualLoading, setManualLoading] = useState(false);

  const network = detectTanzaniaNetwork(phone);

  const handlePhoneChange = (val: string) => {
    setPhone(val);
    const detected = detectTanzaniaNetwork(val);
    if (!providerManuallyPicked && detected.type !== 'UNKNOWN') {
      setSelectedProvider(detected.provider);
    }
  };

  const pollStatusOnce = async (ref: string) => {
    const tx = await checkDaliPayStatus(ref);
    if (tx.status === 'COMPLETED') {
      setIsPolling(false);
      setIsSuccess(true);
      await renewSubscriptionWithDaliPay(tx.reference, tx.plan, tx.amount);
      setTimeout(() => {
        onClose();
      }, 1800);
    } else if (tx.status === 'FAILED' || tx.status === 'CANCELLED') {
      setIsPolling(false);
      setErrorMessage(
        tx.failureReason
          ? `Malipo yameshindikana: ${tx.failureReason}`
          : 'Malipo hayakukamilika au yameghairiwa. Tafadhali jaribu tena.'
      );
    }
  };

  // Real-time polling effect against DaliPay Check Status API while transaction is PENDING
  useEffect(() => {
    let interval: any = null;
    if (activeReference && isPolling && !isSuccess) {
      interval = setInterval(async () => {
        try {
          await pollStatusOnce(activeReference);
        } catch (e: any) {
          console.warn('Status poll error:', e.message);
        }
      }, 3500);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [activeReference, isPolling, isSuccess, renewSubscriptionWithDaliPay, onClose]);

  if (!isOpen) return null;

  const handleInitiatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setStatusMessage(null);

    const formatted0 = formatTanzaniaLocalPhone(phone);
    if (!/^0[67]\d{8}$/.test(formatted0)) {
      setErrorMessage('Weka namba ya simu sahihi ya Tanzania yenye tarakimu 10 ikianza na 0 (mfano: 0754123456).');
      return;
    }

    setIsInitiating(true);

    const activeTenantId = user?.tenantId || settings.tenantId || 'default';

    try {
      const res = await initiateDaliPayPayment({
        phone: formatted0,
        plan: selectedPlan.id,
        provider: selectedProvider,
        amount: selectedPlan.priceTZS,
        businessName: tenantBusinessName,
        businessType: settings.businessType,
        tenantId: activeTenantId,
        userId: user?.id,
        username: user?.username,
        customerName: user?.name || tenantBusinessName,
        customerEmail: settings.storeEmail || ''
      });

      setIsInitiating(false);
      setActiveReference(res.externalId || res.reference);
      setActiveUuid(res.uuid || null);
      setStatusMessage(res.ussdPrompt || res.message);

      if (res.status === 'COMPLETED') {
        setIsSuccess(true);
        await renewSubscriptionWithDaliPay(res.reference, selectedPlan.id, res.amount || selectedPlan.priceTZS);
        setTimeout(() => onClose(), 1800);
      } else {
        setIsPolling(true);
      }
    } catch (err: any) {
      setIsInitiating(false);
      setErrorMessage(err.message || 'Hitilafu wakati wa kuanzisha malipo. Tafadhali jaribu tena.');
    }
  };

  const handleCheckStatusNow = async () => {
    if (!activeReference || isCheckingNow) return;
    setIsCheckingNow(true);
    setErrorMessage('');
    try {
      await pollStatusOnce(activeReference);
    } catch (e: any) {
      setErrorMessage(e.message || 'Imeshindwa kukagua hali ya malipo kwa sasa.');
    } finally {
      setIsCheckingNow(false);
    }
  };

  const handleManualActivation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualKey.trim()) return;
    setManualLoading(true);
    setErrorMessage('');

    const activeTenantId = user?.tenantId || settings.tenantId || 'default';
    try {
      const res = await activateSubscriptionManually(manualKey, {
        businessType: settings.businessType,
        tenantId: activeTenantId,
        userId: user?.id,
        username: user?.username,
        businessName: tenantBusinessName,
      });
      setManualLoading(false);
      if (res.success) {
        setIsSuccess(true);
        setTimeout(() => {
          onClose();
          window.dispatchEvent(new CustomEvent('nexus:database-restored', {
            detail: { businessType: settings.businessType, tenantId: activeTenantId }
          }));
        }, 1200);
      }
    } catch (err: any) {
      setManualLoading(false);
      setErrorMessage(err.message || 'Nambari ya leseni si sahihi.');
    }
  };

  const modalContent = (
    <div 
      className="fixed inset-0 z-[999999] bg-black/80 backdrop-blur-md flex items-center justify-center p-3 md:p-6 overflow-y-auto font-sans"
      style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 999999 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div 
        className="bg-[#0F172A] text-white w-full max-w-2xl rounded-[2.5rem] shadow-2xl border border-white/10 overflow-hidden relative my-auto animate-in fade-in zoom-in-95 duration-200"
        style={{ zIndex: 1000000 }}
        onClick={(e) => e.stopPropagation()}
      >
        
        {/* Top Gradient Banner */}
        <div className="h-3 bg-gradient-to-r from-blue-600 via-indigo-500 to-emerald-400"></div>

        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-6 right-6 w-9 h-9 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-gray-400 hover:text-white transition-all z-20"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="p-6 md:p-8">
          
          {/* Header */}
          <div className="text-center mb-6">
            <div className="w-14 h-14 bg-gradient-to-tr from-amber-500 to-orange-500 rounded-2xl flex items-center justify-center mx-auto mb-3 shadow-lg shadow-amber-500/20">
              <Crown className="w-8 h-8 text-white" />
            </div>
            <h2 className="text-2xl md:text-3xl font-extrabold text-white">
              Lipia Kifurushi cha Mfumo
            </h2>
            <p className="text-sm text-gray-400 mt-1">
              Malipo salama na ya papo hapo kupitia <span className="text-white font-semibold">M-Pesa, Tigo Pesa, Airtel Money, HaloPesa na AzamPesa</span>
            </p>

            {/* Current Status Pill */}
            <div className="inline-flex items-center gap-2 mt-3 px-3.5 py-1.5 rounded-full bg-white/5 border border-white/10 text-xs text-gray-300">
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              <span>
                Hali ya Sasa: <strong className="text-white">{activeSub?.status || (daysRemaining > 0 ? 'TRIAL' : 'EXPIRED')}</strong> (Siku <strong>{daysRemaining}</strong> zimebaki)
              </span>
            </div>
          </div>

          {/* SUCCESS SCREEN */}
          {isSuccess ? (
            <div className="p-8 text-center space-y-4 animate-in fade-in zoom-in-95">
              <div className="w-20 h-20 bg-emerald-500/20 border-2 border-emerald-500 rounded-full flex items-center justify-center mx-auto text-emerald-400">
                <CheckCircle2 className="w-12 h-12" />
              </div>
              <h3 className="text-2xl font-black text-white">
                Malipo Yamethibitishwa Kikamilifu!
              </h3>
              <p className="text-sm text-emerald-300/90 max-w-md mx-auto">
                Kifurushi chako cha <strong>{selectedPlan.nameSw}</strong> kimeamilishwa kikamilifu. Mfumo unafunguka sasa...
              </p>
              <div className="pt-4">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                  }}
                  className="bg-emerald-500 hover:bg-emerald-400 text-black font-extrabold px-8 py-3.5 rounded-xl shadow-lg transition-all"
                >
                  Endelea na Mfumo (Fungua Sasa)
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* TABS */}
              <div className="flex bg-[#1E293B] p-1 rounded-2xl mb-6">
                <button
                  type="button"
                  onClick={() => setActiveTab('MOBILE_MONEY')}
                  className={`flex-1 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 ${
                    activeTab === 'MOBILE_MONEY'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-gray-400 hover:text-white'
                  }`}
                >
                  <Smartphone className="w-4 h-4" />
                  <span>Simu (M-Pesa / Tigo / Airtel / Azam)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('MANUAL')}
                  className={`flex-1 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 ${
                    activeTab === 'MANUAL'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-gray-400 hover:text-white'
                  }`}
                >
                  <KeyRound className="w-4 h-4" />
                  <span>Nambari ya Leseni (Offline Key)</span>
                </button>
              </div>

              {errorMessage && (
                <div className="mb-5 p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2.5">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {/* TAB 1: MOBILE MONEY */}
              {activeTab === 'MOBILE_MONEY' && (
                <div className="space-y-6">
                  
                  {/* Step 1: Choose Plan */}
                  <div>
                    <label className="block text-xs font-bold uppercase text-gray-400 tracking-wider mb-2.5">
                      1. Chagua Muda wa Kifurushi
                    </label>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                      {availablePlans.filter(p => p.id !== 'TRIAL').map((plan) => {
                        const isSelected = selectedPlanId === plan.id;
                        return (
                          <button
                            type="button"
                            key={plan.id}
                            disabled={isPolling}
                            onClick={() => setSelectedPlanId(plan.id)}
                            className={`p-3 rounded-2xl border text-left transition-all relative ${
                              isSelected
                                ? 'bg-blue-600/20 border-blue-500 ring-2 ring-blue-500/40 text-white'
                                : 'bg-[#1E293B]/70 border-gray-700 hover:bg-[#1E293B] text-gray-300'
                            }`}
                          >
                            {plan.popular && (
                              <span className="absolute -top-2 right-2 px-1.5 py-0.2 bg-blue-500 text-white text-[9px] font-bold rounded-full">
                                Bora
                              </span>
                            )}
                            <p className="font-bold text-xs">{plan.nameSw}</p>
                            <p className="font-black text-sm text-white mt-1">
                              {formatTZSCurrency(plan.priceTZS)}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                    {selectedPlan && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] text-gray-300 bg-white/5 px-3 py-2 rounded-xl border border-white/10">
                        <span>Watumiaji: <strong className="text-white">{selectedPlan.maxUsers <= 0 ? 'Bila Kikomo' : selectedPlan.maxUsers}</strong></span>
                        <span className="text-gray-600">•</span>
                        <span>Matawi: <strong className="text-white">{selectedPlan.maxBranches <= 0 ? 'Bila Kikomo' : selectedPlan.maxBranches}</strong></span>
                        <span className="text-gray-600">•</span>
                        <span>Bidhaa: <strong className="text-white">{selectedPlan.maxItems <= 0 ? 'Bila Kikomo' : selectedPlan.maxItems.toLocaleString()}</strong></span>
                      </div>
                    )}
                  </div>

                  {/* Step 2: Provider & Phone Input */}
                  {!isPolling ? (
                    <form onSubmit={handleInitiatePayment} className="space-y-4">
                      <div>
                        <label className="block text-xs font-bold uppercase text-gray-400 tracking-wider mb-2">
                          2. Chagua Mtandao wa Malipo
                        </label>
                        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                          {DALIPAY_PROVIDERS.map((prov) => {
                            const active = selectedProvider === prov.id;
                            return (
                              <button
                                key={prov.id}
                                type="button"
                                onClick={() => {
                                  setSelectedProvider(prov.id);
                                  setProviderManuallyPicked(true);
                                }}
                                className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition-all ${
                                  active
                                    ? 'bg-blue-600/25 border-blue-400 text-white shadow-sm'
                                    : 'bg-[#1E293B]/70 border-gray-700 text-gray-300 hover:bg-[#1E293B]'
                                }`}
                              >
                                {prov.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <label className="text-xs font-bold uppercase text-gray-400 tracking-wider">
                            3. Namba ya Simu ya Kulipa (Anza na 0)
                          </label>
                          {network.type !== 'UNKNOWN' && (
                            <span className="text-xs font-bold flex items-center gap-1.5" style={{ color: network.color }}>
                              <span>{network.name}</span>
                            </span>
                          )}
                        </div>

                        <div className="relative">
                          <Smartphone className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" />
                          <input
                            type="tel"
                            required
                            value={phone}
                            onChange={(e) => handlePhoneChange(e.target.value)}
                            placeholder="0754123456"
                            className="w-full bg-[#1E293B] border border-gray-700 rounded-2xl pl-12 pr-4 py-3.5 text-white placeholder-gray-500 font-mono text-base focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-all font-semibold"
                          />
                        </div>
                        <p className="text-[11px] text-gray-400 mt-1.5">
                          Weka namba ya Tanzania yenye tarakimu 10 ikianza na 0 (mfano: 0754123456). USSD Push itatumwa moja kwa moja kwenye simu yako.
                        </p>
                      </div>

                      {/* Pay Button */}
                      <button
                        type="submit"
                        disabled={isInitiating}
                        className="w-full bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-extrabold py-4 rounded-2xl shadow-xl shadow-blue-500/25 flex items-center justify-center gap-2.5 transition-all active:scale-[0.98] disabled:opacity-50 text-base"
                      >
                        {isInitiating ? (
                          <>
                            <Loader2 className="w-5 h-5 animate-spin" />
                            <span>Inatuma Ombi la Malipo kwenda DaliPay...</span>
                          </>
                        ) : (
                          <>
                            <ShieldCheck className="w-5 h-5" />
                            <span>Lipa {formatTZSCurrency(selectedPlan.priceTZS)} ({selectedProvider})</span>
                          </>
                        )}
                      </button>
                    </form>
                  ) : (
                    /* PENDING USSD PUSH STATUS */
                    <div className="p-6 rounded-3xl bg-blue-950/40 border border-blue-500/30 text-center space-y-4 animate-in fade-in">
                      <div className="relative w-16 h-16 mx-auto">
                        <div className="absolute inset-0 rounded-full bg-blue-500/20 animate-ping"></div>
                        <div className="relative w-16 h-16 rounded-full bg-blue-500/30 flex items-center justify-center text-blue-400">
                          <Smartphone className="w-8 h-8 animate-bounce" />
                        </div>
                      </div>

                      <div>
                        <h4 className="text-lg font-bold text-white">
                          Ombi Limetumwa kwenye Simu Yako!
                        </h4>
                        <p className="text-xs text-blue-200/80 mt-1 max-w-sm mx-auto">
                          {statusMessage || 'Tafadhali kagua simu yako na uweke PIN ili kukamilisha malipo. Mfumo unathibitisha kiotomatiki.'}
                        </p>
                      </div>

                      <div className="p-3 bg-white/5 rounded-2xl text-xs font-mono text-gray-300 inline-flex flex-col gap-1">
                        <span>Reference: <strong>{activeReference}</strong></span>
                        {activeUuid && <span className="text-[10px] text-gray-400">UUID: {activeUuid}</span>}
                      </div>

                      <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                        <button
                          type="button"
                          onClick={handleCheckStatusNow}
                          disabled={isCheckingNow}
                          className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold px-5 py-2.5 rounded-xl shadow-md transition-all flex items-center gap-2 disabled:opacity-50"
                        >
                          <RefreshCw className={`w-4 h-4 ${isCheckingNow ? 'animate-spin' : ''}`} />
                          <span>{isCheckingNow ? 'Inakagua...' : 'Kagua Hali ya Malipo Sasa'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setIsPolling(false);
                            setActiveReference(null);
                            setActiveUuid(null);
                          }}
                          className="text-gray-400 hover:text-white text-xs font-medium px-4 py-2"
                        >
                          Ghairi / Badili Namba
                        </button>
                      </div>
                    </div>
                  )}

                </div>
              )}

              {/* TAB 2: MANUAL ACTIVATION KEY */}
              {activeTab === 'MANUAL' && (
                <form onSubmit={handleManualActivation} className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold uppercase text-gray-400 tracking-wider mb-2">
                      Ingiza Nambari ya Leseni (License Key / Voucher)
                    </label>
                    <input
                      type="text"
                      required
                      value={manualKey}
                      onChange={(e) => setManualKey(e.target.value.toUpperCase())}
                      placeholder="NEXUS-PRO-XXXX-XXXX"
                      className="w-full bg-[#1E293B] border border-gray-700 rounded-2xl px-4 py-3.5 text-white placeholder-gray-500 font-mono text-center tracking-widest text-base focus:outline-none focus:border-blue-500 uppercase font-bold"
                    />
                    <p className="text-[11px] text-gray-400 mt-1.5 text-center">
                      Kama ulilipa kupitia benki au wakala, ingiza namba ya vocha uliyopewa hapa.
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={manualLoading}
                    className="w-full bg-blue-600 hover:bg-blue-500 text-white font-bold py-3.5 rounded-2xl shadow-lg transition-all flex items-center justify-center gap-2"
                  >
                    {manualLoading ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <>
                        <ShieldCheck className="w-5 h-5" />
                        <span>Thibitisha Leseni Sasa</span>
                      </>
                    )}
                  </button>
                </form>
              )}
            </>
          )}

        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
