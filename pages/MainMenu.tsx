
import React, { useState } from 'react';
import { useStore } from '../context/StoreContext';
import { 
  LayoutDashboard, ShoppingCart, Package, Users, History, 
  Wallet, TrendingUp, ScrollText, RotateCcw, Settings, 
  KeyRound, Mail, Truck, ClipboardList, Trophy, Grid, RotateCcw as RotateIcon,
  Workflow, ShieldCheck, Clock, Calendar, Building2, ChefHat, Pill, Banknote, Sliders
} from 'lucide-react';
import {
  getEffectiveBusinessType,
  getAllowedModulesForBusinessType,
  isModuleAllowedForBusinessType,
  getBusinessModuleLabel
} from '../utils/businessModules';
import { validateStrongPassword } from '../utils/passwordPolicy';
import { PasswordRequirements } from '../components/PasswordRequirements';

interface MainMenuProps {
  setActivePage: (page: string) => void;
}

const MainMenu: React.FC<MainMenuProps> = ({ setActivePage }) => {
  const { user, updateUser, showAlert, t, settings, logout } = useStore();
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);

  const effectiveBusinessType = getEffectiveBusinessType(user, settings);
  const isVendorAccount = user?.role === 'VENDOR' || user?.username === 'vendor';

  const rawMenuItems = [
    { id: 'pos', label: 'POS Terminal', icon: ShoppingCart, color: 'bg-[#00C292]', permission: 'process_sale' },
    { id: 'kitchen', label: 'Kitchen Management', icon: ChefHat, color: 'bg-orange-500', permission: 'manage_kitchen' },
    { id: 'pending-bills', label: 'Pending Bills', icon: Clock, color: 'bg-[#F59E0B]', permission: 'process_sale' },
    { id: 'debts', label: 'Debt Module', icon: Wallet, color: 'bg-red-500', permission: 'view_reports' },
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, color: 'bg-[#663399]', permission: 'view_dashboard' }, 
    { id: 'performance', label: 'Performance', icon: Trophy, color: 'bg-[#00C292]', permission: 'view_performance' }, 
    { id: 'profit', label: 'Profit Analysis', icon: TrendingUp, color: 'bg-[#CDDC39] text-gray-800', permission: 'view_profit' }, 
    { id: 'inventory', label: 'Inventory', icon: Package, color: 'bg-[#00C292]', permission: 'manage_inventory' }, 
    { id: 'batches', label: 'Batch Control', icon: Pill, color: 'bg-teal-600', permission: 'manage_batches' },
    { id: 'stock-lifecycle', label: 'Stock Lifecycle', icon: Workflow, color: 'bg-[#32ADE6]', permission: 'view_stock_lifecycle' },
    { id: 'stock-adjustment', label: 'Stock Adjustment', icon: Sliders, color: 'bg-rose-500', permission: 'manage_stock_adjustment' },
    { id: 'expenses', label: 'Expenses', icon: Wallet, color: 'bg-[#663399]', permission: 'manage_expenses' }, 
    { id: 'customers', label: 'Customers', icon: Users, color: 'bg-[#00C292]', permission: 'manage_customers' }, 
    { id: 'sales', label: 'Sales Reports', icon: History, color: 'bg-[#663399]', permission: 'view_reports' }, 
    { id: 'email-reports', label: 'Email Reports', icon: Mail, color: 'bg-[#E91E63]', permission: 'view_reports' }, 
    { id: 'logs', label: 'Activity Logs', icon: ScrollText, color: 'bg-[#4CAF50]', permission: 'view_logs' }, 
    { id: 'branches', label: 'Branches', icon: Building2, color: 'bg-teal-600', permission: 'manage_settings' },
    { id: 'payroll', label: 'Payroll Module', icon: Banknote, color: 'bg-emerald-600', permission: 'manage_payroll' },
    { id: 'attendance', label: 'Attendance Logs', icon: Calendar, color: 'bg-[#059669]', permission: 'manage_attendance' },
    { id: 'settings', label: 'Settings', icon: Settings, color: 'bg-[#0277BD]', permission: 'manage_settings' }, 
    { id: 'suppliers', label: 'Suppliers', icon: Truck, color: 'bg-[#D3D3D3] text-gray-800', permission: 'manage_suppliers' }, 
    { id: 'purchase-orders', label: 'Purchase Orders', icon: ClipboardList, color: 'bg-[#E91E63]', permission: 'manage_purchase_orders' }, 
    { id: 'returns', label: 'Returns', icon: RotateCcw, color: 'bg-[#E91E63]', permission: 'manage_returns' }, 
    { id: 'return-purchase-orders', label: 'PO Returns', icon: RotateIcon, color: 'bg-[#CDDC39] text-gray-800', permission: 'manage_return_purchase_orders' }, 
    { id: 'users', label: 'User Management', icon: Users, color: 'bg-[#CDDC39] text-gray-800', permission: 'manage_users' }, 
    { id: 'vendor', label: 'Vendor Portal', icon: ShieldCheck, color: 'bg-indigo-600', permission: 'manage_vendor' },
  ];

  const allowedOrder = getAllowedModulesForBusinessType(effectiveBusinessType);
  const menuItems = rawMenuItems
    .filter(item => isModuleAllowedForBusinessType(item.id, effectiveBusinessType, isVendorAccount))
    .sort((a, b) => {
      const idxA = allowedOrder.indexOf(a.id);
      const idxB = allowedOrder.indexOf(b.id);
      if (idxA === -1 && idxB === -1) return 0;
      if (idxA === -1) return 1;
      if (idxB === -1) return -1;
      return idxA - idxB;
    });

  const getRoleDisplay = () => {
    if (!user?.role) return 'STAFF';
    const isSwahili = settings.language === 'sw';
    switch (user.role) {
      case 'ADMIN':
        return isSwahili ? 'Msimamizi' : 'Admin';
      case 'CASHIER':
        return isSwahili ? 'Mweka Hazina' : 'Cashier';
      case 'STAFF':
        return isSwahili ? 'Mhudumu' : 'Staff';
      case 'KITCHEN':
        return isSwahili ? 'Jikoni' : 'Kitchen';
      case 'VENDOR':
        return isSwahili ? 'Muuzaji' : 'Vendor';
      default:
        return String(user.role).replace(/_/g, ' ');
    }
  };

  const currentDate = new Date().toLocaleDateString(settings.language === 'sw' ? 'sw-TZ' : 'en-US', { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' });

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
      setError(isSwahili ? 'Nenola siri jipya halilingani!' : 'New passwords do not match!');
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

  return (
    <div className="flex flex-col h-full bg-[#F5F5F7] dark:bg-slate-900 transition-colors">
      <div className="bg-[#1A237E] dark:bg-slate-950 text-white p-4 flex justify-between items-center shadow-md rounded-t-[2.5rem] md:rounded-none">
          <div className="flex items-center space-x-4">
              <div className="flex items-center space-x-2">
                  {settings.logoUrl ? <img src={settings.logoUrl} alt="Logo" className="h-8 w-8 object-contain bg-white rounded-full p-0.5" /> : <div className="h-8 w-8 bg-white rounded-full flex items-center justify-center text-[#1A237E] font-bold">{settings.storeName.charAt(0)}</div>}
                  <span className="font-bold text-lg tracking-wide">{settings.storeName}</span>
              </div>
              <div className="h-6 w-px bg-white/30 mx-2"></div>
              <span className="text-sm text-white/80 font-medium">{currentDate}</span>
          </div>
          <div className="flex items-center text-xs font-medium tracking-wide space-x-4">
              <span className="uppercase hidden md:inline font-semibold px-2 py-0.5 rounded bg-white/10 text-white/95">{getRoleDisplay()}</span><span className="text-white/40 hidden md:inline">|</span><span className="uppercase font-semibold">{user?.name}</span><span className="text-white/40 hidden md:inline">|</span><button onClick={() => setIsChangePasswordOpen(true)} className="hover:text-white/80 transition-colors cursor-pointer">{settings.language === 'sw' ? 'Badilisha Neno la Siri' : 'Change Password'}</button><span className="text-white/40 hidden md:inline">|</span><span onClick={() => logout()} className="uppercase text-yellow-400 font-semibold cursor-pointer hover:underline">Logout</span>
          </div>
      </div>
      <div className="px-3 sm:px-4 md:px-5 py-4 overflow-y-auto flex-1 w-full">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {menuItems.map((item) => {
            if (item.id === 'vendor') {
              if (!isVendorAccount) return null;
            } else {
              if (isVendorAccount) return null;
              if (user && item.permission && !user.permissions.includes(item.permission as any)) {
                return null;
              }
            }
            
            const labelText = getBusinessModuleLabel(
              item.id,
              effectiveBusinessType,
              settings.language || 'sw',
              t(item.label)
            );

            return (
              <button key={item.id} onClick={() => setActivePage(item.id)} className={`${item.color} p-4 rounded-md shadow-sm hover:shadow-md transition-all duration-200 flex items-center min-h-[80px] text-left group relative overflow-hidden`}>
                <div className="flex items-center space-x-3 relative z-10 w-full"><span className={`font-semibold text-sm tracking-wide ${item.color.includes('text-gray-800') ? 'text-gray-900' : 'text-white'}`}>{labelText}</span></div>
                <div className="absolute inset-0 bg-black/5 opacity-0 group-hover:opacity-100 transition-opacity"></div>
              </button>
            );
          })}
        </div>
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
                      id="showPasswords"
                      checked={showPasswords}
                      onChange={() => setShowPasswords(!showPasswords)}
                      className="rounded text-indigo-600 focus:ring-indigo-500 dark:border-slate-800/80 dark:bg-slate-800/80"
                    />
                    <label htmlFor="showPasswords" className="text-xs font-semibold text-gray-400 dark:text-gray-500 select-none cursor-pointer">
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
    </div>
  );
};

export default MainMenu;
