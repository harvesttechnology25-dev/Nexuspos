
import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useStore } from '../context/StoreContext';
import { useDebounce } from '../utils/lazyWithRetry';
import { Search, Printer, FileText, FileSpreadsheet, List, DollarSign, ShoppingBag, CreditCard, Smartphone, ChevronDown, ChevronLeft, ChevronRight, X, Clock, CheckCircle, Filter, User, AlertCircle, Wallet, Package, Check, Car, Sparkles } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { Sale, PaymentMethod, SaleItem, UserRole } from '../types';

interface NetSaleItem extends SaleItem {
  originalQuantity: number;
  returnedQuantity: number;
}

export const formatPaymentChannelName = (channel?: string) => {
  if (!channel) return '';
  const clean = channel.trim();
  const lower = clean.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (lower === 'mpesa' || lower === 'vodacom') return 'M-Pesa';
  if (lower === 'tigopesa' || lower === 'tigo') return 'Tigo Pesa';
  if (lower === 'airtelmoney' || lower === 'airtel') return 'Airtel Money';
  if (lower === 'halopesa' || lower === 'halo') return 'HaloPesa';
  if (lower === 'nmb' || lower === 'nmbbank') return 'NMB Bank';
  if (lower === 'crdb' || lower === 'crdbbank') return 'CRDB Bank';
  if (lower === 'nbc' || lower === 'nbcbank') return 'NBC Bank';
  return clean;
};

export const isChannelMatch = (saleChannel?: string, targetChannel?: string) => {
  if (!targetChannel || targetChannel === 'all') return true;
  if (!saleChannel) return false;
  
  const cleanSale = saleChannel.toLowerCase().replace(/[^a-z0-9]/g, '');
  const cleanTarget = targetChannel.toLowerCase().replace(/[^a-z0-9]/g, '');
  
  return cleanSale.includes(cleanTarget) || cleanTarget.includes(cleanSale);
};

const Sales: React.FC = () => {
  const { sales, formatPrice, settings, customers, getLocalDate, products, categories, returns, t, users } = useStore();
  const isSw = settings.language === 'sw';

  const renderPaymentMethodBadge = (sale: Sale) => {
    if (sale.debtPayments && sale.debtPayments.length > 0) {
      const isDebt = sale.status === 'DEBT';
      return (
        <div className="flex flex-col gap-1">
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-extrabold uppercase tracking-wide ${
            isDebt ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
          }`}>
            <Wallet className="w-3 h-3" />
            {isDebt ? (isSw ? 'Deni' : 'Debt') : (isSw ? 'Kulipwa' : 'Paid')}
          </span>
          <div className="flex flex-wrap gap-1">
            {sale.debtPayments.map((p, idx) => {
              const ch = p.paymentChannel ? formatPaymentChannelName(p.paymentChannel) : '';
              return (
                <span key={idx} className="text-[10px] bg-gray-100 text-gray-700 font-semibold px-1.5 py-0.5 rounded">
                  {p.paymentMethod === PaymentMethod.MOBILE ? (ch ? `📱 ${ch}` : '📱 Mobile') : p.paymentMethod === PaymentMethod.CARD ? (ch ? `💳 ${ch}` : '💳 Bank') : `💵 ${p.paymentMethod}`}
                </span>
              );
            })}
          </div>
        </div>
      );
    }

    const chName = sale.paymentChannel ? formatPaymentChannelName(sale.paymentChannel) : '';
    const lowerCh = (sale.paymentChannel || '').toLowerCase().replace(/[^a-z0-9]/g, '');

    if (sale.paymentMethod === PaymentMethod.MOBILE) {
      let colorClass = 'bg-blue-50 text-blue-700 border-blue-200/70';
      if (lowerCh.includes('mpesa') || lowerCh.includes('vodacom')) {
        colorClass = 'bg-rose-50 text-rose-700 border-rose-200/70';
      } else if (lowerCh.includes('tigo')) {
        colorClass = 'bg-sky-50 text-sky-700 border-sky-200/70';
      } else if (lowerCh.includes('airtel')) {
        colorClass = 'bg-red-50 text-red-700 border-red-200/70';
      } else if (lowerCh.includes('halo')) {
        colorClass = 'bg-orange-50 text-orange-700 border-orange-200/70';
      }

      return (
        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold border shadow-2xs ${colorClass}`}>
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
          <span>{chName ? chName : (isSw ? 'Simu (Mobile)' : 'Mobile Money')}</span>
        </span>
      );
    }

    if (sale.paymentMethod === PaymentMethod.CARD) {
      let colorClass = 'bg-indigo-50 text-indigo-700 border-indigo-200/70';
      if (lowerCh.includes('nmb')) {
        colorClass = 'bg-amber-50 text-amber-800 border-amber-200/70';
      } else if (lowerCh.includes('crdb')) {
        colorClass = 'bg-emerald-50 text-emerald-800 border-emerald-200/70';
      } else if (lowerCh.includes('nbc')) {
        colorClass = 'bg-blue-50 text-blue-800 border-blue-200/70';
      }

      return (
        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold border shadow-2xs ${colorClass}`}>
          <CreditCard className="w-3.5 h-3.5 shrink-0" />
          <span>{chName ? chName : (isSw ? 'Kadi / Benki' : 'Card / Bank')}</span>
        </span>
      );
    }

    if (sale.paymentMethod === PaymentMethod.CASH) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/70 shadow-2xs">
          <DollarSign className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
          <span>{isSw ? 'Taslimu' : 'Cash'}</span>
        </span>
      );
    }

    return (
      <span className="inline-flex items-center px-2.5 py-1 rounded-xl text-xs font-bold bg-gray-100 text-gray-700 border border-gray-200">
        {sale.paymentMethod}
      </span>
    );
  };

  const getPaymentMethodDisplay = (sale: Sale) => {
    if (sale.debtPayments && sale.debtPayments.length > 0) {
      const methods = sale.debtPayments.map(p => {
        if (p.paymentMethod === PaymentMethod.MOBILE) {
          const chName = p.paymentChannel ? formatPaymentChannelName(p.paymentChannel) : 'Mobile';
          return `MOBILE (${chName})`;
        }
        if (p.paymentMethod === PaymentMethod.CARD) {
          const chName = p.paymentChannel ? formatPaymentChannelName(p.paymentChannel) : 'Card';
          return `CARD (${chName})`;
        }
        return p.paymentMethod === PaymentMethod.CASH ? (isSw ? 'TASLIMU' : 'CASH') : p.paymentMethod;
      });
      const uniqueMethods = Array.from(new Set(methods));
      const statusLabel = sale.status === 'DEBT' ? (isSw ? 'DENI' : 'DEBT') : (isSw ? 'KULIPWA' : 'PAID');
      return `${statusLabel}: [${uniqueMethods.join(', ')}]`;
    }
    
    if (sale.paymentMethod === PaymentMethod.MOBILE) {
      const chName = sale.paymentChannel ? formatPaymentChannelName(sale.paymentChannel) : (isSw ? 'Simu' : 'Mobile');
      return `MOBILE (${chName})`;
    }
    if (sale.paymentMethod === PaymentMethod.CARD) {
      const chName = sale.paymentChannel ? formatPaymentChannelName(sale.paymentChannel) : (isSw ? 'Benki/Kadi' : 'Card');
      return `CARD (${chName})`;
    }
    if (sale.paymentMethod === PaymentMethod.CASH) {
      return isSw ? 'TASLIMU (CASH)' : 'CASH';
    }
    return sale.paymentMethod;
  };
  
  const today = new Date();
  
  // Default dates to TODAY
  const [startDate, setStartDate] = useState(getLocalDate(today));
  const [endDate, setEndDate] = useState(getLocalDate(today));

  const [searchTerm, setSearchTerm] = useState('');
  const [itemsPerPage, setItemsPerPage] = useState<number | 'all'>(20);
  
  // Filters
  const [selectedCashier, setSelectedCashier] = useState('all');
  const [selectedWasher, setSelectedWasher] = useState('all');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedProduct, setSelectedProduct] = useState('all');
  const [prescriptionFilter, setPrescriptionFilter] = useState('all');
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState('all');
  const [selectedPaymentChannel, setSelectedPaymentChannel] = useState('all');
  
  // Searchable Product Dropdown State
  const [isProductDropdownOpen, setIsProductDropdownOpen] = useState(false);
  const [productSearchQuery, setProductSearchQuery] = useState('');
  const productDropdownRef = useRef<HTMLDivElement>(null);

  // Close product dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (productDropdownRef.current && !productDropdownRef.current.contains(event.target as Node)) {
        setIsProductDropdownOpen(false);
      }
    };
    if (isProductDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isProductDropdownOpen]);
  
  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);

  // Receipt Modal State
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);

  // Derive lists for filters
  const cashiers = useMemo(() => {
      const unique = new Set(sales.map(s => s.cashierName));
      return Array.from(unique).sort();
  }, [sales]);

  // Derive unique washers list strictly for car wash attendants / washers only
  const availableWashers = useMemo(() => {
    const names = new Set<string>();

    // 1. Registered users who are specifically washers
    const washerUsers = users.filter(u => 
      u.name && u.name.trim() && (
        u.role === UserRole.CAR_WASH_STAFF || 
        (u as any).role === 'WASHER'
      )
    );
    washerUsers.forEach(w => names.add(w.name.trim()));

    // Known non-washer names (e.g., Admin, Cashier, Kitchen, Vendor) to prevent non-washers from appearing
    const nonWasherNames = new Set(
      users
        .filter(u => u.name && u.role !== UserRole.CAR_WASH_STAFF && (u as any).role !== 'WASHER')
        .map(u => u.name.trim().toLowerCase())
    );

    // 2. Washers recorded from sales history (excluding known non-washer accounts)
    sales.forEach(s => {
      if (s.washerStaffName && s.washerStaffName.trim()) {
        const trimmed = s.washerStaffName.trim();
        if (!nonWasherNames.has(trimmed.toLowerCase())) {
          names.add(trimmed);
        }
      }
    });

    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [sales, users]);

  const availableMobileChannels = useMemo(() => {
    const defaultList = ['Tigopesa', 'Mpesa', 'AirtelMoney', 'Halopesa'];
    const fromSettings = settings.mobilePaymentChannels || [];
    const fromSales = sales
      .filter(s => s.paymentMethod === PaymentMethod.MOBILE && s.paymentChannel)
      .map(s => s.paymentChannel!);
    const allSet = new Set([...defaultList, ...fromSettings, ...fromSales]);
    return Array.from(allSet);
  }, [settings.mobilePaymentChannels, sales]);

  const availableCardProviders = useMemo(() => {
    const defaultList = ['NMB', 'CRDB', 'NBC'];
    const fromSettings = settings.cardPaymentProviders || [];
    const fromSales = sales
      .filter(s => s.paymentMethod === PaymentMethod.CARD && s.paymentChannel)
      .map(s => s.paymentChannel!);
    const allSet = new Set([...defaultList, ...fromSettings, ...fromSales]);
    return Array.from(allSet);
  }, [settings.cardPaymentProviders, sales]);

  const availableProducts = useMemo(() => {
    if (selectedCategory === 'all') return products;
    return products.filter(p => p.categoryId === selectedCategory);
  }, [products, selectedCategory]);

  const filteredDropdownProducts = useMemo(() => {
    if (!productSearchQuery.trim()) return availableProducts;
    const query = productSearchQuery.toLowerCase().trim();
    return availableProducts.filter(p => 
      p.name.toLowerCase().includes(query) ||
      (p.sku && p.sku.toLowerCase().includes(query))
    );
  }, [availableProducts, productSearchQuery]);

  const debouncedSearchTerm = useDebounce(searchTerm, 220);

  // O(1) lookup maps eliminate O(Sales * Customers) & O(Sales * Items * Products) nested scans
  const customersById = useMemo(() => {
    const map = new Map<string, typeof customers[number]>();
    for (const c of customers) map.set(c.id, c);
    return map;
  }, [customers]);

  const productsById = useMemo(() => {
    const map = new Map<string, typeof products[number]>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [startDate, endDate, debouncedSearchTerm, itemsPerPage, selectedCashier, selectedWasher, selectedCategory, selectedProduct, prescriptionFilter, selectedPaymentMethod, selectedPaymentChannel]);

  const filteredSales = useMemo(() => {
    const normalizedQuery = debouncedSearchTerm.trim().toLowerCase();
    const normalizedWasher = selectedWasher.trim().toLowerCase();

    return sales.filter(sale => {
      // Exclude PENDING and DEBT sales from general sales reports immediately (cheapest check first)
      if (sale.status === 'PENDING' || sale.status === 'DEBT') return false;

      const sDate = new Date(sale.date);
      const saleDateStr = getLocalDate(sDate);
      if (saleDateStr < startDate || saleDateStr > endDate) return false;

      if (selectedCashier !== 'all' && sale.cashierName !== selectedCashier) return false;

      if (selectedWasher !== 'all') {
        if (!sale.washerStaffName || sale.washerStaffName.trim().toLowerCase() !== normalizedWasher) return false;
      }

      if (normalizedQuery) {
        const customer = sale.customerId ? customersById.get(sale.customerId) : undefined;
        const customerName = customer ? customer.name : 'Guest';
        const matchesSearch =
          sale.id.toLowerCase().includes(normalizedQuery) ||
          customerName.toLowerCase().includes(normalizedQuery) ||
          sale.cashierName.toLowerCase().includes(normalizedQuery) ||
          (sale.washerStaffName && sale.washerStaffName.toLowerCase().includes(normalizedQuery)) ||
          (sale.vehiclePlateNumber && sale.vehiclePlateNumber.toLowerCase().includes(normalizedQuery));
        if (!matchesSearch) return false;
      }

      // Filter by Payment Method and Payment Channel
      if (selectedPaymentMethod !== 'all') {
        let matchesPaymentMethod = true;
        if (sale.debtPayments && sale.debtPayments.length > 0) {
          matchesPaymentMethod = sale.debtPayments.some(p => {
            if (p.paymentMethod !== selectedPaymentMethod) return false;
            if (selectedPaymentChannel !== 'all') {
              return isChannelMatch(p.paymentChannel, selectedPaymentChannel);
            }
            return true;
          });
        } else {
          if (sale.paymentMethod !== selectedPaymentMethod) {
            matchesPaymentMethod = false;
          } else if (selectedPaymentChannel !== 'all') {
            matchesPaymentMethod = isChannelMatch(sale.paymentChannel, selectedPaymentChannel);
          }
        }
        if (!matchesPaymentMethod) return false;
      }

      // Filter by Category and Product via O(1) productsById lookup
      if (selectedCategory !== 'all' || selectedProduct !== 'all') {
        const matchesProductFilters = sale.items.some(item => {
          const product = productsById.get(item.productId);
          const categoryMatch = selectedCategory === 'all' || product?.categoryId === selectedCategory;
          const productMatch = selectedProduct === 'all' || item.productId === selectedProduct;
          return categoryMatch && productMatch;
        });
        if (!matchesProductFilters) return false;
      }

      // Filter by Prescription Status via O(1) productsById lookup
      if (prescriptionFilter !== 'all') {
        const hasPrescriptionItem = sale.items.some(item => {
          const product = productsById.get(item.productId);
          return product?.requiresPrescription === true;
        });

        if (prescriptionFilter === 'required_with_prescription' && !(hasPrescriptionItem && !!sale.prescriptionChecked)) {
          return false;
        }
        if (prescriptionFilter === 'required_without_prescription' && !(hasPrescriptionItem && !sale.prescriptionChecked)) {
          return false;
        }
        if (prescriptionFilter === 'any_prescription' && !hasPrescriptionItem) {
          return false;
        }
      }

      return true;
    }).sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [sales, startDate, endDate, debouncedSearchTerm, customersById, productsById, getLocalDate, selectedCashier, selectedWasher, selectedCategory, selectedProduct, prescriptionFilter, selectedPaymentMethod, selectedPaymentChannel]);

  // Pagination Calculation
  const totalPages = itemsPerPage === 'all' ? 1 : Math.ceil(filteredSales.length / itemsPerPage);
  const startIndex = itemsPerPage === 'all' ? 0 : (currentPage - 1) * itemsPerPage;
  const displaySales = itemsPerPage === 'all' ? filteredSales : filteredSales.slice(startIndex, startIndex + itemsPerPage);

  const completedSales = filteredSales.filter(s => s.status !== 'PENDING' && s.status !== 'DEBT');
  
  const isSingleProductFiltered = selectedProduct !== 'all';
  const filteredProductObj = isSingleProductFiltered ? products.find(p => p.id === selectedProduct) : undefined;

  // Helper to calculate Net Items for Receipt View
  const getNetSaleDetails = useCallback((sale: Sale): { netItems: NetSaleItem[]; netTotal: number; hasReturns: boolean } => {
      // Find returns related to this sale
      const saleReturns = returns.filter(r => r.saleId === sale.id && (r.action === 'REFUND' || r.action === 'EXCHANGE'));
      
      const returnedQtyMap: Record<string, number> = {};
      saleReturns.forEach(ret => {
          ret.items.forEach(item => {
              returnedQtyMap[item.productId] = (returnedQtyMap[item.productId] || 0) + item.quantity;
          });
      });

      // Calculate net items
      const netItems: NetSaleItem[] = sale.items.map(item => {
          const returned = returnedQtyMap[item.productId] || 0;
          const netQty = Math.max(0, item.quantity - returned);
          return {
              ...item,
              quantity: netQty, // Override quantity with net quantity
              originalQuantity: item.quantity,
              returnedQuantity: returned
          };
      }).filter((item: NetSaleItem) => item.quantity > 0); // Remove items that are fully returned from the receipt view

      const netTotal = sale.totalAmount - (sale.refundedAmount || 0);
      const hasReturns = !!(sale.refundedAmount && sale.refundedAmount > 0);

      return { netItems, netTotal, hasReturns };
  }, [returns]);

  // Single Product Stats across all completed filtered sales
  const singleProductStats = useMemo(() => {
    if (!isSingleProductFiltered) return null;
    let totalUnits = 0;
    let totalProductRevenue = 0;
    let latestUnitPrice = filteredProductObj?.price || 0;

    completedSales.forEach(sale => {
      const { netItems } = getNetSaleDetails(sale);
      netItems.filter((item: NetSaleItem) => item.productId === selectedProduct).forEach((item: NetSaleItem) => {
        totalUnits += item.quantity;
        const effectivePrice = item.priceAtSale * (1 - (item.discount || 0) / 100);
        totalProductRevenue += item.quantity * effectivePrice;
        if (item.priceAtSale) latestUnitPrice = item.priceAtSale;
      });
    });

    return {
      totalUnits,
      totalProductRevenue,
      unitPrice: latestUnitPrice,
      productName: filteredProductObj?.name || 'Product'
    };
  }, [isSingleProductFiltered, completedSales, selectedProduct, filteredProductObj, getNetSaleDetails]);

  const totalRevenue = completedSales.reduce((sum, s) => sum + (s.totalAmount - (s.refundedAmount || 0)), 0);
  const totalRefunds = completedSales.reduce((sum, s) => sum + (s.refundedAmount || 0), 0);
  const pendingRevenue = filteredSales.filter(s => s.status === 'PENDING').reduce((sum, s) => sum + s.totalAmount, 0);
  
  const totalTransactions = completedSales.length;
  const averageOrderValue = totalTransactions > 0 ? totalRevenue / totalTransactions : 0;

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
    doc.text(
      isSingleProductFiltered 
        ? `Sales Report: ${filteredProductObj?.name || 'Product Sales'}`
        : "Sales Report (Net)", 
      14, 45
    );
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    let subtitle = `Period: ${startDate} to ${endDate}`;
    if (selectedWasher !== 'all') {
      subtitle += ` | Washer: ${selectedWasher}`;
    }
    if (selectedPaymentMethod !== 'all') {
      const pLabel = selectedPaymentMethod === PaymentMethod.CASH 
        ? 'Cash' 
        : selectedPaymentMethod === PaymentMethod.MOBILE 
          ? (selectedPaymentChannel !== 'all' ? `Mobile (${formatPaymentChannelName(selectedPaymentChannel)})` : 'Mobile Money')
          : (selectedPaymentChannel !== 'all' ? `Bank / Card (${formatPaymentChannelName(selectedPaymentChannel)})` : 'Bank / Card');
      subtitle += ` | Payment: ${pLabel}`;
    }
    doc.text(subtitle, 14, 51);

    const tableData = filteredSales.map(s => {
        const customer = customers.find(c => c.id === s.customerId)?.name || 'Guest';
        const netAmount = s.totalAmount - (s.refundedAmount || 0);
        const { netItems } = getNetSaleDetails(s);

        if (isSingleProductFiltered) {
            const matchingItems = netItems.filter((i: NetSaleItem) => i.productId === selectedProduct);
            const productQty = matchingItems.reduce((acc: number, i: NetSaleItem) => acc + i.quantity, 0);
            const unitPrice = matchingItems.length > 0 ? matchingItems[0].priceAtSale : (filteredProductObj?.price || 0);
            const productLineTotal = matchingItems.reduce((acc: number, i: NetSaleItem) => {
                const effectivePrice = i.priceAtSale * (1 - (i.discount || 0) / 100);
                return acc + (i.quantity * effectivePrice);
            }, 0);

            const row = [
                new Date(s.date).toLocaleDateString(),
                s.id,
                s.status === 'PENDING' ? 'PENDING' : 'PAID',
                s.cashierName,
                customer,
                getPaymentMethodDisplay(s),
                filteredProductObj?.name || 'Product',
                formatPrice(unitPrice),
                `${productQty}`,
                formatPrice(productLineTotal)
            ];

            if (settings.businessType === 'PHARMACY') {
                const hasPrescriptionItem = s.items.some(item => {
                    const product = products.find(p => p.id === item.productId);
                    return product?.requiresPrescription === true;
                });

                if (hasPrescriptionItem) {
                    if (s.prescriptionChecked) {
                        const parts = [];
                        if (s.prescriptionNumber) parts.push(`No: ${s.prescriptionNumber}`);
                        if (s.prescriptionDoctor) parts.push(`Dr: ${s.prescriptionDoctor}`);
                        if (s.dosageInstructions) parts.push(`Dosage: ${s.dosageInstructions}`);
                        row.push(parts.join('\n'));
                    } else {
                        row.push('Missing Prescription!');
                    }
                } else {
                    row.push('N/A');
                }
            }

            return row;
        }

        const itemsStr = netItems.map((i: NetSaleItem) => `${i.quantity}x ${i.productName}`).join(', ');
        
        const row = [
            new Date(s.date).toLocaleDateString(),
            s.id,
            s.status === 'PENDING' ? 'PENDING' : 'PAID',
            s.cashierName,
            customer,
            getPaymentMethodDisplay(s),
            itemsStr || '(Fully Returned)',
            formatPrice(netAmount)
        ];

        if (settings.businessType === 'PHARMACY') {
            const hasPrescriptionItem = s.items.some(item => {
                const product = products.find(p => p.id === item.productId);
                return product?.requiresPrescription === true;
            });

            if (hasPrescriptionItem) {
                if (s.prescriptionChecked) {
                    const parts = [];
                    if (s.prescriptionNumber) parts.push(`No: ${s.prescriptionNumber}`);
                    if (s.prescriptionDoctor) parts.push(`Dr: ${s.prescriptionDoctor}`);
                    if (s.dosageInstructions) parts.push(`Dosage: ${s.dosageInstructions}`);
                    row.push(parts.join('\n'));
                } else {
                    row.push('Missing Prescription!');
                }
            } else {
                row.push('N/A');
            }
        }

        return row;
    });

    const headers = isSingleProductFiltered
        ? [['Date', 'Receipt', 'Status', 'Cashier', 'Customer', 'Method', 'Product', 'Unit Price', 'Qty', 'Line Total']]
        : [['Date', 'Receipt', 'Status', 'Cashier', 'Customer', 'Method', 'Items (Net)', 'Net Total']];
    
    const columnStyles: any = isSingleProductFiltered 
        ? { 6: { cellWidth: 35 }, 7: { halign: 'right' }, 8: { halign: 'center' }, 9: { halign: 'right' } }
        : { 6: { cellWidth: 35 } };

    if (settings.businessType === 'PHARMACY') {
        headers[0].push('Prescription Info');
        if (isSingleProductFiltered) {
            columnStyles[10] = { cellWidth: 30 };
        } else {
            columnStyles[8] = { cellWidth: 35 };
        }
    }

    autoTable(doc, {
        head: headers,
        body: tableData,
        startY: 55,
        theme: 'striped',
        headStyles: { fillColor: [0, 122, 255] },
        columnStyles: columnStyles
    });
    
    // Footer Summary
    const finalY = (doc as any).lastAutoTable.finalY + 10;
    doc.setFontSize(10);
    if (isSingleProductFiltered && singleProductStats) {
        doc.text(`Total Units Sold: ${singleProductStats.totalUnits} ${filteredProductObj?.unit || ''}`, 14, finalY);
        doc.text(`Unit Price: ${formatPrice(singleProductStats.unitPrice)}`, 14, finalY + 6);
        doc.setFont('helvetica', 'bold');
        doc.text(`Total Product Sales: ${formatPrice(singleProductStats.totalProductRevenue)}`, 14, finalY + 12);
    } else {
        doc.text(`Total Refunds Deducted: ${formatPrice(totalRefunds)}`, 14, finalY);
        doc.text(`Pending Invoices: ${formatPrice(pendingRevenue)}`, 14, finalY + 6);
        doc.setFont('helvetica', 'bold');
        doc.text(`Net Revenue (Received): ${formatPrice(totalRevenue)}`, 14, finalY + 12);
    }

    doc.save(`sales_report_${startDate}_${endDate}.pdf`);
  };

  const handleExportExcel = () => {
     const data = filteredSales.map(s => {
          const customer = customers.find(c => c.id === s.customerId)?.name || 'Guest';
          const { netItems } = getNetSaleDetails(s);

          if (isSingleProductFiltered) {
              const matchingItems = netItems.filter((i: NetSaleItem) => i.productId === selectedProduct);
              const productQty = matchingItems.reduce((acc: number, i: NetSaleItem) => acc + i.quantity, 0);
              const unitPrice = matchingItems.length > 0 ? matchingItems[0].priceAtSale : (filteredProductObj?.price || 0);
              const productLineTotal = matchingItems.reduce((acc: number, i: NetSaleItem) => {
                  const effectivePrice = i.priceAtSale * (1 - (i.discount || 0) / 100);
                  return acc + (i.quantity * effectivePrice);
              }, 0);

              const baseData: any = {
                  Date: new Date(s.date).toLocaleDateString(),
                  Receipt: s.id,
                  Status: s.status || 'COMPLETED',
                  Cashier: s.cashierName,
                  Customer: customer,
                  Method: getPaymentMethodDisplay(s),
                  Product: filteredProductObj?.name || 'Product',
                  UnitPrice: unitPrice,
                  QuantitySold: productQty,
                  LineTotal: productLineTotal,
                  ReceiptTotal: s.totalAmount - (s.refundedAmount || 0)
              };

              if (settings.businessType === 'PHARMACY') {
                  const hasPrescriptionItem = s.items.some(item => {
                      const product = products.find(p => p.id === item.productId);
                      return product?.requiresPrescription === true;
                  });

                  if (hasPrescriptionItem) {
                      baseData.PrescriptionVerified = s.prescriptionChecked ? 'Yes' : 'No';
                      baseData.PrescriptionNumber = s.prescriptionNumber || '';
                      baseData.DoctorName = s.prescriptionDoctor || '';
                      baseData.Hospital = s.prescriptionHospital || '';
                      baseData.DosageInstructions = s.dosageInstructions || '';
                  } else {
                      baseData.PrescriptionVerified = 'N/A';
                      baseData.PrescriptionNumber = '';
                      baseData.DoctorName = '';
                      baseData.Hospital = '';
                      baseData.DosageInstructions = '';
                  }
              }
              if (settings.businessType === 'CAR_WASH') {
                  baseData.VehiclePlate = s.vehiclePlateNumber || '';
                  baseData.VehicleType = s.vehicleType || '';
                  baseData.BayNumber = s.bayNumber || '';
                  baseData.Washer = s.washerStaffName || '';
                  baseData.WasherCommission = s.washerCommission || 0;
              }
              return baseData;
          }

          const baseData: any = {
              Date: new Date(s.date).toLocaleDateString(),
              Receipt: s.id,
              Status: s.status || 'COMPLETED',
              Cashier: s.cashierName,
              Customer: customer,
              Method: getPaymentMethodDisplay(s),
              Items: netItems.map((i: NetSaleItem) => `${i.quantity}x ${i.productName}`).join(', ') || '(Returned)',
              OriginalAmount: s.totalAmount,
              RefundedAmount: s.refundedAmount || 0,
              NetAmount: s.totalAmount - (s.refundedAmount || 0)
          };

          if (settings.businessType === 'CAR_WASH') {
              baseData.VehiclePlate = s.vehiclePlateNumber || '';
              baseData.VehicleType = s.vehicleType || '';
              baseData.BayNumber = s.bayNumber || '';
              baseData.Washer = s.washerStaffName || '';
              baseData.WasherCommission = s.washerCommission || 0;
          }

          if (settings.businessType === 'PHARMACY') {
              const hasPrescriptionItem = s.items.some(item => {
                  const product = products.find(p => p.id === item.productId);
                  return product?.requiresPrescription === true;
              });

              if (hasPrescriptionItem) {
                  baseData.PrescriptionVerified = s.prescriptionChecked ? 'Yes' : 'No';
                  baseData.PrescriptionNumber = s.prescriptionNumber || '';
                  baseData.DoctorName = s.prescriptionDoctor || '';
                  baseData.Hospital = s.prescriptionHospital || '';
                  baseData.DosageInstructions = s.dosageInstructions || '';
              } else {
                  baseData.PrescriptionVerified = 'N/A';
                  baseData.PrescriptionNumber = '';
                  baseData.DoctorName = '';
                  baseData.Hospital = '';
                  baseData.DosageInstructions = '';
              }
          }
          return baseData;
     });
     const ws = XLSX.utils.json_to_sheet(data);
     const wb = XLSX.utils.book_new();
     XLSX.utils.book_append_sheet(wb, ws, "Sales");
     XLSX.writeFile(wb, `sales_report_${startDate}_${endDate}.xlsx`);
  };

  return (
    <>
      <div id="sales-report-print-area" className={`px-3 sm:px-4 md:px-5 py-4 space-y-5 md:space-y-6 w-full ${selectedSale ? 'no-print' : ''}`}>
        {/* Print-Only Header */}
        <div className="hidden print:block mb-8 text-center border-b border-gray-200 pb-4">
            <div className="flex flex-col items-center">
              {settings.logoUrl && <img src={settings.logoUrl} alt="Logo" className="h-20 object-contain mb-2" />}
              <h1 className="text-3xl font-bold text-gray-900 uppercase tracking-wide">{settings.storeName}</h1>
              <p className="text-gray-600">{settings.storeAddress}</p>
              <p className="text-gray-600">{settings.storeEmail}  •  {settings.storePhone}</p>
            </div>
        </div>

        <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-6 no-print">
          <div>
            <h1 className="text-4xl font-bold text-gray-900 tracking-tight">
              {settings.businessType === 'CAR_WASH'
                ? (settings.language === 'sw' ? 'Ripoti za Osha & Mauzo' : 'Wash & Service Reports')
                : t('Sales Reports')}
            </h1>
            <p className="text-gray-500 mt-2 text-lg">
              {settings.businessType === 'CAR_WASH'
                ? (settings.language === 'sw' ? 'Historia ya magari yaliyooshwa, namba za usajili, na malipo' : 'Vehicle wash history, license plates, and payment transactions')
                : t('Transaction history')}
            </p>
          </div>

          <div className="w-full xl:w-auto flex flex-col md:flex-row gap-3 md:gap-4 items-stretch md:items-center">
              <div className="flex flex-wrap items-center gap-2">
                  <button onClick={handlePrint} className="p-3 bg-white border border-gray-200 text-gray-600 rounded-xl hover:bg-gray-50 hover:text-gray-900 shadow-sm transition-colors"><Printer className="w-5 h-5" /></button>
                  <button onClick={handleExportPDF} className="flex-1 sm:flex-none flex items-center justify-center space-x-2 px-4 py-3 bg-white border border-gray-200 text-gray-600 rounded-xl hover:bg-red-50 hover:text-red-600 hover:border-red-100 shadow-sm transition-colors"><FileText className="w-5 h-5" /><span className="font-semibold text-sm">PDF</span></button>
                  <button onClick={handleExportExcel} className="flex-1 sm:flex-none flex items-center justify-center space-x-2 px-4 py-3 bg-white border border-gray-200 text-gray-600 rounded-xl hover:bg-green-50 hover:text-green-600 hover:border-green-100 shadow-sm transition-colors"><FileSpreadsheet className="w-5 h-5" /><span className="font-semibold text-sm">Excel</span></button>
              </div>
              
              <div className="h-8 w-px bg-gray-300 hidden md:block mx-2"></div>
              
              <div className="w-full md:w-auto bg-white p-2 sm:p-1.5 rounded-2xl shadow-sm border border-gray-200 flex flex-col sm:flex-row sm:items-center gap-2">
                  <div className="w-full sm:flex-1 min-w-0 flex items-center gap-2.5 px-3 py-2 bg-gray-50 rounded-xl border border-gray-100 hover:bg-gray-100 transition-colors cursor-pointer relative">
                      <span className="text-xs font-bold text-gray-400 uppercase tracking-wide shrink-0">{t('From')}</span>
                      <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="bg-transparent text-sm font-semibold text-gray-900 outline-none cursor-pointer z-10 w-full min-w-0 flex-1" />
                  </div>
                  <div className="hidden sm:block w-4 h-[2px] bg-gray-200 rounded-full shrink-0"></div>
                  <div className="w-full sm:flex-1 min-w-0 flex items-center gap-2.5 px-3 py-2 bg-gray-50 rounded-xl border border-gray-100 hover:bg-gray-100 transition-colors cursor-pointer relative">
                      <span className="text-xs font-bold text-gray-400 uppercase tracking-wide shrink-0">{t('To')}</span>
                      <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="bg-transparent text-sm font-semibold text-gray-900 outline-none cursor-pointer z-10 w-full min-w-0 flex-1" />
                  </div>
              </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white p-6 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 flex items-center justify-between">
              <div>
                  <p className="text-sm font-bold text-gray-400 uppercase tracking-wide">
                    {isSingleProductFiltered 
                      ? (settings.language === 'sw' ? 'Jumla ya Mauzo ya Bidhaa' : 'Product Revenue') 
                      : t('Total Revenue')}
                  </p>
                  <p className="text-3xl font-bold text-gray-900 mt-1">
                    {formatPrice(isSingleProductFiltered && singleProductStats ? singleProductStats.totalProductRevenue : totalRevenue)}
                  </p>
                  {isSingleProductFiltered && filteredProductObj && (
                    <p className="text-xs font-semibold text-blue-600 truncate max-w-[200px] mt-0.5">
                      {filteredProductObj.name}
                    </p>
                  )}
              </div>
              <div className="w-12 h-12 bg-blue-50 rounded-full flex items-center justify-center">
                  <DollarSign className="w-6 h-6 text-blue-500" />
              </div>
          </div>
          <div className="bg-white p-6 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 flex items-center justify-between">
              <div>
                  <p className="text-sm font-bold text-gray-400 uppercase tracking-wide">
                    {isSingleProductFiltered 
                      ? (settings.language === 'sw' ? 'Idadi Iliyouzwa (Qty)' : 'Quantity Sold') 
                      : t('Transactions')}
                  </p>
                  <p className="text-3xl font-bold text-gray-900 mt-1">
                    {isSingleProductFiltered && singleProductStats 
                      ? `${singleProductStats.totalUnits} ${filteredProductObj?.unit || ''}` 
                      : totalTransactions}
                  </p>
                  {isSingleProductFiltered && (
                    <p className="text-xs font-medium text-gray-400 mt-0.5">
                      {totalTransactions} {settings.language === 'sw' ? 'Miamala' : 'Transactions'}
                    </p>
                  )}
              </div>
              <div className="w-12 h-12 bg-purple-50 rounded-full flex items-center justify-center">
                  <ShoppingBag className="w-6 h-6 text-purple-500" />
              </div>
          </div>
          <div className="bg-white p-6 rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100 flex items-center justify-between">
              <div>
                  <p className="text-sm font-bold text-gray-400 uppercase tracking-wide">
                    {isSingleProductFiltered 
                      ? (settings.language === 'sw' ? 'Bei ya Kipande (Unit Price)' : 'Unit Price') 
                      : t('Avg Order Value')}
                  </p>
                  <p className="text-3xl font-bold text-gray-900 mt-1">
                    {isSingleProductFiltered && singleProductStats 
                      ? formatPrice(singleProductStats.unitPrice) 
                      : formatPrice(averageOrderValue)}
                  </p>
                  {isSingleProductFiltered && (
                    <p className="text-xs font-medium text-gray-400 mt-0.5">
                      {settings.language === 'sw' ? 'Bei ya kuuzia' : 'Per unit selling price'}
                    </p>
                  )}
              </div>
              <div className="w-12 h-12 bg-orange-50 rounded-full flex items-center justify-center">
                  <CreditCard className="w-6 h-6 text-orange-500" />
              </div>
          </div>
        </div>

        <div className="bg-white rounded-3xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] overflow-hidden border border-gray-100">
          <div className="p-4 border-b border-gray-100 flex flex-col md:flex-row flex-wrap items-center gap-4 bg-gray-50/50 backdrop-blur-xl no-print">
              <div className="relative flex-1 max-w-md w-full">
                  <Search className="absolute left-3 top-2.5 w-5 h-5 text-gray-400" />
                  <input type="text" placeholder="Search receipt, customer..." className="w-full pl-10 pr-4 py-2.5 bg-[#E3E3E8] border-none rounded-xl text-gray-900 placeholder-gray-500 focus:bg-white focus:ring-2 focus:ring-[#007AFF] outline-none transition-all" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
              </div>
              
              <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                  <div className="relative group w-full md:w-auto">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400"><List className="w-4 h-4" /></div>
                      <select value={itemsPerPage} onChange={(e) => setItemsPerPage(e.target.value === 'all' ? 'all' : Number(e.target.value))} className="w-full md:w-auto appearance-none bg-white border border-gray-200 text-gray-900 text-sm font-semibold rounded-xl pl-9 pr-8 py-2.5 outline-none focus:bg-gray-50 transition-all cursor-pointer min-w-0 md:min-w-[120px]">
                          <option value={10}>10 items</option>
                          <option value={20}>20 items</option>
                          <option value={30}>30 items</option>
                          <option value="all">All items</option>
                      </select>
                      <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>

                  <div className="w-px h-8 bg-gray-200 hidden md:block"></div>
                  <div className="hidden md:flex items-center text-gray-400 px-1"><Filter className="w-4 h-4" /></div>

                  {/* Payment Method Filter */}
                  <div className="relative group w-full md:w-auto">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                          <CreditCard className="w-4 h-4" />
                      </div>
                      <select 
                          value={selectedPaymentMethod} 
                          onChange={(e) => {
                              setSelectedPaymentMethod(e.target.value);
                              setSelectedPaymentChannel('all');
                          }} 
                          className="w-full md:w-auto appearance-none bg-white border border-gray-200 text-gray-900 text-sm font-semibold rounded-xl pl-9 pr-8 py-2.5 outline-none focus:bg-gray-50 transition-all cursor-pointer min-w-0 md:min-w-[150px]"
                      >
                          <option value="all">{settings.language === 'sw' ? 'Njia Zote za Malipo' : 'All Payment Methods'}</option>
                          <option value={PaymentMethod.CASH}>{settings.language === 'sw' ? 'Cash (Taslimu)' : 'Cash'}</option>
                          <option value={PaymentMethod.MOBILE}>{settings.language === 'sw' ? 'Mobile (Simu)' : 'Mobile Money'}</option>
                          <option value={PaymentMethod.CARD}>{settings.language === 'sw' ? 'Bank / Card (Kadi)' : 'Bank / Card'}</option>
                      </select>
                      <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>

                  {/* Specific Mobile Money Channel Filter (Tigopesa, Mpesa, AirtelMoney, Halopesa) */}
                  {selectedPaymentMethod === PaymentMethod.MOBILE && (
                      <div className="relative group w-full md:w-auto">
                          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-blue-500">
                              <Smartphone className="w-4 h-4" />
                          </div>
                          <select 
                              value={selectedPaymentChannel} 
                              onChange={(e) => setSelectedPaymentChannel(e.target.value)} 
                              className={`w-full md:w-auto appearance-none bg-white border text-sm font-semibold rounded-xl pl-9 pr-8 py-2.5 outline-none focus:bg-gray-50 transition-all cursor-pointer min-w-0 md:min-w-[160px] ${
                                  selectedPaymentChannel !== 'all' 
                                      ? 'border-blue-500 ring-2 ring-blue-100 text-blue-900 font-bold bg-blue-50/20' 
                                      : 'border-gray-200 text-gray-900'
                              }`}
                          >
                              <option value="all">{settings.language === 'sw' ? 'Mitandao Yote ya Simu' : 'All Mobile Networks'}</option>
                              {availableMobileChannels.map(channel => (
                                  <option key={channel} value={channel}>
                                      {formatPaymentChannelName(channel)}
                                  </option>
                              ))}
                          </select>
                          <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                  )}

                  {/* Specific Bank / Card Provider Filter (NMB, CRDB, NBC) */}
                  {selectedPaymentMethod === PaymentMethod.CARD && (
                      <div className="relative group w-full md:w-auto">
                          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-indigo-500">
                              <CreditCard className="w-4 h-4" />
                          </div>
                          <select 
                              value={selectedPaymentChannel} 
                              onChange={(e) => setSelectedPaymentChannel(e.target.value)} 
                              className={`w-full md:w-auto appearance-none bg-white border text-sm font-semibold rounded-xl pl-9 pr-8 py-2.5 outline-none focus:bg-gray-50 transition-all cursor-pointer min-w-0 md:min-w-[160px] ${
                                  selectedPaymentChannel !== 'all' 
                                      ? 'border-indigo-500 ring-2 ring-indigo-100 text-indigo-900 font-bold bg-indigo-50/20' 
                                      : 'border-gray-200 text-gray-900'
                              }`}
                          >
                              <option value="all">{settings.language === 'sw' ? 'Mabenki Yote & Kadi' : 'All Banks & Cards'}</option>
                              {availableCardProviders.map(provider => (
                                  <option key={provider} value={provider}>
                                      {formatPaymentChannelName(provider)}
                                  </option>
                              ))}
                          </select>
                          <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                  )}

                  {/* Cashier Filter */}
                  <div className="relative group w-full md:w-auto">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400"><User className="w-4 h-4" /></div>
                      <select value={selectedCashier} onChange={(e) => setSelectedCashier(e.target.value)} className="w-full md:w-auto appearance-none bg-white border border-gray-200 text-gray-900 text-sm font-semibold rounded-xl pl-9 pr-8 py-2.5 outline-none focus:bg-gray-50 transition-all cursor-pointer min-w-0 md:min-w-[140px]">
                          <option value="all">All Cashiers</option>
                          {cashiers.map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                      <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>

                  {/* Washer Filter (Especially for CAR_WASH) */}
                  {(settings.businessType === 'CAR_WASH' || availableWashers.length > 0) && (
                      <div className="relative group w-full md:w-auto">
                          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-cyan-600">
                              <Sparkles className="w-4 h-4" />
                          </div>
                          <select 
                              value={selectedWasher} 
                              onChange={(e) => setSelectedWasher(e.target.value)} 
                              className={`w-full md:w-auto appearance-none border text-sm font-semibold rounded-xl pl-9 pr-8 py-2.5 outline-none transition-all cursor-pointer min-w-0 md:min-w-[150px] ${
                                  selectedWasher !== 'all' 
                                      ? 'bg-cyan-50 border-cyan-300 text-cyan-900 ring-2 ring-cyan-100 font-bold' 
                                      : 'bg-white border-gray-200 text-gray-900 hover:bg-gray-50'
                              }`}
                          >
                              <option value="all">{settings.language === 'sw' ? 'Waoshaji Wote' : 'All Washers'}</option>
                              {availableWashers.map(w => <option key={w} value={w}>{w}</option>)}
                          </select>
                          <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                  )}

                  {/* Category Filter */}
                  <div className="relative group w-full md:w-auto">
                      <select value={selectedCategory} onChange={(e) => {setSelectedCategory(e.target.value); setSelectedProduct('all')}} className="w-full md:w-auto appearance-none bg-white border border-gray-200 text-gray-900 text-sm font-semibold rounded-xl pl-4 pr-8 py-2.5 outline-none focus:bg-gray-50 transition-all cursor-pointer min-w-0 md:min-w-[140px]">
                          <option value="all">All Categories</option>
                          {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                      <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>

                  {/* Product Filter (Searchable) */}
                  <div className="relative w-full md:w-auto" ref={productDropdownRef}>
                      <button
                          type="button"
                          onClick={() => {
                              setIsProductDropdownOpen(!isProductDropdownOpen);
                              setProductSearchQuery('');
                          }}
                          className={`flex items-center justify-between gap-2 bg-white border text-sm font-semibold rounded-xl pl-3.5 pr-3 py-2.5 outline-none transition-all cursor-pointer w-full md:w-auto min-w-0 md:min-w-[160px] md:max-w-[240px] text-left ${
                              selectedProduct !== 'all' 
                                  ? 'border-blue-500 ring-2 ring-blue-100 bg-blue-50/20 text-blue-900' 
                                  : 'border-gray-200 text-gray-900 hover:bg-gray-50'
                          }`}
                      >
                          <div className="flex items-center gap-2 truncate">
                              <Package className={`w-4 h-4 shrink-0 ${selectedProduct !== 'all' ? 'text-blue-600' : 'text-gray-400'}`} />
                              <span className="truncate">
                                  {selectedProduct === 'all' 
                                      ? (settings.language === 'sw' ? 'Bidhaa Zote' : 'All Products')
                                      : (products.find(p => p.id === selectedProduct)?.name || (settings.language === 'sw' ? 'Bidhaa' : 'Product'))}
                              </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0 ml-1">
                              {selectedProduct !== 'all' && (
                                  <span
                                      role="button"
                                      tabIndex={0}
                                      onClick={(e) => {
                                          e.stopPropagation();
                                          setSelectedProduct('all');
                                          setIsProductDropdownOpen(false);
                                      }}
                                      className="p-0.5 rounded-full hover:bg-blue-200/60 text-blue-600 hover:text-blue-800 transition-colors"
                                      title={settings.language === 'sw' ? 'Ondoa chujio' : 'Clear filter'}
                                  >
                                      <X className="w-3.5 h-3.5" />
                                  </span>
                              )}
                              <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform duration-200 ${isProductDropdownOpen ? 'rotate-180' : ''}`} />
                          </div>
                      </button>

                      {/* Dropdown Menu */}
                      {isProductDropdownOpen && (
                          <div className="absolute left-0 mt-2 w-full sm:w-80 max-w-[calc(100vw-2rem)] bg-white rounded-2xl shadow-2xl border border-gray-100 p-2 z-50">
                              {/* Search Input Box */}
                              <div className="relative mb-2">
                                  <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                  <input
                                      type="text"
                                      autoFocus
                                      placeholder={settings.language === 'sw' ? 'Tafuta bidhaa...' : 'Search product...'}
                                      value={productSearchQuery}
                                      onChange={(e) => setProductSearchQuery(e.target.value)}
                                      className="w-full pl-9 pr-8 py-2 bg-gray-100/80 border-none rounded-xl text-xs text-gray-900 placeholder-gray-400 focus:bg-white focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                                  />
                                  {productSearchQuery && (
                                      <button
                                          type="button"
                                          onClick={() => setProductSearchQuery('')}
                                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                                      >
                                          <X className="w-3.5 h-3.5" />
                                      </button>
                                  )}
                              </div>

                              {/* List */}
                              <div className="max-h-56 overflow-y-auto space-y-0.5">
                                  {/* Option: All Products */}
                                  <button
                                      type="button"
                                      onClick={() => {
                                          setSelectedProduct('all');
                                          setIsProductDropdownOpen(false);
                                      }}
                                      className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-colors text-left ${
                                          selectedProduct === 'all' 
                                              ? 'bg-blue-50 text-blue-700 font-bold' 
                                              : 'text-gray-700 hover:bg-gray-50'
                                      }`}
                                  >
                                      <div className="flex items-center gap-2">
                                          <Package className="w-3.5 h-3.5 text-gray-400" />
                                          <span>{settings.language === 'sw' ? 'Bidhaa Zote' : 'All Products'}</span>
                                      </div>
                                      {selectedProduct === 'all' && <Check className="w-3.5 h-3.5 text-blue-600" />}
                                  </button>

                                  <div className="h-px bg-gray-100 my-1"></div>

                                  {filteredDropdownProducts.length > 0 ? (
                                      filteredDropdownProducts.map((p) => {
                                          const isSelected = selectedProduct === p.id;
                                          const cat = categories.find(c => c.id === p.categoryId);
                                          return (
                                              <button
                                                  key={p.id}
                                                  type="button"
                                                  onClick={() => {
                                                      setSelectedProduct(p.id);
                                                      setIsProductDropdownOpen(false);
                                                  }}
                                                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-colors text-left ${
                                                      isSelected 
                                                          ? 'bg-blue-50 text-blue-700 font-bold' 
                                                          : 'text-gray-800 hover:bg-gray-50'
                                                  }`}
                                              >
                                                  <div className="flex flex-col min-w-0 pr-2">
                                                      <span className="font-semibold text-gray-900 truncate">{p.name}</span>
                                                      <span className="text-[10px] text-gray-400 flex items-center gap-1.5 mt-0.5">
                                                          <span>{formatPrice(p.price)}</span>
                                                          {cat && <span>• {cat.name}</span>}
                                                          {p.sku && <span className="font-mono text-gray-400">[{p.sku}]</span>}
                                                      </span>
                                                  </div>
                                                  {isSelected && <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                                              </button>
                                          );
                                      })
                                  ) : (
                                      <div className="py-6 text-center text-xs text-gray-400">
                                          {settings.language === 'sw' ? 'Hakuna bidhaa iliyopatikana' : 'No products found'}
                                      </div>
                                  )}
                              </div>
                          </div>
                      )}
                  </div>

                  {/* Prescription Status Filter (PHARMACY ONLY) */}
                  {settings.businessType === 'PHARMACY' && (
                      <div className="relative group w-full md:w-auto">
                          <select 
                              value={prescriptionFilter} 
                              onChange={(e) => setPrescriptionFilter(e.target.value)} 
                              className="appearance-none bg-white border border-gray-200 text-gray-900 text-sm font-semibold rounded-xl pl-4 pr-8 py-2.5 outline-none focus:bg-gray-50 transition-all cursor-pointer min-w-[180px]"
                          >
                              <option value="all">
                                  {settings.language === 'sw' ? 'Hali Zote za Prescription' : 'All Prescription Status'}
                              </option>
                              <option value="required_with_prescription">
                                  {settings.language === 'sw' ? 'Zimeuzwa kwa Prescription' : 'Required & Sold WITH Prescription'}
                              </option>
                              <option value="required_without_prescription">
                                  {settings.language === 'sw' ? 'Zimeuzwa Bila Prescription' : 'Required & Sold WITHOUT Prescription'}
                              </option>
                              <option value="any_prescription">
                                  {settings.language === 'sw' ? 'Zote Zinazohitaji Prescription' : 'Any Requiring Prescription'}
                              </option>
                          </select>
                          <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                  )}
              </div>

              {/* Active Payment Channel / Method Filter Banner */}
              {(selectedPaymentMethod !== 'all' || selectedPaymentChannel !== 'all') && (
                  <div className="w-full bg-indigo-50/80 border border-indigo-200/80 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex flex-wrap items-center gap-2 text-indigo-900 font-medium">
                          <span className="font-extrabold flex items-center gap-1.5 text-indigo-950">
                              {selectedPaymentMethod === PaymentMethod.MOBILE ? <Smartphone className="w-4 h-4 text-blue-600" /> : <CreditCard className="w-4 h-4 text-indigo-600" />}
                              {settings.language === 'sw' ? 'Kichujio cha Malipo:' : 'Payment Filter:'}
                          </span>
                          <span className="bg-white border border-indigo-200 text-indigo-800 px-2.5 py-1 rounded-xl font-bold shadow-2xs">
                              {selectedPaymentMethod === PaymentMethod.CASH && (settings.language === 'sw' ? 'Pesa Taslimu (Cash)' : 'Cash')}
                              {selectedPaymentMethod === PaymentMethod.MOBILE && (
                                  selectedPaymentChannel !== 'all' 
                                      ? `Mobile: ${formatPaymentChannelName(selectedPaymentChannel)}` 
                                      : (settings.language === 'sw' ? 'Mitandao Yote ya Simu' : 'All Mobile Money')
                              )}
                              {selectedPaymentMethod === PaymentMethod.CARD && (
                                  selectedPaymentChannel !== 'all' 
                                      ? `Bank / Card: ${formatPaymentChannelName(selectedPaymentChannel)}` 
                                      : (settings.language === 'sw' ? 'Mabenki Yote / Kadi' : 'All Banks / Cards')
                              )}
                          </span>
                          <span className="bg-white border border-indigo-200 text-indigo-800 px-2.5 py-1 rounded-xl font-bold shadow-2xs">
                              {filteredSales.length} {settings.language === 'sw' ? 'Miamala' : 'Sales'}
                          </span>
                          <span className="bg-indigo-600 text-white px-2.5 py-1 rounded-xl font-extrabold shadow-2xs">
                              {settings.language === 'sw' ? 'Jumla ya Mapato:' : 'Total Received:'} {formatPrice(totalRevenue)}
                          </span>
                      </div>
                      <button
                          onClick={() => {
                              setSelectedPaymentMethod('all');
                              setSelectedPaymentChannel('all');
                          }}
                          className="px-3 py-1.5 bg-white border border-indigo-300 text-indigo-700 hover:bg-indigo-100 hover:text-indigo-900 font-bold rounded-xl transition-all shadow-xs flex items-center gap-1 cursor-pointer"
                      >
                          ✕ {settings.language === 'sw' ? 'Ondoa Kichujio cha Malipo' : 'Clear Payment Filter'}
                      </button>
                  </div>
              )}

              {/* Single Product Active Banner */}
              {isSingleProductFiltered && filteredProductObj && (
                  <div className="w-full bg-blue-50/80 border border-blue-200/80 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex flex-wrap items-center gap-2 text-blue-900 font-medium">
                          <span className="text-sm font-extrabold text-blue-950 flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse"></span>
                              {filteredProductObj.name}
                          </span>
                          <span className="bg-white border border-blue-200 text-blue-800 px-2.5 py-1 rounded-xl font-bold shadow-2xs">
                              {settings.language === 'sw' ? 'Bei ya Kipande:' : 'Unit Price:'}{' '}
                              <span className="text-gray-900">{formatPrice(singleProductStats?.unitPrice || filteredProductObj.price)}</span>
                          </span>
                          <span className="bg-white border border-blue-200 text-blue-800 px-2.5 py-1 rounded-xl font-bold shadow-2xs">
                              {settings.language === 'sw' ? 'Idadi Iliyouzwa:' : 'Quantity Sold:'}{' '}
                              <span className="text-gray-900">{singleProductStats?.totalUnits || 0} {filteredProductObj.unit || ''}</span>
                          </span>
                          <span className="bg-blue-600 text-white px-2.5 py-1 rounded-xl font-extrabold shadow-2xs">
                              {settings.language === 'sw' ? 'Jumla ya Mauzo:' : 'Total Sales:'}{' '}
                              <span>{formatPrice(singleProductStats?.totalProductRevenue || 0)}</span>
                          </span>
                      </div>
                      <button
                          onClick={() => setSelectedProduct('all')}
                          className="px-3 py-1.5 bg-white border border-blue-300 text-blue-700 hover:bg-blue-100 hover:text-blue-900 font-bold rounded-xl transition-all shadow-xs flex items-center gap-1 cursor-pointer"
                      >
                          ✕ {settings.language === 'sw' ? 'Ondoa Kichujio' : 'Clear Filter'}
                      </button>
                  </div>
              )}

              {/* Single Washer Active Banner */}
              {selectedWasher !== 'all' && (
                  <div className="w-full bg-cyan-50/90 border border-cyan-200 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex flex-wrap items-center gap-2 text-cyan-950 font-medium">
                          <span className="text-sm font-extrabold text-cyan-950 flex items-center gap-1.5">
                              <Sparkles className="w-4 h-4 text-cyan-600 animate-pulse" />
                              {settings.language === 'sw' ? 'Muoshaji:' : 'Washer:'} <span className="underline decoration-cyan-400 font-black">{selectedWasher}</span>
                          </span>
                          <span className="bg-white border border-cyan-200 text-cyan-800 px-2.5 py-1 rounded-xl font-bold shadow-2xs">
                              {filteredSales.length} {settings.language === 'sw' ? 'Magari / Osha' : 'Vehicles / Washes'}
                          </span>
                          <span className="bg-cyan-600 text-white px-2.5 py-1 rounded-xl font-extrabold shadow-2xs">
                              {settings.language === 'sw' ? 'Jumla ya Mapato:' : 'Total Wash Revenue:'}{' '}
                              <span>{formatPrice(filteredSales.reduce((acc, s) => acc + (s.totalAmount - (s.refundedAmount || 0)), 0))}</span>
                          </span>
                          <span className="bg-emerald-600 text-white px-2.5 py-1 rounded-xl font-extrabold shadow-2xs">
                              {settings.language === 'sw' ? 'Jumla ya Kamisheni:' : 'Total Commission:'}{' '}
                              <span>{formatPrice(filteredSales.reduce((acc, s) => acc + (s.washerCommission || 0), 0))}</span>
                          </span>
                      </div>
                      <button
                          onClick={() => setSelectedWasher('all')}
                          className="px-3 py-1.5 bg-white border border-cyan-300 text-cyan-700 hover:bg-cyan-100 hover:text-cyan-900 font-bold rounded-xl transition-all shadow-xs flex items-center gap-1 cursor-pointer"
                      >
                          ✕ {settings.language === 'sw' ? 'Ondoa Kichujio cha Muoshaji' : 'Clear Washer Filter'}
                      </button>
                  </div>
              )}
          </div>

           <div className="overflow-x-auto">
               <table className="w-full text-left text-sm">
                   <thead className="bg-gray-50/80 text-gray-500 font-semibold text-xs uppercase tracking-wider border-b border-gray-100">
                       <tr>
                           <th className="px-6 py-4 pl-8">{t('Date')}</th>
                           <th className="px-6 py-4">{t('Receipt')} #</th>
                           <th className="px-6 py-4">{t('Status')}</th>
                           <th className="px-6 py-4">{t('Cashier')}</th>
                           <th className="px-6 py-4">{t('Customer')}</th>
                           <th className="px-6 py-4">{t('Method')}</th>
                           {isSingleProductFiltered ? (
                               <>
                                   <th className="px-6 py-4">{settings.language === 'sw' ? 'Bidhaa' : 'Product'}</th>
                                   <th className="px-6 py-4 text-center">{settings.language === 'sw' ? 'Bei ya Kipande' : 'Unit Price'}</th>
                                   <th className="px-6 py-4 text-center">{settings.language === 'sw' ? 'Idadi' : 'Quantity'}</th>
                                   {settings.businessType === 'PHARMACY' && (
                                       <th className="px-6 py-4">{settings.language === 'sw' ? 'Taarifa za Cheti' : 'Prescription Info'}</th>
                                   )}
                                   <th className="px-6 py-4 text-right pr-8">{settings.language === 'sw' ? 'Jumla (Total)' : 'Line Total'}</th>
                               </>
                           ) : (
                               <>
                                   <th className="px-6 py-4">{t('Items')}</th>
                                   {settings.businessType === 'PHARMACY' && (
                                       <th className="px-6 py-4">{settings.language === 'sw' ? 'Taarifa za Cheti' : 'Prescription Info'}</th>
                                   )}
                                   {settings.businessType === 'CAR_WASH' && (
                                       <th className="px-6 py-4">{settings.language === 'sw' ? 'Gari & Muoshaji' : 'Vehicle & Washer'}</th>
                                   )}
                                   <th className="px-6 py-4 text-right pr-8">{t('Net Total')}</th>
                               </>
                           )}
                           <th className="px-6 py-4 text-center no-print">{t('Actions')}</th>
                       </tr>
                   </thead>
                   <tbody className="divide-y divide-gray-100">
                       {displaySales.map(sale => {
                           const customer = customers.find(c => c.id === sale.customerId)?.name || 'Guest';
                           const effectiveTotal = sale.totalAmount;
                           const netAmount = effectiveTotal - (sale.refundedAmount || 0);
                           const hasRefund = sale.refundedAmount && sale.refundedAmount > 0;
                           const isPending = sale.status === 'PENDING';
                           
                           const { netItems, hasReturns } = getNetSaleDetails(sale);

                           const hasPrescriptionItem = sale.items.some(item => {
                               const product = products.find(p => p.id === item.productId);
                               return product?.requiresPrescription === true;
                           });

                           // Calculations for single product view
                           const matchingItems = isSingleProductFiltered ? netItems.filter(i => i.productId === selectedProduct) : [];
                           const productQty = matchingItems.reduce((acc, i) => acc + i.quantity, 0);
                           const unitPrice = matchingItems.length > 0 ? matchingItems[0].priceAtSale : (filteredProductObj?.price || 0);
                           const discountPercent = matchingItems.length > 0 ? (matchingItems[0].discount || 0) : 0;
                           const productLineTotal = matchingItems.reduce((acc, i) => {
                               const effectivePrice = i.priceAtSale * (1 - (i.discount || 0) / 100);
                               return acc + (i.quantity * effectivePrice);
                           }, 0);

                           return (
                               <tr key={sale.id} className={`hover:bg-gray-50/50 transition-colors ${isPending ? 'bg-orange-50/30' : ''}`}>
                                   <td className="px-6 py-4 pl-8 text-gray-600 font-medium align-top">
                                       <div className="flex flex-col">
                                           <span className="font-bold text-gray-900">{new Date(sale.date).toLocaleDateString()}</span>
                                           <span className="text-xs text-gray-400">{new Date(sale.date).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</span>
                                       </div>
                                   </td>
                                   <td className="px-6 py-4 font-mono text-gray-500 align-top">{sale.id}</td>
                                   <td className="px-6 py-4 align-top">
                                       {isPending ? (
                                           <span className="inline-flex items-center text-xs font-bold text-orange-600 bg-orange-100 px-2 py-1 rounded-md">
                                               <Clock className="w-3 h-3 mr-1" /> Pending
                                           </span>
                                       ) : (sale.status === 'DEBT' ? (
                                           <span className="inline-flex items-center text-xs font-bold text-amber-600 bg-amber-100 px-2 py-1 rounded-md" title={`Paid: ${sale.amountPaidSoFar || 0}`}>
                                               <Wallet className="w-3 h-3 mr-1" /> {sale.amountPaidSoFar && sale.amountPaidSoFar > 0 ? (settings.language === 'sw' ? 'Mlipuko / Baki' : 'Reduced') : (settings.language === 'sw' ? 'Deni' : 'Debt')}
                                           </span>
                                       ) : (
                                           <span className="inline-flex items-center text-xs font-bold text-green-600 bg-green-100 px-2 py-1 rounded-md">
                                               <CheckCircle className="w-3 h-3 mr-1" /> Paid
                                           </span>
                                       ))}
                                   </td>
                                   <td className="px-6 py-4 text-sm text-gray-900 align-top font-medium">{sale.cashierName}</td>
                                   <td className="px-6 py-4 font-medium text-gray-900 align-top">{customer}</td>
                                   <td className="px-6 py-4 align-top">
                                       {renderPaymentMethodBadge(sale)}
                                   </td>

                                   {/* Adaptive Content depending on Single Product Filter */}
                                   {isSingleProductFiltered ? (
                                       <>
                                           <td className="px-6 py-4 font-medium text-gray-900 align-top">
                                               <div className="flex flex-col">
                                                   <span className="font-bold text-gray-900">{filteredProductObj?.name || matchingItems[0]?.productName || 'Product'}</span>
                                                   {discountPercent > 0 && (
                                                       <span className="text-[10px] text-emerald-600 font-bold">
                                                           {settings.language === 'sw' ? `Punguzo: ${discountPercent}%` : `Discount: ${discountPercent}%`}
                                                       </span>
                                                   )}
                                               </div>
                                           </td>
                                           <td className="px-6 py-4 text-center align-top">
                                               <span className="inline-block px-3 py-1 bg-gray-100 text-gray-800 rounded-lg text-xs font-bold font-mono">
                                                   {formatPrice(unitPrice)}
                                               </span>
                                           </td>
                                           <td className="px-6 py-4 text-center align-top">
                                               <span className="inline-block px-3 py-1 bg-blue-50 text-blue-700 rounded-lg text-xs font-extrabold">
                                                   {productQty} {filteredProductObj?.unit || ''}
                                               </span>
                                           </td>
                                       </>
                                   ) : (
                                       <td className="px-6 py-4 text-gray-600 text-sm align-top">
                                           <div className="flex flex-col gap-1 max-w-[250px]">
                                               {netItems.length > 0 ? netItems.map((item, idx) => {
                                                   const prod = products.find(p => p.id === item.productId);
                                                   return (
                                                       <div key={idx} className="flex flex-col border-b border-dashed border-gray-100 last:border-0 pb-1 last:pb-0">
                                                           <div className="flex justify-between">
                                                               <span className="truncate mr-2 font-medium text-gray-900" title={item.productName}>
                                                                   {item.productName}
                                                               </span>
                                                               <span className="font-bold text-gray-900 whitespace-nowrap">x{item.quantity}</span>
                                                           </div>
                                                           {prod?.requiresPrescription && (
                                                               <span className="text-[10px] text-rose-600 font-bold tracking-wide mt-0.5">
                                                                   Rx Required
                                                               </span>
                                                           )}
                                                       </div>
                                                   );
                                               }) : (
                                                   <span className="text-xs text-red-400 italic">All items returned</span>
                                               )}
                                           </div>
                                       </td>
                                   )}

                                   {settings.businessType === 'PHARMACY' && (
                                       <td className="px-6 py-4 align-top text-xs">
                                           {hasPrescriptionItem ? (
                                               sale.prescriptionChecked ? (
                                                   <div className="bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/30 text-emerald-800 dark:text-emerald-400 p-2.5 rounded-xl space-y-1 max-w-[200px]">
                                                       <div className="font-bold text-[11px] flex items-center text-emerald-700 dark:text-emerald-300">
                                                           <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 mr-1.5"></span>
                                                           {settings.language === 'sw' ? 'Cheti Kimethibitishwa' : 'Prescription Verified'}
                                                       </div>
                                                       <div className="text-[10px] space-y-0.5 font-medium">
                                                           {sale.prescriptionNumber && (
                                                               <div>
                                                                   <span className="text-gray-400">{settings.language === 'sw' ? 'Namba:' : 'No:'}</span>{' '}
                                                                   <span className="text-gray-900 dark:text-gray-100 font-bold">{sale.prescriptionNumber}</span>
                                                               </div>
                                                           )}
                                                           {sale.prescriptionDoctor && (
                                                               <div>
                                                                   <span className="text-gray-400">{settings.language === 'sw' ? 'Daktari:' : 'Dr:'}</span>{' '}
                                                                   <span className="text-gray-900 dark:text-gray-100">{sale.prescriptionDoctor}</span>
                                                               </div>
                                                           )}
                                                           {sale.prescriptionHospital && (
                                                               <div>
                                                                   <span className="text-gray-400">{settings.language === 'sw' ? 'Hosp:' : 'Hosp:'}</span>{' '}
                                                                   <span className="text-gray-900 dark:text-gray-100">{sale.prescriptionHospital}</span>
                                                               </div>
                                                           )}
                                                           {sale.dosageInstructions && (
                                                               <div className="border-t border-emerald-100 dark:border-emerald-900/30 pt-1 mt-1 italic text-gray-500 dark:text-gray-400">
                                                                   {sale.dosageInstructions}
                                                               </div>
                                                           )}
                                                       </div>
                                                   </div>
                                               ) : (
                                                   <div className="bg-rose-50 dark:bg-rose-950/10 border border-rose-100 dark:border-rose-900/30 text-rose-800 dark:text-rose-400 p-2.5 rounded-xl space-y-1 max-w-[200px]">
                                                       <div className="font-bold text-[11px] flex items-center text-rose-700 dark:text-rose-300">
                                                           <span className="w-1.5 h-1.5 rounded-full bg-rose-500 mr-1.5 animate-pulse"></span>
                                                           {settings.language === 'sw' ? 'Inahitaji Cheti' : 'Prescription Required'}
                                                       </div>
                                                       <div className="text-[10px] text-rose-600 dark:text-rose-400 font-semibold">
                                                           ⚠️ {settings.language === 'sw' ? 'Hakuna Cheti kilichowekwa!' : 'No Prescription Details!'}
                                                       </div>
                                                   </div>
                                               )
                                           ) : (
                                               <span className="text-gray-400 italic">{settings.language === 'sw' ? 'Hakuna' : 'N/A'}</span>
                                           )}
                                       </td>
                                   )}

                                   {settings.businessType === 'CAR_WASH' && (
                                       <td className="px-6 py-4 align-top text-xs">
                                           {sale.vehiclePlateNumber ? (
                                               <div className="bg-cyan-50/70 dark:bg-cyan-950/30 border border-cyan-150 dark:border-cyan-900/40 text-cyan-950 dark:text-cyan-200 p-2 rounded-xl space-y-1 max-w-[200px]">
                                                   <div className="flex items-center gap-1.5 font-mono font-black text-cyan-900 dark:text-cyan-100">
                                                       <Car className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                                                       <span>{sale.vehiclePlateNumber}</span>
                                                   </div>
                                                   <div className="text-[10px] text-gray-500 dark:text-gray-400 flex flex-wrap gap-1">
                                                       {sale.vehicleType && <span className="bg-white/80 dark:bg-slate-800 px-1.5 py-0.5 rounded font-medium">{sale.vehicleType}</span>}
                                                       {sale.bayNumber && <span className="bg-white/80 dark:bg-slate-800 px-1.5 py-0.5 rounded font-medium">{sale.bayNumber}</span>}
                                                   </div>
                                                   {sale.washerStaffName && (
                                                       <div className="text-[10px] font-semibold text-gray-700 dark:text-gray-300 pt-0.5 border-t border-cyan-200/50 dark:border-cyan-900/40">
                                                           {settings.language === 'sw' ? 'Muoshaji:' : 'Washer:'} <span className="font-bold text-cyan-900 dark:text-cyan-200">{sale.washerStaffName}</span>
                                                       </div>
                                                   )}
                                               </div>
                                           ) : (
                                               <span className="text-gray-400 italic">-</span>
                                           )}
                                       </td>
                                   )}

                                   {/* Net Total or Single Product Line Total */}
                                   <td className="px-6 py-4 text-right pr-8 font-bold text-gray-900 text-base align-top">
                                       {isSingleProductFiltered ? (
                                           <div className="flex flex-col items-end">
                                               <span className="text-blue-700 font-extrabold">{formatPrice(productLineTotal)}</span>
                                               {sale.items.length > 1 && (
                                                   <span className="text-[10px] text-gray-400 font-normal">
                                                       {settings.language === 'sw' ? `Risiti yote: ${formatPrice(netAmount)}` : `Receipt total: ${formatPrice(netAmount)}`}
                                                   </span>
                                               )}
                                           </div>
                                       ) : (
                                           <div className="flex flex-col items-end">
                                               <span>{formatPrice(netAmount)}</span>
                                               {hasRefund && (
                                                   <div className="text-[10px] text-gray-400 font-medium mt-1">
                                                       <span className="line-through mr-1">{formatPrice(sale.totalAmount)}</span>
                                                       <span className="text-red-500">(-{formatPrice(sale.refundedAmount || 0)})</span>
                                                   </div>
                                               )}
                                           </div>
                                       )}
                                   </td>
                                   <td className="px-6 py-4 text-center no-print align-top">
                                       <button 
                                         onClick={() => setSelectedSale(sale)}
                                         className="p-2 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-full transition-colors"
                                         title="Print Receipt"
                                       >
                                           <Printer className="w-4 h-4" />
                                       </button>
                                   </td>
                               </tr>
                           );
                       })}
                       {filteredSales.length === 0 && (
                           <tr>
                               <td colSpan={isSingleProductFiltered ? (settings.businessType === 'PHARMACY' ? 11 : 10) : (settings.businessType === 'PHARMACY' ? 10 : 9)} className="p-12 text-center text-gray-400">No sales found in this period.</td>
                           </tr>
                       )}
                   </tbody>
               </table>
           </div>
          {/* Footer */}
          {itemsPerPage !== 'all' && filteredSales.length > 0 && (
            <div className="flex justify-between items-center px-6 py-4 border-t border-gray-100 bg-gray-50/50 no-print">
                <span className="text-xs text-gray-500 font-medium">
                    Showing {startIndex + 1} to {Math.min(startIndex + itemsPerPage, filteredSales.length)} of {filteredSales.length} entries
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

      {/* Receipt Modal */}
      {selectedSale && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-md p-4 animate-in fade-in duration-300">
              <div className="bg-white rounded-[2rem] w-full max-w-md shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
                  <div className="p-4 border-b border-gray-100 flex justify-between items-center bg-gray-50">
                      <h2 className="text-lg font-bold text-gray-900">{t('Receipt')} Preview</h2>
                      <button onClick={() => setSelectedSale(null)} className="w-8 h-8 flex items-center justify-center bg-gray-100 rounded-full hover:bg-gray-200 text-gray-600"><X className="w-5 h-5" /></button>
                  </div>
                  
                  <div className="overflow-y-auto p-8 bg-gray-100/50 flex-1 flex justify-center">
                      <div id="receipt-print-area" className="bg-white shadow-sm border border-gray-200" style={{ width: '320px', padding: '1.5rem', minHeight: '400px' }}>
                            <div className="text-center mb-6 border-b border-gray-100 pb-4">
                                {settings.logoUrl && <img src={settings.logoUrl} alt="Logo" className="h-10 mx-auto mb-2 object-contain" />}
                                <h2 className="text-xl font-bold text-gray-900 uppercase tracking-wider">{settings.storeName}</h2>
                                <p className="text-xs text-gray-500 mt-1">{settings.storeAddress}</p>
                                <p className="text-xs text-gray-500">Tel: {settings.storePhone}</p>
                            </div>
                            <div className="mb-4 text-xs text-gray-600 space-y-1">
                                <div className="flex justify-between"><span>{t('Date')}:</span> <span>{new Date(selectedSale.date).toLocaleDateString()}</span></div>
                                <div className="flex justify-between"><span>Time:</span> <span>{new Date(selectedSale.date).toLocaleTimeString()}</span></div>
                                <div className="flex justify-between"><span>Order #:</span> <span className="font-mono">{selectedSale.id}</span></div>
                                <div className="flex justify-between"><span>{t('Cashier')}:</span> <span>{selectedSale.cashierName}</span></div>
                                <div className="flex justify-between"><span>{t('Status')}:</span> <span className={selectedSale.status === 'PENDING' ? 'text-red-500 font-bold' : 'text-green-600 font-bold'}>{selectedSale.status || 'PAID'}</span></div>
                                {(() => {
                                    const customer = customers.find(c => c.id === selectedSale.customerId);
                                    return customer ? <div className="flex justify-between"><span>{t('Customer')}:</span> <span>{customer.name}</span></div> : null;
                                })()}
                                {selectedSale.diningOption && (
                                    <div className="flex justify-between border-t border-gray-100 pt-1 font-semibold text-orange-600">
                                        <span>Dining:</span>
                                        <span>{selectedSale.diningOption === 'DINE_IN' ? t('Dine-In') : t('Take-Away')}</span>
                                    </div>
                                )}
                                {selectedSale.tableNumber && (
                                    <div className="flex justify-between text-orange-600 font-semibold">
                                        <span>{t('Table Number')}:</span>
                                        <span>{selectedSale.tableNumber}</span>
                                    </div>
                                )}
                                {selectedSale.prescriptionChecked && (
                                    <div className="flex justify-between border-t border-emerald-100 pt-1 font-semibold text-emerald-600">
                                        <span>{t('Prescription Verified')}:</span>
                                        <span>Yes</span>
                                    </div>
                                )}
                                {selectedSale.prescriptionDoctor && (
                                    <div className="flex justify-between text-emerald-600">
                                        <span>{t('Doctor Name')}:</span>
                                        <span>{selectedSale.prescriptionDoctor}</span>
                                    </div>
                                )}
                                {selectedSale.dosageInstructions && (
                                    <div className="flex justify-between text-emerald-600 font-medium">
                                        <span>{t('Dosage Instructions')}:</span>
                                        <span>{selectedSale.dosageInstructions}</span>
                                    </div>
                                )}
                                {selectedSale.vehiclePlateNumber && (
                                    <div className="border-t border-cyan-100 pt-1.5 mt-1.5 space-y-1 bg-cyan-50/40 p-2 rounded-lg text-[11px] text-cyan-900">
                                        <div className="flex justify-between items-center font-bold">
                                            <span className="flex items-center gap-1"><Car className="w-3.5 h-3.5 text-cyan-600" /> {settings.language === 'sw' ? 'Gari / Chombo' : 'Vehicle'}</span>
                                            <span className="font-mono">{selectedSale.vehiclePlateNumber}</span>
                                        </div>
                                        {selectedSale.vehicleType && (
                                            <div className="flex justify-between">
                                                <span>{settings.language === 'sw' ? 'Aina:' : 'Type:'}</span>
                                                <span>{selectedSale.vehicleType}</span>
                                            </div>
                                        )}
                                        {selectedSale.bayNumber && (
                                            <div className="flex justify-between">
                                                <span>{settings.language === 'sw' ? 'Kituo cha Osha:' : 'Wash Bay:'}</span>
                                                <span>{selectedSale.bayNumber}</span>
                                            </div>
                                        )}
                                        {selectedSale.washerStaffName && (
                                            <div className="flex justify-between">
                                                <span>{settings.language === 'sw' ? 'Muoshaji:' : 'Washer Staff:'}</span>
                                                <span>{selectedSale.washerStaffName}</span>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                            
                            {/* Dynamically calculate net items for receipt display */}
                            {(() => {
                                const { netItems, hasReturns, netTotal } = getNetSaleDetails(selectedSale);
                                return (
                                    <>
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
                                                    {netItems.length > 0 ? netItems.map((item, idx) => (
                                                        <tr key={idx}>
                                                            <td className="py-1 pr-1 align-top">
                                                                <span className="font-medium">{item.productName}</span>
                                                                {item.discount && item.discount > 0 ? <span className="block text-[9px] text-gray-500">Disc: {item.discount}%</span> : null}
                                                            </td>
                                                            <td className="py-1 text-center align-top">{item.quantity}</td>
                                                            <td className="py-1 text-right align-top text-gray-600">{formatPrice(item.priceAtSale)}</td>
                                                            <td className="py-1 text-right align-top font-bold">{formatPrice(item.priceAtSale * item.quantity)}</td>
                                                        </tr>
                                                    )) : (
                                                        <tr>
                                                            <td colSpan={4} className="py-4 text-center text-red-500 italic">
                                                                All items have been returned.
                                                            </td>
                                                        </tr>
                                                    )}
                                                </tbody>
                                            </table>
                                        </div>
                                        <div className="space-y-1 mb-6 text-xs text-gray-800">
                                            {hasReturns && (
                                                <>
                                                    <div className="flex justify-between text-gray-500"><span>Original Total</span><span>{formatPrice(selectedSale.totalAmount)}</span></div>
                                                    <div className="flex justify-between text-red-500"><span>Refunded</span><span>-{formatPrice(selectedSale.refundedAmount || 0)}</span></div>
                                                    <div className="border-b border-dashed border-gray-300 my-1"></div>
                                                </>
                                            )}
                                            <div className="flex justify-between font-bold text-sm"><span>TOTAL</span><span>{formatPrice(netTotal)}</span></div>
                                            {selectedSale.creditApplied && selectedSale.creditApplied > 0 && <div className="flex justify-between text-gray-500"><span>Exchange Credit</span><span>-{formatPrice(selectedSale.creditApplied)}</span></div>}
                                            <div className="flex justify-between text-gray-500 pt-2"><span>Paid via {getPaymentMethodDisplay(selectedSale)}</span><span>{formatPrice(selectedSale.amountTendered)}</span></div>
                                            <div className="flex justify-between text-gray-500"><span>Change</span><span>{formatPrice(selectedSale.change)}</span></div>
                                        </div>
                                    </>
                                );
                            })()}
                            
                            <div className="text-center text-[10px] text-gray-400"><p>Thank you for your business!</p><p className="mt-1 font-mono text-[9px] uppercase tracking-widest">*** COPY ***</p></div>
                      </div>
                  </div>
                  <div className="p-6 bg-white border-t border-gray-100 flex space-x-3 no-print">
                      <button onClick={() => setSelectedSale(null)} className="flex-1 py-3 text-gray-600 font-bold bg-gray-100 hover:bg-gray-200 rounded-xl transition-colors">{t('Close')}</button>
                      <button onClick={handlePrint} className="flex-1 py-3 bg-gray-900 text-white font-bold rounded-xl hover:bg-black transition-colors flex items-center justify-center space-x-2 shadow-lg"><Printer className="w-4 h-4" /><span>{t('Print')}</span></button>
                  </div>
              </div>
          </div>
      )}
    </>
  );
};

export default Sales;
