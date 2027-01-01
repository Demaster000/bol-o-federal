import { brl } from '@/lib/money';
import { useState, useEffect, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { Tables } from '@/integrations/supabase/types';
import { useAuth } from '@/hooks/useAuth';
import Header from '@/components/Header';
import PoolCard from '@/components/PoolCard';
import BuyQuotaDialog from '@/components/BuyQuotaDialog';
import WhatsAppInvite from '@/components/WhatsAppInvite';

import Balls from '@/components/Balls';
import Clover from '@/components/Clover';
import Footer from '@/components/Footer';
import { lotteryColor } from '@/lib/lottery';
import PoolFilters from '@/components/PoolFilters';

type PoolWithType = Tables<'pools'> & { lottery_types: Tables<'lottery_types'> | null };

const STEPS = [
  { title: 'Escolha as cotas', text: 'Veja o prêmio, os jogos e o preço de cada bolão.' },
  { title: 'Pague por PIX', text: 'Informe nome, CPF e WhatsApp. As cotas ficam reservadas por 30 minutos.' },
  { title: 'Crie sua senha', text: 'Com o pagamento confirmado, acompanhe o resultado e peça seu prêmio.' },
];

const Index = () => {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [pools, setPools] = useState<PoolWithType[]>([]);
  const [recentWinnings, setRecentWinnings] = useState<PoolWithType[]>([]);
  const [selectedPool, setSelectedPool] = useState<PoolWithType | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [filters, setFilters] = useState<{ lotteryTypeId?: string; priceRange?: string }>({});

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const poolId = params.get('pool');
    if (poolId) {
      if (!user && !authLoading) {
        navigate(`/bolao/${poolId}`, { replace: true });
        return;
      }
      if (user && pools.length > 0) {
        const pool = pools.find(p => p.id === poolId);
        if (pool) {
          setSelectedPool(pool as PoolWithType);
          setDialogOpen(true);
        }
      }
    }
  }, [pools, user, authLoading]);

  const fetchPools = async () => {
    const { data, error } = await supabase
      .from('pools')
      .select('*, lottery_types(*)')
      .eq('status', 'open')
      .order('created_at', { ascending: false });
    if (data) setPools(data as PoolWithType[]);
    setLoadError(!!error);
    setLoading(false);

    const { data: winnings } = await supabase
      .from('pools')
      .select('*, lottery_types(*)')
      .in('status', ['drawn', 'paid'])
      .not('prize_amount', 'is', null)
      .gt('prize_amount', 0)
      .order('updated_at', { ascending: false })
      .limit(9);
    if (winnings) setRecentWinnings(winnings as PoolWithType[]);
  };

  useEffect(() => { fetchPools(); }, []);

  const filteredPools = useMemo(() => {
    let result = pools;
    if (filters.lotteryTypeId && filters.lotteryTypeId !== 'all') {
      result = result.filter(p => p.lottery_type_id === filters.lotteryTypeId);
    }
    if (filters.priceRange && filters.priceRange !== 'all') {
      const [min, max] = filters.priceRange.includes('+')
        ? [parseFloat(filters.priceRange), Infinity]
        : filters.priceRange.split('-').map(Number);
      result = result.filter(p => p.price_per_quota >= min && p.price_per_quota <= (max || Infinity));
    }
    // esgotados por último
    const full = (p: PoolWithType) => !p.unlimited_quotas && (p.sold_quotas ?? 0) >= p.total_quotas;
    return [...result].sort((a, b) => Number(full(a)) - Number(full(b)));
  }, [pools, filters]);

  const handleBuy = (pool: Tables<'pools'>) => {
    if (!user) {
      navigate(`/bolao/${pool.id}`);
      return;
    }
    setSelectedPool(pool as PoolWithType);
    setDialogOpen(true);
    window.history.replaceState({}, '', `/?pool=${pool.id}`);
  };

  const handleDialogClose = () => {
    setDialogOpen(false);
    window.history.replaceState({}, '', '/');
  };

  const firstName = String(user?.user_metadata?.full_name ?? '').trim().split(/\s+/)[0];

  return (
    <div className="flex min-h-screen flex-col">
      <Header />

      {/* Abertura curta: os bolões aparecem já na primeira tela do celular */}
      <section className="on-mata overflow-hidden bg-mata text-white">
        <div className="container relative mx-auto flex items-center justify-between gap-4 px-4 py-6 md:py-0">
          <div className="relative z-10 max-w-xl md:py-16">
            <h1 className="text-[1.75rem] font-extrabold leading-[1.1] md:text-5xl">
              {user ? `${firstName ? `Olá, ${firstName}. ` : ''}Escolha seu próximo bolão` : 'Mais jogos, divididos em cotas'}
            </h1>
            <p className="mt-3 max-w-[24rem] leading-relaxed text-white/85 md:text-lg">
              {user ? <>Suas cotas e seus PIX em aberto estão em <Link to="/dashboard" className="font-semibold text-secondary underline underline-offset-4">Meus bolões</Link>.</> : 'Escolha um bolão, pague por PIX e acompanhe os jogos e o resultado por aqui. Não precisa de cadastro para comprar.'}
            </p>
          </div>
          <Clover className="hidden w-[23rem] shrink-0 py-6 md:block" />
          <Clover numbers={false} className="w-28 shrink-0 self-start md:hidden" />
        </div>
      </section>

      <section className="container mx-auto w-full px-4 py-6 md:py-10">
        <div className="mb-4 flex items-baseline justify-between gap-3">
          <h2 className="text-2xl font-extrabold text-foreground md:text-3xl">Bolões abertos</h2>
          {!loading && !loadError && <p className="text-muted-foreground" role="status" aria-live="polite">{filteredPools.length} {filteredPools.length === 1 ? 'bolão' : 'bolões'}</p>}
        </div>

        {pools.length > 1 && <PoolFilters onFilter={setFilters} />}

        <div className="grid w-full items-stretch gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {loading ? (
            [0, 1, 2].map((i) => <div key={i} className="h-96 animate-pulse rounded-2xl bg-card" aria-hidden="true" />)
          ) : loadError ? (
            <div className="rounded-2xl bg-card p-6 lg:col-span-2">
              <p className="text-lg font-bold text-foreground">Não foi possível carregar os bolões.</p>
              <p className="mt-1 text-muted-foreground">Confira sua internet.</p>
              <Button className="mt-4" onClick={fetchPools}>Tentar de novo</Button>
            </div>
          ) : filteredPools.length > 0 ? (
            filteredPools.map((pool) => <PoolCard key={pool.id} pool={pool} onBuy={handleBuy} />)
          ) : (
            <div className="flex flex-col justify-center rounded-2xl border-2 border-dashed border-border p-6 lg:col-span-2">
              <p className="font-display text-xl font-extrabold text-foreground">{pools.length > 0 ? 'Nenhum bolão com esses filtros' : 'Nenhum bolão aberto agora'}</p>
              <p className="mt-1 max-w-md text-muted-foreground">{pools.length > 0 ? 'Limpe os filtros para ver todos.' : 'O próximo é avisado primeiro no grupo do WhatsApp.'}</p>
            </div>
          )}
          {!loading && <WhatsAppInvite className={`${filteredPools.length && filteredPools.length % 2 === 0 ? 'sm:col-span-2' : ''} ${filteredPools.length && filteredPools.length % 3 === 0 ? 'lg:col-span-3' : 'lg:col-span-1'}`} />}
        </div>
      </section>

      {!user && (
        <section className="bg-card">
          <div className="container mx-auto px-4 py-10 md:py-14">
            <h2 className="text-2xl font-extrabold text-foreground md:text-3xl">Como participar</h2>
            <ol className="mt-6 grid gap-6 md:grid-cols-3 md:gap-10">
              {STEPS.map((s, i) => (
                <li key={s.title} className="flex gap-4">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-secondary font-display text-lg font-extrabold text-secondary-foreground">{i + 1}</span>
                  <span><strong className="block text-lg leading-snug text-foreground">{s.title}</strong><span className="mt-1 block text-muted-foreground">{s.text}</span></span>
                </li>
              ))}
            </ol>
          </div>
        </section>
      )}

      {recentWinnings.length > 0 && (
        <section className="container mx-auto w-full px-4 py-10 md:py-14">
          <div className="mb-5 flex items-baseline justify-between gap-3">
            <h2 className="text-2xl font-extrabold text-foreground md:text-3xl">Últimos prêmios</h2>
            <Link to="/resultados" className="font-semibold text-primary underline underline-offset-4">Ver todos</Link>
          </div>
          <ul className="grid gap-4 md:grid-cols-3">
            {recentWinnings.slice(0, 3).map((w) => {
              const color = lotteryColor(w.lottery_types?.name);
              const numbers = (w.result as { numbers?: string } | null)?.numbers;
              return (
                <li key={w.id} className="space-y-3 rounded-2xl bg-card p-5">
                  <p className="text-sm text-muted-foreground"><strong className="block text-base text-foreground">{w.title}</strong>{w.lottery_types?.name}{w.draw_date && `, ${new Date(w.draw_date).toLocaleDateString('pt-BR')}`}</p>
                  {numbers && <Balls numbers={numbers} color={color} />}
                  <p className="font-display text-2xl font-extrabold text-foreground">{brl(Number(w.prize_amount))}</p>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="bg-secondary text-secondary-foreground">
        <div className="container mx-auto flex flex-col gap-5 px-4 py-9 md:flex-row md:items-center md:justify-between md:py-12">
          <div className="max-w-xl">
            <h2 className="text-2xl font-extrabold md:text-3xl">Indique um amigo e ganhe uma cota</h2>
            <p className="mt-2 leading-relaxed">Quando seu amigo comprar cotas pelo seu link, você ganha 1 cota grátis do mesmo sorteio. <Link to="/faq#indicacao" className="font-semibold underline underline-offset-4">Ver as regras</Link></p>
          </div>
          <Button asChild size="lg" className="self-start bg-mata px-7 font-bold text-white hover:bg-mata/90 md:self-auto">
            <Link to={user ? '/dashboard' : '/login?mode=register'}>{user ? 'Pegar meu link' : 'Criar conta e indicar'}</Link>
          </Button>
        </div>
      </section>

      <BuyQuotaDialog pool={selectedPool} open={dialogOpen} onClose={handleDialogClose} onSuccess={fetchPools} />
      <Footer />
    </div>
  );
};

export default Index;
