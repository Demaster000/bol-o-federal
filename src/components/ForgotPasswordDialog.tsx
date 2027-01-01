import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { GROUP_LINK, whatsappUrl } from '@/lib/messages';

const ForgotPasswordDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) => {
  const [phone, setPhone] = useState<string | null>(null);
  useEffect(() => {
    if (open) supabase.from('site_settings').select('support_phone').maybeSingle().then(({ data }) => setPhone(data?.support_phone ?? ''));
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">Esqueci minha senha</DialogTitle>
          <DialogDescription className="text-base">
            {phone === '' ? 'Peça uma nova senha ao administrador no grupo do WhatsApp.' : 'Peça uma nova senha pelo WhatsApp.'} Você recebe um link no telefone do seu cadastro e escolhe a senha.
          </DialogDescription>
        </DialogHeader>
        <Button asChild={phone !== null} disabled={phone === null} size="lg" className="w-full bg-gradient-green font-semibold text-primary-foreground hover:opacity-90">
          {phone === null ? 'Carregando...' : (
            <a href={phone ? whatsappUrl('Olá! Esqueci minha senha do Sorte Compartilhada. Meu nome completo é: ', phone) : GROUP_LINK} target="_blank" rel="noopener noreferrer">
              <MessageCircle className="mr-2 h-5 w-5" /> {phone ? 'Pedir nova senha' : 'Abrir o grupo'}
            </a>
          )}
        </Button>
        <p className="text-sm text-muted-foreground">Nunca envie sua senha para ninguém.</p>
      </DialogContent>
    </Dialog>
  );
};

export default ForgotPasswordDialog;
