import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Icon from '../../../components/ui/Icon';
import { EnquiryBookingTabs, RangeSelect, StatCard } from '../enquiries/controls';
import { useEnquiries } from '../enquiries/useEnquiries';
import { BOOKING_VIEWS, STAT_VIEWS, balanceOf, enquiryFilter, inBookingView, inRange } from '../enquiries/helpers';

const ENQUIRY_POINTS = [
  { key: 'all', label: 'Total Enquiries', sub: 'All Enquiries', color: '#8E0F43' },
  { key: 'pending', label: 'Pending', sub: 'Awaiting Action', color: '#B45309' },
  { key: 'quoted', label: 'Quotation Sent', sub: 'Waiting', color: '#6D28D9' },
  { key: 'advance_received', label: 'Advance Received', sub: 'Paid', color: '#15803D' },
  { key: 'confirmed', label: 'Confirm Bookings', sub: 'Confirmed', color: '#047857' }
];

/** Counts as points on a line, each with its number; the cards below carry the same labels */
const PointLine = ({ points }) => {
  const max = Math.max(...points.map(p => p.value), 1);
  const x = (i) => 10 + i * 20; // centre of each fifth, in %
  const y = (v) => 78 - (v / max) * 50;
  return (
    <div className="relative h-32 rounded-xl border border-slate-200 bg-slate-50" role="img" aria-label={points.map(p => `${p.label}: ${p.value}`).join(', ')}>
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <line x1="0" x2="100" y1="78" y2="78" stroke="#E2E8F0" vectorEffect="non-scaling-stroke" />
        <polyline points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')} fill="none" stroke="#8E0F43" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      {points.map((p, i) => (
        <div key={p.key} title={`${p.label}: ${p.value}`} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${x(i)}%`, top: `${y(p.value)}%` }}>
          <span className="absolute bottom-full left-1/2 -translate-x-1/2 pb-0.5 text-[12px] font-semibold text-slate-900">{p.value}</span>
          <span className="block h-2.5 w-2.5 rounded-full ring-2 ring-slate-50" style={{ background: p.color }} />
        </div>
      ))}
      {points.map((p, i) => (
        <span key={p.key} className="absolute bottom-1 w-1/5 -translate-x-1/2 px-0.5 text-center text-[9px] sm:text-[11px] leading-[1.1] text-slate-700 flex items-end justify-center h-6" style={{ left: `${x(i)}%` }}>{p.short || p.label}</span>
      ))}
    </div>
  );
};

/** First thing on the vendor's home: ENQUIRIES & BOOKINGS, with the two tabs below the heading */
const EnquiriesBookingsPanel = ({ bookings }) => {
  const navigate = useNavigate();
  const [tab, setTab] = useState('enquiries');
  const [range, setRange] = useState('all');
  const { rows, error } = useEnquiries();

  const enquiries = (rows || []).filter(r => inRange(r.createdAt, range));
  const booked = bookings.filter(b => inRange(b.eventDate, range));
  const inView = (view) => booked.filter(b => inBookingView(b, view));
  const unpaid = inView('completed').filter(b => balanceOf(b) > 0).length;

  const points = tab === 'enquiries'
    ? ENQUIRY_POINTS.map(p => ({ ...p, value: enquiries.filter(enquiryFilter(p.key).test).length, to: `/vendor/leads${p.key === 'all' ? '' : `?filter=${p.key}`}` }))
    : STAT_VIEWS.map(key => {
      const v = BOOKING_VIEWS[key];
      return { key, label: v.short, sub: v.sub, color: v.color, value: inView(key).length, to: `/vendor/bookings${key === 'total' ? '' : `?view=${key}`}` };
    });

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm p-3.5 sm:p-5 space-y-3" aria-labelledby="enquiries-bookings">
      <div className="flex items-center justify-between gap-2">
        <h2 id="enquiries-bookings" className="text-[16px] sm:text-[19px] font-semibold text-[#8E0F43] leading-tight">ENQUIRIES &amp; BOOKINGS</h2>
        <RangeSelect value={range} onChange={setRange} />
      </div>
      <EnquiryBookingTabs active={tab} enquiries={enquiries.length} bookings={inView('total').length} onSelect={setTab} />

      {tab === 'enquiries' && !rows ? (
        <p className="py-14 text-center text-[13px] text-slate-600">{error || 'Loading enquiries...'}</p>
      ) : (
        <>
          <PointLine points={points} />
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
            {points.map((p, i) => (
              <StatCard key={p.key} label={p.label} sub={p.sub} value={p.value} color={p.color} active={i === 0} onClick={() => navigate(p.to)}
                alert={p.key === 'completed' ? unpaid : 0} alertLabel="completed events with payment pending" />
            ))}
          </div>
        </>
      )}

      <div className="flex gap-2">
        <button type="button" onClick={() => navigate(points[0].to)} className="flex-1 flex items-center justify-center gap-1 rounded-xl bg-[#8E0F43] text-white text-[13px] font-semibold py-2.5 cursor-pointer">
          {tab === 'enquiries' ? 'All enquiries' : 'All bookings'} <Icon name="chevronRight" size="xs" />
        </button>
        <button type="button" onClick={() => navigate(tab === 'enquiries' ? '/vendor/follow-ups' : '/vendor/pending-purchases')} className="flex-1 rounded-xl border border-[#8E0F43] text-[#8E0F43] text-[13px] font-semibold py-2.5 cursor-pointer">
          {tab === 'enquiries' ? 'Customer follow-up' : 'Pending purchases'}
        </button>
      </div>
    </section>
  );
};

export default EnquiriesBookingsPanel;
