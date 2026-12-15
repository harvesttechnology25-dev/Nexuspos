import React, { useState, useMemo, useEffect } from 'react';
import { useStore } from '../context/StoreContext';
import { Supplier } from '../types';
import { Search, Plus, Edit, Trash2, Truck, Phone, Mail, MapPin, Globe, X, List, ChevronDown, ChevronLeft, ChevronRight, Printer, FileText, FileSpreadsheet } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';

const Suppliers: React.FC = () => {
  const { suppliers, addSupplier, updateSupplier, deleteSupplier, t, settings, showConfirm } = useStore();
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  
  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState<number | 'all'>(20);

  // Form State
  const [formData, setFormData] = useState<Partial<Supplier>>({});

  // Reset pagination when search changes
  useEffect(() => {
      setCurrentPage(1);
  }, [searchTerm, itemsPerPage]);

  const filteredSuppliers = useMemo(() => {
    return suppliers.filter(s => 
      s.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
      s.contactPerson.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.phone.includes(searchTerm)
    );
  }, [suppliers, searchTerm]);

  // Pagination Logic
  const totalPages = itemsPerPage === 'all' ? 1 : Math.ceil(filteredSuppliers.length / itemsPerPage);
  const startIndex = itemsPerPage === 'all' ? 0 : (currentPage - 1) * itemsPerPage;
  const displaySuppliers = itemsPerPage === 'all' 
      ? filteredSuppliers 
      : filteredSuppliers.slice(startIndex, startIndex + itemsPerPage);

  const openModal = (supplier?: Supplier) => {
    if (supplier) {
        setEditingSupplier(supplier);
        setFormData(supplier);
    } else {
        setEditingSupplier(null);
        setFormData({ name: '', contactPerson: '', email: '', phone: '', address: '' });
    }
    setIsModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
      e.preventDefault();
      const supplierData = {
          ...formData,
          id: editingSupplier ? editingSupplier.id : Math.random().toString(36).substr(2, 9),
      } as Supplier;

      if (editingSupplier) {
          updateSupplier(supplierData);
      } else {
          addSupplier(supplierData);
      }
      setIsModalOpen(false);
  };

  const handleDelete = (id: string) => {
      const title = settings.language === 'sw' ? 'Futa Msambazaji' : 'Delete Supplier';
      const msg = settings.language === 'sw' 
          ? 'Je, una uhakika unataka kumfuta msambazaji huyu?' 
          : 'Are you sure you want to delete this supplier?';
      showConfirm(title, msg, () => {
          deleteSupplier(id);
      }, settings.language === 'sw' ? 'Okey' : 'Confirm', settings.language === 'sw' ? 'Ghairi' : 'Cancel');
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
    doc.text("Suppliers List", 14, 45);
    
    const tableData = filteredSuppliers.map(s => [
        s.name,
        s.contactPerson,
        s.phone,
        s.email,
        s.address
    ]);

    autoTable(doc, {
        head: [['Company', 'Contact Person', 'Phone', 'Email', 'Address']],
        body: tableData,
        startY: 50,
        theme: 'striped',
        headStyles: { fillColor: [90, 200, 250] } 
    });
    
    doc.save(`suppliers_list.pdf`);
  };

  const handleExportExcel = () => {
     const data = filteredSuppliers.map(s => ({
          Company: s.name,
          Contact_Person: s.contactPerson,
          Phone: s.phone,
          Email: s.email,
          Address: s.address,
          Website: s.website || ''
     }));
     const ws = XLSX.utils.json_to_sheet(data);
     const wb = XLSX.utils.book_new();
     XLSX.utils.book_append_sheet(wb, ws, "Suppliers");
     XLSX.writeFile(wb, "suppliers_list.xlsx");
  };

  return (
    <div id="suppliers-print-area" className="px-3 sm:px-4 md:px-5 py-4 space-y-5 md:space-y-6 w-full">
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
          <h1 className="text-4xl font-bold text-gray-900 dark:text-white tracking-tight">{t('Suppliers')}</h1>
          <p className="text-gray-500 dark:text-gray-400 mt-2 text-lg">{t('Manage suppliers')}</p>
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
                onClick={() => openModal()}
                className="ios-btn bg-[#5AC8FA] hover:bg-blue-400 text-white px-5 py-2.5 rounded-full font-semibold flex items-center space-x-2 shadow-lg shadow-blue-500/20 ml-2"
            >
                <Plus className="w-5 h-5" />
                <span>{t('Add Supplier')}</span>
            </button>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] p-4 flex flex-col md:flex-row items-center gap-4 border border-gray-100 dark:border-slate-700 no-print">
        <div className="relative flex-1 w-full">
            <Search className="absolute left-3 top-2.5 w-5 h-5 text-gray-400" />
            <input 
                type="text" 
                placeholder="Search suppliers..." 
                className="w-full pl-10 pr-4 py-2.5 bg-[#E3E3E8] dark:bg-slate-700 border-none rounded-xl text-gray-900 dark:text-white placeholder-gray-500 focus:bg-white dark:focus:bg-slate-600 focus:ring-2 focus:ring-[#5AC8FA] outline-none transition-all"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
            />
        </div>

        {/* Pagination Controls */}
        <div className="relative group w-full md:w-auto">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400"><List className="w-4 h-4" /></div>
            <select value={itemsPerPage} onChange={(e) => setItemsPerPage(e.target.value === 'all' ? 'all' : Number(e.target.value))} className="w-full md:w-auto appearance-none bg-white dark:bg-slate-700 border border-gray-200 dark:border-slate-700 text-gray-900 dark:text-white text-sm font-semibold rounded-xl pl-9 pr-8 py-2.5 outline-none focus:bg-gray-50 dark:focus:bg-slate-600 transition-all cursor-pointer min-w-[120px]">
                <option value={10}>10 items</option>
                <option value={20}>20 items</option>
                <option value={30}>30 items</option>
                <option value="all">All items</option>
            </select>
            <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      </div>

      {displaySuppliers.length > 0 ? (
        <>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {displaySuppliers.map(supplier => (
                    <div key={supplier.id} className="bg-white dark:bg-slate-800 p-6 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 dark:border-slate-700 group hover:shadow-lg transition-all relative break-inside-avoid">
                        {/* Actions (Visible on hover) */}
                        <div className="absolute top-4 right-4 flex space-x-1 opacity-0 group-hover:opacity-100 transition-opacity no-print">
                            <button onClick={() => openModal(supplier)} className="p-2 text-gray-400 dark:text-gray-500 hover:text-[#5AC8FA] dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-full transition-colors">
                                <Edit className="w-4 h-4" />
                            </button>
                            <button onClick={() => handleDelete(supplier.id)} className="p-2 text-gray-400 dark:text-gray-500 hover:text-red-500 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-full transition-colors">
                                <Trash2 className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="flex items-center space-x-4 mb-6">
                            <div className="w-16 h-16 bg-blue-50 dark:bg-blue-900/20 rounded-full flex items-center justify-center text-blue-500 shadow-sm">
                                <Truck className="w-8 h-8" />
                            </div>
                            <div>
                                <h3 className="text-lg font-bold text-gray-900 dark:text-white">{supplier.name}</h3>
                                <div className="flex items-center space-x-1 text-gray-500 dark:text-gray-400 text-xs mt-1">
                                    <span>{supplier.contactPerson}</span>
                                </div>
                            </div>
                        </div>

                        <div className="space-y-3">
                            {supplier.email && (
                                <div className="flex items-center space-x-3 text-sm text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-slate-900/50 p-2.5 rounded-xl">
                                    <Mail className="w-4 h-4 text-gray-400 shrink-0" />
                                    <span className="truncate">{supplier.email}</span>
                                </div>
                            )}
                            {supplier.phone && (
                                <div className="flex items-center space-x-3 text-sm text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-slate-900/50 p-2.5 rounded-xl">
                                    <Phone className="w-4 h-4 text-gray-400 shrink-0" />
                                    <span>{supplier.phone}</span>
                                </div>
                            )}
                            {supplier.address && (
                                <div className="flex items-center space-x-3 text-sm text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-slate-900/50 p-2.5 rounded-xl">
                                    <MapPin className="w-4 h-4 text-gray-400 shrink-0" />
                                    <span className="truncate">{supplier.address}</span>
                                </div>
                            )}
                            {supplier.website && (
                                <div className="flex items-center space-x-3 text-sm text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-slate-900/50 p-2.5 rounded-xl">
                                    <Globe className="w-4 h-4 text-gray-400 shrink-0" />
                                    <a href={supplier.website} target="_blank" rel="noreferrer" className="truncate hover:underline text-blue-600 dark:text-blue-400">{supplier.website}</a>
                                </div>
                            )}
                        </div>
                    </div>
                ))}
            </div>

            {/* Pagination Footer */}
            {itemsPerPage !== 'all' && filteredSuppliers.length > 0 && (
                <div className="flex justify-between items-center px-4 py-2 border-t border-gray-100 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-xl no-print mt-6">
                    <span className="text-xs text-gray-500 dark:text-gray-400 font-medium">
                        Showing {startIndex + 1} to {Math.min(startIndex + itemsPerPage, filteredSuppliers.length)} of {filteredSuppliers.length} entries
                    </span>
                    <div className="flex items-center space-x-2">
                        <button 
                            onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                            disabled={currentPage === 1}
                            className="p-2 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-700 disabled:opacity-30 disabled:hover:bg-transparent transition-colors text-gray-600 dark:text-gray-400"
                        >
                            <ChevronLeft className="w-4 h-4" />
                        </button>
                        <span className="text-xs font-bold text-gray-700 dark:text-gray-200 bg-gray-50 dark:bg-slate-700 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-slate-600 shadow-sm">
                            Page {currentPage} of {totalPages}
                        </span>
                        <button 
                            onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                            disabled={currentPage === totalPages}
                            className="p-2 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-700 disabled:opacity-30 disabled:hover:bg-transparent transition-colors text-gray-600 dark:text-gray-400"
                        >
                            <ChevronRight className="w-4 h-4" />
                        </button>
                    </div>
                </div>
            )}
        </>
      ) : (
        <div className="text-center py-20 text-gray-400 dark:text-slate-600">
            <Truck className="w-16 h-16 mx-auto mb-4 text-gray-200 dark:text-slate-700" />
            <p className="text-lg font-medium">No suppliers found</p>
        </div>
      )}

      {/* Modal */}
      {isModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-md p-4 no-print">
              <div className="bg-white dark:bg-slate-900 rounded-[2rem] w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
                  <div className="p-6 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center bg-gray-50/50 dark:bg-slate-800/50">
                      <h2 className="text-xl font-bold text-gray-900 dark:text-white">{editingSupplier ? 'Edit Supplier' : 'Add Supplier'}</h2>
                      <button onClick={() => setIsModalOpen(false)} className="w-8 h-8 flex items-center justify-center bg-white dark:bg-slate-800 rounded-full text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white shadow-sm"><X className="w-5 h-5"/></button>
                  </div>
                  
                  <form onSubmit={handleSave} className="p-6 space-y-6 overflow-y-auto">
                      <div>
                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">Company Name</label>
                          <input type="text" required className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#5AC8FA] outline-none text-gray-900 dark:text-white" value={formData.name || ''} onChange={e => setFormData({...formData, name: e.target.value})} />
                      </div>
                      
                      <div>
                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">Contact Person</label>
                          <input type="text" required className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#5AC8FA] outline-none text-gray-900 dark:text-white" value={formData.contactPerson || ''} onChange={e => setFormData({...formData, contactPerson: e.target.value})} />
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                          <div>
                              <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">Email</label>
                              <input type="email" className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#5AC8FA] outline-none text-gray-900 dark:text-white" value={formData.email || ''} onChange={e => setFormData({...formData, email: e.target.value})} />
                          </div>
                          <div>
                              <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">Phone</label>
                              <input type="tel" className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#5AC8FA] outline-none text-gray-900 dark:text-white" value={formData.phone || ''} onChange={e => setFormData({...formData, phone: e.target.value})} />
                          </div>
                      </div>

                      <div>
                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">Address</label>
                          <textarea className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#5AC8FA] outline-none resize-none text-gray-900 dark:text-white" rows={3} value={formData.address || ''} onChange={e => setFormData({...formData, address: e.target.value})} />
                      </div>

                      <div>
                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">Website</label>
                          <input type="text" className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#5AC8FA] outline-none text-gray-900 dark:text-white" value={formData.website || ''} onChange={e => setFormData({...formData, website: e.target.value})} placeholder="https://" />
                      </div>

                      <div className="flex justify-end pt-4 border-t border-gray-100 dark:border-slate-800">
                          <button type="button" onClick={() => setIsModalOpen(false)} className="px-6 py-3 text-gray-600 dark:text-gray-400 font-bold hover:bg-gray-50 dark:hover:bg-slate-800 rounded-xl mr-2">Cancel</button>
                          <button type="submit" className="px-8 py-3 bg-[#5AC8FA] hover:bg-blue-500 text-white font-bold rounded-xl shadow-lg shadow-blue-500/30">{editingSupplier ? 'Save Changes' : 'Add Supplier'}</button>
                      </div>
                  </form>
              </div>
          </div>
      )}
    </div>
  );
};

export default Suppliers;