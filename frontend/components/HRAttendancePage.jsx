'use client';
import { useContext, useEffect, useRef, useState } from 'react';
import { get, post } from '../lib/api';
import { HRDashboard } from './HRDashboard';
import { HRTabContext } from './hrTabContext';
import { HROffHoliday } from './HROffHoliday';
import { offInfo, lostWeeklyOffs } from '../lib/offDays';
import { punchCells, SINGLE_PUNCH_OUT_FROM_HOUR } from '../lib/punchView';

const emptyEmployee = { employee_code:'', name:'', department:'', designation:'', location:'', mobile:'', photo_url:'', joining_date:'', machine_user_id:'', basic_salary:'', hra:'', other_allowance:'', overtime_rate:'' };
const timeIST = (v) => { if(!v) return '-'; const d=new Date(v); return isNaN(d)?'-':d.toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Kolkata'}); };
const dateText = (v) => String(v||'').slice(0,10);
// Late cut: 4 late = aadha din, 6 late = 1 poora din (har 6 par 1 din, bacha 4 ya 5 par aadha). Slip me manual badal sakte hain.
const lateCutFor = (n) => { n = Math.floor(num(n)); const full = Math.floor(n/6), rem = n%6; return full + (rem>=4 ? 0.5 : 0); };
const PAID_LEAVES = 1; // mahine me 1 paid leave, absent me se adjust hoti hai
const MONTH_DAYS = 30; // per-day = salary / 30 (Excel slip jaisa)
const num = (v) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const money = (v) => num(v).toLocaleString('en-IN',{minimumFractionDigits:0,maximumFractionDigits:2});
const slipMonthTitle = (m) => { if(!/^\d{4}-\d{2}$/.test(m||'')) return '____'; const [y,mo]=m.split('-').map(Number); return new Date(y,mo-1,1).toLocaleDateString('en-IN',{month:'long',year:'numeric'}).toUpperCase(); };
const monthEnd = (m) => { if(!/^\d{4}-\d{2}$/.test(m||'')) return ''; const [y,mo]=m.split('-').map(Number); const d=new Date(y,mo,0).getDate(); return `${String(d).padStart(2,'0')}-${String(mo).padStart(2,'0')}-${y}`; };
const dmy = (v) => { const t=String(v||'').slice(0,10); return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t.split('-').reverse().join('-') : ''; };
// Slip ke figures (server ke hr-salary.ts jaisa hi formula)
const slipMath = (r, f) => {
  const perDay = num(r.basic_salary)/MONTH_DAYS;
  const present = num(f.present), extraAmt = perDay*num(f.extra_days), holAmt = perDay*num(f.holiday_days);
  const allow = num(r.hra)+num(r.other_allowance), otHrs = (f.ot!==undefined&&f.ot!==null) ? num(f.ot) : num(r.overtime_hours), otAmt = otHrs*num(r.overtime_rate);
  // Weekly off + holiday paid hain; off din par aaya to wo Extra me (present me se hata kar). Absent me se 1 paid leave adjust.
  const off = num(f.off), offWorked = num(f.offWorked), preJoin = num(f.preJoin), days = num(f.days)||MONTH_DAYS;
  const regular = Math.max(0, present-offWorked);
  const working = Math.max(0, days-off-preJoin);
  const absentRaw = Math.max(0, working-regular);
  const plUsed = Math.min(PAID_LEAVES, absentRaw);
  const absent = absentRaw-plUsed;
  // Chhutti nahi li (paid leave bachi) aur late cut ho raha ho to bachi paid leave late cut me adjust ho jati hai.
  const lateCut = num(f.late_cut);
  const plLate = Math.min(Math.max(0,PAID_LEAVES-plUsed), lateCut);
  const lateNet = lateCut-plLate;
  const lateAmt = perDay*lateNet;
  const paidDays = Math.max(0, MONTH_DAYS-preJoin-absent);
  const basicAmt = perDay*paidDays;
  const net = basicAmt + allow + otAmt + extraAmt - holAmt - lateAmt - num(f.advance) - num(f.pl_loan);
  return { perDay, extraAmt, holAmt, lateAmt, lateCut, plLate, lateNet, otHrs, allow, otAmt, net, absent, absentRaw, plUsed, off, wk: num(f.wk), wkLost: num(f.wkLost), hol: num(f.hol), working, offWorked, paidDays, basicAmt };
};
const hm = (h) => { const t=Math.round(Number(h||0)*60); if(!(t>0)) return '-'; const hh=Math.floor(t/60), mm=t%60; return hh>0 ? hh+' hrs '+mm+' min' : mm+' min'; };
const istDate = (offsetDays=0) => new Date(Date.now()+19800000+offsetDays*86400000).toISOString().slice(0,10);

// ---- Salary slip ko PDF banakar WhatsApp par bhejna (koi extra library nahi: slip canvas par bana kar single-page PDF me daalte hain) ----
function drawSlipCanvas(d) {
  const S = 2, W = 900, cw = [330, 190, 170, 210], RH = 44, HH = 56;
  const rows = d.rows, H = RH * (rows.length + 4) + 8;
  const c = document.createElement('canvas'); c.width = W * S; c.height = H * S;
  const g = c.getContext('2d'); g.scale(S, S);
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  const X = [0, cw[0], cw[0] + cw[1], cw[0] + cw[1] + cw[2], W];
  const cell = (x, y, w, h, bg, txt, o = {}) => {
    g.fillStyle = bg; g.fillRect(x, y, w, h);
    g.strokeStyle = '#333'; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    if (txt === undefined || txt === null || txt === '') return;
    g.fillStyle = o.color || '#000'; g.font = (o.weight || '700') + ' ' + (o.size || 16) + 'px Arial, Helvetica, sans-serif';
    g.textBaseline = 'middle'; g.textAlign = o.align || 'center';
    let t = String(txt); const max = w - 14;
    while (g.measureText(t).width > max && t.length > 3) t = t.slice(0, -2);
    g.fillText(t, o.align === 'left' ? x + 10 : x + w / 2, y + h / 2 + 1);
  };
  const DARK = '#0b3361', LIGHT = '#e3edf9', GREEN = '#e2f0d9';
  let y = 0;
  cell(0, y, W, RH, LIGHT, 'SALARY SLIP  -  SALARY FOR THE MONTH OF ' + (d.monthTitle || '____'), { size: 18, weight: '800', color: DARK });
  y += RH;
  cell(0, y, cw[0], RH, LIGHT, 'EMPLOYEE NAME', { size: 13, weight: '800' });
  cell(X[1], y, cw[1] + cw[2], RH, '#fff', d.name, { size: 18 });
  cell(X[3], y, cw[3] / 2, RH, LIGHT, 'PAY DATE', { size: 11, weight: '800' });
  cell(X[3] + cw[3] / 2, y, cw[3] / 2, RH, '#fff', d.payDate, { size: 14 });
  y += RH;
  ['DESCRIPTION', 'AMOUNT (₹)', 'PER DAY (₹)', 'DAYS / EXTRA'].forEach((t, i) => cell(X[i], y, cw[i], RH, DARK, t, { color: '#fff', size: 14, weight: '800' }));
  y += RH;
  rows.forEach((r, i) => {
    const bg = i % 2 === 0 ? LIGHT : '#fff';
    cell(X[0], y, cw[0], RH, bg, String(r[0]).toUpperCase(), { align: 'left', size: 12, weight: '800' });
    for (let k = 1; k < 4; k++) cell(X[k], y, cw[k], RH, bg, r[k] ?? '-', { size: 15 });
    y += RH;
  });
  cell(X[0], y, cw[0], RH + 4, GREEN, 'NET SALARY', { size: 22, weight: '800' });
  cell(X[1], y, cw[1], RH + 4, '#176b1c', d.net, { color: '#fff', size: 24, weight: '800' });
  cell(X[2], y, cw[2], RH + 4, GREEN, '-', { size: 15 });
  cell(X[3], y, cw[3] / 2, RH + 4, GREEN, 'RELEASE DATE', { size: 11, weight: '800' });
  cell(X[3] + cw[3] / 2, y, cw[3] / 2, RH + 4, '#fff', d.releaseDate, { size: 14 });
  y += RH + 4;
  cell(X[0], y, cw[0], RH, LIGHT, 'ISSUED BY', { size: 13, weight: '800' });
  cell(X[1], y, cw[1] + cw[2], RH, '#fff', d.issuedBy, { size: 16 });
  cell(X[3], y, cw[3] / 2, RH, LIGHT, 'ISSUE DATE', { size: 11, weight: '800' });
  cell(X[3] + cw[3] / 2, y, cw[3] / 2, RH, '#fff', d.issueDate, { size: 14 });
  g.strokeStyle = DARK; g.lineWidth = 3; g.strokeRect(1.5, 1.5, W - 3, y + RH - 3);
  return c;
}
async function canvasToPdfBlob(canvas) {
  const jb = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.92));
  const jpg = new Uint8Array(await jb.arrayBuffer()), w = canvas.width, h = canvas.height;
  const enc = new TextEncoder(), parts = [], offs = []; let len = 0;
  const push = (u) => { parts.push(u); len += u.length; }, pushS = (t) => push(enc.encode(t));
  const PW = 595.28, PH = 841.89, M = 24; let dw = PW - 2 * M, dh = dw * h / w;
  if (dh > PH - 2 * M) { dh = PH - 2 * M; dw = dh * w / h; }
  const x = (PW - dw) / 2, y = PH - M - dh;
  pushS('%PDF-1.4\n');
  offs[1] = len; pushS('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  offs[2] = len; pushS('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
  offs[3] = len; pushS('3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PW + ' ' + PH + '] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n');
  offs[4] = len; pushS('4 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + w + ' /Height ' + h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpg.length + ' >>\nstream\n'); push(jpg); pushS('\nendstream\nendobj\n');
  const content = 'q ' + dw.toFixed(2) + ' 0 0 ' + dh.toFixed(2) + ' ' + x.toFixed(2) + ' ' + y.toFixed(2) + ' cm /Im0 Do Q';
  offs[5] = len; pushS('5 0 obj\n<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream\nendobj\n');
  const xref = len; pushS('xref\n0 6\n0000000000 65535 f \n');
  for (let i = 1; i <= 5; i++) pushS(String(offs[i]).padStart(10, '0') + ' 00000 n \n');
  pushS('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF');
  return new Blob(parts, { type: 'application/pdf' });
}

// Salary tab hamesha pichhle mahine se khulta hai (salary agle mahine banti hai); baaki tabs chalu mahine se.
const prevMonthIST = () => { const d = new Date(Date.now() + 19800000); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };
const lateText = (m) => { m=Number(m||0); return m>0 ? (m>=60?Math.floor(m/60)+'h ':'')+(m%60)+'m' : '-'; };

const inTone=(x)=>(!x.first_in||x.status==='Absent')?undefined:(Number(x.late_minutes)>0?{color:'#c0392b',fontWeight:700}:{color:'#1e8e3e',fontWeight:700});
const rowTint=(x)=>(!x.first_in||x.status==='Absent')?undefined:{background:Number(x.late_minutes)>0?'rgba(192,57,43,.12)':'rgba(30,142,58,.12)'};

const ICONS = {
  edit: <><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></>,
  user: <><circle cx="9" cy="8" r="4"/><path d="M2 21v-1a6 6 0 0 1 6-6h2"/><path d="m15 18 2 2 4-4"/></>,
  key: <><circle cx="8" cy="15" r="4"/><path d="m11 12 9-9"/><path d="m16 7 3 3"/></>,
};
const IconBtn = ({ icon, title, onClick, disabled }) => <button type="button" className="btn iconBtn" title={title} aria-label={title} disabled={disabled} onClick={onClick}><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{ICONS[icon]}</svg></button>;

export function HRAttendancePage() {
  const hrCtx=useContext(HRTabContext); // Shell ke header me tabs hon to wahi use hota hai
  const [localTab,setLocalTab]=useState('dashboard');
  const tab=hrCtx?hrCtx.tab:localTab;
  const setTab=hrCtx?hrCtx.setTab:setLocalTab;
  const [outlets,setOutlets]=useState([]);
  const [outEdit,setOutEdit]=useState({}); // outlet id -> {latitude,longitude,radius_m}
  const [newOutlet,setNewOutlet]=useState('');
  const [punchFrom,setPunchFrom]=useState(new Date(Date.now()+19800000).toISOString().slice(0,10));
  const [punchTo,setPunchTo]=useState(new Date(Date.now()+19800000).toISOString().slice(0,10));
  const [punchSearch,setPunchSearch]=useState('');
  const [punchKind,setPunchKind]=useState('all'); // all | in | out
  const [attSearch,setAttSearch]=useState('');
  const [slipMsg,setSlipMsg]=useState('');
  const [attTab,setAttTab]=useState('present');
  const [attDept,setAttDept]=useState('');
  const [refreshing,setRefreshing]=useState(false);
  const [recalcBusy,setRecalcBusy]=useState(false);
  const [attMsg,setAttMsg]=useState('');
  const [attLoc,setAttLoc]=useState('');
  const [attDay,setAttDay]=useState(()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'}));
  const [punchRows,setPunchRows]=useState([]);
  const [profileView,setProfileView]=useState(null);
  const [offSet,setOffSet]=useState({weekly_off:[],holidays:[]});
  // Slip ke liye: is mahine ke off din (Sunday/weekly off/holiday), off din par aaye din, joining se pehle ke din
  const salCtx=(empId,month,attList)=>{ const e=employees.find(z=>String(z.id)===String(empId))||{}; const [y,m]=String(month||'').split('-').map(Number); if(!y||!m) return {off:0,wk:0,wkLost:0,hol:0,offWorked:0,preJoin:0,days:MONTH_DAYS};
    const n=new Date(y,m,0).getDate(); const jd=String(e.joining_date||'').slice(0,10); let off=0,wk=0,hol=0,offWorked=0,preJoin=0;
    const worked={}; (attList||attendance).forEach(r=>{ if(String(r.employee_id)!==String(empId)) return; const v=r.status==='Half Day'?0.5:(r.status==='Present'?1:0); if(v) worked[String(r.work_date||'').slice(0,10)]=v; });
    for(let i=1;i<=n;i++){ const k=y+'-'+String(m).padStart(2,'0')+'-'+String(i).padStart(2,'0'); if(/^\d{4}-\d{2}-\d{2}$/.test(jd)&&k<jd){ preJoin++; continue; } const oi=offInfo(e,k,offSet); if(new Date(k+'T00:00:00Z').getUTCDay()===0||oi){ off++; if(String(oi).startsWith('Holiday')) hol++; else wk++; offWorked+=worked[k]||0; } }
    // Weekly off ke 2 din pehle aur 2 din baad bhi absent ho to wo weekly off paid nahi, absent me ginte hain.
    const lost=lostWeeklyOffs(e,month,new Set(Object.keys(worked)),offSet,{today:istDate(0),joinDate:jd}); off-=lost.size; wk-=lost.size;
    return {off,wk,wkLost:lost.size,hol,offWorked,preJoin,days:n}; };
  // Slip ke figures (absent, extra sunday) us employee-mahine ki apni attendance se nikalte hain (popup me load hoti hai).
  // Pehle page ki list (chalu mahina) use hoti thi, to doosre mahine ki slip me off din par kaam aur absent galat (0) aa jate the.
  const slipAtt=(empId,mth)=>(attView&&!attView.loading&&String(attView.employee_id)===String(empId)&&String(attView.month)===String(mth))?attView.rows:undefined;
  const slipCtxOf=(s)=>salCtx(s.employee_id,s.salary_month,slipAtt(s.employee_id,s.salary_month));
  const lateCutOf=(r)=>(r.late_cut!==null&&r.late_cut!==undefined&&r.late_cut!=='')?num(r.late_cut):lateCutFor(r.late_days);
  const extraOf=(r,c)=>num(r.extra_days)>0?num(r.extra_days):c.offWorked;
  useEffect(()=>{ (async()=>{ try{ const o=await get('/hr/off-settings'); setOffSet({weekly_off:o.weekly_off||[],holidays:o.holidays||[]}); }catch(_){} })(); },[tab]);
  const [photo,setPhoto]=useState(null); // {name,src}
  const [employees,setEmployees]=useState([]);
  const [attendance,setAttendance]=useState([]);
  const [salaries,setSalaries]=useState([]);
  const [timings,setTimings]=useState([]);
  const [month,setMonth]=useState(new Date().toISOString().slice(0,7));
  // Salary tab (header ke tab se ya page ke button se, dono tareeke) pichhle mahine se khulta hai; usse bahar jaane par chalu mahina.
  const prevTabRef=useRef(tab);
  useEffect(()=>{
    const prev=prevTabRef.current; prevTabRef.current=tab;
    if(tab==='salary'&&prev!=='salary')setMonth(prevMonthIST());
    else if(prev==='salary'&&tab!=='salary')setMonth(new Date().toISOString().slice(0,7));
  },[tab]);
  useEffect(()=>{ if(tab==='salary')setMonth(prevMonthIST()); },[]); // seedha Salary par khulne par bhi
  const [form,setForm]=useState(emptyEmployee);
  const [showAdd,setShowAdd]=useState(false);
  const [empSearch,setEmpSearch]=useState('');
  const [users,setUsers]=useState([]);
  const [userPick,setUserPick]=useState('');
  const [fromUser,setFromUser]=useState(null); // employee jise user se update karna hai
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  // employee edit
  const [editId,setEditId]=useState(null);
  const [edit,setEdit]=useState({});
  // import
  const [parsed,setParsed]=useState(null);
  const [fileName,setFileName]=useState('');
  const [importLoc,setImportLoc]=useState('');
  const [createMissing,setCreateMissing]=useState(true);
  // salary slip
  const [salSearch,setSalSearch]=useState('');
  const [salShowMore,setSalShowMore]=useState(false); // Allowances / Paid / Balance columns hidden by default
  const [salStatus,setSalStatus]=useState(''); // '' = all, else Unpaid / Issued / Paid
  const [slip,setSlip]=useState(null);
  const [issuedBy,setIssuedBy]=useState('');
  useEffect(()=>{ let alive=true; get('/auth/me').then(d=>{ const u=(d&&d.user)||d||{}; const n=String(u.full_name||u.name||u.salesman_name||u.username||'').trim(); if(alive) setIssuedBy(n); }).catch(()=>{}); return ()=>{alive=false;}; },[]);
  const [ledger,setLedger]=useState(null); // Employees tab: naam par click -> salary ledger {emp,rows,loading}
  const openLedger=async(e)=>{
    setError(''); setLedger({emp:e,rows:[],loading:true});
    try { const r=await get('/hr/salary?month=&employee_id='+e.id); const lrows=r.salaries||r.rows||[]; setLedger({emp:e,rows:lrows,att:{},loading:false});
      const ms=[...new Set(lrows.map(z=>String(z.salary_month||'')).filter(m=>/^\d{4}-\d{2}$/.test(m)))]; const att={};
      await Promise.all(ms.map(async m=>{ try{ const a=await get('/hr/attendance?month='+m+'&employee_id='+e.id,{noClientCache:true}); att[m]=a.attendance||[]; }catch(_){} }));
      setLedger(v=>v&&String(v.emp.id)===String(e.id)?({...v,att}):v); }
    catch(err){ setError(err.message||'Could not load ledger.'); setLedger({emp:e,rows:[],loading:false}); }
  };
  const [attPop,setAttPop]=useState('attendance'); // attendance popup ka tab: attendance | salary
  const [attView,setAttView]=useState(null); // {employee_id,name,month,rows,loading}
  const [slipForm,setSlipForm]=useState({});
  // department timing
  const [timeEdit,setTimeEdit]=useState({});
  const [newDept,setNewDept]=useState('');

  const locations=[...new Set(employees.map(e=>e.location).filter(Boolean))];
  // Employee form ke dropdown: Department = Dept Timing ke departments + jo employees me pehle se hain; Location = Outlets + pehle se bhari locations (jaise factory).
  const uniqSorted=(arr)=>[...new Set(arr.map(v=>String(v||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
  const deptOptions=uniqSorted([...timings.map(t=>t.department),...employees.map(e=>e.department)]);
  const locOptions=uniqSorted([...outlets.filter(o=>o.active!==false).map(o=>o.name),...employees.map(e=>e.location)]);
  const optionsFor=(k)=>k==='department'?deptOptions:locOptions;
  const dropdown=(k,value,onChange,style)=>{ const list=optionsFor(k); const has=!value||list.some(v=>v.toLowerCase()===String(value).trim().toLowerCase()); return <select value={value||''} onChange={onChange} style={style}><option value="">-- Select --</option>{!has&&<option value={value}>{value}</option>}{list.map(v=><option key={v} value={v}>{v}</option>)}</select>; };

  const load=async()=>{
    setError('');
    try {
      const e=await get('/hr/employees',{noClientCache:true}); setEmployees(e.employees||[]);
      if(tab==='employees'){ try{ const u=await get('/users'); setUsers(u.rows||u.data||u.items||[]); }catch(_){ setUsers([]); } }
      if(tab==='employees'){ try{ const t=await get('/hr/department-timings'); setTimings(t.timings||[]); }catch(_){} try{ const o=await get('/hr/outlets'); setOutlets(o.outlets||[]); }catch(_){} }
      if(tab==='attendance'||tab==='salary'||tab==='employees'){ const a=await get('/hr/attendance?month='+month,{noClientCache:true}); setAttendance(a.attendance||[]); }
      if(tab==='salary'){ const s=await get('/hr/salary?month='+month,{noClientCache:true}); setSalaries(s.salaries||[]); }
      if(tab==='outlets'){ const o=await get('/hr/outlets'); setOutlets(o.outlets||[]); setOutEdit({}); }
      if(tab==='punches'){ const r=await get('/hr/punch-log?from='+punchFrom+'&to='+punchTo); setPunchRows(r.rows||[]); }
      if(tab==='timing'){ const t=await get('/hr/department-timings'); setTimings(t.timings||[]); setTimeEdit({}); }
    } catch(err){ setError(err.message); }
  };
  useEffect(()=>{ load(); },[tab,month,punchFrom,punchTo]);

  const saveEmployee=async(e)=>{
    e.preventDefault(); setBusy(true); setError('');
    try { await post('/hr/employees', {...form,user_id:userPick||null,basic_salary:Number(form.basic_salary||0),hra:Number(form.hra||0),other_allowance:Number(form.other_allowance||0),overtime_rate:Number(form.overtime_rate||0)}); setForm(emptyEmployee); setUserPick(''); setShowAdd(false); setNotice('Employee added.'); await load(); }
    catch(err){setError(err.message);} finally{setBusy(false);}
  };
  const userLabel=(u)=>`${u.full_name||u.salesman_name||u.username}${u.full_name&&u.username?' ('+u.username+')':''}${u.department?' · '+u.department:''}`;
  const findUser=(id)=>users.find(u=>String(u.id)===String(id));
  const pickUserForAdd=(id)=>{ setUserPick(id); const u=findUser(id); if(!u) return;
    setForm(f=>({...f,employee_code:f.employee_code||String(u.username||''),name:u.full_name||u.salesman_name||u.username||f.name,mobile:u.mobile||f.mobile,department:u.department||f.department,joining_date:f.joining_date})); };
  const applyUserToEmployee=async()=>{
    const u=findUser(userPick); if(!u||!fromUser) return; const x=fromUser;
    setBusy(true); setError('');
    try {
      await post('/hr/employees/update',{id:x.id,user_id:u.id,name:u.full_name||u.salesman_name||u.username||x.name,department:u.department||x.department||'',designation:x.designation||'',location:x.location||'',machine_user_id:x.machine_user_id||'',mobile:u.mobile||'',basic_salary:Number(x.basic_salary||0),hra:Number(x.hra||0),other_allowance:Number(x.other_allowance||0),overtime_rate:Number(x.overtime_rate||0),active:x.active!==false});
      setFromUser(null); setUserPick(''); setNotice(`${x.name} ki detail user "${u.username}" se update ho gayi.`); await load();
    } catch(err){ setError(err.message); } finally{ setBusy(false); }
  };
  const attNameClick=(empId,name)=>{ const e=employees.find(z=>String(z.id)===String(empId)); if(!e){setError('Employee not found.');return;} toggleActive(e); };
  const dayKey=(d)=>String(d||'').slice(0,10);
  const attActive=attendance.filter(x=>x.employee_active!==false);
  const attPresentRows=attActive.filter(x=>x.status!=='Absent'&&(!attDay||dayKey(x.work_date)===attDay));
  const attAbsentList=attDay?employees.filter(e=>e.active!==false&&!offInfo(e,attDay,offSet)&&!attActive.some(x=>String(x.employee_id)===String(e.id)&&dayKey(x.work_date)===attDay&&x.status!=='Absent')):[];
  const qOk=(n,c)=>{ const q=attSearch.trim().toLowerCase(); return !q||String(n||'').toLowerCase().includes(q)||String(c||'').toLowerCase().includes(q); };
  // Department / Location filter (ek machine/location par 2-3 department ke log hote hain)
  const empById=(id)=>employees.find(z=>String(z.id)===String(id))||{};
  const NONE='__none';
  const avatar=(photo,name)=>photo?<img src={photo} alt="" style={{width:28,height:28,borderRadius:'50%',objectFit:'cover',border:'1px solid var(--line)',flexShrink:0}}/>:<span style={{width:28,height:28,borderRadius:'50%',background:'var(--th-bg)',color:'var(--muted)',display:'grid',placeItems:'center',fontSize:12,fontWeight:700,flexShrink:0}}>{String(name||'?').trim().charAt(0).toUpperCase()}</span>;
  const dKey=(v)=>String(v||'').trim()||NONE;
  const attDeptOptions=[...new Set(employees.filter(e=>e.active!==false).map(e=>dKey(e.department)))].sort((a,b)=>a===NONE?1:b===NONE?-1:a.localeCompare(b));
  const attLocOptions=[...new Set(employees.filter(e=>e.active!==false).map(e=>dKey(e.location)))].sort((a,b)=>a===NONE?1:b===NONE?-1:a.localeCompare(b));
  const fOk=(dept,loc)=>(!attDept||dKey(dept)===attDept)&&(!attLoc||dKey(loc)===attLoc);
  const presentShown=attPresentRows.filter(x=>{ const e=empById(x.employee_id); return qOk(x.employee_name,x.employee_code)&&fOk(e.department,e.location); });
  const absentShown=attAbsentList.filter(e=>qOk(e.name,e.employee_code)&&fOk(e.department,e.location));
  const toggleActive=async(x)=>{
    const next=x.active===false?true:false;
    if(!next && !window.confirm(`${x.name} - disable this employee? They will not appear as absent on the Dashboard and will not be included in salary processing.`)) return;
    setBusy(true); setError('');
    try {
      await post('/hr/employees/update',{id:x.id,name:x.name,department:x.department||'',designation:x.designation||'',location:x.location||'',machine_user_id:x.machine_user_id||'',mobile:x.mobile||'',basic_salary:Number(x.basic_salary||0),hra:Number(x.hra||0),other_allowance:Number(x.other_allowance||0),overtime_rate:Number(x.overtime_rate||0),active:next});
      setNotice(`${x.name} ${next?'Enable':'Disable'} done.`); await load();
    } catch(err){ setError(err.message); } finally{ setBusy(false); }
  };
  // Blank field seedha table me bharo (Enter / bahar click par save); bhar jane ke baad Edit button se badlein
  const [fill,setFill]=useState({});
  const saveField=async(x,k,val)=>{
    const v=String(val||'').trim(); if(!v) return;
    setBusy(true); setError('');
    try {
      await post('/hr/employees/update',{id:x.id,name:x.name,department:x.department||'',designation:x.designation||'',location:x.location||'',machine_user_id:x.machine_user_id||'',mobile:x.mobile||'',basic_salary:Number(x.basic_salary||0),hra:Number(x.hra||0),other_allowance:Number(x.other_allowance||0),overtime_rate:Number(x.overtime_rate||0),active:x.active!==false,[k]:k==='basic_salary'?Number(v):v});
      setFill(f=>{const n={...f};delete n[x.id+':'+k];return n;}); setNotice(`${x.name} ki detail save ho gayi.`); await load();
    } catch(err){ setError(err.message); } finally{ setBusy(false); }
  };
  const fillCell=(x,k,type)=>{
    const key=x.id+':'+k, val=fill[key]||'';
    if(k==='department'||k==='location') return dropdown(k,val,ev=>{setFill({...fill,[key]:ev.target.value}); if(ev.target.value) saveField(x,k,ev.target.value);},{width:110});
    return <input className="fillIn" type={type||'text'} placeholder="+ fill" value={val} disabled={busy} onChange={ev=>setFill({...fill,[key]:ev.target.value})} onBlur={()=>saveField(x,k,val)} onKeyDown={ev=>{if(ev.key==='Enter'){ev.preventDefault();saveField(x,k,val);}}}/>;
  };
  const isBlank=(v)=>!String(v==null?'':v).trim();
  // Salary tab: jo rows screen par dikhti hain wahi export hoti hain
  const salBase=()=>salaries.filter(x=>{const emp=employees.find(z=>String(z.id)===String(x.employee_id)); if(emp&&emp.active===false) return false; const q=salSearch.trim().toLowerCase();return !q||String(x.employee_name||'').toLowerCase().includes(q)||String(x.employee_code||'').toLowerCase().includes(q);});
  // Salary ka status (table ke Status column jaisa): Paid / Partial / Voucher Created / Issued (release date) / Unpaid
  const salStatusOf=(x)=>{ const c=salCtx(x.employee_id,x.salary_month||month); const m=slipMath(x,{present:x.present_days,extra_days:extraOf(x,c),holiday_days:x.holiday_days,late_cut:lateCutOf(x),advance:x.advance,pl_loan:x.pl_loan,...c}); const paid=num(x.paid_amount),bal=Math.max(0,m.net-paid),inproc=num(x.in_process_amount); return paid>0&&bal<=0.5?'Paid':paid>0?'Partial':inproc>0?'Voucher Created':String(x.paid_on||'').slice(0,10)?'Issued':'Unpaid'; };
  const salShown=()=>salBase().filter(x=>!salStatus||salStatusOf(x)===salStatus);
  const exportSalary=async()=>{
    setError('');
    try {
      const XLSX=await import('xlsx');
      const data=salShown().map(x=>{ const c=salCtx(x.employee_id,x.salary_month||month); const m=slipMath(x,{present:x.present_days,extra_days:extraOf(x,c),holiday_days:x.holiday_days,late_cut:lateCutOf(x),advance:x.advance,pl_loan:x.pl_loan,...c}); const paid=num(x.paid_amount), bal=Math.max(0,m.net-paid), inproc=num(x.in_process_amount); const status=paid>0&&bal<=0.5?'Paid':paid>0?'Partial':inproc>0?'Voucher Created':String(x.paid_on||'').slice(0,10)?'Issued':'Unpaid';
        return {'Code':x.employee_code||'','Employee':x.employee_name||'','Present':num(x.present_days),'Late Days':num(x.late_days),'OT Hrs':num(x.overtime_hours),'Basic Earned':+m.basicAmt.toFixed(2),'Allowances':+num(x.allowances).toFixed(2),'Extra':+(m.extraAmt+m.otAmt).toFixed(2),'Deductions':+(m.holAmt+m.lateAmt+num(x.advance)+num(x.pl_loan)).toFixed(2),'Net Salary':+m.net.toFixed(2),'Paid':+paid.toFixed(2),'Balance':+bal.toFixed(2),'Release Date':dmy(x.paid_on)||'','Status':status}; });
      if(!data.length){ setError('No salary rows to export.'); return; }
      const ws=XLSX.utils.json_to_sheet(data); ws['!cols']=Object.keys(data[0]).map(k=>({wch:Math.max(k.length,k==='Employee'?22:11)+2}));
      const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,'Salary '+month);
      XLSX.writeFile(wb,'Salary_'+month+'.xlsx');
    } catch(err){ setError(err.message||'Export failed.'); }
  };
  const startEdit=(x)=>{ setEditTab('details'); setProfForm(profileOf(x)); setEditId(x.id); setEdit({name:x.name||'',department:x.department||'',designation:x.designation||'',location:x.location||'',mobile:x.mobile||'',machine_user_id:x.machine_user_id||'',basic_salary:x.basic_salary||0,hra:x.hra||0,other_allowance:x.other_allowance||0,overtime_rate:x.overtime_rate||0,active:x.active!==false}); };
  const [attHideDL,setAttHideDL]=useState(false); // Attendance tab: Department + Location columns chhupayein
  const [showExtra,setShowExtra]=useState(false); // HRA / Other / OT-Hr columns
  const [editTab,setEditTab]=useState('details'); // profile popup: details | profile
  const [profForm,setProfForm]=useState({});
  const profileOf=(x)=>({full_name:x.profile_full_name||'',mobile:x.profile_mobile||x.mobile||'',email:x.profile_email||'',gender:x.profile_gender||'',date_of_birth:x.profile_dob?String(x.profile_dob).slice(0,10):'',address:x.profile_address||''});
  // Photo: square crop + chhota size (200px JPEG) karke turant save
  const pickPhoto=(ev)=>{
    const f=ev.target.files&&ev.target.files[0]; ev.target.value=''; if(!f) return;
    if(!/^image\//.test(f.type)){ setError('Sirf image file chunein.'); return; }
    const img=new Image(), url=URL.createObjectURL(f);
    img.onload=async()=>{
      try {
        const S=200, side=Math.min(img.width,img.height), cv=document.createElement('canvas'); cv.width=S; cv.height=S;
        cv.getContext('2d').drawImage(img,(img.width-side)/2,(img.height-side)/2,side,side,0,0,S,S);
        await savePhoto(cv.toDataURL('image/jpeg',0.8));
      } finally { URL.revokeObjectURL(url); }
    };
    img.onerror=()=>{ URL.revokeObjectURL(url); setError('Could not read the image.'); };
    img.src=url;
  };
  const savePhoto=async(data)=>{
    setBusy(true); setError('');
    try { await post('/hr/employees/profile',{id:editId,photo_url:data}); setNotice(data?'Photo save ho gayi.':'Photo hata di gayi.'); await load(); }
    catch(err){ setError(err.message); } finally{ setBusy(false); }
  };
  const saveProfile=async()=>{
    setBusy(true); setError('');
    try { await post('/hr/employees/profile',{id:editId,...profForm}); setNotice('Profile save ho gayi.'); await load(); }
    catch(err){ setError(err.message); } finally{ setBusy(false); }
  };
  const saveEdit=async()=>{
    setBusy(true); setError('');
    try { await post('/hr/employees/update',{id:editId,...edit,basic_salary:Number(edit.basic_salary||0),hra:Number(edit.hra||0),other_allowance:Number(edit.other_allowance||0),overtime_rate:Number(edit.overtime_rate||0)}); setEditId(null); await load(); }
    catch(err){setError(err.message);} finally{setBusy(false);}
  };
  const processSalary=async()=>{
    setBusy(true); setError('');
    try { const r=await post('/hr/salary/process',{month}); setSalaries(r.salaries||[]); }
    catch(err){setError(err.message);} finally{setBusy(false);}
  };

  // ---- Smart Office report import ----
  const pickFile=async(ev)=>{
    const f=ev.target.files?.[0]; setParsed(null); setNotice(''); setError('');
    if(!f) return;
    setFileName(f.name);
    try {
      const { parseSmartOfficeReport } = await import('../lib/hrImport');
      setParsed(parseSmartOfficeReport(await f.arrayBuffer()));
    } catch(err){ setError(err.message||'Could not read the file.'); }
  };
  const runImport=async()=>{
    if(!parsed) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const payload=parsed.employees.map(e=>({code:e.code,name:e.name,rows:e.rows.filter(r=>r.status==='Present')}));
      const r=await post('/hr/attendance/import',{location:importLoc.trim(),create_missing:createMissing,employees:payload},{timeoutMs:120000});
      setNotice(`Import complete: ${r.imported_days} present days, ${r.matched} employees matched, ${r.created} new employees created, ${r.skipped_no_attendance} employees skipped (no present days).`+(r.created?' Do not forget to fill Department / Basic Salary for the new employees in the Employees tab.':''));
      setParsed(null); setFileName('');
      if(parsed.year&&parsed.month) setMonth(`${parsed.year}-${String(parsed.month).padStart(2,'0')}`);
      await load();
    } catch(err){ setError(err.message); } finally{ setBusy(false); }
  };

  // ---- department timing ----
  const saveTiming=async(dept)=>{
    const t=timeEdit[dept]||{}; const row=timings.find(x=>x.department===dept)||{};
    const start_time=t.start_time ?? row.start_time ?? ''; const grace_minutes=t.grace_minutes ?? row.grace_minutes ?? 0; const office_hours=t.office_hours ?? row.office_hours ?? 0; const ot_start_after=t.ot_start_after ?? row.ot_start_after ?? 0; const half_day_min=t.half_day_min ?? row.half_day_min ?? 0; const full_day_min=t.full_day_min ?? row.full_day_min ?? 0;
    setBusy(true); setError(''); setNotice('');
    try { await post('/hr/department-timings',{department:dept,start_time,grace_minutes:Number(grace_minutes||0),office_hours:Number(office_hours||0),ot_start_after:Number(ot_start_after||0),half_day_min:Number(half_day_min||0),full_day_min:Number(full_day_min||0)}); setNotice(`${dept}: duty time saved, late and OT recalculated. To pick up the new OT in salary, run "Process Salary" again in the Salary tab.`); await load(); }
    catch(err){ setError(err.message); } finally{ setBusy(false); }
  };
  const renameDept=async(d)=>{
    const n=window.prompt('"'+d+'" ka naya naam:',d); if(n===null) return;
    const name=n.trim(); if(!name||name===d) return;
    setBusy(true); setError(''); setNotice('');
    try{ await post('/hr/department-timings/rename',{old:d,name}); setNotice(d+' → '+name+': renamed (in Employees too).'); await load(); }
    catch(err){ setError(err.message||'Rename failed.'); } finally{ setBusy(false); }
  };
  const deleteDept=async(d)=>{
    if(!window.confirm('"'+d+'" department? Its timing and weekly off setting will be removed. (A department that has employees cannot be deleted.)')) return;
    setBusy(true); setError(''); setNotice('');
    try{ await post('/hr/department-timings/delete',{department:d}); setNotice(d+': deleted.'); await load(); }
    catch(err){ setError(err.message||'Delete failed.'); } finally{ setBusy(false); }
  };
  const addDept=()=>{ const d=newDept.trim(); if(!d||timings.some(x=>x.department.toLowerCase()===d.toLowerCase())) return; setTimings([...timings,{department:d,start_time:'',grace_minutes:0,office_hours:0,ot_start_after:0,half_day_min:0,full_day_min:0}]); setNewDept(''); };
  const nowText=()=>new Date().toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false,timeZone:'Asia/Kolkata'});
  const refresh=async()=>{
    setRefreshing(true); setAttMsg('');
    try { await load(); setAttMsg('Refreshed • '+nowText()); } finally { setRefreshing(false); }
  };
  const recalc=async()=>{
    setRecalcBusy(true); setError(''); setNotice(''); setAttMsg('');
    try { await post('/hr/attendance/recalc',{month},{timeoutMs:120000}); await load(); setAttMsg(month+': late recalculated • '+nowText()); setNotice('Late has been recalculated.'); }
    catch(err){ setError(err.message||'Could not recalculate late.'); } finally{ setRecalcBusy(false); }
  };

  const openAttendance=async(x)=>{
    const mth=x.salary_month||month;
    setAttPop('attendance'); setSlip(null); setAttView({employee_id:x.employee_id,name:x.employee_name,code:x.employee_code,month:mth,rows:[],loading:true}); setError('');
    try { const r=await get('/hr/attendance?month='+mth+'&employee_id='+x.employee_id); setAttView(v=>v&&({...v,rows:r.attendance||[],loading:false})); }
    catch(err){ setError(err.message); setAttView(v=>v&&({...v,loading:false})); }
  };
  const renderSlip=()=>{ if(!slip) return null; const m=slipMath(slip,{...slipForm,...slipCtxOf(slip)}); const cell={border:'1px solid var(--border,#999)',padding:'10px 12px',textAlign:'center'}; const th={...cell,fontWeight:700,textTransform:'uppercase',fontSize:13}; const hd={...cell,background:'#0b3361',color:'#fff',fontWeight:800,fontSize:14,letterSpacing:.5}; const lab={...cell,background:'#e3edf9',fontWeight:800,fontSize:13}; const val={...cell,fontWeight:700,fontSize:16}; const band=['#e3edf9','#ffffff']; const autoOt=Math.round((attView?attView.rows:[]).reduce((a,r)=>a+num(r.overtime_hours),0)*100)/100; const autoLate=lateCutFor(slip.late_days); const miniBtn={marginLeft:6,padding:'4px 8px',fontSize:12}; const sin=(k,w)=><input type="number" min="0" step="any" style={{width:w||90,textAlign:'center'}} value={slipForm[k]} onChange={e=>setSlipForm({...slipForm,[k]:e.target.value,...(k==='present'?{manual:true}:{})})}/>;
    return <>
          {error && <div className="error" style={{marginTop:10}}>{error}</div>}{notice && <div className="muted" style={{marginTop:10}}>{notice}</div>}
          <table style={{borderCollapse:'collapse',width:'100%',marginTop:14,border:'2px solid #0b3361',color:'#111'}}><tbody>
            <tr><th colSpan="4" style={{...cell,background:'#e3edf9',color:'#0b3361',fontWeight:800,fontSize:17,letterSpacing:.5}}>SALARY SLIP — SALARY FOR THE MONTH OF {slipMonthTitle(slip.salary_month)}</th></tr>
            <tr><th style={lab}>EMPLOYEE NAME</th><td style={{...cell,background:'#fff',fontWeight:700,fontSize:17}} colSpan="2">{(()=>{ const ph=slip.photo_url||empById(slip.employee_id).photo_url; return <div style={{display:'flex',alignItems:'center',justifyContent:'center',gap:12}}>{ph?<img src={ph} alt="" style={{width:56,height:56,borderRadius:'50%',objectFit:'cover',border:'2px solid #0b3361',flexShrink:0}}/>:null}<span>{slip.employee_name}</span></div>; })()}</td><td style={{...cell,background:'#fff',padding:0}}><div style={{display:'flex',alignItems:'stretch'}}><div style={{...lab,border:0,borderRight:'1px solid #333',flex:1,display:'flex',alignItems:'center',justifyContent:'center'}}>PAY DATE</div><div style={{flex:1,fontWeight:700,fontSize:16,padding:'10px 6px',textAlign:'center'}}>{monthEnd(slip.salary_month)}</div></div></td></tr>
            <tr><th style={hd}>DESCRIPTION</th><th style={hd}>AMOUNT (₹)</th><th style={hd}>PER DAY (₹)</th><th style={hd}>DAYS / EXTRA</th></tr>
            <tr><th style={{...lab,background:band[0],textAlign:'left'}}>SALARY <span style={{fontWeight:400,textTransform:'none'}}>(Monthly)</span></th><td style={{...val,background:band[0]}}>{money(slip.basic_salary)}</td><td style={{...val,background:band[0]}}>{Math.round(m.perDay)}</td><td style={{...val,background:band[0]}}>{MONTH_DAYS}</td></tr>
            <tr><th style={{...lab,background:band[1],textAlign:'left'}}>PRESENT DAYS</th><td style={{...val,background:band[1]}}>{sin('present',80)}</td><td style={{...val,background:band[1]}}>-</td><td style={{...val,background:band[1]}}>{num(slipForm.present)}</td></tr>
            <tr><th style={{...lab,background:band[0],textAlign:'left'}}>PRESENT EXTRA SUNDAYS OR NIGHTS</th><td style={{...val,background:band[0]}}>{sin('extra_days',80)}</td><td style={{...val,background:band[0]}}>{Math.round(m.extraAmt)}</td><td style={{...val,background:band[0]}}>{num(slipForm.extra_days)}</td></tr>
            <tr><th style={{...lab,background:band[1],textAlign:'left'}}>WEEKLY OFF{m.wkLost>0&&<span style={{fontWeight:400,textTransform:'none'}}> ({m.wkLost} days between absences, counted as absent)</span>}</th><td style={{...val,background:band[1]}}>-</td><td style={{...val,background:band[1]}}>-</td><td style={{...val,background:band[1]}}>{m.wk}</td></tr>
            <tr><th style={{...lab,background:band[0],textAlign:'left'}}>HOLIDAY <span style={{fontWeight:400,textTransform:'none'}}>(paid)</span></th><td style={{...val,background:band[0]}}>-</td><td style={{...val,background:band[0]}}>-</td><td style={{...val,background:band[0]}}>{m.hol}</td></tr>
            <tr><th style={{...lab,background:band[1],textAlign:'left'}}>ABSENT DAYS</th><td style={{...val,background:band[1]}}>{m.absent>0?'-'+money(m.perDay*m.absent):'-'}</td><td style={{...val,background:band[1]}}>-</td><td style={{...val,background:band[1]}}><input type="number" min="0" step="any" title="Absent days (auto, can be edited)" style={{width:56,textAlign:'center'}} value={m.absentRaw} onChange={e=>{ const v=Math.max(0,num(e.target.value)); setSlipForm({...slipForm,present:Math.max(0,m.working-v+m.offWorked),manual:true}); }}/> − {m.plUsed} paid leave = <strong>{m.absent}</strong></td></tr>
            <tr><th style={{...lab,background:band[0],textAlign:'left'}}>PAID DAYS</th><td style={{...val,background:band[0]}}>{money(m.basicAmt)}</td><td style={{...val,background:band[0]}}>{Math.round(m.perDay)}</td><td style={{...val,background:band[0]}}>{m.paidDays}</td></tr>
            <tr><th style={{...lab,background:band[0],textAlign:'left'}}>LATE CUT <span style={{fontWeight:400,textTransform:'none'}}>(late: {num(slip.late_days)} days · 4 late = ½ day · 6 late = 1 day)</span></th><td style={{...val,background:band[0]}}>{sin('late_cut',80)}{num(slipForm.late_cut)!==autoLate&&<button className="btn" style={miniBtn} title={'Back to auto: '+autoLate+' days'} onClick={()=>setSlipForm({...slipForm,late_cut:autoLate})}>Auto</button>}</td><td style={{...val,background:band[0]}}>{m.lateAmt>0?'-'+Math.round(m.lateAmt):'-'}</td><td style={{...val,background:band[0]}}>{m.plLate>0?<>{m.lateCut} − {m.plLate} paid leave = <strong>{m.lateNet}</strong></>:m.lateCut}</td></tr>
            <tr><th style={{...lab,background:band[1],textAlign:'left'}}>HOLIDAY DEDUCTED</th><td style={{...val,background:band[1]}}>{sin('holiday_days',80)}</td><td style={{...val,background:band[1]}}>{Math.round(m.holAmt)}</td><td style={{...val,background:band[1]}}>{num(slipForm.holiday_days)}</td></tr>
            {m.allow>0 && <tr><th style={{...lab,background:band[1],textAlign:'left'}}>ALLOWANCES (HRA + OTHER)</th><td style={{...val,background:band[1]}}>{money(m.allow)}</td><td style={{...val,background:band[1]}}>-</td><td style={{...val,background:band[1]}}>-</td></tr>}
            <tr><th style={{...lab,background:band[0],textAlign:'left'}}>OVERTIME (OT)</th><td style={{...val,background:band[0]}}>{m.otAmt>0?money(m.otAmt):'-'}</td><td style={{...val,background:band[0]}}>{m.otHrs>0&&num(slip.overtime_rate)>0?num(slip.overtime_rate)+'/hr':'-'}</td><td style={{...val,background:band[0]}}><input type="number" min="0" step="any" title="OT hours (set 0 for no OT)" style={{width:70,textAlign:'center'}} value={slipForm.ot} onChange={e=>setSlipForm({...slipForm,ot:e.target.value,otManual:true})}/> hr{slipForm.otManual&&<button className="btn" style={miniBtn} title={'Back to attendance OT: '+autoOt+' hr'} onClick={()=>setSlipForm({...slipForm,ot:autoOt,otManual:false})}>Auto</button>}</td></tr>
            <tr><th style={{...lab,background:band[0],textAlign:'left'}}>SALARY LOAN ADVANCES</th><td style={{...val,background:band[0]}}>{sin('advance')}</td><td style={{...val,background:band[0]}}>-</td><td style={{...val,background:band[0]}}>-</td></tr>
            <tr><th style={{...lab,background:band[1],textAlign:'left'}}>PL LOAN <span style={{fontWeight:400,textTransform:'none'}}>(if any)</span></th><td style={{...val,background:band[1]}}>{sin('pl_loan')}</td><td style={{...val,background:band[1]}}>-</td><td style={{...val,background:band[1]}}>-</td></tr>
            <tr><th style={{...lab,background:'#e2f0d9',fontSize:22,padding:'16px 8px'}}>NET SALARY</th><td style={{...cell,background:'#176b1c',color:'#fff',fontWeight:800,fontSize:26}}>{money(m.net)}</td><td style={{...val,background:'#e2f0d9'}}>-</td><td style={{...cell,background:'#eef6e8',padding:0}}><div style={{display:'flex',alignItems:'stretch'}}><div style={{...lab,border:0,borderRight:'1px solid #333',background:'#e2f0d9',flex:1,display:'flex',alignItems:'center',justifyContent:'center'}}>RELEASE DATE</div><div style={{flex:1,padding:'8px 4px',display:'flex',alignItems:'center',justifyContent:'center'}}><input type="date" value={slipForm.paid_on||''} onChange={e=>setSlipForm({...slipForm,paid_on:e.target.value})}/></div></div></td></tr>
          </tbody></table>
          <p className="muted" style={{marginTop:8}}>Late: {slip.late_days||0} days ({lateText(slip.late_total_minutes)}). Late Cut is automatic: 4 late = half day, 6 late = 1 day (for every 6). Absent Days are also automatic; you can edit them and Save remembers the change. Editing Present Days makes it "Manual"; it stays even if Process Salary is run again.</p>
          <div className="actions" style={{marginTop:12,display:'flex',gap:8}}>
            <button className="btn primary" disabled={busy} onClick={()=>saveSlip(false)}>{busy?'Saving…':'Save'}</button>
            <button className="btn" onClick={printSlip}>Print</button>
            <button className="btn" onClick={()=>shareSlipWhatsApp('pdf')} title="Slip ki PDF banakar WhatsApp par bhejein">📤 Share PDF (WhatsApp)</button>
            <button className="btn" onClick={()=>shareSlipWhatsApp('jpg')} title="Slip ki JPEG image WhatsApp par bhejein (bina kisi text ke)">🖼️ Share JPEG (WhatsApp)</button>
            {slipMsg&&<span className="muted" style={{marginLeft:8}}>{slipMsg}</span>}
          </div>
    </>; };
  const openSlip=(r,att)=>{
    setSlip(r); setNotice(''); setError('');
    setSlipForm({present:num(r.present_days),extra_days:extraOf(r,salCtx(r.employee_id,r.salary_month,att||slipAtt(r.employee_id,r.salary_month))),holiday_days:num(r.holiday_days),late_cut:lateCutOf(r),ot:num(r.overtime_hours),otManual:r.ot_override!==null&&r.ot_override!==undefined,advance:num(r.advance),pl_loan:num(r.pl_loan),paid_on:String(r.paid_on||'').slice(0,10),manual:r.present_override!==null&&r.present_override!==undefined});
  };
  // Salary tab ke "Slip" button se: wahi popup (Attendance + Salary dono tab), Salary tab pehle se khula.
  const openSlipPopup=async(x)=>{
    const mth=x.salary_month||month;
    setAttPop('salary'); setError(''); setNotice('');
    setAttView({employee_id:x.employee_id,name:x.employee_name,code:x.employee_code,month:mth,rows:[],loading:true,salaryChecked:true});
    openSlip(x);
    try { const r=await get('/hr/attendance?month='+mth+'&employee_id='+x.employee_id); setAttView(v=>v&&({...v,rows:r.attendance||[],loading:false})); openSlip(x,r.attendance||[]); }
    catch(err){ setError(err.message); setAttView(v=>v&&({...v,loading:false})); }
  };
  const lateOk=async(x,ok)=>{
    setError('');
    try {
      await post('/hr/attendance/late-ok',{id:x.id,ok});
      const r=await get('/hr/attendance?month='+attView.month+'&employee_id='+attView.employee_id,{noClientCache:true});
      setAttView(v=>v&&({...v,rows:r.attendance||[]})); setSlip(null);
      try { const a=await get('/hr/attendance?month='+month,{noClientCache:true}); setAttendance(a.attendance||[]); } catch(_){}
      try { const sl=await get('/hr/salary?month='+month,{noClientCache:true}); setSalaries(sl.salaries||[]); } catch(_){}
    } catch(err){ setError(err.message); }
  };
  const renderLedger=()=>{ if(!ledger) return <div className="muted" style={{padding:'18px 4px'}}>Loading…</div>;
        const rows=[...ledger.rows].sort((a,b)=>String(a.salary_month).localeCompare(String(b.salary_month)));
        let run=0;
        const lines=rows.map(x=>{
          const lAtt=ledger.att&&ledger.att[String(x.salary_month||'')]; let net=num(x.net_salary);
          if(lAtt){ const c=salCtx(x.employee_id,x.salary_month,lAtt); net=slipMath(x,{present:x.present_days,extra_days:extraOf(x,c),holiday_days:x.holiday_days,late_cut:lateCutOf(x),advance:x.advance,pl_loan:x.pl_loan,...c}).net; }
          const paid=num(x.paid_amount), bal=Math.max(0,net-paid), inproc=num(x.in_process_amount);
          run+=net-paid;
          const st=paid>0&&bal<=0.5?['Paid','#1e8e3e']:paid>0?['Partial','#d17b08']:inproc>0?['Voucher Created','#3f7edb']:(String(x.paid_on||'').slice(0,10)?['Issued','#6f42c1']:['Unpaid','#c0392b']);
          const modes=String(x.paid_modes||'').split(', ').filter(Boolean).map(mm=>mm==='cash'?'Cash':mm==='upi'?'UPI':mm==='cheque'?'Cheque':'Bank').join(' + ');
          return {x,net,paid,bal,st,modes,run};
        });
        const totNet=lines.reduce((a,l)=>a+l.net,0), totPaid=lines.reduce((a,l)=>a+l.paid,0), totBal=lines.reduce((a,l)=>a+l.bal,0);
        const monthName=(m)=>{ if(!/^\d{4}-\d{2}$/.test(m||'')) return m||''; const [y,mo]=m.split('-').map(Number); return new Date(y,mo-1,1).toLocaleDateString('en-IN',{month:'short',year:'numeric'}); };
        return <>
          {error && <div className="error" style={{marginTop:10}}>{error}</div>}
          <div className="muted" style={{margin:'10px 0'}}>Total Payable: <strong>{money(totNet)}</strong> · Total Paid: <strong style={{color:'#1e8e3e'}}>{money(totPaid)}</strong> · Total Balance: <strong style={totBal>0.5?{color:'#c0392b'}:undefined}>{money(totBal)}</strong></div>
          <div className="tableWrap" style={{maxHeight:'60vh',overflow:'auto'}}><table className="table reportTable"><thead><tr><th>Month</th><th>Present</th><th>Salary Payable</th><th>Paid</th><th>Balance</th><th>Running Balance</th><th>Status</th></tr></thead><tbody>
            {lines.map(({x,net,paid,bal,st,modes,run:rb})=><tr key={x.id||x.salary_month}>
              <td>{monthName(x.salary_month)}</td>
              <td>{x.present_days}</td>
              <td><strong>{money(net)}</strong></td>
              <td>{paid>0?money(paid):'-'}{(modes||x.last_paid_at)&&<div className="muted" style={{fontSize:11}}>{modes}{x.last_paid_at?(modes?' · ':'')+dmy(x.last_paid_at):''}</div>}</td>
              <td style={bal>0.5?{color:'#c0392b',fontWeight:600}:undefined}>{bal>0.5?money(bal):'-'}</td>
              <td>{money(rb)}</td>
              <td><span style={{color:st[1],fontWeight:700}}>{st[0]}</span></td>
            </tr>)}
            {!lines.length && <tr><td colSpan="7" className="muted">{ledger.loading?'Loading…':'No salary has been processed for this employee yet. Run "Process Salary" in the Salary tab.'}</td></tr>}
            {lines.length>0 && <tr style={{fontWeight:800}}><td>Total</td><td></td><td>{money(totNet)}</td><td>{money(totPaid)}</td><td>{money(totBal)}</td><td></td><td></td></tr>}
          </tbody></table></div>
          <p className="muted" style={{fontSize:12,marginTop:8}}>Only months whose salary has been processed are shown. Paid is what is marked "paid" in the Expense Payment Voucher.</p>
        </>; };
  const showAttLedger=()=>{ setAttPop('ledger'); setError(''); if(!attView) return; const e=employees.find(z=>String(z.id)===String(attView.employee_id)); if(e&&(!ledger||String(ledger.emp.id)!==String(e.id))) openLedger(e); };
  const openEmpPopup=(e)=>openAttendance({employee_id:e.id,employee_name:e.name,employee_code:e.employee_code,salary_month:month});
  const showAttSalary=async()=>{
    setAttPop('salary'); setError(''); setNotice('');
    if(!attView) return;
    setSlip(null);
    try {
      const r=await get('/hr/salary?month='+attView.month+'&employee_id='+attView.employee_id,{noClientCache:true}); const rows=(r.salaries||r.rows||[]).filter(z=>String(z.salary_month)===String(attView.month));
      if(rows.length) openSlip(rows[0],(attView&&!attView.loading&&String(attView.month)===String(rows[0].salary_month))?attView.rows:undefined); else setSlip(null);
      setAttView(v=>v&&({...v,salaryChecked:true}));
    } catch(err){ setError(err.message); setAttView(v=>v&&({...v,salaryChecked:true})); }
  };
  const saveSlip=async(useAttendance)=>{
    setBusy(true); setError('');
    try {
      const body={employee_id:slip.employee_id,month:slip.salary_month,extra_days:num(slipForm.extra_days),holiday_days:num(slipForm.holiday_days),late_cut:(num(slipForm.late_cut)===lateCutFor(slip.late_days)?null:num(slipForm.late_cut)),ot_override:(slipForm.otManual?num(slipForm.ot):null),advance:num(slipForm.advance),pl_loan:num(slipForm.pl_loan),paid_on:slipForm.paid_on||null};
      body.present_override = useAttendance ? null : (slipForm.manual ? num(slipForm.present) : null);
      const r=await post('/hr/salary/adjust',body);
      setSalaries(r.salaries||[]); if(r.salary) openSlip(r.salary); setNotice('Slip save ho gayi.');
    } catch(err){ setError(err.message); } finally{ setBusy(false); }
  };
  const shareSlipWhatsApp=async(kind='pdf')=>{
    setSlipMsg('');
    try{
      const m=slipMath(slip,{...slipForm,...slipCtxOf(slip)});
      const dd=new Date(), issueDate=String(dd.getDate()).padStart(2,'0')+'-'+String(dd.getMonth()+1).padStart(2,'0')+'-'+dd.getFullYear();
      const rows=[
        ['Salary (Monthly)',money(slip.basic_salary),Math.round(m.perDay),MONTH_DAYS],
        ['Present Days',num(slipForm.present),'-',num(slipForm.present)],
        ['Present Extra Sundays or Nights',num(slipForm.extra_days),Math.round(m.extraAmt),num(slipForm.extra_days)],
        ['Weekly Off'+(m.wkLost>0?' ('+m.wkLost+' days counted as absent)':''),'-','-',m.wk],
        ['Holiday (Paid)','-','-',m.hol],
        ['Absent Days',m.absent>0?'-'+money(m.perDay*m.absent):'-','-',m.absentRaw+' - '+m.plUsed+' paid leave = '+m.absent],
        ['Paid Days',money(m.basicAmt),Math.round(m.perDay),m.paidDays],
        ['Late Cut ('+num(slip.late_days)+' late days)',m.lateAmt>0?'-'+money(m.lateAmt):'-',Math.round(m.perDay),m.plLate>0?(m.lateCut+' - '+m.plLate+' paid leave = '+m.lateNet):m.lateCut],
        ['Holiday Deducted',num(slipForm.holiday_days),Math.round(m.holAmt),num(slipForm.holiday_days)],
        ...(m.allow>0?[['Allowances (HRA + Other)',money(m.allow),'-','-']]:[]),
        ['Overtime (OT)',m.otAmt>0?money(m.otAmt):'-',(m.otHrs>0&&num(slip.overtime_rate)>0)?num(slip.overtime_rate)+'/hr':'-',m.otHrs>0?m.otHrs.toFixed(1)+' hr':'-'],
        ['Salary Loan Advances',money(slipForm.advance),'-','-'],
        ['PL Loan (if any)',money(slipForm.pl_loan),'-','-'],
      ];
      const canvas=drawSlipCanvas({rows,name:slip.employee_name,monthTitle:slipMonthTitle(slip.salary_month),payDate:monthEnd(slip.salary_month),net:money(m.net),releaseDate:dmy(slipForm.paid_on)||'-',issuedBy:String(issuedBy||'-'),issueDate});
      const isJpg=kind==='jpg';
      const blob=isJpg?await new Promise((res,rej)=>canvas.toBlob(x=>x?res(x):rej(new Error('JPEG banane me dikkat aayi')),'image/jpeg',0.95)):await canvasToPdfBlob(canvas);
      const fname='Salary-Slip-'+String(slip.employee_name||'employee').replace(/[^A-Za-z0-9]+/g,'-')+'-'+slip.salary_month+(isJpg?'.jpg':'.pdf');
      const file=new File([blob],fname,{type:isJpg?'image/jpeg':'application/pdf'});
      // Sirf file jayegi (PDF ya JPEG): koi text/title/Namaste message nahi.
      if(navigator.canShare&&navigator.canShare({files:[file]})){ await navigator.share({files:[file]}); return; }
      // Computer par seedha file attach nahi ho sakti: file download hogi aur employee ki WhatsApp chat khulegi, wahan Attach se bhej dein.
      const url=URL.createObjectURL(blob), a=document.createElement('a'); a.href=url; a.download=fname; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),10000);
      const mob=String(empById(slip.employee_id).mobile||'').replace(/\D/g,'').slice(-10);
      window.open('https://wa.me/'+(mob?'91'+mob:''),'_blank');
      setSlipMsg((isJpg?'JPEG':'PDF')+' downloaded. Attach (📎) this '+(isJpg?'image':'PDF')+' in the WhatsApp chat to send it.');
    }catch(e){ if(e&&e.name==='AbortError')return; setSlipMsg('Could not share on WhatsApp: '+(e.message||e)); }
  };
  const printSlip=()=>{
    const m=slipMath(slip,{...slipForm,...slipCtxOf(slip)}); const w=window.open('','_blank','width=760,height=720'); if(!w) return;
    const R=(i,a,x,y,z)=>`<tr class="${i%2?'w':'b'}"><th class="l">${a}</th><td>${x??'-'}</td><td>${y??'-'}</td><td>${z??'-'}</td></tr>`;
    let i=0;
    w.document.write(`<html><head><title>Salary Slip - ${slip.employee_name}</title><style>
      @page{margin:12mm} body{font-family:Arial,Helvetica,sans-serif;padding:16px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
      table{border-collapse:collapse;width:100%;border:2px solid #0b3361;font-size:15px}
      th,td{border:1px solid #333;padding:9px 8px;text-align:center;font-weight:700}
      .hd{background:#0b3361;color:#fff;font-weight:800;letter-spacing:.5px}
      .t{font-size:24px;padding:12px 8px}.lab{background:#e3edf9;font-weight:800;font-size:13px}
      th.l{text-align:left;text-transform:uppercase;font-size:13px}
      tr.b th,tr.b td{background:#e3edf9} tr.w th,tr.w td{background:#fff}
      .net th{background:#e2f0d9;font-size:22px;padding:16px 8px}.net .amt{background:#176b1c;color:#fff;font-size:26px;font-weight:800}.net td{background:#e2f0d9}
      .sub{padding:0}.sub div{display:flex}.sub .k{flex:1;background:#e3edf9;font-weight:800;font-size:13px;padding:10px 6px;border-right:1px solid #333;display:flex;align-items:center;justify-content:center}.sub .v{flex:1;padding:10px 6px;font-size:16px}
      .net .sub .k{background:#e2f0d9}
    </style></head><body>
      <table>
      <tr><th colspan="4" class="lab" style="font-size:17px;color:#0b3361;letter-spacing:.5px;padding:10px 8px">SALARY SLIP — SALARY FOR THE MONTH OF ${slipMonthTitle(slip.salary_month)}</th></tr>
      <tr><th class="lab">EMPLOYEE NAME</th><td colspan="2" style="font-size:17px">${(()=>{ const ph=String(slip.photo_url||empById(slip.employee_id).photo_url||'').replace(/"/g,'&quot;'); return '<div style="display:flex;align-items:center;justify-content:center;gap:12px">'+(ph?'<img src="'+ph+'" alt="" style="width:56px;height:56px;border-radius:50%;object-fit:cover;border:2px solid #0b3361"/>':'')+'<span>'+slip.employee_name+'</span></div>'; })()}</td><td class="sub"><div><span class="k">PAY DATE</span><span class="v">${monthEnd(slip.salary_month)}</span></div></td></tr>
      <tr><th class="hd">DESCRIPTION</th><th class="hd">AMOUNT (₹)</th><th class="hd">PER DAY (₹)</th><th class="hd">DAYS / EXTRA</th></tr>
      ${R(i++,'Salary <span style="font-weight:400;text-transform:none">(Monthly)</span>',money(slip.basic_salary),Math.round(m.perDay),MONTH_DAYS)}
      ${R(i++,'Present Days',num(slipForm.present),'-',num(slipForm.present))}
      ${R(i++,'Present Extra Sundays or Nights',num(slipForm.extra_days),Math.round(m.extraAmt),num(slipForm.extra_days))}
      ${R(i++,'Weekly Off'+(m.wkLost>0?' ('+m.wkLost+' days counted as absent)':''),'-','-',m.wk)}
      ${R(i++,'Holiday <span style="font-weight:400;text-transform:none">(Paid)</span>','-','-',m.hol)}
      ${R(i++,'Absent Days',m.absent>0?'-'+money(m.perDay*m.absent):'-','-',m.absentRaw+' − '+m.plUsed+' paid leave = '+m.absent)}
      ${R(i++,'Paid Days',money(m.basicAmt),Math.round(m.perDay),m.paidDays)}
      ${R(i++,'Late Cut ('+num(slip.late_days)+' late days)',m.lateAmt>0?'-'+money(m.lateAmt):'-',Math.round(m.perDay),m.plLate>0?(m.lateCut+' − '+m.plLate+' paid leave = '+m.lateNet):m.lateCut)}
      ${R(i++,'Holiday Deducted',num(slipForm.holiday_days),Math.round(m.holAmt),num(slipForm.holiday_days))}
      ${m.allow>0?R(i++,'Allowances (HRA + Other)',money(m.allow),'-','-'):''}
      ${R(i++,'Overtime (OT)',m.otAmt>0?money(m.otAmt):'-',(m.otHrs>0&&num(slip.overtime_rate)>0)?num(slip.overtime_rate)+'/hr':'-',m.otHrs>0?m.otHrs.toFixed(1)+' hr':'-')}
      ${R(i++,'Salary Loan Advances',money(slipForm.advance),'-','-')}
      ${R(i++,'PL Loan (if any)',money(slipForm.pl_loan),'-','-')}
      <tr class="net"><th>NET SALARY</th><td class="amt">${money(m.net)}</td><td>-</td><td class="sub"><div><span class="k">RELEASE DATE</span><span class="v">${dmy(slipForm.paid_on)||'-'}</span></div></td></tr>
      <tr><th class="lab">ISSUED BY</th><td colspan="2" style="font-size:17px;font-weight:700">${String(issuedBy||'-').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}</td><td class="sub"><div><span class="k">ISSUE DATE</span><span class="v">${(()=>{const d=new Date();return String(d.getDate()).padStart(2,'0')+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+d.getFullYear();})()}</span></div></td></tr>
      </table>
      <script>window.onload=()=>window.print()</script></body></html>`);
    w.document.close();
  };

  const tabName={dashboard:'Dashboard',employees:'Employees',attendance:'Attendance',punches:'Outlet Punches',outlets:'Outlets',timing:'Department',offs:'Off / Holiday',salary:'Salary'};
  const makeLogin=async(e)=>{
    setError(''); setNotice('');
    const pw=window.prompt((e.user_id?'Naya password':'Login password')+' likhein ('+e.name+', login = mobile '+(e.mobile||'-')+'):');
    if(!pw)return;
    try{ const r=await post('/hr/employees/login',{employee_id:e.id,password:pw}); setNotice(e.name+': '+(r.note||'done.')+' Login ID (mobile): '+r.username); await load(); }
    catch(err){ setError(err.message||'Could not create login.'); }
  };
  const saveOutlet=async(o,extra)=>{
    try{
      const e={...(outEdit[o.id]||{}),...(extra||{})};
      await post('/hr/outlets/save',{id:o.id,name:e.name??o.name,latitude:e.latitude??o.latitude,longitude:e.longitude??o.longitude,radius_m:e.radius_m??o.radius_m,active:e.active??o.active});
      setNotice((e.name??o.name)+': saved.'); await load();
    }catch(err){ setError(err.message||'Could not save outlet.'); }
  };
  const renameOutlet=(o)=>{
    const n=window.prompt('"'+o.name+'" ka naya naam:',o.name); if(n===null) return;
    const name=n.trim(); if(!name||name===o.name) return;
    saveOutlet(o,{name});
  };
  const toggleOutlet=(o)=>{
    const off=o.active!==false;
    if(off&&!window.confirm('"'+o.name+'" disable karein? Is outlet ke employees ka punch band ho jayega (dobara Enable kar sakte hain).')) return;
    saveOutlet(o,{active:!off});
  };
  const setHere=(o)=>{
    if(!navigator.geolocation){ setError('This browser does not support location.'); return; }
    if(!window.confirm('"'+o.name+'" ki location abhi aapki current jagah par set hogi. Kya aap us outlet par khade hain?'))return;
    navigator.geolocation.getCurrentPosition(
      pos=>saveOutlet(o,{latitude:Number(pos.coords.latitude.toFixed(6)),longitude:Number(pos.coords.longitude.toFixed(6))}),
      ()=>setError('Could not get location. Allow location permission, go to the outlet and try again.'),
      {enableHighAccuracy:true,timeout:20000,maximumAge:0});
  };
  const addOutlet=async()=>{
    const name=newOutlet.trim(); if(!name)return;
    try{ await post('/hr/outlets/save',{name,radius_m:150}); setNewOutlet(''); await load(); }catch(err){ setError(err.message||'Outlet add nahi hua.'); }
  };
  const showPhoto=async(r)=>{
    try{ const d=await get('/hr/punch-photo?id='+r.id,{noClientCache:true}); setPhoto({name:r.employee_name+' • '+(r.kind==='in'?'Punch In':'Punch Out'),src:d.selfie}); }catch(err){ setError(err.message||'Photo not found.'); }
  };
  const inp=(k,type)=>(k==='department'||k==='location')?dropdown(k,edit[k],e=>setEdit({...edit,[k]:e.target.value}),{width:140}):<input type={type||'text'} value={edit[k]} onChange={e=>setEdit({...edit,[k]:e.target.value})} style={{width:type==='number'?80:110}}/>;

  return <div className="page">
    <div className="pageHeader"><div><h2>HR • Attendance & Salary</h2><p className="muted">Employees, attendance, department timing and monthly salary.</p></div></div>
    {error && <div className="error" style={{marginBottom:12}}>{error}</div>}
    {notice && <div className="card" style={{marginBottom:12}}>{notice}</div>}
    {!hrCtx&&<div className="tabs" style={{marginBottom:16}}>
      {Object.keys(tabName).map(x=><button key={x} className={'btn'+(tab===x?' primary':'')} onClick={()=>{setTab(x);setNotice('');}}>{tabName[x]}</button>)}
    </div>}

    {tab==='outlets' && <div className="card tableWrap">
      <p className="muted">Set each outlet's location: <strong>while standing at the outlet</strong> "Set here" dabayein. Employee ki <strong>Location</strong> (Employees tab) must match the outlet name, only then will its punch work. Radius = how far from the outlet a punch is allowed (meters).</p>
      <table className="table reportTable"><thead><tr><th>Outlet</th><th>Latitude</th><th>Longitude</th><th>Radius (m)</th><th>Status</th><th></th></tr></thead><tbody>
        {outlets.map(o=>{ const e=outEdit[o.id]||{}; return <tr key={o.id} style={o.active===false?{opacity:.55}:undefined}>
          <td>{o.name}{o.active===false&&<span style={{color:'#c0392b',fontWeight:700}}> · Disabled</span>}</td>
          <td><input style={{width:110}} value={e.latitude??(o.latitude??'')} onChange={ev=>setOutEdit({...outEdit,[o.id]:{...e,latitude:ev.target.value}})}/></td>
          <td><input style={{width:110}} value={e.longitude??(o.longitude??'')} onChange={ev=>setOutEdit({...outEdit,[o.id]:{...e,longitude:ev.target.value}})}/></td>
          <td><input type="number" style={{width:80}} value={e.radius_m??o.radius_m} onChange={ev=>setOutEdit({...outEdit,[o.id]:{...e,radius_m:ev.target.value}})}/></td>
          <td>{o.latitude!==null&&o.longitude!==null?<span style={{color:'#1e8e3e'}}>Location set</span>:<span style={{color:'#c0392b'}}>Location pending</span>}</td>
          <td><button className="btn primary" onClick={()=>setHere(o)}>Set here</button> <button className="btn" onClick={()=>saveOutlet(o)}>Save</button> <button className="btn" onClick={()=>renameOutlet(o)}>Rename</button> <button className="btn" onClick={()=>toggleOutlet(o)}>{o.active===false?'Enable':'Disable'}</button></td>
        </tr>; })}
        {!outlets.length&&<tr><td colSpan="6" className="muted">No outlets.</td></tr>}
      </tbody></table>
      <div className="toolbar" style={{marginTop:12}}><div className="field"><label>Naya outlet</label><input value={newOutlet} onChange={e=>setNewOutlet(e.target.value)} placeholder="Outlet ka naam"/></div><button className="btn" onClick={addOutlet}>Add</button></div>
    </div>}

    {tab==='punches' && <div className="card tableWrap">
      <div className="toolbar" style={{flexWrap:'wrap',alignItems:'flex-end',gap:10}}>
        <div className="field"><label>Search Employee / Outlet</label><input value={punchSearch} onChange={e=>setPunchSearch(e.target.value)} placeholder="name, code or outlet"/></div>
        <div className="field"><label>Punch</label><select value={punchKind} onChange={e=>setPunchKind(e.target.value)}><option value="all">All (In + Out)</option><option value="in">In only</option><option value="out">Out only</option></select></div>
        <div className="field"><label>From</label><input type="date" value={punchFrom} max={punchTo} onChange={e=>setPunchFrom(e.target.value)}/></div>
        <div className="field"><label>Tak</label><input type="date" value={punchTo} min={punchFrom} onChange={e=>setPunchTo(e.target.value)}/></div>
        <button className="btn" onClick={()=>{setPunchFrom(istDate(0));setPunchTo(istDate(0));}}>Aaj</button>
        <button className="btn" onClick={()=>{setPunchFrom(istDate(-1));setPunchTo(istDate(-1));}}>Kal</button>
        <button className="btn" onClick={()=>{setPunchFrom(istDate(-6));setPunchTo(istDate(0));}}>Last 7 days</button>
        <button className="btn" onClick={()=>{setPunchFrom(istDate(0).slice(0,8)+'01');setPunchTo(istDate(0));}}>This month</button>
      </div>
      <table className="table reportTable"><thead><tr><th>Date</th><th>Employee</th><th>Outlet</th><th>Punch</th><th>Time</th><th>Distance from outlet (m)</th><th>Coordinates</th><th>Selfie</th></tr></thead><tbody>
        {punchRows.filter(r=>{ if(punchKind!=='all'&&r.kind!==punchKind)return false; const q=punchSearch.trim().toLowerCase(); return !q||String(r.employee_name||'').toLowerCase().includes(q)||String(r.employee_code||'').toLowerCase().includes(q)||String(r.location||'').toLowerCase().includes(q); }).map(r=><tr key={r.id}><td>{dmy(r.work_date)}</td><td>{r.employee_name}</td><td>{r.location||'-'}</td><td>{r.kind==='in'?'In':'Out'}</td><td>{timeIST(r.punched_at)}</td><td>{r.distance_m!==null?Math.round(r.distance_m):'-'}</td><td>{r.latitude!==null&&r.longitude!==null?<a href={'https://www.google.com/maps?q='+r.latitude+','+r.longitude} target="_blank" rel="noreferrer">{Number(r.latitude).toFixed(5)}, {Number(r.longitude).toFixed(5)}</a>:'-'}</td><td>{r.thumb?<img src={r.thumb} alt="selfie" title="View large photo" onClick={()=>showPhoto(r)} style={{width:44,height:44,objectFit:'cover',borderRadius:8,cursor:'pointer',border:'1px solid var(--line)',display:'block'}}/>:(r.has_selfie?<button className="btn" onClick={()=>showPhoto(r)}>View</button>:'-')}</td></tr>)}
        {!punchRows.length&&<tr><td colSpan="8" className="muted">No outlet punches in this period.</td></tr>}
      </tbody></table>
      {photo&&<div style={{position:'fixed',inset:0,background:'rgba(0,0,0,.7)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:9999}} onClick={()=>setPhoto(null)}>
        <div className="card" style={{maxWidth:380}} onClick={e=>e.stopPropagation()}><div style={{fontWeight:700,marginBottom:8}}>{photo.name}</div>{photo.src?<img src={photo.src} alt="selfie" style={{width:'100%',borderRadius:8}}/>:<div className="muted">Photo not found.</div>}<div className="actions" style={{marginTop:10}}><button className="btn" onClick={()=>setPhoto(null)}>Close</button></div></div>
      </div>}
    </div>}

    {tab==='employees' && <>
      <div className="card toolbar" style={{display:'flex',gap:12,alignItems:'flex-end',flexWrap:'wrap'}}>
        <div className="field" style={{flex:1,minWidth:200}}><label>Search Employee</label><input value={empSearch} onChange={e=>setEmpSearch(e.target.value)} placeholder="name, code or department"/></div>
        <button className="btn" onClick={()=>setShowExtra(v=>!v)} title="HRA, Other aur OT/Hr columns dikhayein ya chhupayein">{showExtra?'Hide':'Show'} HRA / Other / OT</button>
        <button className="btn primary" onClick={()=>{setError('');setNotice('');setUserPick('');setForm(emptyEmployee);setShowAdd(true);}}>+ Add Employee</button>
      </div>
      {showAdd && <div className="modal"><div className="modalbox" style={{maxWidth:760}}>
        <form onSubmit={saveEmployee}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12}}><h3 style={{margin:0}}>Add Employee</h3><button type="button" className="btn" onClick={()=>setShowAdd(false)}>Close</button></div>
          {error && <div className="error">{error}</div>}
          <div className="field" style={{marginTop:12}}><label>Fill from User Master (optional)</label>
            <select value={userPick} onChange={e=>pickUserForAdd(e.target.value)}><option value="">-- Select user --</option>{users.map(u=><option key={u.id} value={u.id}>{userLabel(u)}</option>)}</select>
            <div className="muted" style={{fontSize:12,marginTop:4}}>On selecting a user, Code, Name, Mobile and Department are filled automatically; you can edit them later.</div></div>
          <div className="formgrid" style={{marginTop:12}}>
            {[['employee_code','Employee Code',true],['name','Name',true],['photo_url','Photo URL',false],['department','Department',false],['designation','Designation',false],['location','Location',false],['mobile','Mobile',false],['joining_date','Joining Date',false,'date'],['machine_user_id','Punch Machine User ID',false],['basic_salary','Basic Salary',false,'number'],['hra','HRA',false,'number'],['other_allowance','Other Allowance',false,'number'],['overtime_rate','Overtime Rate / Hr',false,'number']].map(([k,l,req,type])=><div className="field" key={k}><label>{l}</label>{(k==='department'||k==='location')?dropdown(k,form[k],e=>setForm({...form,[k]:e.target.value})):<input type={type||'text'} value={form[k]} required={req} onChange={e=>setForm({...form,[k]:e.target.value})}/>}{k==='department'&&<small className="muted">Add new departments in the Dept Timing tab.</small>}{k==='location'&&<small className="muted">Select the outlet for punching (from the Outlets tab).</small>}</div>)}
          </div>
          <div className="actions" style={{marginTop:16,display:'flex',gap:8}}><button className="btn primary" disabled={busy}>{busy?'Saving…':'Add Employee'}</button><button type="button" className="btn" onClick={()=>setShowAdd(false)}>Cancel</button></div>
        </form>
      </div></div>}
      {fromUser && <div className="modal"><div className="modalbox" style={{maxWidth:520}}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12}}><h3 style={{margin:0}}>Set User: {fromUser.name}</h3><button className="btn" onClick={()=>{setFromUser(null);setUserPick('');}}>Close</button></div>
        {error && <div className="error">{error}</div>}
        <div className="field" style={{marginTop:12}}><label>Select user</label>
          <select value={userPick} onChange={e=>setUserPick(e.target.value)}><option value="">-- Select user --</option>{users.map(u=><option key={u.id} value={u.id}>{userLabel(u)}</option>)}</select></div>
        {findUser(userPick) && <div className="muted" style={{marginTop:10}}>Update hoga → Name: <strong>{findUser(userPick).full_name||findUser(userPick).salesman_name||findUser(userPick).username}</strong>, Mobile: <strong>{findUser(userPick).mobile||'-'}</strong>, Department: <strong>{findUser(userPick).department||'-'}</strong>. Salary, code and other details will remain the same.</div>}
        <div className="actions" style={{marginTop:16,display:'flex',gap:8}}><button className="btn primary" disabled={busy||!userPick} onClick={applyUserToEmployee}>{busy?'Updating…':'Update'}</button><button className="btn" onClick={()=>{setFromUser(null);setUserPick('');}}>Cancel</button></div>
      </div></div>}
      <style>{`.empTable{min-width:0}.empTable th,.empTable td{padding:6px 8px;font-size:12px}.empTable .btn{padding:4px 9px;font-size:12px}.empTable .fillIn{width:100px;padding:4px 6px;font-size:12px;border:1px dashed #b7791f;border-radius:6px;background:var(--input-bg);color:var(--ink)}.empTable select{padding:4px;font-size:12px}.stBtn{border:0;border-radius:999px;padding:3px 12px;font-size:11.5px;font-weight:700;cursor:pointer;color:#fff}.stBtn.on{background:#1e8e3e}.stBtn.off{background:#c0392b}.stBtn:disabled{opacity:.6;cursor:default}.iconBtn{padding:5px 7px!important;line-height:0;display:inline-flex;align-items:center}`}</style>
      <div className="card tableWrap" style={{marginTop:12}}><table className="table reportTable empTable"><thead><tr><th>Name</th><th>Department</th><th>Designation</th><th>Location</th><th>Mobile</th><th>Machine ID</th><th>Basic</th>{showExtra&&<><th>HRA</th><th>Other</th><th>OT/Hr</th></>}<th>Status</th><th>Profile</th><th></th></tr></thead><tbody>
        {[...employees].filter(e=>{const q=empSearch.trim().toLowerCase();return !q||[e.name,e.employee_code,e.department,e.location].some(v=>String(v||'').toLowerCase().includes(q));}).sort((a,b)=>(a.active===false?1:0)-(b.active===false?1:0)).map(e=>
          <tr key={e.id}><td><div style={{display:'flex',alignItems:'center',gap:8}}>{e.photo_url?<img src={e.photo_url} alt="" style={{width:28,height:28,borderRadius:'50%',objectFit:'cover',border:'1px solid var(--line)',flexShrink:0}}/>:<span style={{width:28,height:28,borderRadius:'50%',background:'var(--th-bg)',color:'var(--muted)',display:'grid',placeItems:'center',fontSize:12,fontWeight:700,flexShrink:0}}>{String(e.name||'?').trim().charAt(0).toUpperCase()}</span>}<a href="#" title="View / edit profile" style={{fontWeight:600,textDecoration:'underline'}} onClick={ev=>{ev.preventDefault();setError('');setNotice('');startEdit(e);}}>{e.name}</a></div></td><td>{isBlank(e.department)?fillCell(e,'department'):e.department}</td><td>{isBlank(e.designation)?fillCell(e,'designation'):e.designation}</td><td>{isBlank(e.location)?fillCell(e,'location'):e.location}</td><td>{isBlank(e.mobile)?fillCell(e,'mobile','tel'):e.mobile}</td><td>{isBlank(e.machine_user_id)?fillCell(e,'machine_user_id'):e.machine_user_id}</td><td>{num(e.basic_salary)>0?num(e.basic_salary).toFixed(2):fillCell(e,'basic_salary','number')}</td>{showExtra&&<><td>{num(e.hra).toFixed(2)}</td><td>{num(e.other_allowance).toFixed(2)}</td><td>{num(e.overtime_rate).toFixed(2)}</td></>}<td><button className={'stBtn '+(e.active===false?'off':'on')} disabled={busy} title={e.active===false?'Click to Enable':'Click to Disable'} onClick={()=>toggleActive(e)}>{e.active===false?'Disabled':'Active'}</button></td><td>{e.user_id||e.profile_full_name||e.profile_email?(()=>{const miss=['profile_full_name','profile_email','profile_gender','profile_dob','profile_address'].filter(k=>!String(e[k]||'').trim()).length;return <a href="#" title="View profile" style={{fontWeight:600,color:miss?'#b7791f':'#1e8e3e'}} onClick={ev=>{ev.preventDefault();setProfileView(e);}}>{miss?'Incomplete':'Complete'}</a>;})():<span className="muted" title="No login created">NA</span>}</td><td style={{whiteSpace:'nowrap'}}><IconBtn icon="key" title={e.user_id?'Password badlein':'Create Login'} onClick={()=>makeLogin(e)}/></td></tr>)}
        {!employees.length&&<tr><td colSpan={showExtra?13:10} className="muted">No employees found.</td></tr>}
      </tbody></table></div>
      {editId!==null && (()=>{ const x=employees.find(z=>z.id===editId); if(!x) return null;
        const set=(k,v)=>setEdit({...edit,[k]:v});
        const fields=[['name','Name'],['department','Department'],['designation','Designation'],['location','Location'],['mobile','Mobile'],['machine_user_id','Punch Machine User ID'],['basic_salary','Basic Salary','number'],['hra','HRA','number'],['other_allowance','Other Allowance','number'],['overtime_rate','Overtime Rate / Hr','number']];
        return <div className="modal"><div className="modalbox" style={{maxWidth:760}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12}}><div><h3 style={{margin:0}}>{x.name} · Profile</h3><div className="muted">{x.employee_code}</div></div><button type="button" className="btn" onClick={()=>setEditId(null)}>Close</button></div>
          <div className="tabs" style={{margin:'12px 0 0'}}><button type="button" className={'btn'+(editTab==='details'?' primary':'')} onClick={()=>{setEditTab('details');setError('');}}>Details</button><button type="button" className={'btn'+(editTab==='profile'?' primary':'')} onClick={()=>{setEditTab('profile');setError('');}}>Profile {(()=>{ const miss=Object.values(profForm).filter(v=>!String(v||'').trim()).length; return <span style={{fontSize:11,fontWeight:700,color:editTab==='profile'?'#fff':(miss?'#b7791f':'#1e8e3e')}}>{miss?'· Incomplete':'· Complete'}</span>; })()}</button></div>
          {error && <div className="error" style={{marginTop:10}}>{error}</div>}
          {editTab==='profile' ? <>
            {!(x.user_id||x.profile_full_name||x.profile_email||x.profile_mobile) && <div className="muted" style={{marginTop:10}}>Login is not created yet. The profile is saved in the employee record and will show once a login is created.</div>}
            <div style={{display:'flex',alignItems:'center',gap:14,marginTop:12}}>
              {x.photo_url?<img src={x.photo_url} alt="Employee" style={{width:84,height:84,borderRadius:'50%',objectFit:'cover',border:'2px solid var(--line)'}}/>:<div style={{width:84,height:84,borderRadius:'50%',border:'2px dashed var(--line)',display:'grid',placeItems:'center',fontSize:12,color:'var(--muted)'}}>No photo</div>}
              <div style={{display:'flex',flexDirection:'column',gap:6}}>
                <label className="btn" style={{cursor:busy?'default':'pointer',opacity:busy?.6:1}}>{x.photo_url?'Change Photo':'Upload Photo'}<input type="file" accept="image/*" hidden disabled={busy} onChange={pickPhoto}/></label>
                {x.photo_url&&<button type="button" className="btn" disabled={busy} onClick={()=>savePhoto('')}>Remove</button>}
              </div>
            </div>
            <div className="formgrid" style={{marginTop:12}}>
              {[['full_name','Full Name'],['mobile','Mobile'],['email','Email','email'],['gender','Gender','select'],['date_of_birth','Date of Birth','date'],['address','Address']].map(([k,l,type])=><div className="field" key={k} style={k==='address'?{gridColumn:'1 / -1'}:undefined}><label>{l}{!String(profForm[k]||'').trim()&&<span style={{color:'#b7791f',fontWeight:700}}> · Missing</span>}</label>{k==='gender'?<select value={profForm[k]||''} onChange={ev=>setProfForm({...profForm,[k]:ev.target.value})}><option value="">-- Select --</option><option value="Male">Male</option><option value="Female">Female</option><option value="Other">Other</option></select>:k==='address'?<textarea rows={2} value={profForm[k]||''} onChange={ev=>setProfForm({...profForm,[k]:ev.target.value})}/>:<input type={type||'text'} value={profForm[k]||''} onChange={ev=>setProfForm({...profForm,[k]:ev.target.value})}/>}</div>)}
            </div>
            <div className="actions" style={{marginTop:16,display:'flex',gap:8}}><button className="btn primary" disabled={busy} onClick={saveProfile}>{busy?'Saving…':'Save Profile'}</button><button className="btn" onClick={()=>setEditId(null)}>Close</button></div>
          </> : <>
          <div className="formgrid" style={{marginTop:12}}>
            {fields.map(([k,l,type])=><div className="field" key={k}><label>{l}</label>{(k==='department'||k==='location')?dropdown(k,edit[k],ev=>set(k,ev.target.value)):<input type={type||'text'} min={type==='number'?0:undefined} step={type==='number'?'any':undefined} value={edit[k]??''} onChange={ev=>set(k,ev.target.value)}/>}</div>)}
            <div className="field"><label>Status</label><select value={edit.active?'1':'0'} onChange={ev=>set('active',ev.target.value==='1')}><option value="1">Active</option><option value="0">Disabled</option></select></div>
          </div>
          <div className="actions" style={{marginTop:16,display:'flex',gap:8,flexWrap:'wrap'}}><button className="btn primary" disabled={busy} onClick={saveEdit}>{busy?'Saving…':'Save'}</button><button className="btn" onClick={()=>setEditId(null)}>Cancel</button>{(()=>{ const lu=findUser(x.user_id)||users.find(u=>String(u.username||'').trim().toLowerCase()===String(x.employee_code||'').trim().toLowerCase()); const linked=!!(x.user_id||lu);
            return linked
              ? <span style={{display:'inline-flex',alignItems:'center',gap:8,padding:'0 4px'}}><span style={{color:'#1e8e3e',fontWeight:700,fontSize:13}}>✓ User set{lu?': '+(lu.username||lu.full_name):''}</span><a href="#" style={{fontSize:12}} onClick={ev=>{ev.preventDefault();setEditId(null);setError('');setNotice('');setUserPick('');setFromUser(x);}}>Change</a></span>
              : <button className="btn" title="Fill name, mobile and department from User Master" onClick={()=>{setEditId(null);setError('');setNotice('');setUserPick('');setFromUser(x);}}>Set User</button>; })()}<button className="btn" style={{marginLeft:'auto'}} onClick={()=>{setEditId(null);openEmpPopup(x);}}>Attendance / Salary / Ledger</button></div>
          </>}
        </div></div>; })()}
      {profileView&&<div style={{position:'fixed',inset:0,background:'rgba(0,0,0,.6)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:9999}} onClick={()=>setProfileView(null)}>
        <div className="card" style={{maxWidth:440,width:'92%'}} onClick={ev=>ev.stopPropagation()}>
          <div style={{fontWeight:800,fontSize:18}}>{profileView.name}</div>
          <div className="muted" style={{marginBottom:10}}>{profileView.employee_code} {profileView.department?'• '+profileView.department:''} {profileView.location?'• '+profileView.location:''}</div>
          {[['Full Name',profileView.profile_full_name],['Mobile',profileView.profile_mobile||profileView.mobile],['Email',profileView.profile_email],['Gender',profileView.profile_gender],['Date of Birth',profileView.profile_dob?String(profileView.profile_dob).slice(0,10):''],['Address',profileView.profile_address]].map(([l,v])=><div key={l} style={{display:'flex',justifyContent:'space-between',gap:12,padding:'9px 0',borderBottom:'1px solid var(--line)'}}><span className="muted">{l}</span><span style={{fontWeight:600,textAlign:'right',color:String(v||'').trim()?'inherit':'#b7791f'}}>{String(v||'').trim()||'Missing'}</span></div>)}
          <div style={{marginTop:12}}><button className="btn" onClick={()=>setProfileView(null)}>Close</button></div>
        </div>
      </div>}
    </>}

    {tab==='dashboard' && <HRDashboard />}
    {tab==='attendance' && <>
      <div className="card" style={{marginBottom:16}}>
        <h3>Import Attendance (Smart Office report)</h3>
        <p className="muted">From Smart Office, export the <strong>Monthly Detailed Report (.xls)</strong> and upload it here. Employee Code is matched with the Punch Machine User ID. Importing again updates that day's old data; it does not create duplicates.</p>
        <div className="toolbar" style={{flexWrap:'wrap',gap:12}}>
          <div className="field"><label>Report file</label><input type="file" accept=".xls,.xlsx" onChange={pickFile}/></div>
          <div className="field"><label>Location (machine location)</label><input list="hrLocations" value={importLoc} onChange={e=>setImportLoc(e.target.value)} placeholder="jaise Showroom 1"/><datalist id="hrLocations">{locations.map(l=><option key={l} value={l}/>)}</datalist></div>
          <label style={{display:'flex',gap:6,alignItems:'center'}}><input type="checkbox" checked={createMissing} onChange={e=>setCreateMissing(e.target.checked)}/> Create new employees</label>
        </div>
        {parsed && <div style={{marginTop:12}}>
          <div><strong>{fileName}</strong> — {parsed.period}</div>
          <div className="muted">{parsed.employees.length} employees, {parsed.employees.filter(e=>e.rows.some(r=>r.status==='Present')).length} with attendance, total {parsed.presentDays} present days. Employees with no present days will be skipped.</div>
          <div className="actions" style={{marginTop:10}}><button className="btn primary" disabled={busy} onClick={runImport}>{busy?'Importing…':'Import'}</button></div>
        </div>}
      </div>
      <div className="card tableWrap"><div className="toolbar"><div className="field"><label>Month</label><input type="month" value={month} onChange={e=>{setMonth(e.target.value); if(attDay&&attDay.slice(0,7)!==e.target.value)setAttDay('');}}/></div><div className="field"><label>Day (blank = full month)</label><input type="date" value={attDay} onChange={e=>{setAttDay(e.target.value); if(e.target.value)setMonth(e.target.value.slice(0,7));}}/></div><button className="btn" style={{alignSelf:'flex-end'}} disabled={refreshing||recalcBusy} onClick={refresh}>{refreshing?'Refreshing…':'Refresh'}</button><button className="btn" style={{alignSelf:'flex-end'}} disabled={refreshing||recalcBusy} onClick={recalc} title="Recalculates this month's late / OT / half day as per department timing">{recalcBusy?'Calculating late…':'Recalculate Late'}</button><div className="field"><label>Search Employee</label><input value={attSearch} onChange={e=>setAttSearch(e.target.value)} placeholder="name or code"/></div><div className="field"><label>Department</label><select value={attDept} onChange={e=>setAttDept(e.target.value)}><option value="">All departments</option>{attDeptOptions.map(d=><option key={d} value={d}>{d===NONE?'(No department)':d}</option>)}</select></div><div className="field"><label>Location</label><select value={attLoc} onChange={e=>setAttLoc(e.target.value)}><option value="">All locations</option>{attLocOptions.map(d=><option key={d} value={d}>{d===NONE?'(No location)':d}</option>)}</select></div>{attMsg&&<span className="muted" style={{alignSelf:'flex-end',paddingBottom:10,fontSize:12}}>{attMsg}</span>}</div>
        <div style={{display:'flex',gap:8,margin:'4px 0 10px'}}>
          <button className={'btn'+(attTab==='present'?' primary':'')} onClick={()=>setAttTab('present')}>Present ({presentShown.length})</button>
          <button className={'btn'+(attTab==='absent'?' primary':'')} onClick={()=>setAttTab('absent')} disabled={!attDay} title={attDay?'':'Select a day to see absent employees'}>Absent ({absentShown.length})</button>
          <button className="btn" style={{marginLeft:'auto'}} onClick={()=>setAttHideDL(v=>!v)} title="Department aur Location columns dikhayein ya chhupayein">{attHideDL?'Show':'Hide'} Department / Location</button>
        </div>
        <div className="muted" style={{marginBottom:8}}>Clicking a name disables that employee (they will no longer show as absent on the dashboard). Re-enable from the Employees tab.</div>
        {attTab==='present'
        ? <table className="table reportTable"><thead><tr><th>Date</th><th>Employee</th>{!attHideDL&&<><th>Department</th><th>Location</th></>}<th>First In</th><th>Last Out</th><th>Status</th><th>Late</th><th>Early Out</th><th>Hours</th><th>OT</th></tr></thead><tbody>
          {presentShown.map(x=>{ const ee=empById(x.employee_id); return <tr key={x.id} style={rowTint(x)}><td>{dmy(x.work_date)}</td><td><div style={{display:'flex',alignItems:'center',gap:8}}>{avatar(ee.photo_url,x.employee_name)}<a href="#" title="Click: Disable employee" style={{fontWeight:600,textDecoration:'underline'}} onClick={ev=>{ev.preventDefault();attNameClick(x.employee_id,x.employee_name);}}>{x.employee_name}</a></div></td>{!attHideDL&&<><td>{ee.department||'-'}</td><td>{ee.location||'-'}</td></>}<td style={inTone(x)}>{punchCells(x,timeIST).inCell}</td><td>{punchCells(x,timeIST).outCell}</td><td style={inTone(x)}>{x.status}</td><td style={Number(x.late_minutes)>0?{color:'#c0392b',fontWeight:600}:undefined}>{lateText(x.late_minutes)}</td><td style={Number(x.early_minutes)>0?{color:'#b7791f',fontWeight:600}:undefined}>{lateText(x.early_minutes)}</td><td>{hm(x.work_hours)}</td><td>{hm(x.overtime_hours)}</td></tr>; })}
          {!presentShown.length&&<tr><td colSpan={attHideDL?9:11} className="muted">No attendance records.</td></tr>}
        </tbody></table>
        : <table className="table reportTable"><thead><tr><th>Date</th><th>Code</th><th>Employee</th>{!attHideDL&&<><th>Department</th><th>Location</th></>}<th>Status</th></tr></thead><tbody>
          {absentShown.map(e=><tr key={e.id} style={{background:'rgba(192,57,43,.10)'}}><td>{dmy(attDay)}</td><td>{e.employee_code}</td><td><div style={{display:'flex',alignItems:'center',gap:8}}>{avatar(e.photo_url,e.name)}<a href="#" title="Click: Disable employee" style={{fontWeight:600,textDecoration:'underline'}} onClick={ev=>{ev.preventDefault();attNameClick(e.id,e.name);}}>{e.name}</a></div></td>{!attHideDL&&<><td>{e.department||'-'}</td><td>{e.location||'-'}</td></>}<td style={{color:'#c0392b',fontWeight:700}}>Absent</td></tr>)}
          {!absentShown.length&&<tr><td colSpan={attHideDL?4:6} className="muted">No absentees.</td></tr>}
        </tbody></table>}
      </div>
    </>}

    {tab==='offs' && <HROffHoliday/>}
    {tab==='timing' && <div className="card tableWrap">
      <h3>Department</h3>
      <p className="muted">Set the duty start, grace, office hours and OT rule for each department. <strong>Late = pehla punch − (duty start + grace)</strong>; late punches are counted day-wise (Attendance aur Salary me "Late Days"). <strong>Office End = duty start + office hours</strong>; extra time after Office End counts <strong>tabhi OT</strong> as OT only when it is at least the "OT Start After" minutes (e.g. if 30, no OT for less than 30 min extra). If Office Hours is 0, OT comes only from the punch machine file. <strong>Half Day / Full Day Min (hr)</strong>: day hours (first punch to last punch) <strong>below Half Day Min = Absent</strong>, <strong>below Full Day Min = Half Day (0.5 day)</strong>, otherwise Full Day. If both are 0 this rule is off. Saving recalculates the old attendance.</p>
      <table className="table reportTable"><thead><tr><th>Department</th><th>Duty Start</th><th>Grace (min)</th><th>Office Hours</th><th>OT Start After (min)</th><th>Office End</th><th>Half Day Min (hr)</th><th>Full Day Min (hr)</th><th></th></tr></thead><tbody>
        {timings.map(t=>{ const e=timeEdit[t.department]||{}; const st=e.start_time ?? t.start_time ?? ''; const oh=num(e.office_hours ?? t.office_hours ?? 0);
          const endText=(()=>{ if(!/^\d{1,2}:\d{2}$/.test(st)||!(oh>0)) return '-'; const [h,m]=st.split(':').map(Number); const tot=Math.round(h*60+m+oh*60); const hh=Math.floor(tot/60)%24, mm=tot%60; return String(hh).padStart(2,'0')+':'+String(mm).padStart(2,'0'); })();
          return <tr key={t.department}><td>{t.department}</td>
          <td><input type="time" value={st} onChange={ev=>setTimeEdit({...timeEdit,[t.department]:{...e,start_time:ev.target.value}})}/></td>
          <td><input type="number" min="0" style={{width:80}} value={e.grace_minutes ?? t.grace_minutes ?? 0} onChange={ev=>setTimeEdit({...timeEdit,[t.department]:{...e,grace_minutes:ev.target.value}})}/></td>
          <td><input type="number" min="0" max="24" step="0.25" style={{width:80}} value={e.office_hours ?? t.office_hours ?? 0} onChange={ev=>setTimeEdit({...timeEdit,[t.department]:{...e,office_hours:ev.target.value}})}/></td>
          <td><input type="number" min="0" style={{width:90}} value={e.ot_start_after ?? t.ot_start_after ?? 0} onChange={ev=>setTimeEdit({...timeEdit,[t.department]:{...e,ot_start_after:ev.target.value}})}/></td>
          <td>{endText}</td>
          <td><input type="number" min="0" max="24" step="0.25" style={{width:80}} value={e.half_day_min ?? t.half_day_min ?? 0} onChange={ev=>setTimeEdit({...timeEdit,[t.department]:{...e,half_day_min:ev.target.value}})}/></td>
          <td><input type="number" min="0" max="24" step="0.25" style={{width:80}} value={e.full_day_min ?? t.full_day_min ?? 0} onChange={ev=>setTimeEdit({...timeEdit,[t.department]:{...e,full_day_min:ev.target.value}})}/></td>
          <td style={{whiteSpace:'nowrap'}}><button className="btn primary" disabled={busy} onClick={()=>saveTiming(t.department)}>Save</button> <button className="btn" disabled={busy} onClick={()=>renameDept(t.department)}>Rename</button> <button className="btn" disabled={busy} onClick={()=>deleteDept(t.department)}>Delete</button></td></tr>; })}
        {!timings.length&&<tr><td colSpan="9" className="muted">No departments yet. Fill Department in Employees or add a new department below.</td></tr>}
      </tbody></table>
      <div className="toolbar" style={{marginTop:12}}><div className="field"><label>Naya department</label><input value={newDept} onChange={e=>setNewDept(e.target.value)} placeholder="jaise Sales"/></div><button className="btn" onClick={addDept}>Jodein</button></div>
    </div>}

    {tab==='salary' && <>
      <div className="card tableWrap"><div className="toolbar"><div className="field"><label>Salary Month</label><input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></div><div className="field"><label>Search Employee</label><input value={salSearch} onChange={e=>setSalSearch(e.target.value)} placeholder="name or code"/></div><button className="btn primary" onClick={processSalary} disabled={busy}>{busy?'Processing…':'Process Salary'}</button><button className="btn" style={{alignSelf:'flex-end'}} onClick={exportSalary} disabled={!salaries.length} title="Download the salary list shown on screen as Excel">Export Excel</button><button className={'btn'+(salShowMore?' primary':'')} style={{alignSelf:'flex-end'}} onClick={()=>setSalShowMore(v=>!v)} title="Show or hide Allowances, Paid and Balance columns">{salShowMore?'Hide Allowances / Paid / Balance':'Show Allowances / Paid / Balance'}</button></div>
        <p className="muted" style={{margin:'6px 0'}}>After Process Salary, open an employee's <strong>Slip</strong> . In the Slip you can fill Extra Sundays/Nights, Holiday, Advance and PL Loan. Per-day = Salary ÷ {MONTH_DAYS}. Weekly off + holidays are paid; working on an off day is added to Extra; and {PAID_LEAVES} paid leave is adjusted from absent days.</p>
        {(()=>{ const base=salBase(); const cnt=(k)=>base.filter(x=>salStatusOf(x)===k).length; return <div style={{display:'flex',gap:8,flexWrap:'wrap',margin:'8px 0 6px'}}>
          <button className={'btn'+(salStatus===''?' primary':'')} onClick={()=>setSalStatus('')}>All ({base.length})</button>
          <button className={'btn'+(salStatus==='Unpaid'?' primary':'')} onClick={()=>setSalStatus('Unpaid')}>Unpaid ({cnt('Unpaid')})</button>
          <button className={'btn'+(salStatus==='Issued'?' primary':'')} onClick={()=>setSalStatus('Issued')}>Issued ({cnt('Issued')})</button>
          <button className={'btn'+(salStatus==='Paid'?' primary':'')} onClick={()=>setSalStatus('Paid')}>Paid ({cnt('Paid')})</button>
        </div>; })()}
        <table className="table reportTable"><thead><tr><th>Employee</th><th>Present</th><th>Late Days</th><th>OT Hrs</th><th>Basic Earned</th>{salShowMore&&<th>Allowances</th>}<th>Extra</th><th>Deductions</th><th>Net Salary</th>{salShowMore&&<><th>Paid</th><th>Balance</th></>}<th>Release Date</th><th>Status</th><th></th></tr></thead><tbody>
          {salShown().map(x=>{ const c=salCtx(x.employee_id,x.salary_month||month); const m=slipMath(x,{present:x.present_days,extra_days:extraOf(x,c),holiday_days:x.holiday_days,late_cut:lateCutOf(x),advance:x.advance,pl_loan:x.pl_loan,...c}); return <tr key={x.id}><td><a href="#" title="View attendance" style={{fontWeight:600,textDecoration:'underline'}} onClick={ev=>{ev.preventDefault();openAttendance(x);}}>{x.employee_name}</a></td><td>{x.present_days}</td><td>{x.late_days||'-'}</td><td>{x.overtime_hours}</td><td>{m.basicAmt.toFixed(2)}</td>{salShowMore&&<td>{Number(x.allowances||0).toFixed(2)}</td>}<td>{(m.extraAmt+m.otAmt).toFixed(2)}</td><td>{(m.holAmt+m.lateAmt+num(x.advance)+num(x.pl_loan)).toFixed(2)}</td><td><strong>{m.net.toFixed(2)}</strong></td>{(()=>{ const net=m.net,paid=num(x.paid_amount),bal=Math.max(0,net-paid),inproc=num(x.in_process_amount); const st=paid>0&&bal<=0.5?['Paid','#1e8e3e']:paid>0?['Partial','#d17b08']:inproc>0?['Voucher Created','#3f7edb']:(String(x.paid_on||'').slice(0,10)?['Issued','#6f42c1']:['Unpaid','#c0392b']); const modes=String(x.paid_modes||'').split(', ').filter(Boolean).map(mm=>mm==='cash'?'Cash':mm==='upi'?'UPI':mm==='cheque'?'Cheque':'Bank').join(' + '); return <>{salShowMore&&<><td>{paid>0?money(paid):'-'}{modes&&<div className="muted" style={{fontSize:11}}>{modes}{x.last_paid_at?' · '+dmy(x.last_paid_at):''}</div>}</td><td style={bal>0.5?{color:'#c0392b',fontWeight:600}:undefined}>{bal>0.5?money(bal):'-'}</td></>}<td>{dmy(x.paid_on)||'-'}</td><td><span style={{color:st[1],fontWeight:700}}>{st[0]}</span></td></>; })()}<td><button className="btn" onClick={()=>openSlipPopup(x)}>Slip</button></td></tr>; })}
          {!salaries.length&&<tr><td colSpan="14" className="muted">This month's salary has not been processed yet. "Process Salary" dabayein.</td></tr>}
          {!!salaries.length&&!salShown().length&&<tr><td colSpan="14" className="muted">{salStatus?salStatus+' status has no employees.':'No employees found.'}</td></tr>}
        </tbody></table></div>
      {slip && !attView && <div className="modal"><div className="modalbox" style={{maxWidth:720}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12}}><div><h2 style={{margin:0}}>Salary Slip</h2><div className="muted">{slip.employee_code} · {slip.department||'-'} · {slip.location||'-'}</div></div><button className="btn" onClick={()=>setSlip(null)}>Close</button></div>
          {renderSlip()}
        </div></div>}
    </>}
      {attView && (()=>{ const rows=attView.rows; const days=rows.reduce((a,r)=>a+(r.status==='Present'?1:r.status==='Half Day'?0.5:0),0); const halfDays=rows.filter(r=>r.status==='Half Day').length; const absDays=rows.filter(r=>r.status==='Absent').length; const lateDays=rows.filter(r=>Number(r.late_minutes)>0).length; const hrs=rows.reduce((a,r)=>a+num(r.work_hours),0); const ot=rows.reduce((a,r)=>a+num(r.overtime_hours),0);
        const dow=(d)=>{ const t=new Date(dateText(d)+'T00:00:00'); return isNaN(t)?'':t.toLocaleDateString('en-IN',{weekday:'short'}); };
        const attEmp=employees.find(z=>String(z.id)===String(attView.employee_id))||{};
        const SUN_BG='rgba(142,68,173,.18)', HOL_BG='rgba(230,126,34,.22)';
        const lostSet=lostWeeklyOffs(attEmp,attView.month,new Set(rows.filter(r=>r.status==='Present'||r.status==='Half Day').map(r=>dateText(r.work_date))),offSet,{today:istDate(0),joinDate:dateText(attEmp.joining_date)});
        const dayInfo=(d)=>{ const k=dateText(d); if(lostSet.has(k)) return null; const info=offInfo(attEmp,k,offSet); if(info.startsWith('Holiday')) return {kind:'hol',label:info,bg:HOL_BG,color:'#e67e22'}; const isSun=new Date(k+'T00:00:00Z').getUTCDay()===0; if(isSun||info) return {kind:'off',label:isSun?'Sunday':info,bg:SUN_BG,color:'#b07cc6'}; return null; };
        const byDate={}; rows.forEach(r=>{ byDate[dateText(r.work_date)]=r; });
        const mp=String(attView.month||'').split('-'); const yy=Number(mp[0]), mm=Number(mp[1]);
        const dim=(yy&&mm)?new Date(yy,mm,0).getDate():0;
        const shown=[]; for(let i=1;i<=dim;i++){ const k=mp[0]+'-'+String(mm).padStart(2,'0')+'-'+String(i).padStart(2,'0'); if(byDate[k]) shown.push({row:byDate[k],key:k}); else if(dayInfo(k)) shown.push({row:null,key:k}); else if(k<=istDate(0) && (!dateText(attEmp.joining_date)||k>=dateText(attEmp.joining_date))) shown.push({row:null,key:k,absent:true,lost:lostSet.has(k)}); }
        rows.forEach(r=>{ const k=dateText(r.work_date); if(!shown.some(z=>z.key===k)) shown.push({row:r,key:k}); });
        shown.sort((a,b)=>a.key<b.key?-1:1);
        const pdfAtt=()=>{
          const w=window.open('','_blank','width=900,height=720'); if(!w) return;
          const esc=(v)=>String(v==null?'':v).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
          const pc=(x)=>{ const n=Number(x.punch_count)||0; if(x.single_punch){ const h=Number(new Date(x.first_in).toLocaleString('en-GB',{hour:'numeric',hourCycle:'h23',timeZone:'Asia/Kolkata'})); if(!isNaN(h)&&h>=SINGLE_PUNCH_OUT_FROM_HOUR) return ['No Punch In',timeIST(x.first_in)+' (sirf Out)']; return [timeIST(x.first_in),'1 punch']; } return [timeIST(x.first_in),timeIST(x.last_out)+(n>2?' · '+n+' punches':'')]; };
          const body=shown.map(({row:x,key:k,absent,lost})=>{ const di=dayInfo(k);
            if(!x&&absent) return `<tr class="ab"><td>${dmy(k)}</td><td>${dow(k)}</td><td colspan="6" class="rd">Absent${lost?' (absent around weekly off)':''}</td></tr>`;
            if(!x) return `<tr style="background:${di.bg}"><td>${dmy(k)}</td><td>${dow(k)}</td><td colspan="6"><b>${esc(di.label)}</b></td></tr>`;
            const isAbs=x.status==='Absent'; const [pin,pout]=pc(x);
            const cls=di?'':(isAbs?'ab':(Number(x.late_minutes)>0?'lt':'ok'));
            return `<tr class="${cls}"${di?` style="background:${di.bg}"`:''}><td>${dmy(x.work_date)}</td><td>${dow(x.work_date)}</td><td>${esc(pin)}</td><td>${esc(pout)}</td><td>${esc(x.status)}${di?' ('+esc(di.label)+')':''}</td><td>${x.late_ok?'Late OK':lateText(x.late_minutes)}</td><td>${lateText(x.early_minutes)}</td><td>${hm(x.work_hours)}</td><td>${hm(x.overtime_hours)}</td></tr>`; }).join('');
          const title='Attendance_'+String(attView.name||'').replace(/[^A-Za-z0-9]+/g,'_')+'_'+attView.month;
          w.document.write(`<html><head><title>${esc(title)}</title><style>
            @page{margin:10mm} body{font-family:Arial,Helvetica,sans-serif;padding:10px;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}
            h2{margin:0 0 2px} .m{color:#555;font-size:12px;margin-bottom:6px} .s{font-size:13px;margin:8px 0 10px}
            table{border-collapse:collapse;width:100%;font-size:12px} th,td{border:1px solid #bbb;padding:5px 6px;text-align:left}
            th{background:#0b3361;color:#fff} tr.ab td{background:#f8d7d3} tr.lt td{background:#fbe9e7} tr.ok td{background:#e3f1e5} .rd{color:#c0392b;font-weight:700}
            tr{page-break-inside:avoid}
          </style></head><body>
            <h2>${esc(attView.name)} · Attendance</h2><div class="m">${esc(attView.code)} · ${esc(attView.month)}</div>
            <div class="s">Present: <b>${days}</b> days${halfDays>0?' (Half Day: <b>'+halfDays+'</b>)':''}${absDays>0?' · Absent (short hours): <b>'+absDays+'</b>':''} · Late: <b>${lateDays}</b> days · Work: <b>${hm(hrs)==='-'?'0 min':hm(hrs)}</b> · OT: <b>${hm(ot)==='-'?'0 min':hm(ot)}</b></div>
            <table><thead><tr><th>Date</th><th>Day</th><th>Punch In</th><th>Punch Out</th><th>Status</th><th>Late</th><th>Early Out</th><th>Work Hrs</th><th>OT Hrs</th></tr></thead><tbody>${body}</tbody></table>
            <script>window.onload=()=>window.print()</script></body></html>`);
          w.document.close();
        };
        return <div className="modal"><div className="modalbox" style={{maxWidth:1040,width:'min(1040px,100%)'}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12}}><div><h2 style={{margin:0}}>{attView.name} · {attPop==='salary'?'Salary':attPop==='ledger'?'Salary Ledger':'Attendance'}</h2><div className="muted">{attView.code} · {attView.month}</div></div><div style={{display:'flex',gap:8,alignItems:'center'}}>{attPop==='attendance'&&<button className="btn" title="Save this month's attendance as PDF (choose 'Save as PDF' in the print window)" onClick={pdfAtt}>⬇ PDF</button>}<button className="btn" onClick={()=>{setAttView(null);setSlip(null);setLedger(null);setAttPop('attendance');}}>Close</button></div></div>
          <div className="tabs" style={{margin:'12px 0 4px'}}><button className={'btn'+(attPop==='attendance'?' primary':'')} onClick={()=>setAttPop('attendance')}>Attendance</button><button className={'btn'+(attPop==='salary'?' primary':'')} onClick={showAttSalary}>Salary</button><button className={'btn'+(attPop==='ledger'?' primary':'')} onClick={showAttLedger}>Ledger</button></div>
          {attPop==='ledger' ? renderLedger() : attPop==='salary' ? (slip ? renderSlip() : <div className="muted" style={{padding:'18px 4px'}}>{attView.salaryChecked?'Salary for this month has not been processed yet. Run "Process Salary" in HR > Salary.':'Loading…'}</div>) : <>
          {error && <div className="error" style={{marginTop:10}}>{error}</div>}
          <div className="muted" style={{margin:'10px 0'}}>Present: <strong>{days}</strong> days{halfDays>0&&<> (Half Day: <strong>{halfDays}</strong>)</>}{absDays>0&&<> · Absent (short hours): <strong>{absDays}</strong></>} · Late: <strong>{lateDays}</strong> days · Work: <strong>{hm(hrs)==='-'?'0 min':hm(hrs)}</strong> · OT: <strong>{hm(ot)==='-'?'0 min':hm(ot)}</strong></div>
          <div className="tableWrap" style={{maxHeight:'60vh',overflow:'auto'}}><table className="table reportTable"><thead><tr><th>Date</th><th>Day</th><th>Punch In</th><th>Punch Out</th><th>Status</th><th>Late</th><th>Early Out</th><th>Work Hrs</th><th>OT Hrs</th><th></th></tr></thead><tbody>
            {shown.map(({row:x,key:k,absent,lost})=>{ const di=dayInfo(k);
              if(!x&&absent) return <tr key={k} style={{background:'rgba(192,57,43,.16)'}}><td>{dmy(k)}</td><td style={{color:'#e74c3c',fontWeight:700}}>{dow(k)}</td><td colSpan="7" style={{color:'#e74c3c',fontWeight:700}}>Absent{lost?' (absent around weekly off)':''}</td></tr>;
              if(!x) return <tr key={k} style={{background:di.bg}}><td>{dmy(k)}</td><td style={{color:di.color,fontWeight:700}}>{dow(k)}</td><td colSpan="7" style={{color:di.color,fontWeight:700}}>{di.label}</td></tr>;
              const isAbs=x.status==='Absent'; const tint=di?{background:di.bg}:(isAbs?{background:'rgba(192,57,43,.16)'}:rowTint(x));
              return <tr key={x.id||k} style={tint}><td>{dmy(x.work_date)}</td><td style={di?{color:di.color,fontWeight:700}:undefined}>{dow(x.work_date)}</td><td style={inTone(x)}>{punchCells(x,timeIST).inCell}</td><td>{punchCells(x,timeIST).outCell}</td><td style={isAbs&&!di?{color:'#e74c3c',fontWeight:700}:inTone(x)}>{x.status}{di&&<span style={{color:di.color,fontWeight:600}}> ({di.label})</span>}</td><td style={Number(x.late_minutes)>0?{color:'#c0392b',fontWeight:600}:(x.late_ok?{color:'#1e8e3e',fontWeight:600}:undefined)}>{x.late_ok?'Late OK':lateText(x.late_minutes)}</td><td style={Number(x.early_minutes)>0?{color:'#b7791f',fontWeight:600}:undefined}>{lateText(x.early_minutes)}</td><td>{hm(x.work_hours)}</td><td>{hm(x.overtime_hours)}</td><td style={{whiteSpace:'nowrap',position:'sticky',right:0,background:'var(--card,#fff)',boxShadow:'-6px 0 6px -6px rgba(0,0,0,.18)'}}>{Number(x.late_minutes)>0 && <button className="btn" title="Excuse this late (late mark will be removed)" onClick={()=>lateOk(x,true)}>OK</button>}{x.late_ok && <button className="btn" title="Mark this day as late again" onClick={()=>lateOk(x,false)}>Mark Late Again</button>}</td></tr>; })}
            {!shown.length && <tr><td colSpan="9" className="muted">{attView.loading?'Loading…':'No attendance found for this month.'}</td></tr>}
          </tbody></table></div>
          </>}
        </div></div>; })()}
  </div>;
}
