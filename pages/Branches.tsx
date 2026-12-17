import React, { useState, useMemo } from 'react';
import { useStore } from '../context/StoreContext';
import { 
  Building2, MapPin, Phone, Mail, User, Plus, 
  Trash2, Edit3, Star, CheckCircle2, ArrowRight, Search,
  ArrowRightLeft, Package, History, Calendar
} from 'lucide-react';
import { Branch } from '../types';
import { BranchModal } from '../components/BranchModal';
import { BranchTransferModal } from '../components/BranchTransferModal';

export const Branches: React.FC = () => {
  const { 
    branches: allBranches,
    accessibleBranches,
    isBranchRestricted,
    activeBranchId, 
    setActiveBranch, 
    deleteBranch, 
    setMainBranch, 
    settings, 
    allSales,
    allProducts,
    branchTransfers,
    formatPrice,
    showConfirm 
  } = useStore();

  const isSw = settings.language === 'sw';
  const branches = accessibleBranches;
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'BRANCHES' | 'TRANSFERS'>('BRANCHES');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editBranch, setEditBranch] = useState<Branch | null>(null);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [transferSourceBranchId, setTransferSourceBranchId] = useState<string | undefined>(undefined);

  const mainBranch = useMemo(() => allBranches.find(b => b.isMain) || allBranches[0], [allBranches]);
  const mainBranchId = mainBranch?.id || 'branch_main';

  const belongsToBranch = (itemBranchId: string | undefined | null, branchId: string) =>
    itemBranchId ? itemBranchId === branchId : branchId === mainBranchId;

  const filteredBranches = branches.filter(b => 
    b.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    b.address.toLowerCase().includes(searchQuery.toLowerCase()) ||
    b.code.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (b.managerName && b.managerName.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const filteredTransfers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = branchTransfers || [];
    if (!q) return list;
    return list.filter(trf =>
      trf.transferNumber.toLowerCase().includes(q) ||
      trf.fromBranchName.toLowerCase().includes(q) ||
      trf.toBranchName.toLowerCase().includes(q) ||
      trf.transferredBy.toLowerCase().includes(q) ||
      (trf.notes || '').toLowerCase().includes(q) ||
      trf.items.some(it => it.productName.toLowerCase().includes(q) || (it.sku || '').toLowerCase().includes(q))
    );
  }, [branchTransfers, searchQuery]);

  const totalBranches = branches.length;
  const activeBranch = branches.find(b => b.id === activeBranchId) || branches[0];

  const handleOpenAdd = () => {
    setEditBranch(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (branch: Branch) => {
    setEditBranch(branch);
    setIsModalOpen(true);
  };

  const handleOpenTransfer = (fromId?: string) => {
    setTransferSourceBranchId(fromId || activeBranchId);
    setIsTransferModalOpen(true);
  };

  const handleDelete = (branch: Branch) => {
    showConfirm(
      isSw ? 'Futa Tawi' : 'Delete Branch',
      isSw
        ? `Je, una uhakika unataka kufuta tawi la "${branch.name}"? Mauzo yaliyokwishafanyika yataendelea kubaki kwenye ripoti.`
        : `Are you sure you want to delete branch "${branch.name}"? Past sales records will remain preserved.`,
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
            {isSw ? 'Matawi ya Biashara Yako (Branches)' : 'Business Branches & Transfers'}
          </h1>
          <p className="text-slate-300 text-xs sm:text-sm max-w-2xl leading-relaxed">
            {isSw
              ? <>Kila tawi la <strong>{settings.storeName || 'Biashara Yako'}</strong> linatunza data zake pekee (bidhaa, mauzo, madeni, wateja, na matumizi). Unaweza kuhamisha bidhaa kati ya matawi kwa mbofyo mmoja.</>
              : <>Each branch of <strong>{settings.storeName || 'Your Business'}</strong> keeps strictly isolated inventory, sales, debts, customers, and expenses. Transfer items between branches anytime.</>}
          </p>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-2.5">
          {allBranches.length >= 2 && (
            <button
              type="button"
              onClick={() => handleOpenTransfer(activeBranchId)}
              className="px-5 py-3.5 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/20 text-white font-extrabold text-sm shadow-lg flex items-center gap-2 transition-all active:scale-95 shrink-0"
            >
              <ArrowRightLeft className="w-4 h-4 text-teal-300" />
              <span>{isSw ? 'Hamisha Bidhaa' : 'Transfer Items'}</span>
            </button>
          )}
          {!isBranchRestricted && (
            <button
              type="button"
              onClick={handleOpenAdd}
              className="px-6 py-3.5 rounded-2xl bg-gradient-to-r from-blue-600 to-teal-600 hover:from-blue-500 hover:to-teal-500 text-white font-extrabold text-sm shadow-xl shadow-blue-500/25 flex items-center gap-2 transition-all active:scale-95 shrink-0"
            >
              <Plus className="w-5 h-5" />
              <span>{isSw ? 'Tengeneza Tawi Jipya' : 'New Branch'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Stats Overview Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        
        <div className="p-5 rounded-3xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 shadow-xs">
          <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
            {isSw ? 'Jumla ya Matawi' : 'Total Branches'}
          </span>
          <div className="flex items-baseline gap-2 mt-2">
            <span className="text-3xl font-black text-slate-900 dark:text-white">{totalBranches}</span>
            <span className="text-xs font-semibold text-slate-400">{isSw ? 'matawi yote' : 'branches'}</span>
          </div>
        </div>

        <div className="p-5 rounded-3xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 shadow-xs">
          <span className="text-xs font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider">
            {isSw ? 'Tawi Linalotumika' : 'Active Branch'}
          </span>
          <p className="text-lg font-black text-slate-900 dark:text-white mt-2 truncate">
            {activeBranch?.name || 'Tawi Kuu'}
          </p>
          <span className="text-[11px] text-emerald-600 font-bold flex items-center gap-1 mt-0.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            <span>{isSw ? 'Linatumika sasa' : 'Currently active'}</span>
          </span>
        </div>

        <div className="p-5 rounded-3xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 shadow-xs">
          <span className="text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">
            {isSw ? 'Tawi Kuu (HQ)' : 'Main Branch (HQ)'}
          </span>
          <p className="text-lg font-black text-slate-900 dark:text-white mt-2 truncate">
            {mainBranch?.name || 'Tawi Kuu'}
          </p>
          <span className="text-[11px] text-slate-400 font-medium mt-0.5 block truncate">
            {mainBranch?.address || 'Eneo Kuu'}
          </span>
        </div>

        <div className="p-5 rounded-3xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 shadow-xs">
          <span className="text-xs font-bold text-teal-600 dark:text-teal-400 uppercase tracking-wider">
            {isSw ? 'Uhamisho wa Bidhaa' : 'Item Transfers'}
          </span>
          <div className="flex items-baseline gap-2 mt-2">
            <span className="text-2xl font-black text-slate-900 dark:text-white">{(branchTransfers || []).length}</span>
            <span className="text-xs font-semibold text-slate-400">{isSw ? 'miamala' : 'transfers'}</span>
          </div>
        </div>

      </div>

      {/* Tabs + Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white dark:bg-slate-800 p-4 rounded-3xl border border-slate-200/80 dark:border-slate-700 shadow-xs">
        <div className="flex items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-900 rounded-2xl w-full md:w-auto">
          <button
            type="button"
            onClick={() => setActiveTab('BRANCHES')}
            className={`flex-1 md:flex-none px-4 py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all ${
              activeTab === 'BRANCHES'
                ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm'
                : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>{isSw ? `Matawi (${branches.length})` : `Branches (${branches.length})`}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('TRANSFERS')}
            className={`flex-1 md:flex-none px-4 py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all ${
              activeTab === 'TRANSFERS'
                ? 'bg-white dark:bg-slate-800 text-teal-600 dark:text-teal-400 shadow-sm'
                : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <History className="w-4 h-4" />
            <span>{isSw ? `Historia ya Uhamisho (${(branchTransfers || []).length})` : `Transfer History (${(branchTransfers || []).length})`}</span>
          </button>
        </div>

        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              activeTab === 'BRANCHES'
                ? (isSw ? 'Tafuta tawi kwa jina, mtaa, au msimamizi...' : 'Search branch by name, address, code...')
                : (isSw ? 'Tafuta uhamisho, bidhaa, au tawi...' : 'Search transfer ref, product, or branch...')
            }
            className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:border-blue-500 font-medium"
          />
        </div>
      </div>

      {/* TAB 1: BRANCHES GRID */}
      {activeTab === 'BRANCHES' && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredBranches.map((branch) => {
              const isActive = activeBranchId === branch.id;
              const branchSales = allSales.filter(s => belongsToBranch(s.branchId, branch.id));
              const branchItems = allProducts.filter(p => belongsToBranch(p.branchId, branch.id));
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
                        {allBranches.length >= 2 && (
                          <button
                            type="button"
                            onClick={() => handleOpenTransfer(branch.id)}
                            className="p-2 rounded-xl text-teal-600 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition-colors"
                            title={isSw ? `Hamisha bidhaa kutoka ${branch.name}` : `Transfer items from ${branch.name}`}
                          >
                            <ArrowRightLeft className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(branch)}
                          className="p-2 rounded-xl text-slate-500 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                          title={isSw ? 'Hariri taarifa za tawi' : 'Edit branch'}
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        {!branch.isMain && branches.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleDelete(branch)}
                            className="p-2 rounded-xl text-rose-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                            title={isSw ? 'Futa tawi hili' : 'Delete branch'}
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
                          <span>{isSw ? 'Msimamizi' : 'Manager'}: <strong>{branch.managerName}</strong></span>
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
                    <div className="mt-5 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200/60 dark:border-slate-800 grid grid-cols-3 gap-2 text-xs">
                      <div className="min-w-0">
                        <span className="text-[10px] uppercase font-bold text-slate-400 block">
                          {isSw ? 'Bidhaa' : 'Items'}
                        </span>
                        <span className="font-extrabold text-sm text-teal-600 dark:text-teal-400 flex items-center gap-1">
                          <Package className="w-3.5 h-3.5 shrink-0" />
                          <span>{branchItems.length}</span>
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] uppercase font-bold text-slate-400 block">
                          {isSw ? 'Mauzo' : 'Revenue'}
                        </span>
                        <span className="font-extrabold text-sm text-slate-900 dark:text-white truncate block">
                          {totalRevenue.toLocaleString()}
                        </span>
                      </div>
                      <div className="text-right min-w-0">
                        <span className="text-[10px] uppercase font-bold text-slate-400 block">
                          {isSw ? 'Risiti' : 'Sales'}
                        </span>
                        <span className="font-extrabold text-sm text-blue-600 dark:text-blue-400">
                          {branchSales.length}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Bottom Action Footer */}
                  <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-700/60 flex items-center justify-between gap-2">
                    {isActive ? (
                      <div className="w-full py-2.5 px-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-bold flex items-center justify-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                        <span>{isSw ? 'Tawi Linalotumika Sasa' : 'Active Branch'}</span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setActiveBranch(branch.id)}
                        className="w-full py-2.5 px-3 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-all shadow-md flex items-center justify-center gap-2 active:scale-95"
                      >
                        <span>{isSw ? 'Tumia Tawi Hili' : 'Switch to Branch'}</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    )}

                    {!branch.isMain && (
                      <button
                        type="button"
                        onClick={() => setMainBranch(branch.id)}
                        className="p-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 hover:bg-amber-50 hover:border-amber-300 dark:hover:bg-amber-950/40 text-slate-600 hover:text-amber-600 transition-colors shrink-0"
                        title={isSw ? 'Weka hili liwe Tawi Kuu la Biashara' : 'Set as Main Branch'}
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
                {isSw ? 'Hakuna Tawi Lililopatikana' : 'No Branch Found'}
              </h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                {isSw
                  ? 'Hujaongeza tawi linalolingana na utafutaji wako. Bofya kitufe cha chini ili kuongeza tawi jipya la biashara yako.'
                  : 'No branch matches your search. Click below to create a new branch.'}
              </p>
              <button
                type="button"
                onClick={handleOpenAdd}
                className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md transition-all inline-flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                <span>{isSw ? 'Tengeneza Tawi Jipya Sasa' : 'Create New Branch'}</span>
              </button>
            </div>
          )}
        </>
      )}

      {/* TAB 2: TRANSFER HISTORY */}
      {activeTab === 'TRANSFERS' && (
        <div className="space-y-4">
          {filteredTransfers.length === 0 ? (
            <div className="text-center py-16 bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 p-8 space-y-4">
              <div className="w-16 h-16 rounded-3xl bg-teal-50 dark:bg-teal-950/50 flex items-center justify-center mx-auto text-teal-600">
                <ArrowRightLeft className="w-8 h-8" />
              </div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                {isSw ? 'Hakuna Historia ya Uhamisho Bado' : 'No Branch Transfers Yet'}
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {isSw
                  ? 'Hamisha bidhaa kutoka tawi moja kwenda jingine na rekodi zote za uhamisho zitaonekana hapa.'
                  : 'Transfer items from one branch to another and every stock movement will be tracked here.'}
              </p>
              {allBranches.length >= 2 && (
                <button
                  type="button"
                  onClick={() => handleOpenTransfer(activeBranchId)}
                  className="px-6 py-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow-md transition-all inline-flex items-center gap-2"
                >
                  <ArrowRightLeft className="w-4 h-4" />
                  <span>{isSw ? 'Hamisha Bidhaa Sasa' : 'Start Item Transfer'}</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredTransfers.map((trf) => (
                <div
                  key={trf.id}
                  className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200/80 dark:border-slate-700 p-5 shadow-xs space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-700/60">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-black px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                        {trf.transferNumber}
                      </span>
                      <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-white">
                        <span>{trf.fromBranchName}</span>
                        <ArrowRight className="w-4 h-4 text-teal-500 shrink-0" />
                        <span className="text-emerald-600 dark:text-emerald-400">{trf.toBranchName}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        {new Date(trf.date).toLocaleString()}
                      </span>
                      <span className="flex items-center gap-1">
                        <User className="w-3.5 h-3.5" />
                        {trf.transferredBy}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {trf.items.map((item, idx) => (
                      <div
                        key={`${trf.id}_${item.sourceProductId}_${idx}`}
                        className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/60 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 dark:text-white truncate">{item.productName}</p>
                          {item.sku && <p className="text-[10px] font-mono text-slate-400">{item.sku}</p>}
                        </div>
                        <span className="font-extrabold text-blue-600 dark:text-blue-400 shrink-0">
                          {item.quantity} {item.unit || 'pcs'}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-500 dark:text-slate-400">
                    <span className="italic">{trf.notes || (isSw ? 'Hakuna maelezo ya ziada' : 'No additional notes')}</span>
                    <div className="flex items-center gap-3 font-bold">
                      <span>{isSw ? 'Jumla ya Idadi:' : 'Total Qty:'} <strong className="text-slate-900 dark:text-white">{trf.totalQuantity}</strong></span>
                      <span>{isSw ? 'Thamani:' : 'Value:'} <strong className="text-emerald-600 dark:text-emerald-400">{formatPrice(trf.totalValue)}</strong></span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modal for Creating & Editing Branch */}
      <BranchModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        initialEditBranch={editBranch}
      />

      {/* Modal for Transferring Items Between Branches */}
      <BranchTransferModal
        isOpen={isTransferModalOpen}
        onClose={() => setIsTransferModalOpen(false)}
        initialFromBranchId={transferSourceBranchId}
      />

    </div>
  );
};

export default Branches;
