import React, { useState, useEffect } from 'react';
import { ShieldCheck, Lock, Download, Smartphone, Laptop, CheckCircle2, HelpCircle, ChevronDown, ChevronUp, Copy, Check } from 'lucide-react';
import { useStore } from '../context/StoreContext';

export const SSLManager: React.FC = () => {
  const { settings } = useStore();
  const isSwahili = settings.language === 'sw';
  const [sslStatus, setSslStatus] = useState<{
    configured: boolean;
    isCloudRun: boolean;
    httpPort?: number;
    httpsPort: number;
    isHttpsActive?: boolean;
    serverIps?: string[];
    localhostHttpUrl?: string;
    localhostHttpsUrl?: string;
    networkHttpUrls?: string[];
    networkHttpsUrls?: string[];
  } | null>(null);
  const [showInstructions, setShowInstructions] = useState(false);
  const [showLanHelp, setShowLanHelp] = useState(false);
  const [copiedLink, setCopiedLink] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/ssl/status')
      .then(res => res.json())
      .then(data => setSslStatus(data))
      .catch(() => {
        setSslStatus({ configured: true, isCloudRun: false, httpsPort: 3443, httpPort: 3000 });
      });
  }, []);

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedLink(text);
    setTimeout(() => setCopiedLink(null), 2000);
  };

  return (
    <div id="ssl-security-manager" className="bg-white dark:bg-slate-800 p-8 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-700">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 rounded-xl">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
              {isSwahili ? 'Vyeti vya Usalama vya SSL na Mtandao wa LAN' : 'SSL Certificates & Local LAN Network'}
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300">
                {isSwahili ? 'Vimewekwa (Ready)' : 'Active'}
              </span>
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {isSwahili 
                ? 'Anwani na vyeti vya usalama vinavyoruhusu kompyuta, simu na tablets kwenye mtandao mmoja wa Wi-Fi/LAN kutumia mfumo huu bila internet.' 
                : 'Network addresses and certificates enabling devices on the same Wi-Fi/LAN to access the POS offline.'}
            </p>
          </div>
        </div>

        <a
          href="/api/ssl/cert"
          download="localhost.crt"
          id="btn-download-ssl-cert"
          className="inline-flex items-center justify-center space-x-2 bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2.5 rounded-xl font-bold transition-colors text-sm shadow-sm"
        >
          <Download className="w-4 h-4" />
          <span>{isSwahili ? 'Pakua Cheti (localhost.crt)' : 'Download Cert (localhost.crt)'}</span>
        </a>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <div className="p-4 bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/40 rounded-2xl">
          <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 font-bold text-sm mb-1">
            <Lock className="w-4 h-4 text-emerald-600" />
            <span>{isSwahili ? 'Hali ya Vyeti' : 'Certificates State'}</span>
          </div>
          <p className="text-xs text-gray-600 dark:text-gray-300 mb-2">
            {isSwahili ? 'Vyeti vya localhost.crt na localhost.key vimeandaliwa kikamilifu.' : 'localhost.crt and localhost.key are bundled in /certs.'}
          </p>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-white dark:bg-slate-800 px-2 py-1 rounded-md shadow-xs border border-emerald-200 dark:border-emerald-800">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {isSwahili ? 'Valid miaka 10 (3650 days)' : 'Valid 10 years (3650 days)'}
          </span>
        </div>

        <div className="p-4 bg-blue-50/70 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/40 rounded-2xl">
          <div className="flex items-center gap-2 text-blue-800 dark:text-blue-300 font-bold text-sm mb-1">
            <Laptop className="w-4 h-4 text-blue-600" />
            <span>{isSwahili ? 'Localhost (Kompyuta Hii)' : 'Localhost (This PC)'}</span>
          </div>
          <p className="text-xs text-gray-600 dark:text-gray-300 mb-2">
            {isSwahili ? 'Inapatikana moja kwa moja kwenye browser:' : 'Accessible directly in your browser:'}
          </p>
          <div className="flex items-center justify-between bg-white dark:bg-slate-800 px-2.5 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800">
            <code className="text-xs font-mono font-bold text-blue-700 dark:text-blue-300">
              http://localhost:3000
            </code>
            <button
              type="button"
              onClick={() => handleCopy(`http://localhost:3000`)}
              className="text-gray-400 hover:text-blue-600 p-1"
              title="Copy"
            >
              {copiedLink === `http://localhost:3000` ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        <div className="p-4 bg-purple-50/70 dark:bg-purple-950/20 border border-purple-100 dark:border-purple-900/40 rounded-2xl">
          <div className="flex items-center gap-2 text-purple-800 dark:text-purple-300 font-bold text-sm mb-1">
            <Smartphone className="w-4 h-4 text-purple-600" />
            <span>{isSwahili ? 'Simu & Tablets (LAN / Wi-Fi)' : 'Mobile & LAN Devices'}</span>
          </div>
          <p className="text-xs text-gray-600 dark:text-gray-300 mb-2">
            {isSwahili 
              ? 'Fungua kupitia HTTP ya kawaida bila haja ya cheti cha SSL.' 
              : 'Open via standard HTTP without requiring SSL certificate installs.'}
          </p>
          <span className="text-xs text-purple-700 dark:text-purple-300 font-medium">
            {isSwahili ? 'Tumia http:// badala ya https://' : 'Use http:// instead of https://'}
          </span>
        </div>
      </div>

      {/* Network Server IPs & Full URLs Display */}
      {sslStatus?.serverIps && sslStatus.serverIps.length > 0 && (
        <div className="mb-6 p-5 bg-slate-900 text-slate-100 rounded-2xl border border-slate-800 shadow-md">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
            <div className="flex items-center space-x-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse"></span>
              <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                {isSwahili ? 'Anwani Kamili za Kufungulia Kwenye Simu / Laptop Zingine (LAN / Wi-Fi)' : 'Direct URLs for Other Phones & Computers on LAN / Wi-Fi'}
              </h4>
            </div>
            <span className="text-[11px] text-gray-400 font-mono">Port: 3000</span>
          </div>

          <div className="space-y-3">
            {sslStatus.serverIps.map((ip) => {
              const httpUrl = `http://${ip}:3000`;
              const httpsUrl = `https://${ip}:${sslStatus.isHttpsActive ? 3000 : 3443}`;
              return (
                <div key={ip} className="bg-slate-800/80 p-3 rounded-xl border border-slate-700/60 space-y-2">
                  {/* HTTP Recommended for mobile */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2 min-w-0">
                      <span className="px-1.5 py-0.5 bg-emerald-900/60 text-emerald-300 rounded text-[10px] font-black tracking-wide shrink-0">
                        {isSwahili ? 'INAYOPENDEKEZWA' : 'RECOMMENDED'}
                      </span>
                      <span className="text-xs font-mono font-bold text-white select-all truncate">{httpUrl}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(httpUrl)}
                      className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-[11px] font-semibold text-white transition-colors ml-2 shrink-0 cursor-pointer"
                    >
                      {copiedLink === httpUrl ? <Check className="w-3 h-3 text-emerald-200" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedLink === httpUrl ? (isSwahili ? 'Imenakiliwa!' : 'Copied!') : (isSwahili ? 'Nakili HTTP' : 'Copy HTTP')}</span>
                    </button>
                  </div>

                  {/* Secondary HTTPS for Camera scanning */}
                  <div className="flex items-center justify-between pt-1 border-t border-slate-700/40 text-[11px]">
                    <div className="flex items-center space-x-2 text-slate-400 truncate">
                      <span className="font-semibold text-slate-300">HTTPS:</span>
                      <span className="font-mono select-all truncate text-slate-300">{httpsUrl}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(httpsUrl)}
                      className="text-slate-400 hover:text-white px-2 py-0.5 rounded text-[10px] cursor-pointer"
                    >
                      {copiedLink === httpsUrl ? (isSwahili ? 'Imenakiliwa!' : 'Copied!') : (isSwahili ? 'Nakili HTTPS' : 'Copy HTTPS')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <p className="text-[11px] text-slate-400 mt-3 italic">
            {isSwahili 
              ? '💡 Dokezo: Kwenye simu au tablet, fungua kivinjari cha Chrome au Safari kisha uandike link ya HTTP (ya kijani) hapo juu. Hakikisha simu imeunganishwa kwenye Wi-Fi ile ile kama kompyuta hii.'
              : '💡 Note: On your phone or tablet browser, type the green HTTP URL above. Ensure your phone is connected to the exact same Wi-Fi network.'}
          </p>
        </div>
      )}

      {/* Accordion for LAN Troubleshooting Guide */}
      <div className="mb-4 border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 rounded-2xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowLanHelp(!showLanHelp)}
          className="w-full flex items-center justify-between p-4 hover:bg-amber-100/50 dark:hover:bg-amber-900/30 text-left transition-colors cursor-pointer"
        >
          <span className="font-bold text-sm text-amber-950 dark:text-amber-200 flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            {isSwahili 
              ? 'Kwanini Nashindwa Kuupata Mfumo Kwenye LAN / Wi-Fi Moja? (Sababu 4 na Suluhisho)' 
              : 'Why Can’t Other Devices on the Same LAN/Wi-Fi Connect? (Troubleshooting Guide)'}
          </span>
          {showLanHelp ? <ChevronUp className="w-4 h-4 text-amber-700" /> : <ChevronDown className="w-4 h-4 text-amber-700" />}
        </button>

        {showLanHelp && (
          <div className="p-5 bg-white dark:bg-slate-800 space-y-4 text-sm text-gray-700 dark:text-gray-300 border-t border-amber-200 dark:border-amber-900/40">
            <div className="p-3 bg-cyan-50 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-800 rounded-xl">
              <p className="text-xs font-bold text-cyan-900 dark:text-cyan-200 mb-1">
                {isSwahili ? '🚀 Suluhisho la Haraka (Bonyeza Mara Moja):' : '🚀 Quickest 1-Click Fix:'}
              </p>
              <p className="text-xs text-cyan-800 dark:text-cyan-300">
                {isSwahili 
                  ? 'Kwenye folda ya mfumo kwenye Windows, bonyeza mara mbili faili la "setup_lan_network.bat". Litafungua Port 3000 kwenye Windows Firewall na kuweka mtandao wako kama "Private" papo hapo!' 
                  : 'Inside the app folder on Windows, double-click "setup_lan_network.bat". It automatically configures Windows Defender Firewall and sets your network profile to Private!'}
              </p>
            </div>

            <div className="space-y-3 text-xs sm:text-sm">
              <div className="border-l-4 border-amber-500 pl-3 py-1">
                <h5 className="font-bold text-gray-900 dark:text-white">
                  {isSwahili ? '1. Windows Defender Firewall Inazuia Port 3000' : '1. Windows Firewall is Blocking Inbound Port 3000'}
                </h5>
                <p className="text-gray-600 dark:text-gray-300 text-xs mt-1">
                  {isSwahili 
                    ? 'Kwa kawaida, Windows inazuia programu za Node.js kupokea maombi kutoka nje ya kompyuta. Endesha amri hii kwenye CMD (Run as Administrator):' 
                    : 'Windows blocks inbound network requests to Node.js by default. Run this in CMD as Administrator:'}
                </p>
                <code className="block bg-slate-900 text-emerald-400 p-2 rounded-lg font-mono text-xs mt-1.5 select-all">
                  netsh advfirewall firewall add rule name="Nexus POS Port 3000" dir=in action=allow protocol=TCP localport=3000
                </code>
              </div>

              <div className="border-l-4 border-blue-500 pl-3 py-1">
                <h5 className="font-bold text-gray-900 dark:text-white">
                  {isSwahili ? '2. Mtandao wa Wi-Fi Kwenye Windows Umewekwa kama "Public Network"' : '2. Wi-Fi Network is Set to "Public" in Windows'}
                </h5>
                <p className="text-gray-600 dark:text-gray-300 text-xs mt-1">
                  {isSwahili 
                    ? 'Ikiwa mtandao umewekwa kama "Public", Windows inafunga mawasiliano yote na simu/laptops zingine. Nenda Windows Settings > Network & Internet > Wi-Fi > Bonyeza jina la Wi-Fi yako > Chagua "Private network".' 
                    : 'If network profile is "Public", Windows blocks all local discovery. Go to Windows Settings > Network & Internet > Wi-Fi > Click your Wi-Fi name > Select "Private network".'}
                </p>
              </div>

              <div className="border-l-4 border-emerald-500 pl-3 py-1">
                <h5 className="font-bold text-gray-900 dark:text-white">
                  {isSwahili ? '3. Kutumia "http://" Badala ya "https://" na Kutumia IP Sahihi' : '3. Using "http://" Instead of "https://" & Using the Real IP'}
                </h5>
                <p className="text-gray-600 dark:text-gray-300 text-xs mt-1">
                  {isSwahili 
                    ? 'Kwenye simu yako, usitumie neno "localhost". Andika mfano: http://192.168.1.15:3000. Hakikisha unaanza na http:// (sio https://).' 
                    : 'On your phone, never type "localhost". Use the IP address, e.g. http://192.168.1.15:3000. Make sure to use http://.'}
                </p>
              </div>

              <div className="border-l-4 border-purple-500 pl-3 py-1">
                <h5 className="font-bold text-gray-900 dark:text-white">
                  {isSwahili ? '4. "AP Isolation" / "Client Isolation" Kwenye Router ya Wi-Fi' : '4. Router "AP Isolation" or "Guest Network"'}
                </h5>
                <p className="text-gray-600 dark:text-gray-300 text-xs mt-1">
                  {isSwahili 
                    ? 'Baadhi ya routers au simu zinazotoa Hotspot zina kipengele cha "AP Isolation" ambacho kinazuia simu na kompyuta kuwasiliana. Hakikisha vifaa vyote vipo kwenye mtandao mkuu wa Wi-Fi na "AP Isolation" imezimwa.' 
                    : 'Some routers or mobile hotspots have "Client Isolation" turned on which isolates devices. Turn off AP isolation in your router dashboard.'}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Accordion for Installation Guide */}
      <div className="border border-gray-200 dark:border-slate-700 rounded-2xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowInstructions(!showInstructions)}
          className="w-full flex items-center justify-between p-4 bg-gray-50 dark:bg-slate-900/50 hover:bg-gray-100 dark:hover:bg-slate-900 text-left transition-colors cursor-pointer"
        >
          <span className="font-bold text-sm text-gray-900 dark:text-white flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-emerald-600" />
            {isSwahili ? 'Maelekezo: Jinsi ya Kutumia na Kusakinisha Cheti cha SSL Kwenye Windows & Simu' : 'Guide: How to Use and Install the SSL Certificate on Windows & Mobile'}
          </span>
          {showInstructions ? <ChevronUp className="w-4 h-4 text-gray-500" /> : <ChevronDown className="w-4 h-4 text-gray-500" />}
        </button>

        {showInstructions && (
          <div className="p-5 bg-white dark:bg-slate-800 space-y-4 text-sm text-gray-700 dark:text-gray-300">
            <div className="space-y-2">
              <h4 className="font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Laptop className="w-4 h-4 text-blue-600" />
                {isSwahili ? '1. Kwenye Kompyuta ya Windows (Hatua ya Mara Moja)' : '1. On Windows PC (One-time setup)'}
              </h4>
              <ol className="list-decimal list-inside space-y-1 text-xs sm:text-sm pl-2 leading-relaxed">
                <li>
                  {isSwahili 
                    ? 'Kwenye folda ya mfumo, bonyeza mara mbili faili la install_ssl_windows.bat na ukubali ruhusa ya Administrator (Yes).' 
                    : 'Inside the system folder, double-click install_ssl_windows.bat and accept Administrator prompt (Yes).'}
                </li>
                <li>
                  {isSwahili 
                    ? 'Hii itasakinisha cheti kwenye "Trusted Root Certification Authorities" na kuzuia onyo la usalama kwenye Chrome au Edge.' 
                    : 'This installs the certificate to "Trusted Root Certification Authorities" to eliminate browser warnings.'}
                </li>
                <li>
                  {isSwahili 
                    ? 'Ili kuwasha mfumo kwa HTTPS moja kwa moja, bonyeza faili la launch_pos_https.bat.' 
                    : 'To launch the system in HTTPS mode, double-click launch_pos_https.bat.'}
                </li>
              </ol>
            </div>

            <div className="space-y-2 pt-2 border-t border-gray-100 dark:border-slate-700">
              <h4 className="font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-emerald-600" />
                {isSwahili ? '2. Kwenye Simu ya Android au iPhone (Kwa ajili ya Scanner ya Kamera)' : '2. On Android / iPhone (For Camera Barcode Scanner)'}
              </h4>
              <ol className="list-decimal list-inside space-y-1 text-xs sm:text-sm pl-2 leading-relaxed">
                <li>
                  {isSwahili 
                    ? 'Bonyeza kitufe cha "Pakua Cheti" hapo juu ukiwa kwenye simu yako ili kupakua localhost.crt.' 
                    : 'Click the "Download Certificate" button above from your phone to download localhost.crt.'}
                </li>
                <li>
                  {isSwahili 
                    ? 'Nenda kwenye Mipangilio ya Simu (Settings) > Security & Privacy > Encryption & Credentials > Install a Certificate > CA Certificate.' 
                    : 'Go to Phone Settings > Security & Privacy > Encryption & Credentials > Install a Certificate > CA Certificate.'}
                </li>
                <li>
                  {isSwahili 
                    ? 'Chagua faili la localhost.crt ulilopakua na ubonyeze Install. Sasa kamera ya simu itafunguka bila kizuizi chochote!' 
                    : 'Select the downloaded localhost.crt file and tap Install. The camera barcode scanner will now work seamlessly!'}
                </li>
              </ol>
            </div>

            <div className="space-y-2 pt-2 border-t border-gray-100 dark:border-slate-700">
              <h4 className="font-bold text-gray-900 dark:text-white">
                {isSwahili ? '3. Amri za Terminal / Command Line:' : '3. Terminal / Command Line commands:'}
              </h4>
              <div className="space-y-1.5">
                <div className="bg-slate-900 text-slate-100 p-2.5 rounded-xl font-mono text-xs flex items-center justify-between">
                  <span>npm run dev:https</span>
                  <span className="text-gray-400 text-[11px]">{isSwahili ? 'Washa HTTPS ya moja kwa moja kwenye port 3000' : 'Start dedicated HTTPS on port 3000'}</span>
                </div>
                <div className="bg-slate-900 text-slate-100 p-2.5 rounded-xl font-mono text-xs flex items-center justify-between">
                  <span>npm run generate-ssl</span>
                  <span className="text-gray-400 text-[11px]">{isSwahili ? 'Tengeneza upya vyeti na kuongeza IP mpya' : 'Regenerate certificates with local IPs'}</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
