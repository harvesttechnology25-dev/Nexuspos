import React, { useState, useEffect } from 'react';
import { 
  Store, Car, Utensils, Pill, Landmark, 
  Smartphone, ShieldCheck, CheckCircle2, ArrowRight, 
  Download, Phone, Mail, MapPin, Clock, 
  ChevronRight, Sparkles, Monitor, Play, Check, 
  ArrowUpRight, Users, Layers,
  CreditCard, Apple, Package, Globe
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { DEFAULT_SETTINGS } from '../constants';
import { RegisterBusinessModal } from '../components/RegisterBusinessModal';
import { SubscriptionPaymentModal } from '../components/SubscriptionPaymentModal';
import { getSubscriptionPlans, formatTZSCurrency } from '../services/dalipayService';
import { PlatformSiteInfo, SubscriptionPlan, SubscriptionPricingConfig } from '../types';

interface NexusLandingProps {
  onGoToPOS: () => void;
  onGoToRegister?: () => void;
  isUserLoggedIn?: boolean;
}

export const NexusLanding: React.FC<NexusLandingProps> = ({ onGoToPOS, onGoToRegister, isUserLoggedIn = false }) => {
  const store = useStore();
  const settings = store?.settings || DEFAULT_SETTINGS;
  const isSwahili = settings?.language === 'sw';

  const handleLanguageChange = (lang: 'en' | 'sw') => {
    if (store?.updateSettings) {
      store.updateSettings({ ...settings, language: lang });
    }
  };

  const [publicPlatformConfig, setPublicPlatformConfig] = useState<{
    subscriptionPricing?: SubscriptionPricingConfig;
    platformSiteInfo?: PlatformSiteInfo;
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/settings', { headers: { 'Cache-Control': 'no-cache' } })
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (!active || !data?.settings) return;
        setPublicPlatformConfig({
          subscriptionPricing: data.settings.subscriptionPricing,
          platformSiteInfo: data.settings.platformSiteInfo,
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const effectivePricing: SubscriptionPricingConfig = {
    ...(DEFAULT_SETTINGS.subscriptionPricing as SubscriptionPricingConfig),
    ...(settings?.subscriptionPricing || {}),
    ...(publicPlatformConfig?.subscriptionPricing || {}),
    packages: {
      ...(DEFAULT_SETTINGS.subscriptionPricing?.packages || {}),
      ...(settings?.subscriptionPricing?.packages || {}),
      ...(publicPlatformConfig?.subscriptionPricing?.packages || {}),
    },
  };

  const siteInfo: PlatformSiteInfo = {
    ...(DEFAULT_SETTINGS.platformSiteInfo || {}),
    ...(settings?.platformSiteInfo || {}),
    ...(publicPlatformConfig?.platformSiteInfo || {}),
  };

  const defaultSiteInfo = DEFAULT_SETTINGS.platformSiteInfo || {};
  const localizeSiteField = (value: string | undefined, swDefault: string | undefined, enDefault: string) => {
    const trimmed = (value || '').trim();
    if (!trimmed) return isSwahili ? (swDefault || enDefault) : enDefault;
    if (!isSwahili && swDefault && trimmed === swDefault.trim()) return enDefault;
    return trimmed;
  };

  const aboutBadgeText = localizeSiteField(
    siteInfo.aboutBadge,
    defaultSiteInfo.aboutBadge,
    'About Us'
  );
  const aboutTitleText = localizeSiteField(
    siteInfo.aboutTitle,
    defaultSiteInfo.aboutTitle,
    'Building the Modern Operating System for Businesses in Tanzania'
  );
  const aboutDescriptionText = localizeSiteField(
    siteInfo.aboutDescription,
    defaultSiteInfo.aboutDescription,
    'NEXUS POS is a modern digital platform built to help retail shops, pharmacies, restaurants, car wash centers, and microfinance institutions manage sales, inventory, branches, and real-time net profit effortlessly.'
  );
  const aboutMissionText = localizeSiteField(
    siteInfo.aboutMission,
    defaultSiteInfo.aboutMission,
    'Our mission is to eliminate inventory shrinkage, give owners real-time transparency from anywhere in the world, and simplify digital payments even when offline (Offline Sync).'
  );
  const defaultHighlightsEn = [
    'Works seamlessly online and offline with automatic sync (Offline Auto-Sync)',
    'Manage multiple branches and staff members from a single account',
    'Fast, dedicated technical support across Tanzania'
  ];
  const aboutHighlightsList = (() => {
    const raw = siteInfo.aboutHighlights || [];
    const swDefaults = defaultSiteInfo.aboutHighlights || [];
    if (raw.length === 0) return isSwahili ? swDefaults : defaultHighlightsEn;
    if (!isSwahili) {
      return raw.map((item, idx) => {
        const swDef = swDefaults[idx];
        return swDef && item.trim() === swDef.trim() ? (defaultHighlightsEn[idx] || item) : item;
      });
    }
    return raw;
  })();

  const locationTitleText = localizeSiteField(
    siteInfo.locationTitle,
    defaultSiteInfo.locationTitle,
    'Head Office'
  );
  const workingHoursText = localizeSiteField(
    siteInfo.workingHours,
    defaultSiteInfo.workingHours,
    'Monday - Saturday: 8:00 AM - 5:00 PM'
  );
  const weekendHoursText = localizeSiteField(
    siteInfo.weekendHours,
    defaultSiteInfo.weekendHours,
    'Sunday: Emergency customer support'
  );

  const allPlans = getSubscriptionPlans(effectivePricing);
  const visiblePlans = allPlans.filter(p => p.showOnLanding !== false);
  const landingPlans = visiblePlans.length > 0 ? visiblePlans : allPlans.slice(0, 3);
  const trialDays = effectivePricing.trialDurationDays || 14;

  const safeMapUrl = (() => {
    const raw = (siteInfo.mapUrl || '').trim();
    if (!raw) return '';
    try {
      const parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.toString();
    } catch {}
    return '';
  })();

  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [selectedModalPlan, setSelectedModalPlan] = useState<SubscriptionPlan>('MONTHLY');
  const [activeIndustryTab, setActiveIndustryTab] = useState<'RETAIL' | 'PHARMACY' | 'CAR_WASH' | 'RESTAURANT' | 'MICROFINANCE'>('RETAIL');
  const [contactSubmitted, setContactSubmitted] = useState(false);
  const [contactForm, setContactForm] = useState({ name: '', phone: '', businessType: 'RETAIL', message: '' });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleOpenRegister = () => {
    if (onGoToRegister) {
      onGoToRegister();
    } else {
      setIsRegisterModalOpen(true);
    }
  };

  const scrollToSection = (id: string) => {
    setMobileMenuOpen(false);
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleContactSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactForm.name || !contactForm.phone) return;
    setContactSubmitted(true);
    setTimeout(() => {
      setContactSubmitted(false);
      setContactForm({ name: '', phone: '', businessType: 'RETAIL', message: '' });
    }, 4000);
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 font-sans selection:bg-blue-600 selection:text-white">
      
      {/* =========================================================================
          TOP BANNER (Nexus POS Mobile Money Announcement)
      ========================================================================= */}
      <div className="bg-gradient-to-r from-blue-700 via-indigo-700 to-blue-900 text-white text-xs py-2 px-4 text-center font-medium flex items-center justify-center gap-2">
        <span className="bg-amber-400 text-slate-950 text-[10px] font-black uppercase px-2 py-0.5 rounded-full">
          {isSwahili ? 'MPYA' : 'NEW'}
        </span>
        <span>
          {isSwahili ? (
            <>
              Sasa inasapoti malipo ya moja kwa moja ya <strong>Simu (M-Pesa, Tigo Pesa, Airtel Money & HaloPesa)</strong> na majaribio ya <strong>siku {trialDays} bure!</strong>
            </>
          ) : (
            <>
              Now supporting direct <strong>Mobile Money (M-Pesa, Tigo Pesa, Airtel Money & HaloPesa)</strong> payments with a <strong>{trialDays}-day free trial!</strong>
            </>
          )}
        </span>
        <button 
          onClick={handleOpenRegister}
          className="underline font-bold hover:text-amber-300 ml-1 hidden sm:inline"
        >
          {isSwahili ? 'Anza Hapa →' : 'Get Started →'}
        </button>
      </div>

      {/* =========================================================================
          MAIN NAVIGATION BAR (Sticky Navbar)
      ========================================================================= */}
      <header className="sticky top-0 z-50 bg-white/90 backdrop-blur-md border-b border-slate-200/80 shadow-xs transition-all">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-20 flex items-center justify-between">
          
          {/* Brand Logo */}
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-600 via-indigo-600 to-blue-800 flex items-center justify-center text-white shadow-md shadow-blue-600/20">
              <Sparkles className="w-6 h-6" />
            </div>
            <div>
              <span className="text-2xl font-black tracking-tight text-slate-900">
                NEXUS<span className="text-blue-600">.POS</span>
              </span>
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 -mt-1">
                Tanzania Business OS
              </p>
            </div>
          </div>

          {/* Desktop Nav Links */}
          <nav className="hidden lg:flex items-center gap-6">
            <button 
              onClick={() => scrollToSection('home')}
              className="text-sm font-semibold text-slate-700 hover:text-blue-600 transition-colors"
            >
              {isSwahili ? 'Mwanzo' : 'Home'}
            </button>
            <button 
              onClick={() => scrollToSection('kuhusu')}
              className="text-sm font-semibold text-slate-700 hover:text-blue-600 transition-colors"
            >
              {isSwahili ? 'Kuhusu Sisi' : 'About Us'}
            </button>
            <button 
              onClick={() => scrollToSection('huduma')}
              className="text-sm font-semibold text-slate-700 hover:text-blue-600 transition-colors"
            >
              {isSwahili ? 'Huduma' : 'Services'}
            </button>
            <button 
              onClick={() => scrollToSection('picha')}
              className="text-sm font-semibold text-slate-700 hover:text-blue-600 transition-colors flex items-center gap-1.5"
            >
              <span>{isSwahili ? 'Matumizi Halisi' : 'Live Showcase'}</span>
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            </button>
            <button 
              onClick={() => scrollToSection('bei')}
              className="text-sm font-semibold text-slate-700 hover:text-blue-600 transition-colors"
            >
              {isSwahili ? 'Bei' : 'Pricing'}
            </button>
            <button 
              onClick={() => scrollToSection('pakua')}
              className="text-sm font-semibold text-slate-700 hover:text-blue-600 transition-colors"
            >
              {isSwahili ? 'Pakua' : 'Download'}
            </button>
            <button 
              onClick={() => scrollToSection('wasiliana')}
              className="text-sm font-semibold text-slate-700 hover:text-blue-600 transition-colors"
            >
              {isSwahili ? 'Wasiliana Nasi' : 'Contact Us'}
            </button>
          </nav>

          {/* Action Buttons: Language Switcher, Sign In to POS & Register */}
          <div className="hidden sm:flex items-center gap-2.5">
            <div className="flex items-center bg-slate-100 rounded-xl p-1 border border-slate-200" role="group" aria-label="Language switcher">
              <button
                type="button"
                onClick={() => handleLanguageChange('en')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 ${
                  !isSwahili
                    ? 'bg-white text-blue-600 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>🇬🇧</span>
                <span>EN</span>
              </button>
              <button
                type="button"
                onClick={() => handleLanguageChange('sw')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 ${
                  isSwahili
                    ? 'bg-white text-blue-600 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>🇹🇿</span>
                <span>SW</span>
              </button>
            </div>

            <button
              onClick={onGoToPOS}
              className="px-4 py-2.5 rounded-xl border-2 border-slate-300 hover:border-blue-600 text-slate-800 hover:text-blue-600 text-sm font-bold transition-all flex items-center gap-1.5"
            >
              <Store className="w-4 h-4 text-blue-600" />
              <span>{isUserLoggedIn ? (isSwahili ? 'Fungua POS App' : 'Open POS App') : (isSwahili ? 'Ingia kwenye POS' : 'Sign In to POS')}</span>
            </button>

            <button
              onClick={handleOpenRegister}
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold shadow-md shadow-blue-600/25 transition-all hover:scale-[1.02] active:scale-[0.98] flex items-center gap-1.5"
            >
              <span>{isSwahili ? 'Anza Bure' : 'Start Free'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {/* Mobile Controls */}
          <div className="lg:hidden flex items-center gap-2">
            <div className="sm:hidden flex items-center bg-slate-100 rounded-lg p-0.5 border border-slate-200">
              <button
                type="button"
                onClick={() => handleLanguageChange('en')}
                className={`px-2 py-1 rounded-md text-[11px] font-bold ${!isSwahili ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600'}`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => handleLanguageChange('sw')}
                className={`px-2 py-1 rounded-md text-[11px] font-bold ${isSwahili ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600'}`}
              >
                SW
              </button>
            </div>

            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2 text-slate-700 hover:bg-slate-100 rounded-xl"
              aria-label="Toggle menu"
            >
              <div className="w-6 h-5 flex flex-col justify-between">
                <span className="w-full h-0.5 bg-slate-800 rounded-full"></span>
                <span className="w-full h-0.5 bg-slate-800 rounded-full"></span>
                <span className="w-full h-0.5 bg-slate-800 rounded-full"></span>
              </div>
            </button>
          </div>

        </div>

        {/* Mobile Dropdown Menu */}
        {mobileMenuOpen && (
          <div className="lg:hidden bg-white border-b border-slate-200 px-6 py-4 space-y-3 animate-in slide-in-from-top-2">
            <button 
              onClick={() => scrollToSection('home')} 
              className="block w-full text-left py-2 font-semibold text-slate-800"
            >
              {isSwahili ? 'Mwanzo' : 'Home'}
            </button>
            <button 
              onClick={() => scrollToSection('kuhusu')} 
              className="block w-full text-left py-2 font-semibold text-slate-800"
            >
              {isSwahili ? 'Kuhusu Sisi' : 'About Us'}
            </button>
            <button 
              onClick={() => scrollToSection('huduma')} 
              className="block w-full text-left py-2 font-semibold text-slate-800"
            >
              {isSwahili ? 'Huduma' : 'Services'}
            </button>
            <button 
              onClick={() => scrollToSection('picha')} 
              className="block w-full text-left py-2 font-semibold text-slate-800"
            >
              {isSwahili ? 'Matumizi Halisi (Picha)' : 'Live Showcase'}
            </button>
            <button 
              onClick={() => scrollToSection('bei')} 
              className="block w-full text-left py-2 font-semibold text-slate-800"
            >
              {isSwahili ? 'Bei' : 'Pricing'}
            </button>
            <button 
              onClick={() => scrollToSection('pakua')} 
              className="block w-full text-left py-2 font-semibold text-slate-800"
            >
              {isSwahili ? 'Pakua' : 'Download'}
            </button>
            <button 
              onClick={() => scrollToSection('wasiliana')} 
              className="block w-full text-left py-2 font-semibold text-slate-800"
            >
              {isSwahili ? 'Wasiliana Nasi' : 'Contact Us'}
            </button>
            
            <div className="pt-3 border-t border-slate-100 flex flex-col gap-2">
              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  onGoToPOS();
                }}
                className="w-full py-3 rounded-xl border border-slate-300 font-bold text-center text-slate-800"
              >
                {isUserLoggedIn ? (isSwahili ? 'Fungua POS App' : 'Open POS App') : (isSwahili ? 'Ingia kwenye POS' : 'Sign In to POS')}
              </button>
              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  handleOpenRegister();
                }}
                className="w-full py-3 rounded-xl bg-blue-600 text-white font-bold text-center"
              >
                {isSwahili ? `Anza Majaribio Bure (Siku ${trialDays})` : `Start Free Trial (${trialDays} Days)`}
              </button>
            </div>
          </div>
        )}
      </header>

      {/* =========================================================================
          HERO SECTION (Home / Mwanzo)
      ========================================================================= */}
      <section id="home" className="relative pt-12 pb-20 md:pt-20 md:pb-28 overflow-hidden bg-gradient-to-b from-blue-50/50 via-white to-white">
        
        {/* Decorative Grid Background */}
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#e2e8f015_1px,transparent_1px),linear-gradient(to_bottom,#e2e8f015_1px,transparent_1px)] bg-[size:4rem_4rem] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)] pointer-events-none"></div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 text-center">
          
          {/* Pill Badge */}
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-blue-50 border border-blue-200/80 text-blue-700 text-xs md:text-sm font-bold shadow-xs mb-8">
            <span className="w-2 h-2 rounded-full bg-blue-600"></span>
            <span>{isSwahili ? 'Mfumo Namba 1 wa POS na Usimamizi wa Biashara Tanzania' : '#1 POS & Business Management Platform in Tanzania'}</span>
            <ChevronRight className="w-4 h-4 text-blue-500" />
          </div>

          {/* Main Headline */}
          <h1 className="text-4xl sm:text-5xl md:text-6xl lg:text-7xl font-black tracking-tight text-slate-900 max-w-5xl mx-auto leading-[1.12]">
            {isSwahili ? (
              <>
                Simamia Mauzo, Stoku na Wafanyakazi Wako <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-800">Popote Ulipo.</span>
              </>
            ) : (
              <>
                Manage Your Sales, Stock & Staff <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-800">From Anywhere.</span>
              </>
            )}
          </h1>

          {/* Subtitle */}
          <p className="text-base sm:text-lg md:text-xl text-slate-600 max-w-3xl mx-auto mt-6 leading-relaxed">
            {isSwahili ? (
              <>
                Imebuniwa mahsusi kurahisisha shughuli za kila siku kwa <strong>Maduka ya Rejareja, Famasi, Osha Gari (Car Wash), Migahawa</strong> na <strong>Vikoba / Mikopo</strong> nchini Tanzania. Ondoa madaftari na anza kutumia mfumo wa kidijitali.
              </>
            ) : (
              <>
                Purpose-built to streamline daily operations for <strong>Retail Shops, Pharmacies, Car Washes, Restaurants</strong> and <strong>Microfinance / Loans</strong> across Tanzania. Replace paper ledgers with real-time digital control.
              </>
            )}
          </p>

          {/* CTA Buttons */}
          <div className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-4">
            <button
              onClick={handleOpenRegister}
              className="w-full sm:w-auto px-8 py-4 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-base shadow-xl shadow-blue-600/30 transition-all hover:scale-[1.02] active:scale-[0.98] flex items-center justify-center gap-2 group"
            >
              <span>{isSwahili ? `Anza Majaribio ya Siku ${trialDays} Bure` : `Start ${trialDays}-Day Free Trial`}</span>
              <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
            </button>

            <button
              onClick={onGoToPOS}
              className="w-full sm:w-auto px-8 py-4 rounded-2xl bg-white hover:bg-slate-50 text-slate-800 font-extrabold text-base border-2 border-slate-300 hover:border-slate-400 shadow-sm transition-all flex items-center justify-center gap-2"
            >
              <Store className="w-5 h-5 text-blue-600" />
              <span>{isUserLoggedIn ? (isSwahili ? 'Fungua POS App' : 'Open POS App') : (isSwahili ? 'Ingia Kwenye POS Yako' : 'Sign In to Your POS')}</span>
            </button>
          </div>

          {/* Trust Badges */}
          <div className="mt-12 pt-8 border-t border-slate-200/60 max-w-4xl mx-auto grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
            <div className="p-3">
              <p className="text-2xl sm:text-3xl font-black text-slate-900">2,500+</p>
              <p className="text-xs text-slate-500 font-medium mt-0.5">{isSwahili ? 'Biashara Zinazotumia' : 'Active Businesses'}</p>
            </div>
            <div className="p-3">
              <p className="text-2xl sm:text-3xl font-black text-blue-600">100%</p>
              <p className="text-xs text-slate-500 font-medium mt-0.5">M-Pesa, Tigo & Airtel</p>
            </div>
            <div className="p-3">
              <p className="text-2xl sm:text-3xl font-black text-emerald-600">{isSwahili ? `Siku ${trialDays}` : `${trialDays} Days`}</p>
              <p className="text-xs text-slate-500 font-medium mt-0.5">{isSwahili ? 'Majaribio Bila Malipo' : 'Free Trial'}</p>
            </div>
            <div className="p-3">
              <p className="text-2xl sm:text-3xl font-black text-indigo-600">24 / 7</p>
              <p className="text-xs text-slate-500 font-medium mt-0.5">{isSwahili ? 'Upatikanaji Mtandaoni' : 'Online & Offline Sync'}</p>
            </div>
          </div>

        </div>
      </section>

      {/* =========================================================================
          LIVE SHOWCASE SECTION (Retail, Pharmacy & Car Wash)
      ========================================================================= */}
      <section id="picha" className="py-20 bg-slate-900 text-white relative overflow-hidden">
        
        {/* Glow */}
        <div className="absolute -top-40 -right-40 w-96 h-96 bg-blue-500/20 rounded-full blur-3xl pointer-events-none"></div>
        <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-indigo-500/20 rounded-full blur-3xl pointer-events-none"></div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          
          <div className="text-center max-w-3xl mx-auto mb-12">
            <span className="px-3.5 py-1.5 rounded-full bg-blue-500/20 text-blue-400 text-xs font-bold uppercase tracking-wider">
              {isSwahili ? 'Ushahidi Halisi wa Utendaji' : 'Real-World Performance'}
            </span>
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black tracking-tight text-white mt-4">
              {isSwahili ? 'Jinsi Mfumo Wetu Unavyofanya Kazi Katika Biashara Yako' : 'How NEXUS POS Powers Your Business'}
            </h2>
            <p className="text-slate-400 text-sm sm:text-base mt-3">
              {isSwahili
                ? 'Tazama picha halisi za wafanyabiashara wa Tanzania wakitumia NEXUS POS dukani, kwenye famasi, na kwenye kituo cha kuosha magari (car wash).'
                : 'See how business owners across Tanzania use NEXUS POS in retail shops, pharmacies, and car wash centers.'}
            </p>

            {/* Industry Tab Buttons */}
            <div className="flex flex-wrap items-center justify-center gap-2 mt-8 p-1.5 bg-slate-800/80 rounded-2xl border border-slate-700/80 max-w-xl mx-auto">
              <button
                onClick={() => setActiveIndustryTab('RETAIL')}
                className={`flex-1 min-w-[120px] py-2.5 px-4 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                  activeIndustryTab === 'RETAIL'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Store className="w-4 h-4" />
                <span>{isSwahili ? 'Muuza Duka' : 'Retail Shop'}</span>
              </button>

              <button
                onClick={() => setActiveIndustryTab('PHARMACY')}
                className={`flex-1 min-w-[120px] py-2.5 px-4 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                  activeIndustryTab === 'PHARMACY'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Pill className="w-4 h-4" />
                <span>{isSwahili ? 'Famasi / Dawa' : 'Pharmacy'}</span>
              </button>

              <button
                onClick={() => setActiveIndustryTab('CAR_WASH')}
                className={`flex-1 min-w-[120px] py-2.5 px-4 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                  activeIndustryTab === 'CAR_WASH'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Car className="w-4 h-4" />
                <span>{isSwahili ? 'Osha Gari (Car Wash)' : 'Car Wash'}</span>
              </button>
            </div>
          </div>

          {/* TAB 1: RETAIL */}
          {activeIndustryTab === 'RETAIL' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center bg-slate-800/50 rounded-3xl p-6 sm:p-8 md:p-10 border border-slate-700/60 animate-in fade-in duration-300">
              <div className="lg:col-span-7 overflow-hidden rounded-2xl border border-slate-700 shadow-2xl relative group">
                <img 
                  src="/images/pos_retail.jpg" 
                  alt={isSwahili ? 'Muuza duka anatumia POS Tanzania' : 'Retail shopkeeper using NEXUS POS'} 
                  className="w-full h-auto object-cover group-hover:scale-105 transition-transform duration-500"
                />
                <div className="absolute top-4 left-4 bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-full text-xs font-bold text-white flex items-center gap-2 border border-white/10">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                  <span>Supermarket & Retail Checkout</span>
                </div>
              </div>

              <div className="lg:col-span-5 space-y-5">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-blue-500/10 text-blue-400 text-xs font-bold">
                  <Store className="w-3.5 h-3.5" />
                  <span>{isSwahili ? 'Duka la Rejareja & Jumla' : 'Retail & Wholesale Store'}</span>
                </div>
                <h3 className="text-2xl sm:text-3xl font-black text-white leading-snug">
                  {isSwahili ? 'Muuza Duka Anatumia POS kwa Mauzo ya Haraka na Stoo' : 'Fast Checkout & Automated Inventory Tracking'}
                </h3>
                <p className="text-slate-300 text-sm leading-relaxed">
                  {isSwahili
                    ? 'Hudumia wateja kwa sekunde chache ukitumia scanner ya barcode, toa risiti za joto (thermal) zenye nembo yako, na zuia upotevu wa bidhaa stoo inapojikata kiotomatiki.'
                    : 'Serve customers in seconds with barcode scanning, print branded thermal receipts, and stop shrinkage with automatic real-time stock deductions.'}
                </p>

                <ul className="space-y-3 pt-2">
                  {(isSwahili
                    ? [
                        'Scan ya barcode kwa kamera au barcode scanner ya USB/Bluetooth',
                        'Kuchapa risiti za joto (80mm Thermal & A4) na nembo ya duka',
                        'Usimamizi wa madeni ya wateja na arifa za SMS',
                        'Ripoti za faida halisi na hasara za kila siku na kila mwezi'
                      ]
                    : [
                        'Barcode scanning via camera or USB/Bluetooth scanners',
                        'Print 80mm thermal & A4 receipts with your store logo',
                        'Customer credit/debt tracking with SMS reminders',
                        'Daily & monthly net profit and loss statements'
                      ]
                  ).map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-200">
                      <CheckCircle2 className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>

                <div className="pt-4 flex items-center gap-3">
                  <button
                    onClick={handleOpenRegister}
                    className="px-6 py-3 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs sm:text-sm shadow-lg shadow-blue-600/30 transition-all flex items-center gap-2"
                  >
                    <span>{isSwahili ? 'Sajili Duka Lako Sasa' : 'Register Your Shop Now'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: PHARMACY */}
          {activeIndustryTab === 'PHARMACY' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center bg-slate-800/50 rounded-3xl p-6 sm:p-8 md:p-10 border border-slate-700/60 animate-in fade-in duration-300">
              <div className="lg:col-span-7 overflow-hidden rounded-2xl border border-slate-700 shadow-2xl relative group">
                <img 
                  src="/images/pos_pharmacy.jpg" 
                  alt={isSwahili ? 'Mfamasia anatumia POS kusimamia dawa na tarehe za kuisha muda wake' : 'Pharmacist managing medicines and expiry dates with NEXUS POS'} 
                  className="w-full h-auto object-cover group-hover:scale-105 transition-transform duration-500"
                />
                <div className="absolute top-4 left-4 bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-full text-xs font-bold text-white flex items-center gap-2 border border-white/10">
                  <span className="w-2 h-2 rounded-full bg-rose-400 animate-pulse"></span>
                  <span>Pharmacy & Clinical Dispensary</span>
                </div>
              </div>

              <div className="lg:col-span-5 space-y-5">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-rose-500/10 text-rose-400 text-xs font-bold">
                  <Pill className="w-3.5 h-3.5" />
                  <span>{isSwahili ? 'Duka la Dawa & Famasi' : 'Pharmacy & Dispensary'}</span>
                </div>
                <h3 className="text-2xl sm:text-3xl font-black text-white leading-snug">
                  {isSwahili ? 'Mfamasia Anatumia POS Kusimamia Dawa na Tarehe za Kuisha (Expiry)' : 'Smart Batch, Expiry Alerts & Prescription Control'}
                </h3>
                <p className="text-slate-300 text-sm leading-relaxed">
                  {isSwahili
                    ? 'Mfumo unakutahadharisha mapema dawa kabla hazijaisha muda (Expiry alert), unasimamia Batch Numbers na namba za cheti cha daktari (Prescriptions) kuzuia hasara.'
                    : 'Get early expiry alerts before medicines go out of date, manage batch numbers cleanly, and verify doctor prescriptions with zero guesswork.'}
                </p>

                <ul className="space-y-3 pt-2">
                  {(isSwahili
                    ? [
                        'Arifa za mapema kabla dawa haijaisha muda (miezi 3 au 6 kabla)',
                        'Usimamizi wa Batch Numbers na mfuatano wa FEFO/FIFO',
                        'Hifadhi ya maelekezo ya daktari na majina ya hospitali',
                        'Utoaji wa risiti zenye maelekezo ya matumizi ya dawa (Dosage)'
                      ]
                    : [
                        'Early expiry alerts (3 or 6 months before expiration)',
                        'Batch number management with FEFO/FIFO tracking',
                        'Doctor prescription records and hospital tracking',
                        'Receipts with clear dosage instructions for patients'
                      ]
                  ).map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-200">
                      <CheckCircle2 className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>

                <div className="pt-4 flex items-center gap-3">
                  <button
                    onClick={handleOpenRegister}
                    className="px-6 py-3 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-xl text-xs sm:text-sm shadow-lg shadow-rose-600/30 transition-all flex items-center gap-2"
                  >
                    <span>{isSwahili ? 'Sajili Famasi Yako' : 'Register Your Pharmacy'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: CAR WASH */}
          {activeIndustryTab === 'CAR_WASH' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center bg-slate-800/50 rounded-3xl p-6 sm:p-8 md:p-10 border border-slate-700/60 animate-in fade-in duration-300">
              <div className="lg:col-span-7 overflow-hidden rounded-2xl border border-slate-700 shadow-2xl relative group">
                <img 
                  src="/images/pos_carwash.jpg" 
                  alt={isSwahili ? 'Mhudumu wa car wash anatumia POS ya simu kusajili gari' : 'Car wash attendant logging a vehicle with NEXUS POS'} 
                  className="w-full h-auto object-cover group-hover:scale-105 transition-transform duration-500"
                />
                <div className="absolute top-4 left-4 bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-full text-xs font-bold text-white flex items-center gap-2 border border-white/10">
                  <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse"></span>
                  <span>Car Wash & Auto Detailing Spa</span>
                </div>
              </div>

              <div className="lg:col-span-5 space-y-5">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-cyan-500/10 text-cyan-400 text-xs font-bold">
                  <Car className="w-3.5 h-3.5" />
                  <span>{isSwahili ? 'Kituo cha Kuosha Magari (Car Wash)' : 'Car Wash & Auto Spa'}</span>
                </div>
                <h3 className="text-2xl sm:text-3xl font-black text-white leading-snug">
                  {isSwahili ? 'Mhudumu wa Car Wash Anatumia POS Kusajili Magari na Tume za Vijana' : 'Track Vehicle Plate Numbers, Wash Bays & Staff Commissions'}
                </h3>
                <p className="text-slate-300 text-sm leading-relaxed">
                  {isSwahili
                    ? 'Sajili namba ya gari kwa urahisi (k.m. T 123 ABC), panga vyumba vya uoshaji (Wash Bays), na mfumo uhesabu kiotomatiki tume ya kila kijana anayeosha gari bila mzozo.'
                    : 'Register vehicle plate numbers effortlessly (e.g. T 123 ABC), manage active wash bays, and automatically calculate each attendant’s wash commission without disputes.'}
                </p>

                <ul className="space-y-3 pt-2">
                  {(isSwahili
                    ? [
                        'Kusajili namba ya gari (Plate number), aina ya gari na muoshaji',
                        'Usimamizi wa foleni ya vyumba vya uoshaji (Bay 1, Bay 2, VIP)',
                        'Uhesabuji wa tume ya muoshaji kiotomatiki (Commission per wash)',
                        'Kadi ya uoshaji inayofuatilia uoshaji wa bure kwa wateja watiifu'
                      ]
                    : [
                        'Log vehicle plate numbers, vehicle types, and assigned washer',
                        'Live wash bay queue tracking (Bay 1, Bay 2, VIP)',
                        'Automatic per-wash commission calculation for attendants',
                        'Loyalty wash cards for returning vehicle owners'
                      ]
                  ).map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-200">
                      <CheckCircle2 className="w-5 h-5 text-cyan-400 shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>

                <div className="pt-4 flex items-center gap-3">
                  <button
                    onClick={handleOpenRegister}
                    className="px-6 py-3 bg-cyan-600 hover:bg-cyan-500 text-white font-bold rounded-xl text-xs sm:text-sm shadow-lg shadow-cyan-600/30 transition-all flex items-center gap-2"
                  >
                    <span>{isSwahili ? 'Sajili Car Wash Yako' : 'Register Your Car Wash'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}

        </div>
      </section>

      {/* =========================================================================
          SERVICES & SOLUTIONS SECTION
      ========================================================================= */}
      <section id="huduma" className="py-20 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          
          <div className="text-center max-w-3xl mx-auto mb-16">
            <span className="px-3.5 py-1.5 rounded-full bg-blue-50 text-blue-700 text-xs font-bold uppercase tracking-wider">
              {isSwahili ? 'Huduma Zinazotolewa' : 'Our Solutions'}
            </span>
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black tracking-tight text-slate-900 mt-3">
              {isSwahili ? 'Mfumo Mmoja, Suluhisho Kamili kwa Biashara Yoyote' : 'One Platform, Tailored for Every Business Type'}
            </h2>
            <p className="text-slate-600 text-sm sm:text-base mt-3">
              {isSwahili
                ? 'NEXUS POS inajumuisha mbinu maalum zinazolingana na mahitaji ya aina mbalimbali za biashara nchini Tanzania.'
                : 'NEXUS POS adapts to your industry with specialized workflows designed for businesses across Tanzania.'}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            
            {/* Card 1: Retail Shop */}
            <div className="p-8 rounded-3xl bg-slate-50 border border-slate-200/80 hover:border-blue-500/40 hover:shadow-xl transition-all group">
              <div className="w-14 h-14 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-lg shadow-blue-600/20 mb-6 group-hover:scale-110 transition-transform">
                <Store className="w-7 h-7" />
              </div>
              <h3 className="text-xl font-bold text-slate-900">{isSwahili ? 'Usimamizi wa Duka (Retail POS)' : 'Retail & Supermarket POS'}</h3>
              <p className="text-slate-600 text-sm mt-2 leading-relaxed">
                {isSwahili
                  ? 'Scan barcode, toa risiti, simamia stoo na ujue bidhaa zinazotoka kwa kasi. Kamili kwa maduka ya jumla, rejareja, na supermarket.'
                  : 'Scan barcodes, issue receipts, track inventory, and spot fast-moving products. Ideal for wholesale, retail stores, and supermarkets.'}
              </p>
              <ul className="mt-4 space-y-2 text-xs text-slate-600 font-medium">
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-blue-600" /> Barcode & QR Code Scanner</li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-blue-600" /> {isSwahili ? 'Risiti za Joto (Thermal) & A4' : 'Thermal (80mm) & A4 Receipts'}</li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-blue-600" /> {isSwahili ? 'Ufuatiliaji wa Madeni na SMS' : 'Debt Tracking & SMS Alerts'}</li>
              </ul>
            </div>

            {/* Card 2: Car Wash & Auto Spa */}
            <div className="p-8 rounded-3xl bg-slate-50 border border-slate-200/80 hover:border-cyan-500/40 hover:shadow-xl transition-all group">
              <div className="w-14 h-14 rounded-2xl bg-cyan-600 text-white flex items-center justify-center shadow-lg shadow-cyan-600/20 mb-6 group-hover:scale-110 transition-transform">
                <Car className="w-7 h-7" />
              </div>
              <h3 className="text-xl font-bold text-slate-900">{isSwahili ? 'Osha Gari (Car Wash)' : 'Car Wash & Auto Detailing'}</h3>
              <p className="text-slate-600 text-sm mt-2 leading-relaxed">
                {isSwahili
                  ? 'Mfumo maalum wa kuandikisha namba ya gari, kupanga vyumba vya uoshaji (bays) na kuhesabu tume ya waoshaji kiotomatiki.'
                  : 'Dedicated workflow for logging plate numbers, managing wash bays, and automatically calculating washer commissions.'}
              </p>
              <ul className="mt-4 space-y-2 text-xs text-slate-600 font-medium">
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-cyan-600" /> {isSwahili ? 'Namba za Magari (Plate Numbers)' : 'Vehicle Plate Number Tracking'}</li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-cyan-600" /> {isSwahili ? 'Tume ya Kila Muoshaji Gari' : 'Per-Washer Commission Reports'}</li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-cyan-600" /> {isSwahili ? 'Kadi za Uoshaji (Loyalty Cards)' : 'Customer Loyalty Wash Cards'}</li>
              </ul>
            </div>

            {/* Card 3: Pharmacy */}
            <div className="p-8 rounded-3xl bg-slate-50 border border-slate-200/80 hover:border-rose-500/40 hover:shadow-xl transition-all group">
              <div className="w-14 h-14 rounded-2xl bg-rose-600 text-white flex items-center justify-center shadow-lg shadow-rose-600/20 mb-6 group-hover:scale-110 transition-transform">
                <Pill className="w-7 h-7" />
              </div>
              <h3 className="text-xl font-bold text-slate-900">{isSwahili ? 'Duka la Dawa (Pharmacy)' : 'Pharmacy & Drugstore'}</h3>
              <p className="text-slate-600 text-sm mt-2 leading-relaxed">
                {isSwahili
                  ? 'Usimamizi wa dawa zenye masharti, arifa za dawa kuisha muda (Expiry dates), na hifadhi ya maagizo ya daktari.'
                  : 'Manage controlled medications, receive early expiry alerts, track batch numbers, and store prescription verifications.'}
              </p>
              <ul className="mt-4 space-y-2 text-xs text-slate-600 font-medium">
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-rose-600" /> {isSwahili ? 'Arifa za Tarehe za Expiry' : 'Expiry Date Alerts'}</li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-rose-600" /> {isSwahili ? 'Ufuatiliaji wa Batch Numbers' : 'Batch & Lot Tracking'}</li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-rose-600" /> {isSwahili ? 'Uthibitisho wa Maagizo ya Daktari' : 'Prescription Verification'}</li>
              </ul>
            </div>

            {/* Card 4: Restaurant & Bar */}
            <div className="p-8 rounded-3xl bg-slate-50 border border-slate-200/80 hover:border-amber-500/40 hover:shadow-xl transition-all group">
              <div className="w-14 h-14 rounded-2xl bg-amber-600 text-white flex items-center justify-center shadow-lg shadow-amber-600/20 mb-6 group-hover:scale-110 transition-transform">
                <Utensils className="w-7 h-7" />
              </div>
              <h3 className="text-xl font-bold text-slate-900">{isSwahili ? 'Mkahawa & Baa (Restaurant)' : 'Restaurant, Café & Bar'}</h3>
              <p className="text-slate-600 text-sm mt-2 leading-relaxed">
                {isSwahili
                  ? 'Kugawa meza, kupokea oda za mezani, kupeleka oda jikoni (KDS Display), na kugawa bili za vinywaji na vyakula.'
                  : 'Assign tables, capture dine-in orders, send tickets straight to the Kitchen Display Screen (KDS), and manage open tabs.'}
              </p>
              <ul className="mt-4 space-y-2 text-xs text-slate-600 font-medium">
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-amber-600" /> Table & Dining Management</li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-amber-600" /> Kitchen Display Screen (KDS)</li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-amber-600" /> {isSwahili ? 'Oda za Takeaway & Dine-In' : 'Takeaway & Dine-In Orders'}</li>
              </ul>
            </div>

            {/* Card 5: Microfinance & Loans */}
            <div className="p-8 rounded-3xl bg-slate-50 border border-slate-200/80 hover:border-indigo-500/40 hover:shadow-xl transition-all group">
              <div className="w-14 h-14 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-lg shadow-indigo-600/20 mb-6 group-hover:scale-110 transition-transform">
                <Landmark className="w-7 h-7" />
              </div>
              <h3 className="text-xl font-bold text-slate-900">{isSwahili ? 'Vikoba & Mikopo (Microfinance)' : 'Microfinance & Lending'}</h3>
              <p className="text-slate-600 text-sm mt-2 leading-relaxed">
                {isSwahili
                  ? 'Kusimamia wakopaji, riba, faini za kuchelewa, mikataba, wadhamini, na ratiba ya marejesho ya kila wiki au kila mwezi.'
                  : 'Manage borrowers, interest rates, late penalties, contracts, guarantors, and weekly or monthly repayment schedules.'}
              </p>
              <ul className="mt-4 space-y-2 text-xs text-slate-600 font-medium">
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-indigo-600" /> {isSwahili ? 'Ratiba ya Marejesho & Faini' : 'Repayment Schedules & Penalties'}</li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-indigo-600" /> {isSwahili ? 'Hifadhi ya Mikataba na Wadhamini' : 'Contracts & Guarantor Records'}</li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-indigo-600" /> {isSwahili ? 'Ripoti ya Mkopo Uliobaki' : 'Outstanding Loan Balance Reports'}</li>
              </ul>
            </div>

            {/* Card 6: Multi-Store & Warehouse */}
            <div className="p-8 rounded-3xl bg-slate-50 border border-slate-200/80 hover:border-emerald-500/40 hover:shadow-xl transition-all group">
              <div className="w-14 h-14 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-lg shadow-emerald-600/20 mb-6 group-hover:scale-110 transition-transform">
                <Layers className="w-7 h-7" />
              </div>
              <h3 className="text-xl font-bold text-slate-900">{isSwahili ? 'Stoo & Matawi Mengi (Multi-Store)' : 'Multi-Branch & Warehouse'}</h3>
              <p className="text-slate-600 text-sm mt-2 leading-relaxed">
                {isSwahili
                  ? 'Simamia maduka yako yote au stoo kuu kwa akaunti moja. Hamisha bidhaa kutoka stoo kwenda duka bila makosa.'
                  : 'Control all your branches and main warehouses from one account. Transfer stock cleanly between locations without errors.'}
              </p>
              <ul className="mt-4 space-y-2 text-xs text-slate-600 font-medium">
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-emerald-600" /> Stock Transfer & Movement</li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-emerald-600" /> {isSwahili ? 'Ripoti za Pamoja (Consolidated)' : 'Consolidated Branch Reports'}</li>
                <li className="flex items-center gap-2"><Check className="w-4 h-4 text-emerald-600" /> {isSwahili ? 'Ruhusa Maalum kwa Kila Mfanyakazi' : 'Role-Based Staff Permissions'}</li>
              </ul>
            </div>

          </div>

        </div>
      </section>

      {/* =========================================================================
          PRICING & PACKAGES SECTION
      ========================================================================= */}
      <section id="bei" className="py-20 bg-slate-50 border-t border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          
          <div className="text-center max-w-3xl mx-auto mb-16">
            <span className="px-3.5 py-1.5 rounded-full bg-blue-100 text-blue-700 text-xs font-bold uppercase tracking-wider">
              {isSwahili ? 'Gharama na Vifurushi' : 'Pricing & Packages'}
            </span>
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black tracking-tight text-slate-900 mt-3">
              {isSwahili ? 'Bei Nafuu, Malipo Rahisi kwa Simu' : 'Affordable Plans, Simple Mobile Payments'}
            </h2>
            <p className="text-slate-600 text-sm sm:text-base mt-3">
              {isSwahili ? (
                <>
                  Lipia kila mwezi kwa <strong>M-Pesa, Tigo Pesa, Airtel Money au HaloPesa</strong>. Hakuna gharama zilizofichwa.
                </>
              ) : (
                <>
                  Pay flexibly using <strong>M-Pesa, Tigo Pesa, Airtel Money or HaloPesa</strong>. Zero hidden fees.
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap justify-center gap-6 lg:gap-8">
            {landingPlans.map((plan) => {
              const isHighlighted = Boolean(plan.popular);
              const periodLabel = isSwahili
                ? plan.id === 'TRIAL'
                  ? `/ siku ${plan.durationDays}`
                  : plan.id === 'MONTHLY'
                  ? '/ mwezi'
                  : plan.id === 'QUARTERLY'
                  ? '/ miezi 3'
                  : plan.id === 'SEMI_ANNUAL'
                  ? '/ miezi 6'
                  : '/ mwaka'
                : plan.id === 'TRIAL'
                ? `/ ${plan.durationDays} days`
                : plan.id === 'MONTHLY'
                ? '/ month'
                : plan.id === 'QUARTERLY'
                ? '/ 3 months'
                : plan.id === 'SEMI_ANNUAL'
                ? '/ 6 months'
                : '/ year';

              const badgeLabel = isSwahili
                ? plan.id === 'TRIAL'
                  ? 'Kuanzia'
                  : plan.id === 'MONTHLY'
                  ? 'Kila Mwezi'
                  : plan.id === 'QUARTERLY'
                  ? 'Robo Mwaka'
                  : plan.id === 'SEMI_ANNUAL'
                  ? 'Nusu Mwaka'
                  : 'Kila Mwaka'
                : plan.id === 'TRIAL'
                ? 'Starter'
                : plan.id === 'MONTHLY'
                ? 'Monthly'
                : plan.id === 'QUARTERLY'
                ? 'Quarterly'
                : plan.id === 'SEMI_ANNUAL'
                ? 'Semi-Annual'
                : 'Annual';

              const usersLimitLabel =
                plan.maxUsers <= 0
                  ? (isSwahili ? 'Bila Kikomo' : 'Unlimited')
                  : `${plan.maxUsers.toLocaleString()}`;
              const branchesLimitLabel =
                plan.maxBranches <= 0
                  ? (isSwahili ? 'Bila Kikomo' : 'Unlimited')
                  : `${plan.maxBranches.toLocaleString()}`;
              const itemsLimitLabel =
                plan.maxItems <= 0
                  ? (isSwahili ? 'Bila Kikomo' : 'Unlimited')
                  : `${plan.maxItems.toLocaleString()}`;

              const planTitle = isSwahili ? plan.nameSw : plan.name;
              const planTagline = isSwahili ? plan.tagline : (plan.taglineEn || plan.tagline);
              const planFeatures = isSwahili ? plan.features : (plan.featuresEn || plan.features);

              return (
                <div
                  key={plan.id}
                  className={`w-full md:w-[calc(50%-0.75rem)] lg:w-[calc(33.333%-1.4rem)] p-7 sm:p-8 rounded-3xl flex flex-col justify-between relative transition-all ${
                    isHighlighted
                      ? 'bg-blue-600 text-white shadow-xl shadow-blue-600/25 lg:-translate-y-2'
                      : 'bg-white border border-slate-200 shadow-sm text-slate-900'
                  }`}
                >
                  {isHighlighted && (
                    <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 bg-amber-400 text-slate-950 font-black text-[10px] uppercase px-3 py-1 rounded-full shadow-sm whitespace-nowrap">
                      {isSwahili ? 'Inapendekezwa Zaidi' : 'Most Popular'}
                    </div>
                  )}

                  <div>
                    <span className={`text-xs font-bold uppercase tracking-wider ${isHighlighted ? 'text-blue-200' : 'text-slate-500'}`}>
                      {badgeLabel}
                    </span>
                    <h3 className={`text-2xl font-black mt-1 ${isHighlighted ? 'text-white' : 'text-slate-900'}`}>
                      {planTitle}
                    </h3>
                    <p className={`text-xs mt-1 ${isHighlighted ? 'text-blue-100' : 'text-slate-500'}`}>
                      {planTagline}
                    </p>

                    <div className="mt-5 mb-5">
                      <span className={`text-3xl sm:text-4xl font-black ${isHighlighted ? 'text-white' : 'text-slate-900'}`}>
                        {plan.id === 'TRIAL' || plan.priceTZS <= 0 ? (isSwahili ? 'BURE' : 'FREE') : formatTZSCurrency(plan.priceTZS)}
                      </span>
                      <span className={`text-xs ml-1 ${isHighlighted ? 'text-blue-200' : 'text-slate-500'}`}>
                        {periodLabel}
                      </span>
                    </div>

                    {/* Vendor-configured Package Resource Limits (Users, Branches, Items) */}
                    <div className={`grid grid-cols-3 gap-2 mb-5 p-3 rounded-2xl border ${
                      isHighlighted
                        ? 'bg-blue-700/60 border-blue-400/30'
                        : 'bg-slate-50 border-slate-200/80'
                    }`}>
                      <div className="text-center">
                        <div className={`flex items-center justify-center gap-1 text-[10px] font-bold uppercase ${isHighlighted ? 'text-blue-200' : 'text-slate-500'}`}>
                          <Users className="w-3 h-3" />
                          <span>{isSwahili ? 'Watumiaji' : 'Users'}</span>
                        </div>
                        <p className={`text-xs font-black mt-0.5 ${isHighlighted ? 'text-white' : 'text-slate-900'}`}>
                          {usersLimitLabel}
                        </p>
                      </div>
                      <div className={`text-center border-x ${isHighlighted ? 'border-blue-400/30' : 'border-slate-200'}`}>
                        <div className={`flex items-center justify-center gap-1 text-[10px] font-bold uppercase ${isHighlighted ? 'text-blue-200' : 'text-slate-500'}`}>
                          <Layers className="w-3 h-3" />
                          <span>{isSwahili ? 'Matawi' : 'Branches'}</span>
                        </div>
                        <p className={`text-xs font-black mt-0.5 ${isHighlighted ? 'text-white' : 'text-slate-900'}`}>
                          {branchesLimitLabel}
                        </p>
                      </div>
                      <div className="text-center">
                        <div className={`flex items-center justify-center gap-1 text-[10px] font-bold uppercase ${isHighlighted ? 'text-blue-200' : 'text-slate-500'}`}>
                          <Package className="w-3 h-3" />
                          <span>{isSwahili ? 'Bidhaa' : 'Items'}</span>
                        </div>
                        <p className={`text-xs font-black mt-0.5 ${isHighlighted ? 'text-white' : 'text-slate-900'}`}>
                          {itemsLimitLabel}
                        </p>
                      </div>
                    </div>

                    <ul className={`space-y-3 text-xs ${isHighlighted ? 'text-blue-50' : 'text-slate-600'}`}>
                      {planFeatures.map((feat, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <CheckCircle2 className={`w-4 h-4 shrink-0 mt-0.5 ${isHighlighted ? 'text-amber-300' : 'text-emerald-500'}`} />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {plan.id === 'TRIAL' ? (
                    <button
                      onClick={handleOpenRegister}
                      className="mt-8 w-full py-3.5 rounded-xl border-2 border-slate-300 hover:border-blue-600 text-slate-800 hover:text-blue-600 font-bold text-sm transition-all text-center"
                    >
                      {isSwahili ? 'Anza Sasa Bure' : 'Start Free Now'}
                    </button>
                  ) : (
                    <button
                      onClick={() => {
                        if (!isUserLoggedIn) {
                          try {
                            sessionStorage.setItem('nexus_pending_package_plan', plan.id);
                          } catch {}
                          onGoToPOS();
                          return;
                        }
                        setSelectedModalPlan(plan.id);
                        setIsPaymentModalOpen(true);
                      }}
                      className={`mt-8 w-full py-3.5 rounded-xl font-extrabold text-sm transition-all text-center ${
                        isHighlighted
                          ? 'bg-white hover:bg-blue-50 text-blue-900 shadow-md'
                          : 'border-2 border-slate-300 hover:border-blue-600 text-slate-800 hover:text-blue-600 font-bold'
                      }`}
                    >
                      {isSwahili ? `Chagua ${plan.nameSw}` : `Choose ${plan.name}`}
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Mobile Money Acceptance Banner */}
          <div className="mt-12 p-6 rounded-3xl bg-white border border-slate-200 max-w-4xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 flex items-center justify-center text-blue-600">
                <CreditCard className="w-6 h-6" />
              </div>
              <div>
                <p className="font-bold text-sm text-slate-900">
                  {isSwahili ? 'Malipo Yote Yanapokelewa Moja kwa Moja kwa Simu ya Mkononi' : 'All Payments Accepted Directly via Mobile Money'}
                </p>
                <p className="text-xs text-slate-500">
                  {isSwahili ? 'M-Pesa (Vodacom), Tigo Pesa, Airtel Money na HaloPesa.' : 'M-Pesa (Vodacom), Tigo Pesa, Airtel Money, and HaloPesa.'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-700 bg-slate-100 px-3 py-1 rounded-lg">Vodacom</span>
              <span className="text-xs font-bold text-slate-700 bg-slate-100 px-3 py-1 rounded-lg">Tigo</span>
              <span className="text-xs font-bold text-slate-700 bg-slate-100 px-3 py-1 rounded-lg">Airtel</span>
              <span className="text-xs font-bold text-slate-700 bg-slate-100 px-3 py-1 rounded-lg">Halotel</span>
            </div>
          </div>

        </div>
      </section>

      {/* =========================================================================
          DOWNLOAD APP SECTION
      ========================================================================= */}
      <section id="pakua" className="py-20 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          
          <div className="bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 rounded-[3rem] p-8 sm:p-12 md:p-16 text-white relative overflow-hidden shadow-2xl">
            
            {/* Background Glow */}
            <div className="absolute top-0 right-0 w-96 h-96 bg-blue-600/20 rounded-full blur-3xl pointer-events-none"></div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center relative z-10">
              
              <div className="lg:col-span-7 space-y-6">
                <span className="px-3.5 py-1.5 rounded-full bg-blue-500/20 text-blue-300 text-xs font-bold uppercase tracking-wider">
                  {isSwahili ? 'Upatikanaji Kwenye Vifaa Vyote' : 'Available on Every Device'}
                </span>
                <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-white tracking-tight leading-tight">
                  {isSwahili ? 'Pakua Programu ya NEXUS POS Kwenye Simu au Kompyuta Yako' : 'Run NEXUS POS on Your Phone, Tablet, or Desktop'}
                </h2>
                <p className="text-slate-300 text-sm sm:text-base leading-relaxed">
                  {isSwahili
                    ? 'Endesha biashara yako kwa simu ya mkononi (Android au iPhone), kompyuta kibao (Tablet), au kompyuta ya mezani (Windows PC au Mac). Data yako inasawazishwa mara moja kwenye wingu (Cloud).'
                    : 'Manage your business from Android, iPhone, Tablet, Windows PC, or Mac. Your sales, stock, and branch records stay synced automatically in the cloud.'}
                </p>

                {/* Download Buttons */}
                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <a
                    href="https://play.google.com/store"
                    target="_blank"
                    rel="noreferrer"
                    className="px-6 py-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-bold text-sm flex items-center gap-3 transition-all hover:scale-105"
                  >
                    <Smartphone className="w-5 h-5 text-emerald-400" />
                    <div className="text-left">
                      <p className="text-[10px] text-slate-400 uppercase leading-none">{isSwahili ? 'Pakua Kwenye' : 'Get it on'}</p>
                      <p className="font-bold text-xs mt-0.5">Google Play Store</p>
                    </div>
                  </a>

                  <a
                    href="https://apps.apple.com"
                    target="_blank"
                    rel="noreferrer"
                    className="px-6 py-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-bold text-sm flex items-center gap-3 transition-all hover:scale-105"
                  >
                    <Apple className="w-5 h-5 text-white" />
                    <div className="text-left">
                      <p className="text-[10px] text-slate-400 uppercase leading-none">{isSwahili ? 'Inapatikana Kwenye' : 'Download on'}</p>
                      <p className="font-bold text-xs mt-0.5">Apple App Store</p>
                    </div>
                  </a>

                  <button
                    onClick={onGoToPOS}
                    className="px-6 py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm flex items-center gap-3 transition-all shadow-lg shadow-blue-600/30 hover:scale-105"
                  >
                    <Monitor className="w-5 h-5" />
                    <div className="text-left">
                      <p className="text-[10px] text-blue-200 uppercase leading-none">{isSwahili ? 'Tumia Moja kwa Moja' : 'Launch Directly'}</p>
                      <p className="font-bold text-xs mt-0.5">Web & Desktop POS</p>
                    </div>
                  </button>
                </div>
              </div>

              <div className="lg:col-span-5 flex items-center justify-center">
                <div className="p-6 bg-white/10 backdrop-blur-md rounded-3xl border border-white/10 max-w-sm w-full space-y-4 text-center">
                  <div className="w-16 h-16 bg-blue-500 rounded-2xl flex items-center justify-center text-white mx-auto shadow-lg shadow-blue-500/30">
                    <Download className="w-8 h-8" />
                  </div>
                  <h4 className="text-lg font-bold text-white">{isSwahili ? 'Usanidi Rahisi na wa Haraka' : 'Fast & Effortless Setup'}</h4>
                  <p className="text-xs text-slate-300">
                    {isSwahili
                      ? 'Hauhitaji utaalamu mkubwa. Fungua akaunti, weka majina ya bidhaa zako, na uanze kutoa risiti ndani ya dakika 5 pekee!'
                      : 'No technical expertise required. Create your account, add your products or services, and start printing receipts in under 5 minutes!'}
                  </p>
                  <button
                    onClick={handleOpenRegister}
                    className="w-full py-3 rounded-xl bg-white text-slate-950 font-black text-xs uppercase tracking-wider hover:bg-blue-50 transition-colors"
                  >
                    {isSwahili ? 'Sajili Biashara Sasa' : 'Register Business Now'}
                  </button>
                </div>
              </div>

            </div>

          </div>

        </div>
      </section>

      {/* =========================================================================
          ABOUT US SECTION (Vendor Managed)
      ========================================================================= */}
      <section id="kuhusu" className="py-20 bg-white border-t border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7 space-y-5">
              <span className="inline-block px-3.5 py-1.5 rounded-full bg-blue-100 text-blue-700 text-xs font-bold uppercase tracking-wider">
                {aboutBadgeText}
              </span>
              <h2 className="text-3xl sm:text-4xl font-black tracking-tight text-slate-900 leading-tight">
                {aboutTitleText}
              </h2>
              {aboutDescriptionText && (
                <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
                  {aboutDescriptionText}
                </p>
              )}
              {aboutMissionText && (
                <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200/80">
                  <p className="text-xs font-bold uppercase tracking-wider text-blue-700 mb-1">
                    {isSwahili ? 'Dhamira Yetu' : 'Our Mission'}
                  </p>
                  <p className="text-sm text-slate-700 leading-relaxed">{aboutMissionText}</p>
                </div>
              )}
            </div>

            <div className="lg:col-span-5 bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 text-white rounded-3xl p-8 shadow-xl space-y-5">
              <h3 className="text-lg font-black flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-400" />
                <span>{isSwahili ? 'Kwa Nini Wamiliki Wanatuchagua' : 'Why Business Owners Choose Us'}</span>
              </h3>
              <ul className="space-y-3.5 text-sm text-slate-200">
                {aboutHighlightsList.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <div className="pt-3 border-t border-white/10 flex flex-wrap gap-3">
                <button
                  onClick={handleOpenRegister}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs transition-all"
                >
                  {isSwahili ? 'Fungua Akaunti Bure' : 'Create Free Account'}
                </button>
                <button
                  onClick={() => scrollToSection('wasiliana')}
                  className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs transition-all"
                >
                  {isSwahili ? 'Wasiliana Nasi' : 'Contact Us'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          CONTACT US SECTION (Vendor Managed)
      ========================================================================= */}
      <section id="wasiliana" className="py-20 bg-slate-50 border-t border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          
          <div className="text-center max-w-3xl mx-auto mb-16">
            <span className="px-3.5 py-1.5 rounded-full bg-blue-100 text-blue-700 text-xs font-bold uppercase tracking-wider">
              {isSwahili ? 'Msaada na Mawasiliano' : 'Support & Inquiries'}
            </span>
            <h2 className="text-3xl sm:text-4xl md:text-5xl font-black tracking-tight text-slate-900 mt-3">
              {isSwahili ? 'Wasiliana na Timu ya NEXUS POS' : 'Get in Touch with the NEXUS POS Team'}
            </h2>
            <p className="text-slate-600 text-sm sm:text-base mt-3">
              {isSwahili
                ? 'Unahitaji maelekezo (Demo), unataka kufungiwa ofisini au una maswali? Timu yetu iko tayari kukusaidia.'
                : 'Need a live demo, on-site installation, or have questions? Our team is ready to help.'}
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 max-w-5xl mx-auto">
            
            {/* Contact Details Cards */}
            <div className="lg:col-span-5 space-y-4">
              
              <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs flex items-start gap-4">
                <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <MapPin className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="font-bold text-slate-900 text-sm">{locationTitleText}</h4>
                  <p className="text-xs text-slate-600 mt-1">{siteInfo.locationAddress || 'Sinza Kumekucha / Sinza Palestina'}</p>
                  <p className="text-xs text-slate-500">{siteInfo.locationCity || 'Dar es Salaam, Tanzania'}</p>
                  {safeMapUrl && (
                    <a
                      href={safeMapUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:underline mt-1.5"
                    >
                      <span>{isSwahili ? 'Fungua Ramani' : 'Open Map'}</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>

              <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs flex items-start gap-4">
                <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <Phone className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="font-bold text-slate-900 text-sm">{isSwahili ? 'Simu & WhatsApp' : 'Phone & WhatsApp'}</h4>
                  <p className="text-xs text-slate-800 font-bold mt-1">{siteInfo.contactPhone || '+255 656 040 073'}</p>
                  {siteInfo.contactWhatsApp && siteInfo.contactWhatsApp !== siteInfo.contactPhone && (
                    <p className="text-xs text-emerald-700 font-semibold">WhatsApp: {siteInfo.contactWhatsApp}</p>
                  )}
                  <p className="text-xs text-slate-500">{isSwahili ? 'Inapatikana masaa ya kazi' : 'Available during business hours'}</p>
                </div>
              </div>

              <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs flex items-start gap-4">
                <div className="w-12 h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                  <Mail className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="font-bold text-slate-900 text-sm">{isSwahili ? 'Barua Pepe (Email)' : 'Email Address'}</h4>
                  <p className="text-xs text-slate-800 font-bold mt-1">{siteInfo.contactEmail || 'customercare@nexuspos.co.tz'}</p>
                  <p className="text-xs text-slate-500">{isSwahili ? 'Msaada na ushirikiano wa kibiashara' : 'Support & business partnerships'}</p>
                </div>
              </div>

              <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs flex items-start gap-4">
                <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                  <Clock className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="font-bold text-slate-900 text-sm">{isSwahili ? 'Muda wa Kazi' : 'Working Hours'}</h4>
                  <p className="text-xs text-slate-600 mt-1">{workingHoursText}</p>
                  <p className="text-xs text-slate-500">{weekendHoursText}</p>
                </div>
              </div>

            </div>

            {/* Contact Form */}
            <div className="lg:col-span-7 bg-white p-8 rounded-3xl border border-slate-200 shadow-sm">
              <h3 className="text-xl font-bold text-slate-900 mb-2">
                {isSwahili ? 'Tutumie Ujumbe / Omba Demo' : 'Send Us a Message / Request a Demo'}
              </h3>
              <p className="text-xs text-slate-500 mb-6">
                {isSwahili
                  ? 'Jaza fomu hapa chini na afisa wetu atakupigia ndani ya dakika 15.'
                  : 'Fill out the form below and our specialist will reach out within 15 minutes.'}
              </p>

              {contactSubmitted ? (
                <div className="p-6 rounded-2xl bg-emerald-50 border border-emerald-200 text-center space-y-2">
                  <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
                  <h4 className="font-bold text-emerald-900">{isSwahili ? 'Ujumbe Wako Umepokelewa!' : 'Message Received!'}</h4>
                  <p className="text-xs text-emerald-700">
                    {isSwahili
                      ? 'Asante sana! Afisa wetu wa huduma kwa wateja atawasiliana nawe hivi punde.'
                      : 'Thank you! Our customer care representative will contact you shortly.'}
                  </p>
                </div>
              ) : (
                <form onSubmit={handleContactSubmit} className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-600 mb-1.5">
                      {isSwahili ? 'Jina Lako Kamili' : 'Your Full Name'}
                    </label>
                    <input
                      type="text"
                      required
                      value={contactForm.name}
                      onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                      placeholder={isSwahili ? 'Mfano: Juma Rashid' : 'e.g. Juma Rashid'}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-blue-600"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold uppercase text-slate-600 mb-1.5">
                        {isSwahili ? 'Namba ya Simu / WhatsApp' : 'Phone / WhatsApp Number'}
                      </label>
                      <input
                        type="tel"
                        required
                        value={contactForm.phone}
                        onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
                        placeholder="07XXXXXXXX"
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold uppercase text-slate-600 mb-1.5">
                        {isSwahili ? 'Aina ya Biashara' : 'Business Type'}
                      </label>
                      <select
                        value={contactForm.businessType}
                        onChange={(e) => setContactForm({ ...contactForm, businessType: e.target.value })}
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-blue-600 font-medium"
                      >
                        <option value="RETAIL">{isSwahili ? 'Duka la Rejareja / Supermarket' : 'Retail Shop / Supermarket'}</option>
                        <option value="CAR_WASH">{isSwahili ? 'Osha Gari (Car Wash)' : 'Car Wash & Detailing'}</option>
                        <option value="PHARMACY">{isSwahili ? 'Famasi / Duka la Dawa' : 'Pharmacy / Drugstore'}</option>
                        <option value="RESTAURANT">{isSwahili ? 'Mkahawa & Baa' : 'Restaurant & Bar'}</option>
                        <option value="MICROFINANCE">{isSwahili ? 'Vikoba & Taasisi ya Mikopo' : 'Microfinance & Lending'}</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-600 mb-1.5">
                      {isSwahili ? 'Ujumbe au Swali Lako' : 'Your Message or Question'}
                    </label>
                    <textarea
                      rows={3}
                      value={contactForm.message}
                      onChange={(e) => setContactForm({ ...contactForm, message: e.target.value })}
                      placeholder={isSwahili
                        ? 'Tueleze kuhusu biashara yako na jinsi tunavyoweza kukusaidia...'
                        : 'Tell us about your business and how we can help...'}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-blue-600"
                    ></textarea>
                  </div>

                  <button
                    type="submit"
                    className="w-full py-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-sm shadow-md shadow-blue-600/25 transition-all"
                  >
                    {isSwahili ? 'Tuma Ujumbe Sasa' : 'Send Message Now'}
                  </button>
                </form>
              )}
            </div>

          </div>

        </div>
      </section>

      {/* =========================================================================
          FOOTER
      ========================================================================= */}
      <footer className="bg-slate-950 text-white py-12 border-t border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8 pb-12 border-b border-slate-800/80">
            
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-blue-600 flex items-center justify-center text-white">
                  <Sparkles className="w-4 h-4" />
                </div>
                <span className="text-xl font-black text-white">NEXUS.POS</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                {isSwahili
                  ? `Mfumo wa kisasa wa POS na Usimamizi wa Biashara. ${[siteInfo.locationAddress, siteInfo.locationCity].filter(Boolean).join(', ') || 'Dar es Salaam, Tanzania'}.`
                  : `Modern POS & Business Management Platform. ${[siteInfo.locationAddress, siteInfo.locationCity].filter(Boolean).join(', ') || 'Dar es Salaam, Tanzania'}.`}
              </p>
              {siteInfo.contactPhone && (
                <p className="text-xs text-slate-400">{siteInfo.contactPhone} • {siteInfo.contactEmail}</p>
              )}
            </div>

            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-3">
                {isSwahili ? 'Huduma za Mfumo' : 'System Solutions'}
              </h4>
              <ul className="space-y-2 text-xs text-slate-400">
                <li><a href="#huduma" className="hover:text-white">{isSwahili ? 'Usimamizi wa Duka (POS)' : 'Retail & Supermarket POS'}</a></li>
                <li><a href="#huduma" className="hover:text-white">{isSwahili ? 'Osha Gari (Car Wash)' : 'Car Wash & Detailing'}</a></li>
                <li><a href="#huduma" className="hover:text-white">{isSwahili ? 'Duka la Dawa (Pharmacy)' : 'Pharmacy & Drugstore'}</a></li>
                <li><a href="#huduma" className="hover:text-white">{isSwahili ? 'Mkahawa & Baa (Restaurant)' : 'Restaurant & Bar'}</a></li>
                <li><a href="#huduma" className="hover:text-white">{isSwahili ? 'Vikoba & Mikopo (Microfinance)' : 'Microfinance & Lending'}</a></li>
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-3">
                {isSwahili ? 'Kurasa Muhimu' : 'Quick Links'}
              </h4>
              <ul className="space-y-2 text-xs text-slate-400">
                <li><button onClick={() => scrollToSection('home')} className="hover:text-white">{isSwahili ? 'Mwanzo' : 'Home'}</button></li>
                <li><button onClick={() => scrollToSection('kuhusu')} className="hover:text-white">{isSwahili ? 'Kuhusu Sisi' : 'About Us'}</button></li>
                <li><button onClick={() => scrollToSection('bei')} className="hover:text-white">{isSwahili ? 'Bei & Vifurushi' : 'Pricing & Plans'}</button></li>
                <li><button onClick={() => scrollToSection('pakua')} className="hover:text-white">{isSwahili ? 'Pakua Programu' : 'Download App'}</button></li>
                <li><button onClick={() => scrollToSection('wasiliana')} className="hover:text-white">{isSwahili ? 'Wasiliana Nasi' : 'Contact Us'}</button></li>
                <li><button onClick={onGoToPOS} className="hover:text-blue-400 font-bold">{isUserLoggedIn ? (isSwahili ? 'Fungua POS App' : 'Open POS App') : (isSwahili ? 'Ingia kwenye POS' : 'Sign In to POS')}</button></li>
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-3">
                {isSwahili ? 'Malipo ya Simu (M-Pesa / Tigo)' : 'Mobile Payments (M-Pesa / Tigo)'}
              </h4>
              <p className="text-xs text-slate-400 mb-3">
                {isSwahili
                  ? 'Inakubali malipo ya moja kwa moja ya M-Pesa, Tigo Pesa, Airtel Money na HaloPesa.'
                  : 'Accepts direct payments via M-Pesa, Tigo Pesa, Airtel Money, and HaloPesa.'}
              </p>
              <div className="flex flex-wrap gap-2 text-[10px] text-slate-300 font-bold">
                <span className="bg-slate-900 border border-slate-700 px-2 py-1 rounded">M-Pesa 🔴</span>
                <span className="bg-slate-900 border border-slate-700 px-2 py-1 rounded">Tigo Pesa 🔵</span>
                <span className="bg-slate-900 border border-slate-700 px-2 py-1 rounded">Airtel 🔴</span>
                <span className="bg-slate-900 border border-slate-700 px-2 py-1 rounded">HaloPesa 🟠</span>
              </div>
            </div>

          </div>

          <div className="pt-8 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-500 gap-4">
            <p>&copy; {new Date().getFullYear()} NEXUS POS Company Limited. {isSwahili ? 'Haki zote zimehifadhiwa.' : 'All rights reserved.'}</p>
            <p className="flex items-center gap-2">
              <span>{isSwahili ? 'Imebuniwa na kuendeshwa Tanzania' : 'Built & operated in Tanzania'}</span>
              <span>🇹🇿</span>
            </p>
          </div>

        </div>
      </footer>

      {/* Register Business Modal */}
      <RegisterBusinessModal
        isOpen={isRegisterModalOpen}
        onClose={() => setIsRegisterModalOpen(false)}
        onRegisteredSuccess={() => {
          onGoToPOS();
        }}
      />

      {/* Subscription / DaliPay Payment Modal */}
      <SubscriptionPaymentModal
        isOpen={isPaymentModalOpen}
        onClose={() => setIsPaymentModalOpen(false)}
        defaultPlan={selectedModalPlan}
      />

    </div>
  );
};
