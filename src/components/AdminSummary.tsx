import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { brl } from '@/lib/money';

interface AdminSummaryProps {
  pools: Tables<'pools'>[];
  onOpen: (tab: string) => void;
}

const startOfToday = () => {
  const day = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  return new Date(`${day}T00:00:00-03:00`).toISOString();
};

/** O que precisa de atenção agora. Cada quadro leva à aba certa. */
const AdminSummary = ({ pools, onOpen }: AdminSummaryProps) => {
  const [data, setData] = useState<{ total: number; quotas: number; claims: number; review: number } | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    Promise.all([
      supabase.from('pool_purchases').select('quantity, total_paid').gte('created_at', startOfToday()).gt('total_paid', 0),
      supabase.from('prize_claims').select('id', { count: 'exact', head: true }).in('status', ['pending', 'in_progress']),
      supabase.from('pix_payments').select('id', { count: 'exact', head: true }).not('financial_review_at' as 'status', 'is', null),
    ]).then(([sales, claims, review]) => {
      if (sales.error || claims.error || review.error) return setError(true);
      setData({
        total: (sales.data ?? []).reduce((s, p) => s + Number(p.total_paid), 0),
        quotas: (sales.data ?? []).reduce((s, p) => s + p.quantity, 0),
        claims: claims.count ?? 0,
        review: review.count ?? 0,
      });
    });
  }, [pools]);

  const now = Date.now();
  const waiting = pools.filter((p) => ['open', 'closed'].includes(p.status ?? '') && p.draw_date && new Date(p.draw_date).getTime() < now).length;
  if (error) return <p className="mb-6 text-sm text-destructive">Não foi possível carregar o resumo de hoje.</p>;

  const items = [
    { label: 'Vendas de hoje', value: data ? brl(data.total) : '…', note: data ? `${data.quotas} ${data.quotas === 1 ? 'cota' : 'cotas'}` : '', tab: 'metrics', alert: false },
    { label: 'Falta publicar resultado', value: waiting, note: waiting === 1 ? 'bolão já sorteado' : 'bolões já sorteados', tab: 'pools', alert: waiting > 0 },
    { label: 'Prêmios a pagar', value: data?.claims ?? '…', note: 'pedidos abertos', tab: 'claims', alert: !!data?.claims },
    { label: 'PIX para revisar', value: data?.review ?? '…', note: 'pagamentos', tab: 'pix-settings', alert: !!data?.review },
  ];
  return (
    <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map((i) => (
        <button key={i.label} type="button" onClick={() => onOpen(i.tab)} className={`rounded-xl border bg-card p-4 text-left transition-colors hover:bg-muted ${i.alert ? 'border-secondary' : 'border-border'}`}>
          <span className="block text-sm text-muted-foreground">{i.label}</span>
          <span className={`block font-display text-xl font-bold ${i.alert ? 'text-secondary' : 'text-foreground'}`}>{i.value}</span>
          <span className="block text-xs text-muted-foreground">{i.note}</span>
        </button>
      ))}
    </div>
  );
};

export default AdminSummary;
