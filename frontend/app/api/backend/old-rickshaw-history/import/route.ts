// Old Rickshaw history import (REPO NEW + SALE DETAIL). SIRF ADMIN. Pehle preview, phir commit.
import { auth } from "../../../../../lib/server/common";
import { isAdmin, audit } from "../../../../../lib/server/permissions";
import { historyPreview, historyCommit, historyErr, HISTORY_MODULE } from "../../../../../lib/server/old-rickshaw-history";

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
    if (!Array.isArray(b?.repo_rows) || !b.repo_rows.length) return Response.json({ error: "REPO NEW sheet ki rows nahi mili." }, { status: 400 });
    if (b.mode !== "commit") return Response.json(await historyPreview(b));
    const r = await historyCommit(b, a);
    await audit(a, HISTORY_MODULE, "import", r.stats.batch, null, { ...r.stats, file: b.file_name || null });
    return Response.json(r);
  } catch (e) { return historyErr(e); }
}
