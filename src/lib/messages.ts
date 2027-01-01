import { brl } from '@/lib/money';

/** Textos prontos para o grupo do WhatsApp. Quem envia é o administrador, com um toque. */
export interface MessagePool {
  id: string; title: string; price_per_quota: number; prize_amount: number | null; draw_date: string | null;
}
export const GROUP_LINK = 'https://chat.whatsapp.com/DuEM6vpNAVeELSP4wuIamg';
const site = () => window.location.origin;
const limit = (draw: string | null) => draw
  ? new Date(new Date(draw).getTime() - 5 * 60 * 60 * 1000).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  : 'a definir';

export const poolMessage = (p: MessagePool, lottery: string) =>
  `🎰 *BOLÃO ${lottery.toUpperCase()}*\n📌 *${p.title}*\n\n` +
  (Number(p.prize_amount) > 0 ? `💰 Prêmio estimado: *${brl(Number(p.prize_amount))}*\n` : '') +
  `🎟️ Cota: *${brl(p.price_per_quota)}*\n⏰ Compre até: *${limit(p.draw_date)}*\n\n` +
  `👉 Escolha suas cotas e pague por PIX:\n${site()}/bolao/${p.id}\n\n` +
  `10% do prêmio fica com a administração e 90% com os participantes.\n⚠️ Bolão independente, não oficial da Caixa. Maiores de 18 anos.`;

export const openPoolsMessage = (pools: (MessagePool & { lottery: string })[]) =>
  `🍀 *BOLÕES ABERTOS*\n\n` +
  pools.map((p) => `📌 *${p.title}* (${p.lottery})\n🎟️ ${brl(p.price_per_quota)} a cota • até ${limit(p.draw_date)}\n${site()}/bolao/${p.id}`).join('\n\n') +
  `\n\n⚠️ Bolão independente, não oficial da Caixa. Maiores de 18 anos.`;

export const resultMessage = (title: string, numbers: string, prize: number) =>
  `${prize > 0 ? '🏆' : '📊'} *RESULTADO DO BOLÃO*\n\n📌 *${title}*\n🔢 Números sorteados: *${numbers}*\n\n` +
  (prize > 0
    ? `💰 Prêmio do bolão: *${brl(prize)}*\n\nVeja sua parte e peça o pagamento em ${site()}/dashboard`
    : `Desta vez não teve prêmio. Veja os próximos bolões em ${site()}`);

export const referralMessage = () =>
  `🎁 *INDIQUE E GANHE*\n\nEntre na sua conta, pegue seu link de indicação em Meus Bolões e mande para os amigos. Na primeira compra de cada amigo, você ganha 1 cota grátis no mesmo bolão.\n\n👉 ${site()}/dashboard`;

export const passwordMessage = (name: string | null, link: string, hasAccount: boolean) =>
  `Olá${name ? `, ${name.trim().split(/\s+/)[0]}` : ''}! Este é o seu link para ${hasAccount ? 'criar uma nova senha' : 'criar sua senha e ver suas cotas'} no Sorte Compartilhada:\n\n${link}\n\nEle vale por 24 horas e só funciona uma vez. Não repasse para ninguém.`;

export const comebackMessage = () =>
  `Olá! Aqui é do Sorte Compartilhada. Você já participou dos nossos bolões e estamos de site novo:\n${site()}\n\nOs próximos bolões são avisados no nosso grupo:\n${GROUP_LINK}\n\nSe não quiser mais receber mensagens, responda SAIR.`;

/** Abre o WhatsApp com o texto pronto; sem telefone, a pessoa escolhe a conversa ou o grupo. */
export const whatsappUrl = (text: string, phone?: string | null) => {
  let d = (phone ?? '').replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
};
