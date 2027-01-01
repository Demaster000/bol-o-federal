// Conta de quem comprou pelo link: criar a senha, entrar com CPF e juntar a compra a uma conta que já existe.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
async function sha256(t: string): Promise<string> {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
type Result = { status: number; body: Record<string, unknown> };
const no = (error: string, status = 400, extra = {}): Result => ({ status, body: { error, ...extra } });

// deno-lint-ignore no-explicit-any
async function paid(db: any, guestId: string): Promise<boolean> {
  const { count } = await db.from("pool_purchases").select("id", { count: "exact", head: true }).eq("user_id", guestId);
  return (count ?? 0) > 0;
}
const session = async (email: string, password: string) => {
  const auth = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });
  const { data, error } = await auth.auth.signInWithPassword({ email, password });
  return error || !data.session ? null : { access_token: data.session.access_token, refresh_token: data.session.refresh_token, user_id: data.user!.id };
};

/** Cria a conta com os dados da compra. Chamada só depois de provar a posse da compra (aparelho ou código no telefone). */
// deno-lint-ignore no-explicit-any
export async function createAccount(db: any, guest: any, password: string): Promise<Result> {
  const { data: taken } = await db.from("profiles").select("user_id").eq("cpf", guest.cpf).limit(1);
  if (taken?.length) return no("Este CPF já tem conta. Entre com a sua senha para juntar as cotas.", 409, { has_account: true });
  // o telefone pode já estar em outra conta (família): nesse caso a conta nasce sem ele
  const local = guest.phone.replace(/^55/, "");
  const { data: phones } = await db.from("profiles").select("phone").not("phone", "is", null);
  // deno-lint-ignore no-explicit-any
  const used = (phones ?? []).some((p: any) => digits(p.phone).replace(/^55(?=\d{10,11}$)/, "") === local);
  const email = `${guest.id}@conta.sortecompartilhada.com.br`;
  const create = (phone?: string) => db.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: { full_name: guest.full_name, cpf: guest.cpf, ...(phone ? { phone } : {}) },
  });
  let { data, error } = await create(used ? undefined : local);
  if (error && !used) ({ data, error } = await create());
  if (error) { console.error("createUser", error.message); return no("Não foi possível criar a conta agora. Suas cotas estão garantidas; tente de novo em instantes.", 500); }
  const { error: ae } = await db.rpc("attach_guest", { p_guest: guest.id, p_user: data.user.id });
  if (ae) { console.error("attach_guest", ae.message); return no("A conta foi criada, mas as cotas ainda não apareceram. Fale com a gente pelo WhatsApp.", 500); }
  return { status: 200, body: { success: true, session: await session(email, password) } };
}

// deno-lint-ignore no-explicit-any
export async function accountAction(db: any, body: any, req: Request): Promise<Result> {
  const findGuest = async () => {
    if (!/^[0-9a-f]{64}$/.test(String(body.guest_token ?? ""))) return null;
    const { data } = await db.from("guest_buyers").select("*").eq("token_hash", await sha256(body.guest_token)).maybeSingle();
    return data;
  };
  if (body.action === "create_password") {
    const guest = await findGuest();
    if (!guest) return no("Compra não encontrada neste aparelho.", 404);
    if (guest.claimed_by) return no("Esta compra já tem conta. Entre com o seu CPF e a senha.", 409, { has_account: true });
    if (String(body.password ?? "").length < 6) return no("A senha deve ter pelo menos 6 caracteres.");
    if (!(await paid(db, guest.id))) return no("O pagamento ainda não foi confirmado.");
    return await createAccount(db, guest, body.password);
  }
  if (body.action === "login") {
    const cpf = digits(body.cpf);
    if (cpf.length !== 11 || !body.password) return no("Informe o CPF e a senha.");
    const { data: ok } = await db.rpc("allow_hit", { p_key: `entrar:${cpf}`, p_max: 10, p_minutes: 15 });
    if (ok !== true) return no("Muitas tentativas. Espere 15 minutos e tente de novo.", 429);
    const { data: p } = await db.from("profiles").select("user_id").eq("cpf", cpf).order("created_at").limit(1);
    const { data: u } = p?.length ? await db.auth.admin.getUserById(p[0].user_id) : { data: null };
    const s = u?.user?.email ? await session(u.user.email, String(body.password)) : null;
    if (!s) return no("CPF ou senha incorretos.", 401);
    let attached = false;
    const guest = body.guest_token ? await findGuest() : null;
    if (guest && guest.cpf === cpf && !guest.claimed_by && (await paid(db, guest.id))) {
      const { error } = await db.rpc("attach_guest", { p_guest: guest.id, p_user: s.user_id });
      if (error) console.error("attach_guest", error.message); else attached = true;
    }
    return { status: 200, body: { success: true, attached, session: s } };
  }
  // O administrador gera um link de uso único e envia para o telefone do cadastro
  if (body.action === "create_link") {
    const jwt = req.headers.get("authorization")?.replace(/^Bearer /i, "") ?? "";
    const { data: me } = await db.auth.getUser(jwt);
    const isAdmin = async (id: string) => (await db.rpc("has_role", { _user_id: id, _role: "admin" })).data === true;
    if (!me?.user || !(await isAdmin(me.user.id))) return no("Acesso negado", 403);
    const target = String(body.user_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(target)) return no("Pessoa não encontrada.", 404);
    if (target !== me.user.id && (await isAdmin(target))) return no("Não é possível trocar a senha de outro administrador.", 403);
    const { data: p } = await db.from("profiles").select("user_id").eq("user_id", target).maybeSingle();
    if (!p) {
      const { data: g } = await db.from("guest_buyers").select("id").eq("id", target).is("claimed_by", null).maybeSingle();
      if (!g || !(await paid(db, g.id))) return no("Pessoa não encontrada.", 404);
    }
    const token = [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, "0")).join("");
    await db.from("password_links").update({ used_at: new Date().toISOString() }).eq("user_id", target).is("used_at", null);
    const { error } = await db.from("password_links").insert({ token_hash: await sha256(token), user_id: target, created_by: me.user.id });
    if (error) throw error;
    return { status: 200, body: { success: true, token } };
  }
  if (body.action === "use_link") {
    if (String(body.password ?? "").length < 6) return no("A senha deve ter pelo menos 6 caracteres.");
    const hash = await sha256(String(body.token ?? ""));
    // marca como usado antes de trocar a senha: dois toques não usam o mesmo link duas vezes
    const { data: link } = await db.from("password_links").update({ used_at: new Date().toISOString() })
      .eq("token_hash", hash).is("used_at", null).gt("expires_at", new Date().toISOString()).select("user_id").maybeSingle();
    if (!link) return no("Este link já foi usado ou venceu. Peça outro.", 410);
    const release = () => db.from("password_links").update({ used_at: null }).eq("token_hash", hash);
    const { data: guest } = await db.from("guest_buyers").select("*").eq("id", link.user_id).maybeSingle();
    if (guest?.claimed_by) return no("Você já criou sua senha. Entre com o seu CPF.", 409);
    if (guest) {
      const r = await createAccount(db, guest, body.password);
      if (r.status !== 200) { if (r.status >= 500) await release(); return r; }
      // o link foi para o telefone da compra: traz também as outras compras do mesmo CPF e telefone
      const { data: p } = await db.from("profiles").select("user_id").eq("cpf", guest.cpf).limit(1);
      const { data: others } = await db.from("guest_buyers").select("id").eq("cpf", guest.cpf).eq("phone", guest.phone).is("claimed_by", null);
      for (const o of p?.length ? others ?? [] : []) await db.rpc("attach_guest", { p_guest: o.id, p_user: p[0].user_id });
      return r;
    }
    const { data: u, error } = await db.auth.admin.updateUserById(link.user_id, { password: body.password });
    if (error) { console.error("updateUser", error.message); await release(); return no("Não foi possível salvar a senha agora. Tente de novo.", 500); }
    return { status: 200, body: { success: true, session: u.user?.email ? await session(u.user.email, body.password) : null } };
  }
  return no("Atualize a página e tente de novo.");
}
