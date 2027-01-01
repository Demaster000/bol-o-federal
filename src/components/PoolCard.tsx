import { useState } from 'react';
import { ChevronDown, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tables } from '@/integrations/supabase/types';
import PoolGames from '@/components/PoolGames';
import ShareButtons from '@/components/ShareButtons';
import { formatPrize } from '@/lib/formatPrize';
import { lotteryColor } from '@/lib/lottery';
import { brl } from '@/lib/money';

interface PoolCardProps {
  pool: Tables<'pools'> & { lottery_types: Tables<'lottery_types'> | null };
  onBuy: (pool: Tables<'pools'>) => void;
}

const SALES_CLOSE_BEFORE = 5 * 60 * 60 * 1000;
const when = (time: number) =>
  new Date(time).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).replace('.,', ',');

/** Dez casas do volante: quantas já foram preenchidas com cotas vendidas. */
const SoldDots = ({ sold, total, color }: { sold: number; total: number; color: string }) => {
  const filled = sold >= total ? 10 : sold > 0 ? Math.min(9, Math.max(1, Math.round((sold / total) * 10))) : 0;
  return (
    <div className="flex gap-1.5" aria-hidden="true">
      {Array.from({ length: 10 }, (_, i) => <span key={i} className="aspect-square max-w-5 flex-1 rounded-full border-2" style={{ borderColor: color, background: i < filled ? color : 'transparent', opacity: i < filled ? 1 : 0.35 }} />)}
    </div>
  );
};

const PoolCard = ({ pool, onBuy }: PoolCardProps) => {
  const [details, setDetails] = useState(false);
  const lotteryName = pool.lottery_types?.name ?? '';
  const color = lotteryColor(lotteryName);
  const sold = pool.sold_quotas ?? 0;
  const unlimited = pool.unlimited_quotas ?? false;
  const left = Math.max(0, pool.total_quotas - sold);
  const soldOut = !unlimited && left === 0;
  const draw = pool.draw_date ? new Date(pool.draw_date).getTime() : null;
  const deadline = draw ? draw - SALES_CLOSE_BEFORE : null;
  const closed = deadline !== null && Date.now() >= deadline;
  const lastDay = deadline !== null && !closed && deadline - Date.now() < 24 * 60 * 60 * 1000;
  const unavailable = pool.status !== 'open' || soldOut || closed;
  const prize = Number(pool.prize_amount) || 0;

  return (
    <article className="ticket flex flex-col">
      <div className="ticket-top flex flex-1 flex-col overflow-hidden rounded-t-2xl bg-card">
        <div className="px-4 pb-4 pt-2 text-white" style={{ background: color }}>
          <div className="flex items-center justify-between">
            <span className="font-semibold">{lotteryName}</span>
            <span className="-mr-2"><ShareButtons poolId={pool.id} title={pool.title} price={pool.price_per_quota} prize={pool.prize_amount} /></span>
          </div>
          {prize > 0 && <p className="text-sm text-white/85">Prêmio estimado <span className="block font-display text-[2rem] font-extrabold leading-tight text-white">{formatPrize(prize)}</span></p>}
        </div>

        <div className="flex flex-1 flex-col gap-3 px-4 pb-4 pt-4">
          <h3 className="text-lg font-bold leading-snug text-foreground">{pool.title}</h3>

          <div className="space-y-2">
            {unlimited ? (
              <p className="text-foreground">{sold} {sold === 1 ? 'cota vendida' : 'cotas vendidas'}, sem limite</p>
            ) : (
              <>
                <SoldDots sold={sold} total={pool.total_quotas} color={color} />
                <p className="text-foreground">{soldOut ? 'Todas as cotas vendidas' : <><strong>{left}</strong> de {pool.total_quotas} {left === 1 ? 'cota disponível' : 'cotas disponíveis'}</>}</p>
              </>
            )}
            <p className={`flex items-center gap-1.5 text-sm ${lastDay ? 'font-semibold text-warning' : 'text-muted-foreground'}`}>
              <Clock className="h-4 w-4 shrink-0" />
              {deadline === null ? 'Sorteio com data a definir' : closed ? 'Vendas encerradas' : soldOut && draw ? `Sorteio ${when(draw)}` : `Compre até ${when(deadline)}`}
            </p>
          </div>

          <div className="mt-auto">
            <PoolGames pool={pool} lotteryName={lotteryName} />
            <button type="button" onClick={() => setDetails(!details)} aria-expanded={details} className="flex min-h-11 w-full items-center justify-between text-sm font-semibold text-foreground">
              Detalhes do bolão <ChevronDown className={`h-4 w-4 transition-transform ${details ? 'rotate-180' : ''}`} />
            </button>
            {details && (
              <div className="space-y-3 rounded-lg bg-muted p-3 text-sm text-foreground">
                {draw && <p>Sorteio: {when(draw)}</p>}
                {prize > 0 && sold > 0 && (
                  <p>
                    Se este prêmio sair para o bolão, cada cota receberia {brl((prize * 0.9) / sold)} com as {sold} cotas vendidas até agora, já com a taxa de 10%.
                    O valor por cota diminui conforme mais cotas são vendidas.
                  </p>
                )}
                {pool.description && <p className="whitespace-pre-wrap break-words">{pool.description}</p>}
              </div>
            )}
          </div>
        </div>
        <div className="perforation" />
      </div>

      <div className="ticket-stub flex items-center justify-between gap-3 rounded-b-2xl bg-card p-4">
        <p className="whitespace-nowrap text-sm text-muted-foreground">
          Cota <span className="block font-display text-2xl font-extrabold leading-tight text-foreground">{brl(pool.price_per_quota)}</span>
        </p>
        <Button size="lg" onClick={() => onBuy(pool)} disabled={unavailable} className="min-w-0 flex-1 px-3 font-bold sm:max-w-52">
          {soldOut ? 'Esgotado' : unavailable ? 'Encerrado' : 'Comprar cota'}
        </Button>
      </div>
    </article>
  );
};

export default PoolCard;
