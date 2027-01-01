import { brl } from '@/lib/money';
import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import Header from '@/components/Header';
import { Tables } from '@/integrations/supabase/types';
import { Ticket, Calendar, Trophy, Gift, Bell } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ClaimPrizeDialog from '@/components/ClaimPrizeDialog';
import ReferralSection from '@/components/ReferralSection';
import PoolGames from '@/components/PoolGames';
import BuyQuotaDialog, { type PendingPix } from '@/components/BuyQuotaDialog';
import { Link } from 'react-router-dom';

type PurchaseWithPool = Tables<'pool_purchases'> & {
  pools: (Tables<'pools'> & { lottery_types: Tables<'lottery_types'> | null }) | null;
};

type PendingPurchase = PendingPix & { pools: PurchaseWithPool['pools'] };

const Dashboard = () => {
  const { user } = useAuth();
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

  const LOTTERY_COLORS: Record<string, string> = {
    'Mega-Sena': 'from-[#209869] to-[#1a7a54]',
    'Lotofácil': 'from-[#930089] to-[#6d0066]',
    'Quina': 'from-[#260085] to-[#1a005c]',
    'Lotomania': 'from-[#F78100] to-[#c56800]',
    'Dupla Sena': 'from-[#A61324] to-[#7d0e1b]',
    'Timemania': 'from-[#00c437] to-[#009a2b]',
    'Dia de Sorte': 'from-[#CB8833] to-[#a16c28]',
    'Super Sete': 'from-[#A0CF1B] to-[#7fa316]',
    '+Milionária': 'from-[#002561] to-[#001a45]',
    'Federal': 'from-[#00838F] to-[#006570]',
  };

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

  return (
    <div className="min-h-screen bg-background">
      <Header />
      <div className="container mx-auto px-3 sm:px-4 py-6 sm:py-10">
        {notifications.length > 0 && (
          <div className="mb-6 space-y-2">
            {notifications.filter(n => !n.read).map(n => (
              <motion.div
                key={n.id}
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex items-center gap-3 rounded-lg border border-primary/30 bg-primary/10 p-3"
              >
                <Bell className="h-4 w-4 text-primary shrink-0" />
                <p className="text-sm text-foreground">{n.message}</p>
              </motion.div>
            ))}
          </div>
        )}

        {pending.length > 0 && (
          <section className="mb-6 space-y-2" aria-label="Pagamentos pendentes">
            {pending.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-3 rounded-xl border border-secondary/50 bg-secondary/10 p-4">
                <p className="min-w-0 text-sm text-foreground">
                  <strong className="block truncate">{p.pools?.title}</strong>
                  {p.quantity} {p.quantity === 1 ? 'cota' : 'cotas'} • {brl(p.total_amount)} • pague até {new Date(p.expires_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                </p>
                <Button onClick={() => setResume(p)} className="shrink-0 bg-gradient-green text-primary-foreground">Pagar</Button>
              </div>
            ))}
          </section>
        )}

        <h1 className="mb-5 font-display text-2xl font-bold text-foreground sm:text-3xl">
          Meus <span className="text-gradient-gold">Bolões</span>
        </h1>

        {loading ? (
          <div className="h-48 animate-pulse rounded-xl bg-card" aria-label="Carregando" />
        ) : purchases.length > 0 ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {purchases.map((p, i) => {
              const lotteryName = p.pools?.lottery_types?.name ?? '';
              const gradient = LOTTERY_COLORS[lotteryName] || 'from-primary to-primary/80';
              const isDrawn = p.pools?.status === 'drawn' || p.pools?.status === 'paid';
              const isOpen = p.pools?.status === 'open';
              const isUnlimited = p.pools?.unlimited_quotas ?? false;
              const prizeForUser = calcPrizePerQuota(p.pools, p.quantity);
              const estimatePerQuota = calcEstimatePerQuota(p.pools);
              const alreadyClaimed = claimedPurchases.has(p.id);
              const claimData = claimedPurchases.get(p.id);
              const claimStatus = claimData?.status;
              const rejectionReason = claimData?.reason;

              return (
                <motion.div
                  key={p.id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.05 }}
                  className="rounded-xl border border-border bg-card overflow-hidden"
                >
                  <div className={`bg-gradient-to-r ${gradient} px-4 py-2 flex items-center justify-between`}>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-primary-foreground/90">
                        {lotteryName}
                      </span>
                      {isUnlimited && (
                        <span className="bg-white/20 text-[10px] px-2 py-0.5 rounded-full text-white font-bold">
                          ILIMITADO
                        </span>
                      )}
                    </div>
                    <span className="text-xs bg-background/20 px-2 py-0.5 rounded-full text-primary-foreground/80">
                      {statusLabel[p.pools?.status ?? 'open']}
                    </span>
                  </div>
                  <div className="p-4 space-y-3">
                    <div className="flex flex-col gap-1">
                      <h3 className="font-display font-bold text-foreground">{p.pools?.title}</h3>
                      {isUnlimited && isOpen && (
                        <span className="bg-primary/10 text-primary text-[10px] font-bold px-2 py-0.5 rounded border border-primary/20 w-fit">
                          MAIS CHANCES DE GANHARMOS
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-sm text-muted-foreground">
                      <span className="flex items-center gap-1.5">
                        <Ticket className="h-3.5 w-3.5" />
                        {p.quantity} {p.quantity === 1 ? 'cota' : 'cotas'}
                      </span>
                      <span className="flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5" />
                        {p.pools?.draw_date
                          ? new Date(p.pools.draw_date).toLocaleDateString('pt-BR')
                          : 'A definir'}
                      </span>
                    </div>

                    {isOpen && estimatePerQuota > 0 && (
                      <p className="text-sm text-muted-foreground">
                        Se o prêmio estimado sair, suas cotas receberiam <strong className="text-foreground">{brl(estimatePerQuota * p.quantity)}</strong> com as cotas vendidas até agora. O valor diminui conforme mais cotas são vendidas.
                      </p>
                    )}

                    {isDrawn && p.pools?.result && (
                      <div className="rounded-lg bg-primary/10 border border-primary/20 p-3 space-y-1">
                        <p className="text-xs text-muted-foreground">Números sorteados</p>
                        <p className="text-sm font-semibold text-foreground">
                          {(p.pools.result as any).numbers}
                        </p>
                      </div>
                    )}

                    {p.pools && <PoolGames pool={p.pools} lotteryName={lotteryName} />}

                    <div className="pt-2 border-t border-border">
                      <span className="text-xs text-muted-foreground">Total pago</span>
                      <p className="font-display font-bold text-foreground">{brl(p.total_paid)}</p>
                    </div>

                    {isDrawn && prizeForUser > 0 && (
                      <div className="rounded-lg bg-accent/20 border border-accent/30 p-3">
                        <div className="flex items-center gap-1.5 mb-1">
                          <Gift className="h-4 w-4 text-primary" />
                          <span className="text-xs text-muted-foreground">Seu prêmio</span>
                        </div>
                        <p className="font-display font-bold text-lg text-gradient-gold">
                          {brl(prizeForUser)}
                        </p>
                        {alreadyClaimed && claimStatus !== 'rejected' ? (
                          <div className="space-y-1 mt-1">
                            <p className="text-xs text-primary">✓ Solicitação de recebimento enviada</p>
                            <p className="text-xs text-muted-foreground">
                              Status: <span className={`font-semibold ${
                                claimStatus === 'paid' ? 'text-green-400' :
                                claimStatus === 'in_progress' ? 'text-blue-400' :
                                'text-yellow-400'
                              }`}>
                                {claimStatus === 'paid' ? 'Pago' :
                                 claimStatus === 'in_progress' ? 'Em processamento' :
                                 'Pendente'}
                              </span>
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-2 mt-1">
                            {claimStatus === 'rejected' && (
                              <div className="rounded bg-red-500/10 border border-red-500/20 p-2">
                                <p className="text-xs text-red-400 font-semibold">Solicitação recusada</p>
                                {rejectionReason && (
                                  <p className="text-[10px] text-red-400 leading-tight mt-1">
                                    <span className="font-bold">Motivo:</span> {rejectionReason}
                                  </p>
                                )}
                              </div>
                            )}
                            <Button
                              size="sm"
                              className="bg-gradient-green hover:opacity-90 text-primary-foreground w-full"
                              onClick={() =>
                                setClaimDialog({
                                  open: true,
                                  purchaseId: p.id,
                                  poolId: p.pool_id,
                                  poolTitle: p.pools?.title ?? '',
                                  lotteryName,
                                  concurso: p.pools?.title ?? '',
                                  amount: prizeForUser,
                                })
                              }
                            >
                              <Gift className="mr-1.5 h-3.5 w-3.5" />
                              {claimStatus === 'rejected' ? 'Solicitar Novamente' : 'Receber Prêmio'}
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl border border-border bg-card p-12 text-center">
            <Trophy className="mx-auto h-12 w-12 text-muted-foreground/40" />
            <p className="mt-4 text-lg text-muted-foreground">Você ainda não participou de nenhum bolão.</p>
            <Link to="/"><Button className="mt-5 bg-gradient-green text-primary-foreground">Ver bolões abertos</Button></Link>
          </div>
        )}

        <div className="mt-8"><ReferralSection /></div>
      </div>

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
