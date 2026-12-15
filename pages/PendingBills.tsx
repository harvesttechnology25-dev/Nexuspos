import React, { useState, useMemo, useEffect } from 'react';
import { useStore } from '../context/StoreContext';
import { 
  Search, Clock, Trash2, Check, Banknote, CreditCard, 
  Smartphone, Eye, FileText, Printer, CheckCircle2, User, 
  ShoppingCart, Calendar, ChevronRight, ChevronLeft, Filter,
  ArrowUpRight, RotateCcw, DollarSign, X, CheckCircle, Car, Sparkles, ChevronDown
} from 'lucide-react';
import { Sale, PaymentMethod, UserRole } from '../types';

type InvoiceTab = 'PENDING' | 'PAID' | 'ALL';

const PendingBills: React.FC = () => {
  const { 
    sales, 
    customers, 
    updateSale, 
    deleteSale, 
    showAlert, 
    showConfirm, 
    formatPrice, 
    settings, 
    getLocalDate,
    t,
    users
  } = useStore();

  const sw = settings.language === 'sw';
  const today = new Date();
  const todayStr = useMemo(() => getLocalDate(new Date()), [getLocalDate]);
  const yesterdayStr = useMemo(() => {
    const y = new Date();
    y.setDate(y.getDate() - 1);
    return getLocalDate(y);
  }, [getLocalDate]);

  // Tab State: PENDING (default), PAID, or ALL
  const [activeTab, setActiveTab] = useState<InvoiceTab>('PENDING');

  // Search & Filter State - Defaults to today's local date
  const [searchTerm, setSearchTerm] = useState('');
  const [startDate, setStartDate] = useState<string>(() => getLocalDate(new Date()));
  const [endDate, setEndDate] = useState<string>(() => getLocalDate(new Date()));
  const [selectedWasher, setSelectedWasher] = useState('all');

  // Selected Bill & Modals
  const [selectedBill, setSelectedBill] = useState<Sale | null>(null);
  const [isPayModalOpen, setIsPayModalOpen] = useState(false);
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
  
  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  
  // Payment Processing State
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(PaymentMethod.CASH);
  const [paymentChannel, setPaymentChannel] = useState<string>('');
  const [tenderedAmount, setTenderedAmount] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  // Synchronize paymentChannel when paymentMethod changes
  useEffect(() => {
    if (paymentMethod === PaymentMethod.MOBILE) {
      const channels = settings.mobilePaymentChannels || ['Mpesa', 'Tigopesa', 'Halopesa', 'AirtelMoney'];
      if (channels.length > 0) setPaymentChannel(channels[0]);
    } else if (paymentMethod === PaymentMethod.CARD) {
      const providers = settings.cardPaymentProviders || ['NMB', 'CRDB', 'NBC'];
      if (providers.length > 0) setPaymentChannel(providers[0]);
    } else {
      setPaymentChannel('');
    }
  }, [paymentMethod, settings.mobilePaymentChannels, settings.cardPaymentProviders]);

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

  // Helper to extract local YYYY-MM-DD from any date string / ISO timestamp
  const getBillDateStr = (dateVal: string | undefined): string => {
    if (!dateVal) return '';
    const d = new Date(dateVal);
    if (!isNaN(d.getTime())) {
      return getLocalDate(d);
    }
    return dateVal.split('T')[0];
  };

  // All pending invoices
  const pendingInvoices = useMemo(() => {
    return sales.filter(s => s.status === 'PENDING');
  }, [sales]);

  // Only invoices that originated as pending bills and were subsequently paid/completed
  const paidInvoices = useMemo(() => {
    return sales.filter(s => 
      (s.status === 'COMPLETED' || (s.status as string) === 'PAID') && 
      (s.wasPendingBill === true || (Boolean(s.paidDate) && s.status !== 'DEBT'))
    );
  }, [sales]);

  // Date and washer filtered pending invoices (for accurate counts, metrics, and listing)
  const dateFilteredPendingInvoices = useMemo(() => {
    return pendingInvoices.filter(bill => {
      const billDateStr = getBillDateStr(bill.date);
      if (startDate && billDateStr < startDate) return false;
      if (endDate && billDateStr > endDate) return false;
      if (selectedWasher !== 'all' && (!bill.washerStaffName || bill.washerStaffName.trim().toLowerCase() !== selectedWasher.trim().toLowerCase())) {
        return false;
      }
      return true;
    });
  }, [pendingInvoices, startDate, endDate, selectedWasher, getLocalDate]);

  // Date and washer filtered paid invoices
  const dateFilteredPaidInvoices = useMemo(() => {
    return paidInvoices.filter(bill => {
      const billDateStr = getBillDateStr(bill.paidDate || bill.date);
      if (startDate && billDateStr < startDate) return false;
      if (endDate && billDateStr > endDate) return false;
      if (selectedWasher !== 'all' && (!bill.washerStaffName || bill.washerStaffName.trim().toLowerCase() !== selectedWasher.trim().toLowerCase())) {
        return false;
      }
      return true;
    });
  }, [paidInvoices, startDate, endDate, selectedWasher, getLocalDate]);

  // Count of pending bills created prior to today that remain unpaid
  const pastPendingBillsCount = useMemo(() => {
    return pendingInvoices.filter(bill => {
      const billDateStr = getBillDateStr(bill.date);
      return Boolean(billDateStr && billDateStr < todayStr);
    }).length;
  }, [pendingInvoices, todayStr, getLocalDate]);

  // Raw bills based on active tab
  const tabBills = useMemo(() => {
    if (activeTab === 'PENDING') {
      return dateFilteredPendingInvoices;
    }
    if (activeTab === 'PAID') {
      return dateFilteredPaidInvoices;
    }
    // 'ALL' tab: only pending bills and paid pending invoices for the filtered period
    return [...dateFilteredPendingInvoices, ...dateFilteredPaidInvoices];
  }, [activeTab, dateFilteredPendingInvoices, dateFilteredPaidInvoices]);

  // Filter bills by search query
  const filteredBills = useMemo(() => {
    let result = tabBills;

    // Filter by Search Query
    if (searchTerm.trim()) {
      const lower = searchTerm.toLowerCase();
      result = result.filter(bill => {
        const customerName = customers.find(c => c.id === bill.customerId)?.name || 'Guest';
        const tableStr = bill.tableNumber ? `table ${bill.tableNumber}` : '';
        const vehicleStr = bill.vehiclePlateNumber ? `${bill.vehiclePlateNumber} ${bill.vehicleType || ''} ${bill.bayNumber || ''}` : '';
        const washerStr = bill.washerStaffName || '';
        const itemsMatch = bill.items.some(item => item.productName.toLowerCase().includes(lower));
        return (
          bill.id.toLowerCase().includes(lower) ||
          customerName.toLowerCase().includes(lower) ||
          (bill.cashierName && bill.cashierName.toLowerCase().includes(lower)) ||
          tableStr.toLowerCase().includes(lower) ||
          vehicleStr.toLowerCase().includes(lower) ||
          washerStr.toLowerCase().includes(lower) ||
          itemsMatch
        );
      });
    }

    // Sort by latest date descending
    return [...result].sort((a, b) => {
      const dateA = new Date(a.paidDate || a.date).getTime();
      const dateB = new Date(b.paidDate || b.date).getTime();
      return dateB - dateA;
    });
  }, [tabBills, searchTerm, customers]);

  // Reset pagination when active tab, search, or date filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [activeTab, searchTerm, startDate, endDate, selectedWasher, pageSize]);

  // Paginated bills
  const paginatedBills = useMemo(() => {
    const startIndex = (currentPage - 1) * pageSize;
    return filteredBills.slice(startIndex, startIndex + pageSize);
  }, [filteredBills, currentPage, pageSize]);

  const totalPages = useMemo(() => {
    return Math.ceil(filteredBills.length / pageSize) || 1;
  }, [filteredBills, pageSize]);

  // Metrics for active date filter
  const totalPendingAmount = useMemo(() => {
    return dateFilteredPendingInvoices.reduce((sum, b) => sum + b.totalAmount, 0);
  }, [dateFilteredPendingInvoices]);

  const totalPaidAmount = useMemo(() => {
    return dateFilteredPaidInvoices.reduce((sum, b) => sum + b.totalAmount, 0);
  }, [dateFilteredPaidInvoices]);

  // Date range presets helper
  const handleDatePreset = (preset: 'today' | 'yesterday' | 'this_week' | 'this_month' | 'all') => {
    const localToday = getLocalDate(new Date());
    if (preset === 'today') {
      setStartDate(localToday);
      setEndDate(localToday);
    } else if (preset === 'yesterday') {
      const y = new Date();
      y.setDate(y.getDate() - 1);
      const yStr = getLocalDate(y);
      setStartDate(yStr);
      setEndDate(yStr);
    } else if (preset === 'this_week') {
      const d = new Date();
      const day = d.getDay();
      const diff = d.getDate() - day + (day === 0 ? -6 : 1); // adjust when day is sunday
      const monday = new Date(d.setDate(diff));
      setStartDate(getLocalDate(monday));
      setEndDate(localToday);
    } else if (preset === 'this_month') {
      const d = new Date();
      const firstDay = new Date(d.getFullYear(), d.getMonth(), 1);
      setStartDate(getLocalDate(firstDay));
      setEndDate(localToday);
    } else if (preset === 'all') {
      setStartDate('');
      setEndDate('');
    }
  };

  // Actions
  const handleOpenPay = (bill: Sale) => {
    setSelectedBill(bill);
    setPaymentMethod(PaymentMethod.CASH);
    setPaymentChannel('');
    setTenderedAmount(bill.totalAmount.toString());
    setIsPayModalOpen(true);
  };

  const handleOpenDetails = (bill: Sale) => {
    setSelectedBill(bill);
    setIsDetailsModalOpen(true);
  };

  const handleCancelBill = (id: string) => {
    showConfirm(
      sw ? 'Ghairi Bili' : 'Cancel Bill',
      sw ? 'Je, una uhakika unataka kufuta kabisa bili hii ya kiporo?' : 'Are you sure you want to cancel and delete this pending bill permanently?',
      () => {
        deleteSale(id);
        showAlert(
          sw ? 'Mafanikio' : 'Success',
          sw ? 'Bili ya kiporo imefutwa.' : 'Pending bill canceled successfully.'
        );
      }
    );
  };

  // Complete Payment: converts pending bill to PAID, keeps it in paid invoices
  const handleCompletePayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBill) return;

    const tenderedVal = parseFloat(tenderedAmount) || selectedBill.totalAmount;
    if (paymentMethod === PaymentMethod.CASH && tenderedVal < selectedBill.totalAmount) {
      showAlert(
        sw ? 'Hitilafu' : 'Error',
        sw ? 'Kiasi ulichoweka ni kidogo kuliko kiasi cha deni!' : 'Amount tendered is less than total amount due!'
      );
      return;
    }

    setIsProcessing(true);

    const amountTenderedVal = paymentMethod === PaymentMethod.CASH ? tenderedVal : selectedBill.totalAmount;
    const changeVal = paymentMethod === PaymentMethod.CASH ? Math.max(0, tenderedVal - selectedBill.totalAmount) : 0;

    const updatedSale: Sale = {
      ...selectedBill,
      status: 'COMPLETED',
      wasPendingBill: true,
      paidDate: new Date().toISOString(),
      paymentMethod: paymentMethod,
      paymentChannel: (paymentMethod === PaymentMethod.MOBILE || paymentMethod === PaymentMethod.CARD) ? paymentChannel : undefined,
      amountTendered: amountTenderedVal,
      change: changeVal,
    };

    updateSale(updatedSale);
    setIsPayModalOpen(false);
    setIsProcessing(false);
    
    // Auto print completed receipt
    handlePrint(updatedSale);
    
    setSelectedBill(null);

    showAlert(
      sw ? 'Malipo Yamekamilika' : 'Payment Completed',
      sw 
        ? `Bili #${updatedSale.id} imelipwa kikamilifu na kuhamishiwa kwenye orodha ya "Bili Zilizolipwa" (Paid Invoices)!` 
        : `Bill #${updatedSale.id} is now fully paid and recorded in "Paid Invoices"!`
    );
  };

  const handlePrint = (bill: Sale) => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    const customerName = customers.find(c => c.id === bill.customerId)?.name || 'Guest';
    const isCompleted = bill.status === 'COMPLETED' || (bill.status as string) === 'PAID';

    const itemsHtml = bill.items.map(item => `
      <tr>
        <td style="padding: 4px 0; font-size: 10.5px;">${item.productName} <br/><span style="font-size: 9.5px; color: #444;">${item.quantity} x ${formatPrice(item.priceAtSale)}</span></td>
        <td style="text-align: right; padding: 4px 0; font-weight: bold; font-size: 10.5px;">${formatPrice(item.priceAtSale * item.quantity)}</td>
      </tr>
    `).join('');

    const tenderInfoHtml = isCompleted ? `
      <tr>
        <td style="padding-top: 4px; font-size: 10.5px;">Paid via ${bill.paymentMethod} ${bill.paymentChannel ? `(${bill.paymentChannel})` : ''}:</td>
        <td style="text-align: right; padding-top: 4px; font-weight: bold; font-size: 10.5px;">${formatPrice(bill.amountTendered || bill.totalAmount)}</td>
      </tr>
      <tr>
        <td style="font-size: 10.5px;">Change / Chenji:</td>
        <td style="text-align: right; font-weight: bold; font-size: 10.5px;">${formatPrice(bill.change || 0)}</td>
      </tr>
    ` : '';

    printWindow.document.write(`
      <html>
        <head>
          <title>${isCompleted ? 'Receipt' : 'Invoice'} #${bill.id}</title>
          <style>
            @page {
              margin: 0;
            }
            body {
              font-family: 'Courier New', monospace;
              font-size: 11px;
              color: #000;
              width: 72mm;
              margin: 0 auto;
              padding: 10px 4px;
              line-height: 1.3;
              box-sizing: border-box;
            }
            .header { text-align: center; margin-bottom: 12px; }
            .store-name { font-size: 14px; font-weight: bold; text-transform: uppercase; margin-bottom: 3px; }
            .divider { border-bottom: 1px dashed #000; margin: 8px 0; }
            table { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
            td { font-size: 11px; vertical-align: top; }
            th { font-size: 11px; text-align: left; border-bottom: 1px dashed #000; padding-bottom: 4px; }
            .text-right { text-align: right; }
            .total-table td { padding: 2px 0; }
            .paid-badge { font-weight: bold; font-size: 12px; border: 1px solid #000; padding: 4px; display: inline-block; margin-top: 10px; text-transform: uppercase; }
          </style>
        </head>
        <body>
          <div class="header">
            <div class="store-name">${settings.storeName || 'Nexus Store'}</div>
            <div style="font-size: 10px;">${settings.storeAddress || ''}</div>
            <div style="font-size: 10px;">${settings.storePhone || ''}</div>
            <div style="font-size: 12px; font-weight: bold; margin-top: 6px; letter-spacing: 1px;">
              ${isCompleted ? (sw ? 'RISITI YA MALIPO' : 'PAYMENT RECEIPT') : (sw ? 'BILI KIPORO / INVOICE' : 'PENDING BILL / INVOICE')}
            </div>
          </div>
          <div class="divider"></div>
          <div style="font-size: 10px; margin-bottom: 4px;"><strong>Date:</strong> ${new Date(bill.date).toLocaleString()}</div>
          ${bill.paidDate ? `<div style="font-size: 10px; margin-bottom: 4px;"><strong>Paid Date:</strong> ${new Date(bill.paidDate).toLocaleString()}</div>` : ''}
          <div style="font-size: 10px; margin-bottom: 4px;"><strong>No:</strong> #${bill.id}</div>
          <div style="font-size: 10px; margin-bottom: 4px;"><strong>Cust:</strong> ${customerName}</div>
          <div style="font-size: 10px; margin-bottom: 4px;"><strong>Cashier:</strong> ${bill.cashierName}</div>
          ${bill.tableNumber ? `<div style="font-size: 10px; margin-bottom: 4px;"><strong>Table:</strong> ${bill.tableNumber}</div>` : ''}
          ${bill.vehiclePlateNumber ? `<div style="font-size: 10px; margin-bottom: 4px;"><strong>Plate No:</strong> ${bill.vehiclePlateNumber} (${bill.bayNumber || 'Bay 1'})</div>` : ''}
          ${bill.washerStaffName ? `<div style="font-size: 10px; margin-bottom: 4px;"><strong>Washer:</strong> ${bill.washerStaffName}</div>` : ''}
          <div class="divider"></div>
          <table>
            <thead>
              <tr>
                <th style="width: 70%;">Item (Bidhaa)</th>
                <th style="text-align: right; width: 30%;">Total</th>
              </tr>
            </thead>
            <tbody>
              ${itemsHtml}
            </tbody>
          </table>
          <div class="divider"></div>
          <table class="total-table">
            <tr>
              <td><strong>TOTAL Amount:</strong></td>
              <td style="text-align: right; font-weight: bold;"><strong>${formatPrice(bill.totalAmount)}</strong></td>
            </tr>
            ${tenderInfoHtml}
          </table>
          <div style="text-align: center; margin-top: 15px;">
            <span class="paid-badge">
              ${isCompleted ? (sw ? 'IMELIPWA (PAID)' : 'PAID') : (sw ? 'HAIJALIPWA (UNPAID)' : 'UNPAID')}
            </span>
            <p style="font-size: 9.5px; margin-top: 10px; font-style: italic;">Asante kwa kufanya biashara nasi!</p>
          </div>
          <script>
            window.onload = function() { window.print(); window.close(); }
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <div className="flex flex-col h-full bg-[#F5F5F7] dark:bg-slate-900 overflow-y-auto w-full transition-colors duration-300 pb-12">
      
      {/* Top Banner Header */}
      <div className="bg-[#1A237E] dark:bg-slate-950 p-5 sm:p-6 md:p-8 rounded-b-2xl sm:rounded-b-3xl text-white shadow-lg relative overflow-hidden shrink-0">
        {/* Decorative blur shapes */}
        <div className="absolute right-0 top-0 w-72 h-72 bg-white/5 rounded-full blur-3xl pointer-events-none transform translate-x-1/3 -translate-y-1/3"></div>
        <div className="absolute left-1/3 bottom-0 w-48 h-48 bg-yellow-400/10 rounded-full blur-2xl pointer-events-none"></div>
        
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-5 relative z-10">
          <div className="min-w-0">
            <div className="flex items-center gap-3 mb-1.5">
              <div className="w-10 h-10 bg-white/10 rounded-2xl flex items-center justify-center border border-white/20 shadow-inner shrink-0">
                <Clock className="w-5 h-5 text-yellow-300" />
              </div>
              <h1 className="text-xl sm:text-2xl md:text-3xl font-black tracking-tight truncate">
                {sw ? 'Usimamizi wa Bili na Ankara' : 'Pending & Paid Invoices'}
              </h1>
            </div>
            <p className="text-white/80 text-xs sm:text-sm font-medium">
              {sw 
                ? 'Fuatilia bili za viporo, fanya malipo, na kagua orodha ya bili zilizolipwa' 
                : 'Track pending bills, process payments, and inspect settled paid invoices'}
            </p>
          </div>

          {/* Quick Metrics Header Cards */}
          <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto shrink-0">
            {/* Unpaid Pending Metric */}
            <div className="flex items-center gap-3 bg-white/10 backdrop-blur-md rounded-2xl px-3.5 py-2.5 sm:px-4 sm:py-3 border border-white/15 shadow-sm flex-1 sm:flex-initial shrink-0">
              <div className="w-8 h-8 rounded-xl bg-yellow-400/25 flex items-center justify-center text-yellow-300 shrink-0">
                <Clock className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <span className="text-[10px] uppercase font-bold text-white/70 block tracking-wider whitespace-nowrap">
                  {sw ? 'Viporo (Zinazosubiri)' : 'Pending Bills'}
                </span>
                <span className="text-sm sm:text-base md:text-lg font-black text-yellow-300 font-mono whitespace-nowrap">
                  {formatPrice(totalPendingAmount)}
                </span>
              </div>
              <span className="ml-1 px-2 py-0.5 bg-yellow-400 text-slate-950 text-[11px] font-black rounded-lg shrink-0" title={sw ? 'Bili za kipindi ulichochagua' : 'Bills in selected period'}>
                {dateFilteredPendingInvoices.length}
              </span>
            </div>

            {/* Paid Metric */}
            <div className="flex items-center gap-3 bg-white/10 backdrop-blur-md rounded-2xl px-3.5 py-2.5 sm:px-4 sm:py-3 border border-white/15 shadow-sm flex-1 sm:flex-initial shrink-0">
              <div className="w-8 h-8 rounded-xl bg-emerald-400/25 flex items-center justify-center text-emerald-300 shrink-0">
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <span className="text-[10px] uppercase font-bold text-white/70 block tracking-wider whitespace-nowrap">
                  {sw ? 'Zilizolipwa (Ankara)' : 'Paid Invoices'}
                </span>
                <span className="text-sm sm:text-base md:text-lg font-black text-emerald-300 font-mono whitespace-nowrap">
                  {formatPrice(totalPaidAmount)}
                </span>
              </div>
              <span className="ml-1 px-2 py-0.5 bg-emerald-400 text-slate-950 text-[11px] font-black rounded-lg shrink-0" title={sw ? 'Bili zilizolipwa kipindi hiki' : 'Paid bills in selected period'}>
                {dateFilteredPaidInvoices.length}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="px-3 sm:px-4 md:px-5 py-4 space-y-5 flex-1 w-full">
        
        {/* Navigation Tabs and Date Presets */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 sm:gap-4 border-b border-gray-200 dark:border-slate-800 pb-3">
          <div className="flex items-center bg-gray-200/80 dark:bg-slate-800/90 p-1 rounded-2xl border border-gray-300/50 dark:border-slate-700/60 shadow-inner overflow-x-auto max-w-full">
            
            {/* Tab 1: Pending Invoices */}
            <button
              onClick={() => setActiveTab('PENDING')}
              className={`flex items-center gap-2 px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer shrink-0 whitespace-nowrap ${
                activeTab === 'PENDING'
                  ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-300 shadow-md font-extrabold ring-1 ring-black/5 dark:ring-white/10'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <div className="w-2 h-2 rounded-full bg-amber-500 animate-pulse shrink-0"></div>
              <span>{sw ? 'Bili Zinazosubiri (Viporo)' : 'Pending Invoices'}</span>
              <span className={`px-2 py-0.5 text-[10px] font-black rounded-full shrink-0 ${
                activeTab === 'PENDING' 
                  ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300' 
                  : 'bg-gray-300/70 dark:bg-slate-700 text-gray-700 dark:text-gray-300'
              }`}>
                {dateFilteredPendingInvoices.length}
              </span>
            </button>

            {/* Tab 2: Paid Invoices */}
            <button
              onClick={() => setActiveTab('PAID')}
              className={`flex items-center gap-2 px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer shrink-0 whitespace-nowrap ${
                activeTab === 'PAID'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-md font-extrabold ring-1 ring-black/5 dark:ring-white/10'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <CheckCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{sw ? 'Bili Zilizolipwa' : 'Paid Invoices'}</span>
              <span className={`px-2 py-0.5 text-[10px] font-black rounded-full shrink-0 ${
                activeTab === 'PAID' 
                  ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300' 
                  : 'bg-gray-300/70 dark:bg-slate-700 text-gray-700 dark:text-gray-300'
              }`}>
                {dateFilteredPaidInvoices.length}
              </span>
            </button>

            {/* Tab 3: All Invoices */}
            <button
              onClick={() => setActiveTab('ALL')}
              className={`flex items-center gap-2 px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer shrink-0 whitespace-nowrap ${
                activeTab === 'ALL'
                  ? 'bg-white dark:bg-slate-900 text-[#1A237E] dark:text-indigo-400 shadow-md font-extrabold ring-1 ring-black/5 dark:ring-white/10'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <FileText className="w-3.5 h-3.5 text-[#1A237E] dark:text-indigo-400 shrink-0" />
              <span>{sw ? 'Bili Zote' : 'All Bills'}</span>
              <span className={`px-2 py-0.5 text-[10px] font-black rounded-full shrink-0 ${
                activeTab === 'ALL' 
                  ? 'bg-indigo-100 dark:bg-indigo-950/70 text-[#1A237E] dark:text-indigo-300' 
                  : 'bg-gray-300/70 dark:bg-slate-700 text-gray-700 dark:text-gray-300'
              }`}>
                {dateFilteredPendingInvoices.length + dateFilteredPaidInvoices.length}
              </span>
            </button>

          </div>

          {/* Quick Date Range Preset Buttons */}
          <div className="flex items-center gap-1.5 bg-white dark:bg-slate-800 p-1.5 rounded-2xl border border-gray-200 dark:border-slate-700 text-xs shrink-0 self-start lg:self-auto overflow-x-auto max-w-full shadow-sm">
            <span className="text-[10px] uppercase font-black text-gray-400 px-2 select-none flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-indigo-500" />
              <span>{sw ? 'Kipindi:' : 'Period:'}</span>
            </span>

            {/* Today Button */}
            <button
              onClick={() => handleDatePreset('today')}
              className={`px-3 py-1.5 rounded-xl font-black transition-all cursor-pointer shrink-0 whitespace-nowrap text-xs ${
                startDate === todayStr && endDate === todayStr
                  ? 'bg-indigo-600 text-white shadow-sm ring-1 ring-indigo-500'
                  : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-700'
              }`}
            >
              {sw ? 'Leo' : 'Today'}
            </button>

            {/* Yesterday Button */}
            <button
              onClick={() => handleDatePreset('yesterday')}
              className={`px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer shrink-0 whitespace-nowrap text-xs ${
                startDate === yesterdayStr && endDate === yesterdayStr
                  ? 'bg-indigo-600 text-white shadow-sm ring-1 ring-indigo-500'
                  : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-700'
              }`}
            >
              {sw ? 'Jana' : 'Yesterday'}
            </button>

            {/* This Week Button */}
            <button
              onClick={() => handleDatePreset('this_week')}
              className="px-3 py-1.5 rounded-xl font-bold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-700 transition-colors cursor-pointer shrink-0 whitespace-nowrap text-xs"
            >
              {sw ? 'Wiki Hii' : 'This Week'}
            </button>

            {/* This Month Button */}
            <button
              onClick={() => handleDatePreset('this_month')}
              className="px-3 py-1.5 rounded-xl font-bold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-700 transition-colors cursor-pointer shrink-0 whitespace-nowrap text-xs"
            >
              {sw ? 'Mwezi Huu' : 'This Month'}
            </button>

            {/* All Dates Button */}
            <button
              onClick={() => handleDatePreset('all')}
              className={`px-3 py-1.5 rounded-xl font-black transition-colors cursor-pointer flex items-center gap-1 shrink-0 whitespace-nowrap text-xs ${
                !startDate && !endDate
                  ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 shadow-sm'
                  : 'text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30'
              }`}
              title={sw ? 'Onyesha tarehe zote bila kikomo' : 'Show all dates'}
            >
              <span>{sw ? 'Tarehe Zote' : 'All Dates'}</span>
            </button>
          </div>
        </div>

        {/* Reminder Alert for Past Unpaid Bills (When viewing today) */}
        {pastPendingBillsCount > 0 && startDate === todayStr && endDate === todayStr && (
          <div className="bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-950/40 dark:to-orange-950/30 border border-amber-200/80 dark:border-amber-800/60 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-amber-950 dark:text-amber-200 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-xl bg-amber-500/20 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
                <Clock className="w-4.5 h-4.5 animate-pulse" />
              </div>
              <div>
                <span className="font-black text-sm block">
                  {sw 
                    ? `Kuna bili/viporo ${pastPendingBillsCount} vya siku za nyuma ambavyo havijalipwa.` 
                    : `There are ${pastPendingBillsCount} unpaid pending bills from previous days.`}
                </span>
                <span className="text-amber-700 dark:text-amber-300 text-[11px]">
                  {sw 
                    ? 'Kwa sasa unaona bili za leo pekee. Bonyeza hapa kuvuta na kutazama viporo vyote vilivyopita.' 
                    : 'Currently viewing today\'s bills only. Click below to pull and inspect all past pending bills.'}
                </span>
              </div>
            </div>
            <button
              onClick={() => handleDatePreset('all')}
              className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-black rounded-xl transition-all shrink-0 shadow cursor-pointer text-xs active:scale-95 whitespace-nowrap"
            >
              {sw ? 'Tazama Viporo Vyote' : 'View All Pending Bills'}
            </button>
          </div>
        )}

        {/* Search and Date Filter Controls Bar */}
        <div className="bg-white dark:bg-slate-800 p-4 md:p-5 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-sm flex flex-col lg:flex-row gap-4 items-stretch lg:items-center justify-between">
          
          {/* Search Input */}
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4.5 h-4.5 text-gray-400" />
            <input 
              type="text" 
              placeholder={sw 
                ? (settings.businessType === 'CAR_WASH' 
                    ? 'Tafuta namba ya gari, ankara, mteja, muoshaji, huduma...' 
                    : 'Tafuta kwa namba ya ankara, jina la mteja, meza, bidhaa, au mhudumu...')
                : 'Search by invoice #, customer, table, item, or cashier...'} 
              className="w-full pl-11 pr-4 py-2.5 bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 focus:border-indigo-500 rounded-2xl focus:ring-2 focus:ring-indigo-500/20 text-xs sm:text-sm outline-none transition-all dark:text-white"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm('')}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Date Filter Inputs (Kuanzia Tarehe -> Hadi Tarehe) + Washer Filter */}
          <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
            {/* Start Date (Kuanzia) */}
            <div className="flex items-center space-x-1.5 bg-gray-50 dark:bg-slate-900 p-1 rounded-2xl border border-gray-200 dark:border-slate-700 flex-1 sm:flex-initial">
              <div className="flex items-center space-x-1 pl-2.5 text-gray-500 dark:text-gray-400">
                <Calendar className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span className="text-[11px] font-bold uppercase">{sw ? 'Kuanzia:' : 'From:'}</span>
              </div>
              <input 
                type="date" 
                value={startDate} 
                onChange={(e) => setStartDate(e.target.value)} 
                className="px-2.5 py-1.5 bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-900 dark:text-white outline-none cursor-pointer"
                title={sw ? 'Tarehe ya kuanzia kuvuta bili' : 'Start date to pull bills'}
              />
            </div>

            {/* End Date (Hadi) */}
            <div className="flex items-center space-x-1.5 bg-gray-50 dark:bg-slate-900 p-1 rounded-2xl border border-gray-200 dark:border-slate-700 flex-1 sm:flex-initial">
              <div className="flex items-center space-x-1 pl-2.5 text-gray-500 dark:text-gray-400">
                <Calendar className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span className="text-[11px] font-bold uppercase">{sw ? 'Hadi:' : 'To:'}</span>
              </div>
              <input 
                type="date" 
                value={endDate} 
                onChange={(e) => setEndDate(e.target.value)} 
                className="px-2.5 py-1.5 bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-900 dark:text-white outline-none cursor-pointer"
                title={sw ? 'Tarehe ya mwisho ya kuvuta bili' : 'End date to pull bills'}
              />
            </div>

            {/* Washer Selector (Car Wash specific) */}
            {settings.businessType === 'CAR_WASH' && availableWashers.length > 0 && (
              <div className="flex items-center space-x-1.5 bg-gray-50 dark:bg-slate-900 p-1 rounded-2xl border border-gray-200 dark:border-slate-700 flex-1 sm:flex-initial">
                <div className="flex items-center space-x-1 pl-2.5 text-gray-500 dark:text-gray-400">
                  <User className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0" />
                  <span className="text-[11px] font-bold uppercase">{sw ? 'Muoshaji:' : 'Washer:'}</span>
                </div>
                <select
                  value={selectedWasher}
                  onChange={(e) => setSelectedWasher(e.target.value)}
                  className="px-2.5 py-1.5 bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-900 dark:text-white outline-none cursor-pointer"
                >
                  <option value="all">{sw ? 'Wote' : 'All'}</option>
                  {availableWashers.map(w => (
                    <option key={w} value={w}>{w}</option>
                  ))}
                </select>
              </div>
            )}

            {/* Reset / Clear Button */}
            {(startDate !== todayStr || endDate !== todayStr || searchTerm || selectedWasher !== 'all') && (
              <button
                onClick={() => { 
                  setStartDate(todayStr); 
                  setEndDate(todayStr); 
                  setSearchTerm(''); 
                  setSelectedWasher('all');
                }}
                className="px-3 py-2 bg-gray-100 dark:bg-slate-700 hover:bg-gray-200 dark:hover:bg-slate-600 text-gray-700 dark:text-gray-200 rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 shadow-sm"
                title={sw ? 'Rejesha kwenye bili za leo' : 'Reset to today\'s bills'}
              >
                <RotateCcw className="w-3.5 h-3.5 text-gray-500" />
                <span>{sw ? 'Bili za Leo' : 'Reset Today'}</span>
              </button>
            )}
          </div>

          {/* Active Period / Matches Summary Indicator */}
          <div className="flex items-center gap-2 shrink-0 bg-indigo-50 dark:bg-indigo-950/40 px-3.5 py-2 rounded-2xl border border-indigo-100/60 dark:border-indigo-900/50">
            <span className="text-[11px] font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
              {sw ? 'Zilizopo:' : 'Matches:'}
            </span>
            <span className="px-2.5 py-0.5 bg-[#1A237E] dark:bg-indigo-600 text-white font-black text-xs rounded-lg shadow-sm">
              {filteredBills.length}
            </span>
          </div>

        </div>

        {/* Dashboard Grid List of Invoices (Pending / Paid) */}
        {filteredBills.length > 0 ? (
          <div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
              {paginatedBills.map((bill) => {
                const customerName = customers.find(c => c.id === bill.customerId)?.name || 'Guest';
                const isPaid = bill.status === 'COMPLETED' || (bill.status as string) === 'PAID';

                return (
                  <div 
                    key={bill.id} 
                    className={`bg-white dark:bg-slate-800 rounded-3xl border transition-all duration-300 flex flex-col justify-between overflow-hidden group hover:-translate-y-1 shadow-sm hover:shadow-xl ${
                      isPaid 
                        ? 'border-emerald-100 dark:border-emerald-950/50' 
                        : 'border-gray-100 dark:border-slate-800/80'
                    }`}
                  >
                    {/* Card Header */}
                    <div className={`p-4 sm:p-5 border-b shrink-0 ${
                      isPaid 
                        ? 'bg-gradient-to-r from-emerald-50/60 to-emerald-50/20 dark:from-emerald-950/30 dark:to-emerald-950/10 border-emerald-100 dark:border-emerald-950/50' 
                        : 'bg-gradient-to-r from-amber-50/50 to-amber-50/10 dark:from-amber-950/25 dark:to-amber-950/5 border-amber-100/60 dark:border-slate-700/50'
                    }`}>
                      {/* Top Line: Invoice # and Status Badge */}
                      <div className="flex items-center justify-between gap-2 mb-2 min-w-0">
                        <span 
                          className="font-mono text-sm sm:text-base font-black text-gray-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-blue-400 transition-colors truncate min-w-0"
                          title={`#${bill.id}`}
                        >
                          #{bill.id}
                        </span>

                        {isPaid ? (
                          <span className="px-2.5 py-1 bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 text-[11px] font-black uppercase rounded-xl border border-emerald-300/70 dark:border-emerald-800/50 flex items-center gap-1.5 shadow-sm shrink-0 whitespace-nowrap">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            <span>{sw ? 'Imelipwa' : 'Paid'}</span>
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 text-[11px] font-black uppercase rounded-xl border border-amber-300/70 dark:border-amber-800/50 flex items-center gap-1.5 shadow-sm shrink-0 whitespace-nowrap">
                            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse shrink-0"></span>
                            <span>{sw ? 'Inasubiri' : 'Pending'}</span>
                          </span>
                        )}
                      </div>

                      {/* Date & Time Row */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500 dark:text-gray-400 mb-3">
                        <div className="flex items-center gap-1 shrink-0">
                          <Calendar className="w-3.5 h-3.5 text-gray-400" />
                          <span>{new Date(bill.date).toLocaleDateString()}</span>
                          <span>•</span>
                          <span>{new Date(bill.date).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</span>
                        </div>
                        {isPaid && bill.paidDate && (
                          <span className="px-1.5 py-0.5 bg-emerald-50 dark:bg-emerald-950/40 text-[10px] text-emerald-700 dark:text-emerald-300 font-bold rounded border border-emerald-200/60 dark:border-emerald-800/40 shrink-0">
                            {sw ? 'Ililipwa:' : 'Paid:'} {new Date(bill.paidDate).toLocaleDateString()}
                          </span>
                        )}
                      </div>

                      {/* Customer & Table Row */}
                      <div className="flex justify-between items-center gap-2 pt-2.5 border-t border-gray-200/60 dark:border-slate-700/60">
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-black text-xs uppercase shadow-inner shrink-0 ${
                            isPaid
                              ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                              : 'bg-[#1A237E]/10 dark:bg-indigo-950/40 text-[#1A237E] dark:text-indigo-400'
                          }`}>
                            {customerName.charAt(0)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest block leading-tight">{sw ? 'Mteja' : 'Customer'}</span>
                            <span className="text-xs sm:text-sm font-bold text-gray-900 dark:text-white truncate block" title={customerName}>{customerName}</span>
                          </div>
                        </div>

                        {bill.tableNumber && (
                          <div className="text-right shrink-0">
                            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest block leading-tight">{sw ? 'Meza' : 'Table'}</span>
                            <span className="px-2 py-0.5 bg-orange-50 dark:bg-orange-950/40 border border-orange-200/60 dark:border-orange-900/40 rounded-lg text-orange-700 dark:text-orange-300 text-xs font-black inline-block">
                              {bill.tableNumber}
                            </span>
                          </div>
                        )}

                        {bill.vehiclePlateNumber && (
                          <div className="text-right shrink-0">
                            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest block leading-tight">{sw ? 'Gari' : 'Vehicle'}</span>
                            <span className="px-2 py-0.5 bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-200/60 dark:border-cyan-900/40 rounded-lg text-cyan-700 dark:text-cyan-300 text-xs font-black inline-block font-mono">
                              {bill.vehiclePlateNumber}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* If Paid, show Payment Method Tag */}
                      {isPaid && (
                        <div className="mt-2.5 pt-2 border-t border-emerald-100/80 dark:border-emerald-950/50 flex items-center justify-between text-[11px] gap-2">
                          <span className="text-gray-500 dark:text-gray-400 font-medium shrink-0">
                            {sw ? 'Njia ya Malipo:' : 'Paid Via:'}
                          </span>
                          <span className="px-2 py-0.5 bg-emerald-100/70 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 font-bold rounded-lg truncate text-right">
                            {bill.paymentMethod} {bill.paymentChannel ? `(${bill.paymentChannel})` : ''}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Bill Items list preview */}
                    <div className="p-4 sm:p-5 flex-1 space-y-3 max-h-52 overflow-y-auto bg-gray-50/10 dark:bg-slate-900/10">
                      <span className="text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider block mb-1">
                        {sw ? 'Bidhaa na Maelezo' : 'Items & Details'}
                      </span>
                      {bill.items.map((item, idx) => (
                        <div key={idx} className="border-b border-dashed border-gray-150/40 dark:border-slate-800 pb-2.5 last:border-0 last:pb-0">
                          <div className="font-bold text-gray-800 dark:text-gray-200 truncate pr-2 text-xs mb-1" title={item.productName}>
                            {item.productName}
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-gray-500 dark:text-gray-400">
                            <div className="flex items-center gap-2">
                              <span className="bg-yellow-100 dark:bg-yellow-950/40 text-yellow-800 dark:text-yellow-400 px-1.5 py-0.5 rounded font-black font-mono">
                                {sw ? 'Idadi' : 'Qty'}: {item.quantity}
                              </span>
                              <span>•</span>
                              <span className="font-mono">
                                {sw ? 'Bei' : 'Price'}: {formatPrice(item.priceAtSale)}
                              </span>
                            </div>
                            <span className="text-gray-900 dark:text-white font-black font-mono">
                              {sw ? 'Jumla' : 'Total'}: {formatPrice(item.priceAtSale * item.quantity)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Card Actions Footer */}
                    <div className="p-4 sm:p-5 bg-gray-50/50 dark:bg-slate-800/40 border-t border-gray-100 dark:border-slate-700/50 space-y-3 sm:space-y-4">
                      <div className="flex justify-between items-center gap-2">
                        <span className="text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wider shrink-0">
                          {isPaid ? (sw ? 'Jumla Iliyolipwa' : 'Total Paid') : (sw ? 'Jumla ya Malipo' : 'Total Amount Due')}
                        </span>
                        <span className={`text-base sm:text-lg font-black font-mono truncate text-right ${
                          isPaid ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#1A237E] dark:text-indigo-400'
                        }`}>
                          {formatPrice(bill.totalAmount)}
                        </span>
                      </div>

                      {/* Car Wash Status */}
                      {settings.businessType === 'CAR_WASH' && (
                        <div className="flex justify-between items-center bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl p-1 mb-2">
                            {['WAITING', 'WASHING', 'COMPLETED'].map(st => (
                                <button
                                    key={st}
                                    onClick={() => {
                                        updateSale({ ...bill, carWashStatus: st as any });
                                    }}
                                    className={`flex-1 py-1.5 text-[10px] sm:text-xs font-bold rounded-lg transition-colors ${
                                        (bill.carWashStatus || 'WAITING') === st 
                                        ? (st === 'WAITING' ? 'bg-amber-100 text-amber-700' : st === 'WASHING' ? 'bg-blue-100 text-blue-700' : 'bg-emerald-100 text-emerald-700')
                                        : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-slate-800'
                                    }`}
                                >
                                    {st === 'WAITING' ? (sw ? 'Inasubiri' : 'Waiting') : st === 'WASHING' ? (sw ? 'Inaoshwa' : 'Washing') : (sw ? 'Tayari' : 'Completed')}
                                </button>
                            ))}
                        </div>
                      )}
                      {/* Action Buttons */}
                      {isPaid ? (
                        <div className="grid grid-cols-2 gap-2">
                          <button 
                            onClick={() => handleOpenDetails(bill)}
                            className="py-2.5 bg-white dark:bg-slate-800 hover:bg-gray-100 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-200 rounded-xl border border-gray-200 dark:border-slate-700 flex justify-center items-center gap-1.5 text-xs font-bold transition-all cursor-pointer shadow-sm"
                            title={sw ? 'Angalia Maelezo' : 'View Details'}
                          >
                            <Eye className="w-4 h-4 text-gray-500" />
                            <span>{sw ? 'Angalia' : 'Details'}</span>
                          </button>

                          <button 
                            onClick={() => handlePrint(bill)}
                            className="py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl flex justify-center items-center gap-1.5 text-xs font-bold transition-all cursor-pointer shadow-md"
                            title={sw ? 'Chapa Risiti' : 'Print Receipt'}
                          >
                            <Printer className="w-4 h-4" />
                            <span>{sw ? 'Chapa Risiti' : 'Print Receipt'}</span>
                          </button>
                        </div>
                      ) : (
                        <div className="grid grid-cols-4 gap-2">
                          <button 
                            onClick={() => handleOpenDetails(bill)}
                            className="py-2.5 bg-white dark:bg-slate-800 hover:bg-gray-100 dark:hover:bg-slate-700 text-gray-600 dark:text-gray-300 rounded-xl border border-gray-200 dark:border-slate-700 flex justify-center items-center transition-all cursor-pointer"
                            title={sw ? 'Angalia' : 'View Details'}
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          <button 
                            onClick={() => handlePrint(bill)}
                            className="py-2.5 bg-white dark:bg-slate-800 hover:bg-gray-100 dark:hover:bg-slate-700 text-gray-600 dark:text-gray-300 rounded-xl border border-gray-200 dark:border-slate-700 flex justify-center items-center transition-all cursor-pointer"
                            title={sw ? 'Chapa Ankara' : 'Print Invoice'}
                          >
                            <Printer className="w-4 h-4" />
                          </button>

                          <button 
                            onClick={() => handleCancelBill(bill.id)}
                            className="py-2.5 bg-red-50 dark:bg-red-950/20 hover:bg-red-100 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 rounded-xl border border-red-100/30 flex justify-center items-center transition-all cursor-pointer"
                            title={sw ? 'Ghairi' : 'Cancel Bill'}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>

                          <button 
                            onClick={() => handleOpenPay(bill)}
                            className="py-2.5 bg-green-600 hover:bg-green-700 text-white font-bold rounded-xl flex justify-center items-center transition-all shadow-md cursor-pointer"
                            title={sw ? 'Lipa Sasa' : 'Pay Now'}
                          >
                            <Check className="w-4.5 h-4.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pagination Controls */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mt-8 p-4 bg-white dark:bg-slate-800 rounded-3xl border border-gray-100 dark:border-slate-800/80 shadow-sm">
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-500 dark:text-gray-400">
                  {sw ? 'Mistari kwa kila ukurasa:' : 'Rows per page:'}
                </span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl px-3 py-1.5 text-xs font-bold text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                >
                  <option value={12}>12</option>
                  <option value={24}>24</option>
                  <option value={48}>48</option>
                </select>
                <span className="text-xs text-gray-400 dark:text-gray-500 ml-2">
                  {sw 
                    ? `Inaonyesha ${(currentPage - 1) * pageSize + 1}-${Math.min(currentPage * pageSize, filteredBills.length)} kati ya ${filteredBills.length}`
                    : `Showing ${(currentPage - 1) * pageSize + 1}-${Math.min(currentPage * pageSize, filteredBills.length)} of ${filteredBills.length}`}
                </span>
              </div>
              
              <div className="flex items-center gap-1">
                <button
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                  className="p-2 bg-gray-50 dark:bg-slate-900 rounded-xl border border-gray-200 dark:border-slate-700 hover:bg-gray-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-gray-50 dark:disabled:hover:bg-slate-900 transition flex items-center cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4 text-gray-600 dark:text-gray-400" />
                </button>
                
                <span className="text-xs font-bold px-3 text-gray-700 dark:text-gray-300">
                  {sw ? `Ukurasa ${currentPage} wa ${totalPages}` : `Page ${currentPage} of ${totalPages}`}
                </span>
                
                <button
                  disabled={currentPage === totalPages}
                  onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                  className="p-2 bg-gray-50 dark:bg-slate-900 rounded-xl border border-gray-200 dark:border-slate-700 hover:bg-gray-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-gray-50 dark:disabled:hover:bg-slate-900 transition flex items-center cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4 text-gray-600 dark:text-gray-400" />
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-800 border border-gray-100 dark:border-slate-800 rounded-3xl p-10 sm:p-14 text-center shadow-sm max-w-md mx-auto mt-6">
            <div className="w-16 h-16 bg-gray-50 dark:bg-slate-900 border border-gray-100 dark:border-slate-800 rounded-full flex items-center justify-center mx-auto mb-4 text-gray-400 dark:text-gray-600">
              <ShoppingCart className="w-8 h-8" />
            </div>
            <h3 className="text-gray-950 dark:text-white text-lg font-bold mb-1">
              {activeTab === 'PAID'
                ? (sw ? 'Hakuna Bili Zilizolipwa Zilizopatikana' : 'No Paid Invoices Found')
                : (sw ? 'Hakuna Bili Zinazosubiri Zilizopatikana' : 'No Pending Bills Found')}
            </h3>
            <p className="text-gray-500 dark:text-gray-400 text-xs sm:text-sm max-w-sm mx-auto mb-6">
              {sw 
                ? 'Hakuna ankara au bili zinazofanana na tarehe au vigezo ulivyochagua hapo juu.' 
                : 'There are no bills or invoices matching your selected dates or search criteria.'}
            </p>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                onClick={() => handleDatePreset('today')}
                className="px-4 py-2 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-bold text-xs rounded-xl transition cursor-pointer"
              >
                {sw ? 'Bili za Leo' : 'Today\'s Bills'}
              </button>
              <button
                onClick={() => handleDatePreset('all')}
                className="px-4 py-2 bg-gray-100 dark:bg-slate-700 hover:bg-gray-200 dark:hover:bg-slate-600 text-gray-800 dark:text-gray-200 font-bold text-xs rounded-xl transition cursor-pointer"
              >
                {sw ? 'Tazama Tarehe Zote' : 'View All Dates'}
              </button>
            </div>
          </div>
        )}

      </div>

      {/* Details Modal */}
      {isDetailsModalOpen && selectedBill && (
        <div className="fixed inset-0 z-[1000] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] w-full max-w-md overflow-hidden border border-gray-100 dark:border-slate-800 shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="p-6 border-b border-gray-100 dark:border-slate-800 bg-gray-50/80 dark:bg-slate-800/80 flex justify-between items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0">
                  <h3 className="text-base sm:text-lg font-mono font-black text-gray-900 dark:text-white truncate" title={`#${selectedBill.id}`}>
                    #{selectedBill.id}
                  </h3>
                  {selectedBill.status === 'COMPLETED' ? (
                    <span className="px-2.5 py-0.5 bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[10px] font-black uppercase rounded-lg shrink-0 whitespace-nowrap">
                      {sw ? 'Imelipwa' : 'Paid'}
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-black uppercase rounded-lg shrink-0 whitespace-nowrap">
                      {sw ? 'Inasubiri' : 'Pending'}
                    </span>
                  )}
                </div>
                <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-widest mt-0.5">{sw ? 'Maelezo ya Ankara' : 'Invoice Details'}</p>
              </div>
              <button 
                onClick={() => setIsDetailsModalOpen(false)}
                className="w-8 h-8 rounded-full bg-white dark:bg-slate-800 border border-gray-100 dark:border-slate-800 shadow-sm flex justify-center items-center text-gray-400 hover:text-gray-900 dark:hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[60vh] overflow-y-auto">
              <div className="grid grid-cols-2 gap-4 text-xs">
                <div>
                  <span className="text-gray-400 font-bold">{sw ? 'Tarehe ya Kuundwa' : 'Created Date'}:</span>
                  <p className="text-gray-900 dark:text-white font-bold">{new Date(selectedBill.date).toLocaleDateString()} {new Date(selectedBill.date).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</p>
                </div>
                <div>
                  <span className="text-gray-400 font-bold">{sw ? 'Mhudumu' : 'Cashier'}:</span>
                  <p className="text-gray-900 dark:text-white font-bold">{selectedBill.cashierName}</p>
                </div>
                <div>
                  <span className="text-gray-400 font-bold">{sw ? 'Mteja' : 'Customer'}:</span>
                  <p className="text-gray-900 dark:text-white font-bold">{customers.find(c => c.id === selectedBill.customerId)?.name || 'Guest'}</p>
                </div>
                {selectedBill.tableNumber && (
                  <div>
                    <span className="text-gray-400 font-bold">{sw ? 'Meza' : 'Table'}:</span>
                    <p className="text-orange-500 dark:text-orange-400 font-black">{selectedBill.tableNumber}</p>
                  </div>
                )}
                {selectedBill.vehiclePlateNumber && (
                  <div>
                    <span className="text-gray-400 font-bold">{sw ? 'Namba ya Gari' : 'Vehicle Plate'}:</span>
                    <p className="text-cyan-600 dark:text-cyan-400 font-mono font-black">{selectedBill.vehiclePlateNumber}</p>
                  </div>
                )}
                {selectedBill.vehicleType && (
                  <div>
                    <span className="text-gray-400 font-bold">{sw ? 'Aina ya Gari' : 'Vehicle Type'}:</span>
                    <p className="text-gray-900 dark:text-white font-bold">{selectedBill.vehicleType}</p>
                  </div>
                )}
                {selectedBill.bayNumber && (
                  <div>
                    <span className="text-gray-400 font-bold">{sw ? 'Kituo (Bay)' : 'Wash Bay'}:</span>
                    <p className="text-gray-900 dark:text-white font-bold">{selectedBill.bayNumber}</p>
                  </div>
                )}
                {selectedBill.washerStaffName && (
                  <div>
                    <span className="text-gray-400 font-bold">{sw ? 'Muoshaji' : 'Washer'}:</span>
                    <p className="text-gray-900 dark:text-white font-bold">{selectedBill.washerStaffName}</p>
                  </div>
                )}
                {selectedBill.washStatus && (
                  <div>
                    <span className="text-gray-400 font-bold">{sw ? 'Hali ya Osha' : 'Wash Status'}:</span>
                    <p className="text-cyan-700 dark:text-cyan-300 font-bold">{selectedBill.washStatus}</p>
                  </div>
                )}
                {selectedBill.paidDate && (
                  <div>
                    <span className="text-gray-400 font-bold">{sw ? 'Tarehe ya Malipo' : 'Paid Date'}:</span>
                    <p className="text-emerald-600 dark:text-emerald-400 font-bold">{new Date(selectedBill.paidDate).toLocaleDateString()} {new Date(selectedBill.paidDate).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</p>
                  </div>
                )}
                {selectedBill.status === 'COMPLETED' && (
                  <div>
                    <span className="text-gray-400 font-bold">{sw ? 'Njia ya Malipo' : 'Payment Method'}:</span>
                    <p className="text-gray-900 dark:text-white font-bold">{selectedBill.paymentMethod} {selectedBill.paymentChannel ? `(${selectedBill.paymentChannel})` : ''}</p>
                  </div>
                )}
              </div>

              <div className="border-t border-dashed border-gray-100 dark:border-slate-800 pt-4">
                <span className="text-xs font-bold text-gray-400 uppercase tracking-widest block mb-2">{sw ? 'Orodha ya Bidhaa' : 'Purchased Items'}</span>
                <div className="space-y-3 bg-gray-50 dark:bg-slate-900/60 p-4 rounded-2xl border border-gray-100 dark:border-slate-800/80">
                  {selectedBill.items.map((item, idx) => (
                    <div key={idx} className="border-b border-dashed border-gray-150/40 dark:border-slate-800 pb-2.5 last:border-0 last:pb-0 text-xs text-gray-800 dark:text-gray-300">
                      <div className="font-bold text-gray-950 dark:text-white mb-1">
                        {item.productName}
                      </div>
                      <div className="flex justify-between items-center text-[10px] text-gray-500 dark:text-gray-400 font-medium">
                        <div className="flex items-center gap-2">
                          <span className="bg-yellow-100 dark:bg-yellow-950/40 text-yellow-800 dark:text-yellow-400 px-1.5 py-0.5 rounded font-bold font-mono">
                            {sw ? 'Idadi' : 'Qty'}: {item.quantity}
                          </span>
                          <span>•</span>
                          <span className="font-mono">
                            {sw ? 'Bei ya Moja' : 'Unit Price'}: {formatPrice(item.priceAtSale)}
                          </span>
                        </div>
                        <span className="text-gray-950 dark:text-white font-black font-mono">
                          {sw ? 'Jumla' : 'Total'}: {formatPrice(item.priceAtSale * item.quantity)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-between items-center text-sm font-bold pt-2">
                <span className="text-gray-500 dark:text-gray-400">{sw ? 'Jumla Kuu' : 'Grand Total'}:</span>
                <span className="text-lg font-black text-[#1A237E] dark:text-indigo-400">{formatPrice(selectedBill.totalAmount)}</span>
              </div>
            </div>

            <div className="p-4 bg-gray-50 dark:bg-slate-900/40 border-t border-gray-100 dark:border-slate-800 flex gap-3">
              <button 
                onClick={() => { setIsDetailsModalOpen(false); handlePrint(selectedBill); }}
                className="flex-1 py-3 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-600 dark:text-gray-300 font-bold rounded-xl shadow-sm text-xs flex justify-center items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>{selectedBill.status === 'COMPLETED' ? (sw ? 'Chapa Risiti' : 'Print Receipt') : (sw ? 'Chapa Ankara' : 'Print Invoice')}</span>
              </button>
              {selectedBill.status === 'PENDING' && (
                <button 
                  onClick={() => { setIsDetailsModalOpen(false); handleOpenPay(selectedBill); }}
                  className="flex-1 py-3 bg-green-600 hover:bg-green-700 text-white font-bold rounded-xl shadow-md text-xs flex justify-center items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4.5 h-4.5" />
                  <span>{sw ? 'Nenda Kwenye Malipo' : 'Proceed to Pay'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Payment Processing Modal */}
      {isPayModalOpen && selectedBill && (
        <div className="fixed inset-0 z-[1000] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] w-full max-w-sm overflow-hidden border border-gray-100 dark:border-slate-800 shadow-2xl animate-in zoom-in-95 duration-200">
            <form onSubmit={handleCompletePayment}>
              
              <div className="p-6 pt-8 text-center border-b border-gray-150/40 dark:border-slate-800 bg-gray-55/20">
                <div className="w-14 h-14 bg-green-100 dark:bg-green-950/40 rounded-full flex items-center justify-center text-green-600 dark:text-green-400 mx-auto mb-3">
                  <Banknote className="w-7 h-7" />
                </div>
                <h3 className="text-base font-black text-gray-900 dark:text-white">
                  {sw ? 'Kamilisha Malipo' : 'Settle Invoice Bill'}
                </h3>
                <p className="text-xs text-gray-500 font-semibold mb-3">
                  {sw ? 'Ankara' : 'Invoice'} #{selectedBill.id}
                </p>
                <div className="bg-[#1A237E]/5 dark:bg-indigo-950/20 py-3 rounded-2xl border border-[#1A237E]/10">
                  <span className="text-[10px] font-black uppercase text-gray-500 tracking-wider block">
                    {sw ? 'Kiasi cha Kulipa' : 'TOTAL AMOUNT DUE'}
                  </span>
                  <span className="text-xl font-mono font-black text-[#1A237E] dark:text-indigo-400">
                    {formatPrice(selectedBill.totalAmount)}
                  </span>
                </div>
              </div>

              <div className="p-6 space-y-4">
                
                {/* Payment Methods */}
                <div>
                  <label className="block text-[11px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest mb-2 px-1">
                    {sw ? 'Njia ya Malipo' : 'PAYMENT METHOD'}
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    <button 
                      type="button"
                      onClick={() => setPaymentMethod(PaymentMethod.CASH)} 
                      className={`py-3 rounded-xl border-2 transition-all flex flex-col items-center justify-center gap-1.5 cursor-pointer ${paymentMethod === PaymentMethod.CASH ? 'border-indigo-600 bg-indigo-50/50 text-[#1A237E] dark:text-indigo-400 dark:border-indigo-500 dark:bg-indigo-950/20 shadow-sm' : 'border-gray-100 dark:border-slate-800 hover:border-gray-200 text-gray-500 dark:text-gray-400'}`}
                    >
                      <Banknote className="w-5 h-5" />
                      <span className="text-[10px] font-bold uppercase">{sw ? 'Pesa' : 'Cash'}</span>
                    </button>
                    <button 
                      type="button"
                      onClick={() => setPaymentMethod(PaymentMethod.CARD)} 
                      className={`py-3 rounded-xl border-2 transition-all flex flex-col items-center justify-center gap-1.5 cursor-pointer ${paymentMethod === PaymentMethod.CARD ? 'border-indigo-600 bg-indigo-50/50 text-[#1A237E] dark:text-indigo-400 dark:border-indigo-500 dark:bg-indigo-950/20 shadow-sm' : 'border-gray-100 dark:border-slate-800 hover:border-gray-200 text-gray-500 dark:text-gray-400'}`}
                    >
                      <CreditCard className="w-5 h-5" />
                      <span className="text-[10px] font-bold uppercase">{sw ? 'Kadi' : 'Card'}</span>
                    </button>
                    <button 
                      type="button"
                      onClick={() => setPaymentMethod(PaymentMethod.MOBILE)} 
                      className={`py-3 rounded-xl border-2 transition-all flex flex-col items-center justify-center gap-1.5 cursor-pointer ${paymentMethod === PaymentMethod.MOBILE ? 'border-indigo-600 bg-indigo-50/50 text-[#1A237E] dark:text-indigo-400 dark:border-indigo-500 dark:bg-indigo-950/20 shadow-sm' : 'border-gray-100 dark:border-slate-800 hover:border-gray-200 text-gray-500 dark:text-gray-400'}`}
                    >
                      <Smartphone className="w-5 h-5" />
                      <span className="text-[10px] font-bold uppercase">{sw ? 'Simu' : 'Mobile'}</span>
                    </button>
                  </div>
                </div>

                {/* Mobile sub-channel selector */}
                {paymentMethod === PaymentMethod.MOBILE && (
                  <div className="space-y-2 p-1 bg-indigo-50/30 dark:bg-indigo-950/10 rounded-2xl border border-dashed border-indigo-150 dark:border-slate-800 animate-in slide-in-from-top-2 duration-200 p-3">
                    <label className="block text-[11px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest mb-1.5">
                      {sw ? 'Mtandao wa Simu' : 'MOBILE CHANNEL'}
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {(settings.mobilePaymentChannels || ['Mpesa', 'Tigopesa', 'Halopesa', 'AirtelMoney']).map(channel => (
                        <button
                          key={channel}
                          type="button"
                          onClick={() => setPaymentChannel(channel)}
                          className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all text-center cursor-pointer ${paymentChannel === channel ? 'bg-indigo-600 border-indigo-600 text-white shadow-md font-extrabold scale-[1.02]' : 'bg-white dark:bg-slate-900 border-gray-150 dark:border-slate-800 text-gray-700 dark:text-gray-300 hover:border-gray-200'}`}
                        >
                          {channel}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Card provider sub-selector */}
                {paymentMethod === PaymentMethod.CARD && (
                  <div className="space-y-2 p-1 bg-indigo-50/30 dark:bg-indigo-950/10 rounded-2xl border border-dashed border-indigo-150 dark:border-slate-800 animate-in slide-in-from-top-2 duration-200 p-3">
                    <label className="block text-[11px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest mb-1.5">
                      {sw ? 'Benki / Kadi' : 'CARD PROVIDER'}
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {(settings.cardPaymentProviders || ['NMB', 'CRDB', 'NBC']).map(provider => (
                        <button
                          key={provider}
                          type="button"
                          onClick={() => setPaymentChannel(provider)}
                          className={`py-2 px-1.5 rounded-xl text-xs font-bold border transition-all text-center cursor-pointer ${paymentChannel === provider ? 'bg-indigo-600 border-indigo-600 text-white shadow-md font-extrabold scale-[1.02]' : 'bg-white dark:bg-slate-900 border-gray-150 dark:border-slate-800 text-gray-700 dark:text-gray-300 hover:border-gray-200'}`}
                        >
                          {provider}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Tendered Amount */}
                {paymentMethod === PaymentMethod.CASH && (
                  <div className="bg-gray-50 dark:bg-slate-900/60 p-4 rounded-2xl border border-gray-100 dark:border-slate-800/80">
                    <label className="block text-[11px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-widest mb-1.5 px-0.5">
                      {sw ? 'Kiasi Alichotoa (Tendered)' : 'TENDERED AMOUNT'}
                    </label>
                    <input 
                      type="number" 
                      value={tenderedAmount} 
                      onChange={(e) => setTenderedAmount(e.target.value)} 
                      className="w-full text-2xl font-black bg-white dark:bg-slate-800 border border-gray-100 dark:border-slate-800 rounded-xl px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none text-gray-900 dark:text-white" 
                      placeholder={selectedBill.totalAmount.toString()} 
                      autoFocus
                    />
                    
                    {/* Change calculations */}
                    <div className="flex justify-between items-center mt-3 pt-2 text-xs border-t border-dashed border-gray-200 dark:border-slate-800">
                      <span className="font-bold text-gray-400 uppercase tracking-widest">
                        {sw ? 'Chenji (Change Due)' : 'CHANGE DUE'}
                      </span>
                      <span className={`text-sm font-black ${(parseFloat(tenderedAmount) || 0) < selectedBill.totalAmount ? 'text-red-500' : 'text-green-600 dark:text-green-400'}`}>
                        {formatPrice(Math.max(0, (parseFloat(tenderedAmount) || 0) - selectedBill.totalAmount))}
                      </span>
                    </div>
                  </div>
                )}

              </div>

              {/* Form Buttons */}
              <div className="p-4 bg-gray-50 dark:bg-slate-900/40 border-t border-gray-100 dark:border-slate-800 flex gap-3">
                <button
                  type="button"
                  onClick={() => setIsPayModalOpen(false)}
                  className="flex-1 py-3 text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-slate-800 font-bold rounded-xl text-xs transition-colors cursor-pointer"
                  disabled={isProcessing}
                >
                  {sw ? 'Ghairi' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 bg-green-600 hover:bg-green-700 text-white font-black rounded-xl shadow-md text-xs flex justify-center items-center gap-1.5 transition-colors cursor-pointer"
                  disabled={isProcessing}
                >
                  {isProcessing ? (
                    <div className="w-4.5 h-4.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  ) : (
                    <>
                      <Check className="w-4.5 h-4.5" />
                      <span>{sw ? 'Lipa / Kamilisha' : 'Settle / Complete'}</span>
                    </>
                  )}
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

    </div>
  );
};

export default PendingBills;
