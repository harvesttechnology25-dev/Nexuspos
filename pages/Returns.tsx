
import React, { useState, useMemo, useEffect } from 'react';
import { useStore } from '../context/StoreContext';
import { Return, ReturnItem } from '../types';
import { RotateCcw, Search, Plus, X, AlertCircle, CheckCircle, Edit, Trash2, Filter, ChevronDown, Printer, FileText, Scissors, FileSpreadsheet, List, ChevronLeft, ChevronRight } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';

const Returns: React.FC = () => {
  const { returns, sales, products, categories, customers, processReturn, updateReturn, deleteReturn, formatPrice, user, settings, getLocalDate, t, showConfirm, showAlert } = useStore();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  
  // Filters
  const today = new Date();
  const [startDate, setStartDate] = useState(getLocalDate(today));
  const [endDate, setEndDate] = useState(getLocalDate(today));
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedProduct, setSelectedProduct] = useState('all');
  const [selectedCondition, setSelectedCondition] = useState('all');
  
  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState<number | 'all'>(20);

  // Create/Edit Return State
  const [editingReturn, setEditingReturn] = useState<Return | null>(null);
  const [searchSaleId, setSearchSaleId] = useState('');
  // We'll store the full Sale object here when found
  const [foundSale, setFoundSale] = useState<any | null>(null);
  
  const [selectedItems, setSelectedItems] = useState<Record<string, number>>({}); // productId -> qty
  const [itemReasons, setItemReasons] = useState<Record<string, string>>({}); // Selected reason from dropdown
  const [customInputs, setCustomInputs] = useState<Record<string, string>>({}); // Custom reason text
  const [itemConditions, setItemConditions] = useState<Record<string, 'SELLABLE' | 'UNSELLABLE'>>({});
  
  // Printing State
  const [printingReturn, setPrintingReturn] = useState<Return | null>(null);

  // Derived Data for Dropdowns
  const availableProducts = useMemo(() => {
      if (selectedCategory === 'all') return products;
      return products.filter(p => p.categoryId === selectedCategory);
  }, [products, selectedCategory]);

  // Reset pagination on filter change
  useEffect(() => {
      setCurrentPage(1);
  }, [startDate, endDate, searchTerm, selectedCategory, selectedProduct, selectedCondition, itemsPerPage]);

  const filteredReturns = useMemo(() => {
      return returns.filter(r => {
          // Convert UTC return timestamp to proper comparison string using helper
          const rDate = new Date(r.date);
          const returnDateStr = getLocalDate(rDate);
          const isDateMatch = returnDateStr >= startDate && returnDateStr <= endDate;
          
          const isSearchMatch = r.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
                                r.saleId.toLowerCase().includes(searchTerm.toLowerCase());

          // Check if ANY item in the return matches the selected category/product/condition
          const hasMatchingItem = r.items.some(item => {
              const product = products.find(p => p.id === item.productId);
              
              const isCategoryMatch = selectedCategory === 'all' || product?.categoryId === selectedCategory;
              const isProductMatch = selectedProduct === 'all' || item.productId === selectedProduct;
              const isConditionMatch = selectedCondition === 'all' || item.condition === selectedCondition;

              return isCategoryMatch && isProductMatch && isConditionMatch;
          });

          return isDateMatch && isSearchMatch && hasMatchingItem;
      }).sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [returns, startDate, endDate, searchTerm, selectedCategory, selectedProduct, selectedCondition, products, getLocalDate]);

  // Pagination Calculation
  const totalPages = itemsPerPage === 'all' ? 1 : Math.ceil(filteredReturns.length / itemsPerPage);
  const startIndex = itemsPerPage === 'all' ? 0 : (currentPage - 1) * itemsPerPage;
  const displayReturns = itemsPerPage === 'all' ? filteredReturns : filteredReturns.slice(startIndex, startIndex + itemsPerPage);

  const handleSearchSale = () => {
      const sale = sales.find(s => s.id.toLowerCase() === searchSaleId.toLowerCase() || s.id.toLowerCase().includes(searchSaleId.toLowerCase()));
      if (sale) {
          setFoundSale(sale);
          // Only reset if we are NOT editing, or if searching a different sale while editing
          if (!editingReturn || editingReturn.saleId !== sale.id) {
              setSelectedItems({});
              setItemReasons({});
              setCustomInputs({});
              setItemConditions({});
          }
      } else {
          showAlert(
              settings.language === 'sw' ? 'Hakuna Mauzo' : 'Sale Not Found',
              settings.language === 'sw' ? 'Mauzo hayajapatikana.' : 'Sale not found'
          );
          setFoundSale(null);
      }
  };

  const handleEdit = (returnItem: Return) => {
      setEditingReturn(returnItem);
      setSearchSaleId(returnItem.saleId);
      
      const sale = sales.find(s => s.id === returnItem.saleId);
      setFoundSale(sale || null);
      
      // Populate state
      const newSelectedItems: Record<string, number> = {};
      const newItemReasons: Record<string, string> = {};
      const newCustomInputs: Record<string, string> = {};
      const newItemConditions: Record<string, 'SELLABLE' | 'UNSELLABLE'> = {};
      
      returnItem.items.forEach(item => {
          newSelectedItems[item.productId] = item.quantity;
          newItemConditions[item.productId] = item.condition;
          
          // Determine if standard reason or custom
          const standardReasons = ['DAMAGED', 'EXPIRED', 'WRONG_ITEM', 'CHANGE_OF_MIND'];
          if (standardReasons.includes(item.reason)) {
               newItemReasons[item.productId] = item.reason;
          } else {
               newItemReasons[item.productId] = 'OTHER';
               newCustomInputs[item.productId] = item.reason;
          }
      });
      
      setSelectedItems(newSelectedItems);
      setItemReasons(newItemReasons);
      setCustomInputs(newCustomInputs);
      setItemConditions(newItemConditions);
      
      setIsModalOpen(true);
  };

  const handleDelete = (id: string) => {
      const title = settings.language === 'sw' ? 'Futa Marejesho' : 'Delete Return';
      const msg = settings.language === 'sw'
          ? 'Je, una uhakika unataka kufuta marejesho haya? Hii itafuta makadirio na kurudisha stoo kama ilivyokuwa.'
          : 'Are you sure you want to delete this return? This will revert inventory adjustments and refund records.';
      showConfirm(title, msg, () => {
          deleteReturn(id);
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
      
      // Default reason and condition if not set
      if (qty > 0 && !itemReasons[productId]) {
          setItemReasons(prev => ({ ...prev, [productId]: 'DAMAGED' }));
          setItemConditions(prev => ({ ...prev, [productId]: 'UNSELLABLE' }));
      }
  };

  const handleReasonChange = (productId: string, reason: string) => {
      setItemReasons(prev => ({ ...prev, [productId]: reason }));
      
      // Auto-set condition based on standard reasons, but allow user override later
      let condition: 'SELLABLE' | 'UNSELLABLE' = 'SELLABLE';
      if (reason === 'DAMAGED' || reason === 'EXPIRED') {
          condition = 'UNSELLABLE';
      }
      // If Custom (OTHER), we default to UNSELLABLE for safety, but user can toggle
      if (reason === 'OTHER') {
          condition = 'UNSELLABLE'; 
      }
      
      setItemConditions(prev => ({ ...prev, [productId]: condition }));
  };

  const toggleCondition = (productId: string) => {
      setItemConditions(prev => ({
          ...prev,
          [productId]: prev[productId] === 'SELLABLE' ? 'UNSELLABLE' : 'SELLABLE'
      }));
  };

  const handleSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      if (!foundSale) return;

      const itemsToReturn: ReturnItem[] = Object.entries(selectedItems).map(([pId, qty]): ReturnItem => {
          const originalItem = foundSale.items.find((i: any) => i.productId === pId);
          
          // Determine final reason string
          let finalReason = itemReasons[pId] || 'OTHER';
          if (finalReason === 'OTHER') {
              finalReason = customInputs[pId] || 'Custom Reason';
          }

          const condition = itemConditions[pId] || 'UNSELLABLE';

          return {
              productId: pId,
              productName: originalItem?.productName || 'Unknown',
              quantity: Number(qty),
              reason: finalReason,
              condition: condition
          };
      });

      if (itemsToReturn.length === 0) return;

      const totalRefundAmount = itemsToReturn.reduce((sum, item) => {
          const originalItem = foundSale.items.find((i: any) => i.productId === item.productId);
          return sum + ((originalItem?.priceAtSale || 0) * item.quantity);
      }, 0);

      const returnData: Return = {
          id: editingReturn ? editingReturn.id : Math.random().toString(36).substr(2, 5).toUpperCase(),
          saleId: foundSale.id,
          date: editingReturn ? editingReturn.date : new Date().toISOString(),
          items: itemsToReturn,
          totalRefundAmount,
          action: 'REFUND',
          processedBy: user?.name || 'System'
      };

      if (editingReturn) {
          updateReturn(returnData);
      } else {
          processReturn(returnData);
      }
      setIsModalOpen(false);
  };
  
  return (
    <div className="px-3 sm:px-4 md:px-5 py-4 space-y-5 md:space-y-6 w-full">
        <div className="flex justify-between items-end">
            <div>
                <h1 className="text-4xl font-bold text-gray-900 dark:text-white tracking-tight">{t('Returns Management')}</h1>
                <p className="text-gray-500 dark:text-gray-400 mt-2 text-lg">Process customer refunds and manage returned inventory</p>
            </div>
            <button 
                onClick={() => { setEditingReturn(null); setFoundSale(null); setIsModalOpen(true); }}
                className="ios-btn bg-[#FF3B30] hover:bg-red-600 text-white px-5 py-2.5 rounded-full font-semibold flex items-center space-x-2 shadow-lg shadow-red-500/20"
            >
                <Plus className="w-5 h-5" />
                <span>New Return</span>
            </button>
        </div>

        <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] overflow-hidden border border-gray-100 dark:border-slate-700">
             <div className="p-4 border-b border-gray-100 dark:border-slate-700 flex flex-col lg:flex-row items-center gap-4 bg-gray-50/50 dark:bg-slate-800/50 backdrop-blur-xl">
                 <div className="relative flex-1 max-w-md w-full">
                    <Search className="absolute left-3 top-2.5 w-5 h-5 text-gray-400" />
                    <input type="text" placeholder="Search Return ID or Sale ID..." className="w-full pl-10 pr-4 py-2.5 bg-[#E3E3E8] dark:bg-slate-700 border-none rounded-xl text-gray-900 dark:text-white placeholder-gray-500 focus:bg-white dark:focus:bg-slate-600 focus:ring-2 focus:ring-[#FF3B30] outline-none transition-all" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <div className="relative group w-full sm:w-auto">
                        <select value={itemsPerPage} onChange={(e) => setItemsPerPage(e.target.value === 'all' ? 'all' : Number(e.target.value))} className="appearance-none bg-white dark:bg-slate-700 border border-gray-200 dark:border-slate-600 text-gray-700 dark:text-white text-sm font-semibold rounded-xl pl-4 pr-8 py-2.5 outline-none focus:ring-2 focus:ring-[#FF3B30] transition-all cursor-pointer min-w-[120px]">
                            <option value={10}>10 items</option><option value={20}>20 items</option><option value={30}>30 items</option><option value="all">All items</option>
                        </select>
                        <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                </div>
             </div>

             <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                    <thead className="bg-gray-50/80 dark:bg-slate-700/50 text-gray-500 dark:text-gray-400 font-semibold text-xs uppercase tracking-wider border-b border-gray-100 dark:border-slate-700">
                        <tr>
                            <th className="px-6 py-4 pl-8">Date</th>
                            <th className="px-6 py-4">Return ID</th>
                            <th className="px-6 py-4">Sale ID</th>
                            <th className="px-6 py-4">Items Returned</th>
                            <th className="px-6 py-4 text-right">Refund Amount</th>
                            <th className="px-6 py-4 text-center">Actions</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
                        {displayReturns.map(ret => (
                            <tr key={ret.id} className="hover:bg-gray-50/50 dark:hover:bg-slate-700/30 transition-colors group">
                                <td className="px-6 py-4 pl-8 text-gray-600 dark:text-gray-400 font-medium">{new Date(ret.date).toLocaleDateString()}</td>
                                <td className="px-6 py-4 font-bold text-gray-900 dark:text-white font-mono">#{ret.id}</td>
                                <td className="px-6 py-4 text-gray-500 dark:text-gray-400 font-mono">#{ret.saleId}</td>
                                <td className="px-6 py-4">
                                    <div className="flex flex-col gap-1">
                                        {ret.items.map((item, idx) => (
                                            <div key={idx} className="text-xs flex items-center">
                                                <span className="font-bold text-gray-900 dark:text-white mr-1">{item.quantity}x</span>
                                                <span className="text-gray-600 dark:text-gray-400 truncate max-w-[150px]">{item.productName}</span>
                                            </div>
                                        ))}
                                    </div>
                                </td>
                                <td className="px-6 py-4 text-right font-bold text-red-500">{formatPrice(ret.totalRefundAmount)}</td>
                                <td className="px-6 py-4 text-center">
                                    <div className="flex items-center justify-center space-x-2">
                                        <button onClick={() => handleEdit(ret)} className="p-2 text-gray-400 hover:text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-full transition-colors"><Edit className="w-4 h-4" /></button>
                                        <button onClick={() => handleDelete(ret.id)} className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-full transition-colors"><Trash2 className="w-4 h-4" /></button>
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
             </div>
        </div>

        {isModalOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-md p-4">
                <div className="bg-white dark:bg-slate-900 rounded-[2rem] w-full max-w-4xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
                    <div className="p-6 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center bg-gray-50/50 dark:bg-slate-800/50">
                        <h2 className="text-xl font-bold text-gray-900 dark:text-white">{editingReturn ? 'Edit Return' : 'New Return'}</h2>
                        <button onClick={() => setIsModalOpen(false)} className="w-8 h-8 flex items-center justify-center bg-white dark:bg-slate-800 rounded-full text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white shadow-sm"><X className="w-5 h-5"/></button>
                    </div>
                    <div className="p-6 overflow-y-auto">
                        {!foundSale ? (
                            <div className="flex gap-4">
                                <input className="flex-1 bg-gray-50 dark:bg-slate-800 border-none rounded-xl px-4 py-3 focus:ring-2 focus:ring-[#FF3B30] outline-none text-gray-900 dark:text-white" placeholder="Enter Sale ID..." value={searchSaleId} onChange={(e) => setSearchSaleId(e.target.value)} />
                                <button onClick={handleSearchSale} className="px-6 py-3 bg-gray-900 dark:bg-white text-white dark:text-gray-900 font-bold rounded-xl hover:bg-black dark:hover:bg-gray-200 transition-colors">Find Sale</button>
                            </div>
                        ) : (
                            <form onSubmit={handleSubmit} className="space-y-6">
                                <div className="bg-gray-50 dark:bg-slate-800 p-4 rounded-xl flex justify-between items-center border border-gray-100 dark:border-slate-700">
                                    <div><p className="text-xs font-bold text-gray-400 uppercase">Original Sale</p><p className="font-bold text-gray-900 dark:text-white">#{foundSale.id} - {new Date(foundSale.date).toLocaleDateString()}</p></div>
                                    <button type="button" onClick={() => setFoundSale(null)} className="text-sm text-blue-600 dark:text-blue-400 hover:underline">Change Sale</button>
                                </div>
                                <div className="space-y-4">
                                    {foundSale.items.map((item: any, idx: number) => (
                                        <div key={idx} className="p-4 border border-gray-100 dark:border-slate-700 rounded-xl space-y-3">
                                            <div className="flex justify-between items-center">
                                                <div className="font-bold text-gray-900 dark:text-white">{item.productName}</div>
                                                <div className="flex items-center space-x-3">
                                                    <span className="text-xs text-gray-500 dark:text-gray-400">Qty to Return (Max {item.quantity}):</span>
                                                    <input type="number" min="0" max={item.quantity} className="w-16 p-2 bg-gray-50 dark:bg-slate-800 border-none rounded-lg text-center font-bold text-gray-900 dark:text-white" value={selectedItems[item.productId] || 0} onChange={(e) => handleQuantityChange(item.productId, parseInt(e.target.value) || 0, item.quantity)} />
                                                </div>
                                            </div>
                                            {selectedItems[item.productId] > 0 && (
                                                <div className="grid grid-cols-2 gap-4 animate-in slide-in-from-top-2">
                                                    <div>
                                                        <label className="block text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase mb-1">Reason</label>
                                                        <select className="w-full p-2 bg-gray-50 dark:bg-slate-800 border-none rounded-lg text-xs text-gray-900 dark:text-white" value={itemReasons[item.productId] || 'DAMAGED'} onChange={(e) => handleReasonChange(item.productId, e.target.value)}>
                                                            <option value="DAMAGED">Damaged</option>
                                                            <option value="EXPIRED">Expired</option>
                                                            <option value="WRONG_ITEM">Wrong Item</option>
                                                            <option value="CHANGE_OF_MIND">Change of Mind</option>
                                                            <option value="OTHER">Other Reason...</option>
                                                        </select>
                                                    </div>
                                                    <div>
                                                        <label className="block text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase mb-1">Condition (Return to Stock?)</label>
                                                        <button type="button" onClick={() => toggleCondition(item.productId)} className={`w-full p-2 rounded-lg text-xs font-bold transition-all ${itemConditions[item.productId] === 'SELLABLE' ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400' : 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400'}`}>
                                                            {itemConditions[item.productId] === 'SELLABLE' ? 'SELLABLE (Add to Stock)' : 'UNSELLABLE (Waste)'}
                                                        </button>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                                <div className="flex justify-end pt-4 border-t border-gray-100 dark:border-slate-800">
                                    <button type="button" onClick={() => setIsModalOpen(false)} className="px-6 py-3 text-gray-600 dark:text-gray-400 font-bold hover:bg-gray-50 dark:hover:bg-slate-800 rounded-xl mr-2">Cancel</button>
                                    <button type="submit" disabled={Object.keys(selectedItems).length === 0} className="px-8 py-3 bg-[#FF3B30] hover:bg-red-600 text-white font-bold rounded-xl shadow-lg shadow-red-500/20">Process Return</button>
                                </div>
                            </form>
                        )}
                    </div>
                </div>
            </div>
        )}
    </div>
  );
};

export default Returns;
