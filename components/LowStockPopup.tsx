
import React, { useState } from 'react';
import { useStore } from '../context/StoreContext';
import { AlertTriangle, X, Clock } from 'lucide-react';

const LowStockPopup: React.FC = () => {
  const { products } = useStore();
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'STOCK' | 'EXPIRY'>('STOCK');

  // Filter products with stock <= threshold (default 10)
  const lowStockItems = products.filter(p => p.stock <= (p.lowStockThreshold || 10));

  // Filter products nearing expiry
  const expiringItems = products.filter(p => {
      if (!p.expiryDate) return false;
      const today = new Date();
      const expiry = new Date(p.expiryDate);
      
      // Calculate difference in days
      const diffTime = expiry.getTime() - today.getTime();
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
      
      // Check if within threshold (default 30 if not set) AND not already way past expired (e.g. kept for records)
      // Though ideally we show expired too. Let's show anything less than threshold.
      const threshold = p.expiryAlertThreshold || 30;
      return diffDays <= threshold;
  }).sort((a,b) => new Date(a.expiryDate!).getTime() - new Date(b.expiryDate!).getTime());

  const totalAlerts = lowStockItems.length + expiringItems.length;

  if (totalAlerts === 0) return null;

  return (
    <>
      {/* Top Right Floating Indicator */}
      <div className="fixed top-4 right-6 z-50 flex flex-col items-end">
        <button 
            onClick={() => setIsOpen(!isOpen)}
            className={`
                group relative flex items-center space-x-3 px-4 py-2.5 rounded-full shadow-lg transition-all duration-300 ease-out border backdrop-blur-xl
                ${isOpen 
                    ? 'bg-red-500 border-red-400 text-white' 
                    : 'bg-white/90 border-red-100 text-gray-800 hover:bg-white'
                }
            `}
        >
            <div className="relative">
                <AlertTriangle className={`w-5 h-5 ${isOpen ? 'text-white' : 'text-red-500'}`} />
                {/* Blinking Dot Animation */}
                {!isOpen && (
                    <span className="absolute -top-0.5 -right-0.5 flex h-3 w-3">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500 border-2 border-white"></span>
                    </span>
                )}
            </div>
            
            <div className="flex flex-col items-start leading-none text-left">
                <span className={`text-[10px] font-bold uppercase tracking-wide ${isOpen ? 'text-red-100' : 'text-gray-400'}`}>Alerts</span>
                <span className={`text-sm font-bold ${isOpen ? 'text-white' : 'text-gray-900'}`}>Attention Needed</span>
            </div>

            <div className={`
                flex items-center justify-center min-w-[1.5rem] h-6 px-1.5 rounded-full text-xs font-bold ml-2 transition-colors
                ${isOpen ? 'bg-white text-red-600' : 'bg-red-100 text-red-600'}
            `}>
                {totalAlerts}
            </div>
        </button>

        {/* Dropdown Details */}
        {isOpen && (
            <div className="mt-3 w-80 bg-white/90 backdrop-blur-xl border border-gray-200 shadow-2xl rounded-2xl overflow-hidden animate-in slide-in-from-top-2 fade-in duration-200 origin-top-right">
                
                {/* Tabs */}
                <div className="flex border-b border-gray-100">
                    <button 
                        onClick={() => setActiveTab('STOCK')}
                        className={`flex-1 py-3 text-xs font-bold uppercase tracking-wide transition-colors ${activeTab === 'STOCK' ? 'text-red-600 bg-red-50' : 'text-gray-500 hover:bg-gray-50'}`}
                    >
                        Low Stock ({lowStockItems.length})
                    </button>
                    <button 
                        onClick={() => setActiveTab('EXPIRY')}
                        className={`flex-1 py-3 text-xs font-bold uppercase tracking-wide transition-colors ${activeTab === 'EXPIRY' ? 'text-orange-600 bg-orange-50' : 'text-gray-500 hover:bg-gray-50'}`}
                    >
                        Expiry ({expiringItems.length})
                    </button>
                    <button 
                        onClick={() => setIsOpen(false)}
                        className="px-3 border-l border-gray-100 hover:bg-gray-100 text-gray-400"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>
                
                <div className="max-h-[350px] overflow-y-auto p-2 space-y-1">
                    {activeTab === 'STOCK' ? (
                        lowStockItems.length > 0 ? (
                            lowStockItems.map(p => (
                                <div key={p.id} className="flex items-center p-2 rounded-xl hover:bg-red-50 transition-colors group border border-transparent hover:border-red-100">
                                    <div className="w-10 h-10 rounded-lg bg-gray-100 overflow-hidden shrink-0 border border-gray-100">
                                        <img src={p.imageUrl} alt="" className="w-full h-full object-cover" />
                                    </div>
                                    <div className="ml-3 flex-1 min-w-0">
                                        <p className="text-sm font-semibold text-gray-900 truncate">{p.name}</p>
                                        <p className="text-xs text-gray-500 truncate">SKU: {p.sku}</p>
                                    </div>
                                    <div className={`px-2.5 py-1 rounded-lg text-xs font-bold ${p.stock === 0 ? 'bg-red-100 text-red-600' : 'bg-orange-100 text-orange-600'}`}>
                                        {p.stock} left
                                    </div>
                                </div>
                            ))
                        ) : (
                            <div className="p-8 text-center text-gray-400 text-xs">Stock levels are healthy.</div>
                        )
                    ) : (
                        expiringItems.length > 0 ? (
                            expiringItems.map(p => {
                                const daysLeft = Math.ceil((new Date(p.expiryDate!).getTime() - new Date().getTime()) / (1000 * 3600 * 24));
                                return (
                                    <div key={p.id} className="flex items-center p-2 rounded-xl hover:bg-orange-50 transition-colors group border border-transparent hover:border-orange-100">
                                        <div className="w-10 h-10 rounded-lg bg-gray-100 overflow-hidden shrink-0 border border-gray-100 flex items-center justify-center">
                                            {p.imageUrl && !p.imageUrl.includes('ui-avatars') ? (
                                                <img src={p.imageUrl} alt="" className="w-full h-full object-cover" />
                                            ) : (
                                                <Clock className="w-5 h-5 text-orange-400" />
                                            )}
                                        </div>
                                        <div className="ml-3 flex-1 min-w-0">
                                            <p className="text-sm font-semibold text-gray-900 truncate">{p.name}</p>
                                            <p className="text-xs text-gray-500 truncate">Expires: {new Date(p.expiryDate!).toLocaleDateString()}</p>
                                        </div>
                                        <div className={`px-2.5 py-1 rounded-lg text-xs font-bold ${daysLeft <= 0 ? 'bg-red-100 text-red-600' : 'bg-yellow-100 text-yellow-700'}`}>
                                            {daysLeft <= 0 ? 'Expired' : `${daysLeft} days`}
                                        </div>
                                    </div>
                                )
                            })
                        ) : (
                            <div className="p-8 text-center text-gray-400 text-xs">No expiring items found.</div>
                        )
                    )}
                </div>

                <div className="p-3 border-t border-gray-100 bg-gray-50/50 text-center">
                    <p className="text-[10px] text-gray-400 font-medium">
                        {activeTab === 'STOCK' ? 'Threshold: Variable (per product)' : 'Showing items nearing expiry'}
                    </p>
                </div>
            </div>
        )}
      </div>
    </>
  );
};

export default LowStockPopup;
