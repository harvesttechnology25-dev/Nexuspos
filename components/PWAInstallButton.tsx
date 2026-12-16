import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  Smartphone,
  Monitor,
  Share,
  PlusSquare,
  MoreVertical,
  CheckCircle2,
  X,
  Apple,
  ExternalLink,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export type PWAInstallButtonVariant =
  | 'header'
  | 'mobile-header'
  | 'navbar'
  | 'mobile-menu'
  | 'login'
  | 'landing-android'
  | 'landing-ios'
  | 'landing-desktop';

interface PWAInstallButtonProps {
  language?: 'en' | 'sw';
  variant?: PWAInstallButtonVariant;
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  language = 'sw',
  variant = 'header',
  className = '',
}) => {
  const isSw = language === 'sw';
  const { isInstallable, isInstalled, isIOS, isAndroid, isInIframe, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [guideTab, setGuideTab] = useState<'android' | 'ios' | 'desktop'>(
    variant === 'landing-ios' ? 'ios' : variant === 'landing-desktop' ? 'desktop' : 'android'
  );
  const [installSuccess, setInstallSuccess] = useState(false);

  // Hide automatically when already running as an installed standalone PWA
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (variant === 'landing-ios') {
      setGuideTab('ios');
      setShowGuideModal(true);
      return;
    }

    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        setInstallSuccess(true);
        return;
      }
    }

    // Determine best default tab for manual instructions
    if (variant === 'landing-desktop') {
      setGuideTab('desktop');
    } else if (variant === 'landing-android') {
      setGuideTab('android');
    } else if (isIOS) {
      setGuideTab('ios');
    } else if (isAndroid) {
      setGuideTab('android');
    } else {
      setGuideTab('desktop');
    }
    setShowGuideModal(true);
  };

  const renderTrigger = () => {
    switch (variant) {
      case 'header':
        return (
          <button
            type="button"
            onClick={handleClick}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border border-blue-200 dark:border-blue-800 bg-blue-50/90 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 hover:bg-blue-600 hover:text-white dark:hover:bg-blue-600 dark:hover:text-white transition-all shadow-xs ${className}`}
            title={isSw ? 'Pakua & Sakinisha Nexus POS App kwenye kifaa chako' : 'Download & Install Nexus POS App on your device'}
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden md:inline">{isSw ? 'Pakua App' : 'Download App'}</span>
          </button>
        );

      case 'mobile-header':
        return (
          <button
            type="button"
            onClick={handleClick}
            className={`text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-2.5 py-1 rounded-lg transition-colors flex items-center gap-1 ${className}`}
            title={isSw ? 'Pakua App' : 'Download App'}
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>{isSw ? 'Pakua' : 'App'}</span>
          </button>
        );

      case 'navbar':
        return (
          <button
            type="button"
            onClick={handleClick}
            className={`px-3 2xl:px-3.5 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white border border-emerald-200 hover:border-emerald-600 text-xs 2xl:text-sm font-bold transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 ${className}`}
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>{isSw ? 'Pakua App' : 'Download App'}</span>
          </button>
        );

      case 'mobile-menu':
        return (
          <button
            type="button"
            onClick={handleClick}
            className={`w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors ${className}`}
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>{isSw ? 'Pakua Programu (Install App)' : 'Download & Install App'}</span>
          </button>
        );

      case 'login':
        return (
          <button
            type="button"
            onClick={handleClick}
            className={`inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-blue-200 dark:border-blue-800/80 bg-blue-50/80 dark:bg-blue-950/40 hover:bg-blue-600 hover:text-white text-blue-700 dark:text-blue-300 text-xs font-bold transition-all ${className}`}
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>{isSw ? 'Pakua App ya Simu / Kompyuta' : 'Download Mobile / Desktop App'}</span>
          </button>
        );

      case 'landing-android':
        return (
          <button
            type="button"
            onClick={handleClick}
            className={`px-6 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 border border-emerald-400/30 text-white font-bold text-sm flex items-center gap-3 transition-all shadow-lg shadow-emerald-600/25 hover:scale-105 ${className}`}
          >
            <Smartphone className="w-5 h-5 text-white shrink-0" />
            <div className="text-left">
              <p className="text-[10px] text-emerald-100 uppercase leading-none">
                {isInstallable
                  ? isSw
                    ? 'Sakinisha Moja kwa Moja'
                    : '1-Click Direct Install'
                  : isSw
                  ? 'Pakua Kwenye Simu'
                  : 'Install on Mobile'}
              </p>
              <p className="font-bold text-xs mt-0.5">
                {isSw ? 'Android App (Chrome)' : 'Android App (Chrome)'}
              </p>
            </div>
          </button>
        );

      case 'landing-ios':
        return (
          <button
            type="button"
            onClick={handleClick}
            className={`px-6 py-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-bold text-sm flex items-center gap-3 transition-all hover:scale-105 ${className}`}
          >
            <Apple className="w-5 h-5 text-white shrink-0" />
            <div className="text-left">
              <p className="text-[10px] text-slate-400 uppercase leading-none">
                {isSw ? 'Sakinisha Kwenye' : 'Install on'}
              </p>
              <p className="font-bold text-xs mt-0.5">iPhone & iPad (Safari)</p>
            </div>
          </button>
        );

      case 'landing-desktop':
        return (
          <button
            type="button"
            onClick={handleClick}
            className={`px-6 py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm flex items-center gap-3 transition-all shadow-lg shadow-blue-600/30 hover:scale-105 ${className}`}
          >
            <Monitor className="w-5 h-5 shrink-0" />
            <div className="text-left">
              <p className="text-[10px] text-blue-200 uppercase leading-none">
                {isInstallable
                  ? isSw
                    ? 'Pakua Sasa (1-Click)'
                    : 'Install Now (1-Click)'
                  : isSw
                  ? 'Sakinisha Kwenye PC'
                  : 'Install on Desktop'}
              </p>
              <p className="font-bold text-xs mt-0.5">Windows & Mac App</p>
            </div>
          </button>
        );
    }
  };

  const modal = showGuideModal && typeof document !== 'undefined'
    ? createPortal(
        <div
          className="fixed inset-0 z-[9999] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-3xl max-w-md w-full shadow-2xl border border-gray-200 dark:border-slate-800 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="bg-gradient-to-r from-blue-600 to-indigo-600 p-5 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="Nexus POS"
                  className="w-11 h-11 rounded-2xl shadow-md border border-white/20 bg-white/10"
                />
                <div>
                  <h3 className="text-base font-black leading-tight">
                    {isSw ? 'Pakua Nexus POS App' : 'Download Nexus POS App'}
                  </h3>
                  <p className="text-xs text-blue-100 mt-0.5">
                    {isSw ? 'Inafanya kazi Offline & Online kwa kasi' : 'Fast standalone app with offline support'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="p-1.5 rounded-full hover:bg-white/20 transition-colors"
                aria-label={isSw ? 'Funga' : 'Close'}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Direct 1-click install if available */}
              {isInstallable && (
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await install();
                    if (ok) {
                      setInstallSuccess(true);
                      setShowGuideModal(false);
                    }
                  }}
                  className="w-full py-3.5 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2 transition-all"
                >
                  <Download className="w-4 h-4" />
                  <span>{isSw ? 'Sakinisha App Sasa (Bonyeza Mara Moja)' : 'Install App Now (1-Click)'}</span>
                </button>
              )}

              {installSuccess && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{isSw ? 'App imesakinishwa kikamilifu!' : 'App installed successfully!'}</span>
                </div>
              )}

              {/* Platform Tabs */}
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => setGuideTab('android')}
                  className={`py-2 rounded-lg text-xs font-bold transition-all ${
                    guideTab === 'android'
                      ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Android
                </button>
                <button
                  type="button"
                  onClick={() => setGuideTab('ios')}
                  className={`py-2 rounded-lg text-xs font-bold transition-all ${
                    guideTab === 'ios'
                      ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  iPhone / iPad
                </button>
                <button
                  type="button"
                  onClick={() => setGuideTab('desktop')}
                  className={`py-2 rounded-lg text-xs font-bold transition-all ${
                    guideTab === 'desktop'
                      ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  PC / Mac
                </button>
              </div>

              {/* Instructions per Platform */}
              {guideTab === 'android' && (
                <ol className="space-y-3 text-sm text-slate-700 dark:text-slate-200">
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-black text-xs flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span>
                      {isSw
                        ? 'Fungua tovuti hii kwenye kivinjari cha Google Chrome au Microsoft Edge.'
                        : 'Open this site in Google Chrome or Microsoft Edge on your Android phone.'}
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-black text-xs flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span className="flex items-center flex-wrap gap-1">
                      {isSw ? 'Bonyeza alama ya menyu' : 'Tap the browser menu icon'}{' '}
                      <MoreVertical className="w-4 h-4 inline text-blue-600" />{' '}
                      {isSw ? 'juu upande wa kulia.' : 'at the top right.'}
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-black text-xs flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span>
                      {isSw ? (
                        <>
                          Chagua <strong>Install app</strong> au <strong>Add to Home screen</strong>, kisha bonyeza{' '}
                          <strong>Install</strong>.
                        </>
                      ) : (
                        <>
                          Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>, then confirm{' '}
                          <strong>Install</strong>.
                        </>
                      )}
                    </span>
                  </li>
                </ol>
              )}

              {guideTab === 'ios' && (
                <ol className="space-y-3 text-sm text-slate-700 dark:text-slate-200">
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-black text-xs flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span>
                      {isSw
                        ? 'Fungua tovuti hii kwa kutumia Safari kwenye iPhone au iPad yako.'
                        : 'Open this site using Safari on your iPhone or iPad.'}
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-black text-xs flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span className="flex items-center flex-wrap gap-1">
                      {isSw ? 'Bonyeza kitufe cha Share' : 'Tap the Share icon'}{' '}
                      <Share className="w-4 h-4 inline text-blue-600" />{' '}
                      {isSw ? 'chini ya skrini ya Safari.' : 'in the Safari toolbar.'}
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-black text-xs flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span className="flex items-center flex-wrap gap-1">
                      {isSw ? 'Shuka chini kisha chagua' : 'Scroll down and tap'}{' '}
                      <PlusSquare className="w-4 h-4 inline text-blue-600" />{' '}
                      <strong>{isSw ? 'Add to Home Screen' : 'Add to Home Screen'}</strong>{' '}
                      {isSw ? 'kisha bonyeza Add.' : 'then tap Add.'}
                    </span>
                  </li>
                </ol>
              )}

              {guideTab === 'desktop' && (
                <ol className="space-y-3 text-sm text-slate-700 dark:text-slate-200">
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-black text-xs flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span>
                      {isSw
                        ? 'Fungua mfumo huu kwenye Google Chrome au Microsoft Edge kwenye kompyuta yako.'
                        : 'Open this app in Google Chrome or Microsoft Edge on Windows or Mac.'}
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-black text-xs flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span>
                      {isSw ? (
                        <>
                          Bonyeza aikoni ya <strong>Install Nexus Point of Sale</strong> iliyopo upande wa kulia wa
                          sehemu ya anwani (address bar), au nenda <strong>Menu &rarr; Save and Share &rarr; Install</strong>.
                        </>
                      ) : (
                        <>
                          Click the <strong>Install</strong> icon in the right side of the browser address bar, or open{' '}
                          <strong>Menu &rarr; Save and Share &rarr; Install page as app</strong>.
                        </>
                      )}
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-black text-xs flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span>
                      {isSw
                        ? 'App ya Nexus POS itaonekana moja kwa moja kwenye Desktop na Start Menu yako.'
                        : 'Nexus POS will appear on your Desktop and Start Menu / Applications folder like a native app.'}
                    </span>
                  </li>
                </ol>
              )}

              {isInIframe && !isInstallable && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300 text-xs flex items-start gap-2">
                  <ExternalLink className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {isSw
                      ? 'Upo kwenye dirisha la hakiki (preview). Fungua kiungo cha app moja kwa moja kwenye tab mpya ya Chrome au Safari ili kupata kitufe cha kusakinisha mara moja.'
                      : 'You are viewing inside an embedded preview. Open the app URL directly in a standalone Chrome or Safari tab to trigger 1-click installation.'}
                  </span>
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="w-full py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-sm transition-colors"
              >
                {isSw ? 'Sawa, Nimeelewa' : 'Got It'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )
    : null;

  return (
    <>
      {renderTrigger()}
      {modal}
    </>
  );
};
