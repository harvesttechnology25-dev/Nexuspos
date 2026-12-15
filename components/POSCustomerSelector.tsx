import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Customer } from '../types';
import { User, Search, Check, Plus, X, ChevronDown, Phone, UserPlus } from 'lucide-react';
import { useStore } from '../context/StoreContext';

interface POSCustomerSelectorProps {
  selectedCustomerId: string;
  onSelectCustomer: (customerId: string) => void;
  className?: string;
}

export const POSCustomerSelector: React.FC<POSCustomerSelectorProps> = ({
  selectedCustomerId,
  onSelectCustomer,
  className = ''
}) => {
  const { customers, sales, addCustomer, settings, formatPrice } = useStore();
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isAddingNew, setIsAddingNew] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');

  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const sw = settings.language === 'sw';

  // Calculate customer debt from sales
  const customerDebts = useMemo(() => {
    const debtMap: Record<string, number> = {};
    sales.forEach(sale => {
      if (sale.customerId && (sale.isDebt || sale.status === 'DEBT')) {
        const remaining = (sale.totalAmount || 0) - (sale.amountTendered || 0) - (sale.amountPaidSoFar || 0);
        if (remaining > 0) {
          debtMap[sale.customerId] = (debtMap[sale.customerId] || 0) + remaining;
        }
      }
    });
    return debtMap;
  }, [sales]);

  const selectedCustomer = useMemo(() => {
    return customers.find(c => c.id === selectedCustomerId) || null;
  }, [customers, selectedCustomerId]);

  const filteredCustomers = useMemo(() => {
    if (!searchQuery.trim()) return customers;
    const q = searchQuery.toLowerCase().trim();
    return customers.filter(c => 
      c.name.toLowerCase().includes(q) || 
      (c.phone && c.phone.includes(q)) ||
      (c.email && c.email.toLowerCase().includes(q))
    );
  }, [customers, searchQuery]);

  // Handle clicking outside to close dropdown
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setIsAddingNew(false);
        setSearchQuery('');
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [isOpen]);

  // Auto focus search input when opened
  useEffect(() => {
    if (isOpen && !isAddingNew) {
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 50);
    }
  }, [isOpen, isAddingNew]);

  const handleSelect = (id: string, e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    onSelectCustomer(id);
    setIsOpen(false);
    setIsAddingNew(false);
    setSearchQuery('');
  };

  const handleClear = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onSelectCustomer('');
  };

  const handleCreateCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!newName.trim()) return;

    const newCustomer: Customer = {
      id: 'cust_' + Math.random().toString(36).substr(2, 9),
      name: newName.trim(),
      phone: newPhone.trim(),
      email: '',
      totalSpent: 0
    };

    addCustomer(newCustomer);
    onSelectCustomer(newCustomer.id);
    setNewName('');
    setNewPhone('');
    setIsAddingNew(false);
    setIsOpen(false);
    setSearchQuery('');
  };

  return (
    <div 
      ref={containerRef} 
      className={`relative w-full no-scanner-autofocus ${className}`}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Trigger Button */}
      <div 
        onClick={() => setIsOpen(!isOpen)}
        className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border transition-all cursor-pointer select-none ${
          selectedCustomer 
            ? 'bg-blue-50/90 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800/80 shadow-xs' 
            : 'bg-[#F5F5F7] dark:bg-slate-800 border-transparent hover:border-gray-300 dark:hover:border-slate-700'
        }`}
      >
        <div className="flex items-center space-x-2.5 min-w-0 flex-1">
          <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
            selectedCustomer 
              ? 'bg-blue-600 text-white shadow-xs' 
              : 'bg-gray-200 dark:bg-slate-700 text-gray-500 dark:text-gray-400'
          }`}>
            <User className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1 text-left">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className={`text-sm font-bold truncate block ${
                selectedCustomer 
                  ? 'text-blue-900 dark:text-blue-200' 
                  : 'text-gray-700 dark:text-gray-200'
              }`}>
                {selectedCustomer ? selectedCustomer.name : (sw ? 'Mteja wa Kawaida' : 'Guest Customer')}
              </span>
              {selectedCustomer && selectedCustomer.phone && (
                <span className="hidden sm:inline-block text-[11px] text-blue-600 dark:text-blue-400 font-medium shrink-0 font-mono">
                  ({selectedCustomer.phone})
                </span>
              )}
            </div>
            <p className="text-[10px] text-gray-400 dark:text-gray-500 font-semibold uppercase tracking-wider">
              {sw ? 'Chagua Mteja' : 'Customer'}
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-1 shrink-0 ml-2">
          {selectedCustomer && (
            <button
              type="button"
              onClick={handleClear}
              className="p-1 text-gray-400 hover:text-red-500 dark:hover:text-red-400 hover:bg-white/80 dark:hover:bg-slate-800 rounded-md transition-colors"
              title={sw ? 'Ondoa Mteja' : 'Clear Customer'}
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform duration-200 ${isOpen ? 'rotate-180 text-blue-600' : ''}`} />
        </div>
      </div>

      {/* Dropdown Menu */}
      {isOpen && (
        <div 
          className="absolute left-0 right-0 top-full mt-2 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-slate-700 z-[100] overflow-hidden flex flex-col max-h-80 animate-in fade-in zoom-in-95 duration-150"
          onClick={(e) => e.stopPropagation()}
        >
          {!isAddingNew ? (
            <>
              {/* Search Header */}
              <div className="p-2.5 border-b border-gray-100 dark:border-slate-800 bg-gray-50/80 dark:bg-slate-850">
                <div className="relative">
                  <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    placeholder={sw ? 'Tafuta mteja au namba...' : 'Search customer or phone...'}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-9 pr-8 py-2 bg-white dark:bg-slate-800 rounded-xl text-xs font-medium text-gray-900 dark:text-white placeholder-gray-400 border border-gray-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Customers List */}
              <div className="overflow-y-auto flex-1 p-1.5 space-y-1 divide-y divide-gray-50 dark:divide-slate-800/40">
                {/* Guest Option */}
                <button
                  type="button"
                  onClick={(e) => handleSelect('', e)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition-colors ${
                    !selectedCustomerId 
                      ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-bold' 
                      : 'hover:bg-gray-50 dark:hover:bg-slate-800/80 text-gray-700 dark:text-gray-300'
                  }`}
                >
                  <div className="flex items-center space-x-2.5">
                    <div className="w-6 h-6 rounded-full bg-gray-100 dark:bg-slate-800 flex items-center justify-center text-gray-400">
                      <User className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <span className="text-xs font-bold block">{sw ? 'Mteja wa Kawaida' : 'Guest Customer'}</span>
                      <span className="text-[10px] text-gray-400">{sw ? 'Bila usajili' : 'Walk-in customer'}</span>
                    </div>
                  </div>
                  {!selectedCustomerId && <Check className="w-4 h-4 text-blue-600 shrink-0" />}
                </button>

                {filteredCustomers.length === 0 ? (
                  <div className="py-6 text-center text-gray-400">
                    <p className="text-xs font-medium">{sw ? 'Hakuna mteja aliyepatikana' : 'No customer found'}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setNewName(searchQuery);
                        setIsAddingNew(true);
                      }}
                      className="mt-2 text-xs font-bold text-blue-600 hover:text-blue-700 dark:text-blue-400 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{sw ? `Sajili "${searchQuery}"` : `Register "${searchQuery}"`}</span>
                    </button>
                  </div>
                ) : (
                  filteredCustomers.map(customer => {
                    const isSelected = selectedCustomerId === customer.id;
                    return (
                      <button
                        key={customer.id}
                        type="button"
                        onClick={(e) => handleSelect(customer.id, e)}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left transition-colors ${
                          isSelected 
                            ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-bold' 
                            : 'hover:bg-gray-50 dark:hover:bg-slate-800/80 text-gray-700 dark:text-gray-300'
                        }`}
                      >
                        <div className="flex items-center space-x-2.5 min-w-0 flex-1">
                          <div className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                            isSelected 
                              ? 'bg-blue-600 text-white' 
                              : 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                          }`}>
                            {customer.name.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold truncate block">{customer.name}</span>
                              {customerDebts[customer.id] && customerDebts[customer.id] > 0 ? (
                                <span className="text-[9px] bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300 px-1.5 py-0.2 rounded font-bold">
                                  {sw ? 'Deni:' : 'Debt:'} {formatPrice(customerDebts[customer.id])}
                                </span>
                              ) : null}
                            </div>
                            {customer.phone && (
                              <div className="flex items-center space-x-1 text-[10px] text-gray-400 font-mono">
                                <Phone className="w-2.5 h-2.5" />
                                <span>{customer.phone}</span>
                              </div>
                            )}
                          </div>
                        </div>
                        {isSelected && <Check className="w-4 h-4 text-blue-600 shrink-0 ml-2" />}
                      </button>
                    );
                  })
                )}
              </div>

              {/* Quick Add Button Footer */}
              <div className="p-2 border-t border-gray-100 dark:border-slate-800 bg-gray-50/90 dark:bg-slate-850">
                <button
                  type="button"
                  onClick={() => setIsAddingNew(true)}
                  className="w-full py-2 bg-white dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/30 text-blue-600 dark:text-blue-400 border border-dashed border-blue-200 dark:border-blue-800/80 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{sw ? '+ Sajili Mteja Mpya Hapa' : '+ Quick Register Customer'}</span>
                </button>
              </div>
            </>
          ) : (
            /* Quick Add Customer Sub-Form */
            <form onSubmit={handleCreateCustomer} className="p-3.5 space-y-3 bg-white dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-gray-100 dark:border-slate-800 pb-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-gray-900 dark:text-white">
                  <UserPlus className="w-4 h-4 text-blue-600" />
                  <span>{sw ? 'Sajili Mteja Mpya' : 'Quick Register Customer'}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAddingNew(false)}
                  className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2">
                <div>
                  <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
                    {sw ? 'Jina Kamili *' : 'Full Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    placeholder={sw ? 'Mfano: John Doe' : 'e.g. John Doe'}
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className="w-full px-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block mb-1">
                    {sw ? 'Namba ya Simu' : 'Phone Number'}
                  </label>
                  <input
                    type="text"
                    placeholder={sw ? 'Mfano: 0712345678' : 'e.g. +255 712 345 678'}
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    className="w-full px-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsAddingNew(false)}
                  className="flex-1 py-2 bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 text-gray-600 dark:text-gray-300 rounded-xl text-xs font-bold transition-colors"
                >
                  {sw ? 'Ghairi' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={!newName.trim()}
                  className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-md transition-colors"
                >
                  {sw ? 'Hifadhi & Chagua' : 'Save & Select'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
};

export default POSCustomerSelector;
