const CustomerIdCounter = require('../modules/vendor/CustomerIdCounter');

// A customer ID exists only for a confirmed booking (advance paid)
const CONFIRMED_STATUSES = ['Confirmed', 'In Progress', 'Completed'];

// Event dates are calendar days in India, whether stored as UTC or local midnight
const istDateKey = (date) => new Date(new Date(date).getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);

/** Next ID for an event date: 10 Nov 2026 -> 20261110-C001, then C002... */
async function nextCustomerId(eventDate) {
    const day = istDateKey(eventDate).replace(/-/g, '');
    const counter = await CustomerIdCounter.findOneAndUpdate(
        { _id: day },
        { $inc: { seq: 1 } },
        { upsert: true, new: true }
    );
    return `${day}-C${String(counter.seq).padStart(3, '0')}`;
}

/** Bookings confirmed before customer IDs existed get theirs, oldest first. Safe to run repeatedly. */
async function backfillCustomerIds() {
    const Booking = require('../modules/vendor/Booking');
    const missing = await Booking.find({ status: { $in: CONFIRMED_STATUSES }, customerId: { $exists: false } })
        .select('_id eventDate').sort('createdAt').lean();
    for (const b of missing) {
        if (!b.eventDate) continue;
        await Booking.updateOne({ _id: b._id, customerId: { $exists: false } }, { $set: { customerId: await nextCustomerId(b.eventDate) } });
    }
    if (missing.length) console.log(`Customer IDs created for ${missing.length} existing booking(s)`);
}

module.exports = { CONFIRMED_STATUSES, istDateKey, nextCustomerId, backfillCustomerIds };
