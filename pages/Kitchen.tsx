import React, { useState, useMemo } from 'react';
import { useStore } from '../context/StoreContext';
import { Product } from '../types';
import { Search, Loader2, CheckCircle2, XCircle, RefreshCw, ChefHat, Tag, PackageCheck, AlertCircle } from 'lucide-react';

const Kitchen: React.FC = () => {
  const { products, updateProduct, categories, settings, t } = useStore();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('all');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const isSw = settings.language === 'sw';

  // Toggle availability of a product
  const handleToggleAvailability = async (product: Product, newStatus: boolean) => {
    setUpdatingId(product.id);
    // Simulate minor network feedback or directly update
    setTimeout(() => {
      const updatedProduct = {
        ...product,
        isAvailable: newStatus
      };
      updateProduct(updatedProduct);
      setUpdatingId(null);
    }, 200);
  };

  // Filter products by search and category
  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      const matchesSearch = p.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
                            p.sku.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesCategory = selectedCategoryId === 'all' || p.categoryId === selectedCategoryId;
      return matchesSearch && matchesCategory;
    });
  }, [products, searchTerm, selectedCategoryId]);

  return (
    <div className="px-3 sm:px-4 md:px-5 py-4 space-y-5 md:space-y-6 w-full">
      {/* Header section with chef hat avatar */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white dark:bg-slate-800 p-6 rounded-[2rem] shadow-[0_2px_12px_rgba(0,0,0,0.02)] border border-gray-100 dark:border-slate-705/35">
        <div className="flex items-center space-x-4">
          <div className="w-16 h-16 rounded-2xl bg-orange-100 dark:bg-orange-950/40 flex items-center justify-center text-orange-600 dark:text-orange-400 border border-orange-200 dark:border-orange-900/30 shrink-0">
            <ChefHat className="w-9 h-9" />
          </div>
          <div>
            <h1 className="text-3xl font-black text-gray-900 dark:text-white tracking-tight">
              {isSw ? 'Usimamizi wa Jikoni' : 'Kitchen Management'}
            </h1>
            <p className="text-gray-500 dark:text-gray-400 text-sm sm:text-base">
              {isSw 
                ? 'Weka vyakula na vinywaji kuwa Kipo au Kimeisha ili wahudumu wajue mara moja' 
                : 'Set food and drink items as available or sold out to update servers instantly'}
            </p>
          </div>
        </div>
        
        {/* Category filters */}
        <div className="flex items-center">
          <select
            value={selectedCategoryId}
            onChange={(e) => setSelectedCategoryId(e.target.value)}
            className="px-4 py-2.5 bg-gray-50 dark:bg-slate-900 hover:bg-gray-100 dark:hover:bg-slate-800 text-gray-700 dark:text-gray-300 font-bold rounded-xl outline-none border border-gray-200 dark:border-slate-700 text-sm transition-colors cursor-pointer appearance-none px-8 pr-12 relative"
            style={{ backgroundImage: `url("data:image/svg+xml;utf8,<svg fill='none' stroke='%236B7280' stroke-width='2' viewBox='0 0 24 24' xmlns='http://www.w3.org/2000/svg'><path stroke-linecap='round' stroke-linejoin='round' d='M19 9l-7 7-7-7'></path></svg>")`, backgroundPosition: 'right 16px center', backgroundSize: '16px', backgroundRepeat: 'no-repeat' }}
          >
            <option value="all">{isSw ? 'Makundi Yote' : 'All Categories'}</option>
            {categories.map(c => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Search Input */}
      <div className="relative max-w-md">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
        <input 
          type="text" 
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder={isSw ? 'Tafuta chakula au kinywaji...' : 'Search food or beverage...'}
          className="w-full pl-12 pr-4 py-3.5 bg-white dark:bg-slate-800 border border-gray-100 dark:border-slate-700 rounded-2xl text-base focus:ring-2 focus:ring-orange-500 outline-none text-gray-900 dark:text-white shadow-sm transition-all"
        />
        {searchTerm && (
          <button 
            onClick={() => setSearchTerm('')} 
            className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400 hover:text-gray-600 dark:hover:text-white"
          >
            {isSw ? 'Futa' : 'Clear'}
          </button>
        )}
      </div>

      {/* Grid of Food Items */}
      {filteredProducts.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {filteredProducts.map(product => {
            const isAvailable = product.isAvailable !== false; // Default is true if undefined
            const cat = categories.find(c => c.id === product.categoryId);
            
            return (
              <div 
                key={product.id} 
                className={`bg-white dark:bg-slate-800 rounded-3xl p-5 border border-gray-100 dark:border-slate-700/60 shadow-[0_2px_12px_rgba(0,0,0,0.03)] flex flex-col justify-between hover:shadow-md transition-all relative overflow-hidden group ${
                  !isAvailable ? 'opacity-80' : ''
                }`}
              >
                {/* Available/Kimeisha Stripe indicator on top */}
                <div className={`absolute top-0 left-0 right-0 h-1.5 ${isAvailable ? 'bg-emerald-500' : 'bg-rose-500'}`} />

                <div>
                  <div className="flex justify-between items-start gap-2 mb-3">
                    <span className="text-[10px] uppercase font-bold tracking-widest px-2.5 py-1 rounded-full bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-800 text-gray-500 dark:text-gray-400 flex items-center gap-1">
                      <Tag className="w-3 h-3" />
                      {cat?.name || (isSw ? 'Hakuna Kundi' : 'Uncategorized')}
                    </span>
                    
                    {/* Status Badge */}
                    <span className={`text-[11px] font-black uppercase px-2.5 py-1 rounded-md flex items-center gap-1.5 ${
                      isAvailable 
                        ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-800' 
                        : 'bg-rose-50 dark:bg-rose-900/20 text-rose-600 dark:text-rose-400 border border-rose-100 dark:border-rose-800'
                    }`}>
                      {isAvailable ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {isSw ? 'KIPO' : 'AVAILABLE'}
                        </>
                      ) : (
                        <>
                          <XCircle className="w-3.5 h-3.5" />
                          {isSw ? 'KIMEISHA' : 'SOLD OUT'}
                        </>
                      )}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-bold text-gray-900 dark:text-white text-lg tracking-tight leading-snug group-hover:text-orange-500 transition-colors">
                      {product.name}
                    </h3>
                    {(product.menuItemType === 'DRINK' || (!product.menuItemType && /drink|beverage|vinywaji|kinywaji|juice|soda|water|maji|coffee|tea|beer|wine/i.test(`${cat?.name || ''} ${product.name}`))) ? (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300">
                        {isSw ? 'Kinywaji' : 'Drink'}
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-100 dark:bg-orange-900/40 text-orange-700 dark:text-orange-300">
                        {isSw ? 'Chakula' : 'Food'}
                      </span>
                    )}
                  </div>
                  
                  {product.trackStock && (
                    <p className="text-xs text-gray-400 dark:text-gray-500 mt-1 flex items-center gap-1.5 font-mono">
                      <PackageCheck className="w-3.5 h-3.5" />
                      {isSw ? `Stoki ya Sasa: ${product.stock}` : `Current Stock: ${product.stock}`}
                    </p>
                  )}
                </div>

                <div className="mt-6 pt-4 border-t border-gray-50 dark:border-slate-700/55 flex flex-col gap-2">
                  <div className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">
                    {isSw ? 'Badili Hali ya Upishi' : 'Change Kitchen Status'}
                  </div>
                  
                  <div className="grid grid-cols-2 gap-2">
                    {/* Set Available Button */}
                    <button 
                      disabled={updatingId === product.id}
                      onClick={() => handleToggleAvailability(product, true)}
                      className={`py-2 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1 ${
                        isAvailable 
                          ? 'bg-emerald-500 text-white shadow-sm shadow-emerald-500/20' 
                          : 'bg-gray-100 dark:bg-slate-700 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 text-gray-600 dark:text-gray-400 hover:text-emerald-600 dark:hover:text-emerald-400 font-semibold'
                      }`}
                    >
                      {updatingId === product.id && isAvailable ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      <span>{isSw ? 'Kipo (Avail)' : 'Kipo (Avail)'}</span>
                    </button>

                    {/* Set Sold Out Button */}
                    <button 
                      disabled={updatingId === product.id}
                      onClick={() => handleToggleAvailability(product, false)}
                      className={`py-2 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1 ${
                        !isAvailable 
                          ? 'bg-rose-500 text-white shadow-sm shadow-rose-500/20' 
                          : 'bg-gray-100 dark:bg-slate-700 hover:bg-rose-50 dark:hover:bg-rose-900/20 text-gray-600 dark:text-gray-400 hover:text-rose-600 dark:hover:text-rose-400 font-semibold'
                      }`}
                    >
                      {updatingId === product.id && !isAvailable ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5" />
                      )}
                      <span>{isSw ? 'Kimeisha' : 'Sold Out'}</span>
                    </button>
                  </div>
                </div>

              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-800 rounded-[2rem] p-16 text-center border border-gray-100 dark:border-slate-700 max-w-xl mx-auto shadow-sm">
          <AlertCircle className="w-16 h-16 text-gray-300 dark:text-slate-600 mx-auto mb-4" />
          <h3 className="text-xl font-bold text-gray-900 dark:text-white">
            {isSw ? 'Hakuna vyakula vilivyopatikana' : 'No menu items found'}
          </h3>
          <p className="text-gray-500 dark:text-gray-400 mt-2">
            {isSw 
              ? 'Tafadhali jaribu kutafuta kwa neno lingine au badilisha kundi la chakula.' 
              : 'Please try searching for another term or change your category filter.'}
          </p>
        </div>
      )}
    </div>
  );
};

export default Kitchen;
