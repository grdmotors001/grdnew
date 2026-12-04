'use client';
import { useContext, useEffect, useState } from 'react';
import { get, post } from '../lib/api';
import { HRDashboard } from './HRDashboard';
import { HRTabContext } from './hrTabContext';
import { HROffHoliday } from './HROffHoliday';
import { offInfo } from '../lib/offDays';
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
  return { perDay, extraAmt, holAmt, lateAmt, lateCut, plLate, lateNet, otHrs, allow, otAmt, net, absent, absentRaw, plUsed, off, wk: num(f.wk), hol: num(f.hol), working, offWorked, paidDays, basicAmt };
};
const hm = (h) => { const t=Math.round(Number(h||0)*60); if(!(t>0)) return '-'; const hh=Math.floor(t/60), mm=t%60; return hh>0 ? hh+' hrs '+mm+' min' : mm+' min'; };
const istDate = (offsetDays=0) => new Date(Date.now()+19800000+offsetDays*86400000).toISOString().slice(0,10);
const lateText = (m) => { m=Number(m||0); return m>0 ? (m>=60?Math.floor(m/60)+'h ':'')+(m%60)+'m' : '-'; };

const inTone=(x)=>(!x.first_in||x.status==='Absent')?undefined:(Number(x.late_minutes)>0?{color:'#c0392b',fontWeight:700}:{color:'#1e8e3e',fontWeight:700});
const rowTint=(x)=>(!x.first_in||x.status==='Absent')?undefined:{background:Number(x.late_minutes)>0?'rgba(192,57,43,.12)':'rgba(30,142,58,.12)'};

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
  const salCtx=(empId,month)=>{ const e=employees.find(z=>String(z.id)===String(empId))||{}; const [y,m]=String(month||'').split('-').map(Number); if(!y||!m) return {off:0,wk:0,hol:0,offWorked:0,preJoin:0,days:MONTH_DAYS};
    const n=new Date(y,m,0).getDate(); const jd=String(e.joining_date||'').slice(0,10); let off=0,wk=0,hol=0,offWorked=0,preJoin=0;
    const worked={}; attendance.forEach(r=>{ if(String(r.employee_id)!==String(empId)) return; const v=r.status==='Half Day'?0.5:(r.status==='Present'?1:0); if(v) worked[String(r.work_date||'').slice(0,10)]=v; });
    for(let i=1;i<=n;i++){ const k=y+'-'+String(m).padStart(2,'0')+'-'+String(i).padStart(2,'0'); if(/^\d{4}-\d{2}-\d{2}$/.test(jd)&&k<jd){ preJoin++; continue; } const oi=offInfo(e,k,offSet); if(new Date(k+'T00:00:00Z').getUTCDay()===0||oi){ off++; if(String(oi).startsWith('Holiday')) hol++; else wk++; offWorked+=worked[k]||0; } }
    return {off,wk,hol,offWorked,preJoin,days:n}; };
  const lateCutOf=(r)=>(r.late_cut!==null&&r.late_cut!==undefined&&r.late_cut!=='')?num(r.late_cut):lateCutFor(r.late_days);
  const extraOf=(r,c)=>num(r.extra_days)>0?num(r.extra_days):c.offWorked;
  useEffect(()=>{ (async()=>{ try{ const o=await get('/hr/off-settings'); setOffSet({weekly_off:o.weekly_off||[],holidays:o.holidays||[]}); }catch(_){} })(); },[tab]);
  const [photo,setPhoto]=useState(null); // {name,src}
  const [employees,setEmployees]=useState([]);
  const [attendance,setAttendance]=useState([]);
  const [salaries,setSalaries]=useState([]);
  const [timings,setTimings]=useState([]);
  const [month,setMonth]=useState(new Date().toISOString().slice(0,7));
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
  const [slip,setSlip]=useState(null);
  const [ledger,setLedger]=useState(null); // Employees tab: naam par click -> salary ledger {emp,rows,loading}
  const openLedger=async(e)=>{
    setError(''); setLedger({emp:e,rows:[],loading:true});
    try { const r=await get('/hr/salary?month=&employee_id='+e.id); setLedger({emp:e,rows:r.salaries||r.rows||[],loading:false}); }
    catch(err){ setError(err.message||'Ledger load nahi hua.'); setLedger({emp:e,rows:[],loading:false}); }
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
      if(tab==='attendance'||tab==='salary'){ const a=await get('/hr/attendance?month='+month,{noClientCache:true}); setAttendance(a.attendance||[]); }
      if(tab==='salary'){ const s=await get('/hr/salary?month='+month,{noClientCache:true}); setSalaries(s.salaries||[]); }
      if(tab==='outlets'){ const o=await get('/hr/outlets'); setOutlets(o.outlets||[]); setOutEdit({}); }
      if(tab==='punches'){ const r=await get('/hr/punch-log?from='+punchFrom+'&to='+punchTo); setPunchRows(r.rows||[]); }
      if(tab==='timing'){ const t=await get('/hr/department-timings'); setTimings(t.timings||[]); setTimeEdit({}); }
    } catch(err){ setError(err.message); }
  };
  useEffect(()=>{ load(); },[tab,month,punchFrom,punchTo]);

  const saveEmployee=async(e)=>{
    e.preventDefault(); setBusy(true); setError('');
    try { await post('/hr/employees', {...form,user_id:userPick||null,basic_salary:Number(form.basic_salary||0),hra:Number(form.hra||0),other_allowance:Number(form.other_allowance||0),overtime_rate:Number(form.overtime_rate||0)}); setForm(emptyEmployee); setUserPick(''); setShowAdd(false); setNotice('Employee add ho gaya.'); await load(); }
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
  const attNameClick=(empId,name)=>{ const e=employees.find(z=>String(z.id)===String(empId)); if(!e){setError('Employee nahi mila.');return;} toggleActive(e); };
  const dayKey=(d)=>String(d||'').slice(0,10);
  const attActive=attendance.filter(x=>x.employee_active!==false);
  const attPresentRows=attActive.filter(x=>x.status!=='Absent'&&(!attDay||dayKey(x.work_date)===attDay));
  const attAbsentList=attDay?employees.filter(e=>e.active!==false&&!offInfo(e,attDay,offSet)&&!attActive.some(x=>String(x.employee_id)===String(e.id)&&dayKey(x.work_date)===attDay&&x.status!=='Absent')):[];
  const qOk=(n,c)=>{ const q=attSearch.trim().toLowerCase(); return !q||String(n||'').toLowerCase().includes(q)||String(c||'').toLowerCase().includes(q); };
  // Department / Location filter (ek machine/location par 2-3 department ke log hote hain)
  const empById=(id)=>employees.find(z=>String(z.id)===String(id))||{};
  const NONE='__none';
  const dKey=(v)=>String(v||'').trim()||NONE;
  const attDeptOptions=[...new Set(employees.filter(e=>e.active!==false).map(e=>dKey(e.department)))].sort((a,b)=>a===NONE?1:b===NONE?-1:a.localeCompare(b));
  const attLocOptions=[...new Set(employees.filter(e=>e.active!==false).map(e=>dKey(e.location)))].sort((a,b)=>a===NONE?1:b===NONE?-1:a.localeCompare(b));
  const fOk=(dept,loc)=>(!attDept||dKey(dept)===attDept)&&(!attLoc||dKey(loc)===attLoc);
  const presentShown=attPresentRows.filter(x=>{ const e=empById(x.employee_id); return qOk(x.employee_name,x.employee_code)&&fOk(e.department,e.location); });
  const absentShown=attAbsentList.filter(e=>qOk(e.name,e.employee_code)&&fOk(e.department,e.location));
  const toggleActive=async(x)=>{
    const next=x.active===false?true:false;
    if(!next && !window.confirm(`${x.name} ko Disable karein? Dashboard me absent nahi dikhega aur salary process me nahi judega.`)) return;
    setBusy(true); setError('');
    try {
      await post('/hr/employees/update',{id:x.id,name:x.name,department:x.department||'',designation:x.designation||'',location:x.location||'',machine_user_id:x.machine_user_id||'',mobile:x.mobile||'',basic_salary:Number(x.basic_salary||0),hra:Number(x.hra||0),other_allowance:Number(x.other_allowance||0),overtime_rate:Number(x.overtime_rate||0),active:next});
      setNotice(`${x.name} ${next?'Enable':'Disable'} ho gaya.`); await load();
    } catch(err){ setError(err.message); } finally{ setBusy(false); }
  };
  const startEdit=(x)=>{ setEditId(x.id); setEdit({name:x.name||'',department:x.department||'',designation:x.designation||'',location:x.location||'',mobile:x.mobile||'',machine_user_id:x.machine_user_id||'',basic_salary:x.basic_salary||0,hra:x.hra||0,other_allowance:x.other_allowance||0,overtime_rate:x.overtime_rate||0,active:x.active!==false}); };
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
    } catch(err){ setError(err.message||'File padh nahi paye.'); }
  };
  const runImport=async()=>{
    if(!parsed) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const payload=parsed.employees.map(e=>({code:e.code,name:e.name,rows:e.rows.filter(r=>r.status==='Present')}));
      const r=await post('/hr/attendance/import',{location:importLoc.trim(),create_missing:createMissing,employees:payload},{timeoutMs:120000});
      setNotice(`Import ho gaya: ${r.imported_days} present din, ${r.matched} employee match, ${r.created} naye employee bane, ${r.skipped_no_attendance} employee skip (koi present din nahi).`+(r.created?' Naye employees ka Department/Basic Salary Employees tab me bharna na bhulein.':''));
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
    try { await post('/hr/department-timings',{department:dept,start_time,grace_minutes:Number(grace_minutes||0),office_hours:Number(office_hours||0),ot_start_after:Number(ot_start_after||0),half_day_min:Number(half_day_min||0),full_day_min:Number(full_day_min||0)}); setNotice(`${dept}: duty time save ho gaya, late aur OT dobara nikal diya gaya. Salary me naya OT lene ke liye Salary tab me "Process Salary" dobara chalayein.`); await load(); }
    catch(err){ setError(err.message); } finally{ setBusy(false); }
  };
  const renameDept=async(d)=>{
    const n=window.prompt('"'+d+'" ka naya naam:',d); if(n===null) return;
    const name=n.trim(); if(!name||name===d) return;
    setBusy(true); setError(''); setNotice('');
    try{ await post('/hr/department-timings/rename',{old:d,name}); setNotice(d+' → '+name+': naam badal diya (employees me bhi).'); await load(); }
    catch(err){ setError(err.message||'Rename nahi hua.'); } finally{ setBusy(false); }
  };
  const deleteDept=async(d)=>{
    if(!window.confirm('"'+d+'" department delete karein? Iski timing aur weekly off setting hat jayegi. (Jis department me employee hain use delete nahi kar sakte.)')) return;
    setBusy(true); setError(''); setNotice('');
    try{ await post('/hr/department-timings/delete',{department:d}); setNotice(d+': delete ho gaya.'); await load(); }
    catch(err){ setError(err.message||'Delete nahi hua.'); } finally{ setBusy(false); }
  };
  const addDept=()=>{ const d=newDept.trim(); if(!d||timings.some(x=>x.department.toLowerCase()===d.toLowerCase())) return; setTimings([...timings,{department:d,start_time:'',grace_minutes:0,office_hours:0,ot_start_after:0,half_day_min:0,full_day_min:0}]); setNewDept(''); };
  const nowText=()=>new Date().toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false,timeZone:'Asia/Kolkata'});
  const refresh=async()=>{
    setRefreshing(true); setAttMsg('');
    try { await load(); setAttMsg('Refresh ho gaya • '+nowText()); } finally { setRefreshing(false); }
  };
  const recalc=async()=>{
    setRecalcBusy(true); setError(''); setNotice(''); setAttMsg('');
    try { await post('/hr/attendance/recalc',{month},{timeoutMs:120000}); await load(); setAttMsg(month+': late dobara nikal diya • '+nowText()); setNotice('Late dobara nikal diya gaya.'); }
    catch(err){ setError(err.message||'Late dobara nahi nikal paye.'); } finally{ setRecalcBusy(false); }
  };

  const openAttendance=async(x)=>{
    const mth=x.salary_month||month;
    setAttPop('attendance'); setSlip(null); setAttView({employee_id:x.employee_id,name:x.employee_name,code:x.employee_code,month:mth,rows:[],loading:true}); setError('');
    try { const r=await get('/hr/attendance?month='+mth+'&employee_id='+x.employee_id); setAttView(v=>v&&({...v,rows:r.attendance||[],loading:false})); }
    catch(err){ setError(err.message); setAttView(v=>v&&({...v,loading:false})); }
  };
  const renderSlip=()=>{ if(!slip) return null; const m=slipMath(slip,{...slipForm,...salCtx(slip.employee_id,slip.salary_month)}); const cell={border:'1px solid var(--border,#999)',padding:'10px 12px',textAlign:'center'}; const th={...cell,fontWeight:700,textTransform:'uppercase',fontSize:13}; const hd={...cell,background:'#0b3361',color:'#fff',fontWeight:800,fontSize:14,letterSpacing:.5}; const lab={...cell,background:'#e3edf9',fontWeight:800,fontSize:13}; const val={...cell,fontWeight:700,fontSize:16}; const band=['#e3edf9','#ffffff']; const autoOt=Math.round((attView?attView.rows:[]).reduce((a,r)=>a+num(r.overtime_hours),0)*100)/100; const autoLate=lateCutFor(slip.late_days); const miniBtn={marginLeft:6,padding:'4px 8px',fontSize:12}; const sin=(k,w)=><input type="number" min="0" step="any" style={{width:w||90,textAlign:'center'}} value={slipForm[k]} onChange={e=>setSlipForm({...slipForm,[k]:e.target.value,...(k==='present'?{manual:true}:{})})}/>;
    return <>
          {error && <div className="error" style={{marginTop:10}}>{error}</div>}{notice && <div className="muted" style={{marginTop:10}}>{notice}</div>}
          <table style={{borderCollapse:'collapse',width:'100%',marginTop:14,border:'2px solid #0b3361',color:'#111'}}><tbody>
            <tr><th style={{...hd,fontSize:22,padding:'12px 8px'}} colSpan="3">CASH SALARIES</th><th style={{...hd,fontSize:18}}>EXTRA DETAILS</th></tr>
            <tr><th style={lab}>EMPLOYEE NAME</th><td style={{...cell,background:'#fff',fontWeight:700,fontSize:17}} colSpan="2">{slip.employee_name}</td><td style={{...cell,background:'#fff',padding:0}}><div style={{display:'flex',alignItems:'stretch'}}><div style={{...lab,border:0,borderRight:'1px solid #333',flex:1,display:'flex',alignItems:'center',justifyContent:'center'}}>PAY DATE</div><div style={{flex:1,fontWeight:700,fontSize:16,padding:'10px 6px',textAlign:'center'}}>{monthEnd(slip.salary_month)}</div></div></td></tr>
            <tr><th style={hd}>DESCRIPTION</th><th style={hd}>AMOUNT (₹)</th><th style={hd}>PER DAY (₹)</th><th style={hd}>DAYS / EXTRA</th></tr>
            <tr><th style={{...lab,background:band[0],textAlign:'left'}}>SALARY <span style={{fontWeight:400,textTransform:'none'}}>(Monthly)</span></th><td style={{...val,background:band[0]}}>{money(slip.basic_salary)}</td><td style={{...val,background:band[0]}}>{Math.round(m.perDay)}</td><td style={{...val,background:band[0]}}>{MONTH_DAYS}</td></tr>
            <tr><th style={{...lab,background:band[1],textAlign:'left'}}>PRESENT DAYS</th><td style={{...val,background:band[1]}}>{sin('present',80)}</td><td style={{...val,background:band[1]}}>-</td><td style={{...val,background:band[1]}}>{num(slipForm.present)}</td></tr>
            <tr><th style={{...lab,background:band[0],textAlign:'left'}}>PRESENT EXTRA SUNDAYS OR NIGHTS</th><td style={{...val,background:band[0]}}>{sin('extra_days',80)}</td><td style={{...val,background:band[0]}}>{Math.round(m.extraAmt)}</td><td style={{...val,background:band[0]}}>{num(slipForm.extra_days)}</td></tr>
            <tr><th style={{...lab,background:band[1],textAlign:'left'}}>WEEKLY OFF</th><td style={{...val,background:band[1]}}>{money(m.perDay*m.wk)}</td><td style={{...val,background:band[1]}}>-</td><td style={{...val,background:band[1]}}>{m.wk}</td></tr>
            <tr><th style={{...lab,background:band[0],textAlign:'left'}}>HOLIDAY <span style={{fontWeight:400,textTransform:'none'}}>(paid)</span></th><td style={{...val,background:band[0]}}>{money(m.perDay*m.hol)}</td><td style={{...val,background:band[0]}}>-</td><td style={{...val,background:band[0]}}>{m.hol}</td></tr>
            <tr><th style={{...lab,background:band[1],textAlign:'left'}}>ABSENT DAYS</th><td style={{...val,background:band[1]}}>{m.absent>0?'-'+money(m.perDay*m.absent):'-'}</td><td style={{...val,background:band[1]}}>-</td><td style={{...val,background:band[1]}}><input type="number" min="0" step="any" title="Absent din (auto, badal sakte hain)" style={{width:56,textAlign:'center'}} value={m.absentRaw} onChange={e=>{ const v=Math.max(0,num(e.target.value)); setSlipForm({...slipForm,present:Math.max(0,m.working-v+m.offWorked),manual:true}); }}/> − {m.plUsed} paid leave = <strong>{m.absent}</strong></td></tr>
            <tr><th style={{...lab,background:band[0],textAlign:'left'}}>PAID DAYS</th><td style={{...val,background:band[0]}}>{money(m.basicAmt)}</td><td style={{...val,background:band[0]}}>{Math.round(m.perDay)}</td><td style={{...val,background:band[0]}}>{m.paidDays}</td></tr>
            <tr><th style={{...lab,background:band[0],textAlign:'left'}}>LATE CUT <span style={{fontWeight:400,textTransform:'none'}}>(late: {num(slip.late_days)} din · 4 late = ½ din · 6 late = 1 din)</span></th><td style={{...val,background:band[0]}}>{sin('late_cut',80)}{num(slipForm.late_cut)!==autoLate&&<button className="btn" style={miniBtn} title={'Auto wapas: '+autoLate+' din'} onClick={()=>setSlipForm({...slipForm,late_cut:autoLate})}>Auto</button>}</td><td style={{...val,background:band[0]}}>{m.lateAmt>0?'-'+Math.round(m.lateAmt):'-'}</td><td style={{...val,background:band[0]}}>{m.plLate>0?<>{m.lateCut} − {m.plLate} paid leave = <strong>{m.lateNet}</strong></>:m.lateCut}</td></tr>
            <tr><th style={{...lab,background:band[1],textAlign:'left'}}>HOLIDAY DEDUCTED</th><td style={{...val,background:band[1]}}>{sin('holiday_days',80)}</td><td style={{...val,background:band[1]}}>{Math.round(m.holAmt)}</td><td style={{...val,background:band[1]}}>{num(slipForm.holiday_days)}</td></tr>
            {m.allow>0 && <tr><th style={{...lab,background:band[1],textAlign:'left'}}>ALLOWANCES (HRA + OTHER)</th><td style={{...val,background:band[1]}}>{money(m.allow)}</td><td style={{...val,background:band[1]}}>-</td><td style={{...val,background:band[1]}}>-</td></tr>}
            <tr><th style={{...lab,background:band[0],textAlign:'left'}}>OVERTIME (OT)</th><td style={{...val,background:band[0]}}>{m.otAmt>0?money(m.otAmt):'-'}</td><td style={{...val,background:band[0]}}>{m.otHrs>0&&num(slip.overtime_rate)>0?num(slip.overtime_rate)+'/hr':'-'}</td><td style={{...val,background:band[0]}}><input type="number" min="0" step="any" title="OT ghante (0 karne par OT nahi lagega)" style={{width:70,textAlign:'center'}} value={slipForm.ot} onChange={e=>setSlipForm({...slipForm,ot:e.target.value,otManual:true})}/> hr{slipForm.otManual&&<button className="btn" style={miniBtn} title={'Attendance wala OT wapas: '+autoOt+' hr'} onClick={()=>setSlipForm({...slipForm,ot:autoOt,otManual:false})}>Auto</button>}</td></tr>
            <tr><th style={{...lab,background:band[0],textAlign:'left'}}>SALARY LOAN ADVANCES</th><td style={{...val,background:band[0]}}>{sin('advance')}</td><td style={{...val,background:band[0]}}>-</td><td style={{...val,background:band[0]}}>-</td></tr>
            <tr><th style={{...lab,background:band[1],textAlign:'left'}}>PL LOAN <span style={{fontWeight:400,textTransform:'none'}}>(if any)</span></th><td style={{...val,background:band[1]}}>{sin('pl_loan')}</td><td style={{...val,background:band[1]}}>-</td><td style={{...val,background:band[1]}}>-</td></tr>
            <tr><th style={{...lab,background:'#e2f0d9',fontSize:22,padding:'16px 8px'}}>NET SALARY</th><td style={{...cell,background:'#176b1c',color:'#fff',fontWeight:800,fontSize:26}}>{money(m.net)}</td><td style={{...val,background:'#e2f0d9'}}>-</td><td style={{...cell,background:'#eef6e8',padding:0}}><div style={{display:'flex',alignItems:'stretch'}}><div style={{...lab,border:0,borderRight:'1px solid #333',background:'#e2f0d9',flex:1,display:'flex',alignItems:'center',justifyContent:'center'}}>RELEASE DATE</div><div style={{flex:1,padding:'8px 4px',display:'flex',alignItems:'center',justifyContent:'center'}}><input type="date" value={slipForm.paid_on||''} onChange={e=>setSlipForm({...slipForm,paid_on:e.target.value})}/></div></div></td></tr>
          </tbody></table>
          <p className="muted" style={{marginTop:8}}>Late: {slip.late_days||0} din ({lateText(slip.late_total_minutes)}). Late Cut apne aap: 4 late = aadha din, 6 late = 1 din (har 6 par). Absent Days bhi apne aap nikalte hain; kam/zyada badal sakte hain aur Save par yaad rehta hai. Present Days badalne par wo "Manual" ho jata hai; Process Salary dobara chalane par bhi bana rehta hai.</p>
          <div className="actions" style={{marginTop:12,display:'flex',gap:8}}>
            <button className="btn primary" disabled={busy} onClick={()=>saveSlip(false)}>{busy?'Saving…':'Save'}</button>
            <button className="btn" onClick={printSlip}>Print</button>
          </div>
    </>; };
  const openSlip=(r)=>{
    setSlip(r); setNotice(''); setError('');
    setSlipForm({present:num(r.present_days),extra_days:extraOf(r,salCtx(r.employee_id,r.salary_month)),holiday_days:num(r.holiday_days),late_cut:lateCutOf(r),ot:num(r.overtime_hours),otManual:r.ot_override!==null&&r.ot_override!==undefined,advance:num(r.advance),pl_loan:num(r.pl_loan),paid_on:String(r.paid_on||'').slice(0,10),manual:r.present_override!==null&&r.present_override!==undefined});
  };
  // Salary tab ke "Slip" button se: wahi popup (Attendance + Salary dono tab), Salary tab pehle se khula.
  const openSlipPopup=async(x)=>{
    const mth=x.salary_month||month;
    setAttPop('salary'); setError(''); setNotice('');
    setAttView({employee_id:x.employee_id,name:x.employee_name,code:x.employee_code,month:mth,rows:[],loading:true,salaryChecked:true});
    openSlip(x);
    try { const r=await get('/hr/attendance?month='+mth+'&employee_id='+x.employee_id); setAttView(v=>v&&({...v,rows:r.attendance||[],loading:false})); }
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
  const showAttSalary=async()=>{
    setAttPop('salary'); setError(''); setNotice('');
    if(!attView) return;
    setSlip(null);
    try {
      const r=await get('/hr/salary?month='+attView.month+'&employee_id='+attView.employee_id,{noClientCache:true}); const rows=(r.salaries||r.rows||[]).filter(z=>String(z.salary_month)===String(attView.month));
      if(rows.length) openSlip(rows[0]); else setSlip(null);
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
  const printSlip=()=>{
    const m=slipMath(slip,{...slipForm,...salCtx(slip.employee_id,slip.salary_month)}); const w=window.open('','_blank','width=760,height=720'); if(!w) return;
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
      <tr><th class="hd t" colspan="3">CASH SALARIES</th><th class="hd" style="font-size:18px">EXTRA DETAILS</th></tr>
      <tr><th class="lab">EMPLOYEE NAME</th><td colspan="2" style="font-size:17px">${slip.employee_name}</td><td class="sub"><div><span class="k">PAY DATE</span><span class="v">${monthEnd(slip.salary_month)}</span></div></td></tr>
      <tr><th class="hd">DESCRIPTION</th><th class="hd">AMOUNT (₹)</th><th class="hd">PER DAY (₹)</th><th class="hd">DAYS / EXTRA</th></tr>
      ${R(i++,'Salary <span style="font-weight:400;text-transform:none">(Monthly)</span>',money(slip.basic_salary),Math.round(m.perDay),MONTH_DAYS)}
      ${R(i++,'Present Days',num(slipForm.present),'-',num(slipForm.present))}
      ${R(i++,'Present Extra Sundays or Nights',num(slipForm.extra_days),Math.round(m.extraAmt),num(slipForm.extra_days))}
      ${R(i++,'Weekly Off',money(m.perDay*m.wk),'-',m.wk)}
      ${R(i++,'Holiday <span style="font-weight:400;text-transform:none">(Paid)</span>',money(m.perDay*m.hol),'-',m.hol)}
      ${R(i++,'Absent Days',m.absent>0?'-'+money(m.perDay*m.absent):'-','-',m.absentRaw+' − '+m.plUsed+' paid leave = '+m.absent)}
      ${R(i++,'Paid Days',money(m.basicAmt),Math.round(m.perDay),m.paidDays)}
      ${R(i++,'Late Cut ('+num(slip.late_days)+' late din)',m.lateAmt>0?'-'+money(m.lateAmt):'-',Math.round(m.perDay),m.plLate>0?(m.lateCut+' − '+m.plLate+' paid leave = '+m.lateNet):m.lateCut)}
      ${R(i++,'Holiday Deducted',num(slipForm.holiday_days),Math.round(m.holAmt),num(slipForm.holiday_days))}
      ${m.allow>0?R(i++,'Allowances (HRA + Other)',money(m.allow),'-','-'):''}
      ${R(i++,'Overtime (OT)',m.otAmt>0?money(m.otAmt):'-',(m.otHrs>0&&num(slip.overtime_rate)>0)?num(slip.overtime_rate)+'/hr':'-',m.otHrs>0?m.otHrs.toFixed(1)+' hr':'-')}
      ${R(i++,'Salary Loan Advances',money(slipForm.advance),'-','-')}
      ${R(i++,'PL Loan (if any)',money(slipForm.pl_loan),'-','-')}
      <tr class="net"><th>NET SALARY</th><td class="amt">${money(m.net)}</td><td>-</td><td class="sub"><div><span class="k">RELEASE DATE</span><span class="v">${dmy(slipForm.paid_on)||'-'}</span></div></td></tr>
      </table>
      <script>window.onload=()=>window.print()</script></body></html>`);
    w.document.close();
  };

  const tabName={dashboard:'Dashboard',employees:'Employees',attendance:'Attendance',punches:'Outlet Punches',outlets:'Outlets',timing:'Department',offs:'Off / Holiday',salary:'Salary'};
  const makeLogin=async(e)=>{
    setError(''); setNotice('');
    const pw=window.prompt((e.user_id?'Naya password':'Login password')+' likhein ('+e.name+', login = mobile '+(e.mobile||'-')+'):');
    if(!pw)return;
    try{ const r=await post('/hr/employees/login',{employee_id:e.id,password:pw}); setNotice(e.name+': '+(r.note||'ho gaya')+' Login ID (mobile): '+r.username); await load(); }
    catch(err){ setError(err.message||'Login nahi bana.'); }
  };
  const saveOutlet=async(o,extra)=>{
    try{
      const e={...(outEdit[o.id]||{}),...(extra||{})};
      await post('/hr/outlets/save',{id:o.id,name:e.name??o.name,latitude:e.latitude??o.latitude,longitude:e.longitude??o.longitude,radius_m:e.radius_m??o.radius_m,active:e.active??o.active});
      setNotice((e.name??o.name)+': save ho gaya.'); await load();
    }catch(err){ setError(err.message||'Outlet save nahi hua.'); }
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
    if(!navigator.geolocation){ setError('Is browser me location support nahi hai.'); return; }
    if(!window.confirm('"'+o.name+'" ki location abhi aapki current jagah par set hogi. Kya aap us outlet par khade hain?'))return;
    navigator.geolocation.getCurrentPosition(
      pos=>saveOutlet(o,{latitude:Number(pos.coords.latitude.toFixed(6)),longitude:Number(pos.coords.longitude.toFixed(6))}),
      ()=>setError('Location nahi mili. Location permission allow karein aur outlet par jaakar dobara try karein.'),
      {enableHighAccuracy:true,timeout:20000,maximumAge:0});
  };
  const addOutlet=async()=>{
    const name=newOutlet.trim(); if(!name)return;
    try{ await post('/hr/outlets/save',{name,radius_m:150}); setNewOutlet(''); await load(); }catch(err){ setError(err.message||'Outlet add nahi hua.'); }
  };
  const showPhoto=async(r)=>{
    try{ const d=await get('/hr/punch-photo?id='+r.id,{noClientCache:true}); setPhoto({name:r.employee_name+' • '+(r.kind==='in'?'Punch In':'Punch Out'),src:d.selfie}); }catch(err){ setError(err.message||'Photo nahi mili.'); }
  };
  const inp=(k,type)=>(k==='department'||k==='location')?dropdown(k,edit[k],e=>setEdit({...edit,[k]:e.target.value}),{width:140}):<input type={type||'text'} value={edit[k]} onChange={e=>setEdit({...edit,[k]:e.target.value})} style={{width:type==='number'?80:110}}/>;

  return <div className="page">
    <div className="pageHeader"><div><h2>HR • Attendance & Salary</h2><p className="muted">Employees, attendance, department timing aur monthly salary.</p></div></div>
    {error && <div className="error" style={{marginBottom:12}}>{error}</div>}
    {notice && <div className="card" style={{marginBottom:12}}>{notice}</div>}
    {!hrCtx&&<div className="tabs" style={{marginBottom:16}}>
      {Object.keys(tabName).map(x=><button key={x} className={'btn'+(tab===x?' primary':'')} onClick={()=>{setTab(x);setNotice('');}}>{tabName[x]}</button>)}
    </div>}

    {tab==='outlets' && <div className="card tableWrap">
      <p className="muted">Har outlet ki location set karein: <strong>outlet par khade hokar</strong> "Yahan set karein" dabayein. Employee ki <strong>Location</strong> (Employees tab) outlet ke naam jaisi honi chahiye, tabhi uska punch chalega. Radius = outlet se kitni door tak punch allowed hai (meter).</p>
      <table className="table reportTable"><thead><tr><th>Outlet</th><th>Latitude</th><th>Longitude</th><th>Radius (m)</th><th>Status</th><th></th></tr></thead><tbody>
        {outlets.map(o=>{ const e=outEdit[o.id]||{}; return <tr key={o.id} style={o.active===false?{opacity:.55}:undefined}>
          <td>{o.name}{o.active===false&&<span style={{color:'#c0392b',fontWeight:700}}> · Disabled</span>}</td>
          <td><input style={{width:110}} value={e.latitude??(o.latitude??'')} onChange={ev=>setOutEdit({...outEdit,[o.id]:{...e,latitude:ev.target.value}})}/></td>
          <td><input style={{width:110}} value={e.longitude??(o.longitude??'')} onChange={ev=>setOutEdit({...outEdit,[o.id]:{...e,longitude:ev.target.value}})}/></td>
          <td><input type="number" style={{width:80}} value={e.radius_m??o.radius_m} onChange={ev=>setOutEdit({...outEdit,[o.id]:{...e,radius_m:ev.target.value}})}/></td>
          <td>{o.latitude!==null&&o.longitude!==null?<span style={{color:'#1e8e3e'}}>Location set</span>:<span style={{color:'#c0392b'}}>Location baaki</span>}</td>
          <td><button className="btn primary" onClick={()=>setHere(o)}>Yahan set karein</button> <button className="btn" onClick={()=>saveOutlet(o)}>Save</button> <button className="btn" onClick={()=>renameOutlet(o)}>Rename</button> <button className="btn" onClick={()=>toggleOutlet(o)}>{o.active===false?'Enable':'Disable'}</button></td>
        </tr>; })}
        {!outlets.length&&<tr><td colSpan="6" className="muted">Koi outlet nahi.</td></tr>}
      </tbody></table>
      <div className="toolbar" style={{marginTop:12}}><div className="field"><label>Naya outlet</label><input value={newOutlet} onChange={e=>setNewOutlet(e.target.value)} placeholder="Outlet ka naam"/></div><button className="btn" onClick={addOutlet}>Add</button></div>
    </div>}

    {tab==='punches' && <div className="card tableWrap">
      <div className="toolbar" style={{flexWrap:'wrap',alignItems:'flex-end',gap:10}}>
        <div className="field"><label>Employee / Outlet dhundhein</label><input value={punchSearch} onChange={e=>setPunchSearch(e.target.value)} placeholder="naam, code ya outlet"/></div>
        <div className="field"><label>Punch</label><select value={punchKind} onChange={e=>setPunchKind(e.target.value)}><option value="all">Sab (In + Out)</option><option value="in">Sirf In</option><option value="out">Sirf Out</option></select></div>
        <div className="field"><label>Se</label><input type="date" value={punchFrom} max={punchTo} onChange={e=>setPunchFrom(e.target.value)}/></div>
        <div className="field"><label>Tak</label><input type="date" value={punchTo} min={punchFrom} onChange={e=>setPunchTo(e.target.value)}/></div>
        <button className="btn" onClick={()=>{setPunchFrom(istDate(0));setPunchTo(istDate(0));}}>Aaj</button>
        <button className="btn" onClick={()=>{setPunchFrom(istDate(-1));setPunchTo(istDate(-1));}}>Kal</button>
        <button className="btn" onClick={()=>{setPunchFrom(istDate(-6));setPunchTo(istDate(0));}}>Last 7 din</button>
        <button className="btn" onClick={()=>{setPunchFrom(istDate(0).slice(0,8)+'01');setPunchTo(istDate(0));}}>Is mahina</button>
      </div>
      <table className="table reportTable"><thead><tr><th>Date</th><th>Employee</th><th>Outlet</th><th>Punch</th><th>Time</th><th>Outlet se door (m)</th><th>Coordinates</th><th>Selfie</th></tr></thead><tbody>
        {punchRows.filter(r=>{ if(punchKind!=='all'&&r.kind!==punchKind)return false; const q=punchSearch.trim().toLowerCase(); return !q||String(r.employee_name||'').toLowerCase().includes(q)||String(r.employee_code||'').toLowerCase().includes(q)||String(r.location||'').toLowerCase().includes(q); }).map(r=><tr key={r.id}><td>{dmy(r.work_date)}</td><td>{r.employee_name}</td><td>{r.location||'-'}</td><td>{r.kind==='in'?'In':'Out'}</td><td>{timeIST(r.punched_at)}</td><td>{r.distance_m!==null?Math.round(r.distance_m):'-'}</td><td>{r.latitude!==null&&r.longitude!==null?<a href={'https://www.google.com/maps?q='+r.latitude+','+r.longitude} target="_blank" rel="noreferrer">{Number(r.latitude).toFixed(5)}, {Number(r.longitude).toFixed(5)}</a>:'-'}</td><td>{r.thumb?<img src={r.thumb} alt="selfie" title="Badi photo dekhein" onClick={()=>showPhoto(r)} style={{width:44,height:44,objectFit:'cover',borderRadius:8,cursor:'pointer',border:'1px solid var(--line)',display:'block'}}/>:(r.has_selfie?<button className="btn" onClick={()=>showPhoto(r)}>Dekhein</button>:'-')}</td></tr>)}
        {!punchRows.length&&<tr><td colSpan="8" className="muted">Is period me koi outlet punch nahi.</td></tr>}
      </tbody></table>
      {photo&&<div style={{position:'fixed',inset:0,background:'rgba(0,0,0,.7)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:9999}} onClick={()=>setPhoto(null)}>
        <div className="card" style={{maxWidth:380}} onClick={e=>e.stopPropagation()}><div style={{fontWeight:700,marginBottom:8}}>{photo.name}</div>{photo.src?<img src={photo.src} alt="selfie" style={{width:'100%',borderRadius:8}}/>:<div className="muted">Photo nahi mili.</div>}<div className="actions" style={{marginTop:10}}><button className="btn" onClick={()=>setPhoto(null)}>Band karein</button></div></div>
      </div>}
    </div>}

    {tab==='employees' && <>
      <div className="card toolbar" style={{display:'flex',gap:12,alignItems:'flex-end',flexWrap:'wrap'}}>
        <div className="field" style={{flex:1,minWidth:200}}><label>Employee dhundhein</label><input value={empSearch} onChange={e=>setEmpSearch(e.target.value)} placeholder="naam, code ya department"/></div>
        <button className="btn primary" onClick={()=>{setError('');setNotice('');setUserPick('');setForm(emptyEmployee);setShowAdd(true);}}>+ Add Employee</button>
      </div>
      {showAdd && <div className="modal"><div className="modalbox" style={{maxWidth:760}}>
        <form onSubmit={saveEmployee}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12}}><h3 style={{margin:0}}>Add Employee</h3><button type="button" className="btn" onClick={()=>setShowAdd(false)}>Close</button></div>
          {error && <div className="error">{error}</div>}
          <div className="field" style={{marginTop:12}}><label>User Master se bharein (optional)</label>
            <select value={userPick} onChange={e=>pickUserForAdd(e.target.value)}><option value="">-- User chunein --</option>{users.map(u=><option key={u.id} value={u.id}>{userLabel(u)}</option>)}</select>
            <div className="muted" style={{fontSize:12,marginTop:4}}>User chunne par Code, Name, Mobile aur Department apne aap bhar jayenge; baad me badal sakte hain.</div></div>
          <div className="formgrid" style={{marginTop:12}}>
            {[['employee_code','Employee Code',true],['name','Name',true],['photo_url','Photo URL',false],['department','Department',false],['designation','Designation',false],['location','Location',false],['mobile','Mobile',false],['joining_date','Joining Date',false,'date'],['machine_user_id','Punch Machine User ID',false],['basic_salary','Basic Salary',false,'number'],['hra','HRA',false,'number'],['other_allowance','Other Allowance',false,'number'],['overtime_rate','Overtime Rate / Hr',false,'number']].map(([k,l,req,type])=><div className="field" key={k}><label>{l}</label>{(k==='department'||k==='location')?dropdown(k,form[k],e=>setForm({...form,[k]:e.target.value})):<input type={type||'text'} value={form[k]} required={req} onChange={e=>setForm({...form,[k]:e.target.value})}/>}{k==='department'&&<small className="muted">Nayi department Dept Timing tab me jodein.</small>}{k==='location'&&<small className="muted">Punch ke liye outlet chunein (Outlets tab se).</small>}</div>)}
          </div>
          <div className="actions" style={{marginTop:16,display:'flex',gap:8}}><button className="btn primary" disabled={busy}>{busy?'Saving…':'Add Employee'}</button><button type="button" className="btn" onClick={()=>setShowAdd(false)}>Cancel</button></div>
        </form>
      </div></div>}
      {fromUser && <div className="modal"><div className="modalbox" style={{maxWidth:520}}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12}}><h3 style={{margin:0}}>User se update: {fromUser.name}</h3><button className="btn" onClick={()=>{setFromUser(null);setUserPick('');}}>Close</button></div>
        {error && <div className="error">{error}</div>}
        <div className="field" style={{marginTop:12}}><label>User chunein</label>
          <select value={userPick} onChange={e=>setUserPick(e.target.value)}><option value="">-- User chunein --</option>{users.map(u=><option key={u.id} value={u.id}>{userLabel(u)}</option>)}</select></div>
        {findUser(userPick) && <div className="muted" style={{marginTop:10}}>Update hoga → Name: <strong>{findUser(userPick).full_name||findUser(userPick).salesman_name||findUser(userPick).username}</strong>, Mobile: <strong>{findUser(userPick).mobile||'-'}</strong>, Department: <strong>{findUser(userPick).department||'-'}</strong>. Salary, code aur baaki detail waisi hi rahegi.</div>}
        <div className="actions" style={{marginTop:16,display:'flex',gap:8}}><button className="btn primary" disabled={busy||!userPick} onClick={applyUserToEmployee}>{busy?'Updating…':'Update'}</button><button className="btn" onClick={()=>{setFromUser(null);setUserPick('');}}>Cancel</button></div>
      </div></div>}
      <div className="card tableWrap" style={{marginTop:16}}><table className="table reportTable"><thead><tr><th>Code</th><th>Name</th><th>Department</th><th>Designation</th><th>Location</th><th>Mobile</th><th>Machine ID</th><th>Basic</th><th>HRA</th><th>Other</th><th>OT/Hr</th><th>Status</th><th>Profile</th><th></th></tr></thead><tbody>
        {employees.filter(e=>{const q=empSearch.trim().toLowerCase();return !q||[e.name,e.employee_code,e.department,e.location].some(v=>String(v||'').toLowerCase().includes(q));}).map(e=> editId===e.id
          ? <tr key={e.id}><td>{e.employee_code}</td><td>{inp('name')}</td><td>{inp('department')}</td><td>{inp('designation')}</td><td>{inp('location')}</td><td>{inp('mobile')}</td><td>{inp('machine_user_id')}</td><td>{inp('basic_salary','number')}</td><td>{inp('hra','number')}</td><td>{inp('other_allowance','number')}</td><td>{inp('overtime_rate','number')}</td><td><select value={edit.active?'1':'0'} onChange={ev=>setEdit({...edit,active:ev.target.value==='1'})}><option value="1">Active</option><option value="0">Inactive</option></select></td><td>-</td><td style={{whiteSpace:'nowrap'}}><button className="btn primary" disabled={busy} onClick={saveEdit}>Save</button> <button className="btn" onClick={()=>setEditId(null)}>Cancel</button></td></tr>
          : <tr key={e.id}><td>{e.employee_code}</td><td><a href="#" title="Salary ledger dekhein" style={{fontWeight:600,textDecoration:'underline'}} onClick={ev=>{ev.preventDefault();openLedger(e);}}>{e.name}</a></td><td>{e.department||'-'}</td><td>{e.designation||'-'}</td><td>{e.location||'-'}</td><td>{e.mobile||'-'}</td><td>{e.machine_user_id||'-'}</td><td>{Number(e.basic_salary||0).toFixed(2)}</td><td>{Number(e.hra||0).toFixed(2)}</td><td>{Number(e.other_allowance||0).toFixed(2)}</td><td>{Number(e.overtime_rate||0).toFixed(2)}</td><td style={e.active===false?{color:'#c0392b',fontWeight:700}:undefined}>{e.active===false?'Disabled':'Active'}</td><td>{e.user_id||e.profile_full_name||e.profile_email?(()=>{const miss=['profile_full_name','profile_email','profile_dob','profile_address'].filter(k=>!String(e[k]||'').trim()).length;return <a href="#" title="Profile dekhein" style={{fontWeight:600,color:miss?'#b7791f':'#1e8e3e'}} onClick={ev=>{ev.preventDefault();setProfileView(e);}}>{miss?'Adhoori':'Poori'}</a>;})():<span className="muted">Login nahi</span>}</td><td><button className="btn" onClick={()=>startEdit(e)}>Edit</button> <button className="btn" onClick={()=>{setError('');setNotice('');setUserPick('');setFromUser(e);}}>User se</button> <button className="btn" disabled={busy} onClick={()=>toggleActive(e)}>{e.active===false?'Enable':'Disable'}</button> <button className="btn" onClick={()=>makeLogin(e)}>{e.user_id?'Password badlein':'Login banayein'}</button></td></tr>)}
        {!employees.length&&<tr><td colSpan="14" className="muted">No employees found.</td></tr>}
      </tbody></table></div>
      {profileView&&<div style={{position:'fixed',inset:0,background:'rgba(0,0,0,.6)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:9999}} onClick={()=>setProfileView(null)}>
        <div className="card" style={{maxWidth:440,width:'92%'}} onClick={ev=>ev.stopPropagation()}>
          <div style={{fontWeight:800,fontSize:18}}>{profileView.name}</div>
          <div className="muted" style={{marginBottom:10}}>{profileView.employee_code} {profileView.department?'• '+profileView.department:''} {profileView.location?'• '+profileView.location:''}</div>
          {[['Poora naam',profileView.profile_full_name],['Mobile',profileView.profile_mobile||profileView.mobile],['Email',profileView.profile_email],['Janm tithi',profileView.profile_dob?String(profileView.profile_dob).slice(0,10):''],['Pata',profileView.profile_address]].map(([l,v])=><div key={l} style={{display:'flex',justifyContent:'space-between',gap:12,padding:'9px 0',borderBottom:'1px solid var(--line)'}}><span className="muted">{l}</span><span style={{fontWeight:600,textAlign:'right',color:String(v||'').trim()?'inherit':'#b7791f'}}>{String(v||'').trim()||'Baaki'}</span></div>)}
          <div style={{marginTop:12}}><button className="btn" onClick={()=>setProfileView(null)}>Band karein</button></div>
        </div>
      </div>}
      {ledger && (()=>{
        const rows=[...ledger.rows].sort((a,b)=>String(a.salary_month).localeCompare(String(b.salary_month)));
        let run=0;
        const lines=rows.map(x=>{
          const net=num(x.net_salary), paid=num(x.paid_amount), bal=Math.max(0,net-paid), inproc=num(x.in_process_amount);
          run+=net-paid;
          const st=paid>0&&bal<=0.5?['Paid','#1e8e3e']:paid>0?['Partial','#d17b08']:inproc>0?['Voucher bana','#3f7edb']:['Unpaid','#c0392b'];
          const modes=String(x.paid_modes||'').split(', ').filter(Boolean).map(mm=>mm==='cash'?'Cash':mm==='upi'?'UPI':mm==='cheque'?'Cheque':'Bank').join(' + ');
          return {x,net,paid,bal,st,modes,run};
        });
        const totNet=lines.reduce((a,l)=>a+l.net,0), totPaid=lines.reduce((a,l)=>a+l.paid,0), totBal=lines.reduce((a,l)=>a+l.bal,0);
        const monthName=(m)=>{ if(!/^\d{4}-\d{2}$/.test(m||'')) return m||''; const [y,mo]=m.split('-').map(Number); return new Date(y,mo-1,1).toLocaleDateString('en-IN',{month:'short',year:'numeric'}); };
        return <div className="modal"><div className="modalbox" style={{maxWidth:900}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12}}><div><h2 style={{margin:0}}>{ledger.emp.name} · Salary Ledger</h2><div className="muted">{ledger.emp.employee_code} · {ledger.emp.department||'-'} · {ledger.emp.location||'-'}</div></div><button className="btn" onClick={()=>setLedger(null)}>Close</button></div>
          {error && <div className="error" style={{marginTop:10}}>{error}</div>}
          <div className="muted" style={{margin:'10px 0'}}>Kul Payable: <strong>{money(totNet)}</strong> · Kul Paid: <strong style={{color:'#1e8e3e'}}>{money(totPaid)}</strong> · Kul Baaki: <strong style={totBal>0.5?{color:'#c0392b'}:undefined}>{money(totBal)}</strong></div>
          <div className="tableWrap" style={{maxHeight:'60vh',overflow:'auto'}}><table className="table reportTable"><thead><tr><th>Mahina</th><th>Present</th><th>Salary Payable</th><th>Paid</th><th>Baaki</th><th>Running Baaki</th><th>Status</th></tr></thead><tbody>
            {lines.map(({x,net,paid,bal,st,modes,run:rb})=><tr key={x.id||x.salary_month}>
              <td>{monthName(x.salary_month)}</td>
              <td>{x.present_days}</td>
              <td><strong>{money(net)}</strong></td>
              <td>{paid>0?money(paid):'-'}{(modes||x.last_paid_at)&&<div className="muted" style={{fontSize:11}}>{modes}{x.last_paid_at?(modes?' · ':'')+dmy(x.last_paid_at):''}</div>}</td>
              <td style={bal>0.5?{color:'#c0392b',fontWeight:600}:undefined}>{bal>0.5?money(bal):'-'}</td>
              <td>{money(rb)}</td>
              <td><span style={{color:st[1],fontWeight:700}}>{st[0]}</span></td>
            </tr>)}
            {!lines.length && <tr><td colSpan="7" className="muted">{ledger.loading?'Loading…':'Is employee ki koi salary abhi process nahi hui. Salary tab me "Process Salary" chalayein.'}</td></tr>}
            {lines.length>0 && <tr style={{fontWeight:800}}><td>Total</td><td></td><td>{money(totNet)}</td><td>{money(totPaid)}</td><td>{money(totBal)}</td><td></td><td></td></tr>}
          </tbody></table></div>
          <p className="muted" style={{fontSize:12,marginTop:8}}>Sirf wahi mahine dikhte hain jinki salary process ho chuki hai. Paid wahi hai jo Expense Payment Voucher me "paid" mark hua hai.</p>
        </div></div>; })()}
    </>}

    {tab==='dashboard' && <HRDashboard />}
    {tab==='attendance' && <>
      <div className="card" style={{marginBottom:16}}>
        <h3>Import Attendance (Smart Office report)</h3>
        <p className="muted">Smart Office se <strong>Monthly Detailed Report (.xls)</strong> upload karein. Employee Code = Punch Machine User ID se match hota hai. Dobara import karne par purana data usi din ka update hota hai, duplicate nahi banta.</p>
        <div className="toolbar" style={{flexWrap:'wrap',gap:12}}>
          <div className="field"><label>Report file</label><input type="file" accept=".xls,.xlsx" onChange={pickFile}/></div>
          <div className="field"><label>Location (machine ki jagah)</label><input list="hrLocations" value={importLoc} onChange={e=>setImportLoc(e.target.value)} placeholder="jaise Showroom 1"/><datalist id="hrLocations">{locations.map(l=><option key={l} value={l}/>)}</datalist></div>
          <label style={{display:'flex',gap:6,alignItems:'center'}}><input type="checkbox" checked={createMissing} onChange={e=>setCreateMissing(e.target.checked)}/> Naye employee bana do</label>
        </div>
        {parsed && <div style={{marginTop:12}}>
          <div><strong>{fileName}</strong> — {parsed.period}</div>
          <div className="muted">{parsed.employees.length} employee, {parsed.employees.filter(e=>e.rows.some(r=>r.status==='Present')).length} ka attendance hai, kul {parsed.presentDays} present din. Jin employees ka koi present din nahi unhe skip kiya jayega.</div>
          <div className="actions" style={{marginTop:10}}><button className="btn primary" disabled={busy} onClick={runImport}>{busy?'Importing…':'Import Karein'}</button></div>
        </div>}
      </div>
      <div className="card tableWrap"><div className="toolbar"><div className="field"><label>Month</label><input type="month" value={month} onChange={e=>{setMonth(e.target.value); if(attDay&&attDay.slice(0,7)!==e.target.value)setAttDay('');}}/></div><div className="field"><label>Din (khali = poora mahina)</label><input type="date" value={attDay} onChange={e=>{setAttDay(e.target.value); if(e.target.value)setMonth(e.target.value.slice(0,7));}}/></div><button className="btn" style={{alignSelf:'flex-end'}} disabled={refreshing||recalcBusy} onClick={refresh}>{refreshing?'Refresh ho raha hai…':'Refresh'}</button><button className="btn" style={{alignSelf:'flex-end'}} disabled={refreshing||recalcBusy} onClick={recalc} title="Department timing ke hisaab se is mahine ka late / OT / half day dobara calculate hoga">{recalcBusy?'Late nikal raha hai…':'Late dobara nikalein'}</button><div className="field"><label>Employee dhundhein</label><input value={attSearch} onChange={e=>setAttSearch(e.target.value)} placeholder="naam ya code"/></div><div className="field"><label>Department</label><select value={attDept} onChange={e=>setAttDept(e.target.value)}><option value="">Sab department</option>{attDeptOptions.map(d=><option key={d} value={d}>{d===NONE?'(Department nahi)':d}</option>)}</select></div><div className="field"><label>Location</label><select value={attLoc} onChange={e=>setAttLoc(e.target.value)}><option value="">Sab location</option>{attLocOptions.map(d=><option key={d} value={d}>{d===NONE?'(Location nahi)':d}</option>)}</select></div>{attMsg&&<span className="muted" style={{alignSelf:'flex-end',paddingBottom:10,fontSize:12}}>{attMsg}</span>}</div>
        <div style={{display:'flex',gap:8,margin:'4px 0 10px'}}>
          <button className={'btn'+(attTab==='present'?' primary':'')} onClick={()=>setAttTab('present')}>Present ({presentShown.length})</button>
          <button className={'btn'+(attTab==='absent'?' primary':'')} onClick={()=>setAttTab('absent')} disabled={!attDay} title={attDay?'':'Absent dekhne ke liye din chunein'}>Absent ({absentShown.length})</button>
        </div>
        <div className="muted" style={{marginBottom:8}}>Naam par click karne se wo employee Disable ho jata hai (phir dashboard me absent nahi dikhega). Dobara Enable Employees tab se.</div>
        {attTab==='present'
        ? <table className="table reportTable"><thead><tr><th>Date</th><th>Employee</th><th>Department</th><th>Location</th><th>First In</th><th>Last Out</th><th>Status</th><th>Late</th><th>Hours</th><th>OT</th></tr></thead><tbody>
          {presentShown.map(x=>{ const ee=empById(x.employee_id); return <tr key={x.id} style={rowTint(x)}><td>{dmy(x.work_date)}</td><td><a href="#" title="Click: Disable employee" style={{fontWeight:600,textDecoration:'underline'}} onClick={ev=>{ev.preventDefault();attNameClick(x.employee_id,x.employee_name);}}>{x.employee_name}</a></td><td>{ee.department||'-'}</td><td>{ee.location||'-'}</td><td style={inTone(x)}>{punchCells(x,timeIST).inCell}</td><td>{punchCells(x,timeIST).outCell}</td><td style={inTone(x)}>{x.status}</td><td style={Number(x.late_minutes)>0?{color:'#c0392b',fontWeight:600}:undefined}>{lateText(x.late_minutes)}</td><td>{hm(x.work_hours)}</td><td>{hm(x.overtime_hours)}</td></tr>; })}
          {!presentShown.length&&<tr><td colSpan="10" className="muted">No attendance records.</td></tr>}
        </tbody></table>
        : <table className="table reportTable"><thead><tr><th>Date</th><th>Code</th><th>Employee</th><th>Department</th><th>Location</th><th>Status</th></tr></thead><tbody>
          {absentShown.map(e=><tr key={e.id} style={{background:'rgba(192,57,43,.10)'}}><td>{dmy(attDay)}</td><td>{e.employee_code}</td><td><a href="#" title="Click: Disable employee" style={{fontWeight:600,textDecoration:'underline'}} onClick={ev=>{ev.preventDefault();attNameClick(e.id,e.name);}}>{e.name}</a></td><td>{e.department||'-'}</td><td>{e.location||'-'}</td><td style={{color:'#c0392b',fontWeight:700}}>Absent</td></tr>)}
          {!absentShown.length&&<tr><td colSpan="6" className="muted">Koi absent nahi.</td></tr>}
        </tbody></table>}
      </div>
    </>}

    {tab==='offs' && <HROffHoliday/>}
    {tab==='timing' && <div className="card tableWrap">
      <h3>Department</h3>
      <p className="muted">Har department ka duty start, grace, office hours aur OT rule set karein. <strong>Late = pehla punch − (duty start + grace)</strong>; late punch din-wise gine jate hain (Attendance aur Salary me "Late Days"). <strong>Office End = duty start + office hours</strong>; Office End ke baad ka extra time <strong>tabhi OT</strong> jab wo "OT Start After" minutes ya zyada ho (jaise 30 likha to 30 min se kam extra par OT nahi). Office Hours 0 chhodne par OT punch machine ki file se hi aayega. <strong>Half Day / Full Day Min (hr)</strong>: din ke ghante (pehla punch se aakhri punch) <strong>Half Day Min se kam = Absent</strong>, <strong>Full Day Min se kam = Half Day (0.5 din)</strong>, baaki Full Day. Dono 0 ho to ye rule band hai. Save karte hi purana attendance dobara calculate ho jata hai.</p>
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
        {!timings.length&&<tr><td colSpan="9" className="muted">Abhi koi department nahi. Employees me Department bharein ya neeche naya department jodein.</td></tr>}
      </tbody></table>
      <div className="toolbar" style={{marginTop:12}}><div className="field"><label>Naya department</label><input value={newDept} onChange={e=>setNewDept(e.target.value)} placeholder="jaise Sales"/></div><button className="btn" onClick={addDept}>Jodein</button></div>
    </div>}

    {tab==='salary' && <>
      <div className="card tableWrap"><div className="toolbar"><div className="field"><label>Salary Month</label><input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></div><div className="field"><label>Employee dhundhein</label><input value={salSearch} onChange={e=>setSalSearch(e.target.value)} placeholder="naam ya code"/></div><button className="btn primary" onClick={processSalary} disabled={busy}>{busy?'Processing…':'Process Salary'}</button></div>
        <p className="muted" style={{margin:'6px 0'}}>Process Salary ke baad kisi employee ki <strong>Slip</strong> kholein. Slip me Extra Sundays/Nights, Holiday, Advance aur PL Loan bhar sakte hain. Per-day = Salary ÷ {MONTH_DAYS}. Weekly off + holiday paid hain, off din par aaye to Extra me jodte hain, aur {PAID_LEAVES} paid leave absent me se adjust hoti hai.</p>
        <table className="table reportTable"><thead><tr><th>Employee</th><th>Present</th><th>Late Days</th><th>OT Hrs</th><th>Basic Earned</th><th>Allowances</th><th>Extra</th><th>Deductions</th><th>Net Salary</th><th>Paid</th><th>Baaki</th><th>Status</th><th></th></tr></thead><tbody>
          {salaries.filter(x=>{const emp=employees.find(z=>String(z.id)===String(x.employee_id)); if(emp&&emp.active===false) return false; const q=salSearch.trim().toLowerCase();return !q||String(x.employee_name||'').toLowerCase().includes(q)||String(x.employee_code||'').toLowerCase().includes(q);}).map(x=>{ const c=salCtx(x.employee_id,x.salary_month||month); const m=slipMath(x,{present:x.present_days,extra_days:extraOf(x,c),holiday_days:x.holiday_days,late_cut:lateCutOf(x),advance:x.advance,pl_loan:x.pl_loan,...c}); return <tr key={x.id}><td><a href="#" title="Attendance dekhein" style={{fontWeight:600,textDecoration:'underline'}} onClick={ev=>{ev.preventDefault();openAttendance(x);}}>{x.employee_name}</a></td><td>{x.present_days}</td><td>{x.late_days||'-'}</td><td>{x.overtime_hours}</td><td>{m.basicAmt.toFixed(2)}</td><td>{Number(x.allowances||0).toFixed(2)}</td><td>{(m.extraAmt+m.otAmt).toFixed(2)}</td><td>{(m.holAmt+m.lateAmt+num(x.advance)+num(x.pl_loan)).toFixed(2)}</td><td><strong>{m.net.toFixed(2)}</strong></td>{(()=>{ const net=m.net,paid=num(x.paid_amount),bal=Math.max(0,net-paid),inproc=num(x.in_process_amount); const st=paid>0&&bal<=0.5?['Paid','#1e8e3e']:paid>0?['Partial','#d17b08']:inproc>0?['Voucher bana','#3f7edb']:['Unpaid','#c0392b']; const modes=String(x.paid_modes||'').split(', ').filter(Boolean).map(mm=>mm==='cash'?'Cash':mm==='upi'?'UPI':mm==='cheque'?'Cheque':'Bank').join(' + '); return <><td>{paid>0?money(paid):'-'}{modes&&<div className="muted" style={{fontSize:11}}>{modes}{x.last_paid_at?' · '+dmy(x.last_paid_at):''}</div>}</td><td style={bal>0.5?{color:'#c0392b',fontWeight:600}:undefined}>{bal>0.5?money(bal):'-'}</td><td><span style={{color:st[1],fontWeight:700}}>{st[0]}</span></td></>; })()}<td><button className="btn" onClick={()=>openSlipPopup(x)}>Slip</button></td></tr>; })}
          {!salaries.length&&<tr><td colSpan="13" className="muted">Is mahine ki salary abhi nahi nikli. "Process Salary" dabayein.</td></tr>}
        </tbody></table></div>
      {attView && (()=>{ const rows=attView.rows; const days=rows.reduce((a,r)=>a+(r.status==='Present'?1:r.status==='Half Day'?0.5:0),0); const halfDays=rows.filter(r=>r.status==='Half Day').length; const absDays=rows.filter(r=>r.status==='Absent').length; const lateDays=rows.filter(r=>Number(r.late_minutes)>0).length; const hrs=rows.reduce((a,r)=>a+num(r.work_hours),0); const ot=rows.reduce((a,r)=>a+num(r.overtime_hours),0);
        const dow=(d)=>{ const t=new Date(dateText(d)+'T00:00:00'); return isNaN(t)?'':t.toLocaleDateString('en-IN',{weekday:'short'}); };
        const attEmp=employees.find(z=>String(z.id)===String(attView.employee_id))||{};
        const SUN_BG='rgba(142,68,173,.18)', HOL_BG='rgba(230,126,34,.22)';
        const dayInfo=(d)=>{ const k=dateText(d); const info=offInfo(attEmp,k,offSet); if(info.startsWith('Holiday')) return {kind:'hol',label:info,bg:HOL_BG,color:'#e67e22'}; const isSun=new Date(k+'T00:00:00Z').getUTCDay()===0; if(isSun||info) return {kind:'off',label:isSun?'Sunday':info,bg:SUN_BG,color:'#b07cc6'}; return null; };
        const byDate={}; rows.forEach(r=>{ byDate[dateText(r.work_date)]=r; });
        const mp=String(attView.month||'').split('-'); const yy=Number(mp[0]), mm=Number(mp[1]);
        const dim=(yy&&mm)?new Date(yy,mm,0).getDate():0;
        const shown=[]; for(let i=1;i<=dim;i++){ const k=mp[0]+'-'+String(mm).padStart(2,'0')+'-'+String(i).padStart(2,'0'); if(byDate[k]) shown.push({row:byDate[k],key:k}); else if(dayInfo(k)) shown.push({row:null,key:k}); else if(k<=istDate(0) && (!dateText(attEmp.joining_date)||k>=dateText(attEmp.joining_date))) shown.push({row:null,key:k,absent:true}); }
        rows.forEach(r=>{ const k=dateText(r.work_date); if(!shown.some(z=>z.key===k)) shown.push({row:r,key:k}); });
        shown.sort((a,b)=>a.key<b.key?-1:1);
        const pdfAtt=()=>{
          const w=window.open('','_blank','width=900,height=720'); if(!w) return;
          const esc=(v)=>String(v==null?'':v).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
          const pc=(x)=>{ const n=Number(x.punch_count)||0; if(x.single_punch){ const h=Number(new Date(x.first_in).toLocaleString('en-GB',{hour:'numeric',hourCycle:'h23',timeZone:'Asia/Kolkata'})); if(!isNaN(h)&&h>=SINGLE_PUNCH_OUT_FROM_HOUR) return ['Punch In nahi',timeIST(x.first_in)+' (sirf Out)']; return [timeIST(x.first_in),'1 punch']; } return [timeIST(x.first_in),timeIST(x.last_out)+(n>2?' · '+n+' punches':'')]; };
          const body=shown.map(({row:x,key:k,absent})=>{ const di=dayInfo(k);
            if(!x&&absent) return `<tr class="ab"><td>${dmy(k)}</td><td>${dow(k)}</td><td colspan="6" class="rd">Absent</td></tr>`;
            if(!x) return `<tr style="background:${di.bg}"><td>${dmy(k)}</td><td>${dow(k)}</td><td colspan="6"><b>${esc(di.label)}</b></td></tr>`;
            const isAbs=x.status==='Absent'; const [pin,pout]=pc(x);
            const cls=di?'':(isAbs?'ab':(Number(x.late_minutes)>0?'lt':'ok'));
            return `<tr class="${cls}"${di?` style="background:${di.bg}"`:''}><td>${dmy(x.work_date)}</td><td>${dow(x.work_date)}</td><td>${esc(pin)}</td><td>${esc(pout)}</td><td>${esc(x.status)}${di?' ('+esc(di.label)+')':''}</td><td>${x.late_ok?'Late OK':lateText(x.late_minutes)}</td><td>${hm(x.work_hours)}</td><td>${hm(x.overtime_hours)}</td></tr>`; }).join('');
          const title='Attendance_'+String(attView.name||'').replace(/[^A-Za-z0-9]+/g,'_')+'_'+attView.month;
          w.document.write(`<html><head><title>${esc(title)}</title><style>
            @page{margin:10mm} body{font-family:Arial,Helvetica,sans-serif;padding:10px;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}
            h2{margin:0 0 2px} .m{color:#555;font-size:12px;margin-bottom:6px} .s{font-size:13px;margin:8px 0 10px}
            table{border-collapse:collapse;width:100%;font-size:12px} th,td{border:1px solid #bbb;padding:5px 6px;text-align:left}
            th{background:#0b3361;color:#fff} tr.ab td{background:#f8d7d3} tr.lt td{background:#fbe9e7} tr.ok td{background:#e3f1e5} .rd{color:#c0392b;font-weight:700}
            tr{page-break-inside:avoid}
          </style></head><body>
            <h2>${esc(attView.name)} · Attendance</h2><div class="m">${esc(attView.code)} · ${esc(attView.month)}</div>
            <div class="s">Present: <b>${days}</b> din${halfDays>0?' (Half Day: <b>'+halfDays+'</b>)':''}${absDays>0?' · Absent (kam ghante): <b>'+absDays+'</b>':''} · Late: <b>${lateDays}</b> din · Work: <b>${hm(hrs)==='-'?'0 min':hm(hrs)}</b> · OT: <b>${hm(ot)==='-'?'0 min':hm(ot)}</b></div>
            <table><thead><tr><th>Date</th><th>Din</th><th>Punch In</th><th>Punch Out</th><th>Status</th><th>Late</th><th>Work Hrs</th><th>OT Hrs</th></tr></thead><tbody>${body}</tbody></table>
            <script>window.onload=()=>window.print()</script></body></html>`);
          w.document.close();
        };
        return <div className="modal"><div className="modalbox" style={{maxWidth:1040,width:'min(1040px,100%)'}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12}}><div><h2 style={{margin:0}}>{attView.name} · {attPop==='salary'?'Salary':'Attendance'}</h2><div className="muted">{attView.code} · {attView.month}</div></div><div style={{display:'flex',gap:8,alignItems:'center'}}>{attPop==='attendance'&&<button className="btn" title="Is mahine ki attendance PDF me (print window me 'Save as PDF' chunein)" onClick={pdfAtt}>⬇ PDF</button>}<button className="btn" onClick={()=>{setAttView(null);setSlip(null);setAttPop('attendance');}}>Close</button></div></div>
          <div className="tabs" style={{margin:'12px 0 4px'}}><button className={'btn'+(attPop==='attendance'?' primary':'')} onClick={()=>setAttPop('attendance')}>Attendance</button><button className={'btn'+(attPop==='salary'?' primary':'')} onClick={showAttSalary}>Salary</button></div>
          {attPop==='salary' ? (slip ? renderSlip() : <div className="muted" style={{padding:'18px 4px'}}>{attView.salaryChecked?'Is mahine ki salary abhi process nahi hui. HR > Salary me "Process Salary" chalayein.':'Loading…'}</div>) : <>
          {error && <div className="error" style={{marginTop:10}}>{error}</div>}
          <div className="muted" style={{margin:'10px 0'}}>Present: <strong>{days}</strong> din{halfDays>0&&<> (Half Day: <strong>{halfDays}</strong>)</>}{absDays>0&&<> · Absent (kam ghante): <strong>{absDays}</strong></>} · Late: <strong>{lateDays}</strong> din · Work: <strong>{hm(hrs)==='-'?'0 min':hm(hrs)}</strong> · OT: <strong>{hm(ot)==='-'?'0 min':hm(ot)}</strong></div>
          <div className="tableWrap" style={{maxHeight:'60vh',overflow:'auto'}}><table className="table reportTable"><thead><tr><th>Date</th><th>Din</th><th>Punch In</th><th>Punch Out</th><th>Status</th><th>Late</th><th>Work Hrs</th><th>OT Hrs</th><th></th></tr></thead><tbody>
            {shown.map(({row:x,key:k,absent})=>{ const di=dayInfo(k);
              if(!x&&absent) return <tr key={k} style={{background:'rgba(192,57,43,.16)'}}><td>{dmy(k)}</td><td style={{color:'#e74c3c',fontWeight:700}}>{dow(k)}</td><td colSpan="7" style={{color:'#e74c3c',fontWeight:700}}>Absent</td></tr>;
              if(!x) return <tr key={k} style={{background:di.bg}}><td>{dmy(k)}</td><td style={{color:di.color,fontWeight:700}}>{dow(k)}</td><td colSpan="7" style={{color:di.color,fontWeight:700}}>{di.label}</td></tr>;
              const isAbs=x.status==='Absent'; const tint=di?{background:di.bg}:(isAbs?{background:'rgba(192,57,43,.16)'}:rowTint(x));
              return <tr key={x.id||k} style={tint}><td>{dmy(x.work_date)}</td><td style={di?{color:di.color,fontWeight:700}:undefined}>{dow(x.work_date)}</td><td style={inTone(x)}>{punchCells(x,timeIST).inCell}</td><td>{punchCells(x,timeIST).outCell}</td><td style={isAbs&&!di?{color:'#e74c3c',fontWeight:700}:inTone(x)}>{x.status}{di&&<span style={{color:di.color,fontWeight:600}}> ({di.label})</span>}</td><td style={Number(x.late_minutes)>0?{color:'#c0392b',fontWeight:600}:(x.late_ok?{color:'#1e8e3e',fontWeight:600}:undefined)}>{x.late_ok?'Late OK':lateText(x.late_minutes)}</td><td>{hm(x.work_hours)}</td><td>{hm(x.overtime_hours)}</td><td style={{whiteSpace:'nowrap',position:'sticky',right:0,background:'var(--card,#fff)',boxShadow:'-6px 0 6px -6px rgba(0,0,0,.18)'}}>{Number(x.late_minutes)>0 && <button className="btn" title="Thoda late hai to maaf karein (late mark hat jayega)" onClick={()=>lateOk(x,true)}>OK</button>}{x.late_ok && <button className="btn" title="Late mark wapas lagayein" onClick={()=>lateOk(x,false)}>Wapas late</button>}</td></tr>; })}
            {!shown.length && <tr><td colSpan="9" className="muted">{attView.loading?'Loading…':'Is mahine ki attendance nahi mili.'}</td></tr>}
          </tbody></table></div>
          </>}
        </div></div>; })()}
      {slip && !attView && <div className="modal"><div className="modalbox" style={{maxWidth:720}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12}}><div><h2 style={{margin:0}}>Salary Slip</h2><div className="muted">{slip.employee_code} · {slip.department||'-'} · {slip.location||'-'}</div></div><button className="btn" onClick={()=>setSlip(null)}>Close</button></div>
          {renderSlip()}
        </div></div>}
    </>}
  </div>;
}
