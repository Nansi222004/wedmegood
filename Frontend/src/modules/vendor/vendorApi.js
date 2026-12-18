import { createCachedFetch } from '../../services/cachedFetch';

const BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5001/api') + '/vendor';

// Slow-changing data is reused for a few seconds; anything that changes because of other people
// (new leads/bookings/quotes, chat, notifications, earnings) is always fetched live.
const apiFetch = createCachedFetch({
    ttlMs: 15000,
    neverCache: /\/(enquiries|pending-purchases|leads|lead-offers|lead-insights|lead-settings|complaints|customer-reports|todos|money|bookings|quotes|notifications|conversations|messages|earnings|transactions|withdrawals|stats|support)(\/|\?|$)/
});

export const vendorApi = {
    register: async (data) => {
        const response = await apiFetch(`${BASE_URL}/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        return response.json();
    },

    login: async (email, password) => {
        const response = await apiFetch(`${BASE_URL}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password })
        });
        return response.json();
    },

    sendRegistrationOtp: async (phone) => {
        const response = await apiFetch(`${BASE_URL}/send-otp`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phone })
        });
        return response.json();
    },

    sendLoginOtp: async (phone) => {
        const response = await apiFetch(`${BASE_URL}/send-otp`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phone, purpose: 'login' })
        });
        return response.json();
    },

    loginWithOtp: async (phone, otp) => {
        const response = await apiFetch(`${BASE_URL}/login-otp`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phone, otp })
        });
        return response.json();
    },

    verifyRegistrationOtp: async (phone, otp) => {
        const response = await apiFetch(`${BASE_URL}/verify-otp`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phone, otp })
        });
        return response.json();
    },

    uploadPublicMedia: async (file) => {
        const formData = new FormData();
        formData.append('file', file);
        const response = await apiFetch(`${BASE_URL}/upload/public`, {
            method: 'POST',
            body: formData
        });
        return response.json();
    },

    uploadPublicMultipleMedia: async (files) => {
        const formData = new FormData();
        files.forEach(file => formData.append('files', file));
        const response = await apiFetch(`${BASE_URL}/upload-multiple/public`, {
            method: 'POST',
            body: formData
        });
        return response.json();
    },

    updateOnboarding: async (step, data, token) => {

        const response = await apiFetch(`${BASE_URL}/onboarding/${step}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(data)
        });
        return response.json();
    },

    getProfile: async (token) => {
        const response = await apiFetch(`${BASE_URL}/me`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });
        return response.json();
    },

    uploadMedia: async (file, token) => {
        const formData = new FormData();
        formData.append('file', file);
        const response = await apiFetch(`${BASE_URL}/upload`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`
            },
            body: formData
        });
        return response.json();
    },

    uploadMultipleMedia: async (files, token) => {
        const formData = new FormData();
        files.forEach(file => formData.append('files', file));
        const response = await apiFetch(`${BASE_URL}/upload-multiple`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`
            },
            body: formData
        });
        return response.json();
    },

    uploadMediaWithProgress: (file, token, onProgress) => {
        const xhr = new XMLHttpRequest();
        const formData = new FormData();
        formData.append('file', file);

        const promise = new Promise((resolve, reject) => {
            xhr.upload.addEventListener('progress', (e) => {
                if (e.lengthComputable && onProgress) {
                    const percentage = Math.round((e.loaded * 100) / e.total);
                    onProgress({ loaded: e.loaded, total: e.total, percentage });
                }
            });

            xhr.addEventListener('load', () => {
                if (xhr.status >= 200 && xhr.status < 300) {
                    try {
                        const data = JSON.parse(xhr.responseText);
                        resolve(data);
                    } catch (e) {
                        reject(new Error('Invalid JSON response from server'));
                    }
                } else {
                    try {
                        const errData = JSON.parse(xhr.responseText);
                        reject(new Error(errData.message || `Upload failed with status ${xhr.status}`));
                    } catch (e) {
                        reject(new Error(`Upload failed with status ${xhr.status}`));
                    }
                }
            });

            xhr.addEventListener('error', () => {
                reject(new Error('Network error during file upload'));
            });

            xhr.addEventListener('abort', () => {
                reject(new Error('Upload aborted'));
            });

            xhr.open('POST', `${BASE_URL}/upload`);
            if (token) {
                xhr.setRequestHeader('Authorization', `Bearer ${token}`);
            }
            xhr.send(formData);
        });

        return {
            promise,
            abort: () => xhr.abort()
        };
    },

    uploadMultipleMediaWithProgress: (files, token, onProgress) => {
        const xhr = new XMLHttpRequest();
        const formData = new FormData();
        files.forEach(file => formData.append('files', file));

        const promise = new Promise((resolve, reject) => {
            xhr.upload.addEventListener('progress', (e) => {
                if (e.lengthComputable && onProgress) {
                    const percentage = Math.round((e.loaded * 100) / e.total);
                    onProgress({ loaded: e.loaded, total: e.total, percentage });
                }
            });

            xhr.addEventListener('load', () => {
                if (xhr.status >= 200 && xhr.status < 300) {
                    try {
                        const data = JSON.parse(xhr.responseText);
                        resolve(data);
                    } catch (e) {
                        reject(new Error('Invalid JSON response from server'));
                    }
                } else {
                    try {
                        const errData = JSON.parse(xhr.responseText);
                        reject(new Error(errData.message || `Upload failed with status ${xhr.status}`));
                    } catch (e) {
                        reject(new Error(`Upload failed with status ${xhr.status}`));
                    }
                }
            });

            xhr.addEventListener('error', () => {
                reject(new Error('Network error during file upload'));
            });

            xhr.addEventListener('abort', () => {
                reject(new Error('Upload aborted'));
            });

            xhr.open('POST', `${BASE_URL}/upload-multiple`);
            if (token) {
                xhr.setRequestHeader('Authorization', `Bearer ${token}`);
            }
            xhr.send(formData);
        });

        return {
            promise,
            abort: () => xhr.abort()
        };
    },

    getStats: async (token) => {
        const response = await apiFetch(`${BASE_URL}/stats`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    getLeads: async (token) => {
        const response = await apiFetch(`${BASE_URL}/leads`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    // Enquiries with their stage, and the customer follow-up
    getEnquiries: async (search, token) => {
        const response = await apiFetch(`${BASE_URL}/enquiries${search ? `?q=${encodeURIComponent(search)}` : ''}`, { headers: { 'Authorization': `Bearer ${token}` } });
        return response.json();
    },

    getEnquiryRequirement: async (id, token) => {
        const response = await apiFetch(`${BASE_URL}/enquiries/${id}/requirement`, { headers: { 'Authorization': `Bearer ${token}` } });
        return response.json();
    },

    getEnquiryHistory: async (id, token) => {
        const response = await apiFetch(`${BASE_URL}/enquiries/${id}/history`, { headers: { 'Authorization': `Bearer ${token}` } });
        return response.json();
    },

    callEnquiry: async (id, token) => {
        const response = await apiFetch(`${BASE_URL}/enquiries/${id}/call`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    remindEnquiry: async (id, token) => {
        const response = await apiFetch(`${BASE_URL}/enquiries/${id}/remind`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    scheduleFollowUp: async (id, slot, token) => {
        const response = await apiFetch(`${BASE_URL}/enquiries/${id}/follow-ups`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify(slot)
        });
        return response.json();
    },

    cancelFollowUp: async (id, followUpId, token) => {
        const response = await apiFetch(`${BASE_URL}/enquiries/${id}/follow-ups/${followUpId}`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    setAutoFollowUp: async (id, enabled, token) => {
        const response = await apiFetch(`${BASE_URL}/enquiries/${id}/auto-follow-up`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify({ enabled })
        });
        return response.json();
    },

    getPendingPurchases: async (token) => {
        const response = await apiFetch(`${BASE_URL}/pending-purchases`, { headers: { 'Authorization': `Bearer ${token}` } });
        return response.json();
    },

    getWeatherToday: async (token) => {
        const response = await apiFetch(`${BASE_URL}/weather`, { headers: { 'Authorization': `Bearer ${token}` } });
        return response.json();
    },

    updateLeadStatus: async (id, payload, token) => {
        const bodyData = typeof payload === 'object' ? payload : { status: payload };
        const response = await apiFetch(`${BASE_URL}/leads/${id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(bodyData)
        });
        return response.json();
    },

    getBookings: async (token) => {
        const response = await apiFetch(`${BASE_URL}/bookings`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    // Cancelling a booking needs a reason
    updateBookingStatus: async (id, status, token, reason) => {
        const response = await apiFetch(`${BASE_URL}/bookings/${id}/status`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ status, reason })
        });
        return response.json();
    },

    // Finalised amount and payments received outside the app (reference entries)
    setBookingFinalAmount: async (id, finalAmount, token) => {
        const response = await apiFetch(`${BASE_URL}/bookings/${id}/final-amount`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ finalAmount })
        });
        return response.json();
    },

    addBookingPaymentEntry: async (id, entry, token) => {
        const response = await apiFetch(`${BASE_URL}/bookings/${id}/payment-entries`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(entry)
        });
        return response.json();
    },

    deleteBookingPaymentEntry: async (id, entryId, token) => {
        const response = await apiFetch(`${BASE_URL}/bookings/${id}/payment-entries/${entryId}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    getReviews: async (token) => {
        const response = await apiFetch(`${BASE_URL}/reviews`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    replyToReview: async (id, reply, token) => {
        const response = await apiFetch(`${BASE_URL}/reviews/${id}/reply`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ reply })
        });
        return response.json();
    },

    getNotifications: async (token) => {
        const response = await apiFetch(`${BASE_URL}/notifications`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    markNotificationRead: async (id, token) => {
        const response = await apiFetch(`${BASE_URL}/notifications/${id}/read`, {
            method: 'PUT',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    getSubscriptionPlans: async (token) => {
        const headers = token ? { 'Authorization': `Bearer ${token}` } : {};
        const response = await apiFetch(`${BASE_URL}/subscription/plans`, {
            method: 'GET',
            headers
        });
        return response.json();
    },

    createSubscriptionOrder: async (data, token) => {
        const response = await apiFetch(`${BASE_URL}/subscription/order`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(data)
        });
        return response.json();
    },

    verifySubscriptionPayment: async (data, token) => {
        const response = await apiFetch(`${BASE_URL}/subscription/verify`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(data)
        });
        return response.json();
    },

    updateProfile: async (data, token) => {
        const response = await apiFetch(`${BASE_URL}/settings`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(data)
        });
        return response.json();
    },

    changePassword: async (currentPassword, newPassword, token) => {
        const response = await apiFetch(`${BASE_URL}/settings/password`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ currentPassword, newPassword })
        });
        return response.json();
    },

    deactivateAccount: async (token) => {
        const response = await apiFetch(`${BASE_URL}/settings/deactivate`, {
            method: 'PUT',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },



    getQuotes: async (token) => {
        const response = await apiFetch(`${BASE_URL}/quotes`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    createQuote: async (data, token) => {
        const response = await apiFetch(`${BASE_URL}/quotes`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(data)
        });
        return response.json();
    },

    updateQuote: async (id, data, token) => {
        const response = await apiFetch(`${BASE_URL}/quotes/${id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(data)
        });
        return response.json();
    },

    createBooking: async (data, token) => {
        const response = await apiFetch(`${BASE_URL}/bookings`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(data)
        });
        return response.json();
    },

    deleteQuote: async (id, token) => {
        const response = await apiFetch(`${BASE_URL}/quotes/${id}`, {
            method: 'DELETE',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });
        return response.json();
    },

    downloadQuotePdf: async (id, token) => {
        const response = await apiFetch(`${BASE_URL}/quotes/${id}/pdf`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (!response.ok) throw new Error('Failed to download PDF quotation');
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Quote_${id}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
    },

    getEarnings: async (token) => {
        const response = await apiFetch(`${BASE_URL}/earnings`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    getTransactions: async (token, params = {}) => {
        const query = new URLSearchParams(params).toString();
        const url = `${BASE_URL}/transactions${query ? `?${query}` : ''}`;
        const response = await apiFetch(url, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    getWithdrawals: async (token) => {
        const response = await apiFetch(`${BASE_URL}/withdrawals`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    requestWithdrawal: async (data, token) => {
        const response = await apiFetch(`${BASE_URL}/withdrawals`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(data)
        });
        return response.json();
    },

    updatePortfolio: async (data, token) => {
        const response = await apiFetch(`${BASE_URL}/portfolio`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ portfolio: data })
        });
        return response.json();
    },

    getDashboardBanners: async (token) => {
        const response = await apiFetch(`${BASE_URL}/banners`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    getFAQs: async () => {
        const response = await apiFetch(`${BASE_URL.replace('/vendor', '/admin')}/faqs`);
        return response.json();
    },

    getSupportConfig: async () => {
        const response = await apiFetch(`${BASE_URL.replace('/vendor', '/admin')}/support-config`);
        return response.json();
    },

    // ---------------------------------
    // Service Management
    // ---------------------------------
    getCategories: async () => {
        const response = await apiFetch(`${BASE_URL.replace('/vendor', '/admin')}/categories`);
        return response.json();
    },

    getServices: async (token) => {
        const response = await apiFetch(`${BASE_URL}/services`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    createService: async (formData, token) => {
        const response = await apiFetch(`${BASE_URL}/services`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` },
            body: formData
        });
        return response.json();
    },

    updateService: async (id, formData, token) => {
        const response = await apiFetch(`${BASE_URL}/services/${id}`, {
            method: 'PUT',
            headers: { 'Authorization': `Bearer ${token}` },
            body: formData
        });
        return response.json();
    },

    deleteService: async (id, token) => {
        const response = await apiFetch(`${BASE_URL}/services/${id}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    getDynamicVendorServices: async (token) => {
        const response = await apiFetch(`${BASE_URL}/dynamic-services`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    createDynamicVendorService: async (data, token) => {
        const response = await apiFetch(`${BASE_URL}/dynamic-services`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` },
            body: data
        });
        return response.json();
    },

    getProfileProgress: async (token) => {
        const response = await apiFetch(`${BASE_URL}/profile-progress`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    uploadMissingDocuments: async (data, token) => {
        const response = await apiFetch(`${BASE_URL}/upload-document`, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}` 
            },
            body: JSON.stringify(data)
        });
        return response.json();
    },

    requestApproval: async (token) => {
        const response = await apiFetch(`${BASE_URL}/request-approval`, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}` 
            }
        });
        return response.json();
    },

    getInventory: async (token) => {
        const response = await apiFetch(`${BASE_URL}/inventory`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    createInventoryItem: async (data, token) => {
        const response = await apiFetch(`${BASE_URL}/inventory`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` },
            body: data // FormData for file uploads
        });
        return response.json();
    },

    updateInventoryItem: async (id, data, token) => {
        const response = await apiFetch(`${BASE_URL}/inventory/${id}`, {
            method: 'PUT',
            headers: { 'Authorization': `Bearer ${token}` },
            body: data // FormData for file uploads
        });
        return response.json();
    },

    deleteInventoryItem: async (id, token) => {
        const response = await apiFetch(`${BASE_URL}/inventory/${id}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    getBlockedDates: async (token) => {
        const response = await apiFetch(`${BASE_URL}/calendar/blocked-dates`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    addBlockedDate: async (date, token) => {
        const response = await apiFetch(`${BASE_URL}/calendar/blocked-dates`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ date })
        });
        return response.json();
    },

    removeBlockedDate: async (date, token) => {
        const response = await apiFetch(`${BASE_URL}/calendar/blocked-dates/${encodeURIComponent(date)}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    // Lead offers (the buzzer), insights, service area and lead reports
    getActiveLeadOffers: async (token) => {
        const response = await apiFetch(`${BASE_URL}/lead-offers/active`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    getLeadOfferReasons: async (token) => {
        const response = await apiFetch(`${BASE_URL}/lead-offers/reasons`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    acknowledgeLeadOffer: async (offerId, token) => {
        const response = await apiFetch(`${BASE_URL}/lead-offers/${offerId}/ack`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    acceptLeadOffer: async (offerId, token) => {
        const response = await apiFetch(`${BASE_URL}/lead-offers/${offerId}/accept`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    declineLeadOffer: async (offerId, reason, note, token) => {
        const response = await apiFetch(`${BASE_URL}/lead-offers/${offerId}/decline`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ reason, note })
        });
        return response.json();
    },

    getLeadInsights: async (token, days = 90) => {
        const response = await apiFetch(`${BASE_URL}/lead-insights?days=${days}`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    getLeadSettings: async (token) => {
        const response = await apiFetch(`${BASE_URL}/lead-settings`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        return response.json();
    },

    updateLeadSettings: async (payload, token) => {
        const response = await apiFetch(`${BASE_URL}/lead-settings`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(payload)
        });
        return response.json();
    },

    // Complaints about the vendor
    getComplaints: async (token) => {
        const response = await apiFetch(`${BASE_URL}/complaints`, { method: 'GET', headers: { 'Authorization': `Bearer ${token}` } });
        return response.json();
    },

    // Dashboard earnings chart: range 'week' | 'month' | 'year'
    getEarningsChart: async (range, token) => {
        const response = await apiFetch(`${BASE_URL}/earnings/chart?range=${range}`, { method: 'GET', headers: { 'Authorization': `Bearer ${token}` } });
        return response.json();
    },

    // The vendor's money notebook: type 'Expense' or 'Payment', month 'YYYY-MM'
    getMoneyEntries: async (type, month, token) => {
        const response = await apiFetch(`${BASE_URL}/money?type=${type}${month ? `&month=${month}` : ''}`, { method: 'GET', headers: { 'Authorization': `Bearer ${token}` } });
        return response.json();
    },

    addMoneyEntry: async (body, token) => {
        const response = await apiFetch(`${BASE_URL}/money`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify(body)
        });
        return response.json();
    },

    updateMoneyEntry: async (id, body, token) => {
        const response = await apiFetch(`${BASE_URL}/money/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify(body)
        });
        return response.json();
    },

    deleteMoneyEntry: async (id, token) => {
        const response = await apiFetch(`${BASE_URL}/money/${id}`, { method: 'DELETE', headers: { 'Authorization': `Bearer ${token}` } });
        return response.json();
    },

    // The vendor's own to-do list
    getTodos: async (token) => {
        const response = await apiFetch(`${BASE_URL}/todos`, { method: 'GET', headers: { 'Authorization': `Bearer ${token}` } });
        return response.json();
    },

    addTodo: async (text, token) => {
        const response = await apiFetch(`${BASE_URL}/todos`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify({ text })
        });
        return response.json();
    },

    updateTodo: async (id, body, token) => {
        const response = await apiFetch(`${BASE_URL}/todos/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify(body)
        });
        return response.json();
    },

    deleteTodo: async (id, token) => {
        const response = await apiFetch(`${BASE_URL}/todos/${id}`, { method: 'DELETE', headers: { 'Authorization': `Bearer ${token}` } });
        return response.json();
    },

    // Customer behaviour reports: confirmed reports are shown to every vendor (without the reporter)
    getCustomerReports: async (token) => {
        const response = await apiFetch(`${BASE_URL}/customer-reports`, { method: 'GET', headers: { 'Authorization': `Bearer ${token}` } });
        return response.json();
    },

    createCustomerReport: async (body, token) => {
        const response = await apiFetch(`${BASE_URL}/customer-reports`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify(body)
        });
        return response.json();
    },

    getLeadCustomerConduct: async (leadId, token) => {
        const response = await apiFetch(`${BASE_URL}/leads/${leadId}/customer-conduct`, { method: 'GET', headers: { 'Authorization': `Bearer ${token}` } });
        return response.json();
    },

    respondComplaint: async (id, body, token) => {
        const response = await apiFetch(`${BASE_URL}/complaints/${id}/respond`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify(body)
        });
        return response.json();
    },

    appealComplaint: async (id, reason, token) => {
        const response = await apiFetch(`${BASE_URL}/complaints/${id}/appeal`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify({ reason })
        });
        return response.json();
    },

    reportLead: async (leadId, reason, note, token) => {
        const response = await apiFetch(`${BASE_URL}/leads/${leadId}/report`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ reason, note })
        });
        return response.json();
    }
};
