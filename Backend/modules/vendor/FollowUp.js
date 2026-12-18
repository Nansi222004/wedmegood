const mongoose = require('mongoose');

// One contact with a customer about an enquiry: a phone call the vendor started, or a reminder
// (sent now, scheduled by the vendor for a date and time, or sent automatically).
const followUpSchema = new mongoose.Schema({
    vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true },
    leadId: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead', required: true, index: true },
    quoteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Quote', default: null },
    bookingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', default: null },
    // call: vendor opened the dial pad. The reminder kinds follow the stage of the enquiry.
    kind: { type: String, enum: ['call', 'contact', 'quotation', 'advance', 'reengage'], required: true },
    mode: { type: String, enum: ['now', 'scheduled', 'auto'], default: 'now' },
    status: { type: String, enum: ['scheduled', 'sent', 'skipped', 'cancelled'], default: 'sent' },
    scheduledFor: { type: Date, default: null },
    sentAt: { type: Date, default: null },
    skippedReason: { type: String, default: '' },
    message: { type: String, default: '' },
    // The notification the customer received: its readAt is the read receipt
    notificationId: { type: mongoose.Schema.Types.ObjectId, ref: 'UserNotification', default: null },
    // One automatic reminder per quotation and day, even if the server restarts
    autoKey: { type: String }
}, { timestamps: true });

followUpSchema.index({ vendorId: 1, createdAt: -1 });
followUpSchema.index({ status: 1, scheduledFor: 1 });
followUpSchema.index({ autoKey: 1 }, { unique: true, sparse: true });

module.exports = mongoose.models.FollowUp || mongoose.model('FollowUp', followUpSchema);
