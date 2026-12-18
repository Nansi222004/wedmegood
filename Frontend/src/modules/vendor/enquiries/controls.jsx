import { useState } from 'react';
import Icon from '../../../components/ui/Icon';
import { RANGES } from './helpers';

/** The two tabs under ENQUIRIES & BOOKINGS */
export const EnquiryBookingTabs = ({ active, enquiries, bookings, onSelect }) => (
  <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1" role="tablist">
    {[['enquiries', 'Enquiries', 'users', enquiries], ['bookings', 'Confirm Bookings', 'calendar', bookings]].map(([key, label, icon, count]) => (
      <button
        key={key} type="button" role="tab" aria-selected={active === key} onClick={() => onSelect(key)}
        className={`flex items-center justify-center gap-1.5 rounded-lg px-1.5 py-2.5 text-[12.5px] sm:text-[14px] font-semibold cursor-pointer ${active === key ? 'bg-[#8E0F43] text-white shadow-sm' : 'text-slate-700'}`}
      >
        <Icon name={icon} size="sm" className="shrink-0 hidden sm:block" /> {label} ({count})
      </button>
    ))}
  </div>
);

/** Count card; the selected one is filled. `alert` is a red count like on unread messages. */
export const StatCard = ({ label, sub, value, color, active, alert, alertLabel, onClick }) => (
  <button
    type="button" onClick={onClick} aria-pressed={active}
    className={`relative text-left rounded-xl border px-2.5 py-2.5 cursor-pointer active:scale-[0.98] transition-transform ${active ? 'text-white border-transparent' : 'bg-slate-50 border-slate-200'}`}
    style={active ? { background: '#8E0F43' } : undefined}
  >
    <span className={`block text-[11px] sm:text-[12px] font-semibold leading-tight ${active ? '' : 'text-slate-700'}`}>{label}</span>
    <span className="block text-[20px] font-semibold leading-tight mt-0.5" style={active ? undefined : { color }}>{value}</span>
    <span className={`block text-[10px] sm:text-[11px] leading-tight ${active ? 'text-white/85' : 'text-slate-600'}`}>{sub}</span>
    {alert > 0 && (
      <span title={alertLabel} aria-label={`${alert} ${alertLabel}`} className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1 rounded-full bg-red-600 text-white text-[11px] font-semibold flex items-center justify-center ring-2 ring-white">{alert}</span>
    )}
  </button>
);

export const RangeSelect = ({ value, onChange }) => (
  <label className="relative shrink-0">
    <span className="sr-only">Period</span>
    <select value={value} onChange={(e) => onChange(e.target.value)} className="appearance-none h-9 rounded-xl border border-slate-200 bg-white pl-3 pr-8 text-[12.5px] font-semibold text-slate-800 cursor-pointer">
      {RANGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
    <Icon name="chevronDown" size="xs" className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-slate-600" />
  </label>
);

export const SearchBox = ({ value, onChange, placeholder, className = 'flex-1' }) => (
  <label className={`relative min-w-0 ${className}`}>
    <span className="sr-only">Search</span>
    <Icon name="search" size="sm" className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8E0F43]" />
    <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="w-full h-11 rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-[13px] text-slate-900 placeholder:text-slate-500" />
  </label>
);

/** Filter menu. groups: [{ label, value, onChange, options: [[value, label]] }] */
export const FilterButton = ({ groups, active }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative shrink-0">
      <button type="button" aria-expanded={open} aria-label="Filter" onClick={() => setOpen(!open)} className={`relative h-11 px-3 rounded-xl border flex items-center gap-1.5 text-[13px] font-semibold cursor-pointer ${active ? 'bg-rose-50 border-[#8E0F43] text-[#8E0F43]' : 'bg-white border-slate-200 text-slate-800'}`}>
        <Icon name="filter" size="sm" className="text-[#8E0F43]" /> Filter
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div data-lenis-prevent className="absolute right-0 top-12 z-40 w-72 max-h-[60vh] overflow-y-auto rounded-2xl bg-white border border-slate-200 shadow-xl p-3 space-y-3">
            {groups.map(g => (
              <fieldset key={g.label}>
                <legend className="text-[11px] font-semibold text-slate-500 px-2 pb-1">{g.label}</legend>
                {g.options.map(([v, l]) => (
                  <label key={v} className="flex items-center gap-2.5 rounded-lg px-2 py-2 text-[13px] text-slate-800 hover:bg-slate-50 cursor-pointer">
                    <input type="radio" name={g.label} className="accent-[#8E0F43]" checked={g.value === v} onChange={() => { g.onChange(v); setOpen(false); }} /> {l}
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
