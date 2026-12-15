import React, { useState, useMemo } from 'react';
import { useStore } from '../context/StoreContext';
import { 
  CustomerComplaint, 
  ComplaintSeverity, 
  ComplaintStatus, 
  FeedbackType, 
  FeedbackSource, 
  UserRole 
} from '../types';
import { 
  Search, Plus, AlertTriangle, AlertCircle, CheckCircle2, Clock, 
  User, Car, Phone, Calendar, ShieldAlert, Trash2, Edit3, Check, 
  X, Filter, MessageCircle, BarChart3, Lightbulb, Sparkles, 
  Users, Shield, Briefcase, ThumbsUp, Layers, ChevronLeft, ChevronRight, RotateCcw, List
} from 'lucide-react';

interface CustomerComplaintsProps {
  initialCustomerId?: string;
  onClearInitialCustomer?: () => void;
}

export const CustomerComplaints: React.FC<CustomerComplaintsProps> = ({
  initialCustomerId,
  onClearInitialCustomer
}) => {
  const { 
    customerComplaints, 
    addCustomerComplaint, 
    updateCustomerComplaint, 
    deleteCustomerComplaint, 
    customers, 
    users, 
    sales,
    settings, 
    showConfirm, 
    showAlert 
  } = useStore();

  const isSw = settings.language === 'sw';

  // Feedback Type View Filter (All, Complaints only, Suggestions only)
  const [typeViewFilter, setTypeViewFilter] = useState<'all' | FeedbackType>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | FeedbackSource>('all');
  const [staffFilter, setStaffFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');

  // Date Range Filtering (Yesterday, Today, This Week, This Month, This Year, All, Date From/To)
  const pad = (n: number) => String(n).padStart(2, '0');
  const formatYMD = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const todayStr = formatYMD(new Date());

  const [startDate, setStartDate] = useState(todayStr);
  const [endDate, setEndDate] = useState(todayStr);
  const [activeQuickRange, setActiveQuickRange] = useState<'YESTERDAY' | 'TODAY' | 'WEEK' | 'MONTH' | 'YEAR' | 'ALL' | 'CUSTOM'>('TODAY');

  // Pagination State (5, 10, 15, 20 items per page)
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState<number | 'all'>(15);

  const setQuickDateRange = (range: 'YESTERDAY' | 'TODAY' | 'WEEK' | 'MONTH' | 'YEAR' | 'ALL') => {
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

  // Top Analysis Section Tab (Staff Complaints Analysis vs Suggestions Overview)
  const [analysisTab, setAnalysisTab] = useState<'STAFF' | 'SUGGESTIONS'>('STAFF');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingComplaint, setEditingComplaint] = useState<CustomerComplaint | null>(null);
  const [isCustomIncidentType, setIsCustomIncidentType] = useState(false);

  // Form State
  const [formData, setFormData] = useState<{
    type: FeedbackType;
    sourceType: FeedbackSource;
    customerName: string;
    customerId?: string;
    customerPhone: string;
    targetRole: string; // 'WASHER' | 'CASHIER' | 'STAFF' | 'ADMIN' | 'GENERAL'
    targetUserName: string;
    targetUserId?: string;
    washerStaffName: string; // compatibility
    incidentType: string;
    description: string;
    vehiclePlateNumber: string;
    dateTime: string;
    severity: ComplaintSeverity;
    status: ComplaintStatus;
    resolutionNotes: string;
  }>({
    type: 'COMPLAINT',
    sourceType: 'CUSTOMER',
    customerName: '',
    customerPhone: '',
    targetRole: 'WASHER',
    targetUserName: '',
    washerStaffName: '',
    incidentType: 'Usafi Hafifu',
    description: '',
    vehiclePlateNumber: '',
    dateTime: new Date().toISOString().slice(0, 16),
    severity: 'MEDIUM',
    status: 'PENDING',
    resolutionNotes: ''
  });

  // Group registered users and known staff members by role
  const staffCatalog = useMemo(() => {
    const washers = new Set<string>();
    const cashiers = new Set<string>();
    const generalStaff = new Set<string>();
    const admins = new Set<string>();
    const allStaffNames = new Set<string>();
    const assignedRoles = new Map<string, string>(); // lowercase name -> role

    // 1. From registered system users (HIGHEST PRIORITY)
    users.forEach(u => {
      const name = (u.name || '').trim();
      if (!name) return;
      allStaffNames.add(name);

      if (u.role === UserRole.CAR_WASH_STAFF || (u as any).role === 'WASHER') {
        washers.add(name);
        assignedRoles.set(name.toLowerCase(), 'WASHER');
      } else if (u.role === UserRole.CASHIER) {
        cashiers.add(name);
        assignedRoles.set(name.toLowerCase(), 'CASHIER');
      } else if (u.role === UserRole.ADMIN || (u as any).role === 'MANAGER' || (u as any).role === 'SUPER_ADMIN') {
        admins.add(name);
        assignedRoles.set(name.toLowerCase(), 'ADMIN');
      } else {
        generalStaff.add(name);
        assignedRoles.set(name.toLowerCase(), 'STAFF');
      }
    });

    // 2. Washers from sales history (only if not already registered in users with another role)
    sales.forEach(s => {
      if (s.washerStaffName && s.washerStaffName.trim()) {
        const name = s.washerStaffName.trim();
        allStaffNames.add(name);
        if (!assignedRoles.has(name.toLowerCase())) {
          washers.add(name);
          assignedRoles.set(name.toLowerCase(), 'WASHER');
        }
      }
    });

    // 3. From previous complaints/suggestions (only for new names not already categorized)
    customerComplaints.forEach(c => {
      const name = (c.targetUserName || c.washerStaffName || '').trim();
      if (name && name !== 'Ofisi / Jumla' && name !== 'General / All' && !name.startsWith('Ofisi') && !name.startsWith('Kaunta')) {
        allStaffNames.add(name);
        if (!assignedRoles.has(name.toLowerCase())) {
          if (c.targetRole === 'CASHIER') {
            cashiers.add(name);
            assignedRoles.set(name.toLowerCase(), 'CASHIER');
          } else if (c.targetRole === 'ADMIN') {
            admins.add(name);
            assignedRoles.set(name.toLowerCase(), 'ADMIN');
          } else if (c.targetRole === 'STAFF') {
            generalStaff.add(name);
            assignedRoles.set(name.toLowerCase(), 'STAFF');
          } else if (c.targetRole === 'WASHER') {
            washers.add(name);
            assignedRoles.set(name.toLowerCase(), 'WASHER');
          }
        }
      }
    });

    return {
      washers: Array.from(washers).sort((a, b) => a.localeCompare(b)),
      cashiers: Array.from(cashiers).sort((a, b) => a.localeCompare(b)),
      generalStaff: Array.from(generalStaff).sort((a, b) => a.localeCompare(b)),
      admins: Array.from(admins).sort((a, b) => a.localeCompare(b)),
      allStaff: Array.from(allStaffNames).sort((a, b) => a.localeCompare(b))
    };
  }, [users, sales, customerComplaints]);

  // Overall statistics & metrics
  const metrics = useMemo(() => {
    const total = customerComplaints.length;
    const complaints = customerComplaints.filter(c => (c.type || 'COMPLAINT') === 'COMPLAINT');
    const suggestions = customerComplaints.filter(c => c.type === 'SUGGESTION');
    
    const pendingComplaints = complaints.filter(c => c.status === 'PENDING' || c.status === 'INVESTIGATING').length;
    const resolvedComplaints = complaints.filter(c => c.status === 'RESOLVED').length;

    const pendingSuggestions = suggestions.filter(c => c.status === 'PENDING' || c.status === 'INVESTIGATING').length;
    const implementedSuggestions = suggestions.filter(c => c.status === 'RESOLVED').length;

    const totalResolved = customerComplaints.filter(c => c.status === 'RESOLVED').length;

    return {
      total,
      complaintsCount: complaints.length,
      pendingComplaints,
      resolvedComplaints,
      suggestionsCount: suggestions.length,
      pendingSuggestions,
      implementedSuggestions,
      totalResolved
    };
  }, [customerComplaints]);

  // Staff complaints analysis & ranking (across all staff: washers, cashiers, general staff, admins)
  const staffComplaintStats = useMemo(() => {
    const statsMap: Record<string, {
      staffName: string;
      role: string;
      total: number;
      pending: number;
      resolved: number;
      criticalOrHigh: number;
    }> = {};

    // Populate from all known staff
    staffCatalog.allStaff.forEach(name => {
      let role = 'STAFF';
      if (staffCatalog.washers.includes(name)) role = 'WASHER';
      else if (staffCatalog.cashiers.includes(name)) role = 'CASHIER';
      else if (staffCatalog.admins.includes(name)) role = 'ADMIN';

      statsMap[name.toLowerCase()] = {
        staffName: name,
        role,
        total: 0,
        pending: 0,
        resolved: 0,
        criticalOrHigh: 0
      };
    });

    // Aggregate complaints
    customerComplaints.forEach(c => {
      if (c.type === 'SUGGESTION') return; // Complaints only
      const name = (c.targetUserName || c.washerStaffName || '').trim();
      if (!name || name === 'Ofisi / Jumla' || name === 'General / All') return;
      const key = name.toLowerCase();

      if (!statsMap[key]) {
        statsMap[key] = {
          staffName: name,
          role: c.targetRole || 'WASHER',
          total: 0,
          pending: 0,
          resolved: 0,
          criticalOrHigh: 0
        };
      }
      statsMap[key].total += 1;
      if (c.status === 'PENDING' || c.status === 'INVESTIGATING') statsMap[key].pending += 1;
      if (c.status === 'RESOLVED') statsMap[key].resolved += 1;
      if (c.severity === 'CRITICAL' || c.severity === 'HIGH') statsMap[key].criticalOrHigh += 1;
    });

    return Object.values(statsMap)
      .filter(s => s.total > 0)
      .sort((a, b) => {
        if (b.total !== a.total) return b.total - a.total;
        return b.criticalOrHigh - a.criticalOrHigh;
      });
  }, [staffCatalog, customerComplaints]);

  // Top complained staff
  const topComplainedStaff = useMemo(() => {
    return staffComplaintStats.length > 0 ? staffComplaintStats[0] : null;
  }, [staffComplaintStats]);

  // Suggestions breakdown by source (Customers, Washers, Cashiers, Staff, Admins)
  const suggestionsBySource = useMemo(() => {
    const counts: Record<string, number> = {
      CUSTOMER: 0,
      WASHER: 0,
      CASHIER: 0,
      STAFF: 0,
      ADMIN: 0,
      OTHER: 0
    };

    customerComplaints.forEach(c => {
      if (c.type === 'SUGGESTION') {
        const src = c.sourceType || 'CUSTOMER';
        counts[src] = (counts[src] || 0) + 1;
      }
    });

    return counts;
  }, [customerComplaints]);

  // Filtered complaints and suggestions list
  const filteredList = useMemo(() => {
    return customerComplaints.filter(c => {
      const itemType = c.type || 'COMPLAINT';

      // 1. Type View Filter (All, Complaints only, Suggestions only)
      if (typeViewFilter !== 'all' && itemType !== typeViewFilter) {
        return false;
      }

      // 2. Source Filter
      if (sourceFilter !== 'all') {
        const itemSource = c.sourceType || 'CUSTOMER';
        if (itemSource !== sourceFilter) return false;
      }

      // 3. Staff Filter
      if (staffFilter !== 'all') {
        const staffInvolved = (c.targetUserName || c.washerStaffName || '').toLowerCase().trim();
        if (staffInvolved !== staffFilter.toLowerCase().trim()) {
          return false;
        }
      }

      // 4. Status Filter
      if (statusFilter !== 'all' && c.status !== statusFilter) {
        return false;
      }

      // 5. Severity Filter
      if (severityFilter !== 'all' && c.severity !== severityFilter) {
        return false;
      }

      // 6. Search Term
      if (searchTerm.trim()) {
        const query = searchTerm.toLowerCase().trim();
        const matchesStaff = (c.targetUserName || c.washerStaffName || '').toLowerCase().includes(query);
        const matchesCustomer = (c.customerName || '').toLowerCase().includes(query);
        const matchesPhone = (c.customerPhone || '').toLowerCase().includes(query);
        const matchesPlate = (c.vehiclePlateNumber || '').toLowerCase().includes(query);
        const matchesType = (c.incidentType || '').toLowerCase().includes(query);
        const matchesDesc = (c.description || '').toLowerCase().includes(query);
        const matchesRole = (c.targetRole || '').toLowerCase().includes(query);

        if (!matchesStaff && !matchesCustomer && !matchesPhone && !matchesPlate && !matchesType && !matchesDesc && !matchesRole) {
          return false;
        }
      }

      // 7. Date Range Filter
      if (startDate) {
        const itemDate = (c.dateTime || c.createdAt || '').split('T')[0];
        if (itemDate && itemDate < startDate) return false;
      }
      if (endDate) {
        const itemDate = (c.dateTime || c.createdAt || '').split('T')[0];
        if (itemDate && itemDate > endDate) return false;
      }

      return true;
    }).sort((a, b) => new Date(b.dateTime).getTime() - new Date(a.dateTime).getTime());
  }, [customerComplaints, typeViewFilter, sourceFilter, staffFilter, statusFilter, severityFilter, searchTerm, startDate, endDate]);

  // Pagination Calculations
  const totalPages = itemsPerPage === 'all' ? 1 : Math.max(1, Math.ceil(filteredList.length / itemsPerPage));
  const startIndex = itemsPerPage === 'all' ? 0 : (currentPage - 1) * itemsPerPage;
  const displayList = itemsPerPage === 'all' ? filteredList : filteredList.slice(startIndex, startIndex + itemsPerPage);

  // Incident & Suggestion presets
  const complaintIncidentTypes = [
    'Usafi Hafifu',
    'Gari Kukwaruzwa',
    'Kupotea kwa Vitu',
    'Kucheleweshwa kwa Huduma',
    'Lugha Chafu / Maadili Mabaya',
    'Uharibifu wa Vifaa au Mali',
    'Maji Kuingia Ndani',
    'Mgongano / Ajali Ndogo',
    'Malipo / Gharama Kutokueleweka',
    'Huduma Duni ya Kaunta (Cashier)',
    'Kutozingatia Maagizo ya Mteja',
    'Nyingine'
  ];

  const suggestionCategories = [
    'Maboresho ya Huduma kwa Wateja',
    'Vifaa, Mashine & Teknolojia Mpya',
    'Usafi, Mazingira & Usalama',
    'Mifumo ya Malipo, Bei & Vifurushi',
    'Ustawi wa Wafanyakazi & Motisha',
    'Uendeshaji, Utaratibu & Ufanisi',
    'Boresho la Eneo la Kusubiri Wateja',
    'Nyingine'
  ];

  // Collect any custom types recorded before so user can pick them again easily
  const existingCustomIncidentTypes = useMemo(() => {
    const customTypes = new Set<string>();
    customerComplaints.forEach(c => {
      if (c.incidentType && c.incidentType.trim()) {
        const val = c.incidentType.trim();
        if (!complaintIncidentTypes.includes(val) && !suggestionCategories.includes(val)) {
          customTypes.add(val);
        }
      }
    });
    return Array.from(customTypes).sort((a, b) => a.localeCompare(b));
  }, [customerComplaints, complaintIncidentTypes, suggestionCategories]);

  // Open modal for add or edit
  const handleOpenModal = (item?: CustomerComplaint, forceType?: FeedbackType) => {
    if (item) {
      setEditingComplaint(item);
      const isSuggestion = item.type === 'SUGGESTION';
      const presets = isSuggestion ? suggestionCategories : complaintIncidentTypes;
      const isPreset = presets.includes(item.incidentType || '');
      setIsCustomIncidentType(!isPreset);

      setFormData({
        type: item.type || 'COMPLAINT',
        sourceType: item.sourceType || 'CUSTOMER',
        customerName: item.customerName || '',
        customerId: item.customerId,
        customerPhone: item.customerPhone || '',
        targetRole: item.targetRole || 'WASHER',
        targetUserName: item.targetUserName || item.washerStaffName || '',
        targetUserId: item.targetUserId,
        washerStaffName: item.washerStaffName || item.targetUserName || '',
        incidentType: item.incidentType || (isSuggestion ? 'Maboresho ya Huduma kwa Wateja' : 'Usafi Hafifu'),
        description: item.description || '',
        vehiclePlateNumber: item.vehiclePlateNumber || '',
        dateTime: item.dateTime ? item.dateTime.slice(0, 16) : new Date().toISOString().slice(0, 16),
        severity: item.severity || 'MEDIUM',
        status: item.status || 'PENDING',
        resolutionNotes: item.resolutionNotes || ''
      });
    } else {
      setEditingComplaint(null);
      setIsCustomIncidentType(false);
      const chosenType: FeedbackType = forceType || (typeViewFilter !== 'all' ? typeViewFilter : 'COMPLAINT');
      const isSuggestion = chosenType === 'SUGGESTION';

      let defaultCustName = '';
      let defaultPhone = '';
      let defaultPlate = '';
      let defaultCustId: string | undefined;

      if (initialCustomerId) {
        const found = customers.find(c => c.id === initialCustomerId);
        if (found) {
          defaultCustName = found.name;
          defaultPhone = found.phone || '';
          defaultPlate = found.vehiclePlateNumber || '';
          defaultCustId = found.id;
        }
      }

      setFormData({
        type: chosenType,
        sourceType: 'CUSTOMER',
        customerName: defaultCustName,
        customerId: defaultCustId,
        customerPhone: defaultPhone,
        targetRole: 'WASHER',
        targetUserName: staffCatalog.washers[0] || staffCatalog.allStaff[0] || '',
        washerStaffName: staffCatalog.washers[0] || staffCatalog.allStaff[0] || '',
        incidentType: isSuggestion ? 'Maboresho ya Huduma kwa Wateja' : 'Usafi Hafifu',
        description: '',
        vehiclePlateNumber: defaultPlate,
        dateTime: new Date().toISOString().slice(0, 16),
        severity: 'MEDIUM',
        status: 'PENDING',
        resolutionNotes: ''
      });
    }
    setIsModalOpen(true);
  };

  // Quick Customer Selection
  const handleCustomerSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selectedId = e.target.value;
    if (!selectedId) return;
    const c = customers.find(cust => cust.id === selectedId);
    if (c) {
      setFormData(prev => ({
        ...prev,
        customerId: c.id,
        customerName: c.name,
        customerPhone: c.phone || prev.customerPhone,
        vehiclePlateNumber: c.vehiclePlateNumber || prev.vehiclePlateNumber
      }));
    }
  };

  // Quick Staff Submitter Selection (when submitter is a washer, cashier, staff, or admin)
  const handleStaffSubmitterSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const staffName = e.target.value;
    if (!staffName) return;
    const userFound = users.find(u => u.name === staffName);
    setFormData(prev => ({
      ...prev,
      customerName: staffName,
      customerPhone: userFound?.phone || prev.customerPhone
    }));
  };

  // Target Staff Selection
  const handleTargetStaffSelect = (staffName: string) => {
    const userFound = users.find(u => u.name === staffName);
    let detectedRole = formData.targetRole;

    if (userFound) {
      if (userFound.role === UserRole.CAR_WASH_STAFF || (userFound as any).role === 'WASHER') detectedRole = 'WASHER';
      else if (userFound.role === UserRole.CASHIER) detectedRole = 'CASHIER';
      else if (userFound.role === UserRole.ADMIN || (userFound as any).role === 'MANAGER' || (userFound as any).role === 'SUPER_ADMIN') detectedRole = 'ADMIN';
      else detectedRole = 'STAFF';
    }

    setFormData(prev => ({
      ...prev,
      targetUserName: staffName,
      washerStaffName: staffName,
      targetUserId: userFound?.id,
      targetRole: detectedRole
    }));
  };

  // Target Role Category Change (Only show that category's members)
  const handleTargetRoleChange = (roleId: string) => {
    let listForRole: string[] = [];
    if (roleId === 'WASHER') listForRole = staffCatalog.washers;
    else if (roleId === 'CASHIER') listForRole = staffCatalog.cashiers;
    else if (roleId === 'STAFF') listForRole = staffCatalog.generalStaff;
    else if (roleId === 'ADMIN') listForRole = staffCatalog.admins;
    else if (roleId === 'GENERAL') listForRole = ['Ofisi / Uongozi', 'Kaunta ya Malipo', 'Eneo la Kuoshea (Bay)', 'Jiko / Mkahawa'];

    // If current selected user is in this category, keep it; otherwise clear so user selects from this category
    const isCurrentValid = listForRole.includes(formData.targetUserName);
    const newStaffName = isCurrentValid ? formData.targetUserName : '';
    const userFound = users.find(u => u.name === newStaffName);

    setFormData(prev => ({
      ...prev,
      targetRole: roleId,
      targetUserName: newStaffName,
      washerStaffName: newStaffName,
      targetUserId: userFound?.id
    }));
  };

  // Submit Feedback Form
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.customerName.trim()) {
      showAlert(
        isSw ? 'Kosa' : 'Validation Error',
        formData.type === 'SUGGESTION'
          ? (isSw ? 'Tafadhali weka jina la mtoa pendekezo au chagua mteja/mfanyakazi!' : 'Please specify the name of who submitted this suggestion!')
          : (isSw ? 'Tafadhali weka jina la mteja au mhusika anayelalamika!' : 'Please specify customer or complainant name!')
      );
      return;
    }

    if (!formData.incidentType.trim()) {
      showAlert(
        isSw ? 'Kosa' : 'Validation Error',
        formData.type === 'SUGGESTION'
          ? (isSw ? 'Tafadhali weka au chagua aina ya pendekezo!' : 'Please specify suggestion category!')
          : (isSw ? 'Tafadhali weka au chagua aina ya lalamiko au tukio!' : 'Please specify incident or complaint type!')
      );
      return;
    }

    if (formData.type === 'COMPLAINT' && !formData.targetUserName.trim() && !formData.washerStaffName.trim()) {
      showAlert(
        isSw ? 'Kosa' : 'Validation Error',
        isSw ? 'Tafadhali chagua au weka mfanyakazi (muoshaji, cashier, staff au admin) anayelalamikiwa!' : 'Please specify the staff member involved!'
      );
      return;
    }

    if (!formData.description.trim()) {
      showAlert(
        isSw ? 'Kosa' : 'Validation Error',
        formData.type === 'SUGGESTION'
          ? (isSw ? 'Tafadhali weka maelezo ya kina ya pendekezo au wazo lako!' : 'Please provide detailed description of the suggestion!')
          : (isSw ? 'Tafadhali weka maelezo ya kina ya tukio au lalamiko!' : 'Please provide detailed description of the complaint!')
      );
      return;
    }

    const assignedStaff = formData.targetUserName.trim() || formData.washerStaffName.trim() || (formData.type === 'SUGGESTION' ? 'Ofisi / Jumla' : 'Staff');

    if (editingComplaint) {
      const updated: CustomerComplaint = {
        ...editingComplaint,
        type: formData.type,
        sourceType: formData.sourceType,
        customerName: formData.customerName.trim(),
        customerId: formData.customerId,
        customerPhone: formData.customerPhone.trim() || undefined,
        targetRole: formData.targetRole,
        targetUserName: assignedStaff,
        targetUserId: formData.targetUserId,
        washerStaffName: assignedStaff,
        incidentType: formData.incidentType,
        description: formData.description.trim(),
        vehiclePlateNumber: formData.vehiclePlateNumber.trim().toUpperCase() || undefined,
        dateTime: formData.dateTime,
        severity: formData.severity,
        status: formData.status,
        resolutionNotes: formData.resolutionNotes.trim() || undefined,
        resolvedAt: formData.status === 'RESOLVED' && !editingComplaint.resolvedAt ? new Date().toISOString() : editingComplaint.resolvedAt,
        resolvedBy: formData.status === 'RESOLVED' && !editingComplaint.resolvedBy ? 'Staff / Admin' : editingComplaint.resolvedBy
      };
      updateCustomerComplaint(updated);
      showAlert(
        isSw ? 'Imesasishwa' : 'Updated',
        formData.type === 'SUGGESTION'
          ? (isSw ? 'Pendekezo limesasishwa kikamilifu!' : 'Suggestion updated successfully!')
          : (isSw ? 'Lalamiko limesasishwa kikamilifu!' : 'Complaint updated successfully!')
      );
    } else {
      const newEntry: CustomerComplaint = {
        id: (formData.type === 'SUGGESTION' ? 'sug_' : 'comp_') + Date.now(),
        type: formData.type,
        sourceType: formData.sourceType,
        customerName: formData.customerName.trim(),
        customerId: formData.customerId,
        customerPhone: formData.customerPhone.trim() || undefined,
        targetRole: formData.targetRole,
        targetUserName: assignedStaff,
        targetUserId: formData.targetUserId,
        washerStaffName: assignedStaff,
        incidentType: formData.incidentType,
        description: formData.description.trim(),
        vehiclePlateNumber: formData.vehiclePlateNumber.trim().toUpperCase() || undefined,
        dateTime: formData.dateTime,
        severity: formData.severity,
        status: formData.status,
        resolutionNotes: formData.resolutionNotes.trim() || undefined,
        resolvedAt: formData.status === 'RESOLVED' ? new Date().toISOString() : undefined,
        resolvedBy: formData.status === 'RESOLVED' ? 'Staff / Admin' : undefined,
        createdAt: new Date().toISOString()
      };
      addCustomerComplaint(newEntry);
      showAlert(
        isSw ? 'Imerekodiwa' : 'Recorded',
        formData.type === 'SUGGESTION'
          ? (isSw ? `Pendekezo kutoka kwa ${newEntry.customerName} limerekodiwa kikamilifu!` : `Suggestion from ${newEntry.customerName} recorded successfully!`)
          : (isSw ? `Lalamiko dhidi ya ${newEntry.washerStaffName} limerekodiwa kikamilifu!` : `Complaint recorded successfully!`)
      );
    }

    setIsModalOpen(false);
    if (onClearInitialCustomer) onClearInitialCustomer();
  };

  // Delete Item
  const handleDelete = (id: string, name: string, isSuggestion: boolean) => {
    showConfirm(
      isSw ? (isSuggestion ? 'Futa Pendekezo' : 'Futa Lalamiko') : (isSuggestion ? 'Delete Suggestion' : 'Delete Complaint'),
      isSw 
        ? `Je, una uhakika unataka kufuta rekodi hii ya ${name}?` 
        : `Are you sure you want to delete this record for ${name}?`,
      () => {
        deleteCustomerComplaint(id);
      },
      isSw ? 'Ndio, Futa' : 'Yes, Delete',
      isSw ? 'Ghairi' : 'Cancel'
    );
  };

  // Quick Resolve / Implement
  const handleQuickResolve = (item: CustomerComplaint) => {
    const isSuggestion = item.type === 'SUGGESTION';
    const updated: CustomerComplaint = {
      ...item,
      status: 'RESOLVED',
      resolvedAt: new Date().toISOString(),
      resolvedBy: 'Manager'
    };
    updateCustomerComplaint(updated);
    showAlert(
      isSw ? (isSuggestion ? 'Limetiwa Sahihi' : 'Imetatuliwa') : (isSuggestion ? 'Implemented' : 'Resolved'),
      isSw 
        ? (isSuggestion ? `Pendekezo la ${item.customerName} limewekwa alama kama limetekelezwa/kukubaliwa.` : `Lalamiko limewekwa alama kama limetatuliwa.`) 
        : (isSuggestion ? 'Suggestion marked as implemented/approved.' : 'Complaint marked as resolved.')
    );
  };

  // Helper Badge Renderers
  const getRoleLabel = (role?: string) => {
    switch (role) {
      case 'WASHER':
        return isSw ? 'Muoshaji' : 'Washer';
      case 'CASHIER':
        return isSw ? 'Mweka Hazina (Cashier)' : 'Cashier';
      case 'STAFF':
        return isSw ? 'Mfanyakazi / Mhudumu' : 'Staff';
      case 'ADMIN':
        return isSw ? 'Msimamizi / Admin' : 'Admin';
      case 'GENERAL':
        return isSw ? 'Ofisi / Idara' : 'Office / General';
      default:
        return role || (isSw ? 'Mfanyakazi' : 'Staff');
    }
  };

  const getSourceBadge = (source?: FeedbackSource) => {
    switch (source) {
      case 'WASHER':
        return <span className="px-2 py-0.5 text-[10px] font-bold rounded-lg bg-cyan-100 dark:bg-cyan-950/40 text-cyan-800 dark:text-cyan-300 border border-cyan-200/50 flex items-center gap-1"><User className="w-3 h-3" />{isSw ? 'Muoshaji' : 'Washer'}</span>;
      case 'CASHIER':
        return <span className="px-2 py-0.5 text-[10px] font-bold rounded-lg bg-indigo-100 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-300 border border-indigo-200/50 flex items-center gap-1"><Briefcase className="w-3 h-3" />Cashier</span>;
      case 'STAFF':
        return <span className="px-2 py-0.5 text-[10px] font-bold rounded-lg bg-violet-100 dark:bg-violet-950/40 text-violet-800 dark:text-violet-300 border border-violet-200/50 flex items-center gap-1"><Users className="w-3 h-3" />Staff</span>;
      case 'ADMIN':
        return <span className="px-2 py-0.5 text-[10px] font-bold rounded-lg bg-purple-100 dark:bg-purple-950/40 text-purple-800 dark:text-purple-300 border border-purple-200/50 flex items-center gap-1"><Shield className="w-3 h-3" />Admin</span>;
      case 'OTHER':
        return <span className="px-2 py-0.5 text-[10px] font-bold rounded-lg bg-gray-100 dark:bg-slate-700 text-gray-700 dark:text-gray-300 border border-gray-200/50">{isSw ? 'Mwingine' : 'Other'}</span>;
      case 'CUSTOMER':
      default:
        return <span className="px-2 py-0.5 text-[10px] font-bold rounded-lg bg-blue-100 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 border border-blue-200/50 flex items-center gap-1"><User className="w-3 h-3" />{isSw ? 'Mteja' : 'Customer'}</span>;
    }
  };

  const getSeverityBadge = (severity?: ComplaintSeverity, isSuggestion?: boolean) => {
    if (isSuggestion) {
      switch (severity) {
        case 'CRITICAL':
          return <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-purple-100 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200/50">{isSw ? 'Kipaumbele Kikubwa Sana' : 'Top Priority'}</span>;
        case 'HIGH':
          return <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-400 border border-amber-200/50">{isSw ? 'Muhimu Sana' : 'High Importance'}</span>;
        case 'MEDIUM':
          return <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-emerald-100 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-400 border border-emerald-200/50">{isSw ? 'Muhimu (Medium)' : 'Normal'}</span>;
        case 'LOW':
        default:
          return <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-gray-100 dark:bg-slate-700 text-gray-700 dark:text-gray-300 border border-gray-200/50">{isSw ? 'Kawaida (Low)' : 'Low'}</span>;
      }
    }

    switch (severity) {
      case 'CRITICAL':
        return <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-red-100 dark:bg-red-950/40 text-red-700 dark:text-red-400 border border-red-200/50">{isSw ? 'Dharura / Kubwa Sana' : 'Critical'}</span>;
      case 'HIGH':
        return <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-400 border border-amber-200/50">{isSw ? 'Kiwango cha Juu' : 'High'}</span>;
      case 'MEDIUM':
        return <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-blue-100 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400 border border-blue-200/50">{isSw ? 'Kawaida' : 'Medium'}</span>;
      case 'LOW':
      default:
        return <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-gray-100 dark:bg-slate-700 text-gray-700 dark:text-gray-300 border border-gray-200/50">{isSw ? 'Ndogo' : 'Low'}</span>;
    }
  };

  const getStatusBadge = (status: ComplaintStatus, isSuggestion?: boolean) => {
    if (isSuggestion) {
      switch (status) {
        case 'PENDING':
          return <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-400 border border-amber-200/50 flex items-center gap-1.5"><Clock className="w-3 h-3" />{isSw ? 'Inasubiri Ukaguzi' : 'Under Review'}</span>;
        case 'INVESTIGATING':
          return <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-950/30 dark:text-blue-400 border border-blue-200/50 flex items-center gap-1.5"><AlertCircle className="w-3 h-3" />{isSw ? 'Inafanyiwa Tathmini' : 'In Progress'}</span>;
        case 'RESOLVED':
          return <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400 border border-emerald-200/50 flex items-center gap-1.5"><CheckCircle2 className="w-3 h-3" />{isSw ? 'Imekubaliwa & Kutekelezwa' : 'Implemented'}</span>;
        case 'DISMISSED':
          return <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-gray-100 text-gray-600 dark:bg-slate-700 dark:text-gray-400 border border-gray-200/50 flex items-center gap-1.5"><X className="w-3 h-3" />{isSw ? 'Haijatekelezwa (Closed)' : 'Closed'}</span>;
      }
    }

    switch (status) {
      case 'PENDING':
        return <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-400 border border-rose-200/50 flex items-center gap-1.5"><Clock className="w-3 h-3" />{isSw ? 'Inasubiri' : 'Pending'}</span>;
      case 'INVESTIGATING':
        return <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-400 border border-amber-200/50 flex items-center gap-1.5"><AlertCircle className="w-3 h-3" />{isSw ? 'Inachunguzwa' : 'Investigating'}</span>;
      case 'RESOLVED':
        return <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400 border border-emerald-200/50 flex items-center gap-1.5"><CheckCircle2 className="w-3 h-3" />{isSw ? 'Imetatuliwa' : 'Resolved'}</span>;
      case 'DISMISSED':
        return <span className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-gray-100 text-gray-600 dark:bg-slate-700 dark:text-gray-400 border border-gray-200/50 flex items-center gap-1.5"><X className="w-3 h-3" />{isSw ? 'Imeahirishwa' : 'Dismissed'}</span>;
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. TOP METRICS CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Feedback */}
        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">{isSw ? 'Jumla ya Rekodi' : 'Total Records'}</p>
            <p className="text-2xl font-black text-gray-900 dark:text-white mt-1">{metrics.total}</p>
            <p className="text-[11px] text-gray-500 font-semibold mt-0.5">
              {metrics.complaintsCount} {isSw ? 'Malalamiko' : 'Complaints'} • {metrics.suggestionsCount} {isSw ? 'Maoni' : 'Suggestions'}
            </p>
          </div>
          <div className="w-12 h-12 rounded-xl bg-blue-50 dark:bg-blue-950/30 text-blue-600 flex items-center justify-center shrink-0">
            <Layers className="w-6 h-6" />
          </div>
        </div>

        {/* Complaints Status */}
        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-rose-500 uppercase tracking-wider">{isSw ? 'Malalamiko Yanayosubiri' : 'Pending Complaints'}</p>
            <p className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-1">{metrics.pendingComplaints}</p>
            <p className="text-[11px] text-gray-500 font-semibold mt-0.5">
              {metrics.resolvedComplaints} {isSw ? 'Yameshatatuliwa' : 'Resolved'}
            </p>
          </div>
          <div className="w-12 h-12 rounded-xl bg-rose-50 dark:bg-rose-950/30 text-rose-600 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-6 h-6" />
          </div>
        </div>

        {/* Suggestions Status */}
        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-amber-500 uppercase tracking-wider">{isSw ? 'Mapendekezo & Maoni' : 'Suggestions'}</p>
            <p className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1">{metrics.suggestionsCount}</p>
            <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold mt-0.5">
              {metrics.implementedSuggestions} {isSw ? 'Yametekelezwa' : 'Implemented'}
            </p>
          </div>
          <div className="w-12 h-12 rounded-xl bg-amber-50 dark:bg-amber-950/30 text-amber-600 flex items-center justify-center shrink-0">
            <Lightbulb className="w-6 h-6" />
          </div>
        </div>

        {/* Total Resolved / Implemented */}
        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-emerald-500 uppercase tracking-wider">{isSw ? 'Yaliyofanyiwa Kazi' : 'Resolved / Done'}</p>
            <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1">{metrics.totalResolved}</p>
            <p className="text-[11px] text-gray-500 font-semibold mt-0.5">
              {metrics.total > 0 ? `${Math.round((metrics.totalResolved / metrics.total) * 100)}% ${isSw ? 'Kiwango cha Utatuzi' : 'Resolution Rate'}` : '100%'}
            </p>
          </div>
          <div className="w-12 h-12 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* 2. DYNAMIC ANALYSIS & RANKING SECTION (Staff Complaints Ranking OR Suggestions Breakdown) */}
      <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-gray-100 dark:border-slate-700 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3 border-b border-gray-100 dark:border-slate-700 pb-3">
          <div className="flex items-center space-x-3">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${analysisTab === 'STAFF' ? 'bg-red-100 text-red-600 dark:bg-red-950/40' : 'bg-amber-100 text-amber-600 dark:bg-amber-950/40'}`}>
              {analysisTab === 'STAFF' ? <BarChart3 className="w-5 h-5" /> : <Lightbulb className="w-5 h-5" />}
            </div>
            <div>
              <h3 className="text-base font-black text-gray-900 dark:text-white">
                {analysisTab === 'STAFF' 
                  ? (isSw ? 'Uchambuzi & Ulinganifu wa Malalamiko ya Wafanyakazi' : 'Staff Complaints Analysis & Ranking')
                  : (isSw ? 'Uchambuzi wa Vyanzo vya Mapendekezo & Maoni' : 'Suggestions & Feedback Sources Breakdown')}
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                {analysisTab === 'STAFF'
                  ? (isSw ? 'Fuatilia watumishi (waoshaji, makaeshia, wahudumu, n.k.) wenye malalamiko ili kurekebisha huduma.' : 'Track staff members (washers, cashiers, attendants, admins) with customer complaints.')
                  : (isSw ? 'Tazama mapendekezo yaliyotolewa na wateja, waoshaji, makaeshia, na wafanyakazi wengine.' : 'Explore ideas and constructive suggestions submitted by customers and staff.')}
              </p>
            </div>
          </div>

          {/* Toggle Tab */}
          <div className="flex items-center bg-gray-100 dark:bg-slate-700/60 p-1 rounded-xl">
            <button
              onClick={() => setAnalysisTab('STAFF')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                analysisTab === 'STAFF'
                  ? 'bg-white dark:bg-slate-800 text-red-600 shadow-sm'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-800'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>{isSw ? 'Malalamiko ya Wafanyakazi' : 'Staff Complaints'}</span>
            </button>
            <button
              onClick={() => setAnalysisTab('SUGGESTIONS')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                analysisTab === 'SUGGESTIONS'
                  ? 'bg-white dark:bg-slate-800 text-amber-600 shadow-sm'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-800'
              }`}
            >
              <Lightbulb className="w-3.5 h-3.5" />
              <span>{isSw ? 'Vyanzo vya Mapendekezo' : 'Suggestions Insights'}</span>
            </button>
          </div>
        </div>

        {/* TAB CONTENT 1: STAFF COMPLAINTS RANKING */}
        {analysisTab === 'STAFF' && (
          <div>
            {topComplainedStaff && (
              <div className="mb-4 bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900/40 p-3 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-center space-x-2.5">
                  <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
                  <div>
                    <span className="text-xs font-bold text-red-800 dark:text-red-300">
                      {isSw ? 'Mfanyakazi Mwenye Malalamiko Mengi Zaidi:' : 'Staff with Most Complaints:'}{' '}
                    </span>
                    <span className="text-sm font-black text-red-600 dark:text-red-400">
                      {topComplainedStaff.staffName} ({getRoleLabel(topComplainedStaff.role)}) — {topComplainedStaff.total} {isSw ? 'Malalamiko' : 'Complaints'}
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => setStaffFilter(topComplainedStaff.staffName)}
                  className="px-3 py-1 bg-white dark:bg-slate-800 text-red-600 dark:text-red-400 rounded-xl text-xs font-bold border border-red-200 dark:border-red-900/50 shadow-sm hover:bg-red-100 transition-all cursor-pointer"
                >
                  {isSw ? 'Chuja Malalamiko Yake' : 'Filter His Complaints'}
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {staffComplaintStats.length === 0 ? (
                <div className="col-span-full py-8 text-center text-xs font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/20 rounded-2xl border border-dashed border-emerald-200 dark:border-emerald-900/40">
                  <ThumbsUp className="w-6 h-6 mx-auto mb-2 text-emerald-500" />
                  {isSw ? 'Hakuna mfanyakazi mwenye malalamiko yoyote hadi sasa! Kazi safi na nidhamu ya hali ya juu.' : 'No complaints recorded against any staff member yet! Excellent performance.'}
                </div>
              ) : (
                staffComplaintStats.map((s, idx) => {
                  const isTop = idx === 0 && s.total > 0;
                  const isSelected = staffFilter.toLowerCase() === s.staffName.toLowerCase();

                  return (
                    <div 
                      key={s.staffName}
                      onClick={() => setStaffFilter(isSelected ? 'all' : s.staffName)}
                      className={`p-4 rounded-2xl border transition-all cursor-pointer relative overflow-hidden ${
                        isSelected
                          ? 'bg-blue-50/80 border-blue-400 dark:bg-blue-950/40 dark:border-blue-700 shadow-md'
                          : isTop
                          ? 'bg-white dark:bg-slate-800 border-red-300 dark:border-red-800/70 shadow-sm hover:border-red-400'
                          : 'bg-white dark:bg-slate-800 border-gray-200/80 dark:border-slate-700 hover:border-gray-300'
                      }`}
                    >
                      {isTop && (
                        <div className="absolute top-0 right-0 bg-red-600 text-white text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-bl-lg">
                          {isSw ? 'Namba 1 kwa Malalamiko' : 'Top Complaints'}
                        </div>
                      )}

                      <div className="flex items-center space-x-2.5">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 ${
                          isTop ? 'bg-red-100 text-red-700 dark:bg-red-950/40' : 'bg-gray-100 text-gray-700 dark:bg-slate-700 dark:text-gray-300'
                        }`}>
                          #{idx + 1}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-black text-gray-900 dark:text-white truncate">{s.staffName}</p>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-gray-100 dark:bg-slate-700 text-gray-600 dark:text-gray-300">
                              {getRoleLabel(s.role)}
                            </span>
                            <span className="text-[11px] font-semibold text-gray-500">
                              {s.total} {isSw ? 'Kero' : 'Cases'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 pt-3 border-t border-gray-100 dark:border-slate-700/60 flex justify-between items-center text-[11px]">
                        <span className="text-rose-600 dark:text-rose-400 font-bold">
                          {s.pending} {isSw ? 'Haijatatuliwa' : 'Pending'}
                        </span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                          {s.resolved} {isSw ? 'Imetatuliwa' : 'Resolved'}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* TAB CONTENT 2: SUGGESTIONS OVERVIEW BY SOURCE */}
        {analysisTab === 'SUGGESTIONS' && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {/* From Customers */}
            <div 
              onClick={() => { setTypeViewFilter('SUGGESTION'); setSourceFilter(sourceFilter === 'CUSTOMER' ? 'all' : 'CUSTOMER'); }}
              className={`p-4 rounded-2xl border transition-all cursor-pointer ${
                sourceFilter === 'CUSTOMER' && typeViewFilter === 'SUGGESTION'
                  ? 'bg-blue-50 border-blue-400 dark:bg-blue-950/40'
                  : 'bg-gray-50/50 dark:bg-slate-900/40 border-gray-100 dark:border-slate-800 hover:border-gray-300'
              }`}
            >
              <div className="flex items-center space-x-2 text-blue-600 mb-2">
                <User className="w-4 h-4" />
                <span className="text-xs font-bold">{isSw ? 'Kutoka kwa Wateja' : 'From Customers'}</span>
              </div>
              <p className="text-2xl font-black text-gray-900 dark:text-white">{suggestionsBySource.CUSTOMER || 0}</p>
              <p className="text-[10px] text-gray-400 mt-1">{isSw ? 'Maoni ya wateja wanaohudumiwa' : 'Service & facility reviews'}</p>
            </div>

            {/* From Washers */}
            <div 
              onClick={() => { setTypeViewFilter('SUGGESTION'); setSourceFilter(sourceFilter === 'WASHER' ? 'all' : 'WASHER'); }}
              className={`p-4 rounded-2xl border transition-all cursor-pointer ${
                sourceFilter === 'WASHER' && typeViewFilter === 'SUGGESTION'
                  ? 'bg-cyan-50 border-cyan-400 dark:bg-cyan-950/40'
                  : 'bg-gray-50/50 dark:bg-slate-900/40 border-gray-100 dark:border-slate-800 hover:border-gray-300'
              }`}
            >
              <div className="flex items-center space-x-2 text-cyan-600 mb-2">
                <Car className="w-4 h-4" />
                <span className="text-xs font-bold">{isSw ? 'Kutoka kwa Waoshaji' : 'From Washers'}</span>
              </div>
              <p className="text-2xl font-black text-gray-900 dark:text-white">{suggestionsBySource.WASHER || 0}</p>
              <p className="text-[10px] text-gray-400 mt-1">{isSw ? 'Vifaa, sabuni & mtiririko wa kazi' : 'Washing tools & workflows'}</p>
            </div>

            {/* From Cashiers */}
            <div 
              onClick={() => { setTypeViewFilter('SUGGESTION'); setSourceFilter(sourceFilter === 'CASHIER' ? 'all' : 'CASHIER'); }}
              className={`p-4 rounded-2xl border transition-all cursor-pointer ${
                sourceFilter === 'CASHIER' && typeViewFilter === 'SUGGESTION'
                  ? 'bg-indigo-50 border-indigo-400 dark:bg-indigo-950/40'
                  : 'bg-gray-50/50 dark:bg-slate-900/40 border-gray-100 dark:border-slate-800 hover:border-gray-300'
              }`}
            >
              <div className="flex items-center space-x-2 text-indigo-600 mb-2">
                <Briefcase className="w-4 h-4" />
                <span className="text-xs font-bold">{isSw ? 'Kutoka kwa Makaeshia' : 'From Cashiers'}</span>
              </div>
              <p className="text-2xl font-black text-gray-900 dark:text-white">{suggestionsBySource.CASHIER || 0}</p>
              <p className="text-[10px] text-gray-400 mt-1">{isSw ? 'Malipo, risiti & bili za wateja' : 'POS, receipts & cashflow'}</p>
            </div>

            {/* From Other Staff */}
            <div 
              onClick={() => { setTypeViewFilter('SUGGESTION'); setSourceFilter(sourceFilter === 'STAFF' ? 'all' : 'STAFF'); }}
              className={`p-4 rounded-2xl border transition-all cursor-pointer ${
                sourceFilter === 'STAFF' && typeViewFilter === 'SUGGESTION'
                  ? 'bg-violet-50 border-violet-400 dark:bg-violet-950/40'
                  : 'bg-gray-50/50 dark:bg-slate-900/40 border-gray-100 dark:border-slate-800 hover:border-gray-300'
              }`}
            >
              <div className="flex items-center space-x-2 text-violet-600 mb-2">
                <Users className="w-4 h-4" />
                <span className="text-xs font-bold">{isSw ? 'Wafanyakazi Wengine' : 'Other Staff'}</span>
              </div>
              <p className="text-2xl font-black text-gray-900 dark:text-white">{suggestionsBySource.STAFF || 0}</p>
              <p className="text-[10px] text-gray-400 mt-1">{isSw ? 'Wahudumu & uendeshaji' : 'Attendants & operations'}</p>
            </div>

            {/* From Admins */}
            <div 
              onClick={() => { setTypeViewFilter('SUGGESTION'); setSourceFilter(sourceFilter === 'ADMIN' ? 'all' : 'ADMIN'); }}
              className={`p-4 rounded-2xl border transition-all cursor-pointer ${
                sourceFilter === 'ADMIN' && typeViewFilter === 'SUGGESTION'
                  ? 'bg-purple-50 border-purple-400 dark:bg-purple-950/40'
                  : 'bg-gray-50/50 dark:bg-slate-900/40 border-gray-100 dark:border-slate-800 hover:border-gray-300'
              }`}
            >
              <div className="flex items-center space-x-2 text-purple-600 mb-2">
                <Shield className="w-4 h-4" />
                <span className="text-xs font-bold">{isSw ? 'Wasimamizi / Admin' : 'From Admins'}</span>
              </div>
              <p className="text-2xl font-black text-gray-900 dark:text-white">{suggestionsBySource.ADMIN || 0}</p>
              <p className="text-[10px] text-gray-400 mt-1">{isSw ? 'Sera, nidhamu & mikakati' : 'Policies & strategies'}</p>
            </div>
          </div>
        )}
      </div>

      {/* 3. TYPE VIEW TABS, SEARCH, FILTERS & ACTION BUTTONS */}
      <div className="bg-white dark:bg-slate-800 p-4 rounded-3xl border border-gray-100 dark:border-slate-700 shadow-sm space-y-4">
        {/* Top row: Type switcher tabs + Action buttons */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          {/* Feedback Type Tabs (All, Complaints, Suggestions) */}
          <div className="flex items-center bg-gray-100 dark:bg-slate-900/80 p-1.5 rounded-2xl border border-gray-200/60 dark:border-slate-700 overflow-x-auto">
            <button
              onClick={() => setTypeViewFilter('all')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all shrink-0 ${
                typeViewFilter === 'all'
                  ? 'bg-white dark:bg-slate-800 text-[#007AFF] shadow-sm'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              {isSw ? 'Yote (All Feedback)' : 'All Records'} ({metrics.total})
            </button>

            <button
              onClick={() => setTypeViewFilter('COMPLAINT')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 ${
                typeViewFilter === 'COMPLAINT'
                  ? 'bg-white dark:bg-slate-800 text-red-600 shadow-sm'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5 text-red-500" />
              <span>{isSw ? 'Malalamiko' : 'Complaints'}</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-black bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-400">
                {metrics.complaintsCount}
              </span>
            </button>

            <button
              onClick={() => setTypeViewFilter('SUGGESTION')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 ${
                typeViewFilter === 'SUGGESTION'
                  ? 'bg-white dark:bg-slate-800 text-amber-600 shadow-sm'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <Lightbulb className="w-3.5 h-3.5 text-amber-500" />
              <span>{isSw ? 'Mapendekezo & Maoni' : 'Suggestions'}</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-black bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400">
                {metrics.suggestionsCount}
              </span>
            </button>
          </div>

          {/* Action Buttons: Add Complaint OR Add Suggestion */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => handleOpenModal(undefined, 'COMPLAINT')}
              className="flex-1 sm:flex-initial px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold flex items-center justify-center space-x-1.5 shadow-md shadow-red-600/20 transition-all cursor-pointer shrink-0"
            >
              <ShieldAlert className="w-4 h-4" />
              <span>{isSw ? '+ Rekodi Lalamiko' : '+ Log Complaint'}</span>
            </button>

            <button
              onClick={() => handleOpenModal(undefined, 'SUGGESTION')}
              className="flex-1 sm:flex-initial px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold flex items-center justify-center space-x-1.5 shadow-md shadow-amber-500/20 transition-all cursor-pointer shrink-0"
            >
              <Lightbulb className="w-4 h-4" />
              <span>{isSw ? '+ Toa Pendekezo / Wazo' : '+ Add Suggestion'}</span>
            </button>
          </div>
        </div>

        {/* Date Filter & Quick Presets Strip */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2.5 pt-2 border-t border-gray-100 dark:border-slate-700/60">
          {/* Quick Date Buttons: Yesterday, Today, This Week, This Month, This Year, All */}
          <div className="flex items-center space-x-1 p-1 bg-gray-50 dark:bg-slate-900/80 rounded-2xl border border-gray-200/80 dark:border-slate-700 overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setQuickDateRange('YESTERDAY')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                activeQuickRange === 'YESTERDAY'
                  ? 'bg-[#007AFF] text-white shadow-sm'
                  : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-slate-800'
              }`}
            >
              {isSw ? 'Jana' : 'Yesterday'}
            </button>
            <button
              type="button"
              onClick={() => setQuickDateRange('TODAY')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                activeQuickRange === 'TODAY'
                  ? 'bg-[#007AFF] text-white shadow-sm'
                  : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-slate-800'
              }`}
            >
              {isSw ? 'Leo' : 'Today'}
            </button>
            <button
              type="button"
              onClick={() => setQuickDateRange('WEEK')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                activeQuickRange === 'WEEK'
                  ? 'bg-[#007AFF] text-white shadow-sm'
                  : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-slate-800'
              }`}
            >
              {isSw ? 'Wiki Hii' : 'This Week'}
            </button>
            <button
              type="button"
              onClick={() => setQuickDateRange('MONTH')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                activeQuickRange === 'MONTH'
                  ? 'bg-[#007AFF] text-white shadow-sm'
                  : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-slate-800'
              }`}
            >
              {isSw ? 'Mwezi Huu' : 'This Month'}
            </button>
            <button
              type="button"
              onClick={() => setQuickDateRange('YEAR')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                activeQuickRange === 'YEAR'
                  ? 'bg-[#007AFF] text-white shadow-sm'
                  : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-slate-800'
              }`}
            >
              {isSw ? 'Mwaka Huu' : 'This Year'}
            </button>
            <button
              type="button"
              onClick={() => setQuickDateRange('ALL')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                activeQuickRange === 'ALL' && !startDate && !endDate
                  ? 'bg-[#007AFF] text-white shadow-sm'
                  : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-slate-800'
              }`}
            >
              {isSw ? 'Zote' : 'All Time'}
            </button>
          </div>

          {/* Date From & Date To Inputs */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center space-x-1.5 bg-gray-50 dark:bg-slate-900/80 p-1 rounded-2xl border border-gray-200/80 dark:border-slate-700">
              <div className="flex items-center space-x-1 pl-2 text-gray-500 dark:text-gray-400">
                <Calendar className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="text-[11px] font-bold uppercase">{isSw ? 'Kuanzia:' : 'From:'}</span>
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
                <span className="text-[11px] font-bold uppercase">{isSw ? 'Hadi:' : 'To:'}</span>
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
                onClick={() => setQuickDateRange('ALL')}
                className="px-2.5 py-1.5 bg-gray-100 dark:bg-slate-700 hover:bg-gray-200 dark:hover:bg-slate-600 text-gray-700 dark:text-gray-200 rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
                title={isSw ? 'Rejesha tarehe zote' : 'Reset date range'}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isSw ? 'Weka Upya' : 'Reset'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Search input */}
        <div className="relative">
          <Search className="absolute left-3.5 top-3 w-4 h-4 text-gray-400" />
          <input
            type="text"
            placeholder={
              isSw 
                ? 'Tafuta kwa jina la mfanyakazi, mteja, mtoa maoni, namba ya gari, au maelezo...' 
                : 'Search by staff, customer, submitter, vehicle plate, or description...'
            }
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setCurrentPage(1);
            }}
            className="w-full pl-10 pr-4 py-2.5 bg-[#E3E3E8] dark:bg-slate-700/70 border-none rounded-xl text-sm text-gray-900 dark:text-white placeholder-gray-500 focus:bg-white dark:focus:bg-slate-600 focus:ring-2 focus:ring-[#007AFF] outline-none transition-all"
          />
        </div>

        {/* Filters bar */}
        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-gray-100 dark:border-slate-700/60 text-xs">
          <span className="text-gray-400 font-bold uppercase tracking-wider flex items-center gap-1">
            <Filter className="w-3.5 h-3.5" />
            {isSw ? 'Chuja:' : 'Filters:'}
          </span>

          {/* Staff Member Involved Filter */}
          <select
            value={staffFilter}
            onChange={(e) => setStaffFilter(e.target.value)}
            className="px-3 py-1.5 bg-gray-100 dark:bg-slate-700 text-gray-800 dark:text-gray-200 rounded-xl font-semibold outline-none border border-transparent focus:border-[#007AFF]"
          >
            <option value="all">{isSw ? 'Wafanyakazi Wote (All Staff)' : 'All Staff Members'}</option>
            {staffCatalog.washers.length > 0 && (
              <optgroup label={isSw ? 'Waoshaji (Washers)' : 'Washers'}>
                {staffCatalog.washers.map(w => (
                  <option key={w} value={w}>{w} (Washer)</option>
                ))}
              </optgroup>
            )}
            {staffCatalog.cashiers.length > 0 && (
              <optgroup label={isSw ? 'Makaeshia (Cashiers)' : 'Cashiers'}>
                {staffCatalog.cashiers.map(c => (
                  <option key={c} value={c}>{c} (Cashier)</option>
                ))}
              </optgroup>
            )}
            {staffCatalog.generalStaff.length > 0 && (
              <optgroup label={isSw ? 'Wafanyakazi Wengine (Staff)' : 'General Staff'}>
                {staffCatalog.generalStaff.map(s => (
                  <option key={s} value={s}>{s} (Staff)</option>
                ))}
              </optgroup>
            )}
            {staffCatalog.admins.length > 0 && (
              <optgroup label={isSw ? 'Wasimamizi (Admins)' : 'Admins'}>
                {staffCatalog.admins.map(a => (
                  <option key={a} value={a}>{a} (Admin)</option>
                ))}
              </optgroup>
            )}
          </select>

          {/* Submitter Source Filter */}
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as any)}
            className="px-3 py-1.5 bg-gray-100 dark:bg-slate-700 text-gray-800 dark:text-gray-200 rounded-xl font-semibold outline-none border border-transparent focus:border-[#007AFF]"
          >
            <option value="all">{isSw ? 'Mtoa Taarifa: Wote' : 'Source: All'}</option>
            <option value="CUSTOMER">{isSw ? 'Wateja (Customers)' : 'Customers'}</option>
            <option value="WASHER">{isSw ? 'Waoshaji (Washers)' : 'Washers'}</option>
            <option value="CASHIER">{isSw ? 'Makaeshia (Cashiers)' : 'Cashiers'}</option>
            <option value="STAFF">{isSw ? 'Wafanyakazi (Staff)' : 'Staff'}</option>
            <option value="ADMIN">{isSw ? 'Wasimamizi (Admins)' : 'Admins'}</option>
          </select>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 bg-gray-100 dark:bg-slate-700 text-gray-800 dark:text-gray-200 rounded-xl font-semibold outline-none border border-transparent focus:border-[#007AFF]"
          >
            <option value="all">{isSw ? 'Hali: Zote' : 'Status: All'}</option>
            <option value="PENDING">{isSw ? 'Inasubiri (Pending)' : 'Pending'}</option>
            <option value="INVESTIGATING">{isSw ? 'Inachunguzwa / Inafanyiwa Kazi' : 'Investigating'}</option>
            <option value="RESOLVED">{isSw ? 'Imetatuliwa / Imekubaliwa' : 'Resolved / Done'}</option>
            <option value="DISMISSED">{isSw ? 'Imeahirishwa (Dismissed)' : 'Dismissed'}</option>
          </select>

          {/* Severity Filter */}
          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            className="px-3 py-1.5 bg-gray-100 dark:bg-slate-700 text-gray-800 dark:text-gray-200 rounded-xl font-semibold outline-none border border-transparent focus:border-[#007AFF]"
          >
            <option value="all">{isSw ? 'Kipaumbele: Vyote' : 'Severity: All'}</option>
            <option value="CRITICAL">{isSw ? 'Dharura / Kubwa Sana' : 'Critical'}</option>
            <option value="HIGH">{isSw ? 'Kiwango cha Juu' : 'High'}</option>
            <option value="MEDIUM">{isSw ? 'Kawaida (Medium)' : 'Medium'}</option>
            <option value="LOW">{isSw ? 'Ndogo (Low)' : 'Low'}</option>
          </select>

          {/* Reset Filters */}
          {(searchTerm || typeViewFilter !== 'all' || sourceFilter !== 'all' || staffFilter !== 'all' || statusFilter !== 'all' || severityFilter !== 'all') && (
            <button
              onClick={() => {
                setSearchTerm('');
                setTypeViewFilter('all');
                setSourceFilter('all');
                setStaffFilter('all');
                setStatusFilter('all');
                setSeverityFilter('all');
              }}
              className="text-xs font-bold text-red-500 hover:text-red-700 underline ml-auto cursor-pointer"
            >
              {isSw ? 'Futa Vichujio Vyote' : 'Reset Filters'}
            </button>
          )}
        </div>
      </div>

      {/* 4. COMPLAINTS & SUGGESTIONS LIST TABLE / CARDS */}
      <div className="bg-white dark:bg-slate-800 rounded-3xl border border-gray-100 dark:border-slate-700 shadow-sm overflow-hidden">
        {filteredList.length === 0 ? (
          <div className="py-16 text-center space-y-3">
            <div className="w-14 h-14 bg-gray-100 dark:bg-slate-700 text-gray-400 rounded-full flex items-center justify-center mx-auto">
              <Sparkles className="w-7 h-7" />
            </div>
            <h3 className="text-base font-bold text-gray-800 dark:text-gray-200">
              {isSw ? 'Hakuna Rekodi Yoyote Iliyopatikana' : 'No Feedback Records Found'}
            </h3>
            <p className="text-xs text-gray-500 max-w-sm mx-auto">
              {isSw 
                ? 'Hakuna malalamiko au mapendekezo yanayolingana na vichujio ulivyochagua hivi sasa.' 
                : 'No complaints or suggestions match your current search and filter criteria.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-slate-700">
            {displayList.map(item => {
              const isSuggestion = item.type === 'SUGGESTION';
              const dateObj = new Date(item.dateTime);
              const formattedDate = dateObj.toLocaleDateString();
              const formattedTime = dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
              const staffInvolved = item.targetUserName || item.washerStaffName || 'Ofisi / Jumla';

              return (
                <div 
                  key={item.id} 
                  className={`p-5 transition-all space-y-3 ${
                    isSuggestion 
                      ? 'hover:bg-amber-50/40 dark:hover:bg-amber-950/10' 
                      : 'hover:bg-red-50/40 dark:hover:bg-red-950/10'
                  }`}
                >
                  {/* Card Header Strip */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {/* Type Badge */}
                      {isSuggestion ? (
                        <span className="px-2.5 py-1 text-xs font-black rounded-lg bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-300/60 flex items-center gap-1.5 shadow-xs">
                          <Lightbulb className="w-3.5 h-3.5" />
                          <span>{isSw ? 'PENDEKEZO' : 'SUGGESTION'}</span>
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 text-xs font-black rounded-lg bg-red-100 dark:bg-red-950/50 text-red-800 dark:text-red-300 border border-red-300/60 flex items-center gap-1.5 shadow-xs">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>{isSw ? 'LALAMIKO' : 'COMPLAINT'}</span>
                        </span>
                      )}

                      <span className="text-sm font-black text-gray-900 dark:text-white">
                        {item.incidentType}
                      </span>

                      {getSeverityBadge(item.severity, isSuggestion)}
                      {getStatusBadge(item.status, isSuggestion)}
                    </div>

                    <div className="flex items-center space-x-2 text-xs text-gray-400">
                      <Calendar className="w-3.5 h-3.5" />
                      <span>{formattedDate} {formattedTime}</span>
                    </div>
                  </div>

                  {/* Details Strip (Submitter, Target Staff, Vehicle) */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-gray-50 dark:bg-slate-700/50 p-3 rounded-2xl text-xs">
                    {/* Submitter (Customer or Staff) */}
                    <div className="flex items-center space-x-2.5">
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                        isSuggestion ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300' : 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                      }`}>
                        {isSuggestion ? <Lightbulb className="w-4 h-4" /> : <User className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="text-[10px] uppercase font-bold text-gray-400">
                            {isSw ? 'Mtoa Taarifa' : 'Submitted By'}
                          </p>
                          {getSourceBadge(item.sourceType)}
                        </div>
                        <p className="font-bold text-gray-900 dark:text-white truncate">{item.customerName}</p>
                        {item.customerPhone && (
                          <p className="text-[11px] text-gray-500 font-mono">{item.customerPhone}</p>
                        )}
                      </div>
                    </div>

                    {/* Staff Involved / Target */}
                    <div className="flex items-center space-x-2.5">
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                        isSuggestion ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40' : 'bg-red-100 text-red-700 dark:bg-red-950/40'
                      }`}>
                        {isSuggestion ? <Users className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[10px] uppercase font-bold text-gray-400">
                          {isSuggestion 
                            ? (isSw ? 'Idara / Mhusika Anayelengwa' : 'Target Dept / Staff') 
                            : (isSw ? 'Mfanyakazi Anayehusika' : 'Staff Involved')}
                        </p>
                        <p className={`font-bold truncate ${isSuggestion ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                          {staffInvolved}
                        </p>
                        <span className="text-[10px] font-semibold text-gray-500">
                          {getRoleLabel(item.targetRole)}
                        </span>
                      </div>
                    </div>

                    {/* Vehicle Plate (if recorded) */}
                    <div className="flex items-center space-x-2.5">
                      <div className="w-8 h-8 rounded-full bg-gray-200 text-gray-700 dark:bg-slate-600 dark:text-gray-300 flex items-center justify-center shrink-0">
                        <Car className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] uppercase font-bold text-gray-400">
                          {isSw ? 'Namba ya Gari (Hiari)' : 'Vehicle Plate'}
                        </p>
                        <p className="font-bold font-mono text-gray-900 dark:text-white">
                          {item.vehiclePlateNumber || (isSw ? 'Haijawekwa' : 'Not recorded')}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Description Box */}
                  <div className={`text-sm p-3 rounded-xl border ${
                    isSuggestion 
                      ? 'bg-amber-50/30 dark:bg-slate-800 border-amber-200/50 dark:border-slate-700/80 text-gray-800 dark:text-gray-200' 
                      : 'bg-white dark:bg-slate-800 border-gray-200/70 dark:border-slate-700/80 text-gray-700 dark:text-gray-300'
                  }`}>
                    <p className="text-xs font-semibold whitespace-pre-wrap">{item.description}</p>
                  </div>

                  {/* Resolution Notes (if resolved/reviewed) */}
                  {item.resolutionNotes && (
                    <div className="bg-emerald-50 dark:bg-emerald-950/20 p-3 rounded-xl border border-emerald-200/50 dark:border-emerald-900/30 text-xs text-emerald-800 dark:text-emerald-300 flex items-start space-x-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold">
                          {isSuggestion ? (isSw ? 'Maoni ya Uongozi / Uamuzi:' : 'Management Decision:') : (isSw ? 'Utatuzi / Hatua Zilizochukuliwa:' : 'Resolution Notes:')}{' '}
                        </span>
                        <span>{item.resolutionNotes}</span>
                        {item.resolvedAt && (
                          <span className="text-[10px] text-emerald-600 dark:text-emerald-400 block mt-0.5">
                            {isSw ? `Tarehe ya utekelezaji: ${new Date(item.resolvedAt).toLocaleString()}` : `Done on: ${new Date(item.resolvedAt).toLocaleString()}`}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Action Buttons Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center space-x-2">
                      {item.customerPhone && (
                        <a
                          href={`tel:${item.customerPhone}`}
                          className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-gray-700 dark:text-gray-200 rounded-xl text-xs font-bold transition-all flex items-center space-x-1"
                        >
                          <Phone className="w-3.5 h-3.5 text-blue-500" />
                          <span>{isSw ? 'Piga Simu' : 'Call'}</span>
                        </a>
                      )}

                      {item.customerPhone && (
                        <a
                          href={`https://wa.me/${item.customerPhone.replace(/^0/, '255')}?text=${encodeURIComponent(
                            isSw 
                              ? `Habari ${item.customerName}, tunawasiliana nawe kutoka ${settings.storeName || 'Ofisi'} kuhusu ${isSuggestion ? 'pendekezo lako zuri la' : 'lalamiko lako la'} "${item.incidentType}".`
                              : `Hello ${item.customerName}, contacting you from ${settings.storeName || 'Office'} regarding your ${isSuggestion ? 'suggestion' : 'complaint'}.`
                          )}`}
                          target="_blank"
                          rel="noreferrer"
                          className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300 rounded-xl text-xs font-bold transition-all flex items-center space-x-1"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>WhatsApp</span>
                        </a>
                      )}
                    </div>

                    <div className="flex items-center space-x-2 ml-auto">
                      {item.status !== 'RESOLVED' && (
                        <button
                          onClick={() => handleQuickResolve(item)}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all flex items-center space-x-1 shadow-sm cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>
                            {isSuggestion 
                              ? (isSw ? 'Weka Imefanyiwa Kazi' : 'Mark Implemented') 
                              : (isSw ? 'Weka Imetatuliwa' : 'Mark Resolved')}
                          </span>
                        </button>
                      )}

                      <button
                        onClick={() => handleOpenModal(item)}
                        className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-[#007AFF] dark:bg-slate-700 dark:text-blue-400 rounded-xl text-xs font-bold transition-all flex items-center space-x-1 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>{isSw ? 'Hariri' : 'Edit'}</span>
                      </button>

                      <button
                        onClick={() => handleDelete(item.id, item.customerName, isSuggestion)}
                        className="p-1.5 hover:bg-red-50 dark:hover:bg-red-950/30 text-red-500 rounded-xl transition-all cursor-pointer"
                        title={isSw ? 'Futa' : 'Delete'}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Pagination Controls Footer */}
        {filteredList.length > 0 && (
          <div className="flex flex-col sm:flex-row justify-between items-center gap-3 px-5 py-3.5 border-t border-gray-100 dark:border-slate-700 bg-gray-50/50 dark:bg-slate-800/50">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs text-gray-500 dark:text-gray-400 font-medium">
                {isSw
                  ? `Inaonyesha ${startIndex + 1} hadi ${Math.min(startIndex + (itemsPerPage === 'all' ? filteredList.length : itemsPerPage), filteredList.length)} kati ya ${filteredList.length} rekodi`
                  : `Showing ${startIndex + 1} to ${Math.min(startIndex + (itemsPerPage === 'all' ? filteredList.length : itemsPerPage), filteredList.length)} of ${filteredList.length} records`}
              </span>

              {/* Items Per Page Selector */}
              <div className="flex items-center space-x-1.5 bg-white dark:bg-slate-700 px-2.5 py-1 rounded-xl border border-gray-200 dark:border-slate-600 text-xs font-bold text-gray-700 dark:text-gray-300 shadow-xs">
                <List className="w-3.5 h-3.5 text-gray-400" />
                <span className="text-[11px] text-gray-400 uppercase">{isSw ? 'Kila ukurasa:' : 'Show:'}</span>
                <select
                  value={itemsPerPage}
                  onChange={(e) => {
                    setItemsPerPage(e.target.value === 'all' ? 'all' : Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  className="bg-transparent border-none outline-none cursor-pointer font-bold text-gray-800 dark:text-white"
                >
                  <option value={5}>5 {isSw ? 'rekodi' : 'items'}</option>
                  <option value={10}>10 {isSw ? 'rekodi' : 'items'}</option>
                  <option value={15}>15 {isSw ? 'rekodi' : 'items'}</option>
                  <option value={20}>20 {isSw ? 'rekodi' : 'items'}</option>
                  <option value={50}>50 {isSw ? 'rekodi' : 'items'}</option>
                  <option value="all">{isSw ? 'Zote (All)' : 'All'}</option>
                </select>
              </div>
            </div>

            {itemsPerPage !== 'all' && (
              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="p-1.5 rounded-lg hover:bg-gray-200 dark:hover:bg-slate-700 disabled:opacity-30 disabled:hover:bg-transparent transition-colors text-gray-600 dark:text-gray-400 cursor-pointer"
                  title={isSw ? 'Ukurasa uliopita' : 'Previous page'}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-bold text-gray-700 dark:text-gray-200 bg-white dark:bg-slate-700 px-3 py-1 rounded-lg border border-gray-200 dark:border-slate-600 shadow-xs">
                  {isSw ? `Ukurasa ${currentPage} wa ${totalPages}` : `Page ${currentPage} of ${totalPages}`}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="p-1.5 rounded-lg hover:bg-gray-200 dark:hover:bg-slate-700 disabled:opacity-30 disabled:hover:bg-transparent transition-colors text-gray-600 dark:text-gray-400 cursor-pointer"
                  title={isSw ? 'Ukurasa unaofuata' : 'Next page'}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 5. ADD / EDIT COMPLAINT OR SUGGESTION MODAL */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-md p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col my-8 max-h-[90vh] border border-gray-100 dark:border-slate-800">
            {/* Modal Header */}
            <div className="p-6 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center bg-gray-50/50 dark:bg-slate-800/50 shrink-0">
              <div className="flex items-center space-x-3">
                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                  formData.type === 'SUGGESTION' 
                    ? 'bg-amber-100 text-amber-600 dark:bg-amber-950/40' 
                    : 'bg-red-100 text-red-600 dark:bg-red-950/40'
                }`}>
                  {formData.type === 'SUGGESTION' ? <Lightbulb className="w-6 h-6" /> : <ShieldAlert className="w-6 h-6" />}
                </div>
                <div>
                  <h2 className="text-xl font-black text-gray-900 dark:text-white">
                    {editingComplaint 
                      ? (formData.type === 'SUGGESTION' ? (isSw ? 'Hariri Pendekezo / Wazo' : 'Edit Suggestion') : (isSw ? 'Hariri Lalamiko' : 'Edit Complaint')) 
                      : (formData.type === 'SUGGESTION' ? (isSw ? 'Toa Pendekezo au Wazo Jipya' : 'Add New Suggestion / Idea') : (isSw ? 'Rekodi Lalamiko la Mteja / Mfanyakazi' : 'Record Incident / Complaint'))}
                  </h2>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {formData.type === 'SUGGESTION'
                      ? (isSw ? 'Weka maoni na mapendekezo kutoka kwa wateja, waoshaji, kaunta au wahudumu' : 'Collect suggestions from customers, washers, cashiers or other staff')
                      : (isSw ? 'Chagua mfanyakazi anayehusika (muoshaji, cashier, staff au admin) na mteja' : 'Specify staff involved (washer, cashier, staff, admin) and customer details')}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="w-8 h-8 flex items-center justify-center bg-white dark:bg-slate-800 rounded-full text-gray-500 hover:text-gray-900 dark:hover:text-white border border-gray-200 dark:border-slate-700 shadow-sm cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Form Body */}
            <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5 flex-1">
              {/* PRIMARY TOGGLE: LALAMIKO (COMPLAINT) vs PENDEKEZO (SUGGESTION) */}
              <div className="bg-gray-100 dark:bg-slate-800/90 p-1.5 rounded-2xl flex items-center border border-gray-200/60 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setFormData({ 
                    ...formData, 
                    type: 'COMPLAINT',
                    incidentType: isCustomIncidentType ? formData.incidentType : 'Usafi Hafifu'
                  })}
                  className={`flex-1 py-2.5 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer ${
                    formData.type === 'COMPLAINT'
                      ? 'bg-red-600 text-white shadow-md shadow-red-600/20'
                      : 'text-gray-600 dark:text-gray-400 hover:text-gray-900'
                  }`}
                >
                  <ShieldAlert className="w-4 h-4" />
                  <span>{isSw ? 'LALAMIKO / KERO (COMPLAINT)' : 'COMPLAINT'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setFormData({ 
                    ...formData, 
                    type: 'SUGGESTION',
                    incidentType: isCustomIncidentType ? formData.incidentType : 'Maboresho ya Huduma kwa Wateja'
                  })}
                  className={`flex-1 py-2.5 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer ${
                    formData.type === 'SUGGESTION'
                      ? 'bg-amber-500 text-white shadow-md shadow-amber-500/20'
                      : 'text-gray-600 dark:text-gray-400 hover:text-gray-900'
                  }`}
                >
                  <Lightbulb className="w-4 h-4" />
                  <span>{isSw ? 'PENDEKEZO / WAZO (SUGGESTION)' : 'SUGGESTION'}</span>
                </button>
              </div>

              {/* MTOA MAONI / CHANZO (WHO PROVIDED THIS FEEDBACK) */}
              <div className="bg-gray-50/70 dark:bg-slate-800/50 p-4 rounded-2xl border border-gray-200/60 dark:border-slate-700/60 space-y-3">
                <label className="block text-xs font-black text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                  {isSw ? '1. Mtoa Taarifa / Chanzo (Submitted By) *' : '1. Submitted By (Source) *'}
                </label>

                {/* Source buttons */}
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-xs font-bold">
                  {[
                    { id: 'CUSTOMER', label: isSw ? 'Mteja' : 'Customer', icon: User },
                    { id: 'WASHER', label: isSw ? 'Muoshaji' : 'Washer', icon: Car },
                    { id: 'CASHIER', label: 'Cashier', icon: Briefcase },
                    { id: 'STAFF', label: isSw ? 'Staff' : 'Staff', icon: Users },
                    { id: 'ADMIN', label: isSw ? 'Admin' : 'Admin', icon: Shield },
                    { id: 'OTHER', label: isSw ? 'Mwingine' : 'Other', icon: Sparkles },
                  ].map(src => {
                    const Icon = src.icon;
                    const isSelected = formData.sourceType === src.id;
                    return (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => {
                          setFormData(prev => ({
                            ...prev,
                            sourceType: src.id as FeedbackSource,
                            // If switching to a staff source, we can prepopulate first member
                            customerName: src.id === 'WASHER' ? (staffCatalog.washers[0] || '') :
                                          src.id === 'CASHIER' ? (staffCatalog.cashiers[0] || '') :
                                          src.id === 'ADMIN' ? (staffCatalog.admins[0] || '') :
                                          src.id === 'STAFF' ? (staffCatalog.generalStaff[0] || '') :
                                          prev.customerName
                          }));
                        }}
                        className={`py-2 px-2 rounded-xl border flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-[#007AFF] text-white border-[#007AFF] shadow-xs'
                            : 'bg-white dark:bg-slate-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-slate-700 hover:border-gray-300'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span className="text-[11px] truncate">{src.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* If Customer Source: Pick from customer database or type */}
                {formData.sourceType === 'CUSTOMER' ? (
                  <div className="space-y-2 pt-1">
                    <select
                      value={formData.customerId || ''}
                      onChange={handleCustomerSelect}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                    >
                      <option value="">{isSw ? '-- Chagua mteja aliyesajiliwa (Hiari) --' : '-- Quick pick registered customer (Optional) --'}</option>
                      {customers.map(c => (
                        <option key={c.id} value={c.id}>
                          {c.name} {c.phone ? `(${c.phone})` : ''} {c.vehiclePlateNumber ? `[${c.vehiclePlateNumber}]` : ''}
                        </option>
                      ))}
                    </select>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        placeholder={isSw ? 'Jina la Mteja *' : 'Customer Name *'}
                        value={formData.customerName}
                        onChange={(e) => setFormData({ ...formData, customerName: e.target.value })}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                      />
                      <input
                        type="text"
                        placeholder={isSw ? 'Namba ya Simu (Hiari)' : 'Phone Number'}
                        value={formData.customerPhone}
                        onChange={(e) => setFormData({ ...formData, customerPhone: e.target.value })}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                      />
                    </div>
                  </div>
                ) : (
                  /* If Staff / Washer / Cashier / Admin Source */
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <select
                          value={formData.customerName}
                          onChange={handleStaffSubmitterSelect}
                          className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                        >
                          <option value="">{isSw ? '-- Chagua Mfanyakazi / Mtumiaji --' : '-- Select Staff / User --'}</option>
                          {formData.sourceType === 'WASHER' && staffCatalog.washers.map(w => <option key={w} value={w}>{w}</option>)}
                          {formData.sourceType === 'CASHIER' && staffCatalog.cashiers.map(c => <option key={c} value={c}>{c}</option>)}
                          {formData.sourceType === 'STAFF' && staffCatalog.generalStaff.map(s => <option key={s} value={s}>{s}</option>)}
                          {formData.sourceType === 'ADMIN' && staffCatalog.admins.map(a => <option key={a} value={a}>{a}</option>)}
                          {formData.sourceType === 'OTHER' && staffCatalog.allStaff.map(all => <option key={all} value={all}>{all}</option>)}
                        </select>
                      </div>
                      <div>
                        <input
                          type="text"
                          required
                          placeholder={isSw ? 'Au Andika Jina la Mtoa Maoni *' : 'Or Type Submitter Name *'}
                          value={formData.customerName}
                          onChange={(e) => setFormData({ ...formData, customerName: e.target.value })}
                          className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* TARGET STAFF MEMBER / DEPARTMENT INVOLVED */}
              <div className="bg-gray-50/70 dark:bg-slate-800/50 p-4 rounded-2xl border border-gray-200/60 dark:border-slate-700/60 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-black text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                    {formData.type === 'SUGGESTION'
                      ? (isSw ? '2. Idara au Mfanyakazi Anayelengwa (Target)' : '2. Target Department or Staff')
                      : (isSw ? '2. Mfanyakazi Anayehusika / Kulalamikiwa *' : '2. Staff Member Involved *')}
                  </label>
                  <span className="text-[10px] text-gray-400">
                    {formData.type === 'SUGGESTION' ? (isSw ? 'Hiari' : 'Optional') : (isSw ? 'Lazima' : 'Required')}
                  </span>
                </div>

                {/* Role Filter Buttons */}
                <div className="flex flex-wrap gap-1.5 text-xs font-bold">
                  {[
                    { id: 'WASHER', label: isSw ? 'Muoshaji (Washer)' : 'Washer', count: staffCatalog.washers.length },
                    { id: 'CASHIER', label: isSw ? 'Cashier' : 'Cashier', count: staffCatalog.cashiers.length },
                    { id: 'STAFF', label: isSw ? 'Mhudumu (Staff)' : 'Staff', count: staffCatalog.generalStaff.length },
                    { id: 'ADMIN', label: isSw ? 'Msimamizi (Admin)' : 'Admin', count: staffCatalog.admins.length },
                    { id: 'GENERAL', label: isSw ? 'Ofisi / Idara Nzima' : 'General Office', count: 4 },
                  ].map(r => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => handleTargetRoleChange(r.id)}
                      className={`px-3 py-1.5 rounded-xl border transition-all cursor-pointer text-[11px] flex items-center gap-1.5 ${
                        formData.targetRole === r.id
                          ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                          : 'bg-white dark:bg-slate-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-slate-700 hover:border-gray-300'
                      }`}
                    >
                      <span>{r.label}</span>
                      <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                        formData.targetRole === r.id ? 'bg-white/25 text-white' : 'bg-gray-100 dark:bg-slate-700 text-gray-600 dark:text-gray-400'
                      }`}>
                        {r.count}
                      </span>
                    </button>
                  ))}
                </div>

                {/* Dropdown of staff matching the role or custom input */}
                <div className="space-y-1.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-gray-500 font-semibold mb-1">
                        {formData.targetRole === 'WASHER' && (isSw ? 'Chagua muoshaji (Waoshaji tu):' : 'Select washer (Washers only):')}
                        {formData.targetRole === 'CASHIER' && (isSw ? 'Chagua cashier (Makaeshia tu):' : 'Select cashier (Cashiers only):')}
                        {formData.targetRole === 'STAFF' && (isSw ? 'Chagua mhudumu / staff tu:' : 'Select staff member only:')}
                        {formData.targetRole === 'ADMIN' && (isSw ? 'Chagua msimamizi / admin tu:' : 'Select admin member only:')}
                        {formData.targetRole === 'GENERAL' && (isSw ? 'Chagua idara / kitengo:' : 'Select department / unit:')}
                      </label>
                      <select
                        value={formData.targetUserName}
                        onChange={(e) => {
                          if (e.target.value === '__CUSTOM_STAFF__') {
                            setFormData(prev => ({ ...prev, targetUserName: '', washerStaffName: '' }));
                          } else {
                            handleTargetStaffSelect(e.target.value);
                          }
                        }}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                      >
                        <option value="">
                          {formData.targetRole === 'WASHER' && (isSw ? '-- Chagua Muoshaji (Waoshaji Tu) --' : '-- Select Washer (Washers Only) --')}
                          {formData.targetRole === 'CASHIER' && (isSw ? '-- Chagua Cashier (Makaeshia Tu) --' : '-- Select Cashier (Cashiers Only) --')}
                          {formData.targetRole === 'STAFF' && (isSw ? '-- Chagua Mhudumu / Staff Tu --' : '-- Select Staff Member Only --')}
                          {formData.targetRole === 'ADMIN' && (isSw ? '-- Chagua Msimamizi / Admin Tu --' : '-- Select Admin Member Only --')}
                          {formData.targetRole === 'GENERAL' && (isSw ? '-- Chagua Idara / Sehemu Husika --' : '-- Select Department / Unit --')}
                        </option>

                        {/* 1. WASHER ONLY */}
                        {formData.targetRole === 'WASHER' && (
                          staffCatalog.washers.length > 0 ? (
                            staffCatalog.washers.map(w => <option key={w} value={w}>🚗 {w}</option>)
                          ) : (
                            <option value="" disabled>{isSw ? '(Hakuna waoshaji waliopo - andika mwenyewe pembeni)' : '(No washers found - type custom name)'}</option>
                          )
                        )}

                        {/* 2. CASHIER ONLY */}
                        {formData.targetRole === 'CASHIER' && (
                          staffCatalog.cashiers.length > 0 ? (
                            staffCatalog.cashiers.map(c => <option key={c} value={c}>💼 {c}</option>)
                          ) : (
                            <option value="" disabled>{isSw ? '(Hakuna cashier aliyepo - andika mwenyewe pembeni)' : '(No cashiers found - type custom name)'}</option>
                          )
                        )}

                        {/* 3. STAFF ONLY */}
                        {formData.targetRole === 'STAFF' && (
                          staffCatalog.generalStaff.length > 0 ? (
                            staffCatalog.generalStaff.map(s => <option key={s} value={s}>👤 {s}</option>)
                          ) : (
                            <option value="" disabled>{isSw ? '(Hakuna staff mwingine aliyepo - andika mwenyewe pembeni)' : '(No other staff found - type custom name)'}</option>
                          )
                        )}

                        {/* 4. ADMIN ONLY */}
                        {formData.targetRole === 'ADMIN' && (
                          staffCatalog.admins.length > 0 ? (
                            staffCatalog.admins.map(a => <option key={a} value={a}>🛡️ {a}</option>)
                          ) : (
                            <option value="" disabled>{isSw ? '(Hakuna admin aliyepatikana)' : '(No admins found)'}</option>
                          )
                        )}

                        {/* 5. GENERAL OFFICE / UNIT ONLY */}
                        {formData.targetRole === 'GENERAL' && (
                          <>
                            <option value="Ofisi / Uongozi">🏢 Ofisi / Uongozi</option>
                            <option value="Kaunta ya Malipo">💳 Kaunta ya Malipo</option>
                            <option value="Eneo la Kuoshea (Bay)">🚿 Eneo la Kuoshea (Bay)</option>
                            <option value="Jiko / Mkahawa">🍽️ Jiko / Mkahawa</option>
                          </>
                        )}

                        <option value="__CUSTOM_STAFF__">{isSw ? '✍️ + Andika Jina Lolote Mwenyewe (Custom)...' : '✍️ + Type Custom Name...'}</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] text-gray-500 font-semibold mb-1">
                        {isSw ? 'Au andika jina lolote mwenyewe (Custom):' : 'Or type custom staff / unit:'}
                      </label>
                      <input
                        type="text"
                        placeholder={isSw ? 'Andika jina la mfanyakazi au idara...' : 'Type staff name or department...'}
                        value={formData.targetUserName}
                        onChange={(e) => setFormData({ 
                          ...formData, 
                          targetUserName: e.target.value,
                          washerStaffName: e.target.value 
                        })}
                        className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* CATEGORY, VEHICLE PLATE & DATE/TIME */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                      {formData.type === 'SUGGESTION' 
                        ? (isSw ? 'Aina ya Pendekezo *' : 'Suggestion Category *') 
                        : (isSw ? 'Aina ya Lalamiko / Tukio *' : 'Incident Type *')}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const nextVal = !isCustomIncidentType;
                        setIsCustomIncidentType(nextVal);
                        if (!nextVal) {
                          setFormData(prev => ({
                            ...prev,
                            incidentType: prev.type === 'SUGGESTION' ? suggestionCategories[0] : complaintIncidentTypes[0]
                          }));
                        } else {
                          setFormData(prev => ({ ...prev, incidentType: '' }));
                        }
                      }}
                      className="text-[11px] font-bold text-[#007AFF] hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      {isCustomIncidentType 
                        ? (isSw ? '← Chagua Orodha' : '← Choose Preset') 
                        : (isSw ? '✍️ + Andika Mwenyewe' : '✍️ + Type Custom')}
                    </button>
                  </div>

                  {isCustomIncidentType ? (
                    <div className="space-y-1.5">
                      <div className="relative">
                        <input
                          type="text"
                          required
                          autoFocus
                          placeholder={
                            formData.type === 'SUGGESTION'
                              ? (isSw ? 'Andika aina ya pendekezo hapa (mf. Programu ya Simu, Sare, Bei)...' : 'Type custom suggestion category...')
                              : (isSw ? 'Andika aina ya lalamiko hapa (mf. Kauli Chafu, Kupotea kwa Vitu)...' : 'Type custom complaint / incident type...')
                          }
                          value={formData.incidentType}
                          onChange={(e) => setFormData({ ...formData, incidentType: e.target.value })}
                          className="w-full px-3 py-2 bg-white dark:bg-slate-900 border-2 border-[#007AFF] rounded-xl text-xs font-semibold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                        />
                      </div>
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="text-blue-600 dark:text-blue-400 font-semibold flex items-center gap-1">
                          <Sparkles className="w-3 h-3" />
                          {isSw ? 'Unaandika aina maalum (custom add)' : 'Entering custom type'}
                        </span>
                        {existingCustomIncidentTypes.length > 0 && (
                          <span className="text-gray-400">
                            {isSw ? 'Imehifadhiwa' : 'Saved'}
                          </span>
                        )}
                      </div>

                      {/* Quick pills of previously typed custom incident types */}
                      {existingCustomIncidentTypes.length > 0 && (
                        <div className="pt-1">
                          <p className="text-[10px] text-gray-400 font-medium mb-1">
                            {isSw ? 'Uliowahi kuandika hivi karibuni:' : 'Recently typed custom types:'}
                          </p>
                          <div className="flex flex-wrap gap-1 max-h-16 overflow-y-auto">
                            {existingCustomIncidentTypes.map(cType => (
                              <button
                                key={cType}
                                type="button"
                                onClick={() => setFormData({ ...formData, incidentType: cType })}
                                className={`text-[10px] px-2 py-0.5 rounded-lg border transition-all cursor-pointer ${
                                  formData.incidentType === cType
                                    ? 'bg-[#007AFF] text-white border-[#007AFF]'
                                    : 'bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-slate-700 hover:border-gray-300'
                                }`}
                              >
                                {cType}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <select
                      value={formData.incidentType}
                      onChange={(e) => {
                        if (e.target.value === '__CUSTOM__') {
                          setIsCustomIncidentType(true);
                          setFormData({ ...formData, incidentType: '' });
                        } else {
                          setFormData({ ...formData, incidentType: e.target.value });
                        }
                      }}
                      className="w-full px-3 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                    >
                      <optgroup label={formData.type === 'SUGGESTION' ? (isSw ? 'Makundi ya Kawaida' : 'Standard Categories') : (isSw ? 'Aina za Kawaida' : 'Standard Types')}>
                        {(formData.type === 'SUGGESTION' ? suggestionCategories : complaintIncidentTypes).map(t => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </optgroup>

                      {existingCustomIncidentTypes.length > 0 && (
                        <optgroup label={isSw ? 'Aina Maalum Zilizowahi Kuandikwa (Custom)' : 'Previously Added Custom Types'}>
                          {existingCustomIncidentTypes.map(cType => (
                            <option key={'custom_' + cType} value={cType}>{cType}</option>
                          ))}
                        </optgroup>
                      )}

                      <option value="__CUSTOM__">
                        {isSw ? '✍️ + Andika Aina Yako Mwenyewe (Custom Add)...' : '✍️ + Write Custom Type...'}
                      </option>
                    </select>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
                    {isSw ? 'Namba ya Gari (Hiari)' : 'Vehicle Plate (Optional)'}
                  </label>
                  <input
                    type="text"
                    placeholder="T 123 ABC"
                    value={formData.vehiclePlateNumber}
                    onChange={(e) => setFormData({ ...formData, vehiclePlateNumber: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                  />
                </div>
              </div>

              {/* DATE/TIME, SEVERITY / PRIORITY, AND STATUS */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
                    {isSw ? 'Tarehe na Muda *' : 'Date & Time *'}
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={formData.dateTime}
                    onChange={(e) => setFormData({ ...formData, dateTime: e.target.value })}
                    className="w-full px-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
                    {formData.type === 'SUGGESTION' 
                      ? (isSw ? 'Umuhimu (Priority)' : 'Priority Level') 
                      : (isSw ? 'Kiwango cha Ukubwa' : 'Severity Level')}
                  </label>
                  <select
                    value={formData.severity}
                    onChange={(e) => setFormData({ ...formData, severity: e.target.value as ComplaintSeverity })}
                    className="w-full px-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                  >
                    <option value="LOW">{isSw ? 'Ndogo / Kawaida' : 'Low'}</option>
                    <option value="MEDIUM">{isSw ? 'Kawaida (Medium)' : 'Medium'}</option>
                    <option value="HIGH">{isSw ? 'Kubwa / Muhimu' : 'High'}</option>
                    <option value="CRITICAL">{isSw ? 'Dharura / Kubwa Sana' : 'Critical'}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
                    {isSw ? 'Hali ya Sasa (Status)' : 'Current Status'}
                  </label>
                  <select
                    value={formData.status}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value as ComplaintStatus })}
                    className="w-full px-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                  >
                    <option value="PENDING">{formData.type === 'SUGGESTION' ? (isSw ? 'Inasubiri Ukaguzi' : 'Under Review') : (isSw ? 'Inasubiri' : 'Pending')}</option>
                    <option value="INVESTIGATING">{formData.type === 'SUGGESTION' ? (isSw ? 'Inafanyiwa Tathmini' : 'In Progress') : (isSw ? 'Inachunguzwa' : 'Investigating')}</option>
                    <option value="RESOLVED">{formData.type === 'SUGGESTION' ? (isSw ? 'Imekubaliwa & Kutekelezwa' : 'Implemented') : (isSw ? 'Imetatuliwa' : 'Resolved')}</option>
                    <option value="DISMISSED">{formData.type === 'SUGGESTION' ? (isSw ? 'Haijatekelezwa (Closed)' : 'Closed') : (isSw ? 'Imeahirishwa' : 'Dismissed')}</option>
                  </select>
                </div>
              </div>

              {/* DETAILED DESCRIPTION */}
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
                  {formData.type === 'SUGGESTION'
                    ? (isSw ? 'Maelezo Kamili ya Pendekezo / Wazo Lako *' : 'Detailed Suggestion Description *')
                    : (isSw ? 'Maelezo Kamili ya Tukio au Lalamiko *' : 'Detailed Incident Description *')}
                </label>
                <textarea
                  required
                  rows={3}
                  placeholder={
                    formData.type === 'SUGGESTION'
                      ? (isSw ? 'Eleza pendekezo lako, faida zake kwa biashara, na jinsi ya kulitekeleza...' : 'Explain your idea, benefits for business, and suggested implementation...')
                      : (isSw ? 'Eleza kilichotokea, kosa lililofanyika, na madai ya mteja au mfanyakazi...' : 'Explain what happened, mistakes made, and customer complaint...')
                  }
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  className="w-full px-3 py-2 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
              </div>

              {/* RESOLUTION / MANAGEMENT NOTES */}
              <div>
                <label className="block text-xs font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider mb-1.5">
                  {formData.type === 'SUGGESTION'
                    ? (isSw ? 'Maoni ya Uongozi / Hatua Zilizochukuliwa (Management Feedback)' : 'Management Feedback / Implementation Steps')
                    : (isSw ? 'Hatua za Utatuzi / Muafaka (Resolution Notes)' : 'Resolution & Remedial Action Notes')}
                </label>
                <textarea
                  rows={2}
                  placeholder={
                    formData.type === 'SUGGESTION'
                      ? (isSw ? 'Mfano: Wazo limekubaliwa, vifaa vimeagizwa, utekelezaji unaanza juma lijalo...' : 'e.g. Approved, equipment purchased, rollout scheduled...')
                      : (isSw ? 'Mfano: Gari limerudiwa kuoshwa bure, muoshaji ameonywa, mteja ameridhika...' : 'e.g. Car rewashed, washer reprimanded, customer compensated...')
                  }
                  value={formData.resolutionNotes}
                  onChange={(e) => setFormData({ ...formData, resolutionNotes: e.target.value })}
                  className="w-full px-3 py-2 bg-emerald-50/50 dark:bg-slate-800 border border-emerald-200 dark:border-emerald-900/50 rounded-xl text-xs text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {/* Modal Action Buttons */}
              <div className="pt-4 border-t border-gray-100 dark:border-slate-800 flex justify-end space-x-3">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-5 py-2.5 bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-300 rounded-xl text-xs font-bold transition-all cursor-pointer"
                >
                  {isSw ? 'Ghairi' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className={`px-6 py-2.5 text-white rounded-xl text-xs font-bold shadow-md transition-all cursor-pointer ${
                    formData.type === 'SUGGESTION' 
                      ? 'bg-amber-500 hover:bg-amber-600 shadow-amber-500/20' 
                      : 'bg-red-600 hover:bg-red-700 shadow-red-600/20'
                  }`}
                >
                  {editingComplaint 
                    ? (isSw ? 'Hifadhi Mabadiliko' : 'Save Changes') 
                    : (formData.type === 'SUGGESTION' 
                        ? (isSw ? 'Hifadhi Pendekezo Hili' : 'Save Suggestion') 
                        : (isSw ? 'Rekodi Lalamiko Hili' : 'Save Complaint'))}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
