
export enum UserRole {
  ADMIN = 'ADMIN',
  CASHIER = 'CASHIER',
  STAFF = 'STAFF',
  VENDOR = 'VENDOR',
  KITCHEN = 'KITCHEN',
  CAR_WASH_STAFF = 'CAR_WASH_STAFF',
}

export type Permission = 
  | 'view_dashboard' 
  | 'manage_inventory' 
  | 'process_sale' 
  | 'view_reports' 
  | 'manage_customers' 
  | 'manage_users'
  | 'view_performance'
  | 'manage_settings'
  | 'manage_expenses'
  | 'view_profit'
  | 'manage_returns'
  | 'view_logs'
  | 'manage_vendor'
  | 'manage_suppliers'
  | 'manage_purchase_orders'
  | 'manage_return_purchase_orders'
  | 'view_stock_lifecycle'
  | 'manage_kitchen'
  | 'manage_carwash'
  | 'manage_payroll'
  | 'manage_attendance'
  | 'manage_stock_adjustment'
  | 'manage_batches'; // New permissions

export enum PaymentMethod {
  CASH = 'CASH',
  CARD = 'CARD',
  MOBILE = 'MOBILE',
  CREDIT = 'CREDIT',
  DEBT = 'DEBT'
}

export type SaleStatus = 'COMPLETED' | 'PENDING' | 'DEBT';

export type LicenseType = 'TRIAL' | 'PRO';

export interface LicenseConfig {
  type: LicenseType;
  startDate: string; // ISO Date of first install
  trialDurationDays: number;
  licenseKey?: string;
}

export type SubscriptionPlan = 'TRIAL' | 'MONTHLY' | 'QUARTERLY' | 'SEMI_ANNUAL' | 'ANNUAL' | 'CUSTOM';
export type SubscriptionStatus = 'ACTIVE' | 'TRIAL' | 'EXPIRED' | 'GRACE_PERIOD' | 'PENDING_PAYMENT';

export interface SubscriptionConfig {
  plan: SubscriptionPlan;
  status: SubscriptionStatus;
  startDate: string; // ISO Date
  expiryDate: string; // ISO Date
  trialDurationDays: number;
  monthlyFeeTZS: number;
  annualFeeTZS: number;
  lastPaymentDate?: string;
  lastPaymentReference?: string;
  lastPaymentAmount?: number;
  lastPaymentProvider?: 'DALIPAY' | 'MANUAL' | 'OFFLINE';
  customerPhone?: string;
  customerEmail?: string;
  businessName?: string;
  licenseKey?: string;
  autoRenew?: boolean;
}

export type DaliPayProvider = 'Mpesa' | 'Tigo' | 'Airtel' | 'Halopesa' | 'Azampesa';

export interface DaliPayConfig {
  enabled: boolean;
  environment: 'sandbox' | 'live';
  publicKey?: string;
  secretKey?: string;
  apiKey?: string; // Legacy alias for secretKey
  keyId?: string; // Optional X-Key-Id header
  merchantId?: string;
  webhookSecret?: string;
  currency: 'TZS' | 'USD';
  callbackUrl?: string;
  apiUrl?: string; // Base URL: https://app.dalipay.co.tz
  vendorEmail?: string;
  // Safe server-computed status flags (returned to client instead of raw secrets)
  hasSecretKey?: boolean;
  hasWebhookSecret?: boolean;
  isConfigured?: boolean;
  configuredViaEnv?: boolean;
}

export interface PackageLimitsAndFeatures {
  maxUsers?: number | null; // null or <= 0 means Unlimited
  maxBranches?: number | null; // null or <= 0 means Unlimited
  maxItems?: number | null; // null or <= 0 means Unlimited
  tagline?: string;
  features?: string[];
  showOnLanding?: boolean;
}

export interface SubscriptionPricingConfig {
  monthlyFeeTZS: number;
  quarterlyFeeTZS: number;
  semiAnnualFeeTZS: number;
  annualFeeTZS: number;
  trialDurationDays: number;
  packages?: Partial<Record<SubscriptionPlan, PackageLimitsAndFeatures>>;
}

export interface PlatformSiteInfo {
  aboutBadge?: string;
  aboutTitle?: string;
  aboutDescription?: string;
  aboutMission?: string;
  aboutHighlights?: string[];
  contactPhone?: string;
  contactWhatsApp?: string;
  contactEmail?: string;
  workingHours?: string;
  weekendHours?: string;
  locationTitle?: string;
  locationAddress?: string;
  locationCity?: string;
  mapUrl?: string;
}

export interface DaliPayTransaction {
  id: string;
  reference: string; // Primary external_id reference (<=30 chars)
  externalId?: string;
  uuid?: string; // DaliPay collection UUID for status checks
  dalipayReference?: string; // DaliPay's own DALI-REF-... reference
  amount: number;
  currency: string;
  phone: string; // 10-digit Tanzania format 0XXXXXXXXX
  provider?: DaliPayProvider;
  channel?: 'MPESA' | 'TIGOPESA' | 'AIRTEL' | 'HALOPESA' | 'AZAMPESA' | 'CARD' | 'UNKNOWN';
  status: 'PENDING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  rawStatus?: string;
  failureReason?: string | null;
  plan: SubscriptionPlan;
  businessName: string;
  businessType?: BusinessType;
  tenantId?: string;
  userId?: string;
  username?: string;
  customerName?: string;
  customerEmail?: string;
  subscriptionApplied?: boolean;
  createdAt: string;
  completedAt?: string;
  externalTransactionId?: string;
  message?: string;
}

export interface BusinessRegistrationPayload {
  businessName: string;
  businessType: BusinessType;
  ownerName: string;
  phone: string;
  email: string;
  address?: string;
  username: string;
  password: string;
  plan: SubscriptionPlan;
  emailVerificationToken?: string;
}

export interface EmailConfig {
  enabled: boolean;
  provider: 'SMTP' | 'SendGrid' | 'Gmail' | 'EmailJS';
  // SMTP Fields
  host?: string;
  port?: string;
  user?: string;
  password?: string;
  // Common Fields
  fromEmail: string;
  fromName: string;
  // EmailJS Specific
  serviceId?: string;
  templateId?: string;
  publicKey?: string;
  privateKey?: string;
  hasPrivateKey?: boolean;
}

export type ReportInterval = '6h' | '12h' | '24h' | '7d' | '30d' | '6m' | '1y';

export interface AutomatedReportConfig {
  enabled: boolean;
  interval: ReportInterval;
  recipient: string;
  reportType: 'SALES' | 'STOCK' | 'EXPIRY' | 'LOW_STOCK' | 'PROFIT' | 'EXPENSES' | 'RETURNS' | 'PERFORMANCE' | 'PURCHASE_ORDER' | 'ALL';
  lastSent?: string; // ISO String
}

export interface AutomatedBackupConfig {
  enabled: boolean;
  interval: ReportInterval;
  recipient: string;
  lastSent?: string; // ISO String
}

export type AnnouncementTheme = 'INFO' | 'SUCCESS' | 'WARNING' | 'URGENT';
export type AnnouncementIntervalUnit = 'SECONDS' | 'MINUTES' | 'HOURS';
export type AnnouncementScrollSpeed = 'SLOW' | 'NORMAL' | 'FAST';

export interface PlatformAnnouncement {
  enabled: boolean;
  title?: string;
  message: string;
  theme: AnnouncementTheme;
  intervalValue: number; // 0 = continuous, >0 = repeat after this interval
  intervalUnit: AnnouncementIntervalUnit;
  displayDurationSeconds: number; // how long it scrolls during each cycle when intervalValue > 0
  scrollSpeed: AnnouncementScrollSpeed;
  updatedAt?: string;
}

export type BusinessType = 'RETAIL' | 'RESTAURANT' | 'PHARMACY' | 'STATIONERY' | 'MICROFINANCE' | 'CAR_WASH';

export interface Branch {
  id: string;
  tenantId?: string; // Multi-tenant owner isolation stamp
  name: string; // Jina la Tawi (e.g. "Kariakoo - Tawi Kuu", "Sinza Makaburini")
  code: string; // Code ya Tawi (e.g. "BR-01", "BR-02")
  phone: string; // Namba ya Simu ya Tawi
  email?: string; // Barua pepe
  address: string; // Eneo / Mtaa / Wilaya
  managerName?: string; // Msimamizi wa Tawi
  isMain?: boolean; // Kama ni Tawi Kuu
  status: 'ACTIVE' | 'INACTIVE';
  businessType?: BusinessType;
  notes?: string;
  createdAt: string;
}

export interface SystemSettings {
  storeName: string;
  storeEmail: string;
  storePhone: string;
  storeAddress: string;
  tinNumber?: string; // Tax Identification Number
  logoUrl?: string;
  accentColor: string;
  language: 'en' | 'sw';
  darkMode: boolean; // New Field
  useUtc?: boolean;
  holidayTheme?: boolean;
  gridMenuMode?: boolean; // For Sidebar Grid Mode
  enableMainMenu?: boolean; // New Field: Enable Main Menu Dashboard Grid
  autoBackupInterval: number; // Minutes, 0 = disabled
  lastAutoBackup?: string; // ISO timestamp
  businessType?: BusinessType; // NEW: adaptable business mode
  tenantId?: string; // Multi-tenant isolation identifier ('default' for legacy/demo)
  prescriptionMode?: 'DISABLED' | 'WARNING' | 'BLOCKED'; // PHARMACY
  invoiceFormat?: 'THERMAL' | 'A4';
  smsConfig?: {
    provider: string;
    apiKey: string;
    senderId: string;
    enabled: boolean;
    method?: 'API' | 'LINK';
    autoCongrats?: boolean;
    autoReminderDays?: number; // 0 = disabled
    autoOfferTopCount?: number; // 0 = disabled
  };
  emailConfig?: EmailConfig;
  automatedReport?: AutomatedReportConfig; // New Field
  automatedBackup?: AutomatedBackupConfig; // NEW: Automated Email Backup
  license: LicenseConfig;
  defaultTrialDays?: number; // Global vendor-configured trial duration for newly registered users
  requireRegistrationOtp?: boolean; // Vendor toggle: true = require Email OTP during registration, false = allow registration without OTP
  subscription?: SubscriptionConfig;
  subscriptionPricing?: SubscriptionPricingConfig;
  platformSiteInfo?: PlatformSiteInfo;
  platformAnnouncement?: PlatformAnnouncement;
  daliPayConfig?: DaliPayConfig;
  branches?: Branch[]; // NEW: Multi-branch business locations
  activeBranchId?: string; // Currently active branch ID
  demoActive?: Record<BusinessType, boolean>;
  mobilePaymentChannels?: string[];
  cardPaymentProviders?: string[];
  enableLoanPenalty?: boolean; // MICROFINANCE
  loanPenaltyRate?: number; // MICROFINANCE - penalty percentage (e.g. 5%)
  loanReminderDaysThreshold?: number; // MICROFINANCE
  loanCapital?: number; // MICROFINANCE - total capital allocated for lending
  carWashDefaultCommissionRate?: number; // CAR_WASH - default washer commission percentage (e.g. 20%)
  carWashBaysCount?: number; // CAR_WASH - number of wash bays/stations
  carWashBays?: string[]; // CAR_WASH - customizable wash bays list (e.g. Bay 1, Bay 2, VIP Bay)
  carWashRequirePlateNumber?: boolean; // CAR_WASH - whether plate number is mandatory
  carWashVehicleTypes?: string[]; // CAR_WASH - customizable vehicle types (e.g. Saloon, SUV, Canter, etc.)
  screenPreset?: 'auto' | '12inch' | '14inch' | '15inch' | '22inch' | '25inch';
  screenScale?: string; // 'auto' | '80%' | '85%' | '90%' | '95%' | '100%' | '105%' | '110%' | '115%' | '120%'
  displayDensity?: 'compact' | 'standard' | 'spacious';
}

export interface User {
  id: string;
  username: string; // Can be empty/autogenerated for non-login staff
  name: string;
  role: UserRole;
  permissions: Permission[];
  password?: string;
  requiresPasswordChange?: boolean;
  profileImage?: string; // Base64 encoded profile image
  allowedBusinessTypes?: BusinessType[];
  branchId?: string; // Primary branch assignment
  branchName?: string;
  allowedBranchIds?: string[]; // Branches this user is allowed to access (empty/undefined = all branches)
  
  // Staff Profile Fields
  phone?: string;
  address?: string;
  nidaNumber?: string;
  guarantorName?: string;
  guarantorPhone?: string;

  // Per-registered-business profile & isolated trial/subscription state
  tenantId?: string;
  businessName?: string;
  userSubscription?: SubscriptionConfig;
  userLicense?: LicenseConfig;
}

export interface Category {
  id: string;
  name: string;
  businessType?: BusinessType;
  tenantId?: string;
  branchId?: string;
  branchName?: string;
}

export interface UnitOption {
  id: string;
  name: string;
  businessType?: BusinessType;
  tenantId?: string;
}

export interface ProductBatch {
  id: string;
  batchNumber: string;
  expiryDate: string; // ISO or YYYY-MM-DD
  manufacturingDate?: string;
  stock: number;
}

export type PharmacyPosNameDisplay = 'BOTH' | 'MEDICINE_ONLY' | 'GENERIC_ONLY';

export interface Product {
  id: string;
  name: string;
  genericName?: string; // PHARMACY: Generic / active ingredient name (e.g. Paracetamol)
  posNameDisplay?: PharmacyPosNameDisplay; // PHARMACY: Whether POS terminal displays both names or a single name
  categoryId: string;
  price: number;        // Selling Price
  buyingPrice: number;  // Buying Price
  stock: number;        // Running Balance
  openBalance: number;  // Initial Stock
  imageUrl?: string;
  description?: string;
  sku: string;
  supplier?: string;
  supplierContact?: string;
  supplierLocation?: string; 
  manufacturingDate?: string;
  expiryDate?: string;
  expiryAlertThreshold?: number; 
  lowStockThreshold?: number; 
  unit?: string; 
  trackStock?: boolean; // NEW: If false, stock tracking is bypassed (perfect for services & cooked food)
  isAvailable?: boolean; // NEW: Kitchen availability (true/false, default true)
  menuItemType?: 'FOOD' | 'DRINK'; // RESTAURANT: Distinguishes cooked food/dishes from drinks/beverages
  allowDecimal?: boolean; // NEW: Allow decimal/fractional/weighable quantities (e.g. bulk, loose, measured items)
  requiresPrescription?: boolean; // PHARMACY: Whether this medicine needs prescription to sell
  batches?: ProductBatch[]; // NEW: Multi-batch management (FIFO/FEFO support)
  businessType?: BusinessType; // Explicit partition anchor
  tenantId?: string;
  // Car Wash & Service fields
  isService?: boolean; // Whether this item is a Service (Osha / Huduma)
  washerCommission?: number; // Commission earned by the washer on this service (e.g. 2000 TSH or 20%)
  washerCommissionType?: 'FIXED' | 'PERCENT'; // Commission type (FIXED amount or PERCENTAGE)
  branchId?: string;
  branchName?: string;
}

export interface CartItem extends Product {
  quantity: number;
  discount?: number; // Discount Value
  discountType?: 'PERCENT' | 'AMOUNT'; 
}

export interface HeldCart {
  id: string;
  date: string;
  items: CartItem[];
  customerId?: string;
  note?: string;
  vehiclePlateNumber?: string;
  vehicleType?: string;
  vehicleModel?: string;
  vehicleColor?: string;
  washerStaffName?: string;
  washerStaffId?: string;
  bayNumber?: string;
}

export interface Customer {
  id: string;
  name: string;
  email: string;
  phone: string;
  totalSpent: number;
  reminderInterval?: '4h' | '1d' | '3d' | '1w' | '2w' | '1m' | 'none';
  reminderEnabled?: boolean;
  businessType?: string;
  customerBusinessType?: BusinessType;
  // Microfinance fields
  nidaNumber?: string;
  residentialAddress?: string;
  monthlyIncome?: number;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  borrowerStatus?: 'ACTIVE' | 'INACTIVE' | 'DEFAULT' | 'PENDING';
  gender?: 'MALE' | 'FEMALE' | 'OTHER';
  passportPhoto?: string;
  vehiclePlateNumber?: string;
  autoSmsTracking?: {
    lastReminderSaleId?: string;
    lastOfferDate?: string;
    lastCongratsSaleId?: string;
  };
  branchId?: string;
  branchName?: string;
}

export interface SaleItem {
  productId: string;
  productName: string;
  quantity: number;
  priceAtSale: number;
  discount?: number; // Discount Percentage
}

export interface Sale {
  id: string;
  date: string; // ISO String
  totalAmount: number;
  items: SaleItem[];
  cashierName: string;
  originalCashier?: string;
  customerId?: string;
  paymentMethod: PaymentMethod;
  amountTendered: number;
  change: number;
  businessType?: BusinessType;
  refundedAmount?: number; 
  creditApplied?: number; 
  status?: SaleStatus; 
  isDebt?: boolean;
  wasPendingBill?: boolean;
  paidDate?: string;
  amountPaidSoFar?: number;
  paymentChannel?: string;
  debtPayments?: { date: string; amount: number; paymentMethod: PaymentMethod; paymentChannel?: string; notes?: string; penaltyApplied?: number }[];
  diningOption?: 'DINE_IN' | 'TAKE_AWAY'; // RESTAURANT
  tableNumber?: string; // RESTAURANT
  prescriptionChecked?: boolean; // PHARMACY
  prescriptionDoctor?: string; // PHARMACY
  dosageInstructions?: string; // PHARMACY
  prescriptionNumber?: string; // PHARMACY
  prescriptionHospital?: string; // PHARMACY
  prescriptionDate?: string; // PHARMACY
  isLoan?: boolean; // MICROFINANCE
  loanPrincipal?: number; // MICROFINANCE
  loanInterestRate?: number; // MICROFINANCE
  loanDurationMonths?: number; // MICROFINANCE
  loanGuarantor?: string; // MICROFINANCE
  loanCollateral?: string; // MICROFINANCE
  loanRepaymentFrequency?: string; // MICROFINANCE - WEEKLY, MONTHLY, BIWEEKLY, CUSTOM, etc.
  loanInstallmentsCount?: number; // MICROFINANCE - Number of installments
  loanContractFile?: { name: string; content: string; uploadedAt: string }; // Uploaded template/original contract
  loanSignedContractFile?: { name: string; content: string; uploadedAt: string }; // Uploaded signed contract
  // CAR_WASH fields
  vehiclePlateNumber?: string; // e.g. T 123 ABC
  vehicleType?: string; // Bodaboda, Bajaj, Saloon, SUV, Minibus, Truck
  vehicleModel?: string; // e.g. Toyota Crown
  vehicleColor?: string; // e.g. Silver
  washerStaffName?: string; // Car wash boy / attendant
  carWashStatus?: 'WAITING' | 'WASHING' | 'COMPLETED'; // CAR_WASH - status of the car
  washerStaffId?: string;
  washerCommission?: number; // Commission earned on this wash
  bayNumber?: string; // Wash bay (Bay 1, Bay 2, etc.)
  washStatus?: 'WAITING' | 'WASHING' | 'DRYING' | 'COMPLETED' | 'DELIVERED';
  branchId?: string;
  branchName?: string;
}

export type VehicleType = 'SALOON' | 'SUV' | 'BODABODA' | 'BAJAJ' | 'MINIBUS' | 'TRUCK' | string;
export type WashStatus = 'WAITING' | 'WASHING' | 'DRYING' | 'COMPLETED' | 'DELIVERED';

export type ExpenseCategory = string;

export interface Expense {
  id: string;
  description: string;
  amount: number;
  category: ExpenseCategory;
  date: string;
  recordedBy: string;
  businessType?: BusinessType;
  tenantId?: string;
  branchId?: string;
  branchName?: string;
}

export interface SalesReport {
  date: string;
  totalSales: number;
  transactionCount: number;
}

export type LogType = 
  | 'AUTH' | 'INVENTORY' | 'SALES' | 'USER_MGMT' | 'SETTINGS' 
  | 'EXPENSE' | 'CUSTOMER' | 'SYSTEM' | 'RETURNS' | 'VENDOR' 
  | 'EMAIL' | 'SUPPLIER' | 'PURCHASE_ORDER' | 'RETURN_PO'
  | 'PAYROLL' | 'ATTENDANCE';

export interface LogEntry {
  id: string;
  timestamp: string;
  userId: string;
  userName: string;
  type: LogType;
  description: string;
  branchId?: string;
  branchName?: string;
}

export type ReturnReason = string;
export type ReturnAction = 'REFUND' | 'REPLACE' | 'EXCHANGE';

export interface ReturnItem {
  productId: string;
  productName: string;
  quantity: number;
  reason: ReturnReason;
  condition: 'SELLABLE' | 'UNSELLABLE'; 
}

export interface Return {
  id: string;
  saleId: string;
  date: string;
  items: ReturnItem[];
  totalRefundAmount: number;
  action: ReturnAction;
  processedBy: string;
  notes?: string;
  branchId?: string;
  branchName?: string;
}

// --- NEW MODULES ---

export interface Supplier {
  id: string;
  name: string;
  contactPerson: string;
  email: string;
  phone: string;
  address: string;
  website?: string;
  notes?: string;
  branchId?: string;
  branchName?: string;
}

export type POStatus = 'DRAFT' | 'ORDERED' | 'RECEIVED' | 'CANCELLED';

export interface POItem {
  productId: string;
  productName: string;
  quantity: number;
  unitCost: number;
  sellingPrice?: number;
  isInventoryUpdated?: boolean; // New Field: Tracks manual stock increment
}

export interface PurchaseOrder {
  id: string;
  supplierId: string;
  supplierName: string;
  date: string; // Order Date
  expectedDate?: string;
  status: POStatus;
  items: POItem[];
  totalCost: number;
  notes?: string;
  createdBy: string;
  originalTotalCost?: number; // Store the total before returns/deductions
  branchId?: string;
  branchName?: string;
}

export interface ReturnPurchaseOrderItem {
  productId: string;
  productName: string;
  quantity: number;
  unitCost: number;
  reason: string;
}

export type POReturnStatus = 'PENDING' | 'REFUNDED';

export interface ReturnPurchaseOrder {
  id: string;
  purchaseOrderId: string;
  supplierId: string;
  supplierName: string;
  date: string;
  items: ReturnPurchaseOrderItem[];
  totalAmount: number;
  processedBy: string;
  notes?: string;
  status: POReturnStatus;
  branchId?: string;
  branchName?: string;
}

export interface Employee {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  nidaNumber?: string;
  guarantorName?: string;
  guarantorPhone?: string;
  role?: string; // e.g., 'WASHER', 'CASHIER', 'OTHER'
  bankAccount: string;
  bankName: string;
  salary: number;
  joinedDate: string;
  branchId?: string;
  branchName?: string;
}

export interface PayrollRecord {
  id: string;
  employeeId: string;
  month: number; // 1 - 12
  year: number;
  amount: number;
  status: 'PAID' | 'UNPAID';
  paymentDate?: string;
  paymentMethod?: string;
  branchId?: string;
  branchName?: string;
}

export interface AttendanceRecord {
  id: string;
  userId: string; // references standard User.id (if standard user) or Employee.id
  employeeName: string;
  date: string; // YYYY-MM-DD local date
  signInTime: string; // ISO timestamp or localized time
  signOutTime?: string; // ISO timestamp or localized time
  status: 'PRESENT' | 'ABSENT';
  branchId?: string;
  branchName?: string;
}

export type StockAdjustmentType = 'EXPIRED' | 'BROKEN' | 'LOST' | 'RETURNED' | 'CUSTOM';

export interface StockAdjustment {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  type: StockAdjustmentType;
  customReason?: string;
  direction?: 'INCREASE' | 'DECREASE';
  quantity: number;
  previousStock: number;
  newStock: number;
  date: string; // ISO String
  adjustedBy: string; // User Name
  notes?: string;
  costImpact: number;
  branchId?: string;
  branchName?: string;
}

export interface StoredImage {
  id: string;
  title: string;
  entityType: 'PRODUCT' | 'USER' | 'CUSTOMER' | 'LOGO' | 'RECEIPT' | 'DOCUMENT' | 'BANNER' | 'GENERAL';
  entityId?: string; // e.g. productId or userId
  fileName: string;
  mimeType: string; // e.g. 'image/webp', 'image/jpeg', 'image/png'
  fileSizeKb: number;
  width?: number;
  height?: number;
  imageData: string; // Base64 data URI or image URL
  thumbnailData?: string;
  createdAt: string; // ISO String
  updatedAt?: string;
}

export type ComplaintSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type ComplaintStatus = 'PENDING' | 'INVESTIGATING' | 'RESOLVED' | 'DISMISSED';
export type FeedbackType = 'COMPLAINT' | 'SUGGESTION';
export type FeedbackSource = 'CUSTOMER' | 'WASHER' | 'CASHIER' | 'STAFF' | 'ADMIN' | 'OTHER';

export interface CustomerComplaint {
  id: string;
  type?: FeedbackType; // 'COMPLAINT' | 'SUGGESTION' (default 'COMPLAINT')
  sourceType?: FeedbackSource; // Who provided the feedback: CUSTOMER, WASHER, CASHIER, STAFF, ADMIN, OTHER
  customerName: string; // Submitter name
  customerId?: string;
  customerPhone?: string;
  targetRole?: string; // Role of user/staff involved (WASHER, CASHIER, STAFF, ADMIN, GENERAL, etc.)
  targetUserId?: string;
  targetUserName?: string;
  washerStaffName: string; // Staff/washer involved (kept for backward compatibility)
  washerStaffId?: string;
  incidentType: string; // Complaint incident type or Suggestion category
  description: string;
  vehiclePlateNumber?: string;
  dateTime: string; // YYYY-MM-DDTHH:mm or ISO
  severity?: ComplaintSeverity;
  status: ComplaintStatus;
  resolutionNotes?: string;
  resolvedAt?: string;
  resolvedBy?: string;
  createdAt: string;
  branchId?: string;
  branchName?: string;
}

export interface BranchTransferItem {
  sourceProductId: string;
  destinationProductId?: string;
  productName: string;
  sku: string;
  unit?: string;
  quantity: number;
  buyingPrice: number;
  sellingPrice: number;
}

export interface BranchTransfer {
  id: string;
  transferNumber: string;
  fromBranchId: string;
  fromBranchName: string;
  toBranchId: string;
  toBranchName: string;
  items: BranchTransferItem[];
  totalItemsCount: number;
  totalQuantity: number;
  totalValue: number;
  notes?: string;
  status: 'COMPLETED';
  transferredBy: string;
  transferredById?: string;
  date: string;
  businessType?: BusinessType;
  tenantId?: string;
}

export type SmsProviderType = 'NEXTSMS' | 'BEEM' | 'AFRICASTALKING' | 'CUSTOM_HTTP';

export interface SmsPackage {
  id: string;
  name: string;
  description?: string;
  credits: number;
  priceTZS: number;
  active: boolean;
  popular?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export type SmsTransactionType =
  | 'POOL_TOPUP'
  | 'PACKAGE_PURCHASE'
  | 'MANUAL_ALLOCATION'
  | 'MANUAL_DEDUCTION'
  | 'SMS_SENT'
  | 'SMS_REFUND';

export interface SmsTransaction {
  id: string;
  type: SmsTransactionType;
  tenantId?: string;
  businessName?: string;
  ownerName?: string;
  creditsDelta: number;
  balanceAfter?: number;
  poolBalanceAfter?: number;
  amountTZS?: number;
  packageId?: string;
  packageName?: string;
  paymentReference?: string;
  recipientCount?: number;
  segmentsPerMessage?: number;
  messagePreview?: string;
  note?: string;
  createdBy?: string;
  createdAt: string;
}

export interface VendorSmsConfigPublic {
  enabled: boolean;
  provider: SmsProviderType;
  senderId: string;
  username: string;
  customUrl: string;
  hasApiKey: boolean;
  hasApiSecret: boolean;
  isConfigured: boolean;
  configuredViaEnv: boolean;
  masterPoolBalance: number;
  totalPurchasedFromAggregator: number;
  totalAllocatedToUsers: number;
  totalSentViaPool: number;
  updatedAt?: string;
}

export interface VendorSmsTenantRow {
  tenantId: string;
  businessName: string;
  ownerName: string;
  username: string;
  email: string;
  phone: string;
  businessType: BusinessType;
  smsBalance: number;
  totalPurchasedCredits: number;
  totalSentCredits: number;
  lastActivityAt?: string;
}

export interface VendorSmsOverviewResponse {
  config: VendorSmsConfigPublic;
  packages: SmsPackage[];
  tenants: VendorSmsTenantRow[];
  transactions: SmsTransaction[];
  dalipayConfigured: boolean;
}

export interface TenantSmsPendingOrder {
  reference: string;
  packageId: string;
  packageName: string;
  credits: number;
  amountTZS: number;
  phone: string;
  provider: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  failureReason?: string | null;
  createdAt: string;
  completedAt?: string;
}

export interface TenantSmsWalletResponse {
  balance: number;
  platformSmsReady: boolean;
  dalipayConfigured: boolean;
  senderId: string;
  providerLabel: string;
  masterPoolAvailable: number;
  packages: SmsPackage[];
  transactions: SmsTransaction[];
  pendingOrders: TenantSmsPendingOrder[];
}

