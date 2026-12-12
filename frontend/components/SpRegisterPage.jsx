'use client';

// SP Register + Challan Register (GRD manual sale sheet) — saari rows: SOLD / CASH / LOAN / CANCELLED / RETURN.
// "Import Excel" button SIRF Admin ko dikhta hai (server par bhi Admin check hai).
import { useEffect, useMemo, useRef, useState } from 'react';
import { get, post, downloadExcel } from '../lib/api';
import { ErrorBanner, EmptyState } from './ui';
import { formatDate } from '../lib/date';

const PAGE = 100;
const TYPES = [
  ['ALL', 'All'], ['CASH', 'Cash'], ['LOAN', 'Loan'], ['SOLD', 'Sold'],
  ['CANCELLED', 'Cancelled'], ['RETURN', 'Return'], ['OTHER', 'Other'], ['BLANK', 'Blank'],
];
const FLAG_TEXT = {
  NO_VEHICLE: 'Vehicle no. nahi', NO_CUSTOMER: 'Customer nahi', NO_SALE_DATE: 'Sale date nahi / galat',
  NO_SP: 'SP no. nahi', BAD_AMOUNT: 'Amount galat',
};
const money = (v) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('en-IN'));
const rowStyle = (t) => (t === 'CANCELLED' ? { opacity: 0.6, background: 'rgba(220,38,38,.07)' } : t === 'RETURN' ? { background: 'rgba(217,119,6,.10)' } : undefined);

export function isAdminUser(user) {
  return !!user?.is_super_user || String(user?.department || '').trim().toLowerCase() === 'admin';
}

export function SpRegisterPage({ user }) {
  const admin = isAdminUser(user);
  const [view, setView] = useState('sp');
  const [type, setType] = useState('ALL');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState(''), [to, setTo] = useState('');
  const [reviewOnly, setReviewOnly] = useState(false);
  const [page, setPage] = useState(0);
  const [data, setData] = useState({ rows: [], total: 0, summary: { by_type: {}, total: 0, review: 0, challans: 0 } });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [hist, setHist] = useState(null);
  const [importOpen, setImportOpen] = useState(false);

  const qs = useMemo(() => {
    const p = new URLSearchParams({ view, limit: String(PAGE), offset: String(page * PAGE) });
    if (type !== 'ALL') p.set('type', type);
    if (search.trim()) p.set('search', search.trim());
    if (reviewOnly) p.set('flag', '1');
    if (from) p.set('from', from);
    if (to) p.set('to', to);
    return p.toString();
  }, [view, type, search, reviewOnly, from, to, page]);

  const load = async () => {
    try { setLoading(true); setError(''); setData(await get('/sp-register?' + qs, { noClientCache: true })); }
    catch (e) { setError(e.message || 'Register load nahi hua.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { const t = setTimeout(load, search ? 300 : 0); return () => clearTimeout(t); }, [qs]);
  useEffect(() => { setPage(0); }, [view, type, search, reviewOnly, from, to]);

  const openHistory = async (r) => {
    if (!r.vehicle_key) return;
    try { setHist({ loading: true, vehicle_no: r.vehicle_no }); setHist(await get('/sp-register/history?vehicle=' + encodeURIComponent(r.vehicle_key), { noClientCache: true })); }
    catch (e) { setHist(null); setError(e.message || 'History load nahi hui.'); }
  };

  const s = data.summary || { by_type: {} };
  const pages = Math.max(1, Math.ceil((data.total || 0) / PAGE));
  const exportIt = () => {
    const p = new URLSearchParams(qs); p.delete('limit'); p.delete('offset');
    downloadExcel('/sp-register?' + p.toString(), (view === 'challan' ? 'Challan_Register' : 'SP_Register') + '.csv').catch((e) => setError(e.message));
  };

  return <div>
    <div className="actions" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
      <div>
        <h2 style={{ margin: '0 0 4px' }}>SP Register &amp; Challan Register</h2>
        <div className="muted">GRD ki manual sale sheet — saari SP / challan rows (Cancelled aur Return bhi). Gaadi par click karo to uski poori history (repo, sale, purana customer) dikhegi.</div>
      </div>
      <div className="actions">
        <button className="btn" onClick={exportIt}>Export Excel</button>
        {admin && <button className="btn primary" onClick={() => setImportOpen(true)}>⬆ Import Excel</button>}
      </div>
    </div>

    <div className="actions" style={{ marginTop: 12, flexWrap: 'wrap' }}>
      <button className={'btn ' + (view === 'sp' ? 'primary' : '')} onClick={() => setView('sp')}>SP Register {s.total || 0}</button>
      <button className={'btn ' + (view === 'challan' ? 'primary' : '')} onClick={() => setView('challan')}>Challan Register {s.challans || 0}</button>
    </div>

    <div className="actions" style={{ marginTop: 10, flexWrap: 'wrap' }}>
      {TYPES.map(([k, l]) => <button key={k} className={'btn ' + (type === k ? 'primary' : '')} onClick={() => setType(k)}>{l} {k === 'ALL' ? (s.total || 0) : (s.by_type?.[k] || 0)}</button>)}
      <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={reviewOnly} onChange={(e) => setReviewOnly(e.target.checked)} /> Review ({s.review || 0})</label>
    </div>

    <div className="actions" style={{ marginTop: 10, flexWrap: 'wrap' }}>
      <input className="input" style={{ maxWidth: 300 }} placeholder="Search SP / vehicle / customer / dealer / ledger / DO…" value={search} onChange={(e) => setSearch(e.target.value)} />
      <input className="input" type="date" style={{ maxWidth: 160 }} value={from} onChange={(e) => setFrom(e.target.value)} title="From" />
      <input className="input" type="date" style={{ maxWidth: 160 }} value={to} onChange={(e) => setTo(e.target.value)} title="To" />
      {loading && <span className="muted">Loading…</span>}
    </div>

    <ErrorBanner message={error} />
    {!data.rows.length && !loading ? <EmptyState text={s.total ? 'Is filter me koi row nahi.' : (admin ? 'Abhi register khali hai. "Import Excel" se sheet upload karo.' : 'Abhi register khali hai. Admin se import karwao.')} /> :
      <div className="card"><div className="tablewrap"><table className="table">
        <thead>{view === 'sp'
          ? <tr><th>#</th><th>SP No.</th><th>Vehicle No.</th><th>Date</th><th>Type</th><th>Customer</th><th>Dealer</th><th>Sale Value</th><th>Loan</th><th>Balance</th><th>Challan</th><th>Ledger</th><th>DO</th><th>Review</th></tr>
          : <tr><th>Challan No.</th><th>Challan Date</th><th>Dealer</th><th>SP No.</th><th>Vehicle No.</th><th>Salesman</th><th>Type</th><th>Customer</th><th>Battery</th><th>Charger</th><th>Colour</th><th>Out Name</th><th>Review</th></tr>}</thead>
        <tbody>{data.rows.map((r) => <tr key={r.id} style={rowStyle(r.sale_type)}>
          {view === 'sp' ? <>
            <td>{r.seq}</td><td><b>{r.sp_no || '—'}</b></td>
            <td>{r.vehicle_key ? <a href="#" onClick={(e) => { e.preventDefault(); openHistory(r); }}><b>{r.vehicle_no}</b></a> : (r.vehicle_no || '—')}{r.vehicle_from_ledger && <span className="muted" title="Vehicle no. Ledger se mila"> ·L</span>}</td>
            <td>{formatDate(r.sale_date) || '—'}</td><td><b>{r.sale_type}</b></td><td>{r.customer_name || '—'}</td><td>{r.dealer_name || '—'}</td>
            <td>{money(r.sale_value)}</td><td>{money(r.loan_amount)}</td><td>{money(r.balance_amount)}</td>
            <td>{r.challan_no || '—'}</td><td>{r.ledger_no || '—'}</td><td>{r.do_number || '—'}</td>
          </> : <>
            <td><b>{r.challan_no}</b></td><td>{formatDate(r.challan_date) || '—'}</td><td>{r.dealer_name || '—'}</td><td>{r.sp_no || '—'}</td>
            <td>{r.vehicle_key ? <a href="#" onClick={(e) => { e.preventDefault(); openHistory(r); }}><b>{r.vehicle_no}</b></a> : (r.vehicle_no || '—')}</td>
            <td>{r.salesman || '—'}</td><td><b>{r.sale_type}</b></td><td>{r.customer_name || '—'}</td>
            <td>{r.battery_name || '—'}</td><td>{r.charger || '—'}</td><td>{r.colour || '—'}</td><td>{r.out_name || '—'}</td>
          </>}
          <td>{r.flags ? <span title={r.flags.split(',').map((f) => FLAG_TEXT[f] || f).join(', ')} style={{ color: '#b45309', fontWeight: 700 }}>⚠ {r.flags.split(',').length}</span> : ''}</td>
        </tr>)}</tbody>
      </table></div>
      <div className="actions" style={{ justifyContent: 'space-between', marginTop: 10 }}>
        <span className="muted">{data.total} rows · page {page + 1} / {pages}</span>
        <span className="actions"><button className="btn" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>← Prev</button><button className="btn" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>Next →</button></span>
      </div></div>}

    {s.last_import && <div className="muted" style={{ marginTop: 8 }}>Last import: {formatDate(s.last_import.created_at)} · {s.last_import.imported_by || '—'} · {s.last_import.sale_rows} sale rows, {s.last_import.repo_rows} repo rows</div>}

    {hist && <HistoryModal h={hist} onClose={() => setHist(null)} />}
    {importOpen && admin && <ImportModal onClose={() => setImportOpen(false)} onDone={() => { setImportOpen(false); setPage(0); load(); }} />}
  </div>;
}

function HistoryModal({ h, onClose }) {
  const kindStyle = { REPO: { background: 'rgba(37,99,235,.10)' }, CANCELLED: { opacity: .6 }, RETURN: { background: 'rgba(217,119,6,.10)' } };
  return <div className="modal"><div className="modalbox" style={{ maxWidth: 920 }}>
    <h2>Vehicle History · {h.vehicle_no}</h2>
    {h.loading ? <div className="muted">Loading…</div> : <>
      <div className="muted" style={{ marginBottom: 8 }}>
        Pehla customer: <b>{h.original_customer || '—'}</b> · Current owner: <b>{h.current_owner}</b> · {h.times_sold} baar sale, {h.times_repo} baar repo
      </div>
      <div className="tablewrap"><table className="table">
        <thead><tr><th>Date</th><th>Event</th><th>Customer</th><th>Dealer</th><th>SP / Ledger</th><th>Amount</th><th>Detail</th></tr></thead>
        <tbody>{h.events.map((e, i) => <tr key={i} style={kindStyle[e.kind]}>
          <td>{formatDate(e.date) || '—'}</td>
          <td><b>{e.kind === 'REPO' ? 'REPO (CHFPL)' : e.kind === 'SALE' ? 'SALE · ' + e.sale_type : e.kind}</b></td>
          <td>{e.customer || '—'}{e.kind === 'REPO' && <span className="muted"> (purana customer)</span>}</td>
          <td>{e.dealer || '—'}</td><td>{[e.sp_no, e.ledger_no].filter(Boolean).join(' · ') || '—'}</td>
          <td>{money(e.amount)}</td>
          <td>{e.kind === 'REPO' ? [e.status, e.resale_date && 'Resale ' + formatDate(e.resale_date)].filter(Boolean).join(' · ') : [e.challan_no && 'Challan ' + e.challan_no, e.loan ? 'Loan ' + money(e.loan) : ''].filter(Boolean).join(' · ')}</td>
        </tr>)}</tbody>
      </table></div></>}
    <div className="actions" style={{ marginTop: 12, justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>Close</button></div>
  </div></div>;
}

function findSheet(wb, ...needles) {
  const name = wb.SheetNames.find((n) => needles.every((x) => n.toUpperCase().includes(x)) && !n.toUpperCase().includes('DUPLICATE') && !n.toUpperCase().includes('REFERENCE'));
  return name ? wb.Sheets[name] : null;
}

function ImportModal({ onClose, onDone }) {
  const ref = useRef(null);
  const [payload, setPayload] = useState(null);
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const pickFile = async (e) => {
    const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
    setBusy(true); setError(''); setRes(null); setPayload(null);
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
      const saleWs = findSheet(wb, 'SALE', 'DETAIL');
      const repoWs = findSheet(wb, 'REPO', 'NEW');
      if (!saleWs) throw new Error('"SALE DETAIL" naam ki sheet nahi mili.');
      // raw:true -> dates Excel number ban kar aati hain, server unhe sahi date me badalta hai (timezone ka jhanjhat nahi).
      const sale_rows = XLSX.utils.sheet_to_json(saleWs, { defval: null, raw: true });
      const repo_rows = repoWs ? XLSX.utils.sheet_to_json(repoWs, { defval: null, raw: true }) : [];
      const p = { sale_rows, repo_rows, file_name: f.name };
      setPayload(p);
      setRes(await post('/sp-register/import', { ...p, mode: 'preview' }, { timeoutMs: 120000 }));
    } catch (err) { setError(err.message || 'File read nahi hui.'); }
    finally { setBusy(false); }
  };

  const confirm = async () => {
    if (!payload) return;
    if (!window.confirm('Import confirm karna hai? Pichhla imported register replace ho jayega.')) return;
    setBusy(true); setError('');
    try { const r = await post('/sp-register/import', { ...payload, mode: 'commit' }, { timeoutMs: 120000 }); onDone(r); }
    catch (err) { setError(err.message || 'Import fail hua.'); setBusy(false); }
  };

  const st = res?.stats;
  return <div className="modal"><div className="modalbox" style={{ maxWidth: 820 }}>
    <h2>Import Excel (sirf Admin)</h2>
    <div className="muted" style={{ marginBottom: 8 }}>Ek hi file me <b>SALE DETAIL</b> (GRD manual sale sheet) aur <b>REPO NEW</b> (CHFPL repo) sheets honi chahiye. Pehle Preview dikhega, Confirm ke baad hi save hoga.</div>
    <input ref={ref} type="file" accept=".xlsx,.xls" hidden onChange={pickFile} />
    <button className="btn" disabled={busy} onClick={() => ref.current?.click()}>{busy && !res ? 'Reading…' : 'Excel file chuno'}</button>
    <ErrorBanner message={error} />
    {st && <div style={{ marginTop: 12 }}>
      <div className="actions" style={{ flexWrap: 'wrap' }}>
        <span className="pill">SP rows {st.sale_rows}</span><span className="pill">Challan wali {st.with_challan}</span><span className="pill">Repo rows {st.repo_rows}</span>
        {Object.entries(st.by_type).map(([k, n]) => <span key={k} className="pill">{k} {n}</span>)}
      </div>
      <ul style={{ margin: '10px 0', lineHeight: 1.7 }}>
        <li>Saari <b>{st.sale_rows}</b> rows register me aayengi (Cancelled / Return / bina vehicle wali bhi).</li>
        <li><b>{st.vehicles_sold_multiple_times}</b> gaadiyan 2+ baar bikin (max {st.max_times_sold} baar).</li>
        <li>Repo ke baad ki sale judi: <b>{st.resale_linked_to_repo}</b> · Repo ka purana sale (Ledger se {st.repo_prev_sale_by_ledger}, vehicle se {st.repo_prev_sale_by_vehicle}) · Ledger se vehicle mila: {st.vehicle_filled_from_ledger}</li>
        <li>Review rows: <b>{st.review_rows}</b> {Object.entries(st.review_by_flag || {}).map(([k, n]) => `${FLAG_TEXT[k] || k}: ${n}`).join(' · ')}</li>
        {res.existing && (res.existing.sp > 0 || res.existing.repo > 0) && <li style={{ color: '#b45309' }}>Pehle se {res.existing.sp} SP + {res.existing.repo} repo rows hain — Confirm par ye replace hongi (duplicate nahi banega).</li>}
      </ul>
      {!!st.review_sample?.length && <details><summary>Review rows ke namune</summary><div className="tablewrap"><table className="table"><thead><tr><th>#</th><th>SP</th><th>Vehicle</th><th>Customer</th><th>Type</th><th>Issue</th></tr></thead>
        <tbody>{st.review_sample.map((x) => <tr key={x.seq}><td>{x.seq}</td><td>{x.sp_no || '—'}</td><td>{x.vehicle_no || '—'}</td><td>{x.customer_name || '—'}</td><td>{x.sale_type}</td><td>{x.flags.split(',').map((f) => FLAG_TEXT[f] || f).join(', ')}</td></tr>)}</tbody></table></div></details>}
    </div>}
    <div className="actions" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
      <button className="btn" disabled={busy} onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={busy || !st} onClick={confirm}>{busy && st ? 'Importing…' : 'Confirm Import'}</button>
    </div>
  </div></div>;
}
