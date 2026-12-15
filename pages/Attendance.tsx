import React, { useState } from 'react';
import { useStore } from '../context/StoreContext';
import { AttendanceRecord } from '../types';
import { 
  Calendar, Clock, UserCheck, Search, Filter, 
  ArrowRight, CheckCircle, Clock3, AlertOctagon, Printer, Plus, ChevronLeft, ChevronRight
} from 'lucide-react';

const Attendance: React.FC = () => {
  const { 
    attendanceRecords, 
    addAttendanceRecord, 
    updateAttendanceRecord, 
    settings,
    users,
    employees,
    showAlert
  } = useStore();

  const isSw = settings.language === 'sw';

  // Filters state
  const [nameFilter, setNameFilter] = useState('');
  
  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  
  // Date filter helper defaults to 30 days ago up to today
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  const [dateFrom, setDateFrom] = useState(thirtyDaysAgo.toISOString().split('T')[0]);
  const [dateTo, setDateTo] = useState(new Date().toISOString().split('T')[0]);

  // Modal to add a manual correction attendance log
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [manualForm, setManualForm] = useState({
    userId: '',
    employeeName: '',
    date: new Date().toISOString().split('T')[0],
    signInTime: '08:00',
    signOutTime: '17:00',
    status: 'PRESENT' as 'PRESENT' | 'ABSENT'
  });

  const getLocalDateString = (isoString?: string) => {
    if (!isoString) return '—';
    try {
      const date = new Date(isoString);
      return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return isoString;
    }
  };

  const calculateHoursWorked = (start?: string, end?: string) => {
    if (!start || !end) return '—';
    try {
      const ms = new Date(end).getTime() - new Date(start).getTime();
      const mins = Math.floor(ms / (1000 * 60));
      const hrs = Math.floor(mins / 60);
      const remainingMins = mins % 60;
      return `${hrs}h ${remainingMins}m`;
    } catch {
      return '—';
    }
  };

  // Compile full candidates rosters for dropdown choice
  const rosterCandidates = [
    ...users.map(u => ({ id: u.id, name: u.name })),
    ...employees.map(e => ({ id: e.id, name: e.name }))
  ];

  // Retrieve unique list
  const uniqueCandidates = rosterCandidates.filter(
    (val, idx, self) => self.findIndex(t => t.id === val.id) === idx
  );

  const handleCandidateChange = (id: string) => {
    const found = uniqueCandidates.find(c => c.id === id);
    setManualForm({
      ...manualForm,
      userId: id,
      employeeName: found ? found.name : ''
    });
  };

  const handleAddManualRecord = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualForm.userId || !manualForm.employeeName) {
      showAlert(
        isSw ? 'Makosa' : 'Unselected Employee',
        isSw ? 'Tafadhali chagua mfanyakazi kwanza.' : 'Please select an employee first.'
      );
      return;
    }

    const startDateTime = new Date(`${manualForm.date}T${manualForm.signInTime}`).toISOString();
    const endDateTime = manualForm.signOutTime 
      ? new Date(`${manualForm.date}T${manualForm.signOutTime}`).toISOString() 
      : undefined;

    const newRec: AttendanceRecord = {
      id: 'ATT_' + Math.random().toString(36).substr(2, 9),
      userId: manualForm.userId,
      employeeName: manualForm.employeeName,
      date: manualForm.date,
      signInTime: startDateTime,
      signOutTime: endDateTime,
      status: manualForm.status
    };

    addAttendanceRecord(newRec);
    setIsModalOpen(false);
    showAlert(
      isSw ? 'Imerekodiwa' : 'Attendance Log Added',
      isSw ? 'Kumbukumbu ya mahudhurio imeandikwa kikamilifu.' : 'Attendance record has been added successfully.'
    );
  };

  // Filter implementation
  const filteredRecords = attendanceRecords.filter(record => {
    // 1. Name Filter
    if (nameFilter.trim()) {
      const query = nameFilter.toLowerCase();
      if (!record.employeeName.toLowerCase().includes(query)) return false;
    }

    // 2. Date From Filter
    if (dateFrom && record.date < dateFrom) return false;

    // 3. Date To Filter
    if (dateTo && record.date > dateTo) return false;

    return true;
  });

  // Reset pagination when search/filters change
  React.useEffect(() => {
    setCurrentPage(1);
  }, [nameFilter, dateFrom, dateTo, pageSize]);

  // Sorted and Paginated records
  const sortedRecords = React.useMemo(() => {
    return [...filteredRecords].sort((a, b) => b.date.localeCompare(a.date));
  }, [filteredRecords]);

  const paginatedRecords = React.useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedRecords.slice(start, start + pageSize);
  }, [sortedRecords, currentPage, pageSize]);

  const totalPages = React.useMemo(() => {
    return Math.ceil(filteredRecords.length / pageSize) || 1;
  }, [filteredRecords, pageSize]);

  const printReport = () => {
    window.print();
  };

  // Summary counts for dashboard overview
  const todaySlashStr = new Date().toISOString().split('T')[0];
  const todayRecords = attendanceRecords.filter(r => r.date === todaySlashStr);
  const presentToday = todayRecords.filter(r => r.status === 'PRESENT').length;
  const activeDutyCount = todayRecords.filter(r => r.status === 'PRESENT' && !r.signOutTime).length;
  const absentCount = todayRecords.filter(r => r.status === 'ABSENT').length;

  return (
    <div className="px-3 sm:px-4 md:px-5 py-4 space-y-5 font-sans text-gray-800 dark:text-gray-100 h-full w-full">
      {/* Header and print button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900 dark:text-white flex items-center space-x-2">
            <UserCheck className="w-8 h-8 text-amber-500" />
            <span>{isSw ? 'Usimamizi wa Mahudhurio' : 'Staff Attendance Tracker'}</span>
          </h2>
          <p className="text-gray-500 dark:text-gray-400 text-sm mt-1">
            {isSw 
              ? 'Fuatilia saa za kazi za wafanyakazi, waliopo kazini kwa sasa, tarehe za kusaini kuingia na kutoka kazini.' 
              : 'Monitor clock-in/out stamps, analyze logs, filter by names, and check active duty counts.'}
          </p>
        </div>

        <div className="flex gap-2 w-full sm:w-auto">
          <button
            onClick={() => setIsModalOpen(true)}
            className="flex-1 sm:flex-initial bg-[#007AFF] hover:bg-blue-600 dark:bg-blue-600 text-white font-bold py-2.5 px-4 rounded-xl text-xs uppercase transition shadow-sm flex items-center justify-center space-x-2"
          >
            <Plus className="w-4 h-4" />
            <span>{isSw ? 'Ingiza Mahudhurio' : 'Manual Entry'}</span>
          </button>
          
          <button
            onClick={printReport}
            className="flex-1 sm:flex-initial bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-705 text-gray-700 dark:text-gray-300 py-2.5 px-4 rounded-xl text-xs font-bold uppercase transition"
          >
            <Printer className="w-4 h-4" />
            <span>{isSw ? 'Chapa' : 'Print'}</span>
          </button>
        </div>
      </div>

      {/* KPI summaries */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="p-5 bg-white dark:bg-slate-900 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-sm flex items-center justify-between">
          <div>
            <div className="text-[10px] font-bold text-gray-400 uppercase tracking-widest leading-none">{isSw ? 'Walioingia LEO (Checked In)' : 'Checked In Today'}</div>
            <div className="text-3xl font-black mt-2 text-emerald-600 dark:text-emerald-400">{presentToday}</div>
            <div className="text-xs text-gray-400 mt-1">{isSw ? 'Waliorekodi kuingia kazini leo' : 'Total workers checked in'}</div>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/20 text-emerald-500 flex items-center justify-center">
            <CheckCircle className="w-6 h-6" />
          </div>
        </div>

        <div className="p-5 bg-white dark:bg-slate-900 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-sm flex items-center justify-between">
          <div>
            <div className="text-[10px] font-bold text-gray-400 uppercase tracking-widest leading-none">{isSw ? 'Waliopo Kazini Sasa' : 'Active Duty Right Now'}</div>
            <div className="text-3xl font-black mt-2 text-blue-600 dark:text-blue-400">{activeDutyCount}</div>
            <div className="text-xs text-gray-400 mt-1">{isSw ? 'Bado hawajasaini kuondoka' : 'Clocked in, checking-out outstanding'}</div>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/20 text-blue-500 flex items-center justify-center">
            <Clock3 className="w-6 h-6 animate-spin-slow" />
          </div>
        </div>

        <div className="p-5 bg-white dark:bg-slate-900 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-sm flex items-center justify-between">
          <div>
            <div className="text-[10px] font-bold text-gray-400 uppercase tracking-widest leading-none">{isSw ? 'Wasiokuwepo (Absent/Missed)' : 'Employees Absent Today'}</div>
            <div className="text-3xl font-black mt-2 text-red-500">{absentCount}</div>
            <div className="text-xs text-gray-400 mt-1">{isSw ? 'Hawajasaini na wamepitisha muda' : 'Missed attendance roster'}</div>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-red-50 dark:bg-red-950/20 text-red-500 flex items-center justify-center">
            <AlertOctagon className="w-6 h-6 animate-pulse" />
          </div>
        </div>
      </div>

      {/* Interactive Filters Panel */}
      <div className="p-5 bg-white dark:bg-slate-900 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-sm">
        <h3 className="text-xs font-bold uppercase text-gray-400 tracking-wider mb-4 flex items-center space-x-1.5">
          <Filter className="w-4 h-4" />
          <span>{isSw ? 'Vichungi na Tafuta' : 'Search and Date Filtering'}</span>
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Name search filter */}
          <div>
            <label className="block text-[10px] font-bold uppercase text-gray-400 tracking-wider mb-1">
              {isSw ? 'Jina la Mfanyakazi' : 'Staff Name'}
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder={isSw ? 'Andika jina...' : 'Type name here...'}
                value={nameFilter}
                onChange={(e) => setNameFilter(e.target.value)}
                className="w-full bg-gray-50 dark:bg-slate-800 pl-9 pr-4 py-2 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 border border-gray-200 dark:border-slate-700 text-gray-900 dark:text-white"
              />
            </div>
          </div>

          {/* From date */}
          <div>
            <label className="block text-[10px] font-bold uppercase text-gray-400 tracking-wider mb-1">
              {isSw ? 'Kuanzia Tarehe' : 'Date From'}
            </label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full bg-gray-50 dark:bg-slate-800 py-2 px-4 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 border border-gray-200 dark:border-slate-700 text-gray-900 dark:text-white font-semibold"
            />
          </div>

          {/* To date */}
          <div>
            <label className="block text-[10px] font-bold uppercase text-gray-400 tracking-wider mb-1">
              {isSw ? 'Hadi Tarehe' : 'Date To'}
            </label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full bg-gray-50 dark:bg-slate-800 py-2 px-4 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 border border-gray-200 dark:border-slate-700 text-gray-900 dark:text-white font-semibold"
            />
          </div>
        </div>
      </div>

      {/* Logs Roster table */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between">
          <h3 className="font-extrabold text-sm uppercase tracking-wider text-gray-900 dark:text-white">
            {isSw ? 'Maelezo ya Mahudhurio ya Wafanyakazi' : 'Attendance Logging Registry'}
          </h3>
          <span className="text-xs bg-gray-100 dark:bg-slate-800 font-bold px-3 py-1 rounded-full text-gray-500">
            {filteredRecords.length} records
          </span>
        </div>

        {filteredRecords.length === 0 ? (
          <div className="p-16 text-center">
            <Clock className="w-16 h-16 text-gray-200 dark:text-slate-800 mx-auto animate-pulse mb-4" />
            <h4 className="text-base font-bold text-gray-500">{isSw ? 'Hakuna kumbukumbu za mahudhurio zilizopatikana' : 'No attendance logs matched your filter ranges.'}</h4>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50 dark:bg-slate-800/50 text-[10px] font-black uppercase text-gray-400 tracking-wider border-b border-gray-150 dark:border-slate-800">
                  <th className="py-4 px-6">{isSw ? 'Tarehe' : 'Date'}</th>
                  <th className="py-4 px-6">{isSw ? 'Jina la Mfanyakazi' : 'Employee Name'}</th>
                  <th className="py-4 px-6 text-center">{isSw ? 'Muda wa Kuingia (Sign In)' : 'Clock In Time'}</th>
                  <th className="py-4 px-6 text-center">{isSw ? 'Muda wa Kutoka (Sign Out)' : 'Clock Out Time'}</th>
                  <th className="py-4 px-6 text-right">{isSw ? 'Masaa ya Kazi' : 'Duty Hours'}</th>
                  <th className="py-4 px-6 text-center">{isSw ? 'Hali' : 'Status'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-105 dark:divide-slate-800 text-sm">
                {paginatedRecords.map(rec => {
                  const isPresent = rec.status === 'PRESENT';
                  return (
                    <tr key={rec.id} className="hover:bg-gray-50/50 dark:hover:bg-slate-800/20 transition-colors">
                      <td className="py-4 px-6 font-bold text-gray-900 dark:text-white">
                        {new Date(rec.date).toLocaleDateString([], { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' })}
                      </td>
                      
                      <td className="py-4 px-6 font-semibold text-gray-800 dark:text-gray-200">
                        {rec.employeeName}
                      </td>

                      <td className="py-4 px-6 text-center font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        {getLocalDateString(rec.signInTime)}
                      </td>

                      <td className="py-4 px-6 text-center font-mono font-bold text-blue-500">
                        {getLocalDateString(rec.signOutTime)}
                      </td>

                      <td className="py-4 px-6 text-right font-semibold font-mono text-xs">
                        {calculateHoursWorked(rec.signInTime, rec.signOutTime)}
                      </td>

                      <td className="py-4 px-6 text-center">
                        {isPresent ? (
                          <span className="py-1 px-2.5 bg-emerald-100 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400 text-[10px] font-black rounded-full uppercase">
                            {isSw ? 'Yupo' : 'Present'}
                          </span>
                        ) : (
                          <span className="py-1 px-2.5 bg-red-100 dark:bg-red-950/20 text-red-500 text-[10px] font-black rounded-full uppercase">
                            {isSw ? 'Hapo' : 'Absent'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Controls bar */}
        {filteredRecords.length > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-4 border-t border-gray-100 dark:border-slate-800 bg-gray-50/20 dark:bg-slate-900/10 rounded-b-3xl">
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-500 dark:text-gray-400 font-medium">
                {isSw ? 'Mistari kwa kila ukurasa:' : 'Rows per page:'}
              </span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-750 rounded-xl px-3 py-1.5 text-xs font-bold text-gray-700 dark:text-gray-300 focus:outline-none"
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={30}>30</option>
              </select>
              <span className="text-xs text-gray-450 dark:text-gray-550 ml-2 font-semibold">
                {isSw 
                  ? `Inaonyesha ${(currentPage - 1) * pageSize + 1}-${Math.min(currentPage * pageSize, filteredRecords.length)} kati ya ${filteredRecords.length}`
                  : `Showing ${(currentPage - 1) * pageSize + 1}-${Math.min(currentPage * pageSize, filteredRecords.length)} of ${filteredRecords.length}`}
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
                {isSw ? `Ukurasa ${currentPage} wa ${totalPages}` : `Page ${currentPage} of ${totalPages}`}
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
        )}
      </div>

      {/* ----------------- MODAL: MANUAL ATTENDANCE log ENTRY ----------------- */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[9999] p-4 text-left font-sans">
          <form
            onSubmit={handleAddManualRecord}
            className="bg-white dark:bg-slate-900 rounded-[2rem] shadow-2xl max-w-md w-full overflow-hidden border border-gray-100 dark:border-slate-800"
          >
            <div className="p-6 border-b border-gray-100 dark:border-slate-800">
              <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                {isSw ? 'Weka Kurekebisha Mahudhurio' : 'Correction Attendance Entry'}
              </h3>
              <p className="text-gray-400 text-xs mt-1">{isSw ? 'Tumia fomu hii kusahihisha au kuingiza records kwa mkono.' : 'Use this form to insert historical or missing punches manually.'}</p>
            </div>

            <div className="p-6 space-y-4">
              {/* Select candidate */}
              <div>
                <label className="block text-[10px] font-bold uppercase text-gray-400 tracking-wider mb-1">
                  {isSw ? 'Chagua Mfanyakazi / Mtumiaji' : 'Select Employee'} *
                </label>
                <select
                  required
                  value={manualForm.userId}
                  onChange={(e) => handleCandidateChange(e.target.value)}
                  className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 py-2.5 px-4 rounded-xl text-sm text-gray-900 dark:text-white focus:outline-none"
                >
                  <option value="">-- {isSw ? 'Chagua Mfanyakazi' : 'Select Staff'} --</option>
                  {uniqueCandidates.map(u => (
                    <option key={u.id} value={u.id}>{u.name}</option>
                  ))}
                </select>
              </div>

              {/* Date */}
              <div>
                <label className="block text-[10px] font-bold uppercase text-gray-400 tracking-wider mb-1">
                  {isSw ? 'Tarehe' : 'Date'} *
                </label>
                <input
                  type="date"
                  required
                  value={manualForm.date}
                  onChange={(e) => setManualForm({ ...manualForm, date: e.target.value })}
                  className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 py-2.5 px-4 rounded-xl text-sm text-gray-900 dark:text-white"
                />
              </div>

              {/* Punch-In & Punch-Out times */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-gray-400 tracking-wider mb-1">
                    {isSw ? 'Saa ya Kuingia' : 'Punch In Local Time'}
                  </label>
                  <input
                    type="time"
                    required
                    value={manualForm.signInTime}
                    onChange={(e) => setManualForm({ ...manualForm, signInTime: e.target.value })}
                    className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 py-2.5 px-4 rounded-xl text-sm text-gray-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-gray-400 tracking-wider mb-1">
                    {isSw ? 'Saa ya Kutoka' : 'Punch Out Local Time'}
                  </label>
                  <input
                    type="time"
                    value={manualForm.signOutTime}
                    onChange={(e) => setManualForm({ ...manualForm, signOutTime: e.target.value })}
                    className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 py-2.5 px-4 rounded-xl text-sm text-gray-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Presence status */}
              <div>
                <label className="block text-[10px] font-bold uppercase text-gray-400 tracking-wider mb-1">
                  {isSw ? 'Hali' : 'Status Rating'}
                </label>
                <div className="flex space-x-4">
                  <label className="flex items-center space-x-2 text-sm text-gray-700 dark:text-gray-300">
                    <input
                      type="radio"
                      name="status"
                      checked={manualForm.status === 'PRESENT'}
                      onChange={() => setManualForm({ ...manualForm, status: 'PRESENT' })}
                    />
                    <span>{isSw ? 'Yupo (Present)' : 'Present'}</span>
                  </label>
                  
                  <label className="flex items-center space-x-2 text-sm text-gray-700 dark:text-gray-300">
                    <input
                      type="radio"
                      name="status"
                      checked={manualForm.status === 'ABSENT'}
                      onChange={() => setManualForm({ ...manualForm, status: 'ABSENT' })}
                    />
                    <span>{isSw ? 'Hayupo (Absent)' : 'Absent'}</span>
                  </label>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 bg-gray-50 dark:bg-slate-850 border-t border-gray-150 dark:border-slate-800 flex space-x-3 justify-end">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="py-2.5 px-4 border border-gray-200 dark:border-slate-750 rounded-xl text-sm font-semibold text-gray-500 hover:bg-gray-100 transition"
              >
                {isSw ? 'Ghairi' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="py-2.5 px-5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-sm font-bold shadow transition"
              >
                {isSw ? 'Hifadhi Record' : 'Log Attendance'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default Attendance;
