import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { accountAction, createAccount } from "./account.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function normalizePhone(phone: string): string {
  // Remove all non-digits
  let digits = phone.replace(/\D/g, "");
  // Add country code if missing
  if (digits.length === 11 || digits.length === 10) {
    digits = "55" + digits;
  }
  return digits;
}

function generateCode(): string {
  return (100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000).toString();
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

    const body = await req.json();
    const { action, phone, code, new_password } = body;

    // Criar senha e entrar com CPF não dependem do WhatsApp
    const result = await accountAction(supabaseAdmin, body);
    if (result) {
      return new Response(JSON.stringify(result.body), { status: result.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Get WhatsApp settings for sending
    const { data: settings } = await supabaseAdmin
      .from("whatsapp_settings")
      .select("*")
      .limit(1)
      .single();

    if (!settings || !settings.enabled || !settings.api_url || !settings.api_key || !settings.instance_name) {
      return new Response(
        JSON.stringify({ error: "WhatsApp não configurado" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    switch (action) {
      case "request_code": {
        if (!phone) {
          return new Response(
            JSON.stringify({ error: "Telefone é obrigatório" }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        const normalizedPhone = normalizePhone(phone);

        // Find user by phone in profiles
        const { data: profiles } = await supabaseAdmin
          .from("profiles")
          .select("user_id, phone")
          .in("phone", [String(phone), normalizedPhone, normalizedPhone.replace(/^55/, "")]);

        // Also try matching with common formats
        let profile = profiles?.[0];
        if (!profile) {
          const { data: allProfiles } = await supabaseAdmin
            .from("profiles")
            .select("user_id, phone");
          
          profile = allProfiles?.find((p: any) => {
            if (!p.phone) return false;
            const pNormalized = p.phone.replace(/\D/g, "");
            return pNormalized === normalizedPhone || 
                   pNormalized === normalizedPhone.replace(/^55/, "") ||
                   "55" + pNormalized === normalizedPhone;
          });
        }

        // Comprou pelo link e ainda não criou a senha: o código vai para o telefone da compra
        if (!profile) {
          const { data: guests } = await supabaseAdmin.from("guest_buyers").select("id").eq("phone", normalizedPhone)
            .is("claimed_by", null).order("created_at", { ascending: false }).limit(20);
          for (const g of guests ?? []) {
            const { count } = await supabaseAdmin.from("pool_purchases").select("id", { count: "exact", head: true }).eq("user_id", g.id);
            if (count) { profile = { user_id: g.id, phone: normalizedPhone }; break; }
          }
        }

        if (!profile) {
          return new Response(
            JSON.stringify({ error: "Nenhuma conta encontrada com este número de WhatsApp" }),
            { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        // No máximo 3 códigos por hora para cada conta
        const { count: recentCodes } = await supabaseAdmin
          .from("password_reset_codes")
          .select("id", { count: "exact", head: true })
          .eq("user_id", profile.user_id)
          .gte("created_at", new Date(Date.now() - 60 * 60 * 1000).toISOString());
        if ((recentCodes ?? 0) >= 3) {
          return new Response(
            JSON.stringify({ error: "Muitos pedidos de código. Tente novamente em 1 hora." }),
            { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        // Get user email from auth
        let userEmail = "";
        try {
          const { data: userData } = await supabaseAdmin.auth.admin.getUserById(profile.user_id);
          userEmail = userData?.user?.email || "";
        } catch (e) {
          console.error("Error fetching user email:", e);
        }

        // Mask the email for privacy (show first 2 chars + domain)
        let maskedEmail = "";
        if (userEmail) {
          const [local, domain] = userEmail.split("@");
          if (local && domain) {
            maskedEmail = local.slice(0, 2) + "***@" + domain;
          }
        }

        // Invalidate previous codes for this user
        await supabaseAdmin
          .from("password_reset_codes")
          .update({ used: true })
          .eq("user_id", profile.user_id)
          .eq("used", false);

        // Generate and store new code
        const resetCode = generateCode();
        const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

        await supabaseAdmin.from("password_reset_codes").insert({
          user_id: profile.user_id,
          phone: normalizedPhone,
          code: resetCode,
          expires_at: expiresAt.toISOString(),
        });

        // Send via WhatsApp
        const message =
          `🔐 *Sorte Compartilhada*\n\n` +
          `Seu código para redefinir a senha:\n\n` +
          `*${resetCode}*\n\n` +
          `⏰ Este código expira em 10 minutos.\n` +
          `Se você não solicitou, ignore esta mensagem.`;

        const url = `${settings.api_url.replace(/\/$/, "")}/message/sendText/${settings.instance_name}`;
        const whatsappResponse = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: settings.api_key,
          },
          body: JSON.stringify({
            number: normalizedPhone,
            text: message,
          }),
        });

        if (!whatsappResponse.ok) {
          const errorText = await whatsappResponse.text();
          console.error("Evolution API error:", whatsappResponse.status, errorText);
          return new Response(
            JSON.stringify({ error: "Erro ao enviar WhatsApp. Tente novamente." }),
            { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        // Cleanup expired codes
        await supabaseAdmin.rpc("cleanup_expired_reset_codes");

        return new Response(
          JSON.stringify({ success: true, message: "Código enviado via WhatsApp", email: maskedEmail }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      case "verify_and_reset": {
        if (!phone || !code || !new_password) {
          return new Response(
            JSON.stringify({ error: "Telefone, código e nova senha são obrigatórios" }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        if (new_password.length < 6) {
          return new Response(
            JSON.stringify({ error: "A senha deve ter pelo menos 6 caracteres" }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        const normalizedPhone = normalizePhone(phone);

        // Confere o código no banco: máximo de 5 tentativas, e o código só vale uma vez
        const { data: resetUserId, error: verifyError } = await supabaseAdmin.rpc("verify_reset_code", {
          p_phone: normalizedPhone,
          p_code: String(code),
        });
        if (verifyError) console.error("verify_reset_code:", verifyError);

        if (!resetUserId) {
          return new Response(
            JSON.stringify({ error: "Código inválido ou expirado" }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        // O código era de uma compra sem conta: cria a conta com a senha escolhida
        const { data: guest } = await supabaseAdmin.from("guest_buyers").select("*").eq("id", resetUserId).is("claimed_by", null).maybeSingle();
        if (guest) {
          const r = await createAccount(supabaseAdmin, guest, new_password);
          // telefone confirmado pelo código: traz também outras compras do mesmo CPF e telefone
          const userId = (r.body.session as { user_id?: string } | null)?.user_id;
          if (userId) {
            const { data: others } = await supabaseAdmin.from("guest_buyers").select("id").eq("cpf", guest.cpf).eq("phone", guest.phone).is("claimed_by", null);
            for (const o of others ?? []) await supabaseAdmin.rpc("attach_guest", { p_guest: o.id, p_user: userId });
          }
          return new Response(JSON.stringify({ message: "Senha criada com sucesso!", ...r.body }), { status: r.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        }

        // Update password via admin API
        const { error: updateError } = await supabaseAdmin.auth.admin.updateUserById(
          resetUserId,
          { password: new_password }
        );

        if (updateError) {
          console.error("Error updating password:", updateError);
          return new Response(
            JSON.stringify({ error: "Erro ao atualizar senha. Tente novamente." }),
            { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        return new Response(
          JSON.stringify({ success: true, message: "Senha atualizada com sucesso!" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      default:
        return new Response(
          JSON.stringify({ error: `Ação desconhecida: ${action}` }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
    }
  } catch (err) {
    console.error("WhatsApp reset error:", err);
    return new Response(
      JSON.stringify({ error: String(err) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
