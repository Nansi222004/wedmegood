const Lead = require('../modules/vendor/Lead');
const Quote = require('../modules/vendor/Quote');
const Booking = require('../modules/vendor/Booking');
const Vendor = require('../modules/vendor/Vendor');
const FollowUp = require('../modules/vendor/FollowUp');
const UserNotification = require('../modules/user/UserNotification');
const { istDateKey, CONFIRMED_STATUSES } = require('./customerId.service');

/*
 * Customer follow-up for a vendor's enquiries.
 *
 * Every enquiry is at one stage: enquiry -> contacted -> quoted -> advance_pending ->
 * advance_received -> confirmed -> completed, or it ended as not_confirmed / cancelled. The stage
 * is worked out from the lead, its current quotation and its booking, never stored, so it cannot
 * drift. It also decides which reminder may be sent: a quotation reminder while the quotation is
 * waiting for a response, an advance reminder while the advance is due. Both end with the week the
 * quotation is valid for.
 */

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const REMINDER_KINDS = ['contact', 'quotation', 'advance', 'reengage'];
const AUTO_HOUR_IST = 11;
// An automatic reminder that could not go out within this time of its slot is dropped, so a
// restart after downtime never sends a burst of old reminders
const AUTO_GRACE_MS = 6 * HOUR_MS;
const SLOT_HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
const MAX_SCHEDULED = 3;
const COOLDOWN_MS = HOUR_MS;

class FollowUpError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.status = status;
    }
}

const money = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN')}`;
const formatDate = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const istTime = (dateKey, hour) => new Date(`${dateKey}T${String(hour).padStart(2, '0')}:00:00+05:30`);
const id = (v) => String(v?._id || v || '');
const receivedOn = (booking) => Math.max(
    Number(booking.paidAmount) || 0,
    (booking.paymentEntries || []).reduce((sum, e) => sum + (Number(e.amount) || 0), 0)
);
const minDate = (dates) => dates.filter(Boolean).map(d => new Date(d)).sort((a, b) => a - b)[0] || null;

// ---------------------------------------------------------------------------------------------
// Stage of an enquiry
// ---------------------------------------------------------------------------------------------

/** The quotation the customer is looking at: the newest one that went out and was not replaced. */
function currentQuote(quotes) {
    return quotes
        .filter(q => !['Draft', 'Superseded', 'Cancelled'].includes(q.status))
        .sort((a, b) => new Date(b.sentAt || b.createdAt) - new Date(a.sentAt || a.createdAt))[0] || null;
}

function currentBooking(bookings, quote) {
    if (quote) return bookings.find(b => id(b.quoteId) === id(quote)) || null;
    return [...bookings].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] || null;
}

/**
 * @param {Object} p
 * @param {Object} p.lead
 * @param {Object|null} p.quote
 * @param {Object|null} p.booking
 * @param {Date|null} p.contactedAt first time the vendor got in touch, when known
 */
function describeStage({ lead, quote, booking, contactedAt, now = new Date() }) {
    const weekFromNow = new Date(now.getTime() + 7 * DAY_MS);
    const eventAhead = new Date(lead.eventDate).getTime() + DAY_MS > now.getTime();
    const end = (stage, reason = null, extra = {}) => ({ stage, reason, reminder: null, ...extra });
    // Not confirmed, but worth another try: a message asking whether they still want to book
    const retry = (reason) => end('not_confirmed', reason, eventAhead ? { reminder: { kind: 'reengage', until: weekFromNow } } : {});

    if (booking) {
        if (booking.status === 'Cancelled') {
            return booking.cancelledBy === 'System' ? retry('advance_not_received') : end('cancelled', booking.cancellationReason || null);
        }
        if (booking.status === 'Completed') return end('completed');
        if (CONFIRMED_STATUSES.includes(booking.status)) return end('confirmed');
        const required = Number(booking.advancePaymentRequired) || 0;
        const received = receivedOn(booking);
        // Quotation without an advance: the vendor confirms the booking themselves
        if (required === 0 && received === 0) return end('advance_received', 'no_advance_required');
        if (received > 0 && received >= required) return end('advance_received');
        if (booking.advanceDueBy && new Date(booking.advanceDueBy) < now) return retry('advance_not_received');
        return end('advance_pending', null, { reminder: { kind: 'advance', until: booking.advanceDueBy ? new Date(booking.advanceDueBy) : weekFromNow } });
    }
    if (['Cancelled', 'Closed', 'Rejected'].includes(lead.status) && quote?.status !== 'Rejected') {
        return end('not_confirmed', { Cancelled: 'customer_cancelled', Closed: 'event_passed', Rejected: 'declined' }[lead.status]);
    }
    if (quote) {
        if (quote.status === 'Rejected') return end('not_confirmed', 'customer_declined');
        if (quote.status === 'Expired' || (quote.validUntil && new Date(quote.validUntil) < now)) return retry('quotation_expired');
        // The customer asked for changes: the next step is the vendor's, so there is nothing to remind
        if (quote.status === 'Revision Requested') return end('quoted', 'revision_requested');
        if (quote.status === 'Accepted') return end('quoted', 'accepted');
        return end('quoted', null, { reminder: { kind: 'quotation', until: quote.validUntil ? new Date(quote.validUntil) : weekFromNow } });
    }
    const stage = contactedAt || ['Contacted', 'Quote Sent'].includes(lead.status) ? 'contacted' : 'enquiry';
    return end(stage, null, eventAhead ? { reminder: { kind: 'contact', until: weekFromNow } } : {});
}

/** Days the automatic reminders go out: some days after the start, and the day before the deadline. */
function autoSlots(kind, from, until) {
    if (!from || !until) return [];
    const offsets = kind === 'advance' ? [1, 3, 5] : [2, 4];
    const days = offsets.map(n => new Date(new Date(from).getTime() + n * DAY_MS));
    days.push(new Date(new Date(until).getTime() - DAY_MS));
    const keys = [...new Set(days.map(istDateKey))].sort();
    return keys.map(k => istTime(k, AUTO_HOUR_IST))
        .filter(t => t.getTime() > new Date(from).getTime() + 12 * HOUR_MS && t < new Date(until));
}

const autoSlotsFor = (state, quote, booking) => {
    if (!['quotation', 'advance'].includes(state.reminder?.kind)) return [];
    const from = state.reminder.kind === 'advance' ? booking.createdAt : (quote.sentAt || quote.createdAt);
    return autoSlots(state.reminder.kind, from, state.reminder.until);
};

/** Everything needed to judge one enquiry. */
async function loadEnquiry(leadId, vendorId) {
    const lead = await Lead.findOne({ _id: leadId, vendorId }).lean();
    if (!lead) return null;
    const [quotes, bookings, calls] = await Promise.all([
        Quote.find({ leadId, vendorId }).lean(),
        Booking.find({ leadId, vendorId }).lean(),
        FollowUp.find({ leadId, vendorId, kind: 'call' }).select('sentAt').sort('sentAt').limit(1).lean()
    ]);
    const quote = currentQuote(quotes);
    const booking = currentBooking(bookings, quote);
    const contactedAt = minDate([lead.dispatch?.firstContactAt, calls[0]?.sentAt]);
    return { lead, quote, booking, quotes, bookings, state: describeStage({ lead, quote, booking, contactedAt }) };
}

// ---------------------------------------------------------------------------------------------
// Reminders
// ---------------------------------------------------------------------------------------------

const PRICE_NOTE = 'A quotation is valid for one week only; after that the price may change or remain the same, based on market conditions.';

function reminderContent(kind, { lead, quote, booking, vendorName }) {
    const service = lead.category || 'event';
    const event = formatDate(lead.eventDate);
    const chat = `/user/chats/${lead.vendorId}`;
    if (kind === 'quotation') {
        return {
            title: `${vendorName} is waiting for your response`,
            message: `Please open your ${service} quotation of ${money(quote.totalAmount)} for ${event} and share your response by ${formatDate(quote.validUntil)}. ${PRICE_NOTE}`,
            type: 'quote', entityType: 'Quote', entityId: quote._id, link: `/user/quotes?quote=${quote._id}`
        };
    }
    if (kind === 'advance') {
        const due = Math.max(0, (Number(booking.advancePaymentRequired) || 0) - receivedOn(booking));
        return {
            title: `Advance payment pending for ${vendorName}`,
            message: `Pay the advance${due > 0 ? ` of ${money(due)}` : ''} directly to ${vendorName}${booking.advanceDueBy ? ` by ${formatDate(booking.advanceDueBy)}` : ''} to confirm your booking for ${event}. ${PRICE_NOTE}`,
            type: 'payment', entityType: 'Booking', entityId: booking._id, link: '/user/bookings'
        };
    }
    if (kind === 'reengage') {
        return {
            title: `Do you still need ${service} for ${event}?`,
            message: `Your quotation from ${vendorName} has expired. Reply in the chat if you would like a new one. ${PRICE_NOTE}`,
            type: 'quote', entityType: 'Lead', entityId: lead._id, link: chat
        };
    }
    return {
        title: `${vendorName} is trying to reach you`,
        message: `It is about your ${service} requirement for ${event}. Please reply in the chat or answer their call so they can prepare your quotation.`,
        type: 'enquiry', entityType: 'Lead', entityId: lead._id, link: chat
    };
}

/** Sends a follow-up that is already recorded as sent, and links the notification to it. */
async function deliver(followUp, { lead, quote, booking }) {
    const skip = async (reason) => {
        await FollowUp.updateOne({ _id: followUp._id }, { $set: { status: 'skipped', sentAt: null, skippedReason: reason } });
        return { sent: false, reason };
    };
    if (!lead.userId) return skip('This enquiry has no customer account to notify');
    const vendor = await Vendor.findById(lead.vendorId).select('businessName status isActive').lean();
    if (!vendor || vendor.status !== 'Approved' || vendor.isActive === false) return skip('Vendor account is not active');

    const content = reminderContent(followUp.kind, { lead, quote, booking, vendorName: vendor.businessName || 'Your vendor' });
    const { createNotification } = require('./notification.service');
    const notification = await createNotification({
        userId: lead.userId,
        title: content.title,
        message: content.message,
        type: content.type,
        entityType: content.entityType,
        entityId: content.entityId,
        customLink: content.link,
        popup: true,
        vendorId: lead.vendorId,
        leadId: lead._id
    });
    if (!notification) return skip('The customer has switched off notifications');

    await FollowUp.updateOne({ _id: followUp._id }, { $set: { notificationId: notification._id, message: content.message } });
    return { sent: true };
}

/** Reminder sent by the vendor right now. The kind always follows the stage of the enquiry. */
async function sendNow(leadId, vendorId) {
    const enquiry = await loadEnquiry(leadId, vendorId);
    if (!enquiry) throw new FollowUpError('Enquiry not found', 404);
    const { reminder } = enquiry.state;
    if (!reminder) throw new FollowUpError('No reminder is needed at this stage');
    const last = await FollowUp.findOne({ leadId, vendorId, kind: { $in: REMINDER_KINDS }, status: 'sent' }).sort('-sentAt').lean();
    if (last && Date.now() - new Date(last.sentAt).getTime() < COOLDOWN_MS) {
        throw new FollowUpError('You sent a reminder less than an hour ago. Please wait before sending another.', 429);
    }
    const followUp = await FollowUp.create({
        vendorId, leadId, quoteId: enquiry.quote?._id || null, bookingId: enquiry.booking?._id || null,
        kind: reminder.kind, mode: 'now', status: 'sent', sentAt: new Date()
    });
    const result = await deliver(followUp, enquiry);
    if (!result.sent) throw new FollowUpError(`Reminder not sent: ${result.reason}`);
    return followUp;
}

/** Reminder for a date and hourly time slot, within the week the quotation or advance is open. */
async function schedule(leadId, vendorId, { date, hour }) {
    const enquiry = await loadEnquiry(leadId, vendorId);
    if (!enquiry) throw new FollowUpError('Enquiry not found', 404);
    const { reminder } = enquiry.state;
    if (!reminder) throw new FollowUpError('No reminder is needed at this stage');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) || !SLOT_HOURS.includes(Number(hour))) {
        throw new FollowUpError('Choose a date and a time slot');
    }
    const at = istTime(date, Number(hour));
    if (isNaN(at.getTime()) || at <= new Date()) throw new FollowUpError('Choose a time that has not passed');
    if (at > reminder.until) {
        throw new FollowUpError(`Reminders are possible until ${formatDate(reminder.until)} only, because the quotation is valid for one week`);
    }
    const open = await FollowUp.find({ leadId, vendorId, status: 'scheduled' }).select('scheduledFor').lean();
    if (open.some(f => new Date(f.scheduledFor).getTime() === at.getTime())) throw new FollowUpError('A reminder is already set for this time');
    if (open.length >= MAX_SCHEDULED) throw new FollowUpError(`You can have up to ${MAX_SCHEDULED} reminders set for one enquiry`);
    return FollowUp.create({
        vendorId, leadId, quoteId: enquiry.quote?._id || null, bookingId: enquiry.booking?._id || null,
        kind: reminder.kind, mode: 'scheduled', status: 'scheduled', scheduledFor: at
    });
}

/** Records that the vendor opened the dial pad for this customer; it counts as getting in touch. */
async function recordCall(lead, vendorId) {
    const now = new Date();
    await FollowUp.create({ vendorId, leadId: lead._id, kind: 'call', mode: 'now', status: 'sent', sentAt: now });
    await require('./leadDispatch.service').markVendorContacted({ leadId: lead._id, vendorId });
    await Lead.updateOne(
        { _id: lead._id, vendorId, status: 'New' },
        { $set: { status: 'Contacted' }, $push: { statusHistory: { status: 'Contacted', note: 'Called the customer', by: 'vendor', at: now } } }
    );
}

// ---------------------------------------------------------------------------------------------
// Background job
// ---------------------------------------------------------------------------------------------

async function sendScheduled(now) {
    const due = await FollowUp.find({ status: 'scheduled', scheduledFor: { $lte: now } }).sort('scheduledFor').limit(50).lean();
    for (const item of due) {
        // Claimed before sending, so it can never go out twice
        const followUp = await FollowUp.findOneAndUpdate(
            { _id: item._id, status: 'scheduled' },
            { $set: { status: 'sent', sentAt: now } },
            { new: true }
        );
        if (!followUp) continue;
        const enquiry = await loadEnquiry(followUp.leadId, followUp.vendorId);
        if (enquiry?.state.reminder?.kind !== followUp.kind) {
            await FollowUp.updateOne({ _id: followUp._id }, { $set: { status: 'skipped', sentAt: null, skippedReason: 'No longer needed: the enquiry moved to another stage' } });
            continue;
        }
        await deliver(followUp, enquiry);
    }
}

async function sendAutomatic(now) {
    const recent = new Date(now.getTime() - 9 * DAY_MS);
    const [quotes, bookings] = await Promise.all([
        Quote.find({ status: { $in: ['Sent', 'Pending'] }, sentAt: { $gte: recent }, validUntil: { $gt: now } }).select('leadId vendorId').lean(),
        Booking.find({ status: 'Pending', advanceDueBy: { $gt: now }, leadId: { $ne: null } }).select('leadId vendorId').lean()
    ]);
    const seen = new Set();
    for (const { leadId, vendorId } of [...quotes, ...bookings]) {
        if (seen.has(id(leadId))) continue;
        seen.add(id(leadId));
        const enquiry = await loadEnquiry(leadId, vendorId);
        if (!enquiry || enquiry.lead.autoFollowUp === false) continue;
        const { state, quote, booking } = enquiry;
        const slot = autoSlotsFor(state, quote, booking).filter(t => t <= now && now - t < AUTO_GRACE_MS).pop();
        if (!slot) continue;

        let followUp;
        try {
            followUp = await FollowUp.create({
                vendorId, leadId, quoteId: quote?._id || null, bookingId: booking?._id || null,
                kind: state.reminder.kind, mode: 'auto', status: 'sent', scheduledFor: slot, sentAt: now,
                autoKey: `${id(quote) || id(booking)}:${state.reminder.kind}:${istDateKey(slot)}`
            });
        } catch (err) {
            if (err.code === 11000) continue; // already handled
            throw err;
        }
        const manual = await FollowUp.exists({
            leadId, vendorId, _id: { $ne: followUp._id }, kind: state.reminder.kind, status: 'sent',
            sentAt: { $gte: new Date(now.getTime() - 12 * HOUR_MS) }
        });
        if (manual) {
            await FollowUp.updateOne({ _id: followUp._id }, { $set: { status: 'skipped', sentAt: null, skippedReason: 'You already sent a reminder that day' } });
            continue;
        }
        await deliver(followUp, enquiry);
    }
}

let running = false;
async function runFollowUps(now = new Date()) {
    if (running) return;
    running = true;
    try {
        await sendScheduled(now);
        await sendAutomatic(now);
    } finally {
        running = false;
    }
}

function startFollowUpJob() {
    return setInterval(() => runFollowUps().catch(err => console.error('Follow-up reminders failed:', err.message)), 60 * 1000);
}

// ---------------------------------------------------------------------------------------------
// Customer side: opening a quotation is the read receipt
// ---------------------------------------------------------------------------------------------

/** Counts an opening. Views within a minute (details, then the full sheet) are one opening. */
async function recordQuoteOpened(quoteId, userId) {
    const now = new Date();
    await Quote.updateOne(
        { _id: quoteId, userId, $or: [{ lastOpenedAt: null }, { lastOpenedAt: { $lt: new Date(now.getTime() - 60 * 1000) } }] },
        { $inc: { openCount: 1 }, $set: { lastOpenedAt: now }, $push: { opens: { $each: [now], $slice: -50 } } },
        { timestamps: false }
    );
    await Quote.updateOne({ _id: quoteId, userId, firstOpenedAt: null }, { $set: { firstOpenedAt: now } }, { timestamps: false });
    await UserNotification.updateMany(
        { userId, entityType: 'Quote', entityId: quoteId, isRead: false },
        { $set: { isRead: true, readAt: now } }
    );
}

module.exports = {
    REMINDER_KINDS,
    SLOT_HOURS,
    FollowUpError,
    receivedOn,
    minDate,
    currentQuote,
    currentBooking,
    describeStage,
    autoSlotsFor,
    loadEnquiry,
    sendNow,
    schedule,
    recordCall,
    runFollowUps,
    startFollowUpJob,
    recordQuoteOpened
};
