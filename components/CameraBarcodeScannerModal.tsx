import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { 
  X, Zap, Flashlight, RefreshCw, ShoppingCart, Check, AlertCircle, 
  ScanBarcode, ArrowRight, Camera, CameraOff, Lock, ShieldAlert, 
  Smartphone, RotateCcw, HelpCircle, CheckCircle2
} from 'lucide-react';
import { playBarcodeBeep } from '../services/barcodeUtils';

interface CameraBarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScan: (barcode: string) => boolean; // returns true if product handled successfully
  isSw?: boolean;
  cartItemCount?: number;
  cartTotalFormatted?: string;
  title?: string;
  subtitle?: string;
}

type PermissionStatus = 'checking' | 'prompt_needed' | 'granted' | 'denied' | 'not_found' | 'in_use' | 'unsupported' | 'error';

export const CameraBarcodeScannerModal: React.FC<CameraBarcodeScannerModalProps> = ({
  isOpen,
  onClose,
  onScan,
  isSw = true,
  cartItemCount,
  cartTotalFormatted,
  title,
  subtitle
}) => {
  const [isInitializing, setIsInitializing] = useState(true);
  const [permissionStatus, setPermissionStatus] = useState<PermissionStatus>('checking');
  const [errorDetails, setErrorDetails] = useState<string | null>(null);
  const [cameras, setCameras] = useState<Array<{ id: string; label: string; isBack: boolean }>>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [currentFacingMode, setCurrentFacingMode] = useState<'environment' | 'user'>('environment');
  const [isTorchOn, setIsTorchOn] = useState(false);
  const [hasTorch, setHasTorch] = useState(false);
  const [showHelpGuide, setShowHelpGuide] = useState(false);
  
  // Single-scan vs Continuous scan toggle
  const [continuousMode, setContinuousMode] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [lastScannedFeedback, setLastScannedFeedback] = useState<{
    code: string;
    status: 'success' | 'error';
    time: number;
  } | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const isStoppingRef = useRef<boolean>(false);
  const lastScannedCodeRef = useRef<string>('');
  const lastScanTimeRef = useRef<number>(0);
  const isScanLockedRef = useRef<boolean>(false);
  const containerId = 'pos-camera-barcode-scanner-view';

  // Stable refs to props
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const continuousModeRef = useRef(continuousMode);
  continuousModeRef.current = continuousMode;

  // Reset scan state on open
  useEffect(() => {
    if (isOpen) {
      lastScannedCodeRef.current = '';
      lastScanTimeRef.current = 0;
      isScanLockedRef.current = false;
      setLastScannedFeedback(null);
      setErrorDetails(null);
      setShowHelpGuide(false);
    }
  }, [isOpen]);

  // Haptic feedback trigger
  const triggerHaptic = (success: boolean) => {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      try {
        navigator.vibrate(success ? [45, 30, 45] : [120]);
      } catch {
        // ignore
      }
    }
  };

  const handleBarcodeDetected = useCallback((decodedText: string) => {
    if (isScanLockedRef.current) return;

    const rawCode = decodedText.trim();
    if (!rawCode) return;

    const now = Date.now();
    // Cooldown: 3000ms for exact duplicate in continuous mode, 1000ms between any scans
    if (rawCode === lastScannedCodeRef.current && (now - lastScanTimeRef.current) < 3000) {
      return;
    }
    if ((now - lastScanTimeRef.current) < 1000) {
      return;
    }

    // Ignore tiny optical artifacts unless it matches a real product
    if (rawCode.length < 3) {
      const handled = onScanRef.current(rawCode);
      if (!handled) return;
      
      isScanLockedRef.current = true;
      lastScannedCodeRef.current = rawCode;
      lastScanTimeRef.current = now;
      playBarcodeBeep('SUCCESS');
      triggerHaptic(true);
      setLastScannedFeedback({ code: rawCode, status: 'success', time: now });

      if (!continuousModeRef.current) {
        if (scannerRef.current) {
          try { scannerRef.current.pause(true); } catch {}
        }
        onCloseRef.current();
      } else {
        setTimeout(() => { isScanLockedRef.current = false; }, 1800);
      }
      return;
    }

    isScanLockedRef.current = true;
    lastScannedCodeRef.current = rawCode;
    lastScanTimeRef.current = now;

    const handled = onScanRef.current(rawCode);
    if (handled) {
      playBarcodeBeep('SUCCESS');
      triggerHaptic(true);
    } else {
      playBarcodeBeep('ERROR');
      triggerHaptic(false);
    }

    setLastScannedFeedback({
      code: rawCode,
      status: handled ? 'success' : 'error',
      time: now
    });

    if (!continuousModeRef.current && handled) {
      if (scannerRef.current) {
        try { scannerRef.current.pause(true); } catch {}
      }
      onCloseRef.current();
    } else {
      setTimeout(() => {
        isScanLockedRef.current = false;
      }, 1800);
    }
  }, []);

  // Stop running scanner cleanly
  const stopScanner = async () => {
    if (scannerRef.current && !isStoppingRef.current) {
      isStoppingRef.current = true;
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        scannerRef.current.clear();
      } catch (err) {
        console.warn('Error clearing scanner:', err);
      } finally {
        scannerRef.current = null;
        isStoppingRef.current = false;
      }
    }
  };

  // Main camera request and initialization
  const startCameraScanner = useCallback(async (forcedCameraId?: string, forcedFacing?: 'environment' | 'user') => {
    setIsInitializing(true);
    setPermissionStatus('checking');
    setErrorDetails(null);
    setHasTorch(false);
    setIsTorchOn(false);

    // 1. Check WebRTC / mediaDevices support
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setPermissionStatus('unsupported');
      setErrorDetails(
        isSw 
          ? 'Kivinjari (Browser) hiki hakiauni kamera au unatumia tovuti isiyo na usalama (Inahitaji HTTPS au Localhost).'
          : 'This browser does not support camera access or the connection is not secure (Requires HTTPS or Localhost).'
      );
      setIsInitializing(false);
      return;
    }

    try {
      // 2. Explicitly trigger browser permission prompt if needed
      // This is what forces mobile browsers (Chrome on Android, Safari on iOS) to display the "Allow Camera" dialog
      let tempStream: MediaStream | null = null;
      try {
        tempStream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: forcedFacing || 'environment' }
          },
          audio: false
        });
      } catch (permErr: any) {
        console.warn('Direct getUserMedia attempt prompt:', permErr);
        const name = permErr?.name || '';
        const msg = permErr?.message || '';

        if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || msg.toLowerCase().includes('denied') || msg.toLowerCase().includes('permission')) {
          setPermissionStatus('denied');
          setErrorDetails(
            isSw 
              ? 'Ruhusa ya kamera imezuiwa kwenye browser yako. Bonyeza kitufe hapa chini ili kuomba ruhusa au kuruhusu kwenye mipangilio ya browser.'
              : 'Camera permission was denied. Please allow camera access in your browser settings to scan barcodes.'
          );
          setIsInitializing(false);
          return;
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setPermissionStatus('not_found');
          setErrorDetails(
            isSw 
              ? 'Hakuna kamera iliyopatikana kwenye simu au kifaa hiki.'
              : 'No camera hardware found on this device.'
          );
          setIsInitializing(false);
          return;
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          setPermissionStatus('in_use');
          setErrorDetails(
            isSw 
              ? 'Kamera inatumiwa na app au tab nyingine. Tafadhali funga programu nyingine zinazotumia kamera kisha bonyeza "Jaribu Tena".'
              : 'Camera is currently in use by another application. Please close other apps using camera and retry.'
          );
          setIsInitializing(false);
          return;
        }
        // If other error, we will still attempt Html5Qrcode initialization
      }

      // Stop temp stream tracks so Html5Qrcode can bind without conflict
      if (tempStream) {
        tempStream.getTracks().forEach(track => {
          try { track.stop(); } catch {}
        });
      }

      setPermissionStatus('granted');

      // 3. Enumerate camera devices now that permission is granted
      let enumeratedCameras: Array<{ id: string; label: string; isBack: boolean }> = [];
      try {
        const devices = await Html5Qrcode.getCameras();
        if (devices && devices.length > 0) {
          enumeratedCameras = devices.map((d, index) => {
            const lbl = (d.label || '').toLowerCase();
            const isBack = lbl.includes('back') || lbl.includes('rear') || lbl.includes('environment') || lbl.includes('0');
            const cleanLabel = d.label || (isBack ? (isSw ? `Kamera ya Nyuma ${index + 1}` : `Back Camera ${index + 1}`) : (isSw ? `Kamera ya Mbele ${index + 1}` : `Front Camera ${index + 1}`));
            return {
              id: d.id,
              label: cleanLabel,
              isBack
            };
          });
          setCameras(enumeratedCameras);
        }
      } catch (enumErr) {
        console.warn('Camera device enumeration warning:', enumErr);
      }

      // 4. Determine target camera / constraints
      let cameraConfig: string | { facingMode: 'environment' | 'user' } = { facingMode: forcedFacing || currentFacingMode };
      
      if (forcedCameraId) {
        cameraConfig = forcedCameraId;
        setSelectedCameraId(forcedCameraId);
      } else if (enumeratedCameras.length > 0) {
        const backCam = enumeratedCameras.find(c => c.isBack);
        if (backCam) {
          cameraConfig = backCam.id;
          setSelectedCameraId(backCam.id);
        } else {
          cameraConfig = enumeratedCameras[0].id;
          setSelectedCameraId(enumeratedCameras[0].id);
        }
      }

      // Stop previous instance before starting new
      await stopScanner();

      // Ensure DOM element is present
      const containerEl = document.getElementById(containerId);
      if (!containerEl) {
        throw new Error('Scanner container element not found');
      }

      // 5. Initialize Html5Qrcode engine
      const html5Qr = new Html5Qrcode(containerId, {
        verbose: false,
        formatsToSupport: [
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.CODE_39,
          Html5QrcodeSupportedFormats.UPC_A,
          Html5QrcodeSupportedFormats.UPC_E,
          Html5QrcodeSupportedFormats.UPC_EAN_EXTENSION,
          Html5QrcodeSupportedFormats.QR_CODE,
          Html5QrcodeSupportedFormats.ITF,
          Html5QrcodeSupportedFormats.DATA_MATRIX
        ]
      });

      scannerRef.current = html5Qr;

      const scanConfig = {
        fps: 25,
        qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
          const minDim = Math.min(viewfinderWidth, viewfinderHeight);
          return {
            width: Math.floor(minDim * 0.88),
            height: Math.floor(minDim * 0.55)
          };
        },
        aspectRatio: 1.333333
      };

      try {
        await html5Qr.start(
          cameraConfig,
          scanConfig,
          (decodedText) => {
            handleBarcodeDetected(decodedText);
          },
          () => {
            // silent frame scanning failures
          }
        );
      } catch (startErr: any) {
        console.warn('Initial camera start failed, trying fallback to facingMode: environment...', startErr);
        // Fallback: try direct environment facing mode or user camera
        await html5Qr.start(
          { facingMode: 'environment' },
          scanConfig,
          (decodedText) => {
            handleBarcodeDetected(decodedText);
          },
          () => {}
        );
      }

      // 6. Check Flashlight / Torch capability
      try {
        const track = (html5Qr as any).getRunningTrack?.() || null;
        if (track && typeof track.getCapabilities === 'function') {
          const caps = track.getCapabilities();
          if (caps.torch) {
            setHasTorch(true);
          }
        }
      } catch {
        // ignore
      }

      setIsInitializing(false);
    } catch (err: any) {
      console.error('Final Camera Scanner Error:', err);
      const name = err?.name || '';
      const msg = err?.message || '';

      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || msg.toLowerCase().includes('denied') || msg.toLowerCase().includes('permission')) {
        setPermissionStatus('denied');
        setErrorDetails(
          isSw 
            ? 'Ruhusa ya kamera imezuiwa. Tafadhali ruhusu (Allow) kamera kwenye browser ya simu yako.'
            : 'Camera permission denied. Please allow camera access in your browser settings.'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setPermissionStatus('not_found');
        setErrorDetails(
          isSw 
            ? 'Hakuna kamera iliyopatikana kwenye kifaa hiki.' 
            : 'No camera hardware found on this device.'
        );
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        setPermissionStatus('in_use');
        setErrorDetails(
          isSw 
            ? 'Kamera inatumiwa na app nyingine. Funga programu nyingine kisha jaribu tena.' 
            : 'Camera is in use by another application. Please close other camera apps and retry.'
        );
      } else {
        setPermissionStatus('error');
        setErrorDetails(
          msg || (isSw ? 'Hitilafu ya kuwasha kamera. Bonyeza "Omba Ruhusa ya Kamera" au jaribu tena.' : 'Unable to access camera. Please allow permissions and retry.')
        );
      }
      setIsInitializing(false);
    }
  }, [currentFacingMode, handleBarcodeDetected, isSw]);

  // Lifecycle on modal open / close
  useEffect(() => {
    if (!isOpen) {
      stopScanner();
      return;
    }

    const timer = setTimeout(() => {
      startCameraScanner();
    }, 100);

    return () => {
      clearTimeout(timer);
      stopScanner();
    };
  }, [isOpen, startCameraScanner]);

  // Toggle Flashlight
  const toggleTorch = async () => {
    if (!scannerRef.current || !hasTorch) return;
    try {
      const nextState = !isTorchOn;
      await (scannerRef.current as any).applyVideoConstraints({
        advanced: [{ torch: nextState }]
      });
      setIsTorchOn(nextState);
    } catch (e) {
      console.warn('Torch toggle failed', e);
    }
  };

  // Flip Camera (Front / Back toggle for mobile phones)
  const flipCamera = async () => {
    const nextFacing = currentFacingMode === 'environment' ? 'user' : 'environment';
    setCurrentFacingMode(nextFacing);
    
    // If cameras list is available, pick the alternate one
    if (cameras.length > 1) {
      const alternateCam = cameras.find(c => (nextFacing === 'environment' ? c.isBack : !c.isBack)) || cameras[0];
      setSelectedCameraId(alternateCam.id);
      await startCameraScanner(alternateCam.id, nextFacing);
    } else {
      await startCameraScanner(undefined, nextFacing);
    }
  };

  // Switch to specific camera ID
  const handleSelectCamera = async (cameraId: string) => {
    setSelectedCameraId(cameraId);
    await startCameraScanner(cameraId);
  };

  // Manual barcode submission
  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    const handled = onScan(manualCode.trim());
    if (handled) {
      playBarcodeBeep('SUCCESS');
      triggerHaptic(true);
    } else {
      playBarcodeBeep('ERROR');
      triggerHaptic(false);
    }
    setLastScannedFeedback({
      code: manualCode.trim(),
      status: handled ? 'success' : 'error',
      time: Date.now()
    });
    setManualCode('');
    if (!continuousMode && handled) {
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-150">
      <div className="relative w-full max-w-lg bg-slate-900 border border-slate-700/80 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[96vh]">
        
        {/* Header Bar */}
        <div className="flex items-center justify-between px-4 py-3 sm:px-5 sm:py-4 bg-slate-800/95 border-b border-slate-700/80">
          <div className="flex items-center space-x-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center border border-emerald-500/30 shrink-0">
              <ScanBarcode className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <h3 className="font-extrabold text-white text-sm sm:text-base leading-tight flex items-center gap-1.5">
                <span>{title || (isSw ? 'Kamera ya Barcode' : 'Camera Barcode Scanner')}</span>
                <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${
                  continuousMode 
                    ? 'bg-blue-500/20 text-blue-300 border-blue-500/30' 
                    : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                }`}>
                  {continuousMode ? (isSw ? 'Mfululizo' : 'Continuous') : (isSw ? 'Moja Moja' : 'Single')}
                </span>
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-400 truncate max-w-[200px] sm:max-w-xs">
                {subtitle || (isSw ? 'Elekeza kamera kwenye barcode ya bidhaa' : 'Point camera at product barcode')}
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-1.5 sm:space-x-2">
            {/* Flip / Switch Camera Button */}
            <button
              type="button"
              onClick={flipCamera}
              className="p-2 rounded-xl bg-slate-700 text-slate-200 hover:bg-slate-600 hover:text-white transition-all text-xs font-bold flex items-center gap-1"
              title={isSw ? 'Badili Kamera (Mbele/Nyuma)' : 'Flip Camera (Front/Back)'}
            >
              <RotateCcw className="w-4 h-4" />
              <span className="text-[10px] hidden sm:inline">{currentFacingMode === 'environment' ? (isSw ? 'Nyuma' : 'Rear') : (isSw ? 'Mbele' : 'Front')}</span>
            </button>

            {/* Continuous Mode Switch */}
            <button
              type="button"
              onClick={() => setContinuousMode(!continuousMode)}
              className={`p-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1 ${
                continuousMode 
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20' 
                  : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
              }`}
              title={isSw ? 'Washa/Zima usomaji wa mfululizo (Continuous)' : 'Toggle continuous scanning'}
            >
              <Zap className={`w-4 h-4 ${continuousMode ? 'text-white' : 'text-slate-400'}`} />
            </button>

            {/* Flashlight button */}
            {hasTorch && (
              <button
                type="button"
                onClick={toggleTorch}
                className={`p-2 rounded-xl text-xs font-bold transition-all ${
                  isTorchOn 
                    ? 'bg-amber-500 text-slate-950 font-black shadow-lg shadow-amber-500/30' 
                    : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                }`}
                title={isTorchOn ? 'Flashlight OFF' : 'Flashlight ON'}
              >
                <Flashlight className="w-4 h-4" />
              </button>
            )}

            {/* Close Button */}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-slate-700 hover:bg-rose-600 hover:text-white text-slate-300 transition-colors"
              title={isSw ? 'Funga' : 'Close'}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Camera Viewport Container */}
        <div className="relative bg-black flex-1 min-h-[300px] sm:min-h-[360px] flex items-center justify-center overflow-hidden">
          
          {/* Scanner Render Target */}
          <div id={containerId} className="w-full h-full [&>video]:object-cover" />

          {/* Laser Scanning Line Animation & Target Overlay (Only active when camera stream is running) */}
          {!isInitializing && permissionStatus === 'granted' && (
            <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
              {/* Centered Guide Box */}
              <div className="relative w-[85%] max-w-[340px] h-[55%] max-h-[190px] border-2 border-dashed border-emerald-400/80 rounded-2xl shadow-[0_0_25px_rgba(52,211,153,0.3)] flex items-center justify-center">
                
                {/* 4 Corner Accents */}
                <div className="absolute -top-1.5 -left-1.5 w-6 h-6 border-t-4 border-l-4 border-emerald-400 rounded-tl-xl"></div>
                <div className="absolute -top-1.5 -right-1.5 w-6 h-6 border-t-4 border-r-4 border-emerald-400 rounded-tr-xl"></div>
                <div className="absolute -bottom-1.5 -left-1.5 w-6 h-6 border-b-4 border-l-4 border-emerald-400 rounded-bl-xl"></div>
                <div className="absolute -bottom-1.5 -right-1.5 w-6 h-6 border-b-4 border-r-4 border-emerald-400 rounded-br-xl"></div>

                {/* Animated Red/Green Laser Scanner Beam */}
                <div className="absolute left-2 right-2 h-0.5 bg-gradient-to-r from-transparent via-red-500 to-transparent shadow-[0_0_12px_#ef4444] animate-pulse"></div>
              </div>
            </div>
          )}

          {/* Loading Spinner */}
          {isInitializing && permissionStatus === 'checking' && (
            <div className="absolute inset-0 bg-slate-950/95 flex flex-col items-center justify-center p-6 text-center space-y-3 z-10">
              <div className="w-12 h-12 border-4 border-emerald-500/20 border-t-emerald-500 rounded-full animate-spin"></div>
              <p className="text-sm font-bold text-white">
                {isSw ? 'Inawasha kamera ya simu...' : 'Accessing phone camera...'}
              </p>
              <p className="text-xs text-slate-400 max-w-xs">
                {isSw ? 'Tafadhali chagua "Ruhusu / Allow" kwenye dirisha la browser ya simu yako' : 'Please tap "Allow" if your browser prompts for camera permission'}
              </p>
            </div>
          )}

          {/* Permission Denied / Blocked Prompt UI */}
          {permissionStatus === 'denied' && (
            <div className="absolute inset-0 bg-slate-950/95 flex flex-col items-center justify-center p-5 text-center space-y-3.5 z-20 overflow-y-auto">
              <div className="w-14 h-14 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/30">
                <Lock className="w-7 h-7" />
              </div>
              <h4 className="text-white font-extrabold text-base sm:text-lg">
                {isSw ? 'Ruhusa ya Kamera ya Simu Inahitajika' : 'Phone Camera Permission Required'}
              </h4>
              <p className="text-xs text-slate-300 max-w-sm leading-relaxed">
                {errorDetails || (isSw 
                  ? 'Ili uweze kuscan barcode kwa haraka, mfumo unahitaji ruhusa ya kutumia kamera ya simu yako.'
                  : 'To scan barcodes rapidly, the system needs permission to use your device camera.')}
              </p>

              <div className="flex flex-col sm:flex-row gap-2.5 w-full max-w-xs pt-1">
                <button
                  type="button"
                  onClick={() => startCameraScanner()}
                  className="w-full py-3 px-4 bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold rounded-xl transition-all shadow-lg shadow-emerald-600/30 active:scale-95 flex items-center justify-center gap-2 text-xs sm:text-sm"
                >
                  <Camera className="w-4 h-4" />
                  <span>{isSw ? 'Ruhusu Kamera Sasa' : 'Allow Camera Now'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowHelpGuide(!showHelpGuide)}
                  className="w-full py-2.5 px-3 bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold rounded-xl text-xs flex items-center justify-center gap-1.5 border border-slate-700"
                >
                  <HelpCircle className="w-4 h-4 text-slate-400" />
                  <span>{isSw ? 'Maelekezo ya Browser' : 'Browser Instructions'}</span>
                </button>
              </div>

              {/* Step-by-step browser unblock guide */}
              {showHelpGuide && (
                <div className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl p-3.5 text-left text-xs text-slate-300 space-y-2 mt-2">
                  <p className="font-bold text-white flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {isSw ? 'Jinsi ya kuruhusu kamera kwenye simu:' : 'How to unblock camera on phone:'}
                  </p>
                  <ol className="list-decimal pl-4 space-y-1.5 text-slate-300 text-[11px] leading-relaxed">
                    <li>{isSw ? 'Kwenye address bar ya browser yako (juu au chini), bonyeza alama ya 🔒 au ⚙️ au 🎥.' : 'In your browser address bar (top/bottom), tap the 🔒 lock or ⚙️ icon.'}</li>
                    <li>{isSw ? 'Chagua "Permissions" au "Ruhusa za Tovuti" -> "Kamera" (Camera).' : 'Select "Permissions" or "Site settings" -> "Camera".'}</li>
                    <li>{isSw ? 'Weka "Ruhusu / Allow" kisha rudi hapa na ubonyeze "Ruhusu Kamera Sasa".' : 'Change setting to "Allow" and then tap "Allow Camera Now" above.'}</li>
                  </ol>
                </div>
              )}
            </div>
          )}

          {/* Not Found / Hardware Error UI */}
          {(permissionStatus === 'not_found' || permissionStatus === 'in_use' || permissionStatus === 'unsupported' || permissionStatus === 'error') && (
            <div className="absolute inset-0 bg-slate-950/95 flex flex-col items-center justify-center p-6 text-center space-y-3 z-20">
              <div className="w-12 h-12 rounded-full bg-rose-500/20 text-rose-400 flex items-center justify-center border border-rose-500/30">
                <CameraOff className="w-6 h-6" />
              </div>
              <h4 className="text-white font-bold text-base">
                {permissionStatus === 'not_found' 
                  ? (isSw ? 'Kamera Haikupatikana' : 'No Camera Found')
                  : permissionStatus === 'in_use'
                  ? (isSw ? 'Kamera Inatumiwa' : 'Camera Is Busy')
                  : (isSw ? 'Hitilafu ya Kamera' : 'Camera Unavailable')}
              </h4>
              <p className="text-xs text-rose-300 max-w-xs leading-relaxed">{errorDetails}</p>
              
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => startCameraScanner()}
                  className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 border border-slate-600 shadow-md active:scale-95"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{isSw ? 'Jaribu Tena' : 'Retry Camera'}</span>
                </button>
              </div>

              <p className="text-[11px] text-slate-400 pt-1">
                {isSw ? 'Unaweza pia kuandika barcode hapo chini au kutumia scanner ya USB.' : 'You can also type barcode below or use a USB scanner.'}
              </p>
            </div>
          )}

          {/* Last Scan Live Feedback Toast Overlay */}
          {lastScannedFeedback && (
            <div className={`absolute top-4 inset-x-4 mx-auto max-w-md py-2.5 px-4 rounded-2xl backdrop-blur-md shadow-2xl flex items-center justify-between gap-3 text-xs font-bold animate-in slide-in-from-top duration-200 z-30 ${
              lastScannedFeedback.status === 'success'
                ? 'bg-emerald-600/95 text-white border border-emerald-400/50'
                : 'bg-rose-600/95 text-white border border-rose-400/50'
            }`}>
              <div className="flex items-center gap-2 truncate">
                {lastScannedFeedback.status === 'success' ? (
                  <Check className="w-4 h-4 shrink-0 text-white" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 text-white" />
                )}
                <span className="truncate">
                  {lastScannedFeedback.status === 'success'
                    ? (isSw ? `✓ Imesoma: [${lastScannedFeedback.code}]` : `✓ Scanned: [${lastScannedFeedback.code}]`)
                    : (isSw ? `✕ Haijapatikana: [${lastScannedFeedback.code}]` : `✕ Not Found: [${lastScannedFeedback.code}]`)}
                </span>
              </div>
              <span className="text-[10px] bg-black/30 px-2 py-0.5 rounded-full uppercase tracking-wider shrink-0 font-mono">
                {isSw ? 'Tayari' : 'Done'}
              </span>
            </div>
          )}
        </div>

        {/* Camera Selector (if multiple cameras exist on the phone, e.g. Wide, Ultrawide, Front) */}
        {cameras.length > 1 && (
          <div className="px-4 py-2 bg-slate-950 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <Camera className="w-3.5 h-3.5 text-emerald-400" />
              {isSw ? 'Chagua Kamera:' : 'Select Lens:'}
            </span>
            <select
              value={selectedCameraId}
              onChange={(e) => handleSelectCamera(e.target.value)}
              className="bg-slate-800 text-white text-xs font-bold rounded-lg px-2.5 py-1 outline-none border border-slate-700 cursor-pointer max-w-[200px] truncate"
            >
              {cameras.map(c => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
          </div>
        )}

        {/* Manual Barcode Fallback Input */}
        <form onSubmit={handleManualSubmit} className="p-3 bg-slate-900 border-t border-slate-800 flex gap-2">
          <input
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder={isSw ? 'Andika au paste barcode hapa...' : 'Type or paste barcode...'}
            className="flex-1 bg-slate-800 text-white placeholder-slate-500 text-xs sm:text-sm rounded-xl px-3.5 py-2.5 outline-none border border-slate-700 focus:border-emerald-500 font-mono"
          />
          <button
            type="submit"
            className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs sm:text-sm rounded-xl transition-all shadow-md active:scale-95 flex items-center gap-1 shrink-0"
          >
            <span>{isSw ? 'Weka' : 'Enter'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        {/* Live Cart Snapshot Footer (if cart information provided) */}
        {cartItemCount !== undefined && cartTotalFormatted !== undefined ? (
          <div className="px-5 py-3 bg-slate-950 border-t border-slate-800/80 flex items-center justify-between text-xs font-bold">
            <div className="flex items-center space-x-2 text-slate-300">
              <ShoppingCart className="w-4 h-4 text-emerald-400" />
              <span>
                {isSw ? 'Kikapu' : 'Cart'}: <strong className="text-white text-sm">{cartItemCount}</strong> {isSw ? 'vitu' : 'items'}
              </span>
            </div>

            <div className="text-right">
              <span className="text-emerald-400 text-sm font-extrabold font-mono">
                {cartTotalFormatted}
              </span>
            </div>
          </div>
        ) : (
          <div className="px-5 py-2.5 bg-slate-950 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
              {isSw ? 'Skana ya Kamera ya Simu (High-Speed)' : 'High-Speed Mobile Camera Scanner'}
            </span>
            <span className="font-mono text-emerald-400 font-bold">{isSw ? 'Tayari Kusoma' : 'Ready'}</span>
          </div>
        )}

      </div>
    </div>
  );
};

export default CameraBarcodeScannerModal;
