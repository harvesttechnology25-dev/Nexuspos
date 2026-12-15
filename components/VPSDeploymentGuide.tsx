import React, { useState } from 'react';
import { 
  Server, Terminal, Shield, Globe, Cpu, Check, Copy, 
  ExternalLink, Download, FileCode, CheckCircle2, ChevronRight,
  Sparkles, AlertCircle
} from 'lucide-react';

export const VPSDeploymentGuide: React.FC = () => {
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  const copyToClipboard = (text: string, index: number) => {
    navigator.clipboard.writeText(text);
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  const steps = [
    {
      titleSw: '1. Pakia Code GitHub kisha Vuta Kwenye Contabo VPS',
      titleEn: '1. Push to GitHub & Clone on Contabo VPS',
      descSw: 'Baada ya kupakia code kwenye GitHub repository yako (Private/Public), ingia kwenye Contabo VPS kwa SSH na uvute code:',
      command: 'ssh root@IP_YA_VPS_YAKO\nsudo apt-get update && sudo apt-get install -y git\ngit clone https://github.com/harvesttechnology25-dev/Nexuspos.git /var/www/nexus-pos\ncd /var/www/nexus-pos'
    },
    {
      titleSw: '2. Endesha Script ya Ufungaji wa Contabo Moja kwa Moja',
      titleEn: '2. Run Contabo One-Click Deployment Script',
      descSw: 'Script itasakinisha Node.js 20, MySQL, Nginx, PM2, UFW firewall, itatengeneza .env, backup cron na kujenga mfumo kiotomatiki:',
      command: 'chmod +x deploy_vps.sh update_vps.sh backup_mysql.sh\n./deploy_vps.sh nexuspos.co.tz'
    },
    {
      titleSw: '3. Weka Cheti cha Bure cha Usalama (Free SSL Let\'s Encrypt)',
      titleEn: '3. Obtain Free SSL with Certbot',
      descSw: 'Hakikisha A Record ya domain yako inaelekeza kwenye IP ya Contabo VPS, kisha washa HTTPS ya bure inayojisasisha kiotomatiki:',
      command: 'sudo certbot --nginx -d nexuspos.co.tz -d www.nexuspos.co.tz'
    },
    {
      titleSw: '4. Kuvuta Masasisho Kutoka GitHub & Kusimamia PM2',
      titleEn: '4. Pull Updates from GitHub & PM2 Monitoring',
      descSw: 'Kila unapoweka mabadiliko mapya GitHub, vuta na uwashe upya bila kupoteza data kupitia ./update_vps.sh:',
      command: './update_vps.sh\npm2 status\npm2 logs nexus-pos'
    }
  ];

  return (
    <div className="bg-white dark:bg-slate-800 p-6 md:p-8 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-700">
      
      {/* Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 bg-indigo-50 dark:bg-indigo-950/50 rounded-2xl text-indigo-600 dark:text-indigo-400">
            <Server className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <span>Mwongozo wa Kuweka Mfumo Mtandaoni (VPS Cloud Deployment)</span>
              <span className="text-[10px] bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 px-2 py-0.5 rounded-full uppercase font-bold">
                Online VPS
              </span>
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Jinsi ya kurusha huu mfumo mtandaoni kwenye VPS (Ubuntu/Debian) uweze kutumika popote duniani masaa 24/7.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <a
            href="/deploy_vps.sh"
            download="deploy_vps.sh"
            className="px-3.5 py-2 rounded-xl bg-gray-100 dark:bg-slate-700 hover:bg-gray-200 dark:hover:bg-slate-600 text-gray-700 dark:text-gray-300 text-xs font-bold flex items-center gap-1.5 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>deploy_vps.sh</span>
          </a>
          <a
            href="/nginx-pos.conf"
            download="nginx-pos.conf"
            className="px-3.5 py-2 rounded-xl bg-gray-100 dark:bg-slate-700 hover:bg-gray-200 dark:hover:bg-slate-600 text-gray-700 dark:text-gray-300 text-xs font-bold flex items-center gap-1.5 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>nginx-pos.conf</span>
          </a>
        </div>
      </div>

      {/* Specifications & Key Benefits */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 mb-6">
        <div className="p-4 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/30">
          <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400 font-bold text-xs mb-1">
            <Cpu className="w-4 h-4" />
            <span>Vipimo Vinavyopendekezwa</span>
          </div>
          <p className="text-xs text-gray-700 dark:text-gray-300">
            Ubuntu 22.04 au 24.04 LTS, 1GB au 2GB RAM, 1 vCPU, 25GB SSD Storage (Inatosha maduka na watumiaji wengi).
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/30">
          <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-bold text-xs mb-1">
            <Globe className="w-4 h-4" />
            <span>Watoa Huduma Bora wa VPS</span>
          </div>
          <p className="text-xs text-gray-700 dark:text-gray-300">
            Contabo (€4.50/mwezi), DigitalOcean ($4-$6/mo), Hetzner, Linode, au Hostinger VPS.
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-blue-50/60 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/30">
          <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400 font-bold text-xs mb-1">
            <Shield className="w-4 h-4" />
            <span>Ulinzi na SSL ya Bure</span>
          </div>
          <p className="text-xs text-gray-700 dark:text-gray-300">
            Ulinzi wa firewall (UFW), Nginx reverse proxy na cheti cha bure cha SSL cha Let's Encrypt (HTTPS).
          </p>
        </div>
      </div>

      {/* Step by Step Commands */}
      <div className="space-y-4">
        {steps.map((st, idx) => (
          <div 
            key={idx}
            className="p-4 rounded-2xl bg-gray-50 dark:bg-slate-900/50 border border-gray-200 dark:border-slate-700/80"
          >
            <div className="flex items-center justify-between mb-1.5">
              <h4 className="text-sm font-bold text-gray-900 dark:text-white">
                {st.titleSw}
              </h4>
              <button
                type="button"
                onClick={() => copyToClipboard(st.command, idx)}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-700 dark:text-gray-300 hover:text-blue-600 text-xs font-semibold flex items-center gap-1 transition-all"
              >
                {copiedIndex === idx ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    <span className="text-emerald-500 font-bold">Imenakiliwa!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Nakili (Copy)</span>
                  </>
                )}
              </button>
            </div>
            
            <p className="text-xs text-gray-600 dark:text-gray-400 mb-2.5">
              {st.descSw}
            </p>

            <pre className="p-3 rounded-xl bg-gray-900 text-emerald-400 font-mono text-xs overflow-x-auto selection:bg-emerald-500 selection:text-black">
              <code>{st.command}</code>
            </pre>
          </div>
        ))}
      </div>

      <div className="mt-5 p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900/30 flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="text-xs text-amber-900 dark:text-amber-300">
          <p className="font-bold">Kidokezo cha Usalama & Uunganishaji:</p>
          <p className="mt-0.5 text-amber-800 dark:text-amber-400">
            Unapoweka mfumo kwenye VPS, unganisha Domain yako (k.m. <code>A Record</code> inaelekeza kwenye IP ya VPS). Hakikisha pia umehifadhi nakala ya <code>.env</code> na <code>mysql_config.json</code> kwa ajili ya muunganisho salama wa hifadhidata.
          </p>
        </div>
      </div>

    </div>
  );
};
