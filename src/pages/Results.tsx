import { brl } from '@/lib/money';
import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Tables } from '@/integrations/supabase/types';
import Header from '@/components/Header';
import { Link } from 'react-router-dom';
import Balls from '@/components/Balls';
import Footer from '@/components/Footer';
import PageTitle from '@/components/PageTitle';
import PoolGames from '@/components/PoolGames';
import { Button } from '@/components/ui/button';
import { lotteryColor } from '@/lib/lottery';

type PoolWithType = Tables<'pools'> & { lottery_types: Tables<'lottery_types'> | null };

const Results = () => {
  const [pools, setPools] = useState<PoolWithType[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetch = async () => {
      const { data } = await supabase
        .from('pools')
        .select('*, lottery_types(*)')
        .in('status', ['drawn', 'paid'])
        .order('updated_at', { ascending: false });
      if (data) setPools(data as PoolWithType[]);
      setLoading(false);
    };
    fetch();
  }, []);

  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <PageTitle title="Resultados" text="Números sorteados e prêmio de cada bolão encerrado." />
      <main className="container mx-auto w-full max-w-4xl flex-1 px-4 py-6 md:py-10">
        {loading ? (
          <div className="h-48 animate-pulse rounded-2xl bg-card" aria-label="Carregando" />
        ) : pools.length > 0 ? (
          <ul className="space-y-4">
            {pools.map((pool) => {
              const name = pool.lottery_types?.name ?? '';
              const color = lotteryColor(name);
              const prize = Number(pool.prize_amount) || 0;
              const numbers = (pool.result as { numbers?: string } | null)?.numbers;
              return (
                <li key={pool.id} className="ticket">
                  <div className="ticket-top rounded-t-2xl bg-card px-4 pt-4 sm:px-6">
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                      <span className="rounded-full px-3 py-1 font-semibold text-white" style={{ background: color }}>{name}</span>
                      {pool.draw_date && new Date(pool.draw_date).toLocaleDateString('pt-BR')}
                    </p>
                    <h2 className="mt-3 text-lg font-bold text-foreground">{pool.title}</h2>
                    <div className="py-4">{numbers && <Balls numbers={numbers} color={color} />}</div>
                    <div className="perforation !mx-0" />
                  </div>
                  <div className="ticket-stub flex flex-wrap items-center justify-between gap-x-6 gap-y-1 rounded-b-2xl bg-card px-4 py-4 sm:px-6">
                    <p className="text-sm text-muted-foreground">Prêmio do bolão<span className={`block font-display font-extrabold ${prize > 0 ? 'text-2xl text-primary' : 'text-lg text-foreground'}`}>{prize > 0 ? brl(prize) : 'Não premiado'}</span></p>
                    <div className="min-w-48"><PoolGames pool={pool} lotteryName={name} /></div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="rounded-2xl border-2 border-dashed border-border p-6">
            <p className="font-display text-xl font-extrabold text-foreground">Nenhum resultado publicado ainda</p>
            <p className="mt-1 text-muted-foreground">Depois do sorteio, os números aparecem aqui.</p>
            <Button asChild className="mt-4"><Link to="/">Ver bolões abertos</Link></Button>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
};

export default Results;
