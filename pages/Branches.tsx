import React, { useState } from 'react';
import { useStore } from '../context/StoreContext';
import { 
  Building2, MapPin, Phone, Mail, User, Plus, Check, 
  Trash2, Edit3, Star, AlertCircle, ShieldCheck, 
  Sparkles, CheckCircle2, ArrowRight, Search, TrendingUp,
  DollarSign, ShoppingCart, Layers, ExternalLink
} from 'lucide-react';
import { Branch } from '../types';
import { BranchModal } from '../components/BranchModal';

export const Branches: React.FC = () => {
  const { 
    accessibleBranches,
    isBranchRestricted,
    activeBranchId, 
    setActiveBranch, 
    deleteBranch, 
    setMainBranch, 
    settings, 
    sales,
    showConfirm 
  } = useStore();

  const branches = accessibleBranches;
  const [searchQuery, setSearchQuery] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editBranch, setEditBranch] = useState<Branch | null>(null);

  const filteredBranches = branches.filter(b => 
    b.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    b.address.toLowerCase().includes(searchQuery.toLowerCase()) ||
    b.code.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (b.managerName && b.managerName.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const totalBranches = branches.length;
  const activeBranch = branches.find(b => b.id === activeBranchId) || branches[0];
  const mainBranch = branches.find(b => b.isMain) || branches[0];

  const handleOpenAdd = () => {
    setEditBranch(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (branch: Branch) => {
    setEditBranch(branch);
    setIsModalOpen(true);
  };

  const handleDelete = (branch: Branch) => {
    showConfirm(
      'Futa Tawi',
      `Je, una uhakika unataka kufuta tawi la "${branch.name}"? Mauzo yaliyokwishafanyika yataendelea kubaki kwenye ripoti.`,
      () => {
        deleteBranch(branch.id);
      }
    );
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto font-sans">
      
      {/* Top Banner Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 p-6 sm:p-8 rounded-[2.5rem] text-white shadow-xl border border-white/10 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-blue-500/10 rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10 space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/20 text-blue-300 text-xs font-bold uppercase tracking-wider border border-blue-500/30">
            <Building2 className="w-3.5 h-3.5" />
            <span>Multi-Store & Branches Engine</span>
          </div>
          <h1 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tight text-white">
            Matawi ya Biashara Yako (Branches)
          </h1>
          <p className="text-slate-300 text-xs sm:text-sm max-w-2xl leading-relaxed">
            Ongeza na kusimamia maduka, stoo au matawi mengine ya <strong>{settings.storeName || 'Biashara Yako'}</strong>. Badilisha tawi unalofanyia kazi kwa mbofyo mmoja tu.
          </p>
        </div>

        {!isBranchRestricted && (
        <div className="relative z-10 flex items-center gap-3">
          <button
            type="button"
            onClick={handleOpenAdd}
            className="px-6 py-3.5 rounded-2xl bg-gradient-to-r from-blue-600 to-teal-600 hover:from-blue-500 hover:to-teal-500 text-white font-extrabold text-sm shadow-xl shadow-blue-500/25 flex items-center gap-2 transition-all active:scale-95 shrink-0"
          >
            <Plus className="w-5 h-5" />
            <span>Tengeneza Tawi Jipya</span>
          </button>
        </div>
        )}
      </div>

      {/* Stats Overview Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        
        <div className="p-5 rounded-3xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 shadow-xs">
          <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Jumla ya Matawi</span>
          <div className="flex items-baseline gap-2 mt-2">
            <span className="text-3xl font-black text-slate-900 dark:text-white">{totalBranches}</span>
            <span className="text-xs font-semibold text-slate-400">matawi yote</span>
          </div>
        </div>

        <div className="p-5 rounded-3xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 shadow-xs">
          <span className="text-xs font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider">Tawi Linalotumika</span>
          <p className="text-lg font-black text-slate-900 dark:text-white mt-2 truncate">
            {activeBranch?.name || 'Tawi Kuu'}
          </p>
          <span className="text-[11px] text-emerald-600 font-bold flex items-center gap-1 mt-0.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            <span>Linatumika sasa</span>
          </span>
        </div>

        <div className="p-5 rounded-3xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 shadow-xs">
          <span className="text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">Tawi Kuu (HQ)</span>
          <p className="text-lg font-black text-slate-900 dark:text-white mt-2 truncate">
            {mainBranch?.name || 'Tawi Kuu'}
          </p>
          <span className="text-[11px] text-slate-400 font-medium mt-0.5 block truncate">
            {mainBranch?.address || 'Eneo Kuu'}
          </span>
        </div>

        <div className="p-5 rounded-3xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 shadow-xs">
          <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">Mauzo Yote ya POS</span>
          <div className="flex items-baseline gap-2 mt-2">
            <span className="text-2xl font-black text-slate-900 dark:text-white">{sales.length}</span>
            <span className="text-xs font-semibold text-slate-400">miamala</span>
          </div>
        </div>

      </div>

      {/* Search & Filter Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-white dark:bg-slate-800 p-4 rounded-3xl border border-slate-200/80 dark:border-slate-700 shadow-xs">
        <div className="relative w-full sm:w-96">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tafuta tawi kwa jina, mtaa, namba au msimamizi..."
            className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:border-blue-500 font-medium"
          />
        </div>

        <div className="text-xs text-slate-500 font-medium">
          Matawi <strong>{filteredBranches.length}</strong> yamepatikana
        </div>
      </div>

      {/* Branches Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {filteredBranches.map((branch) => {
          const isActive = activeBranchId === branch.id;
          const branchSales = sales.filter(s => s.branchId === branch.id || (!s.branchId && branch.isMain));
          const totalRevenue = branchSales.reduce((sum, s) => sum + (s.totalAmount || 0), 0);

          return (
            <div
              key={branch.id}
              className={`rounded-3xl p-6 border transition-all flex flex-col justify-between relative bg-white dark:bg-slate-800 ${
                isActive
                  ? 'border-blue-500 shadow-lg ring-2 ring-blue-500/30'
                  : 'border-slate-200/80 dark:border-slate-700 hover:shadow-md'
              }`}
            >
              <div>
                {/* Top Badge Row */}
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-mono text-xs font-black px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                      {branch.code}
                    </span>
                    {branch.isMain && (
                      <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300 dark:border-amber-800 flex items-center gap-1">
                        <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                        <span>Tawi Kuu (HQ)</span>
                      </span>
                    )}
                  </div>

                  {/* Actions Dropdown / Buttons */}
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleOpenEdit(branch)}
                      className="p-2 rounded-xl text-slate-500 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                      title="Hariri taarifa za tawi"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    {!branch.isMain && branches.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDelete(branch)}
                        className="p-2 rounded-xl text-rose-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                        title="Futa tawi hili"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Branch Name */}
                <h3 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <span>{branch.name}</span>
                  {isActive && (
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
                  )}
                </h3>

                {/* Location & Details */}
                <div className="mt-4 space-y-2 text-xs text-slate-600 dark:text-slate-300">
                  <p className="flex items-start gap-2">
                    <MapPin className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                    <span>{branch.address}</span>
                  </p>
                  <p className="flex items-center gap-2">
                    <Phone className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span className="font-mono">{branch.phone}</span>
                  </p>
                  {branch.managerName && (
                    <p className="flex items-center gap-2">
                      <User className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <span>Msimamizi: <strong>{branch.managerName}</strong></span>
                    </p>
                  )}
                  {branch.email && (
                    <p className="flex items-center gap-2 text-slate-500">
                      <Mail className="w-4 h-4 shrink-0" />
                      <span className="truncate">{branch.email}</span>
                    </p>
                  )}
                </div>

                {/* Performance Box */}
                <div className="mt-5 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200/60 dark:border-slate-800 flex items-center justify-between text-xs">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Jumla ya Mauzo</span>
                    <span className="font-extrabold text-sm text-slate-900 dark:text-white">
                      TZS {totalRevenue.toLocaleString()}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Miamala</span>
                    <span className="font-extrabold text-sm text-blue-600 dark:text-blue-400">
                      {branchSales.length} risiti
                    </span>
                  </div>
                </div>
              </div>

              {/* Bottom Action Footer */}
              <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-700/60 flex items-center justify-between gap-2">
                {isActive ? (
                  <div className="w-full py-2.5 px-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-bold flex items-center justify-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    <span>Tawi Linalotumika Sasa</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setActiveBranch(branch.id)}
                    className="w-full py-2.5 px-3 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-all shadow-md flex items-center justify-center gap-2 active:scale-95"
                  >
                    <span>Tumia Tawi Hili</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}

                {!branch.isMain && (
                  <button
                    type="button"
                    onClick={() => setMainBranch(branch.id)}
                    className="p-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 hover:bg-amber-50 hover:border-amber-300 dark:hover:bg-amber-950/40 text-slate-600 hover:text-amber-600 transition-colors shrink-0"
                    title="Weka hili liwe Tawi Kuu la Biashara"
                  >
                    <Star className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {filteredBranches.length === 0 && (
        <div className="text-center py-16 bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 p-8 space-y-4">
          <div className="w-16 h-16 rounded-3xl bg-blue-50 dark:bg-blue-950/50 flex items-center justify-center mx-auto text-blue-600">
            <Building2 className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-white">
            Hakuna Tawi Lililopatikana
          </h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            Hujaongeza tawi linalolingana na utafutaji wako. Bofya kitufe cha chini ili kuongeza tawi jipya la biashara yako.
          </p>
          <button
            type="button"
            onClick={handleOpenAdd}
            className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md transition-all inline-flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            <span>Tengeneza Tawi Jipya Sasa</span>
          </button>
        </div>
      )}

      {/* Modal for Creating & Editing Branch */}
      <BranchModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        initialEditBranch={editBranch}
      />

    </div>
  );
};

export default Branches;
