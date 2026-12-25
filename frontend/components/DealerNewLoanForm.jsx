'use client';

import { useEffect, useState } from 'react';
import { get, post } from '../lib/api';
import { DealerLoanDocuments } from './DealerLoanDocuments';

const blankPerson = {
  full_name:'', father_name:'', phone:'', email:'', dob:'', gender:'', pan:'', aadhaar:'',
  occupation:'', monthly_income:'', pincode:'', city:'', state:'', address:'',
  relation_with_customer:'', remarks:''
};

function PersonFields({ value, setValue, title, relationLabel, compact=false }) {
  const set=(k,v)=>setValue({...value,[k]:v});
  return <div className="dealerFormCard">
    <div className="dealerFormCardHead"><div><span className="dealerFormEyebrow">CUSTOMER DETAILS</span><h2>{title}</h2></div></div>
    <div className={'dealerPersonGrid'+(compact?' compact':'')}>
      <label>Full Name *<input className="input" placeholder="Enter full name" value={value.full_name} onChange={e=>set('full_name',e.target.value)} /></label>
      <label>Father Name<input className="input" placeholder="Father's / husband's name" value={value.father_name||''} onChange={e=>set('father_name',e.target.value)} /></label>
      <label>Phone Number *<input className="input" inputMode="numeric" placeholder="10 digit mobile" value={value.phone} onChange={e=>set('phone',e.target.value.replace(/\D/g,'').slice(0,10))}/></label>
      <label>Email<input className="input" type="email" placeholder="Email address" value={value.email} onChange={e=>set('email',e.target.value)}/></label>
      <label>Date of Birth<input className="input" type="date" value={value.dob} onChange={e=>set('dob',e.target.value)}/></label>
      <label>Gender<select className="input" value={value.gender} onChange={e=>set('gender',e.target.value)}><option value="">Select gender</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option></select></label>
      <label>PAN<input className="input" maxLength={10} placeholder="ABCDE1234F" value={value.pan} onChange={e=>set('pan',e.target.value.toUpperCase())}/></label>
      <label>Aadhaar Number<input className="input" inputMode="numeric" maxLength={12} placeholder="12 digit Aadhaar" value={value.aadhaar} onChange={e=>set('aadhaar',e.target.value.replace(/\D/g,'').slice(0,12))}/></label>
      <label>Occupation<input className="input" placeholder="Occupation" value={value.occupation} onChange={e=>set('occupation',e.target.value)}/></label>
      <label>Monthly Income<input className="input" type="number" min="0" placeholder="₹ Monthly income" value={value.monthly_income} onChange={e=>set('monthly_income',e.target.value)}/></label>
      <label>Pincode<input className="input" inputMode="numeric" maxLength={6} placeholder="6 digit pincode" value={value.pincode} onChange={e=>set('pincode',e.target.value.replace(/\D/g,'').slice(0,6))}/></label>
      <label>City<input className="input" placeholder="City" value={value.city} onChange={e=>set('city',e.target.value)}/></label>
      <label>State<input className="input" placeholder="State" value={value.state} onChange={e=>set('state',e.target.value)}/></label>
      {relationLabel && <label>{relationLabel}<input className="input" placeholder="Relation" value={value.relation_with_customer} onChange={e=>set('relation_with_customer',e.target.value)}/></label>}
      <label className="dealerSpan2">Address<textarea className="input" placeholder="Complete address" rows="3" value={value.address} onChange={e=>set('address',e.target.value)}/></label>
      <label className="dealerSpan2">Remarks<textarea className="input" placeholder="Optional remarks" rows="2" value={value.remarks} onChange={e=>set('remarks',e.target.value)}/></label>
    </div>
  </div>;
}

export function DealerNewLoanForm({ onBack }) {
  const [step,setStep]=useState('borrower');
  const [borrower,setBorrower]=useState(blankPerson);
  const [guarantor,setGuarantor]=useState(blankPerson);
  const [coBorrower,setCoBorrower]=useState(blankPerson);
  const [customerId,setCustomerId]=useState('');
  const [vehicleLoan,setVehicleLoan]=useState({vehicle_model_id:'',vehicle_no:'',sale_value:'',file_charge:'',loan_amount_requested:'80000',tenure_months:'36'});
  const [coRequired,setCoRequired]=useState(false);
  const [loanType,setLoanType]=useState('NEW');
  const [loanMasters,setLoanMasters]=useState({models:[],loan_types:[]});
  const [saving,setSaving]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState(null);
  const [draftId,setDraftId]=useState(null);
  const [phase,setPhase]=useState('form'); // form -> docs (Step 2) -> success
  const [retryMsg,setRetryMsg]=useState('');

  useEffect(()=>{
    let cancelled=false;
    get('/dealer/loan-masters').then(d=>{
      if(cancelled)return;
      const masters=d||{};
      setLoanMasters(masters);
    }).catch(()=>{});
    return()=>{cancelled=true};
  },[]);

  function setVehicle(k,v){
    setVehicleLoan(prev=>({...prev,[k]:v}));
  }

  async function retryDocs(){
    setRetryMsg('Retrying…');
    try{
      const d=await post('/dealer/loan-draft-retry-documents',{draft_id:success.draft_id},{timeoutMs:90000});
      const r=d.documents||{};
      setSuccess(prev=>({...prev,documents:{...prev.documents,uploaded:(prev.documents?.uploaded||0)+(r.uploaded||0),failed:r.failed||[]}}));
      setRetryMsg(r.failed?.length?`${r.failed.length} document abhi bhi fail hue.`:'Sab documents CHFPL tak pahunch gaye.');
    }catch(e){setRetryMsg(e.message||'Retry nahi hua.')}
  }

  // Step 1: sirf application save hoti hai (documents Step 2 me). CHFPL me abhi kuch nahi jaata.
  async function saveApplication(){
    setError('');
    if(!borrower.full_name||!/^[0-9]{10}$/.test(borrower.phone)){setError('Borrower name aur 10-digit phone required hai.');setStep('borrower');return;}
    if(!/^[0-9]{12}$/.test(borrower.aadhaar||'')){setError('12-digit Aadhaar required hai.');setStep('borrower');return;}
    if(coRequired&&(!coBorrower.full_name.trim()||!/^[0-9]{10}$/.test(coBorrower.phone))){setError('Co-Borrower name aur 10-digit phone required hai.');setStep('coBorrower');return;}
    if(loanType==='NEW'&&!vehicleLoan.vehicle_model_id){setError('Vehicle model select karein.');setStep('loan');return;}
    if(loanType==='OLD'&&!vehicleLoan.vehicle_no.trim()){setError('Old vehicle ka Vehicle No. daalein.');setStep('loan');return;}
    if(!vehicleLoan.loan_amount_requested||!vehicleLoan.tenure_months){setError('Loan amount aur tenure mandatory hai.');setStep('loan');return;}
    setSaving(true);
    try{
      const d=await post('/dealer/loan-draft',{
        draft_id:draftId,customer_id:customerId||null,borrower,guarantor,
        co_borrower:coRequired?coBorrower:{},co_borrower_required:coRequired,
        vehicle_loan:{...vehicleLoan,
          vehicle_model_id:loanType==='NEW'?vehicleLoan.vehicle_model_id:'',
          vehicle_no:loanType==='OLD'?vehicleLoan.vehicle_no.trim():''},
        loan_type:loanType
      },{ timeoutMs: 30000 });
      setDraftId(d.draft_id);
      setPhase('docs');
    }catch(e){setError(e.message||'Application save nahi hui.')}
    finally{setSaving(false);}
  }

  if(success) return <div className="dealerLoanPage"><div className="dealerSuccessCard">
    <div className="dealerSuccessIcon">✓</div><span className="dealerFormEyebrow">APPLICATION SAVED</span><h1>Loan Application Submitted</h1>
    <div className="dealerSuccessGrid"><div><small>Customer</small><b>{success.customer?.full_name||borrower.full_name}</b></div><div><small>Application No.</small><b>{success.sync_status==='PENDING_CHFPL_SYNC'?'Pending CHFPL sync':(success.application_no||'Pending CHFPL sync')}</b></div></div>
    {success.documents&&success.documents.total>0&&<p className="muted">Documents: {success.documents.uploaded}/{success.documents.total} CHFPL tak pahunch gaye{success.documents.failed?.length>0?` · ${success.documents.failed.length} fail`:''}{success.documents.pending_sync?' · CHFPL sync ke baad bheje jayenge':''}</p>}{success.documents?.failed?.length>0&&success.draft_id&&<p><button className="btn" type="button" onClick={retryDocs}>Failed documents dobara bhejein</button> <span className="muted">{retryMsg}</span></p>}<p className="muted">{success.sync_status==='PENDING_CHFPL_SYNC'?'Loan GRD me save ho gaya hai. CHFPL sync pending hai; status automatically update ho jayega.':'Borrower, Guaranter aur Co-Borrower details submission ke saath linked hain.'}</p><button className="btn primary" onClick={onBack}>Back to Dealer Dashboard</button>
  </div></div>;

  if(phase==='docs'&&draftId) return <DealerLoanDocuments
    draftId={draftId}
    parties={{applicant:borrower.full_name||'Applicant',guarantor:guarantor.full_name||'',co_borrower:coRequired?coBorrower.full_name||'':''}}
    summary={{name:borrower.full_name,phone:borrower.phone,amount:vehicleLoan.loan_amount_requested,tenure:vehicleLoan.tenure_months}}
    onBack={()=>setPhase('form')}
    onSubmitted={d=>setSuccess(d)}
  />;

  const steps=[
    ['borrower','01','Borrower','Customer / Applicant'],
    ['guarantor','02','Guaranter','Required party details'],
    ['coBorrower','03','Co-Borrower',coRequired?'Required':'Not required'],
    ['loan','04','Loan','Vehicle & loan details']
  ];

  return <div className="dealerLoanPage">
    <div className="dealerLoanTop"><div><button className="dealerBackBtn" onClick={onBack}>← Back to Dashboard</button><span className="dealerFormEyebrow">DEALER WORKSPACE</span><h1>New Loan Application</h1><p>Step 1: application banayein. Step 2: documents upload karein. Step 3: submit.</p></div><div className="dealerDraftBadge">Dealer Form</div></div>

    <div className="dealerStepBar">{steps.map(([key,no,label,sub])=><button key={key} className={'dealerStep'+(step===key?' active':'')+(steps.findIndex(x=>x[0]===step)>steps.findIndex(x=>x[0]===key)?' done':'')} onClick={()=>setStep(key)}><span>{no}</span><div><b>{label}</b><small>{sub}</small></div></button>)}</div>

    <div className="dealerLoanLayout">
      <div className="dealerLoanMain">
        {step==='borrower'&&<><PersonFields value={borrower} setValue={setBorrower} title="Borrower / Customer / Applicant"/></>}
        {step==='guarantor'&&<PersonFields value={guarantor} setValue={setGuarantor} title="Guaranter" relationLabel="Relation with Borrower"/>}
        {step==='coBorrower'&&<>
          <div className="dealerFormCard"><div className="dealerFormCardHead"><div><span className="dealerFormEyebrow">CO-BORROWER</span><h2>Co-Borrower chahiye?</h2></div></div>
            <div style={{display:'flex',gap:24,flexWrap:'wrap'}}>
              <label style={{display:'flex',alignItems:'center',gap:8,cursor:'pointer'}}><input type="checkbox" checked={coRequired} onChange={()=>setCoRequired(true)}/> Required</label>
              <label style={{display:'flex',alignItems:'center',gap:8,cursor:'pointer'}}><input type="checkbox" checked={!coRequired} onChange={()=>setCoRequired(false)}/> Not Required</label>
            </div>
          </div>
          {coRequired&&<PersonFields value={coBorrower} setValue={setCoBorrower} title="Co-Borrower" relationLabel="Relation with Borrower" compact/>}
        </>}
        {step==='loan'&&<LoanDetails vehicleLoan={vehicleLoan} setVehicle={setVehicle} loanType={loanType} setLoanType={setLoanType} loanMasters={loanMasters}/>}

        {error&&<div className="error dealerError">{error}</div>}
        <div className="dealerFormFooter"><button className="btn" type="button" onClick={onBack}>Cancel</button><div className="dealerFooterRight">
          {step!=='loan'&&<button className="btn" type="button" onClick={()=>setStep(steps[steps.findIndex(x=>x[0]===step)+1][0])}>Continue →</button>}
          {step==='loan'&&<button className="dealerSubmitBtn" type="button" disabled={saving} onClick={saveApplication}>{saving?'Saving…':'Create Application →'}</button>}
        </div></div>
      </div>

      <aside className="dealerLoanSide">
        <div className="dealerSideCard"><span className="dealerFormEyebrow">APPLICATION SUMMARY</span><h3>At a glance</h3>
          <div className="dealerSummaryRow"><span>Customer</span><b>{borrower.full_name||'Not entered'}</b></div>
          <div className="dealerSummaryRow"><span>Phone</span><b>{borrower.phone||'—'}</b></div>
          
          {loanType==='OLD'&&<div className="dealerSummaryRow"><span>Vehicle No.</span><b>{vehicleLoan.vehicle_no||'—'}</b></div>}
          {vehicleLoan.sale_value&&<div className="dealerSummaryRow"><span>Sale Value</span><b>₹ {Number(vehicleLoan.sale_value).toLocaleString('en-IN')}</b></div>}
          {vehicleLoan.file_charge&&<div className="dealerSummaryRow"><span>File Charge</span><b>₹ {Number(vehicleLoan.file_charge).toLocaleString('en-IN')}</b></div>}
          <div className="dealerSummaryRow"><span>Loan Amount</span><b>₹ {(Number(vehicleLoan.loan_amount_requested)||0).toLocaleString('en-IN')}</b></div>
          <div className="dealerSummaryRow"><span>Tenure</span><b>{vehicleLoan.tenure_months ? `${vehicleLoan.tenure_months} Months` : '—'}</b></div>
        </div>
        <div className="dealerSideCard dealerTip"><b>Important</b><p>Application pehle GRD me save hoti hai. Documents upload karke final Submit karte hi CHFPL me application dikhegi (documents na ho tab bhi).</p></div>
      </aside>
    </div>
  </div>;
}

function LoanDetails({vehicleLoan,setVehicle,loanType,setLoanType,loanMasters}){
  const setV=(k,v)=>setVehicle(k,v);
  return <div className="dealerLoanDetails">
    <div className="dealerFormCard"><div className="dealerFormCardHead"><div><span className="dealerFormEyebrow">VEHICLE & LOAN</span><h2>Loan Details</h2></div></div>
      <div className="dealerPersonGrid"><label>Loan Type *<select className="input" value={loanType} onChange={e=>setLoanType(e.target.value)}><option value="NEW">NEW MODEL</option><option value="OLD">OLD MODEL</option></select></label>
      {loanType==='NEW'
        ?<label>Model Name *<select className="input" value={vehicleLoan.vehicle_model_id} onChange={e=>setV('vehicle_model_id',e.target.value)}><option value="">Select model</option>{(loanMasters.models||[]).map(m=><option key={m.id} value={m.id}>{m.name}{m.code?' · '+m.code:''}</option>)}</select></label>
        :<label>Vehicle No. *<input className="input" placeholder="DL1AB1234" maxLength={15} value={vehicleLoan.vehicle_no} onChange={e=>setV('vehicle_no',e.target.value.toUpperCase())}/></label>}
      <label>Sale Value (Optional)<input className="input" type="number" min="0" placeholder="₹ Sale value" value={vehicleLoan.sale_value} onChange={e=>setV('sale_value',e.target.value)}/></label>
      <label>File Charge<input className="input" type="number" min="0" placeholder="₹ File charge" value={vehicleLoan.file_charge} onChange={e=>setV('file_charge',e.target.value)}/></label>
      <label>Loan Amount Requested *<input className="input" type="number" min="1" placeholder="₹ Loan amount" value={vehicleLoan.loan_amount_requested} onChange={e=>setV('loan_amount_requested',e.target.value)}/></label>
      <label>Tenure (Months) *<select className="input" value={vehicleLoan.tenure_months} onChange={e=>setV('tenure_months',e.target.value)}><option value="">Select tenure</option>{[12,18,24,30,36,48].map(x=><option key={x}>{x}</option>)}</select></label>
      </div>
    </div>
  </div>;
}
