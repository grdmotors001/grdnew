'use client';
import { useEffect, useState } from 'react';
import { get } from '../lib/api';
import { NAV_GROUPS, SHOWROOM_SECTIONS, groupForKey, labelFor, buildNavGroups, VOUCHER_SHORTCUTS, VOUCHER_PAGE_FOR } from '../lib/menu';
import { THEMES, useTheme } from '../lib/theme';
import { ChatWidget } from './ChatWidget';
import { MenuSearch } from './MenuSearch';
import { QuickAccess } from './QuickAccess';
import { HelpButton } from './HelpButton';
import { enableTableSort } from '../lib/tableSort';
import { Field } from './ui';
import { HRTabContext, HR_TABS } from './hrTabContext';
import {
  LayoutDashboard, Building2, Users, Package, BatteryCharging, Landmark, HandCoins,
  FlaskConical, Wrench, UserCog, Sliders, Banknote, ShoppingCart, Factory,
  Truck, Receipt, Car, BookOpen, Warehouse, Store, Boxes, ClipboardList, FileText,
  BarChart3, Wallet, Gift, Calendar, Key, Database, LogOut, ChevronLeft, ChevronRight,
  Palette, CreditCard, Settings2, MessageCircle, Star,
} from 'lucide-react';

// Lookup used to resolve an admin-picked icon name (stored as a plain
// string on a NavTab, see lib/menu.js NAV_ICON_NAMES) back to the actual
// lucide-react component, for custom sidebar tabs.
const ICON_BY_NAME = {
  LayoutDashboard, Building2, Users, Package, BatteryCharging, Landmark, HandCoins,
  FlaskConical, Wrench, UserCog, Sliders, Banknote, ShoppingCart, Factory,
  Truck, Receipt, Car, BookOpen, Warehouse, Store, Boxes, ClipboardList, FileText,
  BarChart3, Wallet, Gift, Calendar, Key, Database, Palette, CreditCard, Settings2,
  MessageCircle,
};

// Icon per menu key — mirrors MENU's grouping in lib/menu.js so the sidebar
// (collapsed or expanded) always has a matching icon for every item.

const GROUP_ICONS = {
  Masters: Sliders,
  Vouchers: BookOpen,
  Factory: Factory,
  Battery: BatteryCharging,
  'Sales & Billing': Receipt,
  Expenses: Wallet,
  Cashier: Wallet,
  Accounts: CreditCard,
  Inventory: Warehouse,
  HR: Users,
  Reports: BarChart3,
  System: Settings2,
};

const ICONS = {
  dealer: Building2, party: Users, product: Package, 'chassis-master': Car, 'battery-maker': BatteryCharging,
  rto: Landmark, financer: HandCoins, 'production-formula': FlaskConical, mechanic: Wrench,
  user: UserCog, 'option-setting': Sliders, bank: Banknote, colour: Palette,
  'purchase-bills': ShoppingCart, 'billing-pending-sales': Wallet, 'production-voucher': Factory, 'delivery-challan': Truck,
  'tax-invoice': Receipt, 'old-rickshaw': Car, 'battery-delivery-challan': BatteryCharging,
  'journal-stock': BookOpen, 'cash-at-dealer': Wallet, 'cashier-pending': Wallet, 'cashier-approved': Wallet, 'cashier-paid': Wallet, 'cashier-handover': Wallet, 'cashier-all-receipts': Wallet, 'cashier-receipt': Wallet, 'showroom-stock': Warehouse, 'dealer-cash-receipt': Wallet,
  'repair-service-voucher': Wrench, 'old-rickshaw-challan': Truck, 'rc-fee-voucher': ClipboardList, 'vahan-inventory': ClipboardList,
  'closing-stock-premises': Warehouse, 'closing-stock-dealers': Store, 'closing-stock-battery-dealers': BatteryCharging, 'activity-log': ClipboardList, 'closing-stock-raw': Boxes,
  'stock-ledger-premises': ClipboardList, 'stock-ledger-dealers': ClipboardList,
  'loan-workflow': ClipboardList, 'loan-application-view': ClipboardList,
  'purchase-register': FileText, 'production-register': FileText, 'delivery-challan-register': FileText,
  'sale-register': BarChart3, 'gst-register': FileText, 'hypothecation-register': FileText, 'vehicle-no-register': FileText, 'sale-record': FileText,
  'payment-receivable-report': Wallet, 'subsidy-report': Gift, ledger: BookOpen,
  'day-book': Calendar, 'ledger-v': BookOpen, password: Key,
  'backup-restore': Database, 'hr-attendance': Users, 'my-salary': UserCog, punch: Users, profile: UserCog,
  'nav-settings': Settings2,
};

// Jin sidebar tabs par click karte hi pehle dashboard khulta hai (header me sabse pehla 'Dashboard' button).
const GROUP_DASH = { Masters: 'masters-dashboard', Vouchers: 'vouchers-dashboard', Factory: 'factory-dashboard', Battery: 'battery-dashboard', 'Sales & Billing': 'sales-dashboard', Expenses: 'expenses-dashboard' , Sales: 'sales-dashboard', Cashier: 'cashier-dashboard', Accounts: 'accounts-dashboard', Inventory: 'inventory-dashboard', Reports: 'reports-dashboard', System: 'system-dashboard' };

function NavItem({ icon: Icon, label, active, collapsed, onClick }) {
  return (<button
      className={'navbtn' + (active ? ' active' : '')}
      onClick={onClick}
      title={collapsed ? label : undefined}
    >
      <Icon size={17} className="navicon" />
      {!collapsed && <span>{label}</span>}
    </button>
  );
}

export function Shell({ active, setActive, user, onLogout, children, employeeMode = false }) {
  const [collapsed, setCollapsed] = useState(false);
  // Hover mode: sidebar stays slim and opens while the mouse is over it.
  const [hoverMode, setHoverMode] = useState(false);
  const [hovering, setHovering] = useState(false);
  const mini = collapsed && !(hoverMode && hovering);
  const { themeId, changeTheme } = useTheme();
  const [showPalette, setShowPalette] = useState(false);
  const [pendingTheme, setPendingTheme] = useState(themeId);
  const [mobileMenu, setMobileMenu] = useState(false);
  useEffect(() => enableTableSort(), []);
  const [quickOpen, setQuickOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profile, setProfile] = useState({});
  const [myAttendance, setMyAttendance] = useState(null);
  const [attendanceMonth, setAttendanceMonth] = useState(new Date().toISOString().slice(0,7));
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  // Admin-configured tabs from Menu / Tabs Settings, if any have been set
  // up (Setup > Menu / Tabs Settings). Falls back to the static NAV_GROUPS
  // layout from lib/menu.js until an admin actually creates one.
  const [customTabs, setCustomTabs] = useState(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [notificationCount, setNotificationCount] = useState(0);
  // App se Punch In/Out sirf unhe jinki Location kisi active outlet se match karti hai (server bhi yehi check karta hai).
  const [punchAllowed, setPunchAllowed] = useState(false);
  const [hrTab, setHrTab] = useState('dashboard');
  const [myPhoto, setMyPhoto] = useState('');
  // Sidebar / header avatar me apni profile photo (My Profile se). Photo badalne par turant update.
  useEffect(() => {
    if (user?.is_dealer) return;
    let alive = true;
    get('/auth/me', { noClientCache: true }).then((d) => { if (alive) setMyPhoto((d?.user || d)?.profile_photo || ''); }).catch(() => {});
    const onChange = (e) => setMyPhoto(e?.detail || '');
    window.addEventListener('grd-photo-changed', onChange);
    return () => { alive = false; window.removeEventListener('grd-photo-changed', onChange); };
  }, []);
  useEffect(() => {
    if (user?.is_dealer) return;
    get('/hr/punch-status', { noClientCache: true }).then((d) => setPunchAllowed(!!(d?.linked && d.outlet))).catch(() => setPunchAllowed(false));
  }, []);
  useEffect(() => {
    get('/nav-config').then((d) => setCustomTabs(d?.custom ? d.tabs : null)).catch(() => setCustomTabs(null));
  }, []);
  useEffect(() => {
    let cancelled = false;
    const loadNotifications = () => get('/notifications', { noClientCache: true })
      .then((d) => { if (!cancelled) setNotificationCount(Array.isArray(d?.notifications) ? d.notifications.filter(x => !x.is_read).length : 0); })
      .catch(() => { if (!cancelled) setNotificationCount(0); });
    loadNotifications();
    const timer = window.setInterval(loadNotifications, 30000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, []);
  const builtNav = buildNavGroups(customTabs);
  const navGroups = { ...builtNav.groups };
  // Ye options ab menu me nahi dikhte (Stock Ledger - with Dealers ki zarurat nahi).
  const HIDDEN_NAV_KEYS = ['stock-ledger-dealers'];
  for (const g of Object.keys(navGroups)) navGroups[g] = (navGroups[g] || []).filter(([k]) => !HIDDEN_NAV_KEYS.includes(k));
  const iconByGroup = { ...builtNav.iconByGroup };
  const isAdmin = !!user?.is_super_user || String(user?.department || '').trim().toLowerCase() === 'admin';
  if (isAdmin && !Object.values(navGroups).flat().some(([key]) => key === 'loan-application-view')) {
    const targetGroup = navGroups['Sales & Billing'] ? 'Sales & Billing' : 'Loan Applications';
    navGroups[targetGroup] = [...(navGroups[targetGroup] || []), ['loan-application-view', 'Loan Application']];
  }

  if (!user?.is_dealer && !Object.values(navGroups).flat().some(([key]) => key === 'my-salary')) {
    const tg = navGroups['System'] ? 'System' : (navGroups['HR'] ? 'HR' : Object.keys(navGroups)[0]);
    if (tg) navGroups[tg] = [...navGroups[tg], ['my-salary', 'My Salary']];
  }

  if (!user?.is_dealer && !Object.values(navGroups).flat().some(([key]) => key === 'punch')) {
    const tg = navGroups['System'] ? 'System' : (navGroups['HR'] ? 'HR' : Object.keys(navGroups)[0]);
    if (tg) navGroups[tg] = [...navGroups[tg], ['punch', 'Punch In/Out']];
  }

  // Employee login (koi module right nahi): sirf apne kaam ke tab. Rights wale users ko unke rights ke hisaab se tab milte rehte hain.
  if (employeeMode) {
    for (const k of Object.keys(navGroups)) delete navGroups[k];
    navGroups['Mera Kaam'] = [['punch', 'Punch In/Out'], ['my-salary', 'My Salary'], ['profile', 'My Profile']];
    iconByGroup['Mera Kaam'] = Users;
  }

  // Company Details aur User Master ab System group me (HR me nahi).
  if (!employeeMode) {
    const MOVE_TO_SYSTEM = ['company', 'user'];
    const moved = [];
    for (const k of Object.keys(navGroups)) {
      if (k === 'System') continue;
      const keep = [];
      for (const it of navGroups[k]) (MOVE_TO_SYSTEM.includes(it[0]) ? moved : keep).push(it);
      navGroups[k] = keep;
    }
    if (moved.length) {
      moved.sort((a, b) => MOVE_TO_SYSTEM.indexOf(a[0]) - MOVE_TO_SYSTEM.indexOf(b[0]));
      const sysExisting = (navGroups['System'] || []).filter(([key]) => !MOVE_TO_SYSTEM.includes(key));
      navGroups['System'] = [...moved, ...sysExisting];
      if (!iconByGroup['System']) iconByGroup['System'] = 'Settings2';
    }
  }

  // Outlet ke bina wale employee/staff ko Punch In/Out option dikhana hi nahi.
  if (!punchAllowed) {
    for (const k of Object.keys(navGroups)) navGroups[k] = navGroups[k].filter(([key]) => key !== 'punch');
  }

  if (navGroups['Reports'] && !Object.values(navGroups).flat().some(([key]) => key === 'vehicle-no-register')) {
    const list = [...navGroups['Reports']];
    const at = list.findIndex(([key]) => key === 'hypothecation-register');
    list.splice(at >= 0 ? at + 1 : list.length, 0, ['vehicle-no-register', 'Vehicle No.']);
    navGroups['Reports'] = list;
  }

  useEffect(() => { setPendingTheme(themeId); }, [themeId]);

  const openProfile = () => {
    let saved = null;
    try { saved = JSON.parse(window.localStorage.getItem('grd_profile') || 'null'); } catch {}
    setProfile(saved || {});
    setProfileOpen(true);
    setAttendanceLoading(true);
    get('/hr/me?month='+attendanceMonth).then(setMyAttendance).catch(()=>setMyAttendance(null)).finally(()=>setAttendanceLoading(false));
    setMobileMenu(false);
  };
  // Chat page ki bottom bar se aaya hua action (Search / Menu / Profile) Home par khol do.
  useEffect(() => {
    let a = null;
    try { a = window.sessionStorage.getItem('grd_after_nav'); window.sessionStorage.removeItem('grd_after_nav'); } catch {}
    if (a === 'quick' || a === 'search') setQuickOpen(true);
    else if (a === 'menu') setMobileMenu(true);
    else if (a === 'profile') openProfile();
  }, []);

  const selectMenu = (key) => { setActive(key); setMobileMenu(false); if (!hoverMode) setCollapsed(false); setQuickOpen(false); };

  const selectTheme = (id) => setPendingTheme(id);
  const applySelectedTheme = () => { changeTheme(pendingTheme); setShowPalette(false); };

  // Remember the collapsed/expanded state across reloads.
  useEffect(() => {
    const saved = window.localStorage.getItem('ebill_sidebar_collapsed');
    if (saved === '1') setCollapsed(true);
    if (window.localStorage.getItem('ebill_sidebar_hover') === '1') setHoverMode(true);
  }, []);
  const toggleCollapsed = () => {
    setCollapsed((c) => {
      window.localStorage.setItem('ebill_sidebar_collapsed', !c ? '1' : '0');
      return !c;
    });
  };

  const toggleHover = () => {
    const next = !hoverMode;
    setHoverMode(next);
    setHovering(false);
    try { window.localStorage.setItem('ebill_sidebar_hover', next ? '1' : '0'); } catch {}
    if (next !== collapsed) toggleCollapsed();
  };

  const initial = (user?.username || '?').charAt(0).toUpperCase();
  const foundGroup = Object.entries(navGroups).find(([, items]) => items.some(([key]) => key === active))?.[0];
  // Group ka naam menu settings me badla ho (jaise 'Sales & Billing' -> 'Sales') to bhi dashboard wahi group dikhaye jo sidebar me hai.
  const dashGroup = Object.entries(GROUP_DASH).find(([g, k]) => k === active && navGroups[g])?.[0] || Object.entries(GROUP_DASH).find(([, k]) => k === active)?.[0];
  const activeGroup = employeeMode ? (active === 'dashboard' ? 'Dashboard' : 'Mera Kaam') : dashGroup ? dashGroup : active === 'vehicle-no-register' ? 'Reports' : customTabs
    ? (foundGroup || 'Dashboard')
    : (foundGroup || groupForKey(active));
  const groupItems = activeGroup === 'Dashboard' ? [] : (navGroups[activeGroup] || []);
  // Admin users must retain the full staff sidebar after a fresh login/session restore.
  // Some legacy user rows have department=Admin but is_super_user=false and/or an empty allowed_modules list.
  // Mobile: header me sub-menu strip tabhi hoti hai jab ye teen me se koi ek ho (neeche JSX ki chain jaisi hi shart).
  const hasHeaderStrip = !employeeMode && (active === 'hr-attendance' || activeGroup === 'Showroom' || (activeGroup !== 'Dashboard' && groupItems.length > 0));
  const isAdminUser = !!user?.is_super_user || String(user?.department || '').trim().toLowerCase() === 'admin';
  // Voucher tab keys (v-*) follow the permission of the page they open.
  // 'my-salary' har staff user ko dikhti hai (server sirf usi ki apni salary deta hai).
  const canOpen = (key) => key === 'my-salary' || key === 'punch' || (employeeMode && key === 'profile') || (user?.allowed_modules || []).includes(VOUCHER_PAGE_FOR[key] || key);
  const allowedFor = (items) => isAdminUser ? items : items.filter(([key]) => key === 'loan-application-view' ? String(user?.department || '').trim().toLowerCase() === 'admin' : canOpen(key));
  // Help me dikhane ke liye shortcuts: voucher F-keys sirf wahi jo is user ko dikhte hain.
  const helpSections = [
    { title: 'Search & Navigation', rows: [
      ['Ctrl|K', 'Menu search kholo (kisi bhi option ko naam se dhoondo)'],
      ['/', 'Menu search kholo (jab koi box khula na ho)'],
      ['↑|↓', 'Search results me upar / neeche'],
      ['Enter', 'Chuna hua option kholo'],
      ['Esc', 'Search saaf karo / band karo'],
    ] },
    { title: 'Voucher shortcuts', rows: Object.entries(VOUCHER_SHORTCUTS)
      .filter(([, key]) => (navGroups['Vouchers'] || []).some(([k]) => k === key) && (isAdminUser || canOpen(key)))
      .sort(([a], [b]) => Number(a.slice(1)) - Number(b.slice(1)))
      .map(([fk, key]) => [fk, labelFor(key).replace(/^F\d+\s*·\s*/, '')]) },
    { title: 'Forms', rows: [
      ['Enter', 'Production Formula: raw material ki agli line add karo'],
      ['Esc', 'Table me edit cancel karo'],
    ] },
  ];
  // Search ke liye: jo options is user ko dikhte hain wahi (group ke naam ke saath).
  const searchItems = [{ key: 'dashboard', label: 'Dashboard', group: '' }].concat(
    Object.entries(navGroups).flatMap(([group, items]) => allowedFor(items).map(([key, label]) => ({ key, label, group })))
  );

  // Voucher keyboard shortcuts: F1..F9 (only for vouchers this user can open, and
  // only if the Vouchers tab is actually visible in the sidebar).
  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      const key = VOUCHER_SHORTCUTS[e.key];
      if (!key) return;
      const visible = (navGroups['Vouchers'] || []).some(([k]) => k === key);
      if (!visible || !(isAdminUser || canOpen(key))) return;
      e.preventDefault(); // stop browser Help/Find/Refresh etc.
      selectMenu(key);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="app">
      <style>{`
        .showroomModuleStrip{display:flex;align-items:stretch;gap:8px;overflow-x:auto;padding:4px 2px}
        .showroomModuleGroup{display:flex;flex-direction:column;gap:3px;flex:0 0 auto}
        .showroomModuleLabel{font-size:9px;font-weight:900;text-transform:uppercase;letter-spacing:.5px;color:#6b7c90;padding:0 5px}
        .showroomModuleItems{display:flex;gap:3px}
        .showroomModuleItems .moduleStripItem{white-space:nowrap}
        @media(max-width:900px){.showroomModuleStrip{max-width:100%;padding-bottom:5px}.showroomModuleGroup{min-width:max-content}}
      `}</style>
      <div className="mobileAdminTop">{!employeeMode && <button onClick={() => setMobileMenu(true)} aria-label="Open menu">☰</button>}<div><strong>G.R.D. MOTORS</strong><small>eBill Management System</small></div></div>
      {mobileMenu && <button className="mobileMenuBackdrop" aria-label="Close menu" onClick={() => setMobileMenu(false)} />}
      {profileOpen && <div className="modal"><div className="modalbox profileBox" style={{maxWidth:760}}><div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12}}><div><h2>My Staff Profile</h2><p className="muted">Profile and monthly attendance in one place.</p></div><button type="button" className="btn" onClick={()=>setProfileOpen(false)}>Close</button></div><div className="card" style={{marginTop:14}}><div style={{display:'flex',gap:16,alignItems:'center',flexWrap:'wrap'}}>{myAttendance?.employee?.photo_url ? <img src={myAttendance.employee.photo_url} alt="Staff" style={{width:76,height:76,borderRadius:18,objectFit:'cover',border:'1px solid var(--border)'}}/> : <div className="sidebarAvatar" style={{width:76,height:76,fontSize:28}}>{initial}</div>}<div><h3 style={{margin:0}}>{myAttendance?.employee?.name || user?.username}</h3><div className="muted">{myAttendance?.employee?.designation || user?.department || 'Staff'} · {myAttendance?.employee?.employee_code || 'Employee'}</div><div style={{marginTop:6}}>Date of Joining: <strong>{myAttendance?.employee?.joining_date || 'Not added'}</strong></div></div></div></div>{myAttendance?.employee ? <><div className="formgrid" style={{marginTop:14}}><Field label="Mobile No." value={myAttendance.employee.mobile||user?.mobile||'-'} onChange={()=>{}} disabled /><Field label="Department" value={myAttendance.employee.department||'-'} onChange={()=>{}} disabled /><Field label="Designation" value={myAttendance.employee.designation||'-'} onChange={()=>{}} disabled /><Field label="Date of Joining" value={myAttendance.employee.joining_date||'-'} onChange={()=>{}} disabled /></div><div className="toolbar" style={{marginTop:16}}><div className="field"><label>Attendance Month</label><input type="month" value={attendanceMonth} onChange={async e=>{const m=e.target.value;setAttendanceMonth(m);setAttendanceLoading(true);try{setMyAttendance(await get('/hr/me?month='+m))}catch(err){}finally{setAttendanceLoading(false)}}}/></div></div><div className="formgrid" style={{marginTop:8}}>{[['Present','Present'],['Late','Late'],['Overtime','OT'],['Absent','Absent']].map(([label,key])=>{const a=myAttendance.attendance||[];const val=key==='Present'?a.filter(x=>x.status==='Present').length:key==='Late'?a.filter(x=>Number(x.late_minutes||0)>0).length:key==='OT'?a.reduce((s,x)=>s+Number(x.overtime_hours||0),0).toFixed(2):a.filter(x=>x.status==='Absent').length;return <div className="card" key={key}><div className="muted">{label}</div><strong style={{fontSize:22}}>{val}</strong></div>})}</div><div className="card tableWrap" style={{marginTop:14}}><table className="table reportTable"><thead><tr><th>Date</th><th>In</th><th>Out</th><th>Status</th><th>Late</th><th>OT</th></tr></thead><tbody>{(myAttendance.attendance||[]).map(x=><tr key={x.work_date}><td>{x.work_date}</td><td>{x.first_in||'-'}</td><td>{x.last_out||'-'}</td><td>{x.status}</td><td>{Number(x.late_minutes||0)} min</td><td>{Number(x.overtime_hours||0).toFixed(2)} hr</td></tr>)}</tbody></table></div></> : <div className="error" style={{marginTop:14}}>{myAttendance?.message || 'HR profile not linked yet.'}</div>}<div className="actions" style={{marginTop:18}}><button type="button" className="btn danger" onClick={()=>{setProfileOpen(false);onLogout();}}>Log Out</button><button type="button" className="btn" onClick={()=>setProfileOpen(false)}>Close</button></div></div></div>}
      <aside onMouseEnter={() => setHovering(true)} onMouseLeave={() => setHovering(false)} className={'sidebar' + (mini ? ' collapsed' : '') + (hoverMode && hovering ? ' hovering' : '') + (mobileMenu ? ' mobile-open' : '')}>
        <div className="brand">
          {mini
            ? <div className="brandMark"><Car size={24} strokeWidth={2.4} /></div>
            : <div className="brandLogo"><img src="/grd-logo.png" alt="G.R.D. Motors" /></div>}
          {!mini && (
            <div className="brandActions">
              <div className="themePaletteWrap">
                <button className="themeColorButton" onClick={() => setShowPalette(v => !v)} title="Themes" aria-label="Open themes"><Palette size={14}/></button>
                {showPalette && <div className="themeChooser" role="dialog" aria-label="Choose theme">
                  {THEMES.map(theme => <button
  key={theme.id}
  type="button"
  className={'themeCard'+(pendingTheme===theme.id?' selected':'')}
  style={{background:`linear-gradient(90deg, ${theme.colors.primary} 0 33.333%, ${theme.colors.accent} 33.333% 66.666%, ${theme.colors.bg} 66.666% 100%)`}}
  title={theme.name}
  aria-label={theme.name}
  onClick={() => { changeTheme(theme.id); setPendingTheme(theme.id); setShowPalette(false); }}
/>)}
                </div>}
              </div>
              <button className="sidebarHoverBtn" onClick={toggleHover} aria-pressed={hoverMode} title={hoverMode ? 'Turn off hover mode' : 'Hover mode: mouse le jaane par sidebar khulega'}>{hoverMode ? '◉' : '○'} Hover</button>
              <button className="sidebarToggle" onClick={toggleCollapsed} title="Collapse">
                <ChevronLeft size={15} />
              </button>
            </div>
          )}
        </div>
        {mini && (
          <>
            <div className="themePaletteWrap">
              <button className="themeColorButton" onClick={() => setShowPalette(v => !v)} title="Themes" aria-label="Open themes"><Palette size={14}/></button>
              {showPalette && <div className="themeChooser themeChooserCollapsed" role="dialog" aria-label="Choose theme">
                {THEMES.map(theme => <button
  key={theme.id}
  type="button"
  className={'themeCard'+(pendingTheme===theme.id?' selected':'')}
  style={{background:`linear-gradient(90deg, ${theme.colors.primary} 0 33.333%, ${theme.colors.accent} 33.333% 66.666%, ${theme.colors.bg} 66.666% 100%)`}}
  title={theme.name}
  aria-label={theme.name}
  onClick={() => { changeTheme(theme.id); setPendingTheme(theme.id); setShowPalette(false); }}
/>)}
              </div>}
            </div>
            <button className="sidebarHoverBtn iconOnly" onClick={toggleHover} aria-pressed={hoverMode} title={hoverMode ? 'Turn off hover mode' : 'Hover mode: mouse le jaane par sidebar khulega'}>{hoverMode ? '◉' : '○'}</button>
            <button className="sidebarExpand" onClick={toggleCollapsed} title="Expand"><ChevronRight size={15}/></button>
          </>
        )}

        {!mini && <MenuSearch items={searchItems} onPick={selectMenu} variant="dark" recentKey="grd_admin_recent_menu" />}
        <nav className="sidebarNav">
          <NavItem
            icon={LayoutDashboard}
            label="Dashboard"
            active={active === 'dashboard'}
            collapsed={mini}
            onClick={() => selectMenu('dashboard')}
          />
          {employeeMode && (navGroups['Mera Kaam'] || []).map(([key, label]) => {
            const ItemIcon = key === 'punch' ? Calendar : key === 'my-salary' ? Wallet : UserCog;
            return <NavItem key={key} icon={ItemIcon} label={label} active={active === key} collapsed={mini} onClick={() => selectMenu(key)} />;
          })}
          {!employeeMode && Object.entries(navGroups).map(([group, items]) => {
            const allowed = allowedFor(items);
            // Group me user ke liye ek bhi option allow na ho to group sidebar se poora hide.
            if (!allowed.length) return null;
            const GroupIcon = ICON_BY_NAME[iconByGroup[group]] || GROUP_ICONS[group] || FileText;
            const firstKey = allowed[0]?.[0];
            return (
              <div className="navGroupHead" key={group}>
                <button
                  className={'navGroupButton' + (activeGroup === group ? ' active' : '')}
                  title={mini ? group : undefined}
                  onClick={() => {
                    // HR: sidebar tab dabate hi HR dashboard khulta hai.
                    if (group === 'HR') setHrTab('dashboard');
                    // Masters / Vouchers: sidebar tab dabate hi hamesha unka dashboard khulta hai (header me alag Dashboard tab nahi).
                    const target = GROUP_DASH[group]
                      ? GROUP_DASH[group]
                      : activeGroup === group && allowed.some(([key]) => key === active)
                      ? active
                      : group === 'HR' && allowed.some(([key]) => key === 'hr-attendance')
                        ? 'hr-attendance'
                        : firstKey;
                    if (target) selectMenu(target);
                  }}
                >
                  <GroupIcon size={18} />
                  {!mini && <span>{group}</span>}
                </button>
              </div>
            );
          })}
        </nav>
        <div className="sidebarFooter">
          {/* Desktop only: header ke icons (help / chat / notifications) yahan neeche left me. Mobile me topbar wale hi chalte hain. */}
          <div className="sidebarActions">
            <HelpButton sections={helpSections} />
            <button type="button" className="grdHeaderIcon" title="Office Chat" onClick={() => setChatOpen((v) => !v)}><MessageCircle size={18} /></button>
            <button type="button" className="grdHeaderIcon" title={notificationCount > 0 ? String(notificationCount) + ' unread notifications' : 'Notifications'} onClick={() => selectMenu('notifications')}>
              <span aria-hidden="true">🔔</span>{notificationCount > 0 && <span>{notificationCount > 99 ? '99+' : notificationCount}</span>}
            </button>
          </div>
          <div className="sidebarAvatar" style={myPhoto ? { padding: 0, overflow: 'hidden' } : undefined}>{myPhoto ? <img src={myPhoto} alt="" style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover', display: 'block' }} /> : initial}</div>
          {!mini && (
            <div className="sidebarFooterInfo">
              <strong>{user?.username}</strong>
              <button onClick={onLogout}>Log Out</button>
            </div>
          )}
          {mini && (
            <button className="sidebarLogoutIcon" onClick={onLogout} title="Log Out">
              <LogOut size={16} />
            </button>
          )}
        </div>
      </aside>
      <main className={'main' + (collapsed ? ' mainCollapsed' : '')}>
        <div className={'top grdTopHeader' + (active === 'dashboard' ? ' isHome' : '') + (!hasHeaderStrip && active !== 'dashboard' ? ' noStrip' : '')}>
          <div className="topTitleBlock grdTopTitle">
            <div className="title">{active === 'dashboard' ? 'Dashboard' : activeGroup}</div>
            <div className="subtitle">{active === 'dashboard' ? 'Admin Overview' : dashGroup ? 'Dashboard' : labelFor(active)} · {user?.username} · {user?.is_super_user ? 'Super User' : (user?.department || 'Staff')}</div>
          </div>
          {employeeMode ? null : active === 'hr-attendance' ? (
            <div className="moduleStrip" aria-label="HR Attendance & Salary">
              {HR_TABS.filter(([key]) => key !== 'dashboard').map(([key, label]) => (
                <button key={key} type="button"
                  className={'moduleStripItem' + (hrTab === key ? ' active' : '')}
                  onClick={() => setHrTab(key)}>
                  {label}
                </button>
              ))}
            </div>
          ) : activeGroup === 'Showroom' ? (
            <div className="moduleStrip showroomModuleStrip" aria-label="Showroom">
              {SHOWROOM_SECTIONS.map(section => {
                const items = allowedFor(section.items);
                if (!items.length) return null;
                return (
                  <div className="showroomModuleGroup" key={section.label}>
                    <div className="showroomModuleLabel">{section.label}</div>
                    <div className="showroomModuleItems">
                      {items.map(([key, label]) => (
                        <button key={key} type="button"
                          className={'moduleStripItem' + (active === key ? ' active' : '')}
                          onClick={() => selectMenu(key)}>
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : activeGroup !== 'Dashboard' && groupItems.length > 0 ? (
            <div className="moduleStrip" aria-label={activeGroup}>
              {allowedFor(groupItems).map(([key, label]) => (
                <button key={key} type="button"
                  className={'moduleStripItem' + (active === key ? ' active' : '')}
                  onClick={() => selectMenu(key)}>
                  {label}
                </button>
              ))}
            </div>
          ) : null}
          <div className={'grdHeaderActions' + (active === 'dashboard' ? '' : ' hideMobileNotHome')}>
            <HelpButton sections={helpSections} />
            <button type="button" className="grdHeaderIcon" title="Office Chat" onClick={() => { if (window.innerWidth <= 700) window.location.href = '/chat'; else setChatOpen((v) => !v); }}><MessageCircle size={18} /></button>
            <button type="button" className="grdHeaderIcon" title={notificationCount > 0 ? String(notificationCount) + ' unread notifications' : 'Notifications'} onClick={() => selectMenu('notifications')}>
              <span aria-hidden="true">🔔</span>{notificationCount > 0 && <span>{notificationCount > 99 ? '99+' : notificationCount}</span>}
            </button>
            <div className="grdHeaderUser"><div className="grdHeaderAvatar" style={myPhoto ? { padding: 0, overflow: 'hidden' } : undefined}>{myPhoto ? <img src={myPhoto} alt="" style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover', display: 'block' }} /> : initial}</div><strong>{user?.username || 'admin'}</strong><span>⌄</span></div>
          </div>
        </div>
        <div className={employeeMode ? 'employeeBottomPad' : undefined}><HRTabContext.Provider value={{ tab: hrTab, setTab: setHrTab }}>{children}</HRTabContext.Provider></div>
      </main>
      {employeeMode && <nav className={'adminBottomNav adminBottomNavForce' + (punchAllowed ? '' : ' cols4')} aria-label="Employee bottom navigation">
        <button type="button" className={active === 'dashboard' ? 'active' : ''} onClick={() => selectMenu('dashboard')}>
          <LayoutDashboard size={18} /><small>Home</small>
        </button>
        {punchAllowed && <button type="button" className={active === 'punch' ? 'active' : ''} onClick={() => selectMenu('punch')}>
          <span style={{fontSize:18,lineHeight:1}}>⏱</span><small>Punch</small>
        </button>}
        <button type="button" className={active === 'my-salary' ? 'active' : ''} onClick={() => selectMenu('my-salary')}>
          <span style={{fontSize:18,lineHeight:1}}>₹</span><small>Salary</small>
        </button>
        <button type="button" className={active === 'profile' ? 'active' : ''} onClick={() => selectMenu('profile')}>
          <Users size={18} /><small>Profile</small>
        </button>
        <button type="button" className={mobileMenu ? 'active' : ''} onClick={() => setMobileMenu(v => !v)}>
          <span style={{fontSize:18,lineHeight:1}}>☰</span><small>Menu</small>
        </button>
      </nav>}
      {!employeeMode && <nav className="adminBottomNav adminBottomNavForce" aria-label="Staff bottom navigation">
        <button type="button" className={active === 'dashboard' ? 'active' : ''} onClick={() => selectMenu('dashboard')}>
          <LayoutDashboard size={18} /><small>Home</small>
        </button>
        <button type="button" className={quickOpen ? 'active' : ''} onClick={() => { setMobileMenu(false); setQuickOpen((v) => !v); }}>
          <Star size={18} /><small>Quick</small>
        </button>
        <button type="button" onClick={() => setMobileMenu(v => !v)}>
          <span style={{fontSize:18,lineHeight:1}}>☰</span><small>Menu</small>
        </button>
        <button type="button" onClick={() => { window.location.href = '/chat'; }}>
          <MessageCircle size={18} /><small>Chat</small>
        </button>
        <button type="button" className={profileOpen ? 'active' : ''} onClick={openProfile}>
          <Users size={18} /><small>Profile</small>
        </button>
      </nav>}
      {!employeeMode && <QuickAccess open={quickOpen} onClose={() => setQuickOpen(false)} items={searchItems} onPick={selectMenu} storageKey={'grd_quick_access_v1_' + (user?.username || '')} iconFor={(k) => ICONS[k] || (k === 'dashboard' ? LayoutDashboard : FileText)} />}
      {!employeeMode && <ChatWidget open={chatOpen} onOpenChange={setChatOpen} />}
    </div>
  );
}
