import { brl } from '@/lib/money';
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

interface ReviewPayment {
  id: string;
  user_id: string;
  quantity: number;
  total_amount: number;
  txid: string | null;
  status: string;
  financial_review_reason: string | null;
  financial_review_at: string;
  pools: { title: string } | null;
}

const AdminPix = () => {
  const [payments, setPayments] = useState<ReviewPayment[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    supabase
      .from('pix_payments')
      .select('*, pools(title)')
      .not('financial_review_at' as 'status', 'is', null)
      .order('financial_review_at' as 'status', { ascending: false })
      .limit(100)
      .then(({ data, error }) => {
        if (error) setError(error.message);
        else setPayments((data ?? []) as unknown as ReviewPayment[]);
      });
  }, []);

  return (
    <div className="rounded-xl border border-border bg-card p-6 space-y-6">
      <div>
        <h3 className="font-display text-lg font-bold text-foreground mb-2">Pagamentos para revisar</h3>
        <p className="text-sm text-muted-foreground mb-3">
          Pagamentos recebidos sem cota disponível, estornos e contestações. Confira cada um no painel do Asaas.
        </p>
        {error && <p className="text-sm text-destructive">Não foi possível carregar: {error}</p>}
        {!error && payments.length === 0 && <p className="text-sm text-muted-foreground">Nenhum pagamento pendente de revisão.</p>}
        <div className="space-y-2">
          {payments.map((p) => (
            <div key={p.id} className="rounded-lg bg-muted p-3 text-sm space-y-1">
              <p className="font-medium text-foreground">{p.pools?.title ?? 'Bolão'} • {p.quantity} cota(s) • {brl(Number(p.total_amount))}</p>
              <p className="text-xs text-muted-foreground">{p.financial_review_reason} • {new Date(p.financial_review_at).toLocaleString('pt-BR')}</p>
              <p className="text-xs text-muted-foreground break-all">Cobrança Asaas: {p.txid ?? '-'} • Usuário: {p.user_id}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-border p-4 space-y-2">
        <h4 className="font-semibold text-foreground text-sm">Como funciona o PIX (Asaas)</h4>
        <ul className="text-xs text-muted-foreground space-y-1.5 list-disc pl-4">
          <li>As cotas ficam reservadas por 30 minutos enquanto o QR Code é pago.</li>
          <li>A compra só é registrada após a confirmação do Asaas.</li>
          <li>PIX pago com atraso registra as cotas se ainda houver disponibilidade; senão, aparece na lista de revisão.</li>
        </ul>
      </div>

      <div className="rounded-lg border border-primary/30 bg-primary/10 p-4">
        <h4 className="font-semibold text-foreground text-sm mb-2">Webhook do Asaas</h4>
        <p className="text-xs text-muted-foreground">Cadastre esta URL no painel do Asaas, com o mesmo token do segredo ASAAS_WEBHOOK_TOKEN:</p>
        <code className="text-xs text-primary mt-1 block break-all">{`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/asaas-webhook`}</code>
      </div>
    </div>
  );
};

export default AdminPix;
