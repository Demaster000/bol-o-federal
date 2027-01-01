import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { digits, guestBuyer, UserError } from "./guest.ts";
const headers = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Content-Type":"application/json"};
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
const base=()=>Deno.env.get("ASAAS_URL_TESTE")||(Deno.env.get("ASAAS_ENV")==="production"?"https://api.asaas.com/v3":"https://api-sandbox.asaas.com/v3");
async function api(path:string,init:RequestInit={}){const key=Deno.env.get("ASAAS_API_KEY");if(!key)throw Error("ASAAS_API_KEY não configurada");const r=await fetch(base()+path,{...init,headers:{"access_token":key,"Content-Type":"application/json","User-Agent":"BolaoFederal/1.0",...(init.headers||{})}});const json=await r.json().catch(()=>({}));if(!r.ok)throw Error(`Asaas HTTP ${r.status}: ${JSON.stringify(json.errors||json).slice(0,350)}`);return json;}
const admin=()=>createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
async function identity(req:Request){const token=req.headers.get("authorization")?.replace(/^Bearer /i,"");if(!token)throw Error("Sessão obrigatória");const auth=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_ANON_KEY")!);const {data,error}=await auth.auth.getUser(token);if(error||!data.user)throw Error("Sessão inválida");return data.user;}
Deno.serve(async(req)=>{if(req.method==="OPTIONS")return new Response(null,{headers});try{
const body=await req.json();const {pool_id,quantity}=body;const method="PIX";
if(body.method&&body.method!=="PIX")return reply({error:"Só aceitamos PIX"},400);
if(!/^[0-9a-f-]{36}$/i.test(pool_id)||!Number.isSafeInteger(quantity)||quantity<1||quantity>1000)return reply({error:"Dados de compra inválidos"},400);
const db=admin();
// com conta: a sessão diz quem é. Sem conta (compra por link): nome, CPF e telefone conferidos em guest.ts
let user:{id:string;email?:string},name:string,cpf:string,phone:string,token:string|undefined;
if(body.guest){
 const ip=(req.headers.get("x-forwarded-for")||"").split(",")[0].trim()||"?";
 try{const g=await guestBuyer(db,body.guest,quantity,ip);user={id:g.id};name=g.name;cpf=g.cpf;phone=g.phone.slice(2);token=g.token;}
 catch(e){if(e instanceof UserError)return reply({error:e.message},400);throw e;}
}else{
 const u=await identity(req);user={id:u.id,email:u.email?.endsWith("@conta.sortecompartilhada.com.br")?undefined:u.email};
 cpf=digits(body.cpfCnpj);name=String(body.name||"").trim();phone=digits(body.phone);
 if(![11,14].includes(cpf.length))return reply({error:"CPF/CNPJ obrigatório"},400);
 if(!name)return reply({error:"Nome obrigatório"},400);
}
const {data:reservations,error:re}=await db.rpc("reserve_asaas_order",{p_user_id:user.id,p_pool_id:pool_id,p_quantity:quantity,p_method:method});
if(re||!reservations?.length)return reply({error:re?.message||"Não foi possível reservar as cotas"},409);
const order={id:reservations[0].order_id};const amount=Number(reservations[0].amount);const reservedUntil=reservations[0].reservation_expires_at;
const {data:pool}=await db.from("pools").select("title").eq("id",pool_id).single();
try{
// sem os avisos do Asaas por e-mail e SMS: custam uma taxa extra em cada PIX, e o site já mostra a confirmação
const customer=await api("/customers",{method:"POST",body:JSON.stringify({name,email:user.email,cpfCnpj:cpf,mobilePhone:phone||undefined,externalReference:user.id,notificationDisabled:true})});
const payload:any={customer:customer.id,billingType:method,value:amount,dueDate:new Date(Date.now()+86400000).toISOString().slice(0,10),description:`${pool?.title??"Bolão"} - ${quantity} cota(s)`,externalReference:order.id};
const charge=await api("/payments",{method:"POST",body:JSON.stringify(payload)});
const qr:any=await api(`/payments/${encodeURIComponent(charge.id)}/pixQrCode`);
const {error:ue}=await db.from("pix_payments").update({txid:charge.id,efi_charge_id:charge.id,qr_code:qr.payload||null,qr_code_image:qr.encodedImage?`data:image/png;base64,${qr.encodedImage}`:null}).eq("id",order.id);if(ue)throw Error("Cobrança criada, mas falhou o registro local: "+ue.message);
return reply({payment_id:order.id,guest_token:token,qr_code:qr.payload,qr_code_image:qr.encodedImage?`data:image/png;base64,${qr.encodedImage}`:null,total_amount:amount,expires_at:reservedUntil,status:charge.status});
}catch(e){await db.from("pix_payments").update({status:"error",reserved_until:null}).eq("id",order.id);throw e;}
}catch(e){console.error("Asaas create error",e instanceof Error?e.message:"unknown");return reply({error:e instanceof Error?e.message:"Falha ao gerar cobrança"},500);}});
