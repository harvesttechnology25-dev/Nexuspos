import React, { useState, useMemo, useEffect } from 'react';
import { useStore } from '../context/StoreContext';
import { useDebounce, processImageFileUpload } from '../utils/lazyWithRetry';
import { sendDirectCustomEmail } from '../services/emailService';
import { Customer, Sale, PaymentMethod } from '../types';
import {  Search, Plus, Edit, Trash2, Users, User, Mail, Phone, ShoppingBag, X, MessageCircle, List, ChevronDown, ChevronLeft, ChevronRight, Wallet, CheckCircle, Clock, Send, Share2, AlertCircle, ExternalLink, Calendar, FileText, Landmark, ShieldAlert, Bell, AlertTriangle, RotateCcw , Smartphone } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { CustomerComplaints } from '../components/CustomerComplaints';

const getLoanStatus = (loan: Sale, threshold: number = 3) => {
  const startDate = new Date(loan.date);
  const remaining = loan.totalAmount - (loan.amountPaidSoFar || 0);
  if (remaining <= 0) return { isPaid: true, daysRemaining: 0, isOverdue: false, nextDueDate: null, nextInstallmentNumber: 0, totalInstallments: 0, installmentAmt: 0 };

  const freq = loan.loanRepaymentFrequency || 'MONTHLY';
  const durationMonths = loan.loanDurationMonths || 1;
  const totalInstallments = loan.loanInstallmentsCount || durationMonths || 1;
  const installmentAmt = Math.round(loan.totalAmount / totalInstallments);
  const installmentsPaid = Math.floor((loan.amountPaidSoFar || 0) / installmentAmt);

  const nextInstallmentIndex = installmentsPaid + 1;

  let nextDueDate = new Date(startDate);
  if (freq === 'WEEKLY') {
    nextDueDate.setDate(nextDueDate.getDate() + nextInstallmentIndex * 7);
  } else if (freq === 'BIWEEKLY') {
    nextDueDate.setDate(nextDueDate.getDate() + nextInstallmentIndex * 14);
  } else { // MONTHLY
    nextDueDate.setMonth(nextDueDate.getMonth() + nextInstallmentIndex);
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  nextDueDate.setHours(0, 0, 0, 0);

  const diffTime = nextDueDate.getTime() - today.getTime();
  const daysRemaining = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  const isOverdue = daysRemaining <= 0;

  return {
    isPaid: false,
    daysRemaining,
    isOverdue,
    nextDueDate,
    nextInstallmentNumber: nextInstallmentIndex,
    totalInstallments,
    installmentAmt
  };
};


const CustomerPerformance: React.FC<{ customers: Customer[], sales: Sale[], formatPrice: (a: number) => string, sendBulkSMS: any, settings: any }> = ({ customers, sales, formatPrice, sendBulkSMS, settings }) => {
    const sw = settings.language === 'sw';
    const [isSMSModalOpen, setIsSMSModalOpen] = React.useState(false);
    const [smsCustomer, setSmsCustomer] = React.useState<Customer | null>(null);
    const [smsMessage, setSmsMessage] = React.useState('');
    const [smsTemplate, setSmsTemplate] = React.useState('');

    const pad = (n: number) => String(n).padStart(2, '0');
    const formatYMD = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const todayStr = formatYMD(new Date());

    // Date Range State (Yesterday, Today, This Week, This Month, This Year, All, Date From/To)
    const [startDate, setStartDate] = React.useState(todayStr);
    const [endDate, setEndDate] = React.useState(todayStr);
    const [activeQuickRange, setActiveQuickRange] = React.useState<'YESTERDAY' | 'TODAY' | 'WEEK' | 'MONTH' | 'YEAR' | 'ALL' | 'CUSTOM'>('TODAY');

    // Search and Pagination State
    const [searchTerm, setSearchTerm] = React.useState('');
    const [currentPage, setCurrentPage] = React.useState(1);
    const [itemsPerPage, setItemsPerPage] = React.useState<number | 'all'>(15);

    const setQuickRange = (range: 'YESTERDAY' | 'TODAY' | 'WEEK' | 'MONTH' | 'YEAR' | 'ALL') => {
        setActiveQuickRange(range);
        setCurrentPage(1);
        const pad = (n: number) => String(n).padStart(2, '0');
        const formatYMD = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

        if (range === 'ALL') {
            setStartDate('');
            setEndDate('');
            return;
        }

        const now = new Date();
        const todayStr = formatYMD(now);

        if (range === 'TODAY') {
            setStartDate(todayStr);
            setEndDate(todayStr);
        } else if (range === 'YESTERDAY') {
            const y = new Date();
            y.setDate(y.getDate() - 1);
            const yStr = formatYMD(y);
            setStartDate(yStr);
            setEndDate(yStr);
        } else if (range === 'WEEK') {
            const d = new Date();
            const day = d.getDay();
            const diff = d.getDate() - day + (day === 0 ? -6 : 1);
            const monday = new Date(d.setDate(diff));
            setStartDate(formatYMD(monday));
            setEndDate(todayStr);
        } else if (range === 'MONTH') {
            const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
            setStartDate(formatYMD(firstDay));
            setEndDate(todayStr);
        } else if (range === 'YEAR') {
            const firstDay = new Date(now.getFullYear(), 0, 1);
            setStartDate(formatYMD(firstDay));
            setEndDate(todayStr);
        }
    };

    // Calculate performance based on filtered date range
    const customerStats = React.useMemo(() => {
        const stats = customers.map(c => {
            const customerSales = sales.filter(s => {
                const isCompleted = s.status === 'COMPLETED' || (s.status as string) === 'PAID' || s.carWashStatus === 'COMPLETED';
                if (!isCompleted) return false;
                if (s.customerId !== c.id) return false;

                const sDate = (s.paidDate || s.date).split('T')[0];
                if (startDate && sDate < startDate) return false;
                if (endDate && sDate > endDate) return false;
                return true;
            });

            const totalSpent = customerSales.reduce((sum, s) => sum + s.totalAmount, 0);
            return {
                ...c,
                washes: customerSales.length,
                totalSpent
            };
        }).filter(c => c.washes > 0);
        
        // Sort by total spent descending
        return stats.sort((a, b) => b.totalSpent - a.totalSpent);
    }, [customers, sales, startDate, endDate]);

    // Filter by search term
    const filteredStats = React.useMemo(() => {
        if (!searchTerm.trim()) return customerStats;
        const q = searchTerm.toLowerCase().trim();
        return customerStats.filter(c => 
            c.name.toLowerCase().includes(q) || 
            c.phone.includes(q) || 
            (c.vehiclePlateNumber && c.vehiclePlateNumber.toLowerCase().includes(q))
        );
    }, [customerStats, searchTerm]);

    // Pagination calculations
    const totalPages = itemsPerPage === 'all' ? 1 : Math.max(1, Math.ceil(filteredStats.length / itemsPerPage));
    const startIndex = itemsPerPage === 'all' ? 0 : (currentPage - 1) * itemsPerPage;
    const displayStats = itemsPerPage === 'all' ? filteredStats : filteredStats.slice(startIndex, startIndex + itemsPerPage);

    const handleSendWhatsApp = (phone: string, name: string) => {
        const storeName = settings.storeName || 'Car Wash';
        const msg = sw 
            ? `Habari ${name}, asante kwa kuwa mteja wetu mzuri wa ${storeName}. Tunathamini mchango wako!`
            : `Hello ${name}, thank you for being a top customer at ${storeName}. We appreciate you!`;

        const waLink = `https://wa.me/${phone.replace(/^0/, '255')}?text=${encodeURIComponent(msg)}`;
        window.open(waLink, '_blank');
    };

    const openSMSModal = (customer: Customer) => {
        setSmsCustomer(customer);
        setSmsMessage('');
        setSmsTemplate('');
        setIsSMSModalOpen(true);
    };

    const applyTemplate = (template: string) => {
        setSmsTemplate(template);
        if (!smsCustomer) return;
        
        let msg = '';
        const storeName = settings.storeName || 'Car Wash';
        if (template === 'congrats') {
            msg = sw 
                ? `Habari ${smsCustomer.name}, asante kwa kuwa mteja wetu muhimu. Tunathamini sana support yako kwenye ${storeName} yetu!`
                : `Hello ${smsCustomer.name}, thank you for being a valued customer. We appreciate your continued support at ${storeName}!`;
        } else if (template === 'offer') {
            msg = sw
                ? `Habari ${smsCustomer.name}, kwa kuwa wewe ni mteja wetu mzuri, tunakupa offa ya punguzo la 10% kwa uoshaji wako ujao ${storeName}. Karibu sana!`
                : `Hello ${smsCustomer.name}, as a top customer, enjoy a 10% discount on your next wash with us at ${storeName}. See you soon!`;
        } else if (template === 'reminder') {
            msg = sw
                ? `Habari ${smsCustomer.name}, gari yako inakukumbuka! Karibu tena ${storeName} kwa huduma safi na ya uhakika.`
                : `Hello ${smsCustomer.name}, your car misses us! Drop by ${storeName} anytime for a sparkling clean service.`;
        }
        setSmsMessage(msg);
    };

    const sendNormalSMS = () => {
        if (!smsCustomer || !smsMessage.trim()) return;
        sendBulkSMS(smsMessage, [smsCustomer]);
        setIsSMSModalOpen(false);
    };

    return (
        <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-sm border border-gray-100 dark:border-slate-700 overflow-hidden space-y-4">
            {/* Header */}
            <div className="p-4 md:p-6 border-b border-gray-100 dark:border-slate-700 flex flex-col sm:flex-row justify-between sm:items-center gap-3">
                <div>
                    <h2 className="text-lg font-black text-gray-900 dark:text-white">
                        {sw ? 'Utendaji wa Wateja (Top Performers)' : 'Customer Performance (Top Performers)'}
                    </h2>
                    <p className="text-xs text-gray-400 font-semibold mt-0.5">
                        {sw ? 'Wateja wanaoongoza kwa idadi ya huduma na kiasi cha fedha.' : 'Leading customers ranked by visits and total spend.'}
                    </p>
                </div>
                <div className="flex items-center gap-2 self-start sm:self-auto">
                    <span className="text-xs font-bold text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-slate-900 px-3 py-1.5 rounded-xl border border-gray-200/60 dark:border-slate-700">
                        {filteredStats.length} {sw ? 'Wateja Wenye Huduma' : 'Active Customers'}
                    </span>
                </div>
            </div>

            {/* Date Filters & Controls Bar */}
            <div className="px-4 md:px-6 space-y-3">
                <div className="flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-3">
                    {/* Quick Date Presets */}
                    <div className="flex items-center space-x-1 p-1 bg-gray-50 dark:bg-slate-900/80 rounded-2xl border border-gray-200/80 dark:border-slate-700 overflow-x-auto max-w-full">
                        <button
                            type="button"
                            onClick={() => setQuickRange('YESTERDAY')}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                                activeQuickRange === 'YESTERDAY'
                                    ? 'bg-[#007AFF] text-white shadow-sm'
                                    : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-slate-800'
                            }`}
                        >
                            {sw ? 'Jana' : 'Yesterday'}
                        </button>
                        <button
                            type="button"
                            onClick={() => setQuickRange('TODAY')}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                                activeQuickRange === 'TODAY'
                                    ? 'bg-[#007AFF] text-white shadow-sm'
                                    : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-slate-800'
                            }`}
                        >
                            {sw ? 'Leo' : 'Today'}
                        </button>
                        <button
                            type="button"
                            onClick={() => setQuickRange('WEEK')}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                                activeQuickRange === 'WEEK'
                                    ? 'bg-[#007AFF] text-white shadow-sm'
                                    : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-slate-800'
                            }`}
                        >
                            {sw ? 'Wiki Hii' : 'This Week'}
                        </button>
                        <button
                            type="button"
                            onClick={() => setQuickRange('MONTH')}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                                activeQuickRange === 'MONTH'
                                    ? 'bg-[#007AFF] text-white shadow-sm'
                                    : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-slate-800'
                            }`}
                        >
                            {sw ? 'Mwezi Huu' : 'This Month'}
                        </button>
                        <button
                            type="button"
                            onClick={() => setQuickRange('YEAR')}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                                activeQuickRange === 'YEAR'
                                    ? 'bg-[#007AFF] text-white shadow-sm'
                                    : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-slate-800'
                            }`}
                        >
                            {sw ? 'Mwaka Huu' : 'This Year'}
                        </button>
                        <button
                            type="button"
                            onClick={() => setQuickRange('ALL')}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                                activeQuickRange === 'ALL' && !startDate && !endDate
                                    ? 'bg-[#007AFF] text-white shadow-sm'
                                    : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-slate-800'
                            }`}
                        >
                            {sw ? 'Zote' : 'All Time'}
                        </button>
                    </div>

                    {/* Date From & Date To */}
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center space-x-1.5 bg-gray-50 dark:bg-slate-900/80 p-1 rounded-2xl border border-gray-200/80 dark:border-slate-700">
                            <div className="flex items-center space-x-1 pl-2 text-gray-500 dark:text-gray-400">
                                <Calendar className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                                <span className="text-[11px] font-bold uppercase">{sw ? 'Kuanzia:' : 'From:'}</span>
                            </div>
                            <input
                                type="date"
                                value={startDate}
                                onChange={(e) => {
                                    setStartDate(e.target.value);
                                    setActiveQuickRange('CUSTOM');
                                    setCurrentPage(1);
                                }}
                                className="px-2 py-1 bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-900 dark:text-white outline-none cursor-pointer"
                            />
                        </div>

                        <div className="flex items-center space-x-1.5 bg-gray-50 dark:bg-slate-900/80 p-1 rounded-2xl border border-gray-200/80 dark:border-slate-700">
                            <div className="flex items-center space-x-1 pl-2 text-gray-500 dark:text-gray-400">
                                <Calendar className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                                <span className="text-[11px] font-bold uppercase">{sw ? 'Hadi:' : 'To:'}</span>
                            </div>
                            <input
                                type="date"
                                value={endDate}
                                onChange={(e) => {
                                    setEndDate(e.target.value);
                                    setActiveQuickRange('CUSTOM');
                                    setCurrentPage(1);
                                }}
                                className="px-2 py-1 bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-900 dark:text-white outline-none cursor-pointer"
                            />
                        </div>

                        {(startDate || endDate) && (
                            <button
                                type="button"
                                onClick={() => setQuickRange('ALL')}
                                className="px-2.5 py-1.5 bg-gray-100 dark:bg-slate-700 hover:bg-gray-200 dark:hover:bg-slate-600 text-gray-700 dark:text-gray-200 rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
                                title={sw ? 'Rejesha tarehe zote' : 'Reset date filter'}
                            >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>{sw ? 'Weka Upya' : 'Reset'}</span>
                            </button>
                        )}
                    </div>
                </div>

                {/* Search Bar & Items Per Page Row */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                    <div className="relative flex-1">
                        <Search className="absolute left-3.5 top-3 w-4 h-4 text-gray-400" />
                        <input
                            type="text"
                            placeholder={sw ? 'Tafuta mteja kwa jina au namba ya simu...' : 'Search customer by name or phone...'}
                            value={searchTerm}
                            onChange={(e) => {
                                setSearchTerm(e.target.value);
                                setCurrentPage(1);
                            }}
                            className="w-full pl-10 pr-4 py-2 bg-gray-50 dark:bg-slate-900/80 border border-gray-200/80 dark:border-slate-700 rounded-xl text-xs font-bold text-gray-900 dark:text-white placeholder-gray-400 focus:ring-2 focus:ring-[#007AFF] outline-none"
                        />
                    </div>

                    <div className="flex items-center space-x-1.5 bg-white dark:bg-slate-700 px-3 py-2 rounded-xl border border-gray-200 dark:border-slate-600 text-xs font-bold text-gray-700 dark:text-gray-300 self-end sm:self-auto shrink-0 shadow-xs">
                        <List className="w-3.5 h-3.5 text-gray-400" />
                        <span className="text-[11px] text-gray-400 uppercase">{sw ? 'Kila ukurasa:' : 'Show:'}</span>
                        <select
                            value={itemsPerPage}
                            onChange={(e) => {
                                setItemsPerPage(e.target.value === 'all' ? 'all' : Number(e.target.value));
                                setCurrentPage(1);
                            }}
                            className="bg-transparent border-none outline-none cursor-pointer font-bold text-gray-800 dark:text-white"
                        >
                            <option value={5}>5 {sw ? 'wateja' : 'items'}</option>
                            <option value={10}>10 {sw ? 'wateja' : 'items'}</option>
                            <option value={15}>15 {sw ? 'wateja' : 'items'}</option>
                            <option value={20}>20 {sw ? 'wateja' : 'items'}</option>
                            <option value={50}>50 {sw ? 'wateja' : 'items'}</option>
                            <option value="all">{sw ? 'Wote (All)' : 'All'}</option>
                        </select>
                    </div>
                </div>
            </div>
            
            {filteredStats.length === 0 ? (
                <div className="text-center py-12 px-4">
                    <Users className="w-12 h-12 text-gray-300 dark:text-slate-600 mx-auto mb-3" />
                    <h3 className="text-gray-950 dark:text-white font-bold text-sm">
                        {sw ? 'Hakuna data ya utendaji iliyopatikana' : 'No performance data found'}
                    </h3>
                    <p className="text-xs text-gray-400 mt-1">
                        {sw ? 'Hakuna wateja waliopata huduma katika kipindi hiki.' : 'No customer transactions found for the selected period.'}
                    </p>
                </div>
            ) : (
                <div className="divide-y divide-gray-100 dark:divide-slate-700">
                    {displayStats.map((c, index) => {
                        const rankIndex = startIndex + index;
                        return (
                            <div key={c.id} className="p-4 md:p-6 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 hover:bg-gray-50 dark:hover:bg-slate-700/30 transition-colors">
                                <div className="flex items-center gap-4">
                                    <div className={`w-10 h-10 rounded-full flex items-center justify-center font-black text-lg ${
                                        rankIndex === 0 ? 'bg-yellow-100 text-yellow-600' :
                                        rankIndex === 1 ? 'bg-gray-200 text-gray-600' :
                                        rankIndex === 2 ? 'bg-orange-100 text-orange-600' :
                                        'bg-blue-50 text-blue-600 dark:bg-slate-900 dark:text-blue-400'
                                    }`}>
                                        #{rankIndex + 1}
                                    </div>
                                    <div>
                                        <h3 className="text-base font-bold text-gray-900 dark:text-white">{c.name}</h3>
                                        <div className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">{c.phone}</div>
                                    </div>
                                </div>

                                <div className="flex items-center gap-6 w-full md:w-auto">
                                    <div className="flex-1 md:flex-initial text-left md:text-right">
                                        <div className="text-[10px] uppercase font-bold text-gray-400">{sw ? 'Idadi ya Huduma' : 'Washes'}</div>
                                        <div className="text-lg font-black text-gray-900 dark:text-white">{c.washes}</div>
                                    </div>
                                    <div className="flex-1 md:flex-initial text-left md:text-right">
                                        <div className="text-[10px] uppercase font-bold text-gray-400">{sw ? 'Jumla ya Malipo' : 'Total Spent'}</div>
                                        <div className="text-lg font-black text-emerald-600 dark:text-emerald-400">{formatPrice(c.totalSpent)}</div>
                                    </div>
                                    
                                    <div className="flex items-center gap-2">
                                        <button 
                                            onClick={() => handleSendWhatsApp(c.phone, c.name)}
                                            className="w-10 h-10 rounded-full bg-green-50 hover:bg-green-100 text-green-600 flex items-center justify-center shrink-0 transition-colors"
                                            title="Send WhatsApp Message"
                                        >
                                            <MessageCircle className="w-5 h-5" />
                                        </button>
                                        
                                        <button 
                                            onClick={() => openSMSModal(c)}
                                            className="w-10 h-10 rounded-full bg-blue-50 hover:bg-blue-100 text-blue-600 flex items-center justify-center shrink-0 transition-colors"
                                            title="Send Normal SMS"
                                        >
                                            <Smartphone className="w-5 h-5" />
                                        </button>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Performance Pagination Footer */}
            {filteredStats.length > 0 && (
                <div className="flex flex-col sm:flex-row justify-between items-center gap-3 px-5 py-3.5 border-t border-gray-100 dark:border-slate-700 bg-gray-50/50 dark:bg-slate-800/50">
                    <span className="text-xs text-gray-500 dark:text-gray-400 font-medium">
                        {sw
                            ? `Inaonyesha ${startIndex + 1} hadi ${Math.min(startIndex + (itemsPerPage === 'all' ? filteredStats.length : itemsPerPage), filteredStats.length)} kati ya ${filteredStats.length} wateja`
                            : `Showing ${startIndex + 1} to ${Math.min(startIndex + (itemsPerPage === 'all' ? filteredStats.length : itemsPerPage), filteredStats.length)} of ${filteredStats.length} customers`}
                    </span>

                    {itemsPerPage !== 'all' && (
                        <div className="flex items-center space-x-2">
                            <button
                                type="button"
                                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                                disabled={currentPage === 1}
                                className="p-1.5 rounded-lg hover:bg-gray-200 dark:hover:bg-slate-700 disabled:opacity-30 disabled:hover:bg-transparent transition-colors text-gray-600 dark:text-gray-400 cursor-pointer"
                                title={sw ? 'Ukurasa uliopita' : 'Previous page'}
                            >
                                <ChevronLeft className="w-4 h-4" />
                            </button>
                            <span className="text-xs font-bold text-gray-700 dark:text-gray-200 bg-white dark:bg-slate-700 px-3 py-1 rounded-lg border border-gray-200 dark:border-slate-600 shadow-xs">
                                {sw ? `Ukurasa ${currentPage} wa ${totalPages}` : `Page ${currentPage} of ${totalPages}`}
                            </span>
                            <button
                                type="button"
                                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                                disabled={currentPage === totalPages}
                                className="p-1.5 rounded-lg hover:bg-gray-200 dark:hover:bg-slate-700 disabled:opacity-30 disabled:hover:bg-transparent transition-colors text-gray-600 dark:text-gray-400 cursor-pointer"
                                title={sw ? 'Ukurasa unaofuata' : 'Next page'}
                            >
                                <ChevronRight className="w-4 h-4" />
                            </button>
                        </div>
                    )}
                </div>
            )}

            {/* SMS Modal */}
            {isSMSModalOpen && smsCustomer && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 backdrop-blur-md p-4">
                    <div className="bg-white dark:bg-slate-900 rounded-[2rem] w-full max-w-lg shadow-2xl overflow-hidden flex flex-col">
                        <div className="p-6 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center">
                            <div>
                                <h3 className="text-xl font-black text-gray-900 dark:text-white">
                                    {sw ? 'Tuma SMS (Bulk SMS)' : 'Send Normal SMS'}
                                </h3>
                                <p className="text-xs text-gray-500 mt-1">To: <span className="font-bold">{smsCustomer.name}</span> ({smsCustomer.phone})</p>
                            </div>
                            <button onClick={() => setIsSMSModalOpen(false)} className="w-8 h-8 flex items-center justify-center bg-gray-100 dark:bg-slate-800 text-gray-500 rounded-full hover:bg-gray-200">
                                <X className="w-5 h-5" />
                            </button>
                        </div>
                        
                        <div className="p-6 space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-gray-500 mb-2">{sw ? 'Chagua Kiolezo (Template)' : 'Choose Template'}</label>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                    <button 
                                        type="button"
                                        onClick={() => applyTemplate('congrats')}
                                        className={`px-3 py-2 rounded-xl text-xs font-bold transition-all ${smsTemplate === 'congrats' ? 'bg-[#007AFF] text-white' : 'bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-gray-300'}`}
                                    >
                                        🎉 {sw ? 'Pongezi' : 'Congrats'}
                                    </button>
                                    <button 
                                        type="button"
                                        onClick={() => applyTemplate('offer')}
                                        className={`px-3 py-2 rounded-xl text-xs font-bold transition-all ${smsTemplate === 'offer' ? 'bg-[#007AFF] text-white' : 'bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-gray-300'}`}
                                    >
                                        🎁 {sw ? 'Offa / Punguzo' : 'Offer'}
                                    </button>
                                    <button 
                                        type="button"
                                        onClick={() => applyTemplate('reminder')}
                                        className={`px-3 py-2 rounded-xl text-xs font-bold transition-all ${smsTemplate === 'reminder' ? 'bg-[#007AFF] text-white' : 'bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-gray-300'}`}
                                    >
                                        ⏰ {sw ? 'Kumbusho' : 'Reminder'}
                                    </button>
                                </div>
                            </div>
                            
                            <div>
                                <label className="block text-xs font-bold text-gray-500 mb-2">{sw ? 'Ujumbe wako' : 'Your Message'}</label>
                                <textarea 
                                    className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 text-sm focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white"
                                    rows={4}
                                    placeholder={sw ? 'Andika ujumbe...' : 'Type your message...'}
                                    value={smsMessage}
                                    onChange={(e) => {
                                        setSmsMessage(e.target.value);
                                        setSmsTemplate('');
                                    }}
                                />
                                <div className="text-right mt-1">
                                    <span className={`text-xs font-bold ${smsMessage.length > 160 ? 'text-orange-500' : 'text-gray-400'}`}>
                                        {smsMessage.length} / 160 chars
                                    </span>
                                </div>
                            </div>
                        </div>
                        
                        <div className="p-4 border-t border-gray-100 dark:border-slate-800 bg-gray-50 dark:bg-slate-800/50 flex justify-end">
                            <button 
                                onClick={sendNormalSMS}
                                disabled={!smsMessage.trim()}
                                className="ios-btn bg-[#007AFF] hover:bg-blue-600 disabled:opacity-50 text-white px-6 py-2.5 rounded-full font-bold shadow-lg shadow-blue-500/20 flex items-center gap-2"
                            >
                                <Smartphone className="w-4 h-4" />
                                {sw ? 'Tuma SMS Sasa' : 'Send SMS Now'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

const Customers: React.FC = () => {
  const { customers, sales, customerComplaints, updateSale, addCustomer, updateCustomer, deleteCustomer, formatPrice, sendBulkSMS, t, settings, showConfirm, showAlert, updateSettings, getLocalDate } = useStore();
  const isMicrofinance = settings.businessType === 'MICROFINANCE';
  const [searchTerm, setSearchTerm] = useState('');
  const [activeTab, setActiveTab] = useState<'LIST' | 'PERFORMANCE' | 'COMPLAINTS'>('LIST');
  const [initialComplaintCustomerId, setInitialComplaintCustomerId] = useState<string | null>(null);
  const [borrowerFilterStatus, setBorrowerFilterStatus] = useState<'ALL' | 'UNPAID' | 'PAID'>('ALL');
  
  // Set default to today
  const today = new Date();
  const [startDate, setStartDate] = useState(getLocalDate(today));
  const [endDate, setEndDate] = useState(getLocalDate(today));
  const [activeQuickRange, setActiveQuickRange] = useState<'YESTERDAY' | 'TODAY' | 'WEEK' | 'MONTH' | 'YEAR' | 'ALL' | 'CUSTOM'>('TODAY');
  
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);

  // Quick Date Range Handlers
  const setQuickRange = (range: 'YESTERDAY' | 'TODAY' | 'WEEK' | 'MONTH' | 'YEAR' | 'ALL') => {
    setActiveQuickRange(range);
    setCurrentPage(1);
    const d = new Date();
    if (range === 'ALL') {
      setStartDate('');
      setEndDate('');
      return;
    }
    if (range === 'YESTERDAY') {
      const y = new Date();
      y.setDate(y.getDate() - 1);
      setStartDate(getLocalDate(y));
      setEndDate(getLocalDate(y));
      return;
    }
    setEndDate(getLocalDate(d));
    if (range === 'TODAY') {
      setStartDate(getLocalDate(d));
    } else if (range === 'WEEK') {
      const day = d.getDay();
      const diff = d.getDate() - day + (day === 0 ? -6 : 1); // Adjust to Monday
      d.setDate(diff);
      setStartDate(getLocalDate(d));
    } else if (range === 'MONTH') {
      d.setDate(1);
      setStartDate(getLocalDate(d));
    } else if (range === 'YEAR') {
      d.setMonth(0, 1);
      setStartDate(getLocalDate(d));
    }
  };

  // Calculate customer performance within date range
  const customerPerformance = useMemo(() => {
    const perfMap: Record<string, { visits: number; spent: number }> = {};
    
    // Process sales to compute stats per customer
    sales.forEach(s => {
      if (!s.customerId) return;
      
      const sDateStr = (s.paidDate || s.date).split('T')[0];
      
      // Filter by date range
      if (startDate && sDateStr < startDate) return;
      if (endDate && sDateStr > endDate) return;
      
      if (!perfMap[s.customerId]) {
        perfMap[s.customerId] = { visits: 0, spent: 0 };
      }
      perfMap[s.customerId].visits += 1;
      perfMap[s.customerId].spent += s.totalAmount;
    });
    
    return perfMap;
  }, [sales, startDate, endDate]);

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState<number | 'all'>(20);

  // Form State
  const [formData, setFormData] = useState<Partial<Customer>>({});
  const [isMessageModalOpen, setIsMessageModalOpen] = useState(false);
  const [smsMessage, setSmsMessage] = useState('');

  // Debt details states
  const [selectedCustomerForDebt, setSelectedCustomerForDebt] = useState<Customer | null>(null);
  const [isDebtModalOpen, setIsDebtModalOpen] = useState(false);
  const [customReminderMsg, setCustomReminderMsg] = useState('');
  const [showDetailedBorrowerInfo, setShowDetailedBorrowerInfo] = useState(false);
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  
  // Payment recording states in modal
  const [quickPayingSale, setQuickPayingSale] = useState<Sale | null>(null);
  const [quickPaymentAmount, setQuickPaymentAmount] = useState('');
  const [quickPayMethod, setQuickPayMethod] = useState<PaymentMethod>(PaymentMethod.CASH);
  const [quickPayChannel, setQuickPayChannel] = useState('');

  // Pre-select first payment channel if mobile or card is selected for debt payment
  useEffect(() => {
    if (quickPayMethod === PaymentMethod.MOBILE) {
      const channels = settings.mobilePaymentChannels || ['Mpesa', 'Tigopesa', 'Halopesa', 'AirtelMoney'];
      if (channels.length > 0 && !channels.includes(quickPayChannel)) {
        setQuickPayChannel(channels[0]);
      }
    } else if (quickPayMethod === PaymentMethod.CARD) {
      const providers = settings.cardPaymentProviders || ['NMB', 'CRDB', 'NBC'];
      if (providers.length > 0 && !providers.includes(quickPayChannel)) {
        setQuickPayChannel(providers[0]);
      }
    } else {
      setQuickPayChannel('');
    }
  }, [quickPayMethod, settings.mobilePaymentChannels, settings.cardPaymentProviders]);

  // Reset page when search or filters change
  useEffect(() => {
      setCurrentPage(1);
  }, [searchTerm, itemsPerPage, borrowerFilterStatus]);

  const getCustomerDebtsInfo = (customerId: string) => {
    const cSales = sales.filter(s => s.customerId === customerId);
    
    // Active debts are sales that have isDebt or status === 'DEBT' but are not marked as completed
    const activeDebts = cSales.filter(s => {
      const isD = s.isDebt === true || s.status === 'DEBT' || s.paymentMethod === 'DEBT';
      const remaining = s.totalAmount - (s.amountPaidSoFar || 0);
      return isD && s.status === 'DEBT' && remaining > 0;
    });

    // Resolved/Fully paid debts
    const resolvedDebts = cSales.filter(s => {
      const originallyA = s.isDebt === true || (s.debtPayments && s.debtPayments.length > 0) || s.paymentMethod === 'DEBT';
      return originallyA && s.status === 'COMPLETED';
    });

    // Compute total outstanding
    const totalOutstanding = activeDebts.reduce((acc, s) => {
      const remaining = s.totalAmount - (s.amountPaidSoFar || 0);
      return acc + remaining;
    }, 0);

    // Collect all debt payment records across all sales (active or completed)
    const paymentHistory = cSales.flatMap(s => 
      (s.debtPayments || []).map(p => ({
        ...p,
        saleId: s.id,
        saleTotal: s.totalAmount,
        saleStatus: s.status
      }))
    ).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    return {
      activeDebts,
      resolvedDebts,
      totalOutstanding,
      paymentHistory,
      allSalesWithDebt: [...activeDebts, ...resolvedDebts]
    };
  };

  const handleDownloadPDFList = (type: 'UNPAID' | 'PAID') => {
    const isSw = settings.language === 'sw';
    const doc = new jsPDF();
    
    // Filter customers based on status
    const targetCustomers = customers.filter(c => {
      const { activeDebts, resolvedDebts } = getCustomerDebtsInfo(c.id);
      return type === 'UNPAID' ? activeDebts.length > 0 : resolvedDebts.length > 0;
    });

    // Header block
    doc.setFontSize(22);
    doc.setFont('helvetica', 'bold');
    doc.text(settings.storeName || 'NEXUS MICROFINANCE', 105, 18, { align: 'center' });
    
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(settings.storeAddress || 'Dar es Salaam, Tanzania', 105, 24, { align: 'center' });
    doc.text(`Tel: ${settings.storePhone || 'N/A'} | Email: ${settings.storeEmail || 'N/A'}`, 105, 29, { align: 'center' });
    
    doc.setLineWidth(0.5);
    doc.line(14, 33, 196, 33);
    
    // Title
    doc.setFontSize(13);
    doc.setFont('helvetica', 'bold');
    const titleText = type === 'UNPAID' 
      ? (isSw ? 'ORODHA YA WADAIWA WOTE (ALL DEBTORS LIST)' : 'ALL DEBTORS LIST') 
      : (isSw ? 'ORODHA YA WALIPAJI WOTE (ALL PAID CLIENTS)' : 'ALL PAID CLIENTS LIST');
    doc.text(titleText, 105, 42, { align: 'center' });
    
    // Meta / Date
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(`${isSw ? 'Tarehe ya Kuchapishwa' : 'Date Generated'}: ${new Date().toLocaleString()}`, 14, 50);
    doc.text(`${isSw ? 'Idadi ya Wateja' : 'Total Customers'}: ${targetCustomers.length}`, 14, 55);

    // Columns & Rows based on type
    const tableHeaders = type === 'UNPAID' 
      ? [[
          isSw ? 'Namba' : 'S/N',
          isSw ? 'Jina la Mkopaji' : 'Borrower Name',
          isSw ? 'Simu' : 'Phone',
          isSw ? 'Alikopa Lini' : 'Borrowed Date',
          isSw ? 'Kurudisha Lini' : 'Due Date',
          isSw ? 'Deni Linalobaki' : 'Outstanding Debt'
        ]]
      : [[
          isSw ? 'Namba' : 'S/N',
          isSw ? 'Jina la Mkopaji' : 'Borrower Name',
          isSw ? 'Simu' : 'Phone',
          isSw ? 'Alikopa Lini' : 'Borrowed Date',
          isSw ? 'Alimaliza Lini' : 'Date Paid Off',
          isSw ? 'Kiasi Kilicholipwa' : 'Total Paid'
        ]];

    const tableRows: any[] = [];
    let rowIdx = 1;

    targetCustomers.forEach(c => {
      const { activeDebts, resolvedDebts } = getCustomerDebtsInfo(c.id);
      
      if (type === 'UNPAID') {
        activeDebts.forEach(debt => {
          const freq = debt.loanRepaymentFrequency || 'MONTHLY';
          const durationMonths = debt.loanDurationMonths || 1;
          const totalInstallments = debt.loanInstallmentsCount || durationMonths || 1;
          
          let finalDueDate = new Date(debt.date);
          if (freq === 'WEEKLY') {
            finalDueDate.setDate(finalDueDate.getDate() + totalInstallments * 7);
          } else if (freq === 'BIWEEKLY') {
            finalDueDate.setDate(finalDueDate.getDate() + totalInstallments * 14);
          } else {
            finalDueDate.setMonth(finalDueDate.getMonth() + totalInstallments);
          }
          
          const remaining = debt.totalAmount - (debt.amountPaidSoFar || 0);
          
          const borrowDateStr = new Date(debt.date).toLocaleDateString(isSw ? 'sw-TZ' : 'en-US', { 
            day: 'numeric', 
            month: 'short', 
            year: 'numeric' 
          });
          const dueDateStr = finalDueDate.toLocaleDateString(isSw ? 'sw-TZ' : 'en-US', { 
            day: 'numeric', 
            month: 'short', 
            year: 'numeric' 
          });

          tableRows.push([
            rowIdx.toString(),
            c.name,
            c.phone || 'N/A',
            borrowDateStr,
            dueDateStr,
            `TSh ${remaining.toLocaleString()}`
          ]);
          rowIdx++;
        });
      } else {
        resolvedDebts.forEach(debt => {
          const borrowDateStr = new Date(debt.date).toLocaleDateString(isSw ? 'sw-TZ' : 'en-US', { 
            day: 'numeric', 
            month: 'short', 
            year: 'numeric' 
          });
          
          let completionDate = new Date(debt.date);
          if (debt.debtPayments && debt.debtPayments.length > 0) {
            const sortedPayments = [...debt.debtPayments].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
            completionDate = new Date(sortedPayments[sortedPayments.length - 1].date);
          }
          const payDateStr = completionDate.toLocaleDateString(isSw ? 'sw-TZ' : 'en-US', { 
            day: 'numeric', 
            month: 'short', 
            year: 'numeric' 
          });

          tableRows.push([
            rowIdx.toString(),
            c.name,
            c.phone || 'N/A',
            borrowDateStr,
            payDateStr,
            `TSh ${debt.totalAmount.toLocaleString()}`
          ]);
          rowIdx++;
        });
      }
    });

    autoTable(doc, {
      head: tableHeaders,
      body: tableRows,
      startY: 60,
      theme: 'striped',
      headStyles: { fillColor: type === 'UNPAID' ? [220, 38, 38] : [16, 185, 129] }, // Red-600 for debtors, Emerald-600 for paid
      columnStyles: {
        0: { cellWidth: 12, halign: 'center' },
        1: { cellWidth: 45 },
        2: { cellWidth: 28 },
        3: { cellWidth: 32 },
        4: { cellWidth: 32 },
        5: { cellWidth: 33, halign: 'right' }
      }
    });

    const fileName = type === 'UNPAID' ? 'Orodha_ya_Wadaiwa_All_Debtors.pdf' : 'Orodha_ya_Walipaji_All_Paid.pdf';
    doc.save(fileName);
  };

  const openDebtModal = (customer: Customer) => {
    setSelectedCustomerForDebt(customer);
    setIsDebtModalOpen(true);
    setQuickPayingSale(null);
    setQuickPaymentAmount('');
    setShowDetailedBorrowerInfo(false);
  };

  const handleSendDirectEmail = async () => {
    if (!selectedCustomerForDebt || !selectedCustomerForDebt.email) return;
    setIsSendingEmail(true);
    try {
      const subject = settings.language === 'sw' ? 'Kikumbusho cha Malipo ya Deni' : 'Debt Payment Reminder';
      const success = await sendDirectCustomEmail(settings, selectedCustomerForDebt.email, subject, customReminderMsg);
      if (success) {
        showAlert(
          settings.language === 'sw' ? 'Ujumbe Umetumwa' : 'Email Sent',
          settings.language === 'sw'
            ? `Barua pepe ya kikumbusho imetumwa kwa ${selectedCustomerForDebt.name} (${selectedCustomerForDebt.email}) kwa ufanisi.`
            : `Reminder email has been sent to ${selectedCustomerForDebt.name} (${selectedCustomerForDebt.email}) successfully.`
        );
      } else {
        showAlert(
          settings.language === 'sw' ? 'Imeshindikana' : 'Failed',
          settings.language === 'sw'
            ? 'Imeshindikana kutuma barua pepe. Tafadhali hakikisha kuwa huduma ya barua pepe imewezeshwa kwenye mipangilio.'
            : 'Failed to send email. Please ensure email service is enabled in settings.'
        );
      }
    } catch (err) {
      console.error(err);
      showAlert(
        settings.language === 'sw' ? 'Hitilafu' : 'Error',
        settings.language === 'sw' ? 'Hitilafu imetokea wakati wa kutuma barua pepe.' : 'An error occurred while sending email.'
      );
    } finally {
      setIsSendingEmail(false);
    }
  };

  // Repayment warning notifications for Borrowers List
  const repaymentNotifications = useMemo(() => {
    const threshold = settings.loanReminderDaysThreshold ?? 3;
    const loanSales = sales.filter(s => s.isLoan === true);
    const notifications: {
      loan: Sale;
      customer: Customer | undefined;
      daysRemaining: number;
      isOverdue: boolean;
      installmentAmt: number;
      nextDueDate: Date | null;
    }[] = [];

    loanSales.forEach(loan => {
      const remaining = loan.totalAmount - (loan.amountPaidSoFar || 0);
      if (remaining <= 0) return; // Paid off, no warning

      const status = getLoanStatus(loan, threshold);
      if (status.isPaid) return;

      if (status.isOverdue || (status.daysRemaining > 0 && status.daysRemaining <= threshold)) {
        const borrower = customers.find(c => c.id === loan.customerId);
        notifications.push({
          loan,
          customer: borrower,
          daysRemaining: status.daysRemaining,
          isOverdue: status.isOverdue,
          installmentAmt: status.installmentAmt,
          nextDueDate: status.nextDueDate
        });
      }
    });

    // Sort overdue first, then closest remaining days
    return notifications.sort((a, b) => {
      if (a.isOverdue && !b.isOverdue) return -1;
      if (!a.isOverdue && b.isOverdue) return 1;
      return a.daysRemaining - b.daysRemaining;
    });
  }, [sales, customers, settings.loanReminderDaysThreshold]);

  const handleSendReminderSMS = (customer: Customer, daysRemaining: number, isOverdue: boolean, installmentAmt: number) => {
    let msg = '';
    if (isOverdue) {
      msg = settings.language === 'sw'
        ? `Habari ${customer.name}, marejesho yako ya mkopo ya kiasi cha TSh ${installmentAmt.toLocaleString()} yamepitisha muda wa malipo. Wasiliana nasi kufanya marejesho haraka. Ahsante!`
        : `Dear ${customer.name}, your loan repayment of TSh ${installmentAmt.toLocaleString()} is overdue. Please contact us immediately to complete your repayment. Thank you!`;
    } else {
      msg = settings.language === 'sw'
        ? `Habari ${customer.name}, tunakukumbusha kuwa imebaki siku ${daysRemaining} kufanya marejesho ya mkopo ya kiasi cha TSh ${installmentAmt.toLocaleString()}. Ahsante kwa uaminifu wako!`
        : `Dear ${customer.name}, this is a friendly reminder that you have ${daysRemaining} days remaining to make your scheduled loan repayment of TSh ${installmentAmt.toLocaleString()}. Thank you!`;
    }

    sendBulkSMS(msg, [customer]);
    showAlert(
      settings.language === 'sw' ? 'Ujumbe Umetumwa' : 'Message Sent',
      settings.language === 'sw'
        ? `Ujumbe wa kikumbusho umetumwa kwa ${customer.name} (${customer.phone}) kwa ufanisi.`
        : `Reminder message has been sent to ${customer.name} (${customer.phone}) successfully.`
    );
  };

  // Update reminder message when debt customer is set
  useEffect(() => {
    if (selectedCustomerForDebt) {
        const { totalOutstanding, activeDebts } = getCustomerDebtsInfo(selectedCustomerForDebt.id);
        const businessName = settings.storeName || (isMicrofinance ? 'Nexus Microfinance' : 'Nexus POS');
        const formattedAmt = formatPrice(totalOutstanding);
        
        let initialMsg = '';
        if (settings.language === 'sw') {
            if (isMicrofinance) {
                initialMsg = `Habari ${selectedCustomerForDebt.name},\nHuu ni ukumbusho wa kirafiki kuhusu marejesho ya mikopo yako kutoka ${businessName}. Salio la mkopo linalopaswa kulipwa sasa ni ${formattedAmt}.\n\nTafadhali hakikisha unafanya marejesho yako kwa wakati kulingana na makubaliano yetu iti kuepuka faini, kudumisha historia nzuri ya mikopo (Credit Score), na kuendelea kufurahia huduma zetu za kifedha.\n\nAhsante kwa ushirikiano wako!`;
            } else {
                let itemsDetail = '';
                activeDebts.forEach(sale => {
                    if (sale.items && sale.items.length > 0) {
                        sale.items.forEach(item => {
                            const itemTotal = item.quantity * item.priceAtSale;
                            itemsDetail += `• ${item.productName}: idadi ${item.quantity} × ${formatPrice(item.priceAtSale)} = ${formatPrice(itemTotal)}\n`;
                        });
                    }
                });
                initialMsg = `Habari ${selectedCustomerForDebt.name},\nHuu ni ukumbusho wa kirafiki kuhusu madeni ya ankara zako kutoka ${businessName}.

Bidhaa unazodaiwa na bei zake:
${itemsDetail || 'Maelezo ya bidhaa hayapatikani\n'}
Jumla ya fedha zote unazodaiwa ni: ${formattedAmt}

Tafadhali fanya malipo ya deni hili haraka ili kukamilisha hesabu zako. Ahsante kwa ushirikiano wako!`;
            }
        } else {
            if (isMicrofinance) {
                initialMsg = `Hello ${selectedCustomerForDebt.name},\nThis is a friendly reminder regarding your outstanding loan balance with ${businessName}. Your current outstanding balance is ${formattedAmt}.\n\nPlease ensure your loan repayments are made on schedule as per our agreement to avoid late payment penalty fees, keep a healthy credit score, and qualify for future credit facilities.\n\nThank you for your cooperation!`;
            } else {
                let itemsDetail = '';
                activeDebts.forEach(sale => {
                    if (sale.items && sale.items.length > 0) {
                        sale.items.forEach(item => {
                            const itemTotal = item.quantity * item.priceAtSale;
                            itemsDetail += `• ${item.productName}: ${item.quantity} qty × ${formatPrice(item.priceAtSale)} = ${formatPrice(itemTotal)}\n`;
                        });
                    }
                });
                initialMsg = `Hello ${selectedCustomerForDebt.name},\nThis is a friendly reminder regarding your outstanding invoice balance with ${businessName}.

Items on credit & unit prices:
${itemsDetail || 'Product details not available\n'}
Total outstanding debt you owe: ${formattedAmt}

Please complete your outstanding payment at your earliest convenience. Thank you for your continued support!`;
            }
        }
        setCustomReminderMsg(initialMsg);
    } else {
        setCustomReminderMsg('');
    }
  }, [selectedCustomerForDebt, settings.language, sales, settings.storeName, settings.businessType]);

  // Set default bulk message on open
  useEffect(() => {
    if (isMessageModalOpen) {
      const businessName = settings.storeName || (isMicrofinance ? 'Nexus Microfinance' : 'Nexus POS');
      let defaultMsg = '';
      if (settings.language === 'sw') {
        defaultMsg = isMicrofinance
          ? `Ndugu Mteja wa ${businessName},\nTunakukumbusha kuwa marejesho ya mikopo yako yanapaswa kufanyika kwa wakati kulingana na mkataba wako ili kuepuka faini au hatua za kisheria. Tafadhali wasiliana na afisa mikopo wako kwa maelezo zaidi.\n\nAhsante kwa uaminifu wako!`
          : `Ndugu Mteja wa ${businessName},\nTunapenda kukushukuru kwa uaminifu wako na biashara yako. Tunakumbusha wateja wetu wote wenye madeni yanayosubiri kukamilisha malipo yao ili tuendelee kuwahudumia vizuri zaidi.\n\nAhsante sana!`;
      } else {
        defaultMsg = isMicrofinance
          ? `Dear Valued Borrower of ${businessName},\nThis is a friendly reminder to make your scheduled loan repayments on time as per your contract to avoid any penalty fees or legal actions. Contact your loan officer for any inquiries.\n\nThank you for your cooperation!`
          : `Dear Valued Customer of ${businessName},\nWe would like to thank you for your continued business. We kindly remind our customers with outstanding balances to clear their pending invoices so we can continue serving you with quality.\n\nThank you very much!`;
      }
      setSmsMessage(defaultMsg);
    }
  }, [isMessageModalOpen, settings.language, settings.storeName, settings.businessType]);

  const handleRecordQuickPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPayingSale) return;
    
    const remaining = quickPayingSale.totalAmount - (quickPayingSale.amountPaidSoFar || 0);
    const amountToPay = parseFloat(quickPaymentAmount);
    
    if (isNaN(amountToPay) || amountToPay <= 0) {
      showAlert(
        settings.language === 'sw' ? 'Kiasi Batili' : 'Invalid Amount',
        settings.language === 'sw' ? 'Tafadhali weka kiasi halali cha malipo.' : 'Please enter a valid payment amount.'
      );
      return;
    }
    
    if (amountToPay > remaining + 0.01) {
      showAlert(
        settings.language === 'sw' ? 'Mlipuko wa Kiasi' : 'Exceeds Debt',
        settings.language === 'sw' 
          ? `Kiasi ulichoweka kimezidi deni lililobaki la ${formatPrice(remaining)}.` 
          : `Amount entered exceeds the remaining debt of ${formatPrice(remaining)}.`
      );
      return;
    }
    
    const currentPaid = (quickPayingSale.amountPaidSoFar || 0) + amountToPay;
    const isNowFullyPaid = currentPaid >= quickPayingSale.totalAmount - 0.01;
    
    const paymentRecord = {
      date: new Date().toISOString(),
      amount: amountToPay,
      paymentMethod: quickPayMethod,
      paymentChannel: (quickPayMethod === PaymentMethod.MOBILE || quickPayMethod === PaymentMethod.CARD) ? quickPayChannel : undefined,
      notes: settings.language === 'sw' ? 'Deni limepunguzwa kwenye ukurasa wa wateja' : 'Debt reduced via Customers dashboard'
    };
    
    const updatedSale: Sale = {
      ...quickPayingSale,
      status: isNowFullyPaid ? 'COMPLETED' : 'DEBT',
      paymentMethod: isNowFullyPaid ? quickPayMethod : quickPayingSale.paymentMethod,
      amountTendered: isNowFullyPaid ? quickPayingSale.totalAmount : (quickPayingSale.amountTendered || 0),
      change: 0,
      amountPaidSoFar: currentPaid,
      debtPayments: [...(quickPayingSale.debtPayments || []), paymentRecord]
    };
    
    updateSale(updatedSale);
    
    showAlert(
      settings.language === 'sw' ? 'Malipo Yamefanikiwa' : 'Payment Registered',
      settings.language === 'sw' 
        ? `Malipo ya deni ya ${formatPrice(amountToPay)} yamehifadhiwa kwa ufanisi.` 
        : `Debt payment of ${formatPrice(amountToPay)} has been successfully recorded.`
    );
    
    setQuickPayingSale(null);
    setQuickPaymentAmount('');
    setQuickPayChannel('');
  };

  const handleUpdateReminderSettings = (
    customerId: string, 
    interval: '4h' | '1d' | '3d' | '1w' | '2w' | '1m' | 'none', 
    enabled: boolean
  ) => {
    const customer = customers.find(c => c.id === customerId);
    if (!customer) return;
    
    const updatedCustomer = {
      ...customer,
      reminderInterval: interval,
      reminderEnabled: enabled
    };
    
    updateCustomer(updatedCustomer);
    if (selectedCustomerForDebt && selectedCustomerForDebt.id === customerId) {
      setSelectedCustomerForDebt(updatedCustomer);
    }
    
    const isSw = settings.language === 'sw';
    showAlert(
      isSw ? 'Mipangilio Imesajiliwa' : 'Settings Updated',
      isSw 
        ? `Kikumbusho cha deni cha moja kwa moja kimewekwa kuwa: ${
            interval === 'none' ? 'Kimezimwa' :
            interval === '4h' ? 'Kila baada ya masaa 4' :
            interval === '1d' ? 'Kila siku 1' :
            interval === '3d' ? 'Kila baada ya siku 3' :
            interval === '1w' ? 'Kila baada ya wiki 1' :
            interval === '2w' ? 'Kila baada ya wiki 2' : 'Kila mwezi 1'
          } na sasa kiko ${enabled ? 'Kazi/Aktifu' : 'Kimezimwa'}.`
        : `Automatic debt reminder scheduled for: ${
            interval === 'none' ? 'Disabled' :
            interval === '4h' ? 'Every 4 hours' :
            interval === '1d' ? 'Every day' :
            interval === '3d' ? 'Every 3 days' :
            interval === '1w' ? 'Every week' :
            interval === '2w' ? 'Every 2 weeks' : 'Every month'
          } and is now ${enabled ? 'Active' : 'Disabled'}.`
    );
  };

  const debouncedCustomerSearch = useDebounce(searchTerm, 200);

  const filteredCustomers = useMemo(() => {
    const q = debouncedCustomerSearch.trim().toLowerCase();
    let result = customers.filter(c => {
      if (q) {
        const matchesSearch =
          (c.name || '').toLowerCase().includes(q) ||
          (c.phone || '').includes(debouncedCustomerSearch.trim()) ||
          (c.email || '').toLowerCase().includes(q);
        if (!matchesSearch) return false;
      }

      if (borrowerFilterStatus === 'ALL') return true;

      const { totalOutstanding } = getCustomerDebtsInfo(c.id);
      return borrowerFilterStatus === 'UNPAID' ? totalOutstanding > 0 : totalOutstanding === 0;
    });

    // Sort by performance (visits or spent) if not microfinance
    if (!isMicrofinance) {
      result = result.sort((a, b) => {
        const perfA = customerPerformance[a.id] || { visits: 0, spent: 0 };
        const perfB = customerPerformance[b.id] || { visits: 0, spent: 0 };
        if (perfB.visits !== perfA.visits) {
            return perfB.visits - perfA.visits;
        }
        return perfB.spent - perfA.spent;
      });
    }

    return result;
  }, [customers, debouncedCustomerSearch, borrowerFilterStatus, sales, isMicrofinance, customerPerformance]);

  // Pagination Calculation
  const totalPages = itemsPerPage === 'all' ? 1 : Math.ceil(filteredCustomers.length / itemsPerPage);
  const startIndex = itemsPerPage === 'all' ? 0 : (currentPage - 1) * itemsPerPage;
  const displayCustomers = itemsPerPage === 'all' ? filteredCustomers : filteredCustomers.slice(startIndex, startIndex + itemsPerPage);

  const openModal = (customer?: Customer) => {
    if (customer) {
        setEditingCustomer(customer);
        setFormData(customer);
    } else {
        setEditingCustomer(null);
        setFormData({ name: '', email: '', phone: '', totalSpent: 0 });
    }
    setIsModalOpen(true);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const processed = await processImageFileUpload(file, {
        maxDimension: 800,
        quality: 0.85,
        language: settings.language,
      });
      setFormData(prev => ({ ...prev, passportPhoto: processed.dataUrl }));
    } catch (err: any) {
      showAlert(
        settings.language === 'sw' ? 'Kikomo cha Picha' : 'Image Upload Limit',
        err?.message || (settings.language === 'sw' ? 'Imeshindwa kupakia picha.' : 'Failed to process image.')
      );
    }
  };

  const handleSave = (e: React.FormEvent) => {
      e.preventDefault();
      const customerData = {
          ...formData,
          id: editingCustomer ? editingCustomer.id : Math.random().toString(36).substr(2, 9),
      } as Customer;

      if (editingCustomer) {
          updateCustomer(customerData);
      } else {
          addCustomer(customerData);
      }
      setIsModalOpen(false);
  };

  const handleBulkSMS = () => {
      if (filteredCustomers.length === 0) return;
      if (!smsMessage.trim()) return;
      
      sendBulkSMS(smsMessage, filteredCustomers);
      setSmsMessage('');
      setIsMessageModalOpen(false);
  };

  return (
    <div className="px-3 sm:px-4 md:px-5 py-4 space-y-5 md:space-y-6 w-full">
      <div className="flex flex-col md:flex-row justify-between items-end gap-4">
        <div>
          <h1 className="text-4xl font-black text-gray-900 dark:text-white tracking-tight">
              {settings.language === 'sw' 
                ? (isMicrofinance ? 'Daftari la Wakopaji' : 'Daftari la Wateja') 
                : (isMicrofinance ? 'Borrowers Directory' : 'Customer Directory')}
          </h1>
          <p className="text-gray-500 dark:text-gray-400 mt-2 text-lg">
              {settings.language === 'sw' 
                ? (isMicrofinance ? 'Simamia mikopo, dhamana na mkataba wa kisheria wa wateja' : 'Simamia taarifa za wateja, historia ya ununuzi na madeni yao') 
                : (isMicrofinance ? 'Manage microfinance borrowers, credit vetting, and next of kin' : 'Manage customer details, purchase history, and outstanding balances')}
          </p>
        </div>
        <div className="flex flex-wrap gap-3 justify-end w-full md:w-auto">
             <button 
                type="button"
                onClick={() => handleDownloadPDFList('UNPAID')}
                className="bg-red-50 dark:bg-red-950/20 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/40 px-5 py-2.5 rounded-full font-semibold flex items-center space-x-2 border border-red-200 dark:border-red-900/50 shadow-sm transition-all"
            >
                <FileText className="w-5 h-5 text-red-500" />
                <span>{settings.language === 'sw' ? 'Wadaiwa (PDF)' : 'Debtors (PDF)'}</span>
            </button>
             <button 
                type="button"
                onClick={() => handleDownloadPDFList('PAID')}
                className="bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 px-5 py-2.5 rounded-full font-semibold flex items-center space-x-2 border border-emerald-200 dark:border-emerald-900/50 shadow-sm transition-all"
            >
                <FileText className="w-5 h-5 text-emerald-500" />
                <span>{settings.language === 'sw' ? 'Walipaji (PDF)' : 'Paid Off (PDF)'}</span>
            </button>
             <button 
                onClick={() => setIsMessageModalOpen(true)}
                disabled={filteredCustomers.length === 0}
                className="bg-gray-900 dark:bg-white dark:text-gray-900 hover:bg-black dark:hover:bg-gray-100 text-white px-5 py-2.5 rounded-full font-semibold flex items-center space-x-2 shadow-lg disabled:opacity-50 disabled:cursor-not-allowed transition-all"
            >
                <MessageCircle className="w-5 h-5" />
                <span>{settings.language === 'sw' ? 'Tuma Ujumbe wa Makundi' : 'Bulk SMS'} ({filteredCustomers.length})</span>
            </button>
            <button 
                onClick={() => openModal()}
                className="ios-btn bg-[#007AFF] hover:bg-blue-600 text-white px-5 py-2.5 rounded-full font-semibold flex items-center space-x-2 shadow-lg shadow-blue-500/20 transition-all"
            >
                <Plus className="w-5 h-5" />
                <span>
                    {settings.language === 'sw' 
                      ? (isMicrofinance ? 'Sajili Mkopaji' : 'Sajili Mteja') 
                      : (isMicrofinance ? 'Add Borrower' : 'Add Customer')}
                </span>
            </button>
        </div>
      </div>

      {/* SECTION: Repayment Reminder Notifications & Threshold Settings */}
      {isMicrofinance && (
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-sm p-6 space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b border-gray-100 dark:border-slate-800">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-amber-50 dark:bg-amber-950/30 text-amber-600 rounded-xl relative">
              <Bell className="w-5 h-5" />
              {repaymentNotifications.length > 0 && (
                <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[9px] font-black w-4.5 h-4.5 rounded-full flex items-center justify-center animate-bounce">
                  {repaymentNotifications.length}
                </span>
              )}
            </div>
            <div>
              <h2 className="text-base font-black text-gray-900 dark:text-white">
                {settings.language === 'sw' ? 'Arifa za Marejesho ya Mikopo' : 'Repayment Reminder Notifications'}
              </h2>
              <p className="text-xs text-gray-400 font-medium">
                {settings.language === 'sw' 
                  ? 'Gundua na uwaarifu wakopaji ambao tarehe yao ya marejesho inakaribia au kupita' 
                  : 'Track and notify borrowers whose repayment deadlines are near or overdue'}
              </p>
            </div>
          </div>
          
          {/* Threshold Config Dropdown */}
          <div className="flex items-center space-x-2 bg-gray-50 dark:bg-slate-800 px-3 py-1.5 rounded-xl border border-gray-100 dark:border-slate-750">
            <label className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide shrink-0">
              {settings.language === 'sw' ? 'Notisi ya Siku:' : 'Notice Period (Days):'}
            </label>
            <select
              value={settings.loanReminderDaysThreshold ?? 3}
              onChange={(e) => {
                updateSettings({
                  ...settings,
                  loanReminderDaysThreshold: Number(e.target.value)
                });
              }}
              className="bg-transparent text-xs font-black text-gray-800 dark:text-white outline-none border-none pr-6 cursor-pointer"
            >
              <option value={1}>1 {settings.language === 'sw' ? 'Siku' : 'Day'}</option>
              <option value={2}>2 {settings.language === 'sw' ? 'Siku' : 'Days'}</option>
              <option value={3}>3 {settings.language === 'sw' ? 'Siku' : 'Days'}</option>
              <option value={5}>5 {settings.language === 'sw' ? 'Siku' : 'Days'}</option>
              <option value={7}>7 {settings.language === 'sw' ? 'Siku' : 'Days'}</option>
              <option value={10}>10 {settings.language === 'sw' ? 'Siku' : 'Days'}</option>
              <option value={14}>14 {settings.language === 'sw' ? 'Siku' : 'Days'}</option>
            </select>
          </div>
        </div>

        {repaymentNotifications.length === 0 ? (
          <div className="text-center py-4 text-gray-400 dark:text-gray-500 text-xs font-medium">
            ✨ {settings.language === 'sw' ? 'Hakuna wakopaji wanaohitaji kukumbushwa kwa sasa kulingana na chujio cha siku.' : 'No borrowers require reminders currently based on the days threshold.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 max-h-[250px] overflow-y-auto pr-1">
            {repaymentNotifications.map(({ loan, customer, daysRemaining, isOverdue, installmentAmt, nextDueDate }) => {
              if (!customer) return null;
              return (
                <div 
                  key={loan.id}
                  className={`p-4 rounded-2xl border flex flex-col justify-between space-y-3 transition-all ${
                    isOverdue 
                      ? 'border-red-100 bg-red-50/20 dark:border-red-950/20 dark:bg-red-950/10' 
                      : 'border-amber-100 bg-amber-50/10 dark:border-amber-950/20 dark:bg-amber-950/5'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex justify-between items-start">
                      <div className="flex items-center space-x-1.5">
                        <span className={`w-2 h-2 rounded-full ${isOverdue ? 'bg-red-500 animate-ping' : 'bg-amber-500 animate-pulse'}`} />
                        <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded ${
                          isOverdue ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        }`}>
                          {isOverdue 
                            ? (settings.language === 'sw' ? 'MUDA UMEISHA' : 'OVERDUE') 
                            : (settings.language === 'sw' ? `${daysRemaining} SIKU ZIMEBAKI` : `${daysRemaining} DAYS LEFT`)}
                        </span>
                      </div>
                      <span className="text-[10px] text-gray-400 font-mono font-bold">ID: {loan.id}</span>
                    </div>

                    <h4 className="font-bold text-sm text-gray-800 dark:text-white leading-tight">
                      {customer.name}
                    </h4>
                    <p className="text-[11px] text-gray-400 dark:text-gray-500 font-medium">
                      Simu: <span className="font-mono text-gray-600 dark:text-gray-400">{customer.phone}</span>
                    </p>

                    <div className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                      {settings.language === 'sw' ? 'Kiasi cha Rejesho:' : 'Repayment Amount:'}{' '}
                      <span className="font-extrabold text-emerald-600 dark:text-emerald-400 font-mono">
                        {formatPrice(installmentAmt)}
                      </span>
                    </div>

                    {isOverdue ? (
                      <div className="text-[11px] text-red-600 dark:text-red-400 font-black flex items-center gap-1 mt-1 bg-red-100/50 dark:bg-red-950/40 p-2 rounded-lg">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{settings.language === 'sw' ? 'Wasiliana na mteja mara moja kufanya marejesho!' : 'Contact customer immediately to complete repayment!'}</span>
                      </div>
                    ) : (
                      <div className="text-[11px] text-gray-400 font-medium mt-1">
                        {settings.language === 'sw' ? 'Tarehe ya mwisho:' : 'Due date:'}{' '}
                        <span className="font-bold text-gray-600 dark:text-gray-400">
                          {nextDueDate ? nextDueDate.toLocaleDateString() : 'N/A'}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="pt-2 border-t border-gray-100 dark:border-slate-800 flex justify-end">
                    <button
                      type="button"
                      onClick={() => handleSendReminderSMS(customer, daysRemaining, isOverdue, installmentAmt)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-black transition-colors flex items-center gap-1.5 ${
                        isOverdue 
                          ? 'bg-red-600 hover:bg-red-700 text-white shadow-sm shadow-red-500/20' 
                          : 'bg-amber-600 hover:bg-amber-700 text-white shadow-sm shadow-amber-500/20'
                      }`}
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{settings.language === 'sw' ? 'Tuma Ujumbe (SMS)' : 'Send SMS Reminder'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      )}

      
      {/* Navigation tabs */}
      <div className="flex flex-wrap bg-gray-100 dark:bg-slate-900/60 p-1.5 rounded-2xl max-w-lg border border-gray-200/50 dark:border-slate-800 no-print">
          <button
              onClick={() => setActiveTab('LIST')}
              className={`flex-1 min-w-[100px] py-2.5 px-3 text-sm font-bold rounded-xl transition-all ${
              activeTab === 'LIST'
                  ? 'bg-white dark:bg-slate-800 text-[#007AFF] shadow-sm'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
          >
              {settings.language === 'sw' ? 'Orodha ya Wateja' : 'Customer List'}
          </button>
          <button
              onClick={() => setActiveTab('PERFORMANCE')}
              className={`flex-1 min-w-[100px] py-2.5 px-3 text-sm font-bold rounded-xl transition-all ${
              activeTab === 'PERFORMANCE'
                  ? 'bg-white dark:bg-slate-800 text-[#007AFF] shadow-sm'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
          >
              {settings.language === 'sw' ? 'Utendaji (Top)' : 'Performance'}
          </button>
          <button
              onClick={() => setActiveTab('COMPLAINTS')}
              className={`flex-1 min-w-[150px] py-2.5 px-3 text-sm font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 ${
              activeTab === 'COMPLAINTS'
                  ? 'bg-white dark:bg-slate-800 text-red-600 shadow-sm'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
          >
              <span>{settings.language === 'sw' ? 'Malalamiko & Maoni' : 'Complaints & Suggestions'}</span>
              {customerComplaints && customerComplaints.length > 0 && (
                  <span className="px-1.5 py-0.5 bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 rounded-full text-[10px] font-black">
                      {customerComplaints.length}
                  </span>
              )}
          </button>
      </div>

      {activeTab === 'LIST' ? (<>
      <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] p-4 flex flex-col xl:flex-row items-center gap-4 border border-gray-100 dark:border-slate-700">
        <div className="relative flex-1 w-full">
            <Search className="absolute left-3 top-2.5 w-5 h-5 text-gray-400" />
            <input 
                type="text" 
                placeholder={settings.language === 'sw' 
                  ? (isMicrofinance ? 'Tafuta wakopaji...' : 'Tafuta wateja...') 
                  : (isMicrofinance ? 'Search borrowers...' : 'Search customers...')} 
                className="w-full pl-10 pr-4 py-2.5 bg-[#E3E3E8] dark:bg-slate-700 border-none rounded-xl text-gray-900 dark:text-white placeholder-gray-500 focus:bg-white dark:focus:bg-slate-600 focus:ring-2 focus:ring-[#007AFF] outline-none transition-all"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
            />
        </div>

        {/* Date Range Filter */}
        {!isMicrofinance && (
          <div className="flex flex-col sm:flex-row items-center space-y-2 sm:space-y-0 sm:space-x-2 w-full xl:w-auto shrink-0">
            {/* Quick Filters */}
            <div className="flex space-x-1 p-1 bg-gray-50 dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-700 overflow-x-auto max-w-full">
              <button
                type="button"
                onClick={() => setQuickRange('YESTERDAY')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  activeQuickRange === 'YESTERDAY'
                    ? 'bg-[#007AFF] text-white shadow-sm'
                    : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-slate-800'
                }`}
              >
                {settings.language === 'sw' ? 'Jana' : 'Yesterday'}
              </button>
              <button
                type="button"
                onClick={() => setQuickRange('TODAY')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  activeQuickRange === 'TODAY'
                    ? 'bg-[#007AFF] text-white shadow-sm'
                    : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-slate-800'
                }`}
              >
                {settings.language === 'sw' ? 'Leo' : 'Today'}
              </button>
              <button
                type="button"
                onClick={() => setQuickRange('WEEK')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  activeQuickRange === 'WEEK'
                    ? 'bg-[#007AFF] text-white shadow-sm'
                    : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-slate-800'
                }`}
              >
                {settings.language === 'sw' ? 'Wiki Hii' : 'This Week'}
              </button>
              <button
                type="button"
                onClick={() => setQuickRange('MONTH')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  activeQuickRange === 'MONTH'
                    ? 'bg-[#007AFF] text-white shadow-sm'
                    : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-slate-800'
                }`}
              >
                {settings.language === 'sw' ? 'Mwezi Huu' : 'This Month'}
              </button>
              <button
                type="button"
                onClick={() => setQuickRange('YEAR')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  activeQuickRange === 'YEAR'
                    ? 'bg-[#007AFF] text-white shadow-sm'
                    : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-slate-800'
                }`}
              >
                {settings.language === 'sw' ? 'Mwaka Huu' : 'This Year'}
              </button>
              <button
                type="button"
                onClick={() => setQuickRange('ALL')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  activeQuickRange === 'ALL' && !startDate && !endDate
                    ? 'bg-[#007AFF] text-white shadow-sm'
                    : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-slate-800'
                }`}
              >
                {settings.language === 'sw' ? 'Zote' : 'All Time'}
              </button>
            </div>

            <div className="flex items-center space-x-1.5 bg-gray-50 dark:bg-slate-900 p-1 rounded-2xl border border-gray-200 dark:border-slate-700 flex-1 sm:flex-initial">
              <div className="flex items-center space-x-1 pl-2.5 text-gray-500 dark:text-gray-400">
                <Calendar className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="text-[11px] font-bold uppercase">{settings.language === 'sw' ? 'Kuanzia:' : 'From:'}</span>
              </div>
              <input 
                type="date" 
                value={startDate} 
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setActiveQuickRange('CUSTOM');
                  setCurrentPage(1);
                }} 
                className="px-2.5 py-1.5 bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-900 dark:text-white outline-none cursor-pointer"
              />
            </div>

            <div className="flex items-center space-x-1.5 bg-gray-50 dark:bg-slate-900 p-1 rounded-2xl border border-gray-200 dark:border-slate-700 flex-1 sm:flex-initial">
              <div className="flex items-center space-x-1 pl-2.5 text-gray-500 dark:text-gray-400">
                <Calendar className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="text-[11px] font-bold uppercase">{settings.language === 'sw' ? 'Hadi:' : 'To:'}</span>
              </div>
              <input 
                type="date" 
                value={endDate} 
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setActiveQuickRange('CUSTOM');
                  setCurrentPage(1);
                }} 
                className="px-2.5 py-1.5 bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold text-gray-900 dark:text-white outline-none cursor-pointer"
              />
            </div>
            
            {(startDate || endDate) && (
              <button
                type="button"
                onClick={() => setQuickRange('ALL')}
                className="px-3 py-2 bg-gray-100 dark:bg-slate-700 hover:bg-gray-200 dark:hover:bg-slate-600 text-gray-700 dark:text-gray-200 rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
                title={settings.language === 'sw' ? 'Rejesha upya' : 'Reset filters'}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{settings.language === 'sw' ? 'Weka Upya' : 'Reset'}</span>
              </button>
            )}
          </div>
        )}

        {/* Paid / Unpaid Filter Tabs */}
        <div className="flex space-x-1.5 p-1 bg-gray-100 dark:bg-slate-900 rounded-xl w-full xl:w-auto shrink-0 border border-gray-150 dark:border-slate-700">
          {[
            { id: 'ALL', label: settings.language === 'sw' ? (isMicrofinance ? 'Zote' : 'Wote') : 'All' },
            { 
              id: 'UNPAID', 
              label: settings.language === 'sw' 
                ? (isMicrofinance ? 'Zisizolipwa (Unpaid)' : 'Wenye Madeni') 
                : (isMicrofinance ? 'Unpaid' : 'With Debt') 
            },
            { 
              id: 'PAID', 
              label: settings.language === 'sw' 
                ? (isMicrofinance ? 'Zilizolipwa (Paid)' : 'Bila Madeni') 
                : (isMicrofinance ? 'Paid Off' : 'No Debt') 
            }
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setBorrowerFilterStatus(tab.id as any)}
              className={`flex-1 xl:flex-none px-3.5 py-1.5 text-xs font-black rounded-lg transition-all ${
                borrowerFilterStatus === tab.id 
                  ? 'bg-[#007AFF] text-white shadow-sm' 
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-950 dark:hover:text-white hover:bg-white/50 dark:hover:bg-slate-800/80'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        
        {/* Pagination Dropdown */}
        <div className="relative group w-full xl:w-auto">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400"><List className="w-4 h-4" /></div>
            <select 
              value={itemsPerPage} 
              onChange={(e) => {
                setItemsPerPage(e.target.value === 'all' ? 'all' : Number(e.target.value));
                setCurrentPage(1);
              }} 
              className="w-full xl:w-auto appearance-none bg-white dark:bg-slate-700 border border-gray-200 dark:border-slate-600 text-gray-900 dark:text-white text-sm font-semibold rounded-xl pl-9 pr-8 py-2.5 outline-none focus:bg-gray-50 dark:focus:bg-slate-600 transition-all cursor-pointer min-w-[130px]"
            >
                <option value={5}>5 {settings.language === 'sw' ? 'vitu' : 'items'}</option>
                <option value={10}>10 {settings.language === 'sw' ? 'vitu' : 'items'}</option>
                <option value={15}>15 {settings.language === 'sw' ? 'vitu' : 'items'}</option>
                <option value={20}>20 {settings.language === 'sw' ? 'vitu' : 'items'}</option>
                <option value={50}>50 {settings.language === 'sw' ? 'vitu' : 'items'}</option>
                <option value="all">{settings.language === 'sw' ? 'Zote (All)' : 'All items'}</option>
            </select>
            <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      </div>

      {displayCustomers.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {displayCustomers.map(customer => (
                <div key={customer.id} className="bg-white dark:bg-slate-800 p-6 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-700 group hover:shadow-lg transition-all relative">
                     {/* Actions (Visible on hover) */}
                    <div className="absolute top-4 right-4 flex space-x-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        {settings.businessType === 'CAR_WASH' && (
                            <button 
                                onClick={() => {
                                    setInitialComplaintCustomerId(customer.id);
                                    setActiveTab('COMPLAINTS');
                                }} 
                                className="p-2 text-gray-400 dark:text-gray-500 hover:text-red-500 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-full transition-colors"
                                title={settings.language === 'sw' ? 'Rekodi Lalamiko / Tukio' : 'Log Complaint / Incident'}
                            >
                                <ShieldAlert className="w-4 h-4" />
                            </button>
                        )}
                        <button onClick={() => openModal(customer)} className="p-2 text-gray-400 dark:text-gray-500 hover:text-[#007AFF] dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-full transition-colors">
                            <Edit className="w-4 h-4" />
                        </button>
                        <button onClick={() => {
                            const title = settings.language === 'sw' ? 'Futa Mteja' : 'Delete Customer';
                            const msg = settings.language === 'sw' 
                                ? `Je, una uhakika unataka kumfuta mteja "${customer.name}"?` 
                                : `Are you sure you want to delete customer "${customer.name}"?`;
                            showConfirm(title, msg, () => {
                                deleteCustomer(customer.id);
                            }, settings.language === 'sw' ? 'Okey' : 'Confirm', settings.language === 'sw' ? 'Ghairi' : 'Cancel');
                        }} className="p-2 text-gray-400 dark:text-gray-500 hover:text-red-500 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-full transition-colors">
                            <Trash2 className="w-4 h-4" />
                        </button>
                    </div>

                    <div className="flex items-center space-x-4 mb-6">
                        <div className="w-16 h-16 bg-gradient-to-br from-blue-100 to-indigo-100 dark:from-blue-900 dark:to-indigo-900 rounded-full flex items-center justify-center text-[#007AFF] dark:text-blue-400 shadow-inner overflow-hidden border border-gray-100 dark:border-slate-700">
                            {customer.passportPhoto ? (
                                <img src={customer.passportPhoto} alt={customer.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                            ) : (
                                <span className="text-2xl font-bold">{customer.name.charAt(0)}</span>
                            )}
                        </div>
                        <div>
                            <h3 className="text-lg font-bold text-gray-900 dark:text-white">{customer.name}</h3>
                            <div className="flex flex-col gap-1 text-gray-500 dark:text-gray-400 text-xs mt-1">
                                {(startDate || endDate) && !isMicrofinance ? (
                                    <>
                                        <div className="flex items-center space-x-1">
                                            <ShoppingBag className="w-3 h-3 text-blue-500" />
                                            <span className="font-semibold text-blue-600 dark:text-blue-400">
                                                {settings.language === 'sw' ? 'Mzunguko (Kipindi Hiki):' : 'Period Spent:'} {formatPrice(customerPerformance[customer.id]?.spent || 0)}
                                            </span>
                                        </div>
                                        <div className="flex items-center space-x-1">
                                            <CheckCircle className="w-3 h-3 text-emerald-500" />
                                            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                                                {settings.language === 'sw' ? 'Mara (Kipindi Hiki):' : 'Period Visits:'} {customerPerformance[customer.id]?.visits || 0}
                                            </span>
                                        </div>
                                    </>
                                ) : (
                                    <>
                                        <div className="flex items-center space-x-1">
                                            <ShoppingBag className="w-3 h-3" />
                                            <span>{formatPrice(customer.totalSpent)} {t('Lifetime Value')}</span>
                                        </div>
                                        {!isMicrofinance && (
                                            <div className="flex items-center space-x-1">
                                                <CheckCircle className="w-3 h-3" />
                                                <span>{settings.language === 'sw' ? 'Mara Zote:' : 'Total Visits:'} {customerPerformance[customer.id]?.visits || 0}</span>
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="space-y-3">
                        <div className="flex items-center space-x-3 text-sm text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-slate-900/50 p-3 rounded-xl">
                            <Mail className="w-4 h-4 text-gray-400 shrink-0" />
                            <span className="truncate">{customer.email || 'No email provided'}</span>
                        </div>
                        <div className="flex items-center space-x-3 text-sm text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-slate-900/50 p-3 rounded-xl">
                            <Phone className="w-4 h-4 text-gray-400 shrink-0" />
                            <span>{customer.phone || 'No phone provided'}</span>
                        </div>

                        {/* Microfinance details summary on card */}
                        {isMicrofinance && (
                        <div className="grid grid-cols-2 gap-2 pt-3 border-t border-gray-100 dark:border-slate-700/60 text-xs">
                            <div>
                                <span className="text-[9px] text-gray-400 dark:text-gray-500 font-bold block uppercase">{settings.language === 'sw' ? 'Kitambulisho (NIDA)' : 'NIDA ID'}</span>
                                <span className="font-black text-gray-700 dark:text-gray-300 font-mono text-[11px]">{customer.nidaNumber || 'N/A'}</span>
                            </div>
                            <div>
                                <span className="text-[9px] text-gray-400 dark:text-gray-500 font-bold block uppercase">{settings.language === 'sw' ? 'Biashara / Kazi' : 'Occupation'}</span>
                                <span className="font-bold text-gray-700 dark:text-gray-300 truncate block text-[11px]">{customer.businessType || 'N/A'}</span>
                            </div>
                            <div>
                                <span className="text-[9px] text-gray-400 dark:text-gray-500 font-bold block uppercase">{settings.language === 'sw' ? 'Kipato' : 'Income'}</span>
                                <span className="font-black text-emerald-600 dark:text-emerald-400 text-[11px]">{customer.monthlyIncome ? formatPrice(customer.monthlyIncome) : 'N/A'}</span>
                            </div>
                            <div>
                                <span className="text-[9px] text-gray-400 dark:text-gray-500 font-bold block uppercase">{settings.language === 'sw' ? 'Eneo / Makazi' : 'Address'}</span>
                                <span className="font-bold text-gray-700 dark:text-gray-300 truncate block text-[11px]" title={customer.residentialAddress}>{customer.residentialAddress || 'N/A'}</span>
                            </div>
                        </div>
                        )}

                        {isMicrofinance && customer.emergencyContactName && (
                            <div className="bg-gray-50 dark:bg-slate-900/30 p-2.5 rounded-xl border border-gray-100 dark:border-slate-800 text-[11px] mt-1">
                                <span className="text-[9px] text-emerald-800 dark:text-emerald-400 font-black uppercase tracking-wider block mb-0.5">{settings.language === 'sw' ? 'Ndugu / Mdhamini' : 'Emergency Contact'}</span>
                                <div className="flex justify-between text-gray-700 dark:text-gray-300 font-bold">
                                    <span className="truncate max-w-[120px]">{customer.emergencyContactName}</span>
                                    {customer.emergencyContactPhone && <span className="font-mono text-gray-500">{customer.emergencyContactPhone}</span>}
                                </div>
                            </div>
                        )}

                        {/* Customer Debts Quick Summary */}
                        {(() => {
                            const { activeDebts, totalOutstanding, paymentHistory } = getCustomerDebtsInfo(customer.id);
                            const hasDebt = totalOutstanding > 0;
                            const hasPayments = paymentHistory.length > 0;

                            return (
                                <div className="mt-4 pt-4 border-t border-gray-100 dark:border-slate-700/60 space-y-3">
                                    {hasDebt ? (
                                        <div className="flex items-center justify-between bg-red-50 dark:bg-red-950/10 px-3 py-2.5 rounded-xl border border-red-100 dark:border-red-900/20">
                                            <div className="flex items-center space-x-2 text-red-700 dark:text-red-400">
                                                <Wallet className="w-4 h-4 shrink-0" />
                                                <div className="text-xs">
                                                    <div className="font-bold uppercase tracking-wider text-[10px]">
                                                        {settings.language === 'sw' ? 'DENI LILILOBAKI' : 'OUTSTANDING DEBT'}
                                                    </div>
                                                    <div className="font-semibold">{formatPrice(totalOutstanding)}</div>
                                                </div>
                                            </div>
                                            <span className="text-[10px] bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-300 font-bold px-2 py-0.5 rounded-full shrink-0">
                                                {activeDebts.length} {settings.language === 'sw' ? 'Madeni' : 'Debts'}
                                            </span>
                                        </div>
                                    ) : hasPayments ? (
                                        <div className="flex items-center justify-between bg-green-50 dark:bg-green-950/10 px-3 py-2.5 rounded-xl border border-green-100 dark:border-green-900/20">
                                            <div className="flex items-center space-x-2 text-green-700 dark:text-green-400">
                                                <CheckCircle className="w-4 h-4 shrink-0" />
                                                <div className="text-xs">
                                                    <div className="font-bold uppercase tracking-wider text-[10px]">
                                                        {settings.language === 'sw' ? 'MREJESHO' : 'DEBT STATUS'}
                                                    </div>
                                                    <div className="font-semibold text-green-600 dark:text-green-400">{settings.language === 'sw' ? 'Halina Deni (Yote Yamelipwa)' : 'Fully Settled'}</div>
                                                </div>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="flex items-center space-x-2 text-gray-400 dark:text-slate-500 px-3 py-2 bg-gray-50/50 dark:bg-slate-900/30 rounded-xl justify-center">
                                            <Wallet className="w-4 h-4 shrink-0" />
                                            <span className="text-xs font-medium">{settings.language === 'sw' ? 'Ukurasa safi (Hana Deni)' : 'No debt records'}</span>
                                        </div>
                                    )}

                                    {/* Action Buttons for Debts & Reminders */}
                                    {(hasDebt || hasPayments) && (
                                        <button
                                            type="button"
                                            onClick={() => openDebtModal(customer)}
                                            className="w-full flex items-center justify-center space-x-1.5 py-2.5 px-3 bg-[#007AFF]/10 hover:bg-[#007AFF]/20 text-[#007AFF] dark:text-blue-400 rounded-xl text-xs font-bold transition-all border border-transparent cursor-pointer"
                                        >
                                            <MessageCircle className="w-4 h-4 shrink-0" />
                                            <span>
                                                {settings.language === 'sw' 
                                                    ? (isMicrofinance ? 'Historia & Vikumbusho vya Deni' : 'Historia ya Madeni & Malipo') 
                                                    : (isMicrofinance ? 'Debt History & Reminders' : 'Debt History & Payments')}
                                            </span>
                                        </button>
                                    )}
                                </div>
                            );
                        })()}
                    </div>
                </div>
            ))}
        </div>
      ) : (
        <div className="text-center py-20 text-gray-400 dark:text-slate-600">
            <Users className="w-16 h-16 mx-auto mb-4 text-gray-200 dark:text-slate-700" />
            <p className="text-lg font-medium">No customers found</p>
        </div>
      )}

      {/* Pagination Footer */}
      {filteredCustomers.length > 0 && (
            <div className="flex flex-col sm:flex-row justify-between items-center gap-3 px-5 py-3.5 border-t border-gray-100 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-2xl no-print mt-6 shadow-xs">
                <span className="text-xs text-gray-500 dark:text-gray-400 font-medium">
                    {settings.language === 'sw'
                        ? `Inaonyesha ${startIndex + 1} hadi ${Math.min(startIndex + (itemsPerPage === 'all' ? filteredCustomers.length : itemsPerPage), filteredCustomers.length)} kati ya ${filteredCustomers.length} wateja`
                        : `Showing ${startIndex + 1} to ${Math.min(startIndex + (itemsPerPage === 'all' ? filteredCustomers.length : itemsPerPage), filteredCustomers.length)} of ${filteredCustomers.length} customers`}
                </span>
                {itemsPerPage !== 'all' && (
                    <div className="flex items-center space-x-2">
                        <button 
                            type="button"
                            onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                            disabled={currentPage === 1}
                            className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-slate-700 disabled:opacity-30 disabled:hover:bg-transparent transition-colors text-gray-600 dark:text-gray-400 cursor-pointer"
                            title={settings.language === 'sw' ? 'Ukurasa uliopita' : 'Previous page'}
                        >
                            <ChevronLeft className="w-4 h-4" />
                        </button>
                        <span className="text-xs font-bold text-gray-700 dark:text-gray-200 bg-gray-50 dark:bg-slate-700 px-3 py-1 rounded-lg border border-gray-200 dark:border-slate-600 shadow-xs">
                            {settings.language === 'sw' ? `Ukurasa ${currentPage} wa ${totalPages}` : `Page ${currentPage} of ${totalPages}`}
                        </span>
                        <button 
                            type="button"
                            onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                            disabled={currentPage === totalPages}
                            className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-slate-700 disabled:opacity-30 disabled:hover:bg-transparent transition-colors text-gray-600 dark:text-gray-400 cursor-pointer"
                            title={settings.language === 'sw' ? 'Ukurasa unaofuata' : 'Next page'}
                        >
                            <ChevronRight className="w-4 h-4" />
                        </button>
                    </div>
                )}
            </div>
      )}

      </>) : activeTab === 'PERFORMANCE' ? (
        <CustomerPerformance customers={customers} sales={sales} formatPrice={formatPrice} sendBulkSMS={sendBulkSMS} settings={settings} />
      ) : (
        <CustomerComplaints
          initialCustomerId={initialComplaintCustomerId || undefined}
          onClearInitialCustomer={() => setInitialComplaintCustomerId(null)}
        />
      )}
      {/* Add/Edit Modal */}
      {isModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-md p-4">
              <div className="bg-white dark:bg-slate-900 rounded-[2rem] w-full max-w-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
                  <div className="p-6 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center bg-gray-50/50 dark:bg-slate-800/50 shrink-0">
                      <div>
                          <h2 className="text-xl font-black text-gray-900 dark:text-white">
                              {editingCustomer 
                                  ? (settings.language === 'sw' 
                                     ? (isMicrofinance ? 'Hariri Wasifu wa Mkopaji' : 'Hariri Wasifu wa Mteja') 
                                     : (isMicrofinance ? 'Edit Borrower Profile' : 'Edit Customer Profile')) 
                                  : (settings.language === 'sw' 
                                     ? (isMicrofinance ? 'Sajili Mkopaji Mpya' : 'Sajili Mteja Mpya') 
                                     : (isMicrofinance ? 'Add New Microfinance Borrower' : 'Add New Customer'))}
                          </h2>
                          <p className="text-xs text-gray-400 font-semibold mt-0.5">
                              {settings.language === 'sw' 
                                ? (isMicrofinance ? 'Sanidi wasifu kamili wa mkopo na maelezo ya mdhamini.' : 'Sanidi maelezo ya mawasiliano na taarifa za mteja.') 
                                : (isMicrofinance ? 'Configure complete borrower credit profile and next of kin information.' : 'Configure customer contact details and information.')}
                          </p>
                      </div>
                      <button onClick={() => setIsModalOpen(false)} className="w-8 h-8 flex items-center justify-center bg-white dark:bg-slate-800 rounded-full text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white shadow-sm"><X className="w-5 h-5"/></button>
                  </div>
                  
                  <form onSubmit={handleSave} className="p-6 space-y-6 overflow-y-auto">
                      {/* Section 1: Msingi & Utambulisho */}
                      <div className="bg-gray-50 dark:bg-slate-800/50 p-4 rounded-2xl border border-gray-100 dark:border-slate-800 space-y-4">
                          <h4 className="text-xs font-black text-emerald-800 dark:text-emerald-400 uppercase tracking-wider border-b border-gray-200 dark:border-slate-800 pb-1.5 flex items-center gap-1.5">
                               <User className="w-3.5 h-3.5" />
                               {settings.language === 'sw' 
                                 ? (isMicrofinance ? '1. Taarifa Binafsi & Kitambulisho' : '1. Taarifa za Mteja') 
                                 : (isMicrofinance ? '1. Personal Details & Identification' : '1. Customer Information')}
                          </h4>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              {isMicrofinance && (
                              <div className="md:col-span-2 flex flex-col sm:flex-row items-center gap-4 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-gray-150 dark:border-slate-800 shadow-sm">
                                  <div className="relative w-24 h-24 bg-gray-100 dark:bg-slate-850 rounded-xl overflow-hidden border border-gray-250 dark:border-slate-700 flex items-center justify-center shrink-0 shadow-inner">
                                      {formData.passportPhoto ? (
                                          <img src={formData.passportPhoto} alt="Passport preview" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                                      ) : (
                                          <User className="w-10 h-10 text-gray-400" />
                                      )}
                                      {formData.passportPhoto && (
                                          <button 
                                              type="button" 
                                              onClick={() => setFormData({...formData, passportPhoto: undefined})}
                                              className="absolute top-1 right-1 bg-red-500 hover:bg-red-600 text-white rounded-full p-1 shadow-md transition-colors"
                                          >
                                              <X className="w-3.5 h-3.5" />
                                          </button>
                                      )}
                                  </div>
                                  <div className="flex-1 text-center sm:text-left space-y-2">
                                      <h5 className="font-bold text-gray-800 dark:text-white text-sm">
                                          {settings.language === 'sw' ? 'Picha ya Passport (Passport Size)' : 'Passport Size Photo'}
                                      </h5>
                                      <p className="text-xs text-gray-400 dark:text-gray-500 font-medium">
                                          {settings.language === 'sw' ? 'Pakia picha ya mkopaji kwa ajili ya utambulisho. Muundo: JPG, PNG (Max 5MB).' : 'Upload borrower passport photo for verification. Format: JPG, PNG (Max 5MB).'}
                                      </p>
                                      <div className="flex flex-wrap gap-2 justify-center sm:justify-start">
                                          <label className="cursor-pointer px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5 shadow-sm">
                                              <Plus className="w-3.5 h-3.5" />
                                              {settings.language === 'sw' ? 'Chagua Picha' : 'Choose Photo'}
                                              <input type="file" accept="image/*" className="hidden" onChange={handlePhotoUpload} />
                                          </label>
                                          <button
                                              type="button"
                                              onClick={() => {
                                                  const rando = Math.floor(Math.random() * 70);
                                                  setFormData({...formData, passportPhoto: `https://i.pravatar.cc/150?img=${rando}`});
                                              }}
                                              className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-750 text-gray-700 dark:text-gray-300 text-xs font-bold rounded-lg transition-colors"
                                          >
                                              {settings.language === 'sw' ? 'Tumia Picha ya Mfano' : 'Use Demo Photo'}
                                          </button>
                                      </div>
                                  </div>
                              </div>
                              )}

                              <div>
                                  <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">{t('Full Name')} <span className="text-red-500">*</span></label>
                                  <input type="text" required className="w-full px-4 py-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white text-sm" value={formData.name || ''} onChange={e => setFormData({...formData, name: e.target.value})} />
                              </div>
                              
                              <div>
                                  <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">{t('Phone Number')} <span className="text-red-500">*</span></label>
                                  <input type="tel" required className="w-full px-4 py-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white text-sm" value={formData.phone || ''} onChange={e => setFormData({...formData, phone: e.target.value})} />
                              </div>

                              <div className={isMicrofinance ? "" : "md:col-span-2"}>
                                  <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">{t('Email Address')}</label>
                                  <input type="email" className="w-full px-4 py-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white text-sm" value={formData.email || ''} onChange={e => setFormData({...formData, email: e.target.value})} />
                              </div>

                              {isMicrofinance && (
                              <div className="grid grid-cols-2 gap-3">
                                  <div>
                                      <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">{settings.language === 'sw' ? 'Jinsia' : 'Gender'}</label>
                                      <select 
                                          className="w-full px-3 py-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white text-sm font-bold"
                                          value={formData.gender || 'MALE'}
                                          onChange={e => setFormData({...formData, gender: e.target.value as any})}
                                      >
                                          <option value="MALE">{settings.language === 'sw' ? 'Kiume' : 'Male'}</option>
                                          <option value="FEMALE">{settings.language === 'sw' ? 'Kike' : 'Female'}</option>
                                          <option value="OTHER">{settings.language === 'sw' ? 'Nyingine' : 'Other'}</option>
                                      </select>
                                  </div>
                                  <div>
                                      <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">{settings.language === 'sw' ? 'Namba ya NIDA' : 'NIDA / ID'}</label>
                                      <input type="text" className="w-full px-4 py-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white text-sm font-semibold" placeholder="199XXXXXXXXXXXXX" value={formData.nidaNumber || ''} onChange={e => setFormData({...formData, nidaNumber: e.target.value})} />
                                  </div>
                              </div>
                              )}
                          </div>
                      </div>

                      {/* Section 2: Uchumi, Kipato na Makazi */}
                      {isMicrofinance && (
                      <div className="bg-gray-50 dark:bg-slate-800/50 p-4 rounded-2xl border border-gray-100 dark:border-slate-800 space-y-4">
                          <h4 className="text-xs font-black text-emerald-800 dark:text-emerald-400 uppercase tracking-wider border-b border-gray-200 dark:border-slate-800 pb-1.5 flex items-center gap-1.5">
                              <Landmark className="w-3.5 h-3.5" />
                              {settings.language === 'sw' ? '2. Kipato, Kazi & Makazi' : '2. Income, Business & Residence'}
                          </h4>
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                              <div>
                                  <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">{settings.language === 'sw' ? 'Aina ya Biashara/Kazi' : 'Business/Occupation'}</label>
                                  <input type="text" className="w-full px-4 py-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white text-sm" placeholder="e.g. Duka la Nguo, Kilimo..." value={formData.businessType || ''} onChange={e => setFormData({...formData, businessType: e.target.value})} />
                              </div>
                              
                              <div>
                                  <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">{settings.language === 'sw' ? 'Kipato cha Mwezi' : 'Monthly Income'}</label>
                                  <input type="number" className="w-full px-4 py-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-emerald-700 dark:text-emerald-400 text-sm font-extrabold" placeholder="TSh" value={formData.monthlyIncome || ''} onChange={e => setFormData({...formData, monthlyIncome: e.target.value ? parseFloat(e.target.value) : undefined})} />
                              </div>

                              <div>
                                  <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">{settings.language === 'sw' ? 'Eneo la Makazi / Ofisi' : 'Address'}</label>
                                  <input type="text" className="w-full px-4 py-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white text-sm" placeholder="Tegeta, Dar es Salaam" value={formData.residentialAddress || ''} onChange={e => setFormData({...formData, residentialAddress: e.target.value})} />
                              </div>
                          </div>
                      </div>
                      )}

                      {/* Section 3: Mdhamini / Next of Kin */}
                      {isMicrofinance && (
                      <div className="bg-gray-50 dark:bg-slate-800/50 p-4 rounded-2xl border border-gray-100 dark:border-slate-800 space-y-4">
                          <h4 className="text-xs font-black text-emerald-800 dark:text-emerald-400 uppercase tracking-wider border-b border-gray-200 dark:border-slate-800 pb-1.5 flex items-center gap-1.5">
                              <ShieldAlert className="w-3.5 h-3.5" />
                              {settings.language === 'sw' ? '3. Mwasiliani wa Dharura / Next of Kin' : '3. Emergency Contact / Next of Kin'}
                          </h4>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div>
                                  <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">{settings.language === 'sw' ? 'Jina la Ndugu / Mdhamini' : 'Contact Person Full Name'}</label>
                                  <input type="text" className="w-full px-4 py-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white text-sm" placeholder="e.g. John Doe (Brother)" value={formData.emergencyContactName || ''} onChange={e => setFormData({...formData, emergencyContactName: e.target.value})} />
                              </div>
                              
                              <div>
                                  <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">{settings.language === 'sw' ? 'Simu ya Mdhamini' : 'Contact Person Phone'}</label>
                                  <input type="tel" className="w-full px-4 py-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white text-sm" placeholder="07XXXXXXXX" value={formData.emergencyContactPhone || ''} onChange={e => setFormData({...formData, emergencyContactPhone: e.target.value})} />
                              </div>
                          </div>
                      </div>
                      )}

                      <div className="flex justify-end pt-4 border-t border-gray-100 dark:border-slate-800 shrink-0">
                          <button type="button" onClick={() => setIsModalOpen(false)} className="px-6 py-3 text-gray-600 dark:text-gray-400 font-bold hover:bg-gray-50 dark:hover:bg-slate-800 rounded-xl mr-2 text-sm">{t('Cancel')}</button>
                          <button type="submit" className="px-8 py-3 bg-[#007AFF] hover:bg-blue-600 text-white font-bold rounded-xl shadow-lg shadow-blue-500/30 text-sm">
                              {editingCustomer 
                                ? (settings.language === 'sw' ? 'Hifadhi Wasifu' : 'Save Changes') 
                                : (settings.language === 'sw' 
                                   ? (isMicrofinance ? 'Sajili Mkopaji' : 'Sajili Mteja') 
                                   : (isMicrofinance ? 'Create Borrower' : 'Create Customer'))}
                          </button>
                      </div>
                  </form>
              </div>
          </div>
      )}

      {/* Bulk Message Modal */}
      {isMessageModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-md p-4">
              <div className="bg-white dark:bg-slate-900 rounded-[2rem] w-full max-w-lg shadow-2xl overflow-hidden flex flex-col">
                  <div className="p-6 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center bg-gray-50/50 dark:bg-slate-800/50">
                      <div className="flex items-center space-x-2">
                          <MessageCircle className="w-5 h-5 text-[#007AFF]" />
                          <h2 className="text-xl font-bold text-gray-900 dark:text-white">{t('Bulk Message')}</h2>
                      </div>
                      <button onClick={() => setIsMessageModalOpen(false)} className="w-8 h-8 flex items-center justify-center bg-white dark:bg-slate-800 rounded-full text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white shadow-sm"><X className="w-5 h-5"/></button>
                  </div>
                  
                  <div className="p-6 space-y-4">
                      <div className="bg-blue-50 dark:bg-blue-900/20 p-4 rounded-xl text-blue-800 dark:text-blue-300 text-sm border border-blue-100 dark:border-blue-900/30">
                           {settings.language === 'sw' 
                             ? `Inatuma kwa ${isMicrofinance ? 'wakopaji' : 'wateja'} ${filteredCustomers.length} kulingana na vichujio vya sasa.` 
                             : `Sending to ${filteredCustomers.length} ${isMicrofinance ? 'borrowers' : 'customers'} based on current filters.`}
                      </div>

                      {/* Bulk SMS Templates */}
                      <div>
                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">
                              {settings.language === 'sw' 
                                ? (isMicrofinance ? 'Miolezo ya Haraka (Microfinance Templates)' : 'Miolezo ya Haraka (Templates)') 
                                : 'Quick Templates'}
                          </label>
                          <div className="flex flex-wrap gap-2 mb-1">
                              {((settings.language === 'sw' ? (
                                isMicrofinance ? [
                                  {
                                      title: 'Kikumbusho cha Marejesho',
                                      text: `Ndugu Mteja wa ${settings.storeName || 'Nexus Microfinance'},\nTunakukumbusha kuwa marejesho ya mikopo yako yanapaswa kufanyika kwa wakati kulingana na mkataba wako iti kuepuka faini au hatua za kisheria. Tafadhali wasiliana na afisa mikopo wako kwa maelezo zaidi.\n\nAhsante kwa uaminifu wako!`
                                  },
                                  {
                                      title: 'Onyo la Kuchelewa (Overdue)',
                                      text: `Ndugu Mteja,\nMarejesho ya mkopo wako yamechelewa. Tafadhali fanya malipo haraka iwezekanavyo iti kuepuka faini za ziada na kuathiri alama yako ya mkopo. Wasiliana nasi mara moja kutatua hili.`
                                  },
                                  {
                                      title: 'Ofa ya Mkopo Mpya',
                                      text: `Habari njema! Wasifu wako wa uaminifu unakuhitimu kupata mkopo mpya wenye riba nafuu na masharti rahisi kutoka ${settings.storeName || 'Nexus Microfinance'}. Tembelea ofisi yetu leo au wasiliana nasi!`
                                  }
                                ] : [
                                  {
                                      title: 'Shukrani & Uaminifu',
                                      text: `Ndugu Mteja wa ${settings.storeName || 'Nexus POS'},\nTunapenda kukushukuru kwa kuendelea kufanya manunuzi katika duka letu. Tunajivunia kuwa na wewe kama mteja wetu wa thamani sana!\n\nKaribu tena!`
                                  },
                                  {
                                      title: 'Kikumbusho cha Deni',
                                      text: `Habari Ndugu Mteja,\nTunakukumbusha kwa kirafiki kuhusu salio lako la deni linalosubiri kulipwa kutoka ${settings.storeName || 'Nexus POS'}. Tafadhali fanya malipo yako pindi upatapo ujumbe huu. Ahsante sana!`
                                  },
                                  {
                                      title: 'Ofa & Bidhaa Mpya',
                                      text: `Habari Ndugu Mteja,\nKuna mzigo mpya wa bidhaa umewasili leo hapa ${settings.storeName || 'Nexus POS'}! Tembelea duka letu ujionee ofa kabambe na punguzo kubwa kwa ajili yako tu leo!`
                                  }
                                ]
                              ) : (
                                isMicrofinance ? [
                                  {
                                      title: 'Repayment Reminder',
                                      text: `Dear Valued Borrower of ${settings.storeName || 'Nexus Microfinance'},\nThis is a friendly reminder to make your scheduled loan repayments on time as per your contract to avoid any penalty fees or legal actions. Contact your loan officer for any inquiries.\n\nThank you for your cooperation!`
                                  },
                                  {
                                      title: 'Late Payment Alert',
                                      text: `Dear Customer,\nYour scheduled loan repayment is now past due. Please complete your payment immediately to avoid additional late fees and impact on your credit score. Contact us today.`
                                  },
                                  {
                                      title: 'New Loan Offer',
                                      text: `Great news! Your excellent repayment track record qualifies you for a pre-approved top-up loan with friendly rates at ${settings.storeName || 'Nexus Microfinance'}. Visit our branch or contact your agent today!`
                                  }
                                ] : [
                                  {
                                      title: 'Appreciation Alert',
                                      text: `Dear Valued Customer of ${settings.storeName || 'Nexus Store'},\nWe want to express our sincere gratitude for your loyalty and shopping with us. We are proud to have you as part of our family!\n\nWelcome back again soon!`
                                  },
                                  {
                                      title: 'Outstanding Debt Alert',
                                      text: `Dear Valued Customer,\nThis is a friendly reminder regarding your outstanding invoice balance with ${settings.storeName || 'Nexus Store'}. Please make a payment to clear your balance at your earliest convenience. Thank you!`
                                  },
                                  {
                                      title: 'Special Promotion',
                                      text: `Hello Valued Customer,\nWe have fresh stock and new arrivals at ${settings.storeName || 'Nexus Store'} today! Drop by to experience exciting offers and exclusive discounts tailored for you today!`
                                  }
                                ]
                              ))).map((tpl, idx) => (
                                  <button
                                      key={idx}
                                      onClick={() => setSmsMessage(tpl.text)}
                                      className="px-3 py-1.5 bg-gray-100 hover:bg-emerald-50 hover:text-emerald-700 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-300 rounded-lg text-xs font-bold transition-all border border-gray-200/50 dark:border-slate-700/50"
                                      type="button"
                                  >
                                      {tpl.title}
                                  </button>
                              ))}
                          </div>
                      </div>
                      
                      <div>
                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">
                              {settings.language === 'sw' ? 'Maudhui ya Ujumbe' : 'Message Content'}
                          </label>
                          <textarea 
                            rows={4}
                            className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none resize-none text-gray-900 dark:text-white font-medium text-sm" 
                            value={smsMessage} 
                            onChange={e => setSmsMessage(e.target.value)}
                            placeholder={settings.language === 'sw' ? 'Andika ujumbe wako hapa...' : 'Type your message here...'}
                          ></textarea>
                          <p className="text-right text-xs text-gray-400 dark:text-gray-500 mt-1">{smsMessage.length} characters</p>
                      </div>
 
                      <div className="flex justify-end pt-4">
                          <button onClick={handleBulkSMS} className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-lg transition-colors">
                              {settings.language === 'sw' ? 'Tuma Ujumbe (SMS Broadcast)' : 'Send SMS Broadcast'}
                          </button>
                      </div>
                  </div>
              </div>
          </div>
      )}

      {/* Debt Details, Payments & Reminders Modal */}
      {isDebtModalOpen && selectedCustomerForDebt && (() => {
          const { activeDebts, resolvedDebts, totalOutstanding, paymentHistory } = getCustomerDebtsInfo(selectedCustomerForDebt.id);
          const lang = settings.language;
          const isSw = lang === 'sw';

          // Formatting helper
          const getWhatsAppUrl = (phone: string, text: string) => {
              const cleanedPhone = phone.replace(/[^0-9]/g, '');
              return `https://api.whatsapp.com/send?phone=${cleanedPhone}&text=${encodeURIComponent(text)}`;
          };

          const getSmsUrl = (phone: string, text: string) => {
              return `sms:${phone}?body=${encodeURIComponent(text)}`;
          };

          const getEmailUrl = (email: string, text: string) => {
              const subject = isSw ? 'Kikumbusho cha Malipo ya Deni' : 'Debt Payment Reminder';
              return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
          };

          return (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-md p-4 overflow-y-auto">
                  <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col my-8 max-h-[85vh] border border-gray-100 dark:border-slate-800">
                      {/* Header */}
                      <div className="p-6 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center bg-gray-50/50 dark:bg-slate-800/50 shrink-0">
                          <div className="flex items-center space-x-3">
                              <div className="w-12 h-12 bg-red-50 dark:bg-red-950/20 rounded-full flex items-center justify-center text-red-500 shrink-0">
                                  <Wallet className="w-6 h-6" />
                              </div>
                              <div>
                                  <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                                      {isSw ? `Madeni & Historia: ${selectedCustomerForDebt.name}` : `Debts & History: ${selectedCustomerForDebt.name}`}
                                  </h2>
                                  <p className="text-xs text-gray-500 dark:text-gray-400">
                                      {selectedCustomerForDebt.phone} • {selectedCustomerForDebt.email || (isSw ? 'Barua pepe haipo' : 'No email')}
                                  </p>
                              </div>
                          </div>
                          <button 
                              onClick={() => {
                                  setIsDebtModalOpen(false);
                                  setSelectedCustomerForDebt(null);
                                  setQuickPayingSale(null);
                              }} 
                              className="w-8 h-8 flex items-center justify-center bg-white dark:bg-slate-800 rounded-full text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white shadow-sm border border-gray-150 dark:border-slate-700/60 transition-colors"
                          >
                              <X className="w-5 h-5"/>
                          </button>
                      </div>

                      {/* Content Scroll Area */}
                      <div className="p-6 overflow-y-auto space-y-6 flex-1">
                          {/* Borrower Profile Details Card (Toggleable) */}
                          {isMicrofinance && (
                          <div className="bg-gray-50 dark:bg-slate-800/40 p-4 rounded-2xl border border-gray-100 dark:border-slate-800/80">
                              <div className="flex justify-between items-center">
                                  <div className="flex items-center space-x-2">
                                      <div className="w-8 h-8 bg-purple-50 dark:bg-purple-950/20 text-purple-600 rounded-full flex items-center justify-center">
                                          <User className="w-4 h-4" />
                                      </div>
                                      <span className="text-xs font-black text-gray-750 dark:text-gray-300 uppercase tracking-wider">
                                          {isSw ? 'Taarifa Kamili za Mkopaji' : 'Complete Borrower Details'}
                                      </span>
                                  </div>
                                  <button 
                                      onClick={() => setShowDetailedBorrowerInfo(!showDetailedBorrowerInfo)}
                                      className="px-3 py-1 bg-white dark:bg-slate-800 hover:bg-gray-100 dark:hover:bg-slate-700 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-bold transition-all flex items-center gap-1 text-[#007AFF] dark:text-blue-400 cursor-pointer"
                                      type="button"
                                  >
                                      <span>{showDetailedBorrowerInfo ? (isSw ? 'Ficha' : 'Onyesha') : (isSw ? 'Onyesha' : 'Show')}</span>
                                      <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-250 ${showDetailedBorrowerInfo ? 'rotate-180' : ''}`} />
                                  </button>
                              </div>

                              {showDetailedBorrowerInfo && (
                                  <div className="mt-4 pt-4 border-t border-gray-150 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-semibold text-gray-650 dark:text-gray-300 font-sans">
                                       <div className="space-y-1">
                                           <span className="text-[10px] text-gray-400 uppercase block">{isSw ? 'Kitambulisho (NIDA)' : 'NIDA ID'}</span>
                                           <span className="font-mono font-black text-gray-800 dark:text-white text-[13px]">{selectedCustomerForDebt.nidaNumber || 'N/A'}</span>
                                       </div>
                                       <div className="space-y-1">
                                           <span className="text-[10px] text-gray-400 uppercase block">{isSw ? 'Kazi / Biashara' : 'Occupation'}</span>
                                           <span className="text-gray-800 dark:text-white font-bold">{selectedCustomerForDebt.businessType || 'N/A'}</span>
                                       </div>
                                       <div className="space-y-1">
                                           <span className="text-[10px] text-gray-400 uppercase block">{isSw ? 'Kipato cha Mwezi' : 'Monthly Income'}</span>
                                           <span className="text-emerald-600 dark:text-emerald-400 font-black">{selectedCustomerForDebt.monthlyIncome ? formatPrice(selectedCustomerForDebt.monthlyIncome) : 'N/A'}</span>
                                       </div>
                                       <div className="space-y-1">
                                           <span className="text-[10px] text-gray-400 uppercase block">{isSw ? 'Jinsia' : 'Gender'}</span>
                                           <span className="text-gray-800 dark:text-white font-bold">
                                               {selectedCustomerForDebt.gender === 'MALE' ? (isSw ? 'Kiume' : 'Male') : 
                                                selectedCustomerForDebt.gender === 'FEMALE' ? (isSw ? 'Kike' : 'Female') : 
                                                (selectedCustomerForDebt.gender || 'N/A')}
                                           </span>
                                       </div>
                                       <div className="col-span-1 sm:col-span-2 space-y-1">
                                           <span className="text-[10px] text-gray-400 uppercase block">{isSw ? 'Eneo la Makazi' : 'Residence Address'}</span>
                                           <span className="text-gray-800 dark:text-white font-bold">{selectedCustomerForDebt.residentialAddress || 'N/A'}</span>
                                        </div>
                                       {selectedCustomerForDebt.emergencyContactName && (
                                           <div className="col-span-1 sm:col-span-2 p-3 bg-white dark:bg-slate-900 rounded-xl border border-gray-150 dark:border-slate-800 space-y-2">
                                               <span className="text-[10px] text-emerald-800 dark:text-emerald-400 font-black uppercase tracking-wider block">{isSw ? 'Mwasiliani wa Dharura (Next of Kin)' : 'Emergency Contact'}</span>
                                               <div className="grid grid-cols-2 gap-2 text-xs">
                                                   <div>
                                                       <span className="text-[9px] text-gray-400 uppercase block">{isSw ? 'Jina la Ndugu' : 'Name'}</span>
                                                       <span className="font-bold text-gray-800 dark:text-white">{selectedCustomerForDebt.emergencyContactName}</span>
                                                   </div>
                                                   <div>
                                                       <span className="text-[9px] text-gray-400 uppercase block">{isSw ? 'Namba ya Simu' : 'Phone'}</span>
                                                       <span className="font-bold text-gray-800 dark:text-white">{selectedCustomerForDebt.emergencyContactPhone || 'N/A'}</span>
                                                   </div>
                                               </div>
                                           </div>
                                       )}
                                  </div>
                              )}
                          </div>
                          )}

                          {/* Top Debt Metric Cards */}
                          <div className="grid grid-cols-2 gap-4">
                              <div className="p-4 bg-red-50/50 dark:bg-red-950/10 rounded-2xl border border-red-100 dark:border-red-900/10">
                                  <p className="text-[10px] font-bold text-red-700 dark:text-red-400 uppercase tracking-wider">
                                      {isSw ? 'Deni Linalodaiwa' : 'Total Outstanding'}
                                  </p>
                                  <p className="text-xl font-extrabold text-red-800 dark:text-red-400 mt-1">
                                      {formatPrice(totalOutstanding)}
                                  </p>
                              </div>
                              
                              <div className="p-4 bg-blue-50/30 dark:bg-blue-950/10 rounded-2xl border border-blue-100 dark:border-blue-900/10">
                                  <p className="text-[10px] font-bold text-blue-700 dark:text-blue-400 uppercase tracking-wider">
                                      {isSw ? 'Ankara zenye Deni' : 'Debt Bills'}
                                  </p>
                                  <p className="text-xl font-extrabold text-blue-800 dark:text-blue-400 mt-1">
                                      {activeDebts.length} {isSw ? 'Zinasubiri' : 'Pending'}
                                  </p>
                              </div>
                          </div>

                          {/* Quick Payment Input Box (Only when a sale is selected to pay) */}
                          {quickPayingSale && (
                              <div className="bg-[#E3E3E8]/40 dark:bg-slate-800 p-5 rounded-2xl border border-gray-200 dark:border-slate-700 shadow-inner">
                                  <div className="flex justify-between items-center mb-4">
                                      <div>
                                          <h4 className="text-sm font-bold text-gray-800 dark:text-white">
                                              {isSw ? `Sajili malipo kwa Ankara #${quickPayingSale.id}` : `Register repayment for Invoice #${quickPayingSale.id}`}
                                          </h4>
                                          <p className="text-xs text-gray-500 mt-0.5">
                                              {isSw ? 'Baki la deni:' : 'Remaining balance:'} <span className="font-bold text-red-600 dark:text-red-400">{formatPrice(quickPayingSale.totalAmount - (quickPayingSale.amountPaidSoFar || 0))}</span>
                                          </p>
                                      </div>
                                      <button 
                                          onClick={() => setQuickPayingSale(null)} 
                                          className="text-gray-400 hover:text-gray-650 dark:hover:text-white text-xs font-semibold px-2? py-1 bg-white dark:bg-slate-750 px-2.5 py-1 rounded-lg shadow-sm border border-gray-150 cursor-pointer"
                                      >
                                          {isSw ? 'Funga' : 'Cancel'}
                                      </button>
                                  </div>

                                  <form onSubmit={handleRecordQuickPayment} className="space-y-4">
                                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                          <div>
                                              <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1.5">{isSw ? 'Kiasi cha Kulipa' : 'Repayment Amount'}</label>
                                              <input 
                                                  type="number" 
                                                  step="any"
                                                  required
                                                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-xl text-sm focus:ring-1 focus:ring-blue-500 outline-none text-gray-900 dark:text-white font-bold"
                                                  placeholder="E.g. 5000"
                                                  value={quickPaymentAmount}
                                                  onChange={e => setQuickPaymentAmount(e.target.value)}
                                              />
                                          </div>

                                          <div>
                                              <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1.5">{isSw ? 'Njia ya Malipo' : 'Payment Method'}</label>
                                              <select 
                                                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-xl text-sm focus:ring-1 focus:ring-blue-500 outline-none text-gray-950 dark:text-white font-medium"
                                                  value={quickPayMethod}
                                                  onChange={e => setQuickPayMethod(e.target.value as PaymentMethod)}
                                              >
                                                  <option value={PaymentMethod.CASH}>{isSw ? 'Pesa Taslimu (Cash)' : 'Cash'}</option>
                                                  <option value={PaymentMethod.MOBILE}>{isSw ? 'Pesa ya Mitandao' : 'Mobile Money'}</option>
                                                  <option value={PaymentMethod.CARD}>{isSw ? 'Kadi (Card)' : 'Card'}</option>
                                              </select>
                                          </div>
                                      </div>

                                      {quickPayMethod === PaymentMethod.MOBILE && (
                                          <div className="bg-gray-50 dark:bg-slate-900/50 p-3 rounded-xl border border-gray-150 dark:border-slate-850 space-y-2">
                                              <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">{isSw ? 'Chagua Mtandao wa Malipo' : 'Select Mobile Network'}</label>
                                              <div className="flex flex-wrap gap-2">
                                                  {(settings.mobilePaymentChannels || ['Mpesa', 'Tigopesa', 'Halopesa', 'AirtelMoney']).map(channel => (
                                                      <button
                                                          key={channel}
                                                          type="button"
                                                          onClick={() => setQuickPayChannel(channel)}
                                                          className={`px-3 py-1.5 text-xs font-bold rounded-lg border transition-all ${quickPayChannel === channel ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white dark:bg-slate-900 border-gray-200 dark:border-slate-800 text-gray-700 dark:text-gray-300'}`}
                                                      >
                                                          {channel}
                                                      </button>
                                                  ))}
                                              </div>
                                          </div>
                                      )}

                                      {quickPayMethod === PaymentMethod.CARD && (
                                          <div className="bg-gray-50 dark:bg-slate-900/50 p-3 rounded-xl border border-gray-150 dark:border-slate-850 space-y-2">
                                              <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">{isSw ? 'Chagua Benki ya Kadi' : 'Select Card Provider'}</label>
                                              <div className="flex flex-wrap gap-2">
                                                  {(settings.cardPaymentProviders || ['NMB', 'CRDB', 'NBC']).map(provider => (
                                                      <button
                                                          key={provider}
                                                          type="button"
                                                          onClick={() => setQuickPayChannel(provider)}
                                                          className={`px-3 py-1.5 text-xs font-bold rounded-lg border transition-all ${quickPayChannel === provider ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white dark:bg-slate-900 border-gray-200 dark:border-slate-800 text-gray-700 dark:text-gray-300'}`}
                                                      >
                                                          {provider}
                                                      </button>
                                                  ))}
                                              </div>
                                          </div>
                                      )}

                                      <button 
                                          type="submit" 
                                          className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs shadow-lg transition-transform hover:scale-[1.01] cursor-pointer"
                                      >
                                          {isSw ? 'Hifadhi Malipo' : 'Record Repayment'}
                                      </button>
                                  </form>
                              </div>
                          )}

                          {/* Outstanding Invoices Section */}
                          <div>
                              <h3 className="text-sm font-bold text-gray-900 dark:text-white uppercase tracking-wider mb-3 flex items-center space-x-2">
                                  <FileText className="w-4 h-4 text-gray-400" />
                                  <span>{isSw ? 'Bili zenye Deni (Active Debts)' : 'Outstanding Debts'}</span>
                              </h3>
                              
                              {activeDebts.length > 0 ? (
                                  <div className="space-y-3">
                                      {activeDebts.map(sale => {
                                          const remaining = sale.totalAmount - (sale.amountPaidSoFar || 0);
                                          const loanStatus = getLoanStatus(sale);
                                          return (
                                              <div key={sale.id} className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-gray-100 dark:border-slate-800 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                                                  <div className="flex-1 w-full">
                                                      <div className="flex items-center space-x-2 mb-1">
                                                          <span className="text-xs font-bold font-mono text-gray-900 dark:text-white">#{sale.id}</span>
                                                          <span className="text-[10px] bg-red-100 text-red-800 px-2 py-0.5 rounded font-semibold dark:bg-red-950/40 dark:text-red-400">
                                                              {isSw ? 'DENI ACTIVE' : 'UNPAID DEBT'}
                                                          </span>
                                                      </div>
                                                      <div className="flex flex-wrap items-center gap-y-1 gap-x-4 text-xs text-gray-500">
                                                          <div className="flex items-center space-x-1">
                                                              <Calendar className="w-3.5 h-3.5" />
                                                              <span>{new Date(sale.date).toLocaleDateString()} {new Date(sale.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                                          </div>
                                                          {isMicrofinance ? (
                                                              <div className="flex items-center space-x-1 bg-gray-100 dark:bg-slate-700/60 px-2 py-0.5 rounded-full text-[10px] font-bold text-gray-700 dark:text-gray-300">
                                                                  <User className="w-3 h-3 text-emerald-500" />
                                                                  <span>{isSw ? `Afisa Mikopo: ${sale.cashierName || 'Admin'}` : `Loan Officer: ${sale.cashierName || 'Admin'}`}</span>
                                                              </div>
                                                          ) : (
                                                              <div className="flex items-center space-x-1 bg-gray-100 dark:bg-slate-700/60 px-2 py-0.5 rounded-full text-[10px] font-bold text-gray-700 dark:text-gray-300">
                                                                  <User className="w-3 h-3 text-blue-500" />
                                                                  <span>{isSw ? `Mhudumu: ${sale.cashierName || 'Duka POS'}` : `Attendant: ${sale.cashierName || 'Store POS'}`}</span>
                                                              </div>
                                                          )}
                                                      </div>

                                                      {/* Products Purchased on Credit */}
                                                      {!isMicrofinance && sale.items && sale.items.length > 0 && (
                                                          <div className="mt-3 pt-3 border-t border-gray-150 dark:border-slate-700/60 space-y-1.5">
                                                              <p className="text-[10px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-wider flex items-center gap-1">
                                                                  <ShoppingBag className="w-3.5 h-3.5 text-[#007AFF]" />
                                                                  <span>{isSw ? 'Bidhaa & Bei za Mkopo:' : 'Borrowed Items & Unit Prices:'}</span>
                                                              </p>
                                                              <div className="bg-gray-50/50 dark:bg-slate-900/65 p-3 rounded-xl border border-gray-100 dark:border-slate-800 space-y-1 text-xs">
                                                                  {sale.items.map((item, itemIdx) => (
                                                                      <div key={itemIdx} className="flex justify-between items-center text-gray-700 dark:text-gray-300">
                                                                          <span className="font-semibold">{item.productName}</span>
                                                                          <span className="font-mono text-gray-500 dark:text-gray-400 text-[11px]">
                                                                              {item.quantity} {isSw ? 'idadi' : 'qty'} × {formatPrice(item.priceAtSale)} = <span className="font-bold text-gray-900 dark:text-white">{formatPrice(item.quantity * item.priceAtSale)}</span>
                                                                          </span>
                                                                      </div>
                                                                  ))}
                                                              </div>
                                                          </div>
                                                      )}

                                                      {/* Next Repayment Due Date */}
                                                      {isMicrofinance && loanStatus.nextDueDate && (
                                                          <div className={`mt-2 p-2 rounded-xl flex items-center space-x-1.5 text-[11px] font-bold border ${loanStatus.isOverdue ? 'bg-red-50 text-red-700 border-red-100 dark:bg-red-950/15 dark:text-red-400 dark:border-red-900/15' : 'bg-amber-50 text-amber-800 border-amber-100 dark:bg-amber-950/15 dark:text-amber-400 dark:border-amber-900/15'}`}>
                                                              <Calendar className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                                                              <span>
                                                                  {isSw 
                                                                      ? `Tarehe ya Kulipa (Awamu ya ${loanStatus.nextInstallmentNumber}): ${loanStatus.nextDueDate.toLocaleDateString()}` 
                                                                      : `Repayment Due Date (Installment #${loanStatus.nextInstallmentNumber}): ${loanStatus.nextDueDate.toLocaleDateString()}`}
                                                                  {' '}
                                                                  <span className="underline ml-1">
                                                                      ({loanStatus.isOverdue 
                                                                          ? (isSw ? `Imechelewa kwa Siku ${Math.abs(loanStatus.daysRemaining)}` : `Overdue by ${Math.abs(loanStatus.daysRemaining)} days`) 
                                                                          : (isSw ? `Siku ${loanStatus.daysRemaining} zimebaki` : `${loanStatus.daysRemaining} days left`)})
                                                                  </span>
                                                              </span>
                                                          </div>
                                                      )}
                                                  </div>

                                                  <div className="flex items-center gap-6 w-full md:w-auto justify-between md:justify-end">
                                                      <div className="text-right">
                                                          <div className="text-[10px] text-gray-500 uppercase tracking-wider font-semibold">{isSw ? 'Baki la Deni' : 'Remaining'}</div>
                                                          <div className="text-sm font-black text-red-600 dark:text-red-400">{formatPrice(remaining)}</div>
                                                          <div className="text-[10px] text-gray-400">
                                                              {isSw 
                                                                  ? `Kilicholipwa: ${formatPrice(sale.amountPaidSoFar || 0)} kati ya ${formatPrice(sale.totalAmount)}` 
                                                                  : `Paid: ${formatPrice(sale.amountPaidSoFar || 0)} of ${formatPrice(sale.totalAmount)}`}
                                                          </div>
                                                      </div>

                                                      {(!quickPayingSale || quickPayingSale.id !== sale.id) && (
                                                          <button
                                                              onClick={() => {
                                                                  setQuickPayingSale(sale);
                                                                  setQuickPaymentAmount(remaining.toString());
                                                              }}
                                                              className="px-3.5 py-1.5 bg-[#007AFF] hover:bg-blue-600 text-white rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer"
                                                          >
                                                              {isSw ? 'Lipa/Punguza' : 'Reduce'}
                                                          </button>
                                                      )}
                                                  </div>
                                              </div>
                                          );
                                      })}
                                  </div>
                              ) : (
                                  <div className="text-center py-6 bg-green-50/50 dark:bg-green-950/5 p-4 rounded-2xl border border-green-150/30 text-green-700 dark:text-green-400 text-xs font-semibold flex items-center justify-center space-x-2">
                                      <CheckCircle className="w-5 h-5 shrink-0 animate-bounce" />
                                      <span>{isSw ? 'Mteja huyu hana deni lolote linalosubiri kulipwa!' : 'No pending debts for this customer!'}</span>
                                  </div>
                              )}
                          </div>

                          {/* Resolved Invoices Section */}
                          {resolvedDebts.length > 0 && (
                              <div>
                                  <h3 className="text-sm font-bold text-gray-900 dark:text-white uppercase tracking-wider mb-3 flex items-center space-x-2">
                                      <CheckCircle className="w-4 h-4 text-emerald-500" />
                                      <span>{isSw ? 'Mikopo Iliyokamilika (Paid Off Loans)' : 'Paid Off Loans'}</span>
                                  </h3>
                                  <div className="space-y-3">
                                      {resolvedDebts.map(sale => (
                                          <div key={sale.id} className="bg-emerald-50/10 dark:bg-emerald-950/5 p-4 rounded-2xl border border-emerald-100/50 dark:border-emerald-900/10 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                                              <div>
                                                  <div className="flex items-center space-x-2 mb-1">
                                                      <span className="text-xs font-bold font-mono text-gray-900 dark:text-white">#{sale.id}</span>
                                                      <span className="text-[10px] bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-450 px-2 py-0.5 rounded font-bold uppercase">
                                                          {isSw ? 'IMELIPWA YOTE' : 'FULLY PAID'}
                                                      </span>
                                                  </div>
                                                  <div className="flex flex-wrap items-center gap-y-1 gap-x-3 text-xs text-gray-500">
                                                      <Calendar className="w-3.5 h-3.5" />
                                                      <span>{new Date(sale.date).toLocaleDateString()}</span>
                                                      {isMicrofinance ? (
                                                          <div className="flex items-center space-x-1 bg-gray-100 dark:bg-slate-800 px-2 py-0.5 rounded-full text-[10px] font-bold text-gray-600 dark:text-gray-300">
                                                              <User className="w-3 h-3 text-emerald-500" />
                                                              <span>{isSw ? `Afisa Mikopo: ${sale.cashierName || 'Admin'}` : `Loan Officer: ${sale.cashierName || 'Admin'}`}</span>
                                                          </div>
                                                      ) : (
                                                          <div className="flex items-center space-x-1 bg-gray-100 dark:bg-slate-800 px-2 py-0.5 rounded-full text-[10px] font-bold text-gray-600 dark:text-gray-300">
                                                              <User className="w-3 h-3 text-emerald-500" />
                                                              <span>{isSw ? `Mhudumu: ${sale.cashierName || 'Duka POS'}` : `Attendant: ${sale.cashierName || 'Store POS'}`}</span>
                                                          </div>
                                                      )}
                                                  </div>

                                                  {/* Products Purchased on Credit */}
                                                  {!isMicrofinance && sale.items && sale.items.length > 0 && (
                                                      <div className="mt-3 pt-3 border-t border-emerald-100/30 dark:border-emerald-900/10 space-y-1.5">
                                                          <p className="text-[10px] font-black text-gray-400 dark:text-gray-500 uppercase tracking-wider flex items-center gap-1">
                                                              <ShoppingBag className="w-3.5 h-3.5 text-emerald-500" />
                                                              <span>{isSw ? 'Bidhaa na Bei (Zilizolipwa):' : 'Paid Items & Unit Prices:'}</span>
                                                          </p>
                                                          <div className="bg-gray-50/50 dark:bg-slate-900/40 p-3 rounded-xl border border-gray-100/50 dark:border-slate-800/80 space-y-1 text-xs">
                                                              {sale.items.map((item, itemIdx) => (
                                                                  <div key={itemIdx} className="flex justify-between items-center text-gray-700 dark:text-gray-300">
                                                                      <span className="font-semibold">{item.productName}</span>
                                                                      <span className="font-mono text-gray-500 dark:text-gray-400 text-[11px]">
                                                                          {item.quantity} {isSw ? 'idadi' : 'qty'} × {formatPrice(item.priceAtSale)} = <span className="font-bold text-gray-900 dark:text-white">{formatPrice(item.quantity * item.priceAtSale)}</span>
                                                                      </span>
                                                                  </div>
                                                              ))}
                                                          </div>
                                                      </div>
                                                  )}
                                              </div>
                                              <div className="text-right">
                                                  <div className="text-[10px] text-gray-500 uppercase tracking-wider font-semibold">{isSw ? 'Kiasi Kilicholipwa' : 'Total Paid'}</div>
                                                  <div className="text-sm font-black text-emerald-600 dark:text-emerald-400">{formatPrice(sale.totalAmount)}</div>
                                              </div>
                                          </div>
                                      ))}
                                  </div>
                              </div>
                          )}

                          {/* Historical Repayments Timeline (Kupunguza deni mpaka linaisha) */}
                          <div>
                              <h3 className="text-sm font-bold text-gray-900 dark:text-white uppercase tracking-wider mb-3 flex items-center space-x-2">
                                  <Clock className="w-4 h-4 text-gray-400" />
                                  <span>{isSw ? 'Historia ya Kulipa/Kupunguza Deni' : 'Debt Payment History'}</span>
                              </h3>

                              {paymentHistory.length > 0 ? (
                                  <div className="relative border-l-2 border-gray-100 dark:border-slate-800 pl-4 ml-2.5 space-y-4">
                                      {paymentHistory.map((item, idx) => {
                                          return (
                                              <div key={idx} className="relative">
                                                  {/* Point node */}
                                                  <div className="absolute -left-[23px] top-1 w-3 h-3 rounded-full bg-green-500 border-2 border-white dark:border-slate-900"></div>

                                                  <div className="bg-gray-50/50 dark:bg-slate-800/10 p-3 rounded-2xl border border-gray-100/50 dark:border-slate-800 flex justify-between items-center text-xs">
                                                      <div>
                                                          <div className="font-bold text-gray-800 dark:text-white flex items-center space-x-2 mb-1">
                                                              <span className="text-green-600 dark:text-green-400">-{formatPrice(item.amount)}</span>
                                                              <span className="text-[10px] bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-gray-400 px-1.5 py-0.5 rounded uppercase font-medium">
                                                                  {item.paymentMethod === PaymentMethod.MOBILE && item.paymentChannel 
                                                                      ? `MOBILE (${item.paymentChannel})` 
                                                                      : item.paymentMethod === PaymentMethod.CARD && item.paymentChannel 
                                                                          ? `CARD (${item.paymentChannel})` 
                                                                          : item.paymentMethod}
                                                              </span>
                                                          </div>
                                                          <div className="text-[10px] text-gray-500">
                                                              {isSw ? `Deni limepunguzwa kwenye ankara #${item.saleId}` : `Reduced on Invoice #${item.saleId}`}
                                                              {item.notes ? ` • ${item.notes}` : ''}
                                                          </div>
                                                      </div>
                                                      <span className="text-[10px] text-gray-400 font-mono">
                                                          {new Date(item.date).toLocaleDateString()} {new Date(item.date).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
                                                      </span>
                                                  </div>
                                              </div>
                                          );
                                      })}
                                  </div>
                              ) : (
                                  <p className="text-xs text-gray-400 text-center py-4 bg-gray-50/50 dark:bg-slate-800/10 rounded-2xl border border-gray-100/40">
                                      {isSw ? 'Mteja hana historia ya kupunguza madeni bado.' : 'No payment/reduction history reported yet.'}
                                  </p>
                              )}
                          </div>

                          {/* Automated Reminder Scheduler Setting */}
                          {isMicrofinance && (
                          <div className="p-5 bg-blue-50/20 dark:bg-slate-850 rounded-3xl border border-blue-100/40 dark:border-slate-800 space-y-4">
                              <div className="flex items-center justify-between">
                                  <div className="flex items-center space-x-2">
                                      <Clock className="w-5 h-5 text-[#007AFF] shrink-0" />
                                      <div>
                                          <h4 className="text-sm font-bold text-gray-900 dark:text-white">
                                              {isSw ? 'Kikumbusho cha Deni cha Moja kwa Moja' : 'Automatic Debt Reminder'}
                                          </h4>
                                          <p className="text-[11px] text-gray-500 dark:text-gray-400">
                                              {isSw ? 'Ratibu utumaji wa SMS za kukumbusha deni' : 'Schedule automated SMS debt alerts for this customer'}
                                          </p>
                                      </div>
                                  </div>
                                  <label className="relative inline-flex items-center cursor-pointer">
                                      <input 
                                          type="checkbox" 
                                          className="sr-only peer"
                                          checked={selectedCustomerForDebt.reminderEnabled || false}
                                          onChange={(e) => handleUpdateReminderSettings(
                                              selectedCustomerForDebt.id,
                                              selectedCustomerForDebt.reminderInterval || 'none', 
                                              e.target.checked
                                          )}
                                      />
                                      <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer dark:bg-slate-750 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-[#007AFF]"></div>
                                  </label>
                              </div>

                              {selectedCustomerForDebt.reminderEnabled && (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-gray-150 dark:border-slate-800">
                                      <div>
                                          <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1.5">
                                              {isSw ? 'Ratiba ya Muda (Frequency)' : 'Reminder Interval'}
                                          </label>
                                          <select 
                                              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-850 rounded-xl text-xs focus:ring-1 focus:ring-blue-500 outline-none text-gray-950 dark:text-white font-medium cursor-pointer"
                                              value={selectedCustomerForDebt.reminderInterval || 'none'}
                                              onChange={e => handleUpdateReminderSettings(
                                                  selectedCustomerForDebt.id,
                                                  e.target.value as any, 
                                                  selectedCustomerForDebt.reminderEnabled || false
                                              )}
                                          >
                                              <option value="none">{isSw ? 'Tafadhali chagua...' : 'Select frequency...'}</option>
                                              <option value="4h">{isSw ? 'Kila baada ya Masaa 4 (Every 4 Hours)' : 'Every 4 Hours'}</option>
                                              <option value="1d">{isSw ? 'Kila Siku 1 (Every Day)' : 'Every 1 Day'}</option>
                                              <option value="3d">{isSw ? 'Kila baada ya Siku 3 (Every 3 Days)' : 'Every 3 Days'}</option>
                                              <option value="1w">{isSw ? 'Kila baada ya Wiki 1 (Every Week)' : 'Every 1 Week'}</option>
                                              <option value="2w">{isSw ? 'Kila baada ya Wiki 2 (Every 2 Weeks)' : 'Every 2 Weeks'}</option>
                                              <option value="1m">{isSw ? 'Kila baada ya Mwezi 1 (Every Month)' : 'Every 1 Month'}</option>
                                          </select>
                                      </div>
                                      <div className="flex flex-col justify-end text-right">
                                          <div className="text-[10px] text-gray-400">
                                              {isSw ? 'Hali ya utumaji:' : 'Dispatch status:'}
                                          </div>
                                          <div className="text-xs font-bold text-green-600 dark:text-green-400 mt-1 flex items-center justify-end space-x-1">
                                              <span className="w-2.5 h-2.5 rounded-full bg-green-500 inline-block animate-ping"></span>
                                              <span>{isSw ? 'Imeratibiwa' : 'Scheduled & Active'}</span>
                                          </div>
                                      </div>
                                  </div>
                              )}
                          </div>
                          )}

                          {/* Reminders with standard SMS, WhatsApp, and Email triggers */}
                          <div className="pt-4 border-t border-gray-100 dark:border-slate-800 space-y-4">
                              <div>
                                  <h3 className="text-sm font-bold text-gray-900 dark:text-white uppercase tracking-wider mb-1 flex items-center space-x-2">
                                      <Send className="w-4 h-4 text-blue-500" />
                                      <span>{isSw ? 'Tuma Kikumbusho cha Deni' : 'Send Payment Reminder'}</span>
                                  </h3>
                                  <p className="text-xs text-gray-500 mb-2">
                                      {isSw ? 'Unaweza kubadilisha ujumbe huu kabla ya kumtumia mteja.' : 'You can edit this message prior to sending it to the client.'}
                                  </p>
                                  
                                  <textarea 
                                      rows={3}
                                      className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 text-gray-900 dark:text-white border-none rounded-xl text-xs focus:ring-2 focus:ring-[#007AFF] outline-none resize-none font-medium" 
                                      value={customReminderMsg}
                                      onChange={e => setCustomReminderMsg(e.target.value)}
                                      placeholder={isSw ? 'Ujumbe wa kikumbusho...' : 'Reminder message...'}
                                  ></textarea>
                              </div>

                              {/* Target buttons for SMS, Whatsapp, Email */}
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                  {/* WhatsApp */}
                                  <a 
                                      href={getWhatsAppUrl(selectedCustomerForDebt.phone, customReminderMsg)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={() => {
                                          showAlert(
                                              isSw ? 'Kikumbusho cha WhatsApp' : 'WhatsApp Redirect',
                                              isSw ? `Tunakuelekeza kwenye WhatsApp kwa namba ${selectedCustomerForDebt.phone}` : `Redirecting to WhatsApp for ${selectedCustomerForDebt.phone}`
                                          );
                                      }}
                                      className="flex items-center justify-center space-x-2 py-3 px-4 bg-[#25D366] hover:bg-[#20ba59] active:scale-[0.99] text-white font-extrabold rounded-2xl text-xs transition-all shadow-md text-center cursor-pointer no-underline"
                                  >
                                      <MessageCircle className="w-4 h-4 shrink-0" />
                                      <span>{isSw ? 'Kwa WhatsApp' : 'Via WhatsApp'}</span>
                                      <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-80" />
                                  </a>

                                  {/* SMS */}
                                  <a 
                                      href={getSmsUrl(selectedCustomerForDebt.phone, customReminderMsg)}
                                      onClick={() => {
                                          showAlert(
                                              isSw ? 'Kikumbusho cha SMS' : 'SMS Redirect',
                                              isSw ? `Tunatengeneza SMS kwa namba ${selectedCustomerForDebt.phone}` : `Generating SMS context for ${selectedCustomerForDebt.phone}`
                                          );
                                      }}
                                      className="flex items-center justify-center space-x-2 py-3 px-4 bg-[#007AFF] hover:bg-blue-600 active:scale-[0.99] text-white font-extrabold rounded-2xl text-xs transition-all shadow-md text-center cursor-pointer no-underline"
                                  >
                                      <Send className="w-4 h-4 shrink-0" />
                                      <span>{isSw ? 'SMS ya Kawaida' : 'Via Normal SMS'}</span>
                                      <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-80" />
                                  </a>

                                  {/* Email */}
                                  {selectedCustomerForDebt.email ? (
                                      <button 
                                          type="button"
                                          onClick={handleSendDirectEmail}
                                          disabled={isSendingEmail}
                                          className="flex items-center justify-center space-x-2 py-3 px-4 bg-gray-900 dark:bg-white hover:bg-gray-800 dark:hover:bg-gray-100 dark:text-gray-900 text-white font-extrabold rounded-2xl text-xs transition-all shadow-sm text-center cursor-pointer disabled:opacity-50"
                                      >
                                          {isSendingEmail ? (
                                              <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin shrink-0" />
                                          ) : (
                                              <Mail className="w-4 h-4 shrink-0" />
                                          )}
                                          <span>{isSendingEmail ? (isSw ? 'Inatuma...' : 'Sending...') : (isSw ? 'Kupitia Email' : 'Via Email')}</span>
                                      </button>
                                  ) : (
                                      <button 
                                          disabled
                                          className="flex items-center justify-center space-x-2 py-3 px-4 bg-gray-100 dark:bg-slate-800 text-gray-400 dark:text-slate-600 font-extrabold rounded-2xl text-xs text-center cursor-not-allowed"
                                      >
                                          <Mail className="w-4 h-4 shrink-0" />
                                          <span>{isSw ? 'Barua pepe haipo' : 'No Email Found'}</span>
                                      </button>
                                  )}
                              </div>
                          </div>
                      </div>

                      {/* Footer */}
                      <div className="p-4 border-t border-gray-100 dark:border-slate-800 bg-gray-50 dark:bg-slate-800/20 text-center shrink-0">
                          <button 
                              onClick={() => {
                                  setIsDebtModalOpen(false);
                                  setSelectedCustomerForDebt(null);
                                  setQuickPayingSale(null);
                              }} 
                              className="px-8 py-2.5 bg-gray-200 dark:bg-slate-700 hover:bg-gray-300 dark:hover:bg-slate-600 text-gray-700 dark:text-white rounded-xl text-xs font-bold transition-all shadow-sm shrink-0 cursor-pointer"
                          >
                              {isSw ? 'Funga Dirisha' : 'Close Details'}
                          </button>
                      </div>
                  </div>
              </div>
          );
      })()}
    </div>
  );
};

export default Customers;