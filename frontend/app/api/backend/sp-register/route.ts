// SP Register / Challan Register list (+ ?export=csv). Logic: lib/server/sp-register.ts. Module key: sp-register.
import { guardRead } from "../../../../lib/server/guard";
import { spRegisterList, spRegisterErr, SP_MODULE } from "../../../../lib/server/sp-register";
import { isAdmin } from "../../../../lib/server/permissions";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const g = await guardRead(req, [SP_MODULE]);
    if (g instanceof Response) return g;
    return await spRegisterList(req, g.a, isAdmin(g.a));
  } catch (e) { return spRegisterErr(e); }
}
