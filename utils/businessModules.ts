import { BusinessType, Permission, SystemSettings, User, UserRole, Product, Category, Sale, Customer, Expense, Return, PurchaseOrder, StockAdjustment } from '../types';

/**
 * Single Source of Truth for which modules and permissions belong to each BusinessType.
 * Guarantees that when a user registers or logs into a specific business type (e.g. CAR_WASH),
 * they ONLY see and access modules relevant to that business type across Sidebar, MainMenu,
 * App route guards, Header, UserManagement, and backend registration.
 */
export const BUSINESS_TYPE_MODULES: Record<BusinessType, string[]> = {
  CAR_WASH: [
    'home',
    'pos',
    'pending-bills',
    'dashboard',
    'performance',
    'profit',
    'inventory',
    'expenses',
    'customers',
    'sales',
    'email-reports',
    'logs',
    'users',
    'branches',
    'attendance',
    'settings',
  ],
  RESTAURANT: [
    'home',
    'pos',
    'kitchen',
    'pending-bills',
    'dashboard',
    'performance',
    'profit',
    'inventory',
    'stock-adjustment',
    'suppliers',
    'purchase-orders',
    'expenses',
    'customers',
    'sales',
    'email-reports',
    'logs',
    'users',
    'branches',
    'payroll',
    'attendance',
    'settings',
  ],
  PHARMACY: [
    'home',
    'pos',
    'pending-bills',
    'debts',
    'dashboard',
    'performance',
    'profit',
    'inventory',
    'batches',
    'stock-lifecycle',
    'suppliers',
    'purchase-orders',
    'returns',
    'stock-adjustment',
    'return-purchase-orders',
    'expenses',
    'customers',
    'sales',
    'email-reports',
    'logs',
    'users',
    'branches',
    'payroll',
    'attendance',
    'settings',
  ],
  RETAIL: [
    'home',
    'pos',
    'pending-bills',
    'debts',
    'dashboard',
    'performance',
    'profit',
    'inventory',
    'stock-lifecycle',
    'suppliers',
    'purchase-orders',
    'returns',
    'stock-adjustment',
    'return-purchase-orders',
    'expenses',
    'customers',
    'sales',
    'email-reports',
    'logs',
    'users',
    'branches',
    'payroll',
    'attendance',
    'settings',
  ],
  STATIONERY: [
    'home',
    'pos',
    'pending-bills',
    'debts',
    'dashboard',
    'performance',
    'profit',
    'inventory',
    'stock-lifecycle',
    'suppliers',
    'purchase-orders',
    'returns',
    'stock-adjustment',
    'return-purchase-orders',
    'expenses',
    'customers',
    'sales',
    'email-reports',
    'logs',
    'users',
    'branches',
    'payroll',
    'attendance',
    'settings',
  ],
  MICROFINANCE: [
    'home',
    'pos',
    'debts',
    'dashboard',
    'expenses',
    'customers',
    'logs',
    'users',
    'branches',
    'payroll',
    'attendance',
    'settings',
  ],
};

export const BUSINESS_TYPE_PERMISSIONS: Record<BusinessType, Permission[]> = {
  CAR_WASH: [
    'view_dashboard',
    'process_sale',
    'manage_inventory',
    'view_reports',
    'manage_customers',
    'manage_users',
    'view_performance',
    'manage_settings',
    'manage_expenses',
    'view_profit',
    'view_logs',
    'manage_carwash',
    'manage_attendance',
  ],
  RESTAURANT: [
    'view_dashboard',
    'process_sale',
    'manage_kitchen',
    'manage_inventory',
    'manage_stock_adjustment',
    'manage_suppliers',
    'manage_purchase_orders',
    'view_reports',
    'manage_customers',
    'manage_users',
    'view_performance',
    'manage_settings',
    'manage_expenses',
    'view_profit',
    'view_logs',
    'manage_payroll',
    'manage_attendance',
  ],
  PHARMACY: [
    'view_dashboard',
    'process_sale',
    'manage_inventory',
    'manage_batches',
    'view_stock_lifecycle',
    'manage_suppliers',
    'manage_purchase_orders',
    'manage_returns',
    'manage_stock_adjustment',
    'manage_return_purchase_orders',
    'view_reports',
    'manage_customers',
    'manage_users',
    'view_performance',
    'manage_settings',
    'manage_expenses',
    'view_profit',
    'view_logs',
    'manage_payroll',
    'manage_attendance',
  ],
  RETAIL: [
    'view_dashboard',
    'process_sale',
    'manage_inventory',
    'view_stock_lifecycle',
    'manage_suppliers',
    'manage_purchase_orders',
    'manage_returns',
    'manage_stock_adjustment',
    'manage_return_purchase_orders',
    'view_reports',
    'manage_customers',
    'manage_users',
    'view_performance',
    'manage_settings',
    'manage_expenses',
    'view_profit',
    'view_logs',
    'manage_payroll',
    'manage_attendance',
  ],
  STATIONERY: [
    'view_dashboard',
    'process_sale',
    'manage_inventory',
    'view_stock_lifecycle',
    'manage_suppliers',
    'manage_purchase_orders',
    'manage_returns',
    'manage_stock_adjustment',
    'manage_return_purchase_orders',
    'view_reports',
    'manage_customers',
    'manage_users',
    'view_performance',
    'manage_settings',
    'manage_expenses',
    'view_profit',
    'view_logs',
    'manage_payroll',
    'manage_attendance',
  ],
  MICROFINANCE: [
    'view_dashboard',
    'process_sale',
    'view_reports',
    'manage_customers',
    'manage_users',
    'manage_settings',
    'manage_expenses',
    'view_logs',
    'manage_payroll',
    'manage_attendance',
  ],
};

/**
 * Resolves the effective active BusinessType for the current user session.
 * If a non-vendor user is locked to a single business type (e.g. registered as CAR_WASH),
 * that business type always takes precedence so stale settings can never leak unrelated modules.
 */
export function getEffectiveBusinessType(
  user?: Pick<User, 'role' | 'username' | 'allowedBusinessTypes'> | null,
  settings?: Pick<SystemSettings, 'businessType'> | null
): BusinessType {
  const isVendor = user?.role === UserRole.VENDOR || user?.username === 'vendor';
  if (!isVendor && user?.allowedBusinessTypes && user.allowedBusinessTypes.length === 1) {
    const locked = user.allowedBusinessTypes[0];
    if (isValidBusinessType(locked)) {
      return locked;
    }
  }
  if (settings?.businessType && isValidBusinessType(settings.businessType)) {
    return settings.businessType;
  }
  return 'RETAIL';
}

export function getAllowedModulesForBusinessType(businessType: BusinessType): string[] {
  return BUSINESS_TYPE_MODULES[businessType] || BUSINESS_TYPE_MODULES.RETAIL;
}

export function isModuleAllowedForBusinessType(
  moduleId: string,
  businessType: BusinessType,
  isVendor: boolean = false
): boolean {
  if (moduleId === 'landing') return true;
  if (moduleId === 'vendor') return isVendor;
  if (isVendor) return false;
  const allowed = getAllowedModulesForBusinessType(businessType);
  return allowed.includes(moduleId);
}

export function getDefaultAdminPermissionsForBusinessType(businessType: BusinessType): Permission[] {
  const list = BUSINESS_TYPE_PERMISSIONS[businessType] || BUSINESS_TYPE_PERMISSIONS.RETAIL;
  return [...list];
}

export function isPermissionAllowedForBusinessType(
  permission: Permission,
  businessType: BusinessType,
  isVendor: boolean = false
): boolean {
  if (permission === 'manage_vendor') return isVendor;
  const allowed = BUSINESS_TYPE_PERMISSIONS[businessType] || BUSINESS_TYPE_PERMISSIONS.RETAIL;
  return allowed.includes(permission);
}

/**
 * Returns domain-appropriate module labels (Swahili / English) for Sidebar, MainMenu, and Header.
 */
export function getBusinessModuleLabel(
  moduleId: string,
  businessType: BusinessType,
  language: 'sw' | 'en' | string,
  fallbackLabel: string
): string {
  const isSw = language === 'sw';

  if (moduleId === 'batches') {
    return isSw ? 'Udhibiti wa Batch & Expiry' : 'Batch & Expiry Control';
  }

  if (businessType === 'CAR_WASH') {
    switch (moduleId) {
      case 'pos': return isSw ? 'Kaunta ya Kuosha (POS)' : 'Car Wash Counter (POS)';
      case 'pending-bills': return isSw ? 'Magari Yanayooshwa / Bili' : 'Active Washes & Bills';
      case 'inventory': return isSw ? 'Huduma & Vifaa vya Osha' : 'Wash Services & Supplies';
      case 'customers': return isSw ? 'Wateja & Magari' : 'Customers & Vehicles';
      case 'sales': return isSw ? 'Ripoti za Osha & Mauzo' : 'Wash & Service Reports';
      case 'performance': return isSw ? 'Utendaji wa Waoshaji' : 'Washer Performance';
      case 'users': return isSw ? 'Wafanyakazi & Waoshaji' : 'Staff & Washers';
      default: return fallbackLabel;
    }
  }

  if (businessType === 'MICROFINANCE') {
    switch (moduleId) {
      case 'pos': return isSw ? 'Kituo cha Mikopo' : 'Loan Terminal';
      case 'customers': return isSw ? 'Wakopaji' : 'Borrowers';
      case 'debts': return isSw ? 'Madaftari ya Mikopo' : 'Loan Ledger';
      default: return fallbackLabel;
    }
  }

  if (businessType === 'RESTAURANT') {
    switch (moduleId) {
      case 'kitchen': return isSw ? 'Usimamizi wa Jikoni (KDS)' : 'Kitchen Display (KDS)';
      case 'pending-bills': return isSw ? 'Oda za Mezani / Bili' : 'Table Orders & Bills';
      case 'inventory': return isSw ? 'Menu & Vyakula' : 'Menu & Ingredients';
      default: return fallbackLabel;
    }
  }

  if (businessType === 'PHARMACY') {
    switch (moduleId) {
      case 'inventory': return isSw ? 'Dawa & Stoo' : 'Medicines & Stock';
      default: return fallbackLabel;
    }
  }

  return fallbackLabel;
}

/**
 * Concise module preview chips shown during registration so users clearly see
 * the exact modules enabled for their chosen business type.
 */
export function getBusinessModulePreviewLabels(
  businessType: BusinessType,
  language: 'sw' | 'en' | string = 'sw'
): string[] {
  const isSw = language === 'sw';
  switch (businessType) {
    case 'CAR_WASH':
      return isSw
        ? ['Kaunta ya Kuosha (POS)', 'Magari Yanayooshwa', 'Huduma & Sabuni', 'Wateja & Magari', 'Utendaji wa Waoshaji', 'Ripoti & Faida', 'Matumizi', 'Wafanyakazi']
        : ['Car Wash Counter (POS)', 'Active Washes', 'Wash Services & Supplies', 'Customers & Vehicles', 'Washer Performance', 'Reports & Profit', 'Expenses', 'Staff & Washers'];
    case 'RESTAURANT':
      return isSw
        ? ['POS ya Oda', 'Jikoni (KDS)', 'Bili za Mezani', 'Menu & Vyakula', 'Wateja', 'Ripoti & Faida', 'Manunuzi (PO)', 'Mishahara']
        : ['Order POS', 'Kitchen Display (KDS)', 'Table Bills', 'Menu & Stock', 'Customers', 'Reports & Profit', 'Purchase Orders', 'Payroll'];
    case 'PHARMACY':
      return isSw
        ? ['POS & Prescription', 'Udhibiti wa Batch & Expiry', 'Dawa & Stoo', 'Mzunguko wa Stoo', 'Wauzaji & PO', 'Madeni', 'Ripoti & Faida']
        : ['POS & Prescription', 'Batch & Expiry Control', 'Medicines & Stock', 'Stock Lifecycle', 'Suppliers & PO', 'Debts', 'Reports & Profit'];
    case 'MICROFINANCE':
      return isSw
        ? ['Kituo cha Mikopo', 'Madaftari ya Mikopo', 'Wakopaji', 'Dashibodi ya Mikopo', 'Matumizi', 'Wafanyakazi & Mishahara', 'Matawi']
        : ['Loan Terminal', 'Loan Ledger', 'Borrowers', 'Loan Dashboard', 'Expenses', 'Staff & Payroll', 'Branches'];
    case 'STATIONERY':
      return isSw
        ? ['POS & Barcode', 'Stoo & Huduma', 'Madeni', 'Wauzaji & PO', 'Marejesho', 'Wateja', 'Ripoti & Faida']
        : ['POS & Barcode', 'Inventory & Services', 'Debts', 'Suppliers & PO', 'Returns', 'Customers', 'Reports & Profit'];
    case 'RETAIL':
    default:
      return isSw
        ? ['POS & Barcode', 'Stoo & Bidhaa', 'Mzunguko wa Stoo', 'Wauzaji & PO', 'Madeni & Marejesho', 'Wateja', 'Ripoti & Faida']
        : ['POS & Barcode', 'Inventory', 'Stock Lifecycle', 'Suppliers & PO', 'Debts & Returns', 'Customers', 'Reports & Profit'];
  }
}

export function isValidBusinessType(type: any): boolean {
  return ['RETAIL', 'RESTAURANT', 'PHARMACY', 'STATIONERY', 'MICROFINANCE', 'CAR_WASH'].includes(type);
}

export function inferItemBusinessType(item: any, fallbackType: BusinessType = 'RETAIL'): BusinessType {
  if (!item || typeof item !== 'object') return fallbackType;
  if (item.businessType && isValidBusinessType(item.businessType)) return item.businessType as BusinessType;

  const id = String(item.id || '');
  const catId = String(item.categoryId || '');
  const sku = String(item.sku || '').toUpperCase();

  if (
    id.startsWith('demo-cw-') ||
    catId.startsWith('cat-cw-') ||
    sku.startsWith('WASH-') ||
    item.isService === true ||
    (item.washerCommission !== undefined && item.washerCommission > 0) ||
    item.vehiclePlateNumber ||
    item.vehicleType
  ) {
    return 'CAR_WASH';
  }
  if (
    id.startsWith('demo-phar-') ||
    catId.startsWith('cat-phar-') ||
    item.requiresPrescription === true ||
    item.prescriptionChecked === true ||
    item.dosageInstructions
  ) {
    return 'PHARMACY';
  }
  if (id.startsWith('demo-rest-') || catId.startsWith('cat-rest-') || item.diningOption || item.tableNumber) {
    return 'RESTAURANT';
  }
  if (
    id.startsWith('demo-micro-') ||
    catId.startsWith('cat-micro-') ||
    sku.startsWith('MKOPO-') ||
    item.isLoan === true ||
    item.loanPrincipal !== undefined
  ) {
    return 'MICROFINANCE';
  }
  if (id.startsWith('demo-stat-') || catId.startsWith('cat-stat-')) return 'STATIONERY';
  if (id.startsWith('demo-ret-') || catId.startsWith('cat-ret-')) return 'RETAIL';

  return fallbackType;
}

export function inferSaleBusinessType(sale: any, fallbackType: BusinessType = 'RETAIL'): BusinessType {
  if (!sale || typeof sale !== 'object') return fallbackType;
  if (sale.businessType && isValidBusinessType(sale.businessType)) return sale.businessType as BusinessType;

  if (
    sale.vehiclePlateNumber ||
    sale.washerStaffName ||
    sale.washerStaffId ||
    sale.bayNumber ||
    sale.carWashStatus ||
    sale.washStatus ||
    sale.washerCommission !== undefined
  ) {
    return 'CAR_WASH';
  }
  if (
    sale.isLoan === true ||
    sale.loanPrincipal !== undefined ||
    sale.loanInterestRate !== undefined ||
    sale.loanGuarantor ||
    sale.loanCollateral ||
    sale.loanDurationMonths !== undefined
  ) {
    return 'MICROFINANCE';
  }
  if (sale.diningOption || sale.tableNumber) return 'RESTAURANT';
  if (
    sale.prescriptionChecked === true ||
    sale.prescriptionDoctor ||
    sale.dosageInstructions ||
    sale.prescriptionNumber ||
    sale.prescriptionHospital
  ) {
    return 'PHARMACY';
  }

  if (Array.isArray(sale.items) && sale.items.length > 0) {
    for (const item of sale.items) {
      const pid = String(item.productId || '');
      if (pid.startsWith('demo-cw-') || (item as any).washerStaffId) return 'CAR_WASH';
      if (pid.startsWith('demo-phar-')) return 'PHARMACY';
      if (pid.startsWith('demo-rest-')) return 'RESTAURANT';
      if (pid.startsWith('demo-micro-')) return 'MICROFINANCE';
      if (pid.startsWith('demo-stat-')) return 'STATIONERY';
    }
  }

  return fallbackType;
}

export function inferCategoryBusinessType(cat: any, fallbackType: BusinessType = 'RETAIL'): BusinessType {
  if (!cat || typeof cat !== 'object') return fallbackType;
  if (cat.businessType && isValidBusinessType(cat.businessType)) return cat.businessType as BusinessType;

  const id = String(cat.id || '');
  if (id.startsWith('cat-cw-')) return 'CAR_WASH';
  if (id.startsWith('cat-phar-')) return 'PHARMACY';
  if (id.startsWith('cat-rest-')) return 'RESTAURANT';
  if (id.startsWith('cat-micro-')) return 'MICROFINANCE';
  if (id.startsWith('cat-stat-')) return 'STATIONERY';
  if (id.startsWith('cat-ret-')) return 'RETAIL';

  return fallbackType;
}

export function inferCustomerBusinessType(customer: any, fallbackType: BusinessType = 'RETAIL'): BusinessType {
  if (!customer || typeof customer !== 'object') return fallbackType;
  if (customer.customerBusinessType && isValidBusinessType(customer.customerBusinessType)) {
    return customer.customerBusinessType as BusinessType;
  }
  if (customer.businessType && isValidBusinessType(customer.businessType)) {
    return customer.businessType as BusinessType;
  }
  if (customer.plateNumber || customer.vehiclePlateNumber || customer.vehicleModel || customer.vehicleType) {
    return 'CAR_WASH';
  }
  if (
    customer.borrowerStatus ||
    customer.monthlyIncome !== undefined ||
    customer.emergencyContactName ||
    customer.emergencyContactPhone
  ) {
    return 'MICROFINANCE';
  }
  return fallbackType;
}

export function sanitizeStoreForBusinessType(storeData: any, targetType: BusinessType): any {
  if (!storeData || typeof storeData !== 'object') {
    return {
      products: [],
      categories: [],
      units: [],
      sales: [],
      customers: [],
      expenses: [],
      settings: { businessType: targetType }
    };
  }

  const cleanProducts: Product[] = Array.isArray(storeData.products)
    ? storeData.products
        .filter((p: any) => inferItemBusinessType(p, targetType) === targetType)
        .map((p: any) => ({ ...p, businessType: targetType }))
    : [];

  const cleanCategories: Category[] = Array.isArray(storeData.categories)
    ? storeData.categories
        .filter((c: any) => inferCategoryBusinessType(c, targetType) === targetType)
        .map((c: any) => ({ ...c, businessType: targetType }))
    : [];

  const cleanSales: Sale[] = Array.isArray(storeData.sales)
    ? storeData.sales
        .filter((s: any) => inferSaleBusinessType(s, targetType) === targetType)
        .map((s: any) => ({ ...s, businessType: targetType }))
    : [];

  const cleanCustomers: Customer[] = Array.isArray(storeData.customers)
    ? storeData.customers
        .filter((c: any) => inferCustomerBusinessType(c, targetType) === targetType)
        .map((c: any) => ({ ...c, businessType: targetType }))
    : [];

  const cleanExpenses: Expense[] = Array.isArray(storeData.expenses)
    ? storeData.expenses
        .filter((e: any) => (!e.businessType || e.businessType === targetType))
        .map((e: any) => ({ ...e, businessType: targetType }))
    : [];

  const cleanReturns: Return[] = Array.isArray(storeData.returns)
    ? storeData.returns
        .filter((r: any) => (!r.businessType || r.businessType === targetType))
        .map((r: any) => ({ ...r, businessType: targetType }))
    : [];

  const cleanPurchaseOrders: PurchaseOrder[] = Array.isArray(storeData.purchaseOrders)
    ? storeData.purchaseOrders
        .filter((po: any) => (!po.businessType || po.businessType === targetType))
        .map((po: any) => ({ ...po, businessType: targetType }))
    : [];

  const cleanStockAdjustments: StockAdjustment[] = Array.isArray(storeData.stockAdjustments)
    ? storeData.stockAdjustments
        .filter((sa: any) => (!sa.businessType || sa.businessType === targetType))
        .map((sa: any) => ({ ...sa, businessType: targetType }))
    : [];

  const cleanBranchTransfers = Array.isArray(storeData.branchTransfers)
    ? storeData.branchTransfers
        .filter((bt: any) => bt && (!bt.businessType || bt.businessType === targetType))
        .map((bt: any) => ({ ...bt, businessType: targetType }))
    : [];

  return {
    ...storeData,
    products: cleanProducts,
    categories: cleanCategories,
    sales: cleanSales,
    customers: cleanCustomers,
    expenses: cleanExpenses,
    returns: cleanReturns,
    purchaseOrders: cleanPurchaseOrders,
    stockAdjustments: cleanStockAdjustments,
    branchTransfers: cleanBranchTransfers,
    settings: {
      ...(storeData.settings || {}),
      businessType: targetType
    }
  };
}

