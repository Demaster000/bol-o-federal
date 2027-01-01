import { useEffect, useState } from 'react';
import { Copy, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import AttachmentPicker from '@/components/AttachmentPicker';
import { useToast } from '@/hooks/use-toast';
import { canShareFile, shareFile } from '@/lib/attachment';
import { whatsappUrl } from '@/lib/messages';

export interface OutgoingMessage { title: string; description: string; text: string; phone?: string | null }

/** Mostra o texto pronto, deixa ajustar e abre o WhatsApp do próprio administrador. Com anexo, usa o "compartilhar" do celular. */
const SendMessageDialog = ({ message, onClose }: { message: OutgoingMessage | null; onClose: () => void }) => {
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const { toast } = useToast();
  useEffect(() => { if (message) { setText(message.text); setFile(null); } }, [message]);
  const shareable = !!file && canShareFile(file);
  const share = () => {
    if (!file) return;
    // alguns celulares descartam a legenda ao compartilhar: o texto fica copiado para colar
    navigator.clipboard?.writeText(text).catch(() => undefined);
    shareFile(file, text);
  };
  return (
    <Dialog open={!!message} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] w-[95vw] max-w-lg overflow-y-auto border-border bg-card p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">{message?.title}</DialogTitle>
          <DialogDescription>{message?.description}</DialogDescription>
        </DialogHeader>
        <Textarea aria-label="Texto da mensagem" className="min-h-48 text-base" value={text} onChange={(e) => setText(e.target.value)} />
        {!message?.phone && <AttachmentPicker id="message-file" file={file} onChange={setFile} />}
        {file && <p className="text-sm text-muted-foreground">{shareable ? 'Escolha o WhatsApp e depois o grupo. Se o texto não aparecer, cole: ele já fica copiado.' : 'Este aparelho não envia o arquivo direto. Abra o WhatsApp e anexe a foto ou o vídeo por lá.'}</p>}
        <div className="flex flex-col gap-2 sm:flex-row">
          {shareable ? (
            <Button size="lg" onClick={share} className="font-bold sm:flex-1"><Send className="h-5 w-5" /> Enviar com o anexo</Button>
          ) : (
            <Button asChild size="lg" className="font-bold sm:flex-1"><a href={whatsappUrl(text, message?.phone)} target="_blank" rel="noopener noreferrer"><Send className="h-5 w-5" /> Abrir o WhatsApp</a></Button>
          )}
          <Button size="lg" variant="outline" onClick={async () => { await navigator.clipboard.writeText(text); toast({ title: 'Texto copiado' }); }}><Copy className="h-5 w-5" /> Copiar</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default SendMessageDialog;
