import { useEffect, useState } from 'react';
import { vendorApi } from '../vendorApi';
import { toast } from '../../../components/ui/Toast';
import { CustomerReportForm } from '../components/CustomerConduct';
import { HistorySheet, ReminderSheet, RequirementSheet, Sheet } from './sheets';

const token = () => localStorage.getItem('vendorToken');
const STATUSES = ['New', 'Contacted', 'Quote Sent', 'Rejected'];
const saveBtn = 'w-full rounded-xl bg-[#8E0F43] text-white text-[13px] font-semibold py-2.5 disabled:opacity-50 cursor-pointer';

/** The vendor's own notes and the manual status */
const EditSheet = ({ row, onClose, onSave }) => {
  const [form, setForm] = useState({ status: row.status, notes: row.notes || '' });
  const [busy, setBusy] = useState(false);
  const booked = row.status === 'Booked';
  return (
    <Sheet
      title="Notes and status" subtitle={row.customerName} onClose={onClose}
      footer={<button type="button" disabled={busy} className={saveBtn} onClick={async () => {
        setBusy(true);
        const payload = booked || form.status === row.status ? { notes: form.notes } : form;
        if (await onSave(row, payload)) onClose(); else setBusy(false);
      }}>{busy ? 'Saving...' : 'Save'}</button>}
    >
      <label className="block text-[12px] font-semibold text-slate-700 mb-1" htmlFor="enquiry-status">Status</label>
      <select id="enquiry-status" disabled={booked} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-[13px] disabled:bg-slate-50">
        {[...new Set([row.status, ...(booked ? [] : STATUSES)])].map(s => (
          <option key={s} value={s}>{s === 'Rejected' && row.enquiryId ? 'Not interested (give enquiry back)' : s}</option>
        ))}
      </select>
      <label className="block text-[12px] font-semibold text-slate-700 mt-4 mb-1" htmlFor="enquiry-notes">Your notes (only you see these)</label>
      <textarea id="enquiry-notes" rows={4} maxLength={2000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-[13px] resize-none focus:outline-none focus:border-[#8E0F43]" />
    </Sheet>
  );
};

/** Tell the Utsavo team about a fake or suspicious enquiry */
const ReportSheet = ({ row, onClose }) => {
  const [reasons, setReasons] = useState([]);
  const [form, setForm] = useState({ reason: '', note: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    vendorApi.getLeadOfferReasons(token()).then(r => setReasons(r?.data?.reportReasons || [])).catch(() => {});
  }, []);
  const submit = async () => {
    setBusy(true);
    try {
      const r = await vendorApi.reportLead(row._id, form.reason, form.note, token());
      if (!r.success) throw new Error(r.message);
      toast.success(r.message);
      onClose();
    } catch (err) {
      toast.error(err.message || 'Could not send the report');
      setBusy(false);
    }
  };
  return (
    <Sheet
      title="Report this enquiry" subtitle="The Utsavo team reviews every report." onClose={onClose}
      footer={<button type="button" disabled={busy || !form.reason} onClick={submit} className={saveBtn}>{busy ? 'Sending...' : 'Send report'}</button>}
    >
      <div className="space-y-2">
        {reasons.map(r => (
          <label key={r.value} className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-[13px] cursor-pointer ${form.reason === r.value ? 'border-[#8E0F43] bg-rose-50' : 'border-slate-200'}`}>
            <input type="radio" name="report-reason" className="accent-[#8E0F43]" checked={form.reason === r.value} onChange={() => setForm({ ...form, reason: r.value })} /> {r.label}
          </label>
        ))}
        <textarea rows={3} maxLength={1000} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} aria-label="What happened" placeholder="What happened? (optional)" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-[13px] resize-none focus:outline-none focus:border-[#8E0F43]" />
      </div>
    </Sheet>
  );
};

/** Opens the dialog an enquiry card asked for. `dialog` is { type, id }; `rows` holds the live data. */
const EnquiryDialogs = ({ dialog, rows, onClose, onChanged, onSave }) => {
  const row = dialog && rows?.find(r => r._id === dialog.id);
  if (!row) return null;
  if (dialog.type === 'requirement') return <RequirementSheet row={row} onClose={onClose} />;
  if (dialog.type === 'history') return <HistorySheet row={row} onClose={onClose} />;
  if (dialog.type === 'reminder') return row.reminder ? <ReminderSheet row={row} onClose={onClose} onChanged={onChanged} /> : null;
  if (dialog.type === 'edit') return <EditSheet row={row} onClose={onClose} onSave={onSave} />;
  if (dialog.type === 'report') return <ReportSheet row={row} onClose={onClose} />;
  if (dialog.type === 'behaviour') return <CustomerReportForm target={{ leadId: row._id, customerName: row.customerName }} onClose={onClose} />;
  return null;
};

export default EnquiryDialogs;
