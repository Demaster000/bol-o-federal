// Contas: criar a senha depois da compra, entrar com CPF e link de nova senha. O nome da pasta é antigo; não usa WhatsApp.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { accountAction } from "./account.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Content-Type": "application/json",
};

serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const result = await accountAction(db, await req.json(), req);
    return new Response(JSON.stringify(result.body), { status: result.status, headers });
  } catch (err) {
    console.error("account error:", err);
    return new Response(JSON.stringify({ error: "Não foi possível concluir agora. Tente de novo em instantes." }), { status: 500, headers });
  }
});
