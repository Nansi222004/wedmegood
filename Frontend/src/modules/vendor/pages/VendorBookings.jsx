import { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import Icon from '../../../components/ui/Icon';
import { useVendorState } from '../useVendorState';
import { vendorApi } from '../vendorApi';
import { CustomerReportForm } from '../components/CustomerConduct';
import { FilterButton, RangeSelect, SearchBox, StatCard } from '../enquiries/controls';
import { CancelBookingSheet, CustomerId, RequirementDetails } from '../enquiries/sheets';
import { BOOKING_VIEWS, STAT_VIEWS, balanceOf, bookingView, daysFromToday, fmtDate, inBookingView, inRange, inr } from '../enquiries/helpers';

const BookingToast = ({ text }) => (
  <div role="status" className="fixed top-20 left-1/2 -translate-x-1/2 z-[200] max-w-[90vw] px-4 py-2.5 rounded-xl bg-slate-900 text-white text-[12.5px] shadow-xl">{text}</div>
);

/** One booking in the list: date, ID, event, venue, state and amount */
const BookingRow = ({ booking: b, onOpen }) => {
  const view = bookingView(b);
  const label = { today: "Today's Work", upcoming: 'Upcoming', completed: b.status === 'Completed' ? 'Completed' : 'Mark completed', cancelled: 'Cancelled', advance: 'Advance pending' }[view];
  const balance = balanceOf(b);
  const d = new Date(b.eventDate);
  return (
    <button type="button" onClick={onOpen} className="w-full text-left bg-white rounded-2xl border border-slate-200 shadow-sm p-3 flex items-center gap-3 cursor-pointer active:scale-[0.99] transition-transform">
      <span className="shrink-0 w-12 rounded-xl text-white text-center py-1.5" style={{ background: BOOKING_VIEWS[view]?.color }}>
        <span className="block text-[11px] leading-tight">{d.toLocaleDateString('en-IN', { month: 'short' })}</span>
        <span className="block text-[19px] font-semibold leading-tight">{d.getDate()}</span>
        <span className="block text-[11px] leading-tight">{d.toLocaleDateString('en-IN', { weekday: 'short' })}</span>
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-[11.5px] text-slate-600">{b.customerId || 'Not confirmed yet'}</span>
        <span className="block text-[14px] font-semibold text-slate-900 leading-snug">{b.eventType || 'Event'}: {b.customerName}</span>
        <span className="block text-[12px] text-slate-600 truncate">{b.location}</span>
        {view === 'cancelled' && b.cancellationReason && <span className="block text-[12px] text-rose-800">Reason: {b.cancellationReason}</span>}
        {view === 'completed' && balance > 0 && <span className="block text-[12px] font-semibold text-rose-700">Payment pending: {inr(balance)}</span>}
      </span>
      <span className="shrink-0 text-right">
        <span className="inline-block rounded-lg px-2 py-0.5 text-[11px] font-semibold border" style={{ color: BOOKING_VIEWS[view]?.color, borderColor: 'currentColor' }}>{label}</span>
        <span className="block text-[13.5px] font-semibold text-slate-900 mt-1">{inr(b.totalPrice)}</span>
      </span>
      <Icon name="chevronRight" size="sm" className="shrink-0 text-[#8E0F43]" />
    </button>
  );
};

const VendorBookings = () => {
  const { refreshData } = useVendorState();
  const [params, setParams] = useSearchParams();
  const view = BOOKING_VIEWS[params.get('view')] ? params.get('view') : 'total';
  const setView = (v) => setParams(v === 'total' ? {} : { view: v });
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [sort, setSort] = useState('near');
  const [range, setRange] = useState('all');
  const [unpaidOnly, setUnpaidOnly] = useState(false);
  const [purchases, setPurchases] = useState([]);
  const [cancelling, setCancelling] = useState(null);
  const paymentRef = useRef(null);
  // The open booking lives in the address, so links from enquiries and the calendar can open it
  const openId = params.get('booking');
  const selectedBooking = useMemo(() => bookings.find(b => b._id === openId) || null, [bookings, openId]);
  const openBooking = (b) => setParams(view === 'total' ? { booking: b._id } : { view, booking: b._id });
  const closeBooking = () => setView(view);
  const [behaviourBooking, setBehaviourBooking] = useState(null);
  const [toast, setToast] = useState(null);
  // Payments are made outside the app; the vendor records them on the booking
  const [paymentForm, setPaymentForm] = useState({ amount: '', mode: 'Cash', paidOn: new Date().toISOString().split('T')[0], note: '' });
  const [finalAmountInput, setFinalAmountInput] = useState('');
  const [isEditingAmount, setIsEditingAmount] = useState(false);
  const [savingPayment, setSavingPayment] = useState(false);
  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const handleDownloadInvoice = (booking) => {
    const totalAmount = Number(booking.packageTotal ?? booking.totalPrice ?? booking.totalAmount ?? 0);
    const paidAmount = Number(booking.paidAmount ?? 0);
    const totalRefunded = Number(booking.totalRefunded ?? 0);
    const outstanding = Number(booking.outstandingBalance ?? Math.max(0, totalAmount - paidAmount));

    const d = booking.eventDate ? new Date(booking.eventDate) : null;
    const fullDateStr = d ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : 'Date Pending';
    const invoiceNo = `INV-${booking._id ? booking._id.slice(-6).toUpperCase() : 'XXXX'}`;
    const today = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
    const vendorBrand = booking.vendorId?.businessName || 'Wedding Vendor';
    const venue = booking.location || 'Venue pending';
    const customer = booking.customerName || 'Customer';
    const contact = booking.customerPhone || 'Not available';
    const guests = booking.guestCount ? `${booking.guestCount} Guests` : 'Not specified';
    const servicesStr = booking.services && booking.services.length > 0 ? booking.services.join(', ') : 'Wedding Services';

    // Build real payment transaction rows
    const paymentsList = Array.isArray(booking.payments) && booking.payments.length > 0
      ? booking.payments.filter(p => p.status === 'Completed' || p.status === 'Paid' || p.status === 'PartiallyRefunded')
      : [];

    // Payments received outside the app, recorded by the vendor
    const entryRowsHtml = (booking.paymentEntries || []).map((e) => `
        <tr>
          <td>${e.mode || 'Payment'} received${e.paidOn ? ` on ${new Date(e.paidOn).toLocaleDateString('en-IN')}` : ''}${e.note ? ` — ${e.note}` : ''}</td>
          <td><span class="status-paid">Received</span></td>
          <td class="amount">₹${Number(e.amount || 0).toLocaleString('en-IN')}</td>
        </tr>
      `).join('');

    let paymentsRowsHtml = '';
    if (paymentsList.length > 0 || entryRowsHtml) {
      paymentsRowsHtml = paymentsList.map((p, idx) => `
        <tr>
          <td>Payment #${idx + 1} (${p.paymentMethod || 'Razorpay'}) — Ref: ${p.razorpayPaymentId || p.transactionId || 'Verified'}</td>
          <td><span class="status-paid">${p.status === 'PartiallyRefunded' ? 'Partial Refund' : 'Paid & Verified'}</span></td>
          <td class="amount">₹${Number(p.amount || 0).toLocaleString('en-IN')}</td>
        </tr>
      `).join('') + entryRowsHtml;
    } else if (paidAmount > 0) {
      paymentsRowsHtml = `
        <tr>
          <td>Verified Online Payments</td>
          <td><span class="status-paid">Paid & Verified</span></td>
          <td class="amount">₹${Number(paidAmount).toLocaleString('en-IN')}</td>
        </tr>
      `;
    } else {
      paymentsRowsHtml = `
        <tr>
          <td>Verified Payments Recorded</td>
          <td><span class="status-pending">Unpaid</span></td>
          <td class="amount">₹0</td>
        </tr>
      `;
    }

    if (totalRefunded > 0) {
      paymentsRowsHtml += `
        <tr style="background: #fff1f2;">
          <td>Refunds & Reversals Processed</td>
          <td><span style="color: #e11d48; font-weight: bold; font-size: 10px;">Refunded</span></td>
          <td class="amount" style="color: #e11d48;">- ₹${totalRefunded.toLocaleString('en-IN')}</td>
        </tr>
      `;
    }

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <title>Invoice – ${customer}</title>
  <style>
    body { font-family: Arial, Helvetica, sans-serif; margin: 0; padding: 32px; color: #1e293b; background: #fff; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #6D3BFF; padding-bottom: 16px; margin-bottom: 24px; }
    .brand { font-size: 22px; font-weight: 900; color: #6D3BFF; letter-spacing: -0.5px; }
    .brand-sub { font-size: 11px; color: #94a3b8; font-weight: 600; margin-top: 2px; }
    .inv-info { text-align: right; }
    .inv-info p { margin: 2px 0; font-size: 12px; color: #64748b; }
    .inv-info .inv-no { font-size: 15px; font-weight: 800; color: #1e293b; }
    .section-title { font-size: 10px; font-weight: 800; color: #6D3BFF; letter-spacing: 1.5px; text-transform: uppercase; margin-bottom: 8px; }
    .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 24px; margin-bottom: 24px; }
    .info-row { display: flex; flex-direction: column; padding: 4px 0; }
    .info-label { font-size: 9px; font-weight: 700; color: #94a3b8; text-transform: uppercase; letter-spacing: 1px; }
    .info-val { font-size: 13px; font-weight: 700; color: #1e293b; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; margin: 16px 0; }
    th { background: #f8fafc; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px; color: #64748b; padding: 10px 14px; text-align: left; }
    td { padding: 10px 14px; font-size: 13px; border-bottom: 1px solid #f1f5f9; }
    .amount { font-weight: 800; text-align: right; }
    .status-paid { color: #16a34a; font-weight: 800; font-size: 10px; text-transform: uppercase; }
    .status-due { color: #d97706; font-weight: 800; font-size: 10px; text-transform: uppercase; }
    .status-pending { color: #94a3b8; font-weight: 800; font-size: 10px; text-transform: uppercase; }
    .outstanding-row { background: #fff1f2; }
    .outstanding-row td { color: #e11d48; font-weight: 800; }
    .settlement-row { background: #f8fafc; font-size: 12px; color: #475569; }
    .footer { margin-top: 32px; border-top: 1px solid #e2e8f0; padding-top: 16px; font-size: 11px; color: #94a3b8; text-align: center; }
    .badge { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px; background: #ede9fe; color: #6D3BFF; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">${vendorBrand}</div>
      <div class="brand-sub">Vendor Portal · Wedding & Event Services</div>
    </div>
    <div class="inv-info">
      <p class="inv-no">${invoiceNo}</p>
      <p>Date: ${today}</p>
      <p>Event: ${fullDateStr}</p>
    </div>
  </div>
  <p class="section-title">Booking Details</p>
  <div class="info-grid">
    <div class="info-row"><span class="info-label">Customer</span><span class="info-val">${customer}</span></div>
    <div class="info-row"><span class="info-label">Contact</span><span class="info-val">${contact}</span></div>
    <div class="info-row"><span class="info-label">Venue</span><span class="info-val">${venue}</span></div>
    <div class="info-row"><span class="info-label">Event Date</span><span class="info-val">${fullDateStr}</span></div>
    <div class="info-row"><span class="info-label">Guests</span><span class="info-val">${guests}</span></div>
    <div class="info-row"><span class="info-label">Services</span><span class="info-val">${servicesStr}</span></div>
  </div>
  <p class="section-title">Financial Summary & Payment Ledger</p>
  <table>
    <thead><tr><th>Description</th><th>Status</th><th class="amount">Amount</th></tr></thead>
    <tbody>
      <tr><td><strong>Finalised Amount</strong></td><td><span class="badge">${booking.status || 'Confirmed'}</span></td><td class="amount">₹${totalAmount.toLocaleString('en-IN')}</td></tr>
      ${paymentsRowsHtml}
      <tr class="outstanding-row"><td><strong>Outstanding Customer Balance</strong></td><td>${outstanding === 0 ? '<span class="status-paid">Fully Settled</span>' : '<span class="status-due">Due</span>'}</td><td class="amount">₹${outstanding.toLocaleString('en-IN')}</td></tr>
    </tbody>
  </table>
  <div class="footer">Thank you for choosing ${vendorBrand} · Official System Generated Invoice</div>
</body>
</html>`;
    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Invoice_${customer.replace(/\s+/g, '_')}_${invoiceNo}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Official invoice downloaded successfully!');
  };

  const handleSendReminder = (booking) => {
    if (booking.status === 'Cancelled') {
      showToast('Cannot send payment reminder for a cancelled booking.');
      return;
    }

    if (booking.paymentStatus === 'Refunded') {
      showToast('This booking has been refunded. No payment reminder can be sent.');
      return;
    }

    if (booking.hasDiscrepancy) {
      showToast('Booking financial records have an audit discrepancy. Reminder blocked until reconciled.');
      return;
    }

    const totalAmount = Number(booking.packageTotal ?? booking.totalPrice ?? booking.totalAmount ?? 0);
    const paidAmount = Number(booking.paidAmount ?? 0);
    const outstanding = booking.outstandingBalance !== undefined && booking.outstandingBalance !== null
      ? Number(booking.outstandingBalance)
      : Math.max(0, totalAmount - paidAmount);

    const rawPhone = booking.customerPhone || '';
    const phone = rawPhone.replace(/[^0-9]/g, '');

    if (!phone || phone.length < 10) {
      showToast('Customer contact number is unavailable for this booking.');
      return;
    }

    const d = booking.eventDate ? new Date(booking.eventDate) : null;
    const fullDateStr = d ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : 'your scheduled date';
    const customer = booking.customerName || 'there';
    const vendorBrand = booking.vendorId?.businessName || 'Wedding Vendor';
    const venue = booking.location || 'your venue';

    let messageText = '';
    if (outstanding === 0) {
      messageText = `Hello ${customer} 🙏\n\nGreetings from *${vendorBrand}* regarding your upcoming wedding booking.\n\n📅 *Event Date:* ${fullDateStr}\n📍 *Venue:* ${venue}\n\n✨ *Status:* Booking is 100% Confirmed and Fully Paid (₹${totalAmount.toLocaleString('en-IN')}).\n\nWe look forward to creating wonderful memories for your special day! Feel free to reach out if you have any questions.\n\nThank you! 🌸`;
    } else {
      messageText = `Hello ${customer} 🙏\n\nThis is a gentle reminder from *${vendorBrand}* regarding your upcoming wedding booking.\n\n📅 *Event Date:* ${fullDateStr}\n📍 *Venue:* ${venue}\n\n💰 *Total Agreed Package:* ₹${totalAmount.toLocaleString('en-IN')}\n✅ *Verified Paid to Date:* ₹${paidAmount.toLocaleString('en-IN')}\n⏳ *Outstanding Balance Due:* ₹${outstanding.toLocaleString('en-IN')}\n\nKindly ensure the remaining balance is cleared before the event. Feel free to contact us for any queries.\n\nThank you! 🌸`;
    }

    const msg = encodeURIComponent(messageText);
    window.open(`https://wa.me/${phone.startsWith('91') ? phone : '91' + phone}?text=${msg}`, '_blank', 'noopener,noreferrer');
    showToast('WhatsApp reminder opened!');
  };

  const fetchBookings = async () => {
    try {
      setLoading(true);
      const token = localStorage.getItem('vendorToken');
      const res = await vendorApi.getBookings(token);
      if (res.success) {
        setBookings(res.data);
      }
    } catch (err) {
      console.error('Failed to fetch bookings:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBookings();
    vendorApi.getPendingPurchases(localStorage.getItem('vendorToken')).then(r => { if (r.success) setPurchases(r.data); }).catch(() => {});
  }, []);

  // Opening another booking resets the amount editor
  useEffect(() => {
    setIsEditingAmount(false);
  }, [selectedBooking?._id]);

  useEffect(() => {
    if (selectedBooking) {
      document.body.style.overflow = 'hidden';
      document.body.classList.add('details-portal-open');
    } else {
      document.body.style.overflow = '';
      document.body.classList.remove('details-portal-open');
    }
    return () => {
      document.body.style.overflow = '';
      document.body.classList.remove('details-portal-open');
    };
  }, [selectedBooking]);

  const handleStatusUpdate = async (bookingId, newStatus) => {
    try {
      const token = localStorage.getItem('vendorToken');
      const res = await vendorApi.updateBookingStatus(bookingId, newStatus, token);
      if (res.success) {
        setBookings(prev => prev.map(b => b._id === bookingId ? { ...b, status: res.data.status, customerId: res.data.customerId } : b));
        showToast(`Booking marked ${res.data.status}`);
        refreshData();
      } else {
        showToast(res.message || 'Could not update the booking');
      }
    } catch (err) {
      console.error('Failed to update booking status:', err);
      showToast('Could not update the booking');
    }
  };

  // Server returns the booking with recalculated amounts; keep the populated customer details
  const applyBookingUpdate = (updated) => {
    const merge = (b) => ({
      ...b,
      ...updated,
      userId: b.userId,
      leadId: b.leadId,
      quoteId: b.quoteId,
      vendorId: b.vendorId,
      customerName: b.customerName,
      customerPhone: b.customerPhone,
      customerEmail: b.customerEmail
    });
    setBookings(prev => prev.map(b => (b._id === updated._id ? merge(b) : b)));
  };

  const handleSaveFinalAmount = async (bookingId) => {
    const amount = Number(finalAmountInput);
    if (!amount || amount <= 0) {
      showToast('Enter a valid amount');
      return;
    }
    setSavingPayment(true);
    try {
      const res = await vendorApi.setBookingFinalAmount(bookingId, amount, localStorage.getItem('vendorToken'));
      if (res.success) {
        applyBookingUpdate(res.data);
        setIsEditingAmount(false);
        showToast('Finalised amount updated');
      } else {
        showToast(res.message || 'Could not update the amount');
      }
    } catch {
      showToast('Could not update the amount');
    } finally {
      setSavingPayment(false);
    }
  };

  const handleAddPaymentEntry = async (bookingId) => {
    const amount = Number(paymentForm.amount);
    if (!amount || amount <= 0) {
      showToast('Enter the amount received');
      return;
    }
    setSavingPayment(true);
    try {
      const res = await vendorApi.addBookingPaymentEntry(bookingId, { ...paymentForm, amount }, localStorage.getItem('vendorToken'));
      if (res.success) {
        applyBookingUpdate(res.data);
        setPaymentForm(prev => ({ ...prev, amount: '', note: '' }));
        showToast(res.message || 'Payment recorded');
        refreshData();
      } else {
        showToast(res.message || 'Could not record the payment');
      }
    } catch {
      showToast('Could not record the payment');
    } finally {
      setSavingPayment(false);
    }
  };

  const handleDeletePaymentEntry = async (bookingId, entryId) => {
    if (!window.confirm('Remove this payment record?')) return;
    setSavingPayment(true);
    try {
      const res = await vendorApi.deleteBookingPaymentEntry(bookingId, entryId, localStorage.getItem('vendorToken'));
      if (res.success) {
        applyBookingUpdate(res.data);
        showToast('Payment record removed');
      } else {
        showToast(res.message || 'Could not remove the record');
      }
    } catch {
      showToast('Could not remove the record');
    } finally {
      setSavingPayment(false);
    }
  };

  const inPeriod = useMemo(() => bookings.filter(b => inRange(b.eventDate, range)), [bookings, range]);
  const shown = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const number = /^[\d\s+()-]+$/.test(q) ? q.replace(/\D/g, '') : '';
    const byDate = (a, b) => new Date(a.eventDate) - new Date(b.eventDate);
    return inPeriod
      .filter(b => inBookingView(b, view))
      .filter(b => !unpaidOnly || balanceOf(b) > 0)
      .filter(b => !q
        || [b.customerId, b.customerName, b.location, b.eventType].some(v => String(v || '').toLowerCase().includes(q))
        || (number.length >= 3 && String(b.customerPhone || '').replace(/\D/g, '').includes(number)))
      .sort((a, b) => {
        if (sort === 'oldest') return byDate(a, b);
        if (sort === 'latest') return byDate(b, a);
        // Coming events first, the next one on top; past ones after, the latest on top
        const past = [a, b].map(x => daysFromToday(x.eventDate) < 0);
        return past[0] !== past[1] ? (past[0] ? 1 : -1) : past[0] ? byDate(b, a) : byDate(a, b);
      });
  }, [inPeriod, view, searchQuery, unpaidOnly, sort]);

  const getStatusColor = (status) => {
    switch (status) {
      case 'Accepted': return { bg: '#F0FDF4', color: '#16A34A', border: '#DCFCE7' };
      case 'Rejected': return { bg: '#f3e8ff', color: '#E11D48', border: '#ede9fe' };
      case 'Confirmed': return { bg: '#F0F9FF', color: '#0284C7', border: '#E0F2FE' };
      case 'Pending': return { bg: '#FFFBEB', color: '#D97706', border: '#FEF3C7' };
      case 'In Progress': return { bg: '#F5F3FF', color: '#7C3AED', border: '#EDE9FE' };
      case 'Completed': return { bg: '#F0FDF4', color: '#16A34A', border: '#DCFCE7' };
      case 'Cancelled': return { bg: '#FFF1F2', color: '#E11D48', border: '#FFE4E6' };
      default: return { bg: '#F8FAFC', color: '#64748B', border: '#F1F5F9' };
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] space-y-4">
        <div className="animate-spin h-8 w-8 border-4 border-rose-400 border-t-transparent rounded-full"></div>
        <p className="text-[10px] font-medium text-slate-400 uppercase tracking-widest">Streaming Event Ledger...</p>
      </div>
    );
  }

  if (selectedBooking) {
    const booking = selectedBooking;
    const status = getStatusColor(booking.status);
    const d = booking.eventDate ? new Date(booking.eventDate) : null;
    const month = d ? d.toLocaleString('en-US', { month: 'short' }).toUpperCase() : 'TBD';
    const dateNum = d ? d.getDate() : '--';
    const dayStr = d ? d.toLocaleString('en-US', { weekday: 'short' }) : '---';
    const fullDateStr = d ? d.toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' }) : 'Date Pending';

    // Canonical financial reconciliation
    const totalAmount = Number(booking.packageTotal ?? booking.totalPrice ?? booking.totalAmount ?? 0);
    const paidAmount = Number(booking.paidAmount ?? 0);
    const totalRefunded = Number(booking.totalRefunded ?? 0);
    const outstanding = Number(booking.outstandingBalance ?? Math.max(0, totalAmount - paidAmount));
    const isFullyPaid = booking.isFullyPaid ?? (paidAmount >= totalAmount && totalAmount > 0);

    const customerName = booking.customerName || booking.userId?.name || booking.leadId?.name || 'Customer';
    const customerPhone = booking.customerPhone || booking.userId?.phone || '';
    const customerEmail = booking.customerEmail || booking.userId?.email || '';
    const venue = booking.location || 'Venue pending';
    const guests = booking.guestCount ? `${booking.guestCount} Guests` : 'Guest count pending';
    const servicesList = Array.isArray(booking.services) && booking.services.length > 0 ? booking.services : ['Wedding Services'];
    const paymentsList = Array.isArray(booking.payments) ? booking.payments : [];
    const advanceDue = Math.max(0, (Number(booking.advancePaymentRequired) || 0) - paidAmount);
    const quoteItems = booking.quoteId?.items || [];

    const paymentPercentage = totalAmount > 0 ? Math.min(100, Math.round((paidAmount / totalAmount) * 100)) : 0;

    return createPortal(
      <div data-lenis-prevent className="fixed top-16 bottom-[72px] lg:bottom-0 lg:left-64 inset-x-0 z-[40] bg-[#FAFAFC] scrollable-portal text-slate-800 animate-fade-in no-scrollbar touch-auto">
        <style>
          {`
            @import url('https://fonts.googleapis.com/css2?family=Poppins:wght@300;400;500;600;700&display=swap');

            .font-luxury-serif {
              font-family: 'Poppins', sans-serif;
            }

            .font-luxury-sans {
              font-family: 'Poppins', sans-serif;
            }

            .luxury-card {
              background: rgba(255, 255, 255, 0.96);
              backdrop-filter: blur(20px);
              -webkit-backdrop-filter: blur(20px);
              border: none !important;
              border-radius: 24px;
              box-shadow: 0 4px 20px -4px rgba(109, 59, 255, 0.05), 0 2px 8px -2px rgba(0, 0, 0, 0.02);
              transition: all 0.25s cubic-bezier(0.16, 1, 0.3, 1);
            }

            .luxury-card:hover {
              box-shadow: 0 6px 25px -4px rgba(109, 59, 255, 0.08), 0 3px 12px -2px rgba(0, 0, 0, 0.025);
              transform: translateY(-0.5px);
            }

            .no-scrollbar::-webkit-scrollbar {
              display: none;
            }
            .no-scrollbar {
              -ms-overflow-style: none;
              scrollbar-width: none;
            }

            @keyframes fadeIn {
              from { opacity: 0; transform: translateY(4px); }
              to { opacity: 1; transform: translateY(0); }
            }
            .animate-fade-in {
              animation: fadeIn 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards;
            }

            .scrollable-portal {
              overflow-y: auto !important;
              -webkit-overflow-scrolling: touch !important;
              overscroll-behavior-y: contain !important;
            }
          `}
        </style>

        <div className="max-w-4xl mx-auto space-y-4 pb-24 px-4 sm:px-6 font-luxury-sans">
          {/* Back button header row */}
          <div className="flex items-center justify-between pt-3 pb-1 px-1">
            <button
              onClick={closeBooking}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white text-[11px] font-medium text-[#6D3BFF] hover:text-indigo-800 transition-all active:scale-95 shadow-3xs font-luxury-sans"
            >
              <Icon name="arrowLeft" size="xs" className="w-3.5 h-3.5" /> Back to Bookings
            </button>
            <div className="flex items-center gap-2">
              <CustomerId value={booking.customerId} />
            </div>
          </div>

          {/* Booking Overview Card */}
          <div className="luxury-card p-4 sm:p-6 space-y-4 bg-white">
            <div className="flex flex-col sm:flex-row sm:items-start gap-4">
              <div className="flex sm:flex-col items-center justify-center w-full sm:w-16 h-14 sm:h-[72px] bg-slate-50 rounded-2xl shrink-0 shadow-3xs gap-2 sm:gap-0">
                <span className="text-[9px] font-medium text-[#6D3BFF] tracking-wider uppercase font-luxury-sans">{month}</span>
                <span className="text-[22px] font-medium text-slate-950 leading-none font-luxury-sans">{dateNum}</span>
                <span className="text-[9px] font-medium text-slate-400 leading-none font-luxury-sans">{dayStr}</span>
              </div>

              <div className="flex-1 min-w-0 flex flex-col gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-[20px] sm:text-[22px] font-semibold text-slate-950 tracking-tight font-luxury-sans">
                    {customerName}
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full text-[9px] font-medium uppercase tracking-wider bg-purple-50 text-[#6D3BFF] font-luxury-sans">
                    {booking.eventType || 'Wedding'}
                  </span>
                  <span
                    className="px-2.5 py-0.5 rounded-full text-[9px] font-medium uppercase tracking-wider"
                    style={{ backgroundColor: status.bg, color: status.color }}
                  >
                    {booking.status}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[12px] text-slate-600 font-luxury-sans">
                  <div className="flex items-center gap-2 min-w-0">
                    <Icon name="location" size="xs" className="w-3.5 h-3.5 text-[#6D3BFF] shrink-0" />
                    <span className="truncate">{venue}</span>
                  </div>

                  <div className="flex items-center gap-2 min-w-0">
                    <Icon name="users" size="xs" className="w-3.5 h-3.5 text-[#6D3BFF] shrink-0" />
                    <span className="truncate">{guests}</span>
                  </div>

                  {customerPhone && (
                    <div className="flex items-center gap-2 min-w-0">
                      <Icon name="phone" size="xs" className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span className="truncate font-medium text-slate-800">{customerPhone}</span>
                    </div>
                  )}

                  {customerEmail && (
                    <div className="flex items-center gap-2 min-w-0">
                      <Icon name="mail" size="xs" className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span className="truncate text-slate-700">{customerEmail}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Financial Hero Ribbon */}
            <div className="bg-slate-50 p-3.5 sm:p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 font-luxury-sans shadow-3xs">
              <div>
                <span className="text-[20px] font-bold text-slate-950">₹{totalAmount.toLocaleString('en-IN')}</span>
                <p className="text-[9.5px] font-medium text-slate-400 uppercase tracking-widest mt-0.5">Finalised Amount</p>
              </div>

              <div className="flex items-center gap-3">
                <span className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                  isFullyPaid
                    ? 'bg-emerald-500 text-white'
                    : paidAmount > 0
                    ? 'bg-amber-500 text-white'
                    : 'bg-slate-200 text-slate-700'
                }`}>
                  {isFullyPaid ? 'Fully Paid' : (paidAmount > 0 ? `Partial (₹${paidAmount.toLocaleString('en-IN')} Paid)` : 'Payment Pending')}
                </span>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="relative h-9 w-9">
                    <svg className="w-full h-full transform -rotate-90" viewBox="0 0 36 36">
                      <circle cx="18" cy="18" r="15" fill="none" stroke="#E2E8F0" strokeWidth="3" />
                      <circle
                        cx="18"
                        cy="18"
                        r="15"
                        fill="none"
                        stroke={isFullyPaid ? '#10B981' : '#6D3BFF'}
                        strokeWidth="3.5"
                        strokeDasharray={`${paymentPercentage}, 100`}
                        strokeLinecap="round"
                      />
                    </svg>
                    <div className="absolute inset-0 flex items-center justify-center">
                      <span className="text-[8px] font-bold text-slate-900">{paymentPercentage}%</span>
                    </div>
                  </div>
                  <span className="text-[8px] font-medium text-slate-400 uppercase tracking-wider">Paid</span>
                </div>
              </div>
            </div>
          </div>

          {/* Quick Action Buttons */}
          <div className="grid grid-cols-4 gap-2.5 font-luxury-sans">
            <button
              onClick={() => {
                if (customerPhone) {
                  window.location.href = `tel:${customerPhone}`;
                } else {
                  showToast('Customer phone number not available');
                }
              }}
              className="bg-white rounded-2xl py-3 flex flex-col items-center justify-center gap-1 shadow-3xs hover:bg-slate-50 transition-all active:scale-95 border border-slate-100"
            >
              <div className="h-9 w-9 rounded-full bg-violet-50 text-[#6D3BFF] flex items-center justify-center shadow-3xs">
                <Icon name="phone" size="xs" className="w-3.5 h-3.5" />
              </div>
              <span className="text-[9.5px] font-medium uppercase tracking-wider text-slate-600 mt-0.5">Call</span>
            </button>

            <button
              onClick={() => {
                if (customerPhone) {
                  const p = customerPhone.replace(/[^0-9]/g, '');
                  const waUrl = `https://wa.me/${p.startsWith('91') ? p : '91' + p}?text=Hello%20${encodeURIComponent(customerName)},%20this%20is%20regarding%20your%20wedding%20booking.`;
                  window.open(waUrl, '_blank', 'noopener,noreferrer');
                } else {
                  showToast('Customer phone number not available');
                }
              }}
              className="bg-white rounded-2xl py-3 flex flex-col items-center justify-center gap-1 shadow-3xs hover:bg-slate-50 transition-all active:scale-95 border border-slate-100"
            >
              <div className="h-9 w-9 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shadow-3xs">
                <Icon name="whatsapp" size="xs" className="w-3.5 h-3.5" />
              </div>
              <span className="text-[9.5px] font-medium uppercase tracking-wider text-slate-600 mt-0.5">WhatsApp</span>
            </button>

            <button
              onClick={() => handleDownloadInvoice(booking)}
              className="bg-white rounded-2xl py-3 flex flex-col items-center justify-center gap-1 shadow-3xs hover:bg-slate-50 transition-all active:scale-95 border border-slate-100"
            >
              <div className="h-9 w-9 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center shadow-3xs">
                <Icon name="download" size="xs" className="w-3.5 h-3.5" />
              </div>
              <span className="text-[9.5px] font-medium uppercase tracking-wider text-slate-600 mt-0.5">Invoice</span>
            </button>

            <button
              onClick={() => handleSendReminder(booking)}
              className="bg-white rounded-2xl py-3 flex flex-col items-center justify-center gap-1 shadow-3xs hover:bg-slate-50 transition-all active:scale-95 border border-slate-100"
            >
              <div className="h-9 w-9 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center shadow-3xs">
                <Icon name="bell" size="xs" className="w-3.5 h-3.5" />
              </div>
              <span className="text-[9.5px] font-medium uppercase tracking-wider text-slate-600 mt-0.5">Reminder</span>
            </button>
          </div>

          {/* Booking status actions (payments happen outside the app, so the vendor confirms) */}
          {booking.status !== 'Cancelled' && booking.status !== 'Completed' && (
            <div className="luxury-card p-4 font-luxury-sans flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-600 mr-auto">
                {booking.status === 'Pending'
                  ? `${advanceDue > 0 ? `Waiting for the advance of ${inr(advanceDue)}. The booking is confirmed as soon as you record it.` : 'Confirm the booking to create the customer ID.'}${booking.advanceDueBy ? ` If it is not confirmed by ${new Date(booking.advanceDueBy).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}, the booking lapses and you share a new quotation.` : ''}`
                  : 'Update the booking as the event progresses.'}
                {booking.cancellationAllowed === false && (
                  <span className="block mt-0.5 text-amber-700">No cancellation for this booking: if the customer cancels, the full amount stays payable.</span>
                )}
              </span>
              {booking.status === 'Pending' && (
                <button
                  onClick={() => {
                    if (advanceDue === 0) { handleStatusUpdate(booking._id, 'Confirmed'); return; }
                    setPaymentForm(prev => ({ ...prev, amount: String(advanceDue), note: 'Advance received' }));
                    paymentRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold active:scale-95 transition-all"
                >
                  {advanceDue > 0 ? 'Record advance' : 'Confirm Booking'}
                </button>
              )}
              {booking.status === 'Confirmed' && (
                <button
                  onClick={() => handleStatusUpdate(booking._id, 'In Progress')}
                  className="px-3.5 py-2 rounded-xl bg-[#6D3BFF] hover:bg-[#5b2ee6] text-white text-[11px] font-semibold active:scale-95 transition-all"
                >
                  Mark In Progress
                </button>
              )}
              {(booking.status === 'Confirmed' || booking.status === 'In Progress') && (
                <button
                  onClick={() => handleStatusUpdate(booking._id, 'Completed')}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold active:scale-95 transition-all"
                >
                  Mark Completed
                </button>
              )}
              <button
                onClick={() => setCancelling(booking)}
                className="px-3.5 py-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 text-[11px] font-semibold active:scale-95 transition-all"
              >
                Cancel
              </button>
            </div>
          )}

          {booking.userId && (
            <div className="luxury-card p-4 font-luxury-sans flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-600 mr-auto">
                Problems with this customer (support during the work, respect, payment)? Tell the Utsavo team. The customer can give their side.
              </span>
              <button
                onClick={() => setBehaviourBooking(booking)}
                className="px-3.5 py-2 rounded-xl border border-amber-200 text-amber-700 hover:bg-amber-50 text-[11px] font-semibold active:scale-95 transition-all"
              >
                Report customer behaviour
              </button>
              {behaviourBooking && (
                <CustomerReportForm
                  target={{ bookingId: behaviourBooking._id, customerName: behaviourBooking.customerName }}
                  onClose={() => setBehaviourBooking(null)}
                />
              )}
            </div>
          )}

          {booking.status === 'Cancelled' && booking.cancellationReason && (
            <div className="bg-slate-100 border border-slate-200 p-3.5 rounded-2xl text-[12px] text-slate-800 font-luxury-sans">
              <b>Reason for cancelling:</b> {booking.cancellationReason}{booking.cancelledAt ? ` (${fmtDate(booking.cancelledAt)})` : ''}
            </div>
          )}

          {booking.status === 'Cancelled' && booking.lateCancellation && (
            <div className="bg-rose-50 border border-rose-200 p-3.5 rounded-2xl text-[12px] text-rose-800 font-luxury-sans">
              The customer cancelled {booking.daysNoticeAtCancellation ?? 0} day(s) before the event, inside the cancellation notice period. As per the cancellation policy, the full amount of ₹{totalAmount.toLocaleString('en-IN')} is payable to you.
            </div>
          )}

          {/* Everything the customer asked for, and what was agreed in the quotation */}
          {booking.leadId && (
            <div className="luxury-card p-4 sm:p-5 space-y-3 font-luxury-sans">
              <h3 className="text-[14px] font-semibold text-slate-900">Customer requirements</h3>
              <RequirementDetails leadId={booking.leadId._id || booking.leadId} />
              {quoteItems.length > 0 && (
                <div className="pt-3 border-t border-slate-100">
                  <p className="text-[12px] font-semibold text-slate-700 mb-1">Agreed in the quotation</p>
                  <ul className="divide-y divide-slate-100">
                    {quoteItems.map((i, n) => (
                      <li key={n} className="py-2 flex justify-between gap-3 text-[13px] text-slate-900">
                        <span>{i.service}{i.quantity > 1 ? ` × ${i.quantity}` : ''}{i.description && <span className="block text-[12px] text-slate-600">{i.description}</span>}</span>
                        <span className="shrink-0 font-medium">{inr(i.amount || i.price * (i.quantity || 1))}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Event Timeline */}
          <div className="luxury-card p-4 space-y-3 font-luxury-sans">
            <h3 className="text-[11.5px] font-semibold text-slate-800 uppercase tracking-widest font-luxury-sans">Event Pipeline Progress</h3>
            {(() => {
              // Steps follow the booking: payments recorded, work started, event date passed or marked completed
              const done = { val: '✓', color: 'bg-emerald-500 text-white' };
              const todo = { val: '○', color: 'bg-slate-100 text-slate-400' };
              const eventPassed = !!d && d < new Date(new Date().toDateString());
              const eventDone = booking.status === 'Completed' || eventPassed;
              const coordinating = booking.status === 'In Progress' || eventDone;
              const steps = [
                { label: 'Inquiry', completed: true, ...done },
                { label: 'Quote Accepted', completed: true, ...done },
                {
                  label: isFullyPaid ? '100% Paid' : paidAmount > 0 ? 'Partial Paid' : 'Payment Due',
                  completed: paidAmount > 0,
                  val: isFullyPaid ? '✓' : paidAmount > 0 ? '●' : '○',
                  color: isFullyPaid ? 'bg-emerald-500 text-white' : paidAmount > 0 ? 'bg-amber-500 text-white' : 'bg-slate-100 text-slate-400'
                },
                { label: 'Coordination', completed: coordinating, ...(coordinating ? done : todo) },
                { label: 'Event Day', completed: eventDone, ...(eventDone ? done : todo) },
              ];
              const lastDone = steps.reduce((acc, s, i) => (s.completed ? i : acc), 0);
              return (
            <div className="relative flex justify-between items-center w-full px-2 py-2">
              <div className="absolute top-[16px] left-[20px] right-[20px] h-[2px] bg-[#ECECF4] z-0 rounded-full"></div>
              <div
                className="absolute top-[16px] left-[20px] h-[2px] bg-emerald-500 z-0 rounded-full transition-all duration-500"
                style={{ width: `calc(20px + (100% - 80px) * ${lastDone / (steps.length - 1)})` }}
              ></div>

              {steps.map((step, idx) => (
                <div key={idx} className="flex flex-col items-center relative z-10 w-16 shrink-0">
                  <div className={`h-7 w-7 rounded-full flex items-center justify-center font-bold text-[10px] shadow-3xs transition-all duration-300 ${step.color}`}>
                    {step.val}
                  </div>
                  <span className="text-[9px] font-medium text-slate-600 mt-1.5 text-center leading-tight">{step.label}</span>
                </div>
              ))}
            </div>
              );
            })()}
          </div>

          {/* Discrepancy Note Banner if database has inconsistent values */}
          {booking.hasDiscrepancy && (
            <div className="bg-amber-50 border border-amber-200 p-3.5 rounded-2xl text-[12px] text-amber-900 flex items-start gap-2.5 shadow-sm">
              <span className="text-lg leading-none">⚠️</span>
              <div>
                <strong className="font-bold">Financial Audit Notice:</strong> {booking.discrepancyNote}
                {Array.isArray(booking.discrepancyReasons) && booking.discrepancyReasons.length > 0 && (
                  <ul className="list-disc list-inside mt-1 text-[11px] text-amber-800 space-y-0.5">
                    {booking.discrepancyReasons.map((r, idx) => (
                      <li key={idx}>{r}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {/* Payments: made outside the app; the vendor records the finalised amount and what was received */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 font-luxury-sans">
            {/* Column 1: Amount summary */}
            <div className="luxury-card p-4 sm:p-5 space-y-3 font-luxury-sans flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <h3 className="text-[11.5px] font-semibold text-slate-800 uppercase tracking-widest">Payment Summary</h3>
                  <span className="text-[9px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 uppercase">
                    For Reference
                  </span>
                </div>

                <div className="space-y-2.5 text-[12.5px] mt-3">
                  <div className="flex justify-between items-center text-slate-500 font-medium gap-2">
                    <span>Finalised Amount</span>
                    {isEditingAmount ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min="1"
                          value={finalAmountInput}
                          onChange={(e) => setFinalAmountInput(e.target.value)}
                          className="w-28 h-8 px-2 rounded-lg border border-slate-200 text-[12px] text-slate-900 focus:outline-none focus:ring-1 focus:ring-indigo-200"
                        />
                        <button
                          disabled={savingPayment}
                          onClick={() => handleSaveFinalAmount(booking._id)}
                          className="h-8 px-2.5 rounded-lg bg-[#6D3BFF] text-white text-[10.5px] font-semibold disabled:opacity-50"
                        >
                          Save
                        </button>
                        <button
                          onClick={() => setIsEditingAmount(false)}
                          className="h-8 px-2 rounded-lg text-slate-500 text-[10.5px] font-semibold"
                        >
                          ✕
                        </button>
                      </div>
                    ) : (
                      <span className="flex items-center gap-2">
                        <span className="text-slate-950 font-bold">₹{totalAmount.toLocaleString('en-IN')}</span>
                        {booking.status !== 'Cancelled' && (
                          <button
                            onClick={() => { setFinalAmountInput(String(totalAmount || '')); setIsEditingAmount(true); }}
                            className="text-[10.5px] font-semibold text-[#6D3BFF] hover:underline"
                          >
                            Edit
                          </button>
                        )}
                      </span>
                    )}
                  </div>

                  <div className="flex justify-between items-center text-slate-500 font-medium">
                    <span>Received (Recorded)</span>
                    <span className="text-emerald-700 font-bold">₹{paidAmount.toLocaleString('en-IN')}</span>
                  </div>

                  {totalRefunded > 0 && (
                    <div className="flex justify-between items-center text-rose-600 font-medium text-[12px]">
                      <span>Refunded (earlier online payments)</span>
                      <span className="font-bold">- ₹{totalRefunded.toLocaleString('en-IN')}</span>
                    </div>
                  )}

                  <div className={`p-3 rounded-xl flex justify-between items-center mt-2 ${
                    outstanding === 0 ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'
                  }`}>
                    <div>
                      <span className="font-semibold block text-[12px]">Balance</span>
                      <span className="text-[9px] text-slate-500">Still to be paid by the customer</span>
                    </div>
                    <span className="text-[14px] font-bold">
                      {outstanding === 0 ? '₹0 (Settled)' : `₹${outstanding.toLocaleString('en-IN')}`}
                    </span>
                  </div>
                </div>
              </div>

              <p className="pt-2 text-[10.5px] text-slate-400 border-t border-slate-100">
                Payments are not taken in the app. Record what the customer pays you so both of you can track the balance.
              </p>
            </div>

            {/* Column 2: Record a payment */}
            <div ref={paymentRef} className="luxury-card p-4 sm:p-5 space-y-3 font-luxury-sans">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <h3 className="text-[11.5px] font-semibold text-slate-800 uppercase tracking-widest">Record a Payment</h3>
              </div>
              {booking.status === 'Cancelled' ? (
                <p className="text-[11px] text-slate-400 py-4 text-center">This booking is cancelled.</p>
              ) : outstanding === 0 ? (
                <p className="text-[11px] text-emerald-700 py-4 text-center">The full amount has been received.</p>
              ) : (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min="1"
                      placeholder={`Amount (max ₹${outstanding.toLocaleString('en-IN')})`}
                      value={paymentForm.amount}
                      onChange={(e) => setPaymentForm(prev => ({ ...prev, amount: e.target.value }))}
                      className="h-9 px-3 rounded-xl border border-slate-200 text-[12px] focus:outline-none focus:ring-1 focus:ring-indigo-200"
                    />
                    <select
                      value={paymentForm.mode}
                      onChange={(e) => setPaymentForm(prev => ({ ...prev, mode: e.target.value }))}
                      className="h-9 px-2 rounded-xl border border-slate-200 text-[12px] bg-white focus:outline-none focus:ring-1 focus:ring-indigo-200"
                    >
                      {['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Card', 'Other'].map(m => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                  </div>
                  <input
                    type="date"
                    value={paymentForm.paidOn}
                    onChange={(e) => setPaymentForm(prev => ({ ...prev, paidOn: e.target.value }))}
                    className="w-full h-9 px-3 rounded-xl border border-slate-200 text-[12px] focus:outline-none focus:ring-1 focus:ring-indigo-200"
                  />
                  <input
                    type="text"
                    maxLength={300}
                    placeholder="Note (optional), e.g. advance received"
                    value={paymentForm.note}
                    onChange={(e) => setPaymentForm(prev => ({ ...prev, note: e.target.value }))}
                    className="w-full h-9 px-3 rounded-xl border border-slate-200 text-[12px] focus:outline-none focus:ring-1 focus:ring-indigo-200"
                  />
                  <button
                    disabled={savingPayment}
                    onClick={() => handleAddPaymentEntry(booking._id)}
                    className="w-full py-2.5 rounded-xl bg-[#6D3BFF] hover:bg-[#5b2ee6] text-white text-[11px] font-semibold uppercase tracking-wider disabled:opacity-50 active:scale-[0.99] transition-all"
                  >
                    {savingPayment ? 'Saving...' : 'Record Payment'}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Payments received */}
          <div className="luxury-card p-4 sm:p-5 space-y-3 font-luxury-sans">
            <div className="flex items-center justify-between pb-1 border-b border-slate-100">
              <div>
                <h3 className="text-[11.5px] font-semibold text-slate-800 uppercase tracking-widest">Payments Received</h3>
                <p className="text-[10px] text-slate-400 mt-0.5">Recorded by you. The customer can see these on their booking.</p>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              {(booking.paymentEntries || []).map((entry) => (
                <div key={entry._id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-8 w-8 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                      <span className="text-[12px] font-bold">✓</span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[12.5px] font-bold text-slate-900">{entry.mode || 'Payment'}</span>
                      <p className="text-[10px] text-slate-400 mt-0.5 truncate">
                        {entry.paidOn ? new Date(entry.paidOn).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}
                        {entry.note ? ` · ${entry.note}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[14px] font-bold text-slate-950">₹{Number(entry.amount || 0).toLocaleString('en-IN')}</span>
                    {booking.status !== 'Cancelled' && (
                      <button
                        disabled={savingPayment}
                        onClick={() => handleDeletePaymentEntry(booking._id, entry._id)}
                        className="h-7 w-7 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center"
                        title="Remove this record"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>
              ))}

              {/* Online payments taken before in-app payments were switched off */}
              {paymentsList.map((p, pIdx) => (
                <div key={p._id || pIdx} className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[12.5px] font-bold text-slate-900">Online payment ({p.paymentMethod || 'Razorpay'})</span>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      {p.status} · {p.createdAt ? new Date(p.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}
                    </p>
                  </div>
                  <span className="text-[14px] font-bold text-slate-950">₹{Number(p.amount || 0).toLocaleString('en-IN')}</span>
                </div>
              ))}

              {(booking.paymentEntries || []).length === 0 && paymentsList.length === 0 && (
                <div className="p-4 rounded-xl bg-slate-50 text-center text-slate-400 text-[11px]">
                  No payments recorded yet.
                </div>
              )}
            </div>
          </div>

          {/* Event Details & Services */}
          <div className="luxury-card p-4 sm:p-5 space-y-3 font-luxury-sans">
            <div className="flex items-center justify-between pb-1 border-b border-slate-100">
              <h3 className="text-[11.5px] font-semibold text-slate-800 uppercase tracking-widest">Event & Contract Details</h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[12.5px] pt-1">
              <div>
                <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block mb-1">Venue Location</span>
                <p className="text-slate-850 font-medium">{venue}</p>
              </div>

              <div>
                <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block mb-1">Guest Capacity</span>
                <p className="text-slate-850 font-medium">{guests}</p>
              </div>

              <div className="sm:col-span-2">
                <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block mb-1.5">Contracted Services</span>
                <div className="flex flex-wrap gap-1.5">
                  {servicesList.map((srv, sIdx) => (
                    <span key={sIdx} className="px-3 py-1 bg-slate-50 border border-slate-100 rounded-lg text-xs font-medium text-slate-700">
                      {srv}
                    </span>
                  ))}
                </div>
              </div>

              {booking.notes && (
                <div className="sm:col-span-2">
                  <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block mb-1">Event Notes</span>
                  <p className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-100">{booking.notes}</p>
                </div>
              )}
            </div>
          </div>

          {/* Bottom Action Footer */}
          <div className="flex flex-col sm:flex-row gap-3 pt-2 pb-6 font-luxury-sans">
            <button
              onClick={() => handleDownloadInvoice(booking)}
              className="flex-1 bg-white border border-slate-200 text-slate-700 font-semibold uppercase text-[11px] tracking-wider py-3.5 rounded-2xl text-center hover:bg-slate-50 transition-all active:scale-95 shadow-3xs flex items-center justify-center gap-2"
            >
              <Icon name="download" size="xs" className="w-4 h-4" /> Download Official Invoice
            </button>
            <button
              onClick={() => handleSendReminder(booking)}
              className="flex-1 bg-[#6D3BFF] hover:bg-[#5b2ee6] text-white font-semibold uppercase text-[11px] tracking-wider py-3.5 rounded-2xl text-center transition-all active:scale-95 shadow-md flex items-center justify-center gap-2 shadow-[#6D3BFF]/25"
            >
              <Icon name="bell" size="xs" className="w-4 h-4" />
              {outstanding === 0 ? 'Send Confirmation Message' : 'Send Payment Reminder'}
            </button>
          </div>
        </div>
        {toast && <BookingToast text={toast} />}
        {cancelling && (
          <CancelBookingSheet
            booking={cancelling}
            onClose={() => setCancelling(null)}
            onCancelled={(b) => {
              setBookings(prev => prev.map(x => (x._id === b._id ? { ...x, status: b.status, cancelledBy: b.cancelledBy, cancelledAt: b.cancelledAt, cancellationReason: b.cancellationReason, outstandingBalance: 0 } : x)));
              refreshData();
            }}
          />
        )}
      </div>,
      document.body
    );
  }

  const views = STAT_VIEWS.map(key => ({ key, ...BOOKING_VIEWS[key], count: inPeriod.filter(b => inBookingView(b, key)).length }));
  const waiting = bookings.filter(b => inBookingView(b, 'advance')).length;
  const unpaid = inPeriod.filter(b => inBookingView(b, 'completed') && balanceOf(b) > 0).length;
  const groups = view === 'upcoming'
    ? [['Tomorrow', shown.filter(b => daysFromToday(b.eventDate) === 1)], ['After tomorrow', shown.filter(b => daysFromToday(b.eventDate) > 1)]].filter(([, list]) => list.length > 0)
    : [['', shown]];

  return (
    <div className="max-w-4xl mx-auto space-y-4 pb-20">
      <div>
        {view !== 'total' && (
          <button type="button" onClick={() => setView('total')} className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#8E0F43] mb-2 cursor-pointer"><Icon name="chevronLeft" size="xs" /> Total Bookings</button>
        )}
        <h1 className="text-[22px] font-semibold text-slate-900 leading-tight">{BOOKING_VIEWS[view].title} ({inPeriod.filter(b => inBookingView(b, view)).length})</h1>
        <p className="text-[12px] text-slate-600">A booking is confirmed once the advance is paid. Tap one to see all its requirements.</p>
      </div>

      <div className="flex flex-wrap items-center justify-between sm:flex-nowrap gap-2">
        <SearchBox className="basis-full sm:basis-auto sm:flex-1" value={searchQuery} onChange={setSearchQuery} placeholder="Customer ID, name, phone or venue" />
        <FilterButton
          active={sort !== 'near' || unpaidOnly}
          groups={[
            { label: 'Order', value: sort, onChange: setSort, options: [['near', 'Nearest event first'], ['latest', 'Latest to old'], ['oldest', 'Old to latest']] },
            { label: 'Payment', value: unpaidOnly ? 'due' : 'all', onChange: (v) => setUnpaidOnly(v === 'due'), options: [['all', 'All'], ['due', 'Payment pending only']] }
          ]}
        />
        <RangeSelect value={range} onChange={setRange} />
      </div>

      <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
        {views.map(v => (
          <StatCard key={v.key} label={v.short} sub={v.sub} value={v.count} color={v.color} active={view === v.key} onClick={() => setView(v.key)}
            alert={v.key === 'completed' ? unpaid : 0} alertLabel="completed events with payment pending" />
        ))}
      </div>

      {waiting > 0 && view !== 'advance' && (
        <button type="button" onClick={() => setView('advance')} className="w-full flex items-center justify-between rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-3 text-left text-[13px] text-amber-900 cursor-pointer">
          <span><b className="font-semibold">{waiting} accepted quotation{waiting === 1 ? '' : 's'}</b> waiting for the advance</span>
          <Icon name="chevronRight" size="sm" />
        </button>
      )}
      {view === 'completed' && unpaid > 0 && (
        <p className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-3 text-[13px] text-rose-900"><b className="font-semibold">{unpaid} completed event{unpaid === 1 ? '' : 's'}</b> with payment pending</p>
      )}
      {view === 'upcoming' && purchases.length > 0 && (
        <Link to="/vendor/pending-purchases" className="block rounded-xl bg-white border border-slate-200 shadow-sm px-3.5 py-3">
          <span className="flex items-center justify-between text-[13px] font-semibold text-slate-900">Stock still to buy for upcoming events <Icon name="chevronRight" size="sm" className="text-[#8E0F43]" /></span>
          {purchases.slice(0, 3).map(e => (
            <span key={e.eventId} className="block mt-1 text-[12px] text-slate-700">{fmtDate(e.eventDate)}: {e.purchases.flatMap(p => p.items).map(i => `${i.name} (${i.quantity} ${i.unit || ''})`.replace(' )', ')')).join(', ')}</span>
          ))}
        </Link>
      )}

      {shown.length === 0 ? (
        <div className="py-14 text-center bg-white rounded-2xl border border-slate-200 px-6">
          <p className="text-[14px] font-semibold text-slate-800">{view === 'today' ? 'No events today' : 'No bookings here'}</p>
          <p className="text-[12px] text-slate-600 mt-1">{searchQuery || range !== 'all' || unpaidOnly ? 'Try another search, period or filter.' : 'Bookings appear once the customer has paid the advance.'}</p>
        </div>
      ) : groups.map(([heading, list]) => (
        <div key={heading} className="space-y-2.5">
          {heading && <h2 className="text-[14px] font-semibold text-slate-900">{heading} ({list.length})</h2>}
          {list.map(b => <BookingRow key={b._id} booking={b} onOpen={() => openBooking(b)} />)}
        </div>
      ))}
      {toast && <BookingToast text={toast} />}
    </div>
  );
};

export default VendorBookings;
