import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useStore } from '../context/StoreContext';
import { Printer, FileText, FileSpreadsheet, Filter, ChevronDown, List, TrendingUp, TrendingDown, DollarSign, Wallet, ChevronLeft, ChevronRight, Calendar, Package, Search, Check, X, Sparkles } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';

const Profit: React.FC = () => {
    const { sales, expenses, products, categories, returns, formatPrice, settings, getLocalDate, t } = useStore();
    const isSw = settings.language === 'sw';
    const isCarWash = settings.businessType === 'CAR_WASH';

    const today = new Date();
    // Use helper for defaults
    const [startDate, setStartDate] = useState(getLocalDate(today));
    const [endDate, setEndDate] = useState(getLocalDate(today));

    const [selectedCategory, setSelectedCategory] = useState('all');
    const [selectedProduct, setSelectedProduct] = useState('all');
    
    // Searchable Product Filter state & refs
    const [productFilterSearch, setProductFilterSearch] = useState('');
    const [isProductFilterOpen, setIsProductFilterOpen] = useState(false);
    const productFilterRef = useRef<HTMLDivElement>(null);
    const productFilterSearchInputRef = useRef<HTMLInputElement>(null);

    // View Mode: 'PRODUCT' or 'DAILY'
    const [viewMode, setViewMode] = useState<'PRODUCT' | 'DAILY'>('PRODUCT');
    
    // Pagination State
    const [currentPage, setCurrentPage] = useState(1);
    const [itemsPerPage, setItemsPerPage] = useState<number | 'all'>(20);
    const [searchQuery, setSearchQuery] = useState('');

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

    // Reset pagination
    useEffect(() => {
        setCurrentPage(1);
    }, [startDate, endDate, selectedCategory, selectedProduct, itemsPerPage, viewMode, searchQuery]);

    // Calculation Logic
    const stats = useMemo(() => {
        let revenue = 0;
        let cogs = 0;
        let totalCommissions = 0;
        const productBreakdown: Record<string, { name: string, qty: number, revenue: number, cost: number, commission: number }> = {};
        
        // Daily Stats Map
        const dailyMap: Record<string, { date: string, revenue: number, cost: number, expenses: number, commissions: number }> = {};

        // Helper to init daily entry
        const initDay = (date: string) => {
            if (!dailyMap[date]) dailyMap[date] = { date, revenue: 0, cost: 0, expenses: 0, commissions: 0 };
        };

        // 1. Process Sales (Add Revenue and COGS)
        sales.forEach(sale => {
            // Use helper to convert UTC timestamp to comparison date string
            const sDate = new Date(sale.date);
            const saleDateStr = getLocalDate(sDate);
            
            if (saleDateStr < startDate || saleDateStr > endDate || sale.status === 'PENDING' || sale.status === 'DEBT') return;

            initDay(saleDateStr);

            let saleHasItemCommission = false;
            if (settings.businessType === 'CAR_WASH') {
                sale.items.forEach(item => {
                    const product = products.find(p => p.id === item.productId);
                    if (product?.washerCommission) saleHasItemCommission = true;
                });
            }

            sale.items.forEach(item => {
                const product = products.find(p => p.id === item.productId);
                
                // Filters (Apply to both breakdowns for consistency, though Daily usually implies all)
                const matchesCategory = selectedCategory === 'all' || product?.categoryId === selectedCategory;
                const matchesProduct = selectedProduct === 'all' || item.productId === selectedProduct;

                if (matchesCategory && matchesProduct) {
                    const itemRevenue = item.priceAtSale * item.quantity;
                    const itemCost = (product?.buyingPrice || 0) * item.quantity;

                    let itemCommission = 0;
                    if (settings.businessType === 'CAR_WASH') {
                        if (saleHasItemCommission) {
                            if (product?.washerCommission) {
                                if (product.washerCommissionType === 'PERCENT') {
                                    itemCommission = (itemRevenue * product.washerCommission) / 100;
                                } else {
                                    itemCommission = product.washerCommission * item.quantity;
                                }
                            }
                        } else if (sale.washerCommission && sale.totalAmount > 0) {
                            itemCommission = (itemRevenue / sale.totalAmount) * sale.washerCommission;
                        }
                    }

                    revenue += itemRevenue;
                    cogs += itemCost;
                    totalCommissions += itemCommission;

                    // Product Breakdown
                    if (!productBreakdown[item.productId]) {
                        productBreakdown[item.productId] = { name: item.productName, qty: 0, revenue: 0, cost: 0, commission: 0 };
                    }
                    productBreakdown[item.productId].qty += item.quantity;
                    productBreakdown[item.productId].revenue += itemRevenue;
                    productBreakdown[item.productId].cost += itemCost;
                    productBreakdown[item.productId].commission += itemCommission;

                    // Daily Breakdown
                    dailyMap[saleDateStr].revenue += itemRevenue;
                    dailyMap[saleDateStr].cost += itemCost;
                    dailyMap[saleDateStr].commissions += itemCommission;
                }
            });
        });

        // 2. Process Returns (Subtract Revenue and COGS)
        returns.forEach(ret => {
            const rDate = new Date(ret.date);
            const retDateStr = getLocalDate(rDate);
            if (retDateStr < startDate || retDateStr > endDate) return;
            
            if (ret.action !== 'REFUND' && ret.action !== 'EXCHANGE') return;

            initDay(retDateStr);

            ret.items.forEach(item => {
                 const product = products.find(p => p.id === item.productId);
                 
                 // Filters
                 const matchesCategory = selectedCategory === 'all' || product?.categoryId === selectedCategory;
                 const matchesProduct = selectedProduct === 'all' || item.productId === selectedProduct;

                 if (matchesCategory && matchesProduct) {
                     // Find original sale price to deduct correct revenue amount
                     const originalSale = sales.find(s => s.id === ret.saleId);
                     const originalItem = originalSale?.items.find(i => i.productId === item.productId);
                     const price = originalItem ? originalItem.priceAtSale : 0;
                     
                     const revenueLoss = price * item.quantity;
                     const costReverse = (product?.buyingPrice || 0) * item.quantity;

                     revenue -= revenueLoss;
                     cogs -= costReverse;

                     if (productBreakdown[item.productId]) {
                        productBreakdown[item.productId].qty -= item.quantity;
                        productBreakdown[item.productId].revenue -= revenueLoss;
                        productBreakdown[item.productId].cost -= costReverse;
                     }

                     dailyMap[retDateStr].revenue -= revenueLoss;
                     dailyMap[retDateStr].cost -= costReverse;
                 }
            });
        });

        // 3. Process Expenses
        const totalExpenses = expenses.reduce((sum, e) => {
            const eDate = new Date(e.date);
            const eDateStr = getLocalDate(eDate);
            if (eDateStr >= startDate && eDateStr <= endDate) {
                initDay(eDateStr);
                dailyMap[eDateStr].expenses += e.amount;
                return sum + e.amount;
            }
            return sum;
        }, 0);

        const dailyBreakdown = Object.values(dailyMap).sort((a,b) => b.date.localeCompare(a.date));

        return {
            revenue,
            cogs,
            expenses: totalExpenses,
            commissions: totalCommissions,
            grossProfit: revenue - cogs,
            netProfit: (revenue - cogs) - totalExpenses - totalCommissions,
            breakdown: Object.values(productBreakdown).sort((a,b) => (b.revenue - b.cost) - (a.revenue - a.cost)),
            dailyBreakdown
        };

    }, [sales, expenses, returns, products, startDate, endDate, selectedCategory, selectedProduct, getLocalDate, settings.businessType]);

    // Pagination Calculation
    const currentData = viewMode === 'PRODUCT' ? stats.breakdown : stats.dailyBreakdown;

    const filteredData = useMemo(() => {
        const query = searchQuery.toLowerCase().trim();
        if (!query) return currentData;

        if (viewMode === 'PRODUCT') {
            return (currentData as { name: string; qty: number; revenue: number; cost: number }[]).filter(item => 
                item.name.toLowerCase().includes(query)
            );
        } else {
            return (currentData as { date: string; revenue: number; cost: number; expenses: number }[]).filter(item => {
                const dateStr = new Date(item.date).toLocaleDateString().toLowerCase();
                const isoStr = item.date.toLowerCase();
                return dateStr.includes(query) || isoStr.includes(query);
            });
        }
    }, [currentData, searchQuery, viewMode]);

    const totalPages = itemsPerPage === 'all' ? 1 : Math.ceil(filteredData.length / itemsPerPage);
    const startIndex = itemsPerPage === 'all' ? 0 : (currentPage - 1) * itemsPerPage;
    const displayData = itemsPerPage === 'all' ? filteredData : filteredData.slice(startIndex, startIndex + itemsPerPage);

    // Exports
    const handlePrint = () => window.print();

    const handleExportPDF = () => {
        const doc = new jsPDF();
        if (settings.logoUrl) { try { doc.addImage(settings.logoUrl, 14, 10, 20, 20); } catch (e) {} }
        doc.setFontSize(16); doc.text(settings.storeName, 40, 18);
        doc.setFontSize(10); doc.text(settings.storeAddress, 40, 24);
        doc.setLineWidth(0.5); doc.line(14, 35, 196, 35);
        
        doc.setFontSize(14); doc.text(`Profit & Loss Statement (${viewMode === 'PRODUCT' ? (isCarWash ? 'Services Breakdown' : 'By Product') : 'Daily'})`, 14, 45);
        doc.setFontSize(10); doc.text(`Period: ${startDate} to ${endDate}`, 14, 51);

        // Summary
        doc.setFontSize(11);
        doc.text(`Total Revenue: ${formatPrice(stats.revenue)}`, 14, 60);
        if (settings.businessType !== 'CAR_WASH') {
            doc.text(`Cost of Goods: ${formatPrice(stats.cogs)}`, 14, 66);
            doc.text(`Gross Profit: ${formatPrice(stats.grossProfit)}`, 14, 72);
            doc.text(`Expenses: ${formatPrice(stats.expenses)}`, 14, 78);
            doc.setFont('helvetica', 'bold');
            doc.text(`Net Profit: ${formatPrice(stats.netProfit)}`, 14, 86);
        } else {
            doc.text(`Expenses: ${formatPrice(stats.expenses)}`, 14, 66);
            doc.text(`Commissions: ${formatPrice(stats.commissions)}`, 14, 72);
            doc.setFont('helvetica', 'bold');
            doc.text(`Net Profit: ${formatPrice(stats.netProfit)}`, 14, 80);
        }
        doc.setFont('helvetica', 'normal');

        let head, body;
        if (viewMode === 'PRODUCT') {
            if (settings.businessType === 'CAR_WASH') {
                head = [['Service', 'Net Qty', 'Avg Price', 'Revenue', 'Gross Profit', 'Washer Comm.', 'Net Profit']];
                body = stats.breakdown.map(p => [
                    p.name,
                    p.qty.toString(),
                    formatPrice(p.qty > 0 ? p.revenue / p.qty : 0),
                    formatPrice(p.revenue),
                    formatPrice(p.revenue - p.cost),
                    formatPrice(p.commission || 0),
                    formatPrice((p.revenue - p.cost) - (p.commission || 0))
                ]);
            } else {
                head = [['Product', 'Net Qty', 'Avg Price', 'Revenue', 'COGS', 'Gross Profit', 'Net Profit']];
                body = stats.breakdown.map(p => [
                    p.name,
                    p.qty.toString(),
                    formatPrice(p.qty > 0 ? p.revenue / p.qty : 0),
                    formatPrice(p.revenue),
                    formatPrice(p.cost),
                    formatPrice(p.revenue - p.cost),
                    formatPrice((p.revenue - p.cost) - (p.commission || 0))
                ]);
            }
        } else {
            if (settings.businessType === 'CAR_WASH') {
                head = [['Date', 'Revenue', 'Gross Profit', 'Expenses', 'Commissions', 'Net Profit']];
                body = stats.dailyBreakdown.map(d => [
                    new Date(d.date).toLocaleDateString(),
                    formatPrice(d.revenue),
                    formatPrice(d.revenue - d.cost),
                    formatPrice(d.expenses),
                    formatPrice(d.commissions),
                    formatPrice((d.revenue - d.cost) - d.expenses - d.commissions)
                ]);
            } else {
                head = [['Date', 'Revenue', 'COGS', 'Gross Profit', 'Expenses', 'Net Profit']];
                body = stats.dailyBreakdown.map(d => [
                    new Date(d.date).toLocaleDateString(),
                    formatPrice(d.revenue),
                    formatPrice(d.cost),
                    formatPrice(d.revenue - d.cost),
                    formatPrice(d.expenses),
                    formatPrice((d.revenue - d.cost) - d.expenses)
                ]);
            }
        }

        autoTable(doc, {
            head: head,
            body: body,
            startY: settings.businessType === 'CAR_WASH' ? 90 : 95,
            theme: 'striped',
            headStyles: { fillColor: [16, 185, 129] }
        });
        doc.save(`profit_loss_${viewMode.toLowerCase()}_${startDate}_${endDate}.pdf`);
    };

    const handleExportExcel = () => {
        const wb = XLSX.utils.book_new();
        
        // Summary Sheet
        const summary: Array<{ Metric: string; Value: number }> = [
            { Metric: "Total Revenue", Value: stats.revenue }
        ];
        if (settings.businessType !== 'CAR_WASH') {
            summary.push({ Metric: "Cost of Goods Sold (COGS)", Value: stats.cogs });
            summary.push({ Metric: "Gross Profit", Value: stats.grossProfit });
        }
        summary.push({ Metric: "Operating Expenses", Value: stats.expenses });
        if (settings.businessType === 'CAR_WASH') {
            summary.push({ Metric: "Washer Commissions", Value: stats.commissions });
        }
        summary.push({ Metric: "Net Profit", Value: stats.netProfit });

        const wsSummary = XLSX.utils.json_to_sheet(summary);
        XLSX.utils.book_append_sheet(wb, wsSummary, "Summary");

        // Breakdown Sheet
        let breakdownData;
        if (viewMode === 'PRODUCT') {
            breakdownData = stats.breakdown.map(p => {
                const base: Record<string, any> = {
                    [settings.businessType === 'CAR_WASH' ? 'Service' : 'Product']: p.name,
                    NetQuantity: p.qty,
                    AvgPrice: p.qty > 0 ? p.revenue / p.qty : 0,
                    Revenue: p.revenue
                };
                if (settings.businessType !== 'CAR_WASH') {
                    base.COGS = p.cost;
                }
                base.GrossProfit = p.revenue - p.cost;
                if (settings.businessType === 'CAR_WASH') {
                    base.WasherCommission = p.commission || 0;
                }
                base.NetProfit = (p.revenue - p.cost) - (p.commission || 0);
                base.Margin = p.revenue > 0 ? (((p.revenue - p.cost) - (p.commission || 0)) / p.revenue * 100).toFixed(2) + '%' : '0%';
                return base;
            });
        } else {
            breakdownData = stats.dailyBreakdown.map(d => {
                const base: Record<string, any> = {
                    Date: d.date,
                    Revenue: d.revenue
                };
                if (settings.businessType !== 'CAR_WASH') {
                    base.COGS = d.cost;
                }
                base.GrossProfit = d.revenue - d.cost;
                base.Expenses = d.expenses;
                if (settings.businessType === 'CAR_WASH') {
                    base.Commissions = d.commissions;
                    base.NetProfit = (d.revenue - d.cost) - d.expenses - d.commissions;
                    base.Margin = d.revenue > 0 ? (((d.revenue - d.cost) - d.expenses - d.commissions) / d.revenue * 100).toFixed(2) + '%' : '0%';
                } else {
                    base.NetProfit = (d.revenue - d.cost) - d.expenses;
                    base.Margin = d.revenue > 0 ? (((d.revenue - d.cost) - d.expenses) / d.revenue * 100).toFixed(2) + '%' : '0%';
                }
                return base;
            });
        }
        
        const wsBreakdown = XLSX.utils.json_to_sheet(breakdownData);
        XLSX.utils.book_append_sheet(wb, wsBreakdown, "Breakdown");

        XLSX.writeFile(wb, `profit_loss_${viewMode.toLowerCase()}_${startDate}_${endDate}.xlsx`);
    };

    return (
        <div id="profit-print-area" className="px-3 sm:px-4 md:px-5 py-4 space-y-5 md:space-y-6 w-full">
             {/* Header */}
             <div className="hidden print:block mb-8 text-center border-b border-gray-200 pb-4">
                  <h1 className="text-2xl font-bold">{settings.storeName} Profit & Loss</h1>
                  <p className="text-gray-500">{startDate} - {endDate}</p>
             </div>

             <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 no-print">
                <div>
                    <h1 className="text-4xl font-bold text-gray-900 tracking-tight">{t('Profit Analysis')}</h1>
                    <p className="text-gray-500 mt-2 text-lg">{t('Real-time financial health')}</p>
                </div>
                <div className="flex flex-col space-y-4 lg:space-y-0 lg:flex-row gap-4 items-stretch lg:items-center w-full lg:w-auto">
                    <div className="flex space-x-2 justify-center lg:justify-start">
                        <button onClick={handlePrint} className="flex-1 lg:flex-none p-3 bg-white border border-gray-200 text-gray-600 rounded-xl hover:bg-gray-50 hover:text-gray-900 shadow-sm transition-colors flex items-center justify-center"><Printer className="w-5 h-5" /></button>
                        <button onClick={handleExportPDF} className="flex-1 lg:flex-none flex items-center justify-center space-x-2 px-4 py-3 bg-white border border-gray-200 text-gray-600 rounded-xl hover:bg-red-50 hover:text-red-600 hover:border-red-100 shadow-sm transition-colors"><FileText className="w-5 h-5" /><span className="font-semibold text-sm">PDF</span></button>
                        <button onClick={handleExportExcel} className="flex-1 lg:flex-none flex items-center justify-center space-x-2 px-4 py-3 bg-white border border-gray-200 text-gray-600 rounded-xl hover:bg-green-50 hover:text-green-600 hover:border-green-100 shadow-sm transition-colors"><FileSpreadsheet className="w-5 h-5" /><span className="font-semibold text-sm">Excel</span></button>
                    </div>
                    <div className="h-8 w-px bg-gray-300 hidden lg:block mx-2"></div>
                    
                    {/* Filters Toolbar */}
                    <div className="bg-white p-2 sm:p-1.5 rounded-2xl shadow-sm border border-gray-200 flex flex-col sm:flex-row flex-wrap lg:flex-nowrap items-stretch lg:items-center gap-2 w-full lg:w-auto">
                        <div className="px-3 py-2 items-center text-gray-400 hidden lg:flex"><Filter className="w-4 h-4" /></div>
                        
                        <div className="relative group w-full lg:w-auto">
                            <select value={viewMode} onChange={(e) => setViewMode(e.target.value as 'PRODUCT' | 'DAILY')} className="appearance-none bg-gray-50 border border-gray-100 text-gray-900 text-sm font-semibold rounded-xl pl-4 pr-8 py-2.5 outline-none focus:bg-gray-100 transition-all cursor-pointer w-full lg:min-w-[130px]">
                                <option value="PRODUCT">{isCarWash ? (isSw ? 'Mchanganuo wa Huduma' : 'Services Breakdown') : t('Product Breakdown')}</option>
                                <option value="DAILY">{t('Daily Profit Log')}</option>
                            </select>
                            <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>

                        <div className="relative group w-full lg:w-auto">
                            <select value={selectedCategory} onChange={(e) => {setSelectedCategory(e.target.value); setSelectedProduct('all')}} className="appearance-none bg-white border border-gray-200 text-gray-900 text-sm font-semibold rounded-xl pl-4 pr-8 py-2.5 outline-none focus:bg-gray-50 transition-all cursor-pointer w-full lg:min-w-[140px]">
                                <option value="all">All Categories</option>
                                {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </select>
                            <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>

                        {/* Searchable Product/Service Filter */}
                        <div className="relative w-full lg:w-auto" ref={productFilterRef}>
                            {selectedProduct === 'all' ? (
                                <button
                                    type="button"
                                    onClick={() => setIsProductFilterOpen(!isProductFilterOpen)}
                                    className="w-full lg:w-auto appearance-none bg-white border border-gray-200 hover:border-emerald-400 text-gray-900 text-sm font-semibold rounded-xl px-3.5 py-2.5 outline-none flex items-center justify-between transition-all cursor-pointer min-w-[140px]"
                                    title={isSw ? (isCarWash ? 'Chuja kwa huduma' : 'Chuja kwa bidhaa') : (isCarWash ? 'Filter by service' : 'Filter by product')}
                                >
                                    <div className="flex items-center space-x-2 truncate">
                                        {isCarWash ? (
                                            <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
                                        ) : (
                                            <Package className="w-4 h-4 text-emerald-600 shrink-0" />
                                        )}
                                        <span className="truncate">{isCarWash ? (isSw ? 'Huduma Zote' : 'All Services') : (isSw ? 'Bidhaa Zote' : 'All Products')}</span>
                                    </div>
                                    <ChevronDown className={`w-4 h-4 text-gray-400 shrink-0 ml-1.5 transition-transform ${isProductFilterOpen ? 'rotate-180 text-emerald-600' : ''}`} />
                                </button>
                            ) : (
                                <div className="w-full lg:w-auto bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm font-bold rounded-xl px-3 py-1.5 flex items-center justify-between min-w-[140px] max-w-[220px]">
                                    <button
                                        type="button"
                                        onClick={() => setIsProductFilterOpen(!isProductFilterOpen)}
                                        className="flex items-center space-x-2 truncate flex-1 text-left min-w-0 mr-1 cursor-pointer"
                                        title={selectedProductObj?.name}
                                    >
                                        {isCarWash ? (
                                            <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
                                        ) : (
                                            <Package className="w-4 h-4 text-emerald-600 shrink-0" />
                                        )}
                                        <span className="truncate text-xs font-bold">{selectedProductObj?.name || 'Selected'}</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                             e.stopPropagation();
                                             setSelectedProduct('all');
                                        }}
                                        className="w-5 h-5 rounded-full flex items-center justify-center text-emerald-600 hover:text-red-600 hover:bg-emerald-100 transition-colors shrink-0"
                                        title={isSw ? (isCarWash ? 'Ondoa chujio la huduma' : 'Ondoa chujio') : (isCarWash ? 'Clear service filter' : 'Clear product filter')}
                                    >
                                        <X className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            )}

                            {/* Popover Menu with internal Product/Service Search */}
                            {isProductFilterOpen && (
                                <div className="absolute right-0 mt-2 w-72 sm:w-84 bg-white rounded-2xl shadow-2xl border border-gray-200 z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                                    {/* Internal Search bar */}
                                    <div className="p-2.5 border-b border-gray-100 bg-gray-50/80">
                                        <div className="relative">
                                            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                            <input
                                                ref={productFilterSearchInputRef}
                                                type="text"
                                                placeholder={isSw ? (isCarWash ? "Tafuta huduma..." : "Tafuta bidhaa, SKU...") : (isCarWash ? "Search service..." : "Search product, SKU...")}
                                                value={productFilterSearch}
                                                onChange={(e) => setProductFilterSearch(e.target.value)}
                                                className="w-full pl-9 pr-8 py-2 bg-white border border-gray-200 rounded-xl text-xs font-semibold text-gray-900 placeholder-gray-400 focus:ring-2 focus:ring-emerald-500 outline-none transition-all"
                                            />
                                            {productFilterSearch && (
                                                <button
                                                    type="button"
                                                    onClick={() => setProductFilterSearch('')}
                                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                                                >
                                                    <X className="w-3.5 h-3.5" />
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    {/* Product items list */}
                                    <div className="max-h-60 overflow-y-auto custom-cart-scrollbar p-1.5 space-y-1">
                                        {/* Option: All Products/Services */}
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setSelectedProduct('all');
                                                setIsProductFilterOpen(false);
                                            }}
                                            className={`w-full flex items-center justify-between p-2.5 rounded-xl text-left transition-colors text-xs font-bold ${
                                                selectedProduct === 'all'
                                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                                    : 'text-gray-700 hover:bg-gray-50 border border-transparent'
                                            }`}
                                        >
                                            <div className="flex items-center space-x-2">
                                                <div className="w-7 h-7 rounded-lg bg-gray-100 flex items-center justify-center text-gray-500 shrink-0">
                                                    {isCarWash ? <Sparkles className="w-4 h-4" /> : <Package className="w-4 h-4" />}
                                                </div>
                                                <div>
                                                    <p className="font-bold">{isCarWash ? (isSw ? 'Huduma Zote (Onyesha zote)' : 'All Services (Show all)') : (isSw ? 'Bidhaa Zote (Onyesha zote)' : 'All Products (Show all)')}</p>
                                                    <p className="text-[10px] text-gray-400 font-medium">{availableProducts.length} {isCarWash ? (isSw ? 'huduma' : 'services') : (isSw ? 'bidhaa' : 'products')}</p>
                                                </div>
                                            </div>
                                            {selectedProduct === 'all' && <Check className="w-4 h-4 text-emerald-600 shrink-0" />}
                                        </button>

                                        {dropdownFilteredProducts.length === 0 ? (
                                            <div className="p-5 text-center text-xs text-gray-400">
                                                {isCarWash ? (
                                                    <Sparkles className="w-7 h-7 mx-auto mb-1 text-gray-300 opacity-60" />
                                                ) : (
                                                    <Package className="w-7 h-7 mx-auto mb-1 text-gray-300 opacity-60" />
                                                )}
                                                <p className="font-medium">{isCarWash ? (isSw ? 'Hakuna huduma inayolingana' : 'No matching services') : (isSw ? 'Hakuna bidhaa inayolingana' : 'No matching products')}</p>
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
                                                                ? 'bg-emerald-50 border border-emerald-200'
                                                                : 'hover:bg-gray-50 border border-transparent'
                                                        }`}
                                                    >
                                                        <div className="flex items-center space-x-2.5 min-w-0 mr-2">
                                                            <div className="w-8 h-8 rounded-lg overflow-hidden bg-gray-100 shrink-0 flex items-center justify-center border border-gray-200">
                                                                {p.imageUrl ? (
                                                                    <img src={p.imageUrl} alt={p.name} className="w-full h-full object-cover" />
                                                                ) : (
                                                                    isCarWash ? (
                                                                        <Sparkles className="w-4 h-4 text-gray-400" />
                                                                    ) : (
                                                                        <Package className="w-4 h-4 text-gray-400" />
                                                                    )
                                                                )}
                                                            </div>
                                                            <div className="min-w-0 flex-1">
                                                                <p className="text-xs font-bold text-gray-900 truncate">{p.name}</p>
                                                                <div className="flex items-center space-x-1.5 text-[10px] text-gray-500 mt-0.5">
                                                                    <span className="font-mono">{p.sku}</span>
                                                                    {catName && <span>• {catName}</span>}
                                                                    <span>• {formatPrice(p.price)}</span>
                                                                </div>
                                                            </div>
                                                        </div>

                                                        {isSelected && <Check className="w-4 h-4 text-emerald-600 ml-1 shrink-0" />}
                                                    </button>
                                                );
                                            })
                                        )}
                                    </div>

                                    {/* Dropdown Footer */}
                                    <div className="p-2 border-t border-gray-100 bg-gray-50/60 text-[10px] text-gray-500 flex justify-between items-center px-3">
                                        <span>{isSw ? (isCarWash ? `Inaonyesha ${dropdownFilteredProducts.length} kati ya ${availableProducts.length} huduma` : `Inaonyesha ${dropdownFilteredProducts.length} kati ya ${availableProducts.length}`) : (isCarWash ? `Showing ${dropdownFilteredProducts.length} of ${availableProducts.length} services` : `Showing ${dropdownFilteredProducts.length} of ${availableProducts.length}`)}</span>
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

                        <div className="flex items-center space-x-2 w-full lg:w-auto">
                            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="px-3 py-2.5 bg-white rounded-xl border border-gray-200 text-xs sm:text-sm font-semibold text-gray-900 outline-none w-full" />
                            <span className="text-gray-400">-</span>
                            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="px-3 py-2.5 bg-white rounded-xl border border-gray-200 text-xs sm:text-sm font-semibold text-gray-900 outline-none w-full" />
                        </div>
                    </div>
                </div>
             </div>

             {/* Cards */}
             <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                 <div className="bg-white p-6 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100">
                     <p className="text-xs font-bold text-gray-400 uppercase tracking-wide">Net Revenue</p>
                     <p className="text-2xl font-bold text-gray-900 mt-2">{formatPrice(stats.revenue)}</p>
                 </div>
                 {settings.businessType !== 'CAR_WASH' && (
                     <div className="bg-white p-6 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100">
                         <p className="text-xs font-bold text-gray-400 uppercase tracking-wide">{t('Cost of Goods')}</p>
                         <p className="text-2xl font-bold text-gray-900 mt-2">{formatPrice(stats.cogs)}</p>
                     </div>
                 )}
                 <div className="bg-white p-6 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100">
                     <p className="text-xs font-bold text-gray-400 uppercase tracking-wide">{t('Operating Expenses')}</p>
                     <p className="text-2xl font-bold text-red-500 mt-2">{formatPrice(stats.expenses)}</p>
                 </div>
                 {settings.businessType === 'CAR_WASH' && (
                     <div className="bg-white p-6 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100">
                         <p className="text-xs font-bold text-gray-400 uppercase tracking-wide">{settings.language === 'sw' ? 'Kamisheni ya Osha' : 'Washer Commissions'}</p>
                         <p className="text-2xl font-bold text-red-500 mt-2">{formatPrice(stats.commissions)}</p>
                     </div>
                 )}
                 <div className={`p-6 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border ${stats.netProfit >= 0 ? 'bg-green-50 border-green-100' : 'bg-red-50 border-red-100'}`}>
                     <p className={`text-xs font-bold uppercase tracking-wide ${stats.netProfit >= 0 ? 'text-green-600' : 'text-red-600'}`}>{t('Net Profit')}</p>
                     <div className="flex items-center mt-2">
                         <p className={`text-2xl font-bold ${stats.netProfit >= 0 ? 'text-green-700' : 'text-red-700'}`}>{formatPrice(stats.netProfit)}</p>
                         {stats.netProfit >= 0 ? <TrendingUp className="w-5 h-5 text-green-600 ml-2" /> : <TrendingDown className="w-5 h-5 text-red-600 ml-2" />}
                     </div>
                 </div>
             </div>

             {/* Table */}
             <div className="bg-white rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] overflow-hidden border border-gray-100">
                 <div className="p-4 border-b border-gray-100 bg-gray-50/50 flex flex-col sm:flex-row justify-between items-center gap-4">
                     <h3 className="font-bold text-gray-900">
                         {viewMode === 'PRODUCT' 
                             ? (isCarWash ? (isSw ? 'Mchanganuo wa Huduma' : 'Services Breakdown') : t('Product Breakdown')) 
                             : t('Daily Profit Log')}
                     </h3>
                     <div className="flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto">
                         {/* Search Input */}
                         <div className="relative w-full sm:w-64">
                             <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                             <input 
                                 type="text"
                                 placeholder={settings.language === 'sw' 
                                     ? (viewMode === 'PRODUCT' ? (isCarWash ? 'Tafuta huduma...' : 'Tafuta bidhaa...') : 'Tafuta tarehe...') 
                                     : (viewMode === 'PRODUCT' ? (isCarWash ? 'Search service...' : 'Search product...') : 'Search date...')}
                                 value={searchQuery}
                                 onChange={(e) => setSearchQuery(e.target.value)}
                                 className="w-full pl-9 pr-4 py-1.5 bg-white border border-gray-200 text-gray-900 text-sm font-medium rounded-xl outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors"
                             />
                         </div>

                         <div className="relative group w-full sm:w-auto">
                            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400"><List className="w-4 h-4" /></div>
                            <select value={itemsPerPage} onChange={(e) => setItemsPerPage(e.target.value === 'all' ? 'all' : Number(e.target.value))} className="appearance-none bg-white border border-gray-200 text-gray-900 text-sm font-semibold rounded-xl pl-9 pr-8 py-1.5 outline-none focus:bg-gray-50 transition-all cursor-pointer min-w-[120px] w-full sm:w-auto">
                                <option value={10}>10 items</option>
                                <option value={20}>20 items</option>
                                <option value={30}>30 items</option>
                                <option value="all">All items</option>
                            </select>
                            <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                         </div>
                     </div>
                 </div>
                 <div className="overflow-x-auto">
                     <table className="w-full text-left text-sm">
                         <thead className="bg-gray-50/80 text-gray-500 font-semibold text-xs uppercase tracking-wider border-b border-gray-100">
                             {viewMode === 'PRODUCT' ? (
                                 <tr>
                                     <th className="px-6 py-4 pl-8">{settings.businessType === 'CAR_WASH' ? (settings.language === 'sw' ? 'Huduma (Service)' : 'Service') : 'Product'}</th>
                                     <th className="px-6 py-4 text-center">Net Qty</th>
                                     <th className="px-6 py-4 text-right">Avg Price</th>
                                     <th className="px-6 py-4 text-right">Revenue</th>
                                     {settings.businessType !== 'CAR_WASH' && <th className="px-6 py-4 text-right">COGS</th>}
                                     <th className="px-6 py-4 text-right font-medium">Gross Profit</th>
                                     {settings.businessType === 'CAR_WASH' && <th className="px-6 py-4 text-right">Washer Comm.</th>}
                                     <th className="px-6 py-4 text-right pr-8">Net Profit</th>
                                 </tr>
                             ) : (
                                 <tr>
                                     <th className="px-6 py-4 pl-8">Date</th>
                                     <th className="px-6 py-4 text-right">Revenue</th>
                                     {settings.businessType !== 'CAR_WASH' && <th className="px-6 py-4 text-right">COGS</th>}
                                     <th className="px-6 py-4 text-right">Gross Profit</th>
                                     <th className="px-6 py-4 text-right">Expenses</th>
                                     {settings.businessType === 'CAR_WASH' && <th className="px-6 py-4 text-right">Commissions</th>}
                                     <th className="px-6 py-4 text-right pr-8">Net Profit</th>
                                 </tr>
                             )}
                         </thead>
                         <tbody className="divide-y divide-gray-100">
                             {displayData.map((item: any, idx: number) => (
                                 <tr key={idx} className="hover:bg-gray-50/50 transition-colors">
                                     {viewMode === 'PRODUCT' ? (
                                         <>
                                             <td className="px-6 py-4 pl-8 font-medium text-gray-900">{item.name}</td>
                                             <td className="px-6 py-4 text-center text-gray-600">{item.qty}</td>
                                             <td className="px-6 py-4 text-right text-gray-600">{formatPrice(item.qty > 0 ? item.revenue / item.qty : 0)}</td>
                                             <td className="px-6 py-4 text-right font-medium text-gray-900">{formatPrice(item.revenue)}</td>
                                             {settings.businessType !== 'CAR_WASH' && <td className="px-6 py-4 text-right text-gray-500">{formatPrice(item.cost)}</td>}
                                             <td className={`px-6 py-4 text-right font-medium ${item.revenue - item.cost >= 0 ? 'text-gray-700' : 'text-red-500'}`}>
                                                 {formatPrice(item.revenue - item.cost)}
                                             </td>
                                             {settings.businessType === 'CAR_WASH' && (
                                                 <td className="px-6 py-4 text-right text-orange-500">{formatPrice(item.commission || 0)}</td>
                                             )}
                                             <td className={`px-6 py-4 text-right pr-8 font-bold ${(item.revenue - item.cost) - (item.commission || 0) >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                                                 {formatPrice((item.revenue - item.cost) - (item.commission || 0))}
                                             </td>
                                         </>
                                     ) : (
                                         <>
                                             <td className="px-6 py-4 pl-8 font-medium text-gray-900">{new Date(item.date).toLocaleDateString()}</td>
                                             <td className="px-6 py-4 text-right font-medium text-gray-900">{formatPrice(item.revenue)}</td>
                                             {settings.businessType !== 'CAR_WASH' && <td className="px-6 py-4 text-right text-gray-500">{formatPrice(item.cost)}</td>}
                                             <td className="px-6 py-4 text-right font-medium text-gray-700">{formatPrice(item.revenue - item.cost)}</td>
                                             <td className="px-6 py-4 text-right text-red-500">{formatPrice(item.expenses)}</td>
                                             {settings.businessType === 'CAR_WASH' && <td className="px-6 py-4 text-right text-orange-500">{formatPrice(item.commissions)}</td>}
                                             <td className={`px-6 py-4 text-right pr-8 font-bold ${(item.revenue - item.cost) - item.expenses - (item.commissions || 0) >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                                                 {formatPrice((item.revenue - item.cost) - item.expenses - (item.commissions || 0))}
                                             </td>
                                         </>
                                     )}
                                 </tr>
                             ))}
                             {displayData.length === 0 && (
                                 <tr>
                                     <td colSpan={8} className="p-12 text-center text-gray-400">
                                         No data available for the selected period.
                                     </td>
                                 </tr>
                             )}
                         </tbody>
                     </table>
                 </div>
                 {itemsPerPage !== 'all' && filteredData.length > 0 && (
                    <div className="flex justify-between items-center px-6 py-4 border-t border-gray-100 bg-gray-50/50 no-print">
                        <span className="text-xs text-gray-500 font-medium">
                            Showing {startIndex + 1} to {Math.min(startIndex + itemsPerPage, filteredData.length)} of {filteredData.length} entries
                        </span>
                        <div className="flex items-center space-x-2">
                            <button 
                                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                                disabled={currentPage === 1}
                                className="p-2 rounded-lg hover:bg-white disabled:opacity-30 disabled:hover:bg-transparent transition-colors text-gray-600"
                            >
                                <ChevronLeft className="w-4 h-4" />
                            </button>
                            <span className="text-xs font-bold text-gray-700 bg-white px-3 py-1.5 rounded-lg border border-gray-200 shadow-sm">
                                Page {currentPage} of {totalPages}
                            </span>
                            <button 
                                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                                disabled={currentPage === totalPages}
                                className="p-2 rounded-lg hover:bg-white disabled:opacity-30 disabled:hover:bg-transparent transition-colors text-gray-600"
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

export default Profit;