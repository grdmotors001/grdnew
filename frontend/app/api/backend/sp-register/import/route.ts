// SP Register + Repo sheet import. SIRF ADMIN (is_super_user ya department=Admin). Pehle preview (mode:"preview"), phir commit.
import { auth } from "../../../../../lib/server/common";
import { isAdmin, audit } from "../../../../../lib/server/permissions";
import { importPreview, importCommit, spRegisterErr, SP_MODULE } from "../../../../../lib/server/sp-register";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: Request) {
  try {
    const a = auth(req);
    if (!a) return Response.json({ error: "Authentication required." }, { status: 401 });
    if (!isAdmin(a)) return Response.json({ error: "Import sirf Admin kar sakta hai." }, { status: 403 });
    const b = await req.json().catch(() => ({}));
    if (!Array.isArray(b?.sale_rows) || !b.sale_rows.length) return Response.json({ error: "SALE DETAIL sheet ki rows nahi mili." }, { status: 400 });
    if (b.mode !== "commit") return Response.json(await importPreview(b));
    const r = await importCommit(b, a);
    await audit(a, SP_MODULE, "import", r.stats.batch, null, { sale_rows: r.stats.sale_rows, repo_rows: r.stats.repo_rows, file: b.file_name || null });
    return Response.json(r);
  } catch (e) { return spRegisterErr(e); }
}
