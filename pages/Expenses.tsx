
import React, { useState, useMemo, useEffect } from 'react';
import { useStore } from '../context/StoreContext';
import { Expense, Category } from '../types';
import { Search, Plus, Edit, Trash2, Wallet, Tag, X, Edit2, Calendar, Printer, FileText, FileSpreadsheet, List, ChevronDown, ChevronLeft, ChevronRight, Filter } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';

const Expenses: React.FC = () => {
  const { expenses, expenseCategories, addExpense, updateExpense, deleteExpense, addExpenseCategory, updateExpenseCategory, deleteExpenseCategory, formatPrice, user, settings, getLocalDate, t, showConfirm, showAlert } = useStore();
  
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState('all');
  
  // Date Filtering
  const today = new Date();
  const firstDay = new Date(today.getFullYear(), today.getMonth(), 1);
  const [startDate, setStartDate] = useState(getLocalDate(firstDay));
  const [endDate, setEndDate] = useState(getLocalDate(today));

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState<number | 'all'>(20);

  // Modals
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  
  // Edit States
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  
  // Forms
  const [expenseForm, setExpenseForm] = useState<Partial<Expense>>({});
  const [categoryName, setCategoryName] = useState('');

  // Reset page when filters change
  useEffect(() => {
      setCurrentPage(1);
  }, [searchTerm, selectedCategoryFilter, itemsPerPage, startDate, endDate]);

  const filteredExpenses = useMemo(() => {
    return expenses.filter(e => {
        const eDate = new Date(e.date);
        const expenseDateStr = getLocalDate(eDate);
        const matchesDate = expenseDateStr >= startDate && expenseDateStr <= endDate;

        const matchesSearch = e.description.toLowerCase().includes(searchTerm.toLowerCase());
        const matchesCategory = selectedCategoryFilter === 'all' || e.category === selectedCategoryFilter;
        return matchesSearch && matchesCategory && matchesDate;
    }).sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [expenses, searchTerm, selectedCategoryFilter, startDate, endDate, getLocalDate]);

  // Pagination Calculation
  const totalPages = itemsPerPage === 'all' ? 1 : Math.ceil(filteredExpenses.length / itemsPerPage);
  const startIndex = itemsPerPage === 'all' ? 0 : (currentPage - 1) * itemsPerPage;
  const displayExpenses = itemsPerPage === 'all' ? filteredExpenses : filteredExpenses.slice(startIndex, startIndex + itemsPerPage);

  const totalExpenses = filteredExpenses.reduce((acc, curr) => acc + curr.amount, 0);

  // Expense Modal Logic
  const openExpenseModal = (expense?: Expense) => {
      if (expense) {
          setEditingExpense(expense);
          setExpenseForm(expense);
      } else {
          setEditingExpense(null);
          // Default date using helper
          const todayStr = getLocalDate(new Date());
          
          setExpenseForm({
              description: '',
              amount: 0,
              category: expenseCategories[0]?.name || 'Other',
              date: todayStr
          });
      }
      setIsExpenseModalOpen(true);
  };

  const handleSaveExpense = (e: React.FormEvent) => {
      e.preventDefault();
      const data = {
          ...expenseForm,
          id: editingExpense ? editingExpense.id : Math.random().toString(36).substr(2, 9),
          recordedBy: user?.name || 'Unknown',
          date: expenseForm.date ? new Date(expenseForm.date).toISOString() : new Date().toISOString()
      } as Expense;

      if (editingExpense) {
          updateExpense(data);
      } else {
          addExpense(data);
      }
      /* Added fix for setIsModalOpen error by using correct state setter */
      setIsExpenseModalOpen(false);
  };

  // Category Logic
  const startEditCategory = (cat: Category) => {
      setEditingCategory(cat);
      setCategoryName(cat.name);
      setIsCategoryModalOpen(true);
  };

  const handleSaveCategory = (e: React.FormEvent) => {
      e.preventDefault();
      if (!categoryName.trim()) return;

      if (editingCategory) {
          updateExpenseCategory(editingCategory.id, categoryName);
      } else {
          addExpenseCategory(categoryName);
      }
      setIsCategoryModalOpen(false);
      setEditingCategory(null);
      setCategoryName('');
  };

  const handlePrint = () => {
    window.print();
  };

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
    doc.text("Expenses Report", 14, 45);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(`Period: ${startDate} to ${endDate}`, 14, 51);

    const tableData = filteredExpenses.map(e => [
        new Date(e.date).toLocaleDateString(),
        e.description,
        e.category,
        formatPrice(e.amount),
        e.recordedBy
    ]);

    autoTable(doc, {
        head: [['Date', 'Description', 'Category', 'Amount', 'Recorded By']],
        body: tableData,
        startY: 55,
        theme: 'striped',
        headStyles: { fillColor: [255, 45, 85] },
    });
    
    // Summary
    const finalY = (doc as any).lastAutoTable.finalY + 10;
    doc.text(`Total Expenses: ${formatPrice(totalExpenses)}`, 14, finalY);

    doc.save(`expenses_report_${startDate}_${endDate}.pdf`);
  };

  const handleExportExcel = () => {
     const data = filteredExpenses.map(e => ({
          Date: new Date(e.date).toLocaleDateString(),
          Description: e.description,
          Category: e.category,
          Amount: e.amount,
          RecordedBy: e.recordedBy
     }));
     const ws = XLSX.utils.json_to_sheet(data);
     const wb = XLSX.utils.book_new();
     XLSX.utils.book_append_sheet(wb, ws, "Expenses");
     XLSX.writeFile(wb, `expenses_report_${startDate}_${endDate}.xlsx`);
  };

  return (
    <div id="expenses-print-area" className="px-3 sm:px-4 md:px-5 py-4 space-y-5 md:space-y-6 w-full">
      {/* Print-Only Header */}
      <div className="hidden print:block mb-8 text-center border-b border-gray-200 pb-4">
          <div className="flex flex-col items-center">
             {settings.logoUrl && <img src={settings.logoUrl} alt="Logo" className="h-20 object-contain mb-2" />}
             <h1 className="text-3xl font-bold text-gray-900 dark:text-white uppercase tracking-wide">{settings.storeName}</h1>
             <p className="text-gray-600 dark:text-gray-400">{settings.storeAddress}</p>
             <p className="text-gray-600 dark:text-gray-400">{settings.storeEmail}  •  {settings.storePhone}</p>
          </div>
      </div>

      <div className="flex flex-col md:flex-row justify-between items-end gap-4 no-print">
        <div>
          <h1 className="text-4xl font-bold text-gray-900 dark:text-white tracking-tight">{t('Expenses')}</h1>
          <p className="text-gray-500 dark:text-gray-400 mt-2 text-lg">{t('Track operational costs')}</p>
        </div>
        <div className="flex gap-2">
            <button onClick={handlePrint} className="p-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-600 dark:text-gray-300 rounded-full hover:bg-gray-50 dark:hover:bg-slate-700 hover:text-gray-900 dark:hover:text-white shadow-sm transition-colors" title="Print List">
                <Printer className="w-5 h-5" />
            </button>
            <button onClick={handleExportPDF} className="p-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-600 dark:text-gray-300 rounded-full hover:bg-red-50 dark:hover:bg-red-900/30 hover:text-red-600 dark:hover:text-red-400 shadow-sm transition-colors" title="Export PDF">
                <FileText className="w-5 h-5" />
            </button>
            <button onClick={handleExportExcel} className="p-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-600 dark:text-gray-300 rounded-full hover:bg-green-50 dark:hover:bg-green-900/30 hover:text-green-600 dark:hover:text-green-400 shadow-sm transition-colors" title="Export Excel">
                <FileSpreadsheet className="w-5 h-5" />
            </button>
            <button 
                onClick={() => openExpenseModal()}
                className="ios-btn bg-[#FF2D55] hover:bg-red-600 text-white px-5 py-2.5 rounded-full font-semibold flex items-center space-x-2 shadow-lg shadow-red-500/20 ml-2"
            >
                <Plus className="w-5 h-5" />
                <span>{t('Log Expense')}</span>
            </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
          {/* Sidebar - Categories */}
          <div className="lg:col-span-1 space-y-6 no-print">
              <div className="bg-white dark:bg-slate-800 p-6 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-700">
                  <h3 className="font-bold text-gray-900 dark:text-white mb-4 flex items-center">
                      <Tag className="w-4 h-4 mr-2 text-gray-500" /> {t('Categories')}
                  </h3>
                  <div className="space-y-2 max-h-[400px] overflow-y-auto pr-1 custom-scrollbar">
                      {expenseCategories.map(cat => (
                          <div key={cat.id} className="group flex justify-between items-center p-2 hover:bg-gray-50 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer" onClick={() => setSelectedCategoryFilter(cat.name)}>
                              <div className={`w-2 h-2 rounded-full ${selectedCategoryFilter === cat.name ? 'bg-[#FF2D55]' : 'bg-gray-300'}`}></div>
                              <div className="flex-1 ml-3 flex justify-between items-center">
                                  <span className={`text-sm font-medium ${selectedCategoryFilter === cat.name ? 'text-gray-900 dark:text-white' : 'text-gray-600 dark:text-gray-400'}`}>{cat.name}</span>
                                  <div className="flex space-x-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                        <button onClick={(e) => { e.stopPropagation(); startEditCategory(cat); }} className="p-1.5 text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-md"><Edit2 className="w-3.5 h-3.5" /></button>
                                        <button onClick={(e) => {
                                            e.stopPropagation();
                                            const title = settings.language === 'sw' ? 'Futa Jamii' : 'Delete Category';
                                            const msg = settings.language === 'sw'
                                                ? 'Je, una uhakika unataka kufuta aina hii ya matumizi?'
                                                : 'Are you sure you want to delete this category?';
                                            showConfirm(title, msg, () => {
                                                deleteExpenseCategory(cat.id);
                                            }, settings.language === 'sw' ? 'Okey' : 'Confirm', settings.language === 'sw' ? 'Ghairi' : 'Cancel');
                                        }} className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-md"><Trash2 className="w-3.5 h-3.5" /></button>
                                  </div>
                              </div>
                          </div>
                      ))}
                      <button 
                        onClick={() => { setEditingCategory(null); setCategoryName(''); setIsCategoryModalOpen(true); }}
                        className="w-full mt-4 py-2 border border-dashed border-gray-300 dark:border-slate-600 rounded-xl text-xs font-bold text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 hover:border-gray-400 dark:hover:border-slate-500 transition-all flex items-center justify-center"
                      >
                          <Plus className="w-3 h-3 mr-1" /> Add Category
                      </button>
                  </div>
              </div>

              <div className="bg-gradient-to-br from-red-500 to-pink-600 p-6 rounded-3xl text-white shadow-lg">
                  <p className="text-white/80 font-medium mb-1 uppercase text-xs tracking-wider">Total Expenses</p>
                  <p className="text-3xl font-bold">{formatPrice(totalExpenses)}</p>
                  <p className="text-white/60 text-xs mt-2">For current selection</p>
              </div>
          </div>

          {/* Main List */}
          <div className="lg:col-span-3 space-y-6">
               <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] p-4 flex flex-col xl:flex-row items-center gap-4 border border-gray-100 dark:border-slate-700 no-print">
                    <div className="relative flex-1 w-full">
                        <Search className="absolute left-3 top-2.5 w-5 h-5 text-gray-400" />
                        <input 
                            type="text" 
                            placeholder="Search expenses..." 
                            className="w-full pl-10 pr-4 py-2.5 bg-[#E3E3E8] dark:bg-slate-700 border-none rounded-xl text-gray-900 dark:text-white placeholder-gray-500 focus:bg-white dark:focus:bg-slate-600 focus:ring-2 focus:ring-[#FF2D55] outline-none transition-all"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                        />
                    </div>
                    
                    <div className="flex flex-wrap items-center gap-3 w-full xl:w-auto">
                        {/* Date Filter */}
                        <div className="flex items-center space-x-2 bg-gray-50 dark:bg-slate-700 p-1.5 rounded-xl border border-gray-100 dark:border-slate-600 w-full sm:w-auto">
                            <input 
                                type="date" 
                                value={startDate} 
                                onChange={(e) => setStartDate(e.target.value)} 
                                className="bg-transparent text-sm font-semibold text-gray-700 dark:text-gray-300 outline-none px-2 py-1 cursor-pointer w-full sm:w-auto" 
                            />
                            <span className="text-gray-400">-</span>
                            <input 
                                type="date" 
                                value={endDate} 
                                onChange={(e) => setEndDate(e.target.value)} 
                                className="bg-transparent text-sm font-semibold text-gray-700 dark:text-gray-300 outline-none px-2 py-1 cursor-pointer w-full sm:w-auto" 
                            />
                        </div>

                        <div className="relative group w-full sm:w-auto">
                            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400"><List className="w-4 h-4" /></div>
                            <select value={itemsPerPage} onChange={(e) => setItemsPerPage(e.target.value === 'all' ? 'all' : Number(e.target.value))} className="w-full sm:w-auto appearance-none bg-white dark:bg-slate-700 border border-gray-200 dark:border-slate-700 text-gray-900 dark:text-white text-sm font-semibold rounded-xl pl-9 pr-8 py-2.5 outline-none focus:bg-gray-50 dark:focus:bg-slate-600 transition-all cursor-pointer min-w-[120px]">
                                <option value={10}>10 items</option>
                                <option value={20}>20 items</option>
                                <option value={30}>30 items</option>
                                <option value="all">All items</option>
                            </select>
                            <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>

                        {selectedCategoryFilter !== 'all' && (
                            <button onClick={() => setSelectedCategoryFilter('all')} className="text-sm font-bold text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white whitespace-nowrap">
                                Clear Filter
                            </button>
                        )}
                    </div>
                </div>

                <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] overflow-hidden border border-gray-100 dark:border-slate-700">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="bg-gray-50/80 dark:bg-slate-700/50 text-gray-500 dark:text-gray-400 font-semibold text-xs uppercase tracking-wider border-b border-gray-100 dark:border-slate-700">
                                <tr>
                                    <th className="px-6 py-4 pl-8">{t('Date')}</th>
                                    <th className="px-6 py-4">{t('Description')}</th>
                                    <th className="px-6 py-4">{t('Category')}</th>
                                    <th className="px-6 py-4 text-right">{t('Amount')}</th>
                                    <th className="px-6 py-4 text-right pr-8 no-print">{t('Actions')}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
                                {displayExpenses.map(expense => (
                                    <tr key={expense.id} className="hover:bg-gray-50/50 dark:hover:bg-slate-700/30 transition-colors group">
                                        <td className="px-6 py-4 pl-8 text-gray-500 dark:text-gray-400">
                                            {new Date(expense.date).toLocaleDateString()}
                                        </td>
                                        <td className="px-6 py-4 font-bold text-gray-900 dark:text-white">
                                            {expense.description}
                                        </td>
                                        <td className="px-6 py-4">
                                            <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-bold bg-gray-100 dark:bg-slate-700 text-gray-600 dark:text-gray-300">
                                                {expense.category}
                                            </span>
                                        </td>
                                        <td className="px-6 py-4 text-right font-bold text-gray-900 dark:text-white">
                                            {formatPrice(expense.amount)}
                                        </td>
                                        <td className="px-6 py-4 text-right pr-8 no-print">
                                            <div className="flex items-center justify-end space-x-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                                <button onClick={() => openExpenseModal(expense)} className="p-2 text-gray-400 dark:text-gray-500 hover:text-[#007AFF] dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-full transition-colors">
                                                    <Edit className="w-4 h-4" />
                                                </button>
                                                <button onClick={() => {
                                                     const title = settings.language === 'sw' ? 'Futa Matumizi' : 'Delete Expense';
                                                     const msg = settings.language === 'sw' ? 'Je, una uhakika unataka kufuta?' : 'Delete this expense?';
                                                     showConfirm(title, msg, () => deleteExpense(expense.id), settings.language === 'sw' ? 'Okey' : 'Confirm', settings.language === 'sw' ? 'Ghairi' : 'Cancel');
                                                 }} className="p-2 text-gray-400 dark:text-gray-500 hover:text-red-500 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-full transition-colors">
                                                    <Trash2 className="w-4 h-4" />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                                {filteredExpenses.length === 0 && (
                                    <tr>
                                        <td colSpan={5} className="p-12 text-center text-gray-400">
                                            <Wallet className="w-12 h-12 mx-auto mb-3 text-gray-200 dark:text-slate-700" />
                                            <p>No expenses found.</p>
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                    {/* Pagination Footer */}
                    {itemsPerPage !== 'all' && filteredExpenses.length > 0 && (
                        <div className="flex justify-between items-center px-6 py-4 border-t border-gray-100 dark:border-slate-700 bg-gray-50/50 dark:bg-slate-800/50 no-print">
                            <span className="text-xs text-gray-500 dark:text-gray-400 font-medium">
                                Showing {startIndex + 1} to {Math.min(startIndex + itemsPerPage, filteredExpenses.length)} of {filteredExpenses.length} entries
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
          </div>
      </div>

      {/* Expense Modal */}
      {isExpenseModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-md p-4 no-print">
              <div className="bg-white dark:bg-slate-900 rounded-[2rem] w-full max-w-lg shadow-2xl overflow-hidden flex flex-col">
                  <div className="p-6 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center bg-gray-50/50 dark:bg-slate-800/50">
                      <h2 className="text-xl font-bold text-gray-900 dark:text-white">{editingExpense ? 'Edit Expense' : t('Log Expense')}</h2>
                      {/* Added fix for setIsModalOpen error */}
                      <button onClick={() => setIsExpenseModalOpen(false)} className="w-8 h-8 flex items-center justify-center bg-white dark:bg-slate-800 rounded-full text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white shadow-sm"><X className="w-5 h-5"/></button>
                  </div>
                  
                  <form onSubmit={handleSaveExpense} className="p-6 space-y-6">
                      <div>
                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">{t('Description')}</label>
                          <input type="text" required className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#FF2D55] outline-none text-gray-900 dark:text-white" value={expenseForm.description || ''} onChange={e => setExpenseForm({...expenseForm, description: e.target.value})} placeholder="e.g. Office Rent" />
                      </div>
                      
                      <div className="grid grid-cols-2 gap-6">
                          <div>
                              <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">{t('Amount')}</label>
                              <input type="number" min="0" required className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#FF2D55] outline-none text-gray-900 dark:text-white" value={expenseForm.amount || ''} onChange={e => setExpenseForm({...expenseForm, amount: parseFloat(e.target.value)})} />
                          </div>
                          <div>
                              <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">{t('Category')}</label>
                              <select className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#FF2D55] outline-none appearance-none text-gray-900 dark:text-white" value={expenseForm.category || ''} onChange={e => setExpenseForm({...expenseForm, category: e.target.value})}>
                                  {expenseCategories.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                              </select>
                          </div>
                      </div>

                      <div>
                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">{t('Date')}</label>
                          <input type="date" required className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#FF2D55] outline-none text-gray-900 dark:text-white" value={expenseForm.date ? expenseForm.date.split('T')[0] : ''} onChange={e => setExpenseForm({...expenseForm, date: e.target.value})} />
                      </div>

                      <div className="flex justify-end pt-4 border-t border-gray-100 dark:border-slate-800">
                          {/* Added fix for setIsModalOpen error */}
                          <button type="button" onClick={() => setIsExpenseModalOpen(false)} className="px-6 py-3 text-gray-600 dark:text-gray-400 font-bold hover:bg-gray-50 dark:hover:bg-slate-800 rounded-xl mr-2">{t('Cancel')}</button>
                          <button type="submit" className="px-8 py-3 bg-[#FF2D55] hover:bg-red-600 text-white font-bold rounded-xl shadow-lg shadow-red-500/30">{editingExpense ? t('Save Changes') : t('Log Expense')}</button>
                      </div>
                  </form>
              </div>
          </div>
      )}

      {/* Category Modal */}
      {isCategoryModalOpen && (
           <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-md p-4 no-print">
              <div className="bg-white dark:bg-slate-900 rounded-[2rem] w-full max-w-sm shadow-2xl overflow-hidden flex flex-col">
                  <div className="p-6 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center bg-gray-50/50 dark:bg-slate-800/50">
                      <h2 className="text-xl font-bold text-gray-900 dark:text-white">{editingCategory ? 'Rename Category' : 'New Category'}</h2>
                      <button onClick={() => setIsCategoryModalOpen(false)} className="w-8 h-8 flex items-center justify-center bg-white dark:bg-slate-800 rounded-full text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white shadow-sm"><X className="w-5 h-5"/></button>
                  </div>
                  <form onSubmit={handleSaveCategory} className="p-6 space-y-6">
                      <input type="text" required className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#FF2D55] outline-none text-gray-900 dark:text-white" value={categoryName} onChange={e => setCategoryName(e.target.value)} placeholder="Category Name" autoFocus />
                      <button type="submit" className="w-full py-3 bg-[#FF2D55] hover:bg-red-600 text-white font-bold rounded-xl shadow-lg">Save</button>
                  </form>
              </div>
           </div>
      )}
    </div>
  );
};

export default Expenses;
