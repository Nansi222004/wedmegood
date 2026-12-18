const mongoose = require('mongoose');
const Lead = require('./Lead');
const Quote = require('./Quote');
const Booking = require('./Booking');
const FollowUp = require('./FollowUp');
const UserNotification = require('../user/UserNotification');
const followUps = require('../../services/followUp.service');

const { REMINDER_KINDS, FollowUpError, receivedOn, minDate } = followUps;
const DAY_MS = 24 * 60 * 60 * 1000;

const isId = (v) => mongoose.Types.ObjectId.isValid(String(v || ''));
const id = (v) => String(v?._id || v || '');
const digits = (v) => String(v || '').replace(/\D/g, '');
const groupBy = (list, key) => {
    const map = new Map();
    for (const item of list) {
        const k = id(item[key]);
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(item);
    }
    return map;
};

const sendError = (res, err, next) => (err instanceof FollowUpError
    ? res.status(err.status).json({ success: false, message: err.message })
    : next(err));

const REMINDER_LABEL = {
    contact: 'Message to the customer',
    quotation: 'Quotation reminder',
    advance: 'Advance payment reminder',
    reengage: 'Follow-up after expiry'
};

/** One enquiry as the Enquiries and Follow-up screens show it. */
function buildRow({ lead, quotes, bookings, leadFollowUps, notificationById, now }) {
    const quote = followUps.currentQuote(quotes);
    const booking = followUps.currentBooking(bookings, quote);
    const calls = leadFollowUps.filter(f => f.kind === 'call');
    const contactedAt = minDate([lead.dispatch?.firstContactAt, ...calls.map(c => c.sentAt), quote?.sentAt]);
    const state = followUps.describeStage({ lead, quote, booking, contactedAt, now });

    const reminders = leadFollowUps
        .filter(f => REMINDER_KINDS.includes(f.kind) && f.status === 'sent')
        .sort((a, b) => new Date(b.sentAt) - new Date(a.sentAt));
    const noteOf = (f) => notificationById.get(id(f.notificationId));
    const unopened = reminders.filter(f => noteOf(f) && !noteOf(f).isRead).length;
    const lastReminder = reminders[0];

    const scheduled = leadFollowUps.filter(f => f.status === 'scheduled').sort((a, b) => new Date(a.scheduledFor) - new Date(b.scheduledFor));
    const autoOn = lead.autoFollowUp !== false;
    const nextAuto = autoOn ? followUps.autoSlotsFor(state, quote, booking).find(t => t > now) : null;
    const nextFollowUp = [
        ...(scheduled[0] ? [{ at: new Date(scheduled[0].scheduledFor), mode: 'scheduled' }] : []),
        ...(nextAuto ? [{ at: nextAuto, mode: 'auto' }] : [])
    ].sort((a, b) => a.at - b.at)[0] || null;

    const respondedAt = quote
        ? (quote.status === 'Revision Requested' ? quote.revisionRequest?.requestedAt : (quote.acceptedAt || quote.rejectedAt)) || null
        : null;
    const received = booking ? receivedOn(booking) : 0;
    const firstPayment = minDate((booking?.paymentEntries || []).map(e => e.paidOn));
    const lastCall = calls.map(c => c.sentAt).sort((a, b) => new Date(b) - new Date(a))[0];

    const activity = [
        { label: 'Enquiry received', at: lead.createdAt },
        { label: 'You called the customer', at: lastCall },
        { label: 'Quotation sent', at: quote && (quote.sentAt || quote.createdAt) },
        { label: 'Quotation opened', at: quote?.lastOpenedAt },
        { label: 'Changes requested', at: quote?.status === 'Revision Requested' ? respondedAt : null },
        { label: 'Quotation accepted', at: quote?.acceptedAt },
        { label: 'Quotation declined', at: quote?.rejectedAt },
        { label: lastReminder ? `${REMINDER_LABEL[lastReminder.kind]} sent` : '', at: lastReminder?.sentAt },
        ...reminders.map(noteOf).map(n => ({ label: 'Your message was opened', at: n?.readAt })),
        { label: 'Payment recorded', at: firstPayment },
        { label: 'Booking confirmed', at: booking?.confirmedAt },
        { label: booking?.cancelledBy === 'System' ? 'Advance not received in time' : 'Booking cancelled', at: booking?.cancelledAt }
    ].filter(a => a.at).sort((a, b) => new Date(b.at) - new Date(a.at));

    const dueSoon = state.stage === 'advance_pending' && state.reminder && state.reminder.until - now < 2 * DAY_MS;
    const recentOpens = (quote?.opens || []).filter(o => now - new Date(o) < 3 * DAY_MS).length;

    return {
        ...lead,
        customerId: booking?.customerId || null,
        stage: state.stage,
        stageReason: state.reason,
        contactedAt,
        callCount: calls.length,
        quote: quote ? {
            _id: quote._id,
            number: quote.quotationNumber,
            total: quote.totalAmount,
            sentAt: quote.sentAt || quote.createdAt,
            validUntil: quote.validUntil || null,
            status: quote.status,
            respondedAt,
            openCount: quote.openCount || 0,
            lastOpenedAt: quote.lastOpenedAt || null
        } : null,
        advance: {
            required: Number(booking?.advancePaymentRequired ?? quote?.advancePaymentAmount) || 0,
            received,
            percent: booking?.totalPrice ? Math.round((received / booking.totalPrice) * 100) : null,
            receivedAt: firstPayment,
            dueBy: booking?.advanceDueBy || null
        },
        booking: booking ? { _id: booking._id, status: booking.status, confirmedAt: booking.confirmedAt || null, totalPrice: booking.totalPrice } : null,
        reminder: state.reminder,
        nextFollowUp,
        scheduled: scheduled.map(f => ({ _id: f._id, at: f.scheduledFor })),
        autoFollowUp: autoOn,
        reminders: {
            sent: reminders.length,
            unopened,
            lastSentAt: lastReminder?.sentAt || null,
            lastOpenedAt: (lastReminder && noteOf(lastReminder)?.readAt) || null
        },
        lastActivity: activity[0] || null,
        needsAction: ['enquiry', 'contacted', 'advance_received'].includes(state.stage)
            || state.reason === 'revision_requested' || Boolean(dueSoon),
        hot: state.stage === 'advance_pending' || (state.stage === 'quoted' && recentOpens >= 2)
    };
}

// @desc    All enquiries with their stage, quotation, advance and follow-up state.
//          q matches customer ID, name, phone number, venue or service.
// @route   GET /api/vendor/enquiries?q=
// @access  Private (Vendor)
exports.listEnquiries = async (req, res, next) => {
    try {
        const vendorId = req.vendor._id;
        const { loadLeadsForVendor } = require('./vendorController');
        const [leads, quotes, bookings, allFollowUps, notifications] = await Promise.all([
            loadLeadsForVendor(vendorId),
            Quote.find({ vendorId })
                .select('leadId quotationNumber totalAmount advancePaymentAmount sentAt createdAt validUntil status openCount opens lastOpenedAt acceptedAt rejectedAt revisionRequest').lean(),
            Booking.find({ vendorId, leadId: { $ne: null } })
                .select('leadId quoteId status customerId confirmedAt createdAt cancelledAt cancelledBy cancellationReason totalPrice paidAmount paymentEntries advancePaymentRequired advanceDueBy').lean(),
            FollowUp.find({ vendorId }).lean(),
            UserNotification.find({ vendorId }).select('isRead readAt').lean()
        ]);
        const quotesOf = groupBy(quotes, 'leadId');
        const bookingsOf = groupBy(bookings, 'leadId');
        const followUpsOf = groupBy(allFollowUps, 'leadId');
        const notificationById = new Map(notifications.map(n => [id(n), n]));
        const now = new Date();

        let rows = leads.map(({ lead, phone }) => ({
            phone,
            row: buildRow({
                lead,
                quotes: quotesOf.get(id(lead)) || [],
                bookings: bookingsOf.get(id(lead)) || [],
                leadFollowUps: followUpsOf.get(id(lead)) || [],
                notificationById,
                now
            })
        }));

        const q = String(req.query.q || '').trim().toLowerCase().slice(0, 80);
        if (q) {
            const number = digits(q);
            const isPhone = number.length >= 3 && /^[\d\s+()-]+$/.test(q);
            rows = rows.filter(({ row, phone }) =>
                [row.customerId, row.customerName, row.eventLocation, row.category].some(v => String(v || '').toLowerCase().includes(q))
                || (isPhone && digits(phone).includes(number)));
        }
        res.status(200).json({ success: true, data: rows.map(r => r.row), serverTime: now });
    } catch (err) {
        next(err);
    }
};

const ownLead = async (req, res) => {
    const lead = isId(req.params.id) ? await Lead.findOne({ _id: req.params.id, vendorId: req.vendor._id }).lean() : null;
    if (!lead) res.status(404).json({ success: false, message: 'Enquiry not found' });
    return lead;
};

// @desc    The requirement form the customer filled in, for this vendor's service
// @route   GET /api/vendor/enquiries/:id/requirement
// @access  Private (Vendor)
exports.getRequirement = async (req, res, next) => {
    try {
        const lead = await ownLead(req, res);
        if (!lead) return;
        const Enquiry = require('../user/Enquiry');
        const form = lead.enquiryId ? await Enquiry.findById(lead.enquiryId).lean() : null;
        const { vendorCanViewPhotos } = require('../../services/referencePhoto.service');
        const canView = vendorCanViewPhotos(lead, lead.vendorId);
        const eventType = form?.eventType === 'Other' && form.eventTypeOther ? form.eventTypeOther : form?.eventType;
        // The customer's other services and total budget concern their other vendors, so they are left out
        res.status(200).json({
            success: true,
            data: {
                customerName: form?.contactName || lead.customerName,
                eventType: eventType || lead.eventType,
                eventDate: lead.eventDate,
                eventTime: form?.eventTime || '',
                venueName: form?.venueName || '',
                venueAddress: form?.venueAddress || lead.eventLocation || '',
                city: form?.city || lead.city || '',
                district: form?.district || lead.district || '',
                state: form?.state || '',
                pincode: form?.pincode || lead.pincode || '',
                venueType: lead.venueType,
                guestCount: form?.guestCount || lead.guestCount || 0,
                service: lead.category || '',
                budget: lead.budget || 0,
                requirements: lead.requirements || '',
                message: lead.message || '',
                notes: form?.notes || '',
                submittedAt: form?.createdAt || lead.createdAt,
                photos: [
                    ...(canView ? (lead.referencePhotoIds || []).map(p => `/vendor/leads/${lead._id}/photos/${p}`) : []),
                    ...(lead.referencePhotos || [])
                ]
            }
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Every contact with the customer, with date and time, and when messages were opened
// @route   GET /api/vendor/enquiries/:id/history
// @access  Private (Vendor)
exports.getHistory = async (req, res, next) => {
    try {
        const lead = await ownLead(req, res);
        if (!lead) return;
        const vendorId = req.vendor._id;
        const Conversation = require('./Conversation');
        const Message = require('./Message');
        const [quotes, bookings, items, notifications, conversation] = await Promise.all([
            Quote.find({ leadId: lead._id, vendorId, status: { $ne: 'Draft' } }).lean(),
            Booking.find({ leadId: lead._id, vendorId }).lean(),
            FollowUp.find({ leadId: lead._id, vendorId }).lean(),
            UserNotification.find({ vendorId, leadId: lead._id }).select('isRead readAt poppedAt entityType entityId').lean(),
            lead.userId ? Conversation.findOne({ userId: lead.userId, vendorId }).select('_id').lean() : null
        ]);
        const messages = conversation
            ? await Message.find({ conversationId: conversation._id, senderRole: { $in: ['User', 'Vendor'] }, createdAt: { $gte: lead.createdAt } })
                .select('senderRole text type createdAt').sort('-createdAt').limit(50).lean()
            : [];
        const receipt = (n) => (n ? { openedAt: n.isRead ? n.readAt : null, deliveredAt: n.poppedAt || null } : null);
        const reminderNotes = new Set(items.map(f => id(f.notificationId)));

        const entries = [
            { type: 'enquiry', title: 'Enquiry received', detail: lead.category || '', at: lead.createdAt },
            { type: 'enquiry', title: 'You took this enquiry', at: lead.dispatch?.acceptedAt }
        ];
        for (const f of items) {
            const label = REMINDER_LABEL[f.kind];
            if (f.kind === 'call') {
                entries.push({ type: 'call', title: 'You called the customer', at: f.sentAt });
            } else if (f.status === 'sent') {
                entries.push({
                    type: 'reminder', title: label, at: f.sentAt,
                    detail: { auto: 'Sent automatically', scheduled: 'Scheduled by you', now: 'Sent by you' }[f.mode],
                    receipt: receipt(notifications.find(n => id(n) === id(f.notificationId)))
                });
            } else if (f.status === 'scheduled') {
                entries.push({ type: 'upcoming', title: `${label} set`, at: f.scheduledFor, followUpId: f._id });
            } else if (f.status === 'skipped') {
                entries.push({ type: 'skipped', title: `${label} not sent`, detail: f.skippedReason, at: f.updatedAt });
            }
        }
        for (const q of quotes) {
            entries.push({
                type: 'quote', title: `Quotation ${q.quotationNumber} sent`, at: q.sentAt || q.createdAt,
                detail: `₹${(q.totalAmount || 0).toLocaleString('en-IN')}`,
                receipt: receipt(notifications.find(n => id(n.entityId) === id(q) && !reminderNotes.has(id(n))))
            });
            for (const at of q.opens || []) entries.push({ type: 'opened', title: 'Customer opened the quotation', at });
            entries.push(
                { type: 'customer', title: 'Customer asked for changes', detail: q.revisionRequest?.note, at: q.revisionRequest?.requestedAt },
                { type: 'customer', title: 'Customer accepted the quotation', at: q.acceptedAt },
                { type: 'customer', title: 'Customer declined the quotation', at: q.rejectedAt }
            );
        }
        for (const b of bookings) {
            const lapsed = b.cancelledBy === 'System';
            for (const p of b.paymentEntries || []) {
                entries.push({ type: 'payment', title: `₹${p.amount.toLocaleString('en-IN')} received (${p.mode})`, detail: p.note, at: p.createdAt || p.paidOn });
            }
            entries.push({ type: 'booking', title: 'Booking confirmed', detail: b.customerId || '', at: b.confirmedAt });
            entries.push({
                type: 'cancelled',
                title: lapsed ? 'Not confirmed: advance not received' : `Booking cancelled by ${b.cancelledBy === 'User' ? 'the customer' : String(b.cancelledBy || '').toLowerCase()}`,
                detail: lapsed ? '' : b.cancellationReason,
                at: b.cancelledAt
            });
        }
        for (const m of messages) {
            const fromCustomer = m.senderRole === 'User';
            entries.push({
                type: fromCustomer ? 'customer' : 'chat',
                title: fromCustomer ? 'Message from the customer' : 'Your chat message',
                detail: m.text ? m.text.slice(0, 160) : `(${m.type})`,
                at: m.createdAt
            });
        }
        res.status(200).json({ success: true, data: entries.filter(e => e.at).sort((a, b) => new Date(b.at) - new Date(a.at)) });
    } catch (err) {
        next(err);
    }
};

// @desc    The customer's number for the dial pad. Lists stay masked; the number is handed out only
//          here, and every call is recorded in the follow-up history.
// @route   POST /api/vendor/enquiries/:id/call
// @access  Private (Vendor)
exports.callCustomer = async (req, res, next) => {
    try {
        const lead = await ownLead(req, res);
        if (!lead) return;
        if (['Cancelled', 'Closed', 'Rejected'].includes(lead.status)) {
            return res.status(400).json({ success: false, message: 'This enquiry is closed, so the customer can no longer be called' });
        }
        const phone = digits(lead.phone);
        if (phone.length < 10) {
            return res.status(400).json({ success: false, message: 'The customer has not given a phone number. Please use the chat.' });
        }
        await followUps.recordCall(lead, req.vendor._id);
        res.status(200).json({ success: true, data: { phone: phone.length === 10 ? `+91${phone}` : `+${phone}` } });
    } catch (err) {
        next(err);
    }
};

// @desc    Send the reminder that fits the current stage, now
// @route   POST /api/vendor/enquiries/:id/remind
// @access  Private (Vendor)
exports.remindNow = async (req, res, next) => {
    try {
        if (!await ownLead(req, res)) return;
        const sent = await followUps.sendNow(req.params.id, req.vendor._id);
        res.status(200).json({ success: true, message: `${REMINDER_LABEL[sent.kind]} sent to the customer` });
    } catch (err) {
        sendError(res, err, next);
    }
};

// @desc    Set a reminder for a date and time slot
// @route   POST /api/vendor/enquiries/:id/follow-ups   body: { date: 'YYYY-MM-DD', hour: 9-20 }
// @access  Private (Vendor)
exports.scheduleFollowUp = async (req, res, next) => {
    try {
        if (!await ownLead(req, res)) return;
        const followUp = await followUps.schedule(req.params.id, req.vendor._id, { date: req.body?.date, hour: req.body?.hour });
        res.status(201).json({ success: true, message: 'Reminder set', data: followUp });
    } catch (err) {
        sendError(res, err, next);
    }
};

// @desc    Remove a reminder that has not gone out yet
// @route   DELETE /api/vendor/enquiries/:id/follow-ups/:followUpId
// @access  Private (Vendor)
exports.cancelFollowUp = async (req, res, next) => {
    try {
        const done = isId(req.params.id) && isId(req.params.followUpId) && await FollowUp.findOneAndUpdate(
            { _id: req.params.followUpId, leadId: req.params.id, vendorId: req.vendor._id, status: 'scheduled' },
            { $set: { status: 'cancelled' } }
        );
        if (!done) return res.status(404).json({ success: false, message: 'This reminder was already sent or removed' });
        res.status(200).json({ success: true, message: 'Reminder removed' });
    } catch (err) {
        next(err);
    }
};

// @desc    Switch automatic reminders on or off for one enquiry
// @route   PUT /api/vendor/enquiries/:id/auto-follow-up   body: { enabled }
// @access  Private (Vendor)
exports.setAutoFollowUp = async (req, res, next) => {
    try {
        if (!await ownLead(req, res)) return;
        const enabled = req.body?.enabled === true;
        await Lead.updateOne({ _id: req.params.id, vendorId: req.vendor._id }, { $set: { autoFollowUp: enabled } });
        res.status(200).json({ success: true, message: `Automatic reminders ${enabled ? 'on' : 'off'}`, data: { enabled } });
    } catch (err) {
        next(err);
    }
};

// @desc    What still has to be bought for confirmed events from today onwards
// @route   GET /api/vendor/pending-purchases
// @access  Private (Vendor)
exports.getPendingPurchases = async (req, res, next) => {
    try {
        const vendorId = req.vendor._id;
        const EventWorkspace = require('../operations/EventWorkspace');
        const PurchaseRequest = require('../operations/PurchaseRequest');
        const WorkspaceTask = require('../operations/WorkspaceTask');
        const { istDateKey } = require('../../services/customerId.service');

        await require('../../services/operations.service').syncWorkspaces(vendorId);
        const startOfToday = new Date(`${istDateKey(new Date())}T00:00:00+05:30`);
        const upcoming = await Booking.find({ vendorId, status: { $in: ['Confirmed', 'In Progress'] }, eventDate: { $gte: startOfToday } }).select('_id').lean();
        const events = await EventWorkspace.find({ bookingId: { $in: upcoming.map(b => b._id) } })
            .select('title eventDate venue bookingId').sort('eventDate').lean();
        const ids = events.map(e => e._id);
        const [requests, tasks] = await Promise.all([
            PurchaseRequest.find({ vendorId, workspaceId: { $in: ids }, status: { $in: ['Requested', 'Approved'] } })
                .select('workspaceId number items neededBy status').sort('neededBy').lean(),
            WorkspaceTask.find({ vendorId, workspaceId: { $in: ids }, purchaseNeeded: true, status: { $nin: ['Completed', 'Verified'] } })
                .select('workspaceId title quantity unit deadline').sort('deadline').lean()
        ]);
        const data = events.map(e => ({
            eventId: e._id,
            bookingId: e.bookingId,
            title: e.title,
            eventDate: e.eventDate,
            venue: e.venue,
            purchases: [
                ...requests.filter(r => id(r.workspaceId) === id(e)).map(r => ({
                    _id: r._id, number: r.number, status: r.status, neededBy: r.neededBy,
                    items: r.items.map(i => ({ name: i.name, quantity: i.quantity, unit: i.unit }))
                })),
                ...tasks.filter(t => id(t.workspaceId) === id(e)).map(t => ({
                    _id: t._id, number: '', status: 'To buy', neededBy: t.deadline,
                    items: [{ name: t.title, quantity: t.quantity, unit: t.unit }]
                }))
            ]
        })).filter(e => e.purchases.length > 0);
        res.status(200).json({ success: true, data });
    } catch (err) {
        next(err);
    }
};

// @desc    Today's weather in the vendor's city, and the days ahead
// @route   GET /api/vendor/weather
// @access  Private (Vendor)
exports.getWeather = async (req, res, next) => {
    try {
        const { getWeatherToday } = require('../../services/weather.service');
        res.status(200).json({ success: true, data: await getWeatherToday(req.vendor.city) });
    } catch (err) {
        next(err);
    }
};
