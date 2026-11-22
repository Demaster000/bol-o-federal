/** Formata prêmios em reais, com abreviação para milhões e bilhões. */
export const formatPrize = (value: number): string => {
  if (!Number.isFinite(value)) return 'R$ 0,00';

  if (value >= 1_000_000_000) {
    const billions = value / 1_000_000_000;
    const formatted = billions.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
    return `R$ ${formatted} ${billions === 1 ? 'bilhão' : 'bilhões'}`;
  }

  if (value >= 1_000_000) {
    const millions = value / 1_000_000;
    return `R$ ${millions.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} mi`;
  }

  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
};
