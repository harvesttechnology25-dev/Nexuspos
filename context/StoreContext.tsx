
import React, { createContext, useContext, useState, useEffect, ReactNode, useMemo, useRef } from 'react';
import { User, Product, Sale, Category, Customer, Expense, LogEntry, Return, 
  SystemSettings, UnitOption, UserRole, Permission, LicenseType, Supplier, PurchaseOrder, POStatus, ReturnPurchaseOrder, ReportInterval, BusinessType,
  Employee, PayrollRecord, AttendanceRecord, StockAdjustment, StockAdjustmentType, CustomerComplaint,
  SubscriptionPlan, SubscriptionConfig, DaliPayConfig, BusinessRegistrationPayload, Branch, BranchTransfer, BranchTransferItem
} from '../types';
import { 
  DEFAULT_SETTINGS, MOCK_USERS, INITIAL_CATEGORIES, INITIAL_UNITS, 
  INITIAL_EXPENSE_CATEGORIES, INITIAL_PRODUCTS, INITIAL_CUSTOMERS, 
  INITIAL_SALES, INITIAL_EXPENSES, INITIAL_LOGS, INITIAL_RETURNS, DEFAULT_PASSWORD, TRANSLATIONS, INITIAL_SUPPLIERS, INITIAL_PURCHASE_ORDERS, INITIAL_RETURN_PURCHASE_ORDERS
} from '../constants';
import { processEmailReport, EmailReportType } from '../services/emailService';
import { BUSINESS_TYPE_DEMO_PRODUCTS, BUSINESS_TYPE_DEMO_CATEGORIES } from '../data/businessDemoData';
import { 
  sanitizeStoreForBusinessType, 
  inferItemBusinessType, 
  inferSaleBusinessType, 
  inferCategoryBusinessType, 
  inferCustomerBusinessType,
  getDefaultAdminPermissionsForBusinessType,
  getEffectiveBusinessType
} from '../utils/businessModules';
import { authFetch, getSessionToken, refreshSessionToken, setSessionToken } from '../services/authSession';
import {
  bindServiceWorkerSaleListener,
  notifySaleCreated,
  syncPushSubscriptionWithServer,
  unsubscribeDeviceFromPush,
} from '../services/saleNotificationService';
import {
  saveOfflineAuthProfile,
  verifyOfflineAuthProfiles,
  readSyncMeta,
  markOfflineDirty,
  clearSyncMeta
} from '../services/offlineAuthVault';

const STORAGE_PREFIX = 'nexus_pos_';

const safeLocalGet = (key: string): string | null => {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
};
const safeLocalSet = (key: string, value: string): void => {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
  } catch {}
};
const safeLocalRemove = (key: string): void => {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
  } catch {}
};
const safeSessionGet = (key: string): string | null => {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(key) : null;
  } catch {
    return null;
  }
};
const safeSessionSet = (key: string, value: string): void => {
  try {
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(key, value);
  } catch {}
};
const safeSessionRemove = (key: string): void => {
  try {
    if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(key);
  } catch {}
};

const normalizeRestoredUser = (raw: any, fallbackSettings: SystemSettings): User | null => {
  if (!raw || typeof raw !== 'object') return null;
  const safeName = typeof raw.name === 'string' && raw.name.trim()
    ? raw.name
    : (typeof raw.username === 'string' && raw.username.trim() ? raw.username : 'User');
  const basePermissions: Permission[] = Array.isArray(raw.permissions) ? raw.permissions : [];
  if (raw.username === 'vendor' || raw.role === 'VENDOR' || raw.role === UserRole.VENDOR) {
    const vendorPerms = Array.from(new Set([...basePermissions, 'manage_vendor'])) as Permission[];
    return { ...raw, name: safeName, role: UserRole.VENDOR, permissions: vendorPerms };
  }
  if (raw.username === 'admin' && (!Array.isArray(raw.allowedBusinessTypes) || raw.allowedBusinessTypes.length === 0)) {
    const effectiveType = getEffectiveBusinessType(raw, fallbackSettings);
    const scopedPerms = getDefaultAdminPermissionsForBusinessType(effectiveType);
    const adminPerms = Array.from(new Set([...basePermissions, ...scopedPerms])) as Permission[];
    return { ...raw, name: safeName, permissions: adminPerms };
  }
  return { ...raw, name: safeName, permissions: basePermissions };
};

const getMasterAdminBusinessName = (businessType?: BusinessType | string): string => {
  switch (businessType) {
    case 'RESTAURANT':
      return 'NexusRestaurant';
    case 'PHARMACY':
      return 'NexusPharmacy';
    case 'STATIONERY':
      return 'NexusStationery';
    case 'MICROFINANCE':
      return 'NexusMicrofinance';
    case 'CAR_WASH':
      return 'NexusCarWash';
    case 'RETAIL':
    default:
      return 'NexusRetail';
  }
};

const ALL_ADMIN_PERMS = [
  'view_dashboard', 'manage_sales', 'manage_inventory', 'manage_users', 
  'view_reports', 'manage_settings', 'process_returns', 'manage_expenses', 
  'manage_customers', 'manage_suppliers', 'manage_purchase_orders', 
  'manage_hrm', 'manage_vendor'
];

const INITIAL_CAR_WASH_COMPLAINTS: CustomerComplaint[] = [
  {
    id: 'comp_1',
    customerName: 'Juma Hassan',
    customerPhone: '0712345678',
    washerStaffName: 'Baraka John',
    incidentType: 'Gari Kukwaruzwa',
    description: 'Mlango wa kulia wa dereva umepata mkwaruzo mdogo wakati wa kukausha kwa taulo lenye mchanga.',
    vehiclePlateNumber: 'T 412 DFG',
    dateTime: new Date(Date.now() - 3600 * 1000 * 24 * 2).toISOString(),
    severity: 'HIGH',
    status: 'INVESTIGATING',
    createdAt: new Date(Date.now() - 3600 * 1000 * 24 * 2).toISOString(),
  },
  {
    id: 'comp_2',
    customerName: 'Amina Salum',
    customerPhone: '0754987654',
    washerStaffName: 'Baraka John',
    incidentType: 'Usafi Hafifu',
    description: 'Viti vya nyuma havijasafishwa vizuri, bado vina vumbi na madoa ya matope.',
    vehiclePlateNumber: 'T 890 BCD',
    dateTime: new Date(Date.now() - 3600 * 1000 * 24 * 1).toISOString(),
    severity: 'MEDIUM',
    status: 'RESOLVED',
    resolutionNotes: 'Gari limerudiwa kuoshwa bure na muoshaji mwingine, mteja ameridhika.',
    resolvedAt: new Date(Date.now() - 3600 * 1000 * 20).toISOString(),
    resolvedBy: 'Admin',
    createdAt: new Date(Date.now() - 3600 * 1000 * 24 * 1).toISOString(),
  },
  {
    id: 'comp_3',
    customerName: 'Daniel Mrema',
    customerPhone: '0688112233',
    washerStaffName: 'Baraka John',
    incidentType: 'Kucheleweshwa',
    description: 'Mteja amesubiri zaidi ya saa moja na nusu bila taarifa huku washer akifanya mazungumzo binafsi.',
    vehiclePlateNumber: 'T 119 EEE',
    dateTime: new Date(Date.now() - 3600 * 1000 * 12).toISOString(),
    severity: 'LOW',
    status: 'PENDING',
    createdAt: new Date(Date.now() - 3600 * 1000 * 12).toISOString(),
  },
  {
    id: 'comp_4',
    customerName: 'Kassim Bakari',
    customerPhone: '0767554433',
    washerStaffName: 'Juma Ramadhani',
    incidentType: 'Kupotea kwa Vitu',
    description: 'Mteja analalamika miwani ya jua (sunglasses) iliyokuwa kwenye dashboard haionekani.',
    vehiclePlateNumber: 'T 345 KMN',
    dateTime: new Date(Date.now() - 3600 * 1000 * 6).toISOString(),
    severity: 'CRITICAL',
    status: 'INVESTIGATING',
    createdAt: new Date(Date.now() - 3600 * 1000 * 6).toISOString(),
  },
  {
    id: 'comp_5',
    customerName: 'Fatma Ali',
    customerPhone: '0784332211',
    washerStaffName: 'Rashid Mohamed',
    incidentType: 'Usafi Hafifu',
    description: 'Maji yaliingia kwenye buti ya nyuma na kulowesha makaratasi ya mteja.',
    vehiclePlateNumber: 'T 901 ZZZ',
    dateTime: new Date(Date.now() - 3600 * 1000 * 30).toISOString(),
    severity: 'MEDIUM',
    status: 'RESOLVED',
    resolutionNotes: 'Tulikausha kwa vacuum na kuomba radhi kwa mteja.',
    resolvedAt: new Date(Date.now() - 3600 * 1000 * 28).toISOString(),
    resolvedBy: 'Manager',
    createdAt: new Date(Date.now() - 3600 * 1000 * 30).toISOString(),
  }
];

interface StoreContextType {
  user: User | null;
  users: User[];
  products: Product[];
  categories: Category[];
  units: UnitOption[];
  sales: Sale[];
  customers: Customer[];
  customerComplaints: CustomerComplaint[];
  expenses: Expense[];
  expenseCategories: Category[];
  logs: LogEntry[];
  returns: Return[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  returnPurchaseOrders: ReturnPurchaseOrder[];
  settings: SystemSettings;
  employees: Employee[];
  payrollRecords: PayrollRecord[];
  attendanceRecords: AttendanceRecord[];
  stockAdjustments: StockAdjustment[];
  daysRemaining: number;
  isLicenseExpired: boolean;
  isLoading: boolean;
  isOnline: boolean;
  pendingSyncCount: number;
  isSyncingOffline: boolean;
  lastSyncedAt: string | null;
  syncError: string | null;
  needsReauthToSync: boolean;
  syncOfflineChangesNow: (overridePassword?: string) => Promise<{ success: boolean; message?: string; needsReauth?: boolean }>;
  
  login: (username: string, password: string, chosenBusinessType?: BusinessType) => { success: boolean; requireChange?: boolean; requireBusinessTypeSelection?: boolean; allowedBusinessTypes?: BusinessType[] };
  loginAcrossPartitions: (username: string, password: string, chosenTenantId?: string, chosenBusinessType?: BusinessType) => Promise<{
    success: boolean;
    requireChange?: boolean;
    requireBusinessTypeSelection?: boolean;
    allowedBusinessTypes?: BusinessType[];
    requireTenantSelection?: boolean;
    tenantMatches?: Array<{ tenantId: string; businessType: BusinessType; businessName: string; ownerName: string; username: string }>;
  }>;
  loginWithGoogleIdToken: (idToken: string, chosenTenantId?: string, chosenBusinessType?: BusinessType) => Promise<{
    success: boolean;
    error?: string;
    code?: string;
    email?: string;
    name?: string;
    requireChange?: boolean;
    requireBusinessTypeSelection?: boolean;
    allowedBusinessTypes?: BusinessType[];
    requireTenantSelection?: boolean;
    tenantMatches?: Array<{ tenantId: string; businessType: BusinessType; businessName: string; ownerName: string; username: string }>;
  }>;
  logout: (force?: boolean) => void;
  changeInitialPassword: (password: string, chosenBusinessType?: BusinessType) => void | { success: boolean, requireBusinessTypeSelection?: boolean, allowedBusinessTypes?: BusinessType[] };
  
  addUser: (user: User) => void;
  updateUser: (user: User) => void;
  deleteUser: (id: string) => void;
  resetPassword: (id: string) => void;
  
  addProduct: (product: Product) => void;
  addProductsBulk: (newProducts: Product[]) => void;
  updateProduct: (product: Product) => void;
  deleteProduct: (id: string) => void;
  addStockAdjustment: (adj: StockAdjustment) => void;
  
  addCategory: (name: string) => string;
  addUnit: (name: string) => void;
  
  addSale: (sale: Sale) => void;
  updateSale: (sale: Sale) => void;
  deleteSale: (id: string) => void;
  
  addCustomer: (customer: Customer) => void;
  updateCustomer: (customer: Customer) => void;
  deleteCustomer: (id: string) => void;
  addCustomerComplaint: (complaint: CustomerComplaint) => void;
  updateCustomerComplaint: (complaint: CustomerComplaint) => void;
  deleteCustomerComplaint: (id: string) => void;
  
  addExpense: (expense: Expense) => void;
  updateExpense: (expense: Expense) => void;
  deleteExpense: (id: string) => void;
  
  addExpenseCategory: (name: string) => void;
  updateExpenseCategory: (id: string, name: string) => void;
  deleteExpenseCategory: (id: string) => void;
  
  processReturn: (returnData: Return) => void;
  updateReturn: (returnData: Return) => void;
  deleteReturn: (id: string) => void;

  addSupplier: (supplier: Supplier) => void;
  updateSupplier: (supplier: Supplier) => void;
  deleteSupplier: (id: string) => void;

  addPurchaseOrder: (po: PurchaseOrder) => void;
  updatePurchaseOrder: (po: PurchaseOrder) => void;
  deletePurchaseOrder: (id: string) => void;
  receivePurchaseOrder: (id: string) => void;
  addPOItemToInventory: (poId: string, productId: string) => void; // New function

  addReturnPurchaseOrder: (ret: ReturnPurchaseOrder) => void;
  confirmReturnPurchaseOrder: (id: string) => void;
  deleteReturnPurchaseOrder: (id: string) => void;
  
  updateSettings: (settings: SystemSettings) => void;
  activatePro: (key: string) => boolean;
  
  sendBulkSMS: (message: string, customers: Customer[]) => void;
  sendEmailReport: (type: EmailReportType, recipient: string, dateRange?: any) => Promise<boolean>;
  
  formatPrice: (amount: number) => string;
  getLocalDate: (date: Date) => string;
  t: (key: string) => string;
  
  showConfirm: (title: string, message: string, onConfirm: () => void, confirmText?: string, cancelText?: string, onCancel?: () => void) => void;
  showAlert: (title: string, message: string, onOk?: () => void) => void;
  
  exportSystemData: (isAuto?: boolean) => void;
  importSystemData: (json: string) => boolean;
  clearSystemData: (force?: boolean, chosenBusinessType?: BusinessType) => void;
   toggleDemoMode: (type: BusinessType) => void;

  exchangeCredit: number;
  clearExchangeCredit: () => void;

  addEmployee: (employee: Employee) => void;
  updateEmployee: (employee: Employee) => void;
  deleteEmployee: (id: string) => void;
  addPayrollRecord: (record: PayrollRecord) => void;
  updatePayrollRecord: (record: PayrollRecord) => void;
  addAttendanceRecord: (record: AttendanceRecord) => void;
  updateAttendanceRecord: (record: AttendanceRecord) => void;

  isSubscriptionModalOpen: boolean;
  openSubscriptionModal: () => void;
  closeSubscriptionModal: () => void;
  isRegisterModalOpen: boolean;
  openRegisterModal: () => void;
  closeRegisterModal: () => void;
  registerBusiness: (payload: BusinessRegistrationPayload) => Promise<{ success: boolean; message: string; user?: any; subscription?: any }>;
  renewSubscriptionWithDaliPay: (reference: string, plan: SubscriptionPlan, amount: number) => Promise<boolean>;

  // Multi-branch management
  branches: Branch[];
  accessibleBranches: Branch[];
  isBranchRestricted: boolean;
  activeBranch: Branch;
  activeBranchId: string;
  setActiveBranch: (branchId: string) => void;
  addBranch: (branchData: Omit<Branch, 'id' | 'createdAt'>) => Branch;
  updateBranch: (id: string, updates: Partial<Branch>) => void;
  deleteBranch: (id: string) => boolean;
  setMainBranch: (id: string) => void;
  isBranchModalOpen: boolean;
  openBranchModal: () => void;
  closeBranchModal: () => void;
  // Cross-branch overview & stock transfers
  allProducts: Product[];
  allSales: Sale[];
  allCategories: Category[];
  branchTransfers: BranchTransfer[];
  transferItemsBetweenBranches: (payload: {
    fromBranchId: string;
    toBranchId: string;
    items: { productId: string; quantity: number }[];
    notes?: string;
  }) => Promise<{ success: boolean; message: string; transfer?: BranchTransfer }>;
}

const StoreContext = createContext<StoreContextType | undefined>(undefined);

export const StoreProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  // Helper to load initial state instantly synchronously
  // Get key prefixed by tenantId + businessType strictly for multi-tenant isolation
  const getTenantPrefix = (tenantId?: string) => {
      const clean = (tenantId || 'default').trim();
      return clean && clean !== 'default' ? `${STORAGE_PREFIX}${clean}_` : STORAGE_PREFIX;
  };

  const getBKey = (key: string, bType: string, tenantId?: string) => {
      return getTenantPrefix(tenantId) + bType + '_' + key;
  };

  const getDefaultMainBranchId = (tenantId?: string): string => {
      const clean = (tenantId || 'default').trim();
      return clean && clean !== 'default' ? `branch_main_${clean}` : 'branch_main';
  };

  const filterBranchesForTenant = (
    raw: any,
    targetTenant: string,
    options?: { allowUntagged?: boolean }
  ): Branch[] => {
      if (!Array.isArray(raw)) return [];
      const cleanTarget = (targetTenant || 'default').trim() || 'default';
      const allowUntagged = Boolean(options?.allowUntagged);
      return raw
          .filter((b: any) => {
              if (!b || typeof b !== 'object' || !b.id) return false;
              const bt = typeof b.tenantId === 'string' ? b.tenantId.trim() : '';
              if (bt && bt !== cleanTarget) return false;
              // Reject untagged branches only when reading unverified/cross-tenant state
              if (cleanTarget !== 'default' && !bt && !allowUntagged) return false;
              return true;
          })
          .map((b: any) => ({ ...b, tenantId: cleanTarget }));
  };

  const loadDataForType = (bType: string, tenantId?: string) => {
      const bEnum = (bType || 'RETAIL') as BusinessType;
      const isDefaultTenant = !tenantId || tenantId === 'default';
      const localProducts = localStorage.getItem(getBKey('products', bType, tenantId));
      const localCategories = localStorage.getItem(getBKey('categories', bType, tenantId));
      const localUnits = localStorage.getItem(getBKey('units', bType, tenantId));
      const localSales = localStorage.getItem(getBKey('sales', bType, tenantId));
      const localCustomers = localStorage.getItem(getBKey('customers', bType, tenantId));
      const localExpenses = localStorage.getItem(getBKey('expenses', bType, tenantId));
      const localExpenseCategories = localStorage.getItem(getBKey('expense_categories', bType, tenantId));
      const localReturns = localStorage.getItem(getBKey('returns', bType, tenantId));
      const localSuppliers = localStorage.getItem(getBKey('suppliers', bType, tenantId));
      const localPurchaseOrders = localStorage.getItem(getBKey('purchase_orders', bType, tenantId));
      const localReturnPurchaseOrders = localStorage.getItem(getBKey('return_purchase_orders', bType, tenantId));
      const localStockAdjustments = localStorage.getItem(getBKey('stock_adjustments', bType, tenantId));
      const localEmployees = localStorage.getItem(getBKey('employees', bType, tenantId));
      const localPayroll = localStorage.getItem(getBKey('payroll', bType, tenantId));
      const localAttendance = localStorage.getItem(getBKey('attendance', bType, tenantId));
      const localComplaints = localStorage.getItem(getBKey('customer_complaints', bType, tenantId));
      const localLogs = localStorage.getItem(getBKey('logs', bType, tenantId));
      const localBranchTransfers = localStorage.getItem(getBKey('branch_transfers', bType, tenantId));

      const defaultProducts = isDefaultTenant ? (BUSINESS_TYPE_DEMO_PRODUCTS[bEnum] || (bType === 'RETAIL' ? INITIAL_PRODUCTS : [])) : [];
      const defaultCategories = isDefaultTenant ? (BUSINESS_TYPE_DEMO_CATEGORIES[bEnum] || (bType === 'RETAIL' ? INITIAL_CATEGORIES : [])) : [];

      const rawData = {
          products: localProducts !== null ? JSON.parse(localProducts) : defaultProducts,
          categories: localCategories !== null ? JSON.parse(localCategories) : defaultCategories,
          units: localUnits !== null ? JSON.parse(localUnits) : INITIAL_UNITS,
          sales: localSales !== null ? JSON.parse(localSales) : (isDefaultTenant && bType === 'RETAIL' ? INITIAL_SALES : []),
          customers: localCustomers !== null ? JSON.parse(localCustomers) : (isDefaultTenant && bType === 'RETAIL' ? INITIAL_CUSTOMERS : []),
          expenses: localExpenses !== null ? JSON.parse(localExpenses) : (isDefaultTenant && bType === 'RETAIL' ? INITIAL_EXPENSES : []),
          expenseCategories: localExpenseCategories !== null ? JSON.parse(localExpenseCategories) : INITIAL_EXPENSE_CATEGORIES,
          returns: localReturns !== null ? JSON.parse(localReturns) : (isDefaultTenant && bType === 'RETAIL' ? INITIAL_RETURNS : []),
          suppliers: localSuppliers !== null ? JSON.parse(localSuppliers) : (isDefaultTenant && bType === 'RETAIL' ? INITIAL_SUPPLIERS : []),
          purchaseOrders: localPurchaseOrders !== null ? JSON.parse(localPurchaseOrders) : (isDefaultTenant && bType === 'RETAIL' ? INITIAL_PURCHASE_ORDERS : []),
          returnPurchaseOrders: localReturnPurchaseOrders !== null ? JSON.parse(localReturnPurchaseOrders) : (isDefaultTenant && bType === 'RETAIL' ? INITIAL_RETURN_PURCHASE_ORDERS : []),
          stockAdjustments: localStockAdjustments !== null ? JSON.parse(localStockAdjustments) : [],
          branchTransfers: localBranchTransfers !== null ? JSON.parse(localBranchTransfers) : [],
          employees: localEmployees !== null ? JSON.parse(localEmployees) : [],
          payrollRecords: localPayroll !== null ? JSON.parse(localPayroll) : [],
          attendanceRecords: localAttendance !== null ? JSON.parse(localAttendance) : [],
          customerComplaints: localComplaints !== null ? JSON.parse(localComplaints) : (isDefaultTenant && bType === 'CAR_WASH' ? INITIAL_CAR_WASH_COMPLAINTS : []),
          logs: localLogs !== null ? JSON.parse(localLogs) : (isDefaultTenant && bType === 'RETAIL' ? INITIAL_LOGS : [])
      };

      return sanitizeStoreForBusinessType(rawData, bEnum);
  };

  const getInitialStoreData = () => {
    try {
      const localSettings = localStorage.getItem(STORAGE_PREFIX + 'settings');
      const preferredLangRaw = localStorage.getItem(STORAGE_PREFIX + 'preferred_language');
      const preferredLang = (preferredLangRaw === 'en' || preferredLangRaw === 'sw') ? preferredLangRaw : null;
      let parsedSettings: SystemSettings = preferredLang
        ? { ...DEFAULT_SETTINGS, language: preferredLang }
        : DEFAULT_SETTINGS;
      if (localSettings) {
        const s = JSON.parse(localSettings);
        parsedSettings = {
          ...DEFAULT_SETTINGS,
          ...s,
          language: preferredLang || (s.language === 'en' || s.language === 'sw' ? s.language : DEFAULT_SETTINGS.language),
          smsConfig: { ...DEFAULT_SETTINGS.smsConfig, ...(s.smsConfig || {}) },
          emailConfig: { ...DEFAULT_SETTINGS.emailConfig, ...(s.emailConfig || {}) },
          automatedReport: { ...DEFAULT_SETTINGS.automatedReport, ...(s.automatedReport || {}) },
          automatedBackup: { ...DEFAULT_SETTINGS.automatedBackup, ...(s.automatedBackup || {}) },
          license: { ...DEFAULT_SETTINGS.license, ...(s.license || {}) },
          mobilePaymentChannels: s.mobilePaymentChannels || DEFAULT_SETTINGS.mobilePaymentChannels,
          cardPaymentProviders: s.cardPaymentProviders || DEFAULT_SETTINGS.cardPaymentProviders,
          carWashVehicleTypes: s.carWashVehicleTypes || DEFAULT_SETTINGS.carWashVehicleTypes,
          carWashBays: s.carWashBays || DEFAULT_SETTINGS.carWashBays,
          branches: (s.branches && s.branches.length > 0) ? s.branches : DEFAULT_SETTINGS.branches,
          activeBranchId: s.activeBranchId || DEFAULT_SETTINGS.activeBranchId,
        };
      }
      // If a non-vendor user session is locked to a single businessType / tenantId, enforce it on boot
      let lockedUserBType: BusinessType | null = null;
      let initialTenantId: string = parsedSettings.tenantId || 'default';
      let isBootMasterAdmin = false;
      let parsedUserObj: any = null;
      try {
        const savedSessionRaw = sessionStorage.getItem(STORAGE_PREFIX + 'user_session') || localStorage.getItem(STORAGE_PREFIX + 'user_session');
        if (savedSessionRaw) {
          const savedSession = JSON.parse(savedSessionRaw);
          parsedUserObj = savedSession;
          if (savedSession?.tenantId) {
            initialTenantId = savedSession.tenantId;
          }
          if (savedSession && savedSession.role !== 'VENDOR' && savedSession.username !== 'vendor' && Array.isArray(savedSession.allowedBusinessTypes) && savedSession.allowedBusinessTypes.length === 1) {
            lockedUserBType = savedSession.allowedBusinessTypes[0] as BusinessType;
          }
          isBootMasterAdmin =
            savedSession?.role === UserRole.ADMIN &&
            String(savedSession?.username || '').toLowerCase().trim() === 'admin' &&
            !savedSession?.businessName &&
            !savedSession?.userSubscription &&
            initialTenantId === 'default';
        }
      } catch {}

      const filterBootBranches = (raw: any, targetTenant: string): Branch[] =>
        filterBranchesForTenant(raw, targetTenant, { allowUntagged: true });

      const makeBootFallbackBranches = (targetTenant: string, srcSettings: Partial<SystemSettings>): Branch[] => [
        {
          id: getDefaultMainBranchId(targetTenant),
          tenantId: targetTenant,
          name: (srcSettings.storeName || parsedUserObj?.businessName)
            ? `${srcSettings.storeName || parsedUserObj?.businessName} (Tawi Kuu)`
            : 'Tawi Kuu (Headquarters)',
          code: 'BR-01',
          phone: srcSettings.storePhone || parsedUserObj?.phone || (targetTenant === 'default' ? '+255 754 000 000' : ''),
          email: srcSettings.storeEmail || parsedUserObj?.email || (targetTenant === 'default' ? 'hq@nexuspos.co.tz' : ''),
          address: srcSettings.storeAddress || parsedUserObj?.address || (targetTenant === 'default' ? 'Kariakoo, Dar es Salaam' : ''),
          managerName: parsedUserObj?.name || 'Meneja Mkuu',
          isMain: true,
          status: 'ACTIVE',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ];

      const bType = lockedUserBType || parsedSettings.businessType || 'RETAIL';
      const masterStoreName = isBootMasterAdmin ? getMasterAdminBusinessName(bType) : undefined;
      const globalSettingsTenant = parsedSettings.tenantId || '';
      const globalSettingsMismatch =
        Boolean(initialTenantId) &&
        ((globalSettingsTenant && globalSettingsTenant !== initialTenantId) ||
          (initialTenantId !== 'default' && !globalSettingsTenant));

      if (globalSettingsMismatch) {
        // Saved global settings belonged to a DIFFERENT or untagged owner — load this tenant's own cached settings or reset cleanly!
        let tenantScopedSettings: Partial<SystemSettings> = {};
        if (initialTenantId !== 'default') {
          try {
            const rawTenantSettings = localStorage.getItem(getTenantPrefix(initialTenantId) + 'settings');
            if (rawTenantSettings) {
              const parsedT = JSON.parse(rawTenantSettings);
              if (!parsedT?.tenantId || parsedT.tenantId === initialTenantId) {
                tenantScopedSettings = parsedT;
              }
            }
          } catch {}
        }
        const scopedBranches = filterBootBranches(tenantScopedSettings.branches, initialTenantId);
        const safeBootBranches = scopedBranches.length > 0 ? scopedBranches : makeBootFallbackBranches(initialTenantId, tenantScopedSettings);
        const safeBootActive =
          tenantScopedSettings.activeBranchId && safeBootBranches.some((b) => b.id === tenantScopedSettings.activeBranchId)
            ? tenantScopedSettings.activeBranchId
            : safeBootBranches[0].id;
        parsedSettings = {
          ...DEFAULT_SETTINGS,
          language: parsedSettings.language,
          platformSiteInfo: parsedSettings.platformSiteInfo,
          subscriptionPricing: parsedSettings.subscriptionPricing,
          defaultTrialDays: parsedSettings.defaultTrialDays,
          ...tenantScopedSettings,
          businessType: bType as BusinessType,
          tenantId: initialTenantId,
          ...(masterStoreName ? { storeName: masterStoreName } : {}),
          branches: safeBootBranches,
          activeBranchId: safeBootActive,
        };
        localStorage.setItem(STORAGE_PREFIX + 'settings', JSON.stringify(parsedSettings));
      } else {
        const cleanCurrentBranches = filterBootBranches(parsedSettings.branches, initialTenantId);
        const safeBootBranches = cleanCurrentBranches.length > 0 ? cleanCurrentBranches : makeBootFallbackBranches(initialTenantId, parsedSettings);
        const safeBootActive =
          parsedSettings.activeBranchId && safeBootBranches.some((b) => b.id === parsedSettings.activeBranchId)
            ? parsedSettings.activeBranchId
            : safeBootBranches[0].id;
        parsedSettings = {
          ...parsedSettings,
          businessType: bType as BusinessType,
          tenantId: initialTenantId,
          ...(masterStoreName ? { storeName: masterStoreName } : {}),
          branches: safeBootBranches,
          activeBranchId: safeBootActive,
        };
        localStorage.setItem(STORAGE_PREFIX + 'settings', JSON.stringify(parsedSettings));
      }
      
      const tenantPrefix = getTenantPrefix(initialTenantId);
      const localUsers = localStorage.getItem(tenantPrefix + 'users') || (initialTenantId === 'default' ? localStorage.getItem(STORAGE_PREFIX + 'users') : null);
      const bData = loadDataForType(bType, initialTenantId);

      const parsedUsers = localUsers ? JSON.parse(localUsers) : (initialTenantId === 'default' ? MOCK_USERS : []);
      const existingVendor = parsedUsers.find((u: any) => u.username === 'vendor');
      let combinedUsers = [...parsedUsers];
      if (!existingVendor && initialTenantId === 'default') {
        const defaultVendor = MOCK_USERS.find(u => u.username === 'vendor');
        if (defaultVendor) combinedUsers.push(defaultVendor);
      }

      return {
        initialTenantId,
        users: combinedUsers,
        products: bData.products,
        categories: bData.categories,
        units: bData.units,
        sales: bData.sales,
        customers: bData.customers,
        expenses: bData.expenses,
        expenseCategories: bData.expenseCategories,
        logs: bData.logs,
        returns: bData.returns,
        suppliers: bData.suppliers,
        purchaseOrders: bData.purchaseOrders,
        returnPurchaseOrders: bData.returnPurchaseOrders,
        settings: parsedSettings,
        employees: bData.employees,
        payrollRecords: bData.payrollRecords,
        attendanceRecords: bData.attendanceRecords,
        customerComplaints: bData.customerComplaints || [],
        stockAdjustments: bData.stockAdjustments,
        branchTransfers: bData.branchTransfers || []
      };
    } catch (e) {
      return {
        initialTenantId: 'default',
        users: MOCK_USERS,
        products: INITIAL_PRODUCTS,
        categories: INITIAL_CATEGORIES,
        units: INITIAL_UNITS,
        sales: INITIAL_SALES,
        customers: INITIAL_CUSTOMERS,
        expenses: INITIAL_EXPENSES,
        expenseCategories: INITIAL_EXPENSE_CATEGORIES,
        logs: INITIAL_LOGS,
        returns: INITIAL_RETURNS,
        suppliers: INITIAL_SUPPLIERS,
        purchaseOrders: INITIAL_PURCHASE_ORDERS,
        returnPurchaseOrders: INITIAL_RETURN_PURCHASE_ORDERS,
        settings: DEFAULT_SETTINGS,
        employees: [],
        payrollRecords: [],
        attendanceRecords: [],
        customerComplaints: [],
        stockAdjustments: [],
        branchTransfers: []
      };
    }
  };

  const initialData = getInitialStoreData();

  const isInitialStoreLoadedRef = useRef<boolean>(false);
  const lastSyncedDataRef = useRef<string>('');
  const activeBusinessTypeRef = useRef<string>(initialData.settings?.businessType || 'RETAIL');
  const activeTenantIdRef = useRef<string>(initialData.initialTenantId || initialData.settings?.tenantId || 'default');

  const [isLoading, setIsLoading] = useState(false);
  const [user, setUser] = useState<User | null>(() => {
    const saved = safeSessionGet(STORAGE_PREFIX + 'user_session') || safeLocalGet(STORAGE_PREFIX + 'user_session');
    if (saved) {
      try {
        const parsed: any = JSON.parse(saved);
        return normalizeRestoredUser(parsed, initialData.settings);
      } catch {
        return null;
      }
    }
    return null;
  });
  const [tempUser, setTempUser] = useState<User | null>(null);
  const [signOutModalOpened, setSignOutModalOpened] = useState(false);

  const [users, setUsers] = useState<User[]>(initialData.users);
  const [products, setProducts] = useState<Product[]>(initialData.products);
  const [categories, setCategories] = useState<Category[]>(initialData.categories);
  const [units, setUnits] = useState<UnitOption[]>(initialData.units);
  const [sales, setSales] = useState<Sale[]>(initialData.sales);
  const [customers, setCustomers] = useState<Customer[]>(initialData.customers);
  const [expenses, setExpenses] = useState<Expense[]>(initialData.expenses);
  const [expenseCategories, setExpenseCategories] = useState<Category[]>(initialData.expenseCategories);
  const [logs, setLogs] = useState<LogEntry[]>(initialData.logs);
  const [returns, setReturns] = useState<Return[]>(initialData.returns);
  const [suppliers, setSuppliers] = useState<Supplier[]>(initialData.suppliers);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>(initialData.purchaseOrders);
  const [returnPurchaseOrders, setReturnPurchaseOrders] = useState<ReturnPurchaseOrder[]>(initialData.returnPurchaseOrders);
  const [settings, setSettings] = useState<SystemSettings>(initialData.settings);
  const [employees, setEmployees] = useState<Employee[]>(initialData.employees);
  const [payrollRecords, setPayrollRecords] = useState<PayrollRecord[]>(initialData.payrollRecords);
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>(initialData.attendanceRecords);
  const [customerComplaints, setCustomerComplaints] = useState<CustomerComplaint[]>(initialData.customerComplaints || []);
  const [stockAdjustments, setStockAdjustments] = useState<StockAdjustment[]>(initialData.stockAdjustments);
  const [branchTransfers, setBranchTransfers] = useState<BranchTransfer[]>(initialData.branchTransfers || []);
  const [exchangeCredit, setExchangeCredit] = useState(0);

  // Multi-branch state
  const [isBranchModalOpen, setIsBranchModalOpen] = useState(false);
  const openBranchModal = () => setIsBranchModalOpen(true);
  const closeBranchModal = () => setIsBranchModalOpen(false);

  const branches: Branch[] = useMemo(() => {
    const activeOwnerTenant = user?.tenantId || activeTenantIdRef.current || settings.tenantId || 'default';
    if (Array.isArray(settings.branches) && settings.branches.length > 0) {
      const settingsBelongsToOwner = (settings.tenantId || 'default') === activeOwnerTenant;
      const scoped = filterBranchesForTenant(settings.branches, activeOwnerTenant, { allowUntagged: settingsBelongsToOwner });
      if (scoped.length > 0) {
        return scoped;
      }
    }
    return [
      {
        id: getDefaultMainBranchId(activeOwnerTenant),
        tenantId: activeOwnerTenant,
        name: settings.storeName ? `${settings.storeName} (Tawi Kuu)` : 'Tawi Kuu (Headquarters)',
        code: 'BR-01',
        phone: settings.storePhone || user?.phone || (activeOwnerTenant === 'default' ? '+255 754 000 000' : ''),
        email: settings.storeEmail || (activeOwnerTenant === 'default' ? 'hq@nexuspos.co.tz' : ''),
        address: settings.storeAddress || user?.address || (activeOwnerTenant === 'default' ? 'Dar es Salaam, Tanzania' : ''),
        managerName: user?.name || 'Meneja Mkuu',
        isMain: true,
        status: 'ACTIVE',
        createdAt: '2026-01-01T00:00:00.000Z'
      }
    ];
  }, [settings.branches, settings.storeName, settings.storePhone, settings.storeEmail, settings.storeAddress, settings.tenantId, user?.tenantId, user?.phone, user?.address, user?.name]);

  const userExplicitBranchIds: string[] = useMemo(() => {
    if (!user || user.role === UserRole.VENDOR || user.username === 'vendor') return [];
    if (Array.isArray(user.allowedBranchIds) && user.allowedBranchIds.length > 0) {
      return user.allowedBranchIds;
    }
    if (user.branchId) {
      return [user.branchId];
    }
    return [];
  }, [user]);

  const isBranchRestricted = userExplicitBranchIds.length > 0;

  const accessibleBranches: Branch[] = useMemo(() => {
    if (!isBranchRestricted) return branches;
    const matched = branches.filter(b => userExplicitBranchIds.includes(b.id));
    return matched.length > 0 ? matched : [branches[0]];
  }, [branches, isBranchRestricted, userExplicitBranchIds]);

  const fallbackOwnerMainId = getDefaultMainBranchId(user?.tenantId || activeTenantIdRef.current || settings.tenantId || 'default');
  const rawActiveBranchId = settings.activeBranchId || branches[0]?.id || fallbackOwnerMainId;
  const activeBranchId = accessibleBranches.some(b => b.id === rawActiveBranchId)
    ? rawActiveBranchId
    : (accessibleBranches[0]?.id || fallbackOwnerMainId);

  const activeBranch: Branch = useMemo(() => {
    return accessibleBranches.find(b => b.id === activeBranchId) || accessibleBranches[0] || branches[0];
  }, [accessibleBranches, branches, activeBranchId]);

  const mainBranchId: string = useMemo(() => {
    return (branches.find(b => b.isMain) || branches[0])?.id || fallbackOwnerMainId;
  }, [branches, fallbackOwnerMainId]);

  const belongsToBranch = (itemBranchId: string | undefined | null, targetBranchId: string): boolean => {
    if (itemBranchId) return itemBranchId === targetBranchId;
    return targetBranchId === mainBranchId;
  };

  // Strictly isolated branch-scoped views exposed to all business modules
  const branchProducts = useMemo(() => products.filter(p => belongsToBranch(p.branchId, activeBranchId)), [products, activeBranchId, mainBranchId]);
  const branchCategories = useMemo(() => categories.filter(c => belongsToBranch(c.branchId, activeBranchId)), [categories, activeBranchId, mainBranchId]);
  const branchSales = useMemo(() => sales.filter(s => belongsToBranch(s.branchId, activeBranchId)), [sales, activeBranchId, mainBranchId]);
  const branchCustomers = useMemo(() => customers.filter(c => belongsToBranch(c.branchId, activeBranchId)), [customers, activeBranchId, mainBranchId]);
  const branchCustomerComplaints = useMemo(() => customerComplaints.filter(c => belongsToBranch(c.branchId, activeBranchId)), [customerComplaints, activeBranchId, mainBranchId]);
  const branchExpenses = useMemo(() => expenses.filter(e => belongsToBranch(e.branchId, activeBranchId)), [expenses, activeBranchId, mainBranchId]);
  const branchReturns = useMemo(() => returns.filter(r => belongsToBranch(r.branchId, activeBranchId)), [returns, activeBranchId, mainBranchId]);
  const branchSuppliers = useMemo(() => suppliers.filter(s => belongsToBranch(s.branchId, activeBranchId)), [suppliers, activeBranchId, mainBranchId]);
  const branchPurchaseOrders = useMemo(() => purchaseOrders.filter(po => belongsToBranch(po.branchId, activeBranchId)), [purchaseOrders, activeBranchId, mainBranchId]);
  const branchReturnPurchaseOrders = useMemo(() => returnPurchaseOrders.filter(rpo => belongsToBranch(rpo.branchId, activeBranchId)), [returnPurchaseOrders, activeBranchId, mainBranchId]);
  const branchStockAdjustments = useMemo(() => stockAdjustments.filter(sa => belongsToBranch(sa.branchId, activeBranchId)), [stockAdjustments, activeBranchId, mainBranchId]);
  const branchEmployees = useMemo(() => employees.filter(e => belongsToBranch(e.branchId, activeBranchId)), [employees, activeBranchId, mainBranchId]);
  const branchPayrollRecords = useMemo(() => payrollRecords.filter(pr => belongsToBranch(pr.branchId, activeBranchId)), [payrollRecords, activeBranchId, mainBranchId]);
  const branchAttendanceRecords = useMemo(() => attendanceRecords.filter(ar => belongsToBranch(ar.branchId, activeBranchId)), [attendanceRecords, activeBranchId, mainBranchId]);
  const branchLogs = useMemo(() => logs.filter(l => belongsToBranch(l.branchId, activeBranchId)), [logs, activeBranchId, mainBranchId]);

  const clientIdRef = useRef<string>(`cli_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const storeEtagRef = useRef<string | null>(null);
  const lastPersistedSlicesRef = useRef<Record<string, any>>({});

  const initialSyncMeta = readSyncMeta(
    initialData.initialTenantId || initialData.settings?.tenantId || 'default',
    initialData.settings?.businessType || 'RETAIL'
  );
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(
    initialSyncMeta.dirty ? Math.max(1, initialSyncMeta.pendingChanges) : 0
  );
  const [isSyncingOffline, setIsSyncingOffline] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(initialSyncMeta.lastSyncedAt);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [needsReauthToSync, setNeedsReauthToSync] = useState<boolean>(false);
  const isOnlineRef = useRef<boolean>(isOnline);
  const needsReauthToSyncRef = useRef<boolean>(needsReauthToSync);
  isOnlineRef.current = isOnline;
  needsReauthToSyncRef.current = needsReauthToSync;
  const isSyncingOfflineRef = useRef<boolean>(false);
  const isHydratingPartitionRef = useRef<boolean>(false);
  const pendingDeletedUserIdsRef = useRef<Set<string>>(new Set());
  const branchEditedSinceSyncRef = useRef<boolean>(false);
  const latestStoreDataRef = useRef<any>({
    users, products, categories, units, sales, customers,
    expenses, expenseCategories, logs, returns, suppliers,
    purchaseOrders, returnPurchaseOrders, settings, employees,
    payrollRecords, attendanceRecords, customerComplaints, stockAdjustments, branchTransfers
  });
  latestStoreDataRef.current = {
    users, products, categories, units, sales, customers,
    expenses, expenseCategories, logs, returns, suppliers,
    purchaseOrders, returnPurchaseOrders, settings, employees,
    payrollRecords, attendanceRecords, customerComplaints, stockAdjustments, branchTransfers
  };

  const refreshSyncIndicators = (overrideTenant?: string, overrideBType?: string) => {
    const tId = overrideTenant || activeTenantIdRef.current || 'default';
    const bType = overrideBType || activeBusinessTypeRef.current || settings?.businessType || 'RETAIL';
    const meta = readSyncMeta(tId, bType);
    setPendingSyncCount(meta.dirty ? Math.max(1, meta.pendingChanges) : 0);
    setLastSyncedAt(meta.lastSyncedAt);
    return meta;
  };

  const checkServerReachable = async (): Promise<boolean> => {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3500);
      const res = await fetch('/api/health', {
        method: 'GET',
        cache: 'no-store',
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      return res.ok;
    } catch {
      return false;
    }
  };

  useEffect(() => {
    activeBusinessTypeRef.current = settings.businessType || 'RETAIL';
  }, [settings.businessType]);

  useEffect(() => {
    activeTenantIdRef.current = user?.tenantId || settings.tenantId || 'default';
  }, [user?.tenantId, settings.tenantId]);

  const persistToLocalStorage = (data: any, overrideBType?: string, overrideTenantId?: string) => {
    if (!data || typeof data !== 'object') return;
    try {
      const bType = (overrideBType || activeBusinessTypeRef.current || settings.businessType || 'RETAIL') as BusinessType;
      const tId = overrideTenantId || activeTenantIdRef.current || 'default';
      const tPrefix = getTenantPrefix(tId);
      const bKey = (k: string) => tPrefix + bType + '_' + k;
      const cleanData = sanitizeStoreForBusinessType(data, bType);
      const prev = lastPersistedSlicesRef.current;

      const writeIfChanged = (storageKey: string, val: any) => {
        if (val === undefined || prev[storageKey] === val) return;
        localStorage.setItem(storageKey, JSON.stringify(val));
        prev[storageKey] = val;
      };

      writeIfChanged(tPrefix + 'users', cleanData.users);
      writeIfChanged(bKey('products'), cleanData.products);
      writeIfChanged(bKey('categories'), cleanData.categories);
      writeIfChanged(bKey('units'), cleanData.units);
      writeIfChanged(bKey('sales'), cleanData.sales);
      writeIfChanged(bKey('customers'), cleanData.customers);
      writeIfChanged(bKey('expenses'), cleanData.expenses);
      writeIfChanged(bKey('expense_categories'), cleanData.expenseCategories);
      // Cap persisted logs to 1,000 most recent entries to avoid 5MB localStorage quota crashes
      writeIfChanged(bKey('logs'), Array.isArray(cleanData.logs) ? cleanData.logs.slice(0, 1000) : cleanData.logs);
      writeIfChanged(bKey('returns'), cleanData.returns);
      writeIfChanged(bKey('suppliers'), cleanData.suppliers);
      writeIfChanged(bKey('purchase_orders'), cleanData.purchaseOrders);
      writeIfChanged(bKey('return_purchase_orders'), cleanData.returnPurchaseOrders);
      writeIfChanged(STORAGE_PREFIX + 'settings', cleanData.settings);
      if (tId !== 'default') {
        writeIfChanged(tPrefix + 'settings', cleanData.settings);
      }
      writeIfChanged(bKey('employees'), cleanData.employees);
      writeIfChanged(bKey('payroll'), cleanData.payrollRecords);
      writeIfChanged(bKey('attendance'), cleanData.attendanceRecords);
      writeIfChanged(bKey('customer_complaints'), cleanData.customerComplaints);
      writeIfChanged(bKey('stock_adjustments'), cleanData.stockAdjustments);
      writeIfChanged(bKey('branch_transfers'), cleanData.branchTransfers);
    } catch (e) {
      console.warn("Could not save to localStorage:", e);
    }
  };

  const applyStoreData = (data: any, expectedBType?: string) => {
    const currentBType = (expectedBType || activeBusinessTypeRef.current || settings.businessType || 'RETAIL') as BusinessType;
    
    if (data.settings && typeof data.settings === 'object') {
      setSettings(prev => {
        const incoming = data.settings;
        let preferredLang: 'en' | 'sw' | null = null;
        try {
          const savedLang = localStorage.getItem(STORAGE_PREFIX + 'preferred_language');
          if (savedLang === 'en' || savedLang === 'sw') preferredLang = savedLang;
        } catch {}
        let isActiveMasterAdmin = false;
        try {
          const savedRaw = sessionStorage.getItem(STORAGE_PREFIX + 'user_session') || localStorage.getItem(STORAGE_PREFIX + 'user_session');
          if (savedRaw) {
            const su = JSON.parse(savedRaw);
            const suTenant = su?.tenantId || activeTenantIdRef.current || 'default';
            isActiveMasterAdmin =
              su?.role === UserRole.ADMIN &&
              String(su?.username || '').toLowerCase().trim() === 'admin' &&
              !su?.businessName &&
              !su?.userSubscription &&
              suTenant === 'default';
          }
        } catch {}
        const prevTenantId = prev.tenantId || 'default';
        const incomingTenantId = incoming.tenantId || activeTenantIdRef.current || prevTenantId;
        const isSwitchingTenant = incomingTenantId !== prevTenantId;
        const baseSettings: SystemSettings = isSwitchingTenant
          ? {
              ...DEFAULT_SETTINGS,
              language: preferredLang || prev.language,
              platformSiteInfo: prev.platformSiteInfo,
              subscriptionPricing: prev.subscriptionPricing,
              defaultTrialDays: prev.defaultTrialDays,
              businessType: prev.businessType,
              tenantId: incomingTenantId,
            }
          : prev;

        const cleanIncomingBranches = filterBranchesForTenant(incoming.branches, incomingTenantId, { allowUntagged: true });
        const cleanPrevBranches = !isSwitchingTenant
          ? filterBranchesForTenant(prev.branches, incomingTenantId, { allowUntagged: true })
          : [];
        const fallbackTenantBranch: Branch[] = [
          {
            id: getDefaultMainBranchId(incomingTenantId),
            tenantId: incomingTenantId,
            name: (incoming.storeName || baseSettings.storeName)
              ? `${incoming.storeName || baseSettings.storeName} (Tawi Kuu)`
              : 'Tawi Kuu (Headquarters)',
            code: 'BR-01',
            phone: incoming.storePhone || baseSettings.storePhone || '',
            email: incoming.storeEmail || baseSettings.storeEmail || '',
            address: incoming.storeAddress || baseSettings.storeAddress || (incomingTenantId === 'default' ? 'Tanzania' : ''),
            managerName: 'Meneja Mkuu',
            isMain: true,
            status: 'ACTIVE',
            createdAt: new Date().toISOString(),
          },
        ];
        const resolvedBranches =
          cleanIncomingBranches.length > 0
            ? cleanIncomingBranches
            : cleanPrevBranches.length > 0
              ? cleanPrevBranches
              : fallbackTenantBranch;
        const candidateActiveBranch = incoming.activeBranchId || (isSwitchingTenant ? undefined : prev.activeBranchId);
        const resolvedActiveBranchId =
          candidateActiveBranch && resolvedBranches.some((b: any) => b.id === candidateActiveBranch)
            ? candidateActiveBranch
            : resolvedBranches[0].id;

        const nextSettings: SystemSettings = {
          ...baseSettings,
          ...incoming,
          language: preferredLang || (incoming.language === 'en' || incoming.language === 'sw' ? incoming.language : baseSettings.language),
          tenantId: incomingTenantId,
          businessType: prev.businessType, // Maintain current client business type view
          ...(isActiveMasterAdmin ? { storeName: getMasterAdminBusinessName(prev.businessType || currentBType) } : {}),
          defaultTrialDays: incoming.defaultTrialDays ?? incoming.subscriptionPricing?.trialDurationDays ?? baseSettings.defaultTrialDays ?? 14,
          subscriptionPricing: {
            ...(baseSettings?.subscriptionPricing || {
              monthlyFeeTZS: 30000,
              quarterlyFeeTZS: 80000,
              semiAnnualFeeTZS: 150000,
              annualFeeTZS: 280000,
              trialDurationDays: 14,
            }),
            ...(incoming.subscriptionPricing || {}),
            packages: {
              ...(baseSettings?.subscriptionPricing?.packages || {}),
              ...(incoming?.subscriptionPricing?.packages || {}),
            },
          },
          platformSiteInfo: {
            ...(baseSettings?.platformSiteInfo || {}),
            ...(incoming?.platformSiteInfo || {}),
          },
          license: {
            ...(baseSettings?.license || {}),
            ...(incoming?.license || {})
          },
          smsConfig: {
            ...(baseSettings?.smsConfig || {}),
            ...(incoming?.smsConfig || {})
          },
          emailConfig: {
            ...(baseSettings?.emailConfig || {}),
            ...(incoming?.emailConfig || {})
          },
          branches: resolvedBranches,
          activeBranchId: resolvedActiveBranchId,
        };
        try {
          localStorage.setItem(STORAGE_PREFIX + 'settings', JSON.stringify(nextSettings));
          const tId = nextSettings.tenantId || activeTenantIdRef.current || 'default';
          if (tId !== 'default') {
            localStorage.setItem(getTenantPrefix(tId) + 'settings', JSON.stringify(nextSettings));
          }
        } catch (e) {}
        return nextSettings;
      });
    }

    if (data.settings?.businessType && data.settings.businessType !== currentBType) {
      return;
    }
    const cleanData = sanitizeStoreForBusinessType(data, currentBType);

    if (Array.isArray(cleanData.users) && cleanData.users.length > 0) {
      setUsers(cleanData.users);
      // Sync active logged-in user session from authoritative server user list (e.g. renewed subscription/branches)
      setUser(prevUser => {
        if (!prevUser) return prevUser;
        const matched = cleanData.users.find((u: any) =>
          (prevUser.id && u?.id === prevUser.id) ||
          (prevUser.username && String(u?.username || '').toLowerCase().trim() === String(prevUser.username).toLowerCase().trim())
        );
        if (!matched) return prevUser;
        const mergedActiveUser: User = {
          ...prevUser,
          ...matched,
          tenantId: matched.tenantId || prevUser.tenantId || activeTenantIdRef.current || 'default',
        };
        try {
          sessionStorage.setItem(STORAGE_PREFIX + 'user_session', JSON.stringify(mergedActiveUser));
          localStorage.setItem(STORAGE_PREFIX + 'user_session', JSON.stringify(mergedActiveUser));
        } catch {}
        return mergedActiveUser;
      });
    }
    if (cleanData.products !== undefined) setProducts(cleanData.products);
    if (cleanData.categories !== undefined) setCategories(cleanData.categories);
    if (cleanData.units !== undefined) setUnits(cleanData.units);
    if (cleanData.sales !== undefined) setSales(cleanData.sales);
    if (cleanData.customers !== undefined) setCustomers(cleanData.customers);
    if (cleanData.expenses !== undefined) setExpenses(cleanData.expenses);
    if (cleanData.expenseCategories !== undefined) setExpenseCategories(cleanData.expenseCategories);
    if (cleanData.logs !== undefined) setLogs(cleanData.logs);
    if (cleanData.returns !== undefined) setReturns(cleanData.returns);
    if (cleanData.suppliers !== undefined) setSuppliers(cleanData.suppliers);
    if (cleanData.purchaseOrders !== undefined) setPurchaseOrders(cleanData.purchaseOrders);
    if (cleanData.returnPurchaseOrders !== undefined) setReturnPurchaseOrders(cleanData.returnPurchaseOrders);
    if (cleanData.employees !== undefined) setEmployees(cleanData.employees);
    if (cleanData.payrollRecords !== undefined) setPayrollRecords(cleanData.payrollRecords);
    if (cleanData.attendanceRecords !== undefined) setAttendanceRecords(cleanData.attendanceRecords);
    if (cleanData.customerComplaints !== undefined) setCustomerComplaints(cleanData.customerComplaints);
    if (cleanData.stockAdjustments !== undefined) setStockAdjustments(cleanData.stockAdjustments);
    if (cleanData.branchTransfers !== undefined) setBranchTransfers(cleanData.branchTransfers);

    // Update lastSyncedDataRef with full merged snapshot shape so incoming server data never triggers an echo POST /api/store
    try {
      const mergedSnapshot = sanitizeStoreForBusinessType(
        {
          ...latestStoreDataRef.current,
          ...cleanData,
          users: Array.isArray(cleanData.users) && cleanData.users.length > 0 ? cleanData.users : latestStoreDataRef.current.users,
            settings: cleanData.settings
            ? {
                ...latestStoreDataRef.current.settings,
                ...cleanData.settings,
                branches:
                  Array.isArray(cleanData.settings.branches) && cleanData.settings.branches.length > 0
                    ? cleanData.settings.branches
                    : (cleanData.settings.tenantId && cleanData.settings.tenantId !== latestStoreDataRef.current.settings?.tenantId
                        ? []
                        : latestStoreDataRef.current.settings?.branches),
              }
            : latestStoreDataRef.current.settings,
        },
        currentBType
      );
      lastSyncedDataRef.current = JSON.stringify(mergedSnapshot);
    } catch (e) {}
  };

  const pullPartitionFromServer = async (
    targetType: BusinessType,
    overrideTenantId?: string,
    options?: { forceServerTruth?: boolean }
  ): Promise<boolean> => {
    const tId = overrideTenantId || activeTenantIdRef.current || 'default';
    const forceTruth = Boolean(options?.forceServerTruth);
    if (!forceTruth && readSyncMeta(tId, targetType).dirty) {
      await syncOfflineChangesNow();
      return true;
    }
    isHydratingPartitionRef.current = true;
    try {
      const response = await authFetch('/api/store?bType=' + encodeURIComponent(targetType) + '&tenantId=' + encodeURIComponent(tId), {
        headers: { 'Cache-Control': 'no-cache' }
      });
      if (response.status === 401 && tId !== 'default') {
        setSessionToken(null);
        setUser(null);
        activeTenantIdRef.current = 'default';
        lastPersistedSlicesRef.current = {};
        setSettings(prev => ({
          ...DEFAULT_SETTINGS,
          language: prev.language,
          platformSiteInfo: prev.platformSiteInfo,
          subscriptionPricing: prev.subscriptionPricing,
          defaultTrialDays: prev.defaultTrialDays,
        }));
        safeLocalRemove(STORAGE_PREFIX + 'settings');
        safeSessionRemove(STORAGE_PREFIX + 'user_session');
        safeLocalRemove(STORAGE_PREFIX + 'user_session');
        return false;
      }
      if (response.ok) {
        setIsOnline(true);
        const etag = response.headers.get('ETag');
        if (etag) storeEtagRef.current = etag;
        const data = await response.json();
        if (data && typeof data === 'object' && (forceTruth || !readSyncMeta(tId, targetType).dirty)) {
          applyStoreData(data, targetType);
          return true;
        }
      }
      return false;
    } catch (err) {
      setIsOnline(false);
      console.warn(`Partition pull for ${tId}/${targetType} fell back to local storage.`, err);
      return false;
    } finally {
      setTimeout(() => {
        isHydratingPartitionRef.current = false;
      }, 450);
    }
  };

  const syncOfflineChangesNow = async (
    overridePassword?: string
  ): Promise<{ success: boolean; message?: string; needsReauth?: boolean }> => {
    const sw = (latestStoreDataRef.current?.settings?.language || settings?.language) === 'sw';
    if (isSyncingOfflineRef.current) {
      return {
        success: false,
        message: sw ? 'Usawazishaji tayari unaendelea...' : 'Sync is already in progress...',
      };
    }

    const currentTenant = activeTenantIdRef.current || 'default';
    const currentBType = (activeBusinessTypeRef.current || latestStoreDataRef.current?.settings?.businessType || settings?.businessType || 'RETAIL') as BusinessType;
    const isVendorAccount = user?.role === UserRole.VENDOR || user?.username === 'vendor';
    const requiresToken = true;

    const serverUp = await checkServerReachable();
    if (!serverUp) {
      setIsOnline(false);
      const msg = sw
        ? 'Bado hauna intaneti — mabadiliko yako yamehifadhiwa salama offline.'
        : 'Still offline — your changes remain safely stored locally.';
      setSyncError(msg);
      return { success: false, message: msg };
    }
    setIsOnline(true);

    if (requiresToken && !getSessionToken() && !overridePassword) {
      const restoredToken = await refreshSessionToken();
      if (restoredToken) {
        setNeedsReauthToSync(false);
      }
    }

    if (requiresToken && !getSessionToken()) {
      if (overridePassword && user?.username) {
        try {
          const loginRes = await fetch('/api/auth/login', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
            body: JSON.stringify({
              username: user.username,
              password: overridePassword,
              preferredBusinessType: currentBType,
              chosenTenantId: currentTenant,
            }),
          });
          if (loginRes.ok) {
            const loginJson = await loginRes.json();
            if (loginJson.success && loginJson.token) {
              setSessionToken(loginJson.token);
              setNeedsReauthToSync(false);
              saveOfflineAuthProfile({
                tenantId: loginJson.tenantId || currentTenant,
                businessType: currentBType,
                businessName: loginJson.user?.businessName || settings?.storeName || '',
                ownerName: loginJson.user?.name || user.name || user.username,
                username: user.username,
                user: loginJson.user || user,
                password: overridePassword,
              }).catch(() => {});
            } else {
              const errMsg = sw ? 'Neno la siri si sahihi.' : 'Incorrect password.';
              setSyncError(errMsg);
              setNeedsReauthToSync(true);
              return { success: false, needsReauth: true, message: errMsg };
            }
          } else {
            const errMsg = sw ? 'Neno la siri si sahihi.' : 'Incorrect password.';
            setSyncError(errMsg);
            setNeedsReauthToSync(true);
            return { success: false, needsReauth: true, message: errMsg };
          }
        } catch {
          const errMsg = sw ? 'Imeshindwa kuthibitisha akaunti.' : 'Could not verify account online.';
          setSyncError(errMsg);
          return { success: false, needsReauth: true, message: errMsg };
        }
      } else {
        setNeedsReauthToSync(true);
        const msg = sw
          ? 'Ingiza neno la siri ili kusawazisha data za offline kwenda server.'
          : 'Enter your password to unlock and sync offline changes.';
        return { success: false, needsReauth: true, message: msg };
      }
    }

    isSyncingOfflineRef.current = true;
    setIsSyncingOffline(true);
    setSyncError(null);

    try {
      const snapshot = latestStoreDataRef.current;
      const cleanStore = sanitizeStoreForBusinessType(snapshot, currentBType);
      const meta = readSyncMeta(currentTenant, currentBType);

      const branchWasEdited = branchEditedSinceSyncRef.current;
      const syncHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Client-Id': clientIdRef.current,
      };
      if (branchWasEdited) {
        syncHeaders['X-Branch-Edited'] = '1';
      }

      const res = await authFetch(
        '/api/store/sync-offline?bType=' + encodeURIComponent(currentBType) + '&tenantId=' + encodeURIComponent(currentTenant),
        {
          method: 'POST',
          headers: syncHeaders,
          body: JSON.stringify({
            data: cleanStore,
            bType: currentBType,
            deletedIds: meta.deletedIds || {},
          }),
        }
      );

      if (res.status === 401 && requiresToken) {
        setSessionToken(null);
        setNeedsReauthToSync(true);
        const msg = sw ? 'Kipindi kimeisha — ingiza neno la siri kusawazisha.' : 'Session expired — enter password to sync.';
        setSyncError(msg);
        return { success: false, needsReauth: true, message: msg };
      }

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        const msg = errBody?.error || (sw ? 'Usawazishaji umeshindwa.' : 'Sync failed.');
        setSyncError(msg);
        return { success: false, message: msg };
      }

      const json = await res.json();
      if (json.etag) storeEtagRef.current = json.etag;
      if (branchWasEdited) branchEditedSinceSyncRef.current = false;
      pendingDeletedUserIdsRef.current.clear();
      if (json.mergedStore && typeof json.mergedStore === 'object') {
        applyStoreData(json.mergedStore, currentBType);
      } else {
        lastSyncedDataRef.current = JSON.stringify(cleanStore);
      }

      const syncedTime = json.syncedAt || new Date().toISOString();
      clearSyncMeta(currentTenant, currentBType, syncedTime);
      setPendingSyncCount(0);
      setLastSyncedAt(syncedTime);
      setSyncError(null);
      setNeedsReauthToSync(false);
      setIsOnline(true);
      return { success: true };
    } catch (err: any) {
      setIsOnline(false);
      const msg = sw ? 'Mtandao umekatika wakati wa kusawazisha.' : 'Network interrupted during sync.';
      setSyncError(msg);
      return { success: false, message: msg };
    } finally {
      isSyncingOfflineRef.current = false;
      setIsSyncingOffline(false);
    }
  };

  // Fetch initial system state quickly and non-blockingly, preserving offline sessions & dirty edits
  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();

    const fetchStore = async () => {
      let activeType = (activeBusinessTypeRef.current || settings?.businessType || 'RETAIL') as BusinessType;
      let activeTenant = activeTenantIdRef.current || 'default';

      // Restore in-memory Bearer token from verified HttpOnly session cookie after page refresh
      const savedUserRole = user?.role;
      const needsToken = activeTenant !== 'default' || savedUserRole === UserRole.VENDOR || Boolean(user);
      if (needsToken && !getSessionToken()) {
        let sessionRestored = false;
        let serverExplicitlyUnauth = false;
        let networkReachable = true;

        try {
          const sessRes = await fetch('/api/auth/session', {
            method: 'GET',
            credentials: 'include',
            signal: controller.signal,
            headers: { 'Cache-Control': 'no-cache', 'X-Requested-With': 'XMLHttpRequest' },
          });
          if (sessRes.ok) {
            const sessData = await sessRes.json().catch(() => null);
            if (sessData?.authenticated && sessData?.token) {
              setSessionToken(sessData.token);
              sessionRestored = true;
              if (sessData.tenantId) {
                activeTenant = sessData.tenantId;
                activeTenantIdRef.current = activeTenant;
              }
              if (sessData.businessType && !activeBusinessTypeRef.current) {
                activeType = sessData.businessType as BusinessType;
                activeBusinessTypeRef.current = activeType;
              }
              if (sessData.user && isMounted) {
                const restoredUser: User = {
                  ...sessData.user,
                  name: sessData.user?.name || sessData.user?.username || 'User',
                  permissions: Array.isArray(sessData.user?.permissions) ? sessData.user.permissions : [],
                  tenantId: activeTenant
                };
                setUser(restoredUser);
                safeSessionSet(STORAGE_PREFIX + 'user_session', JSON.stringify(restoredUser));
                safeLocalSet(STORAGE_PREFIX + 'user_session', JSON.stringify(restoredUser));
              }
            } else if (sessData && sessData.authenticated === false) {
              serverExplicitlyUnauth = true;
            }
          }
        } catch {
          networkReachable = false;
        }

        if (!sessionRestored && (activeTenant !== 'default' || savedUserRole === UserRole.VENDOR)) {
          const serverUp = networkReachable
            ? ((typeof navigator === 'undefined' || navigator.onLine) ? await checkServerReachable() : false)
            : false;

          if (!serverUp) {
            if (isMounted) {
              setIsOnline(false);
              setNeedsReauthToSync(true);
              refreshSyncIndicators(activeTenant, activeType);
              isInitialStoreLoadedRef.current = true;
              setIsLoading(false);
            }
            return;
          }

          if (serverExplicitlyUnauth && isMounted) {
            setUser(null);
            setTempUser(null);
            activeTenantIdRef.current = 'default';
            lastPersistedSlicesRef.current = {};
            setSettings(prev => ({
              ...DEFAULT_SETTINGS,
              language: prev.language,
              platformSiteInfo: prev.platformSiteInfo,
              subscriptionPricing: prev.subscriptionPricing,
              defaultTrialDays: prev.defaultTrialDays,
            }));
            safeLocalRemove(STORAGE_PREFIX + 'settings');
            safeSessionRemove(STORAGE_PREFIX + 'user_session');
            safeLocalRemove(STORAGE_PREFIX + 'user_session');
            isInitialStoreLoadedRef.current = true;
            setIsLoading(false);
            return;
          }
        }
      }

      try {
        const [response, settingsRes] = await Promise.all([
          authFetch('/api/store?bType=' + encodeURIComponent(activeType) + '&tenantId=' + encodeURIComponent(activeTenant), {
            signal: controller.signal,
            headers: { 'Cache-Control': 'no-cache' }
          }),
          authFetch('/api/settings', {
            signal: controller.signal,
            headers: { 'Cache-Control': 'no-cache' }
          }).catch(() => null)
        ]);

        if (response.status === 401 && activeTenant !== 'default' && isMounted) {
          setSessionToken(null);
          if (readSyncMeta(activeTenant, activeType).dirty) {
            setNeedsReauthToSync(true);
            refreshSyncIndicators(activeTenant, activeType);
          } else {
            setUser(null);
            activeTenantIdRef.current = 'default';
            lastPersistedSlicesRef.current = {};
            setSettings(prev => ({
              ...DEFAULT_SETTINGS,
              language: prev.language,
              platformSiteInfo: prev.platformSiteInfo,
              subscriptionPricing: prev.subscriptionPricing,
              defaultTrialDays: prev.defaultTrialDays,
            }));
            safeLocalRemove(STORAGE_PREFIX + 'settings');
            safeSessionRemove(STORAGE_PREFIX + 'user_session');
            safeLocalRemove(STORAGE_PREFIX + 'user_session');
          }
          return;
        }

        let globalServerSettings = null;
        if (settingsRes && settingsRes.ok) {
          const sJson = await settingsRes.json();
          if (sJson && sJson.settings) globalServerSettings = sJson.settings;
        }

        if (response.ok) {
          if (isMounted) setIsOnline(true);
          const etag = response.headers.get('ETag');
          if (etag) storeEtagRef.current = etag;
          const data = await response.json();
          if (isMounted && data && typeof data === 'object') {
            const localMeta = readSyncMeta(activeTenant, activeType);
            if (localMeta.dirty) {
              // Unsynced offline work exists: do NOT clobber local state; reconcile instead
              refreshSyncIndicators(activeTenant, activeType);
              setTimeout(() => {
                syncOfflineChangesNow().catch(() => {});
              }, 300);
            } else {
              if (globalServerSettings) {
                const platformTrialDays = Number(
                  globalServerSettings.defaultTrialDays ??
                  globalServerSettings.subscriptionPricing?.trialDurationDays ??
                  14
                );
                data.settings = {
                  ...(data.settings || {}),
                  tenantId: data.settings?.tenantId || activeTenant,
                  defaultTrialDays: platformTrialDays,
                  subscriptionPricing: {
                    ...(data.settings?.subscriptionPricing || {}),
                    ...(globalServerSettings.subscriptionPricing || {}),
                    packages: {
                      ...(data.settings?.subscriptionPricing?.packages || {}),
                      ...(globalServerSettings.subscriptionPricing?.packages || {}),
                    },
                    trialDurationDays: platformTrialDays,
                  },
                  ...(globalServerSettings.platformSiteInfo ? { platformSiteInfo: globalServerSettings.platformSiteInfo } : {}),
                  ...(globalServerSettings.daliPayConfig ? { daliPayConfig: globalServerSettings.daliPayConfig } : {}),
                  businessType: activeType
                };
              }
              applyStoreData(data, activeType);
            }
          }
        } else if (globalServerSettings && isMounted) {
          const platformTrialDays = Number(
            globalServerSettings.defaultTrialDays ??
            globalServerSettings.subscriptionPricing?.trialDurationDays ??
            14
          );
          setSettings(prev => ({
            ...prev,
            defaultTrialDays: platformTrialDays,
            subscriptionPricing: {
              ...(prev.subscriptionPricing || {
                monthlyFeeTZS: 30000,
                quarterlyFeeTZS: 80000,
                semiAnnualFeeTZS: 150000,
                annualFeeTZS: 280000,
                trialDurationDays: platformTrialDays,
              }),
              ...(globalServerSettings.subscriptionPricing || {}),
              packages: {
                ...(prev.subscriptionPricing?.packages || {}),
                ...(globalServerSettings.subscriptionPricing?.packages || {}),
              },
              trialDurationDays: platformTrialDays,
            },
            ...(globalServerSettings.platformSiteInfo ? { platformSiteInfo: globalServerSettings.platformSiteInfo } : {}),
            ...(globalServerSettings.daliPayConfig ? { daliPayConfig: globalServerSettings.daliPayConfig } : {}),
          }));
        }
      } catch (err: any) {
        if (err.name !== 'AbortError' && isMounted) {
          setIsOnline(false);
          refreshSyncIndicators(activeTenant, activeType);
          console.warn("Fast initial store fetch completed with offline fallback.");
        }
      } finally {
        if (isMounted) {
          isInitialStoreLoadedRef.current = true;
          setIsLoading(false);
        }
      }
    };

    fetchStore();

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, []);

  // Listen for real-time updates from server via SSE with ETag 304, tenant isolation, self-echo suppression, and exponential backoff
  useEffect(() => {
    let eventSource: EventSource | null = null;
    let pollInterval: ReturnType<typeof setInterval> | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let sseActive = false;
    let reconnectAttempt = 0;
    let disposed = false;

    const triggerFetch = async () => {
      const activeType = (activeBusinessTypeRef.current || settings?.businessType || 'RETAIL') as BusinessType;
      const activeTenant = activeTenantIdRef.current || 'default';
      if (readSyncMeta(activeTenant, activeType).dirty) {
        // Never overwrite unsynced offline changes with stale server pull
        return;
      }
      if (activeTenant !== 'default' && !getSessionToken()) {
        const restored = await refreshSessionToken();
        if (!restored) return;
      }
      try {
        const storeHeaders: Record<string, string> = { 'Cache-Control': 'no-cache' };
        if (storeEtagRef.current) {
          storeHeaders['If-None-Match'] = storeEtagRef.current;
        }

        const response = await authFetch('/api/store?bType=' + encodeURIComponent(activeType) + '&tenantId=' + encodeURIComponent(activeTenant), {
          headers: storeHeaders
        });

        // 304 Not Modified: Zero bytes downloaded and zero JSON parsing overhead!
        if (response.status === 304) {
          setIsOnline(true);
          return;
        }
        if (response.status === 401 && activeTenant !== 'default') {
          setSessionToken(null);
          if (readSyncMeta(activeTenant, activeType).dirty) {
            setNeedsReauthToSync(true);
          } else {
            setUser(null);
            activeTenantIdRef.current = 'default';
            lastPersistedSlicesRef.current = {};
            setSettings(prev => ({
              ...DEFAULT_SETTINGS,
              language: prev.language,
              platformSiteInfo: prev.platformSiteInfo,
              subscriptionPricing: prev.subscriptionPricing,
              defaultTrialDays: prev.defaultTrialDays,
            }));
            safeLocalRemove(STORAGE_PREFIX + 'settings');
            sessionStorage.removeItem(STORAGE_PREFIX + 'user_session');
            localStorage.removeItem(STORAGE_PREFIX + 'user_session');
          }
          return;
        }

        if (response.ok) {
          setIsOnline(true);
          const newEtag = response.headers.get('ETag');
          if (newEtag) storeEtagRef.current = newEtag;
          const data = await response.json();
          if (data && Object.keys(data).length > 0 && !readSyncMeta(activeTenant, activeType).dirty) {
            const dataStr = JSON.stringify(data);
            if (dataStr !== lastSyncedDataRef.current) {
              applyStoreData(data, activeType);
            }
          }
        }
      } catch {
        setIsOnline(false);
      }
    };

    const startPolling = () => {
      if (pollInterval || disposed) return;
      pollInterval = setInterval(async () => {
        if (sseActive || document.visibilityState === 'hidden') return;
        await triggerFetch();
      }, 15000);
    };

    const connectSSE = () => {
      if (disposed) return;
      try {
        eventSource = new EventSource("/api/updates");
        
        eventSource.onopen = () => {
          sseActive = true;
          setIsOnline(true);
          reconnectAttempt = 0;
          if (pollInterval) {
            clearInterval(pollInterval);
            pollInterval = null;
          }
        };

        eventSource.onmessage = async (event) => {
          try {
            const message = JSON.parse(event.data);
            if (message.type === "announcement_updated") {
              window.dispatchEvent(
                new CustomEvent("nexus-announcement-updated", {
                  detail: message.announcement || null,
                })
              );
              return;
            }
            if (message.type === "sale_created" && message.sale) {
              const currentTenant = activeTenantIdRef.current || 'default';
              if (message.tenantId && message.tenantId !== currentTenant) {
                return;
              }
              const liveSettings = latestStoreDataRef.current?.settings || settings;
              void notifySaleCreated(message.sale, {
                tenantId: currentTenant,
                language: liveSettings?.language || 'sw',
                currency: message.sale.currency || liveSettings?.currency || 'TZS',
                storeName: liveSettings?.storeName,
              });
              if (!message.sourceClientId || message.sourceClientId !== clientIdRef.current) {
                await triggerFetch();
              }
              return;
            }
            if (message.type === "store_updated") {
              const currentTenant = activeTenantIdRef.current || 'default';
              if (message.tenantId && message.tenantId !== currentTenant) {
                return;
              }
              if (message.sourceClientId && message.sourceClientId === clientIdRef.current) {
                if (message.etag) storeEtagRef.current = message.etag;
                return;
              }
              if (message.etag && message.etag === storeEtagRef.current) {
                return;
              }
              const currentType = activeBusinessTypeRef.current || settings.businessType;
              if (message.subType === 'settings_updated' || !message.businessType || message.businessType === currentType) {
                await triggerFetch();
              }
            }
          } catch (e) {
            console.error("Error reading update event message:", e);
          }
        };

        eventSource.onerror = () => {
          sseActive = false;
          if (eventSource) {
            eventSource.close();
            eventSource = null;
          }
          startPolling();
          const delay = Math.min(30000, 3000 * Math.pow(2, reconnectAttempt));
          reconnectAttempt = Math.min(reconnectAttempt + 1, 5);
          if (!disposed) {
            reconnectTimer = setTimeout(connectSSE, delay);
          }
        };
      } catch {
        startPolling();
      }
    };

    const handleDbRestored = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail || {};
      const bType = (detail.businessType || activeBusinessTypeRef.current || 'RETAIL') as BusinessType;
      const tId = detail.tenantId || activeTenantIdRef.current || 'default';
      clearSyncMeta(tId, bType);
      refreshSyncIndicators(tId, bType);
      storeEtagRef.current = null;
      lastSyncedDataRef.current = '';
      pullPartitionFromServer(bType, tId);
    };

    window.addEventListener('nexus:database-restored', handleDbRestored);
    connectSSE();

    return () => {
      disposed = true;
      window.removeEventListener('nexus:database-restored', handleDbRestored);
      if (eventSource) eventSource.close();
      if (pollInterval) clearInterval(pollInterval);
      if (reconnectTimer) clearTimeout(reconnectTimer);
    };
  }, [user?.id, user?.tenantId]);

  // Auto-enroll this device into Web Push for the business owner's account & bridge SW push events
  useEffect(() => {
    bindServiceWorkerSaleListener(() => ({
      tenantId: activeTenantIdRef.current || settings?.tenantId || 'default',
      language: latestStoreDataRef.current?.settings?.language || settings?.language || 'sw',
      storeName: latestStoreDataRef.current?.settings?.storeName || settings?.storeName,
    }));
    if (!user || user.role === UserRole.VENDOR || user.username === 'vendor') return;
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      void syncPushSubscriptionWithServer({ language: settings?.language || 'sw' });
    }
  }, [user?.id, user?.tenantId, user?.role]);

  // Online/Offline browser watcher + automatic reconnect sync loop
  useEffect(() => {
    let disposed = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const runReconnectCheck = async (retryOnFail = false, forceSyncAttempt = false) => {
      if (disposed || document.visibilityState === 'hidden') return;
      const serverUp = await checkServerReachable();
      if (disposed) return;

      if (!serverUp) {
        setIsOnline(false);
        if (retryOnFail) {
          if (retryTimer) clearTimeout(retryTimer);
          retryTimer = setTimeout(() => {
            void runReconnectCheck(false, forceSyncAttempt);
          }, 2500);
        }
        return;
      }

      const wasOffline = !isOnlineRef.current;
      setIsOnline(true);
      const tId = activeTenantIdRef.current || 'default';
      const bType = activeBusinessTypeRef.current || 'RETAIL';
      const meta = readSyncMeta(tId, bType);
      if (meta.dirty && !isSyncingOfflineRef.current && (forceSyncAttempt || wasOffline || !needsReauthToSyncRef.current)) {
        syncOfflineChangesNow().catch(() => {});
      }
    };

    const handleOnline = () => {
      void runReconnectCheck(true, true);
    };

    const handleOffline = () => {
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      setIsOnline(false);
    };

    const handleResume = () => {
      if (document.visibilityState === 'hidden') return;
      void runReconnectCheck(false, false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', handleResume);
    document.addEventListener('visibilitychange', handleResume);

    const probeInterval = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      const tId = activeTenantIdRef.current || 'default';
      const bType = activeBusinessTypeRef.current || 'RETAIL';
      const meta = readSyncMeta(tId, bType);
      if (isOnlineRef.current && !meta.dirty) return;
      if (isOnlineRef.current && meta.dirty && needsReauthToSyncRef.current) return;
      void runReconnectCheck(false, false);
    }, 6000);

    return () => {
      disposed = true;
      if (retryTimer) clearTimeout(retryTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
      clearInterval(probeInterval);
    };
  }, []);
  
  // Design-aligned Custom Confirmation Dialog State
  const [confirmDialog, setConfirmDialog] = useState<{
      isOpen: boolean;
      title: string;
      message: string;
      onConfirm: () => void;
      confirmText?: string;
      cancelText?: string;
      onCancel?: () => void;
  }>({
      isOpen: false,
      title: '',
      message: '',
      onConfirm: () => {},
      confirmText: 'Okey',
      cancelText: 'Cancel'
  });

  const showConfirm = (title: string, message: string, onConfirm: () => void, confirmText = 'Okey', cancelText?: string, onCancel?: () => void) => {
      setConfirmDialog({
          isOpen: true,
          title,
          message,
          onConfirm: () => {
              setConfirmDialog(p => ({ ...p, isOpen: false }));
              onConfirm();
          },
          confirmText,
          cancelText,
          onCancel: onCancel ? () => {
              setConfirmDialog(p => ({ ...p, isOpen: false }));
              onCancel();
          } : undefined
      });
  };

  const showAlert = (title: string, message: string, onOk?: () => void) => {
      setConfirmDialog({
          isOpen: true,
          title,
          message,
          onConfirm: () => {
              if (onOk) onOk();
              setConfirmDialog(p => ({ ...p, isOpen: false }));
          },
          confirmText: 'Okey',
          cancelText: undefined
      });
  };

  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 60000); 
    return () => clearInterval(interval);
  }, []);

  // Synchronize state changes to localStorage and backend server with debounced coalescing
  useEffect(() => {
    // CRITICAL MULTI-TENANT GUARD: Never persist or push store state when logged out.
    // Otherwise logging out of a real tenant (ten_*) would leak that tenant's users/settings into "default"!
    if (!user) return;

    const currentTenant = user.tenantId || activeTenantIdRef.current || 'default';
    // Refuse to write if in-memory settings belong to a different tenant than the active session
    if (settings?.tenantId && settings.tenantId !== currentTenant) {
      return;
    }

    const dataToSave = {
      users,
      products,
      categories,
      units,
      sales,
      customers,
      expenses,
      expenseCategories,
      logs,
      returns,
      suppliers,
      purchaseOrders,
      returnPurchaseOrders,
      settings,
      employees,
      payrollRecords,
      attendanceRecords,
      customerComplaints,
      stockAdjustments,
      branchTransfers
    };

    const currentBType = (activeBusinessTypeRef.current || settings?.businessType || 'RETAIL') as BusinessType;

    // 1. Debounced localStorage write (prevents blocking UI thread on every keystroke/click)
    const localSaveId = setTimeout(() => {
      persistToLocalStorage(dataToSave, currentBType, currentTenant);
    }, 250);

    const handlePageHide = () => {
      persistToLocalStorage(dataToSave, currentBType, currentTenant);
    };
    window.addEventListener('pagehide', handlePageHide);

    // 2. Only push to server if initial store load has finished and partition is not currently hydrating
    if (!isInitialStoreLoadedRef.current || isLoading || isHydratingPartitionRef.current) {
      return () => {
        clearTimeout(localSaveId);
        window.removeEventListener('pagehide', handlePageHide);
      };
    }

    const controller = new AbortController();
    const debounceId = setTimeout(async () => {
      if (isHydratingPartitionRef.current) return;
      if (activeTenantIdRef.current && activeTenantIdRef.current !== currentTenant) return;
      const cleanStore = sanitizeStoreForBusinessType(dataToSave, currentBType);
      const dataStr = JSON.stringify(cleanStore);
      if (dataStr === lastSyncedDataRef.current && !readSyncMeta(currentTenant, currentBType).dirty) {
        return;
      }

      const isOfflineNow = typeof navigator !== 'undefined' && !navigator.onLine;
      let missingAuthToken = !getSessionToken();

      if (!isOfflineNow && missingAuthToken) {
        const restoredToken = await refreshSessionToken();
        if (restoredToken) {
          missingAuthToken = false;
          setNeedsReauthToSync(false);
        }
      }

      if (isOfflineNow || missingAuthToken) {
        const nextMeta = markOfflineDirty(currentTenant, currentBType);
        setPendingSyncCount(Math.max(1, nextMeta.pendingChanges));
        if (isOfflineNow) setIsOnline(false);
        if (missingAuthToken) setNeedsReauthToSync(true);
        return;
      }

      const deletedUserIds = Array.from(pendingDeletedUserIdsRef.current);
      const branchWasEdited = branchEditedSinceSyncRef.current;
      const postHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Client-Id': clientIdRef.current,
      };
      if (deletedUserIds.length > 0) {
        postHeaders['X-Deleted-User-Ids'] = deletedUserIds.join(',');
      }
      if (branchWasEdited) {
        postHeaders['X-Branch-Edited'] = '1';
      }

      try {
        const res = await authFetch('/api/store?bType=' + encodeURIComponent(currentBType) + '&tenantId=' + encodeURIComponent(currentTenant), {
          method: 'POST',
          headers: postHeaders,
          body: dataStr,
          signal: controller.signal
        });
        if (res.ok) {
          lastSyncedDataRef.current = dataStr;
          deletedUserIds.forEach(id => pendingDeletedUserIdsRef.current.delete(id));
          if (branchWasEdited) branchEditedSinceSyncRef.current = false;
          const resEtag = res.headers.get('ETag');
          if (resEtag) storeEtagRef.current = resEtag;
          const nowIso = new Date().toISOString();
          clearSyncMeta(currentTenant, currentBType, nowIso);
          setPendingSyncCount(0);
          setLastSyncedAt(nowIso);
          setSyncError(null);
          setIsOnline(true);
        } else {
          const nextMeta = markOfflineDirty(currentTenant, currentBType);
          setPendingSyncCount(Math.max(1, nextMeta.pendingChanges));
          if (res.status === 401 && currentTenant !== 'default') {
            setSessionToken(null);
            setNeedsReauthToSync(true);
          }
        }
      } catch (err: any) {
        if (err.name !== 'AbortError') {
          const nextMeta = markOfflineDirty(currentTenant, currentBType);
          setPendingSyncCount(Math.max(1, nextMeta.pendingChanges));
          setIsOnline(false);
          console.warn("Offline change queued locally; will sync when connection resumes.");
        }
      }
    }, 350); // Coalesces rapid consecutive state mutations into a single server write

    return () => {
      clearTimeout(localSaveId);
      clearTimeout(debounceId);
      window.removeEventListener('pagehide', handlePageHide);
      controller.abort();
    };
  }, [
    user,
    isLoading,
    users,
    products,
    categories,
    units,
    sales,
    customers,
    expenses,
    expenseCategories,
    logs,
    returns,
    suppliers,
    purchaseOrders,
    returnPurchaseOrders,
    settings,
    employees,
    payrollRecords,
    attendanceRecords,
    customerComplaints,
    stockAdjustments,
    branchTransfers
  ]);
  
  const logAction = (type: LogEntry['type'], description: string, actor?: User, overrideBranch?: { id: string; name: string }) => {
      const currentUser = actor || user;
      const newLog: LogEntry = {
          id: Math.random().toString(36).substr(2, 9),
          timestamp: new Date().toISOString(),
          userId: currentUser?.id || 'system',
          userName: currentUser?.name || 'System',
          type,
          description,
          branchId: overrideBranch?.id || activeBranch.id,
          branchName: overrideBranch?.name || activeBranch.name
      };
      setLogs(prev => [newLog, ...prev].slice(0, 1000));
  };

  const ALL_SYSTEM_BUSINESS_TYPES_LIST: BusinessType[] = [
    'RETAIL',
    'CAR_WASH',
    'RESTAURANT',
    'PHARMACY',
    'STATIONERY',
    'MICROFINANCE'
  ];

  const isMasterAdminAccount = (u: User | null | undefined, tenantId?: string): boolean => {
    if (!u) return false;
    const uname = String(u.username || '').toLowerCase().trim();
    const resolvedTenant = tenantId || u.tenantId || 'default';
    return (
      u.role === UserRole.ADMIN &&
      uname === 'admin' &&
      !u.businessName &&
      !u.userSubscription &&
      resolvedTenant === 'default'
    );
  };

  const login = (username: string, password: string, chosenBusinessType?: BusinessType) => {
      const cleanUsername = username.toLowerCase().trim();
      const cleanPassword = password.trim();
      const u = users.find(u => u.username.toLowerCase().trim() === cleanUsername);
      const isValid = u && (
          u.password === password || 
          u.password === cleanPassword || 
          u.password?.trim() === cleanPassword || 
          (!u.password && (password === DEFAULT_PASSWORD || cleanPassword === DEFAULT_PASSWORD))
      );
      if (isValid) {
          const activeTenant = u.tenantId || activeTenantIdRef.current || 'default';
          const effectiveAllowed = isMasterAdminAccount(u, activeTenant)
            ? ALL_SYSTEM_BUSINESS_TYPES_LIST
            : u.allowedBusinessTypes;
          const userWithAllowed: User = effectiveAllowed
            ? { ...u, allowedBusinessTypes: effectiveAllowed }
            : u;

          if (u.requiresPasswordChange) {
              setTempUser(userWithAllowed);
              return { success: true, requireChange: true };
          } else {
              if (effectiveAllowed && effectiveAllowed.length > 1 && !chosenBusinessType) {
                  setTempUser(userWithAllowed);
                  return { success: true, requireChange: false, requireBusinessTypeSelection: true, allowedBusinessTypes: effectiveAllowed };
              }
              
              const finalType = chosenBusinessType || (effectiveAllowed && effectiveAllowed.length === 1 ? effectiveAllowed[0] : settings.businessType);
              const isVendorUser = u.role === UserRole.VENDOR || u.username === 'vendor';
              const isMasterAdmin = isMasterAdminAccount(userWithAllowed, activeTenant);
              const userBranchIds = !isVendorUser
                ? (Array.isArray(u.allowedBranchIds) && u.allowedBranchIds.length > 0
                    ? u.allowedBranchIds
                    : (u.branchId ? [u.branchId] : []))
                : [];
              const enforcedBranchId = userBranchIds.length > 0 && !userBranchIds.includes(settings.activeBranchId || '')
                ? userBranchIds[0]
                : undefined;

              const prevSettingsTenant = settings.tenantId || 'default';
              const switchingTenantLocal = activeTenant !== prevSettingsTenant;
              const safeLocalBranches = !switchingTenantLocal
                ? filterBranchesForTenant(settings.branches, activeTenant)
                : [];
              const hydratedSettings: SystemSettings = {
                ...(switchingTenantLocal ? { ...DEFAULT_SETTINGS, language: settings.language, platformSiteInfo: settings.platformSiteInfo, subscriptionPricing: settings.subscriptionPricing, defaultTrialDays: settings.defaultTrialDays } : settings),
                tenantId: activeTenant,
                businessType: finalType || settings.businessType,
                ...(safeLocalBranches.length > 0
                  ? { branches: safeLocalBranches }
                  : {
                      branches: [{
                        id: getDefaultMainBranchId(activeTenant),
                        tenantId: activeTenant,
                        name: (!isVendorUser && u.businessName) ? `${u.businessName} (Tawi Kuu)` : 'Tawi Kuu (Headquarters)',
                        code: 'BR-01',
                        phone: u.phone || '',
                        email: (u as any).email || '',
                        address: u.address || (activeTenant === 'default' ? 'Tanzania' : ''),
                        managerName: u.name || u.username || 'Meneja Mkuu',
                        isMain: true,
                        status: 'ACTIVE',
                        createdAt: new Date().toISOString(),
                      }],
                    }),
                ...(isMasterAdmin
                  ? { storeName: getMasterAdminBusinessName(finalType || settings.businessType) }
                  : (!isVendorUser && u.businessName ? { storeName: u.businessName } : {})),
                ...(!isVendorUser && u.userSubscription ? { subscription: u.userSubscription } : {}),
                ...(!isVendorUser && u.userLicense ? { license: u.userLicense } : {}),
                ...(enforcedBranchId ? { activeBranchId: enforcedBranchId } : {}),
              };

              const loginLogBranch = hydratedSettings.branches && hydratedSettings.branches.length > 0
                ? (hydratedSettings.branches.find(b => b.id === enforcedBranchId) || hydratedSettings.branches[0])
                : undefined;
              const loginOverrideBranch = loginLogBranch ? { id: loginLogBranch.id, name: loginLogBranch.name } : undefined;

              if (finalType && finalType !== settings.businessType) {
                  activeBusinessTypeRef.current = finalType;
                  activeTenantIdRef.current = activeTenant;
                  storeEtagRef.current = null;
                  setSettings(hydratedSettings);
                  safeLocalSet(STORAGE_PREFIX + 'settings', JSON.stringify(hydratedSettings));
                  const bData = loadDataForType(finalType, activeTenant);
                  applyStoreData(bData, finalType);
                  setUser(userWithAllowed);
                  setTempUser(null);
                  safeSessionSet(STORAGE_PREFIX + 'user_session', JSON.stringify(userWithAllowed));
                  safeLocalSet(STORAGE_PREFIX + 'user_session', JSON.stringify(userWithAllowed));
                  pullPartitionFromServer(finalType, activeTenant);
                  logAction('AUTH', `User logged in: ${u.username}`, userWithAllowed, loginOverrideBranch);
                  return { success: true, requireChange: false };
              }
              
              if (isMasterAdmin || (!isVendorUser && (u.businessName || u.userSubscription || u.userLicense || enforcedBranchId))) {
                  setSettings(hydratedSettings);
                  safeLocalSet(STORAGE_PREFIX + 'settings', JSON.stringify(hydratedSettings));
              }

              setUser(userWithAllowed);
              setTempUser(null);
              safeSessionSet(STORAGE_PREFIX + 'user_session', JSON.stringify(userWithAllowed));
              safeLocalSet(STORAGE_PREFIX + 'user_session', JSON.stringify(userWithAllowed));
              logAction('AUTH', `User logged in: ${u.username}`, userWithAllowed, loginOverrideBranch);
              return { success: true, requireChange: false };
          }
      }
      return { success: false };
  };

  const loginAcrossPartitions = async (username: string, password: string, chosenTenantId?: string, chosenBusinessType?: BusinessType) => {
      // Check authoritative server login across all isolated tenants & business partitions
      try {
          const res = await fetch('/api/auth/login', {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
              body: JSON.stringify({
                  username: username.trim(),
                  password,
                  preferredBusinessType: chosenBusinessType || settings.businessType,
                  ...(chosenTenantId ? { chosenTenantId } : {}),
                  ...(chosenBusinessType ? { chosenBusinessType } : {})
              })
          });
          if (res.ok) {
              const data = await res.json();
              if (data.requireTenantSelection && Array.isArray(data.tenantMatches)) {
                  return {
                      success: false,
                      requireTenantSelection: true,
                      tenantMatches: data.tenantMatches
                  };
              }
              if (data.success && data.user) {
                  const resolvedTenantId = data.tenantId || data.user.tenantId || 'default';
                  setSessionToken(data.token || null);
                  const rawUser: User = { ...data.user, tenantId: resolvedTenantId };
                  const effectiveAllowed = isMasterAdminAccount(rawUser, resolvedTenantId)
                    ? ALL_SYSTEM_BUSINESS_TYPES_LIST
                    : rawUser.allowedBusinessTypes;
                  const u: User = effectiveAllowed
                    ? { ...rawUser, allowedBusinessTypes: effectiveAllowed }
                    : rawUser;
                  const targetBType: BusinessType = (chosenBusinessType || data.businessType || (effectiveAllowed?.[0]) || settings.businessType || 'RETAIL') as BusinessType;

                  if (u.requiresPasswordChange) {
                      activeTenantIdRef.current = resolvedTenantId;
                      setTempUser(u);
                      return { success: true, requireChange: true };
                  }
                  if (!chosenBusinessType && effectiveAllowed && effectiveAllowed.length > 1) {
                      activeTenantIdRef.current = resolvedTenantId;
                      setTempUser(u);
                      return { success: true, requireChange: false, requireBusinessTypeSelection: true, allowedBusinessTypes: effectiveAllowed };
                  }

                  const isVendorUser = u.role === UserRole.VENDOR || u.username === 'vendor';
                  const isMasterAdmin = isMasterAdminAccount(u, resolvedTenantId);
                  const userBranchIds = !isVendorUser
                    ? (Array.isArray(u.allowedBranchIds) && u.allowedBranchIds.length > 0
                        ? u.allowedBranchIds
                        : (u.branchId ? [u.branchId] : []))
                    : [];
                  const enforcedBranchId = userBranchIds.length > 0 && !userBranchIds.includes(settings.activeBranchId || '')
                    ? userBranchIds[0]
                    : undefined;
                  const savedTenantSettingsRaw = resolvedTenantId !== 'default' ? localStorage.getItem(getTenantPrefix(resolvedTenantId) + 'settings') : null;
                  let tenantSettingsObj: Partial<SystemSettings> = {};
                  if (savedTenantSettingsRaw) {
                    try {
                      const parsed = JSON.parse(savedTenantSettingsRaw);
                      if (!parsed?.tenantId || parsed.tenantId === resolvedTenantId) {
                        tenantSettingsObj = parsed;
                      }
                    } catch {}
                  }
                  const savedTenantUsersRaw = resolvedTenantId !== 'default' ? localStorage.getItem(getTenantPrefix(resolvedTenantId) + 'users') : null;
                  let cachedTenantUsers: User[] | null = null;
                  if (savedTenantUsersRaw) {
                    try {
                      const parsed = JSON.parse(savedTenantUsersRaw);
                      if (Array.isArray(parsed) && parsed.length > 0) cachedTenantUsers = parsed;
                    } catch {}
                  }

                  const tenantChanged =
                    resolvedTenantId !== (activeTenantIdRef.current || 'default') ||
                    (settings.tenantId || 'default') !== resolvedTenantId;
                  const cleanBaseSettings: SystemSettings = tenantChanged
                    ? {
                        ...DEFAULT_SETTINGS,
                        language: settings.language,
                        platformSiteInfo: settings.platformSiteInfo,
                        subscriptionPricing: settings.subscriptionPricing,
                        defaultTrialDays: settings.defaultTrialDays,
                      }
                    : settings;
                  const serverBranches: Branch[] = filterBranchesForTenant(data.branches, resolvedTenantId, { allowUntagged: true });
                  const fallbackOwnerBranch: Branch[] = [
                    {
                      id: getDefaultMainBranchId(resolvedTenantId),
                      tenantId: resolvedTenantId,
                      name: (!isVendorUser && u.businessName) ? `${u.businessName} (Tawi Kuu)` : 'Tawi Kuu (Headquarters)',
                      code: 'BR-01',
                      phone: u.phone || '',
                      email: (u as any).email || tenantSettingsObj.storeEmail || '',
                      address: data.storeAddress || u.address || (resolvedTenantId === 'default' ? 'Tanzania' : ''),
                      managerName: u.name || u.username || 'Meneja Mkuu',
                      isMain: true,
                      status: 'ACTIVE',
                      createdAt: new Date().toISOString(),
                    },
                  ];
                  const cachedTenantBranches = filterBranchesForTenant(tenantSettingsObj.branches, resolvedTenantId, { allowUntagged: tenantSettingsObj.tenantId === resolvedTenantId });
                  const safeLoginBranches =
                    serverBranches.length > 0
                      ? serverBranches
                      : cachedTenantBranches.length > 0
                        ? cachedTenantBranches
                        : fallbackOwnerBranch;
                  const candidateBranchId =
                    enforcedBranchId ||
                    data.activeBranchId ||
                    tenantSettingsObj.activeBranchId ||
                    (!tenantChanged ? settings.activeBranchId : undefined);
                  const safeLoginActiveBranchId =
                    candidateBranchId && safeLoginBranches.some((b: any) => b.id === candidateBranchId)
                      ? candidateBranchId
                      : safeLoginBranches[0].id;

                  const newSettings: SystemSettings = {
                      ...cleanBaseSettings,
                      ...tenantSettingsObj,
                      tenantId: resolvedTenantId,
                      businessType: targetBType,
                      branches: safeLoginBranches,
                      activeBranchId: safeLoginActiveBranchId,
                      ...(data.storeAddress ? { storeAddress: data.storeAddress } : {}),
                      ...(isMasterAdmin
                        ? { storeName: getMasterAdminBusinessName(targetBType) }
                        : (!isVendorUser && u.businessName ? { storeName: u.businessName } : {})),
                      ...(!isVendorUser && u.userSubscription ? { subscription: u.userSubscription } : {}),
                      ...(!isVendorUser && u.userLicense ? { license: u.userLicense } : {}),
                  };
                  // Lock auto-save BEFORE mutating state so login never pushes partial [owner]/default-branch data over server
                  isHydratingPartitionRef.current = true;
                  activeTenantIdRef.current = resolvedTenantId;
                  activeBusinessTypeRef.current = targetBType;
                  storeEtagRef.current = null;
                  if (tenantChanged) lastPersistedSlicesRef.current = {};
                  setSettings(newSettings);
                  setUsers(prev => {
                    if (tenantChanged) {
                      if (cachedTenantUsers) {
                        return cachedTenantUsers.some(x => x.id === u.id)
                          ? cachedTenantUsers.map(x => x.id === u.id ? u : x)
                          : [...cachedTenantUsers, u];
                      }
                      return [u];
                    }
                    return prev.some(x => x.id === u.id) ? prev.map(x => x.id === u.id ? u : x) : [...prev, u];
                  });
                  setUser(u);
                  setTempUser(null);
                  safeLocalSet(STORAGE_PREFIX + 'settings', JSON.stringify(newSettings));
                  if (resolvedTenantId !== 'default') {
                    safeLocalSet(getTenantPrefix(resolvedTenantId) + 'settings', JSON.stringify(newSettings));
                  }
                  safeSessionSet(STORAGE_PREFIX + 'user_session', JSON.stringify(u));
                  safeLocalSet(STORAGE_PREFIX + 'user_session', JSON.stringify(u));

                  setIsOnline(true);
                  setNeedsReauthToSync(false);
                  saveOfflineAuthProfile({
                    tenantId: resolvedTenantId,
                    businessType: targetBType,
                    businessName: newSettings.storeName || u.businessName || '',
                    ownerName: u.name || u.username,
                    username: u.username,
                    user: u,
                    password,
                  }).catch(() => {});

                  if (targetBType !== settings.businessType || tenantChanged) {
                      const bData = loadDataForType(targetBType, resolvedTenantId);
                      applyStoreData(bData, targetBType);
                  }
                  refreshSyncIndicators(resolvedTenantId, targetBType);
                  await pullPartitionFromServer(targetBType, resolvedTenantId);
                  return { success: true, requireChange: false };
              }
          } else if (res.status === 401 && res.headers.get('X-Auth-Checked') === '1') {
              return { success: false };
          }
      } catch (e) {
          setIsOnline(false);
          console.warn('Server login unreachable, falling back to offline local login:', e);
      }

      // Offline fallback via Salted SHA-256 Auth Vault for multi-tenant accounts
      const offlineResult = await verifyOfflineAuthProfiles(username, password, chosenTenantId);
      if (offlineResult.requireTenantSelection && offlineResult.tenantMatches) {
          return {
              success: false,
              requireTenantSelection: true,
              tenantMatches: offlineResult.tenantMatches,
          };
      }
      if (offlineResult.matched) {
          const prof = offlineResult.matched;
          const resolvedTenantId = prof.tenantId || 'default';
          const rawOfflineUser: User = { ...prof.user, tenantId: resolvedTenantId };
          const effectiveAllowed = isMasterAdminAccount(rawOfflineUser, resolvedTenantId)
            ? ALL_SYSTEM_BUSINESS_TYPES_LIST
            : rawOfflineUser.allowedBusinessTypes;
          const u: User = effectiveAllowed
            ? { ...rawOfflineUser, allowedBusinessTypes: effectiveAllowed }
            : rawOfflineUser;

          if (!chosenBusinessType && effectiveAllowed && effectiveAllowed.length > 1) {
              activeTenantIdRef.current = resolvedTenantId;
              setTempUser(u);
              return { success: true, requireChange: false, requireBusinessTypeSelection: true, allowedBusinessTypes: effectiveAllowed };
          }

          const targetBType = (chosenBusinessType || prof.businessType || settings.businessType || 'RETAIL') as BusinessType;
          const isVendorUser = u.role === UserRole.VENDOR || u.username === 'vendor';
          const isMasterAdmin = isMasterAdminAccount(u, resolvedTenantId);
          const tenantChanged =
            resolvedTenantId !== (activeTenantIdRef.current || 'default') ||
            (settings.tenantId || 'default') !== resolvedTenantId;
          const bChanged = targetBType !== settings.businessType;
          const savedTenantSettingsRaw = resolvedTenantId !== 'default' ? safeLocalGet(getTenantPrefix(resolvedTenantId) + 'settings') : null;
          let tenantSettingsObj: Partial<SystemSettings> = {};
          if (savedTenantSettingsRaw) {
            try {
              const parsed = JSON.parse(savedTenantSettingsRaw);
              if (!parsed?.tenantId || parsed.tenantId === resolvedTenantId) {
                tenantSettingsObj = parsed;
              }
            } catch {}
          }
          const cleanOfflineBase: SystemSettings = tenantChanged
            ? {
                ...DEFAULT_SETTINGS,
                language: settings.language,
                platformSiteInfo: settings.platformSiteInfo,
                subscriptionPricing: settings.subscriptionPricing,
                defaultTrialDays: settings.defaultTrialDays,
              }
            : settings;
          const fallbackOfflineBranches: Branch[] = [
            {
              id: getDefaultMainBranchId(resolvedTenantId),
              tenantId: resolvedTenantId,
              name: prof.businessName ? `${prof.businessName} (Tawi Kuu)` : 'Tawi Kuu (Headquarters)',
              code: 'BR-01',
              phone: u.phone || '',
              email: (u as any).email || tenantSettingsObj.storeEmail || '',
              address: u.address || (resolvedTenantId === 'default' ? 'Tanzania' : ''),
              managerName: u.name || u.username || 'Meneja Mkuu',
              isMain: true,
              status: 'ACTIVE',
              createdAt: new Date().toISOString(),
            },
          ];
          const cachedOfflineTenantBranches = filterBranchesForTenant(tenantSettingsObj.branches, resolvedTenantId, { allowUntagged: tenantSettingsObj.tenantId === resolvedTenantId });
          const currentOfflineBranches = !tenantChanged ? filterBranchesForTenant(settings.branches, resolvedTenantId, { allowUntagged: true }) : [];
          const resolvedOfflineBranches =
            cachedOfflineTenantBranches.length > 0
              ? cachedOfflineTenantBranches
              : currentOfflineBranches;
          const safeOfflineBranches = resolvedOfflineBranches.length > 0 ? resolvedOfflineBranches : fallbackOfflineBranches;
          const candidateOfflineBranchId = tenantSettingsObj.activeBranchId || (!tenantChanged ? settings.activeBranchId : undefined);
          const safeOfflineActiveBranchId =
            candidateOfflineBranchId && safeOfflineBranches.some((b: any) => b.id === candidateOfflineBranchId)
              ? candidateOfflineBranchId
              : safeOfflineBranches[0].id;

          const offlineSettings: SystemSettings = {
            ...cleanOfflineBase,
            ...tenantSettingsObj,
            tenantId: resolvedTenantId,
            businessType: targetBType,
            branches: safeOfflineBranches,
            activeBranchId: safeOfflineActiveBranchId,
            ...(isMasterAdmin
              ? { storeName: getMasterAdminBusinessName(targetBType) }
              : (!isVendorUser && prof.businessName ? { storeName: prof.businessName } : {})),
            ...(!isVendorUser && u.userSubscription ? { subscription: u.userSubscription } : {}),
            ...(!isVendorUser && u.userLicense ? { license: u.userLicense } : {}),
          };

          activeTenantIdRef.current = resolvedTenantId;
          activeBusinessTypeRef.current = targetBType;
          storeEtagRef.current = null;
          if (tenantChanged) lastPersistedSlicesRef.current = {};
          setSessionToken(null);
          setNeedsReauthToSync(resolvedTenantId !== 'default' || isVendorUser);
          setSettings(offlineSettings);
          safeLocalSet(STORAGE_PREFIX + 'settings', JSON.stringify(offlineSettings));
          if (resolvedTenantId !== 'default') {
            safeLocalSet(getTenantPrefix(resolvedTenantId) + 'settings', JSON.stringify(offlineSettings));
          }
          safeSessionSet(STORAGE_PREFIX + 'user_session', JSON.stringify(u));
          safeLocalSet(STORAGE_PREFIX + 'user_session', JSON.stringify(u));

          if (bChanged || tenantChanged) {
            const tenantUsersRaw = safeLocalGet(getTenantPrefix(resolvedTenantId) + 'users');
            if (tenantUsersRaw) {
              try { setUsers(JSON.parse(tenantUsersRaw)); } catch {}
            } else {
              setUsers([u]);
            }
            const bData = loadDataForType(targetBType, resolvedTenantId);
            applyStoreData(bData, targetBType);
          }

          setUser(u);
          setTempUser(null);
          refreshSyncIndicators(resolvedTenantId, targetBType);
          const offlineLogBranch = safeOfflineBranches.find(b => b.id === safeOfflineActiveBranchId) || safeOfflineBranches[0];
          logAction(
            'AUTH',
            `Offline sign-in: ${u.username}`,
            u,
            offlineLogBranch ? { id: offlineLogBranch.id, name: offlineLogBranch.name } : undefined
          );
          return { success: true, requireChange: false };
      }

      // Final local fallback (e.g. default demo credentials)
      return login(username, password, chosenBusinessType);
  };

  const loginWithGoogleIdToken = async (
    idToken: string,
    chosenTenantId?: string,
    chosenBusinessType?: BusinessType
  ) => {
    try {
      const res = await fetch('/api/auth/google-login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({
          idToken,
          preferredBusinessType: chosenBusinessType || settings.businessType,
          ...(chosenTenantId ? { chosenTenantId } : {}),
          ...(chosenBusinessType ? { chosenBusinessType } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          error: data.error || 'Imeshindwa kuingia na akaunti ya Google.',
          code: data.code,
          email: data.email,
          name: data.name,
        };
      }
      if (data.requireTenantSelection && Array.isArray(data.tenantMatches)) {
        return {
          success: false,
          requireTenantSelection: true,
          tenantMatches: data.tenantMatches,
        };
      }
      if (data.success && data.user) {
        const resolvedTenantId = data.tenantId || data.user.tenantId || 'default';
        setSessionToken(data.token || null);
        const u: User = { ...data.user, tenantId: resolvedTenantId };
        const effectiveAllowed = u.allowedBusinessTypes;
        const targetBType: BusinessType = (chosenBusinessType || data.businessType || effectiveAllowed?.[0] || settings.businessType || 'RETAIL') as BusinessType;

        if (!chosenBusinessType && effectiveAllowed && effectiveAllowed.length > 1) {
          activeTenantIdRef.current = resolvedTenantId;
          setTempUser(u);
          return {
            success: true,
            requireChange: false,
            requireBusinessTypeSelection: true,
            allowedBusinessTypes: effectiveAllowed,
          };
        }

        const userBranchIds = Array.isArray(u.allowedBranchIds) && u.allowedBranchIds.length > 0
          ? u.allowedBranchIds
          : (u.branchId ? [u.branchId] : []);
        const enforcedBranchId = userBranchIds.length > 0 && !userBranchIds.includes(settings.activeBranchId || '')
          ? userBranchIds[0]
          : undefined;

        const savedTenantSettingsRaw = resolvedTenantId !== 'default'
          ? localStorage.getItem(getTenantPrefix(resolvedTenantId) + 'settings')
          : null;
        let tenantSettingsObj: Partial<SystemSettings> = {};
        if (savedTenantSettingsRaw) {
          try {
            const parsed = JSON.parse(savedTenantSettingsRaw);
            if (!parsed?.tenantId || parsed.tenantId === resolvedTenantId) {
              tenantSettingsObj = parsed;
            }
          } catch {}
        }
        const savedTenantUsersRaw = resolvedTenantId !== 'default'
          ? localStorage.getItem(getTenantPrefix(resolvedTenantId) + 'users')
          : null;
        let cachedTenantUsers: User[] | null = null;
        if (savedTenantUsersRaw) {
          try {
            const parsed = JSON.parse(savedTenantUsersRaw);
            if (Array.isArray(parsed) && parsed.length > 0) cachedTenantUsers = parsed;
          } catch {}
        }

        const tenantChanged =
          resolvedTenantId !== (activeTenantIdRef.current || 'default') ||
          (settings.tenantId || 'default') !== resolvedTenantId;
        const cleanBaseSettings: SystemSettings = tenantChanged
          ? {
              ...DEFAULT_SETTINGS,
              language: settings.language,
              platformSiteInfo: settings.platformSiteInfo,
              subscriptionPricing: settings.subscriptionPricing,
              defaultTrialDays: settings.defaultTrialDays,
            }
          : settings;
        const serverGoogleBranches: Branch[] = filterBranchesForTenant(data.branches, resolvedTenantId, { allowUntagged: true });
        const fallbackGoogleBranch: Branch[] = [
          {
            id: getDefaultMainBranchId(resolvedTenantId),
            tenantId: resolvedTenantId,
            name: u.businessName ? `${u.businessName} (Tawi Kuu)` : 'Tawi Kuu (Headquarters)',
            code: 'BR-01',
            phone: u.phone || '',
            email: (u as any).email || tenantSettingsObj.storeEmail || '',
            address: data.storeAddress || u.address || (resolvedTenantId === 'default' ? 'Tanzania' : ''),
            managerName: u.name || u.username || 'Meneja Mkuu',
            isMain: true,
            status: 'ACTIVE',
            createdAt: new Date().toISOString(),
          },
        ];
        const cachedGoogleBranches = filterBranchesForTenant(tenantSettingsObj.branches, resolvedTenantId, { allowUntagged: tenantSettingsObj.tenantId === resolvedTenantId });
        const safeGoogleBranches =
          serverGoogleBranches.length > 0
            ? serverGoogleBranches
            : cachedGoogleBranches.length > 0
              ? cachedGoogleBranches
              : fallbackGoogleBranch;
        const candidateGoogleBranchId =
          enforcedBranchId ||
          data.activeBranchId ||
          tenantSettingsObj.activeBranchId ||
          (!tenantChanged ? settings.activeBranchId : undefined);
        const safeGoogleActiveBranchId =
          candidateGoogleBranchId && safeGoogleBranches.some((b: any) => b.id === candidateGoogleBranchId)
            ? candidateGoogleBranchId
            : safeGoogleBranches[0].id;

        const newSettings: SystemSettings = {
          ...cleanBaseSettings,
          ...tenantSettingsObj,
          tenantId: resolvedTenantId,
          businessType: targetBType,
          branches: safeGoogleBranches,
          activeBranchId: safeGoogleActiveBranchId,
          ...(data.storeAddress ? { storeAddress: data.storeAddress } : {}),
          ...(u.businessName ? { storeName: u.businessName } : {}),
          ...(u.userSubscription ? { subscription: u.userSubscription } : {}),
          ...(u.userLicense ? { license: u.userLicense } : {}),
        };

        isHydratingPartitionRef.current = true;
        activeTenantIdRef.current = resolvedTenantId;
        activeBusinessTypeRef.current = targetBType;
        storeEtagRef.current = null;
        if (tenantChanged) lastPersistedSlicesRef.current = {};
        setSettings(newSettings);
        setUsers(prev => {
          if (tenantChanged) {
            if (cachedTenantUsers) {
              return cachedTenantUsers.some(x => x.id === u.id)
                ? cachedTenantUsers.map(x => x.id === u.id ? u : x)
                : [...cachedTenantUsers, u];
            }
            return [u];
          }
          return prev.some(x => x.id === u.id) ? prev.map(x => x.id === u.id ? u : x) : [...prev, u];
        });
        setUser(u);
        setTempUser(null);
        safeLocalSet(STORAGE_PREFIX + 'settings', JSON.stringify(newSettings));
        if (resolvedTenantId !== 'default') {
          safeLocalSet(getTenantPrefix(resolvedTenantId) + 'settings', JSON.stringify(newSettings));
        }
        safeSessionSet(STORAGE_PREFIX + 'user_session', JSON.stringify(u));
        safeLocalSet(STORAGE_PREFIX + 'user_session', JSON.stringify(u));

        setIsOnline(true);
        setNeedsReauthToSync(false);

        if (targetBType !== settings.businessType || tenantChanged) {
          const bData = loadDataForType(targetBType, resolvedTenantId);
          applyStoreData(bData, targetBType);
        }
        refreshSyncIndicators(resolvedTenantId, targetBType);
        await pullPartitionFromServer(targetBType, resolvedTenantId);
        return { success: true, requireChange: false };
      }
      return { success: false, error: data.error || 'Google login failed.' };
    } catch (e: any) {
      return { success: false, error: e?.message || 'Imeshindwa kuwasiliana na seva kwa Google Login.' };
    }
  };

  const logout = (_force: boolean = false) => {
      // Detach this device from receiving the logged-out tenant's private sale push alerts
      void unsubscribeDeviceFromPush();
      // Do not mutate store state (e.g. logs) while tearing down the session; combined with
      // the !user guard in the auto-save effect, no post-logout sync can ever write into "default".
      isHydratingPartitionRef.current = false;
      branchEditedSinceSyncRef.current = false;
      pendingDeletedUserIdsRef.current.clear();
      lastSyncedDataRef.current = '';
      lastPersistedSlicesRef.current = {};
      storeEtagRef.current = null;
      setSessionToken(null);
      setNeedsReauthToSync(false);
      activeTenantIdRef.current = 'default';
      setUser(null);
      setTempUser(null);
      // Reset tenant-scoped settings & branches so the next business owner on this browser NEVER inherits them
      setSettings(prev => ({
        ...DEFAULT_SETTINGS,
        language: prev.language,
        platformSiteInfo: prev.platformSiteInfo,
        subscriptionPricing: prev.subscriptionPricing,
        defaultTrialDays: prev.defaultTrialDays,
      }));
      safeLocalRemove(STORAGE_PREFIX + 'settings');
      safeSessionRemove(STORAGE_PREFIX + 'user_session');
      safeLocalRemove(STORAGE_PREFIX + 'user_session');
      safeSessionRemove('nexus_active_page');
      safeSessionRemove('nexus_view_mode');
      fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      }).catch(() => {});
  };

  const changeInitialPassword = (password: string, chosenBusinessType?: BusinessType) => {
      const targetUser = tempUser || user;
      if (targetUser) {
          const updated = { ...targetUser, password, requiresPasswordChange: false };
          updateUser(updated); 
          
          if (updated.allowedBusinessTypes && updated.allowedBusinessTypes.length > 1 && !chosenBusinessType) {
              setTempUser(updated);
              return { success: true, requireBusinessTypeSelection: true, allowedBusinessTypes: updated.allowedBusinessTypes };
          }
          
          const finalType = chosenBusinessType || (updated.allowedBusinessTypes && updated.allowedBusinessTypes.length === 1 ? updated.allowedBusinessTypes[0] : settings.businessType);
          const isVendorTarget = updated.role === UserRole.VENDOR || String(updated.username || '').toLowerCase().trim() === 'vendor';
          const activeTenant = isVendorTarget
            ? 'default'
            : (updated.tenantId && updated.tenantId !== 'default'
                ? updated.tenantId
                : (activeTenantIdRef.current && activeTenantIdRef.current !== 'default'
                    ? activeTenantIdRef.current
                    : (settings.tenantId || 'default')));
          const isMasterAdmin = isMasterAdminAccount(updated, activeTenant);
          const nextMasterName = isMasterAdmin ? getMasterAdminBusinessName(finalType) : undefined;
          saveOfflineAuthProfile({
            tenantId: activeTenant,
            businessType: (finalType || settings.businessType || 'RETAIL') as BusinessType,
            businessName: nextMasterName || updated.businessName || settings.storeName || '',
            ownerName: updated.name || updated.username,
            username: updated.username,
            user: updated,
            password,
          }).catch(() => {});
          
          if (finalType && finalType !== settings.businessType) {
              const newSettings = {
                ...settings,
                businessType: finalType,
                tenantId: activeTenant,
                ...(nextMasterName ? { storeName: nextMasterName } : {})
              };
              activeBusinessTypeRef.current = finalType;
              activeTenantIdRef.current = activeTenant;
              storeEtagRef.current = null;
              setSettings(newSettings);
              safeLocalSet(STORAGE_PREFIX + 'settings', JSON.stringify(newSettings));
              const bData = loadDataForType(finalType, activeTenant);
              applyStoreData(bData, finalType);
              setUser(updated);
              setTempUser(null);
              safeSessionSet(STORAGE_PREFIX + 'user_session', JSON.stringify(updated));
              safeLocalSet(STORAGE_PREFIX + 'user_session', JSON.stringify(updated));
              refreshSyncIndicators(activeTenant, finalType);
              pullPartitionFromServer(finalType, activeTenant);
              logAction('AUTH', 'Password changed successfully', updated);
              return { success: true };
          }

          setUser(updated);
          setTempUser(null);
          safeSessionSet(STORAGE_PREFIX + 'user_session', JSON.stringify(updated));
          safeLocalSet(STORAGE_PREFIX + 'user_session', JSON.stringify(updated));
          logAction('AUTH', 'Password changed successfully', updated);
          return { success: true };
      }
      return { success: false };
  };
  const addUser = (newUser: User) => {
      const activeTenant = activeTenantIdRef.current || 'default';
      const userWithDefaults: User = { 
          ...newUser,
          tenantId: newUser.tenantId || activeTenant,
          password: newUser.password || DEFAULT_PASSWORD, 
          requiresPasswordChange: newUser.requiresPasswordChange !== undefined ? newUser.requiresPasswordChange : true 
      };
      setUsers(prev => [...prev, userWithDefaults]);
      logAction('USER_MGMT', `Added user: ${newUser.username}`);
      authFetch('/api/admin/users/sync', {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({ action: 'CREATE', tenantId: activeTenant, user: userWithDefaults })
      }).catch(e => console.error("Global user sync failed", e));
  };

  const updateUser = (updatedUser: User) => {
      const activeTenant = updatedUser.tenantId || activeTenantIdRef.current || 'default';
      const scopedUser: User = { ...updatedUser, tenantId: activeTenant };
      setUsers(prev => prev.map(u => u.id === scopedUser.id ? scopedUser : u));
      if (user && user.id === scopedUser.id) {
          setUser(scopedUser);
          safeSessionSet(STORAGE_PREFIX + 'user_session', JSON.stringify(scopedUser));
          safeLocalSet(STORAGE_PREFIX + 'user_session', JSON.stringify(scopedUser));
      }
      if (tempUser && tempUser.id === scopedUser.id) setTempUser(scopedUser);
      authFetch('/api/admin/users/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'UPDATE', tenantId: activeTenant, user: scopedUser })
      }).catch(() => {});
  };

  const deleteUser = (id: string) => {
      const u = users.find(user => user.id === id);
      if (!u) return;
      if (u.role === UserRole.VENDOR) {
          showAlert(
              settings.language === 'sw' ? 'Mtumiaji Maalum' : 'System Vendor',
              settings.language === 'sw'
                  ? 'Akaunti ya System Vendor haiwezi kufutwa.'
                  : 'The System Vendor account cannot be deleted.'
          );
          return;
      }
      const activeTenant = activeTenantIdRef.current || 'default';
      pendingDeletedUserIdsRef.current.add(id);
      markOfflineDirty(activeTenant, activeBusinessTypeRef.current || settings.businessType || 'RETAIL', 'users', id);
      setUsers(prev => prev.filter(user => user.id !== id));
      logAction('USER_MGMT', `Deleted user: ${u?.username || id}`);
      authFetch('/api/admin/users/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'DELETE', tenantId: activeTenant, user: u })
      }).catch(() => {});
  };

  const resetPassword = (id: string) => {
      const u = users.find(user => user.id === id);
      if (u) {
          const updated = { ...u, password: DEFAULT_PASSWORD, requiresPasswordChange: true };
          updateUser(updated);
          logAction('USER_MGMT', `Reset password for user: ${u.username}`);
      }
  };

  const addProduct = (product: Product) => {
      const activeType = (activeBusinessTypeRef.current || settings.businessType || 'RETAIL') as BusinessType;
      const stamped: Product = {
        ...product,
        businessType: product.businessType || activeType,
        branchId: product.branchId || activeBranch.id,
        branchName: product.branchName || activeBranch.name
      };
      setProducts(prev => [...prev, stamped]);
      logAction('INVENTORY', `Added product: ${product.name}`);
  };

  const addProductsBulk = (newProducts: Product[]) => {
      if (!newProducts || newProducts.length === 0) return;
      const activeType = (activeBusinessTypeRef.current || settings.businessType || 'RETAIL') as BusinessType;
      const stampedList: Product[] = newProducts.map(product => ({
        ...product,
        businessType: product.businessType || activeType,
        isAvailable: product.isAvailable !== undefined ? product.isAvailable : true,
        branchId: product.branchId || activeBranch.id,
        branchName: product.branchName || activeBranch.name
      }));
      setProducts(prev => [...prev, ...stampedList]);
      logAction('INVENTORY', `Imported ${stampedList.length} products via Excel template`);
  };

  const updateProduct = (product: Product) => {
      const oldProduct = products.find(p => p.id === product.id);
      const resolvedBranchId = product.branchId || oldProduct?.branchId || activeBranch.id;
      const resolvedBranchName = product.branchName || oldProduct?.branchName || activeBranch.name;
      const scopedProduct: Product = {
        ...product,
        branchId: resolvedBranchId,
        branchName: resolvedBranchName
      };
      if (oldProduct && oldProduct.stock !== scopedProduct.stock) {
          const prevStock = oldProduct.stock;
          const newStock = scopedProduct.stock;
          const diff = Math.abs(newStock - prevStock);
          const isIncrease = newStock > prevStock;

          const adj: StockAdjustment = {
              id: Math.random().toString(36).substr(2, 9).toUpperCase(),
              productId: scopedProduct.id,
              productName: scopedProduct.name,
              sku: scopedProduct.sku,
              type: 'CUSTOM',
              customReason: settings.language === 'sw' ? 'Marekebisho Kupitia Hariri' : 'Stock Update via Edit',
              direction: isIncrease ? 'INCREASE' : 'DECREASE',
              quantity: diff,
              previousStock: prevStock,
              newStock: newStock,
              date: new Date().toISOString(),
              adjustedBy: user?.name || (settings.language === 'sw' ? 'Mhudumu' : 'Operator'),
              notes: settings.language === 'sw' ? 'Marekebisho ya stoki kupitia fomu ya bidhaa' : 'Updated stock level from product form',
              costImpact: diff * (scopedProduct.buyingPrice || 0),
              branchId: resolvedBranchId,
              branchName: resolvedBranchName
          };

          setStockAdjustments(prev => [adj, ...prev]);
      }
      setProducts(prev => prev.map(p => p.id === scopedProduct.id ? scopedProduct : p));
      logAction('INVENTORY', `Updated product: ${scopedProduct.name}`);
  };

  const deleteProduct = (id: string) => {
      markOfflineDirty(activeTenantIdRef.current || 'default', activeBusinessTypeRef.current || settings.businessType || 'RETAIL', 'products', id);
      setProducts(prev => prev.filter(p => p.id !== id));
      logAction('INVENTORY', `Deleted product ID: ${id}`);
  };

  const addStockAdjustment = (adj: StockAdjustment) => {
      const stampedAdj: StockAdjustment = {
          ...adj,
          branchId: adj.branchId || activeBranch.id,
          branchName: adj.branchName || activeBranch.name
      };
      setStockAdjustments(prev => [stampedAdj, ...prev]);
      
      // Update product stock based on adjustment type
      setProducts(prev => prev.map(p => {
          if (p.id === stampedAdj.productId) {
              const isIncrease = stampedAdj.type === 'RETURNED' || (stampedAdj.type === 'CUSTOM' && stampedAdj.direction === 'INCREASE');
              const qtyDiff = isIncrease ? stampedAdj.quantity : -stampedAdj.quantity;
              return { ...p, stock: p.stock + qtyDiff };
          }
          return p;
      }));
      
      logAction('INVENTORY', `Stock Adjustment (${stampedAdj.type}): ${stampedAdj.productName} adjusted by ${stampedAdj.quantity}`);
  };

  const addCategory = (name: string) => {
      const activeType = (activeBusinessTypeRef.current || settings.businessType || 'RETAIL') as BusinessType;
      const newCat: Category = {
          id: Math.random().toString(36).substr(2, 9),
          name,
          businessType: activeType,
          branchId: activeBranch.id,
          branchName: activeBranch.name
      };
      setCategories(prev => [...prev, newCat]);
      return newCat.id;
  };

  const addUnit = (name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      setUnits(prev => {
          if (prev.some(u => u.name.toLowerCase() === trimmed.toLowerCase())) {
              return prev;
          }
          return [...prev, { id: Math.random().toString(36).substr(2, 9), name: trimmed }];
      });
  };

  const deductProductStockFEFO = (p: Product, quantity: number): Product => {
      if (p.trackStock === false) return p;
      let remainingToDeduct = quantity;
      let updatedBatches = p.batches ? p.batches.map(b => ({ ...b })) : [];
      
      if (updatedBatches.length > 0) {
          // Sort batches by expiry date (earliest first)
          updatedBatches.sort((a, b) => {
              const dateA = a.expiryDate ? new Date(a.expiryDate).getTime() : Infinity;
              const dateB = b.expiryDate ? new Date(b.expiryDate).getTime() : Infinity;
              return dateA - dateB;
          });
          
          updatedBatches = updatedBatches.map(batch => {
              if (remainingToDeduct <= 0) return batch;
              const deduct = Math.min(batch.stock, remainingToDeduct);
              remainingToDeduct -= deduct;
              return { ...batch, stock: batch.stock - deduct };
          });
      }
      
      const newStock = Math.max(0, p.stock - quantity);
      return {
          ...p,
          stock: newStock,
          batches: updatedBatches.length > 0 ? updatedBatches : undefined
      };
  };

  const returnProductStockFEFO = (p: Product, quantity: number): Product => {
      if (p.trackStock === false) return p;
      let updatedBatches = p.batches ? p.batches.map(b => ({ ...b })) : [];
      
      if (updatedBatches.length > 0) {
          // Sort batches by expiry date (earliest first)
          updatedBatches.sort((a, b) => {
              const dateA = a.expiryDate ? new Date(a.expiryDate).getTime() : Infinity;
              const dateB = b.expiryDate ? new Date(b.expiryDate).getTime() : Infinity;
              return dateA - dateB;
          });
          
          if (updatedBatches[0]) {
              updatedBatches[0] = { ...updatedBatches[0], stock: updatedBatches[0].stock + quantity };
          }
      }
      
      return {
          ...p,
          stock: p.stock + quantity,
          batches: updatedBatches.length > 0 ? updatedBatches : undefined
      };
  };

  const addSale = (sale: Sale) => {
      const activeType = (activeBusinessTypeRef.current || settings.businessType || 'RETAIL') as BusinessType;
      const stampedSale: Sale = {
        ...sale,
        businessType: sale.businessType || activeType,
        branchId: sale.branchId || activeBranch.id,
        branchName: sale.branchName || activeBranch.name
      };
      setSales(prev => [stampedSale, ...prev]);
        // AUTO-CONGRATS LOGIC
        const isCarWash = settings.businessType === 'CAR_WASH';
        if (sale.status === 'COMPLETED' && isCarWash && settings.smsConfig?.autoCongrats && sale.customerId) {
            const customer = customers.find(c => c.id === sale.customerId);
            if (customer && customer.phone && customer.autoSmsTracking?.lastCongratsSaleId !== sale.id) {
                const businessName = settings.storeName || 'Car Wash';
                const msg = settings.language === 'sw' 
                    ? `Habari ${customer.name}, asante kwa kutumia huduma za ${businessName}. Karibu tena!`
                    : `Hello ${customer.name}, thank you for your business at ${businessName}. We appreciate you!`;
                
                const updatedCustomer = {
                    ...customer,
                    autoSmsTracking: {
                        ...(customer.autoSmsTracking || {}),
                        lastCongratsSaleId: sale.id
                    }
                };
                updateCustomer(updatedCustomer);
                setTimeout(() => sendBulkSMS(msg, [updatedCustomer]), 1000);
            }
        }
    
      if (sale.status !== 'PENDING') {
          sale.items.forEach(item => {
              setProducts(prev => prev.map(p => {
                  if (p.id === item.productId) return deductProductStockFEFO(p, item.quantity);
                  return p;
              }));
          });
      }
      if (sale.customerId) {
          const customer = customers.find(c => c.id === sale.customerId);
          if (customer) updateCustomer({ ...customer, totalSpent: customer.totalSpent + (sale.totalAmount - (sale.refundedAmount || 0)) });
      }
      logAction('SALES', `New Sale: ${sale.id} - ${formatPrice(sale.totalAmount)}`);
      if ((stampedSale.status || 'COMPLETED') !== 'PENDING') {
        void notifySaleCreated(
          {
            id: stampedSale.id,
            totalAmount: stampedSale.totalAmount,
            currency: 'TZS',
            paymentMethod: stampedSale.paymentMethod,
            status: stampedSale.status || 'COMPLETED',
            branchId: stampedSale.branchId,
            branchName: stampedSale.branchName,
            cashierName: stampedSale.cashierName,
            itemCount: Array.isArray(stampedSale.items) ? stampedSale.items.length : 0,
            date: stampedSale.date,
          },
          {
            tenantId: activeTenantIdRef.current || settings.tenantId || 'default',
            language: settings.language || 'sw',
            currency: 'TZS',
            storeName: settings.storeName,
          }
        );
      }
  };

  const updateSale = (sale: Sale) => {
      const oldSale = sales.find(s => s.id === sale.id);
      if (oldSale && oldSale.status === 'PENDING' && (sale.status === 'COMPLETED' || sale.status === 'DEBT')) {
           sale.items.forEach(item => {
              setProducts(prev => prev.map(p => {
                  if (p.id === item.productId) return deductProductStockFEFO(p, item.quantity);
                  return p;
              }));
          });
      }
      setSales(prev => prev.map(s => s.id === sale.id ? sale : s));
        // AUTO-CONGRATS LOGIC
        const isCarWash = settings.businessType === 'CAR_WASH';
        if (oldSale && oldSale.status !== 'COMPLETED' && sale.status === 'COMPLETED' && isCarWash && settings.smsConfig?.autoCongrats && sale.customerId) {
            const customer = customers.find(c => c.id === sale.customerId);
            if (customer && customer.phone && customer.autoSmsTracking?.lastCongratsSaleId !== sale.id) {
                const businessName = settings.storeName || 'Car Wash';
                const msg = settings.language === 'sw' 
                    ? `Habari ${customer.name}, asante kwa kutumia huduma za ${businessName}. Karibu tena!`
                    : `Hello ${customer.name}, thank you for your business at ${businessName}. We appreciate you!`;
                
                const updatedCustomer = {
                    ...customer,
                    autoSmsTracking: {
                        ...(customer.autoSmsTracking || {}),
                        lastCongratsSaleId: sale.id
                    }
                };
                updateCustomer(updatedCustomer);
                setTimeout(() => sendBulkSMS(msg, [updatedCustomer]), 1000);
            }
        }
    
      logAction('SALES', `Updated Sale: ${sale.id}`);
      if (oldSale && oldSale.status === 'PENDING' && (sale.status === 'COMPLETED' || sale.status === 'DEBT')) {
        void notifySaleCreated(
          {
            id: sale.id,
            totalAmount: sale.totalAmount,
            currency: 'TZS',
            paymentMethod: sale.paymentMethod,
            status: sale.status,
            branchId: sale.branchId || activeBranch.id,
            branchName: sale.branchName || activeBranch.name,
            cashierName: sale.cashierName,
            itemCount: Array.isArray(sale.items) ? sale.items.length : 0,
            date: sale.date,
          },
          {
            tenantId: activeTenantIdRef.current || settings.tenantId || 'default',
            language: settings.language || 'sw',
            currency: 'TZS',
            storeName: settings.storeName,
          }
        );
      }
  };

  const deleteSale = (id: string) => {
      const sale = sales.find(s => s.id === id);
      if (sale && (sale.status === 'COMPLETED' || sale.status === 'DEBT')) {
          sale.items.forEach(item => {
              setProducts(prev => prev.map(p => {
                  if (p.id === item.productId) return returnProductStockFEFO(p, item.quantity);
                  return p;
              }));
          });
      }
      markOfflineDirty(activeTenantIdRef.current || 'default', activeBusinessTypeRef.current || settings.businessType || 'RETAIL', 'sales', id);
      setSales(prev => prev.filter(s => s.id !== id));
      logAction('SALES', `Deleted Sale: ${id}`);
  };

  const addCustomer = (customer: Customer) => {
      const activeType = (activeBusinessTypeRef.current || settings.businessType || 'RETAIL') as BusinessType;
      const stampedCustomer: Customer = {
        ...customer,
        businessType: customer.businessType || activeType,
        customerBusinessType: customer.customerBusinessType || activeType,
        branchId: customer.branchId || activeBranch.id,
        branchName: customer.branchName || activeBranch.name
      };
      setCustomers(prev => [...prev, stampedCustomer]);
      logAction('CUSTOMER', `Added customer: ${customer.name}`);
  };

  const updateCustomer = (customer: Customer) => {
      setCustomers(prev => prev.map(c => c.id === customer.id ? { ...customer, branchId: customer.branchId || c.branchId || activeBranch.id, branchName: customer.branchName || c.branchName || activeBranch.name } : c));
      logAction('CUSTOMER', `Updated customer: ${customer.name}`);
  };

  const deleteCustomer = (id: string) => {
      markOfflineDirty(activeTenantIdRef.current || 'default', activeBusinessTypeRef.current || settings.businessType || 'RETAIL', 'customers', id);
      setCustomers(prev => prev.filter(c => c.id !== id));
      logAction('CUSTOMER', `Deleted customer ID: ${id}`);
  };

  const addCustomerComplaint = (complaint: CustomerComplaint) => {
      const stamped: CustomerComplaint = {
        ...complaint,
        branchId: complaint.branchId || activeBranch.id,
        branchName: complaint.branchName || activeBranch.name
      };
      setCustomerComplaints(prev => [stamped, ...prev]);
      logAction('CUSTOMER', `Added incident/complaint for ${complaint.customerName} involving washer ${complaint.washerStaffName}`);
  };

  const updateCustomerComplaint = (complaint: CustomerComplaint) => {
      setCustomerComplaints(prev => prev.map(c => c.id === complaint.id ? { ...complaint, branchId: complaint.branchId || c.branchId || activeBranch.id, branchName: complaint.branchName || c.branchName || activeBranch.name } : c));
      logAction('CUSTOMER', `Updated incident/complaint #${complaint.id}`);
  };

  const deleteCustomerComplaint = (id: string) => {
      markOfflineDirty(activeTenantIdRef.current || 'default', activeBusinessTypeRef.current || settings.businessType || 'RETAIL', 'customerComplaints', id);
      setCustomerComplaints(prev => prev.filter(c => c.id !== id));
      logAction('CUSTOMER', `Deleted incident/complaint #${id}`);
  };

  const addExpense = (expense: Expense) => {
      const activeType = (activeBusinessTypeRef.current || settings.businessType || 'RETAIL') as BusinessType;
      const stampedExpense: Expense = {
        ...expense,
        businessType: expense.businessType || activeType,
        branchId: expense.branchId || activeBranch.id,
        branchName: expense.branchName || activeBranch.name
      };
      setExpenses(prev => [stampedExpense, ...prev]);
      logAction('EXPENSE', `Logged expense: ${expense.description}`);
  };

  const updateExpense = (expense: Expense) => {
      setExpenses(prev => prev.map(e => e.id === expense.id ? { ...expense, branchId: expense.branchId || e.branchId || activeBranch.id, branchName: expense.branchName || e.branchName || activeBranch.name } : e));
      logAction('EXPENSE', `Updated expense: ${expense.description}`);
  };

  const deleteExpense = (id: string) => {
      markOfflineDirty(activeTenantIdRef.current || 'default', activeBusinessTypeRef.current || settings.businessType || 'RETAIL', 'expenses', id);
      setExpenses(prev => prev.filter(e => e.id !== id));
      logAction('EXPENSE', `Deleted expense ID: ${id}`);
  };

  const addExpenseCategory = (name: string) => setExpenseCategories(prev => [...prev, { id: Math.random().toString(36).substr(2, 9), name }]);
  const updateExpenseCategory = (id: string, name: string) => setExpenseCategories(prev => prev.map(c => c.id === id ? { ...c, name } : c));
  const deleteExpenseCategory = (id: string) => {
      markOfflineDirty(activeTenantIdRef.current || 'default', activeBusinessTypeRef.current || settings.businessType || 'RETAIL', 'expenseCategories', id);
      setExpenseCategories(prev => prev.filter(c => c.id !== id));
  };

  const processReturn = (returnData: Return) => {
      const stampedReturn: Return = {
        ...returnData,
        branchId: returnData.branchId || activeBranch.id,
        branchName: returnData.branchName || activeBranch.name
      };
      setReturns(prev => [stampedReturn, ...prev]);
      const sale = sales.find(s => s.id === returnData.saleId);
      if (sale) {
          const updatedSale = { ...sale, refundedAmount: (sale.refundedAmount || 0) + returnData.totalRefundAmount };
          setSales(prev => prev.map(s => s.id === sale.id ? updatedSale : s));
      }
      returnData.items.forEach(item => {
          if (item.condition === 'SELLABLE') {
              setProducts(prev => prev.map(p => {
                  if (p.id === item.productId && p.trackStock !== false) return { ...p, stock: p.stock + item.quantity };
                  return p;
              }));
          }
      });
      if (returnData.action === 'EXCHANGE') setExchangeCredit(prev => prev + returnData.totalRefundAmount);
      logAction('RETURNS', `Processed return for Sale #${returnData.saleId}`);
  };

  const updateReturn = (returnData: Return) => {
      setReturns(prev => prev.map(r => r.id === returnData.id ? { ...returnData, branchId: returnData.branchId || r.branchId || activeBranch.id, branchName: returnData.branchName || r.branchName || activeBranch.name } : r));
      logAction('RETURNS', `Updated return #${returnData.id}`);
  };

  const deleteReturn = (id: string) => {
      const r = returns.find(ret => ret.id === id);
      if (!r) return;
      const sale = sales.find(s => s.id === r.saleId);
      if (sale) {
          const updatedSale = { ...sale, refundedAmount: Math.max(0, (sale.refundedAmount || 0) - r.totalRefundAmount) };
          setSales(prev => prev.map(s => s.id === sale.id ? updatedSale : s));
      }
      r.items.forEach(item => {
          if (item.condition === 'SELLABLE') {
              setProducts(prev => prev.map(p => {
                  if (p.id === item.productId && p.trackStock !== false) return { ...p, stock: Math.max(0, p.stock - item.quantity) };
                  return p;
              }));
          }
      });
      markOfflineDirty(activeTenantIdRef.current || 'default', activeBusinessTypeRef.current || settings.businessType || 'RETAIL', 'returns', id);
      setReturns(prev => prev.filter(ret => ret.id !== id));
      logAction('RETURNS', `Deleted return #${id}`);
  };

  const addSupplier = (supplier: Supplier) => {
      const stamped: Supplier = { ...supplier, branchId: supplier.branchId || activeBranch.id, branchName: supplier.branchName || activeBranch.name };
      setSuppliers(prev => [...prev, stamped]);
      logAction('SUPPLIER', `Added supplier: ${supplier.name}`);
  };

  const updateSupplier = (supplier: Supplier) => {
      setSuppliers(prev => prev.map(s => s.id === supplier.id ? { ...supplier, branchId: supplier.branchId || s.branchId || activeBranch.id, branchName: supplier.branchName || s.branchName || activeBranch.name } : s));
      logAction('SUPPLIER', `Updated supplier: ${supplier.name}`);
  };

  const deleteSupplier = (id: string) => {
      markOfflineDirty(activeTenantIdRef.current || 'default', activeBusinessTypeRef.current || settings.businessType || 'RETAIL', 'suppliers', id);
      setSuppliers(prev => prev.filter(s => s.id !== id));
      logAction('SUPPLIER', `Deleted supplier ID: ${id}`);
  };

  const addEmployee = (emp: Employee) => {
      const stamped: Employee = { ...emp, branchId: emp.branchId || activeBranch.id, branchName: emp.branchName || activeBranch.name };
      setEmployees(prev => [...prev, stamped]);
      logAction('USER_MGMT', `Added Employee: ${emp.name}`);
  };

  const updateEmployee = (emp: Employee) => {
      setEmployees(prev => prev.map(e => e.id === emp.id ? { ...emp, branchId: emp.branchId || e.branchId || activeBranch.id, branchName: emp.branchName || e.branchName || activeBranch.name } : e));
      logAction('USER_MGMT', `Updated Employee: ${emp.name}`);
  };

  const deleteEmployee = (id: string) => {
      markOfflineDirty(activeTenantIdRef.current || 'default', activeBusinessTypeRef.current || settings.businessType || 'RETAIL', 'employees', id);
      setEmployees(prev => prev.filter(e => e.id !== id));
      logAction('USER_MGMT', `Deleted Employee ID: ${id}`);
  };

  const addPayrollRecord = (record: PayrollRecord) => {
      const stamped: PayrollRecord = { ...record, branchId: record.branchId || activeBranch.id, branchName: record.branchName || activeBranch.name };
      setPayrollRecords(prev => [...prev, stamped]);
      logAction('PAYROLL', `Added Payroll for Employee ID ${record.employeeId}, Month ${record.month}/${record.year}`);
  };

  const updatePayrollRecord = (record: PayrollRecord) => {
      setPayrollRecords(prev => prev.map(r => r.id === record.id ? { ...record, branchId: record.branchId || r.branchId || activeBranch.id, branchName: record.branchName || r.branchName || activeBranch.name } : r));
      logAction('PAYROLL', `Updated Payroll ID ${record.id} status to ${record.status}`);
  };

  const addAttendanceRecord = (record: AttendanceRecord) => {
      const stamped: AttendanceRecord = { ...record, branchId: record.branchId || activeBranch.id, branchName: record.branchName || activeBranch.name };
      setAttendanceRecords(prev => [...prev, stamped]);
      logAction('ATTENDANCE', `Signed In: ${record.employeeName} at ${new Date(record.signInTime).toLocaleTimeString()}`);
  };

  const updateAttendanceRecord = (record: AttendanceRecord) => {
      setAttendanceRecords(prev => prev.map(r => r.id === record.id ? { ...record, branchId: record.branchId || r.branchId || activeBranch.id, branchName: record.branchName || r.branchName || activeBranch.name } : r));
      if (record.signOutTime) {
          logAction('ATTENDANCE', `Signed Out: ${record.employeeName} at ${new Date(record.signOutTime).toLocaleTimeString()}`);
      }
  };

  const addPurchaseOrder = (po: PurchaseOrder) => {
      // Store the initial total as originalTotalCost
      const poWithOriginal: PurchaseOrder = {
        ...po,
        originalTotalCost: po.totalCost,
        branchId: po.branchId || activeBranch.id,
        branchName: po.branchName || activeBranch.name
      };
      setPurchaseOrders(prev => [poWithOriginal, ...prev]);
      logAction('PURCHASE_ORDER', `Created PO #${po.id} for ${po.supplierName}`);
  };

  const updatePurchaseOrder = (po: PurchaseOrder) => {
      setPurchaseOrders(prev => prev.map(p => p.id === po.id ? { ...po, branchId: po.branchId || p.branchId || activeBranch.id, branchName: po.branchName || p.branchName || activeBranch.name } : p));
      logAction('PURCHASE_ORDER', `Updated PO #${po.id}`);
  };

  const deletePurchaseOrder = (id: string) => {
      markOfflineDirty(activeTenantIdRef.current || 'default', activeBusinessTypeRef.current || settings.businessType || 'RETAIL', 'purchaseOrders', id);
      setPurchaseOrders(prev => prev.filter(p => p.id !== id));
      logAction('PURCHASE_ORDER', `Deleted PO #${id}`);
  };

  const receivePurchaseOrder = (id: string) => {
      const po = purchaseOrders.find(p => p.id === id);
      if (!po || po.status === 'RECEIVED') return;
      
      const updatedPO = { ...po, status: 'RECEIVED' as POStatus };
      setPurchaseOrders(prev => prev.map(p => p.id === id ? updatedPO : p));
      logAction('PURCHASE_ORDER', `Received PO #${po.id} from ${po.supplierName}. Status changed to RECEIVED. Stock must be updated manually per item.`);
  };

  const addPOItemToInventory = (poId: string, productId: string) => {
    const po = purchaseOrders.find(p => p.id === poId);
    if (!po || po.status !== 'RECEIVED') return;
    
    const itemIndex = po.items.findIndex(i => i.productId === productId);
    if (itemIndex === -1 || po.items[itemIndex].isInventoryUpdated) return;

    const item = po.items[itemIndex];
    const product = products.find(p => p.id === productId);
    
    if (product) {
      updateProduct({
        ...product,
        stock: product.stock + item.quantity,
        buyingPrice: item.unitCost
      });
      
      const updatedItems = [...po.items];
      updatedItems[itemIndex] = { ...item, isInventoryUpdated: true };
      const updatedPO = { ...po, items: updatedItems };
      
      setPurchaseOrders(prev => prev.map(p => p.id === poId ? updatedPO : p));
      logAction('INVENTORY', `Manual Stock Add: Added ${item.quantity} units of ${item.productName} to inventory from PO #${po.id}`);
    } else {
        showAlert(
            settings.language === 'sw' ? 'Bidhaa Haipatikani' : 'Product Not Found',
            settings.language === 'sw'
                ? `Bidhaa "${item.productName}" haijapatikana kwenye stoo. Tafadhali iunde kwanza.`
                : `Product "${item.productName}" not found in inventory. Please create it first.`
        );
    }
  };

  const addReturnPurchaseOrder = (ret: ReturnPurchaseOrder) => {
      const stampedRet: ReturnPurchaseOrder = {
        ...ret,
        branchId: ret.branchId || activeBranch.id,
        branchName: ret.branchName || activeBranch.name
      };
      setReturnPurchaseOrders(prev => [stampedRet, ...prev]);
      
      // 1. Deduct Stock (Always happens on return)
      ret.items.forEach(item => {
          setProducts(prev => prev.map(p => {
              if (p.id === item.productId && p.trackStock !== false) return { ...p, stock: Math.max(0, p.stock - item.quantity) };
              return p;
          }));
      });

      logAction('RETURN_PO', `Processed PO return #${ret.id} to ${ret.supplierName}. Waiting for financial confirmation.`);
  };

  const confirmReturnPurchaseOrder = (id: string) => {
      const ret = returnPurchaseOrders.find(r => r.id === id);
      if (ret && ret.status === 'PENDING') {
          // 1. Mark as Refunded
          setReturnPurchaseOrders(prev => prev.map(r => r.id === id ? { ...r, status: 'REFUNDED' } : r));

          // 2. Deduct Amount from Purchase Order Total Cost
          setPurchaseOrders(prev => prev.map(po => {
              if (po.id === ret.purchaseOrderId) {
                  return { ...po, totalCost: Math.max(0, po.totalCost - ret.totalAmount) };
              }
              return po;
          }));

          logAction('RETURN_PO', `Confirmed refund for PO return #${id}. Deducted ${formatPrice(ret.totalAmount)} from PO #${ret.purchaseOrderId}`);
      }
  };

  const deleteReturnPurchaseOrder = (id: string) => {
      const ret = returnPurchaseOrders.find(r => r.id === id);
      if (ret) {
          // 1. Restore Stock
          ret.items.forEach(item => {
              setProducts(prev => prev.map(p => {
                  if (p.id === item.productId && p.trackStock !== false) return { ...p, stock: p.stock + item.quantity };
                  return p;
              }));
          });

          // 2. If it was already refunded, Restore Amount to Purchase Order
          if (ret.status === 'REFUNDED') {
              setPurchaseOrders(prev => prev.map(po => {
                  if (po.id === ret.purchaseOrderId) {
                      return { ...po, totalCost: po.totalCost + ret.totalAmount };
                  }
                  return po;
              }));
          }

          markOfflineDirty(activeTenantIdRef.current || 'default', activeBusinessTypeRef.current || settings.businessType || 'RETAIL', 'returnPurchaseOrders', id);
          setReturnPurchaseOrders(prev => prev.filter(r => r.id !== id));
          logAction('RETURN_PO', `Deleted PO return #${id}. Reverted adjustments.`);
      }
  };

  const clearExchangeCredit = () => setExchangeCredit(0);

  const updateSettings = (newSettings: SystemSettings) => {
      const oldType = settings.businessType || 'RETAIL';
      const newType = newSettings.businessType || 'RETAIL';
      const activeTenant = activeTenantIdRef.current || settings.tenantId || 'default';
      const isMasterAdmin = isMasterAdminAccount(user, activeTenant);
      const scopedBranchesForSettings = Array.isArray(newSettings.branches)
        ? filterBranchesForTenant(newSettings.branches, activeTenant, { allowUntagged: (newSettings.tenantId || activeTenant) === activeTenant })
        : undefined;
      const scopedNewSettings: SystemSettings = {
        ...newSettings,
        tenantId: newSettings.tenantId || activeTenant,
        ...(scopedBranchesForSettings && scopedBranchesForSettings.length > 0 ? { branches: scopedBranchesForSettings } : {}),
        ...(isMasterAdmin && newType !== oldType
          ? { storeName: getMasterAdminBusinessName(newType) }
          : {}),
      };
      const isVendorUser = user?.role === UserRole.VENDOR || user?.username === 'vendor';

      if (newType !== oldType) {
          if (user) {
              // 1. Immediately persist current state to oldType partition (authenticated sessions only)
              const currentData = {
                  users, products, categories, units, sales, customers, customerComplaints, expenses, expenseCategories,
                  returns, suppliers, purchaseOrders, returnPurchaseOrders, stockAdjustments, branchTransfers,
                  employees, payrollRecords, attendanceRecords, logs, settings
              };
              const cleanOldData = sanitizeStoreForBusinessType(currentData, oldType as BusinessType);
              persistToLocalStorage(cleanOldData, oldType, activeTenant);
              
              authFetch('/api/store?bType=' + encodeURIComponent(oldType) + '&tenantId=' + encodeURIComponent(activeTenant), {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(cleanOldData)
              }).then(res => {
                  if (!res.ok) markOfflineDirty(activeTenant, oldType);
              }).catch(() => {
                  markOfflineDirty(activeTenant, oldType);
              });
          }

          // 2. Load fresh isolated data for the new business type within this tenant
          activeBusinessTypeRef.current = newType;
          const nextData = loadDataForType(newType, activeTenant);
          applyStoreData(nextData, newType);
          lastSyncedDataRef.current = JSON.stringify(nextData);

          setSettings(scopedNewSettings);
          localStorage.setItem(STORAGE_PREFIX + 'settings', JSON.stringify(scopedNewSettings));
          const newTypeMeta = refreshSyncIndicators(activeTenant, newType);

          if (isVendorUser) {
              const { platformAnnouncement: _omitStaleAnnouncement, ...settingsWithoutAnnouncement } = scopedNewSettings;
              authFetch('/api/settings', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(settingsWithoutAnnouncement)
              }).catch(() => {});
          }

          // 3. Fetch server partition for the new business type & tenant (only overwrite if not dirty offline)
          if (!newTypeMeta.dirty) {
            authFetch('/api/store?bType=' + encodeURIComponent(newType) + '&tenantId=' + encodeURIComponent(activeTenant))
                .then(res => res.ok ? res.json() : null)
                .then(serverData => {
                    if (serverData && typeof serverData === 'object' && !readSyncMeta(activeTenant, newType).dirty) {
                        applyStoreData(serverData, newType);
                    }
                })
                .catch(() => {});
          }

          logAction('SETTINGS', `Switched active business type to ${newType}`);
          return;
      }

      setSettings(scopedNewSettings);
      localStorage.setItem(STORAGE_PREFIX + 'settings', JSON.stringify(scopedNewSettings));
      if (activeTenant !== 'default') {
        localStorage.setItem(getTenantPrefix(activeTenant) + 'settings', JSON.stringify(scopedNewSettings));
      }
      if (scopedNewSettings.language === 'en' || scopedNewSettings.language === 'sw') {
        localStorage.setItem(STORAGE_PREFIX + 'preferred_language', scopedNewSettings.language);
      }

      if (!user) {
        return;
      }

      // Only the Vendor account updates global platform settings (trial policy, subscription pricing, DaliPay)
      // Tenant admins NEVER overwrite global vendor settings with their own business name/subscription!
      if (isVendorUser) {
          authFetch('/api/settings', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                  defaultTrialDays: scopedNewSettings.defaultTrialDays ?? scopedNewSettings.subscriptionPricing?.trialDurationDays,
                  ...(typeof scopedNewSettings.requireRegistrationOtp === 'boolean' ? { requireRegistrationOtp: scopedNewSettings.requireRegistrationOtp } : {}),
                  subscriptionPricing: scopedNewSettings.subscriptionPricing,
                  platformSiteInfo: scopedNewSettings.platformSiteInfo,
                  daliPayConfig: scopedNewSettings.daliPayConfig,
                  emailConfig: scopedNewSettings.emailConfig,
                  language: scopedNewSettings.language
              })
          }).catch(err => console.warn('Failed to post /api/settings:', err));
      }

      // Also post immediately to /api/store with current tenant + partition
      const currentData = {
          users, products, categories, units, sales, customers, customerComplaints, expenses, expenseCategories,
          returns, suppliers, purchaseOrders, returnPurchaseOrders, stockAdjustments, branchTransfers,
          employees, payrollRecords, attendanceRecords, logs, settings: scopedNewSettings
      };
      const cleanStore = sanitizeStoreForBusinessType(currentData, oldType as BusinessType);
      const immediateHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (branchEditedSinceSyncRef.current) {
        immediateHeaders['X-Branch-Edited'] = '1';
      }
      authFetch('/api/store?bType=' + encodeURIComponent(oldType) + '&tenantId=' + encodeURIComponent(activeTenant), {
          method: 'POST',
          headers: immediateHeaders,
          body: JSON.stringify(cleanStore)
      }).catch(err => console.warn('Failed to post /api/store:', err));

      logAction('SETTINGS', 'Updated system settings');
  };

  const activatePro = (key: string) => {
      const sanitizedKey = key.trim().toUpperCase();
      if (sanitizedKey.includes('PRO') && sanitizedKey.length > 10) {
          updateSettings({ ...settings, license: { ...settings.license, type: 'PRO', licenseKey: sanitizedKey } });
          return true;
      } else if (sanitizedKey.includes('TRIAL')) {
          // Parse days from NEXUS-TRIAL-{DAYS}-{RANDOM}
          const parts = sanitizedKey.split('-');
          // NEXUS [0], TRIAL [1], DAYS [2], RANDOM [3]
          if (parts.length >= 3) {
              const daysToExtValue = parseInt(parts[2]);
              if (!isNaN(daysToExtValue) && daysToExtValue > 0) {
                  updateSettings({
                      ...settings,
                      license: {
                          ...settings.license,
                          type: 'TRIAL',
                          trialDurationDays: settings.license.trialDurationDays + daysToExtValue,
                          licenseKey: sanitizedKey
                      }
                  });
                  return true;
              }
          }
      }
      return false;
  };

  const [isSubscriptionModalOpen, setIsSubscriptionModalOpen] = useState(false);
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);

  const openSubscriptionModal = () => setIsSubscriptionModalOpen(true);
  const closeSubscriptionModal = () => setIsSubscriptionModalOpen(false);
  const openRegisterModal = () => setIsRegisterModalOpen(true);
  const closeRegisterModal = () => setIsRegisterModalOpen(false);

  const daysRemaining = useMemo(() => {
      const isVendorUser = user?.role === UserRole.VENDOR || user?.username === 'vendor';
      if (isVendorUser) return 365;

      const activeSubscription = user?.userSubscription || settings?.subscription;
      const activeLicense = user?.userLicense || settings?.license;

      // 1. Check subscription expiry date if available
      if (activeSubscription?.expiryDate) {
          const exp = new Date(activeSubscription.expiryDate);
          if (!isNaN(exp.getTime())) {
              const diffMs = exp.getTime() - now.getTime();
              const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
              return Math.max(0, days);
          }
      }
      // 2. Fallback to standard license
      if (activeLicense?.type === 'PRO') return 365;
      const start = new Date(activeLicense?.startDate || new Date().toISOString());
      const startLocal = new Date(start.getFullYear(), start.getMonth(), start.getDate());
      const currentLocal = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const diffMs = currentLocal.getTime() - startLocal.getTime();
      const daysUsed = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
      const configuredTrialDays = activeLicense?.trialDurationDays || settings?.defaultTrialDays || settings?.subscriptionPricing?.trialDurationDays || 14;
      return Math.max(0, configuredTrialDays - daysUsed);
  }, [user, settings?.subscription, settings?.license, settings?.defaultTrialDays, settings?.subscriptionPricing?.trialDurationDays, now]);

  const isLicenseExpired = useMemo(() => {
      if (user?.role === UserRole.VENDOR || user?.username === 'vendor') return false;
      const activeSubscription = user?.userSubscription || settings?.subscription;
      const activeLicense = user?.userLicense || settings?.license;

      if (activeSubscription) {
          if (activeSubscription.status === 'EXPIRED') return true;
          if ((activeSubscription.status === 'ACTIVE' || activeSubscription.status === 'TRIAL') && daysRemaining > 0) return false;
          if (activeSubscription.status === 'TRIAL' && daysRemaining <= 0) return true;
          if (activeSubscription.status === 'PENDING_PAYMENT') {
              // Do not lock out newly registered users who still have active trial days remaining
              return daysRemaining <= 0;
          }
      }
      return activeLicense?.type === 'TRIAL' && daysRemaining <= 0;
  }, [user, settings?.subscription, settings?.license, daysRemaining]);

  const registerBusiness = async (payload: BusinessRegistrationPayload) => {
      try {
          const res = await fetch('/api/auth/register-business', {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
              body: JSON.stringify(payload)
          });
          const data = await res.json();
          if (!res.ok) {
              const err: any = new Error(data.error || 'Imeshindwa kusajili biashara.');
              if (data.code) err.code = data.code;
              throw err;
          }

          if (data.user) {
              const newTenantId = data.tenantId || data.user.tenantId || 'default';
              setSessionToken(data.token || null);
              const chosenType: BusinessType = (data.businessType || payload.businessType || 'RETAIL') as BusinessType;
              const registeredUser: User = {
                  ...data.user,
                  tenantId: newTenantId,
                  allowedBusinessTypes: [chosenType],
                  permissions: Array.isArray(data.user.permissions) && data.user.permissions.length > 0
                      ? data.user.permissions
                      : getDefaultAdminPermissionsForBusinessType(chosenType)
              };

              const cleanRegAddress = (payload.address || '').trim();
              const initialRegBranches: Branch[] =
                Array.isArray(data.settings?.branches) && data.settings.branches.length > 0
                  ? data.settings.branches.map((b: any) => ({ ...b, tenantId: newTenantId, address: b.address || cleanRegAddress }))
                  : [
                      {
                        id: getDefaultMainBranchId(newTenantId),
                        tenantId: newTenantId,
                        name: `${payload.businessName} (Tawi Kuu)`,
                        code: 'BR-01',
                        phone: payload.phone || '',
                        email: payload.email || '',
                        address: cleanRegAddress,
                        managerName: payload.ownerName || registeredUser.name || payload.username,
                        isMain: true,
                        status: 'ACTIVE',
                        createdAt: new Date().toISOString(),
                      },
                    ];

              // Start cleanly from DEFAULT_SETTINGS (never spread previous owner's settings/branches!)
              const updatedSettings: SystemSettings = {
                  ...DEFAULT_SETTINGS,
                  language: settings.language,
                  platformSiteInfo: settings.platformSiteInfo,
                  subscriptionPricing: settings.subscriptionPricing,
                  defaultTrialDays: settings.defaultTrialDays,
                  ...(data.settings || {}),
                  tenantId: newTenantId,
                  storeName: payload.businessName,
                  storePhone: payload.phone,
                  storeEmail: payload.email || '',
                  storeAddress: cleanRegAddress,
                  businessType: chosenType,
                  branches: initialRegBranches,
                  activeBranchId: initialRegBranches.some((b) => b.id === data.settings?.activeBranchId)
                    ? data.settings.activeBranchId
                    : initialRegBranches[0].id,
                  subscription: data.subscription || data.settings?.subscription || DEFAULT_SETTINGS.subscription,
                  license: data.settings?.license || DEFAULT_SETTINGS.license
              };

              // Synchronously lock hydration & tenantId/businessType BEFORE updating state so zero unrelated tenant data leaks
              isHydratingPartitionRef.current = true;
              activeTenantIdRef.current = newTenantId;
              activeBusinessTypeRef.current = chosenType;
              storeEtagRef.current = null;
              lastPersistedSlicesRef.current = {};
              localStorage.setItem(STORAGE_PREFIX + 'settings', JSON.stringify(updatedSettings));
              if (newTenantId !== 'default') {
                localStorage.setItem(getTenantPrefix(newTenantId) + 'settings', JSON.stringify(updatedSettings));
              }
              sessionStorage.setItem(STORAGE_PREFIX + 'user_session', JSON.stringify(registeredUser));
              localStorage.setItem(STORAGE_PREFIX + 'user_session', JSON.stringify(registeredUser));

              setSettings(updatedSettings);
              setUsers([registeredUser]);

              // Initialize isolated empty partition for the newly created business owner
              const bData = loadDataForType(chosenType, newTenantId);
              setProducts(bData.products);
              setCategories(bData.categories);
              setUnits(bData.units);
              setSales(bData.sales);
              setCustomers(bData.customers);
              setExpenses(bData.expenses);
              setReturns(bData.returns);
              setSuppliers(bData.suppliers);
              setPurchaseOrders(bData.purchaseOrders);
              setReturnPurchaseOrders(bData.returnPurchaseOrders);
              setStockAdjustments(bData.stockAdjustments);
              setBranchTransfers(bData.branchTransfers || []);
              setEmployees(bData.employees);
              setPayrollRecords(bData.payrollRecords);
              setAttendanceRecords(bData.attendanceRecords);
              setCustomerComplaints(bData.customerComplaints || []);
              setLogs(bData.logs);

              setUser(registeredUser);
              setTempUser(null);
              setIsOnline(true);
              setNeedsReauthToSync(false);
              saveOfflineAuthProfile({
                tenantId: newTenantId,
                businessType: chosenType,
                businessName: payload.businessName,
                ownerName: payload.ownerName || registeredUser.name || payload.username,
                username: payload.username,
                user: registeredUser,
                password: payload.password,
              }).catch(() => {});
              // Pull fresh server state for the registered tenant & businessType partition first
              await pullPartitionFromServer(chosenType, newTenantId, { forceServerTruth: true });
              const regMainBranch = initialRegBranches[0];
              logAction(
                'AUTH',
                `New ${chosenType} business registered: ${payload.businessName} (${newTenantId})`,
                registeredUser,
                regMainBranch ? { id: regMainBranch.id, name: regMainBranch.name } : undefined
              );
          }
          return data;
      } catch (err: any) {
          throw err;
      }
  };

  const renewSubscriptionWithDaliPay = async (reference: string, plan: SubscriptionPlan, amount: number) => {
      try {
          const currentBType = (activeBusinessTypeRef.current || settings.businessType || 'RETAIL') as BusinessType;
          const currentTenant = activeTenantIdRef.current || settings.tenantId || user?.tenantId || 'default';

          // Server already ran applySubscriptionRenewal() on completed payment — pull authoritative partition FIRST
          // so we get the renewed subscription together with all real staff/cashiers and edited branches without clobbering server!
          const pulled = await pullPartitionFromServer(currentBType, currentTenant, { forceServerTruth: true });
          if (pulled) {
              return true;
          }

          // Fallback ONLY if server pull was unreachable: update subscription locally without wiping users/branches
          const daysToAdd = plan === 'ANNUAL' ? 365 : plan === 'SEMI_ANNUAL' ? 180 : plan === 'QUARTERLY' ? 90 : 30;
          let baseDate = new Date();
          if (settings?.subscription?.expiryDate) {
              const currentExp = new Date(settings.subscription.expiryDate);
              if (!isNaN(currentExp.getTime()) && currentExp.getTime() > baseDate.getTime()) {
                  baseDate = currentExp;
              }
          }
          const newExpDate = new Date(baseDate.getTime() + daysToAdd * 24 * 60 * 60 * 1000).toISOString();

          const updatedSub = {
              ...(settings.subscription || {}),
              plan: plan,
              status: 'ACTIVE' as const,
              startDate: settings.subscription?.startDate || new Date().toISOString(),
              expiryDate: newExpDate,
              trialDurationDays: daysToAdd,
              monthlyFeeTZS: settings.subscription?.monthlyFeeTZS || 30000,
              annualFeeTZS: settings.subscription?.annualFeeTZS || 280000,
              lastPaymentDate: new Date().toISOString(),
              lastPaymentReference: reference,
              lastPaymentAmount: amount,
              lastPaymentProvider: 'DALIPAY' as const,
              autoRenew: true,
              licenseKey: `DALI-PRO-${reference}`
          };

          const updatedLicense = {
              ...settings.license,
              type: 'PRO' as const,
              trialDurationDays: (settings.license.trialDurationDays || 30) + daysToAdd,
              licenseKey: `DALI-PRO-${reference}`
          };

          const newSettings = {
              ...settings,
              subscription: updatedSub,
              license: updatedLicense
          };

          if (user) {
              const updatedUser = {
                  ...user,
                  userSubscription: updatedSub,
                  userLicense: updatedLicense
              };
              setUser(updatedUser);
              setUsers(prev => prev.map(u => u.id === updatedUser.id ? updatedUser : u));
              sessionStorage.setItem(STORAGE_PREFIX + 'user_session', JSON.stringify(updatedUser));
              localStorage.setItem(STORAGE_PREFIX + 'user_session', JSON.stringify(updatedUser));
          }

          updateSettings(newSettings);
          return true;
      } catch (e) {
          console.error('Error renewing subscription locally:', e);
          return false;
      }
  };

  // Anchor any legacy records (missing branchId) to the current main branch so they never leak into new branches
  const anchorLegacyRecordsToBranch = (anchorBranchId: string, anchorBranchName?: string) => {
    const stampIfMissing = <T extends { branchId?: string; branchName?: string }>(list: T[]): T[] => {
      let changed = false;
      const next = list.map(item => {
        if (!item.branchId) {
          changed = true;
          return { ...item, branchId: anchorBranchId, ...(anchorBranchName && !item.branchName ? { branchName: anchorBranchName } : {}) };
        }
        return item;
      });
      return changed ? next : list;
    };
    setProducts(prev => stampIfMissing(prev));
    setCategories(prev => stampIfMissing(prev));
    setSales(prev => stampIfMissing(prev));
    setCustomers(prev => stampIfMissing(prev));
    setCustomerComplaints(prev => stampIfMissing(prev));
    setExpenses(prev => stampIfMissing(prev));
    setReturns(prev => stampIfMissing(prev));
    setSuppliers(prev => stampIfMissing(prev));
    setPurchaseOrders(prev => stampIfMissing(prev));
    setReturnPurchaseOrders(prev => stampIfMissing(prev));
    setStockAdjustments(prev => stampIfMissing(prev));
    setEmployees(prev => stampIfMissing(prev));
    setPayrollRecords(prev => stampIfMissing(prev));
    setAttendanceRecords(prev => stampIfMissing(prev));
    setLogs(prev => stampIfMissing(prev));
  };

  // Branch management operations
  const setActiveBranch = (branchId: string) => {
    const target = accessibleBranches.find(b => b.id === branchId);
    if (!target) {
      if (isBranchRestricted) {
        showAlert(
          settings.language === 'sw' ? 'Ruhusa Imekataliwa' : 'Access Restricted',
          settings.language === 'sw'
            ? 'Huna ruhusa ya kufikia tawi hili. Wasiliana na msimamizi wa biashara.'
            : 'You do not have access to this branch. Contact your business administrator.'
        );
      }
      return;
    }
    updateSettings({
      ...settings,
      activeBranchId: branchId
    });
    logAction('SETTINGS', `Tawi linalotumika limebadilishwa kuwa: ${target.name} (${target.code})`, undefined, { id: target.id, name: target.name });
    showAlert(
      settings.language === 'sw' ? 'Tawi Limebadilishwa' : 'Branch Switched',
      settings.language === 'sw'
        ? `Sasa unatumia: ${target.name}`
        : `Active branch changed to ${target.name}`
    );
  };

  const addBranch = (branchData: Omit<Branch, 'id' | 'createdAt'>): Branch => {
    branchEditedSinceSyncRef.current = true;
    const existingMain = branches.find(b => b.isMain) || branches[0];
    if (existingMain) {
      anchorLegacyRecordsToBranch(existingMain.id, existingMain.name);
    }
    const currentOwnerTenant = activeTenantIdRef.current || settings.tenantId || user?.tenantId || 'default';
    const newBranch: Branch = {
      ...branchData,
      id: 'branch_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      tenantId: currentOwnerTenant,
      createdAt: new Date().toISOString()
    };
    let currentBranches = [...branches];
    if (newBranch.isMain) {
      currentBranches = currentBranches.map(b => ({ ...b, isMain: false }));
    }
    const updatedBranches = [...currentBranches, newBranch];
    updateSettings({
      ...settings,
      branches: updatedBranches,
      activeBranchId: newBranch.id
    });
    logAction('SETTINGS', `Tawi jipya limesajiliwa: ${newBranch.name} (${newBranch.code})`, undefined, { id: newBranch.id, name: newBranch.name });
    showAlert(
      settings.language === 'sw' ? 'Tawi Limesajiliwa!' : 'Branch Created!',
      settings.language === 'sw'
        ? `Tawi la "${newBranch.name}" limesajiliwa kikamilifu likiwa safi (bila data za matawi mengine) na sasa lipo tayari kutumika.`
        : `Branch "${newBranch.name}" created with isolated empty data and is now active.`
    );
    return newBranch;
  };

  const updateBranch = (id: string, updates: Partial<Branch>) => {
    branchEditedSinceSyncRef.current = true;
    if (updates.isMain) {
      const existingMain = branches.find(b => b.isMain) || branches[0];
      if (existingMain) {
        anchorLegacyRecordsToBranch(existingMain.id, existingMain.name);
      }
    }
    const currentOwnerTenant = activeTenantIdRef.current || user?.tenantId || settings.tenantId || 'default';
    const updatedBranches = branches.map(b => {
      if (b.id === id) {
        return { ...b, ...updates, tenantId: currentOwnerTenant };
      }
      if (updates.isMain) {
        return { ...b, isMain: false, tenantId: b.tenantId || currentOwnerTenant };
      }
      return b.tenantId ? b : { ...b, tenantId: currentOwnerTenant };
    });
    updateSettings({
      ...settings,
      branches: updatedBranches
    });
    logAction('SETTINGS', `Taarifa za tawi ${updates.name || id} zimesasishwa.`);
    showAlert(
      settings.language === 'sw' ? 'Tawi Limesasishwa' : 'Branch Updated',
      settings.language === 'sw' ? 'Taarifa za tawi zimehifadhiwa kikamilifu.' : 'Branch details updated successfully.'
    );
  };

  const deleteBranch = (id: string): boolean => {
    const target = branches.find(b => b.id === id);
    if (!target) return false;
    if (target.isMain || branches.length <= 1) {
      showAlert(
        settings.language === 'sw' ? 'Huwezi Kufuta' : 'Cannot Delete',
        settings.language === 'sw'
          ? 'Huwezi kufuta Tawi Kuu au tawi pekee lililopo. Weka tawi lingine kuwa Kuu kwanza.'
          : 'You cannot delete the primary main branch or the last remaining branch.'
      );
      return false;
    }
    branchEditedSinceSyncRef.current = true;
    const remaining = branches.filter(b => b.id !== id);
    const nextActive = activeBranchId === id ? remaining[0].id : activeBranchId;
    updateSettings({
      ...settings,
      branches: remaining,
      activeBranchId: nextActive
    });
    logAction('SETTINGS', `Tawi limefutwa: ${target.name}`);
    showAlert(
      settings.language === 'sw' ? 'Tawi Limefutwa' : 'Branch Deleted',
      settings.language === 'sw' ? `Tawi "${target.name}" limeondolewa kwenye mfumo.` : `Branch "${target.name}" has been removed.`
    );
    return true;
  };

  const setMainBranch = (id: string) => {
    const target = branches.find(b => b.id === id);
    if (!target) return;
    branchEditedSinceSyncRef.current = true;
    const existingMain = branches.find(b => b.isMain) || branches[0];
    if (existingMain) {
      anchorLegacyRecordsToBranch(existingMain.id, existingMain.name);
    }
    const updatedBranches = branches.map(b => ({
      ...b,
      isMain: b.id === id
    }));
    updateSettings({
      ...settings,
      branches: updatedBranches
    });
    logAction('SETTINGS', `Tawi Kuu limewekwa kuwa: ${target.name}`);
    showAlert(
      settings.language === 'sw' ? 'Tawi Kuu Limebadilishwa' : 'Main Branch Set',
      settings.language === 'sw' ? `"${target.name}" sasa ndilo Tawi Kuu la biashara.` : `"${target.name}" is now the primary branch.`
    );
  };

  // Cross-branch item/stock transfer engine (server-verified online + seamless offline fallback)
  const transferItemsBetweenBranches = async (payload: {
    fromBranchId: string;
    toBranchId: string;
    items: { productId: string; quantity: number }[];
    notes?: string;
  }): Promise<{ success: boolean; message: string; transfer?: BranchTransfer }> => {
    const sw = settings.language === 'sw';
    const { fromBranchId, toBranchId, notes } = payload;
    const rawItems = Array.isArray(payload.items) ? payload.items : [];

    if (!fromBranchId || !toBranchId || fromBranchId === toBranchId) {
      return {
        success: false,
        message: sw ? 'Chagua matawi mawili tofauti (tawi linalotuma na linalopokea).' : 'Please select two different branches (source and destination).'
      };
    }

    const fromBranch = branches.find(b => b.id === fromBranchId);
    const toBranch = branches.find(b => b.id === toBranchId);
    if (!fromBranch || !toBranch) {
      return {
        success: false,
        message: sw ? 'Tawi lililochaguliwa halijapatikana.' : 'Selected branch was not found.'
      };
    }

    if (isBranchRestricted && !accessibleBranches.some(b => b.id === fromBranchId)) {
      return {
        success: false,
        message: sw ? 'Huna ruhusa ya kutuma bidhaa kutoka tawi hili.' : 'You do not have permission to transfer items from this branch.'
      };
    }

    // Aggregate duplicate productIds in the same transfer payload
    const aggregatedMap = new Map<string, number>();
    for (const row of rawItems) {
      const qty = Number(row.quantity);
      if (!row.productId || !Number.isFinite(qty) || qty <= 0) continue;
      aggregatedMap.set(row.productId, (aggregatedMap.get(row.productId) || 0) + qty);
    }

    if (aggregatedMap.size === 0) {
      return {
        success: false,
        message: sw ? 'Chagua angalau bidhaa moja yenye idadi sahihi (> 0).' : 'Select at least one product with a valid quantity greater than zero.'
      };
    }

    const sourceProductsPool = products.filter(p => belongsToBranch(p.branchId, fromBranchId));
    const validatedEntries: Array<{ sourceProduct: Product; quantity: number }> = [];

    for (const [productId, quantity] of aggregatedMap.entries()) {
      const sp = sourceProductsPool.find(p => p.id === productId);
      if (!sp) {
        return {
          success: false,
          message: sw ? 'Bidhaa haipatikani kwenye tawi linalotuma.' : 'Product not found in source branch.'
        };
      }
      if (sp.trackStock !== false && quantity > sp.stock) {
        return {
          success: false,
          message: sw
            ? `Stoki ya "${sp.name}" haitoshi kwenye ${fromBranch.name} (zilizopo: ${sp.stock}, unazotuma: ${quantity}).`
            : `Insufficient stock for "${sp.name}" in ${fromBranch.name} (available: ${sp.stock}, requested: ${quantity}).`
        };
      }
      validatedEntries.push({ sourceProduct: sp, quantity });
    }

    const nowIso = new Date().toISOString();
    const dateStamp = nowIso.slice(0, 10).replace(/-/g, '');
    const randSuffix = Math.floor(1000 + Math.random() * 9000);
    const transferId = `trf_${Date.now()}_${randSuffix}`;
    const transferNumber = `TRF-${dateStamp}-${randSuffix}`;
    const activeType = (activeBusinessTypeRef.current || settings.businessType || 'RETAIL') as BusinessType;
    const currentTenant = activeTenantIdRef.current || settings.tenantId || 'default';
    const cleanNotes = (notes || '').trim().slice(0, 500);

    // Build updated local arrays cleanly
    let nextProducts = products.map(p => (
      !p.branchId ? { ...p, branchId: mainBranchId, branchName: (branches.find(b => b.id === mainBranchId)?.name || 'Tawi Kuu') } : { ...p }
    ));
    let nextCategories = categories.map(c => (
      !c.branchId ? { ...c, branchId: mainBranchId } : { ...c }
    ));
    const newAdjustments: StockAdjustment[] = [];
    const transferItems: BranchTransferItem[] = [];

    for (const { sourceProduct, quantity } of validatedEntries) {
      // 1. Deduct from source branch product
      const srcIdx = nextProducts.findIndex(p => p.id === sourceProduct.id);
      if (srcIdx === -1) continue;
      const prevSrcStock = nextProducts[srcIdx].stock;
      const deductedSrc = deductProductStockFEFO(nextProducts[srcIdx], quantity);
      nextProducts[srcIdx] = {
        ...deductedSrc,
        branchId: fromBranchId,
        branchName: fromBranch.name
      };

      newAdjustments.push({
        id: `ADJ-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        productId: sourceProduct.id,
        productName: sourceProduct.name,
        sku: sourceProduct.sku,
        type: 'CUSTOM',
        customReason: sw ? `Uhamisho Kwenda ${toBranch.name}` : `Transfer Out to ${toBranch.name}`,
        direction: 'DECREASE',
        quantity,
        previousStock: prevSrcStock,
        newStock: nextProducts[srcIdx].stock,
        date: nowIso,
        adjustedBy: user?.name || 'Admin',
        notes: `${transferNumber}${cleanNotes ? ` - ${cleanNotes}` : ''}`,
        costImpact: quantity * (sourceProduct.buyingPrice || 0),
        branchId: fromBranchId,
        branchName: fromBranch.name
      });

      // 2. Ensure matching category exists in destination branch
      const sourceCat = nextCategories.find(c => c.id === sourceProduct.categoryId);
      let destCategoryId = sourceProduct.categoryId;
      if (sourceCat) {
        const existingDestCat = nextCategories.find(
          c => belongsToBranch(c.branchId, toBranchId) && c.name.trim().toLowerCase() === sourceCat.name.trim().toLowerCase()
        );
        if (existingDestCat) {
          destCategoryId = existingDestCat.id;
        } else {
          const createdCat: Category = {
            id: `cat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            name: sourceCat.name,
            businessType: activeType,
            tenantId: currentTenant,
            branchId: toBranchId,
            branchName: toBranch.name
          };
          nextCategories.push(createdCat);
          destCategoryId = createdCat.id;
        }
      }

      // 3. Find or create product in destination branch
      const normSku = (sourceProduct.sku || '').trim().toLowerCase();
      const normName = (sourceProduct.name || '').trim().toLowerCase();
      const destIdx = nextProducts.findIndex(p =>
        belongsToBranch(p.branchId, toBranchId) && (
          (normSku && (p.sku || '').trim().toLowerCase() === normSku) ||
          (p.name || '').trim().toLowerCase() === normName
        )
      );

      let destinationProductId: string;
      let prevDestStock = 0;
      let newDestStock = quantity;

      if (destIdx >= 0) {
        const destProd = nextProducts[destIdx];
        destinationProductId = destProd.id;
        prevDestStock = destProd.stock;
        newDestStock = destProd.trackStock === false ? destProd.stock : destProd.stock + quantity;
        nextProducts[destIdx] = {
          ...destProd,
          stock: newDestStock,
          branchId: toBranchId,
          branchName: toBranch.name
        };
      } else {
        destinationProductId = `prod_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const clonedProduct: Product = {
          ...sourceProduct,
          id: destinationProductId,
          categoryId: destCategoryId,
          stock: sourceProduct.trackStock === false ? sourceProduct.stock : quantity,
          openBalance: sourceProduct.trackStock === false ? sourceProduct.openBalance : quantity,
          batches: undefined,
          businessType: activeType,
          tenantId: currentTenant,
          branchId: toBranchId,
          branchName: toBranch.name
        };
        nextProducts.push(clonedProduct);
        prevDestStock = 0;
        newDestStock = clonedProduct.stock;
      }

      newAdjustments.push({
        id: `ADJ-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        productId: destinationProductId,
        productName: sourceProduct.name,
        sku: sourceProduct.sku,
        type: 'CUSTOM',
        customReason: sw ? `Uhamisho Kutoka ${fromBranch.name}` : `Transfer In from ${fromBranch.name}`,
        direction: 'INCREASE',
        quantity,
        previousStock: prevDestStock,
        newStock: newDestStock,
        date: nowIso,
        adjustedBy: user?.name || 'Admin',
        notes: `${transferNumber}${cleanNotes ? ` - ${cleanNotes}` : ''}`,
        costImpact: quantity * (sourceProduct.buyingPrice || 0),
        branchId: toBranchId,
        branchName: toBranch.name
      });

      transferItems.push({
        sourceProductId: sourceProduct.id,
        destinationProductId,
        productName: sourceProduct.name,
        sku: sourceProduct.sku,
        unit: sourceProduct.unit,
        quantity,
        buyingPrice: sourceProduct.buyingPrice || 0,
        sellingPrice: sourceProduct.price || 0
      });
    }

    const totalQuantity = transferItems.reduce((sum, it) => sum + it.quantity, 0);
    const totalValue = transferItems.reduce((sum, it) => sum + (it.quantity * (it.buyingPrice || it.sellingPrice || 0)), 0);

    const transferRecord: BranchTransfer = {
      id: transferId,
      transferNumber,
      fromBranchId,
      fromBranchName: fromBranch.name,
      toBranchId,
      toBranchName: toBranch.name,
      items: transferItems,
      totalItemsCount: transferItems.length,
      totalQuantity,
      totalValue,
      notes: cleanNotes || undefined,
      status: 'COMPLETED',
      transferredBy: user?.name || 'Admin',
      transferredById: user?.id,
      date: nowIso,
      businessType: activeType,
      tenantId: currentTenant
    };

    // Attempt server-verified atomic transfer when online with an active session token
    const isOfflineNow = typeof navigator !== 'undefined' && !navigator.onLine;
    const missingAuthToken = !getSessionToken();

    if (!isOfflineNow && !missingAuthToken) {
      try {
        const res = await authFetch('/api/branches/transfer?bType=' + encodeURIComponent(activeType) + '&tenantId=' + encodeURIComponent(currentTenant), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Client-Id': clientIdRef.current
          },
          body: JSON.stringify({
            transferId,
            transferNumber,
            fromBranchId,
            toBranchId,
            items: validatedEntries.map(v => ({ productId: v.sourceProduct.id, quantity: v.quantity })),
            notes: cleanNotes,
            bType: activeType,
            tenantId: currentTenant
          })
        });

        if (res.ok) {
          const json = await res.json();
          if (json?.etag) storeEtagRef.current = json.etag;
          if (json?.store && typeof json.store === 'object') {
            applyStoreData(json.store, activeType);
            persistToLocalStorage(json.store, activeType, currentTenant);
            return {
              success: true,
              transfer: json.transfer || transferRecord,
              message: sw
                ? `Bidhaa ${transferItems.length} (jumla ${totalQuantity}) zimehamishwa kutoka "${fromBranch.name}" kwenda "${toBranch.name}".`
                : `Transferred ${transferItems.length} item(s) (${totalQuantity} units) from "${fromBranch.name}" to "${toBranch.name}".`
            };
          }
        } else if (res.status >= 400 && res.status < 500 && res.status !== 404) {
          const errJson = await res.json().catch(() => ({}));
          return {
            success: false,
            message: errJson?.error || (sw ? 'Uhamisho umeshindwa kwenye seva.' : 'Transfer rejected by server.')
          };
        }
      } catch {
        // Fallback cleanly to local + offline sync queue if network dropped mid-request
      }
    }

    // Apply locally (offline or fallback) — auto-sync will push to server
    setProducts(nextProducts);
    setCategories(nextCategories);
    setStockAdjustments(prev => [...newAdjustments, ...prev]);
    setBranchTransfers(prev => [transferRecord, ...prev]);
    logAction('INVENTORY', `Transfer ${transferNumber}: Sent ${transferItems.length} item(s) (${totalQuantity} units) to ${toBranch.name}`, undefined, { id: fromBranchId, name: fromBranch.name });
    logAction('INVENTORY', `Transfer ${transferNumber}: Received ${transferItems.length} item(s) (${totalQuantity} units) from ${fromBranch.name}`, undefined, { id: toBranchId, name: toBranch.name });

    return {
      success: true,
      transfer: transferRecord,
      message: sw
        ? `Bidhaa ${transferItems.length} (jumla ${totalQuantity}) zimehamishwa kutoka "${fromBranch.name}" kwenda "${toBranch.name}".`
        : `Transferred ${transferItems.length} item(s) (${totalQuantity} units) from "${fromBranch.name}" to "${toBranch.name}".`
    };
  };

  const formatPrice = (amount: number) => new Intl.NumberFormat('en-TZ', { style: 'currency', currency: 'TZS' }).format(amount);
  const getLocalDate = (date: Date) => {
      const offset = date.getTimezoneOffset();
      const localDate = new Date(date.getTime() - (offset * 60 * 1000));
      return localDate.toISOString().split('T')[0];
  };

  const sendBulkSMS = (message: string, recipients: Customer[]) => {
      const sw = settings.language === 'sw';
      const smsConfig = settings.smsConfig;

      if (!smsConfig || !smsConfig.enabled) {
          showAlert(
              sw ? 'Hitilafu ya SMS' : 'SMS Error',
              sw ? 'Huduma ya SMS haijawashwa kwenye mipangilio.' : 'SMS service is not enabled in settings.'
          );
          return;
      }

      const phones = recipients
          .map(r => String(r?.phone || '').trim())
          .filter(Boolean);

      if (phones.length === 0) {
          showAlert(
              sw ? 'Hakuna Namba' : 'No Phone Numbers',
              sw ? 'Wateja waliochaguliwa hawana namba za simu.' : 'Selected customers have no phone numbers.'
          );
          return;
      }

      if (smsConfig.method === 'LINK') {
          const clean = phones[0].replace(/[^0-9]/g, '');
          const waPhone = clean.startsWith('0') && clean.length === 10 ? `255${clean.slice(1)}` : clean;
          const url = `https://wa.me/${encodeURIComponent(waPhone)}?text=${encodeURIComponent(message)}`;
          const link = document.createElement('a');
          link.href = url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.click();
          return;
      }

      void (async () => {
          try {
              const res = await authFetch('/api/sms/send', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                      message,
                      recipients: phones,
                      businessName: settings.storeName,
                      tenantId: user?.tenantId || settings.tenantId,
                  }),
              });
              const data = await res.json().catch(() => ({}));
              if (typeof data?.newBalance === 'number') {
                  window.dispatchEvent(
                      new CustomEvent('nexus-sms-balance-updated', { detail: { balance: data.newBalance } })
                  );
              } else if (typeof data?.balance === 'number') {
                  window.dispatchEvent(
                      new CustomEvent('nexus-sms-balance-updated', { detail: { balance: data.balance } })
                  );
              }

              if (!res.ok || !data?.success) {
                  showAlert(
                      sw ? 'Imeshindwa Kutuma SMS' : 'SMS Send Failed',
                      data?.error || (sw ? 'Hitilafu wakati wa kutuma SMS.' : 'Failed to send SMS.')
                  );
                  return;
              }

              logAction(
                  'SYSTEM',
                  `Sent ${data.sentCount} SMS (${data.creditsUsed} credits used, remaining: ${data.newBalance})`
              );
              showAlert(
                  sw ? 'SMS Zimetumwa' : 'SMS Sent',
                  sw
                      ? `SMS zimetumwa kwa wapokeaji ${data.sentCount}${data.failedCount > 0 ? ` (${data.failedCount} zilishindwa na salio limerudishwa)` : ''}. Salio lililobaki: SMS ${Number(data.newBalance).toLocaleString()}.`
                      : `Sent to ${data.sentCount} recipient(s)${data.failedCount > 0 ? ` (${data.failedCount} failed & refunded)` : ''}. Remaining balance: ${Number(data.newBalance).toLocaleString()} SMS.`
              );
          } catch (err: any) {
              showAlert(
                  sw ? 'Hitilafu ya Mtandao' : 'Network Error',
                  err?.message || (sw ? 'Imeshindwa kuwasiliana na server ya SMS.' : 'Could not reach SMS server.')
              );
          }
      })();
  };

  const sendEmailReport = async (type: EmailReportType, recipient: string, dateRange?: any) => {
      const sDate = dateRange?.startDate || dateRange?.start;
      const eDate = dateRange?.endDate || dateRange?.end;
      const fullState = type === 'BACKUP' ? {
          users, products, categories, sales, customers, expenses, settings, logs, returns, suppliers, purchaseOrders, returnPurchaseOrders, branchTransfers
      } : null;

      const success = await processEmailReport(type, settings, recipient, {
          sales: branchSales, products: branchProducts, expenses: branchExpenses, returns: branchReturns, customers: branchCustomers, purchaseOrders: branchPurchaseOrders, startDate: sDate, endDate: eDate, fullState
      });
      if (success) {
          logAction('EMAIL', `Sent ${type} report to ${recipient}`);
          return true;
      }
      return false;
  };

  const t = (key: string) => {
      const lang = settings.language || 'en';
      return (TRANSLATIONS[lang] as any)?.[key] || (TRANSLATIONS.en as any)?.[key] || key;
  };

  const exportSystemData = (isAuto: boolean = false) => {
      const data = {
          version: '1.0', timestamp: new Date().toISOString(),
          users, products, categories, sales, customers, expenses, settings, logs, returns, 
          exchangeCredit, suppliers, purchaseOrders, returnPurchaseOrders, branchTransfers
      };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const prefix = isAuto ? 'nexus_autobackup_' : 'nexus_backup_';
      const datePart = new Date().toISOString().split('T')[0];
      const timePart = new Date().getTime();
      a.download = `${prefix}${datePart}_${timePart}.json`;
      a.click();
      logAction('SYSTEM', isAuto ? 'Automatic system backup generated' : 'Exported system data backup');
  };

  const importSystemData = (json: string) => {
      try {
          const data = JSON.parse(json);
          if (data.users) setUsers(data.users);
          if (data.products) setProducts(data.products);
          if (data.categories) setCategories(data.categories);
          if (data.sales) setSales(data.sales);
          if (data.customers) setCustomers(data.customers);
          if (data.expenses) setExpenses(data.expenses);
          if (data.settings) setSettings(data.settings);
          if (data.logs) setLogs(data.logs);
          if (data.returns) setReturns(data.returns);
          if (data.exchangeCredit) setExchangeCredit(data.exchangeCredit);
          if (data.suppliers) setSuppliers(data.suppliers);
          if (data.purchaseOrders) setPurchaseOrders(data.purchaseOrders);
          if (data.returnPurchaseOrders) setReturnPurchaseOrders(data.returnPurchaseOrders);
          if (data.branchTransfers) setBranchTransfers(data.branchTransfers);
          logAction('SYSTEM', 'Imported system data backup');
          return true;
      } catch (e) {
          showAlert(settings.language === 'sw' ? 'Hitilafu' : 'Error', settings.language === 'sw' ? 'Faili ya backup haifai.' : 'Invalid backup file.');
          return false;
      }
  };

  const clearSystemData = (force = false, chosenBusinessType?: BusinessType) => {
      const typeToSet: BusinessType = (chosenBusinessType || activeBusinessTypeRef.current || settings.businessType || 'RETAIL') as BusinessType;
      const currentTenant = activeTenantIdRef.current || settings.tenantId || 'default';
      const performReset = async () => {
          const resetData = {
              users: users,
              products: [],
              categories: [],
              units: INITIAL_UNITS,
              sales: [],
              customers: [],
              customerComplaints: [],
              expenses: [],
              expenseCategories: INITIAL_EXPENSE_CATEGORIES,
              logs: [],
              returns: [],
              suppliers: [],
              purchaseOrders: [],
              returnPurchaseOrders: [],
              stockAdjustments: [],
              branchTransfers: [],
              employees: [],
              payrollRecords: [],
              attendanceRecords: [],
              settings: {
                  ...settings,
                  tenantId: currentTenant,
                  businessType: typeToSet,
                  demoActive: {
                      ...(settings.demoActive || {}),
                      [typeToSet]: false
                  }
              }
          };

          try {
              // 1. Purge MySQL relational tables strictly for THIS tenant + businessType
              await authFetch('/api/database/reset?bType=' + encodeURIComponent(typeToSet) + '&tenantId=' + encodeURIComponent(currentTenant), {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ businessType: typeToSet, tenantId: currentTenant })
              });
          } catch (e) {
              console.warn("Notice: MySQL reset endpoint call:", e);
          }

          try {
              // 2. Clear server store partition strictly for THIS tenant + businessType
              await authFetch('/api/store?bType=' + encodeURIComponent(typeToSet) + '&tenantId=' + encodeURIComponent(currentTenant), {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(resetData)
              });
          } catch (e) {
              console.error("Failed to clean server storage:", e);
          }

          // 3. Clear ONLY localStorage keys belonging strictly to this tenant + businessType
          const tPrefix = getTenantPrefix(currentTenant);
          const bPrefix = tPrefix + typeToSet + '_';
          const keysToRemove: string[] = [];
          for (let i = 0; i < localStorage.length; i++) {
              const k = localStorage.key(i);
              if (k && k.startsWith(bPrefix)) {
                  keysToRemove.push(k);
              }
          }
          keysToRemove.forEach(k => localStorage.removeItem(k));

          // Also purge any old unpartitioned keys for default tenant
          if (currentTenant === 'default') {
              const legacyKeys = [
                'products', 'categories', 'units', 'sales', 'customers',
                'expenses', 'expense_categories', 'returns', 'suppliers',
                'purchase_orders', 'return_purchase_orders', 'stock_adjustments',
                'employees', 'payroll', 'attendance', 'logs'
              ];
              legacyKeys.forEach(lk => localStorage.removeItem(STORAGE_PREFIX + lk));
          }

          // Update settings with demoActive[typeToSet] = false
          const updatedSettings: SystemSettings = {
              ...settings,
              tenantId: currentTenant,
              businessType: typeToSet,
              demoActive: {
                  RETAIL: false,
                  RESTAURANT: false,
                  PHARMACY: false,
                  STATIONERY: false,
                  MICROFINANCE: false,
                  CAR_WASH: false,
                  ...(settings.demoActive || {}),
                  [typeToSet]: false
              }
          };
          localStorage.setItem(STORAGE_PREFIX + 'settings', JSON.stringify(updatedSettings));
          storeEtagRef.current = null;
          lastSyncedDataRef.current = '';

          // Reset local React states cleanly without forcing a full browser reload
          setProducts([]);
          setCategories([]);
          setSales([]);
          setReturns([]);
          setCustomers([]);
          setCustomerComplaints([]);
          setSuppliers([]);
          setPurchaseOrders([]);
          setReturnPurchaseOrders([]);
          setStockAdjustments([]);
          setBranchTransfers([]);
          setExpenses([]);
          setEmployees([]);
          setPayrollRecords([]);
          setAttendanceRecords([]);
          setLogs([]);
          setExchangeCredit(0);
          setSettings(updatedSettings);
          
          logAction('SYSTEM', `System Reset performed specifically for ${currentTenant}/${typeToSet}`);
      };

      if (force) {
          performReset();
          return;
      }

      const bTypeName = 
        typeToSet === 'RESTAURANT' ? (settings.language === 'sw' ? 'Mgahawa / Cafe' : 'Restaurant') :
        typeToSet === 'PHARMACY' ? (settings.language === 'sw' ? 'Duka la Dawa (Pharmacy)' : 'Pharmacy') :
        typeToSet === 'CAR_WASH' ? (settings.language === 'sw' ? 'Kuosha Magari (Car Wash)' : 'Car Wash') :
        typeToSet === 'STATIONERY' ? (settings.language === 'sw' ? 'Stationery' : 'Stationery') :
        typeToSet === 'MICROFINANCE' ? (settings.language === 'sw' ? 'Mikopo / Microfinance' : 'Microfinance') :
        (settings.language === 'sw' ? 'Rejareja (Retail)' : 'Retail');

      showConfirm(
          settings.language === 'sw' ? `Marekebisho ya Mfumo (${bTypeName})` : `System Factory Reset (${bTypeName})`,
          settings.language === 'sw' 
              ? `Je, una uhakika unataka kufuta data ZOTE na kuanzisha mfumo upya kwa aina ya biashara ya ${bTypeName}? Biashara nyingine zote zitabaki salama na hazitaguswa.` 
              : `Are you sure you want to clear ALL data and factory reset the system for ${bTypeName}? All other business types will remain completely safe and untouched.`,
          performReset,
          settings.language === 'sw' ? 'Ndio, Futa Hii Tu' : 'Yes, Delete This Only',
          settings.language === 'sw' ? 'Ghairi' : 'Cancel'
      );
  };

  const toggleDemoMode = (type: BusinessType) => {
      const currentActiveMap = settings.demoActive || {
          RETAIL: false,
          RESTAURANT: false,
          PHARMACY: false,
          STATIONERY: false,
          MICROFINANCE: false,
          CAR_WASH: false
      };
      
      const isCurrentlyActive = (currentActiveMap as Record<BusinessType, boolean>)[type] || false;
      const nextActiveState = !isCurrentlyActive;

      const newActiveMap = {
          ...currentActiveMap,
          [type]: nextActiveState
      };

      const newSettings = {
          ...settings,
          demoActive: newActiveMap
      };

      if (nextActiveState) {
          const demoProducts = (BUSINESS_TYPE_DEMO_PRODUCTS as Record<BusinessType, Product[]>)[type] || [];
          const demoCategories = (BUSINESS_TYPE_DEMO_CATEGORIES as Record<BusinessType, Category[]>)[type] || [];

          const demoProductIds = new Set(demoProducts.map((p: Product) => p.id));
          const filteredCurrentProducts = products.filter(p => !demoProductIds.has(p.id));
          const updatedProducts = [...filteredCurrentProducts, ...demoProducts];

          const demoCategoryIds = new Set(demoCategories.map((c: Category) => c.id));
          const filteredCurrentCategories = categories.filter(c => !demoCategoryIds.has(c.id));
          const updatedCategories = [...filteredCurrentCategories, ...demoCategories];

          setProducts(updatedProducts);
          setCategories(updatedCategories);
          setSales([]);
          setReturns([]);
          setPurchaseOrders([]);
          setReturnPurchaseOrders([]);
          setExpenses([]);

          logAction('SYSTEM', `Demo Mode turned ON for ${type}. Transaction data reset.`);
          showAlert(
              settings.language === 'sw' ? 'Hali ya Demo' : 'Demo Mode',
              settings.language === 'sw' 
                  ? `Bidhaa 20 za demo za ${type === 'RETAIL' ? 'Rejareja' : type === 'RESTAURANT' ? 'Mgahawa' : type === 'PHARMACY' ? 'Duka la Dawa' : 'Stationery'} zimepakiwa kwa ufanisi.`
                  : `20 demo products for ${type} have been loaded successfully.`
          );
      } else {
          const demoProducts = (BUSINESS_TYPE_DEMO_PRODUCTS as Record<BusinessType, Product[]>)[type] || [];
          const demoCategories = (BUSINESS_TYPE_DEMO_CATEGORIES as Record<BusinessType, Category[]>)[type] || [];
          
          const demoProductIds = new Set(demoProducts.map((p: Product) => p.id));
          const demoCategoryIds = new Set(demoCategories.map((c: Category) => c.id));

          const updatedProducts = products.filter(p => !demoProductIds.has(p.id));
          const updatedCategories = categories.filter(c => !demoCategoryIds.has(c.id));

          setProducts(updatedProducts);
          setCategories(updatedCategories);
          setSales([]);
          setReturns([]);
          setPurchaseOrders([]);
          setReturnPurchaseOrders([]);
          setExpenses([]);

          logAction('SYSTEM', `Demo Mode turned OFF for ${type}. Transaction data reset.`);
          showAlert(
              settings.language === 'sw' ? 'Hali ya Demo' : 'Demo Mode',
              settings.language === 'sw'
                  ? `Bidhaa za demo za ${type === 'RETAIL' ? 'Rejareja' : type === 'RESTAURANT' ? 'Mgahawa' : type === 'PHARMACY' ? 'Duka la Dawa' : 'Stationery'} zimeondolewa.`
                  : `Demo products for ${type} have been removed.`
          );
      }

      setSettings(newSettings);
  };

  // AUTOMATED REPORTS & BACKUPS LOGIC
  useEffect(() => {
    const checkAutomations = async () => {
        const nowMs = new Date().getTime();
        const getIntervalMs = (interval: ReportInterval) => {
            switch(interval) {
                case '6h': return 6 * 60 * 60 * 1000;
                case '12h': return 12 * 60 * 60 * 1000;
                case '24h': return 24 * 60 * 60 * 1000;
                case '7d': return 7 * 24 * 60 * 60 * 1000;
                case '30d': return 30 * 24 * 60 * 60 * 1000;
                case '6m': return 182 * 24 * 60 * 60 * 1000;
                case '1y': return 365 * 24 * 60 * 60 * 1000;
                default: return 24 * 60 * 60 * 1000;
            }
        };

        // 1. Check Reports
        if (settings.automatedReport?.enabled && settings.emailConfig?.enabled) {
            const lastSent = new Date(settings.automatedReport.lastSent || 0).getTime();
            const intervalMs = getIntervalMs(settings.automatedReport.interval);
            
            if (nowMs - lastSent >= intervalMs) {
                console.log("Triggering automated report...");
                const sDate = getLocalDate(new Date(nowMs - intervalMs));
                const eDate = getLocalDate(new Date(nowMs));
                const success = await sendEmailReport(settings.automatedReport.reportType, settings.automatedReport.recipient, { start: sDate, end: eDate });
                if (success) {
                    updateSettings({
                        ...settings,
                        automatedReport: { ...settings.automatedReport, lastSent: new Date().toISOString() }
                    });
                }
            }
        }

        // 2. Check Backups
        if (settings.automatedBackup?.enabled && settings.emailConfig?.enabled) {
            const lastSent = new Date(settings.automatedBackup.lastSent || 0).getTime();
            const intervalMs = getIntervalMs(settings.automatedBackup.interval);
            
            if (nowMs - lastSent >= intervalMs) {
                console.log("Triggering automated email backup...");
                const success = await sendEmailReport('BACKUP', settings.automatedBackup.recipient);
                if (success) {
                    updateSettings({
                        ...settings,
                        automatedBackup: { ...settings.automatedBackup, lastSent: new Date().toISOString() }
                    });
                }
            }
        }

        // 3. Local Auto Backup (Download)
        if (settings.autoBackupInterval && settings.autoBackupInterval > 0) {
            const lastAutoBackup = settings.lastAutoBackup ? new Date(settings.lastAutoBackup).getTime() : 0;
            const intervalMs = settings.autoBackupInterval * 60 * 1000;
            
            if (!settings.lastAutoBackup) {
                updateSettings({
                    ...settings,
                    lastAutoBackup: new Date().toISOString()
                });
            } else if (nowMs - lastAutoBackup >= intervalMs) {
                console.log("Triggering automatic local download backup...");
                exportSystemData(true);
                updateSettings({
                    ...settings,
                    lastAutoBackup: new Date().toISOString()
                });
            }
        }
    };

    // Run check once on mount and then every minute for accurate scheduling
    checkAutomations();
    const timer = setInterval(checkAutomations, 60 * 1000); 
    return () => clearInterval(timer);
  }, [settings.automatedReport, settings.automatedBackup, settings.emailConfig, settings.autoBackupInterval, settings.lastAutoBackup]);

  // Memoize provider value so unrelated ticks (clock/modals) do not force full-tree re-renders
  const value = useMemo(() => ({
      user,
      users,
      products: branchProducts,
      categories: branchCategories,
      units,
      sales: branchSales,
      customers: branchCustomers,
      customerComplaints: branchCustomerComplaints,
      expenses: branchExpenses,
      expenseCategories,
      logs: branchLogs,
      returns: branchReturns,
      suppliers: branchSuppliers,
      purchaseOrders: branchPurchaseOrders,
      returnPurchaseOrders: branchReturnPurchaseOrders,
      settings,
      daysRemaining,
      isLicenseExpired,
      isLoading,
      isOnline, pendingSyncCount, isSyncingOffline, lastSyncedAt, syncError, needsReauthToSync, syncOfflineChangesNow,
      employees: branchEmployees,
      payrollRecords: branchPayrollRecords,
      attendanceRecords: branchAttendanceRecords,
      stockAdjustments: branchStockAdjustments,
      login, loginAcrossPartitions, loginWithGoogleIdToken, logout, changeInitialPassword,
      addUser, updateUser, deleteUser, resetPassword,
      addProduct, addProductsBulk, updateProduct, deleteProduct, addStockAdjustment,
      addCategory, addUnit,
      addSale, updateSale, deleteSale,
      addCustomer, updateCustomer, deleteCustomer,
      addCustomerComplaint, updateCustomerComplaint, deleteCustomerComplaint,
      addExpense, updateExpense, deleteExpense,
      addExpenseCategory, updateExpenseCategory, deleteExpenseCategory,
      processReturn, updateReturn, deleteReturn,
      addSupplier, updateSupplier, deleteSupplier,
      addPurchaseOrder, updatePurchaseOrder, deletePurchaseOrder, receivePurchaseOrder, addPOItemToInventory,
      addReturnPurchaseOrder, confirmReturnPurchaseOrder, deleteReturnPurchaseOrder,
      updateSettings, activatePro,
      sendBulkSMS, sendEmailReport,
      formatPrice, getLocalDate, t,
      exportSystemData, importSystemData, clearSystemData, toggleDemoMode,
      exchangeCredit, clearExchangeCredit,
      addEmployee, updateEmployee, deleteEmployee, addPayrollRecord, updatePayrollRecord, addAttendanceRecord, updateAttendanceRecord,
      showConfirm, showAlert,
      isSubscriptionModalOpen, openSubscriptionModal, closeSubscriptionModal,
      isRegisterModalOpen, openRegisterModal, closeRegisterModal,
      registerBusiness, renewSubscriptionWithDaliPay,

      // Multi-branch properties and actions
      branches, accessibleBranches, isBranchRestricted, activeBranch, activeBranchId,
      setActiveBranch, addBranch, updateBranch, deleteBranch, setMainBranch,
      isBranchModalOpen, openBranchModal, closeBranchModal,
      // Cross-branch overview & transfers
      allProducts: products,
      allSales: sales,
      allCategories: categories,
      branchTransfers,
      transferItemsBetweenBranches
  }), [
      user, users, products, categories, units, sales, customers, customerComplaints,
      branchProducts, branchCategories, branchSales, branchCustomers, branchCustomerComplaints,
      branchExpenses, branchLogs, branchReturns, branchSuppliers, branchPurchaseOrders,
      branchReturnPurchaseOrders, branchEmployees, branchPayrollRecords, branchAttendanceRecords, branchStockAdjustments,
      expenses, expenseCategories, logs, returns, suppliers, purchaseOrders, returnPurchaseOrders,
      settings, daysRemaining, isLicenseExpired, isLoading,
      isOnline, pendingSyncCount, isSyncingOffline, lastSyncedAt, syncError, needsReauthToSync,
      employees, payrollRecords, attendanceRecords, stockAdjustments, branchTransfers, exchangeCredit, isSubscriptionModalOpen,
      isRegisterModalOpen, isBranchModalOpen, branches, accessibleBranches, isBranchRestricted, activeBranch, activeBranchId
  ]);

    // AUTO SMS ENGINE (Optimized from O(C*S) nested loops to single-pass O(S+C) Map lookup)
    useEffect(() => {
        const checkAutoSMS = () => {
            if (!settings || settings.businessType !== 'CAR_WASH' || !settings.smsConfig?.enabled) return;
            
            const nowDate = new Date();
            const sw = settings.language === 'sw';
            const storeName = settings.storeName || 'Car Wash';
            
            // Check once per day before building any aggregates
            const lastCheckStr = safeLocalGet('lastAutoSmsCheck');
            const lastCheckDate = lastCheckStr ? new Date(lastCheckStr).toDateString() : '';
            if (lastCheckDate === nowDate.toDateString()) return;

            const reminderDays = settings.smsConfig.autoReminderDays || 0;
            const offerTopCount = settings.smsConfig.autoOfferTopCount || 0;
            if (reminderDays <= 0 && offerTopCount <= 0) {
                safeLocalSet('lastAutoSmsCheck', nowDate.toISOString());
                return;
            }

            // Single-pass O(S) grouping of completed sales by customerId
            const salesStatsByCustomer = new Map<string, { lastSale: Sale; lastSaleMs: number; count: number; totalSpent: number }>();
            for (const s of sales) {
                if (s.status !== 'COMPLETED' || !s.customerId) continue;
                const saleMs = new Date(s.date).getTime();
                const existing = salesStatsByCustomer.get(s.customerId);
                if (!existing) {
                    salesStatsByCustomer.set(s.customerId, {
                        lastSale: s,
                        lastSaleMs: saleMs,
                        count: 1,
                        totalSpent: s.totalAmount || 0
                    });
                } else {
                    existing.count += 1;
                    existing.totalSpent += s.totalAmount || 0;
                    if (saleMs > existing.lastSaleMs) {
                        existing.lastSale = s;
                        existing.lastSaleMs = saleMs;
                    }
                }
            }

            // 1. Auto Reminders
            if (reminderDays > 0) {
                customers.forEach(customer => {
                    const stats = salesStatsByCustomer.get(customer.id);
                    if (stats) {
                        const daysSinceLastSale = Math.floor((nowDate.getTime() - stats.lastSaleMs) / (1000 * 3600 * 24));
                        if (daysSinceLastSale >= reminderDays && customer.autoSmsTracking?.lastReminderSaleId !== stats.lastSale.id && customer.phone) {
                            const msg = sw 
                                ? `Habari ${customer.name}, gari yako inakukumbuka! Umepita muda tangu ulipotembelea ${storeName}. Karibu tena kwa huduma safi na ya uhakika.`
                                : `Hello ${customer.name}, it's been a while since your last visit to ${storeName}. Drop by anytime for a sparkling clean service!`;
                            
                            setTimeout(() => sendBulkSMS(msg, [customer]), 2000);
                            updateCustomer({
                                ...customer,
                                autoSmsTracking: {
                                    ...(customer.autoSmsTracking || {}),
                                    lastReminderSaleId: stats.lastSale.id
                                }
                            });
                        }
                    }
                });
            }
            
            // 2. Auto Offers (Top N)
            if (offerTopCount > 0) {
                const customerStats = customers
                    .map(c => {
                        const st = salesStatsByCustomer.get(c.id);
                        return { ...c, washes: st?.count || 0, totalSpent: st?.totalSpent || 0 };
                    })
                    .filter(c => c.washes > 0)
                    .sort((a, b) => b.totalSpent - a.totalSpent);
                
                const topCustomers = customerStats.slice(0, offerTopCount);
                
                topCustomers.forEach(customer => {
                    const lastOffer = customer.autoSmsTracking?.lastOfferDate;
                    const isOfferDue = !lastOffer || (nowDate.getTime() - new Date(lastOffer).getTime() > 1000 * 3600 * 24 * 30);
                    
                    if (isOfferDue && customer.phone) {
                        const msg = sw
                            ? `Habari ${customer.name}, hongera! Wewe ni mmoja wa wateja wetu bora ${storeName}. Furahia punguzo la 10% kwa uoshaji wako ujao. Karibu sana!`
                            : `Hello ${customer.name}, congratulations! You are a top customer at ${storeName}. Enjoy a 10% discount on your next wash!`;
                            
                        setTimeout(() => sendBulkSMS(msg, [customer]), 3000);
                        updateCustomer({
                            ...customer,
                            autoSmsTracking: {
                                ...(customer.autoSmsTracking || {}),
                                lastOfferDate: nowDate.toISOString()
                            }
                        });
                    }
                });
            }
            
            safeLocalSet('lastAutoSmsCheck', nowDate.toISOString());
        };
        
        checkAutoSMS();
    }, [settings.smsConfig, customers, sales]);

    return (
    <StoreContext.Provider value={value}>
      {children}
      
      {signOutModalOpened && (() => {
        const todayStr = new Date().toISOString().split('T')[0];
        const todayRecord = user ? attendanceRecords.find(r => r.userId === user.id && r.date === todayStr) : null;
        const wantsSignOut = todayRecord && !todayRecord.signOutTime;
        
        return (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[9999] p-4 font-sans">
            <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl max-w-md w-full overflow-hidden border border-gray-100 dark:border-slate-800 p-6 text-center transform scale-100 transition-all">
              <div className="w-16 h-16 bg-red-50 dark:bg-red-950/30 rounded-full flex items-center justify-center mx-auto mb-4 text-red-500">
                <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                </svg>
              </div>
              
              <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
                {settings.language === 'sw' ? 'Ondoka kwenye Mfumo' : 'Logout Confirmation'}
              </h3>
              
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-6 px-4 leading-relaxed">
                {wantsSignOut ? (
                  settings.language === 'sw' 
                    ? `Habari ${user?.name}, Je unaondoka kazini sasa hivi? Unataka kusaini kutoka kazini (Sign Out) kabla ya kuondoka kwenye mfumo (Logout)?`
                    : `Hello ${user?.name}, Are you leaving work now? Would you like to Sign Out from work before logging out of the system?`
                ) : (
                  settings.language === 'sw'
                    ? 'Je uko tayari kuondoka kwenye mfumo sasa hivi?'
                    : 'Are you ready to log out of the system now?'
                )}
              </p>
              
              <div className="flex flex-col space-y-2">
                {wantsSignOut ? (
                  <>
                    <button
                      onClick={() => {
                        const updated = { ...todayRecord, signOutTime: new Date().toISOString() };
                        updateAttendanceRecord(updated);
                        logout(true);
                      }}
                      className="w-full bg-red-600 hover:bg-red-700 text-white font-semibold py-3 px-4 rounded-xl transition active:scale-98 shadow-sm flex items-center justify-center space-x-2"
                    >
                      <span>{settings.language === 'sw' ? 'Saini Toka & Toka Mfumo' : 'Sign Out & Logout'}</span>
                    </button>
                    
                    <button
                      onClick={() => logout(true)}
                      className="w-full bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-300 font-semibold py-3 px-4 rounded-xl transition active:scale-98"
                    >
                      {settings.language === 'sw' ? 'Toka Tu Mfumo (Baki Kazini)' : 'Logout Only (Stay Clocked In)'}
                    </button>
                  </>
                ) : (
                  <button
                    onClick={() => logout(true)}
                    className="w-full bg-red-600 hover:bg-red-700 text-white font-semibold py-3 px-4 rounded-xl transition active:scale-98"
                  >
                    {settings.language === 'sw' ? 'Ndiyo, Ondoka' : 'Yes, Logout'}
                  </button>
                )}
                
                <button
                  onClick={() => setSignOutModalOpened(false)}
                  className="w-full border border-gray-200 dark:border-slate-700 text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-slate-800/80 font-medium py-3 px-4 rounded-xl transition active:scale-98"
                >
                  {settings.language === 'sw' ? 'Ghairi' : 'Cancel'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {confirmDialog.isOpen && (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-[9999] p-4 transition-opacity duration-300 pointer-events-auto">
              <div className="bg-white dark:bg-slate-900 rounded-[2rem] shadow-2xl max-w-md w-full overflow-hidden border border-gray-100 dark:border-slate-800 transform scale-100 transition-all duration-300">
                  <div className="p-6 pt-8 pb-4 text-center">
                      <div className="w-16 h-16 bg-blue-50 dark:bg-blue-900/30 rounded-full flex items-center justify-center mx-auto mb-4 text-[#007AFF]">
                          <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                          </svg>
                      </div>
                      <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">{confirmDialog.title}</h3>
                      <p className="text-sm text-gray-500 dark:text-gray-400 font-medium leading-relaxed px-4 whitespace-pre-line leading-relaxed">
                          {confirmDialog.message}
                      </p>
                  </div>
                  <div className="p-4 bg-gray-50 dark:bg-slate-800/50 flex space-x-3 border-t border-gray-100 dark:border-slate-800">
                      {confirmDialog.cancelText && (
                          <button 
                              onClick={() => {
                                  setConfirmDialog(p => ({ ...p, isOpen: false }));
                                  if (confirmDialog.onCancel) confirmDialog.onCancel();
                              }} 
                              className="flex-1 py-3 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-slate-800 font-bold rounded-xl transition-colors text-sm"
                          >
                              {confirmDialog.cancelText}
                          </button>
                      )}
                      <button 
                          onClick={confirmDialog.onConfirm} 
                          className="flex-1 py-3 bg-[#007AFF] hover:bg-blue-600 text-white font-bold rounded-xl shadow-md transition-colors text-sm"
                      >
                          {confirmDialog.confirmText || 'Okey'}
                      </button>
                  </div>
              </div>
          </div>
      )}
    </StoreContext.Provider>
  );
};

export const useStore = () => {
  const context = useContext(StoreContext);
  if (context === undefined) {
    console.warn('useStore called outside StoreProvider or during early bootstrap. Providing safe fallback defaults.');
    const fallbackBranch: Branch = (DEFAULT_SETTINGS.branches && DEFAULT_SETTINGS.branches[0]) || {
      id: 'branch_main',
      tenantId: 'default',
      name: 'Tawi Kuu (Headquarters)',
      code: 'BR-01',
      phone: '+255 754 000 000',
      address: 'Kariakoo, Dar es Salaam',
      isMain: true,
      status: 'ACTIVE',
      createdAt: '2026-01-01T00:00:00.000Z'
    };

    return {
      user: null,
      users: MOCK_USERS,
      login: () => ({ success: false }),
      loginAcrossPartitions: async () => ({ success: false }),
      loginWithGoogleIdToken: async () => ({ success: false }),
      logout: () => {},
      updateUser: () => {},
      deleteUser: () => {},
      addUser: () => {},
      changeUserRole: () => {},
      toggleUserStatus: () => {},
      changePassword: () => false,
      products: INITIAL_PRODUCTS,
      addProduct: () => {},
      addProductsBulk: () => {},
      updateProduct: () => {},
      deleteProduct: () => {},
      categories: INITIAL_CATEGORIES,
      addCategory: () => {},
      updateCategory: () => {},
      deleteCategory: () => {},
      units: INITIAL_UNITS,
      addUnit: () => {},
      deleteUnit: () => {},
      sales: INITIAL_SALES,
      addSale: () => {},
      deleteSale: () => {},
      customers: INITIAL_CUSTOMERS,
      addCustomer: () => {},
      updateCustomer: () => {},
      deleteCustomer: () => {},
      expenses: INITIAL_EXPENSES,
      addExpense: () => {},
      deleteExpense: () => {},
      expenseCategories: INITIAL_EXPENSE_CATEGORIES,
      addExpenseCategory: () => {},
      deleteExpenseCategory: () => {},
      logs: INITIAL_LOGS,
      logAction: () => {},
      returns: INITIAL_RETURNS,
      addReturn: () => {},
      suppliers: INITIAL_SUPPLIERS,
      addSupplier: () => {},
      updateSupplier: () => {},
      deleteSupplier: () => {},
      purchaseOrders: INITIAL_PURCHASE_ORDERS,
      addPurchaseOrder: () => {},
      updatePurchaseOrder: () => {},
      deletePurchaseOrder: () => {},
      updatePOStatus: () => {},
      returnPurchaseOrders: INITIAL_RETURN_PURCHASE_ORDERS,
      addReturnPurchaseOrder: () => {},
      stockAdjustments: [],
      addStockAdjustment: () => {},
      employees: [],
      payrollRecords: [],
      attendanceRecords: [],
      customerComplaints: [],
      settings: DEFAULT_SETTINGS,
      updateSettings: () => {},
      activatePro: () => {},
      daysRemaining: 30,
      isLoading: false,
      isOnline: true,
      pendingSyncCount: 0,
      isSyncingOffline: false,
      lastSyncedAt: null,
      syncError: null,
      needsReauthToSync: false,
      syncOfflineChangesNow: async () => ({ success: false }),
      sendBulkSMS: () => {},
      sendEmailReport: async () => false,
      formatPrice: (amount: number) => `TZS ${Number(amount || 0).toLocaleString()}`,
      getLocalDate: (date: Date) => date.toLocaleDateString(),
      t: (key: string) => (TRANSLATIONS as any)[DEFAULT_SETTINGS.language || 'en']?.[key] || key,
      exportSystemData: () => {},
      importSystemData: () => {},
      clearSystemData: () => {},
      toggleDemoMode: () => {},
      exchangeCredit: 0,
      clearExchangeCredit: () => {},
      addEmployee: () => {},
      updateEmployee: () => {},
      deleteEmployee: () => {},
      addPayrollRecord: () => {},
      updatePayrollRecord: () => {},
      addAttendanceRecord: () => {},
      updateAttendanceRecord: () => {},
      showConfirm: () => {},
      showAlert: () => {},
      isSubscriptionModalOpen: false,
      openSubscriptionModal: () => {},
      closeSubscriptionModal: () => {},
      isRegisterModalOpen: false,
      openRegisterModal: () => {},
      closeRegisterModal: () => {},
      registerBusiness: async () => ({ success: false, message: 'Context not ready' }),
      renewSubscriptionWithDaliPay: async () => false,

      // Multi-branch fallback values
      branches: DEFAULT_SETTINGS.branches || [fallbackBranch],
      accessibleBranches: DEFAULT_SETTINGS.branches || [fallbackBranch],
      isBranchRestricted: false,
      activeBranch: fallbackBranch,
      activeBranchId: DEFAULT_SETTINGS.activeBranchId || fallbackBranch.id,
      setActiveBranch: () => {},
      addBranch: (b: any) => ({ ...b, id: 'branch_' + Date.now(), createdAt: new Date().toISOString() }),
      updateBranch: () => {},
      deleteBranch: () => false,
      setMainBranch: () => {},
      isBranchModalOpen: false,
      openBranchModal: () => {},
      closeBranchModal: () => {},
      allProducts: INITIAL_PRODUCTS,
      allSales: INITIAL_SALES,
      allCategories: INITIAL_CATEGORIES,
      branchTransfers: [],
      transferItemsBetweenBranches: async () => ({ success: false, message: 'Context not ready' })
    } as unknown as StoreContextType;
  }
  return context;
};
