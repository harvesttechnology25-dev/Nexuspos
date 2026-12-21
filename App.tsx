
import React, { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import { StoreProvider, useStore } from './context/StoreContext';
import Login from './pages/Login';
import Sidebar from './components/Sidebar';
import POS from './pages/POS';
import MainMenu from './pages/MainMenu';
import { AttendanceRecord, SubscriptionPlan } from './types';
import LowStockPopup from './components/LowStockPopup';
import LicenseGate from './components/LicenseGate';
import ErrorBoundary from './components/ErrorBoundary';
import { Menu, MapPin, ChevronDown, Check, Plus, LogOut } from 'lucide-react';
import { Header } from './components/Header';
import { HeaderAnnouncementMarquee } from './components/HeaderAnnouncementMarquee';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SaleNotificationBell } from './components/SaleNotificationBell';
import { SaleNotificationToast } from './components/SaleNotificationToast';
import { lazyWithRetry, consumeRestoredPage } from './utils/lazyWithRetry';
import { getEffectiveBusinessType, isModuleAllowedForBusinessType } from './utils/businessModules';

// Code-split / Lazy-load secondary pages with automatic retry & stale-chunk recovery
const Dashboard = lazyWithRetry(() => import('./pages/Dashboard'), 'dashboard');
const Inventory = lazyWithRetry(() => import('./pages/Inventory'), 'inventory');
const Sales = lazyWithRetry(() => import('./pages/Sales'), 'sales');
const Customers = lazyWithRetry(() => import('./pages/Customers'), 'customers');
const UserManagement = lazyWithRetry(() => import('./pages/UserManagement'), 'users');
const Performance = lazyWithRetry(() => import('./pages/Performance'), 'performance');
const SettingsPage = lazyWithRetry(() => import('./pages/SettingsPage'), 'settings');
const Expenses = lazyWithRetry(() => import('./pages/Expenses'), 'expenses');
const Profit = lazyWithRetry(() => import('./pages/Profit'), 'profit');
const ActivityLogs = lazyWithRetry(() => import('./pages/ActivityLogs'), 'logs');
const Returns = lazyWithRetry(() => import('./pages/Returns'), 'returns');
const ReturnPurchaseOrders = lazyWithRetry(() => import('./pages/ReturnPurchaseOrders'), 'return-purchase-orders');
const Suppliers = lazyWithRetry(() => import('./pages/Suppliers'), 'suppliers');
const PurchaseOrders = lazyWithRetry(() => import('./pages/PurchaseOrders'), 'purchase-orders');
const VendorPortal = lazyWithRetry(() => import('./pages/VendorPortal'), 'vendor');
const EmailReports = lazyWithRetry(() => import('./pages/EmailReports'), 'email-reports');
const InventoryLifecycle = lazyWithRetry(() => import('./pages/InventoryLifecycle'), 'stock-lifecycle');
const StockAdjustmentPage = lazyWithRetry(() => import('./pages/StockAdjustment'), 'stock-adjustment');
const BatchControl = lazyWithRetry(() => import('./pages/BatchControl'), 'batches');
const Kitchen = lazyWithRetry(() => import('./pages/Kitchen'), 'kitchen');
const PendingBills = lazyWithRetry(() => import('./pages/PendingBills'), 'pending-bills');
const Debts = lazyWithRetry(() => import('./pages/Debts'), 'debts');
const Payroll = lazyWithRetry(() => import('./pages/Payroll'), 'payroll');
const Attendance = lazyWithRetry(() => import('./pages/Attendance'), 'attendance');
const Branches = lazyWithRetry(() => import('./pages/Branches'), 'branches');
import { NexusLanding } from './pages/NexusLanding';
import { BranchModal } from './components/BranchModal';
import { SubscriptionPaymentModal } from './components/SubscriptionPaymentModal';
import { GoogleDriveAutoBackupRunner } from './components/GoogleDriveAutoBackupRunner';

const AppContent: React.FC = () => {
  const { 
    user, logout, settings, showAlert, isLoading, attendanceRecords, addAttendanceRecord,
    accessibleBranches, isBranchRestricted, activeBranch, activeBranchId, setActiveBranch,
    isBranchModalOpen, openBranchModal, closeBranchModal,
    isSubscriptionModalOpen, openSubscriptionModal, closeSubscriptionModal
  } = useStore();
  const [pendingSubscriptionPlan, setPendingSubscriptionPlan] = useState<SubscriptionPlan | undefined>(undefined);
  
  const getInitialPage = useCallback(() => {
      if (user?.role === 'VENDOR' || user?.username === 'vendor') return 'vendor';
      return 'home';
  }, [user]);

  const restoredPageRef = useRef<string | null>(consumeRestoredPage());
  const prevUserIdRef = useRef<string | null>(user?.id || null);
  const [activePage, setActivePage] = useState(() => {
    if (restoredPageRef.current) return restoredPageRef.current;
    try {
      const saved = sessionStorage.getItem('nexus_active_page');
      if (saved) return saved;
    } catch {}
    return 'home';
  });
  const [viewMode, setViewMode] = useState<'LANDING' | 'APP'>(() => {
    if (restoredPageRef.current) return 'APP';
    try {
      const explicitMode = sessionStorage.getItem('nexus_view_mode');
      if (explicitMode === 'LANDING') return 'LANDING';
      if (explicitMode === 'APP') return 'APP';
      const hasSession = Boolean(
        sessionStorage.getItem('nexus_pos_user_session') ||
        localStorage.getItem('nexus_pos_user_session')
      );
      return hasSession ? 'APP' : 'LANDING';
    } catch {
      return 'LANDING';
    }
  });
  const [loginInitialMode, setLoginInitialMode] = useState<'LOGIN' | 'REGISTER'>('LOGIN');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isMobileBranchDropdownOpen, setIsMobileBranchDropdownOpen] = useState(false);
  const mobileBranchDropdownRef = useRef<HTMLDivElement>(null);
  const [dismissedSignIn, setDismissedSignIn] = useState(false);

  useEffect(() => {
    if (!isMobileBranchDropdownOpen) return;
    const handleOutside = (event: MouseEvent | TouchEvent) => {
      if (mobileBranchDropdownRef.current && !mobileBranchDropdownRef.current.contains(event.target as Node)) {
        setIsMobileBranchDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [isMobileBranchDropdownOpen]);

  // Dynamic Screen Scaling & Auto-Fit Engine (Calibrated to 15.6" Reference Screen)
  useEffect(() => {
    const calculateAndApplyZoom = () => {
      let zoomValue = 1;

      // 1. Manual percentage scale override
      if (settings?.screenScale && settings.screenScale !== 'auto') {
        const parsed = parseFloat(settings.screenScale.replace('%', ''));
        if (!isNaN(parsed) && parsed > 0) {
          zoomValue = parsed / 100;
        }
      } 
      // 2. Specific device inch presets
      else if (settings?.screenPreset && settings.screenPreset !== 'auto') {
        switch (settings.screenPreset) {
          case '12inch':
            zoomValue = 0.83; // 12"-13" laptop compact
            break;
          case '14inch':
            zoomValue = 0.89; // 14" laptop (1366x768 -> fits 1536px virtual width)
            break;
          case '15inch':
            zoomValue = 1.0; // 15.6" laptop standard reference
            break;
          case '22inch':
            zoomValue = 1.15; // 21.5" - 24" desktop monitor
            break;
          case '25inch':
            zoomValue = 1.25; // 25"+ large widescreen
            break;
          default:
            zoomValue = 1.0;
        }
      } 
      // 3. Smart Auto-Fit: Perfectly replicates the 15.6" laptop layout across all different screen sizes
      else if (typeof window !== 'undefined') {
        const w = window.innerWidth;
        const h = window.innerHeight;

        // Baseline standard: 15.6" laptop screen viewport (1536px width x 800px height)
        const BASE_WIDTH = 1536;
        const BASE_HEIGHT = 800;

        if (w < 768) {
          // Mobile phones use standard mobile responsive drawer layout
          zoomValue = 1.0;
        } else {
          // Calculate proportional scale to render exact 15.6" view
          const widthRatio = w / BASE_WIDTH;
          const heightRatio = h / BASE_HEIGHT;

          // For computer screens, fit width so all columns, tables, POS cart, and cards match 15.6"
          let calculatedZoom = widthRatio;

          // If the browser window is vertically constrained (e.g. 1366x768 with browser tabs and taskbar):
          if (heightRatio < widthRatio) {
            // Balance width and height (weight 70% width, 30% height) to prevent vertical clipping
            calculatedZoom = (widthRatio * 0.70) + (heightRatio * 0.30);
          }

          // Specific fine-tuning for standard commercial display resolutions:
          if (w >= 1440 && w <= 1650 && h >= 700) {
            // Native 15.6" display (1536x864 or 1080p scaled) -> 100% exact baseline
            calculatedZoom = 1.0;
          } else if (w >= 1340 && w < 1440) {
            // Standard 14" laptop (1366x768) -> exactly fits 1536px width
            calculatedZoom = 0.89;
          } else if (w >= 1200 && w < 1340) {
            // Compact 12.5" - 13.3" laptop / tablet (1280x800)
            calculatedZoom = 0.83;
          } else if (w >= 1024 && w < 1200) {
            // POS terminal / small screen (1024x768)
            calculatedZoom = 0.76;
          } else if (w >= 1850 && w <= 2000) {
            // 21.5" - 24" 1080p desktop monitor at 100% DPI
            calculatedZoom = 1.15;
          } else if (w >= 2400) {
            // 27"+ 2K / 4K widescreen monitor
            calculatedZoom = 1.25;
          }

          // Safe clamping between 72% and 130% for optimal ergonomics and crisp legibility
          zoomValue = Math.min(1.30, Math.max(0.72, Math.round(calculatedZoom * 100) / 100));
        }
      }

      document.documentElement.style.setProperty('--app-zoom', String(zoomValue));
      const rootEl = document.getElementById('root');
      if (rootEl) {
        (rootEl.style as any).zoom = String(zoomValue);
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('app-zoom-changed', {
          detail: { zoom: zoomValue, width: window.innerWidth, height: window.innerHeight }
        }));
      }
    };

    calculateAndApplyZoom();
    window.addEventListener('resize', calculateAndApplyZoom);
    return () => window.removeEventListener('resize', calculateAndApplyZoom);
  }, [settings?.screenPreset, settings?.screenScale]);

  // Initial responsive check for sidebar: only collapse by default on actual tablets/narrow screens (< 1024px)
  useEffect(() => {
    if (window.innerWidth < 1024) {
      setIsSidebarCollapsed(true);
    }
  }, []);

  // Track real system visits once per session for Vendor geographic analytics (continents & Tanzania regions)
  useEffect(() => {
    try {
      const visitPath = viewMode === 'LANDING' ? '/landing' : '/app';
      const trackedKey = `nexus_visit_tracked_${visitPath}`;
      if (sessionStorage.getItem(trackedKey)) return;
      sessionStorage.setItem(trackedKey, '1');

      let visitorKey = localStorage.getItem('nexus_visitor_key');
      if (!visitorKey) {
        visitorKey = `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
        localStorage.setItem('nexus_visitor_key', visitorKey);
      }

      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      fetch('/api/analytics/visit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: visitPath,
          timezone,
          language: navigator.language || '',
          referrer: document.referrer || '',
          screenWidth: window.innerWidth || 0,
          sessionKey: visitorKey,
        }),
      }).catch(() => {});
    } catch {
      // Ignore tracking errors silently
    }
  }, [viewMode]);

  useEffect(() => {
    if (isLoading) return;
    if (!user) {
      prevUserIdRef.current = null;
      return;
    }

    const isFreshLoginOrSwitch = prevUserIdRef.current !== user.id;
    prevUserIdRef.current = user.id;

    if (restoredPageRef.current) {
      setActivePage(restoredPageRef.current);
      restoredPageRef.current = null;
      setViewMode('APP');
      try { sessionStorage.setItem('nexus_view_mode', 'APP'); } catch {}
    } else if (isFreshLoginOrSwitch) {
      setActivePage(getInitialPage());
      setViewMode('APP');
      try { sessionStorage.setItem('nexus_view_mode', 'APP'); } catch {}
    } else {
      try {
        if (sessionStorage.getItem('nexus_view_mode') !== 'LANDING') {
          setViewMode('APP');
        }
      } catch {
        setViewMode('APP');
      }
    }
    if (isFreshLoginOrSwitch && user.role !== 'VENDOR' && user.username !== 'vendor') {
      try {
        const pendingPlan = sessionStorage.getItem('nexus_pending_package_plan') as SubscriptionPlan | null;
        if (pendingPlan) {
          sessionStorage.removeItem('nexus_pending_package_plan');
          setPendingSubscriptionPlan(pendingPlan);
          openSubscriptionModal();
        }
      } catch {}
    }
  }, [isLoading, user, getInitialPage, openSubscriptionModal]);

  useEffect(() => {
    if (!user) return;
    try {
      sessionStorage.setItem('nexus_active_page', activePage);
    } catch {}
  }, [user, activePage]);

  useEffect(() => {
    const handleNav = (e: any) => {
      if (e?.detail) setActivePage(e.detail);
    };
    window.addEventListener('navigate-to', handleNav);
    return () => window.removeEventListener('navigate-to', handleNav);
  }, []);

  useEffect(() => {
    if (settings?.darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [settings?.darkMode]);

  const userPermissions = Array.isArray(user?.permissions) ? user.permissions : [];
  const safeUserDisplayName = (user?.name || user?.username || 'User').trim() || 'User';

  useEffect(() => {
      if (!settings?.enableMainMenu && activePage === 'home') {
          setActivePage(userPermissions.includes('view_dashboard') ? 'dashboard' : 'pos');
      }
  }, [settings?.enableMainMenu, activePage, user]);

  const effectiveBusinessType = getEffectiveBusinessType(user, settings);
  const isVendorAccount = user?.role === 'VENDOR' || user?.username === 'vendor';

  useEffect(() => {
    if (user && !isModuleAllowedForBusinessType(activePage, effectiveBusinessType, isVendorAccount)) {
      if (isVendorAccount) {
        setActivePage('vendor');
      } else {
        setActivePage(settings?.enableMainMenu ? 'home' : (userPermissions.includes('process_sale') ? 'pos' : 'dashboard'));
      }
    }
  }, [effectiveBusinessType, isVendorAccount, activePage, user, settings?.enableMainMenu]);

  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const SESSION_TIMEOUT_MS = 3 * 60 * 1000; 

  const handleLogout = useCallback(() => {
      if (user) {
          logout(true);
          showAlert(
              settings?.language === 'sw' ? 'Kipindi Kimeisha' : 'Session Expired',
              settings?.language === 'sw'
                  ? 'Kipindi kimeisha kwa kutofanya kazi kwa muda mrefu.'
                  : 'Session expired due to inactivity.'
          );
      }
  }, [user, logout, settings?.language, showAlert]);

  useEffect(() => {
      if (!user) return;
      const resetTimeout = () => {
          const now = Date.now();
          if (now - lastActivityRef.current > 1000) {
              lastActivityRef.current = now;
              if (timeoutRef.current) clearTimeout(timeoutRef.current);
              timeoutRef.current = setTimeout(handleLogout, SESSION_TIMEOUT_MS);
          }
      };
      const events = ['mousedown', 'mousemove', 'keydown', 'scroll', 'touchstart', 'click'];
      events.forEach(event => window.addEventListener(event, resetTimeout));
      resetTimeout();
      return () => {
          if (timeoutRef.current) clearTimeout(timeoutRef.current);
          events.forEach(event => window.removeEventListener(event, resetTimeout));
      };
  }, [user, handleLogout]);

  // Handle system loading state gracefully after all hook definitions
  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-4">
        <div className="flex flex-col items-center space-y-4">
          <div className="w-12 h-12 border-4 border-[#007AFF] border-t-transparent rounded-full animate-spin"></div>
          <p className="text-sm font-semibold tracking-wide text-gray-600 dark:text-gray-300">
            {settings?.language === 'sw' ? 'Mpakizo wa Mfumo...' : 'System Loading...'}
          </p>
        </div>
      </div>
    );
  }

  if (viewMode === 'LANDING') {
    return (
      <NexusLanding
        onGoToPOS={() => {
          setLoginInitialMode('LOGIN');
          setViewMode('APP');
          try { sessionStorage.setItem('nexus_view_mode', 'APP'); } catch {}
        }}
        onGoToRegister={() => {
          setLoginInitialMode('REGISTER');
          setViewMode('APP');
          try { sessionStorage.setItem('nexus_view_mode', 'APP'); } catch {}
        }}
        isUserLoggedIn={!!user}
      />
    );
  }

  if (!user) {
    return <Login onBackToLanding={() => setViewMode('LANDING')} initialMode={loginInitialMode} />;
  }

  const renderPage = () => {
    const defaultFallback = isVendorAccount ? <VendorPortal /> : <MainMenu setActivePage={setActivePage} />;

    if (!isModuleAllowedForBusinessType(activePage, effectiveBusinessType, isVendorAccount)) {
      return defaultFallback;
    }

    switch (activePage) {
      case 'landing': return <NexusLanding onGoToPOS={() => setActivePage('pos')} isUserLoggedIn={true} />;
      case 'home': return <MainMenu setActivePage={setActivePage} />;
      case 'dashboard': return userPermissions.includes('view_dashboard') ? <Dashboard onOpenSettings={() => setActivePage('settings')} /> : defaultFallback;
      case 'performance': return userPermissions.includes('view_performance') ? <Performance /> : defaultFallback;
      case 'profit': return userPermissions.includes('view_profit') ? <Profit /> : defaultFallback;
      case 'inventory': return userPermissions.includes('manage_inventory') ? <Inventory /> : defaultFallback;
      case 'batches': return userPermissions.includes('manage_batches') ? <BatchControl /> : defaultFallback;
      case 'stock-lifecycle': return userPermissions.includes('view_stock_lifecycle') ? <InventoryLifecycle /> : defaultFallback;
      case 'stock-adjustment': return userPermissions.includes('manage_stock_adjustment') ? <StockAdjustmentPage /> : defaultFallback;
      case 'suppliers': return userPermissions.includes('manage_suppliers') ? <Suppliers /> : defaultFallback;
      case 'purchase-orders': return userPermissions.includes('manage_purchase_orders') ? <PurchaseOrders /> : defaultFallback;
      case 'returns': return userPermissions.includes('manage_returns') ? <Returns /> : defaultFallback;
      case 'return-purchase-orders': return userPermissions.includes('manage_return_purchase_orders') ? <ReturnPurchaseOrders /> : defaultFallback;
      case 'expenses': return userPermissions.includes('manage_expenses') ? <Expenses /> : defaultFallback;
      case 'kitchen': return userPermissions.includes('manage_kitchen') ? <Kitchen /> : defaultFallback;
      case 'pending-bills': return (userPermissions.includes('process_sale') || userPermissions.includes('view_reports')) ? <PendingBills /> : defaultFallback;
      case 'debts': return userPermissions.includes('view_reports') ? <Debts /> : defaultFallback;
      case 'pos': return userPermissions.includes('process_sale') ? <POS /> : defaultFallback;
      case 'sales': return userPermissions.includes('view_reports') ? <Sales /> : defaultFallback;
      case 'email-reports': return userPermissions.includes('view_reports') ? <EmailReports /> : defaultFallback;
      case 'customers': return userPermissions.includes('manage_customers') ? <Customers /> : defaultFallback;
      case 'logs': return userPermissions.includes('view_logs') ? <ActivityLogs /> : defaultFallback;
      case 'users': return userPermissions.includes('manage_users') ? <UserManagement /> : defaultFallback;
      case 'payroll': return (userPermissions.includes('manage_payroll') || userPermissions.includes('manage_users')) ? <Payroll /> : defaultFallback;
      case 'attendance': return (userPermissions.includes('manage_attendance') || userPermissions.includes('manage_users') || userPermissions.includes('view_reports')) ? <Attendance /> : defaultFallback;
      case 'branches': return userPermissions.includes('manage_settings') ? <Branches /> : defaultFallback;
      case 'settings': return userPermissions.includes('manage_settings') ? <SettingsPage /> : defaultFallback;
      case 'vendor': return (user.role === 'VENDOR' || user.username === 'vendor') ? <VendorPortal /> : defaultFallback;
      default:
        return defaultFallback;
    }
  };

  return (
    <LicenseGate>
      <div className="min-h-screen bg-[#F5F5F7] dark:bg-slate-950 transition-colors duration-300 relative">
        <LowStockPopup />
        <div className="lg:hidden fixed top-0 left-0 right-0 h-16 bg-[#0F172A] dark:bg-black z-40 flex items-center px-2.5 sm:px-4 justify-between gap-2 shadow-md">
            <div className="flex items-center gap-2 min-w-0 flex-1">
                <button
                  onClick={() => {
                    setIsMobileBranchDropdownOpen(false);
                    setIsMobileOpen(true);
                  }}
                  className="text-white p-1.5 hover:bg-white/10 rounded-lg transition-colors shrink-0"
                  aria-label="Open menu"
                >
                  <Menu className="w-6 h-6" />
                </button>
                <span className="text-white font-bold text-sm sm:text-base tracking-tight truncate">
                  {isVendorAccount ? 'NEXUS POS' : (user?.businessName || settings?.storeName || 'Nexus POS')}
                </span>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {/* Mobile Branch Switcher Pill & Dropdown */}
                {!isVendorAccount && (
                  <div className="relative" ref={mobileBranchDropdownRef}>
                    {(() => {
                      const isSw = settings?.language === 'sw';
                      const displayBranchName = !activeBranch?.name
                        ? (isSw ? 'Tawi Kuu' : 'Main Branch')
                        : (!isSw && activeBranch.name === 'Tawi Kuu (Headquarters)' ? 'Main Branch' : activeBranch.name);
                      return isBranchRestricted && accessibleBranches.length <= 1 ? (
                        <div
                          className="flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-full text-[11px] font-bold border border-teal-400/40 bg-teal-500/20 text-teal-200"
                          title={isSw ? 'Tawi ulilopangiwa kufanyia kazi' : 'Your assigned working branch'}
                        >
                          <MapPin className="w-3 h-3 text-teal-300 shrink-0" />
                          <span className="max-w-[76px] sm:max-w-[130px] truncate">{displayBranchName}</span>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => setIsMobileBranchDropdownOpen(prev => !prev)}
                            className="flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-full text-[11px] font-bold border border-teal-400/40 bg-teal-500/20 hover:bg-teal-500/30 text-teal-100 transition-colors"
                            title={isSw ? 'Badilisha au simamia matawi ya biashara' : 'Switch or manage business branches'}
                          >
                            <MapPin className="w-3 h-3 text-teal-300 shrink-0" />
                            <span className="max-w-[76px] sm:max-w-[130px] truncate">{displayBranchName}</span>
                            <ChevronDown className={`w-3 h-3 text-teal-300 shrink-0 transition-transform ${isMobileBranchDropdownOpen ? 'rotate-180' : ''}`} />
                          </button>

                          {isMobileBranchDropdownOpen && (
                            <div className="fixed right-3 left-3 sm:left-auto sm:w-72 top-[68px] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-slate-800 p-2 z-50 animate-in fade-in zoom-in-95 font-sans">
                              <div className="px-3 py-2 border-b border-gray-100 dark:border-slate-800">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block">
                                  {isSw ? 'Matawi ya Biashara' : 'Business Branches'}
                                </span>
                                <span className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                                  {isSw ? 'Chagua tawi linalotumika sasa:' : 'Select active branch:'}
                                </span>
                              </div>
                              <div className="max-h-60 overflow-y-auto py-1 space-y-1">
                                {accessibleBranches.map((b) => {
                                  const isCurrent = b.id === activeBranchId;
                                  const itemBranchName = !isSw && b.name === 'Tawi Kuu (Headquarters)' ? 'Main Branch (Headquarters)' : b.name;
                                  return (
                                    <button
                                      key={b.id}
                                      type="button"
                                      onClick={() => {
                                        setActiveBranch(b.id);
                                        setIsMobileBranchDropdownOpen(false);
                                      }}
                                      className={`w-full text-left px-3 py-2.5 rounded-xl text-xs flex items-center justify-between transition-all ${
                                        isCurrent
                                          ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 font-bold border border-teal-200/60 dark:border-teal-800/60'
                                          : 'hover:bg-gray-50 dark:hover:bg-slate-800 text-gray-700 dark:text-gray-300'
                                      }`}
                                    >
                                      <div className="min-w-0 pr-2">
                                        <div className="flex items-center gap-1.5">
                                          <span className="truncate">{itemBranchName}</span>
                                          {b.isMain && (
                                            <span className="text-[9px] bg-amber-500/20 text-amber-600 dark:text-amber-400 px-1.5 py-0.5 rounded font-bold shrink-0">
                                              HQ
                                            </span>
                                          )}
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
                                    onClick={() => {
                                      setIsMobileBranchDropdownOpen(false);
                                      openBranchModal();
                                    }}
                                    className="w-full py-2.5 px-3 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-xs"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>{isSw ? 'Tengeneza Tawi Jipya' : 'Create New Branch'}</span>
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
                {!isVendorAccount && <SaleNotificationBell variant="mobile-header" />}
                <PWAInstallButton language={settings?.language || 'sw'} variant="mobile-header" />
                {isVendorAccount && (
                  <button
                      onClick={() => {
                        setViewMode('LANDING');
                        try { sessionStorage.setItem('nexus_view_mode', 'LANDING'); } catch {}
                      }}
                      className="text-[11px] sm:text-xs bg-blue-600/80 hover:bg-blue-600 text-white font-bold px-2 sm:px-2.5 py-1 rounded-lg transition-colors shrink-0"
                  >
                      {settings?.language === 'sw' ? 'Tovuti' : 'Home'}
                  </button>
                )}
                {user.profileImage ? (
                    <img src={user.profileImage} alt={safeUserDisplayName} className="w-8 h-8 rounded-full object-cover border border-blue-500 shadow-sm shrink-0" />
                ) : (
                    <div className="w-8 h-8 rounded-full bg-blue-600 flex items-center justify-center text-white font-bold text-xs shadow-sm shrink-0">{safeUserDisplayName.charAt(0).toUpperCase()}</div>
                )}
                <button
                    type="button"
                    onClick={() => {
                      setIsMobileBranchDropdownOpen(false);
                      logout();
                    }}
                    className="flex items-center gap-1 bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 border border-rose-400/40 px-2 py-1.5 rounded-lg text-[11px] font-bold transition-colors shrink-0"
                    title={settings?.language === 'sw' ? 'Ondoka (Logout)' : 'Logout'}
                    aria-label={settings?.language === 'sw' ? 'Ondoka' : 'Logout'}
                >
                    <LogOut className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">{settings?.language === 'sw' ? 'Ondoka' : 'Logout'}</span>
                </button>
            </div>
        </div>
        {!isVendorAccount && (
          <SaleNotificationToast
            language={settings?.language || 'sw'}
            currency="TZS"
          />
        )}
        {isMobileOpen && <div className="fixed inset-0 bg-black/50 z-40 lg:hidden backdrop-blur-sm transition-opacity" onClick={() => setIsMobileOpen(false)} />}
        <Sidebar activePage={activePage} setActivePage={setActivePage} isCollapsed={isSidebarCollapsed} toggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)} isMobileOpen={isMobileOpen} closeMobileMenu={() => setIsMobileOpen(false)} />
        <div className={`transition-all duration-300 pt-16 lg:pt-0 ${isSidebarCollapsed ? 'lg:ml-20' : 'lg:ml-64 xl:ml-72'} h-screen max-h-screen flex flex-col overflow-hidden`}>
          <div className="hidden lg:block shrink-0">
            <Header
              activePage={activePage}
              onGoToLanding={() => {
                setViewMode('LANDING');
                try { sessionStorage.setItem('nexus_view_mode', 'LANDING'); } catch {}
              }}
            />
          </div>
          {!isVendorAccount && (
            <div className="shrink-0">
              <HeaderAnnouncementMarquee
                language={settings?.language || 'sw'}
                isVendorAccount={isVendorAccount}
              />
            </div>
          )}
          <div className="flex-1 p-1 sm:p-1.5 lg:p-2 min-h-0 overflow-hidden flex flex-col">
            <div 
              className="h-full w-full rounded-xl sm:rounded-2xl xl:rounded-3xl border-[2px] sm:border-[3px] border-transparent relative overflow-hidden shadow-sm transition-colors duration-300 flex flex-col min-h-0" 
              style={{ 
                background: settings?.darkMode 
                  ? 'linear-gradient(#0F172A, #0F172A) padding-box, linear-gradient(to bottom, #F97316, #FBBF24) border-box'
                  : 'linear-gradient(#F5F5F7, #F5F5F7) padding-box, linear-gradient(to bottom, #F97316, #FBBF24) border-box'
              }}
            >
              {(() => {
                const todayStr = new Date().toISOString().split('T')[0];
                const todayRecord = attendanceRecords?.find(r => r.userId === user?.id && r.date === todayStr);
                return user && !todayRecord && dismissedSignIn ? (
                  <div onClick={() => setDismissedSignIn(false)} className="bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 p-3 text-center text-xs font-semibold border-b border-red-500/20 flex items-center justify-center space-x-2 cursor-pointer transition duration-300 shrink-0">
                    <span className="animate-pulse">⚠️ {settings?.language === 'sw' ? 'Haujasaini kuingia kazini bado leo! Usiposaini utaonekana haupo kazini. Bofya hapa kusaini sasa.' : "You haven't signed in to work today! You will be marked absent if you don't check in. Click here to check in now."}</span>
                  </div>
                ) : null;
              })()}
              <div className="flex-1 w-full relative min-h-0 h-full flex flex-col overflow-y-auto">
                <ErrorBoundary inline resetKey={activePage} activePage={activePage}>
                  <Suspense fallback={
                    <div className="flex-1 w-full flex flex-col items-center justify-center min-h-[250px] p-6">
                      <div className="w-8 h-8 border-3 border-[#007AFF] border-t-transparent rounded-full animate-spin"></div>
                      <span className="mt-3 text-xs font-medium text-slate-500 dark:text-slate-400 tracking-wide">
                        {settings?.language === 'sw' ? 'Inapakia...' : 'Loading...'}
                      </span>
                    </div>
                  }>
                    {renderPage()}
                  </Suspense>
                </ErrorBoundary>
              </div>
            </div>
          </div>
        </div>
        
        {/* Fullscreen check-in modal overlay */}
        {(() => {
          const todayStr = new Date().toISOString().split('T')[0];
          const todayRecord = attendanceRecords?.find(r => r.userId === user?.id && r.date === todayStr);
          if (user && !todayRecord && !dismissedSignIn) {
            return (
              <div className="fixed inset-0 bg-black/70 backdrop-blur-md flex items-center justify-center z-[9999] p-4 font-sans">
                <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] shadow-2xl max-w-md w-full overflow-hidden border border-gray-100 dark:border-slate-800 p-8 text-center transform scale-100 transition-all">
                  <div className="w-20 h-20 bg-amber-50 dark:bg-amber-950/30 rounded-full flex items-center justify-center mx-auto mb-6 text-amber-500">
                    <svg className="w-10 h-10 animate-bounce" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </div>
                  
                  <h3 className="text-2xl font-bold text-gray-900 dark:text-white mb-3">
                    {settings?.language === 'sw' ? 'Saini kuingia Kazini!' : 'Clock In for Duty!'}
                  </h3>
                  
                  <p className="text-sm text-gray-500 dark:text-gray-400 mb-8 px-2 leading-relaxed">
                    {settings?.language === 'sw' ? (
                      <>
                        Habari ya leo, <span className="font-bold text-gray-800 dark:text-gray-200">{safeUserDisplayName}</span>!<br />
                        Muda wako wa sasa hivi haujarekodiwa leo kwenye mahudhurio.<br />
                        <span className="font-bold text-red-500 mt-2 block">KUMBUKA: Usiposaini utaonekana haupo kazini leo!</span>
                      </>
                    ) : (
                      <>
                        Good day, <span className="font-bold text-gray-800 dark:text-gray-200">{safeUserDisplayName}</span>!<br />
                        You have not registered your attendance for today.<br />
                        <span className="font-bold text-red-500 mt-2 block">NOTE: If you don't sign in, you will be marked as absent today!</span>
                      </>
                    )}
                  </p>
                  
                  <div className="flex flex-col space-y-3">
                    <button
                      onClick={() => {
                        const newRec: AttendanceRecord = {
                          id: Math.random().toString(36).substr(2, 9),
                          userId: user.id,
                          employeeName: safeUserDisplayName,
                          date: todayStr,
                          signInTime: new Date().toISOString(),
                          status: 'PRESENT'
                        };
                        addAttendanceRecord(newRec);
                      }}
                      className="w-full bg-[#007AFF] hover:bg-blue-600 dark:bg-blue-600 dark:hover:bg-blue-500 text-white font-bold py-4 px-6 rounded-2xl transition active:scale-98 shadow-md flex items-center justify-center space-x-2"
                    >
                      <span>{settings?.language === 'sw' ? 'Saini Kuingia Sasa (Clock In)' : 'Sign In Now (Clock In)'}</span>
                    </button>
                    
                    <button
                      onClick={() => setDismissedSignIn(true)}
                      className="w-full text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 font-medium py-2 text-sm transition"
                    >
                      {settings?.language === 'sw' ? 'Nitasaini Baadae' : 'Sign in Later'}
                    </button>
                  </div>
                </div>
              </div>
            );
          }
          return null;
        })()}

        {/* Global Branch Creation & Management Modal */}
        <BranchModal isOpen={isBranchModalOpen} onClose={closeBranchModal} />

        {/* Global Subscription Payment Modal (Mounted at Root Level - 100% Above Everything) */}
        <SubscriptionPaymentModal
          isOpen={isSubscriptionModalOpen}
          onClose={() => {
            setPendingSubscriptionPlan(undefined);
            closeSubscriptionModal();
          }}
          defaultPlan={pendingSubscriptionPlan}
        />
        {/* Background Automatic Google Drive Backup Scheduler (Vendor Only, Active Token Only) */}
        <GoogleDriveAutoBackupRunner />
      </div>
    </LicenseGate>
  );
};

const App: React.FC = () => {
  return (<StoreProvider><AppContent /></StoreProvider>);
};

export default App;
