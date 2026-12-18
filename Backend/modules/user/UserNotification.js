const mongoose = require('mongoose');

const userNotificationSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'User ID is required'],
    index: true
  },
  title: {
    type: String,
    required: [true, 'Notification title is required'],
    trim: true,
    maxlength: [150, 'Title cannot exceed 150 characters']
  },
  message: {
    type: String,
    required: [true, 'Notification message is required'],
    trim: true,
    maxlength: [1000, 'Message cannot exceed 1000 characters']
  },
  type: {
    type: String,
    enum: ['booking', 'quote', 'payment', 'planning', 'family', 'review', 'complaint', 'reminder', 'enquiry', 'system'],
    default: 'system',
    index: true
  },
  entityType: {
    type: String,
    enum: ['Booking', 'Quote', 'Payment', 'Lead', 'Enquiry', 'Review', 'Complaint', 'FamilyGroup', 'EInvite', 'ChecklistTask', 'TimelineEvent', 'Budget', 'General'],
    default: 'General'
  },
  entityId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null
  },
  link: {
    type: String,
    default: '',
    trim: true
  },
  isRead: {
    type: Boolean,
    default: false,
    index: true
  },
  readAt: {
    type: Date,
    default: null
  },
  // Shown as a message pop-up in the customer app; poppedAt is when it appeared on screen
  popup: {
    type: Boolean,
    default: false
  },
  poppedAt: {
    type: Date,
    default: null
  },
  // Messages a vendor sent about an enquiry: lets that vendor see when theirs was opened
  vendorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Vendor',
    default: null
  },
  leadId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Lead',
    default: null
  }
}, {
  timestamps: true
});

userNotificationSchema.index({ userId: 1, isRead: 1, createdAt: -1 });
userNotificationSchema.index({ userId: 1, createdAt: -1 });
userNotificationSchema.index({ vendorId: 1, leadId: 1 });

module.exports = mongoose.models.UserNotification || mongoose.model('UserNotification', userNotificationSchema);
