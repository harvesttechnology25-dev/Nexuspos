
import React, { useState } from 'react';
import { useStore } from '../context/StoreContext';
import { User, UserRole, Permission } from '../types';
import { Plus, Edit, Trash2, Shield, Check, X, User as UserIcon, Lock, KeyRound, Store, MapPin, Building2 } from 'lucide-react';
import { BusinessType } from '../types';
import { DEFAULT_PASSWORD } from '../constants';
import {
  getEffectiveBusinessType,
  isPermissionAllowedForBusinessType
} from '../utils/businessModules';

const ALL_BUSINESS_TYPES: BusinessType[] = [
  'RETAIL',
  'PHARMACY',
  'RESTAURANT',
  'STATIONERY',
  'CAR_WASH',
  'MICROFINANCE'
];

const getBusinessTypeLabel = (type: BusinessType, lang?: string): string => {
  const isSw = lang === 'sw';
  switch (type) {
    case 'RETAIL': return isSw ? 'Duka la Rejareja (Retail)' : 'Retail';
    case 'PHARMACY': return isSw ? 'Duka la Dawa (Pharmacy)' : 'Pharmacy';
    case 'RESTAURANT': return isSw ? 'Mgahawa (Restaurant)' : 'Restaurant';
    case 'STATIONERY': return 'Stationery';
    case 'CAR_WASH': return 'Car Wash';
    case 'MICROFINANCE': return isSw ? 'Mikopo (Microfinance)' : 'Microfinance';
    default: return type;
  }
};

const UserManagement: React.FC = () => {
  const {
    users, user: currentUser, addUser, updateUser, deleteUser, resetPassword,
    settings, showConfirm, showAlert,
    branches, accessibleBranches, isBranchRestricted, activeBranchId
  } = useStore();
  const effectiveBusinessType = getEffectiveBusinessType(currentUser, settings);
  const isVendor = currentUser?.role === UserRole.VENDOR || currentUser?.username === 'vendor';
  const isMicrofinance = effectiveBusinessType === 'MICROFINANCE';
  const isSw = settings.language === 'sw';

  const assignableBranches = isBranchRestricted ? accessibleBranches : branches;

  const ownerAllowedTypes: BusinessType[] = isVendor
    ? ALL_BUSINESS_TYPES
    : (currentUser?.allowedBusinessTypes && currentUser.allowedBusinessTypes.length > 0
        ? currentUser.allowedBusinessTypes.filter((t): t is BusinessType => ALL_BUSINESS_TYPES.includes(t))
        : [effectiveBusinessType]);
  const scopedAllowedTypes: BusinessType[] = ownerAllowedTypes.length > 0 ? ownerAllowedTypes : [effectiveBusinessType];

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [filterBusinessType, setFilterBusinessType] = useState<BusinessType | 'ALL'>(
    isVendor ? 'ALL' : scopedAllowedTypes[0]
  );
  const [filterBranchId, setFilterBranchId] = useState<string>('ALL');

  // Guarantee non-vendor business owners can never view "ALL" or another business type
  const activeFilterBusinessType: BusinessType | 'ALL' = isVendor
    ? filterBusinessType
    : (filterBusinessType !== 'ALL' && scopedAllowedTypes.includes(filterBusinessType)
        ? filterBusinessType
        : scopedAllowedTypes[0]);
  
  // Form State
  const [formData, setFormData] = useState<Partial<User>>({});

  const openModal = (u?: User) => {
    if (u) {
        setEditingUser(u);
        const existingBranchIds = Array.isArray(u.allowedBranchIds) && u.allowedBranchIds.length > 0
          ? u.allowedBranchIds
          : (u.branchId ? [u.branchId] : []);
        setFormData({
            ...u,
            allowedBranchIds: existingBranchIds,
            allowedBusinessTypes: isVendor
              ? (u.allowedBusinessTypes && u.allowedBusinessTypes.length > 0 ? u.allowedBusinessTypes : [effectiveBusinessType])
              : scopedAllowedTypes
        });
    } else {
        setEditingUser(null);
        const defaultBranch = assignableBranches.find(b => b.id === activeBranchId) || assignableBranches[0];
        setFormData({ 
            username: '', 
            name: '', 
            role: UserRole.STAFF, 
            permissions: [],
            allowedBranchIds: defaultBranch ? [defaultBranch.id] : [],
            branchId: defaultBranch?.id,
            branchName: defaultBranch?.name,
            allowedBusinessTypes: isVendor
              ? [effectiveBusinessType]
              : [activeFilterBusinessType as BusinessType]
        });
    }
    setIsModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
      e.preventDefault();
      
      let finalUsername = formData.username;
      if (formData.role === UserRole.CAR_WASH_STAFF && !finalUsername) {
          finalUsername = `washer_${Math.random().toString(36).substr(2, 6)}`;
      }
      
      let finalAllowed: BusinessType[];
      if (isVendor) {
          finalAllowed = (formData.allowedBusinessTypes && formData.allowedBusinessTypes.length > 0)
            ? formData.allowedBusinessTypes
            : [effectiveBusinessType];
      } else {
          const requested = (formData.allowedBusinessTypes || []).filter(t => scopedAllowedTypes.includes(t));
          finalAllowed = requested.length > 0 ? requested : [activeFilterBusinessType as BusinessType];
      }

      const validAssignableIds = new Set(assignableBranches.map(b => b.id));
      let selectedBranchIds = (formData.allowedBranchIds || []).filter(id => validAssignableIds.has(id));
      if (isBranchRestricted && selectedBranchIds.length === 0 && assignableBranches[0]) {
          selectedBranchIds = [assignableBranches[0].id];
      }
      const primaryBranch = selectedBranchIds.length > 0
        ? assignableBranches.find(b => b.id === selectedBranchIds[0])
        : undefined;
          
      const userData = {
          ...formData,
          username: finalUsername,
          id: editingUser ? editingUser.id : Math.random().toString(36).substr(2, 9),
          allowedBusinessTypes: finalAllowed,
          allowedBranchIds: selectedBranchIds.length > 0 ? selectedBranchIds : undefined,
          branchId: primaryBranch?.id,
          branchName: primaryBranch?.name
      } as User;

      if (editingUser) {
          updateUser(userData);
      } else {
          addUser(userData);
      }
      setIsModalOpen(false);
  };

  const handleResetPassword = (user: User) => {
      const title = settings.language === 'sw' ? 'Weka Upya Nywila' : 'Reset Password';
      const msg = settings.language === 'sw'
          ? `Je, una uhakika unataka kuweka upya nywila ya mtumiaji "${user.username}"?`
          : `Are you sure you want to reset password for ${user.username}?`;
      
      showConfirm(title, msg, () => {
          resetPassword(user.id);
          const feedbackTitle = settings.language === 'sw' ? 'Mabadiliko Yamefanikiwa' : 'Password Reset Done';
          const feedbackMessage = settings.language === 'sw'
              ? `Nywila imewekwa kuwa '${DEFAULT_PASSWORD}'. Mtumiaji atalazimika kuibadilisha atakapoingia tena.`
              : `Password reset to '${DEFAULT_PASSWORD}'. User will be forced to change it on next login.`;
          showAlert(feedbackTitle, feedbackMessage);
      }, settings.language === 'sw' ? 'Ndio, Reset' : 'Yes, Reset', settings.language === 'sw' ? 'Ghairi' : 'Cancel');
  };

  const toggleBusinessType = (type: BusinessType) => {
      if (!isVendor && scopedAllowedTypes.length <= 1) return;
      if (!isVendor && !scopedAllowedTypes.includes(type)) return;
      const current = formData.allowedBusinessTypes || [];
      if (current.includes(type)) {
          const next = current.filter(t => t !== type);
          if (!isVendor && next.length === 0) return;
          setFormData({ ...formData, allowedBusinessTypes: next });
      } else {
          setFormData({ ...formData, allowedBusinessTypes: [...current, type] });
      }
  };

  const toggleBranchAccess = (branchId: string) => {
      if (!assignableBranches.some(b => b.id === branchId)) return;
      const current = formData.allowedBranchIds || [];
      let next: string[];
      if (current.includes(branchId)) {
          next = current.filter(id => id !== branchId);
          if (isBranchRestricted && next.length === 0) return;
      } else {
          next = [...current, branchId];
      }
      const primary = next.length > 0 ? assignableBranches.find(b => b.id === next[0]) : undefined;
      setFormData({
          ...formData,
          allowedBranchIds: next,
          branchId: primary?.id,
          branchName: primary?.name
      });
  };

  const selectAllBranchesAccess = () => {
      if (isBranchRestricted) return;
      setFormData({
          ...formData,
          allowedBranchIds: [],
          branchId: undefined,
          branchName: undefined
      });
  };

  const togglePermission = (perm: Permission) => {
      const currentPerms = formData.permissions || [];
      if (currentPerms.includes(perm)) {
          setFormData({ ...formData, permissions: currentPerms.filter(p => p !== perm) });
      } else {
          setFormData({ ...formData, permissions: [...currentPerms, perm] });
      }
  };

  const allPermissions: { id: Permission; label: string }[] = (
    [
      { 
        id: 'view_dashboard', 
        label: isMicrofinance 
          ? (settings.language === 'sw' ? 'Angalia Dashibodi ya Mikopo' : 'View Loan Dashboard') 
          : (settings.language === 'sw' ? 'Angalia Dashibodi' : 'View Dashboard') 
      },
      { 
        id: 'process_sale', 
        label: isMicrofinance 
          ? (settings.language === 'sw' ? 'Kutoa Mikopo (Kituo cha Mikopo)' : 'Disburse Loans (Loan Terminal)') 
          : (effectiveBusinessType === 'CAR_WASH' ? (settings.language === 'sw' ? 'Kusajili Huduma (POS)' : 'Process Wash (POS)') : (settings.language === 'sw' ? 'Kusajili Mauzo (POS)' : 'Process Sales (POS)'))
      },
      { 
        id: 'manage_inventory', 
        label: effectiveBusinessType === 'CAR_WASH'
          ? (settings.language === 'sw' ? 'Simamia Huduma & Vifaa vya Osha' : 'Manage Wash Services & Supplies')
          : (settings.language === 'sw' ? 'Simamia Stoki / Bidhaa' : 'Manage Inventory')
      },
      { 
        id: 'manage_stock_adjustment', 
        label: settings.language === 'sw' ? 'Marekebisho ya Stoki (Stock Adjustment)' : 'Manage Stock Adjustment' 
      },
      { 
        id: 'manage_batches', 
        label: settings.language === 'sw' ? 'Udhibiti wa Batch & Expiry' : 'Manage Batch & Expiry' 
      },
      { id: 'view_stock_lifecycle', label: settings.language === 'sw' ? 'Angalia Mzunguko wa Stoo' : 'View Stock Lifecycle' },
      { id: 'manage_suppliers', label: settings.language === 'sw' ? 'Simamia Wauzaji (Suppliers)' : 'Manage Suppliers' },
      { id: 'manage_purchase_orders', label: settings.language === 'sw' ? 'Simamia Oda za Manunuzi (PO)' : 'Manage Purchase Orders' },
      { id: 'manage_return_purchase_orders', label: settings.language === 'sw' ? 'Simamia Marejesho ya PO' : 'Manage PO Returns' },
      { id: 'view_reports', label: effectiveBusinessType === 'CAR_WASH' ? (settings.language === 'sw' ? 'Angalia Ripoti za Osha & Huduma' : 'View Wash & Service Reports') : (settings.language === 'sw' ? 'Angalia Ripoti za Mauzo' : 'View Sales Reports') },
      { 
        id: 'manage_customers', 
        label: isMicrofinance 
          ? (settings.language === 'sw' ? 'Simamia Wakopaji' : 'Manage Borrowers') 
          : (effectiveBusinessType === 'CAR_WASH' ? (settings.language === 'sw' ? 'Simamia Wateja & Magari' : 'Manage Customers & Vehicles') : (settings.language === 'sw' ? 'Simamia Wateja' : 'Manage Customers'))
      },
      { 
        id: 'manage_users', 
        label: effectiveBusinessType === 'CAR_WASH'
          ? (settings.language === 'sw' ? 'Simamia Wafanyakazi & Waoshaji' : 'Manage Staff & Washers')
          : (settings.language === 'sw' ? 'Simamia Watumiaji' : 'Manage Users')
      },
      { id: 'view_performance', label: effectiveBusinessType === 'CAR_WASH' ? (settings.language === 'sw' ? 'Angalia Utendaji wa Waoshaji' : 'View Washer Performance') : (settings.language === 'sw' ? 'Angalia Utendaji (Performance)' : 'View Performance') },
      { id: 'view_profit', label: settings.language === 'sw' ? 'Angalia Uchambuzi wa Faida (Profit)' : 'View Profit Analysis' },
      { 
        id: 'manage_expenses', 
        label: settings.language === 'sw' ? 'Simamia Matumizi' : 'Manage Expenses' 
      },
      { 
        id: 'manage_settings', 
        label: settings.language === 'sw' ? 'Mipangilio ya Mfumo' : 'System Settings' 
      },
      { id: 'manage_returns', label: settings.language === 'sw' ? 'Simamia Marejesho ya Wateja' : 'Manage Customer Returns' },
      { 
        id: 'view_logs', 
        label: settings.language === 'sw' ? 'Angalia Kumbukumbu za Matukio' : 'View Activity Logs' 
      },
      { id: 'manage_kitchen', label: settings.language === 'sw' ? 'Simamia Jikoni (KDS)' : 'Manage Kitchen / Cook Status' },
      { id: 'manage_carwash', label: settings.language === 'sw' ? 'Simamia Huduma za Osha Magari' : 'Manage Car Wash Operations' },
      { 
        id: 'manage_payroll', 
        label: settings.language === 'sw' ? 'Simamia Mishahara' : 'Manage Payroll' 
      },
      { 
        id: 'manage_attendance', 
        label: settings.language === 'sw' ? 'Simamia Mahudhurio' : 'Manage Attendance' 
      },
    ] as { id: Permission; label: string }[]
  ).filter(p => isPermissionAllowedForBusinessType(p.id, effectiveBusinessType, isVendor));

  const canEditUser = (targetUser: User) => {
      if (targetUser.role === UserRole.VENDOR && currentUser?.role !== UserRole.VENDOR) return false;
      return true;
  };

  const getUserBranchIds = (u: User): string[] => {
      if (Array.isArray(u.allowedBranchIds) && u.allowedBranchIds.length > 0) return u.allowedBranchIds;
      if (u.branchId) return [u.branchId];
      return [];
  };

  const visibleUsers = users.filter(u => {
      if (isVendor) {
          if (activeFilterBusinessType !== 'ALL' && !(u.allowedBusinessTypes && u.allowedBusinessTypes.includes(activeFilterBusinessType))) {
              return false;
          }
      } else {
          if (u.role === UserRole.VENDOR) return false;
          if (!u.allowedBusinessTypes || u.allowedBusinessTypes.length === 0) {
              if (activeFilterBusinessType !== effectiveBusinessType) return false;
          } else if (!u.allowedBusinessTypes.includes(activeFilterBusinessType as BusinessType)) {
              return false;
          }
      }

      if (filterBranchId !== 'ALL') {
          const uBranches = getUserBranchIds(u);
          if (uBranches.length > 0 && !uBranches.includes(filterBranchId)) {
              return false;
          }
      }
      return true;
  });

  return (
    <div className="px-3 sm:px-4 md:px-5 py-4 space-y-5 md:space-y-6 w-full">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4">
        <div>
          <h1 className="text-4xl font-bold text-gray-900 dark:text-white tracking-tight">Team Members</h1>
          <p className="text-gray-500 dark:text-gray-400 mt-2 text-lg">Manage access and roles</p>
        </div>
        
        <div className="flex flex-wrap items-center gap-3">
          {!isVendor && assignableBranches.length > 1 && (
            <select
              value={filterBranchId}
              onChange={(e) => setFilterBranchId(e.target.value)}
              title={isSw ? 'Chuja watumiaji kwa tawi' : 'Filter users by branch'}
              className="ios-input bg-white dark:bg-slate-800 text-sm font-semibold rounded-full"
            >
              <option value="ALL">{isSw ? 'Matawi Yote' : 'All Branches'}</option>
              {assignableBranches.map(br => (
                <option key={br.id} value={br.id}>{br.name}</option>
              ))}
            </select>
          )}

          {isVendor ? (
            <select 
              value={activeFilterBusinessType} 
              onChange={(e) => setFilterBusinessType(e.target.value as BusinessType | 'ALL')}
              title="Filter users by assigned business type"
              className="ios-input bg-white dark:bg-slate-800 text-sm font-semibold rounded-full"
            >
              <option value="ALL">All Business Types</option>
              {ALL_BUSINESS_TYPES.map(bt => (
                <option key={bt} value={bt}>{getBusinessTypeLabel(bt, settings.language)}</option>
              ))}
            </select>
          ) : scopedAllowedTypes.length > 1 ? (
            <select 
              value={activeFilterBusinessType} 
              onChange={(e) => setFilterBusinessType(e.target.value as BusinessType)}
              title="Filter users by your business type"
              className="ios-input bg-white dark:bg-slate-800 text-sm font-semibold rounded-full"
            >
              {scopedAllowedTypes.map(bt => (
                <option key={bt} value={bt}>{getBusinessTypeLabel(bt, settings.language)}</option>
              ))}
            </select>
          ) : (
            <div className="inline-flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-full text-sm font-semibold text-gray-700 dark:text-gray-200 shadow-sm">
              <Store className="w-4 h-4 text-[#007AFF]" />
              <span>{getBusinessTypeLabel(scopedAllowedTypes[0], settings.language)}</span>
            </div>
          )}

          <button 
              onClick={() => openModal()}
              className="ios-btn bg-[#007AFF] hover:bg-blue-600 text-white px-5 py-2.5 rounded-full font-semibold flex items-center space-x-2 shadow-lg shadow-blue-500/20"
          >
              <Plus className="w-5 h-5" />
              <span className="hidden sm:inline">Add User</span>
          </button>
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {visibleUsers.map(u => {
          const displayedBusinessTypes = isVendor
            ? (u.allowedBusinessTypes || [])
            : (u.allowedBusinessTypes && u.allowedBusinessTypes.length > 0
                ? u.allowedBusinessTypes.filter(b => scopedAllowedTypes.includes(b))
                : [effectiveBusinessType]);
          return (
          <div key={u.id} className="bg-white dark:bg-slate-800 p-6 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-700 flex flex-col justify-between group hover:shadow-lg transition-all">
            <div className="flex items-start justify-between mb-4">
                <div className="flex items-center space-x-4">
                    <div className="w-14 h-14 rounded-2xl bg-gray-100 dark:bg-slate-700 flex items-center justify-center text-gray-500 dark:text-gray-400 border border-gray-200 dark:border-slate-600">
                        <UserIcon className="w-7 h-7" />
                    </div>
                    <div>
                        <h3 className="font-bold text-gray-900 dark:text-white text-lg">{u.name}</h3>
                        {u.role !== UserRole.CAR_WASH_STAFF ? (
                            <p className="text-sm text-gray-500 dark:text-gray-400">@{u.username}</p>
                        ) : (
                            <p className="text-sm text-gray-500 dark:text-gray-400">{u.phone || 'No phone'}</p>
                        )}
                    </div>
                </div>
                <div className={`px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wide border ${
                    u.role === UserRole.ADMIN ? 'bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 border-purple-100 dark:border-purple-800' : 
                    u.role === UserRole.CASHIER ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border-blue-100 dark:border-blue-800' :
                    u.role === UserRole.KITCHEN ? 'bg-orange-50 dark:bg-orange-950/20 text-orange-700 dark:text-orange-400 border-orange-100 dark:border-orange-800' :
                    u.role === UserRole.CAR_WASH_STAFF ? 'bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300 border-teal-100 dark:border-teal-800' :
                    u.role === UserRole.VENDOR ? 'bg-gray-900 dark:bg-black text-white border-gray-800' :
                    'bg-gray-50 dark:bg-slate-700 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-slate-600'
                }`}>
                    {u.role}
                </div>
            </div>
            
            {displayedBusinessTypes.length > 0 && (
            <div className="mb-4">
                <p className="text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-2">
                    {isVendor ? 'Allowed Businesses' : (isSw ? 'Aina ya Biashara' : 'Business Type')}
                </p>
                <div className="flex flex-wrap gap-1.5">
                    {displayedBusinessTypes.map(b => (
                        <span key={b} className="px-2 py-1 bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-300 rounded text-[10px] font-bold uppercase tracking-wider border border-blue-100 dark:border-blue-800">
                            {getBusinessTypeLabel(b, settings.language)}
                        </span>
                    ))}
                </div>
            </div>
            )}

            {u.role !== UserRole.VENDOR && (
            <div className="mb-6">
                <p className="text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-2">
                    {isSw ? 'Ufikiaji wa Matawi' : 'Branch Access'}
                </p>
                <div className="flex flex-wrap gap-1.5">
                    {(() => {
                        const uBranchIds = getUserBranchIds(u);
                        if (uBranchIds.length === 0) {
                            return (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300 rounded text-[10px] font-bold uppercase tracking-wider border border-teal-100 dark:border-teal-800">
                                    <Building2 className="w-3 h-3" />
                                    <span>{isSw ? 'Matawi Yote' : 'All Branches'}</span>
                                </span>
                            );
                        }
                        return uBranchIds.map(bid => {
                            const br = branches.find(b => b.id === bid);
                            const label = br ? br.name : (u.branchName || bid);
                            return (
                                <span key={bid} className="inline-flex items-center gap-1 px-2.5 py-1 bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300 rounded text-[10px] font-bold tracking-wide border border-teal-100 dark:border-teal-800">
                                    <MapPin className="w-3 h-3 shrink-0" />
                                    <span>{label}</span>
                                </span>
                            );
                        });
                    })()}
                </div>
            </div>
            )}
            
            {u.role !== UserRole.CAR_WASH_STAFF ? (
            <div className="mb-6">
                <p className="text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-2">Access Level</p>
                <div className="flex flex-wrap gap-1.5">
                    {u.permissions.slice(0, 5).map(p => (
                        <span key={p} className="px-2 py-1 bg-gray-50 dark:bg-slate-700 text-gray-600 dark:text-gray-300 rounded text-[10px] font-medium border border-gray-100 dark:border-slate-600">
                            {allPermissions.find(ap => ap.id === p)?.label || p.replace(/_/g, ' ')}
                        </span>
                    ))}
                    {u.permissions.length > 5 && (
                        <span className="px-2 py-1 bg-gray-100 dark:bg-slate-700 text-gray-500 dark:text-gray-400 rounded text-[10px] font-medium">
                            +{u.permissions.length - 5} more
                        </span>
                    )}
                </div>
            </div>
            ) : (
            <div className="mb-6">
                <p className="text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-2">Staff Info</p>
                <div className="text-xs text-gray-600 dark:text-gray-300 space-y-1">
                    {u.address && <p><span className="font-semibold text-gray-500">Add:</span> {u.address}</p>}
                    {u.nidaNumber && <p><span className="font-semibold text-gray-500">NIDA:</span> {u.nidaNumber}</p>}
                    {u.guarantorName && <p><span className="font-semibold text-gray-500">Mzamini:</span> {u.guarantorName} {u.guarantorPhone && `(${u.guarantorPhone})`}</p>}
                    {!u.address && !u.nidaNumber && !u.guarantorName && <p className="italic text-gray-400">No additional info provided.</p>}
                </div>
            </div>
            )}

            <div className="flex justify-end space-x-2 pt-4 border-t border-gray-100 dark:border-slate-700">
                {canEditUser(u) && (
                    <>
                        <button 
                            onClick={() => handleResetPassword(u)}
                            className="p-2 text-gray-500 dark:text-gray-400 hover:text-orange-500 dark:hover:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-900/30 rounded-xl transition-colors"
                            title="Reset Password"
                        >
                            <KeyRound className="w-5 h-5" />
                        </button>
                        <button 
                            onClick={() => openModal(u)}
                            className="p-2 text-gray-500 dark:text-gray-400 hover:text-[#007AFF] dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-xl transition-colors"
                            title="Edit User"
                        >
                            <Edit className="w-5 h-5" />
                        </button>
                    </>
                )}
                {u.id !== currentUser?.id && u.role !== UserRole.VENDOR && (
                    <button 
                        onClick={() => {
                            const title = settings.language === 'sw' ? 'Futa Mtumiaji' : 'Delete User';
                            const msg = settings.language === 'sw'
                                ? `Je, una uhakika unataka kumfuta mtumiaji "${u.username}"?`
                                : `Are you sure you want to delete user "${u.username}"?`;
                            showConfirm(title, msg, () => {
                                deleteUser(u.id);
                            }, settings.language === 'sw' ? 'Okey' : 'Confirm', settings.language === 'sw' ? 'Ghairi' : 'Cancel');
                        }}
                        className="p-2 text-gray-500 dark:text-gray-400 hover:text-red-500 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-xl transition-colors"
                        title="Delete User"
                    >
                        <Trash2 className="w-5 h-5" />
                    </button>
                )}
            </div>
          </div>
          );
        })}
      </div>

      {/* Modal */}
      {isModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-md p-4">
              <div className="bg-white dark:bg-slate-900 rounded-[2rem] w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
                  <div className="p-6 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center bg-gray-50/50 dark:bg-slate-800/50">
                      <h2 className="text-xl font-bold text-gray-900 dark:text-white">{editingUser ? 'Edit User' : 'New User'}</h2>
                      <button onClick={() => setIsModalOpen(false)} className="w-8 h-8 flex items-center justify-center bg-white dark:bg-slate-800 rounded-full text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white shadow-sm"><X className="w-5 h-5"/></button>
                  </div>
                  
                  <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 space-y-8">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                          <div>
                              <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">Full Name</label>
                              <input type="text" required className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white" value={formData.name || ''} onChange={e => setFormData({...formData, name: e.target.value})} />
                          </div>
                          {(formData.role as string) !== 'CAR_WASH_STAFF' && (
                              <div>
                                  <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">Username</label>
                                  <input type="text" required={(formData.role as string) !== 'CAR_WASH_STAFF'} className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white" value={formData.username || ''} onChange={e => setFormData({...formData, username: e.target.value})} />
                              </div>
                          )}
                          <div>
                              <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">Role</label>
                              <select 
                                className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none appearance-none text-gray-900 dark:text-white"
                                value={formData.role || UserRole.STAFF}
                                onChange={e => setFormData({...formData, role: e.target.value as UserRole})}
                              >
                                  {Object.values(UserRole)
                                    .filter(role => {
                                        if (role === UserRole.VENDOR && !isVendor) return false;
                                        if (role === UserRole.KITCHEN && effectiveBusinessType !== 'RESTAURANT') return false;
                                        if (role === UserRole.CAR_WASH_STAFF && effectiveBusinessType !== 'CAR_WASH') return false;
                                        return true;
                                    })
                                    .map(role => (
                                      <option key={role} value={role}>{role}</option>
                                  ))}
                              </select>
                          </div>
                          <div>
                              <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">Phone</label>
                              <input type="text" className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white" value={formData.phone || ''} onChange={e => setFormData({...formData, phone: e.target.value})} />
                          </div>
                          <div>
                              <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">Address</label>
                              <input type="text" className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white" value={formData.address || ''} onChange={e => setFormData({...formData, address: e.target.value})} />
                          </div>
                          <div>
                              <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">NIDA Number</label>
                              <input type="text" className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white" value={formData.nidaNumber || ''} onChange={e => setFormData({...formData, nidaNumber: e.target.value})} />
                          </div>
                          <div>
                              <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">Guarantor Name (Mzamini)</label>
                              <input type="text" className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white" value={formData.guarantorName || ''} onChange={e => setFormData({...formData, guarantorName: e.target.value})} />
                          </div>
                          <div>
                              <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">Guarantor Phone</label>
                              <input type="text" className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white" value={formData.guarantorPhone || ''} onChange={e => setFormData({...formData, guarantorPhone: e.target.value})} />
                          </div>
                          {!editingUser && (formData.role as string) !== 'CAR_WASH_STAFF' && (
                              <div className="flex items-center p-4 bg-yellow-50 dark:bg-yellow-900/20 text-yellow-800 dark:text-yellow-200 rounded-xl text-sm border border-yellow-100 dark:border-yellow-900/30">
                                  <Lock className="w-4 h-4 mr-2" />
                                  Default password will be '{DEFAULT_PASSWORD}'
                              </div>
                          )}
                      </div>

                      {scopedAllowedTypes.length > 0 && (
                      <div>
                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-4 flex items-center">
                              <Store className="w-4 h-4 mr-1" /> {isVendor ? 'Allowed Business Types' : (isSw ? 'Aina ya Biashara' : 'Business Type')}
                          </label>
                          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                              {scopedAllowedTypes.map(type => {
                                  const isSingleLocked = !isVendor && scopedAllowedTypes.length === 1;
                                  const isSelected = isSingleLocked || formData.allowedBusinessTypes?.includes(type);
                                  return (
                                      <div 
                                        key={type} 
                                        onClick={() => !isSingleLocked && toggleBusinessType(type)}
                                        className={`p-3 rounded-xl border-2 transition-all flex items-center justify-between ${isSingleLocked ? 'cursor-default border-[#007AFF] bg-blue-50 dark:bg-blue-900/30 text-[#007AFF] dark:text-blue-300' : isSelected ? 'cursor-pointer border-[#007AFF] bg-blue-50 dark:bg-blue-900/30 text-[#007AFF] dark:text-blue-300' : 'cursor-pointer border-gray-100 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-gray-300 dark:hover:border-slate-600 text-gray-600 dark:text-gray-400'}`}
                                      >
                                          <span className="text-sm font-semibold">{getBusinessTypeLabel(type, settings.language)}</span>
                                          {isSelected && <Check className="w-4 h-4" strokeWidth={3} />}
                                      </div>
                                  );
                              })}
                          </div>
                      </div>
                      )}

                      {!isVendor && assignableBranches.length > 0 && (
                      <div>
                          <div className="flex items-center justify-between mb-3">
                              <label className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase flex items-center">
                                  <MapPin className="w-4 h-4 mr-1 text-teal-600" /> {isSw ? 'Ufikiaji wa Matawi (Branch Access)' : 'Branch Access'}
                              </label>
                              {!isBranchRestricted && assignableBranches.length > 1 && (
                                  <button
                                      type="button"
                                      onClick={selectAllBranchesAccess}
                                      className={`text-xs font-bold px-3 py-1 rounded-full transition-colors ${
                                          (!formData.allowedBranchIds || formData.allowedBranchIds.length === 0)
                                            ? 'bg-teal-600 text-white'
                                            : 'bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-gray-300 hover:bg-teal-50 dark:hover:bg-teal-900/30'
                                      }`}
                                  >
                                      {isSw ? 'Matawi Yote' : 'All Branches'}
                                  </button>
                              )}
                          </div>
                          <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
                              {isSw
                                ? 'Chagua tawi moja au zaidi ambayo mtumiaji huyu ataruhusiwa kufanyia kazi.'
                                : 'Select one or more branches that this user is allowed to access.'}
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              {assignableBranches.map(branch => {
                                  const selectedIds = formData.allowedBranchIds || [];
                                  const isAllSelected = !isBranchRestricted && selectedIds.length === 0;
                                  const isSelected = selectedIds.includes(branch.id);
                                  return (
                                      <div
                                        key={branch.id}
                                        onClick={() => toggleBranchAccess(branch.id)}
                                        className={`p-3.5 rounded-xl border-2 cursor-pointer transition-all flex items-center justify-between ${
                                            isSelected
                                              ? 'border-teal-600 bg-teal-50 dark:bg-teal-900/30 text-teal-800 dark:text-teal-200'
                                              : isAllSelected
                                                ? 'border-teal-200/70 dark:border-teal-800/50 bg-teal-50/30 dark:bg-teal-950/20 text-gray-700 dark:text-gray-300 hover:border-teal-400'
                                                : 'border-gray-100 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-gray-300 dark:hover:border-slate-600 text-gray-600 dark:text-gray-400'
                                        }`}
                                      >
                                          <div className="min-w-0 pr-2">
                                              <div className="flex items-center gap-1.5">
                                                  <span className="text-sm font-semibold truncate">{branch.name}</span>
                                                  {branch.isMain && (
                                                      <span className="text-[9px] bg-amber-500/20 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 rounded font-bold shrink-0">HQ</span>
                                                  )}
                                              </div>
                                              {(branch.code || branch.address) && (
                                                  <span className="text-[11px] text-gray-400 block truncate">
                                                      {branch.code}{branch.address ? ` • ${branch.address}` : ''}
                                                  </span>
                                              )}
                                          </div>
                                          {(isSelected || isAllSelected) && (
                                              <Check className={`w-4 h-4 shrink-0 ${isSelected ? 'text-teal-600 dark:text-teal-300' : 'text-teal-400/70'}`} strokeWidth={3} />
                                          )}
                                      </div>
                                  );
                              })}
                          </div>
                      </div>
                      )}

                      {(formData.role as string) !== 'CAR_WASH_STAFF' && (
                      <div>
                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-4 flex items-center">
                              <Shield className="w-4 h-4 mr-1" /> Permissions
                          </label>
                          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                              {allPermissions.map(perm => {
                                  const isSelected = formData.permissions?.includes(perm.id);
                                  return (
                                      <div 
                                        key={perm.id} 
                                        onClick={() => togglePermission(perm.id)}
                                        className={`p-3 rounded-xl border-2 cursor-pointer transition-all flex items-center justify-between ${isSelected ? 'border-[#007AFF] bg-blue-50 dark:bg-blue-900/30 text-[#007AFF] dark:text-blue-300' : 'border-gray-100 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-gray-300 dark:hover:border-slate-600 text-gray-600 dark:text-gray-400'}`}
                                      >
                                          <span className="text-sm font-semibold">{perm.label}</span>
                                          {isSelected && <Check className="w-4 h-4" strokeWidth={3} />}
                                      </div>
                                  )
                              })}
                          </div>
                      </div>
                      )}
                      <div className="flex justify-end pt-4 border-t border-gray-100 dark:border-slate-800">
                          <button type="button" onClick={() => setIsModalOpen(false)} className="px-6 py-3 text-gray-600 dark:text-gray-400 font-bold hover:bg-gray-50 dark:hover:bg-slate-800 rounded-xl mr-2">Cancel</button>
                          <button type="submit" className="px-8 py-3 bg-[#007AFF] hover:bg-blue-600 text-white font-bold rounded-xl shadow-lg shadow-blue-500/30">{editingUser ? 'Save Changes' : 'Create User'}</button>
                      </div>
                  </form>
              </div>
          </div>
      )}
    </div>
  );
};

export default UserManagement;
