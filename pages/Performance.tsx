
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useStore } from '../context/StoreContext';
import { Trophy, TrendingUp, Users, ShoppingBag, Medal, DollarSign, Filter, ChevronDown, User, Printer, FileText, FileSpreadsheet, List, ChevronLeft, ChevronRight, Search, X, Package, Check, BarChart3, Activity, ArrowUpRight, Sparkles, Calendar, Layers, Car } from 'lucide-react';
import { AreaChart, Area, BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { UserRole } from '../types';

const Performance: React.FC = () => {
  const { sales, products, categories, formatPrice, settings, returns, getLocalDate, t, users } = useStore();
  const isSw = settings.language === 'sw';

  const [selectedCashier, setSelectedCashier] = useState('all');
  const [selectedWasher, setSelectedWasher] = useState('all');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedProduct, setSelectedProduct] = useState('all');
  
  // Product Search inside Filter Dropdown
  const [productFilterSearch, setProductFilterSearch] = useState('');
  const [isProductFilterOpen, setIsProductFilterOpen] = useState(false);
  const productFilterRef = useRef<HTMLDivElement>(null);
  const productFilterSearchInputRef = useRef<HTMLInputElement>(null);
  
  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState<number | 'all'>(20);

  // Trending Graph State
  const [trendMetric, setTrendMetric] = useState<'REVENUE' | 'QTY'>('REVENUE');
  const [trendChartType, setTrendChartType] = useState<'AREA' | 'BAR' | 'LINE'>('AREA');
  const [trendViewScope, setTrendViewScope] = useState<'TOP_PRODUCTS' | 'TOTAL'>('TOP_PRODUCTS');

  // Date Filtering - use helper
  const today = new Date();
  const [startDate, setStartDate] = useState(getLocalDate(today));
  const [endDate, setEndDate] = useState(getLocalDate(today));

  const handleDatePreset = (preset: 'TODAY' | '7DAYS' | '30DAYS' | 'THIS_MONTH' | 'LAST_MONTH') => {
    const now = new Date();
    if (preset === 'TODAY') {
      setStartDate(getLocalDate(now));
      setEndDate(getLocalDate(now));
    } else if (preset === '7DAYS') {
      const past7 = new Date();
      past7.setDate(now.getDate() - 6);
      setStartDate(getLocalDate(past7));
      setEndDate(getLocalDate(now));
    } else if (preset === '30DAYS') {
      const past30 = new Date();
      past30.setDate(now.getDate() - 29);
      setStartDate(getLocalDate(past30));
      setEndDate(getLocalDate(now));
    } else if (preset === 'THIS_MONTH') {
      const first = new Date(now.getFullYear(), now.getMonth(), 1);
      const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      setStartDate(getLocalDate(first));
      setEndDate(getLocalDate(last));
    } else if (preset === 'LAST_MONTH') {
      const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const last = new Date(now.getFullYear(), now.getMonth(), 0);
      setStartDate(getLocalDate(first));
      setEndDate(getLocalDate(last));
    }
  };

  // Derive unique cashiers list from sales history
  const cashiers = useMemo(() => {
    const names = new Set(sales.map(s => s.cashierName));
    return Array.from(names).sort();
  }, [sales]);

  // Derive unique washers list strictly for car wash attendants / washers only
  const availableWashers = useMemo(() => {
    const names = new Set<string>();

    // 1. Registered users who are specifically washers
    const washerUsers = users.filter(u => 
      u.name && u.name.trim() && (
        u.role === UserRole.CAR_WASH_STAFF || 
        (u as any).role === 'WASHER'
      )
    );
    washerUsers.forEach(w => names.add(w.name.trim()));

    // Known non-washer names (e.g., Admin, Cashier, Kitchen, Vendor) to prevent non-washers from appearing
    const nonWasherNames = new Set(
      users
        .filter(u => u.name && u.role !== UserRole.CAR_WASH_STAFF && (u as any).role !== 'WASHER')
        .map(u => u.name.trim().toLowerCase())
    );

    // 2. Washers recorded from sales history (excluding known non-washer accounts)
    sales.forEach(s => {
      if (s.washerStaffName && s.washerStaffName.trim()) {
        const trimmed = s.washerStaffName.trim();
        if (!nonWasherNames.has(trimmed.toLowerCase())) {
          names.add(trimmed);
        }
      }
    });

    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [sales, users]);

  // Filter available products based on selected category
  const availableProducts = useMemo(() => {
    if (selectedCategory === 'all') return products;
    return products.filter(p => p.categoryId === selectedCategory);
  }, [products, selectedCategory]);

  const handleCategoryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setSelectedCategory(e.target.value);
    setSelectedProduct('all');
    setProductFilterSearch('');
  };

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

  // Auto-focus search inside product filter
  useEffect(() => {
    if (isProductFilterOpen) {
      setTimeout(() => {
        productFilterSearchInputRef.current?.focus();
      }, 50);
    }
  }, [isProductFilterOpen]);

  // Selected product object for display badge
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
        catName.toLowerCase().includes(query)
      );
    });
  }, [availableProducts, productFilterSearch, categories]);

  // Reset page when filters change
  useEffect(() => {
      setCurrentPage(1);
  }, [selectedCashier, selectedWasher, selectedCategory, selectedProduct, startDate, endDate, itemsPerPage]);

  // --- Main Analytics Calculation ---
  const { cashierStats, productStats, washerStats } = useMemo(() => {
    type CashierStat = { name: string; salesCount: number; revenue: number; customersServed: number };
    type ProductStat = { id: string; name: string; qty: number; revenue: number };
    type WasherStat = { name: string; washesCount: number; revenue: number; commission: number; vehiclesServed: number };

    const cStats: Record<string, CashierStat> = {};
    const pStats: Record<string, ProductStat> = {};
    const wStats: Record<string, WasherStat> = {};

    sales.forEach(sale => {
      // 0. Filter by Date (Using Helper Logic)
      const sDate = new Date(sale.date);
      const saleDateStr = getLocalDate(sDate);
      if (saleDateStr < startDate || saleDateStr > endDate || sale.status === 'PENDING') return;

      // 1. Filter by Cashier (Sale Level)
      if (selectedCashier !== 'all' && sale.cashierName !== selectedCashier) return;

      // 1.1 Filter by Washer (Sale Level)
      if (selectedWasher !== 'all' && (!sale.washerStaffName || sale.washerStaffName.trim().toLowerCase() !== selectedWasher.trim().toLowerCase())) return;

      let saleHasMatchingItems = false;
      let saleRevenueFromMatchingItems = 0;

      sale.items.forEach(item => {
        // 2. Filter by Category & Product (Item Level)
        const product = products.find(p => p.id === item.productId);
        
        const matchesCategory = selectedCategory === 'all' || product?.categoryId === selectedCategory;
        const matchesProduct = selectedProduct === 'all' || item.productId === selectedProduct;

        if (matchesCategory && matchesProduct) {
          saleHasMatchingItems = true;
          const itemRevenue = item.priceAtSale * item.quantity;
          saleRevenueFromMatchingItems += itemRevenue;

          // Update Product Stats
          if (!pStats[item.productId]) {
            pStats[item.productId] = { id: item.productId, name: item.productName, qty: 0, revenue: 0 };
          }
          pStats[item.productId].qty += item.quantity;
          pStats[item.productId].revenue += itemRevenue;
        }
      });

      // Update Cashier Stats (Only if the sale contained relevant items)
      if (saleHasMatchingItems) {
        if (!cStats[sale.cashierName]) {
          cStats[sale.cashierName] = { name: sale.cashierName, salesCount: 0, revenue: 0, customersServed: 0 };
        }
        cStats[sale.cashierName].salesCount += 1;
        cStats[sale.cashierName].revenue += saleRevenueFromMatchingItems;
        
        // Count customer retention
        if (sale.customerId) cStats[sale.cashierName].customersServed += 1;
      }

      // Update Washer Stats (Only if the sale contained relevant items & washer staff exists)
      const washerName = sale.washerStaffName?.trim();
      if (washerName && saleHasMatchingItems) {
        if (!wStats[washerName]) {
          wStats[washerName] = { name: washerName, washesCount: 0, revenue: 0, commission: 0, vehiclesServed: 0 };
        }
        wStats[washerName].washesCount += 1;
        wStats[washerName].revenue += saleRevenueFromMatchingItems;
        wStats[washerName].commission += (sale.washerCommission || 0);
        if (sale.vehiclePlateNumber) wStats[washerName].vehiclesServed += 1;
      }
    });

    // Process Returns to deduct from stats (including Exchanges)
    returns.forEach(ret => {
        const rDate = new Date(ret.date);
        const retDateStr = getLocalDate(rDate);
        if (retDateStr < startDate || retDateStr > endDate) return;
        
        if (ret.action !== 'REFUND' && ret.action !== 'EXCHANGE') return;

        const originalSale = sales.find(s => s.id === ret.saleId);
        if (originalSale) {
             if (selectedCashier !== 'all' && originalSale.cashierName !== selectedCashier) return;
             if (selectedWasher !== 'all' && (!originalSale.washerStaffName || originalSale.washerStaffName.trim().toLowerCase() !== selectedWasher.trim().toLowerCase())) return;
             
             ret.items.forEach(item => {
                 const product = products.find(p => p.id === item.productId);
                 // Filters
                 const matchesCategory = selectedCategory === 'all' || product?.categoryId === selectedCategory;
                 const matchesProduct = selectedProduct === 'all' || item.productId === selectedProduct;

                 if (matchesCategory && matchesProduct) {
                     const originalItem = originalSale.items.find(i => i.productId === item.productId);
                     const price = originalItem ? originalItem.priceAtSale : 0; 
                     const revenueLoss = price * item.quantity;

                     if (cStats[originalSale.cashierName]) {
                         cStats[originalSale.cashierName].revenue -= revenueLoss;
                     }
                     if (originalSale.washerStaffName && wStats[originalSale.washerStaffName.trim()]) {
                         wStats[originalSale.washerStaffName.trim()].revenue -= revenueLoss;
                     }
                     if (pStats[item.productId]) {
                         pStats[item.productId].qty -= item.quantity;
                         pStats[item.productId].revenue -= revenueLoss;
                     }
                 }
             });
        }
    });

    return {
      cashierStats: Object.values(cStats).sort((a, b) => b.revenue - a.revenue),
      productStats: Object.values(pStats).sort((a, b) => b.qty - a.qty),
      washerStats: Object.values(wStats).sort((a, b) => b.revenue - a.revenue)
    };
  }, [sales, products, selectedCashier, selectedWasher, selectedCategory, selectedProduct, startDate, endDate, returns, getLocalDate]);

  // Pagination Calculation
  const totalPages = itemsPerPage === 'all' ? 1 : Math.ceil(cashierStats.length / itemsPerPage);
  const startIndex = itemsPerPage === 'all' ? 0 : (currentPage - 1) * itemsPerPage;
  const displayCashierStats = itemsPerPage === 'all' ? cashierStats : cashierStats.slice(startIndex, startIndex + itemsPerPage);

  const topCashiers = cashierStats.slice(0, 3);
  const bestCustomerSaver = [...cashierStats].sort((a,b) => b.customersServed - a.customersServed)[0];
  const topProducts = productStats.slice(0, 10);
  const topRevenueProducts = [...productStats].sort((a,b) => b.revenue - a.revenue).slice(0, 10);

  // Palette for individual product trends
  const productColors = ['#007AFF', '#34C759', '#FF9500', '#AF52DE', '#FF2D55', '#5856D6', '#00C7BE'];

  // Top 5 products in current filtered view for the trend multi-series
  const trendingTopProducts = useMemo(() => {
    return topProducts.slice(0, 5);
  }, [topProducts]);

  // Color map for top trending products
  const productColorMap = useMemo(() => {
    const map: Record<string, string> = {};
    trendingTopProducts.forEach((p, idx) => {
      map[p.id] = productColors[idx % productColors.length];
    });
    return map;
  }, [trendingTopProducts]);

  // Trending series timeline by date
  const salesTrendData = useMemo(() => {
    const topIds = trendingTopProducts.map(p => p.id);
    const dateMap: Record<string, any> = {};

    let curr = new Date(startDate);
    const end = new Date(endDate);
    let safetyCount = 0;

    while (curr <= end && safetyCount < 370) {
      const dStr = getLocalDate(curr);
      const label = new Date(curr).toLocaleDateString(isSw ? 'sw-TZ' : 'en-US', {
        month: 'short',
        day: 'numeric'
      });

      const dayObj: Record<string, any> = {
        date: dStr,
        formattedDate: label,
        totalRevenue: 0,
        totalQty: 0
      };

      trendingTopProducts.forEach(tp => {
        dayObj[`rev_${tp.id}`] = 0;
        dayObj[`qty_${tp.id}`] = 0;
      });

      dateMap[dStr] = dayObj;
      curr.setDate(curr.getDate() + 1);
      safetyCount++;
    }

    // Populate sales data
    sales.forEach(sale => {
      if (sale.status === 'PENDING') return;
      const sDateStr = getLocalDate(new Date(sale.date));
      if (!dateMap[sDateStr]) return;
      if (selectedCashier !== 'all' && sale.cashierName !== selectedCashier) return;
      if (selectedWasher !== 'all' && (!sale.washerStaffName || sale.washerStaffName.trim().toLowerCase() !== selectedWasher.trim().toLowerCase())) return;

      sale.items.forEach(item => {
        const product = products.find(p => p.id === item.productId);
        const matchesCat = selectedCategory === 'all' || product?.categoryId === selectedCategory;
        const matchesProd = selectedProduct === 'all' || item.productId === selectedProduct;

        if (matchesCat && matchesProd) {
          const rev = item.priceAtSale * item.quantity;
          dateMap[sDateStr].totalRevenue += rev;
          dateMap[sDateStr].totalQty += item.quantity;

          if (topIds.includes(item.productId)) {
            dateMap[sDateStr][`rev_${item.productId}`] = (dateMap[sDateStr][`rev_${item.productId}`] || 0) + rev;
            dateMap[sDateStr][`qty_${item.productId}`] = (dateMap[sDateStr][`qty_${item.productId}`] || 0) + item.quantity;
          }
        }
      });
    });

    // Deduct returns
    returns.forEach(ret => {
      if (ret.action !== 'REFUND' && ret.action !== 'EXCHANGE') return;
      const rDateStr = getLocalDate(new Date(ret.date));
      if (!dateMap[rDateStr]) return;

      const origSale = sales.find(s => s.id === ret.saleId);
      if (origSale && selectedCashier !== 'all' && origSale.cashierName !== selectedCashier) return;
      if (origSale && selectedWasher !== 'all' && (!origSale.washerStaffName || origSale.washerStaffName.trim().toLowerCase() !== selectedWasher.trim().toLowerCase())) return;

      ret.items.forEach(item => {
        const product = products.find(p => p.id === item.productId);
        const matchesCat = selectedCategory === 'all' || product?.categoryId === selectedCategory;
        const matchesProd = selectedProduct === 'all' || item.productId === selectedProduct;

        if (matchesCat && matchesProd) {
          const origItem = origSale?.items.find(i => i.productId === item.productId);
          const price = origItem ? origItem.priceAtSale : (product?.price || 0);
          const revLoss = price * item.quantity;

          dateMap[rDateStr].totalRevenue = Math.max(0, dateMap[rDateStr].totalRevenue - revLoss);
          dateMap[rDateStr].totalQty = Math.max(0, dateMap[rDateStr].totalQty - item.quantity);

          if (topIds.includes(item.productId)) {
            dateMap[rDateStr][`rev_${item.productId}`] = Math.max(0, (dateMap[rDateStr][`rev_${item.productId}`] || 0) - revLoss);
            dateMap[rDateStr][`qty_${item.productId}`] = Math.max(0, (dateMap[rDateStr][`qty_${item.productId}`] || 0) - item.quantity);
          }
        }
      });
    });

    return Object.values(dateMap);
  }, [sales, products, returns, startDate, endDate, selectedCashier, selectedWasher, selectedCategory, selectedProduct, trendingTopProducts, getLocalDate, isSw]);

  // Summary statistics for the trend chart
  const trendSummary = useMemo(() => {
    let totalRev = 0;
    let totalQ = 0;
    let peakDay = { date: '', formattedDate: '', revenue: 0, qty: 0 };

    salesTrendData.forEach(d => {
      totalRev += d.totalRevenue;
      totalQ += d.totalQty;
      if (d.totalRevenue > peakDay.revenue) {
        peakDay = { date: d.date, formattedDate: d.formattedDate, revenue: d.totalRevenue, qty: d.totalQty };
      }
    });

    const dayCount = Math.max(1, salesTrendData.length);
    const avgDailyRev = totalRev / dayCount;
    const avgDailyQty = totalQ / dayCount;

    return {
      totalRev,
      totalQ,
      avgDailyRev,
      avgDailyQty,
      peakDay,
      dayCount
    };
  }, [salesTrendData]);

  const isFiltered = selectedCashier !== 'all' || selectedWasher !== 'all' || selectedCategory !== 'all' || selectedProduct !== 'all';

  // --- Export Handlers ---

  const handlePrint = () => {
    window.print();
  };

  const handleExportPDF = () => {
    const doc = new jsPDF();

    // Store Profile Header
    if (settings.logoUrl) {
        try {
            doc.addImage(settings.logoUrl, 14, 10, 20, 20);
        } catch (e) { console.warn("Logo error", e); }
    }

    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.text(settings.storeName, 40, 18);
    
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(settings.storeAddress, 40, 24);
    doc.text(`${settings.storeEmail} | ${settings.storePhone}`, 40, 29);
    
    doc.setLineWidth(0.5);
    doc.line(14, 35, 196, 35);

    // Header
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.text("Performance Report", 14, 45);
    
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    let subtitle = `Period: ${startDate} to ${endDate}`;
    if (selectedWasher !== 'all') {
      subtitle += ` | Washer: ${selectedWasher}`;
    }
    if (selectedCashier !== 'all') {
      subtitle += ` | Cashier: ${selectedCashier}`;
    }
    doc.text(subtitle, 14, 51);

    let currentY = 62;

    // Washer Table (if car wash business or washer stats exist)
    if (washerStats.length > 0) {
      doc.setFontSize(14);
      doc.setFont('helvetica', 'bold');
      doc.text("Washer Performance (Car Wash)", 14, currentY);

      const washerData = washerStats.map((stat, i) => [
          (i + 1).toString(),
          stat.name,
          stat.washesCount.toString(),
          stat.vehiclesServed.toString(),
          formatPrice(stat.commission),
          formatPrice(stat.revenue)
      ]);

      autoTable(doc, {
          head: [['#', 'Washer', 'Washes', 'Vehicles', 'Commission', 'Wash Revenue']],
          body: washerData,
          startY: currentY + 4,
          theme: 'striped',
          headStyles: { fillColor: [6, 182, 212] }
      });
      currentY = (doc as any).lastAutoTable.finalY + 15;
    }

    // Cashier Table
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.text("Cashier Performance", 14, currentY);

    const cashierData = cashierStats.map((stat, i) => [
        (i + 1).toString(),
        stat.name,
        stat.salesCount.toString(),
        stat.customersServed.toString(),
        formatPrice(stat.revenue)
    ]);

    autoTable(doc, {
        head: [['#', 'Cashier', 'Sales Count', 'Customers', 'Revenue']],
        body: cashierData,
        startY: currentY + 4,
        theme: 'striped',
        headStyles: { fillColor: [0, 122, 255] }
    });

    // Top Products Table
    const finalY = (doc as any).lastAutoTable.finalY + 15;
    doc.text("Top Selling Products", 14, finalY);

    const productData = topProducts.map((p, i) => [
        (i + 1).toString(),
        p.name,
        p.qty.toString(),
        formatPrice(p.revenue)
    ]);

    autoTable(doc, {
        head: [['#', 'Product', 'Qty Sold', 'Revenue']],
        body: productData,
        startY: finalY + 5,
        theme: 'striped',
        headStyles: { fillColor: [52, 199, 89] }
    });

    doc.save(`performance_report_${startDate}_${endDate}.pdf`);
  };

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    // Sheet 1: Washers (if any)
    if (washerStats.length > 0) {
      const washerData = washerStats.map(w => ({
          WasherName: w.name,
          WashesCount: w.washesCount,
          VehiclesServed: w.vehiclesServed,
          CommissionEarned: w.commission,
          RevenueGenerated: w.revenue
      }));
      const wsWashers = XLSX.utils.json_to_sheet(washerData);
      XLSX.utils.book_append_sheet(wb, wsWashers, "Washers");
    }

    // Sheet 2: Cashiers
    const cashierData = cashierStats.map(c => ({
        Name: c.name,
        Transactions: c.salesCount,
        CustomersServed: c.customersServed,
        Revenue: c.revenue
    }));
    const wsCashiers = XLSX.utils.json_to_sheet(cashierData);
    XLSX.utils.book_append_sheet(wb, wsCashiers, "Cashiers");

    // Sheet 3: Products
    const productData = productStats.map(p => ({
        Product: p.name,
        QuantitySold: p.qty,
        RevenueGenerated: p.revenue
    }));
    const wsProducts = XLSX.utils.json_to_sheet(productData);
    XLSX.utils.book_append_sheet(wb, wsProducts, "Products");

    XLSX.writeFile(wb, `performance_report_${startDate}_${endDate}.xlsx`);
  };

  return (
    <div id="performance-print-area" className="px-3 sm:px-4 md:px-5 py-4 space-y-5 md:space-y-6 w-full">
      {/* Print-Only Header */}
      <div className="hidden print:block mb-8 text-center border-b border-gray-200 pb-4">
          <div className="flex flex-col items-center">
             {settings.logoUrl && <img src={settings.logoUrl} alt="Logo" className="h-20 object-contain mb-2" />}
             <h1 className="text-3xl font-bold text-gray-900 uppercase tracking-wide">{settings.storeName}</h1>
             <p className="text-gray-600">{settings.storeAddress}</p>
             <p className="text-gray-600">{settings.storeEmail}  •  {settings.storePhone}</p>
          </div>
      </div>

      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-6 no-print">
        <div>
          <h1 className="text-4xl font-bold text-gray-900 tracking-tight">Performance</h1>
          <p className="text-gray-500 mt-2 text-lg">
             {isFiltered ? 'Filtered Analytics' : 'Top achievers and product insights'}
          </p>
        </div>

        <div className="w-full xl:w-auto flex flex-col md:flex-row gap-3 md:gap-4 items-stretch md:items-center">
            {/* Export Actions */}
            <div className="flex flex-wrap items-center gap-2">
                <button 
                    onClick={handlePrint}
                    className="p-3 bg-white border border-gray-200 text-gray-600 rounded-xl hover:bg-gray-50 hover:text-gray-900 shadow-sm transition-colors"
                    title="Print Report"
                >
                    <Printer className="w-5 h-5" />
                </button>
                <button 
                    onClick={handleExportPDF}
                    className="flex-1 sm:flex-none flex items-center justify-center space-x-2 px-4 py-3 bg-white border border-gray-200 text-gray-600 rounded-xl hover:bg-red-50 hover:text-red-600 hover:border-red-100 shadow-sm transition-colors"
                    title="Export PDF"
                >
                    <FileText className="w-5 h-5" />
                    <span className="font-semibold text-sm">PDF</span>
                </button>
                <button 
                    onClick={handleExportExcel}
                    className="flex-1 sm:flex-none flex items-center justify-center space-x-2 px-4 py-3 bg-white border border-gray-200 text-gray-600 rounded-xl hover:bg-green-50 hover:text-green-600 hover:border-green-100 shadow-sm transition-colors"
                    title="Export Excel"
                >
                    <FileSpreadsheet className="w-5 h-5" />
                    <span className="font-semibold text-sm">Excel</span>
                </button>
            </div>
            
            <div className="h-8 w-px bg-gray-300 hidden md:block mx-2"></div>

             {/* Filters Toolbar */}
            <div className="w-full md:w-auto bg-white p-2.5 md:p-1.5 rounded-2xl shadow-sm border border-gray-200 flex flex-col md:flex-row md:flex-wrap items-stretch md:items-center gap-2">
                <div className="px-3 py-2 flex items-center text-gray-400 hidden md:flex">
                    <Filter className="w-4 h-4" />
                </div>
                
                <div className="relative group w-full md:w-auto">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400"><List className="w-4 h-4" /></div>
                    <select value={itemsPerPage} onChange={(e) => setItemsPerPage(e.target.value === 'all' ? 'all' : Number(e.target.value))} className="w-full md:w-auto appearance-none bg-gray-50 border border-gray-100 text-gray-900 text-sm font-semibold rounded-xl pl-9 pr-8 py-2.5 outline-none focus:bg-gray-100 transition-all cursor-pointer min-w-0 md:min-w-[120px]">
                        <option value={10}>10 items</option>
                        <option value={20}>20 items</option>
                        <option value={30}>30 items</option>
                        <option value="all">All items</option>
                    </select>
                    <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                {/* Cashier Filter */}
                <div className="relative group w-full md:w-auto">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                        <User className="w-4 h-4" />
                    </div>
                    <select 
                        value={selectedCashier}
                        onChange={(e) => setSelectedCashier(e.target.value)}
                        className="w-full md:w-auto appearance-none bg-gray-50 border border-gray-100 text-gray-900 text-sm font-semibold rounded-xl pl-10 pr-8 py-2.5 outline-none focus:bg-gray-100 transition-all cursor-pointer min-w-0 md:min-w-[160px]"
                    >
                        <option value="all">All Cashiers</option>
                        {cashiers.map(name => <option key={name} value={name}>{name}</option>)}
                    </select>
                    <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                {/* Washer Filter (Car Wash / Washers) */}
                {(settings.businessType === 'CAR_WASH' || availableWashers.length > 0) && (
                    <div className="relative group w-full md:w-auto">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-cyan-600">
                            <Sparkles className="w-4 h-4" />
                        </div>
                        <select 
                            value={selectedWasher}
                            onChange={(e) => setSelectedWasher(e.target.value)}
                            className={`w-full md:w-auto appearance-none border text-sm font-semibold rounded-xl pl-10 pr-8 py-2.5 outline-none transition-all cursor-pointer min-w-0 md:min-w-[160px] ${
                                selectedWasher !== 'all'
                                    ? 'bg-cyan-50 border-cyan-300 text-cyan-950 font-bold ring-2 ring-cyan-100'
                                    : 'bg-gray-50 border-gray-100 text-gray-900 hover:bg-gray-100'
                            }`}
                        >
                            <option value="all">{isSw ? 'Waoshaji Wote (All Washers)' : 'All Washers'}</option>
                            {availableWashers.map(name => <option key={name} value={name}>{name}</option>)}
                        </select>
                        <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                )}

                {/* Category Filter */}
                <div className="relative group w-full md:w-auto">
                    <select 
                        value={selectedCategory}
                        onChange={handleCategoryChange}
                        className="w-full md:w-auto appearance-none bg-gray-50 border border-gray-100 text-gray-900 text-sm font-semibold rounded-xl px-4 py-2.5 pr-8 outline-none focus:bg-gray-100 transition-all cursor-pointer min-w-0 md:min-w-[140px]"
                    >
                        <option value="all">All Categories</option>
                        {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                {/* Searchable Product Filter */}
                <div className="relative w-full md:w-auto" ref={productFilterRef}>
                    {selectedProduct === 'all' ? (
                        <button
                            type="button"
                            onClick={() => setIsProductFilterOpen(!isProductFilterOpen)}
                            className="w-full md:w-auto bg-gray-50 border border-gray-100 hover:border-blue-400 text-gray-900 text-sm font-semibold rounded-xl px-4 py-2.5 outline-none flex items-center justify-between transition-all cursor-pointer min-w-0 md:min-w-[150px]"
                            title={isSw ? 'Chuja kwa bidhaa' : 'Filter by product'}
                        >
                            <div className="flex items-center space-x-2 truncate">
                                <Package className="w-4 h-4 text-blue-500 shrink-0" />
                                <span className="truncate">{isSw ? 'Bidhaa Zote' : 'All Products'}</span>
                            </div>
                            <ChevronDown className={`w-4 h-4 text-gray-400 shrink-0 ml-2 transition-transform ${isProductFilterOpen ? 'rotate-180 text-blue-500' : ''}`} />
                        </button>
                    ) : (
                        <div className="w-full md:w-auto bg-blue-50 border border-blue-200 text-blue-900 text-sm font-bold rounded-xl px-3 py-1.5 flex items-center justify-between min-w-0 md:min-w-[150px] md:max-w-[240px]">
                            <button
                                type="button"
                                onClick={() => setIsProductFilterOpen(!isProductFilterOpen)}
                                className="flex items-center space-x-2 truncate flex-1 text-left min-w-0 mr-1 cursor-pointer"
                                title={selectedProductObj?.name}
                            >
                                <Package className="w-4 h-4 text-blue-600 shrink-0" />
                                <span className="truncate text-xs font-bold">{selectedProductObj?.name || 'Selected'}</span>
                            </button>
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedProduct('all');
                                }}
                                className="w-5 h-5 rounded-full flex items-center justify-center text-blue-500 hover:text-red-600 hover:bg-blue-100 transition-colors shrink-0"
                                title={isSw ? 'Ondoa chujio la bidhaa' : 'Clear product filter'}
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    )}

                    {/* Popover Menu with internal Product Search */}
                    {isProductFilterOpen && (
                        <div className="absolute left-0 md:right-auto mt-2 w-full sm:w-80 max-w-[calc(100vw-2rem)] bg-white rounded-2xl shadow-2xl border border-gray-200 z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                            {/* Search Input Bar */}
                            <div className="p-2.5 border-b border-gray-100 bg-gray-50/80">
                                <div className="relative">
                                    <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                    <input
                                        ref={productFilterSearchInputRef}
                                        type="text"
                                        placeholder={isSw ? "Tafuta bidhaa, SKU..." : "Search product, SKU..."}
                                        value={productFilterSearch}
                                        onChange={(e) => setProductFilterSearch(e.target.value)}
                                        className="w-full pl-9 pr-8 py-2 bg-white border border-gray-200 rounded-xl text-xs font-semibold text-gray-900 placeholder-gray-400 focus:ring-2 focus:ring-blue-500 outline-none transition-all"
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
                                {/* Option: All Products */}
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSelectedProduct('all');
                                        setIsProductFilterOpen(false);
                                    }}
                                    className={`w-full flex items-center justify-between p-2.5 rounded-xl text-left transition-colors text-xs font-bold ${
                                        selectedProduct === 'all'
                                            ? 'bg-blue-50 text-blue-600 border border-blue-200'
                                            : 'text-gray-700 hover:bg-gray-50 border border-transparent'
                                    }`}
                                >
                                    <div className="flex items-center space-x-2">
                                        <div className="w-7 h-7 rounded-lg bg-gray-100 flex items-center justify-center text-gray-500 shrink-0">
                                            <Package className="w-4 h-4" />
                                        </div>
                                        <div>
                                            <p className="font-bold">{isSw ? 'Bidhaa Zote (Onyesha zote)' : 'All Products (Show all)'}</p>
                                            <p className="text-[10px] text-gray-400 font-medium">{availableProducts.length} {isSw ? 'bidhaa jumla' : 'total products'}</p>
                                        </div>
                                    </div>
                                    {selectedProduct === 'all' && <Check className="w-4 h-4 text-blue-600 shrink-0" />}
                                </button>

                                {dropdownFilteredProducts.length === 0 ? (
                                    <div className="p-5 text-center text-xs text-gray-400">
                                        <Package className="w-7 h-7 mx-auto mb-1 text-gray-300 opacity-60" />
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
                                                        ? 'bg-blue-50 border border-blue-200'
                                                        : 'hover:bg-gray-50 border border-transparent'
                                                }`}
                                            >
                                                <div className="flex items-center space-x-2.5 min-w-0 mr-2">
                                                    <div className="w-8 h-8 rounded-lg overflow-hidden bg-gray-100 shrink-0 flex items-center justify-center border border-gray-200">
                                                        {p.imageUrl ? (
                                                            <img src={p.imageUrl} alt={p.name} className="w-full h-full object-cover" />
                                                        ) : (
                                                            <Package className="w-4 h-4 text-gray-400" />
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

                                                {isSelected && <Check className="w-4 h-4 text-blue-600 ml-1 shrink-0" />}
                                            </button>
                                        );
                                    })
                                )}
                            </div>

                            {/* Dropdown Footer */}
                            <div className="p-2 border-t border-gray-100 bg-gray-50/60 text-[10px] text-gray-500 flex justify-between items-center px-3">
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

                {/* Quick Date Presets & Date Filter */}
                <div className="flex flex-col md:flex-row md:flex-wrap items-stretch md:items-center gap-2 w-full md:w-auto">
                    {/* Quick Preset Buttons */}
                    <div className="w-full md:w-auto grid grid-cols-4 sm:flex sm:items-center gap-1 bg-gray-50 p-1 rounded-xl border border-gray-100 text-xs font-bold text-gray-500">
                        <button
                            type="button"
                            onClick={() => handleDatePreset('TODAY')}
                            className={`px-2 sm:px-2.5 py-1.5 rounded-lg transition-all cursor-pointer text-center truncate ${
                                startDate === getLocalDate(today) && endDate === getLocalDate(today)
                                    ? 'bg-white text-blue-600 shadow-sm font-black'
                                    : 'hover:text-gray-900 hover:bg-gray-100/60'
                            }`}
                        >
                            {isSw ? 'Leo' : 'Today'}
                        </button>
                        <button
                            type="button"
                            onClick={() => handleDatePreset('7DAYS')}
                            className="px-2 sm:px-2.5 py-1.5 rounded-lg hover:text-gray-900 hover:bg-gray-100/60 transition-all cursor-pointer text-center truncate"
                        >
                            {isSw ? 'Siku 7' : '7 Days'}
                        </button>
                        <button
                            type="button"
                            onClick={() => handleDatePreset('30DAYS')}
                            className="px-2 sm:px-2.5 py-1.5 rounded-lg hover:text-gray-900 hover:bg-gray-100/60 transition-all cursor-pointer text-center truncate"
                        >
                            {isSw ? 'Siku 30' : '30 Days'}
                        </button>
                        <button
                            type="button"
                            onClick={() => handleDatePreset('THIS_MONTH')}
                            className="px-2 sm:px-2.5 py-1.5 rounded-lg hover:text-gray-900 hover:bg-gray-100/60 transition-all cursor-pointer text-center truncate"
                        >
                            {isSw ? 'Mwezi Huu' : 'This Month'}
                        </button>
                    </div>

                    {/* Date Inputs */}
                    <div className="w-full md:w-auto flex flex-col sm:flex-row sm:items-center gap-2">
                        <div className="w-full sm:flex-1 md:flex-none min-w-0 flex items-center gap-2 px-3 py-2 bg-gray-50 rounded-xl border border-gray-100 hover:bg-gray-100 transition-colors group cursor-pointer relative">
                            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wide shrink-0">{isSw ? 'Kuanzia' : 'From'}</span>
                            <input 
                                type="date" 
                                value={startDate}
                                onChange={(e) => setStartDate(e.target.value)}
                                className="bg-transparent text-xs sm:text-sm font-semibold text-gray-900 outline-none cursor-pointer z-10 w-full min-w-0 flex-1"
                            />
                        </div>
                        <div className="hidden sm:block w-2.5 h-[2px] bg-gray-300 rounded-full shrink-0"></div>
                        <div className="w-full sm:flex-1 md:flex-none min-w-0 flex items-center gap-2 px-3 py-2 bg-gray-50 rounded-xl border border-gray-100 hover:bg-gray-100 transition-colors group cursor-pointer relative">
                            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wide shrink-0">{isSw ? 'Mpaka' : 'To'}</span>
                            <input 
                                type="date" 
                                value={endDate}
                                onChange={(e) => setEndDate(e.target.value)}
                                className="bg-transparent text-xs sm:text-sm font-semibold text-gray-900 outline-none cursor-pointer z-10 w-full min-w-0 flex-1"
                            />
                        </div>
                    </div>
                </div>
            </div>
        </div>
      </div>

      {/* Active Washer Filter Banner */}
      {selectedWasher !== 'all' && (
        <div className="w-full bg-cyan-50/90 border border-cyan-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs shadow-sm">
          <div className="flex flex-wrap items-center gap-2 text-cyan-950 font-medium">
            <span className="text-sm font-extrabold text-cyan-950 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-cyan-600 animate-pulse" />
              {isSw ? 'Muoshaji Aliyeteuliwa:' : 'Selected Washer:'}{' '}
              <span className="underline decoration-cyan-400 font-black">{selectedWasher}</span>
            </span>
            <span className="bg-white border border-cyan-200 text-cyan-800 px-2.5 py-1 rounded-xl font-bold shadow-2xs">
              {isSw ? 'Takwimu zimechujwa kwa muoshaji huyu' : 'Analytics filtered specifically for this washer'}
            </span>
            {washerStats.find(w => w.name.toLowerCase() === selectedWasher.toLowerCase()) && (
              <>
                <span className="bg-cyan-600 text-white px-2.5 py-1 rounded-xl font-extrabold shadow-2xs">
                  {washerStats.find(w => w.name.toLowerCase() === selectedWasher.toLowerCase())?.washesCount || 0} {isSw ? 'Osha / Magari' : 'Washes'} • {formatPrice(washerStats.find(w => w.name.toLowerCase() === selectedWasher.toLowerCase())?.revenue || 0)}
                </span>
                <span className="bg-emerald-600 text-white px-2.5 py-1 rounded-xl font-extrabold shadow-2xs">
                  {isSw ? 'Kamisheni:' : 'Commission:'} {formatPrice(washerStats.find(w => w.name.toLowerCase() === selectedWasher.toLowerCase())?.commission || 0)}
                </span>
              </>
            )}
          </div>
          <button
            onClick={() => setSelectedWasher('all')}
            className="px-3 py-1.5 bg-white border border-cyan-300 text-cyan-700 hover:bg-cyan-100 hover:text-cyan-900 font-bold rounded-xl transition-all shadow-xs flex items-center gap-1 cursor-pointer"
          >
            ✕ {isSw ? 'Ondoa Kichujio cha Muoshaji' : 'Clear Washer Filter'}
          </button>
        </div>
      )}

      {/* Cashier Podium */}
      {cashierStats.length > 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Gold */}
            {topCashiers[0] && (
                <div className="bg-gradient-to-br from-yellow-50 to-orange-50 p-6 rounded-3xl border border-yellow-100 shadow-sm relative overflow-hidden order-1 lg:order-2 lg:-mt-4 transform lg:scale-105 transition-transform">
                    <div className="absolute top-0 right-0 p-4 opacity-10">
                        <Trophy className="w-24 h-24 text-yellow-500" />
                    </div>
                    <div className="flex items-center space-x-3 mb-6 relative z-10">
                        <div className="w-12 h-12 rounded-full bg-yellow-100 flex items-center justify-center border-2 border-white shadow-sm">
                            <Medal className="w-6 h-6 text-yellow-600" />
                        </div>
                        <div>
                            <p className="text-xs font-bold text-yellow-600 uppercase tracking-wide">Top Performer</p>
                            <h3 className="text-xl font-bold text-gray-900">{topCashiers[0].name}</h3>
                        </div>
                    </div>
                    <div className="space-y-3 relative z-10">
                        <div className="flex justify-between items-center bg-white/60 p-3 rounded-xl">
                            <span className="text-sm font-medium text-gray-600">Filtered Revenue</span>
                            <span className="font-bold text-gray-900">{formatPrice(topCashiers[0].revenue)}</span>
                        </div>
                        <div className="flex justify-between items-center bg-white/60 p-3 rounded-xl">
                            <span className="text-sm font-medium text-gray-600">Sales Count</span>
                            <span className="font-bold text-gray-900">{topCashiers[0].salesCount}</span>
                        </div>
                    </div>
                </div>
            )}
            
            {/* Silver */}
            {topCashiers[1] && (
                <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm relative overflow-hidden order-2 lg:order-1">
                    <div className="flex items-center space-x-3 mb-6 relative z-10">
                        <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center border-2 border-white shadow-sm">
                            <span className="font-bold text-gray-400">2</span>
                        </div>
                        <div>
                            <p className="text-xs font-bold text-gray-400 uppercase tracking-wide">Runner Up</p>
                            <h3 className="text-lg font-bold text-gray-900">{topCashiers[1].name}</h3>
                        </div>
                    </div>
                    <div className="space-y-3 relative z-10">
                        <div className="flex justify-between items-center bg-gray-50 p-3 rounded-xl">
                            <span className="text-sm font-medium text-gray-600">Filtered Revenue</span>
                            <span className="font-bold text-gray-900">{formatPrice(topCashiers[1].revenue)}</span>
                        </div>
                        <div className="flex justify-between items-center bg-gray-50 p-3 rounded-xl">
                            <span className="text-sm font-medium text-gray-600">Sales Count</span>
                            <span className="font-bold text-gray-900">{topCashiers[1].salesCount}</span>
                        </div>
                    </div>
                </div>
            )}

            {/* Bronze */}
            {topCashiers[2] && (
                <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm relative overflow-hidden order-3">
                    <div className="flex items-center space-x-3 mb-6 relative z-10">
                        <div className="w-10 h-10 rounded-full bg-orange-50 flex items-center justify-center border-2 border-white shadow-sm">
                            <span className="font-bold text-orange-400">3</span>
                        </div>
                        <div>
                            <p className="text-xs font-bold text-orange-400 uppercase tracking-wide">Honorable Mention</p>
                            <h3 className="text-lg font-bold text-gray-900">{topCashiers[2].name}</h3>
                        </div>
                    </div>
                    <div className="space-y-3 relative z-10">
                        <div className="flex justify-between items-center bg-gray-50 p-3 rounded-xl">
                            <span className="text-sm font-medium text-gray-600">Filtered Revenue</span>
                            <span className="font-bold text-gray-900">{formatPrice(topCashiers[2].revenue)}</span>
                        </div>
                        <div className="flex justify-between items-center bg-gray-50 p-3 rounded-xl">
                            <span className="text-sm font-medium text-gray-600">Sales Count</span>
                            <span className="font-bold text-gray-900">{topCashiers[2].salesCount}</span>
                        </div>
                    </div>
                </div>
            )}
        </div>
      ) : (
          <div className="p-12 text-center bg-white rounded-3xl border border-dashed border-gray-200">
               <div className="w-16 h-16 bg-gray-50 rounded-full flex items-center justify-center mx-auto mb-4">
                   <Users className="w-8 h-8 text-gray-300" />
               </div>
               <h3 className="text-gray-900 font-bold mb-1">No Performance Data</h3>
               <p className="text-gray-500 text-sm">No sales found matching the current filters.</p>
          </div>
      )}
      
      {/* Customer Acquisition Spotlight */}
      {bestCustomerSaver && bestCustomerSaver.customersServed > 0 && (
          <div className="bg-gradient-to-r from-blue-500 to-indigo-600 rounded-3xl p-8 text-white shadow-lg shadow-blue-500/20 relative overflow-hidden">
               <div className="absolute top-0 right-0 p-8 opacity-10">
                    <Users className="w-40 h-40 text-white" />
                </div>
              <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
                  <div>
                      <div className="inline-flex items-center space-x-2 bg-white/20 backdrop-blur-md px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wide mb-3 border border-white/20">
                          <Users className="w-3 h-3" />
                          <span>Customer Champion</span>
                      </div>
                      <h2 className="text-2xl font-bold mb-1">{bestCustomerSaver.name}</h2>
                      <p className="text-blue-100 text-lg">Most registered customers served under current filters</p>
                  </div>
                  <div className="text-center md:text-right">
                      <p className="text-5xl font-bold tracking-tight">{bestCustomerSaver.customersServed}</p>
                      <p className="text-sm font-medium text-blue-100 uppercase tracking-wide mt-1">Customers Saved</p>
                  </div>
              </div>
          </div>
      )}

      {/* Washer Spotlight (Top Washer by Washes / Revenue) */}
      {(settings.businessType === 'CAR_WASH' || availableWashers.length > 0) && washerStats[0] && washerStats[0].washesCount > 0 && (
          <div className="bg-gradient-to-r from-cyan-600 via-teal-600 to-blue-600 rounded-3xl p-8 text-white shadow-lg shadow-cyan-500/20 relative overflow-hidden">
              <div className="absolute top-0 right-0 p-8 opacity-10">
                  <Sparkles className="w-40 h-40 text-white" />
              </div>
              <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
                  <div>
                      <div className="inline-flex items-center space-x-2 bg-white/20 backdrop-blur-md px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wide mb-3 border border-white/20">
                          <Sparkles className="w-3 h-3" />
                          <span>{isSw ? 'Kinara wa Kuosha Magari' : 'Top Washer Champion'}</span>
                      </div>
                      <h2 className="text-2xl font-bold mb-1">{washerStats[0].name}</h2>
                      <p className="text-cyan-100 text-sm sm:text-base">
                        {isSw 
                          ? `Muoshaji anayeongoza kwa kuosha magari mengi (${washerStats[0].washesCount} osha) na kuzalisha mapato ya ${formatPrice(washerStats[0].revenue)}`
                          : `Leading washer with ${washerStats[0].washesCount} vehicles washed and ${formatPrice(washerStats[0].revenue)} total wash revenue`}
                      </p>
                  </div>
                  <div className="flex items-center gap-6">
                      <div className="text-center md:text-right">
                          <p className="text-4xl sm:text-5xl font-extrabold tracking-tight">{washerStats[0].washesCount}</p>
                          <p className="text-xs font-medium text-cyan-100 uppercase tracking-wide mt-1">{isSw ? 'Magari Yaliyooshwa' : 'Vehicles Washed'}</p>
                      </div>
                      <div className="h-12 w-px bg-white/30 hidden sm:block"></div>
                      <div className="text-center md:text-right">
                          <p className="text-2xl sm:text-3xl font-extrabold tracking-tight">{formatPrice(washerStats[0].commission)}</p>
                          <p className="text-xs font-medium text-cyan-100 uppercase tracking-wide mt-1">{isSw ? 'Kamisheni ya Muoshaji' : 'Commission Earned'}</p>
                      </div>
                  </div>
              </div>
          </div>
      )}

      {/* Product Sales Trending Graph (Graph ya Trending ya Mauzo ya Bidhaa) */}
      <div className="bg-white p-6 sm:p-8 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 space-y-6">
        {/* Header & Controls */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-gray-100">
          <div className="flex items-start space-x-3">
            <div className="p-2.5 bg-blue-50 rounded-2xl text-blue-600 shrink-0">
              <TrendingUp className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h3 className="text-xl font-bold text-gray-900 tracking-tight">
                  {isSw ? 'Mwenendo wa Mauzo ya Bidhaa' : 'Product Sales Trending'}
                </h3>
                {selectedProduct !== 'all' && (
                  <span className="text-xs bg-blue-100 text-blue-700 px-2.5 py-0.5 rounded-full font-bold">
                    {selectedProductObj?.name || 'Selected Item'}
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-500 mt-1">
                {isSw 
                  ? `Grafu ya mwenendo wa mauzo (${salesTrendData.length} siku zilizochaguliwa)`
                  : `Visual trend of sales performance over the selected ${salesTrendData.length} days`}
              </p>
            </div>
          </div>

          {/* Interactive Graph Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {/* View Scope Toggle */}
            {selectedProduct === 'all' && trendingTopProducts.length > 0 && (
              <div className="bg-gray-100 p-1 rounded-xl flex items-center text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setTrendViewScope('TOP_PRODUCTS')}
                  className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                    trendViewScope === 'TOP_PRODUCTS' ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-600 hover:text-gray-900'
                  }`}
                  title={isSw ? 'Linganisha bidhaa 5 zinazoongoza' : 'Compare top 5 products'}
                >
                  <span className="flex items-center space-x-1">
                    <Layers className="w-3.5 h-3.5" />
                    <span>{isSw ? 'Bidhaa Top 5' : 'Top 5 Items'}</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setTrendViewScope('TOTAL')}
                  className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                    trendViewScope === 'TOTAL' ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-600 hover:text-gray-900'
                  }`}
                  title={isSw ? 'Jumla ya mauzo yote kwa pamoja' : 'Combined total sales curve'}
                >
                  <span className="flex items-center space-x-1">
                    <Activity className="w-3.5 h-3.5" />
                    <span>{isSw ? 'Jumla Kuu' : 'Overall Total'}</span>
                  </span>
                </button>
              </div>
            )}

            {/* Metric Toggle (Revenue vs Qty) */}
            <div className="bg-gray-100 p-1 rounded-xl flex items-center text-xs font-bold">
              <button
                type="button"
                onClick={() => setTrendMetric('REVENUE')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  trendMetric === 'REVENUE' ? 'bg-white text-green-600 shadow-sm' : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                <span className="flex items-center space-x-1">
                  <DollarSign className="w-3.5 h-3.5" />
                  <span>{isSw ? 'Mapato (TZS)' : 'Revenue'}</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => setTrendMetric('QTY')}
                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                  trendMetric === 'QTY' ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                <span className="flex items-center space-x-1">
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>{isSw ? 'Idadi (Vipande)' : 'Qty Sold'}</span>
                </span>
              </button>
            </div>

            {/* Chart Type Selector */}
            <div className="bg-gray-100 p-1 rounded-xl flex items-center text-xs font-bold">
              <button
                type="button"
                onClick={() => setTrendChartType('AREA')}
                className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                  trendChartType === 'AREA' ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500 hover:text-gray-900'
                }`}
                title={isSw ? 'Mchoro wa Eneo (Area)' : 'Area Chart'}
              >
                <Activity className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setTrendChartType('BAR')}
                className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                  trendChartType === 'BAR' ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500 hover:text-gray-900'
                }`}
                title={isSw ? 'Mchoro wa Nguzo (Bar)' : 'Bar Chart'}
              >
                <BarChart3 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setTrendChartType('LINE')}
                className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                  trendChartType === 'LINE' ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500 hover:text-gray-900'
                }`}
                title={isSw ? 'Mchoro wa Mistari (Line)' : 'Line Chart'}
              >
                <TrendingUp className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Quick Trend Summary KPI Chips */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-gray-50/80 p-3.5 rounded-2xl border border-gray-100">
            <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wide">
              {isSw ? 'Jumla ya Mapato' : 'Total Revenue'}
            </span>
            <p className="text-base sm:text-lg font-black text-gray-900 mt-0.5 truncate">
              {formatPrice(trendSummary.totalRev)}
            </p>
          </div>

          <div className="bg-gray-50/80 p-3.5 rounded-2xl border border-gray-100">
            <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wide">
              {isSw ? 'Jumla ya Vipande' : 'Total Units Sold'}
            </span>
            <p className="text-base sm:text-lg font-black text-blue-600 mt-0.5 truncate">
              {trendSummary.totalQ} {isSw ? 'vipande' : 'units'}
            </p>
          </div>

          <div className="bg-gray-50/80 p-3.5 rounded-2xl border border-gray-100">
            <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wide">
              {isSw ? 'Wastani kwa Siku' : 'Daily Average'}
            </span>
            <p className="text-base sm:text-lg font-black text-gray-900 mt-0.5 truncate">
              {trendMetric === 'REVENUE' ? formatPrice(trendSummary.avgDailyRev) : `${Math.round(trendSummary.avgDailyQty)} units/day`}
            </p>
          </div>

          <div className="bg-amber-50/60 p-3.5 rounded-2xl border border-amber-100">
            <span className="text-[11px] font-bold text-amber-600 uppercase tracking-wide flex items-center space-x-1">
              <Sparkles className="w-3 h-3" />
              <span>{isSw ? 'Siku ya Mauzo ya Juu' : 'Peak Sales Day'}</span>
            </span>
            <p className="text-xs sm:text-sm font-black text-gray-900 mt-0.5 truncate" title={trendSummary.peakDay.formattedDate || 'N/A'}>
              {trendSummary.peakDay.formattedDate || (isSw ? 'Hakuna' : 'None')}
              {trendSummary.peakDay.revenue > 0 && (
                <span className="text-xs text-amber-700 font-semibold ml-1">
                  ({formatPrice(trendSummary.peakDay.revenue)})
                </span>
              )}
            </p>
          </div>
        </div>

        {/* Recharts Canvas */}
        <div className="w-full h-80 pt-2">
          {salesTrendData.length === 0 || trendSummary.totalRev === 0 ? (
            <div className="w-full h-full flex flex-col items-center justify-center text-center bg-gray-50/50 rounded-2xl border border-dashed border-gray-200">
              <BarChart3 className="w-12 h-12 text-gray-300 mb-2" />
              <p className="text-sm font-bold text-gray-600">
                {isSw ? 'Hakuna mauzo katika kipindi hiki' : 'No sales recorded in this period'}
              </p>
              <p className="text-xs text-gray-400 mt-1 max-w-sm">
                {isSw ? 'Chagua tarehe tofauti au ondoa vichujio kuona mwenendo wa mauzo' : 'Select a wider date range or clear filters to view sales trends'}
              </p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              {trendChartType === 'BAR' ? (
                <BarChart data={salesTrendData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F3F4F6" />
                  <XAxis 
                    dataKey="formattedDate" 
                    tick={{ fontSize: 11, fill: '#9CA3AF', fontWeight: 600 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis 
                    tick={{ fontSize: 11, fill: '#9CA3AF', fontWeight: 600 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => trendMetric === 'REVENUE' ? (v >= 1000000 ? `${(v/1000000).toFixed(1)}M` : v >= 1000 ? `${(v/1000).toFixed(0)}k` : `${v}`) : `${v}`}
                  />
                  <Tooltip 
                    content={({ active, payload, label }) => {
                      if (active && payload && payload.length) {
                        const curPoint = payload[0]?.payload;
                        return (
                          <div className="bg-white p-3 rounded-2xl shadow-xl border border-gray-100 text-xs min-w-[200px] z-50">
                            <p className="font-bold text-gray-900 mb-2 border-b border-gray-100 pb-1 flex justify-between items-center">
                              <span>{curPoint?.date}</span>
                              <span className="text-[10px] text-gray-400 font-mono">{label}</span>
                            </p>
                            <div className="space-y-1.5">
                              <div className="flex justify-between items-center font-bold text-gray-900">
                                <span>{isSw ? 'Jumla ya Siku:' : 'Daily Total:'}</span>
                                <span className={trendMetric === 'REVENUE' ? 'text-green-600 font-black' : 'text-blue-600 font-black'}>
                                  {trendMetric === 'REVENUE' ? formatPrice(curPoint?.totalRevenue) : `${curPoint?.totalQty} units`}
                                </span>
                              </div>
                              {trendViewScope === 'TOP_PRODUCTS' && selectedProduct === 'all' && (
                                <div className="pt-2 border-t border-gray-100 space-y-1">
                                  {trendingTopProducts.map(tp => {
                                    const val = trendMetric === 'REVENUE' ? curPoint[`rev_${tp.id}`] : curPoint[`qty_${tp.id}`];
                                    if (!val) return null;
                                    return (
                                      <div key={tp.id} className="flex justify-between items-center text-[11px]">
                                        <span className="flex items-center space-x-1.5 truncate max-w-[130px]" title={tp.name}>
                                          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: productColorMap[tp.id] }}></span>
                                          <span className="truncate text-gray-600">{tp.name}</span>
                                        </span>
                                        <span className="font-bold text-gray-900">
                                          {trendMetric === 'REVENUE' ? formatPrice(val) : `${val} pcs`}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  {trendViewScope === 'TOTAL' || selectedProduct !== 'all' ? (
                    <Bar 
                      dataKey={trendMetric === 'REVENUE' ? 'totalRevenue' : 'totalQty'} 
                      fill="#007AFF" 
                      radius={[6, 6, 0, 0]} 
                      name={isSw ? 'Jumla ya Mauzo' : 'Total Sales'}
                    />
                  ) : (
                    trendingTopProducts.map(tp => (
                      <Bar 
                        key={tp.id} 
                        dataKey={trendMetric === 'REVENUE' ? `rev_${tp.id}` : `qty_${tp.id}`} 
                        fill={productColorMap[tp.id] || '#007AFF'} 
                        radius={[4, 4, 0, 0]} 
                        name={tp.name} 
                        stackId={trendViewScope === 'TOP_PRODUCTS' ? 'products' : undefined}
                      />
                    ))
                  )}
                </BarChart>
              ) : trendChartType === 'LINE' ? (
                <LineChart data={salesTrendData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F3F4F6" />
                  <XAxis 
                    dataKey="formattedDate" 
                    tick={{ fontSize: 11, fill: '#9CA3AF', fontWeight: 600 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis 
                    tick={{ fontSize: 11, fill: '#9CA3AF', fontWeight: 600 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => trendMetric === 'REVENUE' ? (v >= 1000000 ? `${(v/1000000).toFixed(1)}M` : v >= 1000 ? `${(v/1000).toFixed(0)}k` : `${v}`) : `${v}`}
                  />
                  <Tooltip 
                    content={({ active, payload, label }) => {
                      if (active && payload && payload.length) {
                        const curPoint = payload[0]?.payload;
                        return (
                          <div className="bg-white p-3 rounded-2xl shadow-xl border border-gray-100 text-xs min-w-[200px] z-50">
                            <p className="font-bold text-gray-900 mb-2 border-b border-gray-100 pb-1 flex justify-between items-center">
                              <span>{curPoint?.date}</span>
                              <span className="text-[10px] text-gray-400 font-mono">{label}</span>
                            </p>
                            <div className="space-y-1.5">
                              <div className="flex justify-between items-center font-bold text-gray-900">
                                <span>{isSw ? 'Jumla ya Siku:' : 'Daily Total:'}</span>
                                <span className={trendMetric === 'REVENUE' ? 'text-green-600 font-black' : 'text-blue-600 font-black'}>
                                  {trendMetric === 'REVENUE' ? formatPrice(curPoint?.totalRevenue) : `${curPoint?.totalQty} units`}
                                </span>
                              </div>
                              {trendViewScope === 'TOP_PRODUCTS' && selectedProduct === 'all' && (
                                <div className="pt-2 border-t border-gray-100 space-y-1">
                                  {trendingTopProducts.map(tp => {
                                    const val = trendMetric === 'REVENUE' ? curPoint[`rev_${tp.id}`] : curPoint[`qty_${tp.id}`];
                                    if (!val) return null;
                                    return (
                                      <div key={tp.id} className="flex justify-between items-center text-[11px]">
                                        <span className="flex items-center space-x-1.5 truncate max-w-[130px]" title={tp.name}>
                                          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: productColorMap[tp.id] }}></span>
                                          <span className="truncate text-gray-600">{tp.name}</span>
                                        </span>
                                        <span className="font-bold text-gray-900">
                                          {trendMetric === 'REVENUE' ? formatPrice(val) : `${val} pcs`}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  {trendViewScope === 'TOTAL' || selectedProduct !== 'all' ? (
                    <Line 
                      type="monotone" 
                      dataKey={trendMetric === 'REVENUE' ? 'totalRevenue' : 'totalQty'} 
                      stroke="#007AFF" 
                      strokeWidth={3} 
                      dot={{ r: 3, fill: '#007AFF' }} 
                      activeDot={{ r: 6 }} 
                      name={isSw ? 'Jumla ya Mauzo' : 'Total Sales'}
                    />
                  ) : (
                    trendingTopProducts.map(tp => (
                      <Line 
                        key={tp.id} 
                        type="monotone" 
                        dataKey={trendMetric === 'REVENUE' ? `rev_${tp.id}` : `qty_${tp.id}`} 
                        stroke={productColorMap[tp.id] || '#007AFF'} 
                        strokeWidth={2.5} 
                        dot={{ r: 2 }} 
                        activeDot={{ r: 5 }} 
                        name={tp.name} 
                      />
                    ))
                  )}
                </LineChart>
              ) : (
                <AreaChart data={salesTrendData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="totalRevenueGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#007AFF" stopOpacity={0.4}/>
                      <stop offset="95%" stopColor="#007AFF" stopOpacity={0.0}/>
                    </linearGradient>
                    <linearGradient id="totalQtyGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#34C759" stopOpacity={0.4}/>
                      <stop offset="95%" stopColor="#34C759" stopOpacity={0.0}/>
                    </linearGradient>
                    {trendingTopProducts.map((tp, i) => {
                      const color = productColorMap[tp.id] || productColors[i % productColors.length];
                      return (
                        <linearGradient key={`grad_${tp.id}`} id={`grad_${tp.id}`} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={color} stopOpacity={0.35}/>
                          <stop offset="95%" stopColor={color} stopOpacity={0.0}/>
                        </linearGradient>
                      );
                    })}
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F3F4F6" />
                  <XAxis 
                    dataKey="formattedDate" 
                    tick={{ fontSize: 11, fill: '#9CA3AF', fontWeight: 600 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis 
                    tick={{ fontSize: 11, fill: '#9CA3AF', fontWeight: 600 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => trendMetric === 'REVENUE' ? (v >= 1000000 ? `${(v/1000000).toFixed(1)}M` : v >= 1000 ? `${(v/1000).toFixed(0)}k` : `${v}`) : `${v}`}
                  />
                  <Tooltip 
                    content={({ active, payload, label }) => {
                      if (active && payload && payload.length) {
                        const curPoint = payload[0]?.payload;
                        return (
                          <div className="bg-white p-3 rounded-2xl shadow-xl border border-gray-100 text-xs min-w-[200px] z-50">
                            <p className="font-bold text-gray-900 mb-2 border-b border-gray-100 pb-1 flex justify-between items-center">
                              <span>{curPoint?.date}</span>
                              <span className="text-[10px] text-gray-400 font-mono">{label}</span>
                            </p>
                            <div className="space-y-1.5">
                              <div className="flex justify-between items-center font-bold text-gray-900">
                                <span>{isSw ? 'Jumla ya Siku:' : 'Daily Total:'}</span>
                                <span className={trendMetric === 'REVENUE' ? 'text-green-600 font-black' : 'text-blue-600 font-black'}>
                                  {trendMetric === 'REVENUE' ? formatPrice(curPoint?.totalRevenue) : `${curPoint?.totalQty} units`}
                                </span>
                              </div>
                              {trendViewScope === 'TOP_PRODUCTS' && selectedProduct === 'all' && (
                                <div className="pt-2 border-t border-gray-100 space-y-1">
                                  {trendingTopProducts.map(tp => {
                                    const val = trendMetric === 'REVENUE' ? curPoint[`rev_${tp.id}`] : curPoint[`qty_${tp.id}`];
                                    if (!val) return null;
                                    return (
                                      <div key={tp.id} className="flex justify-between items-center text-[11px]">
                                        <span className="flex items-center space-x-1.5 truncate max-w-[130px]" title={tp.name}>
                                          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: productColorMap[tp.id] }}></span>
                                          <span className="truncate text-gray-600">{tp.name}</span>
                                        </span>
                                        <span className="font-bold text-gray-900">
                                          {trendMetric === 'REVENUE' ? formatPrice(val) : `${val} pcs`}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  {trendViewScope === 'TOTAL' || selectedProduct !== 'all' ? (
                    <Area 
                      type="monotone" 
                      dataKey={trendMetric === 'REVENUE' ? 'totalRevenue' : 'totalQty'} 
                      stroke={trendMetric === 'REVENUE' ? '#007AFF' : '#34C759'} 
                      strokeWidth={2.5}
                      fillOpacity={1} 
                      fill={trendMetric === 'REVENUE' ? "url(#totalRevenueGradient)" : "url(#totalQtyGradient)"} 
                      name={isSw ? 'Jumla ya Mauzo' : 'Total Sales'}
                    />
                  ) : (
                    trendingTopProducts.map(tp => (
                      <Area 
                        key={tp.id} 
                        type="monotone" 
                        dataKey={trendMetric === 'REVENUE' ? `rev_${tp.id}` : `qty_${tp.id}`} 
                        stroke={productColorMap[tp.id] || '#007AFF'} 
                        strokeWidth={2}
                        fillOpacity={1} 
                        fill={`url(#grad_${tp.id})`} 
                        name={tp.name} 
                      />
                    ))
                  )}
                </AreaChart>
              )}
            </ResponsiveContainer>
          )}
        </div>

        {/* Trending Top Products Interactive Legend / Filter Chips */}
        {trendingTopProducts.length > 0 && selectedProduct === 'all' && (
          <div className="pt-2 border-t border-gray-100">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wide">
                {isSw ? 'Bidhaa Zinazoongoza kwa Mwenendo' : 'Top Trending Products in Period'}
              </span>
              <span className="text-[10px] text-gray-400">
                {isSw ? 'Bofya bidhaa kuchuja' : 'Click product to filter'}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {trendingTopProducts.map((p, idx) => {
                const color = productColorMap[p.id] || productColors[idx % productColors.length];
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedProduct(p.id)}
                    className="flex items-center space-x-2 px-3 py-1.5 rounded-xl border border-gray-200 hover:border-blue-400 bg-white hover:bg-blue-50/50 transition-all text-xs cursor-pointer group"
                    title={isSw ? `Chuja tu kwa ${p.name}` : `Filter only by ${p.name}`}
                  >
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: color }}></span>
                    <span className="font-bold text-gray-800 group-hover:text-blue-600 truncate max-w-[140px]">{p.name}</span>
                    <span className="text-[10px] font-semibold text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded-md">
                      {trendMetric === 'REVENUE' ? formatPrice(p.revenue) : `${p.qty} pcs`}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Product Analytics */}
      {productStats.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <div className="bg-white p-8 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100">
                <div className="flex items-center space-x-3 mb-8">
                    <div className="p-2 bg-blue-50 rounded-lg">
                        <ShoppingBag className="w-5 h-5 text-[#007AFF]" />
                    </div>
                    <h3 className="text-xl font-bold text-gray-900">Most Sold (Qty)</h3>
                </div>
                
                <div className="space-y-6">
                    {topProducts.map((product, idx) => {
                        const maxQty = topProducts[0].qty;
                        const percent = (product.qty / maxQty) * 100;
                        
                        return (
                            <div key={product.id}>
                                <div className="flex justify-between items-end mb-2">
                                    <span className="font-semibold text-gray-700 text-sm flex items-center">
                                        <span className="w-5 text-gray-400 text-xs font-normal">#{idx + 1}</span>
                                        {product.name}
                                    </span>
                                    <span className="font-bold text-gray-900">{product.qty} units</span>
                                </div>
                                <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
                                    <div 
                                            className="h-full bg-[#007AFF] rounded-full transition-all duration-1000 ease-out"
                                            style={{ width: `${percent}%` }}
                                    ></div>
                                </div>
                            </div>
                        )
                    })}
                </div>
            </div>

            <div className="bg-white p-8 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100">
                <div className="flex items-center space-x-3 mb-8">
                    <div className="p-2 bg-green-50 rounded-lg">
                        <DollarSign className="w-5 h-5 text-green-600" />
                    </div>
                    <h3 className="text-xl font-bold text-gray-900">Top Revenue Generators</h3>
                </div>
                
                <div className="space-y-6">
                    {topRevenueProducts.map((product, idx) => {
                        const maxRev = topRevenueProducts[0].revenue;
                        const percent = (product.revenue / maxRev) * 100;
                        
                        return (
                            <div key={product.id}>
                                <div className="flex justify-between items-end mb-2">
                                    <span className="font-semibold text-gray-700 text-sm flex items-center">
                                        <span className="w-5 text-gray-400 text-xs font-normal">#{idx + 1}</span>
                                        {product.name}
                                    </span>
                                    <span className="font-bold text-gray-900">{formatPrice(product.revenue)}</span>
                                </div>
                                <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
                                    <div 
                                            className="h-full bg-green-500 rounded-full transition-all duration-1000 ease-out"
                                            style={{ width: `${percent}%` }}
                                    ></div>
                                </div>
                            </div>
                        )
                    })}
                </div>
            </div>
        </div>
      )}
      
      {/* Detailed Washers Table (Car Wash / Washers Performance) */}
      {(settings.businessType === 'CAR_WASH' || washerStats.length > 0) && (
        <div className="bg-white rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] overflow-hidden border border-gray-100">
            <div className="p-6 border-b border-gray-100 bg-cyan-50/40 backdrop-blur-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
               <div className="flex items-center space-x-3">
                  <div className="p-2.5 bg-cyan-100/80 rounded-2xl text-cyan-700">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-gray-900 text-lg">
                      {isSw ? 'Utendaji wa Waoshaji Magari' : 'Car Washers Performance'}
                    </h3>
                    <p className="text-xs text-gray-500">
                      {isSw ? 'Takwimu za osha, magari, kamisheni na mapato kwa kila muoshaji' : 'Washes, vehicle counts, commissions, and revenue by washer'}
                    </p>
                  </div>
               </div>
               {selectedWasher !== 'all' && (
                   <span className="text-xs bg-cyan-100 text-cyan-800 px-3 py-1.5 rounded-xl font-bold border border-cyan-200">
                     {isSw ? 'Kichujio cha Muoshaji: ' : 'Washer Filter: '}{selectedWasher}
                   </span>
               )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                  <thead className="bg-gray-50 text-gray-500 font-semibold text-xs uppercase tracking-wider border-b border-gray-100">
                      <tr>
                          <th className="px-6 py-4 pl-8">{isSw ? 'Jina la Muoshaji' : 'Washer Name'}</th>
                          <th className="px-6 py-4 text-center">{isSw ? 'Magari / Osha' : 'Washes / Vehicles'}</th>
                          <th className="px-6 py-4 text-center">{isSw ? 'Magari Yaliyorekodiwa' : 'Vehicles Logged'}</th>
                          <th className="px-6 py-4 text-right">{isSw ? 'Kamisheni ya Muoshaji' : 'Commission Earned'}</th>
                          <th className="px-6 py-4 text-right pr-8">{isSw ? 'Mapato ya Osha' : 'Wash Revenue'}</th>
                      </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                      {washerStats.length > 0 ? (
                          washerStats.map((stat, idx) => (
                              <tr 
                                key={stat.name} 
                                className={`transition-colors cursor-pointer ${
                                  selectedWasher === stat.name ? 'bg-cyan-50/70' : 'hover:bg-gray-50/50'
                                }`}
                                onClick={() => setSelectedWasher(selectedWasher === stat.name ? 'all' : stat.name)}
                                title={isSw ? 'Bofya kuchuja au kuondoa chujio' : 'Click to filter or toggle'}
                              >
                                  <td className="px-6 py-4 pl-8 font-semibold text-gray-900 flex items-center">
                                      <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs mr-3 font-bold ${
                                          idx === 0 ? 'bg-yellow-100 text-yellow-700' :
                                          idx === 1 ? 'bg-gray-100 text-gray-600' :
                                          idx === 2 ? 'bg-orange-100 text-orange-700' :
                                          'text-gray-400'
                                      }`}>
                                          {idx + 1}
                                      </span>
                                      <div>
                                        <div className="flex items-center gap-2">
                                          <span>{stat.name}</span>
                                          {selectedWasher === stat.name && (
                                            <span className="text-[10px] bg-cyan-600 text-white px-2 py-0.5 rounded-full font-bold">
                                              {isSw ? 'Chaguo Amilifu' : 'Active Filter'}
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                  </td>
                                  <td className="px-6 py-4 text-center text-gray-800 font-bold">{stat.washesCount}</td>
                                  <td className="px-6 py-4 text-center text-gray-600 font-medium">{stat.vehiclesServed}</td>
                                  <td className="px-6 py-4 text-right text-emerald-600 font-bold">{formatPrice(stat.commission)}</td>
                                  <td className="px-6 py-4 text-right pr-8 font-extrabold text-gray-900">{formatPrice(stat.revenue)}</td>
                              </tr>
                          ))
                      ) : (
                          <tr>
                              <td colSpan={5} className="px-6 py-8 text-center text-gray-400">
                                  {isSw ? 'Hakuna rekodi za waoshaji zilizopatikana kwa vichujio hivi.' : 'No washer performance records found for current filters.'}
                              </td>
                          </tr>
                      )}
                  </tbody>
              </table>
            </div>
        </div>
      )}

      {/* Detailed Cashier Table */}
      <div className="bg-white rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] overflow-hidden border border-gray-100">
          <div className="p-6 border-b border-gray-100 bg-gray-50/50 backdrop-blur-xl flex justify-between items-center">
             <h3 className="font-bold text-gray-900">Detailed Performance Metrics</h3>
             {isFiltered && (
                 <span className="text-xs bg-blue-50 text-[#007AFF] px-2 py-1 rounded-lg font-bold">Filtered View</span>
             )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
                <thead className="bg-gray-50 text-gray-500 font-semibold text-xs uppercase tracking-wider border-b border-gray-100">
                    <tr>
                        <th className="px-6 py-4 pl-8">Cashier Name</th>
                        <th className="px-6 py-4 text-center">Relevant Transactions</th>
                        <th className="px-6 py-4 text-center">Customers Saved</th>
                        <th className="px-6 py-4 text-right pr-8">Relevant Revenue</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                    {displayCashierStats.length > 0 ? (
                        displayCashierStats.map((stat, idx) => (
                            <tr key={stat.name} className="hover:bg-gray-50/50 transition-colors">
                                <td className="px-6 py-4 pl-8 font-semibold text-gray-900 flex items-center">
                                    <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs mr-3 font-bold ${
                                        idx === 0 ? 'bg-yellow-100 text-yellow-700' :
                                        idx === 1 ? 'bg-gray-100 text-gray-600' :
                                        idx === 2 ? 'bg-orange-100 text-orange-700' :
                                        'text-gray-400'
                                    }`}>
                                        {idx + 1}
                                    </span>
                                    {stat.name}
                                </td>
                                <td className="px-6 py-4 text-center text-gray-600 font-medium">{stat.salesCount}</td>
                                <td className="px-6 py-4 text-center text-gray-600 font-medium">{stat.customersServed}</td>
                                <td className="px-6 py-4 text-right pr-8 font-bold text-gray-900">{formatPrice(stat.revenue)}</td>
                            </tr>
                        ))
                    ) : (
                        <tr>
                            <td colSpan={4} className="px-6 py-8 text-center text-gray-400">
                                No performance data available for selected filters.
                            </td>
                        </tr>
                    )}
                </tbody>
            </table>
          </div>
          {/* Pagination Footer */}
          {itemsPerPage !== 'all' && cashierStats.length > 0 && (
            <div className="flex justify-between items-center px-6 py-4 border-t border-gray-100 bg-gray-50/50">
                <span className="text-xs text-gray-500 font-medium">
                    Showing {startIndex + 1} to {Math.min(startIndex + itemsPerPage, cashierStats.length)} of {cashierStats.length} entries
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

export default Performance;