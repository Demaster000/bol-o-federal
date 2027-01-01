/** Valor em reais, sempre com vírgula e duas casas: R$ 1.234,56 */
export const brl = (value: number | string | null | undefined): string =>
  (Number(value) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 2 });
