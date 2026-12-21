import React, { useState } from 'react';
import { useStore } from '../context/StoreContext';
import { Lock, Crown, ArrowRight, ShieldCheck, Smartphone, KeyRound, Sparkles, AlertTriangle } from 'lucide-react';
import { SubscriptionPaymentModal } from './SubscriptionPaymentModal';

interface LicenseGateProps {
  children: React.ReactNode;
}

const LicenseGate: React.FC<LicenseGateProps> = ({ children }) => {
  const { isLicenseExpired, activatePro, logout, user, settings, openSubscriptionModal, isSubscriptionModalOpen, closeSubscriptionModal } = useStore();
  const [licenseKey, setLicenseKey] = useState('');
  const [error, setError] = useState('');
  const [showManualKey, setShowManualKey] = useState(false);

  // If user is not logged in, we don't block (login screen handles authentication)
  // Or if license/subscription is valid, render children
  if (!user || !isLicenseExpired) {
    return <>{children}</>;
  }

  const handleActivation = (e: React.FormEvent) => {
    e.preventDefault();
    if (activatePro(licenseKey)) {
        // Handled by context state update
    } else {
        setError('Nambari ya leseni si sahihi. Tafadhali hakiki au lipia kwa simu.');
    }
  };

  const isSwahili = settings?.language === 'sw';
  const planName = settings?.subscription?.plan || 'Kifurushi cha Kawaida';

  return (
    <>
      <div className="fixed inset-0 z-[100] bg-[#0F172A]/90 backdrop-blur-md flex items-center justify-center p-4">
        <div className="bg-[#1E293B] text-white rounded-[2.5rem] max-w-lg w-full p-8 shadow-2xl relative overflow-hidden text-center border border-white/10 animate-in fade-in zoom-in-95">
          
          {/* Top Gradient */}
          <div className="absolute top-0 left-0 w-full h-2.5 bg-gradient-to-r from-amber-500 via-rose-500 to-indigo-500"></div>

          <div className="w-20 h-20 bg-amber-500/10 border-2 border-amber-500/30 rounded-full flex items-center justify-center mx-auto mb-6 relative">
            <Lock className="w-9 h-9 text-amber-400" />
            <div className="absolute -top-1 -right-1 bg-gradient-to-tr from-amber-500 to-orange-500 rounded-full p-1.5 border-2 border-[#1E293B] shadow-sm">
              <Crown className="w-4 h-4 text-white" />
            </div>
          </div>

          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/20 text-rose-300 text-xs font-bold uppercase tracking-wider mb-2">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Muda wa Kifurushi Umekwisha</span>
          </div>

          <h1 className="text-2xl md:text-3xl font-extrabold text-white mb-2">
            {isSwahili ? 'Kifurushi Kimeisha Muda Wake' : 'Subscription Expired'}
          </h1>
          <p className="text-gray-400 text-sm mb-6 max-w-sm mx-auto">
            {isSwahili
              ? `Muda wa matumizi wa ${settings?.storeName || 'Nexus POS'} umefikia kikomo. Tafadhali lipia kifurushi cha mwezi kwa M-Pesa, Tigo, Airtel au HaloPesa ili kuendelea kutumia mfumo.`
              : 'Your active subscription period has ended. Renew now with mobile money (M-Pesa, Tigo, Airtel, HaloPesa) to unlock all professional features.'}
          </p>

          {/* Primary Action: Instant Mobile Renewal */}
          <div className="space-y-3 mb-6">
            <button
              type="button"
              onClick={openSubscriptionModal}
              className="w-full bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-extrabold py-4 px-6 rounded-2xl shadow-xl shadow-blue-500/30 flex items-center justify-center gap-3 transition-all active:scale-[0.98] text-base group"
            >
              <Smartphone className="w-5 h-5 group-hover:scale-110 transition-transform" />
              <span>Lipa Sasa kwa Simu (M-Pesa / Tigo / Airtel)</span>
              <ArrowRight className="w-4 h-4 ml-auto" />
            </button>

            <button
              type="button"
              onClick={() => setShowManualKey(!showManualKey)}
              className="text-xs text-blue-400 hover:text-blue-300 font-semibold py-2 transition-colors flex items-center justify-center gap-1.5 mx-auto"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>{showManualKey ? 'Ficha uwanja wa leseni' : 'Una leseni ya vocha au namba ya siri? Bofya hapa'}</span>
            </button>
          </div>

          {/* Manual Key Accordion */}
          {showManualKey && (
            <form onSubmit={handleActivation} className="space-y-3 text-left p-4 bg-white/5 rounded-2xl border border-white/5 animate-in fade-in slide-in-from-top-2 mb-6">
              <div>
                <label className="block text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1.5">
                  Ingiza Nambari ya Leseni
                </label>
                <input 
                  type="text" 
                  value={licenseKey}
                  onChange={(e) => { setLicenseKey(e.target.value); setError(''); }}
                  className="w-full px-4 py-3 bg-[#0F172A] border border-gray-700 rounded-xl focus:border-blue-500 focus:ring-0 outline-none font-mono text-center tracking-widest text-base uppercase text-white font-bold"
                  placeholder="NEXUS-PRO-XXXX"
                  autoFocus
                />
              </div>
              
              {error && (
                <div className="bg-rose-500/20 text-rose-300 p-2.5 rounded-xl text-xs font-medium text-center border border-rose-500/30">
                  {error}
                </div>
              )}

              <button 
                type="submit"
                className="w-full bg-white/10 hover:bg-white/20 text-white font-bold py-2.5 rounded-xl transition-all text-xs flex items-center justify-center gap-1.5"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Thibitisha Namba ya Leseni</span>
              </button>
            </form>
          )}

          {/* Logout Footer */}
          <div className="pt-4 border-t border-white/10">
            <button 
              onClick={() => logout()} 
              className="text-gray-400 hover:text-white text-xs font-semibold flex items-center justify-center mx-auto transition-colors gap-1.5"
            >
              <span>Toka kwenye mfumo (Log Out)</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Embedded Subscription Payment Modal */}
      <SubscriptionPaymentModal
        isOpen={isSubscriptionModalOpen}
        onClose={closeSubscriptionModal}
      />
    </>
  );
};

export default LicenseGate;
