
import React, { useRef } from 'react';
import { LayoutDashboard, ShoppingCart, Package, Users, History, LogOut, BrainCircuit, ChevronLeft, ChevronRight, Settings, Trophy, Wallet, TrendingUp, ScrollText, RotateCcw, Crown, Clock, KeyRound, X, Download, Mail, ChevronUp, ChevronDown, Truck, ClipboardList, Grid, RotateCcw as RotateIcon, Moon, Sun, Workflow, ChefHat, Banknote, Calendar, Sliders, Pill, ShieldCheck, Globe, Building2 } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { Permission } from '../types';
import {
  getEffectiveBusinessType,
  getAllowedModulesForBusinessType,
  isModuleAllowedForBusinessType,
  getBusinessModuleLabel
} from '../utils/businessModules';

interface SidebarProps {
  activePage: string;
  setActivePage: (page: string) => void;
  isCollapsed: boolean;
  toggleCollapse: () => void;
  isMobileOpen: boolean;
  closeMobileMenu: () => void;
}

interface MenuItem {
    id: string;
    label: string;
    icon: React.ElementType;
    requiredPermission?: Permission;
    colorClass: string;
}

const Sidebar: React.FC<SidebarProps> = ({ activePage, setActivePage, isCollapsed, toggleCollapse, isMobileOpen, closeMobileMenu }) => {
  const { user, logout, settings, updateSettings, daysRemaining, exportSystemData, t, openSubscriptionModal } = useStore();
  const menuRef = useRef<HTMLDivElement>(null);

  const baseMenuItems: MenuItem[] = [
    { id: 'pos', label: 'POS Terminal', icon: ShoppingCart, requiredPermission: 'process_sale', colorClass: 'bg-primary shadow-primary/20' }, 
    { id: 'pending-bills', label: 'Pending Bills', icon: Clock, requiredPermission: 'process_sale', colorClass: 'bg-amber-500 shadow-amber-500/20' },
    { id: 'debts', label: 'Debt Module', icon: Wallet, requiredPermission: 'view_reports', colorClass: 'bg-red-500 shadow-red-500/20' },
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, requiredPermission: 'view_dashboard', colorClass: 'bg-[#5856D6] shadow-[#5856D6]/20' }, 
    { id: 'performance', label: 'Performance', icon: Trophy, requiredPermission: 'view_performance', colorClass: 'bg-[#FF9500] shadow-[#FF9500]/20' }, 
    { id: 'profit', label: 'Profit Analysis', icon: TrendingUp, requiredPermission: 'view_profit', colorClass: 'bg-[#00C7BE] shadow-[#00C7BE]/20' }, 
    { id: 'inventory', label: 'Inventory', icon: Package, requiredPermission: 'manage_inventory', colorClass: 'bg-[#34C759] shadow-[#34C759]/20' }, 
    { id: 'batches', label: 'Batch Control', icon: Pill, requiredPermission: 'manage_batches', colorClass: 'bg-teal-600 shadow-teal-600/20' },
    { id: 'stock-lifecycle', label: 'Stock Lifecycle', icon: Workflow, requiredPermission: 'view_stock_lifecycle', colorClass: 'bg-[#32ADE6] shadow-[#32ADE6]/20' }, 
    { id: 'suppliers', label: 'Suppliers', icon: Truck, requiredPermission: 'manage_suppliers', colorClass: 'bg-[#5AC8FA] shadow-[#5AC8FA]/20' },
    { id: 'purchase-orders', label: 'Purchase Orders', icon: ClipboardList, requiredPermission: 'manage_purchase_orders', colorClass: 'bg-[#007AFF] shadow-[#007AFF]/20' },
    { id: 'returns', label: 'Returns', icon: RotateCcw, requiredPermission: 'manage_returns', colorClass: 'bg-[#FF3B30] shadow-[#FF3B30]/20' },
    { id: 'stock-adjustment', label: 'Stock Adjustment', icon: Sliders, requiredPermission: 'manage_stock_adjustment', colorClass: 'bg-rose-500 shadow-rose-500/20' },
    { id: 'return-purchase-orders', label: 'PO Returns', icon: RotateIcon, requiredPermission: 'manage_return_purchase_orders', colorClass: 'bg-[#E91E63] shadow-[#E91E63]/20' },
    { id: 'expenses', label: 'Expenses', icon: Wallet, requiredPermission: 'manage_expenses', colorClass: 'bg-[#FF2D55] shadow-[#FF2D55]/20' },
    { id: 'customers', label: 'Customers', icon: Users, requiredPermission: 'manage_customers', colorClass: 'bg-[#FF9F0A] shadow-[#FF9F0A]/20' }, 
    { id: 'sales', label: 'Sales Reports', icon: History, requiredPermission: 'view_reports', colorClass: 'bg-[#AF52DE] shadow-[#AF52DE]/20' }, 
    { id: 'email-reports', label: 'Email Reports', icon: Mail, requiredPermission: 'view_reports', colorClass: 'bg-[#007AFF] shadow-[#007AFF]/20' },
    { id: 'logs', label: 'Activity Logs', icon: ScrollText, requiredPermission: 'view_logs', colorClass: 'bg-[#5AC8FA] shadow-[#5AC8FA]/20' },
    { id: 'users', label: 'User Management', icon: Users, requiredPermission: 'manage_users', colorClass: 'bg-[#8E8E93] shadow-[#8E8E93]/20' }, 
    { id: 'branches', label: 'Branches', icon: Building2, requiredPermission: 'manage_settings', colorClass: 'bg-teal-600 shadow-teal-600/20' },
    { id: 'payroll', label: 'Payroll Module', icon: Banknote, requiredPermission: 'manage_payroll', colorClass: 'bg-emerald-600 shadow-emerald-600/20' }, 
    { id: 'attendance', label: 'Attendance Logs', icon: Calendar, requiredPermission: 'manage_attendance', colorClass: 'bg-amber-600 shadow-amber-600/20' }, 
    { id: 'vendor', label: 'Vendor Portal', icon: ShieldCheck, requiredPermission: 'manage_vendor', colorClass: 'bg-indigo-600 shadow-indigo-600/20' },
    { id: 'settings', label: 'Settings', icon: Settings, requiredPermission: 'manage_settings', colorClass: 'bg-gray-700 shadow-gray-700/20' }, 
  ];

  const effectiveBusinessType = getEffectiveBusinessType(user, settings);
  const isVendorAccount = user?.role === 'VENDOR' || user?.username === 'vendor';

  const rawMenuItems: MenuItem[] = [
    ...(settings.enableMainMenu ? [{ id: 'home', label: 'Main Menu', icon: Grid, colorClass: 'bg-indigo-500 shadow-indigo-500/20' } as MenuItem] : []),
    ...(effectiveBusinessType === 'RESTAURANT' ? [{ id: 'kitchen', label: 'Kitchen Management', icon: ChefHat, requiredPermission: 'manage_kitchen' as Permission, colorClass: 'bg-orange-500 shadow-orange-500/20' } as MenuItem] : []),
    ...baseMenuItems
  ];

  const allowedOrder = getAllowedModulesForBusinessType(effectiveBusinessType);
  const menuItems: MenuItem[] = rawMenuItems
    .filter(item => isModuleAllowedForBusinessType(item.id, effectiveBusinessType, isVendorAccount))
    .sort((a, b) => {
      const idxA = allowedOrder.indexOf(a.id);
      const idxB = allowedOrder.indexOf(b.id);
      if (idxA === -1 && idxB === -1) return 0;
      if (idxA === -1) return 1;
      if (idxB === -1) return -1;
      return idxA - idxB;
    });

  const isPro = settings.license.type === 'PRO' || isVendorAccount;
  const isGrid = settings.gridMenuMode && !isCollapsed;

  const scrollMenu = (direction: 'up' | 'down') => {
      if (menuRef.current) {
          const amount = 100;
          menuRef.current.scrollBy({ top: direction === 'up' ? -amount : amount, behavior: 'smooth' });
      }
  };

  const toggleDarkMode = () => {
    updateSettings({ ...settings, darkMode: !settings.darkMode });
  };

  return (
    <div 
        className={`fixed left-0 top-0 h-screen z-50 flex flex-col transition-all duration-300 cubic-bezier(0.25, 0.1, 0.25, 1) ${isMobileOpen ? 'translate-x-0 w-72' : '-translate-x-full'} lg:translate-x-0 ${isCollapsed ? 'lg:w-20' : 'lg:w-64 xl:w-72'} border-r-[3px] border-transparent box-border text-white`}
        style={{ background: 'linear-gradient(#0F172A, #0F172A) padding-box, linear-gradient(to bottom, #F97316, #FBBF24) border-box' }}
    >
      <button onClick={closeMobileMenu} className="absolute right-4 top-4 text-gray-400 hover:text-white lg:hidden"><X size={24} /></button>
      <button onClick={toggleCollapse} className="hidden lg:flex absolute -right-3 top-9 bg-gray-800 border border-gray-700 rounded-full p-1.5 shadow-md text-gray-400 hover:text-white z-50 hover:scale-110 active:scale-95 transition-all duration-200">
        {isCollapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
      </button>

      <div className={`pt-4 xl:pt-6 pb-2 transition-all duration-300 ${isCollapsed ? 'px-2 flex flex-col items-center' : 'px-4 xl:px-6'}`}>
        <div className={`flex items-center ${isCollapsed ? 'justify-center mb-3' : 'space-x-3 mb-4 xl:mb-6'}`}>
            <div className="w-9 h-9 xl:w-10 xl:h-10 bg-white/10 rounded-xl flex items-center justify-center shadow-lg shrink-0 overflow-hidden backdrop-blur-sm border border-white/10" onClick={() => settings.enableMainMenu && setActivePage('home')} style={{ cursor: settings.enableMainMenu ? 'pointer' : 'default' }}>
                {settings.logoUrl ? <img src={settings.logoUrl} alt="Logo" className="w-full h-full object-cover" /> : <BrainCircuit className="w-5 h-5 xl:w-6 xl:h-6 text-primary" />}
            </div>
            <span className={`text-xl xl:text-2xl font-bold tracking-tight text-white transition-all duration-200 truncate ${isCollapsed ? 'lg:opacity-0 lg:w-0 lg:hidden' : 'opacity-100'}`}>
              {isVendorAccount ? 'NEXUS POS' : (user?.businessName || settings.storeName || 'Nexus')}
            </span>
        </div>
        {!isCollapsed && (
            <div className={`mb-3 xl:mb-4 px-3 py-1.5 xl:py-2 rounded-lg border flex items-center space-x-2 ${isPro ? 'bg-gradient-to-r from-purple-500/20 to-pink-500/20 border-purple-500/30' : 'bg-orange-500/10 border-orange-500/20'}`}>
                {isPro ? <Crown className="w-4 h-4 text-purple-400" /> : <Clock className="w-4 h-4 text-orange-400" />}
                <div className="flex-1 min-w-0">
                    <p className={`text-xs font-bold uppercase ${isPro ? 'text-purple-400' : 'text-orange-400'}`}>
                        {user?.role === 'VENDOR' ? (settings.language === 'sw' ? 'Ufikiaji wa Muuzaji' : 'Vendor Access') : t(isPro ? 'Pro Version' : 'Trial Version')}
                    </p>
                    {!isPro && <p className="text-[10px] text-gray-400">{daysRemaining} {t('days remaining')}</p>}
                </div>
            </div>
        )}
        <div className={`px-2 mb-1.5 text-xs font-bold text-gray-500 uppercase tracking-widest transition-opacity duration-200 ${isCollapsed ? 'lg:opacity-0 lg:hidden' : 'opacity-100'}`}>{t('Main Menu')}</div>
      </div>

      <button onClick={() => scrollMenu('up')} className="w-full flex items-center justify-center py-1 text-gray-500 hover:text-white hover:bg-white/5 transition-colors"><ChevronUp size={16} /></button>
      <div ref={menuRef} className={`flex-1 px-3 overflow-y-auto py-2 ${isGrid ? 'grid grid-cols-2 gap-2 content-start' : 'space-y-1.5'}`}>
        {menuItems.map((item) => {
          if (item.id === 'vendor') {
            if (!isVendorAccount) return null;
          } else {
            if (isVendorAccount) return null;
            if (user && item.requiredPermission && !user.permissions.includes(item.requiredPermission)) {
              return null;
            }
          }
          const isActive = activePage === item.id;
          const labelText = getBusinessModuleLabel(
            item.id,
            effectiveBusinessType,
            settings.language || 'sw',
            t(item.label)
          );

          return (
            <button key={item.id} onClick={() => { setActivePage(item.id); closeMobileMenu(); }} className={`group w-full flex ${isGrid ? 'flex-col justify-center text-center p-2 h-24' : `items-center ${isCollapsed ? 'lg:justify-center lg:px-0 justify-start px-3' : 'space-x-3 px-3'} py-2.5`} rounded-xl transition-all duration-200 ease-out ${isActive ? 'bg-[#1E293B] shadow-lg ring-1 ring-white/10' : 'hover:bg-white/5 active:bg-white/10'} active:scale-[0.97]`} title={isCollapsed ? labelText : ''}>
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center shadow-sm transition-transform duration-300 ${item.colorClass} ${isActive ? 'scale-105' : 'group-hover:scale-105'} ${isGrid ? 'mb-2' : ''}`}><item.icon className="w-4.5 h-4.5 text-white" strokeWidth={2.5} /></div>
              <span className={`font-medium transition-all duration-200 ${isGrid ? 'text-xs whitespace-normal leading-tight' : 'text-[16px] whitespace-nowrap'} ${!isGrid && isCollapsed ? 'lg:opacity-0 lg:w-0 lg:overflow-hidden lg:hidden' : 'opacity-100'} ${isActive ? 'text-text-primary' : 'text-gray-400 group-hover:text-white'}`} style={isActive ? { color: settings.accentColor } : {}}>{labelText}</span>
              {!isGrid && isActive && (!isCollapsed || isMobileOpen) && <div className="ml-auto w-1.5 h-1.5 rounded-full bg-primary shadow-[0_0_10px_rgba(255,255,255,0.3)]"></div>}
            </button>
          );
        })}
      </div>
      <button onClick={() => scrollMenu('down')} className="w-full flex items-center justify-center py-1 text-gray-500 hover:text-white hover:bg-white/5 transition-colors"><ChevronDown size={16} /></button>

      <div className={`px-3 py-3 xl:py-4 border-t border-gray-800 bg-[#0F172A] transition-all duration-300 ${isCollapsed ? 'lg:px-2' : ''}`}>
        <div className={`bg-[#1E293B] p-3 rounded-2xl shadow-lg border border-gray-800 transition-all ${isCollapsed ? 'lg:p-2 lg:flex-col lg:items-center' : ''}`}>
            {/* Subscription Status Card (Hidden for Platform Vendor) */}
            {!isVendorAccount && (
            <button
                type="button"
                onClick={openSubscriptionModal}
                className={`w-full flex items-center justify-between p-2 mb-2 rounded-xl bg-gradient-to-r from-amber-500/15 to-orange-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25 transition-all text-left ${isCollapsed ? 'lg:justify-center lg:p-2' : ''}`}
                title={settings.language === 'sw' ? 'Lipia Kifurushi cha Mfumo kwa Simu (M-Pesa / Tigo)' : 'Pay System Subscription via Mobile Money'}
            >
                <div className="flex items-center space-x-2">
                    <Crown className="w-4 h-4 text-amber-400 shrink-0" />
                    {!isCollapsed && (
                        <div>
                            <p className="text-[11px] font-bold text-white leading-none">
                                {settings.language === 'sw'
                                  ? (settings.subscription?.status === 'ACTIVE' ? 'Kifurushi Hai' : 'Kifurushi')
                                  : (settings.subscription?.status === 'ACTIVE' ? 'Active Plan' : 'Subscription')}
                            </p>
                            <p className="text-[9px] text-amber-300/80 mt-0.5">
                                {settings.language === 'sw' ? `${daysRemaining} siku zimebaki` : `${daysRemaining} days left`}
                            </p>
                        </div>
                    )}
                </div>
                {!isCollapsed && (
                    <span className="text-[9px] font-extrabold bg-amber-500 text-black px-1.5 py-0.5 rounded-full uppercase">
                        {settings.language === 'sw' ? 'Lipia' : 'Pay'}
                    </span>
                )}
            </button>
            )}

            {/* Quick Link to NEXUS POS Landing / Tovuti Kuu */}
            <button 
                onClick={() => {
                  setActivePage('landing');
                  closeMobileMenu();
                }}
                className={`w-full flex items-center justify-center space-x-2 py-2 mb-2 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400 hover:bg-blue-500/20 hover:text-white transition-all active:scale-95 ${isCollapsed ? 'lg:w-8 lg:h-8 lg:p-0' : ''}`}
                title={settings.language === 'sw' ? 'Tazama Tovuti Kuu ya NEXUS POS' : 'View NEXUS POS Website Home'}
            >
                <Globe className="w-4 h-4 text-blue-400" />
                {!isCollapsed && <span className="text-[10px] font-bold uppercase tracking-wider">{settings.language === 'sw' ? 'Tovuti ya NEXUS POS' : 'NEXUS POS Home'}</span>}
            </button>

            {/* Quick Dark Mode Toggle */}
            <button 
                onClick={toggleDarkMode}
                className={`w-full flex items-center justify-center space-x-2 py-2 mb-3 rounded-lg border border-white/5 hover:bg-white/5 transition-all active:scale-95 ${isCollapsed ? 'lg:w-8 lg:h-8 lg:p-0' : ''}`}
                title={settings.darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            >
                {settings.darkMode ? <Sun className="w-4 h-4 text-yellow-400" /> : <Moon className="w-4 h-4 text-blue-400" />}
                {!isCollapsed && <span className="text-[10px] font-bold uppercase">{settings.darkMode ? 'Light Mode' : 'Dark Mode'}</span>}
            </button>

            <div className={`flex items-center space-x-3 mb-3 ${isCollapsed ? 'lg:space-x-0 lg:mb-2 lg:justify-center' : ''}`}>
                {user?.profileImage ? (
                    <img src={user.profileImage} alt={user.name} className="w-10 h-10 rounded-full object-cover shrink-0 border border-gray-600 shadow-sm" />
                ) : (
                    <div className="w-10 h-10 rounded-full bg-gray-700 flex items-center justify-center text-sm font-bold text-white shrink-0 border border-gray-600 shadow-sm">{user?.name.charAt(0).toUpperCase()}</div>
                )}
                <div className={`overflow-hidden transition-all duration-200 ${isCollapsed ? 'lg:w-0 lg:opacity-0 lg:hidden' : 'w-auto opacity-100'}`}><p className="text-sm font-bold text-white truncate">{user?.name}</p><p className="text-xs text-gray-400 truncate capitalize">{user?.role.toLowerCase()}</p></div>
            </div>
            <div className={`grid gap-2 ${isCollapsed ? 'grid-cols-1' : 'grid-cols-2'}`}>
                <button onClick={() => exportSystemData()} className={`flex items-center justify-center bg-blue-600 hover:bg-blue-500 text-white py-2 rounded-lg transition-all duration-200 active:scale-95 ${isCollapsed ? 'w-8 h-8 p-0' : 'space-x-1'}`} title="Backup Data"><Download className="w-4 h-4" />{!isCollapsed && <span className="text-[10px] font-bold uppercase">{t('Backup')}</span>}</button>
                <button onClick={() => logout()} className={`flex items-center justify-center bg-gray-800 hover:bg-red-900/30 hover:text-red-400 text-gray-400 py-2 rounded-lg transition-all duration-200 active:scale-95 ${isCollapsed ? 'w-8 h-8 p-0' : 'space-x-1'}`} title="Sign Out"><LogOut className="w-4 h-4" />{!isCollapsed && <span className="text-[10px] font-bold uppercase">{t('Logout')}</span>}</button>
            </div>
        </div>
      </div>
    </div>
  );
};

export default Sidebar;
