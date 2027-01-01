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
export async function accountAction(db: any, body: any): Promise<Result | null> {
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
  return null;
}
