// SP Register + Challan Register (GRD manual sale sheet) aur CHFPL Repo sheet ka import.
// Module key: sp-register. Import sirf Admin kar sakta hai (route me isAdmin check).
//
// Tables (live Old Rickshaw tables ko ye chhedta nahi):
//   sp_register    : SALE DETAIL sheet ki HAR row (SOLD / CASH / LOAN / CANCELLED / RETURN / bina vehicle wali bhi)
//   repo_register  : REPO NEW sheet ki rows (CHFPL repo). CUSTOMER NAME = repo hone wala purana customer, kabhi overwrite nahi hota.
// Links:
//   sp_register.repo_id        : ye sale kis repo ke BAAD hui (same vehicle, repo date <= sale date)
//   repo_register.prev_sale_id : repo hone wale customer ko gaadi kis sale se mili (pehle Ledger no. se, nahi to vehicle + date se)
import { pool, num } from "./common";

export const SP_MODULE = "sp-register";

// ---------- helpers ----------
const clean = (v: any) => (v === undefined || v === null ? "" : String(v).replace(/\s+/g, " ").trim());
const isDash = (s: string) => /^[-–—._\/\\\s]*$/.test(s);
const nk = (k: any) => String(k ?? "").toUpperCase().replace(/\s+/g, " ").trim();

function mapRow(r: any) {
  const o: any = {};
  for (const k of Object.keys(r || {})) o[nk(k)] = r[k];
  return o;
}
function pick(o: any, ...names: string[]) {
  for (const n of names) {
    const v = o[nk(n)];
    if (v !== undefined && v !== null && clean(v) !== "") return v;
  }
  return null;
}
const txt = (o: any, ...names: string[]) => {
  const s = clean(pick(o, ...names));
  return isDash(s) ? "" : s;
};

// Excel serial number ya dd/mm/yyyy, dd-mm-yy, yyyy-mm-dd text -> "YYYY-MM-DD" (galat/out-of-range -> null)
function toDate(v: any): string | null {
  if (v === undefined || v === null || v === "") return null;
  const okYear = (y: number) => y >= 2015 && y <= 2030;
  const fmt = (y: number, m: number, d: number) => {
    if (!okYear(y) || m < 1 || m > 12 || d < 1 || d > 31) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return dt.toISOString().slice(0, 10);
  };
  if (typeof v === "number") {
    if (v < 20000 || v > 80000) return null;
    const dt = new Date(Math.round((v - 25569) * 86400 * 1000));
    return fmt(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }
  const s = clean(v);
  if (/^\d{5}$/.test(s)) return toDate(Number(s));
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return fmt(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-\/. ](\d{1,2})[-\/. ](\d{2,4})$/);
  if (m) {
    let y = +m[3];
    if (y < 100) y += 2000;
    return fmt(y, +m[2], +m[1]);
  }
  return null;
}

// Amount: number ya "68,000" text. "-" / khali -> null (galat), 0 nahi.
function toNum(v: any): number | null {
  if (v === undefined || v === null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = clean(v).replace(/[₹,\s]/g, "");
  if (!s || isDash(s)) return null;
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

const vKey = (v: any) => clean(v).toUpperCase().replace(/[^A-Z0-9]/g, "");
const VEHICLE_OK = /^[A-Z]{2}\d{1,2}[A-Z]{1,3}\d{3,4}$/;
const validVehicle = (k: string) => VEHICLE_OK.test(k);

// "ER-15/65" (sale sheet) aur "ER/15-65" (repo sheet) dono -> "15-65"
const LEDGER_RE = /ER\s*[-\/]?\s*(\d{1,3})\s*[-\/]\s*(\d{1,4})/i;
function ledgerKey(v: any): string | null {
  const m = clean(v).match(LEDGER_RE);
  return m ? `${Number(m[1])}-${Number(m[2])}` : null;
}

function saleType(raw: string, dealer: string, salesman: string, customer: string) {
  const R = raw.toUpperCase(), D = dealer.toUpperCase(), S = salesman.toUpperCase(), C = customer.toUpperCase();
  if (/CANCEL/.test(R) || /CANCEL/.test(S) || /CANCEL/.test(D) || C === "CANCELLED") return "CANCELLED";
  if (/RETURN/.test(R) || /^RETURN/.test(D)) return "RETURN";
  if (ledgerKey(raw)) return "LOAN";
  if (/CASH/.test(R)) return "CASH";
  if (/SOLD/.test(R)) return "SOLD";
  return R && !isDash(R) ? "OTHER" : "BLANK";
}
const REAL_SALE = new Set(["CASH", "SOLD", "LOAN", "OTHER", "BLANK"]);

function parseSp(sp: string) {
  const m = sp.match(/SP[-\s]*(\d+)\s*\/\s*(\d+)/i);
  return m ? { a: Number(m[1]), b: Number(m[2]) } : { a: null, b: null };
}

// ---------- schema ----------
let ready: Promise<void> | null = null;
export function ensureSpRegisterSchema(): Promise<void> {
  if (!ready) ready = ensureOnce().catch((e) => { ready = null; throw e; });
  return ready;
}
async function ensureOnce() {
  await pool.query(`CREATE TABLE IF NOT EXISTS repo_register (
    id bigserial PRIMARY KEY, row_key text, seq integer, src_row integer, repo_date date, dealer_name text, model_name text, colour text,
    vehicle_no text, vehicle_key text, chassis_no text, ledger_no text, ledger_key text, customer_name text, repo_fe text, branch text,
    status text, loan_no text, factory_slip text, vehicle_value numeric, loan_amount numeric, total_received numeric, loan_date date,
    resale_date date, resale_amount numeric, prev_sale_id bigint, prev_sale_link text, import_batch text, source text NOT NULL DEFAULT 'IMPORT',
    created_at timestamptz NOT NULL DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS sp_register (
    id bigserial PRIMARY KEY, row_key text, seq integer, srl text, sp_no text, sp_a integer, sp_b integer, vehicle_no text, vehicle_key text,
    challan_no text, challan_date date, dealer_name text, salesman text, sale_date date, sale_type text, sale_raw text, customer_name text,
    sale_value numeric, loan_amount numeric, balance_amount numeric, do_number text, ledger_no text, ledger_key text, remark text,
    chassis_no text, battery_name text, charger text, mat text, jack text, centre_lock text, big_mirror text, colour text, toolkit text,
    stepney text, out_name text, flags text NOT NULL DEFAULT '', repo_id bigint, vehicle_from_ledger boolean NOT NULL DEFAULT false,
    import_batch text, source text NOT NULL DEFAULT 'IMPORT', created_at timestamptz NOT NULL DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS sp_register_import (
    id bigserial PRIMARY KEY, batch text, file_name text, imported_by text, sale_rows integer, repo_rows integer, stats jsonb,
    created_at timestamptz NOT NULL DEFAULT now())`);
  for (const q of [
    "CREATE INDEX IF NOT EXISTS sp_register_vehicle_idx ON sp_register(vehicle_key)",
    "CREATE INDEX IF NOT EXISTS sp_register_challan_idx ON sp_register(challan_no)",
    "CREATE INDEX IF NOT EXISTS sp_register_sp_idx ON sp_register(sp_no)",
    "CREATE INDEX IF NOT EXISTS sp_register_ledger_idx ON sp_register(ledger_key)",
    "CREATE INDEX IF NOT EXISTS repo_register_vehicle_idx ON repo_register(vehicle_key)",
    "CREATE INDEX IF NOT EXISTS repo_register_ledger_idx ON repo_register(ledger_key)",
  ]) await pool.query(q);
}

// ---------- parse + link (preview aur commit dono yahi use karte hain) ----------
type Sale = any;
type Repo = any;

function prepareRepo(rows: any[], batch: string): Repo[] {
  const out: Repo[] = [];
  (rows || []).forEach((raw, i) => {
    const o = mapRow(raw);
    const vno = txt(o, "VEHICLE NO");
    const vk = vKey(vno);
    const customer = txt(o, "CUSTOMER NAME");
    if (!vno && !customer) return; // poori khali row
    const ledger = txt(o, "LEDGER NO");
    out.push({
      row_key: "R:" + (out.length + 1), seq: out.length + 1, src_row: num(pick(o, "SRC ROW")) || i + 2,
      repo_date: toDate(pick(o, "REPO DATE")), dealer_name: txt(o, "DEALER"), model_name: txt(o, "MODAL", "MODEL"), colour: txt(o, "COLOUR"),
      vehicle_no: vno, vehicle_key: validVehicle(vk) ? vk : "", chassis_no: txt(o, "CHASSIS NO"), ledger_no: ledger, ledger_key: ledgerKey(ledger),
      customer_name: customer, repo_fe: txt(o, "REPO FE"), branch: txt(o, "BRANCH"), status: txt(o, "STATUS").toUpperCase(),
      loan_no: txt(o, "LOAN NO"), factory_slip: txt(o, "FACTORY SLIP NO."), vehicle_value: toNum(pick(o, "VEHICLE VALUE")),
      loan_amount: toNum(pick(o, "LOAN AMT")), total_received: toNum(pick(o, "TOTAL RECEIVED AMT")), loan_date: toDate(pick(o, "LOAN DATE")),
      resale_date: toDate(pick(o, "RESALE DATE")), resale_amount: toNum(pick(o, "RESALE/SALE AMT")),
      prev_sale_idx: null, prev_sale_link: null, import_batch: batch,
    });
  });
  return out;
}

function prepareSales(rows: any[], batch: string): Sale[] {
  const out: Sale[] = [];
  (rows || []).forEach((raw) => {
    const o = mapRow(raw);
    const hasAny = Object.values(o).some((v) => clean(v) !== "");
    if (!hasAny) return;
    const vno = txt(o, "VEHICLE NO");
    const vk0 = vKey(vno);
    const saleRaw = clean(pick(o, "SALE"));
    const dealer = txt(o, "DELAER", "DEALER");
    const salesman = txt(o, "SALES MAN", "SALESMAN");
    const customer = txt(o, "CUSTUMER", "CUSTOMER");
    const type = saleType(saleRaw, dealer, salesman, customer);
    let spNo = clean(pick(o, "RECORD")).replace(/\s*-\s*$/, "").trim();
    if (isDash(spNo)) spNo = "";
    const sp = parseSp(spNo);
    const chRaw = pick(o, "CHALLAN");
    const challanNo = chRaw === null ? "" : typeof chRaw === "number" ? String(Math.round(chRaw)) : (isDash(clean(chRaw)) ? "" : clean(chRaw));
    const ledgerSrc = ledgerKey(saleRaw) ? saleRaw : txt(o, "OLD LEDGER");
    const saleDateRaw = pick(o, "SALE DATE");
    const valueRaw = pick(o, "SALE VALUE");
    out.push({
      row_key: "S:" + (out.length + 1), seq: out.length + 1, srl: clean(pick(o, "SRL")), sp_no: spNo, sp_a: sp.a, sp_b: sp.b,
      vehicle_no: vno, vehicle_key: validVehicle(vk0) ? vk0 : "", challan_no: challanNo, challan_date: toDate(pick(o, "CH. DATE")),
      dealer_name: dealer, salesman, sale_date: toDate(saleDateRaw), sale_type: type, sale_raw: saleRaw, customer_name: customer.toUpperCase() === "CANCELLED" ? "" : customer,
      sale_value: toNum(valueRaw), loan_amount: toNum(pick(o, "LOAN")), balance_amount: toNum(pick(o, "BALANCE")),
      do_number: txt(o, "DO NUMBER"), ledger_no: ledgerSrc ? clean(ledgerSrc) : "", ledger_key: ledgerKey(ledgerSrc),
      remark: txt(o, "REMARK"), chassis_no: txt(o, "CHASSIS"), battery_name: txt(o, "BATTERY NAME"), charger: txt(o, "CHARGER"), mat: txt(o, "MAT"),
      jack: txt(o, "JACK"), centre_lock: txt(o, "CENTRE LOCK"), big_mirror: txt(o, "BIG MIRROR"), colour: txt(o, "COLOUR"), toolkit: txt(o, "TOOLKIT"),
      stepney: txt(o, "STEPNEY"), out_name: txt(o, "OUT NAME"),
      _saleDateRaw: saleDateRaw, _valueRaw: valueRaw,
      flags: "", repo_idx: null, vehicle_from_ledger: false, import_batch: batch,
    });
  });
  return out;
}

function linkAndFlag(sales: Sale[], repos: Repo[]) {
  // Repo index: vehicle -> repo list (date ke hisaab se), ledger -> repo list
  const repoByVeh = new Map<string, number[]>();
  const repoByLed = new Map<string, number[]>();
  repos.forEach((r, i) => {
    if (r.vehicle_key) (repoByVeh.get(r.vehicle_key) || repoByVeh.set(r.vehicle_key, []).get(r.vehicle_key)!).push(i);
    if (r.ledger_key) (repoByLed.get(r.ledger_key) || repoByLed.set(r.ledger_key, []).get(r.ledger_key)!).push(i);
  });
  for (const l of repoByVeh.values()) l.sort((a, b) => (repos[a].repo_date || "9999").localeCompare(repos[b].repo_date || "9999"));

  // 1) vehicle no. galat/khali ho par Ledger no. repo se milta ho -> vehicle repo se le lo
  let filledFromLedger = 0;
  for (const s of sales) {
    if (s.vehicle_key || !s.ledger_key || !REAL_SALE.has(s.sale_type)) continue;
    const c = repoByLed.get(s.ledger_key);
    if (c && c.length) {
      const r = repos[c[0]];
      if (r.vehicle_key) { s.vehicle_key = r.vehicle_key; s.vehicle_from_ledger = true; filledFromLedger++; if (!s.vehicle_no) s.vehicle_no = r.vehicle_no; }
    }
  }

  // 2) Resale link: sale kis repo ke BAAD hui (same vehicle, repo_date <= sale_date)
  let resaleLinked = 0;
  for (const s of sales) {
    if (!s.vehicle_key || !REAL_SALE.has(s.sale_type) || !s.sale_date) continue;
    const list = repoByVeh.get(s.vehicle_key);
    if (!list) continue;
    let pick = -1;
    for (const i of list) { const d = repos[i].repo_date; if (d && d <= s.sale_date) pick = i; }
    if (pick >= 0) { s.repo_idx = pick; resaleLinked++; }
  }

  // 3) Repo ka prev sale: pehle Ledger no. se, nahi to same vehicle ki last real sale (repo date se pehle)
  const salesByVeh = new Map<string, number[]>();
  const salesByLed = new Map<string, number[]>();
  sales.forEach((s, i) => {
    if (!REAL_SALE.has(s.sale_type)) return;
    if (s.vehicle_key) (salesByVeh.get(s.vehicle_key) || salesByVeh.set(s.vehicle_key, []).get(s.vehicle_key)!).push(i);
    if (s.ledger_key) (salesByLed.get(s.ledger_key) || salesByLed.set(s.ledger_key, []).get(s.ledger_key)!).push(i);
  });
  let prevByLedger = 0, prevByVehicle = 0;
  for (const r of repos) {
    const byL = r.ledger_key ? salesByLed.get(r.ledger_key) : null;
    if (byL && byL.length) { r.prev_sale_idx = byL[byL.length - 1]; r.prev_sale_link = "ledger"; prevByLedger++; continue; }
    const byV = r.vehicle_key ? salesByVeh.get(r.vehicle_key) : null;
    if (byV && byV.length) {
      let best = -1;
      for (const i of byV) { const d = sales[i].sale_date; if (!r.repo_date || (d && d <= r.repo_date)) best = i; }
      if (best >= 0) { r.prev_sale_idx = best; r.prev_sale_link = "vehicle"; prevByVehicle++; }
    }
  }

  // 4) Review flags (row import hoti hai, bas "Review" mark milta hai)
  const byFlag: Record<string, number> = {};
  const addFlag = (s: Sale, f: string) => { s.flags = s.flags ? s.flags + "," + f : f; byFlag[f] = (byFlag[f] || 0) + 1; };
  for (const s of sales) {
    if (s.sale_type === "CANCELLED") continue;
    if (!s.vehicle_key) addFlag(s, "NO_VEHICLE");
    if (REAL_SALE.has(s.sale_type)) {
      if (!s.customer_name) addFlag(s, "NO_CUSTOMER");
      if (!s.sale_date) addFlag(s, "NO_SALE_DATE");
      const vr = clean(s._valueRaw);
      if (vr && !isDash(vr) && s.sale_value === null) addFlag(s, "BAD_AMOUNT");
    }
    if (!s.sp_no) addFlag(s, "NO_SP");
  }
  return { filledFromLedger, resaleLinked, prevByLedger, prevByVehicle, byFlag };
}

export function prepareImport(body: any) {
  const batch = new Date().toISOString().replace(/[-:T.Z]/g, "").slice(0, 14);
  const sales = prepareSales(body?.sale_rows || [], batch);
  const repos = prepareRepo(body?.repo_rows || [], batch);
  const link = linkAndFlag(sales, repos);

  const byType: Record<string, number> = {};
  for (const s of sales) byType[s.sale_type] = (byType[s.sale_type] || 0) + 1;
  const soldCount = new Map<string, number>();
  for (const s of sales) if (REAL_SALE.has(s.sale_type) && s.vehicle_key) soldCount.set(s.vehicle_key, (soldCount.get(s.vehicle_key) || 0) + 1);
  const multi = [...soldCount.entries()].filter(([, n]) => n > 1);
  const review = sales.filter((s) => s.flags);
  const stats = {
    batch,
    sale_rows: sales.length,
    by_type: byType,
    with_challan: sales.filter((s) => s.challan_no).length,
    with_sp: sales.filter((s) => s.sp_no).length,
    repo_rows: repos.length,
    vehicles_sold_multiple_times: multi.length,
    max_times_sold: multi.reduce((m, [, n]) => Math.max(m, n), 0),
    resale_linked_to_repo: link.resaleLinked,
    repo_prev_sale_by_ledger: link.prevByLedger,
    repo_prev_sale_by_vehicle: link.prevByVehicle,
    vehicle_filled_from_ledger: link.filledFromLedger,
    review_rows: review.length,
    review_by_flag: link.byFlag,
    review_sample: review.slice(0, 25).map((s) => ({ seq: s.seq, sp_no: s.sp_no, vehicle_no: s.vehicle_no, customer_name: s.customer_name, sale_type: s.sale_type, flags: s.flags })),
  };
  return { sales, repos, stats };
}

// ---------- bulk insert ----------
async function bulkInsert(client: any, table: string, cols: string[], rows: any[][], returning = "") {
  const out: any[] = [];
  const per = Math.max(1, Math.floor(30000 / cols.length));
  for (let i = 0; i < rows.length; i += per) {
    const chunk = rows.slice(i, i + per);
    const args: any[] = [];
    const ph = chunk.map((r) => "(" + r.map((v) => { args.push(v === undefined ? null : v); return "$" + args.length; }).join(",") + ")").join(",");
    const res = await client.query(`INSERT INTO ${table} (${cols.map((c) => '"' + c + '"').join(",")}) VALUES ${ph}${returning ? " RETURNING " + returning : ""}`, args);
    if (returning) out.push(...res.rows);
  }
  return out;
}

const REPO_COLS = ["row_key", "seq", "src_row", "repo_date", "dealer_name", "model_name", "colour", "vehicle_no", "vehicle_key", "chassis_no", "ledger_no", "ledger_key",
  "customer_name", "repo_fe", "branch", "status", "loan_no", "factory_slip", "vehicle_value", "loan_amount", "total_received", "loan_date", "resale_date", "resale_amount", "import_batch"];
const SALE_COLS = ["row_key", "seq", "srl", "sp_no", "sp_a", "sp_b", "vehicle_no", "vehicle_key", "challan_no", "challan_date", "dealer_name", "salesman", "sale_date", "sale_type",
  "sale_raw", "customer_name", "sale_value", "loan_amount", "balance_amount", "do_number", "ledger_no", "ledger_key", "remark", "chassis_no", "battery_name", "charger", "mat",
  "jack", "centre_lock", "big_mirror", "colour", "toolkit", "stepney", "out_name", "flags", "repo_id", "vehicle_from_ledger", "import_batch"];

export async function importPreview(body: any) {
  await ensureSpRegisterSchema();
  const { stats } = prepareImport(body);
  const ex = await pool.query("SELECT (SELECT count(*) FROM sp_register WHERE source='IMPORT')::int AS sp, (SELECT count(*) FROM repo_register WHERE source='IMPORT')::int AS repo");
  return { ok: true, preview: true, stats, existing: ex.rows[0] };
}

export async function importCommit(body: any, a: any) {
  await ensureSpRegisterSchema();
  const { sales, repos, stats } = prepareImport(body);
  if (!sales.length) throw new Error("SALE DETAIL sheet me koi row nahi mili.");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Dobara import: pichhla import replace hota hai (duplicate nahi banta).
    await client.query("DELETE FROM sp_register WHERE source='IMPORT'");
    await client.query("DELETE FROM repo_register WHERE source='IMPORT'");
    const repoIds = await bulkInsert(client, "repo_register", REPO_COLS, repos.map((r) => REPO_COLS.map((c) => r[c])), "id,row_key");
    const repoIdByKey = new Map<string, number>(repoIds.map((x: any) => [x.row_key, Number(x.id)]));
    const repoIdByIdx = repos.map((r) => repoIdByKey.get(r.row_key) ?? null);
    sales.forEach((s) => { s.repo_id = s.repo_idx === null ? null : repoIdByIdx[s.repo_idx]; });
    const saleIds = await bulkInsert(client, "sp_register", SALE_COLS, sales.map((s) => SALE_COLS.map((c) => s[c])), "id,row_key");
    const saleIdByKey = new Map<string, number>(saleIds.map((x: any) => [x.row_key, Number(x.id)]));
    const upd = repos.map((r, i) => (r.prev_sale_idx === null ? null : { rid: repoIdByIdx[i], sid: saleIdByKey.get(sales[r.prev_sale_idx].row_key), link: r.prev_sale_link })).filter((x: any) => x && x.rid && x.sid);
    if (upd.length) {
      await client.query(
        "UPDATE repo_register r SET prev_sale_id=u.sid, prev_sale_link=u.link FROM (SELECT unnest($1::bigint[]) AS rid, unnest($2::bigint[]) AS sid, unnest($3::text[]) AS link) u WHERE r.id=u.rid",
        [upd.map((x: any) => x.rid), upd.map((x: any) => x.sid), upd.map((x: any) => x.link)]
      );
    }
    await client.query("INSERT INTO sp_register_import(batch,file_name,imported_by,sale_rows,repo_rows,stats) VALUES($1,$2,$3,$4,$5,$6::jsonb)",
      [stats.batch, String(body?.file_name || "").slice(0, 200), a?.username || null, sales.length, repos.length, JSON.stringify({ ...stats, review_sample: undefined })]);
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
  return { ok: true, committed: true, stats };
}

// ---------- list ----------
export async function spRegisterList(req: Request, a: any, admin: boolean) {
  await ensureSpRegisterSchema();
  const u = new URL(req.url);
  const view = u.searchParams.get("view") === "challan" ? "challan" : "sp";
  const type = clean(u.searchParams.get("type")).toUpperCase();
  const search = clean(u.searchParams.get("search"));
  const flag = u.searchParams.get("flag") === "1";
  const from = u.searchParams.get("from"), to = u.searchParams.get("to");
  const csv = String(u.searchParams.get("export") || "").toLowerCase() === "csv";
  const limit = csv ? 20000 : Math.min(500, Math.max(1, Number(u.searchParams.get("limit")) || 100));
  const offset = csv ? 0 : Math.max(0, Number(u.searchParams.get("offset")) || 0);

  const args: any[] = [];
  const w: string[] = [];
  if (view === "challan") w.push("s.challan_no <> ''");
  if (type && type !== "ALL") { args.push(type); w.push("s.sale_type=$" + args.length); }
  if (flag) w.push("s.flags <> ''");
  if (from) { args.push(from); w.push("COALESCE(s.sale_date,s.challan_date) >= $" + args.length + "::date"); }
  if (to) { args.push(to); w.push("COALESCE(s.sale_date,s.challan_date) <= $" + args.length + "::date"); }
  if (search) {
    args.push("%" + search + "%");
    const p = "$" + args.length;
    w.push(`(s.vehicle_no ILIKE ${p} OR s.vehicle_key ILIKE ${p} OR s.sp_no ILIKE ${p} OR s.challan_no ILIKE ${p} OR s.customer_name ILIKE ${p} OR s.dealer_name ILIKE ${p} OR s.ledger_no ILIKE ${p} OR s.do_number ILIKE ${p} OR s.salesman ILIKE ${p})`);
  }
  const where = w.length ? "WHERE " + w.join(" AND ") : "";
  const order = view === "challan"
    ? "ORDER BY NULLIF(regexp_replace(s.challan_no,'\\D','','g'),'')::numeric NULLS LAST, s.seq"
    : "ORDER BY s.seq";
  const total = await pool.query(`SELECT count(*)::int AS n FROM sp_register s ${where}`, args);
  const rows = await pool.query(
    `SELECT s.*, r.repo_date AS repo_date, r.customer_name AS repo_customer
       FROM sp_register s LEFT JOIN repo_register r ON r.id=s.repo_id
       ${where} ${order} LIMIT ${limit} OFFSET ${offset}`, args);
  if (csv) {
    const { csvResponse } = await import("./common");
    return csvResponse(rows.rows.map((x: any) => ({
      SEQ: x.seq, SP_NO: x.sp_no, VEHICLE_NO: x.vehicle_no, CHALLAN_NO: x.challan_no, CHALLAN_DATE: x.challan_date, DEALER: x.dealer_name, SALESMAN: x.salesman,
      SALE_DATE: x.sale_date, TYPE: x.sale_type, CUSTOMER: x.customer_name, SALE_VALUE: x.sale_value, LOAN: x.loan_amount, BALANCE: x.balance_amount,
      DO_NUMBER: x.do_number, LEDGER: x.ledger_no, REMARK: x.remark, REVIEW: x.flags,
    })), (view === "challan" ? "Challan_Register" : "SP_Register") + ".csv");
  }
  const sum = await pool.query(
    `SELECT sale_type, count(*)::int AS n, count(*) FILTER (WHERE flags<>'')::int AS review, count(*) FILTER (WHERE challan_no<>'')::int AS challans FROM sp_register GROUP BY sale_type`);
  const by_type: Record<string, number> = {};
  let totalAll = 0, review = 0, challans = 0;
  for (const r of sum.rows) { by_type[r.sale_type] = r.n; totalAll += r.n; review += r.review; challans += r.challans; }
  const last = await pool.query("SELECT batch,file_name,imported_by,created_at,sale_rows,repo_rows FROM sp_register_import ORDER BY id DESC LIMIT 1");
  return Response.json({
    rows: rows.rows, total: total.rows[0].n, limit, offset, view,
    summary: { total: totalAll, by_type, review, challans, last_import: last.rows[0] || null },
    can_import: admin,
  });
}

// ---------- vehicle history ----------
export async function vehicleHistory(req: Request) {
  await ensureSpRegisterSchema();
  const u = new URL(req.url);
  const key = vKey(u.searchParams.get("vehicle"));
  if (!key) return Response.json({ error: "Vehicle no. do." }, { status: 400 });
  const sp = await pool.query("SELECT * FROM sp_register WHERE vehicle_key=$1 ORDER BY sale_date NULLS LAST, seq", [key]);
  const rp = await pool.query("SELECT * FROM repo_register WHERE vehicle_key=$1 ORDER BY repo_date NULLS LAST, seq", [key]);
  const events: any[] = [];
  for (const r of rp.rows) events.push({ kind: "REPO", date: r.repo_date, customer: r.customer_name, dealer: r.dealer_name, status: r.status, ledger_no: r.ledger_no, amount: r.resale_amount, resale_date: r.resale_date, loan_no: r.loan_no, id: r.id });
  for (const s of sp.rows) events.push({ kind: s.sale_type === "CANCELLED" || s.sale_type === "RETURN" ? s.sale_type : "SALE", date: s.sale_date || s.challan_date, customer: s.customer_name, dealer: s.dealer_name, sale_type: s.sale_type, sp_no: s.sp_no, challan_no: s.challan_no, ledger_no: s.ledger_no, amount: s.sale_value, loan: s.loan_amount, balance: s.balance_amount, flags: s.flags, id: s.id, repo_id: s.repo_id });
  events.sort((x, y) => String(x.date || "9999").localeCompare(String(y.date || "9999")));
  const real = events.filter((e) => e.kind === "SALE" && e.customer);
  const last = [...events].reverse().find((e) => e.kind === "SALE" || e.kind === "REPO");
  const current_owner = last ? (last.kind === "REPO" ? "(Repo — resale pending)" : last.customer || "—") : "—";
  const first = events.find((e) => (e.kind === "SALE" && e.customer) || e.kind === "REPO");
  return Response.json({
    vehicle_key: key, vehicle_no: (sp.rows[0]?.vehicle_no || rp.rows[0]?.vehicle_no || key),
    original_customer: first?.customer || "", current_owner,
    times_sold: real.length, times_repo: rp.rows.length, events,
  });
}

// ---------- Old Rickshaw Inventory ke liye: har gaadi ka latest challan no. + date ----------
export async function latestChallans() {
  await ensureSpRegisterSchema();
  const r = await pool.query(
    `SELECT DISTINCT ON (vehicle_key) vehicle_key, challan_no, challan_date, sp_no, dealer_name
       FROM sp_register
      WHERE vehicle_key <> '' AND challan_no <> '' AND sale_type NOT IN ('CANCELLED','RETURN')
      ORDER BY vehicle_key, challan_date DESC NULLS LAST, seq DESC`);
  const map: Record<string, any> = {};
  for (const x of r.rows) map[x.vehicle_key] = { challan_no: x.challan_no, challan_date: x.challan_date, sp_no: x.sp_no, dealer_name: x.dealer_name };
  return Response.json({ challans: map });
}

export function spRegisterErr(e: any) {
  console.error("[sp-register]", e);
  return Response.json({ error: e?.message || "SP Register error" }, { status: 500 });
}
