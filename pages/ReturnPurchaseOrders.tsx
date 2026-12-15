import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useStore } from '../context/StoreContext';
import { ReturnPurchaseOrder, ReturnPurchaseOrderItem } from '../types';
import { RotateCcw, Search, Plus, X, AlertCircle, CheckCircle, Edit, Trash2, Filter, ChevronDown, Printer, FileText, FileSpreadsheet, List, ChevronLeft, ChevronRight, PackageOpen, Package, Mail, Loader2, Send, Check, Info } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { sendReturnPurchaseOrderEmail } from '../services/emailService';

const ReturnPurchaseOrders: React.FC = () => {
  const { returnPurchaseOrders, purchaseOrders, products, categories, suppliers, addReturnPurchaseOrder, confirmReturnPurchaseOrder, deleteReturnPurchaseOrder, formatPrice, user, settings, getLocalDate, t, showConfirm, showAlert } = useStore();
  const isSw = settings.language === 'sw';
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [isEmailSending, setIsEmailSending] = useState(false);
  
  // Filters
  const today = new Date();
  const [startDate, setStartDate] = useState(getLocalDate(today));
  const [endDate, setEndDate] = useState(getLocalDate(today));
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedProduct, setSelectedProduct] = useState('all');

  // Searchable Product Filter state & refs
  const [productFilterSearch, setProductFilterSearch] = useState('');
  const [isProductFilterOpen, setIsProductFilterOpen] = useState(false);
  const productFilterRef = useRef<HTMLDivElement>(null);
  const productFilterSearchInputRef = useRef<HTMLInputElement>(null);
  
  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState<number | 'all'>(20);

  // Create Return State
  const [searchPoId, setSearchPoId] = useState('');
  const [foundPO, setFoundPO] = useState<any | null>(null);
  const [selectedItems, setSelectedItems] = useState<Record<string, number>>({}); // productId -> qty
  const [returnCosts, setReturnCosts] = useState<Record<string, number>>({}); // productId -> return unit cost
  const [itemReasons, setItemReasons] = useState<Record<string, string>>({}); 
  
  const [viewingReturn, setViewingReturn] = useState<ReturnPurchaseOrder | null>(null);

  // Derived list for product filter
  const availableProducts = useMemo(() => {
    if (selectedCategory === 'all') return products;
    return products.filter(p => p.categoryId === selectedCategory);
  }, [products, selectedCategory]);

  // Click outside listener for Product Filter Dropdown
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (productFilterRef.current && !productFilterRef.current.contains(event.target as Node)) {
        setIsProductFilterOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Auto focus search inside dropdown
  useEffect(() => {
    if (isProductFilterOpen) {
      setTimeout(() => {
        productFilterSearchInputRef.current?.focus();
      }, 50);
    }
  }, [isProductFilterOpen]);

  // Selected product object
  const selectedProductObj = useMemo(() => {
    if (selectedProduct === 'all') return null;
    return products.find(p => p.id === selectedProduct) || null;
  }, [products, selectedProduct]);

  // Products filtered inside the Searchable Product Filter dropdown
  const dropdownFilteredProducts = useMemo(() => {
    if (!productFilterSearch.trim()) return availableProducts;
    const query = productFilterSearch.toLowerCase();
    return availableProducts.filter(p => {
      const catName = categories.find(c => c.id === p.categoryId)?.name || '';
      return (
        p.name.toLowerCase().includes(query) ||
        p.sku.toLowerCase().includes(query) ||
        catName.toLowerCase().includes(query) ||
        (p.supplier && p.supplier.toLowerCase().includes(query))
      );
    });
  }, [availableProducts, productFilterSearch, categories]);

  useEffect(() => {
      setCurrentPage(1);
  }, [startDate, endDate, searchTerm, selectedCategory, selectedProduct, itemsPerPage]);

  const filteredReturns = useMemo(() => {
      return returnPurchaseOrders.filter(r => {
          const rDate = new Date(r.date);
          const returnDateStr = getLocalDate(rDate);
          const isDateMatch = returnDateStr >= startDate && returnDateStr <= endDate;
          const isSearchMatch = r.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
                                r.purchaseOrderId.toLowerCase().includes(searchTerm.toLowerCase()) ||
                                r.supplierName.toLowerCase().includes(searchTerm.toLowerCase());
          
          // Category and Product Filter Logic
          const matchesItemFilters = r.items.some(item => {
              const product = products.find(p => p.id === item.productId);
              const categoryMatch = selectedCategory === 'all' || product?.categoryId === selectedCategory;
              const productMatch = selectedProduct === 'all' || item.productId === selectedProduct;
              return categoryMatch && productMatch;
          });

          return isDateMatch && isSearchMatch && matchesItemFilters;
      }).sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [returnPurchaseOrders, startDate, endDate, searchTerm, selectedCategory, selectedProduct, products, getLocalDate]);

  const totalPages = itemsPerPage === 'all' ? 1 : Math.ceil(filteredReturns.length / itemsPerPage);
  const startIndex = itemsPerPage === 'all' ? 0 : (currentPage - 1) * itemsPerPage;
  const displayReturns = itemsPerPage === 'all' ? filteredReturns : filteredReturns.slice(startIndex, startIndex + itemsPerPage);

  const handleSearchPO = () => {
      const po = purchaseOrders.find(p => p.id.toLowerCase() === searchPoId.toLowerCase() && p.status === 'RECEIVED');
      if (po) {
          setFoundPO(po);
          setSelectedItems({});
          setItemReasons({});
          const initialCosts: Record<string, number> = {};
          po.items.forEach((item: any) => {
              initialCosts[item.productId] = item.unitCost || 0;
          });
          setReturnCosts(initialCosts);
      } else {
          showAlert(
              settings.language === 'sw' ? 'Hakuna Agizo' : 'Order Not Found',
              settings.language === 'sw'
                  ? 'Agizo lililopokelewa halijatambuliwa. Ni maagizo yaliyopokelewa pekee ndiyo yanayoweza kurudishwa.'
                  : 'Received Purchase Order not found. Only received orders can be returned.'
          );
          setFoundPO(null);
      }
  };

  const handleConfirmRefund = (id: string) => {
    const title = settings.language === 'sw' ? 'Thibitisha Marejesho' : 'Confirm Return';
    const msg = settings.language === 'sw'
        ? 'Thibitisha kuwa msambazaji amekubali kurudishiwa na pesa zilipokelewa? Hii itapunguza jumla ya gharama kwenye agizo hili la ununuzi.'
        : 'Confirm that the supplier has accepted the return and money was received? This will deduct the amount from the Purchase Order total.';
    showConfirm(title, msg, () => {
        confirmReturnPurchaseOrder(id);
    }, settings.language === 'sw' ? 'Okey' : 'Confirm', settings.language === 'sw' ? 'Ghairi' : 'Cancel');
  };

  const handleDelete = (id: string) => {
      const title = settings.language === 'sw' ? 'Futa Kumbukumbu' : 'Delete Record';
      const msg = settings.language === 'sw'
          ? 'Je, una uhakika unataka kufuta kumbukumbu hii ya marejesho? Hii itafuta makadirio na kurejesha bidhaa stoo au marekebisho ya kifedha.'
          : 'Are you sure you want to delete this return record? This will revert inventory deductions and any financial adjustments.';
      showConfirm(title, msg, () => {
          deleteReturnPurchaseOrder(id);
      }, settings.language === 'sw' ? 'Okey' : 'Confirm', settings.language === 'sw' ? 'Ghairi' : 'Cancel');
  };

  const handleQuantityChange = (productId: string, qty: number, max: number) => {
      if (qty < 0) return;
      if (qty > max) qty = max;
      setSelectedItems(prev => {
          const next = { ...prev };
          if (qty === 0) delete next[productId];
          else next[productId] = qty;
          return next;
      });
  };

  const handleEmailReturn = async (ret: ReturnPurchaseOrder) => {
    const supplier = suppliers.find(s => s.id === ret.supplierId);
    if (!supplier || !supplier.email) {
        showAlert(
            settings.language === 'sw' ? 'Barua pepe Haipo' : 'Email Missing',
            settings.language === 'sw'
                ? `Barua pepe ya msambazaji ${ret.supplierName} haikupatikana. Tafadhali sasisha wasifu wa msambazaji kwanza.`
                : `Supplier email not found for ${ret.supplierName}. Please update supplier details first.`
        );
        return false;
    }
    setIsEmailSending(true);
    const success = await sendReturnPurchaseOrderEmail(settings, ret, supplier.email);
    setIsEmailSending(false);
    if (success) {
        showAlert(
            settings.language === 'sw' ? 'Imetumwa' : 'Sent Successfully',
            settings.language === 'sw'
                ? `Hati ya marejesho imetumwa kwenda kwa ${supplier.email}`
                : `Return Note sent to ${supplier.email}`
        );
    }
    return success;
  };

  const handleSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      if (!foundPO) return;

      const itemsToReturn: ReturnPurchaseOrderItem[] = Object.entries(selectedItems).map(([pId, qty]) => {
          const originalItem = foundPO.items.find((i: any) => i.productId === pId);
          const cst = Number(returnCosts[pId] !== undefined ? returnCosts[pId] : (originalItem?.unitCost || 0));
          return {
              productId: pId,
              productName: originalItem?.productName || 'Unknown',
              quantity: Number(qty),
              unitCost: cst,
              reason: itemReasons[pId] || 'Returned to Supplier'
          };
      });

      if (itemsToReturn.length === 0) return;

      const totalAmount = itemsToReturn.reduce((sum, item) => sum + (Number(item.unitCost) * Number(item.quantity)), 0);

      const returnData: ReturnPurchaseOrder = {
          id: `RET-${Math.random().toString(36).substr(2, 5).toUpperCase()}`,
          purchaseOrderId: foundPO.id,
          supplierId: foundPO.supplierId,
          supplierName: foundPO.supplierName,
          date: new Date().toISOString(),
          items: itemsToReturn,
          totalAmount,
          processedBy: user?.name || 'System',
          status: 'PENDING'
      };

      addReturnPurchaseOrder(returnData);
      closeModal();
  };

  const closeModal = () => {
      setIsModalOpen(false);
      setSearchPoId('');
      setFoundPO(null);
      setSelectedItems({});
      setReturnCosts({});
      setItemReasons({});
  };

  const handleExportPDF = () => {
      const doc = new jsPDF();
      if (settings.logoUrl) { try { doc.addImage(settings.logoUrl, 14, 10, 20, 20); } catch (e) {} }
      doc.setFontSize(16); doc.setFont('helvetica', 'bold'); doc.text(settings.storeName, 40, 18);
      doc.setFontSize(10); doc.setFont('helvetica', 'normal'); doc.text(settings.storeAddress, 40, 24);
      doc.setLineWidth(0.5); doc.line(14, 35, 196, 35);
      doc.setFontSize(14); doc.setFont('helvetica', 'bold'); doc.text("Supplier Returns Report", 14, 45);
      doc.setFontSize(10); doc.setFont('helvetica', 'normal'); doc.text(`Period: ${startDate} to ${endDate}`, 14, 51);

      const tableData = filteredReturns.map(ret => [
          new Date(ret.date).toLocaleDateString(),
          ret.id,
          ret.purchaseOrderId,
          ret.supplierName,
          ret.items.map(i => `${i.quantity}x ${i.productName}`).join(', '),
          ret.status,
          formatPrice(ret.totalAmount)
      ]);

      autoTable(doc, {
          head: [['Date', 'Return ID', 'PO ID', 'Supplier', 'Items', 'Status', 'Total Value']],
          body: tableData,
          startY: 55,
          theme: 'striped',
          headStyles: { fillColor: [233, 30, 99] }
      });
      doc.save(`supplier_returns_${startDate}_${endDate}.pdf`);
  };

  const handlePrintIndividual = (ret: ReturnPurchaseOrder) => {
    const doc = new jsPDF();
    if (settings.logoUrl) { try { doc.addImage(settings.logoUrl, 14, 10, 20, 20); } catch (e) {} }
    doc.setFontSize(16); doc.text(settings.storeName, 40, 18);
    doc.setFontSize(10); doc.text(settings.storeAddress, 40, 24);
    doc.line(14, 35, 196, 35);
    
    doc.setFontSize(18); doc.text("SUPPLIER RETURN NOTE", 14, 48);
    doc.setFontSize(10); doc.text(`Return ID: ${ret.id}`, 140, 48);
    doc.text(`Date: ${new Date(ret.date).toLocaleDateString()}`, 140, 54);
    
    doc.setFillColor(245, 245, 247); doc.rect(14, 60, 80, 25, 'F');
    doc.text("RETURN TO:", 18, 66);
    doc.text(ret.supplierName, 18, 72);
    doc.text(`Ref PO: #${ret.purchaseOrderId}`, 18, 78);

    const tableData = ret.items.map(i => [i.productName, i.quantity.toString(), formatPrice(i.unitCost), formatPrice(i.unitCost * i.quantity), i.reason]);
    autoTable(doc, { head: [['Product', 'Qty', 'Cost', 'Total', 'Reason']], body: tableData, startY: 90, theme: 'grid', headStyles: { fillColor: [233, 30, 99] } });
    
    const finalY = (doc as any).lastAutoTable.finalY + 10;
    doc.setFontSize(12); doc.text(`GRAND TOTAL: ${formatPrice(ret.totalAmount)}`, 140, finalY);
    doc.save(`Return_${ret.id}.pdf`);
  };

  return (
    <div id="po-returns-print-area" className="px-3 sm:px-4 md:px-5 py-4 space-y-5 md:space-y-6 w-full">
       <div className="flex flex-col md:flex-row justify-between items-end gap-4 no-print">
        <div>
          <h1 className="text-4xl font-bold text-gray-900 dark:text-white tracking-tight">{t('PO Returns')}</h1>
          <p className="text-gray-500 dark:text-gray-400 mt-2 text-lg">{t('Process supplier returns')}</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-4 items-center">
            <div className="flex space-x-2">
                <button onClick={() => window.print()} className="p-3 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-600 dark:text-gray-300 rounded-xl hover:bg-gray-50 dark:hover:bg-slate-700 shadow-sm transition-colors"><Printer className="w-5 h-5" /></button>
                <button onClick={handleExportPDF} className="flex items-center space-x-2 px-4 py-3 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-600 dark:text-gray-300 rounded-xl hover:bg-red-50 dark:hover:bg-red-900/30 hover:text-red-600 dark:hover:text-red-400 shadow-sm transition-colors"><FileText className="w-5 h-5" /><span className="font-semibold text-sm">PDF</span></button>
            </div>
            <button onClick={() => setIsModalOpen(true)} className="ios-btn bg-[#E91E63] hover:bg-pink-600 text-white px-5 py-2.5 rounded-full font-semibold flex items-center space-x-2 shadow-lg shadow-pink-500/20"><Plus className="w-5 h-5" /><span>{t('New Return')}</span></button>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] overflow-hidden border border-gray-100 dark:border-slate-700">
         <div className="p-4 border-b border-gray-100 dark:border-slate-700 flex flex-col xl:flex-row items-center gap-4 bg-gray-50/50 dark:bg-slate-800/50 backdrop-blur-xl no-print">
             <div className="relative flex-1 max-w-md w-full">
                <Search className="absolute left-3 top-2.5 w-5 h-5 text-gray-400" />
                <input type="text" placeholder="Search Return ID, PO ID or Supplier..." className="w-full pl-10 pr-4 py-2.5 bg-[#E3E3E8] dark:bg-slate-700 border-none rounded-xl text-gray-900 dark:text-white placeholder-gray-500 focus:bg-white dark:focus:bg-slate-600 focus:ring-2 focus:ring-[#E91E63] outline-none transition-all" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto">
                
                <div className="relative group w-full sm:w-auto">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400"><List className="w-4 h-4" /></div>
                    <select value={itemsPerPage} onChange={(e) => setItemsPerPage(e.target.value === 'all' ? 'all' : Number(e.target.value))} className="appearance-none bg-white dark:bg-slate-700 border border-gray-200 dark:border-slate-600 text-gray-700 dark:text-white text-sm font-semibold rounded-xl pl-9 pr-8 py-2.5 outline-none focus:bg-gray-100 dark:focus:bg-slate-600 transition-all cursor-pointer min-w-[120px]">
                        <option value={10}>10 items</option><option value={20}>20 items</option><option value={30}>30 items</option><option value="all">All items</option>
                    </select>
                    <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                <div className="hidden lg:flex items-center text-gray-400 px-1"><Filter className="w-4 h-4" /></div>

                {/* Category Filter */}
                <div className="relative group w-full sm:w-auto">
                    <select 
                        value={selectedCategory} 
                        onChange={(e) => {setSelectedCategory(e.target.value); setSelectedProduct('all')}} 
                        className="w-full sm:w-auto appearance-none bg-white dark:bg-slate-700 border border-gray-200 dark:border-slate-600 text-gray-700 dark:text-white text-sm font-semibold rounded-xl pl-4 pr-8 py-2.5 outline-none focus:bg-gray-100 dark:focus:bg-slate-600 transition-all cursor-pointer min-w-[140px]"
                    >
                        <option value="all">All Categories</option>
                        {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                {/* Searchable Product Filter */}
                <div className="relative w-full sm:w-auto" ref={productFilterRef}>
                    {selectedProduct === 'all' ? (
                        <button
                            type="button"
                            onClick={() => setIsProductFilterOpen(!isProductFilterOpen)}
                            className="w-full sm:w-auto appearance-none bg-white dark:bg-slate-700 border border-gray-200 dark:border-slate-600 hover:border-pink-400 dark:hover:border-pink-500 text-gray-700 dark:text-white text-sm font-semibold rounded-xl px-3.5 py-2.5 outline-none flex items-center justify-between transition-all cursor-pointer min-w-[140px]"
                            title={isSw ? 'Chuja kwa bidhaa' : 'Filter by product'}
                        >
                            <div className="flex items-center space-x-2 truncate">
                                <Package className="w-4 h-4 text-pink-500 shrink-0" />
                                <span className="truncate">{isSw ? 'Bidhaa Zote' : 'All Products'}</span>
                            </div>
                            <ChevronDown className={`w-4 h-4 text-gray-400 shrink-0 ml-1.5 transition-transform ${isProductFilterOpen ? 'rotate-180 text-pink-500' : ''}`} />
                        </button>
                    ) : (
                        <div className="w-full sm:w-auto bg-pink-50 dark:bg-pink-950/40 border border-pink-200 dark:border-pink-800 text-pink-900 dark:text-pink-200 text-sm font-bold rounded-xl px-3 py-1.5 flex items-center justify-between min-w-[140px] max-w-[220px]">
                            <button
                                type="button"
                                onClick={() => setIsProductFilterOpen(!isProductFilterOpen)}
                                className="flex items-center space-x-2 truncate flex-1 text-left min-w-0 mr-1 cursor-pointer"
                                title={selectedProductObj?.name}
                            >
                                <Package className="w-4 h-4 text-pink-600 dark:text-pink-400 shrink-0" />
                                <span className="truncate text-xs font-bold">{selectedProductObj?.name || 'Selected'}</span>
                            </button>
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedProduct('all');
                                }}
                                className="w-5 h-5 rounded-full flex items-center justify-center text-pink-500 hover:text-red-600 hover:bg-pink-100 dark:hover:bg-pink-900/60 transition-colors shrink-0"
                                title={isSw ? 'Ondoa chujio' : 'Clear product filter'}
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    )}

                    {/* Popover Menu with internal Product Search */}
                    {isProductFilterOpen && (
                        <div className="absolute right-0 sm:right-0 mt-2 w-72 sm:w-84 bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-gray-200 dark:border-slate-700 z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                            {/* Internal Search bar */}
                            <div className="p-2.5 border-b border-gray-100 dark:border-slate-700 bg-gray-50/80 dark:bg-slate-800/90">
                                <div className="relative">
                                    <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                    <input
                                        ref={productFilterSearchInputRef}
                                        type="text"
                                        placeholder={isSw ? "Tafuta bidhaa, SKU..." : "Search product, SKU..."}
                                        value={productFilterSearch}
                                        onChange={(e) => setProductFilterSearch(e.target.value)}
                                        className="w-full pl-9 pr-8 py-2 bg-white dark:bg-slate-700 border border-gray-200 dark:border-slate-600 rounded-xl text-xs font-semibold text-gray-900 dark:text-white placeholder-gray-400 focus:ring-2 focus:ring-pink-500 outline-none transition-all"
                                    />
                                    {productFilterSearch && (
                                        <button
                                            type="button"
                                            onClick={() => setProductFilterSearch('')}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                                        >
                                            <X className="w-3.5 h-3.5" />
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Product items list */}
                            <div className="max-h-60 overflow-y-auto custom-cart-scrollbar p-1.5 space-y-1">
                                {/* Option: All Products */}
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSelectedProduct('all');
                                        setIsProductFilterOpen(false);
                                    }}
                                    className={`w-full flex items-center justify-between p-2.5 rounded-xl text-left transition-colors text-xs font-bold ${
                                        selectedProduct === 'all'
                                            ? 'bg-pink-50 dark:bg-pink-900/30 text-pink-600 dark:text-pink-400 border border-pink-200 dark:border-pink-800'
                                            : 'text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700/60 border border-transparent'
                                    }`}
                                >
                                    <div className="flex items-center space-x-2">
                                        <div className="w-7 h-7 rounded-lg bg-gray-100 dark:bg-slate-700 flex items-center justify-center text-gray-500 dark:text-gray-400 shrink-0">
                                            <Package className="w-4 h-4" />
                                        </div>
                                        <div>
                                            <p className="font-bold">{isSw ? 'Bidhaa Zote (Onyesha zote)' : 'All Products (Show all)'}</p>
                                            <p className="text-[10px] text-gray-400 font-medium">{availableProducts.length} {isSw ? 'bidhaa jumla' : 'total products'}</p>
                                        </div>
                                    </div>
                                    {selectedProduct === 'all' && <Check className="w-4 h-4 text-pink-600 dark:text-pink-400 shrink-0" />}
                                </button>

                                {dropdownFilteredProducts.length === 0 ? (
                                    <div className="p-5 text-center text-xs text-gray-400">
                                        <Package className="w-7 h-7 mx-auto mb-1 text-gray-300 dark:text-slate-600 opacity-60" />
                                        <p className="font-medium">{isSw ? 'Hakuna bidhaa inayolingana' : 'No matching products'}</p>
                                        {productFilterSearch && <p className="text-[10px] text-gray-500 font-mono mt-0.5">"{productFilterSearch}"</p>}
                                    </div>
                                ) : (
                                    dropdownFilteredProducts.map((p) => {
                                        const isSelected = selectedProduct === p.id;
                                        const catName = categories.find(c => c.id === p.categoryId)?.name || '';

                                        return (
                                            <button
                                                key={p.id}
                                                type="button"
                                                onClick={() => {
                                                    setSelectedProduct(p.id);
                                                    setIsProductFilterOpen(false);
                                                }}
                                                className={`w-full flex items-center justify-between p-2 rounded-xl text-left transition-colors ${
                                                    isSelected
                                                        ? 'bg-pink-50 dark:bg-pink-900/30 border border-pink-200 dark:border-pink-800'
                                                        : 'hover:bg-gray-50 dark:hover:bg-slate-700/60 border border-transparent'
                                                }`}
                                            >
                                                <div className="flex items-center space-x-2.5 min-w-0 mr-2">
                                                    <div className="w-8 h-8 rounded-lg overflow-hidden bg-gray-100 dark:bg-slate-700 shrink-0 flex items-center justify-center border border-gray-200 dark:border-slate-600">
                                                        {p.imageUrl ? (
                                                            <img src={p.imageUrl} alt={p.name} className="w-full h-full object-cover" />
                                                        ) : (
                                                            <Package className="w-4 h-4 text-gray-400" />
                                                        )}
                                                    </div>
                                                    <div className="min-w-0 flex-1">
                                                        <p className="text-xs font-bold text-gray-900 dark:text-white truncate">{p.name}</p>
                                                        <div className="flex items-center space-x-1.5 text-[10px] text-gray-500 dark:text-gray-400 mt-0.5">
                                                            <span className="font-mono">{p.sku}</span>
                                                            {catName && <span>• {catName}</span>}
                                                            <span>• {isSw ? 'Bei' : 'Cost'}: {formatPrice(p.buyingPrice || 0)}</span>
                                                        </div>
                                                    </div>
                                                </div>

                                                {isSelected && <Check className="w-4 h-4 text-pink-600 dark:text-pink-400 ml-1 shrink-0" />}
                                            </button>
                                        );
                                    })
                                )}
                            </div>

                            {/* Dropdown Footer */}
                            <div className="p-2 border-t border-gray-100 dark:border-slate-700 bg-gray-50/60 dark:bg-slate-800 text-[10px] text-gray-500 dark:text-gray-400 flex justify-between items-center px-3">
                                <span>{isSw ? `Inaonyesha ${dropdownFilteredProducts.length} kati ya ${availableProducts.length}` : `Showing ${dropdownFilteredProducts.length} of ${availableProducts.length}`}</span>
                                {selectedProduct !== 'all' && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSelectedProduct('all');
                                            setIsProductFilterOpen(false);
                                        }}
                                        className="text-red-500 hover:underline font-bold"
                                    >
                                        {isSw ? 'Ondoa Chujio' : 'Clear Filter'}
                                    </button>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                <div className="flex items-center space-x-2 w-full sm:w-auto">
                    <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="px-3 py-2.5 bg-white dark:bg-slate-700 rounded-xl border border-gray-200 dark:border-slate-600 text-sm font-semibold text-gray-900 dark:text-white outline-none w-full" /><span className="text-gray-400">-</span>
                    <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="px-3 py-2.5 bg-white dark:bg-slate-700 rounded-xl border border-gray-200 dark:border-slate-600 text-sm font-semibold text-gray-900 dark:text-white outline-none w-full" />
                </div>
            </div>
         </div>

         <div className="overflow-x-auto">
             <table className="w-full text-left text-sm">
                 <thead className="bg-gray-50/80 dark:bg-slate-700/50 text-gray-500 dark:text-gray-400 font-semibold text-xs uppercase tracking-wider border-b border-gray-100 dark:border-slate-700">
                     <tr>
                         <th className="px-6 py-4 pl-8">Date</th>
                         <th className="px-6 py-4">Return ID</th>
                         <th className="px-6 py-4">Original PO</th>
                         <th className="px-6 py-4">Supplier</th>
                         <th className="px-6 py-4">Status</th>
                         <th className="px-6 py-4">Items Returned</th>
                         <th className="px-6 py-4 text-right pr-8">Total Value</th>
                         <th className="px-6 py-4 text-center no-print">Actions</th>
                     </tr>
                 </thead>
                 <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
                     {displayReturns.map(ret => {
                         // Calculate Reason Summary
                         const uniqueReasons = Array.from(new Set(ret.items.map(i => i.reason)));
                         const reasonSummary = uniqueReasons.length > 1 ? 'Multiple Reasons' : uniqueReasons[0] || '-';

                         return (
                         <tr key={ret.id} className="hover:bg-gray-50/50 dark:hover:bg-slate-700/30 transition-colors group">
                             <td className="px-6 py-4 pl-8 text-gray-600 dark:text-gray-400 font-medium">{new Date(ret.date).toLocaleDateString()}</td>
                             <td className="px-6 py-4 text-gray-900 dark:text-white font-bold font-mono">#{ret.id}</td>
                             <td className="px-6 py-4 text-gray-500 dark:text-gray-400 font-mono">#{ret.purchaseOrderId}</td>
                             <td className="px-6 py-4 font-bold text-gray-900 dark:text-white">{ret.supplierName}</td>
                             <td className="px-6 py-4">
                                <span className={`inline-flex items-center px-2 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wide 
                                    ${ret.status === 'REFUNDED' ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400' : 'bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-400'}`}>
                                    {ret.status === 'REFUNDED' ? 'Money Received' : 'Pending Money'}
                                </span>
                             </td>
                             <td className="px-6 py-4">
                                 <div className="flex flex-col space-y-1">
                                     {ret.items.map((item, i) => (
                                         <div key={i} className="text-xs text-gray-600 dark:text-gray-400"><span className="font-bold text-gray-900 dark:text-white">{item.quantity}x</span> {item.productName}</div>
                                     ))}
                                 </div>
                             </td>
                             <td className="px-6 py-4 text-right font-bold text-gray-900 dark:text-white pr-8">{formatPrice(ret.totalAmount)}</td>
                             <td className="px-6 py-4 text-center no-print">
                                 <div className="flex items-center justify-center space-x-1">
                                     {ret.status === 'PENDING' && (
                                         <button onClick={() => handleConfirmRefund(ret.id)} className="p-2 text-green-600 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-900/30 rounded-full transition-colors" title="Confirm Money Received">
                                             <Check className="w-4 h-4" />
                                         </button>
                                     )}
                                     <button onClick={() => setViewingReturn(ret)} className="p-2 text-gray-400 dark:text-gray-500 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-full transition-colors" title="View/Print Return Note"><Printer className="w-4 h-4" /></button>
                                     <button onClick={() => handleEmailReturn(ret)} className="p-2 text-gray-400 dark:text-gray-500 hover:text-purple-600 dark:hover:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-900/30 rounded-full transition-colors" title="Email Supplier"><Mail className="w-4 h-4" /></button>
                                     <button onClick={() => handleDelete(ret.id)} className="p-2 text-gray-400 dark:text-gray-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-full transition-colors" title="Delete Record"><Trash2 className="w-4 h-4" /></button>
                                 </div>
                             </td>
                         </tr>
                     )})}
                     {filteredReturns.length === 0 && (
                         <tr><td colSpan={8} className="p-16 text-center text-gray-400 dark:text-slate-600"><PackageOpen className="w-12 h-12 mx-auto mb-4 text-gray-200 dark:text-slate-700" />No returns found.</td></tr>
                     )}
                 </tbody>
             </table>
         </div>
         {/* Pagination Footer */}
         {itemsPerPage !== 'all' && filteredReturns.length > 0 && (
            <div className="flex justify-between items-center px-6 py-4 border-t border-gray-100 dark:border-slate-700 bg-gray-50/50 dark:bg-slate-800/50 no-print">
                <span className="text-xs text-gray-500 dark:text-gray-400 font-medium">
                    Showing {startIndex + 1} to {Math.min(startIndex + itemsPerPage, filteredReturns.length)} of {filteredReturns.length} entries
                </span>
                <div className="flex items-center space-x-2">
                    <button 
                        onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                        disabled={currentPage === 1}
                        className="p-2 rounded-lg hover:bg-white dark:hover:bg-slate-700 disabled:opacity-30 disabled:hover:bg-transparent transition-colors text-gray-600 dark:text-gray-400"
                    >
                        <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="text-xs font-bold text-gray-700 dark:text-gray-200 bg-white dark:bg-slate-700 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-slate-600 shadow-sm">
                        Page {currentPage} of {totalPages}
                    </span>
                    <button 
                        onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                        disabled={currentPage === totalPages}
                        className="p-2 rounded-lg hover:bg-white dark:hover:bg-slate-700 disabled:opacity-30 disabled:hover:bg-transparent transition-colors text-gray-600 dark:text-gray-400"
                    >
                        <ChevronRight className="w-4 h-4" />
                    </button>
                </div>
            </div>
        )}
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4 animate-in fade-in duration-200">
           <div className="bg-white dark:bg-slate-900 rounded-[2rem] w-full max-w-2xl shadow-2xl scale-100 zoom-in-95 duration-200 flex flex-col max-h-[90vh]">
               <div className="px-8 py-6 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center bg-white dark:bg-slate-800/50">
                   <h2 className="text-2xl font-bold text-gray-900 dark:text-white">Process Supplier Return</h2>
                   <button onClick={closeModal} className="w-8 h-8 flex items-center justify-center bg-gray-100 dark:bg-slate-700 rounded-full text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors"><X className="w-5 h-5" /></button>
               </div>
               <div className="p-8 overflow-y-auto">
                   {!foundPO ? (
                       <div className="flex gap-4">
                           <input className="flex-1 bg-gray-50 dark:bg-slate-800 border-none rounded-xl px-4 py-3 focus:ring-2 focus:ring-[#E91E63] outline-none text-gray-900 dark:text-white" placeholder="Enter Received PO ID (e.g. PO-1234)" value={searchPoId} onChange={(e) => setSearchPoId(e.target.value)} />
                           <button onClick={handleSearchPO} className="px-6 py-3 bg-gray-900 dark:bg-white text-white dark:text-gray-900 font-bold rounded-xl hover:bg-black dark:hover:bg-gray-200 transition-colors">Find PO</button>
                       </div>
                   ) : (
                       <form onSubmit={handleSubmit} className="space-y-6">
                           <div className="bg-gray-50 dark:bg-slate-800 p-4 rounded-xl border border-gray-100 dark:border-slate-700 flex justify-between items-center">
                               <div><p className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase">PO Found</p><p className="font-bold text-gray-900 dark:text-white">#{foundPO.id} - {foundPO.supplierName}</p></div>
                               <button type="button" onClick={() => setFoundPO(null)} className="text-sm text-blue-600 dark:text-blue-400 hover:underline">Change</button>
                           </div>
                           <div className="space-y-3">
                               <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-4">Items to Return (Inventory stock will be deducted)</label>
                               {foundPO.items.map((item: any, idx: number) => (
                                   <div key={idx} className={`p-4 rounded-xl border transition-all ${selectedItems[item.productId] ? 'border-[#E91E63] bg-pink-50 dark:bg-pink-900/10' : 'border-gray-100 dark:border-slate-700 bg-white dark:bg-slate-800'}`}>
                                       <div className="flex justify-between items-center">
                                           <div><p className="font-bold text-gray-900 dark:text-white">{item.productName}</p><p className="text-xs text-gray-500 dark:text-gray-400">Ordered: {item.quantity} @ {formatPrice(item.unitCost)}</p></div>
                                           <div className="flex items-center space-x-2">
                                               <span className="text-sm font-medium text-gray-600 dark:text-gray-400">Qty:</span>
                                               <input type="number" min="0" max={item.quantity} className="w-16 p-1 border border-gray-300 dark:border-slate-600 rounded bg-transparent text-gray-900 dark:text-white text-center outline-none focus:border-[#E91E63]" value={selectedItems[item.productId] || 0} onChange={(e) => handleQuantityChange(item.productId, parseInt(e.target.value) || 0, item.quantity)} />
                                           </div>
                                       </div>
                                       {selectedItems[item.productId] > 0 && (
                                           <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-4"><div><label className="block text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase mb-1">Return Unit Price / Cost</label><input type="number" min="0" className="w-full text-sm bg-white dark:bg-slate-700 border border-gray-200 dark:border-slate-600 rounded-lg p-2 outline-none text-gray-900 dark:text-white focus:ring-2 focus:ring-[#E91E63]" placeholder="Return Unit Cost" value={returnCosts[item.productId] !== undefined ? returnCosts[item.productId] : item.unitCost} onChange={(e) => { const val = parseFloat(e.target.value) || 0; setReturnCosts(prev => ({ ...prev, [item.productId]: val })); }} /></div><div><label className="block text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase mb-1">Reason for Return</label>
                                               <input type="text" className="w-full text-sm bg-white dark:bg-slate-700 border border-gray-200 dark:border-slate-600 rounded-lg p-2 outline-none text-gray-900 dark:text-white focus:ring-2 focus:ring-[#E91E63]" placeholder="e.g. Damaged, Wrong Item..." value={itemReasons[item.productId] || ''} onChange={(e) => setItemReasons(prev => ({ ...prev, [item.productId]: e.target.value }))} /></div>
                                           </div>
                                       )}
                                   </div>
                               ))}
                           </div>
                           <div className="bg-blue-50 dark:bg-blue-900/20 p-4 rounded-xl text-blue-800 dark:text-blue-300 text-sm flex items-start space-x-3 border border-blue-100 dark:border-blue-900/30">
                               <Info className="w-5 h-5 shrink-0 mt-0.5" />
                               <p>Financial balance will only be updated after you confirm receipt of funds from the supplier in the main list.</p>
                           </div>
                           <div className="flex justify-end space-x-3 pt-4 border-t border-gray-100 dark:border-slate-800">
                               <button type="button" onClick={closeModal} className="px-6 py-3 hover:bg-gray-100 dark:hover:bg-slate-700 text-gray-600 dark:text-gray-400 font-medium rounded-xl">Cancel</button>
                                {/* Live Return Total display */}
                                {Object.keys(selectedItems).length > 0 && (
                                    <div className="absolute left-8 bottom-4 flex items-center space-x-2 font-bold">
                                        <span className="text-gray-500 dark:text-gray-400 text-xs uppercase">
                                            {settings.language === 'sw' ? 'Jumla' : 'Live Total'}:
                                        </span>
                                        <span className="text-sm text-[#E91E63] dark:text-pink-400 font-mono">
                                            {formatPrice(Object.entries(selectedItems).reduce((sum, [pId, qty]) => {
                                                const originalItem = foundPO.items.find((i: any) => i.productId === pId);
                                                const cst = Number(returnCosts[pId] !== undefined ? returnCosts[pId] : (originalItem?.unitCost || 0));
                                                return sum + (cst * Number(qty));
                                            }, 0))}
                                        </span>
                                    </div>
                                )}
                               <button type="submit" disabled={Object.keys(selectedItems).length === 0} className="px-6 py-3 bg-[#E91E63] hover:bg-pink-600 text-white font-bold rounded-xl shadow-lg shadow-pink-500/20 disabled:opacity-50">Confirm Return</button>
                           </div>
                       </form>
                   )}
               </div>
           </div>
        </div>
      )}

      {/* Viewing Return Modal */}
      {viewingReturn && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-md p-4 no-print">
              <div className="bg-white dark:bg-slate-900 rounded-[2rem] w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
                  <div className="p-4 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center bg-gray-50 dark:bg-slate-800/50">
                      <h2 className="text-lg font-bold text-gray-900 dark:text-white">Return Note Preview</h2>
                      <div className="flex items-center space-x-2">
                        <button 
                            onClick={() => handleEmailReturn(viewingReturn)} 
                            disabled={isEmailSending}
                            className="p-2 bg-white dark:bg-slate-800 rounded-full shadow-sm text-gray-500 dark:text-gray-400 hover:text-purple-600 dark:hover:text-purple-400 border border-gray-100 dark:border-slate-700 disabled:opacity-50" 
                            title="Email Supplier"
                        >
                            {isEmailSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                        </button>
                        <button onClick={() => setViewingReturn(null)} className="w-8 h-8 flex items-center justify-center bg-gray-100 dark:bg-slate-700 rounded-full hover:bg-gray-200 dark:hover:bg-slate-600 text-gray-600 dark:text-gray-300"><X className="w-5 h-5" /></button>
                      </div>
                  </div>
                  
                  <div className="overflow-y-auto p-8 bg-gray-100/50 dark:bg-slate-950/50 flex-1 flex justify-center">
                       <div id="return-note-view" className="bg-white shadow-sm border border-gray-200 p-8 w-full max-w-[500px]">
                            <div className="text-center mb-6 border-b border-gray-100 pb-4">
                                {settings.logoUrl && <img src={settings.logoUrl} alt="Logo" className="h-10 mx-auto mb-2 object-contain" />}
                                <h2 className="text-xl font-bold text-gray-900 uppercase tracking-wider">{settings.storeName}</h2>
                                <p className="text-xs text-gray-500 mt-1">{settings.storeAddress}</p>
                            </div>
                            <h3 className="text-center font-bold text-lg mb-4 border border-black inline-block px-4 py-1 mx-auto w-fit uppercase">Purchase Return Note</h3>
                            <div className="mb-4 text-xs text-gray-600 space-y-1">
                                <div className="flex justify-between"><span>Return ID:</span> <span className="font-bold">#{viewingReturn.id}</span></div>
                                <div className="flex justify-between"><span>Date:</span> <span>{new Date(viewingReturn.date).toLocaleDateString()}</span></div>
                                <div className="flex justify-between"><span>Supplier:</span> <span>{viewingReturn.supplierName}</span></div>
                                <div className="flex justify-between"><span>Ref PO:</span> <span className="font-mono">#{viewingReturn.purchaseOrderId}</span></div>
                                <div className="flex justify-between"><span>Processed By:</span> <span>{viewingReturn.processedBy}</span></div>
                            </div>
                            <div className="border-t border-b border-dashed border-gray-300 py-2 mb-4">
                                <table className="w-full text-xs text-slate-900">
                                    <thead>
                                        <tr className="text-left text-gray-500 border-b border-dashed border-gray-300">
                                            <th className="py-2 font-semibold">Item</th>
                                            <th className="py-2 text-center font-semibold w-12">Qty</th>
                                            <th className="py-2 font-semibold">Reason</th>
                                            <th className="py-2 text-right font-semibold w-16">Total</th>
                                        </tr>
                                    </thead>
                                    <tbody className="text-gray-800">
                                        {viewingReturn.items.map((item, idx) => (
                                            <tr key={idx}>
                                                <td className="py-1 pr-1 font-medium">{item.productName}</td>
                                                <td className="py-1 text-center">{item.quantity}</td>
                                                <td className="py-1 text-xs italic text-gray-500">{item.reason}</td>
                                                <td className="py-1 text-right font-bold">{formatPrice(item.unitCost * item.quantity)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                            <div className="flex justify-between font-bold text-sm text-slate-900"><span>TOTAL RETURN VALUE</span><span>{formatPrice(viewingReturn.totalAmount)}</span></div>
                       </div>
                  </div>
                  <div className="p-6 bg-white dark:bg-slate-900 border-t border-gray-100 dark:border-slate-800 flex space-x-3 no-print">
                      <button onClick={() => setViewingReturn(null)} className="flex-1 py-3 text-gray-600 dark:text-gray-300 font-bold bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 rounded-xl transition-colors">Close</button>
                      <button onClick={() => handlePrintIndividual(viewingReturn)} className="flex-1 py-3 bg-gray-900 dark:bg-white text-white dark:text-gray-900 font-bold rounded-xl hover:bg-black dark:hover:bg-gray-100 transition-colors flex items-center justify-center space-x-2 shadow-lg"><Printer className="w-4 h-4" /><span>Print Note</span></button>
                  </div>
              </div>
          </div>
      )}
    </div>
  );
};

export default ReturnPurchaseOrders;