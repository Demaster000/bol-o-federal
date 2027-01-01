import { supabase } from '@/integrations/supabase/client';

/** Compra feita por link neste aparelho. O código (token) prova a posse da compra até a pessoa ter conta. */
export interface GuestOrder {
  token: string;
  paymentId: string;
  poolId: string;
  cpf: string;
  quantity: number;
  total: number;
  qrCode?: string;
  qrCodeImage?: string;
  expiresAt: string;
}

const KEY = 'sorte_compra';
export const readOrder = (): GuestOrder | null => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; }
};
export const saveOrder = (order: GuestOrder | null) => {
  try { if (order) localStorage.setItem(KEY, JSON.stringify(order)); else localStorage.removeItem(KEY); } catch { /* navegação privada: segue sem guardar */ }
};

export const onlyDigits = (v: string) => v.replace(/\D/g, '');
export const maskCpf = (v: string) => onlyDigits(v).slice(0, 11).replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
export const maskPhone = (v: string) => {
  const d = onlyDigits(v).slice(0, 11);
  if (d.length <= 2) return d;
  const cut = d.length > 10 ? 7 : 6;
  return `(${d.slice(0, 2)}) ${d.slice(2, cut)}${d.length > cut ? `-${d.slice(cut)}` : ''}`;
};
export const validCpf = (v: string) => {
  const c = onlyDigits(v);
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  return [9, 10].every((n) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i);
    return ((s * 10) % 11) % 10 === Number(c[n]);
  });
};

/** Chama uma função do servidor e devolve a mensagem de erro dela, quando houver. */
export const callFunction = async (name: string, body: Record<string, unknown>) => {
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  try {
    const r = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${name}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
    });
    const data = await r.json();
    return { ok: r.ok, data };
  } catch {
    return { ok: false, data: { error: 'Sem conexão. Confira a internet e tente de novo.' } as Record<string, any> };
  }
};

/** Entra com CPF. Com o código da compra, junta as cotas à conta. */
export const loginWithCpf = async (cpf: string, password: string, guestToken?: string): Promise<{ error: Error | null }> => {
  const { ok, data } = await callFunction('whatsapp-reset-password', { action: 'login', cpf, password, guest_token: guestToken });
  if (!ok || !data.session) return { error: new Error(data.error ?? 'Não foi possível entrar agora.') };
  const { error } = await supabase.auth.setSession(data.session);
  return { error };
};
