const mongoose = require('mongoose');
const Vendor = require('./Vendor');
const Lead = require('./Lead');
const Booking = require('./Booking');
const Payment = require('../user/Payment');
const { reconcileBookingPayments } = require('../../utils/financialReconciliation');
const Review = require('./Review');
const Notification = require('./Notification');
const Quote = require('./Quote');
const Conversation = require('./Conversation');
const Message = require('./Message');
const SupportTicket = require('./SupportTicket');
const chatService = require('../chat/chat.service');
const SubscriptionPlan = require('../admin/SubscriptionPlan');
const Banner = require('../admin/Banner');
const Service = require('./Service');
const jwt = require('jsonwebtoken');
const Razorpay = require('razorpay');
const crypto = require('crypto');
const {
    generateOTP,
    storeOTP,
    verifyOTP,
    clearOTP,
    sendSMSOTP,
    checkRateLimit,
    isDevOtpMode,
    issuePhoneVerificationToken,
    isPhoneVerificationTokenValid
} = require('../../utils/otpService');

const razorpay = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET
});

// OTP store namespaces per purpose
const VENDOR_OTP_TYPES = { register: 'phone_reg', login: 'vendor_login' };

// @desc    Send OTP for registration (default) or login
// @route   POST /api/vendor/send-otp   body: { phone, purpose?: 'register' | 'login' }
// @access  Public
exports.sendRegistrationOtp = async (req, res, next) => {
    try {
        const { phone, purpose = 'register' } = req.body;
        const phoneRegex = /^[6-9]\d{9}$/;

        if (!phone || !phoneRegex.test(phone)) {
            return res.status(400).json({ success: false, message: 'Invalid phone number format.' });
        }

        const otpType = VENDOR_OTP_TYPES[purpose];
        if (!otpType) {
            return res.status(400).json({ success: false, message: 'Invalid OTP purpose.' });
        }

        const vendor = await Vendor.findOne({ phone });
        if (purpose === 'register' && vendor) {
            return res.status(400).json({ success: false, message: 'Phone number already registered.' });
        }
        if (purpose === 'login' && !vendor) {
            return res.status(404).json({ success: false, message: 'No vendor account found with this mobile number.' });
        }

        const rateLimitResult = checkRateLimit(phone, otpType);
        if (!rateLimitResult.allowed) {
            return res.status(429).json({ success: false, message: rateLimitResult.message });
        }

        const otp = generateOTP();
        storeOTP(phone, otp, otpType, 10);
        const smsResult = await sendSMSOTP(phone, otp, vendor?.fullName || 'New Vendor');
        if (!smsResult.success) {
            clearOTP(phone, otpType);
            return res.status(502).json({ success: false, message: 'Could not send OTP right now. Please try again shortly.' });
        }

        res.status(200).json({
            success: true,
            message: 'OTP sent successfully',
            ...(isDevOtpMode() && { devOtp: otp })
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Verify Registration OTP
// @route   POST /api/vendor/verify-otp
// @access  Public
exports.verifyRegistrationOtp = async (req, res, next) => {
    try {
        const { phone, otp } = req.body;

        if (!phone || !otp) {
            return res.status(400).json({ success: false, message: 'Phone and OTP are required' });
        }

        const isMasterDevOtp = isDevOtpMode() && otp === '123456';
        const isValid = isMasterDevOtp || verifyOTP(phone, String(otp), VENDOR_OTP_TYPES.register);

        if (!isValid) {
            return res.status(400).json({ success: false, message: 'Invalid or expired OTP' });
        }

        res.status(200).json({
            success: true,
            message: 'OTP verified successfully',
            phoneVerificationToken: issuePhoneVerificationToken(phone, 'vendor_register')
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Login vendor with mobile OTP
// @route   POST /api/vendor/login-otp   body: { phone, otp }
// @access  Public
exports.loginWithOtp = async (req, res, next) => {
    try {
        const { phone, otp } = req.body;

        if (!phone || !otp) {
            return res.status(400).json({ success: false, message: 'Phone and OTP are required' });
        }

        const isMasterDevOtp = isDevOtpMode() && otp === '123456';
        const isValid = isMasterDevOtp || verifyOTP(phone, String(otp), VENDOR_OTP_TYPES.login);

        if (!isValid) {
            return res.status(400).json({ success: false, message: 'Invalid or expired OTP' });
        }

        const vendor = await Vendor.findOne({ phone });
        if (!vendor) {
            return res.status(404).json({ success: false, message: 'No vendor account found with this mobile number.' });
        }

        sendTokenResponse(vendor, 200, res);
    } catch (err) {
        next(err);
    }
};

// @desc    Register vendor
// @route   POST /api/vendor/register
// @access  Public
exports.register = async (req, res, next) => {
    try {
        const { fullName, businessName, email, phone, city, selectedCategories, password, portfolio, profileImage, subscriptionPlanId, languages, serviceCities, hasDocuments, idProofUrl, gstUrl } = req.body;

        // Phone validation
        const phoneRegex = /^[6-9]\d{9}$/;
        if (!phone || !phoneRegex.test(phone)) {
            return res.status(400).json({
                success: false,
                message: 'Mobile number must be exactly 10 digits and start with 6, 7, 8, or 9'
            });
        }

        if (!isPhoneVerificationTokenValid(req.body.phoneVerificationToken, phone, 'vendor_register')) {
            return res.status(400).json({
                success: false,
                message: 'Please verify your mobile number with OTP first.'
            });
        }

        // Normalize email to lowercase before any comparison or storage
        const normalizedEmail = (email || '').toLowerCase().trim();

        // Check email and phone separately to give precise error messages
        const emailExists = await Vendor.findOne({ email: normalizedEmail });
        if (emailExists) {
            return res.status(400).json({
                success: false,
                message: 'This email address is already registered. Please use a different email or sign in.'
            });
        }

        const phoneExists = await Vendor.findOne({ phone });
        if (phoneExists) {
            return res.status(400).json({
                success: false,
                message: 'This phone number is already registered. Please use a different number or sign in.'
            });
        }

        // Sanitize selectedCategories to ensure valid ObjectIds
        const sanitizedCategories = (selectedCategories || []).map(cat => {
            const cleanCat = {
                categoryName: cat.categoryName,
                subcategories: []
            };
            if (cat.categoryId && mongoose.Types.ObjectId.isValid(cat.categoryId)) {
                cleanCat.categoryId = cat.categoryId;
            }
            if (Array.isArray(cat.subcategories)) {
                cleanCat.subcategories = cat.subcategories.map(sub => {
                    const cleanSub = { subcategoryName: sub.subcategoryName };
                    if (sub.subcategoryId && mongoose.Types.ObjectId.isValid(sub.subcategoryId)) {
                        cleanSub.subcategoryId = sub.subcategoryId;
                    }
                    return cleanSub;
                });
            }
            return cleanCat;
        });

        // Prepare vendor object
        const vendorData = {
            fullName,
            businessName,
            email: normalizedEmail,
            phone,
            city,
            selectedCategories: sanitizedCategories,
            languages: Array.isArray(languages) ? languages : (languages ? languages.split(',').map(l => l.trim()) : []),
            serviceCities: Array.isArray(serviceCities) ? serviceCities : (serviceCities ? serviceCities.split(',').map(c => c.trim()) : []),
            hasDocuments: Boolean(hasDocuments),
            password,
            portfolio: portfolio || [],
            profileImage: profileImage || null,
            documents: {
                idProof: idProofUrl || null,
                gst: gstUrl || null
            },
            onboardingStep: 'completed',
            isServiceProfileCompleted: false,
            status: 'Incomplete'
        };
        
        // Add pending subscription if plan was selected during onboarding
        if (subscriptionPlanId) {
            vendorData.subscription = {
                planId: subscriptionPlanId,
                status: 'Pending'
            };
        }


        // Where the vendor works and the smallest job they take: validated like the settings page
        let leadSettings = { set: {} };
        if (req.body.serviceArea || req.body.leadPreferences) {
            const { buildLeadSettingsUpdate } = require('./leadOffer.controller');
            leadSettings = await buildLeadSettingsUpdate({ serviceArea: req.body.serviceArea || {}, leadPreferences: req.body.leadPreferences || {} });
            if (leadSettings.error) return res.status(400).json({ success: false, message: leadSettings.error });
        }

        // Create vendor
        const vendor = await Vendor.create(vendorData);
        if (Object.keys(leadSettings.set).length) {
            await Vendor.updateOne({ _id: vendor._id }, { $set: leadSettings.set });
        }

        // Save dynamic service data if present
        if (req.body.serviceData && Object.keys(req.body.serviceData).length > 0) {
            const VendorService = require('./VendorService');
            // The vendor has no top-level category/subCategory; use the first ones they selected.
            // The vendor account already exists at this point, so a service that cannot be
            // saved must not turn a successful registration into an error.
            const firstCategory = vendor.selectedCategories?.[0];
            const firstSub = firstCategory?.subcategories?.[0];
            if (firstCategory?.categoryId && firstSub?.subcategoryId) {
                try {
                    await VendorService.create({
                        vendorId: vendor._id,
                        categoryId: firstCategory.categoryId,
                        subCategoryId: firstSub.subcategoryId,
                        serviceData: req.body.serviceData
                    });
                } catch (serviceErr) {
                    console.warn('Registration service data not saved:', serviceErr.message);
                }
            }
        }

        sendTokenResponse(vendor, 201, res);
    } catch (err) {
        // Handle MongoDB duplicate key error (race condition safety net)
        if (err.code === 11000) {
            const field = Object.keys(err.keyPattern || {})[0];
            const fieldLabel = field === 'email' ? 'email address' : field === 'phone' ? 'phone number' : field;
            return res.status(400).json({
                success: false,
                message: `This ${fieldLabel} is already registered. Please use a different one or sign in.`
            });
        }
        next(err);
    }
};

// @desc    Login vendor
// @route   POST /api/vendor/login
// @access  Public
exports.login = async (req, res, next) => {
    try {
        const { email, password } = req.body;

        // Validate email & password
        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: 'Please provide an email/phone and password'
            });
        }

        const rawIdentifier = (email || '').trim();
        const normalizedEmail = rawIdentifier.toLowerCase();

        // Check for vendor by email or phone
        const vendor = await Vendor.findOne({
            $or: [
                { email: normalizedEmail },
                { phone: rawIdentifier }
            ]
        }).select('+password');

        if (!vendor) {
            return res.status(401).json({
                success: false,
                message: 'Invalid credentials'
            });
        }

        // Check if password matches
        const isMatch = await vendor.matchPassword(password);

        if (!isMatch) {
            return res.status(401).json({
                success: false,
                message: 'Invalid credentials'
            });
        }

        sendTokenResponse(vendor, 200, res);
    } catch (err) {
        next(err);
    }
};

// @desc    Update onboarding details
// @route   PUT /api/vendor/onboarding/:step
// @access  Private
exports.updateOnboarding = async (req, res, next) => {
    try {
        const { step } = req.params;
        const vendorId = req.vendor.id;

        let updateData = {};
        let nextStep = '';

        switch (step) {
            case 'business':
                updateData.businessDetails = req.body;
                nextStep = 'services';
                break;
            case 'services':
                updateData.services = req.body;
                nextStep = 'pricing';
                break;
            case 'pricing':
                updateData.pricing = req.body;
                nextStep = 'portfolio';
                break;
            case 'portfolio':
                updateData.portfolio = req.body;
                nextStep = 'documents';
                break;
            case 'documents':
                updateData.documents = req.body;
                nextStep = 'bank';
                break;
            case 'bank':
                updateData.bank = req.body;
                nextStep = 'completed';
                break;
            case 'completed': {
                // Only an unsubmitted/rejected profile can be (re)submitted; approved or suspended
                // vendors must not be able to push themselves back into the review queue
                if (!['Incomplete', 'Rejected'].includes(req.vendor.status)) {
                    return res.status(400).json({
                        success: false,
                        message: 'Your profile has already been submitted for review'
                    });
                }
                updateData.status = 'Pending';
                nextStep = 'completed';
                break;
            }
            default:
                return res.status(400).json({
                    success: false,
                    message: 'Invalid onboarding step'
                });
        }

        updateData.onboardingStep = nextStep;

        const vendor = await Vendor.findByIdAndUpdate(vendorId, updateData, {
            new: true,
            runValidators: true
        });

        res.status(200).json({
            success: true,
            data: vendor
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Get current logged in vendor
// @route   GET /api/vendor/me
// @access  Private
exports.getMe = async (req, res, next) => {
    try {
        const vendor = await Vendor.findById(req.vendor.id);

        res.status(200).json({
            success: true,
            data: vendor
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Upload media to Cloudinary
// @route   POST /api/vendor/upload
// @access  Private
exports.uploadMedia = async (req, res, next) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: 'No file uploaded'
            });
        }

        res.status(200).json({
            success: true,
            url: req.file.path, // Cloudinary URL
            public_id: req.file.filename,
            type: req.file.mimetype.startsWith('video') ? 'video' : 'image'
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Upload multiple media files to Cloudinary
// @route   POST /api/vendor/upload-multiple
// @access  Private
exports.uploadMultipleMedia = async (req, res, next) => {
    try {
        if (!req.files || req.files.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'No files uploaded'
            });
        }

        const uploadedFiles = req.files.map(file => ({
            url: file.path,
            public_id: file.filename,
            type: file.mimetype.startsWith('video') ? 'video' : 'image',
            originalName: file.originalname
        }));

        res.status(200).json({
            success: true,
            files: uploadedFiles
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Upload media to Cloudinary without auth (for registration)
// @route   POST /api/vendor/upload/public
// @access  Public
exports.uploadPublicMedia = async (req, res, next) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: 'No file uploaded'
            });
        }

        res.status(200).json({
            success: true,
            data: {
                url: req.file.path,
                public_id: req.file.filename,
                type: req.file.mimetype.startsWith('video') ? 'video' : 'image'
            }
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Upload multiple media files to Cloudinary without auth
// @route   POST /api/vendor/upload-multiple/public
// @access  Public
exports.uploadPublicMultipleMedia = async (req, res, next) => {
    try {
        if (!req.files || req.files.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'No files uploaded'
            });
        }

        const uploadedFiles = req.files.map(file => ({
            url: file.path,
            public_id: file.filename,
            type: file.mimetype.startsWith('video') ? 'video' : 'image',
            originalName: file.originalname
        }));

        res.status(200).json({
            success: true,
            data: uploadedFiles
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Get vendor dashboard stats
// @route   GET /api/vendor/stats
// @access  Private
exports.getStats = async (req, res, next) => {
    try {
        const vendorId = req.vendor.id;

        const [leadsCount, bookingsCount, reviewsCount, vendor] = await Promise.all([
            Lead.countDocuments({ vendorId }),
            Booking.countDocuments({ vendorId }),
            Review.countDocuments({ vendorId }),
            Vendor.findById(vendorId).select('profileViews')
        ]);

        // Calculate conversion rate (leads to bookings)
        const conversionRate = leadsCount > 0 ? ((bookingsCount / leadsCount) * 100).toFixed(1) : 0;

        res.status(200).json({
            success: true,
            data: {
                profileViews: vendor.profileViews || 0,
                inquiries: leadsCount,
                bookings: bookingsCount,
                conversionRate: parseFloat(conversionRate),
                reviewsCount
            }
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Get banners for vendor dashboard
// @route   GET /api/vendor/banners
// @access  Private
exports.getDashboardBanners = async (req, res, next) => {
    try {
        // Same rules as the customer app: switched on, inside its start and end dates
        const now = new Date();
        const banners = await Banner.find({
            status: 'Active',
            isActive: { $ne: false },
            target: { $in: ['All', 'Vendor'] },
            category: { $in: ['All', req.vendor.category] },
            $and: [
                { $or: [{ startDate: { $exists: false } }, { startDate: null }, { startDate: { $lte: now } }] },
                { $or: [{ endDate: { $exists: false } }, { endDate: null }, { endDate: { $gte: now } }] }
            ]
        }).sort('-createdAt');

        res.status(200).json({
            success: true,
            data: banners
        });
    } catch (err) {
        next(err);
    }
};

// Helper: Mask sensitive customer contact info until permitted stage ('Booked')
const maskCustomerPhone = (phone) => {
    if (!phone || typeof phone !== 'string') return '******';
    const clean = phone.trim();
    if (clean.length <= 4) return '****';
    if (clean.length <= 7) return clean.slice(0, 2) + '****' + clean.slice(-2);
    return clean.slice(0, 3) + '****' + clean.slice(-4);
};

const sanitizeLeadForVendor = (leadDoc) => {
    if (!leadDoc) return null;
    const lead = leadDoc.toObject ? leadDoc.toObject() : { ...leadDoc };
    const isPermitted = lead.status === 'Booked';
    if (!isPermitted && lead.phone) {
        lead.phone = maskCustomerPhone(lead.phone);
    }

    // Enrich with actual populated customer profile data (respecting privacy: no password, tokens, etc.)
    if (lead.userId && typeof lead.userId === 'object') {
        const userObj = lead.userId;
        lead.customerProfile = {
            id: userObj._id,
            name: userObj.name || lead.customerName,
            profileImage: userObj.profileImage || null,
            city: userObj.city || null,
            email: isPermitted ? userObj.email : undefined,
            weddingDate: userObj.weddingDate || null
        };
        // Ensure top-level customerName and profileImage match actual profile if generic
        if (!lead.customerName || lead.customerName === 'Customer' || lead.customerName === 'Valued Customer') {
            lead.customerName = userObj.name || lead.customerName;
        }
        lead.customerImage = userObj.profileImage || null;
        if (!lead.eventLocation && userObj.city) {
            lead.eventLocation = userObj.city;
        }
        // The populated user carries phone and email: only pass on what the masking above allows
        lead.userId = {
            _id: userObj._id,
            name: userObj.name,
            profileImage: userObj.profileImage || null,
            city: userObj.city || null,
            ...(isPermitted ? { email: userObj.email, phone: userObj.phone } : {})
        };
    }

    // Dispatch internals stay on the server: other vendors' offers and the customer's private
    // decline reasons are never shown to a vendor
    if (lead.dispatch) {
        lead.dispatch = {
            acceptedAt: lead.dispatch.acceptedAt || null,
            contactDeadline: lead.dispatch.contactDeadline || null,
            firstContactAt: lead.dispatch.firstContactAt || null
        };
    }
    delete lead.customerDeclines;
    delete lead.customerSelectedVendorId;
    delete lead.statusHistory;

    // Private reference photos: API paths the vendor app loads with its token (never public links).
    // Access ends when the lead is reassigned, closed or long past the event.
    const { vendorCanViewPhotos } = require('../../services/referencePhoto.service');
    const photoIds = lead.referencePhotoIds || [];
    lead.referencePhotoUrls = photoIds.length && vendorCanViewPhotos(lead, lead.vendorId)
        ? photoIds.map(id => `/vendor/leads/${lead._id}/photos/${id}`)
        : [];
    lead.referencePhotoCount = photoIds.length + (lead.referencePhotos || []).length;
    delete lead.referencePhotoIds;

    return lead;
};

/**
 * The vendor's leads as the vendor may see them, newest first. `phone` is the unmasked number for
 * searching on the server: never put it in a response.
 */
const loadLeadsForVendor = async (vendorId) => {
    const leads = await Lead.find({ vendorId })
        .populate('userId', 'name email phone city profileImage weddingDate')
        .sort('-createdAt');

    // Confirmed behaviour reports from other vendors, one batch for all customers on the page
    const CustomerReport = require('./CustomerReport');
    const userIds = [...new Set(leads.map(l => String(l.userId?._id || l.userId || '')).filter(Boolean))];
    const conduct = userIds.length ? await CustomerReport.aggregate([
        { $match: { userId: { $in: userIds.map(id => new mongoose.Types.ObjectId(id)) }, status: 'Confirmed' } },
        { $group: { _id: '$userId', reports: { $sum: 1 }, vendors: { $addToSet: '$vendorId' }, issues: { $push: '$issues' } } }
    ]) : [];
    const conductByUser = new Map(conduct.map(c => {
        const counts = {};
        for (const i of c.issues.flat()) counts[i] = (counts[i] || 0) + 1;
        const topIssue = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
        return [String(c._id), { reports: c.reports, vendors: c.vendors.length, topIssue }];
    }));

    return leads.map(l => {
        const out = sanitizeLeadForVendor(l);
        const summary = conductByUser.get(String(l.userId?._id || l.userId || ''));
        return { phone: l.phone, lead: summary ? { ...out, customerConduct: summary } : out };
    });
};
exports.loadLeadsForVendor = loadLeadsForVendor;

// @desc    Get vendor leads (with privacy masking for early stage leads)
// @route   GET /api/vendor/leads
// @access  Private
exports.getLeads = async (req, res, next) => {
    try {
        const leads = await loadLeadsForVendor(req.vendor.id);
        res.status(200).json({ success: true, data: leads.map(l => l.lead) });
    } catch (err) {
        next(err);
    }
};

// @desc    Get single vendor lead by ID (with privacy masking)
// @route   GET /api/vendor/leads/:id
// @access  Private
exports.getLeadById = async (req, res, next) => {
    try {
        const lead = await Lead.findOne({ _id: req.params.id, vendorId: req.vendor.id })
            .populate('userId', 'name email phone city profileImage weddingDate');

        if (!lead) {
            return res.status(404).json({
                success: false,
                message: 'Lead not found'
            });
        }

        res.status(200).json({
            success: true,
            data: sanitizeLeadForVendor(lead)
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Update lead status, importance flag, or notes
// @route   PUT /api/vendor/leads/:id
// @access  Private
exports.updateLeadStatus = async (req, res, next) => {
    try {
        const { status, isImportant, notes } = req.body;
        if (!status && isImportant === undefined && notes === undefined) {
            return res.status(400).json({
                success: false,
                message: 'Status is required'
            });
        }

        if (status === 'Booked') {
            return res.status(400).json({
                success: false,
                message: 'Cannot manually set lead status to Booked. Status is automatically updated upon quote acceptance.'
            });
        }

        const allowedVendorStatuses = ['Contacted', 'Quote Sent', 'Rejected', 'New'];
        if (status && !allowedVendorStatuses.includes(status)) {
            return res.status(400).json({
                success: false,
                message: `Invalid lead status. Allowed values: ${allowedVendorStatuses.join(', ')}`
            });
        }

        const existingLead = await Lead.findOne({ _id: req.params.id, vendorId: req.vendor.id });
        if (!existingLead) {
            return res.status(404).json({
                success: false,
                message: 'Lead not found'
            });
        }

        if (existingLead.status === 'Booked' && status && status !== 'Booked') {
            return res.status(400).json({
                success: false,
                message: 'Cannot modify status of an already booked lead'
            });
        }

        const leadDispatch = require('../../services/leadDispatch.service');

        // Giving back a requirement lead: it goes to another vendor (or back to the customer to choose)
        if (status === 'Rejected' && existingLead.enquiryId) {
            await leadDispatch.withdrawByVendor(existingLead._id, req.vendor.id);
            return res.status(200).json({
                success: true,
                released: true,
                message: 'Lead returned. Utsavo will find the customer another vendor.',
                data: null
            });
        }

        if (status) {
            if (status !== existingLead.status) existingLead.statusHistory.push({ status, by: 'vendor' });
            existingLead.status = status;
        }
        if (isImportant !== undefined) {
            existingLead.isImportant = Boolean(isImportant);
        }
        if (notes !== undefined) {
            existingLead.notes = String(notes).trim();
        }

        await existingLead.save();
        // Getting in touch stops the contact deadline of an accepted requirement lead
        if (status === 'Contacted' || status === 'Quote Sent') {
            await leadDispatch.markVendorContacted({ leadId: existingLead._id, vendorId: req.vendor.id });
        }
        await existingLead.populate('userId', 'name email phone city profileImage weddingDate');

        res.status(200).json({
            success: true,
            data: sanitizeLeadForVendor(existingLead)
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Get vendor bookings
// @route   GET /api/vendor/bookings
// @access  Private
exports.getBookings = async (req, res, next) => {
    try {
        // Independent queries (payments carry the vendor id too) run together to save a round trip
        const [bookings, payments] = await Promise.all([
            Booking.find({ vendorId: req.vendor.id })
                .populate('userId', 'name fullName email phone profileImage')
                .populate('leadId', 'name phone email eventDate location guestCount budget message')
                .populate('quoteId', 'items totalAmount taxAmount discountAmount status notes')
                .populate('vendorId', 'businessName email phone city category profileImage')
                .sort('-eventDate')
                .lean(),
            Payment.find({ vendorId: req.vendor.id }).sort('-createdAt').lean()
        ]);

        const enrichedBookings = bookings.map(booking => {
            const financial = reconcileBookingPayments(booking, payments);

            const customerName = booking.customerName ||
                booking.userId?.name ||
                booking.userId?.fullName ||
                booking.leadId?.name ||
                'Customer';

            const customerPhone = booking.userId?.phone || booking.leadId?.phone || '';
            const customerEmail = booking.userId?.email || booking.leadId?.email || '';

            return {
                ...booking,
                customerName,
                customerPhone,
                customerEmail,
                ...financial
            };
        });

        res.status(200).json({
            success: true,
            count: enrichedBookings.length,
            data: enrichedBookings
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Get single vendor booking by ID
// @route   GET /api/vendor/bookings/:id
// @access  Private
exports.getBookingById = async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ success: false, message: 'Invalid booking ID format' });
        }

        const booking = await Booking.findOne({ _id: id, vendorId: req.vendor.id })
            .populate('userId', 'name fullName email phone profileImage')
            .populate('leadId', 'name phone email eventDate location guestCount budget message')
            .populate('quoteId', 'items totalAmount taxAmount discountAmount status notes')
            .populate('vendorId', 'businessName email phone city category profileImage')
            .lean();

        if (!booking) {
            return res.status(404).json({ success: false, message: 'Booking not found or unauthorized' });
        }

        const payments = await Payment.find({ bookingId: booking._id }).sort('-createdAt').lean();
        const financial = reconcileBookingPayments(booking, payments);

        const customerName = booking.customerName ||
            booking.userId?.name ||
            booking.userId?.fullName ||
            booking.leadId?.name ||
            'Customer';

        const customerPhone = booking.userId?.phone || booking.leadId?.phone || '';
        const customerEmail = booking.userId?.email || booking.leadId?.email || '';

        res.status(200).json({
            success: true,
            data: {
                ...booking,
                customerName,
                customerPhone,
                customerEmail,
                ...financial
            }
        });
    } catch (err) {
        next(err);
    }
};

// Whether the vendor already has another confirmed event on this booking's date
async function hasDateConflict(booking) {
    const startOfDay = new Date(booking.eventDate);
    startOfDay.setUTCHours(0, 0, 0, 0);
    const endOfDay = new Date(booking.eventDate);
    endOfDay.setUTCHours(23, 59, 59, 999);
    return Boolean(await Booking.exists({
        _id: { $ne: booking._id },
        vendorId: booking.vendorId,
        eventDate: { $gte: startOfDay, $lte: endOfDay },
        status: { $in: ['Confirmed', 'In Progress'] }
    }));
}

// Tells the customer their booking was confirmed or completed
async function notifyBookingStatus(booking, status) {
    if (!booking.userId) return;
    const date = new Date(booking.eventDate).toLocaleDateString('en-IN');
    try {
        const { notifyAndLogActivity } = require('../../services/notification.service');
        await notifyAndLogActivity({
            userId: booking.userId,
            notificationTitle: status === 'Confirmed' ? 'Booking Confirmed' : 'Booking Completed',
            notificationMessage: status === 'Confirmed'
                ? `Your booking for ${date} has been confirmed by the vendor. Your customer ID is ${booking.customerId}.`
                : `Your booking for ${date} has been marked completed. You can now leave a review.`,
            notificationType: 'booking',
            activityType: status === 'Confirmed' ? 'booking_confirmed' : 'booking_completed',
            activityTitle: status === 'Confirmed' ? 'Booking Confirmed' : 'Booking Completed',
            activityMessage: `Booking status changed to ${status} by the vendor.`,
            entityType: 'Booking',
            entityId: booking._id,
            eventKey: `booking_${status.toLowerCase()}_${booking._id}`
        });
    } catch (_) { /* notification is best effort */ }
}

// @desc    Update booking status
// @route   PUT /api/vendor/bookings/:id/status
// @access  Private
exports.updateBookingStatus = async (req, res, next) => {
    try {
        const { status, reason } = req.body;
        if (!status) {
            return res.status(400).json({
                success: false,
                message: 'Status is required'
            });
        }

        const allowedTransitions = ['Confirmed', 'In Progress', 'Completed', 'Cancelled'];
        if (!allowedTransitions.includes(status)) {
            return res.status(400).json({
                success: false,
                message: `Invalid status update. Allowed values: ${allowedTransitions.join(', ')}`
            });
        }

        const booking = await Booking.findOne({ _id: req.params.id, vendorId: req.vendor.id });
        if (!booking) {
            return res.status(404).json({
                success: false,
                message: 'Booking not found'
            });
        }

        // If vendor is cancelling the booking, invoke the centralized canonical cancel/refund service
        if (status === 'Cancelled') {
            if (String(reason || '').trim().length < 3) {
                return res.status(400).json({ success: false, message: 'Please give the reason for cancelling this booking' });
            }
            const { cancelAndRefundBooking } = require('../../services/settlement.service');
            const result = await cancelAndRefundBooking({
                bookingId: booking._id,
                cancelledBy: 'Vendor',
                actorId: req.vendor.id,
                reason: String(reason).trim().slice(0, 500)
            });

            if (!result.success) {
                return res.status(result.statusCode).json({
                    success: false,
                    message: result.message
                });
            }

            return res.status(result.statusCode).json({
                success: true,
                message: result.message,
                data: result.data
            });
        }

        if (booking.status === 'Cancelled') {
            return res.status(400).json({
                success: false,
                message: 'Cannot update status of a cancelled booking'
            });
        }

        if (booking.status === 'Completed') {
            return res.status(400).json({
                success: false,
                message: 'Booking is already completed'
            });
        }

        // Payments happen outside the app, so the vendor confirms the booking (date locked) themselves
        if (status === 'Confirmed') {
            if (booking.status !== 'Pending') {
                return res.status(400).json({
                    success: false,
                    message: 'Only a pending booking can be confirmed'
                });
            }
            if (booking.advanceDueBy && new Date(booking.advanceDueBy) < new Date()) {
                return res.status(400).json({
                    success: false,
                    message: 'The 7-day window for the advance has passed. Share a new quotation with the customer.'
                });
            }
            // A booking is confirmed once the advance is paid
            const advance = Number(booking.advancePaymentRequired) || 0;
            const payments = await Payment.find({ bookingId: booking._id }).lean();
            if (advance > 0 && reconcileBookingPayments(booking, payments).paidAmount < advance) {
                return res.status(400).json({
                    success: false,
                    message: `Record the advance of ₹${advance.toLocaleString('en-IN')} first. The booking is confirmed as soon as it is recorded.`
                });
            }
            if (await hasDateConflict(booking)) {
                return res.status(409).json({
                    success: false,
                    message: 'You already have a confirmed booking on this date'
                });
            }
        }

        // Pending -> Confirmed -> In Progress -> Completed. A booking cannot jump ahead, otherwise
        // an unconfirmed booking could be completed and its earnings released.
        if (status === 'In Progress' && booking.status !== 'Confirmed') {
            return res.status(400).json({ success: false, message: 'Only a confirmed booking can be moved to In Progress' });
        }
        if (status === 'Completed' && !['Confirmed', 'In Progress'].includes(booking.status)) {
            return res.status(400).json({ success: false, message: 'Only a confirmed or in-progress booking can be completed' });
        }

        booking.status = status;
        await booking.save();

        if (status === 'Confirmed' || status === 'Completed') await notifyBookingStatus(booking, status);

        // Auto-settle earnings to available balance when booking is marked Completed
        if (status === 'Completed') {
            const { settleBookingEarnings } = require('../../services/settlement.service');
            await settleBookingEarnings(booking._id);
        }

        res.status(200).json({
            success: true,
            data: booking
        });
    } catch (err) {
        next(err);
    }
};

// Booking payments are not taken in the app. The vendor keeps the finalised amount and the
// payments received (cash, UPI, bank...) here, for reference only.
const PAYMENT_ENTRY_MODES = ['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Card', 'Other'];

const recordedTotal = (booking) =>
    (booking.paymentEntries || []).reduce((acc, e) => acc + (Number(e.amount) || 0), 0);

// Keep the stored payment fields in step with the entries (lists and admin views read them)
function syncBookingPaymentFields(booking) {
    const paid = recordedTotal(booking);
    const total = Number(booking.totalPrice) || 0;
    booking.paidAmount = paid;
    booking.outstandingBalance = Math.max(0, total - paid);
    if (booking.paymentStatus !== 'Refunded') {
        booking.paymentStatus = paid <= 0 ? 'Pending' : (paid >= total && total > 0 ? 'Paid' : 'Partial');
    }
}

async function loadVendorBookingForPayments(req, res) {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
        res.status(400).json({ success: false, message: 'Invalid booking ID format' });
        return null;
    }
    const booking = await Booking.findOne({ _id: req.params.id, vendorId: req.vendor.id });
    if (!booking) {
        res.status(404).json({ success: false, message: 'Booking not found' });
        return null;
    }
    if (booking.status === 'Cancelled') {
        res.status(400).json({ success: false, message: 'This booking is cancelled' });
        return null;
    }
    return booking;
}

async function respondWithBooking(res, booking, message) {
    const payments = await Payment.find({ bookingId: booking._id }).lean();
    const plain = booking.toObject();
    res.status(200).json({
        success: true,
        message,
        data: { ...plain, ...reconcileBookingPayments(plain, payments) }
    });
}

// @desc    Set the finalised booking amount
// @route   PUT /api/vendor/bookings/:id/final-amount
// @access  Private
exports.setBookingFinalAmount = async (req, res, next) => {
    try {
        const booking = await loadVendorBookingForPayments(req, res);
        if (!booking) return;

        const amount = Number(req.body.finalAmount);
        if (!Number.isFinite(amount) || amount <= 0) {
            return res.status(400).json({ success: false, message: 'Please enter a valid finalised amount' });
        }
        const finalAmount = Math.round(amount * 100) / 100;
        if (finalAmount < recordedTotal(booking)) {
            return res.status(400).json({
                success: false,
                message: `Finalised amount cannot be less than the ₹${recordedTotal(booking).toLocaleString('en-IN')} already recorded as received`
            });
        }

        const onlinePayments = await Payment.countDocuments({ bookingId: booking._id, status: { $in: ['Completed', 'Paid', 'PartiallyRefunded'] } });
        if (onlinePayments > 0) {
            return res.status(400).json({
                success: false,
                message: 'This booking has online payments, so its amount cannot be changed'
            });
        }

        const { calculateActiveCommission } = require('../../services/commission.service');
        const commCalc = await calculateActiveCommission(finalAmount);
        booking.totalPrice = finalAmount;
        booking.commission = commCalc.commissionAmount || 0;
        booking.vendorEarning = commCalc.vendorEarning !== null ? commCalc.vendorEarning : Math.max(0, finalAmount - (commCalc.commissionAmount || 0));
        syncBookingPaymentFields(booking);
        await booking.save();

        await respondWithBooking(res, booking, 'Finalised amount updated');
    } catch (err) {
        next(err);
    }
};

// @desc    Record a payment received outside the app
// @route   POST /api/vendor/bookings/:id/payment-entries
// @access  Private
exports.addBookingPaymentEntry = async (req, res, next) => {
    try {
        const booking = await loadVendorBookingForPayments(req, res);
        if (!booking) return;

        const amount = Math.round(Number(req.body.amount) * 100) / 100;
        if (!Number.isFinite(amount) || amount <= 0) {
            return res.status(400).json({ success: false, message: 'Please enter a valid amount' });
        }
        const balance = Math.max(0, (Number(booking.totalPrice) || 0) - recordedTotal(booking));
        if (amount > balance) {
            return res.status(400).json({
                success: false,
                message: `Amount is more than the balance of ₹${balance.toLocaleString('en-IN')}. Update the finalised amount first if it has changed.`
            });
        }

        const mode = PAYMENT_ENTRY_MODES.includes(req.body.mode) ? req.body.mode : 'Other';
        const paidOn = req.body.paidOn ? new Date(req.body.paidOn) : new Date();
        if (isNaN(paidOn.getTime())) {
            return res.status(400).json({ success: false, message: 'Invalid payment date' });
        }

        booking.paymentEntries.push({
            amount,
            mode,
            paidOn,
            note: typeof req.body.note === 'string' ? req.body.note.trim().slice(0, 300) : ''
        });
        syncBookingPaymentFields(booking);

        // The booking is confirmed once the advance is paid
        let message = 'Payment recorded';
        const advance = Number(booking.advancePaymentRequired) || 0;
        const advancePaid = booking.status === 'Pending' && recordedTotal(booking) >= advance;
        const conflict = advancePaid && await hasDateConflict(booking);
        if (advancePaid && !conflict) booking.status = 'Confirmed';
        await booking.save();
        if (conflict) {
            message = 'Payment recorded. The booking is not confirmed because you already have a confirmed booking on this date.';
        } else if (advancePaid) {
            message = `Advance received. Booking confirmed with customer ID ${booking.customerId}`;
            await notifyBookingStatus(booking, 'Confirmed');
        }

        if (booking.userId) {
            try {
                const { notifyAndLogActivity } = require('../../services/notification.service');
                await notifyAndLogActivity({
                    userId: booking.userId,
                    notificationTitle: 'Payment Recorded',
                    notificationMessage: `Your vendor recorded a payment of ₹${amount.toLocaleString('en-IN')} (${mode}). Balance: ₹${booking.outstandingBalance.toLocaleString('en-IN')}.`,
                    notificationType: 'payment',
                    activityType: 'payment_recorded',
                    activityTitle: 'Payment Recorded',
                    activityMessage: `₹${amount.toLocaleString('en-IN')} recorded by the vendor (${mode}).`,
                    entityType: 'Booking',
                    entityId: booking._id
                });
            } catch (_) { /* notification is best effort */ }
        }

        await respondWithBooking(res, booking, message);
    } catch (err) {
        next(err);
    }
};

// @desc    Remove a recorded payment entry
// @route   DELETE /api/vendor/bookings/:id/payment-entries/:entryId
// @access  Private
exports.deleteBookingPaymentEntry = async (req, res, next) => {
    try {
        const booking = await loadVendorBookingForPayments(req, res);
        if (!booking) return;

        const entry = booking.paymentEntries.id(req.params.entryId);
        if (!entry) {
            return res.status(404).json({ success: false, message: 'Payment entry not found' });
        }
        entry.deleteOne();
        syncBookingPaymentFields(booking);
        await booking.save();

        await respondWithBooking(res, booking, 'Payment entry removed');
    } catch (err) {
        next(err);
    }
};

// @desc    Create manual booking/event
// @route   POST /api/vendor/bookings
// @access  Private
exports.createBooking = async (req, res, next) => {
    try {
        const { customerName, eventDate, location, services, totalAmount, eventType, guestCount, notes } = req.body;

        if (!customerName || !eventDate || !location) {
            return res.status(400).json({
                success: false,
                message: 'Customer name, event date, and location are required'
            });
        }

        const targetDate = new Date(eventDate);
        if (isNaN(targetDate.getTime())) {
            return res.status(400).json({
                success: false,
                message: 'Invalid event date'
            });
        }

        const startOfDay = new Date(targetDate);
        startOfDay.setUTCHours(0, 0, 0, 0);
        const endOfDay = new Date(targetDate);
        endOfDay.setUTCHours(23, 59, 59, 999);

        // Check for conflicting confirmed/in-progress bookings
        const conflictingBooking = await Booking.findOne({
            vendorId: req.vendor.id,
            eventDate: { $gte: startOfDay, $lte: endOfDay },
            status: { $in: ['Confirmed', 'In Progress'] }
        });

        if (conflictingBooking) {
            return res.status(409).json({
                success: false,
                message: 'Vendor already has a confirmed booking on this date'
            });
        }

        // Check for vendor manual blocked dates
        const vendorDoc = await Vendor.findById(req.vendor.id).select('blockedDates');
        const isBlocked = (vendorDoc?.blockedDates || []).some(bDate => {
            const b = new Date(bDate);
            return b >= startOfDay && b <= endOfDay;
        });

        if (isBlocked) {
            return res.status(409).json({
                success: false,
                message: 'This date is marked as blocked on your calendar'
            });
        }

        const { calculateActiveCommission } = require('../../services/commission.service');
        const bookingTotal = Math.max(0, Number(totalAmount) || 0);
        const commCalc = await calculateActiveCommission(bookingTotal);

        const booking = await Booking.create({
            vendorId: req.vendor.id,
            customerName,
            eventDate: targetDate,
            location,
            services: services || ['Manual Entry'],
            eventType: eventType || 'Wedding',
            guestCount: guestCount || 0,
            notes: notes || '',
            totalPrice: bookingTotal,
            commissionRatePercent: commCalc.commissionPercent,
            commissionRate: commCalc.commissionRate,
            commissionBasis: commCalc.basis || 'GROSS_PACKAGE_AMOUNT',
            commissionConfigSource: commCalc.source,
            commission: commCalc.commissionAmount || 0,
            vendorEarning: commCalc.vendorEarning !== null ? commCalc.vendorEarning : Math.max(0, bookingTotal - (commCalc.commissionAmount || 0)),
            status: 'Confirmed'
        });

        res.status(201).json({
            success: true,
            data: booking
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Get vendor reviews
// @route   GET /api/vendor/reviews
// @access  Private
exports.getReviews = async (req, res, next) => {
    try {
        const reviews = await Review.find({ vendorId: req.vendor.id }).populate('userId', 'name profileImage').sort('-createdAt');

        res.status(200).json({
            success: true,
            data: reviews
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Reply to review
// @route   PUT /api/vendor/reviews/:id/reply
// @access  Private
exports.replyToReview = async (req, res, next) => {
    try {
        const { reply } = req.body;
        const review = await Review.findOneAndUpdate(
            { _id: req.params.id, vendorId: req.vendor.id },
            { reply },
            { new: true, runValidators: true }
        );

        if (!review) {
            return res.status(404).json({
                success: false,
                message: 'Review not found'
            });
        }

        res.status(200).json({
            success: true,
            data: review
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Get vendor notifications
// @route   GET /api/vendor/notifications
// @access  Private
exports.getNotifications = async (req, res, next) => {
    try {
        const notifications = await Notification.find({ vendorId: req.vendor.id }).sort('-createdAt').limit(20);

        res.status(200).json({
            success: true,
            data: notifications
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Mark notification as read
// @route   PUT /api/vendor/notifications/:id/read
// @access  Private
exports.markNotificationRead = async (req, res, next) => {
    try {
        const notification = await Notification.findOneAndUpdate(
            { _id: req.params.id, vendorId: req.vendor.id },
            { isRead: true },
            { new: true }
        );

        if (!notification) {
            return res.status(404).json({
                success: false,
                message: 'Notification not found'
            });
        }

        res.status(200).json({
            success: true,
            data: notification
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Get all active subscription plans
// @route   GET /api/vendor/subscription/plans
// @access  Private
exports.getSubscriptionPlans = async (req, res, next) => {
    try {
        const plans = await SubscriptionPlan.find({ isActive: true });

        // Seed defaults only on a brand-new platform; an admin who deactivated every plan must not get new ones
        if (plans.length === 0 && (await SubscriptionPlan.countDocuments({})) === 0) {
            const seededPlans = await SubscriptionPlan.create([
                {
                    name: 'Basic Plan',
                    price: 1999,
                    durationValue: 1,
                    durationUnit: 'month',
                    features: ['Limited Features', '5 Bookings / Month'],
                    isActive: true
                },
                {
                    name: 'Professional Plan',
                    price: 4999,
                    durationValue: 1,
                    durationUnit: 'month',
                    features: ['All Basic Features', 'Unlimited Bookings', 'Inventory Management', 'Labour Management'],
                    isActive: true
                },
                {
                    name: 'Enterprise Plan',
                    price: 9999,
                    durationValue: 1,
                    durationUnit: 'month',
                    features: ['All Professional Features', 'Priority Support', 'Custom Solutions'],
                    isActive: true
                }
            ]);
            return res.status(200).json({ success: true, data: seededPlans });
        }

        res.status(200).json({
            success: true,
            data: plans
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Create Razorpay Order for Subscription
// @route   POST /api/vendor/subscription/order
// @access  Private
exports.createSubscriptionOrder = async (req, res, next) => {
    try {
        const { planId } = req.body;

        const plan = await SubscriptionPlan.findById(planId);

        if (!plan || !plan.isActive) {
            return res.status(404).json({ success: false, message: 'Active plan not found' });
        }

        const options = {
            amount: Math.round(plan.price * 100), // amount in the smallest currency unit
            currency: "INR",
            receipt: `sub_${req.vendor._id.toString().slice(-10)}_${Date.now().toString().slice(-8)}`,
            notes: {
                vendorId: req.vendor._id,
                planId: plan._id
            }
        };

        const order = await razorpay.orders.create(options);

        // Update vendor with pending order details
        await Vendor.findByIdAndUpdate(req.vendor.id, {
            'subscription.planId': plan._id,
            'subscription.planName': plan.name,
            'subscription.amount': plan.price,
            'subscription.orderId': order.id,
            'subscription.status': 'Pending'
        });

        res.status(200).json({
            success: true,
            order,
            plan,
            key: process.env.RAZORPAY_KEY_ID
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Verify Razorpay Payment and Update Subscription
// @route   POST /api/vendor/subscription/verify
// @access  Private
exports.verifySubscriptionPayment = async (req, res, next) => {
    try {
        const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

        if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
            return res.status(400).json({
                success: false,
                message: 'Payment verification failed: Missing required payment details'
            });
        }

        const vendor = await Vendor.findById(req.vendor.id);
        if (!vendor) {
            return res.status(404).json({
                success: false,
                message: 'Vendor not found'
            });
        }

        // Idempotency: Check if subscription is already active with this payment
        if (vendor.subscription?.status === 'Active' && vendor.subscription?.paymentId === razorpay_payment_id) {
            return res.status(200).json({
                success: true,
                message: 'Payment already verified',
                data: vendor
            });
        }

        // Tamper check: If vendor has a recorded subscription orderId, ensure it matches
        if (vendor.subscription?.orderId && vendor.subscription.orderId !== razorpay_order_id) {
            return res.status(400).json({
                success: false,
                message: 'Payment verification failed: Order ID mismatch'
            });
        }

        const razorpaySecret = process.env.RAZORPAY_KEY_SECRET;
        if (!razorpaySecret) {
            return res.status(500).json({
                success: false,
                message: 'Payment gateway configuration error'
            });
        }

        const sign = razorpay_order_id + "|" + razorpay_payment_id;
        const expectedSign = crypto
            .createHmac("sha256", razorpaySecret)
            .update(sign.toString())
            .digest("hex");

        if (razorpay_signature !== expectedSign) {
            return res.status(400).json({
                success: false,
                message: 'Invalid signature'
            });
        }

        // Fetch plan to get duration
        let plan = null;
        if (vendor.subscription?.planId) {
            plan = await SubscriptionPlan.findById(vendor.subscription.planId);
        }
        if (!plan) {
            plan = await SubscriptionPlan.findOne({ isActive: true });
        }
        const durationValue = plan?.durationValue || 1;
        const durationUnit = plan?.durationUnit || 'year';

        const startDate = new Date();
        const endDate = new Date();

        if (durationUnit === 'year') {
            endDate.setFullYear(startDate.getFullYear() + durationValue);
        } else {
            endDate.setMonth(startDate.getMonth() + durationValue);
        }

        // Payment success - activate subscription
        const updatedVendor = await Vendor.findByIdAndUpdate(req.vendor.id, {
            $set: {
                'subscription.status': 'Active',
                'subscription.paymentId': razorpay_payment_id,
                'subscription.orderId': razorpay_order_id,
                'subscription.startDate': startDate,
                'subscription.endDate': endDate
            },
            // Keep only the first payment date ($min also sets the field when it is missing)
            $min: { 'subscription.firstPaidAt': startDate }
        }, { new: true });

        res.status(200).json({
            success: true,
            message: 'Payment verified successfully',
            data: updatedVendor
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Get current subscription plan
// @route   GET /api/vendor/subscription/plan
// @access  Private
exports.getSubscriptionPlan = async (req, res, next) => {
    try {
        let plan = await SubscriptionPlan.findOne({ isActive: true });

        if (!plan) {
            plan = await SubscriptionPlan.create({
                name: 'Premium Partner',
                price: 4999,
                features: [
                    'Receive unlimited verified leads',
                    'Priority ranking in search results',
                    'Full portfolio & video showcase',
                    'Exclusive verified vendor badge',
                    'Direct customer chat access',
                    'Premium 24/7 dedicated support'
                ]
            });
        }

        res.status(200).json({
            success: true,
            data: plan
        });
    } catch (err) {
        next(err);
    }
};


// @desc    Get earnings summary
// @route   GET /api/vendor/earnings
// @access  Private
exports.getEarningsSummary = async (req, res, next) => {
    try {
        const vendorId = req.vendor.id;
        const VendorWallet = require('./VendorWallet');
        const [bookings, wallet] = await Promise.all([
            Booking.find({ vendorId }).lean(),
            VendorWallet.findOne({ vendorId }).lean()
        ]);

        const completedBookings = bookings.filter(b => b.status === 'Completed');
        const totalEarnings = completedBookings.reduce((sum, b) => sum + (b.totalPrice || 0), 0);
        const platformCommission = completedBookings.reduce((sum, b) => sum + (Number(b.commission) || 0), 0);
        const netEarnings = completedBookings.reduce((sum, b) => {
            const earning = Number(b.vendorEarning);
            if (!isNaN(earning) && earning > 0) return sum + earning;
            return sum + Math.max(0, (Number(b.totalPrice) || 0) - (Number(b.commission) || 0));
        }, 0);

        const pendingPayments = bookings
            .filter(b => b.status === 'Confirmed' && b.paymentStatus !== 'Paid')
            .reduce((sum, b) => sum + (b.totalPrice || 0), 0);

        res.status(200).json({
            success: true,
            data: {
                totalEarnings,
                pendingPayments,
                platformCommission,
                netEarnings,
                availableBalance: wallet ? wallet.availableBalance : 0,
                pendingBalance: wallet ? wallet.pendingBalance : 0,
                lockedBalance: wallet ? wallet.lockedBalance : 0,
                totalWithdrawn: wallet ? wallet.totalWithdrawn : 0,
                currency: 'INR'
            }
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Get quotes
// @route   GET /api/vendor/quotes
// @access  Private
exports.getQuotes = async (req, res, next) => {
    try {
        const quotes = await Quote.find({ vendorId: req.vendor.id })
            .populate('userId', 'fullName email phone')
            .populate('leadId')
            .sort('-createdAt');

        const quoteIds = quotes.map(q => q._id);
        const quoteBookingIds = quotes.map(q => q.bookingId).filter(Boolean);

        // Fetch bookings strictly owned by this authenticated vendor
        const bookings = await Booking.find({
            vendorId: req.vendor.id,
            $or: [
                { quoteId: { $in: quoteIds } },
                { _id: { $in: quoteBookingIds } }
            ]
        }).lean();

        // Fetch payments strictly owned by this authenticated vendor and linked to these bookings
        const bookingIds = bookings.map(b => b._id);
        const payments = await Payment.find({
            vendorId: req.vendor.id,
            bookingId: { $in: bookingIds },
            status: { $in: ['Completed', 'Paid', 'PartiallyRefunded', 'Refunded'] }
        }).sort('-createdAt').lean();

        const { reconcileQuoteFinancials } = require('../../utils/financialReconciliation');

        const enrichedQuotes = quotes.map(q => {
            const rawQuote = q.toObject ? q.toObject() : q;
            const matchedBooking = bookings.find(b => 
                (b.quoteId && b.quoteId.toString() === rawQuote._id.toString()) ||
                (rawQuote.bookingId && b._id.toString() === rawQuote.bookingId.toString())
            );

            const financial = reconcileQuoteFinancials(rawQuote, matchedBooking, payments);

            return {
                ...rawQuote,
                financial,
                booking: matchedBooking ? {
                    _id: matchedBooking._id,
                    status: matchedBooking.status,
                    paymentStatus: matchedBooking.paymentStatus,
                    paidAmount: financial.amountReceived,
                    outstandingBalance: financial.outstandingBalance,
                    advancePaymentRequired: financial.advanceRequired,
                    eventDate: matchedBooking.eventDate
                } : null
            };
        });

        res.status(200).json({
            success: true,
            data: enrichedQuotes
        });
    } catch (err) {
        next(err);
    }
};


/** Scope, exclusions, responsibilities, timings, overtime and reference photos of a quotation */
const quoteDetails = (body = {}, current = {}) => {
    const text = (k, max = 3000) => (body[k] !== undefined ? String(body[k] || '').trim().slice(0, max) : (current[k] || ''));
    return {
        scopeIncluded: text('scopeIncluded'),
        exclusions: text('exclusions'),
        customerResponsibilities: text('customerResponsibilities'),
        setupTime: text('setupTime', 120),
        dismantleTime: text('dismantleTime', 120),
        overtimeCharges: text('overtimeCharges', 500),
        referencePhotos: Array.isArray(body.referencePhotos)
            ? body.referencePhotos.filter(u => /^https?:\/\//.test(u)).slice(0, 10)
            : (current.referencePhotos || []),
        cancellationAllowed: body.cancellationAllowed !== undefined
            ? Boolean(body.cancellationAllowed)
            : current.cancellationAllowed !== false
    };
};

// A quotation is valid for 7 days from when it is sent: the customer accepts it and pays the
// advance within that time. Prices vary day to day, so after that a new quotation is shared.
const QUOTE_VALID_DAYS = 7;
const quoteValidUntil = () => new Date(Date.now() + QUOTE_VALID_DAYS * 24 * 60 * 60 * 1000);

// Tell the customer a quotation has arrived (in-app + push). Best effort, never blocks the vendor.
const notifyUserQuoteSent = async (quote, vendor) => {
    if (!quote.userId) return;
    try {
        const { notifyAndLogActivity } = require('../../services/notification.service');
        const vendorName = vendor?.businessName || 'A vendor';
        const amount = Number(quote.totalAmount || 0).toLocaleString('en-IN');
        await notifyAndLogActivity({
            userId: quote.userId,
            notificationTitle: 'New Quotation Received',
            notificationMessage: `${vendorName} sent you a quotation for ₹${amount}. It is valid for one week only; after that the price may change or remain the same, based on market conditions.`,
            customLink: `/user/quotes?quote=${quote._id}`,
            popup: true,
            vendorId: quote.vendorId,
            leadId: quote.leadId,
            notificationType: 'quote',
            activityType: 'quote_received',
            activityTitle: 'Quotation Received',
            activityMessage: `Received a quotation of ₹${amount} from ${vendorName}.`,
            entityType: 'Quote',
            entityId: quote._id,
            eventKey: `quote_received_${quote._id}_${new Date(quote.sentAt || Date.now()).getTime()}`
        });
    } catch (_) { /* notification is best effort */ }
};

// @desc    Update a quote
// @route   PUT /api/vendor/quotes/:id
// @access  Private
exports.updateQuote = async (req, res, next) => {
    try {
        const quote = await Quote.findOne({
            _id: req.params.id,
            vendorId: req.vendor.id
        });

        if (!quote) {
            return res.status(404).json({ success: false, message: 'Quote not found' });
        }

        if (quote.status === 'Accepted') {
            return res.status(400).json({ success: false, message: 'Cannot modify an already accepted quote' });
        }

        if (quote.status === 'Expired') {
            return res.status(400).json({ success: false, message: 'Cannot modify an expired quote' });
        }

        if (['Superseded', 'Cancelled'].includes(quote.status)) {
            return res.status(400).json({ success: false, message: `Cannot modify a ${quote.status.toLowerCase()} quote` });
        }
        const wasSent = quote.status === 'Sent';

        const { calculateQuotePricing } = require('../../utils/quotePricing');
        const payloadToUse = {
            items: req.body.items !== undefined ? req.body.items : quote.items,
            taxRatePercent: req.body.taxRatePercent !== undefined ? req.body.taxRatePercent : quote.taxRatePercent,
            taxAmount: req.body.taxAmount !== undefined ? req.body.taxAmount : quote.taxAmount,
            discountPercent: req.body.discountPercent !== undefined ? req.body.discountPercent : quote.discountPercent,
            discountAmount: req.body.discountAmount !== undefined ? req.body.discountAmount : quote.discountAmount,
            advancePaymentPercent: req.body.advancePaymentPercent !== undefined ? req.body.advancePaymentPercent : quote.advancePaymentPercent,
            advancePaymentAmount: req.body.advancePaymentAmount !== undefined ? req.body.advancePaymentAmount : quote.advancePaymentAmount,
            milestonePaymentTerms: req.body.milestonePaymentTerms !== undefined ? req.body.milestonePaymentTerms : quote.milestonePaymentTerms,
            notes: req.body.notes !== undefined ? req.body.notes : quote.notes,
            terms: req.body.terms !== undefined ? req.body.terms : quote.terms,
            cancellationTerms: req.body.cancellationTerms !== undefined ? req.body.cancellationTerms : quote.cancellationTerms
        };

        const pricing = calculateQuotePricing(payloadToUse);

        // The customer has already seen this quotation: keep it as it was and send a new version
        // (the previous one stays on record as Superseded)
        if (['Sent', 'Revision Requested', 'Rejected'].includes(quote.status) && req.body.status !== 'Draft') {
            const baseNumber = String(quote.quotationNumber || '').replace(/-R\d+$/, '');
            const version = (quote.version || 1) + 1;
            const revised = new Quote({
                vendorId: quote.vendorId,
                leadId: quote.leadId,
                userId: quote.userId,
                quotationNumber: baseNumber ? `${baseNumber}-R${version}` : undefined,
                version,
                items: pricing.items,
                subtotal: pricing.subtotal,
                optionalExtrasTotal: pricing.optionalExtrasTotal,
                discountAmount: pricing.discountAmount,
                discountPercent: pricing.discountPercent,
                taxRatePercent: pricing.taxRatePercent,
                taxAmount: pricing.taxAmount,
                totalAmount: pricing.totalAmount,
                advancePaymentAmount: pricing.advancePaymentAmount,
                advancePaymentPercent: pricing.advancePaymentPercent,
                milestonePaymentTerms: pricing.milestonePaymentTerms,
                notes: pricing.notes,
                terms: pricing.terms,
                cancellationTerms: pricing.cancellationTerms,
                ...quoteDetails(req.body, quote),
                status: 'Sent',
                sentAt: new Date(),
                validUntil: quoteValidUntil(req.body.validUntil)
            });
            await revised.save();
            quote.status = 'Superseded';
            quote.supersededBy = revised._id;
            await quote.save();
            await Lead.updateOne(
                { _id: quote.leadId, status: { $in: ['New', 'Accepted', 'Contacted', 'Rejected', 'Quote Sent'] } },
                { status: 'Quote Sent' }
            );
            await require('../../services/leadDispatch.service').markVendorContacted({ leadId: quote.leadId, vendorId: req.vendor.id });
            await notifyUserQuoteSent(revised, req.vendor);
            return res.status(200).json({ success: true, data: revised, message: `Revised quotation v${version} sent. The earlier version is kept on record.` });
        }

        quote.items = pricing.items;
        quote.subtotal = pricing.subtotal;
        quote.optionalExtrasTotal = pricing.optionalExtrasTotal;
        Object.assign(quote, quoteDetails(req.body, quote));
        quote.discountAmount = pricing.discountAmount;
        quote.discountPercent = pricing.discountPercent;
        quote.taxRatePercent = pricing.taxRatePercent;
        quote.taxAmount = pricing.taxAmount;
        quote.totalAmount = pricing.totalAmount;
        quote.advancePaymentAmount = pricing.advancePaymentAmount;
        quote.advancePaymentPercent = pricing.advancePaymentPercent;
        quote.milestonePaymentTerms = pricing.milestonePaymentTerms;
        quote.notes = pricing.notes;
        quote.terms = pricing.terms;
        quote.cancellationTerms = pricing.cancellationTerms;
        if (req.body.validUntil !== undefined) quote.validUntil = quoteValidUntil(req.body.validUntil);
        if (req.body.status && ['Draft', 'Sent'].includes(req.body.status)) quote.status = req.body.status;

        // A draft (or a re-opened rejected quote) going out to the customer. Prices change day to
        // day, so a quote that goes out (again) is valid for at most 7 days from now.
        const justSent = quote.status === 'Sent' && !wasSent;
        if (justSent) {
            quote.sentAt = new Date();
            quote.validUntil = quoteValidUntil(req.body.validUntil);
        }

        await quote.save();

        if (justSent) {
            await Lead.updateOne(
                { _id: quote.leadId, status: { $in: ['New', 'Accepted', 'Contacted', 'Rejected'] } },
                { status: 'Quote Sent' }
            );
            await require('../../services/leadDispatch.service').markVendorContacted({ leadId: quote.leadId, vendorId: req.vendor.id });
            await notifyUserQuoteSent(quote, req.vendor);
        }

        res.status(200).json({
            success: true,
            data: quote
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Delete a quote
// @route   DELETE /api/vendor/quotes/:id
// @access  Private
exports.deleteQuote = async (req, res, next) => {
    try {
        const existing = await Quote.findOne({ _id: req.params.id, vendorId: req.vendor.id });
        if (!existing) {
            return res.status(404).json({ success: false, message: 'Quote not found' });
        }
        // An accepted quote is the contract behind a booking and must stay on record
        if (existing.status === 'Accepted') {
            return res.status(400).json({ success: false, message: 'Cannot delete an accepted quote' });
        }
        await existing.deleteOne();

        res.status(200).json({
            success: true,
            message: 'Quote removed'
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Create quote
// @route   POST /api/vendor/quotes
// @access  Private
exports.createQuote = async (req, res, next) => {
    try {
        const vendorId = req.vendor.id;
        const { leadId, validUntil, status } = req.body;

        if (!leadId) {
            return res.status(400).json({
                success: false,
                message: 'Lead ID is required'
            });
        }

        // Authoritatively verify Lead ownership
        const lead = await Lead.findOne({ _id: leadId, vendorId });
        if (!lead) {
            return res.status(404).json({
                success: false,
                message: 'Lead not found or not assigned to your vendor account'
            });
        }

        if (['Cancelled', 'Closed'].includes(lead.status)) {
            return res.status(400).json({
                success: false,
                message: `The customer's requirement is ${lead.status.toLowerCase()}; a quotation cannot be sent`
            });
        }

        const { calculateQuotePricing } = require('../../utils/quotePricing');
        const pricing = calculateQuotePricing(req.body);

        if (pricing.totalAmount <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Quote total amount must be greater than zero'
            });
        }

        // Derive authoritative userId from lead
        const userId = lead.userId;
        const initialStatus = status === 'Draft' ? 'Draft' : 'Sent';

        const quote = await Quote.create({
            vendorId,
            leadId: lead._id,
            userId,
            items: pricing.items,
            subtotal: pricing.subtotal,
            discountAmount: pricing.discountAmount,
            discountPercent: pricing.discountPercent,
            taxRatePercent: pricing.taxRatePercent,
            taxAmount: pricing.taxAmount,
            totalAmount: pricing.totalAmount,
            advancePaymentAmount: pricing.advancePaymentAmount,
            advancePaymentPercent: pricing.advancePaymentPercent,
            milestonePaymentTerms: pricing.milestonePaymentTerms,
            validUntil: quoteValidUntil(validUntil),
            notes: pricing.notes,
            terms: pricing.terms,
            cancellationTerms: pricing.cancellationTerms,
            optionalExtrasTotal: pricing.optionalExtrasTotal,
            // Fresh read: the cached req.vendor may predate a change to the vendor's default
            ...quoteDetails(req.body, {
                cancellationAllowed: (await Vendor.findById(vendorId).select('cancellationPolicyEnabled').lean())?.cancellationPolicyEnabled !== false
            }),
            status: initialStatus,
            sentAt: initialStatus === 'Sent' ? new Date() : null
        });

        // Update lead status if sent
        if (initialStatus === 'Sent') {
            lead.status = 'Quote Sent';
            await lead.save();
            await require('../../services/leadDispatch.service').markVendorContacted({ leadId: lead._id, vendorId });

            await notifyUserQuoteSent(quote, req.vendor);

            // Log on the vendor's own feed (already read)
            const Notification = require('./Notification');
            await Notification.create({
                vendorId,
                message: `Quotation #${quote.quotationNumber} sent to customer for ₹${pricing.totalAmount.toLocaleString('en-IN')}`,
                type: 'Lead',
                isRead: true
            }).catch(() => {});
        }

        res.status(201).json({
            success: true,
            data: quote
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Download Quote PDF (Vendor)
// @route   GET /api/vendor/quotes/:id/pdf
// @access  Private (Vendor)
exports.getQuotePdf = async (req, res, next) => {
    try {
        const quote = await Quote.findOne({
            _id: req.params.id,
            vendorId: req.vendor.id
        })
            .populate('vendorId')
            .populate('userId', 'name fullName email phone city')
            .populate('leadId');

        if (!quote) {
            return res.status(404).json({ success: false, message: 'Quote not found or unauthorized' });
        }

        const { generateQuotePdf } = require('../../services/quotePdf.service');
        const filename = `Quote_${quote.quotationNumber || quote._id}.pdf`;

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

        await generateQuotePdf({
            quote,
            lead: quote.leadId,
            vendor: quote.vendorId,
            customer: quote.userId,
            writeStream: res
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Update vendor portfolio
// @route   PUT /api/vendor/portfolio
// @access  Private
exports.updatePortfolio = async (req, res, next) => {
    try {
        const vendor = await Vendor.findByIdAndUpdate(
            req.vendor.id,
            { portfolio: req.body.portfolio },
            { new: true, runValidators: true }
        );

        res.status(200).json({
            success: true,
            data: vendor.portfolio
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Get chat conversations
// @route   GET /api/vendor/conversations
// @access  Private
exports.getConversations = async (req, res, next) => {
    try {
        const vendorId = req.vendor.id || req.vendor._id;
        const conversations = await chatService.getVendorConversations(vendorId);

        res.status(200).json({
            success: true,
            count: conversations.length,
            data: conversations
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Get messages for a conversation
// @route   GET /api/vendor/messages/:conversationId
// @access  Private
exports.getMessages = async (req, res, next) => {
    try {
        const vendorId = req.vendor.id || req.vendor._id;
        const result = await chatService.getConversationMessages({
            conversationId: req.params.conversationId,
            requesterId: vendorId,
            requesterRole: 'Vendor',
            limit: req.query.limit,
            before: req.query.before
        });

        res.status(200).json({
            success: true,
            count: result.messages.length,
            hasMore: result.hasMore,
            data: result.messages
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Send a message
// @route   POST /api/vendor/messages
// @access  Private
exports.sendMessage = async (req, res, next) => {
    try {
        const vendorId = req.vendor.id || req.vendor._id;
        const { conversationId, text, attachments, type = 'text', quoteId, clientMessageId } = req.body;

        const result = await chatService.createMessage({
            conversationId,
            senderId: vendorId,
            senderRole: 'Vendor',
            type,
            text,
            attachments,
            quoteId,
            clientMessageId
        });

        const io = req.app.get('io');
        if (io && !result.isDuplicate) {
            io.to(`conversation_${conversationId}`).emit('message:new', {
                message: result.message,
                conversation: result.conversation
            });
        }

        res.status(201).json({
            success: true,
            data: result.message,
            isDuplicate: result.isDuplicate
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Get support tickets
// @route   GET /api/vendor/support
// @access  Private
exports.getSupportTickets = async (req, res, next) => {
    try {
        const tickets = await SupportTicket.find({ vendorId: req.vendor.id }).sort('-createdAt');

        res.status(200).json({
            success: true,
            data: tickets
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Create support ticket
// @route   POST /api/vendor/support
// @access  Private
exports.createSupportTicket = async (req, res, next) => {
    try {
        const { subject, category, message, priority } = req.body;

        const ticket = await SupportTicket.create({
            vendorId: req.vendor.id,
            subject,
            category,
            message,
            priority
        });

        res.status(201).json({
            success: true,
            data: ticket
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Change password
// @route   PUT /api/vendor/settings/password
// @access  Private
exports.changePassword = async (req, res, next) => {
    try {
        console.log('🔄 Password Rotation Request Received for Vendor:', req.vendor.id);
        const { currentPassword, newPassword } = req.body;


        const vendor = await Vendor.findById(req.vendor.id).select('+password');

        if (!(await vendor.matchPassword(currentPassword))) {
            return res.status(401).json({ success: false, message: 'Current password incorrect' });
        }

        vendor.password = newPassword;
        await vendor.save();

        res.status(200).json({ success: true, message: 'Password updated' });
    } catch (err) {
        next(err);
    }
};

// @desc    Deactivate/Toggle account status
// @route   PUT /api/vendor/settings/deactivate
// @access  Private
exports.deactivateAccount = async (req, res, next) => {
    try {
        const vendor = await Vendor.findById(req.vendor.id);
        if (!vendor.isActive && vendor.deactivatedByAdmin) {
            return res.status(403).json({
                success: false,
                message: 'Your account was deactivated by the platform. Please contact support to reactivate it.'
            });
        }
        vendor.isActive = !vendor.isActive;
        await vendor.save();

        res.status(200).json({ 
            success: true, 
            message: vendor.isActive ? 'Account activated' : 'Account deactivated',
            isActive: vendor.isActive 
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Update profile settings


// @route   PUT /api/vendor/settings
// @access  Private
exports.updateSettings = async (req, res, next) => {
    try {
        // Prevent sensitive fields from being updated via this route
        const forbiddenFields = [
            'password', 'role', 'status', 'isVerified', 'subscription', 'email', 'fcmTokens',
            // Platform-controlled: ranking, reputation, availability and account state
            'isFeatured', 'rating', 'reviewCount', 'profileViews', 'blockedDates', 'isActive', 'deactivatedByAdmin',
            'isServiceProfileCompleted', 'onboardingStep', 'documents', 'createdAt', 'updatedAt', '_id', '__v'
        ];
        const updateData = { ...req.body };

        forbiddenFields.forEach(field => delete updateData[field]);

        const vendor = await Vendor.findByIdAndUpdate(req.vendor.id, {
            $set: updateData
        }, { new: true, runValidators: true });

        res.status(200).json({
            success: true,
            data: vendor
        });
    } catch (err) {
        next(err);
    }
};

// Get token from model, create cookie and send response
const sendTokenResponse = (vendor, statusCode, res) => {
    // Create token
    const token = jwt.sign({ id: vendor._id }, process.env.JWT_SECRET || 'secret', {
        expiresIn: process.env.JWT_EXPIRE || '30d'
    });

    const options = {
        expires: new Date(
            Date.now() + (parseInt(process.env.JWT_COOKIE_EXPIRE) || 30) * 24 * 60 * 60 * 1000
        ),
        httpOnly: true
    };

    if (process.env.NODE_ENV === 'production') {
        options.secure = true;
    }

    res
        .status(statusCode)
        .json({
            success: true,
            token,
            vendor: {
                id: vendor._id,
                fullName: vendor.fullName,
                businessName: vendor.businessName,
                email: vendor.email,
                onboardingStep: vendor.onboardingStep
            }
        });
};

// ==========================================
// Service Management
// ==========================================

// @desc    Get vendor services
// @route   GET /api/vendor/services
// @access  Private/Vendor
exports.getServices = async (req, res, next) => {
    try {
        const services = await Service.find({ vendor: req.vendor.id }).populate('category', 'name').sort('-createdAt');
        res.status(200).json({ success: true, data: services });
    } catch (err) {
        next(err);
    }
};

// @desc    Create a new service
// @route   POST /api/vendor/services
// @access  Private/Vendor
exports.createService = async (req, res, next) => {
    try {
        const { category, name, shortDescription, detailedDescription, features, price } = req.body;
        
        let parsedFeatures = [];
        if (features) {
            try { parsedFeatures = JSON.parse(features); } catch (e) { parsedFeatures = features; }
        }

        let parsedPrice = { original: 0, discounted: 0, currency: 'INR' };
        if (price) {
            try { parsedPrice = JSON.parse(price); } catch (e) {}
        }

        let coverImage = req.body.coverImage || '';
        let gallery = [];
        if (req.body.gallery) {
            try { gallery = JSON.parse(req.body.gallery); } catch(e) { gallery = Array.isArray(req.body.gallery) ? req.body.gallery : [req.body.gallery]; }
        }

        if (req.files) {
            if (req.files['coverImage'] && req.files['coverImage'][0]) {
                coverImage = req.files['coverImage'][0].path;
            }
            if (req.files['gallery']) {
                const uploadedGallery = req.files['gallery'].map(file => ({
                    url: file.path,
                    type: file.mimetype.startsWith('video') ? 'video' : 'image'
                }));
                gallery = [...gallery, ...uploadedGallery];
            }
        }

        if (gallery.length < 5) {
            return res.status(400).json({ success: false, message: 'Minimum 5 gallery images/videos are required.' });
        }

        const { parseCapacity, parseSetupTags } = require('../../utils/serviceSetup');
        const service = await Service.create({
            vendor: req.vendor.id,
            category,
            name,
            shortDescription,
            detailedDescription,
            features: parsedFeatures,
            price: parsedPrice,
            coverImage,
            gallery,
            capacity: parseCapacity(req.body.capacity) || {},
            setupTags: parseSetupTags(req.body.setupTags) || []
        });

        res.status(201).json({ success: true, data: service });
    } catch (err) {
        next(err);
    }
};

// @desc    Update a service
// @route   PUT /api/vendor/services/:id
// @access  Private/Vendor
exports.updateService = async (req, res, next) => {
    try {
        let service = await Service.findOne({ _id: req.params.id, vendor: req.vendor.id });
        if (!service) {
            return res.status(404).json({ success: false, message: 'Service not found' });
        }

        const { category, name, shortDescription, detailedDescription, features, price, existingGallery } = req.body;
        
        const updateData = {};
        if (category) updateData.category = category;
        if (name) updateData.name = name;
        if (shortDescription) updateData.shortDescription = shortDescription;
        if (detailedDescription) updateData.detailedDescription = detailedDescription;
        
        if (features) {
            try { updateData.features = JSON.parse(features); } catch (e) { updateData.features = features; }
        }

        if (price) {
            try { updateData.price = JSON.parse(price); } catch (e) {}
        }
        const { parseCapacity, parseSetupTags } = require('../../utils/serviceSetup');
        const capacity = parseCapacity(req.body.capacity);
        if (capacity) updateData.capacity = capacity;
        const setupTags = parseSetupTags(req.body.setupTags);
        if (setupTags) updateData.setupTags = setupTags;

        if (req.body.coverImage) {
            updateData.coverImage = req.body.coverImage;
        }

        if (req.files) {
            if (req.files['coverImage'] && req.files['coverImage'][0]) {
                updateData.coverImage = req.files['coverImage'][0].path;
            }
            
            let newGallery = [];
            if (existingGallery) {
                let parsedExisting = [];
                try { parsedExisting = JSON.parse(existingGallery); } catch(e) { parsedExisting = Array.isArray(existingGallery) ? existingGallery : [existingGallery]; }
                newGallery = parsedExisting.map(item => {
                    if (typeof item === 'string') return { url: item, type: 'image' };
                    return item;
                });
            }
            if (req.files['gallery']) {
                const uploadedGallery = req.files['gallery'].map(file => ({
                    url: file.path,
                    type: file.mimetype.startsWith('video') ? 'video' : 'image'
                }));
                newGallery = [...newGallery, ...uploadedGallery];
            }
            
            if (req.files['gallery'] || existingGallery) {
                if (newGallery.length < 5) {
                    return res.status(400).json({ success: false, message: 'Minimum 5 gallery images/videos are required.' });
                }
                updateData.gallery = newGallery;
            }
        } else if (existingGallery) {
            let parsedExisting = [];
            try { parsedExisting = JSON.parse(existingGallery); } catch(e) { parsedExisting = Array.isArray(existingGallery) ? existingGallery : [existingGallery]; }
            updateData.gallery = parsedExisting.map(item => {
                if (typeof item === 'string') return { url: item, type: 'image' };
                return item;
            });
            
            if (updateData.gallery.length < 5) {
                return res.status(400).json({ success: false, message: 'Minimum 5 gallery images/videos are required.' });
            }
        }

        service = await Service.findByIdAndUpdate(req.params.id, updateData, { new: true, runValidators: true });
        res.status(200).json({ success: true, data: service });
    } catch (err) {
        next(err);
    }
};

// @desc    Delete a service
// @route   DELETE /api/vendor/services/:id
// @access  Private/Vendor
exports.deleteService = async (req, res, next) => {
    try {
        const service = await Service.findOneAndDelete({ _id: req.params.id, vendor: req.vendor.id });
        if (!service) {
            return res.status(404).json({ success: false, message: 'Service not found' });
        }
        res.status(200).json({ success: true, data: {} });
    } catch (err) {
        next(err);
    }
};

// ==========================================
// Dynamic Vendor Service Management
// ==========================================

const VendorService = require('./VendorService');

// @desc    Get dynamic vendor services
// @route   GET /api/vendor/dynamic-services
// @access  Private/Vendor
exports.getDynamicVendorServices = async (req, res, next) => {
    try {
        const vendorServices = await VendorService.find({ vendorId: req.vendor.id })
            .populate('categoryId', 'name')
            .populate('subCategoryId', 'name')
            .sort('-createdAt');
        res.status(200).json({ success: true, data: vendorServices });
    } catch (err) {
        next(err);
    }
};

// @desc    Create a new dynamic vendor service
// @route   POST /api/vendor/dynamic-services
// @access  Private/Vendor
exports.createDynamicVendorService = async (req, res, next) => {
    try {
        const { categoryId, subCategoryId, serviceData } = req.body;

        let parsedData = {};
        if (serviceData) {
            try { parsedData = JSON.parse(serviceData); } catch (e) { parsedData = serviceData; }
        }

        let images = [];
        let videos = [];
        let documents = [];

        if (req.files) {
            if (req.files['images']) {
                images = req.files['images'].map(file => file.path);
            }
            if (req.files['videos']) {
                videos = req.files['videos'].map(file => file.path);
            }
            if (req.files['documents']) {
                documents = req.files['documents'].map(file => file.path);
            }
        }

        const vendorService = await VendorService.create({
            vendorId: req.vendor.id,
            categoryId,
            subCategoryId,
            serviceData: parsedData,
            images,
            videos,
            documents
        });

        res.status(201).json({ success: true, data: vendorService });
    } catch (err) {
        next(err);
    }
};

// @desc    Get profile completion progress
// @route   GET /api/vendor/profile-progress
// @access  Private/Vendor
exports.getProfileProgress = async (req, res, next) => {
    try {
        const vendor = await Vendor.findById(req.vendor.id);
        if (!vendor) return res.status(404).json({ success: false, message: 'Vendor not found' });

        let totalItems = 0;
        let completedItems = 0;

        // --- 1. Base Registration Fields ---
        const baseFields = ['fullName', 'businessName', 'email', 'phone', 'city'];
        baseFields.forEach(field => {
            totalItems++;
            if (vendor[field]) completedItems++;
        });
        
        // --- 2. Documents ---
        const documentStatus = {
            needed: true,
            idProof: false,
            gst: false
        };
        
        totalItems += 2;
        if (vendor.documents && vendor.documents.idProof) {
            documentStatus.idProof = true;
            completedItems++;
        }
        if (vendor.documents && vendor.documents.gst) {
            documentStatus.gst = true;
            completedItems++;
        }

        // --- 5. Form Templates / Subcategories ---
        const subcategoryProgress = [];
        
        for (const cat of vendor.selectedCategories || []) {
            for (const sub of cat.subcategories || []) {
                totalItems += 1;
                
                const serviceExists = await VendorService.findOne({
                    vendorId: vendor._id,
                    categoryId: cat.categoryId,
                    subCategoryId: sub.subcategoryId
                });
                
                if (serviceExists) {
                    completedItems += 1;
                    subcategoryProgress.push({
                        categoryId: cat.categoryId,
                        categoryName: cat.categoryName,
                        subcategoryId: sub.subcategoryId,
                        subcategoryName: sub.subcategoryName,
                        completed: true
                    });
                } else {
                    subcategoryProgress.push({
                        categoryId: cat.categoryId,
                        categoryName: cat.categoryName,
                        subcategoryId: sub.subcategoryId,
                        subcategoryName: sub.subcategoryName,
                        completed: false
                    });
                }
            }
        }
        
        const percentage = totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 100;
        const isComplete = percentage === 100;
        
        if (isComplete && !vendor.isServiceProfileCompleted) {
            vendor.isServiceProfileCompleted = true;
            await vendor.save();
        }

        res.status(200).json({ 
            success: true, 
            percentage,
            isComplete,
            documentStatus,
            subcategoryProgress
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Upload missing documents (post-registration)
// @route   POST /api/vendor/upload-document
// @access  Private/Vendor
exports.uploadMissingDocuments = async (req, res, next) => {
    try {
        const vendor = await Vendor.findById(req.vendor.id);
        if (!vendor) return res.status(404).json({ success: false, message: 'Vendor not found' });

        const { idProofUrl, gstUrl } = req.body;

        if (!vendor.documents) {
            vendor.documents = { idProof: null, gst: null, contract: null };
        }

        if (idProofUrl) vendor.documents.idProof = idProofUrl;
        if (gstUrl) vendor.documents.gst = gstUrl;

        await vendor.save();

        res.status(200).json({ success: true, message: 'Documents updated successfully', documents: vendor.documents });
    } catch (err) {
        next(err);
    }
};

// @desc    Request admin approval after completing profile
// @route   POST /api/vendor/request-approval
// @access  Private/Vendor
exports.requestApproval = async (req, res, next) => {
    try {
        const vendor = await Vendor.findById(req.vendor.id);
        if (!vendor) return res.status(404).json({ success: false, message: 'Vendor not found' });

        // Incomplete vendors submit for the first time; rejected vendors fix their profile and resubmit
        if (!['Incomplete', 'Rejected'].includes(vendor.status)) {
            return res.status(400).json({ success: false, message: 'Vendor is already pending, approved or suspended' });
        }

        vendor.status = 'Pending';
        await vendor.save();

        res.status(200).json({ success: true, message: 'Profile submitted for verification successfully', status: vendor.status });
    } catch (err) {
        next(err);
    }
};

// ==========================================
// Inventory Management
// ==========================================

const Inventory = require('./Inventory');

// @desc    Get all inventory items for a vendor
// @route   GET /api/vendor/inventory
// @access  Private/Vendor
exports.getVendorInventory = async (req, res, next) => {
    try {
        const inventory = await Inventory.find({ vendor: req.vendor.id })
            .populate('category', 'name')
            .sort({ createdAt: -1 });
        
        res.status(200).json({ success: true, count: inventory.length, data: inventory });
    } catch (err) {
        next(err);
    }
};

// @desc    Create an inventory item
// @route   POST /api/vendor/inventory
// @access  Private/Vendor
exports.createInventoryItem = async (req, res, next) => {
    try {
        req.body.vendor = req.vendor.id;

        if (!req.body.category || !req.body.category.toString().trim()) {
            return res.status(400).json({ success: false, message: 'Please select a category for this item' });
        }

        if (!mongoose.Types.ObjectId.isValid(req.body.category)) {
            return res.status(400).json({ success: false, message: 'Invalid category selected' });
        }
        
        // Handle images
        if (req.files && req.files.length > 0) {
            req.body.images = req.files.map(file => file.path);
        }

        const inventoryItem = await Inventory.create(req.body);
        
        res.status(201).json({ success: true, data: inventoryItem });
    } catch (err) {
        next(err);
    }
};

// @desc    Update an inventory item
// @route   PUT /api/vendor/inventory/:id
// @access  Private/Vendor
exports.updateInventoryItem = async (req, res, next) => {
    try {
        let inventoryItem = await Inventory.findById(req.params.id);

        if (!inventoryItem) {
            return res.status(404).json({ success: false, message: 'Inventory item not found' });
        }

        if (inventoryItem.vendor.toString() !== req.vendor.id) {
            return res.status(403).json({ success: false, message: 'Not authorized to update this inventory item' });
        }

        if (req.body.category !== undefined) {
            if (!req.body.category || !req.body.category.toString().trim()) {
                delete req.body.category;
            } else if (!mongoose.Types.ObjectId.isValid(req.body.category)) {
                return res.status(400).json({ success: false, message: 'Invalid category selected' });
            }
        }

        // An item always stays with the vendor that owns it
        delete req.body.vendor;

        // Keep existing images and add new ones if uploaded
        if (req.files && req.files.length > 0) {
            const newImages = req.files.map(file => file.path);
            req.body.images = [...(inventoryItem.images || []), ...newImages];
        }

        inventoryItem = await Inventory.findByIdAndUpdate(req.params.id, req.body, {
            new: true,
            runValidators: true
        });

        res.status(200).json({ success: true, data: inventoryItem });
    } catch (err) {
        next(err);
    }
};

// @desc    Delete an inventory item
// @route   DELETE /api/vendor/inventory/:id
// @access  Private/Vendor
exports.deleteInventoryItem = async (req, res, next) => {
    try {
        const inventoryItem = await Inventory.findById(req.params.id);

        if (!inventoryItem) {
            return res.status(404).json({ success: false, message: 'Inventory item not found' });
        }

        if (inventoryItem.vendor.toString() !== req.vendor.id) {
            return res.status(403).json({ success: false, message: 'Not authorized to delete this inventory item' });
        }

        await inventoryItem.deleteOne();

        res.status(200).json({ success: true, data: {} });
    } catch (err) {
        next(err);
    }
};

// @desc    Get vendor blocked dates
// @route   GET /api/vendor/calendar/blocked-dates
// @access  Private
exports.getBlockedDates = async (req, res, next) => {
    try {
        const vendor = await Vendor.findById(req.vendor.id).select('blockedDates');
        if (!vendor) {
            return res.status(404).json({ success: false, message: 'Vendor not found' });
        }
        const formatted = (vendor.blockedDates || []).map(d => new Date(d).toISOString().split('T')[0]);
        res.status(200).json({
            success: true,
            data: Array.from(new Set(formatted))
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Add vendor blocked date
// @route   POST /api/vendor/calendar/blocked-dates
// @access  Private
exports.addBlockedDate = async (req, res, next) => {
    try {
        const { date } = req.body;
        if (!date) {
            return res.status(400).json({ success: false, message: 'Date is required (YYYY-MM-DD)' });
        }

        const targetDate = new Date(date);
        if (isNaN(targetDate.getTime())) {
            return res.status(400).json({ success: false, message: 'Invalid date format' });
        }

        const startOfDay = new Date(targetDate);
        startOfDay.setUTCHours(0, 0, 0, 0);
        const endOfDay = new Date(targetDate);
        endOfDay.setUTCHours(23, 59, 59, 999);

        const now = new Date();
        const todayStart = new Date(now);
        todayStart.setUTCHours(0, 0, 0, 0);
        if (startOfDay < todayStart) {
            return res.status(400).json({ success: false, message: 'Cannot block past dates' });
        }

        const vendor = await Vendor.findById(req.vendor.id);
        if (!vendor) {
            return res.status(404).json({ success: false, message: 'Vendor not found' });
        }

        const alreadyBlocked = (vendor.blockedDates || []).some(b => {
            const bd = new Date(b);
            return bd >= startOfDay && bd <= endOfDay;
        });

        if (alreadyBlocked) {
            return res.status(400).json({ success: false, message: 'Date is already blocked' });
        }

        const conflicting = await Booking.findOne({
            vendorId: req.vendor.id,
            eventDate: { $gte: startOfDay, $lte: endOfDay },
            status: { $in: ['Confirmed', 'In Progress'] }
        });

        if (conflicting) {
            return res.status(409).json({ success: false, message: 'Cannot block a date with an existing confirmed booking' });
        }

        vendor.blockedDates = vendor.blockedDates || [];
        vendor.blockedDates.push(startOfDay);
        await vendor.save();

        const formatted = vendor.blockedDates.map(d => new Date(d).toISOString().split('T')[0]);
        res.status(201).json({
            success: true,
            message: 'Date blocked successfully',
            data: Array.from(new Set(formatted))
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Remove vendor blocked date
// @route   DELETE /api/vendor/calendar/blocked-dates/:date
// @access  Private
exports.removeBlockedDate = async (req, res, next) => {
    try {
        const { date } = req.params;
        const targetDate = new Date(date);
        if (isNaN(targetDate.getTime())) {
            return res.status(400).json({ success: false, message: 'Invalid date format' });
        }

        const startOfDay = new Date(targetDate);
        startOfDay.setUTCHours(0, 0, 0, 0);
        const endOfDay = new Date(targetDate);
        endOfDay.setUTCHours(23, 59, 59, 999);

        const vendor = await Vendor.findById(req.vendor.id);
        if (!vendor) {
            return res.status(404).json({ success: false, message: 'Vendor not found' });
        }

        vendor.blockedDates = (vendor.blockedDates || []).filter(b => {
            const bd = new Date(b);
            return bd < startOfDay || bd > endOfDay;
        });
        await vendor.save();

        const formatted = vendor.blockedDates.map(d => new Date(d).toISOString().split('T')[0]);
        res.status(200).json({
            success: true,
            message: 'Date unblocked successfully',
            data: Array.from(new Set(formatted))
        });
    } catch (err) {
        next(err);
    }
};
