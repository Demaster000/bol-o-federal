/** Cor de cada loteria, escura o bastante para texto branco. */
const COLORS: Record<string, string> = {
  'Mega-Sena': '#0f6e46', 'Lotofácil': '#930089', 'Quina': '#260085', 'Lotomania': '#b45309', 'Dupla Sena': '#a61324',
  'Timemania': '#007a27', 'Dia de Sorte': '#8a5518', 'Super Sete': '#56730b', '+Milionária': '#002561', 'Federal': '#006a74',
};
export const lotteryColor = (name?: string | null) => COLORS[name ?? ''] ?? '#0b6b45';
