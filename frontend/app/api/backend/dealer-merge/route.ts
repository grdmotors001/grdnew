// Admin only: merge a duplicate dealer (source) into the correct one (target).
// POST {source_id,target_id,dry_run}. dry_run runs the whole merge and rolls it back, so the preview is exact.
import { pool, auth, num, idOf, jerr } from "../../../../lib/server/common";
import { isAdmin } from "../../../../lib/server/permissions";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const q = (s: string) => '"' + s.replace(/"/g, '""') + '"';

export async function POST(req: Request) {
  const a: any = auth(req);
  if (!a || a.scope !== "staff" || !isAdmin(a)) return Response.json({ error: "Admin rights required." }, { status: 403 });
  const b: any = await req.json().catch(() => ({}));
  const src = idOf(b.source_id), tgt = idOf(b.target_id), dry = b.dry_run !== false;
  if (!src || !tgt || src === tgt) return Response.json({ error: "Do alag dealer select karein." }, { status: 400 });

  await pool.query("CREATE TABLE IF NOT EXISTS dealer_merge_log (id bigserial PRIMARY KEY,source_id integer,target_id integer,source_row jsonb,changes jsonb,merged_by text,created_at timestamptz NOT NULL DEFAULT now())");
  const client = await pool.connect();
  let table = "";
  try {
    await client.query("BEGIN");
    const rows = (await client.query("SELECT d.*,to_jsonb(d) AS full_row FROM dealer d WHERE id IN ($1,$2) FOR UPDATE", [src, tgt])).rows;
    const s = rows.find((r: any) => num(r.id) === src), t = rows.find((r: any) => num(r.id) === tgt);
    if (!s || !t) throw new Error("Dealer nahi mila.");

    // every *dealer_id number column (with or without a foreign key) + any other FK pointing at dealer
    const cols = (await client.query(`
      SELECT c.table_name, c.column_name FROM information_schema.columns c
        JOIN information_schema.tables tb ON tb.table_schema=c.table_schema AND tb.table_name=c.table_name AND tb.table_type='BASE TABLE'
       WHERE c.table_schema=current_schema() AND c.table_name NOT IN ('dealer','dealer_merge_log')
         AND c.column_name ~ '(^|_)dealer_id$' AND c.data_type IN ('integer','bigint','smallint','numeric')
      UNION
      SELECT r.relname, at.attname FROM pg_constraint k
        JOIN pg_class r ON r.oid=k.conrelid JOIN pg_attribute at ON at.attrelid=k.conrelid AND at.attnum=k.conkey[1]
       WHERE k.contype='f' AND k.confrelid='dealer'::regclass AND array_length(k.conkey,1)=1`)).rows;

    const changes: Record<string, number> = {};
    const add = (key: string, n: number | null) => { if (n) changes[key] = (changes[key] || 0) + n; };

    // old name written as text (bills, stock, vouchers). Runs before the ids move.
    const names = (await client.query(`
      SELECT c.table_name FROM information_schema.columns c
        JOIN information_schema.tables tb ON tb.table_schema=c.table_schema AND tb.table_name=c.table_name AND tb.table_type='BASE TABLE'
       WHERE c.table_schema=current_schema() AND c.column_name='dealer_name' AND c.table_name NOT IN ('dealer','dealer_merge_log')`)).rows;
    if (String(s.name || "").trim()) for (const n of names) {
      table = n.table_name;
      const r = await client.query(`UPDATE ${q(table)} SET dealer_name=$1 WHERE lower(trim(dealer_name))=lower(trim($2))`, [t.name, s.name]);
      add(table + " (naam)", r.rowCount);
    }

    // the duplicate's login PIN is dropped; the correct dealer keeps its own
    const pin = (await client.query("SELECT to_regclass('dealer_login_pin') AS t")).rows[0].t;
    if (pin) await client.query("DELETE FROM dealer_login_pin WHERE dealer_id=$1", [src]);

    for (const c of cols) {
      table = c.table_name;
      const r = await client.query(`UPDATE ${q(table)} SET ${q(c.column_name)}=$1 WHERE ${q(c.column_name)}=$2`, [tgt, src]);
      add(table, r.rowCount);
    }
    table = "dealer";
    await client.query("INSERT INTO dealer_merge_log(source_id,target_id,source_row,changes,merged_by) VALUES($1,$2,$3,$4,$5)", [src, tgt, s.full_row, changes, String(a.username || a.sub || "")]);
    await client.query("DELETE FROM dealer WHERE id=$1", [src]);
    await client.query(dry ? "ROLLBACK" : "COMMIT");
    return Response.json({ success: true, dry_run: dry, changes, source: s.name, target: t.name });
  } catch (e: any) {
    await client.query("ROLLBACK").catch(() => {});
    const msg = e?.code === "23505" ? `"${table}" me dono dealer ki same entry hai, isliye merge roka gaya (kuch nahi badla).` : (e?.message || "Merge failed") + (table ? ` [${table}]` : "");
    return jerr(msg, 409);
  } finally {
    client.release();
  }
}
