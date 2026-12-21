import React, { useState, useMemo, useEffect } from 'react';
import { useStore } from '../context/StoreContext';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LineChart, Line, Legend } from 'recharts';
import { DollarSign, ShoppingBag, Package, Sparkles, Loader2, ArrowUpRight, TrendingUp, TrendingDown, Wallet, BarChart3, Calendar, Filter, ChevronDown, User, CheckCircle, Clock, ShieldAlert, Landmark, MessageSquare } from 'lucide-react';
import { Product, Sale } from '../types';
import { authFetch } from '../services/authSession';

const analyzeBusinessData = async (sales: Sale[], products: Product[], query: string): Promise<string> => {
  try {
    const response = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sales, products, query }),
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ error: 'Failed to contact server' }));
      throw new Error(errorData.error || 'Failed to generate insights from server');
    }
    const data = await response.json();
    return data.text || 'No insights generated.';
  } catch (error) {
    console.error('Gemini Client-Proxy Error:', error);
    return 'Error generating insights. Please make sure the Gemini API key is configured with the platform.';
  }
};

const Dashboard: React.FC<{ onOpenSettings?: () => void }> = ({ onOpenSettings }) => {
  const { sales, products, expenses, formatPrice, returns, t, getLocalDate, settings, customers, user } = useStore();
  
  // Date Filtering State
  const today = new Date();
  const firstDayOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  const lastDayOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0);
  
  const [startDate, setStartDate] = useState(getLocalDate(firstDayOfMonth));
  const [endDate, setEndDate] = useState(getLocalDate(lastDayOfMonth));
  
  const [aiInsight, setAiInsight] = useState<string>("");
  const [loadingAi, setLoadingAi] = useState(false);
  const [smsBalance, setSmsBalance] = useState<number | null>(null);

  const isMicrofinance = settings.businessType === 'MICROFINANCE';

  useEffect(() => {
    if (!user || user.role === 'VENDOR' || user.username === 'vendor') return;
    let active = true;
    authFetch(`/api/sms/wallet?_t=${Date.now()}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (typeof data.balance === 'number') setSmsBalance(data.balance);
      })
      .catch(() => {});

    const onSmsBal = (evt: Event) => {
      const bal = (evt as CustomEvent<{ balance?: number }>).detail?.balance;
      if (typeof bal === 'number') setSmsBalance(bal);
    };
    window.addEventListener('nexus-sms-balance-updated', onSmsBal);
    return () => {
      active = false;
      window.removeEventListener('nexus-sms-balance-updated', onSmsBal);
    };
  }, [user]);

  // Filtered Data based on Date Range
  const filteredSales = useMemo(() => {
    return sales.filter(s => {
      const d = getLocalDate(new Date(s.date));
      if (isMicrofinance) {
        return d >= startDate && d <= endDate && s.status !== 'PENDING';
      }
      return d >= startDate && d <= endDate && s.status !== 'PENDING' && s.status !== 'DEBT';
    });
  }, [sales, startDate, endDate, getLocalDate, isMicrofinance]);

  const filteredExpenses = useMemo(() => {
    return expenses.filter(e => {
      const d = getLocalDate(new Date(e.date));
      return d >= startDate && d <= endDate;
    });
  }, [expenses, startDate, endDate, getLocalDate]);

  const filteredReturns = useMemo(() => {
    return returns.filter(r => {
      const d = getLocalDate(new Date(r.date));
      return d >= startDate && d <= endDate;
    });
  }, [returns, startDate, endDate, getLocalDate]);

  // Calculate totals for filtered period
  const grossRevenue = filteredSales.reduce((acc, curr) => acc + curr.totalAmount, 0);
  const totalRefunds = isMicrofinance ? 0 : filteredSales.reduce((acc, curr) => acc + (curr.refundedAmount || 0), 0);
  const netRevenue = grossRevenue - totalRefunds;

  const totalOrders = filteredSales.length;
  // Stock level is a snapshot of NOW, doesn't depend on date range filter
  const lowStockCount = products.filter(p => p.stock <= (p.lowStockThreshold || 10)).length;

  // Calculate COGS for filtered period
  const grossCOGS = isMicrofinance ? 0 : filteredSales.reduce((acc, sale) => {
      const saleCost = sale.items.reduce((itemAcc, item) => {
          const product = products.find(p => p.id === item.productId);
          return itemAcc + ((product?.buyingPrice || 0) * item.quantity);
      }, 0);
      return acc + saleCost;
  }, 0);

  const refundedCOGS = isMicrofinance ? 0 : filteredReturns.reduce((acc, ret) => {
      if (ret.action === 'REFUND' || ret.action === 'EXCHANGE') {
         return acc + ret.items.reduce((iAcc, item) => {
             const product = products.find(p => p.id === item.productId);
             return iAcc + ((product?.buyingPrice || 0) * item.quantity);
         }, 0);
      }
      return acc;
  }, 0);

  const totalCOGS = grossCOGS - refundedCOGS;
  const totalExpenses = filteredExpenses.reduce((acc, e) => acc + e.amount, 0);
  
  // Calculate microfinance interest expected
  const interestExpected = useMemo(() => {
    if (!isMicrofinance) return 0;
    return filteredSales.reduce((acc, curr) => acc + (curr.isLoan ? Math.round((curr.loanPrincipal || 0) * ((curr.loanInterestRate || 0) / 100)) : 0), 0);
  }, [filteredSales, isMicrofinance]);

  // Calculate penalties collected during the filtered period
  const totalPenaltiesCollected = useMemo(() => {
    if (!isMicrofinance) return 0;
    let sum = 0;
    sales.forEach(sale => {
      if (sale.debtPayments) {
        sale.debtPayments.forEach(pay => {
          const payDate = getLocalDate(new Date(pay.date));
          if (payDate >= startDate && payDate <= endDate) {
            sum += pay.penaltyApplied || 0;
          }
        });
      }
    });
    return sum;
  }, [sales, startDate, endDate, getLocalDate, isMicrofinance]);
  
  const totalCommissions = useMemo(() => {
    if (settings.businessType !== 'CAR_WASH') return 0;
    return filteredSales.reduce((acc, curr) => acc + (curr.washerCommission || 0), 0);
  }, [filteredSales, settings.businessType]);

  const grossProfit = isMicrofinance 
    ? interestExpected + totalPenaltiesCollected
    : netRevenue - totalCOGS;
    
  const netProfit = grossProfit - totalExpenses - totalCommissions;

  // Prepare chart data (Sales by Date - Net)
  const salesByDate = filteredSales.reduce<Record<string, number>>((acc, curr) => {
    const date = curr.date.split('T')[0];
    const currentAmount = acc[date] || 0;
    const netSale = curr.totalAmount - (curr.refundedAmount || 0);
    acc[date] = currentAmount + netSale;
    return acc;
  }, {});

  const chartData = Object.keys(salesByDate).map(date => ({
    date,
    amount: salesByDate[date]
  })).sort((a, b) => a.date.localeCompare(b.date));

  // Prepare chart data (Top Selling Products for period)
  const productSales = filteredSales.reduce<Record<string, number>>((acc, sale) => {
    sale.items.forEach(item => {
        const currentQty = acc[item.productName] || 0;
        acc[item.productName] = currentQty + item.quantity;
    });
    return acc;
  }, {});

  filteredReturns.forEach(ret => {
     if (ret.action === 'REFUND' || ret.action === 'EXCHANGE') {
         ret.items.forEach(item => {
             const currentQty = productSales[item.productName] || 0;
             if (currentQty > 0) {
                 productSales[item.productName] = Math.max(0, currentQty - item.quantity);
             }
         });
     }
  });

  const topProductsData = Object.entries(productSales)
    .map(([name, quantity]) => ({ name, quantity: Number(quantity) }))
    .sort((a, b) => b.quantity - a.quantity)
    .slice(0, 5);

  // Prepare microfinance chart data
  const microfinanceChartData = useMemo(() => {
    if (!isMicrofinance) return [];

    const disbursementsByDate: Record<string, number> = {};
    const repaymentsByDate: Record<string, number> = {};

    sales.forEach(sale => {
      if (sale.isLoan) {
        const d = sale.date.split('T')[0];
        if (d >= startDate && d <= endDate) {
          disbursementsByDate[d] = (disbursementsByDate[d] || 0) + (sale.loanPrincipal || 0);
        }
      }
      
      if (sale.debtPayments) {
        sale.debtPayments.forEach(pay => {
          const d = pay.date.split('T')[0];
          if (d >= startDate && d <= endDate) {
            repaymentsByDate[d] = (repaymentsByDate[d] || 0) + pay.amount;
          }
        });
      }
    });

    const allDates = Array.from(new Set([
      ...Object.keys(disbursementsByDate),
      ...Object.keys(repaymentsByDate)
    ])).sort();

    return allDates.map(date => ({
      date,
      disbursed: disbursementsByDate[date] || 0,
      repaid: repaymentsByDate[date] || 0
    }));
  }, [sales, startDate, endDate, isMicrofinance]);

  // Total principal disbursed per loan type
  const loanProductData = useMemo(() => {
    if (!isMicrofinance) return [];

    const categoryDisbursements: Record<string, number> = {};

    sales.forEach(sale => {
      if (sale.isLoan) {
        const d = sale.date.split('T')[0];
        if (d >= startDate && d <= endDate) {
          sale.items.forEach(item => {
            const name = item.productName;
            categoryDisbursements[name] = (categoryDisbursements[name] || 0) + (sale.loanPrincipal || sale.totalAmount);
          });
        }
      }
    });

    return Object.entries(categoryDisbursements)
      .map(([name, amount]) => ({ name, amount }))
      .sort((a, b) => b.amount - a.amount);
  }, [sales, startDate, endDate, isMicrofinance]);

  // Outstanding Loan Portfolio List (filtered)
  const outstandingLoansPortfolio = useMemo(() => {
    if (!isMicrofinance) return [];
    
    return sales
      .filter(s => s.isLoan && (s.totalAmount - (s.amountPaidSoFar || 0) > 0))
      .map(s => {
        const remaining = s.totalAmount - (s.amountPaidSoFar || 0);
        const borrower = customers.find(c => c.id === s.customerId);
        return {
          id: s.id,
          borrowerName: borrower?.name || 'Unknown Borrower',
          borrowerPhone: borrower?.phone || 'N/A',
          loanType: s.items[0]?.productName || 'General Loan',
          principal: s.loanPrincipal || s.totalAmount,
          totalPayable: s.totalAmount,
          repaid: s.amountPaidSoFar || 0,
          outstanding: remaining,
          guarantor: s.loanGuarantor || 'N/A',
          collateral: s.loanCollateral || 'None',
          date: s.date
        };
      })
      .sort((a, b) => b.outstanding - a.outstanding);
  }, [sales, customers, isMicrofinance]);

  const handleAskAI = async () => {
    setLoadingAi(true);
    const insight = await analyzeBusinessData(filteredSales, products, `Analyze my sales performance from ${startDate} to ${endDate} and identify any inventory risks.`);
    setAiInsight(insight);
    setLoadingAi(false);
  };

  const handleMonthSelect = (monthOffset: number) => {
      const targetDate = new Date(today.getFullYear(), today.getMonth() + monthOffset, 1);
      const first = new Date(targetDate.getFullYear(), targetDate.getMonth(), 1);
      const last = new Date(targetDate.getFullYear(), targetDate.getMonth() + 1, 0);
      setStartDate(getLocalDate(first));
      setEndDate(getLocalDate(last));
  };

  return (
    <div className="px-3 sm:px-4 md:px-5 py-4 sm:py-5 w-full space-y-5 md:space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-6">
        <div>
          <h1 className="text-4xl font-bold text-gray-900 tracking-tight">{t('Dashboard')}</h1>
          <p className="text-gray-500 mt-2 text-lg">{t('Financial Overview')}</p>
        </div>
        
        <div className="flex flex-wrap items-stretch sm:items-center gap-3 w-full md:w-auto">
            {/* Quick Month Selectors */}
            <div className="flex bg-white p-1 rounded-xl border border-gray-200 shadow-sm overflow-hidden w-full sm:w-auto">
                <button 
                    onClick={() => handleMonthSelect(-1)}
                    className="flex-1 sm:flex-none px-3 py-2 sm:py-1.5 text-xs font-bold text-gray-500 hover:text-gray-900 hover:bg-gray-50 rounded-lg transition-all whitespace-nowrap"
                >
                    {t('Last Month')}
                </button>
                <button 
                    onClick={() => handleMonthSelect(0)}
                    className={`flex-1 sm:flex-none px-3 py-2 sm:py-1.5 text-xs font-bold rounded-lg transition-all whitespace-nowrap ${startDate === getLocalDate(firstDayOfMonth) ? 'bg-primary text-white' : 'text-gray-500 hover:text-gray-900 hover:bg-gray-50'}`}
                >
                    {t('This Month')}
                </button>
            </div>

            {/* Manual Date Range */}
            <div className="w-full sm:w-auto bg-white p-2 sm:p-1.5 rounded-2xl shadow-sm border border-gray-200 flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="w-full sm:w-auto flex-1 min-w-0 flex items-center gap-2 px-3 py-2 bg-gray-50 rounded-xl border border-gray-100 hover:bg-gray-100 transition-colors">
                    <Calendar className="w-4 h-4 text-gray-400 shrink-0" />
                    <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wide sm:hidden shrink-0">{t('From')}</span>
                    <input 
                        type="date" 
                        value={startDate} 
                        onChange={(e) => setStartDate(e.target.value)} 
                        className="bg-transparent text-sm font-semibold text-gray-900 outline-none cursor-pointer w-full min-w-0" 
                    />
                </div>
                <span className="hidden sm:inline text-gray-300 font-bold shrink-0">-</span>
                <div className="w-full sm:w-auto flex-1 min-w-0 flex items-center gap-2 px-3 py-2 bg-gray-50 rounded-xl border border-gray-100 hover:bg-gray-100 transition-colors">
                    <Calendar className="w-4 h-4 text-gray-400 shrink-0" />
                    <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wide sm:hidden shrink-0">{t('To')}</span>
                    <input 
                        type="date" 
                        value={endDate} 
                        onChange={(e) => setEndDate(e.target.value)} 
                        className="bg-transparent text-sm font-semibold text-gray-900 outline-none cursor-pointer w-full min-w-0" 
                    />
                </div>
            </div>

            <button 
              onClick={handleAskAI}
              disabled={loadingAi}
              className="ios-btn w-full sm:w-auto flex items-center justify-center space-x-2 bg-gradient-to-r from-purple-500 to-indigo-600 text-white px-6 py-3 rounded-full shadow-lg shadow-purple-500/30 hover:scale-105 disabled:opacity-70 h-[46px]"
            >
                {loadingAi ? <Loader2 className="w-5 h-5 animate-spin" /> : <Sparkles className="w-5 h-5" />}
                <span className="font-semibold">{t('Ask AI')}</span>
            </button>
        </div>
      </div>

      {/* AI Insight Box */}
      {(aiInsight || loadingAi) && (
        <div className="bg-white/80 backdrop-blur-xl border border-white/20 rounded-3xl shadow-[0_8px_30px_rgb(0,0,0,0.04)] p-8 relative overflow-hidden">
            <div className="absolute top-0 right-0 p-8 opacity-5">
                <Sparkles className="w-32 h-32 text-purple-600" />
            </div>
            <h3 className="text-xl font-bold text-gray-900 flex items-center space-x-2 mb-4">
                <div className="w-8 h-8 rounded-full bg-purple-100 flex items-center justify-center">
                    <Sparkles className="w-4 h-4 text-purple-600" />
                </div>
                <span>{t('Insight for Selected Period')}</span>
            </h3>
            <div className="text-gray-700 text-lg leading-relaxed max-w-3xl relative z-10">
                {loadingAi ? (
                    <div className="flex items-center space-x-3 text-gray-400">
                        <div className="flex space-x-1">
                            <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{animationDelay: '0s'}}></div>
                            <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{animationDelay: '0.1s'}}></div>
                            <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{animationDelay: '0.2s'}}></div>
                        </div>
                        <span>Analyzing data from {startDate} to {endDate}...</span>
                    </div>
                ) : (
                    aiInsight
                )}
            </div>
        </div>
      )}

      {/* Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-3 xl:grid-cols-5 gap-3.5 sm:gap-4 xl:gap-6">
        <div className="bg-white p-6 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 flex flex-col justify-between h-40">
          <div className="flex justify-between items-start">
             <p className="text-sm font-semibold text-gray-500 uppercase tracking-wide">
               {isMicrofinance 
                 ? (settings.language === 'sw' ? 'Jumla ya Mikopo' : 'Total Loan Portfolio') 
                 : t('Net Revenue')}
             </p>
             <div className="w-10 h-10 bg-blue-50 rounded-full flex items-center justify-center">
                <DollarSign className="w-5 h-5 text-blue-600" />
             </div>
          </div>
          <div className="min-w-0">
             <p className="text-xl font-bold text-gray-900 tracking-tight truncate" title={formatPrice(netRevenue)}>{formatPrice(netRevenue)}</p>
             <p className="text-[10px] text-gray-400 mt-1 font-medium truncate">
               {isMicrofinance 
                 ? (settings.language === 'sw' ? 'Kiasi Kikuu + Riba' : 'Total Loan Book Value') 
                 : (totalRefunds > 0 ? `After ${formatPrice(totalRefunds)} refunds` : '')}
             </p>
          </div>
        </div>

        <div className="bg-white p-6 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 flex flex-col justify-between h-40">
           <div className="flex justify-between items-start">
            <p className="text-sm font-semibold text-gray-500 uppercase tracking-wide">
              {isMicrofinance 
                ? (settings.language === 'sw' ? 'Riba & Faini za Mikopo' : 'Interest & Penalties') 
                : t('Gross Profit')}
            </p>
            <div className="w-10 h-10 bg-teal-50 rounded-full flex items-center justify-center">
                <TrendingUp className="w-5 h-5 text-teal-600" />
            </div>
          </div>
           <div className="min-w-0">
             <p className="text-xl font-bold text-gray-900 tracking-tight truncate" title={formatPrice(grossProfit)}>{formatPrice(grossProfit)}</p>
             <p className="text-[10px] text-gray-400 mt-1 font-medium truncate">
               {isMicrofinance 
                 ? (settings.language === 'sw' 
                     ? `Riba: ${formatPrice(interestExpected)} | Faini: ${formatPrice(totalPenaltiesCollected)}` 
                     : `Interest: ${formatPrice(interestExpected)} | Fines: ${formatPrice(totalPenaltiesCollected)}`) 
                 : 'Revenue - COGS'}
             </p>
          </div>
        </div>

        <div className="bg-white p-6 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 flex flex-col justify-between h-40">
           <div className="flex justify-between items-start">
            <p className="text-sm font-semibold text-gray-500 uppercase tracking-wide">{t('Op. Expenses')}</p>
            <div className="w-10 h-10 bg-red-50 rounded-full flex items-center justify-center">
                <Wallet className="w-5 h-5 text-red-500" />
            </div>
          </div>
           <div className="min-w-0">
             <p className="text-xl font-bold text-gray-900 tracking-tight truncate" title={formatPrice(totalExpenses)}>{formatPrice(totalExpenses)}</p>
             <p className="text-[10px] text-gray-400 mt-1 font-medium truncate">
               {settings.language === 'sw' ? 'Matumizi ya Uendeshaji' : 'Operational Outflows'}
             </p>
          </div>
        </div>

        {settings.businessType === 'CAR_WASH' && (
          <div className="bg-white p-6 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 flex flex-col justify-between h-40"> 
            <div className="flex justify-between items-start">
              <p className="text-sm font-semibold text-gray-500 uppercase tracking-wide">
                {settings.language === 'sw' ? 'Kamisheni' : 'Commissions'}
              </p>
              <div className="w-10 h-10 bg-orange-50 rounded-full flex items-center justify-center">
                  <User className="w-5 h-5 text-orange-500" />
              </div>
            </div> 
            <div className="min-w-0"> 
              <p className="text-xl font-bold text-orange-600 tracking-tight truncate" title={formatPrice(totalCommissions)}>{formatPrice(totalCommissions)}</p>
              <p className="text-[10px] text-gray-400 mt-1 font-medium truncate">
                {settings.language === 'sw' ? 'Kamisheni za Waoshaji' : 'Washer Commissions'}
              </p>
            </div>
          </div>
        )}

        <div className="bg-white p-6 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 flex flex-col justify-between h-40 relative overflow-hidden">
           <div className="flex justify-between items-start relative z-10">
            <p className="text-sm font-semibold text-gray-500 uppercase tracking-wide">{t('Net Profit')}</p>
            <div className={`w-10 h-10 rounded-full flex items-center justify-center ${netProfit >= 0 ? 'bg-green-50' : 'bg-red-50'}`}>
                {netProfit >= 0 ? <TrendingUp className="w-5 h-5 text-green-600" /> : <TrendingDown className="w-5 h-5 text-red-600" />}
            </div>
          </div>
          <div className="relative z-10 min-w-0">
            <p className={`text-xl font-bold tracking-tight truncate ${netProfit >= 0 ? 'text-green-600' : 'text-red-500'}`} title={formatPrice(netProfit)}>{formatPrice(netProfit)}</p>
            <p className="text-[10px] text-gray-400 mt-1 font-medium truncate">
              {isMicrofinance 
                ? (settings.language === 'sw' ? 'Makadirio ya Riba - Matumizi' : 'Interest Earned - Expenses') 
                : 'Gross Profit - Expenses'}
            </p>
          </div>
        </div>

        <div className="bg-white p-6 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 flex flex-col justify-between h-40">
           <div className="flex justify-between items-start">
            <p className="text-sm font-semibold text-gray-500 uppercase tracking-wide">
              {isMicrofinance 
                ? (settings.language === 'sw' ? 'Idadi ya Mikopo' : 'Disbursed Loans') 
                : (settings.businessType === 'CAR_WASH' ? (settings.language === 'sw' ? 'Idadi ya Huduma' : 'Services Count') : t('Orders'))}
            </p>
            <div className="w-10 h-10 bg-purple-50 rounded-full flex items-center justify-center">
                <ShoppingBag className="w-5 h-5 text-purple-600" />
            </div>
          </div>
          <div className="min-w-0">
            <p className="text-xl font-bold text-gray-900 tracking-tight truncate" title={totalOrders.toString()}>{totalOrders}</p>
            <p className="text-[10px] text-gray-400 mt-1 font-medium truncate">
              {isMicrofinance 
                ? (settings.language === 'sw' ? 'Mikataba ya Mikopo' : 'Active Contracts Issued') 
                : (settings.language === 'sw' ? 'Idadi ya mauzo' : 'Sales logs count')}
            </p>
          </div>
        </div>

        {smsBalance !== null && (
          <button
            type="button"
            onClick={() => onOpenSettings?.()}
            className="bg-white p-6 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 hover:border-blue-300 transition-all flex flex-col justify-between h-40 text-left cursor-pointer"
          >
            <div className="flex justify-between items-start w-full">
              <p className="text-sm font-semibold text-gray-500 uppercase tracking-wide">
                {settings.language === 'sw' ? 'Salio la SMS' : 'SMS Balance'}
              </p>
              <div className="w-10 h-10 bg-blue-50 rounded-full flex items-center justify-center">
                <MessageSquare className="w-5 h-5 text-[#007AFF]" />
              </div>
            </div>
            <div className="min-w-0">
              <p className="text-xl font-bold text-[#007AFF] tracking-tight tabular-nums truncate">
                {smsBalance.toLocaleString()} SMS
              </p>
              <p className="text-[10px] text-gray-400 mt-1 font-medium truncate">
                {settings.language === 'sw' ? 'Bonyeza kununua vifurushi →' : 'Click to top up in Settings →'}
              </p>
            </div>
          </button>
        )}
      </div>

      {/* Charts Row */}
      {isMicrofinance ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 md:gap-8">
          {/* Microfinance Disbursed vs Repaid Trend (Line) */}
          <div className="bg-white dark:bg-slate-900 p-4 sm:p-6 md:p-8 rounded-2xl sm:rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-800">
            <div className="flex justify-between items-center mb-6">
               <div>
                  <h3 className="text-xl font-black text-gray-900 dark:text-white">
                      {settings.language === 'sw' ? 'Mwenendo wa Mikopo & Marejesho' : 'Disbursement vs Repayment Trend'}
                  </h3>
                  <p className="text-xs text-gray-400 font-semibold mt-0.5">
                      {settings.language === 'sw' ? 'Kulinganisha mikopo iliyotolewa na marejesho yaliyokusanywa' : 'Comparison of total loans disbursed against payments collected'}
                  </p>
               </div>
               <div className="p-2 bg-emerald-50 dark:bg-emerald-950/20 rounded-full shrink-0">
                  <TrendingUp className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
               </div>
            </div>
            <div className="h-72 w-full">
              {microfinanceChartData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={microfinanceChartData}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} tickLine={false} axisLine={false} dy={10} />
                    <YAxis stroke="#94a3b8" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(value) => formatPrice(value)} />
                    <Tooltip 
                        contentStyle={{ backgroundColor: 'rgba(255, 255, 255, 0.95)', backdropFilter: 'blur(10px)', borderRadius: '16px', border: 'none', boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1)' }}
                        itemStyle={{ fontWeight: 600 }}
                        formatter={(value: number) => formatPrice(value)}
                    />
                    <Legend verticalAlign="top" height={36} iconType="circle" />
                    <Line type="monotone" dataKey="disbursed" name={settings.language === 'sw' ? 'Mikopo Iliyotolewa' : 'Principal Disbursed'} stroke="#EF4444" strokeWidth={3} dot={{ r: 0 }} activeDot={{ r: 6 }} />
                    <Line type="monotone" dataKey="repaid" name={settings.language === 'sw' ? 'Marejesho Yaliyopokelewa' : 'Repayments Collected'} stroke="#10B981" strokeWidth={3} dot={{ r: 0 }} activeDot={{ r: 6 }} />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-gray-400 font-medium">
                    {settings.language === 'sw' ? 'Hakuna kumbukumbu za mikopo kwa kipindi hiki' : 'No loan activity recorded for this period'}
                </div>
              )}
            </div>
          </div>

          {/* Disbursement by Loan Product Type (Bar) */}
          <div className="bg-white dark:bg-slate-900 p-4 sm:p-6 md:p-8 rounded-2xl sm:rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-800">
            <div className="flex justify-between items-center mb-6">
               <div>
                  <h3 className="text-xl font-black text-gray-900 dark:text-white">
                      {settings.language === 'sw' ? 'Mizani kwa Aina ya Mkopo' : 'Disbursement by Loan Product'}
                  </h3>
                  <p className="text-xs text-gray-400 font-semibold mt-0.5">
                      {settings.language === 'sw' ? 'Mgawanyo wa mikopo iliyotolewa kwa kila aina ya huduma' : 'Distribution of issued credit across available loan types'}
                  </p>
               </div>
               <div className="p-2 bg-blue-50 dark:bg-blue-950/20 rounded-full shrink-0">
                  <Landmark className="w-5 h-5 text-blue-600 dark:text-blue-400" />
               </div>
            </div>
            <div className="h-72 w-full">
              {loanProductData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={loanProductData} barSize={45}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis 
                        dataKey="name" 
                        stroke="#94a3b8" 
                        fontSize={10} 
                        tickLine={false} 
                        axisLine={false} 
                        dy={10}
                        interval={0}
                        tickFormatter={(val) => val.length > 15 ? `${val.substring(0, 13)}...` : val}
                    />
                    <YAxis stroke="#94a3b8" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(value) => formatPrice(value)} />
                    <Tooltip 
                        cursor={{fill: 'transparent'}}
                        contentStyle={{ backgroundColor: 'rgba(255, 255, 255, 0.95)', backdropFilter: 'blur(10px)', borderRadius: '16px', border: 'none', boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1)' }}
                        formatter={(value: number) => formatPrice(value)}
                    />
                    <Bar dataKey="amount" name={settings.language === 'sw' ? 'Kiasi Kilichotolewa' : 'Disbursed Amount'} fill="#3B82F6" radius={[8, 8, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-gray-400 font-medium">
                    {settings.language === 'sw' ? 'Hakuna kumbukumbu za mikopo kwa kipindi hiki' : 'No loan activity recorded for this period'}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 xl:gap-8">
          {/* Sales Trend (Line) */}
          <div className="bg-white p-4 sm:p-6 md:p-8 rounded-2xl sm:rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100">
            <div className="flex justify-between items-center mb-8">
               <h3 className="text-xl font-bold text-gray-900">{t('Sales Trend')}</h3>
               <div className="p-2 bg-gray-50 rounded-full">
                  <ArrowUpRight className="w-5 h-5 text-gray-400" />
               </div>
            </div>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="date" stroke="#94a3b8" fontSize={12} tickLine={false} axisLine={false} dy={10} />
                  <YAxis stroke="#94a3b8" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(value) => formatPrice(value)} />
                  <Tooltip 
                      contentStyle={{ backgroundColor: 'rgba(255, 255, 255, 0.9)', backdropFilter: 'blur(10px)', borderRadius: '16px', border: 'none', boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1)' }}
                      itemStyle={{ color: '#000', fontWeight: 600 }}
                      formatter={(value: number) => formatPrice(value)}
                  />
                  <Line type="monotone" dataKey="amount" stroke="#007AFF" strokeWidth={3} dot={{ r: 0 }} activeDot={{ r: 6, fill: '#007AFF', stroke: '#fff', strokeWidth: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Top Selling Products (Bar) */}
          <div className="bg-white p-4 sm:p-6 md:p-8 rounded-2xl sm:rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100">
            <div className="flex justify-between items-center mb-8">
               <h3 className="text-xl font-bold text-gray-900">
                  {settings.businessType === 'CAR_WASH' 
                      ? (settings.language === 'sw' ? 'Huduma Zilizofanyika' : 'Services')
                      : t('Most Sales Products')}
               </h3>
               <div className="p-2 bg-indigo-50 rounded-full">
                  <BarChart3 className="w-5 h-5 text-indigo-500" />
               </div>
            </div>
            <div className="h-72 w-full">
              {topProductsData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={topProductsData} barSize={40}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis 
                          dataKey="name" 
                          stroke="#94a3b8" 
                          fontSize={10} 
                          tickLine={false} 
                          axisLine={false} 
                          dy={10}
                          interval={0}
                          tickFormatter={(val) => val.length > 10 ? `${val.substring(0, 8)}...` : val}
                      />
                      <YAxis stroke="#94a3b8" fontSize={12} tickLine={false} axisLine={false} />
                      <Tooltip 
                          cursor={{fill: 'transparent'}}
                          contentStyle={{ backgroundColor: 'rgba(255, 255, 255, 0.9)', backdropFilter: 'blur(10px)', borderRadius: '16px', border: 'none', boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1)' }}
                      />
                      <Bar dataKey="quantity" fill="#6366F1" radius={[8, 8, 0, 0]} name={settings.businessType === 'CAR_WASH' ? (settings.language === 'sw' ? 'Idadi' : 'Services Count') : "Units Sold"} />
                  </BarChart>
                  </ResponsiveContainer>
              ) : (
                  <div className="h-full flex items-center justify-center text-gray-400">
                      No sales data available for this period
                  </div>
              )}
            </div>
          </div>
        </div>
      )}
        
      {/* Microfinance Outstanding List or Inventory Status Alerts */}
      {isMicrofinance ? (
        <div className="bg-white dark:bg-slate-900 p-4 sm:p-6 md:p-8 rounded-2xl sm:rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-800">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6">
               <div>
                  <h3 className="text-xl font-black text-gray-900 dark:text-white">
                      {settings.language === 'sw' ? 'Daftari la Mikopo Inayoendelea & Udhibiti wa Riski' : 'Outstanding Loan Portfolio & Risk Tracker'}
                  </h3>
                  <p className="text-xs text-gray-400 font-semibold mt-0.5">
                      {settings.language === 'sw' ? 'Wateja wenye salio la deni, dhamana zao, na wadhamini kwa ufuatiliaji' : 'Borrowers with remaining loan balances, linked collaterals, and guarantors'}
                  </p>
               </div>
               <div className={`flex items-center space-x-2 px-4 py-1.5 rounded-full ${outstandingLoansPortfolio.length > 0 ? 'bg-amber-50 dark:bg-amber-950/20 text-amber-600' : 'bg-green-50 dark:bg-green-950/20 text-green-600'} shrink-0`}>
                  <ShieldAlert className="w-4 h-4" />
                  <span className="text-xs font-bold">
                      {outstandingLoansPortfolio.length} {settings.language === 'sw' ? 'Mikopo Inayoendelea' : 'Active Balances'}
                  </span>
               </div>
            </div>
            
            {outstandingLoansPortfolio.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {outstandingLoansPortfolio.map(loan => (
                        <div key={loan.id} className="p-4 rounded-2xl bg-gray-50 dark:bg-slate-800/30 border border-gray-150 dark:border-slate-800 flex flex-col justify-between space-y-3.5 shadow-sm hover:shadow-md transition-all">
                            <div className="flex justify-between items-start">
                                <div className="min-w-0">
                                    <h4 className="font-bold text-gray-900 dark:text-white truncate text-sm">{loan.borrowerName}</h4>
                                    <p className="text-[11px] font-mono text-gray-500 mt-0.5">{loan.borrowerPhone}</p>
                                </div>
                                <span className="text-[10px] bg-blue-50 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 font-bold px-2 py-0.5 rounded-full uppercase tracking-wider shrink-0">
                                    {loan.loanType.replace(/Mkopo wa\s+/i, '').substring(0, 15)}
                                </span>
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-xs border-t border-b border-gray-100 dark:border-slate-850 py-2">
                                <div>
                                    <span className="text-[9px] text-gray-400 font-bold block uppercase">{settings.language === 'sw' ? 'KOPESHWA' : 'PRINCIPAL'}</span>
                                    <span className="font-black text-gray-700 dark:text-gray-300">{formatPrice(loan.principal)}</span>
                                </div>
                                <div>
                                    <span className="text-[9px] text-gray-400 font-bold block uppercase">{settings.language === 'sw' ? 'REJESHWA' : 'PAID'}</span>
                                    <span className="font-bold text-emerald-600 dark:text-emerald-400">{formatPrice(loan.repaid)}</span>
                                </div>
                                <div className="col-span-2 pt-1 border-t border-gray-100/50 dark:border-slate-800/50 flex justify-between items-center">
                                    <span className="text-[9px] text-red-500 font-bold uppercase">{settings.language === 'sw' ? 'SALIO / DENI' : 'OUTSTANDING'}</span>
                                    <span className="font-extrabold text-red-600 dark:text-red-400 text-sm">{formatPrice(loan.outstanding)}</span>
                                </div>
                            </div>

                            <div className="text-[10px] space-y-1 bg-white dark:bg-slate-900/50 p-2 rounded-xl border border-gray-200/50 dark:border-slate-800/50">
                                <div className="flex justify-between text-gray-500">
                                    <span className="font-semibold">{settings.language === 'sw' ? 'Mdhamini:' : 'Guarantor:'}</span>
                                    <span className="font-bold text-gray-700 dark:text-gray-300 truncate max-w-[120px]">{loan.guarantor}</span>
                                </div>
                                <div className="flex justify-between text-gray-500">
                                    <span className="font-semibold">{settings.language === 'sw' ? 'Dhamana:' : 'Collateral:'}</span>
                                    <span className="font-bold text-gray-700 dark:text-gray-300 truncate max-w-[120px]" title={loan.collateral}>{loan.collateral}</span>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            ) : (
                <div className="flex flex-col items-center justify-center py-8 text-gray-400">
                    <CheckCircle className="w-12 h-12 text-emerald-400 mb-2 animate-pulse" />
                    <p className="font-bold text-gray-600 dark:text-gray-300">
                        {settings.language === 'sw' ? 'Kuba na salama! Kila kitu kimelipwa!' : 'All loan portfolios fully settled!'}
                    </p>
                    <p className="text-xs text-gray-400 mt-1">
                        {settings.language === 'sw' ? 'Hakuna mkopaji mwenye deni linaloendelea kwa sasa.' : 'There are no active outstanding loans.'}
                    </p>
                </div>
            )}
        </div>
      ) : (
        <div className="bg-white p-4 sm:p-6 md:p-8 rounded-2xl sm:rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100">
            <div className="flex justify-between items-center mb-6">
               <h3 className="text-xl font-bold text-gray-900">{t('Inventory Status')}</h3>
               <div className={`flex items-center space-x-2 px-4 py-1.5 rounded-full ${lowStockCount > 0 ? 'bg-orange-50 text-orange-600' : 'bg-green-50 text-green-600'}`}>
                  <Package className="w-4 h-4" />
                  <span className="text-sm font-bold">{lowStockCount > 0 ? `${lowStockCount} ${t('items Low Stock')}` : t('Stock Healthy')}</span>
               </div>
            </div>
            
            {lowStockCount > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {products.filter(p => p.stock <= (p.lowStockThreshold || 10)).map(p => (
                          <div key={p.id} className="flex items-center p-4 rounded-2xl bg-white border border-gray-100 shadow-sm hover:shadow-md transition-all">
                              <div className="w-12 h-12 bg-gray-100 rounded-xl overflow-hidden shrink-0 mr-4">
                                  <img src={p.imageUrl} alt="" className="w-full h-full object-cover" />
                              </div>
                              <div className="flex-1 min-w-0">
                                  <p className="font-bold text-gray-900 text-sm truncate">{p.name}</p>
                                  <div className="flex items-center space-x-2 mt-1">
                                      <span className="text-xs text-orange-600 font-bold bg-orange-50 px-2 py-0.5 rounded">{p.stock} remaining</span>
                                      <span className="text-xs text-gray-400">SKU: {p.sku}</span>
                                  </div>
                              </div>
                          </div>
                      ))}
                  </div>
              ) : (
              <div className="flex flex-col items-center justify-center py-8 text-gray-400">
                  <Package className="w-12 h-12 text-gray-200 mb-2" />
                  <p className="font-medium">{t('Everything is well stocked')}</p>
              </div>
              )}
        </div>
      )}
    </div>
  );
};

export default Dashboard;