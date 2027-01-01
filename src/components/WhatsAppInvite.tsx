import { MessageCircle } from 'lucide-react';
import { GROUP_LINK } from '@/lib/messages';

/** Convite no corpo da página: não cobre a tela de quem está comprando. */
const WhatsAppInvite = ({ className = '' }: { className?: string }) => (
  <a href={GROUP_LINK} target="_blank" rel="noopener noreferrer" className={`on-mata flex flex-col justify-between gap-6 rounded-2xl bg-primary p-5 text-white hover:bg-primary/95 ${className}`}>
    <MessageCircle className="h-9 w-9 text-secondary" />
    <span>
      <span className="block font-display text-xl font-extrabold leading-tight">Saiba primeiro dos novos bolões</span>
      <span className="mt-1 block text-white/85">Entre no grupo do WhatsApp e receba os bolões e os resultados.</span>
      <span className="mt-4 inline-flex h-11 items-center rounded-lg bg-white px-5 font-semibold text-primary">Entrar no grupo</span>
    </span>
  </a>
);

export default WhatsAppInvite;
