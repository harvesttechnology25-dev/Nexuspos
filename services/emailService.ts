import { EmailConfig, Product, Sale, SystemSettings, Expense, Return, Customer, PurchaseOrder, ReturnPurchaseOrder } from '../types';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

export type EmailReportType = 'SALES' | 'STOCK' | 'EXPIRY' | 'LOW_STOCK' | 'PROFIT' | 'EXPENSES' | 'RETURNS' | 'PERFORMANCE' | 'PURCHASE_ORDER' | 'ALL' | 'BACKUP';

const getSaleEffectiveRevenue = (sale: Sale) => {
    if (sale.status === 'DEBT' || sale.status === 'PENDING') {
        return 0;
    }
    return sale.totalAmount;
};

const getSaleEffectiveRatio = (sale: Sale) => {
    if (sale.status === 'DEBT' || sale.status === 'PENDING') {
        return 0;
    }
    return 1;
};

interface EmailPayload {
    config: EmailConfig;
    to: string;
    subject: string;
    htmlBody: string;
    attachmentData?: string; // Base64 string
    attachmentName?: string;
}

// Mock Email Sender (simulates API call)
const sendEmailMock = async (payload: EmailPayload): Promise<boolean> => {
    return new Promise((resolve) => {
        console.group('📧 Email Service Simulation');
        console.log('Connecting to:', payload.config.host + ':' + payload.config.port);
        console.log('Auth User:', payload.config.user);
        console.log('To:', payload.to);
        console.log('Subject:', payload.subject);
        console.log('Body Size:', payload.htmlBody.length, 'chars');
        if (payload.attachmentName) {
            console.log(`📎 Attachment: ${payload.attachmentName} (Size: ${payload.attachmentData?.length || 0} chars)`);
        }
        console.groupEnd();

        setTimeout(() => {
            if (payload.config.enabled) {
                resolve(true);
            } else {
                console.warn('Email service is disabled in settings.');
                resolve(false);
            }
        }, 1500);
    });
};

const sendViaEmailJS = async (config: EmailConfig, to: string, subject: string, htmlBody: string, attachmentData?: string, attachmentName?: string): Promise<boolean> => {
    if (!config.serviceId || !config.templateId || !config.publicKey) {
        console.error("EmailJS configuration incomplete. Missing Service ID, Template ID, or Public Key.");
        console.warn("EmailJS configuration is incomplete. Please check Settings.");
        return false;
    }

    // Create plain text fallback by stripping HTML tags
    const tempDiv = document.createElement("div");
    tempDiv.innerHTML = htmlBody;
    const plainText = tempDiv.textContent || tempDiv.innerText || "";

    // Truncate plain text to save space
    const truncatedPlainText = plainText.length > 500 ? plainText.substring(0, 500) + "...(truncated)" : plainText;

    const templateParams: any = {
        to_email: to,
        to_name: to.split('@')[0], // Fallback name
        from_name: config.fromName,
        subject: subject,
        message: htmlBody,         
        message_text: truncatedPlainText,   
        reply_to: config.fromEmail
    };

    if (attachmentData) {
        templateParams.content = attachmentData; 
        templateParams.attachment = attachmentData;
        templateParams.file_name = attachmentName;
    }

    // Fix: Access properties correctly from EmailConfig type (serviceId, templateId, publicKey)
    const data = {
        service_id: config.serviceId,
        template_id: config.templateId,
        user_id: config.publicKey,
        template_params: templateParams
    };

    try {
        const response = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(data),
        });
        
        if (response.ok) {
            console.log("Email sent successfully via EmailJS");
            return true;
        } else {
            const errorText = await response.text();
            console.error("EmailJS Error:", errorText);
            console.error(`EmailJS Error: ${errorText}`);
            return false;
        }
    } catch (error) {
        console.error("EmailJS Fetch Error:", error);
        console.error("Network error occurred while sending email.");
        return false;
    }
};

const generateBaseHtml = (storeName: string, title: string, content: string) => {
    return `
    <html>
        <body style="font-family: Arial, sans-serif; color: #333; line-height: 1.4;">
            <div style="padding: 15px; background-color: #f4f4f4;">
                <div style="background-color: white; padding: 20px; border-radius: 8px; max-width: 800px; margin: 0 auto;">
                    <h2 style="color: #007AFF; border-bottom: 2px solid #eee; padding-bottom: 10px; margin-top: 0;">${storeName}</h2>
                    <h3 style="margin-top: 15px;">${title}</h3>
                    <div style="margin-top: 15px;">
                        ${content}
                    </div>
                    <p style="margin-top: 25px; font-size: 11px; color: #888;">Generated by Nexus POS System</p>
                </div>
            </div>
        </body>
    </html>
    `;
};

const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-TZ', { style: 'currency', currency: 'TZS' }).format(amount);
};

const getLocalDateString = (date: Date) => {
    const offset = date.getTimezoneOffset();
    const localDate = new Date(date.getTime() - (offset * 60 * 1000));
    return localDate.toISOString().split('T')[0];
};

// Helper to minify HTML to save space
const minifyHtml = (html: string) => {
    return html.replace(/\s+/g, ' ').trim();
};

export const sendPurchaseOrderEmail = async (
    settings: SystemSettings,
    po: PurchaseOrder,
    supplierEmail: string
): Promise<boolean> => {
    if (!settings.emailConfig || !settings.emailConfig.enabled) {
        console.warn("Email service is disabled in settings.");
        return false;
    }

    const subject = `Purchase Order #${po.id} from ${settings.storeName}`;
    const itemsHtml = po.items.map(item => `
        <tr>
            <td style="padding: 8px; border-bottom: 1px solid #eee;">${item.productName}</td>
            <td style="padding: 8px; border-bottom: 1px solid #eee; text-align: center;">${item.quantity}</td>
            <td style="padding: 8px; border-bottom: 1px solid #eee; text-align: right;">${formatCurrency(item.unitCost)}</td>
            <td style="padding: 8px; border-bottom: 1px solid #eee; text-align: right; font-weight: bold;">${formatCurrency(item.quantity * item.unitCost)}</td>
        </tr>
    `).join('');

    const content = `
        <div style="margin-bottom: 20px;">
            <p>Dear ${po.supplierName},</p>
            <p>Please find below the details for our purchase order <strong>#${po.id}</strong>.</p>
        </div>
        <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
            <thead style="background-color: #f8f9fa;">
                <tr>
                    <th style="padding: 10px; text-align: left;">Product</th>
                    <th style="padding: 10px; text-align: center;">Qty</th>
                    <th style="padding: 10px; text-align: right;">Unit Cost</th>
                    <th style="padding: 10px; text-align: right;">Total</th>
                </tr>
            </thead>
            <tbody>
                ${itemsHtml}
            </tbody>
            <tfoot>
                <tr>
                    <td colspan="3" style="padding: 15px; text-align: right; font-weight: bold; font-size: 16px;">Grand Total:</td>
                    <td style="padding: 15px; text-align: right; font-weight: bold; font-size: 16px; color: #007AFF;">${formatCurrency(po.totalCost)}</td>
                </tr>
            </tfoot>
        </table>
        ${po.notes ? `<div style="margin-top: 20px; padding: 15px; background-color: #fff9db; border-radius: 5px;"><strong>Notes:</strong><br/>${po.notes}</div>` : ''}
        <div style="margin-top: 30px;">
            <p>Please confirm receipt of this order and let us know the expected delivery date.</p>
            <p>Regards,<br/><strong>${settings.storeName}</strong></p>
        </div>
    `;

    const htmlBody = generateBaseHtml(settings.storeName, `Purchase Order: ${po.id}`, content);
    const minifiedHtml = minifyHtml(htmlBody);

    if (settings.emailConfig.provider === 'EmailJS') {
        return await sendViaEmailJS(settings.emailConfig, supplierEmail, subject, minifiedHtml);
    } else {
        return await sendEmailMock({
            config: settings.emailConfig,
            to: supplierEmail,
            subject: subject,
            htmlBody: minifiedHtml
        });
    }
};

export const sendReturnPurchaseOrderEmail = async (
    settings: SystemSettings,
    ret: ReturnPurchaseOrder,
    supplierEmail: string
): Promise<boolean> => {
    if (!settings.emailConfig || !settings.emailConfig.enabled) {
        console.warn("Email service is disabled in settings.");
        return false;
    }

    const subject = `Return Note #${ret.id} for PO #${ret.purchaseOrderId} - ${settings.storeName}`;
    const itemsHtml = ret.items.map(item => `
        <tr>
            <td style="padding: 8px; border-bottom: 1px solid #eee;">${item.productName}</td>
            <td style="padding: 8px; border-bottom: 1px solid #eee; text-align: center;">${item.quantity}</td>
            <td style="padding: 8px; border-bottom: 1px solid #eee;">${item.reason}</td>
            <td style="padding: 8px; border-bottom: 1px solid #eee; text-align: right; font-weight: bold;">${formatCurrency(item.quantity * item.unitCost)}</td>
        </tr>
    `).join('');

    const content = `
        <div style="margin-bottom: 20px;">
            <p>Dear ${ret.supplierName},</p>
            <p>Please find below the details for our return note <strong>#${ret.id}</strong> regarding the original purchase order <strong>#${ret.purchaseOrderId}</strong>.</p>
        </div>
        <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
            <thead style="background-color: #f8f9fa;">
                <tr>
                    <th style="padding: 10px; text-align: left;">Product</th>
                    <th style="padding: 10px; text-align: center;">Qty</th>
                    <th style="padding: 10px; text-align: left;">Reason</th>
                    <th style="padding: 10px; text-align: right;">Total Value</th>
                </tr>
            </thead>
            <tbody>
                ${itemsHtml}
            </tbody>
            <tfoot>
                <tr>
                    <td colspan="3" style="padding: 15px; text-align: right; font-weight: bold; font-size: 16px;">Total Return Value:</td>
                    <td style="padding: 15px; text-align: right; font-weight: bold; font-size: 16px; color: #E91E63;">${formatCurrency(ret.totalAmount)}</td>
                </tr>
            </tfoot>
        </table>
        ${ret.notes ? `<div style="margin-top: 20px; padding: 15px; background-color: #fce4ec; border-radius: 5px;"><strong>Notes:</strong><br/>${ret.notes}</div>` : ''}
        <div style="margin-top: 30px;">
            <p>Please acknowledge this return and process the credit/refund accordingly.</p>
            <p>Regards,<br/><strong>${settings.storeName}</strong></p>
        </div>
    `;

    const htmlBody = generateBaseHtml(settings.storeName, `Return Note: ${ret.id}`, content);
    const minifiedHtml = minifyHtml(htmlBody);

    if (settings.emailConfig.provider === 'EmailJS') {
        return await sendViaEmailJS(settings.emailConfig, supplierEmail, subject, minifiedHtml);
    } else {
        return await sendEmailMock({
            config: settings.emailConfig,
            to: supplierEmail,
            subject: subject,
            htmlBody: minifiedHtml
        });
    }
};

export const generateSalesReportHtml = (sales: Sale[], customers: Customer[], limit?: number) => {
    const totalRevenue = sales.reduce((sum, s) => sum + (getSaleEffectiveRevenue(s) - (s.refundedAmount || 0)), 0);
    const totalTx = sales.length;

    // Sort by date desc (newest first)
    const sortedSales = [...sales].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const displaySales = limit ? sortedSales.slice(0, limit) : sortedSales;

    let rows = displaySales.map(s => {
        const netAmount = getSaleEffectiveRevenue(s) - (s.refundedAmount || 0);
        const dateObj = new Date(s.date);
        const dateStr = dateObj.toLocaleDateString() + ' ' + dateObj.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});
        
        const customerName = s.customerId 
            ? (customers.find(c => c.id === s.customerId)?.name || 'Unknown') 
            : 'Guest';
            
        let itemsStr = s.items.map(i => `${i.quantity}x ${i.productName}`).join(', ');

        const statusStr = s.status === 'PENDING' ? '<span style="color:orange; font-weight:bold;">Pending</span>' : '<span style="color:green; font-weight:bold;">Paid</span>';

        return `
        <tr>
            <td style="padding: 5px; border-bottom: 1px solid #ddd; font-size: 11px;">${dateStr}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd; font-family: monospace;">${s.id}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd;">${statusStr}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd;">${s.cashierName}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd;">${customerName}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd;">${s.paymentMethod}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd; font-size: 10px; max-width: 150px; line-height: 1.1;">${itemsStr}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd; text-align: right; font-weight: bold;">${formatCurrency(netAmount)}</td>
        </tr>
    `}).join('');

    const limitNote = limit && totalTx > limit 
        ? `<tr><td colspan="8" style="text-align:center; padding: 8px; color: #888; font-style: italic;">... showing recent ${limit} of ${totalTx} transactions.</td></tr>` 
        : '';

    return `
        <h4 style="margin-top:0;">Sales Log${limit ? ` (Recent ${limit})` : ''}</h4>
        <div style="display: flex; justify-content: space-between; margin-bottom: 15px; background: #f9f9f9; padding: 10px; border-radius: 5px; font-size: 12px;">
            <div><strong>Total Revenue:</strong> ${formatCurrency(totalRevenue)}</div>
            <div><strong>Transactions:</strong> ${totalTx}</div>
        </div>
        <table style="width: 100%; border-collapse: collapse; font-size: 11px;">
            <thead>
                <tr style="background-color: #f0f0f0; text-align: left;">
                    <th style="padding: 5px;">Date</th>
                    <th style="padding: 5px;">Receipt</th>
                    <th style="padding: 5px;">Status</th>
                    <th style="padding: 5px;">Cashier</th>
                    <th style="padding: 5px;">Customer</th>
                    <th style="padding: 5px;">Method</th>
                    <th style="padding: 5px;">Items</th>
                    <th style="padding: 5px; text-align: right;">Net Total</th>
                </tr>
            </thead>
            <tbody>
                ${rows}
                ${limitNote}
            </tbody>
        </table>
    `;
};

export const generateExpensesReportHtml = (expenses: Expense[], limit?: number) => {
    const totalExpenses = expenses.reduce((sum, e) => sum + e.amount, 0);
    const sortedExpenses = [...expenses].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const displayExpenses = limit ? sortedExpenses.slice(0, limit) : sortedExpenses;

    let rows = displayExpenses.map(e => `
        <tr>
            <td style="padding: 5px; border-bottom: 1px solid #ddd;">${new Date(e.date).toLocaleDateString()}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd;">${e.description}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd;">${e.category}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd; text-align: right;">${formatCurrency(e.amount)}</td>
        </tr>
    `).join('');

    const limitNote = limit && expenses.length > limit 
        ? `<tr><td colspan="4" style="text-align:center; padding: 8px; color: #888; font-style: italic;">... showing recent ${limit} of ${expenses.length} expenses.</td></tr>` 
        : '';

    return `
        <h4 style="margin-top:0;">Expenses Summary${limit ? ` (Recent ${limit})` : ''}</h4>
        <div style="margin-bottom: 15px; background: #fff5f5; padding: 10px; border-radius: 5px; color: #c0392b; font-size: 12px;">
            <strong>Total Expenses:</strong> ${formatCurrency(totalExpenses)}
        </div>
        <table style="width: 100%; border-collapse: collapse; font-size: 12px;">
            <thead>
                <tr style="background-color: #f0f0f0; text-align: left;">
                    <th style="padding: 5px;">Date</th>
                    <th style="padding: 5px;">Description</th>
                    <th style="padding: 5px;">Category</th>
                    <th style="padding: 5px; text-align: right;">Amount</th>
                </tr>
            </thead>
            <tbody>
                ${rows}
                ${limitNote}
            </tbody>
        </table>
    `;
};

export const generateReturnsReportHtml = (returns: Return[], limit?: number) => {
    const totalRefunded = returns.reduce((sum, r) => sum + r.totalRefundAmount, 0);
    const sortedReturns = [...returns].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const displayReturns = limit ? sortedReturns.slice(0, limit) : sortedReturns;

    let rows = displayReturns.map(r => `
        <tr>
            <td style="padding: 5px; border-bottom: 1px solid #ddd;">${new Date(r.date).toLocaleDateString()}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd;">${r.id}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd;">${r.saleId}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd;">${r.action}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd; text-align: right;">${formatCurrency(r.totalRefundAmount)}</td>
        </tr>
    `).join('');

    const limitNote = limit && returns.length > limit 
        ? `<tr><td colspan="5" style="text-align:center; padding: 8px; color: #888; font-style: italic;">... showing recent ${limit} of ${returns.length} returns.</td></tr>` 
        : '';

    return `
        <h4 style="margin-top:0;">Returns Summary${limit ? ` (Recent ${limit})` : ''}</h4>
        <div style="margin-bottom: 15px; background: #fff8e1; padding: 10px; border-radius: 5px; color: #f57f17; font-size: 12px;">
            <strong>Total Refunded:</strong> ${formatCurrency(totalRefunded)}
        </div>
        <table style="width: 100%; border-collapse: collapse; font-size: 12px;">
            <thead>
                <tr style="background-color: #f0f0f0; text-align: left;">
                    <th style="padding: 5px;">Date</th>
                    <th style="padding: 5px;">Return ID</th>
                    <th style="padding: 5px;">Sale ID</th>
                    <th style="padding: 5px;">Action</th>
                    <th style="padding: 5px; text-align: right;">Amount</th>
                </tr>
            </thead>
            <tbody>
                ${rows}
                ${limitNote}
            </tbody>
        </table>
    `;
};

export const generatePurchaseOrderReportHtml = (purchaseOrders: PurchaseOrder[], limit?: number) => {
    const totalCost = purchaseOrders.reduce((sum, po) => sum + po.totalCost, 0);
    const sortedPOs = [...purchaseOrders].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const displayPOs = limit ? sortedPOs.slice(0, limit) : sortedPOs;

    let rows = displayPOs.map(po => `
        <tr>
            <td style="padding: 5px; border-bottom: 1px solid #ddd;">${new Date(po.date).toLocaleDateString()}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd;">${po.id}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd;">${po.supplierName}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd;">${po.status}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd; text-align: right;">${formatCurrency(po.totalCost)}</td>
        </tr>
    `).join('');

    const limitNote = limit && purchaseOrders.length > limit 
        ? `<tr><td colspan="5" style="text-align:center; padding: 8px; color: #888; font-style: italic;">... showing recent ${limit} of ${purchaseOrders.length} orders.</td></tr>` 
        : '';

    return `
        <h4 style="margin-top:0;">Purchase Orders Summary${limit ? ` (Recent ${limit})` : ''}</h4>
        <div style="margin-bottom: 15px; background: #e3f2fd; padding: 10px; border-radius: 5px; color: #1976d2; font-size: 12px;">
            <strong>Total Cost:</strong> ${formatCurrency(totalCost)} <span style="margin-left:15px;"><strong>Orders:</strong> ${purchaseOrders.length}</span>
        </div>
        <table style="width: 100%; border-collapse: collapse; font-size: 12px;">
            <thead>
                <tr style="background-color: #f0f0f0; text-align: left;">
                    <th style="padding: 5px;">Date</th>
                    <th style="padding: 5px;">PO #</th>
                    <th style="padding: 5px;">Supplier</th>
                    <th style="padding: 5px;">Status</th>
                    <th style="padding: 5px; text-align: right;">Total Cost</th>
                </tr>
            </thead>
            <tbody>
                ${rows}
                ${limitNote}
            </tbody>
        </table>
    `;
};

export const generateProfitReportHtml = (sales: Sale[], expenses: Expense[], returns: Return[], products: Product[]) => {
    // 1. Calculate Revenue (Net)
    const revenue = sales.reduce((acc, s) => acc + (getSaleEffectiveRevenue(s) - (s.refundedAmount || 0)), 0);

    // 2. Calculate COGS
    // Sales COGS
    const salesCOGS = sales.reduce((acc, sale) => {
        const ratio = getSaleEffectiveRatio(sale);
        return acc + sale.items.reduce((itemAcc, item) => {
            const product = products.find(p => p.id === item.productId);
            return itemAcc + ((product?.buyingPrice || 0) * item.quantity * ratio);
        }, 0);
    }, 0);

    // Returns COGS (Deduct from Sales COGS)
    const returnedCOGS = returns.reduce((acc, ret) => {
        if (ret.action === 'REFUND' || ret.action === 'EXCHANGE') {
            return acc + ret.items.reduce((itemAcc, item) => {
                const product = products.find(p => p.id === item.productId);
                return itemAcc + ((product?.buyingPrice || 0) * item.quantity);
            }, 0);
        }
        return acc;
    }, 0);

    const netCOGS = salesCOGS - returnedCOGS;
    const totalExpenses = expenses.reduce((acc, e) => acc + e.amount, 0);
    const grossProfit = revenue - netCOGS;
    const netProfit = grossProfit - totalExpenses;

    const color = netProfit >= 0 ? '#27ae60' : '#c0392b';

    return `
        <h4 style="margin-top:0;">Profit & Loss Statement</h4>
        <table style="width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 20px;">
            <tr style="border-bottom: 1px solid #eee;">
                <td style="padding: 8px;">Total Revenue</td>
                <td style="padding: 8px; text-align: right; font-weight: bold;">${formatCurrency(revenue)}</td>
            </tr>
            <tr style="border-bottom: 1px solid #eee;">
                <td style="padding: 8px;">Cost of Goods Sold (COGS)</td>
                <td style="padding: 8px; text-align: right; color: #7f8c8d;">-${formatCurrency(netCOGS)}</td>
            </tr>
            <tr style="border-bottom: 2px solid #ddd; background-color: #f9f9f9;">
                <td style="padding: 8px; font-weight: bold;">Gross Profit</td>
                <td style="padding: 8px; text-align: right; font-weight: bold;">${formatCurrency(grossProfit)}</td>
            </tr>
            <tr style="border-bottom: 1px solid #eee;">
                <td style="padding: 8px;">Operating Expenses</td>
                <td style="padding: 8px; text-align: right; color: #c0392b;">-${formatCurrency(totalExpenses)}</td>
            </tr>
            <tr style="background-color: ${color}15;">
                <td style="padding: 10px; font-weight: bold; font-size: 14px; color: ${color};">Net Profit</td>
                <td style="padding: 10px; text-align: right; font-weight: bold; font-size: 14px; color: ${color};">${formatCurrency(netProfit)}</td>
            </tr>
        </table>
    `;
};

export const generatePerformanceReportHtml = (sales: Sale[]) => {
    const cashierStats: Record<string, number> = {};
    const productStats: Record<string, number> = {};

    sales.forEach(sale => {
        // Cashier Revenue
        const net = sale.totalAmount - (sale.refundedAmount || 0);
        cashierStats[sale.cashierName] = (cashierStats[sale.cashierName] || 0) + net;

        // Product Qty
        sale.items.forEach(item => {
            productStats[item.productName] = (productStats[item.productName] || 0) + item.quantity;
        });
    });

    const topCashiers = Object.entries(cashierStats)
        .sort(([,a], [,b]) => b - a)
        .slice(0, 5)
        .map(([name, rev]) => `<tr><td style="padding:4px; border-bottom:1px solid #eee;">${name}</td><td style="padding:4px; border-bottom:1px solid #eee; text-align:right;">${formatCurrency(rev)}</td></tr>`)
        .join('');

    const topProducts = Object.entries(productStats)
        .sort(([,a], [,b]) => b - a)
        .slice(0, 5)
        .map(([name, qty]) => `<tr><td style="padding:4px; border-bottom:1px solid #eee;">${name}</td><td style="padding:4px; border-bottom:1px solid #eee; text-align:right;">${qty}</td></tr>`)
        .join('');

    return `
        <h4 style="margin-top:0;">Performance Highlights</h4>
        <div style="display: flex; gap: 15px;">
            <div style="flex: 1;">
                <h5 style="margin-bottom: 8px; border-bottom: 2px solid #007AFF; padding-bottom: 4px; font-size: 12px;">Top Cashiers (Rev)</h5>
                <table style="width: 100%; font-size: 11px;">${topCashiers}</table>
            </div>
            <div style="flex: 1;">
                <h5 style="margin-bottom: 8px; border-bottom: 2px solid #27ae60; padding-bottom: 4px; font-size: 12px;">Top Products (Qty)</h5>
                <table style="width: 100%; font-size: 11px;">${topProducts}</table>
            </div>
        </div>
    `;
};

export const generateStockReportHtml = (products: Product[], limit?: number) => {
    // Show all if limit not specified, or limit if specified (e.g. for Low Stock report)
    const displayProducts = limit ? products.slice(0, limit) : products;

    let rows = displayProducts.map(p => `
        <tr>
            <td style="padding: 5px; border-bottom: 1px solid #ddd;">${p.name}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd;">${p.sku}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd;">${p.stock}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd; text-align: right;">${formatCurrency(p.price)}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd; text-align: right;">${formatCurrency(p.stock * p.buyingPrice)}</td>
        </tr>
    `).join('');

    const limitNote = limit && products.length > limit 
    ? `<tr><td colspan="5" style="text-align:center; padding: 8px; color: #888; font-style: italic;">... showing ${limit} of ${products.length} products.</td></tr>` 
    : '';

    const totalValuation = products.reduce((acc, p) => acc + (p.stock * p.buyingPrice), 0);

    return `
        <h4 style="margin-top:0;">Inventory Valuation</h4>
        <div style="margin-bottom: 15px; font-size: 12px;"><strong>Total Inventory Value (Cost):</strong> ${formatCurrency(totalValuation)}</div>
        <table style="width: 100%; border-collapse: collapse; font-size: 11px;">
            <thead>
                <tr style="background-color: #f0f0f0; text-align: left;">
                    <th style="padding: 5px;">Product</th>
                    <th style="padding: 5px;">SKU</th>
                    <th style="padding: 5px;">Stock</th>
                    <th style="padding: 5px; text-align: right;">Price</th>
                    <th style="padding: 5px; text-align: right;">Value (Cost)</th>
                </tr>
            </thead>
            <tbody>
                ${rows}
                ${limitNote}
            </tbody>
        </table>
    `;
};

export const generateExpiryReportHtml = (products: Product[], daysThreshold: number = 30) => {
    const today = new Date();
    const expiring = products.filter(p => {
        if (!p.expiryDate) return false;
        const exp = new Date(p.expiryDate);
        const diffDays = Math.ceil((exp.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
        return diffDays <= daysThreshold;
    }).sort((a,b) => new Date(a.expiryDate!).getTime() - new Date(b.expiryDate!).getTime());

    if (expiring.length === 0) return "<p>No items found expiring within the selected range.</p>";

    // We can allow all here as usually expiry list is not massive, or cap at 50
    const displayExpiring = expiring.slice(0, 50);

    let rows = displayExpiring.map(p => {
        const daysLeft = Math.ceil((new Date(p.expiryDate!).getTime() - today.getTime()) / (1000 * 3600 * 24));
        const statusColor = daysLeft < 0 ? '#ffcccc' : daysLeft < 15 ? '#fff3cd' : 'transparent';
        
        return `
        <tr style="background-color: ${statusColor}">
            <td style="padding: 5px; border-bottom: 1px solid #ddd;">${p.name}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd;">${p.stock}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd;">${new Date(p.expiryDate!).toLocaleDateString()}</td>
            <td style="padding: 5px; border-bottom: 1px solid #ddd;">${daysLeft <= 0 ? 'EXPIRED' : daysLeft + ' days'}</td>
        </tr>
    `}).join('');

    const limitNote = expiring.length > 50 
    ? `<tr><td colspan="4" style="text-align:center; padding: 8px; color: #888; font-style: italic;">... and ${expiring.length - 50} more.</td></tr>` 
    : '';

    return `
        <h4 style="margin-top:0;">Expiry Alerts</h4>
        <p style="font-size:12px;">Items expiring within ${daysThreshold} days (or already expired):</p>
        <table style="width: 100%; border-collapse: collapse; font-size: 11px;">
            <thead>
                <tr style="background-color: #f0f0f0; text-align: left;">
                    <th style="padding: 5px;">Product</th>
                    <th style="padding: 5px;">Stock</th>
                    <th style="padding: 5px;">Expiry Date</th>
                    <th style="padding: 5px;">Status</th>
                </tr>
            </thead>
            <tbody>
                ${rows}
                ${limitNote}
            </tbody>
        </table>
    `;
};

export const generateWhatsAppContent = (
    type: EmailReportType,
    settings: SystemSettings,
    data: { 
        sales?: Sale[], 
        products?: Product[], 
        expenses?: Expense[], 
        returns?: Return[], 
        customers?: Customer[], 
        purchaseOrders?: PurchaseOrder[],
        startDate?: string, 
        endDate?: string 
    }
): string => {
    let message = `*${settings.storeName} - ${type} Report*\n`;
    const sDate = data.startDate || 'N/A';
    const eDate = data.endDate || 'N/A';
    message += `Period: ${sDate} to ${eDate}\n\n`;

    // Filter Logic using local strings
    const filterByDate = (item: any) => {
        if (!data.startDate || !data.endDate) return true;
        const d = getLocalDateString(new Date(item.date || item.timestamp));
        return d >= sDate && d <= eDate;
    };

    const filteredSales = (data.sales || []).filter(filterByDate).filter(s => s.status !== 'DEBT' && s.status !== 'PENDING');
    const filteredExpenses = (data.expenses || []).filter(filterByDate);
    const filteredReturns = (data.returns || []).filter(filterByDate);

    // Helpers
    const formatNum = (num: number) => num.toLocaleString();
    
    // Simple table generator for monospace block
    const buildTable = (headers: string[], rows: string[][], widths: number[]) => {
        const pad = (str: string, width: number) => {
            const s = String(str);
            return s.length > width ? s.substring(0, width-1) + '.' : s.padEnd(width);
        };
        let t = '```\n';
        t += headers.map((h, i) => pad(h, widths[i])).join(' ') + '\n';
        t += headers.map((_, i) => '-'.repeat(widths[i])).join(' ') + '\n';
        rows.forEach(r => {
            t += r.map((cell, i) => pad(cell, widths[i])).join(' ') + '\n';
        });
        t += '```';
        return t;
    };

    if (type === 'SALES' || type === 'ALL') {
        const revenue = filteredSales.reduce((acc, s) => acc + (s.totalAmount - (s.refundedAmount || 0)), 0);
        message += `*SALES SUMMARY*\n`;
        message += `Rev: ${formatCurrency(revenue)}\n`;
        message += `Txns: ${filteredSales.length}\n`;
        
        if (filteredSales.length > 0) {
            message += `\n*Details (Recent 10)*:\n`;
            // Sort Descending
            const recent = [...filteredSales].sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 10);
            const rows = recent.map(s => [
                s.date.substring(5, 10), // MM-DD
                s.id.substring(0, 4),
                formatNum(s.totalAmount - (s.refundedAmount||0))
            ]);
            message += buildTable(['Date', 'Ref', 'Amt'], rows, [5, 4, 8]);
        }
        message += `\n----------------\n`;
    }

    if (type === 'EXPENSES' || type === 'ALL') {
        const totalExp = filteredExpenses.reduce((acc, e) => acc + e.amount, 0);
        message += `*EXPENSES*\n`;
        message += `Total: ${formatCurrency(totalExp)}\n`;
        
        if (filteredExpenses.length > 0) {
            message += `\n*Details (Recent 10)*:\n`;
            const recent = [...filteredExpenses].sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 10);
            const rows = recent.map(e => [
                e.date.substring(5, 10),
                e.category.substring(0, 6),
                formatNum(e.amount)
            ]);
            message += buildTable(['Date', 'Cat', 'Amt'], rows, [5, 6, 8]);
        }
        message += `\n----------------\n`;
    }

    if (type === 'PURCHASE_ORDER' || type === 'ALL') {
        const pos = (data.purchaseOrders || []).filter(filterByDate);
        const totalCost = pos.reduce((sum, po) => sum + po.totalCost, 0);
        
        message += `*PURCHASE ORDERS*\n`;
        message += `Total: ${formatCurrency(totalCost)}\n`;
        message += `Count: ${pos.length}\n`;
        
        if (pos.length > 0) {
            message += `\n*Details (Recent 5)*:\n`;
            const recent = [...pos].sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 5);
            const rows = recent.map(po => [
                po.date.substring(5, 10),
                po.id.substring(0, 4),
                formatNum(po.totalCost)
            ]);
            message += buildTable(['Date', 'Ref', 'Cost'], rows, [5, 4, 8]);
        }
        message += `\n----------------\n`;
    }

    if (type === 'STOCK' || type === 'LOW_STOCK') {
        let targetProducts = data.products || [];
        if (type === 'LOW_STOCK') {
            targetProducts = targetProducts.filter(p => p.stock <= (p.lowStockThreshold || 10));
            message += `*LOW STOCK ALERT*\n`;
        } else {
            message += `*INVENTORY*\n`;
        }
        
        const totalVal = targetProducts.reduce((acc, p) => acc + (p.stock * p.buyingPrice), 0);
        message += `Total Value: ${formatCurrency(totalVal)}\n`;
        message += `Items: ${targetProducts.length}\n`;

        if (targetProducts.length > 0) {
            message += `\n*Top Items (by Value/Risk)*:\n`;
            // Sort by stock value desc or stock level asc for low stock?
            let sorted = [...targetProducts];
            if (type === 'LOW_STOCK') {
                sorted.sort((a,b) => a.stock - b.stock);
            } else {
                sorted.sort((a,b) => (b.stock * b.buyingPrice) - (a.stock * a.buyingPrice));
            }
            const display = sorted.slice(0, 15);
            
            const rows = display.map(p => [
                p.name.substring(0, 10),
                String(p.stock),
                formatNum(p.stock * p.buyingPrice)
            ]);
            message += buildTable(['Item', 'Qty', 'Val'], rows, [10, 4, 8]);
        }
        message += `\n----------------\n`;
    }

    if (type === 'PROFIT' || type === 'ALL') {
        const revenue = filteredSales.reduce((acc, s) => acc + (getSaleEffectiveRevenue(s) - (s.refundedAmount || 0)), 0);
        // COGS
        const salesCOGS = filteredSales.reduce((acc, sale) => {
            const ratio = getSaleEffectiveRatio(sale);
            return acc + sale.items.reduce((itemAcc, item) => {
                const product = (data.products || []).find(p => p.id === item.productId);
                return itemAcc + ((product?.buyingPrice || 0) * item.quantity * ratio);
            }, 0);
        }, 0);
        const expenseTotal = filteredExpenses.reduce((acc, e) => acc + e.amount, 0);
        const profit = revenue - salesCOGS - expenseTotal;

        message += `*FINANCIALS*\n`;
        message += `Revenue: ${formatCurrency(revenue)}\n`;
        message += `COGS: -${formatCurrency(salesCOGS)}\n`;
        message += `Expenses: -${formatCurrency(expenseTotal)}\n`;
        message += `*Net Profit: ${formatCurrency(profit)}*\n`;
        message += `----------------\n`;
    }
    
    if (type === 'BACKUP') {
        message += `A full system backup (JSON) has been generated and sent as an attachment.\n`;
        message += `Size: ${JSON.stringify(data).length} bytes\n`;
        message += `----------------\n`;
    }

    message += `\n_Generated by Nexus POS_`;
    return message;
};

interface WhatsAppResult {
    success: boolean;
    message: string;
}

// New Function for Direct WhatsApp Sending
export const sendWhatsAppMessage = async (settings: SystemSettings, to: string, message: string): Promise<WhatsAppResult> => {
    // 1. Check Config
    if (!settings.smsConfig?.enabled) {
        return { success: false, message: "WhatsApp Gateway is disabled in Settings." };
    }

    const { provider, apiKey, senderId } = settings.smsConfig;
    const cleanTo = to.replace(/\D/g, ''); // Remove non-digits

    try {
        let response;

        // 2. Implementation for Twilio (as an example of real logic)
        if (provider === 'Twilio') {
             // Expect apiKey format "SID:TOKEN" for Client-side usage (Not recommended for prod, but works for "direct" request)
             const parts = apiKey.split(':');
             if (parts.length !== 2) {
                 return { success: false, message: "Twilio API Key must be 'SID:AuthToken'." };
             }

             const [sid, token] = parts;
             const url = `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`;
             
             const formData = new URLSearchParams();
             // Twilio WhatsApp numbers usually need "whatsapp:" prefix
             formData.append('To', `whatsapp:+${cleanTo}`);
             formData.append('From', `whatsapp:${senderId}`); // e.g. +14155238886
             formData.append('Body', message);

             response = await fetch(url, {
                 method: 'POST',
                 headers: {
                     'Authorization': 'Basic ' + btoa(`${sid}:${token}`),
                     'Content-Type': 'application/x-www-form-urlencoded'
                 },
                 body: formData
             });
        } 
        else {
             return { success: false, message: `Provider '${provider}' requires a backend server.` };
        }

        if (response && response.ok) {
            const json = await response.json();
            return { success: true, message: `Queued. Status: ${json.status || 'Sent'}` };
        } else {
            const errText = await response?.text();
            console.error("Gateway Error:", errText);
            return { success: false, message: `Gateway Error: ${errText}` };
        }
    } catch (error) {
        console.error("WhatsApp Send Exception:", error);
        return { success: false, message: `Network Error: ${(error as Error).message}` };
    }
};

export const processEmailReport = async (
    type: EmailReportType,
    settings: SystemSettings,
    recipient: string,
    data: { 
        sales?: Sale[], 
        products?: Product[], 
        expenses?: Expense[], 
        returns?: Return[], 
        customers?: Customer[], 
        purchaseOrders?: PurchaseOrder[],
        startDate?: string, 
        endDate?: string,
        fullState?: any // Used for BACKUP
    }
): Promise<boolean> => {
    
    if (!settings.emailConfig || !settings.emailConfig.enabled) {
        console.warn("Email service is disabled in settings.");
        return false;
    }

    let subject = "";
    let content = "";
    let attachmentBase64 = undefined;
    let attachmentName = undefined;

    const sDate = data.startDate || '';
    const eDate = data.endDate || '';

    // Helper filter function using local date strings
    const filterByDate = (item: any) => {
        if (!sDate || !eDate) return true;
        const d = getLocalDateString(new Date(item.date || item.timestamp));
        return d >= sDate && d <= eDate;
    };

    const filteredSales = (data.sales || []).filter(filterByDate).filter(s => s.status !== 'DEBT' && s.status !== 'PENDING');
    const filteredExpenses = (data.expenses || []).filter(filterByDate);
    const filteredReturns = (data.returns || []).filter(filterByDate);
    const filteredPOs = (data.purchaseOrders || []).filter(filterByDate);

    // Set SAFE_LIMIT to undefined (no limit) to send all products/records in individual reports
    const SAFE_LIMIT = undefined;
    // Strict limit for ALL report sub-tables to fit everything within 50KB
    const SUMMARY_LIMIT = 5;

    switch (type) {
        case 'SALES':
            subject = `Sales Report: ${sDate} to ${eDate}`;
            content = generateSalesReportHtml(filteredSales, data.customers || [], SAFE_LIMIT);
            break;
        case 'PROFIT':
            subject = `Profit & Loss Report: ${sDate} to ${eDate}`;
            content = generateProfitReportHtml(filteredSales, filteredExpenses, filteredReturns, data.products || []);
            break;
        case 'EXPENSES':
            subject = `Expense Report: ${sDate} to ${eDate}`;
            content = generateExpensesReportHtml(filteredExpenses, SAFE_LIMIT);
            break;
        case 'RETURNS':
            subject = `Returns Report: ${sDate} to ${eDate}`;
            content = generateReturnsReportHtml(filteredReturns, SAFE_LIMIT);
            break;
        case 'PERFORMANCE':
            subject = `Performance Report: ${sDate} to ${eDate}`;
            content = generatePerformanceReportHtml(filteredSales);
            break;
        case 'STOCK':
            subject = `Current Stock Valuation - ${new Date().toLocaleDateString()}`;
            content = generateStockReportHtml(data.products || [], SAFE_LIMIT);
            break;
        case 'EXPIRY':
            subject = `Expiry Alert Report - ${new Date().toLocaleDateString()}`;
            content = generateExpiryReportHtml(data.products || []);
            break;
        case 'LOW_STOCK':
            const lowStock = (data.products || []).filter(p => p.stock <= (p.lowStockThreshold || 10));
            subject = `Low Stock Alert - ${new Date().toLocaleDateString()}`;
            content = generateStockReportHtml(lowStock, SAFE_LIMIT);
            break;
        case 'PURCHASE_ORDER':
            subject = `Purchase Orders Report: ${sDate} to ${eDate}`;
            content = generatePurchaseOrderReportHtml(filteredPOs, SAFE_LIMIT);
            break;
        case 'BACKUP':
            subject = `System Backup - ${new Date().toLocaleDateString()}`;
            content = `
                <div style="background-color: #f8f9fa; border-left: 4px solid #007AFF; padding: 15px; margin-bottom: 20px;">
                    <p style="margin: 0; font-weight: bold; color: #007AFF;">SYSTEM BACKUP GENERATED</p>
                    <p style="margin: 10px 0 0 0; font-size: 14px; color: #666;">This email contains a full snapshot of your system data for restoration purposes.</p>
                </div>
                <div style="font-size: 13px; line-height: 1.6; color: #333;">
                    <p>A JSON file containing your complete data (products, sales, customers, settings) has been prepared.</p>
                    <p>To restore this data, go to <strong>Settings > Data Management > Restore Data</strong> in your Nexus POS application and upload the attached file.</p>
                </div>
            `;
            // Encode state as base64 for attachment
            const jsonString = JSON.stringify(data.fullState || {}, null, 2);
            attachmentBase64 = btoa(unescape(encodeURIComponent(jsonString)));
            attachmentName = `nexus_backup_${new Date().toISOString().split('T')[0]}.json`;
            break;
        case 'ALL':
            subject = `Comprehensive Business Report: ${sDate} to ${eDate}`;
            content = `
                ${generateProfitReportHtml(filteredSales, filteredExpenses, filteredReturns, data.products || [])}
                <br/><hr/><br/>
                ${generatePerformanceReportHtml(filteredSales)}
                <br/><hr/><br/>
                ${generateSalesReportHtml(filteredSales, data.customers || [], SUMMARY_LIMIT)}
                <br/><hr/><br/>
                ${generateExpensesReportHtml(filteredExpenses, SUMMARY_LIMIT)}
                ${settings.businessType !== 'CAR_WASH' ? `<br/><hr/><br/>${generateReturnsReportHtml(filteredReturns, SUMMARY_LIMIT)}` : ''}
                ${settings.businessType !== 'CAR_WASH' ? `<br/><hr/><br/>${generatePurchaseOrderReportHtml(filteredPOs, SUMMARY_LIMIT)}` : ''}
                <br/><br/>
                <p style="text-align: center; color: #888; font-size: 11px;"><em>* Tables are summarized (top ${SUMMARY_LIMIT} recent items) to ensure delivery.</em></p>
            `;
            break;
    }

    const htmlBody = generateBaseHtml(settings.storeName, subject, content);
    const minifiedHtml = minifyHtml(htmlBody);

    // ROUTE TO PROVIDER
    if (settings.emailConfig.provider === 'EmailJS') {
        return await sendViaEmailJS(settings.emailConfig, recipient, subject, minifiedHtml, attachmentBase64, attachmentName);
    } else {
        // Fallback to Mock/Console
        return await sendEmailMock({
            config: settings.emailConfig,
            to: recipient,
            subject: subject,
            htmlBody: minifiedHtml,
            attachmentData: attachmentBase64,
            attachmentName: attachmentName
        });
    }
};

export const sendDirectCustomEmail = async (
    settings: SystemSettings,
    recipient: string,
    subject: string,
    message: string
): Promise<boolean> => {
    if (!settings.emailConfig || !settings.emailConfig.enabled) {
        console.warn("Email service is disabled in settings.");
        return false;
    }

    const formattedMessage = message.replace(/\n/g, '<br/>');
    const htmlBody = generateBaseHtml(settings.storeName, subject, formattedMessage);
    const minifiedHtml = minifyHtml(htmlBody);

    if (settings.emailConfig.provider === 'EmailJS') {
        return await sendViaEmailJS(settings.emailConfig, recipient, subject, minifiedHtml);
    } else {
        return await sendEmailMock({
            config: settings.emailConfig,
            to: recipient,
            subject: subject,
            htmlBody: minifiedHtml
        });
    }
};

export const exportReportToPDF = (
    type: EmailReportType,
    settings: SystemSettings,
    data: {
        sales?: Sale[],
        products?: Product[],
        expenses?: Expense[],
        returns?: Return[],
        customers?: Customer[],
        purchaseOrders?: PurchaseOrder[],
        startDate?: string,
        endDate?: string
    }
) => {
    const doc = new jsPDF();
    const isSw = settings.language === 'sw';
    
    // 1. Add Logo if exists
    if (settings.logoUrl) {
        try { doc.addImage(settings.logoUrl, 14, 10, 20, 20); } catch (e) { console.warn(e); }
    }
    
    // 2. Company Info Header
    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.text(settings.storeName || 'Nexus POS', 40, 18);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(settings.storeAddress || '', 40, 24);
    
    doc.setLineWidth(0.5);
    doc.line(14, 35, 196, 35);
    
    const sDate = data.startDate || '';
    const eDate = data.endDate || '';
    
    // Title
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    
    let reportTitle = '';
    switch (type) {
        case 'SALES':
            reportTitle = isSw ? 'Ripoti ya Mauzo (Sales Log)' : 'Sales Log Report';
            break;
        case 'PROFIT':
            reportTitle = isSw ? 'Taarifa ya Faida na Hasara (P&L)' : 'Profit & Loss Statement';
            break;
        case 'EXPENSES':
            reportTitle = isSw ? 'Taarifa ya Matumizi (Expenses)' : 'Expenses Summary Report';
            break;
        case 'RETURNS':
            reportTitle = isSw ? 'Taarifa ya Bidhaa Zilizoondolewa (Returns)' : 'Returns Summary Report';
            break;
        case 'PERFORMANCE':
            reportTitle = isSw ? 'Ripoti ya Utendaji (Performance)' : 'Performance Highlights Report';
            break;
        case 'STOCK':
            reportTitle = isSw ? 'Thamani ya Stoo (Stock Value)' : 'Inventory Valuation Report';
            break;
        case 'EXPIRY':
            reportTitle = isSw ? 'Tahadhari ya Bidhaa Zinazoisha Muda (Expiry Alerts)' : 'Expiry Alerts Report';
            break;
        case 'LOW_STOCK':
            reportTitle = isSw ? 'Tahadhari ya Stoo Ndogo (Low Stock)' : 'Low Stock Alert Report';
            break;
        case 'PURCHASE_ORDER':
            reportTitle = isSw ? 'Oda za Ununuzi (Purchase Orders)' : 'Purchase Orders Report';
            break;
        case 'ALL':
            reportTitle = isSw ? 'Ripoti Jumuishi ya Biashara' : 'Comprehensive Business Report';
            break;
        default:
            reportTitle = 'Nexus Report';
    }
    
    doc.text(reportTitle, 14, 45);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(`${isSw ? 'Muda' : 'Period'}: ${sDate} ${isSw ? 'hadi' : 'to'} ${eDate}`, 14, 51);
    
    const formatPrice = (amount: number) => {
        return new Intl.NumberFormat('en-TZ', { style: 'currency', currency: 'TZS', maximumFractionDigits: 0 }).format(amount);
    };

    const filterByDate = (item: any) => {
        if (!sDate || !eDate) return true;
        const d = getLocalDateString(new Date(item.date || item.timestamp));
        return d >= sDate && d <= eDate;
    };
    
    const filteredSales = (data.sales || []).filter(filterByDate).filter(s => s.status !== 'DEBT' && s.status !== 'PENDING');
    const filteredExpenses = (data.expenses || []).filter(filterByDate);
    const filteredReturns = (data.returns || []).filter(filterByDate);
    const filteredPOs = (data.purchaseOrders || []).filter(filterByDate);
    
    let currentY = 55;
    
    if (type === 'SALES') {
        const tableData = filteredSales.map(s => {
            const customer = (data.customers || []).find(c => c.id === s.customerId)?.name || (isSw ? 'Mteja wa Kawaida' : 'Guest');
            const itemsStr = s.items.map(i => `${i.quantity}x ${i.productName}`).join(', ');
            const netAmount = s.totalAmount - (s.refundedAmount || 0);
            return [
                new Date(s.date).toLocaleDateString(),
                s.id,
                s.status === 'PENDING' ? 'PENDING' : 'PAID',
                s.cashierName,
                customer,
                itemsStr || (isSw ? '(Imerudishwa)' : '(Fully Returned)'),
                formatPrice(netAmount)
            ];
        });
        
        autoTable(doc, {
            head: [[
                isSw ? 'Tarehe' : 'Date', 
                isSw ? 'Stakabadhi' : 'Receipt', 
                isSw ? 'Hali' : 'Status', 
                isSw ? 'Muuza' : 'Cashier', 
                isSw ? 'Mteja' : 'Customer', 
                isSw ? 'Bidhaa' : 'Items', 
                isSw ? 'Kiasi Net' : 'Net Total'
            ]],
            body: tableData,
            startY: currentY,
            theme: 'striped',
            headStyles: { fillColor: [0, 122, 255] }
        });
        
        const finalY = (doc as any).lastAutoTable.finalY + 10;
        const totalRevenue = filteredSales.reduce((sum, s) => sum + (s.totalAmount - (s.refundedAmount || 0)), 0);
        doc.setFont('helvetica', 'bold');
        doc.text(`${isSw ? 'Jumla ya Mapato Net' : 'Total Net Revenue'}: ${formatPrice(totalRevenue)}`, 14, finalY);
        
    } else if (type === 'EXPENSES') {
        const tableData = filteredExpenses.map(e => [
            new Date(e.date).toLocaleDateString(),
            e.description,
            e.category,
            formatPrice(e.amount)
        ]);
        
        autoTable(doc, {
            head: [[
                isSw ? 'Tarehe' : 'Date', 
                isSw ? 'Maelezo' : 'Description', 
                isSw ? 'Kundi' : 'Category', 
                isSw ? 'Kiasi' : 'Amount'
            ]],
            body: tableData,
            startY: currentY,
            theme: 'striped',
            headStyles: { fillColor: [244, 67, 54] }
        });
        
        const finalY = (doc as any).lastAutoTable.finalY + 10;
        const totalExpensesValue = filteredExpenses.reduce((sum, e) => sum + e.amount, 0);
        doc.setFont('helvetica', 'bold');
        doc.text(`${isSw ? 'Jumla ya Matumizi' : 'Total Expenses'}: ${formatPrice(totalExpensesValue)}`, 14, finalY);
        
    } else if (type === 'RETURNS') {
        const tableData = filteredReturns.map(r => [
            new Date(r.date).toLocaleDateString(),
            r.id,
            r.saleId,
            r.action,
            formatPrice(r.totalRefundAmount)
        ]);
        
        autoTable(doc, {
            head: [[
                isSw ? 'Tarehe' : 'Date', 
                isSw ? 'Namba ya Kurudisha' : 'Return ID', 
                isSw ? 'Namba ya Risiti' : 'Sale ID', 
                isSw ? 'Kitendo' : 'Action', 
                isSw ? 'Kiasi cha Kurejesha' : 'Refund Amount'
            ]],
            body: tableData,
            startY: currentY,
            theme: 'striped',
            headStyles: { fillColor: [255, 152, 0] }
        });
        
        const finalY = (doc as any).lastAutoTable.finalY + 10;
        const totalRefunded = filteredReturns.reduce((sum, r) => sum + r.totalRefundAmount, 0);
        doc.setFont('helvetica', 'bold');
        doc.text(`${isSw ? 'Jumla ya Marejesho' : 'Total Refunded'}: ${formatPrice(totalRefunded)}`, 14, finalY);
        
    } else if (type === 'PURCHASE_ORDER') {
        const tableData = filteredPOs.map(po => [
            new Date(po.date).toLocaleDateString(),
            po.id,
            po.supplierName,
            po.status,
            formatPrice(po.totalCost)
        ]);
        
        autoTable(doc, {
            head: [[
                isSw ? 'Tarehe' : 'Date', 
                isSw ? 'Namba ya Oda' : 'PO #', 
                isSw ? 'Muuzaji' : 'Supplier', 
                isSw ? 'Hali' : 'Status', 
                isSw ? 'Gharama Jumla' : 'Total Cost'
            ]],
            body: tableData,
            startY: currentY,
            theme: 'striped',
            headStyles: { fillColor: [63, 81, 181] }
        });
        
        const finalY = (doc as any).lastAutoTable.finalY + 10;
        const totalPOCost = filteredPOs.reduce((sum, po) => sum + po.totalCost, 0);
        doc.setFont('helvetica', 'bold');
        doc.text(`${isSw ? 'Jumla ya Gharama' : 'Total Cost'}: ${formatPrice(totalPOCost)}`, 14, finalY);
        
    } else if (type === 'STOCK' || type === 'LOW_STOCK') {
        let targetProducts = data.products || [];
        if (type === 'LOW_STOCK') {
            targetProducts = targetProducts.filter(p => p.stock <= (p.lowStockThreshold || 10));
        }
        
        const tableData = targetProducts.map(p => [
            p.name,
            p.sku || 'N/A',
            p.stock.toString(),
            formatPrice(p.price),
            formatPrice(p.stock * p.buyingPrice)
        ]);
        
        autoTable(doc, {
            head: [[
                isSw ? 'Bidhaa' : 'Product', 
                'SKU', 
                isSw ? 'Stoo' : 'Stock', 
                isSw ? 'Bei ya Kuuza' : 'Selling Price', 
                isSw ? 'Thamani (Gharama)' : 'Value (Cost)'
            ]],
            body: tableData,
            startY: currentY,
            theme: 'striped',
            headStyles: { fillColor: [0, 150, 136] }
        });
        
        const finalY = (doc as any).lastAutoTable.finalY + 10;
        const totalValuation = targetProducts.reduce((acc, p) => acc + (p.stock * p.buyingPrice), 0);
        doc.setFont('helvetica', 'bold');
        doc.text(`${isSw ? 'Jumla ya Thamani ya Stoo (Kununua)' : 'Total Inventory Value (Cost)'}: ${formatPrice(totalValuation)}`, 14, finalY);
        
    } else if (type === 'EXPIRY') {
        const today = new Date();
        const expiring = (data.products || []).filter(p => {
            if (!p.expiryDate) return false;
            const exp = new Date(p.expiryDate);
            const diffDays = Math.ceil((exp.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
            return diffDays <= 30;
        }).sort((a,b) => new Date(a.expiryDate!).getTime() - new Date(b.expiryDate!).getTime());
        
        const tableData = expiring.map(p => {
            const daysLeft = Math.ceil((new Date(p.expiryDate!).getTime() - today.getTime()) / (1000 * 3600 * 24));
            return [
                p.name,
                p.stock.toString(),
                new Date(p.expiryDate!).toLocaleDateString(),
                daysLeft <= 0 ? (isSw ? 'IMEKWENDA MUDA' : 'EXPIRED') : `${daysLeft} ${isSw ? 'Siku zilizobaki' : 'Days left'}`
            ];
        });
        
        autoTable(doc, {
            head: [[
                isSw ? 'Bidhaa' : 'Product', 
                isSw ? 'Stoo' : 'Stock', 
                isSw ? 'Mwisho wa Matumizi' : 'Expiry Date', 
                isSw ? 'Hali' : 'Status'
            ]],
            body: tableData,
            startY: currentY,
            theme: 'striped',
            headStyles: { fillColor: [255, 193, 7] }
        });
        
    } else if (type === 'PERFORMANCE') {
        const cashierStats: Record<string, number> = {};
        const productStats: Record<string, number> = {};

        filteredSales.forEach(sale => {
            const net = sale.totalAmount - (sale.refundedAmount || 0);
            cashierStats[sale.cashierName] = (cashierStats[sale.cashierName] || 0) + net;

            sale.items.forEach(item => {
                productStats[item.productName] = (productStats[item.productName] || 0) + item.quantity;
            });
        });

        const topCashiers = Object.entries(cashierStats)
            .sort(([,a], [,b]) => b - a)
            .slice(0, 10);

        const topProducts = Object.entries(productStats)
            .sort(([,a], [,b]) => b - a)
            .slice(0, 10);
            
        doc.setFontSize(12);
        doc.setFont('helvetica', 'bold');
        doc.text(isSw ? 'Wafanyakazi Bora (Mauzo)' : 'Top Cashiers (by Revenue)', 14, currentY);
        
        const cashierData = topCashiers.map(([name, rev]) => [name, formatPrice(rev)]);
        autoTable(doc, {
            head: [[isSw ? 'Jina la Muuzaji' : 'Cashier Name', isSw ? 'Jumla ya Mauzo' : 'Total Revenue']],
            body: cashierData,
            startY: currentY + 4,
            theme: 'striped',
            headStyles: { fillColor: [76, 175, 80] }
        });
        
        const productsY = (doc as any).lastAutoTable.finalY + 12;
        doc.text(isSw ? 'Bidhaa Zinazouza Sana (Kiasi)' : 'Top Selling Products (by Quantity)', 14, productsY);
        
        const productData = topProducts.map(([name, qty]) => [name, qty.toString()]);
        autoTable(doc, {
            head: [[isSw ? 'Jina la Bidhaa' : 'Product Name', isSw ? 'Idadi Zilizouzwa' : 'Quantity Sold']],
            body: productData,
            startY: productsY + 4,
            theme: 'striped',
            headStyles: { fillColor: [156, 39, 176] }
        });
        
    } else if (type === 'PROFIT') {
        const revenue = filteredSales.reduce((acc, s) => acc + (getSaleEffectiveRevenue(s) - (s.refundedAmount || 0)), 0);
        const salesCOGS = filteredSales.reduce((acc, sale) => {
            const ratio = getSaleEffectiveRatio(sale);
            return acc + sale.items.reduce((itemAcc, item) => {
                const product = (data.products || []).find(p => p.id === item.productId);
                return itemAcc + ((product?.buyingPrice || 0) * item.quantity * ratio);
            }, 0);
        }, 0);

        const returnedCOGS = filteredReturns.reduce((acc, ret) => {
            if (ret.action === 'REFUND' || ret.action === 'EXCHANGE') {
                return acc + ret.items.reduce((itemAcc, item) => {
                    const product = (data.products || []).find(p => p.id === item.productId);
                    return itemAcc + ((product?.buyingPrice || 0) * item.quantity);
                }, 0);
            }
            return acc;
        }, 0);

        const netCOGS = salesCOGS - returnedCOGS;
        const totalExpenses = filteredExpenses.reduce((acc, e) => acc + e.amount, 0);
        const grossProfit = revenue - netCOGS;
        const netProfit = grossProfit - totalExpenses;
        
        const pLData = [
            [isSw ? 'Jumla ya Mapato' : 'Total Revenue', formatPrice(revenue)],
            [isSw ? 'Gharama za Bidhaa Zilizouzwa (COGS)' : 'Cost of Goods Sold (COGS)', `-${formatPrice(netCOGS)}`],
            [isSw ? 'Faida Ghafi (Gross Profit)' : 'Gross Profit', formatPrice(grossProfit)],
            [isSw ? 'Matumizi ya Uendeshaji' : 'Operating Expenses', `-${formatPrice(totalExpenses)}`],
            [isSw ? 'Faida Safi (Net Profit)' : 'Net Profit', formatPrice(netProfit)]
        ];
        
        autoTable(doc, {
            head: [[isSw ? 'Kipengele la Hesabu' : 'Financial Line Item', isSw ? 'Kiasi (TZS)' : 'Amount (TZS)']],
            body: pLData,
            startY: currentY,
            theme: 'grid',
            headStyles: { fillColor: [46, 125, 50] },
            didParseCell: (cellData) => {
                if (cellData.row.index === 4) {
                    cellData.cell.styles.fontStyle = 'bold';
                    if (netProfit >= 0) {
                        cellData.cell.styles.textColor = [46, 125, 50];
                    } else {
                        cellData.cell.styles.textColor = [198, 40, 40];
                    }
                }
            }
        });
        
    } else if (type === 'ALL') {
        doc.setFontSize(12);
        doc.setFont('helvetica', 'bold');
        doc.text(isSw ? 'Muhtasari wa Thamani ya Fedha' : 'Financial Statement Summary', 14, currentY);
        
        const revenue = filteredSales.reduce((acc, s) => acc + (getSaleEffectiveRevenue(s) - (s.refundedAmount || 0)), 0);
        const salesCOGS = filteredSales.reduce((acc, sale) => {
            const ratio = getSaleEffectiveRatio(sale);
            return acc + sale.items.reduce((itemAcc, item) => {
                const product = (data.products || []).find(p => p.id === item.productId);
                return itemAcc + ((product?.buyingPrice || 0) * item.quantity * ratio);
            }, 0);
        }, 0);
        const netCOGS = salesCOGS;
        const totalExpenses = filteredExpenses.reduce((acc, e) => acc + e.amount, 0);
        const grossProfit = revenue - netCOGS;
        const netProfit = grossProfit - totalExpenses;
        
        const pLData = [
            [isSw ? 'Jumla ya Mapato' : 'Total Revenue', formatPrice(revenue)],
            [isSw ? 'Gharama za Bidhaa (COGS)' : 'COGS', `-${formatPrice(netCOGS)}`],
            [isSw ? 'Matumizi' : 'Operating Expenses', `-${formatPrice(totalExpenses)}`],
            [isSw ? 'Faida Safi' : 'Net Profit', formatPrice(netProfit)]
        ];
        
        autoTable(doc, {
            body: pLData,
            startY: currentY + 4,
            theme: 'grid',
            styles: { fontSize: 9 }
        });
        
        let salesY = (doc as any).lastAutoTable.finalY + 10;
        doc.text(isSw ? 'Mauzo ya Hivi Karibuni' : 'Recent Sales Log', 14, salesY);
        const salesData = filteredSales.slice(0, 10).map(s => {
            const customer = (data.customers || []).find(c => c.id === s.customerId)?.name || 'Guest';
            return [
                new Date(s.date).toLocaleDateString(),
                s.id,
                customer,
                formatPrice(s.totalAmount - (s.refundedAmount || 0))
            ];
        });
        autoTable(doc, {
            head: [[isSw ? 'Tarehe' : 'Date', 'ID', isSw ? 'Mteja' : 'Customer', isSw ? 'Kiasi' : 'Amount']],
            body: salesData,
            startY: salesY + 4,
            theme: 'striped',
            headStyles: { fillColor: [33, 150, 243] },
            styles: { fontSize: 8 }
        });
        
        let expensesY = (doc as any).lastAutoTable.finalY + 10;
        doc.text(isSw ? 'Matumizi ya Hivi Karibuni' : 'Recent Expenses Logs', 14, expensesY);
        const expensesData = filteredExpenses.slice(0, 5).map(e => [
            new Date(e.date).toLocaleDateString(),
            e.description,
            formatPrice(e.amount)
        ]);
        autoTable(doc, {
            head: [[isSw ? 'Tarehe' : 'Date', isSw ? 'Maelezo' : 'Description', isSw ? 'Kiasi' : 'Amount']],
            body: expensesData,
            startY: expensesY + 4,
            theme: 'striped',
            headStyles: { fillColor: [244, 67, 54] },
            styles: { fontSize: 8 }
        });
    }
    
    doc.save(`${type.toLowerCase()}_report_${sDate}_to_${eDate}.pdf`);
    return doc;
};

