'use client';
import { useState } from 'react';
import { post } from '../lib/api';
import { ErrorBanner } from './ui';

export default function DealerMerge({ dealers, onDone }) {
  const [open, setOpen] = useState(false);
  const [src, setSrc] = useState('');
  const [tgt, setTgt] = useState('');
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const label = (d) => `${d.name}${d.code ? ` (${d.code})` : ''}`;

  async function run(dry) {
    if (!dry && !window.confirm(`"${preview.source}" ko "${preview.target}" me merge karein? Purana dealer aur uska login delete hoga. Ye undo nahi hota.`)) return;
    setBusy(true); setError('');
    try {
      const d = await post('/dealer-merge', { source_id: src, target_id: tgt, dry_run: dry });
      if (dry) setPreview(d);
      else { setPreview(null); setSrc(''); setTgt(''); setOpen(false); onDone?.(); }
    } catch (e) { setError(e.message); setPreview(null); }
    finally { setBusy(false); }
  }

  const select = (value, set, text) => (
    <select className="input" value={value} onChange={(e) => { set(e.target.value); setPreview(null); setError(''); }} style={{ maxWidth: 320 }}>
      <option value="">{text}</option>
      {[...dealers].sort((a, b) => String(a.name).localeCompare(String(b.name))).map((d) => <option key={d.id} value={d.id}>{label(d)}</option>)}
    </select>
  );

  if (!open) return <div style={{ marginBottom: 14 }}><button type="button" className="btn" onClick={() => setOpen(true)}>🔗 Merge Dealers</button></div>;
  return (
    <div style={{ marginBottom: 14, padding: 14, border: '1px solid #ddd', borderRadius: 10 }}>
      <b>Merge Dealers</b>
      <div className="actions" style={{ margin: '10px 0', flexWrap: 'wrap' }}>
        {select(src, setSrc, '— Duplicate dealer (hatega) —')}
        <span>→</span>
        {select(tgt, setTgt, '— Sahi dealer (rahega) —')}
        <button type="button" className="btn" disabled={!src || !tgt || src === tgt || busy} onClick={() => run(true)}>Preview</button>
        <button type="button" className="btn primary" disabled={!preview || busy} onClick={() => run(false)}>Merge</button>
        <button type="button" className="btn" disabled={busy} onClick={() => setOpen(false)}>Close</button>
      </div>
      <ErrorBanner message={error} />
      {preview && <div>Ye records “{preview.target}” me jayenge: {Object.entries(preview.changes).map(([k, n]) => `${k}: ${n}`).join(', ') || 'koi record nahi'}</div>}
    </div>
  );
}
