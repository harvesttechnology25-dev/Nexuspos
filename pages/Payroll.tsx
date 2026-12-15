import React, { useState } from 'react';
import { useStore } from '../context/StoreContext';
import { Employee, PayrollRecord } from '../types';
import { 
  Users, Banknote, Calendar, Plus, Search, 
  CheckCircle, AlertCircle, Edit, Trash2, Printer, Check, ChevronLeft, ChevronRight
} from 'lucide-react';

const Payroll: React.FC = () => {
  const { 
    employees, 
    payrollRecords, 
    settings, 
    addEmployee, 
    updateEmployee, 
    deleteEmployee, 
    addPayrollRecord, 
    updatePayrollRecord,
    showAlert,
    showConfirm,
    formatPrice
  } = useStore();

  const isSw = settings.language === 'sw';

  // Tabs: 'payroll' representation or 'employees' representation
  const [activeTab, setActiveTab] = useState<'payroll' | 'employees'>('payroll');

  // Month & Year Selection for Payroll
  const currentDate = new Date();
  const [selectedMonth, setSelectedMonth] = useState<number>(currentDate.getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState<number>(currentDate.getFullYear());

  // Search & Filter
  const [searchEmployeeQuery, setSearchEmployeeQuery] = useState('');

  // Pagination States
  const [payrollPage, setPayrollPage] = useState(1);
  const [payrollPageSize, setPayrollPageSize] = useState(10);
  const [directoryPage, setDirectoryPage] = useState(1);
  const [directoryPageSize, setDirectoryPageSize] = useState(10);

  // Modals Group
  const [isEmployeeModalOpen, setIsEmployeeModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);

  // Form Fields for Add/Edit Employee
  const [empForm, setEmpForm] = useState({
    name: '',
    phone: '',
    email: '',
    bankAccount: '',
    bankName: 'NMB',
    salary: 0,
    joinedDate: new Date().toISOString().split('T')[0]
  });

  const [paymentModalData, setPaymentModalData] = useState<{
    isOpen: boolean;
    employee: Employee | null;
    method: string;
  }>({
    isOpen: false,
    employee: null,
    method: 'Bank Transfer'
  });

  // Tanzanian popular commercial banks
  const BANK_OPTIONS = ['NMB', 'CRDB', 'NBC', 'TBP', 'EQUITY', 'STANBIC', 'Mkombozi', 'Access', 'KCB', 'Amana', 'Maendeleo', 'I&M', 'Exim'];

  const MONTHS = [
    { value: 1, nameSw: 'Januari', nameEn: 'January' },
    { value: 2, nameSw: 'Februari', nameEn: 'February' },
    { value: 3, nameSw: 'Machi', nameEn: 'March' },
    { value: 4, nameSw: 'Aprili', nameEn: 'April' },
    { value: 5, nameSw: 'Mei', nameEn: 'May' },
    { value: 6, nameSw: 'Juni', nameEn: 'June' },
    { value: 7, nameSw: 'Julai', nameEn: 'July' },
    { value: 8, nameSw: 'Agosti', nameEn: 'August' },
    { value: 9, nameSw: 'Septemba', nameEn: 'September' },
    { value: 10, nameSw: 'Oktoba', nameEn: 'October' },
    { value: 11, nameSw: 'Novemba', nameEn: 'November' },
    { value: 12, nameSw: 'Desemba', nameEn: 'December' }
  ];

  // Years array
  const yearsList = [2024, 2025, 2026, 2027, 2028];

  // Helper handling opening employee form modal
  const openAddEmployee = () => {
    setEditingEmployee(null);
    setEmpForm({
      name: '',
      phone: '',
      email: '',
      bankAccount: '',
      bankName: 'NMB',
      salary: 0,
      joinedDate: new Date().toISOString().split('T')[0]
    });
    setIsEmployeeModalOpen(true);
  };

  const openEditEmployee = (emp: Employee) => {
    setEditingEmployee(emp);
    setEmpForm({
      name: emp.name,
      phone: emp.phone || '',
      email: emp.email || '',
      bankAccount: emp.bankAccount,
      bankName: emp.bankName,
      salary: emp.salary,
      joinedDate: emp.joinedDate
    });
    setIsEmployeeModalOpen(true);
  };

  const saveEmployeeForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!empForm.name.trim() || !empForm.bankAccount.trim()) {
      showAlert(
        isSw ? 'Makosa ya Kuingiza' : 'Validation Error',
        isSw ? 'Tafadhali jaza jina na namba ya akaunti ya benki.' : 'Please provide a name and bank account number.'
      );
      return;
    }

    if (editingEmployee) {
      const updated: Employee = {
        ...editingEmployee,
        name: empForm.name,
        phone: empForm.phone,
        email: empForm.email,
        bankAccount: empForm.bankAccount,
        bankName: empForm.bankName,
        salary: Number(empForm.salary),
        joinedDate: empForm.joinedDate
      };
      updateEmployee(updated);
      showAlert(
        isSw ? 'Mfanyakazi Amesasishwa' : 'Employee Updated',
        isSw ? 'Details za mfanyakazi zimesasishwa kikamilifu.' : 'Employee details updated successfully.'
      );
    } else {
      const created: Employee = {
        id: 'EMP_' + Math.random().toString(36).substr(2, 9),
        name: empForm.name,
        phone: empForm.phone,
        email: empForm.email,
        bankAccount: empForm.bankAccount,
        bankName: empForm.bankName,
        salary: Number(empForm.salary),
        joinedDate: empForm.joinedDate
      };
      addEmployee(created);
      showAlert(
        isSw ? 'Mfanyakazi Ameongezwa' : 'Employee Added',
        isSw ? 'Mfanyakazi mpya amesajiliwa kikamilifu.' : 'New employee registered successfully.'
      );
    }
    setIsEmployeeModalOpen(false);
  };

  const handleDeleteEmployee = (id: string, name: string) => {
    showConfirm(
      isSw ? 'Futa Mfanyakazi' : 'Delete Employee',
      isSw 
        ? `Je, unauhakika unataka kumfuta mfanyakazi ${name}? Kitendo hiki hakiwezi kurejeshwa.` 
        : `Are you sure you want to delete employee ${name}? This action cannot be undone.`,
      () => {
        deleteEmployee(id);
        showAlert(
          isSw ? 'Mfanyakazi Amefutwa' : 'Employee Deleted',
          isSw ? 'Mfanyakazi ameliondolewa kwenye mfumo.' : 'Employee has been removed from the directory.'
        );
      }
    );
  };

  // Mark employee payroll as paid
  const handleMarkAsPaidClick = (emp: Employee) => {
    setPaymentModalData({
      isOpen: true,
      employee: emp,
      method: isSw ? 'Akaunti ya Benki' : 'Bank Transfer'
    });
  };

  const confirmProcessPayment = () => {
    const { employee, method } = paymentModalData;
    if (!employee) return;

    // Check if payroll record already exists, if yes, update it to PAID, otherwise create a new PAID record
    const existingRecord = payrollRecords.find(
      r => r.employeeId === employee.id && r.month === selectedMonth && r.year === selectedYear
    );

    if (existingRecord) {
      const updated: PayrollRecord = {
        ...existingRecord,
        status: 'PAID',
        paymentDate: new Date().toISOString(),
        paymentMethod: method
      };
      updatePayrollRecord(updated);
    } else {
      const newRec: PayrollRecord = {
        id: 'PAY_' + Math.random().toString(36).substr(2, 9),
        employeeId: employee.id,
        month: selectedMonth,
        year: selectedYear,
        amount: employee.salary,
        status: 'PAID',
        paymentDate: new Date().toISOString(),
        paymentMethod: method
      };
      addPayrollRecord(newRec);
    }

    setPaymentModalData({ isOpen: false, employee: null, method: 'Bank Transfer' });
    
    showAlert(
      isSw ? 'Malipo Yamefanikiwa' : 'Salary Payment Saved',
      isSw 
        ? `Mshahara wa ${employee.name} wa mwezi ${selectedMonth}/${selectedYear} umerekodiwa kuwa umelipwa.` 
        : `Salary payment for ${employee.name} for ${selectedMonth}/${selectedYear} has been recorded as PAID.`
    );
  };

  // Print slip or print report
  const printSalariesReport = () => {
    window.print();
  };

  // Helper to fetch payroll details for an employee
  const getPayrollForEmployee = (empId: string) => {
    return payrollRecords.find(
      r => r.employeeId === empId && r.month === selectedMonth && r.year === selectedYear
    );
  };

  // Search filtered employees list
  const filteredEmployees = employees.filter(emp => 
    emp.name.toLowerCase().includes(searchEmployeeQuery.toLowerCase()) ||
    (emp.phone && emp.phone.includes(searchEmployeeQuery)) ||
    emp.bankName.toLowerCase().includes(searchEmployeeQuery.toLowerCase())
  );

  // Reset payroll page when selected month, year, or page size changes
  React.useEffect(() => {
    setPayrollPage(1);
  }, [selectedMonth, selectedYear, payrollPageSize]);

  // Reset directory page when search query or page size changes
  React.useEffect(() => {
    setDirectoryPage(1);
  }, [searchEmployeeQuery, directoryPageSize]);

  // Paginated payroll sheet employees
  const paginatedPayrollEmployees = React.useMemo(() => {
    const start = (payrollPage - 1) * payrollPageSize;
    return employees.slice(start, start + payrollPageSize);
  }, [employees, payrollPage, payrollPageSize]);

  const totalPayrollPages = React.useMemo(() => {
    return Math.ceil(employees.length / payrollPageSize) || 1;
  }, [employees, payrollPageSize]);

  // Paginated directory employees
  const paginatedDirectoryEmployees = React.useMemo(() => {
    const start = (directoryPage - 1) * directoryPageSize;
    return filteredEmployees.slice(start, start + directoryPageSize);
  }, [filteredEmployees, directoryPage, directoryPageSize]);

  const totalDirectoryPages = React.useMemo(() => {
    return Math.ceil(filteredEmployees.length / directoryPageSize) || 1;
  }, [filteredEmployees, directoryPageSize]);

  // Totals calculations for the selected payroll period
  const totalEmployeesWithSalary = employees.length;
  const paidCount = employees.filter(emp => {
    const record = getPayrollForEmployee(emp.id);
    return record && record.status === 'PAID';
  }).length;
  
  const unpaidCount = totalEmployeesWithSalary - paidCount;

  const totalPayrollBudget = employees.reduce((sum, emp) => sum + emp.salary, 0);
  const totalPaidAmount = employees.reduce((sum, emp) => {
    const record = getPayrollForEmployee(emp.id);
    return record && record.status === 'PAID' ? sum + record.amount : sum;
  }, 0);
  const totalUnpaidAmount = totalPayrollBudget - totalPaidAmount;

  return (
    <div className="px-3 sm:px-4 md:px-5 py-4 space-y-5 font-sans text-gray-800 dark:text-gray-100 h-full w-full">
      {/* Header and Control Tabs */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900 dark:text-white flex items-center space-x-2">
            <Banknote className="w-8 h-8 text-emerald-500 animate-pulse" />
            <span>{isSw ? 'Usimamizi wa Mishahara ya Wafanyakazi' : 'Employee Payroll & Salary Directory'}</span>
          </h2>
          <p className="text-gray-500 dark:text-gray-400 text-sm mt-1">
            {isSw 
              ? 'Tengeneza records za mishahara, orodha ya wafanyakazi, kufuatilia malipo na kutoa taarifa kila mwezi.' 
              : 'Add and manage worker directories, specify bank numbers, and mark monthly paysheets.'}
          </p>
        </div>

        {/* Tab Selection */}
        <div className="flex bg-gray-200/80 dark:bg-slate-800 p-1.5 rounded-2xl gap-1">
          <button
            onClick={() => setActiveTab('payroll')}
            className={`flex items-center space-x-2 py-2 px-4 rounded-xl text-sm font-semibold transition-all ${activeTab === 'payroll' ? 'bg-white dark:bg-slate-900 text-gray-900 dark:text-white shadow-md' : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'}`}
          >
            <Calendar className="w-4 h-4" />
            <span>{isSw ? 'Mishahara ya Mwezi' : 'Monthly Payroll'}</span>
          </button>
          <button
            onClick={() => setActiveTab('employees')}
            className={`flex items-center space-x-2 py-2 px-4 rounded-xl text-sm font-semibold transition-all ${activeTab === 'employees' ? 'bg-white dark:bg-slate-900 text-gray-900 dark:text-white shadow-md' : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'}`}
          >
            <Users className="w-4 h-4" />
            <span>{isSw ? 'Orodha ya Wafanyakazi' : 'Wafanyakazi (Directory)'}</span>
          </button>
        </div>
      </div>

      {/* ----------------- TAB 1: MONTHLY SALARIES OVERVIEW ----------------- */}
      {activeTab === 'payroll' && (
        <div className="space-y-6">
          {/* Monthly Filters */}
          <div className="p-5 bg-white dark:bg-slate-900 rounded-3xl shadow-sm border border-gray-100 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
              {/* Select Month */}
              <div className="flex flex-col">
                <label className="text-[10px] font-bold uppercase text-gray-400 tracking-wider mb-1">{isSw ? 'Chagua Mwezi' : 'Select Month'}</label>
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  className="bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 py-2.5 px-4 rounded-xl text-sm font-semibold text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  {MONTHS.map(m => (
                    <option key={m.value} value={m.value}>{isSw ? m.nameSw : m.nameEn}</option>
                  ))}
                </select>
              </div>

              {/* Select Year */}
              <div className="flex flex-col">
                <label className="text-[10px] font-bold uppercase text-gray-400 tracking-wider mb-1">{isSw ? 'Chagua Mwaka' : 'Select Year'}</label>
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 py-2.5 px-4 rounded-xl text-sm font-semibold text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  {yearsList.map(y => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Quick Actions */}
            <div className="flex gap-2 w-full sm:w-auto justify-end">
              <button
                onClick={printSalariesReport}
                className="flex items-center space-x-2 bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-300 py-2.5 px-4 rounded-xl text-xs font-bold uppercase transition"
              >
                <Printer className="w-4 h-4" />
                <span>{isSw ? 'Chapa Ripoti' : 'Print Report'}</span>
              </button>
            </div>
          </div>

          {/* Business KPIs Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-5 bg-white dark:bg-slate-900 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-sm">
              <div className="text-[10px] font-bold text-gray-400 uppercase tracking-widest leading-none">{isSw ? 'Idadi ya Wafanyakazi' : 'Total Employees'}</div>
              <div className="text-2xl font-black mt-2 text-gray-900 dark:text-white">{totalEmployeesWithSalary}</div>
              <div className="text-xs text-gray-400 mt-1">{isSw ? 'Waliosajiliwa kazini' : 'Registered staff roster'}</div>
            </div>

            <div className="p-5 bg-white dark:bg-slate-900 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-sm">
              <div className="text-[10px] font-bold text-gray-400 uppercase tracking-widest leading-none">{isSw ? 'Waliolipwa Mwezi huu' : 'Employee Paid'}</div>
              <div className="text-2xl font-black mt-2 text-emerald-600 dark:text-emerald-400">{paidCount}</div>
              <div className="text-xs text-gray-400 mt-1">{isSw ? `${paidCount} kati ya ${totalEmployeesWithSalary} wamelipwa` : `${paidCount} of ${totalEmployeesWithSalary} checkouts completed`}</div>
            </div>

            <div className="p-5 bg-white dark:bg-slate-900 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-sm">
              <div className="text-[10px] font-bold text-gray-400 uppercase tracking-widest leading-none">{isSw ? 'Bado Kulipwa' : 'Employees Unpaid'}</div>
              <div className="text-2xl font-black mt-2 text-amber-500">{unpaidCount}</div>
              <div className="text-xs text-gray-400 mt-1 font-medium">{isSw ? `Kiasi: ${formatPrice(totalUnpaidAmount)}` : `Budget: ${formatPrice(totalUnpaidAmount)}`}</div>
            </div>

            <div className="p-5 bg-white dark:bg-slate-900 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-sm">
              <div className="text-[10px] font-bold text-gray-400 uppercase tracking-widest leading-none">{isSw ? 'Gharama ya Jumla' : 'Total Payroll Budget'}</div>
              <div className="text-2xl font-black mt-2 text-gray-900 dark:text-white">{formatPrice(totalPayrollBudget)}</div>
              <div className="text-xs text-gray-400 mt-1 font-semibold text-emerald-500">{isSw ? `${Math.round((totalPaidAmount / (totalPayrollBudget || 1)) * 100)}% Imetolewa` : `${Math.round((totalPaidAmount / (totalPayrollBudget || 1)) * 100)}% Disbursed`}</div>
            </div>
          </div>

          {/* Salaries Table */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-sm overflow-hidden">
            <div className="p-5 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-extrabold text-base tracking-tight text-gray-950 dark:text-gray-100 uppercase">
                {isSw ? `Mishahara na Malipo ya: ${MONTHS.find(m => m.value === selectedMonth)?.nameSw} ${selectedYear}` : `Paysheet: ${MONTHS.find(m => m.value === selectedMonth)?.nameEn} ${selectedYear}`}
              </h3>
              <span className="text-xs font-bold px-3 py-1 bg-gray-100 dark:bg-slate-800 rounded-full text-gray-500">
                {isSw ? `${employees.length} Mfanyakazi` : `${employees.length} employees`}
              </span>
            </div>

            {employees.length === 0 ? (
              <div className="p-16 text-center">
                <Users className="w-16 h-16 mx-auto text-gray-300 dark:text-slate-700 animate-bounce mb-4" />
                <h4 className="text-lg font-bold text-gray-700 dark:text-gray-300">{isSw ? 'Hakuna Wafanyakazi Bado' : 'No Employees Registered'}</h4>
                <p className="text-sm text-gray-400 mt-2 max-w-sm mx-auto">
                  {isSw 
                    ? 'Tafadhali chagua tab ya Orodha ya Wafanyakazi hapo juu ili kusajili wafanyakazi kwanza.' 
                    : 'Switch to the Employee Directory tab at the top corner to register your team first.'}
                </p>
                <button
                  onClick={() => setActiveTab('employees')}
                  className="mt-6 bg-[#007AFF] hover:bg-blue-600 dark:bg-blue-600 text-white font-semibold py-2.5 px-5 rounded-xl transition text-sm"
                >
                  {isSw ? 'Sajili Mfanyakazi Sasa' : 'Go to Directory'}
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-gray-50 dark:bg-slate-800/50 text-[11px] font-black uppercase text-gray-400 tracking-wider border-b border-gray-100 dark:border-slate-800">
                      <th className="py-4 px-6">{isSw ? 'Jina la Mfanyakazi' : 'Employee Name'}</th>
                      <th className="py-4 px-6">{isSw ? 'Maelezo ya Benki' : 'Bank Account Info'}</th>
                      <th className="py-4 px-6 text-right">{isSw ? 'Kiasi cha Mshahara' : 'Salary Amount'}</th>
                      <th className="py-4 px-6 text-center">{isSw ? 'Hali ya Malipo' : 'Status'}</th>
                      <th className="py-4 px-6 text-right">{isSw ? 'Muda/Njia ya Malipo' : 'Disbursement'}</th>
                      <th className="py-4 px-6 text-center">{isSw ? 'Tendo' : 'Action'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                    {paginatedPayrollEmployees.map(emp => {
                      const record = getPayrollForEmployee(emp.id);
                      const isPaid = record && record.status === 'PAID';

                      return (
                        <tr key={emp.id} className="hover:bg-gray-50/50 dark:hover:bg-slate-800/30 transition-colors text-sm">
                          {/* Name */}
                          <td className="py-4 px-6 font-semibold text-gray-900 dark:text-white">
                            <div>{emp.name}</div>
                            {emp.phone && <div className="text-xs text-gray-400 mt-0.5">{emp.phone}</div>}
                          </td>
                          
                          {/* Bank details */}
                          <td className="py-4 px-6 font-mono text-xs">
                            <span className="bg-gray-100 dark:bg-slate-800 py-1 px-2.5 rounded-md font-bold text-[#007AFF] dark:text-blue-400 border border-gray-200 dark:border-slate-700 mr-2 uppercase">
                              {emp.bankName}
                            </span>
                            <span className="text-gray-600 dark:text-gray-300 font-medium">{emp.bankAccount}</span>
                          </td>

                          {/* Salary */}
                          <td className="py-4 px-6 text-right font-bold text-gray-900 dark:text-white">
                            {formatPrice(emp.salary)}
                          </td>

                          {/* Status */}
                          <td className="py-4 px-6 text-center">
                            {isPaid ? (
                              <span className="inline-flex items-center space-x-1 py-1.5 px-3 bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 rounded-full text-xs font-extrabold uppercase">
                                <CheckCircle className="w-3.5 h-3.5" />
                                <span>{isSw ? 'Tayari Amelipwa' : 'PAID'}</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center space-x-1 py-1.5 px-3 bg-amber-100 dark:bg-amber-900/20 text-amber-500 rounded-full text-xs font-extrabold uppercase">
                                <AlertCircle className="w-3.5 h-3.5 animate-pulse" />
                                <span>{isSw ? 'Bado Hajalipwa' : 'UNPAID'}</span>
                              </span>
                            )}
                          </td>

                          {/* Disbursement info */}
                          <td className="py-4 px-6 text-right font-medium text-xs text-gray-500">
                            {isPaid && record ? (
                              <div>
                                <span className="font-semibold block text-gray-900 dark:text-white">{record.paymentMethod || 'Bank Transfer'}</span>
                                <span className="text-[10px] text-gray-400">{record.paymentDate ? new Date(record.paymentDate).toLocaleDateString() : ''}</span>
                              </div>
                            ) : (
                              <span className="text-gray-400 font-normal">—</span>
                            )}
                          </td>

                          {/* Action button */}
                          <td className="py-4 px-6 text-center">
                            {isPaid ? (
                              <button
                                onClick={() => {
                                  showAlert(
                                    isSw ? 'Mshahara Umeshalipwa' : 'Payment Slip Record',
                                    `${isSw ? 'Mfanyakazi' : 'Employee'}: ${emp.name}\n${isSw ? 'Mshahara' : 'Salary'}: ${formatPrice(emp.salary)}\n${isSw ? 'Mwezi' : 'Period'}: ${selectedMonth}/${selectedYear}\n${isSw ? 'Benki' : 'Bank'}: ${emp.bankName} (${emp.bankAccount})\n${isSw ? 'Hali' : 'Status'}: PAID\n${isSw ? 'Njia' : 'Method'}: ${record?.paymentMethod}\n${isSw ? 'Tarehe' : 'Date'}: ${record?.paymentDate ? new Date(record.paymentDate).toLocaleDateString() : ''}`
                                  );
                                }}
                                className="p-2 bg-gray-100 dark:bg-slate-800 text-gray-500 hover:bg-gray-200 dark:hover:bg-slate-705 rounded-xl transition"
                                title="Print Slip"
                              >
                                <Printer className="w-4 h-4" />
                              </button>
                            ) : (
                              <button
                                onClick={() => handleMarkAsPaidClick(emp)}
                                className="py-1.5 px-3 bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs rounded-xl shadow-sm transition active:scale-95 uppercase"
                              >
                                {isSw ? 'Sajili Amelipwa' : 'Pay Employee'}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {employees.length > 0 && (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-4 border-t border-gray-100 dark:border-slate-800 bg-gray-50/20 dark:bg-slate-900/10">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-gray-500 dark:text-gray-400 font-medium">
                    {isSw ? 'Mistari kwa kila ukurasa:' : 'Rows per page:'}
                  </span>
                  <select
                    value={payrollPageSize}
                    onChange={(e) => setPayrollPageSize(Number(e.target.value))}
                    className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-755 rounded-xl px-3 py-1.5 text-xs font-bold text-gray-700 dark:text-gray-300 focus:outline-none"
                  >
                    <option value={10}>10</option>
                    <option value={20}>20</option>
                    <option value={30}>30</option>
                  </select>
                  <span className="text-xs text-gray-450 dark:text-gray-550 ml-2 font-semibold font-mono text-[11px]">
                    {isSw 
                      ? `Inaonyesha ${(payrollPage - 1) * payrollPageSize + 1}-${Math.min(payrollPage * payrollPageSize, employees.length)} kati ya ${employees.length}`
                      : `Showing ${(payrollPage - 1) * payrollPageSize + 1}-${Math.min(payrollPage * payrollPageSize, employees.length)} of ${employees.length}`}
                  </span>
                </div>
                
                <div className="flex items-center gap-1">
                  <button
                    disabled={payrollPage === 1}
                    onClick={() => setPayrollPage(prev => Math.max(1, prev - 1))}
                    className="p-2 bg-white dark:bg-slate-900 rounded-xl border border-gray-200 dark:border-slate-700 hover:bg-gray-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-white dark:disabled:hover:bg-slate-900 transition flex items-center cursor-pointer shadow-sm"
                  >
                    <ChevronLeft className="w-4 h-4 text-gray-600 dark:text-gray-400" />
                  </button>
                  
                  <span className="text-xs font-bold px-3 text-gray-750 dark:text-gray-300">
                    {isSw ? `Ukurasa ${payrollPage} wa ${totalPayrollPages}` : `Page ${payrollPage} of ${totalPayrollPages}`}
                  </span>
                  
                  <button
                    disabled={payrollPage === totalPayrollPages}
                    onClick={() => setPayrollPage(prev => Math.min(totalPayrollPages, prev + 1))}
                    className="p-2 bg-white dark:bg-slate-900 rounded-xl border border-gray-200 dark:border-slate-705 hover:bg-gray-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-white dark:disabled:hover:bg-slate-900 transition flex items-center cursor-pointer shadow-sm"
                  >
                    <ChevronRight className="w-4 h-4 text-gray-600 dark:text-gray-400" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}


      {/* ----------------- TAB 2: EMPLOYEE DIRECTORY ----------------- */}
      {activeTab === 'employees' && (
        <div className="space-y-6">
          {/* Search bar and adding button */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="relative w-full sm:max-w-md">
              <Search className="w-5 h-5 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder={isSw ? 'Tafuta mfanyakazi kwa jina, benki...' : 'Search employee by name, bank...'}
                value={searchEmployeeQuery}
                onChange={(e) => setSearchEmployeeQuery(e.target.value)}
                className="w-full bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 pl-10 pr-4 py-3 rounded-2xl text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF] shadow-sm text-gray-900 dark:text-white"
              />
            </div>

            <button
              onClick={openAddEmployee}
              className="w-full sm:w-auto bg-[#007AFF] hover:bg-blue-600 dark:bg-blue-600 text-white font-bold rounded-2xl py-3 px-6 transition active:scale-95 shadow-md shadow-blue-500/10 flex items-center justify-center space-x-2"
            >
              <Plus className="w-4 h-4" />
              <span>{isSw ? 'Ongeza Mfanyakazi' : 'Add Employee'}</span>
            </button>
          </div>

          {/* Directory Cards list */}
          {filteredEmployees.length === 0 ? (
            <div className="p-16 text-center bg-white dark:bg-slate-900 border border-gray-100 dark:border-slate-800 rounded-3xl shadow-sm">
              <Users className="w-16 h-16 mx-auto text-gray-300 dark:text-slate-700 mb-4" />
              <h4 className="text-lg font-bold text-gray-700 dark:text-gray-300">{isSw ? 'Hakuna Matokeo' : 'No Employees Found'}</h4>
              <p className="text-sm text-gray-400 mt-1">{isSw ? 'Tafadhali badilisha neno la kutafuta au ongeza mfanyakazi mpya.' : 'Try adjusting your search terms or register a brand-new employee.'}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredEmployees.map(emp => (
                <div key={emp.id} className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-sm p-6 hover:shadow-md transition relative flex flex-col justify-between">
                  <div>
                    {/* Top line with branding */}
                    <div className="flex items-start justify-between">
                      <div className="flex items-center space-x-3">
                        <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/40 text-[#007AFF] flex items-center justify-center font-black text-lg">
                          {emp.name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <h4 className="font-extrabold text-base text-gray-900 dark:text-white tracking-tight">{emp.name}</h4>
                          <span className="text-[10px] font-mono uppercase bg-gray-100 dark:bg-slate-800 py-0.5 px-2 rounded-md text-gray-500 font-bold tracking-wider mt-1 inline-block">
                            ID: {emp.id}
                          </span>
                        </div>
                      </div>

                      {/* Side bank tag */}
                      <span className="font-bold font-mono text-xs text-white bg-blue-600 dark:bg-blue-500 px-3 py-1 rounded-xl shadow-sm shadow-blue-500/20">
                        {emp.bankName}
                      </span>
                    </div>

                    {/* Employee specifications details */}
                    <div className="my-6 space-y-2.5">
                      {emp.phone && (
                        <div className="flex justify-between text-xs">
                          <span className="text-gray-400">{isSw ? 'Namba ya Simu' : 'Phone Number'}:</span>
                          <span className="font-semibold text-gray-700 dark:text-gray-300">{emp.phone}</span>
                        </div>
                      )}
                      
                      {emp.email && (
                        <div className="flex justify-between text-xs">
                          <span className="text-gray-400">{isSw ? 'Barua Pepe' : 'Email'}:</span>
                          <span className="font-semibold text-gray-700 dark:text-gray-300">{emp.email}</span>
                        </div>
                      )}

                      <div className="flex justify-between text-xs">
                        <span className="text-gray-400">{isSw ? 'Namba ya Akaunti' : 'Account Number'}:</span>
                        <span className="font-mono font-bold text-gray-800 dark:text-gray-200">{emp.bankAccount}</span>
                      </div>

                      <div className="flex justify-between text-xs">
                        <span className="text-gray-400">{isSw ? 'Mshahara' : 'Salary'}:</span>
                        <span className="font-extrabold text-emerald-600 dark:text-emerald-400 text-sm">{formatPrice(emp.salary)}</span>
                      </div>

                      <div className="flex justify-between text-xs">
                        <span className="text-gray-400">{isSw ? 'Tarehe ya Kuanza' : 'Joined Date'}:</span>
                        <span className="font-semibold text-gray-700 dark:text-gray-300">{new Date(emp.joinedDate).toLocaleDateString()}</span>
                      </div>
                    </div>
                  </div>

                  {/* Actions column */}
                  <div className="pt-4 border-t border-gray-50 dark:border-slate-800/80 flex items-center justify-end space-x-2">
                    <button
                      onClick={() => openEditEmployee(emp)}
                      className="p-2 text-gray-500 hover:text-[#007AFF] hover:bg-blue-50 dark:hover:bg-blue-950/20 rounded-xl transition"
                      title="Edit Employee"
                    >
                      <Edit className="w-4.5 h-4.5" />
                    </button>
                    <button
                      onClick={() => handleDeleteEmployee(emp.id, emp.name)}
                      className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/20 rounded-xl transition"
                      title="Delete Employee"
                    >
                      <Trash2 className="w-4.5 h-4.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ----------------- MODAL: ADD / EDIT EMPLOYEE FORM ----------------- */}
      {isEmployeeModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[9999] p-4 text-left">
          <form
            onSubmit={saveEmployeeForm}
            className="bg-white dark:bg-slate-900 rounded-[2.5rem] shadow-2xl max-w-lg w-full overflow-hidden border border-gray-100 dark:border-slate-800 transform scale-100 transition-all flex flex-col max-h-[90vh]"
          >
            {/* Modal Heading */}
            <div className="py-6 px-8 border-b border-gray-100 dark:border-slate-800">
              <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-1">
                {editingEmployee 
                  ? (isSw ? 'Sasisha Taarifa za Mfanyakazi' : 'Edit Employee Details') 
                  : (isSw ? 'Sajili Mfanyakazi Mpya' : 'Add New Employee')}
              </h3>
              <p className="text-gray-400 text-xs">{isSw ? 'Jaza fomu hii kwa umakini kumsajili kazini.' : 'Provide basic registration info for wage payments.'}</p>
            </div>

            {/* Form Fields */}
            <div className="p-8 space-y-4 overflow-y-auto flex-1">
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-1">{isSw ? 'Jina Kamili' : 'Full Name'} *</label>
                <input
                  type="text"
                  required
                  value={empForm.name}
                  onChange={(e) => setEmpForm({ ...empForm, name: e.target.value })}
                  placeholder="e.g. Kelvin Massawe"
                  className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 py-3 px-4 rounded-xl text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-1">{isSw ? 'Namba ya Simu' : 'Phone Number'}</label>
                  <input
                    type="tel"
                    value={empForm.phone}
                    onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })}
                    placeholder="e.g. 0712345678"
                    className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 py-3 px-4 rounded-xl text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-1">{isSw ? 'Barua Pepe (Email)' : 'Email'}</label>
                  <input
                    type="email"
                    value={empForm.email}
                    onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })}
                    placeholder="e.g. kelvin@company.com"
                    className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 py-3 px-4 rounded-xl text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-1">{isSw ? 'Jina la Benki' : 'Bank Name'} *</label>
                  <select
                    value={empForm.bankName}
                    onChange={(e) => setEmpForm({ ...empForm, bankName: e.target.value })}
                    className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 py-3 px-4 rounded-xl text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF] uppercase font-bold"
                  >
                    {BANK_OPTIONS.map(opt => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-1">{isSw ? 'Namba ya Akaunti' : 'Bank Account No.'} *</label>
                  <input
                    type="text"
                    required
                    value={empForm.bankAccount}
                    onChange={(e) => setEmpForm({ ...empForm, bankAccount: e.target.value })}
                    placeholder="e.g. 20110045612"
                    className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 py-3 px-4 rounded-xl text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF] font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-1">{isSw ? 'Mshahara (TZS)' : 'Monthly Salary (TZS)'} *</label>
                  <input
                    type="number"
                    required
                    min="0"
                    value={empForm.salary || ''}
                    onChange={(e) => setEmpForm({ ...empForm, salary: Number(e.target.value) })}
                    placeholder="e.g. 450000"
                    className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 py-3 px-4 rounded-xl text-sm text-gray-900 dark:text-white font-bold text-emerald-600 dark:text-emerald-400 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest mb-1">{isSw ? 'Tarehe ya Kuanza' : 'Joined Date'}</label>
                  <input
                    type="date"
                    value={empForm.joinedDate}
                    onChange={(e) => setEmpForm({ ...empForm, joinedDate: e.target.value })}
                    className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 py-3 px-4 rounded-xl text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                  />
                </div>
              </div>
            </div>

            {/* Buttons footer */}
            <div className="py-4 px-8 bg-gray-50 dark:bg-slate-850 border-t border-gray-100 dark:border-slate-800 flex items-center justify-end space-x-3">
              <button
                type="button"
                onClick={() => setIsEmployeeModalOpen(false)}
                className="py-2.5 px-5 border border-gray-200 dark:border-slate-750 rounded-xl text-gray-500 dark:text-gray-400 text-sm font-semibold hover:bg-gray-150 dark:hover:bg-slate-800/80 transition"
              >
                {isSw ? 'Ghairi' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="py-2.5 px-6 bg-[#007AFF] hover:bg-blue-600 dark:bg-blue-600 text-white text-sm font-bold rounded-xl transition shadow"
              >
                {editingEmployee ? (isSw ? 'Hifadhi Mabadiliko' : 'Save Changes') : (isSw ? 'Sajili Mfanyakazi' : 'Register Employee')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ----------------- MODAL: CONFIRM DISBURSEMENT PROCESS ----------------- */}
      {paymentModalData.isOpen && paymentModalData.employee && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[9999] p-4 text-left">
          <div className="bg-white dark:bg-slate-900 rounded-[2rem] shadow-2xl max-w-sm w-full overflow-hidden border border-gray-100 dark:border-slate-800">
            <div className="p-6 text-center border-b border-gray-150 dark:border-slate-800/50">
              <div className="w-16 h-16 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-500 rounded-full flex items-center justify-center mx-auto mb-4">
                <Check className="w-8 h-8 font-black" />
              </div>
              <h4 className="text-lg font-black text-gray-900 dark:text-white">
                {isSw ? 'Thibitisha Malipo ya Mshahara' : 'Confirm Salary Disbursement'}
              </h4>
              <p className="text-sm text-gray-400 mt-1">
                {isSw 
                  ? `Unakaribia kusajili malipo kwa mwezi wa ${selectedMonth}/${selectedYear}`
                  : `Record salary disbursement for ${selectedMonth}/${selectedYear}`}
              </p>
            </div>

            <div className="p-6 space-y-4 text-sm">
              <div className="bg-gray-50 dark:bg-slate-80/50 p-4 rounded-2xl border border-gray-100 dark:border-slate-800/50 space-y-2">
                <div className="flex justify-between">
                  <span className="text-gray-400">{isSw ? 'Mfanyakazi' : 'Employee'}:</span>
                  <span className="font-extrabold text-gray-800 dark:text-white">{paymentModalData.employee.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">{isSw ? 'Mshahara' : 'Salary Value'}:</span>
                  <span className="font-extrabold text-[#007AFF] dark:text-blue-400">{formatPrice(paymentModalData.employee.salary)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">{isSw ? 'Njia ya Benki' : 'Bank Dest'}:</span>
                  <span className="font-mono text-gray-600 dark:text-gray-300 uppercase font-black">({paymentModalData.employee.bankName}) {paymentModalData.employee.bankAccount}</span>
                </div>
              </div>

              {/* Payment Method Field */}
              <div>
                <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">
                  {isSw ? 'Njia ya Ghafla ya Malipo' : 'Transaction Mode'}
                </label>
                <select
                  value={paymentModalData.method}
                  onChange={(e) => setPaymentModalData({ ...paymentModalData, method: e.target.value })}
                  className="w-full bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 py-2.5 px-4 rounded-xl text-sm font-semibold text-gray-900 dark:text-white"
                >
                  <option value={isSw ? 'Akaunti ya Benki (NMB/CRDB)' : 'Bank Transfer'}>{isSw ? 'Benki Kuu ya Mtandao (Akaunti)' : 'Bank Transfer'}</option>
                  <option value="Mpesa">Mpesa</option>
                  <option value="Tigopesa">Tigopesa</option>
                  <option value="AirtelMoney">AirtelMoney</option>
                  <option value="Halopesa">Halopesa</option>
                  <option value="Cash">{isSw ? 'Pesa Taslimu (Cash)' : 'Cash'}</option>
                </select>
              </div>
            </div>

            <div className="bg-gray-50 dark:bg-slate-850 p-4 border-t border-gray-100 dark:border-slate-800 flex space-x-3">
              <button
                onClick={() => setPaymentModalData({ isOpen: false, employee: null, method: 'Bank Transfer' })}
                className="flex-1 py-3 px-4 border border-gray-200 dark:border-slate-750 text-gray-500 rounded-xl text-sm font-semibold hover:bg-gray-100 transition text-center"
              >
                {isSw ? 'Hapana' : 'Cancel'}
              </button>
              <button
                onClick={confirmProcessPayment}
                className="flex-1 py-3 px-4 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-sm font-bold shadow transition text-center"
              >
                {isSw ? 'Ndio, Amelipwa' : 'Approve Pay'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Payroll;
