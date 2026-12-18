import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../../../components/ui/Icon';
import PrivateImage from '../../../components/common/PrivateImage';
import { toast } from '../../../components/ui/Toast';
import { vendorApi } from '../vendorApi';
import { useVendorState } from '../useVendorState';
import { copyText, dayKey, fmtDate, fmtDateTime, fmtRelative, inr } from './helpers';

const token = () => localStorage.getItem('vendorToken');

/** Dialog used by all enquiry and booking actions: bottom sheet on phones, centred on desktop. */
export const Sheet = ({ title, subtitle, onClose, children, footer }) => {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.lenis?.stop?.();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
      window.lenis?.start?.();
    };
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-[9990] flex items-end sm:items-center justify-center sm:p-6" style={{ fontFamily: "'Poppins', sans-serif" }} role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-slate-900/60" onClick={onClose} />
      <div className="relative w-full sm:max-w-lg max-h-[88vh] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3 border-b border-slate-100">
          <div className="min-w-0">
            <h3 className="text-[16px] font-semibold text-slate-900 leading-tight">{title}</h3>
            {subtitle && <p className="text-[12px] text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="h-8 w-8 shrink-0 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center cursor-pointer">
            <Icon name="x" size="xs" />
          </button>
        </div>
        <div data-lenis-prevent className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+1rem)] border-t border-slate-100">{footer}</div>}
      </div>
    </div>,
    document.body
  );
};

const Loading = ({ error }) => (
  <p className="py-10 text-center text-[12px] text-slate-500">{error || 'Loading...'}</p>
);

const primaryBtn = 'rounded-xl bg-[#8E0F43] text-white text-[13px] font-semibold px-4 py-2.5 disabled:opacity-50 cursor-pointer active:scale-[0.98] transition-transform';

/** Customer ID with a copy button. It exists only once the booking is confirmed. */
export const CustomerId = ({ value, className = '' }) => {
  if (!value) return <span className={`block text-[11px] leading-snug text-slate-500 ${className}`}>ID after confirmation</span>;
  return (
    <button
      type="button"
      onClick={async (e) => {
        e.stopPropagation();
        if (await copyText(value)) toast.success('Customer ID copied', 1500);
        else toast.error('Could not copy the ID');
      }}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[11.5px] font-medium text-slate-600 cursor-pointer ${className}`}
      title="Copy customer ID"
    >
      ID: {value}
      <svg className="w-3.5 h-3.5 text-[#8E0F43]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a1 1 0 0 1 1-1h9" strokeLinecap="round" />
      </svg>
    </button>
  );
};

// ---------------------------------------------------------------------------------------------
// Requirement form
// ---------------------------------------------------------------------------------------------

/** The customer's requirement form as they filled it in, with their reference photos. */
export const RequirementDetails = ({ leadId }) => {
  const { vendorState } = useVendorState();
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null); // index of the photo on screen

  useEffect(() => {
    let alive = true;
    vendorApi.getEnquiryRequirement(leadId, token())
      .then(r => { if (alive) (r.success ? setForm(r.data) : setError(r.message)); })
      .catch(() => { if (alive) setError('Could not load the requirement form'); });
    return () => { alive = false; };
  }, [leadId]);

  if (!form) return <Loading error={error} />;
  const place = [form.city, form.district !== form.city && form.district, form.state, form.pincode].filter(Boolean).join(', ');
  const fields = [
    ['Event', form.eventType],
    ['Service needed', form.service],
    ['Event date', fmtDate(form.eventDate)],
    ['Event time', form.eventTime],
    ['Venue', form.venueName],
    ['Address', form.venueAddress],
    ['City', place],
    ['Venue type', form.venueType !== 'Not Specified' && form.venueType],
    ['Guests', form.guestCount > 0 && form.guestCount],
    ['Budget for this service', form.budget > 0 && inr(form.budget)],
    ['Submitted on', fmtDateTime(form.submittedAt)]
  ].filter(([, v]) => v);
  const texts = [['Requirements', form.requirements], ['Message', form.message !== form.requirements && form.message], ['Notes from the customer', form.notes]].filter(([, v]) => v);

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        {fields.map(([label, value]) => (
          <div key={label} className={label === 'Address' ? 'col-span-2' : ''}>
            <dt className="text-[10.5px] text-slate-500">{label}</dt>
            <dd className="text-[13px] font-medium text-slate-900 break-words">{value}</dd>
          </div>
        ))}
      </dl>
      {texts.map(([label, value]) => (
        <div key={label}>
          <p className="text-[10.5px] text-slate-500 mb-1">{label}</p>
          <p className="text-[13px] text-slate-800 leading-relaxed whitespace-pre-line bg-slate-50 rounded-xl p-3">{value}</p>
        </div>
      ))}
      {form.photos.length > 0 && (
        <div>
          <p className="text-[10.5px] text-slate-500 mb-1.5">Reference photos (private, for this quotation only)</p>
          <div className="flex gap-2 overflow-x-auto no-scrollbar select-none" onContextMenu={(e) => e.preventDefault()}>
            {form.photos.map((src, i) => (
              <button key={src} type="button" onClick={() => setOpen(i)} aria-label={`Open reference photo ${i + 1}`} className="h-20 w-20 shrink-0 rounded-xl overflow-hidden border border-slate-200 cursor-pointer">
                <PrivateImage src={src} token={token()} alt="" className="h-full w-full object-cover pointer-events-none" />
              </button>
            ))}
          </div>
        </div>
      )}
      {open !== null && createPortal(
        <div className="fixed inset-0 z-[99999] bg-black/90 flex items-center justify-center p-4 select-none" onClick={() => setOpen(null)} onContextMenu={(e) => e.preventDefault()}>
          <div className="relative max-w-3xl w-full" onClick={(e) => e.stopPropagation()}>
            <PrivateImage src={form.photos[open]} token={token()} alt="Customer reference" className="w-full max-h-[80vh] min-h-[200px] object-contain rounded-xl pointer-events-none" />
            <div className="absolute inset-0 pointer-events-none flex items-center justify-center overflow-hidden">
              <span className="text-white/25 text-2xl sm:text-4xl font-black uppercase tracking-widest rotate-[-25deg] whitespace-nowrap">Utsavo · {vendorState?.businessName || 'Vendor'} · Private</span>
            </div>
            <div className="flex items-center justify-between mt-3 text-white text-xs">
              <button type="button" disabled={open === 0} onClick={() => setOpen(open - 1)} className="px-3 py-1.5 rounded-lg bg-white/10 disabled:opacity-30">Previous</button>
              <span>{open + 1} of {form.photos.length}</span>
              <button type="button" disabled={open >= form.photos.length - 1} onClick={() => setOpen(open + 1)} className="px-3 py-1.5 rounded-lg bg-white/10 disabled:opacity-30">Next</button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export const RequirementSheet = ({ row, onClose }) => (
  <Sheet title="Requirement form" subtitle={`Filled in by ${row.customerName}`} onClose={onClose}>
    <RequirementDetails leadId={row._id} />
  </Sheet>
);

// ---------------------------------------------------------------------------------------------
// Follow-up history
// ---------------------------------------------------------------------------------------------

const ENTRY_STYLE = {
  enquiry: ['mail', 'bg-slate-100 text-slate-600'],
  call: ['phone', 'bg-sky-100 text-sky-700'],
  reminder: ['bell', 'bg-violet-100 text-violet-700'],
  upcoming: ['clock', 'bg-amber-100 text-amber-700'],
  skipped: ['info', 'bg-slate-100 text-slate-500'],
  quote: ['book', 'bg-violet-100 text-violet-700'],
  opened: ['eye', 'bg-emerald-100 text-emerald-700'],
  customer: ['user', 'bg-emerald-100 text-emerald-700'],
  chat: ['chat', 'bg-sky-100 text-sky-700'],
  payment: ['money', 'bg-emerald-100 text-emerald-700'],
  booking: ['check', 'bg-emerald-100 text-emerald-700'],
  cancelled: ['x', 'bg-rose-100 text-rose-700']
};

const Receipt = ({ receipt }) => {
  if (!receipt) return null;
  if (receipt.openedAt) return <p className="text-[11.5px] font-medium text-emerald-700">✓✓ Opened on {fmtDateTime(receipt.openedAt)}</p>;
  if (receipt.deliveredAt) return <p className="text-[11.5px] text-slate-600">✓ Shown on their screen on {fmtDateTime(receipt.deliveredAt)}, not opened</p>;
  return <p className="text-[11.5px] text-rose-700">Not opened yet</p>;
};

export const HistorySheet = ({ row, onClose }) => {
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    vendorApi.getEnquiryHistory(row._id, token())
      .then(r => { if (alive) (r.success ? setEntries(r.data) : setError(r.message)); })
      .catch(() => { if (alive) setError('Could not load the history'); });
    return () => { alive = false; };
  }, [row._id]);

  return (
    <Sheet title="Follow-up history" subtitle={`Every contact with ${row.customerName}, newest first`} onClose={onClose}>
      {!entries ? <Loading error={error} /> : (
        <ol className="relative space-y-4 before:absolute before:left-[15px] before:top-2 before:bottom-2 before:w-px before:bg-slate-200">
          {entries.map((e, i) => {
            const [icon, tone] = ENTRY_STYLE[e.type] || ENTRY_STYLE.enquiry;
            return (
              <li key={i} className="relative flex gap-3">
                <span className={`relative z-10 h-8 w-8 shrink-0 rounded-full flex items-center justify-center ring-4 ring-white ${tone}`}><Icon name={icon} size="xs" /></span>
                <div className="min-w-0 pt-0.5">
                  <p className="text-[13px] font-semibold text-slate-900 leading-snug">{e.title}</p>
                  {e.detail && <p className="text-[12px] text-slate-600 break-words">{e.detail}</p>}
                  <p className="text-[11.5px] text-slate-500">{fmtDateTime(e.at)}</p>
                  <Receipt receipt={e.receipt} />
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Sheet>
  );
};

// ---------------------------------------------------------------------------------------------
// Set a reminder: calendar, time slots, automatic on/off
// ---------------------------------------------------------------------------------------------

const SLOTS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
const slotLabel = (h) => `${h % 12 || 12}:00 ${h < 12 ? 'AM' : 'PM'}`;
const slotTime = (key, h) => new Date(`${key}T${String(h).padStart(2, '0')}:00:00+05:30`);
const REMINDER_INFO = {
  contact: ['Message to the customer', 'Asks the customer to reply or answer your call.'],
  quotation: ['Quotation reminder', 'Asks the customer to open the quotation and respond.'],
  advance: ['Advance payment reminder', 'Asks the customer to pay the advance and confirm the booking.'],
  reengage: ['Follow up again', 'Asks whether the customer still wants to book and would like a new quotation.']
};

export const Toggle = ({ on, onChange, label, disabled }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
    className={`relative h-6 w-11 shrink-0 rounded-full transition-colors cursor-pointer disabled:opacity-50 ${on ? 'bg-emerald-600' : 'bg-slate-300'}`}>
    <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
  </button>
);

export const ReminderSheet = ({ row, onClose, onChanged }) => {
  const kind = row.reminder.kind;
  const todayKey = dayKey(Date.now());
  const lastKey = dayKey(row.reminder.until);
  const [month, setMonth] = useState(todayKey.slice(0, 7));
  const [date, setDate] = useState('');
  const [hour, setHour] = useState(null);
  const [busy, setBusy] = useState(false);
  const [name, about] = REMINDER_INFO[kind];

  const run = useCallback(async (action) => {
    setBusy(true);
    try {
      const r = await action();
      if (!r.success) throw new Error(r.message);
      toast.success(r.message);
      await onChanged();
      return true;
    } catch (err) {
      toast.error(err.message || 'Could not reach the server');
      return false;
    } finally {
      setBusy(false);
    }
  }, [onChanged]);

  const [y, m] = month.split('-').map(Number);
  const blanks = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const slotOpen = (key, h) => { const t = slotTime(key, h); return t > new Date() && t <= new Date(row.reminder.until); };
  const dayOpen = (key) => key >= todayKey && key <= lastKey && SLOTS.some(h => slotOpen(key, h));

  return (
    <Sheet
      title={name}
      subtitle={`${row.customerName} · ${about}`}
      onClose={onClose}
      footer={
        <div className="flex gap-2">
          <button type="button" disabled={busy} onClick={async () => { if (await run(() => vendorApi.remindEnquiry(row._id, token()))) onClose(); }}
            className="flex-1 rounded-xl border border-[#8E0F43] text-[#8E0F43] text-[13px] font-semibold py-2.5 disabled:opacity-50 cursor-pointer">
            Send now
          </button>
          <button type="button" disabled={busy || !date || hour === null}
            onClick={async () => { if (await run(() => vendorApi.scheduleFollowUp(row._id, { date, hour }, token()))) { setDate(''); setHour(null); } }}
            className={`flex-1 ${primaryBtn}`}>
            Set reminder
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {['quotation', 'advance'].includes(kind) && (
          <div className="flex items-center justify-between gap-4 rounded-2xl bg-slate-50 p-3.5">
            <div>
              <p className="text-[13px] font-semibold text-slate-900">Automatic reminders {row.autoFollowUp ? 'on' : 'off'}</p>
              <p className="text-[11.5px] text-slate-600">{row.autoFollowUp
                ? `Sent for you at 11:00 AM on set days.${row.nextFollowUp?.mode === 'auto' ? ` Next: ${fmtRelative(row.nextFollowUp.at)}.` : ''}`
                : 'Only the reminders you set yourself are sent.'}</p>
            </div>
            <Toggle on={row.autoFollowUp} disabled={busy} label="Automatic reminders" onChange={(on) => run(() => vendorApi.setAutoFollowUp(row._id, on, token()))} />
          </div>
        )}

        {row.scheduled.length > 0 && (
          <div>
            <p className="text-[12px] font-semibold text-slate-700 mb-1.5">Reminders you have set</p>
            {row.scheduled.map(f => (
              <div key={f._id} className="flex items-center justify-between py-1.5 text-[13px] text-slate-800">
                {fmtRelative(f.at)}
                <button type="button" disabled={busy} onClick={() => run(() => vendorApi.cancelFollowUp(row._id, f._id, token()))} className="text-[12px] font-semibold text-rose-700 cursor-pointer">Remove</button>
              </div>
            ))}
          </div>
        )}

        <div>
          <div className="flex items-center justify-between mb-2">
            <p className="text-[12px] font-semibold text-slate-700">{new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</p>
            {lastKey.slice(0, 7) !== todayKey.slice(0, 7) && (
              <button type="button" onClick={() => setMonth(month === todayKey.slice(0, 7) ? lastKey.slice(0, 7) : todayKey.slice(0, 7))} className="text-[12px] font-semibold text-[#8E0F43] cursor-pointer">
                {month === todayKey.slice(0, 7) ? 'Next month' : 'This month'}
              </button>
            )}
          </div>
          <div className="grid grid-cols-7 gap-1 text-center">
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <span key={i} className="text-[10.5px] text-slate-500 py-1">{d}</span>)}
            {Array.from({ length: blanks }, (_, i) => <span key={`b${i}`} />)}
            {Array.from({ length: days }, (_, i) => {
              const key = `${month}-${String(i + 1).padStart(2, '0')}`;
              const open = dayOpen(key);
              return (
                <button key={key} type="button" disabled={!open} onClick={() => { setDate(key); setHour(null); }}
                  className={`h-9 rounded-lg text-[13px] ${date === key ? 'bg-[#8E0F43] text-white font-semibold' : open ? 'bg-rose-50 text-slate-900 font-medium cursor-pointer' : 'text-slate-300'}`}>
                  {i + 1}
                </button>
              );
            })}
          </div>
        </div>

        {date && (
          <div>
            <p className="text-[12px] font-semibold text-slate-700 mb-2">Time</p>
            <div className="grid grid-cols-4 gap-1.5">
              {SLOTS.map(h => (
                <button key={h} type="button" disabled={!slotOpen(date, h)} onClick={() => setHour(h)}
                  className={`h-9 rounded-lg text-[12px] border ${hour === h ? 'bg-[#8E0F43] border-[#8E0F43] text-white font-semibold' : 'border-slate-200 text-slate-800 cursor-pointer disabled:text-slate-300 disabled:cursor-default'}`}>
                  {slotLabel(h)}
                </button>
              ))}
            </div>
          </div>
        )}

        <p className="text-[12px] text-slate-600 leading-relaxed">
          Reminders are possible until {fmtDate(row.reminder.until)}.{['quotation', 'advance'].includes(kind) && ' A quotation is valid for one week only.'}
          {' '}The message tells the customer that after one week the price may change or remain the same, based on market conditions.
        </p>
      </div>
    </Sheet>
  );
};

// ---------------------------------------------------------------------------------------------
// Cancel a booking: the reason is mandatory
// ---------------------------------------------------------------------------------------------

const CANCEL_REASONS = ['Customer asked to cancel', 'Event postponed or date changed', 'Payment not received', 'I am not available on this date'];

export const CancelBookingSheet = ({ booking, onClose, onCancelled }) => {
  const [choice, setChoice] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const reason = choice === 'Other' ? note.trim() : [choice, note.trim()].filter(Boolean).join(': ');
  const ready = choice && (choice !== 'Other' || note.trim().length >= 3);

  const submit = async () => {
    setBusy(true);
    try {
      const r = await vendorApi.updateBookingStatus(booking._id, 'Cancelled', token(), reason);
      if (!r.success) throw new Error(r.message);
      onCancelled(r.data);
      onClose();
      toast.success(`Booking cancelled. ${fmtDate(booking.eventDate)} is available again.`);
    } catch (err) {
      toast.error(err.message || 'Could not cancel the booking');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      title="Cancel this booking?"
      subtitle={`${booking.customerName || 'Customer'} · ${fmtDate(booking.eventDate)}`}
      onClose={onClose}
      footer={
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="flex-1 rounded-xl border border-slate-300 text-slate-700 text-[13px] font-semibold py-2.5 cursor-pointer">Keep booking</button>
          <button type="button" disabled={!ready || busy} onClick={submit} className="flex-1 rounded-xl bg-rose-600 text-white text-[13px] font-semibold py-2.5 disabled:opacity-50 cursor-pointer">{busy ? 'Cancelling...' : 'Cancel booking'}</button>
        </div>
      }
    >
      <fieldset className="space-y-2">
        <legend className="text-[13px] font-semibold text-slate-800 mb-2">Reason (required)</legend>
        {[...CANCEL_REASONS, 'Other'].map(r => (
          <label key={r} className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-[13px] text-slate-800 cursor-pointer ${choice === r ? 'border-[#8E0F43] bg-rose-50' : 'border-slate-200'}`}>
            <input type="radio" name="cancel-reason" className="accent-[#8E0F43]" checked={choice === r} onChange={() => setChoice(r)} />
            {r}
          </label>
        ))}
        <textarea rows={3} maxLength={400} value={note} onChange={(e) => setNote(e.target.value)} aria-label="Details"
          placeholder={choice === 'Other' ? 'Write the reason' : 'Details (optional)'}
          className="w-full rounded-xl border border-slate-200 px-3 py-2 text-[13px] resize-none focus:outline-none focus:border-[#8E0F43]" />
        <p className="text-[12px] text-slate-600">The customer is told, and the date becomes available on your calendar.</p>
      </fieldset>
    </Sheet>
  );
};
