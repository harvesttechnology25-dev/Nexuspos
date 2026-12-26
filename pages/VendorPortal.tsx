
import React, { useState, useEffect, useCallback } from 'react';
import { useStore } from '../context/StoreContext';
import { authFetch } from '../services/authSession';
import { ShieldCheck, Calendar, Crown, Copy, Check, Store, Utensils, Pill, Printer, AlertCircle, Coins, Banknote, Car, Users, Plus, KeyRound, CreditCard, RefreshCw, Smartphone, CheckCircle2, DollarSign, ArrowUpRight, ExternalLink, Shield, Lock, Wallet, ArrowRight, Eye, EyeOff, Save, Search, Clock, XCircle, X, Building2, Mail, Send, Upload, Database, FileCode, UserPlus, Globe, MapPin, Phone, Layers, Package, Trash2, Info, Activity, HardDrive, Server, Cpu, AlertTriangle, TrendingUp, Megaphone, MessageSquare } from 'lucide-react';
import { BusinessType, User, UserRole, Permission, DaliPayConfig, DaliPayTransaction, SubscriptionPlan, PackageLimitsAndFeatures, PlatformSiteInfo } from '../types';
import { DEFAULT_SETTINGS } from '../constants';
import { getSubscriptionPlans } from '../services/dalipayService';
import { VendorRevenueTransactionsTab } from '../components/VendorRevenueTransactionsTab';
import { VendorVisitorAnalyticsTab } from '../components/VendorVisitorAnalyticsTab';
import { VendorAnnouncementTab } from '../components/VendorAnnouncementTab';
import { VendorSystemBackupTab } from '../components/VendorSystemBackupTab';
import { VendorSmsTab } from '../components/VendorSmsTab';
import { validateStrongPassword } from '../utils/passwordPolicy';

interface VendorSystemHealth {
  checkedAt: string;
  overallStatus: 'HEALTHY' | 'WARNING' | 'CRITICAL';
  alerts: Array<{
    level: 'critical' | 'warning' | 'info';
    code: string;
    titleSw: string;
    titleEn: string;
    detailSw: string;
    detailEn: string;
  }>;
  database: {
    connected: boolean;
    host: string;
    port: number;
    database: string;
    version: string | null;
    latencyMs: number | null;
    uptimeSeconds: number | null;
    tableCount: number;
    totalDbBytes: number;
    threadsConnected: number;
    maxConnections: number;
    abortedConnects: number;
    slowQueries: number;
    lastSync: string | null;
    recordCounts: {
      products: number;
      sales: number;
      customers: number;
      expenses: number;
      users: number;
      logs: number;
      images: number;
      complaints: number;
    };
    tables: Array<{ name: string; rows: number; totalBytes: number }>;
    error: string | null;
    recentLogErrors: string[];
  };
  storage: {
    disk: {
      available: boolean;
      mountPath: string;
      totalBytes: number;
      usedBytes: number;
      freeBytes: number;
      usedPercent: number;
    };
    folders: {
      uploads: { exists: boolean; fileCount: number; totalBytes: number };
      backups: { exists: boolean; fileCount: number; totalBytes: number };
      tenants: { exists: boolean; fileCount: number; totalBytes: number };
      logs: { exists: boolean; fileCount: number; totalBytes: number };
    };
    imageUploadPolicy: {
      maxUploadMb: number;
      maxUploadBytes: number;
      recommendedMaxDimensionPx: number;
      jpegQuality: number;
    };
  };
  server: {
    platform: string;
    nodeVersion: string;
    cpuCount: number;
    loadAvg1m: number;
    totalMemBytes: number;
    usedMemBytes: number;
    freeMemBytes: number;
    memUsedPercent: number;
    processRssBytes: number;
    processHeapUsedBytes: number;
    appUptimeSeconds: number;
    osUptimeSeconds: number;
    sseClients: number;
  };
}

interface VendorBusinessOwner {
  id: string;
  tenantId?: string;
  username: string;
  ownerName: string;
  businessName: string;
  businessType: BusinessType;
  phone: string;
  email: string;
  address: string;
  plan: string;
  status: 'ACTIVE' | 'TRIAL' | 'EXPIRED';
  rawStatus: string;
  isLifetime: boolean;
  startDate: string | null;
  expiryDate: string | null;
  daysRemaining: number | null;
  licenseKey: string;
  totalPaidTZS: number;
  paymentsCount: number;
  lastPaymentDate: string | null;
  lastPaymentReference: string | null;
  staffCount: number;
  recordCounts?: {
    products: number;
    sales: number;
    customers: number;
    expenses: number;
  };
}

const VendorPortal: React.FC = () => {
  const { user, settings, updateSettings, clearSystemData, toggleDemoMode, t, daysRemaining, login, showAlert } = useStore();
  const [generatedKey, setGeneratedKey] = useState('');
  const [days, setDays] = useState<number>(30);
  const [keyType, setKeyType] = useState<'LIFETIME' | 'TRIAL'>('LIFETIME');
  const [isCopied, setIsCopied] = useState(false);
  const [updateFeedback, setUpdateFeedback] = useState('');
  const [activeTab, setActiveTab] = useState<'DALIPAY' | 'OWNERS' | 'TRANSACTIONS' | 'VISITORS' | 'ANNOUNCEMENTS' | 'SMS' | 'WEBSITE' | 'EMAILJS' | 'LICENSE' | 'ADMINS' | 'SYSTEM_HEALTH' | 'SYSTEM_BACKUP'>('DALIPAY');
  const [isAutoBackupActive, setIsAutoBackupActive] = useState<boolean>(false);
  const [smsPoolBalance, setSmsPoolBalance] = useState<number | null>(null);
  const [isAnnouncementActive, setIsAnnouncementActive] = useState<boolean>(Boolean(settings.platformAnnouncement?.enabled && settings.platformAnnouncement?.message?.trim()));

  useEffect(() => {
    let active = true;
    authFetch(`/api/announcement?_t=${Date.now()}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const ann = data.announcement;
        setIsAnnouncementActive(Boolean(ann?.enabled && ann?.message?.trim()));
      })
      .catch(() => {});

    const onLiveAnnouncement = (evt: Event) => {
      const ann = (evt as CustomEvent<any>).detail;
      setIsAnnouncementActive(Boolean(ann?.enabled && ann?.message?.trim()));
    };
    window.addEventListener('nexus-announcement-updated', onLiveAnnouncement);
    return () => {
      active = false;
      window.removeEventListener('nexus-announcement-updated', onLiveAnnouncement);
    };
  }, []);
  const [systemHealth, setSystemHealth] = useState<VendorSystemHealth | null>(null);
  const [isLoadingSystemHealth, setIsLoadingSystemHealth] = useState(false);
  const [systemHealthError, setSystemHealthError] = useState('');

  // Vendor DaliPay API Configuration & Subscriptions State (Official DaliPay API v1)
  const [daliPayState, setDaliPayState] = useState<DaliPayConfig>(() => ({
      enabled: settings.daliPayConfig?.enabled ?? true,
      environment: settings.daliPayConfig?.environment || 'sandbox',
      publicKey: settings.daliPayConfig?.publicKey || '',
      secretKey: '',
      apiKey: '',
      keyId: settings.daliPayConfig?.keyId || '',
      merchantId: settings.daliPayConfig?.merchantId || '',
      webhookSecret: '',
      currency: 'TZS',
      vendorEmail: settings.daliPayConfig?.vendorEmail || '',
      callbackUrl: settings.daliPayConfig?.callbackUrl || '',
      apiUrl: 'https://app.dalipay.co.tz',
      hasSecretKey: settings.daliPayConfig?.hasSecretKey ?? false,
      hasWebhookSecret: settings.daliPayConfig?.hasWebhookSecret ?? false,
      isConfigured: settings.daliPayConfig?.isConfigured ?? false,
      configuredViaEnv: settings.daliPayConfig?.configuredViaEnv ?? false
  }));

  const buildInitialPackageMap = (): Record<SubscriptionPlan, PackageLimitsAndFeatures> => {
      const resolvedPlans = getSubscriptionPlans(settings.subscriptionPricing || DEFAULT_SETTINGS.subscriptionPricing);
      const map = {} as Record<SubscriptionPlan, PackageLimitsAndFeatures>;
      for (const p of resolvedPlans) {
          map[p.id] = {
              maxUsers: p.maxUsers,
              maxBranches: p.maxBranches,
              maxItems: p.maxItems,
              tagline: p.tagline,
              showOnLanding: p.showOnLanding,
              features: [...p.features]
          };
      }
      return map;
  };

  const [pricingState, setPricingState] = useState({
      monthlyFeeTZS: settings.subscriptionPricing?.monthlyFeeTZS || settings.subscription?.monthlyFeeTZS || 30000,
      quarterlyFeeTZS: settings.subscriptionPricing?.quarterlyFeeTZS || 80000,
      semiAnnualFeeTZS: settings.subscriptionPricing?.semiAnnualFeeTZS || 150000,
      annualFeeTZS: settings.subscriptionPricing?.annualFeeTZS || settings.subscription?.annualFeeTZS || 280000,
      trialDurationDays: settings.defaultTrialDays || settings.subscriptionPricing?.trialDurationDays || 14
  });

  const [packageConfigs, setPackageConfigs] = useState<Record<SubscriptionPlan, PackageLimitsAndFeatures>>(buildInitialPackageMap);
  const [selectedPackagePlan, setSelectedPackagePlan] = useState<SubscriptionPlan>('MONTHLY');
  const [newPackageFeatureText, setNewPackageFeatureText] = useState('');

  const [siteInfoState, setSiteInfoState] = useState<PlatformSiteInfo>(() => ({
      ...(DEFAULT_SETTINGS.platformSiteInfo || {}),
      ...(settings.platformSiteInfo || {}),
      aboutHighlights: settings.platformSiteInfo?.aboutHighlights || DEFAULT_SETTINGS.platformSiteInfo?.aboutHighlights || []
  }));
  const [newHighlightText, setNewHighlightText] = useState('');
  const [isSavingWebsiteConfig, setIsSavingWebsiteConfig] = useState(false);
  const [websiteSaveMsg, setWebsiteSaveMsg] = useState('');
  const [websiteErrorMsg, setWebsiteErrorMsg] = useState('');

  const [transactions, setTransactions] = useState<DaliPayTransaction[]>([]);
  const [isLoadingTransactions, setIsLoadingTransactions] = useState(false);
  const [transactionFilter, setTransactionFilter] = useState<'ALL' | 'COMPLETED' | 'PENDING' | 'FAILED'>('ALL');
  const [isTestingDaliPay, setIsTestingDaliPay] = useState(false);
  const [daliPayTestResult, setDaliPayTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [isSavingDaliPay, setIsSavingDaliPay] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState('');
  const [saveErrorMsg, setSaveErrorMsg] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [daliPaySecretUnlocked, setDaliPaySecretUnlocked] = useState(false);
  const [daliPaySecretDirty, setDaliPaySecretDirty] = useState(false);
  const [daliPayWebhookUnlocked, setDaliPayWebhookUnlocked] = useState(false);
  const [daliPayWebhookDirty, setDaliPayWebhookDirty] = useState(false);

  const isDaliPayReady = Boolean(
      daliPayState.isConfigured ||
      (daliPayState.publicKey?.trim() && ((daliPaySecretDirty && daliPayState.secretKey?.trim()) || daliPayState.hasSecretKey))
  );

  const fetchDaliPayConfig = useCallback(async () => {
      try {
          const res = await authFetch('/api/dalipay/config');
          if (res.ok) {
              const cfg = await res.json();
              if (cfg && typeof cfg === 'object') {
                  setDaliPaySecretUnlocked(false);
                  setDaliPaySecretDirty(false);
                  setDaliPayWebhookUnlocked(false);
                  setDaliPayWebhookDirty(false);
                  setDaliPayState(prev => ({
                      ...prev,
                      enabled: cfg.enabled ?? true,
                      environment: cfg.environment || prev.environment || 'sandbox',
                      publicKey: cfg.publicKey || '',
                      keyId: cfg.keyId || '',
                      merchantId: cfg.merchantId || '',
                      vendorEmail: cfg.vendorEmail || '',
                      callbackUrl: cfg.callbackUrl || '',
                      apiUrl: 'https://app.dalipay.co.tz',
                      currency: 'TZS',
                      hasSecretKey: Boolean(cfg.hasSecretKey),
                      hasWebhookSecret: Boolean(cfg.hasWebhookSecret),
                      isConfigured: Boolean(cfg.isConfigured),
                      configuredViaEnv: Boolean(cfg.configuredViaEnv),
                      secretKey: '',
                      apiKey: '',
                      webhookSecret: ''
                  }));
              }
          }
      } catch (e) {
          console.warn('Failed to load DaliPay config:', e);
      }
  }, []);

  const fetchTransactions = useCallback(async () => {
      setIsLoadingTransactions(true);
      try {
          const res = await authFetch('/api/dalipay/transactions');
          if (res.ok) {
              const data = await res.json();
              setTransactions(data || []);
          }
      } catch (e) {
          console.warn('Failed to load DaliPay transactions:', e);
      } finally {
          setIsLoadingTransactions(false);
      }
  }, []);

  const [businessOwners, setBusinessOwners] = useState<VendorBusinessOwner[]>([]);
  const [ownersSummary, setOwnersSummary] = useState({ total: 0, active: 0, trial: 0, expired: 0 });
  const [isLoadingOwners, setIsLoadingOwners] = useState(false);
  const [ownerSearch, setOwnerSearch] = useState('');
  const [ownerStatusFilter, setOwnerStatusFilter] = useState<'ALL' | 'ACTIVE' | 'TRIAL' | 'EXPIRED'>('ALL');
  const [ownerTypeFilter, setOwnerTypeFilter] = useState<'ALL' | BusinessType>('ALL');
  const [managingOwner, setManagingOwner] = useState<VendorBusinessOwner | null>(null);
  const [isUpdatingOwnerSub, setIsUpdatingOwnerSub] = useState(false);
  const [ownerActionMsg, setOwnerActionMsg] = useState('');
  const [customExtendDays, setCustomExtendDays] = useState<number>(30);

  // Edit Business Owner Password Modal State
  const [editingPasswordOwner, setEditingPasswordOwner] = useState<VendorBusinessOwner | null>(null);
  const [ownerNewPassword, setOwnerNewPassword] = useState('');
  const [ownerConfirmPassword, setOwnerConfirmPassword] = useState('');
  const [showOwnerNewPassword, setShowOwnerNewPassword] = useState(false);
  const [ownerRequirePasswordChange, setOwnerRequirePasswordChange] = useState(false);
  const [isUpdatingOwnerPassword, setIsUpdatingOwnerPassword] = useState(false);
  const [ownerPasswordError, setOwnerPasswordError] = useState('');

  // Delete Business Owner Confirmation Modal State
  const [deletingOwner, setDeletingOwner] = useState<VendorBusinessOwner | null>(null);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [isDeletingOwner, setIsDeletingOwner] = useState(false);
  const [deleteOwnerError, setDeleteOwnerError] = useState('');

  // Single-Owner Offline XAMPP Database Import Modal State
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importMode, setImportMode] = useState<'EXISTING_OWNER' | 'NEW_OWNER'>('EXISTING_OWNER');
  const [importTargetOwner, setImportTargetOwner] = useState<VendorBusinessOwner | null>(null);
  const [importBusinessType, setImportBusinessType] = useState<BusinessType>('RETAIL');
  const [importPreserveAuth, setImportPreserveAuth] = useState(true);
  const [importFileName, setImportFileName] = useState('');
  const [importFileFormat, setImportFileFormat] = useState<'sql' | 'json'>('sql');
  const [importFileContent, setImportFileContent] = useState('');
  const [isImportingOwnerDb, setIsImportingOwnerDb] = useState(false);
  const [importErrorMsg, setImportErrorMsg] = useState('');
  const [newOwnerForm, setNewOwnerForm] = useState({
      businessName: '',
      ownerName: '',
      phone: '',
      email: '',
      username: '',
      password: '',
      plan: 'MONTHLY'
  });

  const handleOpenXamppImport = (mode: 'EXISTING_OWNER' | 'NEW_OWNER', owner?: VendorBusinessOwner) => {
      setImportMode(mode);
      setImportTargetOwner(owner || null);
      setImportBusinessType(owner?.businessType || 'RETAIL');
      setImportPreserveAuth(true);
      setImportFileName('');
      setImportFileContent('');
      setImportErrorMsg('');
      setNewOwnerForm({
          businessName: '',
          ownerName: '',
          phone: '',
          email: '',
          username: '',
          password: '',
          plan: 'MONTHLY'
      });
      setImportModalOpen(true);
  };

  const handleSelectXamppBackupFile = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const lower = file.name.toLowerCase();
      if (!lower.endsWith('.sql') && !lower.endsWith('.json')) {
          setImportErrorMsg('Chagua faili la .sql (kutoka phpMyAdmin/XAMPP) au .json pekee.');
          return;
      }
      setImportErrorMsg('');
      setImportFileName(file.name);
      setImportFileFormat(lower.endsWith('.json') ? 'json' : 'sql');
      const reader = new FileReader();
      reader.onload = (ev) => {
          setImportFileContent(String(ev.target?.result || ''));
      };
      reader.readAsText(file);
  };

  const handleSubmitXamppImport = async (e: React.FormEvent) => {
      e.preventDefault();
      setImportErrorMsg('');
      if (!importFileContent.trim()) {
          setImportErrorMsg('Tafadhali chagua faili la .sql au .json kutoka XAMPP kwanza.');
          return;
      }
      if (importMode === 'NEW_OWNER') {
          if (!newOwnerForm.businessName.trim() || !newOwnerForm.username.trim() || !newOwnerForm.password) {
              setImportErrorMsg('Weka Jina la Biashara, Username, na Neno la Siri.');
              return;
          }
          const ownerPwdCheck = validateStrongPassword(newOwnerForm.password, 'sw');
          if (!ownerPwdCheck.valid) {
              setImportErrorMsg(ownerPwdCheck.error || 'Neno la siri halijakidhi sheria za usalama.');
              return;
          }
      }

      setIsImportingOwnerDb(true);
      try {
          const payload: any = {
              mode: importMode,
              businessType: importBusinessType,
              format: importFileFormat,
              preserveExistingOwner: importPreserveAuth,
              ...(importFileFormat === 'sql' ? { sql: importFileContent } : { json: importFileContent }),
              ...(importMode === 'EXISTING_OWNER'
                  ? { targetTenantId: importTargetOwner?.tenantId || 'default' }
                  : { newOwner: newOwnerForm })
          };

          const res = await authFetch('/api/vendor/import-owner-database', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload)
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.success) {
              throw new Error(data?.error || data?.message || 'Imeshindwa kuingiza database ya mmiliki.');
          }
          setImportModalOpen(false);
          await fetchBusinessOwners();
          setOwnerActionMsg(data.message || 'Database ya XAMPP imeingizwa kwa mmiliki husika bila kugusa wamiliki wengine!');
          setTimeout(() => setOwnerActionMsg(''), 7000);
      } catch (err: any) {
          setImportErrorMsg(err?.message || 'Hitilafu wakati wa kuingiza database.');
      } finally {
          setIsImportingOwnerDb(false);
      }
  };

  const fetchBusinessOwners = useCallback(async () => {
      setIsLoadingOwners(true);
      try {
          const res = await authFetch('/api/vendor/business-owners');
          if (res.ok) {
              const data = await res.json();
              setBusinessOwners(Array.isArray(data?.owners) ? data.owners : []);
              if (data?.summary) setOwnersSummary(data.summary);
          }
      } catch (e) {
          console.warn('Failed to load business owners:', e);
      } finally {
          setIsLoadingOwners(false);
      }
  }, []);

  const handleUpdateOwnerSubscription = async (
      owner: VendorBusinessOwner,
      action: 'TRIAL_14' | 'MONTHLY' | 'QUARTERLY' | 'SEMI_ANNUAL' | 'ANNUAL' | 'LIFETIME' | 'CUSTOM' | 'EXPIRE'
  ) => {
      setIsUpdatingOwnerSub(true);
      setOwnerActionMsg('');
      try {
          const res = await authFetch('/api/vendor/business-owners/update-subscription', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                  userId: owner.id,
                  username: owner.username,
                  businessType: owner.businessType,
                  tenantId: owner.tenantId || 'default',
                  action,
                  customDays: customExtendDays
              })
          });
          const data = await res.json();
          if (!res.ok) {
              throw new Error(data?.error || 'Imeshindwa kusasisha subscription.');
          }
          await fetchBusinessOwners();
          setManagingOwner(null);
          setOwnerActionMsg(`Subscription ya "${owner.businessName}" (${owner.ownerName}) imesasishwa kikamilifu!`);
          setTimeout(() => setOwnerActionMsg(''), 5000);
      } catch (err: any) {
          setOwnerActionMsg('Hitilafu: ' + (err?.message || 'Jaribu tena.'));
      } finally {
          setIsUpdatingOwnerSub(false);
      }
  };

  const handleOpenEditOwnerPassword = (owner: VendorBusinessOwner) => {
      setEditingPasswordOwner(owner);
      setOwnerNewPassword('');
      setOwnerConfirmPassword('');
      setShowOwnerNewPassword(false);
      setOwnerRequirePasswordChange(false);
      setOwnerPasswordError('');
  };

  const handleSubmitEditOwnerPassword = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!editingPasswordOwner) return;
      setOwnerPasswordError('');

      const cleanPass = ownerNewPassword.trim();
      const ownerPwdCheck = validateStrongPassword(cleanPass, 'sw');
      if (!ownerPwdCheck.valid) {
          setOwnerPasswordError(ownerPwdCheck.error || 'Neno la siri jipya halijakidhi sheria za usalama.');
          return;
      }
      if (cleanPass !== ownerConfirmPassword.trim()) {
          setOwnerPasswordError('Maneno ya siri hayalingani. Hakikisha umeyandika sawa.');
          return;
      }

      setIsUpdatingOwnerPassword(true);
      try {
          const res = await authFetch('/api/vendor/business-owners/update-password', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                  userId: editingPasswordOwner.id,
                  username: editingPasswordOwner.username,
                  businessType: editingPasswordOwner.businessType,
                  tenantId: editingPasswordOwner.tenantId || 'default',
                  newPassword: cleanPass,
                  requireChangeOnLogin: ownerRequirePasswordChange,
              }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data?.success) {
              throw new Error(data?.error || 'Imeshindwa kubadilisha neno la siri.');
          }
          setEditingPasswordOwner(null);
          setOwnerActionMsg(data.message || `Neno la siri la "${editingPasswordOwner.businessName}" limebadilishwa kikamilifu!`);
          setTimeout(() => setOwnerActionMsg(''), 6000);
      } catch (err: any) {
          setOwnerPasswordError(err?.message || 'Hitilafu wakati wa kubadilisha neno la siri.');
      } finally {
          setIsUpdatingOwnerPassword(false);
      }
  };

  const handleOpenDeleteOwner = (owner: VendorBusinessOwner) => {
      setDeletingOwner(owner);
      setDeleteConfirmInput('');
      setDeleteOwnerError('');
  };

  const handleConfirmDeleteOwner = async () => {
      if (!deletingOwner) return;
      setDeleteOwnerError('');
      setIsDeletingOwner(true);
      try {
          const res = await authFetch('/api/vendor/business-owners/delete', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                  userId: deletingOwner.id,
                  username: deletingOwner.username,
                  businessType: deletingOwner.businessType,
                  tenantId: deletingOwner.tenantId || 'default',
              }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data?.success) {
              throw new Error(data?.error || 'Imeshindwa kufuta mmiliki wa biashara.');
          }
          const deletedName = deletingOwner.businessName;
          setDeletingOwner(null);
          await fetchBusinessOwners();
          setOwnerActionMsg(data.message || `Mmiliki "${deletedName}" amefutwa kikamilifu kwenye mfumo.`);
          setTimeout(() => setOwnerActionMsg(''), 6000);
      } catch (err: any) {
          setDeleteOwnerError(err?.message || 'Hitilafu wakati wa kufuta mmiliki.');
      } finally {
          setIsDeletingOwner(false);
      }
  };

  // Vendor EmailJS API Configuration State (for Forgot Password OTP & System Emails)
  const [emailJSState, setEmailJSState] = useState({
      enabled: true,
      serviceId: '',
      templateId: '',
      publicKey: '',
      privateKey: '',
      fromName: 'Nexus POS',
      hasPrivateKey: false,
      isConfigured: false,
      configuredViaEnv: false,
  });
  const [showEmailJSPrivateKey, setShowEmailJSPrivateKey] = useState(false);
  const [emailJSPrivateUnlocked, setEmailJSPrivateUnlocked] = useState(false);
  const [emailJSPrivateDirty, setEmailJSPrivateDirty] = useState(false);
  const [isSavingEmailJS, setIsSavingEmailJS] = useState(false);
  const [emailJSSaveMsg, setEmailJSSaveMsg] = useState('');
  const [emailJSErrorMsg, setEmailJSErrorMsg] = useState('');
  const [emailJSTestAddress, setEmailJSTestAddress] = useState('');
  const [isTestingEmailJS, setIsTestingEmailJS] = useState(false);
  const [emailJSTestResult, setEmailJSTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [requireRegistrationOtp, setRequireRegistrationOtp] = useState<boolean>(settings.requireRegistrationOtp !== false);
  const [isTogglingRegOtp, setIsTogglingRegOtp] = useState(false);
  const [regOtpSaveMsg, setRegOtpSaveMsg] = useState('');
  const [regOtpErrorMsg, setRegOtpErrorMsg] = useState('');

  const isEmailJSReady = Boolean(
      emailJSState.isConfigured ||
      (emailJSState.serviceId.trim() && emailJSState.templateId.trim() && emailJSState.publicKey.trim())
  );

  const fetchEmailJSConfig = useCallback(async () => {
      try {
          const [emailRes, regOtpRes] = await Promise.all([
              authFetch('/api/vendor/emailjs/config'),
              authFetch('/api/vendor/registration-otp-config')
          ]);
          if (emailRes.ok) {
              const data = await emailRes.json();
              const cfg = data?.config;
              if (cfg && typeof cfg === 'object') {
                  setEmailJSPrivateUnlocked(false);
                  setEmailJSPrivateDirty(false);
                  setEmailJSState(prev => ({
                      ...prev,
                      enabled: cfg.enabled ?? true,
                      serviceId: cfg.serviceId || '',
                      templateId: cfg.templateId || '',
                      publicKey: cfg.publicKey || '',
                      fromName: cfg.fromName || 'Nexus POS',
                      privateKey: '',
                      hasPrivateKey: Boolean(cfg.hasPrivateKey),
                      isConfigured: Boolean(cfg.isConfigured),
                      configuredViaEnv: Boolean(cfg.configuredViaEnv),
                  }));
              }
          }
          if (regOtpRes.ok) {
              const regData = await regOtpRes.json();
              if (typeof regData?.requireRegistrationOtp === 'boolean') {
                  setRequireRegistrationOtp(regData.requireRegistrationOtp);
              }
          }
      } catch (e) {
          console.warn('Failed to load EmailJS / registration OTP config:', e);
      }
  }, []);

  const handleToggleRegistrationOtp = async (nextRequired: boolean) => {
      if (isTogglingRegOtp || nextRequired === requireRegistrationOtp) return;
      setIsTogglingRegOtp(true);
      setRegOtpSaveMsg('');
      setRegOtpErrorMsg('');
      try {
          const res = await authFetch('/api/vendor/registration-otp-config', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ requireRegistrationOtp: nextRequired }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.success) {
              throw new Error(data?.error || 'Imeshindwa kubadilisha mpangilio wa OTP ya usajili.');
          }
          const resolved = data.requireRegistrationOtp !== false;
          setRequireRegistrationOtp(resolved);
          updateSettings({
              ...settings,
              requireRegistrationOtp: resolved,
          });
          setRegOtpSaveMsg(
              data.message ||
              (resolved
                  ? 'Usajili kwa OTP umewashwa! Wateja wapya watahitaji OTP ya email.'
                  : 'Usajili bila OTP umewashwa! Wateja wapya watajisajili moja kwa moja bila OTP.')
          );
          setTimeout(() => setRegOtpSaveMsg(''), 6000);
      } catch (err: any) {
          setRegOtpErrorMsg(err?.message || 'Hitilafu wakati wa kubadilisha mpangilio wa OTP.');
      } finally {
          setIsTogglingRegOtp(false);
      }
  };

  const handleSaveEmailJS = async (e: React.FormEvent) => {
      e.preventDefault();
      setIsSavingEmailJS(true);
      setEmailJSSaveMsg('');
      setEmailJSErrorMsg('');
      try {
          const res = await authFetch('/api/vendor/emailjs/config', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                  enabled: emailJSState.enabled,
                  serviceId: emailJSState.serviceId.trim(),
                  templateId: emailJSState.templateId.trim(),
                  publicKey: emailJSState.publicKey.trim(),
                  privateKey: emailJSPrivateDirty ? emailJSState.privateKey.trim() : '',
                  fromName: emailJSState.fromName.trim() || 'Nexus POS',
              }),
          });
          const data = await res.json();
          if (!res.ok || !data.success) {
              throw new Error(data?.error || 'Imeshindwa kuhifadhi mipangilio ya EmailJS.');
          }
          if (data.config) {
              setEmailJSPrivateUnlocked(false);
              setEmailJSPrivateDirty(false);
              setEmailJSState(prev => ({
                  ...prev,
                  enabled: data.config.enabled ?? prev.enabled,
                  serviceId: data.config.serviceId || '',
                  templateId: data.config.templateId || '',
                  publicKey: data.config.publicKey || '',
                  fromName: data.config.fromName || 'Nexus POS',
                  privateKey: '',
                  hasPrivateKey: Boolean(data.config.hasPrivateKey),
                  isConfigured: Boolean(data.config.isConfigured),
                  configuredViaEnv: Boolean(data.config.configuredViaEnv),
              }));
          }
          setEmailJSSaveMsg(data.message || 'Mipangilio ya EmailJS API imehifadhiwa kikamilifu!');
          setTimeout(() => setEmailJSSaveMsg(''), 5000);
      } catch (err: any) {
          setEmailJSErrorMsg(err?.message || 'Hitilafu wakati wa kuhifadhi EmailJS.');
      } finally {
          setIsSavingEmailJS(false);
      }
  };

  const handleTestEmailJS = async (e: React.FormEvent) => {
      e.preventDefault();
      setIsTestingEmailJS(true);
      setEmailJSTestResult(null);
      try {
          const res = await authFetch('/api/vendor/emailjs/test', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                  testEmail: emailJSTestAddress.trim(),
                  serviceId: emailJSState.serviceId.trim(),
                  templateId: emailJSState.templateId.trim(),
                  publicKey: emailJSState.publicKey.trim(),
                  privateKey: emailJSPrivateDirty ? emailJSState.privateKey.trim() : '',
                  fromName: emailJSState.fromName.trim() || 'Nexus POS',
              }),
          });
          const data = await res.json();
          setEmailJSTestResult({
              success: Boolean(res.ok && data.success),
              message: data?.message || data?.error || (res.ok ? 'Barua pepe imetumwa!' : 'Imeshindikana kutuma barua pepe ya majaribio.'),
          });
      } catch (err: any) {
          setEmailJSTestResult({
              success: false,
              message: err?.message || 'Tatizo la mtandao wakati wa kujaribu EmailJS.',
          });
      } finally {
          setIsTestingEmailJS(false);
      }
  };

  const fetchPlatformSiteAndPackages = useCallback(async () => {
      try {
          const res = await authFetch('/api/settings', { headers: { 'Cache-Control': 'no-cache' } });
          if (res.ok) {
              const data = await res.json();
              const s = data?.settings;
              if (s && typeof s === 'object') {
                  if (s.subscriptionPricing) {
                      setPricingState({
                          monthlyFeeTZS: s.subscriptionPricing.monthlyFeeTZS || 30000,
                          quarterlyFeeTZS: s.subscriptionPricing.quarterlyFeeTZS || 80000,
                          semiAnnualFeeTZS: s.subscriptionPricing.semiAnnualFeeTZS || 150000,
                          annualFeeTZS: s.subscriptionPricing.annualFeeTZS || 280000,
                          trialDurationDays: s.defaultTrialDays || s.subscriptionPricing.trialDurationDays || 14
                      });
                      const resolvedPlans = getSubscriptionPlans(s.subscriptionPricing);
                      const nextMap = {} as Record<SubscriptionPlan, PackageLimitsAndFeatures>;
                      for (const p of resolvedPlans) {
                          nextMap[p.id] = {
                              maxUsers: p.maxUsers,
                              maxBranches: p.maxBranches,
                              maxItems: p.maxItems,
                              tagline: p.tagline,
                              showOnLanding: p.showOnLanding,
                              features: [...p.features]
                          };
                      }
                      setPackageConfigs(nextMap);
                  }
                  if (s.platformSiteInfo) {
                      setSiteInfoState({
                          ...(DEFAULT_SETTINGS.platformSiteInfo || {}),
                          ...s.platformSiteInfo,
                          aboutHighlights: Array.isArray(s.platformSiteInfo.aboutHighlights)
                              ? s.platformSiteInfo.aboutHighlights
                              : (DEFAULT_SETTINGS.platformSiteInfo?.aboutHighlights || [])
                      });
                  }
              }
          }
      } catch (e) {
          console.warn('Failed to fetch platform settings:', e);
      }
  }, []);

  const fetchSystemHealth = useCallback(async () => {
      setIsLoadingSystemHealth(true);
      setSystemHealthError('');
      try {
          const res = await authFetch('/api/vendor/system-health', { headers: { 'Cache-Control': 'no-cache' } });
          const rawText = await res.text();
          let data: any = null;
          try {
              data = rawText ? JSON.parse(rawText) : null;
          } catch {
              throw new Error(`Seva imerudisha majibu yasiyo sahihi (HTTP ${res.status}).`);
          }
          if (!res.ok || !data) {
              throw new Error(data?.error || `Imeshindwa kupata taarifa za afya ya mfumo (HTTP ${res.status}).`);
          }
          setSystemHealth(data as VendorSystemHealth);
      } catch (e: any) {
          setSystemHealthError(e?.message || 'Imeshindwa kupima afya ya database na storage.');
      } finally {
          setIsLoadingSystemHealth(false);
      }
  }, []);

  useEffect(() => {
      fetchBusinessOwners();
      fetchTransactions();
      fetchEmailJSConfig();
      fetchPlatformSiteAndPackages();
      fetchSystemHealth();
  }, [fetchBusinessOwners, fetchTransactions, fetchEmailJSConfig, fetchPlatformSiteAndPackages, fetchSystemHealth]);

  useEffect(() => {
      if (activeTab === 'DALIPAY') {
          fetchDaliPayConfig();
          fetchTransactions();
      } else if (activeTab === 'TRANSACTIONS') {
          fetchTransactions();
      } else if (activeTab === 'OWNERS') {
          fetchBusinessOwners();
      } else if (activeTab === 'WEBSITE') {
          fetchPlatformSiteAndPackages();
      } else if (activeTab === 'EMAILJS') {
          fetchEmailJSConfig();
      } else if (activeTab === 'SYSTEM_HEALTH') {
          fetchSystemHealth();
      }
  }, [activeTab, fetchDaliPayConfig, fetchTransactions, fetchBusinessOwners, fetchEmailJSConfig, fetchPlatformSiteAndPackages, fetchSystemHealth]);

  const handleSaveDaliPay = async (e: React.FormEvent) => {
      e.preventDefault();
      setIsSavingDaliPay(true);
      setSaveSuccessMsg('');
      setSaveErrorMsg('');
      try {
          const payload: DaliPayConfig = {
              enabled: true,
              environment: daliPayState.environment || 'sandbox',
              apiUrl: 'https://app.dalipay.co.tz',
              currency: 'TZS',
              publicKey: (daliPayState.publicKey || '').trim(),
              secretKey: daliPaySecretDirty ? (daliPayState.secretKey || '').trim() : '',
              keyId: (daliPayState.keyId || '').trim(),
              merchantId: (daliPayState.merchantId || '').trim(),
              webhookSecret: daliPayWebhookDirty ? (daliPayState.webhookSecret || '').trim() : '',
              callbackUrl: (daliPayState.callbackUrl || '').trim(),
              vendorEmail: (daliPayState.vendorEmail || '').trim()
          };

          // 1. Update on server via POST /api/dalipay/config (merges & keeps existing secrets if blank)
          const cfgRes = await authFetch('/api/dalipay/config', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload)
          });
          const cfgRaw = await cfgRes.text();
          let cfgJson: any = {};
          try {
              cfgJson = cfgRaw ? JSON.parse(cfgRaw) : {};
          } catch {
              throw new Error(`Seva imerudisha jibu lisilo JSON (HTTP ${cfgRes.status}). Hakikisha seva ya Nexus POS inafanya kazi.`);
          }
          if (!cfgRes.ok) {
              throw new Error(cfgJson?.error || 'Imeshindwa kuhifadhi mipangilio ya DaliPay.');
          }
          const sanitizedConfig: DaliPayConfig = cfgJson.daliPayConfig || cfgJson.config || {
              ...payload,
              secretKey: '',
              apiKey: '',
              webhookSecret: ''
          };

          const clampedTrialDays = Math.min(365, Math.max(1, Math.round(Number(pricingState.trialDurationDays) || 14)));
          const customPricing = {
              monthlyFeeTZS: Number(pricingState.monthlyFeeTZS) || 30000,
              quarterlyFeeTZS: Number(pricingState.quarterlyFeeTZS) || 80000,
              semiAnnualFeeTZS: Number(pricingState.semiAnnualFeeTZS) || 150000,
              annualFeeTZS: Number(pricingState.annualFeeTZS) || 280000,
              trialDurationDays: clampedTrialDays,
              packages: packageConfigs
          };

          // 2. Persist global vendor trial & pricing policy on server (applies to every new user who registers)
          const trialRes = await authFetch('/api/vendor/trial-config', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                  trialDurationDays: clampedTrialDays,
                  subscriptionPricing: customPricing
              })
          });
          if (!trialRes.ok) {
              const tErr = await trialRes.json().catch(() => ({}));
              throw new Error(tErr?.error || 'Imeshindwa kuhifadhi bei za vifurushi.');
          }

          // 3. Update local vendor state with sanitized config (never keeps raw secrets in browser state)
          setDaliPaySecretUnlocked(false);
          setDaliPaySecretDirty(false);
          setDaliPayWebhookUnlocked(false);
          setDaliPayWebhookDirty(false);
          setDaliPayState({
              ...sanitizedConfig,
              apiUrl: 'https://app.dalipay.co.tz',
              secretKey: '',
              apiKey: '',
              webhookSecret: ''
          });

          updateSettings({
              ...settings,
              defaultTrialDays: clampedTrialDays,
              daliPayConfig: sanitizedConfig,
              subscriptionPricing: customPricing
          });

          setSaveSuccessMsg(`Mipangilio ya DaliPay API, Bei za Subscription na Siku ${clampedTrialDays} za Majaribio zimehifadhiwa salama!`);
          setTimeout(() => setSaveSuccessMsg(''), 5000);
      } catch (err: any) {
          setSaveErrorMsg('Hitilafu katika kuhifadhi mipangilio: ' + (err?.message || 'Jaribu tena.'));
      } finally {
          setIsSavingDaliPay(false);
      }
  };

  const handleTestDaliPay = async () => {
      setIsTestingDaliPay(true);
      setDaliPayTestResult(null);
      try {
          const res = await authFetch('/api/dalipay/test', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                  publicKey: (daliPayState.publicKey || '').trim(),
                  secretKey: daliPaySecretDirty ? (daliPayState.secretKey || '').trim() : '',
                  keyId: (daliPayState.keyId || '').trim(),
                  environment: daliPayState.environment || 'sandbox',
                  apiUrl: 'https://app.dalipay.co.tz'
              })
          });
          const rawText = await res.text();
          let data: any = null;
          try {
              data = rawText ? JSON.parse(rawText) : {};
          } catch {
              throw new Error(
                  `Seva au proxy imerudisha HTML badala ya JSON (HTTP ${res.status}). ` +
                  `Hakikisha umeingia tena (Refresh) na PM2/Nginx zinafanya kazi.`
              );
          }
          setIsTestingDaliPay(false);
          setDaliPayTestResult({
              success: Boolean(res.ok && data?.success),
              message: data?.message || data?.error || (res.ok
                  ? 'Muunganisho na DaliPay (https://app.dalipay.co.tz) umefanikiwa!'
                  : 'Uthibitisho wa DaliPay umeshindikana. Kagua Public Key na Secret Key yako.')
          });
      } catch (e: any) {
          setIsTestingDaliPay(false);
          setDaliPayTestResult({
              success: false,
              message: 'Kushindwa kuwasiliana na seva ya DaliPay: ' + (e?.message || 'Hitilafu ya mtandao')
          });
      }
  };

  const defaultAutoWebhookUrl = typeof window !== 'undefined'
      ? `${window.location.origin}/api/v1/payments/webhook`
      : '/api/v1/payments/webhook';

  const getEffectiveWebhookUrl = () => {
      const custom = (daliPayState.callbackUrl || '').trim();
      if (!custom) return defaultAutoWebhookUrl;
      const withScheme = /^https?:\/\//i.test(custom) ? custom : `https://${custom}`;
      try {
          const parsed = new URL(withScheme);
          if (!parsed.pathname || parsed.pathname === '/') {
              parsed.pathname = '/api/v1/payments/webhook';
          }
          return parsed.toString().replace(/\/+$/, '');
      } catch {
          return custom;
      }
  };

  const handleCopyWebhook = () => {
      const url = getEffectiveWebhookUrl();
      navigator.clipboard?.writeText(url);
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 3000);
  };
  
  // Admin Management State
  const { users, addUser, updateUser, resetPassword } = useStore();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAdmin, setEditingAdmin] = useState<User | null>(null);
  const [formData, setFormData] = useState({
      username: '',
      name: '',
      password: '',
      confirmPassword: '',
      allowedBusinessTypes: [] as BusinessType[]
  });
  
  const allBusinessTypes: { id: BusinessType, label: string }[] = [
      { id: 'RETAIL', label: 'Retail' },
      { id: 'RESTAURANT', label: 'Restaurant' },
      { id: 'PHARMACY', label: 'Pharmacy' },
      { id: 'STATIONERY', label: 'Stationery' },
      { id: 'CAR_WASH', label: 'Car Wash' },
      { id: 'MICROFINANCE', label: 'Microfinance' }
  ];
  
  const superAdmins = users.filter(u => u.role === UserRole.ADMIN);


  const handleOpenModal = (admin?: User) => {
      if (admin) {
          setEditingAdmin(admin);
          setFormData({
              username: admin.username,
              name: admin.name,
              password: '',
              confirmPassword: '',
              allowedBusinessTypes: admin.allowedBusinessTypes || []
          });
      } else {
          setEditingAdmin(null);
          setFormData({
              username: '',
              name: '',
              password: '',
              confirmPassword: '',
              allowedBusinessTypes: []
          });
      }
      setIsModalOpen(true);
  };

  const handleSaveAdmin = (e: React.FormEvent) => {
      e.preventDefault();
      if (!formData.username || !formData.name || formData.allowedBusinessTypes.length === 0) {
          showAlert('Missing Details', 'Please fill all required fields and select at least one business type.');
          return;
      }
      
      const ALL_ADMIN_PERMS: Permission[] = [
        'view_dashboard', 'manage_inventory', 'process_sale', 'view_reports', 
        'manage_customers', 'manage_users', 'view_performance', 'manage_settings', 
        'manage_expenses', 'view_profit', 'view_logs', 'manage_returns', 'manage_suppliers', 'manage_purchase_orders', 'manage_return_purchase_orders', 'view_stock_lifecycle',
        'manage_payroll', 'manage_attendance', 'manage_stock_adjustment', 'manage_batches', 'manage_carwash', 'manage_kitchen'
      ];
      
      if (formData.password && formData.password !== formData.confirmPassword) {
          showAlert('Password Mismatch', 'Passwords do not match.');
          return;
      }
      
      if (editingAdmin) {
          const updatedUser = {
              ...editingAdmin,
              username: formData.username,
              name: formData.name,
              allowedBusinessTypes: formData.allowedBusinessTypes,
              permissions: ALL_ADMIN_PERMS
          };
          if (formData.password) {
              updatedUser.password = formData.password;
              updatedUser.requiresPasswordChange = false;
          }
          updateUser(updatedUser);
      } else {
          if (users.find(u => u.username.toLowerCase() === formData.username.toLowerCase())) {
              showAlert('Duplicate Username', 'Username already exists.');
              return;
          }
          addUser({
              id: Date.now().toString(),
              username: formData.username,
              name: formData.name,
              password: formData.password || 'password',
              requiresPasswordChange: false,
              role: UserRole.ADMIN,
              permissions: ALL_ADMIN_PERMS,
              allowedBusinessTypes: formData.allowedBusinessTypes
          });
      }
      setIsModalOpen(false);
  };

  const toggleBusinessType = (type: BusinessType) => {
      if (formData.allowedBusinessTypes.includes(type)) {
          setFormData(prev => ({ ...prev, allowedBusinessTypes: prev.allowedBusinessTypes.filter(t => t !== type) }));
      } else {
          setFormData(prev => ({ ...prev, allowedBusinessTypes: [...prev.allowedBusinessTypes, type] }));
      }
  };

  const handleUpdateActiveTrial = async (numDays: number) => {
      const clampedDays = Math.min(365, Math.max(1, Math.round(Number(numDays) || 14)));
      const updatedPricing = {
          monthlyFeeTZS: Number(pricingState.monthlyFeeTZS) || settings.subscriptionPricing?.monthlyFeeTZS || 30000,
          quarterlyFeeTZS: Number(pricingState.quarterlyFeeTZS) || settings.subscriptionPricing?.quarterlyFeeTZS || 80000,
          semiAnnualFeeTZS: Number(pricingState.semiAnnualFeeTZS) || settings.subscriptionPricing?.semiAnnualFeeTZS || 150000,
          annualFeeTZS: Number(pricingState.annualFeeTZS) || settings.subscriptionPricing?.annualFeeTZS || 280000,
          trialDurationDays: clampedDays,
          packages: packageConfigs
      };

      setPricingState({
          monthlyFeeTZS: updatedPricing.monthlyFeeTZS,
          quarterlyFeeTZS: updatedPricing.quarterlyFeeTZS,
          semiAnnualFeeTZS: updatedPricing.semiAnnualFeeTZS,
          annualFeeTZS: updatedPricing.annualFeeTZS,
          trialDurationDays: clampedDays
      });

      try {
          await authFetch('/api/vendor/trial-config', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                  trialDurationDays: clampedDays,
                  subscriptionPricing: updatedPricing
              })
          });
      } catch (e) {
          console.warn('Failed to persist vendor trial config:', e);
      }

      updateSettings({
          ...settings,
          defaultTrialDays: clampedDays,
          subscriptionPricing: updatedPricing,
          license: {
              ...settings.license,
              type: 'TRIAL',
              trialDurationDays: clampedDays,
              startDate: new Date().toISOString(),
              licenseKey: ''
          }
      });
      setUpdateFeedback(
          settings.language === 'sw' 
              ? `Muda wa majaribio umewekwa kuwa siku ${clampedDays}! Mtumiaji yeyote mpya atakayejisajili atapata siku ${clampedDays} za matumizi bure.` 
              : `Global trial policy updated to ${clampedDays} days! Every new user who registers will receive exactly ${clampedDays} trial days.`
      );
      setTimeout(() => setUpdateFeedback(''), 5000);
  };

  // Security Check: Guard page strictly to vendor account only
  if (user?.role !== 'VENDOR' && user?.username !== 'vendor') {
      return (
        <div className="p-6 sm:p-12 max-w-2xl mx-auto my-12 bg-white dark:bg-slate-900 rounded-[2.5rem] border border-gray-100 dark:border-slate-800 shadow-xl text-center space-y-6">
          <div className="w-16 h-16 bg-blue-50 dark:bg-blue-950/50 text-[#007AFF] rounded-3xl flex items-center justify-center mx-auto shadow-sm">
            <ShieldCheck className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-black text-gray-900 dark:text-white">
              {settings.language === 'sw' ? 'Akaunti ya Vendor Inahitajika' : 'Vendor Access Required'}
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed max-w-lg mx-auto">
              {settings.language === 'sw'
                ? 'Mipangilio ya API za DaliPay na bei za vifurushi vya subscription inalindwa na inasimamiwa kwenye akaunti ya mtoa mfumo (Vendor) pekee, ili malipo yote ya wateja yaingie moja kwa moja kwenye akaunti ya Vendor kwenye DaliPay.'
                : 'DaliPay API gateway configurations and subscription pricing are securely restricted to the System Vendor account only.'}
            </p>
          </div>
          <p className="text-xs font-semibold text-gray-400 dark:text-slate-500">
            {settings.language === 'sw'
              ? 'Tafadhali toka (Logout) na uingie kupitia ukurasa wa Login kwa kutumia akaunti ya Vendor.'
              : 'Please sign out and log in with your Vendor account on the Login screen.'}
          </p>
        </div>
      );
  }

  const generateRandomString = (length: number) => {
      const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
      let result = '';
      for (let i = 0; i < length; i++) {
          result += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      return result;
  };

  const handleGenerate = () => {
      let key = '';
      const randomSuffix = generateRandomString(8); // 8 chars of randomness

      if (keyType === 'LIFETIME') {
          // Format: NEXUS-PRO-LIFE-{RANDOM}
          key = `NEXUS-PRO-LIFE-${randomSuffix}`;
      } else {
          // Format: NEXUS-TRIAL-{DAYS}-{RANDOM}
          key = `NEXUS-TRIAL-${days}-${randomSuffix}`;
      }
      setGeneratedKey(key);
      setIsCopied(false);
  };

  const copyToClipboard = () => {
      navigator.clipboard.writeText(generatedKey);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
  };

  const handleUpdateBusinessType = (type: BusinessType) => {
      updateSettings({
          ...settings,
          businessType: type
      });
      setUpdateFeedback(
          settings.language === 'sw' 
              ? `Aina ya biashara imesasishwa kuwa ${type === 'RETAIL' ? 'Biashara ya Rejareja' : type === 'RESTAURANT' ? 'Mgahawa / Cafe' : type === 'PHARMACY' ? 'Duka la Dawa / Pharmacy' : type === 'STATIONERY' ? 'Stationery / Ofisi' : type === 'CAR_WASH' ? 'Kuosha Magari / Car Wash' : 'Taasisi ya Mikopo / Microfinance'}!` 
              : `Business type successfully updated to ${type === 'RETAIL' ? 'General Retail' : type === 'RESTAURANT' ? 'Restaurant / Cafe' : type === 'PHARMACY' ? 'Pharmacy / Drug Store' : type === 'STATIONERY' ? 'Stationery / Office' : type === 'CAR_WASH' ? 'Car Wash & Auto Care' : 'Microfinance / Money Lending'}!`
      );
      setTimeout(() => setUpdateFeedback(''), 4000);
  };

  return (
    <div className="px-3 sm:px-4 md:px-5 py-4 space-y-5 md:space-y-6 w-full">
      {/* Vendor Portal Main Header & Quick Status */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-6 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-xs">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-50 dark:bg-blue-950/60 text-[#007AFF] text-xs font-bold uppercase tracking-wider mb-2">
            <ShieldCheck className="w-4 h-4" />
            <span>{settings.language === 'sw' ? 'Akaunti ya Mtoa Mfumo (Vendor)' : 'System Vendor Portal'}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black text-gray-900 dark:text-white tracking-tight">
            {settings.language === 'sw' ? 'Vendor Portal & DaliPay API' : 'Vendor Portal & DaliPay API'}
          </h1>
          <p className="text-gray-500 dark:text-gray-400 mt-1 text-sm font-medium max-w-2xl">
            {settings.language === 'sw' 
              ? 'Sanidi API za DaliPay (Merchant ID, API Key, Webhooks), rekebisha bei za vifurushi vya subscription, fuatilia malipo na dhibiti leseni za wateja.'
              : 'Configure DaliPay Gateway APIs, manage client subscription pricing, monitor payment transactions, and issue licenses.'}
          </p>
        </div>

        {/* Quick Status Pills: DaliPay & EmailJS OTP */}
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('EMAILJS')}
            className="flex items-center gap-3 bg-slate-50 dark:bg-slate-800/80 hover:border-[#007AFF] p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-left transition-all cursor-pointer"
          >
            <div className={`p-2.5 rounded-xl ${requireRegistrationOtp ? (isEmailJSReady ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50' : 'bg-amber-50 text-amber-600 dark:bg-amber-950/50') : 'bg-blue-50 text-blue-600 dark:bg-blue-950/50'}`}>
              <Mail className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-gray-400 uppercase">
                  {settings.language === 'sw' ? 'Usajili OTP:' : 'Reg OTP:'}
                </span>
                <span className={`text-[11px] font-extrabold px-2 py-0.5 rounded-full ${requireRegistrationOtp ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300' : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'}`}>
                  {requireRegistrationOtp
                    ? (settings.language === 'sw' ? 'IMEWASHWA (Kwa OTP)' : 'ON (OTP)')
                    : (settings.language === 'sw' ? 'IMEZIMWA (Bila OTP)' : 'OFF (No OTP)')}
                </span>
              </div>
              <p className="text-xs font-bold text-gray-700 dark:text-gray-300 mt-0.5">
                {isEmailJSReady ? 'EmailJS: Tayari (Click kubadili)' : 'Bofya kudhibiti OTP & EmailJS'}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-3 bg-slate-50 dark:bg-slate-800/80 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700">
            <div className={`p-2.5 rounded-xl ${isDaliPayReady ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50' : 'bg-amber-50 text-amber-600 dark:bg-amber-950/50'}`}>
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-gray-400 uppercase">DaliPay Gateway:</span>
                <span className={`text-[11px] font-extrabold px-2 py-0.5 rounded-full ${daliPayState.environment === 'live' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300'}`}>
                  {daliPayState.environment === 'live' ? 'PRODUCTION (Live)' : 'SANDBOX (Test)'}
                </span>
              </div>
              <p className="text-xs font-bold text-gray-700 dark:text-gray-300 mt-0.5">
                {isDaliPayReady
                  ? (daliPayState.configuredViaEnv ? 'API Keys: Zimesanidiwa (.env)' : 'API Keys: Zimehifadhiwa Salama')
                  : 'API Keys: Bado hazijawekwa'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('SYSTEM_HEALTH')}
            className="flex items-center gap-3 bg-slate-50 dark:bg-slate-800/80 hover:border-[#007AFF] p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-left transition-all cursor-pointer"
          >
            <div className={`p-2.5 rounded-xl ${
              !systemHealth
                ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/50'
                : systemHealth.overallStatus === 'CRITICAL'
                  ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/50'
                  : systemHealth.overallStatus === 'WARNING'
                    ? 'bg-amber-50 text-amber-600 dark:bg-amber-950/50'
                    : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50'
            }`}>
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-gray-400 uppercase">
                  {settings.language === 'sw' ? 'Database & Seva:' : 'DB & Server:'}
                </span>
                <span className={`text-[11px] font-extrabold px-2 py-0.5 rounded-full ${
                  !systemHealth
                    ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                    : systemHealth.overallStatus === 'CRITICAL'
                      ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-300'
                      : systemHealth.overallStatus === 'WARNING'
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300'
                        : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300'
                }`}>
                  {!systemHealth
                    ? (isLoadingSystemHealth ? 'INAPIMA...' : 'KAGUA')
                    : systemHealth.overallStatus === 'CRITICAL'
                      ? 'TATIZO'
                      : systemHealth.overallStatus === 'WARNING'
                        ? 'TAHADHARI'
                        : 'SALAMA'}
                </span>
              </div>
              <p className="text-xs font-bold text-gray-700 dark:text-gray-300 mt-0.5">
                {systemHealth?.storage?.disk?.available
                  ? `Disk: ${(systemHealth.storage.disk.usedBytes / (1024 ** 3)).toFixed(1)} / ${(systemHealth.storage.disk.totalBytes / (1024 ** 3)).toFixed(0)} GB (${systemHealth.storage.disk.usedPercent}%)`
                  : (settings.language === 'sw' ? 'Bofya kuona afya ya DB & Storage' : 'Click to inspect DB & Storage')}
              </p>
            </div>
          </button>
        </div>
      </div>
      
      {/* Tab Navigation: DaliPay is the FIRST & DEFAULT Tab */}
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 dark:border-slate-800 pb-3">
          <button
              onClick={() => setActiveTab('DALIPAY')}
              className={`px-5 py-3 rounded-2xl font-bold text-sm transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'DALIPAY' 
                  ? 'bg-[#007AFF] text-white shadow-md shadow-blue-500/25 ring-2 ring-[#007AFF]/20' 
                  : 'bg-white dark:bg-slate-900 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-800 border border-gray-200 dark:border-slate-800'
              }`}
          >
              <CreditCard className="w-4 h-4" />
              <span>{settings.language === 'sw' ? 'Mipangilio ya DaliPay API & Vifurushi' : 'DaliPay API & Subscriptions'}</span>
              <span className={`text-[10px] uppercase font-black px-2 py-0.5 rounded-full ml-1 ${
                activeTab === 'DALIPAY' ? 'bg-white text-[#007AFF]' : 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
              }`}>
                {settings.language === 'sw' ? 'Kuu' : 'Main'}
              </span>
          </button>

          <button
              onClick={() => setActiveTab('OWNERS')}
              className={`px-5 py-3 rounded-2xl font-bold text-sm transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'OWNERS' 
                  ? 'bg-[#007AFF] text-white shadow-md shadow-blue-500/25 ring-2 ring-[#007AFF]/20' 
                  : 'bg-white dark:bg-slate-900 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-800 border border-gray-200 dark:border-slate-800'
              }`}
          >
              <Building2 className="w-4 h-4" />
              <span>{settings.language === 'sw' ? 'Wamiliki wa Biashara (Subscriptions)' : 'Business Owners & Subscriptions'}</span>
              <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ml-1 ${
                activeTab === 'OWNERS' ? 'bg-white text-[#007AFF]' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
              }`}>
                {ownersSummary.total}
              </span>
          </button>

          <button
              onClick={() => setActiveTab('TRANSACTIONS')}
              className={`px-5 py-3 rounded-2xl font-bold text-sm transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'TRANSACTIONS' 
                  ? 'bg-[#007AFF] text-white shadow-md shadow-blue-500/25 ring-2 ring-[#007AFF]/20' 
                  : 'bg-white dark:bg-slate-900 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-800 border border-gray-200 dark:border-slate-800'
              }`}
          >
              <TrendingUp className="w-4 h-4" />
              <span>{settings.language === 'sw' ? 'Miamala & Mapato (Date Range)' : 'Transactions & Revenue'}</span>
              <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ml-1 ${
                activeTab === 'TRANSACTIONS' ? 'bg-white text-[#007AFF]' : 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
              }`}>
                {transactions.length}
              </span>
          </button>

          <button
              onClick={() => setActiveTab('VISITORS')}
              className={`px-5 py-3 rounded-2xl font-bold text-sm transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'VISITORS' 
                  ? 'bg-[#007AFF] text-white shadow-md shadow-blue-500/25 ring-2 ring-[#007AFF]/20' 
                  : 'bg-white dark:bg-slate-900 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-800 border border-gray-200 dark:border-slate-800'
              }`}
          >
              <MapPin className="w-4 h-4" />
              <span>{settings.language === 'sw' ? 'Watembeleaji (Mabara & Mikoa TZ)' : 'Visitors (Continents & TZ Regions)'}</span>
          </button>

          <button
              onClick={() => setActiveTab('ANNOUNCEMENTS')}
              className={`px-5 py-3 rounded-2xl font-bold text-sm transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'ANNOUNCEMENTS'
                  ? 'bg-[#007AFF] text-white shadow-md shadow-blue-500/25 ring-2 ring-[#007AFF]/20'
                  : 'bg-white dark:bg-slate-900 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-800 border border-gray-200 dark:border-slate-800'
              }`}
          >
              <Megaphone className="w-4 h-4" />
              <span>{settings.language === 'sw' ? 'Matangazo (Header Ticker)' : 'Announcements (Header Ticker)'}</span>
              <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ml-1 ${
                activeTab === 'ANNOUNCEMENTS'
                  ? 'bg-white text-[#007AFF]'
                  : isAnnouncementActive
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                    : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
              }`}>
                {isAnnouncementActive ? 'ON' : 'OFF'}
              </span>
          </button>

          <button
              onClick={() => setActiveTab('WEBSITE')}
              className={`px-5 py-3 rounded-2xl font-bold text-sm transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'WEBSITE'
                  ? 'bg-[#007AFF] text-white shadow-md shadow-blue-500/25 ring-2 ring-[#007AFF]/20'
                  : 'bg-white dark:bg-slate-900 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-800 border border-gray-200 dark:border-slate-800'
              }`}
          >
              <Globe className="w-4 h-4" />
              <span>{settings.language === 'sw' ? 'Tovuti, Vifurushi & Kuhusu Sisi' : 'Home Page, Packages & Info'}</span>
          </button>

          <button
              onClick={() => setActiveTab('EMAILJS')}
              className={`px-5 py-3 rounded-2xl font-bold text-sm transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'EMAILJS' 
                  ? 'bg-[#007AFF] text-white shadow-md shadow-blue-500/25 ring-2 ring-[#007AFF]/20' 
                  : 'bg-white dark:bg-slate-900 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-800 border border-gray-200 dark:border-slate-800'
              }`}
          >
              <Mail className="w-4 h-4" />
              <span>{settings.language === 'sw' ? 'OTP ya Usajili & EmailJS' : 'Registration OTP & EmailJS'}</span>
              <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ml-1 ${
                activeTab === 'EMAILJS'
                  ? 'bg-white text-[#007AFF]'
                  : requireRegistrationOtp
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                    : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
              }`}>
                {requireRegistrationOtp
                  ? (settings.language === 'sw' ? 'OTP ON' : 'OTP ON')
                  : (settings.language === 'sw' ? 'OTP OFF' : 'OTP OFF')}
              </span>
          </button>

          <button
              onClick={() => setActiveTab('LICENSE')}
              className={`px-5 py-3 rounded-2xl font-bold text-sm transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'LICENSE' 
                  ? 'bg-[#007AFF] text-white shadow-md shadow-blue-500/25 ring-2 ring-[#007AFF]/20' 
                  : 'bg-white dark:bg-slate-900 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-800 border border-gray-200 dark:border-slate-800'
              }`}
          >
              <ShieldCheck className="w-4 h-4" />
              <span>{settings.language === 'sw' ? 'Leseni & Aina ya Biashara' : 'License & Business Type'}</span>
          </button>

          <button
              onClick={() => setActiveTab('ADMINS')}
              className={`px-5 py-3 rounded-2xl font-bold text-sm transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'ADMINS' 
                  ? 'bg-[#007AFF] text-white shadow-md shadow-blue-500/25 ring-2 ring-[#007AFF]/20' 
                  : 'bg-white dark:bg-slate-900 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-800 border border-gray-200 dark:border-slate-800'
              }`}
          >
              <Users className="w-4 h-4" />
              <span>{settings.language === 'sw' ? 'Wasimamizi Wakuu' : 'Super Admins'}</span>
          </button>

          <button
              onClick={() => setActiveTab('SYSTEM_HEALTH')}
              className={`px-5 py-3 rounded-2xl font-bold text-sm transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'SYSTEM_HEALTH' 
                  ? 'bg-[#007AFF] text-white shadow-md shadow-blue-500/25 ring-2 ring-[#007AFF]/20' 
                  : 'bg-white dark:bg-slate-900 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-800 border border-gray-200 dark:border-slate-800'
              }`}
          >
              <Activity className="w-4 h-4" />
              <span>{settings.language === 'sw' ? 'Afya ya Database & Storage' : 'DB Health & Storage'}</span>
              {systemHealth && (
                <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ml-1 ${
                  activeTab === 'SYSTEM_HEALTH'
                    ? 'bg-white text-[#007AFF]'
                    : systemHealth.overallStatus === 'CRITICAL'
                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                      : systemHealth.overallStatus === 'WARNING'
                        ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                        : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                }`}>
                  {systemHealth.overallStatus === 'CRITICAL' ? 'TATIZO' : systemHealth.overallStatus === 'WARNING' ? 'TAHADHARI' : 'SAWA'}
                </span>
              )}
          </button>

          <button
              onClick={() => setActiveTab('SMS')}
              className={`px-5 py-3 rounded-2xl font-bold text-sm transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'SMS'
                  ? 'bg-[#007AFF] text-white shadow-md shadow-blue-500/25 ring-2 ring-[#007AFF]/20'
                  : 'bg-white dark:bg-slate-900 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-800 border border-gray-200 dark:border-slate-800'
              }`}
          >
              <MessageSquare className="w-4 h-4" />
              <span>{settings.language === 'sw' ? 'SMS Pool & Vifurushi' : 'SMS Pool & Packages'}</span>
              {smsPoolBalance !== null && (
                <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ml-1 tabular-nums ${
                  activeTab === 'SMS'
                    ? 'bg-white text-[#007AFF]'
                    : 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                }`}>
                  {smsPoolBalance.toLocaleString()}
                </span>
              )}
          </button>

          <button
              onClick={() => setActiveTab('SYSTEM_BACKUP')}
              className={`px-5 py-3 rounded-2xl font-bold text-sm transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'SYSTEM_BACKUP'
                  ? 'bg-[#007AFF] text-white shadow-md shadow-blue-500/25 ring-2 ring-[#007AFF]/20'
                  : 'bg-white dark:bg-slate-900 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-800 border border-gray-200 dark:border-slate-800'
              }`}
          >
              <Database className="w-4 h-4" />
              <span>{settings.language === 'sw' ? 'Backup & Restore (Mfumo Mzima)' : 'Full System Backup & Restore'}</span>
              <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ml-1 ${
                activeTab === 'SYSTEM_BACKUP'
                  ? 'bg-white text-[#007AFF]'
                  : isAutoBackupActive
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                    : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
              }`}>
                {isAutoBackupActive ? 'AUTO' : 'DB'}
              </span>
          </button>
      </div>

      {activeTab === 'WEBSITE' && (() => {
          const planMeta: { id: SubscriptionPlan; label: string; period: string }[] = [
              { id: 'TRIAL', label: 'Majaribio (Trial)', period: `Siku ${pricingState.trialDurationDays || 14}` },
              { id: 'MONTHLY', label: 'Mwezi 1', period: 'Monthly' },
              { id: 'QUARTERLY', label: 'Miezi 3', period: 'Quarterly' },
              { id: 'SEMI_ANNUAL', label: 'Miezi 6', period: 'Semi-Annual' },
              { id: 'ANNUAL', label: 'Mwaka 1 (VIP)', period: 'Annual' },
          ];
          const activePkg = packageConfigs[selectedPackagePlan] || {
              maxUsers: 0,
              maxBranches: 0,
              maxItems: 0,
              tagline: '',
              showOnLanding: true,
              features: []
          };
          const updateSelectedPkg = (patch: Partial<PackageLimitsAndFeatures>) => {
              setPackageConfigs(prev => ({
                  ...prev,
                  [selectedPackagePlan]: {
                      ...(prev[selectedPackagePlan] || {}),
                      ...patch
                  }
              }));
          };
          const formatLimitPreview = (val: number | null | undefined, singular: string, plural: string) => {
              const n = Number(val || 0);
              if (!Number.isFinite(n) || n <= 0) return `${plural} bila kikomo`;
              return `${n === 1 ? singular : plural} hadi ${n.toLocaleString()}`;
          };

          const handleSaveWebsiteAndPackages = async (e: React.FormEvent) => {
              e.preventDefault();
              setIsSavingWebsiteConfig(true);
              setWebsiteSaveMsg('');
              setWebsiteErrorMsg('');
              try {
                  const clampedTrialDays = Math.min(365, Math.max(1, Math.round(Number(pricingState.trialDurationDays) || 14)));
                  const updatedPricing = {
                      monthlyFeeTZS: Number(pricingState.monthlyFeeTZS) || 30000,
                      quarterlyFeeTZS: Number(pricingState.quarterlyFeeTZS) || 80000,
                      semiAnnualFeeTZS: Number(pricingState.semiAnnualFeeTZS) || 150000,
                      annualFeeTZS: Number(pricingState.annualFeeTZS) || 280000,
                      trialDurationDays: clampedTrialDays,
                      packages: packageConfigs
                  };
                  const cleanedSiteInfo: PlatformSiteInfo = {
                      aboutBadge: (siteInfoState.aboutBadge || 'Kuhusu Sisi').trim(),
                      aboutTitle: (siteInfoState.aboutTitle || '').trim(),
                      aboutDescription: (siteInfoState.aboutDescription || '').trim(),
                      aboutMission: (siteInfoState.aboutMission || '').trim(),
                      aboutHighlights: (siteInfoState.aboutHighlights || []).map(h => h.trim()).filter(Boolean),
                      contactPhone: (siteInfoState.contactPhone || '').trim(),
                      contactWhatsApp: (siteInfoState.contactWhatsApp || '').trim(),
                      contactEmail: (siteInfoState.contactEmail || '').trim(),
                      workingHours: (siteInfoState.workingHours || '').trim(),
                      weekendHours: (siteInfoState.weekendHours || '').trim(),
                      locationTitle: (siteInfoState.locationTitle || 'Ofisi Zetu Kuu').trim(),
                      locationAddress: (siteInfoState.locationAddress || '').trim(),
                      locationCity: (siteInfoState.locationCity || '').trim(),
                      mapUrl: (siteInfoState.mapUrl || '').trim()
                  };

                  const res = await authFetch('/api/settings', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                          defaultTrialDays: clampedTrialDays,
                          subscriptionPricing: updatedPricing,
                          platformSiteInfo: cleanedSiteInfo
                      })
                  });
                  const json = await res.json().catch(() => ({}));
                  if (!res.ok) {
                      throw new Error(json?.error || 'Imeshindwa kuhifadhi mipangilio ya tovuti na vifurushi.');
                  }

                  const savedPricing = json?.settings?.subscriptionPricing || updatedPricing;
                  const savedSiteInfo = json?.settings?.platformSiteInfo || cleanedSiteInfo;
                  setSiteInfoState(savedSiteInfo);
                  updateSettings({
                      ...settings,
                      defaultTrialDays: clampedTrialDays,
                      subscriptionPricing: savedPricing,
                      platformSiteInfo: savedSiteInfo
                  });
                  setWebsiteSaveMsg('Sifa za Vifurushi (Watumiaji, Matawi, Bidhaa), Kuhusu Sisi, Mawasiliano na Mahali zimehifadhiwa na zitaonekana moja kwa moja kwenye Home Page!');
                  setTimeout(() => setWebsiteSaveMsg(''), 6000);
              } catch (err: any) {
                  setWebsiteErrorMsg(err?.message || 'Hitilafu imetokea wakati wa kuhifadhi.');
              } finally {
                  setIsSavingWebsiteConfig(false);
              }
          };

          return (
              <form onSubmit={handleSaveWebsiteAndPackages} className="space-y-6 animate-in fade-in duration-200">
                  {/* Top Info Banner */}
                  <div className="bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="space-y-2 max-w-2xl">
                          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/20 text-blue-200 text-xs font-bold uppercase tracking-wider border border-blue-400/25">
                              <Globe className="w-3.5 h-3.5" />
                              <span>Maudhui ya Home Page & Vifurushi</span>
                          </div>
                          <h2 className="text-2xl sm:text-3xl font-black tracking-tight">
                              Simamia Vifurushi, Kuhusu Sisi, Mawasiliano & Mahali
                          </h2>
                          <p className="text-blue-100/85 text-xs sm:text-sm leading-relaxed">
                              Weka idadi ya watumiaji, matawi, bidhaa (items) na sifa (features) za kila kifurushi, pamoja na taarifa za Kuhusu Sisi, Mawasiliano na Anwani ya Ofisi vinavyoonekana kwa wageni wote kwenye Home Page.
                          </p>
                      </div>
                      <button
                          type="submit"
                          disabled={isSavingWebsiteConfig}
                          className="px-6 py-3.5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-black rounded-2xl text-sm shadow-lg flex items-center justify-center gap-2 shrink-0 cursor-pointer transition-all"
                      >
                          <Save className="w-4 h-4" />
                          <span>{isSavingWebsiteConfig ? 'Inahifadhi...' : 'Hifadhi Yote (Home Page)'}</span>
                      </button>
                  </div>

                  {websiteErrorMsg && (
                      <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-bold flex items-center gap-2">
                          <AlertCircle className="w-5 h-5 shrink-0" />
                          <span>{websiteErrorMsg}</span>
                      </div>
                  )}
                  {websiteSaveMsg && (
                      <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-bold flex items-center gap-2">
                          <CheckCircle2 className="w-5 h-5 shrink-0" />
                          <span>{websiteSaveMsg}</span>
                      </div>
                  )}

                  {/* PART 1: Subscription Packages Limits (Users, Branches, Items) & Features */}
                  <div className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-xs p-6 sm:p-8 space-y-6">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-gray-100 dark:border-slate-800">
                          <div>
                              <h3 className="text-xl font-black text-gray-900 dark:text-white flex items-center gap-2">
                                  <Crown className="w-5 h-5 text-amber-500" />
                                  <span>Vifurushi vya Subscription (Watumiaji, Matawi, Bidhaa & Features)</span>
                              </h3>
                              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                                  Chagua kifurushi hapa chini urekebishe kikomo cha watumiaji, matawi, bidhaa na orodha ya sifa zake zinazoonekana kwenye Home Page.
                              </p>
                          </div>
                      </div>

                      {/* Plan Switcher Pills */}
                      <div className="flex flex-wrap gap-2">
                          {planMeta.map(pm => {
                              const isSelected = selectedPackagePlan === pm.id;
                              const pkgVisible = packageConfigs[pm.id]?.showOnLanding !== false;
                              return (
                                  <button
                                      key={pm.id}
                                      type="button"
                                      onClick={() => setSelectedPackagePlan(pm.id)}
                                      className={`px-4 py-2.5 rounded-2xl text-xs font-bold transition-all flex items-center gap-2 border cursor-pointer ${
                                          isSelected
                                              ? 'bg-blue-600 text-white border-blue-600 shadow-md shadow-blue-600/20'
                                              : 'bg-gray-50 dark:bg-slate-800 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-slate-700 hover:border-blue-400'
                                      }`}
                                  >
                                      <span>{pm.label}</span>
                                      <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${isSelected ? 'bg-white/20 text-white' : pkgVisible ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-200 text-gray-500'}`}>
                                          {pkgVisible ? 'Home' : 'Hidden'}
                                      </span>
                                  </button>
                              );
                          })}
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                          {/* Left 8 cols: Selected Plan Editor */}
                          <div className="lg:col-span-8 space-y-5 bg-slate-50/70 dark:bg-slate-800/50 p-5 sm:p-6 rounded-2xl border border-gray-200/80 dark:border-slate-700">
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                  <h4 className="font-black text-base text-gray-900 dark:text-white">
                                      Hariri Kifurushi: {planMeta.find(p => p.id === selectedPackagePlan)?.label}
                                  </h4>
                                  <label className="inline-flex items-center gap-2 cursor-pointer bg-white dark:bg-slate-900 px-3 py-1.5 rounded-xl border border-gray-200 dark:border-slate-700">
                                      <input
                                          type="checkbox"
                                          checked={activePkg.showOnLanding !== false}
                                          onChange={(e) => updateSelectedPkg({ showOnLanding: e.target.checked })}
                                          className="rounded text-blue-600"
                                      />
                                      <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                                          Onyesha kwenye Home Page
                                      </span>
                                  </label>
                              </div>

                              {/* Price / Duration */}
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                  {selectedPackagePlan === 'TRIAL' ? (
                                      <div>
                                          <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 uppercase mb-1">
                                              Siku za Majaribio Bure (Days)
                                          </label>
                                          <input
                                              type="number"
                                              min={1}
                                              max={365}
                                              value={pricingState.trialDurationDays}
                                              onChange={(e) => setPricingState(p => ({ ...p, trialDurationDays: Number(e.target.value) || 1 }))}
                                              className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-sm font-bold text-gray-900 dark:text-white"
                                          />
                                      </div>
                                  ) : (
                                      <div>
                                          <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 uppercase mb-1">
                                              Bei ya Kifurushi (TZS)
                                          </label>
                                          <input
                                              type="number"
                                              min={0}
                                              value={
                                                  selectedPackagePlan === 'MONTHLY' ? pricingState.monthlyFeeTZS :
                                                  selectedPackagePlan === 'QUARTERLY' ? pricingState.quarterlyFeeTZS :
                                                  selectedPackagePlan === 'SEMI_ANNUAL' ? pricingState.semiAnnualFeeTZS :
                                                  pricingState.annualFeeTZS
                                              }
                                              onChange={(e) => {
                                                  const v = Number(e.target.value) || 0;
                                                  setPricingState(p => ({
                                                      ...p,
                                                      ...(selectedPackagePlan === 'MONTHLY' ? { monthlyFeeTZS: v } :
                                                          selectedPackagePlan === 'QUARTERLY' ? { quarterlyFeeTZS: v } :
                                                          selectedPackagePlan === 'SEMI_ANNUAL' ? { semiAnnualFeeTZS: v } :
                                                          { annualFeeTZS: v })
                                                  }));
                                              }}
                                              className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-sm font-bold text-gray-900 dark:text-white"
                                          />
                                      </div>
                                  )}

                                  <div>
                                      <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 uppercase mb-1">
                                          Maelezo Mafupi (Tagline)
                                      </label>
                                      <input
                                          type="text"
                                          value={activePkg.tagline || ''}
                                          onChange={(e) => updateSelectedPkg({ tagline: e.target.value })}
                                          placeholder="Mf. Kwa biashara zinazokua haraka..."
                                          className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-sm text-gray-900 dark:text-white"
                                      />
                                  </div>
                              </div>

                              {/* 3 Core Resource Limits: Users, Branches, Items */}
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                  <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-gray-200 dark:border-slate-700">
                                      <label className="flex items-center gap-1.5 text-xs font-bold text-gray-700 dark:text-gray-200 mb-1.5">
                                          <Users className="w-3.5 h-3.5 text-blue-600" />
                                          <span>Idadi ya Watumiaji (Users)</span>
                                      </label>
                                      <input
                                          type="number"
                                          min={0}
                                          value={activePkg.maxUsers ?? 0}
                                          onChange={(e) => updateSelectedPkg({ maxUsers: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
                                          className="w-full px-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg text-sm font-black text-gray-900 dark:text-white"
                                      />
                                      <p className="text-[10px] text-gray-500 mt-1">
                                          Weka <strong>0</strong> = Bila Kikomo ({formatLimitPreview(activePkg.maxUsers, 'Mtumiaji', 'Watumiaji')})
                                      </p>
                                  </div>

                                  <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-gray-200 dark:border-slate-700">
                                      <label className="flex items-center gap-1.5 text-xs font-bold text-gray-700 dark:text-gray-200 mb-1.5">
                                          <Layers className="w-3.5 h-3.5 text-indigo-600" />
                                          <span>Idadi ya Matawi (Branches)</span>
                                      </label>
                                      <input
                                          type="number"
                                          min={0}
                                          value={activePkg.maxBranches ?? 0}
                                          onChange={(e) => updateSelectedPkg({ maxBranches: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
                                          className="w-full px-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg text-sm font-black text-gray-900 dark:text-white"
                                      />
                                      <p className="text-[10px] text-gray-500 mt-1">
                                          Weka <strong>0</strong> = Bila Kikomo ({formatLimitPreview(activePkg.maxBranches, 'Tawi', 'Matawi')})
                                      </p>
                                  </div>

                                  <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-gray-200 dark:border-slate-700">
                                      <label className="flex items-center gap-1.5 text-xs font-bold text-gray-700 dark:text-gray-200 mb-1.5">
                                          <Package className="w-3.5 h-3.5 text-emerald-600" />
                                          <span>Idadi ya Bidhaa (Items)</span>
                                      </label>
                                      <input
                                          type="number"
                                          min={0}
                                          value={activePkg.maxItems ?? 0}
                                          onChange={(e) => updateSelectedPkg({ maxItems: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
                                          className="w-full px-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg text-sm font-black text-gray-900 dark:text-white"
                                      />
                                      <p className="text-[10px] text-gray-500 mt-1">
                                          Weka <strong>0</strong> = Bila Kikomo ({formatLimitPreview(activePkg.maxItems, 'Bidhaa', 'Bidhaa/Items')})
                                      </p>
                                  </div>
                              </div>

                              {/* Editable Custom Features List */}
                              <div className="space-y-3">
                                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-200 uppercase">
                                      Sifa / Features za Kifurushi (Zitaonekana kwenye Home Page)
                                  </label>
                                  <div className="space-y-2">
                                      {(activePkg.features || []).map((feat, idx) => (
                                          <div key={idx} className="flex items-center gap-2">
                                              <input
                                                  type="text"
                                                  value={feat}
                                                  onChange={(e) => {
                                                      const nextList = [...(activePkg.features || [])];
                                                      nextList[idx] = e.target.value;
                                                      updateSelectedPkg({ features: nextList });
                                                  }}
                                                  className="flex-1 px-3.5 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-medium text-gray-900 dark:text-white"
                                              />
                                              <button
                                                  type="button"
                                                  onClick={() => {
                                                      const nextList = (activePkg.features || []).filter((_, i) => i !== idx);
                                                      updateSelectedPkg({ features: nextList });
                                                  }}
                                                  className="p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-xl"
                                                  title="Ondoa"
                                              >
                                                  <Trash2 className="w-4 h-4" />
                                              </button>
                                          </div>
                                      ))}
                                  </div>
                                  <div className="flex gap-2">
                                      <input
                                          type="text"
                                          value={newPackageFeatureText}
                                          onChange={(e) => setNewPackageFeatureText(e.target.value)}
                                          onKeyDown={(e) => {
                                              if (e.key === 'Enter') {
                                                  e.preventDefault();
                                                  const trimmed = newPackageFeatureText.trim();
                                                  if (trimmed) {
                                                      updateSelectedPkg({ features: [...(activePkg.features || []), trimmed] });
                                                      setNewPackageFeatureText('');
                                                  }
                                              }
                                          }}
                                          placeholder="Andika feature mpya (mf. Ripoti za SMS za Kila Siku)..."
                                          className="flex-1 px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white"
                                      />
                                      <button
                                          type="button"
                                          onClick={() => {
                                              const trimmed = newPackageFeatureText.trim();
                                              if (trimmed) {
                                                  updateSelectedPkg({ features: [...(activePkg.features || []), trimmed] });
                                                  setNewPackageFeatureText('');
                                              }
                                          }}
                                          className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 cursor-pointer"
                                      >
                                          <Plus className="w-4 h-4" />
                                          <span>Ongeza Feature</span>
                                      </button>
                                  </div>
                              </div>
                          </div>

                          {/* Right 4 cols: Live Home Card Preview */}
                          <div className="lg:col-span-4 bg-white dark:bg-slate-950 p-6 rounded-2xl border-2 border-blue-500/30 shadow-sm flex flex-col justify-between">
                              <div className="space-y-4">
                                  <span className="inline-block text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full bg-blue-50 text-blue-700">
                                      Mwonekano Kwenye Home Page
                                  </span>
                                  <div>
                                      <h4 className="text-lg font-black text-gray-900 dark:text-white">
                                          {planMeta.find(p => p.id === selectedPackagePlan)?.label}
                                      </h4>
                                      <p className="text-xs text-gray-500 mt-1">{activePkg.tagline}</p>
                                  </div>

                                  <div className="grid grid-cols-3 gap-2 text-center">
                                      <div className="p-2 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900">
                                          <p className="text-[10px] font-bold text-gray-500">Watumiaji</p>
                                          <p className="text-xs font-black text-blue-700 dark:text-blue-300 mt-0.5">
                                              {Number(activePkg.maxUsers || 0) <= 0 ? 'Bila Kikomo' : Number(activePkg.maxUsers).toLocaleString()}
                                          </p>
                                      </div>
                                      <div className="p-2 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900">
                                          <p className="text-[10px] font-bold text-gray-500">Matawi</p>
                                          <p className="text-xs font-black text-indigo-700 dark:text-indigo-300 mt-0.5">
                                              {Number(activePkg.maxBranches || 0) <= 0 ? 'Bila Kikomo' : Number(activePkg.maxBranches).toLocaleString()}
                                          </p>
                                      </div>
                                      <div className="p-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900">
                                          <p className="text-[10px] font-bold text-gray-500">Bidhaa</p>
                                          <p className="text-xs font-black text-emerald-700 dark:text-emerald-300 mt-0.5">
                                              {Number(activePkg.maxItems || 0) <= 0 ? 'Bila Kikomo' : Number(activePkg.maxItems).toLocaleString()}
                                          </p>
                                      </div>
                                  </div>

                                  <ul className="space-y-2 text-xs text-gray-600 dark:text-gray-300 pt-2">
                                      {(activePkg.features || []).map((f, i) => (
                                          <li key={i} className="flex items-start gap-2">
                                              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                                              <span>{f}</span>
                                          </li>
                                      ))}
                                  </ul>
                              </div>

                              <button
                                  type="submit"
                                  disabled={isSavingWebsiteConfig}
                                  className="mt-6 w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                              >
                                  <Save className="w-4 h-4" />
                                  <span>{isSavingWebsiteConfig ? 'Inahifadhi...' : 'Hifadhi Mabadiliko'}</span>
                              </button>
                          </div>
                      </div>
                  </div>

                  {/* PART 2: About Us, Contacts & Location */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                      {/* About Us Card */}
                      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-xs p-6 sm:p-8 space-y-5">
                          <div className="pb-3 border-b border-gray-100 dark:border-slate-800">
                              <h3 className="text-lg font-black text-gray-900 dark:text-white flex items-center gap-2">
                                  <Info className="w-5 h-5 text-blue-600" />
                                  <span>Kuhusu Sisi (About Us — Home Page)</span>
                              </h3>
                              <p className="text-xs text-gray-500 mt-0.5">
                                  Maelezo ya kampuni na mfumo yanayosomeka kwenye sehemu ya Kuhusu Sisi.
                              </p>
                          </div>

                          <div className="space-y-4">
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                  <div>
                                      <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 uppercase mb-1">Lebo (Badge)</label>
                                      <input
                                          type="text"
                                          value={siteInfoState.aboutBadge || ''}
                                          onChange={(e) => setSiteInfoState(s => ({ ...s, aboutBadge: e.target.value }))}
                                          placeholder="Kuhusu Sisi"
                                          className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm text-gray-900 dark:text-white"
                                      />
                                  </div>
                                  <div className="sm:col-span-2">
                                      <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 uppercase mb-1">Kichwa Kikuu (Title)</label>
                                      <input
                                          type="text"
                                          value={siteInfoState.aboutTitle || ''}
                                          onChange={(e) => setSiteInfoState(s => ({ ...s, aboutTitle: e.target.value }))}
                                          placeholder="Tunajenga Mfumo wa Kisasa wa Biashara"
                                          className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm font-bold text-gray-900 dark:text-white"
                                      />
                                  </div>
                              </div>

                              <div>
                                  <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 uppercase mb-1">Maelezo ya Kampuni (About Us)</label>
                                  <textarea
                                      rows={3}
                                      value={siteInfoState.aboutDescription || ''}
                                      onChange={(e) => setSiteInfoState(s => ({ ...s, aboutDescription: e.target.value }))}
                                      className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm text-gray-900 dark:text-white"
                                  />
                              </div>

                              <div>
                                  <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 uppercase mb-1">Dhamira Yetu (Mission)</label>
                                  <textarea
                                      rows={2}
                                      value={siteInfoState.aboutMission || ''}
                                      onChange={(e) => setSiteInfoState(s => ({ ...s, aboutMission: e.target.value }))}
                                      className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm text-gray-900 dark:text-white"
                                  />
                              </div>

                              <div className="space-y-2">
                                  <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 uppercase">Mambo Muhimu (Highlights)</label>
                                  {(siteInfoState.aboutHighlights || []).map((hl, idx) => (
                                      <div key={idx} className="flex items-center gap-2">
                                          <input
                                              type="text"
                                              value={hl}
                                              onChange={(e) => {
                                                  const next = [...(siteInfoState.aboutHighlights || [])];
                                                  next[idx] = e.target.value;
                                                  setSiteInfoState(s => ({ ...s, aboutHighlights: next }));
                                              }}
                                              className="flex-1 px-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white"
                                          />
                                          <button
                                              type="button"
                                              onClick={() => setSiteInfoState(s => ({
                                                  ...s,
                                                  aboutHighlights: (s.aboutHighlights || []).filter((_, i) => i !== idx)
                                              }))}
                                              className="p-2 text-rose-500 hover:bg-rose-50 rounded-xl"
                                          >
                                              <Trash2 className="w-4 h-4" />
                                          </button>
                                      </div>
                                  ))}
                                  <div className="flex gap-2">
                                      <input
                                          type="text"
                                          value={newHighlightText}
                                          onChange={(e) => setNewHighlightText(e.target.value)}
                                          placeholder="Ongeza hoja muhimu ya Kuhusu Sisi..."
                                          className="flex-1 px-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white"
                                      />
                                      <button
                                          type="button"
                                          onClick={() => {
                                              const v = newHighlightText.trim();
                                              if (v) {
                                                  setSiteInfoState(s => ({ ...s, aboutHighlights: [...(s.aboutHighlights || []), v] }));
                                                  setNewHighlightText('');
                                              }
                                          }}
                                          className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl flex items-center gap-1 cursor-pointer"
                                      >
                                          <Plus className="w-3.5 h-3.5" />
                                          <span>Ongeza</span>
                                      </button>
                                  </div>
                              </div>
                          </div>
                      </div>

                      {/* Contacts & Location Card */}
                      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-xs p-6 sm:p-8 space-y-5">
                          <div className="pb-3 border-b border-gray-100 dark:border-slate-800">
                              <h3 className="text-lg font-black text-gray-900 dark:text-white flex items-center gap-2">
                                  <MapPin className="w-5 h-5 text-emerald-600" />
                                  <span>Mawasiliano & Mahali (Contacts & Location)</span>
                              </h3>
                              <p className="text-xs text-gray-500 mt-0.5">
                                  Namba za simu, barua pepe, saa za kazi na anwani ya ofisi zinazoonekana kwenye Home Page na Footer.
                              </p>
                          </div>

                          <div className="space-y-4">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                  <div>
                                      <label className="flex items-center gap-1 text-xs font-bold text-gray-600 dark:text-gray-300 uppercase mb-1">
                                          <Phone className="w-3.5 h-3.5 text-emerald-600" />
                                          <span>Simu Kuu (Phone)</span>
                                      </label>
                                      <input
                                          type="text"
                                          value={siteInfoState.contactPhone || ''}
                                          onChange={(e) => setSiteInfoState(s => ({ ...s, contactPhone: e.target.value }))}
                                          placeholder="+255 656 040 073"
                                          className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm font-bold text-gray-900 dark:text-white"
                                      />
                                  </div>
                                  <div>
                                      <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 uppercase mb-1">WhatsApp</label>
                                      <input
                                          type="text"
                                          value={siteInfoState.contactWhatsApp || ''}
                                          onChange={(e) => setSiteInfoState(s => ({ ...s, contactWhatsApp: e.target.value }))}
                                          placeholder="+255 656 040 073"
                                          className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm font-bold text-gray-900 dark:text-white"
                                      />
                                  </div>
                              </div>

                              <div>
                                  <label className="flex items-center gap-1 text-xs font-bold text-gray-600 dark:text-gray-300 uppercase mb-1">
                                      <Mail className="w-3.5 h-3.5 text-indigo-600" />
                                      <span>Barua Pepe (Support Email)</span>
                                  </label>
                                  <input
                                      type="email"
                                      value={siteInfoState.contactEmail || ''}
                                      onChange={(e) => setSiteInfoState(s => ({ ...s, contactEmail: e.target.value }))}
                                      placeholder="customercare@nexuspos.co.tz"
                                      className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm text-gray-900 dark:text-white"
                                  />
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                  <div>
                                      <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 uppercase mb-1">Saa za Kazi (Weekdays)</label>
                                      <input
                                          type="text"
                                          value={siteInfoState.workingHours || ''}
                                          onChange={(e) => setSiteInfoState(s => ({ ...s, workingHours: e.target.value }))}
                                          placeholder="Jumatatu - Jumamosi: 8:00 - 17:00"
                                          className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white"
                                      />
                                  </div>
                                  <div>
                                      <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 uppercase mb-1">Mwisho wa Wiki (Weekend)</label>
                                      <input
                                          type="text"
                                          value={siteInfoState.weekendHours || ''}
                                          onChange={(e) => setSiteInfoState(s => ({ ...s, weekendHours: e.target.value }))}
                                          placeholder="Jumapili: Dharura Pekee"
                                          className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white"
                                      />
                                  </div>
                              </div>

                              <div className="pt-2 border-t border-gray-100 dark:border-slate-800 space-y-3">
                                  <div>
                                      <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 uppercase mb-1">Jina la Ofisi (Location Title)</label>
                                      <input
                                          type="text"
                                          value={siteInfoState.locationTitle || ''}
                                          onChange={(e) => setSiteInfoState(s => ({ ...s, locationTitle: e.target.value }))}
                                          placeholder="Ofisi Zetu Kuu"
                                          className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm text-gray-900 dark:text-white"
                                      />
                                  </div>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                      <div>
                                          <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 uppercase mb-1">Anwani / Mtaa (Address)</label>
                                          <input
                                              type="text"
                                              value={siteInfoState.locationAddress || ''}
                                              onChange={(e) => setSiteInfoState(s => ({ ...s, locationAddress: e.target.value }))}
                                              placeholder="Sinza Kumekucha / Sinza Palestina"
                                              className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm text-gray-900 dark:text-white"
                                          />
                                      </div>
                                      <div>
                                          <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 uppercase mb-1">Mji & Nchi (City / Country)</label>
                                          <input
                                              type="text"
                                              value={siteInfoState.locationCity || ''}
                                              onChange={(e) => setSiteInfoState(s => ({ ...s, locationCity: e.target.value }))}
                                              placeholder="Dar es Salaam, Tanzania"
                                              className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm text-gray-900 dark:text-white"
                                          />
                                      </div>
                                  </div>
                                  <div>
                                      <label className="block text-xs font-bold text-gray-600 dark:text-gray-300 uppercase mb-1">Kiungo cha Google Maps (Hiari)</label>
                                      <input
                                          type="url"
                                          value={siteInfoState.mapUrl || ''}
                                          onChange={(e) => setSiteInfoState(s => ({ ...s, mapUrl: e.target.value }))}
                                          placeholder="https://maps.google.com/?q=Dar+es+Salaam"
                                          className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-mono text-gray-900 dark:text-white"
                                      />
                                  </div>
                              </div>

                              <button
                                  type="submit"
                                  disabled={isSavingWebsiteConfig}
                                  className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl text-sm shadow-md flex items-center justify-center gap-2 cursor-pointer"
                              >
                                  <Save className="w-4 h-4" />
                                  <span>{isSavingWebsiteConfig ? 'Inahifadhi...' : 'Hifadhi Taarifa za Tovuti & Vifurushi'}</span>
                              </button>
                          </div>
                      </div>
                  </div>
              </form>
          );
      })()}

      {activeTab === 'EMAILJS' && (
          <div className="space-y-6 animate-in fade-in duration-200">
              {/* Top Hero Banner */}
              <div className="relative overflow-hidden bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl">
                  <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
                      <div className="space-y-2 max-w-2xl">
                          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/20 text-indigo-200 text-xs font-bold uppercase tracking-wider border border-indigo-400/25">
                              <Mail className="w-3.5 h-3.5" />
                              <span>EmailJS API — Vendor OTP Mailer</span>
                          </div>
                          <h2 className="text-2xl sm:text-3xl font-black tracking-tight">
                              {settings.language === 'sw'
                                ? 'Mipangilio ya EmailJS API kwa OTP za Wamiliki'
                                : 'EmailJS API Configuration for Owner OTPs'}
                          </h2>
                          <p className="text-indigo-200/85 text-xs sm:text-sm leading-relaxed">
                              {settings.language === 'sw'
                                ? 'Wamiliki wa biashara wanapobonyeza "Umesahau neno la siri?" kwenye ukurasa wa Login, mfumo hutumia akaunti yako ya EmailJS hapa chini kuwatumia namba ya siri ya OTP (tarakimu 6) moja kwa moja kwenye barua pepe zao.'
                                : 'When business owners use "Forgot Password?" on the Login page, the server dispatches 6-digit OTP emails directly through your EmailJS account configured below.'}
                          </p>
                      </div>

                      <a
                          href="https://dashboard.emailjs.com/admin"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-5 py-3 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all shrink-0"
                      >
                          <span>EmailJS Dashboard</span>
                          <ExternalLink className="w-4 h-4" />
                      </a>
                  </div>
              </div>

              {/* Registration OTP Mode Toggle Card (ON = With OTP, OFF = Without OTP) */}
              <div className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-xs p-6 space-y-4">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="space-y-1.5 max-w-2xl">
                          <div className="flex flex-wrap items-center gap-2">
                              <ShieldCheck className={`w-5 h-5 ${requireRegistrationOtp ? 'text-emerald-600' : 'text-amber-600'}`} />
                              <h3 className="text-lg font-black text-gray-900 dark:text-white">
                                  {settings.language === 'sw'
                                    ? 'Hali ya Usajili wa Biashara (Kwa OTP au Bila OTP)'
                                    : 'Business Registration Verification Mode (With OTP / Without OTP)'}
                              </h3>
                              <span className={`text-[11px] font-extrabold px-2.5 py-0.5 rounded-full ${
                                requireRegistrationOtp
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                              }`}>
                                  {requireRegistrationOtp
                                    ? (settings.language === 'sw' ? 'IMEWASHWA: Kwa OTP' : 'ENABLED: OTP Required')
                                    : (settings.language === 'sw' ? 'IMEZIMWA: Bila OTP' : 'DISABLED: No OTP Needed')}
                              </span>
                          </div>
                          <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
                              {requireRegistrationOtp
                                ? (settings.language === 'sw'
                                    ? 'Wateja wapya wanaposajili biashara zao watatumiwa namba ya OTP kwenye barua pepe (Email) na watahitajika kuiingiza kabla akaunti kufunguliwa.'
                                    : 'New business owners must verify a 6-digit OTP code sent to their email address before completing registration.')
                                : (settings.language === 'sw'
                                    ? 'Usajili bila OTP umewashwa. Wateja wapya wanaweza kujaza taarifa za biashara na kufungua akaunti moja kwa moja bila kuhitaji OTP ya email.'
                                    : 'Registration without OTP is active. New business owners can sign up and launch their account immediately without email OTP verification.')}
                          </p>
                      </div>

                      <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/80 p-1.5 rounded-2xl border border-slate-200 dark:border-slate-700 shrink-0 self-start md:self-center">
                          <button
                              type="button"
                              disabled={isTogglingRegOtp}
                              onClick={() => handleToggleRegistrationOtp(true)}
                              className={`px-4 py-2.5 rounded-xl text-xs font-extrabold transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                                  requireRegistrationOtp
                                    ? 'bg-emerald-600 text-white shadow-sm'
                                    : 'text-gray-600 dark:text-gray-300 hover:bg-white dark:hover:bg-slate-700'
                              }`}
                          >
                              <ShieldCheck className="w-4 h-4" />
                              <span>{settings.language === 'sw' ? 'Washa OTP' : 'With OTP (ON)'}</span>
                          </button>

                          <button
                              type="button"
                              disabled={isTogglingRegOtp}
                              onClick={() => handleToggleRegistrationOtp(false)}
                              className={`px-4 py-2.5 rounded-xl text-xs font-extrabold transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                                  !requireRegistrationOtp
                                    ? 'bg-amber-500 text-slate-950 shadow-sm'
                                    : 'text-gray-600 dark:text-gray-300 hover:bg-white dark:hover:bg-slate-700'
                              }`}
                          >
                              <CheckCircle2 className="w-4 h-4" />
                              <span>{settings.language === 'sw' ? 'Zima (Bila OTP)' : 'Without OTP (OFF)'}</span>
                          </button>
                      </div>
                  </div>

                  {requireRegistrationOtp && !isEmailJSReady && (
                      <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-300 text-xs font-semibold flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>
                              {settings.language === 'sw'
                                ? 'Angalizo: Uthibitishaji wa OTP umewashwa lakini EmailJS API bado haijasanidiwa. Sanidi EmailJS hapa chini au zima OTP kwa muda ("Zima (Bila OTP)") ili wateja wapate kujisajili bila kikwazo.'
                                : 'Note: Registration OTP is ON, but EmailJS API is not configured yet. Configure EmailJS below or switch to "Without OTP (OFF)" so new businesses can register immediately.'}
                          </span>
                      </div>
                  )}

                  {regOtpErrorMsg && (
                      <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{regOtpErrorMsg}</span>
                      </div>
                  )}

                  {regOtpSaveMsg && (
                      <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/50 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>{regOtpSaveMsg}</span>
                      </div>
                  )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  {/* Left Column (2/3): EmailJS API Credentials Form + Test Sender */}
                  <div className="lg:col-span-2 space-y-6">
                      <form onSubmit={handleSaveEmailJS} autoComplete="off" className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-xs p-6 space-y-5">
                          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-gray-100 dark:border-slate-800">
                              <div>
                                  <h3 className="text-lg font-black text-gray-900 dark:text-white flex items-center gap-2">
                                      <KeyRound className="w-5 h-5 text-[#007AFF]" />
                                      <span>{settings.language === 'sw' ? 'Funguo za EmailJS API' : 'EmailJS API Credentials'}</span>
                                  </h3>
                                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                                      {emailJSState.configuredViaEnv
                                        ? 'Zinatumika kutoka kwenye mazingira ya seva (.env).'
                                        : 'Funguo hizi zinahifadhiwa salama kwenye seva ya Vendor pekee.'}
                                  </p>
                              </div>

                              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none bg-slate-50 dark:bg-slate-800 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700">
                                  <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                                      {emailJSState.enabled ? 'Imewashwa (Active)' : 'Imezimwa (Disabled)'}
                                  </span>
                                  <button
                                      type="button"
                                      onClick={() => setEmailJSState(prev => ({ ...prev, enabled: !prev.enabled }))}
                                      className={`w-11 h-6 rounded-full transition-colors relative ${emailJSState.enabled ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-slate-600'}`}
                                  >
                                      <span className={`w-4 h-4 bg-white rounded-full shadow-xs absolute top-1 transition-all ${emailJSState.enabled ? 'left-6' : 'left-1'}`} />
                                  </button>
                              </label>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div>
                                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                                      Service ID *
                                  </label>
                                  <input
                                      type="text"
                                      name="emailjs_service_id_cfg"
                                      autoComplete="off"
                                      spellCheck={false}
                                      required={emailJSState.enabled}
                                      value={emailJSState.serviceId}
                                      onChange={e => setEmailJSState(prev => ({ ...prev, serviceId: e.target.value }))}
                                      placeholder="service_xxxxxxx"
                                      className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 text-sm font-mono text-gray-900 dark:text-white focus:ring-2 focus:ring-[#007AFF] outline-none"
                                  />
                              </div>

                              <div>
                                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                                      Template ID *
                                  </label>
                                  <input
                                      type="text"
                                      name="emailjs_template_id_cfg"
                                      autoComplete="off"
                                      spellCheck={false}
                                      required={emailJSState.enabled}
                                      value={emailJSState.templateId}
                                      onChange={e => setEmailJSState(prev => ({ ...prev, templateId: e.target.value }))}
                                      placeholder="template_xxxxxxx"
                                      className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 text-sm font-mono text-gray-900 dark:text-white focus:ring-2 focus:ring-[#007AFF] outline-none"
                                  />
                              </div>

                              <div>
                                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                                      Public Key (User ID) *
                                  </label>
                                  <input
                                      type="text"
                                      name="emailjs_public_key_cfg"
                                      autoComplete="off"
                                      spellCheck={false}
                                      data-lpignore="true"
                                      data-1p-ignore="true"
                                      required={emailJSState.enabled}
                                      value={emailJSState.publicKey}
                                      onChange={e => setEmailJSState(prev => ({ ...prev, publicKey: e.target.value }))}
                                      placeholder="AbCdEfGhIjKlMnOpQ"
                                      className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 text-sm font-mono text-gray-900 dark:text-white focus:ring-2 focus:ring-[#007AFF] outline-none"
                                  />
                              </div>

                              <div>
                                  <div className="flex items-center justify-between mb-1.5">
                                      <label className="block text-xs font-bold text-gray-700 dark:text-gray-300">
                                          Private Key (Access Token)
                                      </label>
                                      {emailJSState.hasPrivateKey && (
                                          <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                                              ✓ Imehifadhiwa Salama
                                          </span>
                                      )}
                                  </div>
                                  <div className="relative">
                                      <input
                                          type={showEmailJSPrivateKey ? 'text' : 'password'}
                                          name="emailjs_private_key_cfg"
                                          autoComplete="new-password"
                                          spellCheck={false}
                                          data-lpignore="true"
                                          data-1p-ignore="true"
                                          readOnly={!emailJSPrivateUnlocked}
                                          onFocus={() => setEmailJSPrivateUnlocked(true)}
                                          value={emailJSState.privateKey}
                                          onChange={e => {
                                              if (!emailJSPrivateUnlocked) return;
                                              const val = e.target.value;
                                              setEmailJSPrivateDirty(val.trim().length > 0);
                                              setEmailJSState(prev => ({ ...prev, privateKey: val }));
                                          }}
                                          placeholder={emailJSState.hasPrivateKey ? '•••••••• (Acha wazi kubakiza ya zamani)' : 'Weka Private Key kutoka EmailJS Security'}
                                          className="w-full px-4 pr-11 py-3 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 text-sm font-mono text-gray-900 dark:text-white focus:ring-2 focus:ring-[#007AFF] outline-none"
                                      />
                                      <button
                                          type="button"
                                          onClick={() => setShowEmailJSPrivateKey(!showEmailJSPrivateKey)}
                                          className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-[#007AFF] p-1"
                                      >
                                          {showEmailJSPrivateKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                      </button>
                                  </div>
                              </div>

                              <div className="md:col-span-2">
                                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                                      {settings.language === 'sw' ? 'Jina la Mtumaji (From Name)' : 'Sender Name (From Name)'}
                                  </label>
                                  <input
                                      type="text"
                                      name="emailjs_from_name_cfg"
                                      autoComplete="off"
                                      value={emailJSState.fromName}
                                      onChange={e => setEmailJSState(prev => ({ ...prev, fromName: e.target.value }))}
                                      placeholder="Nexus POS"
                                      className="w-full px-4 py-3 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-[#007AFF] outline-none"
                                  />
                              </div>
                          </div>

                          {emailJSErrorMsg && (
                              <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-start gap-2">
                                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                                  <span>{emailJSErrorMsg}</span>
                              </div>
                          )}

                          {emailJSSaveMsg && (
                              <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/50 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center gap-2">
                                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                                  <span>{emailJSSaveMsg}</span>
                              </div>
                          )}

                          <div className="flex justify-end pt-2">
                              <button
                                  type="submit"
                                  disabled={isSavingEmailJS}
                                  className="px-6 py-3 rounded-xl bg-[#007AFF] hover:bg-blue-600 disabled:opacity-60 text-white font-bold text-sm shadow-md shadow-blue-500/25 flex items-center gap-2 transition-all cursor-pointer"
                              >
                                  <Save className="w-4 h-4" />
                                  <span>{isSavingEmailJS ? 'Inahifadhi...' : 'Hifadhi Mipangilio ya EmailJS'}</span>
                              </button>
                          </div>
                      </form>

                      {/* Test EmailJS Delivery Card */}
                      <form onSubmit={handleTestEmailJS} className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-xs p-6 space-y-4">
                          <div>
                              <h3 className="text-base font-black text-gray-900 dark:text-white flex items-center gap-2">
                                  <Send className="w-4 h-4 text-emerald-600" />
                                  <span>{settings.language === 'sw' ? 'Jaribu Kutuma OTP (Test EmailJS)' : 'Send Test OTP Email'}</span>
                              </h3>
                              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                                  {settings.language === 'sw'
                                    ? 'Weka barua pepe yako kuthibitisha kuwa EmailJS inatuma namba ya OTP kikamilifu.'
                                    : 'Enter your email address to verify live OTP delivery via EmailJS.'}
                              </p>
                          </div>

                          <div className="flex flex-col sm:flex-row gap-3">
                              <input
                                  type="email"
                                  required
                                  value={emailJSTestAddress}
                                  onChange={e => setEmailJSTestAddress(e.target.value)}
                                  placeholder="emailyako@gmail.com"
                                  className="flex-1 px-4 py-3 rounded-xl border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-none"
                              />
                              <button
                                  type="submit"
                                  disabled={isTestingEmailJS}
                                  className="px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer shrink-0"
                              >
                                  <Send className={`w-4 h-4 ${isTestingEmailJS ? 'animate-pulse' : ''}`} />
                                  <span>{isTestingEmailJS ? 'Inatuma...' : 'Tuma Jaribio la OTP'}</span>
                              </button>
                          </div>

                          {emailJSTestResult && (
                              <div className={`p-3.5 rounded-xl border text-xs font-semibold flex items-start gap-2 ${
                                  emailJSTestResult.success
                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900/50 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300'
                              }`}>
                                  {emailJSTestResult.success ? (
                                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                                  ) : (
                                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                                  )}
                                  <span>{emailJSTestResult.message}</span>
                              </div>
                          )}
                      </form>
                  </div>

                  {/* Right Column (1/3): Step-by-Step EmailJS Template Setup Guide */}
                  <div className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-xs p-6 space-y-4 h-fit">
                      <h3 className="text-base font-black text-gray-900 dark:text-white flex items-center gap-2">
                          <Shield className="w-4 h-4 text-[#007AFF]" />
                          <span>Mwongozo wa Kuunganisha EmailJS</span>
                      </h3>

                      <ol className="space-y-3 text-xs text-gray-600 dark:text-gray-300 leading-relaxed list-decimal pl-4">
                          <li>
                              <strong className="text-gray-900 dark:text-white">Email Service:</strong> Ingia{' '}
                              <span className="font-mono text-[#007AFF]">dashboard.emailjs.com</span> &rarr; <em>Email Services</em>, unganisha Gmail au SMTP yako, kisha nakili <strong>Service ID</strong>.
                          </li>
                          <li>
                              <strong className="text-gray-900 dark:text-white">Email Template:</strong> Nenda <em>Email Templates</em> &rarr; <em>Create New Template</em>:
                              <div className="mt-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[11px] space-y-1">
                                  <div><span className="text-slate-400">To Email:</span> <span className="text-[#007AFF] font-bold">{'{{to_email}}'}</span></div>
                                  <div><span className="text-slate-400">Subject:</span> <span className="text-slate-800 dark:text-slate-200">{'{{subject}}'}</span></div>
                                  <div><span className="text-slate-400">OTP Code:</span> <span className="text-emerald-600 dark:text-emerald-400 font-bold">{'{{otp}}'}</span></div>
                                  <div><span className="text-slate-400">Owner:</span> <span className="text-slate-800 dark:text-slate-200">{'{{to_name}}'}</span></div>
                                  <div><span className="text-slate-400">Business:</span> <span className="text-slate-800 dark:text-slate-200">{'{{business_name}}'}</span></div>
                                  <div><span className="text-slate-400">Full Text:</span> <span className="text-slate-800 dark:text-slate-200">{'{{message}}'}</span></div>
                              </div>
                          </li>
                          <li>
                              <strong className="text-gray-900 dark:text-white">API Keys & Security (Muhimu):</strong> Nenda <em>Account &rarr; General</em> nakili <strong>Public Key</strong>. Kisha nenda <em>Account &rarr; Security</em>, washa tiki ya{' '}
                              <span className="font-bold text-amber-700 dark:text-amber-400">"Allow EmailJS API for non-browser applications"</span> na nakili <strong>Private Key</strong> uibandike hapa.
                          </li>
                      </ol>
                  </div>
              </div>
          </div>
      )}

      {activeTab === 'OWNERS' && (
          <div className="space-y-6 animate-in fade-in duration-200">
              {/* Summary KPI Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-xs border border-gray-100 dark:border-slate-800 flex items-center justify-between">
                      <div>
                          <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Jumla ya Wamiliki</p>
                          <p className="text-3xl font-black text-gray-900 dark:text-white mt-1">{ownersSummary.total}</p>
                          <p className="text-[11px] text-gray-500 mt-1">Biashara zote zilizosajiliwa</p>
                      </div>
                      <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 flex items-center justify-center">
                          <Building2 className="w-6 h-6" />
                      </div>
                  </div>

                  <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-xs border border-gray-100 dark:border-slate-800 flex items-center justify-between">
                      <div>
                          <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Subscription Hai (Active)</p>
                          <p className="text-3xl font-black text-emerald-600 mt-1">{ownersSummary.active}</p>
                          <p className="text-[11px] text-emerald-600 font-semibold mt-1">Wamelipia / Pro Active</p>
                      </div>
                      <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 flex items-center justify-center">
                          <CheckCircle2 className="w-6 h-6" />
                      </div>
                  </div>

                  <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-xs border border-gray-100 dark:border-slate-800 flex items-center justify-between">
                      <div>
                          <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Kwenye Majaribio (Trial)</p>
                          <p className="text-3xl font-black text-amber-600 mt-1">{ownersSummary.trial}</p>
                          <p className="text-[11px] text-amber-600 font-semibold mt-1">Wanatumia siku za bure</p>
                      </div>
                      <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 flex items-center justify-center">
                          <Clock className="w-6 h-6" />
                      </div>
                  </div>

                  <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl shadow-xs border border-gray-100 dark:border-slate-800 flex items-center justify-between">
                      <div>
                          <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Muda Umeisha (Expired)</p>
                          <p className="text-3xl font-black text-rose-600 mt-1">{ownersSummary.expired}</p>
                          <p className="text-[11px] text-rose-600 font-semibold mt-1">Wanahitaji kulipia tena</p>
                      </div>
                      <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 flex items-center justify-center">
                          <XCircle className="w-6 h-6" />
                      </div>
                  </div>
              </div>

              {ownerActionMsg && (
                  <div className={`p-4 rounded-2xl text-sm font-bold flex items-center gap-2 border ${
                      ownerActionMsg.startsWith('Hitilafu')
                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  }`}>
                      <CheckCircle2 className="w-5 h-5 shrink-0" />
                      <span>{ownerActionMsg}</span>
                  </div>
              )}

              {/* Business Owners Directory Table */}
              <div className="bg-white dark:bg-slate-900 p-6 sm:p-8 rounded-3xl shadow-xs border border-gray-100 dark:border-slate-800 space-y-5">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div>
                          <h2 className="text-xl font-black text-gray-900 dark:text-white flex items-center gap-2">
                              <Building2 className="w-5 h-5 text-[#007AFF]" />
                              <span>Orodha ya Wamiliki wa Biashara (Business Owners)</span>
                          </h2>
                          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                              Fuatilia biashara zote zilizosajiliwa kwenye mfumo, aina ya biashara, vifurushi, siku zilizobaki na malipo yao.
                          </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                          <div className="relative flex-1 sm:w-64">
                              <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                              <input
                                  type="text"
                                  value={ownerSearch}
                                  onChange={(e) => setOwnerSearch(e.target.value)}
                                  placeholder="Tafuta jina la biashara, mmiliki, simu..."
                                  className="w-full pl-9 pr-3 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-medium text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                              />
                          </div>

                          <select
                              value={ownerTypeFilter}
                              onChange={(e) => setOwnerTypeFilter(e.target.value as any)}
                              className="px-3 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-bold text-gray-700 dark:text-gray-200 outline-none focus:ring-2 focus:ring-[#007AFF]"
                          >
                              <option value="ALL">Aina Zote za Biashara</option>
                              <option value="RETAIL">Retail / Duka</option>
                              <option value="PHARMACY">Pharmacy / Dawa</option>
                              <option value="CAR_WASH">Car Wash</option>
                              <option value="RESTAURANT">Restaurant / Cafe</option>
                              <option value="STATIONERY">Stationery</option>
                              <option value="MICROFINANCE">Microfinance</option>
                          </select>

                          <button
                              type="button"
                              onClick={() => handleOpenXamppImport('NEW_OWNER')}
                              className="px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                          >
                              <UserPlus className="w-3.5 h-3.5" />
                              <span>Ongeza Mmiliki & Ingiza XAMPP DB</span>
                          </button>

                          <button
                              type="button"
                              onClick={() => fetchBusinessOwners()}
                              disabled={isLoadingOwners}
                              className="px-3.5 py-2.5 bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 rounded-xl text-gray-700 dark:text-gray-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingOwners ? 'animate-spin' : ''}`} />
                              <span>Onyesha Upya</span>
                          </button>
                      </div>
                  </div>

                  {/* Status Filter Pills */}
                  <div className="flex flex-wrap items-center gap-2">
                      {[
                          { id: 'ALL' as const, label: `Zote (${ownersSummary.total})` },
                          { id: 'ACTIVE' as const, label: `Hai / Active (${ownersSummary.active})` },
                          { id: 'TRIAL' as const, label: `Majaribio / Trial (${ownersSummary.trial})` },
                          { id: 'EXPIRED' as const, label: `Imeisha / Expired (${ownersSummary.expired})` },
                      ].map(f => (
                          <button
                              key={f.id}
                              type="button"
                              onClick={() => setOwnerStatusFilter(f.id)}
                              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                                  ownerStatusFilter === f.id
                                      ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 shadow-xs'
                                      : 'bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-slate-700'
                              }`}
                          >
                              {f.label}
                          </button>
                      ))}
                  </div>

                  {/* Responsive Table */}
                  <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                          <thead>
                              <tr className="border-b border-gray-100 dark:border-slate-800 text-gray-400 uppercase tracking-wider">
                                  <th className="py-3 px-4 font-bold">Biashara & Mmiliki</th>
                                  <th className="py-3 px-4 font-bold">Aina ya Biashara</th>
                                  <th className="py-3 px-4 font-bold">Mawasiliano</th>
                                  <th className="py-3 px-4 font-bold">Kifurushi</th>
                                  <th className="py-3 px-4 font-bold">Hali ya Subscription</th>
                                  <th className="py-3 px-4 font-bold">Muda Uliobaki / Mwisho</th>
                                  <th className="py-3 px-4 font-bold">Malipo (DaliPay)</th>
                                  <th className="py-3 px-4 font-bold text-right">Hatua</th>
                              </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100 dark:divide-slate-800 font-medium">
                              {businessOwners
                                  .filter((o) => {
                                      if (ownerStatusFilter !== 'ALL' && o.status !== ownerStatusFilter) return false;
                                      if (ownerTypeFilter !== 'ALL' && o.businessType !== ownerTypeFilter) return false;
                                      if (ownerSearch.trim()) {
                                          const q = ownerSearch.toLowerCase().trim();
                                          return (
                                              o.businessName.toLowerCase().includes(q) ||
                                              o.ownerName.toLowerCase().includes(q) ||
                                              o.username.toLowerCase().includes(q) ||
                                              o.phone.toLowerCase().includes(q) ||
                                              o.email.toLowerCase().includes(q)
                                          );
                                      }
                                      return true;
                                  })
                                  .map((owner) => {
                                      const planLabel =
                                          owner.isLifetime || owner.plan === 'LIFETIME'
                                              ? 'Lifetime Pro'
                                              : owner.plan === 'ANNUAL'
                                              ? 'Mwaka 1'
                                              : owner.plan === 'SEMI_ANNUAL'
                                              ? 'Miezi 6'
                                              : owner.plan === 'QUARTERLY'
                                              ? 'Miezi 3'
                                              : owner.plan === 'MONTHLY'
                                              ? 'Mwezi 1'
                                              : owner.plan === 'CUSTOM'
                                              ? 'Custom Pro'
                                              : 'Majaribio (Trial)';

                                      const typeColor =
                                          owner.businessType === 'PHARMACY'
                                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                                              : owner.businessType === 'CAR_WASH'
                                              ? 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-300 dark:border-cyan-800'
                                              : owner.businessType === 'RESTAURANT'
                                              ? 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800'
                                              : owner.businessType === 'STATIONERY'
                                              ? 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800'
                                              : owner.businessType === 'MICROFINANCE'
                                              ? 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800'
                                              : 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800';

                                      return (
                                          <tr key={`${owner.tenantId || 'default'}-${owner.businessType}-${owner.id}`} className="hover:bg-gray-50/80 dark:hover:bg-slate-800/40 transition-colors">
                                              <td className="py-3.5 px-4">
                                                  <div className="font-bold text-gray-900 dark:text-white text-sm">{owner.businessName}</div>
                                                  <div className="text-[11px] text-gray-500 dark:text-gray-400">
                                                      {owner.ownerName} • <span className="font-mono text-blue-600 dark:text-blue-400">@{owner.username}</span>
                                                  </div>
                                                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                                          {owner.tenantId || 'default'}
                                                      </span>
                                                      {owner.recordCounts && (
                                                          <span className="text-[10px] text-gray-400">
                                                              Bidhaa {owner.recordCounts.products} • Mauzo {owner.recordCounts.sales} • Wateja {owner.recordCounts.customers}
                                                          </span>
                                                      )}
                                                  </div>
                                              </td>
                                              <td className="py-3.5 px-4 whitespace-nowrap">
                                                  <span className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold border uppercase ${typeColor}`}>
                                                      {owner.businessType.replace('_', ' ')}
                                                  </span>
                                                  <div className="text-[10px] text-gray-400 mt-1">
                                                      Wafanyakazi: {owner.staffCount}
                                                  </div>
                                              </td>
                                              <td className="py-3.5 px-4 whitespace-nowrap">
                                                  <div className="font-mono text-gray-800 dark:text-gray-200 font-semibold">{owner.phone || '—'}</div>
                                                  {owner.email && (
                                                      <div className="text-[11px] text-gray-400 truncate max-w-[180px]">{owner.email}</div>
                                                  )}
                                              </td>
                                              <td className="py-3.5 px-4 whitespace-nowrap">
                                                  <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                                                      {planLabel}
                                                  </span>
                                              </td>
                                              <td className="py-3.5 px-4 whitespace-nowrap">
                                                  <span className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wide inline-flex items-center gap-1.5 border ${
                                                      owner.status === 'ACTIVE'
                                                          ? 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                                                          : owner.status === 'TRIAL'
                                                          ? 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                                                          : 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800'
                                                  }`}>
                                                      <span className={`w-1.5 h-1.5 rounded-full ${
                                                          owner.status === 'ACTIVE' ? 'bg-emerald-600' : owner.status === 'TRIAL' ? 'bg-amber-500' : 'bg-rose-600'
                                                      }`}></span>
                                                      <span>
                                                          {owner.status === 'ACTIVE'
                                                              ? 'HAI (ACTIVE)'
                                                              : owner.status === 'TRIAL'
                                                              ? 'MAJARIBIO (TRIAL)'
                                                              : 'IMEISHA (EXPIRED)'}
                                                      </span>
                                                  </span>
                                              </td>
                                              <td className="py-3.5 px-4 whitespace-nowrap">
                                                  {owner.isLifetime ? (
                                                      <span className="font-bold text-emerald-600 dark:text-emerald-400">Haina Kikomo (Lifetime)</span>
                                                  ) : owner.daysRemaining !== null ? (
                                                      <div>
                                                          <div className={`font-bold ${
                                                              owner.daysRemaining <= 0
                                                                  ? 'text-rose-600'
                                                                  : owner.daysRemaining <= 5
                                                                  ? 'text-amber-600'
                                                                  : 'text-gray-900 dark:text-white'
                                                          }`}>
                                                              {owner.daysRemaining > 0
                                                                  ? `Siku ${owner.daysRemaining} zimebaki`
                                                                  : `Imeisha siku ${Math.abs(owner.daysRemaining)} zilizopita`}
                                                          </div>
                                                          {owner.expiryDate && (
                                                              <div className="text-[10px] text-gray-400">
                                                                  Mwisho: {new Date(owner.expiryDate).toLocaleDateString()}
                                                              </div>
                                                          )}
                                                      </div>
                                                  ) : (
                                                      <span className="text-gray-400">—</span>
                                                  )}
                                              </td>
                                              <td className="py-3.5 px-4 whitespace-nowrap">
                                                  {owner.totalPaidTZS > 0 ? (
                                                      <div>
                                                          <div className="font-black text-emerald-700 dark:text-emerald-400">
                                                              TZS {owner.totalPaidTZS.toLocaleString()}
                                                          </div>
                                                          <div className="text-[10px] text-gray-400">
                                                              Miamala {owner.paymentsCount}
                                                          </div>
                                                      </div>
                                                  ) : (
                                                      <span className="text-[11px] text-gray-400">Bado hajalipa</span>
                                                  )}
                                              </td>
                                              <td className="py-3.5 px-4 whitespace-nowrap text-right">
                                                  <div className="inline-flex items-center gap-1.5">
                                                      <button
                                                          type="button"
                                                          onClick={() => handleOpenXamppImport('EXISTING_OWNER', owner)}
                                                          className="px-2.5 py-1.5 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 font-bold rounded-xl text-[11px] border border-emerald-200 dark:border-emerald-800 transition-colors cursor-pointer inline-flex items-center gap-1"
                                                          title="Ingiza database ya offline XAMPP (.sql / .json) kwa mmiliki huyu pekee"
                                                      >
                                                          <Upload className="w-3 h-3" />
                                                          <span>XAMPP DB</span>
                                                      </button>
                                                      <button
                                                          type="button"
                                                          onClick={() => {
                                                              setManagingOwner(owner);
                                                              setCustomExtendDays(30);
                                                          }}
                                                          className="px-2.5 py-1.5 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 font-bold rounded-xl text-[11px] border border-blue-200 dark:border-blue-800 transition-colors cursor-pointer"
                                                      >
                                                          Simamia Muda
                                                      </button>
                                                      <button
                                                          type="button"
                                                          onClick={() => handleOpenEditOwnerPassword(owner)}
                                                          className="px-2.5 py-1.5 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 text-amber-700 dark:text-amber-300 font-bold rounded-xl text-[11px] border border-amber-200 dark:border-amber-800 transition-colors cursor-pointer inline-flex items-center gap-1"
                                                          title={settings.language === 'sw' ? 'Badili neno la siri la mmiliki huyu' : 'Edit business owner password'}
                                                      >
                                                          <KeyRound className="w-3 h-3" />
                                                          <span>{settings.language === 'sw' ? 'Nenosiri' : 'Password'}</span>
                                                      </button>
                                                      <button
                                                          type="button"
                                                          onClick={() => handleOpenDeleteOwner(owner)}
                                                          className="px-2.5 py-1.5 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 font-bold rounded-xl text-[11px] border border-rose-200 dark:border-rose-800 transition-colors cursor-pointer inline-flex items-center gap-1"
                                                          title={settings.language === 'sw' ? 'Futa mmiliki huyu wa biashara' : 'Delete this business owner'}
                                                      >
                                                          <Trash2 className="w-3 h-3" />
                                                          <span>{settings.language === 'sw' ? 'Futa' : 'Delete'}</span>
                                                      </button>
                                                  </div>
                                              </td>
                                          </tr>
                                      );
                                  })}

                              {!isLoadingOwners && businessOwners.length === 0 && (
                                  <tr>
                                      <td colSpan={8} className="py-12 text-center text-gray-400">
                                          Hakuna wamiliki wa biashara waliosajiliwa bado.
                                      </td>
                                  </tr>
                              )}
                          </tbody>
                      </table>
                  </div>
              </div>
          </div>
      )}

      {/* Manage Business Owner Subscription Modal */}
      {managingOwner && (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
              <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl border border-gray-100 dark:border-slate-800">
                  <div className="p-5 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between">
                      <div>
                          <h3 className="text-lg font-black text-gray-900 dark:text-white">{managingOwner.businessName}</h3>
                          <p className="text-xs text-gray-500">
                              {managingOwner.ownerName} (@{managingOwner.username}) • {managingOwner.businessType}
                          </p>
                      </div>
                      <button
                          type="button"
                          onClick={() => setManagingOwner(null)}
                          className="p-2 rounded-xl hover:bg-gray-100 dark:hover:bg-slate-800 text-gray-400 cursor-pointer"
                      >
                          <X className="w-5 h-5" />
                      </button>
                  </div>

                  <div className="p-5 space-y-4">
                      <p className="text-xs text-gray-600 dark:text-gray-300 font-medium">
                          Chagua kifurushi cha kuwasha au kuongeza muda wa subscription ya mmiliki huyu moja kwa moja:
                      </p>

                      <div className="grid grid-cols-2 gap-2.5">
                          <button
                              type="button"
                              disabled={isUpdatingOwnerSub}
                              onClick={() => handleUpdateOwnerSubscription(managingOwner, 'TRIAL_14')}
                              className="p-3 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-xs text-left transition-all cursor-pointer disabled:opacity-50"
                          >
                              <div>+14 Siku (Trial)</div>
                              <div className="text-[10px] font-normal opacity-80">Ongeza muda wa majaribio</div>
                          </button>

                          <button
                              type="button"
                              disabled={isUpdatingOwnerSub}
                              onClick={() => handleUpdateOwnerSubscription(managingOwner, 'MONTHLY')}
                              className="p-3 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 font-bold text-xs text-left transition-all cursor-pointer disabled:opacity-50"
                          >
                              <div>+30 Siku (Mwezi 1)</div>
                              <div className="text-[10px] font-normal opacity-80">Washa Subscription Hai</div>
                          </button>

                          <button
                              type="button"
                              disabled={isUpdatingOwnerSub}
                              onClick={() => handleUpdateOwnerSubscription(managingOwner, 'QUARTERLY')}
                              className="p-3 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 font-bold text-xs text-left transition-all cursor-pointer disabled:opacity-50"
                          >
                              <div>+90 Siku (Miezi 3)</div>
                              <div className="text-[10px] font-normal opacity-80">Kifurushi cha robo mwaka</div>
                          </button>

                          <button
                              type="button"
                              disabled={isUpdatingOwnerSub}
                              onClick={() => handleUpdateOwnerSubscription(managingOwner, 'ANNUAL')}
                              className="p-3 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-xs text-left transition-all cursor-pointer disabled:opacity-50"
                          >
                              <div>+365 Siku (Mwaka 1)</div>
                              <div className="text-[10px] font-normal opacity-80">Kifurushi cha mwaka mzima</div>
                          </button>
                      </div>

                      {/* Custom Days */}
                      <div className="flex items-center gap-2 pt-1">
                          <input
                              type="number"
                              min={1}
                              max={3650}
                              value={customExtendDays}
                              onChange={(e) => setCustomExtendDays(Number(e.target.value) || 1)}
                              className="w-24 px-3 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm font-bold text-center text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                          />
                          <button
                              type="button"
                              disabled={isUpdatingOwnerSub}
                              onClick={() => handleUpdateOwnerSubscription(managingOwner, 'CUSTOM')}
                              className="flex-1 py-2.5 bg-[#007AFF] hover:bg-blue-600 text-white font-bold rounded-xl text-xs transition-all cursor-pointer disabled:opacity-50"
                          >
                              Ongeza Siku {customExtendDays} (Active)
                          </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-gray-100 dark:border-slate-800">
                          <button
                              type="button"
                              disabled={isUpdatingOwnerSub}
                              onClick={() => handleUpdateOwnerSubscription(managingOwner, 'LIFETIME')}
                              className="py-2.5 px-3 bg-gray-900 hover:bg-black text-white font-bold rounded-xl text-xs transition-all cursor-pointer disabled:opacity-50"
                          >
                              Washa Lifetime Pro
                          </button>
                          <button
                              type="button"
                              disabled={isUpdatingOwnerSub}
                              onClick={() => handleUpdateOwnerSubscription(managingOwner, 'EXPIRE')}
                              className="py-2.5 px-3 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold rounded-xl text-xs transition-all cursor-pointer disabled:opacity-50"
                          >
                              Funga (Expire Sasa)
                          </button>
                      </div>
                  </div>
              </div>
          </div>
      )}

      {/* Edit Business Owner Password Modal */}
      {editingPasswordOwner && (
          <div className="fixed inset-0 bg-black/55 backdrop-blur-sm z-50 flex items-center justify-center p-4">
              <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl border border-gray-100 dark:border-slate-800">
                  <div className="p-5 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between">
                      <div>
                          <h3 className="text-lg font-black text-gray-900 dark:text-white flex items-center gap-2">
                              <KeyRound className="w-5 h-5 text-amber-600" />
                              <span>{settings.language === 'sw' ? 'Badili Neno la Siri la Mmiliki' : 'Edit Owner Password'}</span>
                          </h3>
                          <p className="text-xs text-gray-500 mt-0.5">
                              {editingPasswordOwner.businessName} • @{editingPasswordOwner.username}
                          </p>
                      </div>
                      <button
                          type="button"
                          onClick={() => setEditingPasswordOwner(null)}
                          className="p-2 rounded-xl hover:bg-gray-100 dark:hover:bg-slate-800 text-gray-400 cursor-pointer"
                      >
                          <X className="w-5 h-5" />
                      </button>
                  </div>

                  <form onSubmit={handleSubmitEditOwnerPassword} className="p-5 space-y-4">
                      {ownerPasswordError && (
                          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2">
                              <AlertCircle className="w-4 h-4 shrink-0" />
                              <span>{ownerPasswordError}</span>
                          </div>
                      )}

                      <div>
                          <div className="flex items-center justify-between mb-1.5">
                              <label className="text-xs font-bold text-gray-700 dark:text-gray-300">
                                  {settings.language === 'sw' ? 'Neno la Siri Jipya *' : 'New Password *'}
                              </label>
                              <button
                                  type="button"
                                  onClick={() => {
                                      const gen = `NX${generateRandomString(6)}`;
                                      setOwnerNewPassword(gen);
                                      setOwnerConfirmPassword(gen);
                                      setShowOwnerNewPassword(true);
                                  }}
                                  className="text-[11px] font-bold text-[#007AFF] hover:underline cursor-pointer"
                              >
                                  {settings.language === 'sw' ? 'Tengeneza Otomatiki' : 'Auto-generate'}
                              </button>
                          </div>
                          <div className="relative">
                              <input
                                  type={showOwnerNewPassword ? 'text' : 'password'}
                                  required
                                  minLength={4}
                                  value={ownerNewPassword}
                                  onChange={(e) => setOwnerNewPassword(e.target.value)}
                                  placeholder={settings.language === 'sw' ? 'Angalau herufi 4...' : 'Minimum 4 characters...'}
                                  className="w-full pl-3.5 pr-10 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm font-medium text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500"
                              />
                              <button
                                  type="button"
                                  onClick={() => setShowOwnerNewPassword(v => !v)}
                                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
                              >
                                  {showOwnerNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                              </button>
                          </div>
                      </div>

                      <div>
                          <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                              {settings.language === 'sw' ? 'Thibitisha Neno la Siri *' : 'Confirm New Password *'}
                          </label>
                          <input
                              type={showOwnerNewPassword ? 'text' : 'password'}
                              required
                              minLength={4}
                              value={ownerConfirmPassword}
                              onChange={(e) => setOwnerConfirmPassword(e.target.value)}
                              placeholder={settings.language === 'sw' ? 'Andika tena neno la siri...' : 'Re-enter new password...'}
                              className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm font-medium text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500"
                          />
                      </div>

                      <label className="flex items-center gap-2.5 p-3 rounded-xl bg-gray-50 dark:bg-slate-800/60 border border-gray-100 dark:border-slate-700 cursor-pointer">
                          <input
                              type="checkbox"
                              checked={ownerRequirePasswordChange}
                              onChange={(e) => setOwnerRequirePasswordChange(e.target.checked)}
                              className="rounded text-amber-600 focus:ring-amber-500"
                          />
                          <span className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                              {settings.language === 'sw'
                                  ? 'Mtumiaji aombwe kubadili neno la siri atakapoingia tena'
                                  : 'Require owner to change password on next sign-in'}
                          </span>
                      </label>

                      <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100 dark:border-slate-800">
                          <button
                              type="button"
                              onClick={() => setEditingPasswordOwner(null)}
                              className="px-4 py-2.5 rounded-xl bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-gray-300 text-xs font-bold cursor-pointer"
                          >
                              {settings.language === 'sw' ? 'Ghairi' : 'Cancel'}
                          </button>
                          <button
                              type="submit"
                              disabled={isUpdatingOwnerPassword}
                              className="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                          >
                              <Save className="w-3.5 h-3.5" />
                              <span>{isUpdatingOwnerPassword ? 'Inahifadhi...' : (settings.language === 'sw' ? 'Hifadhi Nenosiri' : 'Save Password')}</span>
                          </button>
                      </div>
                  </form>
              </div>
          </div>
      )}

      {/* Delete Business Owner Confirmation Modal */}
      {deletingOwner && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
              <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl border border-rose-200 dark:border-rose-900/60">
                  <div className="p-5 bg-rose-50 dark:bg-rose-950/40 border-b border-rose-100 dark:border-rose-900/60 flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                          <div className="w-10 h-10 rounded-2xl bg-rose-100 dark:bg-rose-900/60 text-rose-600 flex items-center justify-center">
                              <Trash2 className="w-5 h-5" />
                          </div>
                          <div>
                              <h3 className="text-base font-black text-rose-900 dark:text-rose-200">
                                  {settings.language === 'sw' ? 'Futa Mmiliki wa Biashara' : 'Delete Business Owner'}
                              </h3>
                              <p className="text-[11px] text-rose-700 dark:text-rose-300 font-semibold">
                                  {settings.language === 'sw' ? 'Hatua hii haiwezi kurudishwa nyuma!' : 'This action cannot be undone!'}
                              </p>
                          </div>
                      </div>
                      <button
                          type="button"
                          onClick={() => setDeletingOwner(null)}
                          className="p-2 rounded-xl hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-500 cursor-pointer"
                      >
                          <X className="w-5 h-5" />
                      </button>
                  </div>

                  <div className="p-5 space-y-4">
                      {deleteOwnerError && (
                          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2">
                              <AlertCircle className="w-4 h-4 shrink-0" />
                              <span>{deleteOwnerError}</span>
                          </div>
                      )}

                      <div className="p-3.5 rounded-2xl bg-gray-50 dark:bg-slate-800/70 border border-gray-200 dark:border-slate-700 space-y-1.5 text-xs">
                          <div className="font-black text-gray-900 dark:text-white text-sm">{deletingOwner.businessName}</div>
                          <div className="text-gray-600 dark:text-gray-300">
                              {deletingOwner.ownerName} • <span className="font-mono text-blue-600">@{deletingOwner.username}</span>
                          </div>
                          <div className="text-[11px] text-gray-500">
                              Tenant: <span className="font-mono font-bold">{deletingOwner.tenantId || 'default'}</span> • {deletingOwner.businessType}
                          </div>
                          {deletingOwner.recordCounts && (
                              <div className="text-[11px] text-rose-600 dark:text-rose-400 font-semibold pt-1">
                                  Bidhaa {deletingOwner.recordCounts.products} • Mauzo {deletingOwner.recordCounts.sales} • Wateja {deletingOwner.recordCounts.customers}
                              </div>
                          )}
                      </div>

                      <p className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed">
                          {settings.language === 'sw'
                              ? `Andika username "${deletingOwner.username}" hapa chini kuthibitisha kufuta kabisa akaunti na data za biashara hii:`
                              : `Type username "${deletingOwner.username}" below to permanently delete this business owner and its isolated tenant data:`}
                      </p>

                      <input
                          type="text"
                          value={deleteConfirmInput}
                          onChange={(e) => setDeleteConfirmInput(e.target.value)}
                          placeholder={deletingOwner.username}
                          className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-rose-500"
                      />

                      <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100 dark:border-slate-800">
                          <button
                              type="button"
                              onClick={() => setDeletingOwner(null)}
                              className="px-4 py-2.5 rounded-xl bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-gray-300 text-xs font-bold cursor-pointer"
                          >
                              {settings.language === 'sw' ? 'Ghairi' : 'Cancel'}
                          </button>
                          <button
                              type="button"
                              disabled={
                                  isDeletingOwner ||
                                  deleteConfirmInput.trim().toLowerCase() !== deletingOwner.username.trim().toLowerCase()
                              }
                              onClick={handleConfirmDeleteOwner}
                              className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer disabled:opacity-40"
                          >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>{isDeletingOwner ? 'Inafuta...' : (settings.language === 'sw' ? 'Futa Kabisa' : 'Delete Permanently')}</span>
                          </button>
                      </div>
                  </div>
              </div>
          </div>
      )}

      {/* Single-Owner Offline XAMPP Database Import Modal */}
      {importModalOpen && (
          <div className="fixed inset-0 bg-black/55 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
              <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-xl overflow-hidden shadow-2xl border border-gray-100 dark:border-slate-800 my-auto">
                  <div className="p-5 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between">
                      <div>
                          <h3 className="text-lg font-black text-gray-900 dark:text-white flex items-center gap-2">
                              <Database className="w-5 h-5 text-emerald-600" />
                              <span>
                                  {importMode === 'NEW_OWNER'
                                      ? 'Sajili Mmiliki Mpya & Ingiza XAMPP DB'
                                      : `Ingiza XAMPP DB: ${importTargetOwner?.businessName}`}
                              </span>
                          </h3>
                          <p className="text-xs text-gray-500 mt-0.5">
                              {importMode === 'NEW_OWNER'
                                  ? 'Biashara mpya itapewa Tenant ID yake pekee bila kugusa wamiliki wengine.'
                                  : `Data zitaingizwa kwenye Tenant ID (${importTargetOwner?.tenantId || 'default'}) pekee.`}
                          </p>
                      </div>
                      <button
                          type="button"
                          onClick={() => setImportModalOpen(false)}
                          className="p-2 rounded-xl hover:bg-gray-100 dark:hover:bg-slate-800 text-gray-400 cursor-pointer"
                      >
                          <X className="w-5 h-5" />
                      </button>
                  </div>

                  <form onSubmit={handleSubmitXamppImport} className="p-5 space-y-4">
                      <div>
                          <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                              Aina ya Biashara (Business Type)
                          </label>
                          <select
                              value={importBusinessType}
                              onChange={(e) => setImportBusinessType(e.target.value as BusinessType)}
                              disabled={importMode === 'EXISTING_OWNER'}
                              className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-70"
                          >
                              <option value="RETAIL">Retail / Duka la Rejareja</option>
                              <option value="PHARMACY">Pharmacy / Duka la Dawa</option>
                              <option value="CAR_WASH">Car Wash</option>
                              <option value="RESTAURANT">Restaurant / Mgahawa</option>
                              <option value="STATIONERY">Stationery</option>
                              <option value="MICROFINANCE">Microfinance</option>
                          </select>
                      </div>

                      {importMode === 'NEW_OWNER' ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                              <div>
                                  <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-300 mb-1">Jina la Biashara *</label>
                                  <input
                                      type="text"
                                      required
                                      value={newOwnerForm.businessName}
                                      onChange={(e) => setNewOwnerForm(p => ({ ...p, businessName: e.target.value }))}
                                      placeholder="Mf. Kilimanjaro Pharmacy"
                                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white outline-none"
                                  />
                              </div>
                              <div>
                                  <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-300 mb-1">Jina la Mmiliki</label>
                                  <input
                                      type="text"
                                      value={newOwnerForm.ownerName}
                                      onChange={(e) => setNewOwnerForm(p => ({ ...p, ownerName: e.target.value }))}
                                      placeholder="Mf. Asha Juma"
                                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white outline-none"
                                  />
                              </div>
                              <div>
                                  <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-300 mb-1">Simu</label>
                                  <input
                                      type="text"
                                      value={newOwnerForm.phone}
                                      onChange={(e) => setNewOwnerForm(p => ({ ...p, phone: e.target.value }))}
                                      placeholder="0754000000"
                                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white outline-none"
                                  />
                              </div>
                              <div>
                                  <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-300 mb-1">Barua Pepe (Email)</label>
                                  <input
                                      type="email"
                                      value={newOwnerForm.email}
                                      onChange={(e) => setNewOwnerForm(p => ({ ...p, email: e.target.value }))}
                                      placeholder="mmiliki@duka.co.tz"
                                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white outline-none"
                                  />
                              </div>
                              <div>
                                  <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-300 mb-1">Username ya Kuingia *</label>
                                  <input
                                      type="text"
                                      required
                                      value={newOwnerForm.username}
                                      onChange={(e) => setNewOwnerForm(p => ({ ...p, username: e.target.value }))}
                                      placeholder="asha_shop"
                                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-mono text-gray-900 dark:text-white outline-none"
                                  />
                              </div>
                              <div>
                                  <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-300 mb-1">Neno la Siri *</label>
                                  <input
                                      type="password"
                                      required
                                      value={newOwnerForm.password}
                                      onChange={(e) => setNewOwnerForm(p => ({ ...p, password: e.target.value }))}
                                      placeholder="Angalau herufi 4"
                                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white outline-none"
                                  />
                              </div>
                              <div className="sm:col-span-2">
                                  <label className="block text-[11px] font-bold text-gray-600 dark:text-gray-300 mb-1">Kifurushi cha Kuanzia (Subscription)</label>
                                  <select
                                      value={newOwnerForm.plan}
                                      onChange={(e) => setNewOwnerForm(p => ({ ...p, plan: e.target.value }))}
                                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-bold text-gray-900 dark:text-white outline-none"
                                  >
                                      <option value="TRIAL">Free Trial</option>
                                      <option value="MONTHLY">Mwezi 1 (Active)</option>
                                      <option value="QUARTERLY">Miezi 3 (Active)</option>
                                      <option value="SEMI_ANNUAL">Miezi 6 (Active)</option>
                                      <option value="ANNUAL">Mwaka 1 (Active)</option>
                                      <option value="LIFETIME">Lifetime Pro</option>
                                  </select>
                              </div>
                          </div>
                      ) : (
                          <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50 cursor-pointer text-xs text-blue-900 dark:text-blue-200">
                              <input
                                  type="checkbox"
                                  checked={importPreserveAuth}
                                  onChange={(e) => setImportPreserveAuth(e.target.checked)}
                                  className="mt-0.5 rounded border-blue-400 text-blue-600 focus:ring-blue-500"
                              />
                              <span>
                                  <strong>Hifadhi neno la siri & subscription ya sasa</strong> ya mmiliki huyu (ingiza bidhaa, mauzo, wateja, matumizi na wafanyakazi kutoka XAMPP bila kubadili akaunti yake ya kuingilia online).
                              </span>
                          </label>
                      )}

                      <div>
                          <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                              Faili la Database ya XAMPP (.sql kutoka phpMyAdmin au .json) *
                          </label>
                          <label className="flex flex-col items-center justify-center p-5 border-2 border-dashed border-emerald-300 dark:border-emerald-800 rounded-2xl bg-emerald-50/40 dark:bg-emerald-950/20 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer transition-colors text-center">
                              <FileCode className="w-7 h-7 text-emerald-600 mb-1.5" />
                              <span className="text-xs font-bold text-gray-800 dark:text-gray-200">
                                  {importFileName ? `Imechaguliwa: ${importFileName} (${importFileFormat.toUpperCase()})` : 'Bofya hapa kuchagua faili .sql au .json'}
                              </span>
                              <span className="text-[10px] text-gray-500 mt-0.5">
                                  Faili linasomwa kwa usalama bila kuendesha amri hatarishi za SQL kwenye seva ya pamoja
                              </span>
                              <input
                                  type="file"
                                  accept=".sql,.json"
                                  onChange={handleSelectXamppBackupFile}
                                  className="hidden"
                              />
                          </label>
                      </div>

                      {importErrorMsg && (
                          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-start gap-2">
                              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                              <span>{importErrorMsg}</span>
                          </div>
                      )}

                      <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100 dark:border-slate-800">
                          <button
                              type="button"
                              onClick={() => setImportModalOpen(false)}
                              className="px-4 py-2.5 rounded-xl text-xs font-bold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                              Ghairi
                          </button>
                          <button
                              type="submit"
                              disabled={isImportingOwnerDb}
                              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold shadow-md flex items-center gap-2 cursor-pointer"
                          >
                              {isImportingOwnerDb ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                              <span>{isImportingOwnerDb ? 'Inaingiza Database...' : 'Ingiza Database Kwa Mmiliki Huyu'}</span>
                          </button>
                      </div>
                  </form>
              </div>
          </div>
      )}

      {activeTab === 'LICENSE' && (
          <>


      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          
          {/* Controls */}
          <div className="bg-white p-8 rounded-3xl shadow-sm border border-gray-100 h-fit">
              <h2 className="text-xl font-bold text-gray-900 mb-6 flex items-center">
                  <ShieldCheck className="w-5 h-5 mr-2 text-primary" />
                  Generate New License
              </h2>

              <div className="space-y-6">
                  <div>
                      <label className="block text-sm font-semibold text-gray-700 mb-3">License Type</label>
                      <div className="grid grid-cols-2 gap-4">
                          <button 
                            onClick={() => setKeyType('LIFETIME')}
                            className={`p-4 rounded-xl border-2 flex flex-col items-center transition-all ${keyType === 'LIFETIME' ? 'border-primary bg-blue-50 text-primary' : 'border-gray-100 hover:border-gray-200 text-gray-600'}`}
                          >
                              <Crown className="w-6 h-6 mb-2" />
                              <span className="font-bold text-sm">Lifetime Pro</span>
                          </button>
                          <button 
                            onClick={() => setKeyType('TRIAL')}
                            className={`p-4 rounded-xl border-2 flex flex-col items-center transition-all ${keyType === 'TRIAL' ? 'border-primary bg-blue-50 text-primary' : 'border-gray-100 hover:border-gray-200 text-gray-600'}`}
                          >
                              <Calendar className="w-6 h-6 mb-2" />
                              <span className="font-bold text-sm">Trial Extension</span>
                          </button>
                      </div>
                  </div>

                  {keyType === 'TRIAL' && (
                      <div className="animate-in fade-in slide-in-from-top-2 space-y-3">
                          <label className="block text-sm font-semibold text-gray-700">Extension Duration (Days)</label>
                          
                          {/* Quick selection preset buttons */}
                          <div className="flex flex-wrap gap-2">
                              {[7, 14, 30, 90, 180, 365].map((presetDays) => (
                                  <button
                                      key={presetDays}
                                      type="button"
                                      onClick={() => setDays(presetDays)}
                                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all border ${days === presetDays ? 'bg-blue-600 border-blue-600 text-white' : 'bg-gray-50 border-gray-200 text-gray-600 hover:bg-gray-100'}`}
                                  >
                                      {presetDays} {settings.language === 'sw' ? 'Siku' : 'Days'}
                                  </button>
                              ))}
                          </div>

                          <input 
                            type="number" 
                            min="1"
                            max="365"
                            value={days}
                            onChange={(e) => setDays(parseInt(e.target.value) || 0)}
                            className="w-full px-4 py-3 bg-gray-50 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none font-medium mt-1"
                          />
                          <p className="text-xs text-gray-500">Adds days to the existing trial period.</p>
                      </div>
                  )}

                  <button 
                    onClick={handleGenerate}
                    className="w-full py-4 bg-gray-900 hover:bg-black text-white font-bold rounded-xl shadow-lg transition-colors flex items-center justify-center space-x-2"
                  >
                      <span>Generate Key</span>
                  </button>
              </div>
          </div>

          {/* Result Display */}
          <div className="bg-gray-50 p-8 rounded-3xl border border-gray-100 flex flex-col justify-center items-center text-center">
              {generatedKey ? (
                  <div className="w-full animate-in zoom-in-95 duration-200">
                      <div className="mb-6">
                          <div className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4 ${keyType === 'LIFETIME' ? 'bg-gradient-to-r from-purple-500 to-pink-500' : 'bg-gradient-to-r from-blue-400 to-blue-600'}`}>
                              <ShieldCheck className="w-8 h-8 text-white" />
                          </div>
                          <h3 className="text-lg font-bold text-gray-900">
                              {keyType === 'LIFETIME' ? 'Lifetime Professional License' : `${days}-Day Trial Extension`}
                          </h3>
                          <p className="text-gray-500 text-sm">Generated successfully</p>
                      </div>

                      <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm mb-6 break-all">
                          <code className="text-xl font-mono font-bold text-gray-800 tracking-wider">
                              {generatedKey}
                          </code>
                      </div>

                      <button 
                        onClick={copyToClipboard}
                        className={`flex items-center justify-center space-x-2 px-6 py-3 rounded-xl font-bold transition-all w-full ${isCopied ? 'bg-green-50 text-green-600 border border-green-200' : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-100'}`}
                      >
                          {isCopied ? <Check className="w-5 h-5" /> : <Copy className="w-5 h-5" />}
                          <span>{isCopied ? 'Copied to Clipboard' : 'Copy Key'}</span>
                      </button>
                  </div>
              ) : (
                  <div className="text-gray-400">
                      <div className="w-20 h-20 bg-white rounded-full flex items-center justify-center mx-auto mb-4 border border-gray-200">
                          <ShieldCheck className="w-10 h-10 text-gray-300" />
                      </div>
                      <p className="font-medium">Ready to generate</p>
                      <p className="text-sm mt-1">Select options and click generate</p>
                  </div>
              )}
          </div>
      </div>

      {/* Active System Trial Settings Card */}
      <div className="bg-white p-8 rounded-3xl shadow-sm border border-gray-100 mt-6 animate-in fade-in duration-300">
          <div className="flex items-center space-x-3 mb-6">
              <div className="p-2 bg-blue-50 text-blue-600 rounded-lg">
                  <Calendar className="w-5 h-5 text-blue-600" />
              </div>
              <h2 className="text-xl font-bold text-gray-900">
                  {settings.language === 'sw' ? 'Idadi ya Siku za Majaribio za Mfumo Huu' : 'Active System Trial Days'}
              </h2>
          </div>
          
          <div className="bg-[#F8FAFC] dark:bg-slate-900/50 p-5 rounded-2xl mb-6 border border-gray-100 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                  <p className="text-sm font-semibold text-gray-500">
                      {settings.language === 'sw' ? 'Siku za Majaribio kwa Watumiaji Wapya (Global Trial Policy):' : 'Default Trial Duration for New Signups:'}
                  </p>
                  <p className="text-base font-bold text-blue-600 mt-1">
                      {`${settings.defaultTrialDays || settings.subscriptionPricing?.trialDurationDays || 14} ${settings.language === 'sw' ? 'Siku za Majaribio Bure' : 'Free Trial Days'}`}
                  </p>
              </div>
              
              <div className="text-left md:text-right">
                  <p className="text-xs font-bold text-gray-400 uppercase tracking-wide">
                      {settings.language === 'sw' ? 'Hali ya Sera (Policy Status)' : 'Policy Status'}
                  </p>
                  <p className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400 mt-1">
                      {settings.language === 'sw' ? 'Inatumika kwa Wote Wanaojisajili' : 'Active for All New Registrations'}
                  </p>
              </div>
          </div>

          <p className="text-sm text-gray-500 mb-6 font-medium leading-relaxed">
            {settings.language === 'sw' 
              ? 'Weka idadi ya siku za majaribio (mfano siku 7, 14 au 30). Mtumiaji yeyote mpya atakayejisajili kwenye mfumo atapata siku hizo hizo za kutumia bure kuanzia tarehe ya usajili wake.' 
              : 'Set the default trial duration (e.g., 7, 14, or 30 days). Every new user who registers will automatically receive that exact number of trial days starting from their signup date.'}
          </p>

          <div className="space-y-4">
              <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider">
                  {settings.language === 'sw' ? 'Chagua Idadi ya Siku (Quick Select Options):' : 'Choose Preset Days Option:'}
              </label>
              
              {/* Option Presets */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  {[7, 14, 30, 45, 60, 90].map((numDays) => {
                      const activePolicyDays = settings.defaultTrialDays || settings.subscriptionPricing?.trialDurationDays || 14;
                      return (
                      <button
                          key={numDays}
                          type="button"
                          onClick={() => handleUpdateActiveTrial(numDays)}
                          className={`p-4 rounded-xl border-2 hover:border-blue-600/50 text-center font-bold text-sm transition-all flex flex-col items-center justify-center gap-1 active:scale-[0.98] ${activePolicyDays === numDays ? 'bg-blue-50 border-blue-600 text-blue-600' : 'bg-gray-50 border-gray-100 hover:bg-gray-100 text-gray-700'}`}
                      >
                          <span className="text-lg text-gray-900 font-extrabold">{numDays}</span>
                          <span className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">
                              {settings.language === 'sw' ? 'Siku' : 'Days'}
                          </span>
                      </button>
                      );
                  })}
              </div>

              {/* Custom Input */}
              <div className="bg-gray-50 p-4 rounded-2xl flex flex-col sm:flex-row items-center gap-3">
                   <div className="w-full sm:w-1/3">
                       <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">
                           {settings.language === 'sw' ? 'Weka Idadi Nyingine (Custom Input):' : 'Custom Days Input:'}
                       </span>
                   </div>
                   <div className="flex w-full sm:w-2/3 gap-2">
                       <input
                           type="number"
                           id="custom-trial-input"
                           min="1"
                           max="365"
                           placeholder="30"
                           className="flex-1 px-4 py-2 bg-white border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-blue-600 font-bold text-center"
                       />
                       <button
                           type="button"
                           onClick={() => {
                               const val = parseInt((document.getElementById('custom-trial-input') as HTMLInputElement)?.value);
                               if (!isNaN(val) && val > 0) {
                                   handleUpdateActiveTrial(val);
                               }
                           }}
                           className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition-all shadow-sm active:scale-[0.98]"
                       >
                           {settings.language === 'sw' ? 'Hifadhi' : 'Apply'}
                       </button>
                   </div>
              </div>
          </div>
      </div>

      {/* Business Type Section */}
      <div className="bg-white p-8 rounded-3xl shadow-sm border border-gray-100 mt-8">
          <div className="flex items-center space-x-3 mb-6">
              <div className="p-2 bg-gray-100 rounded-lg">
                  <Store className="w-5 h-5 text-gray-600" />
              </div>
              <h2 className="text-xl font-bold text-gray-900">
                  {settings.language === 'sw' ? 'Aina ya Biashara' : 'Business Type Configuration'}
              </h2>
          </div>
          
          <p className="text-sm text-gray-500 mb-6">
            {settings.language === 'sw' 
              ? 'Chagua aina ya biashara ya mteja wako ili kurekebisha muundo wa mauzo (POS) na utunzaji wa taarifa kulingana na mahitaji yao.' 
              : 'Select your client\'s business type to adapt the POS layout, input parameters, and details for their specific niche.'}
          </p>

          {updateFeedback && (
              <div className="mb-6 p-4 bg-emerald-50 text-emerald-800 rounded-2xl border border-emerald-100 font-bold text-sm animate-in fade-in slide-in-from-top-2">
                  {updateFeedback}
              </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-6">
              {/* GENERAL RETAIL */}
              <div 
                  onClick={() => handleUpdateBusinessType('RETAIL')}
                  className={`relative p-5 rounded-2xl border-2 cursor-pointer transition-all duration-200 flex flex-col justify-between space-y-4 group ${settings.businessType === 'RETAIL' ? 'border-primary bg-blue-50/40' : 'border-gray-100 hover:border-gray-200 hover:bg-gray-50/50'}`}
              >
                  <div className="flex justify-between items-start">
                      <div className="p-3 bg-blue-100 rounded-xl text-primary">
                          <Store className="w-6 h-6" />
                      </div>
                      {settings.businessType === 'RETAIL' && (
                          <span className="w-5 h-5 rounded-full bg-primary flex items-center justify-center text-white">
                              <Check className="w-3.5 h-3.5" strokeWidth={3} />
                          </span>
                      )}
                  </div>
                  <div>
                      <h3 className="font-bold text-gray-900 text-base">
                          {settings.language === 'sw' ? 'Biashara ya Rejareja' : 'General Retail'}
                      </h3>
                      <p className="text-xs text-gray-500 mt-1">
                        {settings.language === 'sw'
                          ? 'Inafaa kwa maduka ya rejareja, minimarkets, au maduka ya jumla yenye uuzaji wa kawaida.'
                          : 'Perfect for retail stores, supermarkets, and general shops with standard billing.'}
                      </p>
                  </div>
              </div>

              {/* RESTAURANT */}
              <div 
                  onClick={() => handleUpdateBusinessType('RESTAURANT')}
                  className={`relative p-5 rounded-2xl border-2 cursor-pointer transition-all duration-200 flex flex-col justify-between space-y-4 group ${settings.businessType === 'RESTAURANT' ? 'border-orange-500 bg-orange-50/[0.03]' : 'border-gray-100 hover:border-gray-200 hover:bg-gray-50/50'}`}
              >
                  <div className="flex justify-between items-start">
                      <div className="p-3 bg-orange-100 rounded-xl text-orange-500">
                          <Utensils className="w-6 h-6" />
                      </div>
                      {settings.businessType === 'RESTAURANT' && (
                          <span className="w-5 h-5 rounded-full bg-orange-500 flex items-center justify-center text-white">
                              <Check className="w-3.5 h-3.5" strokeWidth={3} />
                          </span>
                      )}
                  </div>
                  <div>
                      <h3 className="font-bold text-gray-900 text-base">
                          {settings.language === 'sw' ? 'Mgahawa / Cafe' : 'Restaurant / Cafe'}
                      </h3>
                      <p className="text-xs text-gray-500 mt-1">
                        {settings.language === 'sw'
                          ? 'Inajumuisha uchaguzi wa kula hapa au kuondoka, namba za meza kwenye risiti na utaratibu wa migahawa.'
                          : 'Enables Dine-In / Take-Away selectors, Table Numbers on orders, and cafe sales layouts.'}
                      </p>
                  </div>
              </div>

              {/* PHARMACY */}
              <div 
                  onClick={() => handleUpdateBusinessType('PHARMACY')}
                  className={`relative p-5 rounded-2xl border-2 cursor-pointer transition-all duration-200 flex flex-col justify-between space-y-4 group ${settings.businessType === 'PHARMACY' ? 'border-emerald-500 bg-emerald-50/[0.03]' : 'border-gray-100 hover:border-gray-200 hover:bg-gray-50/50'}`}
              >
                  <div className="flex justify-between items-start">
                      <div className="p-3 bg-emerald-100 rounded-xl text-emerald-500">
                          <Pill className="w-6 h-6" />
                      </div>
                      {settings.businessType === 'PHARMACY' && (
                          <span className="w-5 h-5 rounded-full bg-emerald-500 flex items-center justify-center text-white">
                              <Check className="w-3.5 h-3.5" strokeWidth={3} />
                          </span>
                      )}
                  </div>
                  <div>
                      <h3 className="font-bold text-gray-900 text-base">
                          {settings.language === 'sw' ? 'Duka la Dawa / Pharmacy' : 'Pharmacy / Drug Store'}
                      </h3>
                      <p className="text-xs text-gray-500 mt-1">
                        {settings.language === 'sw'
                          ? 'Uthibitishaji wa cheti cha daktari, maelekezo ya matumizi ya dawa (dosage) na ufuatiliaji wa muda wa kuisha.'
                          : 'Enables doctor prescription checks, item dosage instructions, and critical pill expiry details.'}
                      </p>
                  </div>
              </div>

              {/* STATIONERY */}
              <div 
                  onClick={() => handleUpdateBusinessType('STATIONERY')}
                  className={`relative p-5 rounded-2xl border-2 cursor-pointer transition-all duration-200 flex flex-col justify-between space-y-4 group ${settings.businessType === 'STATIONERY' ? 'border-purple-500 bg-purple-50/[0.03]' : 'border-gray-100 hover:border-gray-200 hover:bg-gray-50/50'}`}
              >
                  <div className="flex justify-between items-start">
                      <div className="p-3 bg-purple-100 rounded-xl text-purple-500">
                          <Printer className="w-6 h-6" />
                      </div>
                      {settings.businessType === 'STATIONERY' && (
                          <span className="w-5 h-5 rounded-full bg-purple-500 flex items-center justify-center text-white">
                              <Check className="w-3.5 h-3.5" strokeWidth={3} />
                          </span>
                      )}
                  </div>
                  <div>
                      <h3 className="font-bold text-gray-900 text-base">
                          {settings.language === 'sw' ? 'Stationery & Ofisi' : 'Stationery & Office'}
                      </h3>
                      <p className="text-xs text-gray-500 mt-1">
                        {settings.language === 'sw'
                          ? 'Inajumuisha ufuatiliaji vya shule/ofisi, photocopy na uchapishaji.'
                          : 'Perfect for bookstore items, office supplies, and custom printing.'}
                      </p>
                  </div>
              </div>

              {/* MICROFINANCE */}
              <div 
                  onClick={() => handleUpdateBusinessType('MICROFINANCE')}
                  className={`relative p-5 rounded-2xl border-2 cursor-pointer transition-all duration-200 flex flex-col justify-between space-y-4 group ${settings.businessType === 'MICROFINANCE' ? 'border-emerald-600 bg-emerald-50/40' : 'border-gray-100 hover:border-gray-200 hover:bg-gray-50/50'}`}
              >
                  <div className="flex justify-between items-start">
                      <div className="p-3 bg-emerald-100 rounded-xl text-emerald-600">
                          <Coins className="w-6 h-6" />
                      </div>
                      {settings.businessType === 'MICROFINANCE' && (
                          <span className="w-5 h-5 rounded-full bg-emerald-600 flex items-center justify-center text-white">
                              <Check className="w-3.5 h-3.5" strokeWidth={3} />
                          </span>
                      )}
                  </div>
                  <div>
                      <h3 className="font-bold text-gray-900 text-base">
                          {settings.language === 'sw' ? 'Taasisi ya Mikopo' : 'Microfinance & Lending'}
                      </h3>
                      <p className="text-xs text-gray-500 mt-1">
                        {settings.language === 'sw'
                          ? 'Inajumuisha usimamizi wa mikopo, riba, tarehe za marejesho, wadhamini, na kikokotoo cha fedha.'
                          : 'Enables loan management, flat interest rates, collateral logs, repayment terms, and a ledger calculator.'}
                      </p>
                  </div>
              </div>

              {/* CAR WASH */}
              <div 
                  onClick={() => handleUpdateBusinessType('CAR_WASH')}
                  className={`relative p-5 rounded-2xl border-2 cursor-pointer transition-all duration-200 flex flex-col justify-between space-y-4 group ${settings.businessType === 'CAR_WASH' ? 'border-cyan-600 bg-cyan-50/40' : 'border-gray-100 hover:border-gray-200 hover:bg-gray-50/50'}`}
              >
                  <div className="flex justify-between items-start">
                      <div className="p-3 bg-cyan-100 rounded-xl text-cyan-600">
                          <Car className="w-6 h-6" />
                      </div>
                      {settings.businessType === 'CAR_WASH' && (
                          <span className="w-5 h-5 rounded-full bg-cyan-600 flex items-center justify-center text-white">
                              <Check className="w-3.5 h-3.5" strokeWidth={3} />
                          </span>
                      )}
                  </div>
                  <div>
                      <h3 className="font-bold text-gray-900 text-base">
                          {settings.language === 'sw' ? 'Kuosha Magari / Car Wash' : 'Car Wash & Auto Spa'}
                      </h3>
                      <p className="text-xs text-gray-500 mt-1">
                        {settings.language === 'sw'
                          ? 'Vituo vya kuoshea (Bays), namba za gari (Plates), huduma za kuosha/vacuum/detailing, na kamisheni ya waoshaji.'
                          : 'Wash bays queue, plate numbers tracking, service packages, vehicle sizes, and washer commission calculations.'}
                      </p>
                  </div>
              </div>
          </div>

          {/* Demo Products Section / Mpangilio wa Data za Demo */}
          <div className="bg-white p-8 rounded-3xl shadow-sm border border-gray-100 mt-8">
              <div className="flex items-center space-x-3 mb-6">
                  <div className="p-2 bg-blue-50 text-primary rounded-lg">
                      <Crown className="w-5 h-5" />
                  </div>
                  <h2 className="text-xl font-bold text-gray-900">
                      {settings.language === 'sw' ? 'Mifumo ya Maonyesho (Demonstration Tools)' : 'Demonstration Mode Settings'}
                  </h2>
              </div>
              
              <p className="text-sm text-gray-500 mb-6 font-medium leading-relaxed">
                {settings.language === 'sw' 
                  ? 'Washa au zima bidhaa 20 za maonyesho (demo products) kwa kila aina ya biashara. Ukizima, bidhaa hizo zitaondoka bila kuvuruga bidhaa zako ulizojaza mwenyewe.' 
                  : 'Turn on or off 20 detailed demonstration products for each business type. Turning off demo mode safely cleans up demo records from products and category lists.'}
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {[
                      {
                          type: 'CAR_WASH' as const,
                          label: settings.language === 'sw' ? 'Kuosha Magari / Car Wash' : 'Car Wash & Auto Care',
                          description: settings.language === 'sw' ? 'Weka huduma 20 za mfano: Full wash, Engine wash, Polish, Carpet shampoo, n.k.' : 'Load 20 demo wash services, vehicle packages, buffing, and accessories...',
                          icon: <Car className="w-5 h-5 text-cyan-600" />,
                          bg: 'bg-cyan-50/50'
                      },
                      {
                          type: 'RETAIL' as const,
                          label: settings.language === 'sw' ? 'Biashara ya Rejareja' : 'General Retail',
                          description: settings.language === 'sw' ? 'Weka bidhaa 20 za majaribio kama vile Sabuni, Sukari, n.k.' : 'Load 20 demo items such as Soap, Sugar, Margarine...',
                          icon: <Store className="w-5 h-5 text-primary" />,
                          bg: 'bg-blue-50/50'
                      },
                      {
                          type: 'RESTAURANT' as const,
                          label: settings.language === 'sw' ? 'Mgahawa / Cafe' : 'Restaurant & Cafe',
                          description: settings.language === 'sw' ? 'Weka bidhaa 20 za kuku, chips, wali, soda, juisi hapa...' : 'Load 20 demo dishes like Chicken Chips, Pilau, Soda...',
                          icon: <Utensils className="w-5 h-5 text-orange-500" />,
                          bg: 'bg-orange-50/40'
                      },
                      {
                          type: 'PHARMACY' as const,
                          label: settings.language === 'sw' ? 'Duka la Dawa / Pharmacy' : 'Pharmacy & Drug Store',
                          description: settings.language === 'sw' ? 'Weka dawa 20 kama Paracetamol, Amoxicillin, n.k.' : 'Load 20 pharmaceutical products like Paracetamol, Amox...',
                          icon: <Pill className="w-5 h-5 text-emerald-500" />,
                          bg: 'bg-emerald-50/40'
                      },
                      {
                          type: 'STATIONERY' as const,
                          label: settings.language === 'sw' ? 'Stationery & Ofisi' : 'Stationery & Services',
                          description: settings.language === 'sw' ? 'Weka vifaa 20 vya shule kama vitabu, kalamu, photocopy...' : 'Load 20 office supplies like Counter books, pens, photocopy logs...',
                          icon: <Printer className="w-5 h-5 text-purple-500" />,
                          bg: 'bg-purple-50/40'
                      }
                  ].map((item) => {
                      const isActive = settings.demoActive?.[item.type] || false;
                      return (
                          <div 
                              key={item.type}
                              className={`flex items-center justify-between p-5 rounded-2xl border-2 transition-all duration-300 ${isActive ? 'border-[#007AFF] bg-blue-50/10' : 'border-gray-50 hover:border-gray-100 bg-gray-50/30'}`}
                          >
                              <div className="flex items-start space-x-4">
                                  <div className={`p-3 rounded-xl ${item.bg}`}>
                                      {item.icon}
                                  </div>
                                  <div className="space-y-1">
                                      <h4 className="font-bold text-gray-900 text-sm md:text-base flex items-center space-x-2">
                                          <span>{item.label}</span>
                                          {isActive && (
                                              <span className="text-[10px] bg-blue-100 text-primary font-bold px-2 py-0.5 rounded-full uppercase tracking-wider animate-pulse">
                                                  {settings.language === 'sw' ? 'Inafanya Kazi' : 'Active Demo'}
                                              </span>
                                          )}
                                      </h4>
                                      <p className="text-xs text-gray-500 leading-normal max-w-[260px] md:max-w-[280px]">
                                          {item.description}
                                      </p>
                                  </div>
                              </div>
                              
                              {/* Modern IOS Style Switch */}
                              <button
                                  onClick={() => toggleDemoMode(item.type)}
                                  type="button"
                                  className={`relative inline-flex h-7 w-12 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${isActive ? 'bg-[#007AFF]' : 'bg-gray-200'}`}
                                  role="switch"
                                  aria-checked={isActive}
                              >
                                  <span
                                      className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${isActive ? 'translate-x-5' : 'translate-x-0'}`}
                                  />
                              </button>
                          </div>
                      );
                  })}
              </div>
          </div>

          {/* Dynamic Reset Action Panel */}
          <div className="bg-red-50/50 dark:bg-rose-950/20 border-2 border-red-100 dark:border-rose-900/30 p-6 md:p-8 rounded-2xl md:rounded-3xl mt-8">
              <div className="flex items-center space-x-3 mb-4">
                  <div className="p-2 bg-red-100 dark:bg-rose-900/30 text-red-600 dark:text-rose-400 rounded-lg">
                      <AlertCircle className="w-5 h-5" />
                  </div>
                  <h3 className="text-base md:text-lg font-bold text-gray-900 dark:text-white">
                      {settings.language === 'sw' ? 'Weka Upya Mfumo Mzima (Factory Reset)' : 'Factory Reset Whole System'}
                  </h3>
              </div>
              <p className="text-xs md:text-sm text-gray-600 dark:text-gray-400 mb-6 font-medium leading-relaxed">
                  {settings.language === 'sw'
                    ? `Kuhamia kwenye aina mpya ya biashara? Kitufe hiki kitafuta data ZOTE (mauzo, bidhaa za zamani, n.k) na kuweka upya mfumo upya kwa kutumia bidhaa mpya za majaribio (demo products) za aina uliyochagua sasa hivi (${settings.businessType === 'RETAIL' ? 'Biashara ya Rejareja' : settings.businessType === 'RESTAURANT' ? 'Mgahawa / Cafe' : settings.businessType === 'PHARMACY' ? 'Duka la Dawa / Pharmacy' : 'Stationery & Ofisi'}).`
                    : `Transitioning to a new business type? This button will delete ALL current data (sales logs, past items, returns etc.) and complete a hard reset, initializing the system with fresh demo products for your currently selected type (${settings.businessType === 'RETAIL' ? 'General Retail' : settings.businessType === 'RESTAURANT' ? 'Restaurant / Cafe' : settings.businessType === 'PHARMACY' ? 'Pharmacy' : 'Stationery'}).`}
              </p>
              <button
                  onClick={() => clearSystemData(false, settings.businessType)}
                  className="px-5 py-3 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl shadow-md transition-transform hover:scale-[1.01] active:scale-[0.99] flex items-center space-x-2 text-xs md:text-sm"
              >
                  <span>{settings.language === 'sw' ? 'Futa Na Weka Upya Mfumo Mzima' : 'Reset & Re-initialize Entire System'}</span>
              </button>
          </div>
      </div>
          </>
      )}

      {activeTab === 'DALIPAY' && (
          <div className="space-y-8 animate-in fade-in duration-300">
              
              {/* Header Info Banner */}
              <div className="bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl relative overflow-hidden border border-blue-800/60">
                  <div className="absolute top-0 right-0 w-96 h-96 bg-blue-500/10 rounded-full blur-3xl pointer-events-none"></div>
                  <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
                      <div className="space-y-2 max-w-2xl">
                          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/20 text-blue-300 text-xs font-bold uppercase tracking-wider border border-blue-400/20">
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>Akaunti ya Vendor Pekee (Restricted)</span>
                          </div>
                          <h2 className="text-2xl sm:text-3xl font-black tracking-tight">
                              Mipangilio ya DaliPay API & Mapato ya Subscriptions
                          </h2>
                          <p className="text-blue-200/80 text-xs sm:text-sm leading-relaxed">
                              Malipo yote ya wateja wanaojisajili mtandaoni na wanaolipia vifurushi vya kila mwezi huwekwa moja kwa moja kwenye salio la akaunti yako ya DaliPay (Merchant Account) kupitia API credentials ulizojaza hapa chini.
                          </p>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-3">
                          <button
                              type="button"
                              onClick={handleTestDaliPay}
                              disabled={isTestingDaliPay}
                              className="px-5 py-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all"
                          >
                              <RefreshCw className={`w-4 h-4 ${isTestingDaliPay ? 'animate-spin' : ''}`} />
                              <span>Jaribu API ya DaliPay</span>
                          </button>
                          <a
                              href="https://app.dalipay.co.tz"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg shadow-blue-600/30 transition-all"
                          >
                              <span>DaliPay Portal</span>
                              <ExternalLink className="w-4 h-4" />
                          </a>
                      </div>
                  </div>
              </div>

              {/* Status & Metrics Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-white p-6 rounded-2xl shadow-xs border border-gray-100 flex items-center justify-between">
                      <div>
                          <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Jumla ya Mapato (Revenue)</p>
                          <p className="text-2xl font-black text-gray-900 mt-1">
                              TZS {transactions.filter(t => t.status === 'COMPLETED').reduce((acc, t) => acc + (t.amount || 0), 0).toLocaleString()}
                          </p>
                          <p className="text-[11px] text-emerald-600 font-semibold mt-1">Mapato halisi ya wateja</p>
                      </div>
                      <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                          <Wallet className="w-6 h-6" />
                      </div>
                  </div>

                  <div className="bg-white p-6 rounded-2xl shadow-xs border border-gray-100 flex items-center justify-between">
                      <div>
                          <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Malipo Yaliyokamilika</p>
                          <p className="text-2xl font-black text-blue-600 mt-1">
                              {transactions.filter(t => t.status === 'COMPLETED').length}
                          </p>
                          <p className="text-[11px] text-gray-500 mt-1">Miamala ya simu (USSD push)</p>
                      </div>
                      <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
                          <CheckCircle2 className="w-6 h-6" />
                      </div>
                  </div>

                  <div className="bg-white p-6 rounded-2xl shadow-xs border border-gray-100 flex items-center justify-between">
                      <div>
                          <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Bei ya Mwezi (Client Fee)</p>
                          <p className="text-2xl font-black text-gray-900 mt-1">
                              TZS {Number(pricingState.monthlyFeeTZS).toLocaleString()}
                          </p>
                          <p className="text-[11px] text-gray-500 mt-1">Kwa kila biashara / mwezi</p>
                      </div>
                      <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center">
                          <Crown className="w-6 h-6" />
                      </div>
                  </div>

                  <div className="bg-white p-6 rounded-2xl shadow-xs border border-gray-100 flex items-center justify-between">
                      <div>
                          <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Hali ya Gateway</p>
                          <p className="text-lg font-black text-gray-900 mt-1 flex items-center gap-1.5">
                              <span className={`w-2.5 h-2.5 rounded-full ${isDaliPayReady && daliPayState.environment === 'live' ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`}></span>
                              <span>{daliPayState.environment === 'live' ? 'Production (Live)' : 'Sandbox (Test)'}</span>
                          </p>
                          <p className="text-[11px] text-gray-500 mt-1">
                              {isDaliPayReady ? 'X-Public-Key & X-Secret-Key zimewekwa' : 'Weka API Keys za DaliPay'}
                          </p>
                      </div>
                      <div className="w-12 h-12 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center">
                          <CreditCard className="w-6 h-6" />
                      </div>
                  </div>
              </div>

              {/* Feedback Alert Messages */}
              {saveSuccessMsg && (
                  <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-bold flex items-center gap-2 animate-in fade-in">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                      <span>{saveSuccessMsg}</span>
                  </div>
              )}

              {saveErrorMsg && (
                  <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-bold flex items-center gap-2 animate-in fade-in">
                      <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
                      <span>{saveErrorMsg}</span>
                  </div>
              )}

              {daliPayTestResult && (
                  <div className={`p-4 rounded-2xl text-sm font-medium flex items-center gap-2 animate-in fade-in ${
                      daliPayTestResult.success ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
                  }`}>
                      {daliPayTestResult.success
                        ? <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600" />
                        : <AlertCircle className="w-5 h-5 shrink-0 text-rose-600" />}
                      <span>{daliPayTestResult.message}</span>
                  </div>
              )}

              {/* Main Configuration Forms */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                  
                  {/* Column 1: Vendor API Credentials (Official DaliPay API v1) */}
                  <form onSubmit={handleSaveDaliPay} autoComplete="off" className="lg:col-span-7 bg-white p-6 sm:p-8 rounded-3xl shadow-xs border border-gray-100 space-y-6">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-gray-100">
                          <div>
                              <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                                  <Lock className="w-5 h-5 text-blue-600" />
                                  <span>DaliPay API v1 Credentials (Vendor Account)</span>
                              </h3>
                              <p className="text-xs text-gray-500 mt-0.5">
                                  Base URL: <code className="font-mono text-blue-700 font-bold">https://app.dalipay.co.tz</code> — Malipo yote ya Business Owners huingia moja kwa moja kwenye akaunti hii ya Vendor.
                              </p>
                          </div>
                          {daliPayState.configuredViaEnv && (
                              <span className="text-[10px] font-extrabold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 shrink-0">
                                  ENV KEYS ACTIVE
                              </span>
                          )}
                      </div>

                      <div className="space-y-4">
                          <div>
                              <label className="block text-xs font-bold text-gray-600 uppercase mb-1.5">
                                  Hali ya Mazingira (Environment)
                              </label>
                              <select
                                  value={daliPayState.environment}
                                  onChange={(e) => setDaliPayState(prev => ({ ...prev, environment: e.target.value as any }))}
                                  className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-semibold text-gray-900 focus:bg-white focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                              >
                                  <option value="sandbox">Sandbox (Test — gw_pk_test_... / gw_sk_test_...)</option>
                                  <option value="live">Production (Live — gw_pk_production_... / gw_sk_production_...)</option>
                              </select>
                              <p className="text-[11px] text-gray-400 mt-1">
                                  Chagua Production (Live) unapoweka keys halisi za <code className="font-mono">gw_pk_production_...</code> na <code className="font-mono">gw_sk_production_...</code> kutoka https://app.dalipay.co.tz.
                              </p>
                          </div>

                          <div>
                              <div className="flex items-center justify-between mb-1.5">
                                  <label className="text-xs font-bold text-gray-600 uppercase flex items-center gap-1.5">
                                      <span>DaliPay Public Key (X-Public-Key)</span>
                                      <span className="text-[10px] text-blue-600 bg-blue-50 font-bold px-2 py-0.5 rounded-full">Lazima</span>
                                  </label>
                              </div>
                              <input
                                  type="text"
                                  name="dalipay_public_key_cfg"
                                  autoComplete="off"
                                  spellCheck={false}
                                  data-lpignore="true"
                                  data-1p-ignore="true"
                                  placeholder={daliPayState.environment === 'live' ? 'gw_pk_production_xxxxxxxxxxxxxxxx...' : 'gw_pk_test_xxxxxxxxxxxxxxxx...'}
                                  value={daliPayState.publicKey || ''}
                                  onChange={(e) => setDaliPayState(prev => ({ ...prev, publicKey: e.target.value }))}
                                  className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-mono text-gray-900 focus:bg-white focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                              />
                              <p className="text-[10px] text-gray-400 mt-1">Hutumiwa kwenye header <code className="font-mono">X-Public-Key</code> kuanzisha Collections (STK Push) na kukagua hali ya muamala.</p>
                          </div>

                          <div>
                              <div className="flex items-center justify-between mb-1.5">
                                  <label className="text-xs font-bold text-gray-600 uppercase flex items-center gap-1.5">
                                      <span>DaliPay Secret Key (X-Secret-Key)</span>
                                      {daliPayState.hasSecretKey && (
                                          <span className="text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-200 font-bold px-2 py-0.5 rounded-full">
                                              Imehifadhiwa Salama
                                          </span>
                                      )}
                                  </label>
                                  <button
                                      type="button"
                                      onClick={() => setShowApiKey(!showApiKey)}
                                      className="text-xs text-blue-600 hover:text-blue-700 font-semibold flex items-center gap-1"
                                  >
                                      {showApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                      <span>{showApiKey ? 'Ficha' : 'Onyesha'}</span>
                                  </button>
                              </div>
                              <input
                                  type={showApiKey ? 'text' : 'password'}
                                  name="dalipay_secret_key_cfg"
                                  autoComplete="new-password"
                                  spellCheck={false}
                                  data-lpignore="true"
                                  data-1p-ignore="true"
                                  readOnly={!daliPaySecretUnlocked}
                                  onFocus={() => setDaliPaySecretUnlocked(true)}
                                  placeholder={
                                      daliPayState.hasSecretKey
                                          ? 'Imehifadhiwa salama kwenye seva (acha wazi kubakiza, au bofya hapa kuweka mpya)'
                                          : (daliPayState.environment === 'live' ? 'gw_sk_production_xxxxxxxxxxxxxxxx...' : 'gw_sk_test_xxxxxxxxxxxxxxxx...')
                                  }
                                  value={daliPayState.secretKey || ''}
                                  onChange={(e) => {
                                      if (!daliPaySecretUnlocked) return;
                                      const val = e.target.value;
                                      setDaliPaySecretDirty(val.trim().length > 0);
                                      setDaliPayState(prev => ({ ...prev, secretKey: val }));
                                  }}
                                  className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-mono text-gray-900 focus:bg-white focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                              />
                              <p className="text-[10px] text-gray-400 mt-1">Inahifadhiwa kwenye seva pekee (haiwezi kuonekana kwenye kivinjari cha wateja) na inatumwa kupitia <code className="font-mono">X-Secret-Key</code>.</p>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <div>
                                  <label className="block text-xs font-bold text-gray-600 uppercase mb-1.5">
                                      DaliPay Key ID (X-Key-Id - Hiari)
                                  </label>
                                  <input
                                      type="text"
                                      name="dalipay_key_id_cfg"
                                      autoComplete="off"
                                      spellCheck={false}
                                      placeholder="Weka Key ID kama umepewa (Hiari)"
                                      value={daliPayState.keyId || ''}
                                      onChange={(e) => setDaliPayState(prev => ({ ...prev, keyId: e.target.value }))}
                                      className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-mono text-gray-900 focus:bg-white focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                                  />
                              </div>

                              <div>
                                  <label className="block text-xs font-bold text-gray-600 uppercase mb-1.5">
                                      Barua Pepe ya Vendor (Taarifa)
                                  </label>
                                  <input
                                      type="email"
                                      name="dalipay_vendor_email_cfg"
                                      autoComplete="off"
                                      placeholder="vendor@nexuspos.co.tz"
                                      value={daliPayState.vendorEmail || ''}
                                      onChange={(e) => setDaliPayState(prev => ({ ...prev, vendorEmail: e.target.value }))}
                                      className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium text-gray-900 focus:bg-white focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                                  />
                              </div>
                          </div>

                          <div>
                              <div className="flex items-center justify-between mb-1.5">
                                  <label className="text-xs font-bold text-gray-600 uppercase flex items-center gap-1.5">
                                      <span>Webhook Secret (HMAC-SHA256 Verification - Hiari)</span>
                                      {daliPayState.hasWebhookSecret && (
                                          <span className="text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-200 font-bold px-2 py-0.5 rounded-full">
                                              Imehifadhiwa
                                          </span>
                                      )}
                                  </label>
                              </div>
                              <input
                                  type="password"
                                  name="dalipay_webhook_secret_cfg"
                                  autoComplete="new-password"
                                  spellCheck={false}
                                  data-lpignore="true"
                                  data-1p-ignore="true"
                                  readOnly={!daliPayWebhookUnlocked}
                                  onFocus={() => setDaliPayWebhookUnlocked(true)}
                                  placeholder={
                                      daliPayState.hasWebhookSecret
                                          ? 'Imehifadhiwa salama (acha wazi kubakiza)'
                                          : 'Acha wazi kama DaliPay inatumia Secret Key kuthibitisha signature'
                                  }
                                  value={daliPayState.webhookSecret || ''}
                                  onChange={(e) => {
                                      if (!daliPayWebhookUnlocked) return;
                                      const val = e.target.value;
                                      setDaliPayWebhookDirty(val.trim().length > 0);
                                      setDaliPayState(prev => ({ ...prev, webhookSecret: val }));
                                  }}
                                  className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-mono text-gray-900 focus:bg-white focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                              />
                              <p className="text-[10px] text-gray-400 mt-1">Hutumiwa kuthibitisha header ya <code className="font-mono">X-Dalipay-Signature</code> kwa HMAC-SHA256 kabla ya kuwasha subscription.</p>
                          </div>

                          {/* Custom Domain Webhook URL Input */}
                          <div>
                              <div className="flex items-center justify-between mb-1.5">
                                  <label className="text-xs font-bold text-gray-600 uppercase flex items-center gap-1.5">
                                      <span>Webhook URL Yako (Domain Yako)</span>
                                      {daliPayState.callbackUrl?.trim() ? (
                                          <span className="text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-200 font-bold px-2 py-0.5 rounded-full">
                                              Domain Maalum
                                          </span>
                                      ) : (
                                          <span className="text-[10px] text-slate-600 bg-slate-100 font-bold px-2 py-0.5 rounded-full">
                                              Auto
                                          </span>
                                      )}
                                  </label>
                                  {daliPayState.callbackUrl?.trim() && (
                                      <button
                                          type="button"
                                          onClick={() => setDaliPayState(prev => ({ ...prev, callbackUrl: '' }))}
                                          className="text-[11px] text-rose-600 hover:text-rose-700 font-semibold"
                                      >
                                          Futa (Tumia Auto)
                                      </button>
                                  )}
                              </div>
                              <input
                                  type="text"
                                  placeholder="https://domainyako.com/api/v1/payments/webhook"
                                  value={daliPayState.callbackUrl || ''}
                                  onChange={(e) => setDaliPayState(prev => ({ ...prev, callbackUrl: e.target.value }))}
                                  className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-mono text-gray-900 focus:bg-white focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                              />
                              <p className="text-[10px] text-gray-400 mt-1">
                                  Pindi utakaponunua domain yako, iweke hapa (unaweza kuweka <code className="font-mono">https://domainyako.com</code> au URL kamili) kisha bofya <strong>Hifadhi</strong> — mfumo utaongeza <code className="font-mono">/api/v1/payments/webhook</code> moja kwa moja. Ukiacha wazi, mfumo utatumia anwani ya sasa.
                              </p>
                          </div>

                          {/* Webhook Endpoint Copy Box */}
                          <div className="p-4 rounded-2xl bg-blue-50/60 border border-blue-200/60 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-bold text-blue-900 uppercase">
                                      Webhook URL Inayotumika Sasa (Weka kwenye DaliPay):
                                  </span>
                                  <button
                                      type="button"
                                      onClick={handleCopyWebhook}
                                      className="text-xs text-blue-700 hover:text-blue-900 font-bold flex items-center gap-1 bg-white px-2.5 py-1 rounded-lg border border-blue-200 shadow-xs shrink-0"
                                  >
                                      {copiedWebhook ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                                      <span>{copiedWebhook ? 'Imenakiliwa!' : 'Nakili URL'}</span>
                                  </button>
                              </div>
                              <code className="block bg-white p-2.5 rounded-xl border border-blue-200 text-xs text-blue-700 font-mono select-all break-all">
                                  {getEffectiveWebhookUrl()}
                              </code>
                              <p className="text-[11px] text-blue-700/80">
                                  Nakili na uweke URL hii kwenye dashibodi yako ya <strong>https://app.dalipay.co.tz → Settings → Webhook URL</strong> ili mfumo upokee majibu ya <code className="font-mono">collection.success</code> na <code className="font-mono">collection.failed</code> papo hapo.
                              </p>
                          </div>
                      </div>

                      <div className="pt-4 border-t border-gray-100 flex items-center justify-end gap-3">
                          <button
                              type="submit"
                              disabled={isSavingDaliPay}
                              className="px-6 py-3.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-sm shadow-md shadow-blue-600/30 flex items-center gap-2 transition-all active:scale-95 disabled:opacity-50"
                          >
                              <Save className="w-4 h-4" />
                              <span>{isSavingDaliPay ? 'Inahifadhi...' : 'Hifadhi Mipangilio ya DaliPay'}</span>
                          </button>
                      </div>
                  </form>

                  {/* Column 2: Subscription Pricing & Rules */}
                  <div className="lg:col-span-5 space-y-6">
                      
                      <div className="bg-white p-6 sm:p-8 rounded-3xl shadow-xs border border-gray-100 space-y-5">
                          <div className="pb-3 border-b border-gray-100">
                              <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                                  <DollarSign className="w-5 h-5 text-emerald-600" />
                                  <span>Bei za Vifurushi vya Wateja</span>
                              </h3>
                              <p className="text-xs text-gray-500 mt-0.5">
                                  Kiasi ambacho wateja watatozwa wanapolipa kwa DaliPay.
                              </p>
                          </div>

                          <div className="space-y-4">
                              <div>
                                  <label className="block text-xs font-bold text-gray-600 uppercase mb-1.5">
                                      Kifurushi cha Mwezi 1 (Monthly - TZS)
                                  </label>
                                  <div className="relative">
                                      <span className="absolute left-3.5 top-3 text-xs font-bold text-gray-400">TZS</span>
                                      <input
                                          type="number"
                                          value={pricingState.monthlyFeeTZS}
                                          onChange={(e) => setPricingState(prev => ({ ...prev, monthlyFeeTZS: Number(e.target.value) }))}
                                          className="w-full pl-14 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold text-gray-900 focus:bg-white focus:ring-2 focus:ring-blue-500 outline-none"
                                      />
                                  </div>
                                  <p className="text-[11px] text-gray-400 mt-1">Bei ya kawaida ya mwezi mmoja (default: TZS 30,000)</p>
                              </div>

                              <div>
                                  <label className="block text-xs font-bold text-gray-600 uppercase mb-1.5">
                                      Kifurushi cha Miezi 3 (Quarterly - TZS)
                                  </label>
                                  <div className="relative">
                                      <span className="absolute left-3.5 top-3 text-xs font-bold text-gray-400">TZS</span>
                                      <input
                                          type="number"
                                          value={pricingState.quarterlyFeeTZS}
                                          onChange={(e) => setPricingState(prev => ({ ...prev, quarterlyFeeTZS: Number(e.target.value) }))}
                                          className="w-full pl-14 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold text-gray-900 focus:bg-white focus:ring-2 focus:ring-blue-500 outline-none"
                                      />
                                  </div>
                                  <p className="text-[11px] text-gray-400 mt-1">Bei ya miezi 3 (default: TZS 80,000)</p>
                              </div>

                              <div>
                                  <label className="block text-xs font-bold text-gray-600 uppercase mb-1.5">
                                      Kifurushi cha Miezi 6 (Semi-Annual - TZS)
                                  </label>
                                  <div className="relative">
                                      <span className="absolute left-3.5 top-3 text-xs font-bold text-gray-400">TZS</span>
                                      <input
                                          type="number"
                                          value={pricingState.semiAnnualFeeTZS}
                                          onChange={(e) => setPricingState(prev => ({ ...prev, semiAnnualFeeTZS: Number(e.target.value) }))}
                                          className="w-full pl-14 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold text-gray-900 focus:bg-white focus:ring-2 focus:ring-blue-500 outline-none"
                                      />
                                  </div>
                                  <p className="text-[11px] text-gray-400 mt-1">Bei ya miezi 6 (default: TZS 150,000)</p>
                              </div>

                              <div>
                                  <label className="block text-xs font-bold text-gray-600 uppercase mb-1.5">
                                      Kifurushi cha Mwaka 1 (Annual - TZS)
                                  </label>
                                  <div className="relative">
                                      <span className="absolute left-3.5 top-3 text-xs font-bold text-gray-400">TZS</span>
                                      <input
                                          type="number"
                                          value={pricingState.annualFeeTZS}
                                          onChange={(e) => setPricingState(prev => ({ ...prev, annualFeeTZS: Number(e.target.value) }))}
                                          className="w-full pl-14 pr-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold text-gray-900 focus:bg-white focus:ring-2 focus:ring-blue-500 outline-none"
                                      />
                                  </div>
                                  <p className="text-[11px] text-gray-400 mt-1">Bei ya mwaka mzima (default: TZS 280,000)</p>
                              </div>

                              <div>
                                  <label className="block text-xs font-bold text-gray-600 uppercase mb-1.5">
                                      Muda wa Majaribio ya Bure (Free Trial Days)
                                  </label>
                                  <input
                                      type="number"
                                      value={pricingState.trialDurationDays}
                                      onChange={(e) => setPricingState(prev => ({ ...prev, trialDurationDays: Number(e.target.value) }))}
                                      className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold text-gray-900 focus:bg-white focus:ring-2 focus:ring-blue-500 outline-none"
                                  />
                                  <p className="text-[11px] text-gray-400 mt-1">Siku za bure anazopata mteja mpya anapojifungulia akaunti (default: 14)</p>
                              </div>

                              <button
                                  type="button"
                                  onClick={handleSaveDaliPay}
                                  className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs sm:text-sm transition-all shadow-md active:scale-95 flex items-center justify-center gap-2"
                              >
                                  <Save className="w-4 h-4" />
                                  <span>Hifadhi Bei Mpya za Vifurushi</span>
                              </button>
                          </div>
                      </div>

                      {/* DaliPay Channels Accepted Notice */}
                      <div className="p-6 rounded-3xl bg-slate-900 text-white space-y-3">
                          <h4 className="font-bold text-sm flex items-center gap-2">
                              <span>Mitandao 5 ya Malipo Inayopokelewa</span>
                              <span className="text-xs bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded-full">Tanzania</span>
                          </h4>
                          <p className="text-xs text-slate-300 leading-relaxed">
                              DaliPay Collections API (<code className="text-blue-300 font-mono">/api/v1/collections</code>) inaunganisha moja kwa moja na mitandao yote 5 ya Tanzania kwa namba ya tarakimu 10 (<code className="text-blue-300 font-mono">07XXXXXXXX</code>):
                          </p>
                          <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                              <div className="p-2.5 rounded-xl bg-slate-800 border border-slate-700 font-bold flex items-center gap-2">
                                  <span className="w-2 h-2 rounded-full bg-red-500"></span>
                                  <span>M-Pesa (Mpesa)</span>
                              </div>
                              <div className="p-2.5 rounded-xl bg-slate-800 border border-slate-700 font-bold flex items-center gap-2">
                                  <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                                  <span>Tigo Pesa (Tigo)</span>
                              </div>
                              <div className="p-2.5 rounded-xl bg-slate-800 border border-slate-700 font-bold flex items-center gap-2">
                                  <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                                  <span>Airtel Money (Airtel)</span>
                              </div>
                              <div className="p-2.5 rounded-xl bg-slate-800 border border-slate-700 font-bold flex items-center gap-2">
                                  <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                                  <span>HaloPesa (Halopesa)</span>
                              </div>
                              <div className="p-2.5 rounded-xl bg-slate-800 border border-slate-700 font-bold flex items-center gap-2 col-span-2">
                                  <span className="w-2 h-2 rounded-full bg-cyan-400"></span>
                                  <span>AzamPesa (Azampesa)</span>
                              </div>
                          </div>
                      </div>

                  </div>

              </div>

              {/* Real-time Subscriptions Transactions Table */}
              <div className="bg-white p-6 sm:p-8 rounded-3xl shadow-xs border border-gray-100 space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                          <h3 className="text-xl font-bold text-gray-900 flex items-center gap-2">
                              <Smartphone className="w-5 h-5 text-blue-600" />
                              <span>Miamala ya Malipo ya DaliPay (Subscription Ledger)</span>
                          </h3>
                          <p className="text-xs text-gray-500 mt-0.5">
                              Orodha ya malipo yote yaliyofanywa na wateja wa maduka mbalimbali.
                          </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                          {/* Filter Tabs */}
                          <div className="flex flex-wrap bg-gray-100 p-1 rounded-xl text-xs font-bold text-gray-600">
                              <button
                                  onClick={() => setTransactionFilter('ALL')}
                                  className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${transactionFilter === 'ALL' ? 'bg-white text-gray-900 shadow-xs' : 'hover:text-gray-900'}`}
                              >
                                  Zote ({transactions.length})
                              </button>
                              <button
                                  onClick={() => setTransactionFilter('COMPLETED')}
                                  className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${transactionFilter === 'COMPLETED' ? 'bg-white text-emerald-600 shadow-xs' : 'hover:text-gray-900'}`}
                              >
                                  Imefanikiwa ({transactions.filter(t => t.status === 'COMPLETED').length})
                              </button>
                              <button
                                  onClick={() => setTransactionFilter('FAILED')}
                                  className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${transactionFilter === 'FAILED' ? 'bg-white text-rose-600 shadow-xs' : 'hover:text-gray-900'}`}
                              >
                                  Imeshindwa ({transactions.filter(t => t.status === 'FAILED' || t.status === 'CANCELLED').length})
                              </button>
                              <button
                                  onClick={() => setTransactionFilter('PENDING')}
                                  className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${transactionFilter === 'PENDING' ? 'bg-white text-amber-600 shadow-xs' : 'hover:text-gray-900'}`}
                              >
                                  Zinasubiri ({transactions.filter(t => t.status === 'PENDING').length})
                              </button>
                          </div>

                          <button
                              type="button"
                              onClick={() => setActiveTab('TRANSACTIONS')}
                              className="px-3 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                              <TrendingUp className="w-3.5 h-3.5" />
                              <span>{settings.language === 'sw' ? 'Mapato kwa Tarehe' : 'Revenue by Date'}</span>
                          </button>

                          <button
                              onClick={() => fetchTransactions()}
                              disabled={isLoadingTransactions}
                              className="p-2 bg-gray-50 hover:bg-gray-100 rounded-xl text-gray-600 transition-colors cursor-pointer"
                              title="Pakia miamala mipya"
                          >
                              <RefreshCw className={`w-4 h-4 ${isLoadingTransactions ? 'animate-spin' : ''}`} />
                          </button>
                      </div>
                  </div>

                  {/* Transactions Table */}
                  <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                          <thead>
                              <tr className="border-b border-gray-100 text-gray-400 uppercase tracking-wider">
                                  <th className="py-3 px-4 font-bold">Tarehe</th>
                                  <th className="py-3 px-4 font-bold">Kumbukumbu (Ref)</th>
                                  <th className="py-3 px-4 font-bold">Biashara / Duka</th>
                                  <th className="py-3 px-4 font-bold">Simu & Mtandao</th>
                                  <th className="py-3 px-4 font-bold">Kiasi</th>
                                  <th className="py-3 px-4 font-bold">Kifurushi</th>
                                  <th className="py-3 px-4 font-bold">Hali</th>
                              </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100 font-medium">
                              {transactions
                                  .filter(t =>
                                      transactionFilter === 'ALL' ||
                                      (transactionFilter === 'FAILED'
                                          ? (t.status === 'FAILED' || t.status === 'CANCELLED')
                                          : t.status === transactionFilter)
                                  )
                                  .map((tx) => (
                                      <tr key={tx.id || tx.reference} className="hover:bg-gray-50/80 transition-colors">
                                          <td className="py-3.5 px-4 text-gray-500 whitespace-nowrap">
                                              {tx.createdAt ? new Date(tx.createdAt).toLocaleString() : 'Leo'}
                                          </td>
                                          <td className="py-3.5 px-4 font-mono font-bold text-gray-900 whitespace-nowrap">
                                              <div>{tx.externalId || tx.reference}</div>
                                              {tx.uuid && (
                                                  <div className="text-[10px] font-normal text-gray-400">UUID: {tx.uuid.slice(0, 14)}...</div>
                                              )}
                                          </td>
                                          <td className="py-3.5 px-4 font-bold text-gray-800">
                                              <div>{tx.businessName || 'Duka Jipya'}</div>
                                              {tx.businessType && (
                                                  <div className="text-[10px] font-semibold text-gray-400">{tx.businessType}</div>
                                              )}
                                          </td>
                                          <td className="py-3.5 px-4 whitespace-nowrap">
                                              <span className="font-mono text-gray-700">{tx.phone}</span>
                                              <span className="ml-2 px-1.5 py-0.5 rounded text-[10px] bg-gray-100 text-gray-600 font-bold">
                                                  {tx.provider || tx.channel || 'Mpesa'}
                                              </span>
                                          </td>
                                          <td className="py-3.5 px-4 font-black text-gray-900 whitespace-nowrap">
                                              TZS {Number(tx.amount || 0).toLocaleString()}
                                          </td>
                                          <td className="py-3.5 px-4">
                                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                                  {tx.plan === 'ANNUAL' ? 'Mwaka 1' : tx.plan === 'SEMI_ANNUAL' ? 'Miezi 6' : tx.plan === 'QUARTERLY' ? 'Miezi 3' : 'Mwezi 1'}
                                              </span>
                                          </td>
                                          <td className="py-3.5 px-4 whitespace-nowrap">
                                              <span className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wide inline-flex items-center gap-1 ${
                                                  tx.status === 'COMPLETED'
                                                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                                      : tx.status === 'PENDING'
                                                      ? 'bg-amber-100 text-amber-800 border border-amber-200 animate-pulse'
                                                      : 'bg-rose-100 text-rose-800 border border-rose-200'
                                              }`}>
                                                  <span className={`w-1.5 h-1.5 rounded-full ${tx.status === 'COMPLETED' ? 'bg-emerald-600' : tx.status === 'PENDING' ? 'bg-amber-600' : 'bg-rose-600'}`}></span>
                                                  <span>{tx.status}</span>
                                              </span>
                                              {tx.failureReason && (
                                                  <div className="text-[10px] text-rose-600 mt-0.5 max-w-[180px] truncate" title={tx.failureReason}>
                                                      {tx.failureReason}
                                                  </div>
                                              )}
                                          </td>
                                      </tr>
                                  ))}

                              {transactions.length === 0 && (
                                  <tr>
                                      <td colSpan={7} className="py-12 text-center text-gray-400">
                                          Hakuna miamala ya malipo ya DaliPay iliyopatikana kwa sasa.
                                      </td>
                                  </tr>
                              )}
                          </tbody>
                      </table>
                  </div>
              </div>

          </div>
      )}

      {activeTab === 'TRANSACTIONS' && (
          <VendorRevenueTransactionsTab
              transactions={transactions}
              isLoading={isLoadingTransactions}
              onRefresh={fetchTransactions}
              language={settings.language}
          />
      )}

      {activeTab === 'VISITORS' && (
          <VendorVisitorAnalyticsTab language={settings.language} />
      )}

      {activeTab === 'ANNOUNCEMENTS' && (
          <VendorAnnouncementTab
              language={settings.language}
              onStatusChange={setIsAnnouncementActive}
          />
      )}

      {activeTab === 'SMS' && (
          <VendorSmsTab
              language={settings.language}
              onPoolBalanceChange={setSmsPoolBalance}
          />
      )}

      {activeTab === 'SYSTEM_BACKUP' && (
          <VendorSystemBackupTab
              language={settings.language}
              onAutoBackupStatusChange={setIsAutoBackupActive}
          />
      )}

      {activeTab === 'SYSTEM_HEALTH' && (() => {
          const isSw = settings.language === 'sw';
          const formatSize = (bytes?: number | null) => {
              const b = Number(bytes || 0);
              if (!Number.isFinite(b) || b <= 0) return '0 B';
              if (b < 1024) return `${b} B`;
              if (b < 1024 ** 2) return `${(b / 1024).toFixed(1)} KB`;
              if (b < 1024 ** 3) return `${(b / (1024 ** 2)).toFixed(2)} MB`;
              return `${(b / (1024 ** 3)).toFixed(2)} GB`;
          };
          const formatDuration = (secs?: number | null) => {
              const s = Math.max(0, Math.floor(Number(secs || 0)));
              const d = Math.floor(s / 86400);
              const h = Math.floor((s % 86400) / 3600);
              const m = Math.floor((s % 3600) / 60);
              if (d > 0) return `${d}d ${h}h ${m}m`;
              if (h > 0) return `${h}h ${m}m`;
              return `${m}m ${s % 60}s`;
          };
          const disk = systemHealth?.storage?.disk;
          const folders = systemHealth?.storage?.folders;
          const db = systemHealth?.database;
          const srv = systemHealth?.server;

          return (
              <div className="space-y-6">
                  {/* Top Control & Overall Health Banner */}
                  <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="flex items-start gap-4">
                          <div className={`p-3.5 rounded-2xl shrink-0 ${
                              !systemHealth
                                  ? 'bg-blue-50 text-[#007AFF] dark:bg-blue-950/50'
                                  : systemHealth.overallStatus === 'CRITICAL'
                                      ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/50'
                                      : systemHealth.overallStatus === 'WARNING'
                                          ? 'bg-amber-50 text-amber-600 dark:bg-amber-950/50'
                                          : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50'
                          }`}>
                              <Activity className="w-7 h-7" />
                          </div>
                          <div>
                              <div className="flex flex-wrap items-center gap-2">
                                  <h2 className="text-xl font-black text-gray-900 dark:text-white">
                                      {isSw ? 'Afya ya Database (MySQL) & Nafasi ya Seva' : 'Database (MySQL) Health & Server Storage'}
                                  </h2>
                                  {systemHealth && (
                                      <span className={`text-xs font-extrabold px-3 py-1 rounded-full ${
                                          systemHealth.overallStatus === 'CRITICAL'
                                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-200'
                                              : systemHealth.overallStatus === 'WARNING'
                                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200'
                                                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200'
                                      }`}>
                                          {systemHealth.overallStatus === 'CRITICAL'
                                              ? (isSw ? 'KUNA TATIZO KUBWA' : 'CRITICAL ISSUE')
                                              : systemHealth.overallStatus === 'WARNING'
                                                  ? (isSw ? 'KUNA TAHADHARI' : 'WARNING')
                                                  : (isSw ? 'MFUMO UKO SALAMA' : 'ALL SYSTEMS HEALTHY')}
                                      </span>
                                  )}
                              </div>
                              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                                  {systemHealth
                                      ? (isSw
                                          ? `Ukaguzi wa mwisho: ${new Date(systemHealth.checkedAt).toLocaleString()} • Kikomo cha picha: ${systemHealth.storage.imageUploadPolicy.maxUploadMb}MB (HD ${systemHealth.storage.imageUploadPolicy.recommendedMaxDimensionPx}px)`
                                          : `Last checked: ${new Date(systemHealth.checkedAt).toLocaleString()} • Image limit: ${systemHealth.storage.imageUploadPolicy.maxUploadMb}MB (HD ${systemHealth.storage.imageUploadPolicy.recommendedMaxDimensionPx}px)`)
                                      : (isSw ? 'Inakusanya taarifa za MySQL na nafasi ya diski kwenye seva...' : 'Fetching live MySQL diagnostics and server disk storage...')}
                              </p>
                          </div>
                      </div>
                      <button
                          type="button"
                          onClick={fetchSystemHealth}
                          disabled={isLoadingSystemHealth}
                          className="px-5 py-3 rounded-2xl bg-[#007AFF] hover:bg-blue-600 disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm cursor-pointer shrink-0"
                      >
                          <RefreshCw className={`w-4 h-4 ${isLoadingSystemHealth ? 'animate-spin' : ''}`} />
                          <span>{isLoadingSystemHealth ? (isSw ? 'Inapima...' : 'Checking...') : (isSw ? 'Pima Tena Sasa' : 'Refresh Health')}</span>
                      </button>
                  </div>

                  {systemHealthError && (
                      <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300 text-sm font-semibold flex items-center gap-3">
                          <AlertCircle className="w-5 h-5 shrink-0" />
                          <span>{systemHealthError}</span>
                      </div>
                  )}

                  {/* Active Alerts / Challenges */}
                  {systemHealth && (
                      systemHealth.alerts.length > 0 ? (
                          <div className="space-y-3">
                              {systemHealth.alerts.map((al, idx) => (
                                  <div
                                      key={`${al.code}-${idx}`}
                                      className={`p-4 rounded-2xl border flex items-start gap-3 ${
                                          al.level === 'critical'
                                              ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60 text-rose-900 dark:text-rose-200'
                                              : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-200'
                                      }`}
                                  >
                                      <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                                      <div>
                                          <p className="font-bold text-sm">{isSw ? al.titleSw : al.titleEn}</p>
                                          <p className="text-xs mt-0.5 opacity-90">{isSw ? al.detailSw : al.detailEn}</p>
                                      </div>
                                  </div>
                              ))}
                          </div>
                      ) : (
                          <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-200 text-sm font-semibold flex items-center gap-3">
                              <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600" />
                              <span>
                                  {isSw
                                      ? 'Hongera! Hakuna changamoto yoyote iliyogunduliwa kwenye MySQL Database wala nafasi ya Seva.'
                                      : 'All clear! No issues detected in MySQL Database or Server Disk Storage.'}
                              </span>
                          </div>
                      )
                  )}

                  {systemHealth && (
                      <>
                          {/* 4 Main Telemetry Cards */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                              {/* Card 1: MySQL Connection & Latency */}
                              <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-xs space-y-3">
                                  <div className="flex items-center justify-between">
                                      <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                                          {isSw ? 'Muunganisho wa MySQL' : 'MySQL Connection'}
                                      </span>
                                      <Database className={`w-5 h-5 ${db?.connected ? 'text-emerald-500' : 'text-rose-500'}`} />
                                  </div>
                                  <div className="flex items-baseline gap-2">
                                      <span className={`text-2xl font-black ${db?.connected ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                                          {db?.connected ? (isSw ? 'IMEUNGANISHWA' : 'CONNECTED') : (isSw ? 'IMEKATIKA' : 'DISCONNECTED')}
                                      </span>
                                  </div>
                                  <div className="text-xs text-gray-500 dark:text-gray-400 space-y-1">
                                      <p>DB: <span className="font-bold text-gray-800 dark:text-gray-200">{db?.database}</span> ({db?.host}:{db?.port})</p>
                                      <p>{isSw ? 'Kasi ya Mwitikio' : 'Ping Latency'}: <span className="font-bold text-gray-800 dark:text-gray-200">{db?.latencyMs !== null && db?.latencyMs !== undefined ? `${db.latencyMs} ms` : '—'}</span> • v{db?.version || '—'}</p>
                                      <p>{isSw ? 'Miunganisho Hai' : 'Active Threads'}: <span className="font-bold text-gray-800 dark:text-gray-200">{db?.threadsConnected ?? 0} / {db?.maxConnections || '—'}</span></p>
                                  </div>
                              </div>

                              {/* Card 2: Database Size & Records */}
                              <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-xs space-y-3">
                                  <div className="flex items-center justify-between">
                                      <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                                          {isSw ? 'Ukubwa wa Database' : 'Database Footprint'}
                                      </span>
                                      <Layers className="w-5 h-5 text-[#007AFF]" />
                                  </div>
                                  <div className="text-2xl font-black text-gray-900 dark:text-white">
                                      {formatSize(db?.totalDbBytes)}
                                  </div>
                                  <div className="text-xs text-gray-500 dark:text-gray-400 space-y-1">
                                      <p>{isSw ? 'Jedwali' : 'Tables'}: <span className="font-bold text-gray-800 dark:text-gray-200">{db?.tableCount ?? 0}</span> • Users: <span className="font-bold text-gray-800 dark:text-gray-200">{db?.recordCounts?.users ?? 0}</span></p>
                                      <p>Products: <span className="font-bold text-gray-800 dark:text-gray-200">{db?.recordCounts?.products ?? 0}</span> • Sales: <span className="font-bold text-gray-800 dark:text-gray-200">{db?.recordCounts?.sales ?? 0}</span></p>
                                      <p>Images: <span className="font-bold text-gray-800 dark:text-gray-200">{db?.recordCounts?.images ?? 0}</span> • Logs: <span className="font-bold text-gray-800 dark:text-gray-200">{db?.recordCounts?.logs ?? 0}</span></p>
                                  </div>
                              </div>

                              {/* Card 3: Server Disk Storage */}
                              <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-xs space-y-3">
                                  <div className="flex items-center justify-between">
                                      <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                                          {isSw ? 'Nafasi ya Seva (Disk)' : 'Server Disk Storage'}
                                      </span>
                                      <HardDrive className="w-5 h-5 text-indigo-500" />
                                  </div>
                                  {disk?.available ? (
                                      <>
                                          <div className="flex items-baseline justify-between gap-2">
                                              <span className="text-2xl font-black text-gray-900 dark:text-white">
                                                  {formatSize(disk.usedBytes)}
                                              </span>
                                              <span className="text-xs font-bold text-gray-500">
                                                  / {formatSize(disk.totalBytes)} ({disk.usedPercent}%)
                                              </span>
                                          </div>
                                          <div className="w-full h-2.5 bg-gray-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                              <div
                                                  className={`h-full rounded-full transition-all ${
                                                      disk.usedPercent >= 90 ? 'bg-rose-500' : disk.usedPercent >= 75 ? 'bg-amber-500' : 'bg-emerald-500'
                                                  }`}
                                                  style={{ width: `${Math.min(100, Math.max(2, disk.usedPercent))}%` }}
                                              />
                                          </div>
                                          <p className="text-xs text-gray-500 dark:text-gray-400">
                                              {isSw ? 'Nafasi iliyobaki wazi' : 'Free space available'}: <span className="font-bold text-emerald-600 dark:text-emerald-400">{formatSize(disk.freeBytes)}</span>
                                          </p>
                                      </>
                                  ) : (
                                      <p className="text-xs text-gray-500">{isSw ? 'Taarifa za diski hazikupatikana.' : 'Disk stats unavailable.'}</p>
                                  )}
                              </div>

                              {/* Card 4: Server RAM & Uptime */}
                              <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-xs space-y-3">
                                  <div className="flex items-center justify-between">
                                      <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                                          {isSw ? 'RAM & Uhai wa Seva' : 'Server RAM & Uptime'}
                                      </span>
                                      <Cpu className="w-5 h-5 text-violet-500" />
                                  </div>
                                  <div className="flex items-baseline justify-between gap-2">
                                      <span className="text-2xl font-black text-gray-900 dark:text-white">
                                          {formatSize(srv?.usedMemBytes)}
                                      </span>
                                      <span className="text-xs font-bold text-gray-500">
                                          / {formatSize(srv?.totalMemBytes)} ({srv?.memUsedPercent ?? 0}%)
                                      </span>
                                  </div>
                                  <div className="w-full h-2.5 bg-gray-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                      <div
                                          className={`h-full rounded-full transition-all ${
                                              (srv?.memUsedPercent ?? 0) >= 90 ? 'bg-rose-500' : (srv?.memUsedPercent ?? 0) >= 75 ? 'bg-amber-500' : 'bg-[#007AFF]'
                                          }`}
                                          style={{ width: `${Math.min(100, Math.max(2, srv?.memUsedPercent ?? 0))}%` }}
                                      />
                                  </div>
                                  <div className="text-xs text-gray-500 dark:text-gray-400 space-y-0.5">
                                      <p>App Uptime: <span className="font-bold text-gray-800 dark:text-gray-200">{formatDuration(srv?.appUptimeSeconds)}</span> • CPU: {srv?.cpuCount} cores</p>
                                      <p>Node RSS: <span className="font-bold text-gray-800 dark:text-gray-200">{formatSize(srv?.processRssBytes)}</span> • SSE: {srv?.sseClients ?? 0}</p>
                                  </div>
                              </div>
                          </div>

                          {/* Folder Storage Breakdown & Image Limit Policy */}
                          <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-xs space-y-4">
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                  <div>
                                      <h3 className="text-base font-black text-gray-900 dark:text-white flex items-center gap-2">
                                          <Server className="w-5 h-5 text-[#007AFF]" />
                                          <span>{isSw ? 'Mgawanyo wa Nafasi ya Mafaili (Server Folders)' : 'Server Folder Storage Breakdown'}</span>
                                      </h3>
                                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                                          {isSw
                                              ? 'Inaonyesha ukubwa halisi wa picha, backups, na data zilizohifadhiwa kwenye VPS.'
                                              : 'Shows actual disk usage for uploaded images, automated backups, tenant caches, and logs.'}
                                      </p>
                                  </div>
                                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-[#007AFF] text-xs font-extrabold">
                                      <ShieldCheck className="w-4 h-4" />
                                      <span>
                                          {isSw
                                              ? `Kikomo cha Picha: Max ${systemHealth.storage.imageUploadPolicy.maxUploadMb} MB (HD ${systemHealth.storage.imageUploadPolicy.recommendedMaxDimensionPx}px)`
                                              : `Image Limit: Max ${systemHealth.storage.imageUploadPolicy.maxUploadMb} MB (HD ${systemHealth.storage.imageUploadPolicy.recommendedMaxDimensionPx}px)`}
                                      </span>
                                  </span>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700">
                                      <p className="text-xs font-bold text-gray-500 uppercase">{isSw ? 'Picha (Uploads)' : 'Uploaded Images'}</p>
                                      <p className="text-lg font-black text-gray-900 dark:text-white mt-1">{formatSize(folders?.uploads?.totalBytes)}</p>
                                      <p className="text-xs text-gray-500 mt-0.5">{folders?.uploads?.fileCount ?? 0} {isSw ? 'mafaili' : 'files'}</p>
                                  </div>
                                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700">
                                      <p className="text-xs font-bold text-gray-500 uppercase">{isSw ? 'Backups za Mfumo' : 'Automated Backups'}</p>
                                      <p className="text-lg font-black text-gray-900 dark:text-white mt-1">{formatSize(folders?.backups?.totalBytes)}</p>
                                      <p className="text-xs text-gray-500 mt-0.5">{folders?.backups?.fileCount ?? 0} {isSw ? 'mafaili' : 'files'}</p>
                                  </div>
                                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700">
                                      <p className="text-xs font-bold text-gray-500 uppercase">{isSw ? 'Data za Tenants' : 'Tenant Partitions'}</p>
                                      <p className="text-lg font-black text-gray-900 dark:text-white mt-1">{formatSize(folders?.tenants?.totalBytes)}</p>
                                      <p className="text-xs text-gray-500 mt-0.5">{folders?.tenants?.fileCount ?? 0} {isSw ? 'mafaili' : 'files'}</p>
                                  </div>
                                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700">
                                      <p className="text-xs font-bold text-gray-500 uppercase">{isSw ? 'Logs za Seva' : 'Server Logs'}</p>
                                      <p className="text-lg font-black text-gray-900 dark:text-white mt-1">{formatSize(folders?.logs?.totalBytes)}</p>
                                      <p className="text-xs text-gray-500 mt-0.5">{folders?.logs?.fileCount ?? 0} {isSw ? 'mafaili' : 'files'}</p>
                                  </div>
                              </div>
                          </div>

                          {/* MySQL Tables & Recent Error Log Diagnostics */}
                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                              {/* Top Tables */}
                              <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-xs space-y-4">
                                  <div className="flex items-center justify-between">
                                      <h3 className="text-base font-black text-gray-900 dark:text-white flex items-center gap-2">
                                          <Database className="w-5 h-5 text-emerald-500" />
                                          <span>{isSw ? 'Ukubwa wa Jedwali za MySQL' : 'MySQL Table Sizes'}</span>
                                      </h3>
                                      <span className="text-xs font-bold text-gray-500">
                                          {isSw ? 'MySQL Uptime' : 'DB Uptime'}: {formatDuration(db?.uptimeSeconds)}
                                      </span>
                                  </div>
                                  <div className="overflow-x-auto">
                                      <table className="w-full text-left text-xs">
                                          <thead>
                                              <tr className="border-b border-gray-100 dark:border-slate-800 text-gray-400 uppercase">
                                                  <th className="py-2 pr-3">{isSw ? 'Jedwali' : 'Table'}</th>
                                                  <th className="py-2 px-3 text-right">{isSw ? 'Rekodi (Est.)' : 'Rows'}</th>
                                                  <th className="py-2 pl-3 text-right">{isSw ? 'Ukubwa' : 'Size'}</th>
                                              </tr>
                                          </thead>
                                          <tbody className="divide-y divide-gray-100 dark:divide-slate-800/80">
                                              {(db?.tables || []).map(tbl => (
                                                  <tr key={tbl.name} className="text-gray-700 dark:text-gray-300">
                                                      <td className="py-2 pr-3 font-mono font-semibold">{tbl.name}</td>
                                                      <td className="py-2 px-3 text-right font-semibold">{tbl.rows.toLocaleString()}</td>
                                                      <td className="py-2 pl-3 text-right font-bold">{formatSize(tbl.totalBytes)}</td>
                                                  </tr>
                                              ))}
                                              {(!db?.tables || db.tables.length === 0) && (
                                                  <tr>
                                                      <td colSpan={3} className="py-6 text-center text-gray-400">
                                                          {isSw ? 'Hakuna jedwali zilizopatikana.' : 'No tables found.'}
                                                      </td>
                                                  </tr>
                                              )}
                                          </tbody>
                                      </table>
                                  </div>
                                  <div className="pt-2 border-t border-gray-100 dark:border-slate-800 flex flex-wrap gap-4 text-xs text-gray-500">
                                      <span>Slow Queries: <strong className="text-gray-800 dark:text-gray-200">{db?.slowQueries ?? 0}</strong></span>
                                      <span>Aborted Connects: <strong className="text-gray-800 dark:text-gray-200">{db?.abortedConnects ?? 0}</strong></span>
                                      <span>Last Sync: <strong className="text-gray-800 dark:text-gray-200">{db?.lastSync ? new Date(db.lastSync).toLocaleTimeString() : '—'}</strong></span>
                                  </div>
                              </div>

                              {/* Recent DB Error Logs */}
                              <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-xs space-y-4">
                                  <div className="flex items-center justify-between">
                                      <h3 className="text-base font-black text-gray-900 dark:text-white flex items-center gap-2">
                                          <AlertTriangle className={`w-5 h-5 ${(db?.recentLogErrors?.length || 0) > 0 ? 'text-amber-500' : 'text-emerald-500'}`} />
                                          <span>{isSw ? 'Makosa ya Database Kwenye Log' : 'Recent Database Log Diagnostics'}</span>
                                      </h3>
                                      <span className="text-xs font-bold text-gray-500">logs/err.log</span>
                                  </div>

                                  {db?.error && (
                                      <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-xs text-rose-700 dark:text-rose-300 font-semibold">
                                          {db.error}
                                      </div>
                                  )}

                                  {(db?.recentLogErrors && db.recentLogErrors.length > 0) ? (
                                      <div className="bg-slate-950 text-amber-300 rounded-2xl p-4 font-mono text-[11px] space-y-2 max-h-72 overflow-y-auto">
                                          {db.recentLogErrors.map((line, i) => (
                                              <div key={i} className="border-b border-slate-800 pb-1.5 last:border-none last:pb-0 break-all">
                                                  {line}
                                              </div>
                                          ))}
                                      </div>
                                  ) : (
                                      <div className="p-6 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/40 text-center space-y-2">
                                          <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
                                          <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                                              {isSw ? 'Hakuna Hitilafu za Hivi Karibuni' : 'No Recent Database Errors'}
                                          </p>
                                          <p className="text-xs text-emerald-700 dark:text-emerald-400">
                                              {isSw
                                                  ? 'Log ya makosa ya seva haina hitilafu za MySQL zilizorekodiwa hivi karibuni.'
                                                  : 'No recent MySQL errors detected in the server error log.'}
                                          </p>
                                      </div>
                                  )}
                              </div>
                          </div>
                      </>
                  )}
              </div>
          );
      })()}

      {activeTab === 'ADMINS' && (
          <div className="bg-white p-8 rounded-3xl shadow-sm border border-gray-100">
              <div className="flex justify-between items-center mb-6">
                  <div>
                      <h2 className="text-xl font-bold text-gray-900 flex items-center">
                          <Users className="w-5 h-5 mr-2 text-primary" />
                          Client Super Admins
                      </h2>
                      <p className="text-sm text-gray-500 mt-1">Manage system administrators for clients.</p>
                  </div>
                  <button
                      onClick={() => handleOpenModal()}
                      className="px-4 py-2 bg-[#007AFF] text-white font-bold rounded-xl text-sm flex items-center hover:bg-blue-600 transition-colors"
                  >
                      <Plus className="w-4 h-4 mr-2" />
                      Add Super Admin
                  </button>
              </div>

              <div className="space-y-4">
                  {superAdmins.map(admin => (
                      <div key={admin.id} className="p-4 border border-gray-100 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-4">
                          <div>
                              <div className="flex items-center gap-2">
                                  <h3 className="font-bold text-gray-900">{admin.name}</h3>
                                  <span className="px-2 py-0.5 bg-blue-100 text-[#007AFF] text-[10px] font-bold rounded-full uppercase">
                                      SUPER ADMIN
                                  </span>
                              </div>
                              <p className="text-sm text-gray-500">@{admin.username}</p>
                              
                              <div className="flex flex-wrap gap-1 mt-2">
                                  {admin.allowedBusinessTypes?.map(type => (
                                      <span key={type} className="px-2 py-1 bg-gray-50 border border-gray-200 text-gray-600 text-[10px] rounded-lg font-medium">
                                          {allBusinessTypes.find(t => t.id === type)?.label}
                                      </span>
                                  ))}
                              </div>
                          </div>
                          
                          <div className="flex items-center gap-2">
                              <button
                                  onClick={() => {
                                      resetPassword(admin.id);
                                      showAlert('Password Reset', `Password for ${admin.username} has been reset to default`);
                                  }}
                                  className="p-2 text-gray-400 hover:text-orange-500 hover:bg-orange-50 rounded-xl transition-colors"
                                  title="Reset Password"
                              >
                                  <KeyRound className="w-5 h-5" />
                              </button>
                              <button
                                  onClick={() => handleOpenModal(admin)}
                                  className="px-4 py-2 bg-gray-50 hover:bg-gray-100 text-gray-700 text-sm font-bold rounded-xl transition-colors"
                              >
                                  Edit Access
                              </button>
                          </div>
                      </div>
                  ))}
              </div>
          </div>
      )}

      {/* Admin Modal */}
      {isModalOpen && (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
              <div className="bg-white rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl">
                  <div className="p-6 border-b border-gray-100 flex justify-between items-center">
                      <h3 className="text-xl font-bold text-gray-900">
                          {editingAdmin ? 'Edit Super Admin' : 'New Super Admin'}
                      </h3>
                  </div>
                  <form onSubmit={handleSaveAdmin} className="p-6 space-y-6">
                      <div className="space-y-4">
                          <div>
                              <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Full Name</label>
                              <input 
                                  type="text" 
                                  value={formData.name}
                                  onChange={(e) => setFormData({...formData, name: e.target.value})}
                                  className="w-full px-4 py-3 bg-gray-50 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none font-medium"
                                  placeholder="John Doe"
                                  required
                              />
                          </div>
                          <div>
                              <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Username</label>
                              <input 
                                  type="text" 
                                  value={formData.username}
                                  onChange={(e) => setFormData({...formData, username: e.target.value})}
                                  className="w-full px-4 py-3 bg-gray-50 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none font-medium"
                                  placeholder="admin_john"
                                  required
                                  disabled={!!editingAdmin}
                              />
                          </div>
                          
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div>
                                  <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Password {editingAdmin && <span className="text-gray-400 font-normal ml-2">(Leave blank to keep)</span>}</label>
                                  <input 
                                      type="password" 
                                      value={formData.password}
                                      onChange={(e) => setFormData({...formData, password: e.target.value})}
                                      className="w-full px-4 py-3 bg-gray-50 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none font-medium"
                                      placeholder={editingAdmin ? "••••••••" : "Enter password"}
                                      required={!editingAdmin}
                                  />
                              </div>
                              <div>
                                  <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Confirm Password</label>
                                  <input 
                                      type="password" 
                                      value={formData.confirmPassword}
                                      onChange={(e) => setFormData({...formData, confirmPassword: e.target.value})}
                                      className="w-full px-4 py-3 bg-gray-50 border-none rounded-xl focus:ring-2 focus:ring-primary outline-none font-medium"
                                      placeholder={editingAdmin ? "••••••••" : "Confirm password"}
                                      required={(!editingAdmin) || (!!formData.password)}
                                  />
                              </div>
                          </div>
                          
                          <div>
                              <label className="block text-xs font-bold text-gray-500 uppercase mb-2">Allowed Business Types</label>
                              <div className="grid grid-cols-2 gap-2">
                                  {allBusinessTypes.map(type => {
                                      const isSelected = formData.allowedBusinessTypes.includes(type.id);
                                      return (
                                          <div
                                              key={type.id}
                                              onClick={() => toggleBusinessType(type.id)}
                                              className={`p-3 rounded-xl border-2 cursor-pointer transition-all flex items-center justify-between ${isSelected ? 'border-[#007AFF] bg-blue-50 text-[#007AFF]' : 'border-gray-100 bg-white hover:border-gray-300 text-gray-600'}`}
                                          >
                                              <span className="text-sm font-semibold">{type.label}</span>
                                              {isSelected && <Check className="w-4 h-4" strokeWidth={3} />}
                                          </div>
                                      );
                                  })}
                              </div>
                          </div>
                      </div>
                      
                      <div className="flex justify-end pt-4 border-t border-gray-100">
                          <button 
                              type="button" 
                              onClick={() => setIsModalOpen(false)}
                              className="px-6 py-3 text-gray-500 font-bold hover:bg-gray-50 rounded-xl mr-2"
                          >
                              Cancel
                          </button>
                          <button 
                              type="submit"
                              className="px-6 py-3 bg-[#007AFF] text-white font-bold rounded-xl hover:bg-blue-600 transition-colors"
                          >
                              {editingAdmin ? 'Save Changes' : 'Create Admin'}
                          </button>
                      </div>
                  </form>
              </div>
          </div>
      )}
    </div>
  );
};

export default VendorPortal;
