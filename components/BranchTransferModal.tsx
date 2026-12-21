import React, { useState, useMemo, useEffect } from 'react';
import { useStore } from '../context/StoreContext';
import { Product } from '../types';
import {
  ArrowRightLeft,
  ArrowRight,
  Building2,
  Package,
  Search,
  Plus,
  Minus,
  Trash2,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  FileText
} from 'lucide-react';

interface BranchTransferModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialFromBranchId?: string;
  initialToBranchId?: string;
  initialProduct?: Product | null;
}

interface TransferDraftItem {
  product: Product;
  quantity: number;
}

export const BranchTransferModal: React.FC<BranchTransferModalProps> = ({
  isOpen,
  onClose,
  initialFromBranchId,
  initialToBranchId,
  initialProduct = null,
}) => {
  const {
    branches,
    accessibleBranches,
    isBranchRestricted,
    activeBranchId,
    allProducts,
    allCategories,
    settings,
    formatPrice,
    transferItemsBetweenBranches,
    showAlert,
  } = useStore();

  const isSw = settings.language === 'sw';
  const mainBranchId = useMemo(
    () => (branches.find(b => b.isMain) || branches[0])?.id || 'branch_main',
    [branches]
  );

  const belongsToBranch = (itemBranchId: string | undefined | null, targetBranchId: string) =>
    itemBranchId ? itemBranchId === targetBranchId : targetBranchId === mainBranchId;

  const sourceBranchOptions = isBranchRestricted ? accessibleBranches : branches;

  const [fromBranchId, setFromBranchId] = useState<string>('');
  const [toBranchId, setToBranchId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedItems, setSelectedItems] = useState<TransferDraftItem[]>([]);
  const [notes, setNotes] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Initialize modal fields whenever opened
  useEffect(() => {
    if (!isOpen) return;
    const defaultFrom =
      initialFromBranchId ||
      (initialProduct?.branchId && sourceBranchOptions.some(b => b.id === initialProduct.branchId)
        ? initialProduct.branchId
        : activeBranchId) ||
      sourceBranchOptions[0]?.id ||
      '';

    const defaultTo =
      initialToBranchId && initialToBranchId !== defaultFrom
        ? initialToBranchId
        : branches.find(b => b.id !== defaultFrom)?.id || '';

    setFromBranchId(defaultFrom);
    setToBranchId(defaultTo);
    setSearchQuery('');
    setNotes('');
    setErrorMessage('');
    setIsSubmitting(false);

    if (initialProduct && (initialProduct.trackStock === false || initialProduct.stock > 0)) {
      const initialQty = initialProduct.trackStock === false ? 1 : Math.min(1, initialProduct.stock);
      setSelectedItems([{ product: initialProduct, quantity: initialQty }]);
    } else {
      setSelectedItems([]);
    }
  }, [isOpen, initialFromBranchId, initialToBranchId, initialProduct?.id]);

  // Clear selected items if user switches source branch manually
  const handleSourceBranchChange = (nextFromId: string) => {
    setFromBranchId(nextFromId);
    setSelectedItems([]);
    setErrorMessage('');
    if (nextFromId === toBranchId) {
      const alt = branches.find(b => b.id !== nextFromId);
      setToBranchId(alt?.id || '');
    }
  };

  const handleSwapBranches = () => {
    if (!fromBranchId || !toBranchId) return;
    if (isBranchRestricted && !sourceBranchOptions.some(b => b.id === toBranchId)) return;
    setFromBranchId(toBranchId);
    setToBranchId(fromBranchId);
    setSelectedItems([]);
    setErrorMessage('');
  };

  const sourceProducts = useMemo(() => {
    if (!fromBranchId) return [];
    return allProducts.filter(p => belongsToBranch(p.branchId, fromBranchId));
  }, [allProducts, fromBranchId, mainBranchId]);

  const destinationProducts = useMemo(() => {
    if (!toBranchId) return [];
    return allProducts.filter(p => belongsToBranch(p.branchId, toBranchId));
  }, [allProducts, toBranchId, mainBranchId]);

  const categoriesById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of allCategories) {
      map.set(c.id, c.name);
    }
    return map;
  }, [allCategories]);

  const findDestProductMatch = (srcProduct: Product): Product | undefined => {
    const normSku = (srcProduct.sku || '').trim().toLowerCase();
    const normName = (srcProduct.name || '').trim().toLowerCase();
    return destinationProducts.find(
      p =>
        (normSku && (p.sku || '').trim().toLowerCase() === normSku) ||
        (p.name || '').trim().toLowerCase() === normName
    );
  };

  const filteredSourceProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = sourceProducts.filter(p => p.trackStock === false || p.stock > 0);
    if (!q) return list;
    return list.filter(p => {
      const catName = categoriesById.get(p.categoryId) || '';
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q) ||
        catName.toLowerCase().includes(q)
      );
    });
  }, [sourceProducts, searchQuery, categoriesById]);

  const handleAddProduct = (product: Product) => {
    setErrorMessage('');
    setSelectedItems(prev => {
      const existing = prev.find(it => it.product.id === product.id);
      if (existing) {
        const maxQty = product.trackStock === false ? 999999 : product.stock;
        const nextQty = Math.min(maxQty, existing.quantity + 1);
        return prev.map(it => (it.product.id === product.id ? { ...it, quantity: nextQty } : it));
      }
      const startQty = product.trackStock === false ? 1 : Math.min(1, product.stock);
      return [...prev, { product, quantity: startQty }];
    });
  };

  const handleUpdateQty = (productId: string, rawVal: number) => {
    setErrorMessage('');
    setSelectedItems(prev =>
      prev.map(it => {
        if (it.product.id !== productId) return it;
        const maxQty = it.product.trackStock === false ? 999999 : it.product.stock;
        const clamped = Math.max(0, Math.min(maxQty, Number.isFinite(rawVal) ? rawVal : 0));
        return { ...it, quantity: clamped };
      })
    );
  };

  const handleRemoveItem = (productId: string) => {
    setSelectedItems(prev => prev.filter(it => it.product.id !== productId));
  };

  const totalUnits = useMemo(
    () => selectedItems.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0),
    [selectedItems]
  );

  const totalEstimatedValue = useMemo(
    () =>
      selectedItems.reduce(
        (sum, it) => sum + (Number(it.quantity) || 0) * (it.product.buyingPrice || it.product.price || 0),
        0
      ),
    [selectedItems]
  );

  const fromBranchObj = branches.find(b => b.id === fromBranchId);
  const toBranchObj = branches.find(b => b.id === toBranchId);

  const handleSubmitTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (!fromBranchId || !toBranchId || fromBranchId === toBranchId) {
      setErrorMessage(
        isSw
          ? 'Tafadhali chagua tawi linalotuma na tawi linalopokea (yawe tofauti).'
          : 'Please choose two different branches (source and destination).'
      );
      return;
    }

    const validItems = selectedItems
      .filter(it => Number(it.quantity) > 0)
      .map(it => ({ productId: it.product.id, quantity: Number(it.quantity) }));

    if (validItems.length === 0) {
      setErrorMessage(
        isSw
          ? 'Chagua angalau bidhaa moja na uweke idadi (> 0) ya kuhamisha.'
          : 'Please add at least one product with quantity greater than 0.'
      );
      return;
    }

    for (const row of selectedItems) {
      if (row.quantity <= 0) continue;
      if (row.product.trackStock !== false && row.quantity > row.product.stock) {
        setErrorMessage(
          isSw
            ? `Idadi ya "${row.product.name}" (${row.quantity}) inazidi stoki iliyopo (${row.product.stock}).`
            : `Quantity for "${row.product.name}" (${row.quantity}) exceeds available stock (${row.product.stock}).`
        );
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const result = await transferItemsBetweenBranches({
        fromBranchId,
        toBranchId,
        items: validItems,
        notes: notes.trim(),
      });

      if (!result.success) {
        setErrorMessage(result.message);
        setIsSubmitting(false);
        return;
      }

      onClose();
      showAlert(
        isSw ? 'Uhamisho Umekamilika!' : 'Transfer Completed!',
        result.transfer?.transferNumber
          ? `${result.message}\n${isSw ? 'Namba ya Uhamisho' : 'Transfer Ref'}: ${result.transfer.transferNumber}`
          : result.message
      );
    } catch (err: any) {
      setErrorMessage(
        err?.message || (isSw ? 'Hitilafu imetokea wakati wa kuhamisha bidhaa.' : 'An error occurred during transfer.')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-md flex items-center justify-center p-2.5 sm:p-5 overflow-y-auto font-sans">
      <div className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white w-full max-w-5xl rounded-3xl sm:rounded-[2rem] shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden my-auto flex flex-col max-h-[92vh]">
        {/* Top Accent Strip */}
        <div className="h-2 bg-gradient-to-r from-blue-600 via-teal-500 to-emerald-500 shrink-0" />

        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-600 to-teal-600 text-white flex items-center justify-center shadow-lg shadow-blue-500/20 shrink-0">
              <ArrowRightLeft className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg sm:text-xl font-black tracking-tight truncate">
                {isSw ? 'Hamisha Bidhaa Kati ya Matawi' : 'Transfer Items Between Branches'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {isSw
                  ? 'Punguza stoki kutoka tawi moja na uiongeze moja kwa moja kwenye tawi lingine'
                  : 'Move inventory cleanly from one branch to another with full audit history'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-300 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {branches.length < 2 ? (
          <div className="p-8 text-center space-y-4">
            <div className="w-16 h-16 rounded-3xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
              <Building2 className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-bold">
              {isSw ? 'Unahitaji Angalau Matawi Mawili' : 'At Least Two Branches Required'}
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {isSw
                ? 'Kwa sasa una tawi moja pekee. Tengeneza tawi jipya kwanza ndipo uweze kuhamisha bidhaa kati ya matawi.'
                : 'You currently have only one branch. Create another branch first before transferring stock.'}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm transition-colors"
            >
              {isSw ? 'Sawa' : 'Close'}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmitTransfer} className="flex flex-col flex-1 min-h-0 overflow-hidden">
            {/* Branch Route Selector Bar */}
            <div className="px-4 sm:px-6 py-4 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-end gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-blue-600" />
                    <span>{isSw ? 'Kutoka Tawi (Source)' : 'From Branch (Source)'}</span>
                  </label>
                  <select
                    value={fromBranchId}
                    onChange={e => handleSourceBranchChange(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {sourceBranchOptions.map(b => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.code}){b.isMain ? ' ★' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={handleSwapBranches}
                    disabled={isBranchRestricted && !sourceBranchOptions.some(b => b.id === toBranchId)}
                    title={isSw ? 'Badilishana matawi' : 'Swap source and destination'}
                    className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
                  >
                    <ArrowRightLeft className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{isSw ? 'Kwenda Tawi (Destination)' : 'To Branch (Destination)'}</span>
                  </label>
                  <select
                    value={toBranchId}
                    onChange={e => {
                      setToBranchId(e.target.value);
                      setErrorMessage('');
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {branches
                      .filter(b => b.id !== fromBranchId)
                      .map(b => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.code}){b.isMain ? ' ★' : ''}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Error Banner */}
            {errorMessage && (
              <div className="mx-4 sm:mx-6 mt-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-2 shrink-0">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Main 2-Column Body */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Left: Available Products in Source Branch */}
              <div className="flex flex-col border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden bg-slate-50/60 dark:bg-slate-900/40 min-h-[280px] max-h-[440px]">
                <div className="p-3 bg-white dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 space-y-2 shrink-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      {isSw
                        ? `Bidhaa za ${fromBranchObj?.name || 'Tawi'}`
                        : `Products in ${fromBranchObj?.name || 'Source'}`}
                    </span>
                    <span className="text-[11px] font-bold text-slate-400">
                      {filteredSourceProducts.length} {isSw ? 'zinapatikana' : 'available'}
                    </span>
                  </div>
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      placeholder={isSw ? 'Tafuta bidhaa, SKU, au kategoria...' : 'Search product, SKU, or category...'}
                      className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
                  {filteredSourceProducts.length === 0 ? (
                    <div className="py-12 text-center text-slate-400 space-y-2">
                      <Package className="w-10 h-10 mx-auto opacity-40" />
                      <p className="text-xs font-semibold">
                        {isSw
                          ? 'Hakuna bidhaa zenye stoki kwenye tawi hili.'
                          : 'No in-stock products found in this branch.'}
                      </p>
                    </div>
                  ) : (
                    filteredSourceProducts.map(prod => {
                      const inCart = selectedItems.find(it => it.product.id === prod.id);
                      const destMatch = findDestProductMatch(prod);
                      return (
                        <div
                          key={prod.id}
                          className={`p-3 rounded-xl border transition-all flex items-center justify-between gap-3 bg-white dark:bg-slate-800 ${
                            inCart
                              ? 'border-blue-400 dark:border-blue-600 ring-1 ring-blue-500/20'
                              : 'border-slate-200/80 dark:border-slate-700 hover:border-blue-300'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{prod.name}</p>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {prod.sku && <span className="font-mono">{prod.sku}</span>}
                              <span className="font-bold text-blue-600 dark:text-blue-400">
                                {isSw ? 'Stoki' : 'Stock'}: {prod.trackStock === false ? '∞' : `${prod.stock} ${prod.unit || ''}`}
                              </span>
                              {destMatch ? (
                                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                  • {toBranchObj?.code || 'Dest'}: {destMatch.stock}
                                </span>
                              ) : (
                                <span className="text-amber-600 dark:text-amber-400 font-semibold">
                                  • {isSw ? 'Mpya tawi lengwa' : 'New in dest'}
                                </span>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleAddProduct(prod)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 transition-all shrink-0 ${
                              inCart
                                ? 'bg-blue-600 text-white hover:bg-blue-700'
                                : 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 hover:bg-blue-600 hover:text-white'
                            }`}
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{inCart ? `${inCart.quantity}` : isSw ? 'Chagua' : 'Add'}</span>
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Right: Selected Transfer List & Notes */}
              <div className="flex flex-col border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden bg-slate-50/60 dark:bg-slate-900/40 min-h-[280px] max-h-[440px]">
                <div className="p-3 bg-white dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 shrink-0">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                    <ArrowRight className="w-4 h-4" />
                    <span>
                      {isSw
                        ? `Zinazohamishwa (${selectedItems.length})`
                        : `Transfer List (${selectedItems.length})`}
                    </span>
                  </span>
                  {selectedItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedItems([])}
                      className="text-[11px] font-bold text-rose-500 hover:underline"
                    >
                      {isSw ? 'Futa Zote' : 'Clear All'}
                    </button>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
                  {selectedItems.length === 0 ? (
                    <div className="py-12 text-center text-slate-400 space-y-2">
                      <ArrowRightLeft className="w-10 h-10 mx-auto opacity-30" />
                      <p className="text-xs font-semibold max-w-xs mx-auto">
                        {isSw
                          ? 'Chagua bidhaa upande wa kushoto ili kuziweka kwenye orodha ya kuhamisha.'
                          : 'Select products from the left list to build your branch transfer.'}
                      </p>
                    </div>
                  ) : (
                    selectedItems.map(({ product, quantity }) => {
                      const remaining = product.trackStock === false ? '∞' : Math.max(0, product.stock - quantity);
                      return (
                        <div
                          key={product.id}
                          className="p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{product.name}</p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {isSw ? 'Zilizopo' : 'Available'}:{' '}
                                <strong>{product.trackStock === false ? '∞' : product.stock}</strong>
                                {' • '}
                                {isSw ? 'Zitabaki' : 'Remaining'}:{' '}
                                <strong className="text-blue-600 dark:text-blue-400">{remaining}</strong>
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(product.id)}
                              className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleUpdateQty(product.id, quantity - 1)}
                                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 flex items-center justify-center"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <input
                                type="number"
                                step={product.allowDecimal ? '0.01' : '1'}
                                min={product.allowDecimal ? 0.01 : 1}
                                max={product.trackStock === false ? undefined : product.stock}
                                value={quantity}
                                onChange={e => handleUpdateQty(product.id, parseFloat(e.target.value))}
                                className="w-20 text-center py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-extrabold focus:outline-none focus:ring-2 focus:ring-blue-500"
                              />
                              <button
                                type="button"
                                onClick={() => handleUpdateQty(product.id, quantity + 1)}
                                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 flex items-center justify-center"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                              {product.trackStock !== false && (
                                <button
                                  type="button"
                                  onClick={() => handleUpdateQty(product.id, product.stock)}
                                  className="px-2 py-1 rounded-lg text-[10px] font-extrabold bg-slate-100 dark:bg-slate-700 hover:bg-blue-100 hover:text-blue-700 transition-colors"
                                >
                                  MAX
                                </button>
                              )}
                            </div>

                            <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                              {formatPrice((quantity || 0) * (product.buyingPrice || product.price || 0))}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Notes Box */}
                <div className="p-3 bg-white dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-700 shrink-0">
                  <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1 mb-1">
                    <FileText className="w-3.5 h-3.5" />
                    <span>{isSw ? 'Maelezo ya Uhamisho (Hiari)' : 'Transfer Notes (Optional)'}</span>
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                    maxLength={300}
                    placeholder={
                      isSw
                        ? 'Mf. Imepelekwa na dereva Juma, risiti ya stoo...'
                        : 'e.g. Dispatched with driver, stock replenishment...'
                    }
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
            </div>

            {/* Footer Summary & Submit */}
            <div className="px-4 sm:px-6 py-4 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <div className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                  <span className="text-slate-400 font-semibold">{isSw ? 'Bidhaa:' : 'Items:'} </span>
                  <strong className="text-slate-900 dark:text-white">{selectedItems.length}</strong>
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                  <span className="text-slate-400 font-semibold">{isSw ? 'Jumla ya Idadi:' : 'Total Qty:'} </span>
                  <strong className="text-blue-600 dark:text-blue-400">{totalUnits}</strong>
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                  <span className="text-slate-400 font-semibold">{isSw ? 'Thamani:' : 'Est. Value:'} </span>
                  <strong className="text-emerald-600 dark:text-emerald-400">{formatPrice(totalEstimatedValue)}</strong>
                </div>
              </div>

              <div className="flex items-center gap-2 justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSubmitting}
                  className="px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs sm:text-sm hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  {isSw ? 'Ghairi' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || selectedItems.length === 0 || totalUnits <= 0}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-teal-600 hover:from-blue-500 hover:to-teal-500 disabled:opacity-50 text-white font-extrabold text-xs sm:text-sm shadow-lg shadow-blue-500/20 flex items-center justify-center gap-2 transition-all active:scale-95"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{isSw ? 'Inahamisha...' : 'Transferring...'}</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{isSw ? 'Hamisha Bidhaa Sasa' : 'Complete Transfer'}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export default BranchTransferModal;
