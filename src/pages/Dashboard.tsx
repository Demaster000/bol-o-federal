import { brl } from '@/lib/money';
import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import Header from '@/components/Header';
import { Tables } from '@/integrations/supabase/types';
import { Bell, Calendar } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ClaimPrizeDialog from '@/components/ClaimPrizeDialog';
import ReferralSection from '@/components/ReferralSection';
import PoolGames from '@/components/PoolGames';
import BuyQuotaDialog, { type PendingPix } from '@/components/BuyQuotaDialog';
import { Link, Navigate } from 'react-router-dom';
import Balls from '@/components/Balls';
import Footer from '@/components/Footer';
import PageTitle from '@/components/PageTitle';
import { lotteryColor } from '@/lib/lottery';

type PurchaseWithPool = Tables<'pool_purchases'> & {
  pools: (Tables<'pools'> & { lottery_types: Tables<'lottery_types'> | null }) | null;
};

type PendingPurchase = PendingPix & { pools: PurchaseWithPool['pools'] };

const Dashboard = () => {
  const { user, loading: authLoading } = useAuth();
  const [purchases, setPurchases] = useState<PurchaseWithPool[]>([]);
  const [claimedPurchases, setClaimedPurchases] = useState<Map<string, { status: string; reason?: string }>>(new Map());
  const [pending, setPending] = useState<PendingPurchase[]>([]);
  const [resume, setResume] = useState<PendingPurchase | null>(null);
  const [loading, setLoading] = useState(true);
  const [notifications, setNotifications] = useState<Tables<'notifications'>[]>([]);
  const [claimDialog, setClaimDialog] = useState<{
    open: boolean;
    purchaseId: string;
    poolId: string;
    poolTitle: string;
    lotteryName: string;
    concurso: string;
    amount: number;
  }>({ open: false, purchaseId: '', poolId: '', poolTitle: '', lotteryName: '', concurso: '', amount: 0 });

  const fetchData = async () => {
    if (!user) return;
    const [purchasesRes, claimsRes, notifRes, pendingRes] = await Promise.all([
      supabase
        .from('pool_purchases')
        .select('*, pools(*, lottery_types(*))')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false }),
      supabase
        .from('prize_claims')
        .select('purchase_id, status, rejection_reason')
        .eq('user_id', user.id),
      supabase
        .from('notifications')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false }),
      supabase
        .from('pix_payments')
        .select('id, quantity, total_amount, qr_code, qr_code_image, expires_at, pools(*, lottery_types(*))')
        .eq('user_id', user.id)
        .eq('status', 'pending')
        .not('qr_code', 'is', null)
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false }),
    ]);
    setPending((pendingRes.data ?? []) as unknown as PendingPurchase[]);
    setLoading(false);
    if (purchasesRes.data) setPurchases(purchasesRes.data as PurchaseWithPool[]);
    if (claimsRes.data) {
      const map = new Map<string, { status: string; reason?: string }>();
      claimsRes.data.forEach((c: any) => {
        if (c.purchase_id) {
          const existing = map.get(c.purchase_id);
          // Keep the most recent non-rejected claim, or the rejected one if no other exists
          if (!existing || existing.status === 'rejected') {
            map.set(c.purchase_id, { status: c.status, reason: c.rejection_reason });
          }
        }
      });
      setClaimedPurchases(map);
    }
    if (notifRes.data) setNotifications(notifRes.data as Tables<'notifications'>[]);

    if (notifRes.data && notifRes.data.some((n: any) => !n.read)) {
      await supabase
        .from('notifications')
        .update({ read: true })
        .eq('user_id', user.id)
        .eq('read', false);
    }
  };

  const updateClaimStatus = async (purchaseId: string) => {
    if (!user) return;
    // Aguardar um pouco para garantir que o banco de dados foi atualizado
    await new Promise(resolve => setTimeout(resolve, 500));
    const { data } = await supabase
      .from('prize_claims')
      .select('purchase_id, status, rejection_reason')
      .eq('user_id', user.id)
      .eq('purchase_id', purchaseId)
      .single();

    if (data) {
      setClaimedPurchases(prev => new Map(prev).set(purchaseId, { 
        status: (data as any).status, 
        reason: (data as any).rejection_reason 
      }));
    } else {
      // Se não encontrar, recarregar todos os dados
      fetchData();
    }
  };

  useEffect(() => {
    fetchData();
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel('dashboard-realtime')
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${user.id}`,
      }, () => { fetchData(); })
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'prize_claims',
        filter: `user_id=eq.${user.id}`,
      }, () => { fetchData(); })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'prize_claims',
        filter: `user_id=eq.${user.id}`,
      }, () => { fetchData(); })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'pools',
      }, () => { fetchData(); })
      .on('postgres_changes', {
        event: 'DELETE',
        schema: 'public',
        table: 'pools',
      }, () => { fetchData(); })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user]);

  const statusLabel: Record<string, string> = {
    open: 'Aberto',
    closed: 'Fechado',
    drawn: 'Sorteado',
    paid: 'Pago',
  };

  const calcPrizePerQuota = (pool: PurchaseWithPool['pools'], quantity: number) => {
    if (!pool || !pool.prize_amount || !pool.sold_quotas || pool.sold_quotas === 0) return 0;
    const netPrize = Number(pool.prize_amount) * 0.9;
    return Math.floor((netPrize / pool.sold_quotas) * quantity * 100) / 100;
  };

  const calcEstimatePerQuota = (pool: PurchaseWithPool['pools']) => {
    if (!pool || !pool.prize_amount || !pool.sold_quotas || pool.sold_quotas === 0) return 0;
    return (Number(pool.prize_amount) * 0.9) / pool.sold_quotas;
  };

  const isDone = (p: PurchaseWithPool) => p.pools?.status === 'drawn' || p.pools?.status === 'paid';
  const running = purchases.filter((p) => !isDone(p));
  const finished = purchases.filter(isDone);
  const nextDraw = running.map((p) => p.pools?.draw_date).filter((d): d is string => !!d && new Date(d).getTime() > Date.now()).sort()[0];
  const toReceive = finished.reduce((sum, p) => {
    const status = claimedPurchases.get(p.id)?.status;
    return status === 'paid' ? sum : sum + calcPrizePerQuota(p.pools, p.quantity);
  }, 0);
  const activeQuotas = running.reduce((sum, p) => sum + p.quantity, 0);
  const firstName = String(user?.user_metadata?.full_name ?? '').trim().split(/\s+/)[0];
  const unread = notifications.filter((n) => !n.read);

  const card = (p: PurchaseWithPool) => {
    const lotteryName = p.pools?.lottery_types?.name ?? '';
    const color = lotteryColor(lotteryName);
    const drawn = isDone(p);
    const numbers = (p.pools?.result as { numbers?: string } | null)?.numbers;
    const prize = calcPrizePerQuota(p.pools, p.quantity);
    const estimate = calcEstimatePerQuota(p.pools);
    const claim = claimedPurchases.get(p.id);
    const claimed = !!claim && claim.status !== 'rejected';

    return (
      <li key={p.id} className="ticket flex flex-col">
        <div className="ticket-top flex flex-1 flex-col overflow-hidden rounded-t-2xl bg-card">
          <p className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm font-semibold text-white" style={{ background: color }}>
            {lotteryName}<span className="rounded-full bg-black/25 px-2.5 py-0.5">{statusLabel[p.pools?.status ?? 'open']}</span>
          </p>
          <div className="flex flex-1 flex-col gap-3 p-4">
            <div>
              <h3 className="text-lg font-bold leading-snug text-foreground">{p.pools?.title}</h3>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground"><Calendar className="h-4 w-4" /> {p.pools?.draw_date ? `Sorteio em ${new Date(p.pools.draw_date).toLocaleDateString('pt-BR')}` : 'Sorteio com data a definir'}</p>
            </div>

            {drawn && numbers && <Balls numbers={numbers} color={color} />}

            {!drawn && estimate > 0 && (
              <p className="text-sm leading-relaxed text-muted-foreground">
                Se o prêmio estimado sair, você receberia <strong className="text-foreground">{brl(estimate * p.quantity)}</strong> com as cotas vendidas até agora. O valor diminui conforme mais cotas são vendidas.
              </p>
            )}

            {drawn && prize > 0 && (
              <div className="rounded-xl bg-secondary p-4 text-secondary-foreground">
                <p className="text-sm font-semibold">Seu prêmio<span className="block font-display text-3xl font-extrabold leading-tight">{brl(prize)}</span></p>
                {claimed ? (
                  <p className="mt-2 text-sm font-semibold">
                    {claim.status === 'paid' ? 'Pago' : claim.status === 'in_progress' ? 'Pagamento em andamento' : 'Pedido enviado. Aguarde o pagamento.'}
                  </p>
                ) : (
                  <>
                    {claim?.status === 'rejected' && (
                      <p className="mt-2 rounded-lg bg-card p-2.5 text-sm text-destructive"><strong className="block">Pedido recusado</strong>{claim.reason}</p>
                    )}
                    <Button
                      size="lg"
                      className="mt-3 w-full bg-mata font-bold text-white hover:bg-mata/90"
                      onClick={() => setClaimDialog({ open: true, purchaseId: p.id, poolId: p.pool_id, poolTitle: p.pools?.title ?? '', lotteryName, concurso: p.pools?.title ?? '', amount: prize })}
                    >
                      {claim?.status === 'rejected' ? 'Pedir de novo' : 'Receber prêmio'}
                    </Button>
                  </>
                )}
              </div>
            )}
            {drawn && prize <= 0 && <p className="text-sm text-muted-foreground">Este bolão não foi premiado.</p>}

            {p.pools && <div className="mt-auto"><PoolGames pool={p.pools} lotteryName={lotteryName} /></div>}
          </div>
          <div className="perforation" />
        </div>
        <div className="ticket-stub flex items-end justify-between rounded-b-2xl bg-card p-4">
          <p className="font-display text-xl font-extrabold text-foreground">{p.quantity} {p.quantity === 1 ? 'cota' : 'cotas'}</p>
          <p className="text-sm text-muted-foreground">{Number(p.total_paid) > 0 ? `Pago ${brl(p.total_paid)}` : 'Cota grátis'}</p>
        </div>
      </li>
    );
  };

  if (!authLoading && !user) return <Navigate to="/login" replace />;

  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <PageTitle wide title={firstName ? `Olá, ${firstName}` : 'Meus bolões'} text={firstName ? 'Aqui estão seus bolões.' : undefined}>
        {!loading && purchases.length > 0 && (
          <dl className="mt-5 flex flex-wrap gap-x-10 gap-y-4">
            {toReceive > 0 && <div><dt className="text-sm text-white/85">Prêmios a receber</dt><dd className="font-display text-3xl font-extrabold text-secondary">{brl(toReceive)}</dd></div>}
            <div><dt className="text-sm text-white/85">Cotas em jogo</dt><dd className="font-display text-3xl font-extrabold">{activeQuotas}</dd></div>
            <div><dt className="text-sm text-white/85">Próximo sorteio</dt><dd className="font-display text-3xl font-extrabold">{nextDraw ? new Date(nextDraw).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : 'A definir'}</dd></div>
          </dl>
        )}
      </PageTitle>

      <main className="container mx-auto w-full flex-1 space-y-8 px-4 py-6 md:py-10">
        {(unread.length > 0 || pending.length > 0) && (
          <div className="space-y-3">
            {pending.map((p) => (
              <section key={p.id} aria-label="PIX em aberto" className="flex items-center justify-between gap-4 rounded-2xl bg-secondary p-4 text-secondary-foreground">
                <p className="min-w-0">
                  <strong className="block">PIX em aberto: {brl(p.total_amount)}</strong>
                  <span className="block truncate text-sm">{p.quantity} {p.quantity === 1 ? 'cota' : 'cotas'} em {p.pools?.title}</span>
                  <span className="block text-sm">Pague até {new Date(p.expires_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
                </p>
                <Button size="lg" onClick={() => setResume(p)} className="shrink-0 bg-mata font-bold text-white hover:bg-mata/90">Pagar</Button>
              </section>
            ))}
            {unread.map((n) => (
              <p key={n.id} className="flex items-start gap-3 rounded-2xl bg-accent p-4 text-accent-foreground"><Bell className="mt-0.5 h-5 w-5 shrink-0" /> {n.message}</p>
            ))}
          </div>
        )}

        {loading ? (
          <div className="h-64 animate-pulse rounded-2xl bg-card" aria-label="Carregando" />
        ) : purchases.length === 0 ? (
          <div className="rounded-2xl border-2 border-dashed border-border p-6">
            <p className="font-display text-xl font-extrabold text-foreground">Você ainda não tem cotas</p>
            <p className="mt-1 text-muted-foreground">Depois da compra, seus jogos e resultados aparecem aqui.</p>
            <Button asChild size="lg" className="mt-4 font-bold"><Link to="/">Ver bolões abertos</Link></Button>
          </div>
        ) : (
          [{ title: 'Em andamento', list: running }, { title: 'Encerrados', list: finished }].filter((g) => g.list.length > 0).map((g) => (
            <section key={g.title}>
              <h2 className="mb-4 text-2xl font-extrabold text-foreground">{g.title}</h2>
              <ul className="grid items-stretch gap-5 sm:grid-cols-2 lg:grid-cols-3">{g.list.map(card)}</ul>
            </section>
          ))
        )}

        <ReferralSection />
      </main>
      <Footer />

      <BuyQuotaDialog pool={resume?.pools ?? null} resume={resume} open={!!resume} onClose={() => { setResume(null); fetchData(); }} onSuccess={fetchData} />

      <ClaimPrizeDialog
        open={claimDialog.open}
        onClose={() => setClaimDialog(prev => ({ ...prev, open: false }))}
        onSuccess={() => updateClaimStatus(claimDialog.purchaseId)}
        purchaseId={claimDialog.purchaseId}
        poolId={claimDialog.poolId}
        poolTitle={claimDialog.poolTitle}
        lotteryName={claimDialog.lotteryName}
        concurso={claimDialog.concurso}
        amount={claimDialog.amount}
      />
    </div>
  );
};

export default Dashboard;
