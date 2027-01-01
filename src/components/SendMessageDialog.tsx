import { useEffect, useState } from 'react';
import { Copy, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { whatsappUrl } from '@/lib/messages';

export interface OutgoingMessage { title: string; description: string; text: string; phone?: string | null }

/** Mostra o texto pronto, deixa ajustar e abre o WhatsApp do próprio administrador. */
const SendMessageDialog = ({ message, onClose }: { message: OutgoingMessage | null; onClose: () => void }) => {
  const [text, setText] = useState('');
  const { toast } = useToast();
  useEffect(() => { if (message) setText(message.text); }, [message]);
  return (
    <Dialog open={!!message} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] w-[95vw] max-w-lg overflow-y-auto border-border bg-card p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">{message?.title}</DialogTitle>
          <DialogDescription>{message?.description}</DialogDescription>
        </DialogHeader>
        <Textarea aria-label="Texto da mensagem" className="min-h-56 bg-muted text-base" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button asChild size="lg" className="bg-gradient-green text-primary-foreground hover:opacity-90 sm:flex-1">
            <a href={whatsappUrl(text, message?.phone)} target="_blank" rel="noopener noreferrer"><Send className="mr-2 h-4 w-4" /> Abrir o WhatsApp</a>
          </Button>
          <Button size="lg" variant="outline" onClick={async () => { await navigator.clipboard.writeText(text); toast({ title: 'Texto copiado' }); }}><Copy className="mr-2 h-4 w-4" /> Copiar</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default SendMessageDialog;
