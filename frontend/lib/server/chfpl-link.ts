// Bahikhata customer <-> CHFPL loan link. Manual link pehle; warna auto match (vehicle/chassis + mobile/naam).
import { pool } from "./common";
import { loadChfplDealerLoans } from "./loan";

let ready:Promise<any>|null=null;
function ensureTable(){
  if(!ready) ready=pool.query("CREATE TABLE IF NOT EXISTS customer_chfpl_link (dealer_id bigint NOT NULL,customer_key text NOT NULL,chfpl_loan_id bigint,updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY (dealer_id,customer_key))").catch((e:any)=>{ready=null;throw e});
  return ready;
}
const code=(v:any)=>String(v??"").toUpperCase().replace(/[^A-Z0-9]/g,"");
const phone=(v:any)=>{const d=String(v??"").replace(/\D/g,"").slice(-10);return d.length===10?d:""};
// "MURLI PRASAD C/O PARAS NATH" -> "MURLIPRASAD"
const person=(v:any)=>code(String(v??"").split(/\b[CSWD]\s*\/\s*O\b/i)[0]);
const view=(x:any,how:string)=>({id:Number(x.id),how,application_no:x.application_no||"",loan_account_no:x.loan_account_no||"",status:String(x.status||"").replaceAll("_"," "),loan_amount:Number(x.loan_amount_requested||0),customer_name:x.customer_name||""});

export async function findChfplLoan(did:number,keys:string[],c:{name:any;phone:any;vehicle_no:any;chassis_no:any}){
  await ensureTable();
  const rows=await loadChfplDealerLoans(did);
  const link=(await pool.query("SELECT chfpl_loan_id FROM customer_chfpl_link WHERE dealer_id=$1 AND customer_key=ANY($2::text[]) ORDER BY updated_at DESC LIMIT 1",[did,keys])).rows[0];
  if(link){
    const x=rows.find((r:any)=>Number(r.id)===Number(link.chfpl_loan_id));
    return x?view(x,"manual"):null; // NULL link = dealer ne hata diya, auto match bhi nahi
  }
  const reg=code(c.vehicle_no),ch=code(c.chassis_no),mob=phone(c.phone),name=person(c.name);
  const hits=rows.filter((r:any)=>{
    const vehicleSame=(ch.length>=10&&code(r.chassis_no)===ch)||(reg.length>=6&&code(r.vehicle_no)===reg);
    const personSame=(!!mob&&phone(r.customer_phone)===mob)||(name.length>=4&&person(r.customer_name)===name);
    return vehicleSame&&personSame;
  });
  return hits.length===1?view(hits[0],"auto"):null;
}

export async function saveChfplLink(did:number,key:string,ref:string){
  await ensureTable();
  let loanId:number|null=null;
  const want=code(ref);
  if(want){
    const rows=await loadChfplDealerLoans(did);
    const hit=rows.find((r:any)=>code(r.application_no)===want||code(r.loan_account_no)===want);
    if(!hit) return {error:"Ye loan number aapke dealer ke CHFPL loans me nahi mila."};
    loanId=Number(hit.id);
  }
  await pool.query("INSERT INTO customer_chfpl_link (dealer_id,customer_key,chfpl_loan_id) VALUES ($1,$2,$3) ON CONFLICT (dealer_id,customer_key) DO UPDATE SET chfpl_loan_id=EXCLUDED.chfpl_loan_id,updated_at=NOW()",[did,key,loanId]);
  return {success:true,loanId};
}
