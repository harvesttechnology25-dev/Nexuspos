import React, { useState, useEffect } from 'react';
import { useStore } from '../context/StoreContext';
import { 
  Lock, User, Key, Eye, EyeOff, AlertCircle, 
  Sparkles, ArrowRight, ArrowLeft, Building2, Store, Car, 
  Utensils, Pill, FileText, Landmark, CheckCircle2, ChevronRight, 
  Phone, Mail, Globe, Check, ShieldCheck, RefreshCw, Loader2, WifiOff, MapPin
} from 'lucide-react';
import { BusinessType, SubscriptionPlan } from '../types';
import { getBusinessModulePreviewLabels } from '../utils/businessModules';
import { validateStrongPassword, PASSWORD_MIN_LENGTH } from '../utils/passwordPolicy';
import { PasswordRequirements } from '../components/PasswordRequirements';
import { PWAInstallButton } from '../components/PWAInstallButton';
import {
  signInOwnerWithGooglePopup,
  signInOwnerWithGoogleRedirect,
  consumeOwnerGoogleRedirectResult,
  formatOwnerGoogleAuthError,
} from '../services/googleOwnerAuthService';

interface LoginProps {
  onBackToLanding?: () => void;
  initialMode?: 'LOGIN' | 'REGISTER';
}

// ALL 6 official system business types
const ALL_SYSTEM_BUSINESS_TYPES: { 
  id: BusinessType; 
  nameSw: string; 
  nameEn: string; 
  descSw: string; 
  descEn: string;
  icon: any; 
  color: string;
  bgLight: string;
}[] = [
  { 
    id: 'RETAIL', 
    nameSw: 'Duka la Rejareja / Supermarket', 
    nameEn: 'Retail & Supermarket', 
    descSw: 'Barcode scanner, stoo, mauzo ya haraka, risiti za joto & faida',
    descEn: 'Barcode scanner, inventory, fast sales, receipts & profit reports',
    icon: Store,
    color: 'text-blue-600 dark:text-blue-400',
    bgLight: 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-900/50'
  },
  { 
    id: 'CAR_WASH', 
    nameSw: 'Osha Gari (Car Wash & Auto Spa)', 
    nameEn: 'Car Wash & Detailing', 
    descSw: 'Bays, Namba za Magari (Plate No), Tume ya Waoshaji & Kadi',
    descEn: 'Bays, plate number tracking, washer commissions & cards',
    icon: Car,
    color: 'text-cyan-600 dark:text-cyan-400',
    bgLight: 'bg-cyan-50 dark:bg-cyan-950/40 border-cyan-200 dark:border-cyan-900/50'
  },
  { 
    id: 'RESTAURANT', 
    nameSw: 'Mkahawa & Baa (Restaurant)', 
    nameEn: 'Restaurant & Bar', 
    descSw: 'Dining tables, menu za jikoni (KDS), oda za mezani & vinywaji',
    descEn: 'Table management, kitchen display (KDS), orders & drinks',
    icon: Utensils,
    color: 'text-amber-600 dark:text-amber-400',
    bgLight: 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/50'
  },
  { 
    id: 'PHARMACY', 
    nameSw: 'Famasi / Duka la Dawa (Pharmacy)', 
    nameEn: 'Pharmacy & Drugstore', 
    descSw: 'Tarehe za kuisha dawa (Expiry), Batch numbers & Cheti cha Daktari',
    descEn: 'Expiry alerts, batch control, and prescription validation',
    icon: Pill,
    color: 'text-rose-600 dark:text-rose-400',
    bgLight: 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/50'
  },
  { 
    id: 'STATIONERY', 
    nameSw: 'Vifaa vya Shule / Stationery', 
    nameEn: 'Stationery & Printing', 
    descSw: 'Huduma za kuchapa, vitabu, kodi za huduma & vifaa vya ofisi',
    descEn: 'Printing services, books, supplies, and service items',
    icon: FileText,
    color: 'text-indigo-600 dark:text-indigo-400',
    bgLight: 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-900/50'
  },
  { 
    id: 'MICROFINANCE', 
    nameSw: 'Taasisi ya Mikopo & Vikoba', 
    nameEn: 'Microfinance & Lending', 
    descSw: 'Usimamizi wa mikopo, riba, faini za kuchelewa & marejesho',
    descEn: 'Loan ledger, interest rates, overdue penalties & repayment tracking',
    icon: Landmark,
    color: 'text-emerald-600 dark:text-emerald-400',
    bgLight: 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900/50'
  }
];

export const Login: React.FC<LoginProps> = ({ onBackToLanding, initialMode = 'LOGIN' }) => {
  const { 
    login, loginAcrossPartitions, loginWithGoogleIdToken, changeInitialPassword, settings, updateSettings, 
    registerBusiness, showConfirm, showAlert, isOnline 
  } = useStore();

  const isSwahili = settings?.language === 'sw';

  // Toggle between LOGIN, REGISTER, and FORGOT_PASSWORD
  const [authMode, setAuthMode] = useState<'LOGIN' | 'REGISTER' | 'FORGOT_PASSWORD'>(initialMode);
  const [isLangMenuOpen, setIsLangMenuOpen] = useState(false);

  // Login form state
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isGoogleSigningIn, setIsGoogleSigningIn] = useState(false);
  const [pendingGoogleIdToken, setPendingGoogleIdToken] = useState<string | null>(null);
  const [unmatchedGoogleAccount, setUnmatchedGoogleAccount] = useState<{ email: string; name: string } | null>(null);

  // Forgot Password (Email OTP) state
  const [fpStep, setFpStep] = useState<'EMAIL' | 'OTP' | 'NEW_PASSWORD' | 'SUCCESS'>('EMAIL');
  const [fpEmail, setFpEmail] = useState('');
  const [fpMaskedEmail, setFpMaskedEmail] = useState('');
  const [fpOtp, setFpOtp] = useState('');
  const [fpResetToken, setFpResetToken] = useState('');
  const [fpAccounts, setFpAccounts] = useState<Array<{ username: string; businessName: string; businessType: string }>>([]);
  const [fpNewPassword, setFpNewPassword] = useState('');
  const [fpConfirmPassword, setFpConfirmPassword] = useState('');
  const [fpShowNewPassword, setFpShowNewPassword] = useState(false);
  const [fpShowConfirmPassword, setFpShowConfirmPassword] = useState(false);
  const [fpLoading, setFpLoading] = useState(false);
  const [fpError, setFpError] = useState('');
  const [fpInfo, setFpInfo] = useState('');
  const [fpCooldown, setFpCooldown] = useState(0);

  useEffect(() => {
    if (fpCooldown <= 0) return;
    const timer = setInterval(() => {
      setFpCooldown(prev => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [fpCooldown]);

  // Register form state
  const [regBusinessName, setRegBusinessName] = useState('');
  const [regBusinessType, setRegBusinessType] = useState<BusinessType>('RETAIL');
  const [regAddress, setRegAddress] = useState('');
  const [regOwnerName, setRegOwnerName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [regShowPassword, setRegShowPassword] = useState(false);
  const [regShowConfirmPassword, setRegShowConfirmPassword] = useState(false);
  const [isSubmittingReg, setIsSubmittingReg] = useState(false);
  const [regSuccess, setRegSuccess] = useState(false);

  // Registration Email OTP state
  const [requireRegistrationOtp, setRequireRegistrationOtp] = useState<boolean>(settings?.requireRegistrationOtp !== false);
  const [regStep, setRegStep] = useState<'FORM' | 'OTP'>('FORM');
  const [regOtp, setRegOtp] = useState('');
  const [regMaskedEmail, setRegMaskedEmail] = useState('');
  const [regOtpInfo, setRegOtpInfo] = useState('');
  const [regOtpCooldown, setRegOtpCooldown] = useState(0);

  useEffect(() => {
    if (authMode !== 'REGISTER') return;
    let active = true;
    fetch('/api/auth/register/config', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || typeof data?.requireRegistrationOtp !== 'boolean') return;
        setRequireRegistrationOtp(data.requireRegistrationOtp);
        if (!data.requireRegistrationOtp) {
          setRegStep('FORM');
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [authMode]);

  useEffect(() => {
    if (regOtpCooldown <= 0) return;
    const timer = setInterval(() => {
      setRegOtpCooldown(prev => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [regOtpCooldown]);

  // Password Change, Tenant Select & Business Select states
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSelectingBusiness, setIsSelectingBusiness] = useState(false);
  const [allowedBusinesses, setAllowedBusinesses] = useState<BusinessType[]>([]);
  const [selectingBusinessType, setSelectingBusinessType] = useState<BusinessType | null>(null);
  const [isSelectingTenant, setIsSelectingTenant] = useState(false);
  const [selectedTenantId, setSelectedTenantId] = useState<string>('');
  const [tenantMatches, setTenantMatches] = useState<Array<{ tenantId: string; businessType: BusinessType; businessName: string; ownerName: string; username: string }>>([]);

  const handleLanguageChange = (lang: 'sw' | 'en') => {
    updateSettings({ ...settings, language: lang });
    setIsLangMenuOpen(false);
  };

  const completeGoogleIdTokenLogin = async (
    idToken: string,
    chosenTenantId?: string,
    chosenBusinessType?: BusinessType
  ) => {
    const result = await loginWithGoogleIdToken(idToken, chosenTenantId, chosenBusinessType);
    if (result.requireTenantSelection && Array.isArray(result.tenantMatches) && result.tenantMatches.length > 0) {
      setPendingGoogleIdToken(idToken);
      setTenantMatches(result.tenantMatches);
      setIsSelectingTenant(true);
      return;
    }
    if (result.success) {
      setUnmatchedGoogleAccount(null);
      if (result.requireBusinessTypeSelection) {
        setPendingGoogleIdToken(idToken);
        setAllowedBusinesses(result.allowedBusinessTypes || []);
        setIsSelectingBusiness(true);
      } else {
        setPendingGoogleIdToken(null);
        setIsSelectingTenant(false);
        setTenantMatches([]);
      }
      return;
    }
    setPendingGoogleIdToken(null);
    if (result.code === 'NO_BUSINESS_FOR_GOOGLE_EMAIL' && result.email) {
      setUnmatchedGoogleAccount({ email: result.email, name: result.name || '' });
    } else {
      setUnmatchedGoogleAccount(null);
    }
    setError(
      result.error ||
        (isSwahili ? 'Imeshindwa kuingia na akaunti ya Google.' : 'Failed to sign in with Google.')
    );
  };

  // Complete Business Owner Google Sign-In automatically when returning from a Redirect login
  useEffect(() => {
    let active = true;
    consumeOwnerGoogleRedirectResult()
      .then(async (redirectAuth) => {
        if (!active || !redirectAuth?.idToken) return;
        setIsGoogleSigningIn(true);
        setError('');
        try {
          await completeGoogleIdTokenLogin(redirectAuth.idToken);
        } finally {
          if (active) setIsGoogleSigningIn(false);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleGoogleOwnerLogin = async () => {
    if (!isOnline) {
      setError(
        isSwahili
          ? 'Kuingia na Google kunahitaji intaneti. Tumia Username na Password ukiwa Offline.'
          : 'Google Sign-In requires an internet connection. Use Username & Password while offline.'
      );
      return;
    }
    setError('');
    setUnmatchedGoogleAccount(null);
    setSelectedTenantId('');
    setPendingGoogleIdToken(null);
    setIsGoogleSigningIn(true);
    try {
      const authResult = await signInOwnerWithGooglePopup();
      await completeGoogleIdTokenLogin(authResult.idToken);
    } catch (err: any) {
      setError(formatOwnerGoogleAuthError(err, isSwahili));
    } finally {
      setIsGoogleSigningIn(false);
    }
  };

  const handleGoogleOwnerLoginRedirect = async () => {
    if (!isOnline) {
      setError(
        isSwahili
          ? 'Kuingia na Google kunahitaji intaneti.'
          : 'Google Sign-In requires an internet connection.'
      );
      return;
    }
    setError('');
    setUnmatchedGoogleAccount(null);
    setIsGoogleSigningIn(true);
    try {
      await signInOwnerWithGoogleRedirect();
    } catch (err: any) {
      setError(formatOwnerGoogleAuthError(err, isSwahili));
      setIsGoogleSigningIn(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setUnmatchedGoogleAccount(null);
    setPendingGoogleIdToken(null);
    setSelectedTenantId('');
    const result = await loginAcrossPartitions(username.trim(), password);
    if (result.requireTenantSelection && Array.isArray(result.tenantMatches) && result.tenantMatches.length > 0) {
      setTenantMatches(result.tenantMatches);
      setIsSelectingTenant(true);
      return;
    }
    if (result.success) {
      if (result.requireChange) {
        setIsChangingPassword(true);
      } else if (result.requireBusinessTypeSelection) {
        setAllowedBusinesses(result.allowedBusinessTypes || []);
        setIsSelectingBusiness(true);
      }
    } else {
      setError(isSwahili ? 'Jina la mtumiaji au neno la siri si sahihi.' : 'Invalid username or password.');
    }
  };

  const handleSelectTenant = async (chosenTenantId: string) => {
    setError('');
    setSelectedTenantId(chosenTenantId);
    if (pendingGoogleIdToken) {
      await completeGoogleIdTokenLogin(pendingGoogleIdToken, chosenTenantId);
      return;
    }
    const result = await loginAcrossPartitions(username.trim(), password, chosenTenantId);
    if (result.success) {
      setIsSelectingTenant(false);
      setTenantMatches([]);
      if (result.requireChange) {
        setIsChangingPassword(true);
      } else if (result.requireBusinessTypeSelection) {
        setAllowedBusinesses(result.allowedBusinessTypes || []);
        setIsSelectingBusiness(true);
      }
    } else {
      setError(isSwahili ? 'Imeshindwa kufungua biashara iliyochaguliwa.' : 'Could not sign in to the selected business.');
    }
  };

  const sendRegistrationOtpRequest = async (): Promise<boolean> => {
    setError('');
    setRegOtpInfo('');
    const cleanEmail = regEmail.trim().toLowerCase();
    setIsSubmittingReg(true);
    try {
      const otpRes = await fetch('/api/auth/register/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          phone: regPhone.trim(),
          username: regUsername.trim(),
          businessName: regBusinessName.trim(),
          ownerName: regOwnerName.trim() || regBusinessName.trim(),
          businessType: regBusinessType,
        }),
      });
      const otpData = await otpRes.json().catch(() => ({}));
      if (otpRes.ok && otpData.otpRequired === false) {
        setRequireRegistrationOtp(false);
        const directRes = await registerBusiness({
          businessName: regBusinessName.trim(),
          businessType: regBusinessType,
          address: regAddress.trim(),
          ownerName: regOwnerName.trim() || regBusinessName.trim(),
          phone: regPhone.trim(),
          email: cleanEmail,
          username: regUsername.trim(),
          password: regPassword,
          plan: 'TRIAL',
        });
        if (directRes.success) {
          setRegSuccess(true);
          return true;
        }
        setError(directRes.message || (isSwahili ? 'Usajili umeshindikana. Jaribu tena.' : 'Registration failed. Please try again.'));
        return false;
      }
      if (!otpRes.ok || !otpData.success) {
        if (typeof otpData.retryAfterSeconds === 'number' && otpData.retryAfterSeconds > 0) {
          setRegOtpCooldown(otpData.retryAfterSeconds);
        }
        setError(
          otpData.error ||
            (isSwahili ? 'Imeshindikana kutuma OTP ya usajili kwenye barua pepe yako.' : 'Failed to send registration OTP email.')
        );
        return false;
      }

      setRegMaskedEmail(otpData.maskedEmail || cleanEmail);
      setRegOtpCooldown(Number(otpData.resendCooldownSeconds) || 60);
      setRegOtp('');
      setRegOtpInfo(
        otpData.message ||
          (isSwahili
            ? `Namba ya OTP yenye tarakimu 6 imetumwa kwenye ${otpData.maskedEmail || cleanEmail}.`
            : `A 6-digit OTP code has been sent to ${otpData.maskedEmail || cleanEmail}.`)
      );
      setRegStep('OTP');
      return true;
    } catch {
      setError(isSwahili ? 'Tatizo la mtandao wakati wa kutuma OTP. Jaribu tena.' : 'Network error while sending OTP. Please try again.');
      return false;
    } finally {
      setIsSubmittingReg(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!regBusinessName.trim()) {
      setError(isSwahili ? 'Tafadhali ingiza jina la biashara au duka lako.' : 'Please enter your business name.');
      return;
    }
    if (!regAddress.trim()) {
      setError(isSwahili ? 'Tafadhali ingiza eneo au mtaa wa biashara yako (Location).' : 'Please enter your business location.');
      return;
    }
    if (!regPhone.trim()) {
      setError(isSwahili ? 'Tafadhali ingiza namba ya simu.' : 'Please enter your phone number.');
      return;
    }
    if (!regEmail.trim()) {
      setError(isSwahili ? 'Tafadhali ingiza barua pepe (email address).' : 'Please enter your email address.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(regEmail.trim())) {
      setError(isSwahili ? 'Tafadhali ingiza barua pepe sahihi.' : 'Please enter a valid email address.');
      return;
    }
    if (!regUsername.trim()) {
      setError(isSwahili ? 'Tafadhali ingiza jina la kuingilia (username).' : 'Please choose a username.');
      return;
    }
    const regPwdCheck = validateStrongPassword(regPassword, isSwahili ? 'sw' : 'en');
    if (!regPwdCheck.valid) {
      setError(regPwdCheck.error || (isSwahili ? 'Neno la siri halijakidhi sheria za usalama.' : 'Password does not meet security requirements.'));
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setError(isSwahili ? 'Maneno ya siri hayalingani! Tafadhali hakiki tena neno la siri.' : 'Passwords do not match! Please verify your password.');
      return;
    }

    if (!requireRegistrationOtp) {
      setIsSubmittingReg(true);
      try {
        const res = await registerBusiness({
          businessName: regBusinessName.trim(),
          businessType: regBusinessType,
          address: regAddress.trim(),
          ownerName: regOwnerName.trim() || regBusinessName.trim(),
          phone: regPhone.trim(),
          email: regEmail.trim().toLowerCase(),
          username: regUsername.trim(),
          password: regPassword,
          plan: 'TRIAL',
        });
        if (res.success) {
          setRegSuccess(true);
        } else {
          setError(res.message || (isSwahili ? 'Usajili umeshindikana. Jaribu tena.' : 'Registration failed. Please try again.'));
        }
      } catch (err: any) {
        if (err?.code === 'EMAIL_OTP_REQUIRED') {
          setRequireRegistrationOtp(true);
          setIsSubmittingReg(false);
          await sendRegistrationOtpRequest();
          return;
        }
        setError(err?.message || (isSwahili ? 'Kuna hitilafu imetokea wakati wa kusajili.' : 'Error during registration.'));
      } finally {
        setIsSubmittingReg(false);
      }
      return;
    }

    await sendRegistrationOtpRequest();
  };

  const handleVerifyRegisterOtpAndCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanOtp = regOtp.replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      setError(isSwahili ? 'Tafadhali ingiza namba kamili ya OTP yenye tarakimu 6.' : 'Please enter the complete 6-digit OTP code.');
      return;
    }

    setIsSubmittingReg(true);
    try {
      const verifyRes = await fetch('/api/auth/register/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: regEmail.trim().toLowerCase(),
          otp: cleanOtp,
        }),
      });
      const verifyData = await verifyRes.json().catch(() => ({}));
      if (!verifyRes.ok || !verifyData.success || !verifyData.emailVerificationToken) {
        setError(verifyData.error || (isSwahili ? 'Namba ya OTP si sahihi au imeisha muda wake.' : 'Invalid or expired OTP code.'));
        return;
      }

      const res = await registerBusiness({
        businessName: regBusinessName.trim(),
        businessType: regBusinessType,
        address: regAddress.trim(),
        ownerName: regOwnerName.trim() || regBusinessName.trim(),
        phone: regPhone.trim(),
        email: regEmail.trim().toLowerCase(),
        username: regUsername.trim(),
        password: regPassword,
        plan: 'TRIAL',
        emailVerificationToken: verifyData.emailVerificationToken,
      });

      if (res.success) {
        setRegSuccess(true);
      } else {
        setError(res.message || (isSwahili ? 'Usajili umeshindikana. Jaribu tena.' : 'Registration failed. Please try again.'));
      }
    } catch (err: any) {
      setError(err?.message || (isSwahili ? 'Kuna hitilafu imetokea wakati wa kusajili.' : 'Error during registration.'));
    } finally {
      setIsSubmittingReg(false);
    }
  };

  const handleSelectBusiness = async (type: BusinessType) => {
    if (selectingBusinessType) return;
    setError('');
    if (isChangingPassword) {
      changeInitialPassword(newPassword, type);
      return;
    }
    setSelectingBusinessType(type);
    try {
      if (pendingGoogleIdToken) {
        await completeGoogleIdTokenLogin(pendingGoogleIdToken, selectedTenantId || undefined, type);
        return;
      }
      const result = await loginAcrossPartitions(
        username.trim(),
        password,
        selectedTenantId || undefined,
        type
      );
      if (!result.success) {
        setError(
          isSwahili
            ? 'Imeshindwa kufungua aina hii ya biashara. Jaribu tena.'
            : 'Could not launch the selected business type. Please try again.'
        );
      }
    } finally {
      setSelectingBusinessType(null);
    }
  };

  const handlePasswordChange = (e: React.FormEvent) => {
    e.preventDefault();
    const initPwdCheck = validateStrongPassword(newPassword, isSwahili ? 'sw' : 'en');
    if (!initPwdCheck.valid) {
      setError(initPwdCheck.error || (isSwahili ? 'Neno la siri halijakidhi sheria za usalama.' : 'Password does not meet security requirements.'));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(isSwahili ? 'Neno la siri halifanani.' : 'Passwords do not match.');
      return;
    }
    const result = changeInitialPassword(newPassword) as any;
    if (result?.requireBusinessTypeSelection) {
      setAllowedBusinesses(result.allowedBusinessTypes || []);
      setIsSelectingBusiness(true);
      setError('');
    }
  };

  // =========================================================================
  // Forgot Password (Email OTP) Handlers for Business Owners
  // =========================================================================
  const openForgotPassword = () => {
    setError('');
    setFpError('');
    setFpInfo('');
    setFpStep('EMAIL');
    setFpOtp('');
    setFpResetToken('');
    setFpAccounts([]);
    setFpNewPassword('');
    setFpConfirmPassword('');
    setAuthMode('FORGOT_PASSWORD');
  };

  const handleRequestOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setFpError('');
    setFpInfo('');
    const cleanEmail = fpEmail.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setFpError(isSwahili ? 'Tafadhali ingiza barua pepe sahihi uliyotumia kujisajili.' : 'Please enter a valid registered email address.');
      return;
    }

    setFpLoading(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        if (typeof data.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0) {
          setFpCooldown(data.retryAfterSeconds);
        }
        setFpError(
          data.error ||
            (isSwahili
              ? 'Imeshindikana kutuma OTP. Tafadhali hakiki barua pepe yako na jaribu tena.'
              : 'Failed to send OTP. Please check your email address and try again.')
        );
        return;
      }

      setFpMaskedEmail(data.maskedEmail || cleanEmail);
      setFpCooldown(Number(data.resendCooldownSeconds) || 60);
      setFpOtp('');
      setFpInfo(
        data.message ||
          (isSwahili
            ? `Namba ya OTP yenye tarakimu 6 imetumwa kwenye ${data.maskedEmail || cleanEmail}.`
            : `A 6-digit OTP code has been sent to ${data.maskedEmail || cleanEmail}.`)
      );
      setFpStep('OTP');
    } catch {
      setFpError(isSwahili ? 'Tatizo la mtandao. Hakikisha uko mtandaoni na jaribu tena.' : 'Network error. Please check your connection and try again.');
    } finally {
      setFpLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setFpError('');
    setFpInfo('');
    const cleanOtp = fpOtp.replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      setFpError(isSwahili ? 'Tafadhali ingiza namba kamili ya OTP yenye tarakimu 6.' : 'Please enter the complete 6-digit OTP code.');
      return;
    }

    setFpLoading(true);
    try {
      const res = await fetch('/api/auth/verify-reset-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: fpEmail.trim().toLowerCase(), otp: cleanOtp }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setFpError(data.error || (isSwahili ? 'Namba ya OTP si sahihi au imeisha muda wake.' : 'Invalid or expired OTP code.'));
        return;
      }

      setFpResetToken(data.resetToken || '');
      setFpAccounts(Array.isArray(data.accounts) ? data.accounts : []);
      setFpStep('NEW_PASSWORD');
    } catch {
      setFpError(isSwahili ? 'Tatizo la mtandao wakati wa kuthibitisha OTP.' : 'Network error while verifying OTP.');
    } finally {
      setFpLoading(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFpError('');
    const fpPwdCheck = validateStrongPassword(fpNewPassword, isSwahili ? 'sw' : 'en');
    if (!fpPwdCheck.valid) {
      setFpError(fpPwdCheck.error || (isSwahili ? 'Neno la siri halijakidhi sheria za usalama.' : 'Password does not meet security requirements.'));
      return;
    }
    if (fpNewPassword !== fpConfirmPassword) {
      setFpError(isSwahili ? 'Maneno ya siri hayalingani. Tafadhali hakiki tena.' : 'Passwords do not match. Please verify.');
      return;
    }

    setFpLoading(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: fpEmail.trim().toLowerCase(),
          resetToken: fpResetToken,
          newPassword: fpNewPassword,
          confirmPassword: fpConfirmPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setFpError(data.error || (isSwahili ? 'Imeshindikana kubadilisha neno la siri.' : 'Failed to reset password.'));
        return;
      }

      if (Array.isArray(data.updatedAccounts) && data.updatedAccounts.length > 0) {
        setFpAccounts(data.updatedAccounts);
      }
      setFpResetToken('');
      setFpOtp('');
      setFpStep('SUCCESS');
    } catch {
      setFpError(isSwahili ? 'Tatizo la mtandao wakati wa kuhifadhi neno la siri.' : 'Network error while saving new password.');
    } finally {
      setFpLoading(false);
    }
  };
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col font-sans selection:bg-[#007AFF] selection:text-white">
      
      {/* =========================================================================
          TOP NAV BAR (Nexus POS Brand colors: Royal Blue #007AFF & Slate)
      ========================================================================= */}
      <header className="w-full bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 px-4 sm:px-8 py-3.5 flex items-center justify-between z-30 shrink-0">
        
        {/* Brand Logo & Back to Landing */}
        <div className="flex items-center space-x-3 sm:space-x-4">
          {onBackToLanding && (
            <button
              type="button"
              onClick={onBackToLanding}
              className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white flex items-center gap-1.5 p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title={isSwahili ? 'Rudi kwenye tovuti ya Nexus' : 'Back to Nexus Website'}
            >
              <ArrowLeft className="w-4 h-4 text-[#007AFF]" />
              <span className="hidden sm:inline">{isSwahili ? 'Tovuti Kuu' : 'Home'}</span>
            </button>
          )}

          <div className="flex items-center space-x-3">
            {/* System Royal Blue Brand Icon with Sparkle */}
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-[#007AFF] via-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-blue-500/25">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div>
              <span className="text-base sm:text-lg font-black tracking-tight text-slate-900 dark:text-white block leading-tight">
                NEXUS <span className="text-[#007AFF]">POS</span>
              </span>
              <span className="text-[10px] text-slate-400 dark:text-slate-500 font-bold uppercase tracking-wider block leading-none">
                Smart Business Cloud
              </span>
            </div>
          </div>
        </div>

        {/* Right Controls: Offline badge, Mode Toggle pill & Language Selector */}
        <div className="flex items-center space-x-3">
          {!isOnline && (
            <div
              className="flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
              title={isSwahili ? 'Akaunti zilizowahi kuingia zinaweza kufanya kazi offline' : 'Previously signed-in accounts work offline'}
            >
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">{isSwahili ? 'Offline (Hifadhi ya Ndani)' : 'Offline Mode'}</span>
              <span className="sm:hidden">Offline</span>
            </div>
          )}
          
          <PWAInstallButton language={settings?.language || 'sw'} variant="header" />

          <div className="hidden sm:flex items-center bg-slate-100 dark:bg-slate-800 rounded-xl p-1 border border-slate-200/80 dark:border-slate-700">
            <button
              type="button"
              onClick={() => { setError(''); setAuthMode('LOGIN'); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                authMode === 'LOGIN'
                  ? 'bg-white dark:bg-slate-900 text-[#007AFF] shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {isSwahili ? 'Ingia (Login)' : 'Sign In'}
            </button>
            <button
              type="button"
              onClick={() => { setError(''); setAuthMode('REGISTER'); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                authMode === 'REGISTER'
                  ? 'bg-[#007AFF] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {isSwahili ? 'Sajili Biashara' : 'Register Free'}
            </button>
          </div>

          {/* Language Selector Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsLangMenuOpen(!isLangMenuOpen)}
              className="flex items-center space-x-2 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 transition-all shadow-xs"
            >
              <span className="text-sm">{isSwahili ? '🇹🇿' : '🇬🇧'}</span>
              <span className="uppercase">{settings?.language || 'en'}</span>
              <span className="text-[10px] text-slate-400">▼</span>
            </button>

            {isLangMenuOpen && (
              <div className="absolute right-0 mt-2 w-36 bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 p-1.5 z-50 animate-in fade-in zoom-in-95">
                <button
                  type="button"
                  onClick={() => handleLanguageChange('sw')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold text-left transition-colors ${
                    isSwahili ? 'bg-blue-50 text-[#007AFF] dark:bg-blue-950/50 dark:text-blue-300 font-bold' : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <div className="flex items-center space-x-2">
                    <span>🇹🇿</span>
                    <span>Kiswahili</span>
                  </div>
                  {isSwahili && <Check className="w-3.5 h-3.5 text-[#007AFF]" />}
                </button>
                <button
                  type="button"
                  onClick={() => handleLanguageChange('en')}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold text-left transition-colors ${
                    !isSwahili ? 'bg-blue-50 text-[#007AFF] dark:bg-blue-950/50 dark:text-blue-300 font-bold' : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <div className="flex items-center space-x-2">
                    <span>🇬🇧</span>
                    <span>English</span>
                  </div>
                  {!isSwahili && <Check className="w-3.5 h-3.5 text-[#007AFF]" />}
                </button>
              </div>
            )}
          </div>

        </div>

      </header>

      {/* =========================================================================
          MAIN BODY: SPLIT SCREEN (System brand colors: #007AFF Royal Blue & Slate)
      ========================================================================= */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 min-h-0">
        
        {/* =======================================================================
            LEFT COLUMN: Modern Auth Container (Welcome Back / Register)
        ======================================================================= */}
        <div className="flex flex-col justify-center items-center p-5 sm:p-8 lg:p-12 bg-slate-50/70 dark:bg-slate-950 overflow-y-auto">
          <div className="w-full max-w-lg mx-auto">
            
            {/* Business Selection Mode (Master Admin & multi-business accounts) */}
            {isSelectingBusiness ? (
              <div className="space-y-5 animate-in fade-in duration-300">
                <div className="text-center">
                  <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-[#007AFF] flex items-center justify-center mx-auto mb-3 shadow-xs">
                    <Building2 className="w-6 h-6" />
                  </div>
                  <h2 className="text-2xl font-black text-slate-900 dark:text-white">
                    {isSwahili ? 'Chagua Aina ya Biashara' : 'Select Business Type'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {isSwahili
                      ? 'Chagua mfumo wa biashara unaotaka kuingia nao sasa:'
                      : 'Choose the business system you want to sign into:'}
                  </p>
                </div>

                <div className="space-y-2.5 max-h-[60vh] overflow-y-auto pr-1">
                  {allowedBusinesses.map(bus => {
                    const meta = ALL_SYSTEM_BUSINESS_TYPES.find(b => b.id === bus);
                    const IconComp = meta?.icon || Building2;
                    const isLaunching = selectingBusinessType === bus;
                    return (
                      <button
                        key={bus}
                        type="button"
                        disabled={selectingBusinessType !== null}
                        onClick={() => handleSelectBusiness(bus)}
                        className={`w-full text-left p-4 rounded-2xl border bg-white dark:bg-slate-900 hover:border-[#007AFF] hover:bg-blue-50/40 dark:hover:bg-slate-800/80 flex items-center justify-between group transition-all shadow-xs cursor-pointer disabled:opacity-60 ${
                          isLaunching ? 'border-[#007AFF] ring-2 ring-[#007AFF]/20' : 'border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex items-center space-x-3.5 min-w-0 pr-2">
                          <div className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${meta?.bgLight || 'bg-blue-50 dark:bg-blue-950/40 border-blue-200'} ${meta?.color || 'text-[#007AFF]'}`}>
                            <IconComp className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <p className="font-bold text-sm text-slate-900 dark:text-white group-hover:text-[#007AFF] transition-colors truncate">
                              {meta ? (isSwahili ? meta.nameSw : meta.nameEn) : bus}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                              {meta ? (isSwahili ? meta.descSw : meta.descEn) : (isSwahili ? 'Bofya kufungua mfumo huu' : 'Click to launch this business type')}
                            </p>
                          </div>
                        </div>
                        {isLaunching ? (
                          <Loader2 className="w-5 h-5 text-[#007AFF] animate-spin shrink-0" />
                        ) : (
                          <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-[#007AFF] group-hover:translate-x-1 transition-all shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {error && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 text-xs text-rose-600 font-semibold text-center">
                    {error}
                  </div>
                )}

                <button
                  type="button"
                  disabled={selectingBusinessType !== null}
                  onClick={() => {
                    setIsSelectingBusiness(false);
                    setAllowedBusinesses([]);
                    setSelectedTenantId('');
                    setPendingGoogleIdToken(null);
                    setError('');
                  }}
                  className="w-full py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>{isSwahili ? 'Rudi Nyuma' : 'Back to Sign In'}</span>
                </button>
              </div>
            ) : isSelectingTenant ? (
              <div className="space-y-6 animate-in fade-in duration-300">
                <div className="text-center">
                  <h2 className="text-2xl font-black text-slate-900 dark:text-white">
                    {isSwahili ? 'Chagua Biashara Yako' : 'Select Your Business'}
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    {isSwahili
                      ? 'Zaidi ya biashara moja inatumia jina hili la mtumiaji. Chagua akaunti unayotaka kuingia:'
                      : 'Multiple independent businesses match this username. Choose your business account:'}
                  </p>
                </div>

                <div className="space-y-3">
                  {tenantMatches.map((match) => (
                    <button
                      key={`${match.tenantId}-${match.businessType}-${match.username}`}
                      type="button"
                      onClick={() => handleSelectTenant(match.tenantId)}
                      className="w-full text-left p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-[#007AFF] hover:bg-blue-50/40 dark:hover:bg-slate-800/80 flex items-center justify-between group transition-all shadow-xs"
                    >
                      <div className="flex items-center space-x-3">
                        <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-[#007AFF] flex items-center justify-center font-bold">
                          <Building2 className="w-5 h-5" />
                        </div>
                        <div>
                          <p className="font-bold text-slate-900 dark:text-white group-hover:text-[#007AFF] transition-colors">
                            {match.businessName}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {match.ownerName} • <span className="font-mono">{match.businessType}</span> • <span className="font-mono text-[10px] text-blue-600 dark:text-blue-400">{match.tenantId}</span>
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-[#007AFF] group-hover:translate-x-1 transition-all" />
                    </button>
                  ))}
                </div>

                {error && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 text-xs text-rose-600 font-semibold text-center">
                    {error}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setIsSelectingTenant(false);
                    setTenantMatches([]);
                    setPendingGoogleIdToken(null);
                    setError('');
                  }}
                  className="w-full py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center justify-center gap-2"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>{isSwahili ? 'Rudi Nyuma' : 'Back to Sign In'}</span>
                </button>
              </div>
            ) : isChangingPassword ? (
              /* Forced Password Change Form */
              <div className="space-y-6 animate-in fade-in duration-300">
                <div className="text-center">
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-500 flex items-center justify-center mx-auto mb-3">
                    <Lock className="w-6 h-6" />
                  </div>
                  <h2 className="text-2xl font-black text-slate-900 dark:text-white">
                    {isSwahili ? 'Weka Neno la Siri Jipya' : 'Set New Secure Password'}
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    {isSwahili ? 'Kwa usalama wa akaunti yako, badilisha neno la siri kwanza.' : 'Please update your temporary password to continue.'}
                  </p>
                </div>

                <form onSubmit={handlePasswordChange} className="space-y-4">
                  <div className="relative">
                    <input
                      type="password"
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder={isSwahili ? 'Neno la siri jipya' : 'New password'}
                      className="w-full px-4 py-3.5 rounded-xl border border-[#007AFF] focus:border-blue-700 focus:ring-2 focus:ring-[#007AFF]/20 text-slate-900 dark:text-white bg-white dark:bg-slate-900 text-sm outline-none"
                    />
                  </div>

                  <div className="relative">
                    <input
                      type="password"
                      required
                      minLength={PASSWORD_MIN_LENGTH}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder={isSwahili ? 'Thibitisha neno la siri' : 'Confirm new password'}
                      className="w-full px-4 py-3.5 rounded-xl border border-[#007AFF] focus:border-blue-700 focus:ring-2 focus:ring-[#007AFF]/20 text-slate-900 dark:text-white bg-white dark:bg-slate-900 text-sm outline-none"
                    />
                  </div>

                  <PasswordRequirements password={newPassword} language={isSwahili ? 'sw' : 'en'} />

                  {error && (
                    <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 text-xs text-rose-600 font-semibold text-center">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    className="w-full py-3.5 px-4 rounded-xl bg-[#007AFF] hover:bg-blue-600 text-white font-bold text-sm shadow-md shadow-blue-500/25 transition-all active:scale-[0.98]"
                  >
                    {isSwahili ? 'Hifadhi & Ingia' : 'Update & Continue'}
                  </button>
                </form>
              </div>
            ) : authMode === 'LOGIN' ? (
              /* ===============================================================
                 MODE 1: LOGIN FORM (System Royal Blue #007AFF & Clean Slate)
              =============================================================== */
              <div>
                
                {/* Header Titles */}
                <div className="mb-7">
                  <h1 className="text-3xl sm:text-4xl font-black text-slate-900 dark:text-white tracking-tight">
                    {isSwahili ? 'Karibu tena' : 'Welcome back'}
                  </h1>
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-2 font-medium">
                    {isSwahili ? 'Ingia kwenye akaunti yako ili kuendelea' : 'Sign in to your account to continue'}
                  </p>
                </div>

                {/* Form Card */}
                <div className="rounded-[2.2rem] border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-xl shadow-slate-200/60 dark:shadow-none relative">
                  
                  <form onSubmit={handleLoginSubmit} className="space-y-6">
                    
                    {/* Username Input with Outlined / Floating Label using system #007AFF color */}
                    <div className="relative">
                      <label className="text-xs font-bold text-[#007AFF] absolute -top-2.5 left-4 bg-white dark:bg-slate-900 px-1.5 z-10">
                        {isSwahili ? 'Jina la Mtumiaji (Username)' : 'Username'}
                      </label>
                      <input
                        type="text"
                        required
                        autoFocus
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="admin"
                        className="w-full px-4 py-3.5 rounded-xl border-2 border-[#007AFF] dark:border-blue-500 focus:border-blue-700 focus:ring-2 focus:ring-[#007AFF]/20 text-slate-900 dark:text-white bg-transparent text-sm outline-none transition-all font-semibold"
                      />
                    </div>

                    {/* Password Input with Floating Label and Eye Toggle */}
                    <div className="relative">
                      <label className="text-xs font-bold text-slate-500 dark:text-slate-400 absolute -top-2.5 left-4 bg-white dark:bg-slate-900 px-1.5 z-10">
                        {isSwahili ? 'Neno la Siri (Password)' : 'Password'}
                      </label>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full px-4 pr-12 py-3.5 rounded-xl border border-slate-300 dark:border-slate-700 focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/20 text-slate-900 dark:text-white bg-transparent text-sm outline-none transition-all font-medium"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#007AFF] p-1 transition-colors"
                        title={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    {/* Error Box */}
                    {error && (
                      <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 text-xs font-semibold space-y-2">
                        <div className="flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{error}</span>
                        </div>
                        {unmatchedGoogleAccount && (
                          <button
                            type="button"
                            onClick={() => {
                              setRegEmail(unmatchedGoogleAccount.email);
                              if (unmatchedGoogleAccount.name && !regOwnerName) {
                                setRegOwnerName(unmatchedGoogleAccount.name);
                              }
                              setUnmatchedGoogleAccount(null);
                              setError('');
                              setAuthMode('REGISTER');
                            }}
                            className="w-full py-2 px-3 rounded-lg bg-[#007AFF] hover:bg-blue-600 text-white text-xs font-bold transition-colors cursor-pointer"
                          >
                            {isSwahili
                              ? `Sajili Biashara Mpya na ${unmatchedGoogleAccount.email}`
                              : `Register a Business with ${unmatchedGoogleAccount.email}`}
                          </button>
                        )}
                      </div>
                    )}

                    {/* Submit Button -> Login (Nexus POS Royal Blue #007AFF) */}
                    <button
                      type="submit"
                      disabled={isGoogleSigningIn}
                      className="w-full py-3.5 px-4 rounded-xl bg-[#007AFF] hover:bg-blue-600 text-white font-bold text-sm shadow-md shadow-blue-500/25 flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-60 cursor-pointer"
                    >
                      <ArrowRight className="w-4 h-4" />
                      <span>{isSwahili ? 'Ingia' : 'Login'}</span>
                    </button>

                    {/* Divider */}
                    <div className="relative flex items-center py-0.5">
                      <div className="flex-grow border-t border-slate-200 dark:border-slate-700" />
                      <span className="shrink-0 mx-3 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                        {isSwahili ? 'au Mmiliki wa Biashara' : 'or Business Owner'}
                      </span>
                      <div className="flex-grow border-t border-slate-200 dark:border-slate-700" />
                    </div>

                    {/* Official-style Sign in with Google Button for Business Owners */}
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={handleGoogleOwnerLogin}
                        disabled={isGoogleSigningIn}
                        className="w-full py-3 px-4 rounded-xl bg-white hover:bg-slate-50 active:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-[#1F1F1F] dark:text-white border border-slate-300 dark:border-slate-600 shadow-xs font-semibold text-sm flex items-center justify-center gap-3 transition-all disabled:opacity-60 cursor-pointer"
                      >
                        {isGoogleSigningIn ? (
                          <Loader2 className="w-5 h-5 animate-spin text-[#4285F4]" />
                        ) : (
                          <svg
                            version="1.1"
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 48 48"
                            className="w-5 h-5 block shrink-0"
                          >
                            <path
                              fill="#EA4335"
                              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                            />
                            <path
                              fill="#4285F4"
                              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                            />
                            <path
                              fill="#FBBC05"
                              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                            />
                            <path
                              fill="#34A853"
                              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                            />
                            <path fill="none" d="M0 0h48v48H0z" />
                          </svg>
                        )}
                        <span>
                          {isGoogleSigningIn
                            ? isSwahili
                              ? 'Inathibitisha akaunti ya Google...'
                              : 'Signing in with Google...'
                            : isSwahili
                              ? 'Ingia na Google (Sign in with Google)'
                              : 'Sign in with Google'}
                        </span>
                      </button>

                      {typeof window !== 'undefined' && window.self === window.top && (
                        <div className="text-center">
                          <button
                            type="button"
                            onClick={handleGoogleOwnerLoginRedirect}
                            disabled={isGoogleSigningIn}
                            className="text-[11px] font-semibold text-slate-500 hover:text-[#007AFF] dark:text-slate-400 hover:underline transition-colors disabled:opacity-60 cursor-pointer"
                          >
                            {isSwahili
                              ? 'Pop-up imezuiwa? Ingia na Google bila Pop-up (Redirect)'
                              : 'Pop-up blocked? Sign in with Google (Redirect)'}
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Forgot Password Link */}
                    <div className="text-center pt-1">
                      <button
                        type="button"
                        onClick={openForgotPassword}
                        className="text-xs text-[#007AFF] hover:text-blue-700 font-semibold hover:underline transition-colors cursor-pointer"
                      >
                        {isSwahili ? 'Umesahau neno la siri?' : 'Forgot password?'}
                      </button>
                    </div>

                  </form>
                </div>

                {/* Bottom Register Prompt */}
                <div className="text-center mt-7">
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                    {isSwahili ? 'Huna akaunti ya biashara?' : "Don't have an account?"}{' '}
                    <button
                      type="button"
                      onClick={() => { setError(''); setAuthMode('REGISTER'); }}
                      className="text-[#007AFF] hover:text-blue-700 font-bold hover:underline ml-1 cursor-pointer"
                    >
                      {isSwahili ? 'Jisajili bure' : 'Register for free'}
                    </button>
                  </p>
                </div>
              </div>
            ) : authMode === 'FORGOT_PASSWORD' ? (
              /* ===============================================================
                 MODE 3: FORGOT PASSWORD (BUSINESS OWNER EMAIL OTP RESET)
              =============================================================== */
              <div className="animate-in fade-in duration-300">
                <div className="mb-6">
                  <button
                    type="button"
                    onClick={() => { setFpError(''); setFpInfo(''); setAuthMode('LOGIN'); }}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-[#007AFF] mb-4 transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>{isSwahili ? 'Rudi kwenye Ingia (Login)' : 'Back to Sign In'}</span>
                  </button>
                  <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight">
                    {isSwahili ? 'Rejesha Neno la Siri' : 'Reset Your Password'}
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1.5 font-medium">
                    {isSwahili
                      ? 'Weka barua pepe (email) uliyojisajilia kama mmiliki wa biashara ili kupokea namba ya OTP.'
                      : 'Enter the email address you registered your business with to receive a 6-digit OTP code.'}
                  </p>
                </div>

                {/* 3-Step Progress Indicator */}
                {fpStep !== 'SUCCESS' && (
                  <div className="grid grid-cols-3 gap-2 mb-5">
                    {[
                      { id: 'EMAIL', num: 1, label: isSwahili ? 'Barua Pepe' : 'Email' },
                      { id: 'OTP', num: 2, label: isSwahili ? 'Thibitisha OTP' : 'Verify OTP' },
                      { id: 'NEW_PASSWORD', num: 3, label: isSwahili ? 'Neno Jipya' : 'New Password' },
                    ].map((st) => {
                      const stepOrder = { EMAIL: 1, OTP: 2, NEW_PASSWORD: 3 };
                      const currentOrd = stepOrder[fpStep];
                      const isDone = currentOrd > st.num;
                      const isActive = currentOrd === st.num;
                      return (
                        <div
                          key={st.id}
                          className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition-all ${
                            isActive
                              ? 'bg-blue-50 dark:bg-blue-950/50 border-[#007AFF] text-[#007AFF]'
                              : isDone
                                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50 text-emerald-700 dark:text-emerald-400'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-400'
                          }`}
                        >
                          <span
                            className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black shrink-0 ${
                              isActive
                                ? 'bg-[#007AFF] text-white'
                                : isDone
                                  ? 'bg-emerald-500 text-white'
                                  : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                            }`}
                          >
                            {isDone ? <Check className="w-3 h-3" /> : st.num}
                          </span>
                          <span className="truncate">{st.label}</span>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="rounded-[2.2rem] border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-xl shadow-slate-200/60 dark:shadow-none">
                  {fpStep === 'EMAIL' && (
                    <form onSubmit={handleRequestOtp} className="space-y-5">
                      <div className="relative">
                        <label className="text-xs font-bold text-[#007AFF] absolute -top-2.5 left-4 bg-white dark:bg-slate-900 px-1.5 z-10">
                          {isSwahili ? 'Barua Pepe ya Mmiliki (Email)' : 'Registered Owner Email'}
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                          <input
                            type="email"
                            required
                            autoFocus
                            value={fpEmail}
                            onChange={(e) => setFpEmail(e.target.value)}
                            placeholder="mfano@biashara.co.tz"
                            className="w-full pl-11 pr-4 py-3.5 rounded-xl border-2 border-[#007AFF] dark:border-blue-500 focus:border-blue-700 focus:ring-2 focus:ring-[#007AFF]/20 text-slate-900 dark:text-white bg-transparent text-sm outline-none transition-all font-semibold"
                          />
                        </div>
                      </div>

                      {fpError && (
                        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 text-xs font-semibold flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{fpError}</span>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={fpLoading}
                        className="w-full py-3.5 px-4 rounded-xl bg-[#007AFF] hover:bg-blue-600 disabled:opacity-60 text-white font-bold text-sm shadow-md shadow-blue-500/25 flex items-center justify-center gap-2 transition-all active:scale-[0.98] cursor-pointer"
                      >
                        {fpLoading ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>{isSwahili ? 'Inatuma OTP...' : 'Sending OTP...'}</span>
                          </>
                        ) : (
                          <>
                            <Mail className="w-4 h-4" />
                            <span>{isSwahili ? 'Tuma OTP kwenye Email' : 'Send OTP to Email'}</span>
                          </>
                        )}
                      </button>
                    </form>
                  )}

                  {fpStep === 'OTP' && (
                    <form onSubmit={handleVerifyOtp} className="space-y-5">
                      <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/50 text-xs text-blue-800 dark:text-blue-200 flex items-start gap-2.5">
                        <ShieldCheck className="w-4 h-4 text-[#007AFF] shrink-0 mt-0.5" />
                        <div>
                          <p className="font-bold">
                            {isSwahili ? 'Angalia Barua Pepe Yako (Inbox au Spam)' : 'Check Your Email (Inbox or Spam)'}
                          </p>
                          <p className="mt-0.5 text-blue-700/90 dark:text-blue-300/90">
                            {fpInfo ||
                              (isSwahili
                                ? `Tumetuma namba ya OTP yenye tarakimu 6 kwenda ${fpMaskedEmail}. Inaisha muda baada ya dakika 10.`
                                : `We sent a 6-digit OTP code to ${fpMaskedEmail}. It expires in 10 minutes.`)}
                          </p>
                        </div>
                      </div>

                      <div className="relative">
                        <label className="text-xs font-bold text-[#007AFF] absolute -top-2.5 left-4 bg-white dark:bg-slate-900 px-1.5 z-10">
                          {isSwahili ? 'Ingiza Namba ya OTP (Tarakimu 6)' : 'Enter 6-Digit OTP Code'}
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]{6}"
                          maxLength={6}
                          required
                          autoFocus
                          value={fpOtp}
                          onChange={(e) => setFpOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="000000"
                          className="w-full px-4 py-4 rounded-xl border-2 border-[#007AFF] dark:border-blue-500 focus:border-blue-700 focus:ring-2 focus:ring-[#007AFF]/20 text-slate-900 dark:text-white bg-transparent text-2xl font-mono font-black tracking-[0.5em] text-center outline-none transition-all"
                        />
                      </div>

                      {fpError && (
                        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 text-xs font-semibold flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{fpError}</span>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={fpLoading || fpOtp.length !== 6}
                        className="w-full py-3.5 px-4 rounded-xl bg-[#007AFF] hover:bg-blue-600 disabled:opacity-60 text-white font-bold text-sm shadow-md shadow-blue-500/25 flex items-center justify-center gap-2 transition-all active:scale-[0.98] cursor-pointer"
                      >
                        {fpLoading ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>{isSwahili ? 'Inathibitisha...' : 'Verifying...'}</span>
                          </>
                        ) : (
                          <>
                            <ShieldCheck className="w-4 h-4" />
                            <span>{isSwahili ? 'Thibitisha OTP' : 'Verify OTP'}</span>
                          </>
                        )}
                      </button>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                        <button
                          type="button"
                          onClick={() => { setFpError(''); setFpStep('EMAIL'); }}
                          className="text-slate-500 hover:text-slate-800 dark:hover:text-white font-semibold transition-colors cursor-pointer"
                        >
                          {isSwahili ? 'Badilisha Email' : 'Change Email'}
                        </button>

                        <button
                          type="button"
                          disabled={fpLoading || fpCooldown > 0}
                          onClick={() => handleRequestOtp()}
                          className="inline-flex items-center gap-1.5 text-[#007AFF] hover:text-blue-700 disabled:text-slate-400 font-bold transition-colors cursor-pointer"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${fpLoading ? 'animate-spin' : ''}`} />
                          <span>
                            {fpCooldown > 0
                              ? (isSwahili ? `Tuma tena (${fpCooldown}s)` : `Resend (${fpCooldown}s)`)
                              : (isSwahili ? 'Tuma tena OTP' : 'Resend OTP')}
                          </span>
                        </button>
                      </div>
                    </form>
                  )}

                  {fpStep === 'NEW_PASSWORD' && (
                    <form onSubmit={handleResetPasswordSubmit} className="space-y-5">
                      {fpAccounts.length > 0 && (
                        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-xs text-emerald-800 dark:text-emerald-300">
                          <p className="font-bold flex items-center gap-1.5 mb-1">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span>{isSwahili ? 'OTP Imethibitishwa! Akaunti yako:' : 'OTP Verified! Your account:'}</span>
                          </p>
                          <div className="space-y-1 pl-5">
                            {fpAccounts.map((acc) => (
                              <div key={`${acc.businessType}-${acc.username}`} className="font-semibold">
                                {acc.businessName} <span className="font-mono text-emerald-700 dark:text-emerald-400">(@{acc.username})</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="relative">
                        <label className="text-xs font-bold text-[#007AFF] absolute -top-2.5 left-4 bg-white dark:bg-slate-900 px-1.5 z-10">
                          {isSwahili ? 'Neno la Siri Jipya' : 'New Password'}
                        </label>
                        <input
                          type={fpShowNewPassword ? 'text' : 'password'}
                          required
                          minLength={PASSWORD_MIN_LENGTH}
                          autoFocus
                          value={fpNewPassword}
                          onChange={(e) => setFpNewPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full px-4 pr-12 py-3.5 rounded-xl border-2 border-[#007AFF] dark:border-blue-500 focus:border-blue-700 focus:ring-2 focus:ring-[#007AFF]/20 text-slate-900 dark:text-white bg-transparent text-sm outline-none transition-all font-medium"
                        />
                        <button
                          type="button"
                          onClick={() => setFpShowNewPassword(!fpShowNewPassword)}
                          className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#007AFF] p-1"
                        >
                          {fpShowNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>

                      <div className="relative">
                        <label className="text-xs font-bold text-slate-500 dark:text-slate-400 absolute -top-2.5 left-4 bg-white dark:bg-slate-900 px-1.5 z-10">
                          {isSwahili ? 'Thibitisha Neno la Siri Jipya' : 'Confirm New Password'}
                        </label>
                        <input
                          type={fpShowConfirmPassword ? 'text' : 'password'}
                          required
                          minLength={PASSWORD_MIN_LENGTH}
                          value={fpConfirmPassword}
                          onChange={(e) => setFpConfirmPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full px-4 pr-12 py-3.5 rounded-xl border border-slate-300 dark:border-slate-700 focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/20 text-slate-900 dark:text-white bg-transparent text-sm outline-none transition-all font-medium"
                        />
                        <button
                          type="button"
                          onClick={() => setFpShowConfirmPassword(!fpShowConfirmPassword)}
                          className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#007AFF] p-1"
                        >
                          {fpShowConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>

                      <PasswordRequirements password={fpNewPassword} language={isSwahili ? 'sw' : 'en'} />

                      {fpError && (
                        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 text-xs font-semibold flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{fpError}</span>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={fpLoading}
                        className="w-full py-3.5 px-4 rounded-xl bg-[#007AFF] hover:bg-blue-600 disabled:opacity-60 text-white font-bold text-sm shadow-md shadow-blue-500/25 flex items-center justify-center gap-2 transition-all active:scale-[0.98] cursor-pointer"
                      >
                        {fpLoading ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>{isSwahili ? 'Inahifadhi...' : 'Saving...'}</span>
                          </>
                        ) : (
                          <>
                            <Lock className="w-4 h-4" />
                            <span>{isSwahili ? 'Hifadhi Neno la Siri Jipya' : 'Save New Password'}</span>
                          </>
                        )}
                      </button>
                    </form>
                  )}

                  {fpStep === 'SUCCESS' && (
                    <div className="py-4 text-center space-y-4 animate-in zoom-in-95">
                      <div className="w-16 h-16 rounded-full bg-emerald-500/10 text-emerald-500 flex items-center justify-center mx-auto">
                        <CheckCircle2 className="w-9 h-9" />
                      </div>
                      <div>
                        <h3 className="text-lg font-black text-slate-900 dark:text-white">
                          {isSwahili ? 'Neno la Siri Limebadilishwa!' : 'Password Reset Successful!'}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                          {isSwahili
                            ? 'Akaunti yako iko tayari. Ingia sasa kwa kutumia neno lako la siri jipya.'
                            : 'Your account is ready. Sign in now using your new password.'}
                        </p>
                      </div>

                      {fpAccounts.length > 0 && (
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
                          <span className="text-slate-500 dark:text-slate-400">
                            {isSwahili ? 'Jina la kuingilia (Username): ' : 'Username: '}
                          </span>
                          <span className="font-mono font-bold text-slate-900 dark:text-white">
                            {fpAccounts[0].username}
                          </span>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          if (fpAccounts.length > 0) {
                            setUsername(fpAccounts[0].username);
                          }
                          setPassword('');
                          setError('');
                          setAuthMode('LOGIN');
                        }}
                        className="w-full py-3.5 px-4 rounded-xl bg-[#007AFF] hover:bg-blue-600 text-white font-bold text-sm shadow-md shadow-blue-500/25 flex items-center justify-center gap-2 transition-all cursor-pointer"
                      >
                        <ArrowRight className="w-4 h-4" />
                        <span>{isSwahili ? 'Ingia Sasa' : 'Sign In Now'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* ===============================================================
                 MODE 2: REGISTER FORM WITH ALL 6 SYSTEM BUSINESS TYPES
              =============================================================== */
              <div>
                
                {/* Header Titles */}
                <div className="mb-5">
                  <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight">
                    {isSwahili ? 'Fungua Akaunti ya Biashara' : 'Create your business account'}
                  </h1>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-medium">
                    {isSwahili 
                      ? `Chagua aina ya biashara yako na uanze jaribio la siku ${settings.defaultTrialDays || settings.subscriptionPricing?.trialDurationDays || 14} bure` 
                      : `Choose your business type and start your ${settings.defaultTrialDays || settings.subscriptionPricing?.trialDurationDays || 14}-day free trial`}
                  </p>
                </div>

                {/* Register Form Card */}
                <div className="rounded-[2.2rem] border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-7 shadow-xl shadow-slate-200/60 dark:shadow-none relative">
                  
                  {regSuccess ? (
                    <div className="py-8 text-center space-y-3 animate-in zoom-in-95">
                      <div className="w-14 h-14 rounded-full bg-emerald-500/10 text-emerald-500 flex items-center justify-center mx-auto">
                        <CheckCircle2 className="w-8 h-8" />
                      </div>
                      <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                        {isSwahili ? 'Usajili Umekamilika!' : 'Account Created!'}
                      </h3>
                      <p className="text-xs text-slate-500">
                        {isSwahili ? 'Inakuingiza kwenye mfumo wako wa Nexus POS sasa...' : 'Logging you into your new POS system now...'}
                      </p>
                    </div>
                  ) : regStep === 'OTP' ? (
                    <form onSubmit={handleVerifyRegisterOtpAndCreate} className="space-y-5 animate-in fade-in duration-200">
                      <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/50 text-xs text-blue-800 dark:text-blue-200 flex items-start gap-2.5">
                        <ShieldCheck className="w-4 h-4 text-[#007AFF] shrink-0 mt-0.5" />
                        <div>
                          <p className="font-bold">
                            {isSwahili ? 'Thibitisha Barua Pepe Yako (Angalia Inbox au Spam)' : 'Verify Your Email (Check Inbox or Spam)'}
                          </p>
                          <p className="mt-0.5 text-blue-700/90 dark:text-blue-300/90">
                            {regOtpInfo ||
                              (isSwahili
                                ? `Tumetuma namba ya OTP yenye tarakimu 6 kwenda ${regMaskedEmail || regEmail}. Inaisha muda baada ya dakika 10.`
                                : `We sent a 6-digit OTP code to ${regMaskedEmail || regEmail}. It expires in 10 minutes.`)}
                          </p>
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">
                          {isSwahili ? 'Biashara:' : 'Business:'}
                        </span>
                        <span className="font-bold text-slate-900 dark:text-white truncate">
                          {regBusinessName} <span className="font-mono text-[#007AFF]">(@{regUsername})</span>
                        </span>
                      </div>

                      <div className="relative">
                        <label className="text-xs font-bold text-[#007AFF] absolute -top-2.5 left-4 bg-white dark:bg-slate-900 px-1.5 z-10">
                          {isSwahili ? 'Ingiza Namba ya OTP (Tarakimu 6)' : 'Enter 6-Digit OTP Code'}
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]{6}"
                          maxLength={6}
                          required
                          autoFocus
                          value={regOtp}
                          onChange={(e) => setRegOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="000000"
                          className="w-full px-4 py-4 rounded-xl border-2 border-[#007AFF] dark:border-blue-500 focus:border-blue-700 focus:ring-2 focus:ring-[#007AFF]/20 text-slate-900 dark:text-white bg-transparent text-2xl font-mono font-black tracking-[0.5em] text-center outline-none transition-all"
                        />
                      </div>

                      {error && (
                        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 text-xs font-semibold flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{error}</span>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={isSubmittingReg || regOtp.length !== 6}
                        className="w-full py-3.5 px-4 rounded-xl bg-[#007AFF] hover:bg-blue-600 text-white font-bold text-sm shadow-md shadow-blue-500/25 flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-50 cursor-pointer"
                      >
                        {isSubmittingReg ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>{isSwahili ? 'Inathibitisha & Kufungua Akaunti...' : 'Verifying & Creating Account...'}</span>
                          </>
                        ) : (
                          <>
                            <ShieldCheck className="w-4 h-4" />
                            <span>{isSwahili ? 'Thibitisha OTP & Kamilisha Usajili' : 'Verify OTP & Complete Registration'}</span>
                          </>
                        )}
                      </button>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                        <button
                          type="button"
                          onClick={() => { setError(''); setRegStep('FORM'); }}
                          className="text-slate-500 hover:text-slate-800 dark:hover:text-white font-semibold transition-colors cursor-pointer"
                        >
                          {isSwahili ? '← Hariri Taarifa / Email' : '← Edit Info / Email'}
                        </button>

                        <button
                          type="button"
                          disabled={isSubmittingReg || regOtpCooldown > 0}
                          onClick={() => sendRegistrationOtpRequest()}
                          className="inline-flex items-center gap-1.5 text-[#007AFF] hover:text-blue-700 disabled:text-slate-400 font-bold transition-colors cursor-pointer"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isSubmittingReg ? 'animate-spin' : ''}`} />
                          <span>
                            {regOtpCooldown > 0
                              ? (isSwahili ? `Tuma tena (${regOtpCooldown}s)` : `Resend (${regOtpCooldown}s)`)
                              : (isSwahili ? 'Tuma tena OTP' : 'Resend OTP')}
                          </span>
                        </button>
                      </div>
                    </form>
                  ) : (
                    <form onSubmit={handleRegisterSubmit} className="space-y-4">
                      
                      {/* Business Name */}
                      <div className="relative">
                        <label className="text-[11px] font-bold text-[#007AFF] absolute -top-2.5 left-4 bg-white dark:bg-slate-900 px-1.5 z-10">
                          {isSwahili ? 'Jina la Biashara / Duka Lako' : 'Business Name'} *
                        </label>
                        <input
                          type="text"
                          required
                          value={regBusinessName}
                          onChange={(e) => setRegBusinessName(e.target.value)}
                          placeholder="Mfano: City Supermarket au Express Car Wash"
                          className="w-full px-4 py-3 rounded-xl border-2 border-slate-200 dark:border-slate-700 focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/20 text-slate-900 dark:text-white bg-transparent text-sm outline-none transition-all font-semibold"
                        />
                      </div>

                      {/* Business Location (Used as Default Main Branch Location) */}
                      <div className="relative">
                        <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 absolute -top-2.5 left-4 bg-white dark:bg-slate-900 px-1.5 z-10">
                          {isSwahili ? 'Eneo / Mtaa wa Biashara (Location)' : 'Business Location (Main Branch)'} *
                        </label>
                        <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          required
                          value={regAddress}
                          onChange={(e) => setRegAddress(e.target.value)}
                          placeholder={isSwahili ? 'Mfano: Sinza, Dar es Salaam / Arusha Mjini' : 'e.g. Sinza, Dar es Salaam / Arusha'}
                          className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/20 text-slate-900 dark:text-white bg-transparent text-sm outline-none transition-all font-medium"
                        />
                      </div>

                      {/* ALL 6 SYSTEM BUSINESS TYPES SELECTOR */}
                      <div>
                        <div className="flex items-center justify-between mb-2 px-1">
                          <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                            {isSwahili ? 'Chagua Aina ya Biashara (Zote 6 Zipo)' : 'Select Business Type (All 6 Available)'} *
                          </label>
                          <span className="text-[10px] bg-blue-50 dark:bg-blue-950/50 text-[#007AFF] font-bold px-2 py-0.5 rounded-full">
                            6 Mifumo
                          </span>
                        </div>

                        {/* Grid with all 6 business types */}
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          {ALL_SYSTEM_BUSINESS_TYPES.map(choice => {
                            const isSelected = regBusinessType === choice.id;
                            const IconComponent = choice.icon;
                            return (
                              <button
                                key={choice.id}
                                type="button"
                                onClick={() => setRegBusinessType(choice.id)}
                                className={`p-2.5 rounded-xl border text-left flex flex-col justify-between transition-all relative ${
                                  isSelected 
                                    ? 'border-[#007AFF] bg-blue-50/80 dark:bg-blue-950/60 ring-2 ring-[#007AFF]/40 shadow-sm' 
                                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40'
                                }`}
                              >
                                <div className="flex items-center justify-between mb-1">
                                  <div className={`p-1.5 rounded-lg ${isSelected ? 'bg-[#007AFF] text-white' : 'bg-slate-200/70 dark:bg-slate-700 ' + choice.color}`}>
                                    <IconComponent className="w-3.5 h-3.5" />
                                  </div>
                                  {isSelected && (
                                    <span className="w-2 h-2 rounded-full bg-[#007AFF] animate-ping"></span>
                                  )}
                                </div>
                                <div>
                                  <span className={`text-[11px] font-bold block leading-tight truncate ${isSelected ? 'text-[#007AFF] dark:text-blue-300' : 'text-slate-800 dark:text-slate-200'}`}>
                                    {isSwahili ? choice.nameSw.split('(')[0] : choice.nameEn.split('&')[0]}
                                  </span>
                                  <span className="text-[9px] text-slate-400 block truncate mt-0.5">
                                    {isSwahili ? choice.descSw.split(',')[0] : choice.descEn.split(',')[0]}
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>

                        {/* Live Preview of Modules Enabled for Selected Business Type */}
                        <div className="mt-2.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70">
                          <p className="text-[10px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-1.5">
                            {isSwahili ? 'Moduli zitakazoonekana kwenye akaunti yako:' : 'Modules enabled for this business:'}
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {getBusinessModulePreviewLabels(regBusinessType, isSwahili ? 'sw' : 'en').map((modLabel) => (
                              <span
                                key={modLabel}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold text-slate-700 dark:text-slate-200"
                              >
                                <Check className="w-2.5 h-2.5 text-emerald-500 shrink-0" />
                                {modLabel}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Owner / Manager Name & Phone */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="relative">
                          <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 absolute -top-2.5 left-4 bg-white dark:bg-slate-900 px-1.5 z-10">
                            {isSwahili ? 'Msimamizi / Mmiliki' : 'Manager Name'}
                          </label>
                          <input
                            type="text"
                            value={regOwnerName}
                            onChange={(e) => setRegOwnerName(e.target.value)}
                            placeholder="Amina Juma"
                            className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/20 text-slate-900 dark:text-white bg-transparent text-sm outline-none transition-all font-medium"
                          />
                        </div>

                        <div className="relative">
                          <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 absolute -top-2.5 left-4 bg-white dark:bg-slate-900 px-1.5 z-10">
                            {isSwahili ? 'Namba ya Simu' : 'Phone Number'} *
                          </label>
                          <input
                            type="tel"
                            required
                            value={regPhone}
                            onChange={(e) => setRegPhone(e.target.value)}
                            placeholder="0754XXXXXX"
                            className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/20 text-slate-900 dark:text-white bg-transparent text-sm outline-none transition-all font-medium font-mono"
                          />
                        </div>
                      </div>

                      {/* Email & Username */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="relative">
                          <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 absolute -top-2.5 left-4 bg-white dark:bg-slate-900 px-1.5 z-10">
                            {isSwahili ? 'Barua Pepe (Email Address)' : 'Email Address'} *
                          </label>
                          <input
                            type="email"
                            required
                            value={regEmail}
                            onChange={(e) => setRegEmail(e.target.value)}
                            placeholder="amina@biashara.co.tz"
                            className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/20 text-slate-900 dark:text-white bg-transparent text-sm outline-none transition-all font-medium"
                          />
                        </div>

                        <div className="relative">
                          <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 absolute -top-2.5 left-4 bg-white dark:bg-slate-900 px-1.5 z-10">
                            {isSwahili ? 'Jina la Kuingilia' : 'Username'} *
                          </label>
                          <input
                            type="text"
                            required
                            value={regUsername}
                            onChange={(e) => setRegUsername(e.target.value.toLowerCase().replace(/\s+/g, ''))}
                            placeholder="amina_pos"
                            className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/20 text-slate-900 dark:text-white bg-transparent text-sm outline-none transition-all font-medium font-mono"
                          />
                        </div>
                      </div>

                      {/* Password & Confirm Password */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="relative">
                          <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 absolute -top-2.5 left-4 bg-white dark:bg-slate-900 px-1.5 z-10">
                            {isSwahili ? 'Neno la Siri' : 'Password'} *
                          </label>
                          <input
                            type={regShowPassword ? 'text' : 'password'}
                            required
                            value={regPassword}
                            onChange={(e) => setRegPassword(e.target.value)}
                            placeholder="••••••••"
                            className="w-full px-4 pr-10 py-3 rounded-xl border border-slate-200 dark:border-slate-700 focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/20 text-slate-900 dark:text-white bg-transparent text-sm outline-none transition-all font-medium"
                          />
                          <button
                            type="button"
                            onClick={() => setRegShowPassword(!regShowPassword)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#007AFF] p-1"
                            title={regShowPassword ? 'Ficha neno la siri' : 'Onyesha neno la siri'}
                          >
                            {regShowPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>

                        <div className="relative">
                          <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 absolute -top-2.5 left-4 bg-white dark:bg-slate-900 px-1.5 z-10">
                            {isSwahili ? 'Thibitisha Neno la Siri' : 'Confirm Password'} *
                          </label>
                          <input
                            type={regShowConfirmPassword ? 'text' : 'password'}
                            required
                            value={regConfirmPassword}
                            onChange={(e) => setRegConfirmPassword(e.target.value)}
                            placeholder="••••••••"
                            className="w-full px-4 pr-10 py-3 rounded-xl border border-slate-200 dark:border-slate-700 focus:border-[#007AFF] focus:ring-2 focus:ring-[#007AFF]/20 text-slate-900 dark:text-white bg-transparent text-sm outline-none transition-all font-medium"
                          />
                          <button
                            type="button"
                            onClick={() => setRegShowConfirmPassword(!regShowConfirmPassword)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#007AFF] p-1"
                            title={regShowConfirmPassword ? 'Ficha neno la siri' : 'Onyesha neno la siri'}
                          >
                            {regShowConfirmPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>

                      <PasswordRequirements password={regPassword} language={isSwahili ? 'sw' : 'en'} />

                      {/* Error Box */}
                      {error && (
                        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 text-xs font-semibold flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          <span>{error}</span>
                        </div>
                      )}

                      {/* Submit Register Button -> Sends Email OTP or registers directly depending on Vendor toggle */}
                      <button
                        type="submit"
                        disabled={isSubmittingReg}
                        className="w-full py-3.5 px-4 rounded-xl bg-[#007AFF] hover:bg-blue-600 text-white font-bold text-sm shadow-md shadow-blue-500/25 flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-50 cursor-pointer"
                      >
                        {isSubmittingReg ? (
                          <span className="flex items-center gap-2">
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>
                              {requireRegistrationOtp
                                ? (isSwahili ? 'Inatuma OTP kwenye Email...' : 'Sending Email OTP...')
                                : (isSwahili ? 'Inafungua Akaunti Yako...' : 'Creating Your Account...')}
                            </span>
                          </span>
                        ) : requireRegistrationOtp ? (
                          <>
                            <Mail className="w-4 h-4" />
                            <span>{isSwahili ? 'Endelea — Tuma OTP kwenye Email' : 'Continue — Send Email OTP'}</span>
                          </>
                        ) : (
                          <>
                            <ShieldCheck className="w-4 h-4" />
                            <span>{isSwahili ? 'Kamilisha Usajili (Bila OTP)' : 'Complete Registration'}</span>
                          </>
                        )}
                      </button>

                    </form>
                  )}
                </div>

                {/* Bottom Back to Login Prompt */}
                <div className="text-center mt-6">
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                    {isSwahili ? 'Una akaunti tayari?' : 'Already have an account?'}{' '}
                    <button
                      type="button"
                      onClick={() => { setError(''); setAuthMode('LOGIN'); }}
                      className="text-[#007AFF] hover:text-blue-700 font-bold hover:underline ml-1 cursor-pointer"
                    >
                      {isSwahili ? 'Ingia hapa' : 'Sign in here'}
                    </button>
                  </p>
                </div>

              </div>
            )}

          </div>
        </div>

        {/* =======================================================================
            RIGHT COLUMN: Showcase Panel with Woman Using Nexus POS Photo
            (System Brand Palette: Deep Slate #0F172A with Royal Blue Radial Glow)
        ======================================================================= */}
        <div className="hidden lg:flex flex-col justify-center items-center bg-[#0F172A] text-white relative overflow-hidden p-8 xl:p-12 border-l border-slate-800 select-none">
          
          {/* Concentric Circle Background Graphics using system blue/indigo hues */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="w-[360px] h-[360px] rounded-full border border-blue-500/20"></div>
            <div className="w-[540px] h-[540px] rounded-full border border-blue-500/15"></div>
            <div className="w-[720px] h-[720px] rounded-full border border-blue-500/10"></div>
            <div className="w-[900px] h-[900px] rounded-full border border-blue-500/5"></div>
            {/* Ambient System Blue Radial Glow */}
            <div className="w-96 h-96 bg-[#007AFF]/15 rounded-full blur-3xl absolute"></div>
          </div>

          <div className="relative z-10 w-full max-w-lg flex flex-col items-center">
            
            {/* Woman using Nexus POS Photo Card */}
            <div className="relative group">
              
              {/* Outer Decorative Glow Ring in system blue */}
              <div className="absolute -inset-1.5 bg-gradient-to-r from-[#007AFF] to-indigo-600 rounded-[2.5rem] blur-xl opacity-60 group-hover:opacity-90 transition duration-500"></div>

              {/* The Image Container */}
              <div className="relative rounded-[2.5rem] overflow-hidden border-2 border-blue-400/30 shadow-2xl bg-slate-900/90 backdrop-blur-sm max-w-md w-full aspect-square">
                <img
                  src="/images/woman_using_nexus_pos.jpg"
                  alt="Mdada anayetumia Nexus POS"
                  className="w-full h-full object-cover transform group-hover:scale-105 transition-transform duration-700"
                  loading="eager"
                />

                {/* Subtle top & bottom dark vignettes for contrast */}
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-transparent to-slate-950/30 pointer-events-none"></div>

                {/* Floating Badge Overlay 1: Store & POS Tag */}
                <div className="absolute top-4 left-4 bg-slate-900/90 backdrop-blur-md border border-white/15 px-3 py-1.5 rounded-full text-[11px] font-bold text-white flex items-center gap-1.5 shadow-lg">
                  <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></div>
                  <span>Nexus POS Terminal Live</span>
                </div>

                {/* Floating Badge Overlay 2: Real-time Stats */}
                <div className="absolute bottom-4 right-4 bg-slate-900/90 backdrop-blur-md border border-blue-500/30 px-3.5 py-2 rounded-2xl text-right shadow-xl">
                  <span className="text-[10px] text-blue-300 font-bold block uppercase tracking-wider">
                    {isSwahili ? 'Mauzo ya Haraka' : 'Fast Checkout'}
                  </span>
                  <span className="text-xs font-black text-white">
                    {isSwahili ? 'Risiti, Stoo & Simu' : 'Thermal Receipt & SMS'}
                  </span>
                </div>

              </div>
            </div>

            {/* Headline */}
            <h2 className="text-2xl xl:text-3xl font-extrabold text-white text-center mt-7 tracking-tight max-w-md">
              {isSwahili ? 'Simamia biashara yako kwa urahisi zaidi' : 'Manage your business smarter'}
            </h2>

            {/* Subtitle description */}
            <p className="text-xs xl:text-sm text-blue-100/75 text-center max-w-md mt-2.5 leading-relaxed">
              {isSwahili 
                ? 'Kila biashara ina mtindo wake. Nexus POS inakupa mifumo mahususi ya kurahisisha mauzo, stoo na ripoti za faida kwa maduka, gereji za car wash, famasi, migahawa, stationery na mikopo.' 
                : 'Every business operates differently. Nexus POS provides specialized systems designed to simplify different types of business operations.'}
            </p>

            {/* Trust Badges */}
            <div className="flex items-center gap-5 mt-6 pt-5 border-t border-slate-800 text-xs text-blue-200/70">
              <span className="flex items-center gap-1.5">
                <Check className="w-4 h-4 text-[#007AFF]" />
                <span>{isSwahili ? 'Inafanya kazi bila intaneti' : 'Offline Ready'}</span>
              </span>
              <span className="flex items-center gap-1.5">
                <Check className="w-4 h-4 text-[#007AFF]" />
                <span>{isSwahili ? 'Risiti za Simu & SMS' : 'SMS & Mobile Money'}</span>
              </span>
            </div>

          </div>

        </div>

      </div>

    </div>
  );
};

export default Login;
