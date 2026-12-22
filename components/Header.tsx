import React, { useState, useRef, useEffect } from 'react';
import { useStore } from '../context/StoreContext';
import { authFetch } from '../services/authSession';
import { getEffectiveBusinessType, getBusinessModuleLabel } from '../utils/businessModules';
import { processImageFileUpload } from '../utils/lazyWithRetry';
import { PWAInstallButton } from './PWAInstallButton';
import { PasswordRequirements } from './PasswordRequirements';
import { validateStrongPassword } from '../utils/passwordPolicy';
import { SaleNotificationBell } from './SaleNotificationBell';
import { Camera, Trash2, User as UserIcon, Upload, ChevronDown, LogOut, KeyRound, Database, Monitor, Maximize2, Minimize2, ZoomIn, ZoomOut, Laptop, Check, Sparkles, Crown, Smartphone, Globe, Building2, MapPin, Plus, Wifi, WifiOff, RefreshCw, UploadCloud } from 'lucide-react';

interface HeaderProps {
  activePage: string;
  onGoToLanding?: () => void;
}

export const Header: React.FC<HeaderProps> = ({ activePage, onGoToLanding }) => {
  const { 
    user, updateUser, showAlert, settings, updateSettings, logout, t, daysRemaining, 
    openSubscriptionModal, isSubscriptionModalOpen, closeSubscriptionModal,
    branches, accessibleBranches, isBranchRestricted, activeBranch, activeBranchId, setActiveBranch, openBranchModal,
    isOnline, pendingSyncCount, isSyncingOffline, lastSyncedAt, syncError, needsReauthToSync, syncOfflineChangesNow
  } = useStore();
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isScreenMenuOpen, setIsScreenMenuOpen] = useState(false);
  const [isBranchDropdownOpen, setIsBranchDropdownOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isUnlockSyncOpen, setIsUnlockSyncOpen] = useState(false);
  const [unlockSyncPassword, setUnlockSyncPassword] = useState('');
  const [unlockSyncError, setUnlockSyncError] = useState('');

  const dropdownRef = useRef<HTMLDivElement>(null);
  const screenMenuRef = useRef<HTMLDivElement>(null);
  const branchDropdownRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isMySQLConnected, setIsMySQLConnected] = useState<boolean | null>(null);
  const [activeZoom, setActiveZoom] = useState<number>(1);
  const [screenDims, setScreenDims] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  // Track live zoom and screen dimensions
  useEffect(() => {
    const handleZoomUpdate = (e: any) => {
      if (e?.detail?.zoom) {
        setActiveZoom(e.detail.zoom);
      }
      if (e?.detail?.width && e?.detail?.height) {
        setScreenDims({ width: e.detail.width, height: e.detail.height });
      }
    };
    window.addEventListener('app-zoom-changed', handleZoomUpdate);
    if (typeof window !== 'undefined') {
      const z = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-zoom')) || 1;
      setActiveZoom(z);
      setScreenDims({ width: window.innerWidth, height: window.innerHeight });
    }
    return () => window.removeEventListener('app-zoom-changed', handleZoomUpdate);
  }, []);

  // Monitor fullscreen changes
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const toggleFullscreen = () => {
    try {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
      } else {
        if (document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
      }
    } catch (e) {
      console.warn('Fullscreen request denied or not allowed:', e);
    }
  };

  const handleSelectPreset = (preset: 'auto' | '12inch' | '14inch' | '15inch' | '22inch' | '25inch') => {
    updateSettings({
      ...settings,
      screenPreset: preset,
      screenScale: 'auto'
    });
    setIsScreenMenuOpen(false);
  };

  const handleAdjustZoom = (delta: number) => {
    const currentPercent = settings.screenScale && settings.screenScale !== 'auto'
      ? parseFloat(settings.screenScale)
      : Math.round(activeZoom * 100);
    const newPercent = Math.min(130, Math.max(70, Math.round(currentPercent + delta)));
    updateSettings({
      ...settings,
      screenScale: `${newPercent}%`
    });
  };

  const handleResetZoom = () => {
    updateSettings({
      ...settings,
      screenPreset: 'auto',
      screenScale: 'auto'
    });
    setIsScreenMenuOpen(false);
  };

  // Check MySQL Database Status (Vendor only)
  useEffect(() => {
    if (!(user?.role === 'VENDOR' || user?.username === 'vendor')) {
      setIsMySQLConnected(null);
      return;
    }
    let isMounted = true;
    const tenantId = user?.tenantId || settings?.tenantId || 'default';
    const bType = settings?.businessType || 'RETAIL';
    const checkDb = async () => {
      try {
        const res = await authFetch(
          `/api/database/status?tenantId=${encodeURIComponent(tenantId)}&bType=${encodeURIComponent(bType)}`
        );
        if (res.ok) {
          const data = await res.json();
          if (isMounted) setIsMySQLConnected(!!data.connected);
        }
      } catch (e) {
        if (isMounted) setIsMySQLConnected(false);
      }
    };
    checkDb();
    const interval = setInterval(checkDb, 30000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [user?.role, user?.username, user?.tenantId, settings?.tenantId, settings?.businessType]);

  // Password Change State
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);

  const handleManualSyncClick = async () => {
    const sw = settings.language === 'sw';
    const result = await syncOfflineChangesNow();
    if (result.needsReauth) {
      setUnlockSyncError(result.message || '');
      setUnlockSyncPassword('');
      setIsUnlockSyncOpen(true);
    } else if (result.success) {
      showAlert(
        sw ? 'Usawazishaji Umekamilika' : 'Sync Complete',
        sw ? 'Data zote zilizokuwa offline zimesawazishwa na server pamoja na database.' : 'All offline data has been synchronized with the server database.'
      );
    } else if (!isOnline || result.message) {
      showAlert(
        sw ? 'Hali ya Usawazishaji' : 'Sync Status',
        result.message || (sw ? 'Bado hauna intaneti. Data zimehifadhiwa salama kwenye kifaa.' : 'Still offline. Changes remain safely saved on this device.')
      );
    }
  };

  const handleUnlockSyncSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const sw = settings.language === 'sw';
    setUnlockSyncError('');
    if (!unlockSyncPassword) {
      setUnlockSyncError(sw ? 'Tafadhali weka neno la siri.' : 'Please enter your password.');
      return;
    }
    const result = await syncOfflineChangesNow(unlockSyncPassword);
    if (result.success) {
      setIsUnlockSyncOpen(false);
      setUnlockSyncPassword('');
      showAlert(
        sw ? 'Usawazishaji Umekamilika' : 'Sync Complete',
        sw ? 'Data zako zote za offline zimetumwa na kuunganishwa kwenye database.' : 'Your offline records have been uploaded and merged into the database.'
      );
    } else {
      setUnlockSyncError(result.message || (sw ? 'Imeshindwa kusawazisha.' : 'Sync failed.'));
    }
  };

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
      if (screenMenuRef.current && !screenMenuRef.current.contains(event.target as Node)) {
        setIsScreenMenuOpen(false);
      }
      if (branchDropdownRef.current && !branchDropdownRef.current.contains(event.target as Node)) {
        setIsBranchDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  if (!user) return null;

  // Determine time-of-day greeting (English & Swahili)
  const getGreeting = () => {
    const hour = new Date().getHours();
    const isSwahili = settings.language === 'sw';

    if (hour >= 5 && hour < 12) {
      return {
        text: isSwahili ? 'Habari za asubuhi, Karibu' : 'Good morning, welcome',
        emoji: '☀️'
      };
    } else if (hour >= 12 && hour < 17) {
      return {
        text: isSwahili ? 'Habari za mchana, Karibu' : 'Good afternoon, welcome',
        emoji: '🌤️'
      };
    } else {
      return {
        text: isSwahili ? 'Habari za jioni, Karibu' : 'Good evening, welcome',
        emoji: '🌙'
      };
    }
  };

  const greeting = getGreeting();

  // Handle uploading/saving profile image (Max 5MB, HD auto-compressed)
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const processed = await processImageFileUpload(file, {
        maxDimension: 800,
        quality: 0.85,
        language: settings.language,
      });
      updateUser({
        ...user,
        profileImage: processed.dataUrl
      });
    } catch (err: any) {
      showAlert(
        settings.language === 'sw' ? 'Kikomo cha Picha' : 'Image Upload Limit',
        err?.message || (settings.language === 'sw' ? 'Faili ni kubwa sana. Kiwango cha juu ni 5MB.' : 'File is too large. Maximum size is 5MB.')
      );
    }
  };

  // Remove profile photo
  const handleRemovePhoto = () => {
    updateUser({
      ...user,
      profileImage: undefined
    });
  };

  const triggerFileInput = () => {
    fileInputRef.current?.click();
  };

  const handlePasswordUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    
    const isSwahili = settings.language === 'sw';
    const currentPlainPassword = user.password || 'password';
    
    if (currentPassword !== currentPlainPassword) {
      setError(isSwahili ? 'Neno la siri la sasa si sahihi!' : 'Current password is incorrect!');
      return;
    }
    
    const pwdCheck = validateStrongPassword(newPassword, isSwahili ? 'sw' : 'en');
    if (!pwdCheck.valid) {
      setError(pwdCheck.error || (isSwahili ? 'Neno la siri jipya halijakidhi sheria za usalama!' : 'New password does not meet security requirements!'));
      return;
    }
    
    if (newPassword !== confirmPassword) {
      setError(isSwahili ? 'Neno la siri jipya halilingani!' : 'New passwords do not match!');
      return;
    }
    
    const updatedUser = {
      ...user,
      password: newPassword,
      requiresPasswordChange: false
    };
    
    updateUser(updatedUser);
    setIsChangePasswordOpen(false);
    
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setError('');
    
    showAlert(
      isSwahili ? 'Mafanikio' : 'Success',
      isSwahili ? 'Neno lako la siri limebadilishwa kikamilifu!' : 'Your password has been changed successfully!'
    );
  };

  const effectiveBusinessType = getEffectiveBusinessType(user, settings);
  const isVendorAccount = user?.role === 'VENDOR' || user?.username === 'vendor';
  const displayBrandName = isVendorAccount ? 'NEXUS POS' : (user?.businessName || settings.storeName || 'Nexus POS');

  const getPageTitle = (page: string) => {
    const fallback = t(page) || page.replace(/-/g, ' ');
    return getBusinessModuleLabel(page, effectiveBusinessType, settings.language || 'sw', fallback);
  };

  return (
    <div className="flex items-center justify-between px-3 sm:px-6 py-2.5 sm:py-3.5 bg-white/70 dark:bg-slate-900/40 backdrop-blur-md border-b border-gray-200/50 dark:border-slate-800/50 w-full relative z-40 transition-colors duration-300">
      {/* Page Title & Breadcrumbs */}
      <div className="hidden sm:flex flex-col">
        <div className="flex items-center space-x-2 text-xs font-semibold text-gray-400 dark:text-gray-500 tracking-wider uppercase">
          <span>{displayBrandName}</span>
          <span>/</span>
          <span className="text-primary">{getPageTitle(activePage)}</span>
        </div>
        <h1 className="text-xl font-bold text-gray-900 dark:text-white capitalize tracking-tight mt-1">
          {getPageTitle(activePage)}
        </h1>
      </div>

      <div className="flex sm:hidden flex-col">
        <span className="text-xs font-semibold text-gray-400 dark:text-gray-500 tracking-wider uppercase">
          {displayBrandName}
        </span>
      </div>

      {/* Greeting & Profile Section */}
      <div className="flex items-center space-x-2 sm:space-x-3.5 ml-auto">
        {/* Active Branch Switcher Pill & Dropdown (Hidden for Platform Vendor) */}
        {!isVendorAccount && (
        <div className="relative" ref={branchDropdownRef}>
          {(() => {
            const isSw = settings.language === 'sw';
            const displayBranchName = !activeBranch?.name
              ? (isSw ? 'Tawi Kuu' : 'Main Branch')
              : (!isSw && activeBranch.name === 'Tawi Kuu (Headquarters)' ? 'Main Branch (Headquarters)' : activeBranch.name);
            return isBranchRestricted && accessibleBranches.length <= 1 ? (
            <div
              className="flex items-center space-x-1.5 px-3 py-1.5 rounded-full text-xs font-bold border border-teal-200 dark:border-teal-900 bg-teal-50/90 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 shadow-xs"
              title={isSw ? 'Tawi ulilopangiwa kufanyia kazi' : 'Your assigned working branch'}
            >
              <MapPin className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
              <span className="max-w-[110px] sm:max-w-[140px] truncate">{displayBranchName}</span>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setIsBranchDropdownOpen(!isBranchDropdownOpen)}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded-full text-xs font-bold border border-teal-200 dark:border-teal-900 bg-teal-50/90 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/60 transition-all shadow-xs"
                title={isSw ? 'Badilisha au simamia matawi ya biashara' : 'Switch or manage business branches'}
              >
                <MapPin className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                <span className="max-w-[110px] sm:max-w-[140px] truncate">{displayBranchName}</span>
                <ChevronDown className="w-3 h-3 text-teal-600 dark:text-teal-400 shrink-0" />
              </button>

              {isBranchDropdownOpen && (
                <div className="absolute left-0 sm:right-0 sm:left-auto mt-2 w-64 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-gray-100 dark:border-slate-800 p-2 z-50 animate-in fade-in zoom-in-95 font-sans">
                  <div className="px-3 py-2 border-b border-gray-100 dark:border-slate-800">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block">{isSw ? 'Matawi ya Biashara' : 'Business Branches'}</span>
                    <span className="text-xs font-semibold text-gray-700 dark:text-gray-300">{isSw ? 'Chagua tawi linalotumika sasa:' : 'Select active branch:'}</span>
                  </div>
                  <div className="max-h-56 overflow-y-auto py-1 space-y-1">
                    {accessibleBranches.map((b) => {
                      const isCurrent = b.id === activeBranchId;
                      const itemBranchName = !isSw && b.name === 'Tawi Kuu (Headquarters)' ? 'Main Branch (Headquarters)' : b.name;
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => { setActiveBranch(b.id); setIsBranchDropdownOpen(false); }}
                          className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between transition-all ${
                            isCurrent 
                              ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 font-bold border border-teal-200/50 dark:border-teal-800/50' 
                              : 'hover:bg-gray-50 dark:hover:bg-slate-800 text-gray-700 dark:text-gray-300'
                          }`}
                        >
                          <div className="min-w-0 pr-2">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate">{itemBranchName}</span>
                              {b.isMain && <span className="text-[9px] bg-amber-500/20 text-amber-600 dark:text-amber-400 px-1.5 py-0.2 rounded font-bold">HQ</span>}
                            </div>
                            <span className="text-[10px] text-gray-400 block truncate">{b.address || b.code}</span>
                          </div>
                          {isCurrent && <Check className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                  {!isBranchRestricted && (user?.role === 'ADMIN' || user?.permissions?.includes('manage_settings')) && (
                    <div className="pt-2 border-t border-gray-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => { setIsBranchDropdownOpen(false); openBranchModal(); }}
                        className="w-full py-2 px-3 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-xs"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{isSw ? '+ Tengeneza Tawi Jipya' : 'Create New Branch'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          );
          })()}
        </div>
        )}

        {/* Quick Link to Landing Website (Vendor only) */}
        {onGoToLanding && isVendorAccount && (
          <button
            type="button"
            onClick={onGoToLanding}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-full text-xs font-bold border border-blue-200 dark:border-blue-900 bg-blue-50/90 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-all shadow-xs"
            title={settings.language === 'sw' ? 'Tazama Tovuti Kuu ya NEXUS POS' : 'View NEXUS POS Website Home'}
          >
            <Globe className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="hidden md:inline">{settings.language === 'sw' ? 'Tovuti ya NEXUS' : 'NEXUS Home'}</span>
          </button>
        )}

        {/* Subscription Plan & Renewal Quick Button (Hidden for Platform Vendor) */}
        {!isVendorAccount && (
        <button
          type="button"
          onClick={openSubscriptionModal}
          className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition-all shadow-xs ${
            daysRemaining <= 5
              ? 'bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800 hover:bg-rose-100 animate-pulse'
              : 'bg-gradient-to-r from-amber-500/10 to-orange-500/10 text-amber-700 dark:text-amber-300 border-amber-300/60 dark:border-amber-800/60 hover:bg-amber-500/20'
          }`}
          title={settings.language === 'sw' ? 'Bofya kulipia au kuongeza muda wa kifurushi kwa Simu (M-Pesa / Tigo)' : 'Renew subscription with mobile money'}
        >
          <Crown className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          <span className="hidden sm:inline">
            {settings.language === 'sw'
              ? (settings.subscription?.status === 'ACTIVE' ? `Kifurushi: Siku ${daysRemaining}` : `Majaribio: Siku ${daysRemaining}`)
              : (settings.subscription?.status === 'ACTIVE' ? `Plan: ${daysRemaining}d` : `Trial: ${daysRemaining}d`)}
          </span>
          <span className="sm:hidden font-bold">{daysRemaining}d</span>
          <span className="text-[10px] bg-amber-500 text-white font-extrabold px-1.5 py-0.2 rounded-full">
            {settings.language === 'sw' ? 'Lipia' : 'Pay'}
          </span>
        </button>
        )}

        {/* Online / Offline & Pending Sync Indicator */}
        {(() => {
          const sw = settings.language === 'sw';
          if (isSyncingOffline) {
            return (
              <div className="flex items-center space-x-1.5 px-3 py-1.5 rounded-full text-xs font-bold border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 shadow-xs">
                <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span>{sw ? 'Inasawazisha...' : 'Syncing...'}</span>
              </div>
            );
          }
          if (pendingSyncCount > 0 || (needsReauthToSync && isOnline)) {
            return (
              <button
                type="button"
                onClick={handleManualSyncClick}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition-all shadow-xs ${
                  isOnline
                    ? 'bg-blue-600 hover:bg-blue-700 text-white border-blue-700'
                    : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                }`}
                title={syncError || (lastSyncedAt ? `${sw ? 'Usawazishaji wa mwisho:' : 'Last synced:'} ${new Date(lastSyncedAt).toLocaleTimeString()}` : '')}
              >
                {isOnline ? <UploadCloud className="w-3.5 h-3.5 shrink-0" /> : <WifiOff className="w-3.5 h-3.5 shrink-0" />}
                <span>
                  {isOnline
                    ? (pendingSyncCount > 0
                        ? (sw ? `Sawazisha (${pendingSyncCount})` : `Sync (${pendingSyncCount})`)
                        : (sw ? 'Unganisha Sync' : 'Reconnect Sync'))
                    : (sw ? `Offline • ${pendingSyncCount}` : `Offline • ${pendingSyncCount}`)}
                </span>
              </button>
            );
          }
          if (!isOnline) {
            return (
              <button
                type="button"
                onClick={handleManualSyncClick}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded-full text-xs font-bold border bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800 shadow-xs"
                title={sw ? 'Hali ya Offline: Data zinahifadhiwa kwenye kifaa na zitasawazishwa intaneti ikirudi' : 'Offline Mode: Changes save locally and sync automatically when online'}
              >
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
                <span>Offline</span>
              </button>
            );
          }
          return (
            <div
              className="hidden xl:flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border bg-emerald-50/90 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800/60"
              title={lastSyncedAt ? `${sw ? 'Imesawazishwa:' : 'Synced:'} ${new Date(lastSyncedAt).toLocaleTimeString()}` : 'Online'}
            >
              <Wifi className="w-3 h-3 shrink-0" />
              <span>Online</span>
            </div>
          );
        })()}

        {/* Real-time Sale Notification Bell (Business Accounts) */}
        {!isVendorAccount && <SaleNotificationBell variant="header" />}

        {/* MySQL Database Status Badge (Vendor only) */}
        {isVendorAccount && isMySQLConnected !== null && (
          <div className={`hidden 2xl:flex items-center space-x-1.5 px-3 py-1 rounded-full text-[11px] font-bold border transition-colors shadow-xs ${
            isMySQLConnected 
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60'
              : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60'
          }`}>
            <Database className="w-3 h-3" />
            <span>{isMySQLConnected ? 'MySQL XAMPP' : 'Local Standby'}</span>
            <span className={`w-1.5 h-1.5 rounded-full ${isMySQLConnected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
          </div>
        )}

        {/* Download / Install PWA App Button (auto-hides when installed) */}
        <PWAInstallButton language={settings.language} variant="header" />

        {/* Screen Fit & Zoom Controller (Vendor only) */}
        {isVendorAccount && (
        <div className="relative" ref={screenMenuRef}>
          <div className="flex items-center bg-gray-100/90 dark:bg-slate-800/90 rounded-xl p-1 border border-gray-200/80 dark:border-slate-700/80 shadow-xs">
            <button
              onClick={() => handleAdjustZoom(-5)}
              className="p-1 hover:bg-white dark:hover:bg-slate-700 rounded-lg text-gray-600 dark:text-gray-300 transition-colors"
              title={settings.language === 'sw' ? 'Punguza ukubwa (Zoom Out)' : 'Zoom Out (-5%)'}
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => setIsScreenMenuOpen(!isScreenMenuOpen)}
              className="flex items-center space-x-1.5 px-2 py-0.5 rounded-lg text-xs font-semibold text-gray-800 dark:text-gray-100 hover:bg-white dark:hover:bg-slate-700 transition-colors"
              title={settings.language === 'sw' ? 'Chagua Ukubwa wa Skrini (Auto-Fit 15.6", 14", 12", 22", 25"+)' : 'Choose Screen Size Preset'}
            >
              <Monitor className="w-3.5 h-3.5 text-primary" />
              <span className="hidden md:inline text-[11px]">
                {settings.screenPreset === '12inch' ? '12"' :
                 settings.screenPreset === '14inch' ? '14"' :
                 settings.screenPreset === '15inch' ? '15.6"' :
                 settings.screenPreset === '22inch' ? '22"' :
                 settings.screenPreset === '25inch' ? '25"+' :
                 settings.screenScale && settings.screenScale !== 'auto' ? settings.screenScale :
                 `Auto (${Math.round(activeZoom * 100)}%)`}
              </span>
              <ChevronDown className="w-3 h-3 text-gray-400" />
            </button>

            <button
              onClick={() => handleAdjustZoom(5)}
              className="p-1 hover:bg-white dark:hover:bg-slate-700 rounded-lg text-gray-600 dark:text-gray-300 transition-colors"
              title={settings.language === 'sw' ? 'Ongeza ukubwa (Zoom In)' : 'Zoom In (+5%)'}
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={toggleFullscreen}
              className="p-1 ml-0.5 hover:bg-white dark:hover:bg-slate-700 rounded-lg text-gray-600 dark:text-gray-300 transition-colors"
              title={isFullscreen ? (settings.language === 'sw' ? 'Toka Skrini Kamili' : 'Exit Fullscreen') : (settings.language === 'sw' ? 'Skrini Kamili' : 'Fullscreen')}
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5 text-primary" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </div>

          {/* Screen Fit Popover Menu */}
          {isScreenMenuOpen && (
            <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-gray-100 dark:border-slate-800 p-3 z-50 animate-in fade-in slide-in-from-top-2 duration-150">
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-gray-100 dark:border-slate-800">
                <span className="text-xs font-bold text-gray-900 dark:text-white uppercase tracking-wider flex items-center space-x-1.5">
                  <Monitor className="w-4 h-4 text-primary" />
                  <span>{settings.language === 'sw' ? 'Ukubwa wa Skrini & Auto-Fit' : 'Screen & Display Fit'}</span>
                </span>
                <button 
                  onClick={handleResetZoom} 
                  className="text-[10px] text-primary hover:underline font-semibold"
                >
                  {settings.language === 'sw' ? 'Weka Upya (Auto)' : 'Reset Auto'}
                </button>
              </div>

              {/* Detected screen info badge */}
              {screenDims.width > 0 && (
                <div className="mb-2 p-2 bg-blue-50/80 dark:bg-blue-950/30 rounded-xl border border-blue-100 dark:border-blue-900/40 text-[11px] text-blue-900 dark:text-blue-200 flex items-center justify-between">
                  <span>{settings.language === 'sw' ? 'Kioo chako sasa:' : 'Current display:'} <strong>{screenDims.width}×{screenDims.height}px</strong></span>
                  <span className="bg-blue-600 text-white font-mono px-1.5 py-0.5 rounded text-[10px] font-bold">{Math.round(activeZoom * 100)}%</span>
                </div>
              )}

              <div className="space-y-1 text-xs">
                {/* Auto Fit (15.6" Reference) */}
                <button
                  onClick={() => handleSelectPreset('auto')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl transition-colors text-left ${
                    (!settings.screenPreset || settings.screenPreset === 'auto') && (!settings.screenScale || settings.screenScale === 'auto')
                      ? 'bg-primary/10 text-primary font-bold'
                      : 'hover:bg-gray-50 dark:hover:bg-slate-800 text-gray-700 dark:text-gray-200'
                  }`}
                >
                  <div className="flex items-center space-x-2">
                    <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
                    <div>
                      <p className="font-semibold">{settings.language === 'sw' ? 'Otomatiki (Auto-Fit 15.6")' : 'Smart Auto-Fit (15.6" Ratio)'}</p>
                      <p className="text-[10px] text-gray-400">
                        {settings.language === 'sw' ? 'Inalinganisha skrini yoyote na muonekano wa 15.6"' : 'Matches layout of 15.6" screen on any PC'}
                      </p>
                    </div>
                  </div>
                  {(!settings.screenPreset || settings.screenPreset === 'auto') && (!settings.screenScale || settings.screenScale === 'auto') && (
                    <Check className="w-4 h-4 text-primary shrink-0" />
                  )}
                </button>

                {/* 15.6" Standard Laptop */}
                <button
                  onClick={() => handleSelectPreset('15inch')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl transition-colors text-left ${
                    settings.screenPreset === '15inch'
                      ? 'bg-primary/10 text-primary font-bold'
                      : 'hover:bg-gray-50 dark:hover:bg-slate-800 text-gray-700 dark:text-gray-200'
                  }`}
                >
                  <div className="flex items-center space-x-2">
                    <Laptop className="w-4 h-4 text-emerald-500 shrink-0" />
                    <div>
                      <p className="font-semibold">{settings.language === 'sw' ? 'Laptop ya 15.6" (Muonekano Asili)' : 'Standard 15.6" Laptop'}</p>
                      <p className="text-[10px] text-gray-400">100% Zoom • Full HD Standard</p>
                    </div>
                  </div>
                  {settings.screenPreset === '15inch' && <Check className="w-4 h-4 text-primary shrink-0" />}
                </button>

                {/* 14" Laptops */}
                <button
                  onClick={() => handleSelectPreset('14inch')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl transition-colors text-left ${
                    settings.screenPreset === '14inch'
                      ? 'bg-primary/10 text-primary font-bold'
                      : 'hover:bg-gray-50 dark:hover:bg-slate-800 text-gray-700 dark:text-gray-200'
                  }`}
                >
                  <div className="flex items-center space-x-2">
                    <Laptop className="w-4 h-4 text-indigo-500 shrink-0" />
                    <div>
                      <p className="font-semibold">{settings.language === 'sw' ? 'Laptop ya 14" (Compact)' : 'Standard 14" Laptop'}</p>
                      <p className="text-[10px] text-gray-400">89% Zoom • 1366x768 / 1080p</p>
                    </div>
                  </div>
                  {settings.screenPreset === '14inch' && <Check className="w-4 h-4 text-primary shrink-0" />}
                </button>

                {/* 12" - 13" Laptops */}
                <button
                  onClick={() => handleSelectPreset('12inch')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl transition-colors text-left ${
                    settings.screenPreset === '12inch'
                      ? 'bg-primary/10 text-primary font-bold'
                      : 'hover:bg-gray-50 dark:hover:bg-slate-800 text-gray-700 dark:text-gray-200'
                  }`}
                >
                  <div className="flex items-center space-x-2">
                    <Laptop className="w-4 h-4 text-blue-500 shrink-0" />
                    <div>
                      <p className="font-semibold">{settings.language === 'sw' ? 'Laptop Ndogo / POS (12" - 13")' : 'Compact / POS Screen (12" - 13")'}</p>
                      <p className="text-[10px] text-gray-400">83% Zoom • 1280x800</p>
                    </div>
                  </div>
                  {settings.screenPreset === '12inch' && <Check className="w-4 h-4 text-primary shrink-0" />}
                </button>

                {/* 22" Desktop Monitor */}
                <button
                  onClick={() => handleSelectPreset('22inch')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl transition-colors text-left ${
                    settings.screenPreset === '22inch'
                      ? 'bg-primary/10 text-primary font-bold'
                      : 'hover:bg-gray-50 dark:hover:bg-slate-800 text-gray-700 dark:text-gray-200'
                  }`}
                >
                  <div className="flex items-center space-x-2">
                    <Monitor className="w-4 h-4 text-purple-500 shrink-0" />
                    <div>
                      <p className="font-semibold">{settings.language === 'sw' ? 'Monita ya Desktop (21" - 24")' : 'Desktop Monitor (21" - 24")'}</p>
                      <p className="text-[10px] text-gray-400">115% Zoom • Wide Desktop</p>
                    </div>
                  </div>
                  {settings.screenPreset === '22inch' && <Check className="w-4 h-4 text-primary shrink-0" />}
                </button>

                {/* 25"+ Large Screen */}
                <button
                  onClick={() => handleSelectPreset('25inch')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl transition-colors text-left ${
                    settings.screenPreset === '25inch'
                      ? 'bg-primary/10 text-primary font-bold'
                      : 'hover:bg-gray-50 dark:hover:bg-slate-800 text-gray-700 dark:text-gray-200'
                  }`}
                >
                  <div className="flex items-center space-x-2">
                    <Monitor className="w-4 h-4 text-pink-500 shrink-0" />
                    <div>
                      <p className="font-semibold">{settings.language === 'sw' ? 'Skrini Kubwa (25"+ / 4K)' : 'Large Monitor (25"+ / 4K)'}</p>
                      <p className="text-[10px] text-gray-400">125% Zoom • Ultra Widescreen</p>
                    </div>
                  </div>
                  {settings.screenPreset === '25inch' && <Check className="w-4 h-4 text-primary shrink-0" />}
                </button>
              </div>

              {/* Manual Zoom Percent */}
              <div className="mt-3 pt-2 border-t border-gray-100 dark:border-slate-800 flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
                <span>{settings.language === 'sw' ? 'Kiwango cha Zoom Kinachotumika' : 'Active Applied Zoom'}:</span>
                <span className="font-mono font-bold text-primary dark:text-primary">
                  {Math.round(activeZoom * 100)}%
                </span>
              </div>
            </div>
          )}
        </div>
        )}

        {/* Dynamic greeting message */}
        <div className="text-right hidden xl:block">
          <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider flex items-center justify-end space-x-1">
            <span>{greeting.emoji}</span>
            <span>{greeting.text}</span>
          </p>
          <p className="text-sm font-bold text-gray-900 dark:text-white mr-1 mt-0.5">
            {user.name}
          </p>
        </div>

        {/* Profile Avatar & Interactive Trigger */}
        <div className="relative" ref={dropdownRef}>
          <button 
            onClick={() => setIsDropdownOpen(!isDropdownOpen)}
            className="flex items-center space-x-2 p-1 rounded-full hover:bg-gray-100 dark:hover:bg-slate-800 transition-all duration-200 focus:outline-none ring-2 ring-primary/20 hover:ring-primary/40 active:scale-95"
          >
            {user.profileImage ? (
              <img 
                src={user.profileImage} 
                alt={user.name} 
                className="w-10 h-10 rounded-full object-cover shadow-sm border border-gray-200 dark:border-slate-700" 
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-[#007AFF] to-blue-400 flex items-center justify-center text-white font-bold text-sm shadow-sm border border-blue-100 dark:border-slate-800">
                {user.name.charAt(0).toUpperCase()}
              </div>
            )}
            <ChevronDown className="w-4 h-4 text-gray-500 dark:text-gray-400 hidden sm:block pointer-events-none" />
          </button>

          {/* Interactive Profile Dropdown Card */}
          {isDropdownOpen && (
            <div className="absolute right-0 mt-3 w-80 bg-white dark:bg-slate-900 rounded-3xl shadow-xl border border-gray-200/60 dark:border-slate-800 p-5 space-y-4 animate-in fade-in slide-in-from-top-3 duration-200 z-50">
              
              {/* User Identity Info */}
              <div className="flex flex-col items-center text-center space-y-2">
                <div className="relative group cursor-pointer" onClick={triggerFileInput}>
                  {user.profileImage ? (
                    <img 
                      src={user.profileImage} 
                      alt={user.name} 
                      className="w-20 h-20 rounded-full object-cover shadow-md border-2 border-primary/20 group-hover:opacity-80 transition-opacity" 
                    />
                  ) : (
                    <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-[#007AFF] to-blue-400 flex items-center justify-center text-white font-bold text-2xl shadow-md border-2 border-white/10 group-hover:opacity-80 transition-opacity">
                      {user.name.charAt(0).toUpperCase()}
                    </div>
                  )}
                  {/* Photo Edit Badge overlay */}
                  <div className="absolute bottom-0 right-0 bg-primary text-white p-1.5 rounded-full shadow-md hover:scale-110 active:scale-95 transition-all">
                    <Camera className="w-4 h-4" />
                  </div>
                </div>

                <div className="pt-1">
                  <h4 className="text-base font-bold text-gray-900 dark:text-white">{user.name}</h4>
                  <p className="text-xs text-gray-400 dark:text-gray-500 font-medium">@{user.username}</p>
                  <span className="inline-block mt-2 px-3 py-1 bg-primary/10 text-primary text-[10px] font-bold uppercase rounded-full tracking-wider">
                    {user.role}
                  </span>
                </div>
              </div>

              {/* Time-based greeting in Dropdown for visual validation */}
              <div className="bg-gray-50 dark:bg-slate-800/50 rounded-2xl p-3 text-center border border-gray-100 dark:border-slate-800/80">
                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider flex items-center justify-center space-x-1.5">
                  <span>{greeting.emoji}</span>
                  <span>{greeting.text}</span>
                </p>
              </div>

              {/* Action buttons (Upload / Delete / Sign Out) */}
              <div className="space-y-2 pt-2 border-t border-gray-100 dark:border-slate-800/80">
                <input 
                  type="file" 
                  ref={fileInputRef}
                  onChange={handleFileChange}
                  accept="image/*"
                  className="hidden" 
                />

                <button 
                  onClick={triggerFileInput} 
                  className="w-full flex items-center justify-center space-x-2 bg-primary hover:bg-opacity-90 active:scale-98 text-white py-2.5 px-4 rounded-xl text-sm font-semibold transition-all shadow-md focus:outline-none"
                >
                  <Upload className="w-4 h-4" />
                  <span>{settings.language === 'sw' ? 'Pakia Picha Mpya' : 'Upload New Photo'}</span>
                </button>

                {user.profileImage && (
                  <button 
                    onClick={handleRemovePhoto} 
                    className="w-full flex items-center justify-center space-x-2 bg-red-50 hover:bg-red-100 dark:bg-red-950/20 dark:hover:bg-red-950/40 text-red-600 border border-red-200/50 dark:border-red-900/30 py-2 px-4 rounded-xl text-xs font-semibold transition-all active:scale-98"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{settings.language === 'sw' ? 'Futa Picha' : 'Remove Photo'}</span>
                  </button>
                )}

                <button 
                  onClick={() => { setIsChangePasswordOpen(true); setIsDropdownOpen(false); }} 
                  className="w-full flex items-center justify-center space-x-2 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/20 dark:hover:bg-indigo-950/40 text-[#1A237E] dark:text-indigo-400 py-2.5 px-4 rounded-xl text-xs font-semibold transition-all active:scale-98 mb-1"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>{settings.language === 'sw' ? 'Badilisha Neno la Siri' : 'Change Password'}</span>
                </button>

                <button 
                  onClick={() => { setIsDropdownOpen(false); logout(); }} 
                  className="w-full flex items-center justify-center space-x-2 hover:bg-gray-50 dark:hover:bg-slate-800/50 text-gray-500 dark:text-gray-400 py-2 px-4 rounded-xl text-xs font-bold transition-all"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{settings.language === 'sw' ? 'Ondoka (Saini nje)' : 'Logout (Sign Out)'}</span>
                </button>
              </div>

            </div>
          )}
        </div>

        {/* Quick Logout Button */}
        <button
          type="button"
          onClick={() => logout()}
          className="flex items-center space-x-1.5 px-3 py-2 rounded-full text-xs font-bold border border-rose-200 dark:border-rose-900/60 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-400 transition-all shadow-xs active:scale-95 shrink-0"
          title={settings.language === 'sw' ? 'Ondoka (Logout)' : 'Logout (Sign Out)'}
          aria-label={settings.language === 'sw' ? 'Ondoka' : 'Logout'}
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden xl:inline">{settings.language === 'sw' ? 'Ondoka' : 'Logout'}</span>
        </button>
      </div>

      {/* Change Password Modal */}
      {isChangePasswordOpen && (
        <div className="fixed inset-0 bg-black/55 backdrop-blur-sm flex items-center justify-center z-[9999] p-4 transition-opacity duration-300">
          <div className="bg-white dark:bg-slate-900 rounded-[2rem] shadow-2xl max-w-sm w-full max-h-[90vh] overflow-y-auto border border-gray-100 dark:border-slate-800/80 transform scale-100 transition-all duration-300">
            <form onSubmit={handlePasswordUpdate}>
              <div className="p-6 pt-8 pb-4">
                <div className="w-14 h-14 bg-indigo-50 dark:bg-indigo-950/40 rounded-full flex items-center justify-center mx-auto mb-4 text-[#1A237E] dark:text-blue-400">
                  <KeyRound className="w-6 h-6" />
                </div>
                <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-1 text-center">
                  {settings.language === 'sw' ? 'Badilisha Neno la Siri' : 'Change Password'}
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 font-medium text-center mb-6">
                  {settings.language === 'sw' 
                    ? 'Weka neno la siri la sasa na jipya ili kuendelea' 
                    : 'Enter your current and new password to secure your account'}
                </p>

                {error && (
                  <div className="mb-4 p-3 bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 text-xs font-semibold rounded-xl text-center border border-red-100 dark:border-red-900/40 animate-pulse">
                    {error}
                  </div>
                )}

                <div className="space-y-4">
                  <div>
                    <label className="block text-[11px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-1 px-1">
                      {settings.language === 'sw' ? 'Neno la Siri la Sasa' : 'Current Password'}
                    </label>
                    <input
                      type={showPasswords ? "text" : "password"}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      required
                      placeholder="••••••••"
                      className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800/80 border border-gray-100 dark:border-slate-800/80 focus:border-indigo-500 dark:focus:border-[#1A237E] rounded-xl text-sm focus:outline-none transition-all duration-200 text-gray-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-1 px-1">
                      {settings.language === 'sw' ? 'Neno la Siri Jipya' : 'New Password'}
                    </label>
                    <input
                      type={showPasswords ? "text" : "password"}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                      placeholder="••••••••"
                      className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800/80 border border-gray-100 dark:border-slate-800/80 focus:border-indigo-500 dark:focus:border-[#1A237E] rounded-xl text-sm focus:outline-none transition-all duration-200 text-gray-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-1 px-1">
                      {settings.language === 'sw' ? 'Thibitisha Neno la Siri Jipya' : 'Confirm New Password'}
                    </label>
                    <input
                      type={showPasswords ? "text" : "password"}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      placeholder="••••••••"
                      className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800/80 border border-gray-100 dark:border-slate-800/80 focus:border-indigo-500 dark:focus:border-[#1A237E] rounded-xl text-sm focus:outline-none transition-all duration-200 text-gray-900 dark:text-white"
                    />
                  </div>

                  <PasswordRequirements password={newPassword} language={settings.language === 'sw' ? 'sw' : 'en'} />

                  <div className="flex items-center space-x-2 px-1">
                    <input
                      type="checkbox"
                      id="showPasswordsHeader"
                      checked={showPasswords}
                      onChange={() => setShowPasswords(!showPasswords)}
                      className="rounded text-indigo-600 focus:ring-indigo-500 dark:border-slate-800/80 dark:bg-slate-800/80"
                    />
                    <label htmlFor="showPasswordsHeader" className="text-xs font-semibold text-gray-400 dark:text-gray-500 select-none cursor-pointer">
                      {settings.language === 'sw' ? 'Onyesha maneno ya siri' : 'Show passwords'}
                    </label>
                  </div>
                </div>
              </div>

              <div className="p-4 bg-gray-50 dark:bg-slate-800/40 flex space-x-3 border-t border-gray-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setIsChangePasswordOpen(false);
                    setCurrentPassword('');
                    setNewPassword('');
                    setConfirmPassword('');
                    setError('');
                  }}
                  className="flex-1 py-3 text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-slate-800 font-bold rounded-xl transition-colors text-sm animate-in duration-200"
                >
                  {settings.language === 'sw' ? 'Ghairi' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 bg-[#1A237E] hover:bg-opacity-90 dark:bg-indigo-600 dark:hover:bg-indigo-700 text-white font-bold rounded-xl shadow-md transition-colors text-sm"
                >
                  {settings.language === 'sw' ? 'Hifadhi' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Unlock Offline Sync Modal (when app was reloaded offline and now internet is available) */}
      {isUnlockSyncOpen && (
        <div className="fixed inset-0 bg-black/55 backdrop-blur-sm flex items-center justify-center z-[9999] p-4">
          <div className="bg-white dark:bg-slate-900 rounded-[2rem] shadow-2xl max-w-sm w-full border border-gray-100 dark:border-slate-800 overflow-hidden">
            <form onSubmit={handleUnlockSyncSubmit}>
              <div className="p-6 pt-7 pb-4">
                <div className="w-12 h-12 bg-blue-50 dark:bg-blue-950/40 rounded-2xl flex items-center justify-center mx-auto mb-3 text-blue-600 dark:text-blue-400">
                  <UploadCloud className="w-6 h-6" />
                </div>
                <h3 className="text-lg font-bold text-gray-900 dark:text-white text-center mb-1">
                  {settings.language === 'sw' ? 'Ruhusu Usawazishaji (Sync)' : 'Unlock Online Sync'}
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 text-center mb-5 leading-relaxed">
                  {settings.language === 'sw'
                    ? `Kuna mabadiliko (${pendingSyncCount}) yaliyohifadhiwa offline kwa akaunti ya "${user.username}". Weka neno la siri kuyatuma kwenye database.`
                    : `You have ${pendingSyncCount} offline change(s) queued for "${user.username}". Enter your password to sync securely to the server.`}
                </p>

                {unlockSyncError && (
                  <div className="mb-3 p-2.5 bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 text-xs font-semibold rounded-xl text-center border border-red-100 dark:border-red-900/40">
                    {unlockSyncError}
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-1 px-1">
                    {settings.language === 'sw' ? 'Neno la Siri' : 'Password'}
                  </label>
                  <input
                    type="password"
                    value={unlockSyncPassword}
                    onChange={(e) => setUnlockSyncPassword(e.target.value)}
                    required
                    autoFocus
                    placeholder="••••••••"
                    className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800/80 border border-gray-200 dark:border-slate-700 focus:border-blue-500 rounded-xl text-sm focus:outline-none text-gray-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="p-4 bg-gray-50 dark:bg-slate-800/40 flex space-x-3 border-t border-gray-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setIsUnlockSyncOpen(false);
                    setUnlockSyncPassword('');
                    setUnlockSyncError('');
                  }}
                  className="flex-1 py-2.5 text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-slate-800 font-bold rounded-xl text-sm"
                >
                  {settings.language === 'sw' ? 'Baadaye' : 'Later'}
                </button>
                <button
                  type="submit"
                  disabled={isSyncingOffline}
                  className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-bold rounded-xl shadow-md text-sm flex items-center justify-center gap-1.5"
                >
                  {isSyncingOffline && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>{settings.language === 'sw' ? 'Sawazisha Sasa' : 'Sync Now'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
