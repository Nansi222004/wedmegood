import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../../../components/ui/Icon';
import { vendorApi } from '../vendorApi';
import { daysFromToday, fmtDate } from '../enquiries/helpers';

const whenText = (d) => {
  const n = daysFromToday(d);
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`;
};
const STATUS = { Requested: 'Waiting for your approval', Approved: 'Approved, to be bought', 'To buy': 'To be bought' };

/** Everything still to be bought for the coming confirmed events, event by event */
const VendorPendingPurchases = () => {
  const [events, setEvents] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    vendorApi.getPendingPurchases(localStorage.getItem('vendorToken'))
      .then(r => { if (alive) (r.success ? setEvents(r.data) : setError(r.message)); })
      .catch(() => { if (alive) setError('Could not load the pending purchases'); });
    return () => { alive = false; };
  }, []);

  return (
    <div className="max-w-3xl mx-auto space-y-4 pb-20">
      <div>
        <Link to="/vendor/bookings?view=upcoming" className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#8E0F43] mb-2"><Icon name="chevronLeft" size="xs" /> Upcoming Works</Link>
        <h1 className="text-[22px] font-semibold text-slate-900 leading-tight">Pending Purchases</h1>
        <p className="text-[12px] text-slate-600">Stock still to be bought for your next events.</p>
      </div>

      {!events ? (
        <p className="py-16 text-center text-[13px] text-slate-600">{error || 'Loading...'}</p>
      ) : events.length === 0 ? (
        <div className="py-14 text-center bg-white rounded-2xl border border-slate-200 px-6">
          <p className="text-[14px] font-semibold text-slate-800">Nothing left to buy</p>
          <p className="text-[12px] text-slate-600 mt-1">Purchase requests raised for an event show here until the items are bought.</p>
        </div>
      ) : events.map(e => (
        <section key={e.eventId} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold text-slate-900">{e.title}</h2>
              <p className="text-[12px] text-slate-700">{fmtDate(e.eventDate)} · {e.venue}</p>
            </div>
            <span className="shrink-0 rounded-lg bg-amber-50 text-amber-900 border border-amber-200 px-2 py-1 text-[11.5px] font-semibold">{whenText(e.eventDate)}</span>
          </div>
          <ul className="mt-3 divide-y divide-slate-100">
            {e.purchases.map(p => (
              <li key={p._id} className="py-2.5">
                {p.items.map((i, n) => (
                  <p key={n} className="flex justify-between gap-3 text-[13px] text-slate-900"><span>{i.name}</span><b className="font-semibold shrink-0">{i.quantity} {i.unit}</b></p>
                ))}
                <p className="text-[11.5px] text-slate-600 mt-0.5">{[p.number, STATUS[p.status], p.neededBy && `needed by ${fmtDate(p.neededBy)}`].filter(Boolean).join(' · ')}</p>
              </li>
            ))}
          </ul>
          <Link to={`/vendor/ops/events/${e.eventId}`} className="inline-block mt-1 text-[12.5px] font-semibold text-[#8E0F43] underline underline-offset-2">Open event stock</Link>
        </section>
      ))}
    </div>
  );
};

export default VendorPendingPurchases;
