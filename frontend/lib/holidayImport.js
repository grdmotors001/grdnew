import * as XLSX from 'xlsx';

// Holiday list Excel/CSV se: columns Date | Holiday (naam) | Location (khali / All / Sab = sab locations).
const clean = (v) => String(v ?? '').trim();
const pad = (n) => String(n).padStart(2, '0');
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

function valid(y, m, d) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : '';
}

function toISO(v) {
  if (typeof v === 'number' && Number.isFinite(v)) {
    if (v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000).toISOString().slice(0, 10); // Excel serial date
    return '';
  }
  const t = clean(v);
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return valid(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) { let y = +m[3]; if (y < 100) y += 2000; return valid(y, +m[2], +m[1]); }
  m = t.match(/^(\d{1,2})[\s-]+([A-Za-z]{3,})[\s,.-]+(\d{2,4})$/);
  if (m && MON[m[2].slice(0, 3).toLowerCase()]) { let y = +m[3]; if (y < 100) y += 2000; return valid(y, MON[m[2].slice(0, 3).toLowerCase()], +m[1]); }
  return '';
}

const isAll = (t) => /^(|all|all locations?|sab|sab locations?|\*)$/i.test(t);

export function parseHolidayFile(buf) {
  const wb = XLSX.read(buf, { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws) throw new Error('File me koi sheet nahi mili.');
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
  let dc = 0, nc = 1, lc = 2, start = 0;
  for (let i = 0; i < Math.min(aoa.length, 8); i++) {
    const cells = (aoa[i] || []).map((c) => clean(c).toLowerCase());
    const d = cells.findIndex((c) => /^(date|tarikh|tareekh|din)/.test(c));
    if (d >= 0) {
      const n = cells.findIndex((c, idx) => idx !== d && /(holiday|name|naam|occasion|festival)/.test(c));
      const l = cells.findIndex((c) => /(location|outlet|jagah)/.test(c));
      dc = d; nc = n >= 0 ? n : (d === 0 ? 1 : 0); lc = l >= 0 ? l : -1; start = i + 1;
      break;
    }
  }
  const rows = [], errors = [];
  for (let i = start; i < aoa.length; i++) {
    const r = aoa[i] || [];
    if (!r.some((c) => clean(c))) continue;
    const date = toISO(r[dc]), name = clean(r[nc]), locRaw = lc >= 0 ? clean(r[lc]) : '';
    if (!date) { errors.push(`Line ${i + 1}: date samajh nahi aayi (${clean(r[dc]) || 'khali'})`); continue; }
    if (!name) { errors.push(`Line ${i + 1}: holiday ka naam khali hai`); continue; }
    rows.push({ holiday_date: date, name, location: isAll(locRaw) ? '' : locRaw });
  }
  return { rows, errors };
}

export function downloadHolidaySample() {
  const ws = XLSX.utils.aoa_to_sheet([
    ['Date', 'Holiday', 'Location'],
    ['08-11-2026', 'Diwali', 'All'],
    ['10-11-2026', 'Vishkarma Puja', 'All'],
    ['26-01-2027', 'Republic Day', 'Bhajanpura'],
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Holidays');
  XLSX.writeFile(wb, 'holiday-sample.xlsx');
}
