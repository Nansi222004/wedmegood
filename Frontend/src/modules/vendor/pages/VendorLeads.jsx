import { useCallback, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useVendorState } from '../useVendorState';
import { vendorApi } from '../vendorApi';
import Icon from '../../../components/ui/Icon';
import { toast } from '../../../components/ui/Toast';
import EnquiryCard from '../enquiries/EnquiryCard';
import EnquiryDialogs from '../enquiries/EnquiryDialogs';
import { EnquiryBookingTabs, FilterButton, RangeSelect, SearchBox, StatCard } from '../enquiries/controls';
import { useEnquiries, useEnquiryActions } from '../enquiries/useEnquiries';
import { ENQUIRY_FILTERS, enquiryFilter, inBookingView, inRange } from '../enquiries/helpers';

const CARDS = [
  { key: 'all', label: 'Total', sub: 'All Enquiries', color: '#8E0F43' },
  { key: 'pending', label: 'Pending', sub: 'Awaiting Action', color: '#B45309' },
  { key: 'quoted', label: 'Quoted', sub: 'Quotation Sent', color: '#6D28D9' },
  { key: 'advance_pending', label: 'Advance Pending', sub: 'Payment Awaited', color: '#C2410C' },
  { key: 'advance_received', label: 'Advance Received', sub: 'Payment Received', color: '#15803D' },
  { key: 'confirmed', label: 'Bookings', sub: 'Confirmed', color: '#047857' }
];

/** Enquiries: every customer enquiry with its progress from first contact to confirmed booking */
const VendorLeads = () => {
  const { vendorState, refreshData } = useVendorState();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const filterKey = enquiryFilter(params.get('filter')).key;
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('latest');
  const [range, setRange] = useState('all');
  const [dialog, setDialog] = useState(null);
  const { rows, error, refresh, patch, remove } = useEnquiries(search.trim());
  const actions = useEnquiryActions(refresh);

  const setFilter = (key) => setParams(key === 'all' ? {} : { filter: key }, { replace: true });
  const inPeriod = useMemo(() => (rows || []).filter(r => inRange(r.createdAt, range)), [rows, range]);
  const count = (key) => inPeriod.filter(enquiryFilter(key).test).length;
  const shown = useMemo(() => {
    const list = inPeriod.filter(enquiryFilter(filterKey).test);
    return list.sort((a, b) => (sort === 'latest' ? 1 : -1) * (new Date(b.createdAt) - new Date(a.createdAt)));
  }, [inPeriod, filterKey, sort]);
  const bookings = (vendorState.bookings || []).filter(b => inBookingView(b, 'total')).length;

  const save = useCallback(async (row, payload) => {
    try {
      const res = await vendorApi.updateLeadStatus(row._id, payload, localStorage.getItem('vendorToken'));
      if (!res.success) throw new Error(res.message);
      // An enquiry given back goes to another vendor and leaves this list
      if (res.released) remove(row._id);
      else patch(row._id, { isImportant: res.data.isImportant, notes: res.data.notes, status: res.data.status });
      toast.success(res.message || 'Saved');
      refresh();
      refreshData();
      return true;
    } catch (err) {
      toast.error(err.message || 'Could not save');
      return false;
    }
  }, [patch, remove, refresh, refreshData]);

  const open = (type) => (row) => setDialog({ type, id: row._id });

  return (
    <div className="max-w-4xl mx-auto space-y-4 pb-20">
      <div>
        <h1 className="text-[22px] font-semibold text-slate-900 leading-tight">Enquiries</h1>
        <p className="text-[12px] text-slate-600">Manage customer enquiries, track communication, quotations, payments and bookings.</p>
      </div>

      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3 sm:p-4 space-y-3" aria-label="Enquiries overview">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-slate-900">Enquiries Overview</h2>
          <RangeSelect value={range} onChange={setRange} />
        </div>
        <EnquiryBookingTabs active="enquiries" enquiries={inPeriod.length} bookings={bookings} onSelect={(tab) => { if (tab === 'bookings') navigate('/vendor/bookings'); }} />
        <div className="grid grid-cols-3 lg:grid-cols-6 gap-2">
          {CARDS.map(c => <StatCard key={c.key} label={c.label} sub={c.sub} color={c.color} value={rows ? count(c.key) : '…'} active={filterKey === c.key} onClick={() => setFilter(c.key)} />)}
        </div>
      </section>

      <div className="grid grid-cols-2 gap-2">
        <Link to="/vendor/follow-ups" className="flex items-center justify-center gap-2 rounded-xl bg-white border border-[#8E0F43] text-[#8E0F43] text-[13px] font-semibold py-2.5">
          <Icon name="bell" size="sm" /> Customer Follow-up
        </Link>
        <Link to="/vendor/lead-settings" className="flex items-center justify-center gap-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-[13px] font-semibold py-2.5">
          <Icon name="location" size="sm" /> Service area
        </Link>
      </div>

      <div className="flex items-center gap-2">
        <SearchBox value={search} onChange={setSearch} placeholder="ID, name or phone" />
        <FilterButton
          groups={[
            { label: 'Order', value: sort, onChange: setSort, options: [['latest', 'Latest to old'], ['oldest', 'Old to latest']] },
            { label: 'Show', value: filterKey, onChange: setFilter, options: ENQUIRY_FILTERS.map(f => [f.key, `${f.label} (${count(f.key)})`]) }
          ]}
          active={sort !== 'latest' || filterKey !== 'all'}
        />
      </div>

      <h2 className="text-[15px] font-semibold text-slate-900">{enquiryFilter(filterKey).label.replace('All enquiries', 'Enquiries')} ({shown.length})</h2>

      {!rows ? (
        <p className="py-16 text-center text-[13px] text-slate-600">{error || 'Loading enquiries...'}</p>
      ) : shown.length === 0 ? (
        <div className="py-14 text-center bg-white rounded-2xl border border-slate-200 px-6">
          <p className="text-[14px] font-semibold text-slate-800">{rows.length === 0 && !search ? 'No enquiries yet' : 'Nothing matches'}</p>
          <p className="text-[12px] text-slate-600 mt-1">{rows.length === 0 && !search ? 'New customer enquiries appear here as soon as you accept them.' : 'Try another search, period or filter.'}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {shown.map(row => (
            <EnquiryCard
              key={row._id}
              row={row}
              actions={actions}
              highlighted={params.get('lead') === row._id}
              onRequirement={open('requirement')}
              onHistory={open('history')}
              onReminder={open('reminder')}
              onEdit={open('edit')}
              onReport={open('report')}
              onBehaviour={open('behaviour')}
              onStar={(r) => save(r, { isImportant: !r.isImportant })}
            />
          ))}
        </div>
      )}

      <EnquiryDialogs dialog={dialog} rows={rows} onClose={() => setDialog(null)} onChanged={refresh} onSave={save} />
    </div>
  );
};

export default VendorLeads;
