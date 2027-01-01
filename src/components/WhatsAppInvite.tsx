import { MessageCircle } from 'lucide-react';

const WHATSAPP_LINK = 'https://chat.whatsapp.com/DuEM6vpNAVeELSP4wuIamg';

/** Convite discreto, no corpo da página: não cobre a tela de quem está comprando. */
const WhatsAppInvite = () => (
  <a href={WHATSAPP_LINK} target="_blank" rel="noopener noreferrer" className="flex items-center gap-4 rounded-2xl border border-border bg-card p-4 transition-colors hover:bg-muted">
    <MessageCircle className="h-8 w-8 shrink-0 text-[#25D366]" />
    <span>
      <span className="block font-display font-bold text-foreground">Entre no grupo do WhatsApp</span>
      <span className="text-sm text-muted-foreground">Novos bolões e resultados direto no seu celular.</span>
    </span>
  </a>
);

export default WhatsAppInvite;
