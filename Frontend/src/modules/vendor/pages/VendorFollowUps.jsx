import { useMemo, useState } from 'react';
import Icon from '../../../components/ui/Icon';
import EnquiryDialogs from '../enquiries/EnquiryDialogs';
import { FilterButton, SearchBox } from '../enquiries/controls';
import { CustomerId } from '../enquiries/sheets';
import { useEnquiries, useEnquiryActions } from '../enquiries/useEnquiries';
import { daysFromToday, fmtDate, fmtRelative, inr, isOpenForFollowUp, reminderLabel, stageBadge } from '../enquiries/helpers';

const TABS = [
  { key: 'all', label: 'All', test: () => true },
  { key: 'today', label: 'Today', icon: 'calendar', test: (r) => r.nextFollowUp && daysFromToday(r.nextFollowUp.at) === 0 },
  { key: 'action', label: 'Needs Action', icon: 'warning', test: (r) => r.needsAction },
  { key: 'hot', label: 'Hot', icon: 'fire', test: (r) => r.hot }
];
const STAGES = [
  ['all', 'All stages'], ['contact', 'Before the quotation'], ['quotation', 'Waiting for a response'],
  ['advance', 'Waiting for the advance'], ['reengage', 'Not confirmed, follow up again']
];

const Fire = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" d="M15.4 5.2A8.3 8.3 0 0 1 12 21 8.3 8.3 0 0 1 6 7a8.3 8.3 0 0 0 3 2.5 9 9 0 0 1 3.4-6.9 8.2 8.2 0 0 0 3 2.6Z" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 18a3.8 3.8 0 0 0 .5-7.4 6 6 0 0 0-1.9 3.5c-.8-.2-1.5-.5-2.1-1A3.8 3.8 0 0 0 12 18Z" />
  </svg>
);

/** Five small dots: enquiry, contact, quotation, advance, confirmed */
const Progress = ({ row }) => {
  const reached = { enquiry: 1, contacted: 2, quoted: 3, advance_pending: 3, advance_received: 4 }[row.stage] ?? (row.quote ? 3 : 2);
  const lost = row.stage === 'not_confirmed';
  return (
    <div className="grid grid-cols-5">
      {['Enquiry', 'Contact', 'Quotation', 'Advance', 'Confirmed'].map((label, i) => {
        const done = i < reached;
        const current = i === reached;
        return (
          <div key={label} className="relative flex flex-col items-center">
            {i > 0 && <span className={`absolute top-2.5 -translate-y-1/2 right-1/2 w-full h-0.5 ${done ? 'bg-emerald-600' : 'bg-slate-200'}`} />}
            <span className={`relative z-10 h-5 w-5 rounded-full border-2 flex items-center justify-center ${done ? 'bg-emerald-600 border-emerald-600 text-white' : current ? `bg-white ${lost || row.stage === 'enquiry' ? 'border-rose-600' : 'border-amber-500'}` : 'bg-white border-slate-300'}`}>
              {done && <Icon name="check" size="xs" />}
            </span>
            <span className="mt-1 text-[10.5px] sm:text-[12px] text-slate-700">{label}</span>
          </div>
        );
      })}
    </div>
  );
};

/** What the customer did with the last thing they were sent */
const Receipt = ({ row }) => {
  const { quote, reminders, advance, stage } = row;
  if (stage === 'advance_pending') {
    return <span className="rounded-lg bg-amber-50 text-amber-900 px-2.5 py-1.5">Advance: <b className="font-semibold">{inr(advance.required - advance.received)}</b>{reminders.unopened > 0 && ` · ${reminders.unopened} unread`}</span>;
  }
  if (quote) {
    return quote.openCount > 0
      ? <span className="rounded-lg bg-emerald-50 text-emerald-800 px-2.5 py-1.5">Quotation opened · {quote.openCount} time{quote.openCount === 1 ? '' : 's'}</span>
      : <span className="rounded-lg bg-rose-50 text-rose-800 px-2.5 py-1.5">Quotation not opened</span>;
  }
  if (reminders.sent === 0) return <span className="rounded-lg bg-slate-100 text-slate-700 px-2.5 py-1.5">No message sent yet</span>;
  return reminders.unopened > 0
    ? <span className="rounded-lg bg-rose-50 text-rose-800 px-2.5 py-1.5">Unread · {reminders.unopened} message{reminders.unopened === 1 ? '' : 's'}</span>
    : <span className="rounded-lg bg-emerald-50 text-emerald-800 px-2.5 py-1.5">Message opened</span>;
};

const FollowUpCard = ({ row, actions, open }) => {
  const badge = stageBadge(row);
  const canCall = !['Cancelled', 'Closed', 'Rejected'].includes(row.status);
  return (
    <article className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 sm:p-4 space-y-3">
      <div className="flex items-start gap-3">
        <span className="h-10 w-10 shrink-0 rounded-xl bg-rose-50 text-[#8E0F43] flex items-center justify-center"><Icon name="users" size="md" /></span>
        <div className="flex-1 min-w-0">
          <h3 className="text-[15px] font-semibold text-slate-900 leading-tight break-words">{row.customerName}</h3>
          <CustomerId value={row.customerId} />
          <p className="text-[12px] text-slate-700 mt-0.5">{fmtDate(row.eventDate)} · {row.eventLocation}</p>
        </div>
        <span className={`shrink-0 max-w-[38%] text-center rounded-lg border px-2 py-1 text-[11px] font-semibold leading-tight ${badge.className}`}>{badge.label}</span>
      </div>

      <Progress row={row} />

      <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 text-[12px]">
        <div>
          <p className="text-slate-600">Last activity</p>
          <p className="font-semibold text-slate-900">{row.lastActivity?.label}</p>
          <p className="text-slate-600">{fmtRelative(row.lastActivity?.at)}</p>
        </div>
        <div>
          <p className="text-slate-600">Next follow-up</p>
          {row.nextFollowUp ? (
            <>
              <p className="font-semibold text-[#8E0F43]">{fmtRelative(row.nextFollowUp.at)}</p>
              <p className="text-slate-600">{row.nextFollowUp.mode === 'auto' ? 'Automatic' : 'Set by you'}</p>
            </>
          ) : <p className="font-semibold text-slate-700">Not set</p>}
          {row.reminder && <button type="button" onClick={() => open('reminder', row)} className="mt-0.5 font-semibold text-[#8E0F43] underline underline-offset-2 cursor-pointer">{row.nextFollowUp ? 'Change' : 'Set reminder'}</button>}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
        <Receipt row={row} />
        <button type="button" onClick={() => open('history', row)} className="flex items-center gap-1.5 font-semibold text-[#8E0F43] cursor-pointer"><Icon name="book" size="xs" /> Follow-up history</button>
      </div>

      <div className="flex gap-2">
        {canCall && (
          <button type="button" onClick={() => actions.call(row)} className="flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-emerald-700 text-emerald-800 text-[12.5px] font-semibold py-2.5 cursor-pointer active:scale-[0.98] transition-transform">
            <Icon name="phone" size="sm" /> Call Customer
          </button>
        )}
        {row.reminder ? (
          <button type="button" onClick={() => open('reminder', row)} className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-[#8E0F43] text-white text-[12.5px] font-semibold py-2.5 cursor-pointer active:scale-[0.98] transition-transform">
            <Icon name="send" size="sm" /> {reminderLabel(row)}
          </button>
        ) : row.booking ? (
          <button type="button" onClick={() => actions.openBooking(row)} className="flex-1 rounded-xl bg-[#8E0F43] text-white text-[12.5px] font-semibold py-2.5 cursor-pointer">Open booking</button>
        ) : row.quote ? (
          <button type="button" onClick={() => actions.viewQuotation(row)} className="flex-1 rounded-xl bg-[#8E0F43] text-white text-[12.5px] font-semibold py-2.5 cursor-pointer">Open quotation</button>
        ) : null}
      </div>
    </article>
  );
};

/** Customer Follow-up: who to call or remind next, and whether they opened what you sent */
const VendorFollowUps = () => {
  const [tab, setTab] = useState('all');
  const [stage, setStage] = useState('all');
  const [sort, setSort] = useState('next');
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState(null);
  const { rows, error, refresh } = useEnquiries(search.trim());
  const actions = useEnquiryActions(refresh);
  const open = (type, row) => setDialog({ type, id: row._id });

  const live = useMemo(() => (rows || []).filter(isOpenForFollowUp), [rows]);
  const shown = useMemo(() => live
    .filter(TABS.find(t => t.key === tab).test)
    .filter(r => stage === 'all' || r.reminder?.kind === stage)
    .sort((a, b) => {
      if (sort === 'next') return new Date(a.nextFollowUp?.at || '9999-01-01') - new Date(b.nextFollowUp?.at || '9999-01-01') || new Date(b.createdAt) - new Date(a.createdAt);
      return (sort === 'latest' ? 1 : -1) * (new Date(b.createdAt) - new Date(a.createdAt));
    }), [live, tab, stage, sort]);

  return (
    <div className="max-w-4xl mx-auto space-y-4 pb-20">
      <div>
        <h1 className="text-[22px] font-semibold text-[#5E0A2C] leading-tight">Customer Follow-up</h1>
        <p className="text-[12px] text-slate-600">Track enquiries, follow-ups and convert to bookings.</p>
      </div>

      <div className="grid grid-cols-4 gap-1.5" role="tablist">
        {TABS.map(t => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
            className={`flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 rounded-2xl border px-1 py-2 text-[11.5px] sm:text-[13px] font-semibold leading-tight cursor-pointer ${tab === t.key ? 'bg-[#8E0F43] border-[#8E0F43] text-white' : 'bg-[#FBF5EF] border-[#EFE3D8] text-slate-800'}`}>
            {t.icon && (t.icon === 'fire' ? <Fire /> : <Icon name={t.icon} size="sm" />)}
            <span>{t.label} <b className="font-semibold">{live.filter(t.test).length}</b></span>
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <SearchBox value={search} onChange={setSearch} placeholder="ID, name or phone" />
        <FilterButton
          active={stage !== 'all' || sort !== 'next'}
          groups={[
            { label: 'Order', value: sort, onChange: setSort, options: [['next', 'Next follow-up first'], ['latest', 'Latest to old'], ['oldest', 'Old to latest']] },
            { label: 'Stage', value: stage, onChange: setStage, options: STAGES }
          ]}
        />
      </div>

      {!rows ? (
        <p className="py-16 text-center text-[13px] text-slate-600">{error || 'Loading follow-ups...'}</p>
      ) : shown.length === 0 ? (
        <div className="py-14 text-center bg-white rounded-2xl border border-slate-200 px-6">
          <p className="text-[14px] font-semibold text-slate-800">Nobody to follow up here</p>
          <p className="text-[12px] text-slate-600 mt-1">Enquiries appear until the booking is confirmed.</p>
        </div>
      ) : shown.map(row => <FollowUpCard key={row._id} row={row} actions={actions} open={open} />)}

      <EnquiryDialogs dialog={dialog} rows={rows} onClose={() => setDialog(null)} onChanged={refresh} />
    </div>
  );
};

export default VendorFollowUps;
