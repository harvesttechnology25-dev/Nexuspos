import React, { useMemo, useState, useEffect } from 'react';
import { useStore } from '../context/StoreContext';
import { Search, Filter, ChevronDown, Package, History, TrendingUp, AlertCircle, CheckCircle, Clock, ArrowRight, Printer, FileText, FileSpreadsheet, List, ChevronLeft, ChevronRight, Workflow } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';

interface BatchInfo {
    id: string; // PO ID
    date: string;
    productName: string;
    productId: string;
    initialQty: number;
    soldQty: number;
    currentQty: number;
    cost: number;
    status: 'FRESH' | 'DEPLETING' | 'FINISHED';
    depletionPercent: number;
    daysActive: number;
}

const InventoryLifecycle: React.FC = () => {
  const { purchaseOrders, sales, returns, products, formatPrice, settings, t, getLocalDate } = useStore();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  
  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState<number | 'all'>(20);

  // FIFO Calculation Logic
  const lifecycleData = useMemo(() => {
    // 1. Gather all received PO batches
    const batches: BatchInfo[] = [];
    
    purchaseOrders.filter(po => po.status === 'RECEIVED').forEach(po => {
        po.items.forEach(item => {
            // Only track if it was synced to inventory
            if (item.isInventoryUpdated) {
                batches.push({
                    id: po.id,
                    date: po.date,
                    productId: item.productId,
                    productName: item.productName,
                    initialQty: item.quantity,
                    soldQty: 0,
                    currentQty: item.quantity,
                    cost: item.unitCost,
                    status: 'FRESH',
                    depletionPercent: 0,
                    daysActive: 0
                });
            }
        });
    });

    // Sort batches by date ascending for FIFO
    batches.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    // 2. Track total sales per product
    const productSalesMap: Record<string, number> = {};
    sales.filter(s => s.status === 'COMPLETED').forEach(sale => {
        sale.items.forEach(item => {
            productSalesMap[item.productId] = (productSalesMap[item.productId] || 0) + item.quantity;
        });
    });

    // Subtract returns from sales count
    returns.forEach(ret => {
        ret.items.forEach(item => {
            if (productSalesMap[item.productId]) {
                productSalesMap[item.productId] = Math.max(0, productSalesMap[item.productId] - item.quantity);
            }
        });
    });

    // 3. Apply FIFO: Distribute sales across batches
    batches.forEach(batch => {
        const totalToDistribute = productSalesMap[batch.productId] || 0;
        
        if (totalToDistribute <= 0) {
            // No sales yet for this product
            batch.soldQty = 0;
        } else {
            // Calculate how much of this batch was sold
            const usedInPreviousBatches = batches
                .filter(b => b.productId === batch.productId && new Date(b.date).getTime() < new Date(batch.date).getTime())
                .reduce((sum, b) => sum + b.initialQty, 0);

            const remainingSalesForProduct = Math.max(0, totalToDistribute - usedInPreviousBatches);
            
            batch.soldQty = Math.min(batch.initialQty, remainingSalesForProduct);
        }

        batch.currentQty = Math.max(0, batch.initialQty - batch.soldQty);
        batch.depletionPercent = (batch.soldQty / batch.initialQty) * 100;
        
        if (batch.depletionPercent >= 100) batch.status = 'FINISHED';
        else if (batch.depletionPercent > 0) batch.status = 'DEPLETING';
        else batch.status = 'FRESH';

        // Calc aging
        const diffTime = Math.abs(new Date().getTime() - new Date(batch.date).getTime());
        batch.daysActive = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    });

    // Filter by search and status
    return batches.filter(b => {
        const matchesSearch = b.productName.toLowerCase().includes(searchTerm.toLowerCase()) || b.id.toLowerCase().includes(searchTerm.toLowerCase());
        const matchesStatus = statusFilter === 'all' || b.status === statusFilter;
        return matchesSearch && matchesStatus;
    }).sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime()); // Display newest batches first

  }, [purchaseOrders, sales, returns, searchTerm, statusFilter]);

  // Pagination Logic
  const totalPages = itemsPerPage === 'all' ? 1 : Math.ceil(lifecycleData.length / itemsPerPage);
  const startIndex = itemsPerPage === 'all' ? 0 : (currentPage - 1) * itemsPerPage;
  const displayData = itemsPerPage === 'all' ? lifecycleData : lifecycleData.slice(startIndex, startIndex + itemsPerPage);

  useEffect(() => {
      setCurrentPage(1);
  }, [searchTerm, statusFilter, itemsPerPage]);

  const handleExportPDF = () => {
    const doc = new jsPDF();
    if (settings.logoUrl) { try { doc.addImage(settings.logoUrl, 14, 10, 20, 20); } catch (e) {} }
    doc.setFontSize(16); doc.setFont('helvetica', 'bold'); doc.text(settings.storeName, 40, 18);
    doc.setFontSize(10); doc.setFont('helvetica', 'normal'); doc.text(settings.storeAddress, 40, 24);
    doc.setLineWidth(0.5); doc.line(14, 35, 196, 35);
    doc.setFontSize(14); doc.text(t("Stock Lifecycle"), 14, 45);
    
    const tableData = lifecycleData.map(b => [
        new Date(b.date).toLocaleDateString(),
        b.id,
        b.productName,
        b.initialQty.toString(),
        b.soldQty.toString(),
        b.currentQty.toString(),
        `${b.depletionPercent.toFixed(1)}%`,
        t(b.status === 'FINISHED' ? 'Completed' : b.status === 'DEPLETING' ? 'Depleting' : 'Fresh Batches')
    ]);

    autoTable(doc, {
        head: [[t('Arrival'), t('PO Number'), t('Product'), t('Added'), t('Sold'), t('Rem'), t('Depletion Progress'), t('Status')]],
        body: tableData,
        startY: 55,
        theme: 'striped',
        headStyles: { fillColor: [50, 173, 230] }
    });
    doc.save(`inventory_lifecycle_${new Date().toISOString().split('T')[0]}.pdf`);
  };

  const handleExportExcel = () => {
     const data = lifecycleData.map(b => ({
          [t('Arrival Date')]: new Date(b.date).toLocaleDateString(),
          [t('PO Number')]: b.id,
          [t('Product')]: b.productName,
          [t('Initial Qty')]: b.initialQty,
          [t('Sold Qty')]: b.soldQty,
          [t('Rem')]: b.currentQty,
          [t('Depletion Progress')]: b.depletionPercent.toFixed(2) + '%',
          [t('Status')]: t(b.status === 'FINISHED' ? 'Completed' : b.status === 'DEPLETING' ? 'Depleting' : 'Fresh Batches'),
          [t('Unit Cost')]: b.cost
     }));
     const ws = XLSX.utils.json_to_sheet(data);
     const wb = XLSX.utils.book_new();
     XLSX.utils.book_append_sheet(wb, ws, "Lifecycle");
     XLSX.writeFile(wb, "inventory_lifecycle.xlsx");
  };

  return (
    <div className="px-3 sm:px-4 md:px-5 py-4 space-y-5 md:space-y-6 w-full">
      <div className="flex flex-col md:flex-row justify-between items-end gap-4 no-print">
        <div>
          <h1 className="text-4xl font-bold text-gray-900 dark:text-white tracking-tight flex items-center gap-3">
              <Workflow className="w-8 h-8 text-[#32ADE6]" />
              {t('Stock Lifecycle')}
          </h1>
          <p className="text-gray-500 dark:text-gray-400 mt-2 text-lg">{t('Track product batches from arrival (PO) to final sale')}</p>
        </div>
        <div className="flex gap-2">
            <button onClick={() => window.print()} className="p-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-600 dark:text-gray-300 rounded-full hover:bg-gray-50 dark:hover:bg-slate-700 shadow-sm transition-colors"><Printer className="w-5 h-5" /></button>
            <button onClick={handleExportPDF} className="p-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-600 dark:text-gray-300 rounded-full hover:bg-red-50 dark:hover:bg-red-900/30 hover:text-red-600 shadow-sm transition-colors"><FileText className="w-5 h-5" /></button>
            <button onClick={handleExportExcel} className="p-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-600 dark:text-gray-300 rounded-full hover:bg-green-50 dark:hover:bg-green-900/30 hover:text-green-600 shadow-sm transition-colors"><FileSpreadsheet className="w-5 h-5" /></button>
        </div>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 no-print">
          <div className="bg-white dark:bg-slate-800 p-6 rounded-3xl shadow-sm border border-gray-100 dark:border-slate-700">
              <div className="flex justify-between items-start">
                  <div>
                      <p className="text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-1">{t('Active Batches')}</p>
                      <p className="text-3xl font-bold text-gray-900 dark:text-white">{lifecycleData.filter(b => b.status !== 'FINISHED').length}</p>
                  </div>
                  <div className="p-3 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 rounded-xl">
                      <Workflow className="w-6 h-6" />
                  </div>
              </div>
          </div>
          <div className="bg-white dark:bg-slate-800 p-6 rounded-3xl shadow-sm border border-gray-100 dark:border-slate-700">
              <div className="flex justify-between items-start">
                  <div>
                      <p className="text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-1">{t('Fully Depleted')}</p>
                      <p className="text-3xl font-bold text-gray-900 dark:text-white">{lifecycleData.filter(b => b.status === 'FINISHED').length}</p>
                  </div>
                  <div className="p-3 bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400 rounded-xl">
                      <CheckCircle className="w-6 h-6" />
                  </div>
              </div>
          </div>
          <div className="bg-white dark:bg-slate-800 p-6 rounded-3xl shadow-sm border border-gray-100 dark:border-slate-700">
              <div className="flex justify-between items-start">
                  <div>
                      <p className="text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-1">{t('Stock Aging Avg.')}</p>
                      <p className="text-3xl font-bold text-gray-900 dark:text-white">
                          {Math.round(lifecycleData.reduce((acc, b) => acc + b.daysActive, 0) / (lifecycleData.length || 1))} <span className="text-sm font-medium text-gray-400">Days</span>
                      </p>
                  </div>
                  <div className="p-3 bg-orange-50 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400 rounded-xl">
                      <Clock className="w-6 h-6" />
                  </div>
              </div>
          </div>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] p-4 flex flex-col md:flex-row items-center gap-4 border border-gray-100 dark:border-slate-700 no-print">
        <div className="relative flex-1 w-full">
            <Search className="absolute left-3 top-2.5 w-5 h-5 text-gray-400" />
            <input 
                type="text" 
                placeholder={t('Filter by Product or PO #...')} 
                className="w-full pl-10 pr-4 py-2.5 bg-[#E3E3E8] dark:bg-slate-700 border-none rounded-xl text-gray-900 dark:text-white placeholder-gray-500 focus:bg-white dark:focus:bg-slate-600 focus:ring-2 focus:ring-[#32ADE6] outline-none transition-all"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
            />
        </div>
        
        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
            <div className="relative group w-full md:w-auto">
                <select 
                    value={statusFilter} 
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="w-full md:w-40 appearance-none bg-gray-50 dark:bg-slate-700 border border-gray-100 dark:border-slate-600 text-gray-900 dark:text-white text-sm font-semibold rounded-xl px-4 py-2.5 pr-8 outline-none focus:bg-gray-100 transition-all cursor-pointer"
                >
                    <option value="all">{t('All Status')}</option>
                    <option value="FRESH">{t('Fresh Batches')}</option>
                    <option value="DEPLETING">{t('Depleting')}</option>
                    <option value="FINISHED">{t('Completed')}</option>
                </select>
                <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            <div className="relative group w-full md:w-auto">
                <select value={itemsPerPage} onChange={(e) => setItemsPerPage(e.target.value === 'all' ? 'all' : Number(e.target.value))} className="appearance-none bg-white dark:bg-slate-700 border border-gray-200 dark:border-slate-700 text-gray-900 dark:text-white text-sm font-semibold rounded-xl pl-4 pr-8 py-2.5 outline-none focus:bg-gray-100 dark:focus:bg-slate-600 transition-all cursor-pointer">
                    <option value={10}>10 {t('items')}</option>
                    <option value={20}>20 {t('items')}</option>
                    <option value={30}>30 {t('items')}</option>
                    <option value="all">{t('all')}</option>
                </select>
                <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] overflow-hidden border border-gray-100 dark:border-slate-700">
          <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                  <thead className="bg-gray-50/80 dark:bg-slate-700/50 text-gray-500 dark:text-gray-400 font-semibold text-xs uppercase tracking-wider border-b border-gray-100 dark:border-slate-700">
                      <tr>
                          <th className="px-6 py-4 pl-8">{t('Batch Entry')}</th>
                          <th className="px-6 py-4">{t('Product Info')}</th>
                          <th className="px-6 py-4">{t('Cost Basis')}</th>
                          <th className="px-6 py-4">{t('Depletion Progress')}</th>
                          <th className="px-6 py-4 text-center">{t('Batch Status')}</th>
                          <th className="px-6 py-4 text-right pr-8">{t('Days Active')}</th>
                      </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
                      {displayData.map((batch, idx) => (
                          <tr key={`${batch.id}-${batch.productId}`} className="hover:bg-gray-50/50 dark:hover:bg-slate-700/30 transition-colors group">
                              <td className="px-6 py-4 pl-8">
                                  <div className="flex flex-col">
                                      <span className="font-bold text-gray-900 dark:text-white font-mono">#{batch.id}</span>
                                      <span className="text-xs text-gray-500 dark:text-gray-400">{new Date(batch.date).toLocaleDateString()}</span>
                                  </div>
                              </td>
                              <td className="px-6 py-4">
                                  <div className="flex items-center space-x-3">
                                      <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-slate-700 flex items-center justify-center">
                                          <Package className="w-4 h-4 text-gray-400" />
                                      </div>
                                      <div>
                                          <p className="font-bold text-gray-900 dark:text-white leading-tight">{batch.productName}</p>
                                          <p className="text-xs text-gray-400 font-medium">{t('Batch Qty')}: {batch.initialQty}</p>
                                      </div>
                                  </div>
                              </td>
                              <td className="px-6 py-4">
                                  <div className="flex flex-col">
                                      <span className="text-gray-900 dark:text-white font-semibold">{formatPrice(batch.cost)}</span>
                                      <span className="text-[10px] text-gray-400 uppercase font-bold tracking-tighter">{t('Unit Cost')}</span>
                                  </div>
                              </td>
                              <td className="px-6 py-4 w-64">
                                  <div className="flex flex-col space-y-1.5">
                                      <div className="flex justify-between text-[10px] font-bold uppercase tracking-wide">
                                          <span className="text-gray-400 dark:text-gray-500">{t('Sold')}: {batch.soldQty}</span>
                                          <span className={batch.status === 'FINISHED' ? 'text-gray-400' : 'text-[#32ADE6]'}>{t('Rem')}: {batch.currentQty}</span>
                                      </div>
                                      <div className="w-full h-2 bg-gray-100 dark:bg-slate-700 rounded-full overflow-hidden">
                                          <div 
                                              className={`h-full transition-all duration-1000 ease-out ${batch.status === 'FINISHED' ? 'bg-gray-300 dark:bg-slate-600' : 'bg-[#32ADE6]'}`}
                                              style={{ width: `${batch.depletionPercent}%` }}
                                          ></div>
                                      </div>
                                  </div>
                              </td>
                              <td className="px-6 py-4 text-center">
                                  <span className={`inline-flex items-center px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wide 
                                      ${batch.status === 'FINISHED' ? 'bg-gray-100 dark:bg-slate-700 text-gray-500 dark:text-gray-400' : 
                                        batch.status === 'DEPLETING' ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400' : 
                                        'bg-green-50 dark:bg-green-900/30 text-green-600 dark:text-green-400'}`}>
                                      {t(batch.status === 'FINISHED' ? 'Completed' : batch.status === 'DEPLETING' ? 'Depleting' : 'Fresh Batches')}
                                  </span>
                              </td>
                              <td className="px-6 py-4 text-right pr-8 font-medium text-gray-500 dark:text-gray-400">
                                  {batch.daysActive}d
                              </td>
                          </tr>
                      ))}
                      {lifecycleData.length === 0 && (
                          <tr><td colSpan={6} className="p-20 text-center text-gray-400 dark:text-slate-600"><History className="w-12 h-12 mx-auto mb-4 opacity-20" />{t('No stock movement history yet. Start by receiving a Purchase Order.')}</td></tr>
                      )}
                  </tbody>
              </table>
          </div>
          {/* Pagination Footer */}
          {itemsPerPage !== 'all' && lifecycleData.length > 0 && (
            <div className="flex justify-between items-center px-6 py-4 border-t border-gray-100 dark:border-slate-700 bg-gray-50/50 dark:bg-slate-800/50 no-print">
                <span className="text-xs text-gray-500 dark:text-gray-400 font-medium">
                    {t('Showing')} {startIndex + 1} {t('to')} {Math.min(startIndex + itemsPerPage, lifecycleData.length)} {t('of')} {lifecycleData.length} {t('entries')}
                </span>
                <div className="flex items-center space-x-2">
                    <button 
                        onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                        disabled={currentPage === 1}
                        className="p-2 rounded-lg hover:bg-white dark:hover:bg-slate-700 disabled:opacity-30 transition-colors text-gray-600 dark:text-gray-400"
                    >
                        <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="text-xs font-bold text-gray-700 dark:text-gray-200 bg-white dark:bg-slate-700 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-slate-600 shadow-sm">
                        {t('Page')} {currentPage} {t('of')} {totalPages}
                    </span>
                    <button 
                        onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                        disabled={currentPage === totalPages}
                        className="p-2 rounded-lg hover:bg-white dark:hover:bg-slate-700 disabled:opacity-30 transition-colors text-gray-600 dark:text-gray-400"
                    >
                        <ChevronRight className="w-4 h-4" />
                    </button>
                </div>
            </div>
        )}
      </div>
    </div>
  );
};

export default InventoryLifecycle;