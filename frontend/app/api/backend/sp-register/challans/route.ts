// Old Rickshaw Inventory ke liye: vehicle -> latest imported challan no. / date / SP no.
import { guardRead } from "../../../../../lib/server/guard";
import { latestChallans, spRegisterErr } from "../../../../../lib/server/sp-register";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    // Inventory page dekhne wale ko hi ye mile (module key: old-rickshaw-inventory).
    const g = await guardRead(req, ["inventory", "old-rickshaw", "challans"]);
    if (g instanceof Response) return g;
    return await latestChallans();
  } catch (e) { return spRegisterErr(e); }
}
