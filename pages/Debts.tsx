import React, { useState, useMemo, useEffect } from 'react';
import { useStore } from '../context/StoreContext';
import { Sale, PaymentMethod, Customer } from '../types';
import { 
  Search, 
  Printer, 
  FileText, 
  FileSpreadsheet, 
  ChevronDown, 
  ChevronRight,
  ChevronLeft,
  DollarSign, 
  Calendar, 
  User, 
  CheckCircle, 
  AlertCircle, 
  X, 
  Banknote, 
  CreditCard, 
  Smartphone,
  Wallet,
  Clock,
  ArrowRight,
  History,
  Info
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';

const Debts: React.FC = () => {
  const { 
    sales, 
    customers, 
    updateSale, 
    formatPrice, 
    settings, 
    getLocalDate, 
    t, 
    showAlert 
  } = useStore();

  const todayStr = getLocalDate(new Date());

  // Filters State
  const [startDate, setStartDate] = useState(todayStr);
  const [endDate, setEndDate] = useState(todayStr);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'UNPAID' | 'REDUCED' | 'PAID'>('ALL');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('all');
  
  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  
  // Row Expand State
  const [expandedSaleId, setExpandedSaleId] = useState<string | null>(null);

  // Payment Modal State
  const [payingSale, setPayingSale] = useState<Sale | null>(null);
  const [paymentType, setPaymentType] = useState<'FULL' | 'PARTIAL'>('FULL');
  const [partialPaymentAmount, setPartialPaymentAmount] = useState<string>('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>(PaymentMethod.CASH);
  const [payChannel, setPayChannel] = useState('');
  const [paymentInstructions, setPaymentInstructions] = useState('');

  // Pre-select first payment channel if mobile or card is selected for debt payment
  useEffect(() => {
    if (payMethod === PaymentMethod.MOBILE) {
      const channels = settings.mobilePaymentChannels || ['Mpesa', 'Tigopesa', 'Halopesa', 'AirtelMoney'];
      if (channels.length > 0 && !channels.includes(payChannel)) {
        setPayChannel(channels[0]);
      }
    } else if (payMethod === PaymentMethod.CARD) {
      const providers = settings.cardPaymentProviders || ['NMB', 'CRDB', 'NBC'];
      if (providers.length > 0 && !providers.includes(payChannel)) {
        setPayChannel(providers[0]);
      }
    } else {
      setPayChannel('');
    }
  }, [payMethod, settings.mobilePaymentChannels, settings.cardPaymentProviders]);

  // Receipt Modal State (For printing paid debt receipt)
  const [printedReceipt, setPrintedReceipt] = useState<Sale | null>(null);

  // Filter Sales to only include formal Debt transactions
  const debtSales = useMemo(() => {
    return sales.filter(sale => sale.isDebt === true || sale.status === 'DEBT' || sale.paymentMethod === PaymentMethod.DEBT);
  }, [sales]);

  // Aggregate stats across ALL dates/customers for quick high-level summary (or filtered, let's show overall quick summary)
  const overallStats = useMemo(() => {
    let totalUnpaid = 0;
    let totalPaid = 0;
    const uniqueDebtors = new Set<string>();

    debtSales.forEach(sale => {
      const remaining = sale.totalAmount - (sale.amountPaidSoFar || 0);
      const paid = sale.amountPaidSoFar || 0;
      
      if (sale.status === 'DEBT') {
        totalUnpaid += remaining;
        totalPaid += paid;
        if (sale.customerId) uniqueDebtors.add(sale.customerId);
      } else {
        totalPaid += sale.totalAmount;
      }
    });

    return {
      totalUnpaid,
      totalPaid,
      debtorsCount: uniqueDebtors.size,
    };
  }, [debtSales]);

  // Apply filters to debts list
  const filteredDebts = useMemo(() => {
    return debtSales.filter(sale => {
      // Date filter
      const saleDateStr = getLocalDate(new Date(sale.date));
      const matchesDate = saleDateStr >= startDate && saleDateStr <= endDate;

      // Status filter
      const isUnpaid = sale.status === 'DEBT';
      const isReduced = isUnpaid && !!sale.amountPaidSoFar && sale.amountPaidSoFar > 0;
      
      const matchesStatus = 
        statusFilter === 'ALL' ||
        (statusFilter === 'UNPAID' && isUnpaid && !isReduced) ||
        (statusFilter === 'REDUCED' && isReduced) ||
        (statusFilter === 'PAID' && !isUnpaid);

      // Customer filter
      const matchesCustomer = 
        selectedCustomerId === 'all' || 
        sale.customerId === selectedCustomerId;

      // Search term filter (searches customer name, order ID, cashier)
      const customer = customers.find(c => c.id === sale.customerId);
      const customerName = customer ? customer.name : (settings.language === 'sw' ? 'Wateja Ambao hawajasajiliwa' : 'Walk-in Customer');
      const matchesSearch = 
        sale.id.toLowerCase().includes(searchTerm.toLowerCase()) || 
        customerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        sale.cashierName.toLowerCase().includes(searchTerm.toLowerCase());

      return matchesDate && matchesStatus && matchesCustomer && matchesSearch;
    }).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [debtSales, startDate, endDate, statusFilter, selectedCustomerId, searchTerm, customers, getLocalDate, settings.language]);

  // Reset pagination when filter/search changes
  useEffect(() => {
    setCurrentPage(1);
  }, [startDate, endDate, searchTerm, statusFilter, selectedCustomerId, pageSize]);

  // Paginated Debts
  const paginatedDebts = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredDebts.slice(start, start + pageSize);
  }, [filteredDebts, currentPage, pageSize]);

  const totalPages = useMemo(() => {
    return Math.ceil(filteredDebts.length / pageSize) || 1;
  }, [filteredDebts, pageSize]);

  // Handle debt settlement or reduction
  const handleSettleDebt = () => {
    if (!payingSale) return;

    const remainingDebt = payingSale.totalAmount - (payingSale.amountPaidSoFar || 0);
    const isFullPay = paymentType === 'FULL';
    const amountToPay = isFullPay ? remainingDebt : parseFloat(partialPaymentAmount);

    if (isNaN(amountToPay) || amountToPay <= 0) {
      showAlert(
        settings.language === 'sw' ? 'Kiasi Batili' : 'Invalid Amount',
        settings.language === 'sw' 
          ? 'Tafadhali weka kiasi halali cha malipo.' 
          : 'Please enter a valid payment amount.'
      );
      return;
    }

    if (amountToPay > remainingDebt + 0.01) {
      showAlert(
        settings.language === 'sw' ? 'Mlipuko wa Kiasi' : 'Exceeds Debt',
        settings.language === 'sw' 
          ? `Kiasi ulichoweka kimezidi deni lililobaki la ${formatPrice(remainingDebt)}.` 
          : `Amount entered exceeds the remaining debt of ${formatPrice(remainingDebt)}.`
      );
      return;
    }

    const currentPaid = (payingSale.amountPaidSoFar || 0) + amountToPay;
    // Account for floating point rounding
    const isNowFullyPaid = isFullPay || (currentPaid >= payingSale.totalAmount - 0.01);

    const paymentRecord = {
      date: new Date().toISOString(),
      amount: amountToPay,
      paymentMethod: payMethod,
      paymentChannel: (payMethod === PaymentMethod.MOBILE || payMethod === PaymentMethod.CARD) ? payChannel : undefined,
      notes: paymentInstructions || (settings.language === 'sw' ? (isFullPay ? 'Malipo yote ya Deni' : 'Deni limepunguzwa') : (isFullPay ? 'Full debt clearance' : 'Partial reduction'))
    };

    const updatedSale: Sale = {
      ...payingSale,
      status: isNowFullyPaid ? 'COMPLETED' : 'DEBT',
      paymentMethod: isNowFullyPaid ? payMethod : payingSale.paymentMethod,
      paymentChannel: isNowFullyPaid ? ((payMethod === PaymentMethod.MOBILE || payMethod === PaymentMethod.CARD) ? payChannel : undefined) : payingSale.paymentChannel,
      amountTendered: isNowFullyPaid ? payingSale.totalAmount : (payingSale.amountTendered || 0),
      change: 0,
      amountPaidSoFar: currentPaid,
      debtPayments: [...(payingSale.debtPayments || []), paymentRecord]
    };

    updateSale(updatedSale);

    showAlert(
      settings.language === 'sw' ? 'Malipo Yamefanikiwa' : 'Payment Registered',
      settings.language === 'sw' 
        ? (isNowFullyPaid 
            ? `Deni la ankara #${payingSale.id} limeandikishwa kama limelipwa kikamilifu.`
            : `Deni la ankara #${payingSale.id} limepunguzwa kwa kiasi cha ${formatPrice(amountToPay)}.`
          )
        : (isNowFullyPaid
            ? `Debt for invoice #${payingSale.id} has been registered as fully paid.`
            : `Debt for invoice #${payingSale.id} has been reduced by ${formatPrice(amountToPay)}.`
          )
    );

    const checkReceipt = { ...updatedSale };
    setPayingSale(null);
    setPaymentInstructions('');
    setPartialPaymentAmount('');
    setPaymentType('FULL');
    setPayChannel('');

    // Trigger printing receipt
    setPrintedReceipt(checkReceipt);
  };

  // Export to PDF
  const handleExportPDF = () => {
    const doc = new jsPDF();
    if (settings.logoUrl) {
      try { doc.addImage(settings.logoUrl, 14, 10, 20, 20); } catch (e) { console.warn(e); }
    }
    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.text(settings.storeName, 40, 18);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(settings.storeAddress, 40, 24);
    
    doc.setLineWidth(0.5);
    doc.line(14, 35, 196, 35);
    
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.text(settings.language === 'sw' ? "Ripoti ya Moduli ya Madeni" : "Debt Module Report", 14, 45);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(`Period: ${startDate} to ${endDate}`, 14, 51);

    const tableData = filteredDebts.map(s => {
      const customerName = customers.find(c => c.id === s.customerId)?.name || 'Guest';
      const statusText = s.status === 'DEBT' 
        ? ((s.amountPaidSoFar && s.amountPaidSoFar > 0) 
          ? (settings.language === 'sw' ? 'LIMEPUNGUZWA' : 'REDUCED')
          : (settings.language === 'sw' ? 'DENI' : 'UNPAID')) 
        : (settings.language === 'sw' ? 'IMELIPWA' : 'PAID');
      
      const unpaidBaki = s.totalAmount - (s.amountPaidSoFar || 0);

      return [
        s.id,
        new Date(s.date).toLocaleDateString(),
        customerName,
        formatPrice(s.totalAmount),
        formatPrice(s.amountPaidSoFar || 0),
        formatPrice(unpaidBaki),
        statusText
      ];
    });

    autoTable(doc, {
      startY: 58,
      head: [[
        settings.language === 'sw' ? 'Namba' : 'Order ID', 
        settings.language === 'sw' ? 'Tarehe' : 'Date', 
        settings.language === 'sw' ? 'Mteja' : 'Customer', 
        settings.language === 'sw' ? 'Jumla ya Ankara' : 'Total Invoice', 
        settings.language === 'sw' ? 'Kiasi Kimelipwa' : 'Paid So Far', 
        settings.language === 'sw' ? 'Baki ya Deni' : 'Remaining', 
        settings.language === 'sw' ? 'Hali' : 'Status'
      ]],
      body: tableData,
      theme: 'striped',
    });

    doc.save(`debts_report_${startDate}_${endDate}.pdf`);
  };

  // Export to Excel
  const handleExportExcel = () => {
    const data = filteredDebts.map(s => {
      const customerName = customers.find(c => c.id === s.customerId)?.name || 'Guest';
      return {
        'Order ID': s.id,
        'Date': new Date(s.date).toLocaleDateString(),
        'Customer': customerName,
        'Total Invoice Amount': s.totalAmount,
        'Amount Paid/Reduced': s.amountPaidSoFar || 0,
        'Remaining Balance': s.totalAmount - (s.amountPaidSoFar || 0),
        'Status': s.status === 'DEBT' ? ((s.amountPaidSoFar && s.amountPaidSoFar > 0) ? 'REDUCED' : 'UNPAID') : 'PAID',
        'Cashier': s.cashierName
      };
    });
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Debts");
    XLSX.writeFile(wb, `debts_report_${startDate}_${endDate}.xlsx`);
  };

  return (
    <div className="px-3 sm:px-4 md:px-5 py-4 space-y-5 md:space-y-6 w-full animate-fade-in">
      
      {/* Page Header */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-6">
        <div>
          <h1 className="text-4xl font-bold text-gray-900 dark:text-white tracking-tight">
            {settings.language === 'sw' ? 'Moduli ya Madeni' : 'Debt Module'}
          </h1>
          <p className="text-gray-500 dark:text-gray-400 mt-2 text-lg">
            {settings.language === 'sw' ? 'Fuatilia, punguza, na ulipe madeni ya wateja wako' : 'Track, reduce, and settle outstanding customer debts'}
          </p>
        </div>

        <div className="w-full xl:w-auto flex flex-col md:flex-row gap-3 md:gap-4 items-stretch md:items-center">
          <div className="flex flex-wrap items-center gap-2">
            <button 
              onClick={() => window.print()} 
              className="p-3 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-600 dark:text-gray-300 rounded-xl hover:bg-gray-50 dark:hover:bg-slate-700 hover:text-gray-900 dark:hover:text-white shadow-sm transition-colors"
            >
              <Printer className="w-5 h-5" />
            </button>
            <button 
              onClick={handleExportPDF} 
              className="flex-1 sm:flex-none flex items-center justify-center space-x-2 px-4 py-3 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-600 dark:text-gray-300 rounded-xl hover:bg-red-50 dark:hover:bg-red-900/10 hover:text-red-600 hover:border-red-100 dark:hover:border-red-900/30 shadow-sm transition-colors"
            >
              <FileText className="w-5 h-5" />
              <span className="font-semibold text-sm">PDF</span>
            </button>
            <button 
              onClick={handleExportExcel} 
              className="flex-1 sm:flex-none flex items-center justify-center space-x-2 px-4 py-3 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-600 dark:text-gray-300 rounded-xl hover:bg-green-50 dark:hover:bg-green-900/10 hover:text-green-600 hover:border-green-100 dark:hover:border-green-900/30 shadow-sm transition-colors"
            >
              <FileSpreadsheet className="w-5 h-5" />
              <span className="font-semibold text-sm">Excel</span>
            </button>
          </div>
          
          <div className="h-8 w-px bg-gray-300 dark:bg-slate-700 hidden md:block mx-2"></div>
          
          <div className="w-full md:w-auto bg-white dark:bg-slate-800 p-2 sm:p-1.5 rounded-2xl shadow-sm border border-gray-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="w-full sm:flex-1 min-w-0 flex items-center gap-2.5 px-3 py-2 bg-gray-50 dark:bg-slate-900/50 rounded-xl border border-gray-100 dark:border-slate-800 hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors cursor-pointer relative">
              <span className="text-xs font-bold text-gray-400 uppercase tracking-wide shrink-0">{t('From')}</span>
              <input 
                type="date" 
                value={startDate} 
                onChange={(e) => setStartDate(e.target.value)} 
                className="bg-transparent text-sm font-semibold text-gray-900 dark:text-white outline-none cursor-pointer z-10 w-full min-w-0 flex-1" 
              />
            </div>
            <div className="hidden sm:block w-4 h-[2px] bg-gray-200 dark:bg-slate-700 rounded-full shrink-0"></div>
            <div className="w-full sm:flex-1 min-w-0 flex items-center gap-2.5 px-3 py-2 bg-gray-50 dark:bg-slate-900/50 rounded-xl border border-gray-100 dark:border-slate-800 hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors cursor-pointer relative">
              <span className="text-xs font-bold text-gray-400 uppercase tracking-wide shrink-0">{t('To')}</span>
              <input 
                type="date" 
                value={endDate} 
                onChange={(e) => setEndDate(e.target.value)} 
                className="bg-transparent text-sm font-semibold text-gray-900 dark:text-white outline-none cursor-pointer z-10 w-full min-w-0 flex-1" 
              />
            </div>
          </div>
        </div>
      </div>

      {/* Stats Bento Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white dark:bg-slate-800 p-6 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-150 dark:border-slate-700 flex items-center justify-between">
          <div>
            <p className="text-sm font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wide">
              {settings.language === 'sw' ? 'MADENI YASIYOLIPWA (BAKI YA SASA)' : 'TOTAL OUTSTANDING DEBT'}
            </p>
            <p className="text-3xl font-bold text-red-600 dark:text-red-400 mt-1">{formatPrice(overallStats.totalUnpaid)}</p>
          </div>
          <div className="w-12 h-12 bg-red-50 dark:bg-red-950/30 rounded-2xl flex items-center justify-center">
            <AlertCircle className="w-6 h-6 text-red-500" />
          </div>
        </div>
        <div className="bg-white dark:bg-slate-800 p-6 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-150 dark:border-slate-700 flex items-center justify-between">
          <div>
            <p className="text-sm font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wide">
              {settings.language === 'sw' ? 'MADENI YALIYOPUNGUZWA NA KULIPWA' : 'TOTAL RECOVERED / PAID DEBT'}
            </p>
            <p className="text-3xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">{formatPrice(overallStats.totalPaid)}</p>
          </div>
          <div className="w-12 h-12 bg-emerald-50 dark:bg-emerald-950/30 rounded-2xl flex items-center justify-center">
            <CheckCircle className="w-6 h-6 text-emerald-500" />
          </div>
        </div>
        <div className="bg-white dark:bg-slate-800 p-6 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-150 dark:border-slate-700 flex items-center justify-between">
          <div>
            <p className="text-sm font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wide">
              {settings.language === 'sw' ? 'IDADI YA WADAIWA' : 'ACTIVE DEBTORS'}
            </p>
            <p className="text-3xl font-bold text-sky-600 dark:text-sky-400 mt-1">{overallStats.debtorsCount}</p>
          </div>
          <div className="w-12 h-12 bg-sky-50 dark:bg-sky-950/30 rounded-2xl flex items-center justify-center">
            <User className="w-6 h-6 text-sky-500" />
          </div>
        </div>
      </div>

      {/* Main content box */}
      <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] overflow-hidden border border-gray-150 dark:border-slate-700">
        
        {/* Search & Filters block */}
        <div className="p-4 border-b border-gray-100 dark:border-slate-700 flex flex-col md:flex-row flex-wrap items-center gap-4 bg-gray-50/50 dark:bg-slate-800/40 backdrop-blur-xl">
          <div className="relative flex-1 max-w-md w-full">
            <Search className="absolute left-3.5 top-3 w-4.5 h-4.5 text-gray-400" />
            <input 
              type="text" 
              placeholder={settings.language === 'sw' ? 'Tafuta ankara, jina la mteja...' : 'Search order number, customer...'} 
              className="w-full pl-10 pr-4 py-2 bg-gray-100 dark:bg-slate-900 rounded-xl text-gray-950 dark:text-white placeholder-gray-500 focus:bg-white dark:focus:bg-slate-900 border border-transparent dark:border-slate-800 transition-all outline-none text-sm font-medium" 
              value={searchTerm} 
              onChange={(e) => setSearchTerm(e.target.value)} 
            />
          </div>
          
          <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
            {/* Status Selector */}
            <div className="relative w-full md:w-auto">
              <select 
                value={statusFilter} 
                onChange={(e) => setStatusFilter(e.target.value as any)} 
                className="appearance-none bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 text-gray-950 dark:text-white text-sm font-semibold rounded-xl pl-4 pr-10 py-2 outline-none cursor-pointer w-full md:w-auto md:min-w-[170px]"
              >
                <option value="ALL">{settings.language === 'sw' ? 'Hali Zote' : 'All Debts'}</option>
                <option value="UNPAID">{settings.language === 'sw' ? 'Bila Malipo Bilas' : 'Unpaid (No Reduction)'}</option>
                <option value="REDUCED">{settings.language === 'sw' ? 'Madeni Yaliyopunguzwa' : 'Reduced (Partially Paid)'}</option>
                <option value="PAID">{settings.language === 'sw' ? 'Yaliyolipwa Kabisa' : 'Cleared (Paid)'}</option>
              </select>
              <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            {/* Customer Filter */}
            <div className="relative w-full md:w-auto">
              <select 
                value={selectedCustomerId} 
                onChange={(e) => setSelectedCustomerId(e.target.value)} 
                className="appearance-none bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 text-gray-950 dark:text-white text-sm font-semibold rounded-xl pl-4 pr-10 py-2 outline-none cursor-pointer w-full md:w-auto md:min-w-[160px]"
              >
                <option value="all">{settings.language === 'sw' ? 'Wateja Wote' : 'All Customers'}</option>
                {customers.map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>
        </div>

        {/* Debts Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-gray-100 dark:border-slate-700 text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider bg-gray-50/20 dark:bg-slate-800/20">
                <th className="px-6 py-4 w-10"></th>
                <th className="px-6 py-4">{settings.language === 'sw' ? 'Ankara' : 'Order ID'}</th>
                <th className="px-6 py-4">{settings.language === 'sw' ? 'Tarehe' : 'Date'}</th>
                <th className="px-6 py-4">{settings.language === 'sw' ? 'Mteja' : 'Customer'}</th>
                <th className="px-6 py-4">{settings.language === 'sw' ? 'Mhudumu' : 'Cashier'}</th>
                <th className="px-6 py-4">{settings.language === 'sw' ? 'Kiasi Ankara' : 'Invoice Amount'}</th>
                <th className="px-6 py-4">{settings.language === 'sw' ? 'Kiasi Kilichopunguzwa' : 'Paid So Far'}</th>
                <th className="px-6 py-4">{settings.language === 'sw' ? 'Baki ya Deni' : 'Remaining Balance'}</th>
                <th className="px-6 py-4">{settings.language === 'sw' ? 'Hali' : 'Status'}</th>
                <th className="px-6 py-4 text-right">{settings.language === 'sw' ? 'Hatua' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-slate-700 text-sm">
              {filteredDebts.length === 0 ? (
                <tr>
                  <td colSpan={10} className="text-center py-12 text-gray-400 font-medium">
                    {settings.language === 'sw' ? 'Hakuna kumbukumbu za madeni zilizopatikana' : 'No debt records found matching filters'}
                  </td>
                </tr>
              ) : (
                paginatedDebts.map(sale => {
                  const customer = customers.find(c => c.id === sale.customerId);
                  const isUnpaid = sale.status === 'DEBT';
                  const isExpanded = expandedSaleId === sale.id;
                  const totalPaid = sale.amountPaidSoFar || 0;
                  const remainingBalance = sale.totalAmount - totalPaid;
                  
                  return (
                    <React.Fragment key={sale.id}>
                      <tr className={`hover:bg-gray-50/55 dark:hover:bg-slate-700/20 transition-colors cursor-pointer ${isExpanded ? 'bg-blue-50/15 dark:bg-slate-800/20' : ''}`} onClick={() => setExpandedSaleId(isExpanded ? null : sale.id)}>
                        <td className="px-6 py-4 text-center" onClick={(e) => e.stopPropagation()}>
                          <button 
                            onClick={() => setExpandedSaleId(isExpanded ? null : sale.id)}
                            className="p-1 rounded bg-gray-100 dark:bg-slate-800 text-gray-500 hover:text-gray-900 dark:hover:text-white"
                          >
                            {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                          </button>
                        </td>
                        <td className="px-6 py-4 font-mono font-bold text-gray-900 dark:text-white">#{sale.id}</td>
                        <td className="px-6 py-4 text-gray-500 dark:text-gray-400">{new Date(sale.date).toLocaleDateString()}</td>
                        <td className="px-6 py-4">
                          <div className="font-semibold text-gray-900 dark:text-white">
                            {customer ? customer.name : (settings.language === 'sw' ? 'Mteja wa kawaida' : 'Walk-in Customer')}
                          </div>
                          {customer?.phone && <div className="text-xs text-gray-400 font-mono mt-0.5">{customer.phone}</div>}
                        </td>
                        <td className="px-6 py-4 text-gray-600 dark:text-gray-400">
                          <div className="font-semibold text-xs text-gray-900 dark:text-white bg-gray-50 dark:bg-slate-900 px-2 py-1 rounded-lg border border-gray-100 dark:border-slate-800 inline-block">
                            {sale.cashierName}
                          </div>
                        </td>
                        <td className="px-6 py-4 font-bold text-gray-800 dark:text-gray-300">{formatPrice(sale.totalAmount)}</td>
                        <td className="px-6 py-4 font-bold text-emerald-600 dark:text-emerald-400">
                          {totalPaid > 0 ? (
                            <div className="flex flex-col">
                              <span>{formatPrice(totalPaid)}</span>
                              <span className="text-[10px] text-gray-400 font-semibold">{settings.language === 'sw' ? 'Imeandikishwa kupungua' : 'Reduced'}</span>
                            </div>
                          ) : (
                            <span className="text-gray-400 font-normal">-</span>
                          )}
                        </td>
                        <td className="px-6 py-4 font-extrabold text-gray-950 dark:text-white">{formatPrice(remainingBalance)}</td>
                        <td className="px-6 py-4">
                          {isUnpaid ? (
                            totalPaid > 0 ? (
                              <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-xs font-bold bg-amber-50 dark:bg-amber-950/20 text-amber-600 dark:text-amber-400 border border-amber-100 dark:border-amber-950/40">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                                <span className="text-[10px] uppercase font-bold">{settings.language === 'sw' ? 'KIPANDE' : 'REDUCED'}</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-50 dark:bg-rose-950/20 text-rose-600 dark:text-rose-400 border border-rose-100 dark:border-rose-950/40">
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                                <span className="text-[10px] uppercase font-bold">{settings.language === 'sw' ? 'DENI ZIMA' : 'UNPAID'}</span>
                              </span>
                            )
                          ) : (
                            <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-950/40">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                              <span className="text-[10px] uppercase font-bold">{settings.language === 'sw' ? 'IMELIPWA' : 'PAID'}</span>
                            </span>
                          )}
                        </td>
                        <td className="px-6 py-4 text-right" onClick={(e) => e.stopPropagation()}>
                          {isUnpaid ? (
                            <button 
                              onClick={() => {
                                setPayingSale(sale);
                                setPayMethod(PaymentMethod.CASH);
                                setPaymentType('FULL');
                                setPartialPaymentAmount('');
                              }}
                              className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-rose-600 dark:bg-rose-700 hover:bg-rose-700 dark:hover:bg-rose-800 text-white rounded-xl shadow-sm text-xs font-bold transition-all transform active:scale-95 text-center"
                            >
                              <Wallet className="w-3.5 h-3.5" />
                              <span>{settings.language === 'sw' ? 'Lipa / Punguza' : 'Pay / Reduce'}</span>
                            </button>
                          ) : (
                            <button 
                              onClick={() => setPrintedReceipt(sale)}
                              className="inline-flex items-center space-x-1.5 px-3 py-1.5 bg-gray-100 dark:bg-slate-700 hover:bg-gray-250 dark:hover:bg-slate-650 text-gray-700 dark:text-gray-300 rounded-xl text-xs font-semibold transition-all"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>{settings.language === 'sw' ? 'Risiti' : 'Receipt'}</span>
                            </button>
                          )}
                        </td>
                      </tr>

                      {/* Expanded Section showing Borrowed Items & Payment Log */}
                      {isExpanded && (
                        <tr className="bg-gray-50/70 dark:bg-slate-900/40">
                          <td colSpan={10} className="px-8 py-5 border-t border-b border-gray-100 dark:border-slate-800">
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 animate-fade-in text-xs">
                              
                              {/* Borrowed Products Breakdown */}
                              <div>
                                <h5 className="text-[11px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-widest mb-3 flex items-center gap-1.5">
                                  <span>{settings.language === 'sw' ? 'ORODHA YA BIDHAA ZILIZOKOPWA' : 'LIST OF BORROWED PRODUCTS'}</span>
                                  <span className="bg-gray-200 dark:bg-slate-800 text-gray-700 dark:text-gray-300 text-[10px] py-0.5 px-2 rounded-full font-bold">
                                    {sale.items.length}
                                  </span>
                                </h5>
                                <div className="bg-white dark:bg-slate-900 shadow-sm border border-gray-150 dark:border-slate-800/80 rounded-2xl overflow-hidden divide-y divide-gray-100 dark:divide-slate-800">
                                  {sale.items.map((item, idx) => (
                                    <div key={idx} className="p-3.5 flex justify-between items-center text-sm">
                                      <div>
                                        <div className="font-semibold text-gray-900 dark:text-white">{item.productName}</div>
                                        <div className="text-xs text-gray-400 mt-0.5">
                                          {item.quantity} x {formatPrice(item.priceAtSale)}
                                        </div>
                                      </div>
                                      <div className="font-bold text-gray-950 dark:text-white">
                                        {formatPrice(item.priceAtSale * item.quantity)}
                                      </div>
                                    </div>
                                  ))}
                                  <div className="p-3.5 flex justify-between items-center bg-gray-50/30 dark:bg-slate-900/30 text-sm font-bold border-t border-gray-100 dark:border-slate-800">
                                    <span className="text-gray-500">{settings.language === 'sw' ? 'JUMLA KUU' : 'SUBTOTAL'}</span>
                                    <span className="text-gray-950 dark:text-white text-base">{formatPrice(sale.totalAmount)}</span>
                                  </div>
                                </div>
                              </div>

                              {/* Reduction History Log */}
                              <div>
                                <h5 className="text-[11px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-widest mb-3 flex items-center gap-1.5">
                                  <History className="w-4 h-4 text-gray-450" />
                                  <span>{settings.language === 'sw' ? 'HISTORIA YA MALIPO KUHUSU DENI HILI' : 'PAYMENT & REDUCTION LOGS'}</span>
                                </h5>
                                {(!sale.debtPayments || sale.debtPayments.length === 0) ? (
                                  <div className="p-8 text-center bg-white dark:bg-slate-900 border border-gray-150 dark:border-slate-800 rounded-2xl text-gray-400 font-medium h-40 flex flex-col justify-center items-center">
                                    <Info className="w-7 h-7 mb-2 text-gray-300" />
                                    <p>{settings.language === 'sw' 
                                      ? 'Hakuna malipo ya awamu yaliyowahi kufanyika bado kwenye deni hili.' 
                                      : 'No partial reductions have been made for this debt yet.'}</p>
                                  </div>
                                ) : (
                                  <div className="bg-white dark:bg-slate-900 duration-150 border border-gray-150 dark:border-slate-800 rounded-2xl p-4 space-y-4">
                                    {sale.debtPayments.map((p, idx) => (
                                      <div key={idx} className="flex gap-4 relative pb-4 last:pb-0">
                                        {/* Timeline line connector */}
                                        {idx < sale.debtPayments!.length - 1 && (
                                          <div className="absolute left-3.5 top-8 bottom-0 w-0.5 bg-gray-100 dark:bg-slate-800"></div>
                                        )}
                                        <div className="w-7.5 h-7.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900 flex items-center justify-center text-emerald-600 dark:text-emerald-400 font-extrabold text-xs shrink-0 z-10 shadow-sm">
                                          {idx + 1}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                          <div className="flex justify-between items-start">
                                            <div>
                                              <span className="font-extrabold text-gray-950 dark:text-white text-sm">
                                                {formatPrice(p.amount)}
                                              </span>
                                              <span className="text-[10px] text-gray-400 dark:text-gray-500 ml-2 font-bold uppercase tracking-wider bg-gray-50 dark:bg-slate-800 py-0.5 px-2 rounded-md">
                                                {p.paymentMethod === PaymentMethod.MOBILE && p.paymentChannel 
                                                  ? `MOBILE (${p.paymentChannel})` 
                                                  : p.paymentMethod === PaymentMethod.CARD && p.paymentChannel 
                                                    ? `CARD (${p.paymentChannel})` 
                                                    : p.paymentMethod}
                                              </span>
                                            </div>
                                            <span className="text-[10px] text-gray-400 font-mono mt-0.5">
                                              {new Date(p.date).toLocaleString()}
                                            </span>
                                          </div>
                                          {p.notes && (
                                            <p className="text-gray-500 dark:text-gray-400 mt-1 italic text-xs bg-gray-55/40 dark:bg-slate-850 p-2 rounded-lg border border-gray-100/40 dark:border-slate-800/40">
                                              "{p.notes}"
                                            </p>
                                          )}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>

                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls bar */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-4 border-t border-gray-100 dark:border-slate-800 bg-gray-50/20 dark:bg-slate-900/10">
          <div className="flex items-center gap-2">
            <span className="text-xs text-gray-500 dark:text-gray-400 font-medium">
              {settings.language === 'sw' ? 'Mistari kwa kila ukurasa:' : 'Rows per page:'}
            </span>
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-750 rounded-xl px-3 py-1.5 text-xs font-bold text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
            >
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={30}>30</option>
            </select>
            <span className="text-xs text-gray-450 dark:text-gray-550 ml-2 font-semibold">
              {settings.language === 'sw' 
                ? `Inaonyesha ${(currentPage - 1) * pageSize + 1}-${Math.min(currentPage * pageSize, filteredDebts.length)} kati ya ${filteredDebts.length}`
                : `Showing ${(currentPage - 1) * pageSize + 1}-${Math.min(currentPage * pageSize, filteredDebts.length)} of ${filteredDebts.length}`}
            </span>
          </div>
          
          <div className="flex items-center gap-1">
            <button
              disabled={currentPage === 1}
              onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
              className="p-2 bg-white dark:bg-slate-900 rounded-xl border border-gray-200 dark:border-slate-700 hover:bg-gray-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-white dark:disabled:hover:bg-slate-900 transition flex items-center cursor-pointer shadow-sm"
            >
              <ChevronLeft className="w-4 h-4 text-gray-600 dark:text-gray-400" />
            </button>
            
            <span className="text-xs font-bold px-3 text-gray-750 dark:text-gray-300">
              {settings.language === 'sw' ? `Ukurasa ${currentPage} wa ${totalPages}` : `Page ${currentPage} of ${totalPages}`}
            </span>
            
            <button
              disabled={currentPage === totalPages}
              onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
              className="p-2 bg-white dark:bg-slate-900 rounded-xl border border-gray-200 dark:border-slate-700 hover:bg-gray-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-white dark:disabled:hover:bg-slate-900 transition flex items-center cursor-pointer shadow-sm"
            >
              <ChevronRight className="w-4 h-4 text-gray-600 dark:text-gray-400" />
            </button>
          </div>
        </div>
      </div>

      {/* Settle / Settle / Settle/Reduce Debt Payment Modal */}
      {payingSale && (() => {
        const remainingDebt = payingSale.totalAmount - (payingSale.amountPaidSoFar || 0);
        return (
          <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 rounded-[2rem] w-full max-w-md shadow-2xl border border-gray-150 dark:border-slate-800 overflow-hidden" id="debt-payment-modal">
              <div className="p-6 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center bg-gray-50/50 dark:bg-slate-900/50">
                <h3 className="text-xl font-bold text-gray-950 dark:text-white flex flex-col">
                  <span>{settings.language === 'sw' ? 'Lipa / Punguza Deni' : 'Settle / Reduce Debt'}</span>
                  <span className="text-xs text-gray-400 font-bold font-mono mt-1">Ankara #{payingSale.id}</span>
                </h3>
                <button 
                  onClick={() => setPayingSale(null)} 
                  className="w-8 h-8 flex items-center justify-center bg-gray-100 dark:bg-slate-800 rounded-full hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-600 dark:text-gray-300"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-6">
                
                {/* Outstanding vs Total Invoice Box */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="bg-gray-50/50 dark:bg-slate-850/50 p-4 rounded-2xl border border-gray-100 dark:border-slate-850">
                    <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">{settings.language === 'sw' ? 'JUMLA KUU' : 'TOTAL INVOICE'}</span>
                    <p className="text-sm font-bold text-gray-700 dark:text-gray-300 mt-1">{formatPrice(payingSale.totalAmount)}</p>
                  </div>
                  <div className="bg-red-50/30 dark:bg-red-950/15 p-4 rounded-2xl border border-red-100/50 dark:border-red-950/30">
                    <span className="text-[10px] font-bold text-red-500 uppercase tracking-wider">{settings.language === 'sw' ? 'DENI LILILOBAKI' : 'REMAINING DEBT'}</span>
                    <p className="text-2xl font-black text-red-650 dark:text-red-400 mt-1 tracking-tight">{formatPrice(remainingDebt)}</p>
                  </div>
                </div>

                {/* Settle Mode Segmented Control */}
                <div className="bg-gray-100 dark:bg-slate-950 p-1.5 rounded-2xl flex relative shadow-inner">
                  <button 
                    onClick={() => setPaymentType('FULL')} 
                    className={`flex-1 py-2 rounded-xl text-center text-xs font-bold transition-all ${paymentType === 'FULL' ? 'bg-white dark:bg-slate-800 text-[#007AFF] dark:text-white shadow-sm' : 'text-gray-500 hover:text-gray-900'}`}
                  >
                    {settings.language === 'sw' ? 'Malipo Yote Kukamilisha' : 'Full Payment'}
                  </button>
                  <button 
                    onClick={() => {
                      setPaymentType('PARTIAL');
                      setPartialPaymentAmount('');
                    }} 
                    className={`flex-1 py-2 rounded-xl text-center text-xs font-bold transition-all ${paymentType === 'PARTIAL' ? 'bg-white dark:bg-slate-800 text-[#007AFF] dark:text-white shadow-sm' : 'text-gray-500 hover:text-gray-900'}`}
                  >
                    {settings.language === 'sw' ? 'Punguza Deni (Kupunga)' : 'Reduce Debt (Partial)'}
                  </button>
                </div>

                {/* Entered Reduction Amount Input */}
                {paymentType === 'PARTIAL' && (
                  <div className="space-y-2 animate-fade-in">
                    <label className="text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider">{settings.language === 'sw' ? 'Kiasi cha Kupunga / Kupunguza' : 'Partial Amount to Pay'}</label>
                    <div className="relative">
                      <span className="absolute left-4 top-3.5 text-gray-400 font-extrabold text-sm font-mono">TZS</span>
                      <input 
                        type="number" 
                        value={partialPaymentAmount} 
                        onChange={(e) => setPartialPaymentAmount(e.target.value)} 
                        placeholder={settings.language === 'sw' ? 'Weka kiasi kilicholipwa...' : 'Enter amount received...'} 
                        className="w-full pl-12 pr-4 py-3 bg-gray-50 dark:bg-slate-900 border border-gray-150 dark:border-slate-850 rounded-xl outline-none focus:bg-white text-base font-extrabold dark:text-white text-gray-950" 
                      />
                    </div>
                    {partialPaymentAmount && !isNaN(parseFloat(partialPaymentAmount)) && (
                      <p className="text-[11px] text-gray-500 font-medium">
                        {settings.language === 'sw' ? 'Deni litakalobaki:' : 'Remaining Balance will be:'}{' '}
                        <span className="font-bold text-gray-800 dark:text-white">
                          {formatPrice(Math.max(0, remainingDebt - parseFloat(partialPaymentAmount)))}
                        </span>
                      </p>
                    )}
                  </div>
                )}

                {/* Payment Method Selector Grid */}
                <div className="space-y-3">
                  <label className="text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider">{settings.language === 'sw' ? 'Njia ya Malipo' : 'Choose Payment Method'}</label>
                  <div className="grid grid-cols-3 gap-3">
                    <button 
                      onClick={() => setPayMethod(PaymentMethod.CASH)} 
                      className={`flex flex-col items-center justify-center p-4 rounded-xl border-2 transition-all ${payMethod === PaymentMethod.CASH ? 'border-[#007AFF] bg-blue-50/50 dark:bg-blue-950/25 text-[#007AFF] dark:text-white' : 'border-gray-100 dark:border-slate-800 hover:border-gray-200 dark:hover:border-slate-700 text-gray-500 dark:text-gray-400'}`}
                    >
                      <Banknote className="w-6 h-6 mb-2" />
                      <span className="text-xs font-bold uppercase">{settings.language === 'sw' ? 'Pesa Taslimu' : 'Cash'}</span>
                    </button>
                    <button 
                      onClick={() => setPayMethod(PaymentMethod.CARD)} 
                      className={`flex flex-col items-center justify-center p-4 rounded-xl border-2 transition-all ${payMethod === PaymentMethod.CARD ? 'border-[#007AFF] bg-blue-50/50 dark:bg-blue-950/25 text-[#007AFF] dark:text-white' : 'border-gray-100 dark:border-slate-800 hover:border-gray-200 dark:hover:border-slate-700 text-gray-500 dark:text-gray-400'}`}
                    >
                      <CreditCard className="w-6 h-6 mb-2" />
                      <span className="text-xs font-bold uppercase">{settings.language === 'sw' ? 'Kadi' : 'Card'}</span>
                    </button>
                    <button 
                      onClick={() => setPayMethod(PaymentMethod.MOBILE)} 
                      className={`flex flex-col items-center justify-center p-4 rounded-xl border-2 transition-all ${payMethod === PaymentMethod.MOBILE ? 'border-[#007AFF] bg-blue-50/50 dark:bg-blue-950/25 text-[#007AFF] dark:text-white' : 'border-gray-100 dark:border-slate-800 hover:border-gray-200 dark:hover:border-slate-700 text-gray-500 dark:text-gray-400'}`}
                    >
                      <Smartphone className="w-6 h-6 mb-2" />
                      <span className="text-xs font-bold uppercase">{settings.language === 'sw' ? 'Mtandao' : 'Mobile'}</span>
                    </button>
                  </div>

                  {payMethod === PaymentMethod.MOBILE && (
                    <div className="space-y-2 bg-gray-50 dark:bg-slate-800/40 p-3.5 rounded-xl border border-gray-100 dark:border-slate-800 animate-fade-in">
                      <label className="text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider block">
                        {settings.language === 'sw' ? 'Chagua Huduma ya Malipo' : 'Select Mobile Channel'}
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        {(settings.mobilePaymentChannels || ['Mpesa', 'Tigopesa', 'Halopesa', 'AirtelMoney']).map(channel => (
                          <button
                            key={channel}
                            type="button"
                            onClick={() => setPayChannel(channel)}
                            className={`px-3 py-2 text-xs font-bold rounded-lg border transition-all ${payChannel === channel ? 'bg-[#007AFF] border-[#007AFF] text-white shadow-sm font-extrabold scale-[1.02]' : 'bg-white dark:bg-slate-900 border-gray-100 dark:border-slate-800 text-gray-700 dark:text-gray-300 hover:border-gray-200'}`}
                          >
                            {channel}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {payMethod === PaymentMethod.CARD && (
                    <div className="space-y-2 bg-gray-50 dark:bg-slate-800/40 p-3.5 rounded-xl border border-gray-100 dark:border-slate-800 animate-fade-in">
                      <label className="text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider block">
                        {settings.language === 'sw' ? 'Chagua Benki ya Kadi' : 'Select Card Provider'}
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        {(settings.cardPaymentProviders || ['NMB', 'CRDB', 'NBC']).map(provider => (
                          <button
                            key={provider}
                            type="button"
                            onClick={() => setPayChannel(provider)}
                            className={`px-3 py-2 text-xs font-bold rounded-lg border transition-all ${payChannel === provider ? 'bg-[#007AFF] border-[#007AFF] text-white shadow-sm font-extrabold scale-[1.02]' : 'bg-white dark:bg-slate-900 border-gray-100 dark:border-slate-800 text-gray-700 dark:text-gray-300 hover:border-gray-200'}`}
                          >
                            {provider}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Instructions text input */}
                <div className="space-y-2">
                  <label className="text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider">{settings.language === 'sw' ? 'Kumbukumbu / Maelezo mengine' : 'Reference Code / Notes'}</label>
                  <input 
                    type="text" 
                    value={paymentInstructions} 
                    onChange={(e) => setPaymentInstructions(e.target.value)} 
                    placeholder={settings.language === 'sw' ? 'Mfano M-pesa muamala namba, jina la mtu...' : 'e.g. Transaction code or comments...'} 
                    className="w-full px-4 py-2.5 bg-gray-50 dark:bg-slate-900 border border-gray-150 dark:border-slate-850 rounded-xl outline-none focus:bg-white text-sm font-medium dark:text-white text-gray-950" 
                  />
                </div>
              </div>

              <div className="p-6 bg-gray-50/80 dark:bg-slate-900/60 border-t border-gray-100 dark:border-slate-800 flex space-x-3">
                <button 
                  onClick={() => setPayingSale(null)} 
                  className="flex-1 py-3 bg-white dark:bg-slate-850 border border-gray-200 dark:border-slate-755 text-gray-600 dark:text-gray-400 rounded-xl font-bold hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors text-sm"
                >
                  {settings.language === 'sw' ? 'Ghairi' : 'Cancel'}
                </button>
                <button 
                  onClick={handleSettleDebt} 
                  className="flex-1 py-3 bg-emerald-600 dark:bg-emerald-700 text-white rounded-xl font-bold hover:bg-emerald-700 dark:hover:bg-emerald-800 transition-colors shadow-sm text-sm"
                >
                  {settings.language === 'sw' ? 'Thibitisha Malipo' : 'Confirm Payment'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Immediate Receipt printing popup support after settling debt */}
      {printedReceipt && (() => {
        const customerDetails = customers.find(c => c.id === printedReceipt.customerId);
        const lastPayment = printedReceipt.debtPayments?.[printedReceipt.debtPayments.length - 1];
        const isRemainingDebt = printedReceipt.status === 'DEBT';
        const unpaidBaki = printedReceipt.totalAmount - (printedReceipt.amountPaidSoFar || 0);

        return (
          <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 rounded-[2rem] w-full max-w-md shadow-2xl border border-gray-150 dark:border-slate-800 overflow-hidden flex flex-col max-h-[90vh]">
              <div className="p-4 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center bg-gray-50 dark:bg-slate-850/50">
                <span className="text-xs font-bold text-gray-500 uppercase">{settings.language === 'sw' ? 'VIOO VYA RISITI YA SASA' : 'RECEIPT DISPLAY'}</span>
                <button 
                  onClick={() => setPrintedReceipt(null)} 
                  className="w-8 h-8 flex items-center justify-center bg-gray-100 dark:bg-slate-800 rounded-full hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-600 dark:text-gray-300"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="overflow-y-auto p-6 bg-gray-150/40 dark:bg-slate-950/20 flex-1">
                <div id="receipt-print-area" className="bg-white shadow-sm border border-gray-200 p-4 mx-auto text-slate-900 font-sans print-thermal" style={{ width: '300px', maxWidth: '300px', fontSize: '11px' }}>
                  <div className="text-center mb-4 border-b border-dashed border-gray-300 pb-3">
                    {settings.logoUrl && <img src={settings.logoUrl} alt="Logo" className="h-8 mx-auto mb-1.5 object-contain" />}
                    <h2 className="text-sm font-bold uppercase tracking-wide">{settings.storeName}</h2>
                    <p className="text-[10px] text-gray-500 mt-0.5">{settings.storeAddress}</p>
                    <p className="text-[10px] text-gray-500">Tel: {settings.storePhone}</p>
                    {settings.tinNumber && <p className="text-[9px] text-gray-500 font-mono mt-0.5">TIN: {settings.tinNumber}</p>}
                    
                    <div className={`mt-2 py-1 rounded text-[10px] font-bold uppercase tracking-wider ${isRemainingDebt ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800'}`}>
                      {isRemainingDebt 
                        ? (settings.language === 'sw' ? 'RISITI - DENI LIMEPUNGUZWA' : 'RECEIPT - PARTIAL PAYMENT') 
                        : (settings.language === 'sw' ? 'RISITI - DENI LIMELIPWA YOTE' : 'RECEIPT - DEBT FULLY PAID')}
                    </div>
                  </div>

                  <div className="mb-3 space-y-0.5 text-gray-600">
                    <div className="flex justify-between"><span>Date:</span> <span>{new Date().toLocaleDateString()}</span></div>
                    <div className="flex justify-between"><span>Time:</span> <span>{new Date().toLocaleTimeString()}</span></div>
                    <div className="flex justify-between"><span>Invoice:</span> <span className="font-mono">#{printedReceipt.id}</span></div>
                    <div className="flex justify-between"><span>Cashier:</span> <span>{printedReceipt.cashierName}</span></div>
                    {customerDetails && <div className="flex justify-between"><span>Debtor:</span> <span>{customerDetails.name}</span></div>}
                  </div>

                  {/* Items List */}
                  <div className="border-t border-b border-dashed border-gray-300 py-2 mb-3">
                    <table className="w-full text-left">
                      <thead>
                        <tr className="font-bold text-gray-700 text-[10px]">
                          <th className="pb-1">Item</th>
                          <th className="pb-1 text-center w-8">Qty</th>
                          <th className="pb-1 text-right w-16">Price</th>
                        </tr>
                      </thead>
                      <tbody>
                        {printedReceipt.items.map((item, idx) => (
                          <tr key={idx} className="text-gray-850">
                            <td className="py-0.5 pr-1">{item.productName}</td>
                            <td className="py-0.5 text-center">{item.quantity}</td>
                            <td className="py-0.5 text-right">{formatPrice(item.priceAtSale * item.quantity)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Summary */}
                  <div className="space-y-1 text-gray-800 font-medium mb-4">
                    <div className="flex justify-between font-bold text-gray-950">
                      <span>{settings.language === 'sw' ? 'JUMLA YA DENI ORIGINAL' : 'ORIGINAL INVOICE TOTAL'}</span>
                      <span>{formatPrice(printedReceipt.totalAmount)}</span>
                    </div>
                    
                    {lastPayment && (
                      <div className="flex justify-between text-emerald-700 font-bold border-t border-dashed border-gray-200 pt-1">
                        <span>
                          {settings.language === 'sw' ? 'MALIPO YA SASA' : 'CURRENT PAYMENT'}{' '}
                          ({lastPayment.paymentMethod === PaymentMethod.MOBILE && lastPayment.paymentChannel 
                            ? `MOBILE - ${lastPayment.paymentChannel}` 
                            : lastPayment.paymentMethod === PaymentMethod.CARD && lastPayment.paymentChannel 
                              ? `CARD - ${lastPayment.paymentChannel}` 
                              : lastPayment.paymentMethod})
                        </span>
                        <span>{formatPrice(lastPayment.amount)}</span>
                      </div>
                    )}

                    <div className="flex justify-between text-gray-600">
                      <span>{settings.language === 'sw' ? 'JUMLA KOPWA ILIYOLIPWA' : 'TOTAL PAID SO FAR'}</span>
                      <span>{formatPrice(printedReceipt.amountPaidSoFar || 0)}</span>
                    </div>

                    <div className="flex justify-between text-red-600 font-extrabold border-t border-solid border-gray-100 pt-1">
                      <span>{settings.language === 'sw' ? 'BAKI YA DENI SASA' : 'REMAINING DEBT DUE'}</span>
                      <span>{formatPrice(unpaidBaki)}</span>
                    </div>
                  </div>

                  <div className="text-center text-[10px] text-gray-400 mt-4 border-t border-dashed border-gray-200 pt-2">
                    {unpaidBaki <= 0 ? (
                      <>
                        <p className="font-bold text-emerald-600 text-[11px]">Habari Njema! Deni limefutwa kabisa.</p>
                        <p>Thank you for clearing your debt!</p>
                      </>
                    ) : (
                      <>
                        <p>Tafadhali kamilisha malipo yaliyobaki.</p>
                        <p>Please clear the remaining balance. Thank you!</p>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="p-4 bg-gray-50 dark:bg-slate-850/50 border-t border-gray-150 dark:border-slate-800 flex space-x-3">
                <button 
                  onClick={() => setPrintedReceipt(null)} 
                  className="flex-1 py-2.5 bg-gray-200 hover:bg-gray-300 dark:bg-slate-850 dark:hover:bg-slate-750 dark:text-gray-300 rounded-xl font-bold text-xs"
                >
                  {settings.language === 'sw' ? 'Funga' : 'Close'}
                </button>
                <button 
                  onClick={() => {
                    window.print();
                  }} 
                  className="flex-1 py-2.5 bg-[#007AFF] text-white rounded-xl font-bold text-xs hover:bg-blue-600 transition-colors shadow-sm flex items-center justify-center space-x-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{settings.language === 'sw' ? 'Chapa Risiti' : 'Print Receipt'}</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

    </div>
  );
};

export default Debts;
