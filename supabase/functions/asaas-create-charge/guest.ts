// Compra por link, sem conta. Confere os dados, limita reservas e guarda quem está comprando.
export const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
export function validCpf(cpf: string): boolean {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  for (const n of [9, 10]) {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(cpf[i]) * (n + 1 - i);
    if (((s * 10) % 11) % 10 !== Number(cpf[n])) return false;
  }
  return true;
}
/** Celular ou fixo com DDD; devolve com 55, ou "" se não parece um telefone. */
export function normalPhone(v: unknown): string {
  let d = digits(v);
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
  return /^[1-9]\d(9\d{8}|[2-5]\d{7})$/.test(d) ? "55" + d : "";
}
export async function sha256(t: string): Promise<string> {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
export class UserError extends Error {}

// deno-lint-ignore no-explicit-any
export async function guestBuyer(db: any, g: any, quantity: number, ip: string): Promise<{ id: string; token: string; name: string; cpf: string; phone: string }> {
  const name = String(g?.name ?? "").trim().replace(/\s+/g, " ").slice(0, 120), cpf = digits(g?.cpf), phone = normalPhone(g?.phone);
  if (name.split(" ").length < 2) throw new UserError("Informe seu nome completo.");
  if (!validCpf(cpf)) throw new UserError("CPF inválido. Confira os números.");
  if (!phone) throw new UserError("Telefone inválido. Informe o DDD e o número.");
  if (g?.accepted !== true) throw new UserError("É preciso aceitar as regras para continuar.");
  if (quantity > 50) throw new UserError("Sem cadastro, o limite é de 50 cotas por compra.");

  const { data: ok } = await db.rpc("allow_hit", { p_key: `compra:${ip}`, p_max: 30, p_minutes: 60 });
  if (ok !== true) throw new UserError("Muitas tentativas. Espere alguns minutos e tente de novo.");
  const { data: open } = await db.rpc("guest_open_reservations", { p_cpf: cpf, p_phone: phone });
  if ((open ?? 0) >= 2) throw new UserError("Você já tem 2 PIX em aberto. Pague um deles ou espere 30 minutos.");
  await db.rpc("cleanup_guest_buyers");

  // veio pelo link de um amigo: o banco confere se é cliente novo. Falha aqui não impede a compra
  const refer = async (id: string) => {
    if (typeof g?.ref !== "string" || !/^[0-9a-z]{8}$/i.test(g.ref)) return;
    const { error } = await db.rpc("register_guest_referral", { p_guest: id, p_code: g.ref });
    if (error) console.error("register_guest_referral", error.message);
  };

  // mesmo aparelho, mesmo CPF e telefone: junta com a compra anterior
  if (typeof g?.token === "string" && /^[0-9a-f]{64}$/.test(g.token)) {
    const { data: old } = await db.from("guest_buyers").select("id,cpf,phone,claimed_by").eq("token_hash", await sha256(g.token)).maybeSingle();
    if (old && !old.claimed_by && old.cpf === cpf && old.phone === phone) { await refer(old.id); return { id: old.id, token: g.token, name, cpf, phone }; }
  }
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, "0")).join("");
  const { data: row, error } = await db.from("guest_buyers").insert({ full_name: name, cpf, phone, token_hash: await sha256(token) }).select("id").single();
  if (error) throw error;
  await refer(row.id);
  return { id: row.id, token, name, cpf, phone };
}
