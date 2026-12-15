import { SubscriptionPlan, DaliPayTransaction, SubscriptionPricingConfig, DaliPayProvider, BusinessType } from '../types';
import { authFetch } from './authSession';

export interface PlanDetail {
  id: SubscriptionPlan;
  name: string;
  nameSw: string;
  durationMonths: number;
  durationDays: number;
  priceTZS: number;
  savingsTZS: number;
  popular?: boolean;
  maxUsers: number; // 0 = Unlimited
  maxBranches: number; // 0 = Unlimited
  maxItems: number; // 0 = Unlimited
  tagline: string;
  taglineEn: string;
  showOnLanding: boolean;
  features: string[];
  featuresEn: string[];
}

export const SUBSCRIPTION_PLANS: PlanDetail[] = [
  {
    id: 'TRIAL',
    name: '14-Day Free Trial',
    nameSw: 'Majaribio ya Siku 14 Bure',
    durationMonths: 0.5,
    durationDays: 14,
    priceTZS: 0,
    savingsTZS: 0,
    maxUsers: 3,
    maxBranches: 1,
    maxItems: 500,
    tagline: 'Jaribu mfumo mzima bure bila kutoa kadi wala pesa.',
    taglineEn: 'Try the full system for free with no card or upfront payment.',
    showOnLanding: true,
    features: [
      'Mfumo mzima wa POS na Mauzo',
      'Usimamizi wa Stoo & Bidhaa',
      'Ripoti za Faida na Hasara',
      'Inafanya kazi kwenye Simu na Kompyuta'
    ],
    featuresEn: [
      'Full POS & Sales Checkout',
      'Inventory & Product Stock Management',
      'Profit & Loss Financial Reports',
      'Works on Mobile, Tablet & Desktop'
    ]
  },
  {
    id: 'MONTHLY',
    name: '1 Month Starter',
    nameSw: 'Kifurushi cha Mwezi 1',
    durationMonths: 1,
    durationDays: 30,
    priceTZS: 30000,
    savingsTZS: 0,
    popular: true,
    maxUsers: 10,
    maxBranches: 2,
    maxItems: 5000,
    tagline: 'Kwa biashara zinazoanza na zinazokua zinazotaka kuboresha hesabu.',
    taglineEn: 'Ideal for growing businesses looking to streamline daily operations.',
    showOnLanding: true,
    features: [
      'Malipo ya kila mwezi kwa M-Pesa / Tigo / Airtel / HaloPesa / AzamPesa',
      'Usimamizi kamili wa Duka au Osha Gari',
      'Uunganishaji wa Risiti za Joto (Thermal Receipts)',
      'Backup ya moja kwa moja ya Takwimu'
    ],
    featuresEn: [
      'Pay monthly via M-Pesa / Tigo / Airtel / HaloPesa / AzamPesa',
      'Complete Retail Shop or Car Wash Operations',
      'Thermal (80mm) & A4 Receipt Printing',
      'Automatic Cloud Data Backup'
    ]
  },
  {
    id: 'QUARTERLY',
    name: '3 Months Pro',
    nameSw: 'Kifurushi cha Miezi 3',
    durationMonths: 3,
    durationDays: 90,
    priceTZS: 80000,
    savingsTZS: 10000,
    maxUsers: 20,
    maxBranches: 5,
    maxItems: 15000,
    tagline: 'Kifurushi cha robo mwaka chenye punguzo kubwa na matawi mengi.',
    taglineEn: 'Quarterly plan with big savings and multi-branch support.',
    showOnLanding: true,
    features: [
      'Okoa gharama ukilinganisha na kulipa kila mwezi',
      'Ujumbe mfupi wa SMS kwa wateja (Auto SMS)',
      'Ripoti za kina za mahesabu na faida halisi',
      'Ulinzi wa data kwenye Cloud bila kukatika'
    ],
    featuresEn: [
      'Save more compared to monthly billing',
      'Automated Customer SMS Notifications',
      'Detailed Accounting & Net Profit Reports',
      'Reliable Always-On Cloud Protection'
    ]
  },
  {
    id: 'SEMI_ANNUAL',
    name: '6 Months Business',
    nameSw: 'Kifurushi cha Miezi 6',
    durationMonths: 6,
    durationDays: 180,
    priceTZS: 150000,
    savingsTZS: 30000,
    maxUsers: 50,
    maxBranches: 10,
    maxItems: 50000,
    tagline: 'Kifurushi cha biashara kubwa zenye matawi kadhaa na wafanyakazi wengi.',
    taglineEn: 'Built for established businesses with multiple branches and larger teams.',
    showOnLanding: true,
    features: [
      'Okoa mwezi mzima wa malipo kwa kulipa miezi 6',
      'Usaidizi wa kipaumbele (Priority Support)',
      'Uunganishaji wa Barcode Scanner na Printer',
      'Mfumo wa Mishahara (Payroll) & Mahudhurio'
    ],
    featuresEn: [
      'Save a full month on 6-month billing',
      'Priority Technical Support',
      'Barcode Scanner & Printer Integration',
      'Staff Payroll & Attendance Logs'
    ]
  },
  {
    id: 'ANNUAL',
    name: '1 Year Enterprise VIP',
    nameSw: 'Kifurushi cha Mwaka 1 (VIP)',
    durationMonths: 12,
    durationDays: 365,
    priceTZS: 280000,
    savingsTZS: 80000,
    maxUsers: 0,
    maxBranches: 0,
    maxItems: 0,
    tagline: 'Okoa gharama zaidi ukilinganisha na kulipa kila mwezi.',
    taglineEn: 'Maximum annual savings with unlimited scale and VIP onboarding.',
    showOnLanding: true,
    features: [
      'Akaunti ya VIP bila usumbufu wa kukata kila mwezi',
      'Huduma ya msaada wa kipaumbele (VIP 24/7)',
      'Mafunzo ya bure kwa wafanyakazi wako',
      'Maboresho yote ya mfumo bila malipo ya ziada'
    ],
    featuresEn: [
      'Annual VIP account with zero monthly hassle',
      '24/7 Priority VIP Support',
      'Free Onboarding & Staff Training',
      'All System Upgrades Included Free'
    ]
  }
];

function mergePlanOverrides(base: PlanDetail, pricing?: SubscriptionPricingConfig): PlanDetail {
  const pkg = pricing?.packages?.[base.id];
  if (!pkg || typeof pkg !== 'object') return base;
  const parseLimit = (val: number | null | undefined, fallback: number): number => {
    if (val === null || val === undefined) return fallback;
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return 0; // 0 = Unlimited
    return Math.round(n);
  };
  const customFeatures = Array.isArray(pkg.features)
    ? pkg.features.map(f => String(f || '').trim()).filter(Boolean)
    : null;
  const customTagline = typeof pkg.tagline === 'string' && pkg.tagline.trim() ? pkg.tagline.trim() : null;
  const isDefaultSwTagline = customTagline && SUBSCRIPTION_PLANS.some(p => p.tagline === customTagline);
  const isDefaultSwFeatures =
    customFeatures &&
    customFeatures.length === base.features.length &&
    customFeatures.every((f, idx) => f === base.features[idx]);
  return {
    ...base,
    maxUsers: pkg.maxUsers !== undefined ? parseLimit(pkg.maxUsers, base.maxUsers) : base.maxUsers,
    maxBranches: pkg.maxBranches !== undefined ? parseLimit(pkg.maxBranches, base.maxBranches) : base.maxBranches,
    maxItems: pkg.maxItems !== undefined ? parseLimit(pkg.maxItems, base.maxItems) : base.maxItems,
    tagline: customTagline || base.tagline,
    taglineEn: customTagline && !isDefaultSwTagline ? customTagline : base.taglineEn,
    showOnLanding: pkg.showOnLanding !== undefined ? Boolean(pkg.showOnLanding) : base.showOnLanding,
    features: customFeatures !== null ? customFeatures : base.features,
    featuresEn: customFeatures !== null && !isDefaultSwFeatures ? customFeatures : base.featuresEn
  };
}

export function getSubscriptionPlans(pricing?: SubscriptionPricingConfig): PlanDetail[] {
  const trialDays = pricing?.trialDurationDays ?? 14;
  const monthly = pricing?.monthlyFeeTZS ?? 30000;
  const quarterly = pricing?.quarterlyFeeTZS ?? 80000;
  const semiAnnual = pricing?.semiAnnualFeeTZS ?? 150000;
  const annual = pricing?.annualFeeTZS ?? 280000;

  return [
    mergePlanOverrides({
      ...SUBSCRIPTION_PLANS[0],
      durationDays: trialDays,
      name: `${trialDays}-Day Free Trial`,
      nameSw: `Majaribio ya Siku ${trialDays} Bure`
    }, pricing),
    mergePlanOverrides({
      ...SUBSCRIPTION_PLANS[1],
      priceTZS: monthly
    }, pricing),
    mergePlanOverrides({
      ...SUBSCRIPTION_PLANS[2],
      priceTZS: quarterly,
      savingsTZS: (monthly * 3) - quarterly
    }, pricing),
    mergePlanOverrides({
      ...SUBSCRIPTION_PLANS[3],
      priceTZS: semiAnnual,
      savingsTZS: (monthly * 6) - semiAnnual
    }, pricing),
    mergePlanOverrides({
      ...SUBSCRIPTION_PLANS[4],
      priceTZS: annual,
      savingsTZS: (monthly * 12) - annual
    }, pricing)
  ];
}

export const DALIPAY_PROVIDERS: { id: DaliPayProvider; label: string; color: string }[] = [
  { id: 'Mpesa', label: 'M-Pesa', color: '#E60000' },
  { id: 'Tigo', label: 'Tigo Pesa', color: '#0066FF' },
  { id: 'Airtel', label: 'Airtel Money', color: '#FF1F3D' },
  { id: 'Halopesa', label: 'HaloPesa', color: '#FF7A00' },
  { id: 'Azampesa', label: 'AzamPesa', color: '#10B981' },
];

export type MobileNetwork = 'VODACOM_MPESA' | 'TIGO_PESA' | 'AIRTEL_MONEY' | 'HALOPESA' | 'AZAMPESA' | 'UNKNOWN';

export interface NetworkInfo {
  type: MobileNetwork;
  provider: DaliPayProvider;
  name: string;
  color: string;
  bgLight: string;
  brandIcon: string;
}

export function detectTanzaniaNetwork(phone: string): NetworkInfo {
  const clean = phone.replace(/[^0-9]/g, '');
  let prefix = '';

  if (clean.startsWith('255')) {
    prefix = clean.substring(3, 5);
  } else if (clean.startsWith('0')) {
    prefix = clean.substring(1, 3);
  } else {
    prefix = clean.substring(0, 2);
  }

  // Vodacom: 74, 75, 76
  if (['74', '75', '76'].includes(prefix)) {
    return {
      type: 'VODACOM_MPESA',
      provider: 'Mpesa',
      name: 'M-Pesa (Vodacom)',
      color: '#E60000',
      bgLight: '#FEE2E2',
      brandIcon: '🔴'
    };
  }

  // Tigo / Yas: 71, 65, 67, 77
  if (['71', '65', '67', '77'].includes(prefix)) {
    return {
      type: 'TIGO_PESA',
      provider: 'Tigo',
      name: 'Tigo Pesa',
      color: '#0066FF',
      bgLight: '#DBEAFE',
      brandIcon: '🔵'
    };
  }

  // Airtel: 78, 79, 68, 69
  if (['78', '79', '68', '69'].includes(prefix)) {
    return {
      type: 'AIRTEL_MONEY',
      provider: 'Airtel',
      name: 'Airtel Money',
      color: '#FF1F3D',
      bgLight: '#FFE4E6',
      brandIcon: '🔴'
    };
  }

  // Halotel / Halopesa: 62, 61
  if (['62', '61'].includes(prefix)) {
    return {
      type: 'HALOPESA',
      provider: 'Halopesa',
      name: 'HaloPesa',
      color: '#FF7A00',
      bgLight: '#FFEDD5',
      brandIcon: '🟠'
    };
  }

  return {
    type: 'UNKNOWN',
    provider: 'Mpesa',
    name: 'Mtandao wa Simu',
    color: '#007AFF',
    bgLight: '#EFF6FF',
    brandIcon: '📱'
  };
}

// Formats Tanzanian phone number to DaliPay's required 10-digit local format (0XXXXXXXXX)
export function formatTanzaniaLocalPhone(phone: string): string {
  const digits = phone.replace(/[^0-9]/g, '');
  if (digits.startsWith('255') && digits.length === 12) {
    return '0' + digits.substring(3);
  }
  if (digits.startsWith('0') && digits.length === 10) {
    return digits;
  }
  if (digits.length === 9 && (digits.startsWith('6') || digits.startsWith('7'))) {
    return '0' + digits;
  }
  return digits;
}

export function normalizeTanzanianPhone(phone: string): string {
  const digits = phone.replace(/[^0-9]/g, '');
  if (digits.startsWith('255') && digits.length === 12) {
    return digits;
  }
  if (digits.startsWith('0') && digits.length === 10) {
    return '255' + digits.substring(1);
  }
  if (digits.length === 9) {
    return '255' + digits;
  }
  return digits;
}

export function formatTZSCurrency(amount: number): string {
  return new Intl.NumberFormat('sw-TZ', {
    style: 'currency',
    currency: 'TZS',
    maximumFractionDigits: 0
  }).format(amount);
}

export interface InitiatePaymentParams {
  phone: string;
  plan: SubscriptionPlan;
  provider?: DaliPayProvider;
  amount: number;
  businessName: string;
  businessType?: BusinessType;
  tenantId?: string;
  userId?: string;
  username?: string;
  customerName?: string;
  customerEmail?: string;
}

export interface InitiatePaymentResult {
  success: boolean;
  reference: string;
  externalId?: string;
  uuid?: string;
  dalipayReference?: string;
  provider?: DaliPayProvider;
  accountNumber?: string;
  amount?: number;
  status: 'PENDING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  message: string;
  ussdPrompt?: string;
  isSimulated?: boolean;
}

export async function initiateDaliPayPayment(params: InitiatePaymentParams): Promise<InitiatePaymentResult> {
  const res = await authFetch('/api/dalipay/initiate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...params,
      phone: formatTanzaniaLocalPhone(params.phone)
    })
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || errorData.message || 'Hitilafu wakati wa kuanzisha malipo ya DaliPay.');
  }

  return res.json();
}

export async function checkDaliPayStatus(reference: string): Promise<DaliPayTransaction> {
  const res = await authFetch(`/api/dalipay/status/${encodeURIComponent(reference)}`);
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || errorData.message || 'Imeshindwa kukagua hali ya malipo.');
  }
  return res.json();
}

export async function activateSubscriptionManually(
  key: string,
  tenantInfo?: { businessType?: BusinessType; tenantId?: string; userId?: string; username?: string; businessName?: string }
): Promise<{ success: boolean; message: string; expiryDate?: string }> {
  const res = await authFetch('/api/subscription/activate-manual', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, ...(tenantInfo || {}) })
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || errorData.message || 'Leseni au namba ya uthibitisho si sahihi.');
  }

  return res.json();
}
