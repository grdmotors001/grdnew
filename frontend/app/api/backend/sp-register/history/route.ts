// Ek gaadi ki poori history (repo + sale + cancel/return) — purana customer, current owner.
import { guardRead } from "../../../../../lib/server/guard";
import { vehicleHistory, spRegisterErr, SP_MODULE } from "../../../../../lib/server/sp-register";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const g = await guardRead(req, [SP_MODULE, "history"]);
    if (g instanceof Response) return g;
    return await vehicleHistory(req);
  } catch (e) { return spRegisterErr(e); }
}
