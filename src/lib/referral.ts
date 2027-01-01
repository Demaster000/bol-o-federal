import { supabase } from '@/integrations/supabase/client';

const KEY = 'sorte_indicacao';
const DAYS_30 = 30 * 24 * 60 * 60 * 1000;
const valid = (c: string | null): c is string => !!c && /^[0-9a-z]{8}$/i.test(c);

/** Guarda quem indicou, para valer mesmo se a pessoa navegar pelo site antes de comprar. */
export const captureReferral = () => {
  const code = new URLSearchParams(window.location.search).get('ref');
  if (!valid(code)) return;
  try { localStorage.setItem(KEY, JSON.stringify({ code: code.toUpperCase(), at: Date.now() })); } catch { /* navegação privada */ }
};
export const savedReferral = (): string | undefined => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return s && Date.now() - s.at < DAYS_30 && valid(s.code) ? s.code : undefined;
  } catch { return undefined; }
};
export const clearReferral = () => { try { localStorage.removeItem(KEY); } catch { /* navegação privada */ } };

const codes = new Map<string, Promise<string>>();
/** Código de indicação de quem está logado. */
export const myReferralCode = (userId: string): Promise<string> => {
  if (!codes.has(userId)) {
    codes.set(userId, Promise.resolve(supabase.from('profiles').select('referral_code').eq('user_id', userId).maybeSingle()).then(({ data }) => {
      if (!data?.referral_code) codes.delete(userId);
      return data?.referral_code ?? '';
    }));
  }
  return codes.get(userId)!;
};
