import React, { useState } from 'react';
import { useStore } from '../context/StoreContext';
import { 
  Building2, MapPin, Phone, Mail, User, Plus, Check, 
  Trash2, Edit3, Star, X, AlertCircle, ShieldCheck, 
  Sparkles, CheckCircle2, ArrowRight
} from 'lucide-react';
import { Branch, BusinessType } from '../types';

interface BranchModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialEditBranch?: Branch | null;
}

export const BranchModal: React.FC<BranchModalProps> = ({
  isOpen,
  onClose,
  initialEditBranch = null
}) => {
  const { 
    accessibleBranches,
    isBranchRestricted,
    activeBranchId, 
    setActiveBranch, 
    addBranch, 
    updateBranch, 
    deleteBranch, 
    setMainBranch,
    settings,
    allSales,
    showConfirm
  } = useStore();
  const branches = accessibleBranches;

  const [mode, setMode] = useState<'LIST' | 'FORM'>('LIST');
  const [editingBranchId, setEditingBranchId] = useState<string | null>(null);

  // Form states
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [managerName, setManagerName] = useState('');
  const [notes, setNotes] = useState('');
  const [isMain, setIsMain] = useState(false);
  const [status, setStatus] = useState<'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const [errorMessage, setErrorMessage] = useState('');

  if (!isOpen) return null;

  const handleOpenAdd = () => {
    setEditingBranchId(null);
    setName('');
    const nextNumber = branches.length + 1;
    setCode(`BR-0${nextNumber}`);
    setPhone(settings.storePhone || '');
    setEmail(settings.storeEmail || '');
    setAddress('');
    setManagerName('');
    setNotes('');
    setIsMain(branches.length === 0);
    setStatus('ACTIVE');
    setErrorMessage('');
    setMode('FORM');
  };

  const handleOpenEdit = (branch: Branch) => {
    setEditingBranchId(branch.id);
    setName(branch.name);
    setCode(branch.code);
    setPhone(branch.phone);
    setEmail(branch.email || '');
    setAddress(branch.address);
    setManagerName(branch.managerName || '');
    setNotes(branch.notes || '');
    setIsMain(Boolean(branch.isMain));
    setStatus(branch.status);
    setErrorMessage('');
    setMode('FORM');
  };

  const handleSaveBranch = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (!name.trim()) {
      setErrorMessage('Tafadhali ingiza jina la tawi.');
      return;
    }
    if (!address.trim()) {
      setErrorMessage('Tafadhali ingiza mtaa au eneo la tawi.');
      return;
    }
    if (!phone.trim()) {
      setErrorMessage('Tafadhali ingiza namba ya simu ya tawi.');
      return;
    }

    if (editingBranchId) {
      updateBranch(editingBranchId, {
        name: name.trim(),
        code: code.trim() || `BR-${Math.floor(Math.random() * 100)}`,
        phone: phone.trim(),
        email: email.trim(),
        address: address.trim(),
        managerName: managerName.trim(),
        notes: notes.trim(),
        isMain,
        status
      });
    } else {
      addBranch({
        name: name.trim(),
        code: code.trim() || `BR-0${branches.length + 1}`,
        phone: phone.trim(),
        email: email.trim(),
        address: address.trim(),
        managerName: managerName.trim(),
        notes: notes.trim(),
        isMain,
        status
      });
    }

    setMode('LIST');
  };

  const handleDelete = (branch: Branch) => {
    showConfirm(
      'Futa Tawi',
      `Je, una uhakika unataka kufuta tawi la "${branch.name}"? Kitendo hiki hakiwezi kubatilishwa.`,
      () => {
        deleteBranch(branch.id);
      }
    );
  };

  return (
    <div className="fixed inset-0 z-[115] bg-black/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 overflow-y-auto font-sans">
      <div className="bg-[#0F172A] text-white w-full max-w-3xl rounded-[2.5rem] shadow-2xl border border-white/10 overflow-hidden relative my-auto animate-in fade-in zoom-in-95 duration-200">
        
        {/* Top Header Bar */}
        <div className="h-2.5 bg-gradient-to-r from-blue-600 via-teal-500 to-emerald-500"></div>

        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-6 right-6 w-10 h-10 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-gray-400 hover:text-white transition-all z-20"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="p-6 md:p-8">
          
          {/* Modal Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pb-6 border-b border-white/10">
            <div className="flex items-center space-x-3.5">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-600 to-teal-600 flex items-center justify-center text-white shadow-lg shadow-blue-500/20 shrink-0">
                <Building2 className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-xl sm:text-2xl font-black text-white flex items-center gap-2">
                  <span>Matawi ya Biashara</span>
                  <span className="text-xs bg-teal-500/20 text-teal-300 font-bold px-2.5 py-0.5 rounded-full border border-teal-500/30">
                    {branches.length} {branches.length === 1 ? 'Tawi' : 'Matawi'}
                  </span>
                </h2>
                <p className="text-xs text-gray-400 mt-0.5">
                  Tengeneza na kusimamia matawi (branches) ya biashara yako nchini kote
                </p>
              </div>
            </div>

            {mode === 'LIST' ? (
              !isBranchRestricted ? (
                <button
                  type="button"
                  onClick={handleOpenAdd}
                  className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-md shadow-blue-600/30 flex items-center justify-center gap-1.5 transition-all self-start sm:self-auto"
                >
                  <Plus className="w-4 h-4" />
                  <span>Tengeneza Tawi Jipya</span>
                </button>
              ) : null
            ) : (
              <button
                type="button"
                onClick={() => setMode('LIST')}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold transition-all self-start sm:self-auto"
              >
                Tazama Orodha ya Matawi
              </button>
            )}
          </div>

          {/* VIEW 1: BRANCHES LIST */}
          {mode === 'LIST' && (
            <div className="space-y-4">
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 max-h-[60vh] overflow-y-auto pr-1">
                {branches.map((branch) => {
                  const isActive = activeBranchId === branch.id;
                  const branchSales = allSales.filter(s => s.branchId === branch.id || (!s.branchId && branch.isMain));
                  const totalRevenue = branchSales.reduce((sum, s) => sum + (s.totalAmount || 0), 0);

                  return (
                    <div
                      key={branch.id}
                      className={`p-4 rounded-2xl border transition-all flex flex-col justify-between relative ${
                        isActive
                          ? 'bg-blue-600/15 border-blue-500 shadow-md ring-1 ring-blue-500/40'
                          : 'bg-[#1E293B]/70 border-gray-700/60 hover:bg-[#1E293B] hover:border-gray-600'
                      }`}
                    >
                      <div>
                        {/* Status Badges */}
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[10px] font-black uppercase px-2 py-0.5 rounded bg-white/10 text-gray-300">
                              {branch.code}
                            </span>
                            {branch.isMain && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                                <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                                <span>Tawi Kuu (HQ)</span>
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(branch)}
                              className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
                              title="Badilisha taarifa"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            {!isBranchRestricted && !branch.isMain && branches.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleDelete(branch)}
                                className="p-1.5 rounded-lg text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors"
                                title="Futa tawi"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Branch Title */}
                        <h4 className="font-bold text-base text-white flex items-center gap-2">
                          <span>{branch.name}</span>
                          {isActive && (
                            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                          )}
                        </h4>

                        {/* Location & Contact Info */}
                        <div className="mt-2.5 space-y-1 text-xs text-gray-300">
                          <p className="flex items-center gap-2 text-gray-300">
                            <MapPin className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                            <span className="truncate">{branch.address}</span>
                          </p>
                          <p className="flex items-center gap-2 text-gray-400">
                            <Phone className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                            <span>{branch.phone}</span>
                          </p>
                          {branch.managerName && (
                            <p className="flex items-center gap-2 text-gray-400">
                              <User className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                              <span>Meneja: <strong>{branch.managerName}</strong></span>
                            </p>
                          )}
                        </div>

                        {/* Branch Stats */}
                        <div className="mt-3 pt-3 border-t border-white/5 flex items-center justify-between text-[11px] text-gray-400">
                          <span>Mauzo: <strong>{branchSales.length}</strong></span>
                          <span>Mapato: <strong className="text-white">TZS {totalRevenue.toLocaleString()}</strong></span>
                        </div>
                      </div>

                      {/* Switch Active Branch Button */}
                      <div className="mt-4 pt-2 flex items-center justify-between gap-2">
                        {isActive ? (
                          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-400 bg-emerald-500/10 px-3 py-1.5 rounded-xl border border-emerald-500/20 w-full justify-center">
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Tawi Linalotumika Sasa</span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setActiveBranch(branch.id)}
                            className="w-full py-2 bg-blue-600/80 hover:bg-blue-600 text-white font-bold rounded-xl text-xs transition-all flex items-center justify-center gap-1.5 shadow-sm"
                          >
                            <span>Tumia Tawi Hili</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {!isBranchRestricted && !branch.isMain && (
                          <button
                            type="button"
                            onClick={() => setMainBranch(branch.id)}
                            className="px-2.5 py-2 bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white rounded-xl text-[11px] font-semibold transition-all shrink-0"
                            title="Weka liwe Tawi Kuu"
                          >
                            <Star className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Bottom Quick Advice */}
              <div className="p-4 rounded-2xl bg-white/5 border border-white/10 text-xs text-gray-400 flex items-center gap-3">
                <Sparkles className="w-5 h-5 text-amber-400 shrink-0" />
                <span>
                  Unapobadilisha tawi linalotumika, mauzo mapya na risiti zitarekodiwa chini ya tawi hilo moja kwa moja.
                </span>
              </div>
            </div>
          )}

          {/* VIEW 2: ADD / EDIT BRANCH FORM */}
          {mode === 'FORM' && (
            <form onSubmit={handleSaveBranch} className="space-y-4">
              
              {errorMessage && (
                <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold uppercase text-gray-400 tracking-wider mb-1.5">
                    Jina la Tawi <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Building2 className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" />
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Mfano: Tawi la Sinza, au Mwanza Branch"
                      className="w-full bg-[#1E293B] border border-gray-700 rounded-xl pl-10 pr-3.5 py-3 text-white placeholder-gray-500 text-sm focus:outline-none focus:border-blue-500 font-semibold"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase text-gray-400 tracking-wider mb-1.5">
                    Code ya Tawi
                  </label>
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder="BR-02"
                    className="w-full bg-[#1E293B] border border-gray-700 rounded-xl px-3.5 py-3 text-white placeholder-gray-500 text-sm font-mono focus:outline-none focus:border-blue-500 uppercase font-bold text-center"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase text-gray-400 tracking-wider mb-1.5">
                    Eneo / Mtaa wa Tawi <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <MapPin className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" />
                    <input
                      type="text"
                      required
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Mfano: Mtaa wa Shekilango, Sinza, DSM"
                      className="w-full bg-[#1E293B] border border-gray-700 rounded-xl pl-10 pr-3.5 py-3 text-white placeholder-gray-500 text-sm focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase text-gray-400 tracking-wider mb-1.5">
                    Namba ya Simu ya Tawi <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" />
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="0754XXXXXX"
                      className="w-full bg-[#1E293B] border border-gray-700 rounded-xl pl-10 pr-3.5 py-3 text-white placeholder-gray-500 text-sm font-mono focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase text-gray-400 tracking-wider mb-1.5">
                    Jina la Meneja / Msimamizi
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" />
                    <input
                      type="text"
                      value={managerName}
                      onChange={(e) => setManagerName(e.target.value)}
                      placeholder="Mfano: Johnathan Mushi"
                      className="w-full bg-[#1E293B] border border-gray-700 rounded-xl pl-10 pr-3.5 py-3 text-white placeholder-gray-500 text-sm focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase text-gray-400 tracking-wider mb-1.5">
                    Barua Pepe (Email - Hiari)
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="sinza@biashara.co.tz"
                      className="w-full bg-[#1E293B] border border-gray-700 rounded-xl pl-10 pr-3.5 py-3 text-white placeholder-gray-500 text-sm focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              </div>

              {/* Status and Primary HQ Checkbox */}
              <div className="p-4 bg-white/5 rounded-2xl border border-white/5 space-y-3">
                <label className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isMain}
                    onChange={(e) => setIsMain(e.target.checked)}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-0 bg-slate-800 border-gray-600"
                  />
                  <div>
                    <span className="text-sm font-bold text-white block">Weka hili kuwa Tawi Kuu (Headquarters)</span>
                    <span className="text-xs text-gray-400">Tawi kuu linatumika kama kitovu kikuu cha ripoti za biashara</span>
                  </div>
                </label>
              </div>

              {/* Action Buttons */}
              <div className="pt-3 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setMode('LIST')}
                  className="px-5 py-3 rounded-xl bg-white/10 hover:bg-white/15 text-gray-300 hover:text-white text-xs font-bold transition-all"
                >
                  Ghairi
                </button>
                <button
                  type="submit"
                  className="px-6 py-3 rounded-xl bg-gradient-to-r from-blue-600 to-teal-600 hover:from-blue-500 hover:to-teal-500 text-white font-extrabold text-xs shadow-lg shadow-blue-600/30 transition-all flex items-center gap-1.5 active:scale-95"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{editingBranchId ? 'Hifadhi Mabadiliko' : 'Sajili Tawi Hili'}</span>
                </button>
              </div>

            </form>
          )}

        </div>
      </div>
    </div>
  );
};
