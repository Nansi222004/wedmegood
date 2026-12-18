import { useEffect, useRef, useState } from 'react';
import Icon from '../../../components/ui/Icon';
import { CustomerId } from './sheets';
import { fmtDate, fmtDateTime, inr, reasonText, stageBadge } from './helpers';

const DOT = {
  done: 'bg-emerald-600 border-emerald-600 text-white',
  failed: 'bg-white border-rose-600',
  waiting: 'bg-white border-amber-500',
  todo: 'bg-white border-slate-300'
};
const TILE = {
  done: 'bg-emerald-50 text-emerald-900',
  failed: 'bg-rose-50 text-rose-900',
  waiting: 'bg-amber-50 text-amber-900',
  todo: 'bg-slate-50 text-slate-600'
};

/** The five steps of an enquiry: state, label, and the note shown under each */
const stepsOf = (row) => {
  const { quote, advance, booking, stage } = row;
  const closed = ['not_confirmed', 'cancelled'].includes(stage);
  const contacted = Boolean(row.contactedAt) || stage !== 'enquiry';
  const advanceIn = advance.received > 0 && advance.received >= advance.required;
  const confirmed = ['confirmed', 'completed'].includes(stage);
  return [
    { state: 'done', label: 'Enquiry Received', lines: ['Received', fmtDate(row.createdAt)] },
    contacted
      ? { state: 'done', label: 'Customer Contacted', lines: ['Contacted', row.contactedAt ? fmtDate(row.contactedAt) : ''] }
      : { state: 'failed', label: 'Not Contacted', lines: ['Not contacted yet'], action: 'remind', actionLabel: 'Notify Customer' },
    quote
      ? {
        state: quote.respondedAt ? 'done' : (closed ? 'failed' : 'waiting'),
        label: 'Quotation Sent',
        lines: ['Sent on', fmtDate(quote.sentAt), quote.respondedAt ? 'Responded' : 'Not responded'],
        action: 'view', actionLabel: 'View'
      }
      // Not sent: the option sits above the line and nothing is shown down here
      : { state: 'todo', label: 'Quotation', lines: null },
    advanceIn
      ? { state: 'done', label: 'Advance Received', lines: [inr(advance.received), advance.percent ? `(${advance.percent}%)` : '', fmtDate(advance.receivedAt)] }
      : stage === 'advance_pending'
        ? {
          state: 'waiting', label: 'Advance Pending',
          lines: [inr(advance.required - advance.received), 'expected', advance.dueBy ? `by ${fmtDate(advance.dueBy)}` : ''],
          action: 'booking', actionLabel: 'Record'
        }
        : closed
          ? { state: 'failed', label: 'Advance', lines: ['No advance received'] }
          : row.stageReason === 'no_advance_required'
            ? { state: 'done', label: 'Advance', lines: ['Not asked for'] }
            : confirmed
              ? { state: 'done', label: 'Advance', lines: ['Not asked for'] }
              : { state: 'todo', label: 'Advance', lines: quote && advance.required > 0 ? [inr(advance.required), 'to be paid'] : ['Not yet'] },
    confirmed
      ? { state: 'done', label: 'Booking Confirmed', lines: ['Confirmed', booking.confirmedAt ? fmtDate(booking.confirmedAt) : ''] }
      : closed
        ? { state: 'failed', label: stage === 'cancelled' ? 'Cancelled' : 'Not Confirmed', lines: [stage === 'cancelled' ? 'Booking cancelled' : 'Not confirmed'] }
        : stage === 'advance_received'
          ? { state: 'waiting', label: 'Confirm Booking', lines: ['Waiting for you'], action: 'booking', actionLabel: 'Open' }
          : { state: 'todo', label: 'Confirmation', lines: ['After the advance'] }
  ];
};

const smallBtn = 'rounded-md border text-[9.5px] sm:text-[11px] font-semibold leading-tight px-1 sm:px-2 py-1 cursor-pointer active:scale-95 transition-transform';

const EnquiryCard = ({ row, actions, onRequirement, onHistory, onReminder, onEdit, onStar, onReport, onBehaviour, highlighted }) => {
  const [menu, setMenu] = useState(false);
  const [photo, setPhoto] = useState(/^https?:/.test(row.customerImage || '') ? row.customerImage : null);
  const ref = useRef(null);
  const badge = stageBadge(row);
  const steps = stepsOf(row);
  const canCall = !['Cancelled', 'Closed', 'Rejected'].includes(row.status);
  const deadline = row.dispatch?.contactDeadline && !row.dispatch?.firstContactAt && ['Accepted', 'New'].includes(row.status)
    ? new Date(row.dispatch.contactDeadline) : null;

  useEffect(() => {
    if (highlighted) ref.current?.scrollIntoView({ block: 'center' });
  }, [highlighted]);

  const runStep = { remind: () => onReminder(row), view: () => actions.viewQuotation(row), booking: () => actions.openBooking(row) };
  const menuItems = [
    ['Requirement form', () => onRequirement(row)],
    ['Follow-up history', () => onHistory(row)],
    row.reminder && ['Set a reminder', () => onReminder(row)],
    ['Chat with customer', () => actions.chat(row)],
    row.stage === 'not_confirmed' && row.reminder && ['Send a new quotation', () => actions.generateQuotation(row)],
    row.booking && ['Open booking', () => actions.openBooking(row)],
    ['Notes and status', () => onEdit(row)],
    [row.isImportant ? 'Remove star' : 'Star this enquiry', () => onStar(row)],
    row.status !== 'Booked' && ['Report fake enquiry', () => onReport(row)],
    ['Report customer behaviour', () => onBehaviour(row)]
  ].filter(Boolean);

  return (
    <article ref={ref} className={`relative bg-white rounded-2xl border shadow-sm p-3.5 sm:p-4 ${highlighted ? 'border-[#8E0F43] ring-2 ring-[#8E0F43]/20' : 'border-slate-200'}`}>
      <div className="flex items-start gap-3">
        <span className="h-10 w-10 shrink-0 rounded-xl bg-rose-50 text-[#8E0F43] flex items-center justify-center overflow-hidden">
          {photo ? <img src={photo} alt="" onError={() => setPhoto(null)} className="h-full w-full object-cover" /> : <Icon name="user" size="md" />}
        </span>
        <div className="flex-1 min-w-0">
          <h3 className="text-[15px] font-semibold text-slate-900 leading-tight break-words">
            {row.customerName}{row.isImportant && <span className="text-amber-500" title="Starred"> ★</span>}
          </h3>
          <CustomerId value={row.customerId} />
        </div>
        <span className={`shrink-0 max-w-[38%] text-center rounded-lg border px-2 py-1 text-[10.5px] sm:text-[11.5px] font-semibold leading-tight ${badge.className}`}>{badge.label}</span>
        <div className="relative shrink-0">
          <button type="button" aria-label="More options" aria-expanded={menu} onClick={() => setMenu(!menu)} className="h-8 w-6 flex items-center justify-center text-slate-600 cursor-pointer">
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>
          </button>
          {menu && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />
              <div className="absolute right-0 top-9 z-40 w-56 rounded-xl bg-white border border-slate-200 shadow-xl py-1.5">
                {menuItems.map(([label, run]) => (
                  <button key={label} type="button" onClick={() => { setMenu(false); run(); }} className="block w-full text-left px-4 py-2 text-[13px] text-slate-800 hover:bg-slate-50 cursor-pointer">{label}</button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="mt-3 md:flex md:gap-5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 md:w-44 md:flex-col md:items-start md:shrink-0 text-[12px] text-slate-700">
          <span className="flex items-center gap-1.5"><Icon name="calendar" size="xs" className="text-[#8E0F43]" /> <b className="font-semibold text-slate-900">{fmtDate(row.eventDate)}</b></span>
          <span className="flex items-center gap-1.5 min-w-0"><Icon name="location" size="xs" className="text-[#8E0F43] shrink-0" /> <span className="break-words">{row.eventLocation}</span></span>
          <button type="button" onClick={() => onRequirement(row)} className="flex items-center gap-1.5 font-semibold text-[#8E0F43] underline underline-offset-2 cursor-pointer">
            <Icon name="checkList" size="xs" /> Requirement form
          </button>
        </div>

        {/* The line: what can be done sits above a step, what happened sits below it */}
        <div className="grid grid-cols-5 gap-x-1 sm:gap-x-2 flex-1 mt-3 md:mt-0">
          {steps.map((s, i) => (
            <div key={i} className="flex items-end justify-center pb-1.5 text-center">
              {i === 1 && canCall && (
                <button type="button" onClick={() => actions.call(row)} className={`${smallBtn} w-full flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 border-emerald-600 text-emerald-700 bg-white`}>
                  <Icon name="phone" size="xs" /> Call Customer
                </button>
              )}
              {i === 2 && !row.quote && canCall && (
                <button type="button" onClick={() => actions.generateQuotation(row)} className={`${smallBtn} w-full border-[#8E0F43] bg-[#8E0F43] text-white`}>Generate Quotation</button>
              )}
            </div>
          ))}
          {steps.map((s, i) => (
            <div key={i} className="relative flex justify-center">
              {i > 0 && <span className={`absolute top-1/2 -translate-y-1/2 h-0.5 right-1/2 left-[calc(-50%-0.25rem)] ${s.state === 'done' ? 'bg-emerald-600' : s.state === 'failed' ? 'bg-rose-400' : s.state === 'waiting' ? 'bg-amber-400' : 'bg-slate-200'}`} />}
              <span className={`relative z-10 h-6 w-6 rounded-full border-2 flex items-center justify-center ${DOT[s.state]}`}>
                {s.state === 'done' && <Icon name="check" size="xs" />}
              </span>
            </div>
          ))}
          {steps.map((s, i) => (
            <p key={i} className={`pt-1.5 text-center text-[10px] sm:text-[12px] font-semibold leading-tight ${s.state === 'failed' ? 'text-rose-700' : 'text-slate-800'}`}>{s.label}</p>
          ))}
          {steps.map((s, i) => (
            <div key={i} className="pt-1.5">
              {s.lines && (
                <div className={`h-full rounded-lg px-0.5 sm:px-2 py-1.5 text-center text-[9.5px] sm:text-[11.5px] leading-snug ${TILE[s.state]}`}>
                  {s.lines.filter(Boolean).map((line, n) => <p key={n} className={n === 1 ? 'font-semibold' : ''}>{line}</p>)}
                  {s.action && (
                    <button type="button" onClick={runStep[s.action]} className={`${smallBtn} mt-1 w-full border-[#8E0F43] text-[#8E0F43] bg-white`}>{s.actionLabel}</button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {['not_confirmed', 'cancelled'].includes(row.stage) && reasonText(row) && (
        <p className="mt-3 text-[12px] text-rose-800"><b className="font-semibold">Reason:</b> {reasonText(row)}.{row.stage === 'not_confirmed' && row.reminder ? ' You can follow up again or send a new quotation.' : ''}</p>
      )}
      {row.stageReason === 'revision_requested' && (
        <p className="mt-3 text-[12px] text-amber-900">The customer asked for changes. Edit the quotation to send a new version.</p>
      )}
      {deadline && (
        <p className="mt-3 text-[12px] text-amber-900">
          Contact the customer by {fmtDateTime(deadline)}{row.assignedType === 'System' ? ', or this enquiry moves to another vendor' : ''}.
        </p>
      )}
      {row.customerConduct?.reports > 0 && (
        <p className="mt-2 text-[12px] text-amber-900">
          Customer behaviour: {row.customerConduct.reports} confirmed report{row.customerConduct.reports === 1 ? '' : 's'} from {row.customerConduct.vendors} vendor{row.customerConduct.vendors === 1 ? '' : 's'}{row.customerConduct.topIssue ? ` (${row.customerConduct.topIssue})` : ''}
        </p>
      )}
      {row.notes && <p className="mt-2 text-[12px] text-slate-600"><b className="font-semibold">Your notes:</b> {row.notes}</p>}

      {row.reminder && row.stage !== 'enquiry' && (
        <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
          <button type="button" onClick={() => onHistory(row)} className="text-[12px] font-semibold text-[#8E0F43] cursor-pointer">Follow-up history</button>
          <button type="button" onClick={() => onReminder(row)} className="flex items-center gap-1.5 rounded-lg border border-[#8E0F43] text-[#8E0F43] px-3 py-1.5 text-[12px] font-semibold cursor-pointer active:scale-95 transition-transform">
            <Icon name="bell" size="xs" /> {row.reminders.sent ? 'Send reminder again' : 'Send reminder'}
          </button>
        </div>
      )}
    </article>
  );
};

export default EnquiryCard;
