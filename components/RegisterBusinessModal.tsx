import React, { useState, useEffect } from 'react';
import { useStore } from '../context/StoreContext';
import { 
  Building2, Store, Car, Utensils, Pill, FileText, Landmark, 
  User, Phone, Mail, Lock, ShieldCheck, ArrowRight, ArrowLeft, 
  CheckCircle2, Sparkles, X, AlertCircle, Loader2, CreditCard, RefreshCw, MapPin
} from 'lucide-react';
import { BusinessType, SubscriptionPlan, BusinessRegistrationPayload } from '../types';
import { getSubscriptionPlans, formatTZSCurrency } from '../services/dalipayService';
import { getBusinessModulePreviewLabels } from '../utils/businessModules';
import { validateStrongPassword } from '../utils/passwordPolicy';
import { PasswordRequirements } from './PasswordRequirements';

interface RegisterBusinessModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRegisteredSuccess?: (user: any, plan: SubscriptionPlan) => void;
}

const BUSINESS_TYPE_OPTIONS: { id: BusinessType; nameSw: string; nameEn: string; desc: string; icon: any; color: string }[] = [
  {
    id: 'CAR_WASH',
    nameSw: 'Osha Gari (Car Wash)',
    nameEn: 'Car Wash & Detailing',
    desc: 'Bays, Namba za Magari (Plates), Tume ya Waoshaji & Kadi za Uoshaji',
    icon: Car,
    color: 'from-blue-500 to-cyan-500'
  },
  {
    id: 'RETAIL',
    nameSw: 'Duka la Rejareja / Supermarket',
    nameEn: 'Retail & Supermarket',
    desc: 'Barcode scanner, stoo, mauzo ya haraka, risiti za joto & faida',
    icon: Store,
    color: 'from-emerald-500 to-teal-600'
  },
  {
    id: 'RESTAURANT',
    nameSw: 'Mkahawa & Baa (Restaurant)',
    nameEn: 'Restaurant & Bar',
    desc: 'Dining tables, menu za jikoni (KDS), oda za mezani & vinywaji',
    icon: Utensils,
    color: 'from-amber-500 to-orange-600'
  },
  {
    id: 'PHARMACY',
    nameSw: 'Duka la Dawa (Pharmacy)',
    nameEn: 'Pharmacy & Drugstore',
    desc: 'Tarehe za kuisha dawa (Expiry), Batch numbers & Maelekezo ya daktari',
    icon: Pill,
    color: 'from-rose-500 to-pink-600'
  },
  {
    id: 'STATIONERY',
    nameSw: 'Stationery & Vifaa vya Ofisi',
    nameEn: 'Stationery & Printing',
    desc: 'Huduma za kuchapa, vitabu, kodi za huduma & vifaa vya ofisi',
    icon: FileText,
    color: 'from-indigo-500 to-purple-600'
  },
  {
    id: 'MICROFINANCE',
    nameSw: 'Vikoba & Mikopo (Microfinance)',
    nameEn: 'Microfinance & Lending',
    desc: 'Usimamizi wa mikopo, riba, faini za kuchelewa & marejesho ya wateja',
    icon: Landmark,
    color: 'from-violet-500 to-indigo-600'
  }
];

export const RegisterBusinessModal: React.FC<RegisterBusinessModalProps> = ({
  isOpen,
  onClose,
  onRegisteredSuccess
}) => {
  const { registerBusiness, settings, openSubscriptionModal } = useStore();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  // Form states
  const [businessName, setBusinessName] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType>('CAR_WASH');
  const [address, setAddress] = useState('');
  
  const [ownerName, setOwnerName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Email OTP Verification states
  const [requireRegistrationOtp, setRequireRegistrationOtp] = useState<boolean>(settings.requireRegistrationOtp !== false);
  const [otpCode, setOtpCode] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [otpInfo, setOtpInfo] = useState('');
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [emailVerificationToken, setEmailVerificationToken] = useState('');
  const [verifiedEmailAddress, setVerifiedEmailAddress] = useState('');

  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan>('TRIAL');
  const vendorTrialDays = settings.defaultTrialDays || settings.subscriptionPricing?.trialDurationDays || 14;

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    fetch('/api/auth/register/config', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || typeof data?.requireRegistrationOtp !== 'boolean') return;
        setRequireRegistrationOtp(data.requireRegistrationOtp);
        if (!data.requireRegistrationOtp) {
          setStep((prev) => (prev === 3 ? 4 : prev));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOpen]);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = setInterval(() => {
      setOtpCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [otpCooldown]);

  if (!isOpen) return null;

  const sendOtpToEmail = async (): Promise<boolean> => {
    setErrorMessage('');
    setOtpInfo('');
    const cleanEmail = email.trim().toLowerCase();
    setIsLoading(true);
    try {
      const res = await fetch('/api/auth/register/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          phone: phone.trim(),
          username: username.toLowerCase().trim(),
          businessName: businessName.trim(),
          ownerName: ownerName.trim() || businessName.trim(),
          businessType,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.otpRequired === false) {
        setRequireRegistrationOtp(false);
        setStep(4);
        return true;
      }
      if (!res.ok || !data.success) {
        if (typeof data.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0) {
          setOtpCooldown(data.retryAfterSeconds);
        }
        setErrorMessage(data.error || 'Imeshindikana kutuma OTP kwenye barua pepe yako.');
        return false;
      }

      setMaskedEmail(data.maskedEmail || cleanEmail);
      setOtpCooldown(Number(data.resendCooldownSeconds) || 60);
      setOtpCode('');
      setOtpInfo(data.message || `Namba ya OTP yenye tarakimu 6 imetumwa kwenda ${data.maskedEmail || cleanEmail}.`);
      setStep(3);
      return true;
    } catch {
      setErrorMessage('Tatizo la mtandao wakati wa kutuma OTP. Tafadhali jaribu tena.');
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  const handleNextStep = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (step === 1) {
      if (!businessName.trim()) {
        setErrorMessage('Tafadhali ingiza jina la biashara au duka lako.');
        return;
      }
      if (!address.trim()) {
        setErrorMessage('Tafadhali ingiza eneo au mtaa wa biashara yako (Location).');
        return;
      }
      setStep(2);
    } else if (step === 2) {
      const cleanEmail = email.trim().toLowerCase();
      if (!ownerName.trim() || !phone.trim() || !cleanEmail || !username.trim() || !password) {
        setErrorMessage('Tafadhali jaza taarifa zote muhimu: Jina, Simu, Barua Pepe, Username na Password.');
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        setErrorMessage('Tafadhali ingiza anwani sahihi ya barua pepe (email address).');
        return;
      }
      const pwdCheck = validateStrongPassword(password, 'sw');
      if (!pwdCheck.valid) {
        setErrorMessage(pwdCheck.error || 'Nenosiri halijakidhi sheria za usalama.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMessage('Nenosiri uliloingiza hayalingani. Tafadhali hakiki.');
        return;
      }

      // If OTP is turned OFF by Vendor, skip Step 3 (OTP) and proceed straight to plan selection
      if (!requireRegistrationOtp) {
        setStep(4);
        return;
      }

      // If this exact email was already verified in this session, go straight to Step 4
      if (emailVerificationToken && verifiedEmailAddress === cleanEmail) {
        setStep(4);
        return;
      }

      await sendOtpToEmail();
    } else if (step === 3) {
      const cleanOtp = otpCode.replace(/\D/g, '');
      if (cleanOtp.length !== 6) {
        setErrorMessage('Tafadhali ingiza namba kamili ya OTP yenye tarakimu 6.');
        return;
      }
      setIsLoading(true);
      try {
        const cleanEmail = email.trim().toLowerCase();
        const res = await fetch('/api/auth/register/verify-otp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: cleanEmail, otp: cleanOtp }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success || !data.emailVerificationToken) {
          setErrorMessage(data.error || 'Namba ya OTP si sahihi au imeisha muda wake.');
          return;
        }
        setEmailVerificationToken(data.emailVerificationToken);
        setVerifiedEmailAddress(cleanEmail);
        setStep(4);
      } catch {
        setErrorMessage('Tatizo la mtandao wakati wa kuthibitisha OTP.');
      } finally {
        setIsLoading(false);
      }
    }
  };

  const handleRegisterSubmit = async () => {
    setErrorMessage('');
    if (requireRegistrationOtp && !emailVerificationToken) {
      setErrorMessage('Tafadhali thibitisha barua pepe yako kwa OTP kwanza.');
      setStep(3);
      return;
    }

    setIsLoading(true);

    const payload: BusinessRegistrationPayload = {
      businessName: businessName.trim(),
      businessType,
      ownerName: ownerName.trim(),
      phone: phone.trim(),
      email: email.trim().toLowerCase(),
      address: address.trim(),
      username: username.toLowerCase().trim(),
      password,
      plan: selectedPlan,
      ...(emailVerificationToken ? { emailVerificationToken } : {}),
    };

    try {
      const res = await registerBusiness(payload);
      setIsLoading(false);
      onClose();

      if (onRegisteredSuccess) {
        onRegisteredSuccess(res.user, selectedPlan);
      }

      // If user chose a paid plan, open DaliPay payment sheet immediately
      if (selectedPlan !== 'TRIAL') {
        setTimeout(() => {
          openSubscriptionModal();
        }, 500);
      }
    } catch (err: any) {
      setIsLoading(false);
      if (err?.code === 'EMAIL_OTP_REQUIRED') {
        setRequireRegistrationOtp(true);
        setErrorMessage(err.message || 'Uthibitishaji wa OTP unahitajika. Bofya Rudi Nyuma kutuma OTP kwenye barua pepe yako.');
      } else {
        setErrorMessage(err.message || 'Hitilafu wakati wa kusajili akaunti. Tafadhali jaribu tena.');
      }
    }
  };

  return (
    <div className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-md flex items-center justify-center p-3 md:p-6 overflow-y-auto font-sans">
      <div className="bg-[#0F172A] text-white w-full max-w-3xl rounded-[2.5rem] shadow-2xl border border-white/10 overflow-hidden relative my-auto animate-in fade-in zoom-in-95 duration-200">
        
        {/* Glow Header */}
        <div className="absolute top-0 left-0 right-0 h-2 bg-gradient-to-r from-blue-500 via-indigo-500 to-emerald-500"></div>

        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-6 right-6 w-10 h-10 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-gray-400 hover:text-white transition-all z-20"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Modal Content */}
        <div className="p-6 md:p-10">
          
          {/* Header Title */}
          <div className="text-center mb-8">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-blue-500/10 border border-blue-500/20 text-blue-400 text-xs font-bold uppercase tracking-wider mb-3">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Jisajili na Ufungue Mfumo Wako</span>
            </div>
            <h2 className="text-2xl md:text-3xl font-extrabold tracking-tight text-white">
              Sajili Biashara Yako (Sign Up)
            </h2>
            <p className="text-gray-400 text-sm mt-1">
              Fungua akaunti ya duka au biashara yako sasa. Tumia bure kwa siku {vendorTrialDays} za majaribio au chagua kifurushi cha kila mwezi.
            </p>

            {/* Stepper Wizard Indicator */}
            <div className="flex items-center justify-center gap-1.5 md:gap-3 mt-6">
              {(requireRegistrationOtp
                ? [
                    { s: 1, num: 1, label: '1. Biashara' },
                    { s: 2, num: 2, label: '2. Mmiliki' },
                    { s: 3, num: 3, label: '3. Email OTP' },
                    { s: 4, num: 4, label: '4. Kifurushi' }
                  ]
                : [
                    { s: 1, num: 1, label: '1. Biashara' },
                    { s: 2, num: 2, label: '2. Mmiliki' },
                    { s: 4, num: 3, label: '3. Kifurushi' }
                  ]
              ).map((item, idx, arr) => (
                <div key={item.s} className="flex items-center gap-1.5">
                  <div
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-all ${
                      step === item.s
                        ? 'bg-blue-600 text-white ring-4 ring-blue-500/20'
                        : step > item.s
                        ? 'bg-emerald-500 text-white'
                        : 'bg-white/10 text-gray-400'
                    }`}
                  >
                    {step > item.s ? <CheckCircle2 className="w-4 h-4" /> : item.num}
                  </div>
                  <span className={`text-xs font-semibold hidden md:inline ${step === item.s ? 'text-white' : 'text-gray-500'}`}>
                    {item.label}
                  </span>
                  {idx < arr.length - 1 && <div className="w-3 md:w-6 h-[2px] bg-white/10 mx-0.5"></div>}
                </div>
              ))}
            </div>
          </div>

          {errorMessage && (
            <div className="mb-6 p-4 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-sm flex items-start gap-3 animate-in fade-in">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-rose-400" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* STEP 1: BUSINESS PROFILE */}
          {step === 1 && (
            <form onSubmit={handleNextStep} className="space-y-6">
              <div>
                <label className="block text-xs font-bold uppercase text-gray-400 tracking-wider mb-2">
                  Jina la Biashara / Duka Lako <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Building2 className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" />
                  <input
                    type="text"
                    required
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="Mfano: Express Car Wash & Auto Spa, au Kariakoo Supermarket"
                    className="w-full bg-[#1E293B] border border-gray-700/60 rounded-2xl pl-12 pr-4 py-3.5 text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-all font-medium text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-gray-400 tracking-wider mb-2">
                  Chagua Mfumo Unaofaa Biashara Yako <span className="text-rose-500">*</span>
                </label>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-64 overflow-y-auto pr-1">
                  {BUSINESS_TYPE_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const isSelected = businessType === opt.id;
                    return (
                      <button
                        type="button"
                        key={opt.id}
                        onClick={() => setBusinessType(opt.id)}
                        className={`text-left p-4 rounded-2xl border transition-all flex items-start gap-3.5 ${
                          isSelected
                            ? 'bg-blue-600/15 border-blue-500 shadow-md shadow-blue-500/10 ring-1 ring-blue-500/50'
                            : 'bg-[#1E293B]/70 border-gray-700/50 hover:bg-[#1E293B] hover:border-gray-600'
                        }`}
                      >
                        <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${opt.color} flex items-center justify-center text-white shrink-0 shadow-sm`}>
                          <Icon className="w-5 h-5" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className={`font-bold text-sm ${isSelected ? 'text-blue-400' : 'text-white'}`}>
                            {opt.nameSw}
                          </p>
                          <p className="text-[11px] text-gray-400 leading-snug mt-1 line-clamp-2">
                            {opt.desc}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Live Preview of Enabled Modules */}
                <div className="mt-3 p-3 rounded-2xl bg-[#1E293B]/60 border border-blue-500/20">
                  <p className="text-[11px] font-bold text-blue-300 uppercase tracking-wider mb-2">
                    Moduli zitakazowashwa kwa biashara hii pekee:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {getBusinessModulePreviewLabels(businessType, 'sw').map((modLabel) => (
                      <span
                        key={modLabel}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F172A] border border-white/10 text-[11px] font-medium text-gray-200"
                      >
                        <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                        {modLabel}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-gray-400 tracking-wider mb-2">
                  Eneo / Mtaa wa Biashara (Location) <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <MapPin className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" />
                  <input
                    type="text"
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Mfano: Sinza, Dar es Salaam / Arusha Mjini"
                    className="w-full bg-[#1E293B] border border-gray-700/60 rounded-2xl pl-12 pr-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 text-sm"
                  />
                </div>
              </div>

              <div className="pt-4 flex justify-end">
                <button
                  type="submit"
                  className="bg-blue-600 hover:bg-blue-500 text-white font-bold px-6 py-3.5 rounded-2xl flex items-center gap-2 shadow-lg shadow-blue-600/30 transition-all active:scale-[0.98]"
                >
                  <span>Endelea kwa Taarifa za Mmiliki</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </form>
          )}

          {/* STEP 2: OWNER & ADMIN CREDENTIALS */}
          {step === 2 && (
            <form onSubmit={handleNextStep} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase text-gray-400 tracking-wider mb-2">
                    Jina Lako Kamili <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" />
                    <input
                      type="text"
                      required
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder="Mfano: Baraka Juma"
                      className="w-full bg-[#1E293B] border border-gray-700/60 rounded-2xl pl-11 pr-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase text-gray-400 tracking-wider mb-2">
                    Namba ya Simu (Kwa ajili ya Malipo & SMS) <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" />
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="07XXXXXXXX au 2557..."
                      className="w-full bg-[#1E293B] border border-gray-700/60 rounded-2xl pl-11 pr-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 text-sm"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-gray-400 tracking-wider mb-2">
                  {requireRegistrationOtp
                    ? 'Barua Pepe (Email Address - Kwa ajili ya OTP)'
                    : 'Barua Pepe (Email Address)'}{' '}
                  <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (e.target.value.trim().toLowerCase() !== verifiedEmailAddress) {
                        setEmailVerificationToken('');
                      }
                    }}
                    placeholder="barua@biasharayako.co.tz"
                    className="w-full bg-[#1E293B] border border-gray-700/60 rounded-2xl pl-11 pr-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 text-sm"
                  />
                </div>
              </div>

              <div className="p-4 bg-blue-500/10 border border-blue-500/20 rounded-2xl">
                <p className="text-xs font-bold text-blue-300 uppercase tracking-wider mb-3 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Akaunti ya Kuingilia Mfumo (Admin Login)</span>
                </p>

                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-300 mb-1">
                      Username (Jina la Kuingilia) <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s+/g, ''))}
                      placeholder="Mfano: admin, baraka, au juma"
                      className="w-full bg-[#0F172A] border border-gray-700 rounded-xl px-3.5 py-2.5 text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 text-sm font-mono"
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-300 mb-1">
                        Password (Nenosiri) <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Mfano: Nexus@2026"
                        className="w-full bg-[#0F172A] border border-gray-700 rounded-xl px-3.5 py-2.5 text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-300 mb-1">
                        Thibitisha Password <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="password"
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Rudia password"
                        className="w-full bg-[#0F172A] border border-gray-700 rounded-xl px-3.5 py-2.5 text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 text-sm"
                      />
                    </div>
                  </div>
                  <PasswordRequirements password={password} language="sw" tone="dark" />
                </div>
              </div>

              <div className="pt-4 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="px-4 py-3 text-gray-400 hover:text-white text-sm font-medium flex items-center gap-1.5 transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Rudi Nyuma</span>
                </button>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-bold px-6 py-3.5 rounded-2xl flex items-center gap-2 shadow-lg shadow-blue-600/30 transition-all active:scale-[0.98]"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Inatuma OTP...</span>
                    </>
                  ) : requireRegistrationOtp ? (
                    <>
                      <Mail className="w-4 h-4" />
                      <span>Tuma OTP kwenye Email</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  ) : (
                    <>
                      <span>Endelea Kuchagua Kifurushi</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {/* STEP 3: EMAIL OTP VERIFICATION */}
          {step === 3 && (
            <form onSubmit={handleNextStep} className="space-y-6 animate-in fade-in">
              <div className="p-4 rounded-2xl bg-blue-500/15 border border-blue-500/30 text-blue-200 text-xs sm:text-sm flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-white">Angalia Barua Pepe Yako (Inbox au Spam)</p>
                  <p className="text-blue-200/90 mt-1">
                    {otpInfo || `Tumetuma namba ya OTP yenye tarakimu 6 kwenda ${maskedEmail || email}. Namba hii itaisha muda baada ya dakika 10.`}
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-gray-400 tracking-wider mb-2 text-center">
                  Ingiza Namba ya OTP (Tarakimu 6)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                  autoFocus
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full max-w-xs mx-auto block bg-[#1E293B] border-2 border-blue-500 rounded-2xl px-4 py-4 text-white text-3xl font-mono font-black tracking-[0.5em] text-center focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
              </div>

              <div className="flex items-center justify-center">
                <button
                  type="button"
                  disabled={isLoading || otpCooldown > 0}
                  onClick={() => sendOtpToEmail()}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-400 hover:text-blue-300 disabled:text-gray-500 transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                  <span>{otpCooldown > 0 ? `Tuma tena OTP baada ya sekunde ${otpCooldown}` : 'Hujapata OTP? Tuma tena'}</span>
                </button>
              </div>

              <div className="pt-2 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  disabled={isLoading}
                  className="px-4 py-3 text-gray-400 hover:text-white text-sm font-medium flex items-center gap-1.5 transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Badilisha Email</span>
                </button>

                <button
                  type="submit"
                  disabled={isLoading || otpCode.length !== 6}
                  className="bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold px-6 py-3.5 rounded-2xl flex items-center gap-2 shadow-lg shadow-blue-600/30 transition-all active:scale-[0.98]"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Inathibitisha...</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4" />
                      <span>Thibitisha OTP & Endelea</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {/* STEP 4: CHOOSE PLAN & COMPLETE */}
          {step === 4 && (() => {
            const availablePlans = getSubscriptionPlans(settings.subscriptionPricing);
            return (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                {availablePlans.filter(p => ['TRIAL', 'MONTHLY', 'ANNUAL'].includes(p.id)).map((plan) => {
                  const isSelected = selectedPlan === plan.id;
                  const isTrial = plan.id === 'TRIAL';
                  const isAnnual = plan.id === 'ANNUAL';

                  return (
                    <div
                      key={plan.id}
                      onClick={() => setSelectedPlan(plan.id)}
                      className={`relative cursor-pointer rounded-2xl p-4 border transition-all flex flex-col justify-between ${
                        isSelected
                          ? 'bg-blue-600/15 border-blue-500 shadow-xl ring-2 ring-blue-500/40'
                          : 'bg-[#1E293B]/70 border-gray-700/60 hover:bg-[#1E293B] hover:border-gray-600'
                      }`}
                    >
                      {plan.popular && (
                        <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-blue-500 text-white text-[10px] font-extrabold uppercase tracking-wider shadow-sm">
                          Inapendekezwa Zaidi
                        </div>
                      )}
                      {isAnnual && (
                        <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-amber-500 text-black text-[10px] font-extrabold uppercase tracking-wider shadow-sm">
                          Okoa Pesa
                        </div>
                      )}

                      <div>
                        <h4 className="font-bold text-base text-white">{plan.nameSw}</h4>
                        <div className="mt-2 mb-3">
                          <span className="text-2xl font-black text-white">
                            {isTrial ? 'BURE' : formatTZSCurrency(plan.priceTZS)}
                          </span>
                          {!isTrial && (
                            <span className="text-xs text-gray-400 font-medium">
                              {isAnnual ? ' / mwaka' : ' / mwezi'}
                            </span>
                          )}
                        </div>

                        <ul className="space-y-1.5 text-xs text-gray-300">
                          {plan.features.slice(0, 3).map((feat, i) => (
                            <li key={i} className="flex items-start gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                              <span className="line-clamp-2">{feat}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="mt-4 pt-3 border-t border-white/5 flex items-center justify-between text-xs">
                        <span className={`font-bold ${isSelected ? 'text-blue-400' : 'text-gray-400'}`}>
                          {isSelected ? 'Umechagua Kifurushi Hiki' : 'Bofya Kuchagua'}
                        </span>
                        <div className={`w-5 h-5 rounded-full flex items-center justify-center border ${
                          isSelected ? 'bg-blue-500 border-blue-500 text-white' : 'border-gray-600'
                        }`}>
                          {isSelected && <CheckCircle2 className="w-3.5 h-3.5" />}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {selectedPlan !== 'TRIAL' && (
                <div className="p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl flex items-center gap-3">
                  <CreditCard className="w-6 h-6 text-emerald-400 shrink-0" />
                  <div className="text-xs text-gray-300">
                    <p className="font-bold text-emerald-300">
                      Malipo Rahisi ya Moja kwa Moja ya Simu
                    </p>
                    <p className="text-gray-400 mt-0.5">
                      Utaweza kulipa kwa <span className="text-white font-medium">M-Pesa, Tigo Pesa, Airtel Money au HaloPesa</span> mara tu baada ya kusajili akaunti yako.
                    </p>
                  </div>
                </div>
              )}

              <div className="pt-2 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  disabled={isLoading}
                  className="px-4 py-3 text-gray-400 hover:text-white text-sm font-medium flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Rudi Nyuma</span>
                </button>

                <button
                  type="button"
                  onClick={handleRegisterSubmit}
                  disabled={isLoading}
                  className="bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold px-8 py-4 rounded-2xl flex items-center gap-2.5 shadow-xl shadow-blue-500/25 transition-all active:scale-[0.98] disabled:opacity-50"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span>Inafungua Akaunti...</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-5 h-5" />
                      <span>
                        {selectedPlan === 'TRIAL' ? 'Kamilisha Usajili (Anza Bure)' : 'Kamilisha & Nenda kwenye Malipo'}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>
            );
          })()}

        </div>
      </div>
    </div>
  );
};
