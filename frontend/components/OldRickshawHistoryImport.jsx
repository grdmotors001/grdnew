'use client';

// Old Rickshaw HISTORY import (sirf Admin) + Review list.
// Ek file me "REPO NEW" aur "SALE DETAIL" sheets chahiye ("REPO OLD (reference)" ho to usse bhi review list me madad milti hai).
// Sirf wahi gaadi Sold banti hai jiski sale REPO ke BAAD hui ho. Baaki Review list me aati hai.
import { useEffect, useRef, useState } from 'react';
import { get, post, downloadExcel } from '../lib/api';
import { ErrorBanner, EmptyState } from './ui';

export const isAdminUser = (user) => !!user?.is_super_user || String(user?.department || '').trim().toLowerCase() === 'admin';

const REASON = {
  NOT_IN_REPO_NEW: 'Vehicle REPO NEW me nahi', ONLY_IN_REPO_OLD: 'Sirf REPO OLD me', NO_SALE_DATE: 'Sale date nahi / galat',
  NO_VEHICLE: 'Vehicle no. nahi / galat', RETURN_AFTER_SALE: 'Sale ke baad Return', LIVE_CONFLICT: 'GRD me live challan / sale chal rahi',
};
const money = (v) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('en-IN'));
const sheet = (wb, test) => { const n = wb.SheetNames.find((x) => test(x.toUpperCase())); return n ? wb.Sheets[n] : null; };

export function HistoryImportModal({ onClose, onDone }) {
  const ref = useRef(null);
  const [payload, setPayload] = useState(null), [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');

  const pickFile = async (e) => {
    const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
    setBusy(true); setError(''); setRes(null); setPayload(null);
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
      const saleWs = sheet(wb, (n) => n.includes('SALE') && n.includes('DETAIL'));
      const repoWs = sheet(wb, (n) => n.includes('REPO') && n.includes('NEW') && !n.includes('DUPLICATE'));
      const oldWs = sheet(wb, (n) => n.includes('REPO') && n.includes('OLD'));
      if (!saleWs) throw new Error('"SALE DETAIL" naam ki sheet nahi mili.');
      if (!repoWs) throw new Error('"REPO NEW" naam ki sheet nahi mili.');
      // raw:true -> dates Excel number banke aati hain, server sahi date banata hai.
      const sale_rows = XLSX.utils.sheet_to_json(saleWs, { defval: null, raw: true });
      const repo_rows = XLSX.utils.sheet_to_json(repoWs, { defval: null, raw: true });
      const old_vehicles = oldWs ? XLSX.utils.sheet_to_json(oldWs, { defval: null, raw: true }).map((r) => r['VEHICLE NO.'] || r['VEHICLE NO'] || '').filter(Boolean) : [];
      const p = { sale_rows, repo_rows, old_vehicles, file_name: f.name };
      setPayload(p);
      setRes(await post('/old-rickshaw-history/import', { ...p, mode: 'preview' }, { timeoutMs: 120000 }));
    } catch (err) { setError(err.message || 'File read nahi hui.'); }
    finally { setBusy(false); }
  };
  const confirm = async () => {
    if (!payload) return;
    if (!window.confirm('Import confirm karna hai? Pichhla history-import replace ho jayega (live inventory / vouchers nahi chhedte).')) return;
    setBusy(true); setError('');
    try { onDone(await post('/old-rickshaw-history/import', { ...payload, mode: 'commit' }, { timeoutMs: 120000 })); }
    catch (err) { setError(err.message || 'Import fail hua.'); setBusy(false); }
  };

  const st = res?.stats;
  return <div className="modal"><div className="modalbox" style={{ maxWidth: 820 }}>
    <h2>Import History (sirf Admin)</h2>
    <div className="muted" style={{ marginBottom: 8 }}>Ek file me <b>REPO NEW</b> aur <b>SALE DETAIL</b> sheets honi chahiye. Sirf wahi gaadi <b>Sold</b> banegi jiski sale repo ke <b>baad</b> hui. Baaki Review list me jayegi. Pehle Preview, Confirm ke baad hi save.</div>
    <input ref={ref} type="file" accept=".xlsx,.xls" hidden onChange={pickFile} />
    <button className="btn" disabled={busy} onClick={() => ref.current?.click()}>{busy && !res ? 'Reading…' : 'Excel file chuno'}</button>
    <ErrorBanner message={error} />
    {st && <div style={{ marginTop: 12 }}>
      <div className="actions" style={{ flexWrap: 'wrap' }}>
        <span className="pill">Sale rows {st.sale_rows}</span><span className="pill">Repo rows {st.repo_rows}</span>
        <span className="pill"><b>Sold banegi {st.sold_pairs}</b></span><span className="pill">Review {st.review_total}</span>
      </div>
      <ul style={{ margin: '10px 0', lineHeight: 1.7 }}>
        <li>Inventory me pehle se maujood repo row <b>{st.will_update_existing}</b> Sold hogi · nayi history row <b>{st.will_insert_new}</b> banegi · pehle se Sold {st.already_sold}.</li>
        <li>{st.with_earlier_sales} gaadiyon ki ek repo ke baad 2+ sale mili — latest sale current maani gayi.</li>
        <li>Skip (inventory me nahi jayengi): Cancelled {st.skipped.cancelled} · Return {st.skipped.returned} · Blank / bina customer (dealer ko challan gaya, bika nahi) {st.skipped.no_customer_or_blank} · Repo se pehle ki purani sale {st.skipped.pre_repo_history}.</li>
        <li>Review list: {Object.entries(st.review_by_reason || {}).map(([k, n]) => `${REASON[k] || k}: ${n}`).join(' · ') || '—'}</li>
        {st.live_conflict > 0 && <li style={{ color: '#b45309' }}>{st.live_conflict} gaadi par GRD me live challan / pending sale hai — unhe chhua nahi jayega, Review me jayengi.</li>}
      </ul>
      {!!st.review_sample?.length && <details><summary>Review ke namune</summary><div className="tablewrap"><table className="table"><thead><tr><th>#</th><th>SP</th><th>Vehicle</th><th>Customer</th><th>Issue</th></tr></thead>
        <tbody>{st.review_sample.map((x) => <tr key={x.seq + x.reason}><td>{x.seq}</td><td>{x.sp_no || '—'}</td><td>{x.vehicle_no || '—'}</td><td>{x.customer_name || '—'}</td><td>{REASON[x.reason] || x.reason}</td></tr>)}</tbody></table></div></details>}
    </div>}
    <div className="actions" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
      <button className="btn" disabled={busy} onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={busy || !st || !st.sold_pairs} onClick={confirm}>{busy && st ? 'Importing…' : 'Confirm Import'}</button>
    </div>
  </div></div>;
}

export function ReviewListModal({ onClose }) {
  const [data, setData] = useState({ rows: [], summary: {} });
  const [reason, setReason] = useState('ALL'), [search, setSearch] = useState('');
  const [error, setError] = useState(''), [loading, setLoading] = useState(false);
  const qs = '?reason=' + encodeURIComponent(reason) + '&search=' + encodeURIComponent(search);
  useEffect(() => {
    const t = setTimeout(async () => {
      try { setLoading(true); setError(''); setData(await get('/old-rickshaw-history/review' + qs, { noClientCache: true })); }
      catch (e) { setError(e.message || 'Review list load nahi hui.'); } finally { setLoading(false); }
    }, search ? 300 : 0);
    return () => clearTimeout(t);
  }, [reason, search]);
  const total = Object.values(data.summary || {}).reduce((a, b) => a + b, 0);
  return <div className="modal"><div className="modalbox" style={{ maxWidth: 1100 }}>
    <h2>Review List — repo se match nahi hui</h2>
    <div className="muted" style={{ marginBottom: 8 }}>Ye gaadiyan Sold nahi banayi gayi. Check karke agar repo ki hain to REPO sheet me sahi vehicle no. daalke dobara import karo.</div>
    <div className="actions" style={{ flexWrap: 'wrap', marginBottom: 8 }}>
      <button className={'btn ' + (reason === 'ALL' ? 'primary' : '')} onClick={() => setReason('ALL')}>All {total}</button>
      {Object.entries(data.summary || {}).map(([k, n]) => <button key={k} className={'btn ' + (reason === k ? 'primary' : '')} onClick={() => setReason(k)}>{REASON[k] || k} {n}</button>)}
      <input className="input" style={{ maxWidth: 220 }} placeholder="Search vehicle / customer / SP…" value={search} onChange={(e) => setSearch(e.target.value)} />
      <button className="btn" onClick={() => downloadExcel('/old-rickshaw-history/review' + qs, 'old-rickshaw-review.xlsx').catch((e) => setError(e.message))}>Export Excel</button>
    </div>
    <ErrorBanner message={error} />
    {loading ? <div className="muted">Loading…</div> : !data.rows.length ? <EmptyState text="Review list khali hai." /> :
      <div className="tablewrap" style={{ maxHeight: '60vh', overflow: 'auto' }}><table className="table">
        <thead><tr><th>#</th><th>Issue</th><th>SP No.</th><th>Vehicle</th><th>Challan</th><th>Sale Date</th><th>Type</th><th>Customer</th><th>Dealer</th><th>Sale Value</th><th>Loan</th></tr></thead>
        <tbody>{data.rows.map((r) => <tr key={r.id}><td>{r.seq}</td><td>{r.reason_text}{r.note ? ' · ' + r.note : ''}</td><td>{r.sp_no || '—'}</td><td><b>{r.vehicle_no || '—'}</b></td><td>{r.challan_no || '—'}</td>
          <td>{r.sale_date || '—'}</td><td>{r.sale_type}</td><td>{r.customer_name || '—'}</td><td>{r.dealer_name || '—'}</td><td>{money(r.sale_value)}</td><td>{money(r.loan_amount)}</td></tr>)}</tbody>
      </table></div>}
    <div className="actions" style={{ marginTop: 12, justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>Close</button></div>
  </div></div>;
}
