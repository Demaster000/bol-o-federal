// Desativada: o site não usa mais a API do WhatsApp. As mensagens são enviadas pelo painel, com um toque.
// A pasta continua porque o servidor espera encontrá-la ao publicar.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Content-Type": "application/json" };
serve((req: Request) => req.method === "OPTIONS"
  ? new Response(null, { headers })
  : new Response(JSON.stringify({ success: false, error: "Envio automático desativado. Atualize a página." }), { status: 410, headers }));
