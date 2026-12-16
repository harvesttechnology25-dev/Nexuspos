import React, { useState, useEffect } from 'react';
import { useStore } from '../context/StoreContext';
import { Mail, Calendar, Send, CheckCircle, AlertCircle, FileText, Package, AlertTriangle, Clock, RotateCw, Save, TrendingUp, Wallet, RotateCcw, Trophy, Layers, MessageCircle, Phone, Info, ClipboardList } from 'lucide-react';
import { EmailReportType, generateWhatsAppContent, sendWhatsAppMessage, exportReportToPDF } from '../services/emailService';
import { ReportInterval } from '../types';

const EmailReports: React.FC = () => {
  const { sendEmailReport, settings, updateSettings, t, getLocalDate, sales, products, expenses, returns, customers, purchaseOrders } = useStore();
  const [reportType, setReportType] = useState<EmailReportType>('SALES');
  const [deliveryMethod, setDeliveryMethod] = useState<'EMAIL' | 'WHATSAPP'>('EMAIL');
  
  const [recipient, setRecipient] = useState(settings.storeEmail || '');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  
  const [isSending, setIsSending] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Automation State
  const [autoEnabled, setAutoEnabled] = useState(settings.automatedReport?.enabled || false);
  const [autoInterval, setAutoInterval] = useState<ReportInterval>(settings.automatedReport?.interval || '24h');
  const [autoRecipient, setAutoRecipient] = useState(settings.automatedReport?.recipient || settings.storeEmail || '');
  const [autoSavedMsg, setAutoSavedMsg] = useState('');

  useEffect(() => {
        if (settings.businessType === 'CAR_WASH') {
            const allowed = ['ALL', 'PROFIT', 'SALES', 'EXPENSES', 'PERFORMANCE'];
            if (!allowed.includes(reportType)) {
                setReportType('SALES');
            }
        }
    }, [settings.businessType, reportType]);

    const today = new Date();
  const [startDate, setStartDate] = useState(getLocalDate(today));
  const [endDate, setEndDate] = useState(getLocalDate(today));

  const handleDownloadPDF = () => {
      try {
          exportReportToPDF(reportType, settings, {
              sales,
              products,
              expenses,
              returns,
              customers,
              purchaseOrders,
              startDate,
              endDate
          });
          setSuccessMsg(settings.language === 'sw' 
              ? "Ripoti ya PDF imetengenezwa na kupakuliwa kikamilifu kuzuia kukatika kwa maelezo WhatsApp!" 
              : "PDF report generated and downloaded successfully to prevent WhatsApp message truncation!");
      } catch (e) {
          setErrorMsg(settings.language === 'sw'
              ? "Imeshindwa kutengeneza PDF. Tafadhali jaribu tena."
              : "Failed to generate PDF. Please try again.");
          console.error(e);
      }
  };

  const handleSend = async (e: React.FormEvent) => {
      e.preventDefault();
      setIsSending(true);
      setSuccessMsg('');
      setErrorMsg('');

      if (deliveryMethod === 'EMAIL') {
          if (!settings.emailConfig?.enabled) {
              setErrorMsg("Email service is not enabled in Settings.");
              setIsSending(false);
              return;
          }

          const success = await sendEmailReport(reportType, recipient, { 
              sales, 
              products, 
              expenses, 
              returns, 
              customers,
              purchaseOrders,
              startDate: startDate, 
              endDate: endDate 
          });
          
          if (success) {
              setSuccessMsg(`Report sent successfully to ${recipient}`);
          } else {
              setErrorMsg("Failed to send report. Check console or email settings.");
          }
      } else {
          // WHATSAPP LOGIC
          if (!settings.smsConfig?.enabled) {
              setErrorMsg("WhatsApp/SMS Integration is disabled in Settings.");
              setIsSending(false);
              return;
          }

          if (!whatsappNumber) {
              setErrorMsg("Please enter a valid WhatsApp number.");
              setIsSending(false);
              return;
          }

          // Generate Text
          const message = generateWhatsAppContent(reportType, settings, {
              sales,
              products,
              expenses,
              returns,
              purchaseOrders,
              startDate: startDate,
              endDate: endDate
          });

          // Pre-generate and download PDF, capturing the jsPDF instance
          let fileUrl = '';
          try {
              const doc = exportReportToPDF(reportType, settings, {
                  sales,
                  products,
                  expenses,
                  returns,
                  customers,
                  purchaseOrders,
                  startDate,
                  endDate
              });
              
              if (doc) {
                  const dataUri = doc.output('datauristring');
                  const base64Parts = dataUri.split(';base64,');
                  const base64Data = base64Parts[1];
                  const sDate = startDate || new Date().toISOString().split('T')[0];
                  const eDate = endDate || new Date().toISOString().split('T')[0];
                  const filename = `${reportType.toLowerCase()}_report_${sDate}_to_${eDate}_${Date.now()}.pdf`;

                  const res = await fetch('/api/upload-report', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ filename, base64Data })
                  });
                  const uploadResult = await res.json();
                  if (uploadResult.success) {
                      fileUrl = `${window.location.origin}${uploadResult.url}`;
                  }
              }
          } catch (e) {
              console.error("PDF auto-download or upload failed:", e);
          }

          let finalMessage = message;
          if (fileUrl) {
              const sw = settings.language === 'sw';
              finalMessage += sw
                  ? `\n\n*Pakua au Angalia Ripoti kamili ya PDF hapa:* \n${fileUrl}`
                  : `\n\n*Download or View full PDF Report here:* \n${fileUrl}`;
          }

          // Check Method: API (Direct) or LINK (App)
          if (settings.smsConfig.method === 'LINK') {
              const cleanNumber = whatsappNumber.replace(/\D/g, '');
              const encodedMsg = encodeURIComponent(finalMessage);
              const url = `https://wa.me/${cleanNumber}?text=${encodedMsg}`;
              
              window.open(url, '_blank');
              setSuccessMsg(settings.language === 'sw'
                  ? "Ripoti imepakiwa mtandaoni na kufunguliwa WhatsApp! Bonyeza tu Tuma ili kushiriki kiungo cha ripoti."
                  : "Report uploaded online and WhatsApp chat opened! Just press Send to share the report link.");
          } else {
              // Direct API (Twilio etc)
              const result = await sendWhatsAppMessage(settings, whatsappNumber, finalMessage);
              if (result.success) {
                  setSuccessMsg(settings.language === 'sw'
                      ? `Ujumbe wa WhatsApp ukiwa na kiungo cha ripoti ya PDF umetumwa!`
                      : `Sent! WhatsApp notification with PDF report link queued.`);
              } else {
                  setErrorMsg(`Failed: ${result.message}`);
              }
          }
      }
      setIsSending(false);
  };

  const handleSaveAutomation = () => {
      updateSettings({
          ...settings,
          automatedReport: {
              enabled: autoEnabled,
              interval: autoInterval,
              recipient: autoRecipient,
              reportType: 'ALL', // Automation defaults to ALL for maximum value
              lastSent: settings.automatedReport?.lastSent || new Date().toISOString()
          }
      });
      setAutoSavedMsg('Schedule updated successfully!');
      setTimeout(() => setAutoSavedMsg(''), 3000);
  };

  const getReportDescription = (type: EmailReportType) => {
      switch(type) {
          case 'SALES': return "Detailed list of sales transactions and revenue summary.";
          case 'PROFIT': return "P&L statement showing Revenue, COGS, Expenses, and Net Profit.";
          case 'EXPENSES': return "List of all operational expenses and category breakdown.";
          case 'RETURNS': return "Log of returned items and refund amounts.";
          case 'PERFORMANCE': return "Top selling products and cashier performance metrics.";
          case 'STOCK': return "Current inventory valuation showing stock levels and asset value.";
          case 'EXPIRY': return "List of items expiring soon or already expired.";
          case 'LOW_STOCK': return "List of items below minimum stock threshold.";
          case 'PURCHASE_ORDER': return "List of purchase orders, suppliers, and costs.";
          case 'ALL': return "Comprehensive report combining all the above metrics into one document.";
          default: return "";
      }
  };

  const showDateRange = ['SALES', 'PROFIT', 'EXPENSES', 'RETURNS', 'PERFORMANCE', 'PURCHASE_ORDER', 'ALL'].includes(reportType);

  return (
    <div className="px-3 sm:px-4 md:px-5 py-4 space-y-5 md:space-y-6 w-full">
      <div>
        <h1 className="text-4xl font-bold text-gray-900 dark:text-white tracking-tight">{t('Email Reports')}</h1>
        <p className="text-gray-500 dark:text-gray-400 mt-2 text-lg">Generate and send automated reports instantly</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          
          {/* Main Controls - Manual Send */}
          <div className="md:col-span-2 space-y-8">
              <div className="bg-white dark:bg-slate-800 p-8 rounded-3xl shadow-sm border border-gray-100 dark:border-slate-700">
                  <div className="flex justify-between items-center mb-6">
                      <h3 className="font-bold text-gray-900 dark:text-white flex items-center">
                          <Send className="w-5 h-5 mr-2 text-primary" /> Manual Send
                      </h3>
                      
                      {/* Delivery Toggle */}
                      <div className="flex bg-gray-100 dark:bg-slate-700 p-1 rounded-xl">
                          <button 
                            type="button"
                            onClick={() => setDeliveryMethod('EMAIL')}
                            className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${deliveryMethod === 'EMAIL' ? 'bg-white dark:bg-slate-800 shadow-sm text-gray-900 dark:text-white' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'}`}
                          >
                              Email
                          </button>
                          <button 
                            type="button"
                            onClick={() => setDeliveryMethod('WHATSAPP')}
                            className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center ${deliveryMethod === 'WHATSAPP' ? 'bg-green-500 shadow-sm text-white' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'}`}
                          >
                              WhatsApp
                          </button>
                      </div>
                  </div>

                  <form onSubmit={handleSend} className="space-y-6">
                      {/* Report Type Selector */}
                      <div>
                          <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">Select Report Type</label>
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                              {[
                                  { id: 'ALL', icon: Layers, label: 'All Reports', color: 'text-purple-600', bg: 'bg-purple-50 dark:bg-purple-900/20', border: 'border-purple-200 dark:border-purple-800' },
                                  { id: 'PROFIT', icon: TrendingUp, label: 'Profit & Loss', color: 'text-green-600', bg: 'bg-green-50 dark:bg-green-900/20', border: 'border-green-200 dark:border-green-800' },
                                  { id: 'SALES', icon: FileText, label: 'Sales Log', color: 'text-blue-600', bg: 'bg-blue-50 dark:bg-blue-900/20', border: 'border-blue-200 dark:border-blue-800' },
                                  { id: 'EXPENSES', icon: Wallet, label: 'Expenses', color: 'text-red-600', bg: 'bg-red-50 dark:bg-red-900/20', border: 'border-red-200 dark:border-red-800' },
                                  { id: 'RETURNS', icon: RotateCcw, label: 'Returns', color: 'text-orange-600', bg: 'bg-orange-50 dark:bg-orange-900/20', border: 'border-orange-200 dark:border-orange-800' },
                                  { id: 'PURCHASE_ORDER', icon: ClipboardList, label: 'Purchase Orders', color: 'text-indigo-600', bg: 'bg-indigo-50 dark:bg-indigo-900/20', border: 'border-indigo-200 dark:border-indigo-800' },
                                  { id: 'PERFORMANCE', icon: Trophy, label: 'Performance', color: 'text-yellow-600', bg: 'bg-yellow-50 dark:bg-yellow-900/20', border: 'border-yellow-200 dark:border-yellow-800' },
                                  { id: 'STOCK', icon: Package, label: 'Stock Value', color: 'text-teal-600', bg: 'bg-teal-50 dark:bg-teal-900/20', border: 'border-teal-200 dark:border-teal-800' },
                                  { id: 'EXPIRY', icon: AlertTriangle, label: 'Expiry Alert', color: 'text-amber-600', bg: 'bg-amber-50 dark:bg-amber-900/20', border: 'border-amber-200 dark:border-amber-800' },
                                  { id: 'LOW_STOCK', icon: AlertCircle, label: 'Low Stock', color: 'text-pink-600', bg: 'bg-pink-50 dark:bg-pink-900/20', border: 'border-pink-200 dark:border-pink-800' },
                              ].filter(item => {
                                  if (settings.businessType === 'CAR_WASH') {
                                      return ['ALL', 'PROFIT', 'SALES', 'EXPENSES', 'PERFORMANCE'].includes(item.id);
                                  }
                                  return true;
                              }).map((item) => (
                                  <div 
                                    key={item.id}
                                    onClick={() => setReportType(item.id as EmailReportType)}
                                    className={`cursor-pointer p-3 rounded-xl border-2 transition-all flex flex-col items-center justify-center text-center space-y-2 h-24 ${reportType === item.id ? `${item.border} ${item.bg}` : 'border-gray-100 dark:border-slate-700 hover:border-gray-200 dark:hover:border-slate-600 hover:bg-gray-50 dark:hover:bg-slate-700/50'}`}
                                  >
                                      <item.icon className={`w-6 h-6 ${item.color}`} />
                                      <span className={`text-xs font-bold leading-tight ${reportType === item.id ? 'text-gray-900 dark:text-white' : 'text-gray-600 dark:text-gray-400'}`}>{item.label}</span>
                                  </div>
                              ))}
                          </div>
                          <p className="text-xs text-gray-500 dark:text-gray-400 mt-3 ml-1 bg-gray-50 dark:bg-slate-900/50 p-3 rounded-lg border border-gray-100 dark:border-slate-700">
                              <span className="font-bold text-gray-700 dark:text-gray-300">Content: </span>
                              {getReportDescription(reportType)}
                          </p>
                      </div>

                      {/* Date Range (Dynamic based on type) */}
                      {showDateRange && (
                          <div className="animate-in fade-in slide-in-from-top-2">
                              <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Date Range</label>
                              <div className="flex flex-col sm:flex-row sm:items-center gap-2 bg-gray-50 dark:bg-slate-900/50 p-2 sm:p-1.5 rounded-xl border border-gray-200 dark:border-slate-700 w-full sm:w-fit">
                                    <div className="w-full sm:w-auto flex items-center gap-2 px-3 py-2 bg-white dark:bg-slate-800 rounded-lg shadow-sm border dark:border-slate-700 min-w-0">
                                        <Calendar className="w-4 h-4 text-gray-400 shrink-0" />
                                        <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wide sm:hidden shrink-0">From</span>
                                        <input 
                                            type="date" 
                                            value={startDate} 
                                            onChange={(e) => setStartDate(e.target.value)} 
                                            className="bg-transparent text-sm font-semibold text-gray-900 dark:text-white outline-none cursor-pointer w-full min-w-0" 
                                        />
                                    </div>
                                    <span className="hidden sm:inline text-gray-400 font-bold shrink-0">-</span>
                                    <div className="w-full sm:w-auto flex items-center gap-2 px-3 py-2 bg-white dark:bg-slate-800 rounded-lg shadow-sm border dark:border-slate-700 min-w-0">
                                        <Calendar className="w-4 h-4 text-gray-400 shrink-0" />
                                        <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wide sm:hidden shrink-0">To</span>
                                        <input 
                                            type="date" 
                                            value={endDate} 
                                            onChange={(e) => setEndDate(e.target.value)} 
                                            className="bg-transparent text-sm font-semibold text-gray-900 dark:text-white outline-none cursor-pointer w-full min-w-0" 
                                        />
                                    </div>
                              </div>
                          </div>
                      )}

                      {/* Recipient */}
                      <div>
                          <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                              {deliveryMethod === 'EMAIL' ? 'Send To Email' : 'WhatsApp Number'}
                          </label>
                          <div className="relative">
                              {deliveryMethod === 'EMAIL' ? (
                                  <>
                                    <Mail className="absolute left-4 top-3.5 w-5 h-5 text-gray-400" />
                                    <input 
                                        type="email" 
                                        required
                                        className="w-full pl-12 pr-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-[#007AFF] outline-none transition-all text-gray-900 dark:text-white"
                                        value={recipient}
                                        onChange={e => setRecipient(e.target.value)}
                                        placeholder="recipient@example.com"
                                    />
                                  </>
                              ) : (
                                  <>
                                    <Phone className="absolute left-4 top-3.5 w-5 h-5 text-green-500" />
                                    <input 
                                        type="tel" 
                                        required
                                        className="w-full pl-12 pr-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-green-500 outline-none transition-all text-gray-900 dark:text-white"
                                        value={whatsappNumber}
                                        onChange={e => setWhatsappNumber(e.target.value)}
                                        placeholder="+255 123 456 789"
                                    />
                                    <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-1 ml-1 flex items-center">
                                        <Info className="w-3 h-3 mr-1" />
                                        Format: Country Code + Number (e.g., +255...). No spaces/dashes.
                                    </p>
                                  </>
                              )}
                          </div>
                      </div>

                      {deliveryMethod === 'WHATSAPP' && (
                          <div className="bg-green-50/70 dark:bg-green-950/20 p-4 rounded-2xl border border-green-100 dark:border-green-900/30 space-y-3 animate-in fade-in">
                              <div className="flex items-start space-x-2">
                                  <Info className="w-5 h-5 text-green-600 dark:text-green-400 mt-0.5 shrink-0" />
                                  <div>
                                      <h4 className="text-xs font-bold text-green-800 dark:text-green-300">
                                          {settings.language === 'sw' ? 'Kuhusu Kutuma kwa WhatsApp:' : 'About Sending via WhatsApp:'}
                                      </h4>
                                      <p className="text-[11px] text-green-700/80 dark:text-green-400/80 leading-relaxed mt-1">
                                          {settings.language === 'sw' 
                                              ? 'Ujumbe wa maneno ya kawaida una kikomo cha herufi na unaweza kufika nusu (kukatika). Kupakua ripoti ya PDF hukupa faili kamili na yenye muonekano maridadi na wa kitaalamu ya kutuma WhatsApp!'
                                              : 'Standard texts are truncated on WhatsApp due to word limits. Downloading the PDF report gives a beautiful, complete formatting without any truncation for your client!'}
                                      </p>
                                  </div>
                              </div>
                              
                              <button 
                                  type="button"
                                  onClick={handleDownloadPDF}
                                  className="w-full py-2.5 bg-green-600 hover:bg-green-700 text-white text-xs font-bold rounded-xl transition-colors flex items-center justify-center space-x-1.5 shadow-sm"
                              >
                                  <FileText className="w-4 h-4 text-white" />
                                  <span>
                                      {settings.language === 'sw' ? 'Tengeneza & Pakua Ripoti ya PDF' : 'Generate & Download PDF Report'}
                                  </span>
                              </button>
                          </div>
                      )}

                      {/* Status Messages */}
                      {successMsg && (
                          <div className="flex items-center p-4 bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 rounded-xl border border-green-100 dark:border-green-800/30 animate-in fade-in text-sm font-medium">
                              <CheckCircle className="w-5 h-5 mr-2 shrink-0" />
                              {successMsg}
                          </div>
                      )}
                      {errorMsg && (
                          <div className="flex items-center p-4 bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 rounded-xl border border-red-100 dark:border-red-800/30 animate-in fade-in text-sm font-medium">
                              <AlertCircle className="w-5 h-5 mr-2 shrink-0" />
                              {errorMsg}
                          </div>
                      )}

                      <button 
                        type="submit"
                        disabled={isSending}
                        className={`w-full py-4 text-white font-bold rounded-xl shadow-lg transition-all flex items-center justify-center space-x-2 disabled:opacity-70 disabled:cursor-not-allowed ${deliveryMethod === 'EMAIL' ? 'bg-gray-900 dark:bg-white dark:text-gray-900 hover:bg-black' : 'bg-green-500 hover:bg-green-600'}`}
                      >
                          {isSending ? (
                              <span>Sending...</span>
                          ) : (
                              <>
                                {deliveryMethod === 'EMAIL' ? <Send className="w-5 h-5" /> : <MessageCircle className="w-5 h-5" />}
                                <span>{deliveryMethod === 'EMAIL' ? 'Send Report' : 'Send via WhatsApp'}</span>
                              </>
                          )}
                      </button>
                  </form>
              </div>

              {/* Automation Section */}
              <div className="bg-white dark:bg-slate-800 p-8 rounded-3xl shadow-sm border border-gray-100 dark:border-slate-700 relative overflow-hidden">
                  <div className="flex items-center justify-between mb-6">
                      <h3 className="font-bold text-gray-900 dark:text-white flex items-center">
                          <RotateCw className="w-5 h-5 mr-2 text-purple-600 dark:text-purple-400" /> Automated Schedule (Email Only)
                      </h3>
                      <div className="flex items-center space-x-2">
                          <span className={`text-sm font-bold ${autoEnabled ? 'text-green-600 dark:text-green-400' : 'text-gray-400 dark:text-gray-500'}`}>
                              {autoEnabled ? 'Active' : 'Disabled'}
                          </span>
                          <button 
                              onClick={() => setAutoEnabled(!autoEnabled)}
                              className={`w-12 h-6 rounded-full transition-colors relative ${autoEnabled ? 'bg-green-500' : 'bg-gray-300 dark:bg-slate-600'}`}
                          >
                              <div className={`w-4 h-4 bg-white rounded-full shadow-sm absolute top-1 transition-all ${autoEnabled ? 'left-7' : 'left-1'}`}></div>
                          </button>
                      </div>
                  </div>

                  <div className={`space-y-6 transition-all ${autoEnabled ? 'opacity-100' : 'opacity-50 pointer-events-none'}`}>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                          <div>
                              <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Frequency</label>
                              <div className="relative">
                                  <Clock className="absolute left-4 top-3.5 w-5 h-5 text-gray-400" />
                                  <select 
                                      value={autoInterval}
                                      onChange={(e) => setAutoInterval(e.target.value as ReportInterval)}
                                      className="w-full pl-12 pr-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-purple-500 outline-none appearance-none cursor-pointer text-gray-900 dark:text-white"
                                  >
                                      <option value="12h">Every 12 Hours</option>
                                      <option value="24h">Every 24 Hours</option>
                                      <option value="7d">Every 7 Days</option>
                                      <option value="30d">Every 30 Days</option>
                                      <option value="6m">Every 6 Months</option>
                                      <option value="1y">Every 1 Year</option>
                                  </select>
                              </div>
                          </div>
                          <div>
                              <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Auto-Send To</label>
                              <input 
                                  type="email" 
                                  className="w-full px-4 py-3 bg-gray-50 dark:bg-slate-900 border-none rounded-xl focus:ring-2 focus:ring-purple-500 outline-none text-gray-900 dark:text-white"
                                  value={autoRecipient}
                                  onChange={(e) => setAutoRecipient(e.target.value)}
                                  placeholder="email@example.com"
                              />
                          </div>
                      </div>
                      
                      <div className="bg-purple-50 dark:bg-purple-900/20 p-4 rounded-xl text-purple-800 dark:text-purple-300 text-sm border border-purple-100 dark:border-purple-800/30">
                          <p><strong>Note:</strong> Automated emails will send the <strong>Comprehensive Business Report</strong> covering the data for the selected interval period.</p>
                      </div>

                      <button 
                          onClick={handleSaveAutomation}
                          className="w-full py-3 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded-xl shadow-md transition-colors flex items-center justify-center space-x-2"
                      >
                          <Save className="w-5 h-5" />
                          <span>Save Schedule</span>
                      </button>
                      {autoSavedMsg && <p className="text-center text-green-600 dark:text-green-400 font-bold text-sm animate-in fade-in">{autoSavedMsg}</p>}
                  </div>
              </div>
          </div>

          {/* Info Side */}
          <div className="bg-gradient-to-br from-blue-500 to-indigo-600 rounded-3xl p-8 text-white relative overflow-hidden shadow-lg shadow-blue-500/20 h-fit">
              <div className="absolute top-0 right-0 p-8 opacity-10">
                  <Mail className="w-40 h-40 text-white" />
              </div>
              <div className="relative z-10">
                  <h3 className="text-2xl font-bold mb-4">Automated Insights</h3>
                  <p className="text-blue-100 mb-6 leading-relaxed">
                      Keep your stakeholders informed with professional reports delivered directly to their inbox. 
                  </p>
                  
                  <div className="space-y-4">
                      <div className="bg-white/10 backdrop-blur-md p-4 rounded-xl border border-white/10">
                          <p className="font-bold text-sm uppercase tracking-wide text-blue-200 mb-1">Configuration Status</p>
                          <div className="flex items-center justify-between">
                              <div className="flex items-center">
                                  <div className={`w-3 h-3 rounded-full mr-2 ${settings.emailConfig?.enabled ? 'bg-green-400' : 'bg-red-400'}`}></div>
                                  <span className="font-bold text-sm">Email</span>
                              </div>
                              <div className="flex items-center">
                                  <div className={`w-3 h-3 rounded-full mr-2 ${settings.smsConfig?.enabled ? 'bg-green-400' : 'bg-red-400'}`}></div>
                                  <span className="font-bold text-sm">WhatsApp</span>
                              </div>
                          </div>
                          {(!settings.emailConfig?.enabled || !settings.smsConfig?.enabled) && (
                              <p className="text-xs text-white/60 mt-2">Check Settings to configure disabled services.</p>
                          )}
                      </div>

                      <div className="bg-white/10 backdrop-blur-md p-4 rounded-xl border border-white/10">
                          <p className="font-bold text-sm uppercase tracking-wide text-blue-200 mb-1">Next Scheduled Run</p>
                          {settings.automatedReport?.enabled ? (
                              <div className="flex items-center">
                                  <Clock className="w-4 h-4 mr-2 text-purple-300" />
                                  <span className="font-bold text-sm">
                                      {/* Calculate rough estimate based on last sent + interval */}
                                      {(() => {
                                          const last = new Date(settings.automatedReport.lastSent || new Date()).getTime();
                                          let intervalMs = 24 * 60 * 60 * 1000;
                                          if (settings.automatedReport.interval === '12h') intervalMs = 12 * 60 * 60 * 1000;
                                          // ... simple estimation for display
                                          const next = new Date(last + intervalMs);
                                          return next.toLocaleString();
                                      })()}
                                  </span>
                              </div>
                          ) : (
                              <span className="text-white/60 italic text-sm">Not scheduled</span>
                          )}
                      </div>
                  </div>
              </div>
          </div>
      </div>
    </div>
  );
};

export default EmailReports;