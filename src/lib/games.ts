import type { Json } from '@/integrations/supabase/types';

/** Lê os jogos guardados no bolão ({ games: ["01 02 03", ...] }). */
export const readGames = (numbers: Json | null | undefined): string[][] => {
  const games = (numbers as { games?: unknown } | null)?.games;
  return Array.isArray(games) ? games.map((g) => splitNumbers(String(g))).filter((g) => g.length > 0) : [];
};

/** "5 - 12, 23" vira ["05", "12", "23"] */
export const splitNumbers = (text: string): string[] => (text.match(/\d+/g) ?? []).map((n) => n.padStart(2, '0'));

/** Um jogo por linha vira o formato do banco; linhas vazias são ignoradas. */
export const gamesFromText = (text: string): { games: string[] } | null => {
  const games = text.split('\n').map((l) => splitNumbers(l).join(' ')).filter(Boolean);
  return games.length ? { games } : null;
};

// Nas outras modalidades há trevos, colunas, dois sorteios ou bilhete: contar números iguais daria um acerto errado.
const COUNTABLE = ['Mega-Sena', 'Lotofácil', 'Quina', 'Lotomania', 'Timemania', 'Dia de Sorte'];

/** Quantos números cada jogo acertou, ou null quando a modalidade não permite contar assim. */
export const countHits = (game: string[], result: string | null | undefined, lottery: string): number | null => {
  const drawn = new Set(splitNumbers(result ?? ''));
  if (!drawn.size || !COUNTABLE.includes(lottery)) return null;
  return new Set(game.filter((n) => drawn.has(n))).size;
};
