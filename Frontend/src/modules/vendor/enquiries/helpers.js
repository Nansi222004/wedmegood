// Shared words, colours and groupings for the Enquiries, Follow-up and Bookings screens.

const DAY_MS = 24 * 60 * 60 * 1000;

export const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN')}`;
export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Not set');
export const fmtDateTime = (d) => (d
  ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })
  : '');
const fmtTime = (d) => new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });

/** YYYY-MM-DD of a moment in India (event dates and reminder slots are Indian calendar days) */
export const dayKey = (d) => new Date(new Date(d).getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
export const daysFromToday = (d) => Math.round((new Date(dayKey(d)) - new Date(dayKey(Date.now()))) / DAY_MS);

/** "Today, 5:00 PM", "Tomorrow, 11:00 AM" or the full date */
export const fmtRelative = (d) => {
  if (!d) return '';
  const n = daysFromToday(d);
  if (n === 0) return `Today, ${fmtTime(d)}`;
  if (n === 1) return `Tomorrow, ${fmtTime(d)}`;
  if (n === -1) return `Yesterday, ${fmtTime(d)}`;
  return fmtDateTime(d);
};

export const copyText = async (text) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers and pages without clipboard permission
    const el = document.createElement('textarea');
    el.value = text;
    el.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(el);
    el.select();
    const done = document.execCommand('copy');
    el.remove();
    return done;
  }
};

// ---------------------------------------------------------------------------------------------
// Enquiries
// ---------------------------------------------------------------------------------------------

const TONES = {
  green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  amber: 'bg-amber-50 text-amber-800 border-amber-200',
  red: 'bg-rose-50 text-rose-700 border-rose-200',
  violet: 'bg-violet-50 text-violet-700 border-violet-200',
  blue: 'bg-sky-50 text-sky-700 border-sky-200',
  slate: 'bg-slate-100 text-slate-600 border-slate-200'
};

const REASON_TEXT = {
  advance_not_received: 'Advance not received within one week',
  quotation_expired: 'No response within one week; the quotation expired',
  customer_declined: 'Customer declined the quotation',
  customer_cancelled: 'Customer withdrew the enquiry',
  declined: 'Closed by you',
  event_passed: 'The event date has passed'
};

/** Badge shown on an enquiry: label, colour and (for a closed one) why */
export const stageBadge = (row) => {
  const quoteLabel = row.quote?.openCount ? 'Quotation Viewed' : 'Quotation Sent';
  const badge = {
    enquiry: ['Not Contacted', 'red'],
    contacted: ['Quotation Pending', 'blue'],
    quoted: row.stageReason === 'revision_requested' ? ['Changes Requested', 'amber'] : [quoteLabel, 'violet'],
    advance_pending: ['Advance Pending', 'amber'],
    advance_received: [row.stageReason === 'no_advance_required' ? 'Confirm Booking' : 'Advance Received', 'green'],
    confirmed: ['Booking Confirmed', 'green'],
    completed: ['Event Completed', 'green'],
    not_confirmed: ['Not Confirmed', 'red'],
    cancelled: ['Booking Cancelled', 'slate']
  }[row.stage] || [row.stage, 'slate'];
  return { label: badge[0], className: TONES[badge[1]] };
};

export const reasonText = (row) => REASON_TEXT[row.stageReason] || row.stageReason || '';

const paidAdvance = (r) => r.advance.received > 0 && r.advance.received >= r.advance.required && !['cancelled', 'not_confirmed'].includes(r.stage);
const notConfirmed = (reasons) => (r) => r.stage === 'not_confirmed' && reasons.includes(r.stageReason);

export const ENQUIRY_FILTERS = [
  { key: 'all', label: 'All enquiries', test: () => true },
  { key: 'pending', label: 'Pending', test: (r) => ['enquiry', 'contacted'].includes(r.stage) },
  { key: 'quoted', label: 'Quotation sent', test: (r) => r.stage === 'quoted' },
  { key: 'advance_pending', label: 'Advance pending', test: (r) => r.stage === 'advance_pending' },
  { key: 'advance_received', label: 'Advance received', test: paidAdvance },
  { key: 'confirmed', label: 'Confirmed bookings', test: (r) => ['confirmed', 'completed'].includes(r.stage) },
  { key: 'advance_not_received', label: 'Not confirmed: advance not received', test: notConfirmed(['advance_not_received']) },
  { key: 'expired', label: 'Not confirmed: quotation expired', test: notConfirmed(['quotation_expired']) },
  { key: 'declined', label: 'Not confirmed: declined or closed', test: notConfirmed(['customer_declined', 'customer_cancelled', 'declined', 'event_passed']) },
  { key: 'cancelled', label: 'Cancelled bookings', test: (r) => r.stage === 'cancelled' },
  { key: 'starred', label: 'Starred', test: (r) => r.isImportant }
];
export const enquiryFilter = (key) => ENQUIRY_FILTERS.find(f => f.key === key) || ENQUIRY_FILTERS[0];

/** Enquiries that still need following up, including those that can be won back */
export const isOpenForFollowUp = (r) => ['enquiry', 'contacted', 'quoted', 'advance_pending'].includes(r.stage)
  || (r.stage === 'not_confirmed' && Boolean(r.reminder))
  || r.stage === 'advance_received';

const REMINDER_ACTION = {
  contact: 'Send Notification',
  quotation: 'Quotation Reminder',
  advance: 'Payment Reminder',
  reengage: 'Follow Up Again'
};
export const reminderLabel = (row) => REMINDER_ACTION[row.reminder?.kind];

// ---------------------------------------------------------------------------------------------
// Bookings
// ---------------------------------------------------------------------------------------------

const ACTIVE = ['Confirmed', 'In Progress'];
export const balanceOf = (b) => Math.max(0, Number(b.outstandingBalance ?? ((b.totalPrice || 0) - (b.paidAmount || 0))) || 0);

/**
 * Which list a booking belongs to. A booking waiting for its advance is not confirmed yet, and one
 * that lapsed without it is a "not confirmed" enquiry, so neither counts as a booking.
 */
export const bookingView = (b) => {
  if (b.status === 'Pending') return 'advance';
  if (b.status === 'Cancelled') return b.cancelledBy === 'System' ? null : 'cancelled';
  if (b.status === 'Completed') return 'completed';
  if (!ACTIVE.includes(b.status)) return null;
  const n = daysFromToday(b.eventDate);
  if (n === 0) return 'today';
  return n > 0 ? 'upcoming' : 'completed';
};

export const BOOKING_VIEWS = {
  total: { title: 'Total Bookings', short: 'Total Bookings', sub: 'All Events', color: '#8E0F43' },
  today: { title: "Today's Work", short: "Today's Work", sub: 'Events for Today', color: '#2563EB' },
  upcoming: { title: 'Upcoming Works', short: "Tomorrow's / Upcoming", sub: 'Events Ahead', color: '#EA580C' },
  completed: { title: 'Completed Events', short: 'Completed', sub: 'Events Done', color: '#059669' },
  cancelled: { title: 'Cancelled Bookings', short: 'Cancelled', sub: 'Events Cancelled', color: '#DC2626' },
  advance: { title: 'Waiting for Advance', short: 'Advance Pending', sub: 'Not confirmed yet', color: '#B45309' }
};
export const STAT_VIEWS = ['total', 'today', 'upcoming', 'completed', 'cancelled'];

export const inBookingView = (b, view) => {
  const own = bookingView(b);
  return view === 'total' ? Boolean(own) && own !== 'advance' : own === view;
};

// ---------------------------------------------------------------------------------------------
// Period filter
// ---------------------------------------------------------------------------------------------

export const RANGES = [['all', 'All Time'], ['week', 'This Week'], ['month', 'This Month'], ['year', 'This Year']];
export const inRange = (date, range) => {
  if (range === 'all' || !date) return true;
  const key = dayKey(date);
  const today = dayKey(Date.now());
  if (range === 'month') return key.slice(0, 7) === today.slice(0, 7);
  if (range === 'year') return key.slice(0, 4) === today.slice(0, 4);
  // Monday to Sunday
  const t = new Date(today);
  const monday = new Date(t.getTime() - ((t.getUTCDay() + 6) % 7) * DAY_MS);
  const d = new Date(key);
  return d >= monday && d < new Date(monday.getTime() + 7 * DAY_MS);
};

export const WEATHER_ICON = { sun: '☀️', cloud: '⛅', fog: '🌫️', rain: '🌧️', snow: '❄️', storm: '⛈️' };
