import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useStore } from '../context/StoreContext';
import { PurchaseOrder, POItem, Product } from '../types';
import { ClipboardList, Plus, Search, Check, X, Trash2, Printer, Edit, Eye, Archive, PackagePlus, ArrowRightCircle, Filter, ChevronDown, List, ChevronLeft, ChevronRight, FileText, FileSpreadsheet, DollarSign, Package, Mail, Send, Loader2, MapPin, Phone, CheckSquare, Square, RotateCcw, ArrowRight, RefreshCw } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { sendPurchaseOrderEmail } from '../services/emailService';

const PurchaseOrders: React.FC = () => {
  const { purchaseOrders, returnPurchaseOrders, suppliers, products, addPurchaseOrder, updatePurchaseOrder, deletePurchaseOrder, receivePurchaseOrder, addPOItemToInventory, formatPrice, user, t, addProduct, categories, getLocalDate, settings } = useStore();
  const isSw = settings.language === 'sw';
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPO, setEditingPO] = useState<PurchaseOrder | null>(null);
  const [isEmailSending, setIsEmailSending] = useState(false);

  // Searchable Item Filter state & refs
  const [itemFilterSearch, setItemFilterSearch] = useState('');
  const [isItemFilterOpen, setIsItemFilterOpen] = useState(false);
  const itemFilterRef = useRef<HTMLDivElement>(null);
  const itemFilterSearchInputRef = useRef<HTMLInputElement>(null);

  // Custom Confirmation Dialog State
  const [confirmDialog, setConfirmDialog] = useState<{
      isOpen: boolean;
      title: string;
      message: string;
      onConfirm: () => void;
      confirmText?: string;
      cancelText?: string;
  }>({
      isOpen: false,
      title: '',
      message: '',
      onConfirm: () => {},
      confirmText: 'Okey',
      cancelText: 'Cancel'
  });

  const showConfirm = (title: string, message: string, onConfirm: () => void, confirmText = 'Okey', cancelText?: string) => {
      setConfirmDialog({
          isOpen: true,
          title,
          message,
          onConfirm: () => {
              onConfirm();
              setConfirmDialog(p => ({ ...p, isOpen: false }));
          },
          confirmText,
          cancelText
      });
  };

  const showAlert = (title: string, message: string) => {
      showConfirm(title, message, () => {}, 'Okey');
  };
  
  // Selection State
  const [selectedPOIds, setSelectedPOIds] = useState<Set<string>>(new Set());
  
  // Filters State
  const today = new Date();
  const firstDay = new Date(today.getFullYear(), today.getMonth(), 1);
  const [startDate, setStartDate] = useState(getLocalDate(firstDay));
  const [endDate, setEndDate] = useState(getLocalDate(today));
  const [statusFilter, setStatusFilter] = useState('all');
  const [supplierFilter, setSupplierFilter] = useState('all');
  const [itemFilter, setItemFilter] = useState('all');

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState<number | 'all'>(20);

  // Form State
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [poItems, setPoItems] = useState<POItem[]>([]);
  const [itemSearch, setItemSearch] = useState('');
  
  // Click outside listener for Item Filter Dropdown
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (itemFilterRef.current && !itemFilterRef.current.contains(event.target as Node)) {
        setIsItemFilterOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Auto-focus search inside item filter
  useEffect(() => {
    if (isItemFilterOpen) {
      setTimeout(() => {
        itemFilterSearchInputRef.current?.focus();
      }, 50);
    }
  }, [isItemFilterOpen]);

  // Selected item object for display badge
  const selectedItemObj = useMemo(() => {
    if (itemFilter === 'all') return null;
    return products.find(p => p.id === itemFilter) || null;
  }, [products, itemFilter]);

  // Items filtered inside the Searchable Item Filter dropdown
  const dropdownFilteredItems = useMemo(() => {
    if (!itemFilterSearch.trim()) return products;
    const query = itemFilterSearch.toLowerCase();
    return products.filter(p => {
      const catName = categories.find(c => c.id === p.categoryId)?.name || '';
      return (
        p.name.toLowerCase().includes(query) ||
        p.sku.toLowerCase().includes(query) ||
        catName.toLowerCase().includes(query) ||
        (p.supplier && p.supplier.toLowerCase().includes(query))
      );
    });
  }, [products, itemFilterSearch, categories]);

  // Helper for adding items to PO
  const filteredProducts = useMemo(() => {
      if (!itemSearch) return [];
      return products.filter(p => p.name.toLowerCase().includes(itemSearch.toLowerCase()) || p.sku.includes(itemSearch));
  }, [products, itemSearch]);

  const filteredPOs = useMemo(() => {
      return purchaseOrders.filter(po => {
          const poDate = getLocalDate(new Date(po.date));
          const dateMatch = poDate >= startDate && poDate <= endDate;
          const searchMatch = 
              po.id.toLowerCase().includes(searchTerm.toLowerCase()) || 
              po.supplierName.toLowerCase().includes(searchTerm.toLowerCase());
          const statusMatch = statusFilter === 'all' || po.status === statusFilter;
          const supplierMatch = supplierFilter === 'all' || po.supplierId === supplierFilter;
          const itemMatch = itemFilter === 'all' || po.items.some(item => item.productId === itemFilter);
          return dateMatch && searchMatch && statusMatch && supplierMatch && itemMatch;
      }).sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [purchaseOrders, searchTerm, startDate, endDate, statusFilter, supplierFilter, itemFilter, getLocalDate]);

  // Helper to get total returned qty for a specific item in a PO
  const getReturnedQty = (poId: string, productId: string) => {
    return returnPurchaseOrders
        .filter(r => r.purchaseOrderId === poId)
        .flatMap(r => r.items)
        .filter(i => i.productId === productId)
        .reduce((sum, i) => sum + i.quantity, 0);
  };

  // Helper to get total confirmed refunded value for a PO
  const getConfirmedRefundValue = (poId: string) => {
    return returnPurchaseOrders
        .filter(r => r.purchaseOrderId === poId && r.status === 'REFUNDED')
        .reduce((sum, r) => sum + r.totalAmount, 0);
  };

  // Helper to check if a PO has any returns (pending or confirmed)
  const hasReturns = (poId: string) => {
    return returnPurchaseOrders.some(r => r.purchaseOrderId === poId);
  };

  // Selection Helpers
  const toggleSelectAll = () => {
    if (selectedPOIds.size === filteredPOs.length) {
      setSelectedPOIds(new Set());
    } else {
      setSelectedPOIds(new Set(filteredPOs.map(po => po.id)));
    }
  };

  const toggleSelectPO = (id: string) => {
    const next = new Set(selectedPOIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedPOIds(next);
  };

  const poSummary = useMemo(() => {
      return filteredPOs.reduce((acc, po) => {
          const itemCount = po.items.reduce((sum, item) => sum + item.quantity, 0);
          return {
              totalCost: acc.totalCost + po.totalCost,
              totalItems: acc.totalItems + itemCount,
              count: acc.count + 1
          };
      }, { totalCost: 0, totalItems: 0, count: 0 });
  }, [filteredPOs]);

  useEffect(() => {
      setCurrentPage(1);
      setSelectedPOIds(new Set()); // Reset selection on filter change
  }, [searchTerm, startDate, endDate, statusFilter, supplierFilter, itemFilter, itemsPerPage]);

  const totalPages = itemsPerPage === 'all' ? 1 : Math.ceil(filteredPOs.length / itemsPerPage);
  const startIndex = itemsPerPage === 'all' ? 0 : (currentPage - 1) * itemsPerPage;
  const displayPOs = itemsPerPage === 'all' 
      ? filteredPOs 
      : filteredPOs.slice(startIndex, startIndex + itemsPerPage);

  const openModal = (po?: PurchaseOrder) => {
      if (po) {
          setEditingPO(po);
          setSelectedSupplierId(po.supplierId);
          setPoItems(po.items);
      } else {
          setEditingPO(null);
          setSelectedSupplierId('');
          setPoItems([]);
          setItemSearch('');
      }
      setIsModalOpen(true);
  };

  const handleAddItem = (product: any) => {
      const existing = poItems.find(i => i.productId === product.id);
      if (existing) return;
      setPoItems([...poItems, {
          productId: product.id,
          productName: product.name,
          quantity: 1,
          unitCost: product.buyingPrice || 0,
          isInventoryUpdated: false
      }]);
      setItemSearch('');
  };

  const handleAddNewItem = () => {
      if (!itemSearch.trim()) return;
      const tempId = `NEW-${Date.now()}`;
      setPoItems([...poItems, {
          productId: tempId,
          productName: itemSearch.trim(),
          quantity: 1,
          unitCost: 0,
          sellingPrice: 0,
          isInventoryUpdated: false
      }]);
      setItemSearch('');
  };

  const updateItem = (productId: string, field: 'quantity' | 'unitCost' | 'sellingPrice', value: number) => {
      setPoItems(prev => prev.map(item => {
          if (item.productId === productId) {
              return { ...item, [field]: value };
          }
          return item;
      }));
  };

  const removeItem = (productId: string) => {
      setPoItems(prev => prev.filter(i => i.productId !== productId));
  };

  const handleAddToInventory = (item: POItem) => {
      const title = settings.language === 'sw' ? 'Unda Bidhaa' : 'Create Product';
      const msg = settings.language === 'sw' 
          ? `Unda bidhaa mpya "${item.productName}" kwenye stoo?` 
          : `Create new product "${item.productName}" in inventory?`;
      
      showConfirm(title, msg, () => {
          const realId = Math.random().toString(36).substr(2, 9);
          const newProduct: Product = {
              id: realId,
              name: item.productName,
              categoryId: categories[0]?.id || 'general',
              price: item.sellingPrice || (item.unitCost * 1.3), 
              buyingPrice: item.unitCost,
              stock: editingPO && editingPO.status === 'RECEIVED' ? item.quantity : 0, 
              openBalance: 0,
              sku: 'PO-' + Math.random().toString(36).substr(2, 6).toUpperCase(),
              unit: 'Pcs',
              lowStockThreshold: 10,
              expiryAlertThreshold: 30,
              imageUrl: `https://ui-avatars.com/api/?name=${encodeURIComponent(item.productName)}&background=random`
          };
          addProduct(newProduct);
          
          const updatedItems = poItems.map(i => i.productId === item.productId ? { ...i, productId: realId, isInventoryUpdated: editingPO?.status === 'RECEIVED' } : i);
          setPoItems(updatedItems);
          if (editingPO) {
              const updatedPO = { ...editingPO, items: updatedItems };
              updatePurchaseOrder(updatedPO);
              setEditingPO(updatedPO);
          }
      }, settings.language === 'sw' ? 'Okey' : 'Confirm', settings.language === 'sw' ? 'Ghairi' : 'Cancel');
  };

  const handleSyncItem = (item: POItem) => {
    if (!editingPO || editingPO.status !== 'RECEIVED') return;
    const title = settings.language === 'sw' ? 'Ongeza Kwenye Stoo' : 'Sync to Inventory';
    const msg = settings.language === 'sw'
        ? `Ongeza idadi ya ${item.quantity} ya "${item.productName}" kwenye stoo?`
        : `Add ${item.quantity} units of "${item.productName}" to inventory stock?`;

    showConfirm(title, msg, () => {
        addPOItemToInventory(editingPO.id, item.productId);
        // Update local state to reflect change immediately
        setPoItems(prev => prev.map(i => i.productId === item.productId ? { ...i, isInventoryUpdated: true } : i));
        setEditingPO(prev => prev ? {
            ...prev,
            items: prev.items.map(i => i.productId === item.productId ? { ...i, isInventoryUpdated: true } : i)
        } : null);
    }, settings.language === 'sw' ? 'Okey' : 'Confirm', settings.language === 'sw' ? 'Ghairi' : 'Cancel');
  };

  const handleSave = () => {
      if (!selectedSupplierId || poItems.length === 0) return;
      const supplier = suppliers.find(s => s.id === selectedSupplierId);
      const totalCost = poItems.reduce((sum, item) => sum + (item.quantity * item.unitCost), 0);
      const poData: PurchaseOrder = {
          id: editingPO ? editingPO.id : `PO-${Math.floor(Math.random() * 10000)}`,
          supplierId: selectedSupplierId,
          supplierName: supplier?.name || 'Unknown',
          date: editingPO ? editingPO.date : new Date().toISOString(),
          status: editingPO ? editingPO.status : 'ORDERED',
          items: poItems,
          totalCost,
          createdBy: user?.name || 'System'
      };
      if (editingPO) updatePurchaseOrder(poData);
      else addPurchaseOrder(poData);
      setIsModalOpen(false);
  };

  const handleReceive = (id: string) => {
      const title = settings.language === 'sw' ? 'Pokea Mali (Receive Stock)' : 'Receive Stock';
      // Literally display the "unareceive stock" prompt asked by the user, and support Swahili and English
      const msg = 'unareceive stock';
      
      showConfirm(title, msg, () => {
          receivePurchaseOrder(id);
      }, 'Okey', settings.language === 'sw' ? 'Ghairi' : 'Cancel');
  };

  const handleDelete = (id: string, status: string) => {
      const title = settings.language === 'sw' ? 'Futa Oda ya Ununuzi' : 'Delete Purchase Order';
      const msg = status === 'RECEIVED' 
          ? 'Are you sure you want to delete this received order? Note: Stock levels added by this order will NOT be reversed.' 
          : 'Are you sure you want to delete this purchase order?';
      showConfirm(title, msg, () => {
          deletePurchaseOrder(id);
      }, settings.language === 'sw' ? 'Okey' : 'Confirm', settings.language === 'sw' ? 'Ghairi' : 'Cancel');
  };

  const handlePrint = () => window.print();

  const handlePrintIndividualOrder = (po: PurchaseOrder) => {
      const doc = new jsPDF();
      const supplier = suppliers.find(s => s.id === po.supplierId);
      if (settings.logoUrl) { try { doc.addImage(settings.logoUrl, 14, 10, 20, 20); } catch (e) { console.warn(e); } }
      doc.setFontSize(16); doc.setFont('helvetica', 'bold'); doc.text(settings.storeName, 40, 18);
      doc.setFontSize(10); doc.setFont('helvetica', 'normal'); doc.text(settings.storeAddress, 40, 24);
      doc.text(`${settings.storeEmail} | ${settings.storePhone}`, 40, 29);
      doc.setLineWidth(0.5); doc.line(14, 35, 196, 35);
      doc.setFontSize(22); doc.setFont('helvetica', 'bold'); doc.text("PURCHASE ORDER", 14, 48);
      doc.setFontSize(10); doc.setFont('helvetica', 'bold'); doc.text(`PO NUMBER: #${po.id}`, 140, 48);
      doc.text(`DATE: ${new Date(po.date).toLocaleDateString()}`, 140, 54);
      doc.text(`STATUS: ${po.status}`, 140, 60);
      doc.setFillColor(245, 245, 247); doc.rect(14, 65, 80, 35, 'F');
      doc.setFontSize(10); doc.setFont('helvetica', 'bold'); doc.text("VENDOR:", 18, 72);
      doc.setFont('helvetica', 'normal'); doc.text(po.supplierName, 18, 78);
      if (supplier) { doc.text(supplier.contactPerson, 18, 83); doc.text(supplier.phone, 18, 88); doc.text(supplier.email, 18, 93); }
      const tableData = po.items.map(item => [item.productName, item.quantity.toString(), formatPrice(item.unitCost), formatPrice(item.quantity * item.unitCost)]);
      autoTable(doc, { head: [['Product Description', 'Quantity', 'Unit Cost', 'Line Total']], body: tableData, startY: 105, theme: 'grid', headStyles: { fillColor: [0, 122, 255] }, styles: { fontSize: 9 } });
      const finalY = (doc as any).lastAutoTable.finalY + 10;
      doc.setFontSize(12); doc.setFont('helvetica', 'bold'); doc.text(`GRAND TOTAL: ${formatPrice(po.totalCost)}`, 140, finalY + 5);
      if (po.notes) { doc.setFontSize(9); doc.setFont('helvetica', 'bold'); doc.text("Notes:", 14, finalY + 15); doc.setFont('helvetica', 'normal'); doc.text(po.notes, 14, finalY + 20, { maxWidth: 180 }); }
      doc.setFontSize(8); doc.text(`Created By: ${po.createdBy}`, 14, 280); doc.text(`Authorized By: ___________________________`, 140, 280);
      doc.save(`Purchase_Order_${po.id}.pdf`);
  };

  const handleBulkPrint = () => {
    if (selectedPOIds.size === 0) return;
    selectedPOIds.forEach(id => {
      const po = purchaseOrders.find(p => p.id === id);
      if (po) handlePrintIndividualOrder(po);
    });
    setSelectedPOIds(new Set());
  };

  const handleEmailOrder = async (po: PurchaseOrder) => {
      const supplier = suppliers.find(s => s.id === po.supplierId);
      if (!supplier || !supplier.email) {
          showAlert(
              settings.language === 'sw' ? 'Hitilafu' : 'Error', 
              settings.language === 'sw'
                  ? `Barua pepe ya msambazaji haikupatikana kwa ${po.supplierName}. Tafadhali weka barua pepe kwanza.`
                  : `Supplier email not found for ${po.supplierName}. Please update supplier details first.`
          );
          return false;
      }

      if (!settings.emailConfig || !settings.emailConfig.enabled) {
          showAlert(
              settings.language === 'sw' ? 'Mipangilio Inahitajika' : 'Settings Required',
              settings.language === 'sw'
                  ? 'Mipangilio ya barua pepe (Email Settings) haijawashwa au kusanidiwa bado. Tafadhali nenda kwenye "Mipangilio (Settings) > Email Settings" ili kusanidi barua pepe yako kwanza kabla ya kutuma.'
                  : 'Email settings are not enabled or configured bado. Please go to "Settings > Email Settings" to configure your email service first.'
          );
          return false;
      }

      setIsEmailSending(true);
      const success = await sendPurchaseOrderEmail(settings, po, supplier.email);
      setIsEmailSending(false);
      if (success) {
          showAlert(
              settings.language === 'sw' ? 'Mafanikio' : 'Success', 
              settings.language === 'sw'
                  ? `Oda ya Ununuzi #${po.id} imetumwa salama kwenda ${supplier.email}`
                  : `Purchase Order #${po.id} sent successfully to ${supplier.email}`
          );
      } else {
          showAlert(
              settings.language === 'sw' ? 'Hitilafu ya Utumaji' : 'Sending Failed',
              settings.language === 'sw'
                  ? `Imeshindikana kutuma barua pepe kwenda ${supplier.email}. Tafadhali kagua na uthibitishe mipangilio yako ya EmailJS au SMTP kwenye Mipangilio.`
                  : `Failed to send email to ${supplier.email}. Please verify your EmailJS or SMTP configuration in Settings.`
          );
      }
      return success;
  };

  const handleBulkEmail = () => {
    if (selectedPOIds.size === 0) return;
    
    if (!settings.emailConfig || !settings.emailConfig.enabled) {
        showAlert(
            settings.language === 'sw' ? 'Mipangilio Inahitajika' : 'Settings Required',
            settings.language === 'sw'
                ? 'Mipangilio ya barua pepe (Email Settings) haijawashwa au kusanidiwa bado. Tafadhali nenda kwenye "Mipangilio (Settings) > Email Settings" ili kusanidi barua pepe yako kwanza kabla ya kutuma.'
                : 'Email settings are not enabled or configured bado. Please go to "Settings > Email Settings" to configure your email service first.'
        );
        return;
    }

    showConfirm(
      settings.language === 'sw' ? 'Tuma Barua Pepe' : 'Send Emails',
      `Send ${selectedPOIds.size} purchase orders to their respective suppliers?`,
      async () => {
        let successCount = 0;
        for (const id of selectedPOIds) {
          const po = purchaseOrders.find(p => p.id === id);
          if (po) {
            // Send email directly via helper function since we already verified config
            const supplier = suppliers.find(s => s.id === po.supplierId);
            if (supplier && supplier.email) {
              const success = await sendPurchaseOrderEmail(settings, po, supplier.email);
              if (success) successCount++;
            }
          }
        }
        showAlert(
          settings.language === 'sw' ? 'Mafanikio' : 'Success', 
          settings.language === 'sw'
              ? `Oda ${successCount} kati ya ${selectedPOIds.size} zimetumwa salama.`
              : `Successfully sent ${successCount} of ${selectedPOIds.size} orders.`
        );
        setSelectedPOIds(new Set());
      },
      settings.language === 'sw' ? 'Okey' : 'Confirm',
      settings.language === 'sw' ? 'Ghairi' : 'Cancel'
    );
  };

  const handleExportPDF = () => {
    const doc = new jsPDF();
    if (settings.logoUrl) { try { doc.addImage(settings.logoUrl, 14, 10, 20, 20); } catch (e) { console.warn(e); } }
    doc.setFontSize(16); doc.setFont('helvetica', 'bold'); doc.text(settings.storeName, 40, 18);
    doc.setFontSize(10); doc.setFont('helvetica', 'normal'); doc.text(settings.storeAddress, 40, 24);
    doc.setLineWidth(0.5); doc.line(14, 35, 196, 35);
    doc.setFontSize(14); doc.setFont('helvetica', 'bold'); doc.text("Purchase Orders Report", 14, 45);
    doc.setFontSize(10); doc.setFont('helvetica', 'normal'); doc.text(`Period: ${startDate} to ${endDate}`, 14, 51);
    const tableData = filteredPOs.map(po => [new Date(po.date).toLocaleDateString(), po.id, po.supplierName, po.items.map(i => `${i.quantity}x ${i.productName}`).join(', '), po.status, formatPrice(po.totalCost)]);
    autoTable(doc, { head: [['Date', 'PO #', 'Supplier', 'Items', 'Status', 'Total Cost']], body: tableData, startY: 55, theme: 'striped', headStyles: { fillColor: [0, 122, 255] } });
    const finalY = (doc as any).lastAutoTable.finalY + 10;
    doc.setFontSize(10); doc.setFont('helvetica', 'bold'); doc.text(`Total Orders: ${poSummary.count}`, 14, finalY);
    doc.text(`Total Items: ${poSummary.totalItems}`, 14, finalY + 6);
    doc.text(`Total Value: ${formatPrice(poSummary.totalCost)}`, 14, finalY + 12);
    doc.save(`purchase_orders_${startDate}_${endDate}.pdf`);
  };

  const handleExportExcel = () => {
     const data = filteredPOs.map(po => ({
          Date: new Date(po.date).toLocaleDateString(), PO_Number: po.id, Supplier: po.supplierName, Items: po.items.map(i => `${i.quantity}x ${i.productName}`).join(', '), Status: po.status, Total_Cost: po.totalCost, Created_By: po.createdBy
     }));
     const ws = XLSX.utils.json_to_sheet(data);
     const wb = XLSX.utils.book_new();
     XLSX.utils.book_append_sheet(wb, ws, "Purchase Orders");
     XLSX.writeFile(wb, `purchase_orders_${startDate}_${endDate}.xlsx`);
  };

  return (
    <div id="purchase-orders-print-area" className="px-3 sm:px-4 md:px-5 py-4 space-y-5 md:space-y-6 w-full">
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
          <h1 className="text-4xl font-bold text-gray-900 dark:text-white tracking-tight">{t('Purchase Orders')}</h1>
          <p className="text-gray-500 dark:text-gray-400 mt-2 text-lg">{t('Manage purchase orders')}</p>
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
                className="ios-btn bg-[#007AFF] hover:bg-blue-600 text-white px-5 py-2.5 rounded-full font-semibold flex items-center space-x-2 shadow-lg shadow-blue-500/20 ml-2"
            >
                <Plus className="w-5 h-5" />
                <span>{t('New Order')}</span>
            </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 no-print">
          <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 flex items-center">
              <div className="p-3 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 rounded-xl mr-4">
                  <DollarSign className="w-6 h-6" />
              </div>
              <div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 uppercase font-bold tracking-wide">Net PO Value</p>
                  <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1">{formatPrice(poSummary.totalCost)}</p>
              </div>
          </div>
          <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 flex items-center">
              <div className="p-3 bg-purple-50 dark:bg-purple-900/20 text-purple-600 dark:text-purple-400 rounded-xl mr-4">
                  <ClipboardList className="w-6 h-6" />
              </div>
              <div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 uppercase font-bold tracking-wide">Total Orders</p>
                  <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1">{poSummary.count}</p>
              </div>
          </div>
           <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 flex items-center">
              <div className="p-3 bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400 rounded-xl mr-4">
                  <Package className="w-6 h-6" />
              </div>
              <div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 uppercase font-bold tracking-wide">Total Items Ordered</p>
                  <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1">{poSummary.totalItems}</p>
              </div>
          </div>
      </div>

      {/* Filters & Bulk Action Bar */}
      <div className="space-y-4 no-print">
        {selectedPOIds.size > 0 && (
          <div className="bg-gray-900 dark:bg-slate-800 text-white p-4 rounded-2xl shadow-xl flex items-center justify-between animate-in slide-in-from-top-4 duration-300">
            <div className="flex items-center space-x-4">
              <div className="w-10 h-10 bg-white/10 rounded-xl flex items-center justify-center font-bold text-lg">
                {selectedPOIds.size}
              </div>
              <div>
                <p className="font-bold">Orders Selected</p>
                <p className="text-xs text-gray-400">Perform bulk actions on marked orders</p>
              </div>
            </div>
            <div className="flex space-x-3">
              <button 
                onClick={handleBulkPrint}
                className="bg-white/10 hover:bg-white/20 text-white px-4 py-2 rounded-xl text-sm font-bold flex items-center space-x-2 transition-all"
              >
                <Printer className="w-4 h-4" />
                <span>Print Selected</span>
              </button>
              <button 
                onClick={handleBulkEmail}
                className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-xl text-sm font-bold flex items-center space-x-2 transition-all shadow-lg shadow-blue-600/20"
              >
                <Mail className="w-4 h-4" />
                <span>Email Selected</span>
              </button>
              <button 
                onClick={() => setSelectedPOIds(new Set())}
                className="bg-white/5 hover:bg-red-500/20 text-gray-400 hover:text-red-400 p-2 rounded-xl transition-all"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        )}

        <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] p-4 flex flex-col xl:flex-row items-center gap-4 border border-gray-100 dark:border-slate-700">
            <div className="relative flex-1 max-md w-full">
                <Search className="absolute left-3 top-2.5 w-5 h-5 text-gray-400" />
                <input 
                    type="text" 
                    placeholder="Search PO # or Supplier..." 
                    className="w-full pl-10 pr-4 py-2.5 bg-[#E3E3E8] dark:bg-slate-700 border-none rounded-xl text-gray-900 dark:text-white placeholder-gray-500 focus:bg-white dark:focus:bg-slate-600 focus:ring-2 focus:ring-[#007AFF] outline-none transition-all"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                />
            </div>

            <div className="flex flex-wrap items-center gap-3 w-full xl:w-auto">
                <div className="relative group w-full sm:w-auto">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400"><List className="w-4 h-4" /></div>
                    <select value={itemsPerPage} onChange={(e) => setItemsPerPage(e.target.value === 'all' ? 'all' : Number(e.target.value))} className="w-full sm:w-auto appearance-none bg-white dark:bg-slate-700 border border-gray-200 dark:border-slate-700 text-gray-900 dark:text-white text-sm font-semibold rounded-xl pl-9 pr-8 py-2.5 outline-none focus:bg-gray-50 dark:focus:bg-slate-600 transition-all cursor-pointer min-w-[120px]">
                        <option value={10}>10 rows</option>
                        <option value={20}>20 rows</option>
                        <option value={30}>30 rows</option>
                        <option value="all">All rows</option>
                    </select>
                    <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                <div className="flex items-center text-gray-400 px-2"><Filter className="w-4 h-4" /></div>

                <div className="flex items-center space-x-2 bg-gray-50 dark:bg-slate-700 p-1.5 rounded-xl border border-gray-100 dark:border-slate-600 w-full sm:w-auto">
                    <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="bg-transparent text-sm font-semibold text-gray-700 dark:text-gray-300 outline-none px-2 py-1 cursor-pointer w-full sm:w-auto" />
                    <span className="text-gray-400">-</span>
                    <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="bg-transparent text-sm font-semibold text-gray-700 dark:text-gray-300 outline-none px-2 py-1 cursor-pointer w-full sm:w-auto" />
                </div>

                <div className="relative group w-full sm:w-auto">
                    <select value={supplierFilter} onChange={(e) => setSupplierFilter(e.target.value)} className="w-full sm:w-auto appearance-none bg-white dark:bg-slate-700 border border-gray-200 dark:border-slate-700 text-gray-900 dark:text-white text-sm font-semibold rounded-xl pl-4 pr-8 py-2.5 outline-none focus:bg-gray-50 dark:focus:bg-slate-600 transition-all cursor-pointer min-w-[140px]">
                        <option value="all">All Suppliers</option>
                        {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                    <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                <div className="relative group w-full sm:w-auto">
                    <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-full sm:w-auto appearance-none bg-white dark:bg-slate-700 border border-gray-200 dark:border-slate-700 text-gray-900 dark:text-white text-sm font-semibold rounded-xl pl-4 pr-8 py-2.5 outline-none focus:bg-gray-50 dark:focus:bg-slate-600 transition-all cursor-pointer min-w-[120px]">
                        <option value="all">All Status</option>
                        <option value="ORDERED">Ordered</option>
                        <option value="RECEIVED">Received</option>
                        <option value="CANCELLED">Cancelled</option>
                    </select>
                    <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                {/* Searchable Item Filter */}
                <div className="relative w-full sm:w-auto" ref={itemFilterRef}>
                    {itemFilter === 'all' ? (
                        <button
                            type="button"
                            onClick={() => setIsItemFilterOpen(!isItemFilterOpen)}
                            className="w-full sm:w-auto appearance-none bg-white dark:bg-slate-700 border border-gray-200 dark:border-slate-700 hover:border-blue-400 dark:hover:border-blue-500 text-gray-900 dark:text-white text-sm font-semibold rounded-xl px-3.5 py-2.5 outline-none flex items-center justify-between transition-all cursor-pointer min-w-[140px]"
                            title={isSw ? 'Chuja kwa bidhaa' : 'Filter by item'}
                        >
                            <div className="flex items-center space-x-2 truncate">
                                <Package className="w-4 h-4 text-blue-500 shrink-0" />
                                <span className="truncate">{isSw ? 'Bidhaa Zote' : 'All Items'}</span>
                            </div>
                            <ChevronDown className={`w-4 h-4 text-gray-400 shrink-0 ml-1.5 transition-transform ${isItemFilterOpen ? 'rotate-180 text-blue-500' : ''}`} />
                        </button>
                    ) : (
                        <div className="w-full sm:w-auto bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200 text-sm font-bold rounded-xl px-3 py-1.5 flex items-center justify-between min-w-[140px] max-w-[220px]">
                            <button
                                type="button"
                                onClick={() => setIsItemFilterOpen(!isItemFilterOpen)}
                                className="flex items-center space-x-2 truncate flex-1 text-left min-w-0 mr-1 cursor-pointer"
                                title={selectedItemObj?.name}
                            >
                                <Package className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                                <span className="truncate text-xs font-bold">{selectedItemObj?.name || 'Selected'}</span>
                            </button>
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setItemFilter('all');
                                }}
                                className="w-5 h-5 rounded-full flex items-center justify-center text-blue-500 hover:text-red-600 hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors shrink-0"
                                title={isSw ? 'Ondoa chujio' : 'Clear item filter'}
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    )}

                    {/* Popover Menu with internal Product Search */}
                    {isItemFilterOpen && (
                        <div className="absolute right-0 sm:right-0 mt-2 w-72 sm:w-84 bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-gray-200 dark:border-slate-700 z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                            {/* Internal Search bar */}
                            <div className="p-2.5 border-b border-gray-100 dark:border-slate-700 bg-gray-50/80 dark:bg-slate-800/90">
                                <div className="relative">
                                    <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                    <input
                                        ref={itemFilterSearchInputRef}
                                        type="text"
                                        placeholder={isSw ? "Tafuta bidhaa, SKU..." : "Search item, SKU..."}
                                        value={itemFilterSearch}
                                        onChange={(e) => setItemFilterSearch(e.target.value)}
                                        className="w-full pl-9 pr-8 py-2 bg-white dark:bg-slate-700 border border-gray-200 dark:border-slate-600 rounded-xl text-xs font-semibold text-gray-900 dark:text-white placeholder-gray-400 focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                                    />
                                    {itemFilterSearch && (
                                        <button
                                            type="button"
                                            onClick={() => setItemFilterSearch('')}
                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                                        >
                                            <X className="w-3.5 h-3.5" />
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Product items list */}
                            <div className="max-h-60 overflow-y-auto custom-cart-scrollbar p-1.5 space-y-1">
                                {/* Option: All Items */}
                                <button
                                    type="button"
                                    onClick={() => {
                                        setItemFilter('all');
                                        setIsItemFilterOpen(false);
                                    }}
                                    className={`w-full flex items-center justify-between p-2.5 rounded-xl text-left transition-colors text-xs font-bold ${
                                        itemFilter === 'all'
                                            ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800'
                                            : 'text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700/60 border border-transparent'
                                    }`}
                                >
                                    <div className="flex items-center space-x-2">
                                        <div className="w-7 h-7 rounded-lg bg-gray-100 dark:bg-slate-700 flex items-center justify-center text-gray-500 dark:text-gray-400 shrink-0">
                                            <Package className="w-4 h-4" />
                                        </div>
                                        <div>
                                            <p className="font-bold">{isSw ? 'Bidhaa Zote (Onyesha zote)' : 'All Items (Show all)'}</p>
                                            <p className="text-[10px] text-gray-400 font-medium">{products.length} {isSw ? 'bidhaa jumla' : 'total items'}</p>
                                        </div>
                                    </div>
                                    {itemFilter === 'all' && <Check className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />}
                                </button>

                                {dropdownFilteredItems.length === 0 ? (
                                    <div className="p-5 text-center text-xs text-gray-400">
                                        <Package className="w-7 h-7 mx-auto mb-1 text-gray-300 dark:text-slate-600 opacity-60" />
                                        <p className="font-medium">{isSw ? 'Hakuna bidhaa inayolingana' : 'No matching items'}</p>
                                        {itemFilterSearch && <p className="text-[10px] text-gray-500 font-mono mt-0.5">"{itemFilterSearch}"</p>}
                                    </div>
                                ) : (
                                    dropdownFilteredItems.map((p) => {
                                        const isSelected = itemFilter === p.id;
                                        const catName = categories.find(c => c.id === p.categoryId)?.name || '';

                                        return (
                                            <button
                                                key={p.id}
                                                type="button"
                                                onClick={() => {
                                                    setItemFilter(p.id);
                                                    setIsItemFilterOpen(false);
                                                }}
                                                className={`w-full flex items-center justify-between p-2 rounded-xl text-left transition-colors ${
                                                    isSelected
                                                        ? 'bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800'
                                                        : 'hover:bg-gray-50 dark:hover:bg-slate-700/60 border border-transparent'
                                                }`}
                                            >
                                                <div className="flex items-center space-x-2.5 min-w-0 mr-2">
                                                    <div className="w-8 h-8 rounded-lg overflow-hidden bg-gray-100 dark:bg-slate-700 shrink-0 flex items-center justify-center border border-gray-200 dark:border-slate-600">
                                                        {p.imageUrl ? (
                                                            <img src={p.imageUrl} alt={p.name} className="w-full h-full object-cover" />
                                                        ) : (
                                                            <Package className="w-4 h-4 text-gray-400" />
                                                        )}
                                                    </div>
                                                    <div className="min-w-0 flex-1">
                                                        <p className="text-xs font-bold text-gray-900 dark:text-white truncate">{p.name}</p>
                                                        <div className="flex items-center space-x-1.5 text-[10px] text-gray-500 dark:text-gray-400 mt-0.5">
                                                            <span className="font-mono">{p.sku}</span>
                                                            {catName && <span>• {catName}</span>}
                                                            <span>• {isSw ? 'Bei' : 'Cost'}: {formatPrice(p.buyingPrice || 0)}</span>
                                                        </div>
                                                    </div>
                                                </div>

                                                {isSelected && <Check className="w-4 h-4 text-blue-600 dark:text-blue-400 ml-1 shrink-0" />}
                                            </button>
                                        );
                                    })
                                )}
                            </div>

                            {/* Dropdown Footer */}
                            <div className="p-2 border-t border-gray-100 dark:border-slate-700 bg-gray-50/60 dark:bg-slate-800 text-[10px] text-gray-500 dark:text-gray-400 flex justify-between items-center px-3">
                                <span>{isSw ? `Inaonyesha ${dropdownFilteredItems.length} kati ya ${products.length}` : `Showing ${dropdownFilteredItems.length} of ${products.length}`}</span>
                                {itemFilter !== 'all' && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setItemFilter('all');
                                            setIsItemFilterOpen(false);
                                        }}
                                        className="text-red-500 hover:underline font-bold"
                                    >
                                        {isSw ? 'Ondoa Chujio' : 'Clear Filter'}
                                    </button>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] overflow-hidden border border-gray-100 dark:border-slate-700">
          <div className="overflow-x-auto custom-cart-scrollbar">
          <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="bg-gray-50/80 dark:bg-slate-700/50 text-gray-500 dark:text-gray-400 font-semibold text-xs uppercase tracking-wider border-b border-gray-100 dark:border-slate-700">
                  <tr>
                      <th className="px-6 py-4 pl-8 no-print">
                        <button onClick={toggleSelectAll} className="p-1 rounded hover:bg-gray-200 dark:hover:bg-slate-600 transition-colors">
                          {selectedPOIds.size === filteredPOs.length && filteredPOs.length > 0 ? <CheckSquare className="w-5 h-5 text-blue-600" /> : <Square className="w-5 h-5 dark:text-gray-500" />}
                        </button>
                      </th>
                      <th className="px-6 py-4">Date</th>
                      <th className="px-6 py-4">PO Number</th>
                      <th className="px-6 py-4">Supplier</th>
                      <th className="px-6 py-4">Status</th>
                      <th className="px-6 py-4 text-right">Financial Breakdown</th>
                      <th className="px-6 py-4 text-center no-print">Actions</th>
                  </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
                  {displayPOs.map(po => {
                      const returnStatus = hasReturns(po.id);
                      const refundedValue = getConfirmedRefundValue(po.id);
                      const originalTotal = po.originalTotalCost || (po.totalCost + refundedValue);

                      return (
                      <tr key={po.id} className={`hover:bg-gray-50/50 dark:hover:bg-slate-700/30 transition-colors group ${selectedPOIds.has(po.id) ? 'bg-blue-50/30 dark:bg-blue-900/20' : ''}`}>
                          <td className="px-6 py-4 pl-8 no-print">
                            <button onClick={() => toggleSelectPO(po.id)} className="p-1 rounded hover:bg-gray-200 dark:hover:bg-slate-600 transition-colors">
                              {selectedPOIds.has(po.id) ? <CheckSquare className="w-5 h-5 text-blue-600" /> : <Square className="w-5 h-5 dark:text-gray-500" />}
                            </button>
                          </td>
                          <td className="px-6 py-4 text-gray-600 dark:text-gray-400">
                              {new Date(po.date).toLocaleDateString()}
                          </td>
                          <td className="px-6 py-4">
                              <div className="flex items-center space-x-2">
                                <span className="font-bold text-gray-900 dark:text-white font-mono">#{po.id}</span>
                                {returnStatus && (
                                    <span className="p-1 bg-pink-100 dark:bg-pink-900/30 text-pink-600 dark:text-pink-400 rounded-md" title="Items returned from this PO">
                                        <RotateCcw className="w-3 h-3" />
                                    </span>
                                )}
                              </div>
                          </td>
                          <td className="px-6 py-4 text-gray-900 dark:text-white">{po.supplierName}</td>
                          <td className="px-6 py-4">
                              <span className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-bold uppercase tracking-wide 
                                  ${po.status === 'RECEIVED' ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400' : 
                                    po.status === 'CANCELLED' ? 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400' :
                                    'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400'}`}>
                                  {po.status}
                              </span>
                          </td>
                          <td className="px-6 py-4 text-right pr-8">
                                <div className="flex flex-col items-end space-y-0.5">
                                    <div className="flex items-center space-x-2 text-[10px] text-gray-400 dark:text-gray-500 font-bold uppercase">
                                        <span>First Total:</span>
                                        <span>{formatPrice(originalTotal)}</span>
                                    </div>
                                    {refundedValue > 0 && (
                                        <div className="flex items-center space-x-2 text-[10px] text-pink-600 dark:text-pink-400 font-bold uppercase">
                                            <span>Deducted:</span>
                                            <span>-{formatPrice(refundedValue)}</span>
                                        </div>
                                    )}
                                    <div className="flex items-center space-x-2 text-sm font-bold text-gray-900 dark:text-white pt-0.5 border-t border-gray-100 dark:border-slate-700">
                                        <span>Net Amount:</span>
                                        <span>{formatPrice(po.totalCost)}</span>
                                    </div>
                                </div>
                          </td>
                          <td className="px-6 py-4 text-center no-print">
                              <div className="flex items-center justify-center space-x-1">
                                  {po.status === 'ORDERED' && (
                                      <button onClick={() => handleReceive(po.id)} className="p-2 text-green-600 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-900/30 rounded-full" title={t('Receive Stock')}>
                                          <Archive className="w-4 h-4" />
                                      </button>
                                  )}
                                  <button onClick={() => handlePrintIndividualOrder(po)} className="p-2 text-gray-400 dark:text-gray-500 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-full" title="Print PO">
                                      <Printer className="w-4 h-4" />
                                  </button>
                                  <button onClick={() => handleEmailOrder(po)} className="p-2 text-gray-400 dark:text-gray-500 hover:text-purple-600 dark:hover:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-900/30 rounded-full" title="Email Supplier">
                                      <Mail className="w-4 h-4" />
                                  </button>
                                  <button onClick={() => openModal(po)} className="p-2 text-gray-400 dark:text-gray-500 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-full">
                                      {po.status === 'ORDERED' ? <Edit className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                  </button>
                                  <button onClick={() => handleDelete(po.id, po.status)} className="p-2 text-gray-400 dark:text-gray-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-full">
                                      <Trash2 className="w-4 h-4" />
                                  </button>
                              </div>
                          </td>
                      </tr>
                  )})}
                  {filteredPOs.length === 0 && (
                      <tr>
                          <td colSpan={8} className="p-12 text-center text-gray-400">
                              <ClipboardList className="w-12 h-12 mx-auto mb-3 text-gray-200 dark:text-slate-700" />
                              <p>No purchase orders found matching filters.</p>
                          </td>
                      </tr>
                  )}
              </tbody>
          </table>
          </div>
          
          {itemsPerPage !== 'all' && filteredPOs.length > 0 && (
            <div className="flex justify-between items-center px-6 py-4 border-t border-gray-100 dark:border-slate-700 bg-gray-50/50 dark:bg-slate-800/50 no-print">
                <span className="text-xs text-gray-500 dark:text-gray-400 font-medium">
                    Showing {startIndex + 1} to {Math.min(startIndex + itemsPerPage, filteredPOs.length)} of {filteredPOs.length} entries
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

      {isModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-md p-4 no-print">
              <div className="bg-white dark:bg-slate-900 rounded-[2rem] w-full max-w-6xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
                  <div className="p-6 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center bg-gray-50/50 dark:bg-slate-800/50">
                      <div className="flex items-center">
                          <h2 className="text-xl font-bold text-gray-900 dark:text-white">{editingPO ? (editingPO.status === 'RECEIVED' ? 'View Order' : 'Edit Order') : 'New Purchase Order'}</h2>
                          {editingPO && (
                              <div className="flex items-center space-x-2 ml-4">
                                  <button onClick={() => handlePrintIndividualOrder(editingPO)} className="p-2 bg-white dark:bg-slate-800 rounded-full shadow-sm text-gray-500 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 border border-gray-100 dark:border-slate-700" title="Print PO">
                                      <Printer className="w-4 h-4" />
                                  </button>
                                  <button 
                                    onClick={() => handleEmailOrder(editingPO)} 
                                    disabled={isEmailSending}
                                    className="p-2 bg-white dark:bg-slate-800 rounded-full shadow-sm text-gray-500 dark:text-gray-400 hover:text-purple-600 dark:hover:text-purple-400 border border-gray-100 dark:border-slate-700 disabled:opacity-50" 
                                    title="Email Supplier"
                                  >
                                      {isEmailSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                                  </button>
                              </div>
                          )}
                      </div>
                      <button onClick={() => setIsModalOpen(false)} className="w-8 h-8 flex items-center justify-center bg-white dark:bg-slate-800 rounded-full text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white shadow-sm"><X className="w-5 h-5"/></button>
                  </div>
                  
                  <div className="p-4 sm:p-6 overflow-y-auto flex-1 min-h-0 space-y-6 custom-cart-scrollbar">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                          <div>
                              <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">Supplier</label>
                              <select className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white" value={selectedSupplierId} onChange={(e) => setSelectedSupplierId(e.target.value)} disabled={!!editingPO}>
                                  <option value="">Select Supplier</option>
                                  {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                              </select>
                          </div>
                          {selectedSupplierId && (
                              <div className="bg-blue-50 dark:bg-blue-900/20 p-3 rounded-xl border border-blue-100 dark:border-blue-800 flex flex-col justify-center space-y-1">
                                  {(() => {
                                      const s = suppliers.find(sup => sup.id === selectedSupplierId);
                                      return s ? (
                                          <>
                                              <div className="flex items-center text-xs text-blue-700 dark:text-blue-300"><Mail className="w-3 h-3 mr-2" /> {s.email || 'No email provided'}</div>
                                              <div className="flex items-center text-xs text-blue-700 dark:text-blue-300"><Phone className="w-3 h-3 mr-2" /> {s.phone || 'No phone provided'}</div>
                                              <div className="flex items-center text-xs text-blue-700 dark:text-blue-300"><MapPin className="w-3 h-3 mr-2" /> {s.address || 'No address'}</div>
                                          </>
                                      ) : null;
                                  })()}
                              </div>
                          )}
                      </div>                      {(!editingPO || editingPO.status === 'ORDERED') ? (
                          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                              {/* Left Pane: Product Catalog */}
                              <div className="lg:col-span-4 bg-gray-50 dark:bg-slate-850 p-4 rounded-2xl border border-gray-150 dark:border-slate-800/80 flex flex-col h-[520px] min-w-0 min-h-0">
                                  <div className="mb-3">
                                      <h3 className="text-sm font-bold text-gray-800 dark:text-gray-200 uppercase tracking-wider">
                                          {settings.language === 'sw' ? 'Katalogi ya Bidhaa' : 'Product Catalog'}
                                      </h3>
                                      <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-0.5">
                                          {settings.language === 'sw' ? 'Musa au gusa bidhaa kuiongeza' : 'Click any product below to add it'}
                                      </p>
                                  </div>

                                  <div className="relative mb-3">
                                      <Search className="absolute left-3 top-2.5 w-4 h-4 text-gray-400" />
                                      <input 
                                          type="text" 
                                          placeholder={settings.language === 'sw' ? 'Tafuta Jina au SKU...' : 'Search by Name or SKU...'} 
                                          className="w-full pl-9 pr-4 py-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs outline-none focus:ring-2 focus:ring-[#007AFF] text-gray-900 dark:text-white"
                                          value={itemSearch} 
                                          onChange={(e) => setItemSearch(e.target.value)} 
                                      />
                                  </div>

                                  <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1 custom-cart-scrollbar">
                                      {/* Option to create a totally custom item name */}
                                      {itemSearch.trim() && !products.some(p => p.name.toLowerCase() === itemSearch.trim().toLowerCase()) && (
                                          <div 
                                              onClick={handleAddNewItem}
                                              className="p-3 bg-blue-55/70 hover:bg-blue-100 dark:bg-blue-950/20 dark:hover:bg-blue-900/30 border border-dashed border-blue-200 dark:border-blue-800 rounded-xl cursor-point flex items-center justify-between text-xs font-bold text-blue-600 dark:text-blue-400 select-none cursor-pointer"
                                          >
                                              <div className="flex items-center">
                                                  <Plus className="w-3.5 h-3.5 mr-2 shrink-0 text-blue-600" />
                                                  <span className="truncate max-w-[170px]">{settings.language === 'sw' ? `Weka "${itemSearch}"` : `Add "${itemSearch}"`}</span>
                                              </div>
                                              <span className="text-[9px] uppercase bg-blue-100 dark:bg-blue-900/40 text-blue-700 px-1.5 py-0.5 rounded font-black">New</span>
                                          </div>
                                      )}

                                      {/* Dynamic Listing of Active Products */}
                                      {(() => {
                                          const filtered = products.filter(p => {
                                              if (!itemSearch) return true;
                                              const term = itemSearch.toLowerCase();
                                              return p.name.toLowerCase().includes(term) || p.sku.toLowerCase().includes(term);
                                          });

                                          if (filtered.length === 0) {
                                              return (
                                                  <div className="p-8 text-center text-xs text-gray-400 italic">
                                                      {settings.language === 'sw' ? 'Hakuna bidhaa' : 'No products found'}
                                                  </div>
                                              );
                                          }

                                          return filtered.map(product => {
                                              const isAlreadyAdded = poItems.some(i => i.productId === product.id);
                                              return (
                                                  <div 
                                                      key={product.id}
                                                      onClick={() => handleAddItem(product)}
                                                      className={`p-3 rounded-xl border text-left transition duration-200 cursor-pointer flex items-center justify-between select-none group ${
                                                          isAlreadyAdded 
                                                              ? 'bg-blue-50/50 border-blue-200 text-blue-700 dark:bg-blue-950/25 dark:border-blue-905 dark:text-blue-400' 
                                                              : 'bg-white border-gray-100 hover:border-gray-205 dark:bg-slate-800 dark:border-slate-705 dark:hover:border-slate-600 text-gray-800 dark:text-gray-200'
                                                      }`}
                                                  >
                                                      <div className="flex-1 min-w-0 pr-2">
                                                          <h4 className="text-xs font-bold truncate group-hover:text-blue-650 dark:group-hover:text-blue-400 transition-colors">{product.name}</h4>
                                                          <div className="flex items-center space-x-1.5 mt-1 text-[10px] text-gray-400 dark:text-gray-500 font-medium">
                                                              <span className="font-mono">{product.sku}</span>
                                                              <span>•</span>
                                                              <span>{settings.language === 'sw' ? 'Stoo' : 'Stock'}: {product.stock}</span>
                                                          </div>
                                                      </div>
                                                      <div className="shrink-0">
                                                          {isAlreadyAdded ? (
                                                              <span className="w-6 h-6 rounded-full bg-blue-100 dark:bg-blue-950 flex items-center justify-center border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400">
                                                                  <Check className="w-3.5 h-3.5 font-bold" />
                                                              </span>
                                                          ) : (
                                                              <span className="w-6 h-6 rounded-full bg-gray-100 dark:bg-slate-700 flex items-center justify-center border border-gray-200/50 dark:border-slate-600 text-gray-400 dark:text-gray-500 group-hover:bg-blue-600 group-hover:text-white dark:group-hover:bg-blue-600 dark:group-hover:text-white transition-all">
                                                                  <Plus className="w-3.5 h-3.5" />
                                                              </span>
                                                          )}
                                                      </div>
                                                  </div>
                                              );
                                          });
                                      })()}
                                  </div>
                              </div>

                              {/* Right Pane: Selected Items List */}
                              <div className="lg:col-span-8 flex flex-col h-[520px] min-w-0 min-h-0">
                                  <div className="mb-3 flex justify-between items-center">
                                      <h3 className="text-sm font-bold text-gray-800 dark:text-gray-200 uppercase tracking-wider">
                                          {settings.language === 'sw' ? 'Bidhaa Zilizochaguliwa' : 'Selected Products'} ({poItems.length})
                                      </h3>
                                      <span className="text-xs font-bold px-2 py-1 bg-gray-100 dark:bg-slate-800 rounded-md text-gray-550">
                                          {settings.language === 'sw' ? 'Orodha ya Ununuzi' : 'PO Order List'}
                                      </span>
                                  </div>

                                  <div className="border border-gray-200 dark:border-slate-700 rounded-2xl overflow-hidden flex flex-col flex-1 min-h-0 bg-white dark:bg-slate-900">
                                      <div className="overflow-auto flex-1 min-h-0 custom-cart-scrollbar">
                                          <table className="w-full min-w-[780px] text-sm">
                                              <thead className="bg-gray-50 dark:bg-slate-800 text-gray-500 dark:text-gray-400 font-bold border-b border-gray-200 dark:border-slate-700 sticky top-0 z-10">
                                                  <tr>
                                                      <th className="px-3 py-3 text-left">Product</th>
                                                      <th className="px-3 py-3 text-center w-32 min-w-[116px]">Order Qty</th>
                                                      <th className="px-3 py-3 text-right w-40 min-w-[150px]">Unit Cost</th>
                                                      <th className="px-3 py-3 text-right w-40 min-w-[150px]">Sell Price</th>
                                                      <th className="px-3 py-3 text-right w-36 min-w-[136px]">Line Total</th>
                                                      <th className="px-3 py-3 w-16 text-center">Action</th>
                                                  </tr>
                                              </thead>
                                              <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
                                                  {poItems.map((item, idx) => {
                                                      const isNew = item.productId.startsWith('NEW-');
                                                      return (
                                                      <tr key={idx} className="hover:bg-gray-50/50 dark:hover:bg-slate-800/30">
                                                          <td className="px-3 py-3 font-semibold dark:text-gray-200">
                                                              <p className="font-bold text-xs truncate max-w-[180px]" title={item.productName}>{item.productName}</p>
                                                              {isNew && (
                                                                  <span className="inline-block mt-0.5 text-[9px] bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 px-1.5 py-0.2 rounded font-black uppercase">New</span>
                                                              )}
                                                          </td>
                                                          <td className="px-2 py-2.5">
                                                              <input type="number" min="1" className="w-full min-w-[92px] text-center bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg px-2.5 py-2 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 text-gray-900 dark:text-white text-sm font-bold tabular-nums" value={item.quantity} onChange={(e) => updateItem(item.productId, 'quantity', parseInt(e.target.value) || 0)} />
                                                          </td>
                                                          <td className="px-2 py-2.5">
                                                              <input type="number" min="0" className="w-full min-w-[126px] text-right bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg px-2.5 py-2 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 text-gray-900 dark:text-white text-sm font-semibold tabular-nums" value={item.unitCost} onChange={(e) => updateItem(item.productId, 'unitCost', parseFloat(e.target.value) || 0)} />
                                                          </td>
                                                          <td className="px-2 py-2.5 text-right">
                                                              {isNew ? (
                                                                  <input type="number" min="0" className="w-full min-w-[126px] text-right bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg px-2.5 py-2 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 font-bold text-blue-700 dark:text-blue-300 text-sm tabular-nums" value={item.sellingPrice || ''} onChange={(e) => updateItem(item.productId, 'sellingPrice', parseFloat(e.target.value) || 0)} placeholder="Set Price" />
                                                              ) : (
                                                                  <span className="text-gray-500 dark:text-gray-400 text-xs font-mono">
                                                                      {(() => {
                                                                          const p = products.find(p => p.id === item.productId);
                                                                          return p ? formatPrice(p.price) : '-';
                                                                      })()}
                                                                  </span>
                                                              )}
                                                          </td>
                                                          <td className="px-3 py-3 text-right font-bold dark:text-gray-200 tabular-nums whitespace-nowrap">
                                                              {formatPrice(item.quantity * item.unitCost)}
                                                          </td>
                                                          <td className="px-3 py-3 text-center">
                                                              <button onClick={() => removeItem(item.productId)} className="text-red-400 hover:text-red-650 dark:text-red-500 p-1.5 hover:bg-red-50 dark:hover:bg-red-950/20 rounded-full transition-all" title="Remove"><X className="w-4 h-4" /></button>
                                                          </td>
                                                      </tr>
                                                      )})}
                                                  {poItems.length === 0 && (
                                                      <tr><td colSpan={6} className="p-12 text-center text-gray-400 dark:text-slate-600 italic">{settings.language === 'sw' ? 'Hakuna bidhaa zilizochaguliwa.' : 'Choose products from the catalog.'}</td></tr>
                                                  )}
                                              </tbody>
                                          </table>
                                      </div>
                                      
                                      <div className="bg-gray-50 dark:bg-slate-800 p-4 border-t border-gray-200 dark:border-slate-700/85 font-semibold text-xs space-y-1.5">
                                          {(() => {
                                              const currentTotal = poItems.reduce((sum, i) => sum + (i.quantity * i.unitCost), 0);
                                              const confirmedRefund = editingPO ? getConfirmedRefundValue(editingPO.id) : 0;
                                              const originalTotal = editingPO?.originalTotalCost || (currentTotal + confirmedRefund);
                                              
                                              return (
                                                <>
                                                    <div className="flex justify-between text-gray-400 dark:text-gray-500 uppercase">
                                                        <span>{settings.language === 'sw' ? 'Kiasi cha Kwanza' : 'First Amount'}:</span>
                                                        <span className="font-mono">{formatPrice(originalTotal)}</span>
                                                    </div>
                                                    {confirmedRefund > 0 && (
                                                        <div className="flex justify-between text-pink-500 dark:text-pink-400 uppercase">
                                                            <span>{settings.language === 'sw' ? 'Punguzo la Returns' : 'Deducted (Returns)'}:</span>
                                                            <span className="font-mono">-{formatPrice(confirmedRefund)}</span>
                                                        </div>
                                                    )}
                                                    <div className="flex justify-between text-sm text-gray-900 dark:text-white pt-2 border-t border-gray-200 dark:border-slate-700 font-bold">
                                                        <span>{settings.language === 'sw' ? 'Kiasi Jumla' : 'Current Net Total'}:</span>
                                                        <span className="text-[#007AFF] dark:text-[#0A84FF] text-lg font-bold">
                                                            {formatPrice(editingPO ? editingPO.totalCost : currentTotal)}
                                                        </span>
                                                    </div>
                                                </>
                                              );
                                          })()}
                                      </div>
                                  </div>
                              </div>
                          </div>
                      ) : (
                          <div>
                              <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">Order Items</label>
                              <div className="border border-gray-200 dark:border-slate-700 rounded-xl overflow-hidden bg-white dark:bg-slate-900">
                                  <div className="overflow-x-auto overflow-y-auto max-h-[58vh] custom-cart-scrollbar">
                                  <table className="w-full min-w-[980px] text-sm">
                                      <thead className="bg-gray-50 dark:bg-slate-800 text-gray-500 dark:text-gray-400 font-semibold border-b border-gray-200 dark:border-slate-700 sticky top-0 z-10">
                                          <tr>
                                              <th className="px-4 py-3 text-left">Product</th>
                                              <th className="px-3 py-3 text-center w-32 min-w-[116px]">Order Qty</th>
                                              {editingPO && <th className="px-3 py-3 text-center w-24">Returned</th>}
                                              <th className="px-3 py-3 text-right w-40 min-w-[150px]">Unit Cost</th>
                                              <th className="px-3 py-3 text-right w-40 min-w-[150px]">Sell Price</th>
                                              <th className="px-4 py-3 text-right w-36 min-w-[136px]">Line Total</th>
                                              <th className="px-4 py-3 w-32 text-center">Inv Status</th>
                                              <th className="px-4 py-3 w-36 text-center">Actions</th>
                                          </tr>
                                      </thead>
                                      <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
                                          {poItems.map((item, idx) => {
                                              const returnedQty = editingPO ? getReturnedQty(editingPO.id, item.productId) : 0;
                                              const isReceived = editingPO?.status === 'RECEIVED';
                                              const isNew = item.productId.startsWith('NEW-');
                                              
                                              return (
                                              <tr key={idx}>
                                                  <td className="px-4 py-3 font-medium dark:text-gray-200">
                                                      {item.productName}
                                                      {isNew && (
                                                          <span className="ml-2 text-[10px] bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 px-1.5 py-0.5 rounded font-bold uppercase">New</span>
                                                      )}
                                                  </td>
                                                  <td className="px-2.5 py-2.5">
                                                      <input type="number" min="1" className="w-full min-w-[92px] text-center bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg px-2.5 py-2 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 text-gray-900 dark:text-white text-sm font-bold tabular-nums" value={item.quantity} onChange={(e) => updateItem(item.productId, 'quantity', parseInt(e.target.value) || 0)} disabled={editingPO && editingPO.status !== 'ORDERED'} />
                                                  </td>
                                                  {editingPO && (
                                                    <td className="px-3 py-3 text-center">
                                                        <span className={`font-bold ${returnedQty > 0 ? 'text-pink-600 dark:text-pink-400' : 'text-gray-400 dark:text-gray-600'}`}>
                                                            {returnedQty}
                                                        </span>
                                                    </td>
                                                  )}
                                                  <td className="px-2.5 py-2.5">
                                                      <input type="number" min="0" className="w-full min-w-[126px] text-right bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg px-2.5 py-2 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 text-gray-900 dark:text-white text-sm font-semibold tabular-nums" value={item.unitCost} onChange={(e) => updateItem(item.productId, 'unitCost', parseFloat(e.target.value) || 0)} disabled={editingPO && editingPO.status !== 'ORDERED'} />
                                                  </td>
                                                  <td className="px-2.5 py-2.5 text-right">
                                                      {isNew ? (
                                                          <input type="number" min="0" className="w-full min-w-[126px] text-right bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg px-2.5 py-2 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 font-bold text-blue-700 dark:text-blue-300 text-sm tabular-nums" value={item.sellingPrice || ''} onChange={(e) => updateItem(item.productId, 'sellingPrice', parseFloat(e.target.value) || 0)} disabled={editingPO && editingPO.status !== 'ORDERED'} placeholder="Set Price" />
                                                      ) : (
                                                          <span className="text-gray-500 dark:text-gray-400 text-xs">
                                                              {(() => {
                                                                  const p = products.find(p => p.id === item.productId);
                                                                  return p ? formatPrice(p.price) : '-';
                                                              })()}
                                                          </span>
                                                      )}
                                                  </td>
                                                  <td className="px-4 py-3 text-right font-bold dark:text-gray-200 tabular-nums whitespace-nowrap">
                                                      {formatPrice(item.quantity * item.unitCost)}
                                                  </td>
                                                  <td className="px-4 py-3 text-center">
                                                      {isReceived ? (
                                                          item.isInventoryUpdated ? (
                                                              <span className="inline-flex items-center px-2 py-1 rounded-md bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 text-[10px] font-bold uppercase border border-green-100 dark:border-green-800">
                                                                  <Check className="w-3 h-3 mr-1" /> Added
                                                              </span>
                                                          ) : (
                                                              <button 
                                                                onClick={() => handleSyncItem(item)}
                                                                disabled={isNew}
                                                                className={`inline-flex items-center px-2 py-1 rounded-md text-[10px] font-bold uppercase transition-all shadow-sm ${isNew ? 'bg-gray-100 dark:bg-slate-700 text-gray-400 dark:text-gray-500 cursor-not-allowed' : 'bg-blue-600 hover:bg-blue-500 text-white'}`}
                                                                title={isNew ? "Create product first" : "Click to add stock to inventory"}
                                                              >
                                                                  <RefreshCw className="w-3 h-3 mr-1" /> Add Stock
                                                              </button>
                                                          )
                                                      ) : (
                                                          <span className="text-gray-300 dark:text-gray-600 text-[10px] uppercase font-bold tracking-wider italic">Awaiting Recv</span>
                                                      )}
                                                  </td>
                                                  <td className="px-4 py-3 text-center">
                                                      {isNew ? (
                                                          <button onClick={() => handleAddToInventory(item)} className="inline-flex items-center space-x-1 py-1 px-2 bg-green-600 hover:bg-green-700 active:bg-green-800 text-white font-bold text-xs rounded-lg shadow-sm transition-all" title="Add to Inventory"><PackagePlus className="w-3.5 h-3.5 mr-1" /> <span>{settings.language === 'sw' ? 'Unda Bidhaa' : 'Create Product'}</span></button>
                                                      ) : (
                                                          isReceived ? (
                                                              item.isInventoryUpdated ? (
                                                                  <span className="inline-flex items-center px-2 py-1 rounded-md bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-405 text-xs font-bold border border-green-100 dark:border-green-800">
                                                                      <Check className="w-3.5 h-3.5 mr-1" /> {settings.language === 'sw' ? 'Imeongezwa' : 'Added'}
                                                                  </span>
                                                              ) : (
                                                                  <button 
                                                                    onClick={() => handleSyncItem(item)}
                                                                    className="inline-flex items-center space-x-1 px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white font-bold text-xs rounded-lg shadow-sm transition-all shadow-blue-500/10"
                                                                    title="Add Stock to Inventory"
                                                                  >
                                                                      <RefreshCw className="w-3.5 h-3.5 mr-1" /> <span>{settings.language === 'sw' ? 'Ongeza Stoo' : 'Add to Inv'}</span>
                                                                  </button>
                                                              )
                                                          ) : (
                                                              (!editingPO || editingPO.status === 'ORDERED') && (
                                                                  <button onClick={() => removeItem(item.productId)} className="text-red-400 hover:text-red-655 dark:text-red-500 dark:hover:text-red-400 p-1.5 hover:bg-red-55 dark:hover:bg-red-955/35 rounded-full transition-all" title="Remove"><X className="w-4 h-4" /></button>
                                                              )
                                                          )
                                                      )}
                                                  </td>
                                              </tr>
                                              )})}
                                          {poItems.length === 0 && (
                                              <tr><td colSpan={editingPO ? 8 : 7} className="p-8 text-center text-gray-400 dark:text-slate-600">No items added.</td></tr>
                                          )}
                                      </tbody>
                                      <tfoot className="bg-gray-50 dark:bg-slate-800 font-bold">
                                          {(() => {
                                              const currentTotal = poItems.reduce((sum, i) => sum + (i.quantity * i.unitCost), 0);
                                              const confirmedRefund = editingPO ? getConfirmedRefundValue(editingPO.id) : 0;
                                              const originalTotal = editingPO?.originalTotalCost || (currentTotal + confirmedRefund);
                                              
                                              return (
                                                <>
                                                    <tr>
                                                        <td colSpan={editingPO ? 5 : 4} className="px-4 py-2 text-right text-gray-400 dark:text-gray-500 uppercase text-[10px]">First Amount:</td>
                                                        <td className="px-4 py-2 text-right text-gray-400 dark:text-gray-500 font-mono">{formatPrice(originalTotal)}</td>
                                                        <td colSpan={2}></td>
                                                    </tr>
                                                    {confirmedRefund > 0 && (
                                                        <tr>
                                                            <td colSpan={editingPO ? 5 : 4} className="px-4 py-1 text-right text-pink-500 dark:text-pink-400 uppercase text-[10px]">Deducted (Returns):</td>
                                                            <td className="px-4 py-1 text-right text-pink-500 dark:text-pink-400 font-mono">-{formatPrice(confirmedRefund)}</td>
                                                            <td colSpan={2}></td>
                                                        </tr>
                                                    )}
                                                    <tr>
                                                        <td colSpan={editingPO ? 5 : 4} className="px-4 py-3 text-right text-gray-900 dark:text-white border-t border-gray-200 dark:border-slate-700">Current Net Total:</td>
                                                        <td className="px-4 py-3 text-right text-[#007AFF] dark:text-[#0A84FF] text-xl border-t border-gray-200 dark:border-slate-700">
                                                            {formatPrice(editingPO ? editingPO.totalCost : currentTotal)}
                                                        </td>
                                                        <td colSpan={2} className="border-t border-gray-200 dark:border-slate-700"></td>
                                                    </tr>
                                                </>
                                              );
                                          })()}
                                      </tfoot>
                                  </table>
                                  </div>
                              </div>
                          </div>
                      )}
                  </div>

                  {(!editingPO || editingPO.status === 'ORDERED') ? (
                      <div className="p-4 sm:p-6 border-t border-gray-100 dark:border-slate-800 flex justify-end space-x-3 bg-gray-50 dark:bg-slate-800/50">
                          <button onClick={() => setIsModalOpen(false)} className="px-6 py-3 text-gray-600 dark:text-gray-400 font-bold hover:bg-gray-200 dark:hover:bg-slate-700 rounded-xl">Cancel</button>
                          <button onClick={handleSave} disabled={poItems.length === 0 || !selectedSupplierId} className="px-8 py-3 bg-[#007AFF] hover:bg-blue-600 text-white font-bold rounded-xl shadow-lg disabled:opacity-50">Save Order</button>
                      </div>
                  ) : (
                      <div className="p-4 sm:p-6 border-t border-gray-100 dark:border-slate-800 flex justify-end bg-gray-50 dark:bg-slate-800/50">
                          <button onClick={() => setIsModalOpen(false)} className="px-6 py-2.5 bg-white dark:bg-slate-700 border border-gray-200 dark:border-slate-600 text-gray-700 dark:text-gray-200 font-bold hover:bg-gray-100 dark:hover:bg-slate-600 rounded-xl transition-colors">
                              {isSw ? 'Funga' : 'Close'}
                          </button>
                      </div>
                  )}
              </div>
          </div>
      )}

      {/* Custom Confirmation/Alert Modal */}
      {confirmDialog.isOpen && (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-[9999] p-4 transition-opacity duration-300">
              <div className="bg-white dark:bg-slate-900 rounded-[2rem] shadow-2xl max-w-md w-full overflow-hidden border border-gray-100 dark:border-slate-800 transform scale-100 transition-all duration-300">
                  <div className="p-6 pt-8 pb-4 text-center">
                      <div className="w-16 h-16 bg-blue-50 dark:bg-blue-900/30 rounded-full flex items-center justify-center mx-auto mb-4 text-[#007AFF]">
                          <Check className="w-8 h-8 font-bold" />
                      </div>
                      <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">{confirmDialog.title}</h3>
                      <p className="text-sm text-gray-500 dark:text-gray-400 font-medium leading-relaxed px-2">
                          {confirmDialog.message}
                      </p>
                  </div>
                  <div className="p-4 bg-gray-50 dark:bg-slate-800/50 flex space-x-3 border-t border-gray-100 dark:border-slate-800">
                      {confirmDialog.cancelText && (
                          <button 
                              onClick={() => setConfirmDialog(p => ({ ...p, isOpen: false }))} 
                              className="flex-1 py-3 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-slate-800 font-bold rounded-xl transition-colors text-sm"
                          >
                              {confirmDialog.cancelText}
                          </button>
                      )}
                      <button 
                          onClick={confirmDialog.onConfirm} 
                          className="flex-1 py-3 bg-[#007AFF] hover:bg-blue-600 text-white font-bold rounded-xl shadow-md transition-colors text-sm"
                      >
                          {confirmDialog.confirmText || 'Okey'}
                      </button>
                  </div>
              </div>
          </div>
      )}
    </div>
  );
};

export default PurchaseOrders;