import { useState } from 'react';
import { ChevronDown, ExternalLink, ListChecks } from 'lucide-react';
import type { Tables } from '@/integrations/supabase/types';
import { lotteryColor } from '@/lib/lottery';
import { countHits, readGames, splitNumbers } from '@/lib/games';

interface PoolGamesProps {
  pool: Tables<'pools'>;
  lotteryName: string;
  /** usado na tela de publicar o resultado, antes de salvar */
  result?: string;
  startOpen?: boolean;
}

/** Jogos apostados, com os acertos marcados quando já há resultado, e o link do comprovante. */
const PoolGames = ({ pool, lotteryName, result, startOpen = false }: PoolGamesProps) => {
  const [open, setOpen] = useState(startOpen);
  const games = readGames(pool.numbers);
  const drawn = result ?? (pool.result as { numbers?: string } | null)?.numbers ?? '';
  const drawnSet = new Set(splitNumbers(drawn));
  const rows = games.map((g, i) => ({ g, i, hits: countHits(g, drawn, lotteryName) }));
  const counted = rows.some((r) => r.hits !== null);
  if (counted) rows.sort((a, b) => (b.hits ?? 0) - (a.hits ?? 0) || a.i - b.i);
  const receipt = pool.receipt_url && /^https:\/\//i.test(pool.receipt_url) ? pool.receipt_url : null;

  if (!games.length && !receipt) return null;
  return (
    <div className="space-y-2">
      {games.length > 0 && (
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-h-11 w-full items-center gap-2 text-left text-sm font-semibold text-primary">
          <ListChecks className="h-4 w-4 shrink-0" />
          <span className="flex-1">
            {games.length === 1 ? 'Ver o jogo' : `Ver os ${games.length} jogos`}
            {counted && ` • melhor: ${rows[0].hits} ${rows[0].hits === 1 ? 'acerto' : 'acertos'}`}
          </span>
          <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      )}
      {open && (
        <ol className="max-h-72 space-y-1.5 overflow-y-auto rounded-lg bg-muted p-2">
          {rows.map(({ g, i, hits }) => (
            <li key={i} className="flex items-start gap-2">
              <span className="w-6 shrink-0 pt-1.5 text-right text-xs text-muted-foreground">{i + 1}</span>
              <span className="flex flex-1 flex-wrap gap-1">
                {g.map((n, k) => (
                  <span key={k} className={`flex h-7 min-w-7 items-center justify-center rounded-full px-1 text-xs font-semibold tabular-nums ${hits !== null && drawnSet.has(n) ? 'text-white' : 'bg-card text-foreground'}`} style={hits !== null && drawnSet.has(n) ? { background: lotteryColor(lotteryName) } : undefined}>{n}</span>
                ))}
              </span>
              {hits !== null && <span className="shrink-0 pt-1.5 text-xs font-semibold text-muted-foreground">{hits}</span>}
            </li>
          ))}
        </ol>
      )}
      {receipt && (
        <a href={receipt} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center gap-2 text-sm font-semibold text-primary">
          <ExternalLink className="h-4 w-4" /> Ver comprovante das apostas
        </a>
      )}
    </div>
  );
};

export default PoolGames;
