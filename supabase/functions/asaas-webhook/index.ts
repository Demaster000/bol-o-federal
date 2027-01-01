import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const headers = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Content-Type":"application/json"};
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
const base=()=>Deno.env.get("ASAAS_URL_TESTE")||(Deno.env.get("ASAAS_ENV")==="production"?"https://api.asaas.com/v3":"https://api-sandbox.asaas.com/v3");
async function api(path:string,init:RequestInit={}){const key=Deno.env.get("ASAAS_API_KEY");if(!key)throw Error("ASAAS_API_KEY não configurada");const r=await fetch(base()+path,{...init,headers:{"access_token":key,"Content-Type":"application/json","User-Agent":"BolaoFederal/1.0",...(init.headers||{})}});const json=await r.json().catch(()=>({}));if(!r.ok)throw Error(`Asaas HTTP ${r.status}: ${JSON.stringify(json.errors||json).slice(0,350)}`);return json;}
const admin=()=>createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
async function identity(req:Request){const token=req.headers.get("authorization")?.replace(/^Bearer /i,"");if(!token)throw Error("Sessão obrigatória");const auth=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_ANON_KEY")!);const {data,error}=await auth.auth.getUser(token);if(error||!data.user)throw Error("Sessão inválida");return data.user;}
Deno.serve(async(req)=>{if(req.method==="OPTIONS")return new Response(null,{headers});if(req.method!=="POST")return reply({error:"Method"},405);const expected=Deno.env.get("ASAAS_WEBHOOK_TOKEN");if(!expected||req.headers.get("asaas-access-token")!==expected)return reply({error:"Forbidden"},401);try{const body=await req.json();const charge=body.payment;if(!charge?.id)return reply({ok:true});const db=admin();const {data:p}=await db.from("pix_payments").select("id,status,total_amount,txid").eq("txid",charge.id).eq("payment_provider","asaas").maybeSingle();if(!p)return reply({ok:true});if(["PAYMENT_CONFIRMED","PAYMENT_RECEIVED"].includes(body.event)){// Confirm provider state server-to-server before settling
const verified=await api(`/payments/${encodeURIComponent(charge.id)}`);if(!["CONFIRMED","RECEIVED"].includes(verified.status))return reply({ok:true});const {data:settled,error}=await db.rpc("settle_asaas_reserved_payment",{p_payment_id:p.id,p_provider_payment_id:verified.id,p_provider_amount:verified.value});if(error){console.error("Settlement pending",error);return reply({error:"Settlement pending"},500);}
if(settled?.[0]?.settlement_status==="review")console.error("FINANCIAL_REVIEW_REQUIRED",p.id);}
if(["PAYMENT_REFUNDED","PAYMENT_PARTIALLY_REFUNDED","PAYMENT_CHARGEBACK_REQUESTED","PAYMENT_CHARGEBACK_DISPUTE","PAYMENT_REPROVED_BY_RISK_ANALYSIS"].includes(body.event)){
 const verified=await api(`/payments/${encodeURIComponent(charge.id)}`);
 if(verified.id!==charge.id)return reply({error:"Provider mismatch"},400);
 if(body.id){const {error:ee}=await db.from("asaas_webhook_events").insert({id:body.id,payment_id:p.id,event_type:body.event});if(ee&&ee.code!=="23505")throw ee;}
 const {error:fe}=await db.rpc("flag_asaas_reversal",{p_payment_id:p.id,p_reason:body.event});if(fe)throw fe;
 console.error("FINANCIAL_REVIEW_REQUIRED",p.id,body.event);
}
return reply({ok:true});}catch(e){console.error("Webhook error",e);return reply({error:"Retry"},500);}});
