'use client';

// Step 2 + 3 of the dealer loan flow.
//  Step 2: har document ke liye mobile camera se capture -> crop -> upload (GRD draft me save).
//  Step 3: Submit. Tabhi CHFPL me application banti hai aur documents wahan bheje jaate hain.
// Koi document mandatory nahi: documents ke bina bhi Submit ho jata hai.

import { useCallback, useEffect, useRef, useState } from 'react';
import Cropper from 'react-easy-crop';
import { post } from '../lib/api';

// [doc_type, label, liveOnly]  -> liveOnly = gallery nahi, sirf camera (live photo)
// Ye list CHFPL ke "Documents" popup (DOC_SLOTS) se match karti hai. house_photo naya hai.
const SLOTS = {
  applicant: [
    ['photo', 'Applicant photo (live)', true], ['house_photo', 'House photo (live)', true],
    ['aadhaar_front', 'Aadhaar front'], ['aadhaar_back', 'Aadhaar back'], ['pan', 'PAN'],
    ['voter_front', 'Voter ID front'], ['voter_back', 'Voter ID back'], ['electricity_bill', 'Electricity bill'],
    ['address_proof', 'Address proof'], ['income_proof', 'Income proof'], ['bank_statement', 'Bank statement'],
  ],
  guarantor: [
    ['photo', 'Guarantor photo (live)', true],
    ['aadhaar_front', 'Aadhaar front'], ['aadhaar_back', 'Aadhaar back'],
    ['voter_front', 'Voter ID front'], ['voter_back', 'Voter ID back'], ['electricity_bill', 'Electricity bill'], ['pan', 'PAN'],
  ],
  co_borrower: [
    ['photo', 'Co-borrower photo (live)', true],
    ['aadhaar_front', 'Aadhaar front'], ['aadhaar_back', 'Aadhaar back'], ['pan', 'PAN'],
  ],
};
const PARTY_LABEL = { applicant: 'Applicant', guarantor: 'Guarantor', co_borrower: 'Co-Borrower' };
const MAX_SIDE = 1600;
const key = (party, doc) => party + ':' + doc;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Photo load nahi hui.'));
    img.src = src;
  });
}

// area = {x,y,width,height} in natural image pixels. area=null -> poori image.
async function renderJpeg(src, area) {
  const img = await loadImage(src);
  const a = area || { x: 0, y: 0, width: img.naturalWidth, height: img.naturalHeight };
  const scale = Math.min(1, MAX_SIDE / Math.max(a.width, a.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(a.width * scale));
  canvas.height = Math.max(1, Math.round(a.height * scale));
  canvas.getContext('2d').drawImage(img, a.x, a.y, a.width, a.height, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.75);
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('File read nahi hui.'));
    r.readAsDataURL(file);
  });
}

function CropModal({ src, aspect, setAspect, onCancel, onSkip, onDone, busy }) {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const area = useRef(null);
  const onComplete = useCallback((_a, px) => { area.current = px; }, []);
  return <div className="docCropOverlay">
    <div className="docCropBox">
      <div className="docCropStage">
        <Cropper image={src} crop={crop} zoom={zoom} aspect={aspect} onCropChange={setCrop} onZoomChange={setZoom} onCropComplete={onComplete} />
      </div>
      <div className="docCropTools">
        <div className="docAspectRow">
          {[['4:3', 4 / 3], ['3:4', 3 / 4], ['1:1', 1], ['16:9', 16 / 9]].map(([l, v]) =>
            <button key={l} type="button" className={'btn docAspect' + (Math.abs(aspect - v) < 0.01 ? ' on' : '')} onClick={() => setAspect(v)}>{l}</button>)}
        </div>
        <input type="range" min="1" max="3" step="0.05" value={zoom} onChange={e => setZoom(Number(e.target.value))} aria-label="Zoom" />
      </div>
      <div className="docCropFoot">
        <button type="button" className="btn" disabled={busy} onClick={onCancel}>Cancel</button>
        <button type="button" className="btn" disabled={busy} onClick={onSkip}>Bina crop</button>
        <button type="button" className="dealerSubmitBtn" disabled={busy} onClick={() => onDone(area.current)}>{busy ? 'Uploading…' : 'Crop & Upload'}</button>
      </div>
    </div>
  </div>;
}

export function DealerLoanDocuments({ draftId, parties, summary, onBack, onSubmitted }) {
  const visibleParties = ['applicant', 'guarantor', 'co_borrower'].filter(p => p === 'applicant' || String(parties?.[p] || '').trim());
  const [tab, setTab] = useState('applicant');
  const [docs, setDocs] = useState({}); // key -> {preview, uploading, error, saved}
  const [crop, setCrop] = useState(null); // {party, doc, label, src, aspect}
  const [cropBusy, setCropBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const patch = (k, v) => setDocs(prev => ({ ...prev, [k]: { ...(prev[k] || {}), ...v } }));

  // Resume: pehle se upload hue documents dikhao.
  useEffect(() => {
    let cancelled = false;
    post('/dealer/loan-draft-get', { draft_id: draftId }).then(d => {
      if (cancelled) return;
      const m = {};
      (d.documents || []).forEach(x => { m[key(x.party, x.doc_type)] = { saved: true }; });
      setDocs(prev => ({ ...m, ...prev }));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [draftId]);

  useEffect(() => () => { if (crop?.src?.startsWith('blob:')) URL.revokeObjectURL(crop.src); }, [crop]);

  async function upload(party, doc, dataUrl, fileName) {
    const k = key(party, doc);
    patch(k, { uploading: true, error: '' });
    try {
      await post('/dealer/loan-draft-document', { draft_id: draftId, party, doc_type: doc, file_name: fileName, data_url: dataUrl }, { timeoutMs: 60000 });
      patch(k, { uploading: false, saved: true, preview: dataUrl.startsWith('data:image') ? dataUrl : null, isPdf: dataUrl.startsWith('data:application/pdf') });
    } catch (e) {
      patch(k, { uploading: false, error: e.message || 'Upload nahi hua. Dobara try karein.' });
      throw e;
    }
  }

  async function onPick(party, doc, label, file) {
    if (!file) return;
    setError('');
    if (file.type === 'application/pdf') {
      try { await upload(party, doc, await fileToDataUrl(file), file.name); } catch { /* error slot me dikh raha hai */ }
      return;
    }
    const src = URL.createObjectURL(file);
    setCrop({ party, doc, label, src, aspect: doc === 'photo' ? 3 / 4 : 4 / 3, name: (doc + '.jpg') });
  }

  async function finishCrop(areaPx, skip) {
    if (!crop) return;
    setCropBusy(true);
    try {
      const data = await renderJpeg(crop.src, skip ? null : areaPx);
      await upload(crop.party, crop.doc, data, crop.name);
      setCrop(null);
    } catch (e) {
      setError(e.message || 'Photo upload nahi hui.');
    } finally { setCropBusy(false); }
  }

  async function remove(party, doc) {
    const k = key(party, doc);
    patch(k, { uploading: true, error: '' });
    try {
      await post('/dealer/loan-draft-document-delete', { draft_id: draftId, party, doc_type: doc });
      setDocs(prev => { const n = { ...prev }; delete n[k]; return n; });
    } catch (e) { patch(k, { uploading: false, error: e.message || 'Hata nahi paaye.' }); }
  }

  async function submit() {
    setError('');
    setSubmitting(true);
    try {
      const d = await post('/dealer/loan-draft-submit', { draft_id: draftId }, { timeoutMs: 90000 });
      onSubmitted(d);
    } catch (e) {
      setError(e.message || 'Loan application submit nahi hui.');
    } finally { setSubmitting(false); }
  }

  const uploadedCount = Object.values(docs).filter(x => x.saved).length;
  const anyUploading = Object.values(docs).some(x => x.uploading);
  const slots = SLOTS[tab] || [];

  return <div className="dealerLoanPage">
    <div className="dealerLoanTop"><div>
      <button className="dealerBackBtn" onClick={onBack} disabled={submitting}>← Application details edit karein</button>
      <span className="dealerFormEyebrow">STEP 2 OF 3</span><h1>Documents Upload</h1>
      <p>Mobile se photo capture karein, crop karein, upload ho jayegi. Koi document mandatory nahi hai.</p>
    </div><div className="dealerDraftBadge">Draft saved</div></div>

    <div className="dealerLoanLayout">
      <div className="dealerLoanMain">
        <div className="dealerStepBar" style={{ gridTemplateColumns: `repeat(${visibleParties.length},1fr)` }}>
          {visibleParties.map(p => <button key={p} type="button" className={'dealerStep' + (tab === p ? ' active' : '')} onClick={() => setTab(p)}>
            <span>{Object.keys(PARTY_LABEL).indexOf(p) + 1}</span><div><b>{PARTY_LABEL[p]}</b><small>{parties?.[p] || ''}</small></div>
          </button>)}
        </div>

        <div className="dealerFormCard">
          <div className="dealerFormCardHead"><div><span className="dealerFormEyebrow">KYC DOCUMENTS</span><h2>{PARTY_LABEL[tab]} documents</h2></div></div>
          <div className="docGrid">
            {slots.map(([doc, label, live]) => {
              const st = docs[key(tab, doc)] || {};
              return <div key={doc} className={'docSlot' + (st.saved ? ' done' : '')}>
                <div className="docSlotHead"><b>{label}</b>{st.saved && <span className="docTick">✓ Uploaded</span>}</div>
                <div className="docThumb">
                  {st.preview ? <img src={st.preview} alt={label} /> : st.isPdf ? <span>PDF</span> : st.saved ? <span>Saved</span> : <span className="muted">Not added</span>}
                </div>
                {st.error && <div className="error" style={{ fontSize: 11 }}>{st.error}</div>}
                <div className="docBtns">
                  <label className="btn docBtn">{st.uploading ? 'Uploading…' : st.saved ? '📷 Retake' : '📷 Capture'}
                    <input type="file" hidden accept="image/*" capture={doc === 'house_photo' ? 'environment' : live ? 'user' : 'environment'} disabled={st.uploading}
                      onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; onPick(tab, doc, label, f); }} />
                  </label>
                  {!live && <label className="btn docBtn">🖼 Gallery
                    <input type="file" hidden accept="image/*,application/pdf" disabled={st.uploading}
                      onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; onPick(tab, doc, label, f); }} />
                  </label>}
                  {st.saved && <button type="button" className="btn docBtn" disabled={st.uploading} onClick={() => remove(tab, doc)}>Remove</button>}
                </div>
              </div>;
            })}
          </div>
        </div>

        {error && <div className="error dealerError">{error}</div>}
        <div className="dealerFormFooter">
          <button className="btn" type="button" onClick={onBack} disabled={submitting}>← Back</button>
          <div className="dealerFooterRight">
            <button className="dealerSubmitBtn" type="button" disabled={submitting || anyUploading || !!crop} onClick={submit}>
              {submitting ? 'Submitting…' : '✓ Submit Loan Application'}
            </button>
          </div>
        </div>
      </div>

      <aside className="dealerLoanSide">
        <div className="dealerSideCard"><span className="dealerFormEyebrow">APPLICATION SUMMARY</span><h3>At a glance</h3>
          <div className="dealerSummaryRow"><span>Customer</span><b>{summary?.name || '—'}</b></div>
          <div className="dealerSummaryRow"><span>Phone</span><b>{summary?.phone || '—'}</b></div>
          <div className="dealerSummaryRow"><span>Loan Amount</span><b>₹ {(Number(summary?.amount) || 0).toLocaleString('en-IN')}</b></div>
          <div className="dealerSummaryRow"><span>Tenure</span><b>{summary?.tenure ? `${summary.tenure} Months` : '—'}</b></div>
          <div className="dealerSummaryRow"><span>Documents</span><b>{uploadedCount} uploaded</b></div>
        </div>
        <div className="dealerSideCard dealerTip"><b>Important</b><p>Submit karte hi application CHFPL me dikhegi, documents ho ya na ho. Submit ke baad documents yahan se badal nahi sakte.</p></div>
      </aside>
    </div>

    {crop && <CropModal src={crop.src} aspect={crop.aspect} setAspect={v => setCrop(c => ({ ...c, aspect: v }))} busy={cropBusy}
      onCancel={() => setCrop(null)} onSkip={() => finishCrop(null, true)} onDone={a => finishCrop(a, false)} />}
  </div>;
}
