
import React, { useState, useRef, useEffect } from 'react';
import { useStore } from '../context/StoreContext';
import { authFetch } from '../services/authSession';
import { processImageFileUpload } from '../utils/lazyWithRetry';
import { Upload, Image as ImageIcon, Save, Check, Palette, Layout, MessageSquare, Database, Download, AlertTriangle, Trash2, Clock, Globe, Gift, Crown, ShieldCheck, History, Languages, Mail, Info, Server, ExternalLink, Grid, LayoutGrid, Moon, RotateCw, FileArchive, Store, Utensils, Pill, FileText, Car, Sparkles, Monitor, Laptop, Sliders, X, Smartphone, Zap, CheckCircle2, RefreshCw, KeyRound, Shield, Building2, MapPin, Plus, CreditCard, Lock, Eye, EyeOff } from 'lucide-react';
import { ReportInterval, UserRole } from '../types';
import { MySQLDatabaseManager } from '../components/MySQLDatabaseManager';
import { SSLManager } from '../components/SSLManager';
import { VPSDeploymentGuide } from '../components/VPSDeploymentGuide';

const SettingsPage: React.FC = () => {
  const { 
    user, settings, updateSettings, exportSystemData, importSystemData, clearSystemData, 
    activatePro, daysRemaining, t, showConfirm, showAlert, openSubscriptionModal,
    branches, accessibleBranches, isBranchRestricted, activeBranchId, setActiveBranch, openBranchModal
  } = useStore();
  
  const isVendor = user?.role === UserRole.VENDOR || user?.username === 'vendor';
  const activeSubscription = (!isVendor && user?.userSubscription) ? user.userSubscription : settings.subscription;
  
  // Initialize form data with fallback for smsConfig if it's missing from older saved state
  const [formData, setFormData] = useState(() => ({
      ...settings,
      smsConfig: settings.smsConfig || { provider: 'Twilio', apiKey: '', senderId: '', enabled: false, method: 'API' },
      emailConfig: settings.emailConfig || { enabled: false, provider: 'SMTP', host: '', port: '', user: '', password: '', fromEmail: '', fromName: '', serviceId: '', templateId: '', publicKey: '' },
      automatedReport: settings.automatedReport || { enabled: false, interval: '24h' as ReportInterval, recipient: '', reportType: 'ALL' as any, lastSent: new Date().toISOString() },
      automatedBackup: settings.automatedBackup || { enabled: false, interval: '24h' as ReportInterval, recipient: '', lastSent: new Date().toISOString() },
      holidayTheme: settings.holidayTheme || false,
      gridMenuMode: settings.gridMenuMode || false,
      enableMainMenu: settings.enableMainMenu !== undefined ? settings.enableMainMenu : true, // Default true
      autoBackupInterval: settings.autoBackupInterval || 0,
      language: settings.language || 'en',
      darkMode: settings.darkMode || false,
      tinNumber: settings.tinNumber || '',
      businessType: settings.businessType || 'RETAIL',
      prescriptionMode: settings.prescriptionMode || 'WARNING',
      invoiceFormat: settings.invoiceFormat || 'THERMAL',
      mobilePaymentChannels: settings.mobilePaymentChannels || ['Mpesa', 'Tigopesa', 'Halopesa', 'AirtelMoney'],
      cardPaymentProviders: settings.cardPaymentProviders || ['NMB', 'CRDB', 'NBC'],
      enableLoanPenalty: settings.enableLoanPenalty !== undefined ? settings.enableLoanPenalty : false,
      loanPenaltyRate: settings.loanPenaltyRate !== undefined ? settings.loanPenaltyRate : 5,
      carWashDefaultCommissionRate: settings.carWashDefaultCommissionRate !== undefined ? settings.carWashDefaultCommissionRate : 20,
      carWashBaysCount: settings.carWashBaysCount !== undefined ? settings.carWashBaysCount : 4,
      carWashBays: settings.carWashBays || ['Bay 1', 'Bay 2', 'Bay 3', 'Bay 4'],
      carWashRequirePlateNumber: settings.carWashRequirePlateNumber !== undefined ? settings.carWashRequirePlateNumber : true,
      carWashVehicleTypes: settings.carWashVehicleTypes || ['SALOON', 'SUV', 'BODABODA', 'BAJAJ', 'MINIBUS', 'TRUCK'],
      screenPreset: settings.screenPreset || 'auto',
      screenScale: settings.screenScale || 'auto',
      displayDensity: settings.displayDensity || 'standard',
      daliPayConfig: settings.daliPayConfig || {
        enabled: true,
        environment: 'sandbox',
        publicKey: '',
        secretKey: '',
        apiKey: '',
        keyId: '',
        merchantId: '',
        webhookSecret: '',
        currency: 'TZS',
        apiUrl: 'https://app.dalipay.co.tz'
      },
      subscription: settings.subscription || {
        plan: 'MONTHLY',
        status: 'TRIAL',
        startDate: new Date().toISOString(),
        expiryDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        trialDurationDays: 30,
        monthlyFeeTZS: 30000,
        annualFeeTZS: 280000,
        autoRenew: true
      }
  }));

  const [activeZoom, setActiveZoom] = useState<number>(1);
  const [screenDims, setScreenDims] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [showDaliSecret, setShowDaliSecret] = useState(false);

  useEffect(() => {
    const handleZoomUpdate = (e: any) => {
      if (e?.detail?.zoom) setActiveZoom(e.detail.zoom);
      if (e?.detail?.width && e?.detail?.height) setScreenDims({ width: e.detail.width, height: e.detail.height });
    };
    window.addEventListener('app-zoom-changed', handleZoomUpdate);
    if (typeof window !== 'undefined') {
      const z = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-zoom')) || 1;
      setActiveZoom(z);
      setScreenDims({ width: window.innerWidth, height: window.innerHeight });
    }
    return () => window.removeEventListener('app-zoom-changed', handleZoomUpdate);
  }, []);

  // Keep formData synchronized when settings change remotely from another device on the LAN
  useEffect(() => {
    setFormData(prev => ({
      ...prev,
      ...settings,
      smsConfig: settings.smsConfig || prev.smsConfig,
      emailConfig: settings.emailConfig || prev.emailConfig,
      automatedReport: settings.automatedReport || prev.automatedReport,
      automatedBackup: settings.automatedBackup || prev.automatedBackup,
      license: settings.license || prev.license,
      subscription: settings.subscription || prev.subscription,
      daliPayConfig: settings.daliPayConfig || prev.daliPayConfig,
      carWashBays: settings.carWashBays || prev.carWashBays,
      carWashVehicleTypes: settings.carWashVehicleTypes || prev.carWashVehicleTypes
    }));
  }, [settings]);
  
  const [isSaved, setIsSaved] = useState(false);
  const [licenseInput, setLicenseInput] = useState('');
  const [activationError, setActivationError] = useState('');
  const [activationSuccess, setActivationSuccess] = useState(false);
  
  const [newMobileChannel, setNewMobileChannel] = useState('');
  const [newCardProvider, setNewCardProvider] = useState('');
  const [newSettingVehicleType, setNewSettingVehicleType] = useState('');

  const handleAddSettingVehicleType = () => {
    const trimmed = newSettingVehicleType.trim();
    if (!trimmed) return;
    const current = formData.carWashVehicleTypes || ['SALOON', 'SUV', 'BODABODA', 'BAJAJ', 'MINIBUS', 'TRUCK'];
    const exists = current.some(t => t.toLowerCase() === trimmed.toLowerCase());
    if (!exists) {
      setFormData({
        ...formData,
        carWashVehicleTypes: [...current, trimmed]
      });
    }
    setNewSettingVehicleType('');
  };

  const [newSettingBayName, setNewSettingBayName] = useState('');

  const handleAddSettingBay = () => {
    const trimmed = newSettingBayName.trim();
    if (!trimmed) return;
    const current = formData.carWashBays && formData.carWashBays.length > 0
      ? [...formData.carWashBays]
      : Array.from({ length: formData.carWashBaysCount || 4 }, (_, i) => `Bay ${i + 1}`);
    const exists = current.some(b => b.toLowerCase() === trimmed.toLowerCase());
    if (!exists) {
      const updated = [...current, trimmed];
      setFormData({
        ...formData,
        carWashBays: updated,
        carWashBaysCount: updated.length
      });
    }
    setNewSettingBayName('');
  };

  const handleRemoveSettingBay = (bayToRemove: string) => {
    const current = formData.carWashBays && formData.carWashBays.length > 0
      ? [...formData.carWashBays]
      : Array.from({ length: formData.carWashBaysCount || 4 }, (_, i) => `Bay ${i + 1}`);
    if (current.length <= 1) {
      showAlert(formData.language === 'sw' ? 'Tahadhari' : 'Warning', formData.language === 'sw' ? 'Lazima ubakiwe na angalau kituo kimoja cha kuoshea (Bay 1)!' : 'You must have at least one wash bay!');
      return;
    }
    const updated = current.filter(b => b !== bayToRemove);
    setFormData({
      ...formData,
      carWashBays: updated,
      carWashBaysCount: updated.length
    });
  };

  const fileInputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);

  const themes = [
    { id: 'classic', name: 'Nexus Blue', value: '#007AFF', desc: 'The classic, professional iOS aesthetic.' },
    { id: 'eco', name: 'Emerald', value: '#10B981', desc: 'Fresh, natural, and calming energy.' },
    { id: 'royal', name: 'Royal', value: '#8B5CF6', desc: 'Vibrant, creative, and modern.' },
    { id: 'sunset', name: 'Sunset', value: '#F59E0B', desc: 'Warm, inviting, and energetic.' },
  ];

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
          const processed = await processImageFileUpload(file, {
              maxDimension: 800,
              quality: 0.85,
              preserveTransparency: true,
              language: settings.language,
          });
          setFormData(prev => ({ ...prev, logoUrl: processed.dataUrl }));
      } catch (err: any) {
          showAlert(
              settings.language === 'sw' ? 'Kikomo cha Picha' : 'Image Upload Limit',
              err?.message || (settings.language === 'sw' ? 'Imeshindwa kupakia nembo.' : 'Failed to upload logo.')
          );
      }
  };

  const handleBackupRestore = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
          const reader = new FileReader();
          reader.onload = (event) => {
              const content = event.target?.result as string;
              if (content) {
                  const success = importSystemData(content);
                  if (success) {
                      showAlert(
                          settings.language === 'sw' ? 'Imerejeshwa' : 'System Restored',
                          settings.language === 'sw' ? 'Sifa njema! Mfumo umerejeshwa kikamilifu kutokana na backup.' : 'System restored successfully from backup file.'
                      );
                  }
              }
          };
          reader.readAsText(file);
      }
  };

  const currentBType = formData.businessType || settings.businessType || 'RETAIL';
  const bTypeName = 
    currentBType === 'RESTAURANT' ? (settings.language === 'sw' ? 'Mgahawa / Cafe' : 'Restaurant') :
    currentBType === 'PHARMACY' ? (settings.language === 'sw' ? 'Duka la Dawa (Pharmacy)' : 'Pharmacy') :
    currentBType === 'CAR_WASH' ? (settings.language === 'sw' ? 'Kuosha Magari (Car Wash)' : 'Car Wash') :
    currentBType === 'STATIONERY' ? (settings.language === 'sw' ? 'Stationery' : 'Stationery') :
    currentBType === 'MICROFINANCE' ? (settings.language === 'sw' ? 'Mikopo / Microfinance' : 'Microfinance') :
    (settings.language === 'sw' ? 'Rejareja (Retail)' : 'Retail');

  const handleClearData = () => {
      const confirmTitle = settings.language === 'sw' ? `ONYO: Futa Data za ${bTypeName}` : `⚠️ RESET WARNING: ${bTypeName} ⚠️`;
      const confirmMsg = settings.language === 'sw'
          ? `Je, una uhakika unataka kufuta data ZOTE za biashara ya ${bTypeName}? Kitendo hiki HAKIWEZI kubatilishwa kabisa.\n\nBidhaa, mauzo, wateja, na matumizi ya biashara hii pekee vitafutwa. Biashara nyingine hazitaathirika.`
          : `Are you sure you want to delete ALL data for ${bTypeName}? This action CANNOT be undone.\n\nProducts, sales, customers, and expenses for this business type only will be wiped. Other business types will remain completely safe.`;
      
      showConfirm(confirmTitle, confirmMsg, () => {
          const lastTitle = settings.language === 'sw' ? 'Mwisho wa Kuthibitisha' : 'Final Confirmation';
          const lastMsg = settings.language === 'sw'
              ? `Tafadhali thibitisha kwa mara ya mwisho: Je, unataka kuanzisha upya (RESET) mfumo kwa ajili ya ${bTypeName} sasa hivi?`
              : `Please confirm one last time: Do you want to FACTORY RESET the system for ${bTypeName}?`;
          showConfirm(lastTitle, lastMsg, () => {
              clearSystemData(true, currentBType as any);
          }, settings.language === 'sw' ? `Ndio, Reset ${bTypeName}` : `Yes, Reset ${bTypeName}`, settings.language === 'sw' ? 'Ghairi' : 'Cancel');
      }, settings.language === 'sw' ? `Futa ${bTypeName}` : `Wipe ${bTypeName}`, settings.language === 'sw' ? 'Ghairi' : 'Cancel');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const sanitizedForClient = formData.daliPayConfig
      ? {
          ...formData.daliPayConfig,
          apiUrl: 'https://app.dalipay.co.tz',
          secretKey: '',
          apiKey: '',
          webhookSecret: ''
        }
      : formData.daliPayConfig;
    updateSettings({
      ...formData,
      daliPayConfig: sanitizedForClient
    });
    if (isVendor && formData.daliPayConfig) {
      authFetch('/api/dalipay/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData.daliPayConfig,
          apiUrl: 'https://app.dalipay.co.tz'
        })
      })
        .then(r => r.ok ? r.json() : null)
        .then(data => {
          const saved = data?.daliPayConfig || data?.config;
          if (saved) {
            setFormData(prev => ({
              ...prev,
              daliPayConfig: {
                ...saved,
                secretKey: '',
                apiKey: '',
                webhookSecret: ''
              }
            }));
          }
        })
        .catch((err) => console.warn('DaliPay server sync error:', err));
    }
    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 2000);
  };

  const handleActivation = () => {
      if (activatePro(licenseInput)) {
          setActivationSuccess(true);
          setActivationError('');
          setLicenseInput('');
      } else {
          setActivationError('Nambari ya leseni si sahihi. Hakiki na ujaribu tena.');
      }
  };

  return (
    <div className="px-3 sm:px-4 md:px-5 py-4 space-y-5 md:space-y-6 w-full">
      <div>
        <h1 className="text-4xl font-bold text-gray-900 dark:text-white tracking-tight">Settings</h1>
        <p className="text-gray-500 dark:text-gray-400 mt-2 text-lg">
          {isVendor
            ? 'Customize platform settings, subscriptions, and payment APIs'
            : (formData.language === 'sw'
                ? 'Binafsisha taarifa za biashara yako, kifurushi na mipangilio ya mfumo'
                : 'Customize your store branding, subscription, and system preferences')}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-8">
        
        {/* Subscription & License Section */}
        <div className="bg-white dark:bg-slate-800 p-6 md:p-8 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-700 overflow-hidden relative">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 relative z-10">
                <div className="flex items-center space-x-3">
                    <div className="p-2.5 bg-amber-50 dark:bg-amber-950/50 rounded-2xl text-amber-500">
                        <Crown className="w-6 h-6" />
                    </div>
                    <div>
                        <h2 className="text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                            <span>Kifurushi & Leseni ya Mfumo (Subscription & Billing)</span>
                            <span className="text-[10px] bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 px-2 py-0.5 rounded-full uppercase font-bold">
                                {activeSubscription?.status || (daysRemaining > 0 ? 'TRIAL' : 'EXPIRED')}
                            </span>
                        </h2>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                            Dhibiti kifurushi chako cha kila mwezi na ulipe ada ya mfumo kwa simu.
                        </p>
                    </div>
                </div>

                <button
                    type="button"
                    onClick={openSubscriptionModal}
                    className="px-4 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold rounded-xl shadow-md flex items-center justify-center gap-2 text-xs transition-all active:scale-95"
                >
                    <Smartphone className="w-4 h-4" />
                    <span>Lipa kwa Simu (M-Pesa / Tigo)</span>
                </button>
            </div>

            {/* Current Plan Overview Card */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
                <div className="p-5 rounded-2xl bg-gradient-to-br from-blue-600/10 to-indigo-600/10 border border-blue-200/60 dark:border-blue-900/40">
                    <span className="text-xs font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider">Kifurushi cha Sasa</span>
                    <p className="text-2xl font-black text-gray-900 dark:text-white mt-1">
                        {activeSubscription?.plan === 'ANNUAL' ? 'Mwaka 1 (Annual Pro)' : activeSubscription?.plan === 'SEMI_ANNUAL' ? 'Miezi 6 (Semi-Annual)' : activeSubscription?.plan === 'QUARTERLY' ? 'Miezi 3 (Pro)' : activeSubscription?.plan === 'MONTHLY' ? 'Mwezi 1 (Monthly)' : 'Majaribio (Trial)'}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                        {activeSubscription?.monthlyFeeTZS ? `TZS ${activeSubscription.monthlyFeeTZS.toLocaleString()} / mwezi` : 'TZS 30,000 / mwezi'}
                    </p>
                </div>

                <div className="p-5 rounded-2xl bg-gradient-to-br from-amber-500/10 to-orange-500/10 border border-amber-200/60 dark:border-amber-900/40">
                    <span className="text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">Muda Uliobaki</span>
                    <div className="flex items-baseline gap-1.5 mt-1">
                        <span className="text-3xl font-black text-amber-600 dark:text-amber-400">{daysRemaining}</span>
                        <span className="text-xs font-bold text-gray-500 dark:text-gray-400">siku zimebaki</span>
                    </div>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                        {activeSubscription?.expiryDate ? `Inaisha: ${new Date(activeSubscription.expiryDate).toLocaleDateString()}` : 'Bofya kulipia kuongeza muda'}
                    </p>
                </div>

                <div className="p-5 rounded-2xl bg-gray-50 dark:bg-slate-900/50 border border-gray-200 dark:border-slate-700">
                    <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Njia ya Malipo</span>
                    <div className="flex items-center gap-2 mt-2">
                        <span className="text-xl">🇹🇿</span>
                        <div>
                            <p className="font-bold text-sm text-gray-900 dark:text-white">Malipo ya Simu (Mobile Money)</p>
                            <p className="text-[11px] text-gray-500">M-Pesa, Tigo, Airtel, HaloPesa</p>
                        </div>
                    </div>
                </div>
            </div>

            {/* Vendor-Only: Vendor Portal Link & DaliPay API Gateway Configuration */}
            {isVendor && (
              <>
            <div className="p-5 rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/70 dark:border-blue-900/40 mb-6">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-start gap-3.5">
                        <div className="p-2 rounded-xl bg-blue-600 text-white shrink-0 mt-0.5 shadow-sm">
                            <Shield className="w-5 h-5" />
                        </div>
                        <div className="space-y-1">
                            <h4 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                                <span>Malipo ya Subscription (DaliPay Gateway)</span>
                                <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900 text-blue-700 dark:text-blue-300">
                                    Mipangilio ya Vendor
                                </span>
                            </h4>
                            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                                Mipangilio ya API za DaliPay na viwango vya bei za vifurushi inasimamiwa kiusalama kwenye akaunti ya mtoa mfumo (Vendor). Malipo yote ya subscription kutoka kwa maduka yanaingia moja kwa moja kwenye akaunti ya DaliPay ya Vendor.
                            </p>
                        </div>
                    </div>

                    <div className="shrink-0 flex items-center">
                        <button
                            type="button"
                            onClick={() => {
                                window.location.hash = '#vendor';
                                window.dispatchEvent(new CustomEvent('navigate-to', { detail: 'vendor' }));
                            }}
                            className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-md text-xs flex items-center gap-2 transition-all cursor-pointer active:scale-95"
                        >
                            <CreditCard className="w-4 h-4" />
                            <span>Fungua Vendor Portal</span>
                        </button>
                    </div>
                </div>
            </div>

            {/* DaliPay API v1 Configuration Card (Vendor-Only) */}
            <div className="p-6 rounded-2xl bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700/80 mb-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-700">
                <div>
                  <h4 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-blue-600" />
                    <span>{formData.language === 'sw' ? 'Mipangilio ya DaliPay API v1 (Public Key & Secret Key)' : 'DaliPay API v1 Settings (Public & Secret Keys)'}</span>
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {formData.language === 'sw' 
                      ? 'Base URL: https://app.dalipay.co.tz — Weka X-Public-Key, X-Secret-Key na X-Key-Id (hiari) za akaunti ya Vendor.'
                      : 'Base URL: https://app.dalipay.co.tz — Configure Vendor X-Public-Key, X-Secret-Key, and optional X-Key-Id.'}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${
                    formData.daliPayConfig?.environment === 'live' 
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' 
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                  }`}>
                    {formData.daliPayConfig?.environment === 'live' ? 'PRODUCTION (Live)' : 'SANDBOX (Test)'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Environment Selector */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mb-1.5">
                    {formData.language === 'sw' ? 'Hali ya Mazingira (Environment)' : 'Gateway Environment'}
                  </label>
                  <select
                    value={formData.daliPayConfig?.environment || 'sandbox'}
                    onChange={(e) => setFormData({
                      ...formData,
                      daliPayConfig: {
                        ...(formData.daliPayConfig || { enabled: true, apiKey: '', publicKey: '', secretKey: '', merchantId: '', currency: 'TZS', apiUrl: 'https://app.dalipay.co.tz' }),
                        apiUrl: 'https://app.dalipay.co.tz',
                        environment: e.target.value as any
                      }
                    })}
                    className="w-full px-4 py-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-semibold text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                  >
                    <option value="sandbox">Sandbox (Test — gw_pk_test_... / gw_sk_test_...)</option>
                    <option value="live">Production (Live — gw_pk_production_... / gw_sk_production_...)</option>
                  </select>
                </div>

                {/* DaliPay Key ID (Optional X-Key-Id) */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mb-1.5">
                    {formData.language === 'sw' ? 'DaliPay Key ID (X-Key-Id - Hiari)' : 'DaliPay Key ID (X-Key-Id - Optional)'}
                  </label>
                  <input
                    type="text"
                    placeholder="Weka Key ID kama umepewa (Hiari)"
                    value={formData.daliPayConfig?.keyId || ''}
                    onChange={(e) => setFormData({
                      ...formData,
                      daliPayConfig: {
                        ...(formData.daliPayConfig || { enabled: true, apiKey: '', publicKey: '', secretKey: '', merchantId: '', currency: 'TZS', environment: 'sandbox', apiUrl: 'https://app.dalipay.co.tz' }),
                        keyId: e.target.value
                      }
                    })}
                    className="w-full px-4 py-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-mono text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>

                {/* DaliPay Public Key (X-Public-Key) */}
                <div className="md:col-span-2">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                      <span>{formData.language === 'sw' ? 'DaliPay Public Key (X-Public-Key)' : 'DaliPay Public Key (X-Public-Key)'}</span>
                      <span className="text-[10px] text-blue-600 bg-blue-50 dark:bg-blue-950 px-2 py-0.5 rounded-full font-bold">Muhimu</span>
                    </label>
                  </div>
                  <input
                    type="text"
                    placeholder="gw_pk_production_... au gw_pk_test_..."
                    value={formData.daliPayConfig?.publicKey || ''}
                    onChange={(e) => setFormData({
                      ...formData,
                      daliPayConfig: {
                        ...(formData.daliPayConfig || { enabled: true, apiKey: '', publicKey: '', secretKey: '', merchantId: '', currency: 'TZS', environment: 'sandbox', apiUrl: 'https://app.dalipay.co.tz' }),
                        publicKey: e.target.value
                      }
                    })}
                    className="w-full px-4 py-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-mono text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>

                {/* DaliPay Secret Key (X-Secret-Key) */}
                <div className="md:col-span-2">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase flex items-center gap-1.5">
                      <span>{formData.language === 'sw' ? 'DaliPay Secret Key (X-Secret-Key)' : 'DaliPay Secret Key (X-Secret-Key)'}</span>
                      {formData.daliPayConfig?.hasSecretKey && (
                        <span className="text-[10px] text-emerald-700 bg-emerald-50 dark:bg-emerald-950 dark:text-emerald-300 px-2 py-0.5 rounded-full font-bold">
                          Imehifadhiwa Salama
                        </span>
                      )}
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowDaliSecret(!showDaliSecret)}
                      className="text-xs text-blue-600 hover:text-blue-700 font-semibold flex items-center gap-1"
                    >
                      {showDaliSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{showDaliSecret ? 'Ficha' : 'Onyesha'}</span>
                    </button>
                  </div>
                  <input
                    type={showDaliSecret ? 'text' : 'password'}
                    placeholder={formData.daliPayConfig?.hasSecretKey ? 'Imehifadhiwa salama (acha wazi kubakiza au weka mpya)' : 'gw_sk_production_... au gw_sk_test_...'}
                    value={formData.daliPayConfig?.secretKey || ''}
                    onChange={(e) => setFormData({
                      ...formData,
                      daliPayConfig: {
                        ...(formData.daliPayConfig || { enabled: true, apiKey: '', publicKey: '', secretKey: '', merchantId: '', currency: 'TZS', environment: 'sandbox', apiUrl: 'https://app.dalipay.co.tz' }),
                        secretKey: e.target.value
                      }
                    })}
                    className="w-full px-4 py-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-mono text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    {formData.language === 'sw'
                      ? 'Secret Key huhifadhiwa kwenye seva pekee ili kuanzisha USSD STK Push (/api/v1/collections) kwenda kwenye akaunti ya Vendor.'
                      : 'Stored securely on the server only to authorize Collections STK Push requests into the Vendor DaliPay account.'}
                  </p>
                </div>

                {/* Custom Domain Webhook URL */}
                <div className="md:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mb-1.5">
                    {formData.language === 'sw' ? 'Webhook URL Yako (Domain Yako - Hiari)' : 'Custom Webhook URL (Your Domain - Optional)'}
                  </label>
                  <input
                    type="text"
                    placeholder="https://domainyako.com/api/v1/payments/webhook"
                    value={formData.daliPayConfig?.callbackUrl || ''}
                    onChange={(e) => setFormData({
                      ...formData,
                      daliPayConfig: {
                        ...(formData.daliPayConfig || { enabled: true, apiKey: '', publicKey: '', secretKey: '', merchantId: '', currency: 'TZS', environment: 'sandbox', apiUrl: 'https://app.dalipay.co.tz' }),
                        callbackUrl: e.target.value
                      }
                    })}
                    className="w-full px-4 py-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-mono text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    {formData.language === 'sw'
                      ? 'Weka domain yako hapa pindi utakapoinunua (mfano: https://domainyako.com/api/v1/payments/webhook). Ukiacha wazi mfumo utatumia anwani ya sasa.'
                      : 'Enter your custom domain webhook URL once purchased (e.g., https://yourdomain.com/api/v1/payments/webhook). Leave blank to auto-detect.'}
                  </p>
                </div>
              </div>
            </div>
              </>
            )}

            {/* Offline Key Fallback */}
            <div className="pt-4 border-t border-gray-100 dark:border-slate-700">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                        <h4 className="font-bold text-sm text-gray-900 dark:text-white flex items-center gap-2">
                            <KeyRound className="w-4 h-4 text-gray-400" />
                            <span>Uwezeshaji wa Nambari ya Leseni (Offline Key / Voucher)</span>
                        </h4>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                            Kama ulilipa kwa wakala au benki na una vocha au namba ya leseni, iweke hapa:
                        </p>
                    </div>

                    <div className="flex items-center gap-2">
                        <input 
                            type="text" 
                            value={licenseInput}
                            onChange={(e) => setLicenseInput(e.target.value)}
                            className="w-48 px-3 py-2 bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl outline-none focus:border-blue-500 uppercase font-mono text-xs dark:text-white font-bold"
                            placeholder="NEXUS-PRO-XXXX"
                        />
                        <button 
                            type="button"
                            onClick={handleActivation}
                            className="bg-gray-900 dark:bg-white dark:text-gray-900 text-white px-4 py-2 rounded-xl font-bold text-xs hover:bg-black dark:hover:bg-gray-200 transition-colors"
                        >
                            Thibitisha
                        </button>
                    </div>
                </div>

                {activationError && <p className="text-xs text-rose-500 font-bold mt-2">{activationError}</p>}
                {activationSuccess && <p className="text-xs text-emerald-600 font-bold mt-2">Leseni imethibitishwa kikamilifu! Bonyeza 'Save' kuhifadhi.</p>}
            </div>
        </div>



        {/* Language & Theme Section */}
        <div className="bg-white dark:bg-slate-800 p-8 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-700">
            <div className="flex items-center space-x-3 mb-6">
                <div className="p-2 bg-gray-100 dark:bg-slate-700 rounded-lg">
                    <Palette className="w-5 h-5 text-gray-600 dark:text-gray-300" />
                </div>
                <h2 className="text-xl font-bold text-gray-900 dark:text-white">{t('System Theme')}</h2>
            </div>
            
            {/* Language Selector */}
            <div className="mb-8">
                <h3 className="font-bold text-gray-900 dark:text-white mb-2 flex items-center">
                    <Languages className="w-4 h-4 mr-2 text-gray-500" />
                    {t('System Language')}
                </h3>
                <div className="grid grid-cols-2 gap-4">
                    <button
                        type="button"
                        onClick={() => setFormData({ ...formData, language: 'en' })}
                        className={`p-4 rounded-xl border-2 flex items-center justify-between transition-all ${formData.language === 'en' ? 'border-primary bg-blue-50 dark:bg-blue-900/20 text-primary' : 'border-gray-100 dark:border-slate-700 hover:border-gray-200 dark:hover:border-slate-600 text-gray-600 dark:text-gray-400'}`}
                    >
                        <span className="font-bold">English</span>
                        {formData.language === 'en' && <Check className="w-5 h-5" />}
                    </button>
                    <button
                        type="button"
                        onClick={() => setFormData({ ...formData, language: 'sw' })}
                        className={`p-4 rounded-xl border-2 flex items-center justify-between transition-all ${formData.language === 'sw' ? 'border-primary bg-blue-50 dark:bg-blue-900/20 text-primary' : 'border-gray-100 dark:border-slate-700 hover:border-gray-200 dark:hover:border-slate-600 text-gray-600 dark:text-gray-400'}`}
                    >
                        <span className="font-bold">Swahili</span>
                        {formData.language === 'sw' && <Check className="w-5 h-5" />}
                    </button>
                </div>
            </div>

            <h3 className="font-bold text-gray-900 dark:text-white mb-4">Color Scheme</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {themes.map((theme) => {
                    const isSelected = formData.accentColor === theme.value;
                    return (
                        <div 
                            key={theme.id}
                            onClick={() => setFormData({...formData, accentColor: theme.value})}
                            className={`relative p-5 rounded-2xl border-2 cursor-pointer transition-all duration-200 flex items-center space-x-4 group ${isSelected ? 'bg-gray-50 dark:bg-slate-700/50' : 'border-gray-100 dark:border-slate-700 hover:border-gray-200 dark:hover:border-slate-600 hover:bg-gray-50/50 dark:hover:bg-slate-700/30'}`}
                            style={{ borderColor: isSelected ? theme.value : '' }}
                        >
                            <div 
                                className={`w-14 h-14 rounded-full shadow-sm flex items-center justify-center transition-transform duration-300 ${isSelected ? 'scale-110' : 'group-hover:scale-105'}`} 
                                style={{ backgroundColor: theme.value }}
                            >
                                {isSelected && <Check className="w-6 h-6 text-white" strokeWidth={3} />}
                            </div>
                            <div>
                                <h3 className="font-bold text-gray-900 dark:text-white text-lg">{theme.name}</h3>
                                <p className="text-sm text-gray-500 dark:text-gray-400 leading-tight">{theme.desc}</p>
                            </div>
                        </div>
                    );
                })}
            </div>
            
            {/* Visual Effects Toggles */}
            <div className="mt-8 pt-6 border-t border-gray-100 dark:border-slate-700 space-y-4">
                {/* Dark Mode Toggle */}
                <div className="flex items-center justify-between bg-gray-50 dark:bg-slate-700/50 p-4 rounded-xl border border-gray-200 dark:border-slate-600">
                    <div className="flex items-center space-x-3">
                        <Moon className="w-5 h-5 text-gray-500 dark:text-blue-400" />
                        <div>
                            <h3 className="font-bold text-gray-900 dark:text-white">Dark Mode</h3>
                            <p className="text-xs text-gray-500 dark:text-gray-400">Enable a darker interface for night-time operation.</p>
                        </div>
                    </div>
                    <button 
                        type="button"
                        onClick={() => setFormData(prev => ({ ...prev, darkMode: !prev.darkMode }))}
                        className={`w-12 h-7 rounded-full transition-colors relative ${formData.darkMode ? 'bg-primary' : 'bg-gray-300'}`}
                    >
                        <div className={`w-5 h-5 bg-white rounded-full shadow-sm absolute top-1 transition-all ${formData.darkMode ? 'left-6' : 'left-1'}`}></div>
                    </button>
                </div>

                {/* Main Menu Grid Toggle */}
                <div className="flex items-center justify-between bg-gray-50 dark:bg-slate-700/50 p-4 rounded-xl border border-gray-200 dark:border-slate-600">
                    <div className="flex items-center space-x-3">
                        <LayoutGrid className="w-5 h-5 text-gray-500 dark:text-gray-400" />
                        <div>
                            <h3 className="font-bold text-gray-900 dark:text-white">Enable Main Menu Grid</h3>
                            <p className="text-xs text-gray-500 dark:text-gray-400">Show a grid of modules as the default home page.</p>
                        </div>
                    </div>
                    <button 
                        type="button"
                        onClick={() => setFormData(prev => ({ ...prev, enableMainMenu: !prev.enableMainMenu }))}
                        className={`w-12 h-7 rounded-full transition-colors relative ${formData.enableMainMenu ? 'bg-primary' : 'bg-gray-300'}`}
                    >
                        <div className={`w-5 h-5 bg-white rounded-full shadow-sm absolute top-1 transition-all ${formData.enableMainMenu ? 'left-6' : 'left-1'}`}></div>
                    </button>
                </div>

                <div className="flex items-center justify-between bg-gray-50 dark:bg-slate-700/50 p-4 rounded-xl border border-gray-200 dark:border-slate-600">
                    <div className="flex items-center space-x-3">
                        <Grid className="w-5 h-5 text-gray-500 dark:text-gray-400" />
                        <div>
                            <h3 className="font-bold text-gray-900 dark:text-white">Sidebar Grid Layout</h3>
                            <p className="text-xs text-gray-500 dark:text-gray-400">Display sidebar items as a grid of icons.</p>
                        </div>
                    </div>
                    <button 
                        type="button"
                        onClick={() => setFormData(prev => ({ ...prev, gridMenuMode: !prev.gridMenuMode }))}
                        className={`w-12 h-7 rounded-full transition-colors relative ${formData.gridMenuMode ? 'bg-primary' : 'bg-gray-300'}`}
                    >
                        <div className={`w-5 h-5 bg-white rounded-full shadow-sm absolute top-1 transition-all ${formData.gridMenuMode ? 'left-6' : 'left-1'}`}></div>
                    </button>
                </div>

                <div className="flex items-center justify-between bg-gradient-to-r from-red-50 to-green-50 dark:from-red-900/20 dark:to-green-900/20 p-4 rounded-xl border border-red-100 dark:border-red-900/30">
                    <div className="flex items-center space-x-3">
                        <div className="w-10 h-10 bg-white dark:bg-slate-800 rounded-full flex items-center justify-center shadow-sm">
                            <Gift className="w-5 h-5 text-red-500" />
                        </div>
                        <div>
                            <h3 className="font-bold text-gray-900 dark:text-white">Seasonal Effects</h3>
                            <p className="text-xs text-gray-600 dark:text-gray-400">Enable Christmas & New Year decorations on the POS Terminal.</p>
                        </div>
                    </div>
                    <button 
                        type="button"
                        onClick={() => setFormData(prev => ({ ...prev, holidayTheme: !prev.holidayTheme }))}
                        className={`w-14 h-8 rounded-full transition-all duration-300 relative focus:outline-none focus:ring-2 focus:ring-red-300 ${formData.holidayTheme ? 'bg-red-500' : 'bg-gray-300'}`}
                    >
                        <div className={`w-6 h-6 bg-white rounded-full shadow-md absolute top-1 transition-all duration-300 flex items-center justify-center ${formData.holidayTheme ? 'left-7' : 'left-1'}`}>
                            {formData.holidayTheme && <Gift className="w-3 h-3 text-red-500" />}
                        </div>
                    </button>
                </div>
            </div>
        </div>

        {/* Screen Display & Auto-Fit Section */}
        <div className="bg-white dark:bg-slate-800 p-8 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-700">
             <div className="flex items-center space-x-3 mb-4">
                <div className="p-2 bg-gray-100 dark:bg-slate-700 rounded-lg">
                    <Monitor className="w-5 h-5 text-gray-600 dark:text-gray-300" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                    {settings.language === 'sw' ? 'Muonekano wa Skrini & Auto-Fit (15.6" Standard)' : 'Screen Display & Auto-Fit (15.6" Baseline)'}
                  </h2>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    {settings.language === 'sw' 
                      ? 'Teknolojia ya Auto-Fit inarekebisha kiotomatiki ukubwa na muundo ili skrini yoyote (laptop ya 14", 12", au monita ya desktop) ionekane sawasawa na laptop ya 15.6".' 
                      : 'Auto-Fit dynamically adapts layout proportions so any computer monitor perfectly matches the 15.6" laptop appearance.'}
                  </p>
                </div>
            </div>

            {/* Live Detected Screen Metrics */}
            <div className="mb-6 p-4 rounded-2xl bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-950/30 dark:to-indigo-950/30 border border-blue-100 dark:border-blue-900/40 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-blue-950 dark:text-blue-100">
                    {settings.language === 'sw' ? 'Hali ya Skrini Yako Sasa' : 'Current Screen Detection'}
                  </h4>
                  <p className="text-xs text-blue-700 dark:text-blue-300">
                    {screenDims.width > 0 ? (
                      <>
                        {settings.language === 'sw' ? 'Vipimo vya kioo chako:' : 'Resolution:'}{' '}
                        <strong>{screenDims.width} × {screenDims.height} px</strong>
                      </>
                    ) : (
                      settings.language === 'sw' ? 'Inapima skrini...' : 'Detecting display...'
                    )}
                    {' • '}
                    {settings.language === 'sw' ? 'Kipimo (Scale):' : 'Applied Scale:'}{' '}
                    <strong>{Math.round(activeZoom * 100)}%</strong>
                  </p>
                </div>
              </div>

              <div className="flex items-center space-x-2">
                <span className="text-xs px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-300 font-bold border border-blue-200 dark:border-blue-800/60 shadow-xs">
                  {formData.screenPreset === 'auto' || !formData.screenPreset 
                    ? (settings.language === 'sw' ? '🟢 Auto-Fit Imewashwa' : '🟢 Auto-Fit Active')
                    : (settings.language === 'sw' ? '🔵 Preset Maalum' : '🔵 Fixed Preset')}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setFormData(prev => ({ ...prev, screenPreset: 'auto', screenScale: 'auto' }));
                  }}
                  className="text-xs px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold transition-colors shadow-xs"
                >
                  {settings.language === 'sw' ? 'Weka Auto-Fit' : 'Set Auto-Fit'}
                </button>
              </div>
            </div>

            {/* Device Presets Grid */}
            <h3 className="font-bold text-gray-900 dark:text-white mb-3 text-sm">
              {settings.language === 'sw' ? 'Chagua Muundo wa Skrini (Device Presets)' : 'Choose Display Preset'}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 mb-6">
              {/* Auto Fit (15.6" Reference) */}
              <div 
                onClick={() => setFormData(prev => ({ ...prev, screenPreset: 'auto', screenScale: 'auto' }))}
                className={`p-4 rounded-2xl border-2 cursor-pointer transition-all flex items-start space-x-3 ${
                  (!formData.screenPreset || formData.screenPreset === 'auto') && (!formData.screenScale || formData.screenScale === 'auto')
                    ? 'border-primary bg-primary/5 dark:bg-primary/10'
                    : 'border-gray-100 dark:border-slate-700 hover:border-gray-200 dark:hover:border-slate-600'
                }`}
              >
                <div className="p-2 rounded-xl bg-amber-100 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 mt-0.5">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm text-gray-900 dark:text-white">
                      {settings.language === 'sw' ? 'Otomatiki (Auto-Fit 15.6")' : 'Smart Auto-Fit (15.6")'}
                    </span>
                    {(!formData.screenPreset || formData.screenPreset === 'auto') && (!formData.screenScale || formData.screenScale === 'auto') && (
                      <Check className="w-4 h-4 text-primary" />
                    )}
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    {settings.language === 'sw' 
                      ? 'Inapima na kuiga muonekano halisi wa 15.6" kwenye skrini yoyote.' 
                      : 'Automatically scales any screen to match the 15.6" laptop layout.'}
                  </p>
                  <span className="inline-block mt-2 text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50 px-2 py-0.5 rounded-md">
                    {settings.language === 'sw' ? 'Inayopendekezwa' : 'Recommended'}
                  </span>
                </div>
              </div>

              {/* 15.6" Standard Laptop */}
              <div 
                onClick={() => setFormData(prev => ({ ...prev, screenPreset: '15inch', screenScale: 'auto' }))}
                className={`p-4 rounded-2xl border-2 cursor-pointer transition-all flex items-start space-x-3 ${
                  formData.screenPreset === '15inch'
                    ? 'border-primary bg-primary/5 dark:bg-primary/10'
                    : 'border-gray-100 dark:border-slate-700 hover:border-gray-200 dark:hover:border-slate-600'
                }`}
              >
                <div className="p-2 rounded-xl bg-emerald-100 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 mt-0.5">
                  <Laptop className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm text-gray-900 dark:text-white">
                      {settings.language === 'sw' ? 'Laptop ya 15.6" (Muonekano Asili)' : 'Standard 15.6" Laptop'}
                    </span>
                    {formData.screenPreset === '15inch' && <Check className="w-4 h-4 text-primary" />}
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    {settings.language === 'sw' 
                      ? '100% Zoom ya kawaida bila kubadilishwa kwa skrini za Full HD.' 
                      : '100% standard baseline for Full HD laptop screens.'}
                  </p>
                </div>
              </div>

              {/* 14" Laptops */}
              <div 
                onClick={() => setFormData(prev => ({ ...prev, screenPreset: '14inch', screenScale: 'auto' }))}
                className={`p-4 rounded-2xl border-2 cursor-pointer transition-all flex items-start space-x-3 ${
                  formData.screenPreset === '14inch'
                    ? 'border-primary bg-primary/5 dark:bg-primary/10'
                    : 'border-gray-100 dark:border-slate-700 hover:border-gray-200 dark:hover:border-slate-600'
                }`}
              >
                <div className="p-2 rounded-xl bg-indigo-100 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 mt-0.5">
                  <Laptop className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm text-gray-900 dark:text-white">
                      {settings.language === 'sw' ? 'Laptop ya 14" (Compact)' : 'Standard 14" Laptop'}
                    </span>
                    {formData.screenPreset === '14inch' && <Check className="w-4 h-4 text-primary" />}
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    {settings.language === 'sw' 
                      ? '89% Zoom. Inafaa laptops za inch 14 na vioo vya 1366×768.' 
                      : '89% Zoom. Tuned for 14" laptops and 1366x768 screens.'}
                  </p>
                </div>
              </div>

              {/* 12"-13" Laptops / POS */}
              <div 
                onClick={() => setFormData(prev => ({ ...prev, screenPreset: '12inch', screenScale: 'auto' }))}
                className={`p-4 rounded-2xl border-2 cursor-pointer transition-all flex items-start space-x-3 ${
                  formData.screenPreset === '12inch'
                    ? 'border-primary bg-primary/5 dark:bg-primary/10'
                    : 'border-gray-100 dark:border-slate-700 hover:border-gray-200 dark:hover:border-slate-600'
                }`}
              >
                <div className="p-2 rounded-xl bg-blue-100 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 mt-0.5">
                  <Laptop className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm text-gray-900 dark:text-white">
                      {settings.language === 'sw' ? 'Laptop Ndogo / POS (12"-13")' : 'Compact / POS (12"-13")'}
                    </span>
                    {formData.screenPreset === '12inch' && <Check className="w-4 h-4 text-primary" />}
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    {settings.language === 'sw' 
                      ? '83% Zoom. Inafaa skrini za mashine za POS na vioo vidogo.' 
                      : '83% Zoom. Optimized for compact laptops and POS terminals.'}
                  </p>
                </div>
              </div>

              {/* 22" Desktop Monitor */}
              <div 
                onClick={() => setFormData(prev => ({ ...prev, screenPreset: '22inch', screenScale: 'auto' }))}
                className={`p-4 rounded-2xl border-2 cursor-pointer transition-all flex items-start space-x-3 ${
                  formData.screenPreset === '22inch'
                    ? 'border-primary bg-primary/5 dark:bg-primary/10'
                    : 'border-gray-100 dark:border-slate-700 hover:border-gray-200 dark:hover:border-slate-600'
                }`}
              >
                <div className="p-2 rounded-xl bg-purple-100 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 mt-0.5">
                  <Monitor className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm text-gray-900 dark:text-white">
                      {settings.language === 'sw' ? 'Monita ya Desktop (21"-24")' : 'Desktop Monitor (21"-24")'}
                    </span>
                    {formData.screenPreset === '22inch' && <Check className="w-4 h-4 text-primary" />}
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    {settings.language === 'sw' 
                      ? '115% Zoom. Inafaa monita za mezani kwa maandishi makubwa na ya wazi.' 
                      : '115% Zoom. Perfect for desktop monitors with clear, readable text.'}
                  </p>
                </div>
              </div>

              {/* 25"+ Large Screen */}
              <div 
                onClick={() => setFormData(prev => ({ ...prev, screenPreset: '25inch', screenScale: 'auto' }))}
                className={`p-4 rounded-2xl border-2 cursor-pointer transition-all flex items-start space-x-3 ${
                  formData.screenPreset === '25inch'
                    ? 'border-primary bg-primary/5 dark:bg-primary/10'
                    : 'border-gray-100 dark:border-slate-700 hover:border-gray-200 dark:hover:border-slate-600'
                }`}
              >
                <div className="p-2 rounded-xl bg-pink-100 dark:bg-pink-950/40 text-pink-600 dark:text-pink-400 mt-0.5">
                  <Monitor className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm text-gray-900 dark:text-white">
                      {settings.language === 'sw' ? 'Skrini Kubwa (25"+ / 4K)' : 'Large Monitor (25"+ / 4K)'}
                    </span>
                    {formData.screenPreset === '25inch' && <Check className="w-4 h-4 text-primary" />}
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    {settings.language === 'sw' 
                      ? '125% Zoom. Inafaa monita pana sana za 2K / 4K.' 
                      : '125% Zoom. Scaled for high-resolution 2K/4K displays.'}
                  </p>
                </div>
              </div>
            </div>

            {/* Custom Zoom Slider */}
            <div className="p-5 rounded-2xl bg-gray-50 dark:bg-slate-750 border border-gray-100 dark:border-slate-700">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center space-x-2">
                  <Sliders className="w-4 h-4 text-gray-500" />
                  <span className="text-sm font-bold text-gray-900 dark:text-white">
                    {settings.language === 'sw' ? 'Rekebisha Ukubwa kwa Asilimia (Manual Zoom)' : 'Custom Zoom Percentage'}
                  </span>
                </div>
                <span className="text-sm font-mono font-bold text-primary px-2.5 py-1 rounded-lg bg-primary/10">
                  {formData.screenScale && formData.screenScale !== 'auto' 
                    ? formData.screenScale 
                    : `${Math.round(activeZoom * 100)}% (Auto)`}
                </span>
              </div>

              <div className="flex items-center space-x-4">
                <span className="text-xs font-semibold text-gray-400">70%</span>
                <input
                  type="range"
                  min="70"
                  max="130"
                  step="1"
                  value={
                    formData.screenScale && formData.screenScale !== 'auto'
                      ? parseFloat(formData.screenScale)
                      : Math.round(activeZoom * 100)
                  }
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setFormData(prev => ({
                      ...prev,
                      screenScale: `${val}%`
                    }));
                  }}
                  className="flex-1 h-2 bg-gray-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-primary"
                />
                <span className="text-xs font-semibold text-gray-400">130%</span>

                <button
                  type="button"
                  onClick={() => {
                    setFormData(prev => ({
                      ...prev,
                      screenPreset: 'auto',
                      screenScale: 'auto'
                    }));
                  }}
                  className="text-xs px-3 py-1.5 rounded-xl border border-gray-200 dark:border-slate-600 hover:bg-gray-100 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-200 font-semibold transition"
                >
                  {settings.language === 'sw' ? 'Rudi Kwenye Auto' : 'Reset to Auto'}
                </button>
              </div>
            </div>
        </div>
        <div className="bg-white dark:bg-slate-800 p-8 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-700">
             <div className="flex items-center space-x-3 mb-6">
                <div className="p-2 bg-gray-100 dark:bg-slate-700 rounded-lg">
                    <Clock className="w-5 h-5 text-gray-600 dark:text-gray-300" />
                </div>
                <h2 className="text-xl font-bold text-gray-900 dark:text-white">Date & Time</h2>
            </div>

            <div className="flex items-center justify-between bg-gray-50 dark:bg-slate-700/50 p-4 rounded-xl border border-gray-200 dark:border-slate-600">
                <div className="flex items-start space-x-3">
                    <Globe className="w-5 h-5 text-gray-500 mt-0.5" />
                    <div>
                        <h3 className="font-bold text-gray-900 dark:text-white">Enforce UTC Timezone</h3>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 max-w-md">
                            By default, the system uses your computer's local time. Enable this to force all reports and data to use Coordinated Universal Time (UTC). Useful for distributed teams.
                        </p>
                    </div>
                </div>
                <button 
                    type="button"
                    onClick={() => setFormData(prev => ({ ...prev, useUtc: !prev.useUtc }))}
                    className={`w-12 h-7 rounded-full transition-colors relative ${formData.useUtc ? 'bg-primary' : 'bg-gray-300'}`}
                >
                    <div className={`w-5 h-5 bg-white rounded-full shadow-sm absolute top-1 transition-all ${formData.useUtc ? 'left-6' : 'left-1'}`}></div>
                </button>
            </div>
        </div>

        {/* Receipt & Invoice Format Section */}
        <div className="bg-white dark:bg-slate-800 p-8 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-700">
             <div className="flex items-center space-x-3 mb-6">
                <div className="p-2 bg-gray-100 dark:bg-slate-700 rounded-lg">
                    <FileText className="w-5 h-5 text-gray-600 dark:text-gray-300" />
                </div>
                <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                  {settings.language === 'sw' ? 'Mpangilio wa Stakabadhi / Ankara' : 'Receipt & Invoice Layout'}
                </h2>
            </div>

            <div className="space-y-4">
                <h3 className="font-bold text-gray-900 dark:text-white text-sm">
                  {settings.language === 'sw' ? 'Muundo wa Printi wa Ankara' : 'Invoice & Receipt Print Format'}
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <button
                        type="button"
                        onClick={() => setFormData({ ...formData, invoiceFormat: 'THERMAL' })}
                        className={`p-5 rounded-2xl border-2 flex flex-col items-start gap-2 transition-all text-left ${formData.invoiceFormat === 'THERMAL' ? 'border-primary bg-blue-50/50 dark:bg-blue-900/10 text-primary' : 'border-gray-100 dark:border-slate-700 hover:border-gray-200 dark:hover:border-slate-650 text-gray-600 dark:text-gray-400'}`}
                        style={{ borderColor: formData.invoiceFormat === 'THERMAL' ? 'var(--primary-color)' : '' }}
                    >
                        <div className="flex w-full items-center justify-between">
                            <span className="font-bold text-base">{settings.language === 'sw' ? 'Printi ya Risiti (Thermal Roll - 80mm)' : 'Thermal Receipt (80mm)'}</span>
                            {formData.invoiceFormat === 'THERMAL' && <Check className="w-5 h-5 text-primary" style={{ color: 'var(--primary-color)' }} />}
                        </div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 leading-normal">
                          {settings.language === 'sw' ? 'Inafaa kwa mashine ndogo za risiti (Thermal printers kama XP-80). Inajaza upana wote na herufi kubwa za kutosha.' : 'Optimized for 80mm thermal receipt roll printers. Adjusts font sizing and margins to guarantee clean, compact layout.'}
                        </p>
                    </button>
                    <button
                        type="button"
                        onClick={() => setFormData({ ...formData, invoiceFormat: 'A4' })}
                        className={`p-5 rounded-2xl border-2 flex flex-col items-start gap-2 transition-all text-left ${formData.invoiceFormat === 'A4' ? 'border-primary bg-blue-50/50 dark:bg-blue-900/10 text-primary' : 'border-gray-100 dark:border-slate-705 hover:border-gray-200 dark:hover:border-slate-650 text-gray-600 dark:text-gray-400'}`}
                        style={{ borderColor: formData.invoiceFormat === 'A4' ? 'var(--primary-color)' : '' }}
                    >
                        <div className="flex w-full items-center justify-between">
                            <span className="font-bold text-base">{settings.language === 'sw' ? 'Karatasi Kubwa (A4 Standard)' : 'Standard Invoice Layout (A4)'}</span>
                            {formData.invoiceFormat === 'A4' && <Check className="w-5 h-5 text-primary" style={{ color: 'var(--primary-color)' }} />}
                        </div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 leading-normal">
                          {settings.language === 'sw' ? 'Muundo kamili wa ofisi kwa ajili ya karatasi kubwa za A4. Ni mzuri kwa ripoti na ankara rasmi za biashara.' : 'Official full-page layout for office PDF printers (A4 size). Perfect for official invoices with rich, clean margins.'}
                        </p>
                    </button>
                </div>
            </div>
        </div>

        {/* Payment Methods Sub-channels Setup */}
        <div className="bg-white dark:bg-slate-800 p-8 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-700">
             <div className="flex items-center space-x-3 mb-6">
                <div className="p-2 bg-gray-100 dark:bg-slate-700 rounded-lg">
                    <Store className="w-5 h-5 text-gray-600 dark:text-gray-300" />
                </div>
                <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                    {formData.language === 'sw' ? 'Chaneli na Mbinu za Malipo' : 'Payment Methods & Sub-channels'}
                </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                {/* Mobile Money Channels */}
                <div className="space-y-4">
                    <h3 className="font-bold text-gray-900 dark:text-white flex items-center text-sm">
                        <span className="w-2.5 h-2.5 bg-green-500 rounded-full mr-2"></span>
                        {formData.language === 'sw' ? 'Miamala ya Simu (Mobile Money)' : 'Mobile Money Channels'}
                    </h3>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                        {formData.language === 'sw' ? 'Ongeza au ondoa huduma za malipo ya simu kama Mpesa, Tigopesa, Halopesa, AirtelMoney.' : 'Manage sub-payment options for Mobile Money transactions.'}
                    </p>
                    <div className="flex flex-wrap gap-2 p-3 bg-gray-50 dark:bg-slate-900 rounded-xl min-h-[100px] border border-gray-100 dark:border-slate-800 items-start content-start">
                        {formData.mobilePaymentChannels.length === 0 ? (
                            <span className="text-xs text-gray-400 m-auto">{formData.language === 'sw' ? 'Hakuna chaneli iliyoongezwa bado' : 'No channels added yet.'}</span>
                        ) : (
                            formData.mobilePaymentChannels.map((channel) => (
                                <span key={channel} className="inline-flex items-center space-x-1 px-3 py-1.5 bg-blue-50 dark:bg-blue-900/40 text-blue-800 dark:text-blue-300 rounded-full text-xs font-bold border border-blue-100/30">
                                    <span>{channel}</span>
                                    <button 
                                        type="button"
                                        onClick={() => setFormData(prev => ({
                                            ...prev, 
                                            mobilePaymentChannels: (prev.mobilePaymentChannels || []).filter(c => c !== channel)
                                        }))}
                                        className="hover:text-red-500 p-0.5 ml-1 text-sm font-extrabold focus:outline-none"
                                    >
                                        &times;
                                    </button>
                                </span>
                            ))
                        )}
                    </div>
                    <div className="flex space-x-2">
                        <input 
                            type="text"
                            value={newMobileChannel}
                            onChange={(e) => setNewMobileChannel(e.target.value)}
                            placeholder={formData.language === 'sw' ? 'M-Pesa / Tigo Pesa nk.' : 'e.g. AirtelMoney'}
                            className="flex-1 px-3 py-2 bg-gray-50 dark:bg-slate-900 border dark:border-slate-700 rounded-xl text-xs dark:text-white focus:ring-1 focus:ring-primary outline-none"
                        />
                        <button
                            type="button"
                            onClick={() => {
                                const trimmed = newMobileChannel.trim();
                                if (trimmed && !formData.mobilePaymentChannels.includes(trimmed)) {
                                    setFormData(prev => ({
                                        ...prev,
                                        mobilePaymentChannels: [...(prev.mobilePaymentChannels || []), trimmed]
                                    }));
                                    setNewMobileChannel('');
                                }
                            }}
                            className="px-4 py-2 bg-gray-950 dark:bg-white text-white dark:text-gray-950 font-bold text-xs rounded-xl hover:brightness-90 transition-all shadow-sm"
                        >
                            {formData.language === 'sw' ? 'Ongeza' : 'Add'}
                        </button>
                    </div>
                </div>

                {/* Card Payment Providers */}
                <div className="space-y-4">
                    <h3 className="font-bold text-gray-900 dark:text-white flex items-center text-sm">
                        <span className="w-2.5 h-2.5 bg-blue-500 rounded-full mr-2"></span>
                        {formData.language === 'sw' ? 'Mabenki ya Kadi (Card Providers)' : 'Card Banking Providers'}
                    </h3>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                        {formData.language === 'sw' ? 'Ongeza au ondoa mabenki yanayokubalika kama CRDB, NMB, NBC.' : 'Manage active banking/card providers for transactions.'}
                    </p>
                    <div className="flex flex-wrap gap-2 p-3 bg-gray-50 dark:bg-slate-900 rounded-xl min-h-[100px] border border-gray-100 dark:border-slate-800 items-start content-start">
                        {formData.cardPaymentProviders.length === 0 ? (
                            <span className="text-xs text-gray-400 m-auto">{formData.language === 'sw' ? 'Hakuna benki iliyoongezwa bado' : 'No providers added yet.'}</span>
                        ) : (
                            formData.cardPaymentProviders.map((provider) => (
                                <span key={provider} className="inline-flex items-center space-x-1 px-3 py-1.5 bg-purple-50 dark:bg-purple-900/40 text-purple-800 dark:text-purple-300 rounded-full text-xs font-bold border border-purple-100/30">
                                    <span>{provider}</span>
                                    <button 
                                        type="button"
                                        onClick={() => setFormData(prev => ({
                                            ...prev, 
                                            cardPaymentProviders: (prev.cardPaymentProviders || []).filter(p => p !== provider)
                                        }))}
                                        className="hover:text-red-500 p-0.5 ml-1 text-sm font-extrabold focus:outline-none"
                                    >
                                        &times;
                                    </button>
                                </span>
                            ))
                        )}
                    </div>
                    <div className="flex space-x-2">
                        <input 
                            type="text"
                            value={newCardProvider}
                            onChange={(e) => setNewCardProvider(e.target.value)}
                            placeholder={formData.language === 'sw' ? 'NMB, CRDB nk.' : 'e.g. CRDB'}
                            className="flex-1 px-3 py-2 bg-gray-50 dark:bg-slate-900 border dark:border-slate-700 rounded-xl text-xs dark:text-white focus:ring-1 focus:ring-primary outline-none"
                        />
                        <button
                            type="button"
                            onClick={() => {
                                const trimmed = newCardProvider.trim();
                                if (trimmed && !formData.cardPaymentProviders.includes(trimmed)) {
                                    setFormData(prev => ({
                                        ...prev,
                                        cardPaymentProviders: [...(prev.cardPaymentProviders || []), trimmed]
                                    }));
                                    setNewCardProvider('');
                                }
                            }}
                            className="px-4 py-2 bg-gray-950 dark:bg-white text-white dark:text-gray-950 font-bold text-xs rounded-xl hover:brightness-90 transition-all shadow-sm"
                        >
                            {formData.language === 'sw' ? 'Ongeza' : 'Add'}
                        </button>
                    </div>
                </div>
            </div>
        </div>

        {/* Branding Section */}
        <div className="bg-white dark:bg-slate-800 p-8 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-700">
             <div className="flex items-center space-x-3 mb-6">
                <div className="p-2 bg-gray-100 dark:bg-slate-700 rounded-lg">
                    <Layout className="w-5 h-5 text-gray-600 dark:text-gray-300" />
                </div>
                <h2 className="text-xl font-bold text-gray-900 dark:text-white">Store Profile</h2>
            </div>

             <div className="flex flex-col md:flex-row items-start md:space-x-8 space-y-6 md:space-y-0">
                 {/* Logo Upload */}
                 <div className="shrink-0 w-full md:w-auto flex flex-col items-center md:items-start">
                     <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Company Logo</label>
                     <div 
                        onClick={() => fileInputRef.current?.click()}
                        className="w-32 h-32 bg-gray-50 dark:bg-slate-900 rounded-2xl border-2 border-dashed border-gray-300 dark:border-slate-700 flex flex-col items-center justify-center cursor-pointer hover:bg-gray-100 dark:hover:bg-slate-800 hover:border-primary transition-all group overflow-hidden"
                     >
                        {formData.logoUrl ? (
                             <img src={formData.logoUrl} alt="Logo" className="w-full h-full object-contain" />
                        ) : (
                             <>
                                <ImageIcon className="w-8 h-8 text-gray-300 group-hover:text-primary transition-colors" />
                                <span className="text-xs text-gray-400 mt-2 group-hover:text-gray-600">Upload</span>
                             </>
                        )}
                     </div>
                     <input type="file" ref={fileInputRef} className="hidden" accept="image/*" onChange={handleFileChange} />
                     <p className="text-[11px] text-gray-400 mt-1.5">JPG, PNG • Max 5MB (HD)</p>
                     {formData.logoUrl && (
                         <button 
                            type="button" 
                            onClick={() => setFormData({...formData, logoUrl: ''})}
                            className="mt-2 text-xs text-red-500 hover:underline"
                         >
                            Remove Logo
                         </button>
                     )}
                 </div>

                 {/* Inputs */}
                 <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-6 w-full">
                     <div className="col-span-2">
                        <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Company Name</label>
                        <input 
                            type="text" required 
                            className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none transition-all dark:text-white"
                            value={formData.storeName}
                            onChange={e => setFormData({...formData, storeName: e.target.value})}
                        />
                     </div>
                     <div>
                        <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Email Address</label>
                        <input 
                            type="email" 
                            className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none transition-all dark:text-white"
                            value={formData.storeEmail}
                            onChange={e => setFormData({...formData, storeEmail: e.target.value})}
                        />
                     </div>
                     <div>
                        <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Phone Number</label>
                        <input 
                            type="text" 
                            className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none transition-all dark:text-white"
                            value={formData.storePhone}
                            onChange={e => setFormData({...formData, storePhone: e.target.value})}
                        />
                     </div>
                     <div className="col-span-2">
                        <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                            {formData.language === 'sw' ? 'Aina ya Biashara' : 'Business Type'}
                        </label>
                        {isVendor ? (
                            <select
                                className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none transition-all dark:text-white font-bold"
                                value={formData.businessType}
                                onChange={e => setFormData({...formData, businessType: e.target.value as any})}
                            >
                                <option value="RETAIL">{formData.language === 'sw' ? 'Biashara ya Rejareja / Retail' : 'Retail / General Store'}</option>
                                <option value="RESTAURANT">{formData.language === 'sw' ? 'Hoteli / Mgahawa (Restaurant)' : 'Restaurant / Café'}</option>
                                <option value="PHARMACY">{formData.language === 'sw' ? 'Famasi / Duka la Dawa (Pharmacy)' : 'Pharmacy / Drugstore'}</option>
                                <option value="STATIONERY">{formData.language === 'sw' ? 'Duka la Vifaa vya Shule / Stationery' : 'Stationery / Office'}</option>
                                <option value="MICROFINANCE">{formData.language === 'sw' ? 'Taasisi ya Mikopo / Microfinance' : 'Microfinance / Loans'}</option>
                                <option value="CAR_WASH">{formData.language === 'sw' ? 'Kuosha Magari / Car Wash & Auto Care' : 'Car Wash & Auto Care'}</option>
                            </select>
                        ) : (
                            <div className="w-full px-4 py-3 bg-gray-100 dark:bg-slate-800/50 rounded-xl font-bold dark:text-gray-300 text-gray-700 flex items-center justify-between border border-gray-200 dark:border-slate-800">
                                <span>
                                    {formData.businessType === 'RETAIL' && (formData.language === 'sw' ? 'Biashara ya Rejareja / Retail' : 'Retail / General Store')}
                                    {formData.businessType === 'RESTAURANT' && (formData.language === 'sw' ? 'Hoteli / Mgahawa (Restaurant)' : 'Restaurant / Café')}
                                    {formData.businessType === 'PHARMACY' && (formData.language === 'sw' ? 'Famasi / Duka la Dawa (Pharmacy)' : 'Pharmacy / Drugstore')}
                                    {formData.businessType === 'STATIONERY' && (formData.language === 'sw' ? 'Duka la Vifaa vya Shule / Stationery' : 'Stationery / Office')}
                                    {formData.businessType === 'MICROFINANCE' && (formData.language === 'sw' ? 'Taasisi ya Mikopo / Microfinance' : 'Microfinance / Loans')}
                                    {formData.businessType === 'CAR_WASH' && (formData.language === 'sw' ? 'Kuosha Magari / Car Wash & Auto Care' : 'Car Wash & Auto Care')}
                                </span>
                                <span className="text-[10px] uppercase font-black px-2 py-0.5 bg-gray-200 dark:bg-slate-800 text-gray-500 dark:text-gray-400 rounded">
                                    {formData.language === 'sw' ? 'Soma Tu' : 'Read-Only'}
                                </span>
                            </div>
                        )}
                     </div>
                     {formData.businessType === 'PHARMACY' && (
                         <div className="col-span-2 bg-rose-50/50 dark:bg-rose-950/10 p-5 rounded-2xl border border-rose-100 dark:border-rose-900/30 space-y-3 animate-in fade-in slide-in-from-top-2">
                            <label className="block text-sm font-bold text-rose-800 dark:text-rose-300">
                                {formData.language === 'sw' ? 'Udhibiti wa Uuzaji wa Dawa za Prescription (Cheti)' : 'Prescription Validation Control'}
                            </label>
                            <p className="text-xs text-rose-700 dark:text-rose-400">
                                {formData.language === 'sw' 
                                    ? 'Chagua nini kitokee ikiwa mfamasia atauza dawa inayohitaji cheti bila kuthibitisha cheti cha daktari.' 
                                    : 'Control POS behavior when checkout contains products requiring prescription but no prescription details are verified.'}
                            </p>
                            <select
                                className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/50 rounded-xl focus:ring-2 focus:ring-rose-500 outline-none transition-all dark:text-white font-semibold"
                                value={formData.prescriptionMode}
                                onChange={e => setFormData({...formData, prescriptionMode: e.target.value as any})}
                            >
                                <option value="BLOCKED">
                                    {formData.language === 'sw' ? 'BLOCKED - Zuia kabisa mauzo hadi kuwe na cheti' : 'BLOCKED - Prevent sale completely without verified prescription'}
                                </option>
                                <option value="WARNING">
                                    {formData.language === 'sw' ? 'WARNING - Toa onyo la kuthibitisha lakini ruhusu kuendelea' : 'WARNING - Show alert warning but allow cashier to bypass'}
                                </option>
                                <option value="DISABLED">
                                    {formData.language === 'sw' ? 'DISABLE - Ruhusu uuzaji wa moja kwa moja bila onyo' : 'DISABLE - Allow immediate sale without any validation or warnings'}
                                </option>
                            </select>
                         </div>
                     )}
                     <div className="col-span-2">
                        <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Tax ID / TIN Number</label>
                        <input 
                            type="text" 
                            className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none transition-all font-mono dark:text-white"
                            value={formData.tinNumber}
                            onChange={e => setFormData({...formData, tinNumber: e.target.value})}
                            placeholder="e.g. 123-456-789"
                        />
                     </div>
                     <div className="col-span-2">
                        <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Business Address</label>
                        <textarea 
                            className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none transition-all resize-none dark:text-white"
                            rows={3}
                            value={formData.storeAddress}
                            onChange={e => setFormData({...formData, storeAddress: e.target.value})}
                        />
                     </div>
                 </div>
             </div>
        </div>

        {/* Multi-Store Branches Management Card */}
        <div className="bg-white dark:bg-slate-800 p-8 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-700">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
            <div className="flex items-center space-x-3">
              <div className="p-2.5 bg-teal-50 dark:bg-teal-950/40 text-teal-600 dark:text-teal-400 rounded-xl">
                <Building2 className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                  {formData.language === 'sw' ? 'Matawi ya Biashara (Branches)' : 'Business Branches / Multi-Store'}
                </h2>
                <p className="text-xs text-gray-400 dark:text-gray-500">
                  {formData.language === 'sw' 
                    ? 'Tengeneza na simamia matawi mengi ya biashara yako, gawanya stoo na fuatilia mauzo ya kila eneo.' 
                    : 'Manage multiple branches, locations, and track sales separately per store branch.'}
                </p>
              </div>
            </div>

            {!isBranchRestricted && (
            <button
              type="button"
              onClick={openBranchModal}
              className="px-4 py-2.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold shadow-md shadow-teal-600/20 flex items-center space-x-2 transition-all active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>{formData.language === 'sw' ? '+ Tengeneza Tawi Jipya' : '+ Add New Branch'}</span>
            </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {accessibleBranches.map(branch => {
              const isCurrent = branch.id === activeBranchId;
              return (
                <div
                  key={branch.id}
                  className={`p-4 rounded-2xl border transition-all ${
                    isCurrent
                      ? 'border-teal-500/80 bg-teal-50/40 dark:bg-teal-950/20 shadow-xs'
                      : 'border-gray-200/80 dark:border-slate-700/80 bg-gray-50/50 dark:bg-slate-900/30'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h4 className="font-bold text-sm text-gray-900 dark:text-white truncate">{branch.name}</h4>
                        {branch.isMain && (
                          <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-400">
                            HQ
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-mono text-gray-400 dark:text-gray-500">{branch.code}</span>
                    </div>

                    {isCurrent ? (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-500 text-white shrink-0">
                        Inatumika Sasa
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setActiveBranch(branch.id)}
                        className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-gray-200/80 hover:bg-teal-600 hover:text-white dark:bg-slate-800 text-gray-700 dark:text-gray-300 transition-colors shrink-0"
                      >
                        Chagua Hii
                      </button>
                    )}
                  </div>

                  <div className="space-y-1 text-xs text-gray-500 dark:text-gray-400 mt-3 pt-3 border-t border-gray-100 dark:border-slate-800">
                    <p className="flex items-center gap-1.5 truncate">
                      <MapPin className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                      <span className="truncate">{branch.address || 'Hakuna anwani'}</span>
                    </p>
                    {branch.phone && (
                      <p className="flex items-center gap-1.5">
                        <Smartphone className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                        <span>{branch.phone}</span>
                      </p>
                    )}
                    {branch.managerName && (
                      <p className="text-[11px] text-gray-400">
                        Meneja: <strong className="text-gray-700 dark:text-gray-300">{branch.managerName}</strong>
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* SMS Gateway Section */}
        <div className="bg-white dark:bg-slate-800 p-8 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-700">
             <div className="flex items-center space-x-3 mb-6">
                <div className="p-2 bg-gray-100 dark:bg-slate-700 rounded-lg">
                    <MessageSquare className="w-5 h-5 text-gray-600 dark:text-gray-300" />
                </div>
                <h2 className="text-xl font-bold text-gray-900 dark:text-white">WhatsApp/SMS Gateway</h2>
            </div>

            <div className="space-y-6">
                <div className="flex items-center justify-between bg-gray-50 dark:bg-slate-700/50 p-4 rounded-xl border border-gray-200 dark:border-slate-600">
                    <div>
                        <h3 className="font-bold text-gray-900 dark:text-white">Enable Integration</h3>
                        <p className="text-xs text-gray-500 dark:text-gray-400">Allow sending messages via WhatsApp or SMS</p>
                    </div>
                    <button 
                        type="button"
                        onClick={() => setFormData(prev => ({
                             ...prev, 
                             smsConfig: { 
                                 ...(prev.smsConfig || { provider: 'Twilio', apiKey: '', senderId: '', method: 'API' }), 
                                 enabled: !(prev.smsConfig?.enabled) 
                             }
                        }))}
                        className={`w-12 h-7 rounded-full transition-colors relative ${formData.smsConfig?.enabled ? 'bg-green-500' : 'bg-gray-300'}`}
                    >
                        <div className={`w-5 h-5 bg-white rounded-full shadow-sm absolute top-1 transition-all ${formData.smsConfig?.enabled ? 'left-6' : 'left-1'}`}></div>
                    </button>
                </div>

                {formData.smsConfig?.enabled && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 animate-in fade-in slide-in-from-top-2">
                        
                        {/* Method Selector */}
                        <div className="col-span-1 md:col-span-2">
                            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Sending Method</label>
                            <div className="flex space-x-4">
                                <button
                                    type="button"
                                    onClick={() => setFormData(prev => ({...prev, smsConfig: {...prev.smsConfig!, method: 'API'}}))}
                                    className={`flex-1 py-3 px-4 rounded-xl border-2 flex items-center justify-center space-x-2 transition-all ${formData.smsConfig?.method === 'API' ? 'border-primary bg-blue-50 dark:bg-blue-900/20 text-primary' : 'border-gray-200 dark:border-slate-700 text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-slate-800'}`}
                                >
                                    <Server className="w-5 h-5" />
                                    <span className="font-bold">Direct API</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setFormData(prev => ({...prev, smsConfig: {...prev.smsConfig!, method: 'LINK'}}))}
                                    className={`flex-1 py-3 px-4 rounded-xl border-2 flex items-center justify-center space-x-2 transition-all ${formData.smsConfig?.method === 'LINK' ? 'border-green-500 bg-green-50 dark:bg-green-900/20 text-green-600' : 'border-gray-200 dark:border-slate-700 text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-slate-800'}`}
                                >
                                    <ExternalLink className="w-5 h-5" />
                                    <span className="font-bold">WhatsApp Web/App</span>
                                </button>
                            </div>
                            <p className="text-xs text-gray-500 mt-2 ml-1">
                                {formData.smsConfig?.method === 'API' 
                                    ? "Sends messages silently in the background using a gateway (e.g., Twilio). Requires paid API account." 
                                    : "Opens WhatsApp Web or App on this device to send the message manually. Free, but requires user interaction."}
                            </p>
                        </div>

                        {/* API Config Fields - Only if Method is API */}
                        
                        {formData.smsConfig?.method === 'API' && (
                            <>
                                <div>
                                    <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Provider</label>
                                    <select
                                        className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none transition-all appearance-none dark:text-white"
                                        value={formData.smsConfig.provider}
                                        onChange={e => setFormData(prev => ({...prev, smsConfig: {...prev.smsConfig!, provider: e.target.value}}))}
                                    >
                                        <option value="Twilio">Twilio</option>
                                        <option value="AfricasTalking">Africa's Talking</option>
                                        <option value="NextSMS">NextSMS</option>
                                        <option value="Custom">Custom Gateway</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Sender ID / Phone</label>
                                    <input 
                                        type="text" 
                                        className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none transition-all dark:text-white"
                                        value={formData.smsConfig.senderId}
                                        onChange={e => setFormData(prev => ({...prev, smsConfig: {...prev.smsConfig!, senderId: e.target.value}}))}
                                        placeholder="e.g. +14155238886"
                                    />
                                </div>
                                <div className="col-span-1 md:col-span-2">
                                    <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">API Key / Auth Token</label>
                                    <input 
                                        type="password" 
                                        className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none transition-all font-mono dark:text-white"
                                        value={formData.smsConfig.apiKey}
                                        onChange={e => setFormData(prev => ({...prev, smsConfig: {...prev.smsConfig!, apiKey: e.target.value}}))}
                                        placeholder="Enter your API Key (e.g. SID:Token)"
                                    />
                                </div>
                            </>
                        )}
                        
                        {/* Auto-SMS Rules */}
                        <div className="col-span-1 md:col-span-2 mt-4 pt-4 border-t border-gray-100 dark:border-slate-700">
                            <h4 className="text-sm font-black text-gray-900 dark:text-white mb-4">Auto-SMS Rules</h4>
                            
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                {/* Auto Thank You SMS */}
                                <div className="p-4 bg-gray-50 dark:bg-slate-900 rounded-xl border border-gray-200 dark:border-slate-700">
                                    <div className="flex justify-between items-center mb-2">
                                        <label className="font-semibold text-gray-800 dark:text-gray-200">Auto Thank You SMS</label>
                                        <input 
                                            type="checkbox"
                                            className="w-5 h-5 accent-blue-500 rounded"
                                            checked={formData.smsConfig?.autoCongrats || false}
                                            onChange={(e) => setFormData(prev => ({...prev, smsConfig: {...prev.smsConfig!, autoCongrats: e.target.checked}}))}
                                        />
                                    </div>
                                    <p className="text-xs text-gray-500">Automatically sends a "Thank you" SMS when a customer pays their bill.</p>
                                </div>

                                {/* Auto Reminder SMS */}
                                <div className="p-4 bg-gray-50 dark:bg-slate-900 rounded-xl border border-gray-200 dark:border-slate-700">
                                    <label className="font-semibold text-gray-800 dark:text-gray-200 block mb-2">Auto Reminder SMS</label>
                                    <select
                                        className="w-full p-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg text-sm"
                                        value={formData.smsConfig?.autoReminderDays || 0}
                                        onChange={(e) => setFormData(prev => ({...prev, smsConfig: {...prev.smsConfig!, autoReminderDays: parseInt(e.target.value, 10)}}))}
                                    >
                                        <option value={0}>Disabled</option>
                                        <option value={2}>After 2 Days</option>
                                        <option value={3}>After 3 Days</option>
                                        <option value={5}>After 5 Days</option>
                                        <option value={7}>After 7 Days</option>
                                        <option value={14}>After 14 Days</option>
                                    </select>
                                    <p className="text-xs text-gray-500 mt-2">Send a reminder to customers who haven't returned in this many days.</p>
                                </div>
                                
                                {/* Auto Offer (Top Performers) */}
                                <div className="p-4 bg-gray-50 dark:bg-slate-900 rounded-xl border border-gray-200 dark:border-slate-700 col-span-1 md:col-span-2">
                                    <label className="font-semibold text-gray-800 dark:text-gray-200 block mb-2">Auto Offers (Top Customers)</label>
                                    <div className="flex items-center space-x-2">
                                        <span className="text-sm text-gray-600 dark:text-gray-400">Send offers to Top</span>
                                        <input
                                            type="number"
                                            min="0"
                                            className="w-20 p-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg text-sm text-center"
                                            value={formData.smsConfig?.autoOfferTopCount || 0}
                                            onChange={(e) => setFormData(prev => ({...prev, smsConfig: {...prev.smsConfig!, autoOfferTopCount: parseInt(e.target.value, 10) || 0}}))}
                                        />
                                        <span className="text-sm text-gray-600 dark:text-gray-400">Customers (0 = Disabled)</span>
                                    </div>
                                    <p className="text-xs text-gray-500 mt-2">Automatically send a special offer SMS when they become a top performer.</p>
                                </div>
                            </div>
                        </div>

                    </div>
                )}
            </div>
        </div>
        
        {/* Email Gateway Section */}
        <div className="bg-white dark:bg-slate-800 p-8 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-700">
             <div className="flex items-center space-x-3 mb-6">
                <div className="p-2 bg-gray-100 dark:bg-slate-700 rounded-lg">
                    <Mail className="w-5 h-5 text-gray-600 dark:text-gray-300" />
                </div>
                <h2 className="text-xl font-bold text-gray-900 dark:text-white">Email Server Configuration</h2>
            </div>

            <div className="space-y-6">
                <div className="flex items-center justify-between bg-gray-50 dark:bg-slate-700/50 p-4 rounded-xl border border-gray-200 dark:border-slate-600">
                    <div>
                        <h3 className="font-bold text-gray-900 dark:text-white">Enable Email Reports</h3>
                        <p className="text-xs text-gray-500 dark:text-gray-400">Allow system to send reports via SMTP or API</p>
                    </div>
                    <button 
                        type="button"
                        onClick={() => setFormData(prev => ({
                             ...prev, 
                             emailConfig: { 
                                 ...(prev.emailConfig || { provider: 'SMTP', fromEmail: '', fromName: '' }), 
                                 enabled: !(prev.emailConfig?.enabled) 
                             }
                        }))}
                        className={`w-12 h-7 rounded-full transition-colors relative ${formData.emailConfig?.enabled ? 'bg-green-500' : 'bg-gray-300'}`}
                    >
                        <div className={`w-5 h-5 bg-white rounded-full shadow-sm absolute top-1 transition-all ${formData.emailConfig?.enabled ? 'left-6' : 'left-1'}`}></div>
                    </button>
                </div>

                {formData.emailConfig?.enabled && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 animate-in fade-in slide-in-from-top-2">
                        <div>
                            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Provider / Type</label>
                            <select
                                className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none transition-all appearance-none dark:text-white"
                                value={formData.emailConfig.provider}
                                onChange={e => setFormData(prev => ({...prev, emailConfig: {...prev.emailConfig!, provider: e.target.value as any}}))}
                            >
                                <option value="SMTP">Standard SMTP</option>
                                <option value="Gmail">Gmail</option>
                                <option value="EmailJS">EmailJS</option>
                                <option value="SendGrid">SendGrid API</option>
                            </select>
                        </div>

                        {/* Standard SMTP Fields */}
                        {(formData.emailConfig.provider !== 'EmailJS') && (
                            <>
                                <div>
                                    <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Host</label>
                                    <input 
                                        type="text" 
                                        className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none transition-all dark:text-white"
                                        value={formData.emailConfig.host || ''}
                                        onChange={e => setFormData(prev => ({...prev, emailConfig: {...prev.emailConfig!, host: e.target.value}}))}
                                        placeholder="smtp.example.com"
                                    />
                                </div>

                                <div>
                                    <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Port</label>
                                    <input 
                                        type="text" 
                                        className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none transition-all dark:text-white"
                                        value={formData.emailConfig.port || ''}
                                        onChange={e => setFormData(prev => ({...prev, emailConfig: {...prev.emailConfig!, port: e.target.value}}))}
                                        placeholder="587"
                                    />
                                </div>

                                <div>
                                    <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">User / API User</label>
                                    <input 
                                        type="text" 
                                        className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none transition-all dark:text-white"
                                        value={formData.emailConfig.user || ''}
                                        onChange={e => setFormData(prev => ({...prev, emailConfig: {...prev.emailConfig!, user: e.target.value}}))}
                                        placeholder="user@example.com"
                                    />
                                </div>

                                <div>
                                    <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Password / API Key</label>
                                    <input 
                                        type="password" 
                                        className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none transition-all font-mono dark:text-white"
                                        value={formData.emailConfig.password || ''}
                                        onChange={e => setFormData(prev => ({...prev, emailConfig: {...prev.emailConfig!, password: e.target.value}}))}
                                        placeholder="******"
                                    />
                                </div>
                            </>
                        )}

                        {/* EmailJS Specific Fields */}
                        {formData.emailConfig.provider === 'EmailJS' && (
                            <>
                                <div>
                                    <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Service ID</label>
                                    <input 
                                        type="text" 
                                        className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none transition-all dark:text-white"
                                        value={formData.emailConfig.serviceId || ''}
                                        onChange={e => setFormData(prev => ({...prev, emailConfig: {...prev.emailConfig!, serviceId: e.target.value}}))}
                                        placeholder="service_xxxxx"
                                    />
                                </div>
                                <div>
                                    <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Template ID</label>
                                    <input 
                                        type="text" 
                                        className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none transition-all dark:text-white"
                                        value={formData.emailConfig.templateId || ''}
                                        onChange={e => setFormData(prev => ({...prev, emailConfig: {...prev.emailConfig!, templateId: e.target.value}}))}
                                        placeholder="template_xxxxx"
                                    />
                                </div>
                                <div>
                                    <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Public Key (User ID)</label>
                                    <input 
                                        type="text" 
                                        className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none transition-all dark:text-white"
                                        value={formData.emailConfig.publicKey || ''}
                                        onChange={e => setFormData(prev => ({...prev, emailConfig: {...prev.emailConfig!, publicKey: e.target.value}}))}
                                        placeholder="user_xxxxx"
                                    />
                                </div>
                                <div>
                                    <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Private Key (Access Token)</label>
                                    <input 
                                        type="password" 
                                        className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none transition-all font-mono dark:text-white"
                                        value={formData.emailConfig.privateKey || ''}
                                        onChange={e => setFormData(prev => ({...prev, emailConfig: {...prev.emailConfig!, privateKey: e.target.value}}))}
                                        placeholder={formData.emailConfig.hasPrivateKey ? '•••••••• (Saved on server)' : 'EmailJS Private Key'}
                                    />
                                </div>
                                <div className="col-span-1 md:col-span-2 bg-blue-50 dark:bg-blue-900/20 border border-blue-100 dark:border-blue-900/30 p-4 rounded-xl flex items-start space-x-3">
                                    <Info className="w-5 h-5 text-blue-500 shrink-0 mt-0.5" />
                                    <div className="text-sm text-blue-800 dark:text-blue-300">
                                        <p className="font-bold mb-1">Configuration Tip:</p>
                                        <p className="leading-relaxed">
                                            In your EmailJS dashboard, ensure your template uses the variable <code className="bg-blue-100 dark:bg-blue-800 px-1 py-0.5 rounded font-mono font-bold text-blue-900 dark:text-blue-200">{`{{{message}}}`}</code> (with triple curly braces) to render the report correctly. 
                                            <br/>If you see a verification code instead, you are likely using a default template.
                                        </p>
                                    </div>
                                </div>
                            </>
                        )}

                        <div className="col-span-1 md:col-span-2">
                            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">From Email</label>
                            <input 
                                type="email" 
                                className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none transition-all dark:text-white"
                                value={formData.emailConfig.fromEmail}
                                onChange={e => setFormData(prev => ({...prev, emailConfig: {...prev.emailConfig!, fromEmail: e.target.value}}))}
                                placeholder="no-reply@store.com"
                            />
                        </div>
                        
                        <div className="col-span-1 md:col-span-2">
                            <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">From Name</label>
                            <input 
                                type="text" 
                                className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none transition-all dark:text-white"
                                value={formData.emailConfig.fromName}
                                onChange={e => setFormData(prev => ({...prev, emailConfig: {...prev.emailConfig!, fromName: e.target.value}}))}
                                placeholder="My Store POS"
                            />
                        </div>
                    </div>
                )}
            </div>
        </div>

        {/* Automation Section (Reports & Backups) */}
        <div className="bg-white dark:bg-slate-800 p-8 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-700">
             <div className="flex items-center space-x-3 mb-6">
                <div className="p-2 bg-gray-100 dark:bg-slate-700 rounded-lg">
                    <RotateCw className="w-5 h-5 text-gray-600 dark:text-gray-300" />
                </div>
                <h2 className="text-xl font-bold text-gray-900 dark:text-white">Email Automation</h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                {/* Automated Reports */}
                <div className="space-y-4">
                    <div className="flex items-center justify-between">
                        <h3 className="font-bold text-gray-900 dark:text-white flex items-center"><History className="w-4 h-4 mr-2" /> Daily Reports</h3>
                        <button 
                            type="button"
                            onClick={() => setFormData(prev => ({ ...prev, automatedReport: { ...prev.automatedReport!, enabled: !prev.automatedReport!.enabled } }))}
                            className={`w-10 h-6 rounded-full transition-colors relative ${formData.automatedReport!.enabled ? 'bg-primary' : 'bg-gray-300'}`}
                        >
                            <div className={`w-4 h-4 bg-white rounded-full shadow-sm absolute top-1 transition-all ${formData.automatedReport!.enabled ? 'left-5' : 'left-1'}`}></div>
                        </button>
                    </div>
                    <div className={`space-y-3 ${formData.automatedReport!.enabled ? 'opacity-100' : 'opacity-50 pointer-events-none'}`}>
                        <div>
                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Interval</label>
                            <select 
                                className="w-full px-3 py-2 bg-gray-50 dark:bg-slate-900 border dark:border-slate-700 rounded-lg text-sm dark:text-white"
                                value={formData.automatedReport!.interval}
                                onChange={e => setFormData(prev => ({ ...prev, automatedReport: { ...prev.automatedReport!, interval: e.target.value as ReportInterval } }))}
                            >
                                <option value="6h">Every 6 Hours</option>
                                <option value="12h">Every 12 Hours</option>
                                <option value="24h">Every 24 Hours</option>
                                <option value="7d">Every 7 Days</option>
                                <option value="30d">Every 30 Days</option>
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Recipient Email</label>
                            <input 
                                type="email"
                                className="w-full px-3 py-2 bg-gray-50 dark:bg-slate-900 border dark:border-slate-700 rounded-lg text-sm dark:text-white"
                                value={formData.automatedReport!.recipient}
                                onChange={e => setFormData(prev => ({ ...prev, automatedReport: { ...prev.automatedReport!, recipient: e.target.value } }))}
                                placeholder="reports@store.com"
                            />
                        </div>
                    </div>
                </div>

                {/* NEW: Automated Backups */}
                <div className="space-y-4">
                    <div className="flex items-center justify-between">
                        <h3 className="font-bold text-gray-900 dark:text-white flex items-center"><FileArchive className="w-4 h-4 mr-2" /> Email Backup</h3>
                        <button 
                            type="button"
                            onClick={() => setFormData(prev => ({ ...prev, automatedBackup: { ...prev.automatedBackup!, enabled: !prev.automatedBackup!.enabled } }))}
                            className={`w-10 h-6 rounded-full transition-colors relative ${formData.automatedBackup!.enabled ? 'bg-primary' : 'bg-gray-300'}`}
                        >
                            <div className={`w-4 h-4 bg-white rounded-full shadow-sm absolute top-1 transition-all ${formData.automatedBackup!.enabled ? 'left-5' : 'left-1'}`}></div>
                        </button>
                    </div>
                    <div className={`space-y-3 ${formData.automatedBackup!.enabled ? 'opacity-100' : 'opacity-50 pointer-events-none'}`}>
                        <div>
                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Interval</label>
                            <select 
                                className="w-full px-3 py-2 bg-gray-50 dark:bg-slate-900 border dark:border-slate-700 rounded-lg text-sm dark:text-white"
                                value={formData.automatedBackup!.interval}
                                onChange={e => setFormData(prev => ({ ...prev, automatedBackup: { ...prev.automatedBackup!, interval: e.target.value as ReportInterval } }))}
                            >
                                <option value="6h">Every 6 Hours</option>
                                <option value="12h">Every 12 Hours</option>
                                <option value="24h">Every 24 Hours</option>
                                <option value="7d">Every 7 Days</option>
                                <option value="30d">Every 30 Days</option>
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Backup Recipient</label>
                            <input 
                                type="email"
                                className="w-full px-3 py-2 bg-gray-50 dark:bg-slate-900 border dark:border-slate-700 rounded-lg text-sm dark:text-white"
                                value={formData.automatedBackup!.recipient}
                                onChange={e => setFormData(prev => ({ ...prev, automatedBackup: { ...prev.automatedBackup!, recipient: e.target.value } }))}
                                placeholder="backup@secure.com"
                            />
                        </div>
                    </div>
                </div>
            </div>
            <div className="mt-6 p-4 bg-blue-50 dark:bg-blue-900/20 rounded-xl flex items-start space-x-3">
                <Info className="w-5 h-5 text-blue-500 shrink-0 mt-0.5" />
                <p className="text-xs text-blue-800 dark:text-blue-300">
                    Automations run periodically while the application is open. Ensure your email gateway is correctly configured for these features to work.
                </p>
            </div>
        </div>

        {/* Primary MySQL XAMPP Database Section */}
        <MySQLDatabaseManager />

        {/* SSL & HTTPS Localhost Security Section */}
        <SSLManager />

        {/* VPS Cloud Deployment Section (Vendor-Only) */}
        {isVendor && <VPSDeploymentGuide />}

        {/* Backup & Restore Section */}
        <div className="bg-white dark:bg-slate-800 p-8 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-700">
             <div className="flex items-center space-x-3 mb-6">
                <div className="p-2 bg-gray-100 dark:bg-slate-700 rounded-lg">
                    <Database className="w-5 h-5 text-gray-600 dark:text-gray-300" />
                </div>
                <h2 className="text-xl font-bold text-gray-900 dark:text-white">Data Management</h2>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="p-6 bg-blue-50 dark:bg-blue-900/20 border border-blue-100 dark:border-blue-900/30 rounded-2xl">
                    <h3 className="font-bold text-gray-900 dark:text-white mb-2">Export Data</h3>
                    <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">Download a full system backup containing all products, sales, customers, and settings.</p>
                    <button 
                        type="button"
                        onClick={() => exportSystemData(false)}
                        className="flex items-center space-x-2 bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 rounded-xl font-bold transition-colors text-sm"
                    >
                        <Download className="w-4 h-4" />
                        <span>Download Backup</span>
                    </button>
                </div>

                <div className="p-6 bg-orange-50 dark:bg-orange-900/20 border border-orange-100 dark:border-orange-900/30 rounded-2xl">
                    <div className="flex items-center space-x-2 mb-2">
                         <h3 className="font-bold text-gray-900 dark:text-white">Restore Data</h3>
                         <AlertTriangle className="w-4 h-4 text-orange-500" />
                    </div>
                    <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">Upload a previous backup file. <span className="font-bold">Warning:</span> This will overwrite all current data.</p>
                    <input 
                        type="file" 
                        ref={backupInputRef} 
                        className="hidden" 
                        accept=".json" 
                        onChange={handleBackupRestore}
                    />
                    <button 
                        type="button"
                        onClick={() => backupInputRef.current?.click()}
                        className="flex items-center space-x-2 bg-white dark:bg-slate-700 border border-gray-300 dark:border-slate-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-600 px-5 py-2.5 rounded-xl font-bold transition-colors text-sm"
                    >
                        <Upload className="w-4 h-4" />
                        <span>Upload File</span>
                    </button>
                </div>
            </div>

            {/* Auto Backup Configuration */}
            <div className="mt-6 pt-6 border-t border-gray-100 dark:border-slate-700">
                <div className="flex flex-col md:flex-row items-center justify-between bg-gray-50 dark:bg-slate-700/50 p-4 rounded-xl border border-gray-200 dark:border-slate-600">
                    <div className="flex items-center space-x-3 mb-4 md:mb-0">
                        <History className="w-5 h-5 text-gray-500 dark:text-gray-400" />
                        <div>
                            <h3 className="font-bold text-gray-900 dark:text-white">Automatic Local Backup Frequency</h3>
                            <p className="text-xs text-gray-500 dark:text-gray-400">Automatically download a backup file periodically to this device.</p>
                        </div>
                    </div>
                    <div className="relative">
                        <select 
                            className="appearance-none bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 text-gray-700 dark:text-gray-300 py-2 pl-4 pr-8 rounded-lg font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                            value={formData.autoBackupInterval}
                            onChange={(e) => setFormData({...formData, autoBackupInterval: parseInt(e.target.value)})}
                        >
                            <option value={0}>Disabled</option>
                            <option value={15}>Every 15 Minutes</option>
                            <option value={30}>Every 30 Minutes</option>
                            <option value={60}>Every Hour</option>
                            <option value={240}>Every 4 Hours</option>
                        </select>
                        <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-gray-700 dark:text-gray-400">
                            <svg className="fill-current h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z"/></svg>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        {/* Microfinance Settings (Only if Business Type is MICROFINANCE) */}
        {formData.businessType === 'MICROFINANCE' && (
          <div className="bg-white dark:bg-slate-800 p-8 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-700">
               <div className="flex items-center space-x-3 mb-6">
                  <div className="p-2 bg-emerald-50 dark:bg-emerald-950/50 rounded-lg">
                      <AlertTriangle className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                    {formData.language === 'sw' ? 'Mipangilio ya Vikoba & Mikopo' : 'Microfinance & Loan Settings'}
                  </h2>
              </div>

              <div className="space-y-6">
                  {/* Enable Penalty Toggle */}
                  <div className="flex items-center justify-between bg-gray-50 dark:bg-slate-700/50 p-4 rounded-xl border border-gray-200 dark:border-slate-600">
                      <div>
                          <h3 className="font-bold text-gray-900 dark:text-white">
                            {formData.language === 'sw' ? 'Toza Faini ya Kuchelewa' : 'Enable Late Payment Penalty'}
                          </h3>
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            {formData.language === 'sw' 
                              ? 'Washa kutoza asilimia ya adhabu/penati kwa marejesho yaliyochelewa kulipwa' 
                              : 'Automatically calculate and apply penalty fees for overdue repayments'}
                          </p>
                      </div>
                      <button 
                          type="button"
                          onClick={() => setFormData(prev => ({
                               ...prev, 
                               enableLoanPenalty: !prev.enableLoanPenalty
                          }))}
                          className={`w-12 h-7 rounded-full transition-colors relative ${formData.enableLoanPenalty ? 'bg-emerald-500' : 'bg-gray-300'}`}
                      >
                          <div className={`w-5 h-5 bg-white rounded-full shadow-sm absolute top-1 transition-all ${formData.enableLoanPenalty ? 'left-6' : 'left-1'}`}></div>
                      </button>
                  </div>

                  {/* Penalty Rate Field */}
                  {formData.enableLoanPenalty && (
                      <div className="p-4 bg-emerald-50/50 dark:bg-emerald-950/10 rounded-xl border border-emerald-100 dark:border-emerald-900/30 grid grid-cols-1 md:grid-cols-2 gap-6 animate-in fade-in slide-in-from-top-2">
                          <div>
                              <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                                {formData.language === 'sw' ? 'Asilimia ya Penati (%)' : 'Penalty Rate Percentage (%)'}
                              </label>
                              <div className="relative">
                                  <input 
                                      type="number" 
                                      min="0" 
                                      max="100"
                                      className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none transition-all dark:text-white font-bold"
                                      value={formData.loanPenaltyRate}
                                      onChange={e => setFormData({...formData, loanPenaltyRate: parseFloat(e.target.value) || 0})}
                                  />
                                  <div className="absolute inset-y-0 right-0 flex items-center pr-4 pointer-events-none text-gray-400 font-bold">%</div>
                              </div>
                              <p className="text-xs text-gray-500 mt-2 ml-1">
                                  {formData.language === 'sw' 
                                      ? "Kiwango cha penati kitakachoongezwa kwenye kiasi kilichochelewa kurejeshwa." 
                                      : "The percentage added to the repayment amount if a client delays their scheduled payment."}
                              </p>
                          </div>
                      </div>
                  )}

                  {/* Total Loan Capital Field */}
                  <div className="p-4 bg-gray-50 dark:bg-slate-700/50 rounded-xl border border-gray-200 dark:border-slate-600 grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div>
                          <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                            {formData.language === 'sw' ? 'Kiwango cha Mtaji wa Mikopo (TSh)' : 'Total Loanable Capital (TSh)'}
                          </label>
                          <div className="relative">
                              <input 
                                  type="number" 
                                  min="0"
                                  className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none transition-all dark:text-white font-bold"
                                  value={formData.loanCapital ?? 10000000}
                                  onChange={e => setFormData({...formData, loanCapital: parseFloat(e.target.value) || 0})}
                              />
                              <div className="absolute inset-y-0 right-0 flex items-center pr-4 pointer-events-none text-gray-400 font-bold">TSh</div>
                          </div>
                          <p className="text-xs text-gray-500 mt-2 ml-1">
                              {formData.language === 'sw' 
                                  ? "Kiasi cha jumla cha mtaji uliotengwa kwa ajili ya mikopo ya wateja." 
                                  : "The total amount of capital allocated for customer microfinance loans."}
                          </p>
                      </div>
                  </div>
              </div>
          </div>
        )}

        {/* Pharmacy Settings (Only if Business Type is PHARMACY) */}
        {formData.businessType === 'PHARMACY' && (
          <div className="bg-white dark:bg-slate-800 p-8 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-700">
               <div className="flex items-center space-x-3 mb-6">
                  <div className="p-2 bg-blue-50 dark:bg-blue-950/50 rounded-lg">
                      <FileText className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                  </div>
                  <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                    {formData.language === 'sw' ? 'Mipangilio ya Famasi & Dawa' : 'Pharmacy & Medicine Settings'}
                  </h2>
              </div>

              <div className="space-y-6">
                  {/* Prescription Control Mode */}
                  <div>
                      <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                        {formData.language === 'sw' ? 'Uthibitishaji wa Cheti cha Daktari (Prescription Mode)' : 'Prescription Verification Mode'}
                      </label>
                      <select 
                          className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none transition-all dark:text-white font-bold"
                          value={formData.prescriptionMode}
                          onChange={(e) => setFormData({...formData, prescriptionMode: e.target.value as any})}
                      >
                          <option value="DISABLED">
                              {formData.language === 'sw' ? 'Zima Uhakiki (Disabled)' : 'Disable Verification (No requirements)'}
                          </option>
                          <option value="WARNING">
                              {formData.language === 'sw' ? 'Toa Onyo tu (Warning)' : 'Warn Only (Warn cashier, but allow proceed)'}
                          </option>
                          <option value="BLOCKED">
                              {formData.language === 'sw' ? 'Zuia Mauzo bila Cheti (Blocked)' : 'Block Sales (Strictly block sale if no prescription details)'}
                          </option>
                      </select>
                      <p className="text-xs text-gray-500 mt-2 ml-1">
                          {formData.language === 'sw' 
                              ? "Chagua jinsi mfumo unapaswa kufanya kazi ikiwa dawa inayohitaji cheti inauzwa bila cheti cha daktari." 
                              : "Choose how the system behaves if a drug that requires a prescription is sold without doctor prescription details."}
                      </p>
                  </div>
              </div>
          </div>
        )}

        {/* Car Wash Settings (Only if Business Type is CAR_WASH) */}
        {formData.businessType === 'CAR_WASH' && (
          <div className="bg-white dark:bg-slate-800 p-8 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-700 animate-in fade-in slide-in-from-top-2">
               <div className="flex items-center space-x-3 mb-6">
                  <div className="p-2 bg-cyan-50 dark:bg-cyan-950/50 rounded-lg text-cyan-600 dark:text-cyan-400">
                      <Car className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
                      <span>{formData.language === 'sw' ? 'Mipangilio ya Kuosha Magari (Car Wash)' : 'Car Wash & Auto Spa Settings'}</span>
                      <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-cyan-100 dark:bg-cyan-900/40 text-cyan-700 dark:text-cyan-300">
                        {formData.language === 'sw' ? 'Maalum' : 'Specialized'}
                      </span>
                    </h2>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {formData.language === 'sw' ? 'Sanidi asilimia ya vijana wanaoosha, idadi ya vituo (bays), na namba za usajili za magari.' : 'Configure washer commission rate, number of wash bays, and plate number tracking.'}
                    </p>
                  </div>
              </div>

              <div className="space-y-6">
                  {/* Require Plate Number */}
                  <div className="flex items-center justify-between bg-gray-50 dark:bg-slate-700/50 p-4 rounded-xl border border-gray-200 dark:border-slate-600">
                      <div>
                          <h3 className="font-bold text-gray-900 dark:text-white">
                            {formData.language === 'sw' ? 'Lazimisha Namba ya Usajili wa Gari (Plate Number)' : 'Require Vehicle Plate Number in POS'}
                          </h3>
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            {formData.language === 'sw' 
                              ? 'Muoshaji au mtunza fedha anapaswa kuingiza namba ya gari (mf. T 123 ABC) kabla ya kupokea malipo' 
                              : 'Cashier must provide vehicle registration plate number (e.g. T 123 ABC) before processing payment'}
                          </p>
                      </div>
                      <button 
                          type="button"
                          onClick={() => setFormData(prev => ({
                               ...prev, 
                               carWashRequirePlateNumber: !prev.carWashRequirePlateNumber
                          }))}
                          className={`w-12 h-7 rounded-full transition-colors relative ${formData.carWashRequirePlateNumber ? 'bg-cyan-600' : 'bg-gray-300 dark:bg-slate-600'}`}
                      >
                          <div className={`w-5 h-5 bg-white rounded-full shadow-sm absolute top-1 transition-all ${formData.carWashRequirePlateNumber ? 'left-6' : 'left-1'}`}></div>
                      </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      {/* Default Washer Commission Rate */}
                      <div className="p-4 bg-gray-50 dark:bg-slate-700/50 rounded-xl border border-gray-200 dark:border-slate-600">
                          <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                            {formData.language === 'sw' ? 'Gawio / Kamisheni ya Muoshaji (%)' : 'Default Washer Commission Rate (%)'}
                          </label>
                          <div className="relative">
                              <input 
                                  type="number" 
                                  min="0" 
                                  max="100"
                                  className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-cyan-500 outline-none transition-all dark:text-white font-bold"
                                  value={formData.carWashDefaultCommissionRate}
                                  onChange={e => setFormData({...formData, carWashDefaultCommissionRate: parseFloat(e.target.value) || 0})}
                              />
                              <div className="absolute inset-y-0 right-0 flex items-center pr-4 pointer-events-none text-gray-400 font-bold">%</div>
                          </div>
                          <p className="text-xs text-gray-500 mt-2">
                              {formData.language === 'sw' 
                                  ? "Kiwango cha kawaida cha asilimia anayolipwa kijana wa kuosha kwa kila gari analoosha." 
                                  : "Standard commission percentage automatically credited to the washer per job."}
                          </p>
                      </div>

                      {/* Number of Wash Bays */}
                      <div className="p-4 bg-gray-50 dark:bg-slate-700/50 rounded-xl border border-gray-200 dark:border-slate-600">
                          <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                            {formData.language === 'sw' ? 'Idadi ya Vituo vya Kuoshea (Wash Bays)' : 'Total Number of Wash Bays / Stations'}
                          </label>
                          <input 
                              type="number" 
                              min="1" 
                              max="20"
                              className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-cyan-500 outline-none transition-all dark:text-white font-bold"
                              value={formData.carWashBaysCount}
                              onChange={e => setFormData({...formData, carWashBaysCount: parseInt(e.target.value, 10) || 1})}
                          />
                          <p className="text-xs text-gray-500 mt-2">
                              {formData.language === 'sw' 
                                  ? "Idadi ya maeneo/njia ambapo magari yanaweza kuoshwa kwa pamoja (Bay 1, Bay 2, n.k)." 
                                  : "Number of active vehicle parking slots/lanes designated for washing simultaneously."}
                          </p>
                      </div>
                  </div>

                  {/* Wash Bays Management */}
                  <div className="p-5 bg-gray-50 dark:bg-slate-700/50 rounded-2xl border border-gray-200 dark:border-slate-600 space-y-4">
                      <div className="flex items-center justify-between">
                          <div>
                              <h4 className="font-bold text-sm text-gray-900 dark:text-white flex items-center gap-2">
                                  <Sparkles className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                                  <span>{formData.language === 'sw' ? 'Vituo vya Kuoshea (Wash Bays / Stations)' : 'Configured Wash Bays / Stations'}</span>
                              </h4>
                              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                                  {formData.language === 'sw' 
                                      ? 'Orodha ya vituo na maeneo ya kuoshea magari (unaweza kuongeza vituo vipya kama Bay 5, VIP Bay, Ramp 1, n.k).' 
                                      : 'List of active bays/stations selectable on the POS counter (customizable names e.g. Bay 5, VIP Bay, etc.).'}
                              </p>
                          </div>
                          <span className="px-2.5 py-1 bg-cyan-100 dark:bg-cyan-950/60 text-cyan-800 dark:text-cyan-300 rounded-lg text-xs font-black">
                              {(formData.carWashBays || ['Bay 1', 'Bay 2', 'Bay 3', 'Bay 4']).length} {formData.language === 'sw' ? 'Vituo' : 'Bays'}
                          </span>
                      </div>

                      {/* Bays badges list */}
                      <div className="flex flex-wrap gap-2">
                          {(formData.carWashBays && formData.carWashBays.length > 0
                              ? formData.carWashBays
                              : Array.from({ length: formData.carWashBaysCount || 4 }, (_, i) => `Bay ${i + 1}`)
                          ).map((bayName) => (
                              <div 
                                  key={bayName}
                                  className="px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border shadow-xs bg-white dark:bg-slate-800 text-cyan-900 dark:text-cyan-200 border-cyan-200 dark:border-cyan-800"
                              >
                                  <span>{bayName}</span>
                                  <button
                                      type="button"
                                      onClick={() => handleRemoveSettingBay(bayName)}
                                      className="p-0.5 text-red-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-full transition-colors cursor-pointer"
                                      title={formData.language === 'sw' ? 'Ondoa Bay' : 'Remove Bay'}
                                  >
                                      <X className="w-3 h-3" />
                                  </button>
                              </div>
                          ))}
                      </div>

                      {/* Add new bay input */}
                      <div className="flex items-center gap-2 max-w-md pt-1">
                          <input
                              type="text"
                              placeholder={formData.language === 'sw' ? 'Andika jina la Bay (mf. Bay 5, VIP Bay, Ramp 1)...' : 'Add new bay (e.g. Bay 5, VIP Bay, Ramp 1)...'}
                              value={newSettingBayName}
                              onChange={(e) => setNewSettingBayName(e.target.value)}
                              onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                      e.preventDefault();
                                      handleAddSettingBay();
                                  }
                              }}
                              className="flex-1 px-3.5 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-cyan-500"
                          />
                          <button
                              type="button"
                              onClick={handleAddSettingBay}
                              className="px-4 py-2 bg-cyan-600 hover:bg-cyan-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs shrink-0"
                          >
                              {formData.language === 'sw' ? 'Ongeza Bay' : 'Add Bay'}
                          </button>
                      </div>
                  </div>

                  {/* Vehicle Types Management */}
                  <div className="p-5 bg-gray-50 dark:bg-slate-700/50 rounded-2xl border border-gray-200 dark:border-slate-600 space-y-4">
                      <div className="flex items-center justify-between">
                          <div>
                              <h4 className="font-bold text-sm text-gray-900 dark:text-white flex items-center gap-2">
                                  <Car className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                                  <span>{formData.language === 'sw' ? 'Aina za Vyombo / Magari (Vehicle Types)' : 'Configured Vehicle Types'}</span>
                              </h4>
                              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                                  {formData.language === 'sw' 
                                      ? 'Orodha ya aina za vyombo vinavyopatikana kwenye kaunta ya kuoshea magari (unaweza kuongeza na kurekebisha).' 
                                      : 'List of vehicle types selectable on the car wash POS counter (customizable).'}
                              </p>
                          </div>
                      </div>

                      {/* Badges list */}
                      <div className="flex flex-wrap gap-2">
                          {(formData.carWashVehicleTypes || ['SALOON', 'SUV', 'BODABODA', 'BAJAJ', 'MINIBUS', 'TRUCK']).map((vType) => {
                              const isDefault = ['SALOON', 'SUV', 'BODABODA', 'BAJAJ', 'MINIBUS', 'TRUCK'].includes(vType.toUpperCase());
                              return (
                                  <div 
                                      key={vType}
                                      className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border shadow-xs ${
                                          isDefault 
                                              ? 'bg-cyan-50 dark:bg-cyan-950/40 text-cyan-800 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800' 
                                              : 'bg-white dark:bg-slate-800 text-gray-800 dark:text-gray-200 border-gray-300 dark:border-slate-600'
                                      }`}
                                  >
                                      <span>{vType}</span>
                                      {!isDefault && (
                                          <button
                                              type="button"
                                              onClick={() => {
                                                  const current = formData.carWashVehicleTypes || ['SALOON', 'SUV', 'BODABODA', 'BAJAJ', 'MINIBUS', 'TRUCK'];
                                                  setFormData({
                                                      ...formData,
                                                      carWashVehicleTypes: current.filter(t => t !== vType)
                                                  });
                                              }}
                                              className="p-0.5 text-red-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-full transition-colors cursor-pointer"
                                              title={formData.language === 'sw' ? 'Ondoa' : 'Remove'}
                                          >
                                              <X className="w-3 h-3" />
                                          </button>
                                      )}
                                  </div>
                              );
                          })}
                      </div>

                      {/* Add new vehicle type input */}
                      <div className="flex items-center gap-2 max-w-md pt-1">
                          <input
                              type="text"
                              placeholder={formData.language === 'sw' ? 'Andika aina mpya (mf. Trekta, Canter)...' : 'Add new vehicle type (e.g. Tractor)...'}
                              value={newSettingVehicleType}
                              onChange={(e) => setNewSettingVehicleType(e.target.value)}
                              onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                      e.preventDefault();
                                      handleAddSettingVehicleType();
                                  }
                              }}
                              className="flex-1 px-3.5 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-cyan-500"
                          />
                          <button
                              type="button"
                              onClick={handleAddSettingVehicleType}
                              className="px-4 py-2 bg-cyan-600 hover:bg-cyan-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer shadow-xs shrink-0"
                          >
                              {formData.language === 'sw' ? 'Ongeza' : 'Add'}
                          </button>
                      </div>
                  </div>

                  {/* Default Active Modules for Car Wash */}
                  <div className="p-5 bg-cyan-50/60 dark:bg-cyan-950/20 rounded-2xl border border-cyan-100 dark:border-cyan-900/40">
                      <div className="flex items-center space-x-2 mb-2">
                          <Sparkles className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                          <h4 className="font-bold text-sm text-cyan-950 dark:text-cyan-200">
                            {formData.language === 'sw' ? 'Moduli za Msingi Zinazotumika (Default Active Modules)' : 'Default Active Modules for Car Wash'}
                          </h4>
                      </div>
                      <p className="text-xs text-cyan-800/80 dark:text-cyan-300/80 mb-3 leading-relaxed">
                        {formData.language === 'sw' 
                          ? 'Kwenye mfumo wa Car Wash, moduli hizi 13 zimefunguliwa kiotomatiki kama moduli za msingi kwenye menyu na ukurasa mkuu:'
                          : 'For Car Wash business type, these 13 modules are automatically activated as the default modules:'}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {[
                          { id: 'pos', name: formData.language === 'sw' ? 'Kaunta ya Kuosha (POS)' : 'Car Wash Counter (POS)' },
                          { id: 'pending-bills', name: formData.language === 'sw' ? 'Magari Yanayooshwa / Bili (Pending)' : 'Pending Wash Bills' },
                          { id: 'dashboard', name: formData.language === 'sw' ? 'Dashibodi (Dashboard)' : 'Dashboard' },
                          { id: 'performance', name: formData.language === 'sw' ? 'Utendaji (Performance)' : 'Performance' },
                          { id: 'profit', name: formData.language === 'sw' ? 'Uchambuzi wa Faida (Profit)' : 'Profit Analysis' },
                          { id: 'inventory', name: formData.language === 'sw' ? 'Vifaa & Sabuni za Osha (Supplies)' : 'Wash Supplies & Materials' },
                          { id: 'expenses', name: formData.language === 'sw' ? 'Matumizi (Expenses)' : 'Expenses' },
                          { id: 'customers', name: formData.language === 'sw' ? 'Wamiliki wa Magari (Customers)' : 'Customers' },
                          { id: 'sales', name: formData.language === 'sw' ? 'Ripoti za Osha & Mauzo (Reports)' : 'Wash & Service Reports' },
                          { id: 'email-reports', name: formData.language === 'sw' ? 'Ripoti za Barua Pepe' : 'Email Reports' },
                          { id: 'logs', name: formData.language === 'sw' ? 'Kumbukumbu (Activity Logs)' : 'Activity Logs' },
                          { id: 'attendance', name: formData.language === 'sw' ? 'Mahudhurio (Attendance Logs)' : 'Attendance Logs' },
                          { id: 'settings', name: formData.language === 'sw' ? 'Mipangilio (Settings)' : 'Settings' },
                        ].map(mod => (
                          <span key={mod.id} className="inline-flex items-center px-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-slate-900 text-cyan-900 dark:text-cyan-200 border border-cyan-200/70 dark:border-cyan-800/60 shadow-xs">
                            <Check className="w-3.5 h-3.5 text-cyan-600 mr-1.5 shrink-0" strokeWidth={2.5} />
                            {mod.name}
                          </span>
                        ))}
                      </div>
                  </div>
              </div>
          </div>
        )}

        {/* Danger Zone */}
        <div className="bg-red-50 dark:bg-red-900/10 p-8 rounded-3xl border border-red-100 dark:border-red-900/30 shadow-[0_2px_12px_rgba(0,0,0,0.04)]">
             <div className="flex items-center space-x-3 mb-6">
                <div className="p-2 bg-red-100 dark:bg-red-900/50 rounded-lg">
                    <Trash2 className="w-5 h-5 text-red-600 dark:text-red-400" />
                </div>
                <h2 className="text-xl font-bold text-gray-900 dark:text-white">Danger Zone</h2>
            </div>
            
            <div className="p-6 bg-white dark:bg-slate-800 border border-red-100 dark:border-red-900/30 rounded-2xl">
                <h3 className="font-bold text-gray-900 dark:text-white mb-2">
                  {settings.language === 'sw' ? `Futa Data za ${bTypeName}` : `Clear Data for ${bTypeName}`}
                </h3>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
                  {settings.language === 'sw' 
                    ? `Futa mauzo, bidhaa, wateja na matumizi ya biashara ya ${bTypeName} pekee. Biashara nyingine hazitaguswa wala kuathirika.`
                    : `Permanently delete sales, products, customers, and expenses for ${bTypeName} only. Other business types will remain intact and completely safe.`}
                </p>
                <button 
                    type="button"
                    onClick={handleClearData}
                    className="flex items-center space-x-2 bg-red-600 hover:bg-red-700 text-white px-5 py-2.5 rounded-xl font-bold transition-colors text-sm shadow-lg shadow-red-600/20"
                >
                    <Trash2 className="w-4 h-4" />
                    <span>{settings.language === 'sw' ? `Reset ${bTypeName}` : `Reset ${bTypeName}`}</span>
                </button>
            </div>
        </div>

        {/* Action Bar */}
        <div className="fixed bottom-0 left-0 right-0 p-6 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border-t border-gray-200 dark:border-slate-700 flex justify-end items-center space-x-4 z-10 lg:pl-80">
            {isSaved && <span className="text-green-600 dark:text-green-400 font-bold flex items-center animate-in fade-in slide-in-from-bottom-2"><Check className="w-4 h-4 mr-1"/> Saved Successfully</span>}
            <button 
                type="submit" 
                className="bg-primary hover:brightness-90 text-white px-8 py-3 rounded-xl font-bold shadow-lg shadow-blue-500/20 ios-btn flex items-center space-x-2"
            >
                <Save className="w-5 h-5" />
                <span>Save Changes</span>
            </button>
        </div>
      </form>
      <div className="h-20"></div> {/* Spacer for fixed footer */}
    </div>
  );
};

export default SettingsPage;
