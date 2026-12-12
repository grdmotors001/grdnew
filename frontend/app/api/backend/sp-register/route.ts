// SP Register / Challan Register list (+ ?export=csv). Logic: lib/server/sp-register.ts. Rights: Old Rickshaw Inventory wali (inventory/old-rickshaw).
import { guardRead } from "../../../../lib/server/guard";
import { spRegisterList, spRegisterErr } from "../../../../lib/server/sp-register";
import { isAdmin } from "../../../../lib/server/permissions";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const g = await guardRead(req, ["inventory", "old-rickshaw", "sp-register"]);
    if (g instanceof Response) return g;
    return await spRegisterList(req, g.a, isAdmin(g.a));
  } catch (e) { return spRegisterErr(e); }
}
