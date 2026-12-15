import React, { useState, useMemo, useEffect } from 'react';
import { useStore } from '../context/StoreContext';
import { Product, Sale, Customer, PaymentMethod } from '../types';
import { 
  Search, Plus, UserPlus, FileText, Printer, Check, Landmark, Percent, 
  Calendar, ShieldAlert, Coins, Wallet, CreditCard, Banknote, Calculator, 
  ChevronRight, ChevronLeft, ArrowRight, User, CircleDot, Clock, FileSpreadsheet, Sparkles,
  Upload, Download, CheckCircle, X, Bell, AlertTriangle, Send, MessageCircle, Mail, ExternalLink, Edit
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { sendDirectCustomEmail } from '../services/emailService';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { MAX_IMAGE_UPLOAD_BYTES, MAX_IMAGE_UPLOAD_MB, processImageFileUpload } from '../utils/lazyWithRetry';

const getLoanStatus = (loan: Sale, threshold: number = 3) => {
  const startDate = new Date(loan.date);
  const remaining = loan.totalAmount - (loan.amountPaidSoFar || 0);
  if (remaining <= 0) return { isPaid: true, daysRemaining: 0, isOverdue: false, nextDueDate: null, nextInstallmentNumber: 0, totalInstallments: 0, installmentAmt: 0 };

  const freq = loan.loanRepaymentFrequency || 'MONTHLY';
  const durationMonths = loan.loanDurationMonths || 1;
  const totalInstallments = loan.loanInstallmentsCount || durationMonths || 1;
  const installmentAmt = Math.round(loan.totalAmount / totalInstallments);
  const installmentsPaid = Math.floor((loan.amountPaidSoFar || 0) / installmentAmt);

  const nextInstallmentIndex = installmentsPaid + 1;

  let nextDueDate = new Date(startDate);
  if (freq === 'WEEKLY') {
    nextDueDate.setDate(nextDueDate.getDate() + nextInstallmentIndex * 7);
  } else if (freq === 'BIWEEKLY') {
    nextDueDate.setDate(nextDueDate.getDate() + nextInstallmentIndex * 14);
  } else { // MONTHLY
    nextDueDate.setMonth(nextDueDate.getMonth() + nextInstallmentIndex);
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  nextDueDate.setHours(0, 0, 0, 0);

  const diffTime = nextDueDate.getTime() - today.getTime();
  const daysRemaining = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  const isOverdue = daysRemaining <= 0;

  return {
    isPaid: false,
    daysRemaining,
    isOverdue,
    nextDueDate,
    nextInstallmentNumber: nextInstallmentIndex,
    totalInstallments,
    installmentAmt
  };
};

const MicrofinancePOS: React.FC = () => {
  const { 
    products, categories, addSale, updateSale, deleteSale, user, 
    customers, addCustomer, formatPrice, settings, sales, showAlert, showConfirm,
    updateSettings, sendBulkSMS
  } = useStore();

  const [search, setSearch] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<string>('');
  
  // Loan Issuance State
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [customPrincipal, setCustomPrincipal] = useState<string>('');
  const [interestRate, setInterestRate] = useState<number>(10); // Default 10% Flat Rate
  const [durationMonths, setDurationMonths] = useState<number>(3); // Default 3 Months
  const [repaymentFrequency, setRepaymentFrequency] = useState<string>('MONTHLY');
  const [customInstallmentsCount, setCustomInstallmentsCount] = useState<string>('3');
  const [guarantorName, setGuarantorName] = useState<string>('');
  const [collateralDesc, setCollateralDesc] = useState<string>('');
  const [disbursing, setDisbursing] = useState<boolean>(false);

  // Repayment State
  const [selectedLoanForRepayment, setSelectedLoanForRepayment] = useState<Sale | null>(null);
  const [repaymentAmount, setRepaymentAmount] = useState<string>('');
  const [repaymentMethod, setRepaymentMethod] = useState<PaymentMethod>(PaymentMethod.CASH);
  const [repaymentChannel, setRepaymentChannel] = useState<string>('Cash');
  const [customChannelInput, setCustomChannelInput] = useState<string>('');
  const [repaymentNotes, setRepaymentNotes] = useState<string>('');
  const [isLateRepayment, setIsLateRepayment] = useState<boolean>(false);
  const [penaltyAmountInput, setPenaltyAmountInput] = useState<string>('0');

  useEffect(() => {
    if (isLateRepayment && settings.enableLoanPenalty) {
      const amt = parseFloat(repaymentAmount) || 0;
      const rate = settings.loanPenaltyRate || 5;
      const calc = Math.round((amt * rate) / 100);
      setPenaltyAmountInput(calc.toString());
    } else {
      setPenaltyAmountInput('0');
    }
  }, [isLateRepayment, repaymentAmount, settings.enableLoanPenalty, settings.loanPenaltyRate]);

  // Agreement Print state
  const [agreementLoan, setAgreementLoan] = useState<Sale | null>(null);

  // Contract manager state
  const [selectedLoanForContract, setSelectedLoanForContract] = useState<Sale | null>(null);

  // Viewer state for borrower info
  const [selectedCustomerForView, setSelectedCustomerForView] = useState<Customer | null>(null);

  // States for sending notifications (SMS, WhatsApp, Email)
  const [selectedLoanForReminder, setSelectedLoanForReminder] = useState<Sale | null>(null);
  const [reminderCustomer, setReminderCustomer] = useState<Customer | null>(null);
  const [reminderMessage, setReminderMessage] = useState<string>('');
  const [isReminderModalOpen, setIsReminderModalOpen] = useState<boolean>(false);
  const [isSendingEmail, setIsSendingEmail] = useState<boolean>(false);
  const [isCapitalModalOpen, setIsCapitalModalOpen] = useState<boolean>(false);
  const [tempCapitalInput, setTempCapitalInput] = useState<string>('');

  // Download automatically generated contract sample as a high-quality PDF
  const handleDownloadSampleContract = (loan: Sale) => {
    const customerName = customers.find(c => c.id === loan.customerId)?.name || 'Guest Borrower';
    const customerPhone = customers.find(c => c.id === loan.customerId)?.phone || 'N/A';
    const customerEmail = customers.find(c => c.id === loan.customerId)?.email || 'N/A';
    const interestAmount = Math.round((loan.loanPrincipal || 0) * ((loan.loanInterestRate || 0) / 100));
    const installmentAmt = Math.round(loan.totalAmount / (loan.loanInstallmentsCount || loan.loanDurationMonths || 1));
    
    const frequencyText = loan.loanRepaymentFrequency === 'WEEKLY' ? (settings.language === 'sw' ? 'Kila Wiki (Weekly)' : 'Weekly') :
                          loan.loanRepaymentFrequency === 'BIWEEKLY' ? (settings.language === 'sw' ? 'Kila Wiki Mbili (Bi-weekly)' : 'Bi-weekly') :
                          loan.loanRepaymentFrequency === 'MONTHLY' ? (settings.language === 'sw' ? 'Kila Mwezi (Monthly)' : 'Monthly') : 
                          (settings.language === 'sw' ? 'Idadi Maalum (Custom)' : 'Custom');
                          
    const isSw = settings.language === 'sw';
    const doc = new jsPDF();
    
    // 1. Header / Logo Block
    doc.setFontSize(22);
    doc.setFont('helvetica', 'bold');
    doc.text(settings.storeName || 'NEXUS MICROFINANCE', 105, 18, { align: 'center' });
    
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(settings.storeAddress || 'Dar es Salaam, Tanzania', 105, 24, { align: 'center' });
    doc.text(`Tel: ${settings.storePhone || 'N/A'} | Email: ${settings.storeEmail || 'N/A'}`, 105, 29, { align: 'center' });
    
    doc.setLineWidth(0.5);
    doc.line(14, 33, 196, 33);
    
    // 2. Document Title
    doc.setFontSize(13);
    doc.setFont('helvetica', 'bold');
    const titleText = isSw 
      ? 'MKATABA WA MKOPO NA MASHARTI (LOAN AGREEMENT)' 
      : 'LOAN AGREEMENT & TERMS CONTRACT';
    doc.text(titleText, 105, 42, { align: 'center' });
    
    // 3. Basic Loan Context Block
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(`Loan ID / Namba ya Mkopo: ${loan.id}`, 14, 52);
    doc.text(`Date / Tarehe: ${new Date(loan.date).toLocaleDateString()}`, 14, 58);
    doc.text(`Duration / Muda wa Mkopo: ${loan.loanDurationMonths} ${isSw ? 'Miezi' : 'Months'}`, 14, 64);
    
    doc.text(`Loan Officer / Ofisa Mikopo: ${loan.cashierName || 'Admin'}`, 115, 52);
    doc.text(`Flat Interest Rate / Riba ya Mkopo: ${loan.loanInterestRate || 0}%`, 115, 58);
    
    // 4. Section 1: Parties Info
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.text(isSw ? '1. TAARIFA ZA MKOPAJI NA MDHAMINI' : '1. BORROWER & GUARANTOR DETAILS', 14, 76);
    doc.setLineWidth(0.2);
    doc.line(14, 78, 196, 78);
    
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(`${isSw ? 'Jina la Mkopaji' : 'Borrower Name'}: ${customerName}`, 14, 84);
    doc.text(`${isSw ? 'Namba ya Simu' : 'Phone Number'}: ${customerPhone}`, 14, 90);
    doc.text(`Email Address: ${customerEmail}`, 14, 96);
    
    doc.text(`${isSw ? 'Jina la Mdhamini' : 'Guarantor Name'}: ${loan.loanGuarantor || 'N/A'}`, 115, 84);
    doc.text(`${isSw ? 'Dhamana Iliyowekwa' : 'Collateral Description'}: ${loan.loanCollateral || 'None'}`, 115, 90);
    
    // 5. Section 2: Financial Breakdown
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.text(isSw ? '2. MCHANGANUO WA KIFEDHA & MAREJESHO' : '2. FINANCIAL BREAKDOWN & REPAYMENT SCHEDULE', 14, 108);
    doc.line(14, 110, 196, 110);
    
    const tableHeaders = [[isSw ? 'Kipengele cha Mkataba' : 'Agreement Item', isSw ? 'Maelezo / Thamani' : 'Details / Value']];
    const tableRows = [
      [isSw ? 'Mkopo Mkuu (Loan Principal)' : 'Loan Principal Amount', `TSh ${(loan.loanPrincipal || 0).toLocaleString()}`],
      [isSw ? `Riba ya Makubaliano (${loan.loanInterestRate}%)` : `Contract Interest Rate (${loan.loanInterestRate}%)`, `+ TSh ${interestAmount.toLocaleString()}`],
      [isSw ? 'Jumla Kuu ya Deni (Total Loan Payable)' : 'Total Loan Payable (Debt)', `TSh ${loan.totalAmount.toLocaleString()}`],
      [isSw ? 'Mfumo wa Rejesho (Repayment Frequency)' : 'Repayment Frequency', frequencyText],
      [isSw ? 'Idadi ya Awamu (Total Installments)' : 'Total Planned Installments', `${loan.loanInstallmentsCount || loan.loanDurationMonths} ${isSw ? 'Awamu' : 'Installments'}`],
      [isSw ? 'Kiasi cha Kila Awamu (Installment Amount)' : 'Installment Repayment Amount', `TSh ${installmentAmt.toLocaleString()} / ${isSw ? 'kila awamu' : 'installment'}`]
    ];
    
    autoTable(doc, {
      head: tableHeaders,
      body: tableRows,
      startY: 114,
      theme: 'striped',
      headStyles: { fillColor: [16, 185, 129] }, // Emerald-600 color to match the POS theme
      columnStyles: {
        0: { cellWidth: 110 },
        1: { cellWidth: 70, halign: 'right' }
      }
    });
    
    const finalY = (doc as any).lastAutoTable.finalY + 12;
    
    // 6. Section 3: Terms
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.text(isSw ? '3. MAKUBALIANO NA MASHARTI YA KISHERIA' : '3. TERMS & CONDITIONS', 14, finalY);
    doc.line(14, finalY + 2, 196, finalY + 2);
    
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'normal');
    
    let terms = [];
    if (isSw) {
      terms = [
        "1. Mkopaji anakiri kupokea kiasi cha mkopo kilichoainishwa hapo juu kikamilifu na anaahidi kurejesha pamoja na riba katika muda uliowekwa.",
        "2. Malipo yote ya marejesho yanatakiwa kulipwa kwa wakati kulingana na ratiba ya marejesho na mchanganuo uliokubaliwa.",
        "3. Ikitokea mkopaji amechelewesha marejesho, Taasisi itachukua hatua za kisheria ikiwemo kukamata dhamana iliyotolewa ili kufidia deni.",
        "4. Mdhamini anakubali kisheria kulipa deni hili lote ikitokea Mkopaji ameshindwa au ametoroka bila kumaliza deni hili."
      ];
    } else {
      terms = [
        "1. The Borrower acknowledges full receipt of the Loan Principal and unconditionally promises to repay the entire balance plus interest on or before the due date.",
        "2. Repayments must be paid strictly on schedule. Late fees or collateral liquidations may apply for payments overdue by more than 14 days.",
        "3. In the event of default, the Lender reserves the absolute legal right to seize, hold, or sell the Collateral listed in Section 1 to recover outstanding balances.",
        "4. The Guarantor legally assumes 100% financial liability for this contract in case of borrower default or disappearance."
      ];
    }
    
    let currentY = finalY + 8;
    terms.forEach(term => {
      const splitTerm = doc.splitTextToSize(term, 180);
      doc.text(splitTerm, 14, currentY);
      currentY += (splitTerm.length * 5);
    });
    
    // 7. Signatures Block
    currentY += 15;
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    
    // Prevent drawing signatures off-page
    if (currentY > 250) {
      doc.addPage();
      currentY = 25;
    }
    
    doc.line(14, currentY + 12, 65, currentY + 12);
    doc.text(isSw ? "Sahihi ya Mkopaji" : "Borrower Signature", 14, currentY + 17);
    doc.setFont('helvetica', 'normal');
    doc.text(customerName, 14, currentY + 21);
    
    doc.setFont('helvetica', 'bold');
    doc.line(75, currentY + 12, 130, currentY + 12);
    doc.text(isSw ? "Sahihi ya Mdhamini" : "Guarantor Signature", 75, currentY + 17);
    doc.setFont('helvetica', 'normal');
    doc.text(loan.loanGuarantor || 'N/A', 75, currentY + 21);
    
    doc.setFont('helvetica', 'bold');
    doc.line(140, currentY + 12, 196, currentY + 12);
    doc.text(isSw ? "Sahihi ya Ofisa Mikopo" : "Lender Signature", 140, currentY + 17);
    doc.setFont('helvetica', 'normal');
    doc.text(settings.storeName || 'Nexus Microfinance', 140, currentY + 21);
    
    doc.save(`Mkataba_Mkopo_${loan.id}.pdf`);
  };

  // Upload original template or signed loan contract (enforces Max 5MB & compresses scanned images)
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, field: 'loanContractFile' | 'loanSignedContractFile') => {
    if (!selectedLoanForContract) return;
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
      const actualMb = (file.size / (1024 * 1024)).toFixed(2);
      showAlert(
        settings.language === 'sw' ? 'Faili Kubwa Sana' : 'File Too Large',
        settings.language === 'sw'
          ? `Faili lina ukubwa wa ${actualMb} MB. Kiwango cha juu kinachoruhusiwa ni ${MAX_IMAGE_UPLOAD_MB} MB.`
          : `File size is ${actualMb} MB. Maximum allowed size is ${MAX_IMAGE_UPLOAD_MB} MB.`
      );
      return;
    }

    const saveContractContent = (base64Content: string) => {
      const updatedLoan: Sale = {
        ...selectedLoanForContract,
        [field]: {
          name: file.name,
          content: base64Content,
          uploadedAt: new Date().toISOString()
        }
      };

      updateSale(updatedLoan);
      setSelectedLoanForContract(updatedLoan); // Update local state
      showAlert(
        settings.language === 'sw' ? 'Mkataba Umepakiwa' : 'Contract Uploaded',
        settings.language === 'sw'
          ? 'Faili ya mkataba imepakiwa na kuhifadhiwa kikamilifu.'
          : 'The contract file was successfully uploaded and stored.'
      );
    };

    if (file.type && file.type.toLowerCase().startsWith('image/')) {
      try {
        const processed = await processImageFileUpload(file, {
          maxDimension: 1200,
          quality: 0.85,
          language: settings.language,
        });
        saveContractContent(processed.dataUrl);
      } catch (err: any) {
        showAlert(
          settings.language === 'sw' ? 'Hitilafu ya Picha' : 'Image Error',
          err?.message || (settings.language === 'sw' ? 'Imeshindwa kusoma picha ya mkataba.' : 'Failed to process contract image.')
        );
      }
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      saveContractContent(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  // Download uploaded files
  const handleFileDownload = (fileData: { name: string; content: string }) => {
    const link = document.createElement('a');
    link.href = fileData.content;
    link.download = fileData.name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Remove uploaded files
  const handleRemoveUploadedFile = (field: 'loanContractFile' | 'loanSignedContractFile') => {
    if (!selectedLoanForContract) return;
    showConfirm(
      settings.language === 'sw' ? 'Ondoa Faili?' : 'Remove File?',
      settings.language === 'sw' 
        ? 'Je, una uhakika unataka kufuta mkataba huu uliopakiwa?' 
        : 'Are you sure you want to delete this uploaded contract file?',
      () => {
        const updatedLoan: Sale = {
          ...selectedLoanForContract,
          [field]: undefined
        };
        updateSale(updatedLoan);
        setSelectedLoanForContract(updatedLoan);
        showAlert(
          settings.language === 'sw' ? 'Imefutwa' : 'Deleted',
          settings.language === 'sw' ? 'Faili limefutwa.' : 'File deleted successfully.'
        );
      }
    );
  };

  // Calculated expected scheduled installments list
  const calculatedInstallments = useMemo(() => {
    if (!selectedLoanForRepayment) return [];
    const count = selectedLoanForRepayment.loanInstallmentsCount || selectedLoanForRepayment.loanDurationMonths || 1;
    const total = selectedLoanForRepayment.totalAmount;
    const singleAmount = Math.round(total / count);
    const paidSoFar = selectedLoanForRepayment.amountPaidSoFar || 0;
    
    const items = [];
    let remainingPaid = paidSoFar;
    
    for (let i = 1; i <= count; i++) {
      const installmentAmt = i === count ? (total - (singleAmount * (count - 1))) : singleAmount;
      
      let paidAmount = 0;
      let status: 'PAID' | 'PARTIAL' | 'PENDING' = 'PENDING';
      
      if (remainingPaid >= installmentAmt) {
        paidAmount = installmentAmt;
        remainingPaid -= installmentAmt;
        status = 'PAID';
      } else if (remainingPaid > 0) {
        paidAmount = remainingPaid;
        remainingPaid = 0;
        status = 'PARTIAL';
      } else {
        paidAmount = 0;
        status = 'PENDING';
      }
      
      items.push({
        number: i,
        amount: installmentAmt,
        paidAmount,
        status
      });
    }
    return items;
  }, [selectedLoanForRepayment]);

  // New Borrower Modal State
  const [isNewBorrowerModalOpen, setIsNewBorrowerModalOpen] = useState(false);
  const [newBorrowerName, setNewBorrowerName] = useState('');
  const [newBorrowerPhone, setNewBorrowerPhone] = useState('');
  const [newBorrowerEmail, setNewBorrowerEmail] = useState('');
  const [newBorrowerNida, setNewBorrowerNida] = useState('');
  const [newBorrowerBusiness, setNewBorrowerBusiness] = useState('');
  const [newBorrowerAddress, setNewBorrowerAddress] = useState('');
  const [newBorrowerIncome, setNewBorrowerIncome] = useState('');
  const [newBorrowerEmergencyName, setNewBorrowerEmergencyName] = useState('');
  const [newBorrowerEmergencyPhone, setNewBorrowerEmergencyPhone] = useState('');
  const [newBorrowerGender, setNewBorrowerGender] = useState<'MALE' | 'FEMALE' | 'OTHER'>('MALE');

  // Filter Loans State
  const [loanSearchTerm, setLoanSearchTerm] = useState('');
  const [loanFilterStatus, setLoanFilterStatus] = useState<'ALL' | 'ACTIVE' | 'PAID'>('ALL');
  const [loanDateFrom, setLoanDateFrom] = useState('');
  const [loanDateTo, setLoanDateTo] = useState('');
  const [loanCurrentPage, setLoanCurrentPage] = useState(1);
  const [loanItemsPerPage, setLoanItemsPerPage] = useState<number | 'all'>(10);

  // Filter products that represent loan types
  const loanProducts = useMemo(() => {
    return products.filter(p => p.categoryId === 'cat-micro-1' || p.categoryId === 'cat-micro-2' || p.categoryId === 'cat-micro-3' || p.sku.startsWith('MKOPO'));
  }, [products]);

  // Retrieve active loans (sales where isLoan is true)
  const activeLoans = useMemo(() => {
    return sales.filter(s => s.isLoan === true);
  }, [sales]);

  // Calculate calculations
  const principalAmount = useMemo(() => {
    if (selectedProduct) return selectedProduct.price;
    const num = parseFloat(customPrincipal);
    return isNaN(num) ? 0 : num;
  }, [selectedProduct, customPrincipal]);

  const calculatedInterest = useMemo(() => {
    return Math.round(principalAmount * (interestRate / 100));
  }, [principalAmount, interestRate]);

  const totalPayableAmount = useMemo(() => {
    return principalAmount + calculatedInterest;
  }, [principalAmount, calculatedInterest]);

  const installmentsCount = useMemo(() => {
    if (repaymentFrequency === 'WEEKLY') {
      return durationMonths * 4;
    } else if (repaymentFrequency === 'BIWEEKLY') {
      return durationMonths * 2;
    } else if (repaymentFrequency === 'MONTHLY') {
      return durationMonths;
    } else {
      const num = parseInt(customInstallmentsCount);
      return isNaN(num) || num <= 0 ? 1 : num;
    }
  }, [repaymentFrequency, durationMonths, customInstallmentsCount]);

  const installmentAmount = useMemo(() => {
    if (installmentsCount <= 0) return totalPayableAmount;
    return Math.round(totalPayableAmount / installmentsCount);
  }, [totalPayableAmount, installmentsCount]);

  const monthlyInstallment = useMemo(() => {
    if (durationMonths <= 0) return totalPayableAmount;
    return Math.round(totalPayableAmount / durationMonths);
  }, [totalPayableAmount, durationMonths]);

  const weeklyInstallment = useMemo(() => {
    if (durationMonths <= 0) return Math.round(totalPayableAmount / 4);
    return Math.round(totalPayableAmount / (durationMonths * 4));
  }, [totalPayableAmount, durationMonths]);

  // Filtered Loans for Ledger
  const filteredLoans = useMemo(() => {
    return activeLoans.filter(loan => {
      const customer = customers.find(c => c.id === loan.customerId);
      const customerName = customer ? customer.name.toLowerCase() : 'guest borrower';
      const matchesSearch = customerName.includes(loanSearchTerm.toLowerCase()) || loan.id.includes(loanSearchTerm);
      
      const outstanding = loan.totalAmount - (loan.amountPaidSoFar || 0);
      const matchesFilter = 
        loanFilterStatus === 'ALL' ? true :
        loanFilterStatus === 'ACTIVE' ? outstanding > 0 :
        outstanding <= 0;

      // Date Range Filter
      let matchesDate = true;
      if (loanDateFrom) {
        const fromDate = new Date(loanDateFrom);
        fromDate.setHours(0, 0, 0, 0);
        const loanDate = new Date(loan.date);
        loanDate.setHours(0, 0, 0, 0);
        if (loanDate < fromDate) matchesDate = false;
      }
      if (loanDateTo) {
        const toDate = new Date(loanDateTo);
        toDate.setHours(23, 59, 59, 999);
        const loanDate = new Date(loan.date);
        if (loanDate > toDate) matchesDate = false;
      }

      return matchesSearch && matchesFilter && matchesDate;
    }).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [activeLoans, customers, loanSearchTerm, loanFilterStatus, loanDateFrom, loanDateTo]);

  // Reset pagination to first page when search or date filters change
  useEffect(() => {
    setLoanCurrentPage(1);
  }, [loanSearchTerm, loanFilterStatus, loanDateFrom, loanDateTo, loanItemsPerPage]);

  const paginatedLoans = useMemo(() => {
    if (loanItemsPerPage === 'all') return filteredLoans;
    const startIndex = (loanCurrentPage - 1) * loanItemsPerPage;
    return filteredLoans.slice(startIndex, startIndex + loanItemsPerPage);
  }, [filteredLoans, loanCurrentPage, loanItemsPerPage]);

  const totalLoanPages = useMemo(() => {
    if (loanItemsPerPage === 'all') return 1;
    return Math.ceil(filteredLoans.length / loanItemsPerPage);
  }, [filteredLoans, loanItemsPerPage]);

  // KPI calculations
  const totalPrincipalDisbursed = useMemo(() => {
    return activeLoans.reduce((acc, curr) => acc + (curr.loanPrincipal || curr.totalAmount), 0);
  }, [activeLoans]);

  const totalRepaymentsCollected = useMemo(() => {
    return activeLoans.reduce((acc, curr) => acc + (curr.amountPaidSoFar || 0), 0);
  }, [activeLoans]);

  const outstandingPortfolio = useMemo(() => {
    return activeLoans.reduce((acc, curr) => {
      const remaining = curr.totalAmount - (curr.amountPaidSoFar || 0);
      return acc + (remaining > 0 ? remaining : 0);
    }, 0);
  }, [activeLoans]);

  const totalInterestExpected = useMemo(() => {
    return activeLoans.reduce((acc, curr) => acc + (curr.loanInterestRate ? Math.round((curr.loanPrincipal || 0) * (curr.loanInterestRate / 100)) : 0), 0);
  }, [activeLoans]);

  const loanCapital = useMemo(() => {
    return settings.loanCapital ?? 10000000;
  }, [settings.loanCapital]);

  const availableCapital = useMemo(() => {
    return Math.max(0, loanCapital - totalPrincipalDisbursed + totalRepaymentsCollected);
  }, [loanCapital, totalPrincipalDisbursed, totalRepaymentsCollected]);

  // Repayment warnings and overdue alerts
  const repaymentNotifications = useMemo(() => {
    const threshold = settings.loanReminderDaysThreshold ?? 3;
    const notifications: {
      loan: Sale;
      customer: Customer | undefined;
      daysRemaining: number;
      isOverdue: boolean;
      installmentAmt: number;
      nextDueDate: Date | null;
    }[] = [];

    activeLoans.forEach(loan => {
      const remaining = loan.totalAmount - (loan.amountPaidSoFar || 0);
      if (remaining <= 0) return; // Fully paid, no warning

      const status = getLoanStatus(loan, threshold);
      if (status.isPaid) return;

      if (status.isOverdue || (status.daysRemaining > 0 && status.daysRemaining <= threshold)) {
        const borrower = customers.find(c => c.id === loan.customerId);
        notifications.push({
          loan,
          customer: borrower,
          daysRemaining: status.daysRemaining,
          isOverdue: status.isOverdue,
          installmentAmt: status.installmentAmt,
          nextDueDate: status.nextDueDate
        });
      }
    });

    // Sort: overdue first, then closest due date
    return notifications.sort((a, b) => {
      if (a.isOverdue && !b.isOverdue) return -1;
      if (!a.isOverdue && b.isOverdue) return 1;
      return a.daysRemaining - b.daysRemaining;
    });
  }, [activeLoans, customers, settings.loanReminderDaysThreshold]);

  const handleOpenReminderModal = (loan: Sale, customer: Customer) => {
    const status = getLoanStatus(loan, settings.loanReminderDaysThreshold ?? 3);
    let msg = '';
    if (status.isOverdue) {
      msg = settings.language === 'sw'
        ? `Habari ${customer.name}, marejesho yako ya mkopo ya kiasi cha TSh ${status.installmentAmt.toLocaleString()} yamepitisha muda wa malipo. Wasiliana nasi kufanya marejesho haraka. Ahsante!`
        : `Dear ${customer.name}, your loan repayment of TSh ${status.installmentAmt.toLocaleString()} is overdue. Please contact us immediately to complete your repayment. Thank you!`;
    } else {
      msg = settings.language === 'sw'
        ? `Habari ${customer.name}, tunakukumbusha kuwa imebaki siku ${status.daysRemaining} kufanya marejesho ya mkopo ya kiasi cha TSh ${status.installmentAmt.toLocaleString()}. Ahsante kwa uaminifu wako!`
        : `Dear ${customer.name}, this is a friendly reminder that you have ${status.daysRemaining} days remaining to make your scheduled loan repayment of TSh ${status.installmentAmt.toLocaleString()}. Thank you!`;
    }

    setSelectedLoanForReminder(loan);
    setReminderCustomer(customer);
    setReminderMessage(msg);
    setIsReminderModalOpen(true);
  };

  const handleSendDirectEmail = async () => {
    if (!reminderCustomer || !reminderCustomer.email) return;
    setIsSendingEmail(true);
    try {
      const subject = settings.language === 'sw' ? 'Kikumbusho cha Kurejesha Mkopo' : 'Loan Repayment Reminder';
      const success = await sendDirectCustomEmail(settings, reminderCustomer.email, subject, reminderMessage);
      if (success) {
        showAlert(
          settings.language === 'sw' ? 'Ujumbe Umetumwa' : 'Email Sent',
          settings.language === 'sw'
            ? `Barua pepe ya kikumbusho imetumwa kwa ${reminderCustomer.name} (${reminderCustomer.email}) kwa ufanisi.`
            : `Reminder email has been sent to ${reminderCustomer.name} (${reminderCustomer.email}) successfully.`
        );
        setIsReminderModalOpen(false);
      } else {
        showAlert(
          settings.language === 'sw' ? 'Imeshindikana' : 'Failed',
          settings.language === 'sw'
            ? 'Imeshindikana kutuma barua pepe. Tafadhali hakikisha kuwa huduma ya barua pepe imewezeshwa kwenye mipangilio.'
            : 'Failed to send email. Please ensure email service is enabled in settings.'
        );
      }
    } catch (err) {
      console.error(err);
      showAlert(
        settings.language === 'sw' ? 'Hitilafu' : 'Error',
        settings.language === 'sw' ? 'Hitilafu imetokea wakati wa kutuma barua pepe.' : 'An error occurred while sending email.'
      );
    } finally {
      setIsSendingEmail(false);
    }
  };

  // Handle New Borrower Registration
  const handleCreateBorrower = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBorrowerName.trim() || !newBorrowerPhone.trim()) {
      showAlert(
        settings.language === 'sw' ? 'Sajili Mkopaji' : 'Add Borrower',
        settings.language === 'sw' ? 'Tafadhali jaza Jina na Simu.' : 'Please enter Borrower Name and Phone.'
      );
      return;
    }

    const newCust: Customer = {
      id: 'cust-' + Math.floor(Math.random() * 900000 + 100000),
      name: newBorrowerName,
      phone: newBorrowerPhone,
      email: newBorrowerEmail || `${newBorrowerName.toLowerCase().replace(/\s+/g, '')}@micro.com`,
      totalSpent: 0,
      nidaNumber: newBorrowerNida,
      businessType: newBorrowerBusiness,
      residentialAddress: newBorrowerAddress,
      monthlyIncome: newBorrowerIncome ? parseFloat(newBorrowerIncome) : undefined,
      emergencyContactName: newBorrowerEmergencyName,
      emergencyContactPhone: newBorrowerEmergencyPhone,
      gender: newBorrowerGender,
      borrowerStatus: 'ACTIVE'
    };

    addCustomer(newCust);
    setSelectedCustomer(newCust.id);
    setNewBorrowerName('');
    setNewBorrowerPhone('');
    setNewBorrowerEmail('');
    setNewBorrowerNida('');
    setNewBorrowerBusiness('');
    setNewBorrowerAddress('');
    setNewBorrowerIncome('');
    setNewBorrowerEmergencyName('');
    setNewBorrowerEmergencyPhone('');
    setNewBorrowerGender('MALE');
    setIsNewBorrowerModalOpen(false);

    showAlert(
      settings.language === 'sw' ? 'Mkopaji Amesajiliwa' : 'Borrower Registered',
      settings.language === 'sw' 
        ? `Mkopaji ${newCust.name} amesajiliwa kwenye mfumo kwa ufanisi.` 
        : `Borrower ${newCust.name} has been successfully added.`
    );
  };

  // Issue Loan Action
  const handleIssueLoan = () => {
    if (!selectedCustomer) {
      showAlert(
        settings.language === 'sw' ? 'Chagua Mkopaji' : 'Select Borrower',
        settings.language === 'sw' ? 'Tafadhali mchague mkopaji kwanza.' : 'Please select a borrower first.'
      );
      return;
    }
    if (principalAmount <= 0) {
      showAlert(
        settings.language === 'sw' ? 'Weka Kiasi' : 'Enter Amount',
        settings.language === 'sw' ? 'Kiasi cha mkopo kinatakiwa kuwa kikubwa kuliko 0.' : 'Loan principal must be greater than 0.'
      );
      return;
    }

    if (principalAmount > availableCapital) {
      showAlert(
        settings.language === 'sw' ? 'Mtaji Hautoshi' : 'Insufficient Capital',
        settings.language === 'sw' 
          ? `Imeshindikana! Mtaji uliobaki wa kukopesha (${formatPrice(availableCapital)}) hautoshi kutoa mkopo wa ${formatPrice(principalAmount)}.` 
          : `Failed! The remaining loanable capital (${formatPrice(availableCapital)}) is insufficient to issue a loan of ${formatPrice(principalAmount)}.`
      );
      return;
    }

    const borrower = customers.find(c => c.id === selectedCustomer);
    const loanName = selectedProduct ? selectedProduct.name : `Custom Loan - TSh ${principalAmount.toLocaleString()}`;

    const swMsg = `Je, una uhakika unataka kutoa mkopo wa TSh ${principalAmount.toLocaleString()} kwa riba ya ${interestRate}% kwa mteja ${borrower?.name}?`;
    const enMsg = `Are you sure you want to disburse a loan of TSh ${principalAmount.toLocaleString()} with interest of ${interestRate}% to borrower ${borrower?.name}?`;

    showConfirm(
      settings.language === 'sw' ? 'Thibitisha Kutoa Mkopo' : 'Confirm Loan Disbursement',
      settings.language === 'sw' ? swMsg : enMsg,
      () => {
        setDisbursing(true);
        setTimeout(() => {
          const shortId = Math.floor(1000 + Math.random() * 9000).toString();
          
          const newLoanTransaction: Sale = {
            id: 'LN' + shortId,
            date: new Date().toISOString(),
            totalAmount: totalPayableAmount,
            items: [
              {
                productId: selectedProduct?.id || 'custom-loan',
                productName: loanName,
                quantity: 1,
                priceAtSale: totalPayableAmount
              }
            ],
            cashierName: user?.name || 'Admin',
            customerId: selectedCustomer,
            paymentMethod: PaymentMethod.DEBT,
            amountTendered: 0,
            change: 0,
            isDebt: true,
            status: 'DEBT',
            amountPaidSoFar: 0,
            debtPayments: [],
            // Loan specific properties
            isLoan: true,
            loanPrincipal: principalAmount,
            loanInterestRate: interestRate,
            loanDurationMonths: durationMonths,
            loanGuarantor: guarantorName || 'N/A',
            loanCollateral: collateralDesc || 'None',
            loanRepaymentFrequency: repaymentFrequency,
            loanInstallmentsCount: installmentsCount
          };

          addSale(newLoanTransaction);
          
          // Clear form
          setSelectedProduct(null);
          setCustomPrincipal('');
          setGuarantorName('');
          setCollateralDesc('');
          setSelectedCustomer('');
          setRepaymentFrequency('MONTHLY');
          setCustomInstallmentsCount('3');
          setDisbursing(false);

          showAlert(
            settings.language === 'sw' ? 'Mkopo Umetolewa kikamilifu!' : 'Loan Disbursed Successfully!',
            settings.language === 'sw' 
              ? `Mkopo wa TSh ${totalPayableAmount.toLocaleString()} (Pamoja na Riba) umetolewa na kusajiliwa kwa mteja ${borrower?.name}.`
              : `Loan of TSh ${totalPayableAmount.toLocaleString()} (including interest) has been disbursed and registered for borrower ${borrower?.name}.`
          );
        }, 800);
      }
    );
  };

  // Repayment Action
  const handleRecordRepayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLoanForRepayment) return;
    
    const amt = parseFloat(repaymentAmount);
    if (isNaN(amt) || amt <= 0) {
      showAlert(
        settings.language === 'sw' ? 'Hitilafu ya Kiasi' : 'Invalid Amount',
        settings.language === 'sw' ? 'Weka kiasi sahihi cha marejesho.' : 'Please enter a valid repayment amount.'
      );
      return;
    }

    const penaltyAmt = isLateRepayment && settings.enableLoanPenalty ? (parseFloat(penaltyAmountInput) || 0) : 0;
    const outstanding = (selectedLoanForRepayment.totalAmount + penaltyAmt) - (selectedLoanForRepayment.amountPaidSoFar || 0);
    if (amt > outstanding) {
      showAlert(
        settings.language === 'sw' ? 'Kiasi Kimezidi' : 'Overpaid Amount',
        settings.language === 'sw' 
          ? `Kiasi cha marejesho kimezidi deni lililosalia (pamoja na penati) la TSh ${outstanding.toLocaleString()}.` 
          : `Repayment amount exceeds remaining outstanding debt (with penalty) of TSh ${outstanding.toLocaleString()}.`
      );
      return;
    }

    const currentPaid = selectedLoanForRepayment.amountPaidSoFar || 0;
    const nextPaid = currentPaid + amt;
    const nextTotalAmount = selectedLoanForRepayment.totalAmount + penaltyAmt;
    const nextStatus = nextPaid >= nextTotalAmount ? 'COMPLETED' : 'DEBT';

    const penaltyNotesText = penaltyAmt > 0 
      ? (settings.language === 'sw' 
          ? ` (Inajumuisha Faini ya Kuchelewa ya TSh ${penaltyAmt.toLocaleString()})` 
          : ` (Includes Late Penalty of TSh ${penaltyAmt.toLocaleString()})`)
      : '';
    const paymentNote = repaymentNotes 
      ? repaymentNotes + penaltyNotesText
      : (settings.language === 'sw' 
          ? `Rejesho la kawaida${penaltyNotesText}` 
          : `Regular repayment installment${penaltyNotesText}`);

    const updatedPayments = [
      ...(selectedLoanForRepayment.debtPayments || []),
      {
        date: new Date().toISOString(),
        amount: amt,
        penaltyApplied: penaltyAmt,
        paymentMethod: repaymentMethod,
        paymentChannel: repaymentChannel,
        notes: paymentNote
      }
    ];

    const updatedLoan: Sale = {
      ...selectedLoanForRepayment,
      totalAmount: nextTotalAmount,
      amountPaidSoFar: nextPaid,
      status: nextStatus,
      debtPayments: updatedPayments
    };

    updateSale(updatedLoan);

    // Save state
    setSelectedLoanForRepayment(null);
    setRepaymentAmount('');
    setRepaymentNotes('');
    setIsLateRepayment(false);
    setPenaltyAmountInput('0');

    showAlert(
      settings.language === 'sw' ? 'Rejesho Imerekodiwa' : 'Repayment Recorded',
      settings.language === 'sw' 
        ? `Rejesho la TSh ${amt.toLocaleString()} limepokelewa na kurekodiwa kwa ufanisi.${penaltyAmt > 0 ? ` Faini ya TSh ${penaltyAmt.toLocaleString()} imeongezwa.` : ''}` 
        : `Repayment installment of TSh ${amt.toLocaleString()} successfully received.${penaltyAmt > 0 ? ` Penalty of TSh ${penaltyAmt.toLocaleString()} applied.` : ''}`
    );
  };

  // Print Loan Agreement Trigger
  const handlePrintAgreement = (loan: Sale) => {
    setAgreementLoan(loan);
    setTimeout(() => {
      window.print();
    }, 300);
  };

  return (
    <div className="px-3 sm:px-4 md:px-5 py-4 space-y-5 md:space-y-6 w-full">
      
      {/* SECTION: Repayment Reminder Notifications & Threshold Settings */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-100 dark:border-slate-800 shadow-sm p-6 space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b border-gray-100 dark:border-slate-800">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-amber-50 dark:bg-amber-950/30 text-amber-600 rounded-xl relative">
              <Bell className="w-5 h-5" />
              {repaymentNotifications.length > 0 && (
                <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[9px] font-black w-4.5 h-4.5 rounded-full flex items-center justify-center animate-bounce">
                  {repaymentNotifications.length}
                </span>
              )}
            </div>
            <div>
              <h2 className="text-base font-black text-gray-900 dark:text-white">
                {settings.language === 'sw' ? 'Arifa za Marejesho ya Mikopo' : 'Repayment Reminder Notifications'}
              </h2>
              <p className="text-xs text-gray-400 font-medium">
                {settings.language === 'sw' 
                  ? 'Gundua na uwaarifu wakopaji ambao tarehe yao ya marejesho inakaribia au kupita' 
                  : 'Track and notify borrowers whose repayment deadlines are near or overdue'}
              </p>
            </div>
          </div>
          
          {/* Threshold Config Dropdown */}
          <div className="flex items-center space-x-2 bg-gray-50 dark:bg-slate-800 px-3 py-1.5 rounded-xl border border-gray-100 dark:border-slate-750">
            <label className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide shrink-0">
              {settings.language === 'sw' ? 'Notisi ya Siku:' : 'Notice Period (Days):'}
            </label>
            <select
              value={settings.loanReminderDaysThreshold ?? 3}
              onChange={(e) => {
                updateSettings({
                  ...settings,
                  loanReminderDaysThreshold: Number(e.target.value)
                });
              }}
              className="bg-transparent text-xs font-black text-gray-800 dark:text-white outline-none border-none pr-6 cursor-pointer"
            >
              <option value={1}>1 {settings.language === 'sw' ? 'Siku' : 'Day'}</option>
              <option value={2}>2 {settings.language === 'sw' ? 'Siku' : 'Days'}</option>
              <option value={3}>3 {settings.language === 'sw' ? 'Siku' : 'Days'}</option>
              <option value={5}>5 {settings.language === 'sw' ? 'Siku' : 'Days'}</option>
              <option value={7}>7 {settings.language === 'sw' ? 'Siku' : 'Days'}</option>
              <option value={10}>10 {settings.language === 'sw' ? 'Siku' : 'Days'}</option>
              <option value={14}>14 {settings.language === 'sw' ? 'Siku' : 'Days'}</option>
            </select>
          </div>
        </div>

        {repaymentNotifications.length === 0 ? (
          <div className="text-center py-4 text-gray-400 dark:text-gray-500 text-xs font-medium">
            ✨ {settings.language === 'sw' ? 'Hakuna wakopaji wanaohitaji kukumbushwa kwa sasa kulingana na chujio cha siku.' : 'No borrowers require reminders currently based on the days threshold.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 max-h-[250px] overflow-y-auto pr-1">
            {repaymentNotifications.map(({ loan, customer, daysRemaining, isOverdue, installmentAmt, nextDueDate }) => {
              if (!customer) return null;
              return (
                <div 
                  key={loan.id}
                  className={`p-4 rounded-2xl border flex flex-col justify-between space-y-3 transition-all ${
                    isOverdue 
                      ? 'border-red-100 bg-red-50/20 dark:border-red-950/20 dark:bg-red-950/10' 
                      : 'border-amber-100 bg-amber-50/10 dark:border-amber-950/20 dark:bg-amber-950/5'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex justify-between items-start">
                      <div className="flex items-center space-x-1.5">
                        <span className={`w-2 h-2 rounded-full ${isOverdue ? 'bg-red-500 animate-ping' : 'bg-amber-500 animate-pulse'}`} />
                        <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded ${
                          isOverdue ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        }`}>
                          {isOverdue 
                            ? (settings.language === 'sw' ? 'MUDA UMEISHA' : 'OVERDUE') 
                            : (settings.language === 'sw' ? `${daysRemaining} SIKU ZIMEBAKI` : `${daysRemaining} DAYS LEFT`)}
                        </span>
                      </div>
                      <span className="text-[10px] text-gray-400 font-mono font-bold">ID: {loan.id}</span>
                    </div>

                    <h4 className="font-bold text-sm text-gray-800 dark:text-white leading-tight">
                      {customer.name}
                    </h4>
                    <p className="text-[11px] text-gray-400 dark:text-gray-500 font-medium">
                      Simu: <span className="font-mono text-gray-600 dark:text-gray-400">{customer.phone}</span>
                    </p>

                    <div className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                      {settings.language === 'sw' ? 'Kiasi cha Rejesho:' : 'Repayment Amount:'}{' '}
                      <span className="font-extrabold text-emerald-600 dark:text-emerald-400 font-mono">
                        {formatPrice(installmentAmt)}
                      </span>
                    </div>

                    {isOverdue ? (
                      <div className="text-[11px] text-red-600 dark:text-red-400 font-black flex items-center gap-1 mt-1 bg-red-100/50 dark:bg-red-950/40 p-2 rounded-lg">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{settings.language === 'sw' ? 'Wasiliana na mteja mara moja kufanya marejesho!' : 'Contact customer immediately to complete repayment!'}</span>
                      </div>
                    ) : (
                      <div className="text-[11px] text-gray-400 font-medium mt-1">
                        {settings.language === 'sw' ? 'Tarehe ya mwisho:' : 'Due date:'}{' '}
                        <span className="font-bold text-gray-600 dark:text-gray-400">
                          {nextDueDate ? nextDueDate.toLocaleDateString() : 'N/A'}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="pt-2 border-t border-gray-100 dark:border-slate-800 flex justify-end">
                    <button
                      type="button"
                      onClick={() => handleOpenReminderModal(loan, customer)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-black transition-colors flex items-center gap-1.5 ${
                        isOverdue 
                          ? 'bg-red-600 hover:bg-red-700 text-white shadow-sm shadow-red-500/20' 
                          : 'bg-amber-600 hover:bg-amber-700 text-white shadow-sm shadow-amber-500/20'
                      }`}
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{settings.language === 'sw' ? 'Tuma Kikumbusho' : 'Send Reminder'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* KPI Cards / Maelezo ya Haraka */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        {/* CARD 1: Mtaji wa Mikopo */}
        <div className="bg-white p-6 rounded-2xl border border-gray-100 flex flex-col justify-between shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-indigo-50 text-indigo-600 rounded-xl">
              <Landmark className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider">
                {settings.language === 'sw' ? 'Mtaji wa Mikopo' : 'Total Loan Capital'}
              </p>
              <p className="text-lg font-black text-gray-900 mt-0.5">{formatPrice(loanCapital)}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setTempCapitalInput(loanCapital.toString());
              setIsCapitalModalOpen(true);
            }}
            className="mt-3 text-[10px] text-indigo-600 font-extrabold hover:underline flex items-center gap-1 self-start"
          >
            <Edit className="w-3 h-3" />
            {settings.language === 'sw' ? 'Badili Mtaji' : 'Adjust Capital'}
          </button>
        </div>

        {/* CARD 2: Mtaji Uliobaki */}
        <div className="bg-white p-6 rounded-2xl border border-gray-100 flex flex-col justify-between shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center space-x-3">
            <div className={`p-2.5 rounded-xl ${availableCapital < 1000000 ? 'bg-red-50 text-red-600' : 'bg-emerald-50 text-emerald-600'}`}>
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider">
                {settings.language === 'sw' ? 'Mtaji Uliobaki' : 'Available Capital'}
              </p>
              <p className={`text-lg font-black mt-0.5 ${availableCapital < 1000000 ? 'text-rose-600' : 'text-emerald-600'}`}>{formatPrice(availableCapital)}</p>
            </div>
          </div>
          <span className={`mt-3 text-[9px] font-bold px-2 py-0.5 rounded self-start ${availableCapital < 1000000 ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>
            {availableCapital < 1000000 
              ? (settings.language === 'sw' ? 'Mtaji Umepungua!' : 'Low Capital!') 
              : (settings.language === 'sw' ? 'Mtaji Salama' : 'Ready to Lend')}
          </span>
        </div>

        {/* CARD 3: Mikopo Iliyotolewa */}
        <div className="bg-white p-6 rounded-2xl border border-gray-100 flex flex-col justify-between shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-blue-50 text-blue-600 rounded-xl">
              <Coins className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider">
                {settings.language === 'sw' ? 'Iliyotolewa' : 'Issued Loans'}
              </p>
              <p className="text-lg font-black text-gray-900 mt-0.5">{formatPrice(totalPrincipalDisbursed)}</p>
            </div>
          </div>
          <span className="mt-3 text-[9px] text-gray-450 font-bold self-start uppercase">
            {settings.language === 'sw' ? 'Kiasi cha Awali' : 'Disbursed Principal'}
          </span>
        </div>

        {/* CARD 4: Riba ya Mikopo */}
        <div className="bg-white p-6 rounded-2xl border border-gray-100 flex flex-col justify-between shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-amber-50 text-amber-600 rounded-xl">
              <Percent className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider">
                {settings.language === 'sw' ? 'Riba ya Mikopo' : 'Expected Interest'}
              </p>
              <p className="text-lg font-black text-gray-900 mt-0.5">{formatPrice(totalInterestExpected)}</p>
            </div>
          </div>
          <span className="mt-3 text-[9px] text-gray-450 font-bold self-start uppercase">
            {settings.language === 'sw' ? 'Jumla ya Riba' : 'Accumulated Interest'}
          </span>
        </div>

        {/* CARD 5: Marejesho Yaliyokusanywa */}
        <div className="bg-white p-6 rounded-2xl border border-gray-100 flex flex-col justify-between shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-green-50 text-green-600 rounded-xl">
              <Check className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider">
                {settings.language === 'sw' ? 'Yaliyorejeshwa' : 'Collected'}
              </p>
              <p className="text-lg font-black text-emerald-600 mt-0.5">{formatPrice(totalRepaymentsCollected)}</p>
            </div>
          </div>
          <span className="mt-3 text-[9px] bg-green-50 text-green-700 font-bold px-2 py-0.5 rounded self-start">
            {settings.language === 'sw' ? 'Kwenye Mtaji' : 'Returned Cash'}
          </span>
        </div>

        {/* CARD 6: Kiasi Nje */}
        <div className="bg-white p-6 rounded-2xl border border-gray-100 flex flex-col justify-between shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-red-50 text-red-600 rounded-xl">
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider">
                {settings.language === 'sw' ? 'Kiasi Nje' : 'Active Portfolio'}
              </p>
              <p className="text-lg font-black text-red-600 mt-0.5">{formatPrice(outstandingPortfolio)}</p>
            </div>
          </div>
          <span className="mt-3 text-[9px] text-red-700 bg-red-50 font-bold px-2 py-0.5 rounded self-start uppercase">
            {settings.language === 'sw' ? 'Denidari ya Sasa' : 'Outstanding Bal'}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* LEFT COLUMN: Loan Calculator & Disbursing Form (12-cols -> 5-cols) */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm space-y-6">
            <div className="flex justify-between items-center pb-4 border-b border-gray-100">
              <div className="flex items-center space-x-2">
                <Calculator className="w-5 h-5 text-emerald-600" />
                <h2 className="text-lg font-black text-gray-900">
                  {settings.language === 'sw' ? 'Kikokotoo cha Mikopo' : 'Loan Calculator'}
                </h2>
              </div>
              <button 
                onClick={() => setIsNewBorrowerModalOpen(true)}
                className="flex items-center space-x-1 text-xs text-blue-600 font-bold hover:bg-blue-50 px-2 py-1.5 rounded-lg transition-colors border border-blue-100"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{settings.language === 'sw' ? 'Sajili Mpya' : 'Add Borrower'}</span>
              </button>
            </div>

            <div className="space-y-4">
              {/* Select Customer / Borrower */}
              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">
                  {settings.language === 'sw' ? 'Mkopaji (Select Borrower)' : 'Borrower Name'}
                </label>
                <select
                  value={selectedCustomer}
                  onChange={(e) => setSelectedCustomer(e.target.value)}
                  className="w-full px-4 py-3 bg-gray-50 border-none rounded-xl font-semibold outline-none focus:ring-2 focus:ring-emerald-600 focus:bg-white text-gray-800"
                >
                  <option value="">{settings.language === 'sw' ? '-- Chagua Mkopaji --' : '-- Choose Borrower --'}</option>
                  {customers.map(c => (
                    <option key={c.id} value={c.id}>{c.name} ({c.phone})</option>
                  ))}
                </select>
              </div>

              {selectedCustomer && (() => {
                const b = customers.find(c => c.id === selectedCustomer);
                if (!b) return null;
                const bActiveLoans = activeLoans.filter(l => l.customerId === selectedCustomer && l.status !== 'COMPLETED');
                const bOutstanding = bActiveLoans.reduce((sum, l) => sum + (l.totalAmount - (l.amountPaidSoFar || 0)), 0);
                return (
                  <motion.div 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="p-4 bg-emerald-50/40 border border-emerald-100/50 rounded-2xl space-y-3"
                  >
                    <div className="flex justify-between items-start">
                      <div className="flex items-center space-x-2">
                        <div className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-700 font-extrabold flex items-center justify-center text-xs uppercase">
                          {b.name.charAt(0)}
                        </div>
                        <div>
                          <h4 className="text-xs font-black text-gray-800">{b.name}</h4>
                          <p className="text-[10px] text-gray-400 font-bold">{b.phone} | {b.email}</p>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded-full text-[9px] font-black uppercase">
                        {settings.language === 'sw' ? 'Wasifu Umethibitishwa' : 'Profile Verified'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs pt-1 border-t border-emerald-100/30">
                      <div>
                        <p className="text-[9px] text-gray-400 font-bold uppercase">{settings.language === 'sw' ? 'Namba ya NIDA' : 'NIDA / National ID'}</p>
                        <p className="font-extrabold text-gray-700 font-mono mt-0.5">{b.nidaNumber || 'N/A'}</p>
                      </div>
                      <div>
                        <p className="text-[9px] text-gray-400 font-bold uppercase">{settings.language === 'sw' ? 'Biashara / Kazi' : 'Business/Occupation'}</p>
                        <p className="font-extrabold text-gray-700 mt-0.5">{b.businessType || 'N/A'}</p>
                      </div>
                      <div>
                        <p className="text-[9px] text-gray-400 font-bold uppercase">{settings.language === 'sw' ? 'Makadirio ya Kipato' : 'Monthly Income'}</p>
                        <p className="font-extrabold text-gray-700 mt-0.5">{b.monthlyIncome ? formatPrice(b.monthlyIncome) : 'N/A'}</p>
                      </div>
                      <div>
                        <p className="text-[9px] text-gray-400 font-bold uppercase">{settings.language === 'sw' ? 'Eneo / Anwani' : 'Address'}</p>
                        <p className="font-extrabold text-gray-700 truncate mt-0.5" title={b.residentialAddress}>{b.residentialAddress || 'N/A'}</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs pt-2 border-t border-dashed border-emerald-100/30">
                      <div>
                        <p className="text-[9px] text-gray-400 font-bold uppercase">{settings.language === 'sw' ? 'Mwasiliani wa Dharura' : 'Next of Kin'}</p>
                        <p className="font-extrabold text-gray-700 mt-0.5">{b.emergencyContactName || 'N/A'}</p>
                        {b.emergencyContactPhone && <p className="text-[9px] text-gray-400 font-semibold mt-0.5">{b.emergencyContactPhone}</p>}
                      </div>
                      <div>
                        <p className="text-[9px] text-gray-400 font-bold uppercase">{settings.language === 'sw' ? 'Mikopo / Deni la Sasa' : 'Outstanding Balances'}</p>
                        <p className={`font-black mt-0.5 ${bOutstanding > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                          {bOutstanding > 0 ? `${formatPrice(bOutstanding)} (${bActiveLoans.length} ${settings.language === 'sw' ? 'mikopo' : 'loans'})` : (settings.language === 'sw' ? 'Sina Deni' : 'No Debt')}
                        </p>
                      </div>
                    </div>
                  </motion.div>
                );
              })()}

              {/* Loan Products Presets */}
              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">
                  {settings.language === 'sw' ? 'Aina ya Mkopo (Loan Presets)' : 'Select Loan Preset'}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {loanProducts.map((p) => {
                    const isSelected = selectedProduct?.id === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setSelectedProduct(p);
                          setCustomPrincipal('');
                        }}
                        className={`p-2.5 rounded-xl border text-left flex flex-col justify-between h-20 transition-all ${isSelected ? 'border-emerald-600 bg-emerald-50/50 ring-1 ring-emerald-500' : 'border-gray-100 hover:border-gray-200 bg-gray-50/30'}`}
                      >
                        <span className="text-[10px] font-bold text-gray-400 uppercase truncate w-full">{p.name.split('(')[0]}</span>
                        <span className="text-xs font-black text-gray-800 mt-1">{formatPrice(p.price)}</span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedProduct(null);
                      setCustomPrincipal('100000');
                    }}
                    className={`p-2.5 rounded-xl border text-left flex flex-col justify-between h-20 transition-all ${!selectedProduct ? 'border-emerald-600 bg-emerald-50/50 ring-1 ring-emerald-500' : 'border-gray-100 hover:border-gray-200 bg-gray-50/30'}`}
                  >
                    <span className="text-[10px] font-bold text-gray-400 uppercase">{settings.language === 'sw' ? 'Kiasi Kingine' : 'Custom Loan'}</span>
                    <span className="text-xs font-black text-gray-800 mt-1">TSh Custom</span>
                  </button>
                </div>
              </div>

              {/* Custom Principal Input if custom is chosen */}
              {!selectedProduct && (
                <div className="animate-in fade-in duration-200">
                  <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                    {settings.language === 'sw' ? 'Weka Kiasi cha Mkopo (Principal Amount)' : 'Principal Amount (TSh)'}
                  </label>
                  <div className="relative">
                    <span className="absolute left-4 top-3.5 text-gray-400 font-bold text-sm">TSh</span>
                    <input
                      type="number"
                      placeholder="100,000"
                      value={customPrincipal}
                      onChange={(e) => setCustomPrincipal(e.target.value)}
                      className="w-full pl-12 pr-4 py-3 bg-gray-50 border-none rounded-xl font-bold focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800"
                    />
                  </div>
                </div>
              )}

              {/* Interest Rate & Duration Grid */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                    {settings.language === 'sw' ? 'Riba (Interest %)' : 'Interest Rate (%)'}
                  </label>
                  <select
                    value={interestRate}
                    onChange={(e) => setInterestRate(parseInt(e.target.value))}
                    className="w-full px-3 py-3 bg-gray-50 border-none rounded-xl font-bold focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800 text-sm"
                  >
                    <option value="5">5% {settings.language === 'sw' ? 'Riba' : 'Flat'}</option>
                    <option value="10">10% {settings.language === 'sw' ? 'Riba' : 'Flat'}</option>
                    <option value="15">15% {settings.language === 'sw' ? 'Riba' : 'Flat'}</option>
                    <option value="20">20% {settings.language === 'sw' ? 'Riba' : 'Flat'}</option>
                    <option value="30">30% {settings.language === 'sw' ? 'Riba' : 'Flat'}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                    {settings.language === 'sw' ? 'Kipindi (Duration)' : 'Duration (Months)'}
                  </label>
                  <select
                    value={durationMonths}
                    onChange={(e) => setDurationMonths(parseInt(e.target.value))}
                    className="w-full px-3 py-3 bg-gray-50 border-none rounded-xl font-bold focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800 text-sm"
                  >
                    <option value="1">1 {settings.language === 'sw' ? 'Mwezi' : 'Month'}</option>
                    <option value="2">2 {settings.language === 'sw' ? 'Miezi' : 'Months'}</option>
                    <option value="3">3 {settings.language === 'sw' ? 'Miezi' : 'Months'}</option>
                    <option value="6">6 {settings.language === 'sw' ? 'Miezi' : 'Months'}</option>
                    <option value="12">12 {settings.language === 'sw' ? 'Miezi' : 'Months'}</option>
                  </select>
                </div>
              </div>

              {/* Repayment Frequency & Schedule Setup */}
              <div className="grid grid-cols-2 gap-4 bg-gray-50/50 p-4 rounded-2xl border border-emerald-100/50">
                <div>
                  <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                    {settings.language === 'sw' ? 'Mfumo wa Rejesho' : 'Repayment Frequency'}
                  </label>
                  <select
                    value={repaymentFrequency}
                    onChange={(e) => setRepaymentFrequency(e.target.value)}
                    className="w-full px-3 py-3 bg-white border border-gray-200 rounded-xl font-bold focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800 text-xs"
                  >
                    <option value="WEEKLY">{settings.language === 'sw' ? 'Kila Wiki (Weekly)' : 'Weekly'}</option>
                    <option value="BIWEEKLY">{settings.language === 'sw' ? 'Kila Wiki Mbili (Bi-weekly)' : 'Bi-weekly'}</option>
                    <option value="MONTHLY">{settings.language === 'sw' ? 'Kila Mwezi (Monthly)' : 'Monthly'}</option>
                    <option value="CUSTOM">{settings.language === 'sw' ? 'Idadi Maalum (Custom)' : 'Custom Installments'}</option>
                  </select>
                </div>

                <div>
                  {repaymentFrequency === 'CUSTOM' ? (
                    <div>
                      <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                        {settings.language === 'sw' ? 'Idadi ya Awamu' : 'Number of Repayments'}
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={customInstallmentsCount}
                        onChange={(e) => setCustomInstallmentsCount(e.target.value)}
                        className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl font-bold focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800 text-xs h-[42px]"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">
                        {settings.language === 'sw' ? 'Jumla ya Awamu' : 'Total Repayments'}
                      </label>
                      <div className="px-3 py-2.5 bg-gray-100/80 rounded-xl font-extrabold text-gray-700 text-xs h-[42px] flex items-center justify-between">
                        <span>{installmentsCount}</span>
                        <span className="text-[10px] text-gray-400 font-bold uppercase">
                          {repaymentFrequency === 'WEEKLY' ? (settings.language === 'sw' ? 'Wiki' : 'Weeks') :
                           repaymentFrequency === 'BIWEEKLY' ? (settings.language === 'sw' ? 'Wiki Mbili' : 'Bi-weeks') :
                           (settings.language === 'sw' ? 'Miezi' : 'Months')}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Collateral & Guarantor */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                    {settings.language === 'sw' ? 'Mdhamini (Guarantor)' : 'Guarantor Name'}
                  </label>
                  <input
                    type="text"
                    placeholder="Jina la Mdhamini"
                    value={guarantorName}
                    onChange={(e) => setGuarantorName(e.target.value)}
                    className="w-full px-4 py-2.5 bg-gray-50 border-none rounded-xl font-semibold focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                    {settings.language === 'sw' ? 'Dhamana (Collateral)' : 'Collateral Detail'}
                  </label>
                  <input
                    type="text"
                    placeholder="Mf. Pikipiki au TV"
                    value={collateralDesc}
                    onChange={(e) => setCollateralDesc(e.target.value)}
                    className="w-full px-4 py-2.5 bg-gray-50 border-none rounded-xl font-semibold focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800 text-sm"
                  />
                </div>
              </div>
            </div>

            {/* Simulated Calculations Preview */}
            <div className="bg-emerald-50/50 border border-emerald-100 p-5 rounded-2xl space-y-3">
              <h3 className="text-xs font-bold text-emerald-800 uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles className="w-4 h-4" />
                {settings.language === 'sw' ? 'Mchanganuo wa Malipo' : 'Repayment Estimates'}
              </h3>
              
              <div className="grid grid-cols-2 gap-y-2 text-sm pt-2">
                <span className="text-gray-500">{settings.language === 'sw' ? 'Mkopo Halisi (Principal):' : 'Principal:'}</span>
                <span className="font-extrabold text-gray-900 text-right">{formatPrice(principalAmount)}</span>

                <span className="text-gray-500">{settings.language === 'sw' ? 'Riba Iliyokokotolewa:' : 'Interest Calculated:'}</span>
                <span className="font-bold text-amber-600 text-right">+{formatPrice(calculatedInterest)} ({interestRate}%)</span>

                <div className="col-span-2 border-t border-emerald-100 my-1"></div>

                <span className="text-emerald-800 font-extrabold">{settings.language === 'sw' ? 'Jumla ya Kurejesha:' : 'Total Payable:'}</span>
                <span className="font-black text-emerald-700 text-right">{formatPrice(totalPayableAmount)}</span>

                <div className="col-span-2 border-t border-emerald-100 my-1"></div>

                <span className="text-gray-500 font-bold text-xs flex items-center">{settings.language === 'sw' ? 'Ratiba ya Marejesho:' : 'Repayment Schedule:'}</span>
                <span className="font-extrabold text-gray-800 text-xs text-right">
                  {repaymentFrequency === 'WEEKLY' ? (settings.language === 'sw' ? 'Kila Wiki (Weekly)' : 'Weekly') :
                   repaymentFrequency === 'BIWEEKLY' ? (settings.language === 'sw' ? 'Kila Wiki Mbili (Bi-weekly)' : 'Bi-weekly') :
                   repaymentFrequency === 'MONTHLY' ? (settings.language === 'sw' ? 'Kila Mwezi (Monthly)' : 'Monthly') :
                   (settings.language === 'sw' ? 'Idadi Maalum' : 'Custom Plan')}
                </span>

                <span className="text-gray-500 font-bold text-xs">{settings.language === 'sw' ? 'Idadi ya Awamu:' : 'Total Installments:'}</span>
                <span className="font-extrabold text-gray-800 text-xs text-right">
                  {installmentsCount} {settings.language === 'sw' ? 'awamu za marejesho' : 'payments'}
                </span>

                <span className="text-emerald-800 font-black text-sm">{settings.language === 'sw' ? 'Kiasi cha Kila Awamu:' : 'Amount Per Installment:'}</span>
                <span className="font-black text-emerald-700 text-base text-right">{formatPrice(installmentAmount)}</span>
              </div>
            </div>

            {principalAmount > availableCapital && (
              <div className="p-4 bg-rose-50 border border-rose-100 rounded-2xl text-rose-800 text-xs font-semibold flex items-start gap-2.5 animate-in fade-in slide-in-from-top-2">
                <AlertTriangle className="w-5 h-5 shrink-0 text-rose-600 mt-0.5" />
                <div>
                  <span className="font-black text-xs block">
                    {settings.language === 'sw' ? 'Tahadhari ya Mtaji wa Mikopo' : 'Lending Capital Limit Alert'}
                  </span>
                  <p className="mt-1 leading-relaxed text-rose-700">
                    {settings.language === 'sw' 
                      ? `Kiasi cha mkopo unaotaka kutoa (${formatPrice(principalAmount)}) kinazidi mtaji wa kukopesha uliopo (${formatPrice(availableCapital)}). Tafadhali ongeza mtaji kwanza au punguza kiasi cha mkopo.`
                      : `The loan amount you wish to issue (${formatPrice(principalAmount)}) exceeds the currently available lending capital (${formatPrice(availableCapital)}). Please increase capital first or reduce the loan amount.`}
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handleIssueLoan}
              disabled={disbursing || principalAmount > availableCapital}
              className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-200 disabled:text-gray-400 disabled:cursor-not-allowed text-white font-extrabold rounded-2xl shadow-md transition-colors duration-200 flex items-center justify-center space-x-2"
            >
              <span>{disbursing ? (settings.language === 'sw' ? 'Inatoa Mkopo...' : 'Disbursing...') : (settings.language === 'sw' ? 'TOA MKOPO SASA' : 'DISBURSE LOAN NOW')}</span>
              {!disbursing && <ArrowRight className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* RIGHT COLUMN: Active Loans Ledger (12-cols -> 7-cols) */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-sm space-y-6">
            
            {/* Header & Controls */}
            <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 pb-4 border-b border-gray-100">
              <div className="flex items-center space-x-2">
                <Landmark className="w-5 h-5 text-emerald-600" />
                <h2 className="text-lg font-black text-gray-900">
                  {settings.language === 'sw' ? 'Daftari la Mikopo (Loans Ledger)' : 'Active Loans Ledger'}
                </h2>
              </div>
              
              {/* Search */}
              <div className="relative flex-1 sm:max-w-xs">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-3" />
                <input
                  type="text"
                  placeholder={settings.language === 'sw' ? 'Tafuta mkopaji au ID...' : 'Search borrower or loan ID...'}
                  value={loanSearchTerm}
                  onChange={(e) => setLoanSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-4 py-2 bg-gray-50 border-none rounded-xl outline-none focus:ring-2 focus:ring-emerald-600 text-sm"
                />
              </div>
            </div>

            {/* Status & Date Filters Row */}
            <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4">
              {/* Status Filter Tab Buttons */}
              <div className="flex space-x-2 p-1 bg-gray-50 rounded-xl w-fit">
                {[
                  { id: 'ALL', label: settings.language === 'sw' ? 'Zote' : 'All' },
                  { id: 'ACTIVE', label: settings.language === 'sw' ? 'Zisizolipwa (Unpaid)' : 'Active / Unpaid' },
                  { id: 'PAID', label: settings.language === 'sw' ? 'Zilizolipwa (Paid)' : 'Paid Off' }
                ].map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setLoanFilterStatus(tab.id as any)}
                    className={`px-4 py-2 text-xs font-extrabold rounded-lg transition-all ${loanFilterStatus === tab.id ? 'bg-emerald-600 text-white shadow-sm' : 'text-gray-500 hover:text-gray-900 hover:bg-gray-100'}`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Date Filters: From and To */}
              <div className="flex items-center gap-2 flex-wrap text-xs">
                <div className="flex items-center space-x-1.5">
                  <span className="text-gray-400 font-bold uppercase text-[9px] tracking-wider">{settings.language === 'sw' ? 'Kuanzia:' : 'From:'}</span>
                  <input
                    type="date"
                    value={loanDateFrom}
                    onChange={(e) => setLoanDateFrom(e.target.value)}
                    className="bg-gray-50 border border-gray-100 rounded-lg px-2.5 py-1.5 font-bold text-gray-700 outline-none focus:ring-1 focus:ring-emerald-600"
                  />
                </div>
                <div className="flex items-center space-x-1.5">
                  <span className="text-gray-400 font-bold uppercase text-[9px] tracking-wider">{settings.language === 'sw' ? 'Mpaka:' : 'To:'}</span>
                  <input
                    type="date"
                    value={loanDateTo}
                    onChange={(e) => setLoanDateTo(e.target.value)}
                    className="bg-gray-50 border border-gray-100 rounded-lg px-2.5 py-1.5 font-bold text-gray-700 outline-none focus:ring-1 focus:ring-emerald-600"
                  />
                </div>
                {(loanDateFrom || loanDateTo) && (
                  <button
                    onClick={() => { setLoanDateFrom(''); setLoanDateTo(''); }}
                    className="px-2 py-1.5 bg-red-50 text-red-600 hover:bg-red-100 rounded-lg transition-colors font-bold text-[10px]"
                  >
                    {settings.language === 'sw' ? 'Futa' : 'Clear'}
                  </button>
                )}
              </div>
            </div>

            {/* Loan Cards list */}
            <div className="space-y-4 max-h-[600px] overflow-y-auto pr-1">
              {paginatedLoans.length === 0 ? (
                <div className="text-center py-12 text-gray-400">
                  <ShieldAlert className="w-12 h-12 mx-auto text-gray-300 mb-3" />
                  <p className="font-semibold">{settings.language === 'sw' ? 'Hakuna mikopo iliyopatikana' : 'No loans found'}</p>
                  <p className="text-xs mt-1">{settings.language === 'sw' ? 'Mabadiliko ya chujio yanaweza kuonyesha mikopo' : 'Adjust filters or issue a new loan.'}</p>
                </div>
              ) : (
                paginatedLoans.map((loan) => {
                  const borrower = customers.find(c => c.id === loan.customerId);
                  const remaining = loan.totalAmount - (loan.amountPaidSoFar || 0);
                  const paidPct = Math.round(((loan.amountPaidSoFar || 0) / loan.totalAmount) * 100);
                  const isPaid = remaining <= 0;
                  const loanStatus = getLoanStatus(loan);

                  return (
                    <div 
                      key={loan.id}
                      className={`p-5 rounded-2xl border transition-all ${isPaid ? 'border-gray-100 bg-gray-50/50' : 'border-emerald-100 bg-white hover:shadow-md'}`}
                    >
                      <div className="flex flex-col sm:flex-row justify-between items-start gap-3">
                        {/* Borrower Information */}
                        <div className="space-y-1">
                          <div className="flex items-center space-x-2">
                            <div className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-xs uppercase">
                              {borrower?.name.charAt(0) || 'B'}
                            </div>
                            <div>
                              <h4 className="font-extrabold text-gray-900 text-sm sm:text-base leading-tight">
                                {borrower?.name || 'Guest Borrower'}
                              </h4>
                              <p className="text-xs text-gray-400 font-medium flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                <span>ID: <span className="font-mono font-bold text-gray-600">{loan.id}</span></span>
                                <span>•</span>
                                <span>{new Date(loan.date).toLocaleDateString()}</span>
                                <span>•</span>
                                <span className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 px-2 py-0.5 rounded font-bold text-[10px]">
                                  {settings.language === 'sw' ? 'Mtoa Mkopo:' : 'Issued By:'} {loan.cashierName || 'Admin'}
                                </span>
                              </p>
                            </div>
                          </div>
                          
                          {/* Details line */}
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 pt-1.5 font-medium">
                            <span>{settings.language === 'sw' ? 'Mdhamini:' : 'Guarantor:'} <strong className="text-gray-700">{loan.loanGuarantor}</strong></span>
                            <span className="text-gray-300">•</span>
                            <span>{settings.language === 'sw' ? 'Dhamana:' : 'Collateral:'} <strong className="text-gray-700">{loan.loanCollateral}</strong></span>
                            <span className="text-gray-300">•</span>
                            <span>{settings.language === 'sw' ? 'Muda:' : 'Term:'} <strong className="text-gray-700">{loan.loanDurationMonths} mo</strong></span>
                            {loan.loanRepaymentFrequency && (
                              <>
                                <span className="text-gray-300">•</span>
                                <span>
                                  {settings.language === 'sw' ? 'Ratiba:' : 'Schedule:'}{' '}
                                  <strong className="text-gray-700">
                                    {loan.loanRepaymentFrequency === 'WEEKLY' ? (settings.language === 'sw' ? 'Kila Wiki' : 'Weekly') :
                                     loan.loanRepaymentFrequency === 'BIWEEKLY' ? (settings.language === 'sw' ? 'Kila Wiki Mbili' : 'Bi-weekly') :
                                     loan.loanRepaymentFrequency === 'MONTHLY' ? (settings.language === 'sw' ? 'Kila Mwezi' : 'Monthly') :
                                     (settings.language === 'sw' ? 'Kipekee' : 'Custom')}
                                  </strong>
                                </span>
                              </>
                            )}
                            {loan.loanInstallmentsCount && (
                              <>
                                <span className="text-gray-300">•</span>
                                <span>
                                  {settings.language === 'sw' ? 'Awamu:' : 'Installments:'}{' '}
                                  <strong className="text-emerald-700 font-extrabold">
                                    {loan.loanInstallmentsCount}x {formatPrice(Math.round(loan.totalAmount / loan.loanInstallmentsCount))}
                                  </strong>
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Status Badges & Balance */}
                        <div className="text-left sm:text-right shrink-0">
                          {isPaid ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-green-100 text-green-800 uppercase tracking-wider">
                              {settings.language === 'sw' ? 'Iliyolipwa' : 'Paid Off'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-blue-100 text-blue-800 uppercase tracking-wider animate-pulse">
                              {settings.language === 'sw' ? 'Hai (Active)' : 'Active Loan'}
                            </span>
                          )}

                          <div className="mt-2">
                            <p className="text-xs text-gray-400 font-bold uppercase tracking-wide">
                              {settings.language === 'sw' ? 'Inadaiwa (Remaining)' : 'Remaining Balance'}
                            </p>
                            <p className={`text-base font-black ${isPaid ? 'text-gray-500' : 'text-emerald-700'} font-mono mt-0.5`}>
                              {formatPrice(remaining)}
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Next Repayment Due Date Display */}
                      {!isPaid && loanStatus.nextDueDate && (
                        <div className={`mt-3 p-3 rounded-2xl flex items-center space-x-2.5 text-xs font-bold border ${loanStatus.isOverdue ? 'bg-red-50 text-red-700 border-red-100 dark:bg-red-950/15 dark:text-red-400 dark:border-red-900/15' : 'bg-amber-50 text-amber-800 border-amber-100 dark:bg-amber-950/15 dark:text-amber-400 dark:border-amber-900/15'}`}>
                          <Calendar className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                          <span>
                            {settings.language === 'sw' 
                              ? `Tarehe ya Kurejesha (Awamu ya ${loanStatus.nextInstallmentNumber}): ${loanStatus.nextDueDate.toLocaleDateString()}` 
                              : `Repayment Due Date (Installment #${loanStatus.nextInstallmentNumber}): ${loanStatus.nextDueDate.toLocaleDateString()}`}
                            {' '}
                            <span className="font-extrabold underline ml-1">
                              ({loanStatus.isOverdue 
                                ? (settings.language === 'sw' ? `Imechelewa kwa Siku ${Math.abs(loanStatus.daysRemaining)}` : `Overdue by ${Math.abs(loanStatus.daysRemaining)} days`) 
                                : (settings.language === 'sw' ? `Siku ${loanStatus.daysRemaining} zimebaki` : `${loanStatus.daysRemaining} days left`)})
                            </span>
                          </span>
                        </div>
                      )}

                      {/* Repayment Progress bar */}
                      <div className="mt-4 space-y-1.5">
                        <div className="flex justify-between text-xs font-bold">
                          <span className="text-emerald-600">{settings.language === 'sw' ? `Kulipwa: ${paidPct}%` : `Paid: ${paidPct}%`}</span>
                          <span className="text-gray-400">Total: {formatPrice(loan.totalAmount)}</span>
                        </div>
                        <div className="w-full bg-gray-100 rounded-full h-2 overflow-hidden">
                          <div 
                            className={`h-full rounded-full transition-all duration-500 ${isPaid ? 'bg-green-500' : 'bg-emerald-600'}`}
                            style={{ width: `${Math.min(100, paidPct)}%` }}
                          />
                        </div>
                        <div className="flex justify-between text-[10px] text-gray-400 font-bold">
                          <span>{settings.language === 'sw' ? 'Mrejesho mkuu:' : 'Principal disbursed:'} {formatPrice(loan.loanPrincipal || 0)}</span>
                          <span>{settings.language === 'sw' ? 'Kuhifadhiwa:' : 'Collected:'} {formatPrice(loan.amountPaidSoFar || 0)}</span>
                        </div>
                      </div>

                      {/* Repayments History log if exists */}
                      {loan.debtPayments && loan.debtPayments.length > 0 && (
                        <div className="mt-3 bg-gray-50/50 p-3 rounded-xl border border-gray-100 space-y-1.5 text-xs">
                          <p className="font-extrabold text-gray-500 flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            {settings.language === 'sw' ? 'Marejesho ya Karibuni' : 'Recent Payments'}
                          </p>
                          {loan.debtPayments.map((p, idx) => {
                            const methodLabel = p.paymentMethod === PaymentMethod.MOBILE 
                              ? (settings.language === 'sw' ? 'Mtandao' : 'Mobile')
                              : p.paymentMethod === PaymentMethod.CARD 
                              ? (settings.language === 'sw' ? 'Benki' : 'Bank')
                              : (settings.language === 'sw' ? 'Taslimu' : 'Cash');
                            return (
                              <div key={idx} className="flex justify-between text-[11px] font-medium text-gray-600">
                                <span>{new Date(p.date).toLocaleDateString()} • <span className="font-bold">{methodLabel}:</span> {p.paymentChannel} ({p.notes})</span>
                                <span className="font-bold text-emerald-600">+{formatPrice(p.amount)}</span>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Action buttons bar */}
                      <div className="mt-4 flex flex-wrap gap-2 pt-3 border-t border-gray-100">
                        {!isPaid && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedLoanForRepayment(loan);
                              setRepaymentAmount(remaining.toString());
                              setRepaymentMethod(PaymentMethod.CASH);
                              setRepaymentChannel(settings.language === 'sw' ? 'Taslimu' : 'Cash');
                              setCustomChannelInput('');
                            }}
                            className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold flex items-center space-x-1 shadow-sm active:scale-95 transition-all"
                          >
                            <Banknote className="w-3.5 h-3.5" />
                            <span>{settings.language === 'sw' ? 'Pokea Rejesho' : 'Pay Installment'}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handlePrintAgreement(loan)}
                          className="px-3 py-1.5 bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 rounded-xl text-xs font-bold flex items-center space-x-1 active:scale-95 transition-all"
                        >
                          <Printer className="w-3.5 h-3.5 text-gray-500" />
                          <span>{settings.language === 'sw' ? 'Chapisha' : 'Print'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setSelectedLoanForContract(loan)}
                          className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/50 rounded-xl text-xs font-bold flex items-center space-x-1 active:scale-95 transition-all"
                        >
                          <Upload className="w-3.5 h-3.5 text-blue-600" />
                          <span>{settings.language === 'sw' ? 'Mkataba & Faili' : 'Contract & Files'}</span>
                        </button>

                        {borrower && (
                          <button
                            type="button"
                            onClick={() => setSelectedCustomerForView(borrower)}
                            className="px-3 py-1.5 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200/50 rounded-xl text-xs font-bold flex items-center space-x-1 active:scale-95 transition-all"
                          >
                            <User className="w-3.5 h-3.5 text-purple-600" />
                            <span>{settings.language === 'sw' ? 'Taarifa za Mkopaji' : 'Borrower Info'}</span>
                          </button>
                        )}

                        {!isPaid && borrower && (
                          <button
                            type="button"
                            onClick={() => handleOpenReminderModal(loan, borrower)}
                            className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200/50 rounded-xl text-xs font-bold flex items-center space-x-1 active:scale-95 transition-all"
                          >
                            <Send className="w-3.5 h-3.5 text-amber-600" />
                            <span>{settings.language === 'sw' ? 'Tuma Kikumbusho' : 'Send Reminder'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Pagination & Row Selector Controls */}
            {filteredLoans.length > 0 && (
              <div className="flex flex-col sm:flex-row justify-between items-center gap-4 pt-4 border-t border-gray-100 mt-4 text-xs">
                {/* Info Text */}
                <div className="text-gray-500 font-medium">
                  {settings.language === 'sw' ? (
                    <>
                      Inaonyesha <span className="font-extrabold text-gray-800">{loanItemsPerPage === 'all' ? 1 : (loanCurrentPage - 1) * loanItemsPerPage + 1}</span> hadi{' '}
                      <span className="font-extrabold text-gray-800">
                        {loanItemsPerPage === 'all' 
                          ? filteredLoans.length 
                          : Math.min(loanCurrentPage * loanItemsPerPage, filteredLoans.length)}
                      </span>{' '}
                      kati ya <span className="font-extrabold text-gray-800">{filteredLoans.length}</span> mikopo
                    </>
                  ) : (
                    <>
                      Showing <span className="font-extrabold text-gray-800">{loanItemsPerPage === 'all' ? 1 : (loanCurrentPage - 1) * loanItemsPerPage + 1}</span> to{' '}
                      <span className="font-extrabold text-gray-800">
                        {loanItemsPerPage === 'all' 
                          ? filteredLoans.length 
                          : Math.min(loanCurrentPage * loanItemsPerPage, filteredLoans.length)}
                      </span>{' '}
                      of <span className="font-extrabold text-gray-800">{filteredLoans.length}</span> loans
                    </>
                  )}
                </div>

                <div className="flex items-center space-x-4">
                  {/* Rows per page selector */}
                  <div className="flex items-center space-x-1.5">
                    <span className="text-gray-400 font-bold uppercase text-[9px] tracking-wider">
                      {settings.language === 'sw' ? 'Safu:' : 'Rows:'}
                    </span>
                    <select
                      value={loanItemsPerPage}
                      onChange={(e) => {
                        const val = e.target.value;
                        setLoanItemsPerPage(val === 'all' ? 'all' : Number(val));
                        setLoanCurrentPage(1);
                      }}
                      className="bg-gray-50 border border-gray-100 rounded-lg px-2 py-1 font-bold text-gray-700 outline-none focus:ring-1 focus:ring-emerald-600 cursor-pointer"
                    >
                      <option value={5}>5</option>
                      <option value={10}>10</option>
                      <option value={20}>20</option>
                      <option value={50}>50</option>
                      <option value="all">{settings.language === 'sw' ? 'Yote' : 'All'}</option>
                    </select>
                  </div>

                  {/* Page Buttons */}
                  {loanItemsPerPage !== 'all' && totalLoanPages > 1 && (
                    <div className="flex items-center space-x-1">
                      <button
                        onClick={() => setLoanCurrentPage(prev => Math.max(prev - 1, 1))}
                        disabled={loanCurrentPage === 1}
                        className="p-1.5 rounded-lg border border-gray-100 bg-white hover:bg-gray-50 text-gray-500 disabled:opacity-40 transition-colors"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      
                      <div className="flex items-center space-x-1 font-extrabold">
                        {Array.from({ length: totalLoanPages }, (_, idx) => idx + 1).map((pageNum) => (
                          <button
                            key={pageNum}
                            onClick={() => setLoanCurrentPage(pageNum)}
                            className={`w-7 h-7 rounded-lg text-xs font-black transition-colors ${
                              loanCurrentPage === pageNum 
                                ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-600/10' 
                                : 'text-gray-500 hover:bg-gray-50 hover:text-gray-800'
                            }`}
                          >
                            {pageNum}
                          </button>
                        ))}
                      </div>

                      <button
                        onClick={() => setLoanCurrentPage(prev => Math.min(prev + 1, totalLoanPages))}
                        disabled={loanCurrentPage === totalLoanPages}
                        className="p-1.5 rounded-lg border border-gray-100 bg-white hover:bg-gray-50 text-gray-500 disabled:opacity-40 transition-colors"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* MODAL: New Borrower */}
      <AnimatePresence>
        {isNewBorrowerModalOpen && (
          <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white p-6 rounded-3xl w-full max-w-3xl shadow-2xl relative max-h-[90vh] overflow-y-auto"
            >
              <button 
                onClick={() => setIsNewBorrowerModalOpen(false)}
                className="absolute top-4 right-4 p-1.5 rounded-full hover:bg-gray-100 transition-colors"
                type="button"
              >
                <X className="w-5 h-5 text-gray-400" />
              </button>

              <div className="flex items-center gap-2 mb-2">
                <div className="p-2 bg-emerald-50 text-emerald-600 rounded-xl">
                  <UserPlus className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-xl font-black text-gray-900">
                    {settings.language === 'sw' ? 'Sajili Mkopaji Mpya' : 'Register New Microfinance Borrower'}
                  </h3>
                  <p className="text-xs text-gray-400 font-semibold">
                    {settings.language === 'sw' ? 'Tengeneza wasifu kamili wa mkopo wa mteja kulingana na taratibu za kifedha.' : 'Create a comprehensive borrower financial profile for credit vetting.'}
                  </p>
                </div>
              </div>

              <form onSubmit={handleCreateBorrower} className="space-y-6 mt-4">
                {/* SECTION 1: Taarifa Binafsi & Utambulisho (Personal Details & ID) */}
                <div className="bg-gray-50/50 p-4 rounded-2xl border border-gray-100 space-y-4">
                  <h4 className="text-xs font-black text-emerald-800 uppercase tracking-wider border-b border-gray-200 pb-1.5 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5" />
                    {settings.language === 'sw' ? '1. Taarifa Binafsi & Utambulisho' : '1. Personal Details & Identification'}
                  </h4>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                        {settings.language === 'sw' ? 'Jina Kamili' : 'Full Name'} <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={newBorrowerName}
                        onChange={(e) => setNewBorrowerName(e.target.value)}
                        className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl font-bold focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800 text-sm"
                        placeholder={settings.language === 'sw' ? 'Mwajuma Bakari' : 'Mwajuma Bakari'}
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                        {settings.language === 'sw' ? 'Namba ya Simu' : 'Phone Number'} <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="tel"
                        required
                        value={newBorrowerPhone}
                        onChange={(e) => setNewBorrowerPhone(e.target.value)}
                        className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl font-bold focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800 text-sm"
                        placeholder="0712XXXXXX"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                        {settings.language === 'sw' ? 'Barua Pepe (Email) - Optional' : 'Email Address (Optional)'}
                      </label>
                      <input
                        type="email"
                        value={newBorrowerEmail}
                        onChange={(e) => setNewBorrowerEmail(e.target.value)}
                        className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl font-semibold focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800 text-sm"
                        placeholder="mwajuma@gmail.com"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                          {settings.language === 'sw' ? 'Jinsia' : 'Gender'}
                        </label>
                        <select
                          value={newBorrowerGender}
                          onChange={(e) => setNewBorrowerGender(e.target.value as any)}
                          className="w-full px-2.5 py-2.5 bg-white border border-gray-200 rounded-xl font-bold focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800 text-sm"
                        >
                          <option value="MALE">{settings.language === 'sw' ? 'Kiume' : 'Male'}</option>
                          <option value="FEMALE">{settings.language === 'sw' ? 'Kike' : 'Female'}</option>
                          <option value="OTHER">{settings.language === 'sw' ? 'Nyingine' : 'Other'}</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                          {settings.language === 'sw' ? 'Namba ya NIDA / ID' : 'NIDA / National ID'}
                        </label>
                        <input
                          type="text"
                          value={newBorrowerNida}
                          onChange={(e) => setNewBorrowerNida(e.target.value)}
                          className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl font-black focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800 text-sm"
                          placeholder="199XXXXXXXXXXXXX"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* SECTION 2: Biashara, Kipato na Makazi (Business, Income & Residence) */}
                <div className="bg-gray-50/50 p-4 rounded-2xl border border-gray-100 space-y-4">
                  <h4 className="text-xs font-black text-emerald-800 uppercase tracking-wider border-b border-gray-200 pb-1.5 flex items-center gap-1.5">
                    <Landmark className="w-3.5 h-3.5" />
                    {settings.language === 'sw' ? '2. Uchumi, Kipato & Makazi' : '2. Business, Income & Residence'}
                  </h4>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                        {settings.language === 'sw' ? 'Aina ya Kazi / Biashara' : 'Business / Occupation'}
                      </label>
                      <input
                        type="text"
                        value={newBorrowerBusiness}
                        onChange={(e) => setNewBorrowerBusiness(e.target.value)}
                        className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl font-bold focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800 text-sm"
                        placeholder={settings.language === 'sw' ? 'Duka, Mama Lishe, Bodaboda...' : 'Retail, Farming, Saloon...'}
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                        {settings.language === 'sw' ? 'Kipato cha Mwezi (TSh)' : 'Monthly Income (TSh)'}
                      </label>
                      <input
                        type="number"
                        value={newBorrowerIncome}
                        onChange={(e) => setNewBorrowerIncome(e.target.value)}
                        className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl font-extrabold focus:ring-2 focus:ring-emerald-600 outline-none text-emerald-700 text-sm"
                        placeholder="e.g. 500,000"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                        {settings.language === 'sw' ? 'Eneo la Makazi / Ofisi' : 'Residential/Office Address'}
                      </label>
                      <input
                        type="text"
                        value={newBorrowerAddress}
                        onChange={(e) => setNewBorrowerAddress(e.target.value)}
                        className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl font-bold focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800 text-sm"
                        placeholder={settings.language === 'sw' ? 'Tegeta, Block G, Dar es Salaam' : 'Kijitonyama, Dar'}
                      />
                    </div>
                  </div>
                </div>

                {/* SECTION 3: Mwasiliani wa Dharura / Next of Kin */}
                <div className="bg-gray-50/50 p-4 rounded-2xl border border-gray-100 space-y-4">
                  <h4 className="text-xs font-black text-emerald-800 uppercase tracking-wider border-b border-gray-200 pb-1.5 flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    {settings.language === 'sw' ? '3. Mwasiliani wa Dharura (Next of Kin)' : '3. Emergency Contact (Next of Kin)'}
                  </h4>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                        {settings.language === 'sw' ? 'Jina la Ndugu / Mdhamini' : 'Next of Kin Full Name'}
                      </label>
                      <input
                        type="text"
                        value={newBorrowerEmergencyName}
                        onChange={(e) => setNewBorrowerEmergencyName(e.target.value)}
                        className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl font-bold focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800 text-sm"
                        placeholder={settings.language === 'sw' ? 'Hamisi Bakari (Kaka)' : 'Hamisi Bakari (Brother)'}
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                        {settings.language === 'sw' ? 'Simu ya Mwasiliani' : 'Next of Kin Phone Number'}
                      </label>
                      <input
                        type="tel"
                        value={newBorrowerEmergencyPhone}
                        onChange={(e) => setNewBorrowerEmergencyPhone(e.target.value)}
                        className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl font-bold focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800 text-sm"
                        placeholder="0789XXXXXX"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsNewBorrowerModalOpen(false)}
                    className="flex-1 py-3 bg-gray-50 hover:bg-gray-100 text-gray-700 font-bold rounded-xl transition-colors text-sm"
                  >
                    {settings.language === 'sw' ? 'Ghairi' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-sm transition-colors text-sm"
                  >
                    {settings.language === 'sw' ? 'Hifadhi na Sajili Mkopaji' : 'Save & Register Borrower'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MODAL: Record Repayment */}
      <AnimatePresence>
        {selectedLoanForRepayment && (
          <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white p-6 rounded-3xl w-full max-w-4xl shadow-2xl relative max-h-[90vh] overflow-y-auto"
            >
              <button 
                onClick={() => setSelectedLoanForRepayment(null)}
                className="absolute top-4 right-4 p-1.5 rounded-full hover:bg-gray-100 transition-colors"
                type="button"
              >
                <X className="w-5 h-5 text-gray-400" />
              </button>

              <h3 className="text-xl font-black text-gray-900 mb-2 flex items-center gap-2">
                <Banknote className="w-5 h-5 text-emerald-600" />
                {settings.language === 'sw' ? 'Sajili Rejesho la Mkopo' : 'Receive Loan Repayment'}
              </h3>
              <p className="text-xs text-gray-400 mb-6 font-semibold">
                {settings.language === 'sw' ? 'Mkopaji:' : 'Borrower:'} <span className="text-gray-700 font-extrabold">{customers.find(c => c.id === selectedLoanForRepayment.customerId)?.name}</span> (ID: <span className="font-mono">{selectedLoanForRepayment.id}</span>)
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Left Column: Form */}
                <form onSubmit={handleRecordRepayment} className="space-y-4 border-r border-gray-100 pr-0 md:pr-6">
                  <div>
                    <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">
                      {settings.language === 'sw' ? 'Kiasi cha Rejesho (TSh)' : 'Repayment Amount (TSh)'}
                    </label>
                    <input
                      type="number"
                      required
                      value={repaymentAmount}
                      onChange={(e) => setRepaymentAmount(e.target.value)}
                      className="w-full px-4 py-3 bg-gray-50 border-none rounded-xl font-black text-lg focus:ring-2 focus:ring-emerald-600 outline-none text-emerald-700"
                      placeholder="Weka Kiasi"
                    />
                    <p className="text-[10px] text-gray-400 font-bold mt-1 text-right">
                      {settings.language === 'sw' ? 'Kiasi kisichozidi:' : 'Max unpaid balance:'} <span className="text-red-500 font-extrabold">{formatPrice(selectedLoanForRepayment.totalAmount - (selectedLoanForRepayment.amountPaidSoFar || 0))}</span>
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">
                        {settings.language === 'sw' ? 'Njia ya Malipo' : 'Payment Method'}
                      </label>
                      <select
                        value={repaymentMethod}
                        onChange={(e) => {
                          const method = e.target.value as PaymentMethod;
                          setRepaymentMethod(method);
                          setCustomChannelInput('');
                          if (method === PaymentMethod.CASH) {
                            setRepaymentChannel(settings.language === 'sw' ? 'Taslimu' : 'Cash');
                          } else if (method === PaymentMethod.MOBILE) {
                            setRepaymentChannel('M-Pesa');
                          } else if (method === PaymentMethod.CARD) {
                            setRepaymentChannel('CRDB');
                          }
                        }}
                        className="w-full px-3 py-2.5 bg-gray-50 border-none rounded-xl font-semibold focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800 text-sm h-[42px]"
                      >
                        <option value={PaymentMethod.CASH}>{settings.language === 'sw' ? 'Taslimu (Cash)' : 'Cash'}</option>
                        <option value={PaymentMethod.MOBILE}>{settings.language === 'sw' ? 'Simu (Mobile)' : 'Mobile Money'}</option>
                        <option value={PaymentMethod.CARD}>{settings.language === 'sw' ? 'Benki / Card' : 'Bank Card'}</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">
                        {repaymentMethod === PaymentMethod.MOBILE 
                          ? (settings.language === 'sw' ? 'Aina ya Mtandao' : 'Mobile Network') 
                          : repaymentMethod === PaymentMethod.CARD 
                          ? (settings.language === 'sw' ? 'Aina ya Benki' : 'Bank Name') 
                          : (settings.language === 'sw' ? 'Chaneli (Channel)' : 'Channel Provider')}
                      </label>
                      
                      {repaymentMethod === PaymentMethod.CASH ? (
                        <input
                          type="text"
                          disabled
                          value={settings.language === 'sw' ? 'Taslimu' : 'Cash'}
                          className="w-full px-4 py-2 bg-gray-100 border border-gray-150 rounded-xl font-semibold text-gray-500 text-sm h-[42px]"
                        />
                      ) : repaymentMethod === PaymentMethod.MOBILE ? (
                        <div className="space-y-2">
                          <select
                            value={['M-Pesa', 'Tigo Pesa', 'Airtel Money', 'Halo Pesa'].includes(repaymentChannel) ? repaymentChannel : 'Other'}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === 'Other') {
                                setRepaymentChannel(customChannelInput || 'Mobile');
                              } else {
                                setRepaymentChannel(val);
                              }
                            }}
                            className="w-full px-3 py-2 bg-gray-50 border border-gray-150 rounded-xl font-semibold focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800 text-sm h-[42px]"
                          >
                            <option value="M-Pesa">M-Pesa</option>
                            <option value="Tigo Pesa">Tigo Pesa</option>
                            <option value="Airtel Money">Airtel Money</option>
                            <option value="Halo Pesa">Halo Pesa</option>
                            <option value="Other">{settings.language === 'sw' ? 'Nyingine (Custom)' : 'Other (Custom)'}</option>
                          </select>
                          
                          {!['M-Pesa', 'Tigo Pesa', 'Airtel Money', 'Halo Pesa'].includes(repaymentChannel) && (
                            <input
                              type="text"
                              required
                              value={customChannelInput}
                              onChange={(e) => {
                                const val = e.target.value;
                                setCustomChannelInput(val);
                                setRepaymentChannel(val);
                              }}
                              className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl font-semibold focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800 text-sm h-[42px] animate-in fade-in slide-in-from-top-1"
                              placeholder={settings.language === 'sw' ? 'Taja mtandao mwingine' : 'Specify other network'}
                            />
                          )}
                        </div>
                      ) : repaymentMethod === PaymentMethod.CARD ? (
                        <div className="space-y-2">
                          <select
                            value={['CRDB', 'NMB', 'NBC', 'PBZ', 'Absa', 'Stanbic', 'Equity Bank', 'KCB Bank'].includes(repaymentChannel) ? repaymentChannel : 'Other'}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === 'Other') {
                                setRepaymentChannel(customChannelInput || 'Bank');
                              } else {
                                setRepaymentChannel(val);
                              }
                            }}
                            className="w-full px-3 py-2 bg-gray-50 border border-gray-150 rounded-xl font-semibold focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800 text-sm h-[42px]"
                          >
                            <option value="CRDB">CRDB</option>
                            <option value="NMB">NMB</option>
                            <option value="NBC">NBC</option>
                            <option value="PBZ">PBZ</option>
                            <option value="Absa">Absa</option>
                            <option value="Stanbic">Stanbic</option>
                            <option value="Equity Bank">Equity Bank</option>
                            <option value="KCB Bank">KCB Bank</option>
                            <option value="Other">{settings.language === 'sw' ? 'Nyingine (Custom)' : 'Other (Custom)'}</option>
                          </select>
                          
                          {!['CRDB', 'NMB', 'NBC', 'PBZ', 'Absa', 'Stanbic', 'Equity Bank', 'KCB Bank'].includes(repaymentChannel) && (
                            <input
                              type="text"
                              required
                              value={customChannelInput}
                              onChange={(e) => {
                                const val = e.target.value;
                                setCustomChannelInput(val);
                                setRepaymentChannel(val);
                              }}
                              className="w-full px-4 py-2 bg-gray-50 border border-gray-200 rounded-xl font-semibold focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800 text-sm h-[42px] animate-in fade-in slide-in-from-top-1"
                              placeholder={settings.language === 'sw' ? 'Taja benki nyingine' : 'Specify other bank'}
                            />
                          )}
                        </div>
                      ) : (
                        <input
                          type="text"
                          value={repaymentChannel}
                          onChange={(e) => setRepaymentChannel(e.target.value)}
                          className="w-full px-4 py-2 bg-gray-50 border border-gray-150 rounded-xl font-semibold focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800 text-sm h-[42px]"
                          placeholder="Mpesa, NMB, NBC..."
                        />
                      )}
                    </div>
                  </div>

                  {settings.enableLoanPenalty && (
                    <div className="bg-emerald-50/50 dark:bg-emerald-950/10 p-3.5 rounded-xl border border-emerald-100/50 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-emerald-800 uppercase tracking-wider">
                          {settings.language === 'sw' ? 'Faini ya Kuchelewa' : 'Late Repayment Penalty'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsLateRepayment(!isLateRepayment)}
                          className={`w-10 h-6 rounded-full transition-colors relative ${isLateRepayment ? 'bg-emerald-600' : 'bg-gray-300'}`}
                        >
                          <div className={`w-4 h-4 bg-white rounded-full shadow-sm absolute top-1 transition-all ${isLateRepayment ? 'left-5' : 'left-1'}`}></div>
                        </button>
                      </div>

                      {isLateRepayment && (
                        <div className="grid grid-cols-2 gap-3 pt-1 animate-in fade-in slide-in-from-top-1">
                          <div>
                            <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                              {settings.language === 'sw' ? 'Kiwango cha Penati' : 'Penalty Rate'}
                            </label>
                            <div className="px-3 py-2 bg-white/80 border border-gray-100 rounded-lg text-xs font-extrabold text-gray-700 h-[38px] flex items-center dark:bg-slate-900 dark:border-slate-800 dark:text-gray-300">
                              {settings.loanPenaltyRate}%
                            </div>
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                              {settings.language === 'sw' ? 'Kiasi cha Faini (TSh)' : 'Penalty Fee (TSh)'}
                            </label>
                            <input
                              type="number"
                              value={penaltyAmountInput}
                              onChange={(e) => setPenaltyAmountInput(e.target.value)}
                              className="w-full px-3 py-1.5 bg-white border border-gray-200 rounded-lg text-xs font-black text-red-600 outline-none focus:ring-1 focus:ring-emerald-500 h-[38px] dark:bg-slate-900 dark:border-slate-700"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1">
                      {settings.language === 'sw' ? 'Maoni / Notes' : 'Repayment Notes'}
                    </label>
                    <textarea
                      value={repaymentNotes}
                      onChange={(e) => setRepaymentNotes(e.target.value)}
                      className="w-full px-4 py-2.5 bg-gray-50 border-none rounded-xl font-semibold focus:ring-2 focus:ring-emerald-600 outline-none text-gray-800 text-sm h-20 resize-none"
                      placeholder={settings.language === 'sw' ? 'Maelezo ya marejesho...' : 'Repayment notes, e.g. Weekly installment...'}
                    />
                  </div>

                  <div className="flex gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setSelectedLoanForRepayment(null)}
                      className="flex-1 py-3 bg-gray-50 hover:bg-gray-100 text-gray-700 font-bold rounded-xl transition-colors"
                    >
                      {settings.language === 'sw' ? 'Ghairi' : 'Cancel'}
                    </button>
                    <button
                      type="submit"
                      className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl transition-colors"
                    >
                      {settings.language === 'sw' ? 'Hifadhi Rejesho' : 'Save Repayment'}
                    </button>
                  </div>
                </form>

                {/* Right Column: Interactive Schedule Visual Breakdown */}
                <div className="flex flex-col space-y-4">
                  <div className="bg-gray-50 p-4 rounded-2xl border border-gray-100/80">
                    <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">
                      {settings.language === 'sw' ? 'Mchanganuo wa Malipo' : 'Repayment Breakdown'}
                    </h4>

                    <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs font-semibold text-gray-600">
                      <span>{settings.language === 'sw' ? 'Mfumo wa Rejesho:' : 'Repayment Frequency:'}</span>
                      <span className="text-right text-gray-800 font-bold">
                        {selectedLoanForRepayment.loanRepaymentFrequency === 'WEEKLY' ? (settings.language === 'sw' ? 'Kila Wiki (Weekly)' : 'Weekly') :
                         selectedLoanForRepayment.loanRepaymentFrequency === 'BIWEEKLY' ? (settings.language === 'sw' ? 'Kila Wiki Mbili (Bi-weekly)' : 'Bi-weekly') :
                         selectedLoanForRepayment.loanRepaymentFrequency === 'MONTHLY' ? (settings.language === 'sw' ? 'Kila Mwezi (Monthly)' : 'Monthly') :
                         (settings.language === 'sw' ? 'Idadi Maalum' : 'Custom Plan')}
                      </span>

                      <span>{settings.language === 'sw' ? 'Kiasi cha Mkataba:' : 'Agreement Total:'}</span>
                      <span className="text-right text-emerald-700 font-bold">{formatPrice(selectedLoanForRepayment.totalAmount)}</span>

                      <span>{settings.language === 'sw' ? 'Zilizolipwa So Far:' : 'Paid So Far:'}</span>
                      <span className="text-right text-emerald-600 font-bold">
                        {formatPrice(selectedLoanForRepayment.amountPaidSoFar || 0)} ({Math.round(((selectedLoanForRepayment.amountPaidSoFar || 0) / selectedLoanForRepayment.totalAmount) * 100)}%)
                      </span>

                      <div className="col-span-2 border-t border-gray-200/50 my-1"></div>

                      <span className="font-bold text-gray-800">{settings.language === 'sw' ? 'Baki la Kulipa:' : 'Remaining Balance:'}</span>
                      <span className="text-right text-red-600 font-extrabold">
                        {formatPrice(selectedLoanForRepayment.totalAmount - (selectedLoanForRepayment.amountPaidSoFar || 0))}
                      </span>
                    </div>
                  </div>

                  <div className="flex-1 space-y-2">
                    <h4 className="text-xs font-extrabold text-gray-400 uppercase tracking-wider flex items-center gap-1.5 pl-1">
                      <Clock className="w-3.5 h-3.5 text-gray-400" />
                      {settings.language === 'sw' ? 'Ratiba ya Awamu' : 'Scheduled Installments'}
                    </h4>

                    <div className="space-y-2 max-h-[250px] overflow-y-auto pr-1">
                      {calculatedInstallments.map((inst) => (
                        <div 
                          key={inst.number} 
                          className={`flex items-center justify-between p-3 rounded-xl border text-xs font-bold transition-all ${
                            inst.status === 'PAID' ? 'bg-green-50/50 border-green-100 text-green-800' :
                            inst.status === 'PARTIAL' ? 'bg-orange-50/50 border-orange-100 text-orange-800' :
                            'bg-white border-gray-100 text-gray-700 hover:border-gray-200'
                          }`}
                        >
                          <div className="flex items-center space-x-2.5">
                            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black ${
                              inst.status === 'PAID' ? 'bg-green-100 text-green-700' :
                              inst.status === 'PARTIAL' ? 'bg-orange-100 text-orange-700' :
                              'bg-gray-100 text-gray-500'
                            }`}>
                              {inst.number}
                            </span>
                            <div>
                              <p className="font-extrabold">
                                {settings.language === 'sw' ? `Awamu ya ${inst.number}` : `Installment #${inst.number}`}
                              </p>
                              <p className="text-[10px] text-gray-400 font-medium">
                                {inst.status === 'PAID' ? (settings.language === 'sw' ? 'Imelipwa kikamilifu' : 'Fully Repaid') :
                                 inst.status === 'PARTIAL' ? (settings.language === 'sw' ? `Imelipwa: ${formatPrice(inst.paidAmount)}` : `Paid: ${formatPrice(inst.paidAmount)}`) :
                                 (settings.language === 'sw' ? 'Inasubiri' : 'Pending Payment')}
                              </p>
                            </div>
                          </div>
                          <div className="text-right">
                            <p className="font-extrabold">{formatPrice(inst.amount)}</p>
                            {inst.status === 'PARTIAL' && (
                              <p className="text-[10px] text-red-500 font-bold">
                                -{formatPrice(inst.amount - inst.paidAmount)}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MODAL: Manage Loan Contract Files & Sample */}
      <AnimatePresence>
        {selectedLoanForContract && (
          <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white p-6 rounded-3xl w-full max-w-2xl shadow-2xl relative max-h-[90vh] overflow-y-auto"
            >
              <button 
                onClick={() => setSelectedLoanForContract(null)}
                className="absolute top-4 right-4 p-1.5 rounded-full hover:bg-gray-100 transition-colors"
                type="button"
              >
                <X className="w-5 h-5 text-gray-400" />
              </button>

              <h3 className="text-xl font-black text-gray-900 mb-2 flex items-center gap-2">
                <FileText className="w-5 h-5 text-blue-600" />
                {settings.language === 'sw' ? 'Udhibiti wa Mkataba wa Mkopo' : 'Loan Contract Manager'}
              </h3>
              <p className="text-xs text-gray-400 mb-6 font-semibold">
                {settings.language === 'sw' ? 'Mkopaji:' : 'Borrower:'} <span className="text-gray-700 font-extrabold">{customers.find(c => c.id === selectedLoanForContract.customerId)?.name}</span> (ID: <span className="font-mono">{selectedLoanForContract.id}</span>)
              </p>

              <div className="space-y-6">
                {/* 1. Contract Sample Generator Card */}
                <div className="bg-gradient-to-r from-blue-50 to-indigo-50/50 p-5 rounded-2xl border border-blue-100/50">
                  <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3">
                    <div>
                      <h4 className="font-extrabold text-blue-900 text-sm">
                        {settings.language === 'sw' ? '1. Sampuli ya Mkataba Kamili (Generated)' : '1. Generated Loan Agreement Sample'}
                      </h4>
                      <p className="text-xs text-blue-700 mt-1 font-medium leading-relaxed">
                        {settings.language === 'sw' 
                          ? 'Pakua mkataba rasmi wenye maelezo ya mkopo, riba, dhamana na ratiba kamili ya marejesho kwa ajili ya kusainiwa.' 
                          : 'Download a beautifully styled HTML loan contract containing the principal, interest rates, collateral, and payment schedule.'}
                      </p>
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleDownloadSampleContract(selectedLoanForContract)}
                        className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center space-x-1 shadow-sm transition-colors animate-pulse"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{settings.language === 'sw' ? 'Pakua Mkataba' : 'Download Sample'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedLoanForContract(null);
                          handlePrintAgreement(selectedLoanForContract);
                        }}
                        className="px-3 py-2 bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 rounded-xl text-xs font-bold flex items-center space-x-1 shadow-sm transition-colors"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>{settings.language === 'sw' ? 'Chapisha' : 'Print'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* 2. Upload/Download Area */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {/* File 1: Original Lender Contract */}
                  <div className="border border-gray-100 bg-gray-50/30 p-5 rounded-2xl flex flex-col justify-between space-y-4">
                    <div>
                      <h4 className="font-bold text-gray-800 text-xs uppercase tracking-wider">
                        {settings.language === 'sw' ? 'Mkataba wa Mkopeshaji (Lender Contract)' : 'Lender Contract Document'}
                      </h4>
                      <p className="text-[11px] text-gray-400 mt-1 font-medium">
                        {settings.language === 'sw' 
                          ? 'Pakia au pakua mkataba wako maalum uliotayarishwa na ofisi.' 
                          : 'Upload or download the formal contract template prepared by the loan provider.'}
                      </p>
                    </div>

                    {selectedLoanForContract.loanContractFile ? (
                      <div className="space-y-3">
                        <div className="p-3 bg-blue-50/50 border border-blue-100 rounded-xl flex items-center justify-between text-xs">
                          <div className="flex items-center space-x-2 truncate">
                            <FileText className="w-4 h-4 text-blue-500 shrink-0" />
                            <span className="font-semibold text-blue-900 truncate" title={selectedLoanForContract.loanContractFile.name}>
                              {selectedLoanForContract.loanContractFile.name}
                            </span>
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleFileDownload(selectedLoanForContract.loanContractFile!)}
                            className="flex-1 py-2 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center justify-center space-x-1.5 transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>{settings.language === 'sw' ? 'Pakua Faili' : 'Download File'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveUploadedFile('loanContractFile')}
                            className="p-2 bg-red-50 hover:bg-red-100 text-red-600 rounded-xl transition-colors"
                            title={settings.language === 'sw' ? 'Futa' : 'Delete'}
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div>
                          <label className="flex flex-col items-center justify-center border-2 border-dashed border-gray-200 hover:border-blue-400 rounded-xl p-4 cursor-pointer bg-white transition-colors">
                            <Upload className="w-6 h-6 text-gray-400 mb-1" />
                            <span className="text-xs font-bold text-gray-600">
                              {settings.language === 'sw' ? 'Chagua na Upakie Faili' : 'Select & Upload File'}
                            </span>
                            <span className="text-[9px] text-gray-400 mt-0.5 font-semibold">PDF, DOCX, PNG (Max 5MB)</span>
                            <input 
                              type="file" 
                              accept=".pdf,.doc,.docx,.png,.jpg,.jpeg" 
                              onChange={(e) => handleFileUpload(e, 'loanContractFile')} 
                              className="hidden" 
                            />
                          </label>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDownloadSampleContract(selectedLoanForContract)}
                          className="w-full py-2 bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 rounded-xl text-xs font-bold flex items-center justify-center space-x-1.5 transition-colors"
                        >
                          <Download className="w-3.5 h-3.5 text-gray-500" />
                          <span>{settings.language === 'sw' ? 'Pakua Sampuli ya Mkataba' : 'Download Contract Template'}</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* File 2: Signed Borrower Contract */}
                  <div className="border border-gray-100 bg-gray-50/30 p-5 rounded-2xl flex flex-col justify-between space-y-4">
                    <div>
                      <h4 className="font-bold text-gray-800 text-xs uppercase tracking-wider flex items-center justify-between">
                        <span>{settings.language === 'sw' ? 'Mkataba Uliosainiwa (Signed Copy)' : 'Signed Loan Contract'}</span>
                        {selectedLoanForContract.loanSignedContractFile && (
                          <span className="px-1.5 py-0.5 bg-green-100 text-green-700 text-[9px] rounded-md font-extrabold uppercase animate-pulse">
                            {settings.language === 'sw' ? 'Umesainiwa' : 'Signed'}
                          </span>
                        )}
                      </h4>
                      <p className="text-[11px] text-gray-400 mt-1 font-medium">
                        {settings.language === 'sw' 
                          ? 'Pakia mkataba uliotiwa saini au pakua sampuli ya kusainiwa.' 
                          : 'Upload the signed contract or download the template to sign.'}
                      </p>
                    </div>

                    {selectedLoanForContract.loanSignedContractFile ? (
                      <div className="space-y-3">
                        <div className="p-3 bg-green-50/50 border border-green-100 rounded-xl flex items-center justify-between text-xs">
                          <div className="flex items-center space-x-2 truncate">
                            <CheckCircle className="w-4 h-4 text-green-500 shrink-0" />
                            <span className="font-semibold text-green-900 truncate" title={selectedLoanForContract.loanSignedContractFile.name}>
                              {selectedLoanForContract.loanSignedContractFile.name}
                            </span>
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleFileDownload(selectedLoanForContract.loanSignedContractFile!)}
                            className="flex-1 py-2 px-3 bg-green-600 hover:bg-green-700 text-white rounded-xl text-xs font-bold flex items-center justify-center space-x-1.5 transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>{settings.language === 'sw' ? 'Pakua Uliosainiwa' : 'Download Signed File'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveUploadedFile('loanSignedContractFile')}
                            className="p-2 bg-red-50 hover:bg-red-100 text-red-600 rounded-xl transition-colors"
                            title={settings.language === 'sw' ? 'Futa' : 'Delete'}
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div>
                          <label className="flex flex-col items-center justify-center border-2 border-dashed border-gray-200 hover:border-green-400 rounded-xl p-4 cursor-pointer bg-white transition-colors">
                            <Upload className="w-6 h-6 text-gray-400 mb-1" />
                            <span className="text-xs font-bold text-gray-600">
                              {settings.language === 'sw' ? 'Chagua na Pakia Uliosainiwa' : 'Select & Upload Signed Copy'}
                            </span>
                            <span className="text-[9px] text-gray-400 mt-0.5 font-semibold">PDF, Image, Scanned (Max 5MB)</span>
                            <input 
                              type="file" 
                              accept=".pdf,.png,.jpg,.jpeg" 
                              onChange={(e) => handleFileUpload(e, 'loanSignedContractFile')} 
                              className="hidden" 
                            />
                          </label>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDownloadSampleContract(selectedLoanForContract)}
                          className="w-full py-2 bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 rounded-xl text-xs font-bold flex items-center justify-center space-x-1.5 transition-colors"
                        >
                          <Download className="w-3.5 h-3.5 text-gray-500" />
                          <span>{settings.language === 'sw' ? 'Pakua Mkataba wa Kusaini' : 'Download Contract to Sign'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="mt-8 pt-4 border-t border-gray-100 text-right">
                <button
                  type="button"
                  onClick={() => setSelectedLoanForContract(null)}
                  className="px-6 py-2.5 bg-gray-50 hover:bg-gray-100 text-gray-700 font-bold rounded-xl text-xs transition-colors"
                >
                  {settings.language === 'sw' ? 'Funga' : 'Close'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* DOCK / PRINT SECTION FOR AGREEMENT FORM */}
      <AnimatePresence>
        {agreementLoan && (
          <div id="agreement-print-area" className="hidden print:block fixed inset-0 bg-white text-black p-8 font-sans">
            <div className="max-w-3xl mx-auto space-y-6 text-sm">
              
              {/* Header */}
              <div className="text-center pb-6 border-b border-gray-400">
                <h1 className="text-2xl font-extrabold uppercase tracking-widest">{settings.storeName || 'NEXUS MICROFINANCE'}</h1>
                <p className="text-xs uppercase mt-1">{settings.storeAddress || 'Dar es Salaam, Tanzania'}</p>
                <p className="text-xs mt-1">Simu: {settings.storePhone} • Email: {settings.storeEmail}</p>
                <h2 className="text-lg font-black uppercase mt-4 underline decoration-double">{settings.language === 'sw' ? 'MKATABA WA MKopo NA MASHARTI' : 'LOAN AGREEMENT & TERM CONTRACT'}</h2>
              </div>

              {/* Loan Reference Card */}
              <div className="grid grid-cols-2 gap-4 bg-gray-50 p-4 border border-gray-300">
                <div>
                  <p><strong>Namba ya Mkataba (Loan ID):</strong> {agreementLoan.id}</p>
                  <p><strong>Tarehe ya Kuanza (Disbursement Date):</strong> {new Date(agreementLoan.date).toLocaleDateString()}</p>
                  <p><strong>Muda wa Mkataba (Term):</strong> {agreementLoan.loanDurationMonths} {settings.language === 'sw' ? 'Miezi' : 'Months'}</p>
                </div>
                <div>
                  <p><strong>Msimamizi (Loan Officer):</strong> {agreementLoan.cashierName}</p>
                  <p><strong>Riba Inayohusika (Flat Interest):</strong> {agreementLoan.loanInterestRate}%</p>
                </div>
              </div>

              {/* Party Information */}
              <div className="space-y-2">
                <h3 className="font-bold border-b border-gray-300 pb-1 uppercase">{settings.language === 'sw' ? '1. TAARIFA ZA MKOPAJI NA MDHAMINI' : '1. BORROWER & GUARANTOR DETAILS'}</h3>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="font-bold underline">{settings.language === 'sw' ? 'Taarifa za Mkopaji:' : 'Borrower Details:'}</p>
                    <p><strong>Jina Kamili:</strong> {customers.find(c => c.id === agreementLoan.customerId)?.name || 'Guest Borrower'}</p>
                    <p><strong>Simu:</strong> {customers.find(c => c.id === agreementLoan.customerId)?.phone || 'N/A'}</p>
                    <p><strong>Email:</strong> {customers.find(c => c.id === agreementLoan.customerId)?.email || 'N/A'}</p>
                  </div>
                  <div>
                    <p className="font-bold underline">{settings.language === 'sw' ? 'Taarifa za Mdhamini & Dhamana:' : 'Guarantor & Collateral Details:'}</p>
                    <p><strong>Mdhamini Kamili:</strong> {agreementLoan.loanGuarantor || 'N/A'}</p>
                    <p><strong>Maelezo ya Dhamana:</strong> {agreementLoan.loanCollateral || 'None'}</p>
                  </div>
                </div>
              </div>

              {/* Financial Breakdown */}
              <div className="space-y-2">
                <h3 className="font-bold border-b border-gray-300 pb-1 uppercase">{settings.language === 'sw' ? '2. MCHANGANUO WA KIFEDHA (FINANCIAL VALUES)' : '2. DETAILED FINANCIALS'}</h3>
                <table className="w-full text-left border-collapse border border-gray-400">
                  <thead>
                    <tr className="bg-gray-100">
                      <th className="border border-gray-400 p-2 uppercase">Kipengele (Item Summary)</th>
                      <th className="border border-gray-400 p-2 text-right uppercase">Kiasi (Amount)</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="border border-gray-400 p-2">{settings.language === 'sw' ? 'Mkopo Mkuu (Loan Principal Amount)' : 'Disbursed Principal'}</td>
                      <td className="border border-gray-400 p-2 text-right font-bold">{formatPrice(agreementLoan.loanPrincipal || 0)}</td>
                    </tr>
                    <tr>
                      <td className="border border-gray-400 p-2">{settings.language === 'sw' ? `Riba ya Makubaliano (${agreementLoan.loanInterestRate}%)` : `Contract Interest rate (${agreementLoan.loanInterestRate}%)`}</td>
                      <td className="border border-gray-400 p-2 text-right">+{formatPrice(Math.round((agreementLoan.loanPrincipal || 0) * ((agreementLoan.loanInterestRate || 0) / 100)))}</td>
                    </tr>
                    <tr className="bg-gray-50 font-bold text-base">
                      <td className="border border-gray-400 p-2">{settings.language === 'sw' ? 'Jumla Kuu ya Deni (Total Loan Payable)' : 'Total Payable Repayment Balance'}</td>
                      <td className="border border-gray-400 p-2 text-right text-emerald-800">{formatPrice(agreementLoan.totalAmount)}</td>
                    </tr>
                    {agreementLoan.loanRepaymentFrequency && (
                      <tr>
                        <td className="border border-gray-400 p-2">{settings.language === 'sw' ? 'Mfumo wa Rejesho (Repayment Frequency)' : 'Repayment Frequency'}</td>
                        <td className="border border-gray-400 p-2 text-right font-medium">
                          {agreementLoan.loanRepaymentFrequency === 'WEEKLY' ? (settings.language === 'sw' ? 'Kila Wiki (Weekly)' : 'Weekly') :
                           agreementLoan.loanRepaymentFrequency === 'BIWEEKLY' ? (settings.language === 'sw' ? 'Kila Wiki Mbili (Bi-weekly)' : 'Bi-weekly') :
                           agreementLoan.loanRepaymentFrequency === 'MONTHLY' ? (settings.language === 'sw' ? 'Kila Mwezi (Monthly)' : 'Monthly') :
                           (settings.language === 'sw' ? 'Idadi Maalum (Custom Plan)' : 'Custom Plan')}
                        </td>
                      </tr>
                    )}
                    {agreementLoan.loanInstallmentsCount && (
                      <tr>
                        <td className="border border-gray-400 p-2">{settings.language === 'sw' ? 'Jumla ya Awamu (Total Installments)' : 'Total Installments'}</td>
                        <td className="border border-gray-400 p-2 text-right font-bold">{agreementLoan.loanInstallmentsCount}</td>
                      </tr>
                    )}
                    <tr>
                      <td className="border border-gray-400 p-2 font-bold text-emerald-800">{settings.language === 'sw' ? 'Kiasi cha Kila Awamu (Installment Amount)' : 'Amount Per Installment'}</td>
                      <td className="border border-gray-400 p-2 text-right font-black text-emerald-800">
                        {formatPrice(Math.round(agreementLoan.totalAmount / (agreementLoan.loanInstallmentsCount || agreementLoan.loanDurationMonths || 1)))}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Agreement Rules Swahili / English */}
              <div className="space-y-3 text-xs leading-relaxed text-gray-700">
                <h3 className="font-bold text-sm border-b border-gray-300 pb-1 uppercase">{settings.language === 'sw' ? '3. SHERIA NA MASHARTI YA MKopo' : '3. TERMS AND CONDITIONS'}</h3>
                {settings.language === 'sw' ? (
                  <ul className="list-decimal pl-4 space-y-1">
                    <li>Mkopaji anakiri kupokea kiasi cha mkopo kilichoainishwa hapo juu kikamilifu na anaahidi kurejesha pamoja na riba katika muda uliowekwa.</li>
                    <li>Malipo yote ya marejesho yanatakiwa kulipwa kwa wakati kulingana na ratiba ya marejesho na mchanganuo uliokubaliwa.</li>
                    <li>Ikitokea mkopaji amechelewesha marejesho, Taasisi itachukua hatua za kisheria ikiwemo kukamata dhamana iliyotolewa ili kufidia deni.</li>
                    <li>Mdhamini anakubali kisheria kulipa deni hili lote ikitokea Mkopaji ameshindwa au ametoroka bila kumaliza deni hili.</li>
                  </ul>
                ) : (
                  <ul className="list-decimal pl-4 space-y-1">
                    <li>The Borrower acknowledges full receipt of the Loan Principal and unconditionally promises to repay the entire balance plus interest on or before the due date.</li>
                    <li>Repayments must be paid strictly on schedule. Late fees or collateral liquidations may apply for payments overdue by more than 14 days.</li>
                    <li>In the event of default, the Lender reserves the absolute legal right to seize, hold, or sell the Collateral listed in Section 1 to recover outstanding balances.</li>
                    <li>The Guarantor legally assumes 100% financial liability for this contract in case of borrower default or disappearance.</li>
                  </ul>
                )}
              </div>

              {/* Signatures */}
              <div className="grid grid-cols-3 gap-6 pt-12 text-center text-xs">
                <div className="space-y-12">
                  <div className="border-b border-gray-400"></div>
                  <p><strong>{settings.language === 'sw' ? 'Sahihi ya Mkopaji' : 'Borrower Signature'}</strong></p>
                </div>
                <div className="space-y-12">
                  <div className="border-b border-gray-400"></div>
                  <p><strong>{settings.language === 'sw' ? 'Sahihi ya Mdhamini' : 'Guarantor Signature'}</strong></p>
                </div>
                <div className="space-y-12">
                  <div className="border-b border-gray-400"></div>
                  <p><strong>{settings.language === 'sw' ? 'Sahihi ya Ofisa Mikopo' : 'Loan Officer Signature'}</strong></p>
                </div>
              </div>

              {/* Close print button for iframe/preview */}
              <div className="pt-8 text-center print:hidden">
                <button 
                  onClick={() => setAgreementLoan(null)}
                  className="px-6 py-2.5 bg-gray-900 text-white font-bold rounded-xl shadow hover:bg-black transition-colors"
                >
                  {settings.language === 'sw' ? 'Funga Karatasi ya Print' : 'Back to Terminal'}
                </button>
              </div>

            </div>
          </div>
        )}
      </AnimatePresence>

      {/* MODAL: View Borrower Details */}
      <AnimatePresence>
        {selectedCustomerForView && (
          <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white p-6 rounded-3xl w-full max-w-lg shadow-2xl relative max-h-[90vh] overflow-y-auto"
            >
              <button 
                onClick={() => setSelectedCustomerForView(null)}
                className="absolute top-4 right-4 p-1.5 rounded-full hover:bg-gray-100 transition-colors"
                type="button"
              >
                <X className="w-5 h-5 text-gray-400" />
              </button>

              <div className="flex items-center space-x-4 mb-6">
                <div className="w-16 h-16 bg-gradient-to-br from-emerald-100 to-teal-100 text-emerald-700 rounded-full flex items-center justify-center shadow-inner overflow-hidden border border-gray-100">
                  {selectedCustomerForView.passportPhoto ? (
                    <img src={selectedCustomerForView.passportPhoto} alt={selectedCustomerForView.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                  ) : (
                    <span className="text-2xl font-bold">{selectedCustomerForView.name.charAt(0)}</span>
                  )}
                </div>
                <div>
                  <h3 className="text-lg font-extrabold text-gray-900">{selectedCustomerForView.name}</h3>
                  <p className="text-xs text-gray-400 font-bold uppercase tracking-wider mt-0.5">
                    {settings.language === 'sw' ? 'Maelezo ya Mkopaji' : 'Borrower Profile'}
                  </p>
                </div>
              </div>

              <div className="space-y-4 text-xs font-semibold text-gray-700 font-sans">
                <div className="bg-gray-50/50 p-4 rounded-2xl border border-gray-100/50 space-y-3">
                  <h4 className="text-[10px] font-black text-emerald-800 uppercase tracking-wider border-b border-gray-200 pb-1 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5" />
                    {settings.language === 'sw' ? 'Mawasiliano na Utambulisho' : 'Contact & Identity'}
                  </h4>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <span className="text-[10px] text-gray-400 uppercase block">{settings.language === 'sw' ? 'Namba ya Simu' : 'Phone'}</span>
                      <span className="font-bold text-gray-800">{selectedCustomerForView.phone || 'N/A'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-gray-400 uppercase block">{settings.language === 'sw' ? 'Barua Pepe' : 'Email'}</span>
                      <span className="font-bold text-gray-800 truncate block">{selectedCustomerForView.email || 'N/A'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-gray-400 uppercase block">{settings.language === 'sw' ? 'Kitambulisho (NIDA)' : 'NIDA ID'}</span>
                      <span className="font-mono font-black text-gray-800">{selectedCustomerForView.nidaNumber || 'N/A'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-gray-400 uppercase block">{settings.language === 'sw' ? 'Jinsia' : 'Gender'}</span>
                      <span className="font-bold text-gray-800">
                        {selectedCustomerForView.gender === 'MALE' ? (settings.language === 'sw' ? 'Kiume' : 'Male') : 
                         selectedCustomerForView.gender === 'FEMALE' ? (settings.language === 'sw' ? 'Kike' : 'Female') : 
                         (selectedCustomerForView.gender || 'N/A')}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="bg-gray-50/50 p-4 rounded-2xl border border-gray-100/50 space-y-3">
                  <h4 className="text-[10px] font-black text-emerald-800 uppercase tracking-wider border-b border-gray-200 pb-1 flex items-center gap-1.5">
                    <Landmark className="w-3.5 h-3.5" />
                    {settings.language === 'sw' ? 'Uchumi & Makazi' : 'Business & Residence'}
                  </h4>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <span className="text-[10px] text-gray-400 uppercase block">{settings.language === 'sw' ? 'Kazi/Biashara' : 'Occupation'}</span>
                      <span className="font-bold text-gray-800">{selectedCustomerForView.businessType || 'N/A'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-gray-400 uppercase block">{settings.language === 'sw' ? 'Kipato cha Mwezi' : 'Monthly Income'}</span>
                      <span className="font-extrabold text-emerald-600">{selectedCustomerForView.monthlyIncome ? formatPrice(selectedCustomerForView.monthlyIncome) : 'N/A'}</span>
                    </div>
                    <div className="col-span-2">
                      <span className="text-[10px] text-gray-400 uppercase block">{settings.language === 'sw' ? 'Eneo la Makazi' : 'Residence Address'}</span>
                      <span className="font-bold text-gray-800">{selectedCustomerForView.residentialAddress || 'N/A'}</span>
                    </div>
                  </div>
                </div>

                <div className="bg-gray-50/50 p-4 rounded-2xl border border-gray-100/50 space-y-3">
                  <h4 className="text-[10px] font-black text-emerald-800 uppercase tracking-wider border-b border-gray-200 pb-1 flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    {settings.language === 'sw' ? 'Mwasiliani wa Dharura (Next of Kin)' : 'Emergency Contact'}
                  </h4>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <span className="text-[10px] text-gray-400 uppercase block">{settings.language === 'sw' ? 'Jina la Ndugu' : 'Name'}</span>
                      <span className="font-bold text-gray-800">{selectedCustomerForView.emergencyContactName || 'N/A'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-gray-400 uppercase block">{settings.language === 'sw' ? 'Namba ya Simu' : 'Phone'}</span>
                      <span className="font-bold text-gray-800">{selectedCustomerForView.emergencyContactPhone || 'N/A'}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-6 flex justify-end">
                <button 
                  onClick={() => setSelectedCustomerForView(null)}
                  className="px-5 py-2 bg-gray-900 hover:bg-black text-white text-xs font-bold rounded-xl transition-colors"
                  type="button"
                >
                  {settings.language === 'sw' ? 'Funga' : 'Close'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MODAL: Send Repayment Reminder (SMS, WhatsApp, Email) */}
      <AnimatePresence>
        {isReminderModalOpen && reminderCustomer && (() => {
          const isSw = settings.language === 'sw';
          const cleanedPhone = reminderCustomer.phone.replace(/[^0-9]/g, '');
          
          const getWhatsAppUrl = () => {
            return `https://api.whatsapp.com/send?phone=${cleanedPhone}&text=${encodeURIComponent(reminderMessage)}`;
          };

          const getSmsUrl = () => {
            return `sms:${reminderCustomer.phone}?body=${encodeURIComponent(reminderMessage)}`;
          };

          const getEmailUrl = () => {
            const subject = isSw ? 'Kikumbusho cha Kurejesha Mkopo' : 'Loan Repayment Reminder';
            return `mailto:${reminderCustomer.email || ''}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(reminderMessage)}`;
          };

          return (
            <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
              <motion.div 
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="bg-white dark:bg-slate-900 p-6 rounded-[2.5rem] w-full max-w-lg shadow-2xl relative max-h-[95vh] overflow-y-auto border border-gray-100 dark:border-slate-800"
              >
                <button 
                  onClick={() => setIsReminderModalOpen(false)}
                  className="absolute top-5 right-5 p-1.5 rounded-full hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors"
                  type="button"
                >
                  <X className="w-5 h-5 text-gray-400" />
                </button>

                <div className="flex items-center space-x-3 mb-5">
                  <div className="w-12 h-12 bg-amber-50 dark:bg-amber-950/20 text-amber-500 rounded-full flex items-center justify-center">
                    <Bell className="w-6 h-6 animate-swing" />
                  </div>
                  <div>
                    <h3 className="text-lg font-extrabold text-gray-900 dark:text-white">
                      {isSw ? 'Tuma Kikumbusho cha Mkopo' : 'Send Loan Reminder'}
                    </h3>
                    <p className="text-xs text-gray-400 font-bold uppercase tracking-wider mt-0.5">
                      {reminderCustomer.name}
                    </p>
                  </div>
                </div>

                <div className="space-y-4">
                  {/* Contact Info Indicators */}
                  <div className="grid grid-cols-2 gap-3 bg-gray-50/50 dark:bg-slate-800/40 p-4 rounded-2xl border border-gray-100 dark:border-slate-800/80 text-xs font-semibold">
                    <div>
                      <span className="text-[10px] text-gray-400 dark:text-gray-500 uppercase block">{isSw ? 'Namba ya Simu' : 'Phone'}</span>
                      <span className="font-mono font-bold text-gray-800 dark:text-white">{reminderCustomer.phone}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-gray-400 dark:text-gray-500 uppercase block">{isSw ? 'Barua Pepe' : 'Email'}</span>
                      <span className="font-bold text-gray-800 dark:text-white truncate block">{reminderCustomer.email || 'N/A'}</span>
                    </div>
                  </div>

                  {/* Message Edit Area */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-black text-gray-700 dark:text-gray-300 uppercase tracking-wider block">
                      {isSw ? 'Ujumbe wa Kikumbusho' : 'Reminder Message Text'}
                    </label>
                    <textarea 
                      rows={4}
                      className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-800 text-gray-900 dark:text-white border border-gray-200 dark:border-slate-700 rounded-2xl text-xs focus:ring-2 focus:ring-[#007AFF] outline-none resize-none font-medium" 
                      value={reminderMessage}
                      onChange={e => setReminderMessage(e.target.value)}
                      placeholder={isSw ? 'Ujumbe wa kikumbusho...' : 'Reminder message...'}
                    />
                    <p className="text-[10px] text-gray-400 font-medium">
                      {isSw ? 'Unaweza kurekebisha ujumbe huu kabla ya kuutuma kwa mkopaji.' : 'You can customize this message before initiating delivery.'}
                    </p>
                  </div>

                  {/* Delivery Channels Buttons Grid */}
                  <div className="pt-3 border-t border-gray-150 dark:border-slate-800 space-y-3">
                    <h4 className="text-[10px] font-black text-emerald-800 dark:text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                      <Send className="w-3.5 h-3.5" />
                      {isSw ? 'Chagua Njia ya Kutuma' : 'Select Delivery Method'}
                    </h4>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {/* WhatsApp Button */}
                      <a 
                        href={getWhatsAppUrl()}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          showAlert(
                            isSw ? 'Kikumbusho cha WhatsApp' : 'WhatsApp Redirect',
                            isSw ? `Tunakuelekeza kwenye WhatsApp kwa namba ${reminderCustomer.phone}` : `Redirecting to WhatsApp for ${reminderCustomer.phone}`
                          );
                        }}
                        className="flex items-center justify-center space-x-2 py-3 px-4 bg-[#25D366] hover:bg-[#20ba59] active:scale-[0.99] text-white font-extrabold rounded-2xl text-xs transition-all shadow-sm text-center cursor-pointer no-underline"
                      >
                        <MessageCircle className="w-4 h-4 shrink-0" />
                        <span>{isSw ? 'WhatsApp' : 'Via WhatsApp'}</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-80" />
                      </a>

                      {/* Normal SMS Button */}
                      <a 
                        href={getSmsUrl()}
                        onClick={() => {
                          // Trigger system bulk SMS log too
                          sendBulkSMS(reminderMessage, [reminderCustomer]);
                        }}
                        className="flex items-center justify-center space-x-2 py-3 px-4 bg-[#007AFF] hover:bg-blue-600 active:scale-[0.99] text-white font-extrabold rounded-2xl text-xs transition-all shadow-sm text-center cursor-pointer no-underline"
                      >
                        <Send className="w-4 h-4 shrink-0" />
                        <span>{isSw ? 'SMS Kawaida' : 'Normal SMS'}</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-80" />
                      </a>

                      {/* Email Button */}
                      {reminderCustomer.email ? (
                        <button 
                          type="button"
                          onClick={handleSendDirectEmail}
                          disabled={isSendingEmail}
                          className="flex items-center justify-center space-x-2 py-3 px-4 bg-gray-900 dark:bg-white hover:bg-gray-800 dark:hover:bg-gray-100 dark:text-gray-900 text-white font-extrabold rounded-2xl text-xs transition-all shadow-sm text-center cursor-pointer disabled:opacity-50"
                        >
                          {isSendingEmail ? (
                            <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin shrink-0" />
                          ) : (
                            <Mail className="w-4 h-4 shrink-0" />
                          )}
                          <span>{isSendingEmail ? (isSw ? 'Inatuma...' : 'Sending...') : (isSw ? 'Kupitia Email' : 'Via Email')}</span>
                        </button>
                      ) : (
                        <button 
                          disabled
                          title={isSw ? 'Mkopaji hana barua pepe iliyosajiliwa' : 'Borrower has no registered email'}
                          className="flex items-center justify-center space-x-2 py-3 px-4 bg-gray-100 dark:bg-slate-800 text-gray-450 dark:text-slate-600 font-extrabold rounded-2xl text-xs text-center cursor-not-allowed border border-gray-200 dark:border-slate-700"
                        >
                          <Mail className="w-4 h-4 shrink-0" />
                          <span>{isSw ? 'Email Haipo' : 'No Email'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-6 flex justify-end">
                  <button 
                    onClick={() => setIsReminderModalOpen(false)}
                    className="px-5 py-2 bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-200 text-xs font-bold rounded-xl transition-colors"
                    type="button"
                  >
                    {isSw ? 'Funga' : 'Close'}
                  </button>
                </div>
              </motion.div>
            </div>
          );
        })()}
      </AnimatePresence>

      {/* MODAL: Edit Microfinance Capital */}
      <AnimatePresence>
        {isCapitalModalOpen && (
          <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-slate-900 p-6 rounded-3xl w-full max-w-md shadow-2xl border border-gray-150 dark:border-slate-800 space-y-4"
            >
              <div className="flex justify-between items-center pb-3 border-b border-gray-100 dark:border-slate-800">
                <div className="flex items-center space-x-2">
                  <Landmark className="w-5 h-5 text-indigo-600" />
                  <h3 className="text-base font-black text-gray-900 dark:text-white">
                    {settings.language === 'sw' ? 'Weka Mtaji wa Mikopo' : 'Set Loan Capital'}
                  </h3>
                </div>
                <button 
                  type="button"
                  onClick={() => setIsCapitalModalOpen(false)}
                  className="p-1.5 hover:bg-gray-100 dark:hover:bg-slate-800 rounded-lg text-gray-400 hover:text-gray-600 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3">
                <p className="text-xs text-gray-500 font-medium leading-relaxed">
                  {settings.language === 'sw' 
                    ? 'Weka jumla ya kiasi cha mtaji ambacho kimetengwa kwa ajili ya kukopesha wateja wako.' 
                    : 'Enter the total capital amount allocated for issuing loans to your borrowers.'}
                </p>

                <div>
                  <label className="block text-[10px] font-bold text-gray-450 uppercase tracking-wider mb-1.5">
                    {settings.language === 'sw' ? 'Kiasi cha Mtaji (TSh)' : 'Capital Amount (TSh)'}
                  </label>
                  <div className="relative">
                    <span className="absolute left-4 top-3 text-gray-400 font-bold text-sm">TSh</span>
                    <input 
                      type="number"
                      className="w-full pl-12 pr-4 py-2.5 bg-gray-50 dark:bg-slate-850 border border-gray-200 dark:border-slate-800 rounded-xl font-bold focus:ring-2 focus:ring-indigo-500 outline-none text-gray-800 dark:text-white"
                      value={tempCapitalInput}
                      onChange={e => setTempCapitalInput(e.target.value)}
                      placeholder="10,000,000"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-2 flex justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setIsCapitalModalOpen(false)}
                  className="px-4 py-2 bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-700 dark:text-gray-200 text-xs font-bold rounded-xl transition-all"
                >
                  {settings.language === 'sw' ? 'Ghairi' : 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const parsed = parseFloat(tempCapitalInput) || 0;
                    updateSettings({ ...settings, loanCapital: parsed });
                    setIsCapitalModalOpen(false);
                    showAlert(
                      settings.language === 'sw' ? 'Mtaji Umesasishwa' : 'Capital Updated',
                      settings.language === 'sw' 
                        ? `Mtaji wa kukopesha umesasishwa kuwa ${formatPrice(parsed)}.` 
                        : `Lending capital has been successfully updated to ${formatPrice(parsed)}.`
                    );
                  }}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition-all shadow-sm"
                >
                  {settings.language === 'sw' ? 'Hifadhi' : 'Save Capital'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
};

export default MicrofinancePOS;
