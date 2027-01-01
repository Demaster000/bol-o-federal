import { useState } from 'react';
import { ChevronDown, ChevronUp, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Tables } from '@/integrations/supabase/types';
import PoolGames from '@/components/PoolGames';
import ShareButtons from '@/components/ShareButtons';
import { formatPrize } from '@/lib/formatPrize';
import { brl } from '@/lib/money';

interface PoolCardProps {
  pool: Tables<'pools'> & { lottery_types: Tables<'lottery_types'> | null };
  onBuy: (pool: Tables<'pools'>) => void;
}

const LOTTERY_COLORS: Record<string, string> = {
  'Mega-Sena': 'from-[#209869] to-[#1a7a54]',
  'Lotofácil': 'from-[#930089] to-[#6d0066]',
  'Quina': 'from-[#260085] to-[#1a005c]',
  'Lotomania': 'from-[#c56800] to-[#9c5200]',
  'Dupla Sena': 'from-[#A61324] to-[#7d0e1b]',
  'Timemania': 'from-[#00852a] to-[#006b21]',
  'Dia de Sorte': 'from-[#96621f] to-[#7a4f18]',
  'Super Sete': 'from-[#5f7f0c] to-[#4b6509]',
  '+Milionária': 'from-[#002561] to-[#001a45]',
  'Federal': 'from-[#00707a] to-[#005a62]',
};

const SALES_CLOSE_BEFORE = 5 * 60 * 60 * 1000;
const when = (time: number) =>
  new Date(time).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

const PoolCard = ({ pool, onBuy }: PoolCardProps) => {
  const [details, setDetails] = useState(false);
  const lotteryName = pool.lottery_types?.name ?? '';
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
    <article className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card">
      <div className={`flex items-center justify-between bg-gradient-to-r ${LOTTERY_COLORS[lotteryName] || 'from-primary to-primary/80'} py-1.5 pl-4 pr-2`}>
        <span className="font-display text-sm font-bold text-white">{lotteryName}</span>
        <ShareButtons poolId={pool.id} title={pool.title} price={pool.price_per_quota} prize={pool.prize_amount} />
      </div>

      <div className="flex flex-1 flex-col gap-4 p-4">
        <div>
          <h3 className="font-display text-lg font-bold leading-snug text-foreground">{pool.title}</h3>
          {prize > 0 && (
            <p className="mt-1 text-sm text-muted-foreground">
              Prêmio estimado <span className="block font-display text-2xl font-bold text-gradient-gold">{formatPrize(prize)}</span>
            </p>
          )}
        </div>

        <div className="space-y-1.5 text-sm">
          {unlimited ? (
            <p className="text-foreground">{sold} {sold === 1 ? 'cota vendida' : 'cotas vendidas'}, sem limite</p>
          ) : (
            <>
              <p className="flex justify-between text-foreground">
                <span>{soldOut ? 'Todas as cotas vendidas' : <><strong>{left}</strong> {left === 1 ? 'cota disponível' : 'cotas disponíveis'}</>}</span>
                <span className="text-muted-foreground">de {pool.total_quotas}</span>
              </p>
              <Progress value={pool.total_quotas ? (sold / pool.total_quotas) * 100 : 0} className="h-2 bg-muted" aria-label="Cotas vendidas" />
            </>
          )}
          <p className={`flex items-center gap-1.5 pt-1 ${lastDay ? 'font-semibold text-secondary' : 'text-muted-foreground'}`}>
            <Clock className="h-4 w-4 shrink-0" />
            {deadline === null ? 'Sorteio com data a definir' : closed ? 'Vendas encerradas' : soldOut && draw ? `Sorteio ${when(draw)}` : `Compre até ${when(deadline)}`}
          </p>
        </div>

        <PoolGames pool={pool} lotteryName={lotteryName} />

        <div>
          <button type="button" onClick={() => setDetails(!details)} aria-expanded={details} className="flex min-h-10 w-full items-center justify-between text-sm font-medium text-muted-foreground">
            Detalhes do bolão {details ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          {details && (
            <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3 text-sm text-muted-foreground">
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

        <div className="mt-auto flex items-center justify-between gap-3 border-t border-border pt-4">
          <p className="whitespace-nowrap text-sm text-muted-foreground">
            Cota <span className="block font-display text-xl font-bold text-foreground">{brl(pool.price_per_quota)}</span>
          </p>
          <Button size="lg" onClick={() => onBuy(pool)} disabled={unavailable} className="flex-1 bg-gradient-green font-display font-semibold text-primary-foreground hover:opacity-90 sm:max-w-52">
            {soldOut ? 'Esgotado' : unavailable ? 'Encerrado' : 'Comprar cota'}
          </Button>
        </div>
      </div>
    </article>
  );
};

export default PoolCard;
