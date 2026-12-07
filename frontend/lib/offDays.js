// Weekly off (department ke hisaab se, default Sunday) aur holiday (sab ya kisi location ke liye) ka hisaab.
export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function offDaysFor(emp, settings) {
  const rows = (settings && settings.weekly_off) || [];
  const dept = String((emp && emp.department) || '').trim().toLowerCase();
  const hit = rows.find(r => String(r.department).trim().toLowerCase() === dept) || rows.find(r => r.department === '*');
  return String(hit ? hit.days : '0').split(',').filter(x => x !== '');
}

// '' (kaam ka din) | 'Weekly Off' | 'Holiday: <naam>'
export function offInfo(emp, dateStr, settings) {
  const d = String(dateStr || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return '';
  const loc = String((emp && emp.location) || '').trim().toLowerCase();
  const hol = ((settings && settings.holidays) || []).find(h => String(h.holiday_date).slice(0, 10) === d && (!String(h.location || '').trim() || String(h.location).trim().toLowerCase() === loc));
  if (hol) return 'Holiday: ' + hol.name;
  const dow = new Date(d + 'T00:00:00Z').getUTCDay();
  return offDaysFor(emp, settings).includes(String(dow)) ? 'Weekly Off' : '';
}

// Weekly off ke 2 din pehle aur 2 din baad bhi (kaam ke din) koi punch nahi (absent) ho, to wo weekly off paid nahi —
// use Absent hi ginte hain. presentDates = jin dino punch hai ('YYYY-MM-DD'). Off din par aaya ho to ye rule nahi lagta (wo Extra hai).
// Sirf wahi weekly off jinke aage-peeche ke 2-2 din usi mahine me hain aur aaj tak ke hain (aage ka data nahi hota).
export function lostWeeklyOffs(emp, month, presentDates, settings, opts) {
  const [y, m] = String(month || '').split('-').map(Number);
  const out = new Set();
  if (!y || !m) return out;
  const pad = (n) => String(n).padStart(2, '0');
  const n = new Date(y, m, 0).getDate();
  const today = (opts && opts.today) || '9999-12-31';
  const jd = String((opts && opts.joinDate) || '').slice(0, 10);
  const present = presentDates instanceof Set ? presentDates : new Set(presentDates || []);
  const key = (i) => `${y}-${pad(m)}-${pad(i)}`;
  const isSun = (k) => new Date(k + 'T00:00:00Z').getUTCDay() === 0;
  const isOff = (k) => isSun(k) || !!offInfo(emp, k, settings);
  const isAbsent = (k) => !isOff(k) && !present.has(k) && k <= today && !(jd && k < jd);
  for (let i = 3; i <= n - 2; i++) {
    const k = key(i);
    const info = offInfo(emp, k, settings);
    if (String(info).startsWith('Holiday')) continue; // holiday paid hi rehti hai
    if (!(isSun(k) || info)) continue; // weekly off nahi
    if (present.has(k) || k > today) continue;
    if ([i - 2, i - 1, i + 1, i + 2].every((j) => isAbsent(key(j)))) out.add(k);
  }
  return out;
}
