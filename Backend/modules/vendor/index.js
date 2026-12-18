const express = require('express');
const { upload } = require('../../utils/cloudinary');
const { createFcmTokenHandlers } = require('../../utils/fcmTokenHandlers');
const {
    register,
    login,
    sendRegistrationOtp,
    verifyRegistrationOtp,
    loginWithOtp,
    updateOnboarding,
    getMe,
    uploadMedia,
    uploadMultipleMedia,
    uploadPublicMedia,
    uploadPublicMultipleMedia,
    getStats,
    getLeads,
    getLeadById,
    updateLeadStatus,
    getBookings,
    getBookingById,
    getReviews,
    replyToReview,
    getNotifications,
    markNotificationRead,
    createSubscriptionOrder,
    verifySubscriptionPayment,
    getSubscriptionPlans,
    getEarningsSummary,
    getQuotes,
    createQuote,
    updateQuote,
    deleteQuote,
    getQuotePdf,
    getConversations,
    getMessages,
    sendMessage,
    getSupportTickets,
    createSupportTicket,
    deactivateAccount,
    changePassword,

    updateSettings,

    getDashboardBanners,
    updateBookingStatus,
    setBookingFinalAmount,
    addBookingPaymentEntry,
    deleteBookingPaymentEntry,
    updatePortfolio,
    createBooking,
    getServices,
    createService,
    updateService,
    deleteService,
    getDynamicVendorServices,
    createDynamicVendorService,
    getProfileProgress,
    uploadMissingDocuments,
    requestApproval,
    getVendorInventory,
    createInventoryItem,
    updateInventoryItem,
    deleteInventoryItem,
    getBlockedDates,
    addBlockedDate,
    removeBlockedDate
} = require('./vendorController');


const router = express.Router();

const { protectVendor, requireSubscription, requireVendorApproval } = require('../../middleware/auth.middleware');

router.post('/register', register);
router.post('/login', login);
router.post('/send-otp', sendRegistrationOtp);
router.post('/verify-otp', verifyRegistrationOtp);
router.post('/login-otp', loginWithOtp);
router.get('/me', protectVendor, getMe);
router.get('/banners', protectVendor, getDashboardBanners);
router.post('/upload', protectVendor, upload.single('file'), uploadMedia);
router.post('/upload-multiple', protectVendor, upload.array('files', 25), uploadMultipleMedia);

// Public upload routes for registration
router.post('/upload/public', upload.single('file'), uploadPublicMedia);
router.post('/upload-multiple/public', upload.array('files', 25), uploadPublicMultipleMedia);
router.put('/onboarding/:step', protectVendor, updateOnboarding);
router.put('/settings', protectVendor, updateSettings);
router.put('/settings/password', protectVendor, changePassword);
router.put('/settings/deactivate', protectVendor, deactivateAccount);


router.put('/portfolio', protectVendor, updatePortfolio);

// Services
router.get('/services', protectVendor, getServices);
router.post('/services', protectVendor, upload.fields([
    { name: 'coverImage', maxCount: 1 },
    { name: 'gallery', maxCount: 10 }
]), createService);
router.put('/services/:id', protectVendor, upload.fields([
    { name: 'coverImage', maxCount: 1 },
    { name: 'gallery', maxCount: 10 }
]), updateService);
router.delete('/services/:id', protectVendor, deleteService);

// Dynamic Services
router.get('/dynamic-services', protectVendor, getDynamicVendorServices);
router.post('/dynamic-services', protectVendor, upload.fields([
    { name: 'images', maxCount: 15 },
    { name: 'videos', maxCount: 5 },
    { name: 'documents', maxCount: 5 }
]), createDynamicVendorService);

// Stats & Analytics
router.get('/stats', protectVendor, requireSubscription, requireVendorApproval, getStats);

// Financials, Wallet, Earnings & Withdrawals
router.get('/earnings/chart', protectVendor, require('./earningsChart.controller').getEarningsChart);
const withdrawalRoutes = require('./withdrawal.routes');
router.use('/', withdrawalRoutes);

// Leads
router.get('/leads', protectVendor, requireSubscription, requireVendorApproval, getLeads);
router.get('/leads/:id', protectVendor, requireSubscription, requireVendorApproval, getLeadById);
router.put('/leads/:id', protectVendor, requireSubscription, requireVendorApproval, updateLeadStatus);

// Lead offers (the buzzer), insights, service area and suspicious-lead reports
const leadOffers = require('./leadOffer.controller');
router.get('/lead-offers/active', protectVendor, requireSubscription, requireVendorApproval, leadOffers.getActiveOffers);
router.get('/lead-offers/reasons', protectVendor, leadOffers.getDeclineReasons);
router.post('/lead-offers/:id/ack', protectVendor, requireSubscription, requireVendorApproval, leadOffers.acknowledgeOffer);
router.post('/lead-offers/:id/accept', protectVendor, requireSubscription, requireVendorApproval, leadOffers.acceptOffer);
router.post('/lead-offers/:id/decline', protectVendor, requireSubscription, requireVendorApproval, leadOffers.declineOffer);
router.get('/lead-insights', protectVendor, leadOffers.getLeadInsights);
router.get('/lead-settings', protectVendor, leadOffers.getLeadSettings);
router.put('/lead-settings', protectVendor, leadOffers.updateLeadSettings);
router.post('/leads/:id/report', protectVendor, requireSubscription, requireVendorApproval, leadOffers.reportLead);
router.get('/leads/:id/photos/:photoId', protectVendor, requireSubscription, requireVendorApproval, leadOffers.getLeadPhoto);

// Enquiries & bookings: each enquiry with its stage, requirement form, call and follow-ups
const enquiries = require('./enquiries.controller');
const operational = [protectVendor, requireSubscription, requireVendorApproval];
router.get('/enquiries', operational, enquiries.listEnquiries);
router.get('/enquiries/:id/requirement', operational, enquiries.getRequirement);
router.get('/enquiries/:id/history', operational, enquiries.getHistory);
router.post('/enquiries/:id/call', operational, enquiries.callCustomer);
router.post('/enquiries/:id/remind', operational, enquiries.remindNow);
router.post('/enquiries/:id/follow-ups', operational, enquiries.scheduleFollowUp);
router.delete('/enquiries/:id/follow-ups/:followUpId', operational, enquiries.cancelFollowUp);
router.put('/enquiries/:id/auto-follow-up', operational, enquiries.setAutoFollowUp);
router.get('/pending-purchases', operational, enquiries.getPendingPurchases);
router.get('/weather', operational, enquiries.getWeather);

// Complaints about the vendor: their side of the story and appeals (available even without a subscription)
const vendorComplaints = require('./complaint.controller');
router.get('/complaints', protectVendor, vendorComplaints.listComplaints);
router.post('/complaints/:id/respond', protectVendor, vendorComplaints.respond);
router.post('/complaints/:id/appeal', protectVendor, vendorComplaints.appeal);
// The vendor's money notebook (+ button): expenditures and payments
const money = require('./money.controller');
router.get('/money', protectVendor, money.listEntries);
router.post('/money', protectVendor, money.createEntry);
router.put('/money/:id', protectVendor, money.updateEntry);
router.delete('/money/:id', protectVendor, money.deleteEntry);

// The vendor's own to-do list (dashboard Tasks)
const todos = require('./todo.controller');
router.get('/todos', protectVendor, todos.listTodos);
router.post('/todos', protectVendor, todos.createTodo);
router.put('/todos/:id', protectVendor, todos.updateTodo);
router.delete('/todos/:id', protectVendor, todos.deleteTodo);

// Vendors report customer behaviour; confirmed reports are shown to other vendors
const customerReports = require('./customerReport.controller');
router.get('/customer-reports', protectVendor, customerReports.myReports);
router.post('/customer-reports', protectVendor, customerReports.createReport);
router.get('/leads/:id/customer-conduct', protectVendor, customerReports.leadCustomerConduct);

// Quotes
router.get('/quotes', protectVendor, requireSubscription, requireVendorApproval, getQuotes);
router.post('/quotes', protectVendor, requireSubscription, requireVendorApproval, createQuote);
router.get('/quotes/:id/pdf', protectVendor, requireSubscription, requireVendorApproval, getQuotePdf);
router.put('/quotes/:id', protectVendor, requireSubscription, requireVendorApproval, updateQuote);
router.delete('/quotes/:id', protectVendor, requireSubscription, requireVendorApproval, deleteQuote);

// Bookings
router.get('/bookings', protectVendor, requireSubscription, requireVendorApproval, getBookings);
router.get('/bookings/:id', protectVendor, requireSubscription, requireVendorApproval, getBookingById);
router.post('/bookings', protectVendor, requireSubscription, requireVendorApproval, createBooking);
router.put('/bookings/:id/status', protectVendor, requireSubscription, requireVendorApproval, updateBookingStatus);
// Finalised amount and payments received outside the app (reference entries)
router.put('/bookings/:id/final-amount', protectVendor, requireSubscription, requireVendorApproval, setBookingFinalAmount);
router.post('/bookings/:id/payment-entries', protectVendor, requireSubscription, requireVendorApproval, addBookingPaymentEntry);
router.delete('/bookings/:id/payment-entries/:entryId', protectVendor, requireSubscription, requireVendorApproval, deleteBookingPaymentEntry);

// Calendar Blocked Dates
router.get('/calendar/blocked-dates', protectVendor, requireSubscription, requireVendorApproval, getBlockedDates);
router.post('/calendar/blocked-dates', protectVendor, requireSubscription, requireVendorApproval, addBlockedDate);
router.delete('/calendar/blocked-dates/:date', protectVendor, requireSubscription, requireVendorApproval, removeBlockedDate);

// Profile Progress Tracker
router.get('/profile-progress', protectVendor, getProfileProgress);
router.post('/upload-document', protectVendor, uploadMissingDocuments);
router.post('/request-approval', protectVendor, requestApproval);


// Reviews
router.get('/reviews', protectVendor, requireSubscription, requireVendorApproval, getReviews);
router.put('/reviews/:id/reply', protectVendor, requireSubscription, requireVendorApproval, replyToReview);

// Notifications
router.get('/notifications', protectVendor, getNotifications);
router.put('/notifications/:id/read', protectVendor, markNotificationRead);

// Push notification device tokens: body { token, platform: 'web' | 'app' }
const vendorFcm = createFcmTokenHandlers('vendor', (req) => req.vendor._id);
router.post('/fcm-token', protectVendor, vendorFcm.saveFcmToken);
router.delete('/fcm-token', protectVendor, vendorFcm.removeFcmToken);

// Chat & Messaging
router.get('/conversations', protectVendor, requireSubscription, requireVendorApproval, getConversations);
router.get('/messages/:conversationId', protectVendor, requireSubscription, requireVendorApproval, getMessages);
router.post('/messages', protectVendor, requireSubscription, requireVendorApproval, sendMessage);

// Support
router.get('/support', protectVendor, requireSubscription, requireVendorApproval, getSupportTickets);
router.post('/support', protectVendor, requireSubscription, requireVendorApproval, createSupportTicket);

// Subscription Payments
router.get('/subscription/plans', getSubscriptionPlans);
router.post('/subscription/order', protectVendor, createSubscriptionOrder);
router.post('/subscription/verify', protectVendor, verifySubscriptionPayment);

// Inventory
router.get('/inventory', protectVendor, getVendorInventory);
router.post('/inventory', protectVendor, upload.array('images', 5), createInventoryItem);
router.put('/inventory/:id', protectVendor, upload.array('images', 5), updateInventoryItem);
router.delete('/inventory/:id', protectVendor, deleteInventoryItem);

module.exports = router;
