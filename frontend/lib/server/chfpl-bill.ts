// Tax invoice banne par chassis / motor / vehicle no. / HP CHFPL ke loan me bhejna.
import { pool } from "./common";
import { loadChfplDealerLoans } from "./loan";
import { findChfplLoan } from "./chfpl-link";

export async function pushBillToChfpl(invoiceId:any,loanId?:number){
  try{
    const base=String(process.env.CHFPL_API_URL||"").replace(/\/$/,""),secret=String(process.env.CHFPL_GRD_BRIDGE_SECRET||"").trim();
    if(!base||!secret) return;
    const r=await pool.query("SELECT to_jsonb(ti) AS i,to_jsonb(v) AS v FROM tax_invoice ti LEFT JOIN vehicle v ON v.id=ti.vehicle_id WHERE ti.id=$1 AND COALESCE(ti.cancelled,false)=false",[invoiceId]);
    const i=r.rows[0]?.i,v=r.rows[0]?.v||{};
    const dealerId=Number(i?.dealer_id||0),chassis=String(i?.chassis_no||v.chassis_no||"").trim();
    if(!dealerId||!chassis) return;
    let id=Number(loanId||0);
    if(!id){
      const sale=(await pool.query("SELECT s.dealer_cash_customer_id AS customer_id,lw.chfpl_loan_id FROM grd_billing_sale s LEFT JOIN loan_workflow lw ON lw.id=s.application_id WHERE s.invoice_id=$1 ORDER BY s.id DESC LIMIT 1",[invoiceId]).catch(()=>({rows:[] as any[]}))).rows[0];
      id=Number(sale?.chfpl_loan_id||0);
      if(!id){
        const keys=["bill-"+invoiceId,...(sale?.customer_id?[String(sale.customer_id)]:[])];
        const linked=await findChfplLoan(dealerId,keys,{name:i.buyer_name,phone:i.buyer_mobile,vehicle_no:i.vehicle_reg_no,chassis_no:chassis});
        if(linked) id=Number(linked.id);
      }
      // Naye bill par CHFPL loan me chassis abhi khali hota hai: sirf CHFPL HP wale bill, mobile + naam se ek hi loan mile to.
      if(!id && /capital\s*hind|chfpl/i.test(String(i.financer_name||""))){
        const mob=(x:any)=>String(x??"").replace(/\D/g,"").slice(-10);
        const nm=(x:any)=>String(x??"").split(/\b[CSWD]\s*\/\s*O\b/i)[0].toUpperCase().replace(/[^A-Z0-9]/g,"");
        const hits=(await loadChfplDealerLoans(dealerId)).filter((x:any)=>!x.chassis_no&&["approved","sanctioned","disbursed"].includes(String(x.status))&&mob(i.buyer_mobile).length===10&&mob(x.customer_phone)===mob(i.buyer_mobile)&&nm(x.customer_name)===nm(i.buyer_name));
        if(hits.length===1) id=Number(hits[0].id);
      }
    }
    if(!id) return;
    const body={chfpl_loan_id:id,bill_no:i.bill_no||"",grd_dealer_id:dealerId,chassis_no:chassis,motor_no:i.motor_no||v.motor_no||"",vehicle_no:i.vehicle_reg_no||"",hypothecation:i.financer_name||""};
    const res=await fetch(base+"/api/grd-dealer-loans",{method:"POST",headers:{"Content-Type":"application/json","x-grd-bridge-secret":secret},body:JSON.stringify(body),signal:AbortSignal.timeout(6000),cache:"no-store"});
    if(!res.ok){console.error("[chfpl bill push]",invoiceId,res.status,await res.text());return;}
    await pool.query("UPDATE chfpl_loan_cache SET data=data||$1::jsonb,updated_at=NOW() WHERE chfpl_loan_id=$2",[JSON.stringify({chassis_no:chassis,...(body.vehicle_no?{vehicle_no:body.vehicle_no}:{})}),id]);
  }catch(e:any){ console.error("[chfpl bill push]",invoiceId,e?.message||e); } // billing kabhi nahi rukni chahiye
}
