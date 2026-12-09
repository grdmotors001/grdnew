// CHFPL -> GRD server-to-server bridge for the HR module.
// CHFPL (capitalhind) shows GRD's HR screens inside its admin portal. It cannot send a GRD
// login token, so it sends the shared bridge secret instead:
//   header  X-GRD-BRIDGE-SECRET  == GRD_BRIDGE_SECRET (or CHFPL_GRD_BRIDGE_SECRET)
// Path mapping:  integration/hr/<x>  ->  hr/<x>   (the normal HR handlers then run unchanged)
//                integration/employee-attendance  (own handler in route.ts)
// The caller is treated as an admin ONLY for these paths; every other path still needs a normal login.
export type BridgeResult = { path: string[]; a: any; error?: Response } | null;

export function chfplBridgeAuth(req: Request, p: string): BridgeResult {
  const isHr = p.startsWith("integration/hr/");
  const isAtt = p === "integration/employee-attendance";
  if (!isHr && !isAtt) return null;
  const expected = String(process.env.GRD_BRIDGE_SECRET || process.env.CHFPL_GRD_BRIDGE_SECRET || "").trim();
  const supplied = String(req.headers.get("x-grd-bridge-secret") || "").trim();
  if (!expected || !supplied || supplied !== expected) {
    return { path: [], a: null, error: Response.json({ success: false, error: "Invalid GRD bridge secret." }, { status: 401 }) };
  }
  let who = "chfpl";
  try { who = decodeURIComponent(String(req.headers.get("x-chfpl-user-name") || "chfpl")); } catch { /* keep default */ }
  const a = { scope: "staff", is_super_user: true, department: "admin", sub: null, username: who, name: who, via: "chfpl-bridge" };
  return { path: isHr ? p.slice("integration/".length).split("/") : p.split("/"), a };
}
