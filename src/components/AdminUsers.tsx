import { brl } from '@/lib/money';
import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Input } from '@/components/ui/input';
import { Search, User, Ticket, DollarSign, KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import type { OutgoingMessage } from '@/components/SendMessageDialog';
import { passwordMessage } from '@/lib/messages';

interface UserInfo {
  user_id: string;
  full_name: string | null;
  phone: string | null;
  created_at: string | null;
  total_spent: number;
  total_quotas: number;
  purchases_count: number;
  cpf: string | null;
  guest: boolean;
}

const AdminUsers = ({ onSend }: { onSend: (m: OutgoingMessage) => void }) => {
  const { toast } = useToast();
  const [linking, setLinking] = useState('');
  const [users, setUsers] = useState<UserInfo[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchUsers = async () => {
      setLoading(true);
      const [profilesRes, purchasesRes, guestsRes] = await Promise.all([
        supabase.from('profiles').select('*').order('created_at', { ascending: false }),
        supabase.from('pool_purchases').select('user_id, quantity, total_paid'),
        supabase.from('guest_buyers').select('id, full_name, phone, cpf, created_at').is('claimed_by', null).order('created_at', { ascending: false }),
      ]);

      const profiles = profilesRes.data ?? [];
      const purchases = purchasesRes.data ?? [];

      const purchaseMap: Record<string, { spent: number; quotas: number; count: number }> = {};
      purchases.forEach(p => {
        if (!purchaseMap[p.user_id]) purchaseMap[p.user_id] = { spent: 0, quotas: 0, count: 0 };
        purchaseMap[p.user_id].spent += p.total_paid ?? 0;
        purchaseMap[p.user_id].quotas += p.quantity ?? 0;
        purchaseMap[p.user_id].count += 1;
      });

      // quem pagou pelo link e ainda não criou a senha também aparece
      const people = [
        ...(guestsRes.data ?? []).filter(g => purchaseMap[g.id]).map(g => ({ user_id: g.id, full_name: g.full_name, phone: g.phone.replace(/^55/, ''), cpf: g.cpf, created_at: g.created_at, guest: true })),
        ...profiles.map(p => ({ user_id: p.user_id, full_name: p.full_name, phone: p.phone, cpf: p.cpf, created_at: p.created_at, guest: false })),
      ];
      setUsers(people.map(p => ({
        cpf: p.cpf,
        guest: p.guest,
        user_id: p.user_id,
        full_name: p.full_name,
        phone: p.phone,
        created_at: p.created_at,
        total_spent: purchaseMap[p.user_id]?.spent ?? 0,
        total_quotas: purchaseMap[p.user_id]?.quotas ?? 0,
        purchases_count: purchaseMap[p.user_id]?.count ?? 0,
      })));
      setLoading(false);
    };
    fetchUsers();
  }, []);

  const createLink = async (u: UserInfo) => {
    setLinking(u.user_id);
    const { data: s } = await supabase.auth.getSession();
    const r = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/whatsapp-reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${s.session?.access_token}` },
      body: JSON.stringify({ action: 'create_link', user_id: u.user_id }),
    }).then(async (x) => ({ ok: x.ok, ...(await x.json()) })).catch(() => ({ ok: false, error: 'Sem conexão. Tente de novo.' }));
    setLinking('');
    if (!r.ok) return toast({ title: 'Não deu certo', description: r.error, variant: 'destructive' });
    onSend({
      title: u.guest ? 'Link para criar a senha' : 'Link de nova senha', phone: u.phone,
      description: u.phone ? `Vai para ${u.phone}, o telefone do cadastro. Não envie para outro número.` : 'Este cadastro não tem telefone. Antes de enviar, confirme que é a própria pessoa.',
      text: passwordMessage(u.full_name, `${window.location.origin}/nova-senha#${r.token}`, !u.guest),
    });
  };

  const digits = search.replace(/\D/g, '');
  const filtered = users.filter(u =>
    !search || (u.full_name?.toLowerCase().includes(search.toLowerCase())) || (digits.length > 2 && [u.phone, u.cpf].some(v => v?.replace(/\D/g, '').includes(digits)))
  );

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          className="bg-muted pl-9 h-9 text-sm"
          placeholder="Buscar por nome, CPF ou telefone..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="text-xs text-muted-foreground">{filtered.length} usuário(s)</div>

      <div className="space-y-2 max-h-[60vh] overflow-y-auto">
        {loading ? (
          <div className="text-center py-8 text-muted-foreground text-sm">Carregando...</div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground text-sm">Nenhum usuário encontrado.</div>
        ) : filtered.map((u) => (
          <div key={u.user_id} className="rounded-xl border border-border bg-card p-3 sm:p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-full bg-primary/20 flex items-center justify-center shrink-0">
                  <User className="h-4 w-4 text-primary" />
                </div>
                <div>
                  <p className="font-semibold text-foreground text-sm">{u.full_name ?? 'Sem nome'}{u.guest && <span className="ml-2 font-normal text-muted-foreground">sem conta</span>}</p>
                  <p className="text-[10px] text-muted-foreground">
                    {u.phone ?? '—'} • Cadastro: {u.created_at ? new Date(u.created_at).toLocaleDateString('pt-BR') : '—'}
                  </p>
                </div>
              </div>
              <div className="flex gap-3 text-right shrink-0">
                <div>
                  <div className="flex items-center gap-1 text-muted-foreground"><Ticket className="h-3 w-3" /><span className="text-[10px]">Cotas</span></div>
                  <p className="font-display font-bold text-xs text-foreground">{u.total_quotas}</p>
                </div>
                <div>
                  <div className="flex items-center gap-1 text-muted-foreground"><DollarSign className="h-3 w-3" /><span className="text-[10px]">Gasto</span></div>
                  <p className="font-display font-bold text-xs text-foreground">{brl(u.total_spent)}</p>
                </div>
              </div>
            </div>
            <Button variant="outline" className="mt-3 h-10" disabled={linking === u.user_id} onClick={() => createLink(u)}>
              <KeyRound className="mr-2 h-4 w-4" /> {linking === u.user_id ? 'Gerando...' : u.guest ? 'Link para criar senha' : 'Nova senha'}
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
};

export default AdminUsers;
