import { supabase } from '@/integrations/supabase/client';

/** Deixa o número no formato 55 + DDD + número, ou devolve '' se não parece um telefone do Brasil. */
export const normalizePhone = (line: string): string => {
  let d = line.replace(/\D/g, '').replace(/^0+/, '');
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2);
  if (/^[1-9]\d[6-9]\d{7}$/.test(d)) d = `${d.slice(0, 2)}9${d.slice(2)}`; // celular antigo, sem o 9
  return /^[1-9][1-9](9\d{8}|[2-5]\d{7})$/.test(d) ? `55${d}` : '';
};

/** Lê o TXT: um número por linha. */
export const parseList = (text: string) => {
  const phones = new Set<string>();
  const invalid: string[] = [];
  let repeated = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const phone = normalizePhone(line);
    if (!phone) invalid.push(line.trim().slice(0, 40));
    else if (phones.has(phone)) repeated++;
    else phones.add(phone);
  }
  return { phones: [...phones], repeated, invalid };
};

export const showPhone = (p: string) => p.replace(/^55(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3');

export interface Queue { phones: string[]; remaining: number; sent: number; today: number }
export interface Notice { id: string; message: string }

// as tabelas de contatos ainda não estão nos tipos gerados
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
const check = <T,>({ data, error }: { data: T; error: { message: string } | null }): T => { if (error) throw new Error(error.message); return data; };

export const contactsApi = {
  count: async () => {
    const { count, error } = await db.from('contacts').select('phone', { count: 'exact', head: true }).is('opted_out_at', null);
    if (error) throw new Error(error.message);
    return (count ?? 0) as number;
  },
  /** Sem limite de números: vai em partes para o servidor aguentar. */
  import: async (phones: string[], progress: (done: number) => void) => {
    let added = 0;
    for (let i = 0; i < phones.length; i += 2000) {
      added += check<number>(await db.rpc('import_contacts', { p_phones: phones.slice(i, i + 2000) }));
      progress(Math.min(phones.length, i + 2000));
    }
    return added;
  },
  active: async () => check<Notice | null>(await db.from('notices').select('id, message').is('finished_at', null).order('created_at', { ascending: false }).limit(1).maybeSingle()),
  start: async (message: string) => check<Notice>(await db.from('notices').insert({ message }).select('id, message').single()),
  finish: async (id: string) => check(await db.from('notices').update({ finished_at: new Date().toISOString() }).eq('id', id)),
  queue: async (id: string) => check<Queue>(await db.rpc('notice_queue', { p_notice: id, p_limit: 50 })),
  mark: async (id: string, phone: string, status: 'sent' | 'skipped') => check(await db.from('notice_sends').upsert({ notice_id: id, phone, status })),
  optOut: async (phone: string) => check(await db.rpc('opt_out_contact', { p_phone: phone })),
  clear: async () => check(await db.from('contacts').delete().is('opted_out_at', null)),
};
