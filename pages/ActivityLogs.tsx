
import React, { useState, useMemo, useEffect } from 'react';
import { useStore } from '../context/StoreContext';
import { LogType } from '../types';
import { ScrollText, Search, Filter, ChevronDown, User, Calendar, List, ChevronLeft, ChevronRight } from 'lucide-react';

const ActivityLogs: React.FC = () => {
  const { logs, users, getLocalDate } = useStore();
  const [searchTerm, setSearchTerm] = useState('');
  
  // Date Filtering - defaults using helper
  const today = new Date();
  const [startDate, setStartDate] = useState(getLocalDate(today));
  const [endDate, setEndDate] = useState(getLocalDate(today));

  // Dropdown Filtering
  const [selectedUser, setSelectedUser] = useState('all');
  const [selectedType, setSelectedType] = useState('all');
  
  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState<number | 'all'>(20);

  // Reset page when filters change
  useEffect(() => {
      setCurrentPage(1);
  }, [startDate, endDate, selectedUser, selectedType, searchTerm, itemsPerPage]);

  const filteredLogs = useMemo(() => {
    return logs.filter(log => {
      // Convert UTC log timestamp to correct comparison string using helper
      const lDate = new Date(log.timestamp);
      const logDateStr = getLocalDate(lDate);
      
      const isDateMatch = logDateStr >= startDate && logDateStr <= endDate;
      
      const isUserMatch = selectedUser === 'all' || log.userId === selectedUser;
      const isTypeMatch = selectedType === 'all' || log.type === selectedType;
      
      const isSearchMatch = 
        log.description.toLowerCase().includes(searchTerm.toLowerCase()) || 
        log.userName.toLowerCase().includes(searchTerm.toLowerCase());

      return isDateMatch && isUserMatch && isTypeMatch && isSearchMatch;
    }).sort((a,b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [logs, startDate, endDate, selectedUser, selectedType, searchTerm, getLocalDate]);

  // Pagination Calculation
  const totalPages = itemsPerPage === 'all' ? 1 : Math.ceil(filteredLogs.length / itemsPerPage);
  const startIndex = itemsPerPage === 'all' ? 0 : (currentPage - 1) * itemsPerPage;
  const displayLogs = itemsPerPage === 'all' ? filteredLogs : filteredLogs.slice(startIndex, startIndex + itemsPerPage);

  const logTypes: LogType[] = ['AUTH', 'INVENTORY', 'SALES', 'USER_MGMT', 'SETTINGS', 'EXPENSE', 'CUSTOMER', 'SYSTEM'];

  const getTypeColor = (type: LogType) => {
    switch (type) {
        case 'AUTH': return 'bg-purple-100 text-purple-700';
        case 'INVENTORY': return 'bg-green-100 text-green-700';
        case 'SALES': return 'bg-blue-100 text-blue-700';
        case 'USER_MGMT': return 'bg-orange-100 text-orange-700';
        case 'SETTINGS': return 'bg-gray-100 text-gray-700';
        case 'EXPENSE': return 'bg-red-100 text-red-700';
        default: return 'bg-gray-50 text-gray-600';
    }
  };

  return (
    <div className="px-3 sm:px-4 md:px-5 py-4 space-y-5 md:space-y-6 w-full">
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-6">
        <div>
          <h1 className="text-4xl font-bold text-gray-900 tracking-tight">Activity Logs</h1>
          <p className="text-gray-500 mt-2 text-lg">Audit trail of all system actions and events</p>
        </div>
      </div>

      <div className="bg-white rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] overflow-hidden border border-gray-100">
         {/* Toolbar */}
         <div className="p-4 border-b border-gray-100 flex flex-col lg:flex-row items-center gap-4 bg-gray-50/50 backdrop-blur-xl">
             <div className="relative flex-1 max-w-md w-full">
                <Search className="absolute left-3 top-2.5 w-5 h-5 text-gray-400" />
                <input
                    type="text"
                    placeholder="Search logs..."
                    className="w-full pl-10 pr-4 py-2.5 bg-[#E3E3E8] border-none rounded-xl text-gray-900 placeholder-gray-500 focus:bg-white focus:ring-2 focus:ring-[#007AFF] outline-none transition-all"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                />
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
                
                <div className="relative group w-full sm:w-auto">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400"><List className="w-4 h-4" /></div>
                    <select value={itemsPerPage} onChange={(e) => setItemsPerPage(e.target.value === 'all' ? 'all' : Number(e.target.value))} className="appearance-none bg-white border border-gray-200 text-gray-700 text-sm font-semibold rounded-xl pl-9 pr-8 py-2.5 outline-none focus:ring-2 focus:ring-[#007AFF] transition-all cursor-pointer min-w-[120px]">
                        <option value={10}>10 items</option>
                        <option value={20}>20 items</option>
                        <option value={30}>30 items</option>
                        <option value="all">All items</option>
                    </select>
                    <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                {/* User Filter */}
                <div className="relative group w-full sm:w-auto">
                    <select 
                        value={selectedUser}
                        onChange={(e) => setSelectedUser(e.target.value)}
                        className="w-full sm:w-auto appearance-none bg-white border border-gray-200 text-gray-700 text-sm font-semibold rounded-xl pl-4 pr-8 py-2.5 outline-none focus:ring-2 focus:ring-[#007AFF] transition-all cursor-pointer min-w-[150px]"
                    >
                        <option value="all">All Users</option>
                        {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                    <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                {/* Type Filter */}
                <div className="relative group w-full sm:w-auto">
                    <select 
                        value={selectedType}
                        onChange={(e) => setSelectedType(e.target.value)}
                        className="w-full sm:w-auto appearance-none bg-white border border-gray-200 text-gray-700 text-sm font-semibold rounded-xl pl-4 pr-8 py-2.5 outline-none focus:ring-2 focus:ring-[#007AFF] transition-all cursor-pointer min-w-[150px]"
                    >
                        <option value="all">All Activities</option>
                        {logTypes.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                    <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                <div className="w-full sm:w-px h-px sm:h-6 bg-gray-200"></div>

                {/* Date Filter */}
                <div className="flex items-center space-x-2 w-full sm:w-auto">
                    <div className="flex-1 sm:flex-none flex items-center space-x-3 px-3 py-2.5 bg-white rounded-xl border border-gray-200 hover:bg-gray-50 transition-colors">
                        <input 
                            type="date" 
                            value={startDate}
                            onChange={(e) => setStartDate(e.target.value)}
                            className="bg-transparent text-sm font-semibold text-gray-700 outline-none cursor-pointer w-full"
                        />
                    </div>
                    <span className="text-gray-400">-</span>
                    <div className="flex-1 sm:flex-none flex items-center space-x-3 px-3 py-2.5 bg-white rounded-xl border border-gray-200 hover:bg-gray-50 transition-colors">
                        <input 
                            type="date" 
                            value={endDate}
                            onChange={(e) => setEndDate(e.target.value)}
                            className="bg-transparent text-sm font-semibold text-gray-700 outline-none cursor-pointer w-full"
                        />
                    </div>
                </div>
            </div>
         </div>

         {/* List */}
         <div className="overflow-x-auto">
             <table className="w-full text-left text-sm">
                 <thead className="bg-gray-50/80 text-gray-500 font-semibold text-xs uppercase tracking-wider border-b border-gray-100">
                     <tr>
                         <th className="px-6 py-4 pl-8">Timestamp</th>
                         <th className="px-6 py-4">User</th>
                         <th className="px-6 py-4">Activity Type</th>
                         <th className="px-6 py-4 w-1/2">Description</th>
                     </tr>
                 </thead>
                 <tbody className="divide-y divide-gray-100">
                     {displayLogs.map(log => (
                         <tr key={log.id} className="hover:bg-gray-50/50 transition-colors">
                             <td className="px-6 py-4 pl-8 text-gray-600 font-medium whitespace-nowrap">
                                <div className="flex flex-col">
                                    <span className="text-gray-900 font-bold">{new Date(log.timestamp).toLocaleDateString()}</span>
                                    <span className="text-xs text-gray-400">{new Date(log.timestamp).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit', second:'2-digit'})}</span>
                                </div>
                             </td>
                             <td className="px-6 py-4">
                                <div className="flex items-center space-x-3">
                                    <div className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center text-xs font-bold text-gray-600">
                                        {log.userName.charAt(0)}
                                    </div>
                                    <span className="font-semibold text-gray-900">{log.userName}</span>
                                </div>
                             </td>
                             <td className="px-6 py-4">
                                 <span className={`inline-flex items-center px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wide ${getTypeColor(log.type)}`}>
                                     {log.type}
                                 </span>
                             </td>
                             <td className="px-6 py-4 text-gray-600 font-medium">
                                 {log.description}
                             </td>
                         </tr>
                     ))}
                     {filteredLogs.length === 0 && (
                         <tr>
                             <td colSpan={4} className="p-16 text-center text-gray-400">
                                <div className="w-16 h-16 bg-gray-50 rounded-full flex items-center justify-center mx-auto mb-4">
                                     <ScrollText className="w-8 h-8 text-gray-300" />
                                </div>
                                 No logs found matching your filters.
                             </td>
                         </tr>
                     )}
                 </tbody>
             </table>
         </div>
         {/* Pagination Footer */}
         {itemsPerPage !== 'all' && filteredLogs.length > 0 && (
            <div className="flex justify-between items-center px-6 py-4 border-t border-gray-100 bg-gray-50/50 no-print">
                <span className="text-xs text-gray-500 font-medium">
                    Showing {startIndex + 1} to {Math.min(startIndex + itemsPerPage, filteredLogs.length)} of {filteredLogs.length} entries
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

export default ActivityLogs;