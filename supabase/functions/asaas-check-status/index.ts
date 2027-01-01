import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const headers = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Content-Type":"application/json"};
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
const base=()=>Deno.env.get("ASAAS_URL_TESTE")||(Deno.env.get("ASAAS_ENV")==="production"?"https://api.asaas.com/v3":"https://api-sandbox.asaas.com/v3");
async function api(path:string,init:RequestInit={}){const key=Deno.env.get("ASAAS_API_KEY");if(!key)throw Error("ASAAS_API_KEY não configurada");const r=await fetch(base()+path,{...init,headers:{"access_token":key,"Content-Type":"application/json","User-Agent":"BolaoFederal/1.0",...(init.headers||{})}});const json=await r.json().catch(()=>({}));if(!r.ok)throw Error(`Asaas HTTP ${r.status}: ${JSON.stringify(json.errors||json).slice(0,350)}`);return json;}
const admin=()=>createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
async function identity(req:Request){const token=req.headers.get("authorization")?.replace(/^Bearer /i,"");if(!token)throw Error("Sessão obrigatória");const auth=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_ANON_KEY")!);const {data,error}=await auth.auth.getUser(token);if(error||!data.user)throw Error("Sessão inválida");return data.user;}
Deno.serve(async(req)=>{if(req.method==="OPTIONS")return new Response(null,{headers});try{const {payment_id,guest_token}=await req.json();const db=admin();let owner:string;
// sem conta, quem prova a compra é o código guardado no aparelho
if(guest_token){const h=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(String(guest_token)));const hash=[...new Uint8Array(h)].map((x)=>x.toString(16).padStart(2,"0")).join("");
 const {data:g}=await db.from("guest_buyers").select("id,claimed_by").eq("token_hash",hash).maybeSingle();if(!g)return reply({error:"Pedido não encontrado"},404);owner=g.claimed_by??g.id;}
else owner=(await identity(req)).id;
const {data:p}=await db.from("pix_payments").select("*").eq("id",payment_id).eq("user_id",owner).eq("payment_provider","asaas").single();if(!p)return reply({error:"Pedido não encontrado"},404);if(["paid","review","expired"].includes(p.status))return reply({status:p.status});if(!p.txid)return reply({status:"pending"});const charge=await api(`/payments/${encodeURIComponent(p.txid)}`);if(["CONFIRMED","RECEIVED"].includes(charge.status)){try{const {data:settled,error}=await db.rpc("settle_asaas_reserved_payment",{p_payment_id:p.id,p_provider_payment_id:charge.id,p_provider_amount:charge.value});if(error)throw error;return reply({status:settled?.[0]?.settlement_status==="review"?"review":"paid"});}catch(e){console.error("Settlement",e);return reply({status:"processing"});}}if(["REFUNDED","REFUND_REQUESTED","CHARGEBACK_REQUESTED","CHARGEBACK_DISPUTE","DELETED"].includes(charge.status))return reply({status:"review"});
// Reserva vencida e não paga: cancela a cobrança no Asaas para o QR Code não ser pago depois.
if(p.reserved_until&&new Date(p.reserved_until).getTime()<=Date.now()){
 try{await api(`/payments/${encodeURIComponent(p.txid)}`,{method:"DELETE"});await db.from("pix_payments").update({status:"expired",reserved_until:null}).eq("id",p.id).eq("status","pending");return reply({status:"expired"});}
 catch(e){console.error("Cancelamento da cobrança vencida",e);return reply({status:"expired"});}
}
return reply({status:"pending"});}catch(e){console.error("Asaas status",e);return reply({error:"Falha na consulta"},500);}});
