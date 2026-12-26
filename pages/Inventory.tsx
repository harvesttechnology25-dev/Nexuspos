
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useStore } from '../context/StoreContext';
import { useDebounce, processImageFileUpload } from '../utils/lazyWithRetry';
import { Product } from '../types';
import { Search, Plus, Edit, Trash2, ChevronDown, Package, ScanBarcode, X, Printer, Image as ImageIcon, AlertTriangle, Calendar, Truck, MapPin, Phone, AlertCircle, Filter, DollarSign, Scale, FileText, FileSpreadsheet, List, ChevronLeft, ChevronRight, TrendingUp, Check, CheckCircle2, Zap, Sparkles, Camera, Download, Upload, UtensilsCrossed, CupSoda, ChefHat, ArrowRightLeft } from 'lucide-react';
import JsBarcode from 'jsbarcode';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { cleanBarcode, isBarcodeMatch, findProductByBarcode, playBarcodeBeep } from '../services/barcodeUtils';
import { CameraBarcodeScannerModal } from '../components/CameraBarcodeScannerModal';
import { BranchTransferModal } from '../components/BranchTransferModal';
import {
  downloadProductTemplateXlsx,
  parseProductTemplateFile,
  buildProductFromTemplateRow,
  ParsedTemplateRow
} from '../services/productTemplateService';

const Inventory: React.FC = () => {
  const { products, categories, units, addProduct, addProductsBulk, updateProduct, deleteProduct, formatPrice, addCategory, addUnit, settings, t, suppliers: knownSuppliers, stockAdjustments, branches, activeBranchId } = useStore();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedProductId, setSelectedProductId] = useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedSupplier, setSelectedSupplier] = useState('all');
  const [stockFilter, setStockFilter] = useState('all');
  const [expiryFilter, setExpiryFilter] = useState('all');
  const [itemTypeFilter, setItemTypeFilter] = useState<'all' | 'services' | 'supplies' | 'food' | 'drinks'>('all');
  
  // Camera Barcode Scanner State
  const [isCameraScannerOpen, setIsCameraScannerOpen] = useState(false);
  const [cameraScanContext, setCameraScanContext] = useState<'INVENTORY_SEARCH' | 'MODAL_SKU'>('INVENTORY_SEARCH');

  // Barcode Scanner Integration State
  const [isScannerActive, setIsScannerActive] = useState(true);
  const [scanFeedback, setScanFeedback] = useState<{
    type: 'success' | 'info' | 'error';
    message: string;
    productName?: string;
    sku?: string;
  } | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  
  // Product Search inside Filter Dropdown
  const [productFilterSearch, setProductFilterSearch] = useState('');
  const [isProductFilterOpen, setIsProductFilterOpen] = useState(false);
  const productFilterRef = useRef<HTMLDivElement>(null);
  const productFilterSearchInputRef = useRef<HTMLInputElement>(null);
  
  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState<number | 'all'>(20);
  const [activeTab, setActiveTab] = useState<'LIST' | 'HISTORY'>('LIST');
  const [currentHistoryPage, setCurrentHistoryPage] = useState(1);
  
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [transferInitialProduct, setTransferInitialProduct] = useState<Product | null>(null);
  const [showRestaurantAdvanced, setShowRestaurantAdvanced] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [barcodeNotice, setBarcodeNotice] = useState<{
    type: 'success' | 'warning';
    text: string;
  } | null>(null);
  const skuInputRef = useRef<HTMLInputElement>(null);
  const productNameInputRef = useRef<HTMLInputElement>(null);

  // Language & business type helpers
  const isSw = settings.language === 'sw';
  const isCarWash = (settings.businessType as string) === 'CAR_WASH';
  const isRestaurant = (settings.businessType as string) === 'RESTAURANT';
  const debouncedSearchTerm = useDebounce(searchTerm, 200);
  const debouncedProductFilterSearch = useDebounce(productFilterSearch, 180);

  const categoriesById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) {
      map.set(c.id, c.name);
    }
    return map;
  }, [categories]);

  const inferRestaurantMenuType = (item: Partial<Product>): 'FOOD' | 'DRINK' => {
    if (item.menuItemType === 'FOOD' || item.menuItemType === 'DRINK') return item.menuItemType;
    const catName = item.categoryId ? (categoriesById.get(item.categoryId) || '') : '';
    const text = `${catName} ${item.name || ''} ${item.unit || ''}`.toLowerCase();
    if (/(drink|beverage|vinywaji|kinywaji|juice|soda|water|maji|coffee|kahawa|tea|chai|beer|bia|wine|cocktail|smoothie|milkshake|bottle|chupa|glass|glasi)/.test(text)) {
      return 'DRINK';
    }
    return 'FOOD';
  };

  const findRestaurantCategoryId = (menuType: 'FOOD' | 'DRINK'): string => {
    const match = categories.find(c => {
      const n = c.name.toLowerCase();
      if (menuType === 'DRINK') {
        return /(drink|beverage|vinywaji|kinywaji|juice|bar|soda|coffee|tea)/.test(n);
      }
      return /(food|chakula|vyakula|dish|meal|main|grill|kitchen|nyama|wali|fast food|breakfast|lunch|dinner|snack)/.test(n);
    });
    return match?.id || categories[0]?.id || '';
  };

  const restaurantUnitOptions = useMemo(() => {
    const baseNames = units.map(u => u.name);
    if (!isRestaurant) return baseNames;
    const extras = ['Plate', 'Sahani', 'Portion', 'Bowl', 'Bottle', 'Glass', 'Cup', 'Can'];
    const merged = [...baseNames];
    for (const ex of extras) {
      if (!merged.some(n => n.toLowerCase() === ex.toLowerCase())) {
        merged.push(ex);
      }
    }
    return merged;
  }, [units, isRestaurant]);

  // Stock updates filtering and pagination
  const filteredAdjustments = useMemo(() => {
    let list = [...(stockAdjustments || [])];
    if (debouncedSearchTerm) {
      const s = debouncedSearchTerm.toLowerCase();
      list = list.filter(adj => 
        adj.productName.toLowerCase().includes(s) || 
        adj.sku.toLowerCase().includes(s) || 
        (adj.adjustedBy || '').toLowerCase().includes(s) ||
        (adj.notes || '').toLowerCase().includes(s) ||
        (adj.customReason || '').toLowerCase().includes(s)
      );
    }
    return list;
  }, [stockAdjustments, debouncedSearchTerm]);

  const totalHistoryPages = itemsPerPage === 'all' ? 1 : Math.ceil(filteredAdjustments.length / (itemsPerPage as number));
  const startHistoryIndex = itemsPerPage === 'all' ? 0 : (currentHistoryPage - 1) * (itemsPerPage as number);
  const displayAdjustments = itemsPerPage === 'all'
      ? filteredAdjustments
      : filteredAdjustments.slice(startHistoryIndex, startHistoryIndex + (itemsPerPage as number));

  useEffect(() => {
      setCurrentHistoryPage(1);
  }, [debouncedSearchTerm, itemsPerPage]);

  // Bulk Product Mass Entry State
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [bulkRows, setBulkRows] = useState<any[]>([]);
  const [bulkDefaultCategory, setBulkDefaultCategory] = useState('');
  const [bulkDefaultUnit, setBulkDefaultUnit] = useState('Pcs');
  const [bulkErrors, setBulkErrors] = useState<Record<number, Record<string, string>>>({});
  const [autoGenerateSKUs, setAutoGenerateSKUs] = useState(true);

  // Excel Template Download / Upload Import State
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [templateRows, setTemplateRows] = useState<ParsedTemplateRow[]>([]);
  const [templateFileName, setTemplateFileName] = useState('');
  const [templateSkippedSamples, setTemplateSkippedSamples] = useState(0);
  const [isParsingTemplate, setIsParsingTemplate] = useState(false);
  const [isDraggingTemplate, setIsDraggingTemplate] = useState(false);
  const templateFileInputRef = useRef<HTMLInputElement>(null);

  const handleDownloadProductTemplate = () => {
    downloadProductTemplateXlsx({
      businessType: settings.businessType,
      isSw,
      categories,
      units,
      suppliers: knownSuppliers
    });
  };

  const openTemplateImportModal = () => {
    setIsTemplateModalOpen(true);
  };

  const resetTemplateImportState = () => {
    setTemplateRows([]);
    setTemplateFileName('');
    setTemplateSkippedSamples(0);
    if (templateFileInputRef.current) {
      templateFileInputRef.current.value = '';
    }
  };

  const handleTemplateFileSelected = async (file?: File | null) => {
    if (!file) return;
    setIsParsingTemplate(true);
    try {
      const result = await parseProductTemplateFile(file, {
        existingProducts: products,
        existingCategories: categories,
        existingUnits: units,
        businessType: settings.businessType,
        isSw
      });
      setTemplateFileName(file.name);
      setTemplateRows(result.rows);
      setTemplateSkippedSamples(result.skippedSampleCount);

      if (result.rows.length === 0) {
        showAlert(
          isSw ? 'Hakuna Bidhaa Zilizopatikana' : 'No Products Found',
          isSw
            ? 'Faili uliyopakia haina mistari ya bidhaa (mbali na safu ya mfano). Tafadhali jaza angalau bidhaa moja kisha upakie tena.'
            : 'The uploaded file has no product rows (other than the sample row). Please fill in at least one product and upload again.'
        );
      }
    } catch (err) {
      console.error('Template parse error:', err);
      showAlert(
        isSw ? 'Hitilafu ya Kusoma Faili' : 'File Read Error',
        isSw
          ? 'Imeshindwa kusoma faili hilo. Hakikisha ni faili sahihi la Excel (.xlsx, .xls) au CSV.'
          : 'Could not read the uploaded file. Please ensure it is a valid Excel (.xlsx, .xls) or CSV file.'
      );
    } finally {
      setIsParsingTemplate(false);
      if (templateFileInputRef.current) {
        templateFileInputRef.current.value = '';
      }
    }
  };

  const handleToggleTemplateRowInclude = (tempId: string) => {
    setTemplateRows(prev =>
      prev.map(r => (r.tempId === tempId && r.isValid ? { ...r, include: !r.include } : r))
    );
  };

  const handleConfirmTemplateImport = () => {
    const selectedValidRows = templateRows.filter(r => r.include && r.isValid);
    if (selectedValidRows.length === 0) {
      showAlert(
        isSw ? 'Hakuna Bidhaa Sahihi' : 'No Valid Products',
        isSw
          ? 'Hakuna mistari sahihi iliyochaguliwa kupakiwa. Tafadhali rekebisha hitilafu kwenye faili lako.'
          : 'There are no valid rows selected to import. Please fix the errors in your spreadsheet.'
      );
      return;
    }

    // Resolve and create missing categories once per unique category name
    const categoryIdMap = new Map<string, string>();
    categories.forEach(c => {
      categoryIdMap.set(c.name.trim().toLowerCase(), c.id);
    });

    const knownUnitNames = new Set(units.map(u => u.name.trim().toLowerCase()));
    const productsToCreate: Product[] = [];

    for (const row of selectedValidRows) {
      const catKey = row.categoryName.trim().toLowerCase();
      let resolvedCatId = row.resolvedCategoryId || categoryIdMap.get(catKey);
      if (!resolvedCatId) {
        resolvedCatId = addCategory(row.categoryName.trim());
        if (resolvedCatId) {
          categoryIdMap.set(catKey, resolvedCatId);
        }
      }

      const unitKey = row.unit.trim().toLowerCase();
      if (row.unit.trim() && !knownUnitNames.has(unitKey)) {
        addUnit(row.unit.trim());
        knownUnitNames.add(unitKey);
      }

      productsToCreate.push(buildProductFromTemplateRow(row, resolvedCatId || categories[0]?.id || ''));
    }

    addProductsBulk(productsToCreate);
    setIsTemplateModalOpen(false);
    resetTemplateImportState();

    showAlert(
      isSw ? 'Bidhaa Zimepakiwa Kikamilifu!' : 'Products Imported Successfully!',
      isSw
        ? `Bidhaa ${productsToCreate.length} zimeongezwa kikamilifu. Sasa zinaonekana kwenye Inventory na POS Terminal.`
        : `Successfully imported ${productsToCreate.length} products. They are now visible in Inventory and POS Terminal.`
    );
  };

  const openBulkModal = () => {
    const existingSKUs = [...products.map(p => p.sku)];
    const initialRows = Array.from({ length: 5 }).map(() => {
      let sku = '';
      if (autoGenerateSKUs) {
        do {
          sku = 'SKU-' + Math.random().toString(36).substr(2, 6).toUpperCase();
        } while (existingSKUs.includes(sku));
        existingSKUs.push(sku);
      }

      return {
        tempId: Math.random().toString(36).substr(2, 9),
        name: '',
        sku,
        categoryId: categories[0]?.id || '',
        buyingPrice: '',
        price: '',
        stock: '0',
        unit: 'Pcs',
        expiryDate: '',
      };
    });
    setBulkRows(initialRows);
    setBulkDefaultCategory(categories[0]?.id || '');
    setBulkDefaultUnit('Pcs');
    setBulkErrors({});
    setIsBulkModalOpen(true);
  };

  const handleAddBulkRow = () => {
    let sku = '';
    if (autoGenerateSKUs) {
      const existingSKUs = [
        ...products.map(p => p.sku),
        ...bulkRows.map(r => r.sku)
      ];
      do {
        sku = 'SKU-' + Math.random().toString(36).substr(2, 6).toUpperCase();
      } while (existingSKUs.includes(sku));
    }

    setBulkRows(prev => [
      ...prev,
      {
        tempId: Math.random().toString(36).substr(2, 9),
        name: '',
        sku,
        categoryId: bulkDefaultCategory || categories[0]?.id || '',
        buyingPrice: '',
        price: '',
        stock: '0',
        unit: bulkDefaultUnit || 'Pcs',
        expiryDate: '',
      }
    ]);
  };

  const handleAddFiveBulkRows = () => {
    const existingSKUs = [
      ...products.map(p => p.sku),
      ...bulkRows.map(r => r.sku)
    ];
    const newRows = Array.from({ length: 5 }).map(() => {
      let sku = '';
      if (autoGenerateSKUs) {
        do {
          sku = 'SKU-' + Math.random().toString(36).substr(2, 6).toUpperCase();
        } while (existingSKUs.includes(sku));
        existingSKUs.push(sku);
      }

      return {
        tempId: Math.random().toString(36).substr(2, 9),
        name: '',
        sku,
        categoryId: bulkDefaultCategory || categories[0]?.id || '',
        buyingPrice: '',
        price: '',
        stock: '0',
        unit: bulkDefaultUnit || 'Pcs',
        expiryDate: '',
      };
    });
    setBulkRows(prev => [...prev, ...newRows]);
  };

  const handleClearAllSKUs = () => {
    setBulkRows(prev => prev.map(row => ({ ...row, sku: '' })));
  };

  const handleDeleteBulkRow = (tempId: string) => {
    setBulkRows(prev => prev.filter(r => r.tempId !== tempId));
  };

  const handleClearBulkTable = () => {
    setBulkRows([]);
    setBulkErrors({});
  };

  const handleBulkRowChange = (index: number, field: string, value: any) => {
    setBulkRows(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
    
    // Clear error for this field if it is modified
    if (bulkErrors[index]?.[field]) {
      setBulkErrors(prev => {
        const rowErr = { ...prev[index] };
        delete rowErr[field];
        const next = { ...prev };
        if (Object.keys(rowErr).length === 0) {
          delete next[index];
        } else {
          next[index] = rowErr;
        }
        return next;
      });
    }
  };

  const handleApplyDefaultCategory = () => {
    if (!bulkDefaultCategory) return;
    setBulkRows(prev => prev.map(row => ({ ...row, categoryId: bulkDefaultCategory })));
  };

  const handleApplyDefaultUnit = () => {
    if (!bulkDefaultUnit) return;
    setBulkRows(prev => prev.map(row => ({ ...row, unit: bulkDefaultUnit })));
  };

  const handleSaveBulk = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: Record<number, Record<string, string>> = {};
    const validProductsToSave: Product[] = [];
    
    const existingSKUs = products.map(p => p.sku.toLowerCase().trim());
    const seenSKUsInBatch: string[] = [];

    const activeRows = bulkRows.filter(row => 
      row.name.trim() || row.sku.trim() || row.buyingPrice || row.price || row.stock !== '0'
    );

    if (activeRows.length === 0) {
      showAlert(
        isSw ? 'Hakuna Data' : 'No Data Entered',
        isSw ? 'Tafadhali jaza angalau jina la bidhaa moja.' : 'Please enter at least one product name.'
      );
      return;
    }

    bulkRows.forEach((row, index) => {
      const isRowBlank = !row.name.trim() && !row.sku.trim() && !row.buyingPrice && !row.price && (row.stock === '0' || !row.stock);
      if (isRowBlank) return;

      const rowErrors: Record<string, string> = {};
      const name = row.name.trim();
      const sku = row.sku.trim();
      const buyingPriceNum = parseFloat(row.buyingPrice);
      const priceNum = parseFloat(row.price);
      const stockNum = parseFloat(row.stock);

      if (!name) {
        rowErrors.name = isSw ? 'Jina linahitajika' : 'Name is required';
      }

      if (!sku) {
        rowErrors.sku = isSw ? 'SKU inahitajika' : 'SKU is required';
      } else {
        const skuLower = sku.toLowerCase();
        if (existingSKUs.includes(skuLower)) {
          rowErrors.sku = isSw ? 'SKU tayari ipo' : 'SKU already exists';
        } else if (seenSKUsInBatch.includes(skuLower)) {
          rowErrors.sku = isSw ? 'SKU imerudiwa' : 'Duplicate SKU in batch';
        } else {
          seenSKUsInBatch.push(skuLower);
        }
      }

      if (isNaN(buyingPriceNum) || buyingPriceNum < 0) {
        rowErrors.buyingPrice = isSw ? 'Kiasi sio sahihi' : 'Invalid cost';
      }

      if (isNaN(priceNum) || priceNum < 0) {
        rowErrors.price = isSw ? 'Bei sio sahihi' : 'Invalid price';
      }

      if (isNaN(stockNum) || stockNum < 0) {
        rowErrors.stock = isSw ? 'Kiasi sio sahihi' : 'Invalid stock';
      }

      if (Object.keys(rowErrors).length > 0) {
        errors[index] = rowErrors;
      } else {
        const finalCategory = row.categoryId || categories[0]?.id || '';
        const finalUnit = row.unit || 'Pcs';
        const productData: Product = {
          id: Math.random().toString(36).substr(2, 9),
          name: name,
          sku: sku,
          categoryId: finalCategory,
          buyingPrice: buyingPriceNum,
          price: priceNum,
          stock: stockNum,
          openBalance: stockNum,
          unit: finalUnit,
          trackStock: true,
          imageUrl: `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=random`,
          expiryDate: row.expiryDate || undefined,
          lowStockThreshold: 10,
          expiryAlertThreshold: 30,
          isAvailable: true,
          allowDecimal: false
        };
        validProductsToSave.push(productData);
      }
    });

    if (Object.keys(errors).length > 0) {
      setBulkErrors(errors);
      showAlert(
        isSw ? 'Hitilafu ya Uhakiki' : 'Validation Error',
        isSw 
          ? 'Tafadhali rekebisha hitilafu kwenye jedwali kabla ya kuhifadhi.' 
          : 'Please correct the highlighted errors in the table before saving.'
      );
      return;
    }

    validProductsToSave.forEach(prod => {
      addProduct(prod);
    });

    setIsBulkModalOpen(false);
    showAlert(
      isSw ? 'Ufanisi' : 'Success',
      isSw 
        ? `Bidhaa ${validProductsToSave.length} zimeongezwa kikamilifu kwenye stoo!` 
        : `Successfully added ${validProductsToSave.length} products to inventory!`
    );
  };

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

  // Barcode Modal State
  const [barcodeProduct, setBarcodeProduct] = useState<Product | null>(null);
  const [barcodeFormat, setBarcodeFormat] = useState('CODE128');
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Dynamic Category State
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  // Dynamic Unit State
  const [isAddingUnit, setIsAddingUnit] = useState(false);
  const [newUnitName, setNewUnitName] = useState('');

  // Service Modal State for Car Wash Services
  const [isServiceModalOpen, setIsServiceModalOpen] = useState(false);
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [isAddingServiceCategory, setIsAddingServiceCategory] = useState(false);
  const [newServiceCategoryName, setNewServiceCategoryName] = useState('');
  const [serviceFormData, setServiceFormData] = useState<{
    name: string;
    price: number | '';
    washerCommission: number | '';
    washerCommissionType: 'FIXED' | 'PERCENT';
    categoryId: string;
    description: string;
  }>({
    name: '',
    price: '',
    washerCommission: '',
    washerCommissionType: 'FIXED',
    categoryId: '',
    description: ''
  });

  const openServiceModal = (serviceToEdit?: Product) => {
    setIsAddingServiceCategory(false);
    setNewServiceCategoryName('');
    if (serviceToEdit) {
      setEditingServiceId(serviceToEdit.id);
      setServiceFormData({
        name: serviceToEdit.name,
        price: serviceToEdit.price,
        washerCommission: serviceToEdit.washerCommission !== undefined ? serviceToEdit.washerCommission : '',
        washerCommissionType: serviceToEdit.washerCommissionType || 'FIXED',
        categoryId: serviceToEdit.categoryId || (categories[0]?.id || ''),
        description: serviceToEdit.description || ''
      });
    } else {
      setEditingServiceId(null);
      const defaultCat = categories.find(c => 
        c.name.toLowerCase().includes('huduma') || 
        c.name.toLowerCase().includes('osha') || 
        c.name.toLowerCase().includes('wash') ||
        c.name.toLowerCase().includes('service')
      ) || categories[0];
      setServiceFormData({
        name: '',
        price: '',
        washerCommission: '',
        washerCommissionType: 'FIXED',
        categoryId: defaultCat?.id || '',
        description: ''
      });
    }
    setIsServiceModalOpen(true);
  };

  const handleQuickAddServiceCategory = () => {
    const trimmed = newServiceCategoryName.trim();
    if (!trimmed) return;
    const newId = addCategory(trimmed);
    if (newId) {
      setServiceFormData(prev => ({ ...prev, categoryId: newId }));
    }
    setNewServiceCategoryName('');
    setIsAddingServiceCategory(false);
  };

  const handleSaveService = (e: React.FormEvent) => {
    e.preventDefault();
    if (!serviceFormData.name.trim()) {
      showAlert(isSw ? 'Hitilafu' : 'Error', isSw ? 'Tafadhali ingiza jina la huduma!' : 'Please enter service name!');
      return;
    }
    if (serviceFormData.price === '' || Number(serviceFormData.price) <= 0) {
      showAlert(isSw ? 'Hitilafu' : 'Error', isSw ? 'Tafadhali ingiza bei sahihi ya huduma!' : 'Please enter valid service price!');
      return;
    }

    const priceNum = Number(serviceFormData.price);
    const commNum = serviceFormData.washerCommission === '' ? 0 : Number(serviceFormData.washerCommission);

    if (serviceFormData.washerCommissionType === 'PERCENT' && (commNum < 0 || commNum > 100)) {
      showAlert(isSw ? 'Hitilafu' : 'Error', isSw ? 'Asilimia ya kamisheni lazima iwe kati ya 0 na 100%' : 'Commission percentage must be between 0 and 100%');
      return;
    }

    if (serviceFormData.washerCommissionType === 'FIXED' && commNum > priceNum) {
      showAlert(isSw ? 'Hitilafu' : 'Error', isSw ? 'Kamisheni haiwezi kuzidi bei ya huduma!' : 'Commission cannot exceed the service price!');
      return;
    }

    let finalCategory = serviceFormData.categoryId;
    if (isAddingServiceCategory && newServiceCategoryName.trim()) {
      const createdCatId = addCategory(newServiceCategoryName.trim());
      if (createdCatId) finalCategory = createdCatId;
    } else if (!finalCategory) {
      const defaultCat = categories.find(c => 
        c.name.toLowerCase().includes('huduma') || 
        c.name.toLowerCase().includes('osha') || 
        c.name.toLowerCase().includes('wash')
      );
      if (defaultCat) {
        finalCategory = defaultCat.id;
      } else {
        const createdCatId = addCategory(isSw ? 'Huduma za Kuosha' : 'Wash Services');
        if (createdCatId) finalCategory = createdCatId;
      }
    }

    const serviceProduct: Product = {
      id: editingServiceId || Math.random().toString(36).substr(2, 9),
      name: serviceFormData.name.trim(),
      sku: editingServiceId 
        ? (products.find(p => p.id === editingServiceId)?.sku || 'SRV-' + Math.random().toString(36).substr(2, 6).toUpperCase())
        : ('SRV-' + Math.random().toString(36).substr(2, 6).toUpperCase()),
      categoryId: finalCategory,
      price: priceNum,
      buyingPrice: 0,
      stock: 999999,
      openBalance: 999999,
      unit: isSw ? 'Huduma' : 'Service',
      isService: true,
      washerCommission: commNum,
      washerCommissionType: serviceFormData.washerCommissionType,
      trackStock: false,
      allowDecimal: false,
      description: serviceFormData.description.trim() || undefined,
      imageUrl: `https://ui-avatars.com/api/?name=${encodeURIComponent(serviceFormData.name.trim())}&background=0891b2&color=ffffff`
    };

    if (editingServiceId) {
      updateProduct(serviceProduct);
    } else {
      addProduct(serviceProduct);
    }

    setIsServiceModalOpen(false);
  };

  useEffect(() => {
    if (barcodeProduct && canvasRef.current) {
        try {
            JsBarcode(canvasRef.current, barcodeProduct.sku, {
                format: barcodeFormat,
                lineColor: "#000",
                width: 2,
                height: 100,
                displayValue: true
            });
        } catch (error) {
            console.warn("Barcode generation failed or library missing", error);
        }
    }
  }, [barcodeProduct, barcodeFormat]);

  // Click outside listener for Product Filter Dropdown
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (productFilterRef.current && !productFilterRef.current.contains(event.target as Node)) {
        setIsProductFilterOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Auto-focus search inside product filter
  useEffect(() => {
    if (isProductFilterOpen) {
      setTimeout(() => {
        productFilterSearchInputRef.current?.focus();
      }, 50);
    }
  }, [isProductFilterOpen]);

  // Reset pagination when filters change
  useEffect(() => {
      setCurrentPage(1);
  }, [debouncedSearchTerm, selectedProductId, selectedCategory, selectedSupplier, stockFilter, expiryFilter, itemsPerPage]);

  const uniqueSuppliersList = useMemo(() => {
      const unique = new Set(products.map(p => p.supplier).filter(Boolean));
      return Array.from(unique).sort();
  }, [products]);

  // Selected product object for display badge
  const selectedProductObj = useMemo(() => {
    if (selectedProductId === 'all') return null;
    return products.find(p => p.id === selectedProductId) || null;
  }, [products, selectedProductId]);

  // Products/Services filtered inside the Searchable Filter dropdown
  const dropdownFilteredProducts = useMemo(() => {
    let list = products;
    if (isCarWash) {
      const servicesOnly = products.filter(p => p.isService);
      list = servicesOnly.length > 0 ? servicesOnly : products;
    }
    if (!debouncedProductFilterSearch.trim()) return list;
    const query = debouncedProductFilterSearch.toLowerCase();
    return list.filter(p => {
      const catName = categoriesById.get(p.categoryId) || '';
      return (
        p.name.toLowerCase().includes(query) ||
        (p.genericName && p.genericName.toLowerCase().includes(query)) ||
        p.sku.toLowerCase().includes(query) ||
        catName.toLowerCase().includes(query) ||
        (p.supplier && p.supplier.toLowerCase().includes(query))
      );
    });
  }, [products, debouncedProductFilterSearch, categoriesById, isCarWash]);

  const filteredProducts = useMemo(() => {
    const trimmedSearch = debouncedSearchTerm.trim();
    const loweredSearch = trimmedSearch.toLowerCase();
    const todayMs = Date.now();

    return products.filter(p => {
      // 0. Selected Product Filter
      if (selectedProductId !== 'all' && p.id !== selectedProductId) return false;

      // 2. Category & 3. Supplier (cheap equality checks first)
      if (selectedCategory !== 'all' && p.categoryId !== selectedCategory) return false;
      if (selectedSupplier !== 'all' && p.supplier !== selectedSupplier) return false;

      // 6. Item Type (for Car Wash: services/supplies; for Restaurant: food/drinks)
      if ((settings.businessType as string) === 'CAR_WASH') {
        if (itemTypeFilter === 'services' && !p.isService) return false;
        if (itemTypeFilter === 'supplies' && p.isService) return false;
      }
      if (isRestaurant) {
        const rType = inferRestaurantMenuType(p);
        if (itemTypeFilter === 'food' && rType !== 'FOOD') return false;
        if (itemTypeFilter === 'drinks' && rType !== 'DRINK') return false;
      }

      // 4. Stock Status
      const lowThreshold = p.lowStockThreshold || 10;
      if (stockFilter === 'low' && !(p.stock <= lowThreshold && p.stock > 0)) return false;
      if (stockFilter === 'out' && p.stock !== 0) return false;
      if (stockFilter === 'in' && !(p.stock > lowThreshold)) return false;

      // 1. Search (Name, Generic Name, SKU, Barcode, Supplier)
      if (trimmedSearch) {
        const matchesSearch =
          p.name.toLowerCase().includes(loweredSearch) ||
          (p.genericName && p.genericName.toLowerCase().includes(loweredSearch)) ||
          (p.sku && p.sku.toLowerCase().includes(loweredSearch)) ||
          (p.sku && isBarcodeMatch(trimmedSearch, p.sku)) ||
          (p.supplier && p.supplier.toLowerCase().includes(loweredSearch));
        if (!matchesSearch) return false;
      }

      // 5. Expiry Status
      if (expiryFilter !== 'all') {
        if (!p.expiryDate) {
          return expiryFilter === 'valid';
        }
        const expMs = new Date(p.expiryDate).getTime();
        const days = Math.ceil((expMs - todayMs) / (1000 * 60 * 60 * 24));
        const alertDays = p.expiryAlertThreshold || 30;

        if (expiryFilter === 'expired') return days < 0;
        if (expiryFilter === 'soon') return days >= 0 && days <= alertDays;
        if (expiryFilter === 'valid') return days > alertDays;
      }

      return true;
    });
  }, [products, selectedProductId, debouncedSearchTerm, selectedCategory, selectedSupplier, stockFilter, expiryFilter, itemTypeFilter, settings.businessType]);

  // Calculate Totals based on filtered products
  const inventorySummary = useMemo(() => {
      return filteredProducts.reduce((acc, p) => {
          const track = p.trackStock !== false && !p.isService;
          return {
              totalValue: acc.totalValue + (track ? (p.stock * p.buyingPrice) : 0),
              totalItems: acc.totalItems + (track ? p.stock : 0),
              productCount: acc.productCount + 1
          };
      }, { totalValue: 0, totalItems: 0, productCount: 0 });
  }, [filteredProducts]);

  // Pagination Logic
  const totalPages = itemsPerPage === 'all' ? 1 : Math.ceil(filteredProducts.length / itemsPerPage);
  const startIndex = itemsPerPage === 'all' ? 0 : (currentPage - 1) * itemsPerPage;
  const displayProducts = itemsPerPage === 'all' 
      ? filteredProducts 
      : filteredProducts.slice(startIndex, startIndex + itemsPerPage);

  // Form State
  const [formData, setFormData] = useState<Partial<Product>>({});

  // Batch Form State
  const [newBatchNumber, setNewBatchNumber] = useState('');
  const [newBatchExpiry, setNewBatchExpiry] = useState('');
  const [newBatchStock, setNewBatchStock] = useState<number | ''>('');
  const [editingBatchId, setEditingBatchId] = useState<string | null>(null);

  const handleAddBatch = () => {
      if (!newBatchNumber.trim()) {
          showAlert(isSw ? 'Hitilafu' : 'Error', isSw ? 'Tafadhali ingiza namba ya batch!' : 'Please enter batch number!');
          return;
      }
      if (!newBatchExpiry) {
          showAlert(isSw ? 'Hitilafu' : 'Error', isSw ? 'Tafadhali chagua tarehe ya kuisha muda!' : 'Please select expiry date!');
          return;
      }
      if (newBatchStock === '' || newBatchStock < 0) {
          showAlert(isSw ? 'Hitilafu' : 'Error', isSw ? 'Kiasi cha stoki hakiko sahihi!' : 'Invalid stock amount!');
          return;
      }

      const currentBatches = formData.batches ? [...formData.batches] : [];
      if (editingBatchId) {
          if (currentBatches.some(b => b.id !== editingBatchId && b.batchNumber.toLowerCase() === newBatchNumber.trim().toLowerCase())) {
              showAlert(isSw ? 'Hitilafu' : 'Error', isSw ? 'Batch hii tayari ipo!' : 'This batch number already exists!');
              return;
          }
      } else {
          if (currentBatches.some(b => b.batchNumber.toLowerCase() === newBatchNumber.trim().toLowerCase())) {
              showAlert(isSw ? 'Hitilafu' : 'Error', isSw ? 'Batch hii tayari ipo!' : 'This batch number already exists!');
              return;
          }
      }

      let updatedBatches;
      if (editingBatchId) {
          updatedBatches = currentBatches.map(b => b.id === editingBatchId ? {
              ...b,
              batchNumber: newBatchNumber.trim(),
              expiryDate: newBatchExpiry,
              stock: Number(newBatchStock)
          } : b);
      } else {
          const newBatch = {
              id: Math.random().toString(36).substr(2, 9),
              batchNumber: newBatchNumber.trim(),
              expiryDate: newBatchExpiry,
              stock: Number(newBatchStock)
          };
          updatedBatches = [...currentBatches, newBatch];
      }

      const totalStock = updatedBatches.reduce((acc, b) => acc + b.stock, 0);
      const sortedByExpiry = [...updatedBatches].sort((a, b) => new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime());
      const earliestExpiry = sortedByExpiry[0]?.expiryDate || '';

      setFormData(prev => ({
          ...prev,
          batches: updatedBatches,
          stock: totalStock,
          openBalance: editingProduct ? prev.openBalance : totalStock,
          expiryDate: earliestExpiry || prev.expiryDate
      }));

      setNewBatchNumber('');
      setNewBatchExpiry('');
      setNewBatchStock('');
      setEditingBatchId(null);
  };

  const handleStartEditBatch = (batch: any) => {
      setEditingBatchId(batch.id);
      setNewBatchNumber(batch.batchNumber);
      setNewBatchExpiry(batch.expiryDate);
      setNewBatchStock(batch.stock);
  };

  const handleCancelEditBatch = () => {
      setEditingBatchId(null);
      setNewBatchNumber('');
      setNewBatchExpiry('');
      setNewBatchStock('');
  };

  const handleRemoveBatch = (batchId: string) => {
      const currentBatches = formData.batches ? [...formData.batches] : [];
      const updatedBatches = currentBatches.filter(b => b.id !== batchId);
      const totalStock = updatedBatches.reduce((acc, b) => acc + b.stock, 0);
      const sortedByExpiry = [...updatedBatches].sort((a, b) => new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime());
      const earliestExpiry = sortedByExpiry[0]?.expiryDate || '';

      setFormData(prev => ({
          ...prev,
          batches: updatedBatches,
          stock: totalStock,
          expiryDate: earliestExpiry || ''
      }));

      if (editingBatchId === batchId) {
          setEditingBatchId(null);
          setNewBatchNumber('');
          setNewBatchExpiry('');
          setNewBatchStock('');
      }
  };

  const showScanNotice = (feedback: { type: 'success' | 'info' | 'error'; message: string; productName?: string; sku?: string }) => {
    setScanFeedback(feedback);
    setTimeout(() => {
      setScanFeedback(null);
    }, 4500);
  };

  const openModal = (product?: Product, initialBarcode?: string, presetMenuType?: 'FOOD' | 'DRINK') => {
      setIsAddingCategory(false);
      setNewCategoryName('');
      setIsAddingUnit(false);
      setNewUnitName('');
      
      setNewBatchNumber('');
      setNewBatchExpiry('');
      setNewBatchStock('');
      setEditingBatchId(null);

      if (product) {
          setEditingProduct(product);
          const resolvedMenuType = isRestaurant ? inferRestaurantMenuType(product) : product.menuItemType;
          setShowRestaurantAdvanced(
            Boolean(product.expiryDate || (product.batches && product.batches.length > 0) || product.supplier)
          );
          // Load prices directly as TZS
          setFormData({
              ...product,
              genericName: product.genericName || '',
              posNameDisplay: product.posNameDisplay || 'BOTH',
              menuItemType: resolvedMenuType,
              isAvailable: product.isAvailable !== false,
              trackStock: product.trackStock !== undefined ? product.trackStock : true,
              allowDecimal: product.allowDecimal !== undefined ? product.allowDecimal : false,
              requiresPrescription: product.requiresPrescription !== undefined ? product.requiresPrescription : false,
              isService: product.isService !== undefined ? product.isService : false,
              washerCommission: product.washerCommission !== undefined ? product.washerCommission : undefined,
              washerCommissionType: product.washerCommissionType || 'FIXED',
              batches: product.batches || []
          });
          setBarcodeNotice(null);
      } else {
          setEditingProduct(null);
          const cleanInitialBarcode = initialBarcode ? cleanBarcode(initialBarcode) : '';
          const initialMenuType: 'FOOD' | 'DRINK' = presetMenuType || 'FOOD';
          const restaurantDefaultUnit = initialMenuType === 'DRINK'
            ? (units.find(u => /bottle|chupa|glass|pcs/i.test(u.name))?.name || 'Bottle')
            : (units.find(u => /plate|sahani|portion/i.test(u.name))?.name || 'Plate');
          const restaurantAutoSku = cleanInitialBarcode || (
            (initialMenuType === 'DRINK' ? 'DRK-' : 'FD-') + Math.random().toString(36).substr(2, 6).toUpperCase()
          );
          const restaurantTrackStock = initialMenuType === 'DRINK';

          setShowRestaurantAdvanced(false);
          setFormData({
              name: '',
              genericName: '',
              posNameDisplay: 'BOTH',
              categoryId: isRestaurant ? findRestaurantCategoryId(initialMenuType) : (categories[0]?.id || ''),
              price: 0,
              buyingPrice: 0,
              stock: isRestaurant ? (restaurantTrackStock ? 0 : 999999) : 0,
              openBalance: isRestaurant ? (restaurantTrackStock ? 0 : 999999) : 0,
              sku: isRestaurant ? restaurantAutoSku : cleanInitialBarcode,
              unit: isRestaurant ? restaurantDefaultUnit : 'Pcs',
              lowStockThreshold: isRestaurant ? (restaurantTrackStock ? 10 : 0) : 10,
              expiryAlertThreshold: 30,
              trackStock: isRestaurant ? restaurantTrackStock : true,
              isAvailable: true,
              menuItemType: isRestaurant ? initialMenuType : undefined,
              allowDecimal: false,
              requiresPrescription: false,
              isService: false,
              washerCommission: undefined,
              washerCommissionType: 'FIXED',
              batches: []
          });
          if (cleanInitialBarcode) {
              setBarcodeNotice({
                  type: 'success',
                  text: isSw 
                    ? `✓ Barcode ya kiwandani "${cleanInitialBarcode}" imejazwa kiotomatiki!` 
                    : `✓ Factory barcode "${cleanInitialBarcode}" pre-filled automatically!`
              });
          } else {
              setBarcodeNotice(null);
          }
      }
      setIsModalOpen(true);

      // Auto-focus the product name input when creating a new product with prefilled barcode
      setTimeout(() => {
          if (productNameInputRef.current) {
              productNameInputRef.current.focus();
          }
      }, 150);
  };

  const processInventoryBarcode = (scannedRaw: string): boolean => {
      const code = cleanBarcode(scannedRaw);
      if (!code) return false;

      const product = findProductByBarcode(products, code);

      if (product) {
          playBarcodeBeep('SUCCESS');
          showScanNotice({
              type: 'success',
              productName: product.name,
              sku: product.sku || code,
              message: isSw
                ? `Bidhaa "${product.name}" ipo kwenye Stoo! Stoki: ${product.stock} ${product.unit || 'Pcs'} | Bei: ${formatPrice(product.price)}`
                : `Product "${product.name}" found in stock! Stock: ${product.stock} ${product.unit || 'Pcs'} | Price: ${formatPrice(product.price)}`
          });
          setSelectedProductId(product.id);
          openModal(product);
          return true;
      } else {
          // If code is less than 3 characters (e.g. stray "2" from noisy frame), ignore silently
          if (code.length < 3) {
            return false;
          }

          // Factory barcode not found in inventory -> open Add Product modal with this barcode prefilled!
          playBarcodeBeep('SUCCESS');
          showScanNotice({
              type: 'info',
              sku: code,
              message: isSw
                ? `✓ Barcode ya kiwandani "${code}" imetambuliwa! Inafungua fomu ya kusajili...`
                : `✓ Factory barcode "${code}" detected! Opening product registration form...`
          });
          openModal(undefined, code);
          return true;
      }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
          const term = searchTerm.trim();
          if (!term) return;

          const matched = findProductByBarcode(products, term);
          if (matched) {
              processInventoryBarcode(term);
              setSearchTerm('');
          } else if (filteredProducts.length === 1) {
              openModal(filteredProducts[0]);
              setSearchTerm('');
          } else if (/^\d{4,}$/.test(term)) {
              // Digits scanned / entered as factory barcode
              processInventoryBarcode(term);
              setSearchTerm('');
          }
      }
  };

  // Global hardware barcode scanner capture for USB/Bluetooth handheld scanners in Inventory
  useEffect(() => {
    let keyBuffer = '';
    let lastKeyTime = 0;

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      // Don't intercept if user is typing in other input fields (like notes, category names, etc.)
      const activeEl = document.activeElement;
      const isOtherInput = activeEl && (
        (activeEl.tagName === 'INPUT' && activeEl !== searchInputRef.current && activeEl !== skuInputRef.current) ||
        activeEl.tagName === 'TEXTAREA' ||
        activeEl.tagName === 'SELECT'
      );
      if (isOtherInput) return;
      if (isBulkModalOpen) return;

      const now = Date.now();
      const timeDiff = now - lastKeyTime;
      lastKeyTime = now;

      if (e.key === 'Enter') {
        if (keyBuffer.length >= 3 && timeDiff < 120) {
          e.preventDefault();
          const scannedCode = keyBuffer;
          keyBuffer = '';

          if (isModalOpen) {
              handleBarcodeScanInModal(scannedCode, true);
          } else {
              processInventoryBarcode(scannedCode);
              setSearchTerm('');
          }
        } else {
          keyBuffer = '';
        }
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        // Hardware barcode scanners type very rapidly (< 60ms between characters)
        if (timeDiff > 150) {
          keyBuffer = e.key;
        } else {
          keyBuffer += e.key;
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [products, isModalOpen, isBulkModalOpen, settings.language]);

  const handleBarcodeScanInModal = (rawVal: string, isManualEnter = false) => {
      const cleanCode = cleanBarcode(rawVal);
      setFormData(prev => ({ ...prev, sku: cleanCode }));
      
      if (!cleanCode) {
          setBarcodeNotice(null);
          return;
      }
      
      // Play crisp beep when barcode is recognized
      if (isManualEnter || cleanCode.length >= 3) {
          playBarcodeBeep('SUCCESS');
      }

      // Check if another product already uses this barcode
      const otherProd = products.find(p => p.sku && isBarcodeMatch(cleanCode, p.sku) && p.id !== editingProduct?.id);
      if (otherProd) {
          setBarcodeNotice({
              type: 'warning',
              text: isSw 
                ? `Tahadhari: Barcode hii tayari inatumiwa na "${otherProd.name}"`
                : `Warning: Barcode already assigned to "${otherProd.name}"`
          });
      } else {
          setBarcodeNotice({
              type: 'success',
              text: isSw 
                ? `✓ Barcode ya kiwandani "${cleanCode}" imerekodiwa! Itafungua bidhaa hii POS kiotomatiki.`
                : `✓ Factory barcode "${cleanCode}" captured! Will auto-add in POS.`
          });
      }
  };

  const handleSave = (e: React.FormEvent) => {
      e.preventDefault();
      
      let finalCategoryId = formData.categoryId;
      // Handle dynamic category creation
      if (isAddingCategory && newCategoryName.trim()) {
          const newId = addCategory(newCategoryName);
          if (newId) finalCategoryId = newId;
      }

      let finalUnit = formData.unit || (isRestaurant ? 'Plate' : 'Pcs');
      // Handle dynamic unit creation or newly chosen restaurant preset unit
      if (isAddingUnit && newUnitName.trim()) {
          addUnit(newUnitName);
          finalUnit = newUnitName;
      } else if (finalUnit && !units.some(u => u.name.toLowerCase() === finalUnit.toLowerCase())) {
          addUnit(finalUnit);
      }

      const rawCleanSku = cleanBarcode(formData.sku || '');
      const cleanSku = rawCleanSku || (isRestaurant
        ? ((formData.menuItemType === 'DRINK' ? 'DRK-' : 'FD-') + Math.random().toString(36).substr(2, 6).toUpperCase())
        : '');

      const productData = {
          ...formData,
          genericName: settings.businessType === 'PHARMACY'
              ? (formData.genericName?.trim() || undefined)
              : formData.genericName,
          posNameDisplay: settings.businessType === 'PHARMACY'
              ? (formData.posNameDisplay || 'BOTH')
              : formData.posNameDisplay,
          menuItemType: isRestaurant ? (formData.menuItemType || 'FOOD') : formData.menuItemType,
          isAvailable: formData.isAvailable !== false,
          sku: cleanSku,
          categoryId: finalCategoryId,
          unit: finalUnit,
          isService: !!formData.isService,
          washerCommission: formData.washerCommission,
          washerCommissionType: formData.washerCommissionType || 'FIXED',
          // Save prices directly (no conversion needed as TZS is base)
          price: formData.price || 0,
          buyingPrice: formData.isService ? 0 : (formData.buyingPrice || 0),
          trackStock: formData.isService ? false : (formData.trackStock !== false),
          stock: formData.isService ? 999999 : (formData.trackStock === false ? 999999 : (formData.stock || 0)),
          openBalance: formData.isService ? 999999 : (formData.trackStock === false ? 999999 : (formData.openBalance || 0)),
          id: editingProduct ? editingProduct.id : Math.random().toString(36).substr(2, 9),
          imageUrl: formData.imageUrl || `https://ui-avatars.com/api/?name=${encodeURIComponent(formData.name || 'P')}&background=${isRestaurant ? (formData.menuItemType === 'DRINK' ? '0284c7' : 'ea580c') + '&color=ffffff' : 'random'}`
      } as Product;

      if (editingProduct) {
          updateProduct(productData);
      } else {
          addProduct(productData);
      }
      setIsModalOpen(false);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
          const processed = await processImageFileUpload(file, {
              maxDimension: 800,
              quality: 0.85,
              language: settings.language,
          });
          setFormData(prev => ({ ...prev, imageUrl: processed.dataUrl }));
      } catch (err: any) {
          showAlert(
              settings.language === 'sw' ? 'Kikomo cha Picha' : 'Image Upload Limit',
              err?.message || (settings.language === 'sw' ? 'Imeshindwa kupakia picha.' : 'Failed to process image.')
          );
      }
  };

  const handleSupplierSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
      const selectedId = e.target.value;
      if (selectedId) {
          const supplier = knownSuppliers.find(s => s.id === selectedId);
          if (supplier) {
              setFormData(prev => ({
                  ...prev,
                  supplier: supplier.name,
                  supplierContact: supplier.phone || supplier.email,
                  supplierLocation: supplier.address
              }));
          }
      }
  };

  // Helper to check expiry status
  const getExpiryStatus = (expiryDate?: string, threshold: number = 30) => {
      if (!expiryDate) return 'valid';
      const today = new Date();
      const exp = new Date(expiryDate);
      const diffTime = exp.getTime() - today.getTime();
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
      
      if (diffDays < 0) return 'expired';
      if (diffDays <= threshold) return 'nearing';
      return 'valid';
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
    doc.text("Inventory Report", 14, 45);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(`Generated: ${new Date().toLocaleDateString()}`, 14, 51);

    const tableData = filteredProducts.map(p => {
        const categoryName = categories.find(c => c.id === p.categoryId)?.name || 'N/A';
        return [
            p.name,
            p.sku,
            categoryName,
            p.supplier || '-',
            formatPrice(p.buyingPrice),
            formatPrice(p.price),
            `${p.stock} ${p.unit || ''}`,
            formatPrice(p.stock * p.buyingPrice),
            p.expiryDate ? new Date(p.expiryDate).toLocaleDateString() : '-'
        ];
    });

    autoTable(doc, {
        head: [['Product', 'SKU', 'Category', 'Supplier', 'Cost', 'Price', 'Stock', 'Total Value', 'Expiry']],
        body: tableData,
        startY: 55,
        theme: 'striped',
        headStyles: { fillColor: [41, 128, 185] },
        styles: { fontSize: 8 },
        columnStyles: { 7: { fontStyle: 'bold', halign: 'right' } }
    });
    
    // Add summary
    const finalY = (doc as any).lastAutoTable.finalY + 10;
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.text(`Total Inventory Value: ${formatPrice(inventorySummary.totalValue)}`, 14, finalY);

    doc.save(`inventory_report_${new Date().toISOString().split('T')[0]}.pdf`);
  };

  const handleExportExcel = () => {
     const data = filteredProducts.map(p => {
          const categoryName = categories.find(c => c.id === p.categoryId)?.name || 'N/A';
          return {
              Name: p.name,
              SKU: p.sku,
              Category: categoryName,
              Supplier: p.supplier || '-',
              CostPrice: p.buyingPrice,
              SellingPrice: p.price,
              Stock: p.stock,
              Unit: p.unit || '',
              StockValue: p.stock * p.buyingPrice,
              Expiry: p.expiryDate ? new Date(p.expiryDate).toLocaleDateString() : '-'
          };
     });
     const ws = XLSX.utils.json_to_sheet(data);
     const wb = XLSX.utils.book_new();
     XLSX.utils.book_append_sheet(wb, ws, "Inventory");
     XLSX.writeFile(wb, `inventory_report_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  return (
    <div id="inventory-print-area" className="px-3 sm:px-4 md:px-5 py-4 w-full space-y-4 sm:space-y-6">
      {/* Print-Only Header */}
      <div className="hidden print:block mb-8 text-center border-b border-gray-200 pb-4">
          <div className="flex flex-col items-center">
             {settings.logoUrl && <img src={settings.logoUrl} alt="Logo" className="h-20 object-contain mb-2" />}
             <h1 className="text-3xl font-bold text-gray-900 dark:text-white uppercase tracking-wide">{settings.storeName}</h1>
             <p className="text-gray-600 dark:text-gray-400">{settings.storeAddress}</p>
             <p className="text-gray-600 dark:text-gray-400">{settings.storeEmail}  •  {settings.storePhone}</p>
          </div>
      </div>

      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-end gap-4 no-print">
        <div>
          <h1 className="text-4xl font-bold text-gray-900 dark:text-white tracking-tight">
            {isCarWash
              ? (isSw ? 'Vifaa & Sabuni za Osha' : 'Wash Supplies & Materials')
              : isRestaurant
              ? (isSw ? 'Menyu ya Vyakula & Vinywaji' : 'Menu & Ingredients')
              : t('Inventory')}
          </h1>
          <p className="text-gray-500 dark:text-gray-400 mt-2 text-lg">
            {isCarWash
              ? (isSw ? 'Usimamizi wa sabuni, dawa za matairi, na vifaa vya kuoshea' : 'Manage car wash detergents, tire shine, chemicals, and supplies')
              : isRestaurant
              ? (isSw ? 'Dhibiti vyakula, vinywaji, bei za menyu na upatikanaji jikoni' : 'Manage foods, drinks, menu prices, and kitchen stock')
              : t('Manage stock')}
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
            <button onClick={handlePrint} className="p-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-600 dark:text-gray-300 rounded-full hover:bg-gray-50 dark:hover:bg-slate-700 hover:text-gray-900 dark:hover:text-white shadow-sm transition-colors" title="Print Inventory">
                <Printer className="w-5 h-5" />
            </button>
            <button onClick={handleExportPDF} className="p-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-600 dark:text-gray-300 rounded-full hover:bg-red-50 dark:hover:bg-red-900/30 hover:text-red-600 dark:hover:text-red-400 shadow-sm transition-colors" title="Export PDF">
                <FileText className="w-5 h-5" />
            </button>
            <button onClick={handleExportExcel} className="p-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-600 dark:text-gray-300 rounded-full hover:bg-green-50 dark:hover:bg-green-900/30 hover:text-green-600 dark:hover:text-green-400 shadow-sm transition-colors" title="Export Excel">
                <FileSpreadsheet className="w-5 h-5" />
            </button>
            <button
                onClick={handleDownloadProductTemplate}
                className="ios-btn bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 px-4 py-2.5 rounded-full font-semibold flex items-center space-x-2 shadow-sm transition-colors"
                title={isSw ? 'Pakua template ya Excel kujaza bidhaa' : 'Download Excel template to fill products'}
            >
                <Download className="w-4 h-4" />
                <span>{isSw ? 'Pakua Template' : 'Download Template'}</span>
            </button>
            <button
                onClick={openTemplateImportModal}
                className="ios-btn bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2.5 rounded-full font-semibold flex items-center space-x-2 shadow-lg shadow-indigo-500/20"
                title={isSw ? 'Pakia template iliyojazwa bidhaa' : 'Upload filled product template'}
            >
                <Upload className="w-4 h-4" />
                <span>{isSw ? 'Pakia Template' : 'Upload Template'}</span>
            </button>
            <button 
                onClick={() => {
                    setCameraScanContext('INVENTORY_SEARCH');
                    setIsCameraScannerOpen(true);
                }}
                className="ios-btn bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white px-4 py-2.5 rounded-full font-semibold flex items-center space-x-2 shadow-lg shadow-emerald-500/20"
                title={isSw ? 'Scan barcode kwa kamera ya simu/kifaa' : 'Scan barcode using device camera'}
            >
                <Camera className="w-4 h-4" />
                <span>{isSw ? 'Scan Kamera' : 'Camera Scan'}</span>
            </button>
            {branches.length >= 2 && (
                <button
                    onClick={() => {
                        setTransferInitialProduct(null);
                        setIsTransferModalOpen(true);
                    }}
                    className="ios-btn bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2.5 rounded-full font-semibold flex items-center space-x-2 shadow-lg shadow-indigo-500/20"
                    title={isSw ? 'Hamisha bidhaa kwenda tawi jingine' : 'Transfer items to another branch'}
                >
                    <ArrowRightLeft className="w-4 h-4" />
                    <span>{isSw ? 'Hamisha Tawi' : 'Transfer Branch'}</span>
                </button>
            )}
            <button 
                onClick={openBulkModal}
                className="ios-btn bg-slate-800 hover:bg-slate-700 text-white px-5 py-2.5 rounded-full font-semibold flex items-center space-x-2 shadow-lg shadow-slate-800/20"
            >
                <FileSpreadsheet className="w-5 h-5" />
                <span>{isSw ? 'Weka Nyingi' : 'Bulk Add'}</span>
            </button>
            {isCarWash && (
                <button 
                    onClick={() => openServiceModal()}
                    className="ios-btn bg-gradient-to-r from-cyan-600 to-teal-600 hover:from-cyan-500 hover:to-teal-500 text-white px-5 py-2.5 rounded-full font-semibold flex items-center space-x-2 shadow-lg shadow-cyan-500/25"
                    title={isSw ? 'Ongeza huduma ya kuosha na kamisheni ya muoshaji' : 'Add car wash service and washer commission'}
                >
                    <Sparkles className="w-5 h-5" />
                    <span>{isSw ? '+ Ongeza Huduma' : '+ Add Service'}</span>
                </button>
            )}
            {isRestaurant && (
                <button 
                    onClick={() => openModal(undefined, undefined, 'FOOD')} 
                    className="ios-btn bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white px-5 py-2.5 rounded-full font-semibold flex items-center space-x-2 shadow-lg shadow-orange-500/25"
                >
                    <UtensilsCrossed className="w-5 h-5" />
                    <span>{isSw ? 'Ongeza Chakula / Kinywaji' : 'Add Food / Drink'}</span>
                </button>
            )}
            {!isCarWash && !isRestaurant && <button onClick={() => openModal()} className="ios-btn bg-[#007AFF] hover:bg-blue-600 text-white px-5 py-2.5 rounded-full font-semibold flex items-center space-x-2 shadow-lg shadow-blue-500/20"><Plus className="w-5 h-5" /><span>{t('Add Product')}</span></button>}
        </div>
      </div>

      {/* View Switcher Tabs */}
      <div className="flex bg-gray-100 dark:bg-slate-900/60 p-1.5 rounded-2xl max-w-md border border-gray-200/50 dark:border-slate-800 no-print">
        <button
          onClick={() => setActiveTab('LIST')}
          className={`flex-1 py-2.5 text-sm font-bold rounded-xl transition-all ${
            activeTab === 'LIST'
              ? 'bg-white dark:bg-slate-800 text-[#007AFF] shadow-sm'
              : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
          }`}
        >
          {isRestaurant
            ? (isSw ? 'Vyakula & Vinywaji' : 'Food & Drinks Menu')
            : (isSw ? 'Orodha ya Bidhaa' : 'Product List')}
        </button>
        <button
          onClick={() => setActiveTab('HISTORY')}
          className={`flex-1 py-2.5 text-sm font-bold rounded-xl transition-all ${
            activeTab === 'HISTORY'
              ? 'bg-white dark:bg-slate-800 text-[#007AFF] shadow-sm'
              : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
          }`}
        >
          {isSw ? 'Kumbukumbu za Stoki' : 'Stock Change History'}
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 no-print">
          <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 flex items-center">
              <div className="p-3 bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400 rounded-xl mr-4">
                  <DollarSign className="w-6 h-6" />
              </div>
              <div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 uppercase font-bold tracking-wide">
                    {isRestaurant ? (isSw ? 'Thamani ya Stoki ya Menyu' : 'Tracked Menu & Drink Value') : 'Total Inventory Value'}
                  </p>
                  <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1">{formatPrice(inventorySummary.totalValue)}</p>
              </div>
          </div>
          <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 flex items-center">
              <div className={`p-3 rounded-xl mr-4 ${isRestaurant ? 'bg-orange-50 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400' : 'bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400'}`}>
                  {isRestaurant ? <ChefHat className="w-6 h-6" /> : <Package className="w-6 h-6" />}
              </div>
              <div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 uppercase font-bold tracking-wide">
                    {isCarWash ? 'Total Services' : isRestaurant ? (isSw ? 'Jumla Kwenye Menyu' : 'Total Menu Items') : 'Total Products'}
                  </p>
                  <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1">
                    {inventorySummary.productCount}{' '}
                    {isRestaurant ? (
                      <span className="text-sm font-medium text-gray-400 dark:text-gray-500">
                        ({products.filter(p => inferRestaurantMenuType(p) === 'FOOD').length} {isSw ? 'Vyakula' : 'Food'} • {products.filter(p => inferRestaurantMenuType(p) === 'DRINK').length} {isSw ? 'Vinywaji' : 'Drinks'})
                      </span>
                    ) : !isCarWash && (
                      <span className="text-sm font-medium text-gray-400 dark:text-gray-500">({inventorySummary.totalItems} units)</span>
                    )}
                  </p>
              </div>
          </div>
      </div>

      {/* Real-time Barcode Scanner Feedback Alert in Inventory */}
      {scanFeedback && (
          <div className={`no-print p-4 rounded-2xl border flex items-center justify-between shadow-lg transition-all animate-in slide-in-from-top-2 fade-in duration-300 ${
            scanFeedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700/70 text-emerald-900 dark:text-emerald-200 shadow-emerald-500/10'
              : scanFeedback.type === 'info'
              ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-300 dark:border-blue-700/70 text-blue-900 dark:text-blue-200 shadow-blue-500/10'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-700/70 text-rose-900 dark:text-rose-200 shadow-rose-500/10'
          }`}>
            <div className="flex items-center space-x-3">
              <div className={`p-2 rounded-xl shadow-sm ${
                scanFeedback.type === 'success' ? 'bg-emerald-500 text-white' : 
                scanFeedback.type === 'info' ? 'bg-blue-600 text-white' : 'bg-rose-500 text-white'
              }`}>
                {scanFeedback.type === 'success' ? <CheckCircle2 className="w-5 h-5" /> : 
                 scanFeedback.type === 'info' ? <ScanBarcode className="w-5 h-5" /> : 
                 <AlertCircle className="w-5 h-5" />}
              </div>
              <div>
                <div className="flex items-center space-x-2">
                  {scanFeedback.productName && (
                    <span className="font-bold text-sm md:text-base">{scanFeedback.productName}</span>
                  )}
                  {scanFeedback.sku && (
                    <span className="text-xs font-mono px-2 py-0.5 rounded bg-black/5 dark:bg-white/10 font-bold">
                      {scanFeedback.sku}
                    </span>
                  )}
                </div>
                <p className="text-xs opacity-90">{scanFeedback.message}</p>
              </div>
            </div>
            <button
              onClick={() => setScanFeedback(null)}
              className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
      )}

      {/* Filters */}
      <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] p-4 flex flex-col gap-4 border border-gray-100 dark:border-slate-700 no-print">
        {(settings.businessType as string) === 'CAR_WASH' && (
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-gray-100 dark:border-slate-700/60">
                <div className="flex items-center gap-1.5 p-1 bg-gray-100 dark:bg-slate-700/60 rounded-2xl">
                    <button
                        type="button"
                        onClick={() => setItemTypeFilter('all')}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all ${
                            itemTypeFilter === 'all'
                                ? 'bg-white dark:bg-slate-800 text-gray-900 dark:text-white shadow-sm'
                                : 'text-gray-500 hover:text-gray-900 dark:text-gray-400'
                        }`}
                    >
                        {isSw ? 'Zote' : 'All'} ({products.length})
                    </button>
                    <button
                        type="button"
                        onClick={() => setItemTypeFilter('services')}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                            itemTypeFilter === 'services'
                                ? 'bg-gradient-to-r from-cyan-600 to-teal-600 text-white shadow-sm'
                                : 'text-gray-500 hover:text-gray-900 dark:text-gray-400'
                        }`}
                    >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>{isSw ? 'Huduma za Kuosha' : 'Wash Services'}</span>
                        <span className="px-1.5 py-0.2 text-[10px] rounded-full bg-white/20">
                            {products.filter(p => p.isService).length}
                        </span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setItemTypeFilter('supplies')}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                            itemTypeFilter === 'supplies'
                                ? 'bg-blue-600 text-white shadow-sm'
                                : 'text-gray-500 hover:text-gray-900 dark:text-gray-400'
                        }`}
                    >
                        <Package className="w-3.5 h-3.5" />
                        <span>{isSw ? 'Vifaa & Sabuni' : 'Supplies & Materials'}</span>
                        <span className="px-1.5 py-0.2 text-[10px] rounded-full bg-white/20">
                            {products.filter(p => !p.isService).length}
                        </span>
                    </button>
                </div>
                
                <button
                    type="button"
                    onClick={() => openServiceModal()}
                    className="text-xs font-bold text-cyan-600 dark:text-cyan-400 hover:underline flex items-center gap-1"
                >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{isSw ? '+ Ongeza Huduma Mpya' : '+ Add New Service'}</span>
                </button>
            </div>
        )}
        {isRestaurant && (
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-gray-100 dark:border-slate-700/60">
                <div className="flex items-center gap-1.5 p-1 bg-gray-100 dark:bg-slate-700/60 rounded-2xl">
                    <button
                        type="button"
                        onClick={() => setItemTypeFilter('all')}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all ${
                            itemTypeFilter === 'all'
                                ? 'bg-white dark:bg-slate-800 text-gray-900 dark:text-white shadow-sm'
                                : 'text-gray-500 hover:text-gray-900 dark:text-gray-400'
                        }`}
                    >
                        {isSw ? 'Menyu Yote' : 'All Menu'} ({products.length})
                    </button>
                    <button
                        type="button"
                        onClick={() => setItemTypeFilter('food')}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                            itemTypeFilter === 'food'
                                ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-white shadow-sm'
                                : 'text-gray-500 hover:text-gray-900 dark:text-gray-400'
                        }`}
                    >
                        <UtensilsCrossed className="w-3.5 h-3.5" />
                        <span>{isSw ? 'Vyakula (Food)' : 'Food / Dishes'}</span>
                        <span className="px-1.5 py-0.2 text-[10px] rounded-full bg-white/20">
                            {products.filter(p => inferRestaurantMenuType(p) === 'FOOD').length}
                        </span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setItemTypeFilter('drinks')}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                            itemTypeFilter === 'drinks'
                                ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-sm'
                                : 'text-gray-500 hover:text-gray-900 dark:text-gray-400'
                        }`}
                    >
                        <CupSoda className="w-3.5 h-3.5" />
                        <span>{isSw ? 'Vinywaji (Drinks)' : 'Drinks / Beverages'}</span>
                        <span className="px-1.5 py-0.2 text-[10px] rounded-full bg-white/20">
                            {products.filter(p => inferRestaurantMenuType(p) === 'DRINK').length}
                        </span>
                    </button>
                </div>

                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        onClick={() => openModal(undefined, undefined, 'FOOD')}
                        className="text-xs font-bold text-orange-600 dark:text-orange-400 hover:underline flex items-center gap-1"
                    >
                        <UtensilsCrossed className="w-3.5 h-3.5" />
                        <span>{isSw ? '+ Ongeza Chakula' : '+ Add Food'}</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => openModal(undefined, undefined, 'DRINK')}
                        className="text-xs font-bold text-sky-600 dark:text-sky-400 hover:underline flex items-center gap-1"
                    >
                        <CupSoda className="w-3.5 h-3.5" />
                        <span>{isSw ? '+ Ongeza Kinywaji' : '+ Add Drink'}</span>
                    </button>
                </div>
            </div>
        )}

        <div className="flex flex-col xl:flex-row items-center gap-4">
          <div className="relative flex-1 w-full">
              <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                  {isScannerActive ? <Zap className="h-5 w-5 text-blue-500 animate-pulse" /> : <Search className="h-5 w-5 text-gray-400" />}
              </div>
              <input 
                  ref={searchInputRef}
                  type="text" 
                  placeholder={isSw ? "Tafuta au scan barcode ya kiwandani (bonyeza Enter)..." : "Search or scan factory barcode (press Enter)..."}
                  className={`w-full pl-11 pr-4 py-2.5 rounded-xl text-gray-900 dark:text-white placeholder-gray-500 focus:ring-2 transition-all outline-none ${
                    isScannerActive 
                      ? 'bg-white dark:bg-slate-700 ring-2 ring-blue-500 shadow-sm' 
                      : 'bg-[#E3E3E8] dark:bg-slate-700 focus:bg-white dark:focus:bg-slate-600 focus:ring-[#007AFF]'
                  }`}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
              />
          </div>
          
          <div className="flex flex-wrap items-center gap-3 w-full xl:w-auto">
              {/* Camera Scanner Button for Inventory */}
              <button 
                  onClick={() => {
                      setCameraScanContext('INVENTORY_SEARCH');
                      setIsCameraScannerOpen(true);
                  }}
                  className="flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60"
                  title={isSw ? 'Scan barcode kwa kamera' : 'Scan barcode with camera'}
              >
                  <Camera className="w-4 h-4" />
                  <span>{isSw ? 'Kamera' : 'Camera'}</span>
              </button>
              {/* Scanner Mode Toggle */}
              <button 
                  onClick={() => setIsScannerActive(!isScannerActive)}
                  className={`flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all border ${
                    isScannerActive 
                      ? 'bg-blue-50 dark:bg-blue-900/40 border-blue-200 dark:border-blue-700 text-blue-600 dark:text-blue-300' 
                      : 'bg-gray-50 dark:bg-slate-700 border-gray-200 dark:border-slate-600 text-gray-400'
                  }`}
                  title={isSw ? 'Mashine ya Barcode Iko Tayari' : 'Barcode Scanner Ready'}
              >
                  <ScanBarcode className="w-4 h-4" />
                  <span className="hidden sm:inline">{isSw ? 'Skana Iko Tayari' : 'Scanner Ready'}</span>
                  {isScannerActive && (
                      <span className="flex h-2 w-2 relative">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-500"></span>
                      </span>
                  )}
              </button>
              {/* Searchable Product/Service Filter Dropdown */}
              <div className="relative flex-1 sm:flex-none" ref={productFilterRef}>
                  {selectedProductId === 'all' ? (
                      <button
                          type="button"
                          onClick={() => setIsProductFilterOpen(!isProductFilterOpen)}
                          className={`w-full sm:w-48 appearance-none bg-gray-50 dark:bg-slate-700 border border-gray-100 dark:border-slate-600 ${
                              isCarWash ? 'hover:border-cyan-400 dark:hover:border-cyan-500' : 'hover:border-blue-400 dark:hover:border-blue-500'
                          } text-gray-900 dark:text-white text-sm font-semibold rounded-xl px-3.5 py-2.5 outline-none flex items-center justify-between transition-all cursor-pointer shadow-xs`}
                          title={isSw ? (isCarWash ? 'Chuja kwa huduma' : 'Chuja kwa bidhaa') : (isCarWash ? 'Filter by service' : 'Filter by product')}
                      >
                          <div className="flex items-center space-x-2 truncate">
                              {isCarWash ? (
                                  <Sparkles className="w-4 h-4 text-cyan-500 shrink-0" />
                              ) : isRestaurant ? (
                                  <UtensilsCrossed className="w-4 h-4 text-orange-500 shrink-0" />
                              ) : (
                                  <Package className="w-4 h-4 text-blue-500 shrink-0" />
                              )}
                              <span className="truncate">
                                {isCarWash
                                  ? (isSw ? 'Chuja Huduma' : 'Filter Service')
                                  : isRestaurant
                                  ? (isSw ? 'Chuja Chakula/Kinywaji' : 'Filter Menu Item')
                                  : (isSw ? 'Chuja Bidhaa' : 'Filter Product')}
                              </span>
                          </div>
                          <ChevronDown className={`w-4 h-4 text-gray-400 shrink-0 ml-1 transition-transform ${isProductFilterOpen ? (isCarWash ? 'rotate-180 text-cyan-500' : 'rotate-180 text-blue-500') : ''}`} />
                      </button>
                  ) : (
                      <div className={`w-full sm:w-56 ${
                          isCarWash
                              ? 'bg-cyan-50 dark:bg-cyan-950/40 border-cyan-200 dark:border-cyan-800 text-cyan-900 dark:text-cyan-200'
                              : 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200'
                      } border text-sm font-bold rounded-xl px-3 py-1.5 flex items-center justify-between shadow-xs`}>
                          <button
                              type="button"
                              onClick={() => setIsProductFilterOpen(!isProductFilterOpen)}
                              className="flex items-center space-x-2 truncate flex-1 text-left min-w-0 mr-1"
                              title={selectedProductObj?.name}
                          >
                              {isCarWash || selectedProductObj?.isService ? (
                                  <Sparkles className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0" />
                              ) : (
                                  <Package className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                              )}
                              <span className="truncate">{selectedProductObj?.name || 'Selected'}</span>
                          </button>
                          <button
                              type="button"
                              onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedProductId('all');
                              }}
                              className={`w-5 h-5 rounded-full flex items-center justify-center ${
                                  isCarWash
                                      ? 'text-cyan-600 hover:text-red-600 hover:bg-cyan-100 dark:hover:bg-cyan-900/60'
                                      : 'text-blue-500 hover:text-red-600 hover:bg-blue-100 dark:hover:bg-blue-900/60'
                              } transition-colors shrink-0`}
                              title={isSw ? (isCarWash ? 'Ondoa chujio la huduma' : 'Ondoa chujio la bidhaa') : (isCarWash ? 'Clear service filter' : 'Clear product filter')}
                          >
                              <X className="w-3.5 h-3.5" />
                          </button>
                      </div>
                  )}

                  {/* Popover Menu with internal Product/Service Search */}
                  {isProductFilterOpen && (
                      <div className="absolute left-0 sm:right-auto mt-2 w-80 sm:w-96 bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-gray-200 dark:border-slate-700 z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                          {/* Internal Search bar inside this Filter */}
                          <div className="p-3 border-b border-gray-100 dark:border-slate-700 bg-gray-50/80 dark:bg-slate-800/90">
                              <div className="relative">
                                  <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                  <input
                                      ref={productFilterSearchInputRef}
                                      type="text"
                                      placeholder={isSw ? (isCarWash ? "Tafuta huduma ya osha, bei..." : isRestaurant ? "Tafuta chakula, kinywaji, bei..." : "Tafuta jina, SKU, barcode...") : (isCarWash ? "Search wash service name, price..." : isRestaurant ? "Search food, drink, menu code..." : "Search product name, SKU, barcode...")}
                                      value={productFilterSearch}
                                      onChange={(e) => setProductFilterSearch(e.target.value)}
                                      className={`w-full pl-9 pr-8 py-2 bg-white dark:bg-slate-700 border border-gray-200 dark:border-slate-600 rounded-xl text-xs font-semibold text-gray-900 dark:text-white placeholder-gray-400 focus:ring-2 ${
                                          isCarWash ? 'focus:ring-cyan-500' : 'focus:ring-blue-500'
                                      } outline-none transition-all`}
                                  />
                                  {productFilterSearch && (
                                      <button
                                          type="button"
                                          onClick={() => setProductFilterSearch('')}
                                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                                      >
                                          <X className="w-3.5 h-3.5" />
                                      </button>
                                  )}
                              </div>
                          </div>

                          {/* Product items list */}
                          <div className="max-h-64 overflow-y-auto custom-cart-scrollbar p-1.5 space-y-1">
                              {/* Option: All Products/Services */}
                              <button
                                  type="button"
                                  onClick={() => {
                                      setSelectedProductId('all');
                                      setIsProductFilterOpen(false);
                                  }}
                                  className={`w-full flex items-center justify-between p-2.5 rounded-xl text-left transition-colors text-xs font-bold ${
                                      selectedProductId === 'all'
                                          ? (isCarWash ? 'bg-cyan-50 dark:bg-cyan-900/30 text-cyan-700 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-800' : 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800')
                                          : 'text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700/60 border border-transparent'
                                  }`}
                              >
                                  <div className="flex items-center space-x-2">
                                      <div className="w-7 h-7 rounded-lg bg-gray-100 dark:bg-slate-700 flex items-center justify-center text-gray-500 dark:text-gray-400 shrink-0">
                                          {isCarWash ? <Sparkles className="w-4 h-4 text-cyan-500" /> : isRestaurant ? <UtensilsCrossed className="w-4 h-4 text-orange-500" /> : <Package className="w-4 h-4" />}
                                      </div>
                                      <div>
                                          <p className="font-bold">
                                            {isCarWash
                                              ? (isSw ? 'Huduma Zote (Onyesha zote)' : 'All Services (Show all)')
                                              : isRestaurant
                                              ? (isSw ? 'Vyakula & Vinywaji Vyote' : 'All Food & Drinks (Show all)')
                                              : (isSw ? 'Bidhaa Zote (Onyesha zote)' : 'All Products (Show all)')}
                                          </p>
                                          <p className="text-[10px] text-gray-400 font-medium">
                                              {isCarWash 
                                                  ? `${products.filter(p => p.isService).length || products.length} ${isSw ? 'huduma' : 'services'}` 
                                                  : `${products.length} ${isRestaurant ? (isSw ? 'vitu kwenye menyu' : 'menu items') : (isSw ? 'bidhaa jumla' : 'total items')}`}
                                          </p>
                                      </div>
                                  </div>
                                  {selectedProductId === 'all' && (
                                      <Check className={`w-4 h-4 ${isCarWash ? 'text-cyan-600 dark:text-cyan-400' : 'text-blue-600 dark:text-blue-400'} shrink-0`} />
                                  )}
                              </button>

                              {dropdownFilteredProducts.length === 0 ? (
                                  <div className="p-5 text-center text-xs text-gray-400">
                                      {isCarWash ? (
                                          <Sparkles className="w-7 h-7 mx-auto mb-1 text-gray-300 dark:text-slate-600 opacity-60" />
                                      ) : (
                                          <Package className="w-7 h-7 mx-auto mb-1 text-gray-300 dark:text-slate-600 opacity-60" />
                                      )}
                                      <p className="font-medium">{isCarWash ? (isSw ? 'Hakuna huduma inayolingana' : 'No matching services') : (isSw ? 'Hakuna bidhaa inayolingana' : 'No matching products')}</p>
                                      {productFilterSearch && <p className="text-[10px] text-gray-500 font-mono mt-0.5">"{productFilterSearch}"</p>}
                                  </div>
                              ) : (
                                  dropdownFilteredProducts.map((p) => {
                                      const isSelected = selectedProductId === p.id;
                                      const catName = categories.find(c => c.id === p.categoryId)?.name || '';
                                      const isLowStock = p.stock <= (p.lowStockThreshold || 10) && p.stock > 0;
                                      const isOutStock = p.stock === 0;

                                      return (
                                          <button
                                              key={p.id}
                                              type="button"
                                              onClick={() => {
                                                  setSelectedProductId(p.id);
                                                  setIsProductFilterOpen(false);
                                              }}
                                              className={`w-full flex items-center justify-between p-2 rounded-xl text-left transition-colors ${
                                                  isSelected
                                                      ? (isCarWash ? 'bg-cyan-50 dark:bg-cyan-900/30 border border-cyan-200 dark:border-cyan-800' : 'bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800')
                                                      : 'hover:bg-gray-50 dark:hover:bg-slate-700/60 border border-transparent'
                                              }`}
                                          >
                                              <div className="flex items-center space-x-2.5 min-w-0 mr-2">
                                                  <div className="w-8 h-8 rounded-lg overflow-hidden bg-gray-100 dark:bg-slate-700 shrink-0 flex items-center justify-center border border-gray-200 dark:border-slate-600">
                                                      {p.imageUrl ? (
                                                          <img src={p.imageUrl} alt={p.name} className="w-full h-full object-cover" />
                                                      ) : (
                                                          p.isService ? (
                                                              <Sparkles className="w-4 h-4 text-cyan-500" />
                                                          ) : (
                                                              <Package className="w-4 h-4 text-gray-400" />
                                                          )
                                                      )}
                                                  </div>
                                                  <div className="min-w-0 flex-1">
                                                      <p className="text-xs font-bold text-gray-900 dark:text-white truncate">{p.name}</p>
                                                      <div className="flex items-center space-x-1.5 text-[10px] text-gray-500 dark:text-gray-400 mt-0.5">
                                                          {p.sku && <span className="font-mono">{p.sku}</span>}
                                                          {catName && <span>• {catName}</span>}
                                                          <span>• {formatPrice(p.price)}</span>
                                                      </div>
                                                  </div>
                                              </div>

                                              <div className="flex items-center space-x-1.5 shrink-0">
                                                  {p.isService ? (
                                                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-cyan-50 dark:bg-cyan-950/40 text-cyan-600 dark:text-cyan-400 border border-cyan-200 dark:border-cyan-800">
                                                          {p.washerCommission && p.washerCommission > 0 ? (p.washerCommissionType === 'PERCENT' ? `${p.washerCommission}% kam.` : `${formatPrice(p.washerCommission)} kam.`) : (isSw ? 'Huduma' : 'Service')}
                                                      </span>
                                                  ) : (
                                                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                                          isOutStock
                                                              ? 'bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800'
                                                              : isLowStock
                                                              ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-800'
                                                              : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
                                                      }`}>
                                                          {p.stock} {p.unit || ''}
                                                      </span>
                                                  )}
                                                  {isSelected && (
                                                      <Check className={`w-4 h-4 ${isCarWash ? 'text-cyan-600 dark:text-cyan-400' : 'text-blue-600 dark:text-blue-400'} ml-1`} />
                                                  )}
                                              </div>
                                          </button>
                                      );
                                  })
                              )}
                          </div>

                          {/* Dropdown Footer */}
                          <div className="p-2.5 border-t border-gray-100 dark:border-slate-700 bg-gray-50/60 dark:bg-slate-800 text-[10px] text-gray-500 dark:text-gray-400 flex justify-between items-center px-3">
                              <span>
                                  {isSw 
                                      ? (isCarWash ? `Inaonyesha ${dropdownFilteredProducts.length} kati ya ${(products.some(p => p.isService) ? products.filter(p => p.isService).length : products.length)} huduma` : `Inaonyesha ${dropdownFilteredProducts.length} kati ya ${products.length}`) 
                                      : (isCarWash ? `Showing ${dropdownFilteredProducts.length} of ${(products.some(p => p.isService) ? products.filter(p => p.isService).length : products.length)} services` : `Showing ${dropdownFilteredProducts.length} of ${products.length}`)}
                              </span>
                              {selectedProductId !== 'all' && (
                                  <button
                                      type="button"
                                      onClick={() => {
                                          setSelectedProductId('all');
                                          setIsProductFilterOpen(false);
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

              {/* Pagination Controls in Filter Bar */}
              <div className="relative group flex-1 xl:flex-none">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400"><List className="w-4 h-4" /></div>
                  <select value={itemsPerPage} onChange={(e) => setItemsPerPage(e.target.value === 'all' ? 'all' : Number(e.target.value))} className="w-full xl:w-32 appearance-none bg-gray-50 dark:bg-slate-700 border border-gray-100 dark:border-slate-600 text-gray-900 dark:text-white text-sm font-semibold rounded-xl pl-9 pr-8 py-2.5 outline-none focus:bg-gray-100 dark:focus:bg-slate-600 transition-all cursor-pointer">
                      <option value={10}>10 rows</option>
                      <option value={20}>20 rows</option>
                      <option value={30}>30 rows</option>
                      <option value="all">All rows</option>
                  </select>
                  <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              <div className="flex items-center text-gray-400 px-1"><Filter className="w-4 h-4" /></div>
              
              {/* Category Filter */}
              <div className="relative group flex-1 xl:flex-none">
                  <select 
                      value={selectedCategory} 
                      onChange={(e) => setSelectedCategory(e.target.value)}
                      className="w-full xl:w-40 appearance-none bg-gray-50 dark:bg-slate-700 border border-gray-100 dark:border-slate-600 text-gray-900 dark:text-white text-sm font-semibold rounded-xl px-4 py-2.5 pr-8 outline-none focus:bg-gray-100 dark:focus:bg-slate-600 transition-all cursor-pointer"
                  >
                      <option value="all">{isSw ? 'Makundi Yote' : 'All Categories'}</option>
                      {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              {(settings.businessType as string) !== 'CAR_WASH' && (<>
              {/* Supplier Filter */}
              <div className="relative group flex-1 xl:flex-none">
                  <select 
                      value={selectedSupplier} 
                      onChange={(e) => setSelectedSupplier(e.target.value)}
                      className="w-full xl:w-40 appearance-none bg-gray-50 dark:bg-slate-700 border border-gray-100 dark:border-slate-600 text-gray-900 dark:text-white text-sm font-semibold rounded-xl px-4 py-2.5 pr-8 outline-none focus:bg-gray-100 dark:focus:bg-slate-600 transition-all cursor-pointer"
                  >
                      <option value="all">{isSw ? 'Wasambazaji Wote' : 'All Suppliers'}</option>
                      {uniqueSuppliersList.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                  <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              {/* Stock Filter */}
              <div className="relative group flex-1 xl:flex-none">
                  <select 
                      value={stockFilter} 
                      onChange={(e) => setStockFilter(e.target.value)}
                      className="w-full xl:w-36 appearance-none bg-gray-50 dark:bg-slate-700 border border-gray-100 dark:border-slate-600 text-gray-900 dark:text-white text-sm font-semibold rounded-xl px-4 py-2.5 pr-8 outline-none focus:bg-gray-100 dark:focus:bg-slate-600 transition-all cursor-pointer"
                  >
                      <option value="all">{isSw ? 'Stoki Yote' : 'All Stock'}</option>
                      <option value="low">{isSw ? 'Stoki Chini' : 'Low Stock'}</option>
                      <option value="out">{isSw ? 'Imeisha' : 'Out of Stock'}</option>
                      <option value="in">{isSw ? 'Inapatikana' : 'In Stock'}</option>
                  </select>
                  <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              {/* Expiry Filter */}
              <div className="relative group flex-1 xl:flex-none">
                  <select 
                      value={expiryFilter} 
                      onChange={(e) => setExpiryFilter(e.target.value)}
                      className="w-full xl:w-36 appearance-none bg-gray-50 dark:bg-slate-700 border border-gray-100 dark:border-slate-600 text-gray-900 dark:text-white text-sm font-semibold rounded-xl px-4 py-2.5 pr-8 outline-none focus:bg-gray-100 dark:focus:bg-slate-600 transition-all cursor-pointer"
                  >
                      <option value="all">{isSw ? 'Tarehe Zote' : 'All Dates'}</option>
                      <option value="soon">{isSw ? 'Inakaribia Kuisha' : 'Expiring Soon'}</option>
                      <option value="expired">{isSw ? 'Imeharibika' : 'Expired'}</option>
                      <option value="valid">{isSw ? 'Bado Nzuri' : 'Valid Dates'}</option>
                  </select>
                  <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div></>)}
          </div>
        </div>

        {/* Active Filters Bar */}
        {(selectedProductId !== 'all' || selectedCategory !== 'all' || selectedSupplier !== 'all' || stockFilter !== 'all' || expiryFilter !== 'all' || searchTerm) && (
            <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-gray-100 dark:border-slate-700/80 text-xs">
                <span className="font-bold text-gray-500 dark:text-gray-400">
                    {isSw ? 'Vichujio Vilivyotumika:' : 'Active Filters:'}
                </span>
                {selectedProductId !== 'all' && selectedProductObj && (
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg ${
                        isCarWash || selectedProductObj.isService
                            ? 'bg-cyan-50 dark:bg-cyan-900/40 text-cyan-700 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800'
                            : 'bg-blue-50 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                    } font-bold border`}>
                        {isCarWash || selectedProductObj.isService ? (
                            <Sparkles className="w-3.5 h-3.5 text-cyan-500" />
                        ) : (
                            <Package className="w-3.5 h-3.5 text-blue-500" />
                        )}
                        <span className="max-w-[140px] truncate">{selectedProductObj.name}</span>
                        <button 
                            type="button"
                            onClick={() => setSelectedProductId('all')} 
                            className={`p-0.5 rounded ${
                                isCarWash || selectedProductObj.isService
                                    ? 'hover:text-cyan-900 dark:hover:text-white'
                                    : 'hover:text-blue-900 dark:hover:text-white'
                            }`}
                            title={isSw ? 'Ondoa' : 'Remove'}
                        >
                            <X className="w-3 h-3" />
                        </button>
                    </span>
                )}
                {selectedCategory !== 'all' && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-50 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300 font-bold border border-purple-200 dark:border-purple-800">
                        <span>{categories.find(c => c.id === selectedCategory)?.name || selectedCategory}</span>
                        <button 
                            type="button"
                            onClick={() => setSelectedCategory('all')} 
                            className="hover:text-purple-900 dark:hover:text-white p-0.5 rounded"
                        >
                            <X className="w-3 h-3" />
                        </button>
                    </span>
                )}
                {selectedSupplier !== 'all' && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 font-bold border border-emerald-200 dark:border-emerald-800">
                        <span>{selectedSupplier}</span>
                        <button 
                            type="button"
                            onClick={() => setSelectedSupplier('all')} 
                            className="hover:text-emerald-900 dark:hover:text-white p-0.5 rounded"
                        >
                            <X className="w-3 h-3" />
                        </button>
                    </span>
                )}
                {stockFilter !== 'all' && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 font-bold border border-amber-200 dark:border-amber-800">
                        <span>{stockFilter === 'low' ? (isSw ? 'Stoki Chini' : 'Low Stock') : stockFilter === 'out' ? (isSw ? 'Imeisha' : 'Out of Stock') : (isSw ? 'Inapatikana' : 'In Stock')}</span>
                        <button 
                            type="button"
                            onClick={() => setStockFilter('all')} 
                            className="hover:text-amber-900 dark:hover:text-white p-0.5 rounded"
                        >
                            <X className="w-3 h-3" />
                        </button>
                    </span>
                )}
                {expiryFilter !== 'all' && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-900/40 text-rose-700 dark:text-rose-300 font-bold border border-rose-200 dark:border-rose-800">
                        <span>{expiryFilter === 'soon' ? (isSw ? 'Inakaribia Kuisha' : 'Expiring Soon') : expiryFilter === 'expired' ? (isSw ? 'Imeharibika' : 'Expired') : (isSw ? 'Bado Nzuri' : 'Valid Dates')}</span>
                        <button 
                            type="button"
                            onClick={() => setExpiryFilter('all')} 
                            className="hover:text-rose-900 dark:hover:text-white p-0.5 rounded"
                        >
                            <X className="w-3 h-3" />
                        </button>
                    </span>
                )}
                {searchTerm && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gray-100 dark:bg-slate-700 text-gray-700 dark:text-gray-300 font-bold border border-gray-200 dark:border-slate-600">
                        <span>"{searchTerm}"</span>
                        <button 
                            type="button"
                            onClick={() => setSearchTerm('')} 
                            className="hover:text-gray-900 dark:hover:text-white p-0.5 rounded"
                        >
                            <X className="w-3 h-3" />
                        </button>
                    </span>
                )}
                <button 
                    type="button"
                    onClick={() => {
                        setSelectedProductId('all');
                        setSelectedCategory('all');
                        setSelectedSupplier('all');
                        setStockFilter('all');
                        setExpiryFilter('all');
                        setItemTypeFilter('all');
                        setSearchTerm('');
                        setProductFilterSearch('');
                    }}
                    className="text-red-500 hover:text-red-700 dark:hover:text-red-400 font-bold ml-auto hover:underline cursor-pointer"
                >
                    {isSw ? 'Futa Vichujio Vyote' : 'Reset All Filters'}
                </button>
            </div>
        )}
      </div>

      {/* Table */}
      {activeTab === 'LIST' ? (
        <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] overflow-hidden border border-gray-100 dark:border-slate-700">
          <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                  <thead className="bg-gray-50/80 dark:bg-slate-700/50 text-gray-500 dark:text-gray-400 font-semibold text-xs uppercase tracking-wider border-b border-gray-100 dark:border-slate-700">
                      <tr>
                          <th className="px-3 sm:px-4 xl:px-6 py-3 sm:py-4 pl-4 sm:pl-6 xl:pl-8">
                            {isRestaurant ? (isSw ? 'Chakula / Kinywaji' : 'Food / Drink Item') : t('Product')}
                          </th>
                          <th className="px-3 sm:px-4 xl:px-6 py-3 sm:py-4">{t('Supplier')}</th>
                          <th className="px-3 sm:px-4 xl:px-6 py-3 sm:py-4 text-right">
                            {isRestaurant ? (isSw ? 'Gharama' : 'Prep Cost') : t('Cost')}
                          </th>
                          <th className="px-3 sm:px-4 xl:px-6 py-3 sm:py-4 text-right">
                            {isRestaurant ? (isSw ? 'Bei ya Menyu' : 'Menu Price') : t('Price')}
                          </th>
                          <th className="px-3 sm:px-4 xl:px-6 py-3 sm:py-4 text-center">
                            {isRestaurant ? (isSw ? 'Upatikanaji / Stoki' : 'Kitchen / Stock') : t('Stock')}
                          </th>
                          <th className="px-3 sm:px-4 xl:px-6 py-3 sm:py-4 text-right">Total Value</th>
                          <th className="px-3 sm:px-4 xl:px-6 py-3 sm:py-4 text-center">{t('Expiry')}</th>
                          <th className="px-3 sm:px-4 xl:px-6 py-3 sm:py-4 text-right pr-4 sm:pr-6 xl:pr-8 no-print">{t('Actions')}</th>
                      </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
                      {displayProducts.map(product => {
                          const expiryStatus = getExpiryStatus(product.expiryDate, product.expiryAlertThreshold);
                          const isLowStock = product.trackStock !== false && product.stock <= (product.lowStockThreshold || 10);
                          const totalStockValue = product.trackStock !== false ? (product.stock * product.buyingPrice) : 0;
                          const restaurantType = isRestaurant ? inferRestaurantMenuType(product) : undefined;
  
                          return (
                          <tr key={product.id} className="hover:bg-gray-50/50 dark:hover:bg-slate-700/30 transition-colors group">
                              <td className="px-3 sm:px-4 xl:px-6 py-2.5 sm:py-3.5 pl-4 sm:pl-6 xl:pl-8">
                                  <div className="flex items-center space-x-3 sm:space-x-4">
                                      <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-gray-100 dark:bg-slate-700 overflow-hidden shrink-0 border border-gray-100 dark:border-slate-600">
                                          <img src={product.imageUrl} alt={product.name} className="w-full h-full object-cover" />
                                      </div>
                                      <div>
                                          <div className="flex items-center gap-1.5 flex-wrap">
                                              <p className="font-bold text-gray-900 dark:text-white text-xs sm:text-sm">{product.name}</p>
                                              {product.isService && (
                                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-cyan-100 dark:bg-cyan-900/50 text-cyan-700 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-700">
                                                      <Sparkles className="w-2.5 h-2.5 mr-0.5" />
                                                      {settings.language === 'sw' ? 'Huduma' : 'Service'}
                                                  </span>
                                              )}
                                              {isRestaurant && restaurantType === 'FOOD' && (
                                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-orange-100 dark:bg-orange-900/40 text-orange-700 dark:text-orange-300 border border-orange-200 dark:border-orange-700/60">
                                                      <UtensilsCrossed className="w-2.5 h-2.5 mr-1" />
                                                      {isSw ? 'Chakula' : 'Food'}
                                                  </span>
                                              )}
                                              {isRestaurant && restaurantType === 'DRINK' && (
                                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-700/60">
                                                      <CupSoda className="w-2.5 h-2.5 mr-1" />
                                                      {isSw ? 'Kinywaji' : 'Drink'}
                                                  </span>
                                              )}
                                              {isRestaurant && product.isAvailable === false && (
                                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 dark:bg-rose-900/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-700/60">
                                                      {isSw ? 'Kimeisha Jikoni' : 'Sold Out'}
                                                  </span>
                                              )}
                                          </div>
                                          {settings.businessType === 'PHARMACY' && product.genericName && (
                                              <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                                                  <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                                      Generic: {product.genericName}
                                                  </span>
                                                  <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-300 border border-blue-100 dark:border-blue-800/50">
                                                      {product.posNameDisplay === 'MEDICINE_ONLY'
                                                          ? (isSw ? 'POS: Jina la Dawa' : 'POS: Medicine Only')
                                                          : product.posNameDisplay === 'GENERIC_ONLY'
                                                          ? (isSw ? 'POS: Generic Pekee' : 'POS: Generic Only')
                                                          : (isSw ? 'POS: Yote Mawili' : 'POS: Both Names')}
                                                  </span>
                                              </div>
                                          )}
                                          <div className="flex flex-wrap items-center gap-1 mt-0.5">
                                              <p className="text-[11px] sm:text-xs text-gray-500 dark:text-gray-400 font-mono">{product.sku}</p>
                                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-100 dark:bg-slate-700 text-gray-500 dark:text-gray-400">
                                                  {categories.find(c => c.id === product.categoryId)?.name || 'N/A'}
                                              </span>
                                              {product.washerCommission !== undefined && product.washerCommission > 0 && (
                                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                                      {settings.language === 'sw' ? 'Kamisheni:' : 'Commission:'} {product.washerCommissionType === 'PERCENT' ? `${product.washerCommission}%` : formatPrice(product.washerCommission)}
                                                  </span>
                                              )}
                                              {product.batches && product.batches.length > 0 && (
                                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-600 dark:bg-blue-950/20 dark:text-blue-400 border border-blue-100/30 dark:border-blue-900/30" title={product.batches.map(b => `${b.batchNumber} (${b.stock})`).join(', ')}>
                                                      {product.batches.length} {settings.language === 'sw' ? 'Batches' : 'Batches'}
                                                  </span>
                                              )}
                                          </div>
                                      </div>
                                  </div>
                              </td>
                              <td className="px-3 sm:px-4 xl:px-6 py-2.5 sm:py-3.5">
                                  {product.supplier ? (
                                      <div className="text-xs">
                                          <p className="font-semibold text-gray-900 dark:text-white">{product.supplier}</p>
                                          <div className="text-gray-500 dark:text-gray-400 flex flex-col">
                                              {product.supplierContact && <span className="flex items-center gap-1"><Phone className="w-3 h-3"/> {product.supplierContact}</span>}
                                              {product.supplierLocation && <span className="flex items-center gap-1"><MapPin className="w-3 h-3"/> {product.supplierLocation}</span>}
                                          </div>
                                      </div>
                                  ) : (
                                      <span className="text-xs text-gray-400 italic">No Supplier</span>
                                  )}
                              </td>
                              <td className="px-3 sm:px-4 xl:px-6 py-2.5 sm:py-3.5 text-right text-gray-500 dark:text-gray-400 text-xs sm:text-sm">{formatPrice(product.buyingPrice)}</td>
                              <td className="px-3 sm:px-4 xl:px-6 py-2.5 sm:py-3.5 text-right font-bold text-gray-900 dark:text-white text-xs sm:text-sm">{formatPrice(product.price)}</td>
                              <td className="px-3 sm:px-4 xl:px-6 py-2.5 sm:py-3.5 text-center">
                                  {product.trackStock !== false ? (
                                      <div className="flex flex-col items-center justify-center space-y-1">
                                          <div className={`inline-flex items-center px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg text-[11px] sm:text-xs font-bold ${isLowStock ? 'bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 animate-pulse' : 'bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400'}`}>
                                              {product.stock} {product.unit || 'Units'}
                                          </div>
                                          <div className="text-[10px] text-gray-400 dark:text-gray-500 font-medium flex items-center bg-gray-50 dark:bg-slate-700 px-1.5 py-0.5 rounded border border-gray-100 dark:border-slate-600" title="Opening Balance">
                                              <span className="uppercase tracking-wider mr-1 text-[9px]">Open:</span>
                                              {product.openBalance || 0}
                                          </div>
                                          {isLowStock && <span className="text-[10px] text-red-500 dark:text-red-400 font-bold">Low Stock</span>}
                                      </div>
                                  ) : (
                                      <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-bold bg-[#E4F2FF] text-blue-600 dark:bg-blue-900/30 dark:text-blue-400 border border-blue-100/50 dark:border-blue-900/30">
                                          {settings.language === 'sw' ? 'Kipo Tayari' : 'Always Ready'}
                                      </span>
                                  )}
                              </td>
                              <td className="px-3 sm:px-4 xl:px-6 py-2.5 sm:py-3.5 text-right font-bold text-gray-800 dark:text-slate-200 text-xs sm:text-sm">
                                  {product.trackStock !== false ? formatPrice(totalStockValue) : '-'}
                              </td>
                              <td className="px-3 sm:px-4 xl:px-6 py-2.5 sm:py-3.5 text-center">
                                  {product.expiryDate ? (
                                      <div className={`text-xs font-medium px-2 py-1 rounded-lg inline-block
                                          ${expiryStatus === 'expired' ? 'bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400' : 
                                            expiryStatus === 'nearing' ? 'bg-orange-50 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400' : 'text-gray-500 dark:text-gray-400'}
                                      `}>
                                          {new Date(product.expiryDate).toLocaleDateString()}
                                          {expiryStatus !== 'valid' && <AlertCircle className="w-3 h-3 inline ml-1"/>}
                                      </div>
                                  ) : <span className="text-gray-400">-</span>}
                              </td>
                              <td className="px-3 sm:px-4 xl:px-6 py-2.5 sm:py-3.5 text-right pr-4 sm:pr-6 xl:pr-8 no-print">
                                  <div className="flex items-center justify-end space-x-1.5 sm:space-x-2 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                                      {branches.length >= 2 && (product.trackStock === false || product.stock > 0) && (
                                          <button
                                              onClick={() => {
                                                  setTransferInitialProduct(product);
                                                  setIsTransferModalOpen(true);
                                              }}
                                              className="p-2 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 rounded-full transition-colors"
                                              title={isSw ? 'Hamisha kwenda tawi jingine' : 'Transfer to another branch'}
                                          >
                                              <ArrowRightLeft className="w-4 h-4" />
                                          </button>
                                      )}
                                      <button onClick={() => { setBarcodeProduct(product); setBarcodeFormat('CODE128'); }} className="p-2 hover:bg-gray-100 dark:hover:bg-slate-700 text-gray-600 dark:text-gray-300 rounded-full transition-colors" title="View Barcode"><ScanBarcode className="w-4 h-4" /></button>
                                      <button onClick={() => {
                                          if (product.isService) {
                                              openServiceModal(product);
                                          } else {
                                              openModal(product);
                                          }
                                      }} className="p-2 hover:bg-blue-50 dark:hover:bg-blue-900/30 text-[#007AFF] rounded-full transition-colors" title="Edit"><Edit className="w-4 h-4" /></button>
                                      <button onClick={() => {
                                          const title = settings.language === 'sw' ? 'Futa Bidhaa' : 'Delete Product';
                                          const msg = settings.language === 'sw'
                                              ? `Je, una uhakika unataka kufuta "${product.name}"?`
                                              : `Are you sure you want to delete "${product.name}"?`;
                                          showConfirm(title, msg, () => {
                                              deleteProduct(product.id);
                                          }, settings.language === 'sw' ? 'Okey' : 'Confirm', settings.language === 'sw' ? 'Ghairi' : 'Cancel');
                                      }} className="p-2 hover:bg-red-50 dark:hover:bg-red-900/30 text-red-500 rounded-full transition-colors" title="Delete"><Trash2 className="w-4 h-4" /></button>
                                  </div>
                              </td>
                          </tr>
                          )})}
                      {filteredProducts.length === 0 && (
                          <tr>
                              <td colSpan={8} className="p-12 text-center text-gray-400">
                                  {isRestaurant ? (
                                    <UtensilsCrossed className="w-12 h-12 mx-auto mb-3 text-gray-200 dark:text-slate-700" />
                                  ) : (
                                    <Package className="w-12 h-12 mx-auto mb-3 text-gray-200" />
                                  )}
                                  <p>
                                    {isRestaurant
                                      ? (isSw ? 'Hakuna vyakula au vinywaji vilivyopatikana.' : 'No food or drink items found.')
                                      : 'No products found.'}
                                  </p>
                              </td>
                          </tr>
                      )}
                  </tbody>
              </table>
          </div>
          
          {/* Pagination Footer */}
          {itemsPerPage !== 'all' && filteredProducts.length > 0 && (
              <div className="flex justify-between items-center px-6 py-4 border-t border-gray-100 dark:border-slate-700 bg-gray-50/50 dark:bg-slate-800/50 no-print">
                  <span className="text-xs text-gray-500 dark:text-gray-400 font-medium">
                      Showing {startIndex + 1} to {Math.min(startIndex + itemsPerPage, filteredProducts.length)} of {filteredProducts.length} entries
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
      ) : (
        <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] overflow-hidden border border-gray-100 dark:border-slate-700">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
                <thead className="bg-gray-50/80 dark:bg-slate-700/50 text-gray-500 dark:text-gray-400 font-semibold text-xs uppercase tracking-wider border-b border-gray-100 dark:border-slate-700">
                    <tr>
                        <th className="px-6 py-4 pl-8">{isSw ? 'Bidhaa' : 'Product'}</th>
                        <th className="px-6 py-4">{isSw ? 'Tarehe' : 'Date'}</th>
                        <th className="px-6 py-4 text-center">{isSw ? 'Kiasi cha Awali' : 'Previous Stock'}</th>
                        <th className="px-6 py-4 text-center">{isSw ? 'Mabadiliko' : 'Change'}</th>
                        <th className="px-6 py-4 text-center">{isSw ? 'Idadi Kamili' : 'Final Stock'}</th>
                        <th className="px-6 py-4">{isSw ? 'Mhusika' : 'Adjusted By'}</th>
                        <th className="px-6 py-4 pr-8">{isSw ? 'Maelezo / Sababu' : 'Reason / Notes'}</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-slate-700">
                    {displayAdjustments.length === 0 ? (
                        <tr>
                            <td colSpan={7} className="px-6 py-8 text-center text-gray-400 font-medium">
                                {isSw ? 'Hakuna kumbukumbu za mabadiliko ya stoki zilizopatikana.' : 'No stock adjustment records found.'}
                            </td>
                        </tr>
                    ) : (
                        displayAdjustments.map(adj => {
                            const isIncrease = adj.direction === 'INCREASE' || adj.type === 'RETURNED';
                            return (
                                <tr key={adj.id} className="hover:bg-gray-50/50 dark:hover:bg-slate-700/30 transition-colors">
                                    <td className="px-6 py-4 pl-8">
                                        <div>
                                            <p className="font-bold text-gray-900 dark:text-white">{adj.productName}</p>
                                            <p className="text-xs text-gray-500 dark:text-gray-400 font-mono mt-0.5">{adj.sku}</p>
                                        </div>
                                    </td>
                                    <td className="px-6 py-4 text-gray-700 dark:text-gray-300">
                                        {new Date(adj.date).toLocaleString()}
                                    </td>
                                    <td className="px-6 py-4 text-center font-mono font-semibold text-gray-600 dark:text-gray-400">
                                        {adj.previousStock !== undefined ? adj.previousStock : 'N/A'}
                                    </td>
                                    <td className="px-6 py-4 text-center font-mono">
                                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${
                                            isIncrease 
                                                ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/20 dark:text-emerald-400' 
                                                : 'bg-rose-50 text-rose-600 dark:bg-rose-950/20 dark:text-rose-400'
                                        }`}>
                                            {isIncrease ? '+' : '-'}{adj.quantity}
                                        </span>
                                    </td>
                                    <td className="px-6 py-4 text-center font-mono font-bold text-gray-900 dark:text-white">
                                        {adj.newStock !== undefined ? adj.newStock : 'N/A'}
                                    </td>
                                    <td className="px-6 py-4 text-gray-700 dark:text-gray-300 font-medium">
                                        {adj.adjustedBy}
                                    </td>
                                    <td className="px-6 py-4 pr-8 text-gray-500 dark:text-gray-400 text-xs font-medium">
                                        <span className="text-gray-900 dark:text-white font-bold block mb-0.5">{adj.customReason || adj.type}</span>
                                        {adj.notes ? <span className="opacity-70">{adj.notes}</span> : null}
                                    </td>
                                </tr>
                            );
                        })
                    )}
                </tbody>
            </table>
          </div>

          {/* Pagination for History */}
          {totalHistoryPages > 1 && (
              <div className="p-4 bg-gray-50/50 dark:bg-slate-900/50 border-t border-gray-100 dark:border-slate-700 flex justify-between items-center no-print">
                  <div className="text-xs text-gray-500 dark:text-gray-400 font-medium">
                      {isSw 
                          ? `Inaonyesha kumbukumbu ${startHistoryIndex + 1} hadi ${Math.min(startHistoryIndex + (itemsPerPage as number), filteredAdjustments.length)} kati ya ${filteredAdjustments.length}` 
                          : `Showing records ${startHistoryIndex + 1} to ${Math.min(startHistoryIndex + (itemsPerPage as number), filteredAdjustments.length)} of ${filteredAdjustments.length}`}
                  </div>
                  <div className="flex items-center space-x-2">
                      <button 
                          onClick={() => setCurrentHistoryPage(p => Math.max(1, p - 1))}
                          disabled={currentHistoryPage === 1}
                          className="p-2 rounded-lg hover:bg-white dark:hover:bg-slate-700 disabled:opacity-30 disabled:hover:bg-transparent transition-colors text-gray-600 dark:text-gray-400"
                      >
                          <ChevronLeft className="w-4 h-4" />
                      </button>
                      <span className="text-xs font-bold text-gray-700 dark:text-gray-200 bg-white dark:bg-slate-700 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-slate-600 shadow-sm">
                          Page {currentHistoryPage} of {totalHistoryPages}
                      </span>
                      <button 
                          onClick={() => setCurrentHistoryPage(p => Math.min(totalHistoryPages, p + 1))}
                          disabled={currentHistoryPage === totalHistoryPages}
                          className="p-2 rounded-lg hover:bg-white dark:hover:bg-slate-700 disabled:opacity-30 disabled:hover:bg-transparent transition-colors text-gray-600 dark:text-gray-400"
                      >
                          <ChevronRight className="w-4 h-4" />
                      </button>
                  </div>
              </div>
          )}
        </div>
      )}

      {/* Product / Menu Item Modal */}
      {isModalOpen && (() => {
          const isRestaurantDrink = isRestaurant && formData.menuItemType === 'DRINK';
          const isRestaurantFood = isRestaurant && !isRestaurantDrink;
          return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-md p-4">
              <div className="bg-white dark:bg-slate-900 rounded-[2rem] w-full max-w-4xl shadow-2xl overflow-hidden max-h-[95vh] flex flex-col">
                  <div className={`p-6 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center ${
                    isRestaurant
                      ? (isRestaurantDrink
                          ? 'bg-gradient-to-r from-sky-500/10 via-cyan-500/5 to-transparent dark:from-sky-950/30 dark:via-slate-900'
                          : 'bg-gradient-to-r from-orange-500/10 via-amber-500/5 to-transparent dark:from-orange-950/30 dark:via-slate-900')
                      : 'bg-gray-50/50 dark:bg-slate-800/50'
                  }`}>
                      <div className="flex items-center gap-3">
                        {isRestaurant && (
                          <div className={`w-11 h-11 rounded-2xl flex items-center justify-center text-white shadow-md ${
                            isRestaurantDrink
                              ? 'bg-gradient-to-tr from-sky-500 to-cyan-500 shadow-sky-500/25'
                              : 'bg-gradient-to-tr from-orange-500 to-amber-500 shadow-orange-500/25'
                          }`}>
                            {isRestaurantDrink ? <CupSoda className="w-5 h-5" /> : <UtensilsCrossed className="w-5 h-5" />}
                          </div>
                        )}
                        <div>
                          <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                            {isRestaurant
                              ? (editingProduct
                                  ? (isRestaurantDrink
                                      ? (isSw ? 'Hariri Kinywaji' : 'Edit Drink / Beverage')
                                      : (isSw ? 'Hariri Chakula' : 'Edit Food / Dish'))
                                  : (isRestaurantDrink
                                      ? (isSw ? 'Ongeza Kinywaji Kipya' : 'Add New Drink / Beverage')
                                      : (isSw ? 'Ongeza Chakula Kipya' : 'Add New Food / Dish')))
                              : (editingProduct ? 'Edit Product' : 'New Product')}
                          </h2>
                          {isRestaurant && (
                            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                              {isSw
                                ? 'Chagua kama ni Chakula au Kinywaji, weka bei ya menyu na upatikanaji'
                                : 'Choose Food or Drink, set menu price, and kitchen/bar availability'}
                            </p>
                          )}
                        </div>
                      </div>
                      <button onClick={() => setIsModalOpen(false)} className="w-8 h-8 flex items-center justify-center bg-white dark:bg-slate-800 rounded-full text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white shadow-sm"><X className="w-5 h-5"/></button>
                  </div>
                  
                  <form onSubmit={handleSave} className="p-4 sm:p-8 overflow-y-auto space-y-8">
                      <div className="flex flex-col md:flex-row gap-8">
                          {/* Image Upload Column */}
                          <div className="flex flex-col items-center space-y-4">
                              <div className="w-40 h-40 rounded-3xl bg-gray-100 dark:bg-slate-800 border-2 border-dashed border-gray-300 dark:border-slate-700 flex items-center justify-center relative overflow-hidden group cursor-pointer hover:border-blue-400 transition-colors">
                                  {formData.imageUrl ? (
                                      <img src={formData.imageUrl} alt="Preview" className="w-full h-full object-cover" />
                                  ) : (
                                      <div className="text-center p-4">
                                          {isRestaurant ? (
                                            isRestaurantDrink
                                              ? <CupSoda className="w-10 h-10 mx-auto text-sky-400 dark:text-sky-500 mb-2" />
                                              : <UtensilsCrossed className="w-10 h-10 mx-auto text-orange-400 dark:text-orange-500 mb-2" />
                                          ) : (
                                            <ImageIcon className="w-10 h-10 mx-auto text-gray-300 dark:text-slate-600 mb-2" />
                                          )}
                                          <span className="text-xs text-gray-400 font-medium">
                                            {isRestaurant ? (isSw ? 'Picha ya Menyu' : 'Menu Photo') : 'Upload Image'}
                                          </span>
                                      </div>
                                  )}
                                  <div className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                                      <p className="text-white text-xs font-bold">Change</p>
                                  </div>
                                  <input type="file" className="absolute inset-0 opacity-0 cursor-pointer z-10" accept="image/*" onChange={handleImageUpload} />
                              </div>
                              <div className="text-center">
                                  <p className="text-xs text-gray-400">
                                      {isSw ? 'JPG, PNG, WEBP • Kiwango cha juu 5MB (HD)' : 'JPG, PNG, WEBP • Max 5MB (HD Auto-Compress)'}
                                  </p>
                              </div>
                          </div>

                          {/* Inputs Column */}
                          <div className="flex-1 min-w-0 space-y-6">
                              {/* Restaurant Food vs Drink Selector */}
                              {isRestaurant && (
                                  <div className="p-4 rounded-2xl bg-gray-50 dark:bg-slate-800/70 border border-gray-200/80 dark:border-slate-700 space-y-2.5">
                                      <div className="flex items-center justify-between">
                                          <label className="text-xs font-bold text-gray-700 dark:text-gray-200 uppercase tracking-wider">
                                              {isSw ? 'Aina ya Menyu (Chagua Kwanza)' : 'Menu Item Type (Food or Drink)'}
                                          </label>
                                          <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                                            isRestaurantDrink
                                              ? 'bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300'
                                              : 'bg-orange-100 dark:bg-orange-900/40 text-orange-700 dark:text-orange-300'
                                          }`}>
                                            {isRestaurantDrink ? (isSw ? 'Kinywaji' : 'Drink / Beverage') : (isSw ? 'Chakula' : 'Food / Dish')}
                                          </span>
                                      </div>
                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                          <button
                                              type="button"
                                              onClick={() => {
                                                const foodUnit = restaurantUnitOptions.find(u => /plate|sahani|portion/i.test(u)) || 'Plate';
                                                const foodCatId = findRestaurantCategoryId('FOOD');
                                                setFormData(prev => ({
                                                  ...prev,
                                                  menuItemType: 'FOOD',
                                                  ...(!editingProduct ? {
                                                    categoryId: foodCatId || prev.categoryId,
                                                    unit: foodUnit,
                                                    trackStock: false,
                                                    stock: 999999,
                                                    openBalance: 999999,
                                                    lowStockThreshold: 0,
                                                    sku: prev.sku && prev.sku.startsWith('DRK-')
                                                      ? prev.sku.replace('DRK-', 'FD-')
                                                      : (prev.sku || ('FD-' + Math.random().toString(36).substr(2, 6).toUpperCase()))
                                                  } : {})
                                                }));
                                              }}
                                              className={`p-3.5 rounded-2xl border-2 text-left transition-all flex items-start gap-3 cursor-pointer ${
                                                isRestaurantFood
                                                  ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/30 shadow-sm ring-2 ring-orange-500/20'
                                                  : 'border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 hover:border-orange-300'
                                              }`}
                                          >
                                              <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                                                isRestaurantFood ? 'bg-orange-500 text-white' : 'bg-gray-100 dark:bg-slate-800 text-gray-500'
                                              }`}>
                                                  <UtensilsCrossed className="w-5 h-5" />
                                              </div>
                                              <div>
                                                  <p className={`text-sm font-bold ${isRestaurantFood ? 'text-orange-700 dark:text-orange-300' : 'text-gray-800 dark:text-gray-200'}`}>
                                                      {isSw ? 'Chakula (Food)' : 'Food / Dish'}
                                                  </p>
                                                  <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                                                      {isSw ? 'Wali, Chips, Nyama Choma, Supu, Vitafunwa' : 'Biryani, Grilled Chicken, Soup, Snacks'}
                                                  </p>
                                              </div>
                                          </button>

                                          <button
                                              type="button"
                                              onClick={() => {
                                                const drinkUnit = restaurantUnitOptions.find(u => /bottle|chupa|glass|pcs/i.test(u)) || 'Bottle';
                                                const drinkCatId = findRestaurantCategoryId('DRINK');
                                                setFormData(prev => ({
                                                  ...prev,
                                                  menuItemType: 'DRINK',
                                                  ...(!editingProduct ? {
                                                    categoryId: drinkCatId || prev.categoryId,
                                                    unit: drinkUnit,
                                                    trackStock: true,
                                                    stock: prev.stock === 999999 ? 0 : (prev.stock || 0),
                                                    openBalance: prev.openBalance === 999999 ? 0 : (prev.openBalance || 0),
                                                    lowStockThreshold: prev.lowStockThreshold || 10,
                                                    sku: prev.sku && prev.sku.startsWith('FD-')
                                                      ? prev.sku.replace('FD-', 'DRK-')
                                                      : (prev.sku || ('DRK-' + Math.random().toString(36).substr(2, 6).toUpperCase()))
                                                  } : {})
                                                }));
                                              }}
                                              className={`p-3.5 rounded-2xl border-2 text-left transition-all flex items-start gap-3 cursor-pointer ${
                                                isRestaurantDrink
                                                  ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/30 shadow-sm ring-2 ring-sky-500/20'
                                                  : 'border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 hover:border-sky-300'
                                              }`}
                                          >
                                              <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                                                isRestaurantDrink ? 'bg-sky-500 text-white' : 'bg-gray-100 dark:bg-slate-800 text-gray-500'
                                              }`}>
                                                  <CupSoda className="w-5 h-5" />
                                              </div>
                                              <div>
                                                  <p className={`text-sm font-bold ${isRestaurantDrink ? 'text-sky-700 dark:text-sky-300' : 'text-gray-800 dark:text-gray-200'}`}>
                                                      {isSw ? 'Kinywaji (Drinks)' : 'Drink / Beverage'}
                                                  </p>
                                                  <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                                                      {isSw ? 'Soda, Maji, Juice, Bia, Chai, Kahawa' : 'Soda, Water, Fresh Juice, Beer, Coffee'}
                                                  </p>
                                              </div>
                                          </button>
                                      </div>
                                  </div>
                              )}

                              {/* Basic Info */}
                              <div>
                                  <h3 className="text-sm font-bold text-gray-900 dark:text-white border-b border-gray-100 dark:border-slate-800 pb-2 mb-4">
                                    {isRestaurant
                                      ? (isRestaurantDrink
                                          ? (isSw ? 'Taarifa za Kinywaji' : 'Drink Details')
                                          : (isSw ? 'Taarifa za Chakula' : 'Food / Dish Details'))
                                      : t('Basic Information')}
                                  </h3>
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                      <div className="col-span-1 md:col-span-2">
                                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">
                                              {settings.businessType === 'PHARMACY'
                                                  ? (isSw ? 'Medicine Name / Business Name (Jina la Dawa / Biashara)' : 'Medicine Name / Business Name')
                                                  : isRestaurant
                                                  ? (isRestaurantDrink
                                                      ? (isSw ? 'Jina la Kinywaji (Drink Name)' : 'Drink / Beverage Name')
                                                      : (isSw ? 'Jina la Chakula (Food / Dish Name)' : 'Food / Dish Name'))
                                                  : t('Product Name')}
                                          </label>
                                          <input
                                              ref={productNameInputRef}
                                              type="text"
                                              required
                                              className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white"
                                              value={formData.name || ''}
                                              onChange={e => setFormData({...formData, name: e.target.value})}
                                              placeholder={
                                                  settings.businessType === 'PHARMACY'
                                                      ? (isSw ? 'Mfano: Panadol Extra 500mg' : 'e.g. Panadol Extra 500mg')
                                                      : isRestaurant
                                                      ? (isRestaurantDrink
                                                          ? (isSw ? 'Mfano: Coca Cola 350ml, Fresh Mango Juice, Maji' : 'e.g. Coca Cola 350ml, Fresh Mango Juice')
                                                          : (isSw ? 'Mfano: Wali Nyama, Chips Kuku, Ugali Samaki' : 'e.g. Chicken Biryani, Grilled Tilapia'))
                                                      : 'e.g. Wireless Mouse'
                                              }
                                          />
                                      </div>

                                      {settings.businessType === 'PHARMACY' && (
                                          <>
                                              <div className="col-span-1 md:col-span-2">
                                                  <label className="block text-xs font-bold text-emerald-700 dark:text-emerald-400 uppercase mb-2">
                                                      {isSw ? 'Generic Name (Jina la Generic - Hiari)' : 'Generic Name (Optional)'}
                                                  </label>
                                                  <input
                                                      type="text"
                                                      className="w-full px-4 py-3 bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-800/40 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none text-gray-900 dark:text-white"
                                                      value={formData.genericName || ''}
                                                      onChange={e => setFormData({...formData, genericName: e.target.value})}
                                                      placeholder={isSw ? 'Mfano: Paracetamol + Caffeine 500mg' : 'e.g. Paracetamol + Caffeine 500mg'}
                                                  />
                                              </div>

                                              <div className="col-span-1 md:col-span-2 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 space-y-2.5">
                                                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                                                      <label className="text-xs font-bold text-gray-700 dark:text-gray-200 uppercase">
                                                          {isSw ? 'Mwonekano Kwenye POS Terminal' : 'POS Terminal Display Option'}
                                                      </label>
                                                      <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                                                          {isSw ? 'Chagua jina moja au yote mawili' : 'Choose one name or both'}
                                                      </span>
                                                  </div>

                                                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                                      {[
                                                          {
                                                              value: 'BOTH' as const,
                                                              titleSw: 'Yote Mawili',
                                                              titleEn: 'Both Names',
                                                              descSw: 'Medicine + Generic',
                                                              descEn: 'Medicine + Generic'
                                                          },
                                                          {
                                                              value: 'MEDICINE_ONLY' as const,
                                                              titleSw: 'Jina Moja (Medicine)',
                                                              titleEn: 'Medicine Name Only',
                                                              descSw: 'Jina la dawa / biashara pekee',
                                                              descEn: 'Brand / business name only'
                                                          },
                                                          {
                                                              value: 'GENERIC_ONLY' as const,
                                                              titleSw: 'Jina Moja (Generic)',
                                                              titleEn: 'Generic Name Only',
                                                              descSw: 'Jina la generic pekee',
                                                              descEn: 'Generic name only'
                                                          }
                                                      ].map(opt => {
                                                          const selected = (formData.posNameDisplay || 'BOTH') === opt.value;
                                                          return (
                                                              <button
                                                                  key={opt.value}
                                                                  type="button"
                                                                  onClick={() => setFormData(prev => ({ ...prev, posNameDisplay: opt.value }))}
                                                                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                                                                      selected
                                                                          ? 'border-[#007AFF] bg-blue-50 dark:bg-blue-950/40 ring-2 ring-[#007AFF]/20'
                                                                          : 'border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 hover:border-gray-300'
                                                                  }`}
                                                              >
                                                                  <div className="flex items-center justify-between gap-1">
                                                                      <span className={`text-xs font-bold ${selected ? 'text-[#007AFF] dark:text-blue-300' : 'text-gray-800 dark:text-gray-200'}`}>
                                                                          {isSw ? opt.titleSw : opt.titleEn}
                                                                      </span>
                                                                      <span className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center shrink-0 ${selected ? 'border-[#007AFF] bg-[#007AFF]' : 'border-gray-300 dark:border-slate-600'}`}>
                                                                          {selected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                                                                      </span>
                                                                  </div>
                                                                  <p className="text-[10px] text-gray-500 dark:text-gray-400 mt-0.5">
                                                                      {isSw ? opt.descSw : opt.descEn}
                                                                  </p>
                                                              </button>
                                                          );
                                                      })}
                                                  </div>

                                                  {/* Compact Live POS Preview */}
                                                  <div className="flex items-center gap-2 pt-1 text-[11px] text-gray-500 dark:text-gray-400">
                                                      <span className="font-bold uppercase tracking-wider text-[10px] shrink-0">
                                                          {isSw ? 'Mfano POS:' : 'POS Preview:'}
                                                      </span>
                                                      <span className="font-semibold text-gray-900 dark:text-white truncate">
                                                          {(() => {
                                                              const med = formData.name?.trim() || 'Panadol Extra 500mg';
                                                              const gen = formData.genericName?.trim() || 'Paracetamol 500mg';
                                                              const mode = formData.posNameDisplay || 'BOTH';
                                                              if (mode === 'GENERIC_ONLY') return formData.genericName?.trim() ? gen : med;
                                                              if (mode === 'MEDICINE_ONLY') return med;
                                                              return `${med} (${gen})`;
                                                          })()}
                                                      </span>
                                                  </div>
                                              </div>
                                          </>
                                      )}
                                      
                                      <div className="min-w-0">
                                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">
                                              {isRestaurant
                                                ? (isSw ? 'Kodi ya Menyu / Barcode (Hiari)' : 'Menu Code / Barcode')
                                                : (isSw ? 'Barcode ya Kiwandani / SKU' : 'Factory Barcode / SKU')}
                                          </label>
                                          <div className="flex items-stretch gap-2">
                                              <input 
                                                  ref={skuInputRef}
                                                  type="text" 
                                                  required={!isRestaurant}
                                                  className="min-w-0 flex-1 px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none font-mono text-gray-900 dark:text-white" 
                                                  value={formData.sku || ''} 
                                                  onChange={e => handleBarcodeScanInModal(e.target.value)} 
                                                  onKeyDown={e => {
                                                      if (e.key === 'Enter') {
                                                          e.preventDefault();
                                                          handleBarcodeScanInModal(formData.sku || '', true);
                                                          if (!formData.name) {
                                                              productNameInputRef.current?.focus();
                                                          }
                                                      }
                                                  }}
                                                  placeholder={
                                                    isRestaurant
                                                      ? (isSw ? 'Mfano: FD-01 au scan chupa ya kinywaji' : 'e.g. FD-01 or scan bottle barcode')
                                                      : (isSw ? "Scan au chapa barcode ya kiwandani" : "Scan or type factory barcode")
                                                  } 
                                              />
                                              <button 
                                                   type="button"
                                                   onClick={() => {
                                                       setCameraScanContext('MODAL_SKU');
                                                       setIsCameraScannerOpen(true);
                                                   }}
                                                   className="shrink-0 min-w-[44px] min-h-[44px] px-3.5 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-700 rounded-xl text-emerald-700 dark:text-emerald-300 flex items-center justify-center space-x-1 transition-all touch-manipulation cursor-pointer"
                                                   title={isSw ? "Scan barcode ya bidhaa kwa kamera ya simu" : "Scan product barcode with phone camera"}
                                               >
                                                   <Camera className="w-4 h-4" />
                                                   <span className="text-xs font-bold hidden sm:inline">{isSw ? 'Kamera' : 'Camera'}</span>
                                               </button>
                                               <button 
                                                  type="button"
                                                  onClick={() => { const prefix = isRestaurant ? (isRestaurantDrink ? 'DRK-' : 'FD-') : 'SKU-'; const gen = prefix + Math.random().toString(36).substr(2, 6).toUpperCase(); handleBarcodeScanInModal(gen, true); }} 
                                                  className="shrink-0 min-w-[44px] min-h-[44px] px-3.5 bg-gray-100 dark:bg-slate-700 hover:bg-gray-200 dark:hover:bg-slate-600 active:scale-95 rounded-xl text-gray-600 dark:text-gray-300 flex items-center justify-center transition-all touch-manipulation cursor-pointer relative z-10"
                                                  title={isSw ? "Tengeneza Barcode Mpya" : "Generate Barcode"}
                                                  aria-label={isSw ? "Tengeneza Barcode Mpya" : "Generate Barcode"}
                                              >
                                                  <ScanBarcode className="w-5 h-5" />
                                              </button>
                                          </div>
                                          {barcodeNotice ? (
                                              <div className={`mt-2 px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center space-x-1.5 animate-in fade-in duration-200 ${
                                                  barcodeNotice.type === 'success' 
                                                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/40' 
                                                      : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/40'
                                              }`}>
                                                  {barcodeNotice.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
                                                  <span>{barcodeNotice.text}</span>
                                              </div>
                                          ) : (
                                              <p className="text-[10px] text-gray-500 dark:text-gray-400 mt-1 font-normal">
                                                  {isRestaurant
                                                      ? (isSw ? 'Kwa vinywaji vya chupa unaweza kuscan barcode; vyakula vinapewa kodi otomatiki.' : 'Scan bottle barcodes for drinks or use auto-generated menu code for dishes.')
                                                      : (isSw 
                                                          ? "Bofya hapa kisha scan barcode ya kiwandani kwa mashine yako ya barcode." 
                                                          : "Click here and scan the factory barcode with your scanner.")}
                                              </p>
                                          )}
                                      </div>

                                      <div className="min-w-0">
                                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">
                                            {isRestaurant ? (isSw ? 'Kundi la Menyu' : 'Menu Category') : t('Category')}
                                          </label>
                                          <div className="flex items-stretch gap-2">
                                              {!isAddingCategory ? (
                                                  <select 
                                                    className="min-w-0 flex-1 px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none appearance-none text-gray-900 dark:text-white" 
                                                    value={formData.categoryId || ''} 
                                                    onChange={e => setFormData({...formData, categoryId: e.target.value})}
                                                  >
                                                      {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                                  </select>
                                              ) : (
                                                  <input 
                                                    type="text" 
                                                    className="min-w-0 flex-1 px-4 py-3 bg-white dark:bg-slate-800 border-2 border-blue-100 dark:border-blue-900 rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-blue-700 dark:text-blue-300" 
                                                    placeholder={isRestaurant ? (isSw ? 'Mfano: Vyakula vya Asili / Vinywaji Baridi' : 'e.g. Main Dishes / Cold Drinks') : "Enter new category name"} 
                                                    value={newCategoryName} 
                                                    onChange={e => setNewCategoryName(e.target.value)} 
                                                    autoFocus
                                                  />
                                              )}
                                              <button 
                                                type="button" 
                                                onClick={() => setIsAddingCategory(!isAddingCategory)} 
                                                className={`shrink-0 min-w-[44px] min-h-[44px] px-3.5 rounded-xl transition-colors flex items-center justify-center touch-manipulation cursor-pointer ${isAddingCategory ? 'bg-red-100 text-red-500 hover:bg-red-200' : 'bg-blue-100 text-blue-600 hover:bg-blue-200'}`}
                                                title={isAddingCategory ? 'Cancel' : 'Add Category'}
                                              >
                                                  {isAddingCategory ? <X className="w-5 h-5"/> : <Plus className="w-5 h-5"/>}
                                              </button>
                                          </div>
                                      </div>
                                  </div>
                              </div>

                              {/* Pricing & Stock */}
                              <div>
                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-gray-100 dark:border-slate-800 pb-2 mb-4 mt-6 gap-2">
                                      <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                                        {isRestaurant
                                          ? (isSw ? 'Bei ya Menyu & Upatikanaji Jikoni' : 'Menu Pricing & Kitchen Availability')
                                          : t('Inventory & Pricing')}
                                      </h3>
                                      <div className="flex flex-wrap gap-2">
                                          {/* Restaurant Kitchen/Bar Availability Toggle */}
                                          {isRestaurant && (
                                              <label className={`flex items-center space-x-2 px-3 py-1.5 rounded-xl border cursor-pointer ${
                                                formData.isAvailable !== false
                                                  ? 'border-emerald-200 dark:border-emerald-800/50 bg-emerald-50/70 dark:bg-emerald-950/30'
                                                  : 'border-rose-200 dark:border-rose-800/50 bg-rose-50/70 dark:bg-rose-950/30'
                                              }`}>
                                                  <input
                                                      type="checkbox"
                                                      className="w-4.5 h-4.5 text-emerald-600 rounded border-gray-300 focus:ring-emerald-500 cursor-pointer"
                                                      checked={formData.isAvailable !== false}
                                                      onChange={e => setFormData(p => ({ ...p, isAvailable: e.target.checked }))}
                                                  />
                                                  <span className={`text-[11px] font-bold uppercase tracking-wider ${
                                                    formData.isAvailable !== false
                                                      ? 'text-emerald-700 dark:text-emerald-300'
                                                      : 'text-rose-700 dark:text-rose-300'
                                                  }`}>
                                                      {formData.isAvailable !== false
                                                        ? (isSw ? 'Kipo (Kinapatikana POS)' : 'Available on Menu')
                                                        : (isSw ? 'Kimeisha (Sold Out)' : 'Marked Sold Out')}
                                                  </span>
                                              </label>
                                          )}

                                          {/* Allow Decimal Toggle */}
                                          <label className="flex items-center space-x-2 px-3 py-1.5 rounded-xl border border-emerald-100 dark:border-emerald-900/30 bg-emerald-50/50 dark:bg-emerald-950/20 cursor-pointer">
                                              <input 
                                                  type="checkbox" 
                                                  className="w-4.5 h-4.5 text-emerald-600 rounded border-gray-300 focus:ring-emerald-500 cursor-pointer"
                                                  checked={formData.allowDecimal || false} 
                                                  onChange={e => setFormData(p => ({ ...p, allowDecimal: e.target.checked }))} 
                                              />
                                              <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider">
                                                  {isRestaurant
                                                    ? (isSw ? 'Nusu / Sehemu (Decimal)' : 'Half / Fractional Qty')
                                                    : (settings.language === 'sw' ? 'Mizani / Kumiminika (Decimal)' : 'Weighable / Bulk (Decimal)')}
                                              </span>
                                          </label>

                                          {/* Prescription Toggle (Pharmacy Only) */}
                                          {settings.businessType === 'PHARMACY' && (
                                              <label className="flex items-center space-x-2 px-3 py-1.5 rounded-xl border border-rose-100 dark:border-rose-900/30 bg-rose-50/50 dark:bg-rose-950/20 cursor-pointer animate-in fade-in zoom-in-95 animate-duration-200">
                                                  <input 
                                                      type="checkbox" 
                                                      className="w-4.5 h-4.5 text-rose-600 rounded border-gray-300 focus:ring-rose-500 cursor-pointer"
                                                      checked={formData.requiresPrescription || false} 
                                                      onChange={e => setFormData(p => ({ ...p, requiresPrescription: e.target.checked }))} 
                                                  />
                                                  <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300 uppercase tracking-wider">
                                                      {settings.language === 'sw' ? 'Inahitaji Cheti (Prescription)' : 'Requires Prescription'}
                                                  </span>
                                              </label>
                                          )}

                                          {/* Track Stock Toggle */}
                                          <label className="flex items-center space-x-2.5 cursor-pointer bg-blue-50/50 dark:bg-blue-950/20 px-3 py-1.5 rounded-xl border border-blue-100/50 dark:border-blue-900/30">
                                              <input 
                                                  type="checkbox" 
                                                  className="w-4.5 h-4.5 text-[#007AFF] rounded border-gray-300 focus:ring-[#007AFF] cursor-pointer"
                                                  checked={formData.trackStock !== false} 
                                                  onChange={e => {
                                                      const checked = e.target.checked;
                                                      setFormData(prev => ({
                                                          ...prev, 
                                                          trackStock: checked,
                                                          // If unchecked, set default stock/low alert to safe placeholder quantities
                                                          stock: checked ? (prev.stock === 999999 ? 0 : prev.stock) : 999999,
                                                          openBalance: checked ? (prev.openBalance === 999999 ? 0 : prev.openBalance) : 999999,
                                                          lowStockThreshold: checked ? prev.lowStockThreshold : 0
                                                      }));
                                                  }} 
                                              />
                                              <span className="text-[11px] font-bold text-blue-700 dark:text-blue-300 uppercase tracking-wider">
                                                  {isRestaurant
                                                    ? (isSw ? 'Hesabu Idadi / Stoki' : 'Count Stock Qty')
                                                    : (settings.language === 'sw' ? 'Fuatilia Stoki' : 'Track Stock Level')}
                                              </span>
                                          </label>

                                          {/* Car Wash Service Toggle */}
                                          {(settings.businessType as string) === 'CAR_WASH' && (
                                              <label className="flex items-center space-x-2 px-3 py-1.5 rounded-xl border border-cyan-100 dark:border-cyan-900/30 bg-cyan-50/50 dark:bg-cyan-950/20 cursor-pointer">
                                                  <input 
                                                      type="checkbox" 
                                                      className="w-4.5 h-4.5 text-cyan-600 rounded border-gray-300 focus:ring-cyan-500 cursor-pointer"
                                                      checked={formData.isService || false} 
                                                      onChange={e => {
                                                          const checked = e.target.checked;
                                                          setFormData(p => ({
                                                              ...p,
                                                              isService: checked,
                                                              trackStock: checked ? false : p.trackStock,
                                                              stock: checked ? 999999 : (p.stock === 999999 ? 0 : p.stock),
                                                              buyingPrice: checked ? 0 : p.buyingPrice,
                                                          }));
                                                      }} 
                                                  />
                                                  <span className="text-[11px] font-bold text-cyan-700 dark:text-cyan-300 uppercase tracking-wider">
                                                      {settings.language === 'sw' ? 'Huduma ya Osha (Service)' : 'Wash Service'}
                                                  </span>
                                              </label>
                                          )}
                                      </div>
                                  </div>

                                  {/* Washer Commission config inside main modal */}
                                  {(settings.businessType as string) === 'CAR_WASH' && (
                                      <div className="mb-4 p-4 bg-cyan-50/60 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-800 rounded-2xl space-y-3">
                                          <div className="flex items-center justify-between">
                                              <label className="text-xs font-bold text-cyan-900 dark:text-cyan-200 uppercase tracking-wider flex items-center gap-1.5">
                                                  <Sparkles className="w-4 h-4 text-cyan-600" />
                                                  {settings.language === 'sw' ? 'Kamisheni ya Muoshaji (Washer Commission)' : 'Washer Commission'}
                                              </label>
                                              <div className="flex items-center gap-1 bg-white dark:bg-slate-800 p-0.5 rounded-lg border border-cyan-200 dark:border-cyan-800 text-xs">
                                                  <button
                                                      type="button"
                                                      onClick={() => setFormData(p => ({ ...p, washerCommissionType: 'FIXED' }))}
                                                      className={`px-2.5 py-1 rounded-md font-bold transition-all ${
                                                          (formData.washerCommissionType || 'FIXED') === 'FIXED'
                                                              ? 'bg-cyan-600 text-white'
                                                              : 'text-gray-600 dark:text-gray-300 hover:text-gray-900'
                                                      }`}
                                                  >
                                                      TZS
                                                  </button>
                                                  <button
                                                      type="button"
                                                      onClick={() => setFormData(p => ({ ...p, washerCommissionType: 'PERCENT' }))}
                                                      className={`px-2.5 py-1 rounded-md font-bold transition-all ${
                                                          formData.washerCommissionType === 'PERCENT'
                                                              ? 'bg-cyan-600 text-white'
                                                              : 'text-gray-600 dark:text-gray-300 hover:text-gray-900'
                                                      }`}
                                                  >
                                                      %
                                                  </button>
                                              </div>
                                          </div>
                                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                                              <input
                                                  type="number"
                                                  min="0"
                                                  placeholder={
                                                      formData.washerCommissionType === 'PERCENT'
                                                          ? (settings.language === 'sw' ? 'Asilimia (mfano: 25%)' : 'Percentage (e.g. 25%)')
                                                          : (settings.language === 'sw' ? 'Kiasi cha TZS (mfano: 3000)' : 'Amount in TZS (e.g. 3000)')
                                                  }
                                                  className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-800 border border-cyan-200 dark:border-cyan-800 rounded-xl text-sm font-semibold text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-cyan-500 font-mono"
                                                  value={formData.washerCommission !== undefined ? formData.washerCommission : ''}
                                                  onChange={e => setFormData(p => ({ ...p, washerCommission: e.target.value === '' ? undefined : parseFloat(e.target.value) }))}
                                              />
                                              <div className="text-xs text-cyan-800 dark:text-cyan-300">
                                                  {formData.washerCommission && formData.price ? (
                                                      <span>
                                                          {settings.language === 'sw' ? 'Muoshaji atapata:' : 'Washer receives:'}{' '}
                                                          <strong className="font-mono">
                                                              {formData.washerCommissionType === 'PERCENT'
                                                                  ? formatPrice(((formData.price || 0) * (formData.washerCommission || 0)) / 100)
                                                                  : formatPrice(formData.washerCommission || 0)}
                                                          </strong>
                                                      </span>
                                                  ) : (
                                                      <span className="text-gray-400">
                                                          {settings.language === 'sw' ? 'Weka kamisheni ya muoshaji kwa kila gari' : 'Set commission per wash service'}
                                                      </span>
                                                  )}
                                              </div>
                                          </div>
                                      </div>
                                  )}
                                  {isRestaurant && formData.trackStock === false && (
                                      <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-800/40 text-xs font-medium text-amber-800 dark:text-amber-300 flex items-center gap-2">
                                          <ChefHat className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                                          <span>
                                            {isSw
                                              ? 'Inaandaliwa jikoni kwa oda — itaonekana Kipo Tayari kwenye POS hadi uweke Kimeisha kwenye Kitchen.'
                                              : 'Prepared to order — shown as Always Ready on POS until marked Sold Out in Kitchen.'}
                                          </span>
                                      </div>
                                  )}

                                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                                      <div>
                                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">
                                            {isRestaurant
                                              ? (isSw ? 'Gharama ya Maandalizi' : 'Prep / Buying Cost')
                                              : t('Buying Price')}
                                          </label>
                                          <div className="relative">
                                              <input type="number" min="0" required={!isRestaurant} className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white" value={formData.buyingPrice || ''} placeholder={isRestaurant ? '0' : undefined} onChange={e => setFormData({...formData, buyingPrice: e.target.value === '' ? 0 : parseFloat(e.target.value)})} />
                                          </div>
                                      </div>
                                      <div>
                                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">
                                            {isRestaurant
                                              ? (isSw ? 'Bei ya Kuuza (Menyu)' : 'Menu Selling Price')
                                              : t('Selling Price')}
                                          </label>
                                          <div className="relative">
                                              <input type="number" min="0" required className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white" value={formData.price || ''} onChange={e => setFormData({...formData, price: parseFloat(e.target.value)})} />
                                          </div>
                                      </div>
                                      <div>
                                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">
                                            {isRestaurant ? (isSw ? 'Kipimo (Sahani/Chupa)' : 'Serving Unit') : t('Unit')}
                                          </label>
                                          <div className="flex space-x-1">
                                              {!isAddingUnit ? (
                                                  <select className="w-full px-2 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none appearance-none text-gray-900 dark:text-white" value={formData.unit || (isRestaurant ? 'Plate' : 'Pcs')} onChange={e => setFormData({...formData, unit: e.target.value})}>
                                                      {restaurantUnitOptions.map(uName => <option key={uName} value={uName}>{uName}</option>)}
                                                  </select>
                                              ) : (
                                                  <input 
                                                    type="text" 
                                                    className="w-full px-2 py-3 bg-white dark:bg-slate-800 border-2 border-blue-100 dark:border-blue-900 rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-blue-700 dark:text-blue-300" 
                                                    placeholder="Unit Name" 
                                                    value={newUnitName} 
                                                    onChange={e => setNewUnitName(e.target.value)} 
                                                    autoFocus
                                                  />
                                              )}
                                              <button 
                                                type="button" 
                                                onClick={() => setIsAddingUnit(!isAddingUnit)} 
                                                className={`px-2 rounded-xl transition-colors flex items-center justify-center ${isAddingUnit ? 'bg-red-100 text-red-500 hover:bg-red-200' : 'bg-blue-100 text-blue-600 hover:bg-blue-200'}`}
                                                title={isAddingUnit ? 'Cancel' : 'Add Unit'}
                                              >
                                                  {isAddingUnit ? <X className="w-4 h-4"/> : <Plus className="w-4 h-4"/>}
                                              </button>
                                          </div>
                                      </div>
                                      <div className={formData.trackStock === false ? 'opacity-40 pointer-events-none' : ''}>
                                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2 text-red-500 dark:text-red-400">{t('Low Stock Alert')}</label>
                                          <input type="number" min="0" disabled={formData.trackStock === false} className="w-full px-4 py-3 bg-red-50 dark:bg-red-900/10 border-none rounded-xl focus:ring-2 focus:ring-red-500 outline-none text-red-900 dark:text-red-100 font-medium" placeholder="10" value={formData.trackStock !== false ? (formData.lowStockThreshold || '') : ''} onChange={e => setFormData({...formData, lowStockThreshold: parseInt(e.target.value)})} />
                                      </div>
                                      
                                      <div className={formData.trackStock === false ? 'opacity-40 pointer-events-none' : ''}>
                                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">
                                            {isRestaurant ? (isSw ? 'Idadi ya Awali' : 'Initial Qty') : t('Opening Stock')}
                                          </label>
                                          <input type="number" min="0" disabled={formData.trackStock === false} className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white" placeholder="0" value={formData.trackStock !== false ? (formData.openBalance || '') : ''} onChange={e => setFormData({...formData, openBalance: parseInt(e.target.value), stock: (editingProduct ? formData.stock : parseInt(e.target.value))})} />
                                      </div>
                                      <div className={formData.trackStock === false ? 'opacity-40 pointer-events-none' : ''}>
                                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">
                                            {isRestaurant ? (isSw ? 'Idadi Iliyopo' : 'Available Qty') : t('Running Stock')}
                                          </label>
                                          <input type="number" min="0" required={formData.trackStock !== false} disabled={formData.trackStock === false} className="w-full px-4 py-3 bg-gray-100 dark:bg-slate-700 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none font-bold text-gray-900 dark:text-white" value={formData.trackStock !== false ? (formData.stock || '') : ''} onChange={e => setFormData({...formData, stock: parseInt(e.target.value)})} />
                                      </div>
                                  </div>
                              </div>

                              {isRestaurant && (
                                  <div className="pt-2">
                                      <button
                                          type="button"
                                          onClick={() => setShowRestaurantAdvanced(prev => !prev)}
                                          className="w-full flex items-center justify-between px-4 py-2.5 rounded-xl bg-gray-50 dark:bg-slate-800/60 border border-gray-200/70 dark:border-slate-700 text-xs font-bold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                      >
                                          <span>
                                            {isSw
                                              ? 'Chaguo la Ziada: Tarehe ya Kuisha, Batch & Msambazaji'
                                              : 'Optional: Expiry Dates, Batches & Supplier Details'}
                                          </span>
                                          <ChevronDown className={`w-4 h-4 transition-transform ${showRestaurantAdvanced ? 'rotate-180' : ''}`} />
                                      </button>
                                  </div>
                              )}

                              {(!isRestaurant || showRestaurantAdvanced) && (<>

                              {/* Dates */}
                              <div>
                                  <h3 className="text-sm font-bold text-gray-900 dark:text-white border-b border-gray-100 dark:border-slate-800 pb-2 mb-4 mt-6">{t('Dates & Expiry')}</h3>
                                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                      <div>
                                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">{t('Manufacturing Date')}</label>
                                          <input type="date" className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white" value={formData.manufacturingDate || ''} onChange={e => setFormData({...formData, manufacturingDate: e.target.value})} />
                                      </div>
                                      <div>
                                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">{t('Expiry Date')}</label>
                                          <input type="date" className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white" value={formData.expiryDate || ''} onChange={e => setFormData({...formData, expiryDate: e.target.value})} />
                                      </div>
                                      <div>
                                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2 text-orange-500 dark:text-orange-400">Alert Days Before</label>
                                          <div className="relative">
                                              <input type="number" min="1" className="w-full px-4 py-3 bg-orange-50 dark:bg-orange-900/10 border-none rounded-xl focus:ring-2 focus:ring-orange-500 outline-none text-orange-900 dark:text-orange-100 font-medium pl-10" placeholder="30" value={formData.expiryAlertThreshold || ''} onChange={e => setFormData({...formData, expiryAlertThreshold: parseInt(e.target.value)})} />
                                              <AlertTriangle className="w-4 h-4 text-orange-400 absolute left-3 top-3.5" />
                                          </div>
                                      </div>
                                  </div>
                              </div>

                              {/* Batch Module */}
                              <div className="border-t border-gray-100 dark:border-slate-800 pt-6 mt-6">
                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-gray-100 dark:border-slate-800 pb-2 mb-4 gap-2">
                                      <div>
                                          <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                                              {settings.language === 'sw' ? 'Usimamizi wa Batch (Batch Module)' : 'Batch Management Module'}
                                          </h3>
                                          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                                              {settings.language === 'sw' ? 'Sajili kundi (batch) tofauti za dawa hii (FEFO inafanya kazi automatically)' : 'Add and manage multiple batches for this product (FEFO system is active)'}
                                          </p>
                                      </div>
                                      <span className="text-[10px] bg-emerald-50 text-emerald-600 dark:bg-emerald-950/20 dark:text-emerald-400 px-2.5 py-1 rounded-full font-bold uppercase tracking-wider self-start sm:self-auto">
                                          FEFO Enabled
                                      </span>
                                  </div>

                                  {/* Add Batch Inline Form */}
                                  <div className="bg-gray-50 dark:bg-slate-850 p-4 rounded-2xl mb-4 border border-gray-100 dark:border-slate-800">
                                      <h4 className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase mb-3">
                                          {editingBatchId 
                                              ? (settings.language === 'sw' ? 'Rekebisha Batch' : 'Edit Batch') 
                                              : (settings.language === 'sw' ? 'Sajili Batch Mpya' : 'Register New Batch')}
                                      </h4>
                                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                                          <div>
                                              <label className="block text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase mb-1.5">{settings.language === 'sw' ? 'Namba ya Batch' : 'Batch Number'}</label>
                                              <input 
                                                  type="text" 
                                                  placeholder="e.g. B-102" 
                                                  className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-750 rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-sm text-gray-900 dark:text-white font-mono"
                                                  value={newBatchNumber}
                                                  onChange={e => setNewBatchNumber(e.target.value)}
                                              />
                                          </div>
                                          <div>
                                              <label className="block text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase mb-1.5">{settings.language === 'sw' ? 'Tarehe ya Kuisha' : 'Expiry Date'}</label>
                                              <input 
                                                  type="date" 
                                                  className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-750 rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-sm text-gray-900 dark:text-white"
                                                  value={newBatchExpiry}
                                                  onChange={e => setNewBatchExpiry(e.target.value)}
                                              />
                                          </div>
                                          <div className="flex gap-2 items-end">
                                              <div className="flex-1">
                                                  <label className="block text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase mb-1.5">{settings.language === 'sw' ? 'Kiasi cha Stoki' : 'Stock Quantity'}</label>
                                                  <input 
                                                      type="number" 
                                                      min="0"
                                                      placeholder="0" 
                                                      className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-750 rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-sm text-gray-900 dark:text-white font-semibold font-mono"
                                                      value={newBatchStock}
                                                      onChange={e => setNewBatchStock(e.target.value === '' ? '' : parseInt(e.target.value))}
                                                  />
                                              </div>
                                              <div className="flex gap-1.5">
                                                  <button 
                                                      type="button"
                                                      onClick={handleAddBatch}
                                                      className={`h-[38px] px-3 text-white rounded-xl font-bold text-xs flex items-center justify-center space-x-1 transition-colors shadow-sm ${
                                                          editingBatchId 
                                                              ? 'bg-emerald-600 hover:bg-emerald-550' 
                                                              : 'bg-[#007AFF] hover:bg-blue-600'
                                                      }`}
                                                  >
                                                      {editingBatchId ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                                                      <span>
                                                          {editingBatchId 
                                                              ? (settings.language === 'sw' ? 'Hifadhi' : 'Save') 
                                                              : (settings.language === 'sw' ? 'Weka' : 'Add')}
                                                      </span>
                                                  </button>
                                                  {editingBatchId && (
                                                      <button 
                                                          type="button"
                                                          onClick={handleCancelEditBatch}
                                                          className="h-[38px] px-3 bg-gray-200 dark:bg-slate-750 hover:bg-gray-300 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-300 rounded-xl font-bold text-xs flex items-center justify-center space-x-1 transition-colors shadow-sm"
                                                      >
                                                          <X className="w-4 h-4" />
                                                          <span>{settings.language === 'sw' ? 'Ghairi' : 'Cancel'}</span>
                                                      </button>
                                                  )}
                                              </div>
                                          </div>
                                      </div>
                                  </div>

                                  {/* Batches List */}
                                  <div className="space-y-2">
                                      {(!formData.batches || formData.batches.length === 0) ? (
                                          <div className="text-center py-6 border border-dashed border-gray-200 dark:border-slate-800 rounded-2xl text-xs text-gray-400 dark:text-gray-550">
                                              {settings.language === 'sw' ? 'Hakuna batch zilizosajiliwa bado. Sajili batch hapo juu.' : 'No batches registered yet. Register batch above.'}
                                          </div>
                                      ) : (
                                          <div className="overflow-hidden border border-gray-100 dark:border-slate-800 rounded-2xl">
                                              <table className="w-full text-left border-collapse text-xs">
                                                  <thead>
                                                      <tr className="bg-gray-50 dark:bg-slate-800/50 text-gray-400 dark:text-gray-500 uppercase text-[10px] font-bold border-b border-gray-100 dark:border-slate-800">
                                                          <th className="p-3 pl-4">{settings.language === 'sw' ? 'Namba ya Batch' : 'Batch Number'}</th>
                                                          <th className="p-3">{settings.language === 'sw' ? 'Tarehe ya Kuisha' : 'Expiry Date'}</th>
                                                          <th className="p-3">{settings.language === 'sw' ? 'Hali' : 'Status'}</th>
                                                          <th className="p-3 text-right">{settings.language === 'sw' ? 'Stoki' : 'Stock'}</th>
                                                          <th className="p-3 pr-4 text-center w-20"></th>
                                                      </tr>
                                                  </thead>
                                                  <tbody className="divide-y divide-gray-100 dark:divide-slate-800 font-medium">
                                                      {formData.batches.map((b) => {
                                                          const today = new Date();
                                                          const exp = new Date(b.expiryDate);
                                                          const diffDays = Math.ceil((exp.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
                                                          
                                                          let statusBadge = null;
                                                          if (diffDays < 0) {
                                                              statusBadge = <span className="bg-red-50 text-red-600 dark:bg-red-950/20 dark:text-red-400 px-2 py-0.5 rounded-full font-bold text-[10px]">{settings.language === 'sw' ? 'Muda Umeisha' : 'Expired'}</span>;
                                                          } else if (diffDays <= (formData.expiryAlertThreshold || 30)) {
                                                              statusBadge = <span className="bg-orange-50 text-orange-600 dark:bg-orange-950/20 dark:text-orange-400 px-2 py-0.5 rounded-full font-bold text-[10px]">{settings.language === 'sw' ? 'Inakaribia Kuisha' : 'Expiring Soon'}</span>;
                                                          } else {
                                                              statusBadge = <span className="bg-emerald-50 text-emerald-600 dark:bg-emerald-950/20 dark:text-emerald-400 px-2 py-0.5 rounded-full font-bold text-[10px]">{settings.language === 'sw' ? 'Salama' : 'Good'}</span>;
                                                          }

                                                          return (
                                                              <tr key={b.id} className="hover:bg-gray-50/50 dark:hover:bg-slate-800/30 text-gray-700 dark:text-gray-300">
                                                                  <td className="p-3 pl-4 font-mono font-bold text-gray-900 dark:text-white">{b.batchNumber}</td>
                                                                  <td className="p-3">{new Date(b.expiryDate).toLocaleDateString()}</td>
                                                                  <td className="p-3">{statusBadge}</td>
                                                                  <td className="p-3 text-right font-bold font-mono text-gray-900 dark:text-white">{b.stock}</td>
                                                                  <td className="p-3 pr-4 text-center">
                                                                      <div className="flex items-center justify-center space-x-1">
                                                                          <button 
                                                                              type="button"
                                                                              onClick={() => handleStartEditBatch(b)}
                                                                              className="text-gray-400 hover:text-blue-500 dark:text-gray-500 dark:hover:text-blue-400 transition-colors p-1 rounded-lg"
                                                                              title={settings.language === 'sw' ? 'Hariri Batch' : 'Edit Batch'}
                                                                          >
                                                                              <Edit className="w-4 h-4" />
                                                                          </button>
                                                                          <button 
                                                                              type="button"
                                                                              onClick={() => handleRemoveBatch(b.id)}
                                                                              className="text-gray-400 hover:text-red-500 dark:text-gray-500 dark:hover:text-red-400 transition-colors p-1 rounded-lg"
                                                                              title={settings.language === 'sw' ? 'Futa Batch' : 'Delete Batch'}
                                                                          >
                                                                              <Trash2 className="w-4 h-4" />
                                                                          </button>
                                                                      </div>
                                                                  </td>
                                                              </tr>
                                                          );
                                                      })}
                                                  </tbody>
                                              </table>
                                          </div>
                                      )}
                                  </div>
                              </div>

                              {/* Supplier Info */}
                              <div>
                                  <h3 className="text-sm font-bold text-gray-900 dark:text-white border-b border-gray-100 dark:border-slate-800 pb-2 mb-4 mt-6">{t('Supplier Details')}</h3>
                                  
                                  <div className="mb-4">
                                      <label className="block text-xs font-bold text-blue-600 dark:text-blue-400 uppercase mb-2">Auto-fill from Supplier List</label>
                                      <select 
                                          className="w-full px-4 py-2 bg-blue-50 dark:bg-blue-900/20 border border-blue-100 dark:border-blue-800 rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-sm text-gray-900 dark:text-white"
                                          onChange={handleSupplierSelect}
                                          defaultValue=""
                                      >
                                          <option value="">-- Select Known Supplier --</option>
                                          {knownSuppliers.map(s => (
                                              <option key={s.id} value={s.id}>{s.name}</option>
                                          ))}
                                      </select>
                                  </div>

                                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                      <div className="md:col-span-1">
                                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">{t('Supplier')}</label>
                                          <div className="relative">
                                              <Truck className="w-4 h-4 text-gray-400 absolute left-3 top-3.5" />
                                              <input type="text" className="w-full px-4 py-3 pl-10 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white" placeholder="e.g. Acme Corp" value={formData.supplier || ''} onChange={e => setFormData({...formData, supplier: e.target.value})} />
                                          </div>
                                      </div>
                                      <div className="md:col-span-1">
                                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">{t('Phone Number')}</label>
                                          <div className="relative">
                                              <Phone className="w-4 h-4 text-gray-400 absolute left-3 top-3.5" />
                                              <input type="tel" className="w-full px-4 py-3 pl-10 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white" placeholder="+1 234 567" value={formData.supplierContact || ''} onChange={e => setFormData({...formData, supplierContact: e.target.value})} />
                                          </div>
                                      </div>
                                      <div className="md:col-span-1">
                                          <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">Location / Address</label>
                                          <div className="relative">
                                              <MapPin className="w-4 h-4 text-gray-400 absolute left-3 top-3.5" />
                                              <input type="text" className="w-full px-4 py-3 pl-10 bg-gray-50 dark:bg-slate-800 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none text-gray-900 dark:text-white" placeholder="City, Country" value={formData.supplierLocation || ''} onChange={e => setFormData({...formData, supplierLocation: e.target.value})} />
                                          </div>
                                      </div>
                                  </div>
                              </div>
                              </>)}
                          </div>
                      </div>

                      <div className="flex justify-end pt-6 border-t border-gray-100 dark:border-slate-800">
                          <button type="button" onClick={() => setIsModalOpen(false)} className="px-6 py-3 text-gray-600 dark:text-gray-400 font-bold hover:bg-gray-50 dark:hover:bg-slate-800 rounded-xl mr-2">{t('Cancel')}</button>
                          <button
                            type="submit"
                            className={`px-8 py-3 text-white font-bold rounded-xl shadow-lg ${
                              isRestaurant
                                ? (isRestaurantDrink
                                    ? 'bg-gradient-to-r from-sky-500 to-cyan-500 hover:from-sky-600 hover:to-cyan-600 shadow-sky-500/30'
                                    : 'bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 shadow-orange-500/30')
                                : 'bg-[#007AFF] hover:bg-blue-600 shadow-blue-500/30'
                            }`}
                          >
                            {isRestaurant
                              ? (editingProduct
                                  ? (isSw ? 'Hifadhi Mabadiliko' : 'Save Menu Changes')
                                  : (isRestaurantDrink
                                      ? (isSw ? 'Hifadhi Kinywaji' : 'Save Drink')
                                      : (isSw ? 'Hifadhi Chakula' : 'Save Food / Dish')))
                              : (editingProduct ? t('Save Changes') : t('Create Product'))}
                          </button>
                      </div>
                  </form>
              </div>
          </div>
          );
      })()}

      {/* Barcode Modal */}
      {barcodeProduct && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4">
              <div className="bg-white dark:bg-slate-900 rounded-[2rem] p-8 shadow-2xl flex flex-col items-center max-w-sm w-full">
                  <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">{barcodeProduct.name}</h3>
                  <p className="text-gray-500 dark:text-gray-400 mb-6 font-mono">{barcodeProduct.sku}</p>
                  
                  <div className="bg-white p-4 border border-gray-200 rounded-xl mb-6">
                      <canvas ref={canvasRef} className="max-w-full"></canvas>
                      {!canvasRef.current && <div className="text-center font-mono font-bold text-2xl tracking-[0.5em]">{barcodeProduct.sku}</div>}
                  </div>

                  <div className="flex space-x-3 w-full">
                      <button onClick={() => setBarcodeProduct(null)} className="flex-1 py-3 text-gray-600 dark:text-gray-400 font-bold bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 rounded-xl">Close</button>
                      <button onClick={() => window.print()} className="flex-1 py-3 bg-black dark:bg-white text-white dark:text-gray-900 font-bold rounded-xl flex items-center justify-center space-x-2"><Printer className="w-4 h-4" /><span>{t('Print')}</span></button>
                  </div>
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

      {/* Bulk Product entry modal */}
      {isBulkModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-md p-4 animate-fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-[2rem] w-full max-w-6xl shadow-2xl overflow-hidden max-h-[95vh] flex flex-col">
            <div className="p-6 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center bg-gray-50/50 dark:bg-slate-800/50">
              <div>
                <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                  {isSw ? 'Ingiza Bidhaa Nyingi kwa Mara Moja' : 'Mass Product Entry'}
                </h2>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  {isSw 
                    ? 'Jaza jedwali hapa chini ili kuongeza bidhaa nyingi kwa haraka zaidi' 
                    : 'Fill out the table below to add multiple products quickly in a single batch'}
                </p>
              </div>
              <button 
                onClick={() => setIsBulkModalOpen(false)} 
                className="w-8 h-8 flex items-center justify-center bg-white dark:bg-slate-800 rounded-full text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white shadow-sm"
              >
                <X className="w-5 h-5"/>
              </button>
            </div>
            
            {/* Quick Bulk Settings & Actions Bar */}
            <div className="p-6 bg-blue-50/30 dark:bg-slate-800/30 border-b border-gray-100 dark:border-slate-800/50 grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
              <div>
                <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">
                  {isSw ? 'Kundi la Default (Zote)' : 'Default Category (Batch)'}
                </label>
                <div className="flex gap-2">
                  <select 
                    className="flex-1 px-3 py-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-950 dark:text-white focus:outline-none"
                    value={bulkDefaultCategory}
                    onChange={e => setBulkDefaultCategory(e.target.value)}
                  >
                    {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  <button 
                    type="button"
                    onClick={handleApplyDefaultCategory}
                    className="px-3 py-2 bg-blue-50 dark:bg-blue-900/30 text-[#007AFF] text-xs font-bold rounded-xl hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors"
                  >
                    {isSw ? 'Weka' : 'Apply'}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase mb-2">
                  {isSw ? 'Kipimo cha Default (Zote)' : 'Default Unit (Batch)'}
                </label>
                <div className="flex gap-2">
                  <select 
                    className="flex-1 px-3 py-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-xs text-gray-950 dark:text-white focus:outline-none"
                    value={bulkDefaultUnit}
                    onChange={e => setBulkDefaultUnit(e.target.value)}
                  >
                    {units.map(u => <option key={u.id} value={u.name}>{u.name}</option>)}
                  </select>
                  <button 
                    type="button"
                    onClick={handleApplyDefaultUnit}
                    className="px-3 py-2 bg-blue-50 dark:bg-blue-900/30 text-[#007AFF] text-xs font-bold rounded-xl hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors"
                  >
                    {isSw ? 'Weka' : 'Apply'}
                  </button>
                </div>
              </div>

              <div className="md:col-span-2 flex flex-wrap gap-2 justify-end">
                <button 
                  type="button"
                  onClick={handleAddBulkRow}
                  className="px-4 py-2 bg-white dark:bg-slate-800 hover:bg-gray-100 dark:hover:bg-slate-750 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-slate-700 font-bold rounded-xl text-xs flex items-center space-x-1 shadow-sm"
                >
                  <Plus className="w-4.5 h-4.5 text-gray-500" />
                  <span>{isSw ? 'Ongeza Mstari' : 'Add Row'}</span>
                </button>
                <button 
                  type="button"
                  onClick={handleAddFiveBulkRows}
                  className="px-4 py-2 bg-white dark:bg-slate-800 hover:bg-gray-100 dark:hover:bg-slate-750 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-slate-700 font-bold rounded-xl text-xs flex items-center space-x-1 shadow-sm"
                >
                  <Plus className="w-4.5 h-4.5 text-gray-500" />
                  <span>{isSw ? 'Ongeza Mistari 5' : 'Add 5 Rows'}</span>
                </button>
                <button 
                  type="button"
                  onClick={handleClearBulkTable}
                  className="px-4 py-2 bg-red-50 dark:bg-red-950/20 hover:bg-red-100 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 font-bold rounded-xl text-xs flex items-center space-x-1"
                >
                  <Trash2 className="w-4.5 h-4.5" />
                  <span>{isSw ? 'Safisha' : 'Clear Table'}</span>
                </button>
              </div>
            </div>

            {/* Barcode/SKU Generation & Capture Settings */}
            <div className="px-6 py-3 bg-gray-50/50 dark:bg-slate-900/30 border-b border-gray-100 dark:border-slate-800/50 flex flex-wrap items-center justify-between gap-4 text-xs font-semibold text-gray-600 dark:text-gray-400">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                <label className="flex items-center space-x-2.5 cursor-pointer">
                  <input 
                    type="checkbox" 
                    className="w-4 h-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500 cursor-pointer"
                    checked={autoGenerateSKUs}
                    onChange={e => {
                      const val = e.target.checked;
                      setAutoGenerateSKUs(val);
                      if (!val) {
                        handleClearAllSKUs();
                      }
                    }}
                  />
                  <span>
                    {isSw ? 'Tengeneza SKU / Barcode Kiotomatiki' : 'Auto-Generate SKUs/Barcodes'}
                  </span>
                </label>
                <span className="text-gray-300 dark:text-slate-700 hidden sm:inline">|</span>
                <p className="text-[11px] text-gray-500 font-normal">
                  {isSw 
                    ? 'Zima hii ikiwa unataka kuscan Barcode za Kiwandani moja kwa moja kwenye jedwali.' 
                    : 'Turn OFF to scan manufacturer/factory barcodes directly into the table.'}
                </p>
              </div>
              <div className="flex gap-2">
                <button 
                  type="button"
                  onClick={handleClearAllSKUs}
                  className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-300 font-bold rounded-lg transition-colors flex items-center gap-1 text-xs"
                >
                  <ScanBarcode className="w-3.5 h-3.5" />
                  <span>{isSw ? 'Futa Barcode Zote Jedwalini' : 'Clear All Barcodes'}</span>
                </button>
              </div>
            </div>

            {/* Scrollable Table Area */}
            <div className="flex-1 overflow-y-auto p-6">
              <div className="border border-gray-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
                <table className="w-full text-left text-xs">
                  <thead className="bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-gray-400 font-bold uppercase tracking-wider">
                    <tr>
                      <th className="px-4 py-3 w-10 text-center">#</th>
                      <th className="px-4 py-3 min-w-[180px]">
                        {settings.businessType === 'PHARMACY'
                          ? (isSw ? 'Medicine / Business Name *' : 'Medicine / Business Name *')
                          : (isSw ? 'Jina la Bidhaa *' : 'Product Name *')}
                      </th>
                      <th className="px-4 py-3 min-w-[120px]">{isSw ? 'SKU / Barcode *' : 'SKU / Barcode *'}</th>
                      <th className="px-4 py-3 min-w-[130px]">{isSw ? 'Kundi' : 'Category'}</th>
                      <th className="px-4 py-3 min-w-[100px] text-right">{isSw ? 'Gharama ya Kununua *' : 'Buying Cost *'}</th>
                      <th className="px-4 py-3 min-w-[100px] text-right">{isSw ? 'Bei ya Kuuza *' : 'Selling Price *'}</th>
                      <th className="px-4 py-3 min-w-[80px] text-center">{isSw ? 'Stoki ya Awali' : 'Initial Stock'}</th>
                      <th className="px-4 py-3 min-w-[90px]">{isSw ? 'Kipimo' : 'Unit'}</th>
                      <th className="px-4 py-3 min-w-[120px]">{isSw ? 'Tarehe ya Kuisha' : 'Expiry Date'}</th>
                      <th className="px-4 py-3 w-12 text-center">{isSw ? 'Kitendo' : 'Action'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                    {bulkRows.map((row, index) => {
                      const errors = bulkErrors[index] || {};
                      return (
                        <tr key={row.tempId} className="hover:bg-gray-50/50 dark:hover:bg-slate-800/30 transition-colors">
                          <td className="px-4 py-3 text-center text-gray-400 font-bold font-mono">
                            {index + 1}
                          </td>
                          <td className="px-2 py-2">
                            <input 
                              type="text" 
                              className={`w-full px-2 py-1.5 bg-gray-50 dark:bg-slate-800 rounded-lg focus:ring-1 focus:ring-blue-500 outline-none ${errors.name ? 'border border-red-500 bg-red-50/50 dark:bg-red-950/20' : 'border border-transparent'}`}
                              placeholder={
                                settings.businessType === 'PHARMACY'
                                  ? (isSw ? 'Mfano: Panadol Extra 500mg' : 'e.g. Panadol Extra 500mg')
                                  : (isSw ? 'Mfano. Wireless Mouse' : 'e.g. Wireless Mouse')
                              }
                              value={row.name}
                              onChange={e => handleBulkRowChange(index, 'name', e.target.value)}
                            />
                            {errors.name && <p className="text-[9px] text-red-500 font-bold mt-0.5 ml-1">{errors.name}</p>}
                          </td>
                          <td className="px-2 py-2">
                            <div className="flex gap-1 items-center">
                              <input 
                                type="text" 
                                className={`w-full px-2 py-1.5 bg-gray-50 dark:bg-slate-800 rounded-lg focus:ring-1 focus:ring-blue-500 outline-none font-mono ${errors.sku ? 'border border-red-500 bg-red-50/50 dark:bg-red-950/20' : 'border border-transparent'}`}
                                placeholder={isSw ? "Scan / chapa barcode" : "Scan or type barcode"}
                                title={isSw ? "Bofya hapa kisha scan barcode ya kiwandani" : "Click here then scan factory barcode"}
                                value={row.sku}
                                onChange={e => handleBulkRowChange(index, 'sku', e.target.value)}
                              />
                              <button 
                                type="button" 
                                onClick={() => {
                                  const generated = 'SKU-' + Math.random().toString(36).substr(2, 6).toUpperCase();
                                  handleBulkRowChange(index, 'sku', generated);
                                }} 
                                className="p-1.5 bg-gray-100 dark:bg-slate-700 rounded-lg text-gray-500 hover:bg-gray-200 transition-colors"
                                title={isSw ? "Tengeneza Barcode" : "Generate Barcode"}
                              >
                                <ScanBarcode className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            {errors.sku && <p className="text-[9px] text-red-500 font-bold mt-0.5 ml-1">{errors.sku}</p>}
                          </td>
                          <td className="px-2 py-2">
                            <select 
                              className="w-full px-2 py-1.5 bg-gray-50 dark:bg-slate-800 rounded-lg focus:ring-1 focus:ring-blue-500 outline-none border border-transparent"
                              value={row.categoryId}
                              onChange={e => handleBulkRowChange(index, 'categoryId', e.target.value)}
                            >
                              {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </select>
                          </td>
                          <td className="px-2 py-2">
                            <input 
                              type="number" 
                              min="0"
                              className={`w-full px-2 py-1.5 bg-gray-50 dark:bg-slate-800 rounded-lg focus:ring-1 focus:ring-blue-500 outline-none text-right font-mono ${errors.buyingPrice ? 'border border-red-500 bg-red-50/50 dark:bg-red-950/20' : 'border border-transparent'}`}
                              placeholder="0"
                              value={row.buyingPrice}
                              onChange={e => handleBulkRowChange(index, 'buyingPrice', e.target.value)}
                            />
                            {errors.buyingPrice && <p className="text-[9px] text-red-500 font-bold mt-0.5 mr-1 text-right">{errors.buyingPrice}</p>}
                          </td>
                          <td className="px-2 py-2">
                            <input 
                              type="number" 
                              min="0"
                              className={`w-full px-2 py-1.5 bg-gray-50 dark:bg-slate-800 rounded-lg focus:ring-1 focus:ring-blue-500 outline-none text-right font-mono ${errors.price ? 'border border-red-500 bg-red-50/50 dark:bg-red-950/20' : 'border border-transparent'}`}
                              placeholder="0"
                              value={row.price}
                              onChange={e => handleBulkRowChange(index, 'price', e.target.value)}
                            />
                            {errors.price && <p className="text-[9px] text-red-500 font-bold mt-0.5 mr-1 text-right">{errors.price}</p>}
                          </td>
                          <td className="px-2 py-2">
                            <input 
                              type="number" 
                              min="0"
                              className={`w-full px-2 py-1.5 bg-gray-50 dark:bg-slate-800 rounded-lg focus:ring-1 focus:ring-blue-500 outline-none text-center font-mono ${errors.stock ? 'border border-red-500 bg-red-50/50 dark:bg-red-950/20' : 'border border-transparent'}`}
                              placeholder="0"
                              value={row.stock}
                              onChange={e => handleBulkRowChange(index, 'stock', e.target.value)}
                            />
                            {errors.stock && <p className="text-[9px] text-red-500 font-bold mt-0.5 text-center">{errors.stock}</p>}
                          </td>
                          <td className="px-2 py-2">
                            <select 
                              className="w-full px-2 py-1.5 bg-gray-50 dark:bg-slate-800 rounded-lg focus:ring-1 focus:ring-blue-500 outline-none border border-transparent"
                              value={row.unit}
                              onChange={e => handleBulkRowChange(index, 'unit', e.target.value)}
                            >
                              {units.map(u => <option key={u.id} value={u.name}>{u.name}</option>)}
                            </select>
                          </td>
                          <td className="px-2 py-2">
                            <input 
                              type="date" 
                              className="w-full px-2 py-1 bg-gray-50 dark:bg-slate-800 rounded-lg focus:ring-1 focus:ring-blue-500 outline-none border border-transparent text-[11px]"
                              value={row.expiryDate}
                              onChange={e => handleBulkRowChange(index, 'expiryDate', e.target.value)}
                            />
                          </td>
                          <td className="px-2 py-2 text-center">
                            <button 
                              type="button" 
                              onClick={() => handleDeleteBulkRow(row.tempId)}
                              className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/20 rounded-lg transition-colors"
                              title="Delete Row"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Footer */}
            <div className="p-6 border-t border-gray-100 dark:border-slate-800 flex flex-col sm:flex-row justify-between items-center bg-gray-50/50 dark:bg-slate-800/50 gap-4">
              <div className="text-xs text-gray-500 dark:text-gray-400 font-medium">
                {isSw 
                  ? `Kwa jumla utaingiza bidhaa ${bulkRows.filter(r => r.name.trim()).length} kwenye mfumo` 
                  : `You will import a total of ${bulkRows.filter(r => r.name.trim()).length} products`}
              </div>
              <div className="flex space-x-2">
                <button 
                  type="button" 
                  onClick={() => setIsBulkModalOpen(false)} 
                  className="px-6 py-3 text-gray-600 dark:text-gray-400 font-bold hover:bg-gray-100 dark:hover:bg-slate-850 rounded-xl"
                >
                  {t('Cancel')}
                </button>
                <button 
                  type="button"
                  onClick={handleSaveBulk}
                  className="px-8 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-lg shadow-emerald-500/30 flex items-center space-x-2"
                >
                  <Check className="w-5 h-5" />
                  <span>{isSw ? 'Hifadhi Zote' : 'Save All Products'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Camera Barcode Scanner Modal for Inventory */}
      <CameraBarcodeScannerModal
        isOpen={isCameraScannerOpen}
        onClose={() => setIsCameraScannerOpen(false)}
        isSw={isSw}
        title={
          cameraScanContext === 'MODAL_SKU'
            ? (isSw ? 'Scan Barcode ya Kifurushi cha Bidhaa' : 'Scan Product Package Barcode')
            : (isSw ? 'Scan Barcode ya Bidhaa Kwenye Stoo' : 'Scan Inventory Barcode')
        }
        subtitle={
          cameraScanContext === 'MODAL_SKU'
            ? (isSw ? 'Elekeza kamera kwenye barcode ya bidhaa ili kuingiza nambari halisi' : 'Point camera at product barcode to fill SKU directly')
            : (isSw ? 'Tafuta au fungua bidhaa yoyote kwa kusoma barcode yake' : 'Find or open any product instantly by scanning its barcode')
        }
        onScan={(rawCode) => {
          const cleanCode = cleanBarcode(rawCode);
          if (!cleanCode) return false;

          if (cameraScanContext === 'MODAL_SKU') {
            handleBarcodeScanInModal(cleanCode, true);
            setIsCameraScannerOpen(false);
            return true;
          } else {
            const res = processInventoryBarcode(cleanCode);
            if (res) {
              setIsCameraScannerOpen(false);
            }
            return res;
          }
        }}
      />

      {/* Dedicated Add / Edit Car Wash Service Modal */}
      {isServiceModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-md p-4 animate-fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-[2rem] w-full max-w-2xl shadow-2xl overflow-hidden max-h-[95vh] flex flex-col border border-cyan-100 dark:border-cyan-900/50">
            {/* Header */}
            <div className="p-6 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center bg-gradient-to-r from-cyan-500/10 via-teal-500/5 to-transparent dark:from-cyan-950/40 dark:via-slate-900">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-cyan-600 to-teal-500 flex items-center justify-center text-white shadow-lg shadow-cyan-500/30">
                  <Sparkles className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                    {editingServiceId 
                      ? (isSw ? 'Hariri Huduma ya Osha' : 'Edit Wash Service')
                      : (isSw ? 'Ongeza Huduma Mpya ya Osha' : 'Add New Wash Service')}
                  </h2>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    {isSw 
                      ? 'Weka jina la huduma, bei kwa mteja, na kiasi cha kamisheni ya muoshaji' 
                      : 'Set service name, customer price, and washer staff commission'}
                  </p>
                </div>
              </div>
              <button 
                type="button"
                onClick={() => setIsServiceModalOpen(false)} 
                className="w-8 h-8 flex items-center justify-center bg-white dark:bg-slate-800 rounded-full text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white shadow-sm border border-gray-100 dark:border-slate-700"
              >
                <X className="w-5 h-5"/>
              </button>
            </div>

            {/* Quick Templates Bar */}
            <div className="px-6 py-3 bg-cyan-50/40 dark:bg-cyan-950/20 border-b border-cyan-100/60 dark:border-cyan-900/30">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold text-cyan-800 dark:text-cyan-300 uppercase tracking-wider flex items-center gap-1">
                  <Zap className="w-3 h-3 text-cyan-600" />
                  {isSw ? 'Mifano ya Haraka (Gusa kujaza):' : 'Quick Templates (Tap to fill):'}
                </span>
                <span className="text-[10px] text-gray-400">
                  {isSw ? 'Inabadilika ukitaka' : 'Customizable'}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { name: isSw ? 'Full Wash (Nje + Ndani)' : 'Full Wash (Ext + Int)', price: 15000, comm: 4000, type: 'FIXED' as const },
                  { name: isSw ? 'Kuosha Nje Tu (Body Wash)' : 'Body Wash (Ext Only)', price: 8000, comm: 2000, type: 'FIXED' as const },
                  { name: isSw ? 'Kuosha Injini (Engine Wash)' : 'Engine Wash', price: 10000, comm: 3000, type: 'FIXED' as const },
                  { name: isSw ? 'Kuosha Chini (Underwash)' : 'Underwash', price: 10000, comm: 3000, type: 'FIXED' as const },
                  { name: isSw ? 'Vacuum & Usafi wa Ndani' : 'Vacuum & Interior', price: 7000, comm: 2000, type: 'FIXED' as const },
                  { name: isSw ? 'Buffing & Polish ya Rangi' : 'Body Buffing & Wax', price: 50000, comm: 15000, type: 'FIXED' as const },
                  { name: isSw ? 'Osha Bodaboda (Pikipiki)' : 'Motorcycle Wash', price: 3000, comm: 1000, type: 'FIXED' as const },
                  { name: isSw ? 'Osha Bajaj' : 'Tuk-Tuk / Bajaj Wash', price: 5000, comm: 1500, type: 'FIXED' as const },
                ].map((tpl, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setServiceFormData(prev => ({
                        ...prev,
                        name: tpl.name,
                        price: tpl.price,
                        washerCommission: tpl.comm,
                        washerCommissionType: tpl.type
                      }));
                    }}
                    className="text-[11px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 text-cyan-900 dark:text-cyan-200 border border-cyan-200/80 dark:border-cyan-800/80 hover:bg-cyan-500 hover:text-white dark:hover:bg-cyan-600 transition-all font-medium shadow-xs cursor-pointer"
                  >
                    + {tpl.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Form */}
            <form onSubmit={handleSaveService} className="p-6 overflow-y-auto space-y-5">
              {/* Service Name */}
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-2">
                  {isSw ? 'Jina la Huduma ya Kuosha' : 'Service Name'} <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder={isSw ? 'Mfano: Full Wash (Saloon), Kuosha Injini, n.k.' : 'e.g. Full Wash (Saloon), Engine Wash, etc.'}
                  value={serviceFormData.name}
                  onChange={e => setServiceFormData({ ...serviceFormData, name: e.target.value })}
                  className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-gray-900 dark:text-white font-medium text-sm outline-none focus:ring-2 focus:ring-cyan-500 transition-all"
                />
              </div>

              {/* Price & Category in 2 columns */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Price */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-2">
                    {isSw ? 'Bei ya Huduma (TZS)' : 'Service Price (TZS)'} <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      min="1"
                      required
                      placeholder="15000"
                      value={serviceFormData.price}
                      onChange={e => setServiceFormData({ ...serviceFormData, price: e.target.value === '' ? '' : parseFloat(e.target.value) })}
                      className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-gray-900 dark:text-white font-bold text-base outline-none focus:ring-2 focus:ring-cyan-500 transition-all font-mono"
                    />
                    <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400">
                      TZS
                    </span>
                  </div>
                </div>

                {/* Category */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                      {isSw ? 'Kundi / Kategoria' : 'Category'}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setIsAddingServiceCategory(!isAddingServiceCategory);
                        if (isAddingServiceCategory) setNewServiceCategoryName('');
                      }}
                      className="text-[11px] font-bold text-cyan-600 hover:text-cyan-700 dark:text-cyan-400 flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      {isAddingServiceCategory ? (
                        <>
                          <X className="w-3.5 h-3.5" />
                          <span>{isSw ? 'Chagua Iliyopo' : 'Select Existing'}</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5" />
                          <span>{isSw ? '+ Ongeza Kategoria' : '+ Add Category'}</span>
                        </>
                      )}
                    </button>
                  </div>

                  {!isAddingServiceCategory ? (
                    <div className="flex gap-2">
                      <select
                        value={serviceFormData.categoryId}
                        onChange={e => {
                          if (e.target.value === '__NEW_CATEGORY__') {
                            setIsAddingServiceCategory(true);
                          } else {
                            setServiceFormData({ ...serviceFormData, categoryId: e.target.value });
                          }
                        }}
                        className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-gray-900 dark:text-white font-medium text-sm outline-none focus:ring-2 focus:ring-cyan-500 transition-all cursor-pointer"
                      >
                        {categories.map(cat => (
                          <option key={cat.id} value={cat.id}>{cat.name}</option>
                        ))}
                        <option value="__NEW_CATEGORY__" className="text-cyan-600 dark:text-cyan-400 font-bold">
                          + {isSw ? 'Ongeza Kundi / Kategoria Mpya...' : 'Add New Category...'}
                        </option>
                      </select>
                      <button
                        type="button"
                        onClick={() => setIsAddingServiceCategory(true)}
                        className="px-3 bg-cyan-50 hover:bg-cyan-100 dark:bg-cyan-950/40 dark:hover:bg-cyan-900/60 text-cyan-700 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-800 rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0"
                        title={isSw ? 'Ongeza Kundi Jipya' : 'Add New Category'}
                      >
                        <Plus className="w-5 h-5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder={isSw ? 'Andika jina la kundi jipya...' : 'Enter new category name...'}
                        value={newServiceCategoryName}
                        onChange={e => setNewServiceCategoryName(e.target.value)}
                        autoFocus
                        onKeyDown={e => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleQuickAddServiceCategory();
                          }
                        }}
                        className="w-full px-4 py-3 bg-white dark:bg-slate-800 border-2 border-cyan-400 dark:border-cyan-600 rounded-xl text-gray-900 dark:text-white font-semibold text-sm outline-none focus:ring-2 focus:ring-cyan-500 transition-all"
                      />
                      <button
                        type="button"
                        onClick={handleQuickAddServiceCategory}
                        className="px-4 py-3 bg-gradient-to-r from-cyan-600 to-teal-600 text-white font-bold text-xs rounded-xl shadow-xs hover:from-cyan-500 hover:to-teal-500 transition-all cursor-pointer shrink-0"
                      >
                        {isSw ? 'Weka' : 'Save'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsAddingServiceCategory(false);
                          setNewServiceCategoryName('');
                        }}
                        className="px-3 py-3 bg-gray-100 hover:bg-gray-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-gray-600 dark:text-gray-300 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0"
                      >
                        <X className="w-5 h-5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Washer Commission Box */}
              <div className="p-4 bg-gradient-to-br from-cyan-50/80 via-teal-50/40 to-blue-50/30 dark:from-cyan-950/30 dark:via-slate-800/60 dark:to-slate-900 border border-cyan-200 dark:border-cyan-800/80 rounded-2xl space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <label className="text-xs font-bold text-cyan-900 dark:text-cyan-200 uppercase tracking-wider flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                      {isSw ? 'Kamisheni ya Muoshaji (Washer Commission)' : 'Washer Commission'}
                    </label>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                      {isSw ? 'Kiasi kinacholipwa kwa mfanyakazi aliyeosha chombo' : 'Amount credited to washer for each car serviced'}
                    </p>
                  </div>

                  {/* Mode switcher */}
                  <div className="flex items-center gap-1 bg-white dark:bg-slate-800 p-1 rounded-xl border border-cyan-200 dark:border-cyan-800 self-start sm:self-auto shadow-xs">
                    <button
                      type="button"
                      onClick={() => setServiceFormData(prev => ({ ...prev, washerCommissionType: 'FIXED' }))}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        serviceFormData.washerCommissionType === 'FIXED'
                          ? 'bg-cyan-600 text-white shadow-xs'
                          : 'text-gray-600 dark:text-gray-400 hover:text-gray-900'
                      }`}
                    >
                      {isSw ? 'Kiasi Maalumu (TZS)' : 'Fixed (TZS)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setServiceFormData(prev => ({ ...prev, washerCommissionType: 'PERCENT' }))}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        serviceFormData.washerCommissionType === 'PERCENT'
                          ? 'bg-cyan-600 text-white shadow-xs'
                          : 'text-gray-600 dark:text-gray-400 hover:text-gray-900'
                      }`}
                    >
                      {isSw ? 'Asilimia (%)' : 'Percent (%)'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                  <div className="relative">
                    <input
                      type="number"
                      min="0"
                      max={serviceFormData.washerCommissionType === 'PERCENT' ? 100 : undefined}
                      placeholder={serviceFormData.washerCommissionType === 'PERCENT' ? '25' : '4000'}
                      value={serviceFormData.washerCommission}
                      onChange={e => setServiceFormData({ ...serviceFormData, washerCommission: e.target.value === '' ? '' : parseFloat(e.target.value) })}
                      className="w-full px-4 py-2.5 bg-white dark:bg-slate-800 border border-cyan-200 dark:border-cyan-700 rounded-xl text-gray-900 dark:text-white font-bold text-base outline-none focus:ring-2 focus:ring-cyan-500 transition-all font-mono"
                    />
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-cyan-600 dark:text-cyan-400">
                      {serviceFormData.washerCommissionType === 'PERCENT' ? '%' : 'TZS'}
                    </span>
                  </div>

                  {/* Preset quick commission buttons */}
                  <div className="flex flex-wrap gap-1.5">
                    {serviceFormData.washerCommissionType === 'FIXED' ? (
                      [1000, 2000, 3000, 4000, 5000].map(amt => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setServiceFormData(prev => ({ ...prev, washerCommission: amt }))}
                          className="px-2 py-1 rounded-lg bg-white/90 dark:bg-slate-800 border border-cyan-200 dark:border-cyan-800 text-[11px] font-semibold text-cyan-800 dark:text-cyan-300 hover:bg-cyan-600 hover:text-white transition-colors cursor-pointer"
                        >
                          {amt >= 1000 ? `${amt / 1000}k` : amt}
                        </button>
                      ))
                    ) : (
                      [15, 20, 25, 30, 40].map(pct => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => setServiceFormData(prev => ({ ...prev, washerCommission: pct }))}
                          className="px-2 py-1 rounded-lg bg-white/90 dark:bg-slate-800 border border-cyan-200 dark:border-cyan-800 text-[11px] font-semibold text-cyan-800 dark:text-cyan-300 hover:bg-cyan-600 hover:text-white transition-colors cursor-pointer"
                        >
                          {pct}%
                        </button>
                      ))
                    )}
                  </div>
                </div>

                {/* Real-time Calculation & Revenue Split Card */}
                {(() => {
                  const price = typeof serviceFormData.price === 'number' ? serviceFormData.price : 0;
                  const commVal = typeof serviceFormData.washerCommission === 'number' ? serviceFormData.washerCommission : 0;
                  const washerPayout = serviceFormData.washerCommissionType === 'PERCENT'
                    ? Math.round((price * commVal) / 100)
                    : commVal;
                  const stationNet = Math.max(0, price - washerPayout);
                  const washerPct = price > 0 ? Math.min(100, Math.round((washerPayout / price) * 100)) : 0;
                  const stationPct = Math.max(0, 100 - washerPct);

                  return (
                    <div className="pt-2 border-t border-cyan-200/60 dark:border-cyan-900/40 space-y-2">
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span className="text-gray-500 dark:text-gray-400">
                          {isSw ? 'Mgawanyo kwa Kila Mauzo:' : 'Revenue Split per Wash:'}
                        </span>
                        <span className="font-mono text-gray-700 dark:text-gray-300">
                          {formatPrice(price)}
                        </span>
                      </div>

                      {/* Split Bar */}
                      <div className="h-2.5 w-full bg-gray-200 dark:bg-slate-700 rounded-full overflow-hidden flex">
                        <div 
                          className="bg-cyan-600 transition-all duration-300"
                          style={{ width: `${stationPct}%` }}
                          title={`Kituo: ${stationPct}%`}
                        />
                        <div 
                          className="bg-emerald-500 transition-all duration-300"
                          style={{ width: `${washerPct}%` }}
                          title={`Muoshaji: ${washerPct}%`}
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                        <div className="bg-white/80 dark:bg-slate-800/80 p-2 rounded-xl border border-cyan-100 dark:border-cyan-900/40">
                          <p className="text-[10px] text-gray-500 dark:text-gray-400 uppercase font-bold flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-cyan-600 inline-block" />
                            {isSw ? 'Mapato ya Kituo' : 'Station Net'}
                          </p>
                          <p className="font-bold text-cyan-900 dark:text-cyan-200 text-sm font-mono mt-0.5">
                            {formatPrice(stationNet)}
                            <span className="text-[10px] text-gray-400 font-normal ml-1">({stationPct}%)</span>
                          </p>
                        </div>
                        <div className="bg-white/80 dark:bg-slate-800/80 p-2 rounded-xl border border-emerald-100 dark:border-emerald-900/40">
                          <p className="text-[10px] text-gray-500 dark:text-gray-400 uppercase font-bold flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                            {isSw ? 'Kamisheni ya Muoshaji' : 'Washer Commission'}
                          </p>
                          <p className="font-bold text-emerald-700 dark:text-emerald-300 text-sm font-mono mt-0.5">
                            {formatPrice(washerPayout)}
                            <span className="text-[10px] text-gray-400 font-normal ml-1">({washerPct}%)</span>
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Optional Description / Notes */}
              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-2">
                  {isSw ? 'Maelezo ya Ziada (Hiari)' : 'Notes / Instructions (Optional)'}
                </label>
                <textarea
                  rows={2}
                  placeholder={isSw ? 'Mfano: Inajumuisha dawa ya tairi na air freshener bure' : 'e.g. Includes tire dressing and dashboard wipe down'}
                  value={serviceFormData.description}
                  onChange={e => setServiceFormData({ ...serviceFormData, description: e.target.value })}
                  className="w-full px-4 py-2.5 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-gray-900 dark:text-white text-xs outline-none focus:ring-2 focus:ring-cyan-500 transition-all resize-none"
                />
              </div>

              {/* Action Buttons */}
              <div className="pt-4 border-t border-gray-100 dark:border-slate-800 flex justify-end items-center gap-3">
                <button
                  type="button"
                  onClick={() => setIsServiceModalOpen(false)}
                  className="px-5 py-2.5 rounded-xl border border-gray-200 dark:border-slate-700 text-gray-700 dark:text-gray-300 font-bold text-sm hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  {isSw ? 'Ghairi' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-teal-600 hover:from-cyan-500 hover:to-teal-500 text-white font-bold text-sm shadow-lg shadow-cyan-500/25 transition-all flex items-center gap-2 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>{editingServiceId ? (isSw ? 'Sasisha Huduma' : 'Update Service') : (isSw ? 'Hifadhi Huduma' : 'Save Service')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Excel Product Template Download & Upload Import Modal */}
      {isTemplateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-md p-4 animate-fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-[2rem] w-full max-w-6xl shadow-2xl overflow-hidden max-h-[95vh] flex flex-col border border-gray-100 dark:border-slate-800">
            {/* Modal Header */}
            <div className="p-6 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center bg-gradient-to-r from-indigo-500/10 via-blue-500/5 to-transparent dark:from-indigo-950/40 dark:via-slate-900">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-indigo-600 flex items-center justify-center text-white shadow-lg shadow-indigo-500/30">
                  <FileSpreadsheet className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                    {isSw ? 'Pakua & Pakia Template ya Bidhaa' : 'Product Excel Template Import'}
                  </h2>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    {isSw
                      ? 'Pakua template yenye maelezo yote ya fomu ya kuongeza bidhaa, jaza kisha pakia ili zionekane Inventory na POS Terminal.'
                      : 'Download the template with all Add Product fields, fill in your items, and upload to populate Inventory and POS Terminal.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsTemplateModalOpen(false);
                }}
                className="w-8 h-8 flex items-center justify-center bg-white dark:bg-slate-800 rounded-full text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white shadow-sm border border-gray-100 dark:border-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {/* Step 1 & Step 2 Action Cards */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Step 1: Download Template */}
                <div className="p-5 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/40 flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                        {isSw ? 'Hatua ya 1: Pakua Template' : 'Step 1: Download Template'}
                      </span>
                      <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                        .XLSX
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-gray-900 dark:text-white">
                      {isSw ? 'Template Kamili ya Bidhaa (Excel)' : 'Complete Product Template (Excel)'}
                    </h3>
                    <p className="text-xs text-gray-600 dark:text-gray-400 mt-1.5 leading-relaxed">
                      {isSw
                        ? 'Ina safu zote zilizopo kwenye sehemu ya Add Product: Jina, Barcode/SKU, Kundi, Bei ya Kununua & Kuuza, Kipimo, Stoki ya Awali & Iliyopo, Tahadhari ya Stoki, Tarehe (Mfg & Expiry), Batch, Msambazaji, na maelezo.'
                        : 'Includes all Add Product fields: Name, Barcode/SKU, Category, Buying & Selling Price, Unit, Opening & Running Stock, Low Stock Alert, Mfg & Expiry Dates, Batch, Supplier details, and notes.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadProductTemplate}
                    className="w-full py-3 px-4 bg-white dark:bg-slate-800 hover:bg-indigo-600 hover:text-white dark:hover:bg-indigo-600 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-bold rounded-xl text-sm flex items-center justify-center gap-2 transition-colors shadow-sm cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>{isSw ? 'Pakua Template (.xlsx)' : 'Download Template (.xlsx)'}</span>
                  </button>
                </div>

                {/* Step 2: Upload Filled Template */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingTemplate(true);
                  }}
                  onDragLeave={() => setIsDraggingTemplate(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDraggingTemplate(false);
                    const file = e.dataTransfer.files?.[0];
                    handleTemplateFileSelected(file);
                  }}
                  onClick={() => templateFileInputRef.current?.click()}
                  className={`p-5 rounded-2xl border-2 border-dashed transition-all cursor-pointer flex flex-col items-center justify-center text-center gap-2 ${
                    isDraggingTemplate
                      ? 'border-indigo-500 bg-indigo-50/80 dark:bg-indigo-950/30'
                      : 'border-gray-300 dark:border-slate-700 bg-gray-50/70 dark:bg-slate-800/40 hover:border-indigo-400 hover:bg-indigo-50/30 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <input
                    ref={templateFileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="hidden"
                    onChange={(e) => handleTemplateFileSelected(e.target.files?.[0])}
                  />
                  <div className="w-11 h-11 rounded-2xl bg-indigo-100 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
                    <Upload className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-gray-900 dark:text-white">
                      {isParsingTemplate
                        ? (isSw ? 'Inasoma faili...' : 'Reading spreadsheet...')
                        : templateFileName
                        ? templateFileName
                        : (isSw ? 'Hatua ya 2: Pakia Faili Ulilojaza' : 'Step 2: Upload Filled Template')}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      {isSw
                        ? 'Bofya hapa kuchagua faili au buruta faili la .xlsx, .xls, au .csv hapa'
                        : 'Click to browse or drag & drop your filled .xlsx, .xls, or .csv file'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Preview Table when rows are parsed */}
              {templateRows.length > 0 && (() => {
                const validCount = templateRows.filter(r => r.isValid).length;
                const selectedValidCount = templateRows.filter(r => r.isValid && r.include).length;
                const invalidCount = templateRows.filter(r => !r.isValid).length;
                const newCatsCount = new Set(templateRows.filter(r => r.isValid && r.isNewCategory).map(r => r.categoryName.toLowerCase())).size;
                const newUnitsCount = new Set(templateRows.filter(r => r.isValid && r.isNewUnit).map(r => r.unit.toLowerCase())).size;

                return (
                  <div className="space-y-4">
                    {/* Summary Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-gray-50 dark:bg-slate-800/60 border border-gray-200/80 dark:border-slate-700">
                      <div className="flex flex-wrap items-center gap-4 text-xs font-semibold">
                        <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4" />
                          {isSw ? `${selectedValidCount} kati ya ${validCount} tayari kupakiwa` : `${selectedValidCount} of ${validCount} ready to import`}
                        </span>
                        {invalidCount > 0 && (
                          <span className="text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                            <AlertCircle className="w-4 h-4" />
                            {isSw ? `${invalidCount} zina hitilafu (zitarukwa)` : `${invalidCount} with errors (will skip)`}
                          </span>
                        )}
                        {(newCatsCount > 0 || newUnitsCount > 0) && (
                          <span className="text-indigo-600 dark:text-indigo-400">
                            {isSw
                              ? `+ Makundi mapya ${newCatsCount}, Vipimo vipya ${newUnitsCount} vitaundwa kiotomatiki`
                              : `+ ${newCatsCount} new categories, ${newUnitsCount} new units will auto-create`}
                          </span>
                        )}
                        {templateSkippedSamples > 0 && (
                          <span className="text-gray-500 dark:text-gray-400">
                            {isSw
                              ? `(Safu ${templateSkippedSamples} ya mfano imerukwa)`
                              : `(${templateSkippedSamples} sample row skipped)`}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={resetTemplateImportState}
                        className="text-xs font-bold text-gray-500 hover:text-red-600 dark:text-gray-400 dark:hover:text-red-400 transition-colors"
                      >
                        {isSw ? 'Ondoa Faili' : 'Clear File'}
                      </button>
                    </div>

                    {/* Preview Table */}
                    <div className="border border-gray-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
                      <div className="overflow-x-auto max-h-[380px]">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-gray-300 font-bold uppercase tracking-wider sticky top-0 z-10">
                            <tr>
                              <th className="px-3 py-3 w-10 text-center">
                                <input
                                  type="checkbox"
                                  checked={validCount > 0 && selectedValidCount === validCount}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setTemplateRows(prev =>
                                      prev.map(r => (r.isValid ? { ...r, include: checked } : r))
                                    );
                                  }}
                                  className="w-4 h-4 rounded text-indigo-600 cursor-pointer"
                                />
                              </th>
                              <th className="px-3 py-3 w-12 text-center">#</th>
                              <th className="px-3 py-3 min-w-[180px]">{isSw ? 'Jina la Bidhaa' : 'Product Name'}</th>
                              <th className="px-3 py-3 min-w-[130px]">SKU / Barcode</th>
                              <th className="px-3 py-3 min-w-[130px]">{isSw ? 'Kundi' : 'Category'}</th>
                              <th className="px-3 py-3 text-right">{isSw ? 'Kununua' : 'Buying'}</th>
                              <th className="px-3 py-3 text-right">{isSw ? 'Kuuza' : 'Selling'}</th>
                              <th className="px-3 py-3 text-center">{isSw ? 'Stoki' : 'Stock'}</th>
                              <th className="px-3 py-3">{isSw ? 'Kipimo' : 'Unit'}</th>
                              <th className="px-3 py-3">{isSw ? 'Kuisha' : 'Expiry'}</th>
                              <th className="px-3 py-3 min-w-[200px]">{isSw ? 'Hali' : 'Status'}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                            {templateRows.map((row) => (
                              <tr
                                key={row.tempId}
                                className={
                                  !row.isValid
                                    ? 'bg-rose-50/50 dark:bg-rose-950/10'
                                    : !row.include
                                    ? 'opacity-50'
                                    : 'hover:bg-gray-50/70 dark:hover:bg-slate-800/30'
                                }
                              >
                                <td className="px-3 py-2.5 text-center">
                                  <input
                                    type="checkbox"
                                    disabled={!row.isValid}
                                    checked={row.include}
                                    onChange={() => handleToggleTemplateRowInclude(row.tempId)}
                                    className="w-4 h-4 rounded text-indigo-600 cursor-pointer disabled:opacity-40"
                                  />
                                </td>
                                <td className="px-3 py-2.5 text-center font-mono text-gray-400 font-semibold">
                                  {row.rowNumber}
                                </td>
                                <td className="px-3 py-2.5 font-semibold text-gray-900 dark:text-white">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span>{row.productName || <span className="text-rose-500 italic">{isSw ? '(Tupu)' : '(Empty)'}</span>}</span>
                                    {isRestaurant && row.menuItemType && (
                                      <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                        row.menuItemType === 'DRINK'
                                          ? 'bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300'
                                          : 'bg-orange-100 dark:bg-orange-900/40 text-orange-700 dark:text-orange-300'
                                      }`}>
                                        {row.menuItemType === 'DRINK' ? (isSw ? 'Kinywaji' : 'Drink') : (isSw ? 'Chakula' : 'Food')}
                                      </span>
                                    )}
                                  </div>
                                  {row.genericName && (
                                    <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-normal">
                                      {row.genericName}
                                    </div>
                                  )}
                                  {row.supplier && (
                                    <div className="text-[10px] text-gray-400 font-normal">
                                      {row.supplier}
                                    </div>
                                  )}
                                </td>
                                <td className="px-3 py-2.5 font-mono text-gray-700 dark:text-gray-300">
                                  <span>{row.sku}</span>
                                  {row.autoGeneratedSku && (
                                    <span className="ml-1.5 text-[10px] text-blue-600 dark:text-blue-400 font-sans font-semibold">
                                      ({isSw ? 'Otomatiki' : 'Auto'})
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-2.5 text-gray-700 dark:text-gray-300">
                                  <span>{row.categoryName}</span>
                                  {row.isNewCategory && (
                                    <span className="ml-1.5 text-[10px] text-indigo-600 dark:text-indigo-400 font-bold">
                                      +{isSw ? 'Mpya' : 'New'}
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono text-gray-600 dark:text-gray-400">
                                  {formatPrice(row.buyingPrice)}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono font-bold text-gray-900 dark:text-white">
                                  {formatPrice(row.price)}
                                </td>
                                <td className="px-3 py-2.5 text-center font-mono font-semibold text-gray-800 dark:text-gray-200">
                                  {row.trackStock ? row.stock : (isSw ? 'Haifuatiliwi' : 'Untracked')}
                                </td>
                                <td className="px-3 py-2.5 text-gray-700 dark:text-gray-300">
                                  {row.unit}
                                  {row.isNewUnit && (
                                    <span className="ml-1 text-[10px] text-indigo-600 dark:text-indigo-400 font-bold">
                                      +
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-2.5 font-mono text-gray-500 dark:text-gray-400">
                                  {row.expiryDate || '-'}
                                </td>
                                <td className="px-3 py-2.5">
                                  {!row.isValid ? (
                                    <div className="text-rose-600 dark:text-rose-400 font-semibold text-[11px]">
                                      {row.errors.join(' • ')}
                                    </div>
                                  ) : row.warnings.length > 0 ? (
                                    <div className="text-amber-600 dark:text-amber-400 font-medium text-[11px]">
                                      {row.warnings.join(' • ')}
                                    </div>
                                  ) : (
                                    <span className="text-emerald-600 dark:text-emerald-400 font-bold text-[11px]">
                                      {isSw ? 'Tayari' : 'Ready'}
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Footer */}
            <div className="p-6 border-t border-gray-100 dark:border-slate-800 flex flex-col sm:flex-row justify-between items-center bg-gray-50/50 dark:bg-slate-800/50 gap-3">
              <div className="text-xs text-gray-500 dark:text-gray-400 font-medium">
                {isSw
                  ? 'Bidhaa zote zitakazopakiwa zitaonekana moja kwa moja kwenye Inventory na POS Terminal.'
                  : 'All imported products will appear immediately in Inventory and the POS Terminal.'}
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={() => setIsTemplateModalOpen(false)}
                  className="px-5 py-2.5 text-gray-600 dark:text-gray-400 font-bold hover:bg-gray-100 dark:hover:bg-slate-800 rounded-xl text-sm"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="button"
                  disabled={templateRows.filter(r => r.include && r.isValid).length === 0}
                  onClick={handleConfirmTemplateImport}
                  className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold rounded-xl shadow-lg shadow-emerald-500/25 flex items-center gap-2 text-sm cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {isSw
                      ? `Hifadhi Bidhaa (${templateRows.filter(r => r.include && r.isValid).length})`
                      : `Import Products (${templateRows.filter(r => r.include && r.isValid).length})`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Cross-Branch Item Transfer Modal */}
      <BranchTransferModal
        isOpen={isTransferModalOpen}
        onClose={() => {
          setIsTransferModalOpen(false);
          setTransferInitialProduct(null);
        }}
        initialFromBranchId={activeBranchId}
        initialProduct={transferInitialProduct}
      />
    </div>
  );
};

export default Inventory;
