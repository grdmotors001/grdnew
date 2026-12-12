// Old Rickshaw HISTORY import: REPO NEW + SALE DETAIL sheet -> old_rickshaw_inventory (gaadi ki asli chain).
// Chain: CHFPL repo -> (Available for Sale) -> factory challan -> dealer/showroom se sale.
// Sirf wahi gaadi "Sold" banti hai jiski sale REPO ke BAAD hui ho (same vehicle no.). Baaki sab "Review list" me jati hai.
// Live tables (old_rickshaw, old_rickshaw_challan, billing) ko ye import nahi chhedta.
// Parsing sp-register.ts ke prepareImport se (SALE DETAIL / REPO NEW ke column names wahi).
import { pool, addColumns, jerr } from "./common";
import { prepareImport } from "./sp-register";

export const HISTORY_MODULE = "old-rickshaw-history";

const SOLD_TYPES = new Set(["CASH", "SOLD", "LOAN", "OTHER"]);
const vk = (v: any) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export const REASON_TEXT: Record<string, string> = {
  NOT_IN_REPO_NEW: "Vehicle REPO NEW me nahi mili",
  ONLY_IN_REPO_OLD: "Sirf REPO OLD (reference) me mili, REPO NEW me nahi",
  NO_SALE_DATE: "Sale date nahi / galat",
  NO_VEHICLE: "Vehicle no. nahi / galat",
  RETURN_AFTER_SALE: "Sale ke baad Return entry hai",
  LIVE_CONFLICT: "GRD me is repo par live challan / sale chal rahi hai",
};

let ready: Promise<void> | null = null;
export function ensureHistorySchema(): Promise<void> {
  if (!ready) ready = (async () => {
    const t = await pool.query("SELECT to_regclass('old_rickshaw_inventory') AS t");
    if (!t.rows[0]?.t) throw new Error("Pehle Old Rickshaw Inventory page ek baar khol lo (table bani nahi hai).");
    await addColumns("old_rickshaw_inventory", { import_batch: "text", colour: "text", toolkit: "text", sale_date: "date", chfpl_sale_synced: "boolean NOT NULL DEFAULT false" });
    await pool.query(`CREATE TABLE IF NOT EXISTS old_rickshaw_import_review (
      id bigserial PRIMARY KEY, batch text, reason text, seq integer, sp_no text, vehicle_no text, challan_no text, challan_date date,
      sale_date date, sale_type text, customer_name text, dealer_name text, sale_value numeric, loan_amount numeric, balance_amount numeric,
      note text, created_at timestamptz NOT NULL DEFAULT now())`);
    await pool.query("CREATE INDEX IF NOT EXISTS old_rickshaw_import_review_reason_idx ON old_rickshaw_import_review(reason)");
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

type Pair = { repo: any; sale: any; earlier: number };

function plan(body: any) {
  const { sales, repos, stats: base } = prepareImport(body);
  const oldKeys = new Set<string>((Array.isArray(body?.old_vehicles) ? body.old_vehicles : []).map(vk).filter(Boolean));
  const repoVeh = new Map<string, number[]>();
  repos.forEach((r: any, i: number) => { if (r.vehicle_key) (repoVeh.get(r.vehicle_key) || repoVeh.set(r.vehicle_key, []).get(r.vehicle_key)!).push(i); });
  for (const l of repoVeh.values()) l.sort((a, b) => (repos[a].repo_date || "9999").localeCompare(repos[b].repo_date || "9999"));

  const review: any[] = [];
  const counts: Record<string, number> = { cancelled: 0, returned: 0, no_customer_or_blank: 0, pre_repo_history: 0 };
  const addReview = (s: any, reason: string, note = "") => review.push({ reason, note, seq: s.seq, sp_no: s.sp_no, vehicle_no: s.vehicle_no, challan_no: s.challan_no, challan_date: s.challan_date, sale_date: s.sale_date, sale_type: s.sale_type, customer_name: s.customer_name, dealer_name: s.dealer_name, sale_value: s.sale_value, loan_amount: s.loan_amount, balance_amount: s.balance_amount });

  const byRepo = new Map<number, any[]>();
  const returnsByVeh = new Map<string, any[]>();
  for (const s of sales) {
    if (s.sale_type === "CANCELLED") { counts.cancelled++; continue; }
    if (s.sale_type === "RETURN") { counts.returned++; if (s.vehicle_key) (returnsByVeh.get(s.vehicle_key) || returnsByVeh.set(s.vehicle_key, []).get(s.vehicle_key)!).push(s); continue; }
    const isSale = SOLD_TYPES.has(s.sale_type) && (s.customer_name || (s.sale_value && s.sale_value > 0));
    if (!isSale) { counts.no_customer_or_blank++; continue; } // BLANK = dealer ko challan gaya, bika nahi
    if (!s.vehicle_key) { addReview(s, "NO_VEHICLE"); continue; }
    const inNew = repoVeh.has(s.vehicle_key);
    if (!s.sale_date) { addReview(s, inNew ? "NO_SALE_DATE" : "NOT_IN_REPO_NEW"); continue; }
    if (s.repo_idx === null || s.repo_idx === undefined) {
      if (inNew) counts.pre_repo_history++; // sale repo se PEHLE ki hai (purane customer ki sale) - history, review nahi
      else addReview(s, oldKeys.has(s.vehicle_key) ? "ONLY_IN_REPO_OLD" : "NOT_IN_REPO_NEW");
      continue;
    }
    (byRepo.get(s.repo_idx) || byRepo.set(s.repo_idx, []).get(s.repo_idx)!).push(s);
  }

  const pairs: Pair[] = [];
  for (const [ri, list] of byRepo) {
    list.sort((a, b) => String(a.sale_date).localeCompare(String(b.sale_date)) || a.seq - b.seq);
    const sale = list[list.length - 1]; // latest sale = current
    const repo = repos[ri];
    const vl = repoVeh.get(repo.vehicle_key) || [];
    const next = vl.map((i) => repos[i].repo_date).filter((d: any) => d && d > repo.repo_date)[0] || null;
    const ret = (returnsByVeh.get(repo.vehicle_key) || []).find((x) => x.sale_date && x.sale_date >= sale.sale_date && (!next || x.sale_date < next));
    if (ret) { addReview(sale, "RETURN_AFTER_SALE", "Return date " + ret.sale_date); continue; }
    pairs.push({ repo, sale, earlier: list.length - 1 });
  }
  return { sales, repos, base, pairs, review, counts };
}

async function matchInventory(pairs: Pair[]) {
  const keys = [...new Set(pairs.map((p) => p.repo.vehicle_key))];
  const inv = keys.length ? (await pool.query(
    `SELECT id, regexp_replace(upper(vehicle_no),'[^A-Z0-9]','','g') AS vkey, to_char(repo_date,'YYYY-MM-DD') AS repo_date, status, source, import_batch, old_rickshaw_id, challan_no
       FROM old_rickshaw_inventory WHERE regexp_replace(upper(vehicle_no),'[^A-Z0-9]','','g') = ANY($1)`, [keys])).rows : [];
  const pend = new Set<number>();
  try {
    const ids = inv.map((x: any) => x.old_rickshaw_id).filter(Boolean);
    if (ids.length) (await pool.query("SELECT DISTINCT old_rickshaw_id FROM grd_billing_sale WHERE status IN ('PENDING','APPROVED') AND old_rickshaw_id = ANY($1)", [ids])).rows.forEach((r: any) => pend.add(Number(r.old_rickshaw_id)));
  } catch { /* billing table abhi na ho to koi pending nahi */ }
  const byKey = new Map<string, any[]>();
  inv.forEach((x: any) => (byKey.get(x.vkey) || byKey.set(x.vkey, []).get(x.vkey)!).push(x));
  const out = { insert: [] as Pair[], update: [] as { id: number; p: Pair }[], alreadySold: 0, conflicts: [] as Pair[] };
  for (const p of pairs) {
    const cands = (byKey.get(p.repo.vehicle_key) || []).filter((x) => x.repo_date && x.repo_date === p.repo.repo_date);
    if (!cands.length) { out.insert.push(p); continue; }
    const live = cands.find((x) => x.status !== "sold" || x.import_batch);
    if (!live) { out.alreadySold++; continue; }
    if (x_live(live, pend)) { out.conflicts.push(p); continue; }
    out.update.push({ id: Number(live.id), p });
  }
  return out;
}
const x_live = (x: any, pend: Set<number>) => !x.import_batch && x.status === "available" && (!!x.challan_no || (x.old_rickshaw_id && pend.has(Number(x.old_rickshaw_id))));

export async function historyPreview(body: any) {
  await ensureHistorySchema();
  const pl = plan(body);
  const m = await matchInventory(pl.pairs);
  const byReason: Record<string, number> = {};
  pl.review.forEach((r) => (byReason[r.reason] = (byReason[r.reason] || 0) + 1));
  m.conflicts.forEach(() => (byReason.LIVE_CONFLICT = (byReason.LIVE_CONFLICT || 0) + 1));
  const sample = (list: any[]) => list.slice(0, 15).map((r) => ({ seq: r.seq, sp_no: r.sp_no, vehicle_no: r.vehicle_no, sale_date: r.sale_date, customer_name: r.customer_name, reason: r.reason }));
  return {
    ok: true, preview: true,
    stats: {
      sale_rows: pl.sales.length, repo_rows: pl.repos.length,
      sold_pairs: pl.pairs.length, will_update_existing: m.update.length, will_insert_new: m.insert.length, already_sold: m.alreadySold,
      live_conflict: m.conflicts.length, with_earlier_sales: pl.pairs.filter((p) => p.earlier > 0).length,
      skipped: pl.counts, review_total: pl.review.length + m.conflicts.length, review_by_reason: byReason,
      review_sample: sample(pl.review),
    },
  };
}

export async function historyCommit(body: any, a: any) {
  await ensureHistorySchema();
  const pl = plan(body);
  if (!pl.sales.length) throw new Error("SALE DETAIL sheet me koi row nahi mili.");
  const batch = pl.base.batch;
  const m = await matchInventory(pl.pairs);
  const row = (p: Pair) => ({
    vehicle_no: p.repo.vehicle_no || p.sale.vehicle_no, model_name: p.repo.model_name || null, colour: p.repo.colour || p.sale.colour || null, toolkit: p.sale.toolkit || null,
    repo_date: p.repo.repo_date, dealer_name: p.sale.dealer_name || p.repo.dealer_name || null, sp_no: p.sale.sp_no || null, challan_no: p.sale.challan_no || null,
    challan_date: p.sale.challan_date, customer_name: p.sale.customer_name || null, sale_amount: p.sale.sale_value || 0, loan_amount: p.sale.loan_amount || 0,
    balance_amount: p.sale.balance_amount || 0, do_number: p.sale.do_number || null, ledger_no: p.sale.ledger_no || null, sale_date: p.sale.sale_date,
    source_ref: "XLS:" + p.repo.vehicle_key + ":" + (p.repo.repo_date || ""),
  });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Dobara import: pichhle import ki nayi banayi rows replace hoti hain (duplicate nahi banta).
    await client.query("DELETE FROM old_rickshaw_inventory WHERE source='IMPORT' AND import_batch IS NOT NULL AND old_rickshaw_id IS NULL");
    await client.query("DELETE FROM old_rickshaw_import_review");
    const COLS = `vehicle_no text, model_name text, colour text, toolkit text, repo_date date, dealer_name text, sp_no text, challan_no text, challan_date date,
      customer_name text, sale_amount numeric, loan_amount numeric, balance_amount numeric, do_number text, ledger_no text, sale_date date, source_ref text`;
    if (m.insert.length) {
      await client.query(
        `INSERT INTO old_rickshaw_inventory(vehicle_no,model_name,colour,toolkit,repo_date,dealer_name,sp_no,challan_no,challan_date,customer_name,sale_amount,loan_amount,balance_amount,
           do_number,ledger_no,sale_date,source_ref,status,available_for_sale,source,chfpl_sale_synced,import_batch)
         SELECT vehicle_no,model_name,colour,toolkit,repo_date,dealer_name,sp_no,challan_no,challan_date,customer_name,sale_amount,loan_amount,balance_amount,
           do_number,ledger_no,sale_date,source_ref,'sold',false,'IMPORT',true,$2 FROM jsonb_to_recordset($1::jsonb) AS x(${COLS})`,
        [JSON.stringify(m.insert.map(row)), batch]);
    }
    if (m.update.length) {
      await client.query(
        `UPDATE old_rickshaw_inventory i SET status='sold', available_for_sale=false, sp_no=COALESCE(NULLIF(x.sp_no,''),i.sp_no), challan_no=COALESCE(NULLIF(x.challan_no,''),i.challan_no),
           challan_date=COALESCE(x.challan_date,i.challan_date), customer_name=x.customer_name, sale_amount=x.sale_amount, loan_amount=x.loan_amount, balance_amount=x.balance_amount,
           do_number=x.do_number, ledger_no=x.ledger_no, sale_date=x.sale_date, dealer_name=COALESCE(NULLIF(x.dealer_name,''),i.dealer_name),
           chfpl_sale_synced=true, import_batch=$2, updated_at=now()
         FROM jsonb_to_recordset($1::jsonb) AS x(id bigint, ${COLS}) WHERE i.id=x.id`,
        [JSON.stringify(m.update.map((u) => ({ id: u.id, ...row(u.p) }))), batch]);
    }
    const rev = [
      ...pl.review,
      ...m.conflicts.map((p) => ({ reason: "LIVE_CONFLICT", note: "Repo " + p.repo.repo_date, seq: p.sale.seq, sp_no: p.sale.sp_no, vehicle_no: p.sale.vehicle_no, challan_no: p.sale.challan_no, challan_date: p.sale.challan_date,
        sale_date: p.sale.sale_date, sale_type: p.sale.sale_type, customer_name: p.sale.customer_name, dealer_name: p.sale.dealer_name, sale_value: p.sale.sale_value, loan_amount: p.sale.loan_amount, balance_amount: p.sale.balance_amount })),
    ];
    if (rev.length) {
      await client.query(
        `INSERT INTO old_rickshaw_import_review(batch,reason,seq,sp_no,vehicle_no,challan_no,challan_date,sale_date,sale_type,customer_name,dealer_name,sale_value,loan_amount,balance_amount,note)
         SELECT $2,reason,seq,sp_no,vehicle_no,challan_no,challan_date,sale_date,sale_type,customer_name,dealer_name,sale_value,loan_amount,balance_amount,note
           FROM jsonb_to_recordset($1::jsonb) AS x(reason text, seq integer, sp_no text, vehicle_no text, challan_no text, challan_date date, sale_date date, sale_type text,
             customer_name text, dealer_name text, sale_value numeric, loan_amount numeric, balance_amount numeric, note text)`,
        [JSON.stringify(rev), batch]);
    }
    await client.query("COMMIT");
    return { ok: true, committed: true, stats: { batch, inserted: m.insert.length, updated: m.update.length, already_sold: m.alreadySold, review_total: rev.length } };
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally { client.release(); }
}

export async function reviewList(req: Request) {
  await ensureHistorySchema();
  const u = new URL(req.url);
  const reason = u.searchParams.get("reason") || "", q = u.searchParams.get("search") || "";
  const args: any[] = [], where: string[] = [];
  if (reason && reason !== "ALL") { args.push(reason); where.push("reason=$" + args.length); }
  if (q.trim()) { args.push("%" + q.trim() + "%"); where.push(`(vehicle_no ILIKE $${args.length} OR customer_name ILIKE $${args.length} OR sp_no ILIKE $${args.length} OR dealer_name ILIKE $${args.length})`); }
  const w = where.length ? " WHERE " + where.join(" AND ") : "";
  const rows = (await pool.query(`SELECT id,reason,seq,sp_no,vehicle_no,challan_no,to_char(challan_date,'DD-MM-YYYY') AS challan_date,to_char(sale_date,'DD-MM-YYYY') AS sale_date,sale_type,customer_name,dealer_name,sale_value,loan_amount,balance_amount,note
    FROM old_rickshaw_import_review${w} ORDER BY reason, sale_date NULLS LAST, seq LIMIT 5000`, args)).rows.map((r: any) => ({ ...r, reason_text: REASON_TEXT[r.reason] || r.reason }));
  const sum = (await pool.query("SELECT reason, count(*)::int AS n FROM old_rickshaw_import_review GROUP BY reason")).rows;
  return { rows, summary: Object.fromEntries(sum.map((s: any) => [s.reason, s.n])), reasons: REASON_TEXT };
}

export function historyErr(e: any) {
  console.error("[old-rickshaw-history]", e);
  return jerr(e?.message || "Old Rickshaw history error", 500);
}
