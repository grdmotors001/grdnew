// Import ke baad Review list (jo gaadi repo se match nahi hui) + ?export=csv. Rights: Old Rickshaw Inventory wali.
import { guardRead } from "../../../../../lib/server/guard";
import { csvResponse } from "../../../../../lib/server/common";
import { reviewList, historyErr } from "../../../../../lib/server/old-rickshaw-history";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const g = await guardRead(req, ["inventory", "old-rickshaw", "history-review"]);
    if (g instanceof Response) return g;
    const r = await reviewList(req);
    if (String(new URL(req.url).searchParams.get("export") || "").toLowerCase() === "csv") {
      return csvResponse(r.rows.map((x: any) => ({ Reason: x.reason_text, "#": x.seq, "SP No": x.sp_no, Vehicle: x.vehicle_no, Challan: x.challan_no, "Challan Date": x.challan_date,
        "Sale Date": x.sale_date, Type: x.sale_type, Customer: x.customer_name, Dealer: x.dealer_name, "Sale Value": x.sale_value, Loan: x.loan_amount, Balance: x.balance_amount, Note: x.note })), "old-rickshaw-review.csv");
    }
    return Response.json(r);
  } catch (e) { return historyErr(e); }
}
