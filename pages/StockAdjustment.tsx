import React, { useState, useMemo } from 'react';
import { useStore } from '../context/StoreContext';
import { StockAdjustment, StockAdjustmentType, Product } from '../types';
import { 
  Search, Sliders, Calendar, FileText, FileSpreadsheet, Plus, X, 
  ChevronLeft, ChevronRight, Package, AlertTriangle, RefreshCw, 
  Trash2, FileCheck, ArrowDownRight, ArrowUpRight, CheckCircle2, ChevronDown
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';

const StockAdjustmentPage: React.FC = () => {
  const { 
    products, 
    stockAdjustments, 
    addStockAdjustment, 
    formatPrice, 
    settings, 
    user,
    t 
  } = useStore();

  const isSw = settings.language === 'sw';

  // State for recording adjustment
  const [selectedProductId, setSelectedProductId] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [showDropdown, setShowDropdown] = useState(false);
  const [adjustmentType, setAdjustmentType] = useState<StockAdjustmentType>('EXPIRED');
  const [customReason, setCustomReason] = useState('');
  const [customDirection, setCustomDirection] = useState<'INCREASE' | 'DECREASE'>('DECREASE');
  const [quantity, setQuantity] = useState<number | ''>('');
  const [notes, setNotes] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Filtering states
  const [searchTerm, setSearchTerm] = useState('');
  const [filterType, setFilterType] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  
  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState<number | 'all'>(10);

  // Filter products based on search input for dropdown select
  const filteredProductsDropdown = useMemo(() => {
    if (!productSearch) return products;
    return products.filter(p => 
      p.name.toLowerCase().includes(productSearch.toLowerCase()) || 
      p.sku.toLowerCase().includes(productSearch.toLowerCase())
    );
  }, [products, productSearch]);

  const selectedProduct = useMemo(() => {
    return products.find(p => p.id === selectedProductId) || null;
  }, [products, selectedProductId]);

  // Handle selecting a product from dropdown
  const handleSelectProduct = (product: Product) => {
    setSelectedProductId(product.id);
    setProductSearch(product.name);
    setShowDropdown(false);
  };

  // Submit stock adjustment
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct || !quantity || quantity <= 0) return;

    const qty = Number(quantity);
    const prevStock = selectedProduct.stock;
    const isIncrease = adjustmentType === 'RETURNED' || (adjustmentType === 'CUSTOM' && customDirection === 'INCREASE');
    const newStock = isIncrease ? prevStock + qty : prevStock - qty;

    const costImpact = qty * (selectedProduct.buyingPrice || 0);

    const adjustmentRecord: StockAdjustment = {
      id: Math.random().toString(36).substr(2, 9).toUpperCase(),
      productId: selectedProduct.id,
      productName: selectedProduct.name,
      sku: selectedProduct.sku,
      type: adjustmentType,
      customReason: adjustmentType === 'CUSTOM' ? customReason.trim() : undefined,
      direction: adjustmentType === 'CUSTOM' ? customDirection : undefined,
      quantity: qty,
      previousStock: prevStock,
      newStock,
      date: new Date().toISOString(),
      adjustedBy: user?.name || 'Mhudumu',
      notes: notes.trim(),
      costImpact
    };

    addStockAdjustment(adjustmentRecord);

    setSuccessMsg(
      isSw 
        ? `Marekebisho ya stoki kwa "${selectedProduct.name}" yamehifadhiwa!` 
        : `Stock adjustment for "${selectedProduct.name}" logged successfully!`
    );

    // Reset Form
    setSelectedProductId('');
    setProductSearch('');
    setQuantity('');
    setNotes('');
    setCustomReason('');
    setCustomDirection('DECREASE');
    
    setTimeout(() => {
      setSuccessMsg('');
    }, 4000);
  };

  // Filter adjustments history
  const filteredAdjustments = useMemo(() => {
    let list = [...(stockAdjustments || [])];

    // Search term
    if (searchTerm) {
      const s = searchTerm.toLowerCase();
      list = list.filter(adj => 
        adj.productName.toLowerCase().includes(s) || 
        adj.sku.toLowerCase().includes(s) ||
        adj.adjustedBy.toLowerCase().includes(s) ||
        (adj.notes || '').toLowerCase().includes(s) ||
        (adj.customReason || '').toLowerCase().includes(s)
      );
    }

    // Type filter
    if (filterType !== 'all') {
      list = list.filter(adj => adj.type === filterType);
    }

    // Date From Filter
    if (dateFrom) {
      list = list.filter(adj => {
        const adjDate = adj.date.split('T')[0];
        return adjDate >= dateFrom;
      });
    }

    // Date To Filter
    if (dateTo) {
      list = list.filter(adj => {
        const adjDate = adj.date.split('T')[0];
        return adjDate <= dateTo;
      });
    }

    // Sort by date desc
    return list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [stockAdjustments, searchTerm, filterType, dateFrom, dateTo]);

  // Statistics summaries
  const stats = useMemo(() => {
    let lossVal = 0;
    let expiredVal = 0;
    let brokenVal = 0;
    let lostVal = 0;
    let returnedVal = 0;

    let expiredCount = 0;
    let brokenCount = 0;
    let lostCount = 0;
    let returnedCount = 0;

    (stockAdjustments || []).forEach(adj => {
      const value = adj.costImpact || 0;
      if (adj.type === 'EXPIRED') {
        expiredVal += value;
        expiredCount += adj.quantity;
        lossVal += value;
      } else if (adj.type === 'BROKEN') {
        brokenVal += value;
        brokenCount += adj.quantity;
        lossVal += value;
      } else if (adj.type === 'LOST') {
        lostVal += value;
        lostCount += adj.quantity;
        lossVal += value;
      } else if (adj.type === 'RETURNED') {
        returnedVal += value;
        returnedCount += adj.quantity;
      } else if (adj.type === 'CUSTOM') {
        if (adj.direction === 'INCREASE') {
          returnedVal += value;
          returnedCount += adj.quantity;
        } else {
          lostVal += value;
          lostCount += adj.quantity;
          lossVal += value;
        }
      }
    });

    return {
      lossVal,
      expiredVal,
      expiredCount,
      brokenVal,
      brokenCount,
      lostVal,
      lostCount,
      returnedVal,
      returnedCount
    };
  }, [stockAdjustments]);

  // Export to PDF
  const handleExportPDF = () => {
    const doc = new jsPDF();
    if (settings.logoUrl) {
      try { doc.addImage(settings.logoUrl, 14, 10, 20, 20); } catch (e) { console.warn(e); }
    }
    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.text(settings.storeName || 'Nexus Store', 40, 18);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(settings.storeAddress || '', 40, 24);
    
    doc.setLineWidth(0.5);
    doc.line(14, 35, 196, 35);
    
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.text(isSw ? "Ripoti ya Marekebisho ya Stoki" : "Stock Adjustment Report", 14, 45);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(`Generated: ${new Date().toLocaleDateString()}`, 14, 51);

    const tableData = filteredAdjustments.map((adj, idx) => [
      idx + 1,
      new Date(adj.date).toLocaleDateString(),
      adj.productName,
      adj.sku,
      adj.type === 'CUSTOM' ? (adj.customReason || 'CUSTOM') : adj.type,
      adj.quantity,
      adj.previousStock,
      adj.newStock,
      formatPrice(adj.costImpact),
      adj.adjustedBy,
      adj.notes || '-'
    ]);

    autoTable(doc, {
      head: [[
        '#',
        isSw ? 'Tarehe' : 'Date',
        isSw ? 'Bidhaa' : 'Product',
        'SKU',
        isSw ? 'Aina' : 'Type',
        isSw ? 'Kiasi' : 'Qty',
        isSw ? 'Stoki ya Nyuma' : 'Prev Stock',
        isSw ? 'Stoki Mpya' : 'New Stock',
        isSw ? 'Athari Thamani' : 'Cost Impact',
        isSw ? 'Mhudumu' : 'Adjusted By',
        isSw ? 'Maelezo' : 'Notes'
      ]],
      body: tableData,
      startY: 55,
      theme: 'striped',
      headStyles: { fillColor: [225, 29, 72] }, // Rose-600 color to match the stock adjustment branding
      styles: { fontSize: 8 }
    });
    
    doc.save(`stock_adjustments_report_${new Date().toISOString().split('T')[0]}.pdf`);
  };

  // Export to Excel
  const handleExportExcel = () => {
    const data = filteredAdjustments.map((adj, idx) => ({
      No: idx + 1,
      Date: new Date(adj.date).toLocaleDateString(),
      Product: adj.productName,
      SKU: adj.sku,
      Type: adj.type === 'CUSTOM' ? (adj.customReason || 'CUSTOM') : adj.type,
      Quantity: adj.quantity,
      PreviousStock: adj.previousStock,
      NewStock: adj.newStock,
      CostImpact: adj.costImpact,
      AdjustedBy: adj.adjustedBy,
      Notes: adj.notes || ''
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Adjustments");
    XLSX.writeFile(wb, `stock_adjustments_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  // Pagination logic
  const totalItems = filteredAdjustments.length;
  const totalPages = itemsPerPage === 'all' ? 1 : Math.ceil(totalItems / itemsPerPage);
  const startIndex = (currentPage - 1) * (typeof itemsPerPage === 'number' ? itemsPerPage : 0);
  const displayData = useMemo(() => {
    if (itemsPerPage === 'all') return filteredAdjustments;
    return filteredAdjustments.slice(startIndex, startIndex + itemsPerPage);
  }, [filteredAdjustments, startIndex, itemsPerPage]);

  // Microfinance Mode Constraint Guard
  if (settings.businessType === 'MICROFINANCE') {
    return (
      <div className="p-4 sm:p-6 md:p-8 max-w-4xl mx-auto space-y-6">
        <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border-[3px] border-orange-500/30 p-8 sm:p-12 shadow-xl text-center space-y-6">
          <div className="w-20 h-20 bg-orange-100 dark:bg-orange-950/40 rounded-full flex items-center justify-center mx-auto text-orange-500 border border-orange-500/20">
            <AlertTriangle className="w-10 h-10 animate-bounce" />
          </div>
          <h2 className="text-3xl font-extrabold text-gray-950 dark:text-white tracking-tight">
            {isSw ? 'Marekebisho ya Stoki Hayapatikani' : 'Stock Adjustment Unavailable'}
          </h2>
          <p className="text-gray-600 dark:text-gray-400 max-w-xl mx-auto leading-relaxed text-base sm:text-lg">
            {isSw 
              ? 'Marekebisho ya stoki ni maalum kwa ajili ya kudhibiti bidhaa halisi (physical inventory). Kwa kuwa duka lako kwa sasa limeandikishwa kama mfumo wa Mikopo (Microfinance), hauna orodha ya bidhaa. Tafadhali badilisha aina ya biashara kwenye Mipangilio ili kutumia huduma hii.'
              : 'Stock Adjustment is specialized for physical product management. Since your business model is currently registered as Microfinance, you do not manage a physical inventory catalog. To use this feature, please configure a product-based business model in Settings.'
            }
          </p>
          <div className="pt-4 font-mono text-xs text-orange-500 uppercase tracking-widest">
            {settings.storeName || 'NEXUS SYSTEM'}  •  {settings.businessType} MODE
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="px-3 sm:px-4 md:px-5 py-4 space-y-5 md:space-y-6 font-sans w-full">
      
      {/* Title Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-gray-900 dark:text-white tracking-tight">
            {isSw ? 'Marekebisho ya Stoki' : 'Stock Adjustment'}
          </h1>
          <p className="text-gray-500 dark:text-gray-400 mt-2 text-sm sm:text-base">
            {isSw 
              ? 'Sajili na ufuatilie bidhaa zilizoharibika (broken), zilizoisha muda (expired), zilizopotea (lost), na zilizorudishwa (returned).'
              : 'Manage physical stock corrections for damaged, expired, lost, and returned inventories.'
            }
          </p>
        </div>
        
        {/* Export Buttons */}
        <div className="flex items-center space-x-2 shrink-0">
          <button 
            onClick={handleExportPDF} 
            className="p-3 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-600 dark:text-gray-300 rounded-full hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-600 dark:hover:text-rose-400 shadow-sm transition-colors"
            title={isSw ? 'Pakua PDF' : 'Download PDF'}
          >
            <FileText className="w-5 h-5" />
          </button>
          <button 
            onClick={handleExportExcel} 
            className="p-3 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-600 dark:text-gray-300 rounded-full hover:bg-emerald-50 dark:hover:bg-emerald-950/40 hover:text-emerald-600 dark:hover:text-emerald-400 shadow-sm transition-colors"
            title={isSw ? 'Sajili Excel' : 'Export Excel'}
          >
            <FileSpreadsheet className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6">
        
        {/* Total Loss Card */}
        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-sm flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-xs font-bold text-gray-400 uppercase tracking-wide">
              {isSw ? 'Jumla ya Hasara' : 'Total Net Loss'}
            </span>
            <p className="text-2xl font-black text-rose-600 dark:text-rose-400">
              {formatPrice(stats.lossVal)}
            </p>
          </div>
          <div className="w-12 h-12 bg-rose-50 dark:bg-rose-950/30 rounded-xl flex items-center justify-center text-rose-500 border border-rose-500/15">
            <ArrowDownRight className="w-6 h-6" />
          </div>
        </div>

        {/* Expired summary */}
        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-sm flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-xs font-bold text-gray-400 uppercase tracking-wide">
              {isSw ? 'Zilizoisha Muda (Expired)' : 'Expired Items'}
            </span>
            <p className="text-2xl font-black text-amber-600 dark:text-amber-400">
              {stats.expiredCount} <span className="text-xs font-semibold text-gray-400">({formatPrice(stats.expiredVal)})</span>
            </p>
          </div>
          <div className="w-12 h-12 bg-amber-50 dark:bg-amber-950/30 rounded-xl flex items-center justify-center text-amber-500 border border-amber-500/15">
            <AlertTriangle className="w-6 h-6" />
          </div>
        </div>

        {/* Broken summary */}
        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-sm flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-xs font-bold text-gray-400 uppercase tracking-wide">
              {isSw ? 'Zilizovunjika (Broken)' : 'Broken / Damaged'}
            </span>
            <p className="text-2xl font-black text-orange-500 dark:text-orange-400">
              {stats.brokenCount} <span className="text-xs font-semibold text-gray-400">({formatPrice(stats.brokenVal)})</span>
            </p>
          </div>
          <div className="w-12 h-12 bg-orange-50 dark:bg-orange-950/30 rounded-xl flex items-center justify-center text-orange-500 border border-orange-500/15">
            <Trash2 className="w-6 h-6" />
          </div>
        </div>

        {/* Returned summary */}
        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-sm flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-xs font-bold text-gray-400 uppercase tracking-wide">
              {isSw ? 'Zilizorudishwa (Returned)' : 'Returned to Stock'}
            </span>
            <p className="text-2xl font-black text-green-600 dark:text-green-400">
              {stats.returnedCount} <span className="text-xs font-semibold text-gray-400">({formatPrice(stats.returnedVal)})</span>
            </p>
          </div>
          <div className="w-12 h-12 bg-green-50 dark:bg-green-950/30 rounded-xl flex items-center justify-center text-green-500 border border-green-500/15">
            <ArrowUpRight className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Main Core Section: Dual Columns */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 md:gap-8 items-start">
        
        {/* Left Column: Form Card */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-gray-100 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-6">
          <div className="border-b border-gray-100 dark:border-slate-800 pb-4">
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">
              {isSw ? 'Sajili Marekebisho Mapya' : 'Record New Adjustment'}
            </h2>
            <p className="text-xs text-gray-400 mt-1">
              {isSw ? 'Kurekebisha idadi ya stoki kwenye bidhaa halisi.' : 'Adjust physical counts for specific reasons.'}
            </p>
          </div>

          {/* Success Dialog Banner */}
          {successMsg && (
            <div className="p-3.5 bg-green-50 dark:bg-green-950/30 border border-green-500/20 text-green-700 dark:text-green-400 text-xs font-medium rounded-xl flex items-center space-x-2">
              <CheckCircle2 className="w-4 h-4 text-green-500 flex-shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            
            {/* Searchable Product Dropdown */}
            <div className="space-y-1.5 relative">
              <label className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
                {isSw ? 'Tafuta na Chagua Bidhaa' : 'Search & Select Product'} <span className="text-rose-500">*</span>
              </label>
              
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                <input 
                  type="text"
                  placeholder={isSw ? 'Andika jina la bidhaa au SKU...' : 'Type name or SKU...'}
                  value={productSearch}
                  onChange={(e) => {
                    setProductSearch(e.target.value);
                    setShowDropdown(true);
                  }}
                  onFocus={() => setShowDropdown(true)}
                  className="w-full pl-9 pr-8 py-2.5 bg-[#F2F2F7] dark:bg-slate-800 border-none rounded-xl text-xs sm:text-sm text-gray-950 dark:text-white focus:ring-2 focus:ring-rose-500 outline-none transition"
                  required
                />
                {productSearch && (
                  <button 
                    type="button" 
                    onClick={() => {
                      setSelectedProductId('');
                      setProductSearch('');
                      setShowDropdown(false);
                    }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Float Dropdown options */}
              {showDropdown && (
                <div className="absolute left-0 right-0 top-full mt-1.5 max-h-56 overflow-y-auto bg-white dark:bg-slate-800 border border-gray-100 dark:border-slate-700 rounded-xl shadow-xl z-50 text-xs divide-y divide-gray-50 dark:divide-slate-700/50">
                  {filteredProductsDropdown.length > 0 ? (
                    filteredProductsDropdown.slice(0, 15).map(prod => (
                      <div 
                        key={prod.id}
                        onClick={() => handleSelectProduct(prod)}
                        className="p-3 hover:bg-gray-50 dark:hover:bg-slate-700 cursor-pointer flex justify-between items-center transition"
                      >
                        <div className="min-w-0 pr-2">
                          <p className="font-bold text-gray-900 dark:text-white truncate">{prod.name}</p>
                          <p className="text-[10px] text-gray-400 font-mono mt-0.5">{prod.sku}</p>
                        </div>
                        <span className={`px-2 py-0.5 rounded text-[9px] font-bold ${prod.stock <= 5 ? 'bg-red-50 dark:bg-red-950/20 text-red-500' : 'bg-green-50 dark:bg-green-950/20 text-green-500'}`}>
                          {prod.stock} {prod.unit || 'pcs'}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="p-4 text-center text-gray-400 dark:text-gray-500 font-medium">
                      {isSw ? 'Hakuna bidhaa inayolingana' : 'No matching products found'}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Product Quick Info Card */}
            {selectedProduct && (
              <div className="p-3 bg-[#F2F2F7]/50 dark:bg-slate-800/40 rounded-xl border border-gray-100 dark:border-slate-800/80 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-gray-400 font-medium">{isSw ? 'Stoki ya Sasa' : 'Current Stock'}:</span>
                  <span className="font-black text-gray-900 dark:text-white">{selectedProduct.stock} {selectedProduct.unit}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400 font-medium">{isSw ? 'Bei ya Kununulia' : 'Buying Price'}:</span>
                  <span className="font-semibold text-gray-900 dark:text-white">{formatPrice(selectedProduct.buyingPrice || 0)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400 font-medium">{isSw ? 'Bei ya Kuuzia' : 'Selling Price'}:</span>
                  <span className="font-semibold text-gray-900 dark:text-white">{formatPrice(selectedProduct.price || 0)}</span>
                </div>
              </div>
            )}

            {/* Adjustment Type Selection */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide block">
                {isSw ? 'Aina ya Marekebisho' : 'Reason for Adjustment'}
              </label>
              
              <div className="grid grid-cols-2 gap-2 text-xs">
                {([
                  { key: 'EXPIRED', label: isSw ? 'Iliyoisha Muda' : 'Expired', color: 'border-amber-500/30 text-amber-600 dark:text-amber-400 bg-amber-50/10 hover:bg-amber-500/10' },
                  { key: 'BROKEN', label: isSw ? 'Iliyoharibika' : 'Broken', color: 'border-orange-500/30 text-orange-500 dark:text-orange-400 bg-orange-50/10 hover:bg-orange-500/10' },
                  { key: 'LOST', label: isSw ? 'Iliyopotea' : 'Lost / Missing', color: 'border-rose-500/30 text-rose-500 dark:text-rose-400 bg-rose-50/10 hover:bg-rose-500/10' },
                  { key: 'RETURNED', label: isSw ? 'Iliyorudishwa' : 'Returned', color: 'border-green-500/30 text-green-600 dark:text-green-400 bg-green-50/10 hover:bg-green-500/10' },
                  { key: 'CUSTOM', label: isSw ? 'Maalum (Custom)' : 'Custom Reason', color: 'border-blue-500/30 text-blue-600 dark:text-blue-400 bg-blue-50/10 hover:bg-blue-500/10' }
                ] as const).map(opt => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setAdjustmentType(opt.key)}
                    className={`py-2.5 px-3 rounded-xl border font-bold text-center transition flex flex-col justify-center items-center ${
                      adjustmentType === opt.key 
                        ? 'border-rose-500 bg-rose-500/10 text-rose-500 dark:text-rose-400 shadow-sm' 
                        : 'border-gray-200 dark:border-slate-800 text-gray-600 dark:text-gray-400 bg-transparent'
                    } ${opt.color} ${opt.key === 'CUSTOM' ? 'col-span-2' : ''}`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Custom Reason Fields */}
            {adjustmentType === 'CUSTOM' && (
              <div className="space-y-3 p-4 bg-blue-500/5 dark:bg-blue-950/10 rounded-2xl border border-blue-500/10 transition-all">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
                    {isSw ? 'Sababu Maalum ya Marekebisho' : 'Custom Reason Name'} <span className="text-rose-500">*</span>
                  </label>
                  <input 
                    type="text"
                    placeholder={isSw ? 'Mfano: Sampuli ya Matangazo, Wizi, n.k.' : 'E.g., Promo Sample, Theft, etc.'}
                    value={customReason}
                    onChange={(e) => setCustomReason(e.target.value)}
                    className="w-full px-4 py-2.5 bg-[#F2F2F7] dark:bg-slate-800 border-none rounded-xl text-xs sm:text-sm text-gray-950 dark:text-white focus:ring-2 focus:ring-rose-500 outline-none"
                    required
                  />
                </div>
                
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide block">
                    {isSw ? 'Mwelekeo wa Marekebisho' : 'Adjustment Flow Direction'}
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setCustomDirection('DECREASE')}
                      className={`py-2 px-3 rounded-xl border text-xs font-bold text-center transition ${
                        customDirection === 'DECREASE'
                          ? 'border-rose-500 bg-rose-500/10 text-rose-600 dark:text-rose-400 font-bold'
                          : 'border-gray-200 dark:border-slate-800 text-gray-500 hover:bg-gray-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {isSw ? 'Punguza Stoki (-)' : 'Decrease Stock (-)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCustomDirection('INCREASE')}
                      className={`py-2 px-3 rounded-xl border text-xs font-bold text-center transition ${
                        customDirection === 'INCREASE'
                          ? 'border-green-500 bg-green-500/10 text-green-600 dark:text-green-400 font-bold'
                          : 'border-gray-200 dark:border-slate-800 text-gray-500 hover:bg-gray-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {isSw ? 'Ongeza Stoki (+)' : 'Increase Stock (+)'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Quantity */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
                {isSw ? 'Kiasi / Idadi ya Bidhaa' : 'Quantity Adjusted'} <span className="text-rose-500">*</span>
              </label>
              <input 
                type="number"
                min="1"
                placeholder="Idadi / Quantity"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value === '' ? '' : Number(e.target.value))}
                className="w-full px-4 py-2.5 bg-[#F2F2F7] dark:bg-slate-800 border-none rounded-xl text-xs sm:text-sm text-gray-950 dark:text-white focus:ring-2 focus:ring-rose-500 outline-none font-mono"
                required
              />
            </div>

            {/* Notes */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
                {isSw ? 'Maelezo ya Marekebisho' : 'Notes / Description'}
              </label>
              <textarea 
                rows={3}
                placeholder={isSw ? 'Mfano: Chupa imevunjika wakati wa kupanga stoki...' : 'E.g., Bottle broke during routine restocking...'}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-4 py-2.5 bg-[#F2F2F7] dark:bg-slate-800 border-none rounded-xl text-xs sm:text-sm text-gray-950 dark:text-white focus:ring-2 focus:ring-rose-500 outline-none transition resize-none"
              />
            </div>

            {/* Impact Calculation Preview */}
            {selectedProduct && quantity !== '' && Number(quantity) > 0 && (
              <div className="p-4 bg-rose-500/5 dark:bg-rose-950/10 rounded-2xl border border-rose-500/10 text-xs space-y-2">
                <p className="font-bold text-rose-600 dark:text-rose-400 uppercase tracking-widest text-[10px]">
                  {isSw ? 'UHAKIKI WA ATHARI' : 'IMPACT PREVIEW'}
                </p>
                
                <div className="flex justify-between">
                  <span className="text-gray-500">{isSw ? 'Stoki ya Sasa' : 'Current Stock'}:</span>
                  <span className="font-medium text-gray-800 dark:text-gray-300">
                    {selectedProduct.stock} {selectedProduct.unit}
                  </span>
                </div>
                
                <div className="flex justify-between">
                  <span className="text-gray-500">{isSw ? 'Marekebisho' : 'Correction'}:</span>
                  <span className={`font-bold ${
                    adjustmentType === 'RETURNED' || (adjustmentType === 'CUSTOM' && customDirection === 'INCREASE')
                      ? 'text-green-500' 
                      : 'text-rose-500'
                  }`}>
                    {adjustmentType === 'RETURNED' || (adjustmentType === 'CUSTOM' && customDirection === 'INCREASE') ? '+' : '-'}{quantity} {selectedProduct.unit}
                  </span>
                </div>

                <div className="flex justify-between border-t border-rose-500/10 pt-1.5">
                  <span className="text-gray-500 font-bold">{isSw ? 'Stoki Mpya Itakavyokuwa' : 'Resulting Stock'}:</span>
                  <span className="font-black text-gray-900 dark:text-white">
                    {adjustmentType === 'RETURNED' || (adjustmentType === 'CUSTOM' && customDirection === 'INCREASE') 
                      ? selectedProduct.stock + Number(quantity) 
                      : selectedProduct.stock - Number(quantity)
                    } {selectedProduct.unit}
                  </span>
                </div>

                <div className="flex justify-between">
                  <span className="text-gray-500 font-bold">{isSw ? 'Gharama ya Athari' : 'Cost Value Impact'}:</span>
                  <span className={`font-black ${
                    adjustmentType === 'RETURNED' || (adjustmentType === 'CUSTOM' && customDirection === 'INCREASE') 
                      ? 'text-green-600' 
                      : 'text-rose-600'
                  }`}>
                    {formatPrice(Number(quantity) * (selectedProduct.buyingPrice || 0))}
                  </span>
                </div>
              </div>
            )}

            {/* Submit */}
            <button
              type="submit"
              disabled={!selectedProductId || !quantity || Number(quantity) <= 0 || (adjustmentType === 'CUSTOM' && !customReason.trim())}
              className="w-full bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold py-3 px-4 rounded-xl shadow-lg shadow-rose-500/20 active:scale-98 transition flex items-center justify-center space-x-2 text-xs uppercase tracking-wider"
            >
              <FileCheck className="w-4 h-4" />
              <span>{isSw ? 'Hifadhi Marekebisho' : 'Log Adjustment'}</span>
            </button>

          </form>
        </div>

        {/* Right Column: History List and Filters */}
        <div className="lg:col-span-8 space-y-6">
          
          {/* Filter Card */}
          <div className="bg-white dark:bg-slate-800 p-4 rounded-3xl border border-gray-100 dark:border-slate-700 flex flex-col xl:flex-row items-center gap-4 shadow-sm no-print">
            
            {/* Search input */}
            <div className="relative flex-1 w-full">
              <Search className="absolute left-3 top-2.5 w-5 h-5 text-gray-400" />
              <input 
                type="text"
                placeholder={isSw ? 'Tafuta bidhaa, mhudumu au sababu...' : 'Search product, clerk or reason...'}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 bg-[#E3E3E8] dark:bg-slate-700 border-none rounded-xl text-xs sm:text-sm text-gray-950 dark:text-white placeholder-gray-500 focus:bg-white dark:focus:bg-slate-600 focus:ring-2 focus:ring-rose-500 outline-none transition-all"
              />
            </div>

            <div className="flex flex-wrap lg:flex-nowrap items-center gap-3 w-full xl:w-auto">
              
              {/* Filter Type Dropdown */}
              <div className="relative group w-full sm:w-auto">
                <select 
                  value={filterType}
                  onChange={(e) => setFilterType(e.target.value)}
                  className="appearance-none w-full bg-white dark:bg-slate-700 border border-gray-200 dark:border-slate-700 text-gray-900 dark:text-white text-xs font-bold rounded-xl pl-4 pr-10 py-2.5 outline-none focus:bg-gray-50 dark:focus:bg-slate-600 transition cursor-pointer"
                >
                  <option value="all">{isSw ? 'Sababu Zote' : 'All Reasons'}</option>
                  <option value="EXPIRED">{isSw ? 'Iliyoisha Muda (Expired)' : 'Expired'}</option>
                  <option value="BROKEN">{isSw ? 'Iliyoharibika (Broken)' : 'Broken'}</option>
                  <option value="LOST">{isSw ? 'Iliyopotea (Lost)' : 'Lost / Missing'}</option>
                  <option value="RETURNED">{isSw ? 'Iliyorudishwa (Returned)' : 'Returned'}</option>
                  <option value="CUSTOM">{isSw ? 'Zinginezo (Custom)' : 'Custom Reason'}</option>
                </select>
                <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              {/* Date From Filter */}
              <div className="flex items-center space-x-1.5 w-full sm:w-auto bg-gray-50 dark:bg-slate-700 p-1.5 rounded-xl border border-gray-100 dark:border-slate-600">
                <span className="text-[9px] font-bold text-gray-400 shrink-0 uppercase pl-1">
                  {isSw ? 'Kuanzia' : 'From'}
                </span>
                <input 
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="bg-transparent text-gray-900 dark:text-white text-xs font-bold outline-none cursor-pointer"
                />
              </div>

              {/* Date To Filter */}
              <div className="flex items-center space-x-1.5 w-full sm:w-auto bg-gray-50 dark:bg-slate-700 p-1.5 rounded-xl border border-gray-100 dark:border-slate-600">
                <span className="text-[9px] font-bold text-gray-400 shrink-0 uppercase pl-1">
                  {isSw ? 'Hadi' : 'To'}
                </span>
                <input 
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="bg-transparent text-gray-900 dark:text-white text-xs font-bold outline-none cursor-pointer"
                />
              </div>

              {/* Clear filters */}
              {(filterType !== 'all' || dateFrom || dateTo || searchTerm) && (
                <button 
                  onClick={() => {
                    setFilterType('all');
                    setDateFrom('');
                    setDateTo('');
                    setSearchTerm('');
                  }}
                  className="text-xs font-bold text-rose-500 hover:text-rose-600 shrink-0 px-2"
                >
                  {isSw ? 'Futa' : 'Clear'}
                </button>
              )}
            </div>
          </div>

          {/* Table Card */}
          <div className="bg-white dark:bg-slate-800 rounded-3xl border border-gray-100 dark:border-slate-700 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                
                <thead className="bg-gray-50/80 dark:bg-slate-700/50 text-gray-500 dark:text-gray-400 font-bold text-[10px] uppercase tracking-wider border-b border-gray-100 dark:border-slate-700/80">
                  <tr>
                    <th className="px-4 py-4 pl-6 text-center">#</th>
                    <th className="px-5 py-4">{isSw ? 'Tarehe' : 'Date'}</th>
                    <th className="px-5 py-4">{isSw ? 'Maelezo ya Bidhaa' : 'Product Info'}</th>
                    <th className="px-5 py-4">{isSw ? 'Aina' : 'Type'}</th>
                    <th className="px-5 py-4 text-center">{isSw ? 'Kiasi' : 'Quantity'}</th>
                    <th className="px-5 py-4 text-right">{isSw ? 'Athari Thamani' : 'Cost Impact'}</th>
                    <th className="px-5 py-4">{isSw ? 'Mhudumu' : 'By'}</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-gray-50 dark:divide-slate-700/50">
                  {displayData.map((adj, index) => {
                    // Badge styling for reasons
                    const badgeStyles = {
                      EXPIRED: 'bg-amber-50 dark:bg-amber-950/20 text-amber-600 dark:text-amber-400 border border-amber-200/50',
                      BROKEN: 'bg-orange-50 dark:bg-orange-950/20 text-orange-500 dark:text-orange-400 border border-orange-200/50',
                      LOST: 'bg-rose-50 dark:bg-rose-950/20 text-rose-600 dark:text-rose-400 border border-rose-200/50',
                      RETURNED: 'bg-green-50 dark:bg-green-950/20 text-green-600 dark:text-green-400 border border-green-200/50',
                      CUSTOM: 'bg-blue-50 dark:bg-blue-950/20 text-blue-600 dark:text-blue-400 border border-blue-200/50',
                    }[adj.type];

                    const isIncrease = adj.type === 'RETURNED' || (adj.type === 'CUSTOM' && adj.direction === 'INCREASE');

                    return (
                      <tr key={adj.id} className="hover:bg-gray-50/40 dark:hover:bg-slate-700/20 transition-colors group">
                        
                        {/* Serial Number Row column */}
                        <td className="px-4 py-4 pl-6 text-center font-bold text-gray-400 dark:text-slate-500 font-mono">
                          {startIndex + index + 1}
                        </td>

                        {/* Date */}
                        <td className="px-5 py-4">
                          <div className="flex flex-col whitespace-nowrap">
                            <span className="font-bold text-gray-900 dark:text-white">
                              {new Date(adj.date).toLocaleDateString()}
                            </span>
                            <span className="text-[10px] text-gray-400 font-mono mt-0.5">
                              {new Date(adj.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                        </td>

                        {/* Product Info */}
                        <td className="px-5 py-4">
                          <div className="flex items-center space-x-3">
                            <div className="w-8 h-8 rounded-lg bg-gray-50 dark:bg-slate-700/80 flex items-center justify-center shrink-0">
                              <Package className="w-4 h-4 text-gray-400" />
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-gray-900 dark:text-white truncate">
                                {adj.productName}
                              </p>
                              <p className="text-[10px] text-gray-400 font-mono mt-0.5 truncate">
                                SKU: {adj.sku}
                              </p>
                              {adj.notes && (
                                <p className="text-[10px] text-gray-400 italic mt-1 line-clamp-1 group-hover:line-clamp-none max-w-xs sm:max-w-md transition-all">
                                  "{adj.notes}"
                                </p>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Type Reason */}
                        <td className="px-5 py-4">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-bold uppercase tracking-wider ${badgeStyles}`}>
                            {adj.type === 'EXPIRED' ? (isSw ? 'ILIYOISHA MUDA' : 'EXPIRED') : 
                             adj.type === 'BROKEN' ? (isSw ? 'ILIYOHARIBIKA' : 'BROKEN') : 
                             adj.type === 'LOST' ? (isSw ? 'ILIYOPOTEA' : 'LOST') : 
                             adj.type === 'RETURNED' ? (isSw ? 'ILIYORUDISHWA' : 'RETURNED') :
                             (adj.customReason || (isSw ? 'MAALUM' : 'CUSTOM'))}
                          </span>
                        </td>

                        {/* Quantity with Stock Level flow */}
                        <td className="px-5 py-4 text-center">
                          <div className="flex flex-col items-center">
                            <span className={`font-black ${isIncrease ? 'text-green-600' : 'text-rose-600'}`}>
                              {isIncrease ? '+' : '-'}{adj.quantity}
                            </span>
                            <span className="text-[9px] text-gray-400 font-medium">
                              ({adj.previousStock} → {adj.newStock})
                            </span>
                          </div>
                        </td>

                        {/* Cost Impact */}
                        <td className="px-5 py-4 text-right">
                          <span className={`font-mono font-bold ${isIncrease ? 'text-green-600' : 'text-rose-600'}`}>
                            {formatPrice(adj.costImpact)}
                          </span>
                        </td>

                        {/* Adjusted By */}
                        <td className="px-5 py-4 font-medium text-gray-500 dark:text-gray-400">
                          {adj.adjustedBy}
                        </td>

                      </tr>
                    );
                  })}

                  {filteredAdjustments.length === 0 && (
                    <tr>
                      <td colSpan={7} className="p-16 text-center text-gray-400 dark:text-slate-600">
                        <Sliders className="w-12 h-12 mx-auto mb-3 opacity-20" />
                        <p className="font-bold">
                          {isSw ? 'Hakuna orodha ya marekebisho' : 'No stock adjustments logged yet'}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                          {isSw ? 'Marekebisho utakayoweka au vichungi vyako vitasomeka hapa.' : 'Adjustments you record or filters you apply will be listed here.'}
                        </p>
                      </td>
                    </tr>
                  )}
                </tbody>

              </table>
            </div>

            {/* Pagination Controls */}
            {filteredAdjustments.length > 0 && (
              <div className="flex flex-col sm:flex-row justify-between items-center px-6 py-4 border-t border-gray-100 dark:border-slate-700/60 bg-gray-50/50 dark:bg-slate-800/50 gap-4 no-print">
                <div className="flex flex-col sm:flex-row items-center gap-4">
                  <span className="text-xs text-gray-500 dark:text-gray-400 font-semibold">
                    {itemsPerPage === 'all' 
                      ? (isSw ? `Zote ${filteredAdjustments.length}` : `All ${filteredAdjustments.length}`)
                      : (isSw 
                          ? `Inaonyesha ${startIndex + 1} hadi ${Math.min(startIndex + itemsPerPage, filteredAdjustments.length)} kati ya ${filteredAdjustments.length}` 
                          : `Showing ${startIndex + 1} to ${Math.min(startIndex + itemsPerPage, filteredAdjustments.length)} of ${filteredAdjustments.length}`
                        )
                    }
                  </span>

                  {/* Items per page selector (5, 10, 15, 20, all) */}
                  <div className="flex items-center space-x-1 bg-gray-200/50 dark:bg-slate-700/50 p-1 rounded-xl text-[11px] font-bold">
                    <span className="px-1.5 text-gray-400 font-bold text-[9px] uppercase tracking-wider">
                      {isSw ? 'Mstari' : 'Rows'}:
                    </span>
                    {([5, 10, 15, 20, 'all'] as const).map(size => (
                      <button
                        key={size}
                        type="button"
                        onClick={() => {
                          setItemsPerPage(size);
                          setCurrentPage(1);
                        }}
                        className={`px-2.5 py-1 rounded-lg transition-all ${
                          itemsPerPage === size 
                            ? 'bg-rose-500 text-white shadow-sm' 
                            : 'text-gray-600 dark:text-gray-300 hover:bg-gray-300/40 dark:hover:bg-slate-600/40'
                        }`}
                      >
                        {size === 'all' ? (isSw ? 'Zote' : 'All') : size}
                      </button>
                    ))}
                  </div>
                </div>
                
                {itemsPerPage !== 'all' && (
                  <div className="flex items-center space-x-2 text-xs">
                    <button 
                      onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                      disabled={currentPage === 1}
                      className="p-1.5 border border-gray-200 dark:border-slate-700 rounded-lg hover:bg-white dark:hover:bg-slate-700 disabled:opacity-30 transition-colors text-gray-600 dark:text-gray-400"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="font-bold text-gray-700 dark:text-gray-300">
                      {currentPage} / {totalPages}
                    </span>
                    <button 
                      onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                      disabled={currentPage === totalPages}
                      className="p-1.5 border border-gray-200 dark:border-slate-700 rounded-lg hover:bg-white dark:hover:bg-slate-700 disabled:opacity-30 transition-colors text-gray-600 dark:text-gray-400"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

        </div>

      </div>

    </div>
  );
};

export default StockAdjustmentPage;
