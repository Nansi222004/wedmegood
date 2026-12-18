import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { vendorApi } from '../vendorApi';
import { toast } from '../../../components/ui/Toast';

const POLL_MS = 15000;
const token = () => localStorage.getItem('vendorToken');

/**
 * The vendor's enquiries with their stage and follow-up state, kept fresh while the page is open.
 * `search` is matched on the server (customer ID, name, phone number, venue, service).
 */
export function useEnquiries(search = '', { enabled = true } = {}) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const latest = useRef(0);
  const total = useRef(null);

  const refresh = useCallback(async () => {
    const call = ++latest.current;
    try {
      const res = await vendorApi.getEnquiries(search, token());
      if (call !== latest.current) return; // an older answer arriving after a newer search
      if (!res.success) throw new Error(res.message);
      if (!search) {
        if (total.current !== null && res.data.length > total.current) toast.success('New enquiry received');
        total.current = res.data.length;
      }
      setRows(res.data);
      setError('');
    } catch (err) {
      if (call === latest.current) setError(err.message || 'Could not load your enquiries');
    }
  }, [search]);

  useEffect(() => {
    if (!enabled) return undefined;
    const first = setTimeout(refresh, search ? 300 : 0);
    const timer = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, POLL_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, refresh, search]);

  const patch = useCallback((id, change) => setRows(list => list?.map(r => (r._id === id ? { ...r, ...change } : r))), []);
  const remove = useCallback((id) => setRows(list => list?.filter(r => r._id !== id)), []);

  return { rows, error, refresh, patch, remove };
}

/** Actions shared by the enquiry and follow-up cards. */
export function useEnquiryActions(refresh) {
  const navigate = useNavigate();

  // Leaves the app for the phone's dial pad with the customer's number filled in
  const call = useCallback(async (row) => {
    try {
      const res = await vendorApi.callEnquiry(row._id, token());
      if (!res.success) throw new Error(res.message);
      window.location.href = `tel:${res.data.phone}`;
      refresh();
    } catch (err) {
      toast.error(err.message || 'Could not start the call');
    }
  }, [refresh]);

  const chat = useCallback((row) => {
    const userId = row.userId?._id || row.userId;
    if (!userId) { toast.info('This enquiry has no customer account to chat with. Please call instead.'); return; }
    navigate('/vendor/chat', { state: { leadId: row._id, userId, customerName: row.customerName } });
  }, [navigate]);

  const generateQuotation = useCallback((row) => navigate('/vendor/quotes', { state: { prefillLeadId: row._id } }), [navigate]);
  const viewQuotation = useCallback((row) => navigate('/vendor/quotes', { state: { viewQuoteId: row.quote._id } }), [navigate]);
  const openBooking = useCallback((row) => navigate(`/vendor/bookings?booking=${row.booking._id}`), [navigate]);

  return { call, chat, generateQuotation, viewQuotation, openBooking };
}
