
import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { useStore } from '../context/StoreContext';
import { useDebounce } from '../utils/lazyWithRetry';
import { Product, CartItem, Sale, PaymentMethod, VehicleType, WashStatus, UserRole, PharmacyPosNameDisplay } from '../types';
import { Search, Plus, Minus, Trash2, CreditCard, Wallet, User, ShoppingBag, X, Printer, Check, Banknote, Smartphone, Percent, FileText, Truck, FileSpreadsheet, ScanBarcode, Zap, LayoutGrid, List, RotateCcw, Clock, ArrowRight, Gift, Snowflake, ChevronLeft, ChevronRight, ChevronDown, CheckCircle2, AlertCircle, Link2, Tag, Sparkles, Camera, Car, Droplets } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import MicrofinancePOS from './MicrofinancePOS';
import { cleanBarcode, isBarcodeMatch, findProductByBarcode as findProductByBarcodeUtil, buildBarcodeIndex, playBarcodeBeep } from '../services/barcodeUtils';
import CameraBarcodeScannerModal from '../components/CameraBarcodeScannerModal';
import POSCustomerSelector from '../components/POSCustomerSelector';

const POS: React.FC = () => {
  const { products, categories, addProduct, updateProduct, addSale, updateSale, deleteSale, user, customers, users, formatPrice, settings, updateSettings, exchangeCredit, clearExchangeCredit, sales, t, showConfirm, showAlert, activeBranchId } = useStore();
  
  if (settings.businessType === 'MICROFINANCE') {
    return <MicrofinancePOS />;
  }
  
  // Generates a clean, short, robust 4-digit numeric ID like "4829" which is extremely easy to write/read.
  const generateShortId = () => {
    return Math.floor(1000 + Math.random() * 9000).toString();
  };

  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<string>('');
  const [applyTax, setApplyTax] = useState(false);
  const [viewMode, setViewMode] = useState<'GRID' | 'LIST'>('GRID');

  // Clear POS cart & filters whenever active branch changes to preserve strict branch isolation
  useEffect(() => {
    setCart([]);
    setSelectedCustomer('');
    setSelectedCategory('all');
  }, [activeBranchId]);
  
  // Custom business type fields state
  const [diningOption, setDiningOption] = useState<'DINE_IN' | 'TAKE_AWAY'>('DINE_IN');
  const [tableNumber, setTableNumber] = useState<string>('');
  const [prescriptionChecked, setPrescriptionChecked] = useState<boolean>(false);
  const [prescriptionDoctor, setPrescriptionDoctor] = useState<string>('');
  const [dosageInstructions, setDosageInstructions] = useState<string>('');
  const [prescriptionNumber, setPrescriptionNumber] = useState<string>('');
  const [prescriptionHospital, setPrescriptionHospital] = useState<string>('');
  const [prescriptionDate, setPrescriptionDate] = useState<string>('');

  // Car Wash fields state
  const [vehiclePlateNumber, setVehiclePlateNumber] = useState<string>('');
  const [vehicleType, setVehicleType] = useState<VehicleType>('SALOON');
  const [vehicleModel, setVehicleModel] = useState<string>('');
  const [washerStaffName, setWasherStaffName] = useState<string>('');
  const [washBay, setWashBay] = useState<string>('Bay 1');
  const [washStatus, setWashStatus] = useState<WashStatus>('WASHING');
  const [isAddingVehicleType, setIsAddingVehicleType] = useState(false);
  const [newVehicleTypeName, setNewVehicleTypeName] = useState('');

  const customVehicleTypeList = useMemo(() => {
    const defaults = new Set(['SALOON', 'SUV', 'BODABODA', 'BAJAJ', 'MINIBUS', 'TRUCK']);
    const list = settings.carWashVehicleTypes || [];
    return list.filter(item => !defaults.has(item.toUpperCase()));
  }, [settings.carWashVehicleTypes]);

  const handleSaveNewVehicleType = () => {
    const trimmed = newVehicleTypeName.trim();
    if (!trimmed) return;

    const existingDefaults = ['SALOON', 'SUV', 'BODABODA', 'BAJAJ', 'MINIBUS', 'TRUCK'];
    const currentList = settings.carWashVehicleTypes || existingDefaults;
    const exists = currentList.some(item => item.toLowerCase() === trimmed.toLowerCase());

    if (!exists) {
      const updated = [...currentList, trimmed];
      updateSettings({
        ...settings,
        carWashVehicleTypes: updated
      });
    }

    setVehicleType(trimmed);
    setNewVehicleTypeName('');
    setIsAddingVehicleType(false);
  };

  const [isAddingBay, setIsAddingBay] = useState(false);
  const [newBayName, setNewBayName] = useState('');

  const carWashBaysList = useMemo(() => {
    if (settings.carWashBays && settings.carWashBays.length > 0) {
      return settings.carWashBays;
    }
    const count = settings.carWashBaysCount || 4;
    return Array.from({ length: count }, (_, i) => `Bay ${i + 1}`);
  }, [settings.carWashBays, settings.carWashBaysCount]);

  const handleSaveNewBay = () => {
    const trimmed = newBayName.trim();
    if (!trimmed) return;

    const currentList = settings.carWashBays && settings.carWashBays.length > 0
      ? [...settings.carWashBays]
      : Array.from({ length: settings.carWashBaysCount || 4 }, (_, i) => `Bay ${i + 1}`);

    const exists = currentList.some(b => b.toLowerCase() === trimmed.toLowerCase());
    if (!exists) {
      const updated = [...currentList, trimmed];
      updateSettings({
        ...settings,
        carWashBays: updated,
        carWashBaysCount: updated.length
      });
    }

    setWashBay(trimmed);
    setNewBayName('');
    setIsAddingBay(false);
  };
  
  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState<number | 'all'>(20);
  
  // High-Speed Barcode Index for O(1) Instant Scans
  const barcodeIndex = useMemo(() => buildBarcodeIndex(products), [products]);

  // Scanner State
  const [isScannerActive, setIsScannerActive] = useState(true); // Default active for seamless handheld scanner readiness
  const [isCameraScannerOpen, setIsCameraScannerOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const scanToastTimeoutRef = useRef<any>(null);
  const [scanFeedback, setScanFeedback] = useState<{
    type: 'success' | 'error';
    productName?: string;
    sku?: string;
    quantity?: number;
    price?: number;
    message?: string;
  } | null>(null);

  const showScanNotice = (feedback: {
    type: 'success' | 'error';
    productName?: string;
    sku?: string;
    quantity?: number;
    price?: number;
    message?: string;
  }) => {
    if (scanToastTimeoutRef.current) clearTimeout(scanToastTimeoutRef.current);
    setScanFeedback(feedback);
    scanToastTimeoutRef.current = setTimeout(() => {
      setScanFeedback(null);
    }, 3000);
  };

  // Unrecognized Barcode Quick Pairing & Registration States
  const [unrecognizedBarcode, setUnrecognizedBarcode] = useState<string>('');
  const [isQuickPairModalOpen, setIsQuickPairModalOpen] = useState(false);
  const [isQuickCreateModalOpen, setIsQuickCreateModalOpen] = useState(false);
  const [pairSearchTerm, setPairSearchTerm] = useState('');
  const [quickProductName, setQuickProductName] = useState('');
  const [quickProductGenericName, setQuickProductGenericName] = useState('');
  const [quickProductPosNameDisplay, setQuickProductPosNameDisplay] = useState<PharmacyPosNameDisplay>('BOTH');
  const [quickProductPrice, setQuickProductPrice] = useState<number | ''>('');
  const [quickProductBuyingPrice, setQuickProductBuyingPrice] = useState<number | ''>('');
  const [quickProductStock, setQuickProductStock] = useState<number | ''>(10);
  const [quickProductCategory, setQuickProductCategory] = useState<string>('');

  // Resolves how a Pharmacy product name appears on POS Terminal (Both names, Medicine only, or Generic only)
  const getPosDisplayName = useCallback((item: { name: string; genericName?: string; posNameDisplay?: PharmacyPosNameDisplay }) => {
    if (settings.businessType !== 'PHARMACY') {
      return { primary: item.name, secondary: null as string | null, fullLabel: item.name };
    }
    const generic = (item.genericName || '').trim();
    const mode: PharmacyPosNameDisplay = item.posNameDisplay || 'BOTH';
    if (mode === 'GENERIC_ONLY' && generic) {
      return { primary: generic, secondary: null as string | null, fullLabel: generic };
    }
    if (mode === 'MEDICINE_ONLY' || !generic) {
      return { primary: item.name, secondary: null as string | null, fullLabel: item.name };
    }
    return { primary: item.name, secondary: generic, fullLabel: `${item.name} (${generic})` };
  }, [settings.businessType]);

  // Payment Modal State
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isCartSidebarOpen, setIsCartSidebarOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(PaymentMethod.CASH);
  const [paymentChannel, setPaymentChannel] = useState<string>('');
  const [tenderedAmount, setTenderedAmount] = useState('');
  
  // Pending Bills Modal State
  const [isPendingModalOpen, setIsPendingModalOpen] = useState(false);
  const [pendingSearch, setPendingSearch] = useState('');
  
  // Document/Receipt Modal State
  const [isDocumentModalOpen, setIsDocumentModalOpen] = useState(false);
  const [documentMode, setDocumentMode] = useState<'RECEIPT' | 'INVOICE' | 'DELIVERY'>('RECEIPT');
  const [activeTransaction, setActiveTransaction] = useState<Sale | null>(null);
  
  // State to track if we are currently paying off a specific pending bill
  const [currentPendingSale, setCurrentPendingSale] = useState<Sale | null>(null);
  const [isPayingDirectly, setIsPayingDirectly] = useState(false);

  // Pending Bills Count & Filtering
  const pendingBills = sales.filter(s => s.status === 'PENDING');
  
  const filteredPendingBills = useMemo(() => {
      if (!pendingSearch) return pendingBills;
      const term = pendingSearch.toLowerCase();
      return pendingBills.filter(bill => {
          const customer = customers.find(c => c.id === bill.customerId);
          const customerName = customer ? customer.name.toLowerCase() : 'guest';
          const tableNum = bill.tableNumber ? bill.tableNumber.toLowerCase() : '';
          const plateNum = bill.vehiclePlateNumber ? bill.vehiclePlateNumber.toLowerCase() : '';
          const washer = bill.washerStaffName ? bill.washerStaffName.toLowerCase() : '';
          const bay = bill.bayNumber ? bill.bayNumber.toLowerCase() : '';
          return bill.id.toLowerCase().includes(term) || 
                 customerName.includes(term) || 
                 tableNum.includes(term) ||
                 plateNum.includes(term) ||
                 washer.includes(term) ||
                 bay.includes(term);
      });
  }, [pendingBills, pendingSearch, customers]);

  // Initial focus for search input on scanner activation
  useEffect(() => {
      if (isScannerActive && searchInputRef.current) {
          const activeTag = document.activeElement?.tagName;
          if (activeTag !== 'INPUT' && activeTag !== 'SELECT' && activeTag !== 'TEXTAREA') {
              searchInputRef.current.focus();
          }
      }
  }, [isScannerActive]);

  // Clear pending search when modal closes
  useEffect(() => {
      if (!isPendingModalOpen) {
          setPendingSearch('');
      }
  }, [isPendingModalOpen]);

  // Auto-fill customer plate number or auto-fill customer when plate number is typed
  useEffect(() => {
      if (settings.businessType === 'CAR_WASH') {
          // 1. If customer is selected but plate number is empty, try to find their plate number from past sales
          if (selectedCustomer && !vehiclePlateNumber) {
              const pastSale = [...sales].reverse().find(s => s.customerId === selectedCustomer && s.vehiclePlateNumber);
              if (pastSale && pastSale.vehiclePlateNumber) {
                  setVehiclePlateNumber(pastSale.vehiclePlateNumber);
                  // vehicleType has a default value 'SALOON', so we don't check for !vehicleType, we just overwrite if found
                  if (pastSale.vehicleType) setVehicleType(pastSale.vehicleType as VehicleType);
                  if (pastSale.vehicleModel) setVehicleModel(pastSale.vehicleModel);
              }
          }
          
          // 2. If plate number is entered (min 4 chars) and customer is NOT selected, try to find a matching customer from past sales
          if (!selectedCustomer && vehiclePlateNumber && vehiclePlateNumber.length >= 4) {
              const plateSearch = vehiclePlateNumber.toUpperCase().trim();
              const pastSale = [...sales].reverse().find(s => 
                  s.vehiclePlateNumber && s.vehiclePlateNumber.toUpperCase().trim() === plateSearch
              );
              if (pastSale && pastSale.customerId) {
                  setSelectedCustomer(pastSale.customerId);
                  if (pastSale.vehicleType) setVehicleType(pastSale.vehicleType as VehicleType);
                  if (pastSale.vehicleModel) setVehicleModel(pastSale.vehicleModel);
              }
          }
      }
  }, [selectedCustomer, vehiclePlateNumber, sales, settings.businessType]);

  // Pre-select first payment channel if mobile or card is selected
  useEffect(() => {
      if (paymentMethod === PaymentMethod.MOBILE) {
          const channels = settings.mobilePaymentChannels || ['Mpesa', 'Tigopesa', 'Halopesa', 'AirtelMoney'];
          if (channels.length > 0 && !channels.includes(paymentChannel)) {
              setPaymentChannel(channels[0]);
          }
      } else if (paymentMethod === PaymentMethod.CARD) {
          const providers = settings.cardPaymentProviders || ['NMB', 'CRDB', 'NBC'];
          if (providers.length > 0 && !providers.includes(paymentChannel)) {
              setPaymentChannel(providers[0]);
          }
      } else {
          setPaymentChannel('');
      }
  }, [paymentMethod, settings.mobilePaymentChannels, settings.cardPaymentProviders]);

  const debouncedSearch = useDebounce(search, 160);

  // Reset pagination when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, selectedCategory]);

  const filteredProducts = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return products.filter(p => {
      if (selectedCategory !== 'all' && p.categoryId !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.genericName && p.genericName.toLowerCase().includes(q)) ||
        (p.sku && p.sku.toLowerCase().includes(q))
      );
    });
  }, [products, debouncedSearch, selectedCategory]);

  // Pagination Logic
  const totalPages = itemsPerPage === 'all' ? 1 : Math.ceil(filteredProducts.length / itemsPerPage);
  const startIndex = itemsPerPage === 'all' ? 0 : (currentPage - 1) * itemsPerPage;
  const displayProducts = itemsPerPage === 'all' 
      ? filteredProducts 
      : filteredProducts.slice(startIndex, startIndex + itemsPerPage);

   const proceedAddToCart = (product: Product) => {
    if (product.isAvailable === false) {
      showAlert(
        settings.language === 'sw' ? 'Chakula Kimeisha' : 'Sold Out',
        settings.language === 'sw' 
          ? `Samahani! Chakula "${product.name}" kimeisha jikoni kwa sasa.` 
          : `Sorry! "${product.name}" is currently sold out in the kitchen.`
      );
      return;
    }
    if (product.stock <= 0 && product.trackStock !== false) return;
    setCart(prev => {
      const existing = prev.find(item => item.id === product.id);
      if (existing) {
        if (product.trackStock !== false && existing.quantity >= product.stock) return prev; 
        return prev.map(item => item.id === product.id ? { ...item, quantity: item.quantity + 1 } : item);
      }
      return [...prev, { ...product, quantity: 1, discount: 0, discountType: 'AMOUNT' }];
    });
  };

  const addToCart = (product: Product) => {
    // FEFO Warning Check
    const isSw = settings.language === 'sw';
    if (product.expiryDate && product.trackStock !== false) {
      const sameTypeProductsWithEarlierExpiry = products.filter(p => 
        p.id !== product.id &&
        p.name.trim().toLowerCase() === product.name.trim().toLowerCase() &&
        p.trackStock !== false &&
        p.stock > 0 &&
        p.expiryDate
      );
      
      if (sameTypeProductsWithEarlierExpiry.length > 0) {
        // Find the one that expires the earliest
        const sorted = [...sameTypeProductsWithEarlierExpiry].sort((a, b) => {
          const dateA = a.expiryDate ? new Date(a.expiryDate).getTime() : Infinity;
          const dateB = b.expiryDate ? new Date(b.expiryDate).getTime() : Infinity;
          return dateA - dateB;
        });
        const earliestProduct = sorted[0];
        
        // If the earliest product's expiry is sooner than the current product's expiry
        if (earliestProduct && earliestProduct.expiryDate && new Date(earliestProduct.expiryDate).getTime() < new Date(product.expiryDate).getTime()) {
          const title = isSw ? 'Onyo la FEFO (Usimamizi wa Batch)' : 'FEFO Expiry Warning';
          const msg = isSw 
            ? `Dawa hii ina kundi (batch) lingine inayomalizika muda tarehe mapema zaidi: ${earliestProduct.expiryDate} (Stoki iliyopo: ${earliestProduct.stock}).\n\nJe, ungependa kuweka inayokaribia kuisha muda badala yake?`
            : `This medicine has another batch that expires sooner on: ${earliestProduct.expiryDate} (Current stock: ${earliestProduct.stock}).\n\nDo you want to replace it and sell the one expiring soonest instead?`;
            
          showConfirm(
            title,
            msg,
            () => {
              // User confirmed to replace with the earliest expiring one
              proceedAddToCart(earliestProduct);
            },
            isSw ? 'Ndio, Badilisha' : 'Yes, Replace',
            isSw ? 'Hapana, Endelea' : 'No, Keep Original',
            () => {
              // User declined, proceed with the originally selected one
              proceedAddToCart(product);
            }
          );
          return;
        }
      }
    }
    
    // No earlier batch found, proceed normally
    proceedAddToCart(product);
  };

  const updateQuantity = (productId: string, delta: number) => {
    setCart(prev => prev.map(item => {
      if (item.id === productId) {
        const product = products.find(p => p.id === productId);
        const maxStock = product ? (product.trackStock !== false ? product.stock : 999999) : 999999;
        const newQty = Math.max(0.01, Math.min(item.quantity + delta, maxStock));
        return { ...item, quantity: parseFloat(newQty.toFixed(2)) };
      }
      return item;
    }));
  };

  const updateDirectQuantity = (productId: string, valStr: string) => {
    if (valStr === '') {
      setCart(prev => prev.map(item => item.id === productId ? { ...item, quantity: 0 } : item));
      return;
    }
    const val = parseFloat(valStr);
    if (isNaN(val)) return;

    setCart(prev => prev.map(item => {
      if (item.id === productId) {
        const product = products.find(p => p.id === productId);
        const maxStock = product ? (product.trackStock !== false ? product.stock : 999999) : 999999;
        const newQty = Math.max(0.01, Math.min(val, maxStock));
        return { ...item, quantity: parseFloat(newQty.toFixed(2)) };
      }
      return item;
    }));
  };

  const toggleDiscountType = (productId: string) => {
    setCart(prev => prev.map(item => {
        if (item.id === productId) {
            const currentType = item.discountType || 'PERCENT';
            const currentVal = item.discount || 0;
            let newVal = 0;
            
            if (currentType === 'PERCENT') {
                // Convert % to Amount
                newVal = item.price * (currentVal / 100);
                return { ...item, discountType: 'AMOUNT', discount: parseFloat(newVal.toFixed(2)) };
            } else {
                // Convert Amount to %
                if (item.price > 0) {
                    newVal = (currentVal / item.price) * 100;
                }
                return { ...item, discountType: 'PERCENT', discount: parseFloat(newVal.toFixed(2)) };
            }
        }
        return item;
    }));
  };

  const updateDiscount = (productId: string, val: number) => {
    setCart(prev => prev.map(item => {
      if (item.id === productId) {
        const type = item.discountType || 'PERCENT';
        let validated = Math.max(0, val);
        if (type === 'PERCENT') {
            validated = Math.min(100, validated);
        } else {
            // Limit discount amount to item price
            validated = Math.min(item.price, validated);
        }
        return { ...item, discount: validated };
      }
      return item;
    }));
  };

  const removeFromCart = (productId: string) => {
    setCart(prev => prev.filter(item => item.id !== productId));
  };

  // Barcode scan anti-duplicate / debounce guard (prevents physical scanner & input listeners firing simultaneously)
  const lastProcessedBarcodeRef = useRef<string>('');
  const lastProcessedTimeRef = useRef<number>(0);

  const findProductByBarcode = useCallback((scannedRaw: string): Product | undefined => {
    return findProductByBarcodeUtil(products, scannedRaw, barcodeIndex);
  }, [products, barcodeIndex]);

  const processScannedCode = useCallback((scannedRaw: string): boolean => {
    const code = cleanBarcode(scannedRaw);
    if (!code) return false;

    // Strict debounce: if the exact same barcode is fired within 800ms (e.g. keydown + onChange + Enter), ignore duplicate
    const now = Date.now();
    if (code === lastProcessedBarcodeRef.current && (now - lastProcessedTimeRef.current) < 800) {
      return true;
    }

    const product = findProductByBarcode(code);

    if (product) {
      lastProcessedBarcodeRef.current = code;
      lastProcessedTimeRef.current = now;

      if (unrecognizedBarcode) setUnrecognizedBarcode('');

      if (product.isAvailable === false) {
        playBarcodeBeep('ERROR');
        showScanNotice({
          type: 'error',
          productName: product.name,
          sku: product.sku || code,
          message: settings.language === 'sw' ? 'Chakula kimeisha jikoni!' : 'Sold out in kitchen!'
        });
        return true;
      }

      if (product.stock <= 0 && product.trackStock !== false) {
        playBarcodeBeep('ERROR');
        showScanNotice({
          type: 'error',
          productName: product.name,
          sku: product.sku || code,
          message: settings.language === 'sw' ? `Mwisho wa Stoo! "${product.name}" imekwisha.` : `Out of Stock! "${product.name}" is out of stock.`
        });
        return true;
      }

      // Check if stock ceiling is reached in current cart
      const existingInCart = cart.find(item => item.id === product.id);
      if (existingInCart && product.trackStock !== false && existingInCart.quantity >= product.stock) {
        playBarcodeBeep('ERROR');
        showScanNotice({
          type: 'error',
          productName: product.name,
          sku: product.sku || code,
          quantity: existingInCart.quantity,
          message: settings.language === 'sw' ? `Upeo wa stoki umefikiwa (${product.stock} zipo)!` : `Maximum available stock reached (${product.stock} available)!`
        });
        return true;
      }

      // Rapidly Add to Cart (Chap Chap)
      proceedAddToCart(product);
      playBarcodeBeep('SUCCESS');

      // Native Vibration feedback for mobile/tablet POS
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        try { navigator.vibrate(35); } catch(e) {}
      }

      const nextQty = existingInCart ? existingInCart.quantity + 1 : 1;
      showScanNotice({
        type: 'success',
        productName: product.name,
        sku: product.sku || code,
        quantity: nextQty,
        price: product.price,
        message: settings.language === 'sw' ? 'Imeongezwa chap chap!' : 'Added instantly!'
      });

      return true;
    } else {
      // If code is less than 3 characters (e.g. stray "2" from noisy camera/scanner frame), ignore silently without error
      if (code.length < 3) {
        return false;
      }

      // Barcode not found
      playBarcodeBeep('ERROR');
      setUnrecognizedBarcode(code);
      showScanNotice({
        type: 'error',
        sku: code,
        message: settings.language === 'sw' 
          ? `Barcode "${code}" haijapatikana kwenye Stoo.`
          : `Barcode "${code}" not found in Inventory.`
      });
      return false;
    }
  }, [findProductByBarcode, unrecognizedBarcode, settings.language, cart, products]);

  const handlePairBarcodeToProduct = (prod: Product) => {
    if (!unrecognizedBarcode) return;
    const barcodeToAssign = cleanBarcode(unrecognizedBarcode);
    const updated: Product = {
      ...prod,
      sku: barcodeToAssign
    };
    updateProduct(updated);
    addToCart(updated);
    playBarcodeBeep('SUCCESS');
    setIsQuickPairModalOpen(false);
    setPairSearchTerm('');
    const pairedCode = unrecognizedBarcode;
    setUnrecognizedBarcode('');
    showScanNotice({
      type: 'success',
      productName: prod.name,
      sku: barcodeToAssign,
      quantity: 1,
      price: prod.price,
      message: settings.language === 'sw'
        ? `✓ Barcode "${pairedCode}" imeunganishwa na "${prod.name}" na kuongezwa kwenye kikapu!`
        : `✓ Barcode "${pairedCode}" paired with "${prod.name}" and added to cart!`
    });
  };

  const handleQuickCreateProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickProductName.trim()) return;
    const sellingPrice = Number(quickProductPrice) || 0;
    const buyingPrice = Number(quickProductBuyingPrice) || 0;
    const stock = Number(quickProductStock) || 0;
    const catId = quickProductCategory || categories[0]?.id || '';
    const barcodeToUse = cleanBarcode(unrecognizedBarcode);

    const newProduct: Product = {
      id: Math.random().toString(36).substr(2, 9),
      name: quickProductName.trim(),
      genericName: settings.businessType === 'PHARMACY' ? (quickProductGenericName.trim() || undefined) : undefined,
      posNameDisplay: settings.businessType === 'PHARMACY' ? quickProductPosNameDisplay : undefined,
      sku: barcodeToUse,
      price: sellingPrice,
      buyingPrice: buyingPrice,
      stock: stock,
      openBalance: stock,
      categoryId: catId,
      unit: 'Pcs',
      trackStock: true,
      lowStockThreshold: 5,
      imageUrl: `https://ui-avatars.com/api/?name=${encodeURIComponent(quickProductName.trim())}&background=random`
    };

    addProduct(newProduct);
    addToCart(newProduct);
    playBarcodeBeep('SUCCESS');
    setIsQuickCreateModalOpen(false);
    setUnrecognizedBarcode('');
    setQuickProductName('');
    setQuickProductGenericName('');
    setQuickProductPosNameDisplay('BOTH');
    setQuickProductPrice('');
    setQuickProductBuyingPrice('');
    setQuickProductStock(10);
    
    const displayLabel = getPosDisplayName(newProduct).fullLabel;
    showScanNotice({
      type: 'success',
      productName: displayLabel,
      sku: barcodeToUse,
      quantity: 1,
      price: newProduct.price,
      message: settings.language === 'sw'
        ? `✓ Bidhaa "${displayLabel}" imesajiliwa na kuongezwa kwenye kikapu!`
        : `✓ Product "${displayLabel}" registered and added to cart!`
    });
  };

  const filteredProductsForPairing = useMemo(() => {
    if (!pairSearchTerm.trim()) return products.slice(0, 30);
    const term = pairSearchTerm.toLowerCase();
    return products.filter(p => 
      p.name.toLowerCase().includes(term) || 
      (p.genericName && p.genericName.toLowerCase().includes(term)) ||
      (p.sku && p.sku.toLowerCase().includes(term)) ||
      (p.id && p.id.toLowerCase().includes(term))
    );
  }, [products, pairSearchTerm]);

  // Instant Search
  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearch(e.target.value);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    const cleanVal = cleanBarcode(pasted);
    if (cleanVal.length >= 3) {
      const match = findProductByBarcode(cleanVal);
      if (match) {
        e.preventDefault();
        processScannedCode(cleanVal);
        setSearch('');
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      const term = search.trim();
      if (!term) return;
      
      const handled = processScannedCode(term);
      if (handled) {
        setSearch('');
      } else {
        // If exact search matches 1 product in the filtered list, add that product
        if (filteredProducts.length === 1) {
          processScannedCode(filteredProducts[0].sku || filteredProducts[0].id);
          setSearch('');
        }
      }
    }
  };

  // High-Speed Global Hardware Barcode Scanner Listener (USB / Bluetooth Handheld)
  useEffect(() => {
    let keyBuffer = '';
    let lastKeyTime = 0;
    let flushTimeout: any = null;

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      // Don't intercept if user is actively focused in an input/textarea/select
      const activeEl = document.activeElement;
      const isInputActive = activeEl && (
        activeEl.tagName === 'INPUT' ||
        activeEl.tagName === 'TEXTAREA' ||
        activeEl.tagName === 'SELECT'
      );
      if (isInputActive) return;
      if (isPaymentModalOpen || isDocumentModalOpen || isPendingModalOpen || isQuickPairModalOpen || isQuickCreateModalOpen || isCameraScannerOpen) return;

      const now = Date.now();
      const timeDiff = now - lastKeyTime;
      lastKeyTime = now;

      if (e.key === 'Enter') {
        if (keyBuffer.length >= 3 && timeDiff < 250) {
          e.preventDefault();
          const scannedCode = keyBuffer;
          keyBuffer = '';
          if (flushTimeout) clearTimeout(flushTimeout);
          processScannedCode(scannedCode);
        } else {
          keyBuffer = '';
        }
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        // Hardware barcode scanners type very rapidly (< 80ms between characters)
        if (timeDiff > 100) {
          keyBuffer = e.key;
        } else {
          keyBuffer += e.key;
        }

        // Set auto-flush timer for scanners configured without Enter suffix
        if (flushTimeout) clearTimeout(flushTimeout);
        flushTimeout = setTimeout(() => {
          if (keyBuffer.length >= 4) {
            const match = findProductByBarcode(keyBuffer);
            if (match) {
              processScannedCode(keyBuffer);
              keyBuffer = '';
            }
          }
        }, 150);
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
      if (flushTimeout) clearTimeout(flushTimeout);
    };
  }, [processScannedCode, findProductByBarcode, isPaymentModalOpen, isDocumentModalOpen, isPendingModalOpen, isQuickPairModalOpen, isQuickCreateModalOpen, isCameraScannerOpen]);

  const calculateItemPrice = (item: CartItem) => {
      const discount = item.discount || 0;
      if (item.discountType === 'AMOUNT') {
          return Math.max(0, item.price - discount);
      }
      // PERCENT default
      return item.price * (1 - discount / 100);
  };

  const cartTotal = cart.reduce((sum, item) => {
      return sum + (calculateItemPrice(item) * item.quantity);
  }, 0);
  
  const totalItemCount = cart.length;
  const totalQuantityCount = cart.reduce((sum, item) => sum + (typeof item.quantity === 'number' ? item.quantity : 0), 0);
  const totalDiscountSum = cart.reduce((sum, item) => {
      const original = item.price * item.quantity;
      const effective = calculateItemPrice(item) * item.quantity;
      return sum + Math.max(0, original - effective);
  }, 0);
  
  const tax = applyTax ? cartTotal * 0.18 : 0; 
  const grandTotal = cartTotal + tax;
  const finalTotal = Math.max(0, grandTotal - exchangeCredit);

  // Calculate Washer Commission for CAR_WASH:
  // Evaluates item-specific commission defined on services in Wash Supplies,
  // falling back to global commission rate if no specific commission is configured.
  const computedWasherCommission = useMemo(() => {
    if (settings.businessType !== 'CAR_WASH') return undefined;
    let sumCommission = 0;
    let hasItemCommission = false;

    cart.forEach(item => {
      const prod = products.find(p => p.id === item.id) || item;
      if (prod.washerCommission !== undefined && prod.washerCommission !== null && prod.washerCommission > 0) {
        hasItemCommission = true;
        if (prod.washerCommissionType === 'PERCENT') {
          sumCommission += ((item.price * item.quantity) * prod.washerCommission) / 100;
        } else {
          sumCommission += prod.washerCommission * item.quantity;
        }
      }
    });

    if (hasItemCommission) {
      return Math.round(sumCommission);
    }

    if (settings.carWashDefaultCommissionRate && settings.carWashDefaultCommissionRate > 0) {
      return Math.round((grandTotal * settings.carWashDefaultCommissionRate) / 100);
    }

    return undefined;
  }, [cart, products, settings.businessType, settings.carWashDefaultCommissionRate, grandTotal]);
  
  const validatePrescriptionForCart = (onSuccess: () => void) => {
      // Only run prescription validation for Pharmacy when mode is not DISABLED
      if (settings.businessType === 'PHARMACY' && settings.prescriptionMode !== 'DISABLED') {
          const hasPrescriptionItem = cart.some(item => item.requiresPrescription);
          if (hasPrescriptionItem) {
              const isComplete = prescriptionChecked && 
                                 prescriptionNumber.trim() !== '' && 
                                 prescriptionDoctor.trim() !== '' && 
                                 prescriptionHospital.trim() !== '' && 
                                 prescriptionDate.trim() !== '';
                                 
              if (!isComplete) {
                  const isSw = settings.language === 'sw';
                  const missingFields: string[] = [];
                  if (!prescriptionChecked) {
                      missingFields.push(isSw ? 'Uthibitishaji wa Cheti' : 'Prescription Check');
                  }
                  if (!prescriptionNumber.trim()) {
                      missingFields.push(isSw ? 'Namba ya Cheti' : 'Prescription Number');
                  }
                  if (!prescriptionDoctor.trim()) {
                      missingFields.push(isSw ? 'Jina la Daktari' : 'Doctor Name');
                  }
                  if (!prescriptionHospital.trim()) {
                      missingFields.push(isSw ? 'Hospitali' : 'Hospital');
                  }
                  if (!prescriptionDate.trim()) {
                      missingFields.push(isSw ? 'Tarehe ya Cheti' : 'Prescription Date');
                  }

                  const fieldsStr = missingFields.join(', ');
                  const missingMsg = isSw 
                      ? `Sehemu zifuatazo hazijajazwa: ${fieldsStr}.` 
                      : `The following fields are missing: ${fieldsStr}.`;
                  
                  if (settings.prescriptionMode === 'BLOCKED') {
                      showAlert(
                          isSw ? 'Mauzo Yamezuiliwa! Cheti Kinahitajika' : 'Sale Blocked! Prescription Required',
                          isSw 
                              ? `Dawa moja au zaidi kwenye kikapu inahitaji cheti cha daktari chenye taarifa kamili. ${missingMsg}` 
                              : `One or more medications in the cart require a prescription. ${missingMsg}`
                      );
                      return false;
                  } else {
                      // WARNING mode (or any fallback)
                      showConfirm(
                          isSw ? 'Onyo la Cheti cha Daktari' : 'Prescription Warning',
                          isSw 
                              ? `Kikapu kina dawa inayohitaji cheti cha daktari, lakini taarifa zifuatazo hazijakamilika: ${fieldsStr}. Je, unataka kuendelea hata hivyo?` 
                              : `The cart contains medications requiring a prescription, but the following details are incomplete: ${fieldsStr}. Do you want to proceed anyway?`,
                          () => {
                              onSuccess();
                          },
                          isSw ? 'Ndio, Endelea' : 'Yes, Proceed',
                          isSw ? 'Ghairi' : 'Cancel'
                      );
                      return false;
                  }
              }
          }
      }
      
      onSuccess();
      return true;
  };

  const openPaymentModal = (existingSale?: Sale) => {
      if (!existingSale && cart.length === 0) return;

      if (!existingSale && settings.businessType === 'CAR_WASH' && settings.carWashRequirePlateNumber && !vehiclePlateNumber.trim()) {
          showAlert(
              settings.language === 'sw' ? 'Namba ya Gari Inahitajika' : 'Plate Number Required',
              settings.language === 'sw' 
                  ? 'Tafadhali ingiza namba ya usajili wa gari (mfano: T 123 ABC) kabla ya kuendelea na malipo.'
                  : 'Please enter the vehicle registration plate number (e.g. T 123 ABC) before proceeding to payment.'
          );
          return;
      }
      
      const proceed = () => {
          if (existingSale) {
              setCurrentPendingSale(existingSale);
              setIsPayingDirectly(true);
          } else {
              if (!currentPendingSale) {
                  setIsPayingDirectly(false);
              }
          }

          setTenderedAmount('');
          setPaymentMethod(PaymentMethod.CASH);
          setIsPaymentModalOpen(true);
      };

      if (!existingSale) {
          validatePrescriptionForCart(proceed);
      } else {
          proceed();
      }
  };

  const handleProcessPayment = () => {
      if (paymentMethod === PaymentMethod.DEBT && !selectedCustomer) {
          showAlert(
              settings.language === 'sw' ? 'Mteja Anahitajika' : 'Customer Required',
              settings.language === 'sw'
                  ? 'Tafadhali chagua mteja ili kuweka deni hili.'
                  : 'Please select a customer to record this debt.'
          );
          return;
      }

      const amountToPay = (currentPendingSale && isPayingDirectly) ? currentPendingSale.totalAmount : finalTotal;
      let finalTendered = parseFloat(tenderedAmount);
      
      if (paymentMethod === PaymentMethod.DEBT) {
          finalTendered = 0;
      } else if (isNaN(finalTendered)) {
          finalTendered = amountToPay;
      }
      
      if (paymentMethod !== PaymentMethod.DEBT && finalTendered < amountToPay) {
          showAlert(
              settings.language === 'sw' ? 'Miamala Imeshindikana' : 'Insufficient Funds',
              settings.language === 'sw'
                  ? 'Kiwango cha fedha kilichotolewa hakitoshelezi kulipia ankara hii.'
                  : 'Insufficient funds tendered.'
          );
          return;
      }
      const change = paymentMethod === PaymentMethod.DEBT ? 0 : finalTendered - amountToPay;

      if (currentPendingSale) {
          // Update existing pending sale to completed with potentially modified items
          const updatedSale: Sale = isPayingDirectly ? {
              ...currentPendingSale,
              status: paymentMethod === PaymentMethod.DEBT ? 'DEBT' : 'COMPLETED',
              isDebt: paymentMethod === PaymentMethod.DEBT ? true : currentPendingSale.isDebt,
              wasPendingBill: true,
              paidDate: new Date().toISOString(),
              paymentMethod: paymentMethod,
              paymentChannel: (paymentMethod === PaymentMethod.MOBILE || paymentMethod === PaymentMethod.CARD) ? paymentChannel : undefined,
              amountTendered: finalTendered,
              change: change,
              totalAmount: currentPendingSale.totalAmount,
              items: currentPendingSale.items,
          } : {
              ...currentPendingSale,
              status: paymentMethod === PaymentMethod.DEBT ? 'DEBT' : 'COMPLETED',
              isDebt: paymentMethod === PaymentMethod.DEBT ? true : currentPendingSale.isDebt,
              wasPendingBill: true,
              paidDate: new Date().toISOString(),
              paymentMethod: paymentMethod,
              paymentChannel: (paymentMethod === PaymentMethod.MOBILE || paymentMethod === PaymentMethod.CARD) ? paymentChannel : undefined,
              amountTendered: finalTendered,
              change: change,
              totalAmount: grandTotal,
              items: cart.map(item => {
                  const effectivePrice = calculateItemPrice(item);
                  let discountPercent = item.discount || 0;
                  if (item.discountType === 'AMOUNT') {
                      discountPercent = item.price > 0 ? (item.discount! / item.price) * 100 : 0;
                  }
                  return {
                    productId: item.id,
                    productName: getPosDisplayName(item).fullLabel,
                    quantity: item.quantity,
                    priceAtSale: effectivePrice,
                    discount: parseFloat(discountPercent.toFixed(2))
                  };
              }),
              diningOption: settings.businessType === 'RESTAURANT' ? diningOption : undefined,
              tableNumber: settings.businessType === 'RESTAURANT' && diningOption === 'DINE_IN' ? tableNumber : undefined,
              prescriptionChecked: settings.businessType === 'PHARMACY' ? prescriptionChecked : undefined,
              prescriptionDoctor: settings.businessType === 'PHARMACY' && prescriptionChecked ? prescriptionDoctor : undefined,
              dosageInstructions: settings.businessType === 'PHARMACY' && prescriptionChecked ? dosageInstructions : undefined,
              prescriptionNumber: settings.businessType === 'PHARMACY' && prescriptionChecked ? prescriptionNumber : undefined,
              prescriptionHospital: settings.businessType === 'PHARMACY' && prescriptionChecked ? prescriptionHospital : undefined,
              prescriptionDate: settings.businessType === 'PHARMACY' && prescriptionChecked ? prescriptionDate : undefined,
              vehiclePlateNumber: settings.businessType === 'CAR_WASH' ? (vehiclePlateNumber.trim().toUpperCase() || undefined) : undefined,
              vehicleType: settings.businessType === 'CAR_WASH' ? vehicleType : undefined,
              vehicleModel: settings.businessType === 'CAR_WASH' ? (vehicleModel.trim() || undefined) : undefined,
              washerStaffName: settings.businessType === 'CAR_WASH' ? (washerStaffName.trim() || undefined) : undefined,
              washerCommission: computedWasherCommission,
              bayNumber: settings.businessType === 'CAR_WASH' ? (washBay || undefined) : undefined,
              washStatus: settings.businessType === 'CAR_WASH' ? washStatus : undefined
          };
          updateSale(updatedSale);
          setActiveTransaction(updatedSale);
          setIsPendingModalOpen(false); // Close pending list if open
          if (!isPayingDirectly) {
              setCart([]);
              setSelectedCustomer('');
              setDiningOption('DINE_IN');
              setTableNumber('');
              setPrescriptionChecked(false);
              setPrescriptionDoctor('');
              setDosageInstructions('');
              setPrescriptionNumber('');
              setPrescriptionHospital('');
              setPrescriptionDate('');
              setVehiclePlateNumber('');
              setVehicleType('SALOON');
              setVehicleModel('');
              setWasherStaffName('');
              setWashBay('Bay 1');
              setWashStatus('WASHING');
          }
      } else {
          // Create new completed sale with short ID
          const newSale: Sale = {
            id: generateShortId(),
            date: new Date().toISOString(),
            totalAmount: grandTotal, 
            cashierName: user?.name || 'Unknown',
            customerId: selectedCustomer || undefined,
            items: cart.map(item => {
              const effectivePrice = calculateItemPrice(item);
              let discountPercent = item.discount || 0;
              if (item.discountType === 'AMOUNT') {
                  discountPercent = item.price > 0 ? (item.discount! / item.price) * 100 : 0;
              }

              return {
                productId: item.id,
                productName: getPosDisplayName(item).fullLabel,
                quantity: item.quantity,
                priceAtSale: effectivePrice,
                discount: parseFloat(discountPercent.toFixed(2)) 
              };
            }),
            paymentMethod: paymentMethod,
            paymentChannel: (paymentMethod === PaymentMethod.MOBILE || paymentMethod === PaymentMethod.CARD) ? paymentChannel : undefined,
            amountTendered: finalTendered,
            change: change,
            creditApplied: exchangeCredit > 0 ? Math.min(exchangeCredit, grandTotal) : undefined,
            status: paymentMethod === PaymentMethod.DEBT ? 'DEBT' : 'COMPLETED',
            isDebt: paymentMethod === PaymentMethod.DEBT ? true : undefined,
            diningOption: settings.businessType === 'RESTAURANT' ? diningOption : undefined,
            tableNumber: settings.businessType === 'RESTAURANT' && diningOption === 'DINE_IN' ? tableNumber : undefined,
            prescriptionChecked: settings.businessType === 'PHARMACY' ? prescriptionChecked : undefined,
            prescriptionDoctor: settings.businessType === 'PHARMACY' && prescriptionChecked ? prescriptionDoctor : undefined,
            dosageInstructions: settings.businessType === 'PHARMACY' && prescriptionChecked ? dosageInstructions : undefined,
            prescriptionNumber: settings.businessType === 'PHARMACY' && prescriptionChecked ? prescriptionNumber : undefined,
            prescriptionHospital: settings.businessType === 'PHARMACY' && prescriptionChecked ? prescriptionHospital : undefined,
            prescriptionDate: settings.businessType === 'PHARMACY' && prescriptionChecked ? prescriptionDate : undefined,
            vehiclePlateNumber: settings.businessType === 'CAR_WASH' ? (vehiclePlateNumber.trim().toUpperCase() || undefined) : undefined,
            vehicleType: settings.businessType === 'CAR_WASH' ? vehicleType : undefined,
            vehicleModel: settings.businessType === 'CAR_WASH' ? (vehicleModel.trim() || undefined) : undefined,
            washerStaffName: settings.businessType === 'CAR_WASH' ? (washerStaffName.trim() || undefined) : undefined,
            washerCommission: computedWasherCommission,
            bayNumber: settings.businessType === 'CAR_WASH' ? (washBay || undefined) : undefined,
            washStatus: settings.businessType === 'CAR_WASH' ? washStatus : undefined
          };
          addSale(newSale); 
          setActiveTransaction(newSale);
          setCart([]);
          setSelectedCustomer('');
          setPaymentChannel('');
          setDiningOption('DINE_IN');
          setTableNumber('');
          setPrescriptionChecked(false);
          setPrescriptionDoctor('');
          setDosageInstructions('');
          setPrescriptionNumber('');
          setPrescriptionHospital('');
          setPrescriptionDate('');
          setVehiclePlateNumber('');
          setVehicleType('SALOON');
          setVehicleModel('');
          setWasherStaffName('');
          setWashBay('Bay 1');
          setWashStatus('WASHING');
      }

      setIsPaymentModalOpen(false);
      setDocumentMode('RECEIPT');
      setIsDocumentModalOpen(true);
      setCurrentPendingSale(null);
      setIsPayingDirectly(false);
  };

  const handleSavePendingInvoice = () => {
      if (cart.length === 0) return;

      if (settings.businessType === 'CAR_WASH' && settings.carWashRequirePlateNumber && !vehiclePlateNumber.trim()) {
          showAlert(
              settings.language === 'sw' ? 'Namba ya Gari Inahitajika' : 'Plate Number Required',
              settings.language === 'sw' 
                  ? 'Tafadhali ingiza namba ya usajili wa gari (mfano: T 123 ABC) kabla ya kuhifadhi ankara hii inayosubiri.'
                  : 'Please enter the vehicle registration plate number (e.g. T 123 ABC) before queuing this pending invoice.'
          );
          return;
      }
      
      const proceed = () => {
          if (currentPendingSale) {
              // Update existing pending sale with new items and amounts
              const updatedSale: Sale = {
                ...currentPendingSale,
                totalAmount: grandTotal,
                items: cart.map(item => {
                    const effectivePrice = calculateItemPrice(item);
                    let discountPercent = item.discount || 0;
                    if (item.discountType === 'AMOUNT') {
                        discountPercent = item.price > 0 ? (item.discount! / item.price) * 100 : 0;
                    }
                    return {
                      productId: item.id,
                      productName: getPosDisplayName(item).fullLabel,
                      quantity: item.quantity,
                      priceAtSale: effectivePrice,
                      discount: parseFloat(discountPercent.toFixed(2))
                    };
                }),
                diningOption: settings.businessType === 'RESTAURANT' ? diningOption : undefined,
                tableNumber: settings.businessType === 'RESTAURANT' && diningOption === 'DINE_IN' ? tableNumber : undefined,
                prescriptionChecked: settings.businessType === 'PHARMACY' ? prescriptionChecked : undefined,
                prescriptionDoctor: settings.businessType === 'PHARMACY' && prescriptionChecked ? prescriptionDoctor : undefined,
                dosageInstructions: settings.businessType === 'PHARMACY' && prescriptionChecked ? dosageInstructions : undefined,
                prescriptionNumber: settings.businessType === 'PHARMACY' && prescriptionChecked ? prescriptionNumber : undefined,
                prescriptionHospital: settings.businessType === 'PHARMACY' && prescriptionChecked ? prescriptionHospital : undefined,
                prescriptionDate: settings.businessType === 'PHARMACY' && prescriptionChecked ? prescriptionDate : undefined,
                vehiclePlateNumber: settings.businessType === 'CAR_WASH' ? (vehiclePlateNumber.trim().toUpperCase() || undefined) : undefined,
                vehicleType: settings.businessType === 'CAR_WASH' ? vehicleType : undefined,
                vehicleModel: settings.businessType === 'CAR_WASH' ? (vehicleModel.trim() || undefined) : undefined,
                washerStaffName: settings.businessType === 'CAR_WASH' ? (washerStaffName.trim() || undefined) : undefined,
                washerCommission: computedWasherCommission,
                bayNumber: settings.businessType === 'CAR_WASH' ? (washBay || undefined) : undefined,
                washStatus: settings.businessType === 'CAR_WASH' ? washStatus : undefined
              };
              
              updateSale(updatedSale);
              setActiveTransaction(updatedSale);
              setCart([]);
              setSelectedCustomer('');
              setDiningOption('DINE_IN');
              setTableNumber('');
              setPrescriptionChecked(false);
              setPrescriptionDoctor('');
              setDosageInstructions('');
              setPrescriptionNumber('');
              setPrescriptionHospital('');
              setPrescriptionDate('');
              setVehiclePlateNumber('');
              setVehicleType('SALOON');
              setVehicleModel('');
              setWasherStaffName('');
              setWashBay('Bay 1');
              setWashStatus('WASHING');
              setCurrentPendingSale(null);
          } else {
              // Create new pending sale with short ID
              const newSale: Sale = {
                id: generateShortId(),
                date: new Date().toISOString(),
                totalAmount: grandTotal,
                cashierName: user?.name || 'Unknown',
                customerId: selectedCustomer || undefined,
                items: cart.map(item => {
                    const effectivePrice = calculateItemPrice(item);
                    let discountPercent = item.discount || 0;
                    if (item.discountType === 'AMOUNT') {
                        discountPercent = item.price > 0 ? (item.discount! / item.price) * 100 : 0;
                    }
                    return {
                      productId: item.id,
                      productName: getPosDisplayName(item).fullLabel,
                      quantity: item.quantity,
                      priceAtSale: effectivePrice,
                      discount: parseFloat(discountPercent.toFixed(2))
                    };
                }),
                paymentMethod: PaymentMethod.CREDIT, // Or indicate Unpaid
                amountTendered: 0,
                change: 0,
                status: 'PENDING',
                wasPendingBill: true,
                diningOption: settings.businessType === 'RESTAURANT' ? diningOption : undefined,
                tableNumber: settings.businessType === 'RESTAURANT' && diningOption === 'DINE_IN' ? tableNumber : undefined,
                prescriptionChecked: settings.businessType === 'PHARMACY' ? prescriptionChecked : undefined,
                prescriptionDoctor: settings.businessType === 'PHARMACY' && prescriptionChecked ? prescriptionDoctor : undefined,
                dosageInstructions: settings.businessType === 'PHARMACY' && prescriptionChecked ? dosageInstructions : undefined,
                prescriptionNumber: settings.businessType === 'PHARMACY' && prescriptionChecked ? prescriptionNumber : undefined,
                prescriptionHospital: settings.businessType === 'PHARMACY' && prescriptionChecked ? prescriptionHospital : undefined,
                prescriptionDate: settings.businessType === 'PHARMACY' && prescriptionChecked ? prescriptionDate : undefined,
                vehiclePlateNumber: settings.businessType === 'CAR_WASH' ? (vehiclePlateNumber.trim().toUpperCase() || undefined) : undefined,
                vehicleType: settings.businessType === 'CAR_WASH' ? vehicleType : undefined,
                vehicleModel: settings.businessType === 'CAR_WASH' ? (vehicleModel.trim() || undefined) : undefined,
                washerStaffName: settings.businessType === 'CAR_WASH' ? (washerStaffName.trim() || undefined) : undefined,
                washerCommission: computedWasherCommission,
                bayNumber: settings.businessType === 'CAR_WASH' ? (washBay || undefined) : undefined,
                washStatus: settings.businessType === 'CAR_WASH' ? washStatus : undefined
              };
              
              addSale(newSale);
              setActiveTransaction(newSale);
              setCart([]);
              setSelectedCustomer('');
              setDiningOption('DINE_IN');
              setTableNumber('');
              setPrescriptionChecked(false);
              setPrescriptionDoctor('');
              setDosageInstructions('');
              setPrescriptionNumber('');
              setPrescriptionHospital('');
              setPrescriptionDate('');
              setVehiclePlateNumber('');
              setVehicleType('SALOON');
              setVehicleModel('');
              setWasherStaffName('');
              setWashBay('Bay 1');
              setWashStatus('WASHING');
          }
          
          setDocumentMode('INVOICE');
          setIsDocumentModalOpen(true);
      };

      validatePrescriptionForCart(proceed);
  };

  const handleCreateDocument = (mode: 'INVOICE' | 'DELIVERY') => {
      if (cart.length === 0) return;
      if (mode === 'INVOICE') {
          // Create Invoice means saving as Pending Bill
          handleSavePendingInvoice();
      } else {
          // Delivery Note - create draft only for printing, do not save
          const draftTransaction: Sale = {
              id: 'DRAFT-' + Math.floor(Math.random() * 10000),
              date: new Date().toISOString(),
              totalAmount: grandTotal,
              cashierName: user?.name || 'Unknown',
              customerId: selectedCustomer || undefined,
              items: cart.map(item => {
                  const effectivePrice = calculateItemPrice(item);
                  let discountPercent = item.discount || 0;
                  if (item.discountType === 'AMOUNT') {
                      discountPercent = item.price > 0 ? (item.discount! / item.price) * 100 : 0;
                  }
                  return {
                    productId: item.id,
                    productName: getPosDisplayName(item).fullLabel,
                    quantity: item.quantity,
                    priceAtSale: effectivePrice,
                    discount: parseFloat(discountPercent.toFixed(2))
                  };
              }),
              paymentMethod: PaymentMethod.CASH,
              amountTendered: 0,
              change: 0,
              status: 'PENDING',
              diningOption: settings.businessType === 'RESTAURANT' ? diningOption : undefined,
              tableNumber: settings.businessType === 'RESTAURANT' && diningOption === 'DINE_IN' ? tableNumber : undefined,
              prescriptionChecked: settings.businessType === 'PHARMACY' ? prescriptionChecked : undefined,
              prescriptionDoctor: settings.businessType === 'PHARMACY' && prescriptionChecked ? prescriptionDoctor : undefined,
              dosageInstructions: settings.businessType === 'PHARMACY' && prescriptionChecked ? dosageInstructions : undefined,
              vehiclePlateNumber: settings.businessType === 'CAR_WASH' ? (vehiclePlateNumber.trim().toUpperCase() || undefined) : undefined,
              vehicleType: settings.businessType === 'CAR_WASH' ? vehicleType : undefined,
              vehicleModel: settings.businessType === 'CAR_WASH' ? (vehicleModel.trim() || undefined) : undefined,
              washerStaffName: settings.businessType === 'CAR_WASH' ? (washerStaffName.trim() || undefined) : undefined,
              washerCommission: computedWasherCommission,
              bayNumber: settings.businessType === 'CAR_WASH' ? (washBay || undefined) : undefined,
              washStatus: settings.businessType === 'CAR_WASH' ? washStatus : undefined
          };
          setActiveTransaction(draftTransaction);
          setDocumentMode(mode);
          setIsDocumentModalOpen(true);
      }
  };

  const handlePrint = () => {
      window.print();
  };

  const closeDocumentModal = () => {
      setIsDocumentModalOpen(false);
      setActiveTransaction(null);
  };

  const handleDeletePending = (id: string) => {
      const title = settings.language === 'sw' ? 'Futa Ankara Ikisubiri' : 'Cancel Pending Invoice';
      const msg = settings.language === 'sw'
          ? 'Je, una uhakika unataka kufuta ankara hii inayosubiri? Bidhaa zitarejeshwa stoo.'
          : 'Are you sure you want to cancel this pending invoice? Stock will be restored.';
      showConfirm(title, msg, () => {
          deleteSale(id);
      }, settings.language === 'sw' ? 'Okey' : 'Confirm', settings.language === 'sw' ? 'Ghairi' : 'Cancel');
  };

  const handleRecallPending = (bill: Sale) => {
      if (cart.length > 0) {
          const title = settings.language === 'sw' ? 'Badilisha Bili?' : 'Load Pending Bill?';
          const msg = settings.language === 'sw'
              ? 'Kubadilisha bili hii kutafuta bidhaa zilizo kwenye kikapu chako cha sasa. Je, unataka kuendelea?'
              : 'Recalling this bill will overwrite your current active basket. Do you want to proceed?';
          showConfirm(title, msg, () => {
              loadBillToCart(bill);
          }, settings.language === 'sw' ? 'Okey' : 'Confirm', settings.language === 'sw' ? 'Ghairi' : 'Cancel');
      } else {
          loadBillToCart(bill);
      }
  };

  const loadBillToCart = (bill: Sale) => {
      const newCart: CartItem[] = [];
      bill.items.forEach(item => {
          const prod = products.find(p => p.id === item.productId);
          if (prod) {
              newCart.push({
                  ...prod,
                  quantity: item.quantity,
                  discount: item.discount,
                  discountType: 'PERCENT'
              });
          } else {
              // fallback if product was deleted
              newCart.push({
                  id: item.productId,
                  name: item.productName,
                  price: item.priceAtSale,
                  buyingPrice: 0,
                  sku: '',
                  category: 'Uncategorized',
                  categoryId: '',
                  imageUrl: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?q=80&w=200&auto=format&fit=crop',
                  quantity: item.quantity,
                  stock: 999999,
                  trackStock: false,
                  discount: item.discount,
                  discountType: 'PERCENT'
              } as any);
          }
      });
      setCart(newCart);
      setCurrentPendingSale(bill);
      setIsPayingDirectly(false);
      setSelectedCustomer(bill.customerId || '');
      if (bill.diningOption) setDiningOption(bill.diningOption);
      if (bill.tableNumber) setTableNumber(bill.tableNumber);
      if (bill.vehiclePlateNumber) setVehiclePlateNumber(bill.vehiclePlateNumber);
      if (bill.vehicleType) setVehicleType(bill.vehicleType as VehicleType);
      if (bill.vehicleModel) setVehicleModel(bill.vehicleModel || '');
      if (bill.washerStaffName) setWasherStaffName(bill.washerStaffName || '');
      if (bill.bayNumber) setWashBay(bill.bayNumber || 'Bay 1');
      if (bill.washStatus) setWashStatus(bill.washStatus as WashStatus);
      setIsPendingModalOpen(false);
  };

  const amountDue = currentPendingSale ? currentPendingSale.totalAmount : finalTotal;
  const changeDue = (parseFloat(tenderedAmount) || 0) - amountDue;
  const customerDetails = customers.find(c => c.id === (activeTransaction?.customerId || selectedCustomer));

  return (
    <div className="flex flex-col lg:flex-row h-full w-full overflow-hidden bg-[#F5F5F7] dark:bg-slate-950 relative">
      {/* Holiday Theme Overlay */}
      {settings.holidayTheme && (
        <div className="absolute inset-0 pointer-events-none z-0 overflow-hidden">
            {/* Blurred Father Christmas Background */}
            <div 
                className="absolute inset-0 opacity-[0.15] blur-sm transition-all duration-1000 ease-in-out"
                style={{
                    backgroundImage: "url('https://images.unsplash.com/photo-1543589923-78e35f728335?q=80&w=2000&auto=format&fit=crop')",
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                    backgroundRepeat: 'no-repeat'
                }}
            ></div>

            {/* Background floating elements - keeping opacity very low to not distract */}
            <div className="absolute top-20 left-10 text-red-500/10 animate-float" style={{animationDuration: '6s'}}><Gift size={60} /></div>
            <div className="absolute top-40 right-20 text-green-500/10 animate-float" style={{animationDuration: '8s'}}><Gift size={40} /></div>
            <div className="absolute bottom-20 left-1/4 text-blue-300/20 animate-float" style={{animationDuration: '10s'}}><Snowflake size={50} /></div>
            <div className="absolute top-1/3 left-1/2 text-gold-500/10 animate-float" style={{animationDuration: '7s'}}><Snowflake size={30} /></div>
            
            {/* Snowfall effect using simple repeated elements */}
            {Array.from({ length: 10 }).map((_, i) => (
                <div 
                    key={i}
                    className="snowflake absolute top-[-20px] text-blue-200/40"
                    style={{
                        left: `${Math.random() * 100}%`,
                        animationDuration: `${5 + Math.random() * 5}s`,
                        animationDelay: `${Math.random() * 5}s`,
                        fontSize: `${10 + Math.random() * 20}px`
                    }}
                >
                    ❄
                </div>
            ))}
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col h-full relative z-10 min-w-0"> 
        <div className={`px-3 sm:px-4 xl:px-6 2xl:px-8 pt-2.5 sm:pt-4 xl:pt-6 pb-2 sm:pb-3 pos-header-compact transition-colors ${settings.holidayTheme ? 'bg-gradient-to-r from-red-50/50 to-green-50/50 dark:from-red-900/20 dark:to-green-900/20' : 'bg-[#F5F5F7] dark:bg-slate-950'}`}>
          
          {/* Holiday Banner */}
          {settings.holidayTheme && (
              <div className="mb-4 bg-gradient-to-r from-red-600 to-green-600 text-white rounded-xl p-3 shadow-lg flex items-center justify-center space-x-3 animate-in slide-in-from-top-4 fade-in duration-700">
                  <Snowflake className="w-5 h-5 text-white animate-spin-slow" />
                  <span className="font-bold tracking-wider uppercase text-sm md:text-base">Merry Christmas & Happy New Year!</span>
                  <Snowflake className="w-5 h-5 text-white animate-spin-slow" />
              </div>
          )}

          <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-3 xl:mb-5 gap-2 sm:gap-4">
            <div>
                 <h1 className="text-2xl xl:text-3xl font-bold text-gray-900 dark:text-white tracking-tight hidden md:block">
                   {settings.businessType === 'CAR_WASH'
                     ? (settings.language === 'sw' ? 'Kaunta ya Kuosha (POS)' : 'Car Wash Counter (POS)')
                     : t('Terminal')}
                 </h1>
                 <p className="text-gray-500 dark:text-gray-400 font-medium text-xs xl:text-sm">{t('Cashier')}: {user?.name}</p>
            </div>
            
            <div className="flex flex-wrap items-center gap-3">
                {/* Pending Bills Button */}
                <button 
                    onClick={() => setIsPendingModalOpen(true)}
                    className="flex items-center space-x-2 px-4 py-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-full text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700 hover:text-gray-900 dark:hover:text-white shadow-sm transition-all relative"
                >
                    <Clock className="w-5 h-5" />
                    <span className="font-semibold hidden sm:inline">{t('Pending')}</span>
                    {pendingBills.length > 0 && (
                        <span className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white shadow-sm ring-2 ring-white">
                            {pendingBills.length}
                        </span>
                    )}
                </button>

                <div className={`flex items-center space-x-2 px-4 py-2 rounded-full border transition-all duration-300 ${isScannerActive ? 'bg-green-100 border-green-200 text-green-700 shadow-sm dark:bg-green-900/30 dark:border-green-800 dark:text-green-400' : 'bg-gray-100 border-gray-200 text-gray-400 opacity-50 dark:bg-slate-800 dark:border-slate-700'}`}>
                    <div className="relative">
                        <ScanBarcode className="w-5 h-5" />
                        {isScannerActive && (
                            <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
                                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-green-500"></span>
                            </span>
                        )}
                    </div>
                </div>
            </div>
          </div>
          
          {/* Real-time Barcode Scanner Feedback Alert */}
          {scanFeedback && (
              <div className={`mb-4 p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg transition-all animate-in slide-in-from-top-2 fade-in duration-300 ${
                scanFeedback.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700/70 text-emerald-900 dark:text-emerald-200 shadow-emerald-500/10'
                  : 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-700/70 text-rose-900 dark:text-rose-200 shadow-rose-500/10'
              }`}>
                <div className="flex items-center space-x-3">
                  <div className={`p-2 rounded-xl shadow-sm shrink-0 ${scanFeedback.type === 'success' ? 'bg-emerald-500 text-white' : 'bg-rose-500 text-white'}`}>
                    {scanFeedback.type === 'success' ? <CheckCircle2 className="w-5 h-5" /> : <AlertCircle className="w-5 h-5" />}
                  </div>
                  <div>
                    <div className="flex items-center space-x-2 flex-wrap">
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

                <div className="flex items-center gap-2 flex-wrap sm:shrink-0">
                  {scanFeedback.type === 'error' && unrecognizedBarcode ? (
                    <>
                      <button
                        onClick={() => setIsQuickPairModalOpen(true)}
                        className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-sm transition-all flex items-center space-x-1.5 active:scale-95"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        <span>{settings.language === 'sw' ? '⚡ Oanisha na Bidhaa' : '⚡ Pair with Product'}</span>
                      </button>
                      <button
                        onClick={() => setIsQuickCreateModalOpen(true)}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-sm transition-all flex items-center space-x-1.5 active:scale-95"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{settings.language === 'sw' ? '+ Sajili Mpya' : '+ Quick Register'}</span>
                      </button>
                    </>
                  ) : scanFeedback.quantity ? (
                    <div className="text-right shrink-0">
                      <span className="inline-block px-3 py-1 bg-emerald-600 text-white text-xs font-bold rounded-full shadow-sm">
                        {settings.language === 'sw' ? 'Idadi Kwenye Kikapu' : 'Cart Qty'}: {scanFeedback.quantity}
                      </span>
                    </div>
                  ) : null}

                  <button
                    onClick={() => {
                      setScanFeedback(null);
                      setUnrecognizedBarcode('');
                    }}
                    className="p-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-black/5 dark:hover:bg-white/10 rounded-lg transition-colors ml-1"
                    title={settings.language === 'sw' ? 'Ondoa' : 'Dismiss'}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
          )}

          {/* Persistent Quick Pair Banner when unrecognized barcode was scanned */}
          {!scanFeedback && unrecognizedBarcode && (
              <div className="mb-4 p-3.5 rounded-2xl border bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700/60 text-amber-950 dark:text-amber-200 shadow-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-in fade-in">
                <div className="flex items-center space-x-3">
                  <div className="p-2 rounded-xl bg-amber-500 text-white shadow-sm shrink-0">
                    <ScanBarcode className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center space-x-2">
                      <span className="font-bold text-sm">
                        {settings.language === 'sw' ? 'Barcode haijaunganishwa na bidhaa' : 'Unassigned Barcode'}:
                      </span>
                      <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-amber-200 dark:bg-amber-900/60 text-amber-900 dark:text-amber-100">
                        {unrecognizedBarcode}
                      </span>
                    </div>
                    <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                      {settings.language === 'sw' ? 'Chagua bidhaa ya kuunganisha au sajili mpya hapa bila kuondoka kwenye POS.' : 'Select a product to pair or register a new product without leaving POS.'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                  <button
                    onClick={() => setIsQuickPairModalOpen(true)}
                    className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-sm transition-all flex items-center space-x-1.5 active:scale-95"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>{settings.language === 'sw' ? '⚡ Oanisha na Bidhaa' : '⚡ Pair with Product'}</span>
                  </button>
                  <button
                    onClick={() => setIsQuickCreateModalOpen(true)}
                    className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-sm transition-all flex items-center space-x-1.5 active:scale-95"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{settings.language === 'sw' ? '+ Sajili Mpya' : '+ Quick Register'}</span>
                  </button>
                  <button
                    onClick={() => setUnrecognizedBarcode('')}
                    className="p-1.5 text-amber-700 dark:text-amber-400 hover:bg-amber-200/60 dark:hover:bg-amber-900/50 rounded-lg transition-colors"
                    title="Funga"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
          )}

          {/* Controls Bar */}
          <div className="flex flex-col space-y-3 sm:space-y-0 sm:flex-row sm:space-x-3 items-center">
              <div className="relative flex-1 w-full">
                  <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                      {isScannerActive ? <Zap className="h-5 w-5 text-emerald-500 animate-pulse" /> : <Search className="h-5 w-5 text-gray-400" />}
                  </div>
                  <input
                      ref={searchInputRef}
                      type="text"
                      placeholder={
                          isScannerActive
                              ? (settings.businessType === 'PHARMACY'
                                  ? (settings.language === 'sw' ? "Scan barcode au tafuta dawa / generic name..." : "Scan barcode or search medicine / generic name...")
                                  : (settings.language === 'sw' ? "Scan barcode au tafuta bidhaa hapa..." : "Scan barcode or search products..."))
                              : (settings.businessType === 'PHARMACY'
                                  ? (settings.language === 'sw' ? "Tafuta jina la dawa au generic name..." : "Search medicine or generic name...")
                                  : t('Search products'))
                      }
                      className={`block w-full pl-11 pr-11 py-3 border-none rounded-xl text-gray-900 dark:text-white placeholder-gray-500 focus:ring-2 transition-all outline-none ${
                          isScannerActive 
                              ? 'bg-white dark:bg-slate-800 ring-2 ring-emerald-500 shadow-lg shadow-emerald-500/10' 
                              : 'bg-[#E3E3E8] dark:bg-slate-800 focus:bg-white dark:focus:bg-slate-700 focus:ring-primary'
                      }`}
                      value={search}
                      onChange={handleSearchChange}
                      onKeyDown={handleKeyDown}
                      onPaste={handlePaste}
                      autoFocus
                  />
                  {search ? (
                      <button
                          onClick={() => setSearch('')}
                          className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                      >
                          <X className="w-4 h-4" />
                      </button>
                  ) : (
                      <button
                          type="button"
                          onClick={() => setIsCameraScannerOpen(true)}
                          className="absolute inset-y-0 right-0 pr-3 flex items-center text-emerald-600 hover:text-emerald-500 dark:text-emerald-400 transition-colors"
                          title={settings.language === 'sw' ? 'Scan kwa Kamera ya Simu' : 'Scan with Mobile Camera'}
                      >
                          <Camera className="w-5 h-5" />
                      </button>
                  )}
              </div>
              
              <div className="flex w-full sm:w-auto gap-2">
                  {/* Camera Barcode Scanner Trigger Button */}
                  <button
                      onClick={() => setIsCameraScannerOpen(true)}
                      className="flex items-center justify-center space-x-1.5 px-3.5 py-3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl font-bold transition-all shadow-md active:scale-95 text-xs sm:text-sm"
                      title={settings.language === 'sw' ? 'Fungua Kamera ya Kuscan Barcode' : 'Open Camera Barcode Scanner'}
                  >
                      <Camera className="w-4 h-4" />
                      <span>{settings.language === 'sw' ? 'Kamera' : 'Camera'}</span>
                  </button>

                  <div className="relative group bg-white dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 overflow-hidden">
                      <select 
                          value={itemsPerPage} 
                          onChange={(e) => setItemsPerPage(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                          className="appearance-none bg-transparent text-gray-600 dark:text-gray-300 font-bold py-3 pl-4 pr-8 outline-none h-full cursor-pointer hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors text-sm"
                      >
                          <option value={10}>10</option>
                          <option value={20}>20</option>
                          <option value={30}>30</option>
                          <option value="all">All</option>
                      </select>
                      <ChevronDown className="w-4 h-4 text-gray-400 absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>

                  <div className="flex bg-white dark:bg-slate-800 p-1 rounded-xl border border-gray-200 dark:border-slate-700">
                      <button onClick={() => setViewMode('GRID')} className={`p-2 rounded-lg transition-all ${viewMode === 'GRID' ? 'bg-gray-100 dark:bg-slate-700 text-gray-900 dark:text-white shadow-sm' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'}`} title="Grid View"><LayoutGrid className="w-5 h-5" /></button>
                      <button onClick={() => setViewMode('LIST')} className={`p-2 rounded-lg transition-all ${viewMode === 'LIST' ? 'bg-gray-100 dark:bg-slate-700 text-gray-900 dark:text-white shadow-sm' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'}`} title="List View"><List className="w-5 h-5" /></button>
                  </div>

                  <button
                      onClick={() => setIsScannerActive(!isScannerActive)}
                      className={`flex-1 sm:flex-none flex items-center justify-center space-x-2 px-4 py-3 rounded-xl font-bold transition-all shadow-sm active:scale-95 ${
                          isScannerActive 
                              ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 hover:bg-black dark:hover:bg-gray-100' 
                              : 'bg-white dark:bg-slate-800 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-700 border border-gray-200 dark:border-slate-700'
                      }`}
                      title={settings.language === 'sw' ? 'Hali ya Handheld/USB Scanner' : 'Handheld/USB Scanner mode'}
                  >
                      <ScanBarcode className="w-5 h-5" />
                      <span className="hidden sm:inline">{isScannerActive ? t('Stop') : t('Scan')}</span>
                  </button>
              </div>
          </div>
          
          {/* Category Pills - Horizontal Scroll */}
          <div className="flex space-x-3 mt-4 overflow-x-auto pb-2 scrollbar-hide">
                 <button onClick={() => setSelectedCategory('all')} className={`px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap transition-all ${selectedCategory === 'all' ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 shadow-lg' : 'bg-white dark:bg-slate-800 text-gray-500 dark:text-gray-400 shadow-sm hover:bg-gray-100 dark:hover:bg-slate-700'}`}>{t('All Items')}</button>
                 {categories.map(c => ( <button key={c.id} onClick={() => setSelectedCategory(c.id)} className={`px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap transition-all ${selectedCategory === c.id ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 shadow-lg' : 'bg-white dark:bg-slate-800 text-gray-500 dark:text-gray-400 shadow-sm hover:bg-gray-100 dark:hover:bg-slate-700'}`}>{c.name}</button> ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-3 sm:px-4 xl:px-6 2xl:px-8 pb-6">
          {viewMode === 'GRID' ? (
            <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 3xl:grid-cols-6 4xl:grid-cols-7 gap-2.5 sm:gap-3.5 xl:gap-5 pos-grid-compact">
                {displayProducts.map(product => {
                const posName = getPosDisplayName(product);
                return (
                <div key={product.id} onClick={() => addToCart(product)} className={`bg-white dark:bg-slate-800 p-3 rounded-2xl shadow-[0_2px_8px_rgba(0,0,0,0.04)] active:scale-95 transition-all cursor-pointer group flex flex-col ${((product.stock === 0 && product.trackStock !== false) || product.isAvailable === false) ? 'opacity-60 cursor-not-allowed' : 'hover:shadow-md'}`}>
                    <div className="aspect-square bg-gray-100 dark:bg-slate-700 rounded-xl mb-3 overflow-hidden relative">
                        <img src={product.imageUrl} alt={posName.fullLabel} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                        {product.trackStock !== false && product.stock < 10 && product.stock > 0 && <div className="absolute top-2 right-2 bg-orange-500/90 backdrop-blur-md text-white text-[10px] px-2 py-1 rounded-full font-bold uppercase tracking-wide">Low</div>}
                        {product.trackStock !== false && product.stock === 0 && <div className="absolute inset-0 bg-black/40 flex items-center justify-center text-white font-bold backdrop-blur-sm">Sold Out</div>}
                        {product.isAvailable === false && <div className="absolute inset-0 bg-rose-900/80 flex items-center justify-center text-white font-black backdrop-blur-sm uppercase tracking-wide text-xs md:text-sm">{settings.language === 'sw' ? 'Kimeisha' : 'Sold Out'}</div>}
                        
                        {settings.holidayTheme && (product.stock > 0 || product.trackStock === false) && product.isAvailable !== false && (
                            <div className="absolute bottom-2 right-2 text-red-500 opacity-0 group-hover:opacity-100 transition-opacity">
                                <Gift className="w-4 h-4" />
                            </div>
                        )}
                    </div>
                    <div className="flex-1 flex flex-col justify-between px-1">
                        <div>
                            <h3 className="font-semibold text-gray-900 dark:text-white leading-tight mb-0.5 text-sm md:text-base line-clamp-2">{posName.primary}</h3>
                            {posName.secondary && (
                                <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 line-clamp-1 mb-1">
                                    {posName.secondary}
                                </p>
                            )}
                        </div>
                        <div className="flex justify-between items-end mt-2">
                            <span className="font-bold text-gray-900 dark:text-white text-base md:text-lg">{formatPrice(product.price)}</span>
                            <span className="text-[10px] md:text-xs font-semibold text-gray-400 dark:text-gray-500 bg-gray-50 dark:bg-slate-900 px-2 py-1 rounded-md">
                                {product.isAvailable === false ? (settings.language === 'sw' ? 'Kimeisha' : 'Sold Out') : (product.trackStock !== false ? `${product.stock} ${settings.language === 'sw' ? 'zimebaki' : 'left'}` : (settings.language === 'sw' ? 'Kipo Tayari' : 'Always Ready'))}
                            </span>
                        </div>
                    </div>
                </div>
                );
                })}
            </div>
          ) : (
            <div className="space-y-3">
                {displayProducts.map(product => {
                    const posName = getPosDisplayName(product);
                    return (
                    <div key={product.id} onClick={() => addToCart(product)} className={`flex items-center p-3 bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-transparent hover:border-blue-100 dark:hover:border-blue-900 hover:shadow-md cursor-pointer transition-all group ${((product.stock === 0 && product.trackStock !== false) || product.isAvailable === false) ? 'opacity-60 grayscale' : ''}`}>
                        <div className="w-14 h-14 bg-gray-100 dark:bg-slate-700 rounded-xl overflow-hidden shrink-0 relative">
                             <img src={product.imageUrl} className="w-full h-full object-cover" />
                             {product.stock === 0 && product.trackStock !== false && <div className="absolute inset-0 bg-black/50 flex items-center justify-center text-[10px] text-white font-bold">SOLD</div>}
                             {product.isAvailable === false && <div className="absolute inset-0 bg-rose-900/80 flex items-center justify-center text-[10px] text-white font-black uppercase tracking-wide">{settings.language === 'sw' ? 'MEISHA' : 'OUT'}</div>}
                        </div>
                        <div className="flex-1 ml-4">
                            <h3 className="font-bold text-gray-900 dark:text-white text-sm md:text-base">{posName.primary}</h3>
                            {posName.secondary && (
                                <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                                    Generic: {posName.secondary}
                                </p>
                            )}
                            <div className="flex items-center space-x-2 mt-0.5">
                                <span className="text-xs text-gray-400 font-mono">SKU: {product.sku}</span>
                                {product.trackStock !== false && product.stock < 10 && product.stock > 0 && <span className="text-[10px] bg-orange-100 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400 px-1.5 py-0.5 rounded font-bold">Low Stock</span>}
                            </div>
                        </div>
                        <div className="text-right flex items-center space-x-4 md:space-x-6">
                            <div className="text-right"><p className="font-bold text-gray-900 dark:text-white text-sm md:text-base">{formatPrice(product.price)}</p></div>
                            <div className={`hidden md:block px-3 py-1 rounded-lg text-xs font-bold ${product.isAvailable === false ? 'bg-red-50 dark:bg-red-950/20 text-red-600 dark:text-red-400 border border-red-100 dark:border-red-900/30' : (product.trackStock !== false ? (product.stock < 10 ? 'bg-orange-100 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400' : 'bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400') : 'bg-[#E4F2FF] dark:bg-blue-900/30 text-blue-600 dark:text-blue-400')}`}>
                                {product.isAvailable === false ? (settings.language === 'sw' ? 'Kimeisha' : 'Sold Out') : (product.trackStock !== false ? product.stock : (settings.language === 'sw' ? 'Kipo Tayari' : 'Always Ready'))}
                            </div>
                            <div className="w-8 h-8 rounded-full bg-gray-50 dark:bg-slate-700 flex items-center justify-center group-hover:bg-blue-50 dark:group-hover:bg-blue-900 group-hover:text-blue-600 transition-colors"><Plus className="w-4 h-4" /></div>
                        </div>
                    </div>
                    );
                })}
            </div>
          )}
          
          {/* Pagination Footer */}
          {itemsPerPage !== 'all' && filteredProducts.length > 0 && (
            <div className="flex justify-center items-center space-x-4 mt-8 pb-4">
                <button 
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                    className="p-2 rounded-full bg-white dark:bg-slate-800 shadow-sm border border-gray-200 dark:border-slate-700 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors"
                >
                    <ChevronLeft className="w-5 h-5 text-gray-600 dark:text-gray-300" />
                </button>
                <span className="font-bold text-gray-600 dark:text-gray-300 text-sm bg-white dark:bg-slate-800 px-4 py-2 rounded-full shadow-sm border border-gray-200 dark:border-slate-700">
                    Page {currentPage} of {totalPages}
                </span>
                <button 
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    disabled={currentPage === totalPages}
                    className="p-2 rounded-full bg-white dark:bg-slate-800 shadow-sm border border-gray-200 dark:border-slate-700 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50 dark:hover:bg-slate-700 transition-colors"
                >
                    <ChevronRight className="w-5 h-5 text-gray-600 dark:text-gray-300" />
                </button>
            </div>
          )}
        </div>
      </div>

      {/* Floating Cart Button for Mobile */}
      <div className="lg:hidden fixed bottom-6 right-6 z-40">
          <button 
            onClick={() => setIsCartSidebarOpen(true)}
            className="bg-primary text-white p-4 rounded-full shadow-2xl flex items-center gap-2 relative transition-all active:scale-95"
            style={{ backgroundColor: settings.accentColor }}
          >
              <ShoppingBag className="w-6 h-6" />
              <span className="font-bold">{cart.reduce((acc, i) => acc + i.quantity, 0)}</span>
          </button>
      </div>

      {/* Mobile Cart Slider/Drawer */}
      {isCartSidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-sm animate-in fade-in duration-200">
           {/* Click backdrop to close */}
           <div className="absolute inset-0" onClick={() => setIsCartSidebarOpen(false)} />
           <div className="relative bg-white dark:bg-slate-900 w-full max-w-[420px] h-full shadow-2xl flex flex-col z-10 animate-in slide-in-from-right duration-200">
               {/* Drawer Header */}
               <div className="p-4 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center bg-gray-50/70 dark:bg-slate-850">
                   <div className="flex items-center space-x-2 min-w-0">
                       <h2 className="text-lg font-black text-gray-900 dark:text-white truncate">
                           {settings.language === 'sw' ? 'Kikapu cha Mauzo' : t('Current Order')}
                       </h2>
                       <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-black bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-300 border border-blue-200 dark:border-blue-800 shrink-0">
                           {totalItemCount} {settings.language === 'sw' ? (totalItemCount === 1 ? 'kitu' : 'vitu') : (totalItemCount === 1 ? 'item' : 'items')}
                       </span>
                   </div>
                   <div className="flex items-center space-x-2 shrink-0">
                       {cart.length > 0 && (
                           <span className="text-xs font-bold text-gray-600 dark:text-gray-300 bg-white dark:bg-slate-800 px-2 py-1 rounded-md border border-gray-200 dark:border-slate-700 shadow-xs">
                               {settings.language === 'sw' ? 'Jumla' : 'Qty'}: <strong className="text-blue-600 dark:text-blue-400">{totalQuantityCount}</strong>
                           </span>
                       )}
                       <button onClick={() => setIsCartSidebarOpen(false)} className="w-8 h-8 flex items-center justify-center bg-white dark:bg-slate-800 rounded-full shadow-xs text-gray-500 dark:text-gray-400 hover:text-gray-900"><X className="w-5 h-5"/></button>
                   </div>
               </div>
               
               {/* Customer selection */}
               {currentPendingSale && (
                   <div className="mx-4 mb-4 p-3 bg-blue-50 dark:bg-blue-950/20 rounded-xl border border-blue-100 dark:border-blue-900/30 flex justify-between items-center animate-in slide-in-from-top-2">
                       <div className="flex items-center space-x-2">
                           <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
                           <span className="text-xs font-semibold text-blue-700 dark:text-blue-300">
                               {settings.language === 'sw' 
                                 ? `Hariri Bili #${currentPendingSale.id}` 
                                 : `Editing Bill #${currentPendingSale.id}`}
                               {currentPendingSale.tableNumber ? ` (${currentPendingSale.tableNumber})` : ''}
                           </span>
                       </div>
                       <button 
                           onClick={() => {
                               setCurrentPendingSale(null);
                               setCart([]);
                               setTableNumber('');
                               setSelectedCustomer('');
                           }}
                           className="text-[10px] bg-blue-100 hover:bg-blue-200 dark:bg-blue-900/40 dark:hover:bg-blue-900/60 text-blue-800 dark:text-blue-200 px-2 py-1 rounded-md font-bold transition-colors"
                       >
                           {settings.language === 'sw' ? 'Ghairi' : 'Cancel'}
                       </button>
                   </div>
               )}
               <div className="p-4 bg-white dark:bg-slate-900 border-b border-gray-100 dark:border-slate-800">
                  <POSCustomerSelector
                     selectedCustomerId={selectedCustomer}
                     onSelectCustomer={setSelectedCustomer}
                  />

                  {/* Business Specific Configuration Fields */}
                  {settings.businessType === 'RESTAURANT' && (
                      <div className="mt-3 p-3 bg-orange-50/50 dark:bg-orange-950/20 border border-orange-100 dark:border-orange-900/30 rounded-xl space-y-3 animate-in fade-in">
                          <div className="flex bg-[#F5F5F7] dark:bg-slate-800 p-1 rounded-xl">
                               <button
                                   type="button"
                                   onClick={() => setDiningOption('DINE_IN')}
                                   className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${diningOption === 'DINE_IN' ? 'bg-orange-500 text-white shadow-sm' : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'}`}
                               >
                                   {t('Dine-In')}
                               </button>
                               <button
                                   type="button"
                                   onClick={() => setDiningOption('TAKE_AWAY')}
                                   className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${diningOption === 'TAKE_AWAY' ? 'bg-orange-500 text-white shadow-sm' : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'}`}
                               >
                                   {t('Take-Away')}
                               </button>
                          </div>
                  
                          {diningOption === 'DINE_IN' && (
                               <div className="relative animate-in slide-in-from-top-1 duration-250">
                                   <select 
                                       value={tableNumber} 
                                       onChange={(e) => setTableNumber(e.target.value)}
                                       className="block w-full px-3 py-2.5 bg-[#F5F5F7] dark:bg-slate-800 border-none rounded-xl text-xs font-semibold text-gray-900 dark:text-white outline-none cursor-pointer"
                                   >
                                       <option value="">-- {t('Select Table')} --</option>
                                       {Array.from({ length: 20 }).map((_, i) => (
                                           <option key={i} value={`Table ${i + 1}`}>
                                               {settings.language === 'sw' ? `Meza namba ${i + 1}` : `Table ${i + 1}`}
                                           </option>
                                       ))}
                                       <option value="VIP Meza">{settings.language === 'sw' ? 'VIP Meza' : 'VIP Table'}</option>
                                   </select>
                               </div>
                          )}
                      </div>
                  )}
                  
                  {settings.businessType === 'PHARMACY' && (
                      <div className="mt-3 p-3 bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/30 rounded-xl space-y-3 animate-in fade-in">
                          <label className="flex items-center space-x-2 cursor-pointer">
                              <input 
                                  type="checkbox" 
                                  checked={prescriptionChecked} 
                                  onChange={(e) => setPrescriptionChecked(e.target.checked)} 
                                  className="w-4 h-4 text-emerald-600 border-gray-300 rounded focus:ring-emerald-500" 
                              />
                              <span className="text-xs font-bold text-gray-700 dark:text-gray-300">
                                  {t('Prescription Verified')}
                              </span>
                          </label>
                  
                          {prescriptionChecked && (
                               <div className="space-y-2 animate-in fade-in duration-200">
                                   <input 
                                       type="text" 
                                       placeholder={t('Doctor Name')} 
                                       value={prescriptionDoctor} 
                                       onChange={(e) => setPrescriptionDoctor(e.target.value)} 
                                       className="block w-full px-3 py-2 bg-[#F5F5F7] dark:bg-slate-800 border-none rounded-xl text-xs font-medium text-gray-900 dark:text-white placeholder-gray-400 outline-none animate-in slide-in-from-top-1" 
                                   />
                                   <input 
                                       type="text" 
                                       placeholder={t('Dosage Instructions')} 
                                       value={dosageInstructions} 
                                       onChange={(e) => setDosageInstructions(e.target.value)} 
                                       className="block w-full px-3 py-2 bg-[#F5F5F7] dark:bg-[#F5F5F7] dark:bg-slate-800 border-none rounded-xl text-xs font-medium text-gray-900 dark:text-white placeholder-gray-400 outline-none animate-in slide-in-from-top-1" 
                                   />
                               </div>
                          )}
                      </div>
                  )}

                  {settings.businessType === 'CAR_WASH' && (
                      <div className="mt-3 p-3 bg-cyan-50/60 dark:bg-cyan-950/25 border border-cyan-100 dark:border-cyan-900/40 rounded-2xl space-y-2.5 animate-in fade-in">
                          <div className="space-y-1">
                              <div className="flex items-center justify-between text-xs font-bold text-cyan-900 dark:text-cyan-200">
                                  <span className="flex items-center gap-1.5">
                                      <Car className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                                      <span>{settings.language === 'sw' ? 'Namba ya Gari' : 'Vehicle Plate No.'}</span>
                                  </span>
                                  {settings.carWashRequirePlateNumber && (
                                      <span className="text-[10px] text-red-500 font-extrabold">* {settings.language === 'sw' ? 'Inahitajika' : 'Required'}</span>
                                  )}
                              </div>
                              <input
                                  type="text"
                                  value={vehiclePlateNumber}
                                  onChange={(e) => setVehiclePlateNumber(e.target.value.toUpperCase())}
                                  placeholder={settings.language === 'sw' ? 'Mfano: T 123 ABC' : 'e.g. T 123 ABC'}
                                  className="block w-full px-3 py-2 bg-white dark:bg-slate-800 border border-cyan-200/80 dark:border-cyan-900/60 rounded-xl text-xs font-black tracking-wider uppercase text-cyan-950 dark:text-white placeholder-gray-400 outline-none focus:ring-2 focus:ring-cyan-500"
                              />
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                              <div>
                                  <label className="text-[10px] font-bold text-gray-500 dark:text-gray-400 block mb-0.5">
                                      {settings.language === 'sw' ? 'Aina ya Chombo' : 'Vehicle Type'}
                                  </label>
                                  <select
                                      value={vehicleType}
                                      onChange={(e) => setVehicleType(e.target.value as VehicleType)}
                                      className="block w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-cyan-200/80 dark:border-cyan-900/60 rounded-xl text-xs font-semibold text-gray-900 dark:text-white outline-none cursor-pointer"
                                  >
                                      <option value="SALOON">{settings.language === 'sw' ? 'Saloon (Ndogo)' : 'Saloon / Sedan'}</option>
                                      <option value="SUV">{settings.language === 'sw' ? 'SUV / 4x4 (Kubwa)' : 'SUV / 4x4'}</option>
                                      <option value="BODABODA">{settings.language === 'sw' ? 'Pikipiki (Bodaboda)' : 'Motorcycle'}</option>
                                      <option value="BAJAJ">{settings.language === 'sw' ? 'Bajaji (Tricycle)' : 'Bajaj / Tricycle'}</option>
                                      <option value="MINIBUS">{settings.language === 'sw' ? 'Daladala / Coaster' : 'Minibus / Van'}</option>
                                      <option value="TRUCK">{settings.language === 'sw' ? 'Lori / Scania / Bus' : 'Truck / Heavy Bus'}</option>
                                  </select>
                              </div>

                              <div>
                                  <label className="text-[10px] font-bold text-gray-500 dark:text-gray-400 block mb-0.5">
                                      {settings.language === 'sw' ? 'Kituo cha Osha' : 'Wash Bay'}
                                  </label>
                                  <select
                                      value={washBay}
                                      onChange={(e) => setWashBay(e.target.value)}
                                      className="block w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-cyan-200/80 dark:border-cyan-900/60 rounded-xl text-xs font-semibold text-gray-900 dark:text-white outline-none cursor-pointer"
                                  >
                                      {Array.from({ length: settings.carWashBaysCount || 4 }).map((_, i) => (
                                          <option key={i} value={`Bay ${i + 1}`}>
                                              {settings.language === 'sw' ? `Kituo ${i + 1} (Bay ${i + 1})` : `Bay ${i + 1}`}
                                          </option>
                                      ))}
                                  </select>
                              </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                              <div>
                                  <label className="text-[10px] font-bold text-gray-500 dark:text-gray-400 block mb-0.5">
                                      {settings.language === 'sw' ? 'Muoshaji' : 'Washer Staff'}
                                  </label>
                                  <select
                                      value={washerStaffName}
                                      onChange={(e) => setWasherStaffName(e.target.value)}
                                      className="block w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-cyan-200/80 dark:border-cyan-900/60 rounded-xl text-xs font-medium text-gray-900 dark:text-white outline-none appearance-none"
                                  >
                                      <option value="">{settings.language === 'sw' ? 'Chagua Muoshaji' : 'Select Washer'}</option>
                                      {users.filter(u => u.role === UserRole.CAR_WASH_STAFF).map(washer => (
                                          <option key={washer.id} value={washer.name}>{washer.name}</option>
                                      ))}
                                  </select>
                              </div>

                              <div>
                                  <label className="text-[10px] font-bold text-gray-500 dark:text-gray-400 block mb-0.5">
                                      {settings.language === 'sw' ? 'Hali' : 'Status'}
                                  </label>
                                  <select
                                      value={washStatus}
                                      onChange={(e) => setWashStatus(e.target.value as WashStatus)}
                                      className="block w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-cyan-200/80 dark:border-cyan-900/60 rounded-xl text-xs font-semibold text-gray-900 dark:text-white outline-none cursor-pointer"
                                  >
                                      <option value="WAITING">{settings.language === 'sw' ? 'Inasubiri' : 'Waiting'}</option>
                                      <option value="WASHING">{settings.language === 'sw' ? 'Inaosha' : 'Washing'}</option>
                                      <option value="DRYING">{settings.language === 'sw' ? 'Inakausha/Vacuum' : 'Drying/Vacuum'}</option>
                                      <option value="COMPLETED">{settings.language === 'sw' ? 'Tayari' : 'Completed'}</option>
                                      <option value="DELIVERED">{settings.language === 'sw' ? 'Imekabidhiwa' : 'Delivered'}</option>
                                  </select>
                              </div>
                          </div>

                          <div>
                              <input
                                  type="text"
                                  value={vehicleModel}
                                  onChange={(e) => setVehicleModel(e.target.value)}
                                  placeholder={settings.language === 'sw' ? 'Muundo / Rangi (Mfano: Spacio Nyeupe)' : 'Model / Color notes (optional)'}
                                  className="block w-full px-2.5 py-1.5 bg-white/80 dark:bg-slate-800/80 border border-cyan-200/60 dark:border-cyan-900/40 rounded-xl text-xs text-gray-800 dark:text-gray-200 placeholder-gray-400 outline-none"
                              />
                          </div>
                      </div>
                  )}
               </div>

               {/* Cart items list with custom scrollbar */}
               <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-cart-scrollbar min-h-0">
                 {cart.length === 0 ? (
                   <div className="h-full flex flex-col items-center justify-center text-gray-300 dark:text-slate-700 space-y-4">
                       <div className="w-20 h-20 bg-gray-50 dark:bg-slate-850 rounded-full flex items-center justify-center">
                           <ShoppingBag className="w-10 h-10 text-gray-300 dark:text-slate-600" />
                       </div>
                       <p className="font-medium text-lg text-gray-400">{t('Basket is empty')}</p>
                   </div>
                 ) : (
                   cart.map(item => {
                     const posName = getPosDisplayName(item);
                     return (
                     <div key={item.id} className="flex flex-col p-3 bg-white dark:bg-slate-800 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-sm gap-3">
                       <div className="flex justify-between items-start min-w-0">
                         <div className="flex-1 min-w-0">
                           <h4 className="font-semibold text-gray-900 dark:text-white text-sm truncate">{posName.primary}</h4>
                           {posName.secondary && (
                             <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 truncate">{posName.secondary}</p>
                           )}
                           <div className="flex items-center space-x-2 mt-0.5">
                              <p className="text-xs text-gray-500 dark:text-gray-400 font-medium">{formatPrice(item.price)}</p>
                              {item.discount && item.discount > 0 ? <span className="text-[10px] bg-red-50 dark:bg-red-900/30 text-red-500 dark:text-red-400 px-1.5 rounded-md font-bold">-{item.discountType === 'AMOUNT' ? formatPrice(item.discount) : `${item.discount}%`}</span> : null}
                           </div>
                         </div>
                         <button onClick={() => removeFromCart(item.id)} className="w-7 h-7 flex items-center justify-center text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 hover:text-red-500 rounded-full transition-colors"><Trash2 className="w-4 h-4" /></button>
                       </div>
                       
                       <div className="flex items-center justify-between gap-2 border-t border-gray-50 dark:border-slate-700/50 pt-2">
                          <div className="flex items-center space-x-1 bg-gray-50 dark:bg-slate-750 rounded-lg p-0.5 border border-gray-100 dark:border-slate-700">
                             <button onClick={() => toggleDiscountType(item.id)} className="text-[10px] text-gray-500 dark:text-gray-400 font-bold px-1.5 py-1 rounded hover:bg-gray-200 dark:hover:bg-slate-700 transition-colors">
                                 {item.discountType === 'AMOUNT' ? 'T' : '%'}
                             </button>
                             <input type="number" min="0" className="w-12 bg-transparent text-xs text-right outline-none font-medium pr-1 text-gray-900 dark:text-white" placeholder="0" value={item.discount || ''} onChange={(e) => updateDiscount(item.id, parseFloat(e.target.value) || 0)} />
                          </div>

                          <div className="flex items-center space-x-1 bg-[#F5F5F7] dark:bg-slate-755 rounded-lg p-1">
                             <button onClick={() => updateQuantity(item.id, -1)} className="w-7 h-7 flex items-center justify-center bg-white dark:bg-slate-800 rounded-md shadow-sm text-gray-600 dark:text-gray-300 hover:text-black dark:hover:text-white transition-colors"><Minus className="w-3 h-3" /></button>
                             <input 
                               type="number" 
                               min={item.allowDecimal ? "0.01" : "1"} 
                               step={item.allowDecimal ? "any" : "1"}
                               className="text-sm font-bold w-12 text-center text-[#007AFF] bg-transparent border-none outline-none focus:ring-0 p-0 font-mono" 
                               value={item.quantity === 0 ? '' : item.quantity} 
                               onChange={(e) => updateDirectQuantity(item.id, e.target.value)} 
                             />
                             <button onClick={() => updateQuantity(item.id, 1)} className="w-7 h-7 flex items-center justify-center bg-white dark:bg-slate-800 rounded-md shadow-sm text-gray-600 dark:text-gray-300 hover:text-black dark:hover:text-white transition-colors"><Plus className="w-3 h-3" /></button>
                          </div>
                       </div>

                       {/* Quick Weighing Presets for Retail / Tanzania POS */}
                       <div className={`flex flex-wrap gap-1 border-t border-gray-50 dark:border-slate-700/30 pt-1.5 justify-end ${item.allowDecimal ? '' : 'hidden'}`}>
                         <button 
                           type="button"
                           onClick={() => updateDirectQuantity(item.id, '0.25')} 
                           className="px-1.5 py-0.5 bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/20 dark:hover:bg-blue-900/40 rounded text-[9px] font-bold text-[#007AFF] dark:text-blue-300 transition-colors cursor-pointer"
                         >
                           Robo (0.25)
                         </button>
                         <button 
                           type="button"
                           onClick={() => updateDirectQuantity(item.id, '0.5')} 
                           className="px-1.5 py-0.5 bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/20 dark:hover:bg-blue-900/40 rounded text-[9px] font-bold text-[#007AFF] dark:text-blue-300 transition-colors cursor-pointer"
                         >
                           Nusu (0.50)
                         </button>
                         <button 
                           type="button"
                           onClick={() => updateDirectQuantity(item.id, '1.5')} 
                           className="px-1.5 py-0.5 bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/20 dark:hover:bg-blue-900/40 rounded text-[9px] font-bold text-[#007AFF] dark:text-blue-300 transition-colors cursor-pointer"
                         >
                           Kilo 1.5
                         </button>
                         <button 
                           type="button"
                           onClick={() => updateDirectQuantity(item.id, '2.5')} 
                           className="px-1.5 py-0.5 bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/20 dark:hover:bg-blue-900/40 rounded text-[9px] font-bold text-[#007AFF] dark:text-blue-300 transition-colors cursor-pointer"
                         >
                           Kilo 2.5
                         </button>
                       </div>
                     </div>
                     );
                   })
                 )}
               </div>

               {/* Cart Summary & CTA */}
               <div className="p-4 bg-white dark:bg-slate-900 border-t border-gray-100 dark:border-slate-800 shadow-[0_-4px_20px_rgba(0,0,0,0.05)]">
                 <div className="space-y-2 mb-4">
                   <div className="flex justify-between text-gray-500 dark:text-gray-400 text-sm"><span>{t('Subtotal')}</span><span>{formatPrice(cartTotal)}</span></div>
                   <div className="flex justify-between text-gray-500 dark:text-gray-400 text-sm items-center">
                     <div className="flex items-center space-x-2"><span>{t('Tax')} (18%)</span><button onClick={() => setApplyTax(!applyTax)} className={`relative inline-flex h-4 w-7 rounded-full transition-colors ${applyTax ? 'bg-primary' : 'bg-gray-200'}`}><span className={`inline-block h-3 w-3 transform rounded-full bg-white transition ${applyTax ? 'translate-x-3' : 'translate-x-0'}`} /></button></div>
                     <span>{formatPrice(tax)}</span>
                   </div>
                   {exchangeCredit > 0 && <div className="flex justify-between items-center bg-purple-50 dark:bg-purple-900/20 p-2 rounded-lg border border-purple-100 dark:border-purple-800"><div className="flex items-center space-x-2 text-purple-700 dark:text-purple-300"><RotateCcw className="w-3.5 h-3.5" /><span className="text-xs font-bold uppercase">Exchange Credit</span></div><span className="text-sm font-bold text-purple-700 dark:text-purple-300">-{formatPrice(exchangeCredit)}</span></div>}
                   <div className="flex justify-between text-gray-900 dark:text-white font-bold text-xl pt-2 border-t"><span>{t('Total Due')}</span><span>{formatPrice(finalTotal)}</span></div>
                 </div>

                 <div className="grid grid-cols-2 gap-2 mb-3">
                    <button 
                      onClick={() => { handleCreateDocument('INVOICE'); setIsCartSidebarOpen(false); }} 
                      disabled={cart.length === 0} 
                      className="p-3 bg-indigo-50 dark:bg-indigo-900/20 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 font-semibold rounded-xl text-xs flex items-center justify-center transition-colors disabled:opacity-50"
                    >
                        <FileText className="w-4 h-4 mr-1" />
                        <span>{t('Save Invoice')}</span>
                    </button>
                    <button 
                      onClick={() => { handleCreateDocument('DELIVERY'); setIsCartSidebarOpen(false); }} 
                      disabled={cart.length === 0} 
                      className="p-3 bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-600 dark:text-gray-300 font-semibold rounded-xl text-xs flex items-center justify-center transition-colors disabled:opacity-50"
                    >
                        <Truck className="w-4 h-4 mr-1" />
                        <span>{t('Delivery Note')}</span>
                    </button>
                 </div>

                 <button 
                   onClick={() => { setIsCartSidebarOpen(false); openPaymentModal(); }} 
                   disabled={cart.length === 0} 
                   className="w-full bg-primary hover:brightness-110 text-white py-3.5 rounded-xl font-bold text-md flex items-center justify-center space-x-2 shadow-lg"
                   style={{ backgroundColor: settings.accentColor }}
                 >
                     <CreditCard className="w-5 h-5" />
                     <span>{t('Charge')} {formatPrice(finalTotal)}</span>
                 </button>
               </div>
           </div>
        </div>
      )}

      {/* Cart Sidebar - Hidden on small screens, visible on LG+ */}
      <div className="hidden lg:flex lg:w-[300px] xl:w-[350px] 2xl:w-[400px] 3xl:w-[440px] 4xl:w-[480px] pos-cart-widescreen bg-white dark:bg-slate-900 border-l border-gray-200 dark:border-slate-800 flex-col h-full shadow-2xl z-30 relative">
        <div className="p-4 sm:p-5 bg-white dark:bg-slate-900 border-b border-gray-100 dark:border-slate-800">
          <div className="flex items-center justify-between mb-4">
              <div className="flex items-center space-x-2 min-w-0">
                  <h2 className="text-xl font-black text-gray-900 dark:text-white tracking-tight truncate">
                    {settings.language === 'sw' ? 'Kikapu cha Mauzo' : t('Current Order')}
                  </h2>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-black bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-300 border border-blue-200 dark:border-blue-800 shrink-0">
                    {totalItemCount} {settings.language === 'sw' ? (totalItemCount === 1 ? 'kitu' : 'vitu') : (totalItemCount === 1 ? 'item' : 'items')}
                  </span>
              </div>
              <div className="flex items-center space-x-1.5 shrink-0">
                {cart.length > 0 && (
                  <span className="text-xs font-bold text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-slate-800 px-2 py-1 rounded-md border border-gray-200 dark:border-slate-700">
                    {settings.language === 'sw' ? 'Jumla' : 'Qty'}: <strong className="text-blue-600 dark:text-blue-400">{totalQuantityCount}</strong>
                  </span>
                )}
                <div className={`px-2.5 py-1 rounded-full text-xs font-bold ${cart.length > 0 ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300' : 'bg-gray-100 text-gray-500 dark:bg-slate-800 dark:text-gray-400'}`}>
                  {cart.length > 0 ? (settings.language === 'sw' ? 'Hai' : t('Active')) : (settings.language === 'sw' ? 'Tupu' : t('Empty'))}
                </div>
              </div>
          </div>

          {currentPendingSale && (
              <div className="mb-4 p-3 bg-blue-50 dark:bg-blue-950/20 rounded-xl border border-blue-100 dark:border-blue-900/30 flex justify-between items-center animate-in slide-in-from-top-2">
                  <div className="flex items-center space-x-2">
                      <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
                      <span className="text-xs font-semibold text-blue-700 dark:text-blue-300">
                          {settings.language === 'sw' 
                            ? `Hariri Bili #${currentPendingSale.id}` 
                            : `Editing Bill #${currentPendingSale.id}`}
                          {currentPendingSale.tableNumber ? ` (${currentPendingSale.tableNumber})` : ''}
                      </span>
                  </div>
                  <button 
                      onClick={() => {
                          setCurrentPendingSale(null);
                          setCart([]);
                          setTableNumber('');
                          setSelectedCustomer('');
                      }}
                      className="text-[10px] bg-blue-100 hover:bg-blue-200 dark:bg-blue-900/40 dark:hover:bg-blue-900/60 text-blue-800 dark:text-blue-200 px-2 py-1 rounded-md font-bold transition-colors"
                  >
                      {settings.language === 'sw' ? 'Ghairi' : 'Cancel'}
                  </button>
              </div>
          )}
          
          <POSCustomerSelector 
             selectedCustomerId={selectedCustomer}
             onSelectCustomer={setSelectedCustomer}
          />

          {/* Business Specific Configuration Fields */}
          {settings.businessType === 'RESTAURANT' && (
              <div className="mt-3 p-3 bg-orange-50/50 dark:bg-orange-950/20 border border-orange-100 dark:border-orange-900/30 rounded-xl space-y-3 animate-in fade-in">
                  <div className="flex bg-[#F5F5F7] dark:bg-slate-800 p-1 rounded-xl">
                       <button
                           type="button"
                           onClick={() => setDiningOption('DINE_IN')}
                           className={`flex-1 py-1 text-xs font-bold rounded-lg transition-all ${diningOption === 'DINE_IN' ? 'bg-orange-500 text-white shadow-sm' : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'}`}
                       >
                           {t('Dine-In')}
                       </button>
                       <button
                           type="button"
                           onClick={() => setDiningOption('TAKE_AWAY')}
                           className={`flex-1 py-1 text-xs font-bold rounded-lg transition-all ${diningOption === 'TAKE_AWAY' ? 'bg-orange-500 text-white shadow-sm' : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'}`}
                       >
                           {t('Take-Away')}
                       </button>
                  </div>

                  {diningOption === 'DINE_IN' && (
                       <div className="relative animate-in slide-in-from-top-1 duration-250">
                           <select 
                               value={tableNumber} 
                               onChange={(e) => setTableNumber(e.target.value)}
                               className="block w-full px-3 py-2 bg-[#F5F5F7] dark:bg-slate-800 border-none rounded-xl text-xs font-semibold text-gray-900 dark:text-white outline-none cursor-pointer"
                           >
                               <option value="">-- {t('Select Table')} --</option>
                               {Array.from({ length: 20 }).map((_, i) => (
                                   <option key={i} value={`Table ${i + 1}`}>
                                       {settings.language === 'sw' ? `Meza namba ${i + 1}` : `Table ${i + 1}`}
                                   </option>
                               ))}
                               <option value="VIP Meza">{settings.language === 'sw' ? 'VIP Meza' : 'VIP Table'}</option>
                           </select>
                       </div>
                  )}
              </div>
          )}

          {settings.businessType === 'PHARMACY' && (
              <div className="mt-3 p-3 bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/30 rounded-xl space-y-3 animate-in fade-in">
                  <label className="flex items-center space-x-2 cursor-pointer">
                      <input 
                          type="checkbox" 
                          checked={prescriptionChecked} 
                          onChange={(e) => setPrescriptionChecked(e.target.checked)} 
                          className="w-4 h-4 text-emerald-600 border-gray-300 rounded focus:ring-emerald-500" 
                      />
                      <span className="text-xs font-bold text-gray-700 dark:text-gray-300">
                          {t('Prescription Verified')}
                      </span>
                  </label>

                  {prescriptionChecked && (
                       <div className="space-y-2 animate-in fade-in duration-200">
                            <input 
                                type="text" 
                                placeholder={settings.language === 'sw' ? 'Namba ya Cheti (Prescription No)' : 'Prescription Number'} 
                                value={prescriptionNumber} 
                                onChange={(e) => setPrescriptionNumber(e.target.value)} 
                                className="block w-full px-3 py-2 bg-[#F5F5F7] dark:bg-slate-800 border-none rounded-xl text-xs font-medium text-gray-900 dark:text-white placeholder-gray-400 outline-none animate-in slide-in-from-top-1" 
                            />
                            <input 
                                type="text" 
                                placeholder={settings.language === 'sw' ? 'Jina la Daktari (Doctor Name)' : 'Doctor Name'} 
                                value={prescriptionDoctor} 
                                onChange={(e) => setPrescriptionDoctor(e.target.value)} 
                                className="block w-full px-3 py-2 bg-[#F5F5F7] dark:bg-slate-800 border-none rounded-xl text-xs font-medium text-gray-900 dark:text-white placeholder-gray-400 outline-none animate-in slide-in-from-top-1" 
                            />
                            <input 
                                type="text" 
                                placeholder={settings.language === 'sw' ? 'Hospitali / Kituo cha Afya' : 'Hospital / Health Center'} 
                                value={prescriptionHospital} 
                                onChange={(e) => setPrescriptionHospital(e.target.value)} 
                                className="block w-full px-3 py-2 bg-[#F5F5F7] dark:bg-slate-800 border-none rounded-xl text-xs font-medium text-gray-900 dark:text-white placeholder-gray-400 outline-none animate-in slide-in-from-top-1" 
                            />
                            <div className="flex flex-col gap-1">
                                <label className="text-[10px] text-gray-400 font-bold uppercase tracking-wider pl-1 mt-1">
                                    {settings.language === 'sw' ? 'Tarehe ya Cheti' : 'Prescription Date'}
                                </label>
                                <input 
                                    type="date" 
                                    value={prescriptionDate} 
                                    onChange={(e) => setPrescriptionDate(e.target.value)} 
                                    className="block w-full px-3 py-2 bg-[#F5F5F7] dark:bg-slate-800 border-none rounded-xl text-xs font-medium text-gray-900 dark:text-white placeholder-gray-400 outline-none animate-in slide-in-from-top-1" 
                                />
                            </div>
                            <input 
                                type="text" 
                                placeholder={settings.language === 'sw' ? 'Maelekezo ya Matumizi (Dosage)' : 'Dosage Instructions'} 
                                value={dosageInstructions} 
                                onChange={(e) => setDosageInstructions(e.target.value)} 
                                className="block w-full px-3 py-2 bg-[#F5F5F7] dark:bg-slate-800 border-none rounded-xl text-xs font-medium text-gray-900 dark:text-white placeholder-gray-400 outline-none animate-in slide-in-from-top-1" 
                            />
                       </div>
                  )}
              </div>
          )}

          {settings.businessType === 'CAR_WASH' && (
              <div className="mt-2 p-2 bg-cyan-50/60 dark:bg-cyan-950/25 border border-cyan-100 dark:border-cyan-900/40 rounded-xl space-y-1.5 animate-in fade-in">
                  <div className="flex items-center justify-between text-[11px] font-bold text-cyan-900 dark:text-cyan-200 px-1">
                      <span className="flex items-center gap-1.5">
                          <Car className="w-3 h-3 text-cyan-600 dark:text-cyan-400" />
                          <span>{settings.language === 'sw' ? 'Taarifa za Gari' : 'Vehicle Details'}</span>
                      </span>
                      {settings.carWashRequirePlateNumber && (
                          <span className="text-[9px] text-red-500 font-extrabold">* {settings.language === 'sw' ? 'Inahitajika' : 'Required'}</span>
                      )}
                  </div>
                  
                  {isAddingVehicleType ? (
                      <div className="flex items-center gap-1.5 p-1.5 bg-white dark:bg-slate-900 border border-cyan-300 dark:border-cyan-700 rounded-lg animate-in fade-in">
                          <input
                              type="text"
                              autoFocus
                              placeholder={settings.language === 'sw' ? 'Aina ya chombo (mf. Trekta, Canter)...' : 'New vehicle type (e.g. Tractor)...'}
                              value={newVehicleTypeName}
                              onChange={(e) => setNewVehicleTypeName(e.target.value)}
                              onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                      e.preventDefault();
                                      handleSaveNewVehicleType();
                                  } else if (e.key === 'Escape') {
                                      setIsAddingVehicleType(false);
                                      setNewVehicleTypeName('');
                                  }
                              }}
                              className="flex-1 min-w-0 px-2 py-1 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded text-xs font-bold text-gray-900 dark:text-white outline-none focus:ring-1 focus:ring-cyan-500"
                          />
                          <button
                              type="button"
                              onClick={handleSaveNewVehicleType}
                              className="px-2.5 py-1 bg-cyan-600 hover:bg-cyan-700 text-white rounded text-[11px] font-bold cursor-pointer transition-colors shrink-0"
                          >
                              {settings.language === 'sw' ? 'Weka' : 'Save'}
                          </button>
                          <button
                              type="button"
                              onClick={() => {
                                  setIsAddingVehicleType(false);
                                  setNewVehicleTypeName('');
                              }}
                              className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded cursor-pointer shrink-0"
                              title={settings.language === 'sw' ? 'Ghairi' : 'Cancel'}
                          >
                              <X className="w-3.5 h-3.5" />
                          </button>
                      </div>
                  ) : (
                      <div className="flex gap-1.5">
                          <input
                              type="text"
                              value={vehiclePlateNumber}
                              onChange={(e) => setVehiclePlateNumber(e.target.value.toUpperCase())}
                              placeholder={settings.language === 'sw' ? 'Namba (T123ABC)' : 'Plate (T123ABC)'}
                              className="block w-[42%] px-2 py-1.5 bg-white dark:bg-slate-800 border border-cyan-200/80 dark:border-cyan-900/60 rounded-lg text-xs font-black tracking-wider uppercase text-cyan-950 dark:text-white placeholder-gray-400 outline-none focus:ring-1 focus:ring-cyan-500"
                          />
                          <div className="flex items-center gap-1 w-[58%]">
                              <select
                                  value={vehicleType}
                                  onChange={(e) => {
                                      if (e.target.value === '__ADD_NEW__') {
                                          setIsAddingVehicleType(true);
                                      } else {
                                          setVehicleType(e.target.value as VehicleType);
                                      }
                                  }}
                                  className="block flex-1 min-w-0 px-1.5 py-1.5 bg-white dark:bg-slate-800 border border-cyan-200/80 dark:border-cyan-900/60 rounded-lg text-[11px] font-semibold text-gray-900 dark:text-white outline-none cursor-pointer"
                              >
                                  <option value="SALOON">{settings.language === 'sw' ? 'Saloon/Ndogo' : 'Saloon/Sedan'}</option>
                                  <option value="SUV">{settings.language === 'sw' ? 'SUV/4x4' : 'SUV/4x4'}</option>
                                  <option value="BODABODA">{settings.language === 'sw' ? 'Pikipiki/Bodaboda' : 'Motorcycle'}</option>
                                  <option value="BAJAJ">{settings.language === 'sw' ? 'Bajaji' : 'Tricycle'}</option>
                                  <option value="MINIBUS">{settings.language === 'sw' ? 'Daladala' : 'Minibus'}</option>
                                  <option value="TRUCK">{settings.language === 'sw' ? 'Lori' : 'Truck'}</option>
                                  {customVehicleTypeList.map((type) => (
                                      <option key={type} value={type}>{type}</option>
                                  ))}
                                  {vehicleType && !['SALOON', 'SUV', 'BODABODA', 'BAJAJ', 'MINIBUS', 'TRUCK'].includes(vehicleType) && !customVehicleTypeList.includes(vehicleType) && (
                                      <option value={vehicleType}>{vehicleType}</option>
                                  )}
                                  <option value="__ADD_NEW__" className="text-cyan-600 dark:text-cyan-400 font-bold">
                                      + {settings.language === 'sw' ? 'Ongeza Aina Mpya...' : 'Add New Type...'}
                                  </option>
                              </select>
                              <button
                                  type="button"
                                  onClick={() => setIsAddingVehicleType(true)}
                                  className="p-1.5 bg-cyan-100 hover:bg-cyan-200 dark:bg-cyan-900/50 dark:hover:bg-cyan-800 text-cyan-800 dark:text-cyan-200 rounded-lg shrink-0 transition-colors cursor-pointer"
                                  title={settings.language === 'sw' ? 'Ongeza Aina ya Chombo' : 'Add Vehicle Type'}
                              >
                                  <Plus className="w-3.5 h-3.5" />
                              </button>
                          </div>
                      </div>
                  )}

                  {isAddingBay && (
                      <div className="flex items-center gap-1.5 p-1.5 bg-white dark:bg-slate-900 border border-cyan-300 dark:border-cyan-700 rounded-lg animate-in fade-in">
                          <span className="text-[10px] font-bold text-cyan-800 dark:text-cyan-300 shrink-0">
                              {settings.language === 'sw' ? 'Bay Mpya:' : 'New Bay:'}
                          </span>
                          <input
                              type="text"
                              autoFocus
                              placeholder={settings.language === 'sw' ? 'Jina la kituo (mf. Bay 5, VIP Bay)...' : 'Bay name (e.g. Bay 5, VIP Bay)...'}
                              value={newBayName}
                              onChange={(e) => setNewBayName(e.target.value)}
                              onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                      e.preventDefault();
                                      handleSaveNewBay();
                                  } else if (e.key === 'Escape') {
                                      setIsAddingBay(false);
                                      setNewBayName('');
                                  }
                              }}
                              className="flex-1 min-w-0 px-2 py-1 bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded text-xs font-bold text-gray-900 dark:text-white outline-none focus:ring-1 focus:ring-cyan-500"
                          />
                          <button
                              type="button"
                              onClick={handleSaveNewBay}
                              className="px-2.5 py-1 bg-cyan-600 hover:bg-cyan-700 text-white rounded text-[11px] font-bold cursor-pointer transition-colors shrink-0"
                          >
                              {settings.language === 'sw' ? 'Weka' : 'Save'}
                          </button>
                          <button
                              type="button"
                              onClick={() => {
                                  setIsAddingBay(false);
                                  setNewBayName('');
                              }}
                              className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded cursor-pointer shrink-0"
                              title={settings.language === 'sw' ? 'Ghairi' : 'Cancel'}
                          >
                              <X className="w-3.5 h-3.5" />
                          </button>
                      </div>
                  )}

                  <div className="flex gap-1.5">
                      <select
                          value={washerStaffName}
                          onChange={(e) => setWasherStaffName(e.target.value)}
                          className="block w-[36%] px-1.5 py-1.5 bg-white dark:bg-slate-800 border border-cyan-200/80 dark:border-cyan-900/60 rounded-lg text-[10px] font-medium text-gray-900 dark:text-white outline-none"
                      >
                          <option value="">{settings.language === 'sw' ? 'Muoshaji' : 'Washer'}</option>
                          {users.filter(u => u.role === UserRole.CAR_WASH_STAFF).map(washer => (
                              <option key={washer.id} value={washer.name}>{washer.name}</option>
                          ))}
                      </select>
                      
                      <div className="flex items-center gap-1 w-[36%]">
                          <select
                              value={washBay}
                              onChange={(e) => {
                                  if (e.target.value === '__ADD_NEW_BAY__') {
                                      setIsAddingBay(true);
                                  } else {
                                      setWashBay(e.target.value);
                                  }
                              }}
                              className="block flex-1 min-w-0 px-1 py-1.5 bg-white dark:bg-slate-800 border border-cyan-200/80 dark:border-cyan-900/60 rounded-lg text-[10px] font-semibold text-gray-900 dark:text-white outline-none cursor-pointer"
                          >
                              {carWashBaysList.map((bay) => (
                                  <option key={bay} value={bay}>{bay}</option>
                              ))}
                              {washBay && !carWashBaysList.includes(washBay) && (
                                  <option value={washBay}>{washBay}</option>
                              )}
                              <option value="__ADD_NEW_BAY__" className="text-cyan-600 dark:text-cyan-400 font-bold">
                                  + {settings.language === 'sw' ? 'Ongeza Bay...' : 'Add Bay...'}
                              </option>
                          </select>
                          <button
                              type="button"
                              onClick={() => setIsAddingBay(true)}
                              className="p-1 bg-cyan-100 hover:bg-cyan-200 dark:bg-cyan-900/50 dark:hover:bg-cyan-800 text-cyan-800 dark:text-cyan-200 rounded-lg shrink-0 transition-colors cursor-pointer"
                              title={settings.language === 'sw' ? 'Ongeza Kituo / Bay' : 'Add Wash Bay'}
                          >
                              <Plus className="w-3 h-3" />
                          </button>
                      </div>

                      <select
                          value={washStatus}
                          onChange={(e) => setWashStatus(e.target.value as WashStatus)}
                          className="block w-[28%] px-1.5 py-1.5 bg-white dark:bg-slate-800 border border-cyan-200/80 dark:border-cyan-900/60 rounded-lg text-[10px] font-semibold text-gray-900 dark:text-white outline-none cursor-pointer"
                      >
                          <option value="WAITING">{settings.language === 'sw' ? 'Subiri' : 'Waiting'}</option>
                          <option value="WASHING">{settings.language === 'sw' ? 'Osha' : 'Washing'}</option>
                          <option value="DRYING">{settings.language === 'sw' ? 'Kausha' : 'Drying'}</option>
                          <option value="COMPLETED">{settings.language === 'sw' ? 'Tayari' : 'Completed'}</option>
                          <option value="DELIVERED">{settings.language === 'sw' ? 'Kabidhi' : 'Delivered'}</option>
                      </select>
                  </div>
                  <div>
                      <input
                          type="text"
                          value={vehicleModel}
                          onChange={(e) => setVehicleModel(e.target.value)}
                          placeholder={settings.language === 'sw' ? 'Rangi / Maelezo (Sio Lazima)' : 'Color notes (optional)'}
                          className="block w-full px-2 py-1 bg-white/80 dark:bg-slate-800/80 border border-cyan-200/60 dark:border-cyan-900/40 rounded-lg text-[10px] text-gray-800 dark:text-gray-200 placeholder-gray-400 outline-none"
                      />
                  </div>
                  {computedWasherCommission !== undefined && computedWasherCommission > 0 && (
                      <div className="flex items-center justify-between px-2.5 py-1.5 bg-cyan-100/70 dark:bg-cyan-950/50 border border-cyan-200 dark:border-cyan-800 rounded-xl text-[11px] font-semibold text-cyan-900 dark:text-cyan-200">
                          <span className="flex items-center gap-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                              {settings.language === 'sw' ? 'Kamisheni ya Muoshaji:' : 'Washer Commission:'}
                          </span>
                          <span className="font-mono font-bold text-xs text-cyan-700 dark:text-cyan-300">
                              {formatPrice(computedWasherCommission)}
                          </span>
                      </div>
                  )}
              </div>
          )}
        </div>

        {/* Desktop Cart items list with custom scrollbar */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-cart-scrollbar min-h-0">
          {cart.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-gray-300 dark:text-slate-700 space-y-4">
                <div className="w-20 h-20 bg-gray-50 dark:bg-slate-800 rounded-full flex items-center justify-center relative">
                    <ShoppingBag className="w-10 h-10 text-gray-300 dark:text-slate-600" />
                    {settings.holidayTheme && <Snowflake className="w-6 h-6 text-blue-200 absolute -top-1 -right-1" />}
                </div>
                <p className="font-medium text-lg text-gray-500 dark:text-gray-400">{t('Basket is empty')}</p>
                <p className="text-sm max-w-[200px] text-center text-gray-400 dark:text-gray-500">{settings.language === 'sw' ? 'Chagua bidhaa kutoka kwenye orodha kuanza mauzo.' : 'Select items from the grid or scan a barcode to start.'}</p>
            </div>
          ) : (
            cart.map(item => {
              const isDiscounted = item.discount && item.discount > 0;
              const effectivePrice = calculateItemPrice(item);
              const discountPercent = item.discountType === 'AMOUNT' 
                ? (item.price > 0 ? ((item.discount || 0) / item.price) * 100 : 0) 
                : (item.discount || 0);
              const discountAmount = item.discountType === 'AMOUNT' 
                ? (item.discount || 0) 
                : (item.price * ((item.discount || 0) / 100));
              const lineSavings = Math.max(0, (item.price - effectivePrice) * item.quantity);

              const posName = getPosDisplayName(item);
              return (
              <div key={item.id} className="flex flex-col p-3.5 bg-white dark:bg-slate-800 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-xs gap-2.5">
                <div className="flex justify-between items-start min-w-0">
                  <div className="flex-1 min-w-0 mr-2">
                    <h4 className="font-semibold text-gray-900 dark:text-white text-sm truncate">{posName.primary}</h4>
                    {posName.secondary && (
                      <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 truncate">{posName.secondary}</p>
                    )}
                    <div className="flex items-center flex-wrap gap-1.5 mt-0.5">
                       {isDiscounted ? (
                         <>
                           <span className="text-xs text-gray-400 line-through">{formatPrice(item.price)}</span>
                           <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">{formatPrice(effectivePrice)}</span>
                           <span className="text-[10px] bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 px-1.5 py-0.2 rounded font-bold">
                             -{item.discountType === 'AMOUNT' ? formatPrice(item.discount || 0) : `${item.discount}%`} ({discountPercent.toFixed(1).replace('.0', '')}%)
                           </span>
                         </>
                       ) : (
                         <p className="text-xs text-gray-500 dark:text-gray-400 font-medium">{formatPrice(item.price)}</p>
                       )}
                    </div>
                  </div>
                  <button onClick={() => removeFromCart(item.id)} className="w-8 h-8 flex items-center justify-center text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 hover:text-red-500 rounded-full transition-colors shrink-0"><Trash2 className="w-4 h-4" /></button>
                </div>
                
                <div className="flex flex-col gap-2 border-t border-gray-50 dark:border-slate-700/50 pt-2">
                   <div className="flex items-center justify-between gap-2">
                       {/* Discount Input & Live Percent Indicator */}
                       <div className="flex-1 flex items-center gap-1 bg-gray-50 dark:bg-slate-750 rounded-xl p-1 border border-gray-200/90 dark:border-slate-700 min-w-0">
                           <button 
                             type="button"
                             onClick={() => toggleDiscountType(item.id)}
                             className={`px-1.5 py-0.5 rounded-lg text-[10px] font-extrabold transition-all shrink-0 ${
                               item.discountType === 'AMOUNT' 
                                 ? 'bg-blue-500 text-white shadow-xs' 
                                 : 'bg-amber-500 text-white shadow-xs'
                             }`}
                             title={item.discountType === 'AMOUNT' ? (settings.language === 'sw' ? 'Hali ya Kiasi cha Fedha (Bofya kubadili %)' : 'Amount Mode') : (settings.language === 'sw' ? 'Hali ya Asilimia % (Bofya kubadili Kiasi)' : 'Percent Mode')}
                           >
                               {item.discountType === 'AMOUNT' ? (settings.language === 'sw' ? 'Kiasi' : 'Amt') : '%'}
                           </button>
                           <input 
                             type="number" 
                             min="0" 
                             max={item.discountType === 'PERCENT' ? 100 : item.price}
                             step={item.discountType === 'PERCENT' ? "1" : "100"}
                             className="w-full bg-transparent text-xs font-bold text-gray-900 dark:text-white outline-none px-1 placeholder-gray-400 min-w-0" 
                             placeholder={item.discountType === 'AMOUNT' ? (settings.language === 'sw' ? 'Kiasi' : '0 amt') : '0%'} 
                             value={item.discount === 0 || !item.discount ? '' : item.discount} 
                             onChange={(e) => updateDiscount(item.id, parseFloat(e.target.value) || 0)} 
                           />
                           {/* Live counterpart percentage / amount badge */}
                           <div className={`px-1.5 py-0.5 rounded-md text-[10px] font-black shrink-0 whitespace-nowrap ${
                             isDiscounted
                               ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300/80 dark:border-amber-700/60'
                               : 'bg-gray-200/70 dark:bg-slate-700 text-gray-400 dark:text-gray-500'
                           }`}>
                             {item.discountType === 'AMOUNT' ? (
                               <span>{discountPercent > 0 ? `${discountPercent.toFixed(1).replace('.0', '')}%` : '0%'}</span>
                             ) : (
                               <span>{discountAmount > 0 ? formatPrice(discountAmount) : '0'}</span>
                             )}
                           </div>
                           {isDiscounted ? (
                             <button 
                               type="button"
                               onClick={() => updateDiscount(item.id, 0)}
                               className="w-4 h-4 rounded-full flex items-center justify-center text-gray-400 hover:text-red-500 hover:bg-gray-200 dark:hover:bg-slate-600 transition-colors shrink-0"
                               title={settings.language === 'sw' ? 'Ondoa punguzo' : 'Clear discount'}
                             >
                               <X className="w-3 h-3" />
                             </button>
                           ) : null}
                       </div>

                       {/* Stepper */}
                       <div className="flex items-center space-x-1 bg-[#F5F5F7] dark:bg-slate-755 rounded-xl p-1 shrink-0 border border-gray-200/80 dark:border-slate-600">
                          <button onClick={() => updateQuantity(item.id, -1)} className="w-7 h-7 flex items-center justify-center bg-white dark:bg-slate-800 rounded-lg shadow-xs text-gray-600 dark:text-gray-300 hover:text-black dark:hover:text-white transition-colors active:scale-95"><Minus className="w-3 h-3" /></button>
                          <input 
                            type="number" 
                            min={item.allowDecimal ? "0.01" : "1"} 
                            step={item.allowDecimal ? "any" : "1"}
                            className="text-xs font-black w-10 text-center text-[#007AFF] bg-transparent border-none outline-none focus:ring-0 p-0 font-mono" 
                            value={item.quantity === 0 ? '' : item.quantity} 
                            onChange={(e) => updateDirectQuantity(item.id, e.target.value)} 
                          />
                          <button onClick={() => updateQuantity(item.id, 1)} className="w-7 h-7 flex items-center justify-center bg-white dark:bg-slate-800 rounded-lg shadow-xs text-gray-600 dark:text-gray-300 hover:text-black dark:hover:text-white transition-colors active:scale-95"><Plus className="w-3 h-3" /></button>
                       </div>
                   </div>

                   {/* Line Total & Savings */}
                   <div className="flex items-center justify-between text-[11px] px-1 text-gray-500 dark:text-gray-400">
                      <span>{settings.language === 'sw' ? 'Jumla ya Mstari:' : 'Line Total:'}</span>
                      <div className="flex items-center gap-1.5 font-bold">
                        {lineSavings > 0 && (
                          <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
                            ({settings.language === 'sw' ? 'Okoa' : 'Save'} {formatPrice(lineSavings)})
                          </span>
                        )}
                        <span className="text-gray-900 dark:text-white">{formatPrice(effectivePrice * item.quantity)}</span>
                      </div>
                   </div>
                </div>

                {/* Quick Weighing Presets for Retail / Tanzania POS - Split View */}
                {item.allowDecimal && (
                  <div className="flex flex-wrap gap-1 justify-end border-t border-gray-50 dark:border-slate-700/30 pt-1.5">
                    <button 
                      type="button"
                      onClick={() => updateDirectQuantity(item.id, '0.25')} 
                      className="px-1.5 py-0.5 bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/20 dark:hover:bg-blue-900/40 rounded text-[9px] font-bold text-[#007AFF] dark:text-blue-300 transition-colors cursor-pointer"
                    >
                      Robo (0.25)
                    </button>
                    <button 
                      type="button"
                      onClick={() => updateDirectQuantity(item.id, '0.5')} 
                      className="px-1.5 py-0.5 bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/20 dark:hover:bg-blue-900/40 rounded text-[9px] font-bold text-[#007AFF] dark:text-blue-300 transition-colors cursor-pointer"
                    >
                      Nusu (0.50)
                    </button>
                    <button 
                      type="button"
                      onClick={() => updateDirectQuantity(item.id, '1.5')} 
                      className="px-1.5 py-0.5 bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/20 dark:hover:bg-blue-900/40 rounded text-[9px] font-bold text-[#007AFF] dark:text-blue-300 transition-colors cursor-pointer"
                    >
                      Kilo 1.5
                    </button>
                    <button 
                      type="button"
                      onClick={() => updateDirectQuantity(item.id, '2.5')} 
                      className="px-1.5 py-0.5 bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/20 dark:hover:bg-blue-900/40 rounded text-[9px] font-bold text-[#007AFF] dark:text-blue-300 transition-colors cursor-pointer"
                    >
                      Kilo 2.5
                    </button>
                  </div>
                )}
              </div>
              );
            })
          )}
        </div>

        <div className="p-5 sm:p-6 bg-white dark:bg-slate-900 border-t border-gray-100 dark:border-slate-800 shadow-[0_-4px_20px_rgba(0,0,0,0.05)] z-10 shrink-0">
          <div className="space-y-2.5 mb-5">
            <div className="flex justify-between text-gray-500 dark:text-gray-400 text-sm font-medium"><span>{t('Subtotal')}</span><span>{formatPrice(cartTotal)}</span></div>
            
            {totalDiscountSum > 0 && (
              <div className="flex justify-between items-center text-emerald-600 dark:text-emerald-400 text-xs font-bold bg-emerald-50 dark:bg-emerald-950/30 px-2.5 py-1.5 rounded-lg border border-emerald-100 dark:border-emerald-900/30">
                <span className="flex items-center gap-1">
                  <Percent className="w-3.5 h-3.5" />
                  <span>{settings.language === 'sw' ? 'Jumla ya Punguzo' : 'Total Discount'}</span>
                </span>
                <span>-{formatPrice(totalDiscountSum)}</span>
              </div>
            )}

            <div className="flex justify-between text-gray-500 dark:text-gray-400 text-sm font-medium items-center">
              <div className="flex items-center space-x-2"><span>{t('Tax')} (18%)</span><button onClick={() => setApplyTax(!applyTax)} className={`relative inline-flex h-5 w-9 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${applyTax ? 'bg-primary' : 'bg-gray-200 dark:bg-slate-700'}`}><span className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${applyTax ? 'translate-x-4' : 'translate-x-0'}`} /></button></div>
              <span>{formatPrice(tax)}</span>
            </div>
            {exchangeCredit > 0 && <div className="flex justify-between items-center bg-purple-50 dark:bg-purple-900/20 p-2 rounded-lg border border-purple-100 dark:border-purple-800"><div className="flex items-center space-x-2 text-purple-700 dark:text-purple-300"><RotateCcw className="w-3.5 h-3.5" /><span className="text-xs font-bold uppercase">Exchange Credit</span></div><div className="flex items-center space-x-2"><span className="text-sm font-bold text-purple-700 dark:text-purple-300">-{formatPrice(exchangeCredit)}</span><button onClick={clearExchangeCredit} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"><X className="w-3 h-3"/></button></div></div>}
            <div className="flex justify-between text-gray-900 dark:text-white font-bold text-xl sm:text-2xl pt-3 border-t border-gray-100 dark:border-slate-800"><span>{t('Total Due')}</span><span>{formatPrice(finalTotal)}</span></div>
          </div>
          
          <div className="grid grid-cols-2 gap-2 mb-3">
              <button 
                onClick={() => handleCreateDocument('INVOICE')} 
                disabled={cart.length === 0} 
                className="col-span-1 flex items-center justify-center p-3 bg-indigo-50 dark:bg-indigo-900/20 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 font-semibold rounded-xl transition-colors disabled:opacity-50" 
                title="Save & Invoice"
              >
                  <FileText className="w-5 h-5 mr-2" />
                  <span className="text-xs">{t('Save Invoice')}</span>
              </button>
              <button 
                onClick={() => handleCreateDocument('DELIVERY')} 
                disabled={cart.length === 0} 
                className="col-span-1 flex items-center justify-center p-3 bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-600 dark:text-gray-300 font-semibold rounded-xl transition-colors disabled:opacity-50" 
                title="Delivery Note"
              >
                  <Truck className="w-5 h-5 mr-2" />
                  <span className="text-xs">{t('Delivery Note')}</span>
              </button>
          </div>

          <button onClick={() => openPaymentModal()} disabled={cart.length === 0} className="ios-btn w-full bg-primary hover:brightness-110 disabled:bg-gray-200 dark:disabled:bg-slate-800 disabled:text-gray-400 dark:disabled:text-slate-600 disabled:cursor-not-allowed text-white py-4 rounded-xl font-bold text-lg flex items-center justify-center space-x-2 shadow-lg shadow-blue-500/30"><CreditCard className="w-5 h-5" /><span>{t('Charge')} {formatPrice(finalTotal)}</span></button>
        </div>
      </div>

      {/* Payment Modal */}
      {isPaymentModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-md p-4 animate-in fade-in duration-200">
           <div className="bg-white dark:bg-slate-900 rounded-[2rem] w-full max-w-lg shadow-2xl overflow-hidden scale-100 zoom-in-95 duration-200 flex flex-col max-h-[90vh] overflow-y-auto">
              <div className="p-6 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center bg-gray-50/50 dark:bg-slate-800/50">
                  <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                      {currentPendingSale ? 'Pay Pending Invoice' : t('Payment')}
                  </h2>
                  <button onClick={() => setIsPaymentModalOpen(false)} className="w-8 h-8 flex items-center justify-center bg-white dark:bg-slate-800 rounded-full shadow-sm text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"><X className="w-5 h-5"/></button>
              </div>
              <div className="p-8 space-y-6">
                 {currentPendingSale && (
                     <div className="bg-blue-50 dark:bg-blue-900/20 p-3 rounded-xl text-blue-700 dark:text-blue-300 text-sm font-medium flex items-center justify-center">
                         Paying Invoice #{currentPendingSale.id}
                     </div>
                 )}
                 <div className="text-center">
                    <p className="text-gray-500 dark:text-gray-400 font-medium mb-1">{t('Total Due')}</p>
                    <p className="text-5xl font-bold text-gray-900 dark:text-white tracking-tight">{formatPrice(amountDue)}</p>
                    {exchangeCredit > 0 && !currentPendingSale && <p className="text-xs text-purple-600 dark:text-purple-400 font-bold mt-2 bg-purple-50 dark:bg-purple-900/30 inline-block px-3 py-1 rounded-full">After {formatPrice(exchangeCredit)} credit applied</p>}
                 </div>
                 
                 {!currentPendingSale && cart.length > 0 && (
                     <div className="lg:hidden bg-gray-50 dark:bg-slate-800 p-4 rounded-xl max-h-40 overflow-y-auto text-sm">
                         <p className="font-bold text-gray-500 dark:text-gray-400 mb-2 uppercase text-xs">Cart Summary</p>
                         {cart.map(item => (
                             <div key={item.id} className="flex justify-between py-1 border-b border-gray-100 dark:border-slate-700 last:border-0 text-gray-900 dark:text-white">
                                 <span>{item.quantity}x {getPosDisplayName(item).fullLabel}</span>
                                 <span>{formatPrice(calculateItemPrice(item) * item.quantity)}</span>
                             </div>
                         ))}
                     </div>
                 )}

                 <div className="grid grid-cols-4 gap-2">
                    <button onClick={() => setPaymentMethod(PaymentMethod.CASH)} className={`flex flex-col items-center justify-center p-3 rounded-xl border-2 transition-all ${paymentMethod === PaymentMethod.CASH ? 'border-primary bg-blue-50 dark:bg-blue-900/30 text-primary dark:text-white' : 'border-gray-100 dark:border-slate-800 hover:border-gray-200 dark:hover:border-slate-700 text-gray-600 dark:text-gray-400'}`}><Banknote className="w-5 h-5 mb-1" /><span className="text-[10px] font-bold uppercase">{t('Cash')}</span></button>
                    <button onClick={() => setPaymentMethod(PaymentMethod.CARD)} className={`flex flex-col items-center justify-center p-3 rounded-xl border-2 transition-all ${paymentMethod === PaymentMethod.CARD ? 'border-primary bg-blue-50 dark:bg-blue-900/30 text-primary dark:text-white' : 'border-gray-100 dark:border-slate-800 hover:border-gray-200 dark:hover:border-slate-700 text-gray-600 dark:text-gray-400'}`}><CreditCard className="w-5 h-5 mb-1" /><span className="text-[10px] font-bold uppercase">{t('Card')}</span></button>
                    <button onClick={() => setPaymentMethod(PaymentMethod.MOBILE)} className={`flex flex-col items-center justify-center p-3 rounded-xl border-2 transition-all ${paymentMethod === PaymentMethod.MOBILE ? 'border-primary bg-blue-50 dark:bg-blue-900/30 text-primary dark:text-white' : 'border-gray-100 dark:border-slate-800 hover:border-gray-200 dark:hover:border-slate-700 text-gray-600 dark:text-gray-400'}`}><Smartphone className="w-5 h-5 mb-1" /><span className="text-[10px] font-bold uppercase">{t('Mobile')}</span></button>
                    <button onClick={() => setPaymentMethod(PaymentMethod.DEBT)} className={`flex flex-col items-center justify-center p-3 rounded-xl border-2 transition-all ${paymentMethod === PaymentMethod.DEBT ? 'border-red-500 bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-white' : 'border-gray-100 dark:border-slate-800 hover:border-gray-200 dark:hover:border-slate-700 text-gray-600 dark:text-gray-400'}`}><Wallet className="w-5 h-5 mb-1" /><span className="text-[10px] font-bold uppercase">{settings.language === 'sw' ? 'Deni' : 'Debt'}</span></button>
                 </div>
                 {paymentMethod === PaymentMethod.MOBILE && (
                    <div className="space-y-3 bg-gray-50 dark:bg-slate-800 p-4 rounded-2xl border border-gray-100 dark:border-slate-700">
                        <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
                            {settings.language === 'sw' ? 'Chagua Huduma ya Malipo' : 'Select Mobile Money Channel'}
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                            {(settings.mobilePaymentChannels || ['Mpesa', 'Tigopesa', 'Halopesa', 'AirtelMoney']).map(channel => (
                                <button
                                    key={channel}
                                    type="button"
                                    onClick={() => setPaymentChannel(channel)}
                                    className={`px-3 py-2.5 text-xs font-bold rounded-xl border transition-all ${paymentChannel === channel ? 'bg-primary border-primary text-white shadow-sm font-extrabold scale-[1.02]' : 'bg-white dark:bg-slate-900 border-gray-105 dark:border-slate-705 text-gray-700 dark:text-gray-300 hover:border-gray-200'}`}
                                    style={{ 
                                        backgroundColor: paymentChannel === channel ? 'var(--primary-color)' : '',
                                        borderColor: paymentChannel === channel ? 'var(--primary-color)' : ''
                                    }}
                                >
                                    {channel}
                                </button>
                            ))}
                        </div>
                    </div>
                 )}

                 {paymentMethod === PaymentMethod.CARD && (
                    <div className="space-y-3 bg-gray-50 dark:bg-slate-800 p-4 rounded-2xl border border-gray-100 dark:border-slate-700">
                        <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
                            {settings.language === 'sw' ? 'Chagua Benki ya Kadi' : 'Select Card Provider'}
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                            {(settings.cardPaymentProviders || ['NMB', 'CRDB', 'NBC']).map(provider => (
                                <button
                                    key={provider}
                                    type="button"
                                    onClick={() => setPaymentChannel(provider)}
                                    className={`px-3 py-2.5 text-xs font-bold rounded-xl border transition-all ${paymentChannel === provider ? 'bg-primary border-primary text-white shadow-sm font-extrabold scale-[1.02]' : 'bg-white dark:bg-slate-900 border-gray-105 dark:border-slate-705 text-gray-700 dark:text-gray-300 hover:border-gray-200'}`}
                                    style={{ 
                                        backgroundColor: paymentChannel === provider ? 'var(--primary-color)' : '',
                                        borderColor: paymentChannel === provider ? 'var(--primary-color)' : ''
                                    }}
                                >
                                    {provider}
                                </button>
                            ))}
                        </div>
                    </div>
                 )}

                 {paymentMethod === PaymentMethod.CASH && (
                    <div className="space-y-4 bg-gray-50 dark:bg-slate-800 p-4 rounded-2xl border border-gray-100 dark:border-slate-700">
                        <div>
                            <label className="block text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-2">{t('Amount Tendered')}</label>
                            <input type="number" autoFocus value={tenderedAmount} onChange={(e) => setTenderedAmount(e.target.value)} className="w-full text-3xl font-bold bg-white dark:bg-slate-700 border-none rounded-xl px-4 py-3 focus:ring-2 focus:ring-primary outline-none text-gray-900 dark:text-white" placeholder={formatPrice(amountDue)} />
                        </div>
                        <div className="flex justify-between items-center pt-2">
                            <span className="text-sm font-semibold text-gray-500 dark:text-gray-400">{t('Change Due')}</span>
                            <span className={`text-xl font-bold ${changeDue < 0 ? 'text-red-500 dark:text-red-400' : 'text-green-600 dark:text-green-400'}`}>{formatPrice(Math.max(0, changeDue))}</span>
                        </div>
                    </div>
                 )}
                 <button onClick={handleProcessPayment} className="w-full bg-primary hover:brightness-110 text-white font-bold py-4 rounded-xl shadow-lg shadow-blue-500/30 transition-all ios-btn flex items-center justify-center space-x-2"><Check className="w-5 h-5" /><span>{t('Complete Sale')}</span></button>
              </div>
           </div>
        </div>
      )}

      {isPendingModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-md p-4 animate-in fade-in duration-200">
              <div className="bg-white dark:bg-slate-900 rounded-[2rem] w-full max-w-4xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
                  <div className="p-6 border-b border-gray-100 dark:border-slate-800 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-gray-50/50 dark:bg-slate-800/50">
                      <div>
                          <h2 className="text-xl font-bold text-gray-900 dark:text-white">{t('Pending Invoices')}</h2>
                          <p className="text-sm text-gray-500 dark:text-gray-400">Invoices generated but not yet paid</p>
                      </div>
                      <div className="flex items-center gap-3 w-full md:w-auto">
                          <div className="relative flex-1 md:w-64">
                              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                              <input 
                                  type="text" 
                                  placeholder={settings.language === 'sw' ? 'Tafuta Bili (Namba ya Ankara, Jina, au Meza)...' : 'Search Bill (Invoice #, Name, or Table)...'} 
                                  className="w-full pl-9 pr-4 py-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm focus:ring-2 focus:ring-primary outline-none text-gray-900 dark:text-white"
                                  value={pendingSearch}
                                  onChange={(e) => setPendingSearch(e.target.value)}
                                  autoFocus
                              />
                          </div>
                          <button onClick={() => setIsPendingModalOpen(false)} className="w-8 h-8 flex items-center justify-center bg-white dark:bg-slate-800 rounded-full shadow-sm text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white shrink-0"><X className="w-5 h-5"/></button>
                      </div>
                  </div>
                  
                  <div className="flex-1 overflow-y-auto p-0">
                      <table className="w-full text-left text-sm">
                          <thead className="bg-gray-50 dark:bg-slate-800 text-gray-500 dark:text-gray-400 font-semibold text-xs uppercase tracking-wider sticky top-0 z-10">
                              <tr>
                                  <th className="px-6 py-4">Date</th>
                                  <th className="px-6 py-4">Invoice #</th>
                                  <th className="px-6 py-4">Customer</th>
                                  {settings.businessType === 'RESTAURANT' && <th className="px-6 py-4">{settings.language === 'sw' ? 'Meza' : 'Table'}</th>}
                                  {settings.businessType === 'CAR_WASH' && <th className="px-6 py-4">{settings.language === 'sw' ? 'Chombo / Kituo' : 'Vehicle / Bay'}</th>}
                                  <th className="px-6 py-4 text-right">Amount</th>
                                  <th className="px-6 py-4 text-center">Actions</th>
                              </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                              {filteredPendingBills.length > 0 ? filteredPendingBills.map(bill => {
                                  const customerName = customers.find(c => c.id === bill.customerId)?.name || 'Guest';
                                  return (
                                      <tr key={bill.id} className="hover:bg-gray-50 dark:hover:bg-slate-800/50 transition-colors">
                                          <td className="px-6 py-4 text-gray-600 dark:text-gray-400">
                                              {new Date(bill.date).toLocaleDateString()} <span className="text-gray-400 text-xs ml-1">{new Date(bill.date).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</span>
                                          </td>
                                          <td className="px-6 py-4 font-mono font-bold text-gray-900 dark:text-white">#{bill.id}</td>
                                          <td className="px-6 py-4 text-gray-900 dark:text-white">
                                              <div className="font-bold">{customerName}</div>
                                              <div className="mt-2 space-y-1.5 pt-1.5 border-t border-gray-100 dark:border-slate-800 max-w-[280px]">
                                                  {bill.items.map((item, idx) => (
                                                      <div key={idx} className="flex flex-col text-[11px] pb-1.5 border-b border-dashed border-gray-155/35 dark:border-slate-800/40 last:border-0 last:pb-0">
                                                          <div className="font-semibold text-gray-800 dark:text-gray-200 truncate" title={item.productName}>{item.productName}</div>
                                                          <div className="flex justify-between text-[10px] text-gray-500 dark:text-gray-400 font-medium mt-0.5">
                                                              <span>{item.quantity} x {formatPrice(item.priceAtSale)}</span>
                                                              <span className="font-bold text-gray-750 dark:text-gray-300">{formatPrice(item.priceAtSale * item.quantity)}</span>
                                                          </div>
                                                      </div>
                                                  ))}
                                              </div>
                                          </td>
                                          {settings.businessType === 'RESTAURANT' && (
                                              <td className="px-6 py-4 text-orange-600 dark:text-orange-400 font-bold">
                                                  {bill.tableNumber || '-'}
                                              </td>
                                          )}
                                          {settings.businessType === 'CAR_WASH' && (
                                              <td className="px-6 py-4">
                                                  <div className="flex items-center gap-1.5 font-mono font-bold text-cyan-700 dark:text-cyan-400">
                                                      <Car className="w-3.5 h-3.5" />
                                                      <span>{bill.vehiclePlateNumber || '-'}</span>
                                                  </div>
                                                  <div className="text-[11px] text-gray-500 dark:text-gray-400 flex items-center gap-1.5 mt-0.5">
                                                      <span>{bill.bayNumber || 'Bay 1'}</span>
                                                      {bill.washerStaffName && <span>• {bill.washerStaffName}</span>}
                                                  </div>
                                              </td>
                                          )}
                                          <td className="px-6 py-4 text-right font-bold text-gray-900 dark:text-white">{formatPrice(bill.totalAmount)}</td>
                                          <td className="px-6 py-4 flex justify-center items-center gap-2">
                                              <button 
                                                onClick={() => {
                                                    setActiveTransaction(bill);
                                                    setDocumentMode('INVOICE');
                                                    setIsDocumentModalOpen(true);
                                                }}
                                                className="px-3 py-1.5 bg-gray-100 dark:bg-slate-700 hover:bg-gray-200 dark:hover:bg-slate-600 text-gray-600 dark:text-gray-300 rounded-lg text-xs font-bold transition-colors"
                                              >
                                                  Print Inv
                                              </button>
                                              
                                              <button 
                                                onClick={() => handleRecallPending(bill)}
                                                className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-xs font-bold transition-colors shadow-sm"
                                              >
                                                  {settings.language === 'sw' ? 'Ongeza' : 'Recall/Edit'}
                                              </button>

                                              <button 
                                                onClick={() => openPaymentModal(bill)}
                                                className="px-4 py-1.5 bg-green-600 hover:bg-green-700 text-white rounded-lg text-xs font-bold transition-colors shadow-sm"
                                              >
                                                  {t('Pay Now')}
                                              </button>
                                              <button 
                                                onClick={() => handleDeletePending(bill.id)}
                                                className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg transition-colors animate-all"
                                                title={t('Cancel Invoice')}
                                              >
                                                  <Trash2 className="w-4 h-4" />
                                              </button>
                                          </td>
                                      </tr>
                                  );
                              }) : (
                                  <tr>
                                      <td colSpan={settings.businessType === 'RESTAURANT' || settings.businessType === 'CAR_WASH' ? 6 : 5} className="p-12 text-center text-gray-400">
                                          {settings.language === 'sw' ? 'Hakuna bili inayosubiri.' : 'No pending bills found.'}
                                      </td>
                                  </tr>
                              )}
                          </tbody>
                      </table>
                  </div>
              </div>
          </div>
      )}

      {isDocumentModalOpen && activeTransaction && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-md p-4 animate-in fade-in duration-300">
              <div className="bg-white dark:bg-slate-900 rounded-[2rem] w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
                  <div className="p-4 border-b border-gray-100 dark:border-slate-800 flex justify-between items-center bg-gray-50 dark:bg-slate-800/50">
                      <div className="flex space-x-2">
                          <button onClick={() => setDocumentMode('RECEIPT')} disabled={activeTransaction.status === 'PENDING'} className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all disabled:opacity-30 ${documentMode === 'RECEIPT' ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 shadow-sm' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-slate-700'}`}>Receipt</button>
                          <button onClick={() => setDocumentMode('INVOICE')} className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${documentMode === 'INVOICE' ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 shadow-sm' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-slate-700'}`}>Invoice</button>
                          <button onClick={() => setDocumentMode('DELIVERY')} className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${documentMode === 'DELIVERY' ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 shadow-sm' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-slate-700'}`}>Delivery Note</button>
                      </div>
                      <button onClick={closeDocumentModal} className="w-8 h-8 flex items-center justify-center bg-gray-100 dark:bg-slate-800 rounded-full hover:bg-gray-200 dark:hover:bg-slate-700 text-gray-600 dark:text-gray-300"><X className="w-5 h-5" /></button>
                  </div>
                  
                  <div className="overflow-y-auto p-8 bg-gray-100/50 dark:bg-slate-900/50 flex-1">
                      <div id="receipt-print-area" className={`bg-white shadow-sm border border-gray-200 mx-auto dark:text-slate-900 ${settings.invoiceFormat === 'THERMAL' ? 'print-thermal' : 'print-a4'}`} style={{ width: (documentMode === 'RECEIPT' || settings.invoiceFormat === 'THERMAL') ? '320px' : '100%', maxWidth: (documentMode === 'RECEIPT' || settings.invoiceFormat === 'THERMAL') ? '320px' : '700px', minHeight: '400px', padding: (documentMode === 'RECEIPT' || settings.invoiceFormat === 'THERMAL') ? '1.25rem' : '3rem' }}>
                          {documentMode === 'RECEIPT' && (
                            <>
                                <div className="text-center mb-6 border-b border-gray-100 pb-4">
                                    {settings.logoUrl && <img src={settings.logoUrl} alt="Logo" className="h-10 mx-auto mb-2 object-contain" />}
                                    <h2 className="text-xl font-bold text-gray-900 uppercase tracking-wider">{settings.storeName}</h2>
                                    <p className="text-xs text-gray-500 mt-1">{settings.storeAddress}</p>
                                    <p className="text-xs text-gray-500">Tel: {settings.storePhone}</p>
                                    {settings.tinNumber && <p className="text-xs text-gray-500 font-mono mt-1">TIN: {settings.tinNumber}</p>}
                                    {activeTransaction.status === 'DEBT' && (
                                        <div className="mt-2 bg-red-100 dark:bg-red-950/40 text-red-700 dark:text-red-350 py-1.5 px-3 rounded-lg text-xs font-bold uppercase tracking-wider text-center border border-red-200">
                                            {settings.language === 'sw' ? 'Risiti ya Deni' : 'Debt Receipt'}
                                        </div>
                                    )}
                                </div>
                                <div className="mb-4 text-xs text-gray-600 space-y-1">
                                    <div className="flex justify-between"><span>Date:</span> <span>{new Date(activeTransaction.date).toLocaleDateString()}</span></div>
                                    <div className="flex justify-between"><span>Time:</span> <span>{new Date(activeTransaction.date).toLocaleTimeString()}</span></div>
                                    <div className="flex justify-between"><span>Order #:</span> <span className="font-mono">{activeTransaction.id}</span></div>
                                    <div className="flex justify-between"><span>Cashier:</span> <span>{activeTransaction.originalCashier || activeTransaction.cashierName}</span></div>
                                    {customerDetails && <div className="flex justify-between"><span>Customer:</span> <span>{customerDetails.name}</span></div>}
                                    {activeTransaction.diningOption && (
                                        <div className="flex justify-between border-t border-gray-100 pt-1 font-semibold text-orange-600 dark:text-orange-400">
                                            <span>Dining:</span>
                                            <span>{activeTransaction.diningOption === 'DINE_IN' ? t('Dine-In') : t('Take-Away')}</span>
                                        </div>
                                    )}
                                    {activeTransaction.tableNumber && (
                                        <div className="flex justify-between text-orange-600 dark:text-orange-400 font-semibold">
                                            <span>{t('Table Number')}:</span>
                                            <span>{activeTransaction.tableNumber}</span>
                                        </div>
                                    )}
                                    {activeTransaction.prescriptionChecked && (
                                        <div className="border-t border-emerald-100 dark:border-slate-850 pt-1.5 mt-1.5 space-y-1 bg-emerald-50/20 p-2 rounded-lg text-[11px] text-emerald-800 dark:text-emerald-300">
                                            <div className="font-bold text-center border-b border-emerald-100/35 pb-1 mb-1 flex justify-between items-center">
                                                <span>{settings.language === 'sw' ? 'Taarifa za Cheti' : 'Prescription Info'}</span>
                                                <span className="text-[9px] bg-emerald-105 text-emerald-805 px-1.5 py-0.5 rounded-full font-semibold uppercase">{settings.language === 'sw' ? 'Kimethibitishwa' : 'Verified'}</span>
                                            </div>
                                            {activeTransaction.prescriptionNumber && (
                                                <div className="flex justify-between">
                                                    <span className="opacity-85">{settings.language === 'sw' ? 'Namba ya Cheti:' : 'Prescription No:'}</span>
                                                    <span className="font-semibold font-mono">{activeTransaction.prescriptionNumber}</span>
                                                </div>
                                            )}
                                            {activeTransaction.prescriptionDoctor && (
                                                <div className="flex justify-between">
                                                    <span className="opacity-85">{settings.language === 'sw' ? 'Daktari:' : 'Doctor Name:'}</span>
                                                    <span className="font-semibold">{activeTransaction.prescriptionDoctor}</span>
                                                </div>
                                            )}
                                            {activeTransaction.prescriptionHospital && (
                                                <div className="flex justify-between">
                                                    <span className="opacity-85">{settings.language === 'sw' ? 'Hospitali:' : 'Hospital:'}</span>
                                                    <span className="font-semibold">{activeTransaction.prescriptionHospital}</span>
                                                </div>
                                            )}
                                            {activeTransaction.prescriptionDate && (
                                                <div className="flex justify-between">
                                                    <span className="opacity-85">{settings.language === 'sw' ? 'Tarehe ya Cheti:' : 'Prescription Date:'}</span>
                                                    <span className="font-semibold">{new Date(activeTransaction.prescriptionDate).toLocaleDateString()}</span>
                                                </div>
                                            )}
                                            {activeTransaction.dosageInstructions && (
                                                <div className="flex justify-between border-t border-emerald-100/35 pt-1 mt-1">
                                                    <span className="opacity-85">{settings.language === 'sw' ? 'Matumizi:' : 'Dosage Info:'}</span>
                                                    <span className="font-bold text-right">{activeTransaction.dosageInstructions}</span>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                    {activeTransaction.vehiclePlateNumber && (
                                        <div className="border-t border-cyan-100 dark:border-slate-800 pt-1.5 mt-1.5 space-y-1 bg-cyan-50/25 p-2 rounded-lg text-[11px] text-cyan-900 dark:text-cyan-300">
                                            <div className="font-bold text-center border-b border-cyan-100/50 pb-1 mb-1 flex justify-between items-center">
                                                <span>{settings.language === 'sw' ? 'Taarifa za Gari' : 'Vehicle Wash Details'}</span>
                                                <span className="text-[9px] bg-cyan-100 text-cyan-800 px-1.5 py-0.5 rounded font-bold uppercase">{activeTransaction.washStatus || 'WASHING'}</span>
                                            </div>
                                            <div className="flex justify-between font-mono font-bold">
                                                <span>{settings.language === 'sw' ? 'Namba ya Gari:' : 'Plate No:'}</span>
                                                <span>{activeTransaction.vehiclePlateNumber}</span>
                                            </div>
                                            {activeTransaction.vehicleType && (
                                                <div className="flex justify-between">
                                                    <span>{settings.language === 'sw' ? 'Aina:' : 'Vehicle Type:'}</span>
                                                    <span>{activeTransaction.vehicleType}</span>
                                                </div>
                                            )}
                                            {activeTransaction.bayNumber && (
                                                <div className="flex justify-between">
                                                    <span>{settings.language === 'sw' ? 'Kituo (Bay):' : 'Bay:'}</span>
                                                    <span>{activeTransaction.bayNumber}</span>
                                                </div>
                                            )}
                                            {activeTransaction.washerStaffName && (
                                                <div className="flex justify-between">
                                                    <span>{settings.language === 'sw' ? 'Muoshaji:' : 'Washer:'}</span>
                                                    <span>{activeTransaction.washerStaffName}</span>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                                <div className="border-t border-b border-dashed border-gray-300 py-2 mb-4">
                                    <table className="w-full text-xs">
                                        <thead>
                                            <tr className="text-left text-gray-500 border-b border-dashed border-gray-300">
                                                <th className="py-2 font-semibold">Item</th>
                                                <th className="py-2 text-center font-semibold w-12">Qty</th>
                                                <th className="py-2 text-right font-semibold w-16">Unit</th>
                                                <th className="py-2 text-right font-semibold w-16">Total</th>
                                            </tr>
                                        </thead>
                                        <tbody className="text-gray-800">
                                            {activeTransaction.items.map((item, idx) => (
                                                <tr key={idx}>
                                                    <td className="py-1 pr-1 align-top">
                                                        <span className="font-medium">{item.productName}</span>
                                                        {item.discount && item.discount > 0 ? <span className="block text-[9px] text-gray-500">Disc: {item.discount}%</span> : null}
                                                    </td>
                                                    <td className="py-1 text-center align-top">{item.quantity}</td>
                                                    <td className="py-1 text-right align-top text-gray-600">{formatPrice(item.priceAtSale)}</td>
                                                    <td className="py-1 text-right align-top font-bold">{formatPrice(item.priceAtSale * item.quantity)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                                <div className="space-y-1 mb-6 text-xs text-gray-800">
                                    <div className="flex justify-between font-bold text-sm"><span>TOTAL</span><span>{formatPrice(activeTransaction.totalAmount)}</span></div>
                                    {activeTransaction.creditApplied && activeTransaction.creditApplied > 0 && <div className="flex justify-between text-gray-500"><span>Exchange Credit</span><span>-{formatPrice(activeTransaction.creditApplied)}</span></div>}
                                    {activeTransaction.status === 'DEBT' ? (
                                        <div className="mt-2 bg-red-100 dark:bg-red-950/40 text-red-700 dark:text-red-350 py-1.5 px-3 rounded-lg text-xs font-bold uppercase tracking-wider text-center border border-red-250">
                                            {settings.language === 'sw' ? 'DENI HALIJALIPWA' : 'UNPAID DEBT'}
                                        </div>
                                    ) : (
                                        <>
                                            <div className="flex justify-between text-gray-500 pt-2"><span>Paid via {activeTransaction.paymentMethod}</span><span>{formatPrice(activeTransaction.amountTendered || activeTransaction.totalAmount)}</span></div>
                                            <div className="flex justify-between text-gray-500"><span>Change</span><span>{formatPrice(activeTransaction.change || 0)}</span></div>
                                        </>
                                    )}
                                </div>
                                <div className="text-center text-[10px] text-gray-400"><p>Thank you for your business!</p></div>
                            </>
                          )}
                          {documentMode === 'INVOICE' && (
                              settings.invoiceFormat === 'THERMAL' ? (
                                  <div className="text-gray-950 font-mono text-xs leading-normal">
                                      <div className="text-center mb-4 border-b border-dashed border-gray-300 pb-2">
                                          {settings.logoUrl && <img src={settings.logoUrl} alt="Logo" className="h-10 mx-auto mb-1 object-contain" />}
                                          <h2 className="text-sm font-bold uppercase tracking-wider">{settings.storeName}</h2>
                                          <p className="text-[10px] text-gray-500">{settings.storeAddress}</p>
                                          <p className="text-[10px] text-gray-500">Tel: {settings.storePhone}</p>
                                          {settings.tinNumber && <p className="text-[10px] text-gray-500">TIN: {settings.tinNumber}</p>}
                                          <div className="mt-2 border-t border-dashed border-gray-200 pt-1">
                                              <span className="text-xs font-bold uppercase tracking-wide px-2 py-0.5 bg-gray-100 rounded">
                                                {settings.language === 'sw' ? 'ANKARA / INVOICE' : 'INVOICE'}
                                              </span>
                                          </div>
                                      </div>

                                      <div className="mb-4 text-[10px] text-gray-700 space-y-1">
                                          <div className="flex justify-between"><span>Invoice #:</span> <span className="font-mono font-semibold">#{activeTransaction.id}</span></div>
                                          <div className="flex justify-between"><span>Date:</span> <span>{new Date(activeTransaction.date).toLocaleDateString()}</span></div>
                                          <div className="flex justify-between"><span>Time:</span> <span>{new Date(activeTransaction.date).toLocaleTimeString()}</span></div>
                                          <div className="flex justify-between"><span>Cashier:</span> <span>{activeTransaction.originalCashier || activeTransaction.cashierName}</span></div>
                                          <div className="flex justify-between"><span>Status:</span> <span className="font-bold underline">{activeTransaction.status === 'PENDING' ? 'UNPAID / HAIJALIPWA' : 'PAID / IMELIPWA'}</span></div>
                                          
                                          <div className="border-t border-dashed border-gray-200 mt-2 pt-2">
                                              <span className="font-bold uppercase tracking-wider text-[9px] text-gray-500">{settings.language === 'sw' ? 'MTEJA' : 'BILL TO'}:</span>
                                              {customerDetails ? (
                                                  <div className="font-semibold text-gray-905 mt-0.5">
                                                      <p className="font-bold">{customerDetails.name}</p>
                                                      {customerDetails.phone && <p>Tel: {customerDetails.phone}</p>}
                                                  </div>
                                              ) : (
                                                  <p className="italic text-gray-500">{t('Guest Customer')}</p>
                                              )}
                                          </div>

                                          {activeTransaction.diningOption && (
                                              <div className="flex justify-between text-orange-600 font-semibold mt-1">
                                                  <span>Dining:</span>
                                                  <span>{activeTransaction.diningOption === 'DINE_IN' ? t('Dine-In') : t('Take-Away')}</span>
                                              </div>
                                          )}
                                          {activeTransaction.tableNumber && (
                                              <div className="flex justify-between text-orange-600 font-semibold">
                                                  <span>Table #:</span>
                                                  <span>{activeTransaction.tableNumber}</span>
                                              </div>
                                          )}
                                          {activeTransaction.prescriptionChecked && (
                                              <div className="flex justify-between text-emerald-600 font-semibold">
                                                  <span>Prescription:</span>
                                                  <span>Verified</span>
                                              </div>
                                          )}
                                          {activeTransaction.vehiclePlateNumber && (
                                              <div className="border-t border-dashed border-gray-200 mt-1 pt-1 space-y-0.5 text-cyan-800">
                                                  <div className="flex justify-between font-bold">
                                                      <span>Plate No:</span>
                                                      <span className="font-mono">{activeTransaction.vehiclePlateNumber}</span>
                                                  </div>
                                                  {activeTransaction.vehicleType && (
                                                      <div className="flex justify-between">
                                                          <span>Type:</span>
                                                          <span>{activeTransaction.vehicleType}</span>
                                                      </div>
                                                  )}
                                                  {activeTransaction.bayNumber && (
                                                      <div className="flex justify-between">
                                                          <span>Bay:</span>
                                                          <span>{activeTransaction.bayNumber}</span>
                                                      </div>
                                                  )}
                                                  {activeTransaction.washerStaffName && (
                                                      <div className="flex justify-between">
                                                          <span>Washer:</span>
                                                          <span>{activeTransaction.washerStaffName}</span>
                                                      </div>
                                                  )}
                                              </div>
                                          )}
                                      </div>

                                      <div className="border-t border-b border-dashed border-gray-300 py-1 mb-3">
                                          <table className="w-full text-[10px]">
                                              <thead>
                                                  <tr className="text-left text-gray-500 border-b border-dashed border-gray-300">
                                                      <th className="py-1 font-semibold">Description</th>
                                                      <th className="py-1 text-center font-semibold w-8">Qty</th>
                                                      <th className="py-1 text-right font-semibold w-12">Price</th>
                                                      <th className="py-1 text-right font-semibold w-12">Total</th>
                                                  </tr>
                                              </thead>
                                              <tbody className="text-gray-950">
                                                  {activeTransaction.items.map((item, idx) => (
                                                      <tr key={idx}>
                                                          <td className="py-1 pr-1 align-top">
                                                              <span className="font-semibold">{item.productName}</span>
                                                              {item.discount && item.discount > 0 ? <span className="block text-[8px] text-red-500">Disc: -{item.discount}%</span> : null}
                                                          </td>
                                                          <td className="py-1 text-center align-top">{item.quantity}</td>
                                                          <td className="py-1 text-right align-top text-gray-600">{formatPrice(item.priceAtSale)}</td>
                                                          <td className="py-1 text-right align-top font-bold">{formatPrice(item.priceAtSale * item.quantity)}</td>
                                                      </tr>
                                                  ))}
                                              </tbody>
                                          </table>
                                      </div>

                                      <div className="space-y-1 mb-4 text-[10px] text-gray-950">
                                          <div className="flex justify-between">
                                              <span>Subtotal</span>
                                              <span>{formatPrice(activeTransaction.items.reduce((acc, i) => acc + (i.priceAtSale * i.quantity), 0))}</span>
                                          </div>
                                          <div className="flex justify-between text-gray-500">
                                              <span>Tax (Calculated)</span>
                                              <span>{formatPrice(activeTransaction.totalAmount - activeTransaction.items.reduce((acc, i) => acc + (i.priceAtSale * i.quantity), 0))}</span>
                                          </div>
                                          {activeTransaction.creditApplied && activeTransaction.creditApplied > 0 && (
                                              <div className="flex justify-between text-purple-600">
                                                  <span>Credit Applied</span>
                                                  <span>-{formatPrice(activeTransaction.creditApplied)}</span>
                                              </div>
                                          )}
                                          <div className="flex justify-between font-bold text-xs pt-1 border-t border-dashed border-gray-200">
                                              <span>TOTAL</span>
                                              <span>{formatPrice(activeTransaction.totalAmount)}</span>
                                          </div>
                                      </div>

                                      <div className="text-center text-[9px] text-gray-400 mt-4 border-t border-dashed border-gray-200 pt-2">
                                          <p>Thank you for your business!</p>
                                      </div>
                                  </div>
                              ) : (
                                  <div className="text-gray-900 font-sans">
                                      <div className="flex justify-between items-start mb-12">
                                          <div>
                                              <h1 className="text-4xl font-bold text-gray-900 tracking-tight mb-2">INVOICE</h1>
                                              <p className="text-sm font-semibold text-gray-500">#{activeTransaction.id}</p>
                                              <p className="text-sm text-gray-500 mt-1">Date: {new Date(activeTransaction.date).toLocaleDateString()}</p>
                                              <div className={`mt-2 inline-flex px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wide ${activeTransaction.status === 'PENDING' ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>
                                                  {activeTransaction.status === 'PENDING' ? 'Unpaid' : 'Paid'}
                                              </div>
                                          </div>
                                          <div className="text-right">
                                              {settings.logoUrl && <img src={settings.logoUrl} alt="Logo" className="h-12 ml-auto mb-2 object-contain" />}
                                              <h2 className="text-xl font-bold">{settings.storeName}</h2>
                                              <p className="text-sm text-gray-500 whitespace-pre-wrap">{settings.storeAddress}</p>
                                              <p className="text-sm text-gray-500">{settings.storeEmail}</p>
                                              {settings.tinNumber && <p className="text-sm text-gray-500 font-mono mt-1">TIN: {settings.tinNumber}</p>}
                                          </div>
                                      </div>
                                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-12">
                                          <div className="p-6 bg-gray-50 rounded-xl">
                                              <p className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-2">{t('Bill To')}</p>
                                              {customerDetails ? (
                                                  <>
                                                      <p className="font-bold text-lg">{customerDetails.name}</p>
                                                      <p className="text-gray-600">{customerDetails.email}</p>
                                                      <p className="text-gray-600">{customerDetails.phone}</p>
                                                  </>
                                              ) : (
                                                  <p className="text-gray-600 italic">{t('Guest Customer')}</p>
                                              )}
                                          </div>
                                          {(activeTransaction.diningOption || activeTransaction.prescriptionChecked || activeTransaction.vehiclePlateNumber) && (
                                              <div className={`p-6 rounded-xl border ${activeTransaction.vehiclePlateNumber ? 'bg-cyan-50/40 border-cyan-200' : activeTransaction.diningOption ? 'bg-orange-50/30 border-orange-100' : 'bg-emerald-50/30 border-emerald-100'}`}>
                                                  <p className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-2">{settings.language === 'sw' ? 'TAARIFA MAALUMU' : 'SPECIAL DETAILS'}</p>
                                                  {activeTransaction.vehiclePlateNumber && (
                                                      <div className="space-y-1 text-sm text-gray-800 mb-3">
                                                          <p className="text-cyan-800 font-bold flex items-center gap-1.5"><Car className="w-4 h-4" /> {settings.language === 'sw' ? 'Huduma ya Kuosha Gari' : 'Car Wash Service'}</p>
                                                          <p><span className="font-semibold">{settings.language === 'sw' ? 'Namba ya Gari' : 'Plate No'}:</span> <span className="font-mono font-bold">{activeTransaction.vehiclePlateNumber}</span></p>
                                                          {activeTransaction.vehicleType && <p><span className="font-semibold">{settings.language === 'sw' ? 'Aina ya Chombo' : 'Vehicle Type'}:</span> {activeTransaction.vehicleType}</p>}
                                                          {activeTransaction.bayNumber && <p><span className="font-semibold">{settings.language === 'sw' ? 'Kituo cha Osha' : 'Wash Bay'}:</span> {activeTransaction.bayNumber}</p>}
                                                          {activeTransaction.washerStaffName && <p><span className="font-semibold">{settings.language === 'sw' ? 'Muoshaji' : 'Washer Staff'}:</span> {activeTransaction.washerStaffName}</p>}
                                                          {activeTransaction.washStatus && <p><span className="font-semibold">{settings.language === 'sw' ? 'Hali' : 'Status'}:</span> <span className="px-2 py-0.5 rounded text-xs font-bold bg-cyan-100 text-cyan-800">{activeTransaction.washStatus}</span></p>}
                                                      </div>
                                                  )}
                                                  {activeTransaction.diningOption && (
                                                      <div className="space-y-1 text-sm text-gray-700">
                                                          <p><span className="font-semibold">{t('Dining Option')}:</span> {activeTransaction.diningOption === 'DINE_IN' ? t('Dine-In') : t('Take-Away')}</p>
                                                          {activeTransaction.tableNumber && <p><span className="font-semibold">{t('Table Number')}:</span> {activeTransaction.tableNumber}</p>}
                                                      </div>
                                                  )}
                                                  {activeTransaction.prescriptionChecked && (
                                                      <div className="space-y-1 text-sm text-gray-700">
                                                          <p className="text-emerald-700 font-bold">✓ {t('Prescription Verified')}</p>
                                                          {activeTransaction.prescriptionDoctor && (
                                                               <>
                                                                   {activeTransaction.prescriptionNumber && <p><span className="font-semibold">{settings.language === 'sw' ? 'Namba ya Cheti' : 'Prescription #'}:</span> {activeTransaction.prescriptionNumber}</p>}
                                                                   <p><span className="font-semibold">{t('Doctor Name')}:</span> {activeTransaction.prescriptionDoctor}</p>
                                                                   {activeTransaction.prescriptionHospital && <p><span className="font-semibold">{settings.language === 'sw' ? 'Hospitali' : 'Hospital'}:</span> {activeTransaction.prescriptionHospital}</p>}
                                                                   {activeTransaction.prescriptionDate && <p><span className="font-semibold">{settings.language === 'sw' ? 'Tarehe' : 'Date'}:</span> {activeTransaction.prescriptionDate}</p>}
                                                               </>
                                                           )}
                                                          {activeTransaction.dosageInstructions && <p className="bg-emerald-50 dark:bg-slate-800 p-2 mt-1 rounded font-medium border border-emerald-250"><span className="font-semibold">{t('Dosage Instructions')}:</span> {activeTransaction.dosageInstructions}</p>}
                                                      </div>
                                                  )}
                                              </div>
                                          )}
                                      </div>
                                      <table className="w-full text-left mb-8"><thead><tr className="border-b border-gray-200"><th className="py-3 font-bold text-sm text-gray-500">Description</th><th className="py-3 font-bold text-sm text-gray-500 text-right">Quantity</th><th className="py-3 font-bold text-sm text-gray-500 text-right">Unit Price</th><th className="py-3 font-bold text-sm text-gray-500 text-right">Total</th></tr></thead><tbody>{activeTransaction.items.map((item, idx) => (<tr key={idx} className="border-b border-gray-100"><td className="py-4"><p className="font-semibold">{item.productName}</p>{item.discount ? <span className="text-xs text-red-500">Discount: {item.discount}% applied</span> : null}</td><td className="py-4 text-right">{item.quantity}</td><td className="py-4 text-right">{formatPrice(item.priceAtSale)}</td><td className="py-4 text-right font-semibold">{formatPrice(item.priceAtSale * item.quantity)}</td></tr>))}</tbody></table>
                                      <div className="flex justify-end mb-12"><div className="w-1/2 space-y-3"><div className="flex justify-between text-gray-600"><span>Subtotal</span><span>{formatPrice(activeTransaction.items.reduce((acc, i) => acc + (i.priceAtSale * i.quantity), 0))}</span></div><div className="flex justify-between text-gray-600"><span>Tax (Calculated)</span><span>{formatPrice(activeTransaction.totalAmount - activeTransaction.items.reduce((acc, i) => acc + (i.priceAtSale * i.quantity), 0))}</span></div>{activeTransaction.creditApplied && activeTransaction.creditApplied > 0 && <div className="flex justify-between text-purple-600"><span>Exchange Credit Applied</span><span>-{formatPrice(activeTransaction.creditApplied)}</span></div>}<div className="flex justify-between text-2xl font-bold text-gray-900 pt-4 border-t border-gray-200"><span>Total</span><span>{formatPrice(activeTransaction.totalAmount)}</span></div></div></div>
                                      <div className="text-center text-sm text-gray-500 pt-8 border-t border-gray-200"><p>Thank you for your business!</p></div>
                                  </div>
                              )
                          )}
                          {documentMode === 'DELIVERY' && (
                              settings.invoiceFormat === 'THERMAL' ? (
                                  <div className="text-gray-950 font-mono text-xs leading-normal">
                                      <div className="text-center mb-4 border-b border-dashed border-gray-300 pb-2">
                                          {settings.logoUrl && <img src={settings.logoUrl} alt="Logo" className="h-10 mx-auto mb-1 object-contain" />}
                                          <h2 className="text-sm font-bold uppercase tracking-wider">{settings.storeName}</h2>
                                          <p className="text-[10px] text-gray-500">{settings.storeAddress}</p>
                                          <p className="text-[10px] text-gray-500">Tel: {settings.storePhone}</p>
                                          <div className="mt-2 border-t border-dashed border-gray-200 pt-1">
                                              <span className="text-xs font-bold uppercase tracking-wide px-2 py-0.5 bg-gray-100 rounded">
                                                {settings.language === 'sw' ? 'STAKABADHI YA MZIGO' : 'DELIVERY NOTE'}
                                              </span>
                                          </div>
                                      </div>

                                      <div className="mb-4 text-[10px] text-gray-700 space-y-1">
                                          <div className="flex justify-between"><span>Ref:</span> <span className="font-mono font-semibold">#{activeTransaction.id}</span></div>
                                          <div className="flex justify-between"><span>Date:</span> <span>{new Date().toLocaleDateString()}</span></div>
                                          <div className="flex justify-between"><span>Dispatched By:</span> <span>{activeTransaction.cashierName}</span></div>
                                          
                                          <div className="border-t border-dashed border-gray-300 mt-2 pt-2">
                                              <span className="font-bold uppercase tracking-wider text-[9px] text-gray-500">{settings.language === 'sw' ? 'MKABIDHIWA YA MZIGO' : 'DELIVER TO'}:</span>
                                              {customerDetails ? (
                                                  <div className="font-semibold text-gray-900 mt-0.5">
                                                      <p className="font-bold">{customerDetails.name}</p>
                                                      {customerDetails.phone && <p>Tel: {customerDetails.phone}</p>}
                                                  </div>
                                              ) : (
                                                  <p className="italic text-gray-500">{t('Guest Customer')}</p>
                                              )}
                                          </div>
                                      </div>

                                      <div className="border-t border-b border-dashed border-gray-300 py-1 mb-4">
                                          <table className="w-full text-[10px]">
                                              <thead>
                                                  <tr className="text-left text-gray-500 border-b border-dashed border-gray-300">
                                                      <th className="py-1 font-semibold text-center w-8">Qty</th>
                                                      <th className="py-1 font-semibold">Description</th>
                                                  </tr>
                                              </thead>
                                              <tbody className="text-gray-950">
                                                  {activeTransaction.items.map((item, idx) => (
                                                      <tr key={idx} className="border-b border-gray-100 last:border-none">
                                                          <td className="py-1.5 text-center font-bold text-sm align-middle">{item.quantity}</td>
                                                          <td className="py-1.5 pl-2 align-middle font-medium">
                                                              {item.productName}
                                                          </td>
                                                      </tr>
                                                  ))}
                                              </tbody>
                                          </table>
                                      </div>

                                      <div className="space-y-4 pt-2">
                                          <div>
                                              <p className="text-[10px] font-bold text-gray-950">Dispatched By:</p>
                                              <div className="border-b border-dashed border-gray-400 w-full mt-2"></div>
                                          </div>
                                          <div>
                                              <p className="text-[10px] font-bold text-gray-950">Received By:</p>
                                              <div className="border-b border-dashed border-gray-400 w-full mt-2"></div>
                                          </div>
                                      </div>
                                  </div>
                              ) : (
                                  <div className="text-gray-900 font-sans">
                                       <div className="flex justify-between items-start mb-10 border-b-2 border-black pb-6">
                                           <div>
                                               <h1 className="text-3xl font-bold text-gray-900 tracking-tight uppercase">Delivery Note</h1>
                                               <p className="text-sm font-semibold text-gray-500 mt-2">Ref: {activeTransaction.id}</p>
                                           </div>
                                           <div className="text-right">
                                               {settings.logoUrl && <img src={settings.logoUrl} alt="Logo" className="h-10 ml-auto mb-2 object-contain" />}
                                               <h2 className="text-lg font-bold">{settings.storeName}</h2>
                                               <p className="text-sm text-gray-500 whitespace-pre-wrap">{settings.storeAddress}</p>
                                               <p className="text-sm text-gray-500">{settings.storeEmail} | {settings.storePhone}</p>
                                               {settings.tinNumber && <p className="text-sm text-gray-500 font-mono mt-1">TIN: {settings.tinNumber}</p>}
                                               <p className="text-sm text-gray-500 mt-1">Date: {new Date().toLocaleDateString()}</p>
                                           </div>
                                       </div>
                                      <div className="grid grid-cols-2 gap-8 mb-10"><div className="p-4 border border-gray-200 rounded-lg"><p className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-2">Deliver To</p>{customerDetails ? (<><p className="font-bold text-lg">{customerDetails.name}</p><p className="text-gray-600">{customerDetails.phone}</p></>) : (<p className="text-gray-600 italic">Guest Customer</p>)}</div><div className="p-4 border border-gray-200 rounded-lg"><p className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-2">Delivery Details</p><p className="text-sm text-gray-600">Method: Standard Delivery</p><p className="text-sm text-gray-600">Dispatched By: {activeTransaction.cashierName}</p></div></div>
                                      <table className="w-full text-left mb-16 border-collapse"><thead><tr className="bg-gray-100"><th className="py-3 px-4 font-bold text-sm text-gray-700 border border-gray-300 w-16 text-center">Qty</th><th className="py-3 px-4 font-bold text-sm text-gray-700 border border-gray-300">Item Description</th><th className="py-3 px-4 font-bold text-sm text-gray-700 border border-gray-300 w-24 text-center">Check</th></tr></thead><tbody>{activeTransaction.items.map((item, idx) => (<tr key={idx}><td className="py-4 px-4 text-center font-bold text-lg border border-gray-300">{item.quantity}</td><td className="py-4 px-4 border border-gray-300"><span className="font-semibold">{item.productName}</span><p className="text-xs text-gray-500">ID: {item.productId}</p></td><td className="py-4 px-4 border border-gray-300"></td></tr>))}</tbody></table>
                                      <div className="grid grid-cols-2 gap-12 pt-8"><div><p className="text-sm font-bold text-gray-900 mb-8">Dispatched By:</p><div className="border-b border-gray-400 w-full mb-2"></div><p className="text-xs text-gray-500">Sign & Print Name</p></div><div><p className="text-sm font-bold text-gray-900 mb-8">Received By:</p><div className="border-b border-gray-400 w-full mb-2"></div><p className="text-xs text-gray-500">Sign & Print Name</p></div></div>
                                  </div>
                              )
                          )}
                      </div>
                  </div>
                  <div className="p-6 bg-white dark:bg-slate-900 border-t border-gray-100 dark:border-slate-800 flex space-x-3 no-print">
                      <button onClick={closeDocumentModal} className="flex-1 py-3 text-gray-600 dark:text-gray-300 font-bold bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 rounded-xl transition-colors">Close</button>
                      <button onClick={handlePrint} className="flex-1 py-3 bg-gray-900 dark:bg-white text-white dark:text-gray-900 font-bold rounded-xl hover:bg-black dark:hover:bg-gray-100 transition-colors flex items-center justify-center space-x-2 shadow-lg"><Printer className="w-4 h-4" /><span>Print {documentMode === 'RECEIPT' ? 'Receipt' : documentMode === 'INVOICE' ? 'Invoice' : 'Note'}</span></button>
                  </div>
              </div>
          </div>
      )}

      {/* QUICK BARCODE PAIRING MODAL */}
      {isQuickPairModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in">
              <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl border border-gray-100 dark:border-slate-800 flex flex-col max-h-[85vh]">
                  {/* Modal Header */}
                  <div className="p-6 bg-gradient-to-r from-indigo-600 to-indigo-700 text-white flex items-center justify-between">
                      <div className="flex items-center space-x-3">
                          <div className="p-2.5 bg-white/20 rounded-2xl">
                              <Link2 className="w-6 h-6 text-white" />
                          </div>
                          <div>
                              <h3 className="text-lg font-bold">
                                  {settings.language === 'sw' ? 'Oanisha Barcode na Bidhaa' : 'Pair Barcode with Product'}
                              </h3>
                              <p className="text-xs text-indigo-100 mt-0.5">
                                  {settings.language === 'sw' ? 'Chagua bidhaa ya kuunganisha na barcode hii' : 'Select a product to link with this barcode'}
                              </p>
                          </div>
                      </div>
                      <button
                          onClick={() => {
                              setIsQuickPairModalOpen(false);
                              setPairSearchTerm('');
                          }}
                          className="p-2 text-white/80 hover:text-white hover:bg-white/10 rounded-full transition-colors"
                      >
                          <X className="w-5 h-5" />
                      </button>
                  </div>

                  {/* Scanned Code Display & Search */}
                  <div className="p-5 border-b border-gray-100 dark:border-slate-800 bg-gray-50 dark:bg-slate-950/50 space-y-3">
                      <div className="flex items-center justify-between p-3 bg-white dark:bg-slate-800 rounded-2xl border border-indigo-200 dark:border-indigo-900/60 shadow-sm">
                          <span className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                              {settings.language === 'sw' ? 'Barcode Iliyosomwa' : 'Scanned Barcode'}:
                          </span>
                          <span className="text-sm font-mono font-black text-indigo-600 dark:text-indigo-400 px-3 py-1 bg-indigo-50 dark:bg-indigo-950/60 rounded-xl">
                              {unrecognizedBarcode}
                          </span>
                      </div>

                      <div className="relative">
                          <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                              type="text"
                              value={pairSearchTerm}
                              onChange={(e) => setPairSearchTerm(e.target.value)}
                              placeholder={settings.language === 'sw' ? 'Tafuta jina la bidhaa, SKU...' : 'Search product name, SKU...'}
                              className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm outline-none focus:ring-2 focus:ring-indigo-500 dark:text-white"
                              autoFocus
                          />
                      </div>
                  </div>

                  {/* Products List */}
                  <div className="p-4 overflow-y-auto flex-1 space-y-2 divide-y divide-gray-100 dark:divide-slate-800">
                      {filteredProductsForPairing.length === 0 ? (
                          <div className="text-center py-10">
                              <p className="text-sm text-gray-500 dark:text-gray-400">
                                  {settings.language === 'sw' ? 'Hakuna bidhaa iliyolingana na utafutaji.' : 'No matching products found.'}
                              </p>
                              <button
                                  onClick={() => {
                                      setIsQuickPairModalOpen(false);
                                      setIsQuickCreateModalOpen(true);
                                  }}
                                  className="mt-3 px-4 py-2 bg-emerald-600 text-white text-xs font-bold rounded-xl hover:bg-emerald-700 transition-all inline-flex items-center space-x-1.5"
                              >
                                  <Plus className="w-4 h-4" />
                                  <span>{settings.language === 'sw' ? '+ Sajili Bidhaa Mpya Sasa' : '+ Register New Product Now'}</span>
                              </button>
                          </div>
                      ) : (
                          filteredProductsForPairing.map(p => (
                              <div
                                  key={p.id}
                                  className="pt-2 pb-2 first:pt-0 flex items-center justify-between gap-3 group hover:bg-gray-50 dark:hover:bg-slate-800/60 p-2 rounded-2xl transition-all"
                              >
                                  <div className="flex items-center space-x-3 min-w-0">
                                      <div className="w-10 h-10 rounded-xl bg-gray-100 dark:bg-slate-800 flex items-center justify-center shrink-0 overflow-hidden">
                                          {p.imageUrl ? (
                                              <img src={p.imageUrl} alt={p.name} className="w-full h-full object-cover" />
                                          ) : (
                                              <Tag className="w-5 h-5 text-gray-400" />
                                          )}
                                      </div>
                                      <div className="min-w-0">
                                          <p className="text-sm font-bold text-gray-900 dark:text-white truncate">
                                              {getPosDisplayName(p).fullLabel}
                                          </p>
                                          <div className="flex items-center space-x-2 text-xs text-gray-500 dark:text-gray-400">
                                              <span>{formatPrice(p.price)}</span>
                                              <span>•</span>
                                              <span className={p.stock <= 0 ? 'text-rose-500 font-bold' : 'text-gray-500'}>
                                                  Stoo: {p.stock} {p.unit || 'Pcs'}
                                              </span>
                                              {p.sku && (
                                                  <>
                                                      <span>•</span>
                                                      <span className="font-mono text-[10px] bg-gray-100 dark:bg-slate-700 px-1.5 py-0.5 rounded">
                                                          {p.sku}
                                                      </span>
                                                  </>
                                              )}
                                          </div>
                                      </div>
                                  </div>

                                  <button
                                      onClick={() => handlePairBarcodeToProduct(p)}
                                      className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition-all flex items-center space-x-1.5 shadow-sm active:scale-95 shrink-0"
                                  >
                                      <Link2 className="w-3.5 h-3.5" />
                                      <span>{settings.language === 'sw' ? 'Oanisha' : 'Pair & Add'}</span>
                                  </button>
                              </div>
                          ))
                      )}
                  </div>

                  {/* Modal Footer */}
                  <div className="p-4 bg-gray-50 dark:bg-slate-950/60 border-t border-gray-100 dark:border-slate-800 flex items-center justify-between">
                      <button
                          onClick={() => {
                              setIsQuickPairModalOpen(false);
                              setIsQuickCreateModalOpen(true);
                          }}
                          className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center space-x-1"
                      >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{settings.language === 'sw' ? 'Hujaiona? Sajili kama Bidhaa Mpya' : 'Not in list? Register as New Product'}</span>
                      </button>

                      <button
                          onClick={() => {
                              setIsQuickPairModalOpen(false);
                              setPairSearchTerm('');
                          }}
                          className="px-4 py-2 bg-gray-200 dark:bg-slate-800 text-gray-700 dark:text-gray-300 text-xs font-bold rounded-xl hover:bg-gray-300 dark:hover:bg-slate-700 transition-colors"
                      >
                          {settings.language === 'sw' ? 'Ghairi' : 'Cancel'}
                      </button>
                  </div>
              </div>
          </div>
      )}

      {/* QUICK REGISTER PRODUCT MODAL */}
      {isQuickCreateModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in">
              <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-md w-full overflow-hidden shadow-2xl border border-gray-100 dark:border-slate-800">
                  {/* Header */}
                  <div className="p-6 bg-gradient-to-r from-emerald-600 to-teal-700 text-white flex items-center justify-between">
                      <div className="flex items-center space-x-3">
                          <div className="p-2.5 bg-white/20 rounded-2xl">
                              <Sparkles className="w-6 h-6 text-white" />
                          </div>
                          <div>
                              <h3 className="text-lg font-bold">
                                  {settings.language === 'sw' ? 'Sajili Bidhaa Mpya Haraka' : 'Quick Register Product'}
                              </h3>
                              <p className="text-xs text-emerald-100 mt-0.5">
                                  {settings.language === 'sw' ? 'Itafunguliwa na barcode hii moja kwa moja' : 'Will be automatically linked to this barcode'}
                              </p>
                          </div>
                      </div>
                      <button
                          onClick={() => setIsQuickCreateModalOpen(false)}
                          className="p-2 text-white/80 hover:text-white hover:bg-white/10 rounded-full transition-colors"
                      >
                          <X className="w-5 h-5" />
                      </button>
                  </div>

                  {/* Form */}
                  <form onSubmit={handleQuickCreateProduct} className="p-6 space-y-4">
                      <div>
                          <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                              {settings.language === 'sw' ? 'Barcode ya Kiwandani' : 'Factory Barcode'}
                          </label>
                          <input
                              type="text"
                              value={unrecognizedBarcode}
                              onChange={(e) => setUnrecognizedBarcode(e.target.value)}
                              className="w-full px-3.5 py-2.5 bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm font-mono font-bold text-gray-800 dark:text-gray-200 outline-none"
                              required
                          />
                      </div>

                      <div>
                          <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                              {settings.businessType === 'PHARMACY'
                                  ? (settings.language === 'sw' ? 'Medicine Name / Business Name (Jina la Dawa)' : 'Medicine Name / Business Name')
                                  : (settings.language === 'sw' ? 'Jina la Bidhaa' : 'Product Name')} *
                          </label>
                          <input
                              type="text"
                              value={quickProductName}
                              onChange={(e) => setQuickProductName(e.target.value)}
                              placeholder={
                                  settings.businessType === 'PHARMACY'
                                      ? (settings.language === 'sw' ? 'Mfano: Panadol Extra 500mg' : 'e.g. Panadol Extra 500mg')
                                      : (settings.language === 'sw' ? 'Mf: Azam Soda 350ml' : 'e.g. Azam Soda 350ml')
                              }
                              className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
                              required
                              autoFocus
                          />
                      </div>

                      {settings.businessType === 'PHARMACY' && (
                          <>
                              <div>
                                  <label className="block text-xs font-bold text-emerald-700 dark:text-emerald-400 mb-1">
                                      {settings.language === 'sw' ? 'Generic Name (Hiari)' : 'Generic Name (Optional)'}
                                  </label>
                                  <input
                                      type="text"
                                      value={quickProductGenericName}
                                      onChange={(e) => setQuickProductGenericName(e.target.value)}
                                      placeholder={settings.language === 'sw' ? 'Mfano: Paracetamol 500mg' : 'e.g. Paracetamol 500mg'}
                                      className="w-full px-3.5 py-2.5 bg-emerald-50/40 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/40 rounded-xl text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
                                  />
                              </div>
                              <div>
                                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                                      {settings.language === 'sw' ? 'Mwonekano Kwenye POS Terminal' : 'POS Terminal Display'}
                                  </label>
                                  <select
                                      value={quickProductPosNameDisplay}
                                      onChange={(e) => setQuickProductPosNameDisplay(e.target.value as PharmacyPosNameDisplay)}
                                      className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
                                  >
                                      <option value="BOTH">{settings.language === 'sw' ? 'Yote Mawili (Medicine + Generic)' : 'Both Names (Medicine + Generic)'}</option>
                                      <option value="MEDICINE_ONLY">{settings.language === 'sw' ? 'Jina Moja: Medicine / Business Name Pekee' : 'One Name: Medicine / Business Only'}</option>
                                      <option value="GENERIC_ONLY">{settings.language === 'sw' ? 'Jina Moja: Generic Name Pekee' : 'One Name: Generic Name Only'}</option>
                                  </select>
                              </div>
                          </>
                      )}

                      <div className="grid grid-cols-2 gap-3">
                          <div>
                              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                                  {settings.language === 'sw' ? 'Bei ya Kuuzia (TZS)' : 'Selling Price (TZS)'} *
                              </label>
                              <input
                                  type="number"
                                  value={quickProductPrice}
                                  onChange={(e) => setQuickProductPrice(e.target.value === '' ? '' : Number(e.target.value))}
                                  placeholder="0"
                                  className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
                                  required
                                  min="0"
                              />
                          </div>

                          <div>
                              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                                  {settings.language === 'sw' ? 'Bei ya Kununulia' : 'Cost Price'}
                              </label>
                              <input
                                  type="number"
                                  value={quickProductBuyingPrice}
                                  onChange={(e) => setQuickProductBuyingPrice(e.target.value === '' ? '' : Number(e.target.value))}
                                  placeholder="0"
                                  className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
                                  min="0"
                              />
                          </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                          <div>
                              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                                  {settings.language === 'sw' ? 'Kundi (Category)' : 'Category'}
                              </label>
                              <select
                                  value={quickProductCategory}
                                  onChange={(e) => setQuickProductCategory(e.target.value)}
                                  className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
                              >
                                  {categories.map(c => (
                                      <option key={c.id} value={c.id}>{c.name}</option>
                                  ))}
                              </select>
                          </div>

                          <div>
                              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                                  {settings.language === 'sw' ? 'Idadi ya Stoo' : 'Initial Stock'}
                              </label>
                              <input
                                  type="number"
                                  value={quickProductStock}
                                  onChange={(e) => setQuickProductStock(e.target.value === '' ? '' : Number(e.target.value))}
                                  className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-xl text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
                                  min="0"
                              />
                          </div>
                      </div>

                      <div className="pt-2 flex items-center space-x-3">
                          <button
                              type="button"
                              onClick={() => setIsQuickCreateModalOpen(false)}
                              className="flex-1 py-3 bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-gray-300 font-bold rounded-xl hover:bg-gray-200 dark:hover:bg-slate-700 transition-colors text-sm"
                          >
                              {settings.language === 'sw' ? 'Ghairi' : 'Cancel'}
                          </button>
                          <button
                              type="submit"
                              className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-lg shadow-emerald-600/20 transition-all text-sm flex items-center justify-center space-x-2"
                          >
                              <Plus className="w-4 h-4" />
                              <span>{settings.language === 'sw' ? 'Hifadhi & Ongeza' : 'Save & Add to Cart'}</span>
                          </button>
                      </div>
                  </form>
              </div>
          </div>
      )}

      {/* Rapid Live Camera Barcode Scanner Modal */}
      <CameraBarcodeScannerModal
        isOpen={isCameraScannerOpen}
        onClose={() => setIsCameraScannerOpen(false)}
        onScan={(scannedCode) => {
          return processScannedCode(scannedCode);
        }}
        isSw={settings.language === 'sw'}
        cartItemCount={cart.reduce((sum, item) => sum + item.quantity, 0)}
        cartTotalFormatted={formatPrice(cartTotal + tax)}
      />
    </div>
  );
};

export default POS;
