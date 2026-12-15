import React, { useState, useMemo } from 'react';
import { useStore } from '../context/StoreContext';
import { Product, ProductBatch, StockAdjustment } from '../types';
import { 
  Search, Calendar, FileText, FileSpreadsheet, Plus, X, 
  ChevronLeft, ChevronRight, Package, AlertTriangle, CheckCircle2, 
  Pill, Boxes, Edit3, Trash2, Sliders, AlertCircle, Clock, Save, Info, PlusCircle, MinusCircle
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';

const BatchControl: React.FC = () => {
  const { 
    products, 
    updateProduct, 
    categories,
    addStockAdjustment,
    formatPrice, 
    settings, 
    user,
    showAlert
  } = useStore();

  const isSw = settings.language === 'sw';

  // State
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'expiring30' | 'expiring90' | 'expired' | 'empty'>('all');
  
  // Modals state
  const [isRegisterOpen, setIsRegisterOpen] = useState(false);
  const [selectedProductForNewBatch, setSelectedProductForNewBatch] = useState<Product | null>(null);
  const [productSearchQuery, setProductSearchQuery] = useState('');
  const [newBatchNumber, setNewBatchNumber] = useState('');
  const [newBatchExpiry, setNewBatchExpiry] = useState('');
  const [newBatchMFG, setNewBatchMFG] = useState('');
  const [newBatchStock, setNewBatchStock] = useState<number | ''>('');

  // Adjustment Modal
  const [adjustmentTarget, setAdjustmentTarget] = useState<{ product: Product; batch: ProductBatch } | null>(null);
  const [adjustmentType, setAdjustmentType] = useState<'ADD' | 'DEDUCT'>('DEDUCT');
  const [adjustmentQuantity, setAdjustmentQuantity] = useState<number | ''>('');
  const [adjustmentReason, setAdjustmentReason] = useState('EXPIRED'); // EXPIRED, DAMAGED, THEFT, AUDIT, RETURNED, CUSTOM
  const [customReasonText, setCustomReasonText] = useState('');
  const [adjustmentNotes, setAdjustmentNotes] = useState('');

  // Edit Modal
  const [editTarget, setEditTarget] = useState<{ product: Product; batch: ProductBatch } | null>(null);
  const [editBatchNumber, setEditBatchNumber] = useState('');
  const [editBatchExpiry, setEditBatchExpiry] = useState('');
  const [editBatchMFG, setEditBatchMFG] = useState('');

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState<number | 'all'>(10);

  // Stats calculation
  const stats = useMemo(() => {
    let totalBatches = 0;
    let activeBatches = 0;
    let expiring30 = 0;
    let expiring90 = 0;
    let expired = 0;
    let outOfStock = 0;
    let totalValue = 0;

    const today = new Date();
    const date30 = new Date();
    date30.setDate(today.getDate() + 30);
    const date90 = new Date();
    date90.setDate(today.getDate() + 90);

    products.forEach(p => {
      if (p.batches && p.batches.length > 0) {
        p.batches.forEach(b => {
          totalBatches++;
          totalValue += b.stock * (p.buyingPrice || 0);

          if (b.stock <= 0) {
            outOfStock++;
          }

          if (b.expiryDate) {
            const expiry = new Date(b.expiryDate);
            if (expiry <= today) {
              if (b.stock > 0) expired++;
            } else if (expiry <= date30) {
              if (b.stock > 0) expiring30++;
            } else if (expiry <= date90) {
              if (b.stock > 0) expiring90++;
            } else {
              if (b.stock > 0) activeBatches++;
            }
          }
        });
      }
    });

    return {
      totalBatches,
      activeBatches,
      expiring30,
      expiring90,
      expired,
      outOfStock,
      totalValue
    };
  }, [products]);

  // Flattened batches list
  const flattenedBatches = useMemo(() => {
    const list: Array<{ product: Product; batch: ProductBatch }> = [];
    products.forEach(p => {
      if (p.batches && p.batches.length > 0) {
        p.batches.forEach(b => {
          list.push({ product: p, batch: b });
        });
      }
    });
    return list;
  }, [products]);

  // Filters logic
  const filteredBatches = useMemo(() => {
    const today = new Date();
    const date30 = new Date();
    date30.setDate(today.getDate() + 30);
    const date90 = new Date();
    date90.setDate(today.getDate() + 90);

    return flattenedBatches.filter(({ product, batch }) => {
      // Category filter
      if (selectedCategoryId && product.categoryId !== selectedCategoryId) {
        return false;
      }

      // Status filter
      if (statusFilter !== 'all') {
        const expiry = batch.expiryDate ? new Date(batch.expiryDate) : null;
        const isExpired = expiry ? expiry <= today : false;
        const isExpiring30 = expiry ? (expiry > today && expiry <= date30) : false;
        const isExpiring90 = expiry ? (expiry > today && expiry <= date90) : false;

        if (statusFilter === 'active') {
          if (batch.stock <= 0 || isExpired) return false;
        } else if (statusFilter === 'expiring30') {
          if (batch.stock <= 0 || !isExpiring30) return false;
        } else if (statusFilter === 'expiring90') {
          if (batch.stock <= 0 || (!isExpiring30 && !isExpiring90)) return false;
        } else if (statusFilter === 'expired') {
          if (batch.stock <= 0 || !isExpired) return false;
        } else if (statusFilter === 'empty') {
          if (batch.stock > 0) return false;
        }
      }

      // Search query
      if (searchTerm.trim()) {
        const query = searchTerm.toLowerCase();
        const nameMatch = product.name.toLowerCase().includes(query);
        const skuMatch = product.sku.toLowerCase().includes(query);
        const batchMatch = batch.batchNumber.toLowerCase().includes(query);
        return nameMatch || skuMatch || batchMatch;
      }

      return true;
    });
  }, [flattenedBatches, selectedCategoryId, statusFilter, searchTerm]);

  // Product Selection search (for adding new batch)
  const productsForNewBatchDropdown = useMemo(() => {
    const query = productSearchQuery.toLowerCase().trim();
    if (!query) return products.slice(0, 5);
    return products.filter(p => 
      p.name.toLowerCase().includes(query) || 
      p.sku.toLowerCase().includes(query)
    ).slice(0, 10);
  }, [products, productSearchQuery]);

  // Register New Batch
  const handleRegisterBatchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProductForNewBatch) {
      showAlert(isSw ? 'Hitilafu' : 'Error', isSw ? 'Tafadhali chagua dawa kwanza!' : 'Please select a product first!');
      return;
    }
    if (!newBatchNumber.trim()) {
      showAlert(isSw ? 'Hitilafu' : 'Error', isSw ? 'Ingiza namba ya batch!' : 'Please enter batch number!');
      return;
    }
    if (!newBatchExpiry) {
      showAlert(isSw ? 'Hitilafu' : 'Error', isSw ? 'Chagua tarehe ya kuisha muda!' : 'Please select expiry date!');
      return;
    }
    if (newBatchStock === '' || newBatchStock < 0) {
      showAlert(isSw ? 'Hitilafu' : 'Error', isSw ? 'Ingiza kiasi sahihi cha stoki!' : 'Please enter valid stock amount!');
      return;
    }

    const currentBatches = selectedProductForNewBatch.batches ? [...selectedProductForNewBatch.batches] : [];
    if (currentBatches.some(b => b.batchNumber.toLowerCase().trim() === newBatchNumber.toLowerCase().trim())) {
      showAlert(isSw ? 'Hitilafu' : 'Error', isSw ? 'Batch yenye namba hii tayari ipo kwa dawa hii!' : 'A batch with this number already exists for this product!');
      return;
    }

    const newBatch: ProductBatch = {
      id: Math.random().toString(36).substr(2, 9),
      batchNumber: newBatchNumber.trim(),
      expiryDate: newBatchExpiry,
      manufacturingDate: newBatchMFG || undefined,
      stock: Number(newBatchStock)
    };

    const updatedBatches = [...currentBatches, newBatch];
    const totalStock = updatedBatches.reduce((sum, b) => sum + b.stock, 0);
    const sortedByExpiry = [...updatedBatches].sort((a, b) => new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime());
    const earliestExpiry = sortedByExpiry[0]?.expiryDate || '';

    // Update product
    const updatedProduct: Product = {
      ...selectedProductForNewBatch,
      batches: updatedBatches,
      stock: totalStock,
      expiryDate: earliestExpiry || selectedProductForNewBatch.expiryDate
    };

    updateProduct(updatedProduct);

    // Save Stock Adjustment history
    const adjustmentRecord: StockAdjustment = {
      id: Math.random().toString(36).substr(2, 9).toUpperCase(),
      productId: updatedProduct.id,
      productName: updatedProduct.name,
      sku: updatedProduct.sku,
      type: 'CUSTOM',
      customReason: isSw ? `Batch mpya iliyosajiliwa: ${newBatch.batchNumber}` : `New registered batch: ${newBatch.batchNumber}`,
      direction: 'INCREASE',
      quantity: newBatch.stock,
      previousStock: selectedProductForNewBatch.stock,
      newStock: totalStock,
      date: new Date().toISOString(),
      adjustedBy: user?.name || 'Manager',
      notes: isSw ? `Sajili batch mpya #${newBatch.batchNumber}` : `Registered new batch #${newBatch.batchNumber}`,
      costImpact: newBatch.stock * (updatedProduct.buyingPrice || 0)
    };
    addStockAdjustment(adjustmentRecord);

    // Reset Form
    setSelectedProductForNewBatch(null);
    setProductSearchQuery('');
    setNewBatchNumber('');
    setNewBatchExpiry('');
    setNewBatchMFG('');
    setNewBatchStock('');
    setIsRegisterOpen(false);

    showAlert(isSw ? 'Mafanikio' : 'Success', isSw ? 'Batch mpya imesajiliwa kikamilifu!' : 'New batch registered successfully!');
  };

  // Adjust Stock Submit
  const handleAdjustmentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustmentTarget) return;
    if (adjustmentQuantity === '' || adjustmentQuantity <= 0) {
      showAlert(isSw ? 'Hitilafu' : 'Error', isSw ? 'Tafadhali ingiza kiasi sahihi!' : 'Please enter a valid quantity!');
      return;
    }

    const { product, batch } = adjustmentTarget;
    const qty = Number(adjustmentQuantity);

    const isDeduct = adjustmentType === 'DEDUCT';
    if (isDeduct && batch.stock < qty) {
      showAlert(isSw ? 'Hitilafu' : 'Error', isSw ? `Kiasi hakiwezi kuzidi stoki iliyopo (${batch.stock})!` : `Quantity cannot exceed current batch stock (${batch.stock})!`);
      return;
    }

    // Clone product batches and update target batch stock
    const updatedBatches = product.batches ? product.batches.map(b => {
      if (b.id === batch.id) {
        return {
          ...b,
          stock: isDeduct ? b.stock - qty : b.stock + qty
        };
      }
      return b;
    }) : [];

    const totalStock = updatedBatches.reduce((sum, b) => sum + b.stock, 0);
    const sortedByExpiry = [...updatedBatches].sort((a, b) => new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime());
    const earliestExpiry = sortedByExpiry[0]?.expiryDate || '';

    const updatedProduct: Product = {
      ...product,
      batches: updatedBatches,
      stock: totalStock,
      expiryDate: earliestExpiry || product.expiryDate
    };

    updateProduct(updatedProduct);

    // Save stock adjustment record
    const adjRecord: StockAdjustment = {
      id: Math.random().toString(36).substr(2, 9).toUpperCase(),
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      type: (isDeduct ? (adjustmentReason as any) : 'RETURNED'),
      customReason: adjustmentReason === 'CUSTOM' ? customReasonText.trim() : undefined,
      direction: isDeduct ? 'DECREASE' : 'INCREASE',
      quantity: qty,
      previousStock: product.stock,
      newStock: totalStock,
      date: new Date().toISOString(),
      adjustedBy: user?.name || 'Manager',
      notes: `${isSw ? 'Marekebisho ya Batch' : 'Batch Adjustment'} #${batch.batchNumber}. ${adjustmentNotes}`.trim(),
      costImpact: qty * (product.buyingPrice || 0)
    };
    addStockAdjustment(adjRecord);

    setAdjustmentTarget(null);
    setAdjustmentQuantity('');
    setAdjustmentNotes('');
    setCustomReasonText('');

    showAlert(isSw ? 'Mafanikio' : 'Success', isSw ? 'Marekebisho ya batch yamehifadhiwa!' : 'Batch adjustment saved successfully!');
  };

  // Edit Batch Details Submit
  const handleEditDetailsSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    if (!editBatchNumber.trim()) {
      showAlert(isSw ? 'Hitilafu' : 'Error', isSw ? 'Ingiza namba ya batch!' : 'Please enter batch number!');
      return;
    }
    if (!editBatchExpiry) {
      showAlert(isSw ? 'Hitilafu' : 'Error', isSw ? 'Chagua tarehe ya kuisha muda!' : 'Please select expiry date!');
      return;
    }

    const { product, batch } = editTarget;

    // Check duplicate batch number in same product
    const otherBatches = product.batches ? product.batches.filter(b => b.id !== batch.id) : [];
    if (otherBatches.some(b => b.batchNumber.toLowerCase().trim() === editBatchNumber.toLowerCase().trim())) {
      showAlert(isSw ? 'Hitilafu' : 'Error', isSw ? 'Batch nyingine yenye namba hii tayari ipo!' : 'Another batch with this number already exists!');
      return;
    }

    const updatedBatches = product.batches ? product.batches.map(b => {
      if (b.id === batch.id) {
        return {
          ...b,
          batchNumber: editBatchNumber.trim(),
          expiryDate: editBatchExpiry,
          manufacturingDate: editBatchMFG || undefined
        };
      }
      return b;
    }) : [];

    const sortedByExpiry = [...updatedBatches].sort((a, b) => new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime());
    const earliestExpiry = sortedByExpiry[0]?.expiryDate || '';

    const updatedProduct: Product = {
      ...product,
      batches: updatedBatches,
      expiryDate: earliestExpiry || product.expiryDate
    };

    updateProduct(updatedProduct);
    setEditTarget(null);

    showAlert(isSw ? 'Mafanikio' : 'Success', isSw ? 'Taarifa za batch zimehifadhiwa!' : 'Batch details updated successfully!');
  };

  // Delete Batch
  const handleDeleteBatch = (product: Product, batch: ProductBatch) => {
    const confirmMsg = isSw 
      ? `Je, una uhakika unataka kufuta batch #${batch.batchNumber}? Stoki ya dawa hii itapungua kwa kiasi kilichopo kwenye batch hii (${batch.stock}).` 
      : `Are you sure you want to delete batch #${batch.batchNumber}? The total stock will be reduced by this batch stock quantity (${batch.stock}).`;
      
    if (window.confirm(confirmMsg)) {
      const updatedBatches = product.batches ? product.batches.filter(b => b.id !== batch.id) : [];
      const totalStock = updatedBatches.reduce((sum, b) => sum + b.stock, 0);
      const sortedByExpiry = [...updatedBatches].sort((a, b) => new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime());
      const earliestExpiry = sortedByExpiry[0]?.expiryDate || '';

      const updatedProduct: Product = {
        ...product,
        batches: updatedBatches,
        stock: totalStock,
        expiryDate: earliestExpiry || product.expiryDate
      };

      updateProduct(updatedProduct);

      // Save adjustment record to log the stock reduction
      if (batch.stock > 0) {
        const adjRecord: StockAdjustment = {
          id: Math.random().toString(36).substr(2, 9).toUpperCase(),
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          type: 'CUSTOM',
          customReason: isSw ? `Batch Imefutwa: ${batch.batchNumber}` : `Batch Deleted: ${batch.batchNumber}`,
          direction: 'DECREASE',
          quantity: batch.stock,
          previousStock: product.stock,
          newStock: totalStock,
          date: new Date().toISOString(),
          adjustedBy: user?.name || 'Manager',
          notes: isSw ? `Kufuta batch #${batch.batchNumber} na kupunguza stoki ya bidhaa.` : `Deleted batch #${batch.batchNumber} and adjusted total stock down.`,
          costImpact: batch.stock * (product.buyingPrice || 0)
        };
        addStockAdjustment(adjRecord);
      }

      showAlert(isSw ? 'Mafanikio' : 'Success', isSw ? 'Batch imefutwa kikamilifu!' : 'Batch deleted successfully!');
    }
  };

  // Get Expiry Countdown/Badge styling
  const getExpiryDetails = (expiryDateStr?: string) => {
    if (!expiryDateStr) return { label: 'N/A', days: 9999, color: 'text-gray-500 bg-gray-100 dark:bg-slate-800' };
    const today = new Date();
    const expiry = new Date(expiryDateStr);
    const diffTime = expiry.getTime() - today.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays <= 0) {
      return { 
        label: isSw ? `Imeisha Muda! (${Math.abs(diffDays)} siku)` : `Expired! (${Math.abs(diffDays)}d ago)`, 
        days: diffDays, 
        color: 'text-red-700 bg-red-100 dark:bg-red-950/20 dark:text-red-400 font-bold border border-red-200 dark:border-red-900/30' 
      };
    } else if (diffDays <= 30) {
      return { 
        label: isSw ? `Siku ${diffDays} zimebaki` : `${diffDays} days left`, 
        days: diffDays, 
        color: 'text-orange-700 bg-orange-100 dark:bg-orange-950/20 dark:text-orange-400 font-bold border border-orange-200 dark:border-orange-900/30' 
      };
    } else if (diffDays <= 90) {
      return { 
        label: isSw ? `Siku ${diffDays} zimebaki` : `${diffDays} days left`, 
        days: diffDays, 
        color: 'text-amber-700 bg-amber-100 dark:bg-amber-950/10 dark:text-amber-400 font-semibold border border-amber-200 dark:border-amber-900/20' 
      };
    } else {
      const months = Math.floor(diffDays / 30);
      return { 
        label: isSw ? `Miezi ${months} imebaki` : `${months} months left`, 
        days: diffDays, 
        color: 'text-emerald-700 bg-emerald-100 dark:bg-emerald-950/20 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/30' 
      };
    }
  };

  // Pagination Logic
  const totalPages = itemsPerPage === 'all' ? 1 : Math.ceil(filteredBatches.length / itemsPerPage);
  const paginatedBatches = useMemo(() => {
    if (itemsPerPage === 'all') return filteredBatches;
    const startIdx = (currentPage - 1) * itemsPerPage;
    return filteredBatches.slice(startIdx, startIdx + itemsPerPage);
  }, [filteredBatches, currentPage, itemsPerPage]);

  const handlePageChange = (page: number) => {
    if (page >= 1 && page <= totalPages) {
      setCurrentPage(page);
    }
  };

  // Excel Export
  const handleExportExcel = () => {
    const dataToExport = filteredBatches.map(({ product, batch }) => {
      const expiry = getExpiryDetails(batch.expiryDate);
      return {
        'Product Name': product.name,
        'SKU': product.sku,
        'Batch Number': batch.batchNumber,
        'Manufacturing Date': batch.manufacturingDate || 'N/A',
        'Expiry Date': batch.expiryDate || 'N/A',
        'Expiry Status': expiry.label,
        'Current Stock': batch.stock,
        'Buying Price (TZS)': product.buyingPrice,
        'Total Buying Value (TZS)': batch.stock * (product.buyingPrice || 0)
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(dataToExport);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Medicine Batches');
    XLSX.writeFile(workbook, `nexus_medicine_batches_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  // PDF Export
  const handleExportPDF = () => {
    const doc = new jsPDF();
    const todayStr = new Date().toLocaleDateString();

    doc.setFontSize(20);
    doc.text(isSw ? 'Udhibiti wa Batch za Dawa' : 'Medicine Batch Control Report', 14, 15);
    doc.setFontSize(10);
    doc.text(`${isSw ? 'Tarehe ya Ripoti' : 'Report Date'}: ${todayStr} | ${isSw ? 'Mhudumu' : 'Generated by'}: ${user?.name || 'POS'}`, 14, 22);

    // Summary Stats Box
    doc.setFillColor(245, 245, 247);
    doc.rect(14, 27, 182, 22, 'F');
    doc.setFontSize(9);
    doc.setTextColor(50, 50, 50);
    doc.text(`${isSw ? 'Jumla ya Batch' : 'Total Batches'}: ${stats.totalBatches}`, 20, 34);
    doc.text(`${isSw ? 'Zilizopitwa na Muda' : 'Expired Batches'}: ${stats.expired}`, 20, 42);
    doc.text(`${isSw ? 'Zinaisha Muda (Siku 30)' : 'Expiring < 30 Days'}: ${stats.expiring30}`, 80, 34);
    doc.text(`${isSw ? 'Thamani ya Stoki' : 'Total Cost Value'}: ${formatPrice(stats.totalValue)}`, 80, 42);

    const tableData = filteredBatches.map(({ product, batch }) => {
      const expiry = getExpiryDetails(batch.expiryDate);
      return [
        product.name,
        product.sku,
        batch.batchNumber,
        batch.expiryDate || 'N/A',
        expiry.label,
        batch.stock,
        formatPrice(batch.stock * (product.buyingPrice || 0))
      ];
    });

    autoTable(doc, {
      head: [[
        isSw ? 'Jina la Dawa' : 'Product Name', 
        'SKU', 
        isSw ? 'Namba ya Batch' : 'Batch Number', 
        isSw ? 'Kuisha Muda' : 'Expiry Date', 
        isSw ? 'Hali' : 'Status', 
        isSw ? 'Kiasi' : 'Stock', 
        isSw ? 'Thamani (TZS)' : 'Value (TZS)'
      ]],
      body: tableData,
      startY: 55,
      theme: 'striped',
      styles: { fontSize: 8 },
      columnStyles: { 0: { cellWidth: 40 } }
    });

    doc.save(`nexus_medicine_batches_${new Date().toISOString().split('T')[0]}.pdf`);
  };

  return (
    <div className="px-3 sm:px-4 md:px-5 py-4 space-y-5 md:space-y-6 w-full">
      {/* Title Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white dark:bg-slate-900 p-6 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-sm">
        <div className="flex items-center space-x-3.5">
          <div className="p-3 bg-teal-50 dark:bg-teal-950/20 text-teal-600 dark:text-teal-400 rounded-2xl border border-teal-100 dark:border-teal-900/30">
            <Pill className="w-6 h-6 animate-pulse" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-white">
              {isSw ? 'Udhibiti wa Batch za Dawa' : 'Medicine Batch Control'}
            </h1>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {isSw 
                ? 'Dhibiti batches za dawa, dhibiti tarehe za kuisha muda wake (FEFO), na marekebisho ya stoki.' 
                : 'Manage medicine batches, track expiry details (FEFO support), and record manual batch adjustments.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
          <button 
            onClick={() => setIsRegisterOpen(true)}
            className="flex-1 md:flex-none flex items-center justify-center bg-teal-600 hover:bg-teal-500 text-white font-bold py-3 px-5 rounded-2xl shadow-sm hover:shadow-md transition active:scale-98 text-sm gap-2"
          >
            <Plus className="w-4.5 h-4.5" />
            <span>{isSw ? 'Sajili Batch Mpya' : 'Register New Batch'}</span>
          </button>

          <button 
            onClick={handleExportExcel}
            className="flex items-center justify-center p-3 bg-white dark:bg-slate-800 hover:bg-gray-50 border border-gray-200 dark:border-slate-700 text-gray-700 dark:text-gray-300 rounded-2xl shadow-sm transition"
            title="Export Excel"
          >
            <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
          </button>

          <button 
            onClick={handleExportPDF}
            className="flex items-center justify-center p-3 bg-white dark:bg-slate-800 hover:bg-gray-50 border border-gray-200 dark:border-slate-700 text-gray-700 dark:text-gray-300 rounded-2xl shadow-sm transition"
            title="Export PDF"
          >
            <FileText className="w-5 h-5 text-red-500" />
          </button>
        </div>
      </div>

      {/* Grid Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Expired card */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-sm flex flex-col justify-between relative overflow-hidden">
          <div className="absolute right-0 top-0 w-24 h-24 bg-red-500/5 rounded-full -mr-8 -mt-8"></div>
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-gray-400">
              {isSw ? 'Zilizopitwa na Muda' : 'Expired Batches'}
            </span>
            <div className="p-2 bg-red-50 dark:bg-red-950/20 text-red-600 dark:text-red-400 rounded-xl">
              <AlertTriangle className="w-4.5 h-4.5" />
            </div>
          </div>
          <div className="mt-4 flex items-baseline gap-2">
            <span className="text-2xl font-black text-red-600 dark:text-red-400">{stats.expired}</span>
            <span className="text-[10px] text-gray-400 font-bold uppercase">{isSw ? 'Zina stoki' : 'Active Stock'}</span>
          </div>
        </div>

        {/* Expiring soon (30 days) */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-sm flex flex-col justify-between relative overflow-hidden">
          <div className="absolute right-0 top-0 w-24 h-24 bg-orange-500/5 rounded-full -mr-8 -mt-8"></div>
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-gray-400">
              {isSw ? 'Kuisha muda (< siku 30)' : 'Expiring < 30 Days'}
            </span>
            <div className="p-2 bg-orange-50 dark:bg-orange-950/20 text-orange-600 dark:text-orange-400 rounded-xl">
              <Clock className="w-4.5 h-4.5" />
            </div>
          </div>
          <div className="mt-4 flex items-baseline gap-2">
            <span className="text-2xl font-black text-orange-500">{stats.expiring30}</span>
            <span className="text-[10px] text-gray-400 font-bold uppercase">{isSw ? 'Zina stoki' : 'Active Stock'}</span>
          </div>
        </div>

        {/* Active In-stock */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-sm flex flex-col justify-between relative overflow-hidden">
          <div className="absolute right-0 top-0 w-24 h-24 bg-emerald-500/5 rounded-full -mr-8 -mt-8"></div>
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-gray-400">
              {isSw ? 'Batch Salama' : 'Active / Safe Batches'}
            </span>
            <div className="p-2 bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400 rounded-xl">
              <CheckCircle2 className="w-4.5 h-4.5" />
            </div>
          </div>
          <div className="mt-4 flex items-baseline gap-2">
            <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400">{stats.activeBatches}</span>
            <span className="text-[10px] text-gray-400 font-bold uppercase">{isSw ? 'Ziko salama' : 'In Stock'}</span>
          </div>
        </div>

        {/* Value card */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-sm flex flex-col justify-between relative overflow-hidden col-span-2 lg:col-span-1">
          <div className="absolute right-0 top-0 w-24 h-24 bg-teal-500/5 rounded-full -mr-8 -mt-8"></div>
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-gray-400">
              {isSw ? 'Thamani ya Stoki' : 'Total Batch Stock Cost'}
            </span>
            <div className="p-2 bg-teal-50 dark:bg-teal-950/20 text-teal-600 dark:text-teal-400 rounded-xl">
              <Boxes className="w-4.5 h-4.5" />
            </div>
          </div>
          <div className="mt-4 flex flex-col">
            <span className="text-xl font-black text-gray-950 dark:text-white truncate">{formatPrice(stats.totalValue)}</span>
            <span className="text-[10px] text-gray-400 font-bold uppercase mt-1">
              {isSw ? `${stats.totalBatches} batches kwa jumla` : `${stats.totalBatches} total tracked batches`}
            </span>
          </div>
        </div>
      </div>

      {/* Filter and Table Card */}
      <div className="bg-white dark:bg-slate-900 rounded-[2rem] border border-gray-100 dark:border-slate-800 shadow-sm overflow-hidden">
        {/* Search & Toolbar */}
        <div className="p-6 border-b border-gray-100 dark:border-slate-800 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex-1 relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4.5 h-4.5 text-gray-400" />
              <input 
                type="text"
                placeholder={isSw ? 'Tafuta kwa jina la dawa, SKU au batch namba...' : 'Search by medicine name, SKU, or batch number...'}
                className="w-full pl-11 pr-4 py-3.5 bg-gray-50 dark:bg-slate-800/50 border border-gray-100 dark:border-slate-800 rounded-2xl outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 text-sm font-semibold transition"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {/* Category Filter */}
              <select
                className="px-4 py-3.5 bg-gray-50 dark:bg-slate-800/50 border border-gray-100 dark:border-slate-800 rounded-2xl outline-none text-xs font-bold text-gray-600 dark:text-gray-300"
                value={selectedCategoryId}
                onChange={e => setSelectedCategoryId(e.target.value)}
              >
                <option value="">{isSw ? 'Kundi zote' : 'All Categories'}</option>
                {categories.map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>

              {/* Status Filter */}
              <select
                className="px-4 py-3.5 bg-gray-50 dark:bg-slate-800/50 border border-gray-100 dark:border-slate-800 rounded-2xl outline-none text-xs font-bold text-gray-600 dark:text-gray-300"
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value as any)}
              >
                <option value="all">{isSw ? 'Batches Zote' : 'All Expiry Status'}</option>
                <option value="active">{isSw ? 'Salama (Zipo stoki)' : 'Safe & Active'}</option>
                <option value="expiring30">{isSw ? 'Inamaliza muda (< Siku 30)' : 'Expiring < 30 Days'}</option>
                <option value="expiring90">{isSw ? 'Inamaliza muda (< Siku 90)' : 'Expiring < 90 Days'}</option>
                <option value="expired">{isSw ? 'Iliyopitwa na muda' : 'Expired Batches'}</option>
                <option value="empty">{isSw ? 'Stoki Imekwisha (0)' : 'Out of Stock (0)'}</option>
              </select>
            </div>
          </div>
        </div>

        {/* Batches Table List */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50/80 dark:bg-slate-800/30 text-gray-400 font-bold text-xs uppercase tracking-wider border-b border-gray-100 dark:border-slate-800">
              <tr>
                <th className="px-6 py-4 pl-8">{isSw ? 'Dawa / SKU' : 'Medicine / SKU'}</th>
                <th className="px-6 py-4">{isSw ? 'Namba ya Batch' : 'Batch Number'}</th>
                <th className="px-6 py-4">{isSw ? 'Tarehe ya Kuisha' : 'Expiry Date'}</th>
                <th className="px-6 py-4">{isSw ? 'Siku zilizobaki' : 'Status countdown'}</th>
                <th className="px-6 py-4 text-center">{isSw ? 'Kiasi (Stoki)' : 'Stock Qty'}</th>
                <th className="px-6 py-4 text-right">{isSw ? 'Thamani (Cost)' : 'Buying Cost Value'}</th>
                <th className="px-6 py-4 text-center no-print">{isSw ? 'Vitendo' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
              {paginatedBatches.map(({ product, batch }) => {
                const expiry = getExpiryDetails(batch.expiryDate);
                const isOutOfStock = batch.stock <= 0;
                
                return (
                  <tr key={batch.id} className={`hover:bg-gray-50/50 dark:hover:bg-slate-800/10 transition-colors ${expiry.days <= 0 && batch.stock > 0 ? 'bg-red-50/10 dark:bg-red-950/5' : ''}`}>
                    {/* Medicine */}
                    <td className="px-6 py-4 pl-8">
                      <div className="flex flex-col">
                        <span className="font-bold text-gray-900 dark:text-white">{product.name}</span>
                        <span className="text-[11px] font-mono text-gray-400 mt-0.5">{product.sku}</span>
                      </div>
                    </td>

                    {/* Batch Number */}
                    <td className="px-6 py-4">
                      <span className="inline-flex items-center px-3 py-1.5 bg-gray-100 dark:bg-slate-800 text-gray-800 dark:text-gray-200 font-mono text-xs font-bold rounded-xl border border-gray-200 dark:border-slate-700">
                        #{batch.batchNumber}
                      </span>
                    </td>

                    {/* Expiry Date */}
                    <td className="px-6 py-4 font-semibold text-gray-700 dark:text-gray-300">
                      {batch.expiryDate ? new Date(batch.expiryDate).toLocaleDateString() : 'N/A'}
                    </td>

                    {/* Countdown */}
                    <td className="px-6 py-4">
                      <span className={`inline-flex items-center px-2.5 py-1 text-[11px] font-semibold rounded-lg ${expiry.color}`}>
                        {expiry.label}
                      </span>
                    </td>

                    {/* Stock */}
                    <td className="px-6 py-4 text-center">
                      <span className={`inline-flex items-center px-2.5 py-1 text-xs font-bold rounded-lg ${
                        isOutOfStock 
                          ? 'bg-gray-100 text-gray-400 line-through dark:bg-slate-800' 
                          : batch.stock <= (product.lowStockThreshold || 10)
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/20 dark:text-amber-400'
                            : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/20 dark:text-emerald-400'
                      }`}>
                        {batch.stock} {product.unit || 'pcs'}
                      </span>
                    </td>

                    {/* Total Value */}
                    <td className="px-6 py-4 text-right font-bold text-gray-900 dark:text-white">
                      {formatPrice(batch.stock * (product.buyingPrice || 0))}
                    </td>

                    {/* Actions */}
                    <td className="px-6 py-4 text-center no-print">
                      <div className="flex items-center justify-center gap-1.5">
                        <button 
                          onClick={() => {
                            setAdjustmentTarget({ product, batch });
                            setAdjustmentType('DEDUCT');
                            setAdjustmentReason('EXPIRED');
                          }}
                          className="p-2 text-gray-400 hover:text-orange-500 hover:bg-orange-50 dark:hover:bg-orange-950/20 rounded-xl transition-all"
                          title={isSw ? 'Marekebisho ya stoki ya batch' : 'Adjust Stock'}
                        >
                          <Sliders className="w-4 h-4" />
                        </button>
                        
                        <button 
                          onClick={() => {
                            setEditTarget({ product, batch });
                            setEditBatchNumber(batch.batchNumber);
                            setEditBatchExpiry(batch.expiryDate);
                            setEditBatchMFG(batch.manufacturingDate || '');
                          }}
                          className="p-2 text-gray-400 hover:text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-950/20 rounded-xl transition-all"
                          title={isSw ? 'Hariri' : 'Edit Details'}
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>

                        <button 
                          onClick={() => handleDeleteBatch(product, batch)}
                          className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/20 rounded-xl transition-all"
                          title={isSw ? 'Futa Batch' : 'Delete Batch'}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredBatches.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-16 text-center">
                    <div className="flex flex-col items-center justify-center max-w-sm mx-auto space-y-3">
                      <div className="p-4 bg-gray-50 dark:bg-slate-800 rounded-full">
                        <Pill className="w-8 h-8 text-gray-400" />
                      </div>
                      <p className="text-sm font-bold text-gray-800 dark:text-gray-200">
                        {isSw ? 'Hakuna batches zilizopatikana!' : 'No medicine batches found!'}
                      </p>
                      <p className="text-xs text-gray-400 leading-relaxed">
                        {isSw 
                          ? 'Marekebisho ya kichujio yanaweza kuonyesha matokeo, au usajili batch mpya juu kuanza kufuatilia stoki.'
                          : 'Try refining your search terms/filters, or register a new batch above to start tracking medicinal stock.'}
                      </p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Footer Pagination */}
        {itemsPerPage !== 'all' && filteredBatches.length > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between px-6 py-4 border-t border-gray-100 dark:border-slate-800 bg-gray-50/50 dark:bg-slate-900/50 gap-4">
            <div className="text-xs font-bold text-gray-400 uppercase">
              {isSw 
                ? `Inaonyesha ${Math.min(filteredBatches.length, (currentPage - 1) * itemsPerPage + 1)}-${Math.min(filteredBatches.length, currentPage * itemsPerPage)} kati ya ${filteredBatches.length}` 
                : `Showing ${Math.min(filteredBatches.length, (currentPage - 1) * itemsPerPage + 1)}-${Math.min(filteredBatches.length, currentPage * itemsPerPage)} of ${filteredBatches.length}`}
            </div>

            <div className="flex items-center gap-2">
              <button 
                onClick={() => handlePageChange(currentPage - 1)}
                disabled={currentPage === 1}
                className="p-2 border border-gray-200 dark:border-slate-700 rounded-xl disabled:opacity-40 transition"
              >
                <ChevronLeft className="w-4 h-4 text-gray-600 dark:text-gray-300" />
              </button>
              
              <span className="text-sm font-bold px-3 py-1.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl">
                {currentPage} / {totalPages}
              </span>

              <button 
                onClick={() => handlePageChange(currentPage + 1)}
                disabled={currentPage === totalPages}
                className="p-2 border border-gray-200 dark:border-slate-700 rounded-xl disabled:opacity-40 transition"
              >
                <ChevronRight className="w-4 h-4 text-gray-600 dark:text-gray-300" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* MODAL 1: REGISTER NEW BATCH */}
      {isRegisterOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-md flex items-center justify-center z-[9999] p-4 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-gray-100 dark:border-slate-800 max-w-xl w-full p-8 shadow-2xl relative max-h-[90vh] overflow-y-auto">
            <button 
              onClick={() => setIsRegisterOpen(false)}
              className="absolute right-6 top-6 p-2 text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-50 dark:hover:bg-slate-800 rounded-2xl transition"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-3 mb-6">
              <div className="p-2.5 bg-teal-50 dark:bg-teal-950/20 text-teal-600 dark:text-teal-400 rounded-xl">
                <Plus className="w-5 h-5" />
              </div>
              <h3 className="text-xl font-bold text-gray-900 dark:text-white">
                {isSw ? 'Sajili Batch Mpya ya Dawa' : 'Register Medicine Batch'}
              </h3>
            </div>

            <form onSubmit={handleRegisterBatchSubmit} className="space-y-4">
              {/* Product Autocomplete Dropdown */}
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase mb-1.5">
                  {isSw ? 'Chagua Dawa / Bidhaa' : 'Select Medicine'}
                </label>
                
                {selectedProductForNewBatch ? (
                  <div className="flex items-center justify-between p-4 bg-teal-50/50 dark:bg-teal-950/10 border border-teal-100 dark:border-teal-900/30 rounded-2xl">
                    <div className="flex flex-col">
                      <span className="font-bold text-teal-950 dark:text-teal-300">{selectedProductForNewBatch.name}</span>
                      <span className="text-xs text-teal-600 font-mono mt-0.5">{selectedProductForNewBatch.sku}</span>
                    </div>
                    <button 
                      type="button" 
                      onClick={() => setSelectedProductForNewBatch(null)}
                      className="text-xs text-red-500 font-bold hover:underline"
                    >
                      {isSw ? 'Badilisha' : 'Change'}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <input 
                      type="text"
                      placeholder={isSw ? 'Tafuta dawa hapa...' : 'Type to search medicine...'}
                      className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-800 rounded-2xl text-sm font-semibold outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500"
                      value={productSearchQuery}
                      onChange={e => setProductSearchQuery(e.target.value)}
                    />
                    
                    {productSearchQuery && (
                      <div className="border border-gray-100 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 overflow-hidden shadow-lg divide-y divide-gray-50 dark:divide-slate-800 max-h-48 overflow-y-auto">
                        {productsForNewBatchDropdown.map(p => (
                          <div 
                            key={p.id}
                            onClick={() => setSelectedProductForNewBatch(p)}
                            className="p-3.5 flex justify-between items-center cursor-pointer hover:bg-teal-50/50 dark:hover:bg-teal-950/10 transition-colors"
                          >
                            <span className="font-bold text-xs text-gray-800 dark:text-gray-200">{p.name}</span>
                            <span className="text-[10px] font-mono text-gray-400 uppercase">{p.sku}</span>
                          </div>
                        ))}
                        {productsForNewBatchDropdown.length === 0 && (
                          <p className="p-4 text-xs text-gray-400 text-center">{isSw ? 'Hakuna dawa iliyopatikana' : 'No medicine matches search'}</p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Grid Number and Stock */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase mb-1.5">
                    {isSw ? 'Namba ya Batch' : 'Batch Number'}
                  </label>
                  <input 
                    type="text"
                    required
                    placeholder="e.g. BATCH-202"
                    className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-800 rounded-2xl text-sm font-semibold font-mono outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500"
                    value={newBatchNumber}
                    onChange={e => setNewBatchNumber(e.target.value)}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase mb-1.5">
                    {isSw ? 'Kiasi (Stoki)' : 'Stock Quantity'}
                  </label>
                  <input 
                    type="number"
                    required
                    min={0}
                    placeholder="e.g. 100"
                    className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-800 rounded-2xl text-sm font-semibold outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500"
                    value={newBatchStock}
                    onChange={e => setNewBatchStock(e.target.value === '' ? '' : Number(e.target.value))}
                  />
                </div>
              </div>

              {/* Grid Dates */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase mb-1.5">
                    {isSw ? 'Tarehe ya Kutengeneza (MFG)' : 'Manufacturing Date (MFG)'}
                  </label>
                  <input 
                    type="date"
                    className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-800 rounded-2xl text-sm font-semibold outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500"
                    value={newBatchMFG}
                    onChange={e => setNewBatchMFG(e.target.value)}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase mb-1.5">
                    {isSw ? 'Tarehe ya Kuisha (EXP)' : 'Expiry Date (EXP)'}
                  </label>
                  <input 
                    type="date"
                    required
                    className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-800 rounded-2xl text-sm font-semibold outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500"
                    value={newBatchExpiry}
                    onChange={e => setNewBatchExpiry(e.target.value)}
                  />
                </div>
              </div>

              <div className="pt-4 flex justify-end gap-2.5">
                <button 
                  type="button"
                  onClick={() => setIsRegisterOpen(false)}
                  className="px-6 py-3 bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-300 font-bold rounded-2xl transition"
                >
                  {isSw ? 'Ghairi' : 'Cancel'}
                </button>
                <button 
                  type="submit"
                  className="px-6 py-3 bg-teal-600 hover:bg-teal-500 text-white font-bold rounded-2xl shadow-md transition"
                >
                  {isSw ? 'Sajili' : 'Register'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: ADJUST BATCH STOCK (Slid / Adjustment) */}
      {adjustmentTarget && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-md flex items-center justify-center z-[9999] p-4 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-gray-100 dark:border-slate-800 max-w-xl w-full p-8 shadow-2xl relative max-h-[90vh] overflow-y-auto">
            <button 
              onClick={() => setAdjustmentTarget(null)}
              className="absolute right-6 top-6 p-2 text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-50 dark:hover:bg-slate-800 rounded-2xl transition"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-3 mb-4">
              <div className="p-2.5 bg-orange-50 dark:bg-orange-950/20 text-orange-600 dark:text-orange-400 rounded-xl">
                <Sliders className="w-5 h-5" />
              </div>
              <h3 className="text-xl font-bold text-gray-900 dark:text-white">
                {isSw ? 'Marekebisho ya Stoki (Batch)' : 'Batch Stock Adjustment'}
              </h3>
            </div>

            <div className="p-4 bg-gray-50 dark:bg-slate-800/50 rounded-2xl space-y-1 text-xs mb-5">
              <div>
                <span className="text-gray-400 uppercase font-bold">{isSw ? 'Dawa' : 'Medicine'}:</span>{' '}
                <span className="text-gray-900 dark:text-white font-bold">{adjustmentTarget.product.name}</span>
              </div>
              <div>
                <span className="text-gray-400 uppercase font-bold">{isSw ? 'Batch' : 'Batch'}:</span>{' '}
                <span className="text-gray-900 dark:text-white font-mono font-bold">#{adjustmentTarget.batch.batchNumber}</span>
              </div>
              <div>
                <span className="text-gray-400 uppercase font-bold">{isSw ? 'Kiasi Kilichopo' : 'Current Batch Stock'}:</span>{' '}
                <span className="text-gray-900 dark:text-white font-black">{adjustmentTarget.batch.stock} {adjustmentTarget.product.unit || 'pcs'}</span>
              </div>
            </div>

            <form onSubmit={handleAdjustmentSubmit} className="space-y-4">
              {/* Type toggle */}
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase mb-2">
                  {isSw ? 'Aina ya Marekebisho' : 'Adjustment Type'}
                </label>
                <div className="grid grid-cols-2 gap-2 p-1.5 bg-gray-50 dark:bg-slate-800 rounded-2xl border border-gray-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setAdjustmentType('DEDUCT')}
                    className={`py-3 px-4 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition ${
                      adjustmentType === 'DEDUCT' 
                        ? 'bg-rose-500 text-white shadow-sm' 
                        : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    <MinusCircle className="w-4 h-4" />
                    <span>{isSw ? 'Punguza Stoki (-)' : 'Deduct Stock (-)'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdjustmentType('ADD')}
                    className={`py-3 px-4 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition ${
                      adjustmentType === 'ADD' 
                        ? 'bg-emerald-500 text-white shadow-sm' 
                        : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    <PlusCircle className="w-4 h-4" />
                    <span>{isSw ? 'Ongeza Stoki (+)' : 'Add Stock (+)'}</span>
                  </button>
                </div>
              </div>

              {/* Quantity */}
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase mb-1.5">
                  {isSw ? 'Kiasi cha Kurekebisha' : 'Adjustment Quantity'}
                </label>
                <input 
                  type="number"
                  required
                  min={1}
                  placeholder="e.g. 5"
                  className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-800 rounded-2xl text-sm font-semibold outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500"
                  value={adjustmentQuantity}
                  onChange={e => setAdjustmentQuantity(e.target.value === '' ? '' : Number(e.target.value))}
                />
              </div>

              {/* Reason (DEDUCT ONLY) */}
              {adjustmentType === 'DEDUCT' && (
                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase mb-1.5">
                    {isSw ? 'Sababu ya Kupunguza' : 'Reason for Deduction'}
                  </label>
                  <select
                    className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-800 rounded-2xl text-sm font-semibold outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500"
                    value={adjustmentReason}
                    onChange={e => setAdjustmentReason(e.target.value)}
                  >
                    <option value="EXPIRED">{isSw ? 'Imeisha muda (Expired)' : 'Expired Medicine'}</option>
                    <option value="DAMAGED">{isSw ? 'Imeharibika (Damaged)' : 'Damaged / Broken'}</option>
                    <option value="THEFT">{isSw ? 'Wizi / Upotevu (Theft)' : 'Theft / Missing'}</option>
                    <option value="AUDIT">{isSw ? 'Ukaguzi wa Stoki (Audit Adjust)' : 'Physical Inventory Audit'}</option>
                    <option value="CUSTOM">{isSw ? 'Sababu Nyingine (Custom)' : 'Other Reason'}</option>
                  </select>
                </div>
              )}

              {adjustmentType === 'DEDUCT' && adjustmentReason === 'CUSTOM' && (
                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase mb-1.5">
                    {isSw ? 'Sababu Maalum' : 'Specific Custom Reason'}
                  </label>
                  <input 
                    type="text"
                    required
                    placeholder={isSw ? 'Weka maelezo ya sababu hapa...' : 'Describe specific reason...'}
                    className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-800 rounded-2xl text-sm font-semibold outline-none focus:ring-2 focus:ring-orange-500/20"
                    value={customReasonText}
                    onChange={e => setCustomReasonText(e.target.value)}
                  />
                </div>
              )}

              {/* Notes */}
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase mb-1.5">
                  {isSw ? 'Maelezo ya Ziada (Hiari)' : 'Internal Notes (Optional)'}
                </label>
                <textarea 
                  placeholder={isSw ? 'Maelezo zaidi kuhusu marekebisho haya...' : 'Internal notes, vendor info, reference numbers...'}
                  className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-800 rounded-2xl text-sm font-semibold outline-none h-20 focus:ring-2 focus:ring-orange-500/20"
                  value={adjustmentNotes}
                  onChange={e => setAdjustmentNotes(e.target.value)}
                />
              </div>

              <div className="pt-4 flex justify-end gap-2.5">
                <button 
                  type="button"
                  onClick={() => setAdjustmentTarget(null)}
                  className="px-6 py-3 bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-300 font-bold rounded-2xl transition"
                >
                  {isSw ? 'Ghairi' : 'Cancel'}
                </button>
                <button 
                  type="submit"
                  className="px-6 py-3 bg-orange-600 hover:bg-orange-500 text-white font-bold rounded-2xl shadow-md transition"
                >
                  {isSw ? 'Hifadhi Marekebisho' : 'Save Adjustment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: EDIT BATCH DETAILS */}
      {editTarget && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-md flex items-center justify-center z-[9999] p-4 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-gray-100 dark:border-slate-800 max-w-xl w-full p-8 shadow-2xl relative max-h-[90vh] overflow-y-auto">
            <button 
              onClick={() => setEditTarget(null)}
              className="absolute right-6 top-6 p-2 text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-50 dark:hover:bg-slate-800 rounded-2xl transition"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-3 mb-6">
              <div className="p-2.5 bg-blue-50 dark:bg-blue-950/20 text-blue-600 dark:text-blue-400 rounded-xl">
                <Edit3 className="w-5 h-5" />
              </div>
              <h3 className="text-xl font-bold text-gray-900 dark:text-white">
                {isSw ? 'Hariri Taarifa za Batch' : 'Edit Batch Details'}
              </h3>
            </div>

            <form onSubmit={handleEditDetailsSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-400 uppercase mb-1.5">
                  {isSw ? 'Namba ya Batch' : 'Batch Number'}
                </label>
                <input 
                  type="text"
                  required
                  className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-800 rounded-2xl text-sm font-semibold font-mono outline-none focus:ring-2 focus:ring-blue-500/20"
                  value={editBatchNumber}
                  onChange={e => setEditBatchNumber(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase mb-1.5">
                    {isSw ? 'Tarehe ya Kutengeneza' : 'Manufacturing Date'}
                  </label>
                  <input 
                    type="date"
                    className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-800 rounded-2xl text-sm font-semibold outline-none focus:ring-2 focus:ring-blue-500/20"
                    value={editBatchMFG}
                    onChange={e => setEditBatchMFG(e.target.value)}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-400 uppercase mb-1.5">
                    {isSw ? 'Tarehe ya Kuisha' : 'Expiry Date'}
                  </label>
                  <input 
                    type="date"
                    required
                    className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-slate-800 rounded-2xl text-sm font-semibold outline-none focus:ring-2 focus:ring-blue-500/20"
                    value={editBatchExpiry}
                    onChange={e => setEditBatchExpiry(e.target.value)}
                  />
                </div>
              </div>

              <div className="pt-4 flex justify-end gap-2.5">
                <button 
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="px-6 py-3 bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-300 font-bold rounded-2xl transition"
                >
                  {isSw ? 'Ghairi' : 'Cancel'}
                </button>
                <button 
                  type="submit"
                  className="px-6 py-3 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-2xl shadow-md transition"
                >
                  {isSw ? 'Hifadhi Mabadiliko' : 'Save Details'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default BatchControl;
