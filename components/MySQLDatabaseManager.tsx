import React, { useState, useEffect, useRef } from 'react';
import { useStore } from '../context/StoreContext';
import { authFetch } from '../services/authSession';
import { UserRole } from '../types';
import { 
  Database, 
  Server, 
  CheckCircle2, 
  AlertCircle, 
  RefreshCw, 
  Download, 
  Upload,
  Save, 
  Play, 
  Terminal, 
  ExternalLink, 
  Key, 
  Layers, 
  HardDrive,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  ShoppingBag,
  Receipt,
  Users,
  DollarSign,
  Zap,
  Trash2,
  Image as ImageIcon,
  FileCode,
  FileArchive,
  ArrowDownToLine,
  ArrowUpFromLine
} from 'lucide-react';

interface MySQLStatusData {
  connected: boolean;
  driver: string;
  host: string;
  port: number;
  user: string;
  database: string;
  tableCount: number;
  recordCounts?: {
    products: number;
    sales: number;
    customers: number;
    expenses: number;
    users: number;
    logs: number;
    images?: number;
  };
  lastSync: string | null;
  message: string;
  error?: string;
}

export const MySQLDatabaseManager: React.FC = () => {
  const { user, settings, showAlert, showConfirm } = useStore();
  const isSwahili = settings.language === 'sw';
  const isVendor = user?.role === UserRole.VENDOR || user?.username === 'vendor';
  const activeTenantId = user?.tenantId || settings?.tenantId || 'default';
  const currentBType = settings.businessType || 'RETAIL';

  const [dbStatus, setDbStatus] = useState<MySQLStatusData | null>(null);
  const [loading, setLoading] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);

  const fileSqlInputRef = useRef<HTMLInputElement>(null);
  const fileJsonInputRef = useRef<HTMLInputElement>(null);

  // Editable config state (Vendor only)
  const [config, setConfig] = useState({
    host: '127.0.0.1',
    port: 3306,
    user: 'root',
    password: '',
    database: 'nexus_pos'
  });

  const fetchStatus = async () => {
    setLoading(true);
    try {
      const res = await authFetch(
        '/api/database/status?bType=' + encodeURIComponent(currentBType) + '&tenantId=' + encodeURIComponent(activeTenantId)
      );
      if (res.ok) {
        const data: MySQLStatusData = await res.json();
        setDbStatus(data);
        setConfig(prev => ({
          ...prev,
          host: data.host || prev.host,
          port: data.port || prev.port,
          user: data.user || prev.user,
          database: data.database || prev.database
        }));
      }
    } catch (e: any) {
      console.warn('Could not fetch MySQL status:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStatus();
    // Auto refresh status every 10 seconds
    const interval = setInterval(fetchStatus, 10000);
    return () => clearInterval(interval);
  }, [activeTenantId, currentBType]);

  const handleTestConnection = async () => {
    if (!isVendor) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await authFetch('/api/database/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config)
      });
      const result = await res.json();
      setTestResult(result);
      if (result.success) {
        showAlert(
          isSwahili ? 'Muunganisho Umekamilika!' : 'Connection Successful!',
          isSwahili 
            ? `Imefanikiwa kuunganishwa na MySQL Server kwenye ${config.host}:${config.port}`
            : `Successfully connected to MySQL server on ${config.host}:${config.port}`
        );
        fetchStatus();
      } else {
        showAlert(
          isSwahili ? 'Kosa la Muunganisho' : 'Connection Failed',
          result.message || (isSwahili ? 'Hakikisha XAMPP MySQL imewashwa kwenye port 3306.' : 'Ensure XAMPP MySQL is running on port 3306.')
        );
      }
    } catch (e: any) {
      setTestResult({ success: false, message: e.message });
      showAlert(
        isSwahili ? 'Hitilafu ya Mtandao' : 'Network Error',
        isSwahili ? 'Imeshindwa kuwasiliana na server ya mfumo.' : 'Failed to reach system server.'
      );
    } finally {
      setTesting(false);
    }
  };

  const handleSaveConfig = async () => {
    if (!isVendor) return;
    setSaving(true);
    try {
      const res = await authFetch('/api/database/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config)
      });
      if (res.ok) {
        const updatedStatus = await res.json();
        setDbStatus(updatedStatus);
        showAlert(
          isSwahili ? 'Mipangilio Imehifadhiwa' : 'Configuration Saved',
          isSwahili 
            ? 'Mipangilio ya MySQL XAMPP imesasishwa na mfumo unajiunganisha na kuhifadhi data automatiki.'
            : 'MySQL XAMPP settings updated and reconnect attempt dispatched.'
        );
      }
    } catch (e: any) {
      showAlert(isSwahili ? 'Hitilafu' : 'Error', e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSyncToMySQL = async () => {
    showConfirm(
      isSwahili ? 'Sawazisha Data zote kwenda MySQL?' : 'Sync All Data to MySQL?',
      isSwahili
        ? 'Je, unataka kunakili data zote za biashara yako pekee (Bidhaa, Mauzo, Wateja, n.k.) kwenda kwenye MySQL database bila kugusa biashara nyingine?'
        : 'Do you want to sync all current records for your business only into MySQL without affecting other owners?',
      async () => {
        setSyncing(true);
        try {
          const res = await authFetch(
            '/api/database/sync?bType=' + encodeURIComponent(currentBType) + '&tenantId=' + encodeURIComponent(activeTenantId),
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ businessType: currentBType, tenantId: activeTenantId })
            }
          );
          const result = await res.json();
          if (result.success) {
            showAlert(
              isSwahili ? 'Imefanikiwa!' : 'Sync Complete!',
              isSwahili 
                ? 'Data zako zote zimenakiliwa na kuhifadhiwa kikamilifu kwenye seva ya MySQL!'
                : 'All records for your business synced successfully to MySQL!'
            );
            fetchStatus();
          } else {
            showAlert(
              isSwahili ? 'Hitilafu ya Kusawazisha' : 'Sync Warning',
              result.message || (isSwahili ? 'Hakikisha MySQL inafanya kazi.' : 'Ensure MySQL is active.')
            );
          }
        } catch (e: any) {
          showAlert(isSwahili ? 'Hitilafu' : 'Error', e.message);
        } finally {
          setSyncing(false);
        }
      },
      isSwahili ? 'Ndio, Sawazisha' : 'Yes, Sync Now'
    );
  };
  const bTypeName = 
    currentBType === 'RESTAURANT' ? (isSwahili ? 'Mgahawa / Cafe' : 'Restaurant') :
    currentBType === 'PHARMACY' ? (isSwahili ? 'Duka la Dawa (Pharmacy)' : 'Pharmacy') :
    currentBType === 'CAR_WASH' ? (isSwahili ? 'Kuosha Magari (Car Wash)' : 'Car Wash') :
    currentBType === 'STATIONERY' ? (isSwahili ? 'Stationery' : 'Stationery') :
    currentBType === 'MICROFINANCE' ? (isSwahili ? 'Mikopo / Microfinance' : 'Microfinance') :
    (isSwahili ? 'Rejareja (Retail)' : 'Retail');

  const handleResetDatabase = () => {
    showConfirm(
      isSwahili ? `Futa Data za ${bTypeName} Kwenye MySQL?` : `Purge ${bTypeName} Records in MySQL?`,
      isSwahili
        ? `Hatua hii itafuta data zote za majaribio (Demo Data), bidhaa, mauzo, na wateja wa akaunti yako ya ${bTypeName} pekee kutoka kwenye MySQL. Data za wamiliki wengine hazitaguswa.`
        : `This will purge all demo and transactional records for your ${bTypeName} account only from MySQL. Other business owners remain completely untouched.`,
      async () => {
        setSyncing(true);
        try {
          const res = await authFetch(
            '/api/database/reset?bType=' + encodeURIComponent(currentBType) + '&tenantId=' + encodeURIComponent(activeTenantId),
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ businessType: currentBType, tenantId: activeTenantId })
            }
          );
          const result = await res.json();
          if (result.success) {
            showAlert(
              isSwahili ? 'Usafishaji Umekamilika!' : 'Database Cleared!',
              isSwahili 
                ? `Data za biashara yako ya ${bTypeName} zimesafishwa kikamilifu bila kugusa wamiliki wengine!`
                : `All records for your ${bTypeName} business have been purged without affecting other owners!`
            );
            fetchStatus();
          } else {
            showAlert(isSwahili ? 'Hitilafu' : 'Error', result.message || 'Failed to reset tables');
          }
        } catch (e: any) {
          showAlert(isSwahili ? 'Hitilafu' : 'Error', e.message);
        } finally {
          setSyncing(false);
        }
      },
      isSwahili ? `Ndio, Futa ${bTypeName}` : `Yes, Purge ${bTypeName}`
    );
  };

  const triggerAuthenticatedDownload = async (url: string, fallbackName: string) => {
    try {
      const res = await authFetch(url);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || err.message || 'Imeshindikana kupakua faili.');
      }
      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = disposition.match(/filename="?([^"]+)"?/i);
      const filename = match?.[1] || fallbackName;
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    } catch (e: any) {
      showAlert(isSwahili ? 'Hitilafu ya Kupakua' : 'Download Error', e?.message || 'Failed to download backup.');
    }
  };

  const handleDownloadSQL = () => {
    triggerAuthenticatedDownload(
      '/api/database/export-sql?bType=' + encodeURIComponent(currentBType) + '&tenantId=' + encodeURIComponent(activeTenantId),
      `nexus_pos_${activeTenantId}_${currentBType.toLowerCase()}.sql`
    );
  };

  const handleDownloadJSON = () => {
    triggerAuthenticatedDownload(
      '/api/database/export-json?bType=' + encodeURIComponent(currentBType) + '&tenantId=' + encodeURIComponent(activeTenantId),
      `nexus_pos_${activeTenantId}_${currentBType.toLowerCase()}_backup.json`
    );
  };

  // Upload and Import Offline XAMPP SQL File (.sql) into this single owner's isolated tenant
  const handleUploadSQL = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    showConfirm(
      isSwahili ? 'Thibitisha Kupakia Database ya XAMPP (.sql)?' : 'Confirm XAMPP SQL Upload?',
      isSwahili
        ? `Je, una uhakika unataka kuingiza faili "${file.name}" kwenye akaunti yako (${activeTenantId})? Data zote za bidhaa, mauzo, wateja na matumizi zitawekwa kwako pekee bila kugusa wamiliki wengine.`
        : `Import "${file.name}" into your isolated business account (${activeTenantId})? Other owners on this server will not be affected.`,
      async () => {
        setImporting(true);
        try {
          const reader = new FileReader();
          reader.onload = async (event) => {
            const sqlContent = event.target?.result as string;
            if (!sqlContent || !sqlContent.trim()) {
              showAlert(isSwahili ? 'Hitilafu' : 'Error', isSwahili ? 'Faili ya SQL ni tupu.' : 'SQL file is empty.');
              setImporting(false);
              return;
            }

            const res = await authFetch(
              '/api/database/import-sql?bType=' + encodeURIComponent(currentBType) + '&tenantId=' + encodeURIComponent(activeTenantId),
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  sql: sqlContent,
                  businessType: currentBType,
                  tenantId: activeTenantId,
                  preserveOwnerAuth: true
                })
              }
            );

            const result = await res.json();
            if (result.success) {
              showAlert(
                isSwahili ? 'Database Imepakiwa Kikamilifu!' : 'SQL Database Imported Successfully!',
                result.message || (isSwahili 
                  ? `Imefanikiwa kuingiza data zako pekee kutoka faili la XAMPP (.sql).`
                  : `Successfully imported offline XAMPP SQL records into your isolated tenant.`)
              );
              fetchStatus();
              window.dispatchEvent(new CustomEvent('nexus:database-restored', {
                detail: { businessType: currentBType, tenantId: activeTenantId }
              }));
            } else {
              showAlert(
                isSwahili ? 'Hitilafu ya Ku-upload SQL' : 'SQL Import Error',
                result.message || (isSwahili ? 'Kuna hitilafu imetokea wakati wa kusoma faili la SQL.' : 'Failed to import SQL file.')
              );
            }
            setImporting(false);
          };
          reader.readAsText(file);
        } catch (err: any) {
          showAlert(isSwahili ? 'Hitilafu' : 'Error', err.message);
          setImporting(false);
        }
      },
      isSwahili ? 'Ndio, Pakia SQL' : 'Yes, Upload SQL'
    );

    // Reset input
    e.target.value = '';
  };

  // Upload and Restore JSON File (.json) into this single owner's isolated tenant
  const handleUploadJSON = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    showConfirm(
      isSwahili ? 'Thibitisha Kurejesha Nakala ya JSON?' : 'Confirm JSON Restore?',
      isSwahili
        ? `Je, unataka kurejesha nakala ya mfumo kutoka kwenye faili "${file.name}" kwa ajili ya biashara yako (${activeTenantId}) pekee?`
        : `Restore system records from "${file.name}" into your isolated business (${activeTenantId}) only?`,
      async () => {
        setImporting(true);
        try {
          const reader = new FileReader();
          reader.onload = async (event) => {
            try {
              const parsed = JSON.parse(event.target?.result as string);
              const res = await authFetch(
                '/api/database/restore-json?bType=' + encodeURIComponent(currentBType) + '&tenantId=' + encodeURIComponent(activeTenantId),
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ ...parsed, tenantId: activeTenantId, preserveOwnerAuth: true })
                }
              );
              const result = await res.json();
              if (result.success) {
                showAlert(
                  isSwahili ? 'Nakala Imerejeshwa Kikamilifu!' : 'Snapshot Restored Successfully!',
                  isSwahili 
                    ? 'Data zote zimehifadhiwa kwenye biashara yako pekee kwa usalama!'
                    : 'System data restored and synchronized into your isolated store!'
                );
                fetchStatus();
                window.dispatchEvent(new CustomEvent('nexus:database-restored', {
                  detail: { businessType: currentBType, tenantId: activeTenantId }
                }));
              } else {
                showAlert(isSwahili ? 'Hitilafu' : 'Error', result.message || 'Failed to restore JSON');
              }
            } catch (jsonErr: any) {
              showAlert(isSwahili ? 'Faili Batili' : 'Invalid JSON File', jsonErr.message);
            }
            setImporting(false);
          };
          reader.readAsText(file);
        } catch (err: any) {
          showAlert(isSwahili ? 'Hitilafu' : 'Error', err.message);
          setImporting(false);
        }
      },
      isSwahili ? 'Ndio, Rejesha JSON' : 'Yes, Restore JSON'
    );

    // Reset input
    e.target.value = '';
  };

  return (
    <div className="bg-white dark:bg-slate-800 p-6 sm:p-8 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-700 space-y-6">
      
      {/* Header & Status Ribbon */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-gray-100 dark:border-slate-700">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 bg-gradient-to-tr from-amber-500/20 to-orange-500/20 text-amber-600 dark:text-amber-400 rounded-2xl border border-amber-200/50 dark:border-amber-700/50">
            <Database className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-extrabold text-gray-900 dark:text-white tracking-tight">
                {isSwahili ? 'Database Kuu ya MySQL (XAMPP Server)' : 'MySQL Primary Database (XAMPP Server)'}
              </h2>
              <span className="px-2 py-0.5 text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300 rounded-md flex items-center gap-1">
                <Zap className="w-3 h-3" /> Auto-Sync
              </span>
              <span className="px-2 py-0.5 text-[10px] font-mono font-bold bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300 rounded-md">
                ID: {activeTenantId}
              </span>
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              {isSwahili 
                ? 'Data zako za mauzo, stoo na wateja zinatunzwa kwenye nafasi yako pekee na kusawazishwa na MySQL kwa usalama.' 
                : 'Your POS sales, inventory, and customers are strictly isolated per business owner and synced to MySQL.'}
            </p>
          </div>
        </div>

        {/* Live Status Indicator Pill */}
        <div className="flex items-center space-x-2">
          <div className={`px-3.5 py-1.5 rounded-full flex items-center space-x-2 text-xs font-bold border transition-colors shadow-sm ${
            dbStatus?.connected 
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60' 
              : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60'
          }`}>
            <span className={`w-2.5 h-2.5 rounded-full animate-pulse ${
              dbStatus?.connected ? 'bg-emerald-500' : 'bg-amber-500'
            }`} />
            <span>
              {dbStatus?.connected 
                ? (isSwahili ? 'MySQL XAMPP: Imeunganishwa (Auto-Sync Active)' : 'MySQL XAMPP: Connected (Auto-Sync Active)') 
                : (isSwahili ? 'MySQL: Inajiunganisha Automatiki...' : 'MySQL: Auto-reconnecting in background...')}
            </span>
          </div>

          <button
            type="button"
            onClick={fetchStatus}
            disabled={loading}
            title={isSwahili ? 'Onyesha upya hali ya MySQL' : 'Refresh MySQL Status'}
            className="p-2 text-gray-400 hover:text-primary hover:bg-gray-50 dark:hover:bg-slate-700 rounded-xl transition-all active:scale-95"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-primary' : ''}`} />
          </button>
        </div>
      </div>

      {/* Live MySQL Database Record Counters */}
      {dbStatus?.connected && dbStatus.recordCounts && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7 gap-3">
          <div className="bg-blue-50/70 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/40 p-3 rounded-2xl">
            <div className="flex items-center space-x-1.5 text-blue-600 dark:text-blue-400 text-xs font-bold mb-1">
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>{isSwahili ? 'Bidhaa' : 'Products'}</span>
            </div>
            <div className="text-lg font-black text-gray-900 dark:text-white">
              {dbStatus.recordCounts.products}
            </div>
            <span className="text-[10px] text-gray-500 dark:text-gray-400">nexus_products</span>
          </div>

          <div className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/40 p-3 rounded-2xl">
            <div className="flex items-center space-x-1.5 text-emerald-600 dark:text-emerald-400 text-xs font-bold mb-1">
              <Receipt className="w-3.5 h-3.5" />
              <span>{isSwahili ? 'Mauzo' : 'Sales'}</span>
            </div>
            <div className="text-lg font-black text-gray-900 dark:text-white">
              {dbStatus.recordCounts.sales}
            </div>
            <span className="text-[10px] text-gray-500 dark:text-gray-400">nexus_sales</span>
          </div>

          <div className="bg-purple-50/70 dark:bg-purple-950/30 border border-purple-100 dark:border-purple-900/40 p-3 rounded-2xl">
            <div className="flex items-center space-x-1.5 text-purple-600 dark:text-purple-400 text-xs font-bold mb-1">
              <Users className="w-3.5 h-3.5" />
              <span>{isSwahili ? 'Wateja' : 'Customers'}</span>
            </div>
            <div className="text-lg font-black text-gray-900 dark:text-white">
              {dbStatus.recordCounts.customers}
            </div>
            <span className="text-[10px] text-gray-500 dark:text-gray-400">nexus_customers</span>
          </div>

          <div className="bg-rose-50/70 dark:bg-rose-950/30 border border-rose-100 dark:border-rose-900/40 p-3 rounded-2xl">
            <div className="flex items-center space-x-1.5 text-rose-600 dark:text-rose-400 text-xs font-bold mb-1">
              <DollarSign className="w-3.5 h-3.5" />
              <span>{isSwahili ? 'Matumizi' : 'Expenses'}</span>
            </div>
            <div className="text-lg font-black text-gray-900 dark:text-white">
              {dbStatus.recordCounts.expenses}
            </div>
            <span className="text-[10px] text-gray-500 dark:text-gray-400">nexus_expenses</span>
          </div>

          <div className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900/40 p-3 rounded-2xl">
            <div className="flex items-center space-x-1.5 text-amber-600 dark:text-amber-400 text-xs font-bold mb-1">
              <Users className="w-3.5 h-3.5" />
              <span>{isSwahili ? 'Watumiaji' : 'Users'}</span>
            </div>
            <div className="text-lg font-black text-gray-900 dark:text-white">
              {dbStatus.recordCounts.users}
            </div>
            <span className="text-[10px] text-gray-500 dark:text-gray-400">nexus_users</span>
          </div>

          <div className="bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/40 p-3 rounded-2xl">
            <div className="flex items-center space-x-1.5 text-indigo-600 dark:text-indigo-400 text-xs font-bold mb-1">
              <ImageIcon className="w-3.5 h-3.5" />
              <span>{isSwahili ? 'Picha' : 'Images'}</span>
            </div>
            <div className="text-lg font-black text-gray-900 dark:text-white">
              {dbStatus.recordCounts.images ?? 0}
            </div>
            <span className="text-[10px] text-gray-500 dark:text-gray-400">nexus_images</span>
          </div>

          <div className="bg-slate-100 dark:bg-slate-700/50 border border-gray-200 dark:border-slate-600 p-3 rounded-2xl">
            <div className="flex items-center space-x-1.5 text-gray-600 dark:text-gray-300 text-xs font-bold mb-1">
              <Layers className="w-3.5 h-3.5" />
              <span>{isSwahili ? 'Majedwali' : 'Tables'}</span>
            </div>
            <div className="text-lg font-black text-gray-900 dark:text-white">
              {dbStatus.tableCount}
            </div>
            <span className="text-[10px] text-gray-500 dark:text-gray-400">All Tables Active</span>
          </div>
        </div>
      )}

      {/* DEDICATED DATABASE DOWNLOAD & UPLOAD (EXPORT & IMPORT) PANEL */}
      <div className="bg-gradient-to-r from-blue-50/70 via-indigo-50/60 to-purple-50/70 dark:from-blue-950/30 dark:via-indigo-950/30 dark:to-purple-950/30 p-5 sm:p-6 rounded-2xl border border-blue-100 dark:border-blue-900/40 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-blue-600 text-white rounded-xl shadow-sm">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-gray-900 dark:text-white text-base">
                {isSwahili ? 'Pakua & Pakia Database (Backup & Restore MySQL)' : 'Download & Upload Database (MySQL Backup & Restore)'}
              </h3>
              <p className="text-xs text-gray-600 dark:text-gray-400">
                {isSwahili 
                  ? 'Unaweza kupakua nakala kamili ya MySQL (.sql au .json) au kupakia database yako moja kwa moja kwenye mfumo na XAMPP' 
                  : 'Export complete database backup (.sql / .json) or upload and restore directly into MySQL XAMPP'}
              </p>
            </div>
          </div>
        </div>

        {/* Action Grid: 2 Download Options & 2 Upload Options */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          
          {/* Download (Export) Card */}
          <div className="bg-white dark:bg-slate-900/80 p-4 rounded-xl border border-gray-200/80 dark:border-slate-700 shadow-sm flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center space-x-2 text-blue-700 dark:text-blue-400 font-bold text-sm mb-1">
                <ArrowDownToLine className="w-4 h-4" />
                <span>{isSwahili ? 'Pakua Database (Kudownload Backup)' : 'Download Database (Export Backup)'}</span>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
                {isSwahili 
                  ? 'Pakua data zote za duka lako (bidhaa, mauzo, picha na wateja) katika mfumo wa SQL tayari kwa phpMyAdmin au JSON.'
                  : 'Download complete store state including tables, products, sales, and optimized image catalog.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={handleDownloadSQL}
                className="flex items-center justify-center space-x-2 px-3 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-sm transition-all active:scale-95"
              >
                <FileCode className="w-4 h-4" />
                <span>{isSwahili ? 'Pakua SQL (.sql)' : 'Download .SQL File'}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadJSON}
                className="flex items-center justify-center space-x-2 px-3 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-sm transition-all active:scale-95"
              >
                <FileArchive className="w-4 h-4" />
                <span>{isSwahili ? 'Pakua JSON (.json)' : 'Download .JSON File'}</span>
              </button>
            </div>
          </div>

          {/* Upload (Import) Card */}
          <div className="bg-white dark:bg-slate-900/80 p-4 rounded-xl border border-gray-200/80 dark:border-slate-700 shadow-sm flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center space-x-2 text-emerald-700 dark:text-emerald-400 font-bold text-sm mb-1">
                <ArrowUpFromLine className="w-4 h-4" />
                <span>{isSwahili ? 'Pakia Database (Ku-upload & Restore)' : 'Upload Database (Import & Restore)'}</span>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
                {isSwahili 
                  ? 'Chagua faili ya `.sql` au `.json` kutoka kwenye kompyuta yako ili kuingiza na kuendesha moja kwa moja kwenye MySQL.'
                  : 'Select an existing `.sql` or `.json` file from your device to restore and execute into MySQL.'}
              </p>
            </div>

            {/* Hidden File Inputs */}
            <input 
              type="file" 
              ref={fileSqlInputRef} 
              className="hidden" 
              accept=".sql" 
              onChange={handleUploadSQL} 
            />
            <input 
              type="file" 
              ref={fileJsonInputRef} 
              className="hidden" 
              accept=".json" 
              onChange={handleUploadJSON} 
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => fileSqlInputRef.current?.click()}
                disabled={importing}
                className="flex items-center justify-center space-x-2 px-3 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-sm transition-all active:scale-95 disabled:opacity-50"
              >
                {importing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                <span>{isSwahili ? 'Pakia Faili ya .SQL' : 'Upload .SQL File'}</span>
              </button>

              <button
                type="button"
                onClick={() => fileJsonInputRef.current?.click()}
                disabled={importing}
                className="flex items-center justify-center space-x-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-800 dark:text-gray-200 border border-gray-300 dark:border-slate-600 text-xs font-bold rounded-xl shadow-sm transition-all active:scale-95 disabled:opacity-50"
              >
                {importing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                <span>{isSwahili ? 'Pakia Faili ya .JSON' : 'Upload .JSON File'}</span>
              </button>
            </div>
          </div>

        </div>
      </div>

      {/* Info Notice Banner */}
      <div className="bg-slate-50 dark:bg-slate-900/60 p-4 rounded-2xl border border-gray-200/70 dark:border-slate-700 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
        <div className="flex items-start space-x-3 text-gray-600 dark:text-gray-300">
          <Server className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold text-gray-900 dark:text-white mr-1">
              {isSwahili ? 'Seva ya MySQL:' : 'MySQL Server Info:'}
            </span>
            <span>
              {dbStatus?.host}:{dbStatus?.port} | DB: <code className="font-mono font-bold text-blue-600 dark:text-blue-400">{dbStatus?.database || 'nexus_pos'}</code>
              {dbStatus?.lastSync ? ` (Mwisho kusawazishwa: ${new Date(dbStatus.lastSync).toLocaleTimeString()})` : ''}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowInstructions(!showInstructions)}
            className="text-primary hover:underline font-bold flex items-center space-x-1"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span>{isSwahili ? 'Mwongozo wa XAMPP (Hatua kwa Hatua)' : 'XAMPP Step-by-Step Guide'}</span>
            {showInstructions ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Collapsible XAMPP Setup Guide */}
      {showInstructions && (
        <div className="p-5 bg-blue-50/80 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900/50 rounded-2xl text-xs space-y-3 animate-in fade-in slide-in-from-top-2">
          <h4 className="font-bold text-blue-950 dark:text-blue-200 text-sm flex items-center space-x-2">
            <Terminal className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>{isSwahili ? 'Jinsi ya Kuunganisha na XAMPP phpMyAdmin:' : 'How to connect with XAMPP phpMyAdmin:'}</span>
          </h4>
          <ol className="list-decimal list-inside space-y-2 text-blue-900 dark:text-blue-300 leading-relaxed font-medium pl-1">
            <li>
              <strong>{isSwahili ? 'Washa XAMPP Control Panel:' : 'Start XAMPP Control Panel:'}</strong> {isSwahili ? 'Fungua XAMPP kisha bonyeza "Start" kwenye Apache na MySQL.' : 'Open XAMPP on your PC and click "Start" next to Apache and MySQL.'}
            </li>
            <li>
              <strong>{isSwahili ? 'Pakua Faili ya SQL:' : 'Download SQL Dump:'}</strong> {isSwahili ? 'Bonyeza kitufe cha "Pakua Faili ya SQL ya XAMPP" hapa chini ili kupata faili ya `nexus_pos_xampp.sql`.' : 'Click "Download XAMPP SQL Schema" below to get `nexus_pos_xampp.sql`.'}
            </li>
            <li>
              <strong>{isSwahili ? 'Fungua phpMyAdmin:' : 'Open phpMyAdmin:'}</strong> {isSwahili ? 'Fungua kivinjari chako kisha tembelea' : 'Open your browser and visit'}{' '}
              <a href="http://localhost/phpmyadmin" target="_blank" rel="noreferrer" className="underline font-bold text-blue-700 dark:text-blue-300 inline-flex items-center gap-1">
                http://localhost/phpmyadmin <ExternalLink className="w-3 h-3" />
              </a>.
            </li>
            <li>
              <strong>{isSwahili ? 'Import Database:' : 'Import Database:'}</strong> {isSwahili ? 'Kwenye phpMyAdmin, bonyeza "Import" menu ya juu, chagua faili uliyopakua, kisha bonyeza kitufe cha "Import / Go".' : 'Click "Import" at the top menu, choose the downloaded .sql file, and click "Import / Go".'}
            </li>
            <li>
              <strong>{isSwahili ? 'Tayari & Moja kwa moja!' : 'Ready & Automatic!'}</strong> {isSwahili ? 'Mfumo unanasa kila mauzo na kila mabadiliko ya stoo na kuyatuma moja kwa moja kwenye MySQL Database ya XAMPP.' : 'The system captures every sale and stock change and pushes them automatically to your XAMPP MySQL tables.'}
            </li>
          </ol>
        </div>
      )}

      {/* Configuration Form Inputs (Vendor Only) */}
      {isVendor ? (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div>
          <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
            {isSwahili ? 'Seva / Host (VPS / XAMPP)' : 'Host / Server'}
          </label>
          <input
            type="text"
            value={config.host}
            onChange={(e) => setConfig({ ...config, host: e.target.value })}
            placeholder="127.0.0.1 au IP ya MySQL Server"
            className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-mono dark:text-white focus:ring-2 focus:ring-primary outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
            {isSwahili ? 'Lango / Port' : 'MySQL Port'}
          </label>
          <input
            type="number"
            value={config.port}
            onChange={(e) => setConfig({ ...config, port: parseInt(e.target.value, 10) || 3306 })}
            placeholder="3306"
            className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-mono dark:text-white focus:ring-2 focus:ring-primary outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
            {isSwahili ? 'Jina la Database' : 'Database Name'}
          </label>
          <input
            type="text"
            value={config.database}
            onChange={(e) => setConfig({ ...config, database: e.target.value })}
            placeholder="nexus_pos"
            className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-mono dark:text-white focus:ring-2 focus:ring-primary outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
            {isSwahili ? 'Mtumiaji / User (VPS: nexus_pos | XAMPP: root)' : 'MySQL Username'}
          </label>
          <input
            type="text"
            value={config.user}
            onChange={(e) => setConfig({ ...config, user: e.target.value })}
            placeholder="nexus_pos"
            className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-mono dark:text-white focus:ring-2 focus:ring-primary outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
            {isSwahili ? 'Nenosiri / Password (lipo kwenye .env ya VPS)' : 'MySQL Password'}
          </label>
          <input
            type="password"
            value={config.password}
            onChange={(e) => setConfig({ ...config, password: e.target.value })}
            placeholder={isSwahili ? '(Password ya MySQL au acha wazi kwa XAMPP)' : '(VPS MySQL password or empty for XAMPP)'}
            className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-mono dark:text-white focus:ring-2 focus:ring-primary outline-none"
          />
        </div>

        <div className="flex items-end space-x-2">
          <button
            type="button"
            onClick={handleTestConnection}
            disabled={testing}
            className="flex-1 px-3 py-2.5 bg-gray-100 dark:bg-slate-700 hover:bg-gray-200 dark:hover:bg-slate-600 text-gray-800 dark:text-gray-200 font-bold text-xs rounded-xl transition-all flex items-center justify-center space-x-1.5 active:scale-95"
          >
            {testing ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-primary" />
            ) : (
              <Play className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            )}
            <span>{isSwahili ? 'Jaribu Muunganisho' : 'Test Connection'}</span>
          </button>

          <button
            type="button"
            onClick={handleSaveConfig}
            disabled={saving}
            className="flex-1 px-3 py-2.5 bg-primary hover:brightness-110 text-white font-bold text-xs rounded-xl shadow-sm transition-all flex items-center justify-center space-x-1.5 active:scale-95"
          >
            {saving ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>{isSwahili ? 'Hifadhi' : 'Save Config'}</span>
          </button>
        </div>
      </div>
      ) : (
      <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/50 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2.5">
        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
        <span>
          {isSwahili
            ? `Unaweza kuleta database yako ya zamani ya XAMPP (.sql au .json) kupitia vitufe vya "Pakia Database" hapo juu — mfumo utaingiza data kwenye akaunti yako (${activeTenantId}) pekee bila kugusa wamiliki wengine.`
            : `You can import your offline XAMPP database (.sql or .json) using the Upload buttons above — records are restored exclusively to your business (${activeTenantId}) without affecting other owners.`}
        </span>
      </div>
      )}

      {/* Action Buttons: Export SQL & Force Sync */}
      <div className="pt-4 border-t border-gray-100 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleDownloadSQL}
            className="flex items-center space-x-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-sm transition-colors"
          >
            <Download className="w-4 h-4" />
            <span>{isSwahili ? 'Pakua Faili ya SQL ya XAMPP (.sql)' : 'Download XAMPP SQL Schema (.sql)'}</span>
          </button>

          <button
            type="button"
            onClick={handleSyncToMySQL}
            disabled={syncing}
            className="flex items-center space-x-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-sm transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
            <span>{isSwahili ? 'Sawazisha Sasa Hivi Kwenda MySQL' : 'Sync Immediately to MySQL'}</span>
          </button>

          <button
            type="button"
            onClick={handleResetDatabase}
            disabled={syncing}
            className="flex items-center space-x-2 px-4 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800 text-xs font-bold rounded-xl transition-colors"
          >
            <Trash2 className="w-4 h-4 text-rose-500" />
            <span>{isSwahili ? 'Futa Data za Demo Kwenye MySQL' : 'Purge MySQL Demo Records'}</span>
          </button>
        </div>

        <a
          href="http://localhost/phpmyadmin"
          target="_blank"
          rel="noreferrer"
          className="flex items-center space-x-1.5 text-xs text-gray-500 dark:text-gray-400 hover:text-primary transition-colors font-semibold"
        >
          <span>{isSwahili ? 'Fungua phpMyAdmin' : 'Open phpMyAdmin'}</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

    </div>
  );
};
