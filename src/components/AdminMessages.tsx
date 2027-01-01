import { useEffect, useState } from 'react';
import { ExternalLink, Gift, Megaphone, PenLine } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import AdminNotices from '@/components/AdminNotices';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { maskPhone, onlyDigits } from '@/lib/guest';
import { GROUP_LINK, openPoolsMessage, referralMessage, type MessagePool } from '@/lib/messages';
import type { OutgoingMessage } from '@/components/SendMessageDialog';

const HOW = 'Confira o texto, abra o WhatsApp e escolha o grupo.';

const AdminMessages = ({ openPools, onSend }: { openPools: (MessagePool & { lottery: string })[]; onSend: (m: OutgoingMessage) => void }) => {
  const { toast } = useToast();
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    supabase.from('site_settings').select('support_phone').maybeSingle().then(({ data }) => setPhone(maskPhone(data?.support_phone ?? '')));
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const d = onlyDigits(phone);
    if (d && d.length < 10) return toast({ title: 'Confira o telefone', description: 'Informe o DDD e o número.', variant: 'destructive' });
    setSaving(true);
    const { error } = await supabase.from('site_settings').update({ support_phone: d }).eq('id', true);
    setSaving(false);
    toast(error ? { title: 'Não foi possível salvar', description: error.message, variant: 'destructive' } : { title: 'Telefone salvo' });
  };

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-2xl bg-card p-4 sm:p-5">
        <h2 className="font-display text-lg font-bold text-foreground">Mensagens para o grupo</h2>
        <p className="text-sm text-muted-foreground">O site prepara o texto e você envia pelo seu WhatsApp.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Button variant="outline" className="h-12 justify-start" disabled={openPools.length === 0} onClick={() => onSend({ title: 'Divulgar bolões abertos', description: HOW, text: openPoolsMessage(openPools) })}>
            <Megaphone className="mr-2 h-5 w-5" /> {openPools.length === 0 ? 'Nenhum bolão aberto' : 'Divulgar bolões abertos'}
          </Button>
          <Button variant="outline" className="h-12 justify-start" onClick={() => onSend({ title: 'Divulgar Indique e Ganhe', description: HOW, text: referralMessage() })}><Gift className="mr-2 h-5 w-5" /> Divulgar Indique e Ganhe</Button>
          <Button variant="outline" className="h-12 justify-start" onClick={() => onSend({ title: 'Recado rápido', description: 'Escreva e, se quiser, anexe uma foto ou um vídeo.', text: '' })}><PenLine className="mr-2 h-5 w-5" /> Recado rápido, com foto ou vídeo</Button>
          <Button variant="outline" className="h-12 justify-start" asChild><a href={GROUP_LINK} target="_blank" rel="noopener noreferrer"><ExternalLink className="mr-2 h-5 w-5" /> Abrir o grupo</a></Button>
        </div>
      </section>
      <AdminNotices />
      <form onSubmit={save} className="space-y-3 rounded-2xl bg-card p-4 sm:p-5">
        <div>
          <Label htmlFor="support-phone" className="font-display text-lg font-bold">WhatsApp de atendimento</Label>
          <p className="mt-1 text-sm text-muted-foreground">Quem esquecer a senha fala com você neste número. Ele fica visível no site.</p>
        </div>
        <div className="flex gap-2">
          <Input id="support-phone" type="tel" className="h-12 text-base" placeholder="(00) 00000-0000" value={phone} onChange={(e) => setPhone(maskPhone(e.target.value))} />
          <Button type="submit" disabled={saving} className="h-12 bg-gradient-green text-primary-foreground">Salvar</Button>
        </div>
        <p className="text-sm text-muted-foreground">Para responder: aba Usuários, busque a pessoa e toque em Nova senha. O link vai para o telefone do cadastro.</p>
      </form>
    </div>
  );
};

export default AdminMessages;
